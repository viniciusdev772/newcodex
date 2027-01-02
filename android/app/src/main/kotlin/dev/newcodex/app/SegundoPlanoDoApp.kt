package dev.newcodex.app

import android.Manifest
import android.app.NotificationChannel
import android.app.NotificationManager
import android.app.PendingIntent
import android.content.Context
import android.content.Intent
import android.content.pm.PackageManager
import android.net.nsd.NsdManager
import android.net.nsd.NsdServiceInfo
import android.os.Build
import android.provider.Settings
import androidx.compose.runtime.*
import androidx.core.app.NotificationCompat
import androidx.core.app.RemoteInput
import dev.newcodex.nucleo.*
import kotlinx.coroutines.*
import java.net.NetworkInterface

/**
 * A tela em segundo plano, do lado do Android: achar as portas da Depuração por Wi-Fi na rede, receber o código do pareamento e dizer em que pé está. Quem fala com o `adb`
 * é `Depuracao`, no núcleo. O app nunca liga a Depuração por Wi-Fi: a chave é da pessoa.
 */
class SegundoPlanoDoApp(private val app: App) {
    private val adb = Depuracao(app.linux, app.filesDir.resolve("adb"))
    var pareado by mutableStateOf(adb.pareada); private set
    var ocupado by mutableStateOf(false); private set
    var erro by mutableStateOf(""); private set
    val preparado get() = app.linux.instalado && app.linux.tem(Linux.ADB)
    /** O Linux, se ainda não houver, e depois o adb. */
    fun prepara() { if (!app.linux.instalado) app.ligaLinux() else app.instalaNoLinux(Linux.ADB) }
    fun esquece() { app.escopo.launch { withContext(Dispatchers.IO) { adb.esquece() }; pareado = false; erro = "" } }

    private val porta = PortaDoAdb(app.filesDir.resolve("porta-adb")) { acha(LIGA, 5000) }
    fun tela() = adb.tela({ porta.acha() }, { val m = app.resources.displayMetrics; Triple(minOf(m.widthPixels, m.heightPixels), maxOf(m.widthPixels, m.heightPixels), m.densityDpi) }) { p -> app.packageManager.getLaunchIntentForPackage(p)?.component?.flattenToString() ?: throw IllegalArgumentException("$p has no screen to open") }

    /** O caminho inteiro, como o agente o faz: achar a porta, conectar, criar a tela, abrir o app nela e ler. Para em quem falhar, e diz. */
    var teste by mutableStateOf<Pair<Boolean, String>?>(null); private set
    fun testa() { if (ocupado) return; val p = app.telefone.liberados.firstOrNull { app.packageManager.getLaunchIntentForPackage(it) != null } ?: run { teste = false to app.getString(R.string.sp_teste_app); return }; ocupado = true; teste = null
        app.escopo.launch { val c = app.telefone.celular {}; try { if (!app.telefone.acordado()) { app.telefone.rele(); teste = false to app.getString(R.string.cel_parado_d); return@launch }; c.comeca(); c.usa(kotlinx.serialization.json.buildJsonObject { put("action", kotlinx.serialization.json.JsonPrimitive("open")); put("where", kotlinx.serialization.json.JsonPrimitive("background")); put("app", kotlinx.serialization.json.JsonPrimitive(p)) }) { it }; teste = true to app.getString(R.string.sp_teste_bom, app.telefone.nomeDe(p)) }
            catch (e: CancellationException) { throw e } catch (e: Exception) { teste = false to app.getString(R.string.sp_teste_ruim, e.message.orEmpty()) } finally { withContext(NonCancellable) { withTimeoutOrNull(5000) { c.termina() } }; ocupado = false } } }

    /** Sem `porta`, procura a da janela "Parear dispositivo com código", que precisa estar aberta. */
    fun pareia(codigo: String, porta: Int?, fim: () -> Unit = {}) { if (ocupado) return fim(); ocupado = true; erro = ""
        app.escopo.launch { try { val c = codigo.filter { it in '0'..'9' }; erro = if (c.length != 6) app.getString(R.string.sp_seis) else { val p = porta ?: acha(PAREIA, 4000) ?: achada; if (p == null) app.getString(R.string.sp_sem_janela) else withContext(Dispatchers.IO) { adb.pareia(p, c) }?.let { app.getString(R.string.sp_falhou, it) }.orEmpty() }
                pareado = adb.pareada; if (erro.isEmpty()) vigia?.cancel(); avisa(erro.ifEmpty { app.getString(R.string.sp_pronto) }, pede = erro.isNotEmpty())
            } catch (e: CancellationException) { throw e } catch (e: Exception) { erro = app.diz(e); avisa(erro, pede = true) } finally { ocupado = false; fim() } } }

    // ---------- o código, respondido na notificação ----------

    /** A janela do código fecha se a pessoa sair dela. Por isso a resposta é na notificação, que não a tira do lugar. */
    fun comeca(c: Context) { erro = ""; vigia?.cancel(); achada = null; esperando = true; Trabalho.liga(app); avisa(app.getString(R.string.sp_digite), pede = true)
        // Procura até a janela abrir e chama a pessoa na hora, com o campo do código. A janela fechada e aberta de novo tem outra porta.
        vigia = app.escopo.launch { try { withTimeoutOrNull(5 * 60_000L) { while (true) { val p = acha(PAREIA, 10_000); if (!ocupado && p != achada) { achada = p; if (p != null) avisa(app.getString(R.string.sp_achei), pede = true) }; delay(1500) } }; nm.cancel("segundo-plano", 1) } finally { if (vigia == null || vigia === coroutineContext[Job]) { esperando = false; Trabalho.confere() } } }
        Fundo.abre(c, listOf(Intent(Settings.ACTION_APPLICATION_DEVELOPMENT_SETTINGS).putExtra(":settings:fragment_args_key", "toggle_adb_wireless"), Intent(Settings.ACTION_DEVICE_INFO_SETTINGS))) }
    private var vigia: Job? = null; private var achada: Int? = null
    /** O serviço segura o app acordado enquanto a pessoa está nas configurações do Android. */
    @Volatile var esperando = false; private set
    private val nm get() = app.getSystemService(NotificationManager::class.java)
    val podeAvisar get() = Build.VERSION.SDK_INT < 33 || app.checkSelfPermission(Manifest.permission.POST_NOTIFICATIONS) == PackageManager.PERMISSION_GRANTED
    private fun avisa(texto: String, pede: Boolean) { nm.createNotificationChannel(NotificationChannel("avisos", app.getString(R.string.canal_avisos), NotificationManager.IMPORTANCE_HIGH))
        val n = NotificationCompat.Builder(app, "avisos").setSmallIcon(R.drawable.aviso).setColor(0xFF1F56D8.toInt()).setContentTitle(app.getString(R.string.sp_titulo)).setContentText(texto).setStyle(NotificationCompat.BigTextStyle().bigText(texto)).setAutoCancel(!pede)
        if (pede) n.addAction(NotificationCompat.Action.Builder(0, app.getString(R.string.sp_codigo), PendingIntent.getBroadcast(app, 77, Intent(app, Chegada::class.java).setAction(Chegada.CODIGO), PendingIntent.FLAG_UPDATE_CURRENT or if (Build.VERSION.SDK_INT >= 31) PendingIntent.FLAG_MUTABLE else 0)).addRemoteInput(RemoteInput.Builder("codigo").setLabel(app.getString(R.string.sp_codigo)).build()).build())
        runCatching { nm.notify("segundo-plano", 1, n.build()) } }

    // ---------- achar a porta ----------

    /** O celular anuncia a si mesmo na rede. Só vale o anúncio que aponta para um endereço dele: o de outro aparelho na mesma rede, não. */
    private suspend fun acha(tipo: String, ms: Long): Int? { val nsd = app.getSystemService(NsdManager::class.java) ?: return null; val achou = CompletableDeferred<Int>(); val fila = ArrayDeque<NsdServiceInfo>(); var resolvendo = false
        fun proximo() { synchronized(fila) { if (resolvendo) return; val s = fila.removeFirstOrNull() ?: return; resolvendo = true
            @Suppress("DEPRECATION") nsd.resolveService(s, object : NsdManager.ResolveListener { // uma de cada vez: o Android recusa duas juntas
                override fun onResolveFailed(i: NsdServiceInfo, e: Int) { synchronized(fila) { resolvendo = false }; proximo() }
                override fun onServiceResolved(i: NsdServiceInfo) { val h = @Suppress("DEPRECATION") i.host; if (h != null && runCatching { NetworkInterface.getByInetAddress(h) }.getOrNull() != null) achou.complete(i.port); synchronized(fila) { resolvendo = false }; proximo() } }) } }
        val ouve = object : NsdManager.DiscoveryListener { override fun onDiscoveryStarted(t: String) {}; override fun onDiscoveryStopped(t: String) {}; override fun onStopDiscoveryFailed(t: String, e: Int) {}; override fun onServiceLost(s: NsdServiceInfo) {}
            override fun onStartDiscoveryFailed(t: String, e: Int) { achou.cancel() }; override fun onServiceFound(s: NsdServiceInfo) { synchronized(fila) { fila += s }; proximo() } }
        return try { nsd.discoverServices(tipo, NsdManager.PROTOCOL_DNS_SD, ouve); withTimeoutOrNull(ms) { runCatching { achou.await() }.getOrNull() } } catch (_: IllegalArgumentException) { null } finally { runCatching { nsd.stopServiceDiscovery(ouve) } } }
    private companion object { const val LIGA = "_adb-tls-connect._tcp"; const val PAREIA = "_adb-tls-pairing._tcp" }
}
