package dev.newcodex.nucleo

import java.io.File
import java.nio.file.Files
import java.util.zip.ZipEntry
import java.util.zip.ZipOutputStream
import org.junit.Assert.*
import org.junit.Rule
import org.junit.Test
import org.junit.rules.TemporaryFolder

class ExploradorTest {
    @get:Rule val tmp = TemporaryFolder()
    private val e by lazy { Explorador(tmp.root.resolve("lixeira")) }
    private val p by lazy { tmp.newFolder("p").canonicalFile }
    private fun poe(n: String, t: String = n) = p.resolve(n).apply { parentFile.mkdirs(); writeText(t) }
    private fun nomes(f: File) = f.walkTopDown().filter { it != f }.map { it.relativeTo(f).path }.sorted().toList()

    @Test fun `ordena como gente, pastas primeiro`() {
        listOf("a10.txt", "a2.txt", "B.js", ".env", "src/x").forEach { poe(it) }
        assertEquals(listOf("src", ".env", "a2.txt", "a10.txt", "B.js"), e.lista(p).map { it.f.name }); assertEquals(listOf("src", "a2.txt", "a10.txt", "B.js"), e.lista(p, ocultos = false).map { it.f.name })
        poe("a2.txt", "x".repeat(99)); assertEquals("a2.txt", e.lista(p, Explorador.Ordem.TAMANHO)[1].f.name); assertEquals("a2.txt", e.lista(p, Explorador.Ordem.TAMANHO, contrario = true).last().f.name)
    }

    @Test fun `copiar, mover e renomear nunca escrevem por cima`() {
        poe("a.txt", "um"); poe("d/a.txt", "outro"); poe("d/s/z", "z")
        e.leva(listOf(p.resolve("a.txt")), p.resolve("d"), move = false); assertEquals("outro", p.resolve("d/a.txt").readText()); assertEquals("um", p.resolve("d/a (2).txt").readText())
        e.leva(listOf(p.resolve("a.txt")), p, move = false); assertTrue(p.resolve("a (2).txt").exists()); e.leva(listOf(p.resolve("a.txt")), p, move = true); assertTrue(p.resolve("a.txt").exists())
        assertThrows(Explorador.DentroDeSi::class.java) { e.leva(listOf(p.resolve("d")), p.resolve("d/s"), move = true) }; assertThrows(Explorador.DentroDeSi::class.java) { e.leva(listOf(p.resolve("d")), p.resolve("d"), move = false) }
        assertThrows(Explorador.JaExiste::class.java) { e.renomeia(p.resolve("a.txt"), "d") }; for (r in listOf("", "..", "a/b", "a\nb")) assertThrows(r, Explorador.NomeRuim::class.java) { e.renomeia(p.resolve("a.txt"), r) }
        assertEquals("util.js", e.cria(p, "src/lib/util.js", false).name); assertTrue(p.resolve("src/lib/util.js").isFile); assertThrows(Explorador.NomeRuim::class.java) { e.cria(p, "../fora", true) }
    }

    @Test fun `apagar uma ligacao nao toca no outro lado, e a lixeira devolve`() {
        val fora = tmp.newFolder("fora"); fora.resolve("precioso").writeText("x"); poe("d/a", "a"); Files.createSymbolicLink(p.resolve("d/liga").toPath(), fora.toPath())
        assertEquals(Triple(2, 0, 1L), e.mede(p.resolve("d")).let { Triple(it.first, it.second, 1L) }); val l = e.apaga(listOf(p.resolve("d"))); assertEquals(emptyList<String>(), nomes(p))
        e.restaura(l); assertEquals("a", p.resolve("d/a").readText()); assertTrue(Files.isSymbolicLink(p.resolve("d/liga").toPath()))
        e.leva(listOf(p.resolve("d")), p, move = false); assertTrue(Files.isSymbolicLink(p.resolve("d (2)/liga").toPath())); e.apaga(listOf(p.resolve("d"), p.resolve("d (2)"))); e.esvazia(); assertEquals("x", fora.resolve("precioso").readText()); assertEquals(0, tmp.root.resolve("lixeira").list()!!.size)
    }

    @Test fun `zip vai e volta, e um que tenta sair da pasta e recusado`() {
        poe("d/a.txt", "a"); poe("d/s/b.txt", "b"); poe("c.txt", "c")
        val z = e.compacta(listOf(p.resolve("d"), p.resolve("c.txt")), p.resolve("tudo.zip")); assertEquals(listOf("c.txt", "d/", "d/a.txt", "d/s/", "d/s/b.txt"), e.olhaZip(z).map { it.nome })
        val x = e.extrai(z); assertEquals("tudo", x.name); assertEquals("b", x.resolve("d/s/b.txt").readText()); assertEquals("tudo (2)", e.extrai(z).name); assertEquals("a", e.leDoZip(z, "d/a.txt", tmp.root.resolve("solto/a.txt")).readText())
        val mau = p.resolve("mau.zip"); ZipOutputStream(mau.outputStream()).use { it.putNextEntry(ZipEntry("ok")); it.closeEntry(); it.putNextEntry(ZipEntry("../../fuga")); it.write(1); it.closeEntry() }
        assertThrows(java.io.IOException::class.java) { e.extrai(mau) }; assertFalse(p.resolve("mau").exists()); assertFalse(tmp.root.resolve("fuga").exists())
    }

    @Test fun `procura pelo nome`() { poe("src/tela/Botao.kt"); poe("src/outro.kt"); poe("node_modules/botao/i.js"); poe(".x/botao"); assertEquals(listOf("Botao.kt"), e.procura(p, "botao", false).map { it.f.name }); assertEquals(listOf("Botao.kt"), e.procura(p, "tela kt", true).map { it.f.name }) }

    @Test fun `o tipo vem da extensao e, quando ela falta ou mente, dos bytes`() {
        fun t(n: String, vararg b: Int) = Tipo.de(p.resolve(n).apply { writeBytes(b.map { it.toByte() }.toByteArray()) }).let { "${it.mime} ${it.jeito}" }
        assertEquals("text/typescript TEXTO", t("a.ts", 65)); assertEquals("application/octet-stream BINARIO", t("v.ts", 0x47, 0, 1)); assertEquals("image/png IMAGEM", t("semnome", 0x89, 0x50, 0x4e, 0x47)); assertEquals("image/png IMAGEM", t("mente.jpg", 0x89, 0x50, 0x4e, 0x47))
        assertEquals("text/plain TEXTO", t("Dockerfile", 70, 0xc3)); assertEquals("application/octet-stream BINARIO", t("x.db", 1, 2)); assertEquals("application/pdf PDF", t("doc", 37, 80, 68, 70, 45)); assertEquals("text/plain TEXTO", t("vazio"))
    }

    @Test fun `csv e hexadecimal`() {
        assertEquals(listOf(listOf("a", "b;c"), listOf("diz \"oi\"\nsim", ""), listOf("1", "2")), Explorador.csv("a;\"b;c\"\r\n\"diz \"\"oi\"\"\nsim\";\n1;2")); assertEquals("000000  41 00 ff                 A··", Explorador.hexa(byteArrayOf(65, 0, -1))[0])
    }
}
