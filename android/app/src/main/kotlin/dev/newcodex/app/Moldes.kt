package dev.newcodex.app

import androidx.compose.foundation.background
import androidx.compose.foundation.clickable
import androidx.compose.foundation.horizontalScroll
import androidx.compose.foundation.layout.*
import androidx.compose.foundation.lazy.LazyColumn
import androidx.compose.foundation.lazy.LazyListScope
import androidx.compose.foundation.lazy.rememberLazyListState
import androidx.compose.foundation.rememberScrollState
import androidx.compose.foundation.selection.selectable
import androidx.compose.foundation.shape.CircleShape
import androidx.compose.foundation.shape.RoundedCornerShape
import androidx.compose.foundation.text.KeyboardActions
import androidx.compose.foundation.text.KeyboardOptions
import androidx.compose.material3.*
import androidx.compose.runtime.*
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.draw.clip
import androidx.compose.ui.draw.drawBehind
import androidx.compose.ui.geometry.CornerRadius
import androidx.compose.ui.geometry.Offset
import androidx.compose.ui.geometry.Size
import androidx.compose.ui.graphics.Color
import androidx.compose.ui.graphics.vector.ImageVector
import androidx.compose.ui.semantics.Role
import androidx.compose.ui.text.font.FontWeight
import androidx.compose.ui.text.input.PasswordVisualTransformation
import androidx.compose.ui.text.input.VisualTransformation
import androidx.compose.ui.text.style.TextAlign
import androidx.compose.ui.text.style.TextOverflow
import androidx.compose.ui.unit.Dp
import androidx.compose.ui.unit.dp
import androidx.compose.ui.unit.sp
import androidx.lifecycle.Lifecycle
import androidx.lifecycle.compose.LocalLifecycleOwner
import androidx.lifecycle.repeatOnLifecycle
import kotlinx.coroutines.delay

// Os moldes das telas de dentro: em cima, o estado das coisas; no meio, cartões; embaixo, perto do polegar, a ação principal.

/** Uma tela inteira. `topo` não rola com a lista; `pe` é a ação principal. `quanto`, de 0 a 1, quando se sabe o andamento. */
@Composable fun Pagina(titulo: String, volta: () -> Unit, ocupado: Boolean = false, quanto: Float? = null, acoes: @Composable () -> Unit = {}, topo: (@Composable ColumnScope.() -> Unit)? = null, pe: (@Composable ColumnScope.() -> Unit)? = null, conteudo: LazyListScope.() -> Unit) {
    val rola = rememberLazyListState(); val rolou by remember { derivedStateOf { rola.canScrollBackward } }
    Column(Modifier.fillMaxSize().safeDrawingPadding()) { Cabeca(titulo, volta, acoes); topo?.invoke(this)
        Andamento(ocupado, quanto, rolou)
        LazyColumn(Modifier.weight(1f), rola, contentPadding = PaddingValues(16.dp, 10.dp, 16.dp, 28.dp), verticalArrangement = Arrangement.spacedBy(10.dp), content = conteudo)
        if (pe != null) Column(Modifier.fillMaxWidth().padding(16.dp, 6.dp, 16.dp, 12.dp), Arrangement.spacedBy(8.dp), content = pe) }
}
/** O fio debaixo do cabeçalho. Ocupa sempre a mesma altura: começar a esperar não empurra a tela. */
@Composable fun Andamento(ocupado: Boolean, quanto: Float? = null, risca: Boolean = false) = Box(Modifier.fillMaxWidth().height(4.dp), Alignment.Center) {
    if (ocupado && quanto != null && quanto > 0f) LinearProgressIndicator({ quanto.coerceIn(0f, 1f) }, Modifier.fillMaxWidth()) else if (ocupado) LinearProgressIndicator(Modifier.fillMaxWidth()) else if (risca) HorizontalDivider() }

/** Como as coisas estão, antes de qualquer detalhe. Com `quanto`, o ícone fica dentro de um anel. */
@Composable fun Resumo(icone: ImageVector, titulo: String, dito: String = "", cor: Color = cores.azul, quanto: Float? = null, noAnel: String = "", baixo: (@Composable ColumnScope.() -> Unit)? = null) =
    Column(Modifier.fillMaxWidth().chega().clip(RoundedCornerShape(24.dp)).background(cor.copy(alpha = 0.10f)).padding(18.dp), Arrangement.spacedBy(16.dp)) {
        Row(verticalAlignment = Alignment.CenterVertically) {
            if (quanto != null) Aro(quanto, cor, 64.dp, 6.dp) { if (noAnel.isNotEmpty()) Text(noAnel, fontSize = 15.sp, fontWeight = FontWeight.SemiBold) else Icone(icone, cor, 24.dp) } else Placa(icone, cor, 52.dp)
            Column(Modifier.weight(1f).padding(start = 16.dp), Arrangement.spacedBy(2.dp)) { Text(titulo, fontSize = 19.sp, lineHeight = 25.sp, fontWeight = FontWeight.SemiBold); if (dito.isNotEmpty()) Text(dito, fontSize = 14.sp, lineHeight = 20.sp, color = cores.fraco) } }
        baixo?.invoke(this) }

/** Não há nada ainda: o que aparece aqui, e como começar. */
@Composable fun Vazio(icone: ImageVector, titulo: String, dito: String = "", baixo: @Composable ColumnScope.() -> Unit = {}) = Column(Modifier.fillMaxWidth().chega().padding(20.dp, 36.dp, 20.dp, 20.dp), Arrangement.spacedBy(8.dp), Alignment.CenterHorizontally) {
    Placa(icone, cores.fraco, 64.dp); Spacer(Modifier.height(6.dp)); Text(titulo, fontSize = 18.sp, lineHeight = 24.sp, fontWeight = FontWeight.SemiBold, textAlign = TextAlign.Center)
    if (dito.isNotEmpty()) Text(dito, fontSize = 15.sp, lineHeight = 22.sp, color = cores.fraco, textAlign = TextAlign.Center); baixo() }

/** O quadradinho que dá rosto a uma linha: um ícone, ou a primeira letra do nome. */
@Composable fun Placa(icone: ImageVector, cor: Color, tamanho: Dp = 44.dp) = Box(Modifier.size(tamanho).background(cor.copy(alpha = 0.14f), RoundedCornerShape(tamanho * 0.32f)), Alignment.Center) { Icone(icone, cor, tamanho * 0.5f) }
@Composable fun Placa(nome: String, tamanho: Dp = 44.dp, cor: Color = corDo(nome)) = Box(Modifier.size(tamanho).background(cor.copy(alpha = 0.14f), RoundedCornerShape(tamanho * 0.32f)), Alignment.Center) {
    Text(nome.firstOrNull { it.isLetterOrDigit() }?.uppercase() ?: "·", fontSize = (tamanho.value * 0.42f).sp, fontWeight = FontWeight.SemiBold, color = cor) }
/** A mesma cor sempre para o mesmo nome. Os que aparecem lado a lado e começam com a mesma letra têm a sua escolhida. */
@Composable fun corDo(nome: String): Color { val c = cores; when (nome) { "Claude", "Claude Code", "Anthropic" -> return c.numero; "ChatGPT", "Codex" -> return c.bom; "Gemini CLI", "OpenRouter" -> return c.palavra; "GitHub" -> return c.azul }; return listOf(c.azul, c.palavra, c.bom, c.numero, c.classe)[Math.floorMod(nome.lowercase().hashCode(), 5)] }

/** Um estado, em uma ou duas palavras. O fundo é bem claro porque a letra é pequena: mais forte que isto, o laranja e o roxo ficam abaixo de 4,5 de contraste sobre um cartão. */
@Composable fun Selo(texto: String, cor: Color = cores.azul) = Text(texto, Modifier.background(cor.copy(alpha = 0.08f), CircleShape).padding(10.dp, 4.dp), fontSize = 12.sp, lineHeight = 16.sp, fontWeight = FontWeight.Medium, color = cor, maxLines = 1, overflow = TextOverflow.Ellipsis)

/** Algo que merece ser lido antes de seguir. */
@Composable fun Alerta(texto: String, cor: Color = cores.ruim) = Row(Modifier.fillMaxWidth().clip(RoundedCornerShape(18.dp)).background(cor.copy(alpha = 0.10f)).padding(14.dp), Arrangement.spacedBy(12.dp)) { Icone(Icones.erro, cor, 20.dp); Text(texto, Modifier.weight(1f), fontSize = 15.sp, lineHeight = 21.sp, color = cores.texto) }

/** Uma linha de cartão com rosto, nome, o que se sabe dela e o que dá para fazer. */
@Composable fun Linha(placa: @Composable () -> Unit, titulo: String, dito: String = "", corDoDito: Color = cores.fraco, linhas: Int = 2, aoTocar: (() -> Unit)? = null, fim: @Composable RowScope.() -> Unit = {}) =
    Row(Modifier.fillMaxWidth().then(if (aoTocar != null) Modifier.clickable(onClick = aoTocar).aperta(0.985f) else Modifier).heightIn(min = 68.dp).padding(14.dp, 11.dp, 10.dp, 11.dp), verticalAlignment = Alignment.CenterVertically) { placa()
        Column(Modifier.weight(1f).padding(horizontal = 14.dp)) { Text(titulo, fontSize = 16.sp, lineHeight = 22.sp, fontWeight = FontWeight.Medium, maxLines = 1, overflow = TextOverflow.Ellipsis); if (dito.isNotEmpty()) Text(dito, fontSize = 14.sp, lineHeight = 19.sp, color = corDoDito, maxLines = linhas, overflow = TextOverflow.Ellipsis) }
        fim() }

/** Uma escolha numa fileira que rola. */
@Composable fun Ficha(texto: String, escolhida: Boolean, icone: ImageVector? = null, toca: () -> Unit) { val v = segue(if (escolhida) 1f else 0f, Molas.EFEITO); val cheia = cores.azul; val vazia = cores.caixa
    Row(Modifier.aperta(0.94f).clip(CircleShape).drawBehind { drawRect(vazia); drawRect(cheia, alpha = v.valor.coerceIn(0f, 1f)) }.selectable(escolhida, role = Role.Tab, onClick = toca).heightIn(min = 44.dp).padding(horizontal = 16.dp), Arrangement.spacedBy(8.dp), Alignment.CenterVertically) {
        val cor = if (escolhida) cores.noAzul else cores.texto; if (icone != null) Icone(icone, cor, 18.dp); Text(texto, fontSize = 14.sp, fontWeight = FontWeight.Medium, color = cor, maxLines = 1) } }
@Composable fun Fichas(modifier: Modifier = Modifier, l: @Composable RowScope.() -> Unit) = Row(modifier.fillMaxWidth().horizontalScroll(rememberScrollState()).padding(16.dp, 4.dp), Arrangement.spacedBy(8.dp), content = l)

/** Onde se escreve. O fundo mostra onde tocar mesmo vazio. */
@Suppress("DEPRECATION") @Composable fun Campo(texto: String, muda: (String) -> Unit, rotulo: String, modifier: Modifier = Modifier, exemplo: String = "", segredo: Boolean = false, linhas: Int = 1, teclas: KeyboardOptions = KeyboardOptions.Default, pronto: KeyboardActions = KeyboardActions.Default) =
    OutlinedTextField(texto, muda, modifier.fillMaxWidth(), label = { Text(rotulo) }, placeholder = if (exemplo.isEmpty()) null else ({ Text(exemplo) }), singleLine = linhas == 1, minLines = linhas, shape = RoundedCornerShape(16.dp), visualTransformation = if (segredo) PasswordVisualTransformation() else VisualTransformation.None, keyboardOptions = teclas, keyboardActions = pronto,
        colors = OutlinedTextFieldDefaults.colors(unfocusedContainerColor = cores.fundo, focusedContainerColor = cores.fundo, unfocusedBorderColor = cores.linha))

/** O nome de uma parte da tela, com o que se pode fazer nela. */
@Composable fun Parte(titulo: String, fim: (@Composable () -> Unit)? = null) = Row(Modifier.fillMaxWidth().padding(start = 4.dp, top = 10.dp).heightIn(min = 28.dp), verticalAlignment = Alignment.CenterVertically) { Text(titulo, Modifier.weight(1f), fontSize = 14.sp, lineHeight = 20.sp, fontWeight = FontWeight.Medium, color = cores.fraco); fim?.invoke() }
@Composable fun Nota(texto: String) = Text(texto, Modifier.padding(4.dp, 2.dp), fontSize = 14.sp, lineHeight = 20.sp, color = cores.fraco)

/** Três barras que dançam enquanto algo toca. Com a tela fechada ou a música parada, nada se move. */
@Composable fun Ondas(tocando: Boolean, cor: Color, tamanho: Dp = 20.dp) { val l = List(3) { rememberVivo(0.3f, Mola3, 0.02f) }; val dono = LocalLifecycleOwner.current
    LaunchedEffect(tocando) { if (!tocando) { l.forEach { it.vai(0.25f) }; return@LaunchedEffect }; dono.repeatOnLifecycle(Lifecycle.State.STARTED) { while (true) { for (v in l) v.vai(0.25f + Math.random().toFloat() * 0.75f); delay(260) } } }
    Box(Modifier.size(tamanho).drawBehind { val w = size.width / 5; l.forEachIndexed { i, v -> val h = size.height * v.valor.coerceIn(0.1f, 1f); drawRoundRect(cor, Offset(w * 2 * i, size.height - h), Size(w, h), CornerRadius(w / 2)) } }) }
private val Mola3 = dev.newcodex.nucleo.Mola(0.8, 260.0)
