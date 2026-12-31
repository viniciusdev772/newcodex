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
    private val claude = agente("claude", "claude-falso.mjs"); private val acp = agente("codex", "agente-falso.mjs")
    private val modelo = Modelo("@claude", 1000)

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

    @Test fun `Claude Code - edita com licenca, da para desfazer, e a conversa continua com o app aberto de novo`() {
        val s = sessao(); s.diz(claude, "escreve a.txt")
        assertEquals("do convidado\n", pasta.resolve("a.txt").readText())
        assertTrue(eventos.toString(), eventos.containsAll(listOf("comecou write_file a.txt", "aprova write_file", "acabou t1 bem")))
        assertEquals(1, eventos.count { it.startsWith("comecou") })
        assertTrue(s.historico.lista().last().texto.contains("- write_file: "))
        s.fotos.desfaz(); assertFalse(pasta.resolve("a.txt").exists())
        s.dormem()
        sessao().diz(claude, "ambiente")
        val a = Json.parseToJsonElement(abertas.last().dito()).jsonObject
        assertTrue(a.toString(), a["args"]!!.jsonArray.map { it.jsonPrimitive.content }.contains("--resume"))
        assertEquals(JsonNull, a["chave"])
    }

    @Test fun `Claude Code - recusar, o comando perigoso no automatico, sempre, e o modo plano`() {
        val s = sessao(); resposta = { Resposta.Nao("use outro nome") }
        s.diz(claude, "escreve a.txt"); assertFalse(pasta.resolve("a.txt").exists()); assertTrue("use outro nome" in s.dito())
        assertTrue("(failed or denied)" in s.historico.lista().last().texto)
        s.permissao = Permissao.AUTOMATICO; eventos.clear(); resposta = { Resposta.Sempre }
        s.diz(claude, "roda ls"); assertFalse("aprova shell" in eventos); assertEquals("rodei", s.dito())
        s.diz(claude, "roda rm -rf /"); s.diz(claude, "roda rm -rf /"); assertEquals("perigoso nunca vale para sempre", 2, eventos.count { it == "aprova shell" })
        s.permissao = Permissao.PERGUNTA; eventos.clear()
        s.diz(claude, "navega"); s.diz(claude, "navega"); assertEquals(1, eventos.count { it == "aprova WebFetch" })
        s.planejando = true; s.permissao = Permissao.SEM_PERGUNTAS
        s.diz(claude, "escreve b.txt"); assertFalse(pasta.resolve("b.txt").exists()); assertTrue("plan mode is on" in s.dito())
    }

    @Test fun `Claude Code - tarefas, recado no meio, erro, queda e interrupcao nao perdem a conversa`() = runBlocking {
        val s = sessao()
        s.diz(claude, "tarefas"); assertTrue("plano um in_progress" in eventos)
        eventos.clear()
        val t = launch(Dispatchers.Default) { s.diz(claude, "espera") }
        while (eventos.none { it == "texto cei" }) delay(20)
        s.recado(JsonPrimitive("vai por ali")); t.join()
        assertTrue(s.dito(), "vai por ali next" in s.dito())
        assertNull(s.sobrou())
        assertTrue(runCatching { s.diz(claude, "erra") }.exceptionOrNull()!!.message!!.contains("Invalid API key"))
        assertTrue(runCatching { s.diz(claude, "cai") }.exceptionOrNull()!!.message!!.contains("exit code 3"))
        eventos.clear()
        val u = launch(Dispatchers.Default) { runCatching { s.turnoDe(claude, JsonPrimitive("trava"), modelo) } }
        while (eventos.none { it.startsWith("texto") }) delay(20)
        u.cancelAndJoin()
        assertTrue("[Interrupted by the user]" in s.dito())
        s.diz(claude, "oi"); assertEquals("ouvi: oi", s.dito())
        val chamadas = s.historico.lista().filter { it.ehChamada }.map { it.chamada }
        assertEquals("toda chamada tem resposta", chamadas, s.historico.lista().filter { it.tipo.endsWith("_output") }.map { it.chamada })
    }

    @Test fun `ACP - comando, diff com foto, sem permitir para sempre, e retomada`() {
        val s = sessao(); pasta.resolve("x.txt").writeText("um\n")
        s.diz(acp, "comanda"); assertTrue(eventos.toString(), "aprova shell" in eventos && "comecou shell npm test" in eventos); assertEquals("escolha: uma", s.dito())
        s.diz(acp, "edita x.txt"); assertEquals("dois\n", pasta.resolve("x.txt").readText()); assertTrue("aprova edit_file" in eventos)
        s.fotos.desfaz(); assertEquals("um\n", pasta.resolve("x.txt").readText())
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
        Ponte(JsonArray(emptyList())) { _, _ -> "" }.use { p ->
            fun pede(url: String, corpo: String, vararg c: Pair<String, String>) = (URI(url).toURL().openConnection() as HttpURLConnection).run { doOutput = true; c.forEach { (k, v) -> setRequestProperty(k, v) }; outputStream.use { it.write(corpo.encodeToByteArray()) }; responseCode }
            val ping = """{"jsonrpc":"2.0","id":1,"method":"ping"}"""
            assertEquals(200, pede(p.url, ping)); assertEquals(404, pede(p.url.dropLast(1), ping)); assertEquals(400, pede(p.url, "{"))
            java.net.Socket("127.0.0.1", URI(p.url).port).use { s -> s.getOutputStream().write("POST ${URI(p.url).path} HTTP/1.1\r\nHost: 127.0.0.1:${URI(p.url).port}\r\nOrigin: https://mau.test\r\nContent-Length: 2\r\n\r\n{}".encodeToByteArray()); assertTrue(s.getInputStream().bufferedReader().readLine().contains("404")) }
        }
    }

    /** O Claude Code de verdade, no Linux de verdade, com uma API de mentira que pede as ferramentas dele. NEWCODEX_CLAUDE=<pasta de trabalho>. */
    @Test fun `o Claude Code publicado, do pedido ate a resposta`() {
        val base = System.getenv("NEWCODEX_CLAUDE"); assumeTrue(base != null)
        val l = Linux(File(base, "linux"), File(base), "x86_64", File(System.getenv("NEWCODEX_PROOT") ?: "/usr/bin/proot"), dono = false) // o proot 5.1 do Debian não conhece statx, e o Claude Code não acha os arquivos: use outro
        pasta = File(base, "proj-api").apply { deleteRecursively(); mkdirs() }.canonicalFile // no /tmp do teste, ela encobriria o /tmp do Linux
        val api = ApiFalsa(pasta)
        api.use {
            assertTrue(runCatching { sessao(l).diz(Agente.TODOS[0], "oi") }.exceptionOrNull() is PedeLogin); eventos.clear(); conversa = tmp.root.resolve("c3.jsonl")
            val s = sessao(l)
            val real = Agente("claude", "Claude Code", 0, "", "", "export IS_DEMO=1 ANTHROPIC_BASE_URL=${api.url} ANTHROPIC_AUTH_TOKEN=falso CLAUDE_CODE_DISABLE_NONESSENTIAL_TRAFFIC=1; " + Agente.TODOS[0].abre, null)
            s.diz(real, "faz")
            println(eventos.joinToString("\n")); println(s.historico.lista().last().texto)
            assertEquals("conteudo\n", pasta.resolve("novo.txt").readText())
            assertTrue(pasta.resolve("feito.txt").readText().startsWith("oi"))
            for (e in listOf("aprova shell", "aprova write_file", "aprova WebFetch", "pergunta [(Qual cor?, [Azul, Verde])]")) assertTrue(e, e in eventos)
            assertTrue("Tudo pronto." in s.dito()); assertTrue(api.recebido.toString().contains("Verde"))
            s.dormem(); s.diz(real, "de novo"); assertTrue(api.recebido.last().contains("faz")) // retomou a conversa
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

/** Responde como a API da Anthropic: pede uma ferramenta por vez e termina. */
private class ApiFalsa(pasta: File) : java.io.Closeable {
    val recebido = CopyOnWriteArrayList<String>()
    private val passos = listOf(
        "Bash" to """{"command":"echo oi > feito.txt","description":"x"}""", "Write" to """{"file_path":"$pasta/novo.txt","content":"conteudo\n"}""",
        "AskUserQuestion" to """{"questions":[{"question":"Qual cor?","header":"Cor","multiSelect":false,"options":[{"label":"Azul","description":"a"},{"label":"Verde","description":"b"}]}]}""", "WebFetch" to """{"url":"https://example.com","prompt":"x"}""")
    private val s = mockwebserver3.MockWebServer().apply {
        dispatcher = object : mockwebserver3.Dispatcher() { override fun dispatch(request: mockwebserver3.RecordedRequest): mockwebserver3.MockResponse {
            val c = request.body?.utf8().orEmpty(); val r = mockwebserver3.MockResponse.Builder().setHeader("content-type", "text/event-stream")
            if (request.url.encodedPath != "/v1/messages") return r.setHeader("content-type", "application/json").body("{}").build()
            val m = Json.parseToJsonElement(c).jsonObject; val msgs = m["messages"]!!.jsonArray
            val n = msgs.count { x -> (x.jsonObject["content"] as? JsonArray)?.any { it.jsonObject.texto("type") == "tool_result" } == true }
            val principal = (m["tools"] as? JsonArray).orEmpty().size > 3
            if (principal) recebido += c
            val p = if (principal && "de novo" !in msgs.last().toString()) passos.getOrNull(n) else null
            fun ev(t: String) = "event: ${Json.parseToJsonElement(t).jsonObject.texto("type")}\ndata: $t\n\n"
            return r.body(ev("""{"type":"message_start","message":{"id":"msg_$n","type":"message","role":"assistant","model":"claude-falso","content":[],"stop_reason":null,"stop_sequence":null,"usage":{"input_tokens":5,"output_tokens":1}}}""") +
                (if (p != null) ev("""{"type":"content_block_start","index":0,"content_block":{"type":"tool_use","id":"toolu_$n","name":"${p.first}","input":{}}}""") + ev("""{"type":"content_block_delta","index":0,"delta":{"type":"input_json_delta","partial_json":${JsonPrimitive(p.second)}}}""")
                else ev("""{"type":"content_block_start","index":0,"content_block":{"type":"text","text":""}}""") + ev("""{"type":"content_block_delta","index":0,"delta":{"type":"text_delta","text":"Tudo "}}""") + ev("""{"type":"content_block_delta","index":0,"delta":{"type":"text_delta","text":"pronto."}}""")) +
                ev("""{"type":"content_block_stop","index":0}""") + ev("""{"type":"message_delta","delta":{"stop_reason":"${if (p != null) "tool_use" else "end_turn"}","stop_sequence":null},"usage":{"output_tokens":5}}""") + ev("""{"type":"message_stop"}""")).build()
        } }
        start(java.net.InetAddress.getByName("127.0.0.1"), 0)
    }
    val url get() = "http://127.0.0.1:${s.port}"
    override fun close() = s.close()
}
