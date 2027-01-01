package dev.newcodex.nucleo

import java.io.IOException
import java.security.MessageDigest
import kotlinx.coroutines.runBlocking
import mockwebserver3.Dispatcher
import mockwebserver3.MockResponse
import mockwebserver3.MockWebServer
import mockwebserver3.RecordedRequest
import okhttp3.Headers.Companion.headersOf
import org.junit.Assert.*
import org.junit.Rule
import org.junit.Test
import org.junit.rules.TemporaryFolder

class AtualizadorTest {
    @get:Rule val pasta = TemporaryFolder()
    private val apk = "conteudo do apk".repeat(9000)
    private fun json(codigo: Int = 530, soma: String = MessageDigest.getInstance("SHA-256").digest(apk.encodeToByteArray()).joinToString("") { "%02x".format(it) }, tamanho: Int = apk.length) = """{"versionCode":$codigo,"versionName":"0.22.0","apk":"newcodex-$codigo.apk","sha256":"$soma","tamanho":$tamanho,"campoNovo":1,"novidades":[
        {"versionCode":530,"versionName":"0.22.0","data":"2027-01-02","ia":true,"textos":{"pt":"- novo","en":"- new","es":"- nuevo"}},{"versionCode":520,"versionName":"0.21.0","data":"2027-01-01","ia":false,"textos":{"en":"- old"}}]}"""
    private fun com(publicado: String?, faz: suspend (Atualizador, MutableList<String>) -> Unit) = runBlocking { MockWebServer().use { srv ->
        val pedidos = java.util.Collections.synchronizedList(ArrayList<String>())
        srv.dispatcher = object : Dispatcher() { override fun dispatch(request: RecordedRequest): MockResponse { val p = request.url.encodedPath; pedidos += p; return when {
            p == "/r/atualizacao.json" && publicado != null -> MockResponse(body = publicado)
            p.startsWith("/r/newcodex-") -> MockResponse(code = 302, headers = headersOf("location", "/outro/lugar")); p == "/outro/lugar" -> MockResponse(body = apk)
            else -> MockResponse(code = 404)
        } } }
        srv.start(); faz(Atualizador(pasta.root.resolve("at"), base = srv.url("/r").toString()), pedidos)
    } }

    @Test fun `acha a mais nova e diz tudo o que mudou desde a instalada`() = com(json()) { a, _ ->
        assertNull(a.procura(530)); assertNull(a.procura(600)); val v = a.procura(22)!!
        assertEquals(listOf(530, 520), v.desde(22).map { it.codigo }); assertEquals(listOf(530), v.desde(520).map { it.codigo })
        assertEquals("- nuevo", v.novidades[0].em("es")); assertEquals("- old", v.novidades[1].em("pt")); assertFalse(v.novidades[1].porIa)
    }
    @Test fun `baixa seguindo o GitHub, confere, e nao baixa duas vezes`() = com(json()) { a, pedidos ->
        pasta.root.resolve("at").mkdirs(); val velho = pasta.root.resolve("at/22.apk").apply { writeText("x") }
        val v = a.procura(1)!!; val andou = ArrayList<Int>(); val f = a.baixa(v) { andou += it }
        assertEquals(apk, f.readText()); assertEquals(100, andou.last()); assertFalse(velho.exists())
        val antes = pedidos.size; assertEquals(f, a.baixa(v)); assertEquals(antes, pedidos.size)
        a.limpa(null); assertFalse(f.exists())
    }
    @Test fun `o que nao confere nao fica`() {
        for (j in listOf(json(soma = "00"), json(tamanho = 10))) com(j) { a, _ -> val v = a.procura(1)!!; val e = assertThrows(FalhaDita::class.java) { runBlocking { a.baixa(v) } }; assertEquals("at_soma", e.chave); assertEquals(0, pasta.root.resolve("at").list()!!.size) }
    }
    @Test fun `nada publicado, ou publicado torto, e dito`() { com(null) { a, _ -> assertEquals("at_sem", assertThrows(FalhaDita::class.java) { runBlocking { a.procura(1) } }.chave) }; com("{}") { a, _ -> assertThrows(IOException::class.java) { runBlocking { a.procura(1) } } } }
}
