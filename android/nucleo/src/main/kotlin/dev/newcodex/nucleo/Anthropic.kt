package dev.newcodex.nucleo

import java.util.Base64
import kotlinx.serialization.json.*
import okhttp3.OkHttpClient
import okhttp3.Request
import okhttp3.RequestBody.Companion.toRequestBody
import okhttp3.Response

/**
 * Os Claude pela API da Anthropic, com a chave da pessoa, pagos por uso. É src/provedores/anthropic.mjs: a tradução é comparada com a de lá (IgualdadeTest), e as
 * versões, os preços e a busca na web vêm de `exporta.mjs`. Pela assinatura, quem fala é o Claude Code (ClaudeDoPlano.kt).
 */
class Anthropic(private val http: OkHttpClient = clienteHttp, private val api: String = "https://api.anthropic.com/v1", private val chave: () -> String?) : Provedor {
    companion object {
        const val CHAVES = "https://platform.claude.com/settings/keys"
        private const val SAIDA = 128_000; private const val PAUSAS = 10; private const val PESO = 10 * 1024 * 1024; private const val LADO = 8000; private const val LADO_COM_MUITAS = 3000; private const val BUSCA = 0.01
        private val FORA_DO_ID = Regex("[^\\w-]"); private val DADOS = Regex("^data:([^;,]+);base64,")
        fun todos(): List<Modelo> = Dados.precosDaAnthropic.keys.map { Modelo(it, 1_000_000, listOf("low", "medium", "high", "xhigh", "max"), "medium") }

        private fun texto(t: String?): List<JsonObject> = if (t.isNullOrBlank()) emptyList() else listOf(buildJsonObject { put("type", "text"); put("text", t) }) // em branco é recusado
        private fun semImagem(porque: String) = buildJsonObject { put("type", "text"); put("text", "[image omitted: $porque]") }
        private fun int(b: ByteArray, i: Int) = b[i].toInt() and 0xff
        /** O maior lado de um PNG, GIF, WebP ou JPEG, pelo cabeçalho. 0 se não der para saber. */
        internal fun tamanho(dados: String): Int {
            val b = runCatching { Base64.getDecoder().decode(dados.take(48)) }.getOrDefault(ByteArray(0)); if (b.size < 30) return 0
            fun nome(i: Int, n: Int) = String(b, i, n, Charsets.ISO_8859_1)
            fun le(i: Int, n: Int) = (0 until n).sumOf { int(b, i + it) shl (8 * it) }
            fun be(x: ByteArray, i: Int) = (int(x, i) shl 8) or int(x, i + 1)
            return when {
                nome(12, 4) == "IHDR" -> maxOf((be(b, 16) shl 16) or be(b, 18), (be(b, 20) shl 16) or be(b, 22))
                nome(0, 4) == "GIF8" -> maxOf(le(6, 2), le(8, 2))
                nome(8, 8) == "WEBPVP8X" -> maxOf(le(24, 3), le(27, 3)) + 1
                nome(8, 8) == "WEBPVP8L" -> le(21, 4).let { maxOf(it and 0x3fff, (it ushr 14) and 0x3fff) + 1 }
                nome(8, 8) == "WEBPVP8 " -> maxOf(le(26, 2) and 0x3fff, le(28, 2) and 0x3fff)
                be(b, 0) != 0xffd8 -> 0
                else -> { val x = runCatching { Base64.getDecoder().decode(dados) }.getOrNull() ?: return 0; var i = 2 // no JPEG o tamanho vem depois dos metadados
                    while (i + 9 <= x.size && int(x, i) == 0xff) { val m = int(x, i + 1); if (m == 0xff) i++ else if (m in 0xc0..0xcf && m !in setOf(0xc4, 0xc8, 0xcc)) return maxOf(be(x, i + 5), be(x, i + 7)) else i += 2 + be(x, i + 2) }
                    0 }
            }
        }
        private fun imagem(url: String): JsonObject {
            val tipo = DADOS.find(url)?.groupValues?.get(1); val dados = if (tipo == null) null else url.substringAfter(',')
            if (dados != null && dados.length > PESO) return semImagem("over 10 MB, which is not accepted. Make a smaller copy to see it")
            if (dados != null && tamanho(dados) > LADO) return semImagem("over $LADO pixels, which is not accepted. Make a smaller copy to see it")
            return buildJsonObject { put("type", "image"); putJsonObject("source") { if (dados != null) { put("type", "base64"); put("media_type", tipo); put("data", dados) } else { put("type", "url"); put("url", url) } } }
        }
        private fun partes(c: JsonElement?): List<JsonObject> = if (c !is JsonArray) texto(textoDe(c)) else c.mapNotNull { it as? JsonObject }.flatMap { p -> if (p.texto("type") == "input_image") listOf(imagem(p.texto("image_url").orEmpty())) else texto(p.texto("text") ?: p.texto("refusal")) }
        private fun objeto(t: String): JsonObject = runCatching { Json.parseToJsonElement(t.ifEmpty { "{}" }).jsonObject }.getOrElse { buildJsonObject { put("invalid_json", t) } }
        private fun idDe(t: String) = t.replace(FORA_DO_ID, "_")
        private fun tipo(b: JsonObject) = b.texto("type")

        private class Volta(val blocos: ArrayList<JsonObject>? = null) { val resultados = ArrayList<JsonObject>(); val dito = ArrayList<JsonObject>(); val sistema = ArrayList<JsonObject>() }
        class Traduzida(val system: List<JsonObject>, val messages: List<JsonObject>, val segurou: Boolean)
        /**
         * A conversa inteira, como a API a quer. O raciocínio de um passo só vale se tudo o que veio antes dele continuar igual: para o mesmo começo de conversa, o
         * resultado é sempre o mesmo. O que o harness diz depois do começo vai como mensagem de sistema, no lugar dela.
         */
        fun paraLa(itens: List<Item>, caixa: Caixa = Caixa()): Traduzida {
            val voltas = ArrayList<Volta>()
            fun nossa() = voltas.lastOrNull()?.takeIf { it.blocos == null } ?: Volta().also { voltas += it }
            fun dele() = voltas.lastOrNull()?.blocos ?: Volta(ArrayList()).also { voltas += it }.blocos!!
            for (i in itens) {
                val de = i.de; val extra = i.json.obj("claude").orEmpty()
                if (de != null) { i.json.obj("bloco")?.takeIf { de.startsWith("claude-") }?.let { dele() += it }; continue }
                when {
                    i.tipo == "message" && i.papel == "assistant" -> texto(i.texto).firstOrNull()?.let { dele() += JsonObject(it + extra) }
                    i.tipo == "message" && i.papel == "user" -> nossa().dito += partes(i.json["content"])
                    i.tipo == "message" -> nossa().sistema += texto(i.texto)
                    i.ehChamada -> dele() += JsonObject(buildJsonObject { put("type", "tool_use"); put("id", idDe(i.chamada)); put("name", caixa.nomePlano(i))
                        val livre = if (i.tipo == "custom_tool_call") Dados.ferramentas[i.nome]?.livre else null
                        put("input", if (livre != null) buildJsonObject { put(livre, i.bruto) } else objeto(i.bruto)) } + extra)
                    i.tipo.endsWith("_call_output") -> nossa().resultados += buildJsonObject { put("type", "tool_result"); put("tool_use_id", idDe(i.chamada)); put("content", JsonArray(partes(i.saida))) }
                }
            }
            val system = ArrayList<JsonObject>(); val messages = ArrayList<JsonObject>(); var dito0 = emptyList<JsonObject>(); var sistema0 = emptyList<JsonObject>()
            if (voltas.firstOrNull()?.blocos == null && voltas.isNotEmpty()) { system += voltas[0].sistema; voltas[0].sistema.clear() } else voltas.add(0, Volta())
            fun mensagem(papel: String, c: List<JsonObject>) = buildJsonObject { put("role", papel); put("content", JsonArray(c)) }
            voltas.forEachIndexed { n, v ->
                if (v.blocos != null) { messages += mensagem("assistant", v.blocos); return@forEachIndexed }
                val antes = voltas.getOrNull(n - 1)?.blocos.orEmpty(); val chamadas = antes.filter { tipo(it) == "tool_use" }.map { it.texto("id") }
                // Toda chamada precisa de um resultado, e só dela.
                val resultados = chamadas.filter { id -> v.resultados.none { it.texto("tool_use_id") == id } }.map { id -> buildJsonObject { put("type", "tool_result"); put("tool_use_id", id); put("content", "No result was recorded."); put("is_error", true) } } + v.resultados.filter { it.texto("tool_use_id") in chamadas }
                val dito = dito0 + v.dito; val sistema = sistema0 + v.sistema; dito0 = emptyList(); sistema0 = emptyList()
                // Uma busca na web sem resultado: até ele chegar, a API só aceita resultados de ferramenta. O resto vai na volta seguinte.
                val pendente = antes.any { b -> tipo(b) == "server_tool_use" && antes.none { it.texto("tool_use_id") == b.texto("id") } }
                if (resultados.isNotEmpty() && pendente) { dito0 = dito; sistema0 = sistema; messages += mensagem("user", resultados); return@forEachIndexed }
                messages += mensagem("user", (resultados + dito).ifEmpty { texto("Continue.") })
                // Sem uma frase que o apresente, o Opus 5.6 pode ignorar o aviso.
                if (sistema.isNotEmpty()) messages += mensagem("system", (if (resultados.isNotEmpty() && sistema.any { it.texto("text") != Dados.comandoLento }) texto("This app received the following while you were working.") else emptyList()) + sistema)
            }
            return Traduzida(system, semGigantes(messages), dito0.isNotEmpty() || sistema0.any { it.texto("text") != Dados.comandoLento })
        }
        private fun dentro(b: JsonObject) = (b["content"] as? JsonArray)?.takeIf { tipo(b) == "tool_result" }?.map { it.jsonObject }
        /** Com mais de 20 imagens no pedido, o limite de pixels de cada uma é menor. */
        private fun semGigantes(l: List<JsonObject>): List<JsonObject> {
            if (l.sumOf { m -> (m["content"] as JsonArray).sumOf { b -> (dentro(b.jsonObject) ?: listOf(b.jsonObject)).count { tipo(it) == "image" } } } <= 20) return l
            fun troca(b: JsonObject): JsonObject = if (tipo(b) == "image" && b.obj("source")?.texto("data")?.let { tamanho(it) > LADO_COM_MUITAS } == true) semImagem("over $LADO_COM_MUITAS pixels, which is not accepted in a conversation with more than 20 images") else dentro(b)?.let { JsonObject(b + ("content" to JsonArray(it.map(::troca)))) } ?: b
            return l.map { m -> JsonObject(m + ("content" to JsonArray((m["content"] as JsonArray).map { troca(it.jsonObject) }))) }
        }
        private fun marca(l: List<JsonObject>, ttl: String? = null) = JsonArray(l.mapIndexed { i, b -> if (i < l.lastIndex) b else JsonObject(b + ("cache_control" to buildJsonObject { put("type", "ephemeral"); ttl?.let { put("ttl", it) } })) })
    }

    private suspend fun <T> chama(caminho: String, corpo: JsonObject?, faz: suspend (Response) -> T): T {
        val k = chave() ?: throw ErroApi(ErroApi.Tipo.DESCONECTADO, "Anthropic is not connected")
        val p = Request.Builder().url("$api$caminho").header("x-api-key", k).header("anthropic-version", Dados.anthropic("versao")).header("user-agent", AGENTE)
        if (corpo != null) p.header("anthropic-beta", Dados.anthropic("betas")).post(corpo.toString().toRequestBody(JSON))
        return http.usa(p.build()) { r -> if (!r.isSuccessful) throw erro(r.json(), r.code, r.header("retry-after")?.toLongOrNull()?.times(1000) ?: 0, r.header("x-should-retry") != "false"); faz(r) }
    }
    /** O texto do provedor vai inteiro para a pessoa, sem a chave. */
    private fun erro(o: JsonObject, http: Int? = null, espera: Long = 0, insiste: Boolean = true): ErroApi {
        val e = o.obj("error"); val tipo = e?.texto("type"); val dito = limpa((e?.texto("message") ?: "unknown error").let { t -> chave()?.let { t.replace(it, "***") } ?: t }).take(600); val baixo = dito.lowercase()
        val qual = when {
            http == 401 || tipo == "authentication_error" -> ErroApi.Tipo.DESCONECTADO
            http == 402 || tipo == "billing_error" -> ErroApi.Tipo.SEM_CREDITO
            http == 429 && espera > 600_000 -> return ErroApi(ErroApi.Tipo.LIMITE, dito, tipo, volta = System.currentTimeMillis() + espera)
            http == 413 || tipo == "request_too_large" || ((http == 400 || http == null) && listOf("prompt is too long", "context window", "too many tokens", "too many input tokens").any { it in baixo }) -> ErroApi.Tipo.CONTEXTO
            else -> ErroApi.Tipo.OUTRO
        }
        val passageiro = qual == ErroApi.Tipo.OUTRO && insiste && (http in setOf(408, 409, 429) || (http ?: 0) >= 500 || tipo in setOf("rate_limit_error", "overloaded_error", "api_error", "timeout_error"))
        return ErroApi(qual, listOfNotNull(http?.let { "HTTP $it" }, dito).joinToString(" "), tipo, passageiro, espera = espera)
    }

    /** Os que a chave pode usar: a chamada não custa nada, e serve para conferi-la. */
    override suspend fun modelos(): List<Modelo> = chama("/models?limit=1000", null) { r -> val tem = (r.json()["data"] as? JsonArray).orEmpty().mapNotNull { (it as? JsonObject)?.texto("id") }; todos().filter { it.slug in tem } }

    private fun uso(u: Map<String, JsonElement>, slug: String): JsonObject {
        val p = Dados.precosDaAnthropic[slug] ?: Triple(0.0, 0.0, 0.0); fun n(k: String) = (u[k] as? JsonPrimitive)?.intOrNull ?: 0
        val novo = n("input_tokens"); val lido = n("cache_read_input_tokens"); val guardado = n("cache_creation_input_tokens"); val saida = n("output_tokens"); val hora = (u["cache_creation"] as? JsonObject)?.inteiro("ephemeral_1h_input_tokens") ?: 0
        val buscas = (u["server_tool_use"] as? JsonObject)?.inteiro("web_search_requests") ?: 0; val entrada = novo + lido + guardado
        // Com busca na web, os números de cima somam todas as passadas: servem para a conta, e não para o tamanho da conversa, que é o da última.
        val ultima = (u["iterations"] as? JsonArray)?.mapNotNull { it as? JsonObject }?.lastOrNull { it.texto("type") == "message" }
        val total = ultima?.let { x -> listOf("input_tokens", "cache_read_input_tokens", "cache_creation_input_tokens", "output_tokens").sumOf { x.inteiro(it) ?: 0 } } ?: (entrada + saida)
        // O cache guardado por 1 hora custa o dobro da entrada; por 5 minutos, 1,25.
        return buildJsonObject { put("input_tokens", entrada); putJsonObject("input_tokens_details") { put("cached_tokens", lido) }; put("output_tokens", saida); put("total_tokens", total)
            put("cost", (novo * p.first + lido * p.third + hora * p.first * 2 + (guardado - hora) * p.first * 1.25 + saida * p.second) / 1e6 + buscas * BUSCA) }
    }
    /** Um bloco terminado vira o item do histórico. `de` marca o que só os Claude leem, e volta como veio. */
    private fun paraCa(b: JsonObject, json: String, caixa: Caixa, slug: String): JsonObject = when (val t = tipo(b).orEmpty()) {
        "text" -> buildJsonObject { put("type", "message"); put("role", "assistant"); put("status", "completed"); putJsonArray("content") { addJsonObject { put("type", "output_text"); put("text", b.texto("text")); putJsonArray("annotations") {} } }
            (b["citations"] as? JsonArray)?.takeIf { it.isNotEmpty() }?.let { c -> putJsonObject("claude") { put("citations", c) } } }
        "tool_use" -> { val nome = b.texto("name").orEmpty(); val args = runCatching { Json.parseToJsonElement(json).jsonObject }.getOrNull(); val pronta = caixa.comoChamada(nome, args ?: JsonObject(emptyMap()), b.texto("id").orEmpty())
            // O texto dele, letra por letra: o erro de um JSON quebrado explica ao modelo.
            val item = if (Dados.ferramentas[nome]?.livre == null) pronta + ("arguments" to JsonPrimitive(json)) else if (args == null) pronta + ("input" to JsonPrimitive(json)) else pronta
            JsonObject(item + (b["caller"]?.let { mapOf("claude" to buildJsonObject { put("caller", it) }) }.orEmpty())) }
        "server_tool_use" -> objeto(json).let { x -> buildJsonObject { put("type", "web_search_call"); putJsonObject("action") { put("type", "search"); put("query", x.texto("query")) }; put("bloco", JsonObject(b + ("input" to x))); put("de", slug) } }
        else -> buildJsonObject { put("type", if (t.endsWith("thinking")) "reasoning" else t); put("bloco", b); put("de", slug) }
    }

    override suspend fun pede(c: Chamada, evento: suspend (JsonObject) -> Unit) {
        val slug = c.modelo.slug; val meus = ArrayList<Item>() // o que esta resposta já trouxe, se a busca na web a pausar
        val nossas = (if (c.ferramentas.so?.isEmpty() == true && c.ferramentas.extras.isEmpty()) emptyList() else c.ferramentas.paraMcp.map { t -> t.jsonObject.let { buildJsonObject { put("name", it.texto("name")); put("description", it.texto("description")); put("input_schema", it["inputSchema"]!!); put("eager_input_streaming", true) } } }) +
            (if (c.web) listOf(buildJsonObject { put("type", Dados.anthropic("busca")); put("name", "web_search"); putJsonArray("allowed_callers") { add("direct") } }) else emptyList())
        var pausas = 0
        while (true) {
            val t = paraLa(c.historico.lista() + c.extra + meus, c.ferramentas); val minhas = t.messages.indices.filter { t.messages[it].texto("role") == "user" }; val anterior = minhas.getOrNull(minhas.size - 2)
            val corpo = buildJsonObject {
                put("model", slug); put("max_tokens", SAIDA); put("stream", true)
                if (t.system.isNotEmpty()) put("system", marca(t.system, "1h")) // quase nunca muda: fica guardado por 1 hora
                put("messages", JsonArray(t.messages.mapIndexed { i, m -> if (i == anterior) JsonObject(m + ("content" to marca((m["content"] as JsonArray).map { it.jsonObject }))) else m }))
                putJsonObject("thinking") { put("type", "adaptive"); put("display", "summarized"); putJsonObject("block_binding") { put("prefix_mismatch_behavior", "drop_block") } }
                putJsonObject("output_config") { put("effort", c.esforco ?: c.modelo.padrao ?: "medium") }
                if (nossas.isNotEmpty()) { put("tools", JsonArray(nossas)); if (c.semFerramentas) putJsonObject("tool_choice") { put("type", "none") } }
                putJsonObject("cache_control") { put("type", "ephemeral") }
            }
            class Aberto(var b: JsonObject, val id: String) { val json = StringBuilder(); val texto = StringBuilder(); var assinatura = ""; val citacoes = ArrayList<JsonElement>() }
            val abertos = HashMap<Int, Aberto>(); var recebido = slug; val gasto = LinkedHashMap<String, JsonElement>(); var parou: String? = null; var acabou = false; var pensou = false
            suspend fun cobra(tipo: String) { if (gasto.isNotEmpty()) evento(buildJsonObject { put("type", tipo); putJsonObject("response") { put("usage", uso(gasto, slug)) } }) }
            try { chama("/messages", corpo) { r -> leEventos(r) { e -> val i = e.inteiro("index") ?: -1
                when (e.texto("type")) {
                    "error" -> throw erro(e)
                    "message_start" -> { val m = e.obj("message"); recebido = m?.texto("model") ?: slug; m?.obj("usage")?.let { gasto += it } }
                    "content_block_start" -> { val b = e.obj("content_block")!!; val a = Aberto(b, b.texto("id") ?: "$i"); abertos[i] = a; a.texto.append(b.texto(if (tipo(b) == "thinking") "thinking" else "text").orEmpty())
                        if (tipo(b) == "text") evento(buildJsonObject { put("type", "response.output_item.added"); putJsonObject("item") { put("type", "message"); put("role", "assistant"); put("id", a.id) } })
                        else if (tipo(b) == "tool_use" || tipo(b) == "server_tool_use") evento(buildJsonObject { put("type", "response.output_item.added"); put("item", JsonObject(paraCa(b, "", c.ferramentas, slug) + ("id" to JsonPrimitive(a.id)))) }) }
                    "content_block_delta" -> { val a = abertos[i]; val d = e.obj("delta"); if (a != null && d != null) when (d.texto("type")) {
                        "text_delta" -> { a.texto.append(d.texto("text")); evento(buildJsonObject { put("type", "response.output_text.delta"); put("item_id", a.id); put("delta", d.texto("text")) }) }
                        "input_json_delta" -> a.json.append(d.texto("partial_json"))
                        "signature_delta" -> a.assinatura += d.texto("signature").orEmpty()
                        "citations_delta" -> d["citation"]?.let { a.citacoes += it }
                        "thinking_delta" -> d.texto("thinking")?.takeIf { it.isNotEmpty() }?.let { x -> // o vazio só mantém a conexão aberta
                            if (a.texto.isEmpty() && pensou) evento(buildJsonObject { put("type", "response.reasoning_summary_part.added"); put("summary_index", 1) }); pensou = true
                            a.texto.append(x); evento(buildJsonObject { put("type", "response.reasoning_summary_text.delta"); put("delta", x) }) }
                    } }
                    "content_block_stop" -> abertos.remove(i)?.let { a ->
                        val campo = when (tipo(a.b)) { "text" -> "text"; "thinking" -> "thinking"; else -> null }
                        val b = JsonObject(a.b + (campo?.let { mapOf(it to JsonPrimitive(a.texto.toString())) }.orEmpty()) + (if (a.assinatura.isEmpty()) emptyMap() else mapOf("signature" to JsonPrimitive(a.b.texto("signature").orEmpty() + a.assinatura))) + (if (a.citacoes.isEmpty()) emptyMap() else mapOf("citations" to JsonArray((a.b["citations"] as? JsonArray).orEmpty() + a.citacoes))))
                        val item = paraCa(b, a.json.toString().ifEmpty { (b["input"] as? JsonObject ?: JsonObject(emptyMap())).toString() }, c.ferramentas, slug)
                        meus += Item(item); evento(buildJsonObject { put("type", "response.output_item.done"); put("item", item) }) }
                    "message_delta" -> { parou = e.obj("delta")?.texto("stop_reason")?.takeIf { it != "null" } ?: parou; e.obj("usage")?.forEach { (k, v) -> if (v !is JsonNull) gasto[k] = v } } // os números são o total até aqui
                    "message_stop" -> acabou = true
                } } } } catch (e: Throwable) { cobra("response.cut"); throw e } // parou no meio, mas a entrada foi cobrada
            if (!acabou) cobra("response.cut")
            if (!acabou) throw ErroApi(ErroApi.Tipo.OUTRO, "the connection closed before the answer ended", temporario = true)
            val u = uso(gasto, slug)
            when (parou) {
                "pause_turn" -> { cobra("response.paused"); if (pausas++ < PAUSAS) continue else throw ErroApi(ErroApi.Tipo.OUTRO, "the web search paused too many times") }
                "refusal" -> { cobra("response.refused"); throw ErroApi(ErroApi.Tipo.BLOQUEADO, "an Anthropic safety filter stopped this answer") }
                "model_context_window_exceeded" -> { cobra("response.full"); throw ErroApi(ErroApi.Tipo.CONTEXTO, "the conversation did not fit in the model") }
                "end_turn", "tool_use", "stop_sequence" -> evento(buildJsonObject { put("type", "response.completed"); putJsonObject("response") { put("model", recebido); put("usage", u) } })
                else -> evento(buildJsonObject { put("type", "response.incomplete"); putJsonObject("response") { put("usage", u); putJsonObject("incomplete_details") { put("reason", limpa(parou.orEmpty())) } } })
            }
            return
        }
    }
}
