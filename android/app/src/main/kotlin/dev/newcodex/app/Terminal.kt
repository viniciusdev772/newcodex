package dev.newcodex.app

import android.content.ClipData
import android.content.ClipboardManager
import android.content.Context
import android.net.Uri
import android.os.FileObserver
import android.provider.OpenableColumns
import android.system.Os
import android.system.OsConstants
import android.view.KeyEvent
import android.view.MotionEvent
import android.view.inputmethod.InputMethodManager
import androidx.activity.compose.BackHandler
import androidx.activity.compose.rememberLauncherForActivityResult
import androidx.activity.result.contract.ActivityResultContracts
import androidx.compose.foundation.background
import androidx.compose.foundation.gestures.detectTapGestures
import androidx.compose.foundation.horizontalScroll
import androidx.compose.foundation.layout.*
import androidx.compose.foundation.rememberScrollState
import androidx.compose.foundation.text.KeyboardOptions
import androidx.compose.material3.*
import androidx.compose.runtime.*
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.graphics.Color
import androidx.compose.ui.input.pointer.pointerInput
import androidx.compose.ui.platform.LocalContext
import androidx.compose.ui.res.stringResource
import androidx.compose.ui.semantics.Role
import androidx.compose.ui.semantics.contentDescription
import androidx.compose.ui.semantics.onClick
import androidx.compose.ui.semantics.role
import androidx.compose.ui.semantics.semantics
import androidx.compose.ui.text.input.KeyboardCapitalization
import androidx.compose.ui.unit.dp
import androidx.compose.ui.unit.sp
import androidx.compose.ui.viewinterop.AndroidView
import androidx.core.content.edit
import com.termux.terminal.KeyHandler
import com.termux.terminal.TerminalColors
import com.termux.terminal.TerminalSession
import com.termux.terminal.TerminalSessionClient
import com.termux.view.TerminalView
import com.termux.view.TerminalViewClient
import dev.newcodex.nucleo.*
import java.io.File
import java.util.Properties
import kotlinx.coroutines.Dispatchers
import kotlinx.coroutines.coroutineScope
import kotlinx.coroutines.delay
import kotlinx.coroutines.launch
import kotlinx.coroutines.withContext

/** O emulador do Termux pede estes avisos em todo lugar, e aqui não servem. */
open class SemDiario {
    fun logError(tag: String?, message: String?) {}
    fun logWarn(tag: String?, message: String?) {}
    fun logInfo(tag: String?, message: String?) {}
    fun logDebug(tag: String?, message: String?) {}
    fun logVerbose(tag: String?, message: String?) {}
    fun logStackTraceWithMessage(tag: String?, message: String?, e: Exception?) {}
    fun logStackTrace(tag: String?, e: Exception?) {}
}

/**
 * Os terminais da pessoa na pasta do projeto: um terminal de verdade em cada aba, com cores, mouse e programas de tela cheia, como os agentes.
 * Ficam no Lugar: sair da tela não perde nada nem para o que está rodando. Tudo aqui é da thread principal.
 */
class Terminal(private val app: App, private val raiz: File) {
    class Aba(val nome: String, val numero: Int) {
        lateinit var sessao: TerminalSession; internal set
        var titulo by mutableStateOf(""); internal set
        var viva by mutableStateOf(true); internal set
        internal val desde = System.currentTimeMillis()
    }
    private val prefs = app.getSharedPreferences("ajustes", Context.MODE_PRIVATE)
    private val ponto = app.resources.displayMetrics.density
    val abas = mutableStateListOf<Aba>()
    var atual by mutableStateOf<Aba?>(null)
    private var abrindo = 0; private var abertas = 0
    val vazio get() = abas.isEmpty() && abrindo == 0
    val rodando get() = abas.any { it.viva }
    internal var visao: TerminalView? = null
    /** Da barra de teclas: valem para a próxima tecla. */
    var ctrl by mutableStateOf(false); var alt by mutableStateOf(false)
    /** O campo de texto comum, com corretor, acentos e ditado, no lugar do teclado do terminal. */
    var escreve by mutableStateOf(false)
    var letra = prefs.getInt("letraDoTerminal", (12 * ponto).toInt()); private set

    fun nomeDe(a: Aba) = a.titulo.ifBlank { a.nome.ifEmpty { "${app.getString(R.string.terminal)} ${a.numero}" } }

    /** Numa aba nova. Quando o comando acaba, fica um shell no lugar dele. */
    fun abre(nome: String = "", comando: String? = null) {
        abrindo++
        app.escopo.launch {
            try {
                val onde = app.ambiente
                val (programa, ambiente) = withContext(Dispatchers.IO) { (onde as? Linux)?.preparaTerminal(); onde.noTerminal(comando, raiz) to (System.getenv() + onde.variaveis() + ("HOME" to raiz.path)).map { "${it.key}=${it.value}" } }
                val a = Aba(nome, ++abertas); a.sessao = TerminalSession(programa[0], raiz.path, programa.toTypedArray(), ambiente.toTypedArray(), 5000, DaSessao(a))
                abas += a; atual = a; Trabalho.liga(app)
            } finally { abrindo-- }
        }
    }
    fun fecha(a: Aba) {
        val s = a.sessao; val pid = s.pid
        val i = abas.indexOf(a); abas -= a; a.viva = false; if (atual === a) atual = abas.getOrNull(i) ?: abas.lastOrNull()
        // pid 0 é a aba que nunca apareceu: matar o 0 levaria o app junto. O proot só derruba os filhos com SIGQUIT; quem o ignora cai logo depois.
        if (pid > 0 && s.isRunning) { runCatching { Os.kill(pid, OsConstants.SIGQUIT) }; app.escopo.launch { delay(800); if (s.isRunning) { runCatching { Os.kill(-pid, OsConstants.SIGKILL) }; s.finishIfRunning() } } }
        Trabalho.confere()
    }
    fun fechaTudo() = abas.toList().forEach(::fecha)

    /** O fim do que está na tela e acima dela. */
    fun texto(linhas: Int = 200): String = abas.filter { it.viva }.joinToString("\n") { a -> a.sessao.emulator?.let { e -> e.screen.getSelectedText(0, -minOf(linhas, e.screen.activeTranscriptRows), e.mColumns, e.mRows) }.orEmpty() }
    fun copiaTudo() { atual?.sessao?.emulator?.let { copia(it.screen.transcriptText.trim().takeLast(200_000)) } } // mais que isso não cabe na área de transferência
    private fun copia(t: String) = app.getSystemService(ClipboardManager::class.java).setPrimaryClip(ClipData.newPlainText("", t))
    fun manda(t: String) { atual?.sessao?.write(t) }
    fun tecla(codigo: Int, mais: Int = 0) { val v = visao ?: return; if (v.mEmulator != null) v.handleKeyCode(codigo, mais or (if (usaCtrl()) KeyHandler.KEYMOD_CTRL else 0) or (if (usaAlt()) KeyHandler.KEYMOD_ALT else 0)) }
    internal fun usaCtrl() = ctrl.also { if (it) ctrl = false }
    internal fun usaAlt() = alt.also { if (it) alt = false }
    fun cola(t: String? = app.getSystemService(ClipboardManager::class.java).primaryClip?.takeIf { it.itemCount > 0 }?.getItemAt(0)?.coerceToText(app)?.toString()) { if (!t.isNullOrEmpty()) atual?.sessao?.emulator?.paste(t) }
    /** Colado e só depois o Enter: junto, os agentes tomam o Enter por uma linha nova do texto. */
    fun envia(t: String) { val s = atual?.sessao ?: return; if (t.isEmpty()) { s.write("\r"); return }; s.emulator?.paste(t); app.escopo.launch { delay(120); s.write("\r") } }
    fun aumenta(quanto: Int) { letra = (letra + quanto * maxOf(1, ponto.toInt())).coerceIn((6 * ponto).toInt(), (32 * ponto).toInt()); visao?.setTextSize(letra); prefs.edit { putInt("letraDoTerminal", letra) } }
    /** Copia para onde o programa enxerga e escreve o caminho: colado assim, um agente reconhece a imagem. */
    fun anexa(uri: Uri) { app.escopo.launch {
        val caminho = withContext(Dispatchers.IO) { runCatching {
            val dito = app.contentResolver.query(uri, arrayOf(OpenableColumns.DISPLAY_NAME), null, null, null)?.use { if (it.moveToFirst()) it.getString(0) else null } ?: "anexo"
            val nome = dito.map { if (it.isLetterOrDigit() || it in ".-_") it else '_' }.joinToString("").trimStart('.').takeLast(80).ifEmpty { "anexo" }
            val (pasta, dentro) = if (app.linux.instalado) app.linux.raiz.resolve("tmp/anexos") to "/tmp/anexos" else raiz to raiz.path
            pasta.mkdirs(); val f = generateSequence(0) { it + 1 }.map { if (it == 0) nome else "$it-$nome" }.first { !pasta.resolve(it).exists() }
            app.contentResolver.openInputStream(uri)!!.use { e -> pasta.resolve(f).outputStream().use { e.copyTo(it) } }; "$dentro/$f "
        } }
        caminho.onSuccess(::cola).onFailure { android.widget.Toast.makeText(app, app.diz(it), android.widget.Toast.LENGTH_LONG).show() }
    } }

    private inner class DaSessao(val a: Aba) : SemDiario(), TerminalSessionClient {
        override fun onTextChanged(s: TerminalSession) { visao?.let { if (it.currentSession === s) it.onScreenUpdated() }; Trabalho.segura(app) }
        override fun onTitleChanged(s: TerminalSession) { a.titulo = s.title.orEmpty().take(60) }
        // Quem saiu do shell quer fechar a aba. Se ele mal abriu, algo deu errado, e a mensagem fica.
        override fun onSessionFinished(s: TerminalSession) { a.viva = false; if (s.exitStatus == 0 || System.currentTimeMillis() - a.desde > 3000) fecha(a) else Trabalho.confere() }
        override fun onCopyTextToClipboard(s: TerminalSession, text: String?) { if (!text.isNullOrEmpty()) copia(text.takeLast(200_000)) }
        override fun onPasteTextFromClipboard(s: TerminalSession?) = cola()
        // É como um agente avisa que terminou ou que espera uma resposta.
        override fun onBell(s: TerminalSession) = Trabalho.avisa(app, nomeDe(a), app.getString(R.string.t_chamou))
        override fun onColorsChanged(s: TerminalSession) { visao?.invalidate() }
        override fun onTerminalCursorStateChange(state: Boolean) {}
        override fun setTerminalShellPid(s: TerminalSession, pid: Int) {}
        override fun getTerminalCursorStyle(): Int? = null
    }
    /** O que a visão pergunta ao app. */
    internal inner class DaVisao(private val c: Context) : SemDiario(), TerminalViewClient {
        override fun onScale(scale: Float): Float { if (scale in 0.9f..1.1f) return scale; aumenta(if (scale > 1f) 1 else -1); return 1f }
        override fun onSingleTapUp(e: MotionEvent) {
            val v = visao ?: return; val em = v.mEmulator ?: return
            val (coluna, linha) = v.getColumnAndRow(e, true); val de = maxOf(linha - 12, -em.screen.activeTranscriptRows); val ate = minOf(linha + 12, em.mRows - 1)
            val url = if (linha in de..ate) Locais.tocado((de..ate).map { em.screen.getSelectedText(0, it, em.mColumns, it) }, linha - de, coluna, em.mColumns) else null
            if (url != null) abreNoNavegador(c, url) else if (!escreve) c.getSystemService(InputMethodManager::class.java).showSoftInput(v, 0)
        }
        override fun shouldBackButtonBeMappedToEscape() = false
        override fun shouldEnforceCharBasedInput() = true // sem isto, alguns teclados (o da Samsung, por exemplo) só entregam a palavra inteira
        override fun shouldUseCtrlSpaceWorkaround() = false
        override fun isTerminalViewSelected() = true
        override fun copyModeChanged(copyMode: Boolean) {}
        override fun onKeyDown(keyCode: Int, e: KeyEvent?, session: TerminalSession?) = false
        override fun onKeyUp(keyCode: Int, e: KeyEvent?) = false
        override fun onLongPress(event: MotionEvent?) = false
        override fun readControlKey() = usaCtrl()
        override fun readAltKey() = usaAlt()
        override fun readShiftKey() = false
        override fun readFnKey() = false
        override fun onCodePoint(codePoint: Int, ctrlDown: Boolean, session: TerminalSession?) = false
        override fun onEmulatorSet() {}
    }
    companion object {
        /** Escuro sempre: é o que os agentes supõem. */
        internal val FUNDO = Color(0xFF111317)
        init { TerminalColors.COLOR_SCHEME.updateWith(Properties().apply { setProperty("background", "#111317"); setProperty("foreground", "#E8EAEF"); setProperty("cursor", "#8DB1FF") }) }
    }
}

/** O que um programa do Linux pede para abrir no navegador (o login de um agente), com o terminal na tela. */
@Composable private fun AbrePedidos(app: App, pronto: Boolean) { val c = LocalContext.current
    DisposableEffect(pronto) {
        val pasta = app.linux.pedidos
        @Suppress("DEPRECATION") val olho = if (!pronto || !pasta.isDirectory) null else object : FileObserver(pasta.path, CLOSE_WRITE) {
            override fun onEvent(event: Int, path: String?) {
                if (path != "abrir") return
                val url = runCatching { pasta.resolve(path).readText().trim() }.getOrDefault("")
                if (url.length < 8000 && (url.startsWith("https://") || url.startsWith("http://"))) app.naTela { if (app.aVista) abreNoNavegador(c, url) }
            }
        }
        olho?.startWatching(); onDispose { olho?.stopWatching() }
    }
}

@OptIn(ExperimentalLayoutApi::class)
@Composable fun TelaTerminal(m: Motor, linux: () -> Unit, agentes: () -> Unit, volta: () -> Unit) {
    val app = LocalContext.current.app; val t = m.terminal; val vez = app.linuxVez; val temLinux = remember(vez) { app.linux.instalado }
    val escolhe = rememberLauncherForActivityResult(ActivityResultContracts.OpenDocument()) { u -> if (u != null) t.anexa(u) }
    BackHandler { volta() }
    // A última aba fechada leva de volta; a primeira abre sozinha.
    var teve by remember(t) { mutableStateOf(false) }
    LaunchedEffect(t, t.abas.size) { if (t.abas.isNotEmpty()) teve = true else if (teve) volta() else if (t.vazio) t.abre() }
    AbrePedidos(app, temLinux && t.abas.isNotEmpty())
    // O tamanho final do teclado, e não o de cada quadro da animação: cada mudança faz o programa redesenhar a tela inteira.
    Column(Modifier.fillMaxSize().windowInsetsPadding(WindowInsets.systemBars.union(WindowInsets.displayCutout).union(WindowInsets.imeAnimationTarget))) {
        Row(Modifier.fillMaxWidth().height(60.dp).padding(horizontal = 4.dp), verticalAlignment = Alignment.CenterVertically) {
            IconButton(volta) { Icone(Icones.volta, dito = stringResource(R.string.voltar)) }
            Row(Modifier.weight(1f).horizontalScroll(rememberScrollState()), Arrangement.spacedBy(6.dp), Alignment.CenterVertically) {
                for (a in t.abas) { val esta = a === t.atual; Pastilha(Icones.terminal, t.nomeDe(a).let { if (it.length > 18) it.take(17) + "…" else it }, if (esta) cores.azul else cores.fraco, { t.atual = a }) {
                    if (esta) IconButton({ t.fecha(a) }, Modifier.size(32.dp)) { Icone(Icones.x, cores.fraco, 16.dp, stringResource(R.string.t_fechar)) } } }
            }
            Cardapio(Icones.mais, stringResource(R.string.t_nova)) { some ->
                Item(R.string.t_nova) { some(); t.abre() }
                for (a in app.agentes(vez)) DropdownMenuItem({ Column { Text(a.nome, fontSize = 16.sp); if (a.id == "codex") Text(stringResource(R.string.t_codex), fontSize = 13.sp, color = cores.fraco) } }, { some(); t.abre(a.nome, a.naTela) })
                if (temLinux) { DropdownMenuItem({ Text("NewCodex", fontSize = 16.sp) }, { some(); t.abre("NewCodex", Agente.NEWCODEX) }); Item(R.string.t_instalar) { some(); agentes() } } else Item(R.string.linux_ligar) { some(); linux() }
            }
            Cardapio(Icones.pontos, stringResource(R.string.arq_mais)) { some ->
                Item(R.string.t_escrever, t.escreve) { some(); t.escreve = !t.escreve }; Item(R.string.t_anexar) { some(); escolhe.launch(arrayOf("*/*")) }
                Item(R.string.t_colar) { some(); t.cola() }; Item(R.string.t_copiar) { some(); t.copiaTudo() }
                Item(R.string.t_maior) { t.aumenta(1) }; Item(R.string.t_menor) { t.aumenta(-1) }
            }
        }
        AndroidView({ c -> TerminalView(c, null).apply {
            isFocusable = true; isFocusableInTouchMode = true; setBackgroundColor(0xFF111317.toInt())
            setTerminalViewClient(t.DaVisao(c)); setTextSize(t.letra); t.visao = this
        } }, Modifier.weight(1f).fillMaxWidth().background(Terminal.FUNDO).padding(horizontal = 4.dp), onRelease = { if (t.visao === it) t.visao = null }) { v -> t.atual?.let { if (v.attachSession(it.sessao)) v.requestFocus() } }
        if (t.escreve) Escreve(t)
        Teclas(t)
    }
}

@Composable private fun Escreve(t: Terminal) { var texto by remember { mutableStateOf("") }
    Row(Modifier.fillMaxWidth().padding(8.dp, 6.dp, 4.dp, 6.dp), verticalAlignment = Alignment.Bottom) {
        OutlinedTextField(texto, { texto = it }, Modifier.weight(1f), maxLines = 6, placeholder = { Text(stringResource(R.string.t_mensagem)) }, keyboardOptions = KeyboardOptions(KeyboardCapitalization.Sentences))
        IconButton({ t.envia(texto); texto = "" }, Modifier.size(56.dp)) { Icone(Icones.sobe, cores.azul, dito = stringResource(R.string.enviar)) }
    }
}

/** O que o teclado do celular não tem. ⇧TAB troca o modo nos agentes. */
@Composable private fun Teclas(t: Terminal) = Column(Modifier.fillMaxWidth().background(cores.caixa)) {
    Row { Tecla("ESC") { t.manda("\u001b") }; Tecla("/") { t.manda("/") }; Tecla("^C") { t.manda("\u0003") }; Tecla("HOME") { t.tecla(KeyEvent.KEYCODE_MOVE_HOME) }; Tecla("↑", repete = true) { t.tecla(KeyEvent.KEYCODE_DPAD_UP) }; Tecla("END") { t.tecla(KeyEvent.KEYCODE_MOVE_END) }; Tecla("PGUP", repete = true) { t.tecla(KeyEvent.KEYCODE_PAGE_UP) } }
    Row { Tecla("TAB") { t.tecla(KeyEvent.KEYCODE_TAB) }; Tecla("⇧TAB", dito = "Shift Tab") { t.tecla(KeyEvent.KEYCODE_TAB, KeyHandler.KEYMOD_SHIFT) }; Tecla("CTRL", ligada = t.ctrl) { t.ctrl = !t.ctrl }; Tecla("←", repete = true) { t.tecla(KeyEvent.KEYCODE_DPAD_LEFT) }; Tecla("↓", repete = true) { t.tecla(KeyEvent.KEYCODE_DPAD_DOWN) }; Tecla("→", repete = true) { t.tecla(KeyEvent.KEYCODE_DPAD_RIGHT) }; Tecla("PGDN", repete = true) { t.tecla(KeyEvent.KEYCODE_PAGE_DOWN) } }
    Row { Tecla("ALT", ligada = t.alt) { t.alt = !t.alt }; for (x in listOf("|", "~", "-", "_", "*", "@")) Tecla(x) { t.manda(x) } }
}
@Composable private fun RowScope.Tecla(nome: String, dito: String = nome, ligada: Boolean = false, repete: Boolean = false, faz: () -> Unit) {
    val agora by rememberUpdatedState(faz)
    Box(Modifier.weight(1f).height(42.dp).background(if (ligada) cores.azul else Color.Transparent).semantics { contentDescription = dito; role = Role.Button; onClick { agora(); true } }
        .pointerInput(repete) { detectTapGestures(onPress = { agora(); if (repete) coroutineScope { val segue = launch { delay(400); while (true) { agora(); delay(60) } }; tryAwaitRelease(); segue.cancel() } }) }, Alignment.Center) {
        Text(nome, fontSize = 13.sp, maxLines = 1, color = if (ligada) cores.noAzul else cores.texto)
    }
}
