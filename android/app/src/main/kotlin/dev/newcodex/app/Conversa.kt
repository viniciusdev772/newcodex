package dev.newcodex.app

import android.graphics.Bitmap
import android.util.Base64
import androidx.compose.foundation.background
import androidx.compose.foundation.border
import androidx.compose.foundation.clickable
import androidx.compose.foundation.gestures.scrollBy
import androidx.compose.foundation.interaction.collectIsDraggedAsState
import androidx.compose.foundation.layout.*
import androidx.compose.foundation.lazy.LazyColumn
import androidx.compose.foundation.lazy.LazyListState
import androidx.compose.foundation.lazy.items
import androidx.compose.foundation.lazy.rememberLazyListState
import androidx.compose.foundation.rememberScrollState
import androidx.compose.foundation.shape.CircleShape
import androidx.compose.foundation.shape.RoundedCornerShape
import androidx.compose.foundation.text.selection.SelectionContainer
import androidx.compose.foundation.verticalScroll
import androidx.compose.material3.IconButton
import androidx.compose.material3.Text
import androidx.compose.runtime.*
import androidx.compose.runtime.saveable.rememberSaveable
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.draw.clip
import androidx.compose.ui.graphics.asImageBitmap
import androidx.compose.ui.graphics.graphicsLayer
import androidx.compose.ui.platform.LocalContext
import androidx.compose.ui.res.pluralStringResource
import androidx.compose.ui.res.stringResource
import androidx.compose.ui.semantics.contentDescription
import androidx.compose.ui.semantics.semantics
import androidx.compose.ui.text.font.FontFamily
import androidx.compose.ui.text.font.FontWeight
import androidx.compose.ui.text.style.TextOverflow
import androidx.compose.ui.unit.dp
import androidx.compose.ui.unit.sp
import dev.newcodex.nucleo.*
import kotlinx.coroutines.CancellationException
import kotlinx.coroutines.Dispatchers
import kotlinx.coroutines.currentCoroutineContext
import kotlinx.coroutines.ensureActive
import kotlinx.coroutines.flow.collectLatest
import kotlinx.coroutines.launch
import kotlinx.coroutines.withContext
import kotlin.math.exp

// ---------- o topo ----------

/** Onde se está. Tocar no nome abre o painel do projeto, com as ferramentas dele e o que dá para fazer com a conversa. */
@Composable fun Topo(m: Motor, gaveta: () -> Unit, uso: () -> Unit, painel: () -> Unit) {
    val c = LocalContext.current; val app = c.app
    val dita = m.blocos.isNotEmpty(); val titulo = tituloDe(m)
    // Outra conversa pede atenção: o menu avisa, sem abrir a gaveta.
    val outras = app.esperando.any { it !== m }; val prontas = app.novas.any { it != m.chave }
    Row(Modifier.fillMaxWidth().height(64.dp).padding(horizontal = 8.dp), verticalAlignment = Alignment.CenterVertically) {
        Box { IconButton(gaveta) { Icone(Icones.menu, dito = stringResource(R.string.menu)) }; if (outras || prontas) Box(Modifier.align(Alignment.TopEnd).padding(9.dp).chega()) { Bolinha(if (outras) cores.ruim else cores.azul, stringResource(if (outras) R.string.g_espera else R.string.g_pronta)) } }
        // Em branco, a própria tela já diz onde se está.
        if (!dita) Spacer(Modifier.weight(1f)) else Column(Modifier.weight(1f).clip(RoundedCornerShape(12.dp)).clickable(onClickLabel = stringResource(R.string.v_painel), onClick = painel).padding(6.dp, 4.dp)) {
            Text(titulo ?: stringResource(R.string.nova_conversa), fontSize = 17.sp, lineHeight = 22.sp, fontWeight = FontWeight.SemiBold, maxLines = 1, overflow = TextOverflow.Ellipsis)
            val linha = listOfNotNull(app.nomeDe(m.projeto).takeIf { app.listaVez >= 0 && !app.estante.ehSolta(m.projeto) }, m.ramo).joinToString(" · ")
            if (linha.isNotEmpty()) Text(linha, fontSize = 13.sp, lineHeight = 18.sp, color = cores.fraco, maxLines = 1, overflow = TextOverflow.Ellipsis)
        }
        cotaDe(app)?.let { j -> val dito = "${nomeDaJanela(c, j.id)} ${por(j.usado)}"; IconButton(uso, Modifier.semantics { contentDescription = dito }) { Aro((j.usado / 100).toFloat(), if (j.usado >= 95) cores.ruim else if (j.usado >= 80) cores.numero else cores.azul, 22.dp, 3.dp) } }
        IconButton(painel) { Icone(Icones.painel, cores.fraco, dito = stringResource(R.string.v_painel)) }
    }
}
/** O limite que está mais perto do fim, da conta do modelo escolhido. */
fun cotaDe(app: App): Janela? = (if (app.modelo?.doClaude == true) app.cota else if (app.modelo?.agente?.id == "codex" || app.modelo?.doChatGpt == true) app.cotaChatGpt else app.modelo?.takeIf { it.doOpenCode }?.let { app.limites[DoOpenCode.conta(it)]?.cota })?.maior()
@Composable fun tituloDe(m: Motor): String? { val app = LocalContext.current.app; val dita = m.blocos.isNotEmpty()
    return produceState<String?>(null, m, dita, app.listaVez) { if (dita) value = withContext(Dispatchers.IO) { app.estante.titulo(m.projeto, m.conversa) } ?: (m.blocos.firstOrNull { it is DaPessoa } as? DaPessoa)?.texto?.lineSequence()?.firstOrNull() }.value }

/** Outra conversa espera uma resposta sua: dá para ir direto a ela, sem procurar na gaveta. */
@Composable fun Ilha(m: Motor) { val app = LocalContext.current.app; val outra = app.esperando.firstOrNull { it !== m }; var vista by remember { mutableStateOf(outra) }; if (outra != null) vista = outra
    Abre(outra != null) { vista?.let { x -> Row(Modifier.fillMaxWidth().padding(12.dp, 2.dp, 12.dp, 8.dp).aperta().clip(RoundedCornerShape(18.dp)).background(cores.texto).clickable { app.abreConversa(x.projeto, x.conversa) }.heightIn(min = 48.dp).padding(16.dp, 8.dp), verticalAlignment = Alignment.CenterVertically) {
        Gira(16.dp, cores.numero); Column(Modifier.weight(1f).padding(horizontal = 12.dp)) { Text(stringResource(R.string.v_outra), fontSize = 12.sp, lineHeight = 16.sp, color = cores.fundo.copy(alpha = 0.7f)); Text(tituloDe(x) ?: app.nomeDe(x.projeto), fontSize = 15.sp, lineHeight = 20.sp, fontWeight = FontWeight.Medium, color = cores.fundo, maxLines = 1, overflow = TextOverflow.Ellipsis) }
        Text(stringResource(R.string.v_ir), fontSize = 14.sp, fontWeight = FontWeight.SemiBold, color = cores.fundo) } } } }

// ---------- a conversa ----------

/** /timestamps: a hora, e a data quando o dia muda. Uma conversa de antes desta versão não guardou as dela. */
@Composable private fun Hora(m: Motor, b: Bloco) { val em = b.hora ?: return; val c = LocalContext.current
    val t = remember(b) { val antes = m.blocos.take(m.blocos.indexOf(b).coerceAtLeast(0)).lastOrNull { (it is DaPessoa || it is DoAgente) && it.hora != null }?.hora
        val outroDia = antes == null || java.text.DateFormat.getDateInstance().let { it.format(antes) != it.format(em) }
        android.text.format.DateUtils.formatDateTime(c, em, android.text.format.DateUtils.FORMAT_SHOW_TIME or if (outroDia) android.text.format.DateUtils.FORMAT_SHOW_DATE or android.text.format.DateUtils.FORMAT_SHOW_WEEKDAY else 0) }
    Text(t, Modifier.fillMaxWidth().padding(top = 6.dp), fontSize = 12.sp, color = cores.fraco, textAlign = if (b is DaPessoa) androidx.compose.ui.text.style.TextAlign.End else androidx.compose.ui.text.style.TextAlign.Start) }

/** Um pedaço da conversa: um bloco, ou as ações seguidas do agente. */
@Immutable private data class Parte(val blocos: List<Bloco>)
/** Nasceu agora, à vista da pessoa. O que veio do disco já estava lá. */
private fun nasceu(b: Bloco) = b.hora.let { it != null && System.currentTimeMillis() - it in 0..1200 }

/** Acompanha o texto que chega, andando até o fim em vez de saltar. Longe demais, vai direto. */
private suspend fun LazyListState.acompanha(salta: Boolean) {
    var antes = withFrameNanos { it }; val fim = layoutInfo.totalItemsCount - 1; if (fim < 0) return
    if (salta || (layoutInfo.visibleItemsInfo.lastOrNull()?.index ?: 0) < fim - 3) { scrollToItem(fim, 1_000_000); return }
    var voltas = 0; while (canScrollForward && voltas++ < 120) { val agora = withFrameNanos { it }; val dt = ((agora - antes) / 1e9).coerceIn(0.0, 0.05); antes = agora; val l = layoutInfo; val u = l.visibleItemsInfo.lastOrNull() ?: return
        val falta = if (u.index >= l.totalItemsCount - 1) (u.offset + u.size + l.afterContentPadding - l.viewportEndOffset).toFloat() else l.viewportSize.height * 0.6f
        if (falta > l.viewportSize.height * 2) { scrollToItem(l.totalItemsCount - 1, 1_000_000); return }
        scrollBy(maxOf(1f, falta * (1 - exp(-dt * 13)).toFloat())) }
}

@Composable fun Conversa(m: Motor, entra: () -> Unit) {
    val lista = rememberLazyListState(); val c = LocalContext.current; val escopo = rememberCoroutineScope()
    // Colada no fim enquanto a pessoa não arrasta; se ela sobe para ler, o texto novo não a puxa de volta. Ir a outra tela e voltar deixa onde estava.
    var colada by rememberSaveable(m.conversa) { mutableStateOf(true) }
    val arrastando by lista.interactionSource.collectIsDraggedAsState()
    LaunchedEffect(arrastando, lista.isScrollInProgress) { if (arrastando) colada = false; if (!lista.isScrollInProgress && lista.layoutInfo.totalItemsCount > 0 && !lista.canScrollForward) colada = true }
    LaunchedEffect(m.conversa) { var primeira = true
        snapshotFlow { Triple(m.blocos.size, (m.blocos.lastOrNull() as? DoAgente)?.texto?.length, m.trabalhando) to (m.mudancas.size to m.agora.isEmpty()) }.collectLatest { if (!primeira && m.blocos.lastOrNull().let { it is DaPessoa && nasceu(it) }) colada = true
            // Quem puxa a tela no meio cancela o acompanhar, e não quem o chama.
            if (colada) try { lista.acompanha(primeira) } catch (e: CancellationException) { currentCoroutineContext().ensureActive() }; if (m.blocos.isNotEmpty()) primeira = false } }
    val partes by remember(m) { derivedStateOf { Atividade.agrupa(m.blocos, { it is DaAcao }, { it is DoAgente && it.texto.isBlank() }).map(::Parte) } }
    Box(Modifier.fillMaxSize()) { LazyColumn(Modifier.fillMaxSize(), lista, contentPadding = PaddingValues(20.dp, 8.dp, 20.dp, 16.dp)) {
        items(partes, key = { it.blocos[0].id }, contentType = { it.blocos[0]::class }) { p -> val b = p.blocos[0]; val nova = remember(b.id) { nasceu(b) }
            Column(Modifier.fillMaxWidth().chega(nova)) { if (c.app.horas && (b is DaPessoa || b is DoAgente && b.texto.isNotBlank())) Hora(m, b); when (b) {
                is DaPessoa -> Box(Modifier.fillMaxWidth().padding(vertical = 10.dp), Alignment.CenterEnd) {
                    Column(Modifier.padding(start = 48.dp).background(cores.caixa, RoundedCornerShape(22.dp, 22.dp, 6.dp, 22.dp)).padding(16.dp, 12.dp)) {
                        if (b.imagens > 0) Text(pluralStringResource(R.plurals.imagens, b.imagens, b.imagens), fontSize = 14.sp, color = cores.fraco)
                        if (b.texto.isNotEmpty()) SelectionContainer { Text(b.texto, style = Corpo) }
                    }
                }
                is DoAgente -> if (b.texto.isNotBlank()) Markdown(b.texto.trim(), Modifier.fillMaxWidth().padding(vertical = 10.dp), chegando = !b.pronto && m.trabalhando)
                is DaAcao -> if (p.blocos.size == 1) LinhaDeAcao(b) else Acoes(remember(p) { p.blocos.filterIsInstance<DaAcao>() }, m.trabalhando && p === partes.last())
                is DeAviso -> Column(Modifier.padding(vertical = 10.dp)) { if (b.desenho) Caixa(b.texto) else Text(b.texto, style = Corpo.copy(fontSize = 15.sp, lineHeight = 22.sp), color = if (b.erro) cores.ruim else cores.fraco); if (b.entra && b === m.blocos.last()) Leve(stringResource(R.string.agente_entrar), entra); if (b.refaz && !m.trabalhando && b === m.blocos.last()) Leve(stringResource(R.string.tentar)) { m.continua() } }
            } } }
        if (m.plano.isNotEmpty() && m.trabalhando) item(key = "plano") { Plano(m.plano) }
        if (m.time.isNotEmpty() && (m.trabalhando || m.time.any { it.estado == Ajudante.Estado.TRABALHANDO })) item(key = "time") { Column(Modifier.padding(vertical = 10.dp), Arrangement.spacedBy(6.dp)) { for (a in m.time) Row(verticalAlignment = Alignment.CenterVertically) {
            Box(Modifier.width(32.dp)) { when (a.estado) { Ajudante.Estado.PRONTO -> Icone(Icones.ok, cores.bom, 20.dp); Ajudante.Estado.FALHOU, Ajudante.Estado.PARADO -> Icone(Icones.x, cores.ruim, 20.dp); Ajudante.Estado.TRABALHANDO -> Gira(18.dp); else -> Text("·", Modifier.padding(start = 6.dp), color = cores.azul) } }
            Text(a.nome, fontSize = 15.sp, fontWeight = FontWeight.Medium); Spacer(Modifier.width(8.dp)); Text(a.fazendo.replace('\n', ' '), Modifier.weight(1f), fontSize = 13.sp, color = cores.fraco, maxLines = 1, overflow = TextOverflow.Ellipsis)
        } } }
        for ((i, q) in m.filaDePedidos.withIndex()) item(key = "fila$i") { Row(Modifier.fillMaxWidth().heightIn(min = 44.dp), verticalAlignment = Alignment.CenterVertically) { Text(stringResource(R.string.na_fila, i + 1), fontSize = 13.sp, color = cores.azul); Text(q, Modifier.weight(1f).padding(horizontal = 10.dp), fontSize = 15.sp, maxLines = 2, overflow = TextOverflow.Ellipsis); if (!m.trabalhando && i == 0) Leve(stringResource(R.string.enviar)) { m.envia(m.filaDePedidos.removeAt(0)) }; IconButton({ m.filaDePedidos.removeAt(i) }) { Icone(Icones.x, cores.fraco, 20.dp, stringResource(R.string.cancelar)) } } }
        if (m.trabalhando) item(key = "agora") { Row(Modifier.fillMaxWidth().heightIn(min = 44.dp), verticalAlignment = Alignment.CenterVertically) { Gira(18.dp); Spacer(Modifier.width(14.dp)); Text(m.agora.ifEmpty { stringResource(R.string.pensando) }, fontSize = 14.sp, color = cores.fraco, maxLines = 1, overflow = TextOverflow.Ellipsis) } }
    }
        // Quem subiu para ler volta ao fim com um toque.
        val longe = !colada && lista.canScrollForward; val v = segue(if (longe) 1f else 0f, Molas.PADRAO)
        if (longe || v.valor > 0.01f) Box(Modifier.align(Alignment.BottomCenter).padding(bottom = 10.dp).graphicsLayer { val x = v.valor; alpha = x.coerceIn(0f, 1f); translationY = (1 - x) * 40.dp.toPx(); scaleX = entre(0.7f, 1f, x); scaleY = scaleX }.size(48.dp).clip(CircleShape).background(cores.fundo).border(1.dp, cores.linha, CircleShape).clickable(longe) { colada = true; escopo.launch { lista.acompanha(false) } }, Alignment.Center) { Icone(Icones.desce, if (m.trabalhando) cores.azul else cores.texto, 22.dp, stringResource(R.string.v_fim)) }
    }
}

/** O que falta do plano dele: uma barra que enche e cada passo no lugar. */
@Composable private fun Plano(l: List<Passo>) = Column(Modifier.fillMaxWidth().padding(vertical = 8.dp).clip(RoundedCornerShape(18.dp)).background(cores.caixa).padding(16.dp, 14.dp), Arrangement.spacedBy(8.dp)) { val feitos = l.count { it.status == "completed" }
    Row(verticalAlignment = Alignment.CenterVertically) { Text(stringResource(R.string.n_plano), Modifier.weight(1f), fontSize = 14.sp, fontWeight = FontWeight.SemiBold); Text("$feitos/${l.size}", fontSize = 13.sp, color = cores.fraco) }
    Medida(feitos.toFloat() / l.size, cores.bom, 5.dp)
    for (p in l) Row { Box(Modifier.width(30.dp).padding(top = 2.dp)) { when (p.status) { "completed" -> Icone(Icones.ok, cores.bom, 18.dp); "in_progress" -> Gira(16.dp); else -> Box(Modifier.padding(6.dp).size(6.dp).background(cores.fraco, CircleShape)) } }; Text(p.step, fontSize = 15.sp, lineHeight = 21.sp, color = if (p.status == "in_progress") cores.texto else cores.fraco) }
}

/** As ações seguidas num bloco só: o resumo, o que está fazendo agora e, tocando, cada uma. */
@Composable private fun Acoes(l: List<DaAcao>, viva: Boolean) { val c = LocalContext.current; var aberta by rememberSaveable { mutableStateOf(false) }
    val (tipos, outras) = remember(l) { Atividade.conta(l.map { verbo(c, it.nome) }, 4) }; val falhas = l.count { it.estado == Estado.FALHOU }; val anda = viva && l.any { it.estado == Estado.RODANDO }
    val (mais, menos) = remember(l) { l.mapNotNull { contagem(it.nome, it.args) }.let { x -> x.sumOf { it.first } to x.sumOf { it.second } } }
    Column(Modifier.fillMaxWidth().padding(vertical = 6.dp).clip(RoundedCornerShape(18.dp)).background(cores.caixa)) {
        Row(Modifier.fillMaxWidth().clickable { aberta = !aberta }.heightIn(min = 52.dp).padding(14.dp, 10.dp), verticalAlignment = Alignment.CenterVertically) {
            Box(Modifier.size(20.dp), Alignment.Center) { if (anda) Gira(18.dp) else Icone(if (falhas == l.size) Icones.x else Icones.ok, if (falhas == l.size) cores.ruim else cores.bom, 20.dp) }
            Column(Modifier.weight(1f).padding(horizontal = 12.dp)) {
                Text((tipos.map { (n, q) -> if (q > 1) "$n $q" else n } + listOfNotNull(if (outras > 0) "…" else null)).joinToString(" · "), fontSize = 15.sp, lineHeight = 20.sp, fontWeight = FontWeight.Medium, maxLines = 1, overflow = TextOverflow.Ellipsis)
                if (anda) Troca(l.last(), { l.indexOf(it) }, Modifier.fillMaxWidth()) { b -> Text(remember(b) { alvo(b.nome, b.args).ifEmpty { verbo(c, b.nome) } }, Modifier.fillMaxWidth(), fontSize = 13.sp, lineHeight = 18.sp, fontFamily = FontFamily.Monospace, color = cores.fraco, maxLines = 1, overflow = TextOverflow.Ellipsis) }
                else if (falhas > 0) Text(pluralStringResource(R.plurals.v_falharam, falhas, falhas), fontSize = 13.sp, lineHeight = 18.sp, color = cores.ruim)
            }
            if (mais > 0) Text("+$mais", fontSize = 13.sp, color = cores.bom); if (menos > 0) Text(" −$menos", fontSize = 13.sp, color = cores.ruim)
            val g = segue(if (aberta) 180f else 0f, Molas.PADRAO, folga = 0.1f); Box(Modifier.padding(start = 8.dp).graphicsLayer { rotationZ = g.valor }) { Icone(Icones.baixo, cores.fraco, 18.dp, stringResource(if (aberta) R.string.ver_menos else R.string.v_ver_acoes)) }
        }
        Abre(aberta) { Column(Modifier.padding(14.dp, 0.dp, 14.dp, 6.dp)) { for (b in l) key(b.id) { LinhaDeAcao(b) } } }
    }
    // Uma imagem que ele fez é resultado, e não detalhe.
    if (!aberta) for (b in l) if (b.nome == "generate_image" && b.imagem != null) FotoDaAcao(b)
}

@Composable private fun FotoDaAcao(b: DaAcao) { val foto by produceState<Bitmap?>(null, b.imagem) { value = b.imagem?.let { withContext(Dispatchers.Default) { runCatching { val x = Base64.decode(it, Base64.DEFAULT); android.graphics.BitmapFactory.decodeByteArray(x, 0, x.size) }.getOrNull() } } }
    foto?.let { androidx.compose.foundation.Image(remember(it) { it.asImageBitmap() }, null, Modifier.heightIn(max = 420.dp).padding(bottom = 10.dp).chega().clip(RoundedCornerShape(14.dp)).border(1.dp, cores.linha, RoundedCornerShape(14.dp))) } }

@Composable private fun LinhaDeAcao(b: DaAcao) {
    val c = LocalContext.current
    val alvo = remember(b) { alvo(b.nome, b.args) }; val medida = remember(b) { medida(b.nome, b.args) }
    Column(Modifier.fillMaxWidth()) {
        Row(Modifier.fillMaxWidth().clip(RoundedCornerShape(10.dp)).clickable { b.aberto = !b.aberto }.heightIn(min = 44.dp), verticalAlignment = Alignment.CenterVertically) {
            Box(Modifier.size(20.dp), Alignment.Center) { when (b.estado) { Estado.RODANDO -> Gira(17.dp); Estado.FEITO -> Icone(Icones.ok, cores.bom, 20.dp); Estado.FALHOU -> Icone(Icones.x, cores.ruim, 20.dp) } }
            Spacer(Modifier.width(12.dp))
            Text(verbo(c, b.nome), fontSize = 15.sp); Spacer(Modifier.width(6.dp))
            Text(alvo, Modifier.weight(1f), fontSize = 14.sp, fontFamily = FontFamily.Monospace, maxLines = 1, overflow = TextOverflow.Ellipsis)
            if (medida.isNotEmpty()) Text(medida, Modifier.padding(start = 8.dp), fontSize = 13.sp, color = cores.fraco)
        }
        Abre(b.aberto) { Column {
            val muda = Dados.ferramentas[b.nome]?.edita == true || b.nome == "shell" || b.nome !in Dados.ferramentas
            val cima = remember(b) { if (muda) frase(c, b.nome, b.args).take(8000) else "" }; val saida = b.saida.take(8000); val vao = if (cima.isEmpty() || saida.isEmpty()) "" else "\n\n"
            val t = colorido(cima + vao + saida, b) { val d = cima.length + vao.length; coresDaFrase(cima, b.nome, b.args) + coresDaSaida(saida, b.nome, b.args).map { Realce.Faixa(it.de + d, it.ate + d, it.tipo) } }
            FotoDaAcao(b)
            Box(Modifier.heightIn(max = 320.dp).padding(bottom = 10.dp).clip(RoundedCornerShape(12.dp)).verticalScroll(rememberScrollState())) { SelectionContainer { Caixa(t) } }
        } }
    }
}
