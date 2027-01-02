package dev.newcodex.app

import android.app.Application
import android.content.Context
import android.security.keystore.KeyGenParameterSpec
import android.security.keystore.KeyProperties
import android.util.Base64
import androidx.compose.runtime.getValue
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.setValue
import androidx.core.content.edit
import dev.newcodex.nucleo.*
import androidx.compose.runtime.mutableStateListOf
import androidx.compose.runtime.mutableStateMapOf
import kotlinx.coroutines.sync.Mutex
import java.io.File
import java.security.KeyStore
import javax.crypto.Cipher
import javax.crypto.KeyGenerator
import javax.crypto.SecretKey
import javax.crypto.spec.GCMParameterSpec
import kotlinx.coroutines.*
import kotlinx.serialization.json.*

/** O que vive enquanto o processo vive: contas, projetos e as conversas abertas. A tela pode sumir; isto não. */
class App : Application() {
    val escopo = CoroutineScope(SupervisorJob() + Dispatchers.Main.immediate)
    val guarda by lazy { Cofre(this) }
    /** As contas do ChatGPT da pessoa, na ordem em que entraram, e a que as conversas novas usam. Cada conversa fica na conta em que nasceu: o raciocínio cifrado só abre lá. */
    var contasChatGpt by mutableStateOf(listOf("chatgpt")); private set
    var contaPadrao by mutableStateOf("chatgpt"); private set
    private val asContas = java.util.concurrent.ConcurrentHashMap<String, ContaChatGpt>()
    fun chatGptDe(id: String) = asContas.getOrPut(id) { ContaChatGpt(guarda, id = id) }
    val chatGpt get() = chatGptDe(contaPadrao)
    private fun gravaContas() = prefs.edit { putString("contasChatGpt", contasChatGpt.joinToString("\n")); putString("contaPadrao", contaPadrao) }
    fun usaConta(id: String) { contaPadrao = id; catalogoLido = 0L to emptyList(); gravaContas(); contas++ }
    /** Uma conta a mais só entra na lista depois do login. */
    fun novaConta(): ContaChatGpt = chatGptDe("chatgpt-" + generateSequence(2) { it + 1 }.first { "chatgpt-$it" !in contasChatGpt })
    fun entrou(c: ContaChatGpt) { if (c.id !in contasChatGpt) contasChatGpt = contasChatGpt + c.id; usaConta(c.id) }
    suspend fun saiDaConta(id: String) { chatGptDe(id).sai(); if (id != "chatgpt") contasChatGpt = contasChatGpt - id; if (contaPadrao == id) contaPadrao = contasChatGpt.firstOrNull { chatGptDe(it).email != null } ?: "chatgpt"; catalogoLido = 0L to emptyList(); gravaContas(); contas++ }
    /** /account numa pasta: as conversas novas deste projeto usam esta. */
    fun contaDo(projeto: String): String = prefs.getString("conta $projeto", null)?.takeIf { it in contasChatGpt } ?: contaPadrao
    fun ligaConta(projeto: String, id: String?) = prefs.edit { putString("conta $projeto", id) }
    /** A de uma conversa. Sem registro, ela é da primeira: só existia essa. */
    fun contaDaConversa(chave: String): String? = prefs.getString("conta de $chave", null)
    fun guardaConta(chave: String, id: String) { if (contaDaConversa(chave) == null) prefs.edit { putString("conta de $chave", id) } }

    /** Claude pela API, com a chave da pessoa. */
    val anthropic by lazy { ContaAnthropic(guarda) }
    fun modelosDaAnthropic(): List<Modelo> = if (anthropic.chave == null) emptyList() else prefs.getString("modelosDaAnthropic", "")!!.split(',').let { l -> Anthropic.todos().filter { it.slug in l } }
    suspend fun conectaAnthropic(k: String) { val l = anthropic.usa(k); prefs.edit { putString("modelosDaAnthropic", l.joinToString(",") { it.slug }) }; withContext(Dispatchers.Main) { catalogoLido = 0L to emptyList(); contas++; if (modelo == null) escolhe(l.first()) } }
    val openRouter by lazy { ContaOpenRouter(guarda) }
    val suasRegras: File get() = filesDir.resolve("AGENTS.md")
    val explorador by lazy { Explorador(filesDir.resolve("lixeira")).also { e -> Thread { runCatching { e.esvazia(24 * 3_600_000L) } }.start() } }
    val navegador by lazy { Navegador(this) }
    var gitHub: GitHub?
        get() = guarda.le("github")?.split('\n')?.let { GitHub(it[0], it[1].toLong(), it[2], it.getOrElse(3) { "" }) }
        set(c) = guarda.grava("github", c?.let { "${it.login}\n${it.id}\n${it.token}\n${it.vence}" })
    val gitHubApi by lazy { GitHubApi({ gitHub }) }
    private val prefs by lazy { getSharedPreferences("ajustes", MODE_PRIVATE) }
    /** As conversas abertas, de todos os projetos, e a que está à frente em cada um. Várias trabalham ao mesmo tempo. */
    private val motores = mutableStateListOf<Motor>()
    private val aFrente = mutableStateMapOf<String, Motor>()
    val estante by lazy { Estante(filesDir.resolve("conversas"), filesDir.resolve("estante.json")) { escritor.execute(it) } }
    /** Uma gravação de cada vez, na ordem. */
    private val escritor = java.util.concurrent.Executors.newSingleThreadExecutor { Thread(it, "grava").apply { isDaemon = true } }
    /** Muda quando a lista de conversas muda: a gaveta relê. */
    var listaVez by mutableStateOf(0); private set
    fun mudouLista() { listaVez++ }
    /** As que terminaram sem a pessoa ver. */
    val novas = mutableStateListOf<String>()

    /** Muda quando se entra ou sai de uma conta: as telas releem. */
    var contas by mutableStateOf(0)
    var modelo by mutableStateOf<Modelo?>(null); private set
    var esforco by mutableStateOf<String?>(null); private set
    var permissao by mutableStateOf(Permissao.PERGUNTA); private set
    var projeto by mutableStateOf<String?>(null); private set
    /** A tela está à vista: aí a aprovação aparece nela, e não numa notificação. */
    @Volatile var aVista = false
    /** O que a primeira tela precisa já foi lido. O Keystore leva centenas de milésimos num celular lento. */
    var pronto by mutableStateOf(false); private set
    private fun aquece() {
        escopo.launch(Dispatchers.IO) { runCatching { for (n in contasChatGpt + listOf("openrouter", "anthropic", "github", "mcp")) guarda.le(n); Dados.ferramentas; estante.nomeDe(""); linux.instalado; medidor; runCatching { filesDir.resolve("cota.json").readText() }.getOrNull()?.let(Cota::le)?.let { cota = it }; runCatching { filesDir.resolve("cota-chatgpt.json").readText() }.getOrNull()?.let(Cota::le)?.let { cotaChatGpt = it }; leModelosDele()
            val nomes = prefs.getString("contasDele", null)?.lines()?.mapNotNull { l -> l.split('\t').takeIf { it.size == 2 }?.let { it[0] to it[1] } }?.toMap().orEmpty(); val ditos = runCatching { Limites.le(filesDir.resolve("limites.json").readText()) }.getOrDefault(emptyList()); naTela { contasDele = nomes; limites.putAll(ditos.associateBy { it.id }) } }
            // Quem já usa o app não é apresentado a ele.
            if (!prefs.getBoolean("apresentado", false)) { if (runCatching { conectado }.getOrDefault(false)) prefs.edit { putBoolean("apresentado", true) } else etapa = 0 }
            pronto = true; withContext(Dispatchers.Main) { Despertador.vez(this@App) } }
        escopo.launch(Dispatchers.IO) { runCatching { anotaSaidas() }; runCatching { aqueceRede() }; filesDir.resolve(APAGAR).apagaTudo() } // o que não deu tempo de apagar
    }
    /** Sai da frente na hora, e é apagado depois: um node_modules tem dezenas de milhares de arquivos. */
    private fun joga(vararg l: File) {
        val lixo = filesDir.resolve(APAGAR).apply { mkdirs() }
        val idos = l.map { f -> val n = lixo.resolve("${System.nanoTime()}"); if (f.renameTo(n)) n else f }
        escopo.launch(Dispatchers.IO) { idos.forEach { it.apagaTudo() } }
    }

    // ---------- pedidos que o celular interrompeu ----------

    /** Conversas que trabalhavam quando o Android encerrou o app, até a pessoa abrir cada uma. */
    private val interrompidas = java.util.concurrent.ConcurrentHashMap.newKeySet<String>()
    @Volatile var morte: Fundo.Morte? = null; private set
    private fun emCurso() = prefs.edit { putStringSet("emCurso", trabalhando.map { it.chave }.toSet() + interrompidas) }
    fun mudouTrabalho() = emCurso()
    fun foiInterrompida(chave: String) = interrompidas.remove(chave).also { if (it) emCurso() }
    private fun confereMorte() {
        interrompidas += prefs.getStringSet("emCurso", null).orEmpty()
        escopo.launch {
            morte = withContext(Dispatchers.IO) { Fundo.morte(this@App) }
            if (interrompidas.isEmpty()) return@launch
            delay(3000) // aberto pela pessoa, a própria conversa conta
            if (!aVista) for (k in interrompidas) { val p = k.substringBefore('/'); if (pastaDe(p).isDirectory) Trabalho.interrompeu(this@App, k, nomeDe(p)) }
        }
    }
    // ---------- uso das assinaturas ----------

    val medidor by lazy { Medidor(filesDir.resolve("uso-chatgpt.json")) }
    /** O que se sabe do plano do Claude, e do ChatGPT pelo Codex. null: ainda nada, ou a conta não tem limites de plano. */
    var cota by mutableStateOf<Cota?>(null); private set
    var cotaChatGpt by mutableStateOf<Cota?>(null); private set
    private fun sabeChatGpt(c: Cota?) { cotaChatGpt = c; escritor.execute { val f = filesDir.resolve("cota-chatgpt.json"); if (c == null) f.delete() else f.writeText(c.texto()) }; Quadro.atualiza(this) }
    fun mediuChatGpt(c: Cota, deQuem: Motor) = naTela { sabeChatGpt(c); avisaDaCota(c.janelas, "ChatGPT", deQuem) }
    var cotaErro by mutableStateOf<Exception?>(null); private set
    var medindo by mutableStateOf(false); private set
    private var avisadas = emptySet<String>()
    private fun sabe(c: Cota?) { cota = c; escritor.execute { val f = filesDir.resolve("cota.json"); if (c == null) f.delete() else f.writeText(c.texto()) }; Quadro.atualiza(this) }
    /** Uma conversa contou quanto já foi. Perto do fim, a pessoa é avisada uma vez por janela. */
    fun mediu(novas: List<Janela>, deQuem: Motor) = naTela {
        sabe((cota ?: Cota(null, emptyList(), 0, parcial = true)).com(novas, System.currentTimeMillis()))
        avisaDaCota(novas, "Claude", deQuem)
    }
    private fun avisaDaCota(novas: List<Janela>, qual: String, deQuem: Motor) {
        for (j in novas) if (j.usado >= 80) { val k = "$qual/${j.id}/${j.volta}/${if (j.usado >= 95) 95 else 80}"; if (k !in avisadas) { avisadas = avisadas + k; deQuem.avisa(getString(R.string.u_aviso, nomeDaJanela(this, j.id), por(j.usado), qual) + j.volta?.let { " " + getString(R.string.u_volta, quandoVolta(this, it)) }.orEmpty()) } }
    }
    /** O que cada conta ligada no OpenCode disse do plano dela, e como ela se chama. */
    val limites = androidx.compose.runtime.mutableStateMapOf<String, Limite>()
    var contasDele by mutableStateOf<Map<String, String>>(emptyMap()); private set
    var limitesOcupado by mutableStateOf(false); private set
    var limitesErro by mutableStateOf<Exception?>(null); private set
    private val medidores = java.util.concurrent.ConcurrentHashMap<String, Medidor>()
    fun medidorDe(conta: String): Medidor? = if (conta.isEmpty()) null else medidores.getOrPut(conta) { Medidor(filesDir.resolve("uso-oc-${conta.filter { it.isLetterOrDigit() || it == '-' || it == '.' }}.json")) }
    fun conheceContas(l: List<ProvedorDele>) {
        conheceModelos("opencode", l.flatMap { it.modelos }); contasDele = l.filter { it.ligado && !it.gratis }.associate { it.id to it.nome }; limites.keys.retainAll(contasDele.keys)
        prefs.edit { putString("contasDele", contasDele.entries.joinToString("\n") { "${it.key}\t${it.value}" }) }; guardaLimites()
    }
    private fun guardaLimites() { val t = Limites.texto(limites.values.toList()); escritor.execute { filesDir.resolve("limites.json").writeText(t) } }
    /** Pergunta de novo às contas `so`, ou a todas. Abre um programa no Linux, e por isso não repete a cada mensagem. `deQuem`: a conversa que recebe o aviso de que está acabando. */
    fun olhaLimites(so: List<String> = emptyList(), forca: Boolean = false, deQuem: Motor? = null) {
        val quais = so.ifEmpty { contasDele.keys.toList() }.filter { it in contasDele }
        if (limitesOcupado || quais.isEmpty() || !linux.instalado || (!forca && quais.all { q -> limites[q]?.let { System.currentTimeMillis() - it.quando < 300_000 } == true })) return
        limitesOcupado = true; limitesErro = null
        escopo.launch { try {
            for (l in Limites.consulta(ambiente, aqui, quais)) { val novo = l.depoisDe(limites[l.id]); limites[l.id] = novo; if (deQuem != null && l.erro == null) avisaDaCota(novo.janelas, contasDele[l.id] ?: l.id, deQuem) }
            guardaLimites()
        } catch (e: java.io.IOException) { limitesErro = e } finally { limitesOcupado = false } }
    }

    // ---------- imagens ----------

    /** Quem gera imagens: "" (o app escolhe), "codex" ou um modelo do OpenRouter. */
    var imagensPor by mutableStateOf(""); private set
    fun desenhaCom(qual: String) { imagensPor = qual; prefs.edit { putString("imagensPor", qual) } }
    /** Instalado e com alguém conectado. Só se olha se o arquivo do login existe. */
    private val temCodexLigado get() = linux.instalado && Agente.TODOS.first { it.id == "codex" }.em(linux) && linux.raiz.resolve("root/.codex/auth.json").isFile
    /** null: o Codex, com o plano do ChatGPT. */
    val desenhista: Desenhista? get() { val q = imagensPor; return if (q == "codex" || openRouter.chave == null || (q.isEmpty() && temCodexLigado)) null else Desenhista(q.ifEmpty { Desenhista.PADRAO }) { openRouter.chave } }
    fun quemDesenha(): String = desenhista?.let { getString(R.string.i_por_or, it.modelo) } ?: getString(if (temCodexLigado) R.string.i_por_codex else R.string.i_ninguem)

    /** Quanto cabe em cada Claude da assinatura, como ele informou. */
    val janelasDoClaude by lazy { JanelasDoClaude(filesDir.resolve("janelas-do-claude.json")) }
    val temClaude get() = agentes(linuxVez).any { it.id == "claude" }
    /** Pergunta ao Claude Code. Abri-lo leva alguns segundos, e por isso só quando a pessoa olha. */
    fun mede(forca: Boolean = false) {
        if (medindo || !temClaude || (!forca && cota?.let { !it.parcial && System.currentTimeMillis() - it.quando < 120_000 } == true)) return
        medindo = true; cotaErro = null
        escopo.launch { try { sabe(Cota.pergunta(ambiente, filesDir.resolve("projetos").apply { mkdirs() }.canonicalFile)) } catch (e: java.io.IOException) { cotaErro = e } finally { medindo = false } }
    }

    // ---------- erros e atualização ----------

    val atualizacoes by lazy { Atualizacoes(this) }
    val falhas by lazy { Falhas(filesDir.resolve("erros/erros.json"), atualizacoes.nome, { guarda.segredos() }) }
    /** Muda quando um erro é anotado ou apagado: a tela relê. */
    var errosVez by mutableStateOf(0)
    var detecta by mutableStateOf(true); private set
    fun detecta(sim: Boolean) { detecta = sim; prefs.edit { putBoolean("detectar", sim) } }
    /** Um erro que a pessoa viu. Pode ser chamado enquanto a tela se desenha: o mesmo erro só conta uma vez. */
    fun anota(e: Throwable, tipo: Falhas.Tipo) { if (detecta) escopo.launch(Dispatchers.IO) { if (runCatching { falhas.guarda(e, tipo) }.getOrDefault(false)) naTela { errosVez++ } } }

    /** O convite para liberar o trabalho com a tela apagada, uma vez. */
    var convidaFundo by mutableStateOf(false); private set
    fun viuFundo() { convidaFundo = false; prefs.edit { putBoolean("fundoVisto", true) } }

    // ---------- idioma e apresentação ----------

    private var falados: android.content.res.Resources? = null
    override fun attachBaseContext(base: Context) = super.attachBaseContext(Idioma.veste(base))
    override fun getResources(): android.content.res.Resources = falados ?: super.getResources()
    /** O app vive mais que as telas: as notificações e os avisos também mudam de idioma. */
    fun falaDeNovo() { falados = Idioma.veste(createConfigurationContext(android.content.res.Resources.getSystem().configuration)).resources }
    /** Em que passo da apresentação se está. -1: em nenhum. Fica aqui porque trocar de idioma refaz a tela. */
    var etapa by mutableStateOf(-1)
    fun apresentou() { etapa = -1; prefs.edit { putBoolean("apresentado", true) } }

    override fun onCreate() {
        super.onCreate()
        detecta = prefs.getBoolean("detectar", true); vigiaQuedas()
        Idioma.comeca(this)
        if (applicationInfo.flags and android.content.pm.ApplicationInfo.FLAG_DEBUGGABLE != 0) android.os.StrictMode.setThreadPolicy(android.os.StrictMode.ThreadPolicy.Builder().detectAll().penaltyLog().build())
        val p = prefs; contasChatGpt = p.getString("contasChatGpt", "chatgpt")!!.lines(); contaPadrao = p.getString("contaPadrao", "chatgpt")!!; aquece(); confereMorte(); convidaFundo = !p.getBoolean("fundoVisto", false)
        p.getString("modelo", null)?.let { s ->
            // Na 0.5.0, "@claude" era o Claude Code com as ferramentas dele.
            modelo = if (s.startsWith("@claude")) ClaudeDoPlano.TODOS[if ("sonnet" in s) 1 else 0] else Modelo(s, p.getInt("contexto", 128_000), p.getString("esforcos", "")!!.split(',').filter { it.isNotEmpty() }, p.getString("padrao", null), p.getBoolean("imagens", true), p.getString("verbosidade", null), p.getBoolean("temRapido", false))
        }
        recentes = p.getString("recentes", "")!!.lines().filter { it.isNotEmpty() }.ifEmpty { listOfNotNull(modelo?.slug) }
        autoEsforco = p.getBoolean("autoEsforco", false); autoModelo = p.getBoolean("autoModelo", false)
        horas = p.getBoolean("horas", false); bichinho = p.getBoolean("bichinho", false); nomeDoBichinho = p.getString("nomeDoBichinho", "")!!
        olhaPacotes = p.getBoolean("olhaPacotes", true); juiz = p.getString("juiz", Conferente.JUIZ)!!
        rapido = p.getBoolean("rapido", false); jogo = p.getBoolean("jogo", false); planejador = leModelo(p.getString("planejador", null)); semSegredos = p.getBoolean("semSegredos", false); liberados = p.getStringSet("segredosLiberados", emptySet())!!.toSet()
        esforco = p.getString("esforco", null)
        conselheiro = leModelo(p.getString("conselheiro", null))
        sugerir = p.getBoolean("sugerir", true); aprender = p.getBoolean("aprender", true); teto = p.getString("teto", null)?.let(Teto::le); limiteDeContexto = p.getInt("limiteDeContexto", 0).takeIf { it > 0 }
        imagensPor = p.getString("imagensPor", "")!!
        permissao = Permissao.entries.firstOrNull { it.name == p.getString("permissao", null) } ?: Permissao.PERGUNTA
        projeto = p.getString("projeto", null)?.takeIf { pastaDe(it).isDirectory } ?: NOVO
    }

    /** O modelo que opina quando o principal pede (ask_advisor). null: nenhum. */
    var conselheiro by mutableStateOf<Modelo?>(null); private set
    fun aconselhaCom(m: Modelo?) { conselheiro = m; prefs.edit { putString("conselheiro", m?.let(::emTexto)) }; motores.forEach { it.mudouConselheiro() } }
    private fun emTexto(m: Modelo) = listOf(m.slug, m.contexto, m.esforcos.joinToString(","), m.padrao.orEmpty(), m.imagens, m.verbosidade.orEmpty()).joinToString("\n")
    private fun leModelo(t: String?) = t?.split('\n')?.takeIf { it.size == 6 }?.let { (s, c, e, d, i) -> Modelo(s, c.toIntOrNull() ?: 128_000, e.split(',').filter { x -> x.isNotEmpty() }, d.ifEmpty { null }, i == "true") }

    /** /dual: quem planeja. O modelo escolhido implementa. */
    var planejador by mutableStateOf<Modelo?>(null); private set
    fun planejaCom(m: Modelo?) { planejador = m; prefs.edit { putString("planejador", m?.let(::emTexto)) }; motores.forEach { it.mudouModos() } }
    /** /fast, nos modelos que têm o modo rápido. */
    var rapido by mutableStateOf(false); private set
    fun acelera(sim: Boolean) { rapido = sim; prefs.edit { putBoolean("rapido", sim) }; motores.forEach { it.mudouModos() } }
    /** /game: o modo Game Dev. */
    var jogo by mutableStateOf(false); private set
    fun joga(sim: Boolean) { jogo = sim; prefs.edit { putBoolean("jogo", sim) }; motores.forEach { it.mudouModos() } }

    /** /effort auto e /model auto: um modelo leve escolhe antes de cada pedido. Escolher um nível ou um modelo volta a fixar. */
    var autoEsforco by mutableStateOf(false); private set
    var autoModelo by mutableStateOf(false); private set
    fun escolheSozinho(esforco: Boolean = autoEsforco, modelo: Boolean = autoModelo) { autoEsforco = esforco; autoModelo = modelo; prefs.edit { putBoolean("autoEsforco", esforco); putBoolean("autoModelo", modelo) } }

    /** /schedule: os pedidos marcados. Rodam na conversa em que foram feitos, ou numa nova se ela foi apagada, com a permissão que estiver valendo. */
    val agenda by lazy { Agenda(filesDir.resolve("agendados.json")) }
    fun rodaAgendado(x: Agenda.Item) {
        if (!pastaDe(x.projeto).isDirectory) return
        val m = motorDe("${x.projeto}/${x.conversa}") ?: novoMotor(x.projeto, estante.arquivoDe(x.projeto, x.conversa).takeIf { it.isFile })
        Trabalho.avisa(this, nomeDe(x.projeto), getString(R.string.k_ag_agora, x.texto.take(200)), m)
        m.quandoAbrir { m.avisa(getString(R.string.k_ag_agora, x.texto.take(200))); if (x.texto.startsWith("/goal ") && !m.trabalhando) m.objetivo(x.texto.removePrefix("/goal ")) else m.enfileira(x.texto) }
    }

    /** /add-dir: os outros projetos juntos a cada conversa. Um que foi apagado sai sozinho. */
    fun pastasDe(chave: String): List<String> = prefs.getStringSet("pastas $chave", emptySet())!!.filter { pastaDe(it).isDirectory }.sorted()
    fun juntaPasta(chave: String, p: String, sim: Boolean) { val l = pastasDe(chave).toSet(); prefs.edit { putStringSet("pastas $chave", if (sim) l + p else l - p) } }
    /** /timestamps: a hora de cada pedido e resposta. */
    var horas by mutableStateOf(false); private set
    fun mostraHoras(sim: Boolean) { horas = sim; prefs.edit { putBoolean("horas", sim) } }
    /** /buddy: o companheiro ao lado da caixa. O nome é o que a pessoa deu; vazio, o dele. */
    var bichinho by mutableStateOf(false); private set
    var nomeDoBichinho by mutableStateOf(""); private set
    fun chamaBichinho(sim: Boolean, nome: String = nomeDoBichinho) { bichinho = sim; nomeDoBichinho = nome; prefs.edit { putBoolean("bichinho", sim); putString("nomeDoBichinho", nome) } }

    /** /packages: confere no registro público os pacotes novos antes de instalar. Sai daqui só o nome deles. */
    @Volatile var olhaPacotes = true; private set
    fun conferePacotes(sim: Boolean) { olhaPacotes = sim; prefs.edit { putBoolean("olhaPacotes", sim) } }
    /** /decisions: o modelo que julga os comandos de shell. Vazio: desligado. */
    @Volatile var juiz = Conferente.JUIZ; private set
    fun julgaCom(m: String) { juiz = m; prefs.edit { putString("juiz", m) } }

    /** /secrets: a proteção inteira, e os nomes liberados em cada projeto ("projeto\nNOME"). */
    @Volatile var semSegredos = false; private set
    @Volatile private var liberados = emptySet<String>()
    fun segredosAVista(p: String): Set<String>? = if (semSegredos) null else liberados.mapNotNull { x -> x.removePrefix("$p\n").takeIf { it != x } }.toSet()
    fun protege(sim: Boolean) { semSegredos = !sim; prefs.edit { putBoolean("semSegredos", !sim) } }
    fun mostraSegredo(p: String, nome: String, sim: Boolean) { liberados = if (sim) liberados + "$p\n$nome" else liberados - "$p\n$nome"; prefs.edit { putStringSet("segredosLiberados", liberados) } }

    val conectado get() = contas >= 0 && (chatGpt.email != null || openRouter.chave != null || anthropic.chave != null || agentes(linuxVez).isNotEmpty())

    /** Os modelos usados por último, o mais novo primeiro: trocar entre dois não pede a lista inteira. */
    var recentes by mutableStateOf(emptyList<String>()); private set
    fun escolhe(m: Modelo) {
        recentes = (listOf(m.slug) + recentes.filter { it != m.slug }).take(5); prefs.edit { putString("recentes", recentes.joinToString("\n")) }
        modelo = m; esforco = m.padrao; if (autoModelo) escolheSozinho(modelo = false)
        prefs.edit { putString("modelo", m.slug); putInt("contexto", m.contexto); putString("esforcos", m.esforcos.joinToString(",")); putString("padrao", m.padrao); putBoolean("imagens", m.imagens); putString("verbosidade", m.verbosidade); putString("esforco", m.padrao); putBoolean("temRapido", m.rapido) }
    }
    fun esforca(e: String) { esforco = e; prefs.edit { putString("esforco", e) }; if (autoEsforco) escolheSozinho(esforco = false) }
    fun permite(p: Permissao) { permissao = p; prefs.edit { putString("permissao", p.name) }; motores.forEach { it.mudouPermissao(p) } }

    // ---------- projetos ----------

    private val base get() = filesDir.resolve("projetos").apply { mkdirs() }
    fun pastaDe(nome: String) = base.resolve(nome)
    /** O nome que aparece. */
    fun nomeDe(p: String) = if (p == NOVO) getString(R.string.n_sem_projeto) else estante.nomeDe(p)
    /** Todos, também as conversas sem projeto, que têm uma pasta cada. */
    fun projetos(): List<String> = base.listFiles { f -> f.isDirectory && !f.name.startsWith(".") }.orEmpty().sortedByDescending { it.lastModified() }.map { it.name }
    fun nomeLivre(quer: String): String {
        val limpo = quer.trim().map { if (it.isLetterOrDigit() || it in " -_.") it else '-' }.joinToString("").trim('.', ' ').take(60).ifEmpty { getString(R.string.e_projeto) }
        return generateSequence(1) { it + 1 }.map { if (it == 1) limpo else "$limpo $it" }.first { !pastaDe(it).exists() }
    }
    fun cria(quer: String): String = nomeLivre(quer).also { pastaDe(it).mkdirs(); abre(it) }
    // ---------- baixar ----------

    /** Um download por vez. Continua com a tela fechada: um repositório grande leva minutos. */
    class Download(val nome: String) { var quanto by mutableStateOf(0); var erro by mutableStateOf("") }
    var baixando by mutableStateOf<Download?>(null); private set
    private var download: Job? = null
    val temDownload get() = baixando?.erro?.isEmpty() == true

    fun baixa(quer: String) {
        if (temDownload) return
        val d = Download(quer.trim()); baixando = d
        Trabalho.liga(this)
        download = escopo.launch {
            try {
                val url = Repositorio.enderecoDe(quer)
                val nome = nomeLivre(url.removeSuffix(".git").substringAfterLast('/')); val pasta = pastaDe(nome)
                try { runInterruptible(Dispatchers.IO) { Repositorio.clona(url, pasta, gitHub) { q -> escopo.launch(Dispatchers.Main) { d.quanto = q } } } }
                catch (e: Throwable) { withContext(NonCancellable + Dispatchers.IO) { pasta.apagaTudo() }; throw e }
                abre(nome); baixando = null
                Trabalho.avisa(this@App, nome, getString(R.string.baixou))
            } catch (e: CancellationException) { baixando = null } catch (e: Throwable) { if (!isActive) baixando = null else d.erro = if (e is OutOfMemoryError) getString(R.string.grande_demais) else diz(e) } finally { Trabalho.confere() }
        }
    }
    fun largaDownload() { download?.cancel(); if (!temDownload) baixando = null }

    // ---------- Linux ----------

    val linux by lazy {
        val nativos = File(applicationInfo.nativeLibraryDir.orEmpty())
        Linux(filesDir.resolve("linux"), nativos, when (nativos.name) { "arm64" -> "aarch64"; "arm" -> "armv7"; else -> nativos.name }, outras = listOf(pastaDeSkills, filesDir.resolve("saidas")))
    }
    val letraDoTerminal: android.graphics.Typeface by lazy { resources.getFont(R.font.terminal) }
    val ambiente: Ambiente get() = if (linux.instalado) linux else DoAndroid
    /** O que está sendo feito ("" nada, "linux", ou o id do pacote); `linuxVez` muda quando algo ficou pronto. */
    var linuxFazendo by mutableStateOf(""); private set
    var linuxQuanto by mutableStateOf(0); private set
    var linuxErro by mutableStateOf(""); private set
    var linuxVez by mutableStateOf(0); private set
    fun naTela(faz: () -> Unit) { escopo.launch(Dispatchers.Main) { faz() } }

    private fun noLinux(oque: String, faz: suspend () -> Unit) {
        if (linuxFazendo.isNotEmpty()) return
        linuxFazendo = oque; linuxErro = ""; linuxQuanto = 0
        Trabalho.liga(this)
        escopo.launch { try { faz() } catch (e: Exception) { linuxErro = diz(e) } finally { linuxFazendo = ""; linuxVez++; Trabalho.confere() } }
    }
    /** Instala e prova: se o proot não abrir neste aparelho, a pessoa fica sabendo agora, com o motivo. */
    fun ligaLinux() = noLinux("linux") {
        linux.instala { q -> naTela { linuxQuanto = q } }
        val r = roda("uname -m && cat /etc/alpine-release", 60)
        if (!r.endsWith("exit code 0")) { withContext(Dispatchers.IO) { linux.remove() }; throw java.io.IOException(getString(R.string.linux_falhou) + "\n\n" + r.takeLast(1500)) }
        linuxVez++
        linuxFazendo = "base"; linuxQuanto = 0
        instalaApk(Linux.PACOTES.first { it.id == "base" })
    }
    fun instalaNoLinux(p: Linux.Companion.Pacote) = noLinux(p.id) { instalaApk(p) }
    private suspend fun instalaApk(p: Linux.Companion.Pacote) { val r = roda("apk add --no-cache ${p.apk}", 1800); if (!r.endsWith("exit code 0")) throw java.io.IOException(r.takeLast(1500)) }
    private suspend fun roda(c: String, segundos: Int): String = withContext(Dispatchers.IO) { val x = Comando(linux, c, filesDir.resolve("projetos").apply { mkdirs() }.canonicalFile); if (!x.espera(segundos * 1000L)) x.para("timed out"); limpa(x.tudo()) + "\n" + (x.fim ?: "timed out") }
    fun apagaLinux() = noLinux("apaga") { lugares.values.forEach { it.terminal.fechaTudo() }; withContext(Dispatchers.IO) { motores.toList().forEach { it.dormem() }; linux.remove() } }

    /** Os modelos que as contas da pessoa alcançam. O time escolhe daqui; meia hora de validade. */
    private var catalogoLido = 0L to emptyList<Modelo>()
    suspend fun catalogo(): List<Modelo> {
        if (System.currentTimeMillis() - catalogoLido.first < 30 * 60_000) return catalogoLido.second
        val l = agentes(linuxVez).flatMap { a -> when (a.id) { "claude" -> a.comoModelos(); "opencode" -> modelosDele[a.id].orEmpty(); else -> emptyList() } } + modelosDaAnthropic() + (if (chatGpt.email != null) runCatching { ChatGpt { chatGpt.token(it) }.modelos() }.getOrDefault(emptyList()) else emptyList()) + (if (openRouter.chave != null) runCatching { OpenRouter { openRouter.chave }.modelos() }.getOrDefault(emptyList()) else emptyList())
        catalogoLido = System.currentTimeMillis() to l
        return l
    }

    // ---------- MCP ----------

    /** O texto dos servidores fica cifrado, como os logins: costuma levar um token. `mcpVez` muda quando ele muda. */
    var mcpVez by mutableStateOf(1); private set
    var mcpTexto: String
        get() = guarda.le("mcp").orEmpty()
        set(t) { ServidorMcp.le(t); guarda.grava("mcp", t.ifBlank { null }); mcpVez++ }
    /** Muda quando algum servidor liga, cai ou muda de ferramentas. */
    var mcpEstado by mutableStateOf(0); private set
    val loginMcp by lazy { LoginMcp(guarda) }
    val lojaMcp by lazy { LojaMcp() }
    val tocador by lazy { Tocador(this) }
    /** Os outros apps do celular, e o ajudante que toca neles. */
    val telefone by lazy { Telefone(this) }
    val ambienteMcp by lazy { AmbienteMcp({ ambiente }, loginMcp, ::valorMcp, filesDir.resolve("mcp"), { naTela { mcpEstado++ } }) }
    /** Os valores que as configurações citam como ${NOME}, cifrados. O token do GitHub que o app já tem se cita com o nome abaixo. */
    private fun valoresMcp() = guarda.le("mcp-valores")?.let { runCatching { Json.parseToJsonElement(it).jsonObject }.getOrNull() } ?: JsonObject(emptyMap())
    fun valorMcp(n: String): String? = if (n == GITHUB_DAQUI) gitHub?.token else valoresMcp()[n]?.let(::textoDe)
    val nomesDeValor get() = valoresMcp().keys.sorted()
    fun guardaValor(n: String, v: String?) { val t = if (v == null) valoresMcp() - n else valoresMcp() + (n to JsonPrimitive(v)); guarda.grava("mcp-valores", if (t.isEmpty()) null else JsonObject(t).toString()); mcpVez++ }
    private fun globaisMcp(): Map<String, JsonElement> = runCatching { Json.parseToJsonElement(mcpTexto.ifBlank { "{}" }).jsonObject["mcpServers"]!!.jsonObject }.getOrDefault(JsonObject(emptyMap()))
    /** `muda` recebe a configuração de agora e devolve a nova; null tira. */
    fun mudaMcp(nome: String, muda: (JsonObject) -> JsonObject?) { val l = LinkedHashMap(globaisMcp()); val n = muda(l[nome] as? JsonObject ?: JsonObject(emptyMap())); if (n == null) l.remove(nome) else l[nome] = n; mcpTexto = if (l.isEmpty()) "" else buildJsonObject { put("mcpServers", JsonObject(l)) }.toString() }
    /** O nome que sobrou, se já há um servidor com este. */
    fun nomeLivreMcp(n: String): String { val l = globaisMcp().keys; return if (n !in l) n else (2..99).map { "$n-$it" }.first { it !in l } }
    private fun conjunto(k: String) = prefs.getStringSet(k, emptySet())!!
    private fun poe(k: String, x: String, sim: Boolean) { prefs.edit { putStringSet(k, if (sim) conjunto(k) + x else conjunto(k) - x) }; mcpVez++ }
    fun valeAqui(projeto: String, nome: String) = nome !in conjunto("mcpFora:$projeto")
    fun poeAqui(projeto: String, nome: String, sim: Boolean) = poe("mcpFora:$projeto", nome, !sim)
    /** Os que o projeto traz e a pessoa ainda não decidiu. */
    fun pendentesMcp(projeto: String) = ConfigMcp.doProjeto(pastaDe(projeto)).filter { it.chave !in conjunto("mcpSim") && it.chave !in conjunto("mcpNao") }
    fun decideMcp(a: ConfigMcp.Achado, sim: Boolean) = poe(if (sim) "mcpSim" else "mcpNao", a.chave, true)
    fun esqueceMcp(a: ConfigMcp.Achado) { poe("mcpSim", a.chave, false) }
    fun aprovadosMcp(projeto: String) = ConfigMcp.doProjeto(pastaDe(projeto)).filter { it.chave in conjunto("mcpSim") }
    /** Os da pessoa, e os do projeto que ela aprovou. Lê o disco. */
    fun servidoresDe(projeto: String): List<ServidorMcp> { val meus = ServidorMcp.le(mcpTexto); return (meus + aprovadosMcp(projeto).filter { a -> meus.none { it.nome == a.nome } }.map { ServidorMcp(it.nome, it.config) }).filter { valeAqui(projeto, it.nome) } }
    fun ehMeuMcp(nome: String) = nome in globaisMcp()
    /** Esta ferramenta não pergunta mais, em conversa nenhuma. */
    fun liberaMcp(servidor: String, ferramenta: String, sim: Boolean) { if (servidor in globaisMcp()) mudaMcp(servidor) { lista(it, "allowed_tools", ferramenta, sim) } }
    fun lista(o: JsonObject, k: String, x: String, sim: Boolean): JsonObject { val l = (o[k] as? JsonArray).orEmpty().map(::textoDe).toSet().let { if (sim) it + x else it - x }; return JsonObject(if (l.isEmpty()) o - k else o + (k to JsonArray(l.map(::JsonPrimitive)))) }

    /** O servidor em que a pessoa está entrando, e o que deu errado no último. */
    var mcpEntrando by mutableStateOf<String?>(null); private set
    var mcpErro by mutableStateOf<Pair<String, Exception>?>(null)
    private var tarefaDoMcp: Job? = null
    fun entraMcp(s: ServidorMcp, pagina: String, pronto: () -> Unit) {
        if (mcpEntrando != null) return; mcpEntrando = s.nome; mcpErro = null; Trabalho.entrando = true; Trabalho.liga(this)
        tarefaDoMcp = escopo.launch { try { withContext(Dispatchers.Default) { loginMcp.entra(s, pagina) { u -> naTela { abreNoNavegador(this@App, u) } } }; pronto() } catch (e: CancellationException) { throw e } catch (e: Exception) { mcpErro = s.nome to e } finally { mcpEntrando = null; Trabalho.acabouLogin(this@App) } }
    }
    fun desisteDoMcp() { tarefaDoMcp?.cancel() }

    // ---------- agentes de fora ----------

    /** Os que estão instalados no Linux. `vez`: linuxVez, para a tela reler. */
    fun agentes(@Suppress("UNUSED_PARAMETER") vez: Int): List<Agente> = if (linux.instalado) Agente.TODOS.filter { it.em(linux) } else emptyList()
    /** Os modelos que cada um oferece, vistos da última vez: abrir o programa só para listar leva segundos. */
    val modelosDele = androidx.compose.runtime.mutableStateMapOf<String, List<Modelo>>()
    private val arquivoDosModelos get() = filesDir.resolve("agentes.json")
    private fun leModelosDele() { runCatching { kotlinx.serialization.json.Json.parseToJsonElement(arquivoDosModelos.readText()).let(Modelo::listasDe) }.getOrNull()?.let { l -> naTela { modelosDele.putAll(l) } } }
    fun conheceModelos(id: String, l: List<Modelo>) { modelosDele[id] = l; catalogoLido = 0L to emptyList(); val t = Modelo.emTexto(modelosDele.toMap()); escritor.execute { arquivoDosModelos.writeText(t) } }
    private val aqui get() = filesDir.resolve("projetos").apply { mkdirs() }.canonicalFile
    /** O motor dos modelos das contas do OpenCode, um só para todas as conversas. */
    val openCode by lazy { ServidorDoOpenCode({ ambiente }, aqui) }
    private var olhandoOpenCode = false
    /** Os modelos que as contas dele alcançam, sem a pessoa precisar abrir a tela de contas. */
    fun olhaOpenCode() { if (olhandoOpenCode || Agente.TODOS.none { it.id == "opencode" && it in agentes(linuxVez) }) return; olhandoOpenCode = true
        escopo.launch { try { val l = withContext(Dispatchers.Default) { ContasDoOpenCode.abre(ambiente, aqui).use { it.provedores() } }; conheceContas(l); olhaLimites() } catch (_: java.io.IOException) {} finally { olhandoOpenCode = false } } }

    /** A conta do ChatGPT no Codex. O login acontece no programa dele, por código; o app só mostra o endereço. */
    var codex by mutableStateOf<RetratoDele?>(null); private set
    var codexErro by mutableStateOf<Exception?>(null); private set
    var codexOcupado by mutableStateOf(false); private set
    /** Onde autorizar, e o que o Codex disse para digitar lá. */
    var codexCodigo by mutableStateOf<Pair<String, String>?>(null); private set
    private var tarefaDoCodex: Job? = null
    private fun acpDoCodex() = Acp(Agente.TODOS.first { it.id == "codex" }, ambiente, aqui)
    private fun noCodex(faz: suspend () -> Unit) {
        if (codexOcupado) return
        codexOcupado = true; codexErro = null
        tarefaDoCodex = escopo.launch { try { withContext(Dispatchers.Default) { faz() } } catch (e: CancellationException) { throw e } catch (e: PedeLogin) { codex = RetratoDele(null, emptyList()) } catch (e: java.io.IOException) { codexErro = e } finally { codexOcupado = false; codexCodigo = null } }
    }
    private suspend fun retratoDoCodex() { val r = acpDoCodex().retrato(); naTela { codex = r; if (r.modelos.isNotEmpty()) conheceModelos("codex", r.modelos); if (r.conta == null || r.cota != null) sabeChatGpt(r.cota) } }
    fun olhaCodex() = noCodex { retratoDoCodex() }
    fun entraNoCodex() { if (codexOcupado) return; Trabalho.entrando = true; Trabalho.liga(this); noCodex { try { acpDoCodex().entra { u, t -> naTela { codexCodigo = u to t } }; naTela { codexCodigo = null }; dormemOsParados(); retratoDoCodex() } finally { withContext(NonCancellable + Dispatchers.Main) { Trabalho.acabouLogin(this@App) } } } }
    fun desisteDoCodex() { tarefaDoCodex?.cancel() }
    fun saiDoCodex() = noCodex { acpDoCodex().sai(); dormemOsParados(); naTela { codex = RetratoDele(null, emptyList()); sabeChatGpt(null) } }
    /** Quem está aberto leu a conta antiga ao abrir: na próxima mensagem, abre de novo. */
    suspend fun dormemOsParados() { val l = withContext(Dispatchers.Main) { motores.filter { !it.trabalhando } }; withContext(Dispatchers.IO) { l.forEach { it.dormem() } } }
    fun tiraAgente(a: Agente) = noLinux(a.id) {
        dormemOsParados(); val r = roda(a.tira, 600); if (!r.endsWith("exit code 0")) throw java.io.IOException(r.takeLast(1500))
        modelosDele -= a.id; if (a.id == "codex") codex = null
        if (modelo?.let { Agente.motorDe(it) }?.id == a.id) { modelo = null; prefs.edit { remove("modelo") } }
    }

    /** Instala e prova: abrir a versão mostra se o programa roda neste aparelho. */
    fun instalaAgente(a: Agente) = noLinux(a.id) {
        val r = roda(a.instala, 3600); if (!r.endsWith("exit code 0")) throw java.io.IOException(r.takeLast(1500))
        val v = roda(a.confere, 120); if (!v.endsWith("exit code 0")) throw java.io.IOException(getString(R.string.agente_nao_abre, a.nome) + "\n\n" + v.takeLast(1500))
        if (modelo == null) escolhe(a.comoModelos().first()); if (a.id == "opencode") naTela { olhaOpenCode() }
    }

    // ---------- o que ele sabe ----------

    val loja by lazy { LojaDeSkills({ gitHub?.token }) }


    fun memoriaDe(p: String) = Memoria(filesDir.resolve("memoria").resolve("projetos").resolve(p), filesDir.resolve("memoria").resolve("geral"))
    val pastaDeSkills: File get() = filesDir.resolve("skills")
    fun aprendidasDe(p: String) = Aprendidas(filesDir.resolve("aprendidas/projetos").resolve(p), filesDir.resolve("aprendidas/geral"))
    fun skillsDe(p: String) = Skills(pastaDe(p), pastaDeSkills, aprendidasDe(p))

    // ---------- gostos ----------

    var sugerir by mutableStateOf(true); private set
    var aprender by mutableStateOf(true); private set
    /** O limite de gasto de cada pedido, e em quantos tokens compactar. null: sem limite, e só quando enche. */
    var teto by mutableStateOf<Teto?>(null); private set
    var limiteDeContexto by mutableStateOf<Int?>(null); private set
    fun gosta(sugere: Boolean = sugerir, aprende: Boolean = aprender) { sugerir = sugere; aprender = aprende; prefs.edit { putBoolean("sugerir", sugere); putBoolean("aprender", aprende) }; if (!sugere) motores.forEach { it.sugestoes = emptyList() } }
    fun limita(gasto: Teto? = teto, contexto: Int? = limiteDeContexto) { teto = gasto; limiteDeContexto = contexto; prefs.edit { putString("teto", gasto?.toString()); putInt("limiteDeContexto", contexto ?: 0) }; motores.forEach { it.mudouLimites() } }
    fun colecoes(@Suppress("UNUSED_PARAMETER") vez: Int): List<String> = pastaDeSkills.listFiles { f -> f.isDirectory }.orEmpty().map { it.name }.sorted()
    /** Baixa um repositório de skills. Só fica se houver alguma nele. */
    suspend fun instalaSkills(quer: String) = withContext(Dispatchers.IO) {
        val url = Repositorio.enderecoDe(quer); val pasta = pastaDeSkills.resolve(url.removePrefix("https://").removePrefix("github.com/").removeSuffix(".git").map { if (it.isLetterOrDigit() || it in "-_.") it else '-' }.joinToString(""))
        pasta.apagaTudo()
        try { runInterruptible { Repositorio.clona(url, pasta, gitHub) }; require(Skills(filesDir.resolve("nada"), pasta).lista.isNotEmpty()) { getString(R.string.sem_skills) } } catch (e: Throwable) { pasta.apagaTudo(); throw e }
    }
    fun removeSkills(nome: String) = joga(pastaDeSkills.resolve(nome))

    fun abre(nome: String) { projeto = nome; prefs.edit { putString("projeto", nome) } }
    fun apaga(nome: String) {
        motoresDe(nome).forEach(::larga); aFrente.remove(nome); novas.removeAll { it.startsWith("$nome/") }
        lugares.remove(nome)?.let { l -> l.terminal.fechaTudo(); l.servidor.para(); Thread { l.mcp.fecha() }.start() }
        estante.esquece(nome)
        joga(*listOf("projetos", "conversas", "saidas", "memoria/projetos", "aprendidas/projetos").map { filesDir.resolve(it).resolve(nome) }.filter { it.exists() }.toTypedArray())
        mudouLista()
        if (projeto == nome) abreConversa(NOVO)
    }

    // ---------- conversas ----------

    /** O que é do projeto, e não de uma conversa: o terminal e os servidores MCP, que custam memória demais para abrir um por conversa. */
    class Lugar(app: App, pasta: File) { val terminal by lazy { Terminal(app, pasta) }; /** Leem o disco: quem os toca primeiro é a conversa ao abrir, fora da thread principal. */
        val hooks by lazy { Hooks(pasta, app.filesDir.resolve("hooks.json"), app.filesDir.resolve("hooks-aprovados.json")) { app.ambiente } }
        val regras by lazy { Regras(app.filesDir.resolve("regras.json"), pasta, pasta.name) { app.ambiente } }
        val servidor = ServidorLocal(app, pasta, app.filesDir.resolve("saidas").resolve(pasta.name).resolve("dev-server.log"))
        /** Os endereços locais que respondem agora, o melhor palpite primeiro. */
        var locais by mutableStateOf(emptyList<String>())
         val mcp = Mcp(app.ambienteMcp, pasta); val vezDoMcp = Mutex(); var mcpLido = 0; var mcpTentou = 0L }
    private val lugares = HashMap<String, Lugar>()
    fun lugar(p: String) = lugares.getOrPut(p) { Lugar(this, pastaDe(p).apply { mkdirs() }.canonicalFile) }

    /** A conversa à frente no projeto; na primeira vez, a mais recente dele. */
    fun motor(nome: String): Motor = aFrente[nome] ?: novoMotor(nome, filesDir.resolve("conversas").resolve(nome).listFiles { f -> f.name.endsWith(".jsonl") }?.maxByOrNull { it.lastModified() })
    fun motoresDe(nome: String) = motores.filter { it.projeto == nome }
    fun motorDe(chave: String) = motores.firstOrNull { it.chave == chave }
    val atual get() = projeto?.let { aFrente[it] }
    private fun novoMotor(p: String, f: File?): Motor {
        val m = Motor(this, p, f); motores += m; aFrente[p] = m
        // Uma conversa parada ocupa memória à toa: ficam as últimas, e o resto volta do disco quando for aberto.
        motores.filter { it !== m && it.largavel && atual !== it }.sortedByDescending { it.usado }.drop(PARADAS).forEach { x -> if (aFrente[x.projeto] === x) aFrente.remove(x.projeto); larga(x) }
        return m
    }
    private fun larga(m: Motor) { m.para(); m.ligados().forEach(m::paraLigado); motores -= m; Thread { m.fecha() }.start() }

    /** `id` null: uma nova. Se já há uma em branco, é ela. As outras seguem trabalhando. */
    fun abreConversa(p: String, id: String? = null) {
        val ja = if (id == null) motoresDe(p).firstOrNull { it.vazia } else motorDe("$p/$id")
        if (ja != null) aFrente[p] = ja else if (id == null) novoMotor(p, null) else estante.arquivoDe(p, id).let { f -> if (!f.isFile) return; novoMotor(p, f) }
        abre(p); viu(); Trabalho.atualiza(this) // a que ficou para trás pode estar esperando uma resposta
    }
    /**
     * O primeiro pedido de uma conversa sem projeto: ela ganha uma pasta com o nome dele. Se o agente criar arquivos ali, já é um projeto; se
     * foi só uma pergunta, fica como conversa. Ninguém precisa decidir isso antes de escrever.
     */
    fun comeca(deQuem: Motor, pedido: String, envia: (Motor) -> Unit) {
        val nome = Estante.pastaPara(pedido); val p = generateSequence(1) { it + 1 }.map { if (it == 1) nome else "$nome-$it" }.first { !pastaDe(it).exists() }
        pastaDe(p).mkdirs(); estante.solta(p); val plano = deQuem.planejando; deQuem.planeja(false)
        val m = novoMotor(p, null); abre(p); m.quandoAbrir { m.planeja(plano); envia(m) }
    }
    /** A pessoa está olhando a conversa à frente: o aviso dela já não serve. */
    fun viu() { val m = atual ?: return; m.usado = System.currentTimeMillis(); novas -= m.chave; Trabalho.tira(this, m.chave) }
    /** Está na tela agora. */
    fun naFrente(m: Motor) = aVista && atual === m
    fun apagaConversa(p: String, id: String) {
        if (motorDe("$p/$id")?.trabalhando == true) return
        if (estante.ehSolta(p)) { apaga(p); return } // a pasta era só dela
        motorDe("$p/$id")?.let { m -> if (aFrente[p] === m) aFrente.remove(p); larga(m) }
        novas -= "$p/$id"; Trabalho.tira(this, "$p/$id"); estante.apaga(p, id); mudouLista()
    }
    /** O que ficou escrito quando o Android encerrou o app. */
    fun rascunhoDe(p: String): String = prefs.getString("rascunho:$p", null)?.also { prefs.edit { remove("rascunho:$p") } }.orEmpty()
    fun guardaRascunhos() { prefs.edit { for (m in aFrente.values) if (m.rascunho.isBlank()) remove("rascunho:${m.projeto}") else putString("rascunho:${m.projeto}", m.rascunho) } }

    /** Quem anunciou um endereço (o terminal, os comandos do agente, o servidor da pessoa) e ainda atende nele. */
    suspend fun olhaLocais(p: String) {
        val l = lugar(p); val ditos = listOf(l.terminal.texto()) + motoresDe(p).flatMap { it.ligados() }.map { it.c.tudo() } + l.servidor.tudo()
        val vivos = withContext(Dispatchers.IO) { ditos.flatMap { t -> Locais.enderecos(if (t.length > 60_000) t.take(30_000) + "\n" + t.takeLast(30_000) else t) }.reversed().distinctBy(Locais::porta).filter { Locais.responde(Locais.porta(it)) } }
        if (vivos != l.locais) l.locais = vivos
    }
    val temLigado get() = motores.any { it.ligados().isNotEmpty() } || lugares.values.any { it.terminal.rodando || it.servidor.rodando }
    val trabalhando get() = motores.filter { it.trabalhando }
    val esperando get() = motores.filter { it.esperaVoce }
}

private const val PARADAS = 3
private const val APAGAR = ".apagar"
/** Onde fica a conversa em branco que ainda não tem projeto. Nada é gravado nela. */
const val NOVO = ".novo"
val Context.app get() = applicationContext as App

/** Os logins, cifrados com uma chave que fica no Keystore do aparelho e não sai dele. */
class Cofre(contexto: Context) : Guarda {
    private val prefs = contexto.getSharedPreferences("cofre", Context.MODE_PRIVATE)
    private val chave: SecretKey by lazy {
        val ks = KeyStore.getInstance("AndroidKeyStore").apply { load(null) }
        ks.getKey("newcodex", null) as? SecretKey ?: KeyGenerator.getInstance(KeyProperties.KEY_ALGORITHM_AES, "AndroidKeyStore").run {
            init(KeyGenParameterSpec.Builder("newcodex", KeyProperties.PURPOSE_ENCRYPT or KeyProperties.PURPOSE_DECRYPT).setBlockModes(KeyProperties.BLOCK_MODE_GCM).setEncryptionPaddings(KeyProperties.ENCRYPTION_PADDING_NONE).build())
            generateKey()
        }
    }
    private val lidos = java.util.concurrent.ConcurrentHashMap<String, String>() // o Keystore é lento, e isto é lido a cada tela
    /** Cada pedaço comprido do que já foi lido: um token pode estar no meio de um JSON. Serve para não o escrever no registro de erros. */
    fun segredos(): Set<String> = lidos.values.flatMapTo(HashSet()) { v -> buildList { var de = -1; for (i in 0..v.length) { val dentro = i < v.length && (v[i].isLetterOrDigit() || v[i] in "-_."); if (dentro && de < 0) de = i; if (!dentro && de >= 0) { if (i - de >= 16) add(v.substring(de, i)); de = -1 } } } }

    private val escritor = java.util.concurrent.Executors.newSingleThreadExecutor { Thread(it, "cofre").apply { isDaemon = true } }

    // "": não há nada guardado. Quem já foi lido não espera por ninguém.
    override fun le(nome: String): String? = (lidos[nome] ?: abre(nome).orEmpty().let { lidos.putIfAbsent(nome, it) ?: it }).ifEmpty { null }
    @Synchronized private fun abre(nome: String): String? = prefs.getString(nome, null)?.let { t ->
        // Chave do aparelho perdida (raro): o login não volta, e a pessoa entra de novo.
        runCatching {
            val b = Base64.decode(t, Base64.NO_WRAP)
            Cipher.getInstance("AES/GCM/NoPadding").run { init(Cipher.DECRYPT_MODE, chave, GCMParameterSpec(128, b, 0, 12)); doFinal(b, 12, b.size - 12).decodeToString() }
        }.getOrNull()
    }
    /** Quem lê já vê o valor novo. Cifrar e gravar é numa fila própria: fora da thread principal, espera-se por ela. */
    override fun grava(nome: String, valor: String?) {
        lidos[nome] = valor.orEmpty()
        val t = escritor.submit { guarda(nome, valor) }
        if (android.os.Looper.myLooper() != android.os.Looper.getMainLooper()) try { t.get() } catch (e: java.util.concurrent.ExecutionException) { throw e.cause ?: e }
    }
    @Synchronized private fun guarda(nome: String, valor: String?) {
        if (valor == null) { prefs.edit(commit = true) { remove(nome) }; return }
        val c = Cipher.getInstance("AES/GCM/NoPadding").apply { init(Cipher.ENCRYPT_MODE, chave) }
        prefs.edit(commit = true) { putString(nome, Base64.encodeToString(c.iv + c.doFinal(valor.encodeToByteArray()), Base64.NO_WRAP)) }
    }
}

/** Como uma configuração de MCP cita o token do GitHub conectado no app. */
const val GITHUB_DAQUI = "NEWCODEX_GITHUB"
