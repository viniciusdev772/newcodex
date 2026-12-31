package dev.newcodex.nucleo

import java.io.File
import java.util.concurrent.ConcurrentHashMap
import kotlinx.serialization.json.*

/**
 * As conversas de todos os projetos, como a gaveta as mostra. Uma conversa é `conversas/<projeto>/<id>.jsonl`; o nome que a pessoa deu e o que
 * ela fixou ficam num arquivo à parte, porque a conversa só cresce. Tudo aqui usa o disco.
 */
class Estante(private val conversas: File, private val arquivo: File, /** Onde gravar. O app passa uma fila só, fora da thread principal. */ private val grava: (() -> Unit) -> Unit = { it() }) {
    class Conversa(val projeto: String, val id: String, val arquivo: File, val titulo: String, val quando: Long, val fixa: Boolean) { val chave get() = "$projeto/$id" }
    /** `solta`: uma conversa sem projeto. Ela tem uma pasta só dela, e vira projeto sozinha no dia em que houver um arquivo ali. */
    class Grupo(val projeto: String, val nome: String, val solta: Boolean, val fixo: Boolean, val quando: Long, val conversas: List<Conversa>)
    class Achado(val conversa: Conversa, /** Vazio: foi o título. */ val trecho: String)

    private val nomes = LinkedHashMap<String, String>()
    private val fixos = LinkedHashSet<String>() // "projeto" ou "projeto/id"
    private val soltas = LinkedHashSet<String>()
    private val titulos = ConcurrentHashMap<String, String>() // o começo de uma conversa não muda: lido uma vez
    init {
        runCatching { Json.parseToJsonElement(arquivo.readText()).jsonObject }.getOrNull()?.let { o ->
            (o["nomes"] as? JsonObject)?.forEach { (k, v) -> (v as? JsonPrimitive)?.contentOrNull?.let { nomes[k] = it } }
            (o["fixos"] as? JsonArray)?.forEach { v -> (v as? JsonPrimitive)?.contentOrNull?.let { fixos += it } }
            (o["soltas"] as? JsonArray)?.forEach { v -> (v as? JsonPrimitive)?.contentOrNull?.let { soltas += it } }
        }
    }
    private fun grava() {
        val t = buildJsonObject { putJsonObject("nomes") { nomes.forEach { (k, v) -> put(k, v) } }; putJsonArray("fixos") { fixos.forEach { add(it) } }; putJsonArray("soltas") { soltas.forEach { add(it) } } }.toString()
        grava { arquivo.parentFile?.mkdirs(); val novo = arquivo.resolveSibling(arquivo.name + ".novo"); novo.writeText(t); if (!novo.renameTo(arquivo)) { arquivo.writeText(t); novo.delete() } } // nunca pela metade
    }

    fun arquivoDe(projeto: String, id: String) = conversas.resolve(projeto).resolve("$id.jsonl")
    @Synchronized fun titulo(projeto: String, id: String): String? { val k = "$projeto/$id"; return nomes[k] ?: titulos[k] ?: runCatching { comeco(arquivoDe(projeto, id)) }.getOrNull()?.also { titulos[k] = it } }

    /** `projetos`: o nome e quando a pasta mudou. Fixos primeiro, depois o de atividade mais recente; dentro de cada um, a mesma ordem. */
    fun le(projetos: Map<String, Long>): List<Grupo> = projetos.map { (p, pasta) ->
        val l = conversas.resolve(p).listFiles { f -> f.name.endsWith(".jsonl") }.orEmpty().mapNotNull { f -> val id = f.name.removeSuffix(".jsonl"); titulo(p, id)?.let { Conversa(p, id, f, it, f.lastModified(), fixo("$p/$id")) } }
        Grupo(p, nomeDe(p), ehSolta(p), fixo(p), maxOf(pasta, l.maxOfOrNull { it.quando } ?: 0), l.sortedWith(compareByDescending<Conversa> { it.fixa }.thenByDescending { it.quando }))
    }.sortedWith(compareByDescending<Grupo> { it.fixo }.thenByDescending { it.quando })

    @Synchronized private fun fixo(k: String) = k in fixos
    /** O nome que a pessoa deu ao projeto, ou o da pasta. A pasta nunca muda de nome: há caminhos dela gravados na conversa. */
    @Synchronized fun nomeDe(projeto: String) = nomes[projeto] ?: projeto
    /** `id` null: o projeto. */
    @Synchronized fun renomeia(projeto: String, id: String?, nome: String) { val k = if (id == null) projeto else "$projeto/$id"; val n = nome.trim().replace('\n', ' ').take(80); if (n.isEmpty()) nomes -= k else nomes[k] = n; grava() }
    @Synchronized fun ehSolta(projeto: String) = projeto in soltas
    @Synchronized fun solta(projeto: String) { if (soltas.add(projeto)) grava() }
    /** Já tem arquivos: é um projeto. */
    @Synchronized fun firma(projeto: String) { if (soltas.remove(projeto)) grava() }
    @Synchronized fun fixa(projeto: String, id: String? = null) { val k = if (id == null) projeto else "$projeto/$id"; if (!fixos.remove(k)) fixos += k; grava() }
    @Synchronized fun apaga(projeto: String, id: String) { arquivoDe(projeto, id).delete(); esquece { it == "$projeto/$id" } }
    /** O projeto foi apagado: um novo com o mesmo nome não herda nada. */
    @Synchronized fun esquece(projeto: String) = esquece { it == projeto || it.startsWith("$projeto/") }
    private fun esquece(qual: (String) -> Boolean) { nomes.keys.removeAll(qual); fixos.removeAll(qual); soltas.removeAll(qual); titulos.keys.removeAll(qual); grava() }

    /** Pelos títulos e pelo que foi dito dos dois lados. Os títulos vêm primeiro. */
    fun procura(grupos: List<Grupo>, texto: String, maximo: Int = 40, parou: () -> Boolean = { false }): List<Achado> {
        val t = texto.trim(); if (t.isEmpty()) return emptyList()
        val todas = grupos.flatMap { it.conversas }.sortedByDescending { it.quando }
        val s = ArrayList<Achado>(); val (pelo, resto) = todas.partition { it.titulo.contains(t, true) || it.projeto.contains(t, true) }
        pelo.take(maximo).mapTo(s) { Achado(it, "") }
        for (c in resto) { if (s.size >= maximo || parou()) break; runCatching { trecho(c.arquivo, t) }.getOrNull()?.let { s += Achado(c, it) } }
        return s
    }
    private fun trecho(f: File, t: String): String? = f.useLines { l ->
        l.filter { it.length < GRANDE && it.contains("\"message\"") }.firstNotNullOfOrNull { linha ->
            val i = runCatching { Item(Json.parseToJsonElement(linha).jsonObject) }.getOrNull()?.takeIf { it.tipo == "message" && it.papel != "developer" } ?: return@firstNotNullOfOrNull null
            val x = i.texto; val a = x.indexOf(t, ignoreCase = true); if (a < 0) null else (if (a > 30) "…" else "") + x.substring(maxOf(0, a - 30), minOf(x.length, a + 90)).replace('\n', ' ')
        }
    }

    companion object {
        private const val GRANDE = 400_000 // letras numa linha: é imagem ou arquivo, não conversa
        /** Um nome de pasta tirado do pedido: "Crie um jogo de pular!" vira "crie-um-jogo-de-pular". */
        fun pastaPara(pedido: String): String = java.text.Normalizer.normalize(pedido, java.text.Normalizer.Form.NFD).lowercase().map { if (it in 'a'..'z' || it in '0'..'9') it else if (Character.getType(it) == Character.NON_SPACING_MARK.toInt()) '\u0000' else ' ' }.filter { it != '\u0000' }.joinToString("")
            .split(' ').filter { it.isNotEmpty() }.take(5).joinToString("-").take(40).trim('-').ifEmpty { "conversa" }
        /** O começo do primeiro pedido. Lê só o começo do arquivo. */
        fun comeco(arquivo: File): String? = arquivo.useLines { l ->
            l.take(12).mapNotNull { runCatching { Json.parseToJsonElement(it).jsonObject }.getOrNull() }.firstNotNullOfOrNull { o ->
                if (o.texto("role") == "user") textoDe(o["content"]).takeIf { !it.startsWith(DE_HOOK) } else (o["registro"] as? JsonObject)?.get("pedidos")?.jsonArray?.firstOrNull()?.jsonPrimitive?.content
            }
        }?.lineSequence()?.firstOrNull { it.isNotBlank() }?.trim()?.take(80)
    }
}
