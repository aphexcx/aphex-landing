package cx.aphex.bridge

import java.util.TreeMap
import kotlinx.coroutines.channels.Channel
import kotlinx.coroutines.channels.ReceiveChannel

/**
 * Everything the page may know, and the pages that listen. A page that connects gets the state as it stands, then every
 * frame, in order.
 */
class Hub {
    private var hello: Hello? = null
    private var devices: Devices? = null
    private var unheard: Unheard? = null
    private val tracks = TreeMap<Int, TrackFrame>()
    private val positions = TreeMap<Int, Pos>()

    private val pages = mutableSetOf<Channel<String>>()
    private val taps = mutableListOf<(Frame) -> Unit>()

    @Synchronized
    fun send(frame: Frame) {
        when (frame) {
            is Hello -> hello = frame
            is Devices -> devices = frame
            is Unheard -> unheard = frame.takeIf { it.say != null }
            is TrackFrame -> {
                // The same track without its data is no news: a page that comes now still gets the data we have
                val had = tracks[frame.deck]
                if (had == null || had.ref != frame.ref || frame.analysis != null) tracks[frame.deck] = frame
                if (positions[frame.deck]?.ref != frame.ref) positions.remove(frame.deck)
            }
            is Pos -> positions[frame.deck] = frame
            is LightsSocket -> Unit
        }
        taps.forEach { it(frame) }
        if (pages.isEmpty() || frame is LightsSocket) return
        val text = frame.text()
        // A page that has not read for this long is gone or hung: it is cut off, and connects again if it lives.
        pages.removeAll { page -> page.trySend(text).isFailure.also { if (it) page.close() } }
    }

    /** Also gets every frame, on the sender's thread. */
    @Synchronized
    fun tap(listener: (Frame) -> Unit) {
        state().forEach(listener)
        taps += listener
    }

    @Synchronized
    fun connect(): ReceiveChannel<String> {
        val page = Channel<String>(capacity = 4096)
        state().forEach { page.trySend(it.text()) }
        pages += page
        return page
    }

    @Synchronized
    fun disconnect(page: ReceiveChannel<String>) {
        pages.removeAll { it === page }
    }

    /** A replay from the top: nothing of the last run is left, for the next page or for one that is still here. */
    @Synchronized
    fun forget() {
        tracks.values.filter { it.ref != null }.forEach { send(TrackFrame(it.deck, null, null)) }
        if (unheard != null) send(Unheard(null))
        hello = null
        devices = null
        tracks.clear()
        positions.clear()
    }

    private fun state(): List<Frame> = listOfNotNull(hello, devices, unheard) + tracks.values + positions.values
}
