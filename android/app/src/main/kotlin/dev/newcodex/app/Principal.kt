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
        i.getStringExtra(Trabalho.TERMINAL)?.let { p -> i.removeExtra(Trabalho.TERMINAL); if (app.pastaDe(p).isDirectory) { app.abre(p); rota = Rota.TERMINAL; chamada++ } }
        i.getStringExtra(Trabalho.CONVERSA)?.let { k -> i.removeExtra(Trabalho.CONVERSA); val p = k.substringBefore('/'); if (app.pastaDe(p).isDirectory && p in app.projetos()) { app.abreConversa(p, k.substringAfter('/')); chamada++ } }
        // Os atalhos do ícone e o quadro da tela inicial.
        i.getStringExtra(IR)?.let { para -> i.removeExtra(IR); if (app.etapa >= 0) return@let; when (para) { "nova" -> app.abreConversa(app.projeto?.takeIf { !app.estante.ehSolta(it) } ?: NOVO); "terminal" -> rota = Rota.TERMINAL; "uso" -> rota = Rota.USO; "musica" -> rota = Rota.MUSICA }; chamada++ }
        Recebido.de(this, i)?.let { r -> i.action = null; if (r.nada) { Toast.makeText(this, R.string.d_recebi_nada, Toast.LENGTH_LONG).show(); return@let }; recebe(r) } }
    /** Entra no que está sendo escrito na conversa aberta; um .zip vira um projeto. */
    private fun recebe(r: Recebido) { val m = app.atual; if (r.texto != null) rascunho = r.texto; chamada++
        if (m != null && r.imagens.isNotEmpty()) app.escopo.launch { for (u in r.imagens) runCatching { withContext(Dispatchers.IO) { reduz(app, u) } }.onSuccess { m.imagens += it }.onFailure { Toast.makeText(app, app.diz(it), Toast.LENGTH_LONG).show() } }
        if (r.zip != null) app.escopo.launch { importa(app, r.zip)?.let { Toast.makeText(app, app.getString(R.string.importou_ruim, it), Toast.LENGTH_LONG).show() } } }
    override fun onStart() { super.onStart(); app.aVista = true; app.viu(); Trabalho.atualiza(app); app.atualizacoes.aoVoltar(); app.telefone.rele() }
    override fun onStop() { super.onStop(); app.aVista = false; app.guardaRascunhos(); Trabalho.atualiza(app) }

    companion object { /** Para que tela quem abriu o app quer ir, quando não é a conversa. */ var rota: Rota? = null; const val IR = "ir"; var rascunho by mutableStateOf<String?>(null); /** Muda quando uma notificação chama uma conversa. */ var chamada by mutableIntStateOf(0) }
}

/** As telas inteiras. Folhas e caixas não entram aqui: vivem por cima de uma delas (`Janelas.kt`). */
enum class Rota { CONVERSA, REVISAR, CONTAS, ARQUIVOS, REGRAS, REPOS, GITHUB, SABERES, LOJA, LINUX, TERMINAL, MCP, CONFIG, CONFIG_AGENTE, CONFIG_LIGA, CONFIG_APP, HOOKS, TRAVAS, FUNDO, USO, AGENTES, MUSICA, ERROS, ATUALIZA, CELULAR }

@Composable private fun Raiz() {
    val c = LocalContext.current; val app = c.app
    if (!app.pronto) { Box(Modifier.fillMaxSize().background(cores.fundo)); return }
    val pilha = remember { Pilha(Rota.CONVERSA) }; val gaveta = rememberGaveta(); var arquivo by remember { mutableStateOf<File?>(null) }
    LaunchedEffect(Principal.chamada) { if (Principal.chamada > 0) { pilha.raiz(); Principal.rota?.let { pilha.abre(it) }; Principal.rota = null; gaveta.fechaJa() } }
    LaunchedEffect(app.etapa >= 0) { if (app.etapa >= 0) { pilha.raiz(); gaveta.fechaJa() } } // pediram para rever a apresentação
    val volta: () -> Unit = { pilha.volta() }; val vai: (Rota) -> Unit = { pilha.abre(it) }
    Palco(pilha) { tela -> val nome = app.projeto
        when (tela) {
            Rota.CONVERSA -> Troca(if (app.etapa >= 0) 0 else if (!app.conectado) 1 else 2, { it }) { o -> when (o) { 0 -> Apresentacao { vai(Rota.LINUX) }; 1 -> TelaContas({ vai(Rota.LINUX) }, null); else -> Conversas(gaveta, vai) { arquivo = it; vai(Rota.ARQUIVOS) } } }
            Rota.CONFIG, Rota.CONFIG_AGENTE, Rota.CONFIG_LIGA, Rota.CONFIG_APP -> TelaConfig(tela, vai, volta)
            Rota.CONTAS -> TelaContas({ vai(Rota.LINUX) }, volta)
            Rota.REVISAR -> if (nome != null) TelaRevisar(app.motor(nome), volta)
            Rota.ARQUIVOS -> if (nome != null) TelaArquivos(app.pastaDe(nome), arquivo, volta)
            Rota.REPOS -> { val antes = remember { app.projeto }; LaunchedEffect(app.projeto) { if (app.projeto != antes) { pilha.raiz(); gaveta.fechaJa() } }; TelaRepos({ vai(Rota.CONTAS) }, volta) }
            Rota.GITHUB -> if (nome != null) TelaGitHub(app.motor(nome), { vai(Rota.REVISAR) }, volta)
            Rota.SABERES -> if (nome != null) TelaSaberes(app.motor(nome), { vai(Rota.LOJA) }, volta)
            Rota.LOJA -> TelaLoja(volta)
            Rota.LINUX -> TelaLinux({ vai(Rota.AGENTES) }, { comando -> if (nome != null) { if (comando != null) app.motor(nome).terminal.abre(comando = comando); vai(Rota.TERMINAL) } }, volta)
            Rota.TERMINAL -> if (nome != null) TelaTerminal(app.motor(nome), { vai(Rota.LINUX) }, { vai(Rota.AGENTES) }, volta)
            Rota.MCP -> if (nome != null) TelaMcp(app.motor(nome), volta)
            Rota.HOOKS -> if (nome != null) TelaHooks(app.motor(nome), volta)
            Rota.TRAVAS -> if (nome != null) TelaTravas(app.motor(nome), volta)
            Rota.FUNDO -> TelaFundo(volta)
            Rota.MUSICA -> TelaMusica(volta)
            Rota.ERROS -> TelaErros({ pilha.raiz(); gaveta.fechaJa() }, volta)
            Rota.ATUALIZA -> TelaAtualiza(volta)
            Rota.CELULAR -> TelaCelular(volta)
            Rota.USO -> TelaUso({ vai(Rota.AGENTES) }, volta)
            Rota.AGENTES -> TelaAgentes({ if (nome != null) { app.motor(nome).terminal.abre(comando = it); vai(Rota.TERMINAL) } }, { vai(Rota.LINUX) }, volta)
            Rota.REGRAS -> TelaTexto(app.suasRegras, stringResource(R.string.instrucoes), stringResource(R.string.instrucoes_dica), volta)
        }
    }
}

/** A conversa à frente e, atrás dela, a gaveta com as outras. */
@Composable private fun Conversas(gaveta: Gavetona, vai: (Rota) -> Unit, arquivo: (File?) -> Unit) { val c = LocalContext.current; val app = c.app; val nome = app.projeto; var antes by remember { mutableStateOf<Motor?>(null) }
    ConviteParaAtualizar()
    GavetaViva(gaveta, { Gaveta(gaveta.aberta, { gaveta.vai(false) }, vai) }) { if (nome != null) { val m = app.motor(nome); LaunchedEffect(m, m.trabalhando) { if (app.aVista) app.viu() }
        val trocou = remember(m) { antes != null && antes !== m }; SideEffect { antes = m }
        key(m) { Box(Modifier.fillMaxSize().chega(trocou, sobe = 28.dp)) { TelaConversa(m, { gaveta.vai(true) }, { if (it == Rota.REVISAR && m.mudancas.isEmpty()) Toast.makeText(c, R.string.sem_mudancas, Toast.LENGTH_SHORT).show() else vai(it) }, arquivo) } } } }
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
@Composable private fun Gaveta(aberta: Boolean, fecha: () -> Unit, vai: (Rota) -> Unit) {
    val c = LocalContext.current; val app = c.app
    val atual = app.projeto; val m = app.atual
    var busca by remember { mutableStateOf("") }; var pede by remember { mutableStateOf<NaGaveta?>(null) }
    val virados = remember { mutableStateMapOf<String, Boolean>() }; val inteiros = remember { mutableStateListOf<String>() }
    val traz = trazZip(fecha)
    LaunchedEffect(aberta) { if (!aberta) busca = "" }
    val grupos by produceState(emptyList<Estante.Grupo>(), aberta, atual, m, app.listaVez, app.trabalhando.size) { value = withContext(Dispatchers.IO) { app.estante.le(app.projetos().associateWith { app.pastaDe(it).lastModified() }) } }
    val b = busca
    val achados by produceState<List<Estante.Achado>?>(null, b, grupos) { if (b.isBlank()) { value = null; return@produceState }; delay(200); value = withContext(Dispatchers.IO) { app.estante.procura(grupos, b) { !isActive } } }
    fun abre(x: Estante.Conversa) { app.abreConversa(x.projeto, x.id); fecha() }
    BackHandler(aberta && b.isNotEmpty()) { busca = "" }
    Column(Modifier.fillMaxSize().statusBarsPadding().navigationBarsPadding().imePadding()) {
        Row(Modifier.fillMaxWidth().height(60.dp).padding(start = 20.dp, end = 12.dp), verticalAlignment = Alignment.CenterVertically) { Marca(24.dp); Text("NewCodex", Modifier.weight(1f).padding(start = 12.dp), fontSize = 20.sp, fontWeight = FontWeight.SemiBold) }
        Procura(busca, stringResource(R.string.g_buscar), Modifier.padding(horizontal = 12.dp), cores.fundo) { busca = it }
        LazyColumn(Modifier.weight(1f), contentPadding = PaddingValues(bottom = 16.dp)) {
            if (b.isNotBlank()) {
                val l = achados; if (l != null && l.isEmpty()) item { Text(stringResource(R.string.arq_nada), Modifier.padding(20.dp), style = Corpo, color = cores.fraco) }
                items(l.orEmpty(), key = { it.conversa.chave }) { x -> LinhaDaConversa(x.conversa, x.conversa.chave == m?.chave, x.trecho.ifEmpty { app.nomeDe(x.conversa.projeto) }, { abre(x.conversa) }) { pede = it } }
                return@LazyColumn
            }
            item(key = "/nova") { Row(Modifier.fillMaxWidth().padding(12.dp, 10.dp, 12.dp, 10.dp).aperta().clip(RoundedCornerShape(16.dp)).background(cores.azul).clickable { app.abreConversa(atual?.takeIf { !app.estante.ehSolta(it) } ?: NOVO); fecha() }.heightIn(min = 52.dp).padding(horizontal = 16.dp), verticalAlignment = Alignment.CenterVertically) { Icone(Icones.mais, cores.noAzul, 22.dp); Text(stringResource(R.string.nova_conversa), Modifier.padding(start = 12.dp), fontSize = 16.sp, fontWeight = FontWeight.Medium, color = cores.noAzul) } }
            // O que pede atenção em qualquer projeto, sem procurar: esperando você, trabalhando, ou pronto e ainda não visto.
            val vivas = grupos.flatMap { it.conversas }.filter { x -> x.chave != m?.chave && (x.chave in app.novas || app.motorDe(x.chave)?.let { it.trabalhando || it.esperaVoce } == true) }.sortedByDescending { app.motorDe(it.chave)?.esperaVoce == true }
            if (vivas.isNotEmpty()) { item(key = "/agora") { Text(stringResource(R.string.g_agora), Modifier.padding(20.dp, 8.dp, 20.dp, 4.dp), fontSize = 13.sp, color = cores.fraco) }; items(vivas, key = { "/v/${it.chave}" }) { x -> LinhaDaConversa(x, false, app.nomeDe(x.projeto).takeIf { !app.estante.ehSolta(x.projeto) }, { abre(x) }) { pede = it } } }
            item(key = "/projetos") { Row(Modifier.fillMaxWidth().padding(start = 20.dp, end = 4.dp, top = 6.dp), verticalAlignment = Alignment.CenterVertically) { Text(stringResource(R.string.n_projetos), Modifier.weight(1f), fontSize = 13.sp, color = cores.fraco)
                Cardapio(Icones.mais, stringResource(R.string.g_adicionar)) { some -> MenuDeProjeto(some, { pede = NaGaveta.Novo }, { vai(Rota.REPOS) }, traz) } } }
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
        }
        // O que é do app, sempre à vista e perto do polegar: escondido num menu, metade das pessoas não acha.
        Row(Modifier.fillMaxWidth().padding(12.dp, 6.dp, 12.dp, 10.dp).clip(RoundedCornerShape(20.dp)).background(cores.fundo).padding(4.dp)) {
            val cota = app.cota?.maior(); Destino(stringResource(R.string.v_uso), { vai(Rota.USO) }) { if (cota != null) Aro((cota.usado / 100).toFloat(), if (cota.usado >= 80) cores.numero else cores.azul, 20.dp, 3.dp) else Icone(Icones.alvo, cores.fraco, 22.dp) }
            Destino(stringResource(R.string.agentes), { vai(Rota.AGENTES) }) { Icone(Icones.computador, cores.fraco, 22.dp) }
            Destino(stringResource(R.string.mu_titulo), { vai(Rota.MUSICA) }) { Icone(Icones.nota, if (app.tocador.tocando) cores.azul else cores.fraco, 22.dp) }
            Destino(stringResource(R.string.v_ajustes), { vai(Rota.CONFIG) }) { Box { Icone(Icones.ajustes, cores.fraco, 22.dp); if (app.atualizacoes.nova != null) Box(Modifier.align(Alignment.TopEnd)) { Bolinha(cores.azul, stringResource(R.string.at_titulo)) } } }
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
@Composable private fun RowScope.Destino(nome: String, vai: () -> Unit, icone: @Composable () -> Unit) = Column(Modifier.weight(1f).aperta(0.92f).clip(RoundedCornerShape(16.dp)).clickable(role = androidx.compose.ui.semantics.Role.Button, onClick = vai).heightIn(min = 56.dp).padding(2.dp, 8.dp), Arrangement.spacedBy(4.dp, Alignment.CenterVertically), Alignment.CenterHorizontally) { Box(Modifier.size(24.dp), Alignment.Center) { icone() }; Text(nome, fontSize = 12.sp, lineHeight = 15.sp, color = cores.texto, maxLines = 1, overflow = TextOverflow.Ellipsis) }
private const val POUCAS = 5

@OptIn(androidx.compose.foundation.ExperimentalFoundationApi::class) @Composable private fun LinhaDaConversa(x: Estante.Conversa, esta: Boolean, embaixo: String?, abre: () -> Unit, pede: (NaGaveta) -> Unit) {
    val app = LocalContext.current.app; val m = app.motorDe(x.chave); var menu by remember { mutableStateOf(false) }
    Box { Row(Modifier.fillMaxWidth().padding(horizontal = 8.dp).clip(RoundedCornerShape(10.dp)).background(if (esta) cores.fundo else cores.caixa).combinedClickable(onLongClick = { menu = true }, onClick = abre).heightIn(min = 46.dp).padding(start = 10.dp, end = 12.dp, top = 4.dp, bottom = 4.dp), verticalAlignment = Alignment.CenterVertically) {
        Box(Modifier.width(22.dp), Alignment.CenterStart) { when {
            m?.esperaVoce == true -> Bolinha(cores.ruim, stringResource(R.string.g_espera)); m?.trabalhando == true -> Gira(15.dp)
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

@Composable fun Chave(t: Int, d: Int, sim: Boolean, muda: (Boolean) -> Unit) = Row(Modifier.fillMaxWidth().clickable { muda(!sim) }.heightIn(min = 64.dp).padding(start = 16.dp, end = 14.dp, top = 10.dp, bottom = 10.dp), verticalAlignment = Alignment.CenterVertically) { Column(Modifier.weight(1f).padding(end = 12.dp)) { Text(stringResource(t), fontSize = 16.sp, lineHeight = 22.sp); Text(stringResource(d), fontSize = 14.sp, lineHeight = 19.sp, color = cores.fraco) }; Switch(sim, muda) }

@Composable fun Certeza(texto: String, sim: String, nao: () -> Unit, faz: () -> Unit) = Caixinha(nao, { TextButton(faz) { Text(sim, color = cores.ruim) } }, dismissButton = { TextButton(nao) { Text(stringResource(R.string.cancelar)) } }, text = { Text(texto, style = Corpo, color = cores.texto) })

// ---------- botões ----------

@Composable fun Cheio(texto: String, vale: Boolean = true, modifier: Modifier = Modifier, cor: androidx.compose.ui.graphics.Color = cores.azul, sobre: androidx.compose.ui.graphics.Color = cores.noAzul, aoTocar: () -> Unit) =
    Button(aoTocar, modifier.aperta().heightIn(min = 52.dp), vale, colors = ButtonDefaults.buttonColors(containerColor = cor, contentColor = sobre)) { Text(texto, fontSize = 16.sp) }
@Composable fun Borda(texto: String, vale: Boolean = true, modifier: Modifier = Modifier, aoTocar: () -> Unit) = OutlinedButton(aoTocar, modifier.aperta().heightIn(min = 52.dp), vale, colors = ButtonDefaults.outlinedButtonColors(contentColor = cores.texto)) { Text(texto, fontSize = 16.sp) }
@Composable fun Leve(texto: String, aoTocar: () -> Unit) = TextButton(aoTocar, Modifier.heightIn(min = 48.dp)) { Text(texto, fontSize = 15.sp) }

// ---------- contas ----------

@Composable fun TelaContas(linux: () -> Unit, volta: (() -> Unit)?) { val app = LocalContext.current.app
    if (volta == null) { Column(Modifier.fillMaxSize().safeDrawingPadding().verticalScroll(androidx.compose.foundation.rememberScrollState()).padding(20.dp, 32.dp), Arrangement.Center) {
        Marca(56.dp); Spacer(Modifier.height(24.dp)); Text(stringResource(R.string.boas_titulo), fontSize = 32.sp, lineHeight = 38.sp, fontWeight = FontWeight.SemiBold)
        Spacer(Modifier.height(12.dp)); Text(stringResource(R.string.boas_texto), style = Corpo, color = cores.fraco); Spacer(Modifier.height(28.dp))
        Contas(false, linux)
    }; return }
    @Suppress("UNUSED_EXPRESSION") app.contas
    val n = app.contasChatGpt.count { app.chatGptDe(it).email != null } + listOf(app.anthropic.chave, app.openRouter.chave, app.gitHub).count { it != null }
    Pagina(stringResource(R.string.contas), volta) {
        item { Resumo(Icones.pessoa, if (n == 0) stringResource(R.string.d_sem_contas) else androidx.compose.ui.res.pluralStringResource(R.plurals.d_contas, n, n), stringResource(R.string.d_contas_d), if (n == 0) cores.numero else cores.azul) }
        item { Column(Modifier.fillMaxWidth()) { Contas(true, linux) } }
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
    val email = app.chatGpt.email; val livre = esperando == null; val teclas = androidx.compose.foundation.text.KeyboardOptions(autoCorrectEnabled = false, keyboardType = androidx.compose.ui.text.input.KeyboardType.Password)
    Column(Modifier.fillMaxWidth(), Arrangement.spacedBy(10.dp)) {
        // Em cima, a espera e o erro: quem volta do navegador olha para cá primeiro.
        if (!livre) Cartao { Row(Modifier.padding(16.dp, 8.dp, 8.dp, 8.dp), verticalAlignment = Alignment.CenterVertically) { Gira(20.dp); Text(stringResource(R.string.esperando), Modifier.weight(1f).padding(horizontal = 14.dp), fontSize = 15.sp, lineHeight = 21.sp); Leve(stringResource(R.string.cancelar)) { esperando?.cancel() } } }
        if (erro.isNotEmpty()) Alerta(erro)
        if (todas) Parte(stringResource(R.string.d_modelos))
        if (email == null) Cartao { Column(Modifier.padding(16.dp), Arrangement.spacedBy(14.dp)) { Row(verticalAlignment = Alignment.CenterVertically) { Placa("ChatGPT"); Column(Modifier.weight(1f).padding(start = 14.dp)) { Text("ChatGPT", fontSize = 16.sp, fontWeight = FontWeight.Medium); Text(stringResource(R.string.com_chatgpt_d), fontSize = 14.sp, lineHeight = 19.sp, color = cores.fraco) } }
            Cheio(stringResource(R.string.com_chatgpt), livre, Modifier.fillMaxWidth()) { entra { abre -> app.chatGpt.entra(pagina, abre); if (app.modelo == null) runCatching { dev.newcodex.nucleo.ChatGpt { app.chatGpt.token(it) }.modelos().firstOrNull() }.getOrNull()?.let { m -> withContext(Dispatchers.Main) { app.escolhe(m) } } } } } }
        else Cartao { var primeira = true
            for (id in app.contasChatGpt) { val quem = app.chatGptDe(id).email ?: continue; if (!primeira) Risca(); primeira = false; val emUso = id == app.contaPadrao
                Linha({ Placa("ChatGPT") }, "ChatGPT", quem) { if (app.contasChatGpt.size > 1 && emUso) Selo(stringResource(R.string.d_em_uso), cores.bom); Cardapio(Icones.pontos, stringResource(R.string.arq_acoes)) { some -> if (!emUso) Item(R.string.k_conta_usar) { some(); app.usaConta(id) }; Item(R.string.sair, ruim = true) { some(); app.escopo.launch { app.saiDaConta(id) } } } } }
            // No navegador, a pessoa escolhe com que conta entra; a de antes continua aqui.
            Risca(); LinhaDoCartao(Icones.mais, stringResource(R.string.k_conta_outra), seta = null) { if (livre) entra { abre -> val nova = app.novaConta(); nova.entra(pagina, abre); withContext(Dispatchers.Main) { app.entrou(nova) } } }
        }
        var deles by remember { mutableStateOf<String?>(null) }; val ka = deles
        Conta("Claude Code", R.string.com_agente_d, null, livre, linux)
        Conta("Anthropic", R.string.k_anthropic_d, if (app.anthropic.chave != null) stringResource(R.string.conectado) else null, livre, { deles = ""; abreNoNavegador(c, dev.newcodex.nucleo.Anthropic.CHAVES) }, { app.anthropic.sai(); app.contas++ }, ka != null) {
            Campo(ka.orEmpty(), { deles = it }, "sk-ant-api…", segredo = true, teclas = teclas)
            Cheio(stringResource(R.string.concluir), !ka.isNullOrBlank(), Modifier.fillMaxWidth()) { erro = ""; app.escopo.launch { try { withContext(Dispatchers.IO) { app.conectaAnthropic(ka.orEmpty()) }; deles = null } catch (e: CancellationException) { throw e } catch (_: IllegalArgumentException) { erro = app.getString(R.string.chave_ruim) } catch (e: Exception) { erro = if (e is dev.newcodex.nucleo.ErroApi && e.tipo == dev.newcodex.nucleo.ErroApi.Tipo.DESCONECTADO) app.getString(R.string.chave_ruim) else app.diz(e) } } }
        }
        val k = chave
        Conta("OpenRouter", R.string.com_openrouter_d, if (app.openRouter.chave != null) stringResource(R.string.conectado) else null, livre, { entra { abre -> app.openRouter.entra(pagina, abre) } }, { app.openRouter.sai(); app.contas++ }, k != null, { if (k == null) Cardapio(Icones.pontos, stringResource(R.string.arq_acoes)) { some -> Item(R.string.colar_chave) { some(); chave = "" } } }) {
            Campo(k.orEmpty(), { chave = it }, "sk-or-…", segredo = true, teclas = teclas)
            Cheio(stringResource(R.string.concluir), !k.isNullOrBlank(), Modifier.fillMaxWidth()) { try { app.openRouter.usa(k.orEmpty()); chave = null; erro = ""; app.contas++ } catch (_: IllegalArgumentException) { erro = app.getString(R.string.chave_ruim) } }
        }
        if (todas) { val gh = app.gitHub; var token by remember { mutableStateOf<String?>(null) }; val t = token
            Parte(stringResource(R.string.d_codigo))
            Conta("GitHub", R.string.d_github_d, gh?.let { it.login + if (it.vence.isEmpty()) "" else " · " + stringResource(R.string.vence, it.vence) }, livre, { token = ""; abreNoNavegador(c, dev.newcodex.nucleo.GitHubApi.CRIA_TOKEN) }, { app.gitHub = null; app.contas++ }, t != null) {
                Text(stringResource(R.string.com_github_d), fontSize = 14.sp, lineHeight = 20.sp, color = cores.fraco); Campo(t.orEmpty(), { token = it }, "github_pat_…", segredo = true, teclas = teclas)
                Cheio(stringResource(R.string.concluir), !t.isNullOrBlank(), Modifier.fillMaxWidth()) { erro = ""; app.escopo.launch { try { val g = app.gitHubApi.entra(t.orEmpty()); app.gitHub = g; token = null; app.contas++ } catch (e: Exception) { erro = if (e is IllegalArgumentException || e is dev.newcodex.nucleo.ErroApi) app.getString(R.string.chave_ruim_gh) else app.conhecido(e) ?: app.getString(R.string.erro_rede, e.message) } } }
                Leve(stringResource(R.string.token_classico)) { abreNoNavegador(c, dev.newcodex.nucleo.GitHubApi.CRIA_CLASSICO) }
            } }
    }
}
/** Uma conta: `quem` é com que nome está ligada, ou null. O que falta para ligar abre dentro do próprio cartão. */
@Composable private fun Conta(nome: String, d: Int, quem: String?, livre: Boolean, liga: () -> Unit, sai: () -> Unit = {}, aberta: Boolean = false, mais: @Composable () -> Unit = {}, dentro: @Composable ColumnScope.() -> Unit = {}) = Cartao {
    Linha({ Placa(nome) }, nome, quem ?: stringResource(d), linhas = 6, aoTocar = if (quem == null && livre && !aberta) liga else null) { if (quem != null) { Icone(Icones.ok, cores.bom, 20.dp); Leve(stringResource(R.string.sair), sai) } else { mais(); if (!aberta) Selo(stringResource(R.string.d_conectar), if (livre) cores.azul else cores.fraco) } }
    Abre(aberta && quem == null) { Column(Modifier.padding(16.dp, 2.dp, 16.dp, 16.dp), Arrangement.spacedBy(10.dp), content = dentro) }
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
