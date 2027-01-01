package dev.newcodex.nucleo

import java.io.File
import kotlin.math.ceil
import kotlinx.serialization.json.*

/** Um item da conversa, no formato da Responses API. O texto pronto (`cru`) é feito uma vez: a conversa vai inteira em cada chamada, e montá-la de novo custaria mais a cada passo. */
/** `em`: quando a mensagem foi dita. É da pessoa (/timestamps): fica no disco, no campo que a CLI usa, e nunca vai ao modelo. */
class Item(val json: JsonObject, val em: Long? = null) {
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

/** Estimativa folgada de tokens do que o servidor ainda não contou. */
internal fun estima(i: Item): Int {
    val o = i.json
    val c = o["content"] ?: o["output"] ?: o["arguments"] ?: o["input"] ?: return 8
    return ceil(when (c) {
        is JsonArray -> c.sumOf { p -> when (p.jsonObject.texto("type")) { "input_image" -> 2500.0; "input_file" -> minOf(150_000.0, (p.jsonObject.texto("file_data")?.length ?: 0) / 40.0); else -> p.jsonObject.texto("text").orEmpty().length / 3.3 } }
        is JsonPrimitive -> c.content.length / 3.3 + 8
        else -> c.toString().length / 3.3 + 8
    }).toInt()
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
            o["registro"]?.let { registro.recebe(it.jsonObject) } ?: poe(if ("em" in o) Item(JsonObject(o - "em"), (o["em"] as? JsonPrimitive)?.longOrNull) else Item(o))
        }
        // Sem a quebra no fim dela, o próximo item colaria ali e se perderia também.
        arquivo?.takeIf { it.isFile && it.length() > 0 }?.let { f -> if (java.io.RandomAccessFile(f, "r").use { it.seek(f.length() - 1); it.read() } != '\n'.code) f.appendText("\n") }
        // E uma chamada que ficou sem resposta faria o servidor recusar a conversa inteira.
        val respondidas = itens.filter { it.tipo.endsWith("_call_output") }.mapTo(HashSet()) { it.chamada }
        guarda(itens.filter { it.ehChamada && it.chamada !in respondidas }.map { Item.saida(it, JsonPrimitive("Interrupted: the app was closed before this finished. Check the current state before repeating it.")) })
    }

    private fun poe(i: Item) { itens += i; registro.anota(i) }

    fun guarda(novos: List<Item>) {
        if (novos.isEmpty()) return
        val agora = System.currentTimeMillis()
        arquivo?.let { it.parentFile.mkdirs(); it.appendText(novos.joinToString("") { i -> (if (i.tipo == "message" && (i.papel == "user" || i.papel == "assistant")) JsonObject(i.json + ("em" to JsonPrimitive(i.em ?: agora))).toString() else i.cru) + "\n" }) }
        novos.forEach(::poe)
    }
    fun guarda(vararg novos: Item) = guarda(novos.asList())

    /** Depois da compactação: o registro continua, e os itens começam de novo. */
    fun troca(novos: List<Item>) {
        geracao++
        itens.clear()
        arquivo?.let { f ->
            f.parentFile.mkdirs()
            val tmp = File(f.path + ".tmp").apply { writeText(buildJsonObject { put("registro", registro.paraJson()) }.toString() + "\n") }
            java.nio.file.Files.move(tmp.toPath(), f.toPath(), java.nio.file.StandardCopyOption.REPLACE_EXISTING)
        }
        guarda(novos)
    }
}
