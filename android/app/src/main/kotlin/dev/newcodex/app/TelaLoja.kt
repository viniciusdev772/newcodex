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
import androidx.compose.ui.Modifier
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
    fun faz(oque: suspend () -> Unit) { ocupado = true; erro = ""; escopo.launch { try { oque() } catch (e: CancellationException) { throw e } catch (e: Exception) { erro = e.message ?: e.toString() } finally { ocupado = false } } }
    fun procura(t: String) { q = t; if (t.isNotBlank()) faz { lista = app.loja.busca(t) } }
    val b = aberta
    BackHandler { if (b != null) aberta = null else volta() }
    Column(Modifier.fillMaxSize().safeDrawingPadding()) {
        Cabeca(b?.nome ?: stringResource(R.string.achar_skills), { if (b != null) aberta = null else volta() })
        if (ocupado) LinearProgressIndicator(Modifier.fillMaxWidth())
        if (erro.isNotEmpty()) Text(erro, Modifier.padding(20.dp, 8.dp), color = cores.ruim, fontSize = 15.sp)
        if (b != null) {
            Column(Modifier.weight(1f).verticalScroll(rememberScrollState()).padding(20.dp, 8.dp), Arrangement.spacedBy(12.dp)) {
                Text("${b.repo} · ${b.commit.take(7)}", fontSize = 14.sp, color = cores.fraco)
                Text(stringResource(R.string.loja_leia), style = Corpo)
                if (b.scripts.isNotEmpty()) Text(stringResource(R.string.loja_scripts, b.scripts.joinToString(", ")), style = Corpo, color = cores.ruim)
                if (b.escondidos.isNotEmpty()) Text(stringResource(R.string.loja_escondido, b.escondidos.take(8).joinToString("\n")), style = Corpo, color = cores.ruim)
                val t = b.texto.take(60_000); Text(colorido(t) { dev.newcodex.nucleo.Realce.faixas(t, "md") }, style = Mono)
            }
            Cheio(stringResource(R.string.instalar), !ocupado, Modifier.fillMaxWidth().padding(20.dp, 12.dp)) { faz { withContext(Dispatchers.IO) { app.loja.instala(b, app.pastaDeSkills) }; volta() } }
        } else {
            OutlinedTextField(q, { q = it }, Modifier.fillMaxWidth().padding(horizontal = 20.dp), singleLine = true, placeholder = { Text(stringResource(R.string.loja_busca)) }, keyboardOptions = KeyboardOptions(imeAction = ImeAction.Search), keyboardActions = KeyboardActions(onSearch = { procura(q) }))
            val l = lista
            if (l == null) FlowRow(Modifier.padding(20.dp, 12.dp), Arrangement.spacedBy(8.dp)) { for (x in listOf("frontend design", "react", "python", "game", "writing", "code review", "marketing", "pdf")) SuggestionChip({ procura(x) }, { Text(x) }) }
            else if (l.isEmpty() && !ocupado) Text(stringResource(R.string.loja_nada), Modifier.padding(20.dp), style = Corpo, color = cores.fraco)
            LazyColumn(contentPadding = PaddingValues(vertical = 8.dp)) { items(l.orEmpty(), key = { it.repo + it.id }) { a -> Column(Modifier.fillMaxWidth().clickable(!ocupado) { faz { aberta = app.loja.baixa(a) } }.padding(20.dp, 12.dp)) {
                Text(a.nome, fontSize = 16.sp, fontWeight = FontWeight.Medium); Text("${a.repo} · ${stringResource(R.string.instalacoes, java.text.NumberFormat.getIntegerInstance().format(a.instalacoes))}", fontSize = 13.sp, color = cores.fraco)
                if (a.descricao.isNotEmpty()) Text(a.descricao, Modifier.padding(top = 2.dp), fontSize = 14.sp, lineHeight = 20.sp, color = cores.fraco, maxLines = 3, overflow = TextOverflow.Ellipsis)
            } } }
        }
    }
}
