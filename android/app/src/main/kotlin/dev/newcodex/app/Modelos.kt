package dev.newcodex.app

import androidx.compose.foundation.background
import androidx.compose.foundation.border
import androidx.compose.foundation.clickable
import androidx.compose.foundation.horizontalScroll
import androidx.compose.foundation.layout.*
import androidx.compose.foundation.lazy.LazyColumn
import androidx.compose.foundation.lazy.items
import androidx.compose.foundation.rememberScrollState
import androidx.compose.foundation.selection.selectable
import androidx.compose.foundation.shape.RoundedCornerShape
import androidx.compose.material3.*
import androidx.compose.runtime.*
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.draw.clip
import androidx.compose.ui.platform.LocalContext
import androidx.compose.ui.res.stringResource
import androidx.compose.ui.semantics.Role
import androidx.compose.ui.text.font.FontWeight
import androidx.compose.ui.unit.dp
import androidx.compose.ui.unit.sp
import dev.newcodex.nucleo.*
import kotlinx.coroutines.Dispatchers
import kotlinx.coroutines.withContext

// ---------- modelo, esforço e permissão ----------

enum class Ajuste { MODELO, PERMISSAO }

@Composable fun Ajustes(m: Motor, qual: Ajuste, fecha: () -> Unit) = FolhaViva(fecha) { if (qual == Ajuste.MODELO) EscolheModelo(m) else Licenca(m) }

/** Quanto ele pode fazer sozinho. A mesma escolha da apresentação, com o modo plano. */
@Composable private fun Licenca(m: Motor) { val app = LocalContext.current.app
    Column(Modifier.padding(16.dp, 0.dp, 16.dp, 20.dp), Arrangement.spacedBy(10.dp)) { Text(stringResource(R.string.permissao), Modifier.padding(4.dp, 0.dp, 4.dp, 4.dp), fontSize = 20.sp, fontWeight = FontWeight.SemiBold); CartoesDeLicenca()
        Cartao { Chave(R.string.modo_plano, R.string.c_plan, m.planejando) { m.planeja(it) } } } }
@Composable fun CartoesDeLicenca() { val app = LocalContext.current.app
    Column(verticalArrangement = Arrangement.spacedBy(10.dp)) { for (p in Permissao.entries) { val sim = app.permissao == p; val cor = if (p == Permissao.SEM_PERGUNTAS) cores.ruim else cores.azul; val marca = segue(if (sim) 1f else 0f, Molas.PADRAO)
        Row(Modifier.fillMaxWidth().aperta().clip(RoundedCornerShape(18.dp)).background(cores.caixa).border(if (sim) 2.dp else 0.dp, if (sim) cor else cores.caixa, RoundedCornerShape(18.dp)).selectable(sim, role = Role.RadioButton) { app.permite(p) }.padding(18.dp, 16.dp), verticalAlignment = Alignment.CenterVertically) {
            Column(Modifier.weight(1f)) { Text(stringResource(nomeDa(p)), fontSize = 17.sp, lineHeight = 23.sp, fontWeight = FontWeight.Medium); Text(stringResource(oQueFaz(p)), Modifier.padding(top = 2.dp), fontSize = 14.sp, lineHeight = 20.sp, color = if (p == Permissao.SEM_PERGUNTAS) cores.ruim else cores.fraco) }
            Box(Modifier.surge(marca)) { Icone(Icones.ok, cor, 22.dp) }
        } } } }

/** Um modelo na lista. `de`: por onde ele é pago, que é o que mais pesa na escolha. */
private class Um(val modelo: Modelo, val nome: String, val de: String, val dito: String)

/** O modelo e quanto ele pensa. Os usados por último em cima; os outros, separados por quem os fornece. */
@OptIn(ExperimentalLayoutApi::class) @Composable private fun EscolheModelo(m: Motor) {
    val app = LocalContext.current.app; var procura by remember { mutableStateOf("") }; var erro by remember { mutableStateOf("") }; var so by remember { mutableStateOf<String?>(null) }
    LaunchedEffect(Unit) { if (app.modelosDele["opencode"] == null) app.olhaOpenCode() }
    val porChave by produceState<List<Modelo>?>(null) { value = withContext(Dispatchers.IO) { val todos = ArrayList<Modelo>(app.modelosDaAnthropic())
        if (app.chatGpt.email != null) try { todos += m.modelosDoChatGpt().modelos() } catch (e: Exception) { erro = app.conhecido(e) ?: app.getString(R.string.erro_rede, e.message) }
        if (app.openRouter.chave != null) try { todos += OpenRouter { app.openRouter.chave }.modelos() } catch (e: Exception) { erro = app.conhecido(e) ?: app.getString(R.string.erro_rede, e.message) }
        todos } }
    val claude = stringResource(R.string.claude_plano); val pago = stringResource(R.string.k_anthropic_modelo); val local = stringResource(R.string.agente_local); val deles = app.modelosDele["opencode"]; val outros = app.modelosDele["codex"]; val mais = app.modelosDele["gemini"]
    val dosAgentes = remember(app.linuxVez, deles, outros, mais) { app.agentes(app.linuxVez).flatMap { a -> val l = if (a.id == "claude") emptyList() else app.modelosDele[a.id].orEmpty(); (if (a.id == "opencode" && l.isNotEmpty()) l else a.comoModelos() + l).map { x -> Um(x, Agente.nomeDe(x.slug), if (x.doClaude) "Claude" else a.nome, if (x.doClaude) claude else if (x.doOpenCode) deQuem(x) else local) } } }
    val todos = remember(dosAgentes, porChave) { dosAgentes.filter { it.modelo.doClaude } + porChave.orEmpty().filter { !it.doOpenRouter }.map { x -> if (x.daAnthropic) Um(x, x.slug, "Anthropic", pago) else Um(x, x.slug, "ChatGPT", "ChatGPT") } + dosAgentes.filter { !it.modelo.doClaude } + porChave.orEmpty().filter { it.doOpenRouter }.map { Um(it, it.slug, "OpenRouter", "OpenRouter") } }
    val b = procura.trim(); val quais = remember(todos, b, so) { todos.filter { (so == null || it.de == so) && (b.isEmpty() || it.nome.contains(b, true) || it.modelo.slug.contains(b, true)) } }; val fontes = remember(todos) { todos.map { it.de }.distinct() }
    LazyColumn(Modifier.fillMaxWidth(), contentPadding = PaddingValues(bottom = 20.dp)) {
        item(key = "/titulo") { Text(stringResource(R.string.modelo), Modifier.padding(20.dp, 0.dp, 20.dp, 10.dp), fontSize = 20.sp, fontWeight = FontWeight.SemiBold) }
        app.modelo?.esforcos?.takeIf { it.size > 1 }?.let { e -> item(key = "/esforco") { Column(Modifier.padding(16.dp, 0.dp, 16.dp, 10.dp).fillMaxWidth().clip(RoundedCornerShape(18.dp)).background(cores.caixa).padding(16.dp, 12.dp)) { Text(stringResource(R.string.esforco), fontSize = 14.sp, fontWeight = FontWeight.Medium, color = cores.fraco)
            FlowRow(horizontalArrangement = Arrangement.spacedBy(8.dp)) { FilterChip(app.autoEsforco, { app.escolheSozinho(esforco = !app.autoEsforco) }, { Text(stringResource(R.string.k_auto_chip)) }); for (x in e) FilterChip(!app.autoEsforco && app.esforco == x, { app.esforca(x) }, { Text(x) }) }
            Abre(app.autoEsforco) { Text(stringResource(R.string.k_auto_esforco_d), fontSize = 13.sp, lineHeight = 18.sp, color = cores.fraco) } } } }
        item(key = "/procura") { Procura(procura, stringResource(R.string.buscar_modelo), Modifier.padding(horizontal = 16.dp)) { procura = it } }
        if (fontes.size > 1) item(key = "/fontes") { Row(Modifier.fillMaxWidth().horizontalScroll(rememberScrollState()).padding(horizontal = 16.dp), Arrangement.spacedBy(8.dp)) { FilterChip(so == null, { so = null }, { Text(stringResource(R.string.v_todos)) }); for (f in fontes) FilterChip(so == f, { so = if (so == f) null else f }, { Text(f) }) } }
        if (erro.isNotEmpty()) item(key = "/erro") { Text(erro, Modifier.padding(20.dp, 8.dp), color = cores.ruim, fontSize = 15.sp) }
        @Composable fun linha(x: Um) = Escolha(x.nome, x.dito, app.modelo?.slug == x.modelo.slug) { app.escolhe(x.modelo) }
        fun cabeca(k: String, t: @Composable () -> String) = item(key = "/c/$k") { Text(t(), Modifier.padding(20.dp, 14.dp, 20.dp, 2.dp), fontSize = 14.sp, fontWeight = FontWeight.Medium, color = cores.fraco) }
        if (b.isEmpty() && so == null) { val usados = app.recentes.mapNotNull { s -> todos.firstOrNull { it.modelo.slug == s } }; if (usados.isNotEmpty() && todos.size > 6) { cabeca("usados") { stringResource(R.string.v_usados) }; items(usados, key = { "u/" + it.modelo.slug }) { linha(it) } }
            if (app.modelo?.doChatGpt == true) item(key = "/auto") { Escolha(stringResource(R.string.k_auto_modelo), stringResource(R.string.k_auto_modelo_d), app.autoModelo) { app.escolheSozinho(modelo = !app.autoModelo) } } }
        for (f in fontes) { val l = quais.filter { it.de == f }; if (l.isEmpty()) continue; if (fontes.size > 1) cabeca(f) { f }; items(l, key = { it.modelo.slug }) { linha(it) } }
        if (porChave == null) item(key = "/espera") { Row(Modifier.padding(20.dp, 16.dp), verticalAlignment = Alignment.CenterVertically) { Gira(18.dp); Text(stringResource(R.string.carregando), Modifier.padding(start = 12.dp), color = cores.fraco) } }
        else if (quais.isEmpty()) item(key = "/nada") { Text(stringResource(R.string.arq_nada), Modifier.padding(20.dp, 16.dp), style = Corpo, color = cores.fraco) }
    }
}
