package dev.newcodex.nucleo

import java.io.File
import kotlinx.coroutines.runBlocking
import org.junit.Assert.*
import org.junit.Rule
import org.junit.Test
import org.junit.rules.TemporaryFolder

/** A conversa com a tela escondida, com um `adb` de mentira: um script que guarda o que lhe pedem e responde como o ajudante. */
class TelaEscondidaTest {
    @get:Rule val tmp = TemporaryFolder()
    private fun adb(shell: String): Pair<Depuracao, File> { val raiz = tmp.newFolder(); val log = raiz.resolve("log"); raiz.resolve("adb").apply { writeText("#!/bin/sh\necho \"\$* | \$ADB_SERVER_SOCKET\" >> $log\ncase \"\$*\" in\npair*654321*) echo 'Successfully paired to 127.0.0.1:37001' ;;\npair*) echo 'Failed: Wrong password or connection was dropped.' ;;\nconnect*) echo 'connected to it' ;;\n*shell*) $shell ;;\nesac\n"); setExecutable(true) }
        val a = object : Ambiente { override fun programa(comando: String, pasta: File, mais: List<File>) = DoAndroid.programa("PATH=$raiz:\$PATH; $comando", pasta, mais); override fun paraModelo() = "" }; return Depuracao(a, raiz.resolve("casa")) to log }
    private val responde = "echo lixo; echo '{\"display\":7}'; while read l; do echo \"\$l\" >> \$HOME/pedidos; echo '{\"feito\":\"x\"}'; done; echo fim >> \$HOME/pedidos"
    private fun Depuracao.nova(porta: Int? = 40000) = tela({ porta }, { Triple(1080, 2400, 420) }, { "$it/.Main" })
    private fun falha(f: suspend () -> Unit) = assertThrows(IllegalArgumentException::class.java) { runBlocking { f() } }.message!!

    @Test fun `pareia so com o codigo certo, e esquece`() = runBlocking { val (d, log) = adb(responde); assertFalse(d.pareada); assertTrue(d.pareia(37001, "111111")!!.startsWith("Failed")); assertFalse(d.pareada); assertNull(d.pareia(37001, "654321")); assertTrue(d.pareada)
        assertTrue(log.readText().lines().first().let { it.startsWith("pair 127.0.0.1:37001 111111 | localfilesystem:") && it.endsWith("/casa/s") }); assertTrue("six digits" in falha { d.pareia(37001, "1;rm -r") }); d.esquece(); assertFalse(d.pareada) }
    @Test fun `o adb recebe a pasta pelo mesmo nome em que ela foi montada`() = runBlocking { val real = tmp.newFolder("data").canonicalFile; val atalho = tmp.root.canonicalFile.resolve("user0"); java.nio.file.Files.createSymbolicLink(atalho.toPath(), real.toPath()); val vistos = ArrayList<Pair<String, String>>()
        val a = object : Ambiente { override fun programa(comando: String, pasta: File, mais: List<File>) = DoAndroid.programa("true", pasta, mais).also { vistos += pasta.path to comando }; override fun paraModelo() = "" }; val d = Depuracao(a, atalho.resolve("adb")); d.pareia(37001, "111111")
        assertEquals("$real/adb", vistos.single().first); assertTrue("HOME='$real/adb'" in vistos.single().second && "localfilesystem:$real/adb/s" in vistos.single().second) }
    @Test fun `a recusa diz o motivo do adb, e nao o do proot`() = runBlocking { val raiz = tmp.newFolder(); raiz.resolve("adb").apply { writeText("#!/bin/sh\n[ \$1 = pair ] || exit 0\necho '* daemon started successfully'; echo \"01-02 03:26:40.182  2030  2030 F adb     : adb_utils.cpp:316 Cannot mkdir 'x': No such file\"; echo Aborted; echo 'proot info: vpid 1: terminated with signal 6'; exit 1\n"); setExecutable(true) }
        val a = object : Ambiente { override fun programa(comando: String, pasta: File, mais: List<File>) = DoAndroid.programa("PATH=$raiz:\$PATH; $comando", pasta, mais); override fun paraModelo() = "" }; assertEquals("Cannot mkdir 'x': No such file", Depuracao(a, raiz.resolve("casa")).pareia(37001, "111111")) }
    @Test fun `abre, volta e fecha na mesma conexao`() = runBlocking { val (d, log) = adb(responde); d.pareia(37001, "654321"); val t = d.nova(); assertEquals(7, t.abre("com.a")); assertEquals(7, t.abre("com.b")); t.volta(); t.fecha()
        val p = log.parentFile!!.resolve("casa/pedidos"); repeat(40) { if ("fim" !in p.readText()) Thread.sleep(50) }; assertEquals(listOf("""{"op":"abre","componente":"com.a/.Main"}""", """{"op":"abre","componente":"com.b/.Main"}""", """{"op":"volta"}""", "fim"), p.readText().trim().lines())
        assertEquals(1, log.readLines().count { "shell -T" in it && "app_process / dev.newcodex.maos.SegundaTela 1080 2400 420" in it }); assertTrue("closed" in falha { t.volta() }) }
    @Test fun `diz o que falta, e nao fica preso`() = runBlocking { val (d, _) = adb("echo 'error: device unauthorized.' >&2; exit 1"); assertTrue("not set up" in falha { d.nova().abre("com.a") }); d.pareia(37001, "654321"); assertTrue("Wireless debugging is off" in falha { d.nova(null).abre("com.a") }); val t = falha { d.nova().abre("com.a") }; assertTrue(t, "unauthorized" in t)
        val (e, _) = adb("echo '{\"erro\":\"SecurityException: no\"}'"); e.pareia(37001, "654321"); assertTrue("SecurityException" in falha { e.nova().abre("com.a") }) }
}
