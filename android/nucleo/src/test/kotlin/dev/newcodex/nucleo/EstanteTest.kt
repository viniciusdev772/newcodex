package dev.newcodex.nucleo

import java.io.File
import org.junit.Assert.*
import org.junit.Rule
import org.junit.Test
import org.junit.rules.TemporaryFolder

class EstanteTest {
    @get:Rule val tmp = TemporaryFolder()
    private val raiz by lazy { tmp.root.resolve("conversas") }
    private val guarda by lazy { tmp.root.resolve("estante.json") }
    private fun poe(p: String, id: String, quando: Long, vararg ditos: String) = raiz.resolve(p).apply { mkdirs() }.resolve("$id.jsonl").apply {
        writeText(ditos.withIndex().joinToString("") { (i, t) -> """{"type":"message","role":"${if (i % 2 == 0) "user" else "assistant"}","content":"$t"}""" + "\n" }); setLastModified(quando) }
    private fun ve(l: List<Estante.Grupo>) = l.joinToString(" ") { g -> "${g.projeto}[${g.conversas.joinToString(",") { it.titulo }}]" }

    @Test fun `agrupa por projeto, o mais recente primeiro, e o fixo antes de todos`() {
        poe("a", "1", 1_000_000, "velha"); poe("a", "2", 5_000_000, "nova\\nsegunda linha"); poe("b", "3", 9_000_000, "de b"); raiz.resolve("a/vazia.jsonl").writeText("")
        val p = mapOf("a" to 0L, "b" to 0L, "c" to 7_000_000L); val e = Estante(raiz, guarda)
        assertEquals("b[de b] c[] a[nova,velha]", ve(e.le(p)))
        e.fixa("a"); e.fixa("a", "1"); e.renomeia("a", "2", " Pagamento \n"); assertEquals("a[velha,Pagamento] b[de b] c[]", ve(Estante(raiz, guarda).le(p)))
        e.fixa("a"); e.renomeia("a", "2", ""); assertEquals("b[de b] c[] a[velha,nova]", ve(e.le(p)))
    }

    @Test fun `apagar leva o nome e a marca junto, e um projeto novo com o mesmo nome comeca limpo`() {
        val f = poe("a", "1", 1_000_000, "oi"); val e = Estante(raiz, guarda); e.renomeia("a", "1", "X"); e.fixa("a", "1"); e.fixa("a"); e.fixa("ab"); e.apaga("a", "1"); assertFalse(f.exists())
        poe("a", "1", 1_000_000, "outra"); assertEquals("a[outra] ab[]", ve(e.le(mapOf("a" to 9L, "ab" to 1L)))); e.esquece("a"); assertEquals("ab[] a[outra]", ve(Estante(raiz, guarda).le(mapOf("a" to 9L, "ab" to 1L))))
    }

    @Test fun `uma conversa sem projeto vira projeto, e o nome dado ao projeto nao muda a pasta`() {
        poe("ola", "1", 1_000_000, "oi"); val e = Estante(raiz, guarda); e.solta("ola"); e.renomeia("ola", null, "Minha loja"); val p = mapOf("ola" to 0L)
        Estante(raiz, guarda).le(p).single().let { assertTrue(it.solta); assertEquals("Minha loja", it.nome); assertEquals("ola", it.projeto) }; e.firma("ola"); assertFalse(Estante(raiz, guarda).le(p).single().solta)
        for ((a, b) in listOf("Crie um jogo de pular obstáculos!" to "crie-um-jogo-de-pular", "/goal Ação já" to "goal-acao-ja", "日本" to "conversa", "" to "conversa", "../../etc" to "etc")) assertEquals(a, b, Estante.pastaPara(a))
    }

    @Test fun `acha pelo titulo e pelo que foi dito, e um arquivo estragado nao atrapalha`() {
        poe("a", "1", 3_000_000, "arruma o login", "O problema era o token vencido."); poe("b", "2", 2_000_000, "Token novo"); poe("b", "3", 1_000_000, "outra coisa"); guarda.writeText("{quebrado")
        val e = Estante(raiz, guarda); val g = e.le(mapOf("a" to 0L, "b" to 0L)); assertEquals(listOf("2" to "", "1" to "O problema era o token vencido."), e.procura(g, "token").map { it.conversa.id to it.trecho }); assertEquals(emptyList<Any>(), e.procura(g, " "))
    }

    @Test fun `desfazer nao apaga o que outra conversa escreveu depois no mesmo arquivo`() {
        val f = File(tmp.root, "x").apply { writeText("antes") }; val g = File(tmp.root, "y").apply { writeText("antes") }; val a = Fotos(); val b = Fotos()
        a.guarda(f); f.writeText("de a"); a.guarda(g); g.writeText("de a"); b.guarda(f); f.writeText("de b")
        assertEquals(listOf(f), a.desfaz()); assertEquals("de b", f.readText()); assertEquals("antes", g.readText())
        assertEquals(emptyList<File>(), b.desfaz()); assertEquals("de a", f.readText())
    }
}
