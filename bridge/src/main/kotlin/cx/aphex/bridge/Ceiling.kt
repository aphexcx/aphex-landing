package cx.aphex.bridge

import java.io.IOException
import java.net.InetAddress
import java.net.InetSocketAddress
import java.net.NetworkInterface
import java.net.StandardProtocolFamily
import java.nio.ByteBuffer
import java.nio.ByteOrder
import java.nio.channels.DatagramChannel
import java.util.TreeMap
import kotlin.concurrent.thread

/** The channels of one output of a box. Always all of them: a short packet could leave the lights behind it as they were. */
const val OUTPUT_CHANNELS = 512

/** One KiNET version 2 packet (PORTOUT) as the ceiling's boxes take it: the colours of one output's lights, and dark behind them. */
fun portOut(output: Int, sequence: Int, colours: ByteArray): ByteArray = ByteBuffer.allocate(24 + OUTPUT_CHANNELS).order(ByteOrder.LITTLE_ENDIAN)
    .put(byteArrayOf(0x04, 0x01, 0xDC.toByte(), 0x4A)) // KiNET
    .putShort(1).putShort(0x0108) // the header's version, PORTOUT
    .putInt(sequence)
    .putInt(-1) // any universe
    .put(output.toByte()).put(0)
    .putShort(0) // flags
    .putShort(OUTPUT_CHANNELS.toShort())
    .putShort(0) // start code
    .put(colours)
    .array()

/**
 * Sends the ceiling's part of each frame to its boxes. The frames come on Art-Net's clock and thread, so nothing here may hold
 * that up or end it: a packet goes out at once or not at all, and all that can take time (the file, the Mac's networks, a new
 * socket) is done once a second on a thread of its own.
 */
class Ceiling(
    private val plan: () -> CeilingPlan?,
    private val say: (String) -> Unit,
    private val port: Int = 6038,
    private val clock: () -> Double = Clock::seconds,
    private val here: (InetAddress) -> Boolean = ::onThisMac,
) : AutoCloseable {
    private class Failure(val why: String, val at: Double)

    private var used: CeilingPlan? = null
    private var socket: DatagramChannel? = null
    private var sequence = 0
    private val failures = TreeMap<String, Failure>() // the last of each box
    private var worn = false // a packet did not get out by this socket
    private var told: String? = null
    @Volatile private var running = true

    fun start() {
        thread(isDaemon = true, name = "ceiling") {
            while (running) { check(); Thread.sleep(1000) }
        }
    }

    @Synchronized
    fun send(dmx: ByteArray) {
        for (run in used?.runs ?: return) send(run, run.colours(dmx))
    }

    private fun send(run: Run, colours: ByteArray) {
        try {
            socket?.send(ByteBuffer.wrap(portOut(run.output, ++sequence, colours)), InetSocketAddress(run.address, port))
        } catch (e: IOException) {
            failures[run.box] = Failure(e.message ?: "$e", clock())
            worn = true
        }
    }

    internal fun check() {
        val plan = plan()
        val news = try {
            when {
                plan == null -> { use(null, null); null } // the file has said so itself
                !here(plan.bind) -> {
                    use(plan, null)
                    "this Mac has no address ${plan.bind.hostAddress}, so nothing goes to the ceiling. Look at the adapter on the ceiling's cable; it is tried again every second"
                }
                else -> {
                    if (plan !== used || socket == null || worn) use(plan, open(plan.bind))
                    val failing = failing()
                    if (failing.isEmpty()) "its cable is there, with this Mac's address ${plan.bind.hostAddress}"
                    else "nothing gets out to ${failing.joinToString { (box, why) -> "box $box ($why)" }}"
                }
            }
        } catch (e: IOException) { // the address went between two of these lines
            use(plan, null)
            "nothing goes to the ceiling (${e.message})"
        }
        if (news != null && news != told) say("Ceiling: $news")
        told = news
    }

    /**
     * Bound to this address the packets leave by the adapter that has it, whatever the Mac's default road is, and when it is gone
     * they fail (tried on macOS 27.3).
     */
    private fun open(bind: InetAddress): DatagramChannel {
        val socket = DatagramChannel.open(StandardProtocolFamily.INET)
        try {
            socket.configureBlocking(false)
            return socket.bind(InetSocketAddress(bind, 0))
        } catch (e: IOException) {
            socket.close()
            throw e
        }
    }

    @Synchronized
    private fun use(plan: CeilingPlan?, socket: DatagramChannel?) {
        // A box keeps the last it was told: an output that is not in the new plan would stay lit
        val still = plan?.runs.orEmpty().map { it.address to it.output }.toSet()
        used?.runs.orEmpty().filter { it.address to it.output !in still }.forEach { send(it, ByteArray(0)) }
        this.socket?.close()
        this.socket = socket
        used = plan
        worn = false
        failures.keys.retainAll(if (socket == null) emptySet() else plan?.runs.orEmpty().map { it.box }.toSet())
    }

    /**
     * A box counts as failing until [WELL] seconds after its last failure: with a box switched off macOS refuses the packets for
     * 20 seconds, then takes them for 5 while it asks for the box again, and that is not worth a line each time.
     */
    @Synchronized
    private fun failing(): List<Pair<String, String>> {
        failures.values.removeAll { clock() - it.at >= WELL }
        return failures.map { (box, failure) -> box to failure.why }
    }

    override fun close() { running = false; use(null, null) }

    private companion object { const val WELL = 10.0 }
}

/** Whether one of this Mac's network adapters has this address now. */
fun onThisMac(address: InetAddress): Boolean = NetworkInterface.getByInetAddress(address) != null
