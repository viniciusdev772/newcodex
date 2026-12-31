package dev.newcodex.nucleo

import dev.newcodex.nucleo.Trecho.*
import org.junit.Assert.*
import org.junit.Test

class MarcacaoTest {
    /** Uma forma curta de ver o que foi lido. */
    private fun t(l: List<Trecho>): String = l.joinToString("") { when (it) { is Texto -> it.t; is Codigo -> "`${it.t}`"; is Forte -> "<b>${t(it.filhos)}</b>"; is Enfase -> "<i>${t(it.filhos)}</i>"; is Riscado -> "<s>${t(it.filhos)}</s>"; is Link -> "[${t(it.filhos)}→${it.url}]"; is Imagem -> "{${it.alt}→${it.url}}"; is Nota -> "^${it.nome}" } }
    private fun m(b: Marca): String = when (b) {
        is Marca.Paragrafo -> "p(${t(b.t)})"; is Marca.Titulo -> "h${b.nivel}(${t(b.t)})"; is Marca.Codigo -> "code${if (b.aberto) "+" else ""}:${b.lingua}(${b.t})"; Marca.Regua -> "hr"
        is Marca.Lista -> "${if (b.inicio == null) "ul" else "ol${b.inicio}"}(${b.itens.joinToString("|") { i -> (when (i.feito) { null -> ""; true -> "x:"; false -> "_:" }) + i.blocos.joinToString(",", transform = ::m) }})"
        is Marca.Citacao -> "q${b.tipo.orEmpty()}(${b.blocos.joinToString(",", transform = ::m)})"; is Marca.Detalhes -> "det(${t(b.resumo)};${b.blocos.joinToString(",", transform = ::m)})"; is Marca.Rodape -> "fn${b.nome}(${b.blocos.joinToString(",", transform = ::m)})"
        is Marca.Tabela -> "tab${b.lados}(${(listOf(b.cabeca) + b.linhas).joinToString(" / ") { it.joinToString("|", transform = ::t) }})"
    }
    private fun le(s: String, chegando: Boolean = false) = Marcacao().le(s, chegando).joinToString(" ", transform = ::m)
    private fun linha(s: String, chegando: Boolean = false) = le(s, chegando).removePrefix("p(").removeSuffix(")")

    @Test fun `a tabela do print, colada no paragrafo e seguida de lista`() {
        val r = le("**O que mudou**\n\n| Regra | Antes | Agora |\n|---|---|---|\n| Antecedência para marcar | 30 min | **60 min** |\n| Telefone | fixo | **só celular com o 9** |\n- A exigência do 9\n- O painel")
        assertEquals("p(<b>O que mudou</b>) tab[-1, -1, -1](Regra|Antes|Agora / Antecedência para marcar|30 min|<b>60 min</b> / Telefone|fixo|<b>só celular com o 9</b>) ul(p(A exigência do 9)|p(O painel))", r)
        assertEquals("p(Veja:) tab[-1, 1](a|b / 1|2)", le("Veja:\n| a | b |\n|:--|--:|\n| 1 | 2 |"))
        assertEquals("tab[0, -1](a|b / `x|y`|c | d / só um|)", le("a | b\n:-:|---\n`x|y` | c | d\nsó um"))
        assertEquals("p(uso a | b no shell)", le("uso a | b no shell")); assertEquals("p(ou isso) h2(x)", le("ou isso\n\nx\n---"))
    }

    @Test fun `listas dentro de listas, tarefas e codigo dentro do item`() {
        assertEquals("ol1(p(um),ul(p(a)|p(b),ul(p(c)))|p(dois))", le("1. um\n  - a\n  - b\n    - c\n2. dois"))
        assertEquals("ul(x:p(feito)|_:p(falta <b>isso</b>))", le("- [x] feito\n- [ ] falta **isso**"))
        assertEquals("ol3(p(rode:),code:sh(npm test),p(e veja)|p(fim))", le("3. rode:\n\n   ```sh\n   npm test\n   ```\n\n   e veja\n4. fim"))
        assertEquals("ul(p(a\ncontinua)|p(b)) p(fora)", le("* a\ncontinua\n* b\n\nfora")); assertEquals("ul(p(a)) ol1(p(b))", le("- a\n1. b")); assertEquals("p(foi em\n2026. Depois, nada)", le("foi em\n2026. Depois, nada"))
    }

    @Test fun `enfase como no GitHub`() {
        for ((s, r) in listOf("***a* b**" to "<b><i>a</i> b</b>", "**a *b* c**" to "<b>a <i>b</i> c</b>", "a_b_c e _d_" to "a_b_c e <i>d</i>", "2 * 3 * 4" to "2 * 3 * 4", "**Arquivos:** `a*b*`" to "<b>Arquivos:</b> `a*b*`", "~~x~~ ~y~" to "<s>x</s> ~y~", "\\*não\\*" to "*não*", "***x***" to "<i><b>x</b></i>", "**\"Olá\"**, fim" to "<b>\"Olá\"</b>, fim", "a ** b" to "a ** b", "``a`b``" to "`a`b`", "5 &lt; 6 &amp; &#x41; &nada;" to "5 < 6 & A &nada;", "a<br>b <kbd>Ctrl</kbd> <T>" to "a\nb `Ctrl` <T>"))
            assertEquals(s, r, linha(s))
    }

    @Test fun `links, soltos, com parenteses, por referencia, e so os que se pode abrir`() {
        assertEquals("[a (b)→https://x.y/w_(z)] fim", linha("[a (b)](https://x.y/w_(z) \"dica\") fim")); assertEquals("veja [https://a.b/c?d=1→https://a.b/c?d=1]. E ([http://b.c/d→http://b.c/d])", linha("veja https://a.b/c?d=1. E (http://b.c/d)"))
        assertEquals("p([Doc→https://d.e])", le("[Doc][1]\n\n[1]: https://d.e")); assertEquals("ver (javascript:x())", linha("[ver](javascript:x())")); assertEquals("lib.ts (src/lib.ts)", linha("[lib.ts](src/lib.ts)")); assertEquals("{logo→a.png}", linha("![logo](a.png)"))
        assertEquals("x[0] e [y]", linha("x[0] e [y]")); assertEquals("p(fato^1) fn1(p(a fonte))", le("fato[^1]\n\n[^1]: a fonte"))
    }

    @Test fun `titulos, cercas, citacoes, alertas, regua e detalhes`() {
        assertEquals("h2(A `b`) p(#sem espaço) hr h1(T)", le("## A `b` ##\n#sem espaço\n\n***\nT\n==="))
        assertEquals("code:kotlin(a\n```\nb) code:(x)", le("````kotlin title=\"x\"\na\n```\nb\n````\n~~~\nx\n~~~"))
        assertEquals("q(p(a\nb),ul(p(c))) qWARNING(p(cuidado))", le("> a\nb\n> - c\n\n> [!WARNING]\n> cuidado")); assertEquals("det(<b>mais</b>;ul(p(a))) p(z)", le("<details>\n<summary><b>mais</b></summary>\n\n- a\n\n</details>\nz"))
    }

    @Test fun `chegando aos poucos nunca mostra marca solta, e o que ficou pronto e o mesmo objeto`() {
        assertEquals("a <b>neg</b>", linha("a **neg", true)); assertEquals("a", linha("a **", true).trim()); assertEquals("a **neg", linha("a **neg")); assertEquals("use `git st`", linha("use `git st", true)); assertEquals("veja a doc", linha("veja [a doc](https://x", true))
        assertEquals("tab[-1, -1](a|b)", le("| a | b |", true)); assertEquals("tab[-1, -1](a|b)", le("| a | b |\n|--", true)); assertEquals("code+:js(let a)", le("```js\nlet a", true))
        val texto = "# T\n\num **dois**\n\n| a | b |\n|---|---|\n| 1 | 2 |\n\n- x\n  - y\n\n- z\n\n```js\nif (a) {\n\n  b()\n}\n```\n\nfim [l](https://a.b) e `c`\n"
        val l = Marcacao(); var antes = emptyList<Marca>()
        for (n in 1..texto.length) { val agora = l.le(texto.take(n), true); for (i in 0 until minOf(antes.size, agora.size) - 1) assertSame("letra $n, bloco $i", antes[i], agora[i]); assertEquals("letra $n", Marcacao().le(texto.take(n), true), agora); antes = agora }
        assertEquals(Marcacao.le(texto), l.le(texto))
    }

    @Test fun `texto estranho nao trava nem se perde`() {
        val pedacos = listOf("*", "**", "_", "`", "```", "[", "](", ")", "|", "\n", "- ", "1. ", "> ", "#", "<", ">", "a", " ", "é", "~~", "|--|", "\\", "&", "!", "<details>", "  ")
        val sorte = java.util.Random(7)
        repeat(4000) { val s = (0..sorte.nextInt(40)).joinToString("") { pedacos[sorte.nextInt(pedacos.size)] }; val r = Marcacao().le(s, it % 2 == 0).joinToString("", transform = ::m); if (it % 2 == 1 && "```" !in s && "~~~" !in s) assertEquals(s, s.count { c -> c == 'é' }, r.count { c -> c == 'é' }) }
        val t = System.nanoTime(); Marcacao.le("*a **b ".repeat(3000)); Marcacao.le("[".repeat(3000)); Marcacao.le("> ".repeat(500) + "x"); Marcacao.le("`a ".repeat(3000)); val ms = (System.nanoTime() - t) / 1_000_000; println("piores casos: $ms ms"); assertTrue("$ms ms", ms < 4000)
    }

    @Test fun `cores de codigo`() {
        fun c(t: String, l: String) = Realce.faixas(t, l).joinToString(" ") { "${it.tipo.name.take(3)}:${t.substring(it.de, it.ate)}" }
        assertEquals("PAL:const NUM:12 FUN:soma TEX:'a\\'b' COM:// fim", c("const x = 12 + soma('a\\'b') // fim", "js")); assertEquals("CHA:\"a\" TEX:\"b\" PAL:true", c("{\"a\": \"b\", c: true}".replace("c: ", ""), "json").replace(" CHA:c", ""))
        assertEquals("COM:# x PAL:echo TEX:\"\$#\"", c("# x\necho \"\$#\"", "bash")); assertEquals("MAI:+a MEN:-b", c("+a\n-b\n c", "diff")); assertEquals("PAL:<a CHA:href TEX:\"x\" PAL:> PAL:</a PAL:>", c("<a href=\"x\">t</a>", "html")); assertEquals("", c("qualquer coisa", "nada"))
        for (l in listOf("js", "py", "sh", "html", "css", "sql")) for (t in listOf("\"", "'", "/*", "\"\\", "<a \"", "`")) Realce.faixas(t, l).forEach { assertTrue(it.de < it.ate && it.ate <= t.length) }
    }
}
