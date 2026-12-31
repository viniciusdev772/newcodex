package dev.newcodex.nucleo

import com.google.re2j.Pattern
import com.google.re2j.PatternSyntaxException
import java.io.File
import kotlinx.coroutines.*

/**
 * Procura nos arquivos, usando todos os núcleos. RE2 em vez de java.util.regex: o padrão vem do modelo, e no Android uma expressão que
 * retrocede sem fim não dá para interromper. Aqui o tempo é sempre proporcional ao texto.
 */
object Busca {
    private const val GRANDE = 2_000_000L
    private const val LOTE = 48
    private val ESPECIAIS = "\\^$.|?*+()[]{}".toSet()

    class Pedido(val padrao: String, val arquivos: List<String>, val semCaixa: Boolean = false, val contexto: Int = 0, val maximo: Int = 200, val qualquerTamanho: Boolean = false)

    suspend fun procura(raiz: File, p: Pedido): String = coroutineScope {
        val re = try { Pattern.compile(p.padrao, if (p.semCaixa) Pattern.CASE_INSENSITIVE else 0) } catch (e: PatternSyntaxException) { throw IllegalArgumentException("invalid pattern: ${e.message}. This is RE2: no lookaround or backreferences") }
        // Texto sem nada de especial: quase todo arquivo é descartado por um indexOf, sem separar as linhas.
        val literal = p.padrao.takeIf { t -> t.isNotEmpty() && !p.semCaixa && t.none { it in ESPECIAIS } }
        val saida = StringBuilder()
        var achados = 0
        for (lote in p.arquivos.chunked(LOTE)) {
            val feitos = lote.map { f -> async(Dispatchers.IO) { ensureActive(); noArquivo(raiz, f, re, literal, p) } }.awaitAll()
            for (linhas in feitos.filterNotNull()) for (trecho in linhas) {
                saida.append(trecho).append('\n')
                if (++achados >= p.maximo) return@coroutineScope "$saida[stopped at ${p.maximo} matches; narrow the search]"
            }
        }
        saida.removeSuffix("\n").toString().ifEmpty { "No matches." }
    }

    /** Um trecho por achado; o contexto de vizinhos não se repete. */
    private fun noArquivo(raiz: File, nome: String, re: Pattern, literal: String?, p: Pedido): List<String>? {
        val f = raiz.resolve(nome)
        val bytes = try { if (!f.isFile || (f.length() > GRANDE && !p.qualquerTamanho)) return null else f.readBytes() } catch (_: java.io.IOException) { return null }
        for (i in 0 until minOf(bytes.size, 8000)) if (bytes[i] == 0.toByte()) return null // binário, como o Git decide
        val texto = bytes.decodeToString()
        if (literal != null && literal !in texto) return null
        val linhas = texto.split('\n').map { it.removeSuffix("\r") }
        val casa = { l: String -> if (literal != null) l.indexOf(literal) else re.matcher(l).let { if (it.find()) it.start() else -1 } }
        val saida = ArrayList<String>()
        val contexto = p.contexto.coerceIn(0, 10)
        var ate = -1
        for ((i, linha) in linhas.withIndex()) {
            if (casa(linha) < 0) continue
            val de = maxOf(ate + 1, i - contexto)
            val pedaco = StringBuilder()
            if (contexto > 0 && ate >= 0 && de > ate + 1) pedaco.append("--\n")
            ate = maxOf(ate, minOf(linhas.size - 1, i + contexto))
            for (k in de..ate) {
                val em = casa(linhas[k])
                val ini = if (em > 200) em - 100 else 0
                if (k > de) pedaco.append('\n')
                pedaco.append(nome).append(':').append(k + 1).append(if (em >= 0) ":" else "-").append(' ').append(if (ini > 0) "…" else "").append(linhas[k].drop(ini).take(300))
            }
            if (pedaco.isNotEmpty()) saida += pedaco.toString()
            if (saida.size >= p.maximo) break
        }
        return saida
    }
}
