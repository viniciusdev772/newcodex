package dev.newcodex.app

import android.content.Context
import android.content.Intent
import android.net.Uri
import androidx.activity.compose.BackHandler
import androidx.compose.foundation.clickable
import androidx.compose.foundation.layout.*
import androidx.compose.foundation.lazy.LazyColumn
import androidx.compose.foundation.lazy.items
import androidx.compose.material3.*
import androidx.compose.runtime.*
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.platform.LocalContext
import androidx.compose.ui.res.pluralStringResource
import androidx.compose.ui.res.stringResource
import androidx.compose.ui.text.font.FontWeight
import androidx.compose.ui.text.style.TextOverflow
import androidx.compose.ui.unit.dp
import androidx.compose.ui.unit.sp
import dev.newcodex.nucleo.*
import kotlinx.coroutines.*
import kotlinx.serialization.json.*

fun abreNoNavegador(c: Context, url: String) { runCatching { c.startActivity(Intent(Intent.ACTION_VIEW, Uri.parse(url)).apply { if (c !is android.app.Activity) addFlags(Intent.FLAG_ACTIVITY_NEW_TASK) }) } }

/** Escolher um repositório e baixar: os seus primeiro, e qualquer público pela busca. */
@Composable fun TelaRepos(contas: () -> Unit, volta: () -> Unit) {
    val app = LocalContext.current.app
    var procura by remember { mutableStateOf("") }; var erro by remember { mutableStateOf("") }
    val conta = app.gitHub
    val meus by produceState<List<GitHubApi.Repo>?>(null) { value = if (conta == null) emptyList() else try { app.gitHubApi.meus() } catch (e: CancellationException) { throw e } catch (e: Exception) { erro = app.diz(e); emptyList() } }
    // Só procura depois de meio segundo sem digitar: cada letra seria um pedido.
    val achados by produceState(emptyList<GitHubApi.Repo>(), procura) { value = emptyList(); if (procura.trim().length >= 3 && ':' !in procura) { delay(500); value = try { app.gitHubApi.procura(procura.trim()) } catch (e: CancellationException) { throw e } catch (_: Exception) { emptyList() } } }
    BackHandler { volta() }
    Column(Modifier.fillMaxSize().safeDrawingPadding()) {
        Cabeca(stringResource(R.string.clonar), volta)
        val b = app.baixando
        if (b != null) Column(Modifier.padding(20.dp), Arrangement.spacedBy(12.dp)) {
            Text(b.nome, fontSize = 20.sp, fontWeight = FontWeight.SemiBold)
            if (b.erro.isEmpty()) { if (b.quanto > 0) LinearProgressIndicator({ b.quanto / 100f }, Modifier.fillMaxWidth()) else LinearProgressIndicator(Modifier.fillMaxWidth()); Text(stringResource(R.string.pode_sair), style = Corpo, color = cores.fraco) } else Text(b.erro, style = Corpo, color = cores.ruim)
            Leve(stringResource(if (b.erro.isEmpty()) R.string.cancelar else R.string.voltar)) { app.largaDownload() }
            return@Column
        } else {
            OutlinedTextField(procura, { procura = it }, Modifier.fillMaxWidth().padding(horizontal = 20.dp), singleLine = true, placeholder = { Text(stringResource(R.string.buscar_repo)) })
            LazyColumn(contentPadding = PaddingValues(vertical = 8.dp)) {
                val q = procura.trim()
                val direto = runCatching { Repositorio.enderecoDe(q) }.getOrNull()
                if (direto != null) item(key = "direto") { LinhaDeRepo(q, stringResource(R.string.baixar_este)) { app.baixa(q) } }
                if (conta == null) item(key = "conta") { LinhaDeRepo(stringResource(R.string.com_github), stringResource(R.string.para_privados), contas) }
                if (erro.isNotEmpty()) item(key = "erro") { Text(erro, Modifier.padding(20.dp, 12.dp), color = cores.ruim) }
                val l = meus
                if (l == null) item(key = "carregando") { Text(stringResource(R.string.carregando), Modifier.padding(20.dp, 12.dp), color = cores.fraco) }
                val seus = l.orEmpty().filter { q.isEmpty() || q.lowercase() in it.nome.lowercase() }
                items(seus, key = { "m" + it.nome }) { r -> DoRepo(r) { app.baixa(r.nome) } }
                val outros = achados.filter { a -> seus.none { it.nome == a.nome } }
                if (outros.isNotEmpty()) { item(key = "publicos") { Text(stringResource(R.string.publicos), Modifier.padding(20.dp, 16.dp, 20.dp, 4.dp), fontSize = 14.sp, color = cores.fraco) }; items(outros, key = { "p" + it.nome }) { r -> DoRepo(r) { app.baixa(r.nome) } } }
            }
        }
    }
}
@Composable private fun DoRepo(r: GitHubApi.Repo, aoTocar: () -> Unit) = LinhaDeRepo(r.nome, listOf(if (r.privado) stringResource(R.string.privado) else "", r.linguagem, r.descricao).filter { it.isNotEmpty() }.joinToString(" · "), aoTocar)
@Composable private fun LinhaDeRepo(t: String, d: String, aoTocar: () -> Unit) = Column(Modifier.fillMaxWidth().clickable(onClick = aoTocar).padding(20.dp, 12.dp)) {
    Text(t, fontSize = 16.sp, fontWeight = FontWeight.Medium, maxLines = 1, overflow = TextOverflow.MiddleEllipsis); if (d.isNotEmpty()) Text(d, fontSize = 14.sp, lineHeight = 20.sp, color = cores.fraco, maxLines = 2, overflow = TextOverflow.Ellipsis)
}

private class NoAr(val repo: String?, val detalhe: GitHubApi.Detalhe?, val abertas: List<GitHubApi.Tarefa>, val execucoes: List<GitHubApi.Execucao>, val pr: String?, val erro: String)

/** O repositório do projeto: em que ramo se está, o que falta enviar e o que há para fazer no GitHub. */
@Composable fun TelaGitHub(m: Motor, revisa: () -> Unit, volta: () -> Unit) {
    val c = LocalContext.current; val app = c.app; val escopo = rememberCoroutineScope()
    val r = remember(m) { Repositorio(app.pastaDe(m.projeto).canonicalFile) { app.gitHub } }
    var vez by remember { mutableIntStateOf(0) }; var fazendo by remember { mutableStateOf(false) }; var dito by remember { mutableStateOf("") }; var ruim by remember { mutableStateOf(false) }
    var ramos by remember { mutableStateOf(false) }; var mensagem by remember { mutableStateOf("") }; var pr by remember { mutableStateOf(false) }; var publica by remember { mutableStateOf(false) }
    val s by produceState<Result<Repositorio.Situacao>?>(null, vez, m.trabalhando) { value = withContext(Dispatchers.IO) { runCatching { r.situacao() } } }
    val ramo = s?.getOrNull()?.ramo
    val ar by produceState<NoAr?>(null, vez, ramo) { if (ramo != null) value = withContext(Dispatchers.IO) { val repo = r.noGitHub(); if (repo == null) NoAr(null, null, emptyList(), emptyList(), null, "") else noAr(app, repo, ramo) } }
    /** Um botão de cada vez, e o resultado em palavras. */
    fun faz(vararg p: Pair<String, JsonElement>, depois: () -> Unit = {}) { fazendo = true; escopo.launch { try { dito = withContext(Dispatchers.IO) { val linhas = ArrayList<String>(); val feito = r.muda(JsonObject(p.toMap())) { chave, args -> c.emFrase(chave, args)?.let { linhas += it } }; linhas.joinToString("\n").ifEmpty { feito } }; ruim = false; depois() } catch (e: CancellationException) { throw e } catch (e: Exception) { dito = c.diz(e); ruim = true } finally { fazendo = false; vez++; m.mudouRamo() } } }
    fun acao(a: String, vararg p: Pair<String, String>, depois: () -> Unit = {}) = faz("action" to JsonPrimitive(a), *p.map { it.first to JsonPrimitive(it.second) }.toTypedArray(), depois = depois)
    val livre = !fazendo && !m.trabalhando
    BackHandler { volta() }
    Column(Modifier.fillMaxSize().safeDrawingPadding()) {
        Cabeca(ar?.repo ?: m.projeto, volta) { ar?.repo?.let { repo -> TextButton({ abreNoNavegador(c, "https://github.com/$repo") }) { Text(stringResource(R.string.abrir_site), fontSize = 15.sp) } } }
        if (fazendo) LinearProgressIndicator(Modifier.fillMaxWidth()) else HorizontalDivider()
        val x = s?.getOrNull()
        if (s != null && x == null) Column(Modifier.padding(20.dp), Arrangement.spacedBy(16.dp)) { Text(stringResource(R.string.sem_git), style = Corpo, color = cores.fraco); Cheio(stringResource(R.string.criar_git), livre) { acao("init") } }
        if (x != null) LazyColumn(contentPadding = PaddingValues(vertical = 8.dp)) {
            item(key = "ramo") { Row(Modifier.fillMaxWidth().clickable(livre) { ramos = true }.padding(20.dp, 12.dp), verticalAlignment = Alignment.CenterVertically) {
                Column(Modifier.weight(1f)) { Text(x.ramo, fontSize = 18.sp, fontWeight = FontWeight.SemiBold); Text(listOfNotNull(if (x.frente > 0) stringResource(R.string.a_enviar, x.frente) else null, if (x.tras > 0) stringResource(R.string.a_receber, x.tras) else null).joinToString(" · ").ifEmpty { stringResource(R.string.trocar_ramo) }, fontSize = 14.sp, color = cores.fraco) }
                Icone(Icones.baixo, cores.fraco, 20.dp)
            } }
            if (ar?.repo != null) item(key = "botoes") { Row(Modifier.padding(horizontal = 20.dp), Arrangement.spacedBy(12.dp)) {
                Borda(stringResource(R.string.receber), livre, Modifier.weight(1f)) { acao("pull") }
                Cheio(stringResource(R.string.enviar_git), livre && x.temCommit && app.gitHub != null, Modifier.weight(1f)) { acao("push") }
            } }
            if (ar != null && ar?.repo == null && app.gitHub != null) item(key = "publica") { Column(Modifier.padding(horizontal = 20.dp)) { Cheio(stringResource(R.string.publicar), livre) { publica = true } } }
            if (dito.isNotEmpty()) item(key = "dito") { Text(dito, Modifier.padding(20.dp, 12.dp), fontSize = 15.sp, lineHeight = 22.sp, color = if (ruim) cores.ruim else cores.fraco) }
            if (x.mudados.isNotEmpty()) item(key = "commit") { Column(Modifier.padding(20.dp, 12.dp), Arrangement.spacedBy(8.dp)) {
                Text(pluralStringResource(R.plurals.mudados, x.mudados.size, x.mudados.size), fontSize = 17.sp, fontWeight = FontWeight.SemiBold)
                Text(x.mudados.take(6).joinToString("\n") + if (x.mudados.size > 6) "\n…" else "", style = Mono, color = cores.fraco)
                OutlinedTextField(mensagem, { mensagem = it }, Modifier.fillMaxWidth(), label = { Text(stringResource(R.string.mensagem_commit)) })
                Row(horizontalArrangement = Arrangement.spacedBy(12.dp), verticalAlignment = Alignment.CenterVertically) { Borda(stringResource(R.string.commit), livre && mensagem.isNotBlank()) { acao("commit", "message" to mensagem.trim()) { mensagem = "" } }; Leve(stringResource(R.string.agente_commit)) { m.envia(c.getString(R.string.pedido_commit)); volta() } }
            } }
            val a = ar; val d = a?.detalhe
            if (a?.repo != null) {
                if (a.erro.isNotEmpty()) item(key = "erro") { Text(a.erro, Modifier.padding(20.dp, 8.dp), color = cores.ruim, fontSize = 15.sp) }
                items(a.execucoes, key = { "e" + it.nome }) { e -> val bom = e.estado == "success"; val mau = e.estado in listOf("failure", "timed_out", "startup_failure")
                    Row(Modifier.fillMaxWidth().clickable { abreNoNavegador(c, e.url) }.heightIn(min = 44.dp).padding(horizontal = 20.dp), verticalAlignment = Alignment.CenterVertically) { if (bom) Icone(Icones.ok, cores.bom, 20.dp) else if (mau) Icone(Icones.x, cores.ruim, 20.dp) else CircularProgressIndicator(Modifier.padding(2.dp).size(16.dp), strokeWidth = 2.dp); Text(e.nome, Modifier.weight(1f).padding(start = 12.dp), fontSize = 15.sp); if (mau) Leve(stringResource(R.string.consertar)) { m.envia(c.getString(R.string.pedido_ci, e.nome, x.ramo)); volta() } } }
                if (a.pr != null) item(key = "pr") { Leve(stringResource(R.string.ver_pr)) { abreNoNavegador(c, a.pr) } }
                else if (d?.podeEnviar == true && x.ramo != d.ramoPadrao && x.temCommit) item(key = "novopr") { Leve(stringResource(R.string.abrir_pr)) { pr = true } }
                if (a.abertas.isNotEmpty()) item(key = "titulo") { Text(stringResource(R.string.abertas), Modifier.padding(20.dp, 20.dp, 20.dp, 4.dp), fontSize = 17.sp, fontWeight = FontWeight.SemiBold) }
                items(a.abertas, key = { "t" + it.numero }) { t -> Row(Modifier.fillMaxWidth().clickable { abreNoNavegador(c, "https://github.com/${a.repo}/issues/${t.numero}") }.padding(20.dp, 10.dp), verticalAlignment = Alignment.CenterVertically) {
                    Column(Modifier.weight(1f)) { Text(t.titulo, fontSize = 15.sp, lineHeight = 21.sp, maxLines = 2, overflow = TextOverflow.Ellipsis); Text("#${t.numero} · ${if (t.ehPr) "PR" else "issue"} · ${t.autor}", fontSize = 13.sp, color = cores.fraco) }
                    // O título é de outra pessoa: no pedido vai só o número, e o agente lê o resto como dado.
                    if (livre) Leve(stringResource(if (t.ehPr) R.string.revisar_pr else R.string.trabalhar)) { if (x.mudados.isNotEmpty()) { dito = c.getString(R.string.antes_commit); ruim = true }
                        else if (t.ehPr) faz("action" to JsonPrimitive("pr"), "number" to JsonPrimitive(t.numero)) { m.envia(c.getString(R.string.pedido_pr, t.numero, a.repo)); volta() }
                        else if ("issue-${t.numero}" in x.ramos) acao("switch", "name" to "issue-${t.numero}") { m.envia(c.getString(R.string.pedido_issue, t.numero, a.repo)); volta() } else acao("branch", "name" to "issue-${t.numero}") { m.envia(c.getString(R.string.pedido_issue, t.numero, a.repo)); volta() } }
                } }
            }
        }
    }
    val x = s?.getOrNull()
    if (ramos && x != null) Ramos(x, { ramos = false }) { nome, novo -> ramos = false; acao(if (novo) "branch" else "switch", "name" to nome) }
    if (publica && x != null) Publica(m.projeto, { publica = false }) { nome, privado -> publica = false; fazendo = true; escopo.launch { try {
        val cheio = app.gitHubApi.criaRepo(nome, privado)
        withContext(Dispatchers.IO) {
            fun muda(vararg p: Pair<String, String>) = r.muda(JsonObject(p.associate { it.first to JsonPrimitive(it.second) }))
            if (!x.temCommit) muda("action" to "commit", "message" to c.getString(R.string.primeiro_commit))
            muda("action" to "set_remote", "url" to "https://github.com/$cheio.git"); muda("action" to "push")
        }
        dito = "https://github.com/$cheio"; ruim = false
    } catch (e: CancellationException) { throw e } catch (e: Exception) { dito = c.diz(e) + if (e is ErroApi && e.codigo == "403") "\n" + c.getString(R.string.falta_permissao) else ""; ruim = true } finally { fazendo = false; vez++ } } }
    val repo = ar?.repo; val d = ar?.detalhe
    if (pr && x != null && repo != null && d != null) NovoPr({ pr = false }) { titulo, texto -> pr = false; fazendo = true; escopo.launch { try { withContext(Dispatchers.IO) { r.muda(JsonObject(mapOf("action" to JsonPrimitive("push")))) }; val url = app.gitHubApi.criaPr(repo, titulo, texto, x.ramo, d.ramoPadrao); dito = url; ruim = false; abreNoNavegador(c, url) } catch (e: CancellationException) { throw e } catch (e: Exception) { dito = c.diz(e); ruim = true } finally { fazendo = false; vez++ } } }
}

/** Tudo junto, e o que falhar não impede o resto: sem permissão de Actions, por exemplo, só some a parte do CI. */
private suspend fun noAr(app: App, repo: String, ramo: String): NoAr = coroutineScope {
    var erro = ""
    suspend fun <T> tenta(principal: Boolean, falha: T, faz: suspend () -> T): T = try { faz() } catch (e: CancellationException) { throw e } catch (e: Exception) { if (principal) erro = app.diz(e); falha }
    val d = async { tenta(true, null) { app.gitHubApi.detalhe(repo) } }; val a = async { tenta(false, emptyList()) { app.gitHubApi.abertas(repo) } }
    val e = async { tenta(false, emptyList()) { app.gitHubApi.execucoes(repo, ramo) } }; val p = async { tenta(false, null) { app.gitHubApi.prDoRamo(repo, ramo) } }
    NoAr(repo, d.await(), a.await(), e.await(), p.await(), erro)
}

@Composable private fun Ramos(s: Repositorio.Situacao, fecha: () -> Unit, vai: (String, Boolean) -> Unit) {
    var q by remember { mutableStateOf("") }
    AlertDialog(fecha, { TextButton(fecha) { Text(stringResource(R.string.cancelar)) } }, title = { Text(stringResource(R.string.trocar_ramo), fontSize = 20.sp) }, text = { Column {
        OutlinedTextField(q, { q = it }, Modifier.fillMaxWidth(), singleLine = true, label = { Text(stringResource(R.string.ramo_nome)) })
        val nome = q.trim()
        if (nome.isNotEmpty() && nome !in s.ramos) TextButton({ vai(nome, true) }) { Text(stringResource(R.string.criar_ramo, nome)) }
        LazyColumn(Modifier.heightIn(max = 300.dp)) { items(s.ramos.filter { nome.lowercase() in it.lowercase() }) { r -> Text(r, Modifier.fillMaxWidth().clickable { if (r == s.ramo) fecha() else vai(r, false) }.padding(vertical = 13.dp), fontSize = 16.sp, fontWeight = if (r == s.ramo) FontWeight.SemiBold else FontWeight.Normal, color = cores.texto) } }
    } })
}
@Composable private fun Publica(sugere: String, fecha: () -> Unit, cria: (String, Boolean) -> Unit) {
    var nome by remember { mutableStateOf(sugere.map { if (it.isLetterOrDigit() && it.code < 128 || it in "-_.") it else '-' }.joinToString("").trim('-')) }; var privado by remember { mutableStateOf(true) }
    AlertDialog(fecha, { TextButton({ cria(nome.trim(), privado) }, enabled = nome.isNotBlank()) { Text(stringResource(R.string.criar)) } }, dismissButton = { TextButton(fecha) { Text(stringResource(R.string.cancelar)) } }, title = { Text(stringResource(R.string.publicar), fontSize = 20.sp) },
        text = { Column { OutlinedTextField(nome, { nome = it }, Modifier.fillMaxWidth(), singleLine = true, label = { Text(stringResource(R.string.nome)) }); Row(Modifier.fillMaxWidth().clickable { privado = !privado }.padding(vertical = 12.dp), verticalAlignment = Alignment.CenterVertically) { Text(stringResource(if (privado) R.string.repo_privado else R.string.repo_publico), Modifier.weight(1f), style = Corpo); Switch(privado, { privado = it }) } } })
}
@Composable private fun NovoPr(fecha: () -> Unit, cria: (String, String) -> Unit) {
    var titulo by remember { mutableStateOf("") }; var texto by remember { mutableStateOf("") }
    AlertDialog(fecha, { TextButton({ cria(titulo.trim(), texto.trim()) }, enabled = titulo.isNotBlank()) { Text(stringResource(R.string.criar)) } }, dismissButton = { TextButton(fecha) { Text(stringResource(R.string.cancelar)) } }, title = { Text(stringResource(R.string.abrir_pr), fontSize = 20.sp) },
        text = { Column { OutlinedTextField(titulo, { titulo = it }, Modifier.fillMaxWidth(), label = { Text(stringResource(R.string.titulo)) }); OutlinedTextField(texto, { texto = it }, Modifier.fillMaxWidth().padding(top = 8.dp), label = { Text(stringResource(R.string.descricao)) }, minLines = 3) } })
}

/** O que o agente sabe além da conversa: as lembranças, que ele escreve, e as skills, que você instala. */
@Composable fun TelaSaberes(m: Motor, loja: () -> Unit, volta: () -> Unit) {
    val app = LocalContext.current.app; val escopo = rememberCoroutineScope()
    var vez by remember { mutableIntStateOf(0) }; var qual by remember { mutableStateOf("") }; var andando by remember { mutableStateOf(false) }; var erro by remember { mutableStateOf("") }; var abre by remember { mutableStateOf<java.io.File?>(null) }
    abre?.let { f -> TelaTexto(f, f.name) { abre = null; vez++ }; return }
    val tudo by produceState(emptyList<Memoria.Lembranca>() to emptyList<Skills.Skill>(), vez) { value = withContext(Dispatchers.IO) { app.memoriaDe(m.projeto).lista() to Skills(app.pastaDe(m.projeto), app.pastaDeSkills).lista } }
    val aprendidas by produceState(emptyList<Aprendidas.Aprendida>(), vez) { value = withContext(Dispatchers.IO) { app.aprendidasDe(m.projeto).lista() } }
    BackHandler { volta() }
    Column(Modifier.fillMaxSize().safeDrawingPadding()) {
        Cabeca(stringResource(R.string.saberes), volta)
        LazyColumn(contentPadding = PaddingValues(bottom = 24.dp)) {
            item { Text(stringResource(R.string.memoria), Modifier.padding(20.dp, 16.dp, 20.dp, 4.dp), fontSize = 17.sp, fontWeight = FontWeight.SemiBold) }
            if (tudo.first.isEmpty()) item { Text(stringResource(R.string.memoria_vazia), Modifier.padding(20.dp, 8.dp), style = Corpo, color = cores.fraco) }
            items(tudo.first, key = { it.arquivo.path }) { l -> LinhaDeRepo(l.nome, l.descricao + if (l.escopo == "general") " · " + stringResource(R.string.todos_projetos) else "") { abre = l.arquivo } }
            if (aprendidas.isNotEmpty()) item { Text(stringResource(R.string.x_aprendidas), Modifier.padding(20.dp, 24.dp, 20.dp, 4.dp), fontSize = 17.sp, fontWeight = FontWeight.SemiBold); Text(stringResource(R.string.x_aprendidas_d), Modifier.padding(20.dp, 4.dp), fontSize = 14.sp, lineHeight = 20.sp, color = cores.fraco) }
            items(aprendidas, key = { "a${it.arquivo.path}" }) { a -> Row(Modifier.fillMaxWidth().clickable { abre = a.arquivo }.padding(20.dp, 8.dp, 4.dp, 8.dp), verticalAlignment = Alignment.CenterVertically) {
                Column(Modifier.weight(1f)) { Text(a.nome, fontSize = 16.sp); Text(a.descricao, fontSize = 14.sp, lineHeight = 19.sp, color = cores.fraco, maxLines = 2, overflow = TextOverflow.Ellipsis); Text(androidx.compose.ui.res.pluralStringResource(R.plurals.x_usos, a.usos, a.usos) + a.provas.firstOrNull()?.let { " · " + stringResource(R.string.x_prova, it) }.orEmpty(), fontSize = 13.sp, color = cores.fraco, maxLines = 1, overflow = TextOverflow.Ellipsis) }
                Cardapio(Icones.pontos, stringResource(R.string.arq_acoes)) { fecha -> Item(R.string.x_versao_antes) { fecha(); escopo.launch { withContext(Dispatchers.IO) { app.aprendidasDe(m.projeto).desfaz(a.nome) }; vez++ } }; Item(R.string.x_esquecer, ruim = true) { fecha(); escopo.launch { withContext(Dispatchers.IO) { app.aprendidasDe(m.projeto).esquece(a.nome) }; vez++ } } } } }
            item { Text("Skills", Modifier.padding(20.dp, 24.dp, 20.dp, 4.dp), fontSize = 17.sp, fontWeight = FontWeight.SemiBold); Text(stringResource(R.string.skills_dica), Modifier.padding(20.dp, 4.dp), fontSize = 14.sp, lineHeight = 20.sp, color = cores.fraco) }
            item { Cheio(stringResource(R.string.achar_skills), modifier = Modifier.padding(20.dp, 8.dp), aoTocar = loja) }
            items(tudo.second, key = { it.pasta.path }) { k -> LinhaDeRepo(k.nome, k.descricao) { abre = k.arquivo } }
            item { Column(Modifier.padding(20.dp, 12.dp), Arrangement.spacedBy(8.dp)) {
                OutlinedTextField(qual, { qual = it }, Modifier.fillMaxWidth(), singleLine = true, label = { Text(stringResource(R.string.dono_nome)) })
                Borda(stringResource(if (andando) R.string.carregando else R.string.instalar_skills), qual.isNotBlank() && !andando) { andando = true; erro = ""; escopo.launch { try { app.instalaSkills(qual); qual = "" } catch (e: CancellationException) { throw e } catch (e: Exception) { erro = app.diz(e) } finally { andando = false; vez++ } } }
                if (erro.isNotEmpty()) Text(erro, color = cores.ruim, fontSize = 15.sp)
            } }
            items(app.colecoes(vez), key = { "c$it" }) { n -> Row(Modifier.fillMaxWidth().padding(20.dp, 4.dp), verticalAlignment = Alignment.CenterVertically) { Text(n, Modifier.weight(1f), fontSize = 15.sp); Leve(stringResource(R.string.remover)) { app.removeSkills(n); vez++ } } }
        }
    }
}
