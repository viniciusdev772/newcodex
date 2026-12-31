package dev.newcodex.nucleo

import com.google.re2j.Pattern
import java.io.File

/** Um glob vira uma expressão de tempo linear: "**" atravessa pastas, "*" e "?" não, {a,b} e [ab] valem. */
internal fun globParaExpressao(glob: String): String = buildString {
    var i = 0
    var chaves = 0
    while (i < glob.length) {
        val c = glob[i]
        when {
            c == '*' && glob.startsWith("**/", i) && (i == 0 || glob[i - 1] == '/') -> { append("(?:[^/]+/)*"); i += 2 }
            c == '*' && glob.startsWith("**", i) -> { append(".*"); i++ }
            c == '*' -> append("[^/]*")
            c == '?' -> append("[^/]")
            c == '{' -> { append("(?:"); chaves++ }
            c == '}' && chaves > 0 -> { append(")"); chaves-- }
            c == ',' && chaves > 0 -> append("|")
            c == '\\' && i + 1 < glob.length -> append(Pattern.quote(glob[++i].toString()))
            c == '[' && glob.indexOf(']', i + 2) > 0 -> {
                val fim = glob.indexOf(']', i + 2)
                val dentro = glob.substring(i + 1, fim)
                append(if (dentro[0] == '!') "[^${dentro.drop(1).replace("\\", "\\\\").replace("[", "\\[")}]" else "[${dentro.replace("\\", "\\\\").replace("[", "\\[")}]")
                i = fim
            }
            else -> append(Pattern.quote(c.toString()))
        }
        i++
    }
    repeat(chaves) { append(")") }
}

class Glob(glob: String) {
    private val re = Pattern.compile("^(?:${globParaExpressao(glob)})$", Pattern.DOTALL)
    fun casa(caminho: String) = re.matcher(caminho).find() || re.matcher(caminho.substringAfterLast('/')).find()
}

/** Um .gitignore, lido uma vez por caminhada. O Git não existe no Android, então a regra dele é aplicada aqui. */
internal class Ignora(private val base: String, texto: String) {
    private class Regra(val re: Pattern, val nega: Boolean, val soPasta: Boolean, val peloNome: Boolean)
    private val regras = texto.lineSequence().mapNotNull { crua ->
        var l = crua.removeSuffix("\r").let { if (it.endsWith("\\ ")) it else it.trimEnd(' ') }
        if (l.isEmpty() || l[0] == '#') return@mapNotNull null
        val nega = l[0] == '!'
        if (nega) l = l.drop(1)
        val soPasta = l.endsWith("/")
        l = l.removeSuffix("/")
        val peloNome = '/' !in l
        l = l.removePrefix("/")
        if (l.isEmpty()) return@mapNotNull null
        // No .gitignore as chaves são texto comum.
        Regra(Pattern.compile("^(?:${globParaExpressao(l.replace("{", "\\{").replace("}", "\\}"))})$", Pattern.DOTALL), nega, soPasta, peloNome)
    }.toList()

    /** null: este arquivo não diz nada sobre o caminho. */
    fun diz(caminho: String, pasta: Boolean): Boolean? {
        val daqui = caminho.substring(base.length)
        val nome = daqui.substringAfterLast('/')
        return regras.lastOrNull { (pasta || !it.soPasta) && it.re.matcher(if (it.peloNome) nome else daqui).find() }?.let { !it.nega }
    }
}

object Arvore {
    /** Pastas geradas, puladas quando não há .gitignore para dizer isso. */
    val GERADAS = setOf("node_modules", ".git", "dist", "build", "target", ".venv", "__pycache__", ".gradle")
    private const val MUITOS = 50_000

    /** Os arquivos do projeto, com o caminho a partir da raiz, em ordem. Não segue ligações: uma delas poderia sair do projeto. */
    fun arquivos(raiz: File, parou: () -> Unit = {}): List<String> {
        val saida = ArrayList<String>()
        fun anda(pasta: File, prefixo: String, regras: List<Ignora>) {
            parou()
            val itens = pasta.listFiles() ?: return
            itens.sortBy { it.name }
            val daqui = itens.firstOrNull { it.name == ".gitignore" && it.isFile }?.let { regras + Ignora(prefixo, it.readText()) } ?: regras
            for (f in itens) {
                if (saida.size >= MUITOS) return
                val ehPasta = f.isDirectory
                if (f.name == ".git" || (daqui.isEmpty() && ehPasta && f.name in GERADAS)) continue
                val caminho = prefixo + f.name
                if (daqui.asReversed().firstNotNullOfOrNull { it.diz(caminho, ehPasta) } == true) continue
                if (java.nio.file.Files.isSymbolicLink(f.toPath())) continue
                if (ehPasta) anda(f, "$caminho/", daqui) else if (f.isFile) saida += caminho
            }
        }
        anda(raiz, "", emptyList())
        return saida
    }

    fun mostra(raiz: File, fundo: Int = 2, maximo: Int = 300): String {
        val saida = ArrayList<String>()
        fun anda(pasta: File, nivel: Int) {
            for (f in (pasta.listFiles() ?: throw java.io.IOException("cannot list $pasta")).sortedWith(compareBy({ !it.isDirectory }, { it.name.lowercase() }))) {
                if (saida.size >= maximo) return
                val pula = f.isDirectory && f.name in GERADAS
                saida += "  ".repeat(nivel) + f.name + (if (f.isDirectory) "/" else "") + if (pula) " (skipped)" else ""
                if (f.isDirectory && !pula && nivel + 1 < fundo && !java.nio.file.Files.isSymbolicLink(f.toPath())) anda(f, nivel + 1)
            }
        }
        anda(raiz, 0)
        return saida.joinToString("\n").ifEmpty { "(empty)" } + if (saida.size >= maximo) "\n[stopped at $maximo entries; list a subdirectory]" else ""
    }
}
