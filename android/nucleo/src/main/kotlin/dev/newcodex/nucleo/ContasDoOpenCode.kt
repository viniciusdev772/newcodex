package dev.newcodex.nucleo

import java.io.Closeable
import java.io.File
import java.io.IOException
import java.security.SecureRandom
import java.util.Base64
import java.util.concurrent.TimeUnit
import kotlinx.coroutines.*
import kotlinx.serialization.json.*
import okhttp3.Credentials
import okhttp3.OkHttpClient
import okhttp3.Request
import okhttp3.RequestBody.Companion.toRequestBody

/** Um jeito de entrar num provedor. `pergunta`: o que ele precisa saber antes. */
class JeitoDeEntrar(val indice: Int, val nome: String, val porChave: Boolean, val perguntas: List<Campo>) {
    class Campo(val chave: String, val texto: String, val dica: String, val opcoes: List<Pair<String, String>>, /** Só se outro campo tiver este valor. */ val quando: Pair<String, String>?)
}
/** Um provedor que o OpenCode conhece: um plano de assinatura, ou uma chave paga por uso. */
class ProvedorDele(val id: String, val nome: String, val ligado: Boolean, val jeitos: List<JeitoDeEntrar>, val modelos: List<Modelo>, /** Ligado sem conta nenhuma: só os modelos grátis. */ val gratis: Boolean = false)
/** Onde a pessoa autoriza. `pedeCodigo`: depois ela traz um código de volta; senão, o OpenCode espera sozinho. */
class Autoriza(val url: String, val instrucoes: String, val pedeCodigo: Boolean)

/**
 * As contas do OpenCode, pela API do servidor dele (https://opencode.ai/docs/server), aberto só enquanto a tela está à vista, só neste aparelho e com
 * senha. Quem guarda os logins e as chaves é ele: o app só entrega o que a pessoa digitou.
 */
class ContasDoOpenCode private constructor(private val programa: Falante, private val base: String, senha: String) : Closeable {
    companion object {
        /** Os planos de assinatura primeiro, e na ordem em que mais gente os tem; o resto se acha pela busca. */
        val PLANOS = listOf("openai", "opencode-go", "opencode", "github-copilot", "xai", "zai-coding-plan", "kimi-code-plan-cn", "gitlab", "poe")
        suspend fun abre(ambiente: Ambiente, pasta: File, comando: String = "opencode"): ContasDoOpenCode = withContext(Dispatchers.IO) {
            val senha = Base64.getUrlEncoder().withoutPadding().encodeToString(ByteArray(24).also { SecureRandom().nextBytes(it) })
            val onde = CompletableDeferred<String>()
            val f = Falante(ambiente, "export OPENCODE_SERVER_PASSWORD='$senha' OPENCODE_CONFIG_CONTENT='{\"autoupdate\":false}'; exec $comando serve --hostname 127.0.0.1 --port 0", pasta, { l -> l.substringAfter("listening on ", "").trim().takeIf { it.startsWith("http://127.0.0.1:") }?.let(onde::complete) }) { onde.completeExceptionally(FalhaDita("OpenCode closed ($it)", "fechou_motivo", "OpenCode", it)) }
            try { ContasDoOpenCode(f, withTimeoutOrNull(120_000) { onde.await() } ?: throw FalhaDita("OpenCode did not answer", "sem_resposta", "OpenCode"), senha) } catch (e: Throwable) { withContext(NonCancellable) { f.fecha() }; throw e }
        }
    }
    private val dono = Credentials.basic("opencode", senha)
    private val http: OkHttpClient = clienteHttp.newBuilder().proxy(java.net.Proxy.NO_PROXY).readTimeout(15, TimeUnit.MINUTES).build()
    override fun close() = programa.fecha()

    private suspend fun chama(metodo: String, caminho: String, corpo: JsonObject? = null): JsonElement = http.usa(Request.Builder().url("$base$caminho").header("authorization", dono).method(metodo, corpo?.toString()?.toRequestBody(JSON)).build()) { r ->
        val t = r.body.string()
        if (!r.isSuccessful) { val o = runCatching { Json.parseToJsonElement(t).jsonObject }.getOrNull(); throw IOException(limpa(o?.obj("data")?.texto("message") ?: o?.texto("message") ?: "HTTP ${r.code}").take(400)) }
        runCatching { Json.parseToJsonElement(t) }.getOrDefault(JsonNull)
    }

    suspend fun provedores(): List<ProvedorDele> {
        val o = chama("GET", "/provider").jsonObject; val jeitos = chama("GET", "/provider/auth") as? JsonObject
        val ligados = (o["connected"] as? JsonArray).orEmpty().map(::textoDe).toSet()
        return (o["all"] as? JsonArray).orEmpty().map { it.jsonObject }.map { p ->
            val id = p.texto("id")!!
            val l = (jeitos?.get(id) as? JsonArray).orEmpty().mapIndexed { i, x -> val j = x.jsonObject; JeitoDeEntrar(i, j.texto("label").orEmpty(), j.texto("type") == "api", (j["prompts"] as? JsonArray).orEmpty().map { it.jsonObject }.map { c -> JeitoDeEntrar.Campo(c.texto("key")!!, c.texto("message").orEmpty(), c.texto("placeholder").orEmpty(), (c["options"] as? JsonArray).orEmpty().map { it.jsonObject }.map { it.texto("label").orEmpty() to it.texto("value").orEmpty() }, c.obj("when")?.let { w -> w.texto("key").orEmpty() to w.texto("value").orEmpty() }) }) }
                .filter { "browser" !in it.nome.lowercase() || id !in setOf("openai") } // o do navegador espera a volta numa porta do computador; o outro é por código
                .ifEmpty { listOf(JeitoDeEntrar(-1, "API key", true, emptyList())) }
            ProvedorDele(id, p.texto("name") ?: id, id in ligados, l, if (id !in ligados) emptyList() else p.obj("models").orEmpty().values.map { it.jsonObject }.filter { m -> m.obj("capabilities")?.sim("toolcall") != false && m.texto("status") != "deprecated" }.map { m ->
                Modelo("@opencode/$id/${m.texto("id")}", m.obj("limit")?.inteiro("context")?.takeIf { it > 0 } ?: 128_000, m.obj("variants")?.filterValues { (it as? JsonObject)?.sim("disabled") != true }?.keys?.toList().orEmpty(), null, m.obj("capabilities")?.obj("input")?.sim("image") == true) }, id in ligados && p.obj("options")?.texto("apiKey") == "public")
        }
    }
    suspend fun guardaChave(id: String, chave: String, mais: Map<String, String> = emptyMap()) { chama("PUT", "/auth/$id", buildJsonObject { put("type", "api"); put("key", chave); if (mais.isNotEmpty()) putJsonObject("metadata") { mais.forEach { (k, v) -> put(k, v) } } }) }
    suspend fun autoriza(id: String, j: JeitoDeEntrar, mais: Map<String, String> = emptyMap()): Autoriza = chama("POST", "/provider/$id/oauth/authorize", buildJsonObject { put("method", j.indice); if (mais.isNotEmpty()) putJsonObject("inputs") { mais.forEach { (k, v) -> put(k, v) } } }).let { it as? JsonObject ?: throw IOException("OpenCode did not start the sign-in") }
        .let { o -> Autoriza(o.texto("url").orEmpty().also { u -> if (!u.startsWith("https://")) throw IOException("OpenCode sent an address that is not https") }, limpa(o.texto("instructions").orEmpty()), o.texto("method") == "code") }
    /** Volta quando a pessoa autorizou. */
    suspend fun conclui(id: String, j: JeitoDeEntrar, codigo: String? = null) { chama("POST", "/provider/$id/oauth/callback", buildJsonObject { put("method", j.indice); if (codigo != null) put("code", codigo) }) }
    suspend fun sai(id: String) { chama("DELETE", "/auth/$id") }
}
