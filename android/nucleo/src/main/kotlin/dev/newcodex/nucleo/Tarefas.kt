package dev.newcodex.nucleo

/**
 * A lista de tarefas é dos dois: o agente a escreve com update_plan, e a pessoa acrescenta, risca e tira itens com /todo. O modelo manda a lista inteira a cada
 * vez e pode esquecer um item dela; o que a pessoa pôs volta até estar feito. É src/agente/tarefas.mjs.
 */
object Tarefas {
    enum class Verbo(internal val dito: String) { POE("added"), FEITO("marked as done"), TIRA("removed") }
    private val LINHA = Regex("^- (added|marked as done|removed): (.+)$", RegexOption.MULTILINE); private val ESPACOS = Regex("\\s+")
    private fun simples(s: String) = s.trim().lowercase().replace(ESPACOS, " ")
    private fun igual(a: String, b: String) = simples(a) == simples(b)

    /** A lista do modelo mais o que a pessoa pôs e ele deixou de fora. */
    fun comSeus(passos: List<Passo>, seus: List<String>) = passos + seus.filter { s -> passos.none { igual(it.step, s) } }.map { Passo(it, "pending") }

    fun muda(plano: List<Passo>?, seus: List<String>, mudancas: List<Pair<Verbo, String>>): Pair<List<Passo>?, List<String>> {
        var passos = plano.orEmpty(); var dela = seus
        for ((verbo, t) in mudancas) {
            dela = dela.filterNot { igual(it, t) }
            when (verbo) {
                Verbo.POE -> { if (passos.none { igual(it.step, t) && it.status != "completed" }) passos = passos.filterNot { igual(it.step, t) } + Passo(t, "pending"); dela = dela + t }
                Verbo.FEITO -> passos = passos.map { if (igual(it.step, t)) it.copy(status = "completed") else it }
                Verbo.TIRA -> passos = passos.filterNot { igual(it.step, t) }
            }
        }
        return passos.ifEmpty { null } to dela
    }

    /** O aviso que conta ao modelo. Fica no histórico, e é dele que o registro relê a lista. */
    fun aviso(mudancas: List<Pair<Verbo, String>>) = Dados.avisoDeTarefas(mudancas.joinToString("\n") { (v, t) -> "- ${v.dito}: ${t.replace(ESPACOS, " ")}" })
    fun em(t: String): List<Pair<Verbo, String>>? = if (!t.startsWith(Dados.marcaDeTarefas)) null else LINHA.findAll(t).map { m -> Verbo.entries.first { it.dito == m.groupValues[1] } to m.groupValues[2] }.toList()
}
