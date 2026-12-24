package cx.aphex.bridge

import java.io.ByteArrayOutputStream
import java.io.DataOutputStream

/** Analysis files for a track that does not exist, laid out as rekordbox lays them out. */
object MadeUp {
    private fun bytes(write: DataOutputStream.() -> Unit) =
        ByteArrayOutputStream().also { DataOutputStream(it).write() }.toByteArray()

    /** One tagged section: its letters, the length of its header, its whole length, then `rest`. */
    fun section(name: String, headerLength: Int, rest: ByteArray) = bytes {
        writeBytes(name); writeInt(headerLength); writeInt(12 + rest.size); write(rest)
    }

    fun file(vararg sections: ByteArray) = bytes {
        writeBytes("PMAI"); writeInt(28); writeInt(28 + sections.sumOf { it.size }); write(ByteArray(16))
        sections.forEach { write(it) }
    }

    fun beatGrid(beats: List<GridBeat>, bpm: Double) = section("PQTZ", 24, bytes {
        writeInt(0); writeInt(0x00080000); writeInt(beats.size)
        beats.forEach { writeShort(it.bar); writeShort((bpm * 100).toInt()); writeInt(it.ms) }
    })

    /** Columns as (low, mid, high); the file holds them as mid, high, low. */
    fun wave(columns: List<Triple<Int, Int, Int>>) = section("PWV7", 24, bytes {
        writeInt(3); writeInt(columns.size); writeInt(0x00960000)
        columns.forEach { (low, mid, high) -> writeByte(mid); writeByte(high); writeByte(low) }
    })

    /** A phrase as rekordbox writes it: its beat counts from 1. */
    class RawPhrase(val beat: Int, val kind: Int, val k1: Int = 0, val k2: Int = 0, val k3: Int = 0, val fill: Int = 0)

    fun phrases(mood: Int, endBeat: Int, items: List<RawPhrase>, masked: Boolean = false): ByteArray {
        val body = bytes {
            writeShort(mood); write(ByteArray(6)); writeShort(endBeat); write(ByteArray(2)); writeByte(1); writeByte(0)
            items.forEachIndexed { i, p ->
                writeShort(i + 1); writeShort(p.beat); writeShort(p.kind)
                writeByte(0); writeByte(p.k1); writeByte(0); writeByte(p.k2); writeByte(0); writeByte(0)
                write(ByteArray(6)); writeByte(0); writeByte(p.k3); writeByte(0); writeByte(p.fill); writeShort(0)
            }
        }
        val base = intArrayOf(203, 225, 238, 250, 229, 238, 173, 238, 233, 210, 233, 235, 225, 233, 243, 232, 233, 244, 225)
        val out = if (masked) ByteArray(body.size) { (body[it].toInt() xor (base[it % 19] + items.size)).toByte() } else body
        return section("PSSI", 32, bytes { writeInt(24); writeShort(items.size); write(out) })
    }

    private val STICK_KEY = byteArrayOf(
        0x1e, 0xdd.toByte(), 0x1e, 0x19, 0x02, 0x19, 0x1b, 0x11, 0x19, 0x23, 0x18, 0x19, 0x24, 0x11, 0xfb.toByte(),
        0x11, 0x1e, 0x2a, 0x15,
    )

    fun vocal(values: List<Int>, masked: Boolean = false) = section("PVDI", 24, bytes {
        writeShort(if (masked) 0x8000 else 0); writeShort(1024); writeShort(22050); writeShort(1); writeInt(values.size)
        values.forEachIndexed { i, v -> writeByte(if (masked) v xor STICK_KEY[i % 19].toInt() else v) }
    })

    /** The tag beside PVDI that crate-digger does not know either. */
    fun vocalConfig() = section("PWVC", 14, bytes { writeShort(0); writeShort(100); writeShort(104); writeShort(197) })

    fun steadyBeats(count: Int, bpm: Double, firstMs: Int = 30) =
        List(count) { GridBeat((firstMs + it * 60_000 / bpm).toInt(), it % 4 + 1) }
}
