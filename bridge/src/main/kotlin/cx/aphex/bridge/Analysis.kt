package cx.aphex.bridge

import java.util.Base64
import kotlinx.serialization.KSerializer
import kotlinx.serialization.Serializable
import kotlinx.serialization.descriptors.PrimitiveKind
import kotlinx.serialization.descriptors.PrimitiveSerialDescriptor
import kotlinx.serialization.encoding.Decoder
import kotlinx.serialization.encoding.Encoder
import kotlinx.serialization.json.Json

/**
 * One track as the page reads it: `TrackAnalysis` in `src/visualizer/story/map.ts`. Field names and meanings are that
 * file's; a `Uint8Array` there is a base64 string in the JSON. A part we could not read is null, never left out.
 */
@Serializable
data class TrackAnalysis(
    val id: String,
    val title: String,
    val artist: String,
    val durationSec: Double,
    val bpm: Double,
    val beats: List<GridBeat>,
    val wave: Wave?,
    val phrases: Phrases?,
    val vocal: Vocal?,
    /** As his collection writes it ("8A", "Am"). A deck tells this and the cues; the library's files do without them. */
    val key: String? = null,
    /** As they were when the track was loaded: a cue he sets on the player after that is told with the next load. */
    val cues: List<Cue>? = null,
) {
    companion object {
        /** The name a track has in `pairing.json` and `corrections.json`: the same from the library and from a deck. */
        fun idOf(title: String, artist: String, durationSec: Double) = "$title|$artist|${Math.round(durationSec)}"

        fun of(
            title: String, artist: String, durationSec: Double, bpm: Double,
            beats: List<GridBeat>, wave: Wave?, phrases: Phrases?, vocal: Vocal?, key: String? = null, cues: List<Cue>? = null,
        ) = TrackAnalysis(idOf(title, artist, durationSec), title, artist, durationSec, bpm, beats, wave, phrases, vocal, key, cues)
    }
}

/** `bar` is the beat's place in its bar, 1 to 4. */
@Serializable
data class GridBeat(val ms: Int, val bar: Int)

/** The height of each band, a byte (0 to 127 in every file sampled), `perSecond` times a second. */
@Serializable
data class Wave(val low: Bytes, val mid: Bytes, val high: Bytes, val perSecond: Double)

/** `beat` and `endBeat` count from 0: they are indexes into [TrackAnalysis.beats]. rekordbox's own count from 1. */
@Serializable
data class Phrases(val mood: String, val endBeat: Int, val items: List<Phrase>)

@Serializable
data class Phrase(val beat: Int, val kind: String, val fill: Boolean)

/** How sure rekordbox is of a voice, 0 to 4, `perSecond` times a second. */
@Serializable
data class Vocal(val values: Bytes, val perSecond: Double)

/** A place he marked: `hot` is 1 to 8 for the hot cues A to H, 0 for a memory point. `loopMs` is a saved loop's end. `color` as the players show it, `#rrggbb`. */
@Serializable
data class Cue(val ms: Long, val hot: Int, val loopMs: Long?, val color: String)

/** Bytes that compare by content and are base64 in JSON. */
@Serializable(with = BytesAsBase64::class)
class Bytes(val array: ByteArray) {
    val size get() = array.size
    override fun equals(other: Any?) = other is Bytes && array.contentEquals(other.array)
    override fun hashCode() = array.contentHashCode()
    override fun toString() = "Bytes(${array.size})"
}

object BytesAsBase64 : KSerializer<Bytes> {
    override val descriptor = PrimitiveSerialDescriptor("Bytes", PrimitiveKind.STRING)
    override fun serialize(encoder: Encoder, value: Bytes) = encoder.encodeString(Base64.getEncoder().encodeToString(value.array))
    override fun deserialize(decoder: Decoder) = Bytes(Base64.getDecoder().decode(decoder.decodeString()))
}

/** Nulls are written out: `"vocal": null` says that we looked. */
val json = Json { encodeDefaults = true; explicitNulls = true }
