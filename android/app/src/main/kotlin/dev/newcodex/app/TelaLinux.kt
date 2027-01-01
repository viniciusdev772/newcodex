package dev.newcodex.app

import android.content.Intent
import android.provider.Settings
import android.text.format.Formatter
import androidx.activity.compose.BackHandler
import androidx.compose.foundation.layout.*
import androidx.compose.foundation.lazy.LazyColumn
import androidx.compose.foundation.lazy.items
import androidx.compose.foundation.text.selection.SelectionContainer
import androidx.compose.material3.*
import androidx.compose.runtime.*
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.platform.LocalContext
import androidx.compose.ui.res.stringResource
import androidx.compose.ui.text.font.FontWeight
import androidx.compose.ui.unit.dp
import androidx.compose.ui.unit.sp
import dev.newcodex.nucleo.*
import kotlinx.coroutines.Dispatchers
import kotlinx.coroutines.withContext

/** Ligar o Linux e instalar o que se usa nele. */
@Composable fun TelaLinux(contas: () -> Unit, terminal: (String?) -> Unit, volta: () -> Unit) {
    val c = LocalContext.current; val app = c.app; val l = app.linux
    var certeza by remember { mutableStateOf(false) }
    val vez = app.linuxVez; val fazendo = app.linuxFazendo
    val pronto = remember(vez) { l.instalado }
    val tamanho by produceState(0L, vez, pronto) { if (pronto) value = withContext(Dispatchers.IO) { l.tamanho() } }
    BackHandler { volta() }
    Column(Modifier.fillMaxSize().safeDrawingPadding()) {
        Cabeca("Linux", volta) { if (pronto) TextButton({ terminal(null) }) { Text(stringResource(R.string.terminal), fontSize = 15.sp) } }
        if (fazendo.isNotEmpty()) { if (app.linuxQuanto in 1..99) LinearProgressIndicator({ app.linuxQuanto / 100f }, Modifier.fillMaxWidth()) else LinearProgressIndicator(Modifier.fillMaxWidth()) }
        LazyColumn(contentPadding = PaddingValues(vertical = 12.dp)) {
            item { Text(if (!l.servePara) stringResource(R.string.linux_nao) else if (pronto) stringResource(R.string.linux_ligado, Linux.VERSAO, Formatter.formatShortFileSize(c, tamanho)) else stringResource(R.string.linux_dica), Modifier.padding(20.dp, 4.dp), style = Corpo, color = cores.fraco) }
            if (!pronto && l.servePara) item { Cheio(stringResource(if (fazendo.isEmpty()) R.string.linux_ligar else R.string.carregando), fazendo.isEmpty(), Modifier.fillMaxWidth().padding(20.dp, 16.dp)) { app.ligaLinux() } }
            if (app.linuxErro.isNotEmpty()) item { SelectionContainer { Text(app.linuxErro, Modifier.padding(20.dp, 8.dp), style = Mono, color = cores.ruim) } }
            if (pronto) {
                // Cada agente com a conta dele: o login acontece no programa, pelo terminal, e o app não o vê.
                item { Text(stringResource(R.string.agentes), Modifier.padding(20.dp, 20.dp, 20.dp, 4.dp), fontSize = 17.sp, fontWeight = FontWeight.SemiBold); Text(stringResource(R.string.agentes_dica), Modifier.padding(20.dp, 0.dp, 20.dp, 4.dp), fontSize = 14.sp, lineHeight = 20.sp, color = cores.fraco) }
                items(Agente.TODOS.filter { l.aceita(it) }, key = { "a" + it.id }) { a -> val tem = remember(vez) { a.em(l) }
                    Row(Modifier.fillMaxWidth().heightIn(min = 56.dp).padding(start = 20.dp, end = 12.dp), verticalAlignment = Alignment.CenterVertically) {
                        Column(Modifier.weight(1f)) { Text(a.nome, fontSize = 16.sp); Text(if (tem) stringResource(R.string.agente_pronto) else stringResource(R.string.agente_ocupa, a.mb), fontSize = 13.sp, lineHeight = 18.sp, color = cores.fraco) }
                        val entra = a.entra
                        if (fazendo == a.id) CircularProgressIndicator(Modifier.padding(end = 12.dp).size(20.dp), strokeWidth = 2.dp) else if (!tem) TextButton({ app.instalaAgente(a) }, enabled = fazendo.isEmpty()) { Text(stringResource(R.string.instalar), fontSize = 15.sp) }
                        else if (a.temContas) TextButton(contas, enabled = fazendo.isEmpty()) { Text(stringResource(R.string.contas), fontSize = 15.sp) }
                        else if (entra != null) TextButton({ terminal(entra) }, enabled = fazendo.isEmpty()) { Text(stringResource(R.string.agente_entrar), fontSize = 15.sp) } else { Icone(Icones.ok, cores.bom, 20.dp); Spacer(Modifier.width(12.dp)) }
                    } }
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
