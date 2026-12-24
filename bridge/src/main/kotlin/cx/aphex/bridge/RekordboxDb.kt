package cx.aphex.bridge

import java.nio.file.Files
import java.nio.file.Path
import java.sql.Connection
import java.sql.DriverManager
import kotlin.io.path.ExperimentalPathApi
import kotlin.io.path.copyTo
import kotlin.io.path.deleteRecursively
import kotlin.io.path.exists
import kotlin.io.path.fileSize
import kotlin.io.path.getLastModifiedTime

/** What rekordbox's collection knows of a track and its analysis files do not say. `analysis` is the .DAT's path under the share folder. */
data class LibraryTrack(
    val title: String,
    val artist: String,
    val durationSec: Int,
    val bpm: Double,
    val analysis: String,
    val audio: String,
)

/**
 * rekordbox's collection, `master.db`: SQLite under SQLCipher. rekordbox may be running, so we never open the file
 * itself: we copy it with its write-ahead log and read the copy.
 */
object RekordboxDb {
    @OptIn(ExperimentalPathApi::class)
    fun tracks(masterDb: Path, key: String): List<LibraryTrack> {
        val dir = Files.createTempDirectory("aphex-bridge-")
        try {
            val copy = copyAtRest(masterDb, dir)
            return open(copy, key).use(::read)
        } finally {
            dir.deleteRecursively()
        }
    }

    /** Both files belong together only if neither changed while we copied them. */
    private fun copyAtRest(masterDb: Path, dir: Path): Path {
        val log = masterDb.resolveSibling("${masterDb.fileName}-wal")
        fun state() = listOf(masterDb, log).map { if (it.exists()) it.fileSize() to it.getLastModifiedTime() else null }
        repeat(10) {
            val before = state()
            val copy = masterDb.copyTo(dir.resolve("master.db"), overwrite = true)
            val logCopy = dir.resolve("master.db-wal")
            if (log.exists()) log.copyTo(logCopy, overwrite = true) else Files.deleteIfExists(logCopy)
            if (state() == before) return copy
            Thread.sleep(500)
        }
        error("rekordbox kept writing to $masterDb while we copied it; try again in a moment")
    }

    fun open(db: Path, key: String): Connection =
        DriverManager.getConnection("jdbc:sqlite:file:${db.toUri().rawPath}?cipher=sqlcipher&legacy=4&key=$key")

    private fun read(db: Connection): List<LibraryTrack> = db.createStatement().use { statement ->
        val rows = statement.executeQuery(
            """
            SELECT c.Title, a.Name, c.Length, c.BPM, c.AnalysisDataPath, c.FolderPath
            FROM djmdContent c LEFT JOIN djmdArtist a ON a.ID = c.ArtistID
            WHERE c.rb_local_deleted = 0 AND c.AnalysisDataPath <> ''
            ORDER BY c.AnalysisDataPath
            """,
        )
        buildList {
            while (rows.next()) add(
                LibraryTrack(
                    title = rows.getString(1).orEmpty(),
                    artist = rows.getString(2).orEmpty(),
                    durationSec = rows.getInt(3),
                    bpm = rows.getInt(4) / 100.0,
                    analysis = rows.getString(5),
                    audio = rows.getString(6).orEmpty(),
                ),
            )
        }
    }
}
