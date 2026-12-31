package dev.newcodex.app

import android.annotation.SuppressLint
import android.content.Intent
import android.graphics.Bitmap
import android.net.Uri
import android.os.Bundle
import android.view.PixelCopy
import android.webkit.*
import android.widget.Toast
import androidx.activity.ComponentActivity
import androidx.activity.compose.BackHandler
import androidx.activity.compose.setContent
import androidx.activity.enableEdgeToEdge
import androidx.activity.result.contract.ActivityResultContracts
import androidx.compose.foundation.background
import androidx.compose.foundation.clickable
import androidx.compose.foundation.horizontalScroll
import androidx.compose.foundation.layout.*
import androidx.compose.foundation.lazy.LazyColumn
import androidx.compose.foundation.lazy.items
import androidx.compose.foundation.lazy.rememberLazyListState
import androidx.compose.foundation.rememberScrollState
import androidx.compose.foundation.shape.CircleShape
import androidx.compose.foundation.shape.RoundedCornerShape
import androidx.compose.foundation.text.BasicTextField
import androidx.compose.foundation.text.KeyboardActions
import androidx.compose.foundation.text.KeyboardOptions
import androidx.compose.foundation.text.selection.SelectionContainer
import androidx.compose.foundation.verticalScroll
import androidx.compose.material3.*
import androidx.compose.runtime.*
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.draw.clip
import androidx.compose.ui.graphics.SolidColor
import androidx.compose.ui.platform.LocalContext
import androidx.compose.ui.res.pluralStringResource
import androidx.compose.ui.res.stringResource
import androidx.compose.ui.text.font.FontWeight
import androidx.compose.ui.text.input.ImeAction
import androidx.compose.ui.text.input.KeyboardCapitalization
import androidx.compose.ui.text.input.KeyboardType
import androidx.compose.ui.text.style.TextOverflow
import androidx.compose.ui.unit.dp
import androidx.compose.ui.unit.sp
import androidx.compose.ui.viewinterop.AndroidView
import androidx.lifecycle.Lifecycle
import dev.newcodex.nucleo.Locais
import dev.newcodex.nucleo.Segredos
import java.io.File
import java.util.concurrent.ConcurrentHashMap
import androidx.lifecycle.repeatOnLifecycle
import kotlinx.coroutines.Dispatchers
import kotlinx.coroutines.delay
import kotlinx.coroutines.withContext

/** Uma linha do console: o que a página disse, ou um pedido dela que falhou. */
class DoConsole(val nivel: Nivel, val texto: String) { enum class Nivel { ERRO, AVISO, FALA, MEU } }

/** O que o navegador está mostrando. Fora da Activity para a tela poder ser desenhada sem ela. */
class Aba(val projeto: String) {
    var web: WebView? = null
    /** O endereço da página; "" enquanto não há nenhuma. */
    var url by mutableStateOf(""); var andando by mutableStateOf(100); var volta by mutableStateOf(false); var vai by mutableStateOf(false)
    /** O servidor não atendeu: a nossa tela no lugar do erro do navegador. */
    var caiu by mutableStateOf(false)
    /** Largura em que a página se vê, em pixels de CSS. 0: a do aparelho. */
    var largura by mutableStateOf(0)
    val console = mutableStateListOf<DoConsole>()
    val erros get() = console.count { it.nivel == DoConsole.Nivel.ERRO }
    fun diz(n: DoConsole.Nivel, t: String) { if (console.size >= 300) console.removeAt(0); console += DoConsole(n, t.take(2000)) }
    /** Sem servidor: os arquivos do projeto que a página pediu, e quando mudaram. */
    val servidos = ConcurrentHashMap<File, Long>()
    /** Um endereço por projeto: o que um guarda no aparelho (localStorage) o outro não vê. ".invalid" nunca existe na internet. */
    val host = "p${java.util.UUID.nameUUIDFromBytes(projeto.encodeToByteArray())}.newcodex.invalid"
    val dosArquivos get() = url.startsWith("https://$host/")
    fun abre(u: String) { console.clear(); servidos.clear(); caiu = false; url = u; web?.loadUrl(u) }
    fun recarrega() { console.clear(); caiu = false; web?.let { if (it.url == null) it.loadUrl(url) else it.reload() } }
}

/**
 * O navegador do app: a página do projeto, lida direto dos arquivos, ou o servidor local dele. Só abre o que está no aparelho; um site de fora vai
 * para o navegador da pessoa, que tem os logins dela.
 */
class Ver : ComponentActivity() {
    override fun attachBaseContext(base: android.content.Context) = super.attachBaseContext(Idioma.veste(base))
    private lateinit var aba: Aba
    private var espera: ValueCallback<Array<Uri>>? = null
    private val escolhe = registerForActivityResult(ActivityResultContracts.StartActivityForResult()) { r -> espera?.onReceiveValue(WebChromeClient.FileChooserParams.parseResult(r.resultCode, r.data)); espera = null }

    override fun onCreate(savedInstanceState: Bundle?) {
        super.onCreate(savedInstanceState)
        enableEdgeToEdge()
        val projeto = intent.getStringExtra("projeto")?.takeIf { app.pastaDe(it).isDirectory } ?: return finish()
        aba = Aba(projeto)
        setContent { Folha { Surface(color = cores.fundo) { TelaDoNavegador(aba, ::monta, ::mostraAoAgente, ::fora, { lifecycle.currentState.isAtLeast(Lifecycle.State.STARTED) }) { finish() } } } }
    }
    private fun fora(u: Uri) { if (u.scheme in listOf("https", "http")) try { startActivity(Intent(Intent.ACTION_VIEW, u)) } catch (_: android.content.ActivityNotFoundException) { Toast.makeText(this, R.string.sem_navegador, Toast.LENGTH_LONG).show() } }

    @SuppressLint("SetJavaScriptEnabled") private fun monta(raiz: File): WebView = WebView(this).apply {
        settings.javaScriptEnabled = true; settings.domStorageEnabled = true; settings.mediaPlaybackRequiresUserGesture = false
        settings.allowFileAccess = false; settings.allowContentAccess = false; settings.cacheMode = WebSettings.LOAD_NO_CACHE
        settings.useWideViewPort = true; settings.loadWithOverviewMode = true; settings.builtInZoomControls = true; settings.displayZoomControls = false
        fun nosso(u: Uri) = u.host == aba.host || u.host in LOCAIS
        webViewClient = object : WebViewClient() {
            override fun shouldInterceptRequest(view: WebView, request: WebResourceRequest) = if (request.url.host == aba.host) arquivo(raiz, request.url.path.orEmpty()) { aba.servidos[it] = it.lastModified() } else null
            override fun shouldOverrideUrlLoading(view: WebView, request: WebResourceRequest): Boolean { if (!request.isForMainFrame || nosso(request.url)) return false; if (request.hasGesture() || request.isRedirect) fora(request.url); return true }
            override fun onPageStarted(view: WebView, url: String, favicon: Bitmap?) { if (!aba.caiu) aba.url = url }
            override fun doUpdateVisitedHistory(view: WebView, url: String, isReload: Boolean) { if (!aba.caiu) aba.url = url; aba.volta = view.canGoBack(); aba.vai = view.canGoForward() }
            override fun onPageFinished(view: WebView, url: String) { alarga(view, aba.largura) }
            override fun onReceivedError(view: WebView, request: WebResourceRequest, error: WebResourceError) { if (request.isForMainFrame) aba.caiu = true else aba.diz(DoConsole.Nivel.ERRO, "${request.method} ${request.url}: ${error.description}") }
            override fun onReceivedHttpError(view: WebView, request: WebResourceRequest, r: WebResourceResponse) { if (!request.url.path.orEmpty().endsWith("favicon.ico")) aba.diz(DoConsole.Nivel.ERRO, "${request.method} ${request.url}: HTTP ${r.statusCode}") }
            /** O certificado de um servidor local é feito na hora por ele mesmo. Só vale para o próprio aparelho. */
            @SuppressLint("WebViewClientOnReceivedSslError") override fun onReceivedSslError(view: WebView, h: SslErrorHandler, e: android.net.http.SslError) { if (Uri.parse(e.url).host in LOCAIS) h.proceed() else h.cancel() }
            // Sem isto, uma página que esgota a memória levaria o app inteiro, com o agente trabalhando.
            override fun onRenderProcessGone(view: WebView, detail: RenderProcessGoneDetail): Boolean { aba.web = null; Toast.makeText(this@Ver, R.string.b_memoria, Toast.LENGTH_LONG).show(); finish(); return true }
        }
        webChromeClient = object : WebChromeClient() {
            override fun onProgressChanged(view: WebView, p: Int) { aba.andando = p }
            override fun onConsoleMessage(m: ConsoleMessage): Boolean { aba.diz(when (m.messageLevel()) { ConsoleMessage.MessageLevel.ERROR -> DoConsole.Nivel.ERRO; ConsoleMessage.MessageLevel.WARNING -> DoConsole.Nivel.AVISO; else -> DoConsole.Nivel.FALA }, m.message() + if (m.lineNumber() > 0) " (${curto(m.sourceId())}:${m.lineNumber()})" else ""); return true }
            override fun onShowFileChooser(view: WebView, c: ValueCallback<Array<Uri>>, p: FileChooserParams): Boolean { espera?.onReceiveValue(null); espera = c; return try { escolhe.launch(p.createIntent()); true } catch (_: android.content.ActivityNotFoundException) { espera = null; false } }
        }
        setDownloadListener { u, _, _, _, _ -> fora(Uri.parse(u)) }
        aba.web = this
        if (aba.url.isNotEmpty()) loadUrl(aba.url)
    }

    /** O que está na tela vai para a mensagem: apontar é mais fácil que descrever. */
    private fun mostraAoAgente() {
        val w = aba.web ?: return; if (w.width == 0 || w.height == 0) return
        if (app.modelo?.imagens == false) { Toast.makeText(this, R.string.com_imagens, Toast.LENGTH_SHORT).show(); return }
        val onde = IntArray(2).also(w::getLocationInWindow); val b = Bitmap.createBitmap(w.width, w.height, Bitmap.Config.ARGB_8888)
        PixelCopy.request(window, android.graphics.Rect(onde[0], onde[1], onde[0] + w.width, onde[1] + w.height), b, { r ->
            if (r == PixelCopy.SUCCESS) { val m = app.motor(aba.projeto); m.imagens += emDados(b); escreve(app, aba, getString(R.string.b_nesta, curto(aba.url))); finish() } else Toast.makeText(this, R.string.arq_nao_abre, Toast.LENGTH_SHORT).show()
        }, android.os.Handler(mainLooper))
    }
    override fun onPause() { super.onPause(); if (::aba.isInitialized) aba.web?.onPause() }
    override fun onResume() { super.onResume(); if (::aba.isInitialized) aba.web?.onResume() }
    override fun onDestroy() { if (::aba.isInitialized) { aba.web?.destroy(); aba.web = null }; super.onDestroy() }

    companion object {
        private val LOCAIS = listOf("localhost", "127.0.0.1")
        fun abre(c: android.content.Context, m: Motor) = c.startActivity(Intent(c, Ver::class.java).putExtra("projeto", m.projeto))
        /** Faz a página acreditar que a tela tem esta largura; ela aparece inteira, menor. */
        fun alarga(w: WebView, largura: Int) { if (largura > 0) w.evaluateJavascript("(()=>{let m=document.querySelector('meta[name=viewport]');if(!m){m=document.createElement('meta');m.name='viewport';document.head.append(m)}m.content='width=$largura'})()", null) }
        fun curto(u: String) = u.substringAfter("://").let { if (it.substringBefore('/').endsWith(".newcodex.invalid")) it.substringAfter('/') else it }.trimEnd('/')
        /** Um texto para a pessoa completar na conversa do projeto. */
        fun escreve(app: App, a: Aba, t: String) { val m = app.motor(a.projeto); m.rascunho = if (m.rascunho.isBlank()) t else "${m.rascunho.trimEnd()}\n$t"; m.foco++ }
        fun paginaDe(pasta: File): File? = listOf("index.html", "public/index.html", "dist/index.html", "src/index.html", "www/index.html").map(pasta::resolve).firstOrNull { it.isFile }
        private val TIPOS = mapOf("html" to "text/html", "htm" to "text/html", "js" to "text/javascript", "mjs" to "text/javascript", "css" to "text/css", "json" to "application/json", "svg" to "image/svg+xml", "png" to "image/png", "jpg" to "image/jpeg", "jpeg" to "image/jpeg", "gif" to "image/gif", "webp" to "image/webp",
            "wasm" to "application/wasm", "mp3" to "audio/mpeg", "ogg" to "audio/ogg", "wav" to "audio/wav", "mp4" to "video/mp4", "woff2" to "font/woff2", "woff" to "font/woff", "ttf" to "font/ttf", "ico" to "image/x-icon", "txt" to "text/plain", "glb" to "model/gltf-binary")
        private fun nada() = WebResourceResponse("text/plain", "utf-8", 404, "Not Found", emptyMap(), "".byteInputStream())
        internal fun arquivo(raiz: File, caminho: String, serviu: (File) -> Unit = {}): WebResourceResponse {
            val f = raiz.resolve(caminho.trimStart('/')).canonicalFile.let { if (it.isDirectory) it.resolve("index.html") else it }
            if (!f.toPath().startsWith(raiz.canonicalFile.toPath()) || !f.isFile || Segredos.ehEnv(f.name)) return nada()
            serviu(f)
            val tipo = TIPOS[f.extension.lowercase()] ?: "application/octet-stream"
            return WebResourceResponse(tipo, if (tipo.startsWith("text/") || tipo.endsWith("json") || tipo.endsWith("xml")) "utf-8" else null, f.inputStream())
        }
    }
}

// ---------- a tela ----------

@Composable fun TelaDoNavegador(a: Aba, monta: (File) -> WebView, mostra: () -> Unit, fora: (Uri) -> Unit, aVista: () -> Boolean, sai: () -> Unit) {
    val c = LocalContext.current; val app = c.app; val lugar = remember { app.lugar(a.projeto) }; val s = lugar.servidor; val pasta = remember { app.pastaDe(a.projeto).canonicalFile }
    val pagina = remember { Ver.paginaDe(pasta) }; val raiz = pagina?.parentFile ?: pasta
    var painel by remember { mutableStateOf<Painel?>(null) }; val jeitos by produceState<List<Locais.Jeito>?>(null) { value = withContext(Dispatchers.IO) { Locais.jeitos(pasta) } }
    fun daPagina() { if (pagina != null) a.abre("https://${a.host}/${pagina.name}") }
    var tentou by remember { mutableIntStateOf(0) } // uma porta que atende mas não é de página recarregaria sem parar
    val dono = androidx.lifecycle.compose.LocalLifecycleOwner.current
    LaunchedEffect(Unit) { dono.repeatOnLifecycle(androidx.lifecycle.Lifecycle.State.STARTED) { while (true) { if (aVista()) {
        app.olhaLocais(a.projeto)
        val vivo = lugar.locais.firstOrNull()
        // Um servidor que subiu, ou que voltou, aparece sozinho.
        if (a.url.isEmpty() && vivo != null) a.abre(vivo) else if (a.caiu) { val p = Locais.porta(a.url); if (lugar.locais.none { Locais.porta(it) == p }) { tentou = 0; if (vivo != null) a.abre(vivo) } else if (tentou++ < 3) a.abre(a.url) }
        else if (a.url.isEmpty() && !s.rodando && s.fim == null && jeitos?.isEmpty() == true) daPagina()
        // Sem servidor não há quem avise a página: ela é recarregada quando um arquivo que usou muda e já parou de mudar.
        if (a.dosArquivos && withContext(Dispatchers.IO) { val mudou = a.servidos.filter { (f, t) -> f.lastModified() != t }; mudou.isNotEmpty() && mudou.keys.all { System.currentTimeMillis() - it.lastModified() > 600 } }) { a.servidos.clear(); a.recarrega() }
    }; delay(1000) } } }
    BackHandler { if (painel != null) painel = null else if (a.volta && !a.caiu) a.web?.goBack() else sai() }
    val nada = a.url.isEmpty() || a.caiu
    Column(Modifier.fillMaxSize().safeDrawingPadding().imePadding()) {
        Endereco(a, lugar.locais, { t -> val u = a.resolve(t); if (u == null) fora(Uri.parse(if ("://" in t) t else "https://$t")) else a.abre(u) }, sai) { fecha ->
            if (!nada && !a.dosArquivos) Item(R.string.b_chrome) { fecha(); fora(Uri.parse(a.url)) }
            if (!nada && !a.dosArquivos) Item(R.string.b_copiar) { fecha(); c.getSystemService(android.content.ClipboardManager::class.java).setPrimaryClip(android.content.ClipData.newPlainText("", a.url)) }
            if (pagina != null && !a.dosArquivos) Item(R.string.b_sem_servidor) { fecha(); daPagina() }
            if (!nada) Item(R.string.b_limpar) { fecha(); WebStorage.getInstance().deleteOrigin(a.url.substringBefore("://") + "://" + a.url.substringAfter("://").substringBefore('/')); CookieManager.getInstance().removeAllCookies(null); a.recarrega() }
            s.jeito?.let { j -> HorizontalDivider(); Item(R.string.b_reiniciar) { fecha(); s.inicia(j) }; if (s.rodando) Item(R.string.b_parar, ruim = true) { fecha(); s.para() } }
        }
        if (a.andando < 100 && !nada) LinearProgressIndicator({ a.andando / 100f }, Modifier.fillMaxWidth().height(2.dp), drawStopIndicator = {}) else HorizontalDivider(Modifier.padding(bottom = 1.dp))
        Box(Modifier.weight(1f).fillMaxWidth()) {
            AndroidView({ monta(raiz) }, Modifier.fillMaxSize())
            if (nada) Surface(Modifier.fillMaxSize(), color = cores.fundo) { SemPagina(a, s, jeitos, pagina != null, ::daPagina, sai) }
        }
        painel?.let { p -> HorizontalDivider(); Column(Modifier.fillMaxWidth().fillMaxHeight(0.45f)) { DoPainel(p, a, s, { painel = it }, sai) } }
        HorizontalDivider()
        Row(Modifier.fillMaxWidth().height(56.dp), Arrangement.SpaceEvenly, Alignment.CenterVertically) {
            IconButton({ a.web?.goBack() }, enabled = a.volta) { Icone(Icones.volta, if (a.volta) cores.texto else cores.linha, dito = stringResource(R.string.voltar)) }
            IconButton({ a.web?.goForward() }, enabled = a.vai) { Icone(Icones.frente, if (a.vai) cores.texto else cores.linha, dito = stringResource(R.string.b_ir)) }
            Cardapio(if (a.largura > 0) Icones.computador else Icones.celular, stringResource(R.string.b_tamanho)) { fecha -> for ((t, w) in listOf(R.string.b_celular to 0, R.string.b_tablet to 768, R.string.b_computador to 1280)) Item(t, a.largura == w, if (a.largura == w) "✓" else if (w > 0) "$w" else "") { fecha(); a.largura = w; a.recarrega() } }
            IconButton({ painel = if (painel == null) Painel.CONSOLE else null }) { Box { Icone(Icones.terminal, if (painel != null) cores.azul else cores.texto, dito = stringResource(R.string.b_console)); if (a.erros > 0) Box(Modifier.align(Alignment.TopEnd).offset(3.dp, (-1).dp)) { Bolinha(cores.ruim, pluralStringResource(R.plurals.b_erros, a.erros, a.erros)) } } }
            IconButton(mostra, enabled = !nada) { Icone(Icones.camera, if (nada) cores.linha else cores.texto, dito = stringResource(R.string.b_mostrar)) }
        }
    }
}
/** O que a pessoa escreveu como endereço. null: não é do aparelho. */
private fun Aba.resolve(t: String): String? { val x = t.trim(); val origem = if (url.isEmpty()) null else url.substringBefore("://") + "://" + url.substringAfter("://").substringBefore('/')
    return when { x.isEmpty() -> null; x.startsWith("/") && origem != null -> origem + x; x.all { it.isDigit() } && x.length in 2..5 -> "http://localhost:$x/"; else -> Uri.parse(if ("://" in x) x else "http://$x").takeIf { it.host in listOf("localhost", "127.0.0.1", "0.0.0.0") }?.let { u -> "${u.scheme}://localhost${if (u.port > 0) ":${u.port}" else ""}${u.encodedPath.orEmpty().ifEmpty { "/" }}${u.encodedQuery?.let { "?$it" }.orEmpty()}${u.encodedFragment?.let { "#$it" }.orEmpty()}" } } }

@Composable private fun Endereco(a: Aba, locais: List<String>, vai: (String) -> Unit, sai: () -> Unit, menu: @Composable (() -> Unit) -> Unit) {
    var edita by remember { mutableStateOf<String?>(null) }; var lista by remember { mutableStateOf(false) }; val foco = androidx.compose.ui.platform.LocalFocusManager.current
    Row(Modifier.fillMaxWidth().height(60.dp).padding(horizontal = 4.dp), verticalAlignment = Alignment.CenterVertically) {
        IconButton(sai) { Icone(Icones.x, dito = stringResource(R.string.fechar)) }
        Row(Modifier.weight(1f).height(44.dp).clip(CircleShape).background(cores.caixa).padding(start = 16.dp, end = 4.dp), verticalAlignment = Alignment.CenterVertically) {
            Box(Modifier.weight(1f)) { val t = edita ?: Ver.curto(a.url); if (t.isEmpty()) Text(stringResource(R.string.b_endereco), fontSize = 15.sp, color = cores.fraco, maxLines = 1)
                BasicTextField(t, { edita = it }, Modifier.fillMaxWidth(), textStyle = Corpo.copy(color = cores.texto, fontSize = 15.sp), singleLine = true, cursorBrush = SolidColor(cores.azul), keyboardOptions = KeyboardOptions(KeyboardCapitalization.None, false, KeyboardType.Uri, ImeAction.Go), keyboardActions = KeyboardActions(onGo = { edita?.let(vai); edita = null; foco.clearFocus() })) }
            if (locais.size > 1) Box { Icone(Icones.baixo, cores.fraco, 36.dp.let { 20.dp }); Box(Modifier.matchParentSize().clickable { lista = true }); DropdownMenu(lista, { lista = false }, containerColor = cores.caixa) { for (l in locais) DropdownMenuItem({ Text(Ver.curto(l), fontSize = 15.sp) }, { lista = false; a.abre(l) }) } }
            IconButton({ a.recarrega() }, Modifier.size(40.dp)) { Icone(Icones.recarrega, cores.fraco, 20.dp, stringResource(R.string.recarregar)) }
        }
        Cardapio(Icones.pontos, stringResource(R.string.arq_mais), menu)
    }
}

/** No lugar da página: como rodar, o servidor subindo, ou por que ele não está lá. */
@Composable private fun SemPagina(a: Aba, s: ServidorLocal, jeitos: List<Locais.Jeito>?, temPagina: Boolean, daPagina: () -> Unit, sai: () -> Unit) {
    val app = LocalContext.current.app; val j = s.jeito; val parou = a.caiu || s.fim != null
    Column(Modifier.fillMaxSize().padding(16.dp), Arrangement.spacedBy(12.dp)) {
        if (s.rodando && j != null) {
            Row(verticalAlignment = Alignment.CenterVertically) { CircularProgressIndicator(Modifier.size(18.dp), strokeWidth = 2.dp); Text(stringResource(R.string.b_subindo), Modifier.padding(start = 12.dp), fontSize = 18.sp, fontWeight = FontWeight.SemiBold) }
            Text(j.nome, style = Mono, color = cores.fraco); Registro(s.saida, Modifier.weight(1f)); Borda(stringResource(R.string.b_parar), true, Modifier.fillMaxWidth()) { s.para() }; return@Column
        }
        Text(stringResource(if (parou) R.string.b_parou else R.string.b_rodar), fontSize = 22.sp, lineHeight = 28.sp, fontWeight = FontWeight.SemiBold)
        if (s.fim != null) { Registro((s.saida.trimEnd() + "\n\n" + s.fim).trim(), Modifier.weight(1f)); val texto = stringResource(R.string.b_nao_subiu, j?.nome.orEmpty()); Cheio(stringResource(R.string.b_pedir), true, Modifier.fillMaxWidth()) { Ver.escreve(app, a, "$texto\n```\n${s.saida.trimEnd().takeLast(3000)}\n${s.fim}\n```"); sai() } }
        val l = jeitos.orEmpty().take(if (s.fim != null) 2 else 6) // com a saída na tela, não cabem todos
        if (l.isEmpty() && jeitos != null) { Text(stringResource(R.string.b_nenhum), style = Corpo, color = cores.fraco); val texto = stringResource(R.string.b_rode); Cheio(stringResource(R.string.b_pedir_rodar), true, Modifier.fillMaxWidth()) { Ver.escreve(app, a, texto); sai() } }
        else if (l.isNotEmpty()) { if (!app.linux.instalado) Text(stringResource(R.string.b_linux), style = Corpo, color = cores.ruim); Cartao { l.forEachIndexed { i, x -> if (i > 0) Risca(); LinhaDoCartao(Icones.play, x.nome, if (x.linha.contains(" install && ")) stringResource(R.string.b_instala) else "", seta = null, forte = i == 0) { s.inicia(x) } } } }
        if (temPagina) Cartao { LinhaDoCartao(Icones.pagina, stringResource(R.string.b_sem_servidor), stringResource(R.string.b_sem_servidor_d), seta = null) { daPagina() } }
    }
}
@Composable private fun Registro(t: String, modifier: Modifier) { val rola = rememberScrollState(); LaunchedEffect(t) { rola.scrollTo(rola.maxValue) }
    Box(modifier.fillMaxWidth().clip(RoundedCornerShape(12.dp)).background(cores.caixa).verticalScroll(rola).padding(14.dp)) { SelectionContainer { Text(t.ifBlank { "…" }, style = Mono.copy(fontSize = 13.sp, lineHeight = 19.sp)) } } }

enum class Painel { CONSOLE, SERVIDOR }
@Composable private fun ColumnScope.DoPainel(p: Painel, a: Aba, s: ServidorLocal, troca: (Painel?) -> Unit, sai: () -> Unit) {
    val app = LocalContext.current.app; val corrige = stringResource(R.string.corrige)
    Row(Modifier.fillMaxWidth().padding(start = 12.dp, end = 4.dp), Arrangement.spacedBy(8.dp), Alignment.CenterVertically) {
        FilterChip(p == Painel.CONSOLE, { troca(Painel.CONSOLE) }, { Text(stringResource(R.string.b_console)) }); if (s.jeito != null) FilterChip(p == Painel.SERVIDOR, { troca(Painel.SERVIDOR) }, { Text(stringResource(R.string.b_servidor)) })
        Spacer(Modifier.weight(1f)); if (p == Painel.CONSOLE && a.erros > 0) TextButton({ Ver.escreve(app, a, corrige + "\n" + a.console.filter { it.nivel == DoConsole.Nivel.ERRO }.map { it.texto }.distinct().takeLast(20).joinToString("\n") { "- $it" }); sai() }) { Text(pluralStringResource(R.plurals.erros, a.erros, a.erros), fontSize = 14.sp) }
        IconButton({ troca(null) }) { Icone(Icones.x, cores.fraco, 20.dp, stringResource(R.string.fechar)) }
    }
    if (p == Painel.SERVIDOR) { Registro(s.saida, Modifier.weight(1f).padding(12.dp, 0.dp, 12.dp, 12.dp)); return }
    val lista = rememberLazyListState(); LaunchedEffect(a.console.size) { if (a.console.isNotEmpty()) lista.scrollToItem(a.console.size - 1) }
    SelectionContainer(Modifier.weight(1f)) { LazyColumn(Modifier.fillMaxSize(), lista) {
        if (a.console.isEmpty()) item { Text(stringResource(R.string.b_console_vazio), Modifier.padding(16.dp), fontSize = 14.sp, color = cores.fraco) }
        items(a.console.toList()) { x -> Text(x.texto, Modifier.fillMaxWidth().background(if (x.nivel == DoConsole.Nivel.ERRO) cores.fundoRuim else cores.fundo).padding(16.dp, 6.dp), style = Mono.copy(fontSize = 13.sp, lineHeight = 18.sp), color = when (x.nivel) { DoConsole.Nivel.ERRO -> cores.ruim; DoConsole.Nivel.AVISO -> cores.numero; DoConsole.Nivel.MEU -> cores.azul; else -> cores.texto }) }
    } }
    var js by remember { mutableStateOf("") }
    Row(Modifier.fillMaxWidth().background(cores.caixa).padding(horizontal = 16.dp), verticalAlignment = Alignment.CenterVertically) { Text("›", color = cores.azul, fontSize = 18.sp)
        Box(Modifier.weight(1f).padding(10.dp, 12.dp)) { if (js.isEmpty()) Text("JavaScript", style = Mono, color = cores.fraco)
            BasicTextField(js, { js = it }, Modifier.fillMaxWidth(), textStyle = Mono.copy(color = cores.texto), singleLine = true, cursorBrush = SolidColor(cores.azul), keyboardOptions = KeyboardOptions(KeyboardCapitalization.None, false, KeyboardType.Ascii, ImeAction.Send), keyboardActions = KeyboardActions(onSend = {
                val t = js.trim(); if (t.isNotEmpty()) { a.diz(DoConsole.Nivel.MEU, "› $t"); js = ""
                    // eval devolve o valor da última expressão; um objeto vira JSON, e um erro vira texto em vez de sumir.
                    a.web?.evaluateJavascript("(()=>{try{const v=(0,eval)(${kotlinx.serialization.json.JsonPrimitive(t)});if(v===undefined)return 'undefined';try{return typeof v==='string'?v:(JSON.stringify(v)??String(v))}catch{return String(v)}}catch(e){return String(e)}})()") { r -> a.diz(DoConsole.Nivel.FALA, runCatching { (kotlinx.serialization.json.Json.parseToJsonElement(r) as kotlinx.serialization.json.JsonPrimitive).content }.getOrDefault(r)) } } })) } }
}
