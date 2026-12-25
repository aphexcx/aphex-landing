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
    private val frames = CopyOnWriteArrayList<TrackFrame>().also { list -> hub.tap { list += it as TrackFrame } }
    private val sent get() = frames.map { it.analysis }
    private val grid = MadeUp.steadyBeats(16, 140.0)

    private open inner class Deck : TrackData<String> {
        override fun beats(track: String): List<GridBeat>? = grid
        override fun phrases(track: String): Phrases? = Phrases("high", 16, emptyList())
        override fun wave(track: String): Wave? = Wave(Bytes(ByteArray(1)), Bytes(ByteArray(1)), Bytes(ByteArray(1)), 150.0)
        override fun vocal(track: String): Vocal? = Vocal(Bytes(ByteArray(1)), 21.5)
    }

    private fun track(ref: String) = LoadedTrack(ref, "Title $ref", "Nobody", 300, 140.0)
    /** The deck says what it holds, and beat-link has found it. */
    private fun TrackLoader<String>.load(track: LoadedTrack<String>) { holds(1, track.ref); deck(1, track) }
    private fun until(what: () -> Boolean) {
        val end = System.nanoTime() + 5_000_000_000
        while (!what()) { check(System.nanoTime() < end) { "never happened; sent: $sent" }; Thread.sleep(2) }
    }

    @Test
    fun `a loaded track is announced empty, then with its grid, then with each part that follows`() {
        TrackLoader(Deck(), hub, pauseMs = 1).load(track("a"))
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
        TrackLoader(slow, hub, pauseMs = 1).load(track("a"))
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
        loader.load(track("old"))
        asked.await(5, TimeUnit.SECONDS)
        loader.holds(1, "new") // beat-link has not found this one yet
        answer.countDown()
        Thread.sleep(50)
        assertEquals(listOf(TrackFrame(1, "old", null), TrackFrame(1, "new", null)), frames.toList())
        loader.deck(1, track("new"))
        until { sent.lastOrNull()?.vocal != null }
        Thread.sleep(50)
        assertEquals(setOf("Title new"), sent.filterNotNull().map { it.title }.toSet())
    }

    @Test
    fun `the same track told twice is one load, and nothing is said of a deck when the network is gone`() {
        val loader = TrackLoader(Deck(), hub, pauseMs = 1)
        loader.load(track("a"))
        until { sent.size == 5 }
        loader.load(track("a").copy(title = "Title a"))
        Thread.sleep(20)
        assertEquals(5, sent.size)
        loader.clear()
        Thread.sleep(20)
        assertEquals(5, sent.size)
        loader.holds(1, "a") // found again; what beat-link told before the network was gone may be old
        Thread.sleep(20)
        assertEquals(6, sent.size)
        loader.deck(1, track("a"))
        until { sent.size == 10 }
        assertEquals(setOf<String?>("a"), frames.map { it.ref }.toSet(), "it is the same track all along")
    }

    @Test
    fun `a load is told once, whether the deck's status or beat-link comes first, and every frame names its track`() {
        for (statusFirst in listOf(true, false)) {
            frames.clear()
            val loader = TrackLoader(Deck(), hub, pauseMs = 1)
            for (ref in listOf("a", "b")) {
                if (statusFirst) { loader.holds(1, ref); loader.deck(1, track(ref)) } else { loader.deck(1, track(ref)); loader.holds(1, ref) }
                val told = if (ref == "a") 5 else 10
                until { frames.size == told }
                repeat(3) { loader.holds(1, ref) }
            }
            assertEquals(List(5) { "a" } + List(5) { "b" }, frames.map { it.ref })
            assertEquals(listOf(0, 5), sent.indices.filter { sent[it] == null }, "without data: at the load only")
        }
    }

    @Test
    fun `a deck found while it plays is named at once, its data may come much later, and beat-link forgetting it is no news`() {
        val loader = TrackLoader(Deck(), hub, pauseMs = 1)
        loader.holds(1, "a"); loader.holds(2, null)
        assertEquals(listOf(TrackFrame(1, "a", null), TrackFrame(2, null, null)), frames.toList())
        loader.deck(1, null); loader.holds(1, "a")
        assertEquals(2, frames.size)
        loader.deck(1, track("a"))
        until { frames.size == 6 }
        loader.deck(1, null); loader.holds(1, "a")
        Thread.sleep(20)
        assertEquals(6, frames.size)
        assertTrue(frames.drop(2).all { it.ref == "a" && it.analysis != null }, "no frame without data comes before it")
    }

    @Test
    fun `a track goes when the deck itself says it holds another or none, whatever beat-link says`() {
        val loader = TrackLoader(Deck(), hub, pauseMs = 1)
        loader.load(track("a"))
        until { sent.size == 5 }
        loader.holds(1, "a")
        assertEquals(5, sent.size)
        loader.holds(1, "b") // a track whose data nobody can get
        loader.holds(1, "b")
        loader.holds(1, null)
        assertEquals(listOf(TrackFrame(1, "b", null), TrackFrame(1, null, null)), frames.drop(5))
    }

    @Test
    fun `a late answer about the track before is no news, and is still good when that one is loaded again`() {
        val loader = TrackLoader(Deck(), hub, pauseMs = 1)
        loader.holds(1, "a"); loader.holds(1, "b") // he changed his mind while a player looked for a
        loader.deck(1, track("a"))
        Thread.sleep(50)
        assertEquals(listOf(TrackFrame(1, "a", null), TrackFrame(1, "b", null)), frames.toList())
        loader.holds(1, "a") // and back: beat-link has found it already, and does not say so again
        until { frames.size == 7 }
        loader.holds(1, "b"); loader.deck(1, null); loader.deck(1, track("b"))
        until { frames.size == 12 }
        loader.holds(1, null)
        loader.deck(1, track("c")) // of a deck that says it is empty
        Thread.sleep(50)
        assertEquals(List(1) { "a" } + "b" + List(5) { "a" } + List(5) { "b" } + null, frames.map { it.ref })
        assertEquals(listOf(0, 1, 2, 7, 12), sent.indices.filter { sent[it] == null }, "without data: at each load only")
    }

    /** Decks whose beat grids come only when `answer` is let go. */
    private fun waiting(answer: CountDownLatch) = object : Deck() {
        override fun beats(track: String): List<GridBeat> { answer.await(5, TimeUnit.SECONDS); return grid }
    }

    @Test
    fun `a late answer about the track before does not stop the data of the one the deck holds, and is there when he goes back`() {
        val answer = CountDownLatch(1)
        val loader = TrackLoader(waiting(answer), hub, pauseMs = 1)
        loader.holds(1, "a")
        loader.load(track("b")) // from another player's stick: found at once, its data on the way
        loader.deck(1, track("a")) // one thread of beat-link's overtook the other: it does not tell of b again, nor of a
        answer.countDown()
        until { frames.size == 6 }
        loader.holds(1, "a")
        until { frames.size == 11 }
        assertEquals(listOf("a", "b") + List(4) { "b" } + List(5) { "a" }, frames.map { it.ref })
        assertEquals(listOf(0, 1, 6), sent.indices.filter { sent[it] == null }, "without data: at each load only")
    }

    @Test
    fun `a track taken out before beat-link found it has its data when it is loaded again, and another stick's its own`() {
        val loader = TrackLoader(Deck(), hub, pauseMs = 1)
        loader.holds(1, "a"); loader.holds(1, null)
        loader.deck(1, track("a")) // told once, now
        Thread.sleep(20)
        assertEquals(2, frames.size)
        loader.holds(1, "a")
        until { frames.size == 7 }
        loader.deck(1, track("a").copy(title = "Other")) // the stick was another one: beat-link looks again, and says so
        until { frames.size == 11 }
        assertEquals("Other", sent.last()!!.title)
    }

    @Test
    fun `away and back while its data is on the way, a track is told once`() {
        val answer = CountDownLatch(1)
        val loader = TrackLoader(waiting(answer), hub, pauseMs = 1)
        loader.load(track("a")); loader.holds(1, "b"); loader.holds(1, "a")
        loader.deck(1, null) // that beat-link forgets it does not stop what is on its way
        answer.countDown()
        until { frames.size == 7 }
        Thread.sleep(50)
        assertEquals(listOf("a", "b", "a") + List(4) { "a" }, frames.map { it.ref })
    }

    @Test
    fun `since when a deck holds its track is from the first status that said so, and is forgotten with the network`() {
        val loader = TrackLoader(Deck(), hub)
        assertNull(loader.since(1, "a"))
        loader.holds(1, "a", 100); loader.holds(1, "a", 300); loader.holds(2, null, 200)
        assertEquals(listOf(100L, null, 200L), listOf(loader.since(1, "a"), loader.since(1, "b"), loader.since(2, null)))
        loader.holds(1, "b", 400)
        assertEquals(listOf(null, 400L), listOf(loader.since(1, "a"), loader.since(1, "b")))
        loader.clear() // the cable is out
        assertNull(loader.since(1, "b"))
        loader.holds(1, "b", 900)
        assertEquals(900, loader.since(1, "b"))
    }

    @Test
    fun `another stick's track with the same number is another track`() {
        val loader = TrackLoader(Deck(), hub, pauseMs = 1)
        loader.load(track("a"))
        until { sent.size == 5 }
        loader.holds(1, null) // the stick is out
        loader.holds(1, "a") // the next one is in
        Thread.sleep(20)
        assertEquals(7, sent.size, "nobody knows yet what this one is")
        loader.deck(1, track("a").copy(title = "Other"))
        until { sent.lastOrNull()?.vocal != null && sent.last()!!.title == "Other" }
        assertEquals(listOf("Title a", "Other"), sent.filterNotNull().map { it.title }.distinct())
        assertEquals(11, sent.size, "the first one's data is not told again under the same name")
    }
}
