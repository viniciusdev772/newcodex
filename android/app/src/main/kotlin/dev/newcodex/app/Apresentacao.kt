package dev.newcodex.app

import android.Manifest
import android.content.Intent
import android.os.Build
import android.provider.Settings
import androidx.activity.compose.BackHandler
import androidx.activity.compose.rememberLauncherForActivityResult
import androidx.activity.result.contract.ActivityResultContracts
import androidx.compose.animation.*
import androidx.compose.animation.core.animateFloatAsState
import androidx.compose.animation.core.tween
import androidx.compose.foundation.Canvas
import androidx.compose.foundation.background
import androidx.compose.foundation.border
import androidx.compose.foundation.clickable
import androidx.compose.foundation.layout.*
import androidx.compose.foundation.rememberScrollState
import androidx.compose.foundation.selection.selectable
import androidx.compose.foundation.shape.CircleShape
import androidx.compose.foundation.shape.RoundedCornerShape
import androidx.compose.foundation.verticalScroll
import androidx.compose.material3.*
import androidx.compose.runtime.*
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.draw.clip
import androidx.compose.ui.geometry.Offset
import androidx.compose.ui.graphics.Path
import androidx.compose.ui.graphics.StrokeCap
import androidx.compose.ui.graphics.StrokeJoin
import androidx.compose.ui.graphics.drawscope.Stroke
import androidx.compose.ui.graphics.graphicsLayer
import androidx.compose.ui.platform.LocalContext
import androidx.compose.ui.platform.LocalDensity
import androidx.compose.ui.res.stringResource
import androidx.compose.ui.semantics.Role
import androidx.compose.ui.semantics.clearAndSetSemantics
import androidx.compose.ui.semantics.contentDescription
import androidx.compose.ui.semantics.heading
import androidx.compose.ui.semantics.semantics
import androidx.compose.ui.text.font.FontWeight
import androidx.compose.ui.unit.Dp
import androidx.compose.ui.unit.dp
import androidx.compose.ui.unit.sp
import androidx.lifecycle.Lifecycle
import androidx.lifecycle.compose.LocalLifecycleOwner
import androidx.lifecycle.repeatOnLifecycle
import dev.newcodex.nucleo.Permissao
import kotlinx.coroutines.delay

private const val PASSOS = 3

/** A primeira vez: o que o app faz, mostrado em vez de contado, e o que ele precisa para começar. Dá para rever nas Configurações. */
@Composable fun Apresentacao(linux: () -> Unit) {
    val app = LocalContext.current.app; val etapa = app.etapa
    BackHandler(etapa > 0 || app.conectado) { if (etapa > 0) app.etapa-- else app.apresentou() }
    Box(Modifier.fillMaxSize().safeDrawingPadding(), Alignment.TopCenter) { Column(Modifier.widthIn(max = 560.dp).fillMaxSize()) {
        when (etapa) {
            0 -> Abertura()
            1 -> Passo(1, R.string.ap_conta, R.string.ap_conta_d, app.conectado, if (app.conectado) null else R.string.ap_conta_falta) { Contas(false, linux) }
            2 -> Passo(2, R.string.ap_licenca, R.string.ap_licenca_d) { Licencas() }
            else -> Passo(3, R.string.ap_celular, R.string.ap_celular_d, sim = R.string.ap_usar) { Celular() }
        }
    } }
}

@Composable private fun ColumnScope.Passo(n: Int, titulo: Int, texto: Int, vale: Boolean = true, falta: Int? = null, sim: Int = R.string.ap_continuar, conteudo: @Composable ColumnScope.() -> Unit) {
    val app = LocalContext.current.app
    Row(Modifier.fillMaxWidth().height(64.dp).padding(start = 8.dp, end = 24.dp), verticalAlignment = Alignment.CenterVertically) {
        IconButton({ app.etapa-- }) { Icone(Icones.volta, dito = stringResource(R.string.voltar)) }
        val dito = stringResource(R.string.ap_passo, n, PASSOS)
        Row(Modifier.weight(1f).padding(start = 8.dp).clearAndSetSemantics { contentDescription = dito }, Arrangement.spacedBy(6.dp)) { for (i in 1..PASSOS) Box(Modifier.weight(1f).height(4.dp).clip(CircleShape).background(if (i <= n) cores.azul else cores.linha)) }
    }
    key(n) { Column(Modifier.weight(1f).verticalScroll(rememberScrollState()).padding(horizontal = 24.dp)) {
        Text(stringResource(titulo), Modifier.padding(top = 12.dp).semantics { heading() }, fontSize = 28.sp, lineHeight = 34.sp, fontWeight = FontWeight.SemiBold)
        Text(stringResource(texto), Modifier.padding(top = 10.dp, bottom = 24.dp), style = Corpo, color = cores.fraco)
        conteudo(); Spacer(Modifier.height(24.dp))
    } }
    Column(Modifier.padding(24.dp, 8.dp, 24.dp, 16.dp), Arrangement.spacedBy(8.dp)) {
        if (falta != null) Text(stringResource(falta), fontSize = 14.sp, lineHeight = 20.sp, color = cores.fraco)
        Cheio(stringResource(sim), vale, Modifier.fillMaxWidth()) { if (n == PASSOS) app.apresentou() else app.etapa++ }
    }
}

/** O mesmo losango do ícone. */
@Composable private fun Marca(lado: Dp) { val a = cores.azul; val b = cores.noAzul
    Canvas(Modifier.size(lado)) { val w = size.width; fun p(x: Float, y: Float) = Offset(w * x, w * y)
        drawPath(Path().apply { moveTo(w / 2, 0f); lineTo(w, w / 2); lineTo(w / 2, w); lineTo(0f, w / 2); close() }, a)
        drawPath(Path().apply { p(.39f, .34f).let { moveTo(it.x, it.y) }; p(.55f, .5f).let { lineTo(it.x, it.y) }; p(.39f, .66f).let { lineTo(it.x, it.y) } }, b, style = Stroke(w * .09f, cap = StrokeCap.Round, join = StrokeJoin.Round)) } }

@Composable private fun Abertura() {
    val c = LocalContext.current; val app = c.app; var menu by remember { mutableStateOf(false) }
    Row(Modifier.fillMaxWidth().height(64.dp).padding(start = 24.dp, end = 12.dp), verticalAlignment = Alignment.CenterVertically) {
        Marca(26.dp); Text("NewCodex", Modifier.weight(1f).padding(start = 12.dp), fontSize = 18.sp, fontWeight = FontWeight.SemiBold)
        Box { val rotulo = stringResource(R.string.ap_idioma)
            Row(Modifier.clip(CircleShape).clickable(role = Role.Button) { menu = true }.semantics { contentDescription = rotulo }.heightIn(min = 44.dp).padding(horizontal = 12.dp), Arrangement.spacedBy(4.dp), Alignment.CenterVertically) { Text(Idioma.TODOS.toMap()[Idioma.atual(c)].orEmpty(), fontSize = 15.sp); Icone(Icones.baixo, cores.fraco, 18.dp) }
            MenuDeIdioma(menu) { menu = false } }
    }
    BoxWithConstraints(Modifier.fillMaxSize()) {
        val cabe = maxHeight > 520.dp && LocalDensity.current.fontScale < 1.6f // deitado, ou com letra grande, fica o texto
        Column(Modifier.fillMaxSize().then(if (cabe) Modifier else Modifier.verticalScroll(rememberScrollState())).padding(24.dp, 0.dp, 24.dp, 16.dp)) {
            if (cabe) Box(Modifier.weight(1f).fillMaxWidth(), Alignment.Center) { Demonstracao() }
            Text(stringResource(R.string.boas_titulo), Modifier.padding(top = 16.dp).semantics { heading() }, fontSize = 34.sp, lineHeight = 40.sp, fontWeight = FontWeight.SemiBold)
            Text(stringResource(R.string.boas_texto), Modifier.padding(top = 10.dp, bottom = 24.dp), style = Corpo, color = cores.fraco)
            Cheio(stringResource(R.string.ap_comecar), modifier = Modifier.fillMaxWidth()) { app.etapa = 1 }
            if (app.conectado) Box(Modifier.fillMaxWidth(), Alignment.Center) { Leve(stringResource(R.string.ap_pular)) { app.apresentou() } }
        }
    }
}

@Composable fun MenuDeIdioma(aberto: Boolean, fecha: () -> Unit) { val c = LocalContext.current; val agora = Idioma.escolhido(c)
    DropdownMenu(aberto, fecha, containerColor = cores.caixa) {
        DropdownMenuItem({ Text(stringResource(R.string.ap_do_celular), fontSize = 16.sp) }, { fecha(); Idioma.usa(c, null) }, trailingIcon = { if (agora == null) Icone(Icones.ok, cores.azul, 20.dp) })
        for ((id, nome) in Idioma.TODOS) DropdownMenuItem({ Text(nome, fontSize = 16.sp) }, { fecha(); Idioma.usa(c, id) }, trailingIcon = { if (agora == id) Icone(Icones.ok, cores.azul, 20.dp) })
    } }

/**
 * Um pedido de verdade em miniatura: a pessoa escreve, o agente faz, e a página vai aparecendo pronta. Toca uma vez e para; com as animações do
 * celular desligadas, aparece já no fim.
 */
@Composable private fun Demonstracao() {
    val c = LocalContext.current; val pedido = stringResource(R.string.ap_d_pedido); val dito = stringResource(R.string.ap_d_dito)
    val parada = remember { Settings.Global.getFloat(c.contentResolver, Settings.Global.ANIMATOR_DURATION_SCALE, 1f) == 0f }
    var letras by remember(pedido) { mutableIntStateOf(if (parada) pedido.length else 0) }; var passo by remember(pedido) { mutableIntStateOf(if (parada) 4 else 0) }
    LaunchedEffect(pedido) { if (parada) return@LaunchedEffect; delay(500); while (letras < pedido.length) { letras++; delay(28) }; delay(450); while (passo < 4) { passo++; delay(if (passo == 1) 500 else 850) } }
    Column(Modifier.fillMaxWidth().clearAndSetSemantics { contentDescription = dito }, Arrangement.spacedBy(14.dp)) {
        Box(Modifier.fillMaxWidth(), Alignment.CenterEnd) { Text(pedido.take(letras).ifEmpty { " " }, Modifier.widthIn(max = 290.dp).background(cores.caixa, RoundedCornerShape(20.dp, 20.dp, 6.dp, 20.dp)).padding(16.dp, 11.dp), fontSize = 16.sp, lineHeight = 23.sp) }
        Row(Modifier.fillMaxWidth().height(168.dp), Arrangement.spacedBy(16.dp)) {
            Column(Modifier.weight(1f).fillMaxHeight(), Arrangement.spacedBy(12.dp, Alignment.CenterVertically)) {
                for ((i, t) in listOf(R.string.ap_d_1, R.string.ap_d_2, R.string.ap_d_3).withIndex()) { val aparece by animateFloatAsState(if (passo > i) 1f else 0f, tween(260), label = "linha")
                    Row(Modifier.alphaDe(aparece), verticalAlignment = Alignment.CenterVertically) { if (passo > i + 1) Icone(Icones.ok, cores.bom, 18.dp) else Box(Modifier.size(18.dp), Alignment.Center) { Box(Modifier.size(7.dp).background(cores.azul, CircleShape)) }; Text(stringResource(t), Modifier.padding(start = 10.dp), fontSize = 15.sp, lineHeight = 20.sp) } }
            }
            Pagina(passo)
        }
    }
}
private fun Modifier.alphaDe(a: Float) = graphicsLayer { alpha = a; translationY = (1 - a) * 8.dp.toPx() }

/** A página que está sendo feita, dentro de um celular: cada passo põe um pedaço. */
@Composable private fun Pagina(passo: Int) = Column(Modifier.width(112.dp).fillMaxHeight().border(1.5.dp, cores.linha, RoundedCornerShape(16.dp)).padding(8.dp), Arrangement.spacedBy(7.dp)) {
    @Composable fun pedaco(n: Int, m: Modifier, cor: androidx.compose.ui.graphics.Color, raio: Int = 4) { val a by animateFloatAsState(if (passo >= n) 1f else 0f, tween(420), label = "pedaço"); Box(m.alphaDe(a).background(cor, RoundedCornerShape(raio.dp))) }
    Row(Modifier.fillMaxWidth(), verticalAlignment = Alignment.CenterVertically) { pedaco(1, Modifier.size(11.dp), cores.azul, 6); Spacer(Modifier.weight(1f)); pedaco(1, Modifier.size(26.dp, 5.dp), cores.linha) }
    pedaco(2, Modifier.fillMaxWidth().height(46.dp), cores.azul, 8)
    pedaco(2, Modifier.fillMaxWidth(.8f).height(7.dp), cores.texto); pedaco(2, Modifier.fillMaxWidth(.55f).height(5.dp), cores.linha)
    Row(Modifier.fillMaxWidth(), Arrangement.spacedBy(6.dp)) { repeat(3) { pedaco(3, Modifier.weight(1f).height(26.dp), cores.caixa, 6) } }
    Spacer(Modifier.weight(1f)); pedaco(4, Modifier.fillMaxWidth().height(18.dp), cores.bom, 9)
}

/** Quanto o agente pode fazer sem perguntar: a escolha que mais muda o dia a dia, e muda-se a qualquer hora embaixo de onde se escreve. */
@Composable private fun Licencas() { val app = LocalContext.current.app
    Column(verticalArrangement = Arrangement.spacedBy(10.dp)) { for ((p, d) in listOf(Permissao.PERGUNTA to R.string.p_pergunta_d, Permissao.AUTOMATICO to R.string.p_auto_d, Permissao.SEM_PERGUNTAS to R.string.p_livre_d)) { val sim = app.permissao == p
        Row(Modifier.fillMaxWidth().clip(RoundedCornerShape(18.dp)).background(cores.caixa).border(if (sim) 2.dp else 0.dp, if (sim) cores.azul else cores.caixa, RoundedCornerShape(18.dp)).selectable(sim, role = Role.RadioButton) { app.permite(p) }.padding(18.dp, 16.dp), verticalAlignment = Alignment.CenterVertically) {
            Column(Modifier.weight(1f)) { Text(stringResource(nomeDa(p)), fontSize = 17.sp, lineHeight = 23.sp, fontWeight = FontWeight.Medium); Text(stringResource(d), Modifier.padding(top = 2.dp), fontSize = 14.sp, lineHeight = 20.sp, color = if (p == Permissao.SEM_PERGUNTAS) cores.ruim else cores.fraco) }
            if (sim) Icone(Icones.ok, cores.azul, 22.dp)
        } } } }

@Composable private fun Celular() {
    val c = LocalContext.current; val app = c.app; val dono = LocalLifecycleOwner.current; var e by remember { mutableStateOf(Fundo.le(c)) }; val vez = app.linuxVez; val linux = remember(vez) { app.linux.instalado }
    LaunchedEffect(Unit) { app.viuFundo(); dono.repeatOnLifecycle(Lifecycle.State.RESUMED) { e = Fundo.le(c) } }
    fun avisos() = Fundo.abre(c, listOf(Intent(Settings.ACTION_APP_NOTIFICATION_SETTINGS).putExtra(Settings.EXTRA_APP_PACKAGE, c.packageName)))
    val pede = rememberLauncherForActivityResult(ActivityResultContracts.RequestPermission()) { e = Fundo.le(c); if (!it) avisos() }
    @Composable fun linha(ok: Boolean, icone: androidx.compose.ui.graphics.vector.ImageVector, t: Int, d: Int, faz: () -> Unit) = LinhaDoCartao(if (ok) Icones.ok else icone, stringResource(t), stringResource(if (ok) R.string.f_certo else d), seta = if (ok) null else Icones.frente, forte = ok) { if (!ok) faz() }
    Cartao {
        linha(e.avisa, Icones.balao, R.string.f_avisos, R.string.ap_avisos_d) { if (Build.VERSION.SDK_INT >= 33) pede.launch(Manifest.permission.POST_NOTIFICATIONS) else avisos() }; Risca()
        linha(e.livre, Icones.celular, R.string.f_bateria, R.string.ap_bateria_d) { Fundo.pedeBateria(c) }
    }
    if (app.linux.servePara) { Spacer(Modifier.height(12.dp)); Cartao { val fazendo = app.linuxFazendo.isNotEmpty()
        linha(linux && !fazendo, Icones.terminal, R.string.linux_ligar, if (fazendo) R.string.ap_linux_fazendo else R.string.ap_linux_d) { if (!fazendo) app.ligaLinux() }
        if (fazendo) { if (app.linuxQuanto in 1..99) LinearProgressIndicator({ app.linuxQuanto / 100f }, Modifier.fillMaxWidth()) else LinearProgressIndicator(Modifier.fillMaxWidth()) }
        if (app.linuxErro.isNotEmpty()) Text(app.linuxErro, Modifier.padding(16.dp), style = Mono, color = cores.ruim)
    } }
}
