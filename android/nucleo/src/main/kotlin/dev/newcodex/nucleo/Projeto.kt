package dev.newcodex.nucleo

import java.io.File
import java.nio.file.Files
import java.nio.file.Path
import java.security.MessageDigest

/** A pasta do projeto e o que o NewCodex guarda dela (`saidas`: resultados longos e transcrições, que o modelo pode reler). */
/** `outras`: pastas do app que o modelo pode ler, como a das skills instaladas. */
/** `segredosAVista`: os nomes dos .env que a pessoa liberou para o modelo (/secrets show); null: a proteção está desligada. */
class Projeto(pasta: File, val saidas: File, private val suasRegras: File? = null, private val outras: List<File> = emptyList(), private val segredosAVista: () -> Set<String>? = { emptySet() }) {
    val raiz: File = pasta.canonicalFile
    private val segredos = Segredos(raiz, segredosAVista)
    /** O nome e o arquivo de cada valor dos .env que dá para esconder. */
    fun segredos(): List<Pair<String, String>> = segredos.nomes()

    fun arquivo(caminho: String): File = raiz.toPath().resolve(caminho.ifEmpty { "." }).normalize().toFile()

    private fun contem(base: Path, alvo: Path) = alvo.startsWith(base)

    /** Primeiro pelo texto, depois pelo disco: uma ligação dentro do projeto pode apontar para fora. */
    private fun dentroDe(base: File, alvo: File): Boolean {
        if (!contem(base.toPath(), alvo.toPath())) return false
        var existe = alvo.toPath()
        while (!Files.exists(existe, java.nio.file.LinkOption.NOFOLLOW_LINKS)) existe = existe.parent ?: return false
        return try { contem(base.toPath().toRealPath(), existe.toRealPath()) } catch (_: java.io.IOException) { false }
    }
    /** /add-dir: outras pastas que a pessoa juntou a esta conversa. Valem como o projeto para ler, editar e desfazer; o shell começa no projeto. */
    @Volatile var pastas: List<File> = emptyList()
    fun dentro(caminho: String) = arquivo(caminho).let { f -> dentroDe(raiz, f) || pastas.any { dentroDe(it, f) } }
    /** O fato para o modelo, com as regras de cada uma. Vazio se nunca houve nenhuma. */
    internal fun dizPastas(jaDisse: Boolean): String = if (pastas.isEmpty()) (if (jaDisse) "$PASTAS\nThe user removed the added folders. Only the current directory is part of the project now." else "") else
        "$PASTAS\nBesides the current directory, the user added these folders to the project. The same rules apply there for reading and editing. Use their full paths, also to list or search them:\n${pastas.joinToString("\n") { "- $it" }}\nThe shell still starts in the current directory." +
            pastas.mapNotNull { p -> listOf("AGENTS.md", "CLAUDE.md").map(p::resolve).firstOrNull { it.isFile && dentroDe(p, it) } }.joinToString("") { "\n\n<project_instructions file=\"$it\">\n${esconde(it.readText()).take(32_000).trimEnd()}\n</project_instructions>" }
    internal companion object { const val PASTAS = "# Folders of this project" }
    fun nossa(caminho: String) = arquivo(caminho).let { f -> (outras + saidas).any { dentroDe(it.canonicalFile, f) } }

    fun esconde(texto: String) = segredos.esconde(texto)
    fun ehSegredo(caminho: String) = segredosAVista() != null && Segredos.ehEnv(arquivo(caminho).name)

    /** Começo e fim; o texto inteiro fica em arquivo, e o modelo sabe onde. */
    fun resume(texto: String, limite: Int = 20_000): String {
        val limpo = esconde(texto) // antes do corte: meio segredo já não seria reconhecido
        if (limpo.length <= limite) return limpo
        saidas.mkdirs()
        val f = File.createTempFile("saida-", ".txt", saidas).apply { writeText(limpo) }
        return "${limpo.take(limite / 2)}\n[... ${limpo.length - limite} characters omitted. Full output: $f (use read_file with offset, or search it) ...]\n${limpo.takeLast(limite / 2)}"
    }

    /** O que a pessoa pediu para todos os projetos e as regras deste: AGENTS.md ou, na falta dele, CLAUDE.md. */
    fun regras(): String? = listOfNotNull(
        suasRegras?.takeIf { it.isFile && it.length() > 0 }?.let { "# The user's instructions for every project\n<user_instructions file=\"$it\">\n${esconde(it.readText()).take(32_000).trimEnd()}\n</user_instructions>" }, doProjeto(),
    ).joinToString("\n\n").ifEmpty { null }
    private fun doProjeto(): String? = listOf("AGENTS.md", "CLAUDE.md").map { raiz.resolve(it) }.firstOrNull { it.isFile && dentroDe(raiz, it) }?.let {
        "# Project instructions\n${Dados.codigoVale}\n\n<project_instructions file=\"$it\">\n${esconde(it.readText()).take(32_000).trimEnd()}\n</project_instructions>"
    }
}

/**
 * Os valores dos .env não vão ao modelo: os arquivos não abrem para ele, e um valor que apareça noutro lugar vira <SECRET:NOME>.
 * ponytail: mais simples que o cofre do computador, que deixa o modelo escrever a marca de volta; aqui ele só não vê.
 */
class Segredos internal constructor(private val raiz: File, private val aVista: () -> Set<String>? = { emptySet() }) {
    private class Segredo(val nome: String, val valor: String, val arquivo: String)
    private var visto = ""
    private var todos: List<Segredo> = emptyList()

    private fun atualiza() {
        val arquivos = raiz.listFiles { f -> f.isFile && ehEnv(f.name) }.orEmpty().sortedBy { it.name }
        val agora = arquivos.joinToString { "${it.name}:${it.lastModified()}:${it.length()}" }
        if (agora == visto) return
        visto = agora
        todos = arquivos.flatMap { f ->
            f.readLines().mapNotNull { l ->
                val (nome, valor) = l.trim().removePrefix("export ").split('=', limit = 2).takeIf { it.size == 2 && !l.trimStart().startsWith("#") } ?: return@mapNotNull null
                val v = valor.trim().let { if (it.length > 1 && it[0] in "\"'" && it.last() == it[0]) it.substring(1, it.length - 1) else it.substringBefore(" #").trimEnd() }
                if (v.length < 8 || nome.isBlank()) null else Segredo(nome.trim(), v, f.name) // valor curto demais ("true", "3000") esconderia texto comum
            }
        }.sortedByDescending { it.valor.length }
    }

    @Synchronized internal fun nomes(): List<Pair<String, String>> { atualiza(); return todos.map { it.nome to it.arquivo }.distinct().sortedBy { it.first } }
    @Synchronized internal fun esconde(texto: String): String {
        val livres = aVista() ?: return texto
        atualiza()
        return todos.fold(texto) { t, s -> if (s.nome !in livres && s.valor in t) t.replace(s.valor, "<SECRET:${s.nome}>") else t }
    }

    companion object {
        private val EXEMPLOS = listOf("example", "sample", "template", "dist", "defaults", "schema")
        fun ehEnv(nome: String) = nome.lowercase().let { n -> (n == ".env" || n == ".envrc" || n.startsWith(".env.") || n.endsWith(".env")) && n.split('.').none { it in EXEMPLOS } }
    }
}

/** O que o modelo leu ou escreveu, para não apagar conteúdo que ele nunca viu. */
class Vistos {
    private val mapa = java.util.concurrent.ConcurrentHashMap<String, String>()
    private fun resumo(b: ByteArray) = java.util.Base64.getEncoder().encodeToString(MessageDigest.getInstance("SHA-256").digest(b))
    fun viu(f: File, bytes: ByteArray) { mapa[f.path] = resumo(bytes) }
    fun tem(f: File) = mapa.containsKey(f.path)
    fun esquece(f: File) { mapa.remove(f.path) }
    fun mudou(f: File) = mapa[f.path]?.let { f.isFile && resumo(f.readBytes()) != it } ?: false
    fun leva(de: File, para: File) { for ((k, v) in mapa.toMap()) if (k == de.path || k.startsWith(de.path + File.separator)) mapa[para.path + k.substring(de.path.length)] = v }
}

/** O conteúdo de antes de cada arquivo que as ferramentas mudaram no pedido: serve ao "desfazer" e à tela de revisão. O que um comando de shell mudar fica de fora. */
class Fotos {
    private val antes = LinkedHashMap<File, ByteArray?>()
    @Synchronized fun guarda(f: File) { if (f.isDirectory) return; if (f !in antes) antes[f] = if (f.isFile) f.readBytes() else null; DONOS[f.path] = eu }
    /** Como cada arquivo era antes do pedido; null: não existia. */
    @Synchronized fun antes(): Map<File, ByteArray?> = LinkedHashMap(antes)
    @Synchronized fun mudados(): Map<File, ByteArray?> = antes.filter { (f, b) -> if (b == null) f.isFile else !f.isFile || !f.readBytes().contentEquals(b) }
    /** Devolve o que ficou como está: outra conversa escreveu naquele arquivo depois desta, e desfazer apagaria o trabalho dela. */
    @Synchronized fun desfaz(): List<File> {
        val deOutra = antes.keys.filter { f -> DONOS[f.path].let { it != null && it !== eu } }
        for ((f, b) in antes) { if (f in deOutra) continue; if (b == null) f.delete() else { f.parentFile.mkdirs(); f.writeBytes(b) }; DONOS.remove(f.path) }
        antes.clear(); return deOutra
    }
    private val eu = Any()
    /** Quem escreveu por último em cada arquivo, entre todas as conversas abertas. */
    private companion object { val DONOS = java.util.concurrent.ConcurrentHashMap<String, Any>() }
}
