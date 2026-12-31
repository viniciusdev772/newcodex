package dev.newcodex.app

import androidx.activity.compose.BackHandler
import androidx.compose.foundation.background
import androidx.compose.foundation.clickable
import androidx.compose.foundation.layout.*
import androidx.compose.foundation.lazy.LazyColumn
import androidx.compose.foundation.lazy.items
import androidx.compose.foundation.rememberScrollState
import androidx.compose.foundation.shape.RoundedCornerShape
import androidx.compose.foundation.verticalScroll
import androidx.compose.material3.*
import androidx.compose.runtime.*
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.draw.clip
import androidx.compose.ui.platform.LocalContext
import androidx.compose.ui.res.pluralStringResource
import androidx.compose.ui.res.stringResource
import androidx.compose.ui.text.font.FontWeight
import androidx.compose.ui.unit.dp
import androidx.compose.ui.unit.sp
import dev.newcodex.nucleo.*
import kotlinx.coroutines.CancellationException
import kotlinx.coroutines.Dispatchers
import kotlinx.coroutines.launch
import kotlinx.coroutines.withContext

private val QUANDO = linkedMapOf("PreToolUse" to R.string.h_antes, "PostToolUse" to R.string.h_depois, "Stop" to R.string.h_fim, "UserPromptSubmit" to R.string.h_pedido, "SessionStart" to R.string.h_comeco, "PreCompact" to R.string.h_compacta, "Notification" to R.string.h_chama, "SubagentStop" to R.string.h_sub, "SessionEnd" to R.string.h_adeus)
private class Pronto(val nome: Int, val evento: String, val filtro: String, val comando: String)
private const val ARQUIVO = "f=$(sed -n 's/.*\"file_path\":\"\\([^\"]*\\)\".*/\\1/p')"
private val PRONTOS = listOf(
    Pronto(R.string.h_p_formata, "PostToolUse", "Edit|Write", "$ARQUIVO; [ -x node_modules/.bin/prettier ] && node_modules/.bin/prettier --log-level warn --write \"\$f\" || true"),
    Pronto(R.string.h_p_testa, "Stop", "", "s=$(npm test 2>&1) || { echo \"\$s\" | tail -n 40 >&2; exit 2; }"),
    Pronto(R.string.h_p_main, "PreToolUse", "Edit|Write", "case \"$(sed 's/.*refs.heads.//' .git/HEAD 2>/dev/null)\" in main|master) echo 'Create a branch before changing files on the main one.' >&2; exit 2;; esac"),
    Pronto(R.string.h_p_lembra, "UserPromptSubmit", "", "[ -f LEMBRETE.md ] && cat LEMBRETE.md || true"))

/** Comandos da pessoa em pontos fixos do trabalho. Os que não são dela só rodam depois do sim, dado vendo o comando inteiro. */
@Composable fun TelaHooks(m: Motor, volta: () -> Unit) {
    val escopo = rememberCoroutineScope(); val app = LocalContext.current.app; val hs = m.hooks; var vez by remember { mutableIntStateOf(0) }; var novo by remember { mutableStateOf<Pronto?>(null) }; var visto by remember { mutableStateOf<Hooks.Corrida?>(null) }; var testando by remember { mutableStateOf("") }
    LaunchedEffect(Unit) { withContext(Dispatchers.IO) { hs.recarrega() }; vez++ }
    val l = remember(vez) { hs.lista }; val avisos = remember(vez) { hs.avisos }; val corridas = remember(vez) { hs.corridas.toList().reversed().take(30) }
    fun faz(t: () -> Unit) { escopo.launch { withContext(Dispatchers.IO) { t() }; vez++ } }
    fun porque(c: Hooks.Corrida) = c.dito?.let { app.emFrase(it.chave, it.args) } ?: c.motivo
    BackHandler { volta() }
    Column(Modifier.fillMaxSize().safeDrawingPadding()) { Cabeca("Hooks", volta) { Cardapio(Icones.mais, stringResource(R.string.h_novo)) { fecha -> for (p in PRONTOS) Item(p.nome) { fecha(); novo = Pronto(p.nome, p.evento, p.filtro, p.comando.replace("LEMBRETE.md", app.getString(R.string.e_arquivo_lembrete))) }; HorizontalDivider(); Item(R.string.h_do_zero) { fecha(); novo = Pronto(R.string.h_do_zero, "PreToolUse", "", "") } } }; HorizontalDivider()
        LazyColumn(contentPadding = PaddingValues(16.dp, 12.dp, 16.dp, 32.dp), verticalArrangement = Arrangement.spacedBy(8.dp)) {
            item { Text(stringResource(R.string.h_dica), Modifier.padding(horizontal = 4.dp), fontSize = 15.sp, lineHeight = 22.sp, color = cores.fraco) }
            items(avisos) { Text(stringResource(R.string.h_arquivo_ruim, it), fontSize = 14.sp, color = cores.ruim) }
            if (l.isEmpty()) item { Spacer(Modifier.height(8.dp)); Secao(R.string.h_ideias); Cartao { PRONTOS.forEachIndexed { i, p -> if (i > 0) Risca(); LinhaDoCartao(Icones.barra, stringResource(p.nome), stringResource(QUANDO.getValue(p.evento)), seta = Icones.mais) { novo = p } } } }
            items(l, key = { "${it.chave}${it.linha}" }) { h -> Cartao { Column(Modifier.padding(16.dp, 10.dp, 6.dp, 14.dp)) {
                Row(verticalAlignment = Alignment.CenterVertically) { Column(Modifier.weight(1f)) { Text(QUANDO[h.evento]?.let { stringResource(it) } ?: h.evento, fontSize = 16.sp, fontWeight = FontWeight.Medium); Text(listOfNotNull(h.evento + (h.filtro?.takeIf { it.isNotEmpty() }?.let { " ($it)" } ?: ""), stringResource(when (h.dono) { Hook.Dono.PESSOA -> R.string.h_seu; Hook.Dono.PROJETO -> R.string.h_do_projeto; else -> R.string.h_importado }, if (h.origem == "codex") "Codex" else "Claude Code")).joinToString(" · "), fontSize = 13.sp, lineHeight = 18.sp, color = cores.fraco) }
                    if (h.estado != Hook.Estado.INVALIDO) Switch(h.estado == Hook.Estado.LIGADO, { sim -> faz { hs.decide(listOf(h), sim) } })
                    Cardapio(Icones.pontos, stringResource(R.string.arq_acoes)) { fecha -> if (h.estado == Hook.Estado.LIGADO) Item(R.string.h_testar) { fecha(); testando = h.chave; escopo.launch { visto = hs.testa(h, app.pastaDe(m.projeto).canonicalFile); testando = ""; vez++ } }; if (h.dono == Hook.Dono.PESSOA) Item(R.string.apagar, ruim = true) { fecha(); faz { hs.tira(h) } } } }
                Box(Modifier.padding(top = 8.dp, end = 10.dp)) { Caixa(h.linha) }
                if (h.problema.isNotEmpty()) Text(app.emFrase(h.chaveDoProblema, emptyList()) ?: h.problema, Modifier.padding(top = 8.dp), fontSize = 14.sp, color = cores.ruim) else if (h.estado == Hook.Estado.PENDENTE || h.estado == Hook.Estado.OFERTA) Text(stringResource(R.string.h_leia), Modifier.padding(top = 8.dp, end = 10.dp), fontSize = 14.sp, lineHeight = 20.sp, color = cores.azul)
                if (testando == h.chave) LinearProgressIndicator(Modifier.fillMaxWidth().padding(top = 8.dp, end = 10.dp))
            } } }
            if (corridas.isNotEmpty()) item { Secao(R.string.h_ultimas); Cartao { corridas.forEachIndexed { i, c -> if (i > 0) Risca(); LinhaDoCartao(if (c.estado == "ok") Icones.ok else if (c.estado == "barrou") Icones.escudo else Icones.erro, "${c.hook.evento} · ${c.alvo}", porque(c).ifEmpty { c.hook.linha }, "${c.ms} ms", null) { visto = c } } } }
        }
    }
    novo?.let { p -> Novo(p, { novo = null }) { ev, filtro, cmd, barra -> novo = null; faz { hs.acrescenta(ev, filtro.ifBlank { null }, cmd, barra) } } }
    visto?.let { c -> AlertDialog({ visto = null }, { TextButton({ visto = null }) { Text(stringResource(R.string.fechar)) } }, title = { Text(stringResource(when (c.estado) { "ok" -> R.string.h_r_ok; "barrou" -> R.string.h_r_barrou; else -> R.string.h_r_falhou }), fontSize = 19.sp) }, text = { Column(Modifier.verticalScroll(rememberScrollState()), Arrangement.spacedBy(8.dp)) { Text("${c.codigo?.let { "exit code $it · " }.orEmpty()}${c.ms} ms", fontSize = 14.sp, color = cores.fraco); if (c.motivo.isNotEmpty()) Text(porque(c), fontSize = 15.sp); if (c.saida.isNotEmpty()) Caixa(c.saida) } }) }
}

@OptIn(ExperimentalMaterial3Api::class) @Composable private fun Novo(p: Pronto, fecha: () -> Unit, pronto: (String, String, String, Boolean) -> Unit) {
    var evento by remember { mutableStateOf(p.evento) }; var filtro by remember { mutableStateOf(p.filtro) }; var comando by remember { mutableStateOf(p.comando) }; var barra by remember { mutableStateOf(true) }; var lista by remember { mutableStateOf(false) }
    val vale = comando.isNotBlank() && runCatching { Hooks.casa(filtro, listOf("")) }.isSuccess; val deFerramenta = evento.endsWith("ToolUse")
    ModalBottomSheet(fecha, sheetState = rememberModalBottomSheetState(skipPartiallyExpanded = true), containerColor = cores.fundo) { Column(Modifier.verticalScroll(rememberScrollState()).padding(20.dp, 0.dp, 20.dp, 20.dp), Arrangement.spacedBy(12.dp)) {
        Text(stringResource(p.nome), fontSize = 20.sp, fontWeight = FontWeight.SemiBold)
        Box { Cartao { LinhaDoCartao(Icones.barra, stringResource(QUANDO.getValue(evento)), evento, seta = Icones.baixo) { lista = true } }; DropdownMenu(lista, { lista = false }, containerColor = cores.caixa) { for ((e, t) in QUANDO) Item(t, evento == e) { evento = e; lista = false } } }
        if (deFerramenta) OutlinedTextField(filtro, { filtro = it }, Modifier.fillMaxWidth(), label = { Text(stringResource(R.string.h_filtro)) }, placeholder = { Text("Bash|Edit|Write") }, singleLine = true, supportingText = { Text(stringResource(R.string.h_filtro_d)) })
        OutlinedTextField(comando, { comando = it }, Modifier.fillMaxWidth(), textStyle = Mono.copy(color = cores.texto), label = { Text(stringResource(R.string.comando)) }, minLines = 3, keyboardOptions = androidx.compose.foundation.text.KeyboardOptions(autoCorrectEnabled = false, capitalization = androidx.compose.ui.text.input.KeyboardCapitalization.None))
        Text(stringResource(R.string.h_como), fontSize = 14.sp, lineHeight = 20.sp, color = cores.fraco)
        if (evento == "PreToolUse") Cartao { Chave(R.string.h_segura, R.string.h_segura_d, barra) { barra = it } }
        Cheio(stringResource(R.string.salvar), vale, Modifier.fillMaxWidth()) { pronto(evento, if (deFerramenta) filtro else "", comando, barra) }
    } }
}

// ---------- regras ----------

@Composable private fun emPalavras(t: Trava) = when (t.tipo) { "edit" -> stringResource(R.string.r_editar, t.nomes()); "read" -> stringResource(R.string.r_ler, t.nomes()); "tool" -> stringResource(R.string.r_usar, t.nomes()); "command" -> stringResource(R.string.r_rodar, t.lista.joinToString(" ")); else -> stringResource(R.string.r_passar, t.lista[0]) }

/** Uma regra em palavras da pessoa vira uma trava que ela lê antes de valer. */
@Composable fun TelaTravas(m: Motor, volta: () -> Unit) {
    val app = LocalContext.current.app; val escopo = rememberCoroutineScope(); val r = m.regras; var vez by remember { mutableIntStateOf(0) }; var texto by remember { mutableStateOf("") }; var pensando by remember { mutableStateOf(false) }; var erro by remember { mutableStateOf("") }; var proposta by remember { mutableStateOf<Proposta?>(null) }; var emTodos by remember { mutableStateOf(m.projeto == NOVO) }
    LaunchedEffect(Unit) { try { withContext(Dispatchers.IO) { r.recarrega() } } catch (e: java.io.IOException) { erro = app.diz(e) }; vez++ }
    fun faz(t: () -> Unit) { escopo.launch { withContext(Dispatchers.IO) { runCatching(t) }.onFailure { erro = app.diz(it) }; vez++ } }
    val regras = remember(vez) { r.todas.filter { it.onde == "all" || it.onde == m.projeto } }
    BackHandler { volta() }
    Column(Modifier.fillMaxSize().safeDrawingPadding().imePadding()) { Cabeca(stringResource(R.string.x_regras), volta); HorizontalDivider()
        LazyColumn(contentPadding = PaddingValues(16.dp, 12.dp, 16.dp, 32.dp), verticalArrangement = Arrangement.spacedBy(10.dp)) {
            item { Text(stringResource(R.string.r_dica), Modifier.padding(horizontal = 4.dp), fontSize = 15.sp, lineHeight = 22.sp, color = cores.fraco) }
            item { OutlinedTextField(texto, { texto = it; proposta = null }, Modifier.fillMaxWidth(), label = { Text(stringResource(R.string.r_escreva)) }, placeholder = { Text(stringResource(R.string.r_exemplo)) }, minLines = 2) }
            val p = proposta
            if (p == null) item { Cheio(stringResource(if (pensando) R.string.r_pensando else R.string.r_criar), texto.isNotBlank() && !pensando && app.modelo?.agente == null && app.modelo != null, Modifier.fillMaxWidth()) { pensando = true; erro = ""; escopo.launch { try { proposta = m.propoeRegra(texto) } catch (e: CancellationException) { throw e } catch (e: Exception) { erro = app.getString(R.string.r_nao_deu, if (e is kotlinx.serialization.SerializationException) app.getString(R.string.e_resposta_formato) else app.diz(e)) } finally { pensando = false } } } }
            else item { Cartao { Column(Modifier.padding(16.dp), Arrangement.spacedBy(10.dp)) {
                Text(stringResource(if (p.travas.isEmpty()) R.string.r_nao_trava else R.string.r_vai_valer), fontSize = 16.sp, lineHeight = 22.sp, fontWeight = FontWeight.Medium); for (t in p.travas) Text("• " + emPalavras(t), fontSize = 15.sp, lineHeight = 21.sp); if (p.pergunta && p.travas.isNotEmpty()) Text(stringResource(R.string.r_pergunta), fontSize = 14.sp, color = cores.fraco); if (p.fora.isNotEmpty()) Text(p.fora, fontSize = 14.sp, lineHeight = 20.sp, color = cores.fraco)
                if (p.travas.isNotEmpty()) { Row(Modifier.fillMaxWidth().clickable { emTodos = !emTodos }.heightIn(min = 44.dp), verticalAlignment = Alignment.CenterVertically) { Text(stringResource(R.string.r_em_todos), Modifier.weight(1f), fontSize = 15.sp); Switch(emTodos, { emTodos = it }) }; Cheio(stringResource(R.string.r_ligar), true, Modifier.fillMaxWidth()) { val t = texto; faz { r.guarda(t, emTodos, p) }; texto = ""; proposta = null } }
                else Cheio(stringResource(R.string.r_instrucoes), true, Modifier.fillMaxWidth()) { val t = texto; faz { r.poeNasInstrucoes(t) }; texto = ""; proposta = null }
                Leve(stringResource(R.string.cancelar)) { proposta = null }
            } } }
            if (erro.isNotEmpty()) item { Text(erro, fontSize = 14.sp, color = cores.ruim) }
            items(regras, key = { it.id }) { x -> Cartao { Column(Modifier.padding(16.dp, 10.dp, 6.dp, 14.dp)) {
                Row(verticalAlignment = Alignment.CenterVertically) { Text(x.texto, Modifier.weight(1f), fontSize = 16.sp, lineHeight = 22.sp, fontWeight = FontWeight.Medium); Switch(x.ligada, { sim -> faz { r.liga(x.id, sim) } }); Cardapio(Icones.pontos, stringResource(R.string.arq_acoes)) { fecha -> Item(R.string.apagar, ruim = true) { fecha(); faz { r.apaga(x.id) } } } }
                for (t in x.travas) Text("• " + emPalavras(t), Modifier.padding(end = 10.dp, top = 4.dp), fontSize = 14.sp, lineHeight = 20.sp, color = cores.fraco)
                Text(listOfNotNull(stringResource(if (x.onde == "all") R.string.todos_projetos else R.string.r_neste), if (x.pergunta) stringResource(R.string.r_pergunta) else null, if (x.vezes > 0) pluralStringResource(R.plurals.r_vezes, x.vezes, x.vezes) else null).joinToString(" · "), Modifier.padding(top = 6.dp), fontSize = 13.sp, color = cores.fraco)
            } } }
        }
    }
}
