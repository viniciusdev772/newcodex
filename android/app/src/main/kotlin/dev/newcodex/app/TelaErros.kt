package dev.newcodex.app

import android.app.ActivityManager
import android.app.ApplicationExitInfo
import android.content.ClipData
import android.content.ClipboardManager
import android.content.Context
import android.os.Build
import android.widget.Toast
import androidx.activity.compose.BackHandler
import androidx.compose.foundation.layout.*
import androidx.compose.foundation.lazy.LazyColumn
import androidx.compose.foundation.lazy.items
import androidx.compose.foundation.rememberScrollState
import androidx.compose.foundation.text.selection.SelectionContainer
import androidx.compose.foundation.verticalScroll
import androidx.compose.material3.*
import androidx.compose.runtime.*
import androidx.compose.ui.Modifier
import androidx.compose.ui.platform.LocalContext
import androidx.compose.ui.res.pluralStringResource
import androidx.compose.ui.res.stringResource
import androidx.compose.ui.unit.dp
import androidx.compose.ui.unit.sp
import androidx.core.content.edit
import dev.newcodex.nucleo.Falhas
import dev.newcodex.nucleo.Falhas.Falha
import kotlinx.coroutines.Dispatchers
import kotlinx.coroutines.launch
import kotlinx.coroutines.withContext

/** Anota a exceção que vai derrubar o app antes de ele cair, e deixa o Android seguir como sempre. */
fun App.vigiaQuedas() {
    val antes = Thread.getDefaultUncaughtExceptionHandler()
    Thread.setDefaultUncaughtExceptionHandler { t, e -> runCatching { if (detecta) falhas.guarda(e, Falhas.Tipo.FECHOU, t.name) }; antes?.uncaughtException(t, e) }
}

/**
 * O que nenhum código do app consegue ver na hora: travar (ANR) e cair em código nativo. O Android conta na abertura seguinte. Usa o disco.
 * ponytail: se o app foi atualizado nesse meio tempo, o registro fica com a versão nova; o Android não diz a que caiu.
 */
fun App.anotaSaidas() {
    if (Build.VERSION.SDK_INT < 30) return
    val prefs = getSharedPreferences("ajustes", Context.MODE_PRIVATE); val vista = prefs.getLong("saidaVista", -1)
    val l = getSystemService(ActivityManager::class.java).getHistoricalProcessExitReasons(null, 0, 16)
    prefs.edit { putLong("saidaVista", l.maxOfOrNull { it.timestamp } ?: 0) }
    if (vista < 0 || !detecta) return // da primeira vez, o que há é de antes de existir este registro
    for (s in l.filter { it.timestamp > vista }.sortedBy { it.timestamp }) when (s.reason) {
        ApplicationExitInfo.REASON_ANR -> falhas.guarda(Falhas.Tipo.TRAVOU, "ANR", s.description.orEmpty(), runCatching { daPrincipal(s) }.getOrDefault(""), s.timestamp)
        ApplicationExitInfo.REASON_CRASH_NATIVE -> falhas.guarda(Falhas.Tipo.FECHOU, "Native crash", s.description.orEmpty(), "", s.timestamp) // o rastro dele é binário
    }
}
/** De um rastro com todas as threads, a principal: é ela que travou. */
@androidx.annotation.RequiresApi(30) private fun daPrincipal(s: ApplicationExitInfo): String {
    val t = s.traceInputStream?.bufferedReader()?.use { r -> val b = CharArray(400_000); var n = 0; while (n < b.size) { val k = r.read(b, n, b.size - n); if (k < 0) break; n += k }; String(b, 0, n) } ?: return ""
    val de = t.indexOf("\"main\""); return if (de < 0) t.take(12_000) else t.substring(de).substringBefore("\n\n")
}

private fun App.aparelho() = "${Build.MANUFACTURER} ${Build.MODEL}, Android ${Build.VERSION.RELEASE} (API ${Build.VERSION.SDK_INT}), ${Build.SUPPORTED_ABIS.firstOrNull()}, app ${atualizacoes.nome}"
private val TITULOS = mapOf(Falhas.Tipo.FECHOU to R.string.er_fechou, Falhas.Tipo.TRAVOU to R.string.er_travou, Falhas.Tipo.APARECEU to R.string.er_apareceu, Falhas.Tipo.PREVISTO to R.string.er_previsto)

/** Os erros guardados para corrigir depois. Nada é enviado sozinho. */
@Composable fun TelaErros(volta: () -> Unit) {
    val c = LocalContext.current; val app = c.app; val escopo = rememberCoroutineScope()
    val l by produceState<List<Falha>?>(null, app.errosVez) { value = withContext(Dispatchers.IO) { app.falhas.lista() } }
    var aberta by remember { mutableStateOf<String?>(null) }; var apagar by remember { mutableStateOf<List<String>?>(null) }
    val uma = l?.firstOrNull { it.id == aberta }
    BackHandler { if (uma != null) aberta = null else volta() }
    fun manda(quais: List<Falha>) { escopo.launch { withContext(Dispatchers.IO) { val f = app.cacheDir.resolve("relatorio").apply { mkdirs() }.resolve("newcodex-android-errors.md"); f.writeText(Falhas.relatorio(quais, app.aparelho())); envia(app, listOf(f)) }?.let { c.startActivity(it) } } }
    Column(Modifier.fillMaxSize().safeDrawingPadding()) {
        Cabeca(stringResource(if (uma == null) R.string.er_titulo else TITULOS.getValue(uma.tipo)), { if (uma != null) aberta = null else volta() }) {
            val quais = if (uma != null) listOf(uma) else l.orEmpty()
            if (quais.isNotEmpty()) Cardapio(Icones.pontos, stringResource(R.string.arq_mais)) { some ->
                if (uma != null) Item(R.string.er_copiar) { some(); c.getSystemService(ClipboardManager::class.java).setPrimaryClip(ClipData.newPlainText("", Falhas.relatorio(quais, app.aparelho()))); Toast.makeText(c, R.string.md_copiado, Toast.LENGTH_SHORT).show() }
                Item(if (uma == null) R.string.er_enviar_todos else R.string.arq_compartilhar) { some(); manda(quais) }
                Item(if (uma == null) R.string.er_apagar_todos else R.string.er_resolvido, ruim = uma == null) { some(); apagar = quais.map { it.id } }
            }
        }; HorizontalDivider()
        if (uma != null) Column(Modifier.verticalScroll(rememberScrollState()).padding(16.dp), Arrangement.spacedBy(12.dp)) {
            Text(pluralStringResource(R.plurals.er_vezes, uma.vezes, uma.vezes) + "  ·  " + quandoVolta(c, uma.ultima) + "  ·  " + uma.versao, fontSize = 14.sp, lineHeight = 20.sp, color = cores.fraco)
            SelectionContainer { Column(verticalArrangement = Arrangement.spacedBy(12.dp)) { if (uma.mensagem.isNotEmpty()) Text(uma.mensagem, style = Corpo); Caixa(uma.pilha.ifEmpty { uma.erro }) } }
        } else LazyColumn(contentPadding = PaddingValues(16.dp), verticalArrangement = Arrangement.spacedBy(8.dp)) {
            item { Cartao { Chave(R.string.er_detectar, R.string.er_detectar_d, app.detecta) { app.detecta(it) } } }
            item { Text(stringResource(R.string.er_privado), Modifier.padding(4.dp), fontSize = 14.sp, lineHeight = 20.sp, color = cores.fraco) }
            if (l?.isEmpty() == true) item { Text(stringResource(R.string.er_nenhum), Modifier.padding(4.dp, 12.dp), style = Corpo, color = cores.fraco) }
            for ((tipo, desse) in l.orEmpty().groupBy { it.tipo }) {
                item(key = tipo.name) { Secao(TITULOS.getValue(tipo)) }
                items(desse, key = { it.id }) { f -> Cartao { LinhaDoCartao(if (tipo == Falhas.Tipo.PREVISTO) Icones.balao else Icones.erro, f.mensagem.ifEmpty { f.erro }.lineSequence().first(), f.erro.substringAfterLast('.') + "  ·  " + haQuanto(app, f.ultima), if (f.vezes > 1) "${f.vezes}×" else "") { aberta = f.id } } }
            }
        }
    }
    apagar?.let { ids -> fun tira() { apagar = null; aberta = null; app.escopo.launch { withContext(Dispatchers.IO) { app.falhas.apaga(ids) }; app.errosVez++ } }
        if (uma != null) LaunchedEffect(ids) { tira() } else Certeza(stringResource(R.string.er_apagar_certeza), stringResource(R.string.apagar), { apagar = null }) { tira() } }
}
