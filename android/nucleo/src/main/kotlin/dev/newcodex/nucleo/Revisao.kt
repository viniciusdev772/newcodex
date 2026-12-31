package dev.newcodex.nucleo

import kotlinx.serialization.json.*

class SemMudancas : IllegalArgumentException("there are no changes to review")

/** O que um revisor entrega: os campos são conferidos, e não o que o texto diz. É a parte dos achados de src/agente/revisores.mjs. */
internal class Revisao(private val mudados: Set<String>) {
    class Achado(val arquivo: String, val linha: Int, val fim: Int, val gravidade: String, val problema: String, val cenario: String, val conserto: String?)
    var achados: List<Achado>? = null; private set

    /** O erro volta ao revisor, que conserta e chama de novo. */
    fun recebe(l: JsonArray, projeto: Projeto): String {
        require(l.size <= 30) { "at most 30 findings: keep the most serious" }
        achados = l.mapIndexed { i, e ->
            fun falha(m: String): Nothing = throw IllegalArgumentException("finding ${i + 1}: $m. Nothing was recorded; send the whole list again")
            val o = e as? JsonObject ?: falha("must be an object")
            fun t(k: String) = (o[k] as? JsonPrimitive)?.contentOrNull?.let { limpa(it).trim().take(2000) }?.takeIf { it.isNotEmpty() }
            val arquivo = (t("file") ?: falha("\"file\" is empty")).replace('\\', '/').removePrefix("./"); val problema = t("problem") ?: falha("\"problem\" is empty"); val cenario = t("scenario") ?: falha("\"scenario\" is empty")
            val gravidade = t("severity")?.takeIf { it in GRAVIDADES } ?: falha("\"severity\" must be ${GRAVIDADES.joinToString()}")
            val linha = o.inteiro("line")?.takeIf { it > 0 } ?: falha("\"line\" must be a line number, from 1"); val fim = o.inteiro("end_line") ?: linha; if (fim < linha) falha("\"end_line\" must not be before \"line\"")
            val f = projeto.arquivo(arquivo)
            if (arquivo !in mudados && !(projeto.dentro(arquivo) && f.isFile)) falha("there is no file \"$arquivo\" in the project or in the change; use a path relative to the project")
            if (f.isFile) { val n = f.useLines { it.count() } + 1; if (linha > n) falha("$arquivo has $n lines, not $linha") }
            Achado(arquivo, linha, fim, gravidade, problema, cenario, t("fix"))
        }
        return "Recorded: ${achados!!.size}. Your review is done; end with one line."
    }

    companion object {
        private val GRAVIDADES = listOf("critical", "high", "medium", "low")
        private const val PERTO = 2 // linhas: dois modelos raramente apontam exatamente a mesma
        /** Junta os que caem nas mesmas linhas do mesmo arquivo; cada modelo fica com o que disse. O mais grave primeiro. */
        fun junta(porModelo: Map<String, List<Achado>>): List<JsonObject> {
            class Grupo(val arquivo: String, val linha: Int, var fim: Int, val ditos: ArrayList<Pair<String, Achado>>)
            val grupos = ArrayList<Grupo>()
            for ((m, a) in porModelo.flatMap { (m, l) -> l.map { m to it } }.sortedWith(compareBy({ it.second.arquivo }, { it.second.linha }))) {
                val g = grupos.lastOrNull()
                // Dois do mesmo modelo são dois problemas, mesmo na mesma linha.
                if (g != null && g.arquivo == a.arquivo && a.linha <= g.fim + PERTO && g.ditos.none { it.first == m }) { g.fim = maxOf(g.fim, a.fim); g.ditos += m to a } else grupos += Grupo(a.arquivo, a.linha, a.fim, arrayListOf(m to a))
            }
            return grupos.sortedWith(compareBy<Grupo> { g -> g.ditos.minOf { GRAVIDADES.indexOf(it.second.gravidade) } }.thenByDescending { it.ditos.size }).mapIndexed { i, g -> buildJsonObject {
                put("n", i + 1); put("file", g.arquivo); put("lines", if (g.fim > g.linha) "${g.linha}-${g.fim}" else "${g.linha}")
                putJsonArray("claims") { for ((m, a) in g.ditos) addJsonObject { put("model", m); put("severity", a.gravidade); put("problem", a.problema); put("scenario", a.cenario); a.conserto?.let { put("fix", it) } } }
            } }
        }
    }
}
