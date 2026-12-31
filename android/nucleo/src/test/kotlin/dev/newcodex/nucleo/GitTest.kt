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
