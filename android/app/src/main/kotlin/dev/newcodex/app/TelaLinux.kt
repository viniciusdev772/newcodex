package dev.newcodex.app

import android.content.Intent
import android.provider.Settings
import android.text.format.Formatter
import androidx.activity.compose.BackHandler
import androidx.compose.foundation.background
import androidx.compose.foundation.clickable
import androidx.compose.foundation.layout.*
import androidx.compose.foundation.lazy.LazyColumn
import androidx.compose.foundation.lazy.items
import androidx.compose.foundation.lazy.rememberLazyListState
import androidx.compose.foundation.shape.RoundedCornerShape
import androidx.compose.foundation.text.KeyboardActions
import androidx.compose.foundation.text.KeyboardOptions
import androidx.compose.foundation.text.selection.SelectionContainer
import androidx.compose.material3.*
import androidx.compose.runtime.*
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.platform.LocalContext
import androidx.compose.ui.res.stringResource
import androidx.compose.ui.text.font.FontWeight
import androidx.compose.ui.text.input.ImeAction
import androidx.compose.ui.text.input.KeyboardCapitalization
import androidx.compose.ui.text.input.KeyboardType
import androidx.compose.ui.unit.dp
import androidx.compose.ui.unit.sp
import dev.newcodex.nucleo.*
import java.io.File
import kotlinx.coroutines.Dispatchers
import kotlinx.coroutines.withContext

/** Ligar o Linux e instalar o que se usa nele. */
@Composable fun TelaLinux(terminal: () -> Unit, volta: () -> Unit) {
    val c = LocalContext.current; val app = c.app; val l = app.linux
    var certeza by remember { mutableStateOf(false) }
    val vez = app.linuxVez; val fazendo = app.linuxFazendo
    val pronto = remember(vez) { l.instalado }
    val tamanho by produceState(0L, vez, pronto) { if (pronto) value = withContext(Dispatchers.IO) { l.tamanho() } }
    BackHandler { volta() }
    Column(Modifier.fillMaxSize().safeDrawingPadding()) {
        Cabeca("Linux", volta) { if (pronto) TextButton(terminal) { Text(stringResource(R.string.terminal), fontSize = 15.sp) } }
        if (fazendo.isNotEmpty()) { if (app.linuxQuanto in 1..99) LinearProgressIndicator({ app.linuxQuanto / 100f }, Modifier.fillMaxWidth()) else LinearProgressIndicator(Modifier.fillMaxWidth()) }
        LazyColumn(contentPadding = PaddingValues(vertical = 12.dp)) {
            item { Text(if (!l.servePara) stringResource(R.string.linux_nao) else if (pronto) stringResource(R.string.linux_ligado, Linux.VERSAO, Formatter.formatShortFileSize(c, tamanho)) else stringResource(R.string.linux_dica), Modifier.padding(20.dp, 4.dp), style = Corpo, color = cores.fraco) }
            if (!pronto && l.servePara) item { Cheio(stringResource(if (fazendo.isEmpty()) R.string.linux_ligar else R.string.carregando), fazendo.isEmpty(), Modifier.fillMaxWidth().padding(20.dp, 16.dp)) { app.ligaLinux() } }
            if (app.linuxErro.isNotEmpty()) item { SelectionContainer { Text(app.linuxErro, Modifier.padding(20.dp, 8.dp), style = Mono, color = cores.ruim) } }
            if (pronto) {
                item { Text(stringResource(R.string.linux_instalar), Modifier.padding(20.dp, 20.dp, 20.dp, 4.dp), fontSize = 17.sp, fontWeight = FontWeight.SemiBold) }
                items(Linux.PACOTES, key = { it.id }) { p -> val tem = remember(vez) { l.tem(p) }
                    Row(Modifier.fillMaxWidth().heightIn(min = 52.dp).padding(start = 20.dp, end = 12.dp), verticalAlignment = Alignment.CenterVertically) {
                        Text(p.nome, Modifier.weight(1f), fontSize = 16.sp)
                        if (fazendo == p.id) CircularProgressIndicator(Modifier.padding(end = 12.dp).size(20.dp), strokeWidth = 2.dp) else if (tem) Icone(Icones.ok, cores.bom, 20.dp).also { Spacer(Modifier.width(12.dp)) } else TextButton({ app.instalaNoLinux(p) }, enabled = fazendo.isEmpty()) { Text(stringResource(R.string.instalar), fontSize = 15.sp) }
                    } }
                item { Text(stringResource(R.string.linux_mais), Modifier.padding(20.dp, 12.dp), fontSize = 14.sp, lineHeight = 20.sp, color = cores.fraco) }
                // Acima de 32 processos o Android 12 em diante mata os comandos do app.
                if (android.os.Build.VERSION.SDK_INT >= 34) item { Text(stringResource(R.string.linux_32), Modifier.padding(20.dp, 12.dp), fontSize = 14.sp, lineHeight = 20.sp, color = cores.fraco); Box(Modifier.padding(horizontal = 8.dp)) { Leve(stringResource(R.string.abrir_dev)) { runCatching { c.startActivity(Intent(Settings.ACTION_APPLICATION_DEVELOPMENT_SETTINGS)) } } } }
                item { Box(Modifier.padding(horizontal = 8.dp)) { TextButton({ certeza = true }, Modifier.heightIn(min = 48.dp), enabled = fazendo.isEmpty()) { Text(stringResource(R.string.linux_apagar), fontSize = 15.sp, color = cores.ruim) } } }
            }
        }
    }
    if (certeza) Certeza(stringResource(R.string.linux_certeza), stringResource(R.string.apagar), { certeza = false }) { certeza = false; app.apagaLinux() }
}

/** O terminal da pessoa, na pasta do projeto. Fica no Motor: sair da tela não perde nada nem para o que está rodando. */
class Terminal(private val app: App, private val raiz: File) {
    class Linha(val comando: String) { var saida by mutableStateOf(""); var fim by mutableStateOf<String?>(null) }
    val linhas = mutableStateListOf<Linha>()
    var onde by mutableStateOf(raiz.path); private set
    private var atual: Comando? = null
    val rodando get() = linhas.lastOrNull()?.let { it.fim == null } == true

    fun manda(t: String) {
        val c = atual
        if (rodando && c != null) { linhas.last().saida += t + "\n"; c.escreve(t + "\n"); return } // responde ao programa aberto
        if (t.isBlank()) return
        if (t.trim() == "clear") { linhas.clear(); return }
        val l = Linha(t); linhas += l
        val marca = "\u0001${System.nanoTime()}"
        // Cada comando é um processo novo: a pasta em que ele terminou vai para o próximo.
        val dentro = "cd '${onde.replace("'", "'\\''")}' 2>/dev/null; $t\n__c=$?; printf '\\n%s%s' '$marca' \"$(pwd)\"; exit \$__c"
        val inicio = StringBuilder()
        try {
            val novo = Comando(app.ambiente, dentro, raiz, entrada = true) { pedaco -> synchronized(inicio) { inicio.append(pedaco); if (inicio.length > 100_000) inicio.delete(0, 50_000) } }
            atual = novo
            Trabalho.liga(app)
            Thread {
                while (true) { val acabou = novo.espera(120); val tudo = limpa(synchronized(inicio) { inicio.toString() }.substringBefore("\n$marca")).takeLast(30_000); app.naTela { l.saida = tudo }; if (acabou) break }
                val pasta = synchronized(inicio) { inicio.toString() }.substringAfter(marca, "")
                app.naTela { if (pasta.startsWith("/")) onde = pasta; l.fim = novo.fim; Trabalho.confere() }
            }.apply { isDaemon = true }.start()
        } catch (e: java.io.IOException) { l.fim = e.message ?: e.toString() }
    }
    fun para() { atual?.let { Thread { it.para("^C") }.start() } }
}

@Composable fun TelaTerminal(m: Motor, linux: () -> Unit, volta: () -> Unit) {
    val app = LocalContext.current.app; val t = m.terminal
    var texto by remember { mutableStateOf("") }; val lista = rememberLazyListState()
    BackHandler { volta() }
    LaunchedEffect(t.linhas.size, t.linhas.lastOrNull()?.saida?.length) { if (t.linhas.isNotEmpty()) lista.scrollToItem(t.linhas.size, 100_000) }
    Column(Modifier.fillMaxSize().safeDrawingPadding()) {
        Cabeca(stringResource(R.string.terminal), volta) { if (t.rodando) TextButton({ t.para() }) { Text(stringResource(R.string.parar), fontSize = 15.sp, color = cores.ruim) } else if (!app.linux.instalado) TextButton(linux) { Text(stringResource(R.string.linux_ligar), fontSize = 15.sp) } }
        HorizontalDivider()
        LazyColumn(Modifier.weight(1f).fillMaxWidth(), lista, contentPadding = PaddingValues(16.dp, 8.dp)) {
            items(t.linhas) { l -> SelectionContainer { Column(Modifier.padding(vertical = 6.dp)) {
                Text("$ ${l.comando}", style = Mono.copy(fontWeight = FontWeight.Medium), color = cores.azul)
                if (l.saida.isNotBlank()) Text(l.saida.trimEnd(), style = Mono.copy(fontSize = 13.sp, lineHeight = 19.sp))
                l.fim?.takeIf { it != "exit code 0" }?.let { Text(it, style = Mono.copy(fontSize = 13.sp), color = cores.ruim) }
            } } }
            item { m.ligados().forEach { p -> Row(Modifier.fillMaxWidth().padding(top = 8.dp), verticalAlignment = Alignment.CenterVertically) { CircularProgressIndicator(Modifier.size(14.dp), strokeWidth = 2.dp); Text(p.c.texto, Modifier.weight(1f).padding(start = 10.dp), style = Mono.copy(fontSize = 13.sp), maxLines = 2); Leve(stringResource(R.string.parar)) { m.paraLigado(p) } } } }
        }
        Text(t.onde.removePrefix(app.pastaDe(m.projeto).canonicalPath).ifEmpty { m.projeto }.trimStart('/'), Modifier.padding(16.dp, 4.dp), fontSize = 13.sp, color = cores.fraco, maxLines = 1)
        // Sem corretor nem maiúscula: é comando.
        OutlinedTextField(texto, { texto = it }, Modifier.fillMaxWidth().padding(12.dp, 0.dp, 12.dp, 8.dp), textStyle = Mono, singleLine = true, placeholder = { Text(stringResource(if (t.rodando) R.string.responder_programa else R.string.comando), style = Mono) },
            keyboardOptions = KeyboardOptions(KeyboardCapitalization.None, false, KeyboardType.Ascii, ImeAction.Send), keyboardActions = KeyboardActions(onSend = { t.manda(texto); texto = "" }))
    }
}
