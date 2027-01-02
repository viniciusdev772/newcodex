package dev.newcodex.maos

import android.app.Notification
import android.app.RemoteInput
import android.content.Intent
import android.os.Bundle
import android.service.notification.NotificationListenerService
import android.service.notification.StatusBarNotification
import org.json.JSONArray
import org.json.JSONObject

/** As notificações que estão à vista agora. Nada é guardado. Do Android 15 em diante, as que trazem códigos de login já chegam escondidas pelo sistema. */
class Ouvidos : NotificationListenerService() {
    companion object { @Volatile var vivo: Ouvidos? = null; private set }
    override fun onListenerConnected() { vivo = this }
    override fun onListenerDisconnected() { if (vivo === this) vivo = null }
    override fun onDestroy() { if (vivo === this) vivo = null; super.onDestroy() }

    private fun todas() = activeNotifications.orEmpty().filter { it.packageName != "dev.newcodex.app" && it.packageName != packageName && !it.isOngoing && it.notification.flags and Notification.FLAG_GROUP_SUMMARY == 0 }.sortedByDescending { it.postTime }
    private fun id(n: StatusBarNotification) = Integer.toHexString(n.key.hashCode())
    /** O "Responder" que a própria notificação oferece: é o mesmo botão que a pessoa usaria. */
    private fun resposta(n: StatusBarNotification) = n.notification.actions.orEmpty().firstOrNull { a -> a.remoteInputs.orEmpty().any { it.allowFreeFormInput } }
    private fun texto(n: Notification): String { val e = n.extras
        @Suppress("DEPRECATION") val falas = e.getParcelableArray(Notification.EXTRA_MESSAGES).orEmpty().mapNotNull { m -> (m as? Bundle)?.let { b -> listOfNotNull(b.getCharSequence("sender"), b.getCharSequence("text")).joinToString(": ") } }
        return falas.takeLast(8).joinToString("\n").ifEmpty { (e.getCharSequence(Notification.EXTRA_BIG_TEXT) ?: e.getCharSequence(Notification.EXTRA_TEXT))?.toString().orEmpty() } }

    fun atende(op: String, o: JSONObject): JSONObject { if (op == "recados") return JSONObject().put("l", JSONArray().also { l -> for (n in todas()) l.put(JSONObject().put("id", id(n)).put("pacote", n.packageName).put("titulo", n.notification.extras.getCharSequence(Notification.EXTRA_TITLE)?.toString().orEmpty().take(300)).put("texto", texto(n.notification).take(4000)).put("responde", resposta(n) != null)) })
        val n = todas().firstOrNull { id(it) == o.getString("id") } ?: return erro("that notification is gone")
        if (op == "tira") { cancelNotification(n.key); return JSONObject() }
        val a = resposta(n) ?: return erro("that notification cannot be answered"); val i = Intent().addFlags(Intent.FLAG_RECEIVER_FOREGROUND); RemoteInput.addResultsToIntent(a.remoteInputs, i, Bundle().apply { for (r in a.remoteInputs) if (r.allowFreeFormInput) putCharSequence(r.resultKey, o.getString("texto")) })
        a.actionIntent.send(this, 0, i); return JSONObject() }
}
