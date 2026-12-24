package cx.aphex.bridge

import java.io.IOException
import java.nio.file.Path
import java.util.concurrent.LinkedBlockingQueue
import java.util.concurrent.TimeUnit
import kotlin.concurrent.thread
import kotlin.io.path.bufferedReader
import kotlin.io.path.bufferedWriter
import kotlin.io.path.createDirectories
import kotlin.io.path.exists
import kotlin.io.path.extension
import kotlin.io.path.nameWithoutExtension
import org.slf4j.LoggerFactory

private val log = LoggerFactory.getLogger("recording")

/** Writes every frame to a file, on a thread of its own: a slow or full disk costs the recording, never the show. */
class Recorder(wanted: Path) {
    /** An older recording is never written over: a helper started again mid-set begins a file beside the first. */
    val file: Path = generateSequence(1) { it + 1 }
        .map { if (it == 1) wanted else wanted.resolveSibling("${wanted.nameWithoutExtension}-$it.${wanted.extension}") }
        .first { !it.exists() }

    private val queue = LinkedBlockingQueue<RecordedFrame>()

    init {
        file.toAbsolutePath().parent.createDirectories()
        val writer = file.bufferedWriter()
        thread(isDaemon = true, name = "recording") {
            try {
                writer.use {
                    while (true) {
                        val next = queue.poll(1, TimeUnit.SECONDS)
                        if (next == null) { it.flush(); continue }
                        it.write(next.line()); it.newLine()
                        if (queue.isEmpty()) it.flush()
                    }
                }
            } catch (e: IOException) {
                log.error("The recording stopped: {}. The show goes on without it.", e.message)
                failed = true
                queue.clear()
            }
        }
    }

    @Volatile private var failed = false

    fun write(frame: Frame) {
        if (!failed) queue += RecordedFrame((frame as? Pos)?.at ?: Clock.seconds(), frame)
    }
}

/**
 * Plays a recording as if the decks were there, at its own pace, from the top whenever a page connects: a reload of the page
 * is a rerun.
 */
class Replay(file: Path, private val hub: Hub) {
    private val frames = file.bufferedReader().useLines { lines ->
        var broken: String? = null
        lines.withIndex().filter { it.value.isNotBlank() }.mapNotNull { (i, line) ->
            broken?.let { throw IOException(it) }
            runCatching { RecordedFrame.of(line) }
                .onFailure { broken = "line ${i + 1} of $file is not a frame: ${it.message}" }
                .getOrNull()
        }.toList() // The last line may be half a line: the bridge was stopped, or the disk was full, while it wrote.
    }
    val seconds = if (frames.isEmpty()) 0.0 else frames.last().at - frames.first().at

    private var run: Thread? = null

    @Synchronized
    fun pageCame() {
        run?.let { it.interrupt(); it.join() }
        hub.forget()
        run = thread(isDaemon = true, name = "replay") {
            try { play() } catch (_: InterruptedException) { }
        }
    }

    private fun play() {
        val begin = Clock.seconds()
        for (recorded in frames) {
            val due = begin + recorded.at - frames.first().at
            val wait = due - Clock.seconds()
            if (wait > 0) Thread.sleep((wait * 1000).toLong(), (wait * 1e9 % 1e6).toInt())
            // The old clock means nothing to a page that is on ours.
            hub.send(if (recorded.frame is Pos) recorded.frame.copy(at = due) else recorded.frame)
        }
    }
}
