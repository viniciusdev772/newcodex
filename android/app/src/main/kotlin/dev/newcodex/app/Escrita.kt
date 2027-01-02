package dev.newcodex.app

import android.content.Intent
import android.speech.RecognizerIntent
import android.util.Base64
import android.widget.Toast
import androidx.activity.compose.rememberLauncherForActivityResult
import androidx.activity.result.PickVisualMediaRequest
import androidx.activity.result.contract.ActivityResultContracts
import androidx.compose.foundation.Image
import androidx.compose.foundation.background
import androidx.compose.foundation.border
import androidx.compose.foundation.clickable
import androidx.compose.foundation.horizontalScroll
import androidx.compose.foundation.layout.*
import androidx.compose.foundation.rememberScrollState
import androidx.compose.foundation.shape.CircleShape
import androidx.compose.foundation.shape.RoundedCornerShape
import androidx.compose.foundation.text.BasicTextField
import androidx.compose.material3.*
import androidx.compose.runtime.*
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.draw.clip
import androidx.compose.ui.draw.drawWithContent
import androidx.compose.ui.geometry.CornerRadius
import androidx.compose.ui.geometry.Offset
import androidx.compose.ui.geometry.Size
import androidx.compose.ui.graphics.drawscope.Stroke
import androidx.compose.ui.graphics.lerp
import androidx.compose.ui.hapticfeedback.HapticFeedbackType
import androidx.compose.ui.platform.LocalHapticFeedback
import androidx.compose.ui.focus.FocusRequester
import androidx.compose.ui.focus.focusRequester
import androidx.compose.ui.graphics.Color
import androidx.compose.ui.graphics.SolidColor
import androidx.compose.ui.graphics.asImageBitmap
import androidx.compose.ui.graphics.vector.ImageVector
import androidx.compose.ui.layout.ContentScale
import androidx.compose.ui.platform.LocalContext
import androidx.compose.ui.res.pluralStringResource
import androidx.compose.ui.res.stringResource
import androidx.compose.ui.text.TextRange
import androidx.compose.ui.text.font.FontWeight
import androidx.compose.ui.text.input.TextFieldValue
import androidx.compose.ui.text.style.TextOverflow
import androidx.compose.ui.unit.dp
import androidx.compose.ui.unit.sp
import dev.newcodex.nucleo.Agente
import dev.newcodex.nucleo.Permissao
import androidx.lifecycle.Lifecycle
import androidx.lifecycle.compose.LocalLifecycleOwner
import androidx.lifecycle.repeatOnLifecycle
import kotlinx.coroutines.Dispatchers
import kotlinx.coroutines.delay
import kotlinx.coroutines.flow.first
import kotlinx.coroutines.launch
import kotlinx.coroutines.withContext

/** O que dá para fazer com o que o agente acabou de deixar pronto. Sem nada, não ocupa espaço. */
@Composable fun Bandeja(m: Motor, revisa: () -> Unit, terminal: () -> Unit, fundo: () -> Unit) {
    val c = LocalContext.current; val app = c.app
    // Um servidor anuncia o endereço na saída dele, a qualquer momento.
    val dono = LocalLifecycleOwner.current
    val rodando by produceState(0, m, m.trabalhando, m.servidor.rodando, m.terminal.rodando) { dono.repeatOnLifecycle(Lifecycle.State.STARTED) { while (true) {
        value = app.motoresDe(m.projeto).sumOf { it.ligados().size }; val ha = value > 0 || m.terminal.rodando || m.servidor.rodando || m.locais.isNotEmpty()
        if (ha) app.olhaLocais(m.projeto) else if (!m.trabalhando) break // nada que possa responder
        delay(2000)
    } } }
    val servidor = m.locais.firstOrNull(); val subindo = servidor == null && m.servidor.rodando
    val pagina = remember(m.mudancas) { servidor == null && m.mudancas.any { it.arquivo.substringAfterLast('.').lowercase() in WEB } && Ver.paginaDe(app.pastaDe(m.projeto)) != null }
    val muda = m.mudancas.isNotEmpty() && !m.trabalhando
    val convida = m.trabalhando && app.convidaFundo
    Abre(servidor != null || subindo || pagina || muda || rodando > 0 || convida) { Row(Modifier.fillMaxWidth().horizontalScroll(rememberScrollState()).padding(horizontal = 12.dp, vertical = 4.dp), Arrangement.spacedBy(8.dp)) {
        if (muda) Pastilha(Icones.mudancas, pluralStringResource(R.plurals.revisar, m.mudancas.size, m.mudancas.size), cores.azul, revisa) { Text("+${m.mudancas.sumOf { it.mais }}", color = cores.bom, fontSize = 13.sp); Text("−${m.mudancas.sumOf { it.menos }}", color = cores.ruim, fontSize = 13.sp) }
        if (servidor != null) Pastilha(Icones.play, Ver.curto(servidor), cores.azul, { Ver.abre(c, m) }) else if (subindo) Pastilha(Icones.play, stringResource(R.string.b_subindo), cores.fraco, { Ver.abre(c, m) }) else if (pagina) Pastilha(Icones.play, stringResource(R.string.n_ver_pagina), cores.azul, { Ver.abre(c, m) })
        if (convida) Pastilha(Icones.celular, stringResource(R.string.f_convite), cores.azul, fundo)
        if (rodando > 0) Pastilha(Icones.terminal, pluralStringResource(R.plurals.n_rodando, rodando, rodando), cores.texto, terminal)
    } }
}
private val WEB = setOf("html", "css", "js", "mjs", "svg")
@Composable fun Pastilha(icone: ImageVector, texto: String, cor: Color, aoTocar: () -> Unit, fim: @Composable RowScope.() -> Unit = {}) = Row(Modifier.aperta(0.95f).clip(CircleShape).background(cores.caixa).border(1.dp, cores.linha, CircleShape).clickable(onClick = aoTocar).heightIn(min = 44.dp).padding(horizontal = 16.dp), Arrangement.spacedBy(8.dp), Alignment.CenterVertically) { Icone(icone, cor, 18.dp); Text(texto, fontSize = 14.sp, fontWeight = FontWeight.Medium, color = cor, maxLines = 1); fim() }

/** Escrever, e logo embaixo, no mesmo cartão, com que modelo e com que permissão: o que decide o que vai acontecer fica junto do botão de enviar. */
@Composable fun Escrita(m: Motor, texto: String, muda: (String) -> Unit, imagens: MutableList<String>, ajusta: (Ajuste) -> Unit, arquivos: () -> Unit, envia: () -> Unit) {
    val c = LocalContext.current; val app = c.app; val escopo = rememberCoroutineScope(); var mais by remember { mutableStateOf(false) }; val foco = remember { FocusRequester() }
    val foto = rememberLauncherForActivityResult(ActivityResultContracts.PickVisualMedia()) { uri -> if (uri != null) escopo.launch { runCatching { withContext(Dispatchers.IO) { reduz(c, uri) } }.onSuccess { imagens += it }.onFailure { Toast.makeText(c, c.diz(it), Toast.LENGTH_LONG).show() } } }
    val voz = rememberLauncherForActivityResult(ActivityResultContracts.StartActivityForResult()) { r -> r.data?.getStringArrayListExtra(RecognizerIntent.EXTRA_RESULTS)?.firstOrNull()?.let { muda(if (texto.isBlank()) it else "${texto.trimEnd()} $it") } }
    val toque = LocalHapticFeedback.current; val tem = texto.isNotBlank() || imagens.isNotEmpty()
    // Um texto que veio de fora (sugestão, voz, comando) deixa o cursor no fim, onde se continua.
    var campo by remember { mutableStateOf(TextFieldValue(texto, TextRange(texto.length))) }; if (campo.text != texto) campo = TextFieldValue(texto, TextRange(texto.length))
    // O foco só depois de o texto novo ser medido: o campo procura o cursor no que mediu por último, e fora dele o Compose derruba o app.
    var medido by remember { mutableStateOf<String?>(null) }
    LaunchedEffect(m.foco) { if (m.foco > 0) { snapshotFlow { medido == campo.text }.first { it }; foco.requestFocus() } }
    // Enquanto ele trabalha, a borda acende: dá para saber sem ler nada.
    val aceso = segue(if (m.trabalhando) 1f else 0f, Molas.EFEITO_CALMO); val apagada = cores.linha; val acesa = cores.azul
    Column(Modifier.padding(12.dp, 4.dp, 12.dp, 10.dp).fillMaxWidth().clip(RoundedCornerShape(26.dp)).background(cores.caixa).drawWithContent { drawContent(); val g = entre(1f, 1.6f, aceso.valor).dp.toPx(); drawRoundRect(lerp(apagada, acesa, aceso.valor.coerceIn(0f, 1f)), Offset(g / 2, g / 2), Size(size.width - g, size.height - g), CornerRadius(26.dp.toPx()), Stroke(g)) }) {
        Abre(imagens.isNotEmpty()) { Row(Modifier.horizontalScroll(rememberScrollState()).padding(12.dp, 12.dp, 12.dp, 0.dp), Arrangement.spacedBy(8.dp)) { for ((i, x) in imagens.withIndex()) Anexo(x) { imagens.removeAt(i) } } }
        Box(Modifier.fillMaxWidth().padding(18.dp, 16.dp, 18.dp, 8.dp)) {
            if (texto.isEmpty()) Text(stringResource(if (m.trabalhando) R.string.recado else R.string.peca), style = Corpo, color = cores.fraco, maxLines = 1, overflow = TextOverflow.Ellipsis)
            BasicTextField(campo, { campo = it; if (it.text != texto) muda(it.text) }, Modifier.fillMaxWidth().focusRequester(foco), textStyle = Corpo.copy(color = cores.texto), cursorBrush = SolidColor(cores.azul), onTextLayout = { medido = it.layoutInput.text.text }, maxLines = 8, keyboardOptions = androidx.compose.foundation.text.KeyboardOptions(capitalization = androidx.compose.ui.text.input.KeyboardCapitalization.Sentences))
        }
        Row(Modifier.fillMaxWidth().padding(6.dp, 0.dp, 8.dp, 8.dp), verticalAlignment = Alignment.CenterVertically) {
            IconButton({ mais = true }) { Icone(Icones.mais, cores.fraco, dito = stringResource(R.string.anexar)) }
            Box(Modifier.weight(1f)) { Botao(app.modelo?.let { if (it.slug.startsWith("@") || it.doClaude) Agente.nomeDe(it.slug) else it.slug.substringAfter('/') } ?: stringResource(R.string.escolha_modelo), if (app.autoEsforco) "auto" else app.esforco.orEmpty(), if (app.modelo == null) cores.azul else cores.fraco) { ajusta(Ajuste.MODELO) } }
            val cor = if (m.planejando) cores.azul else if (app.permissao == Permissao.SEM_PERGUNTAS) cores.ruim else cores.fraco
            Row(Modifier.clip(CircleShape).clickable { ajusta(Ajuste.PERMISSAO) }.heightIn(min = 44.dp).padding(horizontal = 10.dp), Arrangement.spacedBy(6.dp), Alignment.CenterVertically) { val modo = stringResource(if (m.planejando) R.string.n_plano else nomeCurto(app.permissao)); val comum = !m.planejando && app.permissao == Permissao.PERGUNTA // o de sempre fica só no escudo, e sobra lugar para o nome do modelo
                IconeVivo(if (m.planejando) Icones.livro else Icones.escudo, cor, 20.dp, if (comum) modo else null); if (!comum) Text(modo, fontSize = 14.sp, color = cor, maxLines = 1) }
            if (tem && m.trabalhando) Box(Modifier.size(44.dp).clip(CircleShape).clickable { m.para() }, Alignment.Center) { Icone(Icones.para, cores.ruim, 22.dp, stringResource(R.string.parar)) }
            Spacer(Modifier.width(4.dp))
            val (icone, dito) = if (tem) Icones.sobe to R.string.enviar else if (m.trabalhando) Icones.para to R.string.parar else Icones.mic to R.string.falar
            Box(Modifier.aperta(0.88f).size(44.dp).clip(CircleShape).background(cores.azul).clickable(!m.abrindo) {
                toque.performHapticFeedback(if (!tem && m.trabalhando) HapticFeedbackType.Reject else HapticFeedbackType.Confirm)
                if (tem) envia() else if (m.trabalhando) m.para() else try { voz.launch(Intent(RecognizerIntent.ACTION_RECOGNIZE_SPEECH).putExtra(RecognizerIntent.EXTRA_LANGUAGE_MODEL, RecognizerIntent.LANGUAGE_MODEL_FREE_FORM)) } catch (_: android.content.ActivityNotFoundException) { Toast.makeText(c, R.string.sem_voz, Toast.LENGTH_LONG).show() }
            }, Alignment.Center) { IconeVivo(icone, cores.noAzul, dito = stringResource(dito)) }
        }
    }
    if (mais) Mais(m, { mais = false }, { if (app.modelo?.imagens == false) Toast.makeText(c, R.string.com_imagens, Toast.LENGTH_SHORT).show() else foto.launch(PickVisualMediaRequest(ActivityResultContracts.PickVisualMedia.ImageOnly)) }, arquivos) { muda(it); m.foco++ }
}
@Composable private fun Botao(texto: String, fim: String, cor: Color, aoTocar: () -> Unit) = Row(Modifier.clip(CircleShape).clickable(onClick = aoTocar).heightIn(min = 44.dp).padding(horizontal = 10.dp), verticalAlignment = Alignment.CenterVertically) { Text(texto, Modifier.weight(1f, false), fontSize = 14.sp, color = cor, maxLines = 1, overflow = TextOverflow.Ellipsis); if (fim.isNotEmpty()) Text(" · $fim", fontSize = 14.sp, color = cor, maxLines = 1); Icone(Icones.baixo, cor, 16.dp) }

@Composable private fun Anexo(x: String, tira: () -> Unit) {
    val b by produceState<androidx.compose.ui.graphics.ImageBitmap?>(null, x) { value = withContext(Dispatchers.Default) { runCatching { val d = Base64.decode(x.substringAfter("base64,"), Base64.DEFAULT); android.graphics.BitmapFactory.decodeByteArray(d, 0, d.size, android.graphics.BitmapFactory.Options().apply { inSampleSize = 4 })?.asImageBitmap() }.getOrNull() } }
    Box { Box(Modifier.size(64.dp).clip(RoundedCornerShape(12.dp)).background(cores.linha)) { b?.let { Image(it, null, Modifier.fillMaxSize(), contentScale = ContentScale.Crop) } }
        Box(Modifier.align(Alignment.TopEnd).size(32.dp).clickable(onClick = tira), Alignment.TopEnd) { Box(Modifier.padding(4.dp).size(20.dp).clip(CircleShape).background(cores.fundo), Alignment.Center) { Icone(Icones.x, cores.texto, 14.dp, stringResource(R.string.cancelar)) } } }
}

/** O "+": o que juntar ao pedido, e os jeitos de trabalhar que antes só quem sabia o comando achava. */
@OptIn(ExperimentalMaterial3Api::class) @Composable private fun Mais(m: Motor, fecha: () -> Unit, foto: () -> Unit, arquivos: () -> Unit, escreve: (String) -> Unit) = FolhaViva(fecha) {
    Column(Modifier.padding(16.dp, 0.dp, 16.dp, 24.dp), Arrangement.spacedBy(8.dp)) {
        Secao(R.string.n_juntar); Cartao { LinhaDoCartao(Icones.foto, stringResource(R.string.n_foto), seta = null) { fecha(); foto() }; if (m.projeto != NOVO) { Risca(); LinhaDoCartao(Icones.pasta, stringResource(R.string.n_arquivo), stringResource(R.string.n_arquivo_d), seta = null) { fecha(); arquivos() } } }
        Secao(R.string.n_jeitos); Cartao {
            LinhaDoCartao(Icones.livro, stringResource(R.string.modo_plano), stringResource(R.string.c_plan), seta = if (m.planejando) Icones.ok else null) { m.planeja(!m.planejando); fecha() }; Risca()
            LinhaDoCartao(Icones.alvo, stringResource(R.string.n_objetivo), stringResource(R.string.c_goal), seta = null) { fecha(); escreve("/goal ") }; Risca()
            LinhaDoCartao(Icones.time, stringResource(R.string.n_time), stringResource(R.string.c_team), seta = null) { fecha(); escreve("/team ") }; Risca()
            LinhaDoCartao(Icones.barra, stringResource(R.string.n_comandos), stringResource(R.string.n_comandos_d), seta = null) { fecha(); escreve("/") } }
    }
}
