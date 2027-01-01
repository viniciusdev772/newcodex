package dev.newcodex.app

import android.Manifest
import android.content.Context
import android.content.Intent
import android.graphics.Bitmap
import android.graphics.ImageDecoder
import android.net.Uri
import android.os.Build
import android.speech.RecognizerIntent
import android.util.Base64
import android.widget.Toast
import androidx.activity.compose.rememberLauncherForActivityResult
import androidx.activity.result.PickVisualMediaRequest
import androidx.activity.result.contract.ActivityResultContracts
import androidx.compose.foundation.background
import androidx.compose.foundation.border
import androidx.compose.foundation.clickable
import androidx.compose.foundation.interaction.collectIsDraggedAsState
import androidx.compose.foundation.layout.*
import androidx.compose.foundation.lazy.LazyColumn
import androidx.compose.foundation.lazy.items
import androidx.compose.foundation.lazy.rememberLazyListState
import androidx.compose.foundation.rememberScrollState
import androidx.compose.foundation.shape.CircleShape
import androidx.compose.foundation.shape.RoundedCornerShape
import androidx.compose.foundation.text.BasicTextField
import androidx.compose.foundation.verticalScroll
import androidx.compose.material3.*
import androidx.compose.runtime.*
import androidx.compose.runtime.saveable.rememberSaveable
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.draw.clip
import androidx.compose.ui.graphics.SolidColor
import androidx.compose.ui.graphics.asImageBitmap
import androidx.compose.ui.platform.LocalContext
import androidx.compose.ui.res.pluralStringResource
import androidx.compose.ui.res.stringResource
import androidx.compose.ui.text.font.FontFamily
import androidx.compose.ui.text.font.FontWeight
import androidx.compose.ui.text.style.TextOverflow
import androidx.compose.ui.unit.dp
import androidx.compose.ui.unit.sp
import dev.newcodex.nucleo.*
import java.io.ByteArrayOutputStream
import java.io.File
import kotlinx.serialization.json.JsonObject
import kotlinx.coroutines.Dispatchers
import kotlinx.coroutines.launch
import kotlinx.coroutines.withContext

@Composable fun TelaConversa(m: Motor, gaveta: () -> Unit, revisa: () -> Unit, arquivos: (File?) -> Unit, github: () -> Unit, saberes: () -> Unit, terminal: () -> Unit, mcp: () -> Unit, clona: () -> Unit, vai: (String) -> Unit, linux: () -> Unit) {
    val c = LocalContext.current; var contexto by remember { mutableStateOf(false) }
    var texto by m::rascunho; val imagens = m.imagens; var preenche by remember { mutableStateOf<Triple<String, String, PromptMcp>?>(null) }
    var ajustes by remember { mutableStateOf<Ajuste?>(null) }; var escolhe by remember { mutableStateOf<Escolhe?>(null) }; var foco by remember { mutableStateOf("") }
    val licenca = rememberLauncherForActivityResult(ActivityResultContracts.RequestPermission()) {}
    LaunchedEffect(Principal.rascunho) { Principal.rascunho?.let { texto = if (texto.isBlank()) it else "$texto\n$it"; Principal.rascunho = null } }
    var nomeia by remember { mutableStateOf(false) }; var apaga by remember { mutableStateOf(false) }
    fun roda(qual: String) = when (qual) { "review" -> comando(m, Dados.revisar, "/review") { ajustes = Ajuste.MODELO }; "explain" -> comando(m, Dados.explicar, "/explain") { ajustes = Ajuste.MODELO }; else -> comando(m, Dados.iniciar, "/init") { ajustes = Ajuste.MODELO } }
    /** Um comando sem texto, tocado na lista ou escrito inteiro. */
    fun usa(qual: String) {
        texto = ""
        when (qual) {
            "plan" -> m.planeja(!m.planejando); "new" -> c.app.abreConversa(m.projeto); "compact" -> m.compacta(); "context" -> contexto = true; "hooks", "rules", "background", "usage", "agents", "music" -> vai(qual); "setup" -> c.app.etapa = 0; "learned" -> saberes(); "learn", "budget" -> texto = "/$qual "; "suggestions" -> { c.app.gosta(sugere = !c.app.sugerir); Toast.makeText(c, if (c.app.sugerir) R.string.x_sugerir_sim else R.string.x_sugerir_nao, Toast.LENGTH_SHORT).show() }; "copy" -> copia(c, m); "export" -> leva(c, m); "undo" -> revisa(); "model" -> ajustes = Ajuste.MODELO; "files" -> arquivos(null); "github" -> github(); "memory", "skills" -> saberes(); "terminal" -> terminal(); "linux" -> linux()
            "advisor" -> escolhe = Escolhe.CONSELHEIRO; "review with" -> { foco = ""; escolhe = Escolhe.REVISORES }
            "goal", "team", "queue", "why", "discuss", "best" -> texto = "/$qual "; "mcp" -> mcp()
            "add-dir" -> m.pastas(""); "agent" -> vai("agents"); "help" -> { texto = "/"; m.foco++ }; "view" -> arquivos(null)
            "rename" -> if (m.blocos.isNotEmpty()) nomeia = true; "delete" -> if (m.blocos.isNotEmpty()) apaga = true
            "pin" -> if (m.blocos.isNotEmpty()) c.app.escopo.launch { withContext(Dispatchers.IO) { c.app.estante.fixa(m.projeto, m.conversa) }; c.app.mudouLista(); Toast.makeText(c, R.string.k_pin_feito, Toast.LENGTH_SHORT).show() }
            "timestamps" -> c.app.mostraHoras(!c.app.horas); "buddy" -> c.app.chamaBichinho(!c.app.bichinho)
            "paste" -> { val x = c.getSystemService(android.content.ClipboardManager::class.java).primaryClip?.takeIf { it.itemCount > 0 }?.getItemAt(0); val uri = x?.uri; val copiado = x?.text?.toString().orEmpty()
                if (uri != null) c.app.escopo.launch { runCatching { withContext(Dispatchers.IO) { reduz(c, uri) } }.onSuccess { imagens += it }.onFailure { Toast.makeText(c, R.string.k_paste_nada, Toast.LENGTH_LONG).show() } }
                else if (copiado.isNotEmpty()) { texto = copiado; m.foco++ } else Toast.makeText(c, R.string.k_paste_nada, Toast.LENGTH_LONG).show() }
            "todo" -> m.tarefas(""); "secrets" -> m.segredos(""); "schedule" -> m.agenda(""); "packages" -> m.pacotes(""); "decisions" -> m.decisoes(""); "dual" -> escolhe = Escolhe.PLANEJADOR
            "game" -> { c.app.joga(!c.app.jogo); m.avisa(c.getString(if (c.app.jogo) R.string.k_game_sim else R.string.k_game_nao)) }
            "fast" -> if (c.app.modelo?.rapido != true) m.avisa(c.getString(R.string.k_fast_sem)) else { c.app.acelera(!c.app.rapido); m.avisa(c.getString(if (c.app.rapido) R.string.k_fast_sim else R.string.k_fast_nao)) }
            "review", "explain", "init" -> roda(qual)
            // Os que aqui são uma tela ou um botão, pelo nome que têm na CLI.
            "diff" -> revisa(); "resume" -> gaveta(); "status" -> contexto = true; "effort" -> ajustes = Ajuste.MODELO; "auto", "bypass" -> ajustes = Ajuste.PERMISSAO; "account", "theme", "language", "errors", "news" -> vai(qual); "anthropic", "openrouter" -> vai("account"); "opencode" -> vai("agents")
            in DA_CLI -> m.daCli(qual, "")
        }
    }
    fun manda(t: String, i: List<String> = emptyList()) {
        if (i.isEmpty() && t.startsWith("/") && COMANDOS.any { it.first == t.drop(1) }) { usa(t.drop(1)); return }
        if (c.app.modelo == null) { ajustes = Ajuste.MODELO; return }
        // Os comandos que levam um texto.
        val resto = t.substringAfter(' ', "").trim()
        when (t.substringBefore(' ')) {
            "/review" -> if (resto.startsWith("with")) { foco = resto.removePrefix("with").trim(); escolhe = Escolhe.REVISORES; texto = ""; return }
            "/advisor" -> { escolhe = Escolhe.CONSELHEIRO; texto = ""; return }
            "/goal" -> { m.objetivo(resto); texto = ""; return }
            "/team" -> if (resto.isNotEmpty()) { m.emTime(resto); texto = ""; return }
            "/music" -> { texto = ""; if (resto.isEmpty()) vai("music") else { Toast.makeText(c, c.getString(R.string.mu_procurando, resto), Toast.LENGTH_SHORT).show(); c.app.escopo.launch { val l = runCatching { c.app.tocador.fontes.musicas(resto) }; withContext(Dispatchers.Main) { l.fold({ if (it.isEmpty()) Toast.makeText(c, R.string.mu_nada, Toast.LENGTH_SHORT).show() else c.app.tocador.toca(it) }) { e -> Toast.makeText(c, c.app.diz(e as? Exception ?: Exception(e)), Toast.LENGTH_LONG).show() } } } }; return }
            "/learn" -> { m.aprende(resto); texto = ""; return }
            "/compact" -> { if (resto == "pick") contexto = true else m.compacta(resto.ifEmpty { null }); texto = ""; return }
            "/budget" -> { val t = Teto.le(resto); if (resto == "off" || t != null) { c.app.limita(gasto = t); texto = "" }; Toast.makeText(c, if (t != null) c.getString(R.string.x_teto_agora, t.toString()) else c.getString(if (resto == "off") R.string.x_teto_nenhum else R.string.x_teto_como), Toast.LENGTH_LONG).show(); return }
            "/queue" -> if (resto.isNotEmpty()) { m.enfileira(resto); texto = ""; return }
            "/effort" -> if (resto == "auto") { c.app.escolheSozinho(esforco = true); m.avisa(c.getString(R.string.k_auto_esforco_d)); texto = ""; return } else if (resto in c.app.modelo?.esforcos.orEmpty()) { c.app.esforca(resto); texto = ""; return }
            "/model" -> if (resto == "auto" && c.app.modelo?.doChatGpt == true) { c.app.escolheSozinho(modelo = true); m.avisa(c.getString(R.string.k_auto_modelo_d)); texto = ""; return }
            "/account" -> if (resto.isNotEmpty()) { m.trocaConta(resto); texto = ""; return }
            "/add-dir" -> { m.pastas(resto); texto = ""; return }
            "/rename" -> if (resto.isNotEmpty() && m.blocos.isNotEmpty()) { c.app.escopo.launch { withContext(Dispatchers.IO) { c.app.estante.renomeia(m.projeto, m.conversa, resto) }; c.app.mudouLista() }; texto = ""; return }
            "/view" -> if (resto.isNotEmpty()) { val f = c.app.pastaDe(m.projeto).resolve(resto.removePrefix("@")); texto = ""; if (f.isFile) arquivos(f) else Toast.makeText(c, c.getString(R.string.k_view_nao, resto), Toast.LENGTH_LONG).show(); return }
            "/buddy" -> { if (resto.startsWith("name ") && resto.length in 6..21) c.app.chamaBichinho(true, resto.drop(5).trim()) else c.app.chamaBichinho(resto != "off"); texto = ""; return }
            "/best" -> { m.melhor(resto); texto = ""; return }
            "/schedule" -> { m.agenda(resto); texto = ""; return }
            "/packages" -> { m.pacotes(resto); texto = ""; return }
            "/decisions" -> { m.decisoes(resto); texto = ""; return }
            "/todo" -> { m.tarefas(resto); texto = ""; return }
            "/secrets" -> { m.segredos(resto); texto = ""; return }
            "/dual" -> { m.duplo(resto); texto = ""; return }
            "/discuss" -> { foco = resto; escolhe = Escolhe.DEBATE; texto = ""; return }
            else -> t.substringBefore(' ').drop(1).let { if (t.startsWith("/") && it in DA_CLI) { m.daCli(it, resto); texto = ""; return } }
        }
        if (Build.VERSION.SDK_INT >= 33) licenca.launch(Manifest.permission.POST_NOTIFICATIONS) // só aparece se ainda não respondeu
        m.envia(t, i)
        if (t == texto.trim()) { texto = ""; imagens.clear() }
    }
    Column(Modifier.fillMaxSize().safeDrawingPadding()) {
        Topo(m, gaveta, { arquivos(null) }, github, terminal) { contexto = true }
        val raiz = remember(m) { c.app.pastaDe(m.projeto) }
        CompositionLocalProvider(LocalProjeteiro provides remember(raiz, m.trabalhando) { Projeteiro(raiz) { arquivos(it) } }) { Box(Modifier.weight(1f)) { if (m.blocos.isEmpty() && !m.abrindo) Inicio(m, clona, ::roda) else Conversa(m) { vai("agents") } } }
        if (texto.startsWith("/") && texto.none { it.isWhitespace() }) Comandos(texto.drop(1), m.comandosDele + remember(c.app.mcpEstado) { m.promptsMcp }.map { ComandoDele(it.first, it.third.descricao) }, { n -> val p = m.promptsMcp.firstOrNull { it.first == n }; if (p == null) { texto = "/$n "; m.foco++ } else { texto = ""; if (p.third.campos.isEmpty()) m.usaPrompt(p.second, p.third, JsonObject(emptyMap())) { e -> Toast.makeText(c, c.app.diz(e), Toast.LENGTH_LONG).show() } else preenche = p } }, ::usa)
        Bandeja(m, revisa, terminal) { vai("background") }
        if (texto.isEmpty() && !m.trabalhando && m.sugestoes.isNotEmpty()) Sugestoes(m)
        Barrinha(c.app.tocador) { vai("music") }
        Bichinho(m)
        Citaveis(m, texto) { texto = it; m.foco++ }
        Escrita(m, texto, { texto = it }, imagens, { ajustes = it }, { arquivos(null) }) { manda(texto.trim(), imagens.toList()) }
    }
    m.pergunta?.let { p -> key(p) { Aprovacao(p, m) } }
    m.consulta?.let { q -> key(q) { Perguntas(q, m) } }
    m.pedidoMcp?.let { p -> key(p) { FolhaDoPedido(p.pedido) { p.resposta.complete(it) } } }
    preenche?.let { p -> FolhaDeCampos("/${p.first}", p.third.descricao, p.third.campos, stringResource(R.string.enviar), { preenche = null }) { args -> preenche = null; m.usaPrompt(p.second, p.third, args) { e -> Toast.makeText(c, c.app.diz(e), Toast.LENGTH_LONG).show() } } }
    m.planoPronto?.let { p -> key(p) { PlanoParaAprovar(p, m) } }
    m.senha?.let { p -> key(p) { Senha(p, m) } }
    escolhe?.let { q -> EscolheModelos(q, { escolhe = null }) { l -> escolhe = null; when (q) { Escolhe.REVISORES -> m.revisaCom(l, foco); Escolhe.CONSELHEIRO -> c.app.aconselhaCom(l.firstOrNull()); Escolhe.DEBATE -> m.discute(l, foco)
        Escolhe.PLANEJADOR -> c.app.planejaCom(l.firstOrNull()?.let { x -> x.copy(padrao = x.esforcos.firstOrNull { it == "high" } ?: x.padrao) }) } } }
    ajustes?.let { q -> Ajustes(m, q) { ajustes = null } }
    if (contexto) FolhaDoContexto(m) { contexto = false }
    if (nomeia) Nomeia(stringResource(R.string.g_renomear), "", { nomeia = false }) { n -> nomeia = false; c.app.escopo.launch { withContext(Dispatchers.IO) { c.app.estante.renomeia(m.projeto, m.conversa, n) }; c.app.mudouLista() } }
    if (apaga) Certeza(stringResource(R.string.g_apagar_certeza, (m.blocos.firstOrNull { it is DaPessoa } as? DaPessoa)?.texto.orEmpty().take(60)), stringResource(R.string.apagar), { apaga = false }) { apaga = false; c.app.apagaConversa(m.projeto, m.conversa) }
}

private fun comando(m: Motor, texto: String, rotulo: String, semModelo: () -> Unit) { if (m.temModelo) m.envia(texto, rotulo = rotulo) else semModelo() }
/** Os que rodam com o código da CLI, no Linux (android/comandos.mjs). */
private val DA_CLI = setOf("check", "mutate", "prune", "merge", "map", "api", "dedupe", "trim", "why", "choices", "verify", "lsp", "hidden")
private val COMANDOS = listOf("anthropic" to R.string.k_anthropic, "openrouter" to R.string.com_openrouter_d, "opencode" to R.string.k_opencode, "help" to R.string.k_help, "add-dir" to R.string.k_dir, "agent" to R.string.a_titulo_d, "rename" to R.string.g_renomear, "pin" to R.string.g_fixar, "delete" to R.string.k_delete, "view" to R.string.k_view, "paste" to R.string.k_paste, "timestamps" to R.string.k_timestamps, "buddy" to R.string.k_buddy, "best" to R.string.k_best, "schedule" to R.string.k_schedule, "packages" to R.string.k_packages, "decisions" to R.string.k_decisions, "lsp" to R.string.k_lsp, "hidden" to R.string.k_hidden, "todo" to R.string.k_todo, "discuss" to R.string.k_discuss, "dual" to R.string.k_dual, "game" to R.string.k_game, "fast" to R.string.k_fast, "secrets" to R.string.k_secrets, "diff" to R.string.c_undo, "resume" to R.string.menu, "account" to R.string.contas, "theme" to R.string.g_config, "language" to R.string.g_config, "errors" to R.string.k_errors, "news" to R.string.k_news, "auto" to R.string.k_auto, "bypass" to R.string.k_bypass, "status" to R.string.x_c_context, "effort" to R.string.esforco,
    "why" to R.string.k_why, "choices" to R.string.k_choices, "verify" to R.string.k_verify, "check" to R.string.k_check,"mutate" to R.string.k_mutate, "prune" to R.string.k_prune, "trim" to R.string.k_trim, "dedupe" to R.string.k_dedupe, "map" to R.string.k_map, "api" to R.string.k_api, "merge" to R.string.k_merge,"plan" to R.string.c_plan, "goal" to R.string.c_goal, "team" to R.string.c_team, "queue" to R.string.c_queue, "new" to R.string.nova_conversa, "review" to R.string.c_review, "review with" to R.string.c_review_with, "advisor" to R.string.c_advisor, "explain" to R.string.c_explain, "init" to R.string.c_init, "compact" to R.string.c_compact, "music" to R.string.mu_c, "context" to R.string.x_c_context, "hooks" to R.string.x_c_hooks, "rules" to R.string.x_c_rules, "learn" to R.string.x_c_learn, "learned" to R.string.x_c_learned, "budget" to R.string.x_c_budget, "usage" to R.string.u_c, "agents" to R.string.a_titulo_d, "setup" to R.string.ap_rever, "suggestions" to R.string.x_c_suggestions, "background" to R.string.f_c, "copy" to R.string.x_copiar_resposta, "export" to R.string.x_exportar, "undo" to R.string.c_undo, "files" to R.string.arquivos, "github" to R.string.c_github, "terminal" to R.string.c_terminal, "linux" to R.string.c_linux, "memory" to R.string.c_memory, "skills" to R.string.c_skills, "mcp" to R.string.c_mcp, "model" to R.string.escolha_modelo)
@Composable private fun Comandos(comeco: String, dele: List<ComandoDele>, usa: (String) -> Unit, faz: (String) -> Unit) = Column(Modifier.fillMaxWidth().heightIn(max = 280.dp).verticalScroll(rememberScrollState())) {
    for ((n, d) in COMANDOS.filter { it.first.startsWith(comeco, true) }) Row(Modifier.fillMaxWidth().clickable { faz(n) }.heightIn(min = 48.dp).padding(horizontal = 20.dp), verticalAlignment = Alignment.CenterVertically) {
        Text("/$n", Modifier.width(104.dp), fontSize = 15.sp, fontWeight = FontWeight.Medium, color = cores.azul); Text(stringResource(d), fontSize = 14.sp, lineHeight = 19.sp, color = cores.fraco)
    }
    // Os do agente de fora, que ele mesmo descreve.
    for (x in dele.filter { d -> d.nome.startsWith(comeco, true) && COMANDOS.none { it.first == d.nome } }) Row(Modifier.fillMaxWidth().clickable { usa(x.nome) }.heightIn(min = 48.dp).padding(horizontal = 20.dp), verticalAlignment = Alignment.CenterVertically) {
        Text("/${x.nome}", Modifier.width(140.dp), fontSize = 15.sp, fontWeight = FontWeight.Medium, color = cores.azul, maxLines = 1, overflow = TextOverflow.Ellipsis); Text(x.descricao, fontSize = 14.sp, lineHeight = 19.sp, color = cores.fraco, maxLines = 2, overflow = TextOverflow.Ellipsis)
    }
}

@Composable private fun Topo(m: Motor, gaveta: () -> Unit, arquivos: () -> Unit, github: () -> Unit, terminal: () -> Unit, contexto: () -> Unit) {
    val c = LocalContext.current; val app = c.app; var nomeia by remember { mutableStateOf(false) }
    val dita = m.blocos.isNotEmpty(); val titulo by produceState<String?>(null, m, dita, app.listaVez) { if (dita) value = withContext(Dispatchers.IO) { app.estante.titulo(m.projeto, m.conversa) } ?: (m.blocos.firstOrNull { it is DaPessoa } as? DaPessoa)?.texto?.lineSequence()?.firstOrNull() }
    // Outra conversa pede atenção: o menu avisa, sem abrir a gaveta.
    val outras = app.esperando.any { it !== m }; val prontas = app.novas.any { it != m.chave }
    Row(Modifier.fillMaxWidth().height(64.dp).padding(horizontal = 8.dp), verticalAlignment = Alignment.CenterVertically) {
        Box { IconButton(gaveta) { Icone(Icones.menu, dito = stringResource(R.string.menu)) }; if (outras || prontas) Box(Modifier.align(Alignment.TopEnd).padding(9.dp)) { Bolinha(if (outras) cores.ruim else cores.azul, stringResource(if (outras) R.string.g_espera else R.string.g_pronta)) } }
        // Em branco, a própria tela já diz onde se está.
        if (!dita) Spacer(Modifier.weight(1f)) else Column(Modifier.weight(1f).clickable(m.ramo != null, onClick = github).padding(start = 4.dp)) {
            Text(titulo ?: stringResource(R.string.nova_conversa), fontSize = 17.sp, lineHeight = 22.sp, fontWeight = FontWeight.SemiBold, maxLines = 1, overflow = TextOverflow.Ellipsis)
            val n = m.mudancas.size
            val gasto = if (m.dolares > 0) stringResource(R.string.gasto, String.format(java.util.Locale.getDefault(), if (m.dolares < 0.01) "%.4f" else "%.2f", m.dolares)) else null
            val cota = (if (app.modelo?.doClaude == true) app.cota else if (app.modelo?.agente?.id == "codex" || app.modelo?.doChatGpt == true) app.cotaChatGpt else app.modelo?.takeIf { it.doOpenCode }?.let { app.limites[DoOpenCode.conta(it)]?.cota })?.maior()?.let { "${nomeDaJanela(c, it.id)} ${por(it.usado)}" }
            val linha = listOfNotNull(cota, app.nomeDe(m.projeto).takeIf { app.listaVez >= 0 && !app.estante.ehSolta(m.projeto) }, m.ramo, if (n > 0) pluralStringResource(R.plurals.mudados, n, n) else null, gasto).joinToString(" · ")
            if (linha.isNotEmpty()) Text(linha, fontSize = 13.sp, lineHeight = 18.sp, color = cores.fraco, maxLines = 1, overflow = TextOverflow.Ellipsis)
        }
        if (m.projeto != NOVO) Cardapio(Icones.pontos, stringResource(R.string.arq_mais)) { fecha -> Item(R.string.b_abrir) { fecha(); Ver.abre(c, m) }; Item(R.string.arquivos) { fecha(); arquivos() }; Item(R.string.git_github) { fecha(); github() }; Item(R.string.terminal) { fecha(); terminal() }; HorizontalDivider()
            if (dita) { Item(R.string.x_contexto) { fecha(); contexto() }; Item(R.string.x_copiar_resposta) { fecha(); copia(c, m) }; Item(R.string.x_exportar) { fecha(); leva(c, m) }; Item(R.string.g_renomear) { fecha(); nomeia = true } }; Item(R.string.exportar) { fecha(); app.escopo.launch { exporta(app, m.projeto)?.let { c.startActivity(Intent.createChooser(it, null)) } } } }
    }
    if (nomeia) Nomeia(stringResource(R.string.g_renomear), titulo.orEmpty(), { nomeia = false }) { n -> nomeia = false; app.escopo.launch { withContext(Dispatchers.IO) { app.estante.renomeia(m.projeto, m.conversa, n) }; app.mudouLista() } }
}

/** /timestamps: a hora, e a data quando o dia muda. Uma conversa de antes desta versão não guardou as dela. */
@Composable private fun Hora(m: Motor, b: Bloco) { val em = b.hora ?: return; val c = LocalContext.current
    val t = remember(b) { val antes = m.blocos.take(m.blocos.indexOf(b).coerceAtLeast(0)).lastOrNull { (it is DaPessoa || it is DoAgente) && it.hora != null }?.hora
        val outroDia = antes == null || java.text.DateFormat.getDateInstance().let { it.format(antes) != it.format(em) }
        android.text.format.DateUtils.formatDateTime(c, em, android.text.format.DateUtils.FORMAT_SHOW_TIME or if (outroDia) android.text.format.DateUtils.FORMAT_SHOW_DATE or android.text.format.DateUtils.FORMAT_SHOW_WEEKDAY else 0) }
    Text(t, Modifier.fillMaxWidth().padding(top = 6.dp), fontSize = 12.sp, color = cores.fraco, textAlign = if (b is DaPessoa) androidx.compose.ui.text.style.TextAlign.End else androidx.compose.ui.text.style.TextAlign.Start) }

@Composable private fun Conversa(m: Motor, entra: () -> Unit) {
    val lista = rememberLazyListState(); val c = LocalContext.current
    // Colada no fim enquanto a pessoa não arrasta; se ela sobe para ler, o texto novo não a puxa de volta.
    var colada by remember(m.conversa) { mutableStateOf(true) }
    val arrastando by lista.interactionSource.collectIsDraggedAsState()
    LaunchedEffect(arrastando, lista.isScrollInProgress) { if (arrastando) colada = false; if (!lista.isScrollInProgress && !lista.canScrollForward) colada = true }
    LaunchedEffect(m.conversa) { snapshotFlow { Triple(m.blocos.size, (m.blocos.lastOrNull() as? DoAgente)?.texto?.length, m.trabalhando) to (m.mudancas.size to m.agora.isEmpty()) }.collect { if (m.blocos.lastOrNull() is DaPessoa) colada = true; if (colada) { withFrameNanos {}; lista.scrollToItem(maxOf(0, lista.layoutInfo.totalItemsCount - 1), 1_000_000) } } }
    LazyColumn(Modifier.fillMaxSize(), lista, contentPadding = PaddingValues(20.dp, 8.dp, 20.dp, 16.dp)) {
        items(m.blocos, key = { it.id }, contentType = { it::class }) { b -> if (c.app.horas && (b is DaPessoa || b is DoAgente && b.texto.isNotBlank())) Hora(m, b); when (b) {
            is DaPessoa ->Box(Modifier.fillMaxWidth().padding(vertical = 10.dp), Alignment.CenterEnd) {
                Column(Modifier.padding(start = 48.dp).background(cores.caixa, RoundedCornerShape(20.dp, 20.dp, 4.dp, 20.dp)).padding(16.dp, 12.dp)) {
                    if (b.imagens > 0) Text(pluralStringResource(R.plurals.imagens, b.imagens, b.imagens), fontSize = 14.sp, color = cores.fraco)
                    if (b.texto.isNotEmpty()) androidx.compose.foundation.text.selection.SelectionContainer { Text(b.texto, style = Corpo) }
                }
            }
            is DoAgente -> if (b.texto.isNotBlank()) Markdown(b.texto.trim(), Modifier.fillMaxWidth().padding(vertical = 10.dp), chegando = !b.pronto && m.trabalhando)
            is DaAcao -> LinhaDeAcao(b)
            is DeAviso -> Column(Modifier.padding(vertical = 10.dp)) { if (b.desenho) Caixa(b.texto) else Text(b.texto, style = Corpo.copy(fontSize = 15.sp, lineHeight = 22.sp), color = if (b.erro) cores.ruim else cores.fraco); if (b.entra && b === m.blocos.last()) Leve(stringResource(R.string.agente_entrar), entra); if (b.refaz && !m.trabalhando && b === m.blocos.last()) Leve(stringResource(R.string.tentar)) { m.continua() } }
        } }
        if (m.plano.isNotEmpty() && m.trabalhando) item(key = "plano") { Column(Modifier.padding(vertical = 10.dp), Arrangement.spacedBy(6.dp)) { for (p in m.plano) Row { Box(Modifier.width(32.dp).padding(top = 2.dp)) { if (p.status == "completed") Icone(Icones.ok, cores.bom, 20.dp) else Text(if (p.status == "in_progress") "›" else "·", color = cores.azul, modifier = Modifier.padding(start = 6.dp)) }; Text(p.step, fontSize = 15.sp, lineHeight = 22.sp, color = if (p.status == "in_progress") cores.texto else cores.fraco) } } }
        if (m.time.isNotEmpty() && (m.trabalhando || m.time.any { it.estado == Ajudante.Estado.TRABALHANDO })) item(key = "time") { Column(Modifier.padding(vertical = 10.dp), Arrangement.spacedBy(6.dp)) { for (a in m.time) Row(verticalAlignment = Alignment.CenterVertically) {
            Box(Modifier.width(32.dp)) { when (a.estado) { Ajudante.Estado.PRONTO -> Icone(Icones.ok, cores.bom, 20.dp); Ajudante.Estado.FALHOU, Ajudante.Estado.PARADO -> Icone(Icones.x, cores.ruim, 20.dp); Ajudante.Estado.TRABALHANDO -> CircularProgressIndicator(Modifier.padding(2.dp).size(16.dp), strokeWidth = 2.dp); else -> Text("·", Modifier.padding(start = 6.dp), color = cores.azul) } }
            Text(a.nome, fontSize = 15.sp, fontWeight = FontWeight.Medium); Spacer(Modifier.width(8.dp)); Text(a.fazendo.replace('\n', ' '), Modifier.weight(1f), fontSize = 13.sp, color = cores.fraco, maxLines = 1, overflow = TextOverflow.Ellipsis)
        } } }
        for ((i, q) in m.filaDePedidos.withIndex()) item(key = "fila$i") { Row(Modifier.fillMaxWidth().heightIn(min = 44.dp), verticalAlignment = Alignment.CenterVertically) { Text(stringResource(R.string.na_fila, i + 1), fontSize = 13.sp, color = cores.azul); Text(q, Modifier.weight(1f).padding(horizontal = 10.dp), fontSize = 15.sp, maxLines = 2, overflow = TextOverflow.Ellipsis); if (!m.trabalhando && i == 0) Leve(stringResource(R.string.enviar)) { m.envia(m.filaDePedidos.removeAt(0)) }; IconButton({ m.filaDePedidos.removeAt(i) }) { Icone(Icones.x, cores.fraco, 20.dp, stringResource(R.string.cancelar)) } } }
        if (m.trabalhando) item(key = "agora") { Row(Modifier.fillMaxWidth().heightIn(min = 40.dp), verticalAlignment = Alignment.CenterVertically) { CircularProgressIndicator(Modifier.size(16.dp), strokeWidth = 2.dp); Spacer(Modifier.width(14.dp)); Text(m.agora.ifEmpty { stringResource(R.string.pensando) }, fontSize = 14.sp, color = cores.fraco, maxLines = 1, overflow = TextOverflow.Ellipsis) } }
    }
}

@Composable private fun LinhaDeAcao(b: DaAcao) {
    val c = LocalContext.current
    val alvo = remember(b) { alvo(b.nome, b.args) }; val medida = remember(b) { medida(b.nome, b.args) }
    Column(Modifier.fillMaxWidth()) {
        Row(Modifier.fillMaxWidth().clickable { b.aberto = !b.aberto }.heightIn(min = 44.dp), verticalAlignment = Alignment.CenterVertically) {
            when (b.estado) { Estado.RODANDO -> CircularProgressIndicator(Modifier.padding(2.dp).size(16.dp), strokeWidth = 2.dp); Estado.FEITO -> Icone(Icones.ok, cores.bom, 20.dp); Estado.FALHOU -> Icone(Icones.x, cores.ruim, 20.dp) }
            Spacer(Modifier.width(12.dp))
            Text(verbo(c, b.nome), fontSize = 15.sp); Spacer(Modifier.width(6.dp))
            Text(alvo, Modifier.weight(1f), fontSize = 14.sp, fontFamily = FontFamily.Monospace, maxLines = 1, overflow = TextOverflow.Ellipsis)
            if (medida.isNotEmpty()) Text(medida, Modifier.padding(start = 8.dp), fontSize = 13.sp, color = cores.fraco)
        }
        if (b.aberto) {
            val muda = Dados.ferramentas[b.nome]?.edita == true || b.nome == "shell" || b.nome !in Dados.ferramentas
            val cima = remember(b) { if (muda) frase(c, b.nome, b.args).take(8000) else "" }; val saida = b.saida.take(8000); val vao = if (cima.isEmpty() || saida.isEmpty()) "" else "\n\n"
            val t = colorido(cima + vao + saida, b) { val d = cima.length + vao.length; coresDaFrase(cima, b.nome, b.args) + coresDaSaida(saida, b.nome, b.args).map { Realce.Faixa(it.de + d, it.ate + d, it.tipo) } }
            val foto by produceState<Bitmap?>(null, b.imagem) { value = b.imagem?.let { withContext(Dispatchers.Default) { runCatching { val x = Base64.decode(it, Base64.DEFAULT); android.graphics.BitmapFactory.decodeByteArray(x, 0, x.size) }.getOrNull() } } }
            foto?.let { androidx.compose.foundation.Image(remember(it) { it.asImageBitmap() }, null, Modifier.heightIn(max = 420.dp).padding(bottom = 10.dp).clip(RoundedCornerShape(12.dp)).border(1.dp, cores.linha, RoundedCornerShape(12.dp))) }
            Box(Modifier.heightIn(max = 320.dp).padding(bottom = 10.dp).clip(RoundedCornerShape(12.dp)).verticalScroll(rememberScrollState())) { androidx.compose.foundation.text.selection.SelectionContainer { Caixa(t) } }
        }
    }
}

fun nomeDa(p: Permissao) = when (p) { Permissao.PERGUNTA -> R.string.p_pergunta; Permissao.AUTOMATICO -> R.string.p_auto; Permissao.SEM_PERGUNTAS -> R.string.p_livre }
private fun oQueFaz(p: Permissao) = when (p) { Permissao.PERGUNTA -> R.string.p_pergunta_d; Permissao.AUTOMATICO -> R.string.p_auto_d; Permissao.SEM_PERGUNTAS -> R.string.p_livre_d }

/** Uma foto de celular tem 12 megapixels: 1600 pixels bastam para o modelo e gastam bem menos. */
fun reduz(c: Context, uri: Uri): String {
    val b: Bitmap = if (Build.VERSION.SDK_INT >= 28) ImageDecoder.decodeBitmap(ImageDecoder.createSource(c.contentResolver, uri)) { d, i, _ -> d.allocator = ImageDecoder.ALLOCATOR_SOFTWARE; val m = maxOf(i.size.width, i.size.height); if (m > 1600) d.setTargetSize(maxOf(1, i.size.width * 1600 / m), maxOf(1, i.size.height * 1600 / m)) }
        else c.contentResolver.openInputStream(uri).use { android.graphics.BitmapFactory.decodeStream(it) }.let { val m = maxOf(it.width, it.height); if (m > 1600) Bitmap.createScaledBitmap(it, maxOf(1, it.width * 1600 / m), maxOf(1, it.height * 1600 / m), true) else it }
    return emDados(b)
}
fun emDados(b: Bitmap): String { val m = maxOf(b.width, b.height); val x = if (m > 1600) Bitmap.createScaledBitmap(b, maxOf(1, b.width * 1600 / m), maxOf(1, b.height * 1600 / m), true) else b
    return "data:image/jpeg;base64," + Base64.encodeToString(ByteArrayOutputStream().also { x.compress(Bitmap.CompressFormat.JPEG, 85, it) }.toByteArray(), Base64.NO_WRAP)
}

// ---------- aprovar ----------

@OptIn(ExperimentalMaterial3Api::class) @Composable private fun Aprovacao(p: Pergunta, m: Motor) {
    val c = LocalContext.current; val a = p.acao
    var dizendo by remember { mutableStateOf(false) }; var dito by remember { mutableStateOf("") }; var ensaio by remember { mutableStateOf("") }; var ensaiando by remember { mutableStateOf(false) }; val escopo = rememberCoroutineScope()
    // Tocar fora não responde: nem aprova nem recusa sem querer.
    val folha = rememberModalBottomSheetState(skipPartiallyExpanded = true, confirmValueChange = { it != SheetValue.Hidden })
    ModalBottomSheet({}, sheetState = folha, containerColor = cores.fundo, dragHandle = null, properties = ModalBottomSheetProperties(shouldDismissOnBackPress = false)) {
        Column(Modifier.padding(20.dp, 24.dp, 20.dp, 12.dp), Arrangement.spacedBy(16.dp)) {
            a.de?.let { Text(stringResource(R.string.pede_agente, it), fontSize = 14.sp, color = cores.fraco) }
            Text(titulo(c, a), fontSize = 22.sp, lineHeight = 28.sp, fontWeight = FontWeight.SemiBold)
            val t = remember(a) { frase(c, a.nome, a.args) }
            Box(Modifier.weight(1f, false).heightIn(max = 360.dp).clip(RoundedCornerShape(12.dp)).background(cores.caixa).verticalScroll(rememberScrollState())) { Text(colorido(t, a) { coresDaFrase(t, a.nome, a.args) }, Modifier.fillMaxWidth().padding(14.dp), style = Mono) }
            if (a.nome == "generate_image") Text(remember(a) { c.app.quemDesenha() }, fontSize = 15.sp, lineHeight = 22.sp, color = cores.fraco)
            if (a.fora.isNotEmpty()) Text(stringResource(R.string.q_fora, a.fora.joinToString()), fontSize = 15.sp, lineHeight = 22.sp, color = cores.ruim)
            a.porque?.let { Text(stringResource(R.string.x_porque, it), fontSize = 15.sp, lineHeight = 22.sp, color = cores.azul) }
            if (a.perigo) Text(stringResource(R.string.q_perigo), fontSize = 15.sp, lineHeight = 22.sp, color = cores.fraco)
            if (ensaio.isNotEmpty()) Caixa(ensaio, Modifier.heightIn(max = 240.dp).verticalScroll(rememberScrollState()))
            if (dizendo) {
                OutlinedTextField(dito, { dito = it }, Modifier.fillMaxWidth(), label = { Text(stringResource(R.string.diga)) })
                Cheio(stringResource(R.string.enviar), dito.isNotBlank(), Modifier.fillMaxWidth()) { m.responde(Resposta.Nao(dito.trim())) }
            } else {
                Row(horizontalArrangement = Arrangement.spacedBy(12.dp)) {
                    Borda(stringResource(R.string.recusar), true, Modifier.weight(1f)) { m.responde(Resposta.Nao()) }
                    if (a.perigo) Cheio(stringResource(R.string.permitir), true, Modifier.weight(1f), cores.ruim, cores.fundo) { m.responde(Resposta.Sim) } else Cheio(stringResource(R.string.permitir), true, Modifier.weight(1f)) { m.responde(Resposta.Sim) }
                }
                Column { if (a.nome == "shell" && a.perigo && ensaio.isEmpty()) Leve(stringResource(if (ensaiando) R.string.k_ensaiando else R.string.k_ensaiar)) { if (!ensaiando) { ensaiando = true; escopo.launch { ensaio = m.ensaia(a); ensaiando = false } } }
                    if (!a.perigo) Leve(stringResource(R.string.sempre)) { m.responde(Resposta.Sempre) }; a.mcp?.takeIf { !a.perigo && a.porque == null && c.app.ehMeuMcp(it.first) }?.let { (s, f) -> Leve(stringResource(R.string.m_sempre_todas)) { c.app.liberaMcp(s, f, true); m.responde(Resposta.Sempre) } }; Leve(stringResource(R.string.recusar_dizer)) { dizendo = true } }
            }
        }
    }
}

private enum class Escolhe(val dica: Int, val um: Boolean) { CONSELHEIRO(R.string.conselheiro_dica, true), REVISORES(R.string.revisores_dica, false), PLANEJADOR(R.string.k_dual_dica, true), DEBATE(R.string.k_discuss_dica, false) }
/** Um conselheiro ou planejador, ou até quatro revisores ou debatedores, entre os modelos das contas da pessoa. O código do projeto vai para quem for escolhido. */
@OptIn(ExperimentalMaterial3Api::class) @Composable private fun EscolheModelos(qual: Escolhe, fecha: () -> Unit, pronto: (List<Modelo>) -> Unit) {
    val app = LocalContext.current.app; var procura by remember { mutableStateOf("") }; val marcados = remember { mutableStateListOf<Modelo>() }
    val modelos by produceState<List<Modelo>?>(null) { value = withContext(Dispatchers.IO) { app.catalogo() } }
    ModalBottomSheet(fecha, sheetState = rememberModalBottomSheetState(skipPartiallyExpanded = true), containerColor = cores.fundo) { Column {
        val deAgora = if (qual == Escolhe.PLANEJADOR) app.planejador else app.conselheiro
        Text(stringResource(qual.dica), Modifier.padding(20.dp, 4.dp), fontSize = 15.sp, lineHeight = 21.sp, color = cores.fraco)
        OutlinedTextField(procura, { procura = it }, Modifier.fillMaxWidth().padding(20.dp, 8.dp), placeholder = { Text(stringResource(R.string.buscar_modelo)) }, singleLine = true)
        LazyColumn(Modifier.weight(1f, false).fillMaxWidth(), contentPadding = PaddingValues(bottom = 24.dp)) {
            if (qual.um) item { Escolha(stringResource(R.string.nenhum), "", deAgora == null) { pronto(emptyList()) } }
            val l = modelos
            if (l == null) item { Text(stringResource(R.string.carregando), Modifier.padding(20.dp, 12.dp), color = cores.fraco) }
            else items(l.filter { procura.isBlank() || procura.trim().lowercase() in Agente.nomeDe(it.slug).lowercase() }, key = { it.slug }) { x ->
                Escolha(Agente.nomeDe(x.slug), if (x.doOpenRouter) "OpenRouter" else if (x.daAnthropic) stringResource(R.string.k_anthropic_modelo) else if (x.doClaude) stringResource(R.string.claude_plano) else if (x.doOpenCode) deQuem(x) else "ChatGPT", if (qual.um) deAgora?.slug == x.slug else x in marcados) { if (qual.um) pronto(listOf(x)) else if (!marcados.remove(x) && marcados.size < 4) marcados += x } }
        }
        if (!qual.um) Cheio(stringResource(if (qual == Escolhe.DEBATE) R.string.k_discuss_com else R.string.revisar_com, marcados.size), marcados.size >= if (qual == Escolhe.DEBATE) 2 else 1,Modifier.fillMaxWidth().padding(20.dp, 8.dp, 20.dp, 16.dp)) { pronto(marcados.toList()) }
    } }
}

/** Uma senha pedida por um programa: vai direto para ele, e o modelo não a vê. */
@Suppress("DEPRECATION") @Composable private fun Senha(p: PedidoDeSenha, m: Motor) {
    var t by remember { mutableStateOf("") }
    Folheto {
        Text(stringResource(R.string.senha_titulo), fontSize = 20.sp, lineHeight = 26.sp, fontWeight = FontWeight.SemiBold)
        Caixa(p.comando); if (p.linha.isNotBlank()) Text(p.linha, style = Mono)
        Text(stringResource(R.string.senha_dica), fontSize = 14.sp, lineHeight = 20.sp, color = cores.fraco)
        OutlinedTextField(t, { t = it }, Modifier.fillMaxWidth(), singleLine = true, visualTransformation = androidx.compose.ui.text.input.PasswordVisualTransformation(), keyboardOptions = androidx.compose.foundation.text.KeyboardOptions(keyboardType = androidx.compose.ui.text.input.KeyboardType.Password))
        Row(horizontalArrangement = Arrangement.spacedBy(12.dp)) { Borda(stringResource(R.string.recusar), true, Modifier.weight(1f)) { m.respondeSenha(null) }; Cheio(stringResource(R.string.enviar), t.isNotEmpty(), Modifier.weight(1f)) { m.respondeSenha(t) } }
    }
}

/** Uma folha que não some sem querer: tocar fora não responde. */
@OptIn(ExperimentalMaterial3Api::class) @Composable private fun Folheto(conteudo: @Composable ColumnScope.() -> Unit) =
    ModalBottomSheet({}, sheetState = rememberModalBottomSheetState(skipPartiallyExpanded = true, confirmValueChange = { it != SheetValue.Hidden }), containerColor = cores.fundo, dragHandle = null, properties = ModalBottomSheetProperties(shouldDismissOnBackPress = false)) {
        Column(Modifier.padding(20.dp, 24.dp, 20.dp, 12.dp), Arrangement.spacedBy(12.dp), content = conteudo)
    }

/** Uma pergunta por vez, com as opções dele e espaço para a sua. */
@Composable private fun Perguntas(c: Consulta, m: Motor) {
    var qual by remember { mutableIntStateOf(0) }; val respostas = remember { mutableStateListOf<String?>() }
    var minha by remember { mutableStateOf("") }; val marcadas = remember { mutableStateListOf<String>() }
    val q = c.perguntas[qual]
    fun vai(r: String?) { c.escolhidas = marcadas.ifEmpty { listOfNotNull(r) }.toList(); respostas += r; minha = ""; marcadas.clear(); if (respostas.size == c.perguntas.size) m.respondeConsulta(respostas.toList()) else qual++ }
    Folheto {
        if (c.perguntas.size > 1) Text("${qual + 1}/${c.perguntas.size}", fontSize = 13.sp, color = cores.fraco)
        Column(Modifier.weight(1f, false).verticalScroll(rememberScrollState())) {
            Text(q.pergunta, fontSize = 19.sp, lineHeight = 26.sp, fontWeight = FontWeight.SemiBold); Spacer(Modifier.height(8.dp))
            for (o in q.opcoes) Row(Modifier.fillMaxWidth().clickable { if (q.varias) { if (!marcadas.remove(o.nome)) marcadas += o.nome } else vai(o.nome) }.heightIn(min = 56.dp).padding(vertical = 8.dp), verticalAlignment = Alignment.CenterVertically) {
                Column(Modifier.weight(1f)) { Text(o.nome, fontSize = 16.sp, color = cores.azul); if (o.detalhe.isNotBlank()) Text(o.detalhe, fontSize = 14.sp, lineHeight = 20.sp, color = cores.fraco); if (o.previa.isNotBlank()) Caixa(o.previa, Modifier.padding(top = 6.dp)) }
                if (o.nome in marcadas) Icone(Icones.ok, cores.azul, 20.dp)
            }
            if (c.livre) OutlinedTextField(minha, { minha = it }, Modifier.fillMaxWidth(), label = { Text(stringResource(R.string.sua_resposta)) })
        }
        Row(horizontalArrangement = Arrangement.spacedBy(12.dp)) {
            Borda(stringResource(if (c.doComando) R.string.cancelar else R.string.voce_decide), true, Modifier.weight(1f)) { if (c.doComando) marcadas.clear(); vai(null) }
            if (c.livre || q.varias) Cheio(stringResource(R.string.enviar), minha.isNotBlank() || marcadas.isNotEmpty(), Modifier.weight(1f)) { vai((marcadas + minha.trim()).filter { it.isNotEmpty() }.joinToString("; ")) }
        }
    }
}

@Composable private fun PlanoParaAprovar(p: PlanoPronto, m: Motor) {
    var dito by remember { mutableStateOf("") }
    Folheto {
        Text(stringResource(R.string.plano_pronto), fontSize = 22.sp, lineHeight = 28.sp, fontWeight = FontWeight.SemiBold)
        Box(Modifier.weight(1f, false).verticalScroll(rememberScrollState())) { Markdown(p.texto) }
        OutlinedTextField(dito, { dito = it }, Modifier.fillMaxWidth(), label = { Text(stringResource(R.string.mudar_plano)) })
        Row(horizontalArrangement = Arrangement.spacedBy(12.dp)) {
            Borda(stringResource(R.string.pedir_mudanca), dito.isNotBlank(), Modifier.weight(1f)) { m.respondePlano(Resposta.Nao(dito.trim())) }
            Cheio(stringResource(R.string.implementar), dito.isBlank(), Modifier.weight(1f)) { m.respondePlano(Resposta.Sim) }
        }
    }
}

// ---------- modelo, esforço e permissão ----------

enum class Ajuste { MODELO, PERMISSAO }

@OptIn(ExperimentalMaterial3Api::class, ExperimentalLayoutApi::class) @Composable private fun Ajustes(m: Motor, qual: Ajuste, fecha: () -> Unit) {
    val app = LocalContext.current.app
    var procura by remember { mutableStateOf("") }; var erro by remember { mutableStateOf("") }
    LaunchedEffect(Unit) { if (app.modelosDele["opencode"] == null) app.olhaOpenCode() }
    val modelos by produceState<List<Modelo>?>(null) {
        value = withContext(Dispatchers.IO) {
            val todos = ArrayList<Modelo>()
            todos += app.modelosDaAnthropic()
            if (app.chatGpt.email != null) try { todos += m.modelosDoChatGpt().modelos() } catch (e: Exception) { erro = app.conhecido(e) ?: app.getString(R.string.erro_rede, e.message) }
            if (app.openRouter.chave != null) try { todos += OpenRouter { app.openRouter.chave }.modelos() } catch (e: Exception) { erro = app.conhecido(e) ?: app.getString(R.string.erro_rede, e.message) }
            todos
        }
    }
    ModalBottomSheet(fecha, sheetState = rememberModalBottomSheetState(skipPartiallyExpanded = true), containerColor = cores.fundo) {
        LazyColumn(Modifier.fillMaxWidth(), contentPadding = PaddingValues(bottom = 24.dp)) {
            if (qual == Ajuste.PERMISSAO) { item { Titulo(R.string.permissao) }
            items(Permissao.entries) { p -> Escolha(stringResource(nomeDa(p)), stringResource(oQueFaz(p)), app.permissao == p) { app.permite(p) } }
            item { HorizontalDivider(Modifier.padding(vertical = 8.dp)) }
            item { Row(Modifier.fillMaxWidth().clickable { m.planeja(!m.planejando) }.padding(20.dp, 8.dp), verticalAlignment = Alignment.CenterVertically) { Column(Modifier.weight(1f)) { Text(stringResource(R.string.modo_plano), fontSize = 16.sp); Text(stringResource(R.string.c_plan), fontSize = 13.sp, lineHeight = 18.sp, color = cores.fraco) }; Switch(m.planejando, { m.planeja(it) }) } }
            return@LazyColumn }
            app.modelo?.esforcos?.takeIf { it.size > 1 }?.let { e -> item { Titulo(R.string.esforco); FlowRow(Modifier.padding(horizontal = 20.dp), Arrangement.spacedBy(8.dp)) { FilterChip(app.autoEsforco, { app.escolheSozinho(esforco = !app.autoEsforco) }, { Text(stringResource(R.string.k_auto_chip)) }); for (x in e) FilterChip(!app.autoEsforco && app.esforco == x, { app.esforca(x) }, { Text(x) }) }
                if (app.autoEsforco) Text(stringResource(R.string.k_auto_esforco_d), Modifier.padding(20.dp, 6.dp), fontSize = 13.sp, lineHeight = 18.sp, color = cores.fraco) } }
            if (app.modelo?.doChatGpt == true) item { Escolha(stringResource(R.string.k_auto_modelo), stringResource(R.string.k_auto_modelo_d), app.autoModelo) { app.escolheSozinho(modelo = !app.autoModelo) } }
            item { Titulo(R.string.modelo); OutlinedTextField(procura, { procura = it }, Modifier.fillMaxWidth().padding(horizontal = 20.dp), placeholder = { Text(stringResource(R.string.buscar_modelo)) }, singleLine = true); Spacer(Modifier.height(8.dp)) }
            if (erro.isNotEmpty()) item { Text(erro, Modifier.padding(20.dp, 8.dp), color = cores.ruim, fontSize = 15.sp) }
            val busca = procura.trim().lowercase()
            items(app.agentes(app.linuxVez).flatMap { a -> val l = if (a.id == "claude") emptyList() else app.modelosDele[a.id].orEmpty(); if (a.id == "opencode" && l.isNotEmpty()) l else a.comoModelos() + l }.filter { busca.isEmpty() || busca in (Agente.nomeDe(it.slug) + " " + it.slug).lowercase() }, key = { it.slug }) { x -> val dele = Agente.modeloDe(x.slug)
                Escolha(Agente.nomeDe(x.slug), if (x.doClaude) stringResource(R.string.claude_plano) else if (x.doOpenCode) deQuem(x) else if (dele.isEmpty()) stringResource(R.string.agente_local) else "ChatGPT", app.modelo?.slug == x.slug) { app.escolhe(x) } }
            val l = modelos
            if (l == null) item { Text(stringResource(R.string.carregando), Modifier.padding(20.dp, 12.dp), color = cores.fraco) }
            else items(l.filter { procura.isBlank() || procura.trim().lowercase() in it.slug.lowercase() }, key = { it.slug }) { x -> Escolha(x.slug, if (x.doOpenRouter) "OpenRouter" else if (x.daAnthropic) stringResource(R.string.k_anthropic_modelo) else "ChatGPT", app.modelo?.slug == x.slug) { app.escolhe(x) } }
        }
    }
}
@Composable private fun Titulo(t: Int) = Text(stringResource(t), Modifier.padding(20.dp, 16.dp, 20.dp, 8.dp), fontSize = 17.sp, fontWeight = FontWeight.SemiBold)
/** De que conta do OpenCode sai este modelo. */
private fun deQuem(m: Modelo) = Agente.modeloDe(m.slug).substringBefore('/').let { if (it.isEmpty()) "OpenCode" else "OpenCode · $it" }
@Composable private fun Escolha(t: String, d: String, sim: Boolean, aoTocar: () -> Unit) = Row(Modifier.fillMaxWidth().clickable(onClick = aoTocar).heightIn(min = 56.dp).padding(20.dp, 8.dp), verticalAlignment = Alignment.CenterVertically) {
    Column(Modifier.weight(1f)) { Text(t, fontSize = 16.sp); Text(d, fontSize = 13.sp, lineHeight = 18.sp, color = cores.fraco) }
    if (sim) Icone(Icones.ok, cores.azul, 20.dp)
}

/** Quem gera as imagens: o Codex, com o plano do ChatGPT, ou um modelo do OpenRouter, pago por imagem. */
@OptIn(ExperimentalMaterial3Api::class) @Composable fun QuemDesenha(fecha: () -> Unit) { val app = LocalContext.current.app; var procura by remember { mutableStateOf("") }; val tem = app.openRouter.chave != null
    val modelos by produceState<List<String>?>(null) { value = if (!tem) emptyList() else try { Desenhista.modelos() } catch (_: java.io.IOException) { listOf(Desenhista.PADRAO) } }
    ModalBottomSheet(fecha, sheetState = rememberModalBottomSheetState(skipPartiallyExpanded = true), containerColor = cores.fundo) { LazyColumn(contentPadding = PaddingValues(bottom = 24.dp)) {
        item { Escolha(stringResource(R.string.i_auto), stringResource(R.string.i_auto_d), app.imagensPor.isEmpty()) { app.desenhaCom(""); fecha() } }
        item { Escolha("Codex", stringResource(R.string.i_codex_d), app.imagensPor == "codex") { app.desenhaCom("codex"); fecha() } }
        item { Text("OpenRouter", Modifier.padding(20.dp, 14.dp, 20.dp, 2.dp), fontSize = 17.sp, fontWeight = FontWeight.SemiBold); Text(stringResource(if (tem) R.string.i_or_d else R.string.i_or_sem), Modifier.padding(horizontal = 20.dp), fontSize = 14.sp, lineHeight = 20.sp, color = cores.fraco) }
        if (tem) item { OutlinedTextField(procura, { procura = it }, Modifier.fillMaxWidth().padding(20.dp, 8.dp), placeholder = { Text(stringResource(R.string.buscar_modelo)) }, singleLine = true) }
        val l = modelos; if (l == null) item { Text(stringResource(R.string.carregando), Modifier.padding(20.dp, 12.dp), color = cores.fraco) }
        else items(l.filter { procura.trim().lowercase() in it }, key = { it }) { x -> Escolha(x.substringAfter('/'), x.substringBefore('/'), app.imagensPor == x) { app.desenhaCom(x); fecha() } }
    } }
}
