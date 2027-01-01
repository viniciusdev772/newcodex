package dev.newcodex.nucleo

/**
 * /effort auto e /model auto: o que um modelo leve lê para escolher. Quem julga a dificuldade é ele; aqui só se monta a pergunta e, na Sessao, se confere por
 * igualdade se a resposta é uma das opções. É src/agente/escolha.mjs, com o texto da instrução de lá.
 */
internal object Escolha {
    class Opcao(val nome: String, val modelo: Modelo, val esforco: String?)

    /** O Luna, o leve da família, no plano do ChatGPT; sem ele, ou num modelo pago por uso, o próprio modelo no menor esforço. */
    fun leve(atual: Modelo, lista: List<Modelo>): Pair<Modelo, String?> = lista.takeIf { atual.doChatGpt }?.firstOrNull { it.doChatGpt && "luna" in it.slug.split('-') }?.let { it to "low" } ?: (atual to atual.esforcos.firstOrNull())

    /** As respostas aceitas. Com o esforço fixado pela pessoa, só entram modelos que o aceitam. */
    fun opcoes(troca: Boolean, autoEsforco: Boolean, lista: List<Modelo>, modelo: Modelo, esforco: String?): List<Opcao> =
        (if (troca) lista.filter { m -> m.doChatGpt && m.esforcos.isNotEmpty() && (autoEsforco || esforco == null || esforco in m.esforcos) } else listOf(modelo)).flatMap { m ->
            (if (autoEsforco) m.esforcos else listOf(esforco)).map { e -> Opcao(listOfNotNull(m.slug.takeIf { troca }, e.takeIf { autoEsforco }).joinToString(" "), m, e) } }

    fun instrucao(l: List<Opcao>, troca: Boolean, autoEsforco: Boolean): String {
        fun niveis(m: Modelo) = "${l.filter { it.modelo == m }.joinToString(", ") { it.esforco.orEmpty() }} (default: ${m.padrao})"
        val modelos = l.map { it.modelo }.distinct()
        return if (troca && autoEsforco) Dados.escolha("ambos").replace("- \u0001: \u0002 (default: \u0003)", modelos.joinToString("\n") { "- ${it.slug}: ${niveis(it)}" })
            else if (troca) Dados.escolha("modelo").replace("- \u0001", modelos.joinToString("\n") { "- ${it.slug}" }) else Dados.escolha("esforco").replace("\u0002 (default: \u0003)", niveis(modelos.first()))
    }

    private fun corta(t: String, max: Int) = if (t.length <= max) t else "${t.take(max / 2)}\n[...]\n${t.takeLast(max / 2)}"
    /** O pedido e o que o cerca, curto: esta chamada atrasa a resposta. Os segredos já saíram dos textos. */
    fun material(pedido: String, imagens: Int, anteriores: List<String>, resposta: String, planejando: Boolean, objetivo: Boolean, time: Boolean, usado: String?, contexto: Int): String {
        val fatos = listOfNotNull("Plan mode: the agent will only read and propose a plan.".takeIf { planejando }, "Goal mode: the agent will work alone, maybe for hours, until an independent check confirms the goal.".takeIf { objetivo },
            "The work will be split among parallel agents that this agent leads.".takeIf { time }, "Images attached: $imagens.".takeIf { imagens > 0 },
            usado?.let { "The last request used $it. Changing it makes the provider read the whole conversation again (about $contexto tokens): keep it unless another one is clearly better." })
        return listOfNotNull(fatos.takeIf { it.isNotEmpty() }?.let { f -> "# Facts\n${f.joinToString("\n") { "- $it" }}" }, anteriores.takeIf { it.isNotEmpty() }?.let { a -> "# Earlier requests\n${a.joinToString("\n") { "- ${corta(it, 300)}" }}" },
            resposta.ifEmpty { null }?.let { "# End of the agent's last answer\n$it" }, "# The next request\n${corta(pedido, 4000)}").joinToString("\n\n")
    }
}
