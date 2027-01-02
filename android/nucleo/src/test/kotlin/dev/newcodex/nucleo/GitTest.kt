package dev.newcodex.nucleo

import java.net.InetAddress
import kotlinx.serialization.json.*
import org.junit.Assert.*
import org.junit.Rule
import org.junit.Test
import org.junit.rules.TemporaryFolder

class GitTest {
    @get:Rule val pasta = TemporaryFolder()
    private fun a(vararg p: Pair<String, String>, paths: List<String>? = null) = JsonObject(p.associate { (k, v) -> k to JsonPrimitive(v) } + if (paths == null) emptyMap() else mapOf("paths" to JsonArray(paths.map(::JsonPrimitive))))

    @Test fun `a tela sabe o que nasceu, o que sumiu e os ultimos commits`() {
        val raiz = pasta.newFolder("q"); val r = Repositorio(raiz) { null }; r.muda(a("action" to "init")); assertTrue(r.historia().isEmpty())
        raiz.resolve("a.js").writeText("a"); raiz.resolve("b.js").writeText("b"); r.muda(a("action" to "commit", "message" to "um")); raiz.resolve("a.js").writeText("aa"); r.muda(a("action" to "commit", "message" to "dois\n\ncorpo"))
        raiz.resolve("a.js").writeText("aaa"); raiz.resolve("b.js").delete(); raiz.resolve("c.js").writeText("c")
        val s = r.situacao(); assertEquals(listOf("a.js", "b.js", "c.js"), s.mudados); assertEquals(setOf("c.js"), s.novos); assertEquals(setOf("b.js"), s.sumidos)
        val l = r.historia(); assertEquals(listOf("dois", "um"), l.map { it.titulo }); assertEquals(40, l[0].id.length); assertTrue(System.currentTimeMillis() - l[0].quando in 0..60_000); assertEquals(1, r.historia(1).size)
    }
    @Test fun `do primeiro commit ao envio, sem levar segredo`() {
        val raiz = pasta.newFolder("p"); val r = Repositorio(raiz) { GitHub("ana", 7, "t") }
        assertTrue("not a Git" in assertThrows(IllegalArgumentException::class.java) { r.le(a("what" to "status")) }.message!!)
        r.muda(a("action" to "init"))
        raiz.resolve("a.js").writeText("um\n"); raiz.resolve(".env").writeText("K=segredo123"); raiz.resolve("b.js").writeText("b\n")
        assertEquals("On branch main\n? .env\n? a.js\n? b.js", r.le(a("what" to "status")))
        assertTrue(".env" in r.muda(a("action" to "commit", "message" to "um", paths = listOf("a.js", ".env"))))
        assertEquals("On branch main\n? .env\n? b.js", r.le(a("what" to "status")))
        assertTrue("ana: um" in r.le(a("what" to "log")))
        raiz.resolve("a.js").writeText("dois\n")
        assertTrue(r.le(a("what" to "diff")).let { "-um" in it && "+dois" in it && "b.js" !in it })
        r.muda(a("action" to "discard", paths = listOf("a.js"))); assertEquals("um\n", raiz.resolve("a.js").readText())
        raiz.resolve("a.js").delete(); r.muda(a("action" to "branch", "name" to "novo")); r.muda(a("action" to "commit", "message" to "dois"))
        assertEquals("On branch novo\n? .env", r.le(a("what" to "status")))
        assertTrue("nothing to commit" in assertThrows(IllegalArgumentException::class.java) { r.muda(a("action" to "commit", "message" to "x")) }.message!!)

        val longe = pasta.newFolder("longe.git"); ProcessBuilder("git", "init", "-q", "--bare", "-b", "novo", longe.path).start().waitFor()
        ProcessBuilder("git", "remote", "add", "origin", longe.path).directory(raiz).start().waitFor()
        assertEquals("Pushed novo to origin.", r.muda(a("action" to "push"))); assertEquals("Already up to date.", r.muda(a("action" to "push")))
        val outro = pasta.root.resolve("outro"); Repositorio.clona(longe.toURI().toString(), outro, null)
        val o = Repositorio(outro) { null }; o.muda(a("action" to "switch", "name" to "novo"))
        assertEquals("novo", Repositorio.ramoDe(outro))
        outro.resolve("c.js").writeText("c\n"); o.muda(a("action" to "commit", "message" to "tres")); o.muda(a("action" to "push"))
        r.muda(a("action" to "pull")); assertTrue(raiz.resolve("c.js").exists())
        // Os dois mudam: enviar sem trazer antes é recusado, e nunca forçado.
        outro.resolve("c.js").writeText("c2\n"); o.muda(a("action" to "commit", "message" to "4")); o.muda(a("action" to "push"))
        raiz.resolve("c.js").writeText("c3\n"); r.muda(a("action" to "commit", "message" to "5"))
        assertTrue("pull first" in assertThrows(IllegalArgumentException::class.java) { r.muda(a("action" to "push")) }.message!!)
        assertTrue("conflicts" in r.muda(a("action" to "pull"))); assertTrue("CONFLICT c.js" in r.le(a("what" to "status")))
        raiz.resolve("c.js").writeText("c4\n"); r.muda(a("action" to "commit", "message" to "junta")); r.muda(a("action" to "push"))
    }

    @Test fun `clone raso trabalha, junta e envia`() {
        fun sh(dir: java.io.File, c: String) = ProcessBuilder("sh", "-c", c).directory(dir).redirectErrorStream(true).start().let { p -> p.inputStream.readBytes().decodeToString().also { assertEquals(it, 0, p.waitFor()) } }
        val g = "git -c user.name=a -c user.email=a@a"
        val origem = pasta.newFolder("origem")
        sh(origem, "git init -q -b main; echo 0 > base; git add .; $g commit -qm c0; for i in $(seq 1 60); do echo \$i > f; git add .; $g commit -qm c\$i; done; git branch antigo HEAD~50; git config receive.denyCurrentBranch ignore")
        val aqui = pasta.root.resolve("aqui"); val anda = mutableListOf<Int>()
        Repositorio.clona(origem.toURI().toString(), aqui, null) { anda += it }
        val r = Repositorio(aqui) { null }
        val log = r.le(JsonObject(a("what" to "log") + ("count" to JsonPrimitive(200)))).lines()
        assertEquals("so os ultimos commits vieram", Repositorio.HISTORIA + 1, log.size)
        assertTrue("full_history" in log.last())
        aqui.resolve("novo").writeText("x"); r.muda(a("action" to "branch", "name" to "meu")); r.muda(a("action" to "commit", "message" to "meu")); r.muda(a("action" to "push"))
        assertTrue("meu" in sh(origem, "git log -1 --format=%s meu"))
        // Os dois lados andam; o ponto em comum esta no que ja veio.
        r.muda(a("action" to "switch", "name" to "main")); aqui.resolve("local").writeText("l"); r.muda(a("action" to "commit", "message" to "local"))
        sh(origem, "git checkout -q main 2>/dev/null; echo z > longe; git add .; $g commit -qm longe")
        assertTrue(r.muda(a("action" to "pull")).startsWith("Pulled")); assertTrue(aqui.resolve("longe").exists() && aqui.resolve("local").exists())
        r.muda(a("action" to "push")); assertTrue(r.situacao().let { it.frente == 0 && it.tras == 0 && it.mudados.isEmpty() && "antigo" in it.ramos })
        assertTrue("longe" in r.le(a("what" to "show", "commit" to "origin/main^2")) + r.le(a("what" to "show", "commit" to "origin/main^1")))
        r.muda(a("action" to "full_history")); assertTrue(r.le(JsonObject(a("what" to "log") + ("count" to JsonPrimitive(200)))).lines().size > 60)
        assertTrue(r.resumo()!!.startsWith("Git status when"))
    }

    @Test fun `memoria e skills`() {
        val m = Memoria(pasta.newFolder("mp"), pasta.newFolder("mg"))
        fun g(nome: String, conteudo: String, escopo: String = "project") = m.guarda(a("name" to nome, "description" to "linha \"um\"\ndois", "content" to conteudo, "type" to "feedback", "scope" to escopo))
        assertEquals("Saved project memory commit-style.", g("commit-style", "curto")); assertEquals("Updated project memory commit-style.", g("Commit-Style", "mais curto"))
        g("lingua", "pt", "general")
        assertTrue(m.indice(), "- commit-style (feedback): linha \"um\" dois" in m.indice() && "## General" in m.indice()); assertTrue("mais curto" in m.le("commit-style"))
        for (ruim in listOf("../x" to "a", "memory" to "a", "ok" to "token = ghp_aaaaaaaaaaaaaaaaaaaaaaaaaaaa")) assertThrows(IllegalArgumentException::class.java) { g(ruim.first, ruim.second) }
        m.esquece("lingua"); assertEquals(1, m.lista().size)
        val raiz = pasta.newFolder("proj"); val pessoais = pasta.newFolder("sk")
        fun poe(onde: java.io.File, nome: String, texto: String) = onde.resolve(nome).apply { mkdirs() }.resolve("SKILL.md").writeText(texto)
        poe(raiz.resolve(".claude/skills"), "a", "---\nname: revisa\ndescription: do projeto\n---\nfaça \$ARGUMENTS"); poe(pessoais.resolve("repo/skills"), "b", "---\nname: revisa\ndescription: pessoal\n---\n"); poe(pessoais, "c", "---\nname: desenho\ndescription: d\n---\ncorpo")
        val s = Skills(raiz, pessoais)
        assertEquals(listOf("revisa" to "do projeto", "desenho" to "d"), s.lista.map { it.nome to it.descricao })
        assertTrue("faça agora" in s.carrega("revisa", "agora")); assertEquals(listOf("desenho"), s.citadas("use \$desenho, e não \$revisar nem \$HOME"))
    }

    @Test fun `endereco para clonar`() {
        assertEquals("https://github.com/a/b.git", Repositorio.enderecoDe(" a/b ")); assertEquals("https://x.org/a/b", Repositorio.enderecoDe("https://x.org/a/b/"))
        for (ruim in listOf("http://x/a", "git@github.com:a/b", "file:///a", "/etc/x")) assertThrows(IllegalArgumentException::class.java) { Repositorio.enderecoDe(ruim) }
    }

    @Test fun `html em texto, e so enderecos publicos`() {
        assertEquals("# Oi & tchau\num dois (https://a.b/c)\n- item é\nfim 1 < 2", Web.emTexto("<head><title>x</title></head><h1>Oi &amp; tchau</h1><script>var a='<p>';</script><p>um\n  <a class=x href=\"https://a.b/c\">dois</a></p><!-- <p>nada --><ul><li>item &#233;</li></ul>fim 1 &lt; 2"))
        for (i in listOf("127.0.0.1", "10.0.0.1", "192.168.1.1", "172.16.0.1", "169.254.1.1", "100.64.0.1", "0.0.0.0", "::1", "fd00::1", "fe80::1")) assertFalse(i, Web.publico(InetAddress.getByName(i)))
        assertTrue(Web.publico(InetAddress.getByName("8.8.8.8")))
    }
}
