package dev.newcodex.app

import android.content.Context
import android.text.format.DateUtils
import androidx.activity.compose.BackHandler
import androidx.compose.foundation.background
import androidx.compose.foundation.layout.*
import androidx.compose.foundation.shape.RoundedCornerShape
import androidx.compose.ui.text.style.TextOverflow
import androidx.compose.foundation.rememberScrollState
import androidx.compose.foundation.shape.CircleShape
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

fun por(x: Double): String = java.text.NumberFormat.getPercentInstance().format(if (x > 99 && x < 100) 0.99 else x / 100) // 99,6% ainda não acabou
fun nomeDaJanela(c: Context, id: String): String = when (id) { "five_hour" -> c.getString(R.string.u_5h); "seven_day" -> c.getString(R.string.u_semana)
    "month" -> c.getString(R.string.l_mes); "day" -> c.getString(R.string.l_dia); "sessao" -> c.getString(R.string.l_sessao); "mcp" -> c.getString(R.string.l_mcp); "review" -> c.getString(R.string.l_revisao); "chat" -> "Chat"; "completions" -> c.getString(R.string.l_completar)
    "chave" -> c.getString(R.string.l_chave); "plano" -> c.getString(R.string.l_plano); "extra" -> c.getString(R.string.l_extra); "month_code" -> c.getString(R.string.l_mes_codigo); else -> if (" · " in id) id else c.getString(R.string.u_semana_de, id) }
/** Hoje, só a hora; depois, também o dia. */
fun quandoVolta(c: Context, t: Long): String = DateUtils.formatDateTime(c, t, DateUtils.FORMAT_SHOW_TIME or if (DateUtils.isToday(t)) 0 else DateUtils.FORMAT_SHOW_WEEKDAY or DateUtils.FORMAT_SHOW_DATE or DateUtils.FORMAT_ABBREV_ALL or DateUtils.FORMAT_NO_YEAR)

@Composable fun Barra(j: Janela) { val c = LocalContext.current; val cor = corDoUso(j.usado)
    Column(Modifier.fillMaxWidth(), Arrangement.spacedBy(8.dp)) {
        Row(verticalAlignment = Alignment.Bottom) { Text(nomeDaJanela(c, j.id), Modifier.weight(1f), fontSize = 16.sp); Text(por(j.usado), fontSize = 16.sp, fontWeight = FontWeight.SemiBold, color = if (j.usado >= 95) cores.ruim else cores.texto) }
        Medida((j.usado / 100).toFloat(), cor)
        listOfNotNull(j.detalhe, j.volta?.let { stringResource(R.string.u_volta, quandoVolta(c, it)) }).joinToString("  ·  ").let { if (it.isNotEmpty()) Text(it, fontSize = 14.sp, color = cores.fraco) }
        val r = remember(j) { j.ritmo() }; if (r != null) Row(Modifier.fillMaxWidth(), Arrangement.spacedBy(6.dp), Alignment.CenterVertically) { val aperta = r.acaba != null; Icone(if (aperta) Icones.erro else Icones.ok, if (aperta) cores.numero else cores.bom, 16.dp); Text(noRitmo(c, r), fontSize = 14.sp, lineHeight = 19.sp, color = if (aperta) cores.numero else cores.fraco) }
    }
}
@Composable fun corDoUso(x: Double) = if (x >= 95) cores.ruim else if (x >= 80) cores.numero else cores.azul
private fun noRitmo(c: Context, r: Janela.Ritmo): String = r.acaba?.let { c.getString(R.string.u_ritmo_acaba, quandoVolta(c, it)) } ?: c.getString(R.string.u_ritmo_chega, por(r.chega ?: 0.0))

/** Quanto das assinaturas já foi: o que cada uma deixa um app saber, e nada estimado como se fosse medido. */
@Composable fun TelaUso(contas: () -> Unit, volta: () -> Unit) {
    val c = LocalContext.current; val app = c.app; val vez = app.linuxVez
    val temCodex = remember(vez) { app.agentes(vez).any { it.id == "codex" } }
    LaunchedEffect(vez) { app.mede(); if (temCodex && app.cotaChatGpt?.let { System.currentTimeMillis() - it.quando < 120_000 } != true) app.olhaCodex(); if (app.contasDele.isEmpty()) app.olhaOpenCode() else app.olhaLimites() }
    val temOpenCode = remember(vez) { app.agentes(vez).any { it.id == "opencode" } }
    val ocupado = app.medindo || app.codexOcupado || app.limitesOcupado
    // A que está mais perto de acabar, em todas as contas: é o que se abre esta tela para saber.
    val pior = (listOf("Claude" to app.cota, "ChatGPT" to app.cotaChatGpt) + app.contasDele.map { (id, nome) -> nome to app.limites[id]?.cota }).mapNotNull { (nome, x) -> x?.maior()?.let { nome to it } }.maxByOrNull { it.second.usado }
    Pagina(stringResource(R.string.u_titulo), volta, ocupado, acoes = { if (app.temClaude || temCodex || temOpenCode) IconButton({ app.mede(true); if (temCodex) app.olhaCodex(); app.olhaLimites(forca = true) }, enabled = !ocupado) { Icone(Icones.recarrega, if (ocupado) cores.linha else cores.texto, dito = stringResource(R.string.u_atualiza)) } }) {
        if (pior != null) item { val (nome, x) = pior; val r = remember(x) { x.ritmo() }; Resumo(Icones.alvo, "$nome, ${nomeDaJanela(c, x.id)}", r?.let { noRitmo(c, it) } ?: x.volta?.let { stringResource(R.string.u_volta, quandoVolta(c, it)) }.orEmpty(), corDoUso(x.usado), (x.usado / 100).toFloat(), por(x.usado)) }
        item { val q = app.cota; val erro = app.cotaErro
            DaConta("Claude", q?.plano?.replaceFirstChar(Char::uppercase)) {
                val l = q?.valem().orEmpty(); for (j in l) Barra(j)
                val dito = if (!app.temClaude) stringResource(R.string.u_sem_claude) else if (erro != null) stringResource(R.string.u_erro, app.diz(erro)) else if (app.medindo && l.isEmpty()) stringResource(R.string.u_perguntando) else if (l.isEmpty()) stringResource(R.string.u_sem_limites) else null
                if (dito != null) Text(dito, fontSize = 15.sp, lineHeight = 22.sp, color = if (erro != null && app.temClaude) cores.ruim else cores.fraco)
                if (!app.temClaude) Borda(stringResource(R.string.agentes), modifier = Modifier.fillMaxWidth(), aoTocar = contas)
                if (l.isNotEmpty()) Text(stringResource(if (q!!.parcial) R.string.u_visto_parcial else R.string.u_visto, haQuanto(app, q.quando)), fontSize = 13.sp, lineHeight = 18.sp, color = cores.fraco)
            } }
        if (app.chatGpt.email != null || app.cotaChatGpt != null) item { val (cinco, semana, limite) = remember { Triple(app.medidor.ultimas(5), app.medidor.ultimas(7 * 24), app.medidor.limite) }
            DaConta("ChatGPT", app.chatGpt.email) {
                if (limite != null && (limite == 0L || limite > System.currentTimeMillis())) Text(stringResource(R.string.u_acabou) + if (limite > 0) " " + stringResource(R.string.u_volta, quandoVolta(c, limite)) else "", fontSize = 15.sp, lineHeight = 22.sp, color = cores.ruim)
                val pelo = app.cotaChatGpt; val l = pelo?.valem().orEmpty(); for (j in l) Barra(j)
                if (l.isNotEmpty()) Text(stringResource(R.string.a_pelo_codex, haQuanto(app, pelo!!.quando)), fontSize = 13.sp, lineHeight = 18.sp, color = cores.fraco)
                Row(Modifier.fillMaxWidth(), Arrangement.spacedBy(10.dp)) { for ((t, x) in listOf(R.string.u_ult5 to cinco, R.string.u_ult7 to semana)) Column(Modifier.weight(1f).clip(RoundedCornerShape(16.dp)).background(cores.fundo).padding(14.dp, 12.dp)) { Text(stringResource(t), fontSize = 13.sp, color = cores.fraco); Text(mil(x.tokens.coerceAtMost(Int.MAX_VALUE.toLong()).toInt()), fontSize = 20.sp, lineHeight = 27.sp, fontWeight = FontWeight.SemiBold); Text("tokens · " + pluralStringResource(R.plurals.u_chamadas, x.pedidos, x.pedidos), fontSize = 12.sp, lineHeight = 16.sp, color = cores.fraco) } }
                Text(stringResource(if (l.isNotEmpty()) R.string.a_so_do_app else R.string.a_sem_codex), fontSize = 14.sp, lineHeight = 20.sp, color = cores.fraco)
                Borda(stringResource(R.string.u_abre), modifier = Modifier.fillMaxWidth()) { abreNoNavegador(c, "https://chatgpt.com/settings/usage") }
            } }
        if (temOpenCode) item { Column(Modifier.fillMaxWidth(), Arrangement.spacedBy(10.dp)) { DoOpenCodeNaTela(contas) } }
    }
}
/** Uma assinatura: de quem é, o plano, e o que se sabe dela. */
@Composable private fun DaConta(nome: String, plano: String?, dentro: @Composable ColumnScope.() -> Unit) = Cartao { Column(Modifier.padding(16.dp), Arrangement.spacedBy(16.dp)) {
    Row(verticalAlignment = Alignment.CenterVertically) { Placa(nome, 40.dp); Text(nome, Modifier.weight(1f).padding(horizontal = 12.dp), fontSize = 18.sp, fontWeight = FontWeight.SemiBold, maxLines = 1, overflow = TextOverflow.Ellipsis); if (!plano.isNullOrEmpty()) Box(Modifier.widthIn(max = 170.dp)) { Selo(plano, cores.fraco) } }
    dentro() } }

/** As contas ligadas no OpenCode, a que está mais perto do fim primeiro. */
@Composable private fun ColumnScope.DoOpenCodeNaTela(contas: () -> Unit) { val c = LocalContext.current; val app = c.app
    Parte("OpenCode")
    app.limitesErro?.let { Text(stringResource(R.string.u_erro, app.diz(it)), Modifier.padding(4.dp), fontSize = 14.sp, lineHeight = 20.sp, color = cores.ruim) }
    if (app.contasDele.isEmpty()) Cartao { Column(Modifier.padding(16.dp), Arrangement.spacedBy(12.dp)) { Text(stringResource(R.string.l_sem_contas), fontSize = 15.sp, lineHeight = 22.sp, color = cores.fraco); Borda(stringResource(R.string.a_contas_dele), modifier = Modifier.fillMaxWidth(), aoTocar = contas) } }
    for ((id, nome) in app.contasDele.entries.sortedByDescending { app.limites[it.key]?.cota?.maior()?.usado ?: -1.0 }) key(id) { val l = app.limites[id]; val gasto = remember(app.limitesOcupado) { app.medidorDe(id)?.let { m -> listOf(R.string.u_ult5 to m.ultimas(5), R.string.u_ult7 to m.ultimas(7 * 24), R.string.l_ult30 to m.ultimas(30 * 24)) }.orEmpty().filter { it.second.pedidos > 0 } }
        DaConta(nome, l?.plano?.replace('_', ' ')) {
            for (j in l?.cota?.valem().orEmpty()) Barra(j)
            for (x in l?.saldos.orEmpty()) Dado(stringResource(SALDOS[x.tipo] ?: R.string.l_saldo), valor(x), false)
            l?.erro?.let { e -> Text(stringResource(ERROS[e] ?: R.string.l_outro, e), fontSize = 14.sp, lineHeight = 20.sp, color = if (e in setOf("login", "expirou")) cores.numero else cores.fraco) }
            if (l == null) Text(stringResource(if (app.limitesOcupado) R.string.l_perguntando else R.string.l_nada), fontSize = 14.sp, color = cores.fraco)
            if (gasto.isNotEmpty()) { HorizontalDivider(color = cores.linha); Text(stringResource(R.string.l_neste_app), fontSize = 13.sp, color = cores.fraco); for ((t, x) in gasto) Dado(stringResource(t), stringResource(R.string.u_tokens, mil(x.tokens.coerceAtMost(Int.MAX_VALUE.toLong()).toInt())) + if (x.dolares > 0) "  ·  " + valor(Saldo("", x.dolares, "USD")) else "", true) }
            if (l != null && (l.janelas.isNotEmpty() || l.saldos.isNotEmpty())) Text(stringResource(R.string.u_visto, haQuanto(app, l.quando)), fontSize = 13.sp, color = cores.fraco)
            SITES[id]?.let { u -> Leve(stringResource(R.string.l_site)) { abreNoNavegador(c, u) } }
        }
    }
    if (app.contasDele.isNotEmpty()) Text(stringResource(R.string.l_privado), Modifier.padding(4.dp, 6.dp), fontSize = 13.sp, lineHeight = 18.sp, color = cores.fraco)
}
@Composable private fun Dado(nome: String, valor: String, leve: Boolean) = Row(verticalAlignment = Alignment.CenterVertically) { Text(nome, Modifier.weight(1f), fontSize = if (leve) 14.sp else 16.sp, color = if (leve) cores.fraco else cores.texto); Text(valor, fontSize = if (leve) 14.sp else 16.sp, fontWeight = if (leve) FontWeight.Normal else FontWeight.SemiBold) }
private fun valor(x: Saldo): String { val n = java.text.NumberFormat.getNumberInstance().apply { minimumFractionDigits = if (x.moeda.isEmpty()) 0 else 2; maximumFractionDigits = if (x.moeda.isNotEmpty() && x.valor > 0 && x.valor < 0.01) 4 else 2 }.format(x.valor); return when (x.moeda) { "" -> n; "USD" -> "US$ $n"; "CNY" -> "¥ $n"; else -> "$n ${x.moeda}" } }
private val SALDOS = mapOf("saldo" to R.string.l_saldo, "creditos" to R.string.l_creditos, "reinicios" to R.string.l_reinicios, "creditos_usados" to R.string.l_creditos_usados, "pontos" to R.string.l_pontos, "plano" to R.string.l_plano, "gasto_dia" to R.string.l_gasto_dia, "gasto_semana" to R.string.l_gasto_semana, "gasto_mes" to R.string.l_gasto_mes)
private val ERROS = mapOf("sem_api" to R.string.l_sem_api, "login" to R.string.l_login, "expirou" to R.string.l_expirou, "sem_plano" to R.string.l_sem_plano, "sem_acesso" to R.string.l_sem_acesso, "rede" to R.string.l_rede, "cheio" to R.string.l_cheio)
private val SITES = mapOf("openai" to "https://chatgpt.com/settings/usage", "opencode-go" to "https://opencode.ai/console", "opencode" to "https://opencode.ai/console", "github-copilot" to "https://github.com/settings/copilot", "xai" to "https://grok.com", "zai-coding-plan" to "https://z.ai/manage-apikey/subscription", "kimi-code-plan-cn" to "https://www.kimi.com/code/console",
    "minimax-coding-plan" to "https://platform.minimax.io/user-center/payment/coding-plan", "deepseek" to "https://platform.deepseek.com/usage", "openrouter" to "https://openrouter.ai/settings/credits", "moonshotai" to "https://platform.moonshot.ai/console", "ollama-cloud" to "https://ollama.com/settings", "anthropic" to "https://platform.claude.com/settings/billing", "google" to "https://aistudio.google.com/usage", "poe" to "https://poe.com/settings", "vercel" to "https://vercel.com/dashboard/ai")
