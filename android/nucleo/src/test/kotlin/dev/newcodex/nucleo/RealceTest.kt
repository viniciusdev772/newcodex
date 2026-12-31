package dev.newcodex.nucleo

import org.junit.Assert.*
import org.junit.Test

class RealceTest {
    private fun ve(t: String, f: List<Realce.Faixa>) = f.joinToString(" ") { "${it.tipo.name.take(3)}:${t.substring(it.de, it.ate)}" }
    private fun c(t: String, l: String) = ve(t, Realce.faixas(t, l))

    @Test fun `a linguagem vem do nome do arquivo ou da cerca`() {
        for ((n, l) in listOf("src/a.kt" to "kt", "kt" to "kt", "x.gradle.kts" to "kts", "Dockerfile" to "dockerfile", "Dockerfile.dev" to "dockerfile", "Makefile" to "makefile", ".env.local" to "dotenv", "a.vue" to "html", "agua.usf" to "cpp", "jogador.gd" to "python", "a.mjs" to "javascript", "nada.qwe" to null, "" to null, "LICENSE" to null)) assertEquals(n, l, Realce.lingua(n))
    }

    @Test fun `cada linguagem que o app promete ganha cor`() {
        for (l in "bash c cs cpp css dart dockerfile go graphql html ini java js json jsx kt makefile md php pgsql ps1 properties proto py rb rs sh sql swift toml tsx ts xml yaml zsh".split(' ')) assertNotNull(l, Realce.lingua(l))
        assertEquals("PAL:const NUM:12 FUN:soma TEX:'a' COM:// fim", c("const x = 12 + soma('a') // fim", "js")); assertTrue(c("class Casa: pass", "py"), "PAL:class CLA:Casa" in c("class Casa: pass", "py")); assertTrue("COM:# x" in c("# x\necho oi", "bash")); assertEquals("", c("qualquer coisa", "nada"))
    }

    @Test fun `um comentario de varias linhas segue colorido em cada uma`() {
        val t = "a = 1 /* um\ndois\n\ntres */ let b"; val l = t.split('\n'); val f = Realce.porLinha(t, "js"); assertEquals(l.size, f.size)
        assertEquals(listOf("NUM:1 COM:/* um", "COM:dois", "", "COM:tres */ PAL:let"), l.indices.map { ve(l[it], f[it]) })
    }

    @Test fun `no diff cada lado e lido inteiro`() {
        val l = listOf(LinhaDoDiff(' ', 1, "/* a"), LinhaDoDiff('-', 2, "velho */"), LinhaDoDiff('+', 2, "novo"), LinhaDoDiff(' ', 3, "let */ let"), LinhaDoDiff('…', 0, ""), LinhaDoDiff(' ', 9, "let x"))
        val f = Realce.doDiff(l, "a.js"); assertEquals("COM:velho */", ve(l[1].texto, f[1])); assertEquals("COM:novo", ve(l[2].texto, f[2])); assertEquals("PAL:let", ve(l[5].texto, f[5])); assertTrue(Realce.doDiff(l, "a.qwe").all { it.isEmpty() })
    }

    @Test fun `um patch em texto usa a linguagem de cada arquivo`() {
        val p = "*** Update File: a.js\n@@\n let a\n-let b\n+let c\n*** Add File: b.py\n+def f(): pass"
        assertEquals("COM:*** Update File: a.js COM:@@ PAL:let MEN:-let b PAL:let MAI:+let c PAL:let COM:*** Add File: b.py MAI:+def f(): pass PAL:def FUN:f PAL:pass", c(p, "diff").replace("PAL:let MEN", "PAL:let MEN"))
        val g = "--- a/x.sql\n+++ b/x.sql\n@@ -1 +1 @@\n--- velho\n+select 1"; assertTrue(c(g, "patch"), c(g, "patch").contains("MEN:--- velho")); assertEquals("MAI:+a MEN:-b", c("+a\n-b\n c", "diff"))
        assertTrue("PAL:let" in ve("a.js\n+ let x", Realce.remendo("a.js\n+ let x", "a.js")))
    }

    @Test fun `as cores acompanham o que se digita`() {
        val a = "let a = 'x' // fim"; for (b in listOf("let abc = 'x' // fim", "let a = 'xyz' // fim", "'x' // fim", "", "let a = 'x' // fim\n", a)) { val f = Realce.acompanha(a, b, Realce.faixas(a, "js")); assertTrue(b, f.all { it.de in 0 until it.ate && it.ate <= b.length }) }
        val b = "let a = 'xyz' // fim"; assertEquals("PAL:let TEX:'xyz' COM:// fim", ve(b, Realce.acompanha(a, b, Realce.faixas(a, "js"))))
    }

    @Test fun `texto cortado ou estranho nao quebra, e um arquivo grande e rapido`() {
        for (l in listOf("js", "py", "sh", "html", "css", "sql", "md", "yaml", "diff")) for (t in listOf("\"", "'", "/*", "\"\\", "<a \"", "`\${", "+", "-", "\n", "@@")) { Realce.faixas(t, l).forEach { assertTrue(it.de < it.ate && it.ate <= t.length) }; Realce.porLinha(t, l) }
        val t = "const soma = (a, b) => { return `x ${'$'}{a + b}` } // fim\n".repeat(15_000); val x = System.nanoTime(); Realce.porLinha(t, "js"); val ms = (System.nanoTime() - x) / 1_000_000; println("realce de ${t.length / 1000} mil letras: $ms ms"); assertTrue("$ms ms", ms < 5000)
    }
}
