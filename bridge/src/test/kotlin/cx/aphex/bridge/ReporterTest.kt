package cx.aphex.bridge

import kotlin.test.Test
import kotlin.test.assertEquals

class ReporterTest {
    @Test
    fun `it says what changed and nothing in between`() {
        val said = mutableListOf<String>()
        val reporter = Reporter(said::add)
        var at = 100.0
        fun pos(ms: Double, playing: Boolean = true, onAir: Boolean? = false, master: Boolean = false) {
            at += 0.025
            reporter.frame(Pos(1, "a", ms, 138.0, playing, onAir, master, at))
        }
        pos(0.0, playing = false)
        pos(0.0)
        for (i in 1..40) pos(i * 25.0)
        pos(1025.0, onAir = true, master = true)
        pos(1050.0, onAir = true, master = true)
        pos(183_042.5, onAir = true, master = true)
        pos(183_067.5, playing = false, onAir = true, master = true)
        reporter.frame(TrackFrame(1, "b", null))
        pos(0.0, playing = false, onAir = null)
        assertEquals(
            listOf(
                "Deck 1: off air",
                "Deck 1: plays from 0:00.000 at 138.00 BPM",
                "Deck 1: on air, tempo master",
                "Deck 1: jumped from 0:01.050 to 3:03.043",
                "Deck 1: stopped at 3:03.068",
            ),
            said,
        )
    }

    @Test
    fun `decks that are found and not heard are a line, and so is their first word after it, but not that they left`() {
        val said = mutableListOf<String>()
        val reporter = Reporter(said::add)
        val here = Devices(listOf(Deck(1, "CDJ-3000")), mixer = false)
        for (frame in listOf(here, Unheard("NOT HEARD"), Unheard(null), Unheard("NOT HEARD"), here.copy(decks = emptyList()), Unheard(null))) reporter.frame(frame)
        assertEquals(listOf("NOT HEARD", "The decks are heard again", "NOT HEARD"), said)
    }

    @Test
    fun nameWithControlCharactersIsHarmless() =
        assertEquals("A?[2Jb?c?d é", printable("A\u001b[2Jb\u009bc\nd é"))
}
