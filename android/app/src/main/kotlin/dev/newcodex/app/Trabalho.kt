package dev.newcodex.app

import android.app.Notification
import android.app.NotificationChannel
import android.app.NotificationManager
import android.app.PendingIntent
import android.app.Service
import android.content.Context
import android.content.Intent
import android.content.pm.ServiceInfo
import android.os.Build
import android.os.PowerManager
import androidx.core.app.NotificationCompat
import androidx.core.app.ServiceCompat
import androidx.core.content.ContextCompat
import dev.newcodex.nucleo.Resposta

/** Mantém o app acordado enquanto o agente trabalha ou um login espera o navegador. Sem isto o Android congela o processo segundos depois de a tela sair. */
class Trabalho : Service() {
    private var acordado: PowerManager.WakeLock? = null
    override fun onBind(intent: Intent?) = null

    override fun onStartCommand(intent: Intent?, flags: Int, startId: Int): Int {
        when (intent?.action) {
            PARA -> app.trabalhando.forEach { it.para() }
            SIM, NAO -> app.esperando.firstOrNull { it.pergunta?.acao?.id == intent.getStringExtra("id") && it.pergunta?.acao?.perigo == false }?.responde(if (intent.action == SIM) Resposta.Sim else Resposta.Nao())
        }
        // Primeiro plano sempre, mesmo que já não haja nada: quem foi chamado assim tem 5 segundos para aparecer.
        val deu = runCatching { ServiceCompat.startForeground(this, FIXA, monta(app), if (Build.VERSION.SDK_INT >= 34) ServiceInfo.FOREGROUND_SERVICE_TYPE_SPECIAL_USE else 0) }.isSuccess
        if (!deu && !precisa(app)) { stopSelf(); return START_NOT_STICKY } // reaberto pelo Android depois de encerrado: quem avisa é o App
        if (acordado == null) acordado = getSystemService(PowerManager::class.java).newWakeLock(PowerManager.PARTIAL_WAKE_LOCK, "newcodex:trabalho").apply { setReferenceCounted(false) }
        instancia = this
        confere()
        // Se o celular encerrar o app no meio do trabalho, o Android o reabre, e a pessoa é avisada de que ele parou.
        return START_STICKY
    }
    private fun confere() {
        // Esperando você responder não há o que calcular: solta o processador, e o celular dorme.
        val rodando = entrando || app.telefone.fundo.esperando || app.temDownload || app.linuxFazendo.isNotEmpty() || app.trabalhando.any { !it.esperaVoce && it.dormeAte <= System.currentTimeMillis() }
        if (rodando) acordado?.acquire(6 * 60 * 60_000L) else acordado?.takeIf { it.isHeld }?.release()
        if (!app.temLigado) comando?.takeIf { it.isHeld }?.release()
        if (!precisa(app)) { instancia = null; ServiceCompat.stopForeground(this, ServiceCompat.STOP_FOREGROUND_REMOVE); stopSelf() }
    }
    override fun onDestroy() { if (instancia === this) instancia = null; acordado?.takeIf { it.isHeld }?.release(); super.onDestroy() }

    companion object {
        private const val FIXA = 1
        private const val PERGUNTA = 2 // com a chave da conversa: cada uma tem a sua
        private const val FIM = 3
        const val CONVERSA = "conversa"
        private const val PARA = "para"
        private const val SIM = "sim"
        private const val NAO = "nao"
        @Volatile var entrando = false
        /** Um comando que a pessoa ou o agente deixou rodando: acordado enquanto ele mostra serviço, e por mais dez minutos. Um servidor parado não segura o celular. */
        private var comando: PowerManager.WakeLock? = null
        private var segurou = 0L
        @Synchronized fun segura(app: App) {
            val agora = System.currentTimeMillis(); if (agora - segurou < 60_000 && comando?.isHeld == true) return
            segurou = agora; (comando ?: app.getSystemService(PowerManager::class.java).newWakeLock(PowerManager.PARTIAL_WAKE_LOCK, "newcodex:comando").apply { setReferenceCounted(false) }.also { comando = it }).acquire(10 * 60_000L)
        }
        /** Até `quando` não há o que fazer: solta o processador e pede ao Android para acordar nessa hora. */
        fun dorme(app: App, quando: Long) {
            instancia?.confere()
            app.getSystemService(android.app.AlarmManager::class.java).setAndAllowWhileIdle(android.app.AlarmManager.RTC_WAKEUP, quando, manda(app, ACORDA))
        }
        private const val ACORDA = "acorda"
        fun interrompeu(app: App, chave: String, nome: String) { val texto = app.getString(R.string.f_interrompeu); canais(app).notify(chave, FIM, base(app, "avisos").setContentIntent(PendingIntent.getActivity(app, chave.hashCode(), Intent(app, Principal::class.java).putExtra(CONVERSA, chave), PendingIntent.FLAG_IMMUTABLE or PendingIntent.FLAG_UPDATE_CURRENT)).setContentTitle(nome).setContentText(texto).setStyle(NotificationCompat.BigTextStyle().bigText(texto)).setAutoCancel(true).build()) }
        /** Quem para o serviço é ele mesmo: pará-lo por fora antes de ele aparecer derruba o app. */
        private var instancia: Trabalho? = null
        fun confere() { instancia?.confere() }
        fun avisa(app: App, titulo: String, texto: String, m: Motor? = null) { if (if (m == null) !app.aVista else !app.naFrente(m)) canais(app).notify(m?.chave, FIM, base(app, "avisos", m).setContentTitle(titulo).setContentText(texto).setAutoCancel(true).build()) }
        /** O programa de uma aba do terminal chamou, e o app não está na tela: o toque leva ao terminal do projeto. */
        fun chamaDoTerminal(app: App, projeto: String, titulo: String, texto: String) { if (!app.aVista) canais(app).notify(TERMINAL + projeto, FIM, base(app, "avisos").setContentIntent(PendingIntent.getActivity(app, (TERMINAL + projeto).hashCode(), Intent(app, Principal::class.java).putExtra(TERMINAL, projeto), PendingIntent.FLAG_IMMUTABLE or PendingIntent.FLAG_UPDATE_CURRENT)).setContentTitle(titulo).setContentText(texto).setAutoCancel(true).build()) }
        const val TERMINAL = "terminal:"
        fun tira(app: App, chave: String) { val nm = app.getSystemService(NotificationManager::class.java); nm.cancel(chave, FIM); nm.cancel(chave, PERGUNTA) }
        private fun precisa(app: App) = entrando || app.telefone.fundo.esperando || app.temDownload || app.linuxFazendo.isNotEmpty() || app.temLigado || app.trabalhando.isNotEmpty()

        private fun canais(c: Context) = c.getSystemService(NotificationManager::class.java).apply {
            createNotificationChannel(NotificationChannel("trabalho", c.getString(R.string.canal_trabalho), NotificationManager.IMPORTANCE_LOW))
            createNotificationChannel(NotificationChannel("avisos", c.getString(R.string.canal_avisos), NotificationManager.IMPORTANCE_HIGH))
        }
        /** Abre a conversa de que a notificação fala. */
        private fun abre(c: Context, m: Motor?) = PendingIntent.getActivity(c, m?.chave.hashCode(), Intent(c, Principal::class.java).apply { if (m != null) putExtra(CONVERSA, m.chave) }, PendingIntent.FLAG_IMMUTABLE or PendingIntent.FLAG_UPDATE_CURRENT)
        private fun manda(c: Context, acao: String, id: String = "") = PendingIntent.getService(c, (acao + id).hashCode(), Intent(c, Trabalho::class.java).setAction(acao).putExtra("id", id), PendingIntent.FLAG_IMMUTABLE or PendingIntent.FLAG_UPDATE_CURRENT)
        private fun base(c: Context, canal: String, m: Motor? = null) = NotificationCompat.Builder(c, canal).setSmallIcon(R.drawable.aviso).setColor(0xFF1F56D8.toInt()).setContentIntent(abre(c, m))

        private fun monta(app: App): Notification {
            canais(app)
            val quantos = app.trabalhando.size; val em = app.trabalhando.firstOrNull()
            return base(app, "trabalho", em).setContentTitle(if (em == null) app.baixando?.let { app.getString(R.string.baixando, it.nome) } ?: app.getString(if (app.linuxFazendo.isNotEmpty()) R.string.linux_instalando else if (app.telefone.fundo.esperando) R.string.sp_procura else if (app.temLigado) R.string.comando_rodando else R.string.entrando) else if (quantos > 1) app.resources.getQuantityString(R.plurals.trabalhando, quantos, quantos) else app.getString(R.string.trabalhando_em, app.nomeDe(em.projeto))).setOngoing(true).setOnlyAlertOnce(true).setForegroundServiceBehavior(NotificationCompat.FOREGROUND_SERVICE_IMMEDIATE)
                .apply { if (em != null) addAction(0, app.getString(R.string.parar), manda(app, PARA)) }.build()
        }

        fun liga(app: App) { Quadro.atualiza(app); runCatching { ContextCompat.startForegroundService(app, Intent(app, Trabalho::class.java)) } }

        /** Mostra ou tira a pergunta da barra de notificações. O que é perigoso só se aprova com o app aberto, vendo o comando inteiro. */
        fun atualiza(app: App) {
            instancia?.confere(); Quadro.atualiza(app)
            val nm = canais(app)
            for (m in app.trabalhando) if (!m.esperaVoce || app.naFrente(m)) nm.cancel(m.chave, PERGUNTA) else pergunta(app, nm, m)
        }
        private fun pergunta(app: App, nm: NotificationManager, m: Motor) {
            val p = m.pergunta
            if (p == null) {
                val dito = m.consulta?.perguntas?.joinToString("\n") { it.pergunta } ?: app.getString(R.string.plano_pronto)
                nm.notify(m.chave, PERGUNTA, base(app, "avisos", m).setContentTitle(app.getString(R.string.precisa_de_voce, app.nomeDe(m.projeto))).setContentText(dito).setStyle(NotificationCompat.BigTextStyle().bigText(dito)).setAutoCancel(true).build())
                return
            }
            val texto = frase(app, p.acao.nome, p.acao.args)
            nm.notify(m.chave, PERGUNTA, base(app, "avisos", m).setSubText(app.nomeDe(m.projeto)).setContentTitle(titulo(app, p.acao)).setContentText(texto).setStyle(NotificationCompat.BigTextStyle().bigText(texto)).setAutoCancel(true)
                .apply { if (!p.acao.perigo) { addAction(0, app.getString(R.string.permitir), manda(app, SIM, p.acao.id)); addAction(0, app.getString(R.string.recusar), manda(app, NAO, p.acao.id)) } }.build())
        }

        fun acabou(app: App, m: Motor, texto: String) {
            instancia?.confere()
            canais(app).cancel(m.chave, PERGUNTA); atualiza(app)
            if (texto.isEmpty() || app.motorDe(m.chave) !== m) return // parada pela pessoa, ou apagada
            if (!app.naFrente(m) && m.chave !in app.novas) app.novas += m.chave
            avisa(app, app.nomeDe(m.projeto), texto, m)
        }
        fun acabouLogin(app: App) { entrando = false; instancia?.confere() }
    }
}
