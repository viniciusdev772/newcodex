package dev.newcodex.app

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
import androidx.compose.ui.graphics.vector.ImageVector
import androidx.compose.ui.platform.LocalContext
import androidx.compose.ui.res.pluralStringResource
import androidx.compose.ui.res.stringResource
import androidx.compose.ui.text.font.FontWeight
import androidx.compose.ui.text.style.TextOverflow
import androidx.compose.ui.unit.dp
import androidx.compose.ui.unit.sp
import dev.newcodex.nucleo.Estante
import dev.newcodex.nucleo.Locais
import dev.newcodex.nucleo.Repositorio
import kotlinx.coroutines.Dispatchers
import kotlinx.coroutines.withContext

// ---------- as peças das telas ----------

@Composable fun Secao(t: Int) = Text(stringResource(t), Modifier.padding(start = 4.dp, top = 12.dp, bottom = 2.dp), fontSize = 14.sp, lineHeight = 20.sp, fontWeight = FontWeight.Medium, color = cores.fraco)
@Composable fun Cartao(conteudo: @Composable ColumnScope.() -> Unit) = Column(Modifier.fillMaxWidth().clip(RoundedCornerShape(20.dp)).background(cores.caixa), content = conteudo)
@Composable fun Risca() = HorizontalDivider(Modifier.padding(start = 54.dp), color = cores.linha)
@Composable fun LinhaDoCartao(icone: ImageVector, titulo: String, dito: String = "", fim: String = "", seta: ImageVector? = Icones.frente, forte: Boolean = false, aoTocar: () -> Unit) =
    Row(Modifier.fillMaxWidth().clickable(onClick = aoTocar).aperta(0.985f).heightIn(min = if (dito.isEmpty()) 52.dp else 64.dp).padding(start = 16.dp, end = 14.dp, top = 10.dp, bottom = 10.dp), verticalAlignment = Alignment.CenterVertically) {
        Icone(icone, if (forte) cores.azul else cores.fraco, 22.dp)
        Column(Modifier.weight(1f).padding(horizontal = 16.dp)) { Text(titulo, fontSize = 16.sp, lineHeight = 22.sp, fontWeight = if (forte) FontWeight.SemiBold else FontWeight.Normal, maxLines = 1, overflow = TextOverflow.Ellipsis); if (dito.isNotEmpty()) Text(dito, fontSize = 14.sp, lineHeight = 19.sp, color = cores.fraco, maxLines = 2, overflow = TextOverflow.Ellipsis) }
        if (fim.isNotEmpty()) Text(fim, fontSize = 13.sp, color = cores.fraco); if (seta != null) Icone(seta, cores.fraco, 18.dp)
    }

// ---------- a conversa em branco ----------

/** O que dá para dizer do projeto sem perguntar a ninguém. */
private class Fatos(val roda: Boolean, val temArquivos: Boolean, val temGuia: Boolean, val ramo: String?, val mudados: Int, val recentes: List<Estante.Conversa>)
private class Sugestao(val icone: ImageVector, val titulo: String, val faz: () -> Unit)

/**
 * Onde trabalhar, o que dá para continuar e o que faz sentido pedir aqui. As sugestões saem dos fatos do projeto: num que já tem código, ninguém
 * quer "crie um jogo". Fica embaixo, perto do polegar e de onde se escreve.
 */
@OptIn(ExperimentalLayoutApi::class) @Composable fun Inicio(m: Motor, clona: () -> Unit, roda: (String) -> Unit) {
    val c = LocalContext.current; val app = c.app; val novo = m.projeto == NOVO; var escolhendo by remember { mutableStateOf(false) }
    val fatos by produceState<Fatos?>(null, m, app.listaVez) { value = withContext(Dispatchers.IO) {
        val pasta = app.pastaDe(m.projeto); val nomes = pasta.list().orEmpty().filter { it != ".git" }
        val conversas = app.estante.le((if (novo) app.projetos() else listOf(m.projeto)).associateWith { 0L }).flatMap { it.conversas }.sortedByDescending { it.quando }.take(3)
        val git = if (pasta.resolve(".git").exists()) runCatching { Repositorio(pasta) { null }.situacao() }.getOrNull() else null
        Fatos(!novo && (Ver.paginaDe(pasta) != null || Locais.jeitos(pasta).isNotEmpty()), nomes.isNotEmpty(), nomes.any { it == "AGENTS.md" || it == "CLAUDE.md" }, git?.ramo?.ifEmpty { null }, git?.mudados?.size ?: 0, conversas)
    } }
    val f = fatos
    fun completa(t: String) { m.rascunho = t; m.foco++ }
    val ideias = if (f == null) emptyList() else if (!novo && f.temArquivos) listOfNotNull(
        if (f.roda) Sugestao(Icones.play, stringResource(R.string.b_rodar)) { Ver.abre(c, m) } else null,
        if (f.mudados > 0) Sugestao(Icones.lupa, stringResource(R.string.n_revisar)) { roda("review") } else null,
        Sugestao(Icones.livro, stringResource(R.string.n_entender)) { roda("explain") },
        stringResource(R.string.n_erro_t).let { t -> Sugestao(Icones.erro, stringResource(R.string.n_erro)) { completa(t) } },
        if (!f.temGuia) Sugestao(Icones.lapis, stringResource(R.string.n_ensinar)) { roda("init") } else null)
    else listOf(Triple(Icones.pagina, R.string.n_pagina, R.string.n_pagina_t), Triple(Icones.jogo, R.string.n_jogo, R.string.n_jogo_t), Triple(Icones.balao, R.string.n_duvida, R.string.n_duvida_t)).map { (i, t, x) -> val texto = stringResource(x); Sugestao(i, stringResource(t)) { completa(texto) } }
    Column(Modifier.fillMaxSize().verticalScroll(rememberScrollState()).padding(horizontal = 16.dp, vertical = 12.dp), Arrangement.spacedBy(8.dp, Alignment.Bottom)) {
        Box(Modifier.padding(start = 4.dp).chega()) { Marca(40.dp) }
        Text(stringResource(R.string.vazio_titulo), Modifier.padding(start = 4.dp, top = 8.dp, bottom = 10.dp).chega(vez = 1), fontSize = 32.sp, lineHeight = 38.sp, fontWeight = FontWeight.SemiBold)
        val sobre = if (novo) stringResource(R.string.n_sem_projeto_c) else listOfNotNull(f?.ramo, f?.mudados?.takeIf { it > 0 }?.let { pluralStringResource(R.plurals.n_sem_commit, it, it) }).joinToString(" · ")
        Box(Modifier.chega(vez = 2)) { Cartao { LinhaDoCartao(if (novo) Icones.balao else Icones.pasta, app.nomeDe(m.projeto), sobre, seta = Icones.baixo, forte = true) { escolhendo = true } } }
        if (f != null) {
            Column(Modifier.chega(vez = 3), Arrangement.spacedBy(8.dp)) { Secao(R.string.n_comecar); for (par in ideias.chunked(2)) Row(Modifier.fillMaxWidth().height(IntrinsicSize.Min), Arrangement.spacedBy(8.dp)) { for (x in par) Ideia(x, Modifier.weight(1f).fillMaxHeight()) } }
            if (f.recentes.isNotEmpty()) Column(Modifier.chega(vez = 4), Arrangement.spacedBy(8.dp)) { Secao(R.string.n_continuar); Cartao { f.recentes.forEachIndexed { i, x -> if (i > 0) Risca(); LinhaDoCartao(Icones.balao, x.titulo, if (novo && !app.estante.ehSolta(x.projeto)) app.nomeDe(x.projeto) else "", haQuanto(app, x.quando), null) { app.abreConversa(x.projeto, x.id) } } } }
        }
    }
    if (escolhendo) Onde(m, clona) { escolhendo = false }
}

@Composable private fun Ideia(x: Sugestao, modifier: Modifier) = Row(modifier.aperta().clip(RoundedCornerShape(18.dp)).background(cores.caixa).clickable(onClick = x.faz).heightIn(min = 60.dp).padding(14.dp, 12.dp), Arrangement.spacedBy(12.dp), Alignment.CenterVertically) { Icone(x.icone, cores.azul, 20.dp); Text(x.titulo, fontSize = 15.sp, lineHeight = 20.sp, fontWeight = FontWeight.Medium, maxLines = 2, overflow = TextOverflow.Ellipsis) }

/** Onde trabalhar: sem projeto, num que já existe, ou num que se traz de fora. */
@OptIn(ExperimentalMaterial3Api::class) @Composable private fun Onde(m: Motor, clona: () -> Unit, fecha: () -> Unit) {
    val app = LocalContext.current.app; var nomeia by remember { mutableStateOf(false) }; val traz = trazZip(fecha)
    val l by produceState(emptyList<Estante.Grupo>()) { value = withContext(Dispatchers.IO) { app.estante.le(app.projetos().associateWith { app.pastaDe(it).lastModified() }).filter { !it.solta } } }
    /** O que a pessoa já escreveu vai junto: trocar o lugar não é começar de novo. */
    fun vai(p: String) { if (p != m.projeto) { val t = m.rascunho; val i = m.imagens.toList(); m.rascunho = ""; m.imagens.clear(); app.abreConversa(p); app.motor(p).let { n -> if (n.rascunho.isBlank()) n.rascunho = t; n.imagens += i } }; fecha() }
    FolhaViva(fecha) {
        LazyColumn(contentPadding = PaddingValues(16.dp, 0.dp, 16.dp, 24.dp), verticalArrangement = Arrangement.spacedBy(8.dp)) {
            item { Text(stringResource(R.string.n_onde), Modifier.padding(4.dp, 0.dp, 4.dp, 8.dp), fontSize = 20.sp, fontWeight = FontWeight.SemiBold) }
            item { Cartao { LinhaDoCartao(Icones.balao, stringResource(R.string.n_sem_projeto), stringResource(R.string.n_sem_projeto_d), seta = if (m.projeto == NOVO) Icones.ok else null) { vai(NOVO) } } }
            if (l.isNotEmpty()) { item { Secao(R.string.n_projetos) }; items(l, key = { it.projeto }) { g -> Cartao { LinhaDoCartao(Icones.pasta, g.nome, fim = haQuanto(app, g.quando), seta = if (g.projeto == m.projeto) Icones.ok else null) { vai(g.projeto) } } } }
            item { Secao(R.string.n_trazer) }
            item { Cartao { LinhaDoCartao(Icones.ramo, stringResource(R.string.clonar), seta = null) { fecha(); clona() }; Risca(); LinhaDoCartao(Icones.sobe, stringResource(R.string.importar), seta = null) { traz() }; Risca(); LinhaDoCartao(Icones.mais, stringResource(R.string.n_vazio), seta = null) { nomeia = true } } }
        }
    }
    if (nomeia) Nomeia(stringResource(R.string.novo_projeto), "", { nomeia = false }) { nomeia = false; vai(app.cria(it)) }
}
