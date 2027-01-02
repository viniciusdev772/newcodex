package dev.newcodex.app

import android.app.PendingIntent
import android.appwidget.AppWidgetManager
import android.appwidget.AppWidgetProvider
import android.content.ComponentName
import android.content.Context
import android.content.Intent
import android.net.Uri
import android.view.View
import android.widget.RemoteViews
import androidx.core.content.IntentCompat

/** O quadro da tela inicial: o que os agentes fazem agora e quanto das assinaturas já foi. Só mostra o que o app já sabe: não pergunta nada a ninguém. */
class Quadro : AppWidgetProvider() {
    override fun onUpdate(c: Context, g: AppWidgetManager, ids: IntArray) = atualiza(c.app)

    companion object {
        fun atualiza(app: App) { val g = AppWidgetManager.getInstance(app) ?: return; val ids = runCatching { g.getAppWidgetIds(ComponentName(app, Quadro::class.java)) }.getOrNull() ?: return; if (ids.isNotEmpty()) runCatching { g.updateAppWidget(ids, monta(app)) } }

        internal fun monta(app: App): RemoteViews { val c = Idioma.veste(app); val v = RemoteViews(app.packageName, R.layout.quadro); val espera = app.trabalhando.firstOrNull { it.esperaVoce }; val n = app.trabalhando.size
            v.setTextViewText(R.id.agora, if (espera != null) c.getString(R.string.d_q_espera, app.nomeDe(espera.projeto)) else if (n > 0) c.resources.getQuantityString(R.plurals.d_q_trabalha, n, n) else c.getString(R.string.d_q_livre))
            val l = listOfNotNull(app.cota?.maior()?.let { "Claude" to it }, app.cotaChatGpt?.maior()?.let { "ChatGPT" to it }) + app.contasDele.mapNotNull { (id, nome) -> app.limites[id]?.cota?.maior()?.let { nome to it } }
            val dois = l.sortedByDescending { it.second.usado }.take(2)
            for ((i, lugar) in listOf(Triple(R.id.um, R.id.um_nome, R.id.um_barra), Triple(R.id.dois, R.id.dois_nome, R.id.dois_barra)).withIndex()) { val x = dois.getOrNull(i)
                v.setViewVisibility(lugar.first, if (x == null) View.GONE else View.VISIBLE); if (x != null) { v.setTextViewText(lugar.second, "${x.first} · ${nomeDaJanela(c, x.second.id)} · ${por(x.second.usado)}"); v.setProgressBar(lugar.third, 100, x.second.usado.toInt().coerceIn(0, 100), false) } }
            v.setViewVisibility(R.id.sem_uso, if (dois.isEmpty()) View.VISIBLE else View.GONE); v.setTextViewText(R.id.sem_uso, c.getString(R.string.d_q_sem_uso)); v.setContentDescription(R.id.nova, c.getString(R.string.nova_conversa))
            v.setOnClickPendingIntent(R.id.quadro, abre(app, espera?.let { Trabalho.CONVERSA to it.chave })); v.setOnClickPendingIntent(R.id.nova, abre(app, Principal.IR to "nova"))
            return v }
        private fun abre(c: Context, extra: Pair<String, String>?) = PendingIntent.getActivity(c, ("quadro" + extra?.second).hashCode(), Intent(c, Principal::class.java).apply { if (extra != null) putExtra(extra.first, extra.second) }, PendingIntent.FLAG_IMMUTABLE or PendingIntent.FLAG_UPDATE_CURRENT)
    }
}

/** O que outro app mandou pelo "Compartilhar": texto, imagens ou um .zip com um projeto. Vai só para o que está sendo escrito: quem envia ao agente é a pessoa. */
class Recebido(val texto: String?, val imagens: List<Uri>, val zip: Uri?) {
    val nada get() = texto.isNullOrBlank() && imagens.isEmpty() && zip == null

    companion object {
        /** null: não é um compartilhamento. Só endereços `content:` de outros apps: um `file:`, ou um do próprio NewCodex, faria o app entregar os arquivos dele. */
        fun de(c: Context, i: Intent): Recebido? { if (i.action != Intent.ACTION_SEND && i.action != Intent.ACTION_SEND_MULTIPLE) return null
            val l = (if (i.action == Intent.ACTION_SEND) listOfNotNull(IntentCompat.getParcelableExtra(i, Intent.EXTRA_STREAM, Uri::class.java)) else IntentCompat.getParcelableArrayListExtra(i, Intent.EXTRA_STREAM, Uri::class.java).orEmpty())
                .filter { it.scheme == "content" && it.authority.orEmpty().substringAfterLast('@').let { a -> a.isNotEmpty() && !a.startsWith(c.packageName) } }.take(8)
            fun tipo(u: Uri) = runCatching { c.contentResolver.getType(u) }.getOrNull() ?: i.type.orEmpty()
            val (imagens, outros) = l.partition { tipo(it).startsWith("image/") }; val titulo = i.getStringExtra(Intent.EXTRA_SUBJECT)?.trim().orEmpty(); val dito = i.getCharSequenceExtra(Intent.EXTRA_TEXT)?.toString()?.trim().orEmpty()
            return Recebido((if (titulo.isNotEmpty() && !dito.startsWith(titulo)) "$titulo\n$dito" else dito).take(200_000).trim().ifEmpty { null }, imagens, outros.firstOrNull { "zip" in tipo(it) }) }
    }
}
