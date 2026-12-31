package dev.newcodex.nucleo

import java.io.File
import java.io.IOException
import java.util.Base64
import kotlinx.coroutines.*
import kotlinx.serialization.json.*
import okhttp3.OkHttpClient
import okhttp3.Request
import okhttp3.RequestBody.Companion.toRequestBody

/** Um valor que não é porcentagem: "saldo", "gasto_mes", "creditos"… `moeda` vazia: uma contagem. */
data class Saldo(val tipo: String, val valor: Double, val moeda: String)
/** O que um provedor disse do plano de uma conta. `erro`: por que não deu ("sem_api", "login", "expirou", "sem_plano", "rede"…); as janelas de antes ficam. */
data class Limite(val id: String, val plano: String?, val janelas: List<Janela>, val saldos: List<Saldo>, val erro: String?, val quando: Long) {
    val cota get() = Cota(plano, janelas, quando)
    /** O que se sabe agora por cima do que se sabia: uma falha de rede não apaga os números. */
    fun depoisDe(antes: Limite?) = if (erro == null || antes == null || erro == "sem_api" || erro == "sem_plano") this else copy(plano = antes.plano, janelas = antes.janelas, saldos = antes.saldos, quando = antes.quando)
}

/**
 * Os limites das contas ligadas no OpenCode, que não os mostra. Quem pergunta é um programa ao lado dele, no Linux (limites.mjs): lê os logins que o OpenCode
 * guarda, pergunta só a quem emitiu cada um e devolve porcentagens, datas e saldos. As chaves não chegam ao app.
 */
object Limites {
    suspend fun consulta(ambiente: Ambiente, pasta: File, so: List<String> = emptyList(), node: String = "node", prazo: Long = 60_000): List<Limite> = withContext(Dispatchers.IO) {
        val (aqui, la) = ambiente.rascunho(); val chegou = CompletableDeferred<String>()
        try {
            aqui.resolve("limites.mjs").writeBytes(Limites::class.java.getResourceAsStream("/limites.mjs")!!.readBytes())
            val f = Falante(ambiente, "exec $node --no-warnings $la/limites.mjs ${so.joinToString(" ", transform = ::entreAspas)}", pasta, { l -> if (l.startsWith("LIMITES ")) chegou.complete(l.substring(8)) }) { chegou.completeExceptionally(FalhaDita("the usage check closed ($it)", "programa_fechou", it)) }
            try { le(withTimeoutOrNull(prazo) { chegou.await() } ?: throw FalhaDita("OpenCode did not answer", "sem_resposta", "OpenCode")) } finally { withContext(NonCancellable) { f.fecha() } }
        } finally { aqui.apagaTudo() }
    }
    private fun JsonObject.numero(k: String) = (this[k] as? JsonPrimitive)?.doubleOrNull
    private fun JsonObject.dito(k: String) = (this[k] as? JsonPrimitive)?.contentOrNull
    fun le(t: String): List<Limite> { val o = Json.parseToJsonElement(t).jsonObject; val quando = (o["quando"] as? JsonPrimitive)?.longOrNull ?: 0
        return (o["provedores"] as? JsonArray).orEmpty().map { it.jsonObject }.map { p -> Limite(p.texto("id")!!, p.dito("plano")?.let(::limpa), (p["janelas"] as? JsonArray).orEmpty().map { it.jsonObject }.map { Janela(limpa(it.texto("id")!!).take(80), it.numero("usado")!!, (it["volta"] as? JsonPrimitive)?.longOrNull, it.dito("detalhe")) },
            (p["saldos"] as? JsonArray).orEmpty().map { it.jsonObject }.map { Saldo(it.texto("tipo")!!, it.numero("valor")!!, limpa(it.texto("moeda").orEmpty())) }, p.dito("erro"), (p["quando"] as? JsonPrimitive)?.longOrNull ?: quando) } }
    fun texto(l: Collection<Limite>) = buildJsonObject { putJsonArray("provedores") { for (x in l) addJsonObject { put("id", x.id); put("plano", x.plano); put("erro", x.erro); put("quando", x.quando)
        putJsonArray("janelas") { for (j in x.janelas) addJsonObject { put("id", j.id); put("usado", j.usado); put("volta", j.volta); put("detalhe", j.detalhe) } }; putJsonArray("saldos") { for (s in x.saldos) addJsonObject { put("tipo", s.tipo); put("valor", s.valor); put("moeda", s.moeda) } } } } }.toString()
}

/** Gera imagens com a chave do OpenRouter da pessoa, paga por uso (https://openrouter.ai/docs/guides/overview/multimodal/image-generation). O outro jeito é o Codex, com o plano do ChatGPT (src/ferramentas/imagem.mjs). */
class Desenhista(val modelo: String, http: OkHttpClient = clienteHttp, private val api: String = "https://openrouter.ai/api/v1", private val chave: () -> String?) {
    class Feita(val bytes: ByteArray, val dolares: Double)
    companion object {
        const val PADRAO = "openai/gpt-image-2.6-flare"
        /** Os que a API de imagens atende, o mais novo primeiro. */
        suspend fun modelos(http: OkHttpClient = clienteHttp, api: String = "https://openrouter.ai/api/v1"): List<String> = http.usa(Request.Builder().url("$api/images/models").build()) { r -> if (!r.isSuccessful) throw IOException("HTTP ${r.code}"); r.json()["data"]?.jsonArray.orEmpty().map { it.jsonObject }.sortedByDescending { it.inteiro("created") ?: 0 }.mapNotNull { it.texto("id") } }
    }
    private val http = http.newBuilder().readTimeout(10, java.util.concurrent.TimeUnit.MINUTES).build()
    suspend fun gera(pedido: String, referencias: List<File>): Feita {
        val k = chave() ?: throw IllegalArgumentException("the OpenRouter key is missing: the user can add it under Accounts")
        val corpo = buildJsonObject { put("model", modelo); put("prompt", pedido); put("n", 1); if (modelo.startsWith("openai/")) put("output_format", "png")
            if (referencias.isNotEmpty()) putJsonArray("input_references") { for (f in referencias) addJsonObject { put("type", "image_url"); putJsonObject("image_url") { put("url", "data:image/${f.extension.lowercase().let { if (it == "jpg") "jpeg" else it }};base64,${Base64.getEncoder().encodeToString(withContext(Dispatchers.IO) { f.readBytes() })}") } } } }
        return http.usa(Request.Builder().url("$api/images").header("authorization", "Bearer $k").header("user-agent", AGENTE).post(corpo.toString().toRequestBody(JSON)).build()) { r ->
            val o = runCatching { Json.parseToJsonElement(r.body.string()).jsonObject }.getOrDefault(JsonObject(emptyMap()))
            if (!r.isSuccessful) throw IllegalArgumentException("OpenRouter ($modelo): ${limpa(o.obj("error")?.texto("message") ?: "HTTP ${r.code}").take(400)}")
            val b = (o["data"] as? JsonArray)?.firstOrNull()?.jsonObject?.texto("b64_json") ?: throw IllegalArgumentException("OpenRouter ($modelo) answered without an image")
            Feita(Base64.getMimeDecoder().decode(b), (o.obj("usage")?.get("cost") as? JsonPrimitive)?.doubleOrNull ?: 0.0)
        }
    }
}
