package dev.newcodex.app

import androidx.compose.foundation.background
import androidx.compose.foundation.clickable
import androidx.compose.foundation.layout.*
import androidx.compose.foundation.rememberScrollState
import androidx.compose.foundation.shape.RoundedCornerShape
import androidx.compose.foundation.text.BasicTextField
import androidx.compose.foundation.text.KeyboardOptions
import androidx.compose.foundation.verticalScroll
import androidx.compose.material3.*
import androidx.compose.runtime.*
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.draw.clip
import androidx.compose.ui.graphics.Color
import androidx.compose.ui.graphics.SolidColor
import androidx.compose.ui.graphics.vector.ImageVector
import androidx.compose.ui.platform.LocalContext
import androidx.compose.ui.res.stringResource
import androidx.compose.ui.text.font.FontWeight
import androidx.compose.ui.text.input.ImeAction
import androidx.compose.ui.text.style.TextOverflow
import androidx.compose.ui.unit.dp
import androidx.compose.ui.unit.sp
import dev.newcodex.nucleo.Cota
import dev.newcodex.nucleo.Permissao
import dev.newcodex.nucleo.Teto
import kotlinx.coroutines.Dispatchers
import kotlinx.coroutines.withContext

/** Um campo de procurar: a lupa, o que se escreve e como limpar. */
@Composable fun Procura(texto: String, dica: String, modifier: Modifier = Modifier, fundo: Color = cores.caixa, busca: (() -> Unit)? = null, muda: (String) -> Unit) = Row(modifier.fillMaxWidth().clip(RoundedCornerShape(16.dp)).background(fundo).heightIn(min = 48.dp).padding(start = 14.dp), verticalAlignment = Alignment.CenterVertically) {
    Icone(Icones.lupa, cores.fraco, 20.dp)
    BasicTextField(texto, muda, Modifier.weight(1f).padding(horizontal = 12.dp), textStyle = Corpo.copy(color = cores.texto), singleLine = true, cursorBrush = SolidColor(cores.azul), keyboardOptions = KeyboardOptions(imeAction = ImeAction.Search), keyboardActions = androidx.compose.foundation.text.KeyboardActions { busca?.invoke(); defaultKeyboardAction(ImeAction.Done) }, decorationBox = { x -> Box(contentAlignment = Alignment.CenterStart) { if (texto.isEmpty()) Text(dica, style = Corpo, color = cores.fraco, maxLines = 1, overflow = TextOverflow.Ellipsis); x() } })
    if (texto.isNotEmpty()) IconButton({ muda("") }) { Icone(Icones.x, cores.fraco, 18.dp, stringResource(R.string.cancelar)) }
}

/** Uma linha dos ajustes. `ligado`: é uma chave. */
private class Opcao(val icone: ImageVector, val titulo: String, val dito: String, val fim: String = "", val ligado: Boolean? = null, val forte: Boolean = false, val faz: () -> Unit)
private class Grupo(val onde: Rota, val titulo: Int, val opcoes: List<Opcao>)

/**
 * O que é do app, e não de uma conversa. A primeira página tem o que se muda sempre e três assuntos; a busca acha qualquer linha de qualquer um deles,
 * pelo nome ou pelo que ela faz. Linha nova entra num `Grupo` e já aparece na página e na busca.
 */
@Composable fun TelaConfig(tela: Rota, vai: (Rota) -> Unit, volta: () -> Unit) {
    val c = LocalContext.current; val app = c.app; var limite by remember { mutableStateOf(false) }; var pinta by remember { mutableStateOf(false) }; var fala by remember { mutableStateOf(false) }; var busca by remember { mutableStateOf("") }
    val erros by produceState(0, app.errosVez) { value = withContext(Dispatchers.IO) { app.falhas.lista().size } }; val a = app.atualizacoes
    @Composable fun leva(i: ImageVector, t: Int, d: Int, para: Rota, fim: String = "") = Opcao(i, stringResource(t), stringResource(d), fim) { vai(para) }
    @Composable fun liga(i: ImageVector, t: Int, d: Int, sim: Boolean, muda: (Boolean) -> Unit) = Opcao(i, stringResource(t), stringResource(d), ligado = sim) { muda(!sim) }
    val todos = listOf(
        Grupo(Rota.CONFIG_AGENTE, R.string.v_orienta, listOf(leva(Icones.lapis, R.string.instrucoes, R.string.g_instrucoes_d, Rota.REGRAS), leva(Icones.estrela, R.string.saberes, R.string.g_saberes_d, Rota.SABERES), leva(Icones.escudo, R.string.x_regras, R.string.x_regras_d, Rota.TRAVAS), Opcao(Icones.barra, "Hooks", stringResource(R.string.x_hooks_d)) { vai(Rota.HOOKS) })),
        Grupo(Rota.CONFIG_AGENTE, R.string.x_trabalho, listOf(liga(Icones.balao, R.string.x_sugerir, R.string.x_sugerir_d, app.sugerir) { app.gosta(sugere = it) }, liga(Icones.livro, R.string.x_aprender, R.string.x_aprender_d, app.aprender) { app.gosta(aprende = it) }, liga(Icones.jogo, R.string.v_jogo, R.string.k_game, app.jogo) { app.joga(it) },
            Opcao(Icones.alvo, stringResource(R.string.x_teto), stringResource(R.string.x_teto_d), app.teto?.toString() ?: stringResource(R.string.x_sem_limite)) { limite = true }, Opcao(Icones.foto, stringResource(R.string.i_titulo), remember(app.imagensPor, app.codex, app.contas) { app.quemDesenha() }) { pinta = true })),
        Grupo(Rota.CONFIG_LIGA, R.string.v_programas, listOf(leva(Icones.computador, R.string.agentes, R.string.a_titulo_d, Rota.AGENTES), leva(Icones.chip, R.string.g_linux, R.string.g_linux_d, Rota.LINUX), leva(Icones.ramo, R.string.mcp, R.string.g_mcp_d, Rota.MCP))),
        Grupo(Rota.CONFIG_LIGA, R.string.v_celular, listOf(leva(Icones.mao, R.string.cel_titulo, R.string.cel_d, Rota.CELULAR), leva(Icones.celular, R.string.f_titulo, R.string.f_titulo_d, Rota.FUNDO))),
        Grupo(Rota.CONFIG_APP, R.string.v_aparencia, listOf(Opcao(Icones.balao, stringResource(R.string.ap_idioma), if (Idioma.escolhido(c) == null) stringResource(R.string.ap_do_celular) else "", Idioma.TODOS.toMap()[Idioma.atual(c)].orEmpty()) { fala = true }, liga(Icones.alvo, R.string.v_horas, R.string.k_timestamps, app.horas) { app.mostraHoras(it) }, liga(Icones.coracao, R.string.v_bichinho, R.string.k_buddy, app.bichinho) { app.chamaBichinho(it) }, leva(Icones.nota, R.string.mu_titulo, R.string.mu_d, Rota.MUSICA))),
        Grupo(Rota.CONFIG_APP, R.string.at_app, listOf(Opcao(Icones.recarrega, stringResource(R.string.at_titulo), a.nova?.let { stringResource(R.string.at_nova, it.nome) } ?: a.nome, forte = a.nova != null) { vai(Rota.ATUALIZA) }, leva(Icones.erro, R.string.er_titulo, R.string.er_titulo_d, Rota.ERROS, if (erros > 0) "$erros" else ""), Opcao(Icones.estrela, stringResource(R.string.ap_rever), stringResource(R.string.ap_rever_d)) { app.etapa = 0 })))
    @Composable fun lista(l: List<Opcao>) = Cartao { l.forEachIndexed { i, x -> if (i > 0) Risca(); if (x.ligado == null) LinhaDoCartao(x.icone, x.titulo, x.dito, x.fim, forte = x.forte, aoTocar = x.faz) else LinhaDeChave(x) } }
    Column(Modifier.fillMaxSize().safeDrawingPadding()) {
        Cabeca(stringResource(when (tela) { Rota.CONFIG_AGENTE -> R.string.v_agente; Rota.CONFIG_LIGA -> R.string.v_liga; Rota.CONFIG_APP -> R.string.v_app; else -> R.string.v_ajustes }), volta)
        Column(Modifier.verticalScroll(rememberScrollState()).padding(16.dp, 0.dp, 16.dp, 24.dp), Arrangement.spacedBy(8.dp)) {
            if (tela != Rota.CONFIG) { for (g in todos.filter { it.onde == tela }) { Secao(g.titulo); lista(g.opcoes) }; return@Column }
            Procura(busca, stringResource(R.string.v_busca)) { busca = it }
            val b = busca.trim(); if (b.isNotEmpty()) { val fixas = listOf(leva(Icones.pessoa, R.string.contas, R.string.g_contas_d, Rota.CONTAS), leva(Icones.alvo, R.string.u_titulo, R.string.u_titulo_d, Rota.USO))
                val l = (fixas + todos.flatMap { it.opcoes }).filter { it.titulo.contains(b, true) || it.dito.contains(b, true) }.sortedBy { !it.titulo.contains(b, true) }
                if (l.isEmpty()) Text(stringResource(R.string.arq_nada), Modifier.padding(8.dp, 16.dp), style = Corpo, color = cores.fraco) else lista(l); return@Column }
            QuantoFoi({ vai(Rota.USO) })
            Secao(R.string.v_sozinho); Segmentos(Permissao.entries, app.permissao, { stringResource(nomeCurto(it)) }, cor = if (app.permissao == Permissao.SEM_PERGUNTAS) cores.ruim else cores.azul, sobre = if (app.permissao == Permissao.SEM_PERGUNTAS) cores.fundo else cores.noAzul) { app.permite(it) }
            Text(stringResource(oQueFaz(app.permissao)), Modifier.padding(4.dp, 2.dp), fontSize = 14.sp, lineHeight = 20.sp, color = cores.fraco)
            Spacer(Modifier.height(4.dp))
            Assunto(0, Icones.pessoa, R.string.contas, stringResource(R.string.g_contas_d)) { vai(Rota.CONTAS) }
            for ((i, x) in listOf(Triple(Rota.CONFIG_AGENTE, Icones.chip, R.string.v_agente), Triple(Rota.CONFIG_LIGA, Icones.computador, R.string.v_liga), Triple(Rota.CONFIG_APP, Icones.celular, R.string.v_app)).withIndex()) Assunto(i + 1, x.second, x.third, todos.filter { it.onde == x.first }.flatMap { it.opcoes }.joinToString(", ") { it.titulo }, x.first == Rota.CONFIG_APP && a.nova != null) { vai(x.first) }
        }
    }
    if (pinta) QuemDesenha { pinta = false }
    if (fala) EscolheIdioma { fala = false }
    if (limite) Nomeia(stringResource(R.string.x_teto_como), app.teto?.toString() ?: "200k", { limite = false }) { t -> val v = Teto.le(t); if (v != null || t.trim() == "off" || t.trim() == "0") { app.limita(gasto = v); limite = false } }
}

@Composable private fun LinhaDeChave(x: Opcao) = Row(Modifier.fillMaxWidth().clickable(onClick = x.faz).heightIn(min = 64.dp).padding(16.dp, 10.dp, 14.dp, 10.dp), verticalAlignment = Alignment.CenterVertically) { Icone(x.icone, cores.fraco, 22.dp)
    Column(Modifier.weight(1f).padding(horizontal = 16.dp)) { Text(x.titulo, fontSize = 16.sp, lineHeight = 22.sp); Text(x.dito, fontSize = 14.sp, lineHeight = 19.sp, color = cores.fraco) }; Switch(x.ligado == true, { x.faz() }) }

/** Um assunto inteiro, com o que há dentro dele escrito embaixo. */
@Composable private fun Assunto(vez: Int, icone: ImageVector, titulo: Int, dentro: String, novo: Boolean = false, vai: () -> Unit) = Row(Modifier.fillMaxWidth().chega(vez = vez).aperta().clip(RoundedCornerShape(20.dp)).background(cores.caixa).clickable(onClick = vai).padding(16.dp), verticalAlignment = Alignment.CenterVertically) {
    Box(Modifier.size(44.dp).background(cores.azul.copy(alpha = 0.14f), RoundedCornerShape(14.dp)), Alignment.Center) { Icone(icone, cores.azul, 22.dp) }
    Column(Modifier.weight(1f).padding(horizontal = 14.dp)) { Row(verticalAlignment = Alignment.CenterVertically) { Text(stringResource(titulo), fontSize = 17.sp, lineHeight = 23.sp, fontWeight = FontWeight.SemiBold); if (novo) { Spacer(Modifier.width(8.dp)); Bolinha(cores.azul, stringResource(R.string.at_titulo)) } }; Text(dentro, Modifier.padding(top = 1.dp), fontSize = 14.sp, lineHeight = 19.sp, color = cores.fraco, maxLines = 2, overflow = TextOverflow.Ellipsis) }
    Icone(Icones.frente, cores.fraco, 18.dp)
}

/** Quanto das assinaturas já foi, num olhar. Só o que já se sabe: a tela de uso é que pergunta. */
@Composable private fun QuantoFoi(abre: () -> Unit) { val c = LocalContext.current; val app = c.app
    fun Cota?.agora() = this?.maior()?.let { it.usado to nomeDaJanela(c, it.id) }
    val l = listOfNotNull(app.cota.agora()?.let { "Claude" to it }, app.cotaChatGpt.agora()?.let { "ChatGPT" to it }) + app.contasDele.mapNotNull { (id, nome) -> app.limites[id]?.cota.agora()?.let { nome to it } }
    Column(Modifier.fillMaxWidth().aperta().clip(RoundedCornerShape(20.dp)).background(cores.caixa).clickable(onClick = abre).padding(16.dp), Arrangement.spacedBy(14.dp)) {
        Row(verticalAlignment = Alignment.CenterVertically) { Text(stringResource(R.string.u_titulo), Modifier.weight(1f), fontSize = 17.sp, fontWeight = FontWeight.SemiBold); Icone(Icones.frente, cores.fraco, 18.dp) }
        if (l.isEmpty()) Text(stringResource(R.string.u_titulo_d), fontSize = 14.sp, lineHeight = 20.sp, color = cores.fraco)
        else Row(Modifier.fillMaxWidth(), Arrangement.spacedBy(12.dp)) { for ((nome, x) in l.sortedByDescending { it.second.first }.take(3)) Column(Modifier.weight(1f), Arrangement.spacedBy(6.dp), Alignment.CenterHorizontally) { val cor = if (x.first >= 95) cores.ruim else if (x.first >= 80) cores.numero else cores.azul
            Aro((x.first / 100).toFloat(), cor, 64.dp, 6.dp) { Text(por(x.first), fontSize = 15.sp, fontWeight = FontWeight.SemiBold) }
            Text(nome, fontSize = 14.sp, lineHeight = 18.sp, fontWeight = FontWeight.Medium, maxLines = 1, overflow = TextOverflow.Ellipsis); Text(x.second, fontSize = 12.sp, lineHeight = 15.sp, color = cores.fraco, maxLines = 1, overflow = TextOverflow.Ellipsis) } }
    } }

@Composable private fun EscolheIdioma(fecha: () -> Unit) { val c = LocalContext.current; val agora = Idioma.escolhido(c)
    FolhaViva(fecha) { Column(Modifier.padding(16.dp, 0.dp, 16.dp, 20.dp), Arrangement.spacedBy(8.dp)) { Text(stringResource(R.string.ap_idioma), Modifier.padding(4.dp, 0.dp, 4.dp, 8.dp), fontSize = 20.sp, fontWeight = FontWeight.SemiBold)
        Cartao { (listOf(null to stringResource(R.string.ap_do_celular)) + Idioma.TODOS).forEachIndexed { i, (id, nome) -> if (i > 0) Risca(); LinhaDoCartao(Icones.balao, nome, seta = if (agora == id) Icones.ok else null) { fecha(); Idioma.usa(c, id) } } } } } }
fun nomeCurto(p: Permissao) = when (p) { Permissao.PERGUNTA -> R.string.n_pergunta; Permissao.AUTOMATICO -> R.string.n_auto; Permissao.SEM_PERGUNTAS -> R.string.n_livre }
