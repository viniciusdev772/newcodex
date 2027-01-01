package dev.newcodex.nucleo

import java.time.ZoneId
import java.time.ZonedDateTime
import org.junit.Assert.*
import org.junit.Rule
import org.junit.Test
import org.junit.rules.TemporaryFolder

/** O horário do /schedule e a lista dos pedidos marcados. */
class AgendaTest {
    @get:Rule val tmp = TemporaryFolder()
    private val z = ZoneId.of("America/Sao_Paulo")
    private fun em(ano: Int, m: Int, d: Int, h: Int, min: Int = 0) = ZonedDateTime.of(ano, m, d, h, min, 0, 0, z).toInstant().toEpochMilli()
    private val agora = em(2027, 1, 1, 15, 30)
    private fun le(t: String, ingles: Boolean = false) = Agenda.le(t, agora, ingles, z)
    private fun falha(t: String) = assertThrows(Agenda.NaoLi::class.java) { le(t) }.motivo

    @Test fun `le o horario das primeiras palavras, e o resto e o pedido`() {
        le("in 1h30 rode\nos testes").let { assertEquals(Agenda.Tipo.EM, it.tipo); assertEquals(agora + 90 * 60_000, it.quando); assertEquals("rode\nos testes", it.resto) }
        assertEquals(em(2027, 1, 1, 18, 30), le("18:30 x").quando); assertEquals(em(2027, 1, 2, 9), le("9am x").quando); assertEquals(em(2027, 1, 2, 9), le("amanhã 9h x").quando)
        assertEquals(em(2027, 3, 5, 8), le("05/03 8h x").quando); assertEquals(em(2027, 5, 3, 8), le("05/03 8h x", ingles = true).quando); assertEquals(em(2028, 2, 29, 8), le("29/2 8h x").quando)
        le("every day 7h bom dia").let { assertEquals(Agenda.Tipo.DIA, it.tipo); assertEquals(em(2027, 1, 2, 7), it.quando); assertEquals("bom dia", it.resto) }
        assertEquals(Agenda.Tipo.CADA, le("cada 2h x").tipo)
    }

    @Test fun `o que nao esta no lugar combinado nao e agendado`() {
        assertEquals("quando", falha("18 rode")); assertEquals("quando", falha("")); assertEquals("quando", falha("in logo x")); assertEquals("curto", falha("every 1m x")); assertEquals("longo", falha("in 99d x"))
        assertEquals("data", falha("2027-02-30 8h x")); assertEquals("passou", falha("2026-12-31 8h x")); assertEquals("quando", falha("25:00 x"))
    }

    @Test fun `os de uma vez saem, e os repetidos vao para a proxima sem acumular atraso`() {
        val f = tmp.root.resolve("a/agendados.json"); val a = Agenda(f)
        fun item(id: String, tipo: Agenda.Tipo, quando: Long, ms: Long = 0) = Agenda.Item(id, "p", "c", "faça $id", tipo, quando, ms, 7 * 60)
        a.poe(item("uma", Agenda.Tipo.UMA, 2000)); a.poe(item("cada", Agenda.Tipo.CADA, 1000, 600_000)); a.poe(item("depois", Agenda.Tipo.EM, 9_000_000))
        assertEquals(1000L, a.proximo()); assertTrue(a.vez(500).isEmpty())
        assertEquals(listOf("cada", "uma"), a.vez(5_000_000).map { it.id }) // oito intervalos depois: roda uma vez só
        val outra = Agenda(f); assertEquals(listOf("cada" to 5_600_000L, "depois" to 9_000_000L), outra.lista().map { it.id to it.quando })
        outra.tira("cada"); outra.tira("depois"); assertNull(Agenda(f).proximo())
    }
}
