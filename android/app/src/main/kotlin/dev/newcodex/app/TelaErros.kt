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

/** Os erros guardados para corrigir depois. Nada é enviado sozinho. `conversa`: volta para ela, com o relato no que está sendo escrito. */
@Composable fun TelaErros(conversa: () -> Unit, volta: () -> Unit) {
    val c = LocalContext.current; val app = c.app; val escopo = rememberCoroutineScope()
    val l by produceState<List<Falha>?>(null, app.errosVez) { value = withContext(Dispatchers.IO) { app.falhas.lista() } }
    var aberta by remember { mutableStateOf<String?>(null) }; var apagar by remember { mutableStateOf<List<String>?>(null) }
    val uma = l?.firstOrNull { it.id == aberta }
    BackHandler(uma != null) { aberta = null }
    fun manda(quais: List<Falha>) { escopo.launch { withContext(Dispatchers.IO) { val f = app.cacheDir.resolve("relatorio").apply { mkdirs() }.resolve("newcodex-android-errors.md"); f.writeText(Falhas.relatorio(quais, app.aparelho())); envia(app, listOf(f)) }?.let { c.startActivity(it) } } }
    fun copia(quais: List<Falha>) { c.getSystemService(ClipboardManager::class.java).setPrimaryClip(ClipData.newPlainText("", Falhas.relatorio(quais, app.aparelho()))); Toast.makeText(c, R.string.md_copiado, Toast.LENGTH_SHORT).show() }
    val pe: (@Composable ColumnScope.(List<Falha>) -> Unit) = { quais -> Row(Modifier.fillMaxWidth(), Arrangement.spacedBy(10.dp)) { Borda(stringResource(R.string.arq_copiar), true, Modifier.weight(1f)) { copia(quais) }; Cheio(stringResource(R.string.arq_compartilhar), true, Modifier.weight(1f)) { manda(quais) } } }
    Troca(uma, { if (it == null) 0 else 1 }) { f ->
        if (f != null) Pagina(stringResource(TITULOS.getValue(f.tipo)), { aberta = null }, acoes = { Cardapio(Icones.pontos, stringResource(R.string.arq_mais)) { some -> Item(R.string.d_na_conversa) { some(); Principal.rascunho = Falhas.relatorio(listOf(f), app.aparelho()); conversa() }; Item(R.string.er_resolvido) { some(); apagar = listOf(f.id) } } }, pe = { pe(listOf(f)) }) {
            item { Resumo(iconeDe(f.tipo), f.erro.substringAfterLast('.'), pluralStringResource(R.plurals.er_vezes, f.vezes, f.vezes) + "  ·  " + quandoVolta(c, f.ultima) + "  ·  " + f.versao, if (f.tipo == Falhas.Tipo.PREVISTO) cores.azul else cores.ruim) }
            item { SelectionContainer { Column(verticalArrangement = Arrangement.spacedBy(12.dp)) { if (f.mensagem.isNotEmpty()) Text(f.mensagem, Modifier.padding(horizontal = 4.dp), style = Corpo); Caixa(f.pilha.ifEmpty { f.erro }) } } }
        } else { val todos = l.orEmpty(); val graves = todos.count { it.tipo == Falhas.Tipo.FECHOU || it.tipo == Falhas.Tipo.TRAVOU }
            Pagina(stringResource(R.string.er_titulo), volta, acoes = { if (todos.isNotEmpty()) Cardapio(Icones.pontos, stringResource(R.string.arq_mais)) { some -> Item(R.string.er_apagar_todos, ruim = true) { some(); apagar = todos.map { it.id } } } }, pe = if (todos.isEmpty()) null else ({ pe(todos) })) {
                if (l?.isEmpty() == true) item { Resumo(Icones.ok, stringResource(R.string.er_nenhum), stringResource(R.string.er_privado), cores.bom) }
                else if (todos.isNotEmpty()) item { Resumo(Icones.erro, pluralStringResource(R.plurals.d_erros, todos.size, todos.size), stringResource(R.string.er_privado), if (graves > 0) cores.ruim else cores.azul) }
                for ((tipo, desse) in todos.groupBy { it.tipo }) { item(key = tipo.name) { Parte(stringResource(TITULOS.getValue(tipo))) }
                    item(key = "l${tipo.name}") { Cartao { desse.forEachIndexed { i, x -> if (i > 0) Risca(); Linha({ Placa(iconeDe(x.tipo), if (tipo == Falhas.Tipo.PREVISTO) cores.azul else cores.ruim) }, x.mensagem.ifEmpty { x.erro }.lineSequence().first(), x.erro.substringAfterLast('.') + "  ·  " + haQuanto(app, x.ultima), aoTocar = { aberta = x.id }) { if (x.vezes > 1) Selo("${x.vezes}×", cores.fraco); Icone(Icones.frente, cores.fraco, 18.dp) } } } } }
                item { Cartao { Chave(R.string.er_detectar, R.string.er_detectar_d, app.detecta) { app.detecta(it) } } }
            } }
    }
    apagar?.let { ids -> fun tira() { apagar = null; aberta = null; app.escopo.launch { withContext(Dispatchers.IO) { app.falhas.apaga(ids) }; app.errosVez++ } }
        if (uma != null) LaunchedEffect(ids) { tira() } else Certeza(stringResource(R.string.er_apagar_certeza), stringResource(R.string.apagar), { apagar = null }) { tira() } }
}
private fun iconeDe(t: Falhas.Tipo) = when (t) { Falhas.Tipo.PREVISTO -> Icones.balao; Falhas.Tipo.TRAVOU -> Icones.pausa; else -> Icones.erro }
