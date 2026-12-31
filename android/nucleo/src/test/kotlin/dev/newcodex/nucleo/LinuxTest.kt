package dev.newcodex.nucleo

import java.io.ByteArrayInputStream
import java.io.ByteArrayOutputStream
import java.io.File
import java.io.IOException
import kotlinx.coroutines.runBlocking
import org.junit.Assert.*
import org.junit.Assume.assumeTrue
import org.junit.Rule
import org.junit.Test
import org.junit.rules.TemporaryFolder

class LinuxTest {
    @get:Rule val pasta = TemporaryFolder()

    /** Precisa de rede e do proot do sistema: roda com NEWCODEX_LINUX=1. No celular o proot é o do Termux; o resto é igual. */
    @Test fun `instala o Alpine e roda programas nele`() = runBlocking {
        assumeTrue(System.getenv("NEWCODEX_LINUX") != null)
        val l = Linux(pasta.newFolder("linux"), pasta.root, "x86_64", File("/usr/bin/proot"), dono = false)
        assertFalse(l.instalado); val anda = mutableListOf<Int>(); l.instala { anda += it }
        assertTrue(l.instalado && anda.last() == 100)
        val projeto = pasta.newFolder("proj").canonicalFile; projeto.resolve("a.txt").writeText("oi")
        fun roda(c: String) = Comando(l, c, projeto).let { assertTrue(it.espera(120_000)); it.tudo() + it.fim }
        assertEquals("oi${projeto.path}\nroot\n3.25.1\nexit code 0", roda("cat a.txt; pwd; whoami; cat /etc/alpine-release"))
        assertEquals("sem\nexit code 0", roda("ls ${pasta.root.path}/linux 2>/dev/null || echo sem"))
        // Uma máquina atrás de proxy: o endereço e o certificado dele entram só aqui.
        val proxy = System.getenv("HTTPS_PROXY")?.also { System.getenv("SSL_CERT_FILE")?.let { c -> l.raiz.resolve("etc/ssl/cert.pem").appendBytes(File(c).readBytes()); l.raiz.resolve("etc/ssl/certs/ca-certificates.crt").appendBytes(File(c).readBytes()) } }?.let { "export https_proxy=$it http_proxy=$it; " }.orEmpty()
        println(roda(proxy + "apk add --no-cache nodejs 2>&1 | tail -2; node -e 'console.log(1+1, os.cpus().length > 0); require(\"fs\").writeFileSync(\"b.txt\", \"do node\")'"))
        assertEquals("do node", projeto.resolve("b.txt").readText()); assertTrue(l.tem(Linux.PACOTES.first { it.id == "node" }) && "nodejs" in l.paraModelo())
        assertTrue(l.tamanho() > 10_000_000)
    }

    @Test fun `o tar nao sai da pasta`() {
        fun tar(vararg e: Triple<String, Char, String>) = ByteArrayOutputStream().apply { for ((nome, tipo, dado) in e) {
            val c = ByteArray(512); nome.encodeToByteArray().copyInto(c); "0000755".encodeToByteArray().copyInto(c, 100); val corpo = if (tipo == '0') dado.encodeToByteArray() else ByteArray(0)
            "%011o".format(corpo.size).encodeToByteArray().copyInto(c, 124); c[156] = tipo.code.toByte(); if (tipo != '0') dado.encodeToByteArray().copyInto(c, 157); write(c); write(corpo); write(ByteArray((512 - corpo.size % 512) % 512))
        }; write(ByteArray(1024)) }.toByteArray().let(::ByteArrayInputStream)
        val d = pasta.newFolder("d")
        Tar.extrai(tar(Triple("bin", '5', ""), Triple("bin/a", '0', "x"), Triple("bin/b", '2', "/bin/a"), Triple("bin/c", '1', "bin/a")), d)
        assertEquals("x", d.resolve("bin/c").readText()); assertTrue(d.resolve("bin/a").canExecute()); assertEquals("/bin/a", java.nio.file.Files.readSymbolicLink(d.resolve("bin/b").toPath()).toString())
        for (mau in listOf(tar(Triple("../fora", '0', "x")), tar(Triple("l", '2', pasta.root.path), Triple("l/fora", '0', "x")))) assertThrows(IOException::class.java) { Tar.extrai(mau, pasta.newFolder()) }
        assertFalse(pasta.root.resolve("fora").exists())
    }
}
