package dev.newcodex.nucleo

import kotlinx.serialization.json.*

/** O que o build tirou de src/ (exporta.mjs): prompts, ferramentas e a lista de comandos perigosos. */
object Dados {
    class Ferramenta(val le: Boolean, val edita: Boolean, val livre: String?, val obrigatorios: List<String>, val tipos: Map<String, String>)

    private val raiz = Json.parseToJsonElement(Dados::class.java.getResourceAsStream("/dados.json")!!.readBytes().decodeToString()).jsonObject
    private fun t(nome: String) = raiz.getValue(nome).jsonPrimitive.content

    val versao = t("versao")
    val nucleo = t("nucleo")
    val perfil = t("perfil")
    val resumir = t("resumir")
    val codigoVale = t("codigoVale")
    val modo = t("modo")
    val planejar = t("planejar")
    val implementar = t("implementar")
    val revisar = t("revisar")
    val explicar = t("explicar")
    val iniciar = t("iniciar")
    val agente = t("agente")
    val memoria = t("memoria")
    val skills = t("skills")
    val lider = t("lider")
    internal val conferir = t("conferir")
    internal val fechaObjetivo = t("fechaObjetivo")
    internal val pausaObjetivo = t("pausaObjetivo")
    internal val comandoLento = t("comandoLento")
    internal fun abreObjetivo(texto: String) = t("objetivo") + texto
    internal val marcaObjetivo = t("objetivo").lineSequence().first() + "\n"
    internal val aconselhar = t("aconselhar")
    internal val revisor = t("revisor")
    internal val cobrarRevisor = t("cobrarRevisor")
    internal val conferirRevisao = t("conferirRevisao")
    internal val credencial = t("credencial")
    internal val aprender = t("aprender")
    internal val sugerir = t("sugerir")
    internal val proporRegra = t("proporRegra")
    internal fun escolha(qual: String) = raiz.getValue("escolha").jsonObject.getValue(qual).jsonPrimitive.content
    internal fun avisoDeRecusa(linhas: String) = t("recusa").replace("- \u0000", linhas)
    internal fun anthropic(qual: String) = raiz.getValue("anthropic").jsonObject.getValue(qual).jsonPrimitive.content
    /** Dólares por milhão de tokens: entrada, saída e cache lido. */
    internal val precosDaAnthropic: Map<String, Triple<Double, Double, Double>> by lazy { raiz.getValue("anthropic").jsonObject.getValue("modelos").jsonObject.mapValues { (_, v) -> val (e, s, l) = listOf("entrada", "saida", "lido").map { v.jsonObject.getValue(it).jsonPrimitive.double }; Triple(e, s, l) } }
    /** O que lê quem compara as tentativas do /best. */
    val julgar = t("julgar")
    private val debate = raiz.getValue("debate").jsonObject
    private fun d(nome: String) = debate.getValue(nome).jsonPrimitive.content
    internal val rodadasDoDebate get() = debate.getValue("rodadas").jsonPrimitive.int
    internal fun regrasDoDebate(nome: String, outros: List<String>) = d("regras").replace("\u0000", nome).replace("\u0001", outros.joinToString(" and ") { "\"$it\"" })
    internal fun concluiDebate(falas: List<Pair<String, String>>, acordo: Boolean) = d(if (acordo) "acordo" else "aberto") + falas.joinToString("") { (n, t) -> "\n\n## $n\n$t" } + "\n\n" + d("concluir")
    internal val marcaDeTarefas = t("tarefas").substringBefore(']') + "]"
    internal fun avisoDeTarefas(linhas: String) = t("tarefas").replace("\u0000", linhas)
    private val jogo = raiz.getValue("jogo").jsonObject
    private fun j(nome: String) = jogo.getValue(nome).jsonPrimitive.content
    internal val tituloDoJogo = j("titulo"); internal val jogoDesligado = j("desligado")
    internal val guiaDoJogo: Map<String, String> get() = jogo.getValue("guia").jsonObject.mapValues { it.value.jsonPrimitive.content }
    internal fun ondeDoGuia(pasta: String) = j("onde").replace("\u0000", pasta)
    internal fun pedeJogar(arquivos: Collection<String>, jogou: Boolean) = j(if (jogou) "jogou" else "naoJogou").replace("\u0000", arquivos.take(10).joinToString(", ") + if (arquivos.size > 10) " and ${arquivos.size - 10} more" else "")
    /** O texto do modo Game Dev: o de quem lidera, o de um agente que constrói ou o de um que só lê; e o da família do modelo. */
    internal fun textoDoJogo(a: Ajudante?, slug: String) = if (a != null && !a.implementa) j("explora") else jogo.getValue(if (a == null) "lider" else "constroi").jsonObject.getValue(if ("claude-" in slug) "claude" else "gpt").jsonPrimitive.content
    val perfis: Map<String, String> = raiz.getValue("perfis").jsonObject.mapValues { it.value.jsonPrimitive.content }

    /** As ferramentas já em texto, como vão na requisição: são iguais em toda chamada, e montá-las de novo seria trabalho à toa. */
    private val prontas = java.util.concurrent.ConcurrentHashMap<Triple<Boolean, Set<String>?, Boolean>, String>()
    /** `so`: apenas estas (um explorador não vê as que mudam algo); null, todas. */
    fun ferramentasPara(openRouter: Boolean, so: Set<String>?, adia: Boolean = false): String = prontas.getOrPut(Triple(openRouter, so, adia)) {
        val deste = { e: JsonElement -> so == null || e.jsonObject.getValue("name").jsonPrimitive.content in so }
        if (openRouter) raiz.getValue("openrouter").jsonArray.filter(deste).joinToString(",")
        else (listOf(raiz.getValue("chatgpt").jsonObject to false) + raiz.getValue("raras").jsonArray.map { it.jsonObject to adia }).mapNotNull { (c, busca) ->
            val l = c.getValue("tools").jsonArray.filter(deste).map { if (busca) JsonObject(it.jsonObject + ("defer_loading" to JsonPrimitive(true))) else it }
            if (l.isEmpty()) null else JsonObject(c + ("tools" to JsonArray(l))).toString()
        }.joinToString(",")
    }
    /** As que ficam atrás de uma busca. */
    val raras: Set<String> by lazy { raiz.getValue("raras").jsonArray.flatMap { g -> g.jsonObject.getValue("tools").jsonArray.map { it.jsonObject.getValue("name").jsonPrimitive.content } }.toSet() }
    internal fun planas(so: Set<String>?): List<JsonObject> = raiz.getValue("openrouter").jsonArray.map { it.jsonObject }.filter { so == null || it.texto("name") in so }
    /** O prompt sem as linhas que mandam usar uma ferramenta que não está em `so`. */
    fun nucleoCom(so: Set<String>?): String = if (so == null) nucleo else (ferramentas.keys - so).let { fora -> nucleo.lineSequence().filter { l -> fora.none { it in l } }.joinToString("\n") }

    val ferramentas: Map<String, Ferramenta> = raiz.getValue("ferramentas").jsonObject.mapValues { (_, v) ->
        val o = v.jsonObject
        Ferramenta(o.getValue("le").jsonPrimitive.boolean, o.getValue("edita").jsonPrimitive.boolean, o["livre"]?.jsonPrimitive?.contentOrNull,
            o.getValue("obrigatorios").jsonArray.map { it.jsonPrimitive.content }, o.getValue("tipos").jsonObject.mapValues { it.value.jsonPrimitive.content })
    }

    private val perigos = raiz.getValue("perigos").jsonArray.map { p ->
        val o = p.jsonObject
        Regex(o.getValue("expressao").jsonPrimitive.content, buildSet {
            if (o.getValue("i").jsonPrimitive.boolean) add(RegexOption.IGNORE_CASE)
            if (o.getValue("m").jsonPrimitive.boolean) add(RegexOption.MULTILINE)
        })
    }

    /** A mesma lista do computador. É segurança, a única exceção a "sem palpite por regex", e só decide se a pessoa é perguntada. */
    fun perigoso(comando: String) = perigos.any { it.containsMatchIn(comando) }

    /** Perfil exato; senão, o mais novo da mesma família. Como perfilDe() de src/agente/prompts.mjs. */
    fun perfilDe(modelo: String): String {
        val slug = (if (modelo.startsWith("@opencode/")) modelo.substringAfterLast('/') else modelo).removePrefix("~").let { if (it.startsWith("openai/")) it.removePrefix("openai/") else modelo }
        val nome = when {
            slug in perfis -> slug
            slug.startsWith("gpt-5") -> "gpt-5.6"
            "claude-" in slug -> if ("sonnet" in slug) "claude-sonnet-5-6" else "claude-opus-5-6"
            else -> {
                val familia = listOf("astra", "sol", "terra", "luna").filter { it in slug }.minByOrNull { slug.indexOf(it) }
                perfis.keys.firstOrNull { familia != null && it.endsWith(familia) } ?: "gpt-6.3-astra"
            }
        }
        return "$perfil\n\n${perfis.getValue(nome)}"
    }
}

/** Tira escapes de terminal e caracteres de controle: um arquivo não pode esconder da pessoa o que ela vai aprovar. */
fun limpa(texto: String): String {
    val sem = if ('\u001b' in texto || '\u009b' in texto) ESCAPES.replace(texto, "") else texto
    return buildString(sem.length) {
        for ((i, c) in sem.withIndex()) when {
            c == '\r' && sem.getOrNull(i + 1) == '\n' -> {}
            c == '\t' || c == '\n' -> append(c)
            c < ' ' || c in '\u007f'..'\u009f' || c in '\u202a'..'\u202e' || c in '\u2066'..'\u2069' -> append('\ufffd')
            else -> append(c)
        }
    }
}
private val ESCAPES = Regex("[\\u001b\\u009b](?:\\][^\\u0007\\u001b]*(?:\\u0007|\\u001b\\\\)|[\\[\\]()#;?]*(?:\\d{1,4}(?:;\\d{0,4})*)?[\\dA-PR-TZcf-nq-uy=><~])")
