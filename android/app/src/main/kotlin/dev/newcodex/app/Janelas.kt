package dev.newcodex.app

import androidx.activity.BackEventCompat
import androidx.activity.compose.PredictiveBackHandler
import androidx.compose.foundation.background
import androidx.compose.foundation.gestures.Orientation
import androidx.compose.foundation.gestures.detectTapGestures
import androidx.compose.foundation.gestures.draggable
import androidx.compose.foundation.gestures.rememberDraggableState
import androidx.compose.foundation.layout.*
import androidx.compose.foundation.shape.CircleShape
import androidx.compose.foundation.shape.RoundedCornerShape
import androidx.compose.material3.LocalContentColor
import androidx.compose.runtime.*
import androidx.compose.runtime.saveable.rememberSaveableStateHolder
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.draw.drawBehind
import androidx.compose.ui.draw.drawWithContent
import androidx.compose.ui.geometry.Offset
import androidx.compose.ui.geometry.Size
import androidx.compose.ui.graphics.Color
import androidx.compose.ui.graphics.TransformOrigin
import androidx.compose.ui.graphics.graphicsLayer
import androidx.compose.ui.hapticfeedback.HapticFeedbackType
import androidx.compose.ui.input.nestedscroll.NestedScrollConnection
import androidx.compose.ui.input.nestedscroll.NestedScrollSource
import androidx.compose.ui.input.nestedscroll.nestedScroll
import androidx.compose.ui.input.pointer.pointerInput
import androidx.compose.ui.layout.layout
import androidx.compose.ui.platform.LocalConfiguration
import androidx.compose.ui.platform.LocalFocusManager
import androidx.compose.ui.platform.LocalHapticFeedback
import androidx.compose.ui.res.stringResource
import androidx.compose.ui.semantics.*
import androidx.compose.ui.text.font.FontWeight
import androidx.compose.ui.unit.Velocity
import androidx.compose.ui.unit.dp
import androidx.compose.ui.unit.sp
import dev.newcodex.nucleo.Curva
import dev.newcodex.nucleo.Gesto
import kotlinx.coroutines.CancellationException
import kotlin.math.abs

/**
 * As janelas do app: folhas que sobem de baixo e caixas no meio da tela. Ficam na mesma janela do Android que as telas, e por isso tudo responde junto: o que
 * está atrás recua enquanto a folha sobe, e volta com o dedo. Quem chama só diz `FolhaViva(fecha) { … }` enquanto ela deve existir; ao sumir dali, ela sai
 * andando, com a velocidade do dedo se foi ele que a jogou.
 */
@Stable class Janelas { internal val abertas = mutableStateListOf<Moldura>()
    val alguma: Boolean get() = abertas.any { !it.saindo }
    /** Quanto a tela de trás está recuada, de 0 a 1. Lido no desenho. */
    val recuo: Float get() { var r = 0f; for (j in abertas) if (j.folha) r = maxOf(r, j.quanto()); return r }
}
@Stable internal class Moldura(val folha: Boolean, val presa: Boolean, val lugar: Vivo, locais: CompositionLocalContext) { var locais by mutableStateOf(locais)
    var conteudo by mutableStateOf<@Composable ColumnScope.() -> Unit>({}); var fecha: () -> Unit = {}; var saindo by mutableStateOf(false); var impulso = 0f
    /** Só a medida escreve aqui; quem desenha é avisado por `lugar`, que muda junto. */ var altura = 0f; var maximo = 0; var medida by mutableStateOf(false)
    /** 1: toda à vista. */
    fun quanto(): Float = if (!folha) lugar.valor.coerceIn(0f, 1f) else if (!medida || altura <= 0f) 0f else (1 - lugar.valor / altura).coerceIn(0f, 1f)
}
val LocalJanelas = staticCompositionLocalOf { Janelas() }

@Composable private fun Registra(folha: Boolean, presa: Boolean, fecha: () -> Unit, conteudo: @Composable ColumnScope.() -> Unit) {
    val todas = LocalJanelas.current; val relogio = LocalRelogio.current; val locais = currentCompositionLocalContext
    val j = remember { Moldura(folha, presa, Vivo(0f, relogio, if (folha) Molas.JANELA else Molas.RAPIDA, if (folha) 0.5f else 0.001f), locais) }
    SideEffect { j.fecha = fecha; j.conteudo = conteudo; j.locais = locais }
    DisposableEffect(j) { todas.abertas += j; onDispose { j.saindo = true } }
}
/** Uma folha que sobe de baixo. `presa`: só sai com uma resposta; puxá-la resiste e devolve. */
@Composable fun FolhaViva(fecha: () -> Unit, presa: Boolean = false, conteudo: @Composable ColumnScope.() -> Unit) = Registra(true, presa, fecha, conteudo)

/** Uma caixa no meio da tela, para uma pergunta curta. */
@Composable fun Caixinha(fecha: () -> Unit, confirma: @Composable () -> Unit, dismissButton: (@Composable () -> Unit)? = null, title: (@Composable () -> Unit)? = null, text: (@Composable () -> Unit)? = null) = Registra(false, false, fecha) {
    Column(Modifier.padding(24.dp, 24.dp, 24.dp, 12.dp)) {
        if (title != null) { androidx.compose.material3.ProvideTextStyle(Corpo.copy(fontSize = 20.sp, lineHeight = 26.sp, fontWeight = FontWeight.SemiBold)) { title() }; Spacer(Modifier.height(14.dp)) }
        if (text != null) Box(Modifier.weight(1f, false)) { androidx.compose.material3.ProvideTextStyle(Corpo) { text() } }
        Row(Modifier.fillMaxWidth().padding(top = 16.dp), Arrangement.spacedBy(8.dp, Alignment.End), Alignment.CenterVertically) { dismissButton?.invoke(); confirma() }
    }
}

/** Tudo o que há numa janela do Android: as telas e, por cima, as folhas. */
@Composable fun ComJanelas(conteudo: @Composable () -> Unit) { val todas = remember { Janelas() }; val relogio = remember { Relogio() }; LaunchedEffect(relogio) { relogio.roda() }
    CompositionLocalProvider(LocalJanelas provides todas, LocalRelogio provides relogio) { Box(Modifier.fillMaxSize().background(cores.linha)) {
        // O leitor de tela não passeia pelo que está atrás de uma janela aberta.
        Box(Modifier.fillMaxSize().then(if (todas.alguma) Modifier.clearAndSetSemantics {} else Modifier).graphicsLayer { val r = todas.recuo; if (r > 0) { val e = entre(1f, 0.94f, r); scaleX = e; scaleY = e; transformOrigin = TransformOrigin(0.5f, 0.35f); shape = RoundedCornerShape(28.dp.toPx() * minOf(1f, r * 2)); clip = true } }) { conteudo() }
        for (j in todas.abertas) key(j) { CompositionLocalProvider(j.locais) { if (j.folha) Folhona(j, todas) else Cartaozinho(j, todas) } }
    } }
}

@Composable private fun BoxScope.Folhona(j: Moldura, todas: Janelas) {
    val y = j.lugar; val toque = LocalHapticFeedback.current; val foco = LocalFocusManager.current; val voltando = rememberVivo(0f); var passou by remember { mutableStateOf(false) }; var bruto by remember { mutableFloatStateOf(0f) }
    LaunchedEffect(Unit) { foco.clearFocus() }
    fun poe(d: Float) { if (bruto == 0f) bruto = y.valor; bruto += d; y.poe(if (bruto < 0 || j.presa) Gesto.resiste(bruto.toDouble(), if (bruto < 0) j.altura * 0.25 else j.altura * 0.35).toFloat() else bruto)
        val vai = !j.presa && bruto > j.altura / 2; if (vai != passou) { passou = vai; toque.performHapticFeedback(if (vai) HapticFeedbackType.GestureThresholdActivate else HapticFeedbackType.SegmentFrequentTick) } }
    fun solta(v: Float) { val sai = !j.presa && y.valor + Gesto.projeta(v.toDouble()) > j.altura / 2 && v > -200; passou = false; bruto = 0f; if (sai) { j.impulso = v; j.fecha() }; if (!j.saindo) y.vai(0f, v, Molas.JANELA) }
    LaunchedEffect(j.saindo) { if (j.saindo) y.vai(j.altura + 80, j.impulso.takeIf { it > 0 }, Molas.JANELA) { todas.abertas -= j } }
    PredictiveBackHandler(!j.saindo) { gesto -> try { gesto.collect { voltando.poe(Curva.VOLTAR.em(it.progress.toDouble()).toFloat()) }; if (j.presa) { voltando.vai(0f); y.vai(0f, -1400f, Molas.ALEGRE) } else { j.fecha(); voltando.vai(0f) } } catch (e: CancellationException) { voltando.vai(0f); throw e } }
    val rola = remember(j) { object : NestedScrollConnection {
        override fun onPreScroll(available: Offset, source: NestedScrollSource): Offset = if (available.y < 0 && y.valor > 0 && source == NestedScrollSource.UserInput) { val d = maxOf(available.y, -y.valor); bruto = y.valor; poe(d); Offset(0f, d) } else Offset.Zero
        override fun onPostScroll(consumed: Offset, available: Offset, source: NestedScrollSource): Offset = if (available.y > 0 && source == NestedScrollSource.UserInput) { poe(available.y); Offset(0f, available.y) } else Offset.Zero
        override suspend fun onPreFling(available: Velocity): Velocity = if (y.valor > 0 && bruto > 0) { solta(available.y); available } else Velocity.Zero
    } }
    Box(Modifier.matchParentSize().graphicsLayer { alpha = j.quanto() }.background(Color.Black.copy(alpha = 0.42f)).then(if (j.saindo) Modifier else Modifier.pointerInput(j) { detectTapGestures { if (!j.presa) j.fecha() else y.vai(0f, -1400f, Molas.ALEGRE) } }))
    val fundo = cores.fundo; val linha = cores.linha; val fechar = stringResource(R.string.fechar); val tela = LocalConfiguration.current.screenHeightDp.dp
    Box(Modifier.matchParentSize().imePadding().statusBarsPadding().padding(top = 12.dp), Alignment.BottomCenter) {
        CompositionLocalProvider(LocalContentColor provides cores.texto) { Column(Modifier.widthIn(max = 640.dp).fillMaxWidth().heightIn(max = tela * 0.94f)
            .layout { m, c -> val x = m.measure(c); val h = x.height.toFloat()
                // Cresceu ou encolheu com ela aberta (a lista chegou): o topo anda até lá, em vez de saltar. Se foi o teclado, ele já vem andando.
                if (!j.medida) { j.altura = h; if (h > 0) { j.medida = true; y.poe(h); y.vai(0f, mola = Molas.JANELA) } } else if (h != j.altura) { val d = h - j.altura; j.altura = h; if (!j.saindo && j.maximo == c.maxHeight) { val v = y.velocidade; y.poe(y.valor + d); y.vai(0f, v, Molas.PADRAO) } }
                j.maximo = c.maxHeight; layout(x.width, x.height) { x.place(0, 0) } }
            .graphicsLayer { translationY = if (j.medida) y.valor else 10_000f; val g = voltando.valor; val e = entre(1f, 0.9f, g); scaleX = e; scaleY = e; transformOrigin = TransformOrigin(0.5f, 1f) }
            .drawBehind { val r = 28.dp.toPx(); drawRoundRect(fundo, size = Size(size.width, size.height + 900.dp.toPx()), cornerRadius = androidx.compose.ui.geometry.CornerRadius(r)) }
            .semantics { paneTitle = " "; isTraversalGroup = true; if (!j.presa) dismiss(fechar) { j.fecha(); true } }.pointerInput(Unit) { detectTapGestures { } }
            .draggable(rememberDraggableState { poe(it) }, Orientation.Vertical, onDragStarted = { bruto = y.valor }, onDragStopped = { solta(it) }).nestedScroll(rola).navigationBarsPadding()) {
            Box(Modifier.fillMaxWidth().height(28.dp), Alignment.Center) { Box(Modifier.size(36.dp, 4.dp).graphicsLayer { scaleX = if (passou) 1.4f else 1f }.background(linha, CircleShape)) }
            j.conteudo(this)
        } }
    }
}

@Composable private fun BoxScope.Cartaozinho(j: Moldura, todas: Janelas) { val p = j.lugar; val g = rememberVivo(0f)
    LaunchedEffect(j.saindo) { if (j.saindo) p.vai(0f, mola = Molas.EFEITO) { todas.abertas -= j } else p.vai(1f, mola = Molas.RAPIDA) }
    PredictiveBackHandler(!j.saindo) { gesto -> try { gesto.collect { g.poe(Curva.VOLTAR.em(it.progress.toDouble()).toFloat()) }; j.fecha() } catch (e: CancellationException) { g.vai(0f); throw e } }
    Box(Modifier.matchParentSize().graphicsLayer { alpha = p.valor.coerceIn(0f, 1f) }.background(Color.Black.copy(alpha = 0.42f)).then(if (j.saindo) Modifier else Modifier.pointerInput(j) { detectTapGestures { j.fecha() } }))
    Box(Modifier.matchParentSize().safeDrawingPadding().padding(24.dp, 24.dp), Alignment.Center) { CompositionLocalProvider(LocalContentColor provides cores.texto) { Column(Modifier.widthIn(max = 460.dp).fillMaxWidth().heightIn(max = LocalConfiguration.current.screenHeightDp.dp * 0.7f)
        .graphicsLayer { val x = p.valor; alpha = (x * 1.4f).coerceIn(0f, 1f); val e = entre(0.86f, 1f, x) * entre(1f, 0.92f, g.valor); scaleX = e; scaleY = e; translationY = (1 - x) * 24.dp.toPx() }.background(cores.fundo, RoundedCornerShape(28.dp)).semantics { paneTitle = " "; isTraversalGroup = true }.pointerInput(Unit) { detectTapGestures { } }) { j.conteudo(this) } } }
}

// ---------- o palco: uma tela por cima da outra ----------

/** As telas abertas, na ordem em que se entrou nelas. Voltar é sempre para a de baixo. */
@Stable class Pilha<T>(primeira: T) { internal class Passo<T>(val id: Int, val tela: T, val lugar: Vivo?, val puxado: Vivo?) { var saindo by mutableStateOf(false); var parado by mutableStateOf(lugar == null); }
    private var vez = 0; internal val passos = mutableStateListOf(Passo(vez++, primeira, null, null)); internal var relogio: Relogio? = null
    val topo: T get() = passos.last { !it.saindo }.tela
    val funda: Boolean get() = passos.count { !it.saindo } > 1
    /** Entra numa tela. Se ela já está aberta embaixo, volta até ela: dois caminhos que se cruzam não empilham para sempre. */
    fun abre(t: T) { val vivos = passos.filter { !it.saindo }; if (vivos.last().tela == t) return
        if (vivos.any { it.tela == t }) { ate(t); return }
        val r = relogio ?: return; passos += Passo(vez++, t, Vivo(1f, r, Molas.JANELA), Vivo(0f, r, Molas.JANELA)).also { p -> p.lugar!!.vai(0f) { p.parado = true } } }
    fun volta(velocidade: Float? = null) { val p = passos.last { !it.saindo }; if (p.lugar == null) return; p.saindo = true; p.parado = false; p.lugar.vai(1f, velocidade) { passos -= p } }
    /** Volta de uma vez, mostrando só a de cima sair. */
    fun ate(t: T) { val vivos = passos.filter { !it.saindo }; val i = vivos.indexOfLast { it.tela == t }; if (i < 0 || i == vivos.lastIndex) return; for (x in vivos.subList(i + 1, vivos.lastIndex)) passos -= x; volta() }
    fun raiz() = ate(passos.first().tela)
}

/** Desenha a pilha. A de cima entra pela direita e a de baixo recua; o gesto de voltar encolhe a de cima e deixa ver a outra, como o Android pede (90%, 8 dp da borda). */
@Composable fun <T> Palco(pilha: Pilha<T>, modifier: Modifier = Modifier, tela: @Composable (T) -> Unit) {
    pilha.relogio = LocalRelogio.current; val guarda = rememberSaveableStateHolder(); var borda by remember { mutableFloatStateOf(1f) }
    PredictiveBackHandler(pilha.funda) { gesto -> val p = pilha.passos.last { !it.saindo }; p.parado = false
        try { gesto.collect { borda = if (it.swipeEdge == BackEventCompat.EDGE_RIGHT) -1f else 1f; p.puxado?.poe(Curva.VOLTAR.em(it.progress.toDouble()).toFloat()) }; pilha.volta() }
        catch (e: CancellationException) { p.puxado?.vai(0f) { p.parado = true }; throw e } }
    val fundo = cores.fundo
    Box(modifier.fillMaxSize()) { val l = pilha.passos; var de = l.indexOfLast { it.parado && !it.saindo }; if (de < 0) de = 0
        for ((i, p) in l.withIndex()) if (i >= de) key(p.id) { val cima = l.getOrNull(i + 1)
            Box(Modifier.fillMaxSize().graphicsLayer {
                val x = p.lugar?.valor?.coerceIn(0f, 1f) ?: 0f; val g = p.puxado?.valor ?: 0f; val coberta = if (cima?.lugar == null) 0f else (1 - cima.lugar.valor.coerceIn(0f, 1f)) * (1 - 0.45f * (cima.puxado?.valor ?: 0f))
                val e = entre(1f, 0.9f, g) * entre(1f, 0.93f, coberta); scaleX = e; scaleY = e
                translationX = x * size.width + borda * g * (size.width / 20 - 8.dp.toPx()) * (1 - x) - coberta * size.width * 0.08f
                val mexe = maxOf(minOf(1f, x * 6), g, minOf(1f, coberta * 3)); if (mexe > 0f) { shape = RoundedCornerShape(28.dp.toPx() * mexe); clip = true; shadowElevation = if (x > 0 || g > 0) 12.dp.toPx() else 0f }
            }.drawWithContent { drawRect(fundo); drawContent(); val c = if (cima?.lugar == null) 0f else (1 - cima.lugar.valor.coerceIn(0f, 1f)) * (1 - 0.45f * (cima.puxado?.valor ?: 0f)); if (c > 0.01f) drawRect(Color.Black, alpha = 0.38f * c) }
                .then(if (i < l.lastIndex || p.saindo) Modifier.clearAndSetSemantics {} else Modifier)) {
                guarda.SaveableStateProvider(p.id) { tela(p.tela) }
                // Quem está saindo não responde mais a toque.
                if (p.saindo) Box(Modifier.matchParentSize().pointerInput(Unit) { awaitPointerEventScope { while (true) awaitPointerEvent().changes.forEach { it.consume() } } })
            }
            DisposableEffect(Unit) { onDispose { if (pilha.passos.none { it.id == p.id }) guarda.removeState(p.id) } }
        }
    }
}

// ---------- a gaveta ----------

/** A gaveta das conversas: fica atrás, e é a tela que sai da frente, seguindo o dedo de qualquer ponto dela. */
@Stable class Gavetona(private val lugar: Vivo) { /** Está indo para aberta, mesmo que ainda não tenha chegado. */ var aberta by mutableStateOf(false); private set
    val quanto: Float get() = lugar.valor
    fun vai(abre: Boolean, velocidade: Float? = null) { aberta = abre; lugar.vai(if (abre) 1f else 0f, velocidade, Molas.JANELA) }
    fun poe(x: Float) = lugar.poe(x)
    fun fechaJa() { aberta = false; lugar.poe(0f) }
}
@Composable fun rememberGaveta(): Gavetona { val v = rememberVivo(0f, Molas.JANELA, piso = 0f); return remember { Gavetona(v) } } // jogada para fechar, a tela encosta na borda e não passa dela

@Composable fun GavetaViva(g: Gavetona, dentro: @Composable () -> Unit, conteudo: @Composable () -> Unit) = BoxWithConstraints(Modifier.fillMaxSize().background(cores.caixa)) {
    val largura = minOf(maxWidth * 0.86f, 360.dp); val px = with(androidx.compose.ui.platform.LocalDensity.current) { largura.toPx() }; val toque = LocalHapticFeedback.current; val linha = cores.linha
    val naTela by remember(g) { derivedStateOf { g.quanto > 0f } }; val foco = LocalFocusManager.current; var inicio by remember { mutableFloatStateOf(0f) }; var bruto by remember { mutableFloatStateOf(0f) }
    LaunchedEffect(naTela) { if (naTela) foco.clearFocus() }
    // Antes do conteúdo: a busca aberta dentro dela fecha primeiro.
    PredictiveBackHandler(g.aberta) { gesto -> try { gesto.collect { g.poe(1 - 0.18f * Curva.VOLTAR.em(it.progress.toDouble()).toFloat()) }; g.vai(false) } catch (e: CancellationException) { g.vai(true); throw e } }
    val arrasta = Modifier.draggable(rememberDraggableState { bruto += it / px; g.poe(if (bruto > 1) 1 + Gesto.resiste((bruto - 1).toDouble(), 0.12).toFloat() else maxOf(0f, bruto)) }, Orientation.Horizontal,
        onDragStarted = { inicio = g.quanto; bruto = inicio }, onDragStopped = { v -> val abre = g.quanto + Gesto.projeta(v.toDouble()) / px > 0.5; if (abre != inicio > 0.5f) toque.performHapticFeedback(HapticFeedbackType.GestureEnd); g.vai(abre, v / px) })
    Box(Modifier.fillMaxSize().then(arrasta)) {
        Box(Modifier.width(largura).fillMaxHeight().graphicsLayer { val x = g.quanto; alpha = if (x <= 0f) 0f else entre(0.3f, 1f, x).coerceIn(0f, 1f); translationX = -(1 - x) * 48.dp.toPx(); val e = entre(0.95f, 1f, x); scaleX = e; scaleY = e; transformOrigin = TransformOrigin(0f, 0.5f) }.then(if (naTela) Modifier else Modifier.clearAndSetSemantics {})) { dentro() }
        Box(Modifier.fillMaxSize().graphicsLayer { val x = g.quanto; if (x > 0f) { translationX = x * px; val e = entre(1f, 0.92f, x); scaleX = e; scaleY = e; transformOrigin = TransformOrigin(0f, 0.5f); shape = RoundedCornerShape(30.dp.toPx() * minOf(1f, x * 3)); clip = true; shadowElevation = 16.dp.toPx() * minOf(1f, x * 2) } }.drawWithContent { drawContent(); val x = g.quanto; if (x > 0f) drawRect(linha, alpha = (0.55f * x).coerceIn(0f, 1f)) }.background(cores.fundo).then(if (g.aberta) Modifier.clearAndSetSemantics {} else Modifier)) {
            conteudo()
            if (naTela) Box(Modifier.matchParentSize().pointerInput(g) { detectTapGestures { g.vai(false) } })
        }
    }
}
