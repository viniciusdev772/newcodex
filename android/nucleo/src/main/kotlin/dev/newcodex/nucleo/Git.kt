package dev.newcodex.nucleo

import java.io.ByteArrayOutputStream
import java.io.File
import java.time.Instant
import java.time.ZoneId
import java.time.format.DateTimeFormatter
import org.eclipse.jgit.api.CreateBranchCommand.SetupUpstreamMode
import org.eclipse.jgit.api.Git
import org.eclipse.jgit.api.TransportCommand
import org.eclipse.jgit.diff.DiffFormatter
import org.eclipse.jgit.lib.*
import org.eclipse.jgit.storage.file.FileBasedConfig
import org.eclipse.jgit.transport.PushResult
import org.eclipse.jgit.transport.RemoteRefUpdate
import org.eclipse.jgit.transport.URIish
import org.eclipse.jgit.transport.UsernamePasswordCredentialsProvider
import org.eclipse.jgit.treewalk.EmptyTreeIterator
import org.eclipse.jgit.treewalk.FileTreeIterator
import org.eclipse.jgit.treewalk.filter.PathFilter
import org.eclipse.jgit.util.FS
import org.eclipse.jgit.util.SystemReader

/** A conta do GitHub que a pessoa conectou. O token só vai para github.com, por HTTPS. */
class GitHub(val login: String, val id: Long, val token: String, val vence: String = "") {
    /** O endereço que o GitHub dá para não expor o e-mail de ninguém. */
    val email get() = "$id+$login@users.noreply.github.com"
}

/** O Git do projeto, pelo JGit: no Android não há o programa `git`. */
class Repositorio(private val raiz: File, private val conta: () -> GitHub?) {
    companion object {
        /** Sem ler configuração de fora do projeto: não há uma no aparelho, e o JGit procuraria em pastas proibidas. */
        private val prepara by lazy {
            val padrao = SystemReader.getInstance()
            SystemReader.setInstance(object : SystemReader() {
                private fun vazia(pai: Config?, fs: FS?) = object : FileBasedConfig(pai, null, fs) { override fun load() {}; override fun save() {}; override fun isOutdated() = false }
                override fun getHostname() = "localhost"
                override fun getenv(variable: String?): String? = null
                override fun getProperty(key: String?): String? = padrao.getProperty(key)
                override fun openUserConfig(parent: Config?, fs: FS?) = vazia(parent, fs).apply { setInt("gc", null, "auto", 0) }
                override fun openSystemConfig(parent: Config?, fs: FS?) = vazia(parent, fs)
                override fun openJGitConfig(parent: Config?, fs: FS?) = vazia(parent, fs)
                override fun getCurrentTime() = padrao.currentTime
                override fun getTimezone(`when`: Long) = padrao.getTimezone(`when`)
            })
            // Memória de celular: guarda pouco em cache, e um arquivo grande é lido aos pedaços em vez de inteiro.
            org.eclipse.jgit.storage.file.WindowCacheConfig().apply { packedGitLimit = 8L shl 20; deltaBaseCacheLimit = 4 shl 20; streamFileThreshold = 4 shl 20 }.install()
        }
        private fun ehGitHub(url: String?) = url != null && runCatching { URIish(url) }.getOrNull()?.let { it.scheme == "https" && it.host.equals("github.com", true) } == true
        private fun <C : TransportCommand<C, *>> C.com(conta: GitHub?, url: String?): C = apply { setTimeout(60); if (conta != null && ehGitHub(url)) setCredentialsProvider(UsernamePasswordCredentialsProvider("x-access-token", conta.token)) }

        /** Aceita "dono/nome" do GitHub ou um endereço https. */
        fun enderecoDe(quer: String): String = quer.trim().removeSuffix("/").let { q ->
            val url = if (q.split('/').let { p -> p.size == 2 && p.all { it.isNotEmpty() } } && ':' !in q) "https://github.com/$q.git" else q
            if (!url.startsWith("https://")) throw PedidoRuim("only https addresses", "so_https")
            url
        }
        /** Quantos commits vêm ao baixar: o bastante para ver o que mudou há pouco. O resto, `full_history` busca. */
        const val HISTORIA = 30
        fun clona(url: String, pasta: File, conta: GitHub?, anda: (Int) -> Unit = {}) {
            prepara
            val monitor = object : BatchingProgressMonitor() {
                override fun onUpdate(taskName: String, workCurr: Int) {}
                override fun onEndTask(taskName: String, workCurr: Int) {}
                override fun onUpdate(taskName: String, workCurr: Int, workTotal: Int, percentDone: Int) { if (taskName.startsWith("Receiving")) anda(percentDone) }
                override fun onEndTask(taskName: String, workCurr: Int, workTotal: Int, percentDone: Int) {}
                override fun isCancelled() = Thread.currentThread().isInterrupted
            }
            Git.cloneRepository().setURI(url).setDirectory(pasta).setProgressMonitor(monitor).setDepth(HISTORIA).com(conta, url).call().close()
        }

        /** O ramo atual, sem abrir o repositório: a tela pergunta isso toda hora. */
        fun ramoDe(raiz: File): String? = runCatching { raiz.resolve(".git/HEAD").readText().trim() }.getOrNull()?.let { if (it.startsWith("ref: refs/heads/")) it.removePrefix("ref: refs/heads/") else it.take(7) }
    }

    /** "dono/nome", quando o projeto veio do GitHub. */
    fun noGitHub(): String? = runCatching { git { g -> url(g.repository)?.takeIf(::ehGitHub)?.let { URIish(it).path.trim('/').removeSuffix(".git") } } }.getOrNull()
    private val raso get() = raiz.resolve(".git/shallow").isFile

    class Situacao(val ramo: String, val frente: Int, val tras: Int, val mudados: List<String>, val ramos: List<String>, val temCommit: Boolean, /** Os que nasceram e os que sumiram; o resto de `mudados` mudou por dentro. */ val novos: Set<String> = emptySet(), val sumidos: Set<String> = emptySet())
    fun situacao(): Situacao = git { g ->
        val r = g.repository; val s = g.status().call(); val t = BranchTrackingStatus.of(r, r.branch.orEmpty())
        val longe = g.branchList().setListMode(org.eclipse.jgit.api.ListBranchCommand.ListMode.ALL).call().map { it.name }.filter { !it.endsWith("/HEAD") }.map { it.removePrefix("refs/heads/").removePrefix("refs/remotes/origin/") }
        Situacao(r.branch.orEmpty(), t?.aheadCount ?: 0, t?.behindCount ?: 0, (s.added + s.changed + s.modified + s.removed + s.missing + s.untracked + s.conflicting).distinct().sorted(), longe.distinct().sorted(), r.resolve("HEAD") != null, s.added + s.untracked, s.removed + s.missing)
    }
    class Commit(val id: String, val titulo: String, val autor: String, val quando: Long)
    /** Os últimos commits do ramo, do mais novo para o mais antigo. */
    fun historia(quantos: Int = 8): List<Commit> = git { g -> if (g.repository.resolve("HEAD") == null) emptyList() else g.log().setMaxCount(quantos).call().map { Commit(it.name, it.shortMessage, it.authorIdent.name, it.commitTime * 1000L) } }
    /** O começo da conversa: onde se está, para o modelo não gastar uma chamada perguntando. */
    fun resumo(): String? = runCatching { le(kotlinx.serialization.json.buildJsonObject { put("what", kotlinx.serialization.json.JsonPrimitive("status")) }).lines().let { l -> (l.take(30) + if (l.size > 30) listOf("[${l.size - 30} more]") else emptyList()).joinToString("\n") } }.getOrNull()
        ?.let { "Git status when the session started (changes here belong to the user):\n$it" + (noGitHub()?.let { r -> "\nGitHub repository: $r" } ?: "") + if (raso) "\nOnly the latest commits were downloaded." else "" }

    private fun <T> git(faz: (Git) -> T): T {
        prepara
        if (!raiz.resolve(".git").exists()) throw PedidoRuim("this project is not a Git repository; git_write with action init creates one", "sem_git")
        return Git.open(raiz).use(faz)
    }
    private fun url(r: Repository) = r.config.getString("remote", "origin", "url")
    private fun corta(r: Repository, c: String?) = c?.takeIf { it.isNotEmpty() && it != "." }?.let { raiz.resolve(it).normalize().relativeTo(raiz).invariantSeparatorsPath }

    fun le(a: Args): String = git { g ->
        val r = g.repository
        val onde = corta(r, a.texto("path"))
        when (a.texto("what")) {
            "status" -> {
                val s = g.status().apply { if (onde != null) addPath(onde) }.call()
                val ramo = r.branch.orEmpty()
                val rastro = BranchTrackingStatus.of(r, ramo)
                val linhas = buildList {
                    add("On branch $ramo" + (rastro?.let { " (ahead ${it.aheadCount}, behind ${it.behindCount} of ${it.remoteTrackingBranch.removePrefix("refs/remotes/")})" } ?: ""))
                    s.conflicting.sorted().forEach { add("CONFLICT $it") }
                    (s.added).sorted().forEach { add("A $it") }; (s.changed + s.modified).sorted().forEach { add("M $it") }; (s.removed + s.missing).sorted().forEach { add("D $it") }
                    s.untracked.sorted().forEach { add("? $it") }
                }
                linhas.joinToString("\n") + if (linhas.size == 1) "\nNothing to commit." else ""
            }
            "diff" -> {
                val saida = ByteArrayOutputStream()
                DiffFormatter(saida).use { f ->
                    f.setRepository(r)
                    if (onde != null) f.pathFilter = PathFilter.create(onde)
                    val antes = r.resolve("HEAD^{tree}")
                    r.newObjectReader().use { leitor ->
                        val velho = if (antes == null) EmptyTreeIterator() else org.eclipse.jgit.treewalk.CanonicalTreeParser(null, leitor, antes)
                        // Só o que o Git já acompanha: os novos aparecem no status.
                        val novos = g.status().call().untracked
                        f.format(f.scan(velho, FileTreeIterator(r)).filter { it.newPath !in novos })
                    }
                }
                saida.toString("UTF-8").ifEmpty { "No changes in tracked files." }
            }
            "log" -> {
                if (r.resolve("HEAD") == null) return@git "No commits yet."
                val data = DateTimeFormatter.ofPattern("yyyy-MM-dd HH:mm").withZone(ZoneId.systemDefault())
                g.log().setMaxCount((a.inteiro("count") ?: 20).coerceIn(1, 200)).apply { if (onde != null) addPath(onde) }.call().joinToString("\n") { "${it.name.take(9)} ${data.format(Instant.ofEpochSecond(it.commitTime.toLong()))} ${it.authorIdent.name}: ${it.shortMessage}" } + if (raso) "\n[Only the latest commits were downloaded; git_write with full_history gets the rest.]" else ""
            }
            "show" -> {
                val id = r.resolve(a.texto("commit") ?: "HEAD") ?: throw IllegalArgumentException("commit not found")
                org.eclipse.jgit.revwalk.RevWalk(r).use { w ->
                    val c = w.parseCommit(id)
                    val saida = ByteArrayOutputStream()
                    DiffFormatter(saida).use { f -> f.setRepository(r); if (onde != null) f.pathFilter = PathFilter.create(onde); f.format(c.parents.firstOrNull()?.let { runCatching { w.parseCommit(it) }.getOrNull() }?.tree, c.tree) }
                    "${c.name}\n${c.authorIdent.name}, ${Instant.ofEpochSecond(c.commitTime.toLong())}\n\n${c.fullMessage.trim()}\n\n" + saida.toString("UTF-8")
                }
            }
            "branches" -> g.branchList().setListMode(org.eclipse.jgit.api.ListBranchCommand.ListMode.ALL).call().joinToString("\n") { (if (it.name == r.fullBranch) "* " else "  ") + it.name.removePrefix("refs/heads/").removePrefix("refs/") }.ifEmpty { "No branches yet." }
            else -> throw IllegalArgumentException("what must be status, diff, log, show or branches")
        }
    }

    private fun caminhos(a: Args) = (a["paths"] as? kotlinx.serialization.json.JsonArray)?.map { textoDe(it) }.orEmpty()
    private fun exige(a: Args, k: String) = a.texto(k)?.takeIf { it.isNotBlank() } ?: throw IllegalArgumentException("missing argument $k")

    /** `avisa`: o que deu certo, em chaves, para a tela dizer na língua da pessoa. O texto devolvido é o do modelo. */
    fun muda(a: Args, avisa: (String, List<String>) -> Unit = { _, _ -> }): String {
        fun dito(texto: String, chave: String, vararg com: String) = texto.also { avisa(chave, com.toList()) }
        if (a.texto("action") == "init") { prepara; if (raiz.resolve(".git").exists()) throw PedidoRuim("it is already a Git repository", "ja_git"); Git.init().setDirectory(raiz).setInitialBranch("main").call().close(); return dito("Repository created, on branch main.", "git_criado") }
        return git { g ->
            val r = g.repository
            when (a.texto("action")) {
                "commit" -> commit(g, exige(a, "message"), caminhos(a), avisa)
                "branch" -> { val n = exige(a, "name"); if (r.resolve("HEAD") == null) r.updateRef("HEAD").link("refs/heads/$n") else g.checkout().setCreateBranch(true).setName(n).call(); dito("Created and switched to $n.", "git_ramo_novo", n) }
                "switch" -> {
                    val n = exige(a, "name")
                    if (r.findRef("refs/heads/$n") == null && r.findRef("refs/remotes/origin/$n") != null) g.checkout().setCreateBranch(true).setName(n).setStartPoint("origin/$n").setUpstreamMode(SetupUpstreamMode.TRACK).call() else g.checkout().setName(n).call()
                    dito("Switched to $n.", "git_ramo", n)
                }
                "fetch" -> { val f = g.fetch().setRemoveDeletedRefs(true).com(conta(), url(r)).call(); f.trackingRefUpdates.joinToString("\n") { "${it.localName.removePrefix("refs/remotes/")}: ${it.result}" }.ifEmpty { "Already up to date." } }
                "set_remote" -> { val u = enderecoDe(exige(a, "url")); r.config.apply { setString("remote", "origin", "url", u); setString("remote", "origin", "fetch", "+refs/heads/*:refs/remotes/origin/*"); save() }; "origin is now $u." }
                "full_history" -> if (!raso) "The whole history is already here." else { g.fetch().setUnshallow(true).com(conta(), url(r)).call(); "Downloaded the older commits." }
                "pull" -> {
                    if (raso) {
                        g.fetch().com(conta(), url(r)).call()
                        val la = r.resolve("refs/remotes/origin/${r.branch}"); val ca = r.resolve("HEAD")
                        // Sem o ponto em que os dois se separaram, juntar daria conflito em tudo.
                        if (la != null && ca != null && !org.eclipse.jgit.revwalk.RevWalk(r).use { w -> w.revFilter = org.eclipse.jgit.revwalk.filter.RevFilter.MERGE_BASE; w.markStart(w.parseCommit(la)); w.markStart(w.parseCommit(ca)); w.next() != null }) g.fetch().setUnshallow(true).com(conta(), url(r)).call()
                    }
                    val p = g.pull().com(conta(), url(r)).call()
                    val m = p.mergeResult
                    if (m?.conflicts != null) dito("Merged with conflicts, to be fixed in the files and then committed:\n${m.conflicts.keys.joinToString("\n")}", "git_conflitos", m.conflicts.keys.joinToString("\n")) else if (p.isSuccessful) dito("Pulled: ${m?.mergeStatus ?: "ok"}.", "git_recebido") else {
                        val mudados = m?.failingPaths?.keys?.joinToString()
                        throw PedidoRuim("pull failed: ${m?.mergeStatus}${mudados?.let { " because of local changes in $it" } ?: ""}", if (mudados == null) "pull_falhou" else "pull_mudancas", mudados ?: m?.mergeStatus)
                    }
                }
                "pr" -> { // só as telas usam: traz o código de um pull request para um ramo local
                    val n = a.inteiro("number") ?: throw IllegalArgumentException("missing argument number")
                    g.fetch().setRefSpecs(org.eclipse.jgit.transport.RefSpec("+refs/pull/$n/head:refs/heads/pr-$n")).setDepth(HISTORIA).com(conta(), url(r)).call()
                    g.checkout().setName("pr-$n").call(); dito("Switched to pr-$n.", "git_ramo", "pr-$n")
                }
                "push" -> {
                    val ramo = r.branch
                    if (url(r) == null) throw PedidoRuim("there is no remote called origin", "sem_remoto")
                    if (!r.fullBranch.startsWith("refs/heads/")) throw PedidoRuim("not on a branch", "sem_ramo")
                    val respostas: Iterable<PushResult> = g.push().setRemote("origin").add(ramo).com(conta(), url(r)).call()
                    val u = respostas.flatMap { it.remoteUpdates }
                    val ruim = u.filter { it.status != RemoteRefUpdate.Status.OK && it.status != RemoteRefUpdate.Status.UP_TO_DATE }
                    if (ruim.isNotEmpty()) { val porque = ruim.joinToString { "${it.status} ${it.message.orEmpty()}".trim() }; throw PedidoRuim("push refused: $porque. If the remote has commits you lack, pull first.", "push_recusado", porque) }
                    r.config.apply { setString("branch", ramo, "remote", "origin"); setString("branch", ramo, "merge", "refs/heads/$ramo"); save() }
                    if (u.all { it.status == RemoteRefUpdate.Status.UP_TO_DATE }) dito("Already up to date.", "git_em_dia") else dito("Pushed $ramo to origin.", "git_enviado", ramo)
                }
                "discard" -> {
                    val c = caminhos(a).ifEmpty { throw IllegalArgumentException("missing argument paths") }.map { corta(r, it) ?: "." }
                    g.checkout().setStartPoint("HEAD").apply { if ("." in c) setAllPaths(true) else c.forEach(::addPath) }.call()
                    "Discarded the changes in ${c.joinToString()}. New files that Git does not track were left as they are."
                }
                else -> throw IllegalArgumentException("unknown action")
            }
        }
    }

    private fun commit(g: Git, mensagem: String, caminhos: List<String>, avisa: (String, List<String>) -> Unit): String {
        val so = caminhos.mapNotNull { corta(g.repository, it) }
        val vale = { f: String -> so.isEmpty() || so.any { f == it || f.startsWith("$it/") } }
        val s = g.status().call()
        val (segredos, novos) = s.untracked.filter(vale).partition { Segredos.ehEnv(it.substringAfterLast('/')) }
        for (f in novos + (s.modified + s.conflicting).filter(vale)) g.add().addFilepattern(f).call()
        for (f in s.missing.filter(vale)) g.rm().addFilepattern(f).call()
        val nota = if (segredos.isEmpty()) "" else "\nLeft out, since they hold secrets: ${segredos.joinToString()}. Add them to .gitignore."
        val depois = g.status().call()
        val entram = (depois.added + depois.changed + depois.removed).filter(vale)
        if (entram.isEmpty() && g.repository.repositoryState != RepositoryState.MERGING_RESOLVED) throw PedidoRuim("nothing to commit$nota", if (segredos.isEmpty()) "nada_commit" else "nada_commit_segredos", segredos.joinToString())
        val c = conta()
        val quem = g.repository.config.get(UserConfig.KEY)
        val (nome, email) = if (!quem.isAuthorNameImplicit && !quem.isAuthorEmailImplicit) quem.authorName to quem.authorEmail else if (c != null) c.login to c.email else "NewCodex" to "newcodex@localhost"
        // Os hooks do repositório não rodam: aqui não há o shell nem as ferramentas que eles esperam.
        val feito = g.commit().setMessage(mensagem).setAuthor(nome, email).setCommitter(nome, email).setNoVerify(true).setSign(false).apply { if (so.isNotEmpty() && g.repository.repositoryState == RepositoryState.SAFE) entram.forEach { setOnly(it) } }.call()
        avisa("git_commit", listOf(feito.name.take(9), g.repository.branch, "${entram.size}")); if (segredos.isNotEmpty()) avisa("git_segredos", listOf(segredos.joinToString()))
        return "Committed ${feito.name.take(9)} on ${g.repository.branch}: ${entram.size} file(s).$nota"
    }
}
