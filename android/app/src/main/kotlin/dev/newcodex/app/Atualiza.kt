package dev.newcodex.app

import android.app.PendingIntent
import android.content.BroadcastReceiver
import android.content.Context
import android.content.Intent
import android.content.pm.PackageInstaller
import android.net.Uri
import android.os.Build
import android.provider.Settings
import android.widget.Toast
import androidx.activity.compose.BackHandler
import androidx.compose.foundation.layout.*
import androidx.compose.foundation.rememberScrollState
import androidx.compose.foundation.verticalScroll
import androidx.compose.material3.*
import androidx.compose.runtime.*
import androidx.compose.ui.Modifier
import androidx.compose.ui.platform.LocalContext
import androidx.compose.ui.res.stringResource
import androidx.compose.ui.text.font.FontWeight
import androidx.compose.ui.unit.dp
import androidx.compose.ui.unit.sp
import androidx.core.content.IntentCompat
import androidx.core.content.edit
import androidx.core.content.pm.PackageInfoCompat
import dev.newcodex.nucleo.Atualizador
import dev.newcodex.nucleo.FalhaDita
import dev.newcodex.nucleo.Versao
import java.io.File
import kotlinx.coroutines.*

/**
 * A atualização do app pelo que o GitHub Actions publica. Procurar e baixar acontecem sozinhos; instalar espera o toque da pessoa, porque
 * encerra o app, e com ele o agente, o terminal e os servidores.
 */
class Atualizacoes(private val app: App) {
    enum class Fase { PARADA, PROCURANDO, BAIXANDO, INSTALANDO }
    private val prefs = app.getSharedPreferences("ajustes", Context.MODE_PRIVATE)
    private val daqui = Atualizador(app.filesDir.resolve("atualizacao"))
    private val pacote = app.packageManager.getPackageInfo(app.packageName, 0)
    val codigo = PackageInfoCompat.getLongVersionCode(pacote).toInt()
    val nome = "${pacote.versionName} ($codigo)"

    var sozinha by mutableStateOf(prefs.getBoolean("atualizar", true)); private set
    var fase by mutableStateOf(Fase.PARADA); private set
    var quanto by mutableIntStateOf(0); private set
    var nova by mutableStateOf<Versao?>(null); private set
    /** O APK conferido, pronto para instalar. */
    var arquivo by mutableStateOf<File?>(null); private set
    var emDia by mutableStateOf(false); private set
    var erro by mutableStateOf<Exception?>(null); private set
    /** Mostrar o que mudou, uma vez por versão. */
    var convida by mutableStateOf(false); private set
    private var olhou = 0L

    fun liga(sim: Boolean) { sozinha = sim; prefs.edit { putBoolean("atualizar", sim) }; if (sim) aoVoltar() }
    // ponytail: só olha com o app sendo aberto. Um trabalho periódico acordaria o celular para avisar de algo que só serve a quem abre o app.
    fun aoVoltar() { if (sozinha && arquivo == null && System.currentTimeMillis() - olhou > 6 * 3_600_000L) procura() }
    fun depois() { convida = false; nova?.let { v -> prefs.edit { putInt("atualizacaoVista", v.codigo) } } }

    fun procura() {
        if (fase != Fase.PARADA) return
        fase = Fase.PROCURANDO; erro = null; emDia = false; olhou = System.currentTimeMillis()
        app.escopo.launch { try {
            val v = daqui.procura(codigo); nova = v; arquivo = null
            if (v == null) { emDia = true; withContext(Dispatchers.IO) { daqui.limpa(null) } } else {
                fase = Fase.BAIXANDO; quanto = 0
                arquivo = daqui.baixa(v) { q -> app.naTela { quanto = q } }
                convida = prefs.getInt("atualizacaoVista", 0) != v.codigo
            }
        } catch (e: CancellationException) { throw e } catch (e: Exception) { erro = e } finally { fase = Fase.PARADA } }
    }

    /** Do Android 12 em diante, um app atualiza a si mesmo sem outra pergunta; antes, o sistema mostra a dele. */
    fun instala(c: Context) {
        val f = arquivo ?: return; if (fase != Fase.PARADA) return
        if (!app.packageManager.canRequestPackageInstalls()) { Toast.makeText(c, R.string.at_permita, Toast.LENGTH_LONG).show(); Fundo.abre(c, listOf(Intent(Settings.ACTION_MANAGE_UNKNOWN_APP_SOURCES, Uri.parse("package:${app.packageName}")))); return }
        depois(); fase = Fase.INSTALANDO; erro = null; app.guardaRascunhos()
        app.escopo.launch { try { withContext(Dispatchers.IO) { entrega(f) } } catch (e: CancellationException) { throw e } catch (e: Exception) { erro = e; fase = Fase.PARADA } }
    }
    private fun entrega(f: File) {
        val quem = app.packageManager.packageInstaller
        val p = PackageInstaller.SessionParams(PackageInstaller.SessionParams.MODE_FULL_INSTALL).apply { setAppPackageName(app.packageName); setSize(f.length()); if (Build.VERSION.SDK_INT >= 31) setRequireUserAction(PackageInstaller.SessionParams.USER_ACTION_NOT_REQUIRED) }
        val id = quem.createSession(p)
        try { quem.openSession(id).use { s ->
            s.openWrite("newcodex.apk", 0, f.length()).use { x -> f.inputStream().use { it.copyTo(x) }; s.fsync(x) }
            // Mutável: é o sistema que escreve nele como terminou.
            s.commit(PendingIntent.getBroadcast(app, id, Intent(app, Chegada::class.java).setAction(Chegada.TERMINOU), PendingIntent.FLAG_UPDATE_CURRENT or if (Build.VERSION.SDK_INT >= 31) PendingIntent.FLAG_MUTABLE else 0).intentSender)
        } } catch (e: Exception) { runCatching { quem.abandonSession(id) }; throw e }
    }
    internal fun terminou(i: Intent) {
        fase = Fase.PARADA
        when (val s = i.getIntExtra(PackageInstaller.EXTRA_STATUS, PackageInstaller.STATUS_FAILURE)) {
            PackageInstaller.STATUS_PENDING_USER_ACTION -> IntentCompat.getParcelableExtra(i, Intent.EXTRA_INTENT, Intent::class.java)?.let { try { app.startActivity(it.addFlags(Intent.FLAG_ACTIVITY_NEW_TASK)) } catch (e: android.content.ActivityNotFoundException) { erro = e } }
            PackageInstaller.STATUS_SUCCESS, PackageInstaller.STATUS_FAILURE_ABORTED -> {} // abortado: a pessoa desistiu
            else -> { val m = i.getStringExtra(PackageInstaller.EXTRA_STATUS_MESSAGE).orEmpty(); erro = FalhaDita("install failed ($s): $m", if (s == PackageInstaller.STATUS_FAILURE_CONFLICT || s == PackageInstaller.STATUS_FAILURE_INCOMPATIBLE) "at_assinatura" else "at_falhou", m) }
        }
    }
}

/** O que o Android conta da instalação. Só o sistema fala com ele. */
class Chegada : BroadcastReceiver() {
    override fun onReceive(c: Context, i: Intent) { val app = c.app; when (i.action) {
        TERMINOU -> app.atualizacoes.terminou(i); AJUDANTE -> app.telefone.terminou(i)
        CODIGO -> { val t = androidx.core.app.RemoteInput.getResultsFromIntent(i)?.getCharSequence("codigo")?.toString().orEmpty(); val espera = goAsync(); app.telefone.fundo.pareia(t, null) { espera.finish() } }
        Intent.ACTION_MY_PACKAGE_REPLACED -> Trabalho.avisa(app, "NewCodex", app.getString(R.string.at_feita, app.atualizacoes.nome)) // instalar fecha o app, e ele não volta sozinho
    } }
    companion object { const val TERMINOU = "dev.newcodex.app.TERMINOU"; const val AJUDANTE = "dev.newcodex.app.AJUDANTE"; const val CODIGO = "dev.newcodex.app.CODIGO" }
}

/** O que muda da versão instalada até `v`, a mais nova primeiro. */
@Composable private fun OQueMudou(v: Versao, instalada: Int) { val idioma = Idioma.atual(LocalContext.current)
    Column(Modifier.fillMaxWidth(), Arrangement.spacedBy(16.dp)) { for (n in remember(v) { v.desde(instalada) }) Column(Modifier.fillMaxWidth(), Arrangement.spacedBy(6.dp)) {
        Text("${n.nome} (${n.codigo})  ·  ${n.data}", fontSize = 15.sp, fontWeight = FontWeight.SemiBold); Markdown(n.em(idioma)); Text(stringResource(if (n.porIa) R.string.at_ia else R.string.at_sem_ia), fontSize = 13.sp, lineHeight = 18.sp, color = cores.fraco)
    } }
}

/** O convite, quando a atualização já está baixada. Não aparece no meio de um trabalho. */
@Composable fun ConviteParaAtualizar() { val c = LocalContext.current; val a = c.app.atualizacoes; val v = a.nova
    if (!a.convida || v == null || a.arquivo == null || c.app.trabalhando.isNotEmpty()) return
    Caixinha({ a.depois() }, { TextButton({ a.instala(c) }) { Text(stringResource(R.string.at_instalar)) } }, dismissButton = { TextButton({ a.depois() }) { Text(stringResource(R.string.at_depois)) } },
        title = { Text(stringResource(R.string.at_nova, v.nome), fontSize = 20.sp) }, text = { Column(Modifier.verticalScroll(rememberScrollState()), Arrangement.spacedBy(12.dp)) { OQueMudou(v, a.codigo); if (c.app.temLigado) Text(stringResource(R.string.at_encerra), fontSize = 14.sp, lineHeight = 20.sp, color = cores.ruim) } })
}

@Composable fun TelaAtualiza(volta: () -> Unit) {
    val c = LocalContext.current; val app = c.app; val a = app.atualizacoes; val v = a.nova
    LaunchedEffect(a.arquivo) { if (a.arquivo != null) a.depois() } // já está vendo: o convite não repete
    val parada = a.fase == Atualizacoes.Fase.PARADA; val pronta = a.arquivo != null && v != null
    val dito = when (a.fase) { Atualizacoes.Fase.PROCURANDO -> stringResource(R.string.at_procurando); Atualizacoes.Fase.BAIXANDO -> stringResource(R.string.at_baixando, a.quanto); Atualizacoes.Fase.INSTALANDO -> stringResource(R.string.at_instalando); Atualizacoes.Fase.PARADA -> if (pronta) stringResource(R.string.at_nova, v!!.nome) else if (a.emDia) stringResource(R.string.at_em_dia) else null }
    Pagina(stringResource(R.string.at_titulo), volta, a.fase == Atualizacoes.Fase.PROCURANDO || a.fase == Atualizacoes.Fase.INSTALANDO, pe = {
        if (pronta) { if (app.trabalhando.isNotEmpty() || app.temLigado) Text(stringResource(R.string.at_encerra), Modifier.padding(horizontal = 4.dp), fontSize = 14.sp, lineHeight = 20.sp, color = cores.ruim); Cheio(stringResource(R.string.at_instalar), parada, Modifier.fillMaxWidth()) { a.instala(c) } }
        else Borda(stringResource(R.string.at_procurar), parada, Modifier.fillMaxWidth()) { a.procura() } }) {
        item { Resumo(if (pronta) Icones.desce else if (a.emDia) Icones.ok else Icones.recarrega, dito ?: "NewCodex ${a.nome}", stringResource(R.string.at_instalada, a.nome), if (a.emDia && !pronta) cores.bom else cores.azul, if (a.fase == Atualizacoes.Fase.BAIXANDO) a.quanto / 100f else null) }
        a.erro?.let { e -> item { Alerta(app.diz(e)) } }
        if (v != null) { item { Parte(stringResource(R.string.at_mudou)) }; item { Cartao { Column(Modifier.padding(16.dp)) { OQueMudou(v, a.codigo) } } } }
        item { Cartao { Chave(R.string.at_sozinha, R.string.at_sozinha_d, a.sozinha) { a.liga(it) } } }
    }
}
