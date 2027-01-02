package dev.newcodex.nucleo

import java.io.IOException
import java.util.concurrent.TimeUnit
import kotlinx.coroutines.*
import kotlinx.coroutines.channels.Channel
import kotlinx.serialization.json.*
import okhttp3.*
import okhttp3.HttpUrl.Companion.toHttpUrl
import okhttp3.MediaType.Companion.toMediaType
import okhttp3.RequestBody.Companion.toRequestBody
import okio.BufferedSink

/** `tipo` é o que a tela traduz para a pessoa; `message` é o detalhe técnico. `volta` e `espera`: quando tentar de novo, se o servidor disse. */
open class ErroApi(val tipo: Tipo, mensagem: String, val codigo: String? = null, val temporario: Boolean = false, val volta: Long? = null, val espera: Long = 0) : IOException(mensagem) {
    enum class Tipo { DESCONECTADO, LIMITE, SEM_CREDITO, NAO_PERMITIDO, CONTEXTO, BLOQUEADO, OUTRO }
}

/** Um modelo que a pessoa pode escolher. */
data class Modelo(val slug: String, val contexto: Int, val esforcos: List<String> = emptyList(), val padrao: String? = null, val imagens: Boolean = true, val verbosidade: String? = null, /** Tem o modo rápido (/fast). */ val rapido: Boolean = false) {
    /** Os do OpenRouter são "autor/modelo"; os do ChatGPT nunca têm barra. */
    val doOpenRouter get() = '/' in slug && !slug.startsWith("@")
    /** Claude pela assinatura da pessoa, com o Claude Code do Linux por motor. */
    val doClaude get() = slug.endsWith("@plan")
    /** De uma conta do OpenCode, com ele por motor (DoOpenCode.kt): "@opencode/provedor/modelo". */
    val doOpenCode get() = slug == "@opencode" || slug.startsWith("@opencode/")
    /** Claude pela API da Anthropic, com a chave da pessoa (Anthropic.kt). */
    val daAnthropic get() = slug.startsWith("claude-") && !doClaude
    val doChatGpt get() = !doOpenRouter && !doClaude && !daAnthropic && !doOpenCode && agente == null
    /** Um agente de fora, e não um modelo de um provedor nosso (Convidado.kt). */
    val agente get() = if (doOpenCode) null else Agente.de(slug)
    companion object {
        fun emTexto(l: Map<String, List<Modelo>>) = buildJsonObject { l.forEach { (k, v) -> putJsonArray(k) { for (m in v) addJsonObject { put("slug", m.slug); put("contexto", m.contexto); putJsonArray("esforcos") { m.esforcos.forEach { add(it) } }; put("padrao", m.padrao); put("imagens", m.imagens) } } } }.toString()
        fun listasDe(o: JsonElement): Map<String, List<Modelo>> = o.jsonObject.mapValues { (_, v) -> v.jsonArray.map { it.jsonObject }.map { Modelo(it.texto("slug")!!, it.inteiro("contexto") ?: 128_000, it["esforcos"]!!.jsonArray.map(::textoDe), it.texto("padrao"), it.sim("imagens")) } }
    }
}

/** O que muda entre uma chamada e outra. `extra`: itens só desta. `umaVez`: uma pergunta à parte, que não continua. */
class Chamada(val modelo: Modelo, val esforco: String?, val cache: String, val historico: Historico, val extra: List<Item> = emptyList(), val web: Boolean = true, val semFerramentas: Boolean = false, val ferramentas: Caixa = Caixa(), val umaVez: Boolean = false,
    /** Mais veloz, com mais gasto de cota. */ val rapido: Boolean = false)

/** Fala com um provedor e entrega os eventos da Responses API, na ordem. */
interface Provedor {
    suspend fun pede(c: Chamada, evento: suspend (JsonObject) -> Unit)
    suspend fun modelos(): List<Modelo>
    /** O histórico foi trocado ou algo falhou: a próxima chamada manda tudo de novo. */
    fun esquece() {}
    fun fecha() {}
    /** Solta o que ocupa memória; a próxima chamada continua de onde parou. */
    fun dorme() {}
    /** Quanto cabe na conversa: o provedor pode informar menos que a lista. */
    fun janela(modelo: Modelo) = modelo.contexto
}

internal val JSON = "application/json".toMediaType()
/** Um cliente para o app inteiro: a conexão com o servidor fica aberta entre os passos, sem novo aperto de mão. Silêncio de 5 minutos é conexão morta. */
val clienteHttp: OkHttpClient by lazy {
    OkHttpClient.Builder().connectTimeout(20, TimeUnit.SECONDS).readTimeout(5, TimeUnit.MINUTES).pingInterval(30, TimeUnit.SECONDS)
        .followRedirects(false) // um redirecionamento levaria a chave junto
        .build()
}
/** Montar o cliente lê os certificados do aparelho: feito antes, o primeiro pedido sai na hora. */
fun aqueceRede() { clienteHttp.dispatcher }
internal val AGENTE = "newcodex-android/${Dados.versao}"

/** O corpo sai em pedaços, direto para a rede: uma conversa de megabytes não vira um texto único na memória. */
private class Corpo(private val pedacos: List<String>) : RequestBody() {
    override fun contentType() = JSON
    override fun writeTo(sink: BufferedSink) = pedacos.forEach { sink.writeUtf8(it) }
}

/** Cancelar a corrotina derruba a chamada na hora, mesmo no meio de uma leitura. */
internal suspend fun <T> OkHttpClient.usa(pedido: Request, faz: suspend (Response) -> T): T = withContext(Dispatchers.IO) {
    val chamada = newCall(pedido)
    fechandoAoCancelar(chamada::cancel) { chamada.execute().use { faz(it) } }
}
/** Uma leitura bloqueada não percebe o cancelamento: `fecha` a derruba por fora. Também é chamada no fim normal, quando já não faz nada. */
internal suspend fun <T> fechandoAoCancelar(fecha: () -> Unit, faz: suspend () -> T): T = coroutineScope {
    val vigia = launch(Dispatchers.IO, CoroutineStart.UNDISPATCHED) { try { awaitCancellation() } finally { fecha() } }
    try { faz() } catch (e: IOException) { ensureActive(); throw e } finally { vigia.cancel() }
}
internal fun Response.json(): JsonObject = try { Json.parseToJsonElement(body.string()) as? JsonObject } catch (_: Exception) { null } ?: JsonObject(emptyMap())

internal suspend fun leEventos(r: Response, evento: suspend (JsonObject) -> Unit) {
    val fonte = r.body.source()
    val dados = StringBuilder()
    while (true) {
        val l = fonte.readUtf8Line()
        if (l != null && l.startsWith("data:")) { if (dados.isNotEmpty()) dados.append('\n'); dados.append(l, if (l.startsWith("data: ")) 6 else 5, l.length) }
        else if (l.isNullOrEmpty()) {
            if (dados.isNotEmpty() && !dados.contentEquals("[DONE]")) evento(Json.parseToJsonElement(dados.toString()).jsonObject)
            dados.clear()
            if (l == null) return
        }
    }
}
fun JsonObject.obj(k: String) = this[k] as? JsonObject
private fun aspas(t: String) = JsonPrimitive(t).toString()
private val FINAIS = setOf("response.completed", "response.failed", "response.incomplete")

/** Os campos antes de `input`, iguais para os dois provedores. */
private fun comeco(c: Chamada, ferramentas: String) = buildString {
    append("{\"model\":").append(aspas(c.modelo.slug))
    if (ferramentas != "[]") append(",\"tools\":").append(ferramentas).append(",\"parallel_tool_calls\":true")
    if (c.semFerramentas) append(",\"tool_choice\":\"none\"")
    if (c.rapido && c.modelo.rapido) append(",\"service_tier\":\"priority\"")
    append(",\"store\":false")
    if (c.modelo.esforcos.isNotEmpty() || !c.modelo.doOpenRouter) append(",\"reasoning\":{\"effort\":").append(aspas(c.esforco ?: c.modelo.padrao ?: "medium")).append(",\"summary\":\"auto\"}")
    c.modelo.verbosidade?.let { append(",\"text\":{\"verbosity\":").append(aspas(it)).append('}') }
}

// ---------- ChatGPT, pela assinatura ----------

/**
 * WebSocket quando dá, HTTP quando não. Medido nesta rota: por WebSocket ~97% do histórico sai do cache, porque ele fica preso à conexão; e
 * só o que é novo é enviado. `token(recusado)` devolve um acesso válido, renovando o que o servidor recusou.
 */
class ChatGpt(private val http: OkHttpClient = clienteHttp, private val api: String = "https://api.openai.com/v1", private val medidor: Medidor? = null, private val token: suspend (recusado: String?) -> String) : Provedor {
    private class Fio(val ws: WebSocket, val fila: Channel<JsonObject>, val desde: Long, val vivo: java.util.concurrent.atomic.AtomicBoolean)
    private class Sabe(val id: String, val modelo: String, val geracao: Int, val ate: Int)
    private var fio: Fio? = null
    private var sabe: Sabe? = null
    private var falhas = 0
    private var tokens = 0
    /** Resposta interrompida que ainda ocupa a conexão: termina sozinha, ignorada. Fechar a conexão jogaria o cache fora. */
    private var sobra: Deferred<Boolean>? = null
    private val fundo = CoroutineScope(SupervisorJob() + Dispatchers.IO)

    override fun esquece() { sabe = null }
    override fun fecha() { fio?.ws?.cancel(); fio = null; sabe = null; sobra = null }

    private suspend fun liga(): Fio {
        sobra?.let { s -> if (withTimeoutOrNull(5000) { s.await() } != true) fecha(); sobra = null }
        fio?.let { if (System.currentTimeMillis() - it.desde < 55 * 60_000 && it.vivo.get()) return it; fecha() } // o servidor fecha aos 60 minutos
        sabe = null
        val acesso = token(null)
        val fila = Channel<JsonObject>(Channel.UNLIMITED)
        val abriu = CompletableDeferred<Unit>()
        val vivo = java.util.concurrent.atomic.AtomicBoolean(true)
        val ws = http.newWebSocket(Request.Builder().url("${api.replaceFirst("http", "ws")}/responses").header("authorization", "Bearer $acesso").header("user-agent", AGENTE).build(), object : WebSocketListener() {
            override fun onOpen(webSocket: WebSocket, response: Response) { abriu.complete(Unit) }
            override fun onMessage(webSocket: WebSocket, text: String) { try { fila.trySend(Json.parseToJsonElement(text).jsonObject) } catch (e: Exception) { fila.close(IOException("invalid event", e)) } }
            override fun onClosing(webSocket: WebSocket, code: Int, reason: String) { vivo.set(false); fila.close(); webSocket.close(1000, null) }
            override fun onFailure(webSocket: WebSocket, t: Throwable, response: Response?) { vivo.set(false); abriu.completeExceptionally(t); fila.close(t) }
        })
        try { withTimeout(10_000) { abriu.await() } } catch (e: Throwable) { ws.cancel(); throw if (e is TimeoutCancellationException) IOException("WebSocket did not open") else e }
        return Fio(ws, fila, System.currentTimeMillis(), vivo).also { fio = it }
    }

    override suspend fun pede(c: Chamada, evento: suspend (JsonObject) -> Unit) = try {
        pedeLa(c) { e ->
            if (medidor != null) e.obj("response")?.obj("usage")?.let { u -> medidor.anota(maxOf(0, (u.inteiro("input_tokens") ?: 0) - (u.obj("input_tokens_details")?.inteiro("cached_tokens") ?: 0)).toLong() + (u.inteiro("output_tokens") ?: 0)) }
            evento(e)
        }
    } catch (e: ErroApi) { if (e.tipo == ErroApi.Tipo.LIMITE) medidor?.acabou(e.volta); throw e }
    private suspend fun pedeLa(c: Chamada, evento: suspend (JsonObject) -> Unit) {
        val ferramentas = listOf(c.ferramentas.chatGpt, if (c.web) "{\"type\":\"web_search\"}" else "").filter { it.isNotEmpty() }.joinToString(",", "[", "]")
        val cabeca = comeco(c, ferramentas) + ",\"prompt_cache_key\":${aspas(c.cache)}"
        if (falhas < 2) {
            val f = try { liga().also { falhas = 0 } } catch (e: IOException) { currentCoroutineContext().ensureActive(); if (e is ErroApi) throw e; falhas++; null } // rede que bloqueia WebSocket: segue por HTTP
            if (f != null) return porWs(f, c, cabeca, evento)
        }
        val corpo = Corpo(listOf("$cabeca,\"stream\":true,\"input\":[") + itens(c, 0) + "]}")
        chama({ it.url("$api/responses").post(corpo) }) { r -> leEventos(r, evento) }
    }

    private fun itens(c: Chamada, de: Int): List<String> = buildList {
        for (i in c.historico.desde(de) + c.extra) { if (i.de != null) continue; if (isNotEmpty()) add(","); add(i.cru) }
    }

    private suspend fun porWs(f: Fio, c: Chamada, cabeca: String, evento: suspend (JsonObject) -> Unit) {
        val s = sabe?.takeIf { it.modelo == c.modelo.slug && it.geracao == c.historico.geracao && it.ate <= c.historico.tamanho }
        val texto = buildString {
            append("{\"type\":\"response.create\",").append(cabeca, 1, cabeca.length)
            if (s != null) append(",\"previous_response_id\":").append(aspas(s.id))
            append(",\"input\":["); itens(c, s?.ate ?: 0).forEach(::append); append("]}")
        }
        sabe = null
        val ate = c.historico.tamanho
        var terminou = false
        try {
            if (!f.ws.send(texto)) throw ErroApiDito(ErroApi.Tipo.OUTRO, "the connection dropped", "conexao_caiu", temporario = true)
            var itens = 0
            while (true) {
                val e = withTimeoutOrNull(300_000) { f.fila.receiveCatching().getOrNull() } ?: throw ErroApiDito(ErroApi.Tipo.OUTRO, "the connection dropped", "conexao_caiu", temporario = true)
                val tipo = e.texto("type").orEmpty()
                if (tipo == "response.output_item.done") itens++
                if (tipo == "error") throw erro(e.obj("error") ?: e, e.inteiro("status"))
                if (tipo in FINAIS) {
                    terminou = true
                    val r = e.obj("response")
                    tokens = r?.obj("usage")?.inteiro("total_tokens") ?: tokens
                    val id = r?.texto("id")
                    if (tipo == "response.completed" && c.extra.isEmpty() && id != null) sabe = Sabe(id, c.modelo.slug, c.historico.geracao, ate + itens)
                }
                evento(e)
                if (terminou) return
            }
        } finally {
            if (!terminou) { if (!currentCoroutineContext().isActive && tokens >= 20_000 && f.vivo.get()) sobra = fundo.async { withTimeoutOrNull(30_000) { esgota(f) } ?: false } else fecha() }
        }
    }
    private suspend fun esgota(f: Fio): Boolean { while (true) { val tipo = (f.fila.receiveCatching().getOrNull() ?: return false).texto("type"); if (tipo == "error" || tipo in FINAIS) return true } }

    private suspend fun <T> chama(monta: (Request.Builder) -> Request.Builder, faz: suspend (Response) -> T): T {
        var recusado: String? = null
        while (true) {
            val acesso = token(recusado)
            val r = http.usa(monta(Request.Builder().header("authorization", "Bearer $acesso").header("user-agent", AGENTE)).build()) { r ->
                if (r.isSuccessful) return@usa Result.success(faz(r))
                if (r.code == 401 && recusado == null) return@usa null // renova uma vez só
                val o = r.json()
                throw erro(o.obj("error") ?: buildJsonObject { put("message", o.texto("detail") ?: "no details") }, r.code)
            }
            if (r != null) return r.getOrThrow()
            recusado = acesso
        }
    }

    override suspend fun modelos(): List<Modelo> = chama({ it.url("$api/models") }) { r ->
        r.json()["models"]?.jsonArray.orEmpty().map { it.jsonObject }.filter { it.texto("visibility") == "list" }.map { m ->
            val slug = m.texto("slug")!!
            Modelo(slug, m.inteiro("max_context_window") ?: m.inteiro("context_window") ?: 250_000,
                (m["supported_reasoning_levels"] as? JsonArray).orEmpty().mapNotNull { it.jsonObject.texto("effort") }.filter { it != "persistent" && it != "ultra" }, // só existem dentro do Codex
                if ("luna" in slug) "high" else "medium", verbosidade = if (m.sim("support_verbosity")) m.texto("default_verbosity") else null, rapido = (m["service_tiers"] as? JsonArray).orEmpty().any { (it as? JsonObject)?.texto("id") == "priority" })
        }
    }

    internal companion object {
        private val PASSAGEIROS = setOf("subscription_sharing_usage_unavailable", "subscription_sharing_user_unavailable", "server_error", "server_is_overloaded", "slow_down", "rate_limit_exceeded", "websocket_connection_limit_reached", "previous_response_not_found")
        fun erro(e: JsonObject, status: Int? = null): ErroApi {
            val codigo = e.texto("code")?.takeIf { e["code"] !is JsonNull }
            val texto = listOfNotNull(status?.let { "HTTP $it" }, codigo, e.texto("message"), e["param"]?.takeIf { it !is JsonNull }?.let { "(${it.jsonPrimitive.content})" }).joinToString(" ")
            val tipo = when (codigo) {
                "subscription_sharing_usage_limit_exceeded" -> ErroApi.Tipo.LIMITE
                "subscription_sharing_user_not_eligible" -> ErroApi.Tipo.NAO_PERMITIDO
                "misalignment_policy_violation" -> ErroApi.Tipo.BLOQUEADO
                "context_length_exceeded" -> ErroApi.Tipo.CONTEXTO
                else -> ErroApi.Tipo.OUTRO
            }
            val em = (e["resets_at"] as? JsonPrimitive)?.longOrNull
            val daqui = (e["resets_in_seconds"] as? JsonPrimitive)?.longOrNull
            return ErroApi(tipo, texto, codigo, codigo in PASSAGEIROS || (status ?: 0) >= 500 || (status == 429 && codigo == null), em?.let { if (it < 1_000_000_000_000) it * 1000 else it } ?: daqui?.let { System.currentTimeMillis() + it * 1000 })
        }
    }
}

// ---------- OpenRouter ----------

/** A conversa no formato de lá. Como ela só cresce, cada item é traduzido uma vez, e não a conversa inteira a cada passo. */
internal class Tradutor(private val modelo: Modelo, private val caixa: Caixa = Caixa()) {
    private val openai = modelo.slug.removePrefix("~").startsWith("openai/")
    private val prontos = ArrayList<String>()
    private var lidos = 0
    private var instruido = false
    private var comecou = false

    fun traduz(itens: List<Item>): List<String> {
        for (k in lidos until itens.size) um(itens[k])?.let { prontos += it.toString() }
        lidos = itens.size
        return prontos
    }

    private fun semImagem(c: JsonElement?): JsonElement = if (c is JsonArray && !modelo.imagens) JsonArray(c.map { p -> if (p.jsonObject.texto("type") == "input_image") buildJsonObject { put("type", "input_text"); put("text", "[image omitted: this model cannot see images]") } else p }) else c ?: JsonPrimitive("")
    private fun mensagem(papel: String, c: JsonElement) = buildJsonObject { put("type", "message"); put("role", papel); put("content", c) }

    private fun um(i: Item): JsonObject? = when {
        i.de != null -> if (i.de == modelo.slug) JsonObject(i.json - "de") else null
        i.tipo == "message" && i.papel == "assistant" -> i.texto.takeIf { it.isNotEmpty() }?.let { mensagem("assistant", JsonPrimitive(it)) }
        i.tipo == "message" && i.papel == "user" -> { comecou = comecou || instruido; mensagem("user", semImagem(i.json["content"])) }
        i.tipo == "message" -> {
            instruido = true
            // No meio da conversa, vários provedores juntariam esta mensagem às instruções do começo: perderia o lugar e o cache.
            if (comecou && !openai) mensagem("user", JsonPrimitive("<harness>\n${i.texto}\n</harness>")) else mensagem("developer", i.json["content"] ?: JsonPrimitive(""))
        }
        i.ehChamada -> buildJsonObject {
            put("type", "function_call"); put("call_id", i.chamada); put("name", caixa.nomePlano(i))
            put("arguments", if (i.tipo == "custom_tool_call") buildJsonObject { put(Dados.ferramentas[i.nome]?.livre ?: "patch", i.bruto) }.toString()
                else i.bruto.ifEmpty { "{}" }.let { t -> if (runCatching { Json.parseToJsonElement(t) }.isSuccess) t else buildJsonObject { put("invalid_json", t) }.toString() })
        }
        i.tipo.endsWith("_call_output") -> buildJsonObject { put("type", "function_call_output"); put("call_id", i.chamada); put("output", semImagem(i.saida)) }
        else -> null
    }
}

private val CHEIO = Regex("context.{0,12}(length|window)|prompt is too long|too many (input )?tokens", RegexOption.IGNORE_CASE) // a mesma de openrouter.mjs
class OpenRouter(private val http: OkHttpClient = clienteHttp, private val api: String = "https://openrouter.ai/api/v1", private val chave: () -> String?) : Provedor {
    private var tradutor: Triple<Modelo, Pair<Historico, Int>, Tradutor>? = null

    private fun pedido(caminho: String) = Request.Builder().url("$api$caminho").header("user-agent", AGENTE)
        .header("authorization", "Bearer ${chave() ?: throw ErroApi(ErroApi.Tipo.DESCONECTADO, "OpenRouter is not connected")}")

    override suspend fun pede(c: Chamada, evento: suspend (JsonObject) -> Unit) {
        val qual = c.historico to c.historico.geracao
        val t = tradutor?.takeIf { it.first == c.modelo && it.second == qual }?.third ?: Tradutor(c.modelo).also { tradutor = Triple(c.modelo, qual, it) }
        val prontos = t.traduz(c.historico.lista())
        val pedacos = buildList {
            add(comeco(c, listOf(c.ferramentas.openRouter, if (c.web) "{\"type\":\"openrouter:web_search\"}" else "").filter { it.isNotEmpty() }.joinToString(",", "[", "]")))
            add(",\"stream\":true,\"session_id\":${aspas(c.cache)}") // mantém a conversa no mesmo provedor, onde está o cache
            if (c.modelo.slug.removePrefix("~").startsWith("anthropic/")) add(",\"cache_control\":{\"type\":\"ephemeral\"}")
            add(",\"input\":[")
            prontos.forEachIndexed { i, p -> if (i > 0) add(","); add(p) }
            for (e in c.extra) { if (prontos.isNotEmpty()) add(","); add(e.cru) }
            add("]}")
        }
        var raciocinio: String? = null // resumo ou texto cru: mostra só o que vier primeiro
        http.usa(pedido("/responses").post(Corpo(pedacos)).build()) { r ->
            if (!r.isSuccessful) throw erro(r)
            leEventos(r) { e ->
                when (val tipo = e.texto("type").orEmpty()) {
                    "response.failed" -> { evento(JsonObject(e + ("type" to JsonPrimitive("response.cut")))); throw erro(e.obj("response")?.obj("error"), qual = e.obj("response")?.texto("error_type")) }
                    "error" -> throw erro(e.obj("error") ?: e)
                    "response.reasoning_text.delta", "response.reasoning_summary_text.delta" -> { if (raciocinio == null) raciocinio = tipo; if (raciocinio == tipo) evento(JsonObject(e + ("type" to JsonPrimitive("response.reasoning_summary_text.delta")))) }
                    "response.output_item.added", "response.output_item.done" -> evento(JsonObject(e + ("item" to paraCa(e.obj("item")!!, c.modelo.slug, c.ferramentas))))
                    else -> evento(e)
                }
            }
        }
    }

    /** De lá para o histórico. `de` marca o que só volta para o mesmo modelo. */
    private fun paraCa(i: JsonObject, slug: String, caixa: Caixa): JsonObject = when (i.texto("type")) {
        "message" -> buildJsonObject {
            put("type", "message"); put("role", "assistant"); put("status", "completed")
            put("content", JsonArray((i["content"] as? JsonArray).orEmpty().map { p -> if (p.jsonObject.texto("type") == "output_text") buildJsonObject { put("type", "output_text"); put("text", p.jsonObject.texto("text")); putJsonArray("annotations") {} } else p }))
        }
        "function_call" -> {
            val nome = i.texto("name").orEmpty(); val bruto = i.texto("arguments").orEmpty()
            val args = runCatching { Json.parseToJsonElement(bruto).jsonObject }.getOrNull()
            val pronta = caixa.comoChamada(nome, args ?: JsonObject(emptyMap()), i.texto("call_id").orEmpty())
            // O texto dele, letra por letra: o cache depende disso, e o erro de um JSON quebrado explica ao modelo.
            if (Dados.ferramentas[nome]?.livre == null) JsonObject(pronta + ("arguments" to JsonPrimitive(bruto))) else if (args == null) JsonObject(pronta + ("input" to JsonPrimitive(bruto))) else pronta
        }
        else -> JsonObject(i + ("de" to JsonPrimitive(slug)))
    }

    override suspend fun modelos(): List<Modelo> = http.usa(pedido("/models?supported_parameters=tools&sort=most-popular").build()) { r ->
        if (!r.isSuccessful) throw erro(r)
        r.json()["data"]?.jsonArray.orEmpty().map { it.jsonObject }.mapNotNull { m ->
            val slug = m.texto("id") ?: return@mapNotNull null
            val contexto = m.inteiro("context_length") ?: 0
            if (slug.endsWith(":batch") || contexto < 32_000) return@mapNotNull null
            val niveis = m.obj("reasoning")?.get("supported_efforts")
            val esforcos = when (niveis) { is JsonNull -> listOf("low", "medium", "high"); is JsonArray -> niveis.map { it.jsonPrimitive.content }.reversed(); else -> emptyList() } // null: aceita qualquer um; ausente: não dá para escolher
            Modelo(slug, m.obj("top_provider")?.inteiro("context_length") ?: contexto, esforcos, m.obj("reasoning")?.get("default_effort")?.jsonPrimitive?.contentOrNull ?: "medium".takeIf { it in esforcos } ?: esforcos.firstOrNull(),
                m.obj("architecture")?.get("input_modalities")?.let { a -> a is JsonArray && a.any { it.jsonPrimitive.content == "image" } } ?: false)
        }
    }

    private fun erro(r: Response) = erro(r.json().obj("error"), r.code, r.header("retry-after")?.toLongOrNull()?.times(1000) ?: 0, r.header("x-should-retry") != "false")

    /** Na dúvida, o texto do provedor vai inteiro para a pessoa, sem a chave. */
    private fun erro(e: JsonObject?, http: Int? = null, espera: Long = 0, insiste: Boolean = true, qual: String? = null): ErroApi {
        val meta = e?.obj("metadata")
        val status = http ?: e?.inteiro("code")
        val codigo = qual ?: meta?.texto("error_type")
        val texto = listOfNotNull(status?.let { "HTTP $it" }, e?.texto("message") ?: "unknown error", meta?.texto("provider_name")?.let { "[$it]" }, meta?.texto("raw")?.take(300)).joinToString(" ").let { t -> chave()?.let { t.replace(it, "***") } ?: t }.let(::limpa).take(600)
        val tipo = when {
            status == 401 || codigo == "authentication" -> ErroApi.Tipo.DESCONECTADO
            (status == 402 || codigo == "payment_required") && meta?.texto("limit_source") != "openrouter_in_flight_budget" -> ErroApi.Tipo.SEM_CREDITO
            status == 403 && meta?.get("limit_usd") != null -> ErroApi.Tipo.LIMITE
            codigo == "context_length_exceeded" || CHEIO.containsMatchIn(texto) -> ErroApi.Tipo.CONTEXTO
            else -> ErroApi.Tipo.OUTRO
        }
        val passageiro = tipo == ErroApi.Tipo.OUTRO && insiste && (codigo in setOf("rate_limit_exceeded", "provider_overloaded", "provider_unavailable", "timeout", "server") || status in setOf(402, 408, 429) || (status ?: 0) >= 500 || (status == null && codigo == null && e?.texto("code") == "server_error"))
        return ErroApi(tipo, texto, codigo, passageiro, espera = espera)
    }
}
