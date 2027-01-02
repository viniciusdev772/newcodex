package dev.newcodex.nucleo

import java.security.MessageDigest
import kotlinx.serialization.json.*

/** Uma ferramenta de um servidor MCP. `espaco`: "mcp_" e o nome do servidor. */
class DeFora(val espaco: String, val sobre: String, val nome: String, val descricao: String, val esquema: JsonObject)

/** As ferramentas de uma sessão, no formato de cada provedor. A ordem é sempre a mesma: elas fazem parte do cache. `so`: apenas estas das nossas. */
class Caixa(val so: Set<String>? = null, val extras: List<DeFora> = emptyList(), private val adia: Boolean = false) {
    private companion object {
        const val ADIAR_ACIMA = 6000 // letras de ferramentas MCP que ainda vale mandar inteiras em toda chamada
        val HASH: (String) -> String = { t -> MessageDigest.getInstance("SHA-256").digest(t.encodeToByteArray()).joinToString("") { "%02x".format(it) }.take(8) }
        /** Fora da OpenAI não há grupos: o nome leva o do servidor. */
        fun plano(e: DeFora) = "${e.espaco}__${e.nome}".let { if (it.length <= 64) it else "${it.take(55)}_${HASH(it)}" }
        /** A Anthropic exige um objeto no topo do esquema. */
        fun esquema(s: JsonObject): JsonObject {
            val opcoes = listOf("oneOf", "anyOf", "allOf").flatMap { (s[it] as? JsonArray).orEmpty() }.mapNotNull { it as? JsonObject }
            if (s.texto("type") == "object" && opcoes.isEmpty()) return s
            return JsonObject(s.filterKeys { it !in setOf("oneOf", "anyOf", "allOf") } + ("type" to JsonPrimitive("object")) + ("properties" to JsonObject(opcoes.flatMap { (it.obj("properties") ?: emptyMap()).entries }.associate { it.key to it.value } + (s.obj("properties") ?: emptyMap()))))
        }
    }
    private val grandes = extras.sumOf { it.descricao.length + it.esquema.toString().length } > ADIAR_ACIMA
    private val nossas = so?.isEmpty() != true

    /** Para o ChatGPT: por grupos, e o MCP grande atrás da busca, que só custa quando usada. */
    val chatGpt: String by lazy {
        (listOfNotNull(if (nossas) Dados.ferramentasPara(false, so, adia) else null) + extras.groupBy { it.espaco }.map { (n, l) -> buildJsonObject {
            put("type", "namespace"); put("name", n); put("description", l.first().sobre)
            putJsonArray("tools") { for (e in l) addJsonObject { put("type", "function"); put("name", e.nome); put("description", e.descricao); put("strict", false); put("parameters", e.esquema); if (grandes && adia) put("defer_loading", true) } }
        }.toString() } + (if (adia && nossas && (grandes || so == null || so.any { it in Dados.raras })) listOf("{\"type\":\"tool_search\"}") else emptyList())).joinToString(",")
    }
    val openRouter: String by lazy {
        (listOfNotNull(if (nossas) Dados.ferramentasPara(true, so).ifEmpty { null } else null) + extras.map { e -> buildJsonObject { put("type", "function"); put("name", plano(e)); put("description", e.descricao); put("strict", false); put("parameters", e.esquema) }.toString() }).joinToString(",")
    }
    /** Para o Claude Code, por MCP. As que não levam `alwaysLoad` ficam atrás da busca dele. */
    val paraMcp: JsonArray by lazy { buildJsonArray {
        fun uma(nome: String, descricao: String, e: JsonObject, le: Boolean, sempre: Boolean) = addJsonObject { put("name", nome); put("description", descricao); put("inputSchema", esquema(e)); putJsonObject("annotations") { put("readOnlyHint", le) }; putJsonObject("_meta") { put("anthropic/maxResultSizeChars", 500_000); if (sempre) put("anthropic/alwaysLoad", true) } }
        if (nossas) for (t in Dados.planas(so)) { val n = t.texto("name")!!; uma(n, t.texto("description").orEmpty(), t.obj("parameters")!!, Dados.ferramentas[n]?.le == true, n !in Dados.raras) }
        for (e in extras) uma(plano(e), e.descricao, e.esquema, false, !grandes)
    } }

    /** O que pesa em toda chamada a este modelo. Para o ChatGPT, as que ficam atrás da busca só pesam quando são usadas. */
    private val peso = java.util.concurrent.ConcurrentHashMap<String, Int>()
    fun peso(m: Modelo): Int = peso.getOrPut(Estima.contador(m.slug)) { Estima.ferramentas(if (m.doChatGpt) (Json.parseToJsonElement("[$chatGpt]") as JsonArray).map { e -> (e as? JsonObject)?.let { o -> (o["tools"] as? JsonArray)?.let { l -> JsonObject(o + ("tools" to JsonArray(l.filter { (it as? JsonObject)?.sim("defer_loading") != true }))) } } ?: e }.let(::JsonArray).toString() else if (m.doOpenRouter) openRouter else paraMcp.toString(), m.slug) }

    fun deFora(espaco: String?, nome: String) = extras.firstOrNull { it.espaco == espaco && it.nome == nome }

    /** Uma chamada que veio com o nome plano, como o laço a guarda. */
    fun comoChamada(nome: String, args: JsonObject, id: String): JsonObject {
        val livre = Dados.ferramentas[nome]?.livre; val e = extras.firstOrNull { plano(it) == nome }
        return buildJsonObject {
            put("type", if (livre != null) "custom_tool_call" else "function_call"); put("call_id", id)
            if (e != null) { put("name", e.nome); put("namespace", e.espaco) } else { put("name", nome); if (nome in Dados.ferramentas) put("namespace", "workspace") }
            if (livre != null) put("input", args.texto(livre).orEmpty()) else put("arguments", args.toString())
        }
    }
    /** O contrário: o nome plano de uma chamada guardada. */
    fun nomePlano(i: Item): String = i.json.texto("namespace")?.takeIf { it.startsWith("mcp_") }?.let { plano(DeFora(it, "", i.nome, "", JsonObject(emptyMap()))) } ?: i.nome
}
