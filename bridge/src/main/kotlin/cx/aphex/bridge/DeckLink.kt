package cx.aphex.bridge

import java.net.BindException
import java.util.concurrent.ConcurrentHashMap
import java.util.concurrent.Executors
import java.util.concurrent.TimeUnit
import kotlin.concurrent.thread
import kotlin.io.path.exists
import kotlin.io.path.readBytes
import org.deepsymmetry.beatlink.BeatFinder
import org.deepsymmetry.beatlink.CdjStatus
import org.deepsymmetry.beatlink.DeviceAnnouncement
import org.deepsymmetry.beatlink.DeviceAnnouncementListener
import org.deepsymmetry.beatlink.DeviceFinder
import org.deepsymmetry.beatlink.DeviceUpdate
import org.deepsymmetry.beatlink.DeviceUpdateListener
import org.deepsymmetry.beatlink.LifecycleListener
import org.deepsymmetry.beatlink.LifecycleParticipant
import org.deepsymmetry.beatlink.OnAirListener
import org.deepsymmetry.beatlink.PrecisePosition
import org.deepsymmetry.beatlink.PrecisePositionListener
import org.deepsymmetry.beatlink.Util
import org.deepsymmetry.beatlink.VirtualCdj
import org.deepsymmetry.beatlink.data.AnalysisTagFinder
import org.deepsymmetry.beatlink.data.BeatGridFinder
import org.deepsymmetry.beatlink.data.CrateDigger
import org.deepsymmetry.beatlink.data.CueList
import org.deepsymmetry.beatlink.data.DataReference
import org.deepsymmetry.beatlink.data.MetadataFinder
import org.deepsymmetry.beatlink.data.TimeFinder
import org.deepsymmetry.beatlink.data.TrackMetadataListener
import org.deepsymmetry.beatlink.data.TrackPositionUpdate
import org.deepsymmetry.beatlink.dbserver.ConnectionManager
import org.slf4j.LoggerFactory

/**
 * The decks' network, through beat-link: we join it as one more player that never plays, and the players then tell us what
 * they do. We ask them for a track's data. We never tell a player to do anything: no load, sync, tempo, master or start
 * (`NoCommandsTest` holds this file to it).
 */
class DeckLink(private val player: Int, private val hub: Hub, private val say: (String) -> Unit) {
    private val log = LoggerFactory.getLogger("link")
    private val devices = DeviceFinder.getInstance()
    private val virtualPlayer = VirtualCdj.getInstance()
    private val loader = TrackLoader(BeatLinkData, hub, name = ::nameOf, say = say)

    /** The channels the mixer last called audible. It says so only while one is here with the feature on. */
    @Volatile private var onAir: Set<Int>? = null
    private var joinedAs = 0
    @Volatile private var joinedAt: Long? = null

    private val silence = Silence(::whyUnheard) { fault(0, it) }
    private val hold = Hold { fault(1, it) }

    /** What keeps the decks from being heard: they are found and say nothing, else their network is gone. One line for both, in the terminal and in the page's stats. */
    private val faults = arrayOfNulls<String>(2)
    private var told: String? = null

    @Synchronized
    private fun fault(which: Int, words: String?) {
        faults[which] = words
        val now = faults.firstNotNullOfOrNull { it }
        if (now != told) { told = now; hub.send(Unheard(now)) }
    }

    /** What each deck that sends precise positions (a CDJ-3000 does, every 30 ms) last said itself of where it is. */
    private val packets = ConcurrentHashMap<Int, PrecisePosition>()

    fun start() {
        virtualPlayer.useStandardPlayerNumber = false
        devices.addDeviceAnnouncementListener(object : DeviceAnnouncementListener {
            override fun deviceFound(announcement: DeviceAnnouncement) = devicesChanged("Found", announcement)
            override fun deviceLost(announcement: DeviceAnnouncement) = devicesChanged("Lost", announcement)
        })
        virtualPlayer.addLifecycleListener(object : LifecycleListener {
            override fun started(sender: LifecycleParticipant) = Unit
            override fun stopped(sender: LifecycleParticipant) {
                joinedAt = null
                say("Off the decks' network")
                loader.clear()
                sendDevices()
            }
        })
        MetadataFinder.getInstance().addTrackMetadataListener(TrackMetadataListener { update ->
            loader.deck(update.player, update.metadata?.let {
                LoadedTrack(
                    it.trackReference, it.title.orEmpty(), it.artist?.label.orEmpty(), it.duration, it.tempo / 100.0,
                    it.key?.label, it.cueList?.entries?.map(::cueOf),
                )
            })
        })
        virtualPlayer.addUpdateListener(DeviceUpdateListener(::heard))
        BeatFinder.getInstance().addPrecisePositionListener(PrecisePositionListener(::heard))
        BeatFinder.getInstance().addOnAirListener(OnAirListener { channels -> mixer(channels.toSet()) })

        hub.send(Hello(1, player))
        sendDevices()
        thread(isDaemon = true, name = "stay on the network") {
            while (true) {
                try { stayOn() } catch (e: Exception) { explain(e) }
                Thread.sleep(2000)
            }
        }
        Executors.newSingleThreadScheduledExecutor { Thread(it, "positions").apply { isDaemon = true } }
            .scheduleAtFixedRate(::sendPositions, 0, TICK_MS, TimeUnit.MILLISECONDS)
        // On a thread of its own: once in a silence it asks the Mac for its route, which takes a moment.
        Executors.newSingleThreadScheduledExecutor { Thread(it, "silence").apply { isDaemon = true } }
            .scheduleAtFixedRate(::listen, 500, 500, TimeUnit.MILLISECONDS)
    }

    /** Joins, or joins again after the cable was out. Everything here does nothing when it already runs. */
    private fun stayOn() {
        // beat-link forgets the number when it stops, and a finder that starts it again would let it take any other.
        if (virtualPlayer.isRunning && virtualPlayer.deviceNumber.toInt() != joinedAs) virtualPlayer.stop()
        if (!virtualPlayer.isRunning) {
            devices.start()
            if (devices.currentDevices.isEmpty()) return
            if (devices.currentDevices.any { it.deviceNumber == player }) {
                tell("Another device is player $player. Start with another --player, or give that one another number")
                return
            }
            if (!virtualPlayer.start(player.toByte())) {
                tell("Could not join as player $player yet; still trying (~/.aphex-live/bridge.log says why)")
                return
            }
            joinedAs = virtualPlayer.deviceNumber.toInt()
            joinedAt = System.nanoTime()
            lastTrouble = ""
            rounds = 0
            say("Joined the decks' network as player $joinedAs")
            hub.send(Hello(1, joinedAs))
            sendDevices()
        }
        BeatFinder.getInstance().start()
        MetadataFinder.getInstance().start()
        CrateDigger.getInstance().start()
        BeatGridFinder.getInstance().start()
        AnalysisTagFinder.getInstance().start()
        TimeFinder.getInstance().start()
        if (rounds++ % 5 == 1) askAgain()
    }

    private var rounds = 0 // since we joined, one every two seconds

    /**
     * beat-link asks a player where its database is when it first hears it, for six seconds, and then never again. A player
     * that takes longer to start would have no tracks for the whole night, and neither would one that answers so fast that
     * beat-link, itself just starting, drops the answer (`ConnectionManager.start` in 8.0.0). beat-link's own question, put again to those that
     * have not answered: telling it that the player was found does just that, and leaves the other players alone.
     */
    private fun askAgain() {
        val databases = ConnectionManager.getInstance()
        val asks = devices.deviceAnnouncementListeners.first { it.javaClass.name.startsWith(ConnectionManager::class.java.name) }
        devices.currentDevices
            .filter { isDeck(it) && databases.getPlayerDBServerPort(it.deviceNumber) !in 1 until NOT_READY }
            .forEach { log.info("asking player {} for its database again", it.deviceNumber); asks.deviceFound(it) }
    }

    private var lastTrouble = ""

    private fun explain(e: Exception) {
        val trouble = if (e is BindException)
            "Another program holds the decks' network ports: close rekordbox (and any other DJ Link program) on this Mac"
        else "Trouble on the decks' network: $e"
        log.info("details", e)
        tell(trouble)
    }

    /** Says a trouble once, not at every try. */
    private fun tell(trouble: String) {
        if (trouble != lastTrouble) say(trouble)
        lastTrouble = trouble
    }

    private fun devicesChanged(what: String, device: DeviceAnnouncement) {
        // CDJ-3000s fight over which of them hosts this one, so it comes and goes all night.
        if (device.deviceName == "NXS-GW") return
        say("$what ${device.deviceName} (number ${device.deviceNumber})")
        if (devices.isRunning && devices.currentDevices.none(::isMixer)) onAir = null
        sendDevices()
    }

    private fun isDeck(device: DeviceAnnouncement) = device.deviceNumber in 1..6 && !isMixer(device)

    private fun isMixer(device: DeviceAnnouncement) = device.deviceNumber == 33 || device.deviceName.startsWith("DJM")

    private var lastDevices: Devices? = null

    @Synchronized
    private fun sendDevices() {
        val here = if (devices.isRunning) devices.currentDevices else emptySet()
        val now = Devices(
            here.filter(::isDeck).map { Deck(it.deviceNumber, it.deviceName) }.sortedBy { it.n },
            mixer = here.any(::isMixer),
        )
        if (now != lastDevices) hub.send(now)
        lastDevices = now
    }

    private fun listen() {
        try {
            val now = System.currentTimeMillis()
            val calls = if (devices.isRunning) devices.currentDevices.filter(::isDeck).associate { it.deviceNumber to now - it.timestamp } else emptyMap()
            listen(System.nanoTime(), calls, joinedAt)
        } catch (e: Exception) {
            log.warn("listening", e)
        }
    }

    /** `calls`: the decks that are found, each with how long ago it last called (ms). */
    internal fun listen(now: Long, calls: Map<Int, Long>, joined: Long?) = silence.look(now, calls, joined)

    /** Asked once, as a silence begins: where the decks were found, and where this Mac sends what goes to one of them. */
    private fun whyUnheard(decks: List<Int>): String {
        val on = if (virtualPlayer.isRunning) virtualPlayer.matchingInterfaces.firstOrNull()?.name else null
        val route = decks.firstNotNullOfOrNull { deck ->
            val address = (if (devices.isRunning) devices.getLatestAnnouncementFrom(deck) else null)?.address?.hostAddress
            address?.let(Routes::to)?.let { deck to it }
        }
        return Silence.words(decks, on, route, Routes::named)
    }

    /** The mixer's word on which channels are audible. */
    internal fun mixer(channels: Set<Int>) {
        onAir = channels
        hold.onAir(channels)
    }

    /** What a device says of itself, many times a second: a player's status names the track it holds. */
    internal fun heard(update: DeviceUpdate) {
        hold.heard(update.timestamp)
        if (update is CdjStatus) {
            silence.heard(update.timestamp)
            hold.status(update.deviceNumber, trackOn(update)?.let(::nameOf), update.isPlaying)
            loader.holds(update.deviceNumber, trackOn(update), update.timestamp)
        }
        if (update is PrecisePosition) packets[update.deviceNumber] = update
    }

    /**
     * What the page is told of where a deck is, by the deck's latest status, by where beat-link has it, and by when it last
     * sent anything (`last`). A deck that sends precise positions is followed by those alone: at every beat packet beat-link
     * puts the start of a beat, this one or the next, in place of the deck's own word, until the deck's next word.
     */
    internal fun posOf(position: TrackPositionUpdate, status: CdjStatus, last: Long, master: Int?, now: Long): Pos? {
        val deck = status.deviceNumber
        val track = trackOn(status)
        val named = loader.since(deck, track) ?: return null // its status is here, but not at the loader yet
        fun at(position: TrackPositionUpdate, heard: Long) = pos(deck, track, named, position, heard, tempo(status), onAir, master, now)
            ?.copy(synced = status.isSynced, cued = status.isCued, loop = loopOf(status), pitch = Math.round(Util.pitchToPercentage(status.pitch.toLong()) * 100) / 100.0)
        if (!position.precise) return at(position, last)
        val packet = packets[deck] ?: return null
        return at(positionIn(packet, status), packet.timestamp)
    }

    private var tick = 0

    private fun sendPositions() {
        try {
            tick++
            for (pos in report(System.nanoTime(), positions())) {
                // A deck that stands still says so five times a second.
                if (pos.playing || tick % (200 / TICK_MS).toInt() == 0) hub.send(pos)
            }
        } catch (e: Exception) {
            log.warn("positions", e)
        }
    }

    /** `spoken`: the decks that have a position. The answer: what the page is told, in a gap too. */
    internal fun report(now: Long, spoken: List<Pos>): List<Pos> = hold.look(now, spoken)

    /** Where the decks are that are heard. When beat-link stops under us there are none, and no more than that. */
    private fun positions(): List<Pos> = try {
        val time = TimeFinder.getInstance()
        if (!time.isRunning) emptyList() else {
            val master = virtualPlayer.tempoMaster?.deviceNumber
            time.latestPositions.mapNotNull { (deck, position) ->
                val status = virtualPlayer.getLatestStatusFor(deck) as? CdjStatus // null: it has not said yet what it holds
                val last = time.getLatestUpdateFor(deck)
                if (status == null || last == null) null else posOf(position, status, last.timestamp, master, System.nanoTime())
            }
        }
    } catch (e: Exception) {
        log.warn("positions", e)
        emptyList()
    }

    companion object {
        private const val TICK_MS = 25L

        /** A player sends something at least every 200 ms. After this long without a word it is gone, wherever it was heading. */
        const val SILENCE_NANOS = 1_000_000_000L

        /**
         * `heard` is when the deck last sent anything, `named` when its status first named `track`, on the same clock as `now`.
         * A position from before that is the old track's: where that one was, and that it played.
         */
        fun pos(deck: Int, track: DataReference?, named: Long, position: TrackPositionUpdate, heard: Long, bpm: Double, onAir: Set<Int>?, master: Int?, now: Long): Pos? {
            if (now - heard > SILENCE_NANOS || position.timestamp < named) return null
            return Pos(deck, track?.let(::nameOf), millisAt(position, now), bpm, position.playing, onAir?.contains(deck), master == deck, Clock.seconds(now))
        }

        /** A precise packet as a position. It has no word on whether the deck plays, or which way: its status does. */
        private fun positionIn(packet: PrecisePosition, status: CdjStatus) = TrackPositionUpdate(
            packet.timestamp, packet.playbackPosition.toLong(), 0, true, status.isPlaying, Util.pitchToMultiplier(packet.pitch.toLong()),
            status.isPlayingBackwards, null, true, false,
        )

        /** From the status packets: they carry the tempo in hundredths, the CDJ-3000's position packets only in tenths. */
        fun tempo(status: DeviceUpdate?): Double =
            if (status == null || status.bpm == NO_BPM) 0.0 else Math.round(status.effectiveTempo * 100) / 100.0

        private const val NO_BPM = 0xffff

        /** The loop a player says it plays; its end is 0 when there is none, or when the player is too old to tell. */
        private fun loopOf(status: CdjStatus) =
            if (status.loopEnd > status.loopStart) Loop(status.loopStart + HALF_STEP_MS, status.loopEnd + HALF_STEP_MS) else null

        private const val HALF_STEP_MS = 32

        fun cueOf(cue: CueList.Entry) =
            Cue(cue.cueTime, cue.hotCueNumber, if (cue.isLoop) cue.loopTime else null, "#%06x".format(cue.color.rgb and 0xffffff))

        /** What a player that is still starting gives as its database's port. */
        private const val NOT_READY = 0xffff

        /** The track a player says it has loaded, named as beat-link's own finder names it; null when it has none. */
        fun trackOn(status: CdjStatus): DataReference? {
            val none = status.trackType in setOf(CdjStatus.TrackType.UNKNOWN, CdjStatus.TrackType.NO_TRACK) ||
                status.trackSourceSlot in setOf(CdjStatus.TrackSourceSlot.UNKNOWN, CdjStatus.TrackSourceSlot.NO_TRACK) ||
                status.rekordboxId == 0
            return if (none) null
            else DataReference(status.trackSourcePlayer, status.trackSourceSlot, status.rekordboxId, status.trackType)
        }

        /** A track's name in the frames: the player whose stick or disc it is on, which of the two, its number there. */
        fun nameOf(track: DataReference) = "${track.player}/${track.slot}/${track.rekordboxId}/${track.trackType}"

        /** Where the deck is now, from where it last was: beat-link's own sum, without rounding to whole milliseconds. */
        fun millisAt(position: TrackPositionUpdate, now: Long): Double {
            if (!position.playing) return position.milliseconds.toDouble()
            val moved = (now - position.timestamp) / 1e6 * position.pitch
            return maxOf(0.0, position.milliseconds + if (position.reverse) -moved else moved)
        }
    }
}

/**
 * A track's data from the player that holds its stick, by whichever way beat-link gets it: the player's files, or its
 * database. beat-link's finder for waveforms stays off: it also asks for previews, which we have no use for.
 */
private object BeatLinkData : TrackData<DataReference> {
    override fun beats(track: DataReference) = BeatGridFinder.getInstance().requestBeatGridFrom(track)?.let { grid ->
        (1..grid.beatCount).map { GridBeat(grid.getTimeWithinTrack(it).toInt(), grid.getBeatWithinBar(it)) }
    }

    override fun phrases(track: DataReference) = Anlz.phrases(ask(track, ".EXT", "PSSI"))

    override fun wave(track: DataReference) = Anlz.wave(ask(track, ".2EX", "PWV7"))

    /**
     * Nobody is known to have read this over the link. beat-link does not know the tag: when it has the player's files it
     * hands back the first tag it does not know, which is another one. But asking makes it fetch the file, and we find the
     * tag in there ourselves. Without the files the question goes to the player's database, and the answer is the tag.
     */
    override fun vocal(track: DataReference): Vocal? {
        val answer = ask(track, ".2EX", "PVDI")
        val file = CrateDigger.getInstance().downloadDirectory.toPath()
            .resolve("player-${track.player}-slot-${track.slot.protocolValue}-track-${track.rekordboxId}-anlz.2ex")
        return Anlz.vocal(if (file.exists()) Anlz.sections(file.readBytes())["PVDI"] else answer)
    }

    private fun ask(track: DataReference, file: String, tag: String) =
        AnalysisTagFinder.getInstance().requestAnalysisTagFrom(track, file, tag)
}
