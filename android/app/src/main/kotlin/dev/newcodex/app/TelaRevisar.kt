package dev.newcodex.app

import androidx.activity.compose.BackHandler
import androidx.compose.foundation.background
import androidx.compose.foundation.clickable
import androidx.compose.foundation.layout.*
import androidx.compose.foundation.lazy.LazyColumn
import androidx.compose.foundation.lazy.LazyRow
import androidx.compose.foundation.lazy.rememberLazyListState
import androidx.compose.foundation.selection.selectable
import androidx.compose.foundation.shape.CircleShape
import androidx.compose.ui.draw.clip
import androidx.compose.ui.semantics.Role
import androidx.compose.foundation.lazy.itemsIndexed
import androidx.compose.material3.*
import androidx.compose.runtime.*
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.graphics.Color
import androidx.compose.ui.platform.LocalContext
import androidx.compose.ui.res.stringResource
import androidx.compose.ui.text.font.FontWeight
import androidx.compose.ui.text.style.TextAlign
import androidx.compose.ui.text.style.TextOverflow
import androidx.compose.ui.unit.dp
import androidx.compose.ui.unit.sp
import dev.newcodex.nucleo.Realce

@Composable fun TelaRevisar(m: Motor, volta: () -> Unit) {
    val c = LocalContext.current; val l = m.mudancas
    var qual by remember { mutableIntStateOf(0) }; var certeza by remember { mutableStateOf(false) }; var tocada by remember { mutableStateOf<Int?>(null) }
    BackHandler(qual > 0) { qual-- }
    val x = l.getOrNull(qual) ?: run { LaunchedEffect(Unit) { volta() }; return }
    Column(Modifier.fillMaxSize().safeDrawingPadding()) {
        Row(Modifier.fillMaxWidth().height(64.dp).padding(horizontal = 8.dp), verticalAlignment = Alignment.CenterVertically) {
            IconButton(volta) { Icone(Icones.volta, dito = stringResource(R.string.voltar)) }
            Column(Modifier.weight(1f).padding(start = 4.dp)) { Text(x.arquivo, fontSize = 17.sp, lineHeight = 22.sp, fontWeight = FontWeight.SemiBold, maxLines = 1, overflow = TextOverflow.StartEllipsis); Text(stringResource(R.string.de_arquivos, qual + 1, l.size), fontSize = 13.sp, lineHeight = 18.sp, color = cores.fraco) }
            Text("+${x.mais}", color = cores.bom, fontSize = 15.sp); Text(" −${x.menos}", Modifier.padding(end = 12.dp), color = cores.ruim, fontSize = 15.sp)
        }
        // Todos os arquivos à vista, para ir direto a qualquer um.
        if (l.size > 1) { val rola = rememberLazyListState(); LaunchedEffect(qual) { rola.animateScrollToItem(maxOf(0, qual - 1)) }
            LazyRow(Modifier.fillMaxWidth().padding(bottom = 8.dp), rola, contentPadding = PaddingValues(horizontal = 16.dp), horizontalArrangement = Arrangement.spacedBy(8.dp)) { itemsIndexed(l) { i, d -> val sim = i == qual
                Row(Modifier.aperta(0.95f).clip(CircleShape).background(if (sim) cores.azul else cores.caixa).selectable(sim, role = Role.Tab) { qual = i }.heightIn(min = 40.dp).padding(horizontal = 14.dp), Arrangement.spacedBy(8.dp), Alignment.CenterVertically) { Text(d.arquivo.substringAfterLast('/'), fontSize = 14.sp, color = if (sim) cores.noAzul else cores.texto, maxLines = 1); Text("+${d.mais} −${d.menos}", fontSize = 12.sp, color = if (sim) cores.noAzul.copy(alpha = 0.8f) else cores.fraco, maxLines = 1) } } } }
        HorizontalDivider()
        Troca(qual, { it }, Modifier.weight(1f).fillMaxWidth()) { vez -> val x = l.getOrNull(vez) ?: return@Troca
        if (x.linhas.isEmpty()) Box(Modifier.fillMaxSize(), Alignment.Center) { Text(stringResource(R.string.binario), color = cores.fraco) }
        // As linhas quebram em vez de rolar de lado: no celular, ler vale mais que ver a coluna.
        else { val cs = cores; val pintadas by produceState<List<androidx.compose.ui.text.AnnotatedString>?>(null, x, cs) { value = kotlinx.coroutines.withContext(kotlinx.coroutines.Dispatchers.Default) { val f = Realce.doDiff(x.linhas, x.arquivo); x.linhas.mapIndexed { i, d -> pinta(d.texto, f[i], cs) } } }
            LazyColumn(Modifier.fillMaxSize(), contentPadding = PaddingValues(vertical = 8.dp)) { itemsIndexed(x.linhas) { i, d ->
            val (fundo, cor) = when (d.tipo) { '+' -> cores.fundoBom to cores.bom; '-' -> cores.fundoRuim to cores.ruim; else -> Color.Transparent to cores.fraco }
            Row(Modifier.fillMaxWidth().background(fundo).clickable(d.tipo != '…') { if (d.tipo == ' ' || m.trabalhando) { Principal.rascunho = c.getString(R.string.na_linha, x.arquivo, d.numero); volta() } else tocada = i }.padding(end = 12.dp, top = 2.dp, bottom = 2.dp)) {
                Text(if (d.numero > 0) "${d.numero}" else "", Modifier.width(44.dp), style = Mono.copy(fontSize = 12.sp), color = cores.fraco, textAlign = TextAlign.End)
                Text(if (d.tipo == '-') "−" else d.tipo.toString(), Modifier.width(22.dp), style = Mono, color = cor, textAlign = TextAlign.Center); Text(pintadas?.get(i) ?: androidx.compose.ui.text.AnnotatedString(d.texto), style = Mono)
            }
        } } } }
        HorizontalDivider()
        Column(Modifier.padding(16.dp, 12.dp, 16.dp, 12.dp), Arrangement.spacedBy(12.dp)) {
            Text(stringResource(R.string.toque_linha), fontSize = 14.sp, lineHeight = 20.sp, color = cores.fraco)
            Row(horizontalArrangement = Arrangement.spacedBy(12.dp)) {
                Borda(stringResource(R.string.desfazer), !m.trabalhando, Modifier.weight(1f)) { certeza = true }
                if (qual < l.size - 1) Cheio(stringResource(R.string.proximo), true, Modifier.weight(1f)) { qual++ } else Cheio(stringResource(R.string.concluir), true, Modifier.weight(1f)) { volta() }
            }
        }
    }
    tocada?.let { i -> Caixinha({ tocada = null }, {}, title = { Text(stringResource(R.string.k_rec_titulo), fontSize = 18.sp) }, text = { Column {
        for ((t, faz) in listOf<Pair<Int, () -> Unit>>(R.string.pedir_mudanca to { Principal.rascunho = c.getString(R.string.na_linha, x.arquivo, x.linhas[i].numero); volta() }, R.string.k_rec_trecho to { m.recusa(x, i) }, R.string.k_rec_arquivo to { m.recusa(x, null) }))
            TextButton({ tocada = null; faz() }, Modifier.fillMaxWidth()) { Text(stringResource(t), Modifier.fillMaxWidth(), fontSize = 16.sp) } } }) }
    if (certeza) Certeza(stringResource(R.string.desfazer_certeza), stringResource(R.string.desfazer), { certeza = false }) { certeza = false; m.desfaz(); volta() }
}
