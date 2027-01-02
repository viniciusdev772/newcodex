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

@Composable fun TelaConversa(m: Motor, gaveta: () -> Unit, abre: (Rota) -> Unit, arquivos: (File?) -> Unit) {
    val revisa = { abre(Rota.REVISAR) }; val github = { abre(Rota.GITHUB) }; val saberes = { abre(Rota.SABERES) }; val terminal = { abre(Rota.TERMINAL) }; val mcp = { abre(Rota.MCP) }; val clona = { abre(Rota.REPOS) }; val linux = { abre(Rota.LINUX) }
    fun vai(qual: String) = abre(when (qual) { "hooks" -> Rota.HOOKS; "background" -> Rota.FUNDO; "usage" -> Rota.USO; "music" -> Rota.MUSICA; "agents" -> Rota.AGENTES; "account" -> Rota.CONTAS; "theme", "language" -> Rota.CONFIG_APP; "errors" -> Rota.ERROS; "news" -> Rota.ATUALIZA; "phone" -> Rota.CELULAR; else -> Rota.TRAVAS })
    val c = LocalContext.current; var painel by remember { mutableStateOf(false) }; var contexto by remember { mutableStateOf(false) }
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
            "plan" -> m.planeja(!m.planejando); "new" -> c.app.abreConversa(m.projeto); "compact" -> m.compacta(); "context" -> contexto = true; "hooks", "rules", "background", "usage", "agents", "music", "phone" -> vai(qual); "setup" -> c.app.etapa = 0; "learned" -> saberes(); "learn", "budget" -> texto = "/$qual "; "suggestions" -> { c.app.gosta(sugere = !c.app.sugerir); Toast.makeText(c, if (c.app.sugerir) R.string.x_sugerir_sim else R.string.x_sugerir_nao, Toast.LENGTH_SHORT).show() }; "copy" -> copia(c, m); "export" -> leva(c, m); "undo" -> revisa(); "model" -> ajustes = Ajuste.MODELO; "files" -> arquivos(null); "github" -> github(); "memory", "skills" -> saberes(); "terminal" -> terminal(); "linux" -> linux()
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
        Topo(m, gaveta, { abre(Rota.USO) }) { painel = true }
        Ilha(m)
        val raiz = remember(m) { c.app.pastaDe(m.projeto) }
        CompositionLocalProvider(LocalProjeteiro provides remember(raiz, m.trabalhando) { Projeteiro(raiz) { arquivos(it) } }) { Box(Modifier.weight(1f)) { if (m.blocos.isEmpty() && !m.abrindo) Inicio(m, clona, ::roda) else Conversa(m) { vai("agents") } } }
        Abre(texto.startsWith("/") && texto.none { it.isWhitespace() }) { Comandos(texto.drop(1), m.comandosDele + remember(c.app.mcpEstado) { m.promptsMcp }.map { ComandoDele(it.first, it.third.descricao) }, { n -> val p = m.promptsMcp.firstOrNull { it.first == n }; if (p == null) { texto = "/$n "; m.foco++ } else { texto = ""; if (p.third.campos.isEmpty()) m.usaPrompt(p.second, p.third, JsonObject(emptyMap())) { e -> Toast.makeText(c, c.app.diz(e), Toast.LENGTH_LONG).show() } else preenche = p } }, ::usa) }
        Bandeja(m, revisa, terminal) { vai("background") }
        Abre(texto.isEmpty() && !m.trabalhando && m.sugestoes.isNotEmpty()) { Sugestoes(m) }
        Barrinha(c.app.tocador) { vai("music") }
        AoVivo(m)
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
    if (painel) FolhaDoProjeto(m, abre, { arquivos(null) }, { contexto = true }) { painel = false }
    if (contexto) FolhaDoContexto(m) { contexto = false }
    if (nomeia) Nomeia(stringResource(R.string.g_renomear), "", { nomeia = false }) { n -> nomeia = false; c.app.escopo.launch { withContext(Dispatchers.IO) { c.app.estante.renomeia(m.projeto, m.conversa, n) }; c.app.mudouLista() } }
    if (apaga) Certeza(stringResource(R.string.g_apagar_certeza, (m.blocos.firstOrNull { it is DaPessoa } as? DaPessoa)?.texto.orEmpty().take(60)), stringResource(R.string.apagar), { apaga = false }) { apaga = false; c.app.apagaConversa(m.projeto, m.conversa) }
}

private fun comando(m: Motor, texto: String, rotulo: String, semModelo: () -> Unit) { if (m.temModelo) m.envia(texto, rotulo = rotulo) else semModelo() }
/** Os que rodam com o código da CLI, no Linux (android/comandos.mjs). */
private val DA_CLI = setOf("check", "mutate", "prune", "merge", "map", "api", "dedupe", "trim", "why", "choices", "verify", "lsp", "hidden")
private val COMANDOS = listOf("phone" to R.string.cel_d, "anthropic" to R.string.k_anthropic, "openrouter" to R.string.com_openrouter_d, "opencode" to R.string.k_opencode, "help" to R.string.k_help, "add-dir" to R.string.k_dir, "agent" to R.string.a_titulo_d, "rename" to R.string.g_renomear, "pin" to R.string.g_fixar, "delete" to R.string.k_delete, "view" to R.string.k_view, "paste" to R.string.k_paste, "timestamps" to R.string.k_timestamps, "buddy" to R.string.k_buddy, "best" to R.string.k_best, "schedule" to R.string.k_schedule, "packages" to R.string.k_packages, "decisions" to R.string.k_decisions, "lsp" to R.string.k_lsp, "hidden" to R.string.k_hidden, "todo" to R.string.k_todo, "discuss" to R.string.k_discuss, "dual" to R.string.k_dual, "game" to R.string.k_game, "fast" to R.string.k_fast, "secrets" to R.string.k_secrets, "diff" to R.string.c_undo, "resume" to R.string.menu, "account" to R.string.contas, "theme" to R.string.g_config, "language" to R.string.g_config, "errors" to R.string.k_errors, "news" to R.string.k_news, "auto" to R.string.k_auto, "bypass" to R.string.k_bypass, "status" to R.string.x_c_context, "effort" to R.string.esforco,
    "why" to R.string.k_why, "choices" to R.string.k_choices, "verify" to R.string.k_verify, "check" to R.string.k_check,"mutate" to R.string.k_mutate, "prune" to R.string.k_prune, "trim" to R.string.k_trim, "dedupe" to R.string.k_dedupe, "map" to R.string.k_map, "api" to R.string.k_api, "merge" to R.string.k_merge,"plan" to R.string.c_plan, "goal" to R.string.c_goal, "team" to R.string.c_team, "queue" to R.string.c_queue, "new" to R.string.nova_conversa, "review" to R.string.c_review, "review with" to R.string.c_review_with, "advisor" to R.string.c_advisor, "explain" to R.string.c_explain, "init" to R.string.c_init, "compact" to R.string.c_compact, "music" to R.string.mu_c, "context" to R.string.x_c_context, "hooks" to R.string.x_c_hooks, "rules" to R.string.x_c_rules, "learn" to R.string.x_c_learn, "learned" to R.string.x_c_learned, "budget" to R.string.x_c_budget, "usage" to R.string.u_c, "agents" to R.string.a_titulo_d, "setup" to R.string.ap_rever, "suggestions" to R.string.x_c_suggestions, "background" to R.string.f_c, "copy" to R.string.x_copiar_resposta, "export" to R.string.x_exportar, "undo" to R.string.c_undo, "files" to R.string.arquivos, "github" to R.string.c_github, "terminal" to R.string.c_terminal, "linux" to R.string.c_linux, "memory" to R.string.c_memory, "skills" to R.string.c_skills, "mcp" to R.string.c_mcp, "model" to R.string.escolha_modelo)
/** De que assunto é cada um, na ordem em que aparecem quando só há a barra. O que não está aqui vai para o último. */
private val ASSUNTOS = listOf(
    R.string.v_c_trabalho to setOf("plan", "goal", "team", "best", "queue", "schedule", "todo", "discuss", "dual", "advisor", "game", "init", "explain"),
    R.string.v_c_confere to setOf("review", "review with", "diff", "undo", "check", "mutate", "verify", "why", "choices", "prune", "trim", "dedupe", "map", "api", "merge", "hidden", "lsp"),
    R.string.v_esta to setOf("new", "compact", "context", "status", "copy", "export", "paste", "view", "rename", "pin", "delete", "resume", "learn", "add-dir", "timestamps"),
    R.string.v_projeto to setOf("files", "github", "terminal", "mcp", "memory", "skills", "learned", "rules", "hooks", "secrets"),
    R.string.v_c_modelo to setOf("model", "effort", "fast", "auto", "bypass", "budget", "usage", "account", "anthropic", "openrouter", "opencode", "agents", "agent", "decisions", "packages"))
private class NaPaleta(val nome: String, val dito: String, val dele: Boolean)
@Composable private fun Comandos(comeco: String, dele: List<ComandoDele>, usa: (String) -> Unit, faz: (String) -> Unit) { val c = LocalContext.current
    // Os do agente de fora entram juntos, com o que ele mesmo diz deles.
    val todos = remember(dele, c) { COMANDOS.map { (n, d) -> NaPaleta(n, c.getString(d), false) } + dele.filter { d -> COMANDOS.none { it.first == d.nome } }.map { NaPaleta(it.nome, it.descricao, true) } }
    val grupos = remember(todos, comeco) { if (comeco.isNotBlank()) listOf(0 to Paleta.acha(todos, comeco, { it.nome }, { it.dito })) else (ASSUNTOS.map { (t, s) -> t to todos.filter { it.nome in s }.sortedBy { x -> s.indexOf(x.nome) } } + (R.string.v_app to todos.filter { x -> ASSUNTOS.none { x.nome in it.second } })).filter { it.second.isNotEmpty() } }
    LazyColumn(Modifier.padding(12.dp, 0.dp, 12.dp, 6.dp).fillMaxWidth().heightIn(max = 320.dp).clip(RoundedCornerShape(22.dp)).background(cores.caixa), contentPadding = PaddingValues(vertical = 8.dp)) { for ((t, l) in grupos) { if (t != 0) item(key = t) { Text(stringResource(t), Modifier.padding(18.dp, 12.dp, 18.dp, 4.dp), fontSize = 13.sp, fontWeight = FontWeight.Medium, color = cores.fraco) }
        items(l, key = { it.nome }) { x -> Column(Modifier.fillMaxWidth().clickable { if (x.dele) usa(x.nome) else faz(x.nome) }.heightIn(min = 52.dp).padding(18.dp, 7.dp), Arrangement.Center) { Text("/${x.nome}", fontSize = 15.sp, lineHeight = 20.sp, fontWeight = FontWeight.Medium, color = cores.azul, maxLines = 1, overflow = TextOverflow.Ellipsis); Text(x.dito, fontSize = 13.sp, lineHeight = 18.sp, color = cores.fraco, maxLines = 2, overflow = TextOverflow.Ellipsis) } } } }
}

fun nomeDa(p: Permissao) = when (p) { Permissao.PERGUNTA -> R.string.p_pergunta; Permissao.AUTOMATICO -> R.string.p_auto; Permissao.SEM_PERGUNTAS -> R.string.p_livre }
fun oQueFaz(p: Permissao) = when (p) { Permissao.PERGUNTA -> R.string.p_pergunta_d; Permissao.AUTOMATICO -> R.string.p_auto_d; Permissao.SEM_PERGUNTAS -> R.string.p_livre_d }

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
    FolhaViva({}, presa = true) {
        Column(Modifier.padding(20.dp, 0.dp, 20.dp, 12.dp), Arrangement.spacedBy(16.dp)) {
            a.de?.let { Text(stringResource(R.string.pede_agente, it), fontSize = 14.sp, color = cores.fraco) }
            Row(verticalAlignment = Alignment.CenterVertically) { val cor = if (a.perigo) cores.ruim else cores.azul; Box(Modifier.size(44.dp).chega(sobe = 0.dp).background(cor.copy(alpha = 0.14f), RoundedCornerShape(14.dp)), Alignment.Center) { Icone(if (a.perigo) Icones.erro else Icones.escudo, cor, 22.dp) }; Text(titulo(c, a), Modifier.padding(start = 14.dp), fontSize = 21.sp, lineHeight = 27.sp, fontWeight = FontWeight.SemiBold) }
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
                    Borda(stringResource(R.string.recusar), true, Modifier.weight(if (a.perigo) 0.72f else 1f)) { m.responde(Resposta.Nao()) }
                    if (a.perigo) Segure(stringResource(R.string.v_segure), cores.ruim, cores.fundo, Modifier.weight(1f)) { m.responde(Resposta.Sim) } else Cheio(stringResource(R.string.permitir), true, Modifier.weight(1f)) { m.responde(Resposta.Sim) }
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
    FolhaViva(fecha) { Column {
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
    FolhaViva({}, presa = true) {
        Column(Modifier.padding(20.dp, 0.dp, 20.dp, 12.dp), Arrangement.spacedBy(12.dp), content = conteudo)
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

/** De que conta do OpenCode sai este modelo. */
fun deQuem(m: Modelo) = Agente.modeloDe(m.slug).substringBefore('/').let { if (it.isEmpty()) "OpenCode" else "OpenCode · $it" }
@Composable fun Escolha(t: String, d: String, sim: Boolean, aoTocar: () -> Unit) = Row(Modifier.fillMaxWidth().clickable(onClick = aoTocar).heightIn(min = 56.dp).padding(20.dp, 8.dp), verticalAlignment = Alignment.CenterVertically) {
    Column(Modifier.weight(1f)) { Text(t, fontSize = 16.sp); Text(d, fontSize = 13.sp, lineHeight = 18.sp, color = cores.fraco) }
    if (sim) Box(Modifier.chega(sobe = 0.dp)) { Icone(Icones.ok, cores.azul, 20.dp) }
}

/** Quem gera as imagens: o Codex, com o plano do ChatGPT, ou um modelo do OpenRouter, pago por imagem. */
@OptIn(ExperimentalMaterial3Api::class) @Composable fun QuemDesenha(fecha: () -> Unit) { val app = LocalContext.current.app; var procura by remember { mutableStateOf("") }; val tem = app.openRouter.chave != null
    val modelos by produceState<List<String>?>(null) { value = if (!tem) emptyList() else try { Desenhista.modelos() } catch (_: java.io.IOException) { listOf(Desenhista.PADRAO) } }
    FolhaViva(fecha) { LazyColumn(contentPadding = PaddingValues(bottom = 24.dp)) {
        item { Escolha(stringResource(R.string.i_auto), stringResource(R.string.i_auto_d), app.imagensPor.isEmpty()) { app.desenhaCom(""); fecha() } }
        item { Escolha("Codex", stringResource(R.string.i_codex_d), app.imagensPor == "codex") { app.desenhaCom("codex"); fecha() } }
        item { Text("OpenRouter", Modifier.padding(20.dp, 14.dp, 20.dp, 2.dp), fontSize = 17.sp, fontWeight = FontWeight.SemiBold); Text(stringResource(if (tem) R.string.i_or_d else R.string.i_or_sem), Modifier.padding(horizontal = 20.dp), fontSize = 14.sp, lineHeight = 20.sp, color = cores.fraco) }
        if (tem) item { OutlinedTextField(procura, { procura = it }, Modifier.fillMaxWidth().padding(20.dp, 8.dp), placeholder = { Text(stringResource(R.string.buscar_modelo)) }, singleLine = true) }
        val l = modelos; if (l == null) item { Text(stringResource(R.string.carregando), Modifier.padding(20.dp, 12.dp), color = cores.fraco) }
        else items(l.filter { procura.trim().lowercase() in it }, key = { it }) { x -> Escolha(x.substringAfter('/'), x.substringBefore('/'), app.imagensPor == x) { app.desenhaCom(x); fecha() } }
    } }
}
