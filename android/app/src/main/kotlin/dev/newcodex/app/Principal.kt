package dev.newcodex.app

import android.Manifest
import android.content.Intent
import android.net.Uri
import android.os.Build
import android.os.Bundle
import android.widget.Toast
import androidx.activity.ComponentActivity
import androidx.activity.compose.BackHandler
import androidx.activity.compose.rememberLauncherForActivityResult
import androidx.activity.compose.setContent
import androidx.activity.enableEdgeToEdge
import androidx.activity.result.contract.ActivityResultContracts
import androidx.compose.foundation.clickable
import androidx.compose.foundation.layout.*
import androidx.compose.foundation.lazy.LazyColumn
import androidx.compose.foundation.lazy.items
import androidx.compose.foundation.verticalScroll
import androidx.compose.material3.*
import androidx.compose.runtime.*
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.platform.LocalContext
import androidx.compose.ui.res.stringResource
import androidx.compose.ui.text.font.FontWeight
import androidx.compose.ui.text.style.TextOverflow
import androidx.compose.ui.unit.dp
import androidx.compose.ui.unit.sp
import androidx.compose.foundation.background
import androidx.compose.foundation.combinedClickable
import androidx.compose.foundation.shape.RoundedCornerShape
import androidx.compose.foundation.text.BasicTextField
import androidx.compose.ui.draw.clip
import androidx.compose.ui.focus.FocusRequester
import androidx.compose.ui.focus.focusRequester
import androidx.compose.ui.graphics.SolidColor
import androidx.compose.ui.semantics.contentDescription
import androidx.compose.ui.semantics.semantics
import dev.newcodex.nucleo.apagaTudo
import dev.newcodex.nucleo.Estante
import androidx.core.content.FileProvider
import java.io.File
import java.util.zip.ZipEntry
import java.util.zip.ZipInputStream
import java.util.zip.ZipOutputStream
import kotlinx.coroutines.*

class Principal : ComponentActivity() {
    override fun attachBaseContext(base: android.content.Context) = super.attachBaseContext(Idioma.veste(base))
    override fun onCreate(savedInstanceState: Bundle?) {
        super.onCreate(savedInstanceState)
        enableEdgeToEdge()
        pegaErros(intent)
        setContent { Folha { Raiz() } }
    }
    override fun onNewIntent(intent: Intent) { super.onNewIntent(intent); pegaErros(intent) }
    /** Uma notificação diz de que conversa fala. */
    private fun pegaErros(i: Intent) {
        i.getStringExtra(Trabalho.TERMINAL)?.let { p -> i.removeExtra(Trabalho.TERMINAL); if (app.pastaDe(p).isDirectory) { app.abre(p); noTerminal = true; chamada++ } }
        i.getStringExtra(Trabalho.CONVERSA)?.let { k -> i.removeExtra(Trabalho.CONVERSA); val p = k.substringBefore('/'); if (app.pastaDe(p).isDirectory && p in app.projetos()) { app.abreConversa(p, k.substringAfter('/')); chamada++ } } }
    override fun onStart() { super.onStart(); app.aVista = true; app.viu(); Trabalho.atualiza(app); app.atualizacoes.aoVoltar() }
    override fun onStop() { super.onStop(); app.aVista = false; app.guardaRascunhos(); Trabalho.atualiza(app) }

    companion object { /** A notificação chamou para o terminal, e não para a conversa. */ var noTerminal = false; var rascunho by mutableStateOf<String?>(null); /** Muda quando uma notificação chama uma conversa. */ var chamada by mutableIntStateOf(0) }
}

private enum class Tela { CONVERSA, REVISAR, CONTAS, ARQUIVOS, REGRAS, REPOS, GITHUB, SABERES, LOJA, LINUX, TERMINAL, MCP, CONFIG, HOOKS, TRAVAS, FUNDO, USO, AGENTES, MUSICA, ERROS, ATUALIZA }

@Composable private fun Raiz() {
    val c = LocalContext.current; val app = c.app
    if (!app.pronto) { androidx.compose.foundation.layout.Box(Modifier.fillMaxSize().background(cores.fundo)); return }
    var tela by remember { mutableStateOf(Tela.CONVERSA) }; var arquivo by remember { mutableStateOf<File?>(null) }
    if (app.etapa >= 0 && tela != Tela.LINUX && tela != Tela.TERMINAL) { Apresentacao { tela = Tela.LINUX }; return }
    if (!app.conectado && tela != Tela.LINUX && tela != Tela.TERMINAL) { TelaContas({ tela = Tela.LINUX }, null); return }
    val nome = app.projeto
    val gaveta = rememberDrawerState(DrawerValue.Closed)
    val escopo = rememberCoroutineScope()
    val fecha: () -> Unit = { escopo.launch { gaveta.close() } }
    // De onde a tela foi aberta: das Configurações volta-se para elas.
    var base by remember { mutableStateOf(Tela.CONVERSA) }; val volta = { tela = base; base = Tela.CONVERSA }
    LaunchedEffect(Principal.chamada) { if (Principal.chamada > 0) { base = Tela.CONVERSA; tela = if (Principal.noTerminal) Tela.TERMINAL else Tela.CONVERSA; Principal.noTerminal = false; gaveta.snapTo(DrawerValue.Closed) } }
    when (tela) {
        Tela.CONFIG -> TelaConfig({ base = Tela.CONFIG; tela = it }) { tela = Tela.CONVERSA }
        Tela.CONTAS -> TelaContas({ tela = Tela.LINUX }) { volta() }
        Tela.REVISAR -> if (nome != null) TelaRevisar(app.motor(nome)) { tela = Tela.CONVERSA }
        Tela.ARQUIVOS -> if (nome != null) TelaArquivos(app.pastaDe(nome), arquivo) { tela = Tela.CONVERSA }
        Tela.REPOS -> { val antes = remember { app.projeto }; LaunchedEffect(app.projeto) { if (app.projeto != antes) tela = Tela.CONVERSA }; TelaRepos({ tela = Tela.CONTAS }) { tela = Tela.CONVERSA } }
        Tela.GITHUB -> if (nome != null) TelaGitHub(app.motor(nome), { tela = Tela.REVISAR }) { tela = Tela.CONVERSA }
        Tela.SABERES -> if (nome != null) TelaSaberes(app.motor(nome), { tela = Tela.LOJA }) { volta() }
        Tela.LOJA -> TelaLoja { tela = Tela.SABERES }
        Tela.LINUX -> TelaLinux({ tela = Tela.AGENTES }, { comando -> if (nome != null) { if (comando != null) app.motor(nome).terminal.abre(comando = comando); tela = Tela.TERMINAL } }) { volta() }
        Tela.TERMINAL -> if (nome != null) TelaTerminal(app.motor(nome), { tela = Tela.LINUX }, { tela = Tela.AGENTES }) { volta() }
        Tela.MCP -> if (nome != null) TelaMcp(app.motor(nome)) { volta() }
        Tela.HOOKS -> if (nome != null) TelaHooks(app.motor(nome)) { volta() }
        Tela.TRAVAS -> if (nome != null) TelaTravas(app.motor(nome)) { volta() }
        Tela.FUNDO -> TelaFundo { volta() }
        Tela.MUSICA -> TelaMusica { volta() }
        Tela.ERROS -> TelaErros { volta() }
        Tela.ATUALIZA -> TelaAtualiza { volta() }
        Tela.USO -> TelaUso({ tela = Tela.AGENTES }) { volta() }
        Tela.AGENTES -> TelaAgentes({ if (nome != null) { app.motor(nome).terminal.abre(comando = it); tela = Tela.TERMINAL } }, { tela = Tela.LINUX }) { volta() }
        Tela.REGRAS -> TelaTexto(app.suasRegras, stringResource(R.string.instrucoes), stringResource(R.string.instrucoes_dica)) { volta() }
        Tela.CONVERSA -> ModalNavigationDrawer({ ModalDrawerSheet(drawerContainerColor = cores.fundo, modifier = Modifier.widthIn(max = 340.dp)) { Gaveta(gaveta.isOpen || gaveta.targetValue == DrawerValue.Open, fecha) { fecha(); arquivo = null; tela = it } } }, drawerState = gaveta) {
            BackHandler(gaveta.isOpen) { fecha() }; ConviteParaAtualizar()
            if (nome != null) { val m = app.motor(nome); LaunchedEffect(m, m.trabalhando) { if (app.aVista) app.viu() }
                key(m) { TelaConversa(m, { escopo.launch { gaveta.open() } }, { if (m.mudancas.isEmpty()) Toast.makeText(c, R.string.sem_mudancas, Toast.LENGTH_SHORT).show() else tela = Tela.REVISAR }, { arquivo = it; tela = Tela.ARQUIVOS }, { tela = Tela.GITHUB }, { tela = Tela.SABERES }, { tela = Tela.TERMINAL }, { tela = Tela.MCP }, { tela = Tela.REPOS }, { tela = when (it) { "hooks" -> Tela.HOOKS; "background" -> Tela.FUNDO; "usage" -> Tela.USO; "music" -> Tela.MUSICA; "agents" -> Tela.AGENTES; "account" -> Tela.CONTAS; "theme", "language" -> Tela.CONFIG; "errors" -> Tela.ERROS; "news" -> Tela.ATUALIZA; else -> Tela.TRAVAS } }) { tela = Tela.LINUX } } }
        }
    }
}

/** Os jeitos de ter um projeto: vazio, do GitHub ou de um .zip. O mesmo menu na gaveta e numa conversa nova. */
@Composable fun MenuDeProjeto(fecha: () -> Unit, novo: () -> Unit, clona: () -> Unit, importa: () -> Unit) { Item(R.string.novo_projeto) { fecha(); novo() }; Item(R.string.clonar) { fecha(); clona() }; Item(R.string.importar) { fecha(); importa() } }
/** Escolhe um .zip e faz dele um projeto. */
@Composable fun trazZip(depois: () -> Unit = {}): () -> Unit {
    val app = LocalContext.current.app
    val escolhe = rememberLauncherForActivityResult(ActivityResultContracts.OpenDocument()) { uri -> if (uri != null) app.escopo.launch { importa(app, uri)?.let { Toast.makeText(app, app.getString(R.string.importou_ruim, it), Toast.LENGTH_LONG).show() } ?: depois() } }
    return { escolhe.launch(arrayOf("application/zip", "application/x-zip-compressed", "application/octet-stream")) }
}

private sealed interface NaGaveta { class Nome(val c: Estante.Conversa) : NaGaveta; class Apaga(val c: Estante.Conversa) : NaGaveta; class ApagaProjeto(val p: String) : NaGaveta; class NomeProjeto(val p: String) : NaGaveta; data object Novo : NaGaveta }

/**
 * Só conversas, agrupadas pelo projeto delas: é para isso que se abre a gaveta. As ferramentas do projeto ficam no menu da conversa, e o que é
 * do app, em Configurações.
 */
@Composable private fun Gaveta(aberta: Boolean, fecha: () -> Unit, vai: (Tela) -> Unit) {
    val c = LocalContext.current; val app = c.app
    val atual = app.projeto; val m = app.atual
    var busca by remember { mutableStateOf<String?>(null) }; var pede by remember { mutableStateOf<NaGaveta?>(null) }
    val virados = remember { mutableStateMapOf<String, Boolean>() }; val inteiros = remember { mutableStateListOf<String>() }
    val traz = trazZip(fecha)
    LaunchedEffect(aberta) { if (!aberta) busca = null }
    val grupos by produceState(emptyList<Estante.Grupo>(), aberta, atual, m, app.listaVez, app.trabalhando.size) { value = withContext(Dispatchers.IO) { app.estante.le(app.projetos().associateWith { app.pastaDe(it).lastModified() }) } }
    val b = busca
    val achados by produceState<List<Estante.Achado>?>(null, b, grupos) { if (b.isNullOrBlank()) { value = null; return@produceState }; delay(200); value = withContext(Dispatchers.IO) { app.estante.procura(grupos, b) { !isActive } } }
    fun abre(x: Estante.Conversa) { app.abreConversa(x.projeto, x.id); fecha() }
    BackHandler(aberta && b != null) { busca = null }
    Column(Modifier.fillMaxHeight()) {
        Row(Modifier.fillMaxWidth().height(64.dp).padding(start = 20.dp, end = 8.dp), verticalAlignment = Alignment.CenterVertically) {
            if (b == null) { Text("NewCodex", Modifier.weight(1f), fontSize = 20.sp, fontWeight = FontWeight.SemiBold); IconButton({ vai(Tela.MUSICA) }) { Icone(Icones.nota, if (app.tocador.tocando) cores.azul else cores.fraco, dito = stringResource(R.string.mu_titulo)) }; IconButton({ busca = "" }) { Icone(Icones.lupa, cores.fraco, dito = stringResource(R.string.g_buscar)) }; IconButton({ vai(Tela.CONFIG) }) { Icone(Icones.ajustes, cores.fraco, dito = stringResource(R.string.g_config)) } }
            else { val foco = remember { FocusRequester() }; LaunchedEffect(Unit) { foco.requestFocus() }
                BasicTextField(b, { busca = it }, Modifier.weight(1f).focusRequester(foco), textStyle = Corpo.copy(color = cores.texto), singleLine = true, cursorBrush = SolidColor(cores.azul), decorationBox = { x -> if (b.isEmpty()) Text(stringResource(R.string.g_buscar), style = Corpo, color = cores.fraco); x() })
                IconButton({ busca = null }) { Icone(Icones.x, cores.fraco, dito = stringResource(R.string.fechar)) } }
        }
        LazyColumn(Modifier.weight(1f), contentPadding = PaddingValues(bottom = 16.dp)) {
            if (!b.isNullOrBlank()) {
                val l = achados; if (l != null && l.isEmpty()) item { Text(stringResource(R.string.arq_nada), Modifier.padding(20.dp), style = Corpo, color = cores.fraco) }
                items(l.orEmpty(), key = { it.conversa.chave }) { x -> LinhaDaConversa(x.conversa, x.conversa.chave == m?.chave, x.trecho.ifEmpty { app.nomeDe(x.conversa.projeto) }, { abre(x.conversa) }) { pede = it } }
                return@LazyColumn
            }
            item(key = "/nova") { Row(Modifier.fillMaxWidth().padding(16.dp, 4.dp, 16.dp, 12.dp).clip(RoundedCornerShape(14.dp)).background(cores.caixa).clickable { app.abreConversa(atual?.takeIf { !app.estante.ehSolta(it) } ?: NOVO); fecha() }.heightIn(min = 52.dp).padding(horizontal = 14.dp), verticalAlignment = Alignment.CenterVertically) { Icone(Icones.mais, cores.azul, 22.dp); Text(stringResource(R.string.nova_conversa), Modifier.padding(start = 12.dp), fontSize = 16.sp, fontWeight = FontWeight.Medium, color = cores.azul) } }
            // O que pede atenção em qualquer projeto, sem procurar: esperando você, trabalhando, ou pronto e ainda não visto.
            val vivas = grupos.flatMap { it.conversas }.filter { x -> x.chave != m?.chave && (x.chave in app.novas || app.motorDe(x.chave)?.let { it.trabalhando || it.esperaVoce } == true) }.sortedByDescending { app.motorDe(it.chave)?.esperaVoce == true }
            if (vivas.isNotEmpty()) { item(key = "/agora") { Text(stringResource(R.string.g_agora), Modifier.padding(20.dp, 8.dp, 20.dp, 4.dp), fontSize = 13.sp, color = cores.fraco) }; items(vivas, key = { "/v/${it.chave}" }) { x -> LinhaDaConversa(x, false, app.nomeDe(x.projeto).takeIf { !app.estante.ehSolta(x.projeto) }, { abre(x) }) { pede = it } } }
            for (g in grupos.filter { !it.solta }) {
                val abertoG = virados[g.projeto] ?: (g.projeto == atual || g.fixo)
                item(key = "/p/${g.projeto}") { Row(Modifier.fillMaxWidth().clickable { virados[g.projeto] = !abertoG }.heightIn(min = 48.dp).padding(start = 14.dp, end = 4.dp), verticalAlignment = Alignment.CenterVertically) {
                    Icone(if (abertoG) Icones.baixo else Icones.frente, cores.fraco, 18.dp); if (g.fixo) { Spacer(Modifier.width(4.dp)); Icone(Icones.alfinete, cores.fraco, 16.dp, stringResource(R.string.g_fixado)) }
                    Text(g.nome, Modifier.weight(1f).padding(horizontal = 8.dp), fontSize = 15.sp, fontWeight = FontWeight.SemiBold, maxLines = 1, overflow = TextOverflow.Ellipsis)
                    if (!abertoG && g.conversas.isNotEmpty()) Text("${g.conversas.size}", fontSize = 13.sp, color = cores.fraco)
                    IconButton({ app.abreConversa(g.projeto); fecha() }) { Icone(Icones.mais, cores.fraco, 20.dp, stringResource(R.string.g_nova_em, g.nome)) }
                    Cardapio(Icones.pontos, stringResource(R.string.arq_mais)) { some -> Item(if (g.fixo) R.string.g_desafixar else R.string.g_fixar) { some(); app.escopo.launch { withContext(Dispatchers.IO) { app.estante.fixa(g.projeto) }; app.mudouLista() } }; Item(R.string.arq_renomear) { some(); pede = NaGaveta.NomeProjeto(g.projeto) }; Item(R.string.exportar) { some(); app.escopo.launch { exporta(app, g.projeto)?.let { c.startActivity(Intent.createChooser(it, null)) } } }; Item(R.string.apagar_projeto, ruim = true) { some(); pede = NaGaveta.ApagaProjeto(g.projeto) } }
                } }
                if (abertoG) { val todas = g.projeto in inteiros; val quais = if (todas) g.conversas else g.conversas.filterIndexed { i, x -> i < POUCAS || x.fixa || x.chave == m?.chave }
                    items(quais, key = { it.chave }) { x -> LinhaDaConversa(x, x.chave == m?.chave, null, { abre(x) }) { pede = it } }
                    if (g.conversas.isEmpty()) item(key = "/n/${g.projeto}") { Text(stringResource(R.string.g_sem_conversas), Modifier.padding(40.dp, 6.dp, 20.dp, 12.dp), fontSize = 14.sp, color = cores.fraco) }
                    if (todas || quais.size < g.conversas.size) item(key = "/t/${g.projeto}") { Text(if (todas) stringResource(R.string.ver_menos) else stringResource(R.string.g_ver_mais, g.conversas.size - quais.size), Modifier.fillMaxWidth().clickable { if (todas) inteiros -= g.projeto else inteiros += g.projeto }.padding(40.dp, 12.dp), fontSize = 14.sp, color = cores.azul) }
                }
            }
            val soltas = grupos.filter { it.solta }.flatMap { it.conversas }.sortedWith(compareByDescending<Estante.Conversa> { it.fixa }.thenByDescending { it.quando })
            if (soltas.isNotEmpty()) { val todas = "" in inteiros; val quais = if (todas) soltas else soltas.filterIndexed { i, x -> i < POUCAS || x.fixa || x.chave == m?.chave }
                item(key = "/soltas") { Text(stringResource(R.string.n_sem_projeto), Modifier.padding(20.dp, 16.dp, 20.dp, 8.dp), fontSize = 15.sp, fontWeight = FontWeight.SemiBold) }
                items(quais, key = { it.chave }) { x -> LinhaDaConversa(x, x.chave == m?.chave, null, { abre(x) }) { pede = it } }
                if (todas || quais.size < soltas.size) item(key = "/t") { Text(if (todas) stringResource(R.string.ver_menos) else stringResource(R.string.g_ver_mais, soltas.size - quais.size), Modifier.fillMaxWidth().clickable { if (todas) inteiros -= "" else inteiros += "" }.padding(40.dp, 12.dp), fontSize = 14.sp, color = cores.azul) } }
            item(key = "/projeto") { Box(Modifier.padding(top = 8.dp)) { var menu by remember { mutableStateOf(false) }
                Row(Modifier.fillMaxWidth().clickable { menu = true }.heightIn(min = 48.dp).padding(horizontal = 14.dp), verticalAlignment = Alignment.CenterVertically) { Icone(Icones.pasta, cores.fraco, 18.dp); Text(stringResource(R.string.g_adicionar), Modifier.padding(start = 8.dp), fontSize = 15.sp, color = cores.fraco) }
                DropdownMenu(menu, { menu = false }, containerColor = cores.caixa) { MenuDeProjeto({ menu = false }, { pede = NaGaveta.Novo }, { vai(Tela.REPOS) }, traz) } } }
        }
    }
    when (val q = pede) {
        null -> {}
        NaGaveta.Novo -> Nomeia(stringResource(R.string.novo_projeto), "", { pede = null }) { pede = null; app.cria(it); fecha() }
        is NaGaveta.Nome -> Nomeia(stringResource(R.string.g_renomear), q.c.titulo, { pede = null }) { n -> pede = null; app.escopo.launch { withContext(Dispatchers.IO) { app.estante.renomeia(q.c.projeto, q.c.id, n) }; app.mudouLista() } }
        is NaGaveta.NomeProjeto -> Nomeia(stringResource(R.string.arq_renomear), app.nomeDe(q.p), { pede = null }) { n -> pede = null; app.escopo.launch { withContext(Dispatchers.IO) { app.estante.renomeia(q.p, null, n) }; app.mudouLista() } }
        is NaGaveta.Apaga -> Certeza(stringResource(R.string.g_apagar_certeza, q.c.titulo), stringResource(R.string.apagar), { pede = null }) { pede = null; app.apagaConversa(q.c.projeto, q.c.id) }
        is NaGaveta.ApagaProjeto -> Certeza(stringResource(R.string.apagar_certeza, app.nomeDe(q.p)), stringResource(R.string.apagar), { pede = null }) { pede = null; app.apaga(q.p) }
    }
}
private const val POUCAS = 5

@OptIn(androidx.compose.foundation.ExperimentalFoundationApi::class) @Composable private fun LinhaDaConversa(x: Estante.Conversa, esta: Boolean, embaixo: String?, abre: () -> Unit, pede: (NaGaveta) -> Unit) {
    val app = LocalContext.current.app; val m = app.motorDe(x.chave); var menu by remember { mutableStateOf(false) }
    Box { Row(Modifier.fillMaxWidth().padding(horizontal = 8.dp).clip(RoundedCornerShape(10.dp)).background(if (esta) cores.caixa else cores.fundo).combinedClickable(onLongClick = { menu = true }, onClick = abre).heightIn(min = 46.dp).padding(start = 10.dp, end = 12.dp, top = 4.dp, bottom = 4.dp), verticalAlignment = Alignment.CenterVertically) {
        Box(Modifier.width(22.dp), Alignment.CenterStart) { when {
            m?.esperaVoce == true -> Bolinha(cores.ruim, stringResource(R.string.g_espera)); m?.trabalhando == true -> CircularProgressIndicator(Modifier.size(14.dp), strokeWidth = 2.dp)
            x.chave in app.novas -> Bolinha(cores.azul, stringResource(R.string.g_pronta)); x.fixa -> Icone(Icones.alfinete, cores.fraco, 14.dp, stringResource(R.string.g_fixado))
        } }
        Column(Modifier.weight(1f)) { Text(x.titulo, fontSize = 15.sp, lineHeight = 20.sp, fontWeight = if (esta) FontWeight.Medium else FontWeight.Normal, maxLines = 1, overflow = TextOverflow.Ellipsis)
            val dito = if (m?.esperaVoce == true) stringResource(R.string.g_espera) else embaixo; if (dito != null) Text(dito, fontSize = 13.sp, lineHeight = 18.sp, color = if (m?.esperaVoce == true) cores.ruim else cores.fraco, maxLines = 1, overflow = TextOverflow.Ellipsis) }
        Text(remember(x.quando, app.listaVez) { haQuanto(app, x.quando) }, Modifier.padding(start = 8.dp), fontSize = 12.sp, color = cores.fraco, maxLines = 1)
    }
        DropdownMenu(menu, { menu = false }, containerColor = cores.caixa) {
            Item(R.string.arq_renomear) { menu = false; pede(NaGaveta.Nome(x)) }; Item(if (x.fixa) R.string.g_desafixar else R.string.g_fixar) { menu = false; app.escopo.launch { withContext(Dispatchers.IO) { app.estante.fixa(x.projeto, x.id) }; app.mudouLista() } }
            if (m?.trabalhando == true) Item(R.string.parar) { menu = false; m.para() } else Item(R.string.apagar, ruim = true) { menu = false; pede(NaGaveta.Apaga(x)) }
        }
    }
}
@Composable fun Bolinha(cor: androidx.compose.ui.graphics.Color, dito: String) = Box(Modifier.size(9.dp).background(cor, androidx.compose.foundation.shape.CircleShape).semantics { contentDescription = dito })
/** Há quanto tempo, no menor espaço: "agora", "5 min", "3 h", "2 d", e depois a data. */
fun haQuanto(app: App, quando: Long): String { val min = (System.currentTimeMillis() - quando) / 60_000
    return if (min < 1) app.getString(R.string.g_agora_mesmo) else if (min < 60) "$min min" else if (min < 24 * 60) "${min / 60} h" else if (min < 7 * 24 * 60) "${min / (24 * 60)} d" else android.text.format.DateUtils.formatDateTime(app, quando, android.text.format.DateUtils.FORMAT_SHOW_DATE or android.text.format.DateUtils.FORMAT_ABBREV_ALL or android.text.format.DateUtils.FORMAT_NUMERIC_DATE) }

/** O que é do app, e não de uma conversa. */
@Composable private fun TelaConfig(vai: (Tela) -> Unit, volta: () -> Unit) {
    BackHandler { volta() }
    Column(Modifier.fillMaxSize().safeDrawingPadding()) { Cabeca(stringResource(R.string.g_config), volta); HorizontalDivider()
        Column(Modifier.verticalScroll(androidx.compose.foundation.rememberScrollState()).padding(16.dp), Arrangement.spacedBy(8.dp)) {
            val idiomas = Idioma.TODOS.toMap(); var fala by remember { mutableStateOf(false) }; val tela = LocalContext.current
            Secao(R.string.ap_geral); Cartao { Box { LinhaDoCartao(Icones.balao, stringResource(R.string.ap_idioma), if (Idioma.escolhido(tela) == null) stringResource(R.string.ap_do_celular) else "", idiomas[Idioma.atual(tela)].orEmpty(), Icones.baixo) { fala = true }; MenuDeIdioma(fala) { fala = false } }; Risca()
                LinhaDoCartao(Icones.estrela, stringResource(R.string.ap_rever), stringResource(R.string.ap_rever_d)) { tela.app.etapa = 0 } }
            Secao(R.string.n_conta); Cartao { LinhaDoCartao(Icones.pessoa, stringResource(R.string.contas), stringResource(R.string.g_contas_d)) { vai(Tela.CONTAS) }; Risca(); LinhaDoCartao(Icones.alvo, stringResource(R.string.u_titulo), stringResource(R.string.u_titulo_d)) { vai(Tela.USO) } }
            Secao(R.string.n_agente); Cartao { LinhaDoCartao(Icones.computador, stringResource(R.string.agentes), stringResource(R.string.a_titulo_d)) { vai(Tela.AGENTES) }; Risca(); LinhaDoCartao(Icones.lapis, stringResource(R.string.instrucoes), stringResource(R.string.g_instrucoes_d)) { vai(Tela.REGRAS) }; Risca(); LinhaDoCartao(Icones.estrela, stringResource(R.string.saberes), stringResource(R.string.g_saberes_d)) { vai(Tela.SABERES) }; Risca()
                LinhaDoCartao(Icones.escudo, stringResource(R.string.x_regras), stringResource(R.string.x_regras_d)) { vai(Tela.TRAVAS) }; Risca(); LinhaDoCartao(Icones.barra, "Hooks", stringResource(R.string.x_hooks_d)) { vai(Tela.HOOKS) } }
            val app = LocalContext.current.app; var limite by remember { mutableStateOf(false) }; var pinta by remember { mutableStateOf(false) }
            Secao(R.string.x_trabalho); Cartao { Chave(R.string.x_sugerir, R.string.x_sugerir_d, app.sugerir) { app.gosta(sugere = it) }; Risca(); Chave(R.string.x_aprender, R.string.x_aprender_d, app.aprender) { app.gosta(aprende = it) }; Risca()
                LinhaDoCartao(Icones.alvo, stringResource(R.string.x_teto), stringResource(R.string.x_teto_d), app.teto?.toString() ?: stringResource(R.string.x_sem_limite)) { limite = true }; Risca()
                LinhaDoCartao(Icones.estrela, stringResource(R.string.i_titulo), remember(app.imagensPor, app.codex, app.contas) { app.quemDesenha() }) { pinta = true } }; if (pinta) QuemDesenha { pinta = false }
            if (limite) Nomeia(stringResource(R.string.x_teto_como), app.teto?.toString() ?: "200k", { limite = false }) { t -> val v = dev.newcodex.nucleo.Teto.le(t); if (v != null || t.trim() == "off" || t.trim() == "0") { app.limita(gasto = v); limite = false } }
            Secao(R.string.mu_titulo); Cartao { LinhaDoCartao(Icones.nota, stringResource(R.string.mu_titulo), stringResource(R.string.mu_d)) { vai(Tela.MUSICA) } }
            Secao(R.string.n_ambiente); Cartao { LinhaDoCartao(Icones.celular, stringResource(R.string.f_titulo), stringResource(R.string.f_titulo_d)) { vai(Tela.FUNDO) }; Risca(); LinhaDoCartao(Icones.chip, stringResource(R.string.g_linux), stringResource(R.string.g_linux_d)) { vai(Tela.LINUX) }; Risca(); LinhaDoCartao(Icones.ramo, stringResource(R.string.mcp), stringResource(R.string.g_mcp_d)) { vai(Tela.MCP) } }
            val erros by produceState(0, app.errosVez) { value = withContext(Dispatchers.IO) { app.falhas.lista().size } }
            Secao(R.string.at_app); Cartao { LinhaDoCartao(Icones.recarrega, stringResource(R.string.at_titulo), app.atualizacoes.let { a -> a.nova?.let { stringResource(R.string.at_nova, it.nome) } ?: a.nome }, forte = app.atualizacoes.nova != null) { vai(Tela.ATUALIZA) }; Risca(); LinhaDoCartao(Icones.erro, stringResource(R.string.er_titulo), stringResource(R.string.er_titulo_d), if (erros > 0) "$erros" else "") { vai(Tela.ERROS) } }
        }
    }
}

@Composable fun Chave(t: Int, d: Int, sim: Boolean, muda: (Boolean) -> Unit) = Row(Modifier.fillMaxWidth().clickable { muda(!sim) }.heightIn(min = 64.dp).padding(start = 16.dp, end = 14.dp, top = 10.dp, bottom = 10.dp), verticalAlignment = Alignment.CenterVertically) { Column(Modifier.weight(1f).padding(end = 12.dp)) { Text(stringResource(t), fontSize = 16.sp, lineHeight = 22.sp); Text(stringResource(d), fontSize = 14.sp, lineHeight = 19.sp, color = cores.fraco) }; Switch(sim, muda) }

@Composable fun Certeza(texto: String, sim: String, nao: () -> Unit, faz: () -> Unit) = AlertDialog(nao, { TextButton(faz) { Text(sim, color = cores.ruim) } }, dismissButton = { TextButton(nao) { Text(stringResource(R.string.cancelar)) } }, text = { Text(texto, style = Corpo, color = cores.texto) })

// ---------- botões ----------

@Composable fun Cheio(texto: String, vale: Boolean = true, modifier: Modifier = Modifier, cor: androidx.compose.ui.graphics.Color = cores.azul, sobre: androidx.compose.ui.graphics.Color = cores.noAzul, aoTocar: () -> Unit) =
    Button(aoTocar, modifier.heightIn(min = 52.dp), vale, colors = ButtonDefaults.buttonColors(containerColor = cor, contentColor = sobre)) { Text(texto, fontSize = 16.sp) }
@Composable fun Borda(texto: String, vale: Boolean = true, modifier: Modifier = Modifier, aoTocar: () -> Unit) = OutlinedButton(aoTocar, modifier.heightIn(min = 52.dp), vale, colors = ButtonDefaults.outlinedButtonColors(contentColor = cores.texto)) { Text(texto, fontSize = 16.sp) }
@Composable fun Leve(texto: String, aoTocar: () -> Unit) = TextButton(aoTocar, Modifier.heightIn(min = 48.dp)) { Text(texto, fontSize = 15.sp) }

// ---------- contas ----------

@Composable private fun TelaContas(linux: () -> Unit, volta: (() -> Unit)?) {
    if (volta != null) BackHandler { volta() }
    Column(Modifier.fillMaxSize().safeDrawingPadding().verticalScroll(androidx.compose.foundation.rememberScrollState()).padding(horizontal = 24.dp), verticalArrangement = if (volta == null) Arrangement.Center else Arrangement.Top) {
        if (volta == null) {
            Text(stringResource(R.string.boas_titulo), fontSize = 32.sp, lineHeight = 38.sp, fontWeight = FontWeight.SemiBold)
            Spacer(Modifier.height(12.dp)); Text(stringResource(R.string.boas_texto), style = Corpo, color = cores.fraco); Spacer(Modifier.height(32.dp))
        } else { Row(Modifier.height(64.dp).offset(x = (-12).dp), verticalAlignment = Alignment.CenterVertically) { IconButton(volta) { Icone(Icones.volta, dito = stringResource(R.string.voltar)) }; Text(stringResource(R.string.contas), fontSize = 20.sp, fontWeight = FontWeight.SemiBold) } }
        Contas(volta != null, linux)
    }
}
/** As contas, para entrar e sair. `todas`: também as que não dão modelo, como o GitHub. */
@Composable fun ColumnScope.Contas(todas: Boolean, linux: () -> Unit) {
    val c = LocalContext.current; val app = c.app
    var esperando by remember { mutableStateOf<Job?>(null) }
    var erro by remember { mutableStateOf("") }
    var chave by remember { mutableStateOf<String?>(null) }
    @Suppress("UNUSED_EXPRESSION") app.contas
    val pagina = "${stringResource(R.string.login_pronto)}<p><a href=\"newcodex://volta\">${stringResource(R.string.login_abrir)}</a>"
    fun entra(faz: suspend ((String) -> Unit) -> Unit) {
        erro = ""
        Trabalho.entrando = true; Trabalho.liga(app) // sem isto o Android congela o app enquanto o navegador está na frente, e o retorno se perde
        esperando = app.escopo.launch {
            try {
                withContext(Dispatchers.IO) { faz { url -> app.escopo.launch { try { c.startActivity(Intent(Intent.ACTION_VIEW, Uri.parse(url))) } catch (_: android.content.ActivityNotFoundException) { erro = app.getString(R.string.sem_navegador); esperando?.cancel() } } } }
                app.contas++
            } catch (e: TimeoutCancellationException) { erro = app.getString(R.string.login_recusou) } catch (e: CancellationException) { throw e } catch (_: dev.newcodex.nucleo.RecusouLogin) { erro = app.getString(R.string.login_recusou) } catch (e: Exception) { erro = app.conhecido(e) ?: app.getString(R.string.erro_rede, e.message ?: e.toString()) }
            finally { esperando = null; Trabalho.acabouLogin(app) }
        }
    }
    val email = app.chatGpt.email; val livre = esperando == null
    if (email == null) { Cheio(stringResource(R.string.com_chatgpt), livre, Modifier.fillMaxWidth()) { entra { abre -> app.chatGpt.entra(pagina, abre); if (app.modelo == null) runCatching { dev.newcodex.nucleo.ChatGpt { app.chatGpt.token(it) }.modelos().firstOrNull() }.getOrNull()?.let { m -> withContext(Dispatchers.Main) { app.escolhe(m) } } } }; Nota(R.string.com_chatgpt_d) }
    else {
        for (id in app.contasChatGpt) { val quem = app.chatGptDe(id).email ?: continue
            Conectada("ChatGPT", if (id == app.contaPadrao && app.contasChatGpt.size > 1) stringResource(R.string.k_conta_em_uso, quem) else quem) { app.escopo.launch { app.saiDaConta(id) } }
            if (id != app.contaPadrao) Leve(stringResource(R.string.k_conta_usar)) { app.usaConta(id) } }
        // No navegador, a pessoa escolhe com que conta entra; a de antes continua aqui.
        Leve(stringResource(R.string.k_conta_outra)) { if (livre) entra { abre -> val nova = app.novaConta(); nova.entra(pagina, abre); withContext(Dispatchers.Main) { app.entrou(nova) } } }
    }
    Spacer(Modifier.height(20.dp))
    var deles by remember { mutableStateOf<String?>(null) }; val ka = deles
    if (app.anthropic.chave != null) Conectada("Anthropic", stringResource(R.string.conectado)) { app.anthropic.sai(); app.contas++ } else {
        Borda(stringResource(R.string.k_anthropic_entrar), livre, Modifier.fillMaxWidth()) { deles = ""; abreNoNavegador(c, dev.newcodex.nucleo.Anthropic.CHAVES) }; Nota(R.string.k_anthropic_d)
        if (ka != null) { OutlinedTextField(ka, { deles = it }, Modifier.fillMaxWidth(), singleLine = true, visualTransformation = androidx.compose.ui.text.input.PasswordVisualTransformation(), label = { Text("sk-ant-api…") })
            Leve(stringResource(R.string.concluir)) { erro = ""; app.escopo.launch { try { withContext(Dispatchers.IO) { app.conectaAnthropic(ka) }; deles = null } catch (e: CancellationException) { throw e } catch (_: IllegalArgumentException) { erro = app.getString(R.string.chave_ruim) } catch (e: Exception) { erro = if (e is dev.newcodex.nucleo.ErroApi && e.tipo == dev.newcodex.nucleo.ErroApi.Tipo.DESCONECTADO) app.getString(R.string.chave_ruim) else app.diz(e) } } } }
    }
    Spacer(Modifier.height(20.dp))
    if (app.openRouter.chave == null) {
        Borda(stringResource(R.string.com_openrouter), livre, Modifier.fillMaxWidth()) { entra { abre -> app.openRouter.entra(pagina, abre) } }; Nota(R.string.com_openrouter_d)
        val k = chave
        if (k == null) Leve(stringResource(R.string.colar_chave)) { chave = "" } else {
            OutlinedTextField(k, { chave = it }, Modifier.fillMaxWidth(), singleLine = true, visualTransformation = androidx.compose.ui.text.input.PasswordVisualTransformation(), label = { Text("sk-or-…") })
            Leve(stringResource(R.string.concluir)) { try { app.openRouter.usa(k); chave = null; app.contas++ } catch (_: IllegalArgumentException) { erro = app.getString(R.string.chave_ruim) } }
        }
    } else Conectada("OpenRouter", stringResource(R.string.conectado)) { app.openRouter.sai(); app.contas++ }
    if (todas) {
        Spacer(Modifier.height(20.dp))
        val gh = app.gitHub; var token by remember { mutableStateOf<String?>(null) }; val t = token
        if (gh != null) Conectada("GitHub", gh.login + if (gh.vence.isEmpty()) "" else " · " + stringResource(R.string.vence, gh.vence)) { app.gitHub = null; app.contas++ } else {
            Borda(stringResource(R.string.com_github), livre, Modifier.fillMaxWidth()) { token = ""; abreNoNavegador(c, dev.newcodex.nucleo.GitHubApi.CRIA_TOKEN) }; Nota(R.string.com_github_d)
            if (t != null) { OutlinedTextField(t, { token = it }, Modifier.fillMaxWidth(), singleLine = true, visualTransformation = androidx.compose.ui.text.input.PasswordVisualTransformation(), label = { Text("github_pat_…") })
                Leve(stringResource(R.string.token_classico)) { abreNoNavegador(c, dev.newcodex.nucleo.GitHubApi.CRIA_CLASSICO) }
                Leve(stringResource(R.string.concluir)) { erro = ""; app.escopo.launch { try { val g = app.gitHubApi.entra(t); app.gitHub = g; token = null; app.contas++ } catch (e: Exception) { erro = if (e is IllegalArgumentException || e is dev.newcodex.nucleo.ErroApi) app.getString(R.string.chave_ruim_gh) else app.conhecido(e) ?: app.getString(R.string.erro_rede, e.message) } } } }
        }
    }
    Spacer(Modifier.height(20.dp)); Borda(stringResource(R.string.com_agente), livre, Modifier.fillMaxWidth(), linux); Nota(R.string.com_agente_d)
    if (!livre) { Spacer(Modifier.height(20.dp)); Text(stringResource(R.string.esperando), style = Corpo); Leve(stringResource(R.string.cancelar)) { esperando?.cancel() } }
    if (erro.isNotEmpty()) { Spacer(Modifier.height(16.dp)); Text(erro, style = Corpo, color = cores.ruim) }
}
@Composable private fun Nota(t: Int) = Text(stringResource(t), Modifier.padding(start = 4.dp, top = 6.dp), fontSize = 14.sp, color = cores.fraco)
@Composable private fun Conectada(nome: String, quem: String, sai: () -> Unit) = Row(Modifier.fillMaxWidth().heightIn(min = 56.dp), verticalAlignment = Alignment.CenterVertically) {
    Column(Modifier.weight(1f)) { Text(nome, fontSize = 17.sp, fontWeight = FontWeight.Medium); Text(quem, fontSize = 14.sp, color = cores.fraco, maxLines = 1, overflow = TextOverflow.Ellipsis) }
    Leve(stringResource(R.string.sair), sai)
}

// ---------- .zip ----------

/** Devolve o motivo se não deu. Um caminho com ".." dentro do zip sairia da pasta: é recusado. */
private suspend fun importa(app: App, uri: Uri): String? = withContext(Dispatchers.IO) {
    val dito = app.contentResolver.query(uri, arrayOf(android.provider.OpenableColumns.DISPLAY_NAME), null, null, null)?.use { if (it.moveToFirst()) it.getString(0) else null } ?: app.getString(R.string.e_projeto)
    val nome = app.nomeLivre(dito.removeSuffix(".zip")); val pasta = app.pastaDe(nome).apply { mkdirs() }.canonicalFile
    try {
        var total = 0L; var quantos = 0
        ZipInputStream((app.contentResolver.openInputStream(uri) ?: throw dev.newcodex.nucleo.FalhaDita("empty", "nao_zip")).buffered()).use { z ->
            while (true) {
                val e = z.nextEntry ?: break
                val f = pasta.resolve(e.name).canonicalFile
                if (!f.toPath().startsWith(pasta.toPath())) throw dev.newcodex.nucleo.FalhaDita("bad path: ${e.name}", "caminho_ruim", e.name)
                if (e.isDirectory) { f.mkdirs(); continue }
                if (++quantos > 50_000) throw dev.newcodex.nucleo.FalhaDita("too many files", "arquivos_demais")
                f.parentFile?.mkdirs()
                f.outputStream().use { s -> val b = ByteArray(65536); while (true) { val n = z.read(b); if (n < 0) break; total += n; if (total > 1_000_000_000) throw dev.newcodex.nucleo.FalhaDita("over 1 GB", "grande_demais"); s.write(b, 0, n) } }
            }
        }
        if (quantos == 0) throw dev.newcodex.nucleo.FalhaDita("not a zip", "nao_zip")
        // Tudo dentro de uma pasta só, como o GitHub faz: ela é o projeto.
        pasta.listFiles()?.singleOrNull()?.takeIf { it.isDirectory }?.let { so -> val tmp = pasta.resolveSibling(".tmp-${System.nanoTime()}"); if (so.renameTo(tmp)) { pasta.delete(); tmp.renameTo(pasta) } }
        withContext(Dispatchers.Main) { app.abre(nome) }
        null
    } catch (e: Exception) { pasta.apagaTudo(); app.diz(e) }
}

suspend fun exporta(app: App, nome: String): Intent? = withContext(Dispatchers.IO) {
    val pasta = app.pastaDe(nome); val saida = app.cacheDir.resolve("enviar").apply { apagaTudo(); mkdirs() }.resolve("$nome.zip")
    // Os .env ficam: o arquivo vai para outra pessoa ou para a nuvem.
    ZipOutputStream(saida.outputStream().buffered()).use { z -> for (f in dev.newcodex.nucleo.Arvore.arquivos(pasta)) { if (dev.newcodex.nucleo.Segredos.ehEnv(f.substringAfterLast('/'))) continue; z.putNextEntry(ZipEntry(f)); pasta.resolve(f).inputStream().use { it.copyTo(z) }; z.closeEntry() } }
    Intent(Intent.ACTION_SEND).setType("application/zip").putExtra(Intent.EXTRA_STREAM, FileProvider.getUriForFile(app, "dev.newcodex.app.arquivos", saida)).addFlags(Intent.FLAG_GRANT_READ_URI_PERMISSION)
}
