package dev.newcodex.maos

import android.app.Activity
import android.content.Intent
import android.os.Bundle
import android.provider.Settings
import android.view.Gravity
import android.widget.Button
import android.widget.LinearLayout
import android.widget.TextView

/** Só diz o que isto é e leva às duas chaves do Android. Os ajustes de verdade ficam no NewCodex. */
class Inicio : Activity() {
    override fun onResume() { super.onResume(); val d = resources.displayMetrics.density; val m = (24 * d).toInt()
        val c = LinearLayout(this).apply { orientation = LinearLayout.VERTICAL; gravity = Gravity.CENTER_VERTICAL; setPadding(m, m, m, m) }
        fun botao(t: String, faz: () -> Unit) = c.addView(Button(this).apply { text = t; isAllCaps = false; textSize = 16f; setOnClickListener { runCatching(faz) } })
        c.addView(TextView(this).apply { text = getString(R.string.nome); textSize = 26f }); c.addView(TextView(this).apply { text = getString(R.string.texto); textSize = 16f; setPadding(0, m / 2, 0, m) })
        fun chave(t: Int, sim: Boolean) = "${getString(t)}: ${getString(if (sim) R.string.ligado else R.string.desligado)}"
        botao(chave(R.string.acessibilidade, Maos.vivo != null)) { startActivity(Intent(Settings.ACTION_ACCESSIBILITY_SETTINGS)) }
        botao(chave(R.string.notificacoes, Ouvidos.vivo != null)) { startActivity(Intent(Settings.ACTION_NOTIFICATION_LISTENER_SETTINGS)) }
        botao(getString(R.string.abrir)) { packageManager.getLaunchIntentForPackage("dev.newcodex.app")?.let(::startActivity) }
        setContentView(c) }
    override fun onCreate(b: Bundle?) { super.onCreate(b); title = getString(R.string.nome) }
}
