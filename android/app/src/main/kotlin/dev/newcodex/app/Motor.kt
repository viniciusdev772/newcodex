package dev.newcodex.app

import androidx.compose.runtime.Stable
import androidx.compose.runtime.getValue
import androidx.compose.runtime.mutableStateListOf
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.setValue
import dev.newcodex.nucleo.*
import java.io.File
import java.io.IOException
import java.util.UUID
import kotlinx.coroutines.*
import kotlinx.coroutines.sync.withLock
import kotlinx.serialization.json.*

/** O que aparece na conversa. Cada um é estável: chegar texto novo redesenha só o bloco dele. */
@Stable sealed class Bloco { val id: Long = proximo++; /** Quando foi dito (/timestamps); null: a conversa não guardou. */ var hora: Long? = System.currentTimeMillis(); private companion object { var proximo = 0L } }
class DaPessoa(val texto: String, val imagens: Int = 0) : Bloco()
class DoAgente(inicial: String = "") : Bloco() { var texto by mutableStateOf(inicial); var pronto by mutableStateOf(false) }
enum class Estado { RODANDO, FEITO, FALHOU }
class DaAcao(val chamada: String, val nome: String, val args: Args, val dele: Boolean = false) : Bloco() { var estado by mutableStateOf(Estado.RODANDO); var saida by mutableStateOf(""); var aberto by mutableStateOf(false); var imagem by mutableStateOf<String?>(null) }
class DeAviso(val texto: String, val erro: Boolean = false, val refaz: Boolean = false, /** Falta entrar na conta do agente. */ val entra: Boolean = false, /** Linhas alinhadas, como o /map. */ val desenho: Boolean = false) : Bloco()

class RetratoDoAgente(val nome: String, val estado: Ajudante.Estado, val fazendo: String)
class Mudanca(val arquivo: String, val linhas: List<LinhaDoDiff>, val mais: Int, val menos: Int)
/** O que o agente perguntou com opções, ou um comando (`doComando`: dá para cancelar). `livre`: vale uma resposta escrita. `escolhidas`: as opções tocadas, pelo nome. */
class Consulta(val perguntas: List<Questao>, val resposta: CompletableDeferred<List<String?>> = CompletableDeferred(), val doComando: Boolean = false, val livre: Boolean = true) { var escolhidas = emptyList<String>() }
class PedidoDeSenha(val comando: String, val linha: String, val resposta: CompletableDeferred<String?> = CompletableDeferred())
class PerguntaMcp(val pedido: PedidoMcp, val resposta: CompletableDeferred<RespostaMcp> = CompletableDeferred())
class PlanoPronto(val texto: String, val resposta: CompletableDeferred<Resposta> = CompletableDeferred())
class Pergunta(val acao: Acao, val resposta: CompletableDeferred<Resposta> = CompletableDeferred())

/** Uma conversa sobre um projeto, do jeito que a tela a vê. Todo estado muda na thread principal. */
class Motor(private val app: App, val projeto: String, arquivo: File?) {
    /** O nome do arquivo dela, sem o ".jsonl". Uma nova já tem o seu, mas o arquivo só nasce com o primeiro pedido. */
    val conversa = arquivo?.name?.removeSuffix(".jsonl") ?: "${System.currentTimeMillis()}-${UUID.randomUUID().toString().take(8)}"
    val chave get() = "$projeto/$conversa"
    private val lugar = app.lugar(projeto)
    private val pasta = app.pastaDe(projeto).apply { mkdirs() }
    /** O que a pessoa estava escrevendo: trocar de conversa não perde. */
    var rascunho by mutableStateOf(app.rascunhoDe(projeto)); val imagens = mutableStateListOf<String>()
    var usado = System.currentTimeMillis()
    private val conversas = app.filesDir.resolve("conversas").resolve(projeto)
    val blocos = mutableStateListOf<Bloco>()
    var trabalhando by mutableStateOf(false); private set
    /** O que ele faz agora, numa frase curta: um trecho do raciocínio ou a nova tentativa. */
    var agora by mutableStateOf(""); private set
    var plano by mutableStateOf<List<Passo>>(emptyList()); private set
    var pergunta by mutableStateOf<Pergunta?>(null); private set
    var consulta by mutableStateOf<Consulta?>(null); private set
    var planoPronto by mutableStateOf<PlanoPronto?>(null); private set
    /** Só investiga e apresenta um plano, até você aprovar. */
    var planejando by mutableStateOf(false); private set
    var ramo by mutableStateOf<String?>(null); private set
    /** Espera por você, de qualquer jeito. */
    val esperaVoce get() = pergunta != null || consulta != null || planoPronto != null || senha != null || pedidoMcp != null
    var mudancas by mutableStateOf<List<Mudanca>>(emptyList()); private set
    var abrindo by mutableStateOf(true); private set
    var dolares by mutableStateOf(0.0); private set
    private var sessao: Sessao? = null
    @Volatile private var dados: Projeto? = null
    private var tarefa: Job? = null
    private var provedores = HashMap<String, Provedor>()
    val mcp get() = lugar.mcp
    val oficina = Oficina({ app.ambiente }, pasta.canonicalFile)
    private val conferente = Conferente(oficina, { Idioma.atual(app) }, { app.linux.instalado }, { app.olhaPacotes }, { app.juiz.ifEmpty { null } }) { app.openRouter.chave }
    /** Roda o comando da pergunta aberta numa cópia do projeto, e diz o que ele faria. */
    suspend fun ensaia(a: Acao): String = if (!app.linux.instalado) app.getString(R.string.b_linux) else try { withContext(Dispatchers.Default) { conferente.ensaia(a.args.texto("command").orEmpty()) {} } } catch (e: CancellationException) { throw e } catch (e: Exception) { emPalavras(e) }
    var senha by mutableStateOf<PedidoDeSenha?>(null); private set
    /** O que um servidor MCP pergunta no meio de uma chamada. */
    var pedidoMcp by mutableStateOf<PerguntaMcp?>(null); private set
    fun respondeSenha(t: String?) { senha?.resposta?.complete(t) }
    fun avisa(t: String) { blocos += DeAviso(t) }
    fun mudouModos() { sessao?.let { it.jogo = app.jogo; it.rapido = app.rapido; it.planejador = app.planejador?.let { m -> m to m.padrao } } }
    /** /dual high low, ou /dual modelo:esforço modelo:esforço: quem planeja e quem implementa. */
    fun duplo(t: String) {
        if (t == "off") { app.planejaCom(null); diz(R.string.k_dual_off); return }
        app.escopo.launch {
            val lista = withContext(Dispatchers.IO) { app.catalogo() }; val agora = app.modelo ?: return@launch
            val l = t.split(' ').filter { it.isNotEmpty() }.map { x -> val m = lista.firstOrNull { it.slug == x.substringBeforeLast(':') || it.slug == x }; (m ?: agora) to (if (m == null) x else if (m.slug == x) m.padrao else x.substringAfterLast(':')) }
            if (l.size != 2 || l.any { (m, e) -> e != null && e !in m.esforcos }) { diz(R.string.k_dual_como, agora.esforcos.joinToString(", ")); return@launch }
            val (plano, faz) = l
            app.planejaCom(plano.first.copy(padrao = plano.second)); if (faz.first.slug != agora.slug) app.escolhe(faz.first); faz.second?.let(app::esforca)
            diz(R.string.k_dual_agora, "${Agente.nomeDe(plano.first.slug)} ${plano.second.orEmpty()}", "${Agente.nomeDe(faz.first.slug)} ${faz.second.orEmpty()}")
        }
    }
    /** O esforço de agora: no modo Game Dev, o dele, se a pessoa não escolheu outro. */
    private fun esforcoDe(m: Modelo) = if (app.jogo && app.esforco == m.padrao) GameDev.esforco(m) ?: app.esforco else app.esforco
    fun mudouLimites() { sessao?.let { it.teto = app.teto; it.limiteDaPessoa = app.limiteDeContexto } }
    val hooks get() = lugar.hooks
    val regras get() = lugar.regras
    /** O que a pessoa provavelmente vai pedir agora. */
    var sugestoes by mutableStateOf<List<String>>(emptyList())
    private var segundoPlano: Job? = null
    /** Depois de um pedido que terminou bem, com a pessoa olhando: o que ele ensinou e o que pode vir depois. O trabalho novo tem preferência. */
    private fun depois() {
        val s = sessao ?: return; val m = app.modelo ?: return
        if (m.agente != null || m.slug.endsWith(":free") || m.slug.endsWith("-free")) return // grátis tem limite por dia
        segundoPlano = app.escopo.launch {
            if (app.sugerir && app.naFrente(this@Motor)) s.sugere(m).let { if (!trabalhando && app.sugerir) sugestoes = it }
            if (app.aprender) try { s.aprende(m)?.first?.let(::contaLicoes) } catch (_: IOException) { /* sem rede ou sem cota: fica para a próxima */ }
        }
    }
    private fun contaLicoes(l: List<Licao>) { for (x in l) blocos += DeAviso(app.getString(if (x.memoria) R.string.x_lembrei else if (x.mudou) R.string.x_corrigi else R.string.x_aprendi, x.nome, x.descricao)) }
    /** /learn: o que a pessoa mandou aprender desta conversa. */
    fun aprende(foco: String) {
        val s = sessao ?: return; val m = app.modelo ?: return
        if (trabalhando || vazia) return
        agora = app.getString(R.string.x_aprendendo); blocos += DeAviso(agora)
        app.escopo.launch { val r = try { s.aprende(m, foco.ifBlank { "whatever in this conversation is worth keeping" }) } catch (e: IOException) { blocos += DeAviso(app.conhecido(e) ?: app.getString(R.string.erro_rede, e.message), erro = true); return@launch } finally { agora = "" }
            if (r == null || (r.first.isEmpty() && r.second.isEmpty())) blocos += DeAviso(app.getString(R.string.x_nada_a_aprender)) else { contaLicoes(r.first); if (r.second.isNotEmpty()) blocos += DeAviso(app.getString(R.string.x_sem_prova, r.second.joinToString("; "))) } }
    }
    suspend fun propoeRegra(texto: String): Proposta = sessao!!.propoeRegra(app.modelo!!, texto)
    fun pecas() = sessao?.pecas().orEmpty()
    fun cabemPecas() = app.modelo?.let { sessao?.cabemPecas(it) } ?: 0
    fun pesos() = app.modelo?.let { sessao?.pesos(it) }
    val ultimaResposta get() = (blocos.lastOrNull { it is DoAgente && it.texto.isNotBlank() } as? DoAgente)?.texto
    /** A conversa em Markdown, para levar para fora. */
    fun emMarkdown(titulo: String) = "# $titulo\n\n" + blocos.mapNotNull { b -> when (b) { is DaPessoa -> "**${app.getString(R.string.x_voce)}**\n\n${b.texto}"; is DoAgente -> b.texto.trim().ifEmpty { null }; is DaAcao -> "> `${b.nome}` ${alvo(b.nome, b.args).replace('\n', ' ').take(200)}"; is DeAviso -> "> ${b.texto.replace("\n", "\n> ")}" } }.joinToString("\n\n") + "\n"
    fun mudouConselheiro() { sessao?.conselheiro = app.conselheiro?.let { it to null } }
    var time by mutableStateOf<List<RetratoDoAgente>>(emptyList()); private set
    /** Pedidos que esperam a vez, um depois do outro. */
    val filaDePedidos = mutableStateListOf<String>()

    private var aoAbrir: (() -> Unit)? = null
    fun quandoAbrir(faz: () -> Unit) { if (abrindo) aoAbrir = faz else faz() }
    /** Muda quando um texto foi posto ali para a pessoa completar: o teclado abre. */
    var foco by mutableStateOf(0)
    /** Nada foi dito nela ainda. */
    val vazia get() = blocos.isEmpty() && !abrindo && !trabalhando
    /** Fechá-la não perde nada: tudo o que importa está no disco. */
    val largavel get() = !trabalhando && !abrindo && !esperaVoce && filaDePedidos.isEmpty() && ligados().isEmpty() && rascunho.isBlank() && imagens.isEmpty()

    /** Lê a conversa do disco fora da thread principal: uma longa tem megabytes. */
    init {
        app.escopo.launch {
            val id = conversa
            val (s, prontos) = withContext(Dispatchers.IO) {
                val s = Sessao(id, Projeto(pasta, app.filesDir.resolve("saidas").resolve(projeto), app.suasRegras, listOf(app.pastaDeSkills)) { app.segredosAVista(projeto) }.also { dados = it; it.pastas = app.pastasDe(chave).map { x -> app.pastaDe(x).canonicalFile } }, conversas.resolve("$id.jsonl"), Olho(), Maos(), app.memoriaDe(projeto), app.skillsDe(projeto), novoProvedor = ::novo, mcp = mcp, catalogo = app::catalogo, oficina = oficina, convidados = { app.agentes(app.linuxVez).filter { it.id != "claude" && it.id != "opencode" } }, extras = Extras(lugar.hooks, lugar.regras, app.aprendidasDe(projeto), listOf("hooks.json", "hooks-aprovados.json", "regras.json").map(app.filesDir::resolve), conferente)) { m -> provedor(m) }
                s to blocosDe(s.historico.lista())
            }
            s.permissao = app.permissao; planejando = false; s.conselheiro = app.conselheiro?.let { it to null }; s.teto = app.teto; s.limiteDaPessoa = app.limiteDeContexto
            ramo = withContext(Dispatchers.IO) { Repositorio.ramoDe(pasta) }
            sessao = s; mudouModos()
            blocos.addAll(prontos)
            if (app.foiInterrompida(chave)) blocos += DeAviso(app.getString(R.string.f_interrompeu) + app.morte?.let { " " + app.getString(it.porque) }.orEmpty(), erro = true, refaz = true)
            plano = s.historico.registro.plano.orEmpty().takeIf { p -> p.any { it.status != "completed" } }.orEmpty()
            abrindo = false
            aoAbrir?.invoke(); aoAbrir = null
        }
    }

    @Synchronized private fun provedor(m: Modelo): Provedor = provedores.getOrPut(if (m.doOpenRouter) "openrouter" else if (m.doClaude) "claude" else if (m.daAnthropic) "anthropic" else if (m.doOpenCode) "opencode" else "chatgpt") { novo(m) }
    /** A conta do ChatGPT desta conversa: a que ela já usou ou, se ainda está em branco, a do projeto. Uma conversa de antes das várias contas é da primeira. */
    private val conta get() = app.contaDaConversa(chave) ?: if (sessao?.historico?.registro?.pedidoMaisNovo.isNullOrEmpty()) app.contaDo(projeto) else "chatgpt"
    fun modelosDoChatGpt() = ChatGpt { app.chatGptDe(conta).token(it) }
    /** /account 2, ou o e-mail: a conta das conversas novas deste projeto. /account off volta à padrão. */
    fun trocaConta(t: String) {
        if (t == "off") { app.ligaConta(projeto, null); diz(R.string.k_conta_padrao); return }
        val id = app.contasChatGpt.getOrNull((t.toIntOrNull() ?: 0) - 1) ?: app.contasChatGpt.firstOrNull { app.chatGptDe(it).email.equals(t, true) }
        if (id == null) { diz(R.string.k_conta_nao_ha, t); return }
        app.ligaConta(projeto, id); diz(R.string.k_conta_projeto, app.chatGptDe(id).email ?: id)
    }
    private fun novo(m: Modelo): Provedor = if (m.doOpenRouter) OpenRouter { app.openRouter.chave } else if (m.doClaude) ClaudeDoPlano(app.ambiente, pasta.canonicalFile, cota = { app.mediu(it, this) }, janelas = app.janelasDoClaude) else if (m.doOpenCode) DoOpenCode(app.openCode, pasta.canonicalFile, app::medidorDe) else if (m.daAnthropic) Anthropic { app.anthropic.chave } else ChatGpt(medidor = app.medidor) { app.chatGptDe(conta).token(it) }
    fun mudouRamo() { app.escopo.launch { ramo = withContext(Dispatchers.IO) { Repositorio.ramoDe(pasta) } } }
    private fun fechaConexoes() { val velhos = synchronized(this) { provedores.values.toList().also { provedores.clear() } }; velhos.forEach { it.fecha() } }
    val terminal get() = lugar.terminal
    /** Os comandos que o agente deixou rodando. */
    fun ligados() = sessao?.processos?.rodando.orEmpty()
    fun paraLigado(p: Processos.Ligado) { Thread { p.c.para("stopped by the user"); Trabalho.confere() }.start() }
    val servidor get() = lugar.servidor
    val locais get() = lugar.locais
    /** O que o agente já sabe do servidor da pessoa. Só é dito quando muda. */
    private var ditoDoServidor = ""
    private fun contaDoServidor(s: Sessao) {
        val sv = lugar.servidor; val j = sv.jeito
        val t = if (sv.rodando && j != null) "The user runs this project's dev server from the app: `${j.linha}`${lugar.locais.firstOrNull()?.let { ", answering at $it" }.orEmpty()}. Use it instead of starting another one, and do not stop it. Its output: ${sv.registro.path}" else if (ditoDoServidor.isEmpty()) "" else "The dev server the user was running from the app has stopped."
        if (t != ditoDoServidor && t.isNotEmpty()) { ditoDoServidor = t; s.historico.guarda(Item.aviso(t)) }
    }
    fun mudouPermissao(p: Permissao) {
        sessao?.permissao = p
        // Com a pergunta aberta, se a permissão nova já não pede por isto, a ação segue.
        pergunta?.let { if (p == Permissao.SEM_PERGUNTAS || (p == Permissao.AUTOMATICO && !it.acao.perigo)) responde(Resposta.Sim) }
    }

    /** `imagens` em data: URL. Enquanto ele trabalha, a mensagem entra no próximo passo. */
    fun envia(texto: String, imagens: List<String> = emptyList(), rotulo: String = texto, objetivo: Objetivo? = null, emTime: Boolean = false) {
        val s = sessao ?: return
        val modelo = app.modelo ?: return
        segundoPlano?.cancel(); sugestoes = emptyList()
        if (projeto == NOVO) { app.comeca(this, rotulo) { it.envia(texto, imagens, rotulo, objetivo, emTime) }; return }
        blocos += DaPessoa(rotulo, imagens.size)
        val conteudo: JsonElement = if (imagens.isEmpty()) JsonPrimitive(texto) else buildJsonArray {
            if (texto.isNotEmpty()) addJsonObject { put("type", "input_text"); put("text", texto) }
            for (i in imagens) addJsonObject { put("type", "input_image"); put("image_url", i) }
        }
        if (trabalhando) { s.recado(conteudo); return }
        if (faltaMotor(modelo)) return
        roda { pede(s, modelo, conteudo, objetivo, emTime) }
    }
    private fun faltaMotor(m: Modelo) = Agente.motorDe(m)?.takeIf { !it.em(app.linux) }?.let { blocos += DeAviso(app.getString(R.string.agente_falta, it.nome), erro = true) } != null
    private suspend fun pede(s: Sessao, modelo: Modelo, conteudo: JsonElement, objetivo: Objetivo? = null, emTime: Boolean = false) {
        val agente = modelo.agente
        app.guardaConta(chave, conta) // antes de o pedido entrar: depois dele, a conversa já não está em branco
        ligaMcp(); withContext(Dispatchers.IO) { contaDoServidor(s) }
        // /effort auto e /model auto. Com o modelo automático, a conversa fica com o que foi escolhido no primeiro pedido: trocar no meio perderia o cache.
        var vez = (escolhido?.first?.takeIf { app.autoModelo && modelo.doChatGpt } ?: modelo).let { it to esforcoDe(it) }
        if (agente == null && (app.autoEsforco || app.autoModelo) && !(planejando && app.planejador != null)) {
            val lista = if (modelo.doChatGpt) withContext(Dispatchers.IO) { app.catalogo() } else emptyList()
            vez = s.escolhe(conteudo, vez.first, vez.second, lista, app.autoModelo, app.autoEsforco, escolhido?.second, objetivo, emTime)
            if (vez != escolhido) { escolhido = vez; diz(R.string.k_auto_escolheu, "${Agente.nomeDe(vez.first.slug)} ${vez.second.orEmpty()}".trim()) }
        }
        suspend fun faz(c: JsonElement) { if (agente != null) s.turnoDe(agente, c, modelo, app.esforco) else s.turno(c, vez.first, vez.second) }
        if (agente == null) s.turno(conteudo, vez.first, vez.second, objetivo, emTime) else faz(conteudo)
        while (true) faz(s.sobrou() ?: break) // escrito no instante em que ele terminava
        if (agente != null) noFim(s, projeto, "auto")?.let { faz(JsonPrimitive(it)) } // o laço é dele: a conferência só cabe depois
        // A prova do fim do pedido usa o Git do Linux: ela não o instala sozinha, e sem ele só rodam as leituras que a pessoa ligou.
        noFim(s, TODOS, "leituras", sempre = withContext(Dispatchers.IO) { app.linux.raiz.resolve("usr/bin/git").isFile && s.fotos.mudados().isNotEmpty() }); drena()
    }

    // ---------- os comandos que o app faz sozinho ----------

    private suspend fun escolheUm(titulo: String, itens: List<Pair<String, String>>) = Visor(sessao!!).escolhe(Oficina.Escolha(titulo, itens, false, false)).quais.firstOrNull()
    private fun diz(texto: Int, vararg args: Any) { blocos += DeAviso(app.getString(texto, *args)) }

    /** /todo: acrescenta, uma tarefa por linha; sozinho, mostra a lista, risca, tira e manda fazer. */
    fun tarefas(t: String) {
        val s = sessao ?: return
        val novas = t.lines().map { limpa(it).trim().replace(Regex("^(?:[-*•]|\\d+[.)])\\s+(?:\\[[ x]\\]\\s*)?"), "").trim() }.filter { it.isNotEmpty() }
        fun muda(l: List<Pair<Tarefas.Verbo, String>>) { plano = Tarefas.muda(plano, emptyList(), l).first.orEmpty(); s.mudaTarefas(l, trabalhando) }
        if (novas.isNotEmpty()) { muda(novas.map { Tarefas.Verbo.POE to it }); diz(if (trabalhando) R.string.k_todo_ja else R.string.k_todo_depois); return }
        if (plano.isEmpty()) { diz(R.string.k_todo_nada); return }
        app.escopo.launch {
            val abertas = plano.count { it.status != "completed" }; val fazer = abertas > 0 && !trabalhando; val lista = plano
            val i = escolheUm(app.getString(R.string.k_todo_titulo, lista.size - abertas, lista.size), (if (fazer) listOf(app.getString(R.string.k_todo_fazer) to "") else emptyList()) + lista.map { "${when (it.status) { "completed" -> "✓"; "in_progress" -> "▸"; else -> "·" }} ${it.step}" to "" }) ?: return@launch
            if (fazer && i == 0) { envia(app.getString(R.string.k_todo_pedido)); return@launch }
            val p = lista[if (fazer) i - 1 else i]; val feita = p.status == "completed"
            when (escolheUm(p.step, listOf(app.getString(if (feita) R.string.k_todo_refazer else R.string.k_todo_feita) to "", app.getString(R.string.k_todo_tirar) to ""))) {
                0 -> muda(listOf((if (feita) Tarefas.Verbo.POE else Tarefas.Verbo.FEITO) to p.step)); 1 -> muda(listOf(Tarefas.Verbo.TIRA to p.step)) }
        }
    }

    /** /secrets: os valores dos .env que o modelo não vê. show e hide mudam um; on e off, a proteção inteira. */
    fun segredos(t: String) {
        if (t == "on" || t == "off") { app.protege(t == "on"); diz(if (t == "on") R.string.k_seg_on else R.string.k_seg_off); return }
        if (app.semSegredos) { diz(R.string.k_seg_off); return }
        fun muda(nome: String, mostra: Boolean) { app.mostraSegredo(projeto, nome, mostra); diz(if (mostra) R.string.k_seg_mostra else R.string.k_seg_esconde, nome) }
        app.escopo.launch {
            val l = withContext(Dispatchers.IO) { dados?.segredos().orEmpty() }; val livres = app.segredosAVista(projeto).orEmpty(); val nome = t.substringAfter(' ', "").trim()
            if (l.isEmpty()) { diz(R.string.k_seg_nada); return@launch }
            if (t.startsWith("show ") || t.startsWith("hide ")) { if (l.any { it.first == nome }) muda(nome, t.startsWith("show")) else diz(R.string.k_seg_nao_ha, nome); return@launch }
            escolheUm(app.getString(R.string.k_seg_titulo), l.map { (n, f) -> n to "$f · ${app.getString(if (n in livres) R.string.k_seg_vista else R.string.k_seg_escondido)}" })?.let { muda(l[it].first, l[it].first !in livres) }
        }
    }

    /** /schedule: marca um pedido para depois; sozinho, mostra os marcados e tira um. */
    fun agenda(t: String) {
        app.escopo.launch {
            val formato = java.text.DateFormat.getDateTimeInstance(java.text.DateFormat.MEDIUM, java.text.DateFormat.SHORT)
            fun regra(x: Agenda.Item) = when (x.tipo) { Agenda.Tipo.CADA -> app.getString(R.string.k_ag_cada, android.text.format.DateUtils.formatElapsedTime(x.ms / 1000), formato.format(x.quando)); Agenda.Tipo.DIA -> app.getString(R.string.k_ag_dia, "%02d:%02d".format(x.hora / 60, x.hora % 60)); else -> formato.format(x.quando) }
            if (t.isBlank()) {
                val l = withContext(Dispatchers.IO) { app.agenda.lista() }; if (l.isEmpty()) { diz(R.string.k_ag_nada); return@launch }
                val x = l[escolheUm(app.getString(R.string.k_ag_titulo), l.map { it.texto.take(200) to "${regra(it)} · ${app.nomeDe(it.projeto)}" }) ?: return@launch]
                withContext(Dispatchers.IO) { app.agenda.tira(x.id) }; Despertador.marca(app); diz(R.string.k_ag_tirou, x.texto.take(200)); return@launch
            }
            if (projeto == NOVO) { diz(R.string.k_ag_projeto); return@launch }
            val q = try { Agenda.le(t, System.currentTimeMillis(), Idioma.atual(app) == "en") } catch (e: Agenda.NaoLi) {
                blocos += DeAviso(app.getString(when (e.motivo) { "data" -> R.string.k_ag_data; "passou" -> R.string.k_ag_passou; "curto" -> R.string.k_ag_curto; "longo" -> R.string.k_ag_longo; else -> R.string.k_ag_quando }, e.trecho) + "\n" + app.getString(R.string.k_ag_como), erro = true); return@launch }
            if (q.resto.isBlank()) { diz(R.string.k_ag_como); return@launch }
            val x = Agenda.Item(UUID.randomUUID().toString(), projeto, conversa, q.resto, q.tipo, q.quando, q.ms, q.hora)
            withContext(Dispatchers.IO) { app.agenda.poe(x) }; Despertador.marca(app); diz(R.string.k_ag_marcado, regra(x))
        }
    }

    /** /best 3 pedido: o mesmo pedido em tentativas separadas, para ficar com a melhor. */
    fun melhor(t: String) {
        val s = sessao ?: return; val m = app.modelo ?: return; val p = Melhor.le(t)
        if (p == null) { diz(R.string.k_best_como); return }
        if (trabalhando) { diz(R.string.k_ocupado, "best"); return }
        if (m.agente != null) { blocos += DeAviso(app.getString(R.string.so_nossos), erro = true); return }
        if (planejando) { diz(R.string.k_best_plano); return }
        if (projeto == NOVO) { diz(R.string.k_ag_projeto); return }
        if (faltaMotor(m)) return
        segundoPlano?.cancel(); sugestoes = emptyList(); blocos += DaPessoa("/best $t")
        roda {
            val lista = if (p.modelos.isEmpty()) emptyList() else withContext(Dispatchers.IO) { app.catalogo() }
            val ditos = p.modelos.map { x -> val q = lista.firstOrNull { it.slug == x || it.slug == x.substringBeforeLast(':') } ?: throw IllegalArgumentException(app.getString(R.string.k_best_modelo, x)); q to (if (q.slug == x) q.padrao else x.substringAfterLast(':')) }
            val quem = List(p.n) { i -> if (ditos.isEmpty()) m to esforcoDe(m) else ditos[i % ditos.size] }
            val comando = withContext(Dispatchers.IO) { p.confere?.let { conferencias.edit().putString("best $projeto", it).commit() }; conferencias.getString("best $projeto", null)?.ifBlank { null } }
            if (escolheUm(app.getString(R.string.k_best_gasta, p.n), listOf(app.getString(R.string.k_best_comecar) to "${quem.map { Agente.nomeDe(it.first.slug) }.distinct().joinToString()} · ${comando ?: app.getString(R.string.k_best_sem)}")) != 0) return@roda
            val fazendo = arrayOfNulls<String>(p.n)
            val l = s.tentativas(quem, p.texto, comando) { i, x -> val faz: () -> Unit = { fazendo[i] = x.take(40); agora = fazendo.withIndex().filter { it.value != null }.joinToString(" · ") { "${it.index + 1}: ${it.value}" } }; poe(faz) }
            drena(); agora = ""
            fun conta(x: Melhor.Tentativa) = listOfNotNull(if (x.erro != null) app.getString(R.string.k_best_erro, x.erro) else if (x.fim == null) app.getString(R.string.k_best_terminou) else app.getString(if (x.passou) R.string.k_best_passou else R.string.k_best_nao_passou, x.fim),
                if (x.mudou.isEmpty()) app.getString(R.string.sem_mudancas) else "${app.resources.getQuantityString(R.plurals.mudados, x.mudou.size, x.mudou.size)} +${x.conta.first} −${x.conta.second}", app.getString(R.string.u_tokens, x.tokens.toString()), android.text.format.DateUtils.formatElapsedTime(x.ms / 1000)).joinToString(" · ")
            blocos += DeAviso(withContext(Dispatchers.Default) { l.joinToString("\n") { "${it.i + 1}. ${Agente.nomeDe(it.modelo.slug)}: ${conta(it)}" } })
            val servem = l.filter { it.serve }.sortedByDescending { it.passou }; if (servem.isEmpty()) { diz(R.string.k_best_nenhuma); return@roda }
            var julgou = servem.size < 2
            while (true) {
                val itens = servem.map { app.getString(R.string.k_best_aplicar, it.i + 1) to conta(it) } + servem.map { app.getString(R.string.k_best_diff, it.i + 1) to it.texto.take(100).replace('\n', ' ') } + if (julgou) emptyList() else listOf(app.getString(R.string.k_best_comparar) to Agente.nomeDe(m.slug))
                val i = escolheUm(app.getString(if (comando != null && servem.none { it.passou }) R.string.k_best_nenhuma_passou else R.string.k_best_qual), itens) ?: run { diz(R.string.k_best_nada); return@roda }
                if (i < servem.size) {
                    val t0 = servem[i]; s.adota(p.texto, t0, l.size, comando); if (t0.texto.isNotBlank()) blocos += DoAgente(t0.texto).apply { pronto = true }
                    diz(R.string.k_best_no_projeto, t0.i + 1); return@roda
                }
                if (i < 2 * servem.size) { blocos += DeAviso(servem[i - servem.size].diff.take(60_000), desenho = true); continue }
                julgou = true; agora = app.getString(R.string.k_best_comparando); val entre = servem.filter { it.passou }.ifEmpty { servem }
                val v = Melhor.juizo(s.leitura(m, Dados.julgar, withContext(Dispatchers.Default) { Melhor.material(p.texto, entre, comando) }).first, entre); agora = ""
                if (v == null) diz(R.string.k_best_sem_juizo) else diz(R.string.k_best_juizo, Agente.nomeDe(m.slug), v.first.i + 1, v.second)
            }
        }
    }

    /** /add-dir: junta outro projeto a esta conversa, ou tira. */
    fun pastas(t: String) {
        val d = dados ?: return; if (projeto == NOVO) { diz(R.string.k_ag_projeto); return }
        app.escopo.launch {
            val todos = withContext(Dispatchers.IO) { app.projetos().filter { it != projeto && !app.estante.ehSolta(it) } }; if (todos.isEmpty()) { diz(R.string.k_dir_nenhum); return@launch }
            val tem = app.pastasDe(chave)
            val p = (if (t.isBlank()) escolheUm(app.getString(R.string.k_dir_titulo), todos.map { app.nomeDe(it) to if (it in tem) app.getString(R.string.k_dir_junta) else "" })?.let { todos[it] } else todos.firstOrNull { it.equals(t, true) || app.nomeDe(it).equals(t, true) }.also { if (it == null) diz(R.string.k_dir_nao_ha, t) }) ?: return@launch
            app.juntaPasta(chave, p, p !in tem); d.pastas = app.pastasDe(chave).map { app.pastaDe(it).canonicalFile }; diz(if (p in tem) R.string.k_dir_saiu else R.string.k_dir_entrou, app.nomeDe(p))
        }
    }

    /** /packages on|off. */
    fun pacotes(t: String) { val sim = if (t == "on" || t == "off") t == "on" else !app.olhaPacotes; app.conferePacotes(sim); diz(if (sim) R.string.k_pac_sim else R.string.k_pac_nao) }
    /** /decisions on|off, ou escolhe entre os modelos de decisão do OpenRouter. */
    fun decisoes(t: String) {
        if (app.openRouter.chave == null) { diz(R.string.k_dec_sem); return }
        fun usa(m: String) { app.julgaCom(m); conferente.recomeca(); if (m.isEmpty()) diz(R.string.k_dec_nao) else diz(R.string.k_dec_sim, m) }
        if (t == "off") { usa(""); return }; if (t == "on") { usa(Conferente.JUIZ); return }
        app.escopo.launch {
            val outros: List<String> = try { withContext(Dispatchers.IO) { Conferente.juizes() } } catch (_: IOException) { emptyList() }
            val l = listOf("", Conferente.JUIZ) + outros.filter { it != Conferente.JUIZ }
            escolheUm(app.getString(R.string.k_dec_titulo), l.map { (if (it.isEmpty()) app.getString(R.string.k_dec_desligar) else it) to (if (it == app.juiz) app.getString(R.string.k_dec_agora) else "") })?.let { usa(l[it]) }
        }
    }

    /** /discuss: os modelos conversam entre si, e o da conversa conclui. */
    fun discute(modelos: List<Modelo>, assunto: String) {
        val s = sessao ?: return; val m = app.modelo ?: return
        if (trabalhando) { diz(R.string.k_ocupado, "discuss"); return }
        if (m.agente != null) { blocos += DeAviso(app.getString(R.string.so_nossos), erro = true); return }
        blocos += DaPessoa("/discuss ${modelos.joinToString(",") { Agente.nomeDe(it.slug) }} $assunto")
        roda { val pedido = s.discute(modelos, assunto) { quem, dito -> val faz: () -> Unit = { blocos += DoAgente("**$quem**\n\n$dito").apply { pronto = true } }; poe(faz) }; drena(); pede(s, m, JsonPrimitive(pedido)) }
    }

    /** O modelo e o esforço que a escolha automática deu ao último pedido. */
    private var escolhido: Pair<Modelo, String?>? = null

    /** Ao revisar: desfaz um trecho da mudança, ou o arquivo inteiro com `linha` null, e conta ao agente. */
    fun recusa(x: Mudanca, linha: Int?) {
        val s = sessao ?: return; if (trabalhando) return
        app.escopo.launch {
            try { withContext(Dispatchers.IO) {
                val f = pasta.canonicalFile.resolve(x.arquivo).canonicalFile; val antes = s.fotos.antes().let { a -> require(f in a) { x.arquivo }; a[f] }; val t = linha?.let { Diferenca.trecho(x.linhas, it) }
                if (t == null) { if (antes == null) f.delete() else { f.parentFile?.mkdirs(); f.writeBytes(antes) } } else {
                    val novo = Diferenca.recusa(antes?.decodeToString().orEmpty(), f.readText(), x.linhas, t); if (antes == null && novo.isBlank()) f.delete() else f.writeText(novo) }
                s.recusou(listOf(if (t == null) "${x.arquivo}: every change" else x.linhas.slice(t).let { l -> "${x.arquivo}:${l.first().numero} ${l.take(6).joinToString(" / ") { "${it.tipo} ${it.texto.trim().take(120)}" }}${if (l.size > 6) " (and ${l.size - 6} more lines)" else ""}" }))
            } } catch (e: CancellationException) { throw e } catch (e: Exception) { blocos += DeAviso(emPalavras(e), erro = true) }
            mudancas = withContext(Dispatchers.IO) { medeMudancas() }
        }
    }

    private val conferencias get() = app.getSharedPreferences("conferencias", android.content.Context.MODE_PRIVATE)
    /** O que a pessoa ligou para o fim dos pedidos: /check auto no projeto, /verify on e /choices on em todos. */
    private suspend fun noFim(s: Sessao, onde: String, nome: String, sempre: Boolean = false): String? = if (!app.linux.instalado || !(sempre || withContext(Dispatchers.IO) { conferencias.getBoolean(onde, false) })) null else try { naOficina(s, nome, "") } catch (e: CancellationException) { throw e } catch (e: Exception) {
        val faz: () -> Unit = { blocos += DeAviso(emPalavras(e)) }; poe(faz); null } // o pedido já acabou: uma conferência com defeito não o derruba
    /** Os comandos da CLI que rodam com o código dela (android/comandos.mjs). */
    fun daCli(nome: String, arg: String) {
        val s = sessao ?: return
        if (trabalhando) { blocos += DeAviso(app.getString(R.string.k_ocupado, nome)); return }
        segundoPlano?.cancel(); sugestoes = emptyList()
        blocos += DaPessoa("/$nome $arg".trim())
        if (!app.linux.instalado) { blocos += DeAviso(app.getString(R.string.b_linux), erro = true); return }
        if (projeto == NOVO) { blocos += DeAviso(app.getString(R.string.sem_mudancas)); return }
        roda {
            val pedido = naOficina(s, nome, arg); drena()
            val modelo = app.modelo
            if (pedido != null && modelo != null && !faltaMotor(modelo)) pede(s, modelo, JsonPrimitive(pedido))
        }
    }
    /** Roda um deles e devolve o que ele quer mandar ao agente, se houver. */
    private suspend fun naOficina(s: Sessao, nome: String, arg: String): String? {
        val raiz = pasta.canonicalFile
        val mudados = withContext(Dispatchers.IO) { s.fotos.mudados().entries.filter { it.key.startsWith(raiz) }.associate { it.key.relativeTo(raiz).path to it.value } }
        if (nome == "auto" && mudados.isEmpty()) return null
        val r = s.historico.registro; val visor = Visor(s)
        val fim = withContext(Dispatchers.Default) { oficina.comando(Oficina.Comando(nome, arg, mudados, r.pedidoMaisNovo, r.passaram.toList(), Idioma.atual(app), app.permissao == Permissao.SEM_PERGUNTAS, conversa, s.doPedido(),
            r.ficha("(not available to you)", s.historico.lista().toList()), if (nome == "why") outrasCom(arg) else emptyList()), visor) }
        withContext(Dispatchers.IO) { for ((k, v) in listOf(projeto to fim.auto, TODOS to fim.leituras)) if (conferencias.getBoolean(k, false) != v) conferencias.edit().putBoolean(k, v).commit() }
        fim.abre?.let { withContext(Dispatchers.Main) { app.abreConversa(projeto, it) } }
        return fim.pedido
    }
    /** As outras conversas deste projeto que citam o arquivo de "src/a.js:42", da mais nova para a mais velha. Uma que não o cita não o escreveu. */
    private fun outrasCom(alvo: String): List<Triple<String, Long, String>> { var cabem = 30_000_000L; val nome = alvo.substringBeforeLast(':').replace('\\', '/').substringAfterLast('/').trim(' ', '"', '\'', '@')
        return conversas.listFiles { f -> f.name.endsWith(".jsonl") && f.name != "$conversa.jsonl" }.orEmpty().sortedByDescending { it.lastModified() }.mapNotNull { f ->
            if (nome.isEmpty() || f.length() > cabem) null else f.readText().takeIf { nome in it }?.let { cabem -= f.length(); Triple(f.name.removeSuffix(".jsonl"), f.lastModified(), it) } } }
    private inner class Visor(val s: Sessao) : Oficina.Mostra {
        private fun naTela(faz: () -> Unit) = poe(faz)
        override fun mostra(tom: String, texto: String) = naTela { blocos += DeAviso(texto, erro = tom == "erro", desenho = tom == "desenho") }
        override fun anda(texto: String) = naTela { agora = if (texto == "git") app.getString(R.string.k_git) else texto }
        override suspend fun le(instrucoes: String, conteudo: String): Pair<String, Int> { val m = app.modelo
            if (m == null || m.agente != null) throw IOException(app.getString(R.string.so_nossos)); return s.leitura(m, instrucoes, conteudo) }
        override suspend fun escolhe(e: Oficina.Escolha): Oficina.Escolhido = withContext(Dispatchers.Main) {
            val q = Consulta(listOf(Questao(e.titulo, e.varios, e.itens.map { Questao.Opcao(it.first, it.second, "") })), doComando = true, livre = e.livre)
            drena(); consulta = q; Trabalho.atualiza(app)
            val dito = try { q.resposta.await().firstOrNull() } finally { consulta = null; Trabalho.atualiza(app) }
            val quais = e.itens.indices.filter { e.itens[it].first in q.escolhidas }
            if (quais.isEmpty()) Oficina.Escolhido(texto = dito) else Oficina.Escolhido(if (e.varios) quais else quais.take(1))
        }
    }

    /** Os servidores MCP abrem no primeiro pedido, e de novo quando a lista muda. Um que falha não impede o trabalho. */
    private suspend fun ligaMcp() {
        val ligou = lugar.vezDoMcp.withLock {
            // Sem rede no começo, um servidor ficaria de fora a conversa inteira: quem falhou tem outra chance.
            if (lugar.mcpLido == app.mcpVez && (mcp.retratos.none { it.estado == EstadoMcp.FALHOU && it.transporte != "stdio" } || System.currentTimeMillis() - lugar.mcpTentou < 120_000)) return
            val l = withContext(Dispatchers.IO) { app.servidoresDe(projeto) }; val deNovo = lugar.mcpLido == app.mcpVez; lugar.mcpLido = app.mcpVez; lugar.mcpTentou = System.currentTimeMillis()
            if (l.any { it.ligado }) agora = app.getString(R.string.mcp_ligando)
            try { mcp.liga(l) } catch (e: CancellationException) { lugar.mcpLido = 0; throw e }; agora = ""
            if (deNovo) emptyMap() else mcp.estado.toMap()
        }
        for ((n, e) in ligou) if (e.isNotEmpty()) blocos += DeAviso(app.getString(R.string.mcp_falhou, n, mcp.falhas[n]?.let { app.diz(it) } ?: e), erro = true)
        if (!avisouMcp) { avisouMcp = true; val n = withContext(Dispatchers.IO) { app.pendentesMcp(projeto).size }; if (n > 0) blocos += DeAviso(app.resources.getQuantityString(R.plurals.m_projeto_traz, n, n)) }
    }
    private var avisouMcp = false
    /** Liga o que falta, sem mandar nada ao modelo: a tela de MCP mostra o que cada um oferece. */
    fun olhaMcp() { app.escopo.launch { runCatching { ligaMcp(); agora = "" } } }
    fun religaMcp(nome: String) { app.escopo.launch { withContext(Dispatchers.Default) { runCatching { mcp.religa(nome) } } } }
    /** Os prompts dos servidores ligados, como comandos: /servidor:prompt. */
    val promptsMcp get() = mcp.retratos.flatMap { r -> r.prompts.map { Triple("${r.nome}:${it.nome}", r.nome, it) } }
    /** O servidor escreve o pedido, e ele vai como da pessoa. */
    fun usaPrompt(servidor: String, p: PromptMcp, args: JsonObject, falhou: (Exception) -> Unit) { app.escopo.launch { try { val r = withContext(Dispatchers.Default) { mcp.prompt(servidor, p.nome, args, ouvinte) }
        envia(if (r is JsonArray) r.mapNotNull { it.jsonObject.texto("text") }.joinToString("\n") else textoDe(r), (r as? JsonArray).orEmpty().mapNotNull { it.jsonObject.texto("image_url") }, rotulo = "/$servidor:${p.nome}") } catch (e: CancellationException) { throw e } catch (e: Exception) { falhou(e) } } }
    val ouvinte = object : OuvinteMcp { override suspend fun responde(p: PedidoMcp): RespostaMcp = withContext(Dispatchers.Main) { val x = PerguntaMcp(p); pedidoMcp = x; try { x.resposta.await() } finally { if (pedidoMcp === x) pedidoMcp = null } } }
    /** Põe na fila, ou manda já se nada está rodando. */
    fun enfileira(t: String) { if (trabalhando) filaDePedidos += t else envia(t) }
    /** /goal continue: o que ficou aberto, ou o que a pessoa interrompeu. */
    fun objetivo(t: String) {
        val r = sessao?.historico?.registro
        val o = if (t.trim() == "continue") (r?.objetivo ?: r?.pausado)?.let { Objetivo(it) } else Objetivo.le(t).takeIf { it.texto.isNotBlank() }
        if (o == null) { blocos += DeAviso(app.getString(R.string.objetivo_nenhum)); return }
        if (trabalhando) { blocos += DeAviso(app.getString(R.string.objetivo_ocupado)); return }
        if (app.modelo?.agente != null) { blocos += DeAviso(app.getString(R.string.so_nossos), erro = true); return }
        envia(o.texto, rotulo = "/goal ${t.trim()}", objetivo = o)
    }
    fun emTime(t: String) { if (app.modelo?.agente != null) blocos += DeAviso(app.getString(R.string.so_nossos), erro = true) else if (!trabalhando) envia(t, rotulo = "/team $t", emTime = true) else envia(t) }

    /** Outros modelos leem a mudança; o principal confere cada achado no código antes de contar. */
    fun revisaCom(modelos: List<Modelo>, foco: String) {
        val s = sessao ?: return; val modelo = app.modelo ?: return
        if (trabalhando) return
        if (modelo.agente != null) { blocos += DeAviso(app.getString(R.string.so_nossos), erro = true); return }
        blocos += DaPessoa("/review with ${modelos.joinToString { Agente.nomeDe(it.slug) }}${if (foco.isBlank()) "" else " · $foco"}")
        roda {
            agora = app.getString(R.string.revisando)
            val pedido = try { s.revisa(modelos.map { it to null }, foco) } catch (_: SemMudancas) { blocos += DeAviso(app.getString(R.string.sem_mudancas)); return@roda }
            if (pedido == null) blocos += DeAviso(app.getString(R.string.revisao_limpa)) else s.turno(JsonPrimitive(pedido), modelo, app.esforco)
        }
    }

    private fun roda(faz: suspend () -> Unit) {
        sono?.cancel(); usado = System.currentTimeMillis()
        maosDele.comeca(); trabalhando = true; dormeAte = 0; app.mudouTrabalho(); agora = ""; mudancas = emptyList(); pasta.setLastModified(System.currentTimeMillis())
        Trabalho.liga(app)
        tarefa = app.escopo.launch {
            var fim = app.getString(R.string.pronto); var bateu = false
            try { faz() } catch (e: CancellationException) { blocos += DeAviso(app.getString(R.string.parado)); fim = "" } catch (e: Exception) {
                fim = emPalavras(e); bateu = (e as? ErroApi)?.tipo == ErroApi.Tipo.LIMITE
                blocos += DeAviso(fim, erro = true, refaz = e !is AgenteParou && e !is PedeLogin && e !is HookRecusou, entra = e is PedeLogin && app.modelo?.let { Agente.motorDe(it) }?.temContas == true)
            } finally {
                withContext(NonCancellable) {
                    drena(); withTimeoutOrNull(5000) { maosDele.termina() }
                    (blocos.lastOrNull { it is DoAgente } as DoAgente?)?.pronto = true
                    blocos.filterIsInstance<DaAcao>().filter { it.estado == Estado.RODANDO }.forEach { it.estado = Estado.FALHOU }
                    pergunta = null; consulta = null; planoPronto = null; senha = null; agora = ""
                    ramo = withContext(Dispatchers.IO) { Repositorio.ramoDe(pasta) }
                    mudancas = withContext(Dispatchers.IO) { medeMudancas() }
                    if (app.estante.ehSolta(projeto) && withContext(Dispatchers.IO) { pasta.walkTopDown().onEnter { it.name != ".git" }.any { it.isFile } }) app.estante.firma(projeto)
                    app.modelo?.takeIf { it.doOpenCode }?.let { val conta = DoOpenCode.conta(it); if (conta in app.contasDele) app.olhaLimites(listOf(conta), forca = bateu, deQuem = this@Motor) else if (app.contasDele.isEmpty()) app.olhaOpenCode() }
                    trabalhando = false; dormeAte = 0; app.mudouTrabalho(); usado = System.currentTimeMillis(); app.mudouLista(); if (ligados().isNotEmpty()) Trabalho.segura(app)
                    Trabalho.acabou(app, this@Motor, fim)
                    if (fim == app.getString(R.string.pronto) && filaDePedidos.isNotEmpty()) { envia(filaDePedidos.removeAt(0)); return@withContext }
                    if (fim == app.getString(R.string.pronto)) depois() // parado ou com erro, a fila espera
                    // Um agente parado ocupa centenas de megabytes; a conversa dele continua no próximo pedido.
                    sono = app.escopo.launch { delay(180_000); withContext(Dispatchers.IO) { dormem() } }
                }
            }
        }
    }
    private var sono: Job? = null
    /** Espera o limite do plano voltar: até lá não há o que calcular, e o celular pode dormir. */
    @Volatile var dormeAte = 0L; private set
    /** Nada dela continua rodando. Fora da thread principal. */
    fun fecha() { sono?.cancel(); sessao?.fecha(); fechaConexoes(); oficina.fecha() }
    /** Encerra os programas dos agentes de fora, que voltam no próximo pedido. Fora da thread principal. */
    fun dormem() { sessao?.dormem(); oficina.dorme(); mcp.dorme(); synchronized(this) { provedores.values.toList() }.forEach { it.dorme() } }
    /** `foco`: o que o resumo não pode perder. `ficam`: o que volta por inteiro. */
    fun compacta(foco: String? = null, ficam: List<Peca> = emptyList()) {
        val s = sessao ?: return; val m = app.modelo ?: return
        m.agente?.let { a -> if (!trabalhando && comandosDele.any { it.nome == "compact" }) envia("/compact") else if (!trabalhando) blocos += DeAviso(app.getString(R.string.agente_compacta, a.nome)); return } // a conversa é dele
        if (!trabalhando && blocos.isNotEmpty()) roda { s.compacta(m, app.esforco, foco, ficam, manual = true) }
    }
    val temModelo get() = app.modelo != null
    private val dele get() = app.modelo?.agente?.let { sessao?.doAgente(it.id) }
    /** Os comandos do agente de fora escolhido, depois que ele abre. */
    val comandosDele get() = dele?.comandos.orEmpty()
    val memoriaDele get() = dele?.memoria
    fun planeja(sim: Boolean) { planejando = sim; sessao?.planejando = sim }
    fun respondeConsulta(r: List<String?>) { consulta?.resposta?.complete(r) }
    fun respondePlano(r: Resposta) { planoPronto?.resposta?.complete(r) }
    fun para() { tarefa?.cancel() }
    fun continua() = envia(app.getString(R.string.continue_))
    fun responde(r: Resposta) { pergunta?.resposta?.complete(r); pergunta = null; Trabalho.atualiza(app) }

    private fun medeMudancas(): List<Mudanca> = sessao?.fotos?.mudados().orEmpty().map { (f, antes) ->
        val velho = antes?.decodeToString().orEmpty(); val novo = if (f.isFile) f.readBytes().decodeToString() else ""
        val l = if ('\u0000' in velho.take(8000) || '\u0000' in novo.take(8000)) emptyList() else Diferenca.linhas(velho, novo)
        val (mais, menos) = Diferenca.conta(l)
        Mudanca(f.relativeToOrSelf(pasta.canonicalFile).path, l, mais, menos)
    }
    fun desfaz() {
        if (trabalhando) return
        app.escopo.launch {
            val ficaram = withContext(Dispatchers.IO) { sessao?.let { s -> val l = s.fotos.desfaz().map { it.relativeToOrSelf(pasta.canonicalFile).path }; s.historico.guarda(Item.aviso("The user undid the file changes of the last request with the app's undo button. The files are as they were before it." + (if (l.isEmpty()) "" else " Except ${l.joinToString()}: another conversation changed them later, so they were left as they are.") + " Do not redo them unless asked.")); l } }.orEmpty()
            mudancas = emptyList(); blocos += DeAviso(app.getString(R.string.desfeito) + if (ficaram.isEmpty()) "" else "\n" + app.getString(R.string.desfez_menos, ficaram.joinToString()))
        }
    }

    fun emPalavras(e: Exception): String = when {
        e is PedeLogin -> app.getString(R.string.agente_login, e.agente)
        e is AgenteFalhou -> app.getString(R.string.agente_parou, e.agente, e.cause?.let { app.diz(it) } ?: e.message.also { _ -> app.anota(e, Falhas.Tipo.APARECEU) })
        e is HookRecusou -> app.getString(R.string.x_hook_recusou, e.motivo)
        e is HookParou -> app.getString(R.string.x_hook_parou, e.motivo)
        e is ChegouNoTeto -> app.getString(R.string.x_teto_parou, e.teto.toString())
        e is AgenteParou -> app.getString(R.string.erro_repetiu)
        else -> app.conhecido(e) ?: when (e) {
            is ErroApi -> app.getString(R.string.erro_servidor, e.message)
            is IOException -> app.getString(R.string.erro_rede, e.message ?: e.javaClass.simpleName)
            else -> e.message ?: e.toString()
        }
    }

    // ---------- o que o laço conta ----------

    /** O que o laço contou e a tela ainda não mostrou, na ordem: um StringBuilder (texto dele) ou algo a fazer. */
    private val fila = ArrayDeque<Any>()
    private var marcado = false
    /** Um comando que imprime muito manda centenas de pedaços: juntos, a tela os recebe de uma vez. */
    private class Saida(val id: String, val t: StringBuilder)

    /** Os pedaços chegam às centenas por segundo; a tela os recebe juntos, umas 25 vezes por segundo. */
    private fun poe(oque: Any) {
        val marca = synchronized(fila) {
            val ultimo = fila.lastOrNull()
            if (oque is Saida && ultimo is Saida && ultimo.id == oque.id) ultimo.t.append(oque.t).also { if (it.length > 60_000) it.delete(0, it.length - 20_000) } else if (oque is String && ultimo is StringBuilder) ultimo.append(oque) else fila += if (oque is String) StringBuilder(oque) else oque
            !marcado.also { marcado = true }
        }
        if (marca) app.escopo.launch(Dispatchers.Main) { delay(if (!app.aVista) 1000L else 40L + ((blocos.lastOrNull() as? DoAgente)?.texto?.length ?: 0) / 150); drena() } // resposta comprida: menos redesenhos, menos bateria
    }
    private fun drena() {
        val prontos = synchronized(fila) { marcado = false; fila.toList().also { fila.clear() } }
        for (x in prontos) if (x is StringBuilder) (blocos.lastOrNull() as? DoAgente ?: DoAgente().also { blocos += it }).texto += x.toString() else if (x is Saida) (blocos.lastOrNull { it is DaAcao && it.chamada == x.id } as DaAcao?)?.let { it.saida = (it.saida + x.t).takeLast(20_000) } else @Suppress("UNCHECKED_CAST") (x as () -> Unit)()
    }

    private inner class Olho : Tela {
        override suspend fun confereNoFim(): String? = sessao?.let { noFim(it, projeto, "auto") }
        private fun naTela(faz: () -> Unit) = poe(faz)
        override fun texto(pedaco: String) = poe(pedaco)
        override fun mensagem() = naTela { (blocos.lastOrNull() as? DoAgente)?.pronto = true; agora = ""; blocos += DoAgente() }
        private val pensando = StringBuilder()
        override fun raciocinio(pedaco: String) {
            pensando.append(pedaco)
            if ('\n' in pedaco || pedaco.endsWith("**")) { val t = pensando.toString().trim().lines().last().replace("*", "").trim().take(120); if (t.isNotEmpty()) naTela { agora = t } }
        }
        /** Tira o texto pela metade: da fila, por ser o que vem depois da última coisa feita, e da tela. */
        override fun descarta() = naTela { while ((blocos.lastOrNull() as? DoAgente)?.pronto == false) blocos.removeAt(blocos.lastIndex) }
        override fun comecou(a: Acao) = naTela { (blocos.lastOrNull() as? DoAgente)?.pronto = true; agora = ""; if (a.nome != "update_plan") { val novo = DaAcao(a.id, a.nome, a.args, a.dele); val i = if (a.dele) blocos.indexOfLast { it is DaAcao && it.chamada == a.id && it.estado == Estado.RODANDO } else -1; if (i >= 0) blocos[i] = novo else blocos += novo } } // no ACP, o alvo chega depois do começo
        override fun saida(id: String, pedaco: String) = poe(Saida(id, StringBuilder(pedaco)))
        override fun acabou(id: String, resultado: JsonElement, falhou: Boolean) { val texto = textoDe(resultado); val imagem = imagemDe(resultado); naTela {
            acao(id)?.let { it.estado = if (falhou || (!it.dele && ruim(it.nome, texto))) Estado.FALHOU else Estado.FEITO; it.saida = texto.take(20_000); it.imagem = imagem }
        } }
        private fun acao(id: String) = blocos.lastOrNull { it is DaAcao && it.chamada == id } as DaAcao?
        override fun plano(passos: List<Passo>) = naTela { plano = passos }
        override fun cota(c: Cota) = app.mediuChatGpt(c, this@Motor)
        override fun recado(chave: String, args: List<String>) = naTela { RECADOS[chave]?.let { blocos += DeAviso(app.getString(it, *args.toTypedArray())) } }
        override suspend fun passouDoTeto(teto: Teto): Boolean { val sim = app.getString(R.string.x_teto_sim, teto.toString()); return espera(Consulta(listOf(Questao(app.getString(R.string.x_teto_pergunta, teto.toString()), false, listOf(Questao.Opcao(sim, "", ""), Questao.Opcao(app.getString(R.string.parar), "", ""))))), { consulta = it }) { it.resposta.await() }.firstOrNull() == sim }
        override fun cobrou(motivos: List<String>) = naTela { blocos += DeAviso(app.getString(R.string.cobrou, motivos.joinToString(" · ") { app.getString(when (it) { "resposta" -> R.string.cobrou_resposta; "plano" -> R.string.cobrou_plano; "conferir" -> R.string.cobrou_conferir; else -> R.string.cobrou_ligado }) })) }
        override fun time(agentes: List<Ajudante>) { val r = agentes.map { RetratoDoAgente(it.nome, it.estado, if (it.estado == Ajudante.Estado.PERGUNTOU) it.duvida else it.fazendo.ifEmpty { it.tarefa }) }; naTela { time = r } }
        override fun objetivo(v: Objetivo.Veredito?) = naTela { if (v == null) agora = app.getString(R.string.objetivo_conferindo) else blocos += DeAviso(app.getString(when (v.estado) { Objetivo.Estado.DONE -> R.string.objetivo_feito; Objetivo.Estado.MISSING -> R.string.objetivo_falta; Objetivo.Estado.BLOCKED -> R.string.objetivo_travado; Objetivo.Estado.PRAZO -> R.string.objetivo_prazo }) + if (v.itens.isEmpty()) "" else "\n${v.itens}") }
        override fun uso(u: Uso) = naTela { dolares += u.dolares }
        override fun tentaDeNovo(erro: IOException, emMs: Long) = naTela { if (emMs > 120_000) { dormeAte = System.currentTimeMillis() + emMs; Trabalho.dorme(app, dormeAte) }; agora = app.getString(R.string.tentando, (emMs + 999) / 1000) }
        override fun compactou(antes: Int, depois: Int) = naTela { blocos += DeAviso(app.getString(R.string.compactou)) }
        override suspend fun responde(perguntas: List<Questao>) = espera(Consulta(perguntas), { consulta = it }) { it.resposta.await() }.also { r -> naTela { blocos += DaPessoa(perguntas.mapIndexed { i, q -> "${q.pergunta}\n${r[i] ?: app.getString(R.string.voce_decide)}" }.joinToString("\n\n")) } }
        override suspend fun senha(comando: String, linha: String): String? = espera(PedidoDeSenha(comando, linha), { senha = it }) { it.resposta.await() }
        override suspend fun pedeMcp(p: PedidoMcp): RespostaMcp = espera(PerguntaMcp(p), { pedidoMcp = it }) { it.resposta.await() }
        override suspend fun aprovaPlano(plano: String): Resposta = espera(PlanoPronto(plano), { planoPronto = it }) { it.resposta.await() }.also { r -> naTela { blocos += DoAgente(plano).apply { pronto = true }; if (r !is Resposta.Nao) planejando = false else if (r.porque.isNotEmpty()) blocos += DaPessoa(r.porque) } }
        private suspend fun <T : Any, R> espera(x: T, poe: (T?) -> Unit, aguarda: suspend (T) -> R): R = withContext(Dispatchers.Main) {
            drena(); poe(x); Trabalho.atualiza(app)
            try { aguarda(x) } finally { poe(null); Trabalho.atualiza(app) }
        }
        override suspend fun aprova(a: Acao): Resposta = withContext(Dispatchers.Main) {
            drena()
            val p = Pergunta(a)
            pergunta = p
            Trabalho.atualiza(app)
            // Ele está usando outro app, na frente da pessoa: a pergunta aparece por cima dele também, e vale a primeira resposta.
            val porCima = if (a.nome == "use_app" && !app.aVista && a.de == null) app.escopo.launch { app.telefone.perguntaPorCima(a.id, titulo(app, a), frase(app, a.nome, a.args))?.let { sim -> withContext(Dispatchers.Main) { p.resposta.complete(if (sim) Resposta.Sim else Resposta.Nao()) } } } else null
            try { p.resposta.await() } finally { porCima?.cancel(); if (pergunta === p) { pergunta = null; Trabalho.atualiza(app) } }
        }
    }

    /** A faixa do ajudante tem um Parar: é o mesmo do cartão de escrever. */
    val maosDele by lazy { app.telefone.celular { app.naTela { para() } } }
    private inner class Maos : Aparelho {
        override val ambiente get() = app.ambiente
        override suspend fun pagina(raiz: File, a: Args) = app.navegador.abre(raiz, a)
        override suspend fun joga(raiz: File, a: Args, anda: (String) -> Unit) = app.navegador.joga(raiz, a, anda)
        override suspend fun desenha(raiz: File, a: Args) = app.navegador.desenha(raiz, a)
        override val github get() = app.gitHub
        override val musica: (suspend (Args) -> String) = { a -> app.tocador.pede(a) }
        override val telefone: (suspend (Args) -> String) = { a -> app.telefone.faz(a, maosDele) }
        override val celular get() = maosDele.takeIf { app.telefone.estado.let { it.tela && !it.velho } }
        override fun achaApp(nome: String) = app.telefone.acha(nome)
        override val desenhista get() = app.desenhista
        override suspend fun emPng(imagem: ByteArray): ByteArray = withContext(Dispatchers.Default) { val b = android.graphics.BitmapFactory.decodeByteArray(imagem, 0, imagem.size) ?: throw IllegalArgumentException("the image came in a format this phone cannot read")
            java.io.ByteArrayOutputStream().also { b.compress(android.graphics.Bitmap.CompressFormat.PNG, 100, it) }.toByteArray() }
    }

    private companion object {
        /** Em `conferencias`, o que vale para todos os projetos. Nenhuma pasta tem este nome. */
        const val TODOS = "*"
        fun imagemDe(e: JsonElement?): String? = (e as? JsonArray)?.firstNotNullOfOrNull { it.jsonObject.texto("image_url") }?.substringAfter("base64,", "")?.ifEmpty { null }
        /** Um comando "/" manda um texto longo; na conversa aparece só o nome dele. */
        val RECADOS = mapOf("agente_limite" to R.string.a_limite, "solto" to R.string.k_solto, "juiz_falhou" to R.string.k_dec_falhou,"hook_diz" to R.string.x_hook_diz, "hook_falhou" to R.string.x_hook_falhou, "hook_falhou_barrou" to R.string.x_hook_falhou_barrou, "hook_encerrei" to R.string.x_hook_encerrei, "hook_continuar" to R.string.x_hook_continuar, "hook_compacta" to R.string.x_hook_compacta,
            "regra_segurou" to R.string.x_regra_segurou, "regra_voltou" to R.string.x_regra_voltou, "regra_exige" to R.string.x_regra_exige, "regra_desisti" to R.string.x_regra_desisti)
        val ROTULOS = mapOf(Dados.revisar to "/review", Dados.explicar to "/explain", Dados.iniciar to "/init")
        fun ruim(nome: String, saida: String) = nome == "shell" && !saida.endsWith("[exit code 0]") && !saida.endsWith("You are told when it ends.]")

        /** A conversa guardada de volta em blocos. */
        fun blocosDe(itens: List<Item>): List<Bloco> {
            val saida = ArrayList<Bloco>()
            val abertas = HashMap<String, DaAcao>(); val deAgentes = HashSet<String>()
            for (i in itens) when {
                i.ehDeHook -> {}
                i.tipo == "message" && i.papel == "user" -> { val partes = i.json["content"] as? JsonArray; val n = partes?.count { it.jsonObject.texto("type") == "input_image" } ?: 0
                    saida += DaPessoa(if (partes == null) ROTULOS[i.texto] ?: i.texto else partes.mapNotNull { it.jsonObject.texto("text") }.joinToString("\n"), n).apply { hora = i.em } }
                i.tipo == "message" && i.papel == "assistant" -> saida += DoAgente(i.texto).apply { pronto = true; hora = i.em }
                i.ehChamada && i.nome == Sessao.FALA -> deAgentes += i.chamada
                i.chamada in deAgentes -> i.texto.substringAfter(Sessao.RESPOSTA, "").let { if (it.isNotBlank()) saida += DoAgente(it).apply { pronto = true } }
                i.ehChamada && i.nome == "present_plan" -> runCatching { Ferramentas.valida(i.nome, i.bruto) }.getOrNull()?.let { saida += DoAgente(it.texto("plan").orEmpty()).apply { pronto = true } }
                i.ehChamada && i.json.texto("namespace")?.startsWith("mcp_") == true -> DaAcao(i.chamada, "${i.json.texto("namespace")!!.removePrefix("mcp_")}: ${i.nome}", runCatching { Json.parseToJsonElement(i.bruto).jsonObject }.getOrDefault(JsonObject(emptyMap()))).also { saida += it; abertas[i.chamada] = it }
                i.ehChamada && i.nome != "update_plan" && i.nome != "ask_user" -> runCatching { Ferramentas.valida(i.nome, i.bruto) }.getOrNull()?.let { a -> DaAcao(i.chamada, i.nome, a).also { saida += it; abertas[i.chamada] = it } }
                i.tipo.endsWith("_call_output") -> abertas.remove(i.chamada)?.let { b -> val t = i.texto; b.imagem = imagemDe(i.json["output"]); b.saida = t.take(20_000); b.estado = if (t.startsWith("Error:") || t.startsWith(Registro.NEGADO) || t.startsWith("Interrupted") || ruim(b.nome, t)) Estado.FALHOU else Estado.FEITO }
            }
            return saida
        }
    }
}
