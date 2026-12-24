package cx.aphex.bridge

import java.util.concurrent.Executors
import org.slf4j.LoggerFactory

/** What a deck can be asked about a track. An answer may take seconds; null means not there, or not yet. */
interface TrackData<R> {
    fun beats(track: R): List<GridBeat>?
    fun phrases(track: R): Phrases?
    fun wave(track: R): Wave?
    fun vocal(track: R): Vocal?
}

/** A track on a deck: `ref` is how the deck is asked about it. */
data class LoadedTrack<R>(val ref: R, val title: String, val artist: String, val durationSec: Int, val bpm: Double)

/**
 * Turns "this track is on that deck" into `track` frames: null at once, so the old track is gone, then the analysis as soon
 * as its beat grid is here, and again with each part that follows. A part that does not come is asked for again a few
 * times; a player analysing a track itself needs up to a minute for the grid.
 */
class TrackLoader<R>(
    private val data: TrackData<R>,
    private val hub: Hub,
    private val pauseMs: Long = 3000,
    private val say: (String) -> Unit = {},
) {
    private val log = LoggerFactory.getLogger("tracks")
    private val onDeck = HashMap<Int, LoadedTrack<R>>()
    private val workers = Executors.newCachedThreadPool { Thread(it, "track data").apply { isDaemon = true } }

    @Synchronized
    fun deck(number: Int, track: LoadedTrack<R>?) {
        if (onDeck[number] == track) return
        if (track == null) onDeck.remove(number) else onDeck[number] = track
        hub.send(TrackFrame(number, null))
        if (track == null) { say("Deck $number is empty"); return }
        workers.execute { gather(number, track) }
    }

    /**
     * What the deck itself says it holds, several times a second. beat-link does not always say when a track is gone: not
     * when its stick is pulled, nor when the next one comes from a player whose database it cannot reach. The old track
     * must not run on under the new one's position.
     */
    @Synchronized
    fun holds(number: Int, ref: R?) {
        if (onDeck[number]?.let { it.ref != ref } == true) deck(number, null)
    }

    /** Every deck is empty as far as we know: we are off the network. */
    @Synchronized
    fun clear() = onDeck.keys.toList().forEach { deck(it, null) }

    @Synchronized
    private fun stillThere(number: Int, track: LoadedTrack<R>) = onDeck[number] === track

    @Synchronized
    private fun sendIfStillThere(number: Int, track: LoadedTrack<R>, analysis: TrackAnalysis) {
        if (onDeck[number] === track) hub.send(TrackFrame(number, analysis))
    }

    private fun gather(number: Int, track: LoadedTrack<R>) {
        var analysis = TrackAnalysis.of(
            track.title, track.artist, track.durationSec.toDouble(), track.bpm, emptyList(), null, null, null,
        )
        class Part(val name: String, val attempts: Int, val ask: () -> TrackAnalysis?) { var here = false }
        val parts = listOf(
            Part("beats", 20) { data.beats(track.ref)?.takeIf { it.isNotEmpty() }?.let { analysis.copy(beats = it) } },
            Part("phrases", 5) { data.phrases(track.ref)?.let { analysis.copy(phrases = it) } },
            Part("waveform", 5) { data.wave(track.ref)?.let { analysis.copy(wave = it) } },
            Part("vocals", 5) { data.vocal(track.ref)?.let { analysis.copy(vocal = it) } },
        )
        for (attempt in 0 until parts.maxOf { it.attempts }) {
            val missing = parts.filter { !it.here && attempt < it.attempts }
            if (missing.isEmpty()) break
            if (attempt > 0) Thread.sleep(pauseMs)
            for (part in missing) {
                if (!stillThere(number, track)) return
                val fuller = runCatching(part.ask)
                    .onFailure { log.warn("asking for the {} of deck {} failed: {}", part.name, number, it.toString()) }
                    .getOrNull() ?: continue
                analysis = fuller
                part.here = true
                if (analysis.beats.isNotEmpty()) sendIfStillThere(number, track, analysis)
            }
            if (attempt == 0 || parts.all { it.here }) report(number, track, parts.filter { it.here }.map { it.name })
        }
        if (!parts.all { it.here } && stillThere(number, track)) report(number, track, parts.filter { it.here }.map { it.name })
    }

    private fun report(number: Int, track: LoadedTrack<R>, here: List<String>) =
        say("Deck $number: ${track.artist} - ${track.title} (${here.joinToString().ifEmpty { "nothing yet" }})")
}
