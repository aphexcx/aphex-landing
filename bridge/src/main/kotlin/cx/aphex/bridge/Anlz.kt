package cx.aphex.bridge

import io.kaitai.struct.ByteBufferKaitaiStream
import java.nio.ByteBuffer
import org.deepsymmetry.beatlink.Util
import org.deepsymmetry.cratedigger.pdb.RekordboxAnlz
import org.deepsymmetry.cratedigger.pdb.RekordboxAnlz.TaggedSection

/**
 * rekordbox's analysis files (ANLZ0000.DAT, .EXT, .2EX). Each is a list of tagged sections; Deep Symmetry's
 * crate-digger parses them, here and when a deck sends us a section. The formats are described at
 * https://djl-analysis.deepsymmetry.org/rekordbox-export-analysis/anlz.html
 */
object Anlz {
    /**
     * The sections of a file by their four letters. We walk the file ourselves: crate-digger gives every tag it does not
     * know the name null, and a .2EX holds two of those (PWVC and PVDI).
     */
    fun sections(file: ByteArray): Map<String, TaggedSection> {
        val bytes = ByteBuffer.wrap(file)
        require(file.size >= 8 && bytes.name(0) == "PMAI") { "not a rekordbox analysis file" }
        val found = LinkedHashMap<String, TaggedSection>()
        var at = bytes.getInt(4)
        while (at + 12 <= file.size) {
            val length = bytes.getInt(at + 8)
            require(length >= 12 && at + length <= file.size) { "the ${bytes.name(at)} section runs past the end of the file" }
            found.putIfAbsent(bytes.name(at), TaggedSection(ByteBufferKaitaiStream(bytes.slice(at, length))))
            at += length
        }
        return found
    }

    private fun ByteBuffer.name(at: Int) = String(ByteArray(4) { get(at + it) }, Charsets.ISO_8859_1)

    /** The beat grid (PQTZ, in the .DAT). */
    fun beats(pqtz: TaggedSection?): List<GridBeat> =
        (pqtz?.body() as RekordboxAnlz.BeatGridTag?)?.beats().orEmpty()
            .map { GridBeat(it.time().toInt(), it.beatNumber()) }

    /** The three-band waveform (PWV7, in the .2EX). */
    fun wave(pwv7: TaggedSection?): Wave? =
        (pwv7?.body() as RekordboxAnlz.Wave3bandScrollTag?)?.let { wave(ByteBuffer.wrap(it.entries())) }

    /**
     * Three bytes a column, 150 columns a second: low, mid, high. beat-link's own drawing takes them as mid, high, low; that
     * is not what the files hold. Measured on 24 tracks against their audio: byte 0 follows 20 to 200 Hz (correlation 0.91),
     * byte 1 200 to 2000 Hz (0.83), byte 2 4 to 11 kHz (0.78), and on every one of them this order fits and the other does not.
     */
    fun wave(columns: ByteBuffer): Wave? {
        val n = columns.remaining() / 3
        if (n == 0) return null
        fun band(offset: Int) = Bytes(ByteArray(n) { columns.get(columns.position() + it * 3 + offset) })
        return Wave(low = band(0), mid = band(1), high = band(2), perSecond = 150.0)
    }

    /** rekordbox's phrases (PSSI, in the .EXT); crate-digger takes off the mask they have on a USB stick. */
    fun phrases(pssi: TaggedSection?): Phrases? {
        val body = (pssi?.body() as RekordboxAnlz.SongStructureTag?)?.body() ?: return null
        val mood = body.mood() ?: return null
        return Phrases(
            mood = mood.name.lowercase(),
            endBeat = body.endBeat() - 1,
            items = body.entries().map { Phrase(it.beat() - 1, Util.phraseLabel(it), it.fill() != 0) },
        )
    }

    /**
     * Where rekordbox hears a voice (PVDI, in the .2EX). crate-digger does not know this tag, so we read its bytes, which
     * start after the 12 of every tag's header: a flag word, samples per value (1024), samples a second (22050), 1, the count, then one byte per value.
     * On a USB stick rekordbox 7.3 sets the top bit of the flag and masks the values with a fixed key
     * (measured in https://github.com/M-Igashi/baken/issues/436).
     */
    fun vocal(pvdi: TaggedSection?): Vocal? {
        val raw = pvdi?._raw_body() ?: return null
        if (raw.size < 12) return null
        val head = ByteBuffer.wrap(raw)
        val masked = head.getShort(0).toInt() and 0x8000 != 0
        val samplesPerValue = head.getShort(2).toInt() and 0xffff
        val samplesPerSecond = head.getShort(4).toInt() and 0xffff
        val count = head.getInt(8)
        if (samplesPerValue == 0 || count <= 0 || count > raw.size - 12) return null
        val values = ByteArray(count) {
            val b = raw[12 + it].toInt()
            (if (masked) b xor VOCAL_MASK[it % VOCAL_MASK.size] else b).toByte()
        }
        return Vocal(Bytes(values), samplesPerSecond.toDouble() / samplesPerValue)
    }

    private val VOCAL_MASK = intArrayOf(
        0x1e, 0xdd, 0x1e, 0x19, 0x02, 0x19, 0x1b, 0x11, 0x19, 0x23, 0x18, 0x19, 0x24, 0x11, 0xfb, 0x11, 0x1e, 0x2a, 0x15,
    )
}
