package dev.newcodex.nucleo

import kotlinx.serialization.json.*

/** Acompanha um pedido: o que se repete e se dá para encerrar. É o Vigia de src/agente/harness.mjs, sem adivinhar a intenção de ninguém: só fatos. */
class Vigia {
    private val vezes = HashMap<String, Pair<String, Int>>()
    private val cobrou = HashSet<String>()
    private val semTeste = LinkedHashSet<String>()
    var negou = false
    /** A pessoa mandou um recado com ele trabalhando. */
    var falou = false
    var travado = false; private set
    /** O que a última cobrança pediu, para a tela: "resposta", "plano", "conferir", "ligado". */
    val motivos = ArrayList<String>()

    companion object {
        private val SO_TEXTO = setOf("md", "txt", "rst", "adoc", "png", "jpg", "jpeg", "webp", "gif", "svg") // não há teste a rodar
        fun soFaltaUm(p: List<Passo>?) = p.orEmpty().filter { it.status != "completed" }.let { it.size == 1 && it[0].status == "in_progress" }
    }

    /** Registra uma chamada concluída e devolve um aviso para o modelo, se for o caso. */
    /** `solta`: veio de dentro de um run_program, onde repetir é o normal. */
    fun registra(nome: String, bruto: String, caminhos: List<String>, saida: String, falhou: Boolean, solta: Boolean = false): String {
        val chave = "$nome\u0000$bruto"
        val n = vezes[chave]?.takeIf { it.first == saida && nome != "wait_agents" }?.let { it.second + 1 } ?: 1 // esperar o time de novo é o certo
        if (!solta) vezes[chave] = saida to n
        if (n >= 8 && !solta) travado = true
        if (nome in setOf("check_page", "play_game", "debug") && !falhou || nome == "terminal" && saida.endsWith("]") && ": exit code " in saida.takeLast(40) || nome == "shell" && !saida.endsWith("You are told when it ends.]") || nome == "background_command" && !falhou) semTeste.clear()
        if (nome == "play_game" && !falhou) { jogou = true; semJogar.clear() }
        if (Dados.ferramentas[nome]?.edita == true && !falhou) { vezes.clear(); semJogar += caminhos.filter(GameDev::doJogo); for (c in caminhos) if (c.substringAfterLast('.', "").lowercase() !in SO_TEXTO) semTeste += c } // depois de uma edição, repetir o mesmo teste é o certo
        return if (!solta && (n == 3 || n == 4)) "\n[harness] This exact call has returned the same result $n times. Repeating it will not help: change the approach or explain the blocker." else ""
    }
    fun destrava() { vezes.clear(); travado = false }

    /** Os arquivos do jogo que mudaram depois da última vez que ele foi jogado ou, se ninguém o jogou, neste pedido. */
    val semJogar = LinkedHashSet<String>()
    var jogou = false; private set

    /** O modelo parou de chamar ferramentas: o que ainda falta, ou null se pode encerrar. Cobra cada coisa uma vez só. `jogo`: no modo Game Dev, o que falta jogar. */
    fun falta(texto: String, plano: List<Passo>?, ligados: String, jogo: String? = null): String? {
        motivos.clear()
        if (texto.isBlank()) { motivos += "resposta"; return if (cobrou.add("vazio")) "You ended the turn without a final answer. If work remains, continue it now. If it is complete, write the final answer." else null }
        val pedidos = ArrayList<String>()
        // Uma negativa, um recado e uma pergunta para a pessoa são motivos legítimos para parar: vale o que ela disse.
        if (!negou && !falou && !texto.trimEnd().endsWith('?')) {
            val abertos = if (soFaltaUm(plano)) emptyList() else plano.orEmpty().filter { it.status != "completed" }
            if (abertos.isNotEmpty() && cobrou.add("plano")) { motivos += "plano"; pedidos += "Your plan still has open steps: ${abertos.joinToString("; ") { it.step }}. Do the ones that are not blocked. Update the plan, and in the final answer name what blocks any that remain." }
            if (semTeste.isNotEmpty() && cobrou.add("teste")) { motivos += "conferir"; pedidos += "You changed ${semTeste.take(10).joinToString(", ")} and ran nothing afterwards. Run the narrowest check that could prove the change wrong, compare the result with the original request, and fix what fails. If no meaningful check exists, say that in the final answer." }
            if (jogo != null && cobrou.add("jogo")) { motivos += "conferir"; pedidos += jogo }
        }
        // Depois da resposta final ninguém mais lê o resultado de um comando que ficou rodando.
        if (ligados.isNotEmpty() && !falou && cobrou.add("ligado")) { motivos += "ligado"; pedidos += "Still running in the background: $ligados. If this request needs its result, wait for it with background_command. Stop it unless the user wants it left on; if so, say it in the final answer." }
        return if (pedidos.isEmpty()) null else pedidos.joinToString("\n") + "\nThen write the complete final answer again; it replaces the previous one."
    }
}

/** Trabalhar até cumprir, com a pessoa longe. É src/agente/objetivo.mjs. */
class Objetivo(val texto: String, val ms: Long? = null) {
    enum class Estado { DONE, MISSING, BLOCKED, PRAZO }
    class Veredito(val estado: Estado, val itens: String)
    companion object {
        const val AUSENTE = 180_000L // sem resposta a uma aprovação por este tempo, o objetivo segue sem ela
        const val CHECAGENS = 12
        private const val A_CADA = 40

        /** O prazo é a primeira palavra, colada: "2h", "1h30" ou "90min". Por extenso, é parte do pedido. */
        fun le(t: String): Objetivo {
            val p = t.trim().substringBefore(' ').lowercase(); val h = p.substringBefore('h', "").toIntOrNull(); val resto = p.substringAfter('h', "")
            val min = if (h != null && (resto.isEmpty() || resto.toIntOrNull() != null)) h * 60 + (resto.toIntOrNull() ?: 0) else if (p.endsWith("min")) p.dropLast(3).toIntOrNull() ?: 0 else 0
            return if (min > 0) Objetivo(t.trim().substringAfter(' ', "").trim(), min * 60_000L) else Objetivo(t.trim())
        }
        /** Primeira linha da conferência. Resposta fora do formato conta como falta: encerrar errado é o defeito mais caro. */
        fun veredito(t: String): Veredito {
            val l = t.trim().lines(); val primeira = l.first().trimStart { !it.isLetter() }
            val e = listOf(Estado.DONE, Estado.MISSING, Estado.BLOCKED).firstOrNull { primeira.uppercase().startsWith(it.name) } ?: Estado.MISSING
            return Veredito(e, l.drop(1).joinToString("\n").trim().ifEmpty { if (e == Estado.MISSING) primeira else "" })
        }
        private fun duracao(ms: Long) = (ms / 60_000).let { m -> if (m < 60) "$m min" else "${m / 60}h${"%02d".format(m % 60)}" }
        /** De tempos em tempos, o pedido volta para perto do fim da conversa: longe demais, o modelo deixa de segui-lo. */
        fun lembrete(passos: Int, tarefa: String, plano: List<Passo>?, notas: List<String>, ms: Long): String? {
            if (passos == 0 || passos % A_CADA != 0) return null
            val abertos = plano.orEmpty().filter { it.status != "completed" }
            return listOfNotNull("[harness] Checkpoint: $passos steps, ${duracao(ms)} on this task. It is still:", if (tarefa.length > 2000) "${tarefa.take(1500)}\n[...]\n${tarefa.takeLast(500)}" else tarefa,
                if (abertos.isEmpty()) null else "Open steps: ${abertos.joinToString("; ") { it.step }.take(1500)}", if (notas.isEmpty()) null else "Your notes:\n${notas.takeLast(12).joinToString("\n") { "- $it" }}",
                "Is what you are doing now required by it? If not, drop it and return to the task. The user's limits and the project instructions still apply.").joinToString("\n")
        }
    }
}
