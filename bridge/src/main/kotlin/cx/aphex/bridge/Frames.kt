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

/** `analysis` is null when the deck is empty, or holds a track we have no beat grid for (yet). */
@Serializable
@SerialName("track")
data class TrackFrame(val deck: Int, val analysis: TrackAnalysis?) : Frame

/**
 * Where a deck is. `ms` was true at `at`, the helper's own clock in seconds: between two messages the page runs on from
 * there. `bpm` is what is heard, pitch included. `onAir` is null while no mixer reports its channels.
 */
@Serializable
@SerialName("pos")
data class Pos(
    val deck: Int, val ms: Double, val bpm: Double, val playing: Boolean,
    val onAir: Boolean?, val master: Boolean, val at: Double,
) : Frame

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
