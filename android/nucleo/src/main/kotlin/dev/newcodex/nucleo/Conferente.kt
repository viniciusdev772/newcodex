package dev.newcodex.nucleo

import java.io.IOException
import kotlinx.coroutines.CancellationException
import kotlinx.coroutines.withTimeout
import kotlinx.serialization.json.*
import okhttp3.Request
import okhttp3.RequestBody.Companion.toRequestBody

/**
 * O que a CLI olha antes de um comando e depois de uma leitura, com o código dela (olha.mjs, na oficina): pacotes novos no registro público, o modelo de
 * decisão, o ensaio numa cópia e o texto que não aparece na tela. Precisa do Linux. Um defeito aqui nunca para o trabalho: o pedido segue como sem ele.
 */
class Conferente(private val oficina: Oficina, private val lingua: () -> String, private val temLinux: () -> Boolean, private val olhaPacotes: () -> Boolean,
    /** O modelo de decisão (/decisions). null: desligado. */ private val juiz: () -> String?, private val api: String = "https://openrouter.ai/api/v1", private val chave: () -> String?) {
    /** `ausentes` é o que o modelo lê, e o comando não roda. `duvidas` é o que a pessoa lê antes de decidir; `fatos`, o que o modelo lê se ela negar. */
    class Pacotes(val ausentes: String?, val duvidas: String?, val fatos: String?, val aviso: String?)
    class Decisao(val aprova: Boolean, val barra: Boolean, val frase: String, val dolares: Double)
    companion object {
        /** O modelo da receita oficial do OpenRouter, sempre na versão mais nova. */
        const val JUIZ = "~typesafe/jev-latest"
        suspend fun juizes(api: String = "https://openrouter.ai/api/v1"): List<String> = clienteHttp.usa(Request.Builder().url("$api/models?output_modalities=decisions").header("user-agent", AGENTE).build()) { r ->
            if (!r.isSuccessful) throw IOException("HTTP ${r.code}"); (Json.parseToJsonElement(r.body.string()).jsonObject["data"] as? JsonArray).orEmpty().mapNotNull { (it as? JsonObject)?.texto("id") } }
        /** Só para não abrir o Node à toa: quem lê o comando de verdade é pacotes.mjs. */
        private val INSTALA = Regex("\\b(npm|npx|pnpm|pnpx|yarn|bun|bunx|pip[\\d.]*|pipx|uv|uvx|poetry|python[\\d.]*|cargo|gem|bundle|go|dotnet|nuget|composer)\\b")
        /** Um teste só, para o caso de sempre: não há nada. É o SUSPEITO de escondido.mjs. */
        private val SUSPEITO = Regex("[\\u202a-\\u202e\\u2066-\\u2069\\x{E0000}-\\x{E007F}\\x{E0100}-\\x{E01EF}]|[\\ufe00-\\ufe0f]{4}|[\\u200b-\\u200d\\u2060-\\u2064\\u180e\\ufeff]{8}")
    }
    private var falhas = 0

    private suspend fun olha(oque: String, anda: (String) -> Unit = {}, campos: JsonObjectBuilder.() -> Unit) = oficina.olha(buildJsonObject { put("oque", oque); put("lingua", lingua()); campos() }, anda)
    private suspend fun <T> semParar(faz: suspend () -> T?): T? = try { faz() } catch (e: CancellationException) { throw e } catch (_: Exception) { null }

    suspend fun pacotes(comando: String): Pacotes? = if (!temLinux() || !olhaPacotes() || !INSTALA.containsMatchIn(comando)) null else semParar {
        olha("pacotes") { put("comando", comando) }.let { r -> Pacotes(r.texto("ausentes"), r.texto("duvidas"), r.texto("fatos"), r.texto("aviso")).takeIf { r.isNotEmpty() } } }
    /** A pessoa disse sim a estes: não pergunta de novo até o app fechar. */
    suspend fun aceita(comando: String) { semParar { olha("aceita") { put("comando", comando) } } }

    /** `perguntaria`: sem ele, a pessoa seria perguntada, e ele pode aprovar no lugar dela. No automático é o contrário: só pode pedir a atenção dela. */
    suspend fun decide(comando: String, tarefa: String, perguntaria: Boolean, falhou: (String) -> Unit): Decisao? {
        val modelo = juiz() ?: return null; val k = chave() ?: return null
        if (!temLinux() || falhas >= 3) return null
        return try {
            val corpo = olha("consulta") { put("comando", comando); put("tarefa", tarefa); put("perguntaria", perguntaria); put("modelo", modelo) }.obj("corpo") ?: return null
            val resposta = withTimeout(8000) { clienteHttp.usa(Request.Builder().url("$api/decisions").header("authorization", "Bearer $k").header("user-agent", AGENTE).post(corpo.toString().toRequestBody(JSON)).build()) { r ->
                if (!r.isSuccessful) throw IOException("HTTP ${r.code}"); Json.parseToJsonElement(r.body.string()).jsonObject } }
            olha("decisao") { put("resposta", resposta); put("perguntaria", perguntaria); put("modelo", modelo) }.let { d -> falhas = 0; Decisao(d.sim("aprova"), d.sim("barra"), d.texto("frase").orEmpty(), (d["custo"] as? JsonPrimitive)?.doubleOrNull ?: 0.0) }
        } catch (e: kotlinx.coroutines.TimeoutCancellationException) { if (++falhas == 1 || falhas == 3) falhou("timeout"); null } catch (e: CancellationException) { throw e } catch (e: Exception) { if (++falhas == 1 || falhas == 3) falhou(e.message ?: e.toString()); null }
    }
    fun recomeca() { falhas = 0 }

    /** Roda o comando numa cópia do projeto e conta o que ele faria. */
    suspend fun ensaia(comando: String, anda: (String) -> Unit): String = olha("ensaio", anda) { put("comando", comando) }.texto("texto").orEmpty()

    /** Os erros novos que um servidor de linguagem já ligado vê depois destas edições. Com a oficina fechada, nenhum está ligado. */
    suspend fun erros(caminhos: List<String>, conversa: String): String = if (!oficina.ligada || caminhos.isEmpty()) "" else semParar {
        olha("erros") { putJsonArray("caminhos") { for (c in caminhos) add(c) }; put("conversa", conversa) }.texto("erros") }.orEmpty()

    /** O fato para o modelo e os avisos para a pessoa, se o texto tem algo que não aparece na tela. */
    suspend fun escondido(texto: String, onde: String, caminho: String?, desde: Int, conversa: String): Pair<String, List<String>>? = if (!SUSPEITO.containsMatchIn(texto) || !temLinux()) null else semParar {
        olha("escondido") { put("texto", texto); put("onde", onde); caminho?.let { put("caminho", it) }; put("desde", desde); put("conversa", conversa) }.let { r -> r.texto("fato").orEmpty() to (r["avisos"] as? JsonArray).orEmpty().map(::textoDe) } }
}
