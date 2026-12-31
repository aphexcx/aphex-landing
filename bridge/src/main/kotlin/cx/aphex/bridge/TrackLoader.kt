package cx.aphex.bridge

import java.util.concurrent.Executor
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
data class LoadedTrack<R>(
    val ref: R, val title: String, val artist: String, val durationSec: Int, val bpm: Double, val key: String? = null, val cues: List<Cue>? = null,
)

/**
 * Turns what is known of the decks into `track` frames. Two sources, in any order: the deck's own status names the track it
 * holds, several times a second (`holds`); and beat-link finds that track's title in its player's database, a moment or half
 * a minute later (`deck`), when the deck may hold another one by now. A frame without data goes out when the name changes,
 * and when a deck is found again after a lost network. Once both mean the same track its data is asked for: the analysis
 * goes out as soon as its beat grid is here, and again with each part that follows. A part that does not come is asked for
 * again a few times; a player analysing a track itself needs up to a minute for the grid.
 */
class TrackLoader<R>(
    private val data: TrackData<R>,
    private val hub: Hub,
    private val pauseMs: Long = 3000,
    private val name: (R) -> String = { it.toString() },
    private val say: (String) -> Unit = {},
    private val workers: Executor = Executors.newCachedThreadPool { Thread(it, "track data").apply { isDaemon = true } },
) {
    private val log = LoggerFactory.getLogger("tracks")

    /** What a deck's own status says it holds, and since when. */
    private class Held<R>(val ref: R?, val since: Long)
    private val held = HashMap<Int, Held<R>>()

    /**
     * What beat-link has told of a deck, by track, since it last had none for it. It may tell each only once, and late or
     * before the deck itself does: it stays, also while the deck holds another, and no other track's answer takes its place.
     */
    private val told = HashMap<Int, HashMap<R, LoadedTrack<R>>>()

    /** The track whose data is asked for and sent: always the one the deck holds. */
    private val onDeck = HashMap<Int, LoadedTrack<R>>()

    /** What the deck itself said at `at` that it holds; null: nothing, or a track without a name. */
    @Synchronized
    fun holds(number: Int, ref: R?, at: Long = System.nanoTime()) {
        val before = held[number]
        if (before != null && before.ref == ref) return
        if (ref == null && before?.ref != null) say("Deck $number is empty")
        held[number] = Held(ref, at)
        onDeck.remove(number)
        if (ref == null) told.remove(number) // the next stick may have another track under the same name
        hub.send(TrackFrame(number, ref?.let(name), null))
        askForData(number)
    }

    /** When the deck first said that it holds this track; null: we have not heard that it does. */
    @Synchronized
    fun since(number: Int, ref: R?): Long? = held[number]?.takeIf { it.ref == ref }?.since

    /**
     * The track beat-link has found for a deck. That it has none (any more) is no news of the deck, whose own status says
     * what it holds: beat-link also forgets a track that plays on.
     */
    @Synchronized
    fun deck(number: Int, track: LoadedTrack<R>?) {
        if (track == null) { told.remove(number); return }
        if (told.getOrPut(number) { HashMap() }.put(track.ref, track) == track) return
        if (held[number]?.ref == track.ref) askForData(number)
    }

    private fun askForData(number: Int) {
        val track = told[number]?.get(held[number]?.ref)?.copy() ?: return
        onDeck[number] = track // an object of its own each time: what still runs for an earlier one ends
        workers.execute { gather(number, track) }
    }

    /** We are off the network and know nothing of any deck. That is no news of them either: they may play on. */
    @Synchronized
    fun clear() { held.clear(); told.clear(); onDeck.clear() }

    @Synchronized
    private fun stillThere(number: Int, track: LoadedTrack<R>) = onDeck[number] === track

    @Synchronized
    private fun sendIfStillThere(number: Int, track: LoadedTrack<R>, analysis: TrackAnalysis) {
        if (stillThere(number, track)) hub.send(TrackFrame(number, name(track.ref), analysis))
    }

    private fun gather(number: Int, track: LoadedTrack<R>) {
        var analysis = TrackAnalysis.of(
            track.title, track.artist, track.durationSec.toDouble(), track.bpm, emptyList(), null, null, null, track.key, track.cues,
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
