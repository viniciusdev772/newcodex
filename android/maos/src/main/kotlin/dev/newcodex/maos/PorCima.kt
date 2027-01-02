package dev.newcodex.maos

import android.graphics.Color
import android.graphics.PixelFormat
import android.graphics.Rect
import android.graphics.drawable.GradientDrawable
import android.os.SystemClock
import android.text.method.ScrollingMovementMethod
import android.view.Gravity
import android.view.View
import android.view.WindowManager
import android.widget.Button
import android.widget.LinearLayout
import android.widget.TextView
import org.json.JSONObject

/** O que aparece por cima do app que o agente usa: a faixa com o Parar, e as perguntas. Assim a pessoa supervisiona sem sair dele. O agente não enxerga nem toca nisto. */
internal class PorCima(private val s: Maos) {
    @Volatile var parado = false
    private var faixa: View? = null; private var caixa: View? = null
    @Volatile private var id = ""; @Volatile private var dita: String? = null
    val perguntando get() = id.isNotEmpty() && dita == null
    private val some = Runnable { tiraFaixa() }
    private val d get() = s.resources.displayMetrics.density; private fun px(x: Int) = (x * d).toInt()
    private fun fundo(cor: Int, raio: Int) = GradientDrawable().apply { setColor(cor); cornerRadius = px(raio).toFloat() }
    private fun poe(v: View, largo: Boolean, onde: Int) = runCatching { s.getSystemService(WindowManager::class.java).addView(v, WindowManager.LayoutParams(if (largo) WindowManager.LayoutParams.MATCH_PARENT else WindowManager.LayoutParams.WRAP_CONTENT, WindowManager.LayoutParams.WRAP_CONTENT, WindowManager.LayoutParams.TYPE_ACCESSIBILITY_OVERLAY, WindowManager.LayoutParams.FLAG_NOT_FOCUSABLE or WindowManager.LayoutParams.FLAG_NOT_TOUCH_MODAL, PixelFormat.TRANSLUCENT).apply { gravity = onde or Gravity.CENTER_HORIZONTAL; y = px(8) }) }.isSuccess
    private fun sai(v: View?) { if (v != null) runCatching { s.getSystemService(WindowManager::class.java).removeView(v) } }

    fun faixa() { s.fio.removeCallbacks(some); s.fio.postDelayed(some, 20_000); if (faixa != null) return
        val v = TextView(s).apply { text = s.getString(R.string.usando); setTextColor(Color.WHITE); textSize = 14f; gravity = Gravity.CENTER; setPadding(px(18), px(12), px(18), px(12)); background = fundo(0xFF1F56D8.toInt(), 24); setOnClickListener { parado = true; text = "…" } }
        if (poe(v, false, Gravity.TOP)) { faixa = v; s.teclado(true) } }
    private fun tiraFaixa() { s.fio.removeCallbacks(some); faixa?.let { faixa = null; sai(it); s.teclado(false) } }
    fun tira() { s.fio.post { tiraFaixa(); tiraCaixa() } }
    private fun tiraCaixa() { val v = caixa; caixa = null; id = ""; sai(v) }

    /** Mostra a pergunta e volta na hora; `resposta` diz o que foi tocado. Uma de cada vez. */
    fun pergunta(o: JSONObject): JSONObject { id = o.getString("id"); dita = null
        s.fio.post { sai(caixa); caixa = null; val nasceu = SystemClock.uptimeMillis()
            val c = LinearLayout(s).apply { orientation = LinearLayout.VERTICAL; setPadding(px(20), px(18), px(20), px(14)); background = fundo(Color.WHITE, 24); elevation = px(12).toFloat() }
            c.addView(TextView(s).apply { text = o.getString("titulo"); setTextColor(0xFF15181E.toInt()); textSize = 18f; paint.isFakeBoldText = true })
            c.addView(TextView(s).apply { text = o.getString("texto"); setTextColor(0xFF5B6270.toInt()); textSize = 16f; setPadding(0, px(8), 0, px(12)); maxHeight = px(260); movementMethod = ScrollingMovementMethod() })
            val l = LinearLayout(s); for ((valor, rotulo, cor, letra) in listOf(Quatro("nao", o.getString("nao"), 0xFFE4E7EC.toInt(), 0xFF15181E.toInt()), Quatro("sim", o.getString("sim"), 0xFF1F56D8.toInt(), Color.WHITE)))
                // Um toque que já vinha para o app de baixo não pode virar um sim; e um app por cima disto também não.
                l.addView(Button(s).apply { text = rotulo; isAllCaps = false; textSize = 16f; setTextColor(letra); background = fundo(cor, 26); filterTouchesWhenObscured = true; setOnClickListener { if (SystemClock.uptimeMillis() - nasceu > 600) { dita = valor; sai(c); if (caixa === c) caixa = null } } }, LinearLayout.LayoutParams(0, px(52), 1f).apply { setMargins(px(4), 0, px(4), 0) })
            c.addView(l); if (poe(c, true, Gravity.BOTTOM)) caixa = c else dita = "sem_lugar" }
        return JSONObject() }
    private data class Quatro(val a: String, val b: String, val c: Int, val d: Int)
    fun resposta(o: JSONObject): JSONObject { if (o.getString("id") != id) return JSONObject().put("dita", "sumiu"); if (o.optBoolean("cancela")) { s.fio.post(::tiraCaixa); return JSONObject() }
        val fim = SystemClock.uptimeMillis() + 2000; while (dita == null && SystemClock.uptimeMillis() < fim) SystemClock.sleep(50); val r = dita; if (r != null) id = ""; return JSONObject().put("dita", r.orEmpty()) }
    /** Este ponto cai em algo nosso? Um toque do agente ali seria ele respondendo por você. */
    fun tapa(x: Int, y: Int, display: Int): Boolean { if (display != 0) return false; val q = IntArray(2); return listOfNotNull(faixa, caixa).any { v -> v.getLocationOnScreen(q); Rect(q[0], q[1], q[0] + v.width, q[1] + v.height).contains(x, y) } }
}
