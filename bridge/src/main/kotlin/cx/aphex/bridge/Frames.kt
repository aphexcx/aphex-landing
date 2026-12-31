package cx.aphex.bridge

import kotlinx.serialization.ExperimentalSerializationApi
import kotlinx.serialization.SerialName
import kotlinx.serialization.Serializable
import kotlinx.serialization.json.JsonClassDiscriminator
import kotlinx.serialization.json.JsonObject
import kotlinx.serialization.json.JsonPrimitive
import kotlinx.serialization.json.decodeFromJsonElement
import kotlinx.serialization.json.double
import kotlinx.serialization.json.encodeToJsonElement
import kotlinx.serialization.json.jsonObject
import kotlinx.serialization.json.jsonPrimitive

/** What the socket says, one JSON object per message, told apart by `t`. The page reads these in `src/visualizer/story/decks.ts`. */
@OptIn(ExperimentalSerializationApi::class)
@Serializable
@JsonClassDiscriminator("t")
sealed interface Frame

@Serializable
@SerialName("hello")
data class Hello(val v: Int, val player: Int) : Frame

@Serializable
@SerialName("devices")
data class Devices(val decks: List<Deck>, val mixer: Boolean) : Frame

@Serializable
data class Deck(val n: Int, val name: String)

/**
 * What a deck holds. `ref` names the track, by the deck's own status, and is the same for the same track after a lost network
 * or a restart of the bridge: another `ref`, and only that, is a load. Null: the deck holds none, or one without a name.
 * `analysis` is null while we have no beat grid for it; that says nothing about the deck.
 */
@Serializable
@SerialName("track")
data class TrackFrame(val deck: Int, val ref: String?, val analysis: TrackAnalysis?) : Frame

/**
 * Where a deck is in the track that `ref` names (as in `TrackFrame`). `ms` was true at `at`, the helper's own clock in seconds: between two messages the page runs on from
 * there. `bpm` is what is heard, pitch included. `onAir` is null while no mixer reports its channels. `cued`: it stands at its cue point.
 * `loop` is the one it plays, null when there is none, or from a player that does not tell (older than a CDJ-3000). `pitch` is its
 * fader, or what sync makes of it, in percent; null in a recording from before it was told.
 */
@Serializable
@SerialName("pos")
data class Pos(
    val deck: Int, val ref: String?, val ms: Double, val bpm: Double, val playing: Boolean,
    val onAir: Boolean?, val master: Boolean, val at: Double,
    val synced: Boolean = false, val cued: Boolean = false, val loop: Loop? = null, val pitch: Double? = null,
) : Frame

/** Where a loop begins and ends in its track (ms), to about 33 ms: a player tells it in steps of 65.536 ms, rounded down. */
@Serializable
data class Loop(val from: Long, val to: Long)

/** Decks are found and not heard (`Silence`): the words for the person at the Mac, for the terminal and the page's stats alike. Null: that is over. */
@Serializable
@SerialName("unheard")
data class Unheard(val say: String?) : Frame

/** The lights' page came or left. For the recording only: the decks' page is not told. */
@Serializable
@SerialName("lights")
data class LightsSocket(val connected: Boolean) : Frame

fun Frame.text() = json.encodeToString(Frame.serializer(), this)

/** The helper's clock: seconds, only ever forwards. */
object Clock {
    private val start = System.nanoTime()
    fun seconds(nanos: Long = System.nanoTime()) = (nanos - start) / 1e9
}

/** A recording is the frames, one per line, each with the moment it was sent in front. */
class RecordedFrame(val at: Double, val frame: Frame) {
    fun line(): String {
        val fields = json.encodeToJsonElement(Frame.serializer(), frame).jsonObject
        return JsonObject(linkedMapOf("at" to JsonPrimitive(at)) + (fields - "at")).toString()
    }

    companion object {
        fun of(line: String): RecordedFrame {
            val fields = json.parseToJsonElement(line).jsonObject
            val at = fields.getValue("at").jsonPrimitive.double
            val isPos = fields["t"]?.jsonPrimitive?.content == "pos"
            return RecordedFrame(at, json.decodeFromJsonElement<Frame>(if (isPos) fields else JsonObject(fields - "at")))
        }
    }
}
