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
import androidx.compose.foundation.background
import androidx.compose.foundation.clickable
import androidx.compose.foundation.shape.RoundedCornerShape
import androidx.compose.ui.Modifier
import androidx.compose.ui.draw.clip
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
    val instalados = remember(vez) { app.agentes(vez) }; val livre = fazendo.isEmpty(); val quanto = if (app.linuxQuanto in 1..99) app.linuxQuanto / 100f else null
    Pagina("Linux", volta, !livre, quanto, pe = if (pronto) ({ Cheio(stringResource(R.string.d_abrir_terminal), modifier = Modifier.fillMaxWidth()) { terminal(null) } }) else if (l.servePara) ({ Cheio(stringResource(if (livre) R.string.linux_ligar else R.string.carregando), livre, Modifier.fillMaxWidth()) { app.ligaLinux() } }) else null) {
        item { if (pronto) Resumo(Icones.ok, "Alpine Linux ${Linux.VERSAO}", stringResource(R.string.d_linux_ligado, Formatter.formatShortFileSize(c, tamanho)), cores.bom)
            else if (!l.servePara) Resumo(Icones.erro, "Linux", stringResource(R.string.linux_nao), cores.numero) else Resumo(Icones.terminal, stringResource(R.string.d_linux_titulo), stringResource(R.string.linux_dica), quanto = if (livre) null else quanto ?: 0f) }
        if (app.linuxErro.isNotEmpty()) item { SelectionContainer { Caixa(app.linuxErro) } }
        if (!pronto && l.servePara) item { Cartao { for ((i, x) in listOf(Triple(Icones.terminal, R.string.d_linux_1, R.string.d_linux_1_d), Triple(Icones.computador, R.string.d_linux_2, R.string.d_linux_2_d), Triple(Icones.escudo, R.string.d_linux_3, R.string.d_linux_3_d)).withIndex()) { if (i > 0) Risca(); Linha({ Placa(x.first, cores.azul) }, stringResource(x.second), stringResource(x.third)) } } }
        if (pronto) {
            // Cada agente com a conta dele: entrar, atualizar e tirar ficam na tela deles.
            item { Cartao { Linha({ Placa(Icones.computador, cores.azul) }, stringResource(R.string.agentes), if (instalados.isEmpty()) stringResource(R.string.d_agentes_nenhum) else instalados.joinToString(", ") { it.nome }, aoTocar = contas) { Icone(Icones.frente, cores.fraco, 18.dp) } } }
            item { Parte(stringResource(R.string.linux_instalar)) }
            items(Linux.PACOTES.chunked(2), key = { it[0].id }) { par -> Row(Modifier.fillMaxWidth().height(IntrinsicSize.Min), Arrangement.spacedBy(10.dp)) { for (p in par) { val tem = remember(vez) { l.tem(p) }
                Column(Modifier.weight(1f).fillMaxHeight().aperta().clip(RoundedCornerShape(20.dp)).background(cores.caixa).clickable(livre && !tem) { app.instalaNoLinux(p) }.padding(16.dp), Arrangement.spacedBy(10.dp)) {
                    Row(Modifier.fillMaxWidth(), Arrangement.SpaceBetween, Alignment.CenterVertically) { Placa(p.nome, 40.dp, if (tem) cores.bom else cores.fraco); if (fazendo == p.id) Gira(20.dp) else if (tem) Icone(Icones.ok, cores.bom, 20.dp) else Icone(Icones.desce, if (livre) cores.azul else cores.linha, 20.dp) }
                    Column { Text(p.nome, fontSize = 15.sp, lineHeight = 20.sp, fontWeight = FontWeight.Medium); Text(stringResource(if (fazendo == p.id) R.string.carregando else if (tem) R.string.d_instalado else R.string.instalar), fontSize = 13.sp, lineHeight = 18.sp, color = if (tem) cores.bom else cores.fraco) } } }
                if (par.size == 1) Spacer(Modifier.weight(1f)) } }
            item { Nota(stringResource(R.string.linux_mais)) }
            // Acima de 32 processos o Android 12 em diante mata os comandos do app.
            if (android.os.Build.VERSION.SDK_INT >= 34) item { Cartao { LinhaDoCartao(Icones.celular, stringResource(R.string.abrir_dev)) { runCatching { c.startActivity(Intent(Settings.ACTION_APPLICATION_DEVELOPMENT_SETTINGS)) } }; Text(stringResource(R.string.linux_32), Modifier.padding(16.dp, 0.dp, 16.dp, 14.dp), fontSize = 14.sp, lineHeight = 20.sp, color = cores.fraco) } }
            item { TextButton({ certeza = true }, Modifier.fillMaxWidth().heightIn(min = 48.dp), enabled = livre) { Text(stringResource(R.string.linux_apagar), fontSize = 15.sp, color = cores.ruim) } }
        }
    }
    if (certeza) Certeza(stringResource(R.string.linux_certeza), stringResource(R.string.apagar), { certeza = false }) { certeza = false; app.apagaLinux() }
}
