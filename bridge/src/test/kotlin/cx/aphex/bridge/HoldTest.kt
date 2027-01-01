package cx.aphex.bridge

import kotlin.math.abs
import kotlin.math.floor
import kotlin.test.Test
import kotlin.test.assertEquals
import kotlin.test.assertNotNull
import kotlin.test.assertNull
import kotlin.test.assertTrue

/** A made-up booth on a clock of its own, in milliseconds: what the decks and the mixer say, and what the page is told of it every 25 ms. */
class HoldTest {
    private val words = mutableListOf<String?>()
    private val hold = Hold(words::add)
    private var now = 1_000_000L

    /** A deck as it really is. `link`: what it says gets here; `joined`: since when, for its position comes a while after its first status. */
    private inner class Deck(val n: Int, var ms: Double, var playing: Boolean = true, var onAir: Boolean? = true, val pitch: Double = 1.25) {
        var ref = "track $n"
        var link = true
        var mute = 0L // no position before this moment, as long as beat-link still starts
        var heard = 0L
        var loop: Pair<Double, Double>? = null
        private fun step(ms: Double) = (floor(ms / 65.536) * 65.536).toLong() + 32
        fun pos() = Pos(n, ref, ms, 140.0, playing, onAir, n == 1, now / 1000.0, synced = true, loop = loop?.let { Loop(step(it.first), step(it.second)) }, pitch = pitch)
        fun tick() {
            if (playing) ms += TICK * (1 + pitch / 100)
            loop?.let { if (ms >= it.second) ms -= it.second - it.first }
            if (!link) return
            heard = now
            hold.heard(now * MS)
            if (now % 200 == 0L) hold.status(n, ref, playing)
        }
    }

    private val decks = mutableListOf<Deck>()
    private var mixer = false
    private val told = HashMap<Int, Pos>()
    private val toldAt = HashMap<Int, Long>()

    /** As the bridge does it: a deck that is not heard is run on for a second (`DeckLink.pos`), then it has no position. */
    private fun run(ms: Int, each: () -> Unit = {}) = repeat(ms / TICK.toInt()) {
        now += TICK.toInt()
        decks.forEach { it.tick() }
        if (mixer) hold.heard(now * MS)
        val spoken = decks.filter { now >= it.mute && it.heard > 0 && now - it.heard <= 1000 }.map { it.pos() }
        val out = hold.look(now * MS, spoken)
        assertEquals(out.size, out.map { it.deck }.toSet().size, "a deck is told of once")
        out.forEach { told[it.deck] = it; toldAt[it.deck] = now }
        each()
    }

    private fun quiet(deck: Int) = now - (toldAt[deck] ?: 0)

    private fun cable(out: Boolean, joins: Long = 1500) {
        decks.forEach { it.link = !out; if (!out) it.mute = now + joins }
    }

    @Test
    fun `while everybody is silent at once the decks play on, to the millisecond, and then each speaks for itself`() {
        for (gap in listOf(1000, 8000, 28_000, 60_000)) {
            now += 200_000; decks.clear()
            val a = Deck(1, 60_000.0); val b = Deck(2, 9000.0, playing = false, onAir = false)
            decks += listOf(a, b)
            run(5000)
            cable(out = true)
            val right = {
                for (d in listOf(a, b)) {
                    assertTrue(quiet(d.n) <= 500, "$gap: deck ${d.n} has not been told of for ${quiet(d.n)} ms: the page waits 800")
                    val p = told.getValue(d.n)
                    if (quiet(d.n) == 0L) assertTrue(abs(p.ms - d.ms) < 1, "$gap: told ${p.ms} for ${d.ms}")
                    assertEquals(listOf<Any?>(d.ref, d.playing, d.onAir, d.pitch), listOf(p.ref, p.playing, p.onAir, p.pitch))
                }
            }
            run(gap, right)
            cable(out = false)
            run(5000, right)
            a.playing = false // its own word, as ever
            run(50)
            assertEquals(false, told.getValue(1).playing)
        }
    }

    @Test
    fun `it ends after ninety seconds, and then no deck is told of until it speaks`() {
        decks += Deck(1, 0.0)
        run(3000)
        cable(out = true)
        run(89_000)
        assertEquals(0, quiet(1))
        run(4000)
        assertTrue(quiet(1) > 2500)
        cable(out = false, joins = 0)
        run(50)
        assertEquals(0, quiet(1))
    }

    @Test
    fun `one deck that falls silent is not held while anything else is heard, a deck or the mixer, and not later either`() {
        for (other in listOf("deck", "mixer")) {
            now += 200_000; decks.clear()
            val a = Deck(1, 0.0)
            decks += a
            if (other == "deck") decks += Deck(2, 0.0) else mixer = true
            run(3000)
            a.link = false
            run(1000)
            assertEquals(0, quiet(1))
            run(3000)
            assertEquals(3000, quiet(1), other)
            cable(out = true); mixer = false
            run(5000)
            assertEquals(8000, quiet(1), "$other: it was gone before the network was")
            if (other == "deck") assertEquals(0, quiet(2))
        }
    }

    @Test
    fun `a deck that did something else meanwhile says so, and is held no longer`() {
        fun back(what: (Deck) -> Unit): Long {
            now += 200_000; decks.clear()
            val a = Deck(1, 60_000.0)
            decks += listOf(a, Deck(2, 0.0))
            run(3000)
            cable(out = true)
            run(8000)
            what(a)
            assertEquals(0, quiet(1))
            cable(out = false, joins = 3000)
            run(1000)
            assertEquals(0, quiet(2), "the other one is held until it has a position")
            return quiet(1)
        }
        assertEquals(0, back { })
        assertTrue(back { it.ref = "another" } > 500)
        assertTrue(back { it.playing = false } > 500)
        // Cued to somewhere else, and plays: its own first position puts that right
        assertEquals(0, back { it.ms = 5000.0 })
        run(3000)
        assertEquals(decks[0].ms, told.getValue(1).ms)
    }

    @Test
    fun `a deck that does not come back with the others is gone fifteen seconds later`() {
        decks += listOf(Deck(1, 0.0), Deck(2, 0.0))
        run(3000)
        cable(out = true)
        run(8000)
        decks[1].link = false; decks[0].link = true
        run(14_000)
        assertEquals(0, quiet(2))
        run(3000)
        assertTrue(quiet(2) > 1000)
        assertEquals(0, quiet(1))
    }

    @Test
    fun `knocked out again before the decks are all back, it goes on from each one's last own word`() {
        val a = Deck(1, 60_000.0)
        decks += a
        run(3000)
        repeat(4) {
            cable(out = true)
            run(8000) { assertTrue(quiet(1) <= 500) }
            cable(out = false, joins = if (it == 1) 500 else 9000)
            run(1000) { assertTrue(quiet(1) <= 500) }
        }
        assertTrue(abs(told.getValue(1).ms - a.ms) < 1)
    }

    @Test
    fun `a deck in a loop stays in it for as long as the gap lasts, on its beat, though its ends are told in steps of 65 ms`() {
        val beat = 60_000 / (140.0 / 1.0125) // in the track: the deck plays it at +1.25%
        for (beats in listOf(0.5, 1.0, 2.0, 4.0, 8.0, 32.0, 3.4)) for (from in listOf(60_000.0, 60_021.0, 60_050.0)) for (start in listOf(0.1, 0.99)) {
            now += 200_000; decks.clear()
            val long = beats * beat
            val a = Deck(1, from + start * long).also { it.loop = from to from + long }
            decks += a
            run(200)
            cable(out = true)
            run(85_000) {
                assertTrue(quiet(1) <= 500)
                val off = told.getValue(1).ms - a.ms
                assertTrue(told.getValue(1).ms in from - 70..from + long + 110, "$beats beats from $from: ${told.getValue(1).ms}")
                // One made by hand, no whole number of beats long, has only the ends that were told
                if (quiet(1) == 0L && beats != 3.4) assertTrue(abs(off - Math.round(off / long) * long) < 5, "$beats beats from $from: off by $off")
            }
        }
    }

    @Test
    fun `back from a gap the mixer's word on a held deck counts at once, and that the mixer is gone is no word`() {
        val a = Deck(1, 60_000.0); val b = Deck(2, 0.0, onAir = false)
        decks += listOf(a, b)
        run(3000)
        fun air() = listOf(1, 2).map { told.getValue(it).onAir }
        cable(out = true)
        run(8000)
        assertEquals(listOf<Boolean?>(true, false), air())
        a.onAir = false; b.onAir = true // he mixes in the gap
        cable(out = false, joins = 6000)
        run(1000)
        assertEquals(listOf<Boolean?>(true, false), air(), "nobody has said so yet")
        hold.onAir(setOf(2))
        run(25)
        assertEquals(listOf<Boolean?>(false, true), air())
        assertEquals(listOf(0L, 0L), listOf(quiet(1), quiet(2)))
        run(3000)
        assertEquals(listOf<Boolean?>(false, true), air())
        cable(out = true) // and knocked out again before they have a position
        run(8000)
        assertEquals(listOf<Boolean?>(false, true), air())
    }

    @Test
    fun `it says that the network is gone, and what the show goes by, once each, and that it is back`() {
        run(5000)
        assertEquals(emptyList(), words, "nobody was ever there")
        decks += Deck(1, 0.0)
        run(3000)
        cable(out = true)
        run(1500)
        assertEquals(emptyList(), words)
        run(10_000)
        assertEquals(1, words.size)
        assertTrue(assertNotNull(words[0]).startsWith("THE DECKS' NETWORK IS GONE: look at the hub"))
        assertTrue("plays on" in words[0]!!, words[0])
        run(90_000)
        assertEquals(2, words.size)
        assertTrue("microphone" in assertNotNull(words[1]), words[1])
        cable(out = false)
        run(3000)
        assertEquals(3, words.size)
        assertNull(words[2])
    }

    private companion object {
        const val TICK = 25.0
        const val MS = 1_000_000L
    }
}
