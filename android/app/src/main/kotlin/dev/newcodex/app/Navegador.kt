package dev.newcodex.app

import android.annotation.SuppressLint
import android.app.Presentation
import android.graphics.Bitmap
import android.graphics.Canvas
import android.graphics.PixelFormat
import android.hardware.display.DisplayManager
import android.media.ImageReader
import android.os.Bundle
import android.util.Base64
import android.webkit.*
import dev.newcodex.nucleo.*
import java.io.ByteArrayOutputStream
import java.io.File
import java.util.UUID
import kotlinx.coroutines.*
import kotlinx.coroutines.sync.Mutex
import kotlinx.coroutines.sync.withLock
import kotlinx.serialization.json.*

/**
 * O navegador com que o agente vê a página que fez. Roda numa tela virtual, que só o app enxerga: assim animação, canvas e WebGL
 * funcionam e aparecem na imagem, com o celular bloqueado ou noutro app. Um de cada vez.
 */
class Navegador(private val app: App) {
    private val vez = Mutex()

    suspend fun abre(raiz: File, a: Args): JsonElement = vez.withLock { withContext(Dispatchers.Main) {
        val pedido = a.texto("path")!!
        val servidor = pedido.takeIf { p -> android.net.Uri.parse(p).let { it.scheme == "http" && it.host in listOf("localhost", "127.0.0.1") } }
        val f = raiz.resolve(if (servidor != null) "." else pedido.trimStart('/')).canonicalFile
        if (servidor == null) require(f.toPath().startsWith(raiz.canonicalFile.toPath()) && f.isFile) { "$f is not a file of the project" }
        if (servidor == null) require(f.extension.lowercase() in listOf("html", "htm", "svg")) { "check_page opens .html, .htm and .svg files" }
        // A mesma raiz da tela Ver, para "/estilo.css" achar o mesmo arquivo.
        val base = Ver.paginaDe(raiz)?.parentFile?.canonicalFile?.takeIf { f.toPath().startsWith(it.toPath()) } ?: raiz.canonicalFile
        val largo = (a["wide"] as? JsonPrimitive)?.booleanOrNull == true
        val (w, h, dpi) = if (largo) Triple(1280, 800, 160) else Triple(618, 1338, 240)
        val leitor = ImageReader.newInstance(w, h, PixelFormat.RGBA_8888, 3)
        val tela = app.getSystemService(DisplayManager::class.java).createVirtualDisplay("newcodex", w, h, dpi, leitor.surface, DisplayManager.VIRTUAL_DISPLAY_FLAG_OWN_CONTENT_ONLY or DisplayManager.VIRTUAL_DISPLAY_FLAG_PRESENTATION)
        var web: WebView? = null; var janela: Presentation? = null
        try {
            val linhas = ArrayList<String>()
            // Endereço próprio: testar não mexe no que a pessoa salvou usando a página.
            val host = servidor?.let { android.net.Uri.parse(it).host!! } ?: "t${UUID.randomUUID()}.newcodex.invalid"
            val abriu = CompletableDeferred<Unit>()
            janela = object : Presentation(app, tela.display) {
                override fun onCreate(savedInstanceState: Bundle?) { super.onCreate(savedInstanceState); setContentView(monta(this.context, base, host, linhas, abriu).also { web = it }) }
            }.apply { show() }
            val w0 = web!!
            w0.loadUrl(servidor ?: "https://$host/" + f.relativeTo(base).invariantSeparatorsPath.split('/').joinToString("/") { android.net.Uri.encode(it) })
            if (withTimeoutOrNull(20_000) { abriu.await() } == null) linhas += "[the page did not finish loading in 20s]"
            delay((((a["wait_ms"] as? JsonPrimitive)?.intOrNull) ?: 1000).coerceIn(0, 20_000).toLong())
            val devolveu = a.texto("script")?.takeIf { it.isNotBlank() }?.let { s -> roda(w0, s).also { delay(200) } }
            val foto = foto(leitor, w0, w, h)
            buildJsonArray {
                addJsonObject { put("type", "input_text"); put("text", listOfNotNull("Opened ${servidor ?: f.relativeTo(raiz.canonicalFile)} at ${(w * 160 / dpi)}x${h * 160 / dpi}.", devolveu?.let { "Script result: $it" }, if (linhas.isEmpty()) "No console errors." else "Console:\n${linhas.joinToString("\n")}").joinToString("\n")) }
                if (foto != null) addJsonObject { put("type", "input_image"); put("image_url", "data:image/jpeg;base64,$foto") }
            }
        } finally { janela?.dismiss(); web?.destroy(); tela.release(); leitor.close() }
    } }

    @SuppressLint("SetJavaScriptEnabled")
    private fun monta(c: android.content.Context, base: File, host: String, linhas: MutableList<String>, abriu: CompletableDeferred<Unit>) = WebView(c).apply {
        settings.javaScriptEnabled = true; settings.domStorageEnabled = true; settings.allowFileAccess = false; settings.allowContentAccess = false; settings.mediaPlaybackRequiresUserGesture = true
        settings.cacheMode = WebSettings.LOAD_NO_CACHE
        webViewClient = object : WebViewClient() {
            override fun shouldInterceptRequest(view: WebView, request: WebResourceRequest) = if (request.url.host == host && request.url.scheme == "https") Ver.arquivo(base, request.url.path.orEmpty()).also { if (it.statusCode == 404 && request.url.path != "/favicon.ico") synchronized(linhas) { linhas += "[404] ${request.url.path}" } } else null
            override fun shouldOverrideUrlLoading(view: WebView, request: WebResourceRequest) = request.isForMainFrame && request.url.host != host
            override fun onPageFinished(view: WebView, url: String?) { abriu.complete(Unit) }
            override fun onRenderProcessGone(view: WebView, detail: RenderProcessGoneDetail): Boolean { abriu.completeExceptionally(IllegalArgumentException("the page crashed the browser, probably out of memory")); return true }
        }
        webChromeClient = object : WebChromeClient() {
            override fun onConsoleMessage(m: ConsoleMessage): Boolean { if (linhas.size < 50) linhas += "[${m.messageLevel().name.lowercase()}] ${m.message().take(600)} (${m.sourceId().substringAfter("$host/").take(80)}:${m.lineNumber()})"; return true }
            // Sem ninguém para responder: segue como se a pessoa tivesse aceitado, e o agente fica sabendo.
            override fun onJsAlert(v: WebView, u: String, m: String, r: JsResult): Boolean { linhas += "[alert] ${m.take(300)}"; r.confirm(); return true }
            override fun onJsConfirm(v: WebView, u: String, m: String, r: JsResult): Boolean { linhas += "[confirm, answered yes] ${m.take(300)}"; r.confirm(); return true }
            override fun onJsPrompt(v: WebView, u: String, m: String, d: String?, r: JsPromptResult): Boolean { linhas += "[prompt, answered with its default] ${m.take(300)}"; r.confirm(d.orEmpty()); return true }
        }
    }

    private suspend fun avalia(w: WebView, js: String): String = CompletableDeferred<String>().let { d -> w.evaluateJavascript(js) { d.complete(it.orEmpty()) }; withTimeoutOrNull(10_000) { d.await() } ?: "null" }

    /** evaluateJavascript não espera promessas: o resultado fica numa variável, e perguntamos por ela. */
    private suspend fun roda(w: WebView, script: String): String {
        val v = "__nc${UUID.randomUUID().toString().take(8)}"
        avalia(w, "(()=>{const p=r=>{let t;try{t=typeof r==='string'?r:JSON.stringify(r)}catch(e){t=String(r)}window.$v=t===undefined?'undefined':t};try{Object.getPrototypeOf(async function(){}).constructor(${JsonPrimitive(script)})().then(p,e=>p('Error: '+(e&&e.stack||e)))}catch(e){p('Error: '+e)}})()")
        repeat(200) { val r = avalia(w, "window.$v"); if (r != "null") return runCatching { Json.parseToJsonElement(r).jsonPrimitive.content }.getOrDefault(r).take(10_000); delay(100) }
        return "(no result after 20s)"
    }

    private fun foto(leitor: ImageReader, web: WebView, w: Int, h: Int): String? {
        val b: Bitmap = leitor.acquireLatestImage()?.use { i ->
            val p = i.planes[0]; val larga = p.rowStride / p.pixelStride
            Bitmap.createBitmap(larga, h, Bitmap.Config.ARGB_8888).apply { copyPixelsFromBuffer(p.buffer) }.let { if (larga == w) it else Bitmap.createBitmap(it, 0, 0, w, h) }
        } ?: runCatching { Bitmap.createBitmap(w, h, Bitmap.Config.ARGB_8888).also { web.draw(Canvas(it)) } }.getOrNull() ?: return null
        return Base64.encodeToString(ByteArrayOutputStream().also { b.compress(Bitmap.CompressFormat.JPEG, 85, it) }.toByteArray(), Base64.NO_WRAP)
    }
}
