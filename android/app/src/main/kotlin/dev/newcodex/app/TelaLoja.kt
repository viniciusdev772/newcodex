package dev.newcodex.app

import androidx.activity.compose.BackHandler
import androidx.compose.foundation.clickable
import androidx.compose.foundation.layout.*
import androidx.compose.foundation.lazy.LazyColumn
import androidx.compose.foundation.lazy.items
import androidx.compose.foundation.rememberScrollState
import androidx.compose.foundation.text.KeyboardActions
import androidx.compose.foundation.text.KeyboardOptions
import androidx.compose.foundation.verticalScroll
import androidx.compose.material3.*
import androidx.compose.runtime.*
import androidx.compose.foundation.background
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.draw.clip
import androidx.compose.ui.platform.LocalContext
import androidx.compose.ui.res.stringResource
import androidx.compose.ui.text.font.FontWeight
import androidx.compose.ui.text.input.ImeAction
import androidx.compose.ui.text.style.TextOverflow
import androidx.compose.ui.unit.dp
import androidx.compose.ui.unit.sp
import dev.newcodex.nucleo.LojaDeSkills
import kotlinx.coroutines.CancellationException
import kotlinx.coroutines.Dispatchers
import kotlinx.coroutines.launch
import kotlinx.coroutines.withContext

/** As skills públicas: procurar, ler o que ela manda o agente fazer, e só então instalar. */
@OptIn(ExperimentalLayoutApi::class) @Composable fun TelaLoja(volta: () -> Unit) {
    val app = LocalContext.current.app; val escopo = rememberCoroutineScope()
    var q by remember { mutableStateOf("") }; var lista by remember { mutableStateOf<List<LojaDeSkills.Achada>?>(null) }; var ocupado by remember { mutableStateOf(false) }; var erro by remember { mutableStateOf("") }
    var aberta by remember { mutableStateOf<LojaDeSkills.Baixada?>(null) }
    fun faz(oque: suspend () -> Unit) { ocupado = true; erro = ""; escopo.launch { try { oque() } catch (e: CancellationException) { throw e } catch (e: Exception) { erro = app.diz(e) } finally { ocupado = false } } }
    fun procura(t: String) { q = t; if (t.isNotBlank()) faz { lista = app.loja.busca(t) } }
    val b = aberta
    BackHandler(b != null) { aberta = null }
    Troca(b, { if (it == null) 0 else 1 }) { x ->
        if (x != null) Pagina(x.nome, { aberta = null }, ocupado, pe = { Cheio(stringResource(R.string.instalar), !ocupado, Modifier.fillMaxWidth()) { faz { withContext(Dispatchers.IO) { app.loja.instala(x, app.pastaDeSkills) }; volta() } } }) {
            item { Resumo(Icones.estrela, x.nome, "${x.repo} · ${x.commit.take(7)}", corDo(x.nome)) }
            if (erro.isNotEmpty()) item { Alerta(erro) }
            item { Alerta(stringResource(R.string.loja_leia), cores.numero) }
            if (x.scripts.isNotEmpty()) item { Alerta(stringResource(R.string.loja_scripts, x.scripts.joinToString(", "))) }
            if (x.escondidos.isNotEmpty()) item { Alerta(stringResource(R.string.loja_escondido, x.escondidos.take(8).joinToString("\n"))) }
            item { val t = x.texto.take(60_000); Cartao { Text(colorido(t) { dev.newcodex.nucleo.Realce.faixas(t, "md") }, Modifier.padding(16.dp), style = Mono) } }
        } else Pagina(stringResource(R.string.achar_skills), volta, ocupado, topo = { Procura(q, stringResource(R.string.loja_busca), Modifier.padding(16.dp, 0.dp, 16.dp, 6.dp), busca = { procura(q) }) { q = it; if (it.isBlank()) lista = null } }) {
            if (erro.isNotEmpty()) item { Alerta(erro) }
            val l = lista
            if (l == null) { item { Parte(stringResource(R.string.d_assuntos)) }
                items(ASSUNTOS_DA_LOJA.chunked(2)) { par -> Row(Modifier.fillMaxWidth(), Arrangement.spacedBy(10.dp)) { for ((nome, icone) in par) Column(Modifier.weight(1f).aperta().clip(androidx.compose.foundation.shape.RoundedCornerShape(20.dp)).background(cores.caixa).clickable(!ocupado) { procura(nome) }.padding(16.dp), Arrangement.spacedBy(12.dp)) { Placa(icone, corDo(nome), 40.dp); Text(nome.replaceFirstChar(Char::uppercase), fontSize = 16.sp, fontWeight = FontWeight.Medium) } } } }
            else if (l.isEmpty() && !ocupado) item { Vazio(Icones.lupa, stringResource(R.string.loja_nada)) }
            items(l.orEmpty(), key = { it.repo + it.id }) { a -> Cartao { Column(Modifier.fillMaxWidth().clickable(!ocupado) { faz { aberta = app.loja.baixa(a) } }.padding(16.dp, 14.dp), Arrangement.spacedBy(8.dp)) {
                Row(verticalAlignment = Alignment.CenterVertically) { Placa(a.nome, 40.dp); Column(Modifier.weight(1f).padding(start = 12.dp)) { Text(a.nome, fontSize = 16.sp, lineHeight = 21.sp, fontWeight = FontWeight.Medium, maxLines = 1, overflow = TextOverflow.Ellipsis); Text("${a.repo} · ${stringResource(R.string.instalacoes, java.text.NumberFormat.getIntegerInstance().format(a.instalacoes))}", fontSize = 13.sp, lineHeight = 18.sp, color = cores.fraco, maxLines = 1, overflow = TextOverflow.Ellipsis) } }
                if (a.descricao.isNotEmpty()) Text(a.descricao, fontSize = 14.sp, lineHeight = 20.sp, color = cores.fraco, maxLines = 3, overflow = TextOverflow.Ellipsis)
            } } }
        }
    }
}
private val ASSUNTOS_DA_LOJA = listOf("frontend design" to Icones.camera, "react" to Icones.painel, "python" to Icones.terminal, "game" to Icones.jogo, "writing" to Icones.lapis, "code review" to Icones.lupa, "marketing" to Icones.alvo, "pdf" to Icones.livro)
