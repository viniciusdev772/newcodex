package dev.newcodex.nucleo

import kotlinx.coroutines.runBlocking
import kotlinx.coroutines.withTimeout
import kotlinx.serialization.json.*
import mockwebserver3.MockResponse
import mockwebserver3.MockWebServer
import org.junit.After
import org.junit.Assert.*
import org.junit.Rule
import org.junit.Test
import org.junit.rules.TemporaryFolder

/** Claude pela API: o laço de verdade contra um servidor de mentira, a conta e as várias contas do ChatGPT. */
class AnthropicTest {
    @get:Rule val tmp = TemporaryFolder()
    private val srv = MockWebServer().apply { start() }
    private val base get() = srv.url("/v1").toString()
    private val opus = Anthropic.todos().first { "opus" in it.slug }
    @After fun fecha() = srv.close()

    private fun sse(vararg e: String) = MockResponse.Builder().body(e.joinToString("") { "event: x\ndata: $it\n\n" }).build()
    private fun bloco(i: Int, comeco: String, vararg deltas: String) = arrayOf("""{"type":"content_block_start","index":$i,"content_block":$comeco}""", *deltas.map { """{"type":"content_block_delta","index":$i,"delta":$it}""" }.toTypedArray(), """{"type":"content_block_stop","index":$i}""")
    private val comeco = """{"type":"message_start","message":{"model":"claude-opus-5-6","usage":{"input_tokens":1000,"cache_read_input_tokens":1000000,"output_tokens":1}}}"""
    private fun fim(porque: String) = arrayOf("""{"type":"message_delta","delta":{"stop_reason":"$porque"},"usage":{"output_tokens":100}}""", """{"type":"message_stop"}""")
    private fun recebido() = Json.parseToJsonElement(srv.takeRequest().body!!.utf8()).jsonObject

    @Test fun `pensa, usa uma ferramenta e responde, e o raciocinio volta como veio`() {
        srv.enqueue(sse(comeco, *bloco(0, """{"type":"thinking","thinking":"","signature":""}""", """{"type":"thinking_delta","thinking":"ver o arquivo"}""", """{"type":"signature_delta","signature":"ass"}"""),
            *bloco(1, """{"type":"tool_use","id":"toolu_1","name":"read_file","input":{}}""", """{"type":"input_json_delta","partial_json":"{\"path\":"}""", """{"type":"input_json_delta","partial_json":"\"a.txt\"}"}"""), *fim("tool_use")))
        srv.enqueue(sse(comeco, *bloco(0, """{"type":"text","text":""}""", """{"type":"text_delta","text":"É "}""", """{"type":"text_delta","text":"um"}"""), *fim("end_turn")))
        val raiz = tmp.newFolder("p"); raiz.resolve("a.txt").writeText("um"); val dito = StringBuffer(); val pensou = StringBuffer(); var dolares = 0.0
        val p = Anthropic(api = base) { "sk-ant-x" }
        val s = Sessao("s1", Projeto(raiz, tmp.root.resolve("saidas")), null, object : Tela { override fun texto(pedaco: String) { dito.append(pedaco) }; override fun raciocinio(pedaco: String) { pensou.append(pedaco) }; override fun uso(u: Uso) { dolares += u.dolares }; override suspend fun aprova(a: Acao) = Resposta.Sim }) { p }
        runBlocking { withTimeout(20_000) { s.turno(JsonPrimitive("o que há em a.txt?"), opus, "high") } }
        assertEquals("É um", dito.toString()); assertTrue("ver o arquivo" in pensou); assertEquals(2 * (1000 * 4 + 1_000_000 * 0.2 + 100 * 20) / 1e6, dolares, 1e-9)
        val um = recebido(); val dois = recebido()
        assertEquals("high", um.obj("output_config")!!.texto("effort")); assertTrue(um.getValue("tools").jsonArray.any { it.jsonObject.texto("name") == "read_file" } && um.getValue("tools").jsonArray.last().jsonObject.texto("name") == "web_search")
        val l = dois.getValue("messages").jsonArray.map { it.jsonObject }; assertEquals(listOf("user", "assistant", "user"), l.take(3).map { it.texto("role") })
        val b = l[1].getValue("content").jsonArray.map { it.jsonObject }; assertEquals("ver o arquivo" to "ass", b[0].texto("thinking") to b[0].texto("signature")); assertEquals("a.txt", b[1].obj("input")!!.texto("path"))
        assertEquals("toolu_1", l[2].getValue("content").jsonArray[0].jsonObject.texto("tool_use_id"))
        assertEquals(um.getValue("system"), dois.getValue("system")) // o começo não muda: é ele que fica no cache
    }

    @Test fun `os erros dizem o que aconteceu, sem a chave`() {
        fun tipo(r: MockResponse): ErroApi { srv.enqueue(r); return assertThrows(ErroApi::class.java) { runBlocking { Anthropic(api = base) { "sk-ant-x" }.modelos() } } }
        fun erro(codigo: Int, t: String, m: String) = MockResponse.Builder().code(codigo).body("""{"error":{"type":"$t","message":"$m"}}""").build()
        tipo(erro(401, "authentication_error", "bad sk-ant-x")).let { assertEquals(ErroApi.Tipo.DESCONECTADO, it.tipo); assertFalse("sk-ant-x" in it.message!!) }
        assertEquals(ErroApi.Tipo.CONTEXTO, tipo(erro(400, "invalid_request_error", "prompt is too long: 1 > 0")).tipo); assertTrue(tipo(erro(529, "overloaded_error", "busy")).temporario); assertEquals(ErroApi.Tipo.SEM_CREDITO, tipo(erro(402, "billing_error", "no credit")).tipo)
    }

    @Test fun `a chave so e guardada depois de conferida, e a da assinatura nao entra`() {
        val mapa = HashMap<String, String>(); val guarda = object : Guarda { override fun le(nome: String) = mapa[nome]; override fun grava(nome: String, valor: String?) { if (valor == null) mapa.remove(nome) else mapa[nome] = valor } }
        var tem = emptyList<Modelo>(); val c = ContaAnthropic(guarda) { tem }
        assertThrows(java.io.IOException::class.java) { runBlocking { c.usa("sk-ant-api1") } }; assertNull(c.chave)
        tem = listOf(opus); assertEquals(listOf(opus), runBlocking { c.usa(" sk-ant-api1 ") }); assertEquals("sk-ant-api1", c.chave)
        assertThrows(java.io.IOException::class.java) { runBlocking { c.usa("sk-ant-oat01-x") } }; assertEquals("sk-ant-api1", c.chave); c.sai(); assertNull(c.chave)
        mapa["chatgpt"] = """{"refresh_token":"r","email":"um@x"}"""; mapa["chatgpt-2"] = """{"refresh_token":"r","email":"dois@x"}"""
        assertEquals("um@x" to "dois@x", ContaChatGpt(guarda).email to ContaChatGpt(guarda, id = "chatgpt-2").email)
    }
}
