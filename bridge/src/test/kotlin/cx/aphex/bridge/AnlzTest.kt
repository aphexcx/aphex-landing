package cx.aphex.bridge

import kotlin.test.Test
import kotlin.test.assertEquals
import kotlin.test.assertFailsWith
import kotlin.test.assertNull

class AnlzTest {
    @Test
    fun `the beat grid keeps each beat's time and its place in the bar`() {
        val beats = MadeUp.steadyBeats(9, 138.0)
        val read = Anlz.beats(Anlz.sections(MadeUp.file(MadeUp.beatGrid(beats, 138.0)))["PQTZ"])
        assertEquals(beats, read)
    }

    @Test
    fun `the three bands come out of the file in the order low, mid, high, also above 127`() {
        val file = MadeUp.file(MadeUp.wave(listOf(Triple(200, 20, 3), Triple(0, 21, 255))))
        val wave = Anlz.wave(Anlz.sections(file)["PWV7"])!!
        assertEquals(Bytes(byteArrayOf(200.toByte(), 0)), wave.low)
        assertEquals(Bytes(byteArrayOf(20, 21)), wave.mid)
        assertEquals(Bytes(byteArrayOf(3, 255.toByte())), wave.high)
        assertEquals(150.0, wave.perSecond)
    }

    @Test
    fun `phrases count beats from 0, the same from the library and masked as on a stick`() {
        val items = listOf(
            MadeUp.RawPhrase(1, 1, k1 = 1), MadeUp.RawPhrase(33, 2, k3 = 1, fill = 1),
            MadeUp.RawPhrase(97, 3), MadeUp.RawPhrase(129, 5, k1 = 1), MadeUp.RawPhrase(193, 6),
        )
        val expected = listOf(0, 32, 96, 128, 192)
        for (masked in listOf(false, true)) {
            val read = Anlz.phrases(Anlz.sections(MadeUp.file(MadeUp.phrases(1, 257, items, masked)))["PSSI"])!!
            assertEquals("high", read.mood)
            assertEquals(256, read.endBeat)
            assertEquals(expected, read.items.map { it.beat })
            assertEquals(listOf("Intro", "Up", "Down", "Chorus", "Outro"), read.items.map { it.kind.substringBefore(' ') })
            assertEquals(listOf(false, true, false, false, false), read.items.map { it.fill })
        }
    }

    @Test
    fun `the other moods name their phrases`() {
        val mid = Anlz.phrases(Anlz.sections(MadeUp.file(MadeUp.phrases(2, 65, listOf(MadeUp.RawPhrase(1, 3), MadeUp.RawPhrase(33, 8)))))["PSSI"])!!
        assertEquals("mid" to listOf("Verse 2", "Bridge"), mid.mood to mid.items.map { it.kind })
        val low = Anlz.phrases(Anlz.sections(MadeUp.file(MadeUp.phrases(3, 65, listOf(MadeUp.RawPhrase(1, 1), MadeUp.RawPhrase(33, 9)))))["PSSI"])!!
        assertEquals("low" to listOf("Intro", "Chorus"), low.mood to low.items.map { it.kind })
    }

    @Test
    fun `the vocal steps are read beside the other unknown tag, plain and masked as on a stick`() {
        val steps = List(45) { it % 5 }
        for (masked in listOf(false, true)) {
            val vocal = Anlz.vocal(Anlz.sections(MadeUp.file(MadeUp.vocalConfig(), MadeUp.vocal(steps, masked)))["PVDI"])!!
            assertEquals(steps, vocal.values.array.map { it.toInt() })
            assertEquals(22050.0 / 1024, vocal.perSecond)
        }
    }

    @Test
    fun `a part that is not there is null`() {
        val none = Anlz.sections(MadeUp.file())
        assertEquals(emptyList(), Anlz.beats(none["PQTZ"]))
        assertNull(Anlz.wave(none["PWV7"]))
        assertNull(Anlz.phrases(none["PSSI"]))
        assertNull(Anlz.vocal(none["PVDI"]))
    }

    @Test
    fun `a file that is cut off or is something else says so`() {
        val whole = MadeUp.file(MadeUp.wave(List(50) { Triple(1, 2, 3) }))
        assertFailsWith<IllegalArgumentException> { Anlz.sections(whole.copyOf(whole.size - 20)) }
        assertFailsWith<IllegalArgumentException> { Anlz.sections("not one of ours".toByteArray()) }
    }
}
