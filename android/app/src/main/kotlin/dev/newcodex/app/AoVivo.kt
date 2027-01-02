package dev.newcodex.app

import android.graphics.BitmapFactory
import androidx.compose.foundation.Image
import androidx.compose.foundation.background
import androidx.compose.foundation.clickable
import androidx.compose.foundation.layout.*
import androidx.compose.foundation.shape.RoundedCornerShape
import androidx.compose.material3.Text
import androidx.compose.runtime.*
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.draw.clip
import androidx.compose.ui.graphics.ImageBitmap
import androidx.compose.ui.graphics.asImageBitmap
import androidx.compose.ui.layout.ContentScale
import androidx.compose.ui.platform.LocalContext
import androidx.compose.ui.res.stringResource
import androidx.compose.ui.text.font.FontWeight
import androidx.compose.ui.unit.dp
import androidx.compose.ui.unit.sp
import androidx.lifecycle.Lifecycle
import androidx.lifecycle.compose.LocalLifecycleOwner
import androidx.lifecycle.repeatOnLifecycle
import kotlinx.coroutines.Dispatchers
import kotlinx.coroutines.delay
import kotlinx.coroutines.withContext

/** O que o agente faz na tela escondida, em miniatura, acima de onde se escreve. Uma tela que ninguém vê não pode trabalhar sem testemunha. */
@Composable fun AoVivo(m: Motor) { val c = LocalContext.current; val app = c.app; val dono = LocalLifecycleOwner.current; var pacote by remember(m) { mutableStateOf<String?>(null) }; var foto by remember(m) { mutableStateOf<ImageBitmap?>(null) }; var grande by remember(m) { mutableStateOf(false) }
    LaunchedEffect(m, m.trabalhando) { if (!m.trabalhando) { pacote = null; foto = null; grande = false; return@LaunchedEffect }
        dono.repeatOnLifecycle(Lifecycle.State.STARTED) { while (true) { val p = m.maosDele.noFundo; pacote = p; if (p != null) withContext(Dispatchers.IO) { m.maosDele.espia()?.let { BitmapFactory.decodeByteArray(it, 0, it.size)?.asImageBitmap() } }?.let { foto = it }; delay(1500) } } }
    Abre(pacote != null) { val p = pacote ?: return@Abre; val nome = remember(p) { app.telefone.nomeDe(p) }
        Row(Modifier.fillMaxWidth().padding(12.dp, 4.dp).clip(RoundedCornerShape(18.dp)).background(cores.caixa).clickable(onClickLabel = stringResource(R.string.sp_ver)) { grande = true }.padding(10.dp), Arrangement.spacedBy(12.dp), Alignment.CenterVertically) {
            Miniatura(foto, nome, Modifier.height(96.dp).widthIn(min = 44.dp)); Column(Modifier.weight(1f)) { Text(nome, fontSize = 16.sp, fontWeight = FontWeight.SemiBold); Text(stringResource(R.string.sp_vivo), fontSize = 14.sp, lineHeight = 20.sp, color = cores.fraco) } } }
    if (grande) pacote?.let { p -> val nome = remember(p) { app.telefone.nomeDe(p) }; FolhaViva({ grande = false }) { Column(Modifier.padding(20.dp, 0.dp, 20.dp, 16.dp), Arrangement.spacedBy(14.dp), Alignment.CenterHorizontally) {
        Text(nome, fontSize = 21.sp, fontWeight = FontWeight.SemiBold); Miniatura(foto, nome, Modifier.heightIn(max = 480.dp).weight(1f, false))
        Borda(stringResource(R.string.sp_traz), modifier = Modifier.fillMaxWidth()) { grande = false; c.packageManager.getLaunchIntentForPackage(p)?.let { c.startActivity(it) } }; Borda(stringResource(R.string.parar), modifier = Modifier.fillMaxWidth()) { grande = false; m.para() } } } } }
@Composable private fun Miniatura(b: ImageBitmap?, nome: String, modifier: Modifier) { if (b == null) Placa(nome) else Image(b, stringResource(R.string.sp_ver), modifier.clip(RoundedCornerShape(10.dp)), contentScale = ContentScale.Fit) }
