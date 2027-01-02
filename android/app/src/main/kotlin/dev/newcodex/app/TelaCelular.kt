package dev.newcodex.app

import android.Manifest
import android.content.ComponentName
import android.content.Intent
import android.net.Uri
import android.provider.Settings
import androidx.activity.compose.rememberLauncherForActivityResult
import androidx.activity.result.contract.ActivityResultContracts
import androidx.compose.foundation.Image
import androidx.compose.foundation.layout.*
import androidx.compose.foundation.lazy.items
import androidx.compose.material3.Switch
import androidx.compose.runtime.*
import androidx.compose.ui.Modifier
import androidx.compose.ui.graphics.ImageBitmap
import androidx.compose.ui.graphics.asImageBitmap
import androidx.compose.ui.platform.LocalContext
import androidx.compose.ui.res.pluralStringResource
import androidx.compose.ui.res.stringResource
import androidx.compose.ui.unit.dp
import androidx.core.graphics.drawable.toBitmap
import androidx.lifecycle.Lifecycle
import androidx.lifecycle.compose.LocalLifecycleOwner
import androidx.lifecycle.repeatOnLifecycle
import kotlinx.coroutines.Dispatchers
import kotlinx.coroutines.withContext

/** O que o agente pode fazer nos outros apps: o que já vale, as chaves que a pessoa liga, e em quais apps. */
@Composable fun TelaCelular(volta: () -> Unit) { val c = LocalContext.current; val app = c.app; val t = app.telefone; val e = t.estado; val dono = LocalLifecycleOwner.current
    var contatos by remember { mutableStateOf(t.podeContatos) }; var busca by remember { mutableStateOf("") }; var explica by remember { mutableStateOf(false) }
    LaunchedEffect(Unit) { dono.repeatOnLifecycle(Lifecycle.State.RESUMED) { t.rele(); contatos = t.podeContatos } } // relê ao voltar das configurações do Android
    val pede = rememberLauncherForActivityResult(ActivityResultContracts.RequestPermission()) { contatos = it; if (!it) Fundo.abre(c, emptyList()) }
    val apps by produceState<List<Telefone.Instalado>?>(null) { value = withContext(Dispatchers.IO) { t.apps() } }
    @Composable fun chave(ok: Boolean, titulo: Int, dito: Int, vale: Boolean = true, faz: () -> Unit) = Linha({ Placa(if (ok) Icones.ok else Icones.mao, if (ok) cores.bom else if (vale) cores.azul else cores.fraco) }, stringResource(titulo), stringResource(dito), linhas = 4, aoTocar = if (vale) faz else null) { Selo(stringResource(if (ok) R.string.d_ligado else R.string.d_ligar), if (ok) cores.bom else if (vale) cores.azul else cores.fraco) }
    val livres = t.liberados.size
    Pagina(stringResource(R.string.cel_titulo), volta, t.quanto != null, t.quanto?.let { it / 100f }) {
        item { if (e.tela) Resumo(Icones.mao, if (livres == 0) stringResource(R.string.cel_escolha) else pluralStringResource(R.plurals.cel_usa, livres, livres), stringResource(R.string.cel_ligado_d), if (livres == 0) cores.numero else cores.bom) { Borda(stringResource(R.string.cel_desliga), modifier = Modifier.fillMaxWidth()) { t.desliga() } } else Resumo(Icones.mao, stringResource(R.string.cel_basico), stringResource(R.string.cel_basico_d)) }
        t.erro?.let { x -> item { Alerta(app.diz(x)) } }
        if (e.instalado && !e.meu) item { Alerta(stringResource(R.string.cel_falso)) }
        item { Parte(stringResource(R.string.cel_chaves)) }
        item { Cartao {
            chave(contatos, R.string.cel_contatos, R.string.cel_contatos_d) { if (!contatos) pede.launch(Manifest.permission.READ_CONTACTS) }; Risca()
            chave(e.meu, R.string.cel_ajudante, R.string.cel_ajudante_d) { if (!e.meu) explica = true }; Risca()
            chave(e.tela, R.string.cel_tela, R.string.cel_tela_d, e.meu) { Fundo.abre(c, listOf(Intent(Settings.ACTION_ACCESSIBILITY_SETTINGS))) }; Risca()
            chave(e.avisos, R.string.cel_avisos, R.string.cel_avisos_d, e.meu) { Fundo.abre(c, listOf(Intent("android.settings.NOTIFICATION_LISTENER_DETAIL_SETTINGS").putExtra("android.provider.extra.NOTIFICATION_LISTENER_COMPONENT_NAME", ComponentName(Telefone.AJUDANTE, "${Telefone.AJUDANTE}.Ouvidos").flattenToString()), Intent("android.settings.ACTION_NOTIFICATION_LISTENER_SETTINGS"))) }
        } }
        if (e.meu && !(e.tela && e.avisos)) item { Cartao { LinhaDoCartao(Icones.escudo, stringResource(R.string.cel_cinza), stringResource(R.string.cel_cinza_d)) { Fundo.abre(c, listOf(Intent(Settings.ACTION_APPLICATION_DETAILS_SETTINGS, Uri.parse("package:${Telefone.AJUDANTE}")))) }; androidx.compose.material3.Text(stringResource(R.string.cel_cinza_passos), Modifier.padding(16.dp, 0.dp, 16.dp, 14.dp), fontSize = androidx.compose.ui.unit.TextUnit(14f, androidx.compose.ui.unit.TextUnitType.Sp), color = cores.fraco) } }
        if (e.meu) { val l = apps.orEmpty().filter { busca.isBlank() || it.nome.contains(busca.trim(), true) }.sortedBy { it.pacote !in t.liberados }
            item { Parte(stringResource(R.string.cel_apps)) }; item { Nota(stringResource(R.string.cel_apps_d)) }
            item { Procura(busca, stringResource(R.string.cel_procura)) { busca = it } }
            items(l, key = { it.pacote }) { x -> Cartao { Linha({ IconeDoApp(x.pacote, x.nome) }, x.nome, x.pacote, linhas = 1, aoTocar = { t.libera(x.pacote, x.pacote !in t.liberados) }) { Switch(x.pacote in t.liberados, { t.libera(x.pacote, it) }) } } } }
        item { Alerta(stringResource(R.string.cel_cuidado), cores.numero) }
    }
    if (explica) Caixinha({ explica = false }, { androidx.compose.material3.TextButton({ explica = false; t.instala(c) }) { androidx.compose.material3.Text(stringResource(R.string.instalar)) } }, dismissButton = { androidx.compose.material3.TextButton({ explica = false }) { androidx.compose.material3.Text(stringResource(R.string.cancelar)) } }, title = { androidx.compose.material3.Text(stringResource(R.string.cel_ajudante)) }, text = { androidx.compose.material3.Text(stringResource(R.string.cel_ajudante_antes), style = Corpo) })
}
@Composable private fun IconeDoApp(pacote: String, nome: String) { val c = LocalContext.current; val b by produceState<ImageBitmap?>(null, pacote) { value = withContext(Dispatchers.IO) { runCatching { c.packageManager.getApplicationIcon(pacote).toBitmap(96, 96).asImageBitmap() }.getOrNull() } }; val x = b; if (x != null) Image(x, null, Modifier.size(44.dp)) else Placa(nome) }
