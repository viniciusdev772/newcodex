package dev.newcodex.app

import android.content.Context
import android.text.format.DateUtils
import androidx.activity.compose.BackHandler
import androidx.compose.foundation.background
import androidx.compose.foundation.layout.*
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
fun nomeDaJanela(c: Context, id: String): String = when (id) { "five_hour" -> c.getString(R.string.u_5h); "seven_day" -> c.getString(R.string.u_semana); else -> c.getString(R.string.u_semana_de, id) }
/** Hoje, só a hora; depois, também o dia. */
fun quandoVolta(c: Context, t: Long): String = DateUtils.formatDateTime(c, t, DateUtils.FORMAT_SHOW_TIME or if (DateUtils.isToday(t)) 0 else DateUtils.FORMAT_SHOW_WEEKDAY or DateUtils.FORMAT_SHOW_DATE or DateUtils.FORMAT_ABBREV_ALL or DateUtils.FORMAT_NO_YEAR)

@Composable fun Barra(j: Janela) { val c = LocalContext.current; val cor = if (j.usado >= 95) cores.ruim else if (j.usado >= 80) cores.numero else cores.azul
    Column(Modifier.fillMaxWidth(), Arrangement.spacedBy(8.dp)) {
        Row(verticalAlignment = Alignment.Bottom) { Text(nomeDaJanela(c, j.id), Modifier.weight(1f), fontSize = 16.sp); Text(por(j.usado), fontSize = 16.sp, fontWeight = FontWeight.SemiBold, color = if (j.usado >= 95) cores.ruim else cores.texto) }
        Box(Modifier.fillMaxWidth().height(8.dp).clip(CircleShape).background(cores.linha)) { Box(Modifier.fillMaxHeight().fillMaxWidth((j.usado / 100).toFloat().coerceIn(0f, 1f)).clip(CircleShape).background(cor)) }
        j.volta?.let { Text(stringResource(R.string.u_volta, quandoVolta(c, it)), fontSize = 14.sp, color = cores.fraco) }
    }
}

/** Quanto das assinaturas já foi: o que cada uma deixa um app saber, e nada estimado como se fosse medido. */
@Composable fun TelaUso(volta: () -> Unit) {
    val c = LocalContext.current; val app = c.app; val vez = app.linuxVez
    val temCodex = remember(vez) { app.agentes(vez).any { it.id == "codex" } }
    LaunchedEffect(vez) { app.mede(); if (temCodex && app.cotaChatGpt?.let { System.currentTimeMillis() - it.quando < 120_000 } != true) app.olhaCodex() }
    BackHandler { volta() }
    Column(Modifier.fillMaxSize().safeDrawingPadding()) { Cabeca(stringResource(R.string.u_titulo), volta) { if (app.temClaude || temCodex) TextButton({ app.mede(true); if (temCodex) app.olhaCodex() }, enabled = !app.medindo && !app.codexOcupado) { Text(stringResource(R.string.u_atualiza), fontSize = 15.sp) } }; if (app.medindo || app.codexOcupado) LinearProgressIndicator(Modifier.fillMaxWidth()) else HorizontalDivider()
        Column(Modifier.verticalScroll(rememberScrollState()).padding(16.dp), Arrangement.spacedBy(8.dp)) {
            val q = app.cota; val erro = app.cotaErro
            Text("Claude" + q?.plano?.let { " " + it.replaceFirstChar(Char::uppercase) }.orEmpty(), Modifier.padding(start = 4.dp, bottom = 2.dp), fontSize = 14.sp, fontWeight = FontWeight.Medium, color = cores.fraco)
            Cartao { Column(Modifier.padding(16.dp), Arrangement.spacedBy(18.dp)) {
                val l = q?.valem().orEmpty(); for (j in l) Barra(j)
                val dito = if (!app.temClaude) stringResource(R.string.u_sem_claude) else if (erro != null) stringResource(R.string.u_erro, app.diz(erro)) else if (app.medindo && l.isEmpty()) stringResource(R.string.u_perguntando) else if (l.isEmpty()) stringResource(R.string.u_sem_limites) else null
                if (dito != null) Text(dito, fontSize = 15.sp, lineHeight = 22.sp, color = if (erro != null && app.temClaude) cores.ruim else cores.fraco)
                if (l.isNotEmpty()) Text(stringResource(if (q!!.parcial) R.string.u_visto_parcial else R.string.u_visto, haQuanto(app, q.quando)), fontSize = 13.sp, lineHeight = 18.sp, color = cores.fraco)
            } }
            if (app.chatGpt.email != null || app.cotaChatGpt != null) { Text("ChatGPT", Modifier.padding(start = 4.dp, top = 12.dp, bottom = 2.dp), fontSize = 14.sp, fontWeight = FontWeight.Medium, color = cores.fraco)
                val (cinco, semana, limite) = remember { Triple(app.medidor.ultimas(5), app.medidor.ultimas(7 * 24), app.medidor.limite) }
                Cartao { Column(Modifier.padding(16.dp), Arrangement.spacedBy(14.dp)) {
                    if (limite != null && (limite == 0L || limite > System.currentTimeMillis())) Text(stringResource(R.string.u_acabou) + if (limite > 0) " " + stringResource(R.string.u_volta, quandoVolta(c, limite)) else "", fontSize = 15.sp, lineHeight = 22.sp, color = cores.ruim)
                    val pelo = app.cotaChatGpt; val l = pelo?.valem().orEmpty(); for (j in l) Barra(j)
                    if (l.isNotEmpty()) Text(stringResource(R.string.a_pelo_codex, haQuanto(app, pelo!!.quando)), fontSize = 13.sp, lineHeight = 18.sp, color = cores.fraco)
                    for ((t, x) in listOf(R.string.u_ult5 to cinco, R.string.u_ult7 to semana)) Row(verticalAlignment = Alignment.CenterVertically) { Text(stringResource(t), Modifier.weight(1f), fontSize = 16.sp); Column(horizontalAlignment = Alignment.End) { Text(stringResource(R.string.u_tokens, mil(x.tokens.coerceAtMost(Int.MAX_VALUE.toLong()).toInt())), fontSize = 16.sp, fontWeight = FontWeight.SemiBold); Text(pluralStringResource(R.plurals.u_chamadas, x.pedidos, x.pedidos), fontSize = 13.sp, color = cores.fraco) } }
                    Text(stringResource(if (l.isNotEmpty()) R.string.a_so_do_app else R.string.a_sem_codex), fontSize = 14.sp, lineHeight = 20.sp, color = cores.fraco)
                    Borda(stringResource(R.string.u_abre), modifier = Modifier.fillMaxWidth()) { abreNoNavegador(c, "https://chatgpt.com/settings/usage") }
                } }
            }
        }
    }
}
