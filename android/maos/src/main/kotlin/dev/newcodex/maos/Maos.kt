package dev.newcodex.maos

import android.accessibilityservice.AccessibilityService
import android.accessibilityservice.GestureDescription
import android.content.Intent
import android.graphics.Bitmap
import android.graphics.Color
import android.graphics.Path
import android.graphics.PixelFormat
import android.graphics.Rect
import android.graphics.drawable.GradientDrawable
import android.net.Uri
import android.os.Build
import android.os.Bundle
import android.os.Handler
import android.os.Looper
import android.view.Display
import android.view.Gravity
import android.view.WindowManager
import android.view.accessibility.AccessibilityEvent
import android.view.accessibility.AccessibilityNodeInfo
import android.view.accessibility.AccessibilityNodeInfo.AccessibilityAction
import android.widget.TextView
import java.io.ByteArrayOutputStream
import java.util.concurrent.CountDownLatch
import java.util.concurrent.TimeUnit
import org.json.JSONArray
import org.json.JSONObject

/** As mãos: lê a tela da frente e toca nela. Não decide nada: quem sabe o que pode é o NewCodex. Aqui ficam só os limites que nem ele passa. */
class Maos : AccessibilityService() {
    companion object { @Volatile var vivo: Maos? = null; private set
        private const val NOS = 900
        /** Onde só a pessoa age: um agente nas configurações daria a si mesmo o que quisesse. */
        private val FECHADOS = setOf("com.android.settings", "com.android.systemui", "com.miui.securitycenter", "com.samsung.android.lool", "com.samsung.accessibility", "dev.newcodex.maos", "dev.newcodex.app")
        fun fechado(p: String) = p in FECHADOS || "packageinstaller" in p || "permissioncontroller" in p }
    private val fio = Handler(Looper.getMainLooper())
    private var faixa: TextView? = null; @Volatile private var parado = false
    private val some = Runnable { tiraFaixa() }

    override fun onServiceConnected() { vivo = this }
    override fun onAccessibilityEvent(e: AccessibilityEvent?) {}
    override fun onInterrupt() {}
    override fun onUnbind(i: Intent?): Boolean { if (vivo === this) vivo = null; tiraFaixa(); return super.onUnbind(i) }
    override fun onDestroy() { if (vivo === this) vivo = null; super.onDestroy() }

    fun atende(op: String, o: JSONObject, foto: (ByteArray) -> Unit): JSONObject {
        if (op == "desliga") { fio.post { disableSelf() }; return JSONObject() }
        if (o.optBoolean("novo")) parado = false // outro pedido da pessoa: o Parar era do anterior
        if (parado) { parado = false; fio.post(some); return erro("parado") }
        fio.post(::mostraFaixa)
        val raiz = rootInActiveWindow; val frente = raiz?.packageName?.toString().orEmpty()
        return when (op) {
            "frente" -> JSONObject().put("pacote", frente)
            "abre" -> { val p = o.getString("pacote"); if (fechado(p) && p != "dev.newcodex.app") return erro("fechado"); val i = packageManager.getLaunchIntentForPackage(p) ?: return erro("$p is not installed"); startActivity(i.addFlags(Intent.FLAG_ACTIVITY_NEW_TASK or Intent.FLAG_ACTIVITY_RESET_TASK_IF_NEEDED)); JSONObject() }
            "link" -> { startActivity(Intent(o.optString("acao", Intent.ACTION_VIEW), Uri.parse(o.getString("uri"))).addFlags(Intent.FLAG_ACTIVITY_NEW_TASK).apply { o.optString("pacote").ifEmpty { null }?.let(::setPackage) }); JSONObject() }
            "tela" -> if (raiz == null) erro("the screen cannot be read now; the phone may be locked") else if (frente == "dev.newcodex.app") JSONObject().put("pacote", frente) else if (fechado(frente)) erro("fechado") else JSONObject().put("pacote", frente).put("nos", JSONArray().also { junta(raiz, "0", it, Rect()) })
            "volta", "foto", "toca", "segura", "escreve", "rola" -> { if (frente != o.optString("pacote")) return erro("outro_app").put("pacote", frente); if (fechado(frente)) return erro("fechado")
                when (op) { "volta" -> JSONObject().also { performGlobalAction(GLOBAL_ACTION_BACK) }; "foto" -> JSONObject().also { tira()?.let(foto) }; else -> age(op, raiz!!, o) } }
            else -> erro("unknown op $op")
        }
    }

    // ---------- ler ----------

    private fun acao(n: AccessibilityNodeInfo, a: AccessibilityAction) = n.actionList.any { it.id == a.id }
    private fun sinais(n: AccessibilityNodeInfo) = buildString { if (n.isClickable) append('c'); if (n.isLongClickable) append('l'); if (n.isEditable) append('e'); if (n.isScrollable) append('s'); if (n.isCheckable) append('g'); if (marcado(n)) append('x'); if (n.isPassword) append('p'); if (!n.isEnabled) append('n') }
    @Suppress("DEPRECATION") private fun marcado(n: AccessibilityNodeInfo) = n.isCheckable && n.isChecked
    private fun dica(n: AccessibilityNodeInfo) = n.hintText?.toString().orEmpty()
    /** O texto de um campo vazio pode vir igual à dica: aí não há texto. O de uma senha nunca sai daqui. */
    private fun texto(n: AccessibilityNodeInfo) = if (n.isPassword || n.isShowingHintText) "" else n.text?.toString().orEmpty()
    private fun junta(n: AccessibilityNodeInfo, caminho: String, l: JSONArray, q: Rect) { if (l.length() >= NOS) return
        if (n.isVisibleToUser) { val t = texto(n); val d = n.contentDescription?.toString().orEmpty(); val s = sinais(n); val h = if (n.isEditable) dica(n) else ""
            if (t.isNotBlank() || d.isNotBlank() || s.any { it in "clesg" }) { n.getBoundsInScreen(q); l.put(JSONObject().put("c", caminho).put("t", t.take(2000)).put("d", d.take(500)).put("h", h.take(200)).put("i", n.viewIdResourceName.orEmpty()).put("k", n.className?.toString().orEmpty()).put("f", s).put("q", JSONArray(listOf(q.left, q.top, q.right, q.bottom)))) } }
        for (i in 0 until n.childCount) n.getChild(i)?.let { junta(it, "$caminho.$i", l, q) } }

    // ---------- agir ----------

    private fun igual(n: AccessibilityNodeInfo, o: JSONObject) = n.viewIdResourceName.orEmpty() == o.optString("i") && n.className?.toString().orEmpty() == o.optString("k") && n.contentDescription?.toString().orEmpty().take(500) == o.optString("d") && (n.isEditable || texto(n).take(2000) == o.optString("t"))
    /** O mesmo de antes: no mesmo caminho, ou o único igual a ele. Dois iguais fora do lugar, e não se adivinha. */
    private fun acha(raiz: AccessibilityNodeInfo, o: JSONObject): AccessibilityNodeInfo? {
        var n: AccessibilityNodeInfo? = raiz; for (p in o.optString("c").split('.').drop(1)) n = n?.let { if (p.toInt() < it.childCount) it.getChild(p.toInt()) else null }
        if (n != null && n.isVisibleToUser && igual(n, o) && (rotulo(n) || perto(n, o))) return n
        if (o.optString("t").isEmpty() && o.optString("d").isEmpty() && o.optString("i").isEmpty()) return null
        val iguais = ArrayList<AccessibilityNodeInfo>(); fun anda(x: AccessibilityNodeInfo) { if (x.isVisibleToUser && igual(x, o)) iguais += x; for (i in 0 until x.childCount) x.getChild(i)?.let(::anda) }; anda(raiz); return iguais.singleOrNull() }
    private fun rotulo(n: AccessibilityNodeInfo) = texto(n).isNotBlank() || !n.contentDescription.isNullOrBlank()
    /** Um elemento sem nome só é o mesmo se também está no mesmo lugar. */
    private fun perto(n: AccessibilityNodeInfo, o: JSONObject): Boolean { val q = o.optJSONArray("q") ?: return false; val r = Rect(); n.getBoundsInScreen(r); return Math.abs(r.left - q.getInt(0)) < 24 && Math.abs(r.top - q.getInt(1)) < 24 && Math.abs(r.bottom - q.getInt(3)) < 24 }

    private fun age(op: String, raiz: AccessibilityNodeInfo, o: JSONObject): JSONObject { val n = acha(raiz, o) ?: return erro("mudou")
        val deu = when (op) {
            "toca" -> generateSequence(n) { it.parent }.take(4).firstOrNull { it.isClickable }?.performAction(AccessibilityNodeInfo.ACTION_CLICK) == true || dedo(n, 60)
            "segura" -> (n.isLongClickable && n.performAction(AccessibilityNodeInfo.ACTION_LONG_CLICK)) || dedo(n, 700)
            "escreve" -> { if (n.isPassword) return erro("senha"); n.performAction(AccessibilityNodeInfo.ACTION_FOCUS)
                val certo = n.performAction(AccessibilityNodeInfo.ACTION_SET_TEXT, Bundle().apply { putCharSequence(AccessibilityNodeInfo.ACTION_ARGUMENT_SET_TEXT_CHARSEQUENCE, o.getString("texto")) })
                certo && (!o.optBoolean("enter") || Build.VERSION.SDK_INT >= 30 && n.performAction(AccessibilityAction.ACTION_IME_ENTER.id) || return erro("the text was written, but this phone cannot press Enter: tap the button instead")) }
            else -> n.performAction(if (o.optBoolean("frente", true)) AccessibilityNodeInfo.ACTION_SCROLL_FORWARD else AccessibilityNodeInfo.ACTION_SCROLL_BACKWARD) || return erro("it does not scroll further that way")
        }
        return if (deu) JSONObject() else erro("the app did not accept that action") }
    /** Um toque de verdade, para o que se desenha sozinho e não responde à ação de clicar. */
    private fun dedo(n: AccessibilityNodeInfo, ms: Long): Boolean { val r = Rect(); n.getBoundsInScreen(r); if (r.isEmpty || r.centerX() < 0 || r.centerY() < 0) return false; val fim = CountDownLatch(1); var deu = false
        val g = GestureDescription.Builder().addStroke(GestureDescription.StrokeDescription(Path().apply { moveTo(r.exactCenterX(), r.exactCenterY()) }, 0, ms)).build()
        val foi = dispatchGesture(g, object : GestureResultCallback() { override fun onCompleted(d: GestureDescription?) { deu = true; fim.countDown() }; override fun onCancelled(d: GestureDescription?) { fim.countDown() } }, fio); if (!foi) return false; fim.await(3, TimeUnit.SECONDS); return deu }

    /** A tela em JPEG, reduzida. null: o app não deixa, ou o Android é anterior ao 11. */
    private fun tira(): ByteArray? { if (Build.VERSION.SDK_INT < 30) return null; val fim = CountDownLatch(1); var saida: ByteArray? = null
        takeScreenshot(Display.DEFAULT_DISPLAY, mainExecutor, object : TakeScreenshotCallback {
            override fun onSuccess(s: ScreenshotResult) { try { s.hardwareBuffer.use { h -> Bitmap.wrapHardwareBuffer(h, s.colorSpace)?.copy(Bitmap.Config.ARGB_8888, false)?.let { b -> val f = minOf(1f, 1280f / maxOf(b.width, b.height)); saida = ByteArrayOutputStream().also { Bitmap.createScaledBitmap(b, (b.width * f).toInt(), (b.height * f).toInt(), true).compress(Bitmap.CompressFormat.JPEG, 70, it) }.toByteArray() } } } finally { fim.countDown() } }
            override fun onFailure(codigo: Int) { fim.countDown() } }); fim.await(4, TimeUnit.SECONDS); return saida?.takeIf { it.size < 900_000 } }

    // ---------- a faixa ----------

    private fun mostraFaixa() { fio.removeCallbacks(some); fio.postDelayed(some, 15_000); if (faixa != null) return
        val d = resources.displayMetrics.density; fun px(x: Int) = (x * d).toInt()
        val v = TextView(this).apply { text = getString(R.string.usando); setTextColor(Color.WHITE); textSize = 14f; gravity = Gravity.CENTER; setPadding(px(18), px(12), px(18), px(12)); background = GradientDrawable().apply { setColor(0xFF1F56D8.toInt()); cornerRadius = px(24).toFloat() }; setOnClickListener { parado = true; text = "…" } }
        val p = WindowManager.LayoutParams(WindowManager.LayoutParams.WRAP_CONTENT, WindowManager.LayoutParams.WRAP_CONTENT, WindowManager.LayoutParams.TYPE_ACCESSIBILITY_OVERLAY, WindowManager.LayoutParams.FLAG_NOT_FOCUSABLE or WindowManager.LayoutParams.FLAG_NOT_TOUCH_MODAL, PixelFormat.TRANSLUCENT).apply { gravity = Gravity.TOP or Gravity.CENTER_HORIZONTAL; y = px(8) }
        runCatching { getSystemService(WindowManager::class.java).addView(v, p); faixa = v } }
    private fun tiraFaixa() { fio.removeCallbacks(some); faixa?.let { v -> faixa = null; runCatching { getSystemService(WindowManager::class.java).removeView(v) } } }
}
