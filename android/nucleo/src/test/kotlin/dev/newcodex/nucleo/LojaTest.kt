package dev.newcodex.nucleo

import java.io.IOException
import java.security.MessageDigest
import kotlinx.coroutines.runBlocking
import mockwebserver3.Dispatcher
import mockwebserver3.MockResponse
import mockwebserver3.MockWebServer
import mockwebserver3.RecordedRequest
import org.junit.Assert.*
import org.junit.Assume.assumeTrue
import org.junit.Rule
import org.junit.Test
import org.junit.rules.TemporaryFolder

class LojaTest {
    @get:Rule val pasta = TemporaryFolder()
    private fun soma(t: String) = MessageDigest.getInstance("SHA-1").run { update("blob ${t.encodeToByteArray().size}\u0000".encodeToByteArray()); digest(t.encodeToByteArray()) }.joinToString("") { "%02x".format(it) }

    @Test fun `acha, confere e instala`() = runBlocking {
        val md = "---\nname: Revisor Bom\ndescription: revisa\n---\nfaça <!-- segredo --> isso\u200b"; val sh = "#!/bin/sh\necho oi"
        var arvore = ""; var entregue = md
        MockWebServer().use { srv ->
            srv.dispatcher = object : Dispatcher() { override fun dispatch(request: RecordedRequest): MockResponse { val p = request.url.encodedPath; return when {
                p == "/api/search" -> MockResponse(body = """{"skills":[{"source":"a/b","skillId":"revisor","name":"revisor","installs":7},{"source":"../x","skillId":"mau"},{"source":"a/b","skillId":".."}]}""")
                p.endsWith("/commits/HEAD") -> MockResponse(body = "a".repeat(40)); "/git/trees/" in p -> MockResponse(body = arvore)
                p.endsWith("SKILL.md") -> if ("HEAD" in p && "/skills/revisor/" !in p) MockResponse(code = 404) else MockResponse(body = entregue); p.endsWith("roda.sh") -> MockResponse(body = sh); else -> MockResponse(code = 404)
            } } }
            srv.start(); val u = srv.url("/").toString().trimEnd('/')
            val l = LojaDeSkills({ null }, loja = u, api = u, cru = u)
            val achadas = l.busca("revisar"); assertEquals(listOf(LojaDeSkills.Achada("a/b", "revisor", "revisor", 7, "revisa")), achadas)
            fun e(p: String, t: String, modo: String = "100644", tam: Int = t.encodeToByteArray().size) = """{"path":"$p","type":"blob","mode":"$modo","size":$tam,"sha":"${soma(t)}"}"""
            fun arv(vararg x: String) { arvore = """{"truncated":false,"tree":[${x.joinToString(",")}]}""" }
            arv(e("skills/revisor/SKILL.md", md), e("skills/revisor/scripts/roda.sh", sh, "100755"), e("outra/x", "x"))
            val b = l.baixa(achadas[0]); assertEquals(listOf("scripts/roda.sh"), b.scripts); assertEquals(listOf("SKILL.md: segredo", "SKILL.md: 1 ⍰"), b.escondidos)
            val dir = l.instala(b, pasta.newFolder("sk")); assertEquals("revisor-bom", dir.name); assertTrue(dir.resolve("scripts/roda.sh").canExecute())
            assertEquals(listOf("RevisorBom").size, 1); assertEquals("revisa", Skills(pasta.newFolder("p"), dir.parentFile).lista.single().descricao)
            entregue = "outra coisa"; assertThrows(IOException::class.java) { runBlocking { l.baixa(achadas[0]) } }; entregue = md
            for (mau in listOf(e("skills/revisor/../../x", "x"), e("skills/revisor/l", "x", "120000"), e("skills/revisor/g", "x", tam = 9_000_000))) { arv(e("skills/revisor/SKILL.md", md), mau); assertThrows(IllegalArgumentException::class.java) { runBlocking { l.baixa(achadas[0]) } } }
        }
    }

    @Test fun `a loja de verdade responde`() = runBlocking {
        assumeTrue(System.getenv("NEWCODEX_LINUX") != null)
        val l = LojaDeSkills({ null }); val a = l.busca("react"); println(a.take(4).joinToString("\n")); assertTrue(a.size > 3)
    }
}
