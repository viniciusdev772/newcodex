package dev.newcodex.nucleo

import java.io.File
import java.io.IOException
import kotlinx.coroutines.*
import kotlinx.serialization.json.*

/** Um limite do plano: quanto já foi, de 0 a 100, e quando volta. `id`: "five_hour", "seven_day", "month"… ou, na semana de um modelo só, o nome dele. `detalhe`: "120 / 300", quando se sabe. */
data class Janela(val id: String, val usado: Double, val volta: Long?, val detalhe: String? = null) {
    /** Aonde se chega gastando no mesmo passo: a hora em que acaba, ou quanto terá ido quando voltar. Um dos dois é nulo. */
    class Ritmo(val acaba: Long?, val chega: Double?)
    /** null: não se sabe quanto dura esta janela, ou ela mal começou e qualquer conta seria chute. O mesmo de `ritmo`, em `uso.mjs`. */
    fun ritmo(agora: Long = System.currentTimeMillis()): Ritmo? {
        val dura = DURA[id] ?: return null; val fim = volta ?: return null; val foi = agora - (fim - dura)
        if (usado <= 0 || usado >= 100 || foi < dura / 10 || fim <= agora) return null
        val acaba = fim - dura + (foi * 100 / usado).toLong()
        return if (acaba < fim) Ritmo(acaba, null) else Ritmo(null, usado * dura / foi)
    }
    private companion object { const val HORA = 3_600_000L; val DURA = mapOf("five_hour" to 5 * HORA, "day" to 24 * HORA, "seven_day" to 7 * 24 * HORA) }
}

/**
 * Quanto da assinatura do Claude já foi. Quem pergunta à Anthropic é o Claude Code, com o login dele: o app só lê a resposta. `get_usage` não
 * chama o modelo nem gasta cota, mas ainda é experimental; a cada resposta ele também conta sozinho (`rate_limit_event`), às vezes sem as 5 horas.
 */
data class Cota(val plano: String?, val janelas: List<Janela>, val quando: Long, /** Só o que uma conversa contou: pode faltar alguma. */ val parcial: Boolean = false) {
    /** A que está mais perto do fim. Uma que já voltou não conta. */
    fun maior(agora: Long = System.currentTimeMillis()) = valem(agora).maxByOrNull { it.usado }
    fun valem(agora: Long = System.currentTimeMillis()) = janelas.filter { it.volta == null || it.volta > agora }
    /** O que uma conversa contou agora, por cima do que já se sabia. */
    fun com(novas: List<Janela>, agora: Long) = copy(janelas = (janelas.map { v -> novas.firstOrNull { it.id == v.id } ?: v } + novas.filter { n -> janelas.none { it.id == n.id } }).sortedBy { ORDEM.indexOf(it.id).let { i -> if (i < 0) 9 else i } }, quando = agora)
    fun texto() = buildJsonObject { put("plano", plano); put("quando", quando); put("parcial", parcial); putJsonArray("janelas") { for (j in janelas) addJsonObject { put("id", j.id); put("usado", j.usado); put("volta", j.volta) } } }.toString()

    companion object {
        private val ORDEM = listOf("five_hour", "seven_day")
        private fun JsonObject.numero(k: String) = (this[k] as? JsonPrimitive)?.doubleOrNull
        private fun hora(t: String?) = t?.let { runCatching { java.time.OffsetDateTime.parse(it).toInstant().toEpochMilli() }.getOrNull() }
        fun le(t: String): Cota? = runCatching { val o = Json.parseToJsonElement(t).jsonObject; Cota(o.texto("plano"), o["janelas"]!!.jsonArray.map { it.jsonObject }.map { Janela(it.texto("id")!!, it.numero("usado")!!, (it["volta"] as? JsonPrimitive)?.longOrNull) }, (o["quando"] as JsonPrimitive).long, o.sim("parcial")) }.getOrNull()

        /** A resposta do get_usage. null: esta conta não tem limites de plano. */
        fun doPedido(r: JsonObject, agora: Long): Cota? {
            val l = r.obj("rate_limits")?.takeIf { r.sim("rate_limits_available") } ?: return null
            fun janela(o: JsonObject?, id: String) = o?.let { x -> (x.numero("utilization_precise") ?: x.numero("utilization"))?.let { Janela(id, it, hora(x.texto("resets_at"))) } }
            val porModelo = (l["model_scoped"] as? JsonArray).orEmpty().mapNotNull { x -> (x as? JsonObject)?.let { janela(it, it.texto("display_name") ?: return@let null) } }.ifEmpty { listOfNotNull(janela(l.obj("seven_day_opus"), "Opus"), janela(l.obj("seven_day_sonnet"), "Sonnet")) }
            return Cota(r.texto("subscription_type"), listOfNotNull(janela(l.obj("five_hour"), "five_hour"), janela(l.obj("seven_day"), "seven_day")) + porModelo, agora)
        }
        /** O que o Codex sabe do plano do ChatGPT: reservas, e em cada uma os medidores com a janela em ISO 8601. null: nenhuma. */
        fun doCodex(r: JsonObject, agora: Long): Cota? {
            val l = (r["pools"] as? JsonArray).orEmpty().mapNotNull { it as? JsonObject }.flatMap { p -> (p["meters"] as? JsonArray).orEmpty().mapNotNull { it as? JsonObject }.mapNotNull { m -> m.numero("usedPercent")?.let { u ->
                val qual = when (m.texto("window")) { "PT5H" -> "five_hour"; "P7D", "P1W" -> "seven_day"; else -> null }
                Janela(if (p.texto("poolId") == "codex" && qual != null) qual else listOfNotNull(p.texto("label")?.takeIf { p.texto("poolId") != "codex" }, m.texto("label")).joinToString(" · ").ifEmpty { return@let null }, u, hora(m.texto("resetsAt"))) } } }
            return if (l.isEmpty()) null else Cota(null, l, agora)
        }
        /** O rate_limit_info de uma resposta: aqui o uso vem de 0 a 1, e a hora em segundos. */
        fun doEvento(l: JsonObject): List<Janela> = l.obj("unifiedWindows").orEmpty().mapNotNull { (id, v) -> (v as? JsonObject)?.takeIf { id in ORDEM }?.let { o -> o.numero("utilization")?.let { Janela(id, it * 100, (o["resetsAt"] as? JsonPrimitive)?.longOrNull?.times(1000)) } } }

        /** Abre o Claude Code só para esta pergunta e o fecha. */
        suspend fun pergunta(ambiente: Ambiente, pasta: File, programa: String = "claude", prazo: Long = 60_000): Cota? = withContext(Dispatchers.IO) {
            val chegou = CompletableDeferred<JsonObject>()
            val f = Falante(ambiente, "unset CLAUDECODE ANTHROPIC_API_KEY; export SHELL=/bin/bash CLAUDE_CODE_DISABLE_CLAUDE_MDS=1; exec $programa -p --input-format stream-json --output-format stream-json --verbose --tools '' --setting-sources user --settings '{\"disableAllHooks\":true}' --strict-mcp-config --no-session-persistence", pasta, { l ->
                (runCatching { Json.parseToJsonElement(l) }.getOrNull() as? JsonObject)?.takeIf { it.texto("type") == "control_response" }?.obj("response")?.takeIf { it.texto("request_id") == "uso" }?.let { r ->
                    if (r.texto("subtype") == "success") chegou.complete(r.obj("response") ?: JsonObject(emptyMap())) else r.texto("error").orEmpty().take(300).let { chegou.completeExceptionally(FalhaDita("Claude Code: $it", "claude_disse", it)) } }
            }) { chegou.completeExceptionally(FalhaDita("Claude Code closed ($it)", "fechou_motivo", "Claude Code", it)) }
            try {
                f.escreve(buildJsonObject { put("type", "control_request"); put("request_id", "uso"); putJsonObject("request") { put("subtype", "get_usage"); put("skip_behaviors", true) } })
                doPedido(withTimeoutOrNull(prazo) { chegou.await() } ?: throw FalhaDita("Claude Code did not answer in ${prazo / 1000}s", "demorou", "Claude Code", prazo / 1000), System.currentTimeMillis())
            } finally { withContext(NonCancellable) { f.fecha() } }
        }
    }
}

/**
 * O que este app gastou de uma conta: a do ChatGPT, ou cada uma das que se usam pelo OpenCode. A OpenAI não conta a um app quanto do plano já foi
 * (openai/codex#54219): isto é só a parte dele, em blocos de dez minutos, e a hora em que o limite volta, quando ela diz.
 */
class Medidor(private val arquivo: File) {
    class Parte(val pedidos: Int, val tokens: Long, val dolares: Double = 0.0)
    private val blocos = java.util.TreeMap<Long, LongArray>()
    /** O limite acabou: quando volta, ou 0 se não disseram. null: não se sabe de limite nenhum. */
    @Volatile var limite: Long? = null; private set
    init { runCatching { val o = Json.parseToJsonElement(arquivo.readText()).jsonObject; limite = (o["limite"] as? JsonPrimitive)?.longOrNull; o.obj("blocos")?.forEach { (k, v) -> blocos[k.toLong()] = v.jsonArray.map { it.jsonPrimitive.long }.toLongArray().copyOf(3) } } }

    @Synchronized fun anota(tokens: Long, agora: Long = System.currentTimeMillis(), dolares: Double = 0.0) { blocos.getOrPut(agora / BLOCO) { LongArray(3) }.let { it[0]++; it[1] += tokens; it[2] += Math.round(dolares * 1e6) }; limite = null; grava(agora) }
    @Synchronized fun acabou(volta: Long?, agora: Long = System.currentTimeMillis()) { limite = volta ?: 0; grava(agora) }
    @Synchronized fun ultimas(horas: Int, agora: Long = System.currentTimeMillis()): Parte { val l = blocos.tailMap((agora - horas * 3_600_000L) / BLOCO, false).values; return Parte(l.sumOf { it[0] }.toInt(), l.sumOf { it[1] }, l.sumOf { it[2] } / 1e6) }
    private fun grava(agora: Long) { blocos.headMap((agora - 31 * 24 * 3_600_000L) / BLOCO).clear(); runCatching { arquivo.parentFile?.mkdirs(); val novo = arquivo.resolveSibling(arquivo.name + ".novo"); novo.writeText(buildJsonObject { put("limite", limite); putJsonObject("blocos") { blocos.forEach { (k, v) -> putJsonArray("$k") { v.forEach { add(it) } } } } }.toString()); novo.renameTo(arquivo) } }
    private companion object { const val BLOCO = 600_000L }
}
