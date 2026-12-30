package cx.aphex.bridge

import java.io.IOException
import java.net.Inet4Address
import java.net.InetAddress
import java.net.InetSocketAddress
import java.net.NetworkInterface
import java.net.SocketException
import java.net.StandardProtocolFamily
import java.nio.ByteBuffer
import java.nio.channels.DatagramChannel
import java.util.Base64
import java.util.concurrent.locks.LockSupport
import kotlin.concurrent.thread
import kotlin.math.roundToInt
import kotlinx.serialization.json.jsonObject
import kotlinx.serialization.json.jsonPrimitive
import org.deepsymmetry.beatlink.Util
import org.slf4j.LoggerFactory

private val log = LoggerFactory.getLogger("lights")

/** A DMX universe: one byte per channel, channel 1 first. */
private const val CHANNELS = 512

/**
 * What the lights are told now: the page's newest frame, and when the page is gone, the look it asked us to rest in. All this
 * knows is channels and bytes, no light.
 */
class Lights(private val clock: () -> Double = Clock::seconds) {
    private var frame: ByteArray? = null
    private var at = 0.0
    private var rest = ByteArray(CHANNELS)

    /** Whether frames come. A page that closed, crashed or hangs is gone after [SILENCE] seconds without one, however it went. */
    val live: Boolean @Synchronized get() = frame != null && clock() - at <= SILENCE

    /** Null until the first frame ever has come. */
    @Synchronized
    fun now(): ByteArray? {
        val last = frame ?: return null
        val faded = ((clock() - at - SILENCE) / FADE).coerceIn(0.0, 1.0)
        return ByteArray(CHANNELS) { i ->
            val from = last[i].toUByte().toInt()
            (from + (rest[i].toUByte().toInt() - from) * faded).roundToInt().toByte()
        }
    }

    /** One page's end of the socket. */
    inner class Page {
        private var complained = false

        fun frame(dmx: ByteArray) {
            if (dmx.size != CHANNELS) return ignore("${dmx.size} bytes are no frame")
            synchronized(this@Lights) { frame = dmx; at = clock() }
        }

        fun text(text: String) {
            val dmx = restIn(text) ?: return ignore("not known: ${printable(text.take(100))}")
            synchronized(this@Lights) { rest = dmx }
        }

        private fun ignore(why: String) {
            if (!complained) log.warn("Ignored, and said once for this page: {}", why)
            complained = true
        }
    }

    companion object {
        const val SILENCE = 2.0
        const val FADE = 2.0

        /** `{"t":"rest","dmx":"<512 bytes as base64>"}` */
        private fun restIn(text: String): ByteArray? = runCatching {
            val message = json.parseToJsonElement(text).jsonObject
            if (message.getValue("t").jsonPrimitive.content != "rest") return null
            Base64.getDecoder().decode(message.getValue("dmx").jsonPrimitive.content)
        }.getOrNull()?.takeIf { it.size == CHANNELS }
    }
}

/**
 * One ArtDmx packet (Art-Net 4). Always the whole universe: a node leaves the channels after a short packet as they were.
 * `sequence` runs from 1 to 255; 0 would tell the node not to look at the order.
 */
fun artDmx(universe: Int, sequence: Int, dmx: ByteArray): ByteArray = ByteBuffer.allocate(18 + dmx.size)
    .put("Art-Net\u0000".toByteArray())
    .put(0x00).put(0x50) // ArtDmx, low byte first
    .putShort(14) // the protocol's version
    .put(sequence.toByte()).put(0) // and the physical input, which nobody reads
    .put(universe.toByte()).put((universe shr 8).toByte())
    .putShort(dmx.size.toShort())
    .put(dmx)
    .array()

/** An address in numbers; null when it is not that. */
fun addressOf(text: String): InetAddress? {
    if (!Regex("""\d{1,3}(\.\d{1,3}){3}""").matches(text)) return null
    val bytes = text.split('.').map { it.toInt() }
    return if (bytes.any { it > 255 }) null else InetAddress.getByAddress(ByteArray(4) { bytes[it].toByte() })
}

/** `<address>[:<universe>]`, the address in numbers; null when it is not that. */
fun nodeOf(text: String): Pair<InetAddress, Int>? {
    val (address, universe) = Regex("""([\d.]+)(?::(\d{1,5}))?""").matchEntire(text)?.destructured ?: return null
    val number = if (universe.isEmpty()) 0 else universe.toInt()
    return if (number > 0x7fff) null else addressOf(address)?.let { it to number }
}

/**
 * Sends the lights to one Art-Net node, forty packets a second from the first frame on, for as long as the bridge runs. Nobody
 * answers such a packet: what the terminal says of the node is whether this Mac is on its network and the packets get out.
 * `ceiling` gets each frame right after the node.
 */
class ArtNet(
    private val node: InetAddress,
    private val universe: Int,
    val lights: Lights,
    private val say: (String) -> Unit,
    port: Int = 6454,
    private val connected: (InetAddress) -> Boolean = ::onItsNetwork,
    private val ceiling: (ByteArray) -> Unit = {},
) : AutoCloseable {
    private val to = InetSocketAddress(node, port)
    private val socket = DatagramChannel.open(StandardProtocolFamily.INET)
    private var sequence = 0
    private var wasLive = false
    @Volatile private var trouble: String? = null // why the last packet did not get out
    private var told: String? = null
    @Volatile private var running = true

    fun start() {
        thread(isDaemon = true, name = "lights") {
            var due = System.nanoTime()
            while (running) {
                tick()
                due = maxOf(due + STEP_NANOS, System.nanoTime()) // after a pause it goes on at its pace, with no burst
                while (running && System.nanoTime() < due) LockSupport.parkNanos(due - System.nanoTime())
            }
        }
        // On a thread of its own: the system can take its time to list the networks.
        thread(isDaemon = true, name = "lights' network") {
            while (running) {
                try { check() } catch (e: SocketException) { log.info("A network went while they were listed: {}", e.message) }
                Thread.sleep(2000)
            }
        }
    }

    internal fun tick() {
        val live = lights.live
        if (live != wasLive) say(if (live) "Lights: the page sends them" else "Lights: no word from the page for 2 seconds, going to the rest look")
        wasLive = live
        val dmx = lights.now() ?: return
        sequence = sequence % 255 + 1
        trouble = try {
            socket.send(ByteBuffer.wrap(artDmx(universe, sequence, dmx)), to)
            null
        } catch (e: IOException) {
            e.message ?: e.toString()
        }
        ceiling(dmx)
    }

    internal fun check() {
        val failed = trouble
        val news = when {
            !connected(node) -> "this Mac is on no network with the node ${node.hostAddress}. Put its Wi-Fi on the node's own network"
            failed != null -> "nothing gets out to the node ${node.hostAddress} ($failed)"
            else -> "on one network with the node ${node.hostAddress}, universe $universe"
        }
        if (news != told) say("Lights: $news")
        told = news
    }

    override fun close() { running = false; socket.close() }

    private companion object { const val STEP_NANOS = 25_000_000L }
}

/** Whether one of this Mac's networks is the one `node` is on. Without that a packet takes the road to the internet, and no error says so. */
fun onItsNetwork(node: InetAddress): Boolean = NetworkInterface.getNetworkInterfaces().asSequence().filter { it.isUp }
    .flatMap { it.interfaceAddresses }
    .any { it.address is Inet4Address && Util.sameNetwork(it.networkPrefixLength.toInt(), it.address, node) }
