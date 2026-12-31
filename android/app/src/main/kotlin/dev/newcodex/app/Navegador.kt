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
        val leitor = Olheiro(w, h)
        val tela = app.getSystemService(DisplayManager::class.java).createVirtualDisplay("newcodex", w, h, dpi, leitor.superficie, DisplayManager.VIRTUAL_DISPLAY_FLAG_OWN_CONTENT_ONLY or DisplayManager.VIRTUAL_DISPLAY_FLAG_PRESENTATION)
        var web: WebView? = null; var janela: Presentation? = null
        try {
            val linhas = ArrayList<String>()
            // Endereço próprio: testar não mexe no que a pessoa salvou usando a página.
            val host = servidor?.let { android.net.Uri.parse(it).host!! } ?: "t${UUID.randomUUID()}.newcodex.invalid"
            val abriu = CompletableDeferred<Unit>()
            janela = object : Presentation(app, tela.display) {
                override fun onCreate(savedInstanceState: Bundle?) { super.onCreate(savedInstanceState); setContentView(monta(this.context, base, host, Vista(linhas), abriu).also { web = it }) }
            }.apply { show() }
            val w0 = web!!
            w0.loadUrl(servidor ?: "https://$host/" + f.relativeTo(base).invariantSeparatorsPath.split('/').joinToString("/") { android.net.Uri.encode(it) })
            if (withTimeoutOrNull(20_000) { abriu.await() } == null) linhas += "[the page did not finish loading in 20s]"
            delay((((a["wait_ms"] as? JsonPrimitive)?.intOrNull) ?: 1000).coerceIn(0, 20_000).toLong())
            val devolveu = a.texto("script")?.takeIf { it.isNotBlank() }?.let { s -> roda(w0, s).also { delay(200) } }
            val foto = leitor.foto(w0, w, h).let { withContext(Dispatchers.Default) { emJpeg(it) } }
            buildJsonArray {
                addJsonObject { put("type", "input_text"); put("text", listOfNotNull("Opened ${servidor ?: f.relativeTo(raiz.canonicalFile)} at ${(w * 160 / dpi)}x${h * 160 / dpi}.", devolveu?.let { "Script result: $it" }, if (linhas.isEmpty()) "No console errors." else "Console:\n${linhas.joinToString("\n")}").joinToString("\n")) }
                if (foto != null) addJsonObject { put("type", "input_image"); put("image_url", "data:image/jpeg;base64,$foto") }
            }
        } finally { janela?.dismiss(); web?.destroy(); tela.release(); leitor.close() }
    } }

    /** O que a página disse e pediu. `hosts`: os de fora que ela pode alcançar; null, todos. */
    private class Vista(val linhas: MutableList<String>, val hosts: Set<String>? = null) { val bloqueados = java.util.concurrent.ConcurrentHashMap<String, Int>(); var pedidos = 0 }

    /** Guarda sempre o último quadro desenhado: numa tela parada não chega outro, e um leitor cheio pararia o navegador. */
    private class Olheiro(private val w: Int, private val h: Int) : AutoCloseable {
        private val leitor = ImageReader.newInstance(w, h, PixelFormat.RGBA_8888, 3)
        private var atual: android.media.Image? = null
        val superficie get() = leitor.surface!!
        init { leitor.setOnImageAvailableListener({ l -> l.acquireLatestImage()?.let { atual?.close(); atual = it } }, android.os.Handler(android.os.Looper.getMainLooper())) }
        /** `cw` e `ch`: só este canto, que é onde a página está. */
        fun foto(web: WebView, cw: Int, ch: Int): Bitmap = atual?.let { i ->
            val p = i.planes[0]; p.buffer.rewind()
            Bitmap.createBitmap(p.rowStride / p.pixelStride, h, Bitmap.Config.ARGB_8888).apply { copyPixelsFromBuffer(p.buffer) }.let { Bitmap.createBitmap(it, 0, 0, minOf(cw, w), minOf(ch, h)) }
        } ?: Bitmap.createBitmap(cw, ch, Bitmap.Config.ARGB_8888).also { web.draw(Canvas(it)) }
        override fun close() { leitor.setOnImageAvailableListener(null, null); atual?.close(); atual = null; leitor.close() }
    }
    private fun emJpeg(b: Bitmap) = Base64.encodeToString(ByteArrayOutputStream().also { b.compress(Bitmap.CompressFormat.JPEG, 88, it) }.toByteArray(), Base64.NO_WRAP)

    /** Uma página aberta numa tela virtual, um pixel dela por pixel da imagem. */
    private suspend fun <T> comPagina(w: Int, h: Int, base: File, host: String, v: Vista, faz: suspend (WebView, Olheiro, CompletableDeferred<Unit>) -> T): T {
        val olho = Olheiro(w, h); val abriu = CompletableDeferred<Unit>(); var web: WebView? = null; var janela: Presentation? = null
        val tela = app.getSystemService(DisplayManager::class.java).createVirtualDisplay("newcodex-jogo", w, h, 160, olho.superficie, DisplayManager.VIRTUAL_DISPLAY_FLAG_OWN_CONTENT_ONLY or DisplayManager.VIRTUAL_DISPLAY_FLAG_PRESENTATION)
        try {
            janela = object : Presentation(app, tela.display) { override fun onCreate(savedInstanceState: Bundle?) { super.onCreate(savedInstanceState)
                setContentView(android.widget.FrameLayout(this.context).also { c -> c.addView(monta(this.context, base, host, v, abriu).also { web = it }, android.widget.FrameLayout.LayoutParams(w, h)) }) } }.apply { show() }
            return faz(web!!, olho, abriu)
        } finally { janela?.dismiss(); web?.destroy(); tela.release(); olho.close() }
    }

    /** Um SVG sai no tamanho dele, com o fundo transparente e sem rodar script de dentro dele; um HTML, como aparece numa janela. */
    suspend fun desenha(raiz: File, a: Args): ByteArray = vez.withLock { withContext(Dispatchers.Main) {
        val f = raiz.resolve(a.texto("path")!!).canonicalFile; val svg = f.extension.equals("svg", true)
        val (nw, nh) = if (svg) tamanhoDoSvg(withContext(Dispatchers.IO) { f.readText() }) else 1280 to 800
        fun lado(k: String, padrao: Int) = ((a[k] as? JsonPrimitive)?.intOrNull ?: padrao).coerceIn(16, 2400)
        val w = lado("width", nw); val h = lado("height", nh); val host = "d${UUID.randomUUID()}.newcodex.invalid"; val base = if (f.toPath().startsWith(raiz.canonicalFile.toPath())) raiz.canonicalFile else f.parentFile!!
        comPagina(w, h, base, host, Vista(ArrayList())) { web, olho, abriu ->
            val onde = "https://$host/" + f.relativeTo(base).invariantSeparatorsPath.split('/').joinToString("/") { android.net.Uri.encode(it) }
            if (svg) { web.setBackgroundColor(android.graphics.Color.TRANSPARENT); web.loadDataWithBaseURL("https://$host/", "<body style=\"margin:0;background:transparent\"><img src=\"$onde\" style=\"display:block;width:${w}px;height:${h}px\">", "text/html", "utf-8", null) } else web.loadUrl(onde)
            withTimeoutOrNull(20_000) { abriu.await() }; delay(if (svg) 300 else 1500)
            val b = if (svg) Bitmap.createBitmap(w, h, Bitmap.Config.ARGB_8888).also { web.draw(Canvas(it)) } else olho.foto(web, w, h)
            withContext(Dispatchers.Default) { ByteArrayOutputStream().also { b.compress(Bitmap.CompressFormat.PNG, 100, it) }.toByteArray() }
        }
    } }
    private fun tamanhoDoSvg(t: String): Pair<Int, Int> {
        val tag = Regex("<svg\\b[^>]*>", RegexOption.IGNORE_CASE).find(t)?.value.orEmpty()
        val caixa = Regex("viewBox\\s*=\\s*[\"']([^\"']+)").find(tag)?.groupValues?.get(1)?.trim()?.split(Regex("[\\s,]+"))?.mapNotNull { it.toDoubleOrNull() }.orEmpty()
        fun n(k: String) = Regex("\\s$k\\s*=\\s*[\"']([\\d.]+)(?:px)?[\"']").find(tag)?.groupValues?.get(1)?.toDoubleOrNull()
        val w = n("width") ?: caixa.getOrNull(2) ?: 1024.0; val h = n("height") ?: caixa.getOrNull(3) ?: 1024.0; val e = minOf(1.0, 2400 / maxOf(w, h, 1.0))
        return maxOf(16, (w * e).toInt()) to maxOf(16, (h * e).toInt())
    }

    // ---------- jogar ----------

    /** play_game: a página roda de verdade, com a placa de vídeo do celular. Teclas e toques são eventos do sistema; o mouse, que o Android não deixa um app imitar por inteiro, é feito por script. */
    suspend fun joga(raiz: File, a: Args, anda: (String) -> Unit): JsonElement {
        val passos = Jogo.confere(a)
        val url = a.texto("url")?.takeIf { it.isNotBlank() }; val caminho = a.texto("path")?.takeIf { it.isNotBlank() }
        require((url == null) != (caminho == null)) { "give either \"path\" (an .html file or a folder with index.html) or \"url\" (a dev server on localhost)" }
        val locais = setOf("localhost", "127.0.0.1"); val topo = raiz.canonicalFile
        if (url != null) require(android.net.Uri.parse(url).let { it.scheme == "http" && it.host in locais }) { "url must be http://localhost or 127.0.0.1, with the port of a dev server you started" }
        val busca = caminho?.let { it.substring(it.substringBefore('?').substringBefore('#').length) }.orEmpty()
        val alvo = caminho?.let { topo.resolve(it.removeSuffix(busca)).canonicalFile }
        if (alvo != null) require(alvo.toPath().startsWith(topo.toPath()) && (alvo.isFile && alvo.extension.lowercase() in listOf("html", "htm") || alvo.resolve("index.html").isFile)) { "path must be an .html file or a folder with index.html, inside the project" }
        val hosts = (a["hosts"] as? JsonArray).orEmpty().map { textoDe(it).lowercase() }
        val w = (a["width"] as? JsonPrimitive)?.intOrNull ?: 1280; val h = (a["height"] as? JsonPrimitive)?.intOrNull ?: 720
        require(w in 200..2560 && h in 200..2560) { "width and height must be 200 to 2560" }
        val base = if (alvo == null) topo else if (alvo.isDirectory) alvo else Ver.paginaDe(topo)?.parentFile?.canonicalFile?.takeIf { alvo.toPath().startsWith(it.toPath()) } ?: topo
        val host = if (url != null) android.net.Uri.parse(url).host!! else "j${UUID.randomUUID()}.newcodex.invalid"
        val inicio = url ?: "https://$host/" + (if (alvo!!.isDirectory) "" else alvo.relativeTo(base).invariantSeparatorsPath.split('/').joinToString("/") { android.net.Uri.encode(it) }) + busca
        return vez.withLock { withContext(Dispatchers.Main) {
            val v = Vista(ArrayList(), hosts.toSet() + locais)
            comPagina(maxOf(w, passos.maxOf { it.largura }), maxOf(h, passos.maxOf { it.altura }), base, host, v) { web, olho, abriu ->
                val p = Partida(web, olho, v, w, h, inicio)
                val comeco = System.currentTimeMillis(); web.loadUrl(inicio)
                val carregou = withTimeoutOrNull(20_000) { abriu.await() } != null; val carga = System.currentTimeMillis() - comeco
                p.prepara()
                val ditos = ArrayList<String>(); var feitos = 0; var parou = ""; val t0 = System.currentTimeMillis()
                try { for ((i, x) in passos.withIndex()) {
                    if (System.currentTimeMillis() - t0 > Jogo.TEMPO) { parou = "stopped before step ${i + 1}: the time limit of ${Jogo.TEMPO / 1000}s is over"; break }
                    anda("${i + 1}/${passos.size} ${x.descreve().take(80)}")
                    try { p.faz(x)?.let { ditos += "${i + 1} ${x.faz}: ${it.take(4000)}" } } catch (e: IllegalArgumentException) { ditos += "${i + 1} ${x.faz}: failed: ${e.message?.take(600)}" }
                    feitos++
                } } finally { p.soltaTudo() }
                val quadros = p.quadros(); val tela = avalia(web, "(()=>{const c=[...document.querySelectorAll('canvas')].sort((a,b)=>b.clientWidth*b.clientHeight-a.clientWidth*a.clientHeight)[0];return c?c.width+'x'+c.height+', shown at '+c.clientWidth+'x'+c.clientHeight:''})()").trim('"')
                val erros = synchronized(v.linhas) { v.linhas.groupingBy { it }.eachCount().map { (l, n) -> "- $l${if (n > 1) " [x$n]" else ""}" } }
                val cabeca = listOfNotNull("Played ${caminho ?: url} at ${w}x$h on the phone. ${if (carregou) "Loaded in $carga ms." else "The page did not finish loading in 20s."}${if (p.pronta == false) " window.__ready never became true in 15s." else ""}",
                    "Steps done: $feitos of ${passos.size}, in ${"%.1f".format(java.util.Locale.US, (System.currentTimeMillis() - t0) / 1000.0)}s.${if (parou.isEmpty()) "" else " Not finished: $parou."}", ditos.joinToString("\n").ifEmpty { null },
                    if (erros.isEmpty()) "No uncaught exceptions and no console messages." else "Console:\n${erros.joinToString("\n")}",
                    if (v.bloqueados.isEmpty()) null else "Not loaded, because other hosts are off: ${v.bloqueados.entries.joinToString { "${it.key} [x${it.value}]" }}. If the game needs one, pass it in hosts.",
                    Jogo.tempos(quadros), if (tela.isEmpty()) "No canvas in the page." else "Largest canvas: $tela.").joinToString("\n")
                withContext(Dispatchers.Default) { buildJsonArray {
                    addJsonObject { put("type", "input_text"); put("text", cabeca) }
                    p.fotos.forEachIndexed { i, (nome, l, rotulos) ->
                        val fatos = Jogo.fatos(l.map { b -> IntArray(b.width * b.height).also { b.getPixels(it, 0, b.width, 0, 0, b.width, b.height) } }); val folha = junta(l, rotulos)
                        addJsonObject { put("type", "input_text"); put("text", "Image ${i + 1}${nome?.let { " (${it.take(60)})" }.orEmpty()}, ${if (l.size > 1) "${l.size} frames, " else ""}${folha.width}x${folha.height}${fatos.joinToString("") { "\n- $it" }}") }
                        addJsonObject { put("type", "input_image"); put("image_url", "data:image/jpeg;base64,${emJpeg(folha)}") }
                    }
                } }
            }
        } }
    }
    /** Os quadros numa folha só, com o rótulo acima de cada um: por cima, taparia o placar. */
    private fun junta(l: List<Bitmap>, rotulos: List<String>): Bitmap {
        val colunas = if (l.size > 1) minOf(4, kotlin.math.ceil(kotlin.math.sqrt(l.size.toDouble())).toInt()) else 1; val linhas = (l.size + colunas - 1) / colunas; val faixa = if (l.size > 1) 20 else 0
        val e = minOf(1f, 1600f / (l[0].width * colunas), 1600f / (l[0].height * linhas)); val w = (l[0].width * e).toInt(); val h = (l[0].height * e).toInt()
        if (l.size == 1 && e == 1f) return l[0]
        return Bitmap.createBitmap(w * colunas, (h + faixa) * linhas, Bitmap.Config.ARGB_8888).also { b -> val c = Canvas(b); val t = android.graphics.Paint().apply { color = android.graphics.Color.WHITE; textSize = 14f; isAntiAlias = true }; val liso = android.graphics.Paint(android.graphics.Paint.FILTER_BITMAP_FLAG)
            l.forEachIndexed { i, q -> val x = i % colunas * w; val y = i / colunas * (h + faixa); if (faixa > 0) c.drawText(rotulos[i], x + 4f, y + 15f, t); c.drawBitmap(q, null, android.graphics.Rect(x, y + faixa, x + w, y + faixa + h), liso) } }
    }

    private inner class Partida(private val web: WebView, private val olho: Olheiro, private val v: Vista, private var w: Int, private var h: Int, private val inicio: String) {
        val fotos = ArrayList<Triple<String?, List<Bitmap>, List<String>>>()
        var pronta: Boolean? = null
        private val seguras = LinkedHashMap<String, Tecla>(); private var repete: Job? = null
        private var mx = 0.0; private var my = 0.0; private var botoes = 0
        private val escopo = CoroutineScope(Dispatchers.Main + SupervisorJob())

        suspend fun prepara() {
            web.requestFocus()
            if (avalia(web, "'__ready' in window") == "true") { pronta = false; val ate = System.currentTimeMillis() + 15_000; while (pronta == false && System.currentTimeMillis() < ate) { pronta = roda(web, "return Boolean(await Promise.race([Promise.resolve(window.__ready), new Promise(r=>setTimeout(r,100,false))]))") == "true"; delay(30) } }
            delay(50)
        }
        suspend fun quadros(): List<Double> = runCatching { Json.parseToJsonElement(avalia(web, "window.__ncq?window.__ncq.t:[]")).jsonArray.mapNotNull { (it as? JsonPrimitive)?.doubleOrNull } }.getOrDefault(emptyList())
        /** O que nós fazemos na página não conta como quadro lento do jogo. */
        private suspend fun <T> parado(faz: suspend () -> T): T { avalia(web, "window.__ncq&&(window.__ncq.pausa=true)"); try { return faz() } finally { avalia(web, "window.__ncq&&(window.__ncq.pausa=false)") } }
        /** Uma expressão; se não for uma, o corpo de uma função. */
        private suspend fun valor(codigo: String): String { val r = roda(web, "return (await (\n$codigo\n))"); return if (r.startsWith("Error: SyntaxError")) roda(web, codigo) else r }

        private fun meta() = seguras.values.sumOf { when (it.code) { "ShiftLeft", "ShiftRight" -> android.view.KeyEvent.META_SHIFT_ON; "ControlLeft", "ControlRight" -> android.view.KeyEvent.META_CTRL_ON; "AltLeft", "AltRight" -> android.view.KeyEvent.META_ALT_ON; else -> 0 } }
        private fun tecla(t: Tecla, acao: Int, vezes: Int = 0) { val agora = android.os.SystemClock.uptimeMillis(); web.dispatchKeyEvent(android.view.KeyEvent(agora, agora, acao, t.android, vezes, meta(), android.view.KeyCharacterMap.VIRTUAL_KEYBOARD, t.fisica, 0, android.view.InputDevice.SOURCE_KEYBOARD)) }
        private fun baixa(t: Tecla) {
            if (seguras.put(t.code, t) != null) return
            tecla(t, android.view.KeyEvent.ACTION_DOWN)
            // Segurada, a última tecla se repete, como num teclado de verdade.
            repete?.cancel(); repete = escopo.launch { delay(500); var n = 1; while (t.code in seguras) { tecla(t, android.view.KeyEvent.ACTION_DOWN, n++); delay(33) } }
        }
        private fun solta(t: Tecla) { if (seguras.remove(t.code) != null) tecla(t, android.view.KeyEvent.ACTION_UP) }
        fun soltaTudo() { for (t in seguras.values.toList()) solta(t); escopo.cancel() }

        private suspend fun rato(tipo: String, botao: Int = 0) { avalia(web, "(()=>{const x=$mx,y=$my,e=document.elementFromPoint(x,y)||document.body,o={bubbles:true,cancelable:true,composed:true,view:window,clientX:x,clientY:y,screenX:x,screenY:y,button:$botao,buttons:$botoes,movementX:x-(window.__ncx??x),movementY:y-(window.__ncy??y)};window.__ncx=x;window.__ncy=y;const p=n=>e.dispatchEvent(new PointerEvent(n,{...o,pointerId:1,pointerType:'mouse',isPrimary:true})),m=n=>e.dispatchEvent(new MouseEvent(n,{...o,detail:1}));switch('$tipo'){case'move':p('pointermove');m('mousemove');break;case'down':window.__nce=e;p('pointerdown');m('mousedown');e.focus&&e.focus();break;case'up':p('pointerup');m('mouseup');if(window.__nce===e)m($botao===2?'contextmenu':'click');break}})()") }
        private suspend fun vai(x: Double, y: Double, ms: Long = 0) { val (ax, ay) = mx to my; val n = maxOf(1, (ms / 16).toInt()); for (i in 1..n) { mx = ax + (x - ax) * i / n; my = ay + (y - ay) * i / n; rato("move"); if (n > 1) delay(16) } }
        private suspend fun botao(baixa: Boolean, nome: String) { val (b, bit) = when (nome) { "right" -> 2 to 2; "middle" -> 1 to 4; else -> 0 to 1 }; botoes = if (baixa) botoes or bit else botoes and bit.inv(); rato(if (baixa) "down" else "up", b) }
        private suspend fun ponto(p: Jogo.Passo): Pair<Double, Double> {
            val s = p.seletor ?: return (p.x ?: mx) to (p.y ?: my)
            val r = Json.parseToJsonElement(avalia(web, "(()=>{const e=document.querySelector(${JsonPrimitive(s)});if(!e)return null;const r=e.getBoundingClientRect();return [r.x+r.width/2,r.y+r.height/2,r.width*r.height]})()")) as? JsonArray
            requireNotNull(r) { "nothing matches $s" }; val (x, y, area) = r.map { it.jsonPrimitive.double }; require(area > 0) { "$s is not visible" }; return x to y
        }
        private fun toque(acao: Int, x: Double, y: Double, desde: Long) { val e = android.view.MotionEvent.obtain(desde, android.os.SystemClock.uptimeMillis(), acao, x.toFloat(), y.toFloat(), 0).apply { source = android.view.InputDevice.SOURCE_TOUCHSCREEN }; web.dispatchTouchEvent(e); e.recycle() }

        suspend fun faz(p: Jogo.Passo): String? {
            when (p.faz) {
                "wait", "measure" -> delay(p.ms)
                "press" -> { p.teclas.forEach(::baixa); try { delay(p.ms) } finally { p.teclas.reversed().forEach(::solta) } }
                "down" -> p.teclas.forEach(::baixa); "up" -> p.teclas.forEach(::solta)
                "move" -> ponto(p).let { (x, y) -> vai(x, y, p.ms) }
                "click" -> { val (x, y) = ponto(p); vai(x, y); botao(true, p.botao); delay(p.ms); botao(false, p.botao) }
                "mouse_down" -> { val (x, y) = ponto(p); vai(x, y); botao(true, p.botao) }
                "mouse_up" -> { val (x, y) = ponto(p); vai(x, y); botao(false, p.botao) }
                "drag" -> { val (x, y) = ponto(p); vai(x, y); botao(true, p.botao); vai(p.ateX!!, p.ateY!!, p.ms); botao(false, p.botao) }
                "wheel" -> { val (x, y) = ponto(p); mx = x; my = y; avalia(web, "(document.elementFromPoint($x,$y)||document.body).dispatchEvent(new WheelEvent('wheel',{bubbles:true,cancelable:true,composed:true,clientX:$x,clientY:$y,deltaY:${p.quanto}}))") }
                "tap" -> { val (x, y) = ponto(p); val t = android.os.SystemClock.uptimeMillis(); toque(android.view.MotionEvent.ACTION_DOWN, x, y, t); delay(p.ms); toque(android.view.MotionEvent.ACTION_UP, x, y, t) }
                "advance" -> parado { roda(web, "await window.advanceTime(${p.ms})") }.let { require(!it.startsWith("Error")) { it } }
                "state" -> return parado { valor("window.render_game_to_text()") }
                "eval" -> return parado { valor(p.codigo) }
                "until" -> { val t = System.currentTimeMillis(); while (true) { val r = valor(p.codigo); require(!r.startsWith("Error: ")) { r }; val s = "%.1f".format(java.util.Locale.US, (System.currentTimeMillis() - t) / 1000.0)
                    if (r !in setOf("false", "0", "null", "undefined", "")) return "true after ${s}s"; if (System.currentTimeMillis() - t >= p.ms) return "still false after ${s}s"; delay(50) } }
                "bot" -> return bot(p)
                "viewport" -> { w = p.largura; h = p.altura; web.layoutParams = android.widget.FrameLayout.LayoutParams(w, h); delay(200) }
                "reload" -> { val u = android.net.Uri.parse(inicio); web.loadUrl(if (p.busca == null) inicio else u.buildUpon().clearQuery().build().toString().substringBefore('#') + "?" + p.busca!!.removePrefix("?")); delay(300); val ate = System.currentTimeMillis() + 20_000; while (avalia(web, "document.readyState") != "\"complete\"" && System.currentTimeMillis() < ate) delay(50); prepara() }
                "shot" -> { fotos += Triple(p.nome, listOf(parado { delay(50); olho.foto(web, w, h) }), listOf("")); return "image ${fotos.size}" }
                "frames" -> { val l = ArrayList<Bitmap>(); val r = ArrayList<String>(); parado { val t = System.currentTimeMillis(); for (i in 0 until p.quantos) {
                    if (i > 0) if (p.avanca) { roda(web, "await window.advanceTime(${p.cada})"); delay(40) } else delay(maxOf(0, t + i * p.cada - System.currentTimeMillis()))
                    r += "${i + 1}: +${if (p.avanca) i * p.cada else System.currentTimeMillis() - t} ms"; l += olho.foto(web, w, h) } }; fotos += Triple(p.nome, l, r); return "image ${fotos.size}" }
            }
            return null
        }
        /** Um programa curto do modelo diz, a cada olhada, que teclas segurar. */
        private suspend fun bot(p: Jogo.Passo): String {
            val t = System.currentTimeMillis(); var dele = emptyList<Tecla>(); var apertos = 0
            try { while (System.currentTimeMillis() - t < p.ms) {
                val r = Json.parseToJsonElement(avalia(web, "(()=>{try{const r=(\n${p.codigo}\n);return JSON.stringify(r??[])}catch(e){return JSON.stringify('Error: '+e)}})()").ifEmpty { "null" }).let { runCatching { Json.parseToJsonElement(it.jsonPrimitive.content) }.getOrDefault(JsonNull) }
                if (r is JsonPrimitive) { require(!r.content.startsWith("Error: ")) { r.content }; if (r.content == "stop" || r.content == "false") return "stopped by its own code after ${"%.1f".format(java.util.Locale.US, (System.currentTimeMillis() - t) / 1000.0)}s, $apertos key presses" }
                require(r is JsonArray) { "the bot code must return a list of keys to hold now, or \"stop\"" }
                val agora = r.take(6).map { Jogo.tecla(textoDe(it)) }
                dele.filter { x -> agora.none { it.code == x.code } }.forEach(::solta); agora.filter { x -> dele.none { it.code == x.code } }.forEach { baixa(it); apertos++ }; dele = agora
                delay(30)
            } } finally { dele.forEach(::solta) }
            return "time is up after ${p.ms / 1000}s, $apertos key presses; it never returned \"stop\""
        }
    }


    @SuppressLint("SetJavaScriptEnabled")
    private fun monta(c: android.content.Context, base: File, host: String, v: Vista, abriu: CompletableDeferred<Unit>) = WebView(c).apply {
        val linhas = v.linhas
        settings.javaScriptEnabled = true; settings.domStorageEnabled = true; settings.allowFileAccess = false; settings.allowContentAccess = false; settings.mediaPlaybackRequiresUserGesture = true
        settings.cacheMode = WebSettings.LOAD_NO_CACHE
        webViewClient = object : WebViewClient() {
            override fun shouldInterceptRequest(view: WebView, request: WebResourceRequest) = if (v.hosts != null && request.url.scheme in listOf("http", "https") && request.url.host != host && request.url.host?.lowercase() !in v.hosts) { v.bloqueados.merge(request.url.host.orEmpty(), 1, Int::plus); WebResourceResponse("text/plain", "utf-8", 403, "Blocked", emptyMap(), "".byteInputStream()) } else if (request.url.host == host && request.url.scheme == "https") Ver.arquivo(base, request.url.path.orEmpty()).also { if (it.statusCode == 404 && request.url.path != "/favicon.ico") synchronized(linhas) { linhas += "[404] ${request.url.path}" } } else null
            override fun shouldOverrideUrlLoading(view: WebView, request: WebResourceRequest) = request.isForMainFrame && request.url.host != host
            override fun onPageStarted(view: WebView, url: String?, favicon: Bitmap?) { if (v.hosts != null) view.evaluateJavascript(MEDE, null) }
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
        repeat(900) { val r = avalia(w, "window.$v"); if (r != "null") return runCatching { Json.parseToJsonElement(r).jsonPrimitive.content }.getOrDefault(r).take(10_000).also { avalia(w, "delete window.$v") }; delay(20) }
        return "(no result after 20s)"
    }

    private companion object {
        /** O intervalo entre quadros do jogo, menos quando somos nós que mexemos na página. */
        const val MEDE = "(()=>{if(window.__ncq)return;const s={t:[],pausa:false};Object.defineProperty(window,'__ncq',{value:s});let a;const f=t=>{if(a!==undefined&&!s.pausa&&s.t.length<20000)s.t.push(t-a);a=s.pausa?undefined:t;requestAnimationFrame(f)};requestAnimationFrame(f)})()"
    }
}
