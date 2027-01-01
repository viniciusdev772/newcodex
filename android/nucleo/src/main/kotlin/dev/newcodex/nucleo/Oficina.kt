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
    private class Chamada(val fim: CompletableDeferred<JsonObject>, val escopo: CoroutineScope, val atende: suspend (JsonObject) -> JsonObject, val anda: (String) -> Unit, val mostra: (String, String) -> Unit)
    private val ids = AtomicInteger(); private val chamadas = ConcurrentHashMap<String, Chamada>()
    private var programa: Falante? = null
    /** Os terminais abertos de cada conversa: o que está escrito neles diz o que um Enter faria. */
    val terminais = ConcurrentHashMap<String, JsonObject>()
    internal val ligada get() = programa != null
    val temTerminal get() = programa != null && terminais.values.any { it.isNotEmpty() }

    @Synchronized private fun liga(): Falante {
        programa?.let { return it }
        val (aqui, la) = ambiente().oficina() ?: throw IOException("this needs the Linux environment, which the user can turn on in the app's menu")
        val pacote = Json.parseToJsonElement(Oficina::class.java.getResourceAsStream("/oficina.json")!!.readBytes().decodeToString()).jsonObject
        val versao = pacote.texto("versao")!!; val casa = aqui.resolve(versao)
        if (!casa.resolve(".pronta").isFile) {
            aqui.listFiles()?.forEach { it.apagaTudo() } // a da versão anterior do app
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
        val mostra = m.obj("mostra")
        if (mostra != null) c.mostra(mostra.texto("tom").orEmpty(), mostra.texto("texto").orEmpty()) else if ("andamento" in m) c.anda(m.texto("andamento").orEmpty()) else c.fim.complete(m)
    }

    /**
     * O que um comando da CLI precisa saber. `mudados`: cada arquivo do último pedido, a partir da raiz do projeto, e como era antes; null: não existia. `passaram`: os
     * comandos do agente que saíram com código 0. `conversas`, só para o /why: as outras deste projeto, com o nome, a hora e o arquivo inteiro.
     */
    class Comando(val nome: String, val arg: String, val mudados: Map<String, ByteArray?>, val ultimo: String = "", val passaram: List<String> = emptyList(), val lingua: String = "pt", val semPerguntas: Boolean = false,
        val conversa: String = "app", val doPedido: Sessao.DoPedido? = null, val ficha: String = "", val conversas: List<Triple<String, Long, String>> = emptyList())
    /** Uma pergunta do comando: as opções com o detalhe, se dá para marcar várias, e se também vale uma resposta escrita. */
    class Escolha(val titulo: String, val itens: List<Pair<String, String>>, val varios: Boolean, val livre: Boolean)
    /** Os índices escolhidos, ou o que a pessoa escreveu. Sem nenhum dos dois, ela desistiu. */
    class Escolhido(val quais: List<Int> = emptyList(), val texto: String? = null)
    /** A tela de quem pediu o comando. Chamada de qualquer thread. */
    interface Mostra {
        fun mostra(tom: String, texto: String)
        fun anda(texto: String) {}
        suspend fun escolhe(e: Escolha): Escolhido = Escolhido()
        /** A leitura de um modelo fora da conversa: o texto e quantos tokens custou. */
        suspend fun le(instrucoes: String, conteudo: String): Pair<String, Int> = throw IOException("no model to read this")
    }
    /** `pedido`: o que mandar ao agente. `abre`: a conversa a abrir. O que fica ligado para o fim dos pedidos: `auto` neste projeto (/check auto), `leituras` em todos. */
    class Fim(val pedido: String?, val abre: String?, val auto: Boolean, val leituras: Boolean)

    /** Um comando da CLI, com o mesmo código dela (comandos.mjs). */
    suspend fun comando(c: Comando, tela: Mostra): Fim {
        val corpo = buildJsonObject { putJsonObject("comando") {
            put("nome", c.nome); put("arg", c.arg); put("ultimo", c.ultimo); put("lingua", c.lingua); put("semPerguntas", c.semPerguntas); put("conversa", c.conversa); put("ficha", c.ficha)
            putJsonArray("passaram") { for (x in c.passaram) add(x) }
            putJsonObject("mudados") { for ((p, b) in c.mudados) put(p, b?.let { java.util.Base64.getEncoder().encodeToString(it) }) }
            c.doPedido?.let { d -> put("itens", JsonArray(d.itens.map { it.json })); put("inteira", d.inteira); if (c.nome == "why") put("antesDele", JsonArray(d.antes.map { it.json })) }
            putJsonArray("conversas") { for ((id, quando, texto) in c.conversas) addJsonObject { put("id", id); put("quando", quando); put("texto", texto) } }
        } }
        val r = manda(corpo, { m ->
            val e = m.obj("escolhe"); val l = m.obj("modelo")
            if (l != null) tela.le(l.texto("instrucoes").orEmpty(), l.texto("conteudo").orEmpty()).let { (texto, tokens) -> buildJsonObject { put("texto", texto); put("tokens", tokens) } }
            else if (e == null) throw IllegalArgumentException("unknown question")
            else tela.escolhe(Escolha(e.texto("titulo").orEmpty(), (e["itens"] as JsonArray).map { it.jsonObject }.map { it.texto("rotulo").orEmpty() to it.texto("detalhe").orEmpty() }, e.sim("varios"), e.sim("livre")))
                .let { x -> buildJsonObject { putJsonArray("escolhidos") { for (i in x.quais) add(i) }; x.texto?.let { put("texto", it) } } }
        }, tela::anda, tela::mostra)
        val f = r.obj("fim") ?: JsonObject(emptyMap())
        return Fim(f.texto("pedido"), f.texto("abre"), f.sim("auto"), f.sim("leituras"))
    }

    /** `atende` responde ao que a ferramenta pede no meio: outra ferramenta, ou uma senha. Lança com o que o modelo deve ler. */
    suspend fun faz(sessao: String, nome: String, args: JsonObject, prepara: Boolean = false, atende: suspend (JsonObject) -> JsonObject = { JsonObject(emptyMap()) }, anda: (String) -> Unit = {}): JsonObject =
        manda(buildJsonObject { put("nome", nome); put("args", args); put("sessao", sessao); if (prepara) put("prepara", true) }, atende, anda) { _, _ -> }.also { r -> r.obj("terminais")?.let { terminais[sessao] = it } }

    /** Uma conferência de olha.mjs: devolve o que ela viu. */
    internal suspend fun olha(campos: JsonObject, anda: (String) -> Unit): JsonObject = manda(buildJsonObject { put("olha", campos) }, { JsonObject(emptyMap()) }, anda) { _, _ -> }.obj("visto") ?: JsonObject(emptyMap())

    private suspend fun manda(corpo: JsonObject, atende: suspend (JsonObject) -> JsonObject, anda: (String) -> Unit, mostra: (String, String) -> Unit): JsonObject = coroutineScope {
        val id = "k${ids.incrementAndGet()}"; val fim = CompletableDeferred<JsonObject>()
        chamadas[id] = Chamada(fim, this, atende, anda, mostra)
        try {
            withContext(Dispatchers.IO) { liga().escreve(JsonObject(corpo + ("id" to JsonPrimitive(id)))) }
            val r = fim.await()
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
