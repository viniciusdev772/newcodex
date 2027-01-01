package dev.newcodex.nucleo

import java.net.InetAddress
import java.net.ServerSocket
import org.junit.Assert.*
import org.junit.Rule
import org.junit.Test
import org.junit.rules.TemporaryFolder

class LocaisTest {
    @get:Rule val tmp = TemporaryFolder()
    private fun poe(n: String, t: String = "") = tmp.root.resolve(n).apply { parentFile.mkdirs(); writeText(t) }
    private fun ve() = Locais.jeitos(tmp.root).map { it.linha }

    @Test fun `le os enderecos que os servidores anunciam`() {
        val vite = "\u001b[32m➜\u001b[39m  Local:   \u001b[36mhttp://localhost:\u001b[1m5173\u001b[22m/loja/\u001b[39m\n  ➜  Network: use --host\n"
        assertEquals(listOf("http://localhost:5173/loja/"), Locais.enderecos(vite)); assertEquals(listOf("http://localhost:8000/"), Locais.enderecos("Starting development server at http://127.0.0.1:8000/\nQuit")); assertEquals(listOf("http://localhost:3000/", "https://localhost:8443/a"), Locais.enderecos("on http://0.0.0.0:3000. and https://[::1]:8443/a."))
        assertEquals(listOf("http://localhost:4000/"), Locais.enderecos("Server listening on port 4000")); assertEquals(emptyList<String>(), Locais.enderecos("veja https://vite.dev:443 e o relatório 3000")); assertEquals("a porta que voltou é a mais nova", listOf("http://localhost:2000/", "http://localhost:1000/"), Locais.enderecos("http://localhost:1000 http://localhost:2000 http://localhost:1000"))
        assertEquals(5173, Locais.porta("http://localhost:5173/loja/")); assertEquals(0, Locais.porta("http://localhost/"))
    }

    @Test fun `o toque acha o endereco, mesmo quebrado pelo programa`() {
        val tela = listOf("Abra no navegador:", "  https://claude.ai/oauth/authorize?cod", "  e=true&state=a-b_c", "", "veja (https://a.b/c), e pronto")
        val inteiro = "https://claude.ai/oauth/authorize?code=true&state=a-b_c"
        assertEquals(inteiro, Locais.tocado(tela, 1, 10, 40)); assertEquals(inteiro, Locais.tocado(tela, 2, 5, 40))
        assertEquals("https://a.b/c", Locais.tocado(tela, 4, 8, 40)); assertNull(Locais.tocado(tela, 4, 25, 40)); assertNull(Locais.tocado(tela, 0, 3, 40)); assertNull(Locais.tocado(tela, 9, 0, 40))
    }

    @Test fun `so vale a porta que responde`() { val s = ServerSocket(0, 5, InetAddress.getByName("127.0.0.1")); assertTrue(Locais.responde(s.localPort)); val p = s.localPort; s.close(); assertFalse(Locais.responde(p)); assertFalse(Locais.responde(0)) }

    @Test fun `acha como o projeto sobe, com o gerente certo, e instala o que falta`() {
        assertEquals(emptyList<String>(), ve()); poe("package.json", """{"scripts":{"build":"x","start":"node .","dev":"vite"},"devDependencies":{"vite":"8"}}"""); assertEquals(listOf("npm install && npm run dev", "npm install && npm run start"), ve())
        poe("pnpm-lock.yaml"); poe("node_modules/x"); assertEquals(listOf("pnpm run dev", "pnpm run start"), ve()); poe("package.json", "{quebrado"); assertEquals(emptyList<String>(), ve())
    }

    @Test fun `procura uma pasta abaixo so quando a raiz nao diz nada`() {
        poe("meu site/package.json", """{"scripts":{"dev":"vite"}}"""); poe("api/manage.py"); poe(".x/manage.py"); assertEquals(listOf("cd 'api' && python3 manage.py runserver", "cd 'meu site' && npm run dev"), ve()); assertEquals("npm run dev (meu site)", Locais.jeitos(tmp.root)[1].nome); poe("index.php"); assertEquals(listOf("php -S localhost:8000"), ve())
    }
}
