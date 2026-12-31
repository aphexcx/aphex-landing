package cx.aphex.bridge

/** Tells the person at the Mac what the decks do, one line per change, from the same frames the page gets. */
class Reporter(private val say: (String) -> Unit) {
    private val last = HashMap<Int, Pos>()
    private var decks = 0

    fun frame(frame: Frame) {
        when (frame) {
            is TrackFrame -> if (last[frame.deck]?.ref != frame.ref) last.remove(frame.deck)
            is Pos -> {
                val before = last.put(frame.deck, frame)
                val changes = listOfNotNull(
                    when {
                        frame.playing && before?.playing != true -> "plays from ${time(frame.ms)} at %.2f BPM".format(frame.bpm)
                        !frame.playing && before?.playing == true -> "stopped at ${time(frame.ms)}"
                        before != null && jumped(before, frame) -> "jumped from ${time(before.ms)} to ${time(frame.ms)}"
                        else -> null
                    },
                    when (frame.onAir) {
                        before?.onAir -> null
                        true -> "on air"
                        false -> "off air"
                        null -> "no word from the mixer"
                    },
                    if (frame.master && before?.master != true) "tempo master" else null,
                )
                if (changes.isNotEmpty()) say("Deck ${frame.deck}: ${changes.joinToString()}")
            }
            is Devices -> decks = frame.decks.size
            is Unheard -> (frame.say ?: "The decks are heard again".takeIf { decks > 0 })?.let(say) // (that they left is said already)
            is Hello, is LightsSocket -> Unit
        }
    }

    private fun jumped(before: Pos, now: Pos) =
        Math.abs((now.ms - before.ms) - (now.at - before.at) * 1000 * (if (now.playing) 1 else 0)) > JUMP_MS

    companion object {
        private const val JUMP_MS = 250.0

        fun time(ms: Double): String {
            val whole = Math.round(ms)
            return "%d:%02d.%03d".format(whole / 60_000, whole / 1000 % 60, whole % 1000)
        }
    }
}
