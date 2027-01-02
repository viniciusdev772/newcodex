package dev.newcodex.app

import android.content.Intent
import android.graphics.BitmapFactory
import android.text.format.DateUtils
import android.text.format.Formatter
import android.widget.Toast
import androidx.activity.compose.BackHandler
import androidx.activity.compose.rememberLauncherForActivityResult
import androidx.activity.result.contract.ActivityResultContracts
import androidx.compose.foundation.ExperimentalFoundationApi
import androidx.compose.foundation.Image
import androidx.compose.foundation.background
import androidx.compose.foundation.clickable
import androidx.compose.foundation.combinedClickable
import androidx.compose.foundation.horizontalScroll
import androidx.compose.foundation.layout.*
import androidx.compose.foundation.lazy.LazyColumn
import androidx.compose.foundation.lazy.grid.GridCells
import androidx.compose.foundation.lazy.grid.LazyVerticalGrid
import androidx.compose.foundation.lazy.grid.items as itensDaGrade
import androidx.compose.foundation.lazy.items
import androidx.compose.foundation.rememberScrollState
import androidx.compose.foundation.shape.RoundedCornerShape
import androidx.compose.foundation.text.BasicTextField
import androidx.compose.foundation.verticalScroll
import androidx.compose.material3.*
import androidx.compose.runtime.*
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.draw.clip
import androidx.compose.ui.focus.focusRequester
import androidx.compose.ui.graphics.ImageBitmap
import androidx.compose.ui.graphics.SolidColor
import androidx.compose.ui.graphics.asImageBitmap
import androidx.compose.ui.layout.ContentScale
import androidx.compose.ui.platform.LocalContext
import androidx.compose.ui.res.pluralStringResource
import androidx.compose.ui.res.stringResource
import androidx.compose.ui.text.font.FontWeight
import androidx.compose.ui.text.style.TextOverflow
import androidx.compose.ui.unit.Dp
import androidx.compose.ui.unit.dp
import androidx.compose.ui.unit.sp
import androidx.core.content.FileProvider
import dev.newcodex.nucleo.*
import java.io.File
import androidx.lifecycle.repeatOnLifecycle
import kotlinx.coroutines.CancellationException
import kotlinx.coroutines.Dispatchers
import kotlinx.coroutines.delay
import kotlinx.coroutines.isActive
import kotlinx.coroutines.launch
import kotlinx.coroutines.withContext

/** O que foi copiado ou cortado. Fica no app: dá para levar de um projeto para outro. */
private class Prancheta(val quais: List<File>, val corta: Boolean)
private var prancheta by mutableStateOf<Prancheta?>(null)

/**
 * O explorador: os arquivos do projeto e os do Linux. `inicio`: aberto por um caminho citado na conversa; voltar dele volta para ela.
 * O agente percebe o que mudou por fora antes de escrever por cima.
 */
@OptIn(ExperimentalFoundationApi::class) @Composable fun TelaArquivos(pasta: File, inicio: File? = null, volta: () -> Unit) {
    val c = LocalContext.current; val app = c.app; val escopo = rememberCoroutineScope(); val exp = app.explorador
    val projeto = remember(pasta) { pasta.canonicalFile }; val doLinux = remember { app.linux.takeIf { it.instalado }?.raiz?.canonicalFile }
    var topo by remember { mutableStateOf(projeto) }; var onde by remember { mutableStateOf(inicio?.parentFile ?: projeto) }; var aberto by remember { mutableStateOf(inicio) }
    var vez by remember { mutableIntStateOf(0) }; val marcados = remember { mutableStateListOf<File>() }; var procura by remember { mutableStateOf<String?>(null) }; var noTexto by remember { mutableStateOf(false) }; var soMudados by remember { mutableStateOf(false) }
    val gosto = remember { app.getSharedPreferences("arquivos", android.content.Context.MODE_PRIVATE) }
    var ordem by remember { mutableStateOf(Explorador.Ordem.entries.getOrElse(gosto.getInt("ordem", 0)) { Explorador.Ordem.NOME }) }; var contrario by remember { mutableStateOf(gosto.getBoolean("contrario", false)) }; var ocultos by remember { mutableStateOf(gosto.getBoolean("ocultos", true)) }; var grade by remember { mutableStateOf(gosto.getBoolean("grade", false)) }
    var pede by remember { mutableStateOf<Pede?>(null) }; var fazendo by remember { mutableStateOf(false) }; var apagados by remember { mutableStateOf<List<Explorador.Apagado>>(emptyList()) }; var guardaEm by remember { mutableStateOf<File?>(null) }
    fun diz(t: String) = Toast.makeText(app, t, Toast.LENGTH_LONG).show()
    fun motivo(e: Exception) = app.conhecido(e) ?: app.getString(R.string.arq_erro, e.message ?: e.toString())
    /** Fora da thread principal, uma coisa por vez, e a lista se atualiza no fim. Continua com a tela fechada: parar no meio deixaria metade. */
    fun faz(t: suspend () -> Unit) { if (fazendo) return; fazendo = true; app.escopo.launch { try { withContext(Dispatchers.IO) { t() } } catch (e: CancellationException) { throw e } catch (e: Exception) { diz(motivo(e)) } finally { fazendo = false; vez++ } } }
    val traz = rememberLauncherForActivityResult(ActivityResultContracts.OpenMultipleDocuments()) { l -> val para = onde; if (l.isNotEmpty()) faz { for (u in l) {
        val nome = app.contentResolver.query(u, arrayOf(android.provider.OpenableColumns.DISPLAY_NAME), null, null, null)?.use { if (it.moveToFirst()) it.getString(0) else null }?.substringAfterLast('/')?.ifBlank { null } ?: app.getString(R.string.e_arquivo)
        val f = exp.livre(para.resolve(nome)); app.contentResolver.openInputStream(u)?.use { e -> f.outputStream().use { e.copyTo(it) } } } } }
    val salva = rememberLauncherForActivityResult(ActivityResultContracts.CreateDocument("*/*")) { u -> val f = guardaEm; guardaEm = null; if (u != null && f != null) faz { app.contentResolver.openOutputStream(u)?.use { s -> f.inputStream().use { it.copyTo(s) } }; withContext(Dispatchers.Main) { diz(app.getString(R.string.arq_salvo)) } } }

    aberto?.let { f -> Visor(f, projeto) { aberto = null; vez++; if (f == inicio) volta() }; return }
    val sobe = { if (marcados.isNotEmpty()) marcados.clear() else if (procura != null) procura = null else if (onde == topo) volta() else onde = onde.parentFile!! }
    BackHandler(marcados.isNotEmpty() || procura != null || onde != topo) { sobe() }
    LaunchedEffect(onde) { marcados.clear() }
    val dono = androidx.lifecycle.compose.LocalLifecycleOwner.current
    val lista by produceState<List<Explorador.Linha>?>(null, onde, vez, ordem, contrario, ocultos) {
        // O agente cria arquivos enquanto a pessoa olha: a pasta é relida quando muda.
        var visto = -1L; dono.repeatOnLifecycle(androidx.lifecycle.Lifecycle.State.STARTED) { while (isActive) { val agora = withContext(Dispatchers.IO) { onde.lastModified() }; if (agora != visto) { visto = agora; value = withContext(Dispatchers.IO) { exp.lista(onde, ordem, ocultos, contrario) } }; delay(1500) } }
    }
    val mudados by produceState(emptySet<String>(), vez, topo) { value = if (topo != projeto || !projeto.resolve(".git").exists()) emptySet() else withContext(Dispatchers.IO) { runCatching { Repositorio(projeto) { null }.situacao().mudados.toSet() }.getOrDefault(emptySet()) } }
    val busca = procura; LaunchedEffect(mudados.isEmpty(), onde) { if (mudados.isEmpty() || onde != topo) soMudados = false }
    val osMudados by produceState(emptyList<Explorador.Linha>(), mudados, soMudados) { value = if (!soMudados) emptyList() else withContext(Dispatchers.IO) { mudados.map { projeto.resolve(it) }.filter { it.isFile }.map { Explorador.Linha(it, false, false, it.length(), it.lastModified()) }.sortedByDescending { it.quando } } }
    val achados by produceState<List<Explorador.Linha>?>(null, busca, noTexto, onde, vez) { value = null; if (busca != null && busca.length > 1) { delay(250); value = withContext(Dispatchers.IO) {
        if (!noTexto) exp.procura(onde, busca, ocultos) { !isActive } else Busca.procura(onde, Busca.Pedido(busca.map { if (it in "\\^$.|?*+()[]{}") "\\$it" else "$it" }.joinToString(""), Arvore.arquivos(onde) { }, semCaixa = true)).lines().mapNotNull { l -> l.substringBefore(':').let { onde.resolve(it) }.takeIf { it.isFile } }.distinct().map { Explorador.Linha(it, false, false, it.length(), it.lastModified()) } } } }

    Column(Modifier.fillMaxSize().safeDrawingPadding().imePadding()) {
        if (marcados.isNotEmpty()) Marcados(marcados, lista.orEmpty().map { it.f }, { prancheta = Prancheta(marcados.toList(), it); marcados.clear() }, { pede = Pede.Apagar(marcados.toList()) }, { faz { val z = exp.compacta(marcados.toList(), onde.resolve((marcados.singleOrNull()?.name ?: onde.name) + ".zip")); withContext(Dispatchers.Main) { marcados.clear(); diz(z.name) } } }, { envia(app, marcados.toList())?.let(c::startActivity) }, { citaNaConversa(marcados.toList(), projeto); marcados.clear(); volta() })
        else if (busca != null) Row(Modifier.fillMaxWidth().height(64.dp).padding(horizontal = 8.dp), verticalAlignment = Alignment.CenterVertically) {
            IconButton({ procura = null }) { Icone(Icones.volta, dito = stringResource(R.string.voltar)) }
            val foco = remember { androidx.compose.ui.focus.FocusRequester() }; LaunchedEffect(Unit) { foco.requestFocus() }
            BasicTextField(busca, { procura = it }, Modifier.weight(1f).padding(horizontal = 8.dp).focusRequester(foco), textStyle = Corpo.copy(color = cores.texto), singleLine = true, cursorBrush = SolidColor(cores.azul), decorationBox = { x -> if (busca.isEmpty()) Text(stringResource(if (noTexto) R.string.arq_buscar_texto else R.string.arq_buscar), style = Corpo, color = cores.fraco); x() })
            FilterChip(noTexto, { noTexto = !noTexto }, { Text(stringResource(R.string.arq_no_texto)) })
        } else Cabeca(if (onde == topo) (if (topo == projeto) stringResource(R.string.arquivos) else "Linux") else onde.name, { sobe() }) {
            IconButton({ procura = "" }) { Icone(Icones.lupa, dito = stringResource(R.string.arq_buscar)) }
            Cardapio(Icones.mais, stringResource(R.string.arq_novo)) { fecha -> Item(R.string.arq_novo_arquivo) { fecha(); pede = Pede.Novo(false) }; Item(R.string.arq_nova_pasta) { fecha(); pede = Pede.Novo(true) }; Item(R.string.arq_trazer) { fecha(); traz.launch(arrayOf("*/*")) } }
            Cardapio(Icones.pontos, stringResource(R.string.arq_mais)) { fecha ->
                for ((o, t) in listOf(Explorador.Ordem.NOME to R.string.arq_por_nome, Explorador.Ordem.DATA to R.string.arq_por_data, Explorador.Ordem.TAMANHO to R.string.arq_por_tamanho, Explorador.Ordem.TIPO to R.string.arq_por_tipo)) Item(t, ordem == o, if (ordem == o) (if (contrario) "↑" else "↓") else "") { if (ordem == o) contrario = !contrario else { ordem = o; contrario = false }; gosto.edit().putInt("ordem", ordem.ordinal).putBoolean("contrario", contrario).apply() }
                HorizontalDivider()
                Item(R.string.arq_grade, grade) { grade = !grade; gosto.edit().putBoolean("grade", grade).apply() }; Item(R.string.arq_ocultos, ocultos) { ocultos = !ocultos; gosto.edit().putBoolean("ocultos", ocultos).apply() }
                Item(R.string.arq_marcar_tudo) { fecha(); marcados.clear(); marcados += lista.orEmpty().map { it.f } }; Item(R.string.arq_propriedades) { fecha(); pede = Pede.Detalhes(onde) }
                if (doLinux != null) { HorizontalDivider(); Item(if (topo == projeto) R.string.arq_ver_linux else R.string.arq_ver_projeto) { fecha(); topo = if (topo == projeto) doLinux else projeto; onde = topo } }
            }
        }
        // O caminho, para subir de uma vez.
        if (busca == null) { val rola = rememberScrollState(); LaunchedEffect(onde, rola.maxValue) { rola.scrollTo(rola.maxValue) }
            Row(Modifier.fillMaxWidth().horizontalScroll(rola).padding(horizontal = 14.dp), verticalAlignment = Alignment.CenterVertically) {
                generateSequence(onde) { if (it == topo) null else it.parentFile }.toList().reversed().forEachIndexed { i, f -> if (i > 0) Text("/", color = cores.fraco, fontSize = 14.sp); Text(if (f == topo) (if (topo == projeto) pasta.name else "Linux") else f.name, Modifier.clip(RoundedCornerShape(6.dp)).clickable(f != onde) { onde = f }.padding(6.dp, 8.dp), fontSize = 14.sp, color = if (f == onde) cores.texto else cores.azul, maxLines = 1) }
            } }
        if (busca == null && mudados.isNotEmpty() && onde == topo) Fichas { Ficha(stringResource(R.string.d_todos), !soMudados) { soMudados = false }; Ficha(pluralStringResource(R.plurals.mudados, mudados.size, mudados.size), soMudados, Icones.lapis) { soMudados = true } }
        Andamento(fazendo, risca = true)
        val l = if (busca != null) achados.orEmpty() else if (soMudados) osMudados else lista; val plana = busca != null || soMudados
        fun toca(x: Explorador.Linha) { if (marcados.isNotEmpty()) { if (!marcados.remove(x.f)) marcados += x.f } else if (x.pasta) { procura = null; onde = x.f } else aberto = x.f }
        fun marca(x: Explorador.Linha) { if (!marcados.remove(x.f)) marcados += x.f }
        fun mudou(f: File): String? = f.path.removePrefix(projeto.path + "/").let { r -> if (r in mudados) "M" else if (mudados.any { it.startsWith("$r/") }) "•" else null }
        Box(Modifier.weight(1f)) {
            if (l != null && l.isEmpty() && !soMudados && (busca == null || busca.length > 1 && achados != null)) Vazio(if (busca != null) Icones.lupa else Icones.pasta, stringResource(if (busca != null) R.string.arq_nada else R.string.pasta_vazia))
            if (grade && busca == null) LazyVerticalGrid(GridCells.Adaptive(104.dp), contentPadding = PaddingValues(12.dp), horizontalArrangement = Arrangement.spacedBy(8.dp), verticalArrangement = Arrangement.spacedBy(8.dp)) { itensDaGrade(l.orEmpty(), key = { it.f.path }) { x ->
                Column(Modifier.clip(RoundedCornerShape(12.dp)).background(if (x.f in marcados) cores.caixa else cores.fundo).combinedClickable(onLongClick = { marca(x) }) { toca(x) }.padding(8.dp), horizontalAlignment = Alignment.CenterHorizontally) {
                    Miniatura(x, 80.dp); Text(x.f.name, Modifier.padding(top = 6.dp), fontSize = 13.sp, lineHeight = 17.sp, maxLines = 2, overflow = TextOverflow.Ellipsis, color = if (mudou(x.f) != null) cores.azul else cores.texto) }
            } } else LazyColumn { items(l.orEmpty(), key = { it.f.path }) { x -> val sim = x.f in marcados
                Row(Modifier.fillMaxWidth().background(if (sim) cores.caixa else cores.fundo).combinedClickable(onLongClick = { marca(x) }) { toca(x) }.heightIn(min = 60.dp).padding(start = 16.dp, end = 4.dp), verticalAlignment = Alignment.CenterVertically) {
                    if (sim) Box(Modifier.size(40.dp), Alignment.Center) { Icone(Icones.ok, cores.azul) } else Miniatura(x, 40.dp)
                    Column(Modifier.weight(1f).padding(horizontal = 14.dp)) {
                        Text(x.f.name + if (x.ligacao) " ↗" else "", fontSize = 16.sp, fontWeight = if (x.pasta) FontWeight.Medium else FontWeight.Normal, maxLines = 1, overflow = TextOverflow.MiddleEllipsis)
                        Text(if (plana) x.f.parentFile!!.path.removePrefix(topo.path).trimStart('/').ifEmpty { "/" } else listOfNotNull(if (x.pasta) null else Formatter.formatShortFileSize(c, x.tamanho), DateUtils.getRelativeTimeSpanString(x.quando, System.currentTimeMillis(), DateUtils.MINUTE_IN_MILLIS).toString()).joinToString(" · "), fontSize = 13.sp, color = cores.fraco, maxLines = 1, overflow = TextOverflow.StartEllipsis)
                    }
                    mudou(x.f)?.let { Text(it, Modifier.padding(horizontal = 4.dp), fontSize = 13.sp, fontWeight = FontWeight.SemiBold, color = cores.azul) }
                    if (marcados.isEmpty()) Cardapio(Icones.pontos, stringResource(R.string.arq_acoes)) { fecha ->
                        Item(R.string.arq_renomear) { fecha(); pede = Pede.Renomear(x.f) }; Item(R.string.arq_copiar) { fecha(); prancheta = Prancheta(listOf(x.f), false) }; Item(R.string.arq_mover) { fecha(); prancheta = Prancheta(listOf(x.f), true) }; Item(R.string.arq_duplicar) { fecha(); faz { exp.leva(listOf(x.f), x.f.parentFile!!, false) } }
                        if (!x.pasta) { Item(R.string.arq_abrir_com) { fecha(); abreCom(app, x.f)?.let { i -> runCatching { c.startActivity(i) }.onFailure { diz(app.getString(R.string.arq_sem_app)) } } }; Item(R.string.arq_compartilhar) { fecha(); envia(app, listOf(x.f))?.let(c::startActivity) }; Item(R.string.arq_salvar_no_celular) { fecha(); guardaEm = x.f; salva.launch(x.f.name) } }
                        if (x.f.name.lowercase().let { n -> listOf(".zip", ".tar", ".tgz", ".tar.gz", ".jar").any(n::endsWith) }) Item(R.string.arq_extrair) { fecha(); faz { exp.extrai(x.f) } } else Item(R.string.arq_compactar) { fecha(); faz { exp.compacta(listOf(x.f), x.f.resolveSibling(x.f.name + ".zip")) } }
                        Item(R.string.arq_citar) { fecha(); citaNaConversa(listOf(x.f), projeto); volta() }; Item(R.string.arq_copiar_caminho) { fecha(); c.getSystemService(android.content.ClipboardManager::class.java).setPrimaryClip(android.content.ClipData.newPlainText("", x.f.path.removePrefix(projeto.path + "/"))) }
                        Item(R.string.arq_propriedades) { fecha(); pede = Pede.Detalhes(x.f) }; Item(R.string.apagar, ruim = true) { fecha(); pede = Pede.Apagar(listOf(x.f)) }
                    } else Spacer(Modifier.width(12.dp))
                }
            } }
        }
        prancheta?.let { p -> Row(Modifier.fillMaxWidth().background(cores.caixa).padding(start = 20.dp, end = 8.dp), verticalAlignment = Alignment.CenterVertically) {
            Text(pluralStringResource(R.plurals.arq_itens, p.quais.size, p.quais.size), Modifier.weight(1f), fontSize = 15.sp); Leve(stringResource(R.string.cancelar)) { prancheta = null }
            Leve(stringResource(if (p.corta) R.string.arq_mover_aqui else R.string.arq_colar)) { val para = onde; faz { exp.leva(p.quais, para, p.corta); withContext(Dispatchers.Main) { if (p.corta) prancheta = null } } } } }
        if (apagados.isNotEmpty()) { LaunchedEffect(apagados) { delay(10_000); apagados = emptyList() }; Row(Modifier.fillMaxWidth().background(cores.caixa).padding(start = 20.dp, end = 8.dp), verticalAlignment = Alignment.CenterVertically) { Text(pluralStringResource(R.plurals.arq_apagados, apagados.size, apagados.size), Modifier.weight(1f), fontSize = 15.sp); Leve(stringResource(R.string.arq_desfazer)) { val l2 = apagados; apagados = emptyList(); faz { exp.restaura(l2) } } } }
    }
    when (val q = pede) {
        null -> {}
        is Pede.Novo -> Nomeia(stringResource(if (q.pasta) R.string.arq_nova_pasta else R.string.arq_novo_arquivo), "", { pede = null }) { n -> pede = null; val em = onde; faz { val f = exp.cria(em, n, q.pasta); if (!q.pasta) withContext(Dispatchers.Main) { aberto = f } } }
        is Pede.Renomear -> Nomeia(stringResource(R.string.arq_renomear), q.f.name, { pede = null }) { n -> pede = null; faz { exp.renomeia(q.f, n) } }
        is Pede.Apagar -> Certeza(if (q.quais.size == 1) stringResource(R.string.apagar_certeza_arq, q.quais[0].name) else pluralStringResource(R.plurals.arq_apagar_varios, q.quais.size, q.quais.size), stringResource(R.string.apagar), { pede = null }) { pede = null; marcados.clear(); faz { val a = exp.apaga(q.quais); withContext(Dispatchers.Main) { apagados = a } } }
        is Pede.Detalhes -> Propriedades(q.f, projeto) { pede = null }
    }
}

private sealed interface Pede { class Novo(val pasta: Boolean) : Pede; class Renomear(val f: File) : Pede; class Apagar(val quais: List<File>) : Pede; class Detalhes(val f: File) : Pede }

@Composable private fun Marcados(m: MutableList<File>, todos: List<File>, leva: (Boolean) -> Unit, apaga: () -> Unit, compacta: () -> Unit, envia: () -> Unit, cita: () -> Unit) = Cabeca(pluralStringResource(R.plurals.arq_itens, m.size, m.size), { m.clear() }) {
    TextButton({ leva(false) }) { Text(stringResource(R.string.arq_copiar), fontSize = 15.sp) }; TextButton({ leva(true) }) { Text(stringResource(R.string.arq_mover), fontSize = 15.sp) }
    Cardapio(Icones.pontos, stringResource(R.string.arq_mais)) { fecha -> Item(R.string.arq_marcar_tudo) { fecha(); m.clear(); m += todos }; if (m.none { it.isDirectory }) Item(R.string.arq_compartilhar) { fecha(); envia() }; Item(R.string.arq_compactar) { fecha(); compacta() }; Item(R.string.arq_citar) { fecha(); cita() }; Item(R.string.apagar, ruim = true) { fecha(); apaga() } }
}

@Composable fun Cardapio(icone: androidx.compose.ui.graphics.vector.ImageVector, dito: String, itens: @Composable (fecha: () -> Unit) -> Unit) { var aberto by remember { mutableStateOf(false) }
    Box { IconButton({ aberto = true }) { Icone(icone, if (icone === Icones.pontos) cores.fraco else cores.texto, dito = dito) }; DropdownMenu(aberto, { aberto = false }, containerColor = cores.caixa) { itens { aberto = false } } } }
@Composable fun Item(t: Int, sim: Boolean = false, fim: String = "", ruim: Boolean = false, faz: () -> Unit) = DropdownMenuItem({ Text(stringResource(t), fontSize = 16.sp, color = if (ruim) cores.ruim else cores.texto) }, faz, trailingIcon = if (fim.isNotEmpty()) ({ Text(fim, color = cores.azul) }) else if (sim) ({ Icone(Icones.ok, cores.azul, 18.dp) }) else null)

@Composable fun Nomeia(titulo: String, de: String, fecha: () -> Unit, pronto: (String) -> Unit) { var n by remember { mutableStateOf(androidx.compose.ui.text.input.TextFieldValue(de, androidx.compose.ui.text.TextRange(0, de.substringBeforeLast('.', de).length))) }
    Caixinha(fecha, { TextButton({ pronto(n.text) }, enabled = n.text.isNotBlank()) { Text(stringResource(R.string.concluir)) } }, dismissButton = { TextButton(fecha) { Text(stringResource(R.string.cancelar)) } }, title = { Text(titulo, fontSize = 19.sp) }, text = { OutlinedTextField(n, { n = it }, singleLine = true, keyboardOptions = androidx.compose.foundation.text.KeyboardOptions(autoCorrectEnabled = false)) }) }

@Composable private fun Propriedades(f: File, projeto: File, fecha: () -> Unit) {
    val c = LocalContext.current
    val l by produceState<List<Pair<Int, String>>?>(null, f) { value = withContext(Dispatchers.IO) { runCatching {
        val (a, p, b) = c.app.explorador.mede(f); val foto = if (f.isFile && Tipo.de(f).jeito == Tipo.Jeito.IMAGEM) BitmapFactory.Options().apply { inJustDecodeBounds = true; BitmapFactory.decodeFile(f.path, this) } else null
        listOfNotNull(R.string.arq_onde to f.path.removePrefix(projeto.path).ifEmpty { "/" }, R.string.arq_tipo to if (f.isDirectory) c.getString(R.string.arq_pasta) else Tipo.de(f).mime, R.string.arq_tamanho to "${Formatter.formatFileSize(c, b)} (${java.text.NumberFormat.getInstance().format(b)} B)",
            if (f.isDirectory) R.string.arq_dentro_dela to "$a + $p ${c.getString(R.string.arq_pastas)}" else null, foto?.let { R.string.arq_medidas to "${it.outWidth} × ${it.outHeight}" }, R.string.arq_quando to java.text.DateFormat.getDateTimeInstance().format(java.util.Date(f.lastModified())),
            R.string.arq_permissoes to (if (f.canRead()) "r" else "-") + (if (f.canWrite()) "w" else "-") + if (f.canExecute()) "x" else "-", if (f.isFile && b < 100_000_000) 0 to java.security.MessageDigest.getInstance("SHA-256").let { d -> f.inputStream().use { e -> val x = ByteArray(65536); while (true) { val n = e.read(x); if (n < 0) break; d.update(x, 0, n) } }; d.digest().joinToString("") { "%02x".format(it) } } else null) }.getOrDefault(emptyList()) } }
    Caixinha(fecha, { TextButton(fecha) { Text(stringResource(R.string.fechar)) } }, title = { Text(f.name, fontSize = 19.sp) }, text = { androidx.compose.foundation.text.selection.SelectionContainer { Column(Modifier.verticalScroll(rememberScrollState()), Arrangement.spacedBy(10.dp)) { if (l == null) Gira(24.dp); for ((n, v) in l.orEmpty()) Column { Text(if (n == 0) "SHA-256" else stringResource(n), fontSize = 13.sp, color = cores.fraco); Text(v, fontSize = 15.sp, lineHeight = 20.sp, color = cores.texto) } } } })
}

private val miniaturas = object : android.util.LruCache<String, ImageBitmap>(12_000_000) { override fun sizeOf(key: String, value: ImageBitmap) = value.width * value.height * 4 }
@Composable private fun Miniatura(x: Explorador.Linha, lado: Dp) {
    val chave = "${x.f.path}:${x.quando}:${lado.value}"
    val foto by produceState(miniaturas.get(chave), chave) { if (value == null && !x.pasta && x.tamanho in 1..40_000_000 && x.f.extension.lowercase() in setOf("png", "jpg", "jpeg", "webp", "gif", "bmp", "heic", "avif")) value = withContext(Dispatchers.IO) { runCatching {
        val o = BitmapFactory.Options().apply { inJustDecodeBounds = true; BitmapFactory.decodeFile(x.f.path, this); inSampleSize = maxOf(1, Integer.highestOneBit(maxOf(1, minOf(outWidth, outHeight) / 200))); inJustDecodeBounds = false }; BitmapFactory.decodeFile(x.f.path, o)?.asImageBitmap()?.also { miniaturas.put(chave, it) } }.getOrNull() } }
    val cor = if (x.pasta) cores.azul else corDoTipo(x.f.extension)
    Box(Modifier.size(lado).clip(RoundedCornerShape(lado * 0.28f)).background(cor.copy(alpha = 0.12f)), Alignment.Center) { val b = foto
        if (b != null) Image(b, null, Modifier.fillMaxSize(), contentScale = ContentScale.Crop) else if (x.pasta) Icone(Icones.pasta, cores.azul, lado * 0.55f) else Text(x.f.extension.uppercase().take(4).ifEmpty { "·" }, fontSize = if (lado > 60.dp) 16.sp else 11.sp, fontWeight = FontWeight.SemiBold, color = cor, maxLines = 1) }
}
/** Código, página, dados, imagem e texto se distinguem de relance. */
@Composable private fun corDoTipo(x: String) = when (x.lowercase()) { "js", "mjs", "ts", "tsx", "jsx", "kt", "java", "py", "go", "rs", "c", "cpp", "h", "php", "rb", "sh" -> cores.numero; "html", "css", "scss", "vue", "svelte" -> cores.palavra; "json", "yml", "yaml", "toml", "xml", "sql", "csv" -> cores.classe; "png", "jpg", "jpeg", "webp", "gif", "svg", "mp4", "mp3" -> cores.bom; "md", "txt", "pdf" -> cores.azul; else -> cores.fraco }

/** Os caminhos entram no rascunho da mensagem. */
private fun citaNaConversa(l: List<File>, projeto: File) { Principal.rascunho = l.joinToString(" ") { "`${it.path.removePrefix(projeto.path + "/")}`" } + " " }

// ---------- para fora do app ----------

/** Só o que está no projeto tem endereço para outro app; o resto vai por uma cópia. */
internal fun endereco(app: App, f: File): android.net.Uri = FileProvider.getUriForFile(app, "dev.newcodex.app.arquivos", runCatching { f.canonicalFile.takeIf { it.path.startsWith(app.filesDir.resolve("projetos").canonicalPath + "/") } }.getOrNull() ?: app.cacheDir.resolve("enviar").apply { mkdirs() }.resolve(f.name).also { f.copyTo(it, true) })
fun abreCom(app: App, f: File): Intent? = runCatching { Intent.createChooser(Intent(Intent.ACTION_VIEW).setDataAndType(endereco(app, f), Tipo.de(f).mime).addFlags(Intent.FLAG_GRANT_READ_URI_PERMISSION), null) }.getOrNull()
fun envia(app: App, l: List<File>): Intent? = runCatching { val u = ArrayList(l.map { endereco(app, it) }); val i = if (u.size == 1) Intent(Intent.ACTION_SEND).setType(Tipo.de(l[0]).mime).putExtra(Intent.EXTRA_STREAM, u[0]) else Intent(Intent.ACTION_SEND_MULTIPLE).setType("*/*").putParcelableArrayListExtra(Intent.EXTRA_STREAM, u)
    i.clipData = android.content.ClipData.newRawUri("", u[0]).also { d -> u.drop(1).forEach { d.addItem(android.content.ClipData.Item(it)) } }; Intent.createChooser(i.addFlags(Intent.FLAG_GRANT_READ_URI_PERMISSION), null).addFlags(Intent.FLAG_GRANT_READ_URI_PERMISSION) }.getOrNull()

@Composable fun Cabeca(titulo: String, volta: () -> Unit, fim: @Composable () -> Unit = {}) = Row(Modifier.fillMaxWidth().height(64.dp).padding(horizontal = 8.dp), verticalAlignment = Alignment.CenterVertically) {
    IconButton(volta) { Icone(Icones.volta, dito = stringResource(R.string.voltar)) }
    Text(titulo, Modifier.weight(1f).padding(start = 4.dp), fontSize = 20.sp, lineHeight = 26.sp, fontWeight = FontWeight.SemiBold, maxLines = 1, overflow = TextOverflow.StartEllipsis)
    fim()
}

/** Num arquivo maior, desenhar as cores a cada letra pesaria no celular: ele é editado sem elas. Para ler, não há esse limite. */
private const val EDITA_COM_COR = 60_000

/** Um arquivo de texto aberto para mudar. `dica` aparece quando ele está vazio. */
@Composable fun TelaTexto(f: File, titulo: String, dica: String = "", volta: () -> Unit) {
    val escopo = rememberCoroutineScope()
    var guardado by remember(f) { mutableStateOf<String?>(null) }; var texto by remember(f) { mutableStateOf("") }; var ruim by remember(f) { mutableStateOf(false) }; var saindo by remember { mutableStateOf(false) }
    val imagem by produceState<androidx.compose.ui.graphics.ImageBitmap?>(null, f) { value = withContext(Dispatchers.IO) { if (f.extension.lowercase() in listOf("png", "jpg", "jpeg", "webp", "gif")) runCatching { BitmapFactory.decodeFile(f.path, BitmapFactory.Options().apply { inJustDecodeBounds = true; BitmapFactory.decodeFile(f.path, this); inSampleSize = maxOf(1, maxOf(outWidth, outHeight) / 1600); inJustDecodeBounds = false })?.asImageBitmap() }.getOrNull() else null } }
    LaunchedEffect(f) { val t = withContext(Dispatchers.IO) { if (!f.exists()) "" else if (f.length() > 300_000) null else runCatching { f.readBytes().also { require(it.none { b -> b == 0.toByte() }) }.decodeToString(throwOnInvalidSequence = true) }.getOrNull() }; if (t == null) ruim = true else { texto = t; guardado = t } }
    val mudou = guardado != null && texto != guardado
    val sai = { if (mudou) saindo = true else volta() }
    // As cores são refeitas quando a digitação para. Até lá, as de antes acompanham o texto: o que vem depois da mudança anda junto com ele.
    val cs = cores; var feito by remember(f) { mutableStateOf("" to emptyList<Realce.Faixa>()) }
    LaunchedEffect(texto) { if (dica.isEmpty() && texto.length <= EDITA_COM_COR) { if (feito.first.isNotEmpty()) delay(150); val t = texto; feito = withContext(Dispatchers.Default) { t to Realce.faixas(t, f.name) } } }
    val pintor = remember(feito, cs) { androidx.compose.ui.text.input.VisualTransformation { t -> androidx.compose.ui.text.input.TransformedText(if (t.length > EDITA_COM_COR) t else pinta(t.text, Realce.acompanha(feito.first, t.text, feito.second), cs), androidx.compose.ui.text.input.OffsetMapping.Identity) } }
    BackHandler { sai() }
    Column(Modifier.fillMaxSize().safeDrawingPadding()) {
        Cabeca(titulo, sai) { if (mudou) TextButton({ escopo.launch { val t = texto; withContext(Dispatchers.IO) { f.parentFile?.mkdirs(); f.writeText(t) }; guardado = t } }) { Text(stringResource(R.string.salvar), fontSize = 15.sp) } }
        HorizontalDivider()
        val i = imagem
        if (i != null) Image(i, titulo, Modifier.fillMaxSize().padding(12.dp))
        else if (ruim) Text(stringResource(R.string.nao_abre), Modifier.padding(20.dp), style = Corpo, color = cores.fraco)
        else if (guardado != null) Box(Modifier.fillMaxSize().verticalScroll(rememberScrollState()).padding(16.dp)) {
            if (texto.isEmpty() && dica.isNotEmpty()) Text(dica, style = Corpo, color = cores.fraco)
            BasicTextField(texto, { texto = it }, Modifier.fillMaxWidth().heightIn(min = 400.dp), textStyle = (if (dica.isEmpty()) Mono else Corpo).copy(color = cores.texto), cursorBrush = SolidColor(cores.azul), visualTransformation = pintor)
        }
    }
    if (saindo) Certeza(stringResource(R.string.sem_salvar), stringResource(R.string.descartar), { saindo = false }) { saindo = false; volta() }
}
