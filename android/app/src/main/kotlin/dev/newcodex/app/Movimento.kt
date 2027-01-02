package dev.newcodex.app

import androidx.compose.foundation.Canvas
import androidx.compose.foundation.background
import androidx.compose.foundation.clickable
import androidx.compose.foundation.gestures.awaitEachGesture
import androidx.compose.foundation.gestures.awaitFirstDown
import androidx.compose.foundation.layout.*
import androidx.compose.foundation.selection.selectable
import androidx.compose.foundation.shape.CircleShape
import androidx.compose.foundation.shape.RoundedCornerShape
import androidx.compose.material3.Text
import androidx.compose.runtime.*
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.MotionDurationScale
import androidx.compose.ui.draw.clip
import androidx.compose.ui.draw.drawBehind
import androidx.compose.ui.geometry.Offset
import androidx.compose.ui.geometry.Size
import androidx.compose.ui.graphics.*
import androidx.compose.ui.graphics.drawscope.Stroke
import androidx.compose.ui.graphics.drawscope.rotate
import androidx.compose.ui.graphics.vector.ImageVector
import androidx.compose.ui.hapticfeedback.HapticFeedbackType
import androidx.compose.ui.input.pointer.PointerEventPass
import androidx.compose.ui.input.pointer.pointerInput
import androidx.compose.ui.layout.layout
import androidx.compose.ui.platform.LocalHapticFeedback
import androidx.compose.ui.semantics.Role
import androidx.compose.ui.semantics.onClick
import androidx.compose.ui.semantics.role
import androidx.compose.ui.semantics.semantics
import androidx.compose.ui.text.font.FontWeight
import androidx.compose.ui.text.style.TextOverflow
import androidx.compose.ui.unit.Dp
import androidx.compose.ui.unit.dp
import androidx.compose.ui.unit.sp
import androidx.lifecycle.Lifecycle
import androidx.lifecycle.compose.LocalLifecycleOwner
import androidx.lifecycle.repeatOnLifecycle
import dev.newcodex.nucleo.Massa
import dev.newcodex.nucleo.Mola
import kotlinx.coroutines.channels.Channel
import kotlinx.coroutines.currentCoroutineContext
import kotlinx.coroutines.delay
import kotlin.math.roundToInt

/**
 * O motor de animação do app. A física é `Mola.kt`, no núcleo; aqui ela encontra os quadros da tela.
 *
 * - Um relógio só (`Relogio`) anda tudo o que se move, uma vez por quadro, e dorme quando nada se move: parado, não gasta nada.
 * - O valor de um `Vivo` deve ser lido dentro de `graphicsLayer`, `drawBehind` ou `layout`. Assim um quadro redesenha, sem recompor a tela.
 * - Mudar o destino no meio do caminho continua da posição e da velocidade de agora. Não há o que cancelar.
 * - Com as animações do celular desligadas, tudo vai direto ao fim.
 */
@Stable class Relogio {
    private val vivos = ArrayList<Vivo>(); private val chama = Channel<Unit>(Channel.CONFLATED)
    internal fun acorda(v: Vivo) { if (v !in vivos) vivos += v; chama.trySend(Unit) }
    suspend fun roda() { for (x in chama) { var antes = 0L
        while (vivos.isNotEmpty()) { val escala = currentCoroutineContext()[MotionDurationScale]?.scaleFactor ?: 1f
            withFrameNanos { agora ->
                // O primeiro quadro já anda, e um travamento não faz a tela pular: o que se perdeu é visto, e não cortado.
                val dt = (if (antes == 0L) 1 / 120.0 else (agora - antes) / 1e9).coerceIn(0.0, 0.05); antes = agora
                for (v in vivos.toTypedArray()) if (!v.quadro(if (escala <= 0f) Double.POSITIVE_INFINITY else dt / escala)) vivos -= v
            } } } }
}
val LocalRelogio = staticCompositionLocalOf { Relogio() }

/** As molas do Material 3 (ExpressiveMotionTokens e StandardMotionTokens): as de lugar podem passar um pouco do ponto; as de efeito (cor, transparência), nunca. */
object Molas {
    val RAPIDA = Mola(0.9, 1400.0); val PADRAO = Mola(0.9, 700.0); val CALMA = Mola(0.9, 300.0); val ALEGRE = Mola(0.6, 800.0)
    val EFEITO = Mola(1.0, 1600.0); val EFEITO_CALMO = Mola(1.0, 800.0)
    /** Telas e folhas inteiras: grandes demais para balançar. */
    val JANELA = Mola(1.0, 420.0)
}

/** Um número que se move. Lê-se em `valor`. */
@Stable class Vivo(inicial: Float, private val relogio: Relogio, var mola: Mola = Molas.PADRAO, folga: Float = 0.001f, piso: Float = Float.NEGATIVE_INFINITY) {
    private val massa = Massa(inicial.toDouble(), folga.toDouble(), piso.toDouble()); private val visto = mutableFloatStateOf(inicial); private var espera = 0.0; private var aoChegar: (() -> Unit)? = null
    val valor: Float get() = visto.floatValue
    val alvo: Float get() = massa.alvo.toFloat()
    /** Por segundo. */
    val velocidade: Float get() = massa.velocidade.toFloat()
    /** Vai até lá pela mola. Sem `velocidade`, continua com a que tem. `depois`: segundos antes de sair, para uma lista entrar em fila. */
    fun vai(alvo: Float, velocidade: Float? = null, mola: Mola? = null, depois: Float = 0f, aoChegar: (() -> Unit)? = null) {
        massa.alvo = alvo.toDouble(); if (velocidade != null) massa.velocidade = velocidade.toDouble(); if (mola != null) this.mola = mola; espera = depois.toDouble(); this.aoChegar = aoChegar; relogio.acorda(this)
    }
    /** Fica exatamente aqui, sem mola: é o dedo que o leva. */
    fun poe(onde: Float) { massa.onde = onde.toDouble(); massa.alvo = massa.onde; massa.velocidade = 0.0; espera = 0.0; aoChegar = null; visto.floatValue = onde }
    internal fun quadro(dt: Double): Boolean {
        if (dt == Double.POSITIVE_INFINITY) { massa.onde = massa.alvo; massa.velocidade = 0.0; espera = 0.0 } else { if (espera > 0) { espera -= dt; return true }; if (massa.anda(mola, dt)) { visto.floatValue = massa.onde.toFloat(); return true } }
        visto.floatValue = massa.onde.toFloat(); val f = aoChegar; aoChegar = null; f?.invoke()
        return massa.onde != massa.alvo || espera > 0 // ao chegar, alguém pode ter mandado para outro lugar
    }
}
@Composable fun rememberVivo(inicial: Float, mola: Mola = Molas.PADRAO, folga: Float = 0.001f, piso: Float = Float.NEGATIVE_INFINITY): Vivo { val r = LocalRelogio.current; return remember { Vivo(inicial, r, mola, folga, piso) } }
/** Um `Vivo` que persegue `alvo` toda vez que ele muda. */
@Composable fun segue(alvo: Float, mola: Mola = Molas.PADRAO, inicial: Float = alvo, folga: Float = 0.001f): Vivo { val v = rememberVivo(inicial, mola, folga); LaunchedEffect(alvo) { if (v.alvo != alvo || v.valor != alvo) v.vai(alvo, mola = mola) }; return v }
fun entre(de: Float, ate: Float, t: Float) = de + (ate - de) * t

// ---------- o que as telas usam ----------

/** O que se toca afunda um pouco sob o dedo, na hora, e volta com a velocidade que tinha. Rolar a lista solta. */
@Composable fun Modifier.aperta(quanto: Float = 0.97f): Modifier { val v = rememberVivo(1f, Molas.RAPIDA)
    return this.pointerInput(v) { awaitEachGesture { awaitFirstDown(requireUnconsumed = false, pass = PointerEventPass.Initial); v.vai(quanto, mola = Molas.RAPIDA)
        try { var primeiro = true; while (true) { val e = awaitPointerEvent(PointerEventPass.Final); if (e.changes.none { it.pressed } || (!primeiro && e.changes.any { it.isConsumed })) break; primeiro = false } } finally { v.vai(1f, mola = Molas.ALEGRE) } } }
        .graphicsLayer { scaleX = v.valor; scaleY = v.valor } }

/** Entra subindo e aparecendo. Com `nova` falsa, já está no lugar: só o que acabou de acontecer se anuncia, e rolar a lista não repete nada. */
@Composable fun Modifier.chega(nova: Boolean = true, vez: Int = 0, sobe: Dp = 18.dp): Modifier { val r = LocalRelogio.current; val v = remember { if (nova) Vivo(0f, r, Molas.PADRAO) else null } ?: return this
    LaunchedEffect(v) { v.vai(1f, depois = minOf(vez, 8) * 0.035f) }
    return graphicsLayer { val p = v.valor; alpha = p.coerceIn(0f, 1f); translationY = (1 - p) * sobe.toPx(); val e = entre(0.97f, 1f, p); scaleX = e; scaleY = e } }

/** Cresce e some no lugar, conforme `v`. */
fun Modifier.surge(v: Vivo) = graphicsLayer { val x = v.valor; alpha = x.coerceIn(0f, 1f); scaleX = entre(0.4f, 1f, x); scaleY = scaleX }

/** Abre e fecha para baixo, empurrando o que vem depois. Fechado, o conteúdo nem existe. O último que se viu fica enquanto ele sai. */
@Composable fun Abre(sim: Boolean, modifier: Modifier = Modifier, conteudo: @Composable () -> Unit) {
    val v = rememberVivo(if (sim) 1f else 0f, Molas.PADRAO); var existe by remember { mutableStateOf(sim) }; var visto by remember { mutableStateOf(conteudo) }
    if (sim) { existe = true; SideEffect { visto = conteudo } }
    LaunchedEffect(sim) { if (v.alvo != (if (sim) 1f else 0f)) v.vai(if (sim) 1f else 0f) { if (!sim) existe = false } }
    if (existe) Box(modifier.graphicsLayer { alpha = v.valor.coerceIn(0f, 1f); clip = v.valor != 1f }.layout { m, c -> val x = m.measure(c.copy(minHeight = 0)); layout(x.width, (x.height * v.valor.coerceAtLeast(0f)).roundToInt()) { x.place(0, 0) } }) { if (sim) conteudo() else visto() }
}

/** Um ícone que vira outro: o velho encolhe girando e o novo cresce no lugar. */
@Composable fun IconeVivo(i: ImageVector, cor: Color, tamanho: Dp = 24.dp, dito: String? = null) { var antes by remember { mutableStateOf(i) }; var agora by remember { mutableStateOf(i) }; val v = rememberVivo(1f, Molas.PADRAO)
    if (i !== agora) { antes = agora; agora = i }
    LaunchedEffect(agora) { if (antes !== agora) { v.poe(0f); v.vai(1f, mola = Molas.ALEGRE) { antes = agora } } }
    Box(contentAlignment = Alignment.Center) { if (antes !== agora) Box(Modifier.graphicsLayer { val p = 1 - v.valor; alpha = p.coerceIn(0f, 1f); scaleX = p.coerceAtLeast(0f); scaleY = scaleX; rotationZ = v.valor * 90 }) { Icone(antes, cor, tamanho) }
        Box(Modifier.graphicsLayer { val p = v.valor; alpha = p.coerceIn(0f, 1f); scaleX = entre(0.4f, 1f, p); scaleY = scaleX; rotationZ = (p - 1) * 90 }) { Icone(agora, cor, tamanho, dito) } } }

/** O losango da marca, trabalhando: um quarto de volta por vez, com descanso no meio. Parado, a tela não é redesenhada. */
@Composable fun Gira(tamanho: Dp = 16.dp, cor: Color = cores.azul) { val v = rememberVivo(0f, Mola(0.72, 190.0), 0.2f); val dono = LocalLifecycleOwner.current
    LaunchedEffect(v) { dono.repeatOnLifecycle(Lifecycle.State.STARTED) { while (true) { v.vai(v.alvo + 90f); delay(900) } } }
    Canvas(Modifier.size(tamanho)) { val w = size.width; val g = v.valor % 90 / 90; val aberto = 1 - 4 * g * (1 - g) * 0.28f // no meio da volta ele se recolhe
        rotate(v.valor + 45) { val l = w * 0.68f * aberto; val o = (w - l) / 2; drawRoundRect(cor, Offset(o, o), Size(l, l), androidx.compose.ui.geometry.CornerRadius(w * 0.16f)); val m = l * 0.36f; val p = (w - m) / 2; drawRoundRect(Color.White.copy(alpha = 0.55f), Offset(p, p), Size(m, m), androidx.compose.ui.geometry.CornerRadius(w * 0.07f)) } } }

/** Quanto de um todo, num anel que enche até o valor. */
@Composable fun Aro(quanto: Float, cor: Color, tamanho: Dp = 24.dp, grosso: Dp = 3.dp, meio: @Composable BoxScope.() -> Unit = {}) { val v = segue(quanto.coerceIn(0f, 1f), Molas.CALMA, 0f); val fundo = cores.linha
    Box(Modifier.size(tamanho).drawBehind { val g = grosso.toPx(); val t = Size(size.width - g, size.height - g); val o = Offset(g / 2, g / 2); drawArc(fundo, 0f, 360f, false, o, t, style = Stroke(g)); if (v.valor > 0.002f) drawArc(cor, -90f, 360f * v.valor.coerceAtMost(1f), false, o, t, style = Stroke(g, cap = StrokeCap.Round)) }, Alignment.Center, content = meio) }
/** O mesmo, deitado. */
@Composable fun Medida(quanto: Float, cor: Color, altura: Dp = 8.dp) { val v = segue(quanto.coerceIn(0f, 1f), Molas.CALMA, 0f); val fundo = cores.linha
    Box(Modifier.fillMaxWidth().height(altura).clip(CircleShape).drawBehind { drawRect(fundo); val r = androidx.compose.ui.geometry.CornerRadius(size.height / 2); drawRoundRect(cor, size = Size(size.width * v.valor.coerceIn(0f, 1f), size.height), cornerRadius = r) }) }

/** Poucas opções lado a lado, e a marca desliza até a escolhida. */
@Composable fun <T> Segmentos(opcoes: List<T>, escolhida: T?, nome: @Composable (T) -> String, modifier: Modifier = Modifier, cor: Color = cores.azul, sobre: Color = cores.noAzul, escolhe: (T) -> Unit) {
    val i = opcoes.indexOf(escolhida); val v = segue(maxOf(i, 0).toFloat(), Molas.PADRAO); val a = segue(if (i < 0) 0f else 1f, Molas.EFEITO); val toque = LocalHapticFeedback.current
    Row(modifier.fillMaxWidth().clip(RoundedCornerShape(16.dp)).background(cores.caixa).padding(4.dp).drawBehind { val w = size.width / opcoes.size; drawRoundRect(cor, Offset(w * v.valor, 0f), Size(w, size.height), androidx.compose.ui.geometry.CornerRadius(12.dp.toPx()), alpha = a.valor.coerceIn(0f, 1f)) }) {
        for (x in opcoes) { val sim = x == escolhida; Box(Modifier.weight(1f).heightIn(min = 44.dp).clip(RoundedCornerShape(12.dp)).selectable(sim, role = Role.RadioButton) { if (!sim) { toque.performHapticFeedback(HapticFeedbackType.SegmentTick); escolhe(x) } }.padding(4.dp), Alignment.Center) { Text(nome(x), fontSize = 14.sp, lineHeight = 18.sp, fontWeight = FontWeight.Medium, color = if (sim) sobre else cores.texto, maxLines = 1, overflow = TextOverflow.Ellipsis) } } } }

/** Para o que não tem volta: só vale segurando até encher. Um leitor de tela o aciona com o toque duplo de sempre. */
@Composable fun Segure(texto: String, cor: Color, sobre: Color, modifier: Modifier = Modifier, faz: () -> Unit) { val v = rememberVivo(0f); val toque = LocalHapticFeedback.current; val agora by rememberUpdatedState(faz); val fundo = cor.copy(alpha = 0.16f)
    Box(modifier.heightIn(min = 52.dp).aperta().clip(CircleShape).drawBehind { drawRect(fundo); drawRect(cor, size = Size(size.width * v.valor.coerceIn(0f, 1f), size.height)) }
        .semantics(mergeDescendants = true) { role = Role.Button; onClick { agora(); true } }
        .pointerInput(Unit) { awaitEachGesture { awaitFirstDown(); toque.performHapticFeedback(HapticFeedbackType.GestureThresholdActivate); v.vai(1f, mola = Mola(1.0, 46.0)); var fora = false
            val cheio = withTimeoutOrNull(700) { do { val e = awaitPointerEvent(); fora = e.changes.any { it.position.y < -40 || it.position.y > size.height + 40 } } while (e.changes.any { it.pressed } && !fora) } == null
            if (cheio) { toque.performHapticFeedback(HapticFeedbackType.Confirm); v.vai(1f, mola = Molas.RAPIDA); agora() } else v.vai(0f, mola = Molas.PADRAO) } }.padding(horizontal = 12.dp), Alignment.Center) { Text(texto, fontSize = 16.sp, fontWeight = FontWeight.Medium, color = if (v.alvo > 0) sobre else cor, maxLines = 1, overflow = TextOverflow.Ellipsis) } }

/** Troca um conteúdo por outro, um saindo para o lado de onde o outro não vem. `ordem` diz para que lado se está indo. */
@Composable fun <T> Troca(alvo: T, ordem: (T) -> Int, modifier: Modifier = Modifier, conteudo: @Composable (T) -> Unit) {
    var agora by remember { mutableStateOf(alvo) }; var velho by remember { mutableStateOf<T?>(null) }; var lado by remember { mutableFloatStateOf(1f) }; val v = rememberVivo(1f, Molas.JANELA)
    if (alvo != agora) { lado = if (ordem(alvo) >= ordem(agora)) 1f else -1f; velho = agora; agora = alvo }
    LaunchedEffect(agora) { if (velho != null) { v.poe(0f); v.vai(1f) { velho = null } } }
    Box(modifier) { velho?.let { x -> key(x) { Box(Modifier.graphicsLayer { val p = v.valor; alpha = (1 - p * 2.2f).coerceIn(0f, 1f); translationX = -lado * p * size.width * 0.22f }) { conteudo(x) } } }
        key(agora) { Box(Modifier.graphicsLayer { val p = if (velho == null) 1f else v.valor; alpha = ((p - 0.15f) * 1.6f).coerceIn(0f, 1f); translationX = lado * (1 - p) * size.width * 0.22f }) { conteudo(agora) } } }
}
