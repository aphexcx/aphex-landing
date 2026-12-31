package cx.aphex.bridge

import java.util.concurrent.CountDownLatch
import java.util.concurrent.CopyOnWriteArrayList
import java.util.concurrent.Executors
import java.util.concurrent.Future
import java.util.concurrent.TimeUnit
import java.util.concurrent.atomic.AtomicInteger
import kotlin.test.AfterTest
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

    private val pool = Executors.newCachedThreadPool()
    private val loads = mutableListOf<Future<*>>()
    private fun loader(data: TrackData<String> = Deck()) = TrackLoader(data, hub, pauseMs = 1, workers = { loads += pool.submit(it) })

    @AfterTest fun stop() { pool.shutdownNow() }

    /**
     * How many frames there are when every load has ended. A load begins inside a call of the loader or not at all, so after
     * this nothing more can come, however slow the machine is.
     */
    private fun ended(): Int { loads.forEach { it.get(5, TimeUnit.SECONDS) }; return frames.size }

    @Test
    fun `a loaded track is announced empty, then with its grid, then with each part that follows`() {
        loader().load(track("a"))
        assertEquals(5, ended())
        assertNull(sent[0])
        assertEquals(listOf(1, 2, 3, 4), sent.drop(1).map { listOfNotNull(it!!.beats, it.phrases, it.wave, it.vocal).size })
        assertEquals("Title a|Nobody|300", sent[4]!!.id)
    }

    @Test
    fun `the key and the cues are beat-link's, and go out with every part`() {
        val cues = listOf(Cue(1000, 1, null, "#ff0000"), Cue(2000, 0, 4000, "#00ff00"))
        loader().load(track("a").copy(key = "8A", cues = cues))
        assertEquals(5, ended())
        assertEquals(setOf("8A" to cues), sent.filterNotNull().map { it.key to it.cues }.toSet())
    }

    @Test
    fun `parts that fail or come late are asked for again, and vocals that never come stay null`() {
        val asked = AtomicInteger()
        val slow = object : Deck() {
            override fun beats(track: String) = if (asked.incrementAndGet() < 8) null else grid
            override fun wave(track: String) = if (asked.get() < 3) error("the player did not answer") else super.wave(track)
            override fun vocal(track: String) = null
        }
        loader(slow).load(track("a"))
        assertEquals(2, ended())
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
        val loader = loader(deck)
        loader.load(track("old"))
        asked.await(5, TimeUnit.SECONDS)
        loader.holds(1, "new") // beat-link has not found this one yet
        answer.countDown()
        ended()
        assertEquals(listOf(TrackFrame(1, "old", null), TrackFrame(1, "new", null)), frames.toList())
        loader.deck(1, track("new"))
        assertEquals(6, ended())
        assertEquals(setOf("Title new"), sent.filterNotNull().map { it.title }.toSet())
    }

    @Test
    fun `the same track told twice is one load, and nothing is said of a deck when the network is gone`() {
        val loader = loader()
        loader.load(track("a"))
        assertEquals(5, ended())
        loader.load(track("a").copy(title = "Title a"))
        assertEquals(5, ended())
        loader.clear()
        assertEquals(5, ended())
        loader.holds(1, "a") // found again; what beat-link told before the network was gone may be old
        assertEquals(6, ended())
        loader.deck(1, track("a"))
        assertEquals(10, ended())
        assertEquals(setOf<String?>("a"), frames.map { it.ref }.toSet(), "it is the same track all along")
    }

    @Test
    fun `a load is told once, whether the deck's status or beat-link comes first, and every frame names its track`() {
        for (statusFirst in listOf(true, false)) {
            frames.clear()
            val loader = loader()
            for (ref in listOf("a", "b")) {
                if (statusFirst) { loader.holds(1, ref); loader.deck(1, track(ref)) } else { loader.deck(1, track(ref)); loader.holds(1, ref) }
                val told = if (ref == "a") 5 else 10
                assertEquals(told, ended())
                repeat(3) { loader.holds(1, ref) }
                assertEquals(told, ended())
            }
            assertEquals(List(5) { "a" } + List(5) { "b" }, frames.map { it.ref })
            assertEquals(listOf(0, 5), sent.indices.filter { sent[it] == null }, "without data: at the load only")
        }
    }

    @Test
    fun `a deck found while it plays is named at once, its data may come much later, and beat-link forgetting it is no news`() {
        val loader = loader()
        loader.holds(1, "a"); loader.holds(2, null)
        assertEquals(listOf(TrackFrame(1, "a", null), TrackFrame(2, null, null)), frames.toList())
        loader.deck(1, null); loader.holds(1, "a")
        assertEquals(2, frames.size)
        loader.deck(1, track("a"))
        assertEquals(6, ended())
        loader.deck(1, null); loader.holds(1, "a")
        assertEquals(6, ended())
        assertTrue(frames.drop(2).all { it.ref == "a" && it.analysis != null }, "no frame without data comes before it")
    }

    @Test
    fun `a track goes when the deck itself says it holds another or none, whatever beat-link says`() {
        val loader = loader()
        loader.load(track("a"))
        assertEquals(5, ended())
        loader.holds(1, "a")
        assertEquals(5, ended())
        loader.holds(1, "b") // a track whose data nobody can get
        loader.holds(1, "b")
        loader.holds(1, null)
        ended()
        assertEquals(listOf(TrackFrame(1, "b", null), TrackFrame(1, null, null)), frames.drop(5))
    }

    @Test
    fun `a late answer about the track before is no news, and is still good when that one is loaded again`() {
        val loader = loader()
        loader.holds(1, "a"); loader.holds(1, "b") // he changed his mind while a player looked for a
        loader.deck(1, track("a"))
        ended()
        assertEquals(listOf(TrackFrame(1, "a", null), TrackFrame(1, "b", null)), frames.toList())
        loader.holds(1, "a") // and back: beat-link has found it already, and does not say so again
        assertEquals(7, ended())
        loader.holds(1, "b"); loader.deck(1, null); loader.deck(1, track("b"))
        assertEquals(12, ended())
        loader.holds(1, null)
        loader.deck(1, track("c")) // of a deck that says it is empty
        ended()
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
        val loader = loader(waiting(answer))
        loader.holds(1, "a")
        loader.load(track("b")) // from another player's stick: found at once, its data on the way
        loader.deck(1, track("a")) // one thread of beat-link's overtook the other: it does not tell of b again, nor of a
        answer.countDown()
        assertEquals(6, ended())
        loader.holds(1, "a")
        assertEquals(11, ended())
        assertEquals(listOf("a", "b") + List(4) { "b" } + List(5) { "a" }, frames.map { it.ref })
        assertEquals(listOf(0, 1, 6), sent.indices.filter { sent[it] == null }, "without data: at each load only")
    }

    /** Every order of these in which the deck says that it holds `a`, and then `b`. */
    private fun orders(left: List<String>): List<List<String>> =
        if (left.isEmpty()) listOf(emptyList())
        else left.filter { it != "holds b" || "holds a" !in left }.flatMap { next -> orders(left - next).map { listOf(next) + it } }

    @Test
    fun `he changes his mind, and in whatever order the answers come the deck has the whole of the track it holds, and nothing of the other`() {
        val wrong = mutableListOf<String>()
        for (order in orders(listOf("holds a", "holds b", "found a", "found b"))) for (late in listOf("nothing", "beats", "phrases", "wave", "vocal")) {
            frames.clear(); loads.clear()
            val answer = CountDownLatch(1)
            val loader = loader(object : Deck() { // of the first track one question is answered only when the deck holds the second
                fun <T> about(part: String, track: String, it: T): T { if (part == late && track == "a") answer.await(5, TimeUnit.SECONDS); return it }
                override fun beats(track: String) = about("beats", track, super.beats(track))
                override fun phrases(track: String) = about("phrases", track, super.phrases(track))
                override fun wave(track: String) = about("wave", track, super.wave(track))
                override fun vocal(track: String) = about("vocal", track, super.vocal(track))
            })
            for (event in order) { val ref = event.takeLast(1); if (event.startsWith("holds")) loader.holds(1, ref) else loader.deck(1, track(ref)) }
            repeat(3) { loader.holds(1, "b") }
            answer.countDown()
            ended()
            val b = frames.dropWhile { it.ref != "b" }
            val parts = b.map { frame -> frame.analysis?.let { listOfNotNull(it.beats, it.phrases, it.wave, it.vocal).size } }
            if (parts != listOf(null, 1, 2, 3, 4) || b.any { it.ref != "b" } || frames.any { it.analysis != null && it.analysis.title != "Title ${it.ref}" })
                wrong += "$order, late: $late, sent: ${frames.map { it.ref + if (it.analysis == null) " without data" else " with data" }}"
        }
        assertEquals(emptyList(), wrong)
    }

    @Test
    fun `a track taken out before beat-link found it has its data when it is loaded again, and another stick's its own`() {
        val loader = loader()
        loader.holds(1, "a"); loader.holds(1, null)
        loader.deck(1, track("a")) // told once, now
        assertEquals(2, ended())
        loader.holds(1, "a")
        assertEquals(7, ended())
        // Should it be another stick's track with the same number, the late answer names it until beat-link has looked again
        loader.deck(1, track("a").copy(title = "Other"))
        assertEquals(11, ended())
        assertEquals(List(4) { "Title a" } + List(4) { "Other" }, sent.filterNotNull().map { it.title })
    }

    @Test
    fun `away and back while its data is on the way, a track is told once`() {
        val answer = CountDownLatch(1)
        val loader = loader(waiting(answer))
        loader.load(track("a")); loader.holds(1, "b"); loader.holds(1, "a")
        loader.deck(1, null) // that beat-link forgets it does not stop what is on its way
        answer.countDown()
        assertEquals(7, ended())
        assertEquals(listOf("a", "b", "a") + List(4) { "a" }, frames.map { it.ref })
    }

    @Test
    fun `since when a deck holds its track is from the first status that said so, and is forgotten with the network`() {
        val loader = loader()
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
        val loader = loader()
        loader.load(track("a"))
        assertEquals(5, ended())
        loader.holds(1, null) // the stick is out
        loader.holds(1, "a") // the next one is in
        assertEquals(7, ended(), "nobody knows yet what this one is")
        loader.deck(1, track("a").copy(title = "Other"))
        assertEquals(11, ended(), "the first one's data is not told again under the same name")
        assertEquals(List(4) { "Title a" } + List(4) { "Other" }, sent.filterNotNull().map { it.title })
    }
}
