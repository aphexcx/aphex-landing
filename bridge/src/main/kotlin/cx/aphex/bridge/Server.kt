package cx.aphex.bridge

import io.ktor.http.ContentType
import io.ktor.http.HttpHeaders
import io.ktor.http.HttpMethod
import io.ktor.http.HttpStatusCode
import io.ktor.server.application.ApplicationCall
import io.ktor.server.application.ApplicationCallPipeline
import io.ktor.server.application.call
import io.ktor.server.application.install
import io.ktor.server.engine.connector
import io.ktor.server.engine.embeddedServer
import io.ktor.server.http.content.staticFiles
import io.ktor.server.netty.Netty
import io.ktor.server.plugins.autohead.AutoHeadResponse
import io.ktor.server.plugins.partialcontent.PartialContent
import io.ktor.server.request.header
import io.ktor.server.request.httpMethod
import io.ktor.server.request.path
import io.ktor.server.request.receiveText
import io.ktor.server.response.header
import io.ktor.server.response.respond
import io.ktor.server.response.respondText
import io.ktor.server.routing.get
import io.ktor.server.routing.put
import io.ktor.server.routing.routing
import io.ktor.server.websocket.WebSockets
import io.ktor.server.websocket.webSocket
import io.ktor.websocket.Frame.Binary
import io.ktor.websocket.Frame.Text
import io.ktor.websocket.readBytes
import io.ktor.websocket.readText
import java.nio.file.Path
import kotlin.io.path.exists
import kotlin.io.path.readText
import kotlinx.coroutines.channels.consumeEach
import kotlinx.coroutines.launch
import kotlinx.coroutines.runBlocking
import kotlinx.serialization.json.JsonObject
import kotlinx.serialization.json.JsonPrimitive

const val PORT = 17352

private const val THIS_MAC = "(127\\.0\\.0\\.1|localhost)(:\\d{1,5})?"
private val OWN_HOST = Regex(THIS_MAC)
private val OWN_ORIGIN = Regex("http://$THIS_MAC")

/** The one site whose page is let in beside the bridge's own, and what that page asks for (src/bridge.ts): the decks, the lights and the local files. */
private const val SITE = "https://aphex.cx"
private val FOR_SITE = setOf(
    "/deck", "/lights", "/local/pairing.json", "/local/corrections.json", "/local/rig.json", "/local/ceiling.json", "/local/dmx.json",
)

/**
 * The page, the sockets and the local files, for this Mac only. Without `lights` nothing of the lights is here. `build`: what this
 * program was built from, for the page to compare with its own; null when nobody knows.
 */
class Server(
    private val hub: Hub,
    private val page: Path? = null,
    private val media: Path? = null,
    private val local: Path = localData,
    port: Int = PORT,
    private val lights: Lights? = null,
    private val ceiling: CeilingFile = CeilingFile(local.resolve("ceiling.json")) {},
    private val build: String? = null,
    private val onConnect: () -> Unit = {},
) {
    private val rig = RigFile(local.resolve("rig.json"))

    private val engine = embeddedServer(Netty, configure = {
        connector { host = "127.0.0.1"; this.port = port }
        shutdownGracePeriod = 0
        shutdownTimeout = 1000
    }) {
        install(WebSockets)
        install(PartialContent) // <audio> asks for ranges when it seeks
        install(AutoHeadResponse)

        // Any site open in a browser can reach a port on this Mac. Only a page that was itself loaded from this Mac may read
        // this one, and the show's page at SITE its own few addresses, and only under this Mac's own name. The names are
        // matched as they are written: a URL parser finds "localhost" in things that are not it, such as the `null` a
        // sandboxed frame of any site sends.
        intercept(ApplicationCallPipeline.Plugins) {
            val origin = call.request.header(HttpHeaders.Origin)
            val host = call.request.header(HttpHeaders.Host)
            val site = origin == SITE && call.request.path() in FOR_SITE
            if (host == null || !OWN_HOST.matches(host) || (origin != null && !OWN_ORIGIN.matches(origin) && !site)) {
                call.respondText("only for pages of this Mac", status = HttpStatusCode.Forbidden)
                finish()
                return@intercept
            }
            if (site) { // to the browser that page is another site's: it reads only what is said to be for it, and asks before it writes
                call.response.header(HttpHeaders.AccessControlAllowOrigin, SITE)
                call.response.header(HttpHeaders.Vary, HttpHeaders.Origin)
                if (call.request.httpMethod == HttpMethod.Options) {
                    call.response.header(HttpHeaders.AccessControlAllowMethods, "GET, PUT")
                    call.response.header(HttpHeaders.AccessControlAllowHeaders, "content-type")
                    call.respond(HttpStatusCode.NoContent)
                    finish()
                    return@intercept
                }
            }
            // A page rebuilt an hour before the show must not come out of the browser's cache.
            call.response.header(HttpHeaders.CacheControl, "no-cache")
        }

        routing {
            webSocket("/deck") {
                onConnect()
                val frames = hub.connect()
                try {
                    // The page says nothing; reading is how we learn that it left.
                    launch { incoming.consumeEach { }; frames.cancel() }
                    if (build != null) send(Text(json.encodeToString(mapOf("t" to "build", "build" to build))))
                    for (text in frames) send(Text(text))
                } finally {
                    hub.disconnect(frames)
                }
            }
            get("/local/pairing.json") { call.respondLocal("pairing.json", "{}") }
            get("/local/corrections.json") { call.respondLocal("corrections.json", "[]") }
            if (lights != null) {
                webSocket("/lights") {
                    val from = lights.Page()
                    hub.send(LightsSocket(true))
                    try {
                        for (message in incoming) when (message) {
                            is Binary -> from.frame(message.readBytes())
                            is Text -> from.text(message.readText())
                            else -> Unit
                        }
                    } finally {
                        hub.send(LightsSocket(false))
                    }
                }
                get("/local/dmx.json") { call.respondText(channels(lights.now()), ContentType.Application.Json) }
                get("/local/ceiling.json") { call.respondOrNothing(ceiling.now()?.text) }
                get("/local/rig.json") { call.respondOrNothing(rig.read()) }
                put("/local/rig.json") {
                    if (rig.write(call.receiveText())) call.respondText("ok")
                    else call.respondText("this is not a JSON object", status = HttpStatusCode.BadRequest)
                }
            }
            if (media != null) staticFiles("/media", media.toFile(), index = null)
            if (page != null) staticFiles("/", page.toFile()) {
                exclude { file -> file.relativeTo(page.toFile()).path.split('/').any { it.startsWith(".") } }
            }
        }
    }

    /** `{"1":255,"12":128}`: the channels that are not 0. */
    private fun channels(dmx: ByteArray?): String {
        val values = (dmx ?: ByteArray(0)).withIndex().associate { (i, value) -> "${i + 1}" to value.toUByte().toInt() }
        return JsonObject(values.filterValues { it != 0 }.mapValues { JsonPrimitive(it.value) }).toString()
    }

    private suspend fun ApplicationCall.respondLocal(name: String, whenMissing: String) {
        val file = local.resolve(name)
        respondText(if (file.exists()) file.readText() else whenMissing, ContentType.Application.Json)
    }

    private suspend fun ApplicationCall.respondOrNothing(text: String?) =
        if (text == null) respond(HttpStatusCode.NoContent) else respondText(text, ContentType.Application.Json)

    /** The port it listens on, once it does. */
    fun start(): Int {
        engine.start(wait = false)
        return runBlocking { engine.engine.resolvedConnectors().first().port }
    }

    fun stop() = engine.stop(0, 1000)
}
