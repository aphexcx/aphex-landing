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

    /** The mixer's word, which comes when it has one: back from a gap it may be here before a deck's position, and he may have mixed meanwhile. */
    @Synchronized
    fun onAir(channels: Set<Int>) {
        for (decks in listOf(words, held)) decks.replaceAll { deck, word -> Word(word.pos.copy(onAir = deck in channels), word.at) }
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
        val loop = pos.loop?.takeIf { it.to > it.from && pos.ms < it.to + PAST_MS }
        val into = ms - (loop?.from ?: 0)
        return pos.copy(ms = if (loop == null || into < lengthOf(loop, pos)) ms else loop.from + into % lengthOf(loop, pos), at = Clock.seconds(now))
    }

    /**
     * How long a loop is (ms). Its ends are told in steps of 65.536 ms, and that much too long or too short at every turn would
     * soon be off the beat: so it is as long as the beats it is meant to have, when it can be a half or a whole number of them.
     */
    private fun lengthOf(loop: Loop, pos: Pos): Double {
        val told = (loop.to - loop.from).toDouble()
        if (pos.bpm <= 0) return told
        val beat = 60_000 / pos.bpm * (1 + (pos.pitch ?: 0.0) / 100) // in the track, whose own tempo is the one that is heard less the pitch
        val meant = beat * if (told < 0.75 * beat) 0.5 else Math.round(told / beat).toDouble()
        return if (Math.abs(told - meant) <= STEP_MS) meant else told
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

        /** The two ends of a loop together are told to this; and a position is run on past the end by up to this much, until the deck's next word. */
        private const val STEP_MS = 66.0
        private const val PAST_MS = 100

        private const val GONE = "THE DECKS' NETWORK IS GONE: look at the hub and the decks' cable. "
        private const val PLAYS_ON = "The show plays on with what the decks last said, for 90 seconds at most."
        private const val BY_EAR = "The show runs by the microphone."
    }
}
