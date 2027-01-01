package dev.newcodex.nucleo

import java.io.BufferedInputStream
import java.io.Closeable
import java.io.File
import java.io.IOException
import java.io.InputStream
import java.net.InetAddress
import java.net.ServerSocket
import java.net.Socket
import java.security.SecureRandom
import java.util.Base64
import java.util.concurrent.TimeUnit
import kotlinx.coroutines.*
import kotlinx.serialization.json.*

/**
 * A volta da conversa com um agente de fora: um servidor MCP só deste aparelho, por onde ele pede permissão. É o src/acp/ponte.mjs.
 * O endereço é secreto e vai por arquivo: outro app do celular alcança a porta, mas não sabe o caminho.
 */
internal class Ponte(private val ferramentas: JsonArray, private val evento: (JsonObject) -> JsonObject = { JsonObject(emptyMap()) }, private val chama: suspend (String, JsonObject) -> JsonElement) : Closeable {
    private companion object { const val PULSO = 10_000L; const val TETO = 40_000_000 }
    private val servidor = ServerSocket(0, 50, InetAddress.getByName("127.0.0.1"))
    private val caminho = "/mcp/" + Base64.getUrlEncoder().withoutPadding().encodeToString(ByteArray(24).also { SecureRandom().nextBytes(it) })
    private val escopo = CoroutineScope(SupervisorJob() + Dispatchers.IO)
    val url = "http://127.0.0.1:${servidor.localPort}$caminho"

    init {
        Thread { while (!servidor.isClosed) { val s = try { servidor.accept() } catch (_: IOException) { break }; escopo.launch { s.use { runCatching { atende(it) } } } } }.apply { isDaemon = true }.start()
    }
    override fun close() { servidor.close(); escopo.cancel() }

    private fun linha(e: InputStream): String { val b = StringBuilder(); while (true) { val c = e.read(); if (c < 0 || c == '\n'.code) break; if (b.length > 16_000) throw IOException("header too long"); b.append(c.toChar()) }; return b.toString().trimEnd('\r') }

    private suspend fun atende(s: Socket) {
        s.soTimeout = 30_000
        val e = BufferedInputStream(s.getInputStream()); val o = s.getOutputStream()
        fun diz(codigo: Int, corpo: String = "") { val b = corpo.encodeToByteArray(); o.write("HTTP/1.1 $codigo OK\r\nContent-Type: application/json\r\nContent-Length: ${b.size}\r\nConnection: close\r\n\r\n".encodeToByteArray() + b); o.flush() }
        val (metodo, onde) = linha(e).split(' ').let { it[0] to it.getOrElse(1) { "" } }
        val cabeca = HashMap<String, String>()
        while (true) { val l = linha(e); if (l.isEmpty()) break; cabeca[l.substringBefore(':').lowercase()] = l.substringAfter(':').trim() }
        // Uma página aberta no navegador manda Origin; um nome que resolve para cá traz outro Host.
        if (onde != caminho || "origin" in cabeca || cabeca["host"] != "127.0.0.1:${servidor.localPort}") return diz(404)
        if (metodo != "POST") return diz(405)
        val n = cabeca["content-length"]?.toIntOrNull()?.takeIf { it in 0..TETO } ?: return diz(411)
        val corpo = ByteArray(n); var i = 0
        while (i < n) { val k = e.read(corpo, i, n - i); if (k < 0) return; i += k }
        val m = try { Json.parseToJsonElement(corpo.decodeToString()).jsonObject } catch (_: IllegalArgumentException) { return diz(400) }
        if ("hook_event_name" in m) return diz(200, evento(m).toString()) // um hook do Claude Code, e não o MCP
        val id = m["id"] ?: return diz(202)
        o.write("HTTP/1.1 200 OK\r\nContent-Type: text/event-stream\r\nCache-Control: no-store\r\nConnection: close\r\n\r\n: ok\n\n".encodeToByteArray()); o.flush()
        val r = coroutineScope {
            val pronto = async { responde(m) }
            // A pessoa pode demorar para aprovar: sinais de vida mantêm a conexão.
            while (withTimeoutOrNull(PULSO) { pronto.join() } == null) { o.write(": ok\n\n".encodeToByteArray()); o.flush() }
            pronto.await()
        }
        o.write("event: message\ndata: ${JsonObject(mapOf("jsonrpc" to JsonPrimitive("2.0"), "id" to id) + r)}\n\n".encodeToByteArray()); o.flush()
    }

    private suspend fun responde(m: JsonObject): JsonObject {
        val p = m.obj("params")
        /** O resultado de uma ferramenta nossa, no formato do MCP: texto e imagens. */
        fun conteudo(r: JsonElement, erro: Boolean) = buildJsonObject {
            putJsonArray("content") { for (x in r as? JsonArray ?: JsonArray(listOf(r))) { val u = (x as? JsonObject)?.texto("image_url"); addJsonObject {
                if (u != null) { put("type", "image"); put("mimeType", u.substringAfter("data:").substringBefore(';')); put("data", u.substringAfter("base64,")) } else { put("type", "text"); put("text", (x as? JsonObject)?.texto("text") ?: textoDe(x)) }
            } } }
            if (erro) put("isError", true)
        }
        val r = when (m.texto("method")) {
            "initialize" -> buildJsonObject { put("protocolVersion", p?.texto("protocolVersion") ?: "2025-06-18"); putJsonObject("capabilities") { putJsonObject("tools") {} }; putJsonObject("serverInfo") { put("name", "newcodex"); put("version", Dados.versao) } }
            "ping" -> JsonObject(emptyMap())
            "tools/list" -> buildJsonObject { put("tools", ferramentas) }
            "tools/call" -> try { conteudo(chama(p?.texto("name").orEmpty(), p?.obj("arguments") ?: JsonObject(emptyMap())), false) } catch (e: CancellationException) { throw e } catch (e: Exception) { conteudo(JsonPrimitive("Error: ${e.message}"), true) }
            else -> return buildJsonObject { putJsonObject("error") { put("code", -32601); put("message", "Method not found") } }
        }
        return buildJsonObject { put("result", r) }
    }
}

/** Um programa que conversa por linhas: a entrada fica aberta, e cada linha da saída é uma mensagem. O que ele escreve em stderr só serve para explicar por que fechou. */
internal class Falante(ambiente: Ambiente, comando: String, pasta: File, private val linha: (String) -> Unit, /** O que ele escreve como erro, aos pedaços. */ private val resmunga: (String) -> Unit, private val saiu: (String) -> Unit) {
    constructor(ambiente: Ambiente, comando: String, pasta: File, linha: (String) -> Unit, saiu: (String) -> Unit) : this(ambiente, comando, pasta, linha, {}, saiu)
    private val erros = StringBuilder()
    @Volatile private var grupo: String? = null
    private val fim = java.util.concurrent.CompletableFuture<String>()
    private val p: Process = abrePrograma(ProcessBuilder(Comando.emGrupo(ambiente.programa(comando, pasta))).directory(pasta).apply { environment().putAll(ambiente.variaveis()) })
    init {
        val lerErros = Thread { runCatching { val r = p.errorStream.bufferedReader(); val b = CharArray(4096); while (true) { val n = r.read(b); if (n < 0) break; synchronized(erros) { erros.append(b, 0, n); if (erros.length > 8000) erros.delete(0, 4000) }; resmunga(String(b, 0, n)) } } }.apply { isDaemon = true; start() }
        Thread {
            runCatching { val r = p.inputStream.bufferedReader(); if (Comando.agrupa) grupo = r.readLine(); while (true) { val l = r.readLine() ?: break; if (l.isNotBlank()) linha(l) } }
            p.waitFor(); lerErros.join(500)
            val motivo = "exit code ${p.exitValue()}" + limpa(synchronized(erros) { erros.toString() }).trim().lines().takeLast(3).joinToString(" ").take(600).let { if (it.isEmpty()) "" else ": $it" }
            fim.complete(motivo); saiu(motivo)
        }.apply { isDaemon = true }.start()
    }
    fun escreve(m: JsonObject) = try { synchronized(p) { p.outputStream.write((m.toString() + "\n").encodeToByteArray()); p.outputStream.flush() } } catch (e: IOException) {
        // Ele acabou de morrer: "Broken pipe" não diz nada a ninguém; o motivo chega num instante.
        throw runCatching { fim.get(2, TimeUnit.SECONDS) }.getOrNull()?.let { FalhaDita("it closed ($it)", "programa_fechou", it, causa = e) } ?: IOException(e.message, e)
    }
    fun fecha() { runCatching { p.outputStream.close() }; if (!p.waitFor(300, TimeUnit.MILLISECONDS)) { Comando.mata(grupo); p.destroyForcibly() } }
}
