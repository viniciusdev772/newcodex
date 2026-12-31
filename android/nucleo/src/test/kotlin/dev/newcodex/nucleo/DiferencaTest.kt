package dev.newcodex.nucleo

import org.junit.Assert.assertEquals
import org.junit.Test

class DiferencaTest {
    private fun mostra(a: String, b: String) = Diferenca.linhas(a, b).joinToString("|") { "${it.tipo}${it.numero}${it.texto}" }

    @Test fun `mostra o que mudou, com os numeros de cada lado`() {
        assertEquals(" 1a|-2b|+2x| 3c", mostra("a\nb\nc\n", "a\nx\nc\n"))
        assertEquals("+1a", mostra("", "a\n")); assertEquals("-1a", mostra("a", "")); assertEquals("", mostra("a", "a"))
    }

    /** Sem depender de um diff de referência: aplicar o que ele diz tem de levar um texto ao outro. */
    @Test fun `aplicar o diff da o texto novo`() {
        val r = java.util.Random(7)
        repeat(3000) {
            val a = List(r.nextInt(9)) { "${'a' + r.nextInt(3)}" }; val b = List(r.nextInt(9)) { "${'a' + r.nextInt(3)}" }
            val l = Diferenca.linhas(a.joinToString("\n"), b.joinToString("\n"))
            val (mais, menos) = Diferenca.conta(l)
            assertEquals("$a $b", b.size - a.size, mais - menos)
            for (x in l) when (x.tipo) { '-' -> assertEquals(a[x.numero - 1], x.texto); '+', ' ' -> assertEquals(b[x.numero - 1], x.texto) }
            val tirados = l.filter { it.tipo == '-' }.map { it.numero }.toSet(); val postos = l.filter { it.tipo == '+' }.map { it.numero }.toSet()
            assertEquals("$a $b", a.filterIndexed { i, _ -> i + 1 !in tirados }, b.filterIndexed { i, _ -> i + 1 !in postos })
        }
    }
}
