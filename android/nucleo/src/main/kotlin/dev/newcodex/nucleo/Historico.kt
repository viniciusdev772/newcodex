package dev.newcodex.nucleo

import java.io.File
import kotlinx.serialization.json.*

/** Um item da conversa, no formato da Responses API. O texto pronto (`cru`) é feito uma vez: a conversa vai inteira em cada chamada, e montá-la de novo custaria mais a cada passo. */
/** `em`: quando a mensagem foi dita. É da pessoa (/timestamps): fica no disco, no campo que a CLI usa, e nunca vai ao modelo. */
class Item(val json: JsonObject, val em: Long? = null) {
    /** O tamanho da conversa até aqui, como o servidor o contou nesta resposta, e por que modelo. Fica no disco: reabrir não perde o número. */
    @Volatile var soma: Pair<Int, String>? = null
    /** Quantos milhares de tokens restavam, dito ao modelo junto deste resultado. Fica guardado: reenviado, o começo da conversa precisa ser igual. */
    @Volatile var resta: Int? = null
    /** Voltou inteiro depois de uma compactação: o registro já o anotou. */
    @Volatile var visto = false
    @Volatile internal var noGpt = -1; @Volatile internal var noClaude = -1
    /** O que a ferramenta devolveu, como o modelo o lê. */
    val saida: JsonElement? get() = json["output"]?.let { o -> resta?.let { ClaudeDoPlano.comResta(o, it) } ?: o }
    /** Como vai para o disco. O que é nosso fica à parte de `json`, que é o que vai ao modelo. */
    internal fun paraDisco(agora: Long): String { val hora = em ?: if (tipo == "message" && (papel == "user" || papel == "assistant")) agora else null
        return if (hora == null && soma == null && resta == null && !visto) cru else JsonObject(json + buildMap { hora?.let { put("em", JsonPrimitive(it)) }; soma?.let { (n, de) -> put("soma", buildJsonArray { add(n); add(de) }) }; resta?.let { put("resta", JsonPrimitive(it)) }; if (visto) put("visto", JsonPrimitive(true)) }).toString() }
    val cru: String by lazy(LazyThreadSafetyMode.PUBLICATION) { json.toString() }
    val tipo get() = json.texto("type").orEmpty()
    val papel get() = json.texto("role").orEmpty()
    val nome get() = json.texto("name").orEmpty()
    val chamada get() = json.texto("call_id").orEmpty()
    /** Item que só este modelo entende (raciocínio do OpenRouter). */
    val de get() = json.texto("de")
    val ehChamada get() = tipo == "function_call" || tipo == "custom_tool_call"
    val bruto get() = json.texto(if (tipo == "custom_tool_call") "input" else "arguments").orEmpty()
    val texto get() = textoDe(json["content"] ?: json["output"])

    companion object {
        private val NOSSOS = setOf("em", "soma", "resta", "visto")
        internal fun doDisco(o: JsonObject): Item = if (o.keys.none { it in NOSSOS }) Item(o) else Item(JsonObject(o - NOSSOS), (o["em"] as? JsonPrimitive)?.longOrNull).apply {
            soma = (o["soma"] as? JsonArray)?.let { a -> (a.getOrNull(0) as? JsonPrimitive)?.intOrNull?.to(textoDe(a.getOrNull(1))) }; resta = o.inteiro("resta"); visto = o.sim("visto") }
        fun mensagem(papel: String, texto: String) = Item(buildJsonObject { put("type", "message"); put("role", papel); put("content", texto) })
        fun aviso(texto: String) = mensagem("developer", texto)
        fun saida(c: Item, saida: JsonElement) = Item(buildJsonObject { put("type", "${c.tipo}_output"); put("call_id", c.chamada); put("output", saida) })
    }
}

fun textoDe(e: JsonElement?): String = when (e) {
    is JsonPrimitive -> e.contentOrNull.orEmpty()
    is JsonArray -> e.mapNotNull { p ->
        val o = p.jsonObject
        o.texto("text") ?: o.texto("refusal") ?: when (o.texto("type")) { "input_image" -> "[image]"; "input_file" -> "[file ${o.texto("filename").orEmpty()}]"; else -> null }
    }.filter { it.isNotEmpty() }.joinToString("\n")
    else -> ""
}

internal fun transcreve(itens: List<Item>) = itens.mapNotNull { i ->
    when {
        i.tipo == "message" -> if (i.papel == "developer") null else "## ${if (i.papel == "user") "USER" else "ASSISTANT"}\n${i.texto}"
        i.ehChamada -> "## CALL ${i.nome} ${i.chamada}\n${i.bruto}"
        i.tipo.endsWith("_call_output") -> "## OUTPUT ${i.chamada}\n${i.texto}"
        else -> null
    }
}.joinToString("\n\n")

/**
 * A conversa. Só cresce: o cache do servidor depende disso, e só a compactação a troca. Cada item vai para o disco na hora, então fechar o
 * app no meio não perde nada. `geracao` muda quando ela é trocada.
 */
class Historico(private val arquivo: File?) {
    private val itens = ArrayList<Item>()
    val registro = Registro()
    var geracao = 0; private set
    val tamanho get() = itens.size
    operator fun get(i: Int) = itens[i]
    fun lista(): List<Item> = itens
    fun desde(i: Int): List<Item> = itens.subList(i, itens.size)

    init {
        // Uma linha cortada pela metade (o app morreu escrevendo) é a última, e só ela se perde.
        arquivo?.takeIf { it.isFile }?.forEachLine { l ->
            val o = try { Json.parseToJsonElement(l).jsonObject } catch (_: Exception) { return@forEachLine }
            o["registro"]?.let { registro.recebe(it.jsonObject) } ?: poe(Item.doDisco(o))
        }
        // Sem a quebra no fim dela, o próximo item colaria ali e se perderia também.
        arquivo?.takeIf { it.isFile && it.length() > 0 }?.let { f -> if (java.io.RandomAccessFile(f, "r").use { it.seek(f.length() - 1); it.read() } != '\n'.code) f.appendText("\n") }
        // E uma chamada que ficou sem resposta faria o servidor recusar a conversa inteira.
        val respondidas = itens.filter { it.tipo.endsWith("_call_output") }.mapTo(HashSet()) { it.chamada }
        guarda(itens.filter { it.ehChamada && it.chamada !in respondidas }.map { Item.saida(it, JsonPrimitive("Interrupted: the app was closed before this finished. Check the current state before repeating it.")) })
    }

    private fun poe(i: Item) { synchronized(itens) { itens += i }; registro.anota(i) }
    /** Uma cópia, para quem lê de outra thread enquanto o agente trabalha. */
    fun copia(de: Int = 0): List<Item> = synchronized(itens) { if (de >= itens.size) emptyList() else ArrayList(itens.subList(de, itens.size)) }
    /** A última contagem do servidor que ainda está aqui. */
    internal fun ultimaSoma(): Contado? = synchronized(itens) { val i = itens.indexOfLast { it.soma != null }; if (i < 0) null else itens[i].soma!!.let { (n, de) -> Contado(n, de, i + 1) } }

    fun guarda(novos: List<Item>) {
        if (novos.isEmpty()) return
        val agora = System.currentTimeMillis()
        arquivo?.let { it.parentFile.mkdirs(); it.appendText(novos.joinToString("") { i -> i.paraDisco(agora) + "\n" }) }
        novos.forEach(::poe)
    }
    fun guarda(vararg novos: Item) = guarda(novos.asList())

    /** Depois da compactação: o registro continua, e os itens começam de novo. */
    fun troca(novos: List<Item>) {
        geracao++
        synchronized(itens) { itens.clear() }
        arquivo?.let { f ->
            f.parentFile.mkdirs()
            val tmp = File(f.path + ".tmp").apply { writeText(buildJsonObject { put("registro", registro.paraJson()) }.toString() + "\n") }
            java.nio.file.Files.move(tmp.toPath(), f.toPath(), java.nio.file.StandardCopyOption.REPLACE_EXISTING)
        }
        guarda(novos)
    }
}
