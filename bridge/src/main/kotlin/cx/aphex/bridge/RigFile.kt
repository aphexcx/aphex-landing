package cx.aphex.bridge

import java.nio.file.Path
import java.nio.file.StandardCopyOption.ATOMIC_MOVE
import java.nio.file.StandardCopyOption.REPLACE_EXISTING
import java.time.Instant
import java.time.temporal.ChronoUnit
import kotlin.io.path.createDirectories
import kotlin.io.path.exists
import kotlin.io.path.moveTo
import kotlin.io.path.name
import kotlin.io.path.readText
import kotlin.io.path.writeText
import kotlinx.serialization.json.JsonArray
import kotlinx.serialization.json.JsonElement
import kotlinx.serialization.json.JsonObject
import kotlinx.serialization.json.JsonPrimitive

/** Which lights stand where: written by the rig room (`/live/rig/`), read by the page. What is in it is theirs to know. */
class RigFile(private val file: Path) {
    fun read(): String? = if (file.exists()) file.readText() else null

    /** False, and nothing is written, when `text` is not a JSON object. */
    @Synchronized
    fun write(text: String): Boolean {
        if (!isObject(text)) return false
        val was = read()
        file.toAbsolutePath().parent.createDirectories()
        if (was != null && was != text) {
            val stamp = Instant.now().truncatedTo(ChronoUnit.SECONDS).toString().filter { it.isDigit() || it == 'T' }
            put(file.resolveSibling(file.name + if (isObject(was)) ".bak" else ".unreadable-$stamp"), was)
        }
        put(file, text)
        return true
    }

    /** The whole file or none of it: written beside, then renamed over. */
    private fun put(file: Path, text: String) {
        val beside = file.resolveSibling("${file.name}.tmp")
        beside.writeText(text)
        beside.moveTo(file, ATOMIC_MOVE, REPLACE_EXISTING)
    }

    private fun isObject(text: String) = runCatching { browserObject(text) }.isSuccess
}

/** The JSON object `text` is; an IllegalArgumentException when it is none that a browser can read. */
fun browserObject(text: String): JsonObject {
    val value = json.parseToJsonElement(text)
    require(value is JsonObject) { "it is not a JSON object" }
    strict(value)
    return value
}

private val WORD = Regex("""null|true|false|-?(0|[1-9]\d*)(\.\d+)?([eE][+-]?\d+)?""")

/** Our parser lets a bare word through as a value (`{"v":rig}`), and a browser does not. */
private fun strict(value: JsonElement) {
    when (value) {
        is JsonObject -> value.values.forEach(::strict)
        is JsonArray -> value.forEach(::strict)
        is JsonPrimitive -> require(value.isString || WORD.matches(value.content)) { "${value.content} is no JSON value" }
    }
}
