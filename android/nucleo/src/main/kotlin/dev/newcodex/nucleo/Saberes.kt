package dev.newcodex.nucleo

import java.io.File
import java.time.Instant
import java.time.ZoneId

/** O começo de um .md entre "---": só `name` e `description`, no subconjunto de YAML que se usa ali. Lança se o bloco não fecha. */
internal class Cabeca(val nome: String?, val descricao: String?, val corpo: String) {
    companion object {
        private val CHAVE = Regex("^([A-Za-z_][\\w-]*):(?:[ \\t]+(.*))?$")
        fun de(texto: String): Cabeca {
            val t = texto.removePrefix("\uFEFF").replace("\r\n", "\n").replace('\r', '\n')
            val l = t.split('\n')
            if (l[0].trimEnd() != "---") return Cabeca(null, null, t)
            val fim = (1 until l.size).firstOrNull { l[it].trimEnd() == "---" || l[it].trimEnd() == "..." } ?: throw PedidoRuim("the frontmatter does not close with ---", "skill_cabecalho")
            val campos = HashMap<String, String>()
            var i = 1
            while (i < fim) {
                val m = CHAVE.find(l[i++]) ?: continue
                val filhas = ArrayList<String>()
                while (i < fim && (l[i].isEmpty() || l[i][0].isWhitespace() || l[i].startsWith("- "))) filhas += l[i++]
                if (m.groupValues[1] in listOf("name", "description")) campos[m.groupValues[1]] = valor(m.groupValues[2].trim(), filhas)
            }
            return Cabeca(campos["name"], campos["description"], l.drop(fim + 1).joinToString("\n"))
        }
        private fun semNota(v: String) = (v.indices.firstOrNull { v[it] == '#' && (it == 0 || v[it - 1].isWhitespace()) }?.let { v.take(it) } ?: v).trim()
        private fun aspas(v: String): String? {
            if (v.length < 2 || v[0] !in "\"'") return null
            val s = StringBuilder(); var i = 1
            while (i < v.length) {
                if (v[0] == '"' && v[i] == '\\' && i + 1 < v.length) { s.append(when (val c = v[i + 1]) { 'n' -> '\n'; 't' -> '\t'; else -> c }); i += 2; continue }
                if (v[i] == v[0]) { if (v[0] == '\'' && v.getOrNull(i + 1) == '\'') { s.append('\''); i += 2; continue }; return if (semNota(v.substring(i + 1)).isEmpty()) s.toString() else null }
                s.append(v[i++])
            }
            return null
        }
        private fun valor(resto: String, filhas: List<String>): String {
            if (resto.isNotEmpty() && resto[0] in "|>") {
                val recuo = filhas.filter { it.isNotBlank() }.minOfOrNull { f -> f.indexOfFirst { !it.isWhitespace() } } ?: 0
                val linhas = filhas.map { it.drop(recuo) }
                if (resto[0] == '|') return linhas.joinToString("\n").trim()
                // Linhas seguidas viram uma; cada linha vazia é uma quebra.
                val s = StringBuilder()
                for (x in linhas) if (x.isBlank()) s.append('\n') else { if (s.isNotEmpty() && s.last() != '\n') s.append(' '); s.append(x) }
                return s.toString().trim()
            }
            val tudo = (listOf(resto) + filhas.map { it.trim() }.filter { it.isNotEmpty() && !it.startsWith("#") }).joinToString(" ").trim()
            return aspas(tudo) ?: semNota(tudo)
        }
    }
}

private fun umaLinha(t: String) = limpa(t).split(' ', '\n', '\t').filter { it.isNotEmpty() }.joinToString(" ")

/** Lembranças entre conversas, no mesmo formato do computador: um .md por lembrança, as do projeto e as de todos. */
class Memoria(private val doProjeto: File, private val geral: File) {
    class Lembranca(val nome: String, val descricao: String, val tipo: String, val escopo: String, val arquivo: File)
    private val pastas = mapOf("project" to doProjeto, "general" to geral)
    private val credencial by lazy { Regex(Dados.credencial, RegexOption.MULTILINE) }

    fun lista(): List<Lembranca> = pastas.flatMap { (escopo, dir) ->
        dir.listFiles { f -> f.isFile && f.name.endsWith(".md") }.orEmpty().sortedBy { it.name }.map { f ->
            val c = try { Cabeca.de(f.readText()) } catch (_: IllegalArgumentException) { Cabeca(null, null, f.readText()) }
            Lembranca(f.name.removeSuffix(".md"), umaLinha(c.descricao ?: c.corpo.lineSequence().firstOrNull { it.isNotBlank() }.orEmpty()).take(300), f.useLines { l -> l.take(8).firstOrNull { it.startsWith("type: ") }?.removePrefix("type: ")?.trim().orEmpty() }, escopo, f)
        }
    }
    private fun acha(nome: String) = lista().filter { it.nome.equals(nome, true) }.ifEmpty { throw IllegalArgumentException("no memory named ${limpa(nome)}") }

    /** O que vai no começo da conversa: as regras e uma linha por lembrança. */
    fun indice(): String {
        val todas = lista()
        val linhas = mutableListOf(Dados.memoria)
        for ((escopo, titulo) in listOf("project" to "## This project", "general" to "## General (all projects)")) todas.filter { it.escopo == escopo }.takeIf { it.isNotEmpty() }?.let { l -> linhas += titulo; linhas += l.map { "- ${it.nome}${if (it.tipo.isEmpty()) "" else " (${it.tipo})"}: ${it.descricao}" } }
        if (todas.isEmpty()) linhas += "No memories yet."
        var n = 0; var t = 0
        while (n < linhas.size && t + linhas[n].length < 24_000) t += linhas[n++].length + 1
        return linhas.take(n).joinToString("\n") + if (n < linhas.size) "\n[index cut: ${linhas.size - n} more memories not shown; merge or forget old ones]" else ""
    }
    fun le(nome: String) = acha(nome).joinToString("\n\n") { "[${it.escopo} memory ${it.nome}, last written ${Instant.ofEpochMilli(it.arquivo.lastModified()).atZone(ZoneId.systemDefault()).toLocalDate()}]\n${limpa(it.arquivo.readText()).take(40_000)}" }

    fun guarda(a: Args): String {
        val (nome, descricao, conteudo) = listOf("name", "description", "content").map { a.texto(it)?.takeIf { t -> t.isNotBlank() } ?: throw IllegalArgumentException("name, description and content are required") }
        val tipo = a.texto("type"); val escopo = a.texto("scope") ?: "project"
        require(tipo in listOf("user", "feedback", "project", "reference")) { "type must be one of user, feedback, project, reference" }
        val dir = requireNotNull(pastas[escopo]) { "scope must be one of project, general" }
        require(conteudo.encodeToByteArray().size <= 8192) { "content is over 8192 bytes; keep only the essential" }
        require(!credencial.containsMatchIn("$nome\n$descricao\n$conteudo")) { "this looks like a credential; memory never stores secrets. Save where to find it instead" }
        val slug = nome.lowercase()
        require(slug.length <= 64 && slug[0] in ('a'..'z') + ('0'..'9') && slug.all { it in 'a'..'z' || it in '0'..'9' || it in "-_" } && slug != "memory") { "name must be a short slug: letters, digits, - and _ (e.g. commit-style)" }
        dir.mkdirs()
        val f = dir.resolve("$slug.md"); val havia = f.exists()
        f.writeText("---\nname: $slug\ndescription: ${kotlinx.serialization.json.JsonPrimitive(umaLinha(descricao).take(300))}\ntype: $tipo\n---\n\n${conteudo.trim()}\n")
        return "${if (havia) "Updated" else "Saved"} $escopo memory $slug."
    }
    fun esquece(nome: String): String { val m = acha(nome).first(); m.arquivo.delete(); return "Forgot ${m.escopo} memory ${m.nome}." }
}

/** Skills no formato aberto (agentskills.io): as do projeto e as que a pessoa instalou. Só nome e descrição vão no começo da conversa. */
class Skills(private val projeto: File, val pessoais: File, private val aprendidas: Aprendidas? = null) {
    class Skill(val nome: String, val descricao: String, val pasta: File, val pessoal: Boolean) { val arquivo get() = pasta.resolve("SKILL.md") }

    val lista: List<Skill> by lazy {
        val achadas = LinkedHashMap<String, Skill>()
        fun anda(dir: File, nivel: Int, pessoal: Boolean) {
            val f = dir.resolve("SKILL.md")
            if (nivel > 0 && f.isFile) {
                val c = try { Cabeca.de(f.useLines { l -> l.take(200).joinToString("\n") }) } catch (_: Exception) { return }
                val nome = umaLinha(c.nome ?: dir.name).takeIf { n -> n.isNotEmpty() && n.length <= 100 && n.all { it.isLetterOrDigit() || it in "_.:-" } } ?: dir.name
                val descricao = umaLinha(c.descricao ?: c.corpo.lineSequence().firstOrNull { it.isNotBlank() && !it.startsWith("#") }.orEmpty()).take(1536)
                if (descricao.isNotEmpty()) achadas.putIfAbsent(nome, Skill(nome, descricao, dir, pessoal))
                return
            }
            if (nivel < 4) dir.listFiles { x -> x.isDirectory && x.name != "node_modules" && x.name != ".git" && !x.name.startsWith(".nova-") && !java.nio.file.Files.isSymbolicLink(x.toPath()) }.orEmpty().sortedBy { it.name }.forEach { anda(it, nivel + 1, pessoal) }
        }
        for (o in listOf(".agents", ".codex", ".claude")) anda(projeto.resolve(o).resolve("skills"), 0, false)
        anda(pessoais, 0, true)
        for (a in aprendidas?.lista().orEmpty()) if (a.descricao.isNotEmpty()) achadas.putIfAbsent(a.nome, Skill(a.nome, a.descricao, a.arquivo.parentFile, true))
        achadas.values.toList()
    }

    /** Todas cabem em 8 mil caracteres: as descrições compridas encolhem, com o mesmo teto para todas. */
    fun catalogo(): String? {
        if (lista.isEmpty()) return null
        fun monta(n: Int) = Dados.skills + lista.joinToString("") { "\n- ${it.nome}" + if (n == 0) "" else ": ${if (it.descricao.length > n) it.descricao.take(n - 1) + "…" else it.descricao}" }
        return listOf(1536, 700, 350, 180, 90, 40, 0).map(::monta).let { t -> t.firstOrNull { it.length <= 8000 } ?: (t.last().take(8000).substringBeforeLast('\n') + "\n(more not listed)") }
    }
    fun carrega(nome: String, argumentos: String): String {
        val s = lista.firstOrNull { it.nome == nome.removePrefix("$").removePrefix("/") } ?: throw IllegalArgumentException("unknown skill: ${limpa(nome)}")
        aprendidas?.usou(s.nome)
        val corpo = Cabeca.de(s.arquivo.readText()).corpo.trim()
        val texto = corpo.replace("\$ARGUMENTS", argumentos).let { if (it.length > 60_000) it.take(60_000) + "\n[cut at 60000 characters; read ${s.arquivo} for the rest]" else it } + if (argumentos.isNotBlank() && "\$ARGUMENTS" !in corpo) "\n\nARGUMENTS: $argumentos" else ""
        val outros = s.pasta.walkTopDown().maxDepth(4).filter { it.isFile && it != s.arquivo && "/." !in it.path.removePrefix(s.pasta.path) }.take(51).map { "- ${it.relativeTo(s.pasta).invariantSeparatorsPath}" }.toList()
        return "<skill name=\"${s.nome}\">\n$texto\n\nSkill directory: ${s.pasta}\nRelative paths in this skill are relative to that directory.${if (outros.isEmpty()) "" else "\nFiles in it:\n${outros.take(50).joinToString("\n")}${if (outros.size > 50) "\n(more files not listed)" else ""}"}\n</skill>"
    }
    /** As que a pessoa chamou com $nome. Só nomes que existem: $HOME e $1 passam batido. */
    fun citadas(texto: String): List<String> = if ('$' !in texto) emptyList() else lista.map { it.nome }.filter { n ->
        generateSequence(texto.indexOf("$$n")) { i -> texto.indexOf("$$n", i + 1) }.takeWhile { it >= 0 }.any { i -> val depois = texto.getOrNull(i + n.length + 1); (depois == null || !(depois.isLetterOrDigit() || depois in "_-")) && (i == 0 || !texto[i - 1].isLetterOrDigit()) }
    }
}
