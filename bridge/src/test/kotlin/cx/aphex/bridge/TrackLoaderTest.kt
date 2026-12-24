package cx.aphex.bridge

import java.util.concurrent.CountDownLatch
import java.util.concurrent.CopyOnWriteArrayList
import java.util.concurrent.TimeUnit
import java.util.concurrent.atomic.AtomicInteger
import kotlin.test.Test
import kotlin.test.assertEquals
import kotlin.test.assertNull
import kotlin.test.assertTrue

class TrackLoaderTest {
    private val hub = Hub()
    private val sent = CopyOnWriteArrayList<TrackAnalysis?>().also { list -> hub.tap { list += (it as TrackFrame).analysis } }
    private val grid = MadeUp.steadyBeats(16, 140.0)

    private open inner class Deck : TrackData<String> {
        override fun beats(track: String): List<GridBeat>? = grid
        override fun phrases(track: String): Phrases? = Phrases("high", 16, emptyList())
        override fun wave(track: String): Wave? = Wave(Bytes(ByteArray(1)), Bytes(ByteArray(1)), Bytes(ByteArray(1)), 150.0)
        override fun vocal(track: String): Vocal? = Vocal(Bytes(ByteArray(1)), 21.5)
    }

    private fun track(ref: String) = LoadedTrack(ref, "Title $ref", "Nobody", 300, 140.0)
    private fun until(what: () -> Boolean) {
        val end = System.nanoTime() + 5_000_000_000
        while (!what()) { check(System.nanoTime() < end) { "never happened; sent: $sent" }; Thread.sleep(2) }
    }

    @Test
    fun `a loaded track is announced empty, then with its grid, then with each part that follows`() {
        TrackLoader(Deck(), hub, pauseMs = 1).deck(1, track("a"))
        until { sent.size == 5 }
        assertNull(sent[0])
        assertEquals(listOf(1, 2, 3, 4), sent.drop(1).map { listOfNotNull(it!!.beats, it.phrases, it.wave, it.vocal).size })
        assertEquals("Title a|Nobody|300", sent[4]!!.id)
    }

    @Test
    fun `parts that fail or come late are asked for again, and vocals that never come stay null`() {
        val asked = AtomicInteger()
        val slow = object : Deck() {
            override fun beats(track: String) = if (asked.incrementAndGet() < 8) null else grid
            override fun wave(track: String) = if (asked.get() < 3) error("the player did not answer") else super.wave(track)
            override fun vocal(track: String) = null
        }
        TrackLoader(slow, hub, pauseMs = 1).deck(1, track("a"))
        until { sent.size == 2 }
        val whole = sent[1]!!
        assertEquals(grid, whole.beats)
        assertTrue(whole.wave != null && whole.phrases != null && whole.vocal == null, "what came before the grid comes with it")
    }

    @Test
    fun `a track taken out while its data is on the way is never announced afterwards`() {
        val asked = CountDownLatch(1); val answer = CountDownLatch(1)
        val deck = object : Deck() {
            override fun beats(track: String): List<GridBeat> {
                if (track == "old") { asked.countDown(); answer.await(5, TimeUnit.SECONDS) }
                return grid
            }
        }
        val loader = TrackLoader(deck, hub, pauseMs = 1)
        loader.deck(1, track("old"))
        asked.await(5, TimeUnit.SECONDS)
        loader.deck(1, track("new"))
        answer.countDown()
        until { sent.lastOrNull()?.vocal != null }
        Thread.sleep(50)
        assertEquals(setOf("Title new"), sent.filterNotNull().map { it.title }.toSet())
    }

    @Test
    fun `the same track told twice is one load, and off the network every deck is empty`() {
        val loader = TrackLoader(Deck(), hub, pauseMs = 1)
        loader.deck(1, track("a")); loader.deck(1, track("a").copy(title = "Title a"))
        until { sent.size == 5 }
        loader.clear()
        assertEquals(6, sent.size)
        assertNull(sent.last())
        loader.deck(1, track("a"))
        until { sent.size == 11 }
    }

    @Test
    fun `a track goes when the deck itself says it holds another or none, whatever beat-link says`() {
        val loader = TrackLoader(Deck(), hub, pauseMs = 1)
        loader.holds(1, "a") // told before its data is here
        loader.deck(1, track("a"))
        until { sent.size == 5 }
        loader.holds(1, "a"); loader.holds(2, null)
        assertEquals(5, sent.size)
        loader.holds(1, "b") // a track whose data nobody can get
        assertEquals(6, sent.size)
        assertNull(sent.last())
        loader.holds(1, "b")
        assertEquals(6, sent.size)
    }

    @Test
    fun `another stick's track with the same number is another track`() {
        val loader = TrackLoader(Deck(), hub, pauseMs = 1)
        loader.deck(1, track("a"))
        until { sent.size == 5 }
        loader.holds(1, null) // the stick is out
        loader.deck(1, track("a").copy(title = "Other"))
        until { sent.lastOrNull()?.vocal != null && sent.last()!!.title == "Other" }
    }
}
