package dev.newcodex.app

import android.annotation.SuppressLint
import android.content.Intent
import android.os.Bundle
import android.webkit.*
import androidx.activity.ComponentActivity
import androidx.activity.compose.setContent
import androidx.activity.enableEdgeToEdge
import androidx.compose.foundation.layout.*
import androidx.compose.material3.*
import androidx.compose.runtime.*
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.res.pluralStringResource
import androidx.compose.ui.res.stringResource
import androidx.compose.ui.text.font.FontWeight
import androidx.compose.ui.unit.dp
import androidx.compose.ui.unit.sp
import androidx.compose.ui.viewinterop.AndroidView
import dev.newcodex.nucleo.Segredos
import java.io.File

/** A página do projeto, rodando de verdade. Os arquivos são lidos na hora, sem servidor: não há porta aberta para outro app. */
class Ver : ComponentActivity() {
    private var web: WebView? = null

    @SuppressLint("SetJavaScriptEnabled")
    override fun onCreate(savedInstanceState: Bundle?) {
        super.onCreate(savedInstanceState)
        enableEdgeToEdge()
        val projeto = intent.getStringExtra("projeto") ?: return finish()
        val pasta = app.pastaDe(projeto).canonicalFile
        val servidor = intent.getStringExtra("servidor")
        val pagina = paginaDe(pasta) ?: if (servidor == null) return finish() else pasta
        val raiz = pagina.parentFile!!
        // Um endereço por projeto: o que um guarda no aparelho (localStorage) o outro não vê. ".invalid" nunca existe na internet.
        val host = if (servidor != null) "localhost" else "p${java.util.UUID.nameUUIDFromBytes(projeto.encodeToByteArray())}.newcodex.invalid"
        val inicio = servidor ?: "https://$host/${pagina.name}"
        val erros = mutableStateListOf<String>()
        setContent {
            Folha {
                Column(Modifier.fillMaxSize().safeDrawingPadding()) {
                    Row(Modifier.fillMaxWidth().height(56.dp).padding(horizontal = 8.dp), verticalAlignment = Alignment.CenterVertically) {
                        IconButton(::finish) { Icone(Icones.volta, dito = stringResource(R.string.voltar)) }
                        Text(projeto, Modifier.weight(1f).padding(start = 4.dp), fontSize = 17.sp, fontWeight = FontWeight.SemiBold, maxLines = 1)
                        IconButton({ erros.clear(); web?.loadUrl(inicio) }) { Icone(Icones.recarrega, dito = stringResource(R.string.recarregar)) }
                    }
                    AndroidView({ c -> WebView(c).apply {
                        web = this
                        settings.javaScriptEnabled = true; settings.domStorageEnabled = true; settings.mediaPlaybackRequiresUserGesture = false
                        settings.allowFileAccess = false; settings.allowContentAccess = false
                        settings.cacheMode = WebSettings.LOAD_NO_CACHE
                        webViewClient = object : WebViewClient() {
                            override fun shouldInterceptRequest(view: WebView, request: WebResourceRequest) = if (request.url.host == host && servidor == null) arquivo(raiz, request.url.path.orEmpty()) else null
                            override fun shouldOverrideUrlLoading(view: WebView, request: WebResourceRequest): Boolean {
                                if (request.url.host == host) return false
                                if (request.isForMainFrame && request.hasGesture() && request.url.scheme in listOf("https", "http")) runCatching { startActivity(Intent(Intent.ACTION_VIEW, request.url)) }
                                return request.isForMainFrame
                            }
                            // Sem isto, uma página que esgota a memória levaria o app inteiro, com o agente trabalhando.
                            override fun onRenderProcessGone(view: WebView, detail: RenderProcessGoneDetail): Boolean { web = null; finish(); return true }
                        }
                        webChromeClient = object : WebChromeClient() {
                            override fun onConsoleMessage(m: ConsoleMessage): Boolean { if (m.messageLevel() == ConsoleMessage.MessageLevel.ERROR && erros.size < 20) erros += "${m.message().take(500)} (${m.sourceId().substringAfter("$host/")}:${m.lineNumber()})"; return true }
                        }
                        loadUrl(inicio)
                    } }, Modifier.weight(1f).fillMaxWidth())
                    if (erros.isNotEmpty()) Box(Modifier.fillMaxWidth().padding(16.dp, 8.dp)) { Cheio(pluralStringResource(R.plurals.erros, erros.size, erros.size), modifier = Modifier.fillMaxWidth()) {
                        startActivity(Intent(this@Ver, Principal::class.java).setAction(CORRIGE).putExtra("erros", getString(R.string.corrige) + "\n" + erros.distinct().joinToString("\n") { "- $it" })); finish()
                    } }
                }
            }
        }
    }
    override fun onPause() { super.onPause(); web?.onPause() }
    override fun onResume() { super.onResume(); web?.onResume() }
    override fun onDestroy() { web?.destroy(); web = null; super.onDestroy() }

    companion object {
        const val CORRIGE = "dev.newcodex.app.CORRIGE"
        fun abre(c: android.content.Context, m: Motor) = c.startActivity(Intent(c, Ver::class.java).putExtra("projeto", m.projeto).putExtra("servidor", m.servidor()))
        fun paginaDe(pasta: File): File? = listOf("index.html", "public/index.html", "dist/index.html", "src/index.html", "www/index.html").map(pasta::resolve).firstOrNull { it.isFile }
        private val TIPOS = mapOf("html" to "text/html", "htm" to "text/html", "js" to "text/javascript", "mjs" to "text/javascript", "css" to "text/css", "json" to "application/json", "svg" to "image/svg+xml", "png" to "image/png", "jpg" to "image/jpeg", "jpeg" to "image/jpeg", "gif" to "image/gif", "webp" to "image/webp",
            "wasm" to "application/wasm", "mp3" to "audio/mpeg", "ogg" to "audio/ogg", "wav" to "audio/wav", "mp4" to "video/mp4", "woff2" to "font/woff2", "woff" to "font/woff", "ttf" to "font/ttf", "ico" to "image/x-icon", "txt" to "text/plain", "glb" to "model/gltf-binary")
        private fun nada() = WebResourceResponse("text/plain", "utf-8", 404, "Not Found", emptyMap(), "".byteInputStream())
        internal fun arquivo(raiz: File, caminho: String): WebResourceResponse {
            val f = raiz.resolve(caminho.trimStart('/')).canonicalFile.let { if (it.isDirectory) it.resolve("index.html") else it }
            if (!f.toPath().startsWith(raiz.canonicalFile.toPath()) || !f.isFile || Segredos.ehEnv(f.name)) return nada()
            val tipo = TIPOS[f.extension.lowercase()] ?: "application/octet-stream"
            return WebResourceResponse(tipo, if (tipo.startsWith("text/") || tipo.endsWith("json") || tipo.endsWith("xml")) "utf-8" else null, f.inputStream())
        }
    }
}
