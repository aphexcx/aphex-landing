package cx.aphex.bridge

import java.net.Socket
import java.net.URI
import java.net.http.HttpClient
import java.net.http.HttpRequest
import java.net.http.HttpResponse
import java.net.http.WebSocket
import java.net.http.WebSocketHandshakeException
import java.nio.ByteBuffer
import java.nio.file.Files
import java.nio.file.Path
import java.util.concurrent.CompletableFuture
import java.util.concurrent.CompletionException
import java.util.concurrent.CompletionStage
import java.util.concurrent.LinkedBlockingQueue
import java.util.concurrent.TimeUnit
import kotlin.io.path.createDirectories
import kotlin.io.path.readLines
import kotlin.io.path.writeBytes
import kotlin.io.path.writeLines
import kotlin.io.path.writeText
import kotlin.test.AfterTest
import kotlin.test.Test
import kotlin.test.assertEquals
import kotlin.test.assertFailsWith
import kotlin.test.assertTrue
import org.junit.jupiter.api.io.TempDir

/** A page's end of a socket. */
class Client(port: Int, origin: String? = "http://127.0.0.1:$port", path: String = "/deck") : WebSocket.Listener {
    private val texts = LinkedBlockingQueue<String>()
    private val part = StringBuilder()
    val closed = CompletableFuture<Unit>()
    private val socket: WebSocket = HttpClient.newHttpClient().newWebSocketBuilder()
        .apply { if (origin != null) header("Origin", origin) }
        .buildAsync(URI("ws://127.0.0.1:$port$path"), this).join()

    override fun onText(webSocket: WebSocket, data: CharSequence, last: Boolean): CompletionStage<*>? {
        part.append(data)
        if (last) { texts += part.toString(); part.clear() }
        webSocket.request(1)
        return null
    }

    override fun onClose(webSocket: WebSocket, statusCode: Int, reason: String): CompletionStage<*>? { closed.complete(Unit); return null }
    override fun onError(webSocket: WebSocket, error: Throwable) { closed.complete(Unit) }

    fun text(): String = texts.poll(5, TimeUnit.SECONDS) ?: error("no message came")
    fun next(): Frame = json.decodeFromString(text())
    fun next(count: Int) = List(count) { next() }
    fun send(bytes: ByteArray) { socket.sendBinary(ByteBuffer.wrap(bytes), true).join() }
    fun send(text: String) { socket.sendText(text, true).join() }
    fun leave() { socket.sendClose(WebSocket.NORMAL_CLOSURE, "").join(); closed.get(5, TimeUnit.SECONDS) }
}

class ServerTest {
    @TempDir lateinit var dir: Path
    private val hub = Hub()
    private val servers = mutableListOf<Server>()

    /** What a page that connects now is told: all of it, for the hub hands it over at once. */
    private fun state(): List<Frame> {
        val page = hub.connect()
        return generateSequence { page.tryReceive().getOrNull() }.map { json.decodeFromString<Frame>(it) }.toList().also { hub.disconnect(page) }
    }

    private fun serve(server: Server) = server.also { servers += it }.start()

    @AfterTest fun stop() = servers.forEach { it.stop() }

    private val analysis = TrackAnalysis.of("Made Up", "Nobody", 300.0, 140.0, MadeUp.steadyBeats(8, 140.0), null, null, null)
    private val pos = Pos(1, "a", 183042.5, 138.02, true, null, false, 5123.456, synced = true, loop = Loop(180_000, 184_000), pitch = -1.25)

    private fun get(port: Int, path: String, vararg headers: String): HttpResponse<String> =
        HttpClient.newHttpClient().send(
            HttpRequest.newBuilder(URI("http://127.0.0.1:$port$path")).apply { if (headers.isNotEmpty()) headers(*headers) }.build(),
            HttpResponse.BodyHandlers.ofString(),
        )

    @Test
    fun `the frames are the contract's, letter for letter`() {
        assertEquals("""{"t":"hello","v":1,"player":5}""", Hello(1, 5).text())
        assertEquals("""{"t":"devices","decks":[{"n":1,"name":"CDJ-3000"}],"mixer":true}""", Devices(listOf(Deck(1, "CDJ-3000")), true).text())
        assertEquals("""{"t":"track","deck":1,"ref":null,"analysis":null}""", TrackFrame(1, null, null).text())
        assertEquals("""{"t":"pos","deck":1,"ref":"a","ms":183042.5,"bpm":138.02,"playing":true,"onAir":null,"master":false,"at":5123.456,"synced":true,"cued":false,"loop":{"from":180000,"to":184000},"pitch":-1.25}""", pos.text())
        assertEquals("""{"t":"unheard","say":"why"}""", Unheard("why").text())
        assertEquals("""{"t":"unheard","say":null}""", Unheard(null).text())
    }

    @Test
    fun `a recording from before the decks told their sync, cue and loop still plays`() {
        val old = """{"at":7.5,"t":"pos","deck":1,"ref":"a","ms":1000.0,"bpm":140.0,"playing":true,"onAir":true,"master":true}"""
        assertEquals(Pos(1, "a", 1000.0, 140.0, true, true, true, 7.5), RecordedFrame.of(old).frame)
        val track = """{"at":1.0,"t":"track","deck":1,"ref":"a","analysis":{"id":"T|A|12","title":"T","artist":"A","durationSec":12.4,"bpm":140.0,"beats":[],"wave":null,"phrases":null,"vocal":null}}"""
        assertEquals(TrackFrame(1, "a", TrackAnalysis.of("T", "A", 12.4, 140.0, emptyList(), null, null, null)), RecordedFrame.of(track).frame)
    }

    @Test
    fun `a page that comes late is told what stands, then what happens`() {
        val port = serve(Server(hub, port = 0))
        hub.send(Hello(1, 5)); hub.send(Devices(emptyList(), false)); hub.send(TrackFrame(1, null, null)); hub.send(TrackFrame(1, "a", analysis))
        hub.send(pos.copy(ms = 1.0)); hub.send(pos)
        val page = Client(port)
        assertEquals(listOf(Hello(1, 5), Devices(emptyList(), false), TrackFrame(1, "a", analysis), pos), page.next(4))
        hub.send(pos.copy(ms = 2.0))
        assertEquals(pos.copy(ms = 2.0), page.next())
        page.leave()
    }

    @Test
    fun `that the decks are not heard is told to a page that comes while it lasts, and to none after it`() {
        hub.send(Hello(1, 5)); hub.send(Unheard("why"))
        assertEquals(listOf(Hello(1, 5), Unheard("why")), state())
        hub.send(Unheard(null))
        assertEquals(listOf<Frame>(Hello(1, 5)), state())
        hub.send(Unheard("why"))
        val page = hub.connect()
        hub.forget() // a replay from the top: a page that is still here must not go on saying it
        assertEquals(listOf(Hello(1, 5), Unheard("why"), Unheard(null)).map { it.text() }, List(3) { page.tryReceive().getOrNull() })
        assertEquals(emptyList(), state())
    }

    @Test
    fun `an unloaded deck has no old position for the next page`() {
        hub.send(TrackFrame(1, "a", analysis)); hub.send(pos); hub.send(TrackFrame(1, null, null))
        assertEquals(listOf<Frame>(TrackFrame(1, null, null)), state())
    }

    @Test
    fun `a page that comes while the decks are found again gets the data and the position we have`() {
        fun told(vararg frames: Frame) = assertEquals(frames.toList(), state())
        hub.send(TrackFrame(1, null, null)) // the first word of a deck, and it holds none: else its positions mean nothing to the page
        told(TrackFrame(1, null, null))
        hub.send(TrackFrame(1, "a", analysis)); hub.send(pos)
        hub.send(TrackFrame(1, "a", null)) // the same track: that its data is asked for again is no news
        told(TrackFrame(1, "a", analysis), pos)
        val more = analysis.copy(phrases = Phrases("high", 8, emptyList()))
        hub.send(TrackFrame(1, "a", more))
        told(TrackFrame(1, "a", more), pos)
        hub.send(TrackFrame(1, "b", null)) // another one: nothing of the old one stays
        told(TrackFrame(1, "b", null))
        hub.send(TrackFrame(1, null, null)); hub.send(TrackFrame(1, null, null))
        told(TrackFrame(1, null, null))
        hub.send(pos); hub.send(TrackFrame(1, "a", null)) // its position was here before its name
        told(TrackFrame(1, "a", null), pos)
    }

    @Test
    fun `a page of another site gets nothing`() {
        val port = serve(Server(hub, port = 0))
        val refused = assertFailsWith<CompletionException> { Client(port, origin = "https://elsewhere.example") }
        assertEquals(403, (refused.cause as WebSocketHandshakeException).response.statusCode())
        assertEquals(403, get(port, "/local/pairing.json", "Origin", "https://elsewhere.example").statusCode())
        assertEquals(200, get(port, "/local/pairing.json", "Origin", "http://localhost:8080").statusCode())
    }

    /** The answer to a request written by hand: Java's own client sends no empty Origin and no Host but the true one. */
    private fun status(port: Int, path: String, host: String, origin: String?, method: String = "GET"): Int = Socket("127.0.0.1", port).use { socket ->
        val lines = listOfNotNull(
            "$method $path HTTP/1.1", "Host: $host", origin?.let { "Origin: $it" }, "Upgrade: websocket", "Connection: Upgrade",
            "Sec-WebSocket-Version: 13", "Sec-WebSocket-Key: AAAAAAAAAAAAAAAAAAAAAA==",
        )
        socket.soTimeout = 5000
        socket.getOutputStream().write(lines.joinToString("\r\n", postfix = "\r\n\r\n").toByteArray())
        socket.getInputStream().bufferedReader().readLine().split(' ')[1].toInt()
    }

    @Test
    fun `only this Mac's own names get in, letter for letter`() {
        val port = serve(Server(hub, local = dir, port = 0, lights = Lights()))
        val welcome = listOf(null, "http://127.0.0.1:$port", "http://localhost:$port", "http://localhost:8080", "http://localhost")
        val strangers = listOf(
            "null", "", "file://", "data:", "localhost", "//localhost", "http://127.0.0.1.elsewhere.example",
            "http://localhost.elsewhere.example", "http://localhost@elsewhere.example", "http://localhost:80@elsewhere.example",
            "http://elsewhere.example/localhost", "http://elsewhere.example#@localhost", "http://elsewhere.example\\@localhost",
        )
        val otherHosts = listOf("elsewhere.example:$port", "localhost.elsewhere.example", "localhost@elsewhere.example", "elsewhere.example#@localhost", "")
        val wrong = buildList {
            for ((path, ok) in listOf("/deck" to 101, "/lights" to 101, "/local/pairing.json" to 200, "/local/dmx.json" to 200, "/local/rig.json" to 204)) {
                welcome.forEach { val got = status(port, path, "127.0.0.1:$port", it); if (got != ok) add("$path from '$it': $got") }
                strangers.forEach { val got = status(port, path, "127.0.0.1:$port", it); if (got != 403) add("$path from '$it': $got") }
                otherHosts.forEach { val got = status(port, path, it, null); if (got != 403) add("$path asked as '$it': $got") }
            }
        }
        assertEquals(emptyList(), wrong)
    }

    /** What the page of https://aphex.cx takes from the bridge, and what each answers. */
    private val sevenRoutes = listOf(
        "/deck" to 101, "/lights" to 101, "/local/pairing.json" to 200, "/local/corrections.json" to 200, "/local/rig.json" to 204,
        "/local/ceiling.json" to 204, "/local/dmx.json" to 200,
    )

    @Test
    fun `the public page gets in, letter for letter and to its seven routes alone, and nobody who looks like it`() {
        val site = dir.resolve("site").also { it.resolve("live").createDirectories(); it.resolve("live/index.html").writeText("the page") }
        val media = dir.resolve("media").createDirectories().also { it.resolve("a.wav").writeBytes(ByteArray(8)) }
        val port = serve(Server(hub, site, media, dir, port = 0, lights = Lights()))
        val lookAlikes = listOf(
            "http://aphex.cx", "https://www.aphex.cx", "https://aphex.cx.evil.example", "https://evil.example/https://aphex.cx", "https://aphex.cx@evil.example",
            "https://evilaphex.cx", "https://aphex.cx:443", "https://aphex.cx:8443", "https://aphex.cx/", "HTTPS://APHEX.CX", "https://aphex.cx https://evil.example",
            "https://aphex.cx, https://evil.example", "null", "", "aphex.cx",
        )
        val wrong = buildList {
            fun check(want: Int, method: String, path: String, host: String, origin: String?) {
                val got = status(port, path, host, origin, method)
                if (got != want) add("$method $path asked as '$host' from '$origin': $got, not $want")
            }
            for ((path, ok) in sevenRoutes) {
                check(ok, "GET", path, "127.0.0.1:$port", "https://aphex.cx")
                check(204, "OPTIONS", path, "127.0.0.1:$port", "https://aphex.cx")
                for (method in listOf("GET", "OPTIONS")) lookAlikes.forEach { check(403, method, path, "127.0.0.1:$port", it) }
                for (host in listOf("aphex.cx", "aphex.cx:$port", "127.0.0.1.evil.example")) check(403, "GET", path, host, "https://aphex.cx")
            }
            for (path in listOf("/live/", "/live/index.html", "/media/a.wav", "/local/../media/a.wav", "/local/", "/", "/deck/")) check(403, "GET", path, "127.0.0.1:$port", "https://aphex.cx")
            check(200, "GET", "/media/a.wav", "127.0.0.1:$port", "http://127.0.0.1:$port")
        }
        assertEquals(emptyList(), wrong)
    }

    @Test
    fun `the public page may read the answers, and write the rig, and no other page may`() {
        val port = serve(Server(hub, local = dir, port = 0, lights = Lights()))
        fun ask(method: String, path: String, vararg headers: String, body: String = "") = HttpClient.newHttpClient().send(
            HttpRequest.newBuilder(URI("http://127.0.0.1:$port$path")).headers(*headers).method(method, HttpRequest.BodyPublishers.ofString(body)).build(), HttpResponse.BodyHandlers.ofString())
        fun HttpResponse<*>.says(name: String) = headers().allValues(name)
        val site = arrayOf("Origin", "https://aphex.cx")

        // What Chrome asks before the PUT of the rig room
        val may = ask("OPTIONS", "/local/rig.json", *site, "Access-Control-Request-Method", "PUT", "Access-Control-Request-Headers", "content-type")
        assertEquals(listOf(204, listOf("https://aphex.cx"), listOf("GET, PUT"), listOf("content-type"), listOf("Origin")),
            listOf(may.statusCode(), may.says("Access-Control-Allow-Origin"), may.says("Access-Control-Allow-Methods"), may.says("Access-Control-Allow-Headers"), may.says("Vary")))
        val put = ask("PUT", "/local/rig.json", *site, "Content-Type", "application/json", body = """{"v":1}""")
        assertEquals(200 to listOf("https://aphex.cx"), put.statusCode() to put.says("Access-Control-Allow-Origin"))
        val got = ask("GET", "/local/rig.json", *site)
        assertEquals(Triple(200, """{"v":1}""", listOf("https://aphex.cx")), Triple(got.statusCode(), got.body(), got.says("Access-Control-Allow-Origin")))
        // A refusal is read too, and the lamps are nobody's to write
        assertEquals(400 to listOf("https://aphex.cx"), ask("PUT", "/local/rig.json", *site, body = "no").let { it.statusCode() to it.says("Access-Control-Allow-Origin") })
        assertEquals(405 to listOf("https://aphex.cx"), ask("PUT", "/local/dmx.json", *site).let { it.statusCode() to it.says("Access-Control-Allow-Origin") })

        // The bridge's own page is answered as ever, and a stranger is told nothing
        val own = ask("GET", "/local/rig.json", "Origin", "http://127.0.0.1:$port")
        assertEquals(listOf(200, emptyList<String>(), emptyList<String>()), listOf(own.statusCode(), own.says("Access-Control-Allow-Origin"), own.says("Vary")))
        val stranger = ask("GET", "/local/rig.json", "Origin", "https://aphex.cx.evil.example")
        assertEquals(403 to emptyList(), stranger.statusCode() to stranger.says("Access-Control-Allow-Origin"))
    }

    @Test
    fun `the first message on the decks' socket names the build, where the bridge knows it, and no recording has it`() {
        val build = "0123456789012345678901234567890123456789 1798690000"
        val heard = mutableListOf<Frame>().also { list -> hub.tap(list::add) }
        hub.send(Hello(1, 5))
        val page = Client(serve(Server(hub, port = 0, build = build)))
        assertEquals("""{"t":"build","build":"$build"}""", page.text())
        assertEquals(Hello(1, 5), page.next())
        page.leave()
        assertEquals(listOf<Frame>(Hello(1, 5)), heard)
        val unknown = Client(serve(Server(hub, port = 0)))
        assertEquals(Hello(1, 5), unknown.next())
        unknown.leave()
    }

    @Test
    fun `it serves the page, the media with ranges, and the two local files as they are now`() {
        val site = dir.resolve("site").also { it.resolve("live").createDirectories(); it.resolve(".git").createDirectories() }
        site.resolve("live/index.html").writeText("the page"); site.resolve(".git/config").writeText("not for you")
        dir.resolve("secret.txt").writeText("not for you")
        val elsewhere = dir.resolve("track.wav").also { it.writeBytes(ByteArray(1000) { i -> (48 + i % 10).toByte() }) }
        val media = dir.resolve("media").createDirectories()
        Files.createSymbolicLink(media.resolve("one two.wav"), elsewhere)
        val local = dir.resolve("local").createDirectories()
        val port = serve(Server(hub, site, media, local, port = 0))

        assertEquals("the page", get(port, "/live/").body())
        assertEquals("no-cache", get(port, "/live/").headers().firstValue("Cache-Control").get())
        for (path in listOf("/.git/config", "/../secret.txt", "/%2e%2e/secret.txt", "/media/..%2fsecret.txt", "/media/%2e%2e/secret.txt"))
            assertTrue(get(port, path).let { it.statusCode() >= 400 && "not for you" !in it.body() }, path)

        val part = get(port, "/media/one%20two.wav", "Range", "bytes=10-14")
        assertEquals(206 to "01234", part.statusCode() to part.body())

        assertEquals("{}" to "[]", get(port, "/local/pairing.json").body() to get(port, "/local/corrections.json").body())
        local.resolve("pairing.json").writeText("""{"Made Up|Nobody|300":"black-hole"}""")
        assertEquals("""{"Made Up|Nobody|300":"black-hole"}""", get(port, "/local/pairing.json").body())
    }

    @Test
    fun `a recording is one frame per line with the moment in front, and an older one is kept`() {
        val file = dir.resolve("recordings/set.jsonl")
        val first = Recorder(file)
        listOf(Hello(1, 5), TrackFrame(1, "a", analysis), pos).forEach(first::write)
        val lines = generateSequence { Thread.sleep(50); file.readLines() }.take(100).first { it.size == 3 }
        assertTrue(lines[0].matches(Regex("""\{"at":[\d.E-]+,"t":"hello","v":1,"player":5}""")), lines[0])
        assertEquals("""{"at":5123.456,"t":"pos","deck":1,"ref":"a","ms":183042.5,"bpm":138.02,"playing":true,"onAir":null,"master":false,"synced":true,"cued":false,"loop":{"from":180000,"to":184000},"pitch":-1.25}""", lines[2])
        assertEquals(listOf(Hello(1, 5), TrackFrame(1, "a", analysis), pos), lines.map { RecordedFrame.of(it).frame })
        assertEquals("set-2.jsonl", Recorder(file).file.fileName.toString())
        assertEquals(3, file.readLines().size)
    }

    @Test
    fun `a replay runs at its own pace on this clock, and a reload runs it from the top`() {
        val file = dir.resolve("made-up.jsonl")
        val told = listOf(RecordedFrame(900.0, Hello(1, 5)), RecordedFrame(900.1, TrackFrame(2, "a", analysis))) +
            (0 until 20).map { RecordedFrame(900.2 + it / 50.0, Pos(2, "a", 1000.0 + it * 20, 140.0, true, true, true, 900.2 + it / 50.0)) }
        file.writeLines(told.map { it.line() })
        val replay = Replay(file, hub)
        val port = serve(Server(hub, port = 0, onConnect = replay::pageCame))
        Client(port).next(3) // a tab forgotten in the background
        repeat(2) {
            val before = Clock.seconds()
            val page = Client(port)
            assertEquals(listOf(Hello(1, 5), TrackFrame(2, "a", analysis)), page.next(2))
            val run = page.next(20).map { it as Pos }
            assertEquals((0 until 20).map { i -> 1000.0 + i * 20 }, run.map { it.ms })
            assertTrue(run.first().at - before in 0.2..2.0, "the moments are on this clock")
            assertEquals(0.38, run.last().at - run.first().at, 1e-6)
            assertTrue(Clock.seconds() - run.last().at in 0.0..0.2, "it keeps the pace")
            page.leave()
            Thread.sleep(100)
        }
    }

    @Test
    fun `a line that is no frame is named`() {
        val file = dir.resolve("broken.jsonl")
        file.writeLines(listOf(RecordedFrame(1.0, Hello(1, 5)).line(), """{"at":2.0,"t":"pos","deck":1}""", RecordedFrame(3.0, Hello(1, 5)).line()))
        assertTrue("line 2" in assertFailsWith<java.io.IOException> { Replay(file, hub) }.message!!)
    }

    @Test
    fun `a recording that was cut off in its last line still plays`() {
        val file = dir.resolve("cut.jsonl")
        val whole = listOf(RecordedFrame(1.0, Hello(1, 5)), RecordedFrame(3.5, TrackFrame(1, "a", analysis))).map { it.line() }
        file.writeText(whole.joinToString("\n") + "\n" + whole[1].take(80))
        assertEquals(2.5, Replay(file, hub).seconds)
    }
}
