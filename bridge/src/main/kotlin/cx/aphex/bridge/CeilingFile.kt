package cx.aphex.bridge

import java.io.IOException
import java.net.InetAddress
import java.nio.file.NoSuchFileException
import java.nio.file.Path
import kotlin.io.path.name
import kotlin.io.path.readText
import kotlinx.serialization.Serializable
import kotlinx.serialization.json.Json

/**
 * The lights one output of one box feeds, the light nearest the box first: for each the place in the frame, from 0, of its
 * zone's red, with green and blue behind it. A null light stays dark.
 */
class Run(val box: String, val address: InetAddress, val output: Int, val lights: List<Int?>) {
    fun colours(dmx: ByteArray) = ByteArray(lights.size * 3) { i -> lights[i / 3]?.let { dmx[it + i % 3] } ?: 0 }
}

/** What the ceiling file asks of the bridge. `bind` is this Mac's own address on the ceiling's cable. */
class CeilingPlan(val text: String, val bind: InetAddress, val runs: List<Run>) {
    companion object {
        private val ADDRESSES = 317..509 // of a zone's red: the stage lights end at 316, and blue is at most 511
        private const val ZONES = 65
        private val OUTPUTS = 1..8
        private const val LIGHTS = OUTPUT_CHANNELS / 3

        // What the file also holds, the places of the zones and of the lights, is for the page
        private val parser = Json { ignoreUnknownKeys = true }

        @Serializable private class File(val v: Int, val bind: String, val boxes: Map<String, String>, val zones: List<Zone>, val runs: List<Output>)
        @Serializable private class Zone(val id: String, val address: Int)
        @Serializable private class Output(val box: String, val output: Int, val zone: List<String?>)

        /** An IllegalArgumentException says which rule the file breaks, and where. */
        fun of(text: String): CeilingPlan {
            browserObject(text)
            val file = parser.decodeFromString<File>(text) // from the text, for then an error names the whole path to its place
            require(file.v == 1) { "its v is ${file.v}, and this bridge knows 1" }
            val bind = requireNotNull(addressOf(file.bind)) { "bind: '${file.bind}' is no address in numbers" }
            val boxes = file.boxes.mapValues { (name, text) ->
                val address = requireNotNull(addressOf(text)) { "box $name: '$text' is no address in numbers" }
                require(address.address[0].toInt() in setOf(10, 127)) { "box $name: $text does not begin with 10. or 127." }
                address
            }
            return CeilingPlan(text, bind, runs(file.runs, boxes, places(file.zones)))
        }

        private fun places(zones: List<Zone>): Map<String, Int> {
            require(zones.size <= ZONES) { "it has ${zones.size} zones, and $ZONES fit" }
            for (zone in zones) require(zone.address in ADDRESSES) { "zone ${zone.id}: its address ${zone.address} is not from ${ADDRESSES.first} to ${ADDRESSES.last}" }
            zones.groupBy { it.id }.forEach { (id, same) -> require(same.size == 1) { "two zones are called $id" } }
            zones.sortedBy { it.address }.zipWithNext { a, b ->
                require(b.address - a.address >= 3) { "zones ${a.id} and ${b.id} overlap: their addresses are ${a.address} and ${b.address}" }
            }
            return zones.associate { it.id to it.address - 1 }
        }

        private fun runs(outputs: List<Output>, boxes: Map<String, InetAddress>, places: Map<String, Int>): List<Run> {
            val seen = mutableSetOf<Pair<String, Int>>()
            return outputs.map { run ->
                val where = "box ${run.box}, output ${run.output}"
                val address = requireNotNull(boxes[run.box]) { "$where: there is no box ${run.box}" }
                require(run.output in OUTPUTS) { "$where: a box has the outputs ${OUTPUTS.first} to ${OUTPUTS.last}" }
                require(seen.add(run.box to run.output)) { "$where is there twice" }
                require(run.zone.size <= LIGHTS) { "$where has ${run.zone.size} lights, and $LIGHTS fit" }
                Run(run.box, address, run.output, run.zone.mapIndexed { i, id ->
                    id?.let { requireNotNull(places[it]) { "$where, light ${i + 1}: there is no zone $it" } }
                })
            }
        }
    }
}

/**
 * Which ceiling light shows which channels, written by the ceiling's tools. The file is the ceiling's switch: without it there
 * is none. One that breaks a rule is refused whole, and the last good one stays in use.
 */
class CeilingFile(private val file: Path, private val say: (String) -> Unit) {
    private var good: CeilingPlan? = null
    private var told: String? = null

    /** The plan to go by, from the file as it is at this moment: the same object for as long as it stays the same. */
    @Synchronized
    fun now(): CeilingPlan? {
        val news = try {
            val text = file.readText()
            if (text != good?.text) { good = CeilingPlan.of(text); told = null }
            "${file.name} is read: ${summary(good!!)}"
        } catch (e: NoSuchFileException) {
            good = null
            "there is no $file, so nothing goes to the ceiling"
        } catch (e: IOException) {
            refused(e)
        } catch (e: IllegalArgumentException) {
            refused(e)
        }
        if (news != told) say("Ceiling: $news")
        told = news
        return good
    }

    private fun refused(why: Exception) = "${file.name} is refused, and " +
        (if (good != null) "the last good one stays in use" else "nothing goes to the ceiling until it is right") +
        ": ${(why.message ?: "$why").lineSequence().first().take(200)}"

    private fun summary(plan: CeilingPlan) = "${plan.runs.size} runs on the boxes ${plan.runs.map { it.box }.distinct().sorted().joinToString()}, " +
        "${plan.runs.sumOf { it.lights.size }} lights in ${plan.runs.flatMap { it.lights }.filterNotNull().distinct().size} zones"
}
