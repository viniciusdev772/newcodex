package dev.newcodex.nucleo

import java.nio.file.Files
import java.util.concurrent.Executors
import java.util.concurrent.atomic.AtomicLong
import kotlinx.coroutines.*
import kotlinx.serialization.json.*
import mockwebserver3.*
import okhttp3.OkHttpClient
import org.junit.Assert.*
import org.junit.Rule
import org.junit.Test
import org.junit.rules.TemporaryFolder

/** Nada pesado na thread de quem chama, que no app é a da tela, e nada olhando o relógio à toa, que gasta bateria. */
class FolgaTest {
    @get:Rule val tmp = TemporaryFolder()

    /** Quanto tempo do processador a thread "da tela" gastou em `faz`. */
    private fun naTela(faz: suspend () -> Unit): Long {
        val ex = Executors.newSingleThreadExecutor(); val gasto = AtomicLong(); val mx = java.lang.management.ManagementFactory.getThreadMXBean(); fun cpu() = ex.submit<Long> { mx.currentThreadCpuTime }.get()
        ex.asCoroutineDispatcher().use { d -> runBlocking(d) { faz() }; val a = cpu(); runBlocking(d) { faz() }; gasto.set(cpu() - a) }
        return gasto.get() / 1_000_000
    }

    @Test fun `resumir e pedir nao ocupam a thread da tela`() {
        val srv = MockWebServer().apply { start(); dispatcher = object : Dispatcher() { override fun dispatch(request: RecordedRequest) = MockResponse.Builder().body("data: {\"type\":\"response.output_text.delta\",\"delta\":\"resumo\"}\n\ndata: {\"type\":\"response.output_item.done\",\"item\":{\"type\":\"message\",\"role\":\"assistant\",\"content\":[{\"type\":\"output_text\",\"text\":\"resumo\"}]}}\n\ndata: {\"type\":\"response.completed\",\"response\":{\"id\":\"r\",\"usage\":{\"total_tokens\":5}}}\n\ndata: [DONE]\n\n").addHeader("content-type", "text/event-stream").build() } }
        val m = Modelo("x/y", 1_000_000, listOf("low"), "low"); val pr = OpenRouter(OkHttpClient(), srv.url("/").toString().trimEnd('/')) { "k" }
        val raiz = tmp.newFolder("p").canonicalFile; val c = tmp.root.resolve("c.jsonl")
        c.writeText((1..3000).joinToString("") { """{"type":"message","role":"${if (it % 2 == 1) "user" else "assistant"}","content":${JsonPrimitive("fala $it " + "palavra ".repeat(200))}}""" + "\n" })
        val s = Sessao("s", Projeto(raiz, tmp.root.resolve("saidas")), c, object : Tela { override suspend fun aprova(a: Acao): Resposta = Resposta.Sim }) { pr }
        val pedir = naTela { withTimeout(30_000) { s.turno(JsonPrimitive("oi"), m) } }; val resumir = naTela { withTimeout(30_000) { s.compacta(m, manual = true) } }
        s.fecha(); srv.close()
        assertTrue("pedir gastou $pedir ms da tela", pedir < 60); assertTrue("resumir gastou $resumir ms da tela", resumir < 60)
    }
    @Test fun `quem espera um comando quieto dorme ate sair algo ou acabar`() {
        val c = Comando(DoAndroid, "echo um; sleep 1; echo dois; sleep 1", tmp.root); var visto = 0L; var acordou = 0
        while (true) { visto = c.aguarda(visto); acordou++; if (c.espera(0)) break }
        assertEquals("um\ndois\n", c.tudo()); assertEquals("exit code 0", c.fim); assertTrue("acordou $acordou vezes", acordou in 2..6)
        val parado = Comando(DoAndroid, "sleep 30", tmp.root); Thread { Thread.sleep(300); parado.para("chega") }.start(); val t = System.nanoTime(); while (!parado.espera(0)) parado.aguarda(0)
        assertTrue((System.nanoTime() - t) / 1_000_000 < 5000); assertEquals("chega", parado.fim); assertFalse(Comando(DoAndroid, "sleep 5", tmp.root).let { x -> x.espera(100).also { x.para("fim") } })
    }
    @Test fun `apagar uma pasta nao segue ligacoes`() {
        val fora = tmp.newFolder("fora"); fora.resolve("importante.txt").writeText("x"); val p = tmp.newFolder("projeto"); p.resolve("a/b").mkdirs(); p.resolve("a/b/c.txt").writeText("y")
        Files.createSymbolicLink(p.resolve("ligada").toPath(), fora.toPath()); Files.createSymbolicLink(p.resolve("quebrada").toPath(), tmp.root.resolve("nada").toPath())
        assertTrue(p.apagaTudo()); assertFalse(p.exists()); assertEquals("x", fora.resolve("importante.txt").readText()); assertTrue(tmp.root.resolve("nunca-houve").apagaTudo())
    }
    @Test fun `espera pelo relogio`() = runBlocking { val t = System.currentTimeMillis(); esperaAte(t - 5); esperaAte(t + 250); assertTrue(System.currentTimeMillis() - t in 250..2000) }
    @Test fun `a estante grava por onde mandarem`() {
        val fila = ArrayList<() -> Unit>(); val f = tmp.root.resolve("estante.json"); val e = Estante(tmp.root.resolve("conversas"), f) { fila += it }
        e.renomeia("p", null, "Meu projeto"); e.solta("q"); assertEquals("Meu projeto", e.nomeDe("p")); assertFalse(f.exists())
        fila.forEach { it() }; Estante(tmp.root.resolve("conversas"), f).let { assertEquals("Meu projeto", it.nomeDe("p")); assertTrue(it.ehSolta("q")) }
    }
}
