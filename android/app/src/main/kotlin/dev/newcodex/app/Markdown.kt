package dev.newcodex.app

import android.content.ClipData
import androidx.compose.foundation.background
import androidx.compose.foundation.border
import androidx.compose.foundation.clickable
import androidx.compose.foundation.horizontalScroll
import androidx.compose.foundation.layout.*
import androidx.compose.foundation.rememberScrollState
import androidx.compose.foundation.shape.RoundedCornerShape
import androidx.compose.foundation.text.selection.DisableSelection
import androidx.compose.foundation.text.selection.SelectionContainer
import androidx.compose.material3.HorizontalDivider
import androidx.compose.material3.Text
import androidx.compose.runtime.*
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.draw.clip
import androidx.compose.ui.draw.drawBehind
import androidx.compose.ui.geometry.Offset
import androidx.compose.ui.geometry.Size
import androidx.compose.ui.graphics.Color
import androidx.compose.ui.graphics.asImageBitmap
import androidx.compose.ui.layout.Layout
import androidx.compose.ui.platform.LocalContext
import androidx.compose.ui.res.stringResource
import androidx.compose.ui.semantics.heading
import androidx.compose.ui.semantics.semantics
import androidx.compose.ui.text.*
import androidx.compose.ui.text.font.FontFamily
import androidx.compose.ui.text.font.FontStyle
import androidx.compose.ui.text.font.FontWeight
import androidx.compose.ui.text.style.BaselineShift
import androidx.compose.ui.text.style.TextAlign
import androidx.compose.ui.text.style.TextDecoration
import androidx.compose.ui.unit.Constraints
import androidx.compose.ui.unit.dp
import androidx.compose.ui.unit.sp
import dev.newcodex.nucleo.*
import java.io.File
import kotlinx.coroutines.Dispatchers
import kotlinx.coroutines.delay
import kotlinx.coroutines.withContext

val Mono = TextStyle(fontFamily = FontFamily.Monospace, fontSize = 14.sp, lineHeight = 21.sp)
val Corpo = TextStyle(fontSize = 16.sp, lineHeight = 24.sp)

/** O projeto aberto, para o texto apontar para ele: um caminho que existe abre o arquivo, e uma imagem dele aparece. */
class Projeteiro(private val raiz: File, val abre: (File) -> Unit) {
    private val topo by lazy { raiz.canonicalFile }; private val achados = java.util.concurrent.ConcurrentHashMap<String, java.util.Optional<File>>()
    /** O que já se sabe. Quem procura no disco é `resolve`, uma vez por caminho: a mesma resposta é redesenhada muitas vezes enquanto chega. */
    fun acha(t: String): File? = achados[t]?.orElse(null)
    /** Usa o disco. true: apareceu algum arquivo. */
    fun resolve(l: List<String>): Boolean = l.filter { !achados.containsKey(it) }.map { t -> procura(t).also { achados[t] = java.util.Optional.ofNullable(it) } }.any { it != null }
    private fun procura(t: String): File? {
        if (t.length !in 2..300 || ' ' in t && '/' !in t || t.any { it in "\n*?<>|" } || !(('.' in t) || ('/' in t))) return null
        val p = t.removePrefix("./").replace(Regex("(:\\d+(-\\d+)?(:\\d+)?|#L\\d+.*)$"), "") // src/a.js:42
        return runCatching { raiz.resolve(p).canonicalFile.takeIf { it.isFile && it.toPath().startsWith(topo.toPath()) } }.getOrNull()
    }
}
val LocalProjeteiro = staticCompositionLocalOf<Projeteiro?> { null }

/** `chegando`: o texto ainda está sendo escrito. */
@Composable fun Markdown(texto: String, modifier: Modifier = Modifier, chegando: Boolean = false) {
    val leitor = remember { Marcacao() }
    val blocos = remember(texto, chegando) { leitor.le(texto, chegando) }
    SelectionContainer(modifier) { Blocos(blocos) }
}

@Composable private fun Blocos(l: List<Marca>, folga: Int = 12) = Column(verticalArrangement = Arrangement.spacedBy(folga.dp)) { for (b in l) Bloco(b) }

/** Um bloco igual ao de antes é o mesmo objeto, e o Compose o pula: só o que está chegando é redesenhado. */
@Composable private fun Bloco(b: Marca) { when (b) {
    is Marca.Paragrafo -> { val so = b.t.singleOrNull() as? Trecho.Imagem; if (so != null) Figura(so) else Linha(b.t) }
    is Marca.Titulo -> Linha(b.t, when (b.nivel) { 1 -> Corpo.copy(fontSize = 22.sp, lineHeight = 29.sp); 2 -> Corpo.copy(fontSize = 19.sp, lineHeight = 26.sp); 3 -> Corpo.copy(fontSize = 17.sp); else -> Corpo }.copy(fontWeight = FontWeight.SemiBold), Modifier.padding(top = if (b.nivel <= 2) 8.dp else 4.dp).semantics { heading() })
    is Marca.Codigo -> CaixaDeCodigo(b)
    is Marca.Lista -> Lista(b)
    is Marca.Citacao -> Citacao(b)
    is Marca.Tabela -> Tabela(b)
    is Marca.Detalhes -> { var aberto by remember { mutableStateOf(false) }
        Column { DisableSelection { Row(Modifier.fillMaxWidth().clickable { aberto = !aberto }.heightIn(min = 44.dp), verticalAlignment = Alignment.CenterVertically) { Text(if (aberto) "▾" else "▸", Modifier.width(24.dp), color = cores.azul); Linha(b.resumo.ifEmpty { listOf(Trecho.Texto(stringResource(R.string.md_detalhes))) }, Corpo.copy(fontWeight = FontWeight.Medium)) } }
            if (aberto) Box(Modifier.padding(start = 24.dp, bottom = 4.dp)) { Blocos(b.blocos) } } }
    is Marca.Rodape -> Row { Text("${b.nome}.", Modifier.widthIn(min = 24.dp), style = Corpo.copy(fontSize = 14.sp), color = cores.fraco); Blocos(b.blocos) }
    Marca.Regua -> HorizontalDivider(Modifier.padding(vertical = 4.dp))
} }

@Composable private fun Linha(l: List<Trecho>, estilo: TextStyle = Corpo, modifier: Modifier = Modifier, alinha: TextAlign = TextAlign.Unspecified) {
    val c = cores; val p = LocalProjeteiro.current
    val vez by produceState(0, l, p) { if (p != null) { val q = caminhos(l); if (q.isNotEmpty() && withContext(Dispatchers.IO) { p.resolve(q) }) value++ } }
    Text(remember(l, c, p, vez) { rico(l, c, p) }, modifier, style = estilo, textAlign = alinha)
}

/** O que no texto pode ser um arquivo do projeto. */
private fun caminhos(l: List<Trecho>): List<String> = l.flatMap { t -> when (t) { is Trecho.Codigo -> listOf(t.t); is Trecho.Imagem -> listOf(t.url); is Trecho.Forte -> caminhos(t.filhos); is Trecho.Enfase -> caminhos(t.filhos); is Trecho.Riscado -> caminhos(t.filhos); is Trecho.Link -> caminhos(t.filhos); else -> emptyList() } }

private fun rico(l: List<Trecho>, c: Cores, p: Projeteiro?): AnnotatedString = buildAnnotatedString {
    fun poe(l: List<Trecho>) { for (t in l) when (t) {
        is Trecho.Texto -> append(t.t)
        is Trecho.Codigo -> { val f = p?.acha(t.t); val e = SpanStyle(fontFamily = FontFamily.Monospace, fontSize = 0.9.em(), background = c.caixa)
            if (f != null) withLink(LinkAnnotation.Clickable("arquivo", TextLinkStyles(e.copy(color = c.azul))) { p.abre(f) }) { append(t.t) } else withStyle(e) { append(t.t) } }
        is Trecho.Forte -> withStyle(SpanStyle(fontWeight = FontWeight.SemiBold)) { poe(t.filhos) }
        is Trecho.Enfase -> withStyle(SpanStyle(fontStyle = FontStyle.Italic)) { poe(t.filhos) }
        is Trecho.Riscado -> withStyle(SpanStyle(textDecoration = TextDecoration.LineThrough, color = c.fraco)) { poe(t.filhos) }
        is Trecho.Link -> withLink(LinkAnnotation.Url(t.url, TextLinkStyles(SpanStyle(color = c.azul)))) { poe(t.filhos) }
        is Trecho.Imagem -> { val f = p?.acha(t.url); val nome = t.alt.ifBlank { t.url }; if (f != null) withLink(LinkAnnotation.Clickable("imagem", TextLinkStyles(SpanStyle(color = c.azul))) { p.abre(f) }) { append(nome) } else if (t.url.startsWith("https://")) withLink(LinkAnnotation.Url(t.url, TextLinkStyles(SpanStyle(color = c.azul)))) { append(nome) } else append(nome) }
        is Trecho.Nota -> withStyle(SpanStyle(baselineShift = BaselineShift.Superscript, fontSize = 0.75.em(), color = c.azul)) { append(t.nome) }
    } }
    poe(l)
}
private fun Double.em() = androidx.compose.ui.unit.TextUnit(toFloat(), androidx.compose.ui.unit.TextUnitType.Em)

@Composable private fun Lista(b: Marca.Lista) {
    val maior = b.inicio?.let { "${it + b.itens.size - 1}.".length } ?: 1
    Column(verticalArrangement = Arrangement.spacedBy(if (b.solta) 10.dp else 6.dp)) { b.itens.forEachIndexed { i, x -> Row {
        Box(Modifier.width(if (b.inicio != null) (8 + maior * 9).dp else 20.dp)) {
            when (x.feito) {
                null -> Text(if (b.inicio != null) "${b.inicio!! + i}." else "•", style = Corpo, color = cores.fraco)
                true -> Icone(Icones.ok, cores.bom, 18.dp, stringResource(R.string.md_feito)); false -> Box(Modifier.padding(top = 5.dp).size(14.dp).border(1.5.dp, cores.fraco, RoundedCornerShape(4.dp)))
            }
        }
        Box(Modifier.weight(1f).padding(start = if (x.feito != null) 4.dp else 0.dp)) { Blocos(x.blocos, 6) }
    } } }
}

@Composable private fun Citacao(b: Marca.Citacao) {
    val (cor, nome) = when (b.tipo) { "NOTE" -> cores.azul to R.string.md_nota; "TIP" -> cores.bom to R.string.md_dica; "IMPORTANT" -> cores.azul to R.string.md_importante; "WARNING" -> cores.ruim to R.string.md_aviso; "CAUTION" -> cores.ruim to R.string.md_cuidado; else -> cores.linha to null }
    Column(Modifier.fillMaxWidth().drawBehind { drawRoundRect(cor, size = Size(3.dp.toPx(), size.height), cornerRadius = androidx.compose.ui.geometry.CornerRadius(2.dp.toPx())) }.padding(start = 14.dp, top = 2.dp, bottom = 2.dp), Arrangement.spacedBy(4.dp)) {
        if (nome != null) Text(stringResource(nome), fontSize = 14.sp, fontWeight = FontWeight.SemiBold, color = cor)
        Blocos(b.blocos, 8)
    }
}

// ---------- tabela ----------

/**
 * A tabela se ajusta à tela: cada coluna no tamanho natural, se couber; senão, a sobra é dividida pelas que têm mais texto, e elas quebram
 * linha. Só quando nem a palavra mais comprida de cada coluna cabe ela passa a rolar para o lado.
 */
@Composable private fun Tabela(b: Marca.Tabela) {
    val linha = cores.linha; val caixa = cores.caixa; val n = b.cabeca.size
    BoxWithConstraints(Modifier.fillMaxWidth()) {
        val tela = constraints.maxWidth
        var alturas by remember(b) { mutableStateOf(IntArray(0)) }
        Box(Modifier.clip(RoundedCornerShape(12.dp)).border(1.dp, linha, RoundedCornerShape(12.dp)).horizontalScroll(rememberScrollState())) {
            Layout({ (listOf(b.cabeca) + b.linhas).forEachIndexed { i, l -> l.forEachIndexed { k, x -> Box(Modifier.padding(horizontal = 12.dp, vertical = 9.dp)) {
                Linha(x, Corpo.copy(fontSize = 15.sp, lineHeight = 21.sp, fontWeight = if (i == 0) FontWeight.SemiBold else FontWeight.Normal), alinha = when (b.lados[k]) { 0 -> TextAlign.Center; 1 -> TextAlign.End; else -> TextAlign.Start })
            } } } }, Modifier.drawBehind {
                if (alturas.isNotEmpty()) drawRect(caixa, size = Size(size.width, alturas[0].toFloat()))
                var y = 0f; for (i in 0 until alturas.size - 1) { y += alturas[i]; drawLine(linha, Offset(0f, y), Offset(size.width, y), 1.dp.toPx()) }
            }) { m, _ ->
                val teto = 260.dp.roundToPx(); val linhas = m.size / n
                val quer = IntArray(n) { k -> (0 until linhas).maxOf { m[it * n + k].maxIntrinsicWidth(Constraints.Infinity) } }
                val menor = IntArray(n) { k -> minOf(teto, (0 until linhas).maxOf { m[it * n + k].minIntrinsicWidth(Constraints.Infinity) }) }
                val largura = if (quer.sum() <= tela) quer.copyOf().also { it[n - 1] += tela - quer.sum() } else if (menor.sum() <= tela) {
                    // Quem quer pouco leva o que quer; o resto divide a sobra na proporção do que ainda falta.
                    val l = menor.copyOf(); var sobra = tela - l.sum(); val falta = IntArray(n) { quer[it] - l[it] }; val total = falta.sumOf { it.toLong() }.coerceAtLeast(1)
                    for (k in 0 until n) l[k] += (sobra.toLong() * falta[k] / total).toInt()
                    sobra = tela - l.sum(); l[n - 1] += sobra; l
                } else IntArray(n) { minOf(quer[it], maxOf(menor[it], teto)) }
                val p = m.mapIndexed { i, x -> x.measure(Constraints.fixedWidth(largura[i % n])) }
                val h = IntArray(linhas) { l -> (0 until n).maxOf { p[l * n + it].height } }
                if (!h.contentEquals(alturas)) alturas = h
                layout(largura.sum(), h.sum()) { var y = 0; for (l in 0 until linhas) { var x = 0; for (k in 0 until n) { p[l * n + k].place(x, y); x += largura[k] }; y += h[l] } }
            }
        }
    }
}

// ---------- código e imagem ----------

@Composable private fun CaixaDeCodigo(b: Marca.Codigo) {
    val c = cores; val contexto = LocalContext.current; var copiou by remember { mutableStateOf(false) }
    LaunchedEffect(copiou) { if (copiou) { delay(1500); copiou = false } }
    val pintado = colorido(b.t, b.lingua) { Realce.faixas(b.t, b.lingua) }
    Column(Modifier.fillMaxWidth().background(c.caixa, RoundedCornerShape(12.dp))) {
        DisableSelection { Row(Modifier.fillMaxWidth().padding(start = 14.dp, end = 4.dp), verticalAlignment = Alignment.CenterVertically) {
            Text(b.lingua, Modifier.weight(1f), fontSize = 13.sp, color = c.fraco, maxLines = 1)
            Text(stringResource(if (copiou) R.string.md_copiado else R.string.copiar), Modifier.clip(RoundedCornerShape(8.dp)).clickable { contexto.getSystemService(android.content.ClipboardManager::class.java).setPrimaryClip(ClipData.newPlainText("", b.t)); copiou = true }.padding(horizontal = 12.dp, vertical = 10.dp), fontSize = 13.sp, color = if (copiou) c.bom else c.azul)
        } }
        Box(Modifier.fillMaxWidth().horizontalScroll(rememberScrollState()).padding(start = 14.dp, end = 14.dp, bottom = 12.dp)) { Text(pintado, style = Mono, softWrap = false) }
    }
}
/** O texto com as cores do código. */
fun pinta(t: String, f: List<Realce.Faixa>, c: Cores): AnnotatedString = buildAnnotatedString { append(t); for (x in f) if (x.de < t.length) addStyle(when (x.tipo) {
    Realce.Tipo.COMENTARIO -> SpanStyle(color = c.fraco, fontStyle = FontStyle.Italic); Realce.Tipo.TEXTO -> SpanStyle(color = c.bom); Realce.Tipo.NUMERO -> SpanStyle(color = c.numero); Realce.Tipo.PALAVRA -> SpanStyle(color = c.palavra); Realce.Tipo.CLASSE -> SpanStyle(color = c.classe)
    Realce.Tipo.FUNCAO, Realce.Tipo.CHAVE -> SpanStyle(color = c.azul); Realce.Tipo.MAIS -> SpanStyle(background = c.fundoBom); Realce.Tipo.MENOS -> SpanStyle(background = c.fundoRuim) }, x.de, minOf(x.ate, t.length)) }

/** As cores ficam prontas fora da tela; até lá, o texto aparece sem elas. */
@Composable fun colorido(t: String, vararg chaves: Any?, faixas: () -> List<Realce.Faixa>): AnnotatedString { val c = cores
    val r by produceState<Pair<String, AnnotatedString>?>(null, t, c, *chaves) { value = withContext(Dispatchers.Default) { t to pinta(t, faixas(), c) } }
    return r?.takeIf { it.first == t }?.second ?: r?.takeIf { t.startsWith(it.first) }?.let { x -> buildAnnotatedString { append(x.second); append(t.substring(x.first.length)) } } ?: AnnotatedString(t)
}

/** Uma imagem do projeto aparece. Uma da internet é só um link: baixá-la sozinho contaria a quem a hospeda que você leu isto. */
@Composable private fun Figura(i: Trecho.Imagem) {
    val p = LocalProjeteiro.current; val f by produceState<File?>(null, i, p) { value = withContext(Dispatchers.IO) { p?.resolve(listOf(i.url)); p?.acha(i.url) }?.takeIf { it.extension.lowercase() in listOf("png", "jpg", "jpeg", "webp", "gif") } }
    val foto by produceState<androidx.compose.ui.graphics.ImageBitmap?>(null, f) { value = f?.let { withContext(Dispatchers.IO) { runCatching {
        val o = android.graphics.BitmapFactory.Options().apply { inJustDecodeBounds = true }; android.graphics.BitmapFactory.decodeFile(it.path, o); var n = 1; while (maxOf(o.outWidth, o.outHeight) / n > 2000) n *= 2
        android.graphics.BitmapFactory.decodeFile(it.path, android.graphics.BitmapFactory.Options().apply { inSampleSize = n })?.asImageBitmap() }.getOrNull() } } }
    val b = foto
    if (b == null) Linha(listOf(i)) else Column(verticalArrangement = Arrangement.spacedBy(4.dp)) {
        androidx.compose.foundation.Image(b, i.alt, Modifier.heightIn(max = 420.dp).clip(RoundedCornerShape(12.dp)).border(1.dp, cores.linha, RoundedCornerShape(12.dp)).clickable { p!!.abre(f!!) })
        if (i.alt.isNotBlank()) Text(i.alt, fontSize = 13.sp, color = cores.fraco)
    }
}

@Composable fun Caixa(t: String, modifier: Modifier = Modifier) = Caixa(AnnotatedString(t), modifier)
@Composable fun Caixa(t: AnnotatedString, modifier: Modifier = Modifier) = Box(modifier.fillMaxWidth().background(cores.caixa, RoundedCornerShape(12.dp)).horizontalScroll(rememberScrollState()).padding(horizontal = 14.dp, vertical = 12.dp)) { Text(t, style = Mono, softWrap = false) }
