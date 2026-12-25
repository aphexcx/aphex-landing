package cx.aphex.bridge

import java.nio.file.Path
import java.security.MessageDigest
import kotlin.io.path.createDirectories
import kotlin.io.path.exists
import kotlin.io.path.isRegularFile
import kotlin.io.path.readBytes
import kotlin.io.path.writeText

/**
 * `library`: one [TrackAnalysis] file per track of a rekordbox collection on this Mac, and `index.tsv`, which says which
 * file is which track, what is in it and where its audio is. rekordbox's own files are only read. `dropbox` is the folder
 * that the paths of its cloud library start in.
 */
class Library(private val share: Path, private val collection: List<LibraryTrack>, private val dropbox: Path) {
    class Result(val written: Int, val noBeatGrid: Int, val sameId: Int, val failed: List<String>, val lines: List<IndexLine>) {
        /** How many of the tracks have their audio file on this Mac. */
        val withAudio = lines.count { Path.of(it.audio).isRegularFile() }
    }

    class IndexLine(val file: String, val analysis: TrackAnalysis, val audio: String) {
        override fun toString() = listOf(
            file, analysis.id, analysis.bpm, analysis.beats.size,
            if (analysis.wave != null) "wave" else "-",
            if (analysis.phrases != null) "phrases" else "-",
            if (analysis.vocal != null) "vocal" else "-",
            audio,
        ).joinToString("\t") { it.toString().replace('\t', ' ') }
    }

    fun write(out: Path, match: String? = null): Result {
        out.createDirectories()
        val wanted = collection.filter { match == null || it.matches(match) }
        val read = wanted.parallelStream().map { track -> track to runCatching { analysis(track) } }.toList()

        val failed = read.mapNotNull { (track, result) ->
            result.exceptionOrNull()?.let { "${track.title} (${track.analysis}): ${it.message}" }
        }
        val whole = read.mapNotNull { (track, result) -> result.getOrNull()?.let { track to it } }
        val (gridded, bare) = whole.partition { (_, analysis) -> analysis.beats.isNotEmpty() }

        // The page tells tracks apart by id alone, so of two copies of one track the fuller one stays.
        val lines = gridded.groupBy { (_, analysis) -> analysis.id }.values
            .map { copies -> copies.maxBy { (_, a) -> listOfNotNull(a.wave, a.phrases, a.vocal).size } }
            .map { (track, analysis) -> IndexLine(fileName(analysis), analysis, onThisMac(track.audio)) }
            .sortedBy { it.file }

        lines.parallelStream().forEach { out.resolve(it.file).writeText(json.encodeToString(it.analysis)) }
        out.resolve("index.tsv").writeText(
            (listOf("file\tid\tbpm\tbeats\twave\tphrases\tvocal\taudio") + lines).joinToString("\n", postfix = "\n"),
        )
        return Result(lines.size, bare.size, gridded.size - lines.size, failed, lines)
    }

    /**
     * Where the audio file lies. rekordbox keeps a path of its cloud library from the Dropbox folder on ("/Music/x.aiff"), and
     * the file may have the other AIFF ending. What is nowhere here (a stream, a stick that is out) stays as rekordbox has it.
     */
    private fun onThisMac(audio: String): String {
        val other = if (audio.endsWith(".aiff")) audio.dropLast(1) else if (audio.endsWith(".aif")) "${audio}f" else audio
        return listOf(audio, "$dropbox$audio", other, "$dropbox$other").firstOrNull { Path.of(it).isRegularFile() } ?: audio
    }

    private fun LibraryTrack.matches(text: String): Boolean {
        val hay = "$title $artist $audio".lowercase()
        return text.lowercase().split(' ').all { it in hay }
    }

    private fun analysis(track: LibraryTrack): TrackAnalysis {
        val dat = sections(track, ".DAT")
        val ext = sections(track, ".EXT")
        val ex2 = sections(track, ".2EX")
        return TrackAnalysis.of(
            track.title, track.artist, track.durationSec.toDouble(), track.bpm,
            beats = Anlz.beats(dat["PQTZ"]),
            wave = Anlz.wave(ex2["PWV7"]),
            phrases = Anlz.phrases(ext["PSSI"]),
            vocal = Anlz.vocal(ex2["PVDI"]),
        )
    }

    private fun sections(track: LibraryTrack, extension: String) =
        share.resolve(track.analysis.removePrefix("/").removeSuffix(".DAT") + extension)
            .let { if (it.exists()) Anlz.sections(it.readBytes()) else emptyMap() }

    companion object {
        /** Safe in a URL and readable in a folder; the end is from the id, so two tracks never share a file. */
        fun fileName(analysis: TrackAnalysis): String {
            val readable = "${analysis.artist} ${analysis.title}".lowercase()
                .replace(Regex("[^a-z0-9]+"), "-").trim('-').take(70).trimEnd('-')
            val hash = MessageDigest.getInstance("SHA-256").digest(analysis.id.toByteArray())
                .take(4).joinToString("") { "%02x".format(it) }
            return "$readable-$hash.json".trimStart('-')
        }
    }
}
