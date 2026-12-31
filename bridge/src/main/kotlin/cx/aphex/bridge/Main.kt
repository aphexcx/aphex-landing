package cx.aphex.bridge

import java.net.BindException
import java.nio.file.Path
import java.time.LocalTime
import java.time.temporal.ChronoUnit
import java.util.concurrent.Executors
import kotlin.io.path.exists
import kotlin.io.path.isDirectory
import kotlin.io.path.readText
import kotlin.system.exitProcess

private const val USAGE = """
bridge run [--player 5] [--page <built site>] [--media <folder>] [--record <file>] [--lights <address>[:<universe>]]
    Joins the decks' network as one more player and gives its data to the page: https://aphex.cx/live/ on this Mac, or the
    built site that --page names, on http://127.0.0.1:$PORT/live/
    With --lights it also sends the page's lights to the Art-Net node at that address, for example --lights 192.168.4.1,
    and to the room's ceiling when there is a ~/.aphex-live/ceiling.json

bridge replay <recording> [--page <built site>] [--media <folder>] [--lights <address>[:<universe>]]
    The same, from a recording instead of decks. It starts when a page connects, and again when the page is reloaded.

bridge library <rekordbox share folder> --out <folder> [--match <text>] [--dropbox ~/Dropbox]
    One analysis file per track of a rekordbox collection on this Mac, and index.tsv beside them.
    The share folder is usually ~/Library/Pioneer/rekordbox/share. The audio of its cloud library is looked for in --dropbox.
"""

class UsageError(message: String) : Exception(message)

/** The command was right, but it cannot be done now. */
class Trouble(message: String) : Exception(message)

/** The words of a command: the ones that stand alone, and the ones that follow a `--name`. */
class Words(args: List<String>, allowed: Set<String>) {
    val alone = mutableListOf<String>()
    private val named = mutableMapOf<String, String>()

    init {
        val rest = args.iterator()
        while (rest.hasNext()) {
            val word = rest.next()
            if (!word.startsWith("--")) { alone += word; continue }
            if (word !in allowed) throw UsageError("$word is not an option here")
            if (!rest.hasNext()) throw UsageError("$word needs a value")
            named[word] = rest.next()
        }
    }

    operator fun get(name: String) = named[name]
}

/** The commit this program was built from and that commit's time, as git wrote them at the build (build.gradle.kts); null when there was no git. */
private val BUILD = System.getProperty("bridge.build")?.replace('-', ' ')?.ifBlank { null }

val localData: Path = Path.of(System.getProperty("user.home"), ".aphex-live")

/** `~` is the shell's to open, but not inside quotes or after an `=`. */
private fun path(text: String): Path =
    Path.of(if (text.startsWith("~/")) System.getProperty("user.home") + text.drop(1) else text).toAbsolutePath().normalize()

private fun library(args: List<String>) {
    val words = Words(args, setOf("--out", "--match", "--dropbox"))
    val share = path(words.alone.singleOrNull() ?: throw UsageError("library needs one share folder"))
    val out = path(words["--out"] ?: throw UsageError("library needs --out <folder>"))
    val dropbox = folder(words, "--dropbox") ?: path("~/Dropbox")
    val masterDb = share.resolveSibling("master.db")
    if (!masterDb.exists()) throw Trouble("there is no rekordbox collection at $masterDb")
    val keyFile = localData.resolve("rekordbox.key")
    if (!keyFile.exists()) throw Trouble("$keyFile is missing: it holds the key of rekordbox's collection (bridge/README.md says where it comes from)")

    val result = Library(share, RekordboxDb.tracks(masterDb, keyFile.readText().trim()), dropbox).write(out, words["--match"])
    fun with(part: (TrackAnalysis) -> Any?) = result.lines.count { part(it.analysis) != null }
    println("${result.written} tracks written to $out")
    println("  with a three-band waveform: ${with { it.wave }}, with phrases: ${with { it.phrases }}, with vocal positions: ${with { it.vocal }}")
    println("  with their audio file on this Mac: ${result.withAudio}")
    println("  left out: ${result.noBeatGrid} without a beat grid, ${result.sameId} second copies of a track, ${result.failed.size} unreadable")
    result.failed.forEach { println("  unreadable: ${printable(it)}") }
}

/** Names come off a stick or the network: a control character in one must not reach the terminal. */
fun printable(text: String) = text.replace(Regex("\\p{Cc}"), "?")

private val printer = Executors.newSingleThreadExecutor { Thread(it, "terminal").apply { isDaemon = true } }

/** Printed on a thread of its own: a terminal that is held (Ctrl-S) must not hold up the decks' data. */
private fun say(what: String) {
    val line = "${LocalTime.now().truncatedTo(ChronoUnit.SECONDS)}  ${printable(what)}"
    printer.execute { println(line) }
}

private fun folder(words: Words, name: String, mustHold: String? = null): Path? {
    val folder = path(words[name] ?: return null)
    if (!folder.isDirectory()) throw Trouble("$name: there is no folder $folder")
    if (mustHold != null && !folder.resolve(mustHold).exists()) throw Trouble("$name: $folder holds no $mustHold (npm run build makes the site)")
    return folder
}

/** Serves until it is stopped with Ctrl-C. */
private fun serve(words: Words, hub: Hub, onConnect: () -> Unit = {}) {
    val page = folder(words, "--page", mustHold = "dist/visualizer.js")
    val ceilingFile = CeilingFile(localData.resolve("ceiling.json"), ::say)
    val ceiling = Ceiling(ceilingFile::now, ::say)
    val artNet = words["--lights"]?.let {
        val (node, universe) = nodeOf(it) ?: throw UsageError("--lights is the node's address in numbers, with :<universe> behind it if that is not 0")
        ArtNet(node, universe, Lights(), ::say, ceiling = ceiling::send)
    }
    val server = Server(hub, page, folder(words, "--media"), lights = artNet?.lights, ceiling = ceilingFile, build = BUILD, onConnect = onConnect)
    try {
        server.start()
    } catch (e: BindException) {
        throw Trouble("port $PORT is taken: another bridge is running on this Mac")
    }
    say("Open https://aphex.cx/live/ in Chrome on this Mac" + if (page != null) ", or without the internet http://127.0.0.1:$PORT/live/" else ". There is no page here: no --page was given")
    say(if (BUILD != null) "This bridge is of ${BUILD.take(8)}: the page's stats (Shift+H) say if the page is too" else "This bridge does not know what it was built from: there was no git")
    if (artNet != null) { artNet.start(); ceiling.start() }
}

private fun run(args: List<String>) {
    val words = Words(args, setOf("--player", "--page", "--media", "--record", "--lights"))
    if (words.alone.isNotEmpty()) throw UsageError("run does not know ${words.alone.first()}")
    val player = (words["--player"] ?: "5").toIntOrNull()?.takeIf { it in 1..15 } ?: throw UsageError("--player is a number from 1 to 15")
    val hub = Hub()
    words["--record"]?.let { Recorder(path(it)) }?.let { hub.tap(it::write); say("Recording to ${it.file}") }
    hub.tap(Reporter(::say)::frame)
    serve(words, hub)
    say("Looking for decks")
    DeckLink(player, hub, ::say).start()
    Thread.currentThread().join()
}

private fun replay(args: List<String>) {
    val words = Words(args, setOf("--page", "--media", "--lights"))
    val file = path(words.alone.singleOrNull() ?: throw UsageError("replay needs one recording"))
    if (!file.exists()) throw Trouble("there is no recording $file")
    val hub = Hub()
    val replay = Replay(file, hub)
    serve(words, hub, replay::pageCame)
    say("%.0f seconds of decks, from the top for each page that connects".format(replay.seconds))
    Thread.currentThread().join()
}

fun main(args: Array<String>) {
    try {
        when (args.firstOrNull()) {
            "run" -> run(args.drop(1))
            "replay" -> replay(args.drop(1))
            "library" -> library(args.drop(1))
            else -> throw UsageError("say what to do")
        }
    } catch (e: UsageError) {
        System.err.println("bridge: ${e.message}\n$USAGE")
        exitProcess(2)
    } catch (e: Trouble) {
        System.err.println("bridge: ${e.message}")
        exitProcess(1)
    }
}
