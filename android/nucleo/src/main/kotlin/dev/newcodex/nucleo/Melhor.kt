package dev.newcodex.nucleo

import java.io.File

/**
 * /best: o mesmo pedido em 2 a 4 tentativas separadas, cada uma na sua cópia do projeto. Uma conferência diz quais deram certo; entre as que deram, a pessoa
 * escolhe, com a ajuda de um modelo se quiser. Só a escolhida entra no projeto (Sessao.adota). É src/agente/melhor.mjs, e o texto de quem compara vem de lá.
 */
object Melhor {
    class Pedido(val n: Int, val modelos: List<String>, val confere: String?, val texto: String)
    /** Um arquivo que a tentativa mudou, como era e como ficou; null: não existia, ou foi apagado. */
    class Mudou(val caminho: String, val antes: ByteArray?, val depois: ByteArray?)
    class Tentativa(val i: Int, val modelo: Modelo, val esforco: String?) {
        var texto = ""; internal set
        var erro: String? = null; internal set
        var mudou: List<Mudou> = emptyList(); internal set
        /** Como a conferência acabou; null: não houve. */
        var fim: String? = null; internal set
        var ms = 0L; internal set
        var tokens = 0; internal set
        val passou get() = fim == "exit code 0"
        /** Dá para aplicar: terminou e mudou algo. */
        val serve get() = erro == null && mudou.isNotEmpty()
        val conta: Pair<Int, Int> by lazy { mudou.map { Diferenca.conta(linhas(it)) }.fold(0 to 0) { (a, b), (c, d) -> a + c to b + d } }
        val diff: String by lazy { mudou.joinToString("\n") { m -> "## ${m.caminho}: ${if (m.antes == null) "created" else if (m.depois == null) "deleted" else "edited"}\n" + if (binario(m)) "(binary)" else linhas(m).filter { it.tipo != ' ' }.joinToString("\n") { "${it.tipo}${it.texto}" } } }
    }
    private fun binario(m: Mudou) = listOfNotNull(m.antes, m.depois).any { b -> b.take(8000).any { it == 0.toByte() } }
    private fun linhas(m: Mudou) = if (binario(m)) emptyList() else Diferenca.linhas(m.antes?.decodeToString().orEmpty(), m.depois?.decodeToString().orEmpty())

    /** "3 --models a:low,b --check "npm test" conserte o login". null: não está no formato. */
    fun le(t: String): Pedido? {
        var resto = t.trim()
        fun valor(): String? { val q = resto.firstOrNull()?.takeIf { it in "\"'" }; val fim = if (q != null) resto.indexOf(q, 1) else resto.indexOfFirst { it.isWhitespace() }.let { if (it < 0) resto.length else it }
            if (fim < 1) return null; val v = resto.substring(if (q != null) 1 else 0, fim); resto = resto.drop(fim + if (q != null) 1 else 0).trimStart(); return v }
        val n = valor()?.toIntOrNull()?.takeIf { it in 2..4 } ?: return null
        var modelos = emptyList<String>(); var confere: String? = null
        while (true) if (resto.startsWith("--models ")) { resto = resto.drop(9).trimStart(); modelos = (valor() ?: return null).split(',').filter { it.isNotEmpty() } } else if (resto.startsWith("--check ")) { resto = resto.drop(8).trimStart(); confere = valor() ?: return null } else break
        return if (resto.isEmpty()) null else Pedido(n, modelos, confere, resto)
    }

    private val DEPENDENCIAS = listOf("node_modules", ".venv", "venv", "vendor")
    /** As dependências entram por ligação: apagar a cópia com `apagaTudo` não as segue. */
    internal fun copia(de: File, para: File, parou: () -> Unit) {
        para.mkdirs()
        for (rel in Arvore.arquivos(de, parou)) { val f = de.resolve(rel); val d = para.resolve(rel).apply { parentFile.mkdirs() }; f.copyTo(d, true); if (f.canExecute()) d.setExecutable(true) }
        for (d in DEPENDENCIAS) if (de.resolve(d).isDirectory && !para.resolve(d).exists()) java.nio.file.Files.createSymbolicLink(para.resolve(d).toPath(), de.resolve(d).toPath())
    }
    /** O que mudou de uma pasta para a outra, também o que um comando de shell mudou. */
    internal fun mudancas(base: File, copia: File): List<Mudou> = (Arvore.arquivos(base) + Arvore.arquivos(copia)).distinct().sorted().filter { c -> DEPENDENCIAS.none { c.startsWith("$it/") } }.mapNotNull { c ->
        val a = base.resolve(c); val d = copia.resolve(c)
        if (a.isFile && d.isFile && a.length() == d.length() && a.readBytes().contentEquals(d.readBytes())) null else Mudou(c, a.takeIf { it.isFile }?.readBytes(), d.takeIf { it.isFile }?.readBytes()) }

    private const val DIFF = 40_000
    /** O que quem compara recebe. */
    fun material(pedido: String, l: List<Tentativa>, comando: String?) = "# The request\n$pedido\n\n" + l.joinToString("\n\n") { t ->
        "# Attempt ${t.i + 1}\n${if (comando == null) "No check command." else "Check `$comando`: ${t.fim ?: "did not run"}"}\n\n" + if (t.diff.length > DIFF) "${t.diff.take(DIFF)}\n[diff cut: ${t.diff.length - DIFF} more characters]" else t.diff }
    /** "BEST: 2\nporque…". null: fora do formato, ou uma que não estava na comparação. */
    fun juizo(texto: String, l: List<Tentativa>): Pair<Tentativa, String>? { val t = texto.trim(); val n = t.lineSequence().first().takeIf { it.startsWith("BEST:") }?.drop(5)?.trim()?.toIntOrNull() ?: return null
        return l.firstOrNull { it.i == n - 1 }?.let { it to t.substringAfter('\n', "").trim() } }
    /** O que a conversa fica sabendo: só o que foi medido. */
    internal fun nota(t: Tentativa, quantas: Int, comando: String?) = "The user ran this request as $quantas independent attempts, each on its own copy of the project, and kept attempt ${t.i + 1} (${t.modelo.slug}). Its changes are already in the project; you have not read these files as they are now:\n" +
        t.mudou.take(200).joinToString("\n") { "${if (it.antes == null) "A" else if (it.depois == null) "D" else "M"} ${it.caminho}" } + "\n" + (if (comando == null) "No check command was run on it." else "The check `$comando` in that copy ended with: ${t.fim ?: "did not run"}.") + "\nThe message that follows is the final report of that attempt."
}
