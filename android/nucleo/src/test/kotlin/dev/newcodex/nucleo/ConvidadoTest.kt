package dev.newcodex.nucleo

import java.io.File
import java.io.IOException
import java.net.HttpURLConnection
import java.net.URI
import java.util.concurrent.CopyOnWriteArrayList
import kotlinx.coroutines.*
import kotlinx.serialization.json.*
import org.junit.After
import org.junit.Assert.*
import org.junit.Assume.assumeTrue
import org.junit.Before
import org.junit.Rule
import org.junit.Test
import org.junit.rules.TemporaryFolder

/** Os agentes de fora, com os programas de mentira que o NewCodex do computador também usa (testes/acp). */
class ConvidadoTest {
    @get:Rule val tmp = TemporaryFolder()
    @get:Rule val prazo: org.junit.rules.Timeout = org.junit.rules.Timeout.seconds(25)
    private val eventos = CopyOnWriteArrayList<String>()
    private val falsos = File("../../testes/acp").canonicalFile
    private lateinit var pasta: File
    private lateinit var conversa: File
    private var resposta: (Acao) -> Resposta = { Resposta.Sim }
    private val abertas = ArrayList<Sessao>()

    private fun agente(id: String, arquivo: String, mais: String = "") = Agente(id, "Falso", 0, "", "", "exec node ${falsos.resolve(arquivo)} $mais", null)
    private val acp = agente("codex", "agente-falso.mjs")
    private val modelo = Modelo("@codex", 1000)

    private fun sessao(onde: Ambiente = DoAndroid) = Sessao("c1", Projeto(pasta, tmp.root.resolve("saidas")), conversa, object : Tela {
        override fun texto(pedaco: String) { eventos += "texto $pedaco" }
        override fun comecou(a: Acao) { eventos += "comecou ${a.nome} ${a.args.texto("path")?.substringAfterLast('/') ?: a.args.texto("command") ?: ""}" }
        override fun acabou(id: String, resultado: JsonElement, falhou: Boolean) { eventos += "acabou $id ${if (falhou) "mal" else "bem"}" }
        override fun plano(passos: List<Passo>) { eventos += "plano ${passos.joinToString { it.step + " " + it.status }}" }
        override suspend fun aprova(a: Acao): Resposta { eventos += "aprova ${a.nome}"; return resposta(a) }
        override suspend fun responde(perguntas: List<Questao>): List<String?> { eventos += "pergunta ${perguntas.map { it.pergunta to it.opcoes.map { o -> o.nome } }}"; return listOf("Verde") }
    }, object : Aparelho { override val ambiente = onde }) { throw IOException("nenhum provedor") }.also { abertas += it }
    private fun Sessao.diz(a: Agente, t: String) = runBlocking { withTimeout(50_000) { turnoDe(a, JsonPrimitive(t), modelo) } }
    private fun Sessao.dito() = historico.lista().last().texto.substringAfter(Sessao.RESPOSTA)

    @Before fun abre() { pasta = tmp.newFolder("projeto").canonicalFile; conversa = tmp.root.resolve("conversas/c1.jsonl") }
    @After fun fecha() { abertas.forEach { it.dormem() } }

    @Test fun `ACP - comando, diff com foto, sem permitir para sempre, e retomada`() {
        val s = sessao(); pasta.resolve("x.txt").writeText("um\n")
        s.diz(acp, "comanda"); assertTrue(eventos.toString(), "aprova shell" in eventos && "comecou shell npm test" in eventos); assertEquals("escolha: uma", s.dito())
        s.diz(acp, "edita x.txt"); assertEquals("dois\n", pasta.resolve("x.txt").readText()); assertTrue("aprova edit_file" in eventos)
        s.fotos.desfaz(); assertEquals("um\n", pasta.resolve("x.txt").readText())
        s.permissao = Permissao.AUTOMATICO; eventos.clear(); s.diz(acp, "comanda"); assertFalse("aprova shell" in eventos); s.permissao = Permissao.PERGUNTA
        resposta = { Resposta.Nao() }; s.diz(acp, "edita x.txt"); assertEquals("um\n", pasta.resolve("x.txt").readText()); assertEquals("escolha: nao", s.dito())
        s.dormem(); s.diz(acp, "de novo"); assertEquals("ouvi: de novo", s.dito())
    }

    @Test fun `ACP - quem pede login ou fala outra versao, e dito, e parar volta logo`() = runBlocking {
        assertTrue(runCatching { sessao().diz(agente("codex", "agente-falso.mjs", "login"), "oi") }.exceptionOrNull() is PedeLogin)
        conversa = tmp.root.resolve("c2.jsonl")
        assertTrue(runCatching { sessao().diz(agente("codex", "agente-falso.mjs", "v2"), "oi") }.exceptionOrNull()!!.message!!.contains("version 2"))
        val s = sessao(); s.diz(acp, "oi")
        val t = launch(Dispatchers.Default) { runCatching { s.turnoDe(acp, JsonPrimitive("trava"), modelo) } }
        delay(400); val inicio = System.currentTimeMillis(); t.cancelAndJoin(); assertTrue(System.currentTimeMillis() - inicio < 3000)
    }

    @Test fun `a ponte so atende quem sabe o caminho, e nunca uma página do navegador`() {
        Ponte(JsonArray(emptyList())) { _, _ -> JsonPrimitive("") }.use { p ->
            fun pede(url: String, corpo: String, vararg c: Pair<String, String>) = (URI(url).toURL().openConnection() as HttpURLConnection).run { doOutput = true; c.forEach { (k, v) -> setRequestProperty(k, v) }; outputStream.use { it.write(corpo.encodeToByteArray()) }; responseCode }
            val ping = """{"jsonrpc":"2.0","id":1,"method":"ping"}"""
            assertEquals(200, pede(p.url, ping)); assertEquals(404, pede(p.url.dropLast(1), ping)); assertEquals(400, pede(p.url, "{"))
            java.net.Socket("127.0.0.1", URI(p.url).port).use { s -> s.getOutputStream().write("POST ${URI(p.url).path} HTTP/1.1\r\nHost: 127.0.0.1:${URI(p.url).port}\r\nOrigin: https://mau.test\r\nContent-Length: 2\r\n\r\n{}".encodeToByteArray()); assertTrue(s.getInputStream().bufferedReader().readLine().contains("404")) }
        }
    }

    /** O OpenCode de verdade, por ACP: com a configuração do app, ele pede licença antes de escrever e de rodar. */
    @Test fun `o OpenCode publicado pede licenca`() {
        val base = System.getenv("NEWCODEX_CLAUDE"); assumeTrue(base != null)
        val l = Linux(File(base, "linux"), File(base), "x86_64", File(System.getenv("NEWCODEX_PROOT") ?: "/usr/bin/proot"), dono = false)
        val real = Agente.TODOS.first { it.id == "opencode" }; assumeTrue(real.em(l))
        pasta = File(base, "proj-api2").apply { deleteRecursively(); mkdirs() }.canonicalFile
        val passos = listOf("write" to """{"filePath":"$pasta/novo.txt","content":"conteudo\n"}""", "bash" to """{"command":"echo oi > feito.txt","description":"x"}""")
        mockwebserver3.MockWebServer().use { api ->
            api.dispatcher = object : mockwebserver3.Dispatcher() { override fun dispatch(request: mockwebserver3.RecordedRequest): mockwebserver3.MockResponse {
                val m = Json.parseToJsonElement(request.body?.utf8().orEmpty()).jsonObject; val n = m["messages"]!!.jsonArray.count { it.jsonObject.texto("role") == "tool" }
                val p = if ((m["tools"] as? JsonArray).isNullOrEmpty()) null else passos.getOrNull(n)
                fun ev(delta: String, fim: String) = "data: {\"id\":\"x\",\"object\":\"chat.completion.chunk\",\"created\":1,\"model\":\"f\",\"choices\":[{\"index\":0,\"delta\":$delta,\"finish_reason\":$fim}]}\n\n"
                return mockwebserver3.MockResponse.Builder().setHeader("content-type", "text/event-stream").body((if (p != null) ev("""{"role":"assistant","tool_calls":[{"index":0,"id":"c$n","type":"function","function":{"name":"${p.first}","arguments":${JsonPrimitive(p.second)}}}]}""", "null") + ev("{}", "\"tool_calls\"") else ev("""{"role":"assistant","content":"Pronto."}""", "null") + ev("{}", "\"stop\"")) + "data: [DONE]\n\n").build()
            } }
            api.start(java.net.InetAddress.getByName("127.0.0.1"), 0)
            pasta.resolve("opencode.json").writeText("""{"model":"falso/f","small_model":"falso/f","provider":{"falso":{"npm":"@ai-sdk/openai-compatible","options":{"baseURL":"http://127.0.0.1:${api.port}/v1","apiKey":"x"},"models":{"f":{"name":"f","tool_call":true}}}}}""")
            val s = sessao(l); s.diz(real, "faz")
            println(eventos.joinToString("\n")); println(s.historico.lista().last().texto)
            assertEquals("conteudo\n", pasta.resolve("novo.txt").readText())
            assertEquals(2, eventos.count { it.startsWith("aprova") })
            s.fotos.desfaz(); assertFalse(pasta.resolve("novo.txt").exists())
        }
    }
}

class FalanteTest {
    @Test fun `escrever para quem ja morreu diz por que ele morreu`() {
        val f = Falante(DoAndroid, "echo sem licenca >&2; exit 3", File("."), {}, {}); Thread.sleep(400)
        val e = (1..50).firstNotNullOf { runCatching { f.escreve(JsonObject(emptyMap())) }.exceptionOrNull() }
        assertEquals("it closed (exit code 3: sem licenca)", e.message)
    }
}
