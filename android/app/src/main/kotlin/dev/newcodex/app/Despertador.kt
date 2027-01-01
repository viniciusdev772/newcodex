package dev.newcodex.app

import android.app.AlarmManager
import android.app.PendingIntent
import android.content.BroadcastReceiver
import android.content.Context
import android.content.Intent
import android.os.Build
import kotlinx.coroutines.Dispatchers
import kotlinx.coroutines.delay
import kotlinx.coroutines.launch
import kotlinx.coroutines.withContext

/** Os pedidos do /schedule (Agenda.kt): o Android acorda o app na hora, mesmo fechado. Reiniciar o celular ou atualizar o app apaga os alarmes, e por isso eles são marcados de novo. */
class Despertador : BroadcastReceiver() {
    override fun onReceive(c: Context, i: Intent) {
        val espera = goAsync(); val app = c.app
        // O Android só deixa começar o serviço por alguns segundos depois do alarme: o pedido precisa sair antes de este aviso terminar.
        app.escopo.launch { try { vez(app); delay(3000) } finally { espera.finish() } }
    }

    companion object {
        private fun intento(app: App) = PendingIntent.getBroadcast(app, 0, Intent(app, Despertador::class.java), PendingIntent.FLAG_IMMUTABLE or PendingIntent.FLAG_UPDATE_CURRENT)
        /** Roda os que já chegaram e marca o próximo. */
        suspend fun vez(app: App) {
            for (x in withContext(Dispatchers.IO) { app.agenda.vez(System.currentTimeMillis()) }) app.rodaAgendado(x)
            marca(app)
        }
        suspend fun marca(app: App) {
            val quando = withContext(Dispatchers.IO) { app.agenda.proximo() }; val a = app.getSystemService(AlarmManager::class.java)
            if (quando == null) a.cancel(intento(app))
            else if (Build.VERSION.SDK_INT < 31 || a.canScheduleExactAlarms()) a.setExactAndAllowWhileIdle(AlarmManager.RTC_WAKEUP, quando, intento(app))
            else a.setAndAllowWhileIdle(AlarmManager.RTC_WAKEUP, quando, intento(app)) // sem a licença, o Android pode atrasar alguns minutos
        }
    }
}
