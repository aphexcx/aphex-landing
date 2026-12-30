package cx.aphex.bridge

import ch.qos.logback.classic.Logger
import ch.qos.logback.classic.spi.ILoggingEvent
import ch.qos.logback.core.read.ListAppender
import java.net.DatagramPacket
import java.net.DatagramSocket
import java.net.InetAddress
import java.net.InetSocketAddress
import java.net.URI
import java.net.http.HttpClient
import java.net.http.HttpRequest
import java.net.http.HttpResponse
import java.net.http.WebSocketHandshakeException
import java.nio.file.Path
import java.util.Base64
import java.util.concurrent.CompletionException
import java.util.concurrent.CopyOnWriteArrayList
import kotlin.io.path.listDirectoryEntries
import kotlin.io.path.name
import kotlin.io.path.readLines
import kotlin.io.path.readText
import kotlin.io.path.writeText
import kotlin.test.AfterTest
import kotlin.test.Test
import kotlin.test.assertContentEquals
import kotlin.test.assertEquals
import kotlin.test.assertFailsWith
import kotlin.test.assertNotNull
import kotlin.test.assertNull
import kotlin.test.assertTrue
import org.junit.jupiter.api.io.TempDir
import org.slf4j.LoggerFactory

private fun dmx(vararg channels: Pair<Int, Int>) = ByteArray(512).also { for ((channel, value) in channels) it[channel - 1] = value.toByte() }
private fun rest(dmx: ByteArray) = """{"t":"rest","dmx":"${Base64.getEncoder().encodeToString(dmx)}"}"""

class LightsTest {
    private var now = 100.0
    private val lights = Lights { now }
    private fun value(channel: Int) = assertNotNull(lights.now())[channel - 1].toUByte().toInt()

    @Test
    fun `the packet is Art-Net's, byte for byte`() {
        val frame = ByteArray(512) { (it * 7).toByte() }
        val head = listOf(
            'A'.code, 'r'.code, 't'.code, '-'.code, 'N'.code, 'e'.code, 't'.code, 0,
            0x00, 0x50, // ArtDmx, low byte first
            0, 14, // the protocol's version, high byte first
            200, 0, // sequence, physical
            0x34, 0x12, // universe, low byte first
            0x02, 0x00, // 512 channels, high byte first
        )
        assertContentEquals(head.map { it.toByte() }.toByteArray() + frame, artDmx(0x1234, 200, frame))
    }

    @Test
    fun `where the lights are is an address, with a universe or without`() {
        assertEquals("192.168.4.1" to 0, nodeOf("192.168.4.1")?.let { (address, universe) -> address.hostAddress to universe })
        assertEquals("10.0.0.255" to 32767, nodeOf("10.0.0.255:32767")?.let { (address, universe) -> address.hostAddress to universe })
        for (wrong in listOf("", "node", "192.168.4", "192.168.4.256", "192.168.4.1:", "192.168.4.1:32768", "192.168.4.1:-1", "192.168.4.1:0:1", " 192.168.4.1"))
            assertNull(nodeOf(wrong), "'$wrong'")
    }

    @Test
    fun `nothing is sent before the first frame, also not the rest look`() {
        lights.Page().text(rest(dmx(1 to 9)))
        now += 60
        assertNull(lights.now())
    }

    @Test
    fun `the page's frame holds for two seconds, fades to the rest look over two more, and comes back at once`() {
        val page = lights.Page()
        page.text(rest(dmx(2 to 200, 3 to 50)))
        page.frame(dmx(1 to 255, 2 to 100, 3 to 50))
        fun values() = listOf(value(1), value(2), value(3), value(512))
        val expected = listOf(0.0 to listOf(255, 100, 50, 0), 2.0 to listOf(255, 100, 50, 0), 3.0 to listOf(128, 150, 50, 0),
            3.5 to listOf(64, 175, 50, 0), 4.0 to listOf(0, 200, 50, 0), 4000.0 to listOf(0, 200, 50, 0))
        assertEquals(expected, expected.map { (after, _) -> now = 100 + after; after to values() })
        page.frame(dmx(1 to 7))
        assertEquals(listOf(7, 0, 0, 0), values())
    }

    @Test
    fun `without a rest look the lights fade to dark`() {
        lights.Page().frame(dmx(1 to 255))
        now += 4
        assertContentEquals(ByteArray(512), lights.now())
    }

    @Test
    fun `what is no frame and no rest look changes nothing`() {
        val page = lights.Page()
        page.text(rest(dmx(1 to 40)))
        page.frame(dmx(1 to 255))
        listOf(0, 1, 511, 513, 1024).forEach { page.frame(ByteArray(it)) }
        listOf("", "hello", "[]", "{}", """{"t":"rest"}""", """{"t":"rest","dmx":null}""", """{"t":"rest","dmx":"%%%"}""", """{"t":"rest","dmx":[1]}""",
            rest(ByteArray(511)), rest(ByteArray(513)), rest(ByteArray(512)).replace("rest", "other")).forEach(page::text)
        assertEquals(255, value(1))
        now += 10
        assertEquals(40, value(1))
    }

    @Test
    fun `what a page should not say is in the log once, however often it says it`() {
        val seen = ListAppender<ILoggingEvent>().apply { start() }
        val log = LoggerFactory.getLogger("lights") as Logger
        log.addAppender(seen)
        val page = lights.Page()
        repeat(40) { page.frame(ByteArray(511)); page.text("hello") }
        lights.Page().text("hello")
        log.detachAppender(seen)
        assertEquals(listOf("511 bytes are no frame", "not known: hello"), seen.list.map { it.argumentArray.single() })
    }
}

class ArtNetTest {
    private val loopback = InetAddress.getByName("127.0.0.1")
    private var now = 100.0
    private val lights = Lights { now }
    private val said = CopyOnWriteArrayList<String>()

    @Test
    fun `forty packets a second from the first frame on, counted 1 to 255, also when the page sends no more`() {
        DatagramSocket(InetSocketAddress(loopback, 0)).use { node ->
            node.soTimeout = 300
            fun packet() = DatagramPacket(ByteArray(1000), 1000).also(node::receive).let { it.data.copyOf(it.length) }
            ArtNet(loopback, 3, Lights().also { it.Page().text(rest(dmx(1 to 9))) }, {}, node.localPort).use { sender ->
                sender.start()
                assertFailsWith<java.net.SocketTimeoutException> { packet() }
            }
            val lights = Lights().also { it.Page().frame(dmx(1 to 255, 512 to 1)) }
            node.soTimeout = 5000
            ArtNet(loopback, 3, lights, said::add, node.localPort).use { sender ->
                sender.start()
                val first = packet()
                val begin = System.nanoTime()
                val packets = listOf(first) + List(80) { packet() }
                val seconds = (System.nanoTime() - begin) / 1e9
                assertContentEquals(artDmx(3, 1, dmx(1 to 255, 512 to 1)), first)
                assertEquals((1..81).toList(), packets.map { it[12].toUByte().toInt() })
                assertTrue(packets.all { it.size == 530 })
                assertTrue(seconds in 1.9..3.0, "80 steps took $seconds s") // never faster; slower when this Mac is busy
                assertEquals(listOf("Lights: on one network with the node 127.0.0.1, universe 3", "Lights: the page sends them"), said.take(2).sorted())
            }
        }
    }

    @Test
    fun `after sequence 255 comes 1, for 0 would tell the node not to count`() {
        DatagramSocket(InetSocketAddress(loopback, 0)).use { node ->
            node.soTimeout = 2000
            lights.Page().frame(dmx())
            ArtNet(loopback, 0, lights, {}, node.localPort).use { sender ->
                val seen = List(257) { sender.tick(); DatagramPacket(ByteArray(530), 530).also(node::receive).data[12].toUByte().toInt() }
                assertEquals((1..255).toList() + listOf(1, 2), seen)
            }
        }
    }

    @Test
    fun `the terminal says once when the page sends and when it is gone`() {
        ArtNet(loopback, 0, lights, said::add, freePort()).use { sender ->
            val page = lights.Page()
            sender.tick(); page.frame(dmx()); sender.tick(); sender.tick()
            now += 2.1; sender.tick(); sender.tick()
            page.frame(dmx()); sender.tick()
        }
        val sends = "Lights: the page sends them"
        assertEquals(listOf(sends, "Lights: no word from the page for 2 seconds, going to the rest look", sends), said)
    }

    @Test
    fun `the terminal says once whether this Mac is on the node's network, and again when that changes`() {
        var there = false
        ArtNet(loopback, 0, lights, said::add, freePort(), connected = { there }).use { sender ->
            sender.check(); sender.check(); there = true; sender.check(); sender.check(); there = false; sender.check()
        }
        val off = "Lights: this Mac is on no network with the node 127.0.0.1. Put its Wi-Fi on the node's own network"
        assertEquals(listOf(off, "Lights: on one network with the node 127.0.0.1, universe 0", off), said)
    }

    @Test
    fun `a packet that does not get out is said once and stops nothing`() {
        ArtNet(loopback, 0, lights, said::add, port = 0).use { sender -> // no packet can go to port 0
            lights.Page().frame(dmx())
            sender.tick(); sender.check(); sender.tick(); sender.check()
        }
        assertEquals(1, said.count { it.startsWith("Lights: nothing gets out to the node 127.0.0.1 (") }, "$said")
        assertEquals(2, said.size, "$said")
    }

    @Test
    fun `this Mac is on its own network, and on none with an address that is nobody's`() {
        assertTrue(onItsNetwork(loopback))
        assertTrue(!onItsNetwork(InetAddress.getByName("203.0.113.1"))) // an address kept for examples: no network has it
    }

    private fun freePort() = DatagramSocket(InetSocketAddress(loopback, 0)).use { it.localPort }
}

class LightsServerTest {
    @TempDir lateinit var dir: Path
    private val hub = Hub()
    private val lights = Lights()
    private val servers = mutableListOf<Server>()

    @AfterTest fun stop() = servers.forEach { it.stop() }

    private fun serve(lights: Lights? = this.lights) = Server(hub, local = dir, port = 0, lights = lights).also { servers += it }.start()

    private fun ask(port: Int, path: String, put: String? = null): Pair<Int, String> {
        val request = HttpRequest.newBuilder(URI("http://127.0.0.1:$port$path"))
        if (put != null) request.PUT(HttpRequest.BodyPublishers.ofString(put))
        return HttpClient.newHttpClient().send(request.build(), HttpResponse.BodyHandlers.ofString()).let { it.statusCode() to it.body() }
    }

    private fun <T> soon(expected: T, what: () -> T) =
        assertEquals(expected, generateSequence { what() }.onEach { if (it != expected) Thread.sleep(20) }.take(100).firstOrNull { it == expected } ?: what())

    @Test
    fun `the page's frames are the lights, and dmx json shows them`() {
        val port = serve()
        assertEquals(200 to "{}", ask(port, "/local/dmx.json"))
        val page = Client(port, path = "/lights")
        page.send(rest(dmx(5 to 5)))
        page.send(dmx(1 to 255, 12 to 128, 512 to 1))
        soon(200 to """{"1":255,"12":128,"512":1}""") { ask(port, "/local/dmx.json") }
        page.send(ByteArray(511)); page.send("what?"); page.send(dmx(3 to 3))
        soon(200 to """{"3":3}""") { ask(port, "/local/dmx.json") }
        page.leave()
    }

    @Test
    fun `a page of another site does not get to the lights`() {
        val refused = assertFailsWith<CompletionException> { Client(serve(), origin = "https://elsewhere.example", path = "/lights") }
        assertEquals(403, (refused.cause as WebSocketHandshakeException).response.statusCode())
    }

    @Test
    fun `without the lights there is no socket for them, no frame and no rig`() {
        val port = serve(lights = null)
        val refused = assertFailsWith<CompletionException> { Client(port, path = "/lights") }
        assertEquals(404, (refused.cause as WebSocketHandshakeException).response.statusCode())
        assertEquals(listOf(404, 404, 404), listOf(ask(port, "/local/dmx.json"), ask(port, "/local/rig.json"), ask(port, "/local/rig.json", put = "{}")).map { it.first })
        assertEquals(emptyList(), dir.listDirectoryEntries())
    }

    @Test
    fun `a recording notes when the lights' page comes and leaves, the decks' page is not told, and a replay passes over it`() {
        val file = dir.resolve("set.jsonl")
        hub.tap(Recorder(file)::write)
        val port = serve()
        val decks = Client(port)
        val page = Client(port, path = "/lights")
        repeat(5) { page.send(dmx(1 to it)) }
        page.leave()
        soon(listOf(true, false)) { file.readLines().map { (RecordedFrame.of(it).frame as LightsSocket).connected } }
        assertTrue(file.readLines()[0].matches(Regex("""\{"at":[\d.E-]+,"t":"lights","connected":true}""")))
        val replay = Replay(file, hub)
        hub.send(Hello(1, 5))
        assertEquals(Hello(1, 5), decks.next())
        replay.pageCame()
        soon(4) { file.readLines().count { "lights" in it } } // the recording goes on while it is played
        hub.send(Hello(1, 6))
        assertEquals(Hello(1, 6), decks.next())
    }

    @Test
    fun `the rig is kept whole, with the one before it`() {
        val port = serve()
        val rig = dir.resolve("rig.json"); val before = dir.resolve("rig.json.bak")
        assertEquals(204 to "", ask(port, "/local/rig.json"))
        val one = """{ "v": 1, "name": "é" }"""; val two = """{"v":1,"fixtures":[]}"""
        assertEquals(200, ask(port, "/local/rig.json", put = one).first)
        assertEquals(200 to one, ask(port, "/local/rig.json"))
        assertEquals(listOf("rig.json"), dir.listDirectoryEntries().map { it.name })
        assertEquals(200, ask(port, "/local/rig.json", put = two).first)
        assertEquals(two to one, rig.readText() to before.readText())
        assertEquals(200, ask(port, "/local/rig.json", put = two).first)
        assertEquals(two to one, rig.readText() to before.readText(), "saved twice, the one before is still the other one")
        rig.writeText("""{"v":2}""")
        assertEquals(200 to """{"v":2}""", ask(port, "/local/rig.json"), "read at each request")
    }

    @Test
    fun `what is no JSON object is refused and nothing is written`() {
        val port = serve()
        val rig = """{"v":1}"""
        ask(port, "/local/rig.json", put = rig)
        for (wrong in listOf("", "null", "[]", "1", "\"rig\"", "rig", "{", """{"v":1""", """{"v":1}}""", """{"v":1,}""", """{v:1}""", """{"v":rig}""", """{"x":NaN}"""))
            assertEquals(400, ask(port, "/local/rig.json", put = wrong).first, "'$wrong'")
        assertEquals(listOf("rig.json"), dir.listDirectoryEntries().map { it.name })
        assertEquals(rig, dir.resolve("rig.json").readText())
    }

    @Test
    fun `a rig file that cannot be read is put aside, and the good one before it stays`() {
        val port = serve()
        ask(port, "/local/rig.json", put = """{"v":1}"""); ask(port, "/local/rig.json", put = """{"v":2}""")
        dir.resolve("rig.json").writeText("""{"v":3""")
        assertEquals(200, ask(port, "/local/rig.json", put = """{"v":4}""").first)
        val files = dir.listDirectoryEntries().associate { it.name.replace(Regex("[\\dT]{15}$"), "TIME") to it.readText() }
        assertEquals(mapOf("rig.json" to """{"v":4}""", "rig.json.bak" to """{"v":1}""", "rig.json.unreadable-TIME" to """{"v":3"""), files)
    }
}
