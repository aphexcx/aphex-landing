package cx.aphex.bridge

import java.awt.Color
import java.io.File
import java.net.DatagramPacket
import java.net.InetAddress
import java.nio.ByteBuffer
import kotlin.test.Test
import kotlin.test.assertEquals
import kotlin.test.assertNotNull
import kotlin.test.assertNull
import org.deepsymmetry.beatlink.CdjStatus
import org.deepsymmetry.beatlink.PrecisePosition
import org.deepsymmetry.beatlink.data.CueList
import org.deepsymmetry.beatlink.data.DataReference
import org.deepsymmetry.beatlink.data.TrackPositionUpdate

class DeckLinkTest {
    private val second = 1_000_000_000L

    /** From an older player: what beat-link makes of its beats and its status. */
    private fun position(playing: Boolean = true, pitch: Double = 1.02, reverse: Boolean = false, at: Long = 0) =
        TrackPositionUpdate(at, 60_000, 141, true, playing, pitch, reverse, null, false, false)

    private fun pos(deck: Int, position: TrackPositionUpdate, heard: Long, bpm: Double, onAir: Set<Int>?, master: Int?, now: Long) =
        DeckLink.pos(deck, null, 0, position, heard, bpm, onAir, master, now)

    /** A player's status packet, laid out as https://djl-analysis.deepsymmetry.org/djl-analysis/vcdj.html describes it. */
    private fun status(
        slot: Int = 3, type: Int = 1, track: Int = 42, bpm: Int = 14000, pitch: Double = 1.0, playing: Boolean = true, reverse: Boolean = false,
        cued: Boolean = false, synced: Boolean = false, loop: IntRange? = null,
    ): CdjStatus {
        val b = ByteBuffer.allocate(0x200)
        b.put(byteArrayOf(0x51, 0x73, 0x70, 0x74, 0x31, 0x57, 0x6d, 0x4a, 0x4f, 0x4c, 0x0a)).put("CDJ-3000".toByteArray())
        b.put(0x21, 2).put(0x24, 2) // from player 2
        b.put(0x28, 1).put(0x29, slot.toByte()).put(0x2a, type.toByte()).putInt(0x2c, track) // a track on player 1's stick
        b.putInt(0x8c, (0x100000 * pitch).toInt()).putShort(0x92, bpm.toShort())
        b.put(0x7b, if (cued) 6 else if (playing) 3 else 5).put(0x9d, if (reverse) 1 else 0x0d)
        b.put(0x89, ((if (playing) 0x40 else 0) or (if (synced) 0x10 else 0)).toByte())
        if (loop != null) b.putInt(0x1b6, loop.first).putInt(0x1be, loop.last) // in steps of 65.536 ms
        return CdjStatus(DatagramPacket(b.array(), b.capacity(), InetAddress.getLoopbackAddress(), 50002))
    }

    /** Player 2's precise position, laid out as https://djl-analysis.deepsymmetry.org/djl-analysis/beats.html describes it. */
    private fun packet(ms: Int, percent: Double): PrecisePosition {
        val b = ByteBuffer.allocate(0x3c)
        b.put(byteArrayOf(0x51, 0x73, 0x70, 0x74, 0x31, 0x57, 0x6d, 0x4a, 0x4f, 0x4c, 0x0b)).put("CDJ-3000".toByteArray())
        b.put(0x21, 2).putInt(0x24, 300).putInt(0x28, ms).putInt(0x2c, (percent * 100).toInt()).putInt(0x38, 1200)
        return PrecisePosition(DatagramPacket(b.array(), b.capacity(), InetAddress.getLoopbackAddress(), 50001))
    }

    @Test
    fun `between two packets a deck runs on at its pitch, either way, and never before the start`() {
        assertEquals(60_510.0, DeckLink.millisAt(position(), second / 2), 1e-6)
        assertEquals(59_490.0, DeckLink.millisAt(position(reverse = true), second / 2), 1e-6)
        assertEquals(60_000.0, DeckLink.millisAt(position(playing = false), second / 2))
        assertEquals(0.0, DeckLink.millisAt(position(reverse = true), 100 * second))
    }

    @Test
    fun `a position says what is heard, who is master, and whether the mixer lets it through`() {
        val heard = 5 * second
        val now = heard + 20_000_000
        fun pos(onAir: Set<Int>?, master: Int?) =
            assertNotNull(pos(2, position(at = heard), heard, 142.8, onAir, master, now))
        assertEquals(142.8, pos(null, null).bpm)
        assertEquals(60_020.4, pos(null, null).ms, 1e-6)
        assertEquals(Clock.seconds(now), pos(null, null).at)
        assertEquals(listOf(null, false, true), listOf(null, setOf(1), setOf(1, 2)).map { pos(it, null).onAir })
        assertEquals(listOf(false, false, true), listOf(null, 1, 2).map { pos(null, it).master })
    }

    @Test
    fun `a deck that has gone quiet has no position, so a pulled cable does not play on`() {
        val heard = 5 * second
        assertNotNull(pos(1, position(at = heard), heard, 140.0, null, null, heard + DeckLink.SILENCE_NANOS))
        assertNull(pos(1, position(at = heard), heard, 140.0, null, null, heard + DeckLink.SILENCE_NANOS + 1))
    }

    @Test
    fun `a position from before the deck named its track is the old track's, and is not sent under the new one's name`() {
        val named = 5 * second
        fun sent(at: Long) = DeckLink.pos(1, DeckLink.trackOn(status()), named, position(at = at), named, 140.0, setOf(1), null, named + second / 50)
        assertNull(sent(named - 1))
        assertEquals("1/USB_SLOT/42/REKORDBOX", assertNotNull(sent(named)).ref)
    }

    @Test
    fun `a deck has a position once its status was heard, from that status on, and again so after a load`() {
        val said = mutableListOf<Frame>()
        val link = DeckLink(5, Hub().also { it.tap(said::add) }) {}
        fun sent(status: CdjStatus, at: Long) = link.posOf(position(at = at), status, at, null, at)?.ref
        val first = status(track = 42)
        assertNull(sent(first, first.timestamp), "the page has not been told what it holds")
        link.heard(first)
        val again = status(track = 42)
        link.heard(again)
        assertEquals(listOf(null, "1/USB_SLOT/42/REKORDBOX"), listOf(sent(again, first.timestamp - 1), sent(again, first.timestamp)))
        val loaded = status(track = 43)
        assertNull(sent(loaded, loaded.timestamp))
        link.heard(loaded)
        assertEquals(listOf(null, "1/USB_SLOT/43/REKORDBOX"), listOf(sent(loaded, loaded.timestamp - 1), sent(loaded, loaded.timestamp)))
        assertEquals(listOf<Frame>(TrackFrame(2, "1/USB_SLOT/42/REKORDBOX", null), TrackFrame(2, "1/USB_SLOT/43/REKORDBOX", null)), said)
    }

    @Test
    fun `a player's status is its word, with a track or without, and its precise position is not, for it calls that out to everybody`() {
        val said = mutableListOf<Frame>()
        val link = DeckLink(5, Hub().also { it.tap(said::add) }) {}
        val joined = System.nanoTime() - 10 * second
        fun look(ago: Long = 0) { said.clear(); link.listen(System.nanoTime() - ago, mapOf(2 to 0L), joined) }
        look(ago = 6 * second)
        assertEquals(emptyList(), said.filterIsInstance<Unheard>(), "it is found only now")
        look()
        assertEquals(1, said.filterIsInstance<Unheard>().count { it.say != null }, "found for six seconds, and no word")
        link.heard(packet(60_000, 0.0))
        look()
        assertEquals(emptyList(), said.filterIsInstance<Unheard>())
        link.heard(status(slot = 0, type = 0, track = 0, playing = false))
        look()
        assertEquals(listOf(Unheard(null)), said.filterIsInstance<Unheard>())
    }

    @Test
    fun `in a gap the page is told of the decks by their last word, any packet ends the gap, and a status with another track ends that deck's`() {
        val said = mutableListOf<Frame>()
        val link = DeckLink(5, Hub().also { it.tap(said::add) }) {}
        val first = status(track = 42)
        link.heard(first)
        val t = first.timestamp
        val word = Pos(2, "1/USB_SLOT/42/REKORDBOX", 60_000.0, 140.0, true, true, true, Clock.seconds(t), pitch = 2.0)
        assertEquals(listOf(word), link.report(t, listOf(word)))
        assertEquals(emptyList(), link.report(t + second / 4, emptyList()), "nobody is missed yet")
        val on = link.report(t + 10 * second, emptyList()).single()
        assertEquals(word.copy(ms = 70_200.0, at = Clock.seconds(t + 10 * second)), on.copy(ms = Math.round(on.ms * 1000) / 1000.0))
        assertEquals(1, said.filterIsInstance<Unheard>().count { it.say?.startsWith("THE DECKS' NETWORK IS GONE") == true })
        val again = status(track = 42)
        link.heard(again)
        // (its clock is the real one: for the link the ten seconds are still to come)
        assertEquals(1, link.report(again.timestamp, emptyList()).size, "held until it has a position")
        assertEquals(Unheard(null), said.filterIsInstance<Unheard>().last())
        link.mixer(setOf(1))
        assertEquals(false, link.report(again.timestamp, emptyList()).single().onAir, "the mixer's word is here before the deck's position")
        link.heard(status(track = 43))
        assertEquals(emptyList(), link.report(System.nanoTime(), emptyList()))
    }

    /**
     * A deck's precise packet says `at`, and in some rows a second one after it says `then`. What beat-link knows last is that
     * packet, or a beat that came `after` ms behind it: for a beat it puts the start of one, `guess`, in the packet's place.
     * 5 ms later the page is told `sent`. The made-up track has a beat every 500 ms, one of them at 60,000.
     */
    private class Row(
        val what: String, val sent: Double?, val at: Int = 60_250, val guess: Long? = null, val after: Long = 10, val then: Int? = null,
        val percent: Double = 2.0, val playing: Boolean = true, val reverse: Boolean = false, val loaded: Boolean = false, val precise: Boolean = true,
    )

    @Test
    fun `a deck that sends precise positions is followed by them alone, never by where a beat would be`() {
        val rows = listOf(
            Row("a packet", 60_255.1),
            Row("a beat's guess ahead, at the next beat", 60_265.3, guess = 60_500),
            Row("a beat's guess back, at the start of this beat", 60_065.3, at = 60_050, guess = 60_000),
            Row("the next packet, after a guess", 60_285.1, guess = 60_500, then = 60_280),
            Row("a real jump, by a packet", 91_005.1, then = 91_000),
            Row("a real jump, with a beat right behind it", 91_056.12, at = 91_050, guess = 91_000, after = 1),
            Row("a guess at another pitch", 60_263.5, guess = 60_500, percent = -10.0),
            Row("a guess in reverse", 60_234.7, guess = 60_500, reverse = true),
            Row("it stands", 60_250.0, playing = false),
            Row("it was stopped, and the guess is still there", 60_250.0, guess = 60_500, playing = false),
            Row("a new track, and only a guess since", null, guess = 60_500, loaded = true),
            Row("a new track, and its first packet", 5.1, loaded = true, then = 0),
            Row("beats, and no packet for a second", null, guess = 60_500, after = 1_000),
            Row("an older player's beat", 60_505.1, guess = 60_500, precise = false),
        )
        val wrong = rows.mapNotNull { row ->
            val link = DeckLink(5, Hub()) {}
            fun status(track: Int) = status(track = track, playing = row.playing, reverse = row.reverse).also(link::heard)
            fun heard(ms: Int) = packet(ms, row.percent).also { if (row.precise) link.heard(it) }
            // As beat-link's TimeFinder makes them: a beat is always taken for one of a deck that plays forwards.
            fun known(ms: Long, at: Long, beat: Boolean) = TrackPositionUpdate(
                at, ms, 141, true, row.playing || beat, 1 + row.percent / 100, row.reverse && !beat, null, row.precise, beat,
            )
            val before = status(track = 42)
            val first = heard(row.at)
            val status = if (row.loaded) status(track = 43) else before
            val second = row.then?.let(::heard)
            val latest = when {
                second != null -> known(row.then.toLong(), second.timestamp, beat = false)
                row.guess != null -> known(row.guess, first.timestamp + row.after * 1_000_000, beat = true)
                else -> known(row.at.toLong(), first.timestamp, beat = false)
            }
            val pos = link.posOf(latest, status, latest.timestamp, null, latest.timestamp + 5_000_000)
            val right = if (row.sent == null) pos == null
                else pos != null && Math.abs(pos.ms - row.sent) < 0.01 && pos.playing == row.playing && pos.ref == DeckLink.nameOf(DeckLink.trackOn(status)!!)
            if (right) null else "${row.what}: ${row.sent}, but the page is told ${pos?.ms}, playing ${pos?.playing}"
        }
        assertEquals("", wrong.joinToString("\n"))
    }

    @Test
    fun `a position says whether the deck is in sync, stands at its cue point, the loop it plays, and the fader's own pitch`() {
        val link = DeckLink(5, Hub()) {}
        fun sent(status: CdjStatus): Pos {
            link.heard(status)
            return assertNotNull(link.posOf(position(playing = status.isPlaying, at = status.timestamp), status, status.timestamp, null, status.timestamp))
        }
        val plain = sent(status())
        assertEquals(listOf(false, false, null), listOf(plain.synced, plain.cued, plain.loop))
        assertEquals(listOf(true, false), sent(status(synced = true)).let { listOf(it.synced, it.cued) })
        assertEquals(listOf(false, true), sent(status(playing = false, cued = true)).let { listOf(it.playing, it.cued) })
        assertEquals(Loop(65_568, 67_206), sent(status(loop = 1000..1025)).loop)
        assertEquals(listOf(0.0, 1.55, -3.2), listOf(1.0, 1.0155, 0.968).map { sent(status(pitch = it, bpm = 14493)).pitch }, "whatever the track's tempo is there")
        assertEquals(Loop(32, 1_670), sent(status(loop = 0..25)).loop, "a loop from the track's first moment")
    }

    @Test
    fun `cues are told as the players show them, hot cues by their number, memory points as 0, loops with their end, each in its colour`() {
        val cues = listOf(
            CueList.Entry(1, 150, "", null, Color(255, 26, 0)), CueList.Entry(8, 300, 450, "", Color(16, 177, 118), null), CueList.Entry(2, 600, "", null, null),
            CueList.Entry(750, "", 0), CueList.Entry(900, 1050, "", 0),
        )
        assertEquals(
            listOf(
                Cue(1000, 1, null, "#ff1a00"), Cue(2000, 8, 3000, "#10b176"), Cue(4000, 2, null, "#00ff00"),
                Cue(5000, 0, null, "#ff0000"), Cue(6000, 0, 7000, "#ffc800"),
            ),
            cues.map(DeckLink::cueOf),
        )
    }

    @Test
    fun `the tempo is the player's own to a hundredth, pitch included, and 0 when it has none`() {
        assertEquals(138.02, DeckLink.tempo(status(bpm = 13802)))
        assertEquals(140.76, DeckLink.tempo(status(bpm = 13800, pitch = 1.02)))
        assertEquals(0.0, DeckLink.tempo(status(bpm = 0xffff)))
        assertEquals(0.0, DeckLink.tempo(null))
    }

    @Test
    fun `a player's status says which track it holds, or that it holds none`() {
        assertEquals(DataReference(1, CdjStatus.TrackSourceSlot.USB_SLOT, 42, CdjStatus.TrackType.REKORDBOX), DeckLink.trackOn(status()))
        assertEquals("1/USB_SLOT/42/REKORDBOX", DeckLink.nameOf(DeckLink.trackOn(status())!!))
        assertEquals("1/USB_SLOT/42/REKORDBOX", DeckLink.pos(2, DeckLink.trackOn(status()), 0, position(), 0, 140.0, null, null, 0)!!.ref)
        assertNull(DeckLink.trackOn(status(slot = 0, type = 0, track = 0)))
        assertNull(DeckLink.trackOn(status(track = 0)))
    }
}

class NoCommandsTest {
    /** Everything in beat-link 8.0.0 that makes a player, or the network, do something. */
    private val commands = listOf(
        "sendSyncModeCommand", "appointTempoMaster", "sendFaderStartCommand", "sendOnAirCommand", "sendOnAirExtendedCommand",
        "sendLoadTrackCommand", "sendLoadSettingsCommand", "setSendingStatus", "sendBeat", "becomeTempoMaster",
        "setSynced", "setPlaying", "setTempo", "setOnAir", "BeatSender", ".isSynced =", ".isPlaying =", ".tempo =", ".isOnAir =", ".isSendingStatus =",
    )

    @Test
    fun `the bridge never tells a deck to do anything`() {
        val sources = File("src/main/kotlin").walk().filter { it.extension == "kt" }.toList()
        assert(sources.size > 5)
        val found = sources.flatMap { file -> commands.filter { it in file.readText() }.map { "${file.name}: $it" } }
        assertEquals(emptyList(), found)
    }
}
