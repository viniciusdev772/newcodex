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
import androidx.compose.ui.draw.drawBehind
import androidx.compose.ui.geometry.Offset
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
    val b = app.baixando; val q = procura.trim(); val escolhendo = b == null
    Pagina(stringResource(R.string.clonar), volta, meus == null && escolhendo, topo = if (escolhendo) ({ Procura(procura, stringResource(R.string.buscar_repo), Modifier.padding(16.dp, 0.dp, 16.dp, 6.dp)) { procura = it } }) else null) {
        if (b != null) { val falhou = b.erro.isNotEmpty()
            item { Resumo(if (falhou) Icones.erro else Icones.desce, b.nome, if (falhou) b.erro else stringResource(R.string.pode_sair), if (falhou) cores.ruim else cores.azul, if (falhou) null else b.quanto / 100f, if (b.quanto > 0) "${b.quanto}%" else "") { Borda(stringResource(if (falhou) R.string.voltar else R.string.cancelar), modifier = Modifier.fillMaxWidth()) { app.largaDownload() } } }
            return@Pagina }
        val direto = runCatching { Repositorio.enderecoDe(q) }.getOrNull()
        if (direto != null) item(key = "direto") { Cartao { Linha({ Placa(Icones.desce, cores.azul) }, q, stringResource(R.string.baixar_este), aoTocar = { app.baixa(q) }) { Icone(Icones.frente, cores.fraco, 18.dp) } } }
        if (conta == null) item(key = "conta") { Resumo(Icones.pessoa, stringResource(R.string.com_github), stringResource(R.string.para_privados)) { Cheio(stringResource(R.string.d_conectar), modifier = Modifier.fillMaxWidth(), aoTocar = contas) } }
        if (erro.isNotEmpty()) item(key = "erro") { Alerta(erro) }
        val seus = meus.orEmpty().filter { q.isEmpty() || q.lowercase() in it.nome.lowercase() }
        if (seus.isNotEmpty()) { item(key = "seus") { Parte(stringResource(R.string.d_seus)) }; items(seus, key = { "m" + it.nome }) { r -> DoRepo(r) { app.baixa(r.nome) } } }
        val outros = achados.filter { a -> seus.none { it.nome == a.nome } }
        if (outros.isNotEmpty()) { item(key = "publicos") { Parte(stringResource(R.string.publicos)) }; items(outros, key = { "p" + it.nome }) { r -> DoRepo(r) { app.baixa(r.nome) } } }
        if (conta != null && meus != null && seus.isEmpty() && outros.isEmpty() && direto == null) item { Vazio(Icones.lupa, stringResource(R.string.arq_nada)) }
    }
}
@Composable private fun DoRepo(r: GitHubApi.Repo, aoTocar: () -> Unit) = Cartao { Linha({ Placa(r.nome.substringAfter('/')) }, r.nome.substringAfter('/'), listOf(r.nome.substringBefore('/'), r.linguagem, r.descricao).filter { it.isNotEmpty() }.joinToString(" · "), aoTocar = aoTocar) { if (r.privado) Selo(stringResource(R.string.privado), cores.fraco) else Icone(Icones.desce, cores.fraco, 18.dp) } }

private class NoAr(val repo: String?, val detalhe: GitHubApi.Detalhe?, val abertas: List<GitHubApi.Tarefa>, val execucoes: List<GitHubApi.Execucao>, val pr: String?, val erro: String)
private class Aqui(val s: Repositorio.Situacao, val historia: List<Repositorio.Commit>)

/** O repositório do projeto: em que ramo se está, o que falta enviar e o que há para fazer no GitHub. */
@Composable fun TelaGitHub(m: Motor, revisa: () -> Unit, volta: () -> Unit) {
    val c = LocalContext.current; val app = c.app; val escopo = rememberCoroutineScope()
    val r = remember(m) { Repositorio(app.pastaDe(m.projeto).canonicalFile) { app.gitHub } }
    var vez by remember { mutableIntStateOf(0) }; var fazendo by remember { mutableStateOf(false) }; var dito by remember { mutableStateOf("") }; var ruim by remember { mutableStateOf(false) }
    var ramos by remember { mutableStateOf(false) }; var mensagem by remember { mutableStateOf("") }; var pr by remember { mutableStateOf(false) }; var publica by remember { mutableStateOf(false) }
    val s by produceState<Result<Aqui>?>(null, vez, m.trabalhando) { value = withContext(Dispatchers.IO) { runCatching { Aqui(r.situacao(), runCatching { r.historia() }.getOrDefault(emptyList())) } } }
    val ramo = s?.getOrNull()?.s?.ramo
    val ar by produceState<NoAr?>(null, vez, ramo) { if (ramo != null) value = withContext(Dispatchers.IO) { val repo = r.noGitHub(); if (repo == null) NoAr(null, null, emptyList(), emptyList(), null, "") else noAr(app, repo, ramo) } }
    /** Um botão de cada vez, e o resultado em palavras. Vários passos param no primeiro que falhar, e o que já foi feito é dito. */
    fun faz(vararg passos: Map<String, JsonElement>, depois: () -> Unit = {}) { fazendo = true; escopo.launch { val linhas = ArrayList<String>()
        try { withContext(Dispatchers.IO) { for (p in passos) { val antes = linhas.size; val feito = r.muda(JsonObject(p)) { chave, args -> c.emFrase(chave, args)?.let { linhas += it } }; if (linhas.size == antes) linhas += feito } }; dito = linhas.joinToString("\n"); ruim = false; depois() }
        catch (e: CancellationException) { throw e } catch (e: Exception) { dito = (linhas + c.diz(e)).joinToString("\n"); ruim = true } finally { fazendo = false; vez++; m.mudouRamo() } } }
    fun acao(a: String, vararg p: Pair<String, String>, depois: () -> Unit = {}) = faz(mapOf("action" to JsonPrimitive(a)) + p.associate { it.first to JsonPrimitive(it.second) }, depois = depois)
    val livre = !fazendo && !m.trabalhando
    LaunchedEffect(s?.getOrNull()?.s?.mudados?.isEmpty()) { if (s?.getOrNull()?.s?.mudados?.isEmpty() == true) mensagem = "" } // foi no commit, mesmo que o envio tenha falhado
    val a = ar; val repo = a?.repo; val situacao = s?.getOrNull()?.s; val comConta = app.gitHub != null
    Pagina(stringResource(R.string.git_github), volta, fazendo || s == null, acoes = { if (repo != null) IconButton({ abreNoNavegador(c, "https://github.com/$repo") }) { Icone(Icones.pagina, dito = stringResource(R.string.abrir_site)) } }) {
        if (s != null && situacao == null) { item { Vazio(Icones.ramo, stringResource(R.string.d_sem_git), stringResource(R.string.sem_git)) { Spacer(Modifier.height(8.dp)); Cheio(stringResource(R.string.criar_git), livre, Modifier.fillMaxWidth()) { acao("init") } } }; if (dito.isNotEmpty()) item { Alerta(dito) } }
        val x = situacao ?: return@Pagina
        item(key = "ramo") { Cartao { Column(Modifier.padding(bottom = if (repo != null || a != null && comConta) 14.dp else 0.dp)) {
            Linha({ Placa(Icones.ramo, cores.azul) }, x.ramo.ifEmpty { "HEAD" }, repo ?: app.nomeDe(m.projeto), aoTocar = { if (livre) ramos = true }) { if (x.mudados.isEmpty() && x.frente == 0 && x.tras == 0 && x.temCommit) Selo(stringResource(R.string.d_em_dia), cores.bom); Icone(Icones.baixo, cores.fraco, 20.dp) }
            if (repo != null) Row(Modifier.padding(horizontal = 14.dp), Arrangement.spacedBy(10.dp)) {
                Borda(if (x.tras > 0) "${stringResource(R.string.receber)} (${x.tras})" else stringResource(R.string.receber), livre, Modifier.weight(1f)) { acao("pull") }
                Cheio(if (x.frente > 0) "${stringResource(R.string.enviar_git)} (${x.frente})" else stringResource(R.string.enviar_git), livre && x.temCommit && comConta, Modifier.weight(1f)) { acao("push") } }
            else if (a != null && comConta) Column(Modifier.padding(horizontal = 14.dp)) { Cheio(stringResource(R.string.publicar), livre, Modifier.fillMaxWidth()) { publica = true } }
        } } }
        if (dito.isNotEmpty()) item(key = "dito") { if (ruim) Alerta(dito) else Nota(dito) }
        if (x.mudados.isNotEmpty()) { item(key = "mudou") { Parte(pluralStringResource(R.plurals.mudados, x.mudados.size, x.mudados.size)) { if (m.mudancas.isNotEmpty()) TextButton(revisa) { Text(stringResource(R.string.d_revisar), fontSize = 14.sp) } } }
            item(key = "commit") { var todos by remember { mutableStateOf(false) }
                Cartao { Column(Modifier.padding(vertical = 8.dp)) { for (f in if (todos) x.mudados else x.mudados.take(6)) Row(Modifier.fillMaxWidth().padding(16.dp, 6.dp), verticalAlignment = Alignment.CenterVertically) { val (letra, cor) = if (f in x.novos) "+" to cores.bom else if (f in x.sumidos) "−" to cores.ruim else "~" to cores.numero
                        Text(letra, Modifier.width(22.dp), style = Mono, fontWeight = FontWeight.SemiBold, color = cor); Text(f, Modifier.weight(1f), style = Mono, maxLines = 1, overflow = TextOverflow.StartEllipsis) }
                    if (x.mudados.size > 6) Box(Modifier.padding(horizontal = 6.dp)) { Leve(if (todos) stringResource(R.string.ver_menos) else stringResource(R.string.g_ver_mais, x.mudados.size - 6)) { todos = !todos } } }
                    Column(Modifier.padding(14.dp, 0.dp, 14.dp, 10.dp), Arrangement.spacedBy(10.dp)) { Campo(mensagem, { mensagem = it }, stringResource(R.string.mensagem_commit)); val vale = livre && mensagem.isNotBlank(); val commit = mapOf("action" to JsonPrimitive("commit"), "message" to JsonPrimitive(mensagem.trim()))
                        if (repo != null && comConta) Row(horizontalArrangement = Arrangement.spacedBy(10.dp)) { Borda(stringResource(R.string.commit), vale, Modifier.weight(0.8f)) { faz(commit) { mensagem = "" } }; Cheio(stringResource(R.string.d_commit_envia), vale, Modifier.weight(1.2f)) { faz(commit, mapOf("action" to JsonPrimitive("push"))) { mensagem = "" } } }
                        else Cheio(stringResource(R.string.commit), vale, Modifier.fillMaxWidth()) { faz(commit) { mensagem = "" } }
                        Leve(stringResource(R.string.agente_commit)) { m.envia(c.getString(R.string.pedido_commit)); volta() } } } } }
        if (repo != null) { val d = a.detalhe
            if (a.erro.isNotEmpty()) item(key = "erro") { Alerta(a.erro) }
            if (a.execucoes.isNotEmpty()) { item(key = "ci") { Parte("Actions") }; item(key = "execucoes") { Cartao { a.execucoes.forEachIndexed { i, e -> if (i > 0) Risca(); val bom = e.estado == "success"; val mau = e.estado in listOf("failure", "timed_out", "startup_failure")
                Linha({ if (bom) Placa(Icones.ok, cores.bom) else if (mau) Placa(Icones.x, cores.ruim) else Box(Modifier.size(44.dp), Alignment.Center) { Gira(22.dp) } }, e.nome, aoTocar = { abreNoNavegador(c, e.url) }) { if (mau) Leve(stringResource(R.string.consertar)) { m.envia(c.getString(R.string.pedido_ci, e.nome, x.ramo)); volta() } else Icone(Icones.frente, cores.fraco, 18.dp) } } } } }
            if (a.pr != null) item(key = "pr") { Cartao { LinhaDoCartao(Icones.ramo, stringResource(R.string.ver_pr)) { abreNoNavegador(c, a.pr) } } }
            else if (d?.podeEnviar == true && x.ramo != d.ramoPadrao && x.temCommit) item(key = "novopr") { Cartao { LinhaDoCartao(Icones.mais, stringResource(R.string.abrir_pr), forte = true) { pr = true } } }
            if (a.abertas.isNotEmpty()) { item(key = "titulo") { Parte(stringResource(R.string.abertas)) }
                items(a.abertas, key = { "t" + it.numero }) { t -> Cartao { Column(Modifier.fillMaxWidth().clickable { abreNoNavegador(c, "https://github.com/${a.repo}/issues/${t.numero}") }.padding(16.dp, 14.dp, 16.dp, if (livre) 6.dp else 14.dp), Arrangement.spacedBy(8.dp)) {
                    Row(Modifier.fillMaxWidth(), Arrangement.spacedBy(8.dp), Alignment.CenterVertically) { Selo(if (t.ehPr) "PR" else "issue", if (t.ehPr) cores.palavra else cores.bom); Text("#${t.numero} · ${t.autor}", fontSize = 13.sp, color = cores.fraco, maxLines = 1, overflow = TextOverflow.Ellipsis) }
                    Text(t.titulo, fontSize = 16.sp, lineHeight = 22.sp, fontWeight = FontWeight.Medium, maxLines = 3, overflow = TextOverflow.Ellipsis)
                    // O título é de outra pessoa: no pedido vai só o número, e o agente lê o resto como dado.
                    if (livre) Leve(stringResource(if (t.ehPr) R.string.revisar_pr else R.string.trabalhar)) { if (x.mudados.isNotEmpty()) { dito = c.getString(R.string.antes_commit); ruim = true }
                        else if (t.ehPr) faz(mapOf("action" to JsonPrimitive("pr"), "number" to JsonPrimitive(t.numero))) { m.envia(c.getString(R.string.pedido_pr, t.numero, a.repo)); volta() }
                        else acao(if ("issue-${t.numero}" in x.ramos) "switch" else "branch", "name" to "issue-${t.numero}") { m.envia(c.getString(R.string.pedido_issue, t.numero, a.repo)); volta() } }
                } } } }
        }
        val historia = s?.getOrNull()?.historia.orEmpty()
        if (historia.isNotEmpty()) { item(key = "commits") { Parte(stringResource(R.string.d_commits)) }
            item(key = "historia") { Cartao { Column(Modifier.padding(vertical = 6.dp)) { historia.forEachIndexed { i, h -> val azul = cores.azul; val linha = cores.linha; val enviado = i >= x.frente || repo == null
                Row(Modifier.fillMaxWidth().then(if (repo != null && enviado) Modifier.clickable { abreNoNavegador(c, "https://github.com/$repo/commit/${h.id}") } else Modifier).height(IntrinsicSize.Min).padding(horizontal = 16.dp)) {
                    // A linha do tempo.
                    Box(Modifier.width(18.dp).fillMaxHeight().drawBehind { val m2 = size.width / 2 - 2.dp.toPx(); val y = 19.dp.toPx(); if (i > 0) drawLine(linha, Offset(m2, 0f), Offset(m2, y), 2.dp.toPx()); if (i < historia.lastIndex) drawLine(linha, Offset(m2, y), Offset(m2, size.height), 2.dp.toPx()); drawCircle(azul, 5.dp.toPx(), Offset(m2, y)) })
                    Column(Modifier.weight(1f).padding(start = 12.dp, top = 8.dp, bottom = 8.dp)) { Text(h.titulo, fontSize = 15.sp, lineHeight = 21.sp, maxLines = 2, overflow = TextOverflow.Ellipsis); Row(Modifier.padding(top = 2.dp), Arrangement.spacedBy(8.dp), Alignment.CenterVertically) { Text("${h.id.take(7)} · ${h.autor} · ${haQuanto(app, h.quando)}", Modifier.weight(1f, false), fontSize = 13.sp, lineHeight = 18.sp, color = cores.fraco, maxLines = 1, overflow = TextOverflow.Ellipsis); if (!enviado) Selo(stringResource(R.string.d_so_aqui), cores.numero) } } } } } } } }
    }
    val x = situacao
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
    val d = ar?.detalhe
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
    Caixinha(fecha, { TextButton(fecha) { Text(stringResource(R.string.cancelar)) } }, title = { Text(stringResource(R.string.trocar_ramo), fontSize = 20.sp) }, text = { Column {
        OutlinedTextField(q, { q = it }, Modifier.fillMaxWidth(), singleLine = true, label = { Text(stringResource(R.string.ramo_nome)) })
        val nome = q.trim()
        if (nome.isNotEmpty() && nome !in s.ramos) TextButton({ vai(nome, true) }) { Text(stringResource(R.string.criar_ramo, nome)) }
        LazyColumn(Modifier.heightIn(max = 300.dp)) { items(s.ramos.filter { nome.lowercase() in it.lowercase() }) { r -> Text(r, Modifier.fillMaxWidth().clickable { if (r == s.ramo) fecha() else vai(r, false) }.padding(vertical = 13.dp), fontSize = 16.sp, fontWeight = if (r == s.ramo) FontWeight.SemiBold else FontWeight.Normal, color = cores.texto) } }
    } })
}
@Composable private fun Publica(sugere: String, fecha: () -> Unit, cria: (String, Boolean) -> Unit) {
    var nome by remember { mutableStateOf(sugere.map { if (it.isLetterOrDigit() && it.code < 128 || it in "-_.") it else '-' }.joinToString("").trim('-')) }; var privado by remember { mutableStateOf(true) }
    Caixinha(fecha, { TextButton({ cria(nome.trim(), privado) }, enabled = nome.isNotBlank()) { Text(stringResource(R.string.criar)) } }, dismissButton = { TextButton(fecha) { Text(stringResource(R.string.cancelar)) } }, title = { Text(stringResource(R.string.publicar), fontSize = 20.sp) },
        text = { Column { OutlinedTextField(nome, { nome = it }, Modifier.fillMaxWidth(), singleLine = true, label = { Text(stringResource(R.string.nome)) }); Row(Modifier.fillMaxWidth().clickable { privado = !privado }.padding(vertical = 12.dp), verticalAlignment = Alignment.CenterVertically) { Text(stringResource(if (privado) R.string.repo_privado else R.string.repo_publico), Modifier.weight(1f), style = Corpo); Switch(privado, { privado = it }) } } })
}
@Composable private fun NovoPr(fecha: () -> Unit, cria: (String, String) -> Unit) {
    var titulo by remember { mutableStateOf("") }; var texto by remember { mutableStateOf("") }
    Caixinha(fecha, { TextButton({ cria(titulo.trim(), texto.trim()) }, enabled = titulo.isNotBlank()) { Text(stringResource(R.string.criar)) } }, dismissButton = { TextButton(fecha) { Text(stringResource(R.string.cancelar)) } }, title = { Text(stringResource(R.string.abrir_pr), fontSize = 20.sp) },
        text = { Column { OutlinedTextField(titulo, { titulo = it }, Modifier.fillMaxWidth(), label = { Text(stringResource(R.string.titulo)) }); OutlinedTextField(texto, { texto = it }, Modifier.fillMaxWidth().padding(top = 8.dp), label = { Text(stringResource(R.string.descricao)) }, minLines = 3) } })
}

/** O que o agente sabe além da conversa: as lembranças, que ele escreve, e as skills, que você instala. */
@Composable fun TelaSaberes(m: Motor, loja: () -> Unit, volta: () -> Unit) {
    val app = LocalContext.current.app; val escopo = rememberCoroutineScope()
    var vez by remember { mutableIntStateOf(0) }; var qual by remember { mutableStateOf("") }; var andando by remember { mutableStateOf(false) }; var erro by remember { mutableStateOf("") }; var abre by remember { mutableStateOf<java.io.File?>(null) }
    abre?.let { f -> TelaTexto(f, f.name) { abre = null; vez++ }; return }
    val tudo by produceState(emptyList<Memoria.Lembranca>() to emptyList<Skills.Skill>(), vez) { value = withContext(Dispatchers.IO) { app.memoriaDe(m.projeto).lista() to Skills(app.pastaDe(m.projeto), app.pastaDeSkills).lista } }
    val aprendidas by produceState(emptyList<Aprendidas.Aprendida>(), vez) { value = withContext(Dispatchers.IO) { app.aprendidasDe(m.projeto).lista() } }
    var aba by androidx.compose.runtime.saveable.rememberSaveable { mutableIntStateOf(0) }; val (lembrancas, skills) = tudo; var daqui by remember { mutableStateOf(false) }
    Pagina(stringResource(R.string.saberes), volta, andando, topo = { Box(Modifier.padding(16.dp, 0.dp, 16.dp, 6.dp)) { Segmentos(listOf(0, 1, 2), aba, { stringResource(listOf(R.string.memoria, R.string.d_aprendido, R.string.d_skills)[it]) }) { aba = it } } },
        pe = if (aba == 2) ({ Cheio(stringResource(R.string.achar_skills), modifier = Modifier.fillMaxWidth(), aoTocar = loja) }) else null) {
        when (aba) {
            0 -> if (lembrancas.isEmpty()) item { Vazio(Icones.livro, stringResource(R.string.d_memoria_vazia), stringResource(R.string.memoria_vazia)) }
                else items(lembrancas, key = { it.arquivo.path }) { l -> Cartao { Linha({ Placa(Icones.livro, cores.azul) }, l.nome, l.descricao, linhas = 3, aoTocar = { abre = l.arquivo }) { if (l.escopo == "general") Selo(stringResource(R.string.todos_projetos), cores.fraco) else Icone(Icones.frente, cores.fraco, 18.dp) } } }
            1 -> { if (aprendidas.isEmpty()) item { Vazio(Icones.estrela, stringResource(R.string.d_aprendido_vazio), stringResource(R.string.x_aprendidas_d)) } else item { Nota(stringResource(R.string.x_aprendidas_d)) }
                items(aprendidas, key = { "a${it.arquivo.path}" }) { a -> Cartao { Linha({ Placa(Icones.estrela, cores.bom) }, a.nome, a.descricao + "\n" + pluralStringResource(R.plurals.x_usos, a.usos, a.usos) + a.provas.firstOrNull()?.let { " · " + stringResource(R.string.x_prova, it) }.orEmpty(), linhas = 4, aoTocar = { abre = a.arquivo }) {
                    Cardapio(Icones.pontos, stringResource(R.string.arq_acoes)) { fecha -> Item(R.string.x_versao_antes) { fecha(); escopo.launch { withContext(Dispatchers.IO) { app.aprendidasDe(m.projeto).desfaz(a.nome) }; vez++ } }; Item(R.string.x_esquecer, ruim = true) { fecha(); escopo.launch { withContext(Dispatchers.IO) { app.aprendidasDe(m.projeto).esquece(a.nome) }; vez++ } } } } } } }
            else -> { if (skills.isEmpty()) item { Vazio(Icones.estrela, stringResource(R.string.d_skills_vazio), stringResource(R.string.skills_dica)) } else item { Nota(stringResource(R.string.skills_dica)) }
                if (erro.isNotEmpty()) item { Alerta(erro) }
                items(skills, key = { it.pasta.path }) { k -> Cartao { Linha({ Placa(k.nome) }, k.nome, k.descricao, aoTocar = { abre = k.arquivo }) { Icone(Icones.frente, cores.fraco, 18.dp) } } }
                item { Cartao { LinhaDoCartao(Icones.ramo, stringResource(R.string.d_de_um_repo), stringResource(R.string.dono_nome), seta = if (daqui) Icones.baixo else Icones.frente) { daqui = !daqui }
                    Abre(daqui) { Column(Modifier.padding(16.dp, 4.dp, 16.dp, 16.dp), Arrangement.spacedBy(10.dp)) { Campo(qual, { qual = it }, stringResource(R.string.dono_nome)); Cheio(stringResource(if (andando) R.string.carregando else R.string.instalar_skills), qual.isNotBlank() && !andando, Modifier.fillMaxWidth()) { andando = true; erro = ""; escopo.launch { try { app.instalaSkills(qual); qual = ""; daqui = false } catch (e: CancellationException) { throw e } catch (e: Exception) { erro = app.diz(e) } finally { andando = false; vez++ } } } } } } }
                val colecoes = app.colecoes(vez); if (colecoes.isNotEmpty()) { item { Parte(stringResource(R.string.d_colecoes)) }; item { Cartao { colecoes.forEachIndexed { i, n -> if (i > 0) Risca(); Linha({ Placa(Icones.pasta, cores.fraco) }, n) { Leve(stringResource(R.string.remover)) { app.removeSkills(n); vez++ } } } } } } }
        }
    }
}
