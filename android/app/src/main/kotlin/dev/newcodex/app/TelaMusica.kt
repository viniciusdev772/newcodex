package dev.newcodex.app

import android.content.Context
import android.graphics.Bitmap
import android.graphics.BitmapFactory
import android.net.Uri
import android.util.LruCache
import androidx.activity.compose.BackHandler
import androidx.activity.compose.rememberLauncherForActivityResult
import androidx.activity.result.contract.ActivityResultContracts
import androidx.compose.foundation.Image
import androidx.compose.foundation.background
import androidx.compose.foundation.clickable
import androidx.compose.foundation.horizontalScroll
import androidx.compose.foundation.layout.*
import androidx.compose.foundation.lazy.LazyColumn
import androidx.compose.foundation.lazy.LazyListScope
import androidx.compose.foundation.lazy.itemsIndexed
import androidx.compose.foundation.rememberScrollState
import androidx.compose.foundation.shape.CircleShape
import androidx.compose.foundation.shape.RoundedCornerShape
import androidx.compose.foundation.text.KeyboardActions
import androidx.compose.foundation.text.KeyboardOptions
import androidx.compose.material3.*
import androidx.compose.runtime.*
import androidx.compose.runtime.saveable.rememberSaveable
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.graphics.graphicsLayer
import androidx.compose.ui.draw.clip
import androidx.compose.ui.graphics.asImageBitmap
import androidx.compose.ui.layout.ContentScale
import androidx.compose.ui.platform.LocalContext
import androidx.compose.ui.res.pluralStringResource
import androidx.compose.ui.res.stringResource
import androidx.compose.ui.text.font.FontWeight
import androidx.compose.ui.text.input.ImeAction
import androidx.compose.ui.text.style.TextOverflow
import androidx.compose.ui.unit.Dp
import androidx.compose.ui.unit.dp
import androidx.compose.ui.unit.sp
import dev.newcodex.nucleo.*
import kotlinx.coroutines.CancellationException
import kotlinx.coroutines.Dispatchers
import kotlinx.coroutines.delay
import kotlinx.coroutines.launch
import kotlinx.coroutines.withContext

private enum class DeMusica(val t: Int) { MUSICAS(R.string.mu_musicas), RADIOS(R.string.mu_radios), ALBUNS(R.string.mu_albuns), CELULAR(R.string.mu_celular) }
/** Os nomes que o Audius e as rádios usam. */
private val GENEROS = listOf("Lo-Fi", "Electronic", "Hip-Hop/Rap", "Rock", "Jazz", "Ambient", "Latin", "Pop", "R&B/Soul", "Metal")
private val DE_RADIO = listOf("mpb", "sertanejo", "samba", "forro", "rock", "jazz", "lofi", "classical", "80s", "news")
private sealed interface Achou { class Musicas(val l: List<Faixa>) : Achou; class Albuns(val l: List<Album>) : Achou }

@Composable fun TelaMusica(volta: () -> Unit) { val app = LocalContext.current.app; val t = app.tocador; val escopo = rememberCoroutineScope()
    var aba by rememberSaveable { mutableStateOf(DeMusica.MUSICAS) }; var q by rememberSaveable { mutableStateOf("") }; var pedido by rememberSaveable { mutableStateOf("") }; var genero by rememberSaveable { mutableStateOf<String?>(null) }; var album by remember { mutableStateOf<Album?>(null) }; var inteiro by remember { mutableStateOf(false) }; var vez by remember { mutableIntStateOf(0) }
    var achou by remember { mutableStateOf<Achou?>(null) }; var erro by remember { mutableStateOf<Exception?>(null) }; var ocupado by remember { mutableStateOf(false) }; var podeLer by remember { mutableStateOf(t.podeLer) }
    val licenca = rememberLauncherForActivityResult(ActivityResultContracts.RequestPermission()) { podeLer = it }
    LaunchedEffect(aba, pedido, genero, podeLer, vez) { achou = null; erro = null; ocupado = true
        try { achou = withContext(Dispatchers.Default) { when (aba) { DeMusica.MUSICAS -> Achou.Musicas(if (pedido.isBlank()) t.fontes.emAlta(genero) else t.fontes.musicas(pedido)); DeMusica.RADIOS -> Achou.Musicas((genero ?: pedido).let { if (it.isBlank()) t.fontes.radiosDe(t.pais()) else t.fontes.radios(it) }); DeMusica.ALBUNS -> Achou.Albuns(if (pedido.isBlank()) emptyList() else t.fontes.albuns(pedido)); DeMusica.CELULAR -> Achou.Musicas(if (podeLer) t.doCelular(pedido) else emptyList()) } } } catch (e: CancellationException) { throw e } catch (e: Exception) { erro = e }; ocupado = false }
    val a = album; if (a != null) { Aberto(a) { album = null }; return }
    BackHandler(pedido.isNotEmpty() || q.isNotEmpty()) { q = ""; pedido = "" }
    Column(Modifier.fillMaxSize().safeDrawingPadding()) { Cabeca(stringResource(R.string.mu_titulo), volta)
        Procura(q, stringResource(R.string.mu_busca), Modifier.padding(16.dp, 0.dp, 16.dp, 8.dp), busca = { genero = null; pedido = q.trim() }) { q = it; if (it.isBlank()) pedido = "" }
        Fichas { for (x in DeMusica.entries) Ficha(stringResource(x.t), aba == x, when (x) { DeMusica.MUSICAS -> Icones.nota; DeMusica.RADIOS -> Icones.onda; DeMusica.ALBUNS -> Icones.livro; DeMusica.CELULAR -> Icones.celular }) { if (aba != x) { aba = x; genero = null } } }
        Andamento(ocupado)
        LazyColumn(Modifier.weight(1f).imePadding(), contentPadding = PaddingValues(bottom = 24.dp)) {
            if (pedido.isBlank() && aba != DeMusica.CELULAR) {
                if (aba == DeMusica.MUSICAS || aba == DeMusica.RADIOS) item { Fichas { for (g in if (aba == DeMusica.RADIOS) DE_RADIO else GENEROS) Ficha(g, genero == g) { genero = if (genero == g) null else g } } }
                val f = t.favoritas.filter { it.radio == (aba == DeMusica.RADIOS) }; if (genero == null && aba != DeMusica.ALBUNS) { if (f.isNotEmpty()) { titulo(R.string.mu_favoritas); item(key = "favoritas") { Estante(f.take(20), t) } }; val r = t.recentes.filter { it.radio == (aba == DeMusica.RADIOS) && it !in f }; if (r.isNotEmpty()) { titulo(R.string.mu_recentes); item(key = "recentes") { Estante(r.take(20), t) } } }
                if (aba != DeMusica.ALBUNS) titulo(if (genero != null) 0 else if (aba == DeMusica.RADIOS) R.string.mu_daqui else R.string.mu_em_alta, genero) }
            val e = erro; if (e != null) item { Column(Modifier.padding(20.dp, 12.dp)) { Text(app.diz(e), fontSize = 15.sp, lineHeight = 22.sp, color = cores.ruim); Leve(stringResource(R.string.tentar)) { vez++ } } }
            if (aba == DeMusica.CELULAR && !podeLer) item { Vazio(Icones.celular, stringResource(R.string.mu_celular), stringResource(R.string.mu_celular_d)) { Spacer(Modifier.height(8.dp)); Cheio(stringResource(R.string.mu_permitir), modifier = Modifier.fillMaxWidth()) { licenca.launch(t.licenca) } } }
            if (aba == DeMusica.ALBUNS && pedido.isBlank()) item { Vazio(Icones.livro, stringResource(R.string.mu_albuns), stringResource(R.string.mu_albuns_d)) }
            when (val x = achou) { is Achou.Musicas -> { faixas("a", x.l, x.l, t); if (x.l.isEmpty() && !ocupado && (aba != DeMusica.CELULAR || podeLer)) item { Text(stringResource(R.string.mu_nada), Modifier.padding(20.dp, 12.dp), style = Corpo, color = cores.fraco) } }
                is Achou.Albuns -> { itemsIndexed(x.l, key = { i, it -> "$i${it.id}" }) { _, al -> Row(Modifier.fillMaxWidth().clickable { album = al }.padding(20.dp, 8.dp), verticalAlignment = Alignment.CenterVertically) { Capa(al.capa, 52.dp, semente = al.titulo); Column(Modifier.weight(1f).padding(horizontal = 14.dp)) { Text(al.titulo, fontSize = 16.sp, maxLines = 1, overflow = TextOverflow.Ellipsis); Text(listOf(al.artista, al.fonte.nome).filter { it.isNotEmpty() }.joinToString(" · "), fontSize = 14.sp, color = cores.fraco, maxLines = 1, overflow = TextOverflow.Ellipsis) }; Icone(Icones.frente, cores.fraco, 18.dp) } }; if (x.l.isEmpty() && pedido.isNotBlank()) item { Text(stringResource(R.string.mu_nada), Modifier.padding(20.dp, 12.dp), style = Corpo, color = cores.fraco) } }; null -> {} }
            if (pedido.isNotBlank() && !ocupado && aba != DeMusica.CELULAR) item { NosApps(pedido) }
        }
        Barrinha(t) { inteiro = true } }
    if (inteiro && t.atual != null) Inteiro(t) { inteiro = false }
}
/** As suas, com a capa grande, numa fileira que corre para o lado. */
@Composable private fun Estante(l: List<Faixa>, t: Tocador) = androidx.compose.foundation.lazy.LazyRow(contentPadding = PaddingValues(20.dp, 4.dp), horizontalArrangement = Arrangement.spacedBy(14.dp)) { itemsIndexed(l, key = { i, f -> "$i${f.id}" }) { i, f -> val esta = t.atual == f
    Column(Modifier.width(132.dp).aperta().clip(RoundedCornerShape(20.dp)).clickable { if (esta) t.alterna() else t.toca(l, i) }) { Box { Capa(f.capa, 132.dp, f.radio, f.titulo); if (esta) Box(Modifier.align(Alignment.BottomEnd).padding(10.dp).size(38.dp).clip(CircleShape).background(cores.fundo), Alignment.Center) { Ondas(t.tocando, cores.azul, 18.dp) } }
        Text(f.titulo, Modifier.padding(4.dp, 8.dp, 4.dp, 0.dp), fontSize = 14.sp, lineHeight = 19.sp, fontWeight = FontWeight.Medium, color = if (esta) cores.azul else cores.texto, maxLines = 1, overflow = TextOverflow.Ellipsis); Text(f.artista, Modifier.padding(4.dp, 0.dp, 4.dp, 4.dp), fontSize = 13.sp, lineHeight = 18.sp, color = cores.fraco, maxLines = 1, overflow = TextOverflow.Ellipsis) } } }
private fun LazyListScope.titulo(t: Int, dito: String? = null) { item { Text(dito ?: stringResource(t), Modifier.padding(20.dp, 14.dp, 20.dp, 4.dp), fontSize = 14.sp, fontWeight = FontWeight.Medium, color = cores.fraco) } }
/** `todas`: a fila que começa quando se toca numa delas. */
private fun LazyListScope.faixas(k: String, l: List<Faixa>, todas: List<Faixa>, t: Tocador) = itemsIndexed(l, key = { i, f -> "$k$i${f.id}" }) { i, f -> LinhaDeFaixa(f, t) { t.toca(todas, i) } }
@Composable private fun LinhaDeFaixa(f: Faixa, t: Tocador, toca: () -> Unit) { val c = LocalContext.current; val esta = t.atual == f
    Row(Modifier.fillMaxWidth().clickable { if (esta) t.alterna() else toca() }.padding(start = 20.dp, top = 7.dp, bottom = 7.dp, end = 6.dp), verticalAlignment = Alignment.CenterVertically) { Box(contentAlignment = Alignment.Center) { Capa(f.capa, 48.dp, f.radio, f.titulo); if (esta) Box(Modifier.size(48.dp).clip(RoundedCornerShape(48.dp / 7)).background(cores.fundo.copy(alpha = 0.72f)), Alignment.Center) { Ondas(t.tocando, cores.azul, 20.dp) } }
        Column(Modifier.weight(1f).padding(start = 14.dp)) { Text(f.titulo, fontSize = 16.sp, maxLines = 1, overflow = TextOverflow.Ellipsis, fontWeight = if (esta) FontWeight.SemiBold else FontWeight.Normal, color = if (esta) cores.azul else cores.texto); Text(listOfNotNull(f.artista.ifEmpty { null }, if (f.segundos > 0) tempo(f.segundos * 1000L) else null).joinToString(" · "), fontSize = 14.sp, color = cores.fraco, maxLines = 1, overflow = TextOverflow.Ellipsis) }
        Cardapio(Icones.pontos, stringResource(R.string.arq_acoes)) { fecha -> Item(R.string.mu_a_seguir) { fecha(); t.acrescenta(listOf(f), true) }; Item(R.string.mu_na_fila) { fecha(); t.acrescenta(listOf(f)) }; Item(if (f in t.favoritas) R.string.mu_desfavoritar else R.string.mu_favoritar) { fecha(); t.favorita(f) }; f.pagina?.let { p -> Item(R.string.mu_pagina) { fecha(); abreNoNavegador(c, p) } } } } }
@Composable private fun NosApps(q: String) { val c = LocalContext.current; Column(Modifier.padding(20.dp, 20.dp)) { Text(stringResource(R.string.mu_gravadora), fontSize = 14.sp, lineHeight = 20.sp, color = cores.fraco); Spacer(Modifier.height(8.dp)); Row(Modifier.horizontalScroll(rememberScrollState()), Arrangement.spacedBy(8.dp)) { for (n in NoApp.entries) AssistChip({ abreNoNavegador(c, n.busca(q)) }, { Text(n.nome) }) } } }

@Composable private fun Aberto(a: Album, volta: () -> Unit) { val app = LocalContext.current.app; val t = app.tocador; var l by remember { mutableStateOf<List<Faixa>?>(null) }; var erro by remember { mutableStateOf<Exception?>(null) }; var inteiro by remember { mutableStateOf(false) }
    BackHandler(onBack = volta); LaunchedEffect(a) { try { l = withContext(Dispatchers.Default) { t.fontes.faixas(a) } } catch (e: CancellationException) { throw e } catch (e: Exception) { erro = e } }
    Column(Modifier.fillMaxSize().safeDrawingPadding()) { Cabeca(a.titulo, volta); if (l == null && erro == null) LinearProgressIndicator(Modifier.fillMaxWidth()) else HorizontalDivider()
        LazyColumn(Modifier.weight(1f), contentPadding = PaddingValues(bottom = 24.dp)) { item { Row(Modifier.padding(20.dp, 16.dp), verticalAlignment = Alignment.CenterVertically) { Capa(a.capa, 96.dp, semente = a.titulo); Column(Modifier.weight(1f).padding(start = 16.dp), Arrangement.spacedBy(4.dp)) { Text(a.artista.ifEmpty { a.fonte.nome }, fontSize = 16.sp, maxLines = 2, overflow = TextOverflow.Ellipsis); l?.let { Text(pluralStringResource(R.plurals.mu_faixas, it.size, it.size), fontSize = 14.sp, color = cores.fraco) } } }; if (!l.isNullOrEmpty()) Cheio(stringResource(R.string.mu_tocar), modifier = Modifier.fillMaxWidth().padding(20.dp, 0.dp, 20.dp, 10.dp)) { t.toca(l!!) } }
            erro?.let { e -> item { Text(app.diz(e), Modifier.padding(20.dp), color = cores.ruim) } }; if (l?.isEmpty() == true) item { Text(stringResource(R.string.mu_nada), Modifier.padding(20.dp), color = cores.fraco) }; l?.let { faixas("x", it, it, t) } }
        Barrinha(t) { inteiro = true } }
    if (inteiro && t.atual != null) Inteiro(t) { inteiro = false } }

// ---------- o que toca agora ----------

/** Uma linha, só quando há o que tocar. A mesma na conversa e na tela de música. */
@Composable fun Barrinha(t: Tocador, abre: () -> Unit) { var vista by remember { mutableStateOf(t.atual) }; t.atual?.let { vista = it }; Abre(t.atual != null) { vista?.let { Tocando(it, t, abre) } } }
@Composable private fun Tocando(f: Faixa, t: Tocador, abre: () -> Unit) { val app = LocalContext.current.app; val e = t.erro
    Row(Modifier.fillMaxWidth().padding(12.dp, 4.dp).clip(RoundedCornerShape(16.dp)).background(cores.caixa).clickable(onClick = abre).padding(start = 8.dp, top = 6.dp, bottom = 6.dp, end = 2.dp), verticalAlignment = Alignment.CenterVertically) { Capa(f.capa, 40.dp, f.radio, f.titulo)
        Column(Modifier.weight(1f).padding(horizontal = 12.dp)) { Text(f.titulo, fontSize = 15.sp, lineHeight = 20.sp, fontWeight = FontWeight.Medium, maxLines = 1, overflow = TextOverflow.Ellipsis); val sub = if (e != null) app.diz(e) else t.noAr.ifEmpty { f.artista }; if (sub.isNotEmpty()) Text(sub, fontSize = 13.sp, lineHeight = 18.sp, color = if (e != null) cores.ruim else cores.fraco, maxLines = 1, overflow = TextOverflow.Ellipsis) }
        BotaoTocar(t, 22.dp, Modifier.size(44.dp), cores.texto); if (t.fila.size > 1) IconButton({ t.proxima() }, Modifier.size(44.dp)) { Icone(Icones.proxima, cores.texto, 22.dp, stringResource(R.string.mu_proxima)) }; IconButton({ t.para() }, Modifier.size(44.dp)) { Icone(Icones.x, cores.fraco, 20.dp, stringResource(R.string.mu_parar)) } } }
@Composable private fun BotaoTocar(t: Tocador, tamanho: Dp, modifier: Modifier, cor: androidx.compose.ui.graphics.Color) = IconButton({ t.alterna() }, modifier) { if (t.carregando) CircularProgressIndicator(Modifier.size(tamanho), cor, strokeWidth = 2.dp) else Icone(if (t.tocando) Icones.pausa else Icones.play, cor, tamanho, stringResource(if (t.tocando) R.string.mu_pausar else R.string.mu_tocar)) }

@OptIn(ExperimentalMaterial3Api::class) @Composable fun Inteiro(t: Tocador, fecha: () -> Unit) { val f = t.atual ?: return; val c = LocalContext.current; var pos by remember { mutableLongStateOf(t.posicao) }; var arrasta by remember { mutableStateOf<Float?>(null) }
    LaunchedEffect(f, t.tocando) { while (true) { pos = t.posicao; delay(500) } }
    FolhaViva(fecha) { LazyColumn(Modifier.fillMaxWidth(), contentPadding = PaddingValues(bottom = 28.dp)) {
        item { Column(Modifier.fillMaxWidth().padding(24.dp, 4.dp), horizontalAlignment = Alignment.CenterHorizontally) { // A capa respira: inteira quando toca, recolhida quando para.
            val v = segue(if (t.tocando) 1f else 0.86f, Molas.ALEGRE); Box(Modifier.graphicsLayer { scaleX = v.valor; scaleY = v.valor }) { Capa(f.capa, 264.dp, f.radio, f.titulo) }; Spacer(Modifier.height(20.dp))
            Row(verticalAlignment = Alignment.CenterVertically) { Column(Modifier.weight(1f)) { Text(f.titulo, fontSize = 20.sp, lineHeight = 26.sp, fontWeight = FontWeight.SemiBold, maxLines = 2, overflow = TextOverflow.Ellipsis); Text(t.noAr.ifEmpty { f.artista }, fontSize = 15.sp, lineHeight = 21.sp, color = cores.fraco, maxLines = 2, overflow = TextOverflow.Ellipsis) }; IconButton({ t.favorita(f) }) { Icone(Icones.coracao, if (f in t.favoritas) cores.ruim else cores.fraco, dito = stringResource(if (f in t.favoritas) R.string.mu_desfavoritar else R.string.mu_favoritar)) } }
            t.erro?.let { Text(c.app.diz(it), fontSize = 14.sp, color = cores.ruim) }
            val d = t.duracao; if (f.radio) Row(Modifier.padding(vertical = 14.dp), verticalAlignment = Alignment.CenterVertically) { Icone(Icones.onda, cores.bom, 18.dp); Text(stringResource(R.string.mu_ao_vivo), Modifier.padding(start = 8.dp), fontSize = 14.sp, color = cores.bom) } else if (d > 0) { Slider(arrasta ?: (pos.toFloat() / d).coerceIn(0f, 1f), { arrasta = it }, onValueChangeFinished = { arrasta?.let { x -> t.procura((x * d).toLong()); pos = (x * d).toLong() }; arrasta = null }); Row(Modifier.fillMaxWidth(), Arrangement.SpaceBetween) { Text(tempo(arrasta?.let { (it * d).toLong() } ?: pos), fontSize = 13.sp, color = cores.fraco); Text(tempo(d), fontSize = 13.sp, color = cores.fraco) } }
            Row(Modifier.fillMaxWidth().padding(vertical = 8.dp), Arrangement.SpaceEvenly, Alignment.CenterVertically) { IconButton({ t.mudaSorteio() }) { Icone(Icones.sorteia, if (t.sorteia) cores.azul else cores.fraco, 22.dp, stringResource(R.string.mu_sortear)) }; IconButton({ t.anterior() }) { Icone(Icones.anterior, tamanho = 28.dp, dito = stringResource(R.string.mu_anterior)) }; BotaoTocar(t, 30.dp, Modifier.size(64.dp).clip(CircleShape).background(cores.azul), cores.noAzul); IconButton({ t.proxima() }) { Icone(Icones.proxima, tamanho = 28.dp, dito = stringResource(R.string.mu_proxima)) }; IconButton({ t.mudaRepete() }) { Icone(Icones.repete, if (t.repete) cores.azul else cores.fraco, 22.dp, stringResource(R.string.mu_repetir)) } } } }
        item { Column(Modifier.padding(horizontal = 16.dp)) { Cartao { Chave(R.string.mu_com_agente, R.string.mu_com_agente_d, t.comAgente) { t.toca(it) }; Risca(); var abre by remember { mutableStateOf(false) }; Box { LinhaDoCartao(Icones.alvo, stringResource(R.string.mu_dormir), "", t.dormeAs?.let { android.text.format.DateFormat.getTimeFormat(c).format(java.util.Date(it)) } ?: stringResource(R.string.mu_nunca), Icones.baixo) { abre = true }; DropdownMenu(abre, { abre = false }, containerColor = cores.caixa) { for (x in listOf(null, 15, 30, 60)) DropdownMenuItem({ Text(if (x == null) stringResource(R.string.mu_nunca) else stringResource(R.string.mu_minutos, x), fontSize = 16.sp) }, { abre = false; t.dorme(x) }) } }; f.pagina?.let { p -> Risca(); LinhaDoCartao(Icones.pagina, stringResource(R.string.mu_pagina), f.fonte.nome) { abreNoNavegador(c, p) } } } } }
        if (t.fila.size > 1) { titulo(R.string.mu_fila); itemsIndexed(t.fila, key = { i, x -> "$i${x.id}" }) { i, x -> LinhaDeFaixa(x, t) { t.vaiPara(i) } } }
    } } }
fun tempo(ms: Long): String { val s = ms / 1000; return if (s >= 3600) "%d:%02d:%02d".format(s / 3600, s / 60 % 60, s % 60) else "%d:%02d".format(s / 60, s % 60) }

// ---------- capas ----------

private object Capas { private val memoria = object : LruCache<String, Bitmap>(12_000_000) { override fun sizeOf(key: String, value: Bitmap) = value.byteCount }
    fun tem(u: String, px: Int): Bitmap? = memoria.get("$px$u")
    suspend fun le(c: Context, u: String, px: Int): Bitmap? = withContext(Dispatchers.IO) { runCatching { val b = if (u.startsWith("content:")) c.contentResolver.openInputStream(Uri.parse(u))!!.use { it.readBytes() } else (c.app.tocador.fontes.capa(u) ?: return@runCatching null)
        val o = BitmapFactory.Options().apply { inJustDecodeBounds = true }; BitmapFactory.decodeByteArray(b, 0, b.size, o); var n = 1; while (minOf(o.outWidth, o.outHeight) / (n * 2) >= px) n *= 2
        BitmapFactory.decodeByteArray(b, 0, b.size, BitmapFactory.Options().apply { inSampleSize = n })?.also { memoria.put("$px$u", it) } }.getOrNull() } }
/** Sem capa, uma feita do nome: a mesma música tem sempre as mesmas cores. */
@Composable fun Capa(u: String?, tamanho: Dp, radio: Boolean = false, semente: String = "") { val cor = if (semente.isEmpty()) cores.fraco else corDo(semente); val outra = if (semente.isEmpty()) cores.fraco else corDo(semente.reversed() + "a")
    val c = LocalContext.current; val px = with(androidx.compose.ui.platform.LocalDensity.current) { tamanho.roundToPx() }
    val b by produceState(u?.let { Capas.tem(it, px) }, u, px) { if (u == null) value = null else if (value == null || Capas.tem(u, px) !== value) value = Capas.le(c, u, px) }
    Box(Modifier.size(tamanho).clip(RoundedCornerShape(tamanho / 7)).background(androidx.compose.ui.graphics.Brush.linearGradient(listOf(cor.copy(alpha = 0.34f), outra.copy(alpha = 0.14f)))), Alignment.Center) { val x = b; if (x != null) Image(x.asImageBitmap(), null, Modifier.fillMaxSize(), contentScale = ContentScale.Crop) else Icone(if (radio) Icones.onda else Icones.nota, cor, tamanho * 0.4f) } }
