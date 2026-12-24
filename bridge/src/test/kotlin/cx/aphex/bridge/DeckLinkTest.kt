package cx.aphex.bridge

import java.io.File
import java.net.DatagramPacket
import java.net.InetAddress
import kotlin.test.Test
import kotlin.test.assertEquals
import kotlin.test.assertNotNull
import kotlin.test.assertNull
import org.deepsymmetry.beatlink.PrecisePosition
import org.deepsymmetry.beatlink.data.TrackPositionUpdate

class DeckLinkTest {
    private val second = 1_000_000_000L

    private fun position(playing: Boolean = true, pitch: Double = 1.02, reverse: Boolean = false, at: Long = 0) =
        TrackPositionUpdate(at, 60_000, 141, true, playing, pitch, reverse, null, true, false)

    /** A CDJ-3000's position packet, laid out as https://djl-analysis.deepsymmetry.org/djl-analysis/beats.html describes it. */
    private fun packet(deck: Int, ms: Int, pitchPercent: Double, bpm: Double): PrecisePosition {
        val b = ByteArray(0x3c)
        intArrayOf(0x51, 0x73, 0x70, 0x74, 0x31, 0x57, 0x6d, 0x4a, 0x4f, 0x4c, 0x0b).forEachIndexed { i, v -> b[i] = v.toByte() }
        "CDJ-3000".toByteArray().copyInto(b, 0x0b)
        fun int(at: Int, v: Int) = (0..3).forEach { b[at + it] = (v shr (24 - 8 * it)).toByte() }
        b[0x21] = deck.toByte()
        int(0x24, 300); int(0x28, ms); int(0x2c, (pitchPercent * 100).toInt()); int(0x38, (bpm * 10).toInt())
        return PrecisePosition(DatagramPacket(b, b.size, InetAddress.getLoopbackAddress(), 50001))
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
        val last = packet(2, 60_000, pitchPercent = 2.0, bpm = 142.8)
        val now = last.timestamp + 20_000_000
        fun pos(onAir: Set<Int>?, master: Int?) =
            assertNotNull(DeckLink.pos(2, position(at = last.timestamp), last, onAir, master, now))
        assertEquals(142.8, pos(null, null).bpm)
        assertEquals(60_020.4, pos(null, null).ms, 1e-6)
        assertEquals(Clock.seconds(now), pos(null, null).at)
        assertEquals(listOf(null, false, true), listOf(null, setOf(1), setOf(1, 2)).map { pos(it, null).onAir })
        assertEquals(listOf(false, false, true), listOf(null, 1, 2).map { pos(null, it).master })
    }

    @Test
    fun `a deck that has gone quiet has no position, so a pulled cable does not play on`() {
        val last = packet(1, 60_000, 0.0, 140.0)
        assertNotNull(DeckLink.pos(1, position(at = last.timestamp), last, null, null, last.timestamp + DeckLink.SILENCE_NANOS))
        assertNull(DeckLink.pos(1, position(at = last.timestamp), last, null, null, last.timestamp + DeckLink.SILENCE_NANOS + 1))
        assertNull(DeckLink.pos(1, position(), null, null, null, 0))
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
