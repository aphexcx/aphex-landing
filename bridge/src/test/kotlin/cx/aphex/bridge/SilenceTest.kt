package cx.aphex.bridge

import kotlin.test.Test
import kotlin.test.assertContains
import kotlin.test.assertEquals
import kotlin.test.assertNull

class SilenceTest {
    /** Seconds from the first one on. A deck calls from `calls.start` to `calls.end`, and says what it plays in each of `talks`. */
    private class Player(val number: Int, val calls: ClosedFloatingPointRange<Double>, vararg val talks: ClosedFloatingPointRange<Double>)

    private class Row(val what: String, val said: String, val joined: Double?, vararg val players: Player)

    private val always = 0.0..60.0

    /** The latest of a range's moments, one every `step`, that is not after `now`. */
    private fun ClosedFloatingPointRange<Double>.last(step: Double, now: Double): Double? =
        if (now < start) null else start + Math.floor((minOf(now, endInclusive) - start) / step + 1e-9) * step

    /** A minute as the bridge lives it: a look every half second, a call every 1.5, a status every 0.2; a deck that left is still found for 10 seconds. */
    private fun minute(row: Row): String {
        val said = mutableListOf<String>()
        var now = 0.0
        val silence = Silence(words = { decks -> "silent $decks" }) { said += "%.1f %s".format(now, it ?: "over") }
        fun nanos(seconds: Double) = Math.round((seconds + 1) * 1e9) // (never 0: that is a moment like any other)
        while (now <= 60) {
            row.players.flatMap { it.talks.toList() }.mapNotNull { it.last(0.2, now) }.maxOrNull()?.let { silence.heard(nanos(it)) }
            val found = row.players.mapNotNull { p -> p.calls.last(1.5, now)?.takeIf { now - it <= 10 }?.let { p.number to Math.round((now - it) * 1000) } }
            silence.look(nanos(now), found.toMap(), row.joined?.takeIf { it <= now }?.let(::nanos))
            now += 0.5
        }
        return said.joinToString("; ")
    }

    @Test
    fun `decks that are found and not heard for 5 seconds are said once, and once more when that is over`() {
        val rows = listOf(
            Row("nothing is found", "", null),
            Row("found, joined, and heard from then on", "", 4.5, Player(1, always, 4.7..60.0), Player(2, always, 4.7..60.0)),
            Row("joining takes long", "", 9.0, Player(1, always, 9.2..60.0)),
            Row("all fall silent at 20 and go on calling", "25.0 silent [1, 2]", 4.5, Player(1, always, 4.7..19.9), Player(2, always, 4.7..19.9)),
            Row("and are heard again", "25.0 silent [1, 2]; 40.0 over", 4.5, Player(1, always, 4.7..19.9, 40.0..60.0), Player(2, always, 4.7..19.9)),
            Row("a gap of 4 seconds", "", 4.5, Player(1, always, 4.7..19.9, 23.9..60.0)),
            Row("one is silent and the other talks", "", 4.5, Player(1, always, 4.7..19.9), Player(2, always, 4.7..60.0)),
            Row("never heard since we joined", "9.5 silent [3]", 4.5, Player(3, always)),
            Row("we never get to join", "15.0 silent [3]", null, Player(3, always)),
            Row("one leaves in the silence", "25.0 silent [1, 2]", 4.5, Player(1, always, 4.7..19.9), Player(2, 0.0..30.0, 4.7..19.9)),
            Row("all leave in the silence", "25.0 silent [1, 2]; 40.5 over", 4.5, Player(1, 0.0..30.0, 4.7..19.9), Player(2, 0.0..30.0, 4.7..19.9)),
            Row("one comes in the silence, and talks", "25.0 silent [1]; 33.0 over", 4.5, Player(1, always, 4.7..19.9), Player(2, 32.0..60.0, 33.0..60.0)),
            Row("all are switched off", "", 4.5, Player(1, 0.0..20.0, 4.7..20.0), Player(2, 0.0..20.0, 4.7..20.0)),
            Row("the one that talked is switched off, the other never talked", "25.0 silent [1, 2]", 4.5, Player(1, 0.0..20.0, 4.7..20.0), Player(2, always)),
            Row("silent, gone, back, and silent again", "25.0 silent [1]; 36.0 over; 50.0 silent [1]", 4.5, Player(1, 0.0..25.5, 4.7..19.9), Player(1, 45.0..60.0)),
        )
        assertEquals("", rows.mapNotNull { row -> minute(row).let { if (it == row.said) null else "${row.what}: '${row.said}', but it says '$it'" } }.joinToString("\n"))
    }

    @Test
    fun `the words name the decks, their adapter, what to try, and where the Mac's route to them goes`() {
        val tries = "Try: 1. take the decks' network adapter out of the Mac, count to ten, put it back in. 2. pull the ceiling's cable, if it is in the decks' switch. 3. another cable, and another port on that switch."
        assertEquals(
            "DECKS FOUND BUT NOT HEARD: decks 1, 2, 3 and 4 are on en7 (USB LAN), and none says what it plays. What this Mac sends does not seem to reach them. $tries" +
                " The Mac's route to deck 1 is right (en7).",
            Silence.words(listOf(1, 2, 3, 4), "en7", 1 to "en7") { "$it (USB LAN)" },
        )
        assertEquals(
            "DECKS FOUND BUT NOT HEARD: deck 2 is on en7 (USB LAN), and does not say what it plays. What this Mac sends does not seem to reach it. $tries" +
                " The Mac's route to deck 2 goes by en9 (Phone), not by en7. That alone silences no deck: do 1 to 3 first (bridge/README.md, \"The network on the night\").",
            Silence.words(listOf(2), "en7", 2 to "en9") { mapOf("en7" to "en7 (USB LAN)", "en9" to "en9 (Phone)").getValue(it) },
        )
        assertContains(Silence.words(listOf(2, 3), "en7", null) { it }, Regex("^DECKS FOUND BUT NOT HEARD: decks 2 and 3 are on en7,.*that switch\\.$"))
        assertEquals(
            "DECKS FOUND BUT NOT HEARD: decks 2 and 3 are there, and the bridge could not join their network. Its terminal says why.",
            Silence.words(listOf(2, 3), null, null) { it },
        )
    }

    @Test
    fun `the Mac's own answers are read as a person reads them`() {
        assertEquals("en7", Routes.interfaceIn("   route to: 169.254.1.2\ndestination: 169.254.0.0\n       mask: 255.255.0.0\n  interface: en7\n      flags: <UP,DONE,CLONING,STATIC>\n"))
        assertNull(Routes.interfaceIn("route: writing to routing socket: not in table\n"))
        val ports = "\nHardware Port: Wi-Fi\nDevice: en0\nEthernet Address: 02:00:00:00:00:01\n\nHardware Port: USB 10/100 LAN\nDevice: en7\nEthernet Address: 02:00:00:00:00:02\n\nVLAN Configurations\n"
        assertEquals(listOf("en0 (Wi-Fi)", "en7 (USB 10/100 LAN)", "utun3", "en"), listOf("en0", "en7", "utun3", "en").map { Routes.named(it, ports) })
    }
}
