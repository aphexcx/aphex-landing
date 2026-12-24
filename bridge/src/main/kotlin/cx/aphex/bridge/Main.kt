package cx.aphex.bridge

import java.nio.file.Path
import kotlin.io.path.exists
import kotlin.io.path.readText
import kotlin.system.exitProcess

private const val USAGE = """
bridge library <rekordbox share folder> --out <folder> [--match <text>]
    One analysis file per track of a rekordbox collection on this Mac, and index.tsv beside them.
    The share folder is usually ~/Library/Pioneer/rekordbox/share
"""

class UsageError(message: String) : Exception(message)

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

val localData: Path = Path.of(System.getProperty("user.home"), ".aphex-live")

/** `~` is the shell's to open, but not inside quotes or after an `=`. */
private fun path(text: String): Path =
    Path.of(if (text.startsWith("~/")) System.getProperty("user.home") + text.drop(1) else text).toAbsolutePath().normalize()

private fun library(args: List<String>) {
    val words = Words(args, setOf("--out", "--match"))
    val share = path(words.alone.singleOrNull() ?: throw UsageError("library needs one share folder"))
    val out = path(words["--out"] ?: throw UsageError("library needs --out <folder>"))
    val masterDb = share.resolveSibling("master.db")
    if (!masterDb.exists()) throw UsageError("there is no rekordbox collection at $masterDb")
    val keyFile = localData.resolve("rekordbox.key")
    if (!keyFile.exists()) throw UsageError("$keyFile is missing: it holds the key of rekordbox's collection (bridge/README.md says where it comes from)")

    val result = Library(share, RekordboxDb.tracks(masterDb, keyFile.readText().trim())).write(out, words["--match"])
    fun with(part: (TrackAnalysis) -> Any?) = result.lines.count { part(it.analysis) != null }
    println("${result.written} tracks written to $out")
    println("  with a three-band waveform: ${with { it.wave }}, with phrases: ${with { it.phrases }}, with vocal positions: ${with { it.vocal }}")
    println("  left out: ${result.noBeatGrid} without a beat grid, ${result.sameId} second copies of a track, ${result.failed.size} unreadable")
    result.failed.forEach { println("  unreadable: $it") }
}

fun main(args: Array<String>) {
    try {
        when (args.firstOrNull()) {
            "library" -> library(args.drop(1))
            else -> throw UsageError("say what to do")
        }
    } catch (e: UsageError) {
        System.err.println("bridge: ${e.message}\n$USAGE")
        exitProcess(2)
    }
}
