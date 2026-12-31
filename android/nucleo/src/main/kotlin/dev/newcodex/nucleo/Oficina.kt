package dev.newcodex.nucleo

import java.io.File
import java.io.IOException
import java.util.concurrent.ConcurrentHashMap
import java.util.concurrent.atomic.AtomicInteger
import kotlinx.coroutines.*
import kotlinx.serialization.json.*

/**
 * As ferramentas que rodam com o código do computador, no Node do Linux (oficina.mjs): run_program, terminal, code, rename_symbol, debug,
 * debug_control e generate_image. Um processo por projeto, aberto no primeiro uso. Quem pergunta à pessoa e tira foto é a Sessao.
 */
class Oficina(private val ambiente: () -> Ambiente, private val pasta: File) {
    companion object {
        val FERRAMENTAS = setOf("run_program", "terminal", "code", "rename_symbol", "debug", "debug_control", "generate_image")
        /** O Codex vem com o agente dele: é quem gera imagens. */
        private const val CAMINHO = "/usr/local/lib/node_modules/@agentclientprotocol/codex-acp/node_modules/.bin"
    }
    private class Chamada(val fim: CompletableDeferred<JsonObject>, val escopo: CoroutineScope, val atende: suspend (JsonObject) -> JsonObject, val anda: (String) -> Unit)
    private val ids = AtomicInteger(); private val chamadas = ConcurrentHashMap<String, Chamada>()
    private var programa: Falante? = null
    /** Os terminais abertos de cada conversa: o que está escrito neles diz o que um Enter faria. */
    val terminais = ConcurrentHashMap<String, JsonObject>()
    val temTerminal get() = programa != null && terminais.values.any { it.isNotEmpty() }

    @Synchronized private fun liga(): Falante {
        programa?.let { return it }
        val (aqui, la) = ambiente().oficina() ?: throw IOException("this needs the Linux environment, which the user can turn on in the app's menu")
        val pacote = Json.parseToJsonElement(Oficina::class.java.getResourceAsStream("/oficina.json")!!.readBytes().decodeToString()).jsonObject
        val versao = pacote.texto("versao")!!; val casa = aqui.resolve(versao)
        if (!casa.resolve(".pronta").isFile) {
            aqui.listFiles()?.forEach { it.deleteRecursively() } // a da versão anterior do app
            for ((nome, t) in pacote.obj("arquivos")!!) casa.resolve(nome).apply { parentFile.mkdirs(); writeText(t.jsonPrimitive.content) }
            casa.resolve(".pronta").writeText("")
        }
        lateinit var este: Falante; var nasceu = false
        val instala = "command -v node >/dev/null || { command -v apk >/dev/null && apk add --no-cache nodejs >&2; }; "
        este = Falante(ambiente(), "${instala}export PATH=\"\$PATH:$CAMINHO\"; exec node --no-warnings $la/$versao/android/oficina.mjs", pasta, ::chegou) { motivo ->
            synchronized(this) { if (nasceu && programa !== este) return@Falante; programa = null; terminais.clear() }
            chamadas.values.forEach { it.fim.completeExceptionally(IOException("the tool process closed ($motivo)")) }
        }
        programa = este; nasceu = true
        return este
    }

    private fun chegou(l: String) {
        val m = runCatching { Json.parseToJsonElement(l) as? JsonObject }.getOrNull() ?: return
        val pede = m.inteiro("pede")
        if (pede != null) {
            val c = chamadas[m.texto("de")]; val p = programa
            if (c == null) { runCatching { p?.escreve(buildJsonObject { put("responde", pede); put("erro", true); put("texto", "the call is over") }) }; return }
            c.escopo.launch {
                val r = try { c.atende(m) } catch (e: CancellationException) { throw e } catch (e: Exception) { buildJsonObject { put("erro", true); put("texto", e.message ?: e.toString()) } }
                withContext(Dispatchers.IO) { runCatching { programa?.escreve(JsonObject(r + ("responde" to JsonPrimitive(pede)))) } }
            }
            return
        }
        val c = chamadas[m.texto("id") ?: return] ?: return
        if ("andamento" in m) c.anda(m.texto("andamento").orEmpty()) else c.fim.complete(m)
    }

    /** `atende` responde ao que a ferramenta pede no meio: outra ferramenta, ou uma senha. Lança com o que o modelo deve ler. */
    suspend fun faz(sessao: String, nome: String, args: JsonObject, prepara: Boolean = false, atende: suspend (JsonObject) -> JsonObject = { JsonObject(emptyMap()) }, anda: (String) -> Unit = {}): JsonObject = coroutineScope {
        val id = "k${ids.incrementAndGet()}"; val fim = CompletableDeferred<JsonObject>()
        chamadas[id] = Chamada(fim, this, atende, anda)
        try {
            withContext(Dispatchers.IO) { liga().escreve(buildJsonObject { put("id", id); put("nome", nome); put("args", args); put("sessao", sessao); if (prepara) put("prepara", true) }) }
            val r = fim.await()
            r.obj("terminais")?.let { terminais[sessao] = it }
            if (!r.sim("ok")) throw IllegalArgumentException(textoDe(r["saida"]).ifEmpty { "unknown error" })
            r
        } catch (e: CancellationException) {
            withContext(NonCancellable + Dispatchers.IO) { runCatching { programa?.escreve(buildJsonObject { put("para", id) }) }; withTimeoutOrNull(3000) { fim.join() } }
            throw e
        } finally { chamadas -= id; coroutineContext.cancelChildren() }
    }

    fun fechaSessao(nome: String) { terminais -= nome; runCatching { programa?.escreve(buildJsonObject { put("fechaSessao", nome) }) } }
    /** Solta a memória, se nada está aberto nela. */
    fun dorme() { if (chamadas.isEmpty() && !temTerminal) fecha() }
    fun fecha() { val p = synchronized(this) { programa.also { programa = null; terminais.clear() } }; p?.fecha() }
}
