package cx.aphex.bridge

import java.io.File
import java.net.DatagramPacket
import java.net.InetAddress
import java.nio.ByteBuffer
import kotlin.test.Test
import kotlin.test.assertEquals
import kotlin.test.assertNotNull
import kotlin.test.assertNull
import org.deepsymmetry.beatlink.CdjStatus
import org.deepsymmetry.beatlink.data.DataReference
import org.deepsymmetry.beatlink.data.TrackPositionUpdate

class DeckLinkTest {
    private val second = 1_000_000_000L

    private fun position(playing: Boolean = true, pitch: Double = 1.02, reverse: Boolean = false, at: Long = 0) =
        TrackPositionUpdate(at, 60_000, 141, true, playing, pitch, reverse, null, true, false)

    private fun pos(deck: Int, position: TrackPositionUpdate, heard: Long, bpm: Double, onAir: Set<Int>?, master: Int?, now: Long) =
        DeckLink.pos(deck, null, 0, position, heard, bpm, onAir, master, now)

    /** A player's status packet, laid out as https://djl-analysis.deepsymmetry.org/djl-analysis/vcdj.html describes it. */
    private fun status(slot: Int = 3, type: Int = 1, track: Int = 42, bpm: Int = 14000, pitch: Double = 1.0): CdjStatus {
        val b = ByteBuffer.allocate(0x200)
        b.put(byteArrayOf(0x51, 0x73, 0x70, 0x74, 0x31, 0x57, 0x6d, 0x4a, 0x4f, 0x4c, 0x0a)).put("CDJ-3000".toByteArray())
        b.put(0x21, 2).put(0x24, 2) // from player 2
        b.put(0x28, 1).put(0x29, slot.toByte()).put(0x2a, type.toByte()).putInt(0x2c, track) // a track on player 1's stick
        b.putInt(0x8c, (0x100000 * pitch).toInt()).putShort(0x92, bpm.toShort())
        return CdjStatus(DatagramPacket(b.array(), b.capacity(), InetAddress.getLoopbackAddress(), 50002))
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
