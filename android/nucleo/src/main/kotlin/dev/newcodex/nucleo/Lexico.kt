package dev.newcodex.nucleo

/** As palavras de um comando de shell, com aspas e redirecionamentos. Só lê: serve às regras e aos hooks, que precisam saber que programa vai rodar. */
internal object Lexico {
    /** `certa`: o texto é este mesmo, sem variável nem comando dentro. */
    class Palavra(val t: String, val certa: Boolean)
    class Linha(val palavras: List<Palavra>, val redir: List<Pair<String, Palavra>>)
    class Programa(val nome: String, val args: List<Palavra>)

    private val PONTES = setOf("sudo", "env", "nohup", "time", "exec", "command", "nice", "xargs", "then", "do", "else", "if", "while", "until", "elif", "!", "{")
    private val SHELLS = setOf("sh", "bash", "zsh", "dash", "ash")

    fun separa(c: String, fundo: Int = 0): List<Linha> {
        val saida = ArrayList<Linha>(); val dentro = ArrayList<Linha>()
        var palavras = ArrayList<Palavra>(); var redir = ArrayList<Pair<String, Palavra>>()
        val b = StringBuilder(); var ha = false; var certa = true; var op: String? = null; val fins = ArrayList<String>()
        fun palavra() { if (!ha) return; val p = Palavra(b.toString(), certa); val o = op; if (o == "<<") fins += p.t.removePrefix("-") else if (o != null) redir += o to p else palavras += p; op = null; b.clear(); ha = false; certa = true }
        fun linha() { palavra(); op = null; if (palavras.isNotEmpty() || redir.isNotEmpty()) saida += Linha(palavras, redir); palavras = ArrayList(); redir = ArrayList() }
        /** O fim do "(" em `i`, contando os de dentro e as aspas. */
        fun fecha(i: Int): Int { var n = 0; var k = i; var q = ' '; while (k < c.length) { val x = c[k]; if (q != ' ') { if (x == '\\' && q == '"') k++ else if (x == q) q = ' ' } else if (x == '\'' || x == '"') q = x else if (x == '\\') k++ else if (x == '(') n++ else if (x == ')' && --n == 0) return k; k++ }; return c.length }
        /** `$(...)`, crases e `$VAR`: devolve onde continuar. */
        fun troca(i: Int): Int {
            certa = false; ha = true
            if (c[i] == '`') { val f = c.indexOf('`', i + 1).let { if (it < 0) c.length else it }; if (fundo < 4) dentro += separa(c.substring(i + 1, f), fundo + 1); return f + 1 }
            if (c.getOrNull(i + 1) == '(') { val f = fecha(i + 1); if (fundo < 4) dentro += separa(c.substring(i + 2, f), fundo + 1); return f + 1 }
            b.append('$'); return i + 1
        }
        var i = 0
        while (i < c.length) { val x = c[i]
            when {
                x == '\\' -> { if (c.getOrNull(i + 1) != '\n') { c.getOrNull(i + 1)?.let(b::append); ha = true }; i += 2 }
                x == '\'' -> { val f = c.indexOf('\'', i + 1).let { if (it < 0) c.length else it }; b.append(c, i + 1, f); ha = true; i = f + 1 }
                x == '"' -> { ha = true; i++; while (i < c.length && c[i] != '"') { if (c[i] == '\\' && c.getOrNull(i + 1)?.let { it in "\"\\\$`" } == true) { b.append(c[i + 1]); i += 2 } else if (c[i] == '`' || c[i] == '$') i = troca(i) else b.append(c[i++]) }; i++ }
                x == '`' || x == '$' -> i = troca(i)
                x == '#' && !ha -> { while (i < c.length && c[i] != '\n') i++ }
                x == '\n' -> { linha(); i++; for (f in fins) { while (i < c.length) { val z = c.indexOf('\n', i).let { if (it < 0) c.length else it }; val l = c.substring(i, z).trim(); i = z + 1; if (l == f) break } }; fins.clear() }
                x == '>' || x == '<' || (x == '&' && c.getOrNull(i + 1) == '>') -> {
                    if (ha && b.all { it.isDigit() }) { b.clear(); ha = false } else palavra()
                    if (x == '<' && c.getOrNull(i + 1) == '(') { val f = fecha(i + 1); if (fundo < 4) dentro += separa(c.substring(i + 2, f), fundo + 1); i = f + 1 }
                    else { val o = c.substring(i).takeWhile { it in "<>&|" }.take(3); if (o.endsWith("&")) { i += o.length; while (c.getOrNull(i)?.let { it.isDigit() || it == '-' } == true) i++ } else { op = if (o == "<<" ) "<<" else if ('<' in o) "<" else ">"; i += o.length; if (op == "<<" && c.getOrNull(i) == '-') i++ } }
                }
                x in ";|&()" -> { linha(); i++ }
                x.isWhitespace() -> { palavra(); i++ }
                else -> { b.append(x); ha = true; i++ }
            }
        }
        linha()
        return saida + dentro
    }

    /** Os programas que o comando roda, sem o que só os envolve (sudo, env, `sh -c`...). */
    fun programas(c: String, fundo: Int = 0): List<Programa> = separa(c).flatMap { l ->
        var p = l.palavras
        while (p.isNotEmpty() && (p[0].t in PONTES || p[0].t.substringBefore('=', "").let { n -> n.isNotEmpty() && n.all { it.isLetterOrDigit() || it == '_' } })) { val ponte = p[0].t in PONTES; p = p.drop(1); if (ponte) while (p.isNotEmpty() && p[0].t.startsWith("-")) p = p.drop(1) }
        if (p.isEmpty()) return@flatMap emptyList()
        val nome = p[0].t.substringAfterLast('/'); val args = p.drop(1); val i = args.indexOfFirst { it.t.startsWith("-") && it.t.endsWith("c") }
        if (nome in SHELLS && i >= 0 && fundo < 4) args.getOrNull(i + 1)?.let { programas(it.t, fundo + 1) }.orEmpty() + Programa(nome, args) else listOf(Programa(nome, args))
    }
}
