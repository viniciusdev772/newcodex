package dev.newcodex.nucleo

import java.io.IOException
import kotlinx.coroutines.CancellationException
import org.junit.Assert.*
import org.junit.Rule
import org.junit.Test
import org.junit.rules.TemporaryFolder

class FalhasTest {
    @get:Rule val pasta = TemporaryFolder()
    private var hora = 1000L
    private fun abre(versao: String = "0.21.0 (23)") = Falhas(pasta.root.resolve("erros/erros.json"), versao, { listOf("gho_segredo123", "curto") }) { hora }
    private fun cai(m: String = "caiu"): Exception = IllegalStateException(m, IOException("raiz"))

    @Test fun `o mesmo erro no mesmo lugar e um registro so`() {
        val f = abre(); val l = List(3) { cai("caiu $it") }
        for (e in l) { hora += 10; assertTrue(f.guarda(e, Falhas.Tipo.APARECEU)) }
        assertFalse("a tela redesenhou: a mesma excecao nao conta de novo", f.guarda(l[0], Falhas.Tipo.APARECEU))
        val x = f.lista().single(); assertEquals(3, x.vezes); assertEquals(1010L, x.primeira); assertEquals(1030L, x.ultima); assertEquals("caiu 2", x.mensagem); assertTrue("Caused by: java.io.IOException: raiz" in x.pilha)
    }
    @Test fun `fica no disco, e o que fechou o app vem primeiro`() {
        abre().run { guarda(IOException("sem rede"), Falhas.Tipo.PREVISTO); guarda(cai(), Falhas.Tipo.FECHOU, "main") }
        val l = abre().lista(); assertEquals(listOf(Falhas.Tipo.FECHOU, Falhas.Tipo.PREVISTO), l.map { it.tipo }); assertEquals("main", l[0].onde)
        abre().apaga(listOf(l[0].id)); assertEquals(listOf("sem rede"), abre().lista().map { it.mensagem })
    }
    @Test fun `outra versao do app e outro registro`() { val a = abre(); val b = { cai() }; a.guarda(b(), Falhas.Tipo.APARECEU); abre("0.22.0 (24)").guarda(b(), Falhas.Tipo.APARECEU); assertEquals(2, abre().lista().size) }
    @Test fun `segredo nao fica escrito, nem na pilha`() { val f = abre(); f.guarda(cai("token gho_segredo123 recusado, curto"), Falhas.Tipo.APARECEU); val t = pasta.root.resolve("erros/erros.json").readText(); assertFalse("gho_segredo123" in t); assertEquals("token <SECRET> recusado, curto", f.lista().single().mensagem) }
    @Test fun `parar nao e erro`() { assertFalse(abre().guarda(CancellationException("parou"), Falhas.Tipo.APARECEU)); assertTrue(abre().lista().isEmpty()) }
    @Test fun `arquivo estragado nao impede de anotar`() { pasta.root.resolve("erros").mkdirs(); pasta.root.resolve("erros/erros.json").writeText("[{\"id\":"); val f = abre(); assertTrue(f.lista().isEmpty()); f.guarda(cai(), Falhas.Tipo.FECHOU); assertEquals(1, abre().lista().size) }
    @Test fun `cheio, sai primeiro o previsto`() {
        val f = abre(); f.guarda(cai(), Falhas.Tipo.FECHOU); f.guarda(IOException("rede"), Falhas.Tipo.PREVISTO)
        repeat(Falhas.MAXIMO - 1) { f.guarda(Falhas.Tipo.TRAVOU, "ANR", "", "at a.b$it", 5) }
        val l = f.lista(); assertEquals(Falhas.MAXIMO, l.size); assertEquals(Falhas.Tipo.FECHOU, l[0].tipo); assertTrue(l.none { it.tipo == Falhas.Tipo.PREVISTO })
    }
    @Test fun `o relatorio traz o que e preciso para corrigir`() { val f = abre(); f.guarda(cai("veio ``` no texto"), Falhas.Tipo.FECHOU, "main"); val t = Falhas.relatorio(f.lista(), "Pixel, Android 16"); for (x in listOf("Pixel, Android 16", "Crash: java.lang.IllegalStateException", "0.21.0 (23)", "Thread: main", "FalhasTest", "\n````\n")) assertTrue(x, x in t) }
}
