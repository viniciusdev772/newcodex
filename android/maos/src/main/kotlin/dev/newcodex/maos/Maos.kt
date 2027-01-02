package dev.newcodex.maos

import android.accessibilityservice.AccessibilityService
import android.accessibilityservice.GestureDescription
import android.app.KeyguardManager
import android.content.Intent
import android.graphics.Path
import android.graphics.Rect
import android.net.Uri
import android.os.Build
import android.os.Bundle
import android.os.Handler
import android.os.Looper
import android.os.PowerManager
import android.os.SystemClock
import android.view.accessibility.AccessibilityEvent
import android.view.accessibility.AccessibilityNodeInfo
import android.view.accessibility.AccessibilityNodeInfo.AccessibilityAction
import android.view.accessibility.AccessibilityWindowInfo
import java.util.concurrent.ConcurrentHashMap
import java.util.concurrent.CountDownLatch
import java.util.concurrent.TimeUnit
import org.json.JSONArray
import org.json.JSONObject

/**
 * As mãos: leem as janelas de um app e tocam nelas, na tela principal ou noutra. Não decidem nada: quem sabe o que pode é o NewCodex. Aqui ficam só os limites que nem
 * ele passa. Todo pedido diz o app e a tela (`pacote`, `display`), e nada é feito noutro lugar.
 */
class Maos : AccessibilityService() {
    companion object { @Volatile var vivo: Maos? = null; private set
        private const val NOS = 900; private const val LETRAS = 260_000 // uma resposta do Binder não passa de 1 MB
        /** Onde só a pessoa age: um agente nas configurações daria a si mesmo o que quisesse. */
        private val FECHADOS = setOf("com.android.settings", "com.android.systemui", "com.miui.securitycenter", "com.samsung.android.lool", "com.samsung.accessibility", "dev.newcodex.maos", "dev.newcodex.app")
        fun fechado(p: String) = p in FECHADOS || "packageinstaller" in p || "permissioncontroller" in p }
    internal val fio = Handler(Looper.getMainLooper())
    private val porCima = PorCima(this)
    /** Quando cada app mudou por último. É o que diz que a tela sossegou, ou que um toque não fez nada. */
    private val mudou = ConcurrentHashMap<String, Long>()

    override fun onServiceConnected() { vivo = this }
    override fun onAccessibilityEvent(e: AccessibilityEvent?) { e?.packageName?.let { mudou[it.toString()] = SystemClock.uptimeMillis() } }
    override fun onInterrupt() {}
    override fun onUnbind(i: Intent?): Boolean { if (vivo === this) vivo = null; porCima.tira(); return super.onUnbind(i) }
    override fun onDestroy() { if (vivo === this) vivo = null; super.onDestroy() }
    /** Sem o teclado por cima: ele tapa os botões, e o texto é escrito sem ele. Volta quando a faixa some. */
    internal fun teclado(some: Boolean) { runCatching { softKeyboardController.showMode = if (some) SHOW_MODE_HIDDEN else SHOW_MODE_AUTO } }

    fun atende(op: String, o: JSONObject, foto: (ByteArray) -> Unit): JSONObject {
        when (op) { "desliga" -> { fio.post { disableSelf() }; return JSONObject() }; "pergunta" -> return porCima.pergunta(o); "resposta" -> return porCima.resposta(o); "larga" -> { porCima.tira(); return JSONObject() } }
        if (o.optBoolean("novo")) porCima.parado = false // outro pedido da pessoa: o Parar era do anterior
        if (porCima.parado && !o.optBoolean("espia")) { porCima.parado = false; fio.post(porCima::tira); return erro("parado") }
        if (porCima.perguntando) return erro("the user is being asked something now; wait for the answer")
        val display = o.optInt("display", 0); val pacote = o.optString("pacote")
        if (op !in setOf("janelas", "sossega", "frente")) { if (display == 0) { if (!getSystemService(PowerManager::class.java).isInteractive) return erro("the phone screen is off; ask the user to turn it on"); if (getSystemService(KeyguardManager::class.java).isKeyguardLocked) return erro("the phone is locked; only the user unlocks it"); fio.post(porCima::faixa) }; if (pacote.isNotEmpty() && fechado(pacote)) return erro("fechado") }
        return when (op) {
            "frente" -> JSONObject().put("pacote", frente(display))
            "janelas" -> janelas()
            "sossega" -> sossega(pacote, o)
            "abre" -> abre(pacote, o)
            "link" -> { startActivity(Intent(o.optString("acao", Intent.ACTION_VIEW), Uri.parse(o.getString("uri"))).addFlags(Intent.FLAG_ACTIVITY_NEW_TASK).apply { pacote.ifEmpty { null }?.let(::setPackage) }); JSONObject() }
            "tela" -> tela(pacote, display, o.optBoolean("tudo"))
            "volta", "foto", "toca", "segura", "escreve", "rola", "ajusta", "extra", "ponto", "desliza" -> { val raizes = raizes(pacote, display); if (raizes.isEmpty()) return erro("outro_app").put("pacote", frente(display))
                when (op) { "volta" -> if (display != 0) erro("back on another screen is not done here") else if (frente(0) != pacote) erro("outro_app").put("pacote", frente(0)) else JSONObject().also { performGlobalAction(GLOBAL_ACTION_BACK) } // o voltar vai para a tela em foco, que pode ser a da pessoa
                    "foto" -> { val b = Fotos(this).tira(display, o.optJSONArray("marcas"), o.optInt("lado", 1280)) ?: return erro("sem_foto"); foto(b.first); JSONObject().put("l", b.second).put("a", b.third) }
                    "ponto", "desliza" -> gesto(raizes, display, o)
                    else -> age(op, raizes, display, o) } }
            else -> erro("unknown op $op")
        }
    }

    // ---------- janelas ----------

    private fun de(display: Int): List<AccessibilityWindowInfo> = runCatching { if (Build.VERSION.SDK_INT >= 30) windowsOnAllDisplays.get(display).orEmpty() else if (display == 0) windows else emptyList() }.getOrDefault(emptyList()).sortedByDescending { it.layer }
    private fun raiz(w: AccessibilityWindowInfo) = runCatching { w.root }.getOrNull()
    /** Todas as janelas deste app nesta tela, a de cima primeiro: uma caixa de diálogo ou um menu é outra janela do mesmo app. */
    private fun raizes(pacote: String, display: Int): List<Pair<Int, AccessibilityNodeInfo>> = de(display).filter { it.type != AccessibilityWindowInfo.TYPE_ACCESSIBILITY_OVERLAY && it.type != AccessibilityWindowInfo.TYPE_INPUT_METHOD }.mapNotNull { w -> raiz(w)?.takeIf { it.packageName?.toString() == pacote }?.let { w.id to it } }
    /** Quem está na frente, sem contar a barra do sistema, o teclado e o que é nosso. */
    private fun frente(display: Int): String { val l = de(display).filter { it.type == AccessibilityWindowInfo.TYPE_APPLICATION }; return ((l.firstOrNull { it.isActive } ?: l.firstOrNull { it.isFocused } ?: l.firstOrNull())?.let(::raiz) ?: if (display == 0) rootInActiveWindow else null)?.packageName?.toString().orEmpty() }
    private fun janelas(): JSONObject { val l = JSONArray(); val telas = if (Build.VERSION.SDK_INT >= 30) windowsOnAllDisplays.let { s -> (0 until s.size()).map { s.keyAt(it) } } else listOf(0)
        for (d in telas) for (w in de(d)) if (w.type == AccessibilityWindowInfo.TYPE_APPLICATION) { val q = Rect().also(w::getBoundsInScreen); l.put(JSONObject().put("display", d).put("pacote", raiz(w)?.packageName?.toString().orEmpty()).put("titulo", w.title?.toString().orEmpty().take(120)).put("ativa", w.isActive).put("q", caixa(q))) }
        return JSONObject().put("l", l) }
    private fun abre(p: String, o: JSONObject): JSONObject { val i = packageManager.getLaunchIntentForPackage(p) ?: return erro("$p is not installed or has no screen to open")
        // Ao lado: o Android divide a tela com o NewCodex, e a pessoa acompanha sem sair da conversa.
        startActivity(i.addFlags(Intent.FLAG_ACTIVITY_NEW_TASK or if (o.optBoolean("lado")) Intent.FLAG_ACTIVITY_LAUNCH_ADJACENT else Intent.FLAG_ACTIVITY_RESET_TASK_IF_NEEDED)); return JSONObject().put("componente", i.component?.flattenToShortString()) }
    /** Espera o app parar de mudar. `mexeu`: houve alguma mudança desde `desde`, no relógio daqui. */
    private fun sossega(pacote: String, o: JSONObject): JSONObject { val agora = SystemClock.uptimeMillis(); val desde = o.optLong("desde", agora); val fim = agora + o.optLong("ate", 3000).coerceIn(0, 20_000); val quieto = o.optLong("quieto", 400)
        val minimo = agora + o.optLong("minimo", 0); while (SystemClock.uptimeMillis().let { it < fim && (it < minimo || it - (mudou[pacote] ?: 0) < quieto) }) SystemClock.sleep(40)
        return JSONObject().put("mexeu", (mudou[pacote] ?: 0) >= desde).put("agora", SystemClock.uptimeMillis()) }

    // ---------- ler ----------

    private fun sinais(n: AccessibilityNodeInfo) = buildString { if (n.isClickable) append('c'); if (n.isLongClickable) append('l'); if (n.isEditable) append('e'); if (n.isScrollable) append('s'); if (n.isCheckable) append('g'); if (marcado(n)) append('x'); if (n.isPassword) append('p'); if (!n.isEnabled) append('n'); if (n.isSelected) append('o'); if (n.isFocused) append('f'); if (Build.VERSION.SDK_INT >= 28 && n.isHeading) append('h'); if (n.rangeInfo != null) append('r')
        if (n.isScrollable) { val a = n.actionList.map { it.id }; fun tem(vararg l: AccessibilityAction) = l.any { it.id in a }
            if (tem(AccessibilityAction.ACTION_SCROLL_FORWARD, AccessibilityAction.ACTION_SCROLL_DOWN)) append('v'); if (tem(AccessibilityAction.ACTION_SCROLL_BACKWARD, AccessibilityAction.ACTION_SCROLL_UP)) append('u') } }
    @Suppress("DEPRECATION") private fun marcado(n: AccessibilityNodeInfo) = n.isCheckable && n.isChecked
    /** O texto de um campo vazio pode vir igual à dica: aí não há texto. O de uma senha nunca sai daqui. */
    private fun texto(n: AccessibilityNodeInfo) = if (n.isPassword || n.isShowingHintText) "" else n.text?.toString().orEmpty()
    private fun caixa(q: Rect) = JSONArray(listOf(q.left, q.top, q.right, q.bottom))
    private class Saida(val l: JSONArray = JSONArray()) { var letras = 0; val cheia get() = l.length() >= NOS || letras > LETRAS }
    private fun tela(pacote: String, display: Int, tudo: Boolean): JSONObject { val frente = frente(display); val quem = pacote.ifEmpty { frente }; val r = JSONObject().put("pacote", quem).put("frente", frente)
        if (quem == "dev.newcodex.app") return r; if (fechado(quem)) return erro("fechado"); val raizes = raizes(quem, display); if (raizes.isEmpty()) return erro("outro_app").put("pacote", frente)
        val s = Saida(); val q = Rect(); for ((id, n) in raizes) junta(n, "$id:0", s, q, tudo); raizes[0].second.getBoundsInScreen(q); return r.put("nos", s.l).put("janelas", raizes.size).put("cheia", s.cheia).put("q", caixa(q)) }
    private fun junta(n: AccessibilityNodeInfo, caminho: String, s: Saida, q: Rect, tudo: Boolean) { if (s.cheia) return
        if (n.isVisibleToUser) { val t = texto(n); val d = n.contentDescription?.toString().orEmpty(); val f = sinais(n); val estado = if (Build.VERSION.SDK_INT >= 30) n.stateDescription?.toString().orEmpty() else ""
            if (tudo || t.isNotBlank() || d.isNotBlank() || estado.isNotBlank() || f.any { it in "clesgr" }) { n.getBoundsInScreen(q); val x = JSONObject().put("c", caminho).put("i", n.viewIdResourceName.orEmpty()).put("k", n.className?.toString().orEmpty()).put("f", f).put("q", caixa(q)); fun poe(k: String, v: String, m: Int) { if (v.isNotBlank()) x.put(k, v.take(m)) }
                poe("t", t, 2000); poe("d", d, 500); if (n.isEditable) poe("h", n.hintText?.toString().orEmpty(), 200); poe("e", estado, 120); poe("m", n.error?.toString().orEmpty(), 200)
                n.rangeInfo?.let { x.put("r", JSONArray(listOf(it.min.toDouble(), it.max.toDouble(), it.current.toDouble()))) }; n.collectionInfo?.let { if (it.rowCount > 0) x.put("n", it.rowCount * maxOf(1, it.columnCount)) }
                n.actionList.mapNotNull { a -> a.label?.toString()?.takeIf { it.isNotBlank() && a.id !in setOf(AccessibilityNodeInfo.ACTION_CLICK, AccessibilityNodeInfo.ACTION_LONG_CLICK) } }.take(6).let { if (it.isNotEmpty()) x.put("a", JSONArray(it)) }
                s.l.put(x); s.letras += x.toString().length } }
        for (i in 0 until n.childCount) n.getChild(i)?.let { junta(it, "$caminho.$i", s, q, tudo) } }

    // ---------- agir ----------

    private fun igual(n: AccessibilityNodeInfo, o: JSONObject) = n.viewIdResourceName.orEmpty() == o.optString("i") && n.className?.toString().orEmpty() == o.optString("k") && n.contentDescription?.toString().orEmpty().take(500) == o.optString("d") && (n.isEditable || texto(n).take(2000) == o.optString("t"))
    /** O mesmo de antes: no mesmo caminho, ou o único igual a ele. Dois iguais fora do lugar, e não se adivinha. */
    private fun acha(raizes: List<Pair<Int, AccessibilityNodeInfo>>, o: JSONObject): AccessibilityNodeInfo? { val c = o.optString("c"); val janela = c.substringBefore(':').toIntOrNull()
        var n: AccessibilityNodeInfo? = raizes.firstOrNull { it.first == janela }?.second; for (p in c.substringAfter(':').split('.').drop(1)) n = n?.let { if (p.toInt() < it.childCount) it.getChild(p.toInt()) else null }
        if (n != null && n.isVisibleToUser && igual(n, o) && (rotulo(n) || perto(n, o))) return n
        if (o.optString("t").isEmpty() && o.optString("d").isEmpty() && o.optString("i").isEmpty()) return null
        val iguais = ArrayList<AccessibilityNodeInfo>(); fun anda(x: AccessibilityNodeInfo) { if (x.isVisibleToUser && igual(x, o)) iguais += x; for (i in 0 until x.childCount) x.getChild(i)?.let(::anda) }; raizes.forEach { anda(it.second) }; return iguais.singleOrNull() }
    private fun rotulo(n: AccessibilityNodeInfo) = texto(n).isNotBlank() || !n.contentDescription.isNullOrBlank()
    /** Um elemento sem nome só é o mesmo se também está no mesmo lugar. */
    private fun perto(n: AccessibilityNodeInfo, o: JSONObject): Boolean { val q = o.optJSONArray("q") ?: return false; val r = Rect(); n.getBoundsInScreen(r); return Math.abs(r.left - q.getInt(0)) < 24 && Math.abs(r.top - q.getInt(1)) < 24 && Math.abs(r.bottom - q.getInt(3)) < 24 }

    private fun age(op: String, raizes: List<Pair<Int, AccessibilityNodeInfo>>, display: Int, o: JSONObject): JSONObject { val n = acha(raizes, o) ?: return erro("mudou"); val antes = SystemClock.uptimeMillis(); if (!n.isEnabled) return erro("that element is disabled right now")
        fun meio(ms: Long): Boolean { val r = Rect(); n.getBoundsInScreen(r); return !r.isEmpty && !porCima.tapa(r.centerX(), r.centerY(), display) && dedo(listOf(r.exactCenterX() to r.exactCenterY()), ms, display) }
        val deu = when (op) {
            "toca" -> if (o.optBoolean("dedo")) meio(60) else generateSequence(n) { it.parent }.take(4).firstOrNull { it.isClickable }?.performAction(AccessibilityNodeInfo.ACTION_CLICK) == true || meio(60)
            "segura" -> (n.isLongClickable && n.performAction(AccessibilityNodeInfo.ACTION_LONG_CLICK)) || meio(700)
            "escreve" -> { if (n.isPassword) return erro("senha"); if (n.performAction(AccessibilityNodeInfo.ACTION_FOCUS)) n.refresh()
                val novo = (if (o.optBoolean("junta")) texto(n) else "") + o.getString("texto"); val certo = n.performAction(AccessibilityNodeInfo.ACTION_SET_TEXT, Bundle().apply { putCharSequence(AccessibilityNodeInfo.ACTION_ARGUMENT_SET_TEXT_CHARSEQUENCE, novo) })
                // O app disse que sim; confere se o texto está mesmo lá: alguns campos aceitam e ignoram.
                if (certo) { SystemClock.sleep(120); n.refresh(); if (texto(n).filter { !it.isWhitespace() } != novo.filter { !it.isWhitespace() } && novo.isNotBlank() && texto(n).isBlank()) return erro("the app ignored the text. Tap the field first, then type again.") }
                certo && (!o.optBoolean("enter") || Build.VERSION.SDK_INT >= 30 && n.performAction(AccessibilityAction.ACTION_IME_ENTER.id) || return erro("the text was written, but Enter cannot be pressed here: tap the button instead")) }
            "ajusta" -> { val r = n.rangeInfo ?: return erro("that element has no value to set"); n.performAction(AccessibilityAction.ACTION_SET_PROGRESS.id, Bundle().apply { putFloat(AccessibilityNodeInfo.ACTION_ARGUMENT_PROGRESS_VALUE, o.getDouble("valor").toFloat().coerceIn(r.min, r.max)) }) }
            "extra" -> n.actionList.firstOrNull { it.label?.toString() == o.getString("acao") }?.let { n.performAction(it.id) } ?: return erro("that element has no action with this name")
            else -> rola(n, o.optString("rumo", "down"), display) || return erro("it does not scroll further that way")
        }
        return if (deu) JSONObject().put("desde", antes) else erro("the app did not accept that action. Try tap_point on a screenshot.") }
    private fun rola(n: AccessibilityNodeInfo, rumo: String, display: Int): Boolean { val lado = when (rumo) { "up" -> AccessibilityAction.ACTION_SCROLL_UP; "left" -> AccessibilityAction.ACTION_SCROLL_LEFT; "right" -> AccessibilityAction.ACTION_SCROLL_RIGHT; else -> AccessibilityAction.ACTION_SCROLL_DOWN }; val velha = if (rumo == "up" || rumo == "left") AccessibilityNodeInfo.ACTION_SCROLL_BACKWARD else AccessibilityNodeInfo.ACTION_SCROLL_FORWARD
        if (n.performAction(lado.id) || (rumo == "up" || rumo == "down") && n.performAction(velha)) return true; if (n.actionList.any { it.id == velha }) return false // ele sabe rolar, e disse que acabou
        val r = Rect().also(n::getBoundsInScreen); val x = r.exactCenterX(); val y = r.exactCenterY(); val dx = r.width() * 0.3f; val dy = r.height() * 0.3f
        return dedo(when (rumo) { "up" -> listOf(x to y - dy, x to y + dy); "left" -> listOf(x - dx to y, x + dx to y); "right" -> listOf(x + dx to y, x - dx to y); else -> listOf(x to y + dy, x to y - dy) }, 350, display) }

    /** Um ponto ou um arraste, para o que não tem árvore: jogos, mapas, desenhos. Só dentro das janelas deste app, e nunca debaixo do que é nosso. */
    private fun gesto(raizes: List<Pair<Int, AccessibilityNodeInfo>>, display: Int, o: JSONObject): JSONObject { val l = o.getJSONArray("pontos").let { a -> (0 until a.length()).map { a.getJSONArray(it).getDouble(0).toFloat() to a.getJSONArray(it).getDouble(1).toFloat() } }; val antes = SystemClock.uptimeMillis()
        val q = raizes.map { Rect().also(it.second::getBoundsInScreen) }; for ((x, y) in l) { if (q.none { it.contains(x.toInt(), y.toInt()) }) return erro("that point is outside the app"); if (porCima.tapa(x.toInt(), y.toInt(), display)) return erro("the NewCodex bar is over that point") }
        // Quem está por cima, naquele ponto, é mesmo este app? Uma janela de outro app ali receberia o toque.
        if (display == 0) for (w in de(0)) { val r = Rect().also(w::getBoundsInScreen); if (w.type != AccessibilityWindowInfo.TYPE_ACCESSIBILITY_OVERLAY && r.contains(l[0].first.toInt(), l[0].second.toInt())) { if (raiz(w)?.packageName?.toString() != o.getString("pacote")) return erro("another window is over that point"); break } }
        return if (dedo(l, o.optLong("ms", if (l.size > 1) 350 else 60).coerceIn(20, 5000), display)) JSONObject().put("desde", antes) else erro("the phone did not complete the gesture") }
    private fun dedo(l: List<Pair<Float, Float>>, ms: Long, display: Int): Boolean { if (l.any { it.first < 0 || it.second < 0 } || display != 0 && Build.VERSION.SDK_INT < 30) return false; val fim = CountDownLatch(1); var deu = false
        val g = GestureDescription.Builder().addStroke(GestureDescription.StrokeDescription(Path().apply { moveTo(l[0].first, l[0].second); for (p in l.drop(1)) lineTo(p.first, p.second) }, 0, ms)); if (display != 0) g.setDisplayId(display)
        val foi = dispatchGesture(g.build(), object : GestureResultCallback() { override fun onCompleted(d: GestureDescription?) { deu = true; fim.countDown() }; override fun onCancelled(d: GestureDescription?) { fim.countDown() } }, fio); if (!foi) return false; fim.await(ms + 3000, TimeUnit.MILLISECONDS); return deu }
}
