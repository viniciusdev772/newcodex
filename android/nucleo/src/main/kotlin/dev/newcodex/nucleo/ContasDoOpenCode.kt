package dev.newcodex.nucleo

import java.io.Closeable
import java.io.File
import java.io.IOException
import kotlinx.serialization.json.*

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
class ContasDoOpenCode private constructor(private val aberto: OpenCodeAberto) : Closeable {
    companion object {
        /** Os planos de assinatura primeiro, e na ordem em que mais gente os tem; o resto se acha pela busca. */
        val PLANOS = listOf("openai", "opencode-go", "opencode", "github-copilot", "xai", "zai-coding-plan", "kimi-code-plan-cn", "gitlab", "poe")
        suspend fun abre(ambiente: Ambiente, pasta: File, comando: String = "opencode") = ContasDoOpenCode(OpenCodeAberto.abre(ambiente, pasta, comando, "", "{\"autoupdate\":false}"))
    }
    override fun close() = aberto.close()
    private suspend fun chama(metodo: String, caminho: String, corpo: JsonObject? = null) = aberto.chama(metodo, caminho, corpo)

    /** Quanto cabe de conversa: vários modelos aceitam menos na entrada do que a janela inteira, que conta também a resposta. */
    private fun janelaDe(l: JsonObject?) = minOf(l?.inteiro("context")?.takeIf { it > 0 } ?: 128_000, l?.inteiro("input")?.takeIf { it > 0 } ?: Int.MAX_VALUE)
    suspend fun provedores(): List<ProvedorDele> {
        val o = chama("GET", "/provider").jsonObject; val jeitos = chama("GET", "/provider/auth") as? JsonObject
        val ligados = (o["connected"] as? JsonArray).orEmpty().map(::textoDe).toSet()
        return (o["all"] as? JsonArray).orEmpty().map { it.jsonObject }.map { p ->
            val id = p.texto("id")!!
            val l = (jeitos?.get(id) as? JsonArray).orEmpty().mapIndexed { i, x -> val j = x.jsonObject; JeitoDeEntrar(i, j.texto("label").orEmpty(), j.texto("type") == "api", (j["prompts"] as? JsonArray).orEmpty().map { it.jsonObject }.map { c -> JeitoDeEntrar.Campo(c.texto("key")!!, c.texto("message").orEmpty(), c.texto("placeholder").orEmpty(), (c["options"] as? JsonArray).orEmpty().map { it.jsonObject }.map { it.texto("label").orEmpty() to it.texto("value").orEmpty() }, c.obj("when")?.let { w -> w.texto("key").orEmpty() to w.texto("value").orEmpty() }) }) }
                .filter { "browser" !in it.nome.lowercase() || id !in setOf("openai") } // o do navegador espera a volta numa porta do computador; o outro é por código
                .ifEmpty { listOf(JeitoDeEntrar(-1, "API key", true, emptyList())) }
            ProvedorDele(id, p.texto("name") ?: id, id in ligados, l, if (id !in ligados) emptyList() else p.obj("models").orEmpty().values.map { it.jsonObject }.filter { m -> m.obj("capabilities")?.sim("toolcall") != false && m.texto("status") != "deprecated" }.map { m ->
                Modelo("@opencode/$id/${m.texto("id")}", janelaDe(m.obj("limit")), m.obj("variants")?.filterValues { (it as? JsonObject)?.sim("disabled") != true }?.keys?.toList().orEmpty(), null, m.obj("capabilities")?.obj("input")?.sim("image") == true) }, id in ligados && p.obj("options")?.texto("apiKey") == "public")
        }
    }
    suspend fun guardaChave(id: String, chave: String, mais: Map<String, String> = emptyMap()) { chama("PUT", "/auth/$id", buildJsonObject { put("type", "api"); put("key", chave); if (mais.isNotEmpty()) putJsonObject("metadata") { mais.forEach { (k, v) -> put(k, v) } } }) }
    suspend fun autoriza(id: String, j: JeitoDeEntrar, mais: Map<String, String> = emptyMap()): Autoriza = chama("POST", "/provider/$id/oauth/authorize", buildJsonObject { put("method", j.indice); if (mais.isNotEmpty()) putJsonObject("inputs") { mais.forEach { (k, v) -> put(k, v) } } }).let { it as? JsonObject ?: throw IOException("OpenCode did not start the sign-in") }
        .let { o -> Autoriza(o.texto("url").orEmpty().also { u -> if (!u.startsWith("https://")) throw IOException("OpenCode sent an address that is not https") }, limpa(o.texto("instructions").orEmpty()), o.texto("method") == "code") }
    /** Volta quando a pessoa autorizou. */
    suspend fun conclui(id: String, j: JeitoDeEntrar, codigo: String? = null) { chama("POST", "/provider/$id/oauth/callback", buildJsonObject { put("method", j.indice); if (codigo != null) put("code", codigo) }) }
    suspend fun sai(id: String) { chama("DELETE", "/auth/$id") }
}
