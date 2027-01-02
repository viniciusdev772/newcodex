package dev.newcodex.app

import android.content.Intent
import androidx.compose.foundation.background
import androidx.compose.foundation.clickable
import androidx.compose.foundation.layout.*
import androidx.compose.foundation.rememberScrollState
import androidx.compose.foundation.shape.RoundedCornerShape
import androidx.compose.foundation.verticalScroll
import androidx.compose.material3.Text
import androidx.compose.runtime.*
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.draw.clip
import androidx.compose.ui.graphics.Color
import androidx.compose.ui.graphics.vector.ImageVector
import androidx.compose.ui.platform.LocalContext
import androidx.compose.ui.res.pluralStringResource
import androidx.compose.ui.res.stringResource
import androidx.compose.ui.text.font.FontWeight
import androidx.compose.ui.text.style.TextOverflow
import androidx.compose.ui.unit.dp
import androidx.compose.ui.unit.sp
import dev.newcodex.nucleo.EstadoMcp
import kotlinx.coroutines.Dispatchers
import kotlinx.coroutines.launch
import kotlinx.coroutines.withContext

/** As ferramentas do projeto com o estado de cada uma, e o que dá para fazer com a conversa. Substitui o menu de três pontos, que escondia tudo isso numa lista. */
@Composable fun FolhaDoProjeto(m: Motor, vai: (Rota) -> Unit, arquivos: () -> Unit, contexto: () -> Unit, fecha: () -> Unit) {
    val c = LocalContext.current; val app = c.app; var nomeia by remember { mutableStateOf(false) }; val dita = m.blocos.isNotEmpty(); val titulo = tituloDe(m); val pronto = m.projeto != NOVO
    fun sai(faz: () -> Unit) { fecha(); faz() }
    FolhaViva(fecha) { Column(Modifier.verticalScroll(rememberScrollState()).padding(16.dp, 0.dp, 16.dp, 16.dp), Arrangement.spacedBy(10.dp)) {
        Column(Modifier.padding(4.dp, 0.dp, 4.dp, 4.dp)) { Text(app.nomeDe(m.projeto), fontSize = 22.sp, lineHeight = 28.sp, fontWeight = FontWeight.SemiBold, maxLines = 1, overflow = TextOverflow.Ellipsis)
            val gasto = if (m.dolares > 0) stringResource(R.string.gasto, String.format(java.util.Locale.getDefault(), if (m.dolares < 0.01) "%.4f" else "%.2f", m.dolares)) else null; val linha = listOfNotNull(m.ramo, gasto).joinToString(" · "); if (linha.isNotEmpty()) Text(linha, fontSize = 14.sp, lineHeight = 20.sp, color = cores.fraco) }
        if (pronto) { val n = m.mudancas.size; val onde = m.locais.firstOrNull(); val abas = m.terminal.abas.count { it.viva }; val mcp = remember(app.mcpEstado, app.mcpVez) { m.mcp.retratos }; val ligados = mcp.count { it.estado == EstadoMcp.LIGADO || it.estado == EstadoMcp.DORMINDO }
            Dupla(0, { Ladrilho(Icones.play, stringResource(R.string.v_ver), if (onde != null) Ver.curto(onde) else if (m.servidor.rodando) stringResource(R.string.b_subindo) else stringResource(R.string.v_ver_d), onde != null, it) { sai { Ver.abre(c, m) } } },
                { Ladrilho(Icones.lupa, stringResource(R.string.v_mudancas), if (n > 0) "${pluralStringResource(R.plurals.mudados, n, n)}\n+${m.mudancas.sumOf { x -> x.mais }} −${m.mudancas.sumOf { x -> x.menos }}" else stringResource(R.string.sem_mudancas), n > 0, it) { sai { vai(Rota.REVISAR) } } })
            Dupla(1, { Ladrilho(Icones.pasta, stringResource(R.string.arquivos), stringResource(R.string.v_arquivos_d), false, it) { sai(arquivos) } },
                { Ladrilho(Icones.ramo, stringResource(R.string.git_github), m.ramo ?: stringResource(R.string.v_sem_git), false, it) { sai { vai(Rota.GITHUB) } } })
            Dupla(2, { Ladrilho(Icones.terminal, stringResource(R.string.terminal), if (abas > 0) pluralStringResource(R.plurals.n_rodando, abas, abas) else stringResource(R.string.v_terminal_d), abas > 0, it) { sai { vai(Rota.TERMINAL) } } },
                { Ladrilho(Icones.chip, "MCP", if (mcp.isEmpty()) stringResource(R.string.v_mcp_d) else pluralStringResource(R.plurals.v_ligados, ligados, ligados), ligados > 0, it) { sai { vai(Rota.MCP) } } })
        }
        if (dita) { Secao(R.string.v_esta); Cartao { LinhaDoCartao(Icones.alvo, stringResource(R.string.x_contexto), stringResource(R.string.x_c_context)) { sai(contexto) }; Risca()
            LinhaDoCartao(Icones.clipe, stringResource(R.string.x_copiar_resposta), seta = null) { sai { copia(c, m) } }; Risca(); LinhaDoCartao(Icones.sobe, stringResource(R.string.x_exportar), seta = null) { sai { leva(c, m) } }; Risca(); LinhaDoCartao(Icones.lapis, stringResource(R.string.g_renomear), seta = null) { nomeia = true } } }
        if (pronto) { Secao(R.string.v_projeto); Cartao { LinhaDoCartao(Icones.estrela, stringResource(R.string.saberes), stringResource(R.string.g_saberes_d)) { sai { vai(Rota.SABERES) } }; Risca(); LinhaDoCartao(Icones.escudo, stringResource(R.string.x_regras), stringResource(R.string.x_regras_d)) { sai { vai(Rota.TRAVAS) } }; Risca()
            LinhaDoCartao(Icones.pasta, stringResource(R.string.exportar), seta = null) { sai { app.escopo.launch { exporta(app, m.projeto)?.let { c.startActivity(Intent.createChooser(it, null)) } } } } } }
    } }
    if (nomeia) Nomeia(stringResource(R.string.g_renomear), titulo.orEmpty(), { nomeia = false }) { n -> nomeia = false; app.escopo.launch { withContext(Dispatchers.IO) { app.estante.renomeia(m.projeto, m.conversa, n) }; app.mudouLista() } }
}
@Composable private fun Dupla(vez: Int, um: @Composable (Modifier) -> Unit, outro: @Composable (Modifier) -> Unit) = Row(Modifier.fillMaxWidth().height(IntrinsicSize.Min).chega(vez = vez + 1), Arrangement.spacedBy(10.dp)) { um(Modifier.weight(1f).fillMaxHeight()); outro(Modifier.weight(1f).fillMaxHeight()) }
/** Uma ferramenta, com o que se passa nela agora. `viva`: há algo lá para ver. */
@Composable private fun Ladrilho(icone: ImageVector, titulo: String, dito: String, viva: Boolean, modifier: Modifier, abre: () -> Unit) { val cor: Color = if (viva) cores.azul else cores.fraco
    Column(modifier.aperta().clip(RoundedCornerShape(20.dp)).background(if (viva) cores.azul.copy(alpha = 0.12f) else cores.caixa).clickable(onClick = abre).heightIn(min = 104.dp).padding(16.dp, 14.dp), Arrangement.spacedBy(2.dp)) { Icone(icone, cor, 22.dp); Spacer(Modifier.weight(1f).heightIn(min = 10.dp))
        Text(titulo, fontSize = 16.sp, lineHeight = 21.sp, fontWeight = FontWeight.SemiBold, maxLines = 1, overflow = TextOverflow.Ellipsis); Text(dito, fontSize = 13.sp, lineHeight = 17.sp, color = if (viva) cores.azul else cores.fraco, maxLines = 2, overflow = TextOverflow.Ellipsis) } }
