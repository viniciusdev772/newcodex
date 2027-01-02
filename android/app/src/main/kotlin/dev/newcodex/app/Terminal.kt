package dev.newcodex.app

import android.content.ClipData
import android.content.ClipboardManager
import android.content.Context
import android.content.res.Configuration
import android.net.Uri
import android.os.FileObserver
import android.provider.OpenableColumns
import android.system.Os
import android.system.OsConstants
import android.view.HapticFeedbackConstants
import android.view.KeyEvent
import android.view.MotionEvent
import android.view.View
import android.view.ViewTreeObserver
import android.view.inputmethod.InputMethodManager
import androidx.activity.compose.BackHandler
import androidx.activity.compose.rememberLauncherForActivityResult
import androidx.activity.result.contract.ActivityResultContracts
import androidx.compose.foundation.ExperimentalFoundationApi
import androidx.compose.foundation.background
import androidx.compose.foundation.gestures.detectTapGestures
import androidx.compose.foundation.horizontalScroll
import androidx.compose.foundation.isSystemInDarkTheme
import androidx.compose.foundation.layout.*
import androidx.compose.foundation.relocation.BringIntoViewRequester
import androidx.compose.foundation.relocation.bringIntoViewRequester
import androidx.compose.foundation.rememberScrollState
import androidx.compose.foundation.shape.CircleShape
import androidx.compose.foundation.shape.RoundedCornerShape
import androidx.compose.foundation.text.KeyboardOptions
import androidx.compose.foundation.verticalScroll
import androidx.compose.material3.*
import androidx.compose.runtime.*
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.draw.clip
import androidx.compose.ui.focus.FocusRequester
import androidx.compose.ui.focus.focusRequester
import androidx.compose.ui.graphics.toArgb
import androidx.compose.ui.graphics.vector.ImageVector
import androidx.compose.ui.input.pointer.pointerInput
import androidx.compose.ui.platform.LocalConfiguration
import androidx.compose.ui.platform.LocalContext
import androidx.compose.ui.platform.LocalView
import androidx.compose.ui.res.stringResource
import androidx.compose.ui.semantics.Role
import androidx.compose.ui.semantics.contentDescription
import androidx.compose.ui.semantics.onClick
import androidx.compose.ui.semantics.role
import androidx.compose.ui.semantics.semantics
import androidx.compose.ui.text.font.Font
import androidx.compose.ui.text.font.FontFamily
import androidx.compose.ui.text.font.FontWeight
import androidx.compose.ui.text.input.KeyboardCapitalization
import androidx.compose.ui.unit.dp
import androidx.compose.ui.unit.sp
import androidx.compose.ui.viewinterop.AndroidView
import androidx.core.content.edit
import androidx.lifecycle.Lifecycle
import androidx.lifecycle.compose.LocalLifecycleOwner
import androidx.lifecycle.repeatOnLifecycle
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
        /** Os agentes giram uns pontos em braille no título enquanto trabalham. */
        var ocupada by mutableStateOf(false); internal set
        /** Terminou, ou espera a pessoa, e ela ainda não olhou. */
        var chamou by mutableStateOf(false); internal set
        internal val desde = System.currentTimeMillis()
    }
    private val prefs = app.getSharedPreferences("ajustes", Context.MODE_PRIVATE)
    private val ponto = app.resources.displayMetrics.density
    val abas = mutableStateListOf<Aba>()
    var atual by mutableStateOf<Aba?>(null); private set
    fun mostra(a: Aba) { atual = a; a.chamou = false }
    /** A pessoa subiu para ler o que passou: o que sai agora não a leva de volta ao fim. */
    var acima by mutableStateOf(false); internal set
    var rascunho by mutableStateOf("")
    private var abertas = 0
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
        app.escopo.launch {
            try {
                val onde = app.ambiente; val claro = app.resources.configuration.uiMode and Configuration.UI_MODE_NIGHT_MASK != Configuration.UI_MODE_NIGHT_YES
                val (programa, ambiente) = withContext(Dispatchers.IO) { (onde as? Linux)?.preparaTerminal(); onde.noTerminal(comando, raiz, claro) to (System.getenv() + onde.variaveis() + ("HOME" to raiz.path)).map { "${it.key}=${it.value}" } }
                val a = Aba(nome, ++abertas); a.sessao = TerminalSession(programa[0], raiz.path, programa.toTypedArray(), ambiente.toTypedArray(), 5000, DaSessao(a))
                abas += a; mostra(a); Trabalho.liga(app)
            } catch (e: java.io.IOException) { android.widget.Toast.makeText(app, app.diz(e), android.widget.Toast.LENGTH_LONG).show() }
        }
    }
    fun fecha(a: Aba) {
        val s = a.sessao; val pid = s.pid
        val i = abas.indexOf(a); abas -= a; a.viva = false; if (atual === a) { atual = null; (abas.getOrNull(i) ?: abas.lastOrNull())?.let(::mostra) }
        // pid 0 é a aba que nunca apareceu: matar o 0 levaria o app junto. O proot só derruba os filhos com SIGQUIT; quem o ignora cai logo depois.
        if (pid > 0 && s.isRunning) { runCatching { Os.kill(pid, OsConstants.SIGQUIT) }; app.escopo.launch { delay(800); if (s.isRunning) { runCatching { Os.kill(-pid, OsConstants.SIGKILL) }; s.finishIfRunning() } } }
        Trabalho.confere()
    }
    val temNewCodex get() = app.linux.raiz.resolve("usr/local/bin/newcodex").let { it.exists() || java.nio.file.Files.isSymbolicLink(it.toPath()) }
    /** As cores acompanham o tema do celular, também nas abas já abertas. Um programa que escolhe cores próprias só muda se perguntar de novo. */
    fun pinta(escuro: Boolean) {
        if (pintado == escuro) return
        pintado = escuro; TerminalColors.COLOR_SCHEME.updateWith(Properties().apply { putAll(if (escuro) ESCURAS else CLARAS) }); abas.forEach { it.sessao.emulator?.mColors?.reset() }; visao?.invalidate()
    }
    private var pintado: Boolean? = null
    fun fechaTudo() = abas.toList().forEach(::fecha)

    /** O fim do que está na tela e acima dela. */
    fun texto(linhas: Int = 200): String = abas.filter { it.viva }.joinToString("\n") { a -> a.sessao.emulator?.let { e -> e.screen.getSelectedText(0, -minOf(linhas, e.screen.activeTranscriptRows), e.mColumns, e.mRows) }.orEmpty() }
    fun copiaTudo() { atual?.sessao?.emulator?.let { copia(it.screen.transcriptText.trim().takeLast(200_000)) } } // mais que isso não cabe na área de transferência
    private fun copia(t: String) = app.getSystemService(ClipboardManager::class.java).setPrimaryClip(ClipData.newPlainText("", t))
    /** De volta ao fim: é lá que se digita. */
    fun desce() { val v = visao ?: return; val em = v.mEmulator ?: return; if (em.isAutoScrollDisabled) em.toggleAutoScrollDisabled(); if (v.topRow != 0) { v.topRow = 0; v.invalidate() } }
    fun manda(t: String) { desce(); atual?.sessao?.write(t) }
    fun tecla(codigo: Int, mais: Int = 0) { val v = visao ?: return; if (v.mEmulator == null) return; if (codigo != KeyEvent.KEYCODE_PAGE_UP && codigo != KeyEvent.KEYCODE_PAGE_DOWN) desce(); v.handleKeyCode(codigo, mais or (if (usaCtrl()) KeyHandler.KEYMOD_CTRL else 0) or (if (usaAlt()) KeyHandler.KEYMOD_ALT else 0)) }
    internal fun usaCtrl() = ctrl.also { if (it) ctrl = false }
    internal fun usaAlt() = alt.also { if (it) alt = false }
    // Um programa que redesenha a tela manda isso em vários pedaços. Desenhar só quando eles param de chegar mostra a tela inteira de uma vez e gasta menos.
    private var desdeQuando = 0L
    private val desenha = Runnable { desdeQuando = 0; val v = visao; val em = v?.mEmulator; if (em != null) { if (em.isAutoScrollDisabled != (v.topRow != 0)) em.toggleAutoScrollDisabled(); v.onScreenUpdated() } }
    private fun mudou(v: TerminalView) { val agora = android.os.SystemClock.uptimeMillis(); if (desdeQuando == 0L) desdeQuando = agora; v.removeCallbacks(desenha); if (agora - desdeQuando >= 24) desenha.run() else v.postDelayed(desenha, 6) }
    private fun chama(a: Aba) { if (!app.aVista || visao == null || atual !== a) a.chamou = true; Trabalho.chamaDoTerminal(app, raiz.name, nomeDe(a), app.getString(R.string.t_chamou)) }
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
        override fun onTextChanged(s: TerminalSession) { visao?.let { if (it.currentSession === s) mudou(it) }; Trabalho.segura(app) }
        override fun onTitleChanged(s: TerminalSession) { val t = s.title.orEmpty(); val gira = t.firstOrNull()?.let { it in '\u2800'..'\u28FF' } == true; if (a.ocupada && !gira) chama(a); a.ocupada = gira; a.titulo = t.dropWhile { !it.isLetterOrDigit() && it !in "~/." }.take(60) }
        // Quem saiu do shell quer fechar a aba. Se ele mal abriu, algo deu errado, e a mensagem fica.
        override fun onSessionFinished(s: TerminalSession) { a.viva = false; if (s.exitStatus == 0 || System.currentTimeMillis() - a.desde > 3000) fecha(a) else Trabalho.confere() }
        override fun onCopyTextToClipboard(s: TerminalSession, text: String?) { if (!text.isNullOrEmpty()) copia(text.takeLast(200_000)) }
        override fun onPasteTextFromClipboard(s: TerminalSession?) = cola()
        // É como um agente avisa que terminou ou que espera uma resposta.
        override fun onBell(s: TerminalSession) = chama(a)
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
        override fun onKeyDown(keyCode: Int, e: KeyEvent?, session: TerminalSession?): Boolean { if (keyCode == KeyEvent.KEYCODE_ENTER) desce(); return false }
        override fun onKeyUp(keyCode: Int, e: KeyEvent?) = false
        override fun onLongPress(event: MotionEvent?) = false
        override fun readControlKey() = usaCtrl()
        override fun readAltKey() = usaAlt()
        override fun readShiftKey() = false
        override fun readFnKey() = false
        override fun onCodePoint(codePoint: Int, ctrlDown: Boolean, session: TerminalSession?): Boolean { desce(); return false }
        override fun onEmulatorSet() {}
    }
    companion object {
        private val ESCURAS = mapOf("background" to "#111317", "foreground" to "#E8EAEF", "cursor" to "#8DB1FF")
        /** No claro, as 16 cores de sempre somem no branco: estas têm contraste para ler. */
        private val CLARAS = mapOf("background" to "#FFFFFF", "foreground" to "#15181E", "cursor" to "#1F56D8") + listOf("#15181E", "#B3261E", "#19703F", "#8A5A00", "#1F56D8", "#8A3FC4", "#0B6B78", "#5B6270", "#6B7280", "#C5362C", "#1B7A43", "#8F6000", "#2F62DB", "#9440D6", "#0C7482", "#6E7781").mapIndexed { i, c -> "color$i" to c }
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
    val escuro = isSystemInDarkTheme(); val fundo = cores.fundo.toArgb()
    val app = LocalContext.current.app; val t = m.terminal; val vez = app.linuxVez; val temLinux = remember(vez) { app.linux.instalado }; val instalados = remember(vez) { app.agentes(vez) }
    val escolhe = rememberLauncherForActivityResult(ActivityResultContracts.OpenDocument()) { u -> if (u != null) t.anexa(u) }
    val anexa = { escolhe.launch(arrayOf("*/*")) }
    AbrePedidos(app, temLinux && t.abas.isNotEmpty())
    val dono = LocalLifecycleOwner.current; LaunchedEffect(t, dono) { dono.repeatOnLifecycle(Lifecycle.State.STARTED) { Trabalho.tira(app, Trabalho.TERMINAL + m.projeto); t.atual?.chamou = false } }
    // O tamanho final do teclado, e não o de cada quadro da animação: cada mudança faz o programa redesenhar a tela inteira.
    Column(Modifier.fillMaxSize().windowInsetsPadding(WindowInsets.systemBars.union(WindowInsets.displayCutout).union(WindowInsets.imeAnimationTarget))) {
        Row(Modifier.fillMaxWidth().height(56.dp).padding(horizontal = 4.dp), verticalAlignment = Alignment.CenterVertically) {
            IconButton(volta) { Icone(Icones.volta, dito = stringResource(R.string.voltar)) }
            if (t.abas.isEmpty()) Text(stringResource(R.string.terminal), Modifier.weight(1f).padding(start = 4.dp), fontSize = 17.sp, fontWeight = FontWeight.SemiBold)
            else Row(Modifier.weight(1f).horizontalScroll(rememberScrollState()), Arrangement.spacedBy(6.dp), Alignment.CenterVertically) { for (a in t.abas) key(a) { NaFila(t, a) } }
            if (t.abas.isNotEmpty()) {
                Cardapio(Icones.mais, stringResource(R.string.t_nova)) { some ->
                    Item(R.string.t_shell) { some(); t.abre() }
                    for (a in instalados) DropdownMenuItem({ Column { Text(a.nome, fontSize = 16.sp); if (a.id == "codex") Text(stringResource(R.string.t_codex), fontSize = 13.sp, color = cores.fraco) } }, { some(); t.abre(a.nome, a.naTela) })
                    if (temLinux) { DropdownMenuItem({ Text("NewCodex", fontSize = 16.sp) }, { some(); t.abre("NewCodex", Agente.NEWCODEX) }); Item(R.string.t_instalar) { some(); agentes() } } else Item(R.string.linux_ligar) { some(); linux() }
                }
                Cardapio(Icones.pontos, stringResource(R.string.arq_mais)) { some ->
                    Item(R.string.t_colar) { some(); t.cola() }; Item(R.string.t_copiar) { some(); t.copiaTudo() }; Item(R.string.t_anexar) { some(); anexa() }
                    Item(R.string.t_maior) { t.aumenta(1) }; Item(R.string.t_menor) { t.aumenta(-1) }
                    t.atual?.let { a -> Item(R.string.t_fechar, ruim = true) { some(); t.fecha(a) } }
                }
            }
        }
        if (t.abas.isEmpty()) { Comeco(t, instalados, temLinux, linux, agentes); return@Column }
        Box(Modifier.weight(1f).fillMaxWidth()) {
            AndroidView({ c -> TerminalView(c, null).apply {
                isFocusable = true; isFocusableInTouchMode = true
                setTerminalViewClient(t.DaVisao(c)); setTextSize(t.letra); setTypeface(app.letraDoTerminal); t.visao = this
                // Só aqui dá para saber que a pessoa rolou a tela: a visão não avisa.
                val olha = ViewTreeObserver.OnPreDrawListener { if (t.visao === this) t.acima = topRow != 0; true }
                addOnAttachStateChangeListener(object : View.OnAttachStateChangeListener { override fun onViewAttachedToWindow(v: View) { v.viewTreeObserver.addOnPreDrawListener(olha) }; override fun onViewDetachedFromWindow(v: View) { v.viewTreeObserver.removeOnPreDrawListener(olha) } })
            } }, Modifier.fillMaxSize().padding(horizontal = 4.dp), onRelease = { if (t.visao === it) { t.visao = null; t.acima = false } }) { v -> t.pinta(escuro); v.setBackgroundColor(fundo); t.atual?.let { if (v.attachSession(it.sessao)) v.requestFocus() } }
            if (t.acima) FilledIconButton({ t.desce() }, Modifier.align(Alignment.BottomEnd).padding(14.dp), colors = IconButtonDefaults.filledIconButtonColors(cores.caixa, cores.azul)) { Icone(Icones.desce, dito = stringResource(R.string.t_fim)) }
        }
        if (t.escreve) Escreve(t, anexa)
        // Com um teclado de verdade ligado, as teclas já estão nele.
        if (LocalConfiguration.current.let { it.keyboard == Configuration.KEYBOARD_NOKEYS || it.hardKeyboardHidden == Configuration.HARDKEYBOARDHIDDEN_YES }) Teclas(t)
    }
}

/** Uma aba. Separada para que o título que muda a toda hora redesenhe só ela. */
@OptIn(ExperimentalFoundationApi::class)
@Composable private fun NaFila(t: Terminal, a: Terminal.Aba) { val esta = a === t.atual; val traz = remember { BringIntoViewRequester() }
    LaunchedEffect(esta) { if (esta) traz.bringIntoView() }
    Box(Modifier.bringIntoViewRequester(traz)) {
        Pastilha(if (a.ocupada) Icones.play else Icones.terminal, t.nomeDe(a).let { if (it.length > 16) it.take(15) + "…" else it }, if (esta) cores.azul else if (a.chamou) cores.texto else cores.fraco, { t.mostra(a) }) {
            if (esta) IconButton({ t.fecha(a) }, Modifier.size(32.dp)) { Icone(Icones.x, cores.fraco, 16.dp, stringResource(R.string.t_fechar)) }
            else if (a.chamou) { val dito = stringResource(R.string.t_chamou); Box(Modifier.size(8.dp).clip(CircleShape).background(cores.azul).semantics { contentDescription = dito }) }
        }
    }
}

/** Sem nenhuma aba: o que dá para abrir, e de onde continuar. */
@Composable private fun ColumnScope.Comeco(t: Terminal, instalados: List<Agente>, temLinux: Boolean, linux: () -> Unit, agentes: () -> Unit) = Column(Modifier.weight(1f).verticalScroll(rememberScrollState()).padding(16.dp, 8.dp, 16.dp, 24.dp), Arrangement.spacedBy(10.dp)) {
    Cartao { Linha({ Placa(Icones.terminal, cores.azul) }, stringResource(R.string.t_abrir_shell), stringResource(if (temLinux) R.string.d_shell_linux else R.string.d_shell_android), aoTocar = { t.abre() }) { Icone(Icones.frente, cores.fraco, 18.dp) } }
    if (!temLinux) { Cartao { Linha({ Placa(Icones.terminal, cores.numero) }, stringResource(R.string.linux_ligar), stringResource(R.string.t_precisa), aoTocar = linux) { Icone(Icones.frente, cores.fraco, 18.dp) } }; return@Column }
    Parte(stringResource(R.string.agentes)) { TextButton(agentes) { Text(stringResource(R.string.t_instalar), fontSize = 14.sp) } }
    for (a in instalados) Abridor(a.nome, if (a.id == "codex") stringResource(R.string.t_codex) else "", { t.abre(a.nome, a.retoma) }) { t.abre(a.nome, a.naTela) }
    val tem = remember { t.temNewCodex }; Abridor("NewCodex", if (tem) "" else stringResource(R.string.t_newcodex), if (tem) ({ t.abre("NewCodex", Agente.RETOMA_NEWCODEX) }) else null) { t.abre("NewCodex", Agente.NEWCODEX) }
}
@Composable private fun Abridor(nome: String, dito: String, retoma: (() -> Unit)?, abre: () -> Unit) = Cartao { Linha({ Placa(nome) }, nome, dito, linhas = 3, aoTocar = abre) { if (retoma != null) Leve(stringResource(R.string.t_continuar), retoma) else Icone(Icones.frente, cores.fraco, 18.dp) } }

/** O campo de texto comum: corretor, acentos, ditado e várias linhas. O que ficou escrito espera a pessoa voltar. */
@Composable private fun Escreve(t: Terminal, anexa: () -> Unit) { val foco = remember { FocusRequester() }
    LaunchedEffect(Unit) { foco.requestFocus() }
    Row(Modifier.fillMaxWidth().padding(4.dp, 6.dp), verticalAlignment = Alignment.Bottom) {
        IconButton(anexa, Modifier.size(48.dp, 56.dp)) { Icone(Icones.clipe, cores.fraco, dito = stringResource(R.string.t_anexar)) }
        OutlinedTextField(t.rascunho, { t.rascunho = it }, Modifier.weight(1f).focusRequester(foco), maxLines = 6, shape = RoundedCornerShape(18.dp), placeholder = { Text(stringResource(R.string.t_mensagem), maxLines = 1) }, keyboardOptions = KeyboardOptions(KeyboardCapitalization.Sentences))
        IconButton({ t.envia(t.rascunho); t.rascunho = "" }, Modifier.size(48.dp, 56.dp)) { Icone(Icones.sobe, cores.azul, dito = stringResource(R.string.enviar)) }
    }
}

private val A_MAIS = listOf("^D", "^L", "^O", "^R", "^T", "^Z", "|", "~", "-", "_", "*", "@", "#", "$", "&", "{", "}", "[", "]", "<", ">")
/** O que o teclado do celular não tem. As setas ficam como num teclado, e com elas, o Enter e o Esc se usa um agente sem abrir o teclado. ⇧TAB troca o modo dele. */
@Composable private fun Teclas(t: Terminal) = Column(Modifier.fillMaxWidth().padding(4.dp, 4.dp), Arrangement.spacedBy(4.dp)) {
    val larga = Modifier.width(54.dp); var mais by remember { mutableStateOf(false) }
    if (mais) Row(Modifier.horizontalScroll(rememberScrollState()), Arrangement.spacedBy(4.dp)) {
        Tecla("HOME", larga) { t.tecla(KeyEvent.KEYCODE_MOVE_HOME) }; Tecla("END", larga) { t.tecla(KeyEvent.KEYCODE_MOVE_END) }; Tecla("PGUP", larga) { t.tecla(KeyEvent.KEYCODE_PAGE_UP) }; Tecla("PGDN", larga) { t.tecla(KeyEvent.KEYCODE_PAGE_DOWN) }
        for (x in A_MAIS) Tecla(x, larga) { t.manda(if (x.length == 2) (x[1].code and 0x1f).toChar().toString() else x) }
    }
    Row(horizontalArrangement = Arrangement.spacedBy(4.dp)) { val um = Modifier.weight(1f)
        Tecla("ESC", um) { t.manda("\u001b") }; Tecla("TAB", um) { t.tecla(KeyEvent.KEYCODE_TAB) }; Tecla("⇧TAB", um, dito = "Shift Tab") { t.tecla(KeyEvent.KEYCODE_TAB, KeyHandler.KEYMOD_SHIFT) }; Tecla("/", um) { t.manda("/") }
        Tecla("•••", um, dito = stringResource(R.string.t_mais_teclas), ligada = mais) { mais = !mais }; Tecla("↑", um, Icones.sobe, repete = true) { t.tecla(KeyEvent.KEYCODE_DPAD_UP) }; Tecla("Enter", um, Icones.enter) { t.manda("\r") }
    }
    Row(horizontalArrangement = Arrangement.spacedBy(4.dp)) { val um = Modifier.weight(1f)
        Tecla("CTRL", um, ligada = t.ctrl) { t.ctrl = !t.ctrl }; Tecla("ALT", um, ligada = t.alt) { t.alt = !t.alt }; Tecla("^C", um, dito = "Ctrl C") { t.manda("\u0003") }
        Tecla("", um, Icones.lapis, dito = stringResource(R.string.t_escrever), ligada = t.escreve) { t.escreve = !t.escreve }
        Tecla("←", um, Icones.esquerda, repete = true) { t.tecla(KeyEvent.KEYCODE_DPAD_LEFT) }; Tecla("↓", um, Icones.desce, repete = true) { t.tecla(KeyEvent.KEYCODE_DPAD_DOWN) }; Tecla("→", um, Icones.direita, repete = true) { t.tecla(KeyEvent.KEYCODE_DPAD_RIGHT) }
    }
}
@Composable private fun Tecla(nome: String, modifier: Modifier, icone: ImageVector? = null, dito: String = nome, ligada: Boolean = false, repete: Boolean = false, faz: () -> Unit) {
    val agora by rememberUpdatedState(faz); var apertada by remember { mutableStateOf(false) }; val v = LocalView.current
    val toca = { v.performHapticFeedback(HapticFeedbackConstants.KEYBOARD_TAP); agora() }
    Box(modifier.height(42.dp).clip(RoundedCornerShape(8.dp)).background(if (ligada) cores.azul else if (apertada) cores.linha else cores.caixa).semantics { contentDescription = dito; role = Role.Button; onClick { agora(); true } }
        // As que não repetem valem ao soltar: arrastar a fileira de símbolos não pode digitar.
        .pointerInput(repete) { detectTapGestures(onPress = { apertada = true; if (repete) coroutineScope { toca(); val segue = launch { delay(400); while (true) { agora(); delay(60) } }; tryAwaitRelease(); segue.cancel() } else tryAwaitRelease(); apertada = false }, onTap = { if (!repete) toca() }) }, Alignment.Center) {
        val cor = if (ligada) cores.noAzul else cores.texto
        if (icone != null) Icone(icone, cor, 20.dp) else Text(nome, fontSize = 13.sp, maxLines = 1, color = cor, fontFamily = FONTE)
    }
}
private val FONTE = FontFamily(Font(R.font.terminal))
