package dev.newcodex.app

import android.content.ClipData
import android.content.Context
import android.widget.Toast
import androidx.compose.foundation.background
import androidx.compose.foundation.clickable
import androidx.compose.foundation.horizontalScroll
import androidx.compose.foundation.layout.*
import androidx.compose.foundation.lazy.LazyColumn
import androidx.compose.foundation.lazy.items
import androidx.compose.foundation.rememberScrollState
import androidx.compose.foundation.shape.CircleShape
import androidx.compose.foundation.shape.RoundedCornerShape
import androidx.compose.material3.*
import androidx.compose.runtime.*
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.draw.clip
import androidx.compose.ui.platform.LocalContext
import androidx.compose.ui.res.stringResource
import androidx.compose.ui.text.font.FontWeight
import androidx.compose.ui.text.style.TextOverflow
import androidx.compose.ui.unit.dp
import androidx.compose.ui.unit.sp
import dev.newcodex.nucleo.*
import kotlinx.coroutines.Dispatchers
import kotlinx.coroutines.launch
import kotlinx.coroutines.withContext

fun mil(n: Int) = if (n < 1000) "$n" else if (n < 100_000) String.format(java.util.Locale.getDefault(), "%.1fk", n / 1000.0) else if (n < 1_000_000) "${n / 1000}k" else String.format(java.util.Locale.getDefault(), "%.1fM", n / 1e6)

/** O que a pessoa provavelmente vai pedir. Tocar põe na caixa, para ela mudar antes de enviar. */
@Composable fun Sugestoes(m: Motor) = Row(Modifier.fillMaxWidth().horizontalScroll(rememberScrollState()).padding(12.dp, 4.dp), Arrangement.spacedBy(8.dp)) {
    for (t in m.sugestoes) Row(Modifier.widthIn(max = 300.dp).clip(RoundedCornerShape(16.dp)).background(cores.caixa).clickable { m.rascunho = t; m.sugestoes = emptyList(); m.foco++ }.heightIn(min = 44.dp).padding(14.dp, 8.dp), verticalAlignment = Alignment.CenterVertically) { Text(t, fontSize = 14.sp, lineHeight = 19.sp, maxLines = 2, overflow = TextOverflow.Ellipsis) }
}

/** "@" no fim do texto procura um arquivo do projeto pelo nome e põe o caminho dele no pedido. */
@Composable fun Citaveis(m: Motor, texto: String, muda: (String) -> Unit) {
    val i = texto.lastIndexOf('@'); if (i < 0 || m.projeto == NOVO || (i > 0 && !texto[i - 1].isWhitespace()) || texto.substring(i).any { it.isWhitespace() }) return
    val app = LocalContext.current.app; val busca = texto.substring(i + 1).lowercase()
    val todos by produceState(emptyList<String>(), m) { value = withContext(Dispatchers.IO) { runCatching { Arvore.arquivos(app.pastaDe(m.projeto).canonicalFile) }.getOrDefault(emptyList()) } }
    val l = remember(todos, busca) { todos.filter { busca in it.lowercase() }.sortedWith(compareBy<String> { !it.substringAfterLast('/').lowercase().startsWith(busca) }.thenBy { busca !in it.substringAfterLast('/').lowercase() }.thenBy { it.length }).take(20) }
    if (l.isNotEmpty()) LazyColumn(Modifier.fillMaxWidth().heightIn(max = 240.dp)) { items(l, key = { it }) { f -> Row(Modifier.fillMaxWidth().clickable { muda(texto.take(i) + "`$f` ") }.heightIn(min = 44.dp).padding(horizontal = 20.dp), verticalAlignment = Alignment.CenterVertically) {
        Icone(Icones.pasta, cores.fraco, 18.dp); Text(f.substringAfterLast('/'), Modifier.padding(start = 12.dp), fontSize = 15.sp, maxLines = 1); Text(f.substringBeforeLast('/', ""), Modifier.weight(1f).padding(start = 8.dp), fontSize = 13.sp, color = cores.fraco, maxLines = 1, overflow = TextOverflow.StartEllipsis) } } }
}

fun copia(c: Context, m: Motor) { val t = m.ultimaResposta ?: return; c.getSystemService(android.content.ClipboardManager::class.java).setPrimaryClip(ClipData.newPlainText("", t)); Toast.makeText(c, R.string.md_copiado, Toast.LENGTH_SHORT).show() }
fun leva(c: Context, m: Motor) { val app = c.app; if (m.blocos.isEmpty()) return
    app.escopo.launch { val f = withContext(Dispatchers.IO) { val t = app.estante.titulo(m.projeto, m.conversa) ?: app.nomeDe(m.projeto); val texto = withContext(Dispatchers.Main) { m.emMarkdown(t) }; app.cacheDir.resolve("enviar").apply { mkdirs() }.resolve(Estante.pastaPara(t) + ".md").apply { writeText(texto) } }; envia(app, listOf(f))?.let(c::startActivity) } }

/** Quanto do contexto está em uso e com o quê, e o que fica quando a conversa for resumida. */
@OptIn(ExperimentalMaterial3Api::class, ExperimentalLayoutApi::class) @Composable fun FolhaDoContexto(m: Motor, fecha: () -> Unit) {
    val app = LocalContext.current.app; val janela = app.modelo?.contexto ?: 0
    val dados by produceState<Triple<Peso, List<Peca>, Int>?>(null, m.trabalhando, app.limiteDeContexto) { value = withContext(Dispatchers.Default) { m.pesos()?.let { Triple(it, m.pecas().take(200), m.cabemPecas()) } } }
    m.memoriaDele?.let { (usados, cabe) -> ModalBottomSheet(fecha, sheetState = rememberModalBottomSheetState(skipPartiallyExpanded = true), containerColor = cores.fundo) { Column(Modifier.padding(20.dp, 0.dp, 20.dp, 24.dp), Arrangement.spacedBy(12.dp)) {
        Text(stringResource(R.string.x_contexto), fontSize = 20.sp, fontWeight = FontWeight.SemiBold); Text(stringResource(R.string.x_em_uso, mil(usados), mil(cabe)), fontSize = 14.sp, color = cores.fraco)
        Box(Modifier.fillMaxWidth().height(12.dp).clip(CircleShape).background(cores.caixa)) { Box(Modifier.fillMaxHeight().fillMaxWidth((usados.toFloat() / cabe).coerceIn(0f, 1f)).background(cores.azul)) }
        Text(stringResource(R.string.a_contexto, app.modelo?.agente?.nome.orEmpty()), fontSize = 14.sp, lineHeight = 20.sp, color = cores.fraco)
        if (m.comandosDele.any { it.nome == "compact" }) Cheio(stringResource(R.string.x_resumir), !m.trabalhando, Modifier.fillMaxWidth()) { m.compacta(); fecha() }
    } }; return }
    val marcadas = remember { mutableStateListOf<Peca>() }; var foco by remember { mutableStateOf("") }; val soma = marcadas.sumOf { it.tokens }
    ModalBottomSheet(fecha, sheetState = rememberModalBottomSheetState(skipPartiallyExpanded = true), containerColor = cores.fundo) { val (p, pecas, cabe) = dados ?: run { Box(Modifier.fillMaxWidth().height(200.dp), Alignment.Center) { if (app.modelo != null) CircularProgressIndicator() }; return@ModalBottomSheet }
        val partes = listOf(Triple(R.string.x_p_ferramentas, p.ferramentas, cores.azul), Triple(R.string.x_p_respostas, p.respostas, cores.bom), Triple(R.string.x_p_seus, p.seus, cores.palavra), Triple(R.string.x_p_instrucoes, p.instrucoes, cores.numero), Triple(R.string.x_p_outros, p.outros, cores.classe)).filter { it.second > 0 }; val total = partes.sumOf { it.second }
        LazyColumn(Modifier.weight(1f, false), contentPadding = PaddingValues(16.dp, 0.dp, 16.dp, 12.dp), verticalArrangement = Arrangement.spacedBy(8.dp)) {
            item { Text(stringResource(R.string.x_contexto), Modifier.padding(4.dp, 0.dp), fontSize = 20.sp, fontWeight = FontWeight.SemiBold); Text(stringResource(R.string.x_em_uso, mil(total), mil(p.limite)), Modifier.padding(4.dp, 4.dp), fontSize = 14.sp, color = cores.fraco) }
            item { Row(Modifier.fillMaxWidth().height(12.dp).clip(CircleShape).background(cores.caixa)) { for ((_, n, cor) in partes) Box(Modifier.fillMaxHeight().weight(maxOf(n.toFloat(), 1f)).background(cor)); val resta = (p.limite - total).toFloat(); if (resta > 0) Spacer(Modifier.weight(resta)) } }
            item { FlowRow(Modifier.padding(horizontal = 4.dp), Arrangement.spacedBy(16.dp), Arrangement.spacedBy(6.dp)) { for ((t, n, cor) in partes) Row(verticalAlignment = Alignment.CenterVertically) { Box(Modifier.size(9.dp).background(cor, CircleShape)); Text(stringResource(t), Modifier.padding(start = 6.dp), fontSize = 13.sp); Text(mil(n), Modifier.padding(start = 6.dp), fontSize = 13.sp, color = cores.fraco) } } }
            item { Secao(R.string.x_resumir_em); FlowRow(horizontalArrangement = Arrangement.spacedBy(8.dp)) { for (n in listOf<Int?>(null, 100_000, 200_000, 400_000).filter { it == null || it < janela * 0.9 }) FilterChip(app.limiteDeContexto == n, { app.limita(contexto = n) }, { Text(if (n == null) stringResource(R.string.x_quando_encher) else mil(n)) }) } }
            if (pecas.isNotEmpty()) item { Secao(R.string.x_ficar); Text(stringResource(R.string.x_ficar_d), Modifier.padding(horizontal = 4.dp), fontSize = 14.sp, lineHeight = 20.sp, color = cores.fraco) }
            items(pecas) { x -> val sim = x in marcadas; Row(Modifier.fillMaxWidth().clip(RoundedCornerShape(12.dp)).clickable { if (!marcadas.remove(x)) marcadas += x }.heightIn(min = 52.dp).padding(4.dp, 6.dp), verticalAlignment = Alignment.CenterVertically) { Checkbox(sim, null); Column(Modifier.weight(1f).padding(horizontal = 12.dp)) { Text(if (x.nome == null) stringResource(R.string.x_resposta_dele) else "${verbo(app, x.nome!!)} ${alvo(x.nome!!, x.args).replace('\n', ' ')}", fontSize = 15.sp, maxLines = 1, overflow = TextOverflow.Ellipsis); Text(x.texto.replace('\n', ' ').take(160), fontSize = 13.sp, color = cores.fraco, maxLines = 1, overflow = TextOverflow.Ellipsis) }; Text(mil(x.tokens), fontSize = 13.sp, color = cores.fraco) } }
        }
        Column(Modifier.padding(16.dp, 4.dp, 16.dp, 16.dp), Arrangement.spacedBy(10.dp)) {
            OutlinedTextField(foco, { foco = it }, Modifier.fillMaxWidth(), label = { Text(stringResource(R.string.x_foco)) }, singleLine = true)
            if (soma > cabe) Text(stringResource(R.string.x_nao_cabe, mil(soma), mil(cabe)), fontSize = 14.sp, color = cores.ruim)
            Cheio(if (marcadas.isEmpty()) stringResource(R.string.x_resumir) else stringResource(R.string.x_resumir_com, marcadas.size, mil(soma)), !m.trabalhando && soma <= cabe && m.blocos.isNotEmpty(), Modifier.fillMaxWidth()) { m.compacta(foco.trim().ifEmpty { null }, marcadas.toList()); fecha() }
        }
    }
}
