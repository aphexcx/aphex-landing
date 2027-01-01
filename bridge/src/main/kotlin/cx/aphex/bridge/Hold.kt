package cx.aphex.bridge

/**
 * The decks' network falls away under everybody at once: its one adapter is knocked out of the Mac, and is back some seconds or
 * a minute later (eight times in an hour on 2026-12-31). The players know nothing of it and play on. So the page goes on being
 * told what each deck last said of itself, run on at its last tempo, until the deck speaks again, for 90 seconds at most: a
 * drop that falls into such a gap strikes on its beat.
 *
 * Only while nothing at all is heard, of no player and no mixer. One deck that falls silent while anything else is heard is
 * gone, and nothing is told of it any more, as ever.
 *
 * `tell` gets the words for the person at the Mac when the network is gone, other ones when nothing is held any more, and null
 * when somebody is heard again. All times are of the clock that the packets carry (`System.nanoTime`).
 */
class Hold(private val tell: (String?) -> Unit) {
    /** What a deck said of itself, and when. */
    private class Word(val pos: Pos, val at: Long)

    /** The last word of each deck that is heard; and of each that is held, from before the network went. */
    private val words = HashMap<Int, Word>()
    private val held = HashMap<Int, Word>()

    private var heardAt: Long? = null // anybody, last
    private var takenAt: Long? = null // what was heard by then is in `words`
    private var gone = false
    private var backAt: Long? = null
    private var said: String? = null

    /** Something came from the decks' network: a player's packet or the mixer's. */
    @Synchronized
    fun heard(at: Long) { heardAt = maxOf(heardAt ?: at, at) }

    /** A deck's own status: back from a gap it is here before the deck's position. One that did something else meanwhile is not run on until then. */
    @Synchronized
    fun status(deck: Int, ref: String?, playing: Boolean) {
        val word = held[deck] ?: return
        if (word.pos.ref != ref || word.pos.playing != playing) held.remove(deck)
    }

    /** `spoken`: where the decks are that have a position now. The answer: what the page is told. To be called many times a second. */
    @Synchronized
    fun look(now: Long, spoken: List<Pos>): List<Pos> {
        val last = heardAt ?: return spoken
        if (now - last > QUIET_NANOS) {
            if (!gone) { gone = true; held += words; words.clear() }
        } else {
            if (gone) { gone = false; backAt = now }
            if (last != takenAt) { // else these are no words, but the old ones run on
                takenAt = last
                for (pos in spoken) { words[pos.deck] = Word(pos, now); held.remove(pos.deck) }
            }
            words.values.removeIf { now - it.at > ALONE_NANOS }
            if (now - (backAt ?: now) > RETURN_NANOS) held.clear()
        }
        held.values.removeIf { now - it.at > HOLD_NANOS }

        val say = if (now - last <= SAY_NANOS) null else GONE + if (held.values.any { it.pos.playing }) PLAYS_ON else BY_EAR
        if (say != said) { said = say; tell(say) }

        val own = if (gone) spoken.filter { it.deck !in held } else spoken
        val told = own.map { it.deck }.toSet()
        return own + held.values.filter { it.pos.deck !in told }.map { runOn(it, now) }
    }

    /** The deck as it is by now when it has just gone on: at its tempo, and in its loop if it was in one. */
    private fun runOn(word: Word, now: Long): Pos {
        val pos = word.pos
        if (!pos.playing) return pos.copy(at = Clock.seconds(now))
        val ms = pos.ms + (now - word.at) / 1e6 * (1 + (pos.pitch ?: 0.0) / 100)
        val loop = pos.loop?.takeIf { it.to > it.from && pos.ms < it.to && ms >= it.to }
        return pos.copy(ms = if (loop == null) ms else loop.from + (ms - loop.from) % (loop.to - loop.from), at = Clock.seconds(now))
    }

    companion object {
        /** All of them together are never this quiet: each sends at least every 200 ms. And the page gives a deck up after 800. */
        private const val QUIET_NANOS = 500_000_000L

        /** A deck that has not spoken for this long when the network goes was gone before (a position is run on for one second). */
        private const val ALONE_NANOS = 1_500_000_000L

        /** To join again takes up to seven seconds, and the first positions come a little later. Who is not back by then is not there. */
        private const val RETURN_NANOS = 15_000_000_000L

        private const val HOLD_NANOS = 90_000_000_000L
        private const val SAY_NANOS = 2_000_000_000L

        private const val GONE = "THE DECKS' NETWORK IS GONE: look at the hub and the decks' cable. "
        private const val PLAYS_ON = "The show plays on with what the decks last said, for 90 seconds at most."
        private const val BY_EAR = "The show runs by the microphone."
    }
}
