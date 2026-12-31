package dev.newcodex.app

import android.content.ClipData
import androidx.activity.compose.BackHandler
import androidx.compose.foundation.clickable
import androidx.compose.foundation.layout.*
import androidx.compose.foundation.lazy.LazyColumn
import androidx.compose.foundation.lazy.items
import androidx.compose.foundation.rememberScrollState
import androidx.compose.foundation.text.KeyboardOptions
import androidx.compose.foundation.text.selection.SelectionContainer
import androidx.compose.foundation.verticalScroll
import androidx.compose.material3.*
import androidx.compose.runtime.*
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.platform.LocalContext
import androidx.compose.ui.res.pluralStringResource
import androidx.compose.ui.res.stringResource
import androidx.compose.ui.text.font.FontWeight
import androidx.compose.ui.unit.dp
import androidx.compose.ui.unit.sp
import dev.newcodex.nucleo.*
import kotlinx.coroutines.CancellationException
import kotlinx.coroutines.Dispatchers
import kotlinx.coroutines.Job
import kotlinx.coroutines.NonCancellable
import kotlinx.coroutines.launch
import kotlinx.coroutines.withContext

/** Os agentes instalados no Linux: a conta de cada um, o que ela alcança, e o programa. O login fica sempre com ele. */
@Composable fun TelaAgentes(terminal: (String) -> Unit, linux: () -> Unit, volta: () -> Unit) {
    val app = LocalContext.current.app; val vez = app.linuxVez; val tem = remember(vez) { app.agentes(vez).map { it.id }.toSet() }; var aberto by remember { mutableStateOf<String?>(null) }; var tira by remember { mutableStateOf<Agente?>(null) }
    BackHandler { if (aberto != null) aberto = null else volta() }
    if (aberto == "opencode" && "opencode" in tem) { ContasOpenCode { aberto = null }; return }
    val fazendo = app.linuxFazendo; val temLinux = remember(vez) { app.linux.instalado }
    LaunchedEffect("codex" in tem) { if ("codex" in tem && app.codex == null) app.olhaCodex() }
    Column(Modifier.fillMaxSize().safeDrawingPadding()) { Cabeca(stringResource(R.string.agentes), volta); if (fazendo.isNotEmpty() || app.codexOcupado) LinearProgressIndicator(Modifier.fillMaxWidth()) else HorizontalDivider()
        Column(Modifier.verticalScroll(rememberScrollState()).padding(16.dp), Arrangement.spacedBy(8.dp)) {
            Text(stringResource(R.string.a_dica), Modifier.padding(horizontal = 4.dp), fontSize = 15.sp, lineHeight = 22.sp, color = cores.fraco)
            if (!temLinux) { Cheio(stringResource(R.string.linux_ligar), modifier = Modifier.fillMaxWidth(), aoTocar = linux); return@Column }
            if (app.linuxErro.isNotEmpty()) SelectionContainer { Text(app.linuxErro, style = Mono, color = cores.ruim) }
            for (a in Agente.TODOS.filter { app.linux.aceita(it) }) { val instalado = a.id in tem
                Cartao { Column(Modifier.padding(16.dp, 10.dp, 6.dp, 14.dp), Arrangement.spacedBy(10.dp)) {
                    Row(verticalAlignment = Alignment.CenterVertically) {
                        Column(Modifier.weight(1f)) { Text(a.nome, fontSize = 17.sp, fontWeight = FontWeight.SemiBold); Text(stringResource(when (a.id) { "claude" -> R.string.a_claude; "codex" -> R.string.a_codex; "opencode" -> R.string.a_opencode; else -> R.string.a_gemini }), fontSize = 14.sp, lineHeight = 20.sp, color = cores.fraco) }
                        if (fazendo == a.id) CircularProgressIndicator(Modifier.padding(12.dp).size(20.dp), strokeWidth = 2.dp)
                        else if (instalado) Cardapio(Icones.pontos, stringResource(R.string.arq_acoes)) { fecha -> Item(R.string.a_atualizar) { fecha(); app.instalaAgente(a) }; Item(R.string.a_tirar, ruim = true) { fecha(); tira = a } }
                    }
                    Column(Modifier.padding(end = 10.dp), Arrangement.spacedBy(10.dp)) {
                        if (!instalado) { Text(stringResource(R.string.agente_ocupa, a.mb), fontSize = 13.sp, color = cores.fraco); Borda(stringResource(R.string.instalar), fazendo.isEmpty(), Modifier.fillMaxWidth()) { app.instalaAgente(a) } }
                        else when (a.id) {
                            "codex" -> ContaCodex()
                            "opencode" -> { app.modelosDele["opencode"]?.size?.let { Text(pluralStringResource(R.plurals.a_modelos, it, it), fontSize = 14.sp, color = cores.fraco) }; Borda(stringResource(R.string.a_contas_dele), modifier = Modifier.fillMaxWidth()) { aberto = "opencode" } }
                            else -> a.entra?.let { e -> Borda(stringResource(R.string.agente_entrar), modifier = Modifier.fillMaxWidth()) { terminal(e) } }
                        }
                    }
                } }
            }
        }
    }
    tira?.let { a -> Certeza(stringResource(R.string.a_tirar_certeza, a.nome), stringResource(R.string.a_tirar), { tira = null }) { tira = null; app.tiraAgente(a) } }
}

/** O código aparece grande, e já copiado: do navegador, basta colar. */
@Composable private fun Codigo(url: String, dito: String, desiste: () -> Unit) { val c = LocalContext.current; val codigo = dito.substringAfterLast(": ", "").trim().takeIf { it.length in 4..24 && ' ' !in it }
    fun abre() { if (codigo != null) c.getSystemService(android.content.ClipboardManager::class.java).setPrimaryClip(ClipData.newPlainText("", codigo)); abreNoNavegador(c, url) }
    if (codigo != null) { Text(stringResource(R.string.a_codigo), fontSize = 15.sp, lineHeight = 22.sp); SelectionContainer { Text(codigo, style = Mono.copy(fontSize = 28.sp, lineHeight = 36.sp), fontWeight = FontWeight.SemiBold) } } else if (dito.isNotBlank()) Text(dito, fontSize = 15.sp, lineHeight = 22.sp)
    Cheio(stringResource(if (codigo != null) R.string.a_copia_abre else R.string.a_abre), modifier = Modifier.fillMaxWidth()) { abre() }
    Row(verticalAlignment = Alignment.CenterVertically) { CircularProgressIndicator(Modifier.size(16.dp), strokeWidth = 2.dp); Text(stringResource(R.string.esperando), Modifier.weight(1f).padding(start = 10.dp), fontSize = 14.sp, color = cores.fraco); Leve(stringResource(R.string.cancelar), desiste) }
}

@Composable private fun ContaCodex() { val app = LocalContext.current.app; val r = app.codex; val codigo = app.codexCodigo; val erro = app.codexErro
    if (codigo != null) { Codigo(codigo.first, codigo.second) { app.desisteDoCodex() }; return }
    if (r?.conta != null) {
        Row(verticalAlignment = Alignment.CenterVertically) { Icone(Icones.ok, cores.bom, 18.dp); Text(r.conta!!, Modifier.weight(1f).padding(start = 8.dp), fontSize = 15.sp, lineHeight = 21.sp); Leve(stringResource(R.string.sair)) { app.saiDoCodex() } }
        Text(pluralStringResource(R.plurals.a_modelos, r.modelos.size, r.modelos.size), fontSize = 14.sp, color = cores.fraco)
        for (j in app.cotaChatGpt?.valem().orEmpty()) Barra(j)
    } else if (app.codexOcupado) Text(stringResource(R.string.a_olhando), fontSize = 14.sp, color = cores.fraco)
    else { Cheio(stringResource(R.string.a_entrar_chatgpt), modifier = Modifier.fillMaxWidth()) { app.entraNoCodex() }; Text(stringResource(R.string.a_codigo_antes), fontSize = 13.sp, lineHeight = 18.sp, color = cores.fraco) }
    if (erro != null) Text(app.diz(erro), fontSize = 14.sp, lineHeight = 20.sp, color = cores.ruim)
}

/** As contas do OpenCode: planos de assinatura primeiro, e qualquer outro provedor pela busca. O servidor dele fica aberto só enquanto esta tela está à vista. */
@Composable private fun ContasOpenCode(volta: () -> Unit) {
    val app = LocalContext.current.app; val escopo = rememberCoroutineScope(); var contas by remember { mutableStateOf<ContasDoOpenCode?>(null) }; var lista by remember { mutableStateOf<List<ProvedorDele>?>(null) }; var erro by remember { mutableStateOf("") }; var busca by remember { mutableStateOf("") }; var entra by remember { mutableStateOf<ProvedorDele?>(null) }; var ocupado by remember { mutableStateOf(true) }
    suspend fun rele(c: ContasDoOpenCode) { val l = withContext(Dispatchers.Default) { c.provedores() }; lista = l; app.conheceModelos("opencode", l.flatMap { it.modelos }) }
    LaunchedEffect(Unit) { var c: ContasDoOpenCode? = null
        try { c = ContasDoOpenCode.abre(app.ambiente, withContext(Dispatchers.IO) { app.filesDir.resolve("projetos").apply { mkdirs() }.canonicalFile }); contas = c; rele(c); ocupado = false; kotlinx.coroutines.awaitCancellation() }
        catch (e: CancellationException) { throw e } catch (e: Exception) { erro = app.diz(e); ocupado = false }
        finally { contas = null; withContext(NonCancellable + Dispatchers.IO) { c?.close() } } }
    fun faz(oque: suspend (ContasDoOpenCode) -> Unit) { val c = contas ?: return; ocupado = true; erro = ""; escopo.launch { try { oque(c); rele(c); app.dormemOsParados() } catch (e: CancellationException) { throw e } catch (e: Exception) { erro = app.diz(e) } finally { ocupado = false } } }
    Column(Modifier.fillMaxSize().safeDrawingPadding()) { Cabeca(stringResource(R.string.a_contas_dele), volta); if (ocupado) LinearProgressIndicator(Modifier.fillMaxWidth()) else HorizontalDivider()
        val l = lista; val b = busca.trim().lowercase()
        LazyColumn(contentPadding = PaddingValues(16.dp, 12.dp, 16.dp, 32.dp), verticalArrangement = Arrangement.spacedBy(8.dp)) {
            if (erro.isNotEmpty()) item { Text(erro, fontSize = 14.sp, lineHeight = 20.sp, color = cores.ruim) }
            if (l == null) { if (ocupado) item { Text(stringResource(R.string.a_abrindo), fontSize = 15.sp, color = cores.fraco) }; return@LazyColumn }
            item { OutlinedTextField(busca, { busca = it }, Modifier.fillMaxWidth(), placeholder = { Text(stringResource(R.string.a_busca, l.size)) }, singleLine = true) }
            @Composable fun linha(p: ProvedorDele) = LinhaDoCartao(if (p.ligado && !p.gratis) Icones.ok else Icones.pessoa, p.nome, if (p.gratis) stringResource(R.string.a_gratis, p.modelos.size) else if (p.ligado) pluralStringResource(R.plurals.a_modelos, p.modelos.size, p.modelos.size) else SOBRE[p.id]?.let { stringResource(it) } ?: stringResource(if (p.jeitos.any { !it.porChave }) R.string.a_conta_ou_chave else R.string.a_chave), forte = p.ligado && !p.gratis) { entra = p }
            if (b.isNotEmpty()) { items(l.filter { b in it.nome.lowercase() || b in it.id }.take(40), key = { it.id }) { p -> Cartao { linha(p) } }; return@LazyColumn }
            val ligados = l.filter { it.ligado && !it.gratis }; if (ligados.isNotEmpty()) { item { Secao(R.string.a_ligadas) }; item { Cartao { ligados.forEachIndexed { i, p -> if (i > 0) Risca(); linha(p) } } } }
            val planos = ContasDoOpenCode.PLANOS.mapNotNull { id -> l.firstOrNull { it.id == id && (!it.ligado || it.gratis) } }
            item { Secao(R.string.a_planos) }; item { Cartao { planos.forEachIndexed { i, p -> if (i > 0) Risca(); linha(p) } } }
            item { Text(stringResource(R.string.a_guarda), Modifier.padding(4.dp, 8.dp), fontSize = 14.sp, lineHeight = 20.sp, color = cores.fraco) }
        }
    }
    entra?.let { p -> contas?.let { c -> Entrar(p, c, { entra = null }, { entra = null; faz { it.sai(p.id) } }) { entra = null; faz { } } } }
}
private val SOBRE = mapOf("openai" to R.string.a_s_openai, "opencode-go" to R.string.a_s_go, "github-copilot" to R.string.a_s_copilot, "xai" to R.string.a_s_xai, "zai-coding-plan" to R.string.a_s_plano, "kimi-code-plan-cn" to R.string.a_s_plano)

/** Entrar num provedor: por onde, o que ele pergunta antes, e a chave ou a autorização no navegador. */
@OptIn(ExperimentalMaterial3Api::class) @Composable private fun Entrar(p: ProvedorDele, c: ContasDoOpenCode, fecha: () -> Unit, sai: () -> Unit, pronto: () -> Unit) {
    val ctx = LocalContext.current; val app = ctx.app; val escopo = rememberCoroutineScope(); var jeito by remember { mutableStateOf(p.jeitos.singleOrNull()) }; val campos = remember { mutableStateMapOf<String, String>() }; var chave by remember { mutableStateOf("") }; var onde by remember { mutableStateOf<Autoriza?>(null) }; var codigo by remember { mutableStateOf("") }; var erro by remember { mutableStateOf("") }; var ocupado by remember { mutableStateOf(false) }; var tarefa by remember { mutableStateOf<Job?>(null) }
    fun tenta(faz: suspend () -> Unit) { erro = ""; ocupado = true; Trabalho.entrando = true; Trabalho.liga(app); tarefa = escopo.launch { try { faz(); pronto() } catch (e: CancellationException) { throw e } catch (e: Exception) { erro = app.diz(e); onde = null } finally { ocupado = false; Trabalho.acabouLogin(app) } } }
    ModalBottomSheet({ tarefa?.cancel(); fecha() }, sheetState = rememberModalBottomSheetState(skipPartiallyExpanded = true), containerColor = cores.fundo) { Column(Modifier.verticalScroll(rememberScrollState()).padding(20.dp, 0.dp, 20.dp, 24.dp).imePadding(), Arrangement.spacedBy(14.dp)) {
        Text(p.nome, fontSize = 20.sp, fontWeight = FontWeight.SemiBold)
        val j = jeito; val o = onde
        if (o != null) {
            if (!o.pedeCodigo) Codigo(o.url, o.instrucoes) { tarefa?.cancel(); onde = null; ocupado = false }
            else { if (o.instrucoes.isNotBlank()) Text(o.instrucoes, fontSize = 15.sp, lineHeight = 22.sp); Borda(stringResource(R.string.a_abre), modifier = Modifier.fillMaxWidth()) { abreNoNavegador(ctx, o.url) }
                OutlinedTextField(codigo, { codigo = it }, Modifier.fillMaxWidth(), label = { Text(stringResource(R.string.a_cole_codigo)) }, singleLine = true); Cheio(stringResource(R.string.concluir), codigo.isNotBlank() && !ocupado, Modifier.fillMaxWidth()) { tenta { c.conclui(p.id, j!!, codigo.trim()) } } }
        } else if (j == null) { Cartao { p.jeitos.forEachIndexed { i, x -> if (i > 0) Risca(); LinhaDoCartao(if (x.porChave) Icones.lapis else Icones.pessoa, x.nome) { jeito = x } } } }
        else {
            for (f in j.perguntas) if (f.quando == null || campos[f.quando!!.first] == f.quando!!.second) { if (f.opcoes.isNotEmpty()) { LaunchedEffect(f.chave) { if (campos[f.chave] == null) campos[f.chave] = f.opcoes[0].second }; Text(f.texto, fontSize = 15.sp); Row(horizontalArrangement = Arrangement.spacedBy(8.dp)) { for ((n, v) in f.opcoes) FilterChip(campos[f.chave] == v, { campos[f.chave] = v }, { Text(n) }) } } else OutlinedTextField(campos[f.chave].orEmpty(), { campos[f.chave] = it }, Modifier.fillMaxWidth(), label = { Text(f.texto) }, placeholder = { Text(f.dica) }, singleLine = true, keyboardOptions = KeyboardOptions(autoCorrectEnabled = false)) }
            val mais = j.perguntas.filter { f -> f.quando == null || campos[f.quando!!.first] == f.quando!!.second }.mapNotNull { f -> campos[f.chave]?.trim()?.takeIf { it.isNotEmpty() }?.let { f.chave to it } }.toMap()
            if (j.porChave) { @Suppress("DEPRECATION") OutlinedTextField(chave, { chave = it }, Modifier.fillMaxWidth(), label = { Text(stringResource(R.string.a_cole_chave)) }, singleLine = true, visualTransformation = androidx.compose.ui.text.input.PasswordVisualTransformation(), keyboardOptions = KeyboardOptions(autoCorrectEnabled = false, keyboardType = androidx.compose.ui.text.input.KeyboardType.Password))
                ONDE[p.id]?.let { u -> Leve(stringResource(R.string.a_pega_chave)) { abreNoNavegador(ctx, u) } }
                Cheio(stringResource(R.string.concluir), chave.isNotBlank() && !ocupado, Modifier.fillMaxWidth()) { tenta { c.guardaChave(p.id, chave.trim(), mais) } } }
            else Cheio(stringResource(if (ocupado) R.string.carregando else R.string.agente_entrar), !ocupado, Modifier.fillMaxWidth()) { tenta { val a = c.autoriza(p.id, j, mais); onde = a; if (a.pedeCodigo) kotlinx.coroutines.awaitCancellation() else c.conclui(p.id, j) } }
            if (p.jeitos.size > 1 && !ocupado) Leve(stringResource(R.string.a_outro_jeito)) { jeito = null }
        }
        if (erro.isNotEmpty()) Text(erro, fontSize = 14.sp, lineHeight = 20.sp, color = cores.ruim)
        if (p.ligado && !p.gratis && o == null) TextButton(sai) { Text(stringResource(R.string.sair), color = cores.ruim, fontSize = 15.sp) }
    } }
}
private val ONDE = mapOf("opencode" to "https://opencode.ai/console", "opencode-go" to "https://opencode.ai/console", "openai" to "https://platform.openai.com/api-keys", "xai" to "https://console.x.ai", "anthropic" to "https://platform.claude.com/settings/keys", "google" to "https://aistudio.google.com/apikey", "openrouter" to "https://openrouter.ai/settings/keys")
