package dev.newcodex.nucleo

import java.io.File
import java.net.InetAddress
import java.net.InetSocketAddress
import java.net.Socket
import kotlinx.serialization.json.*

/** Os servidores que rodam no próprio aparelho: como este projeto sobe um, e onde ele ficou. */
object Locais {
    /** `linha`: o que é executado, na raiz do projeto. `nome`: o que a pessoa reconhece. */
    data class Jeito(val nome: String, val linha: String)

    private val ENDERECO = Regex("(https?)://(localhost|127\\.0\\.0\\.1|0\\.0\\.0\\.0|\\[::1?\\]):(\\d{2,5})(/[^\\s\"'<>()\\]]*)?")
    private val PORTA = Regex("(?i)\\b(?:port|porta|puerto)\\b[ :=#]{1,3}(\\d{4,5})\\b")

    /** Os endereços que esta saída anunciou, o mais novo de cada porta. É só candidato: quem diz se há alguém lá é `responde`. */
    fun enderecos(saida: String): List<String> {
        val t = limpa(saida); val l = LinkedHashMap<Int, String>()
        for (m in ENDERECO.findAll(t)) { val p = m.groupValues[3].toInt(); if (p in 1..65535) { l.remove(p); l[p] = "${m.groupValues[1]}://localhost:$p${m.groupValues[4].trimEnd('.', ',', ';').ifEmpty { "/" }}" } }
        for (m in PORTA.findAll(t)) { val p = m.groupValues[1].toInt(); if (p in 1024..65535 && p !in l) l[p] = "http://localhost:$p/" }
        return l.values.toList()
    }
    /**
     * O endereço em que a pessoa tocou no terminal. Os programas de tela cheia quebram a linha por conta própria: a que encheu a largura
     * continua na de baixo.
     */
    // ponytail: um endereço que acaba bem na beirada leva junto a primeira palavra da linha de baixo; só a marca OSC 8 diria onde ele termina.
    fun tocado(linhas: List<String>, linha: Int, coluna: Int, colunas: Int): String? {
        if (linha !in linhas.indices) return null
        fun segue(i: Int) = i + 1 in linhas.indices && linhas[i].trimEnd().length >= colunas - 4 && linhas[i + 1].isNotBlank()
        var de = linha; while (de > 0 && segue(de - 1)) de--
        var ate = linha; while (segue(ate)) ate++
        val t = StringBuilder(); var ponto = 0
        for (i in de..ate) { val l = linhas[i].trimEnd(); val recuo = if (i == de) 0 else l.length - l.trimStart().length; if (i == linha) ponto = t.length + maxOf(0, coluna - recuo); t.append(l, recuo, l.length) }
        return TOCAVEL.findAll(t).firstOrNull { ponto in it.range }?.value?.trimEnd('.', ',', ';', ':')
    }
    private val TOCAVEL = Regex("https?://[^\\s\"'<>()│┃|]+")
    fun porta(url: String): Int = url.substringAfter("localhost:", "").takeWhile { it.isDigit() }.toIntOrNull() ?: 0
    /** Alguém escuta nesta porta? Uns servidores só abrem no IPv4 e outros só no IPv6. */
    fun responde(porta: Int): Boolean = porta in 1..65535 && listOf("127.0.0.1", "::1").any { ip -> runCatching { Socket().use { it.connect(InetSocketAddress(InetAddress.getByName(ip), porta), 400) } }.isSuccess }

    /** Os jeitos conhecidos de subir este projeto, o mais provável primeiro. Olha a raiz e, se ela não diz nada, as pastas logo abaixo. */
    fun jeitos(raiz: File): List<Jeito> = daqui(raiz, "").ifEmpty { raiz.listFiles { f -> f.isDirectory && !f.name.startsWith(".") && f.name != "node_modules" }.orEmpty().sortedBy { it.name }.take(40).flatMap { daqui(it, it.name) } }.take(6)

    private fun daqui(p: File, dentro: String): List<Jeito> {
        val l = ArrayList<Jeito>(); fun tem(n: String) = p.resolve(n).exists()
        val vai = if (dentro.isEmpty()) "" else "cd ${entreAspas(dentro)} && "; val onde = if (dentro.isEmpty()) "" else " ($dentro)"
        val pacote = runCatching { p.resolve("package.json").takeIf { it.length() < 1_000_000 }?.readText()?.let { Json.parseToJsonElement(it) as? JsonObject } }.getOrNull()
        if (pacote != null) {
            val g = when { tem("pnpm-lock.yaml") -> "pnpm"; tem("yarn.lock") -> "yarn"; tem("bun.lockb") || tem("bun.lock") -> "bun"; else -> "npm" }
            val instala = if (tem("node_modules") || listOf("dependencies", "devDependencies").all { (pacote[it] as? JsonObject).isNullOrEmpty() }) "" else "$g install && "
            val scripts = pacote["scripts"] as? JsonObject
            for (s in listOf("dev", "start", "serve", "develop", "preview")) if (scripts?.texto(s)?.isNotBlank() == true) l += Jeito("$g run $s$onde", "$vai$instala$g run $s")
        }
        if (tem("manage.py")) l += Jeito("python manage.py runserver$onde", "${vai}python3 manage.py runserver")
        if (tem("artisan")) l += Jeito("php artisan serve$onde", "${vai}php artisan serve")
        else if (tem("bin/rails")) l += Jeito("rails server$onde", "${vai}bin/rails server")
        else if (tem("mkdocs.yml")) l += Jeito("mkdocs serve$onde", "${vai}mkdocs serve")
        else if (tem("index.php")) l += Jeito("php -S localhost:8000$onde", "${vai}php -S localhost:8000")
        return l
    }
}
