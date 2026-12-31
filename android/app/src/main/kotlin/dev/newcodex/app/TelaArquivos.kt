package dev.newcodex.app

import android.graphics.BitmapFactory
import androidx.activity.compose.BackHandler
import androidx.compose.foundation.Image
import androidx.compose.foundation.clickable
import androidx.compose.foundation.layout.*
import androidx.compose.foundation.lazy.LazyColumn
import androidx.compose.foundation.lazy.items
import androidx.compose.foundation.rememberScrollState
import androidx.compose.foundation.text.BasicTextField
import androidx.compose.foundation.verticalScroll
import androidx.compose.material3.*
import androidx.compose.runtime.*
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.graphics.SolidColor
import androidx.compose.ui.graphics.asImageBitmap
import androidx.compose.ui.platform.LocalContext
import androidx.compose.ui.res.stringResource
import androidx.compose.ui.text.font.FontWeight
import androidx.compose.ui.text.style.TextOverflow
import androidx.compose.ui.unit.dp
import androidx.compose.ui.unit.sp
import java.io.File
import kotlinx.coroutines.Dispatchers
import kotlinx.coroutines.launch
import kotlinx.coroutines.withContext

/** Os arquivos do projeto: ver e mudar à mão. O agente percebe o que mudou por fora antes de escrever por cima. */
/** `inicio`: aberta por um caminho citado na conversa; voltar dele volta para ela. */
@Composable fun TelaArquivos(pasta: File, inicio: File? = null, volta: () -> Unit) {
    val raiz = remember(pasta) { pasta.canonicalFile }; var onde by remember { mutableStateOf(inicio ?: raiz) }
    var sobe: () -> Unit = { if (onde == raiz) volta() else onde = onde.parentFile!! }
    if (onde.isFile) { TelaTexto(onde, onde.relativeTo(raiz).path) { if (onde == inicio) volta() else onde = onde.parentFile!! }; return }
    BackHandler { sobe() }
    val itens by produceState<List<File>?>(null, onde) { value = withContext(Dispatchers.IO) { onde.listFiles().orEmpty().filter { it.name != ".git" }.sortedWith(compareBy({ !it.isDirectory }, { it.name.lowercase() })) } }
    Column(Modifier.fillMaxSize().safeDrawingPadding()) {
        Cabeca(if (onde == raiz) stringResource(R.string.arquivos) else onde.relativeTo(raiz).path, sobe)
        val l = itens
        if (l?.isEmpty() == true) Text(stringResource(R.string.pasta_vazia), Modifier.padding(20.dp), style = Corpo, color = cores.fraco)
        LazyColumn { items(l.orEmpty(), key = { it.path }) { f ->
            Row(Modifier.fillMaxWidth().clickable { onde = f }.heightIn(min = 52.dp).padding(horizontal = 20.dp), verticalAlignment = Alignment.CenterVertically) {
                Text(f.name + if (f.isDirectory) "/" else "", Modifier.weight(1f), fontSize = 16.sp, fontWeight = if (f.isDirectory) FontWeight.Medium else FontWeight.Normal, maxLines = 1, overflow = TextOverflow.MiddleEllipsis)
                if (f.isFile) Text(android.text.format.Formatter.formatShortFileSize(LocalContext.current, f.length()), fontSize = 13.sp, color = cores.fraco)
            }
        } }
    }
}

@Composable fun Cabeca(titulo: String, volta: () -> Unit, fim: @Composable () -> Unit = {}) = Row(Modifier.fillMaxWidth().height(64.dp).padding(horizontal = 8.dp), verticalAlignment = Alignment.CenterVertically) {
    IconButton(volta) { Icone(Icones.volta, dito = stringResource(R.string.voltar)) }
    Text(titulo, Modifier.weight(1f).padding(start = 4.dp), fontSize = 17.sp, fontWeight = FontWeight.SemiBold, maxLines = 1, overflow = TextOverflow.StartEllipsis)
    fim()
}

/** Um arquivo de texto aberto para mudar. `dica` aparece quando ele está vazio. */
@Composable fun TelaTexto(f: File, titulo: String, dica: String = "", volta: () -> Unit) {
    val escopo = rememberCoroutineScope()
    var guardado by remember(f) { mutableStateOf<String?>(null) }; var texto by remember(f) { mutableStateOf("") }; var ruim by remember(f) { mutableStateOf(false) }; var saindo by remember { mutableStateOf(false) }
    val imagem by produceState<androidx.compose.ui.graphics.ImageBitmap?>(null, f) { value = withContext(Dispatchers.IO) { if (f.extension.lowercase() in listOf("png", "jpg", "jpeg", "webp", "gif")) runCatching { BitmapFactory.decodeFile(f.path, BitmapFactory.Options().apply { inJustDecodeBounds = true; BitmapFactory.decodeFile(f.path, this); inSampleSize = maxOf(1, maxOf(outWidth, outHeight) / 1600); inJustDecodeBounds = false })?.asImageBitmap() }.getOrNull() else null } }
    LaunchedEffect(f) { val t = withContext(Dispatchers.IO) { if (!f.exists()) "" else if (f.length() > 300_000) null else runCatching { f.readBytes().also { require(it.none { b -> b == 0.toByte() }) }.decodeToString(throwOnInvalidSequence = true) }.getOrNull() }; if (t == null) ruim = true else { texto = t; guardado = t } }
    val mudou = guardado != null && texto != guardado
    val sai = { if (mudou) saindo = true else volta() }
    BackHandler { sai() }
    Column(Modifier.fillMaxSize().safeDrawingPadding()) {
        Cabeca(titulo, sai) { if (mudou) TextButton({ escopo.launch { val t = texto; withContext(Dispatchers.IO) { f.parentFile?.mkdirs(); f.writeText(t) }; guardado = t } }) { Text(stringResource(R.string.salvar), fontSize = 15.sp) } }
        HorizontalDivider()
        val i = imagem
        if (i != null) Image(i, titulo, Modifier.fillMaxSize().padding(12.dp))
        else if (ruim) Text(stringResource(R.string.nao_abre), Modifier.padding(20.dp), style = Corpo, color = cores.fraco)
        else if (guardado != null) Box(Modifier.fillMaxSize().verticalScroll(rememberScrollState()).padding(16.dp)) {
            if (texto.isEmpty() && dica.isNotEmpty()) Text(dica, style = Corpo, color = cores.fraco)
            BasicTextField(texto, { texto = it }, Modifier.fillMaxWidth().heightIn(min = 400.dp), textStyle = (if (dica.isEmpty()) Mono else Corpo).copy(color = cores.texto), cursorBrush = SolidColor(cores.azul))
        }
    }
    if (saindo) Certeza(stringResource(R.string.sem_salvar), stringResource(R.string.descartar), { saindo = false }) { saindo = false; volta() }
}
