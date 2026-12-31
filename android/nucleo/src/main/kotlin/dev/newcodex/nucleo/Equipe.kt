package dev.newcodex.nucleo

import java.io.File
import java.io.IOException
import kotlinx.coroutines.*
import kotlinx.coroutines.flow.MutableStateFlow
import kotlinx.coroutines.flow.first
import kotlinx.serialization.json.*

/** Um subagente: uma conversa à parte, com uma tarefa. O que muda nele a tela lê por Equipe.retrato(). */
class Ajudante(val nome: String, val implementa: Boolean, val tarefa: String, val copia: Boolean, val arquivos: List<String>, val modelo: String?, val esforco: String?, val item: String?, internal var pedido: String) {
    enum class Estado { FILA, TRABALHANDO, PERGUNTOU, PRONTO, FALHOU, PARADO }
    @Volatile var estado = Estado.FILA; internal set
    @Volatile var fazendo = ""; internal set
    @Volatile var gasto = 0; internal set
    var duvida = ""; internal set
    internal var revisa: Revisao? = null
    internal val comeco = pedido
    internal val caixa = ArrayDeque<String>()
    internal val antes = ArrayList<String>()
    internal var comecou = false
    internal var vivo = false
    internal var tarefaViva: Job? = null
    internal var resposta: CompletableDeferred<String>? = null
    internal val ativo get() = estado == Estado.FILA || estado == Estado.TRABALHANDO
}

/** Quem roda, quem espera e quem pergunta. É src/agente/equipe.mjs; a conversa de cada um é de `roda`. */
class Equipe(private val maximo: Int = 3, private val roda: suspend (Ajudante, String, () -> List<String>) -> String, private val aoMudar: () -> Unit = {}) {
    private class Nova(val a: Ajudante, val tipo: Ajudante.Estado, val texto: String)
    companion object {
        private const val TOTAL = 40 // um erro não pode abrir agentes sem fim
        private const val CORTE = 6000
        private const val SEM_RESPOSTA = "The lead will not answer. Proceed with your best assumption and state it in your final report."
        private val NOME = { n: String -> n.length in 1..32 && n.all { it in 'a'..'z' || it in 'A'..'Z' || it in '0'..'9' || it == '_' || it == '-' } }
        private fun corta(t: String) = limpa(t).let { if (it.length <= CORTE) it else "${it.take(CORTE / 2)}\n[... ${it.length - CORTE} characters omitted ...]\n${it.takeLast(CORTE / 2)}" }
        private fun normal(f: String) = f.trim().replace('\\', '/').split('/').filter { it.isNotEmpty() && it != "." }.also { p -> require(".." !in p) { "\"$f\" leaves the project" } }.joinToString("/").ifEmpty { "." }
        private fun partes(s: String) = if (s == ".") emptyList() else s.split('/')
        private fun curinga(s: String) = s.any { it in "*?[]{}()" }
        /** `**` cruza com tudo dali para baixo: recusa a mais, nunca a menos. */
        internal fun cruzam(a: String, b: String): Boolean {
            val x = partes(a.lowercase()); val y = partes(b.lowercase())
            for (i in 0 until minOf(x.size, y.size)) { if (x[i] == "**" || y[i] == "**") return true; if (x[i] != y[i] && !curinga(x[i]) && !curinga(y[i])) return false }
            return true // um acabou antes: é pasta que contém o outro
        }
        /** Este caminho, já relativo ao projeto, é da parte dele? */
        internal fun ehDele(a: Ajudante, rel: String) = a.implementa && a.arquivos.any { spec -> val s = partes(spec); val p = rel.split('/')
            s.withIndex().all { (i, x) -> p.getOrNull(i) == x } || (curinga(spec) && p.indices.any { Glob(spec).casa(p.take(it + 1).joinToString("/")) }) }
    }

    val agentes = java.util.concurrent.CopyOnWriteArrayList<Ajudante>()
    private var novas = ArrayList<Nova>()
    private var encerrado = false
    private val mudou = MutableStateFlow(0)
    private val escopo = CoroutineScope(SupervisorJob() + Dispatchers.Default)
    val ocupada get() = agentes.any { it.ativo || it.estado == Ajudante.Estado.PERGUNTOU }

    private fun muda() { mudou.value++; aoMudar() }
    private fun acha(nome: String) = agentes.firstOrNull { it.nome.equals(nome, true) } ?: throw IllegalArgumentException("no agent named \"$nome\". Agents: ${agentes.joinToString { it.nome }.ifEmpty { "none" }}")

    private fun confereArquivos(nome: String, arquivos: List<String>, outros: List<Ajudante>) {
        for (o in outros) if (o.implementa && (o.ativo || o.estado == Ajudante.Estado.PERGUNTOU || o.vivo)) for (f in arquivos) o.arquivos.firstOrNull { cruzam(f, it) }?.let { g ->
            throw IllegalArgumentException("files of \"$nome\" overlap \"${o.nome}\": \"$f\" and \"$g\" can match the same file. Give implement agents separate files, or wait for \"${o.nome}\" to finish.") }
    }

    /** Cria todos ou nenhum. `passos`: a lista de tarefas, para ligar cada agente ao item dele. */
    @Synchronized fun cria(lista: List<JsonObject>, passos: List<Passo>?, modelos: Set<String>?): String {
        require(lista.isNotEmpty()) { "agents must be a non-empty list" }
        require(agentes.size + lista.size <= TOTAL) { "limit of $TOTAL agents per conversation (${agentes.size} already created); reuse one with message_agent" }
        fun JsonObject.t(k: String) = (this[k] as? JsonPrimitive)?.contentOrNull?.takeIf { it.isNotBlank() }
        val novos = ArrayList<Ajudante>()
        for (o in lista) {
            val nome = o.t("name").orEmpty()
            require(NOME(nome)) { "each agent needs a \"name\" (letters, digits, _ or -, up to 32)" }
            require((agentes + novos).none { it.nome.equals(nome, true) }) { "agent \"$nome\" already exists; use message_agent or another name" }
            val papel = o.t("role"); require(papel == "explore" || papel == "implement") { "$nome: role must be explore or implement" }
            val tarefa = requireNotNull(o.t("task")) { "$nome: \"task\" is empty" }; val check = requireNotNull(o.t("check")) { "$nome: \"check\" is empty (how the agent proves its result)" }
            val plano = (o["plan"] as? JsonArray).orEmpty().map { textoDe(it).trim() }; require(plano.isNotEmpty() && plano.none { it.isEmpty() }) { "$nome: \"plan\" must be a non-empty list of this agent's own steps" }
            val arquivos = (o["files"] as? JsonArray).orEmpty().map { normal(textoDe(it)) }
            if (papel == "implement") confereArquivos(nome, arquivos, agentes + novos)
            val modelo = o.t("model"); require(modelo == null || modelos == null || modelo in modelos) { "$nome: model \"$modelo\" is not available. Call list_models and use an exact name, or null for yours." }
            fun secao(titulo: String, v: String?) = v?.let { "## $titulo\n${limpa(it).trim()}" }
            val pedido = listOfNotNull(limpa(tarefa), secao("Already known", o.t("known")), secao("Your plan", plano.mapIndexed { i, p -> "${i + 1}. $p" }.joinToString("\n")), secao("Limits", o.t("limits")), secao("How to check it", check),
                if (arquivos.isEmpty()) null else "Your files, which you may create if they do not exist yet, with their folders: ${arquivos.joinToString(", ")}").joinToString("\n\n")
            novos += Ajudante(nome, papel == "implement", limpa(tarefa), o.t("context") == "full", arquivos, modelo, o.t("effort"), o.inteiro("step")?.let { passos?.getOrNull(it - 1)?.step }, pedido)
        }
        encerrado = false; agentes += novos
        anda(); muda()
        return "Started: ${novos.joinToString { "${it.nome} (${if (it.estado == Ajudante.Estado.FILA) "queued" else "working"})" }}. Use wait_agents to get results."
    }

    private fun anda() { for (a in agentes) if (a.estado == Ajudante.Estado.FILA && !a.vivo && agentes.count { it.vivo } < maximo) corre(a) }

    private fun corre(a: Ajudante) {
        a.vivo = true; a.estado = Ajudante.Estado.TRABALHANDO
        val pedido = a.pedido
        val t = escopo.launch(start = CoroutineStart.LAZY) {
            val eu = coroutineContext[Job]
            val r = try { a.comecou = true; Result.success(roda(a, pedido) { synchronized(this@Equipe) { a.caixa.toList().also { a.caixa.clear() } } }) } catch (e: Exception) { Result.failure(e) }
            synchronized(this@Equipe) {
                a.vivo = false
                if (eu?.isActive == true && a.tarefaViva === eu) { // parado: o que ele devolveu depois não interessa
                    a.resposta?.complete(SEM_RESPOSTA); a.fazendo = ""
                    r.onFailure { e -> a.estado = Ajudante.Estado.FALHOU; novas += Nova(a, a.estado, "## ${a.nome}: failed\n${(a.antes + corta(e.message ?: e.toString())).joinToString("\n")}${if (a.caixa.isEmpty()) "" else "\n(your last message was not read; message_agent resumes it)"}") }
                    r.onSuccess { t -> a.antes += corta(t).ifBlank { "(no text)" }
                        if (a.caixa.isNotEmpty()) { a.pedido = a.caixa.joinToString("\n\n"); a.caixa.clear(); a.estado = Ajudante.Estado.FILA } // chegou mensagem depois do último passo
                        else { a.estado = Ajudante.Estado.PRONTO; novas += Nova(a, a.estado, "## ${a.nome}: finished\n${corta(a.antes.joinToString("\n\n[after your message]\n"))}") } }
                }
                anda()
            }
            muda()
        }
        a.tarefaViva = t; t.start()
    }

    /** Mensagem do líder: resposta, recado para o próximo passo, ou novo pedido na mesma conversa. */
    @Synchronized fun manda(nome: String, texto: String): String {
        val a = acha(nome); require(texto.isNotBlank()) { "empty message" }
        val msg = limpa(texto); encerrado = false
        val feito = when {
            a.estado == Ajudante.Estado.PERGUNTOU -> { a.resposta?.complete(msg); "Answer delivered to ${a.nome}." }
            a.ativo -> { a.caixa += msg; "${a.nome} will get it at its next step." }
            else -> {
                if (a.implementa) confereArquivos(a.nome, a.arquivos, agentes.filter { it !== a })
                a.pedido = ((if (a.comecou) emptyList() else listOf(a.comeco)) + a.caixa + msg).joinToString("\n\n"); a.caixa.clear(); a.antes.clear()
                novas.removeAll { it.a === a && it.tipo == Ajudante.Estado.PARADO }
                a.estado = Ajudante.Estado.FILA; "${a.nome} resumed."
            }
        }
        anda(); muda()
        return feito
    }

    /** ask_lead: fica parado até `manda`, `encerra` ou `para`. */
    suspend fun pergunta(a: Ajudante, texto: String): String {
        val r = synchronized(this) {
            require(a.resposta == null) { "you already have a question waiting; ask one at a time" }
            if (encerrado) return SEM_RESPOSTA
            a.estado = Ajudante.Estado.PERGUNTOU; a.duvida = corta(texto); novas += Nova(a, a.estado, "## ${a.nome}: asks (reply with message_agent)\n${a.duvida}")
            CompletableDeferred<String>().also { a.resposta = it }
        }
        muda()
        try { return r.await() } finally { synchronized(this) { a.resposta = null; novas.removeAll { it.a === a && it.tipo == Ajudante.Estado.PERGUNTOU }; if (a.estado == Ajudante.Estado.PERGUNTOU) a.estado = Ajudante.Estado.TRABALHANDO }; muda() }
    }

    /** Espera a próxima novidade. Interromper para todos. `cutucou`: a pessoa escreveu para o líder. */
    suspend fun espera(nomes: List<String> = emptyList(), prazo: Long = 0, cutucou: () -> Boolean = { false }): String {
        val alvos = if (nomes.isEmpty()) agentes.toList() else nomes.map(::acha)
        synchronized(this) { encerrado = false }
        val ate = if (prazo > 0) System.currentTimeMillis() + minOf(prazo, 1_800_000) else Long.MAX_VALUE
        try {
            while (true) {
                val vista = mudou.value
                synchronized(this) {
                    // Pergunta vale mesmo de quem não foi citado: o agente está travado esperando.
                    val agora = novas.filter { it.tipo == Ajudante.Estado.PERGUNTOU || it.a in alvos }
                    if (agora.isNotEmpty()) { novas.removeAll(agora.toSet()); return (agora.map { it.texto } + situacao()).joinToString("\n\n") }
                    // Sem ninguém que possa andar, esperar seria para sempre.
                    if (agentes.none { it.vivo && it.estado != Ajudante.Estado.PERGUNTOU } || alvos.none { it.ativo }) return "No news to deliver.\n${situacao()}"
                }
                if (cutucou()) return "The user wrote to you; their message comes next. Deal with it, then wait again.\n${situacao()}"
                val falta = ate - System.currentTimeMillis(); if (falta <= 0) return "Timed out with no news.\n${situacao()}"
                withTimeoutOrNull(minOf(falta, 1000)) { mudou.first { it != vista } } // a cada segundo, olha se a pessoa escreveu
            }
        } catch (e: CancellationException) { para(); throw e }
    }
    private fun situacao(): String {
        val t = agentes.filter { it.ativo }.joinToString { it.nome }; val p = agentes.filter { it.estado == Ajudante.Estado.PERGUNTOU }.joinToString { it.nome }
        return listOfNotNull(if (t.isEmpty()) null else "Still working: $t.", if (p.isEmpty()) null else "Waiting for your answer (message_agent): $p.").joinToString(" ").ifEmpty { "No agent is still working." }
    }

    /** Para um agente, ou todos. */
    fun para(nome: String? = null): Boolean {
        val alvos = if (nome == null) agentes.toList() else listOf(acha(nome)); var parou = false
        synchronized(this) { for (a in alvos) if (a.ativo || a.estado == Ajudante.Estado.PERGUNTOU) {
            a.estado = Ajudante.Estado.PARADO; a.fazendo = ""; a.caixa.clear(); novas += Nova(a, a.estado, "## ${a.nome}: stopped")
            val j = a.tarefaViva; a.tarefaViva = null; j?.cancel(); parou = true
        } }
        if (parou) muda()
        return parou
    }
    fun dispensa(nome: String): String { val parou = para(nome); val a = acha(nome); synchronized(this) { novas.removeAll { it.a === a && it.tipo == Ajudante.Estado.PARADO } }; return if (parou) "${a.nome} stopped." else "${a.nome} was not running." }
    /** O líder encerrou sem responder: quem perguntou segue sozinho. */
    fun encerra() { synchronized(this) { encerrado = true; agentes.forEach { it.resposta?.complete(SEM_RESPOSTA) } }; muda() }

    fun resumo(menos: Ajudante? = null) = agentes.filter { it !== menos }.joinToString("\n") { a ->
        val e = when (a.estado) { Ajudante.Estado.FILA -> "queued"; Ajudante.Estado.TRABALHANDO -> "working"; Ajudante.Estado.PERGUNTOU -> "waiting for your answer"; Ajudante.Estado.PRONTO -> "finished"; Ajudante.Estado.FALHOU -> "failed"; Ajudante.Estado.PARADO -> "stopped" }
        "${a.nome} (${if (a.implementa) "implement" else "explore"}, $e): ${a.tarefa.replace('\n', ' ').take(100)}${if (a.arquivos.isEmpty()) "" else " [${a.arquivos.joinToString(", ")}]"}"
    }
    /** De quem é este caminho agora, fora `eu` e quem o criou. */
    fun donoDe(rel: String, eu: Ajudante?) = agentes.firstOrNull { it !== eu && (it.estado == Ajudante.Estado.TRABALHANDO || it.estado == Ajudante.Estado.PERGUNTOU) && ehDele(it, rel) }
}
