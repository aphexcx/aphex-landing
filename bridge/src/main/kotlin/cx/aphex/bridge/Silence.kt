package cx.aphex.bridge

import java.util.concurrent.TimeUnit

/**
 * Decks that are found and not heard. A player calls out to everybody on its network, and that is all `Found` means. What it
 * plays it tells only the devices that it sees itself, five times a second, also when it stands and when it holds no track. So
 * when all of them call and none tells, what this Mac sends does not reach them (seen with real players on 2026-12-30), and
 * without a word of it the show would look connected for hours. One deck that is silent while another tells is no such thing:
 * the page's stats have NOT HEARD on it.
 *
 * `words` makes the words for it, once, as a silence begins. `tell` gets them then, and null when it is over: a deck is heard,
 * or none is there any more.
 */
class Silence(private val words: (List<Int>) -> String, private val tell: (String?) -> Unit) {
    @Volatile private var heardAt: Long? = null
    private var foundAt: Long? = null
    private var silentSince: Long? = null

    /** A deck told what it plays, at this moment of the clock that `look` goes by (`System.nanoTime`). */
    fun heard(at: Long) { heardAt = at }

    /**
     * To be called every now and then, always on one thread. `calls`: the decks that are found, each with how long ago it last
     * called (ms). `joined`: since when we are on their network, null while we are not.
     */
    fun look(now: Long, calls: Map<Int, Long>, joined: Long?) {
        if (calls.isEmpty()) foundAt = null
        val found = if (calls.isEmpty()) now else foundAt ?: now.also { foundAt = it }
        val since = silentSince
        if (since != null) {
            if (calls.isNotEmpty() && (heardAt ?: since) <= since) return
            silentSince = null
            tell(null)
        } else {
            val quietFrom = listOfNotNull(found, joined ?: (found + JOINING_NANOS), heardAt).max()
            // Decks that are switched off are found for ten seconds more, but do not call.
            if (calls.isEmpty() || now - quietFrom < LIMIT_NANOS || calls.values.min() > CALLING_MS) return
            silentSince = now
            tell(words(calls.keys.sorted()))
        }
    }

    companion object {
        private const val LIMIT_NANOS = 5_000_000_000L

        /** To join takes up to seven seconds from the first deck on, and they tell us nothing before. */
        private const val JOINING_NANOS = 10_000_000_000L

        /** A player calls every second and a half: one call may be lost. */
        private const val CALLING_MS = 3_500L

        /** `on`: the interface the decks were found on, null when we could not join. `route`: one of the decks, and by which interface this Mac sends to it. */
        fun words(decks: List<Int>, on: String?, route: Pair<Int, String>?, named: (String) -> String): String {
            val one = decks.size == 1
            val who = if (one) "deck ${decks[0]}" else "decks ${decks.dropLast(1).joinToString()} and ${decks.last()}"
            val fault = "DECKS FOUND BUT NOT HEARD: $who "
            if (on == null) return fault + (if (one) "is there, and the bridge could not join its" else "are there, and the bridge could not join their") + " network. Its terminal says why."
            return fault + (if (one) "is on ${named(on)}, and does not say what it plays" else "are on ${named(on)}, and none says what it plays") +
                ". What this Mac sends does not seem to reach ${if (one) "it" else "them"}. Try: 1. take the decks' network adapter out of the Mac, count to ten, " +
                "put it back in. 2. pull the ceiling's cable, if it is in the decks' switch. 3. another cable, and another port on that switch." + when (route?.second) {
                    null -> ""
                    on -> " The Mac's route to deck ${route.first} is right ($on)."
                    else -> " The Mac's route to deck ${route.first} goes by ${named(route.second)}, not by $on. That alone silences no deck: do 1 to 3 first " +
                        "(bridge/README.md, \"The network on the night\")."
                }
        }
    }
}

/** This Mac's own word on its networks, as a person would ask for it in the terminal. */
object Routes {
    /** By which interface this Mac sends what goes to an address. */
    fun to(address: String): String? = interfaceIn(ask("/sbin/route", "-n", "get", address))

    /** An interface with its name in System Settings: `en10 (USB 10/100/1000 LAN)`. */
    fun named(name: String): String = named(name, ask("/usr/sbin/networksetup", "-listallhardwareports"))

    internal fun interfaceIn(answer: String): String? = Regex("interface: (\\S+)").find(answer)?.groupValues?.get(1)

    internal fun named(name: String, ports: String): String =
        Regex("Hardware Port: (.+)\nDevice: ${Regex.escape(name)}\n").find(ports)?.let { "$name (${it.groupValues[1]})" } ?: name

    /** What a command says; nothing when it cannot be run or takes too long. */
    private fun ask(vararg command: String): String = runCatching {
        val asked = ProcessBuilder(*command).redirectErrorStream(true).start()
        if (!asked.waitFor(2, TimeUnit.SECONDS)) { asked.destroyForcibly(); "" } else asked.inputStream.bufferedReader().readText()
    }.getOrDefault("")
}
