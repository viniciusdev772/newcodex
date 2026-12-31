package dev.newcodex.app

import android.annotation.SuppressLint
import android.graphics.Bitmap
import android.graphics.BitmapFactory
import android.graphics.pdf.PdfRenderer
import android.os.ParcelFileDescriptor
import android.webkit.*
import androidx.activity.compose.BackHandler
import androidx.compose.foundation.Image
import androidx.compose.foundation.background
import androidx.compose.foundation.border
import androidx.compose.foundation.clickable
import androidx.compose.foundation.gestures.detectTapGestures
import androidx.compose.foundation.gestures.rememberTransformableState
import androidx.compose.foundation.gestures.transformable
import androidx.compose.foundation.horizontalScroll
import androidx.compose.foundation.layout.*
import androidx.compose.foundation.lazy.LazyColumn
import androidx.compose.foundation.lazy.items
import androidx.compose.foundation.lazy.itemsIndexed
import androidx.compose.foundation.lazy.rememberLazyListState
import androidx.compose.foundation.rememberScrollState
import androidx.compose.foundation.text.BasicTextField
import androidx.compose.foundation.text.selection.SelectionContainer
import androidx.compose.foundation.verticalScroll
import androidx.compose.material3.*
import androidx.compose.runtime.*
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.draw.clipToBounds
import androidx.compose.ui.geometry.Offset
import androidx.compose.ui.graphics.ImageBitmap
import androidx.compose.ui.graphics.SolidColor
import androidx.compose.ui.graphics.asImageBitmap
import androidx.compose.ui.graphics.graphicsLayer
import androidx.compose.ui.input.pointer.pointerInput
import androidx.compose.ui.platform.LocalContext
import androidx.compose.ui.res.stringResource
import androidx.compose.ui.text.*
import androidx.compose.ui.text.font.Font
import androidx.compose.ui.text.font.FontFamily
import androidx.compose.ui.text.font.FontWeight
import androidx.compose.ui.text.style.TextAlign
import androidx.compose.ui.text.style.TextOverflow
import androidx.compose.ui.unit.dp
import androidx.compose.ui.unit.sp
import androidx.compose.ui.viewinterop.AndroidView
import dev.newcodex.nucleo.*
import dev.newcodex.nucleo.Tipo.Jeito
import java.io.File
import kotlinx.coroutines.Dispatchers
import kotlinx.coroutines.launch
import kotlinx.coroutines.sync.Mutex
import kotlinx.coroutines.sync.withLock
import kotlinx.coroutines.withContext

/** Um arquivo aberto, do jeito do tipo dele. O que tem código por trás (Markdown, HTML, SVG, CSV) também mostra o código. */
@Composable fun Visor(f: File, projeto: File, volta: () -> Unit) {
    val c = LocalContext.current; val app = c.app; var vez by remember { mutableIntStateOf(0) }
    val tipo by produceState<Tipo?>(null, f, vez) { value = withContext(Dispatchers.IO) { Tipo.de(f) } }
    var editando by remember(f) { mutableStateOf(false) }; var cru by remember(f) { mutableStateOf(false) }; var busca by remember(f) { mutableStateOf<String?>(null) }; var solta by remember(f) { mutableStateOf(false) }
    if (editando) { TelaTexto(f, f.name) { editando = false; vez++ }; return }
    BackHandler { if (busca != null) busca = null else volta() }
    val t = tipo; val desenha = t != null && t.jeito in setOf(Jeito.MARKDOWN, Jeito.HTML, Jeito.SVG, Jeito.TABELA); val comoTexto = t != null && (t.jeito == Jeito.TEXTO || desenha && cru)
    Column(Modifier.fillMaxSize().safeDrawingPadding().imePadding()) {
        Cabeca(f.name, volta) {
            if (comoTexto) IconButton({ busca = if (busca == null) "" else null }) { Icone(Icones.lupa, dito = stringResource(R.string.arq_buscar)) }
            if (t != null && (t.jeito == Jeito.TEXTO || desenha) && f.length() <= 300_000) IconButton({ editando = true }) { Icone(Icones.lapis, dito = stringResource(R.string.arq_editar)) }
            Cardapio(Icones.pontos, stringResource(R.string.arq_mais)) { fecha ->
                if (desenha) Item(if (cru) R.string.arq_ver_pronto else R.string.arq_ver_codigo) { fecha(); cru = !cru }; if (comoTexto) Item(R.string.arq_quebrar, solta) { fecha(); solta = !solta }
                Item(R.string.arq_abrir_com) { fecha(); abreCom(app, f)?.let { i -> runCatching { c.startActivity(i) } } }; Item(R.string.arq_compartilhar) { fecha(); envia(app, listOf(f))?.let(c::startActivity) }
            }
        }
        HorizontalDivider()
        if (t != null) key(vez, cru) { Box(Modifier.weight(1f).fillMaxWidth()) { when {
            comoTexto -> Codigo(f, solta, busca) { busca = it }
            t.jeito == Jeito.MARKDOWN -> ComTexto(f) { x -> CompositionLocalProvider(LocalProjeteiro provides null) { Box(Modifier.fillMaxSize().verticalScroll(rememberScrollState()).padding(20.dp, 16.dp)) { Markdown(remember(x) { semCabeca(x) }) } } }
            t.jeito == Jeito.HTML -> Pagina(f, projeto); t.jeito == Jeito.SVG -> Desenho(f)
            t.jeito == Jeito.TABELA -> ComTexto(f) { x -> Planilha(remember(x) { Explorador.csv(x) }) }
            t.jeito == Jeito.IMAGEM -> Foto(f); t.jeito == Jeito.PDF -> Pdf(f); t.jeito == Jeito.VIDEO || t.jeito == Jeito.AUDIO -> Toca(f, t.jeito == Jeito.AUDIO)
            t.jeito == Jeito.ZIP -> Pacote(f, projeto); t.jeito == Jeito.FONTE -> Letra(f); t.jeito == Jeito.BANCO -> Banco(f); else -> Bytes(f, t)
        } } }
    }
}
/** O cabeçalho "---" de uma skill ou de um post não é texto. */
private fun semCabeca(t: String) = if (t.startsWith("---\n")) t.indexOf("\n---\n", 3).let { if (it > 0) "```yaml\n${t.substring(4, it)}\n```\n" + t.substring(it + 5) else t } else t

private const val GRANDE = 1_000_000
@Composable private fun ComTexto(f: File, mostra: @Composable (String) -> Unit) { val t by produceState<String?>(null, f) { value = withContext(Dispatchers.IO) { leComeco(f) } }; t?.let { mostra(it) } }
/** O primeiro milhão de bytes: um log de gigabytes também abre. */
private fun leComeco(f: File): String = runCatching { f.inputStream().use { e -> val b = ByteArray(minOf(f.length(), GRANDE.toLong()).toInt()); var n = 0; while (n < b.size) { val k = e.read(b, n, b.size - n); if (k < 0) break; n += k }; b.decodeToString(0, n) } }.getOrDefault("")

// ---------- texto ----------

@Composable private fun Codigo(f: File, solta: Boolean, busca: String?, muda: (String) -> Unit) {
    val c = cores; val escopo = rememberCoroutineScope(); val lista = rememberLazyListState(); var qual by remember(busca) { mutableIntStateOf(0) }
    val linhas by produceState<List<AnnotatedString>?>(null, f, c) { value = withContext(Dispatchers.IO) { val t = leComeco(f).replace("\r\n", "\n"); val lingua = f.extension.lowercase().ifEmpty { f.name.lowercase() }
        val faixas = Realce.faixas(t, lingua); val saida = ArrayList<AnnotatedString>(); var p = 0; var k = 0
        for (l in t.split('\n')) { val fim = p + l.length; while (k < faixas.size && faixas[k].ate <= p) k++
            saida += buildAnnotatedString { append(l.take(4000)); var i = k; while (i < faixas.size && faixas[i].de < fim) { val x = faixas[i]; val a = maxOf(x.de, p) - p; val b = minOf(x.ate, fim) - p; if (a < b && b <= length) addStyle(corDe(x.tipo, c), a, b); i++ } }; p = fim + 1 }
        saida } }
    val l = linhas ?: return
    val achados = remember(l, busca) { if (busca.isNullOrEmpty()) emptyList() else l.indices.filter { l[it].text.contains(busca, true) } }
    LaunchedEffect(achados, qual) { achados.getOrNull(qual)?.let { lista.scrollToItem(maxOf(0, it - 3)) } }
    Column {
        if (busca != null) Row(Modifier.fillMaxWidth().padding(start = 20.dp, end = 4.dp), verticalAlignment = Alignment.CenterVertically) {
            BasicTextField(busca, muda, Modifier.weight(1f).padding(vertical = 12.dp), textStyle = Corpo.copy(color = c.texto), singleLine = true, cursorBrush = SolidColor(c.azul), decorationBox = { x -> if (busca.isEmpty()) Text(stringResource(R.string.arq_buscar), style = Corpo, color = c.fraco); x() })
            Text(if (achados.isEmpty()) "0" else "${qual + 1}/${achados.size}", fontSize = 14.sp, color = c.fraco)
            TextButton({ if (achados.isNotEmpty()) qual = (qual + achados.size - 1) % achados.size }) { Text("↑") }; TextButton({ if (achados.isNotEmpty()) qual = (qual + 1) % achados.size }) { Text("↓") }
        }
        val largura = (("${l.size}".length) * 9 + 14).dp; val lado = rememberScrollState()
        SelectionContainer { LazyColumn(if (solta) Modifier.fillMaxSize() else Modifier.fillMaxSize().horizontalScroll(lado), lista, contentPadding = PaddingValues(vertical = 8.dp)) { itemsIndexed(l) { i, x ->
            val aqui = achados.getOrNull(qual) == i
            Row(Modifier.background(if (aqui) c.caixa else c.fundo).padding(end = 20.dp)) { androidx.compose.foundation.text.selection.DisableSelection { Text("${i + 1}", Modifier.width(largura).padding(end = 10.dp), style = Mono.copy(fontSize = 12.sp, lineHeight = 20.sp, textAlign = TextAlign.End), color = c.fraco) }; Text(x, style = Mono.copy(fontSize = 13.sp, lineHeight = 20.sp), softWrap = solta) }
        }; if (f.length() > GRANDE) item { Text(stringResource(R.string.arq_so_comeco), Modifier.padding(20.dp), color = c.fraco) } } }
    }
}

// ---------- imagem e documento ----------

@Composable private fun Foto(f: File) {
    val movida = remember(f) { f.extension.lowercase() in setOf("gif", "webp") && android.os.Build.VERSION.SDK_INT >= 28 }
    var escala by remember { mutableFloatStateOf(1f) }; var desloca by remember { mutableStateOf(Offset.Zero) }
    val gesto = rememberTransformableState { z, p, _ -> escala = (escala * z).coerceIn(1f, 12f); desloca = if (escala == 1f) Offset.Zero else desloca + p }
    val foto by produceState<Result<ImageBitmap>?>(null, f) { if (!movida) value = withContext(Dispatchers.IO) { runCatching { val o = BitmapFactory.Options().apply { inJustDecodeBounds = true; BitmapFactory.decodeFile(f.path, this); var n = 1; while (maxOf(outWidth, outHeight) / n > 4096) n *= 2; inSampleSize = n; inJustDecodeBounds = false }; BitmapFactory.decodeFile(f.path, o)!!.asImageBitmap() } } }
    Box(Modifier.fillMaxSize().clipToBounds().transformable(gesto).pointerInput(Unit) { detectTapGestures(onDoubleTap = { if (escala > 1f) { escala = 1f; desloca = Offset.Zero } else escala = 3f }) }, Alignment.Center) {
        val m = Modifier.fillMaxSize().graphicsLayer { scaleX = escala; scaleY = escala; translationX = desloca.x; translationY = desloca.y }
        if (movida) AndroidView({ c -> android.widget.ImageView(c).apply { if (android.os.Build.VERSION.SDK_INT >= 28) runCatching { setImageDrawable(android.graphics.ImageDecoder.decodeDrawable(android.graphics.ImageDecoder.createSource(f)).also { (it as? android.graphics.drawable.AnimatedImageDrawable)?.start() }) } } }, m)
        else foto?.fold({ Image(it, f.name, m) }) { Text(stringResource(R.string.arq_nao_abre), color = cores.fraco) }
    }
}

@Composable private fun Pdf(f: File) {
    // O leitor do Android abre uma página por vez.
    class Doc(val r: PdfRenderer, val vez: Mutex = Mutex())
    val doc by produceState<Result<Doc>?>(null, f) { value = withContext(Dispatchers.IO) { runCatching { Doc(PdfRenderer(ParcelFileDescriptor.open(f, ParcelFileDescriptor.MODE_READ_ONLY))) } } }
    val d = doc?.getOrNull(); DisposableEffect(d) { onDispose { d?.let { x -> Thread { kotlinx.coroutines.runBlocking { x.vez.withLock { x.r.close() } } }.start() } } }
    if (doc?.isFailure == true) Text(stringResource(R.string.arq_nao_abre), Modifier.padding(20.dp), color = cores.fraco)
    if (d != null) BoxWithConstraints { val w = minOf(constraints.maxWidth, 1600)
        LazyColumn(Modifier.fillMaxSize().background(cores.caixa), contentPadding = PaddingValues(12.dp), verticalArrangement = Arrangement.spacedBy(12.dp)) { items(d.r.pageCount) { n ->
            val b by produceState<ImageBitmap?>(null, n) { value = withContext(Dispatchers.IO) { runCatching { d.vez.withLock { d.r.openPage(n).use { p -> Bitmap.createBitmap(w, maxOf(1, w * p.height / p.width), Bitmap.Config.ARGB_8888).also { it.eraseColor(android.graphics.Color.WHITE); p.render(it, null, null, PdfRenderer.Page.RENDER_MODE_FOR_DISPLAY) }.asImageBitmap() } } }.getOrNull() } }
            Column(horizontalAlignment = Alignment.CenterHorizontally) { b?.let { Image(it, null, Modifier.fillMaxWidth()) } ?: Box(Modifier.fillMaxWidth().height(480.dp)); Text("${n + 1}/${d.r.pageCount}", Modifier.padding(top = 4.dp), fontSize = 12.sp, color = cores.fraco) }
        } } }
}

/** A página roda num endereço que não existe na internet, e só ela: é o mesmo isolamento da tela Ver. */
@SuppressLint("SetJavaScriptEnabled") @Composable private fun Pagina(f: File, projeto: File) {
    val base = if (f.path.startsWith(projeto.path)) Ver.paginaDe(projeto)?.parentFile?.canonicalFile?.takeIf { f.path.startsWith(it.path + "/") } ?: projeto else f.parentFile!!
    val host = remember { "a${java.util.UUID.randomUUID()}.newcodex.invalid" }
    AndroidView({ c -> WebView(c).apply { settings.javaScriptEnabled = true; settings.domStorageEnabled = true; settings.allowFileAccess = false; settings.allowContentAccess = false; settings.builtInZoomControls = true; settings.displayZoomControls = false
        webViewClient = object : WebViewClient() { override fun shouldInterceptRequest(view: WebView, r: WebResourceRequest) = if (r.url.host == host) Ver.arquivo(base, r.url.path.orEmpty()) else null; override fun shouldOverrideUrlLoading(view: WebView, r: WebResourceRequest) = r.isForMainFrame && r.url.host != host; override fun onRenderProcessGone(view: WebView, d: RenderProcessGoneDetail) = true }
        loadUrl("https://$host/" + f.relativeTo(base).invariantSeparatorsPath.split('/').joinToString("/") { android.net.Uri.encode(it) }) } }, Modifier.fillMaxSize(), onRelease = { it.destroy() })
}
/** Como imagem: nenhum script de dentro dele roda. */
@Composable private fun Desenho(f: File) { val host = remember { "s${java.util.UUID.randomUUID()}.newcodex.invalid" }; val fundo = cores.caixa
    AndroidView({ c -> WebView(c).apply { settings.allowFileAccess = false; settings.allowContentAccess = false; settings.builtInZoomControls = true; settings.displayZoomControls = false; settings.useWideViewPort = true
        webViewClient = object : WebViewClient() { override fun shouldInterceptRequest(view: WebView, r: WebResourceRequest) = if (r.url.host == host) Ver.arquivo(f.parentFile!!, r.url.path.orEmpty()) else WebResourceResponse("text/plain", "utf-8", 403, "Blocked", emptyMap(), "".byteInputStream()) }
        loadDataWithBaseURL("https://$host/", "<meta name=viewport content='width=device-width'><body style='margin:0;height:100vh;display:flex;align-items:center;justify-content:center;background:#%06x'><img src='${android.net.Uri.encode(f.name)}' style='max-width:92vw;max-height:92vh;min-width:40vw'>".format(android.graphics.Color.rgb((fundo.red * 255).toInt(), (fundo.green * 255).toInt(), (fundo.blue * 255).toInt()) and 0xffffff), "text/html", "utf-8", null) } }, Modifier.fillMaxSize(), onRelease = { it.destroy() })
}

@Composable private fun Toca(f: File, som: Boolean) { var ruim by remember { mutableStateOf(false) }
    if (ruim) Text(stringResource(R.string.arq_nao_abre), Modifier.padding(20.dp), color = cores.fraco)
    else Box(Modifier.fillMaxSize().background(if (som) cores.fundo else androidx.compose.ui.graphics.Color.Black), Alignment.Center) {
        if (som) Text("♪", fontSize = 96.sp, color = cores.azul)
        AndroidView({ c -> android.widget.VideoView(c).apply { val m = android.widget.MediaController(c); m.setAnchorView(this); setMediaController(m); setOnErrorListener { _, _, _ -> ruim = true; true }; setOnPreparedListener { it.start(); m.show(0) }; setVideoPath(f.path) } }, if (som) Modifier.fillMaxWidth().height(200.dp).align(Alignment.BottomCenter) else Modifier.fillMaxWidth(), onRelease = { it.stopPlayback() })
    }
}

@Composable private fun Letra(f: File) { val familia = remember(f) { runCatching { FontFamily(Font(f)) }.getOrNull() }
    if (familia == null) Text(stringResource(R.string.arq_nao_abre), Modifier.padding(20.dp), color = cores.fraco)
    else Column(Modifier.fillMaxSize().verticalScroll(rememberScrollState()).padding(20.dp), Arrangement.spacedBy(20.dp)) { for (n in listOf(40, 28, 20, 16)) Text(stringResource(R.string.arq_amostra), fontFamily = familia, fontSize = n.sp, lineHeight = (n * 1.35).sp); Text("ABCDEFGHIJKLMNOPQRSTUVWXYZ\nabcdefghijklmnopqrstuvwxyz\n0123456789 áéíóú ãõ ç\n!@#$%&*()[]{}<>/\\?+-=:;", fontFamily = familia, fontSize = 22.sp, lineHeight = 32.sp) } }

// ---------- dados ----------

@Composable private fun Planilha(l: List<List<String>>) {
    val n = l.maxOfOrNull { it.size } ?: 0; if (n == 0) { Text(stringResource(R.string.pasta_vazia), Modifier.padding(20.dp), color = cores.fraco); return }
    val larguras = remember(l) { List(n) { k -> (l.take(200).maxOf { it.getOrNull(k)?.length ?: 0 }.coerceIn(3, 28) * 8 + 24).dp } }
    SelectionContainer { LazyColumn(Modifier.fillMaxSize().horizontalScroll(rememberScrollState())) { itemsIndexed(l) { i, x -> Column { Row(Modifier.background(if (i == 0) cores.caixa else cores.fundo)) { for (k in 0 until n) Text(x.getOrElse(k) { "" }, Modifier.width(larguras[k]).padding(10.dp, 8.dp), fontSize = 14.sp, fontWeight = if (i == 0) FontWeight.SemiBold else FontWeight.Normal, maxLines = 4, overflow = TextOverflow.Ellipsis) }; HorizontalDivider(Modifier.width(larguras.fold(0.dp) { a, b -> a + b })) } } } }
}

@Composable private fun Banco(f: File) {
    var tabela by remember { mutableStateOf<String?>(null) }
    /** Só leitura: olhar um banco não pode mudá-lo. */
    fun <T> usa(faz: (android.database.sqlite.SQLiteDatabase) -> T): T = android.database.sqlite.SQLiteDatabase.openDatabase(f.path, null, android.database.sqlite.SQLiteDatabase.OPEN_READONLY or android.database.sqlite.SQLiteDatabase.NO_LOCALIZED_COLLATORS).use(faz)
    fun nome(t: String) = "\"" + t.replace("\"", "\"\"") + "\""
    val tabelas by produceState<Result<List<Pair<String, Long>>>?>(null, f) { value = withContext(Dispatchers.IO) { runCatching { usa { d -> d.rawQuery("select name from sqlite_master where type in ('table','view') order by name", null).use { c -> generateSequence { if (c.moveToNext()) c.getString(0) else null }.toList() }.map { t -> t to runCatching { d.rawQuery("select count(*) from ${nome(t)}", null).use { c -> c.moveToFirst(); c.getLong(0) } }.getOrDefault(-1) } } } } }
    val linhas by produceState<List<List<String>>?>(null, tabela) { value = null; tabela?.let { t -> value = withContext(Dispatchers.IO) { runCatching { usa { d -> d.rawQuery("select * from ${nome(t)} limit 500", null).use { c -> listOf(c.columnNames.toList()) + generateSequence { if (c.moveToNext()) List(c.columnCount) { k -> when (c.getType(k)) { android.database.Cursor.FIELD_TYPE_BLOB -> "[${c.getBlob(k).size} B]"; android.database.Cursor.FIELD_TYPE_NULL -> "NULL"; else -> c.getString(k).take(500) } } else null }.toList() } } }.getOrElse { listOf(listOf(it.message.orEmpty())) } } } }
    if (tabela != null) BackHandler { tabela = null }
    val l = linhas; if (tabela != null && l != null) { Planilha(l); return }
    if (tabelas?.isFailure == true) Text(stringResource(R.string.arq_nao_abre), Modifier.padding(20.dp), color = cores.fraco)
    LazyColumn { items(tabelas?.getOrNull().orEmpty()) { (t, n) -> Row(Modifier.fillMaxWidth().clickable { tabela = t }.heightIn(min = 52.dp).padding(horizontal = 20.dp), verticalAlignment = Alignment.CenterVertically) { Text(t, Modifier.weight(1f), fontSize = 16.sp); if (n >= 0) Text("$n", fontSize = 14.sp, color = cores.fraco) } } }
}

@Composable private fun Pacote(f: File, projeto: File) {
    val c = LocalContext.current; val escopo = rememberCoroutineScope(); var dentro by remember { mutableStateOf<File?>(null) }; var erro by remember { mutableStateOf("") }
    dentro?.let { x -> Dialogo(x, projeto) { dentro = null } }
    val l by produceState<Result<List<Explorador.DoZip>>?>(null, f) { value = withContext(Dispatchers.IO) { runCatching { c.app.explorador.olhaZip(f) } } }
    if (l?.isFailure == true) Text(stringResource(R.string.arq_nao_abre), Modifier.padding(20.dp), color = cores.fraco)
    LazyColumn { if (erro.isNotEmpty()) item { Text(erro, Modifier.padding(20.dp, 8.dp), color = cores.ruim) }
        items(l?.getOrNull().orEmpty().filter { !it.pasta }) { e -> Row(Modifier.fillMaxWidth().clickable { escopo.launch { try { dentro = withContext(Dispatchers.IO) { c.app.explorador.leDoZip(f, e.nome, c.cacheDir.resolve("zip").apply { deleteRecursively() }.resolve(e.nome.substringAfterLast('/').ifEmpty { "arquivo" })) } } catch (x: java.io.IOException) { erro = x.message.orEmpty() } } }.heightIn(min = 48.dp).padding(horizontal = 20.dp), verticalAlignment = Alignment.CenterVertically) {
            Text(e.nome, Modifier.weight(1f), fontSize = 15.sp, maxLines = 2, overflow = TextOverflow.StartEllipsis); Text(android.text.format.Formatter.formatShortFileSize(c, maxOf(0, e.tamanho)), Modifier.padding(start = 10.dp), fontSize = 13.sp, color = cores.fraco) } } }
}
@Composable private fun Dialogo(f: File, projeto: File, fecha: () -> Unit) = androidx.compose.ui.window.Dialog(fecha, androidx.compose.ui.window.DialogProperties(usePlatformDefaultWidth = false)) { Surface(Modifier.fillMaxSize(), color = cores.fundo) { Visor(f, projeto, fecha) } }

@Composable private fun Bytes(f: File, t: Tipo) {
    val l by produceState(emptyList<String>(), f) { value = withContext(Dispatchers.IO) { runCatching { f.inputStream().use { e -> val b = ByteArray(65536); val n = e.read(b); Explorador.hexa(b.copyOf(maxOf(0, n))) } }.getOrDefault(emptyList()) } }
    Column { Text("${t.mime} · " + stringResource(R.string.arq_bytes), Modifier.padding(20.dp, 12.dp), fontSize = 14.sp, lineHeight = 20.sp, color = cores.fraco); SelectionContainer { LazyColumn(Modifier.fillMaxSize().horizontalScroll(rememberScrollState()).padding(horizontal = 20.dp)) { items(l) { Text(it, style = Mono.copy(fontSize = 12.sp, lineHeight = 18.sp), softWrap = false) } } } }
}
