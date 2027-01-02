package dev.newcodex.nucleo

import org.junit.Assert.assertEquals
import org.junit.Test

class AtividadeTest {
    private fun junta(t: String) = Atividade.agrupa(t.toList(), { it == 'a' }, { it == '_' }).map { it.joinToString("") }
    @Test fun `acoes seguidas viram um bloco, e o que nao aparece nao separa`() { assertEquals(listOf("p", "aaa", "t", "a", "t", "t"), junta("paa_a_tatt")); assertEquals(emptyList<String>(), junta("")); assertEquals(listOf("a"), junta("_a_")) }
    @Test fun `conta por tipo, e o que nao cabe entra junto`() { assertEquals(listOf("Leu" to 2, "Rodou" to 1) to 0, Atividade.conta(listOf("Leu", "Rodou", "Leu"))); assertEquals(listOf("a" to 1, "b" to 1) to 3, Atividade.conta(listOf("a", "b", "c", "d", "c"), 2)) }
    @Test fun `o nome vem antes do que o comando faz`() { val l = listOf("undo" to "Revê e desfaz", "review" to "Procura problemas", "export" to "Leva a revisão para fora", "code-review" to "x"); fun acha(b: String) = Paleta.acha(l, b, { it.first }, { it.second }).map { it.first }
        assertEquals(listOf("review", "code-review"), acha("rev").take(2)); assertEquals("undo", acha("undo").first()); assertEquals(listOf("undo", "export"), acha("rev").drop(2)); assertEquals(l.map { it.first }, acha("")); assertEquals(emptyList<String>(), acha("zz")) }
}
