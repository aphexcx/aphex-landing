package cx.aphex.bridge

import java.net.DatagramPacket
import java.net.DatagramSocket
import java.net.InetAddress
import java.net.InetSocketAddress
import java.net.SocketTimeoutException
import java.net.URI
import java.net.http.HttpClient
import java.net.http.HttpRequest
import java.net.http.HttpResponse
import java.nio.file.Path
import java.util.Base64
import java.util.concurrent.CopyOnWriteArrayList
import java.util.concurrent.atomic.AtomicBoolean
import kotlin.concurrent.thread
import kotlin.io.path.deleteExisting
import kotlin.io.path.writeText
import kotlin.test.AfterTest
import kotlin.test.Test
import kotlin.test.assertContentEquals
import kotlin.test.assertEquals
import kotlin.test.assertNotNull
import kotlin.test.assertNull
import kotlin.test.assertTrue
import org.junit.jupiter.api.io.TempDir

private val LOOPBACK = InetAddress.getByName("127.0.0.1")

/** Made up: two boxes, three zones, the last of them at the end of the frame. */
private const val CEILING = """{"v":1,"bind":"127.0.0.1","boxes":{"41":"127.0.0.1","42":"127.0.0.2"},
"zones":[{"id":"c01","address":317,"x":-2.0,"y":3.9,"z":1.0},{"id":"c02","address":320,"x":0.0,"y":3.9,"z":1.0},{"id":"c03","address":509,"x":2.0,"y":3.9,"z":1.0}],
"runs":[{"box":"41","output":1,"zone":["c01","c01","c01"]},{"box":"42","output":8,"zone":["c02",null,"c03"]}],
"lights":[{"box":"42","output":8,"light":3,"x":-2.31,"y":3.9,"z":0.84,"seen":3}],"unseen":[{"box":"42","output":8,"light":2}]}"""

private const val READ = "Ceiling: ceiling.json is read: 2 runs on the boxes 41, 42, 6 lights in 3 zones"

private fun bytes(vararg values: Int) = ByteArray(values.size) { values[it].toByte() }
private fun hex(text: String) = text.chunked(2).map { it.toInt(16).toByte() }.toByteArray()
private fun dmx(vararg channels: Pair<Int, Int>) = ByteArray(512).also { for ((channel, value) in channels) it[channel - 1] = value.toByte() }

class CeilingPacketTest {
    /** Made with light_packet of the hand tool that lit the real boxes on 2026-12-29 (its form A), the zeros at the end left out. */
    @Test
    fun `the packet is the one the real boxes took, byte for byte`() {
        val fifty = ByteArray(150) { (it * 5 + 3).toByte() }
        val cases = listOf(
            portOut(1, 1, bytes(255, 128, 7)) to "0401dc4a0100080101000000ffffffff0100000000020000ff8007",
            portOut(1, 70000, fifty) to "0401dc4a0100080170110100ffffffff010000000002000003080d12171c21262b30353a3f44494e53585d62676c71767b80858a8f94999ea3a8adb2b7bcc1" +
                "c6cbd0d5dadfe4e9eef3f8fd02070c11161b20252a2f34393e43484d52575c61666b70757a7f84898e93989da2a7acb1b6bbc0c5cacfd4d9dee3e8edf2f7fc01060b10151a1f24292e33383d" +
                "42474c51565b60656a6f74797e83888d92979ca1a6abb0b5babfc4c9ced3d8dde2e7ec",
            portOut(8, -2, bytes(1, 2, 3, 0, 0, 0, 250, 251, 252)) to "0401dc4a01000801feffffffffffffff0800000000020000010203000000fafbfc",
        )
        for ((packet, expected) in cases) assertContentEquals(hex(expected).copyOf(536), packet)
    }

    @Test
    fun `each light shows its zone's three channels, and a null light is dark`() {
        val frame = ByteArray(512) { (it + 1).toByte() } // channel 317 is 61, 320 is 64, 509 to 511 are 253 to 255
        fun shown(zones: String) = CeilingPlan.of(CEILING.replace("""["c02",null,"c03"]""", zones)).runs[1].colours(frame).toList()
        val table = mapOf(
            """["c01","c01","c01","c01"]""" to listOf(61, 62, 63, 61, 62, 63, 61, 62, 63, 61, 62, 63),
            """["c02","c01","c03"]""" to listOf(64, 65, 66, 61, 62, 63, 253, 254, 255),
            """["c02",null,"c02",null]""" to listOf(64, 65, 66, 0, 0, 0, 64, 65, 66, 0, 0, 0),
            """["c03"]""" to listOf(253, 254, 255),
            "[]" to listOf(),
        )
        for ((zones, expected) in table) assertEquals(expected.map { it.toByte() }, shown(zones), zones)
    }
}

class CeilingFileTest {
    @TempDir lateinit var dir: Path
    private val said = CopyOnWriteArrayList<String>()
    private val path get() = dir.resolve("ceiling.json")
    private val file by lazy { CeilingFile(path, said::add) }

    @Test
    fun `what the bridge takes from the file`() {
        val plan = CeilingPlan.of(CEILING)
        assertEquals(CEILING, plan.text)
        assertEquals(LOOPBACK, plan.bind)
        assertEquals(listOf("41 127.0.0.1 1 [316, 316, 316]", "42 127.0.0.2 8 [319, null, 508]"),
            plan.runs.map { "${it.box} ${it.address.hostAddress} ${it.output} ${it.lights}" })
        assertEquals("10.0.0.7", CeilingPlan.of(CEILING.replace("127.0.0.2", "10.0.0.7")).runs[1].address.hostAddress)
        assertEquals(170, CeilingPlan.of(CEILING.replace("null", List(168) { "null" }.joinToString())).runs[1].lights.size)
        val full = List(65) { """{"id":"z$it","address":${317 + 3 * it}}""" }.joinToString()
        assertEquals(509 - 1, CeilingPlan.of("""{"v":1,"bind":"127.0.0.1","boxes":{"41":"127.0.0.1"},"zones":[$full],"runs":[{"box":"41","output":1,"zone":["z64"]}]}""").runs[0].lights[0])
    }

    @Test
    fun `a file that breaks a rule is refused whole, and the line says what and where`() {
        val c02 = """"id":"c02","address":320"""
        val table = listOf(
            Triple("\"v\":1", "\"v\":2", "its v is 2, and this bridge knows 1"),
            Triple("\"bind\":\"127.0.0.1\"", "\"bind\":\"en10\"", "bind: 'en10' is no address in numbers"),
            Triple("127.0.0.2", "192.168.4.1", "box 42: 192.168.4.1 does not begin with 10. or 127."),
            Triple("127.0.0.2", "11.0.0.1", "box 42: 11.0.0.1 does not begin with 10. or 127."),
            Triple("127.0.0.2", "10.0.0", "box 42: '10.0.0' is no address in numbers"),
            Triple("127.0.0.2", "10.0.0.256", "box 42: '10.0.0.256' is no address in numbers"),
            Triple("317", "316", "zone c01: its address 316 is not from 317 to 509"),
            Triple("509", "510", "zone c03: its address 510 is not from 317 to 509"),
            Triple("317", "318", "zones c01 and c02 overlap: their addresses are 318 and 320"),
            Triple("509", "318", "zones c01 and c03 overlap: their addresses are 317 and 318"),
            Triple(c02, """"id":"c01","address":320""", "two zones are called c01"),
            Triple("""{$c02""", List(63) { """{"id":"z$it","address":400}""" }.joinToString() + """,{$c02""", "it has 66 zones, and 65 fit"),
            Triple("null", "\"c09\"", "box 42, output 8, light 2: there is no zone c09"),
            Triple("""{"box":"41"""", """{"box":"44"""", "box 44, output 1: there is no box 44"),
            Triple("\"output\":8,\"zone\"", "\"output\":0,\"zone\"", "box 42, output 0: a box has the outputs 1 to 8"),
            Triple("\"output\":8,\"zone\"", "\"output\":9,\"zone\"", "box 42, output 9: a box has the outputs 1 to 8"),
            Triple("""{"box":"42","output":8,"zone"""", """{"box":"41","output":1,"zone"""", "box 41, output 1 is there twice"),
            Triple("null", List(169) { "null" }.joinToString(), "box 42, output 8 has 171 lights, and 170 fit"),
        )
        for ((from, to, why) in table) {
            assertTrue(from in CEILING, from)
            said.clear()
            path.writeText(CEILING.replaceFirst(from, to))
            assertNull(CeilingFile(path, said::add).now(), why)
            assertEquals(listOf("Ceiling: ceiling.json is refused, and nothing goes to the ceiling until it is right: $why"), said)
        }
    }

    @Test
    fun `a file that is not of this shape is refused with the place`() {
        val table = listOf(
            CEILING.dropLast(1) to "",
            "" to "",
            "[]" to "not a JSON object",
            CEILING.replace("3.9", "NaN") to "NaN",
            CEILING.replace("\"runs\"", "\"run\"") to "'runs'",
            CEILING.replace("509", "\"high\"") to "$.zones[2].address",
            CEILING.replace("{\"41\":\"127.0.0.1\",\"42\":\"127.0.0.2\"}", "[]") to "$.boxes",
        )
        for ((text, where) in table) {
            said.clear()
            path.writeText(text)
            assertNull(CeilingFile(path, said::add).now(), text)
            assertTrue(said.single().startsWith("Ceiling: ceiling.json is refused, and nothing goes to the ceiling until it is right: ") && where in said.single(), "$said should name $where")
            assertTrue('\n' !in said.single() && said.single().length < 300, "$said")
        }
    }

    @Test
    fun `it is read again when it changes, a bad one leaves the last good one in use, and without a file there is no ceiling`() {
        fun now() = file.now()?.text
        val none = "Ceiling: there is no $path, so nothing goes to the ceiling"
        val moved = CEILING.replace("317", "325")
        assertEquals(listOf(null, null), listOf(now(), now()))
        path.writeText(CEILING); assertEquals(listOf(CEILING, CEILING), listOf(now(), now()))
        path.writeText(moved); assertEquals(moved, now())
        path.writeText(CEILING.replace("317", "3")); assertEquals(listOf(moved, moved), listOf(now(), now()))
        path.writeText(moved); assertEquals(moved, now())
        path.deleteExisting(); assertEquals(listOf(null, null), listOf(now(), now()))
        val refused = "Ceiling: ceiling.json is refused, and the last good one stays in use: zone c01: its address 3 is not from 317 to 509"
        assertEquals(listOf(none, READ, READ, refused, READ, none), said)
    }

    @Test
    fun `a file that does not change is not read into a new plan`() {
        path.writeText(CEILING)
        assertTrue(assertNotNull(file.now()) === file.now())
    }
}

class CeilingTest {
    private val said = CopyOnWriteArrayList<String>()
    private val closing = mutableListOf<AutoCloseable>()
    private val box = DatagramSocket(InetSocketAddress(LOOPBACK, 0)).also { it.soTimeout = 2000; closing += it }
    private var plan: CeilingPlan? = CeilingPlan.of(CEILING.replace("127.0.0.2", "127.0.0.1"))
    private var now = 100.0
    @Volatile private var here = true

    @AfterTest fun close() = closing.forEach { it.close() }

    private fun ceiling(port: Int = box.localPort) = Ceiling({ plan }, said::add, port, { now }, { here }).also { closing += it }
    private fun packet() = DatagramPacket(ByteArray(1000), 1000).also(box::receive).let { it.data.copyOf(it.length) }

    /** What the boxes got since the last time, as the output and the first three lights. */
    private fun got(): List<List<Int>> {
        box.soTimeout = 200
        val packets = generateSequence { try { packet() } catch (e: SocketTimeoutException) { null } }.toList()
        return packets.map { p -> listOf(p[16].toInt()) + p.slice(24..32).map { it.toUByte().toInt() } }
    }

    private val frame = dmx(1 to 9, 317 to 10, 318 to 11, 319 to 12, 320 to 20, 321 to 21, 322 to 22, 509 to 30, 510 to 31, 511 to 32, 512 to 9)
    private val shown = listOf(listOf(1, 10, 11, 12, 10, 11, 12, 10, 11, 12), listOf(8, 20, 21, 22, 0, 0, 0, 30, 31, 32))

    @Test
    fun `one packet for each run and frame, counted, and dark behind the run's last light`() {
        val ceiling = ceiling()
        ceiling.check()
        ceiling.send(frame); ceiling.send(dmx(317 to 1))
        val expected = listOf(portOut(1, 1, bytes(10, 11, 12, 10, 11, 12, 10, 11, 12)), portOut(8, 2, bytes(20, 21, 22, 0, 0, 0, 30, 31, 32)),
            portOut(1, 3, bytes(1, 0, 0, 1, 0, 0, 1, 0, 0)), portOut(8, 4, bytes()))
        for (one in expected) assertContentEquals(one, packet())
        assertEquals(listOf("Ceiling: its cable is there, with this Mac's address 127.0.0.1"), said)
    }

    @Test
    fun `without a file nothing is sent, and nothing is said of a cable`() {
        plan = null
        val ceiling = ceiling()
        repeat(2) { ceiling.check(); ceiling.send(frame) }
        assertEquals(emptyList<Any>() to emptyList<String>(), got() to said.toList())
    }

    @Test
    fun `a cable that is not there is said once, tried again, and it goes on when it is back`() {
        here = false
        val ceiling = ceiling()
        repeat(3) { ceiling.check(); ceiling.send(frame) }
        assertEquals(emptyList(), got())
        here = true; ceiling.check(); ceiling.send(frame)
        assertEquals(shown, got())
        here = false; repeat(2) { ceiling.check(); ceiling.send(frame) }
        assertEquals(emptyList(), got())
        here = true; ceiling.check(); ceiling.send(frame)
        assertEquals(shown, got())
        val gone = "Ceiling: this Mac has no address 127.0.0.1, so nothing goes to the ceiling. Look at the adapter on the ceiling's cable; it is tried again every second"
        val there = "Ceiling: its cable is there, with this Mac's address 127.0.0.1"
        assertEquals(listOf(gone, there, gone, there), said)
    }

    @Test
    fun `an address that is nobody's here is not on this Mac, and its own is`() {
        assertEquals(listOf(true, false, false), listOf("127.0.0.1", "203.0.113.1", "0.0.0.0").map { onThisMac(InetAddress.getByName(it)) })
    }

    @Test
    fun `an address that goes between the look and the bind ends nothing`() {
        plan = CeilingPlan.of(CEILING.replace("\"bind\":\"127.0.0.1\"", "\"bind\":\"203.0.113.1\"")) // `here` says it is on this Mac
        val ceiling = ceiling()
        repeat(2) { ceiling.check(); ceiling.send(frame) }
        assertTrue(said.single().startsWith("Ceiling: nothing goes to the ceiling ("), "$said")
        plan = CeilingPlan.of(CEILING.replace("127.0.0.2", "127.0.0.1"))
        ceiling.check(); ceiling.send(frame)
        assertEquals(shown, got())
    }

    @Test
    fun `a box that gets nothing is said once, the others go on, and it is well again after ten seconds without a failure`() {
        // From a socket of the loopback the system sends nothing to an address elsewhere: it is an error, and no packet leaves
        plan = plan!!.let { CeilingPlan(it.text, it.bind, listOf(Run("40", InetAddress.getByName("203.0.113.1"), 1, listOf(316))) + it.runs) }
        val ceiling = ceiling()
        repeat(3) { ceiling.check(); ceiling.send(frame) }
        assertEquals(shown + shown + shown, got())
        val there = "Ceiling: its cable is there, with this Mac's address 127.0.0.1"
        assertEquals(there, said[0])
        assertTrue(said[1].startsWith("Ceiling: nothing gets out to box 40 ("), "$said")
        assertEquals(2, said.size, "$said")
        // The box is where it can be reached from now on, and the old address was told to go dark: the last failure, at 101
        plan = plan!!.let { CeilingPlan(it.text, it.bind, listOf(Run("40", LOOPBACK, 2, listOf(316))) + it.runs.drop(1)) }
        for (second in 1..12) { now += 1; ceiling.check(); ceiling.send(frame); assertEquals(if (second < 11) 2 else 3, said.size, "after $second s: $said") }
        assertEquals(there, said.last())
    }

    @Test
    fun `after a failure it goes on with a new socket, for the address may have been gone for a moment`() {
        val whole = plan!!
        val ceiling = ceiling()
        fun from() = DatagramPacket(ByteArray(1000), 1000).also(box::receive).port
        ceiling.check(); ceiling.send(frame)
        val first = from(); from()
        ceiling.check(); ceiling.send(frame)
        assertEquals(listOf(first, first), listOf(from(), from()))
        plan = CeilingPlan(whole.text, whole.bind, listOf(Run("40", InetAddress.getByName("203.0.113.1"), 1, listOf(316))) + whole.runs)
        ceiling.check(); ceiling.send(frame)
        val second = from(); from()
        ceiling.check(); ceiling.send(frame)
        assertTrue(from() != second)
    }

    @Test
    fun `a box that is no longer in the file is not said to fail`() {
        val whole = plan!!
        plan = CeilingPlan(whole.text, whole.bind, listOf(Run("40", InetAddress.getByName("203.0.113.1"), 1, listOf(316))) + whole.runs)
        val ceiling = ceiling()
        ceiling.check(); ceiling.send(frame); ceiling.check()
        assertTrue("box 40" in said.last(), "$said")
        plan = whole
        ceiling.check()
        assertEquals("Ceiling: its cable is there, with this Mac's address 127.0.0.1", said.last())
    }

    @Test
    fun `another plan is taken at once, and an output it no longer has goes dark`() {
        val ceiling = ceiling()
        ceiling.check(); ceiling.send(frame)
        plan = plan!!.let { CeilingPlan(it.text, it.bind, it.runs.drop(1)) }
        ceiling.check(); ceiling.send(frame)
        assertEquals(shown + listOf(listOf(1) + List(9) { 0 }) + shown.drop(1), got())
        plan = null
        ceiling.check(); ceiling.send(frame)
        assertEquals(listOf(listOf(8) + List(9) { 0 }), got())
    }

    @Test
    fun `the ceiling gets each frame Art-Net gets, and fades to the same rest look`() {
        DatagramSocket(InetSocketAddress(LOOPBACK, 0)).use { node ->
            node.soTimeout = 2000
            fun stage() = DatagramPacket(ByteArray(530), 530).also(node::receive).data.drop(18 + 316).map { it.toUByte().toInt() }
            val lights = Lights { now }
            val ceiling = ceiling().also { it.check() }
            ArtNet(LOOPBACK, 0, lights, {}, node.localPort, ceiling = ceiling::send).use { sender ->
                val page = lights.Page()
                sender.tick()
                assertEquals(emptyList(), got(), "before the first frame")
                page.text("""{"t":"rest","dmx":"${Base64.getEncoder().encodeToString(dmx(317 to 100, 509 to 90))}"}""")
                page.frame(frame)
                for ((after, one, last) in listOf(Triple(0.0, 10, 30), Triple(2.0, 10, 30), Triple(3.0, 55, 60), Triple(5.0, 100, 90))) {
                    now = 100 + after
                    sender.tick()
                    val stage = stage()
                    assertEquals(listOf(one, last), listOf(stage[0], stage[509 - 317]))
                    assertEquals(listOf(one, last), got().let { (a, b) -> listOf(a[1], b[7]) }, "after $after s")
                }
            }
        }
    }

    @Test
    fun `Art-Net keeps its pace while the ceiling's side fails, and is slow to find that out`() {
        DatagramSocket(InetSocketAddress(LOOPBACK, 0)).use { node ->
            node.soTimeout = 5000
            val many = plan!!.let { p -> CeilingPlan(p.text, p.bind, List(24) { p.runs[it % 2] }) }
            plan = many
            // No packet can go to port 0, and a slow disk and a slow list of the networks are waited for
            val ceiling = Ceiling({ Thread.sleep(50); plan }, said::add, 0, { now }, { Thread.sleep(50); here }).also { closing += it }
            val on = AtomicBoolean(true)
            val trouble = thread { var i = 0; while (on.get()) { here = i % 3 != 0; plan = if (i % 5 == 0) null else many; ceiling.check(); i++; Thread.sleep(5) } }
            val lights = Lights().also { it.Page().frame(frame) }
            ArtNet(LOOPBACK, 0, lights, {}, node.localPort, ceiling = ceiling::send).use { sender ->
                sender.start()
                fun next() = DatagramPacket(ByteArray(530), 530).also(node::receive).data[12].toUByte().toInt()
                val first = next()
                val begin = System.nanoTime()
                val sequence = listOf(first) + List(80) { next() }
                val seconds = (System.nanoTime() - begin) / 1e9
                on.set(false); trouble.join()
                assertEquals((1..81).toList(), sequence)
                assertTrue(seconds in 1.9..3.0, "80 steps took $seconds s")
                assertTrue(said.any { "nothing gets out to box 41" in it } && said.any { "no address" in it }, "${said.toSet()}")
            }
        }
    }
}

class CeilingServerTest {
    @TempDir lateinit var dir: Path
    private val servers = mutableListOf<Server>()

    @AfterTest fun stop() = servers.forEach { it.stop() }

    private fun serve(lights: Lights?) = Server(Hub(), local = dir, port = 0, lights = lights).also { servers += it }.start()

    private fun ask(port: Int): Pair<Int, String> = HttpClient.newHttpClient()
        .send(HttpRequest.newBuilder(URI("http://127.0.0.1:$port/local/ceiling.json")).build(), HttpResponse.BodyHandlers.ofString())
        .let { it.statusCode() to it.body() }

    @Test
    fun `the page gets the ceiling file that is in use, letter for letter`() {
        val port = serve(Lights())
        val file = dir.resolve("ceiling.json")
        assertEquals(204 to "", ask(port))
        file.writeText(CEILING); assertEquals(200 to CEILING, ask(port))
        file.writeText("{"); assertEquals(200 to CEILING, ask(port), "the bridge sends by the last good one, so the page plans with it too")
        file.deleteExisting(); assertEquals(204 to "", ask(port))
    }

    @Test
    fun `without the lights there is no ceiling`() {
        dir.resolve("ceiling.json").writeText(CEILING)
        assertEquals(404, ask(serve(null)).first)
    }
}
