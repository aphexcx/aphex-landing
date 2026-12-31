package cx.aphex.bridge

import java.nio.file.Path
import kotlin.io.path.createDirectories
import kotlin.io.path.listDirectoryEntries
import kotlin.io.path.name
import kotlin.io.path.readBytes
import kotlin.io.path.readLines
import kotlin.io.path.readText
import kotlin.io.path.writeBytes
import kotlin.test.Test
import kotlin.test.assertEquals
import kotlin.test.assertFails
import kotlin.test.assertNull
import org.junit.jupiter.api.io.TempDir

class LibraryTest {
    @TempDir lateinit var dir: Path

    private val beats = MadeUp.steadyBeats(64, 140.0)

    private fun analysisFiles(folder: String, dat: ByteArray?, ext: ByteArray? = null, ex2: ByteArray? = null): String {
        val at = dir.resolve("share/PIONEER/USBANLZ/$folder").createDirectories()
        dat?.let { at.resolve("ANLZ0000.DAT").writeBytes(it) }
        ext?.let { at.resolve("ANLZ0000.EXT").writeBytes(it) }
        ex2?.let { at.resolve("ANLZ0000.2EX").writeBytes(it) }
        return "/PIONEER/USBANLZ/$folder/ANLZ0000.DAT"
    }

    /** A collection as rekordbox keeps it: encrypted, with only the columns we read. */
    private fun collection(rows: List<LibraryTrack>, deleted: List<LibraryTrack> = emptyList()): Path {
        val file = dir.resolve("master.db")
        RekordboxDb.open(file, KEY).use { db ->
            db.createStatement().use {
                it.executeUpdate("CREATE TABLE djmdArtist (ID TEXT, Name TEXT)")
                it.executeUpdate("CREATE TABLE djmdContent (Title TEXT, ArtistID TEXT, Length INTEGER, BPM INTEGER, AnalysisDataPath TEXT, FolderPath TEXT, rb_local_deleted INTEGER)")
            }
            (rows.map { it to 0 } + deleted.map { it to 1 }).forEachIndexed { i, (track, gone) ->
                if (track.artist != "") db.prepareStatement("INSERT INTO djmdArtist VALUES (?, ?)").use {
                    it.setString(1, "a$i"); it.setString(2, track.artist); it.executeUpdate()
                }
                db.prepareStatement("INSERT INTO djmdContent VALUES (?, ?, ?, ?, ?, ?, ?)").use {
                    it.setString(1, track.title); it.setString(2, "a$i"); it.setInt(3, track.durationSec)
                    it.setInt(4, Math.round(track.bpm * 100).toInt()); it.setString(5, track.analysis)
                    it.setString(6, track.audio); it.setInt(7, gone); it.executeUpdate()
                }
            }
        }
        return file
    }

    private fun track(title: String, analysis: String, artist: String = "Nobody", seconds: Int = 300) =
        LibraryTrack(title, artist, seconds, 140.05, analysis, "/music/$title.wav")

    @Test
    fun `a collection becomes one file per track, and rekordbox's files stay as they were`() {
        val whole = analysisFiles(
            "000/whole",
            MadeUp.file(MadeUp.beatGrid(beats, 140.0)),
            MadeUp.file(MadeUp.phrases(1, 65, listOf(MadeUp.RawPhrase(1, 1, k1 = 1), MadeUp.RawPhrase(33, 5, k1 = 1)))),
            MadeUp.file(MadeUp.wave(List(300) { Triple(it % 256, 2, 1) }), MadeUp.vocalConfig(), MadeUp.vocal(listOf(0, 4, 2))),
        )
        val gridOnly = analysisFiles("000/grid", MadeUp.file(MadeUp.beatGrid(beats, 140.0)))
        val db = collection(
            listOf(track("Whole", whole), track("Only a Grid", gridOnly, artist = "")),
            deleted = listOf(track("Thrown Away", whole)),
        )
        val before = db.readBytes()

        val out = dir.resolve("out")
        val result = Library(dir.resolve("share"), RekordboxDb.tracks(db, KEY), dir.resolve("Dropbox")).write(out)

        assertEquals(2, result.written)
        val read = result.lines.associate { it.analysis.title to json.decodeFromString<TrackAnalysis>(out.resolve(it.file).readText()) }
        val w = read.getValue("Whole")
        assertEquals("Whole|Nobody|300", w.id)
        assertEquals(140.05, w.bpm)
        assertEquals(beats, w.beats)
        assertEquals(300, w.wave!!.low.size)
        assertEquals(listOf(0, 32), w.phrases!!.items.map { it.beat })
        assertEquals(Bytes(byteArrayOf(0, 4, 2)), w.vocal!!.values)
        val g = read.getValue("Only a Grid")
        assertEquals("Only a Grid||300", g.id)
        assertNull(g.wave); assertNull(g.phrases); assertNull(g.vocal)

        assertEquals(3, out.resolve("index.tsv").readLines().size)
        assertEquals(Bytes(before), Bytes(db.readBytes()))
    }

    @Test
    fun `the page gets base64 for bytes and null for what is not there`() {
        val text = json.encodeToString(
            TrackAnalysis.of("T", "A", 12.4, 140.0, listOf(GridBeat(30, 1)), Wave(Bytes(byteArrayOf(-1)), Bytes(byteArrayOf(1)), Bytes(byteArrayOf(2)), 150.0), null, null),
        )
        assertEquals(
            """{"id":"T|A|12","title":"T","artist":"A","durationSec":12.4,"bpm":140.0,"beats":[{"ms":30,"bar":1}],""" +
                """"wave":{"low":"/w==","mid":"AQ==","high":"Ag==","perSecond":150.0},"phrases":null,"vocal":null,"key":null,"cues":null}""",
            text,
        )
    }

    @Test
    fun `one bad track does not cost the others, and a second copy of a track gives way to the fuller one`() {
        val good = analysisFiles("001/good", MadeUp.file(MadeUp.beatGrid(beats, 140.0)))
        val fuller = analysisFiles("001/fuller", MadeUp.file(MadeUp.beatGrid(beats, 140.0)), ex2 = MadeUp.file(MadeUp.vocal(listOf(1))))
        val bad = analysisFiles("001/bad", "junk that is no analysis".toByteArray())
        val noGrid = analysisFiles("001/nogrid", MadeUp.file(MadeUp.beatGrid(emptyList(), 140.0)))
        val tracks = listOf(track("Twice", good), track("Twice", fuller), track("Bad", bad), track("No Grid", noGrid))

        val result = Library(dir.resolve("share"), tracks, dir.resolve("Dropbox")).write(dir.resolve("out"))

        assertEquals(listOf("Twice"), result.lines.map { it.analysis.title })
        assertEquals(Bytes(byteArrayOf(1)), result.lines.single().analysis.vocal!!.values)
        assertEquals(listOf(1, 1, 1), listOf(result.noBeatGrid, result.sameId, result.failed.size))
        assertEquals(2, dir.resolve("out").listDirectoryEntries().size)
    }

    @Test
    fun `match takes the tracks that have every word, in any case`() {
        val at = analysisFiles("002/a", MadeUp.file(MadeUp.beatGrid(beats, 140.0)))
        val tracks = listOf(track("Silver Lines", at), track("Silver", at, artist = "Someone"), track("Lead", at))
        val result = Library(dir.resolve("share"), tracks, dir.resolve("Dropbox")).write(dir.resolve("out"), match = "silver NOBODY")
        assertEquals(listOf("Silver Lines"), result.lines.map { it.analysis.title })
        assertEquals("nobody-silver-lines-", result.lines.single().file.substring(0, 20))
        assertEquals(listOf("index.tsv", result.lines.single().file), dir.resolve("out").listDirectoryEntries().map { it.name }.sorted())
    }

    @Test
    fun `the index says where the audio is on this Mac, also for a path from the Dropbox folder on or with the other AIFF ending`() {
        val at = analysisFiles("003/a", MadeUp.file(MadeUp.beatGrid(beats, 140.0)))
        val dropbox = dir.resolve("Dropbox")
        fun file(path: String) = dir.resolve(path).also { it.parent.createDirectories(); it.writeBytes(byteArrayOf(0)) }.toString()
        val local = file("local/Here.wav")
        val cases = listOf(
            local to local,
            "/Music/Cloud.aiff" to file("Dropbox/Music/Cloud.aiff"),
            "/Music/Shorter.aiff" to file("Dropbox/Music/Shorter.aif"),
            "$dir/local/Longer.aif" to file("local/Longer.aiff"),
            // Nowhere on this Mac: as rekordbox has it
            "/Music/Gone.aiff" to "/Music/Gone.aiff",
            "/Music" to "/Music",
            "spotify:track:1" to "spotify:track:1",
            "" to "",
        )
        val tracks = cases.mapIndexed { i, (says, _) -> LibraryTrack("T$i", "Nobody", 300, 140.0, at, says) }
        val out = dir.resolve("out")
        val result = Library(dir.resolve("share"), tracks, dropbox).write(out)

        val index = out.resolve("index.tsv").readLines().drop(1).map { it.split('\t') }.associate { it[1].substringBefore('|') to it[7] }
        assertEquals(cases.mapIndexed { i, (_, found) -> "T$i" to found }.toMap(), index)
        assertEquals(4, result.withAudio)
    }

    @Test
    fun `a wrong key fails instead of giving an empty collection`() {
        val db = collection(listOf(track("T", "/PIONEER/USBANLZ/x/ANLZ0000.DAT")))
        assertFails { RekordboxDb.tracks(db, "another key") }
    }

    companion object { const val KEY = "a-made-up-key" }
}
