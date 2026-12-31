package dev.newcodex.app

import android.Manifest
import android.content.Intent
import android.net.Uri
import android.os.Build
import android.os.Bundle
import android.widget.Toast
import androidx.activity.ComponentActivity
import androidx.activity.compose.BackHandler
import androidx.activity.compose.rememberLauncherForActivityResult
import androidx.activity.compose.setContent
import androidx.activity.enableEdgeToEdge
import androidx.activity.result.contract.ActivityResultContracts
import androidx.compose.foundation.clickable
import androidx.compose.foundation.layout.*
import androidx.compose.foundation.lazy.LazyColumn
import androidx.compose.foundation.lazy.items
import androidx.compose.foundation.verticalScroll
import androidx.compose.material3.*
import androidx.compose.runtime.*
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.platform.LocalContext
import androidx.compose.ui.res.stringResource
import androidx.compose.ui.text.font.FontWeight
import androidx.compose.ui.text.style.TextOverflow
import androidx.compose.ui.unit.dp
import androidx.compose.ui.unit.sp
import androidx.core.content.FileProvider
import java.io.File
import java.util.zip.ZipEntry
import java.util.zip.ZipInputStream
import java.util.zip.ZipOutputStream
import kotlinx.coroutines.*

class Principal : ComponentActivity() {
    override fun onCreate(savedInstanceState: Bundle?) {
        super.onCreate(savedInstanceState)
        enableEdgeToEdge()
        pegaErros(intent)
        setContent { Folha { Raiz() } }
    }
    override fun onNewIntent(intent: Intent) { super.onNewIntent(intent); pegaErros(intent) }
    /** A tela Ver devolve os erros da página: viram um rascunho, que a pessoa envia se quiser. Só ela está fora do link público. */
    private fun pegaErros(i: Intent) { if (i.action == Ver.CORRIGE) { rascunho = i.getStringExtra("erros"); i.action = null } }
    override fun onStart() { super.onStart(); app.aVista = true; Trabalho.atualiza(app) }
    override fun onStop() { super.onStop(); app.aVista = false; Trabalho.atualiza(app) }

    companion object { var rascunho by mutableStateOf<String?>(null) }
}

private enum class Tela { CONVERSA, REVISAR, CONTAS, ARQUIVOS, REGRAS }

@Composable private fun Raiz() {
    val c = LocalContext.current; val app = c.app
    var tela by remember { mutableStateOf(Tela.CONVERSA) }
    if (!app.conectado) { TelaContas(null); return }
    // Sem criar nada, já dá para conversar: há sempre um lugar.
    LaunchedEffect(app.projeto) { if (app.projeto == null) app.cria(app.getString(R.string.geral)) }
    val nome = app.projeto
    val gaveta = rememberDrawerState(DrawerValue.Closed)
    val escopo = rememberCoroutineScope()
    val fecha: () -> Unit = { escopo.launch { gaveta.close() } }
    when (tela) {
        Tela.CONTAS -> TelaContas { tela = Tela.CONVERSA }
        Tela.REVISAR -> if (nome != null) TelaRevisar(app.motor(nome)) { tela = Tela.CONVERSA }
        Tela.ARQUIVOS -> if (nome != null) TelaArquivos(app.pastaDe(nome)) { tela = Tela.CONVERSA }
        Tela.REGRAS -> TelaTexto(app.suasRegras, stringResource(R.string.instrucoes), stringResource(R.string.instrucoes_dica)) { tela = Tela.CONVERSA }
        Tela.CONVERSA -> ModalNavigationDrawer({ ModalDrawerSheet(drawerContainerColor = cores.fundo, modifier = Modifier.widthIn(max = 320.dp)) { Gaveta(fecha, { fecha(); tela = Tela.ARQUIVOS }, { fecha(); tela = Tela.REGRAS }) { fecha(); tela = Tela.CONTAS } } }, drawerState = gaveta) {
            BackHandler(gaveta.isOpen) { fecha() }
            if (nome != null) key(nome) { TelaConversa(app.motor(nome), { escopo.launch { gaveta.open() } }, { if (app.motor(nome).mudancas.isEmpty()) Toast.makeText(c, R.string.sem_mudancas, Toast.LENGTH_SHORT).show() else tela = Tela.REVISAR }, { tela = Tela.ARQUIVOS }) }
        }
    }
}

@Composable private fun NovoProjeto(cria: (String) -> Unit, cancela: (() -> Unit)?) {
    var nome by remember { mutableStateOf("") }
    OutlinedTextField(nome, { nome = it }, Modifier.fillMaxWidth(), label = { Text(stringResource(R.string.nome)) }, singleLine = true)
    Spacer(Modifier.height(12.dp))
    Row(horizontalArrangement = Arrangement.spacedBy(12.dp)) {
        Cheio(stringResource(R.string.criar), nome.isNotBlank()) { cria(nome) }
        if (cancela != null) Leve(stringResource(R.string.cancelar), cancela)
    }
}

@Composable private fun Importa(depois: () -> Unit) {
    val c = LocalContext.current; val app = c.app
    val escolhe = rememberLauncherForActivityResult(ActivityResultContracts.OpenDocument()) { uri -> if (uri != null) app.escopo.launch { importa(app, uri)?.let { Toast.makeText(app, app.getString(R.string.importou_ruim, it), Toast.LENGTH_LONG).show() } ?: depois() } }
    Leve(stringResource(R.string.importar)) { escolhe.launch(arrayOf("application/zip", "application/x-zip-compressed", "application/octet-stream")) }
}

@Composable private fun Gaveta(fecha: () -> Unit, arquivos: () -> Unit, regras: () -> Unit, contas: () -> Unit) {
    val c = LocalContext.current; val app = c.app
    var criando by remember { mutableStateOf(false) }
    var clonando by remember { mutableStateOf(false) }
    var apagando by remember { mutableStateOf<String?>(null) }
    val atual = app.projeto
    val conversas by produceState(emptyList<Pair<File, String>>(), atual, atual?.let { app.motor(it).conversa }) { value = withContext(Dispatchers.IO) { atual?.let { app.conversasDe(it) }.orEmpty().take(30).mapNotNull { f -> runCatching { tituloDe(f) }.getOrNull()?.let { f to it } } } }
    LazyColumn(Modifier.fillMaxHeight(), contentPadding = PaddingValues(vertical = 12.dp)) {
        item { Text(stringResource(R.string.projetos), Modifier.padding(20.dp, 12.dp), fontSize = 22.sp, fontWeight = FontWeight.SemiBold) }
        item { if (criando) Column(Modifier.padding(20.dp, 4.dp)) { NovoProjeto({ app.cria(it); criando = false; fecha() }) { criando = false } } else Opcao(stringResource(R.string.novo_projeto), cor = cores.azul) { criando = true } }
        for (p in app.projetos()) {
            item(key = "p$p") { Opcao(p, forte = p == atual) { if (p == atual) fecha() else { app.abre(p); fecha() } } }
            if (p == atual) {
                val m = app.motor(p)
                item(key = "nova") { Opcao(stringResource(R.string.nova_conversa), dentro = true, cor = cores.azul, vale = !m.trabalhando) { m.abre(null); fecha() } }
                items(conversas, key = { it.first.path }) { (f, t) -> Opcao(t, dentro = true, forte = f.name == "${m.conversa}.jsonl", cor = cores.fraco, vale = !m.trabalhando) { if (f.name != "${m.conversa}.jsonl") m.abre(f); fecha() } }
                item(key = "arquivos") { Opcao(stringResource(R.string.arquivos), dentro = true, aoTocar = arquivos) }
                item(key = "envia") { Opcao(stringResource(R.string.exportar), dentro = true) { app.escopo.launch { exporta(app, p)?.let { c.startActivity(Intent.createChooser(it, null)) } } } }
                item(key = "apaga") { Opcao(stringResource(R.string.apagar_projeto), dentro = true, cor = cores.ruim) { apagando = p } }
            }
        }
        item { HorizontalDivider(Modifier.padding(vertical = 8.dp)) }
        item { Box(Modifier.padding(horizontal = 8.dp)) { Importa(fecha) } }
        item { Opcao(stringResource(R.string.clonar)) { clonando = true } }
        item { Opcao(stringResource(R.string.instrucoes), aoTocar = regras) }
        item { Opcao(stringResource(R.string.contas), aoTocar = contas) }
    }
    if (clonando) Clona({ clonando = false }) { clonando = false; fecha() }
    apagando?.let { p -> Certeza(stringResource(R.string.apagar_certeza, p), stringResource(R.string.apagar), { apagando = null }) { app.apaga(p); apagando = null; fecha() } }
}

@Composable private fun Clona(fecha: () -> Unit, pronto: () -> Unit) {
    val app = LocalContext.current.app; val escopo = rememberCoroutineScope()
    var qual by remember { mutableStateOf("") }; var andando by remember { mutableStateOf<Job?>(null) }; var quanto by remember { mutableStateOf("") }; var erro by remember { mutableStateOf("") }
    val meus by produceState(emptyList<String>()) { value = app.gitHub?.let { runCatching { dev.newcodex.nucleo.Web().repositorios(it) }.getOrNull() }.orEmpty() }
    AlertDialog({ if (andando == null) fecha() }, { TextButton({ erro = ""; andando = escopo.launch { try { app.clona(qual) { quanto = it }; pronto() } catch (e: CancellationException) { throw e } catch (e: Exception) { erro = e.message ?: e.toString() } finally { andando = null } } }, enabled = qual.isNotBlank() && andando == null) { Text(stringResource(R.string.baixar)) } },
        dismissButton = { TextButton({ andando?.cancel(); fecha() }) { Text(stringResource(R.string.cancelar)) } }, title = { Text(stringResource(R.string.clonar), fontSize = 20.sp) }, text = { Column {
            OutlinedTextField(qual, { qual = it }, Modifier.fillMaxWidth(), singleLine = true, label = { Text(stringResource(R.string.dono_nome)) })
            if (andando != null) Text(stringResource(R.string.baixando, quanto), Modifier.padding(top = 12.dp), color = cores.fraco)
            if (erro.isNotEmpty()) Text(erro, Modifier.padding(top = 12.dp), color = cores.ruim)
            if (andando == null) LazyColumn(Modifier.heightIn(max = 260.dp).padding(top = 8.dp)) { items(meus.filter { qual.isBlank() || (qual.lowercase() in it.lowercase() && qual != it) }) { r -> Text(r, Modifier.fillMaxWidth().clickable { qual = r }.padding(vertical = 12.dp), fontSize = 15.sp, color = cores.azul) } }
        } })
}

@Composable private fun Opcao(texto: String, forte: Boolean = false, dentro: Boolean = false, cor: androidx.compose.ui.graphics.Color = cores.texto, vale: Boolean = true, aoTocar: () -> Unit) =
    Box(Modifier.fillMaxWidth().clickable(vale, onClick = aoTocar).heightIn(min = 48.dp).padding(start = if (dentro) 36.dp else 20.dp, end = 20.dp), Alignment.CenterStart) {
        Text(texto, color = if (vale) cor else cores.fraco, fontSize = if (dentro) 15.sp else 16.sp, fontWeight = if (forte) FontWeight.SemiBold else FontWeight.Normal, maxLines = 1, overflow = TextOverflow.Ellipsis)
    }

@Composable fun Certeza(texto: String, sim: String, nao: () -> Unit, faz: () -> Unit) = AlertDialog(nao, { TextButton(faz) { Text(sim, color = cores.ruim) } }, dismissButton = { TextButton(nao) { Text(stringResource(R.string.cancelar)) } }, text = { Text(texto, style = Corpo, color = cores.texto) })

// ---------- botões ----------

@Composable fun Cheio(texto: String, vale: Boolean = true, modifier: Modifier = Modifier, cor: androidx.compose.ui.graphics.Color = cores.azul, sobre: androidx.compose.ui.graphics.Color = cores.noAzul, aoTocar: () -> Unit) =
    Button(aoTocar, modifier.heightIn(min = 52.dp), vale, colors = ButtonDefaults.buttonColors(containerColor = cor, contentColor = sobre)) { Text(texto, fontSize = 16.sp) }
@Composable fun Borda(texto: String, vale: Boolean = true, modifier: Modifier = Modifier, aoTocar: () -> Unit) = OutlinedButton(aoTocar, modifier.heightIn(min = 52.dp), vale, colors = ButtonDefaults.outlinedButtonColors(contentColor = cores.texto)) { Text(texto, fontSize = 16.sp) }
@Composable fun Leve(texto: String, aoTocar: () -> Unit) = TextButton(aoTocar, Modifier.heightIn(min = 48.dp)) { Text(texto, fontSize = 15.sp) }

// ---------- contas ----------

@Composable private fun TelaContas(volta: (() -> Unit)?) {
    val c = LocalContext.current; val app = c.app
    var esperando by remember { mutableStateOf<Job?>(null) }
    var erro by remember { mutableStateOf("") }
    var chave by remember { mutableStateOf<String?>(null) }
    @Suppress("UNUSED_EXPRESSION") app.contas
    val pagina = "${stringResource(R.string.login_pronto)}<p><a href=\"newcodex://volta\">${stringResource(R.string.login_abrir)}</a>"
    fun entra(faz: suspend ((String) -> Unit) -> Unit) {
        erro = ""
        Trabalho.entrando = true; Trabalho.liga(app) // sem isto o Android congela o app enquanto o navegador está na frente, e o retorno se perde
        esperando = app.escopo.launch {
            try {
                withContext(Dispatchers.IO) { faz { url -> app.escopo.launch { try { c.startActivity(Intent(Intent.ACTION_VIEW, Uri.parse(url))) } catch (_: android.content.ActivityNotFoundException) { erro = app.getString(R.string.sem_navegador); esperando?.cancel() } } } }
                app.contas++
            } catch (e: TimeoutCancellationException) { erro = app.getString(R.string.login_recusou) } catch (e: CancellationException) { throw e } catch (_: dev.newcodex.nucleo.RecusouLogin) { erro = app.getString(R.string.login_recusou) } catch (e: Exception) { erro = app.getString(R.string.erro_rede, e.message ?: e.toString()) }
            finally { esperando = null; Trabalho.acabouLogin(app) }
        }
    }
    if (volta != null) BackHandler { volta() }
    Column(Modifier.fillMaxSize().safeDrawingPadding().verticalScroll(androidx.compose.foundation.rememberScrollState()).padding(horizontal = 24.dp), verticalArrangement = if (volta == null) Arrangement.Center else Arrangement.Top) {
        if (volta == null) {
            Text(stringResource(R.string.boas_titulo), fontSize = 32.sp, lineHeight = 38.sp, fontWeight = FontWeight.SemiBold)
            Spacer(Modifier.height(12.dp)); Text(stringResource(R.string.boas_texto), style = Corpo, color = cores.fraco); Spacer(Modifier.height(32.dp))
        } else { Row(Modifier.height(64.dp).offset(x = (-12).dp), verticalAlignment = Alignment.CenterVertically) { IconButton(volta) { Icone(Icones.volta, dito = stringResource(R.string.voltar)) }; Text(stringResource(R.string.contas), fontSize = 20.sp, fontWeight = FontWeight.SemiBold) } }
        val email = app.chatGpt.email; val livre = esperando == null
        if (email == null) { Cheio(stringResource(R.string.com_chatgpt), livre, Modifier.fillMaxWidth()) { entra { abre -> app.chatGpt.entra(pagina, abre); if (app.modelo == null) runCatching { dev.newcodex.nucleo.ChatGpt { app.chatGpt.token(it) }.modelos().firstOrNull() }.getOrNull()?.let { m -> withContext(Dispatchers.Main) { app.escolhe(m) } } } }; Nota(R.string.com_chatgpt_d) }
        else Conectada("ChatGPT", email) { app.escopo.launch { app.chatGpt.sai(); app.contas++ } }
        Spacer(Modifier.height(20.dp))
        if (app.openRouter.chave == null) {
            Borda(stringResource(R.string.com_openrouter), livre, Modifier.fillMaxWidth()) { entra { abre -> app.openRouter.entra(pagina, abre) } }; Nota(R.string.com_openrouter_d)
            val k = chave
            if (k == null) Leve(stringResource(R.string.colar_chave)) { chave = "" } else {
                OutlinedTextField(k, { chave = it }, Modifier.fillMaxWidth(), singleLine = true, visualTransformation = androidx.compose.ui.text.input.PasswordVisualTransformation(), label = { Text("sk-or-…") })
                Leve(stringResource(R.string.concluir)) { try { app.openRouter.usa(k); chave = null; app.contas++ } catch (_: IllegalArgumentException) { erro = app.getString(R.string.chave_ruim) } }
            }
        } else Conectada("OpenRouter", stringResource(R.string.conectado)) { app.openRouter.sai(); app.contas++ }
        if (volta != null) {
            Spacer(Modifier.height(20.dp))
            val gh = app.gitHub; var token by remember { mutableStateOf<String?>(null) }; val t = token
            if (gh != null) Conectada("GitHub", gh.login) { app.gitHub = null; app.contas++ } else {
                Borda(stringResource(R.string.com_github), livre, Modifier.fillMaxWidth()) { token = ""; runCatching { c.startActivity(Intent(Intent.ACTION_VIEW, Uri.parse("https://github.com/settings/personal-access-tokens/new"))) } }; Nota(R.string.com_github_d)
                if (t != null) { OutlinedTextField(t, { token = it }, Modifier.fillMaxWidth(), singleLine = true, visualTransformation = androidx.compose.ui.text.input.PasswordVisualTransformation(), label = { Text("github_pat_…") })
                    Leve(stringResource(R.string.concluir)) { erro = ""; app.escopo.launch { try { val g = dev.newcodex.nucleo.Web().entraNoGitHub(t); app.gitHub = g; token = null; app.contas++ } catch (e: Exception) { erro = if (e is IllegalArgumentException || e is dev.newcodex.nucleo.ErroApi) app.getString(R.string.chave_ruim_gh) else app.getString(R.string.erro_rede, e.message) } } } }
            }
        }
        if (!livre) { Spacer(Modifier.height(20.dp)); Text(stringResource(R.string.esperando), style = Corpo); Leve(stringResource(R.string.cancelar)) { esperando?.cancel() } }
        if (erro.isNotEmpty()) { Spacer(Modifier.height(16.dp)); Text(erro, style = Corpo, color = cores.ruim) }
    }
}
@Composable private fun Nota(t: Int) = Text(stringResource(t), Modifier.padding(start = 4.dp, top = 6.dp), fontSize = 14.sp, color = cores.fraco)
@Composable private fun Conectada(nome: String, quem: String, sai: () -> Unit) = Row(Modifier.fillMaxWidth().heightIn(min = 56.dp), verticalAlignment = Alignment.CenterVertically) {
    Column(Modifier.weight(1f)) { Text(nome, fontSize = 17.sp, fontWeight = FontWeight.Medium); Text(quem, fontSize = 14.sp, color = cores.fraco, maxLines = 1, overflow = TextOverflow.Ellipsis) }
    Leve(stringResource(R.string.sair), sai)
}

// ---------- .zip ----------

/** Devolve o motivo se não deu. Um caminho com ".." dentro do zip sairia da pasta: é recusado. */
private suspend fun importa(app: App, uri: Uri): String? = withContext(Dispatchers.IO) {
    val dito = app.contentResolver.query(uri, arrayOf(android.provider.OpenableColumns.DISPLAY_NAME), null, null, null)?.use { if (it.moveToFirst()) it.getString(0) else null } ?: "projeto"
    val nome = app.nomeLivre(dito.removeSuffix(".zip")); val pasta = app.pastaDe(nome).apply { mkdirs() }.canonicalFile
    try {
        var total = 0L; var quantos = 0
        ZipInputStream((app.contentResolver.openInputStream(uri) ?: throw java.io.IOException("empty")).buffered()).use { z ->
            while (true) {
                val e = z.nextEntry ?: break
                val f = pasta.resolve(e.name).canonicalFile
                if (!f.toPath().startsWith(pasta.toPath())) throw java.io.IOException("bad path: ${e.name}")
                if (e.isDirectory) { f.mkdirs(); continue }
                if (++quantos > 50_000) throw java.io.IOException("too many files")
                f.parentFile?.mkdirs()
                f.outputStream().use { s -> val b = ByteArray(65536); while (true) { val n = z.read(b); if (n < 0) break; total += n; if (total > 1_000_000_000) throw java.io.IOException("over 1 GB"); s.write(b, 0, n) } }
            }
        }
        if (quantos == 0) throw java.io.IOException("not a zip")
        // Tudo dentro de uma pasta só, como o GitHub faz: ela é o projeto.
        pasta.listFiles()?.singleOrNull()?.takeIf { it.isDirectory }?.let { so -> val tmp = pasta.resolveSibling(".tmp-${System.nanoTime()}"); if (so.renameTo(tmp)) { pasta.delete(); tmp.renameTo(pasta) } }
        withContext(Dispatchers.Main) { app.abre(nome) }
        null
    } catch (e: Exception) { pasta.deleteRecursively(); e.message ?: e.toString() }
}

private suspend fun exporta(app: App, nome: String): Intent? = withContext(Dispatchers.IO) {
    val pasta = app.pastaDe(nome); val saida = app.cacheDir.resolve("enviar").apply { deleteRecursively(); mkdirs() }.resolve("$nome.zip")
    // Os .env ficam: o arquivo vai para outra pessoa ou para a nuvem.
    ZipOutputStream(saida.outputStream().buffered()).use { z -> for (f in dev.newcodex.nucleo.Arvore.arquivos(pasta)) { if (dev.newcodex.nucleo.Segredos.ehEnv(f.substringAfterLast('/'))) continue; z.putNextEntry(ZipEntry(f)); pasta.resolve(f).inputStream().use { it.copyTo(z) }; z.closeEntry() } }
    Intent(Intent.ACTION_SEND).setType("application/zip").putExtra(Intent.EXTRA_STREAM, FileProvider.getUriForFile(app, "dev.newcodex.app.arquivos", saida)).addFlags(Intent.FLAG_GRANT_READ_URI_PERMISSION)
}
