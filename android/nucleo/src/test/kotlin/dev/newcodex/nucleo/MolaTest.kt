package dev.newcodex.nucleo

import org.junit.Assert.*
import org.junit.Test
import kotlin.math.abs

class MolaTest {
    private val molas = listOf(Mola(0.6, 800.0), Mola(0.9, 700.0), Mola(1.0, 1600.0), Mola(1.4, 300.0))
    private fun vai(m: Mola, quadro: Double, ate: Double, v: Double = 0.0) = Massa(0.0, 0.001).apply { alvo = 1.0; velocidade = v; var t = 0.0; while (t < ate - 1e-9) { m.anda(this, quadro); t += quadro } }

    @Test fun `quadros atrasados nao mudam o caminho`() { for (m in molas) { val a = vai(m, 0.004, 0.096, 7.0); val b = vai(m, 0.048, 0.096, 7.0); assertEquals(a.onde, b.onde, 1e-9); assertEquals(a.velocidade, b.velocidade, 1e-8) } }
    @Test fun `a velocidade e a derivada do lugar`() { for (m in molas) { val a = vai(m, 0.05, 0.05); val antes = a.onde; val v = a.velocidade; m.anda(a, 1e-6); assertEquals(v, (a.onde - antes) / 1e-6, 1e-2) } }
    @Test fun `toda mola chega e para no alvo`() { for (m in molas) { val c = Massa(0.0, 0.001).apply { alvo = 1.0 }; var n = 0; while (c.anda(m, 1 / 60.0)) assertTrue(++n < 200); assertEquals(1.0, c.onde, 0.0); assertEquals(0.0, c.velocidade, 0.0) } }
    @Test fun `so a que balanca passa do ponto`() { fun topo(m: Mola) = Massa(0.0, 1e-4).run { alvo = 1.0; var x = 0.0; while (anda(m, 1 / 240.0)) x = maxOf(x, onde); x }
        assertTrue(topo(Mola(0.6, 800.0)) > 1.05); assertTrue(topo(Mola(1.0, 800.0)) <= 1.0) }
    @Test fun `jogada com forca passa do alvo, e a parede a segura`() { fun fundo(piso: Double) = Massa(1.0, 1e-3, piso).run { alvo = 0.0; velocidade = -60.0; var x = 1.0; var n = 0; while (anda(Mola(1.0, 420.0), 1 / 120.0)) { x = minOf(x, onde); assertTrue(++n < 400) }; assertEquals(0.0, onde, 0.0); x }
        assertTrue(fundo(Double.NEGATIVE_INFINITY) < -0.05); assertTrue(fundo(0.0) >= 0) }
    @Test fun `mudar de ideia no meio nao da tranco`() { val m = Mola(0.9, 700.0); val c = vai(m, 0.01, 0.06); val v = c.velocidade; val onde = c.onde; assertTrue(v > 0)
        c.alvo = 0.0; m.anda(c, 1e-6); assertEquals(v, c.velocidade, abs(v) * 1e-3); assertEquals(onde, c.onde, 1e-4) }
    @Test fun `um empurrao rapido vai longe, e puxar demais resiste`() { assertEquals(499.0, Gesto.projeta(1000.0), 0.01); assertEquals(-Gesto.projeta(1000.0), Gesto.projeta(-1000.0), 0.0)
        assertTrue(Gesto.resiste(100.0, 400.0) in 30.0..60.0); assertTrue(Gesto.resiste(1e6, 400.0) < 400); assertEquals(-Gesto.resiste(50.0, 400.0), Gesto.resiste(-50.0, 400.0), 0.0) }
    @Test fun `a curva do voltar responde logo e nunca recua`() { assertEquals(0.0, Curva.VOLTAR.em(0.0), 0.0); assertEquals(1.0, Curva.VOLTAR.em(1.0), 0.0); assertTrue(Curva.VOLTAR.em(0.2) > 0.4); var antes = 0.0; for (i in 1..50) { val x = Curva.VOLTAR.em(i / 50.0); assertTrue(x >= antes); antes = x }
        assertEquals(0.3, Curva(1 / 3.0, 1 / 3.0, 2 / 3.0, 2 / 3.0).em(0.3), 1e-5) }
}
