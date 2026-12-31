package dev.newcodex.nucleo

import java.io.File
import java.io.IOException
import java.security.MessageDigest
import kotlinx.coroutines.async
import kotlinx.coroutines.awaitAll
import kotlinx.coroutines.coroutineScope
import kotlinx.serialization.json.*
import okhttp3.HttpUrl.Companion.toHttpUrl
import okhttp3.OkHttpClient
import okhttp3.Request

/**
 * As skills públicas de skills.sh, como o `/skills find` do computador (src/ferramentas/acha-skills.mjs). É texto de estranhos que vai virar
 * instrução para o modelo: vem de um commit fixo, conferido arquivo por arquivo, a pessoa lê antes, e nada é executado.
 */
class LojaDeSkills(private val token: () -> String?, private val http: OkHttpClient = clienteHttp, private val loja: String = "https://skills.sh", private val api: String = "https://api.github.com", private val cru: String = "https://raw.githubusercontent.com") {
    data class Achada(val repo: String, val id: String, val nome: String, val instalacoes: Int, val descricao: String = "")
    class Arquivo(val caminho: String, val dados: ByteArray, val executavel: Boolean)
    class Baixada(val repo: String, val commit: String, val nome: String, val descricao: String, val texto: String, val arquivos: List<Arquivo>) {
        /** O que merece um olhar antes de instalar. */
        val scripts get() = arquivos.filter { it.executavel || it.caminho.substringAfterLast('.', "").lowercase() in SCRIPTS || (it.dados.size > 1 && it.dados[0] == '#'.code.toByte() && it.dados[1] == '!'.code.toByte()) }.map { it.caminho }
        /** Texto que a tela não mostra e o modelo lê: caracteres invisíveis e comentários de HTML. */
        val escondidos: List<String> get() = arquivos.filter { a -> a.dados.none { it == 0.toByte() } }.flatMap { a ->
            val t = a.dados.decodeToString()
            val invisiveis = t.codePoints().filter { it in 0x200B..0x200F || it in 0x202A..0x202E || it in 0x2060..0x2069 || it in 0xE0000..0xE007F }.count()
            val comentarios = if (a.caminho.endsWith(".md") || a.caminho.endsWith(".html")) t.split("<!--").drop(1).map { it.substringBefore("-->").trim().take(200) } else emptyList()
            comentarios.map { "${a.caminho}: $it" } + if (invisiveis > 0) listOf("${a.caminho}: $invisiveis ⍰") else emptyList()
        }
    }
    companion object {
        private val SCRIPTS = setOf("sh", "bash", "zsh", "ps1", "bat", "cmd", "py", "rb", "pl", "php", "js", "mjs", "cjs", "ts", "lua", "exe", "so", "jar")
        private const val ARQUIVOS = 100
        private const val TOTAL = 5L * 1024 * 1024
        private fun repoBom(r: String) = r.split('/').let { p -> p.size == 2 && p.all { x -> x.isNotEmpty() && x.length <= 100 && x != "." && x != ".." && x.all { it in 'a'..'z' || it in 'A'..'Z' || it in '0'..'9' || it in "-_." } } }
        private fun slug(t: String) = t.lowercase().map { if (it in 'a'..'z' || it in '0'..'9') it else '-' }.joinToString("").split('-').filter { it.isNotEmpty() }.joinToString("-")
        private fun parteBoa(p: String) = p.isNotEmpty() && p != "." && p != ".." && p.length <= 100 && !p.equals(".git", true) && p.none { it.isISOControl() || it in "\\:" }
        /** O nome da pasta de uma skill instalada pela loja. */
        fun pastaDe(b: Baixada) = slug(b.nome).ifEmpty { "skill" }
    }

    private suspend fun pega(url: String, max: Long, aceita: String = "application/json"): ByteArray {
        val u = url.toHttpUrl()
        val p = Request.Builder().url(u).header("user-agent", AGENTE).header("accept", aceita)
        if (url.startsWith(api)) token()?.let { p.header("authorization", "Bearer $it") } // com a conta, 5000 pedidos por hora; sem, 60
        return http.usa(p.build()) { r ->
            if (!r.isSuccessful) throw FalhaDita("${u.host}: HTTP ${r.code}", "http_de", u.host, r.code)
            r.body.source().let { s -> if (s.request(max + 1)) throw FalhaDita("${u.host}: more than $max bytes", "resposta_grande", u.host); s.buffer.readByteArray() }
        }
    }
    private suspend fun json(url: String, max: Long = 1L shl 20) = Json.parseToJsonElement(pega(url, max).decodeToString()).jsonObject
    private fun arquivoEm(repo: String, commit: String, caminho: String) = cru.toHttpUrl().newBuilder().addPathSegments(repo).addPathSegment(commit).apply { caminho.split('/').forEach(::addPathSegment) }.build().toString()

    suspend fun busca(termo: String): List<Achada> = coroutineScope {
        val lista = (json(loja.toHttpUrl().newBuilder().addPathSegments("api/search").addQueryParameter("q", termo.trim()).addQueryParameter("limit", "20").build().toString())["skills"] as? JsonArray).orEmpty().mapNotNull { e ->
            val o = e as? JsonObject ?: return@mapNotNull null
            val repo = o.texto("source").orEmpty(); val id = o.texto("skillId").orEmpty()
            if (repoBom(repo) && id.isNotEmpty() && id.length <= 100 && parteBoa(id)) Achada(repo, id, limpa(o.texto("name") ?: id).take(100), o.inteiro("installs") ?: 0) else null
        }.distinct()
        // A busca não traz descrição: tenta os lugares de costume, e fora deles fica sem.
        lista.map { a -> async { a.copy(descricao = listOf("skills/${a.id}/SKILL.md", "${a.id}/SKILL.md", "skills/${a.id.removePrefix(a.repo.substringBefore('-').substringBefore('/') + "-")}/SKILL.md").firstNotNullOfOrNull { c -> runCatching { Cabeca.de(pega(arquivoEm(a.repo, "HEAD", c), 100_000, "text/plain").decodeToString()).descricao }.getOrNull() }.orEmpty().let(::limpa).take(300)) } }.awaitAll()
    }

    /** Tudo é conferido antes de baixar o primeiro arquivo; e cada um tem de bater com o que o commit diz. */
    suspend fun baixa(a: Achada): Baixada = coroutineScope {
        val commit = pega("$api/repos/${a.repo}/commits/HEAD", 100, "application/vnd.github.sha").decodeToString().trim()
        if (commit.length != 40 || !commit.all { it in '0'..'9' || it in 'a'..'f' }) throw PedidoRuim("GitHub did not return a commit", "sem_commit_github")
        val arvore = json("$api/repos/${a.repo}/git/trees/$commit?recursive=1", 10L shl 20)
        if (arvore.sim("truncated")) throw PedidoRuim("the repository is too large to list", "repo_grande")
        val tudo = (arvore["tree"] as JsonArray).map { it.jsonObject }.filter { it.texto("type") != "tree" }
        val candidatas = tudo.map { it.texto("path")!! }.filter { it == "SKILL.md" || it.endsWith("/SKILL.md") }.sortedBy { it.length }
        val md = candidatas.firstOrNull { it.substringBeforeLast('/', "").substringAfterLast('/') == a.id }
            ?: candidatas.take(30).firstOrNull { c -> slug(Cabeca.de(pega(arquivoEm(a.repo, commit, c), 100_000, "text/plain").decodeToString()).nome.orEmpty()) == slug(a.id) } ?: throw FalhaDita("no SKILL.md for ${a.id} in ${a.repo}", "sem_skill_md", a.id, a.repo)
        val dir = md.substringBeforeLast('/', "").let { if (it.isEmpty()) "" else "$it/" }
        val dela = tudo.filter { it.texto("path")!!.startsWith(dir) }
        if (dela.size > ARQUIVOS) throw PedidoRuim("too many files: ${dela.size}", "skill_arquivos", dela.size)
        for (e in dela) { val rel = e.texto("path")!!.removePrefix(dir); if (e.texto("type") != "blob" || e.texto("mode") !in listOf("100644", "100755")) throw PedidoRuim("$rel is a link or submodule", "skill_ligacao", rel); if (!rel.split('/').all(::parteBoa)) throw PedidoRuim("bad path: $rel", "caminho_ruim", rel); if ((e.inteiro("size") ?: Int.MAX_VALUE) > 1 shl 20) throw PedidoRuim("$rel is too large", "arquivo_grande", rel) }
        if (dela.sumOf { it.inteiro("size")!!.toLong() } > TOTAL) throw PedidoRuim("the skill is too large", "skill_grande")
        val arquivos = dela.chunked(8).flatMap { lote -> lote.map { e -> async {
            val dados = pega(arquivoEm(a.repo, commit, e.texto("path")!!), e.inteiro("size")!!.toLong(), "*/*")
            val soma = MessageDigest.getInstance("SHA-1").run { update("blob ${dados.size}\u0000".encodeToByteArray()); digest(dados) }.joinToString("") { "%02x".format(it) }
            if (soma != e.texto("sha")) throw FalhaDita("${e.texto("path")} is not what the commit says", "nao_confere", e.texto("path"))
            Arquivo(e.texto("path")!!.removePrefix(dir), dados, e.texto("mode") == "100755")
        } }.awaitAll() }
        val texto = arquivos.first { it.caminho == "SKILL.md" }.dados.decodeToString(); val c = Cabeca.de(texto)
        Baixada(a.repo, commit, limpa(c.nome ?: a.id).take(100), limpa(c.descricao.orEmpty()), texto, arquivos)
    }

    /** Ou fica inteira, ou não fica nada. Uma de mesmo nome é trocada. */
    fun instala(b: Baixada, raiz: File): File {
        val alvo = raiz.resolve(pastaDe(b)); val nova = raiz.resolve(".nova-${System.nanoTime()}")
        try {
            for (a in b.arquivos) nova.resolve(a.caminho).apply { parentFile.mkdirs(); writeBytes(a.dados); if (a.executavel) setExecutable(true) }
            nova.resolve(".origem.json").writeText(buildJsonObject { put("fonte", "https://github.com/${b.repo}"); put("commit", b.commit) }.toString())
            alvo.apagaTudo()
            if (!nova.renameTo(alvo)) throw FalhaDita("could not install", "instalacao")
        } finally { nova.apagaTudo() }
        return alvo
    }
}
