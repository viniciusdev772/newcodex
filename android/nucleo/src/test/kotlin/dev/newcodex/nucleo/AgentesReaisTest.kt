package dev.newcodex.nucleo

import java.io.File
import java.io.IOException
import java.util.concurrent.CopyOnWriteArrayList
import kotlinx.coroutines.*
import kotlinx.serialization.json.*
import mockwebserver3.*
import org.junit.After
import org.junit.Assert.*
import org.junit.Assume.assumeTrue
import org.junit.Rule
import org.junit.Test
import org.junit.rules.TemporaryFolder

/** O Codex e o OpenCode publicados, no Linux do app, com um modelo de mentira e sem login. NEWCODEX_CLAUDE=<pasta de trabalho>. */
class AgentesReaisTest {
    @get:Rule val tmp = TemporaryFolder()
    private val base = System.getenv("NEWCODEX_CLAUDE")
    private val l by lazy { Linux(File(base, "linux"), File(base), "x86_64", File(System.getenv("NEWCODEX_PROOT") ?: "/usr/bin/proot"), dono = false) }
    private val pasta by lazy { File(base, "proj-reais/${System.nanoTime()}").apply { mkdirs() }.canonicalFile }
    private val eventos = CopyOnWriteArrayList<String>(); private val saidas = CopyOnWriteArrayList<String>(); private val pedidos = CopyOnWriteArrayList<JsonObject>()
    private var responde: (Acao) -> Resposta = { Resposta.Sim }
    private val api = MockWebServer(); private val abertas = ArrayList<Sessao>()
    @After fun fecha() { abertas.forEach { it.fecha() }; runCatching { api.close() }; if (base != null) pasta.apagaTudo() }

    private fun sessao() = Sessao("c1", Projeto(pasta, tmp.root.resolve("saidas")), tmp.root.resolve("conversas/c1.jsonl"), object : Tela {
        override fun comecou(a: Acao) { eventos += "comecou ${a.nome} ${(a.args.texto("command") ?: a.args.texto("path")?.substringAfterLast('/')).orEmpty()}".trim() }
        override fun saida(id: String, pedaco: String) { saidas += pedaco }
        override suspend fun aprova(a: Acao): Resposta { eventos += "aprova ${a.nome} ${a.args.texto("command").orEmpty()}".trim(); return responde(a) }
        override suspend fun responde(perguntas: List<Questao>): List<String?> { eventos += "pergunta ${perguntas.map { it.pergunta to it.opcoes.map { o -> o.nome } }}"; return perguntas.map { "Verde" } }
    }, object : Aparelho { override val ambiente = l }, Memoria(tmp.root.resolve("m/p"), tmp.root.resolve("m/g"))) { throw IOException("nenhum provedor") }.also { abertas += it }
    private fun Sessao.diz(a: Agente, t: String, m: Modelo, e: String? = null) = runBlocking { withTimeout(60_000) { turnoDe(a, JsonPrimitive(t), m, e) } }
    private fun Sessao.dito() = historico.lista().last().texto.substringAfter(Sessao.RESPOSTA)

    /** O modelo do Codex escreve um programa que chama as ferramentas dele e as nossas. */
    private fun codex(passos: (Int, String) -> String?): Agente {
        api.dispatcher = object : Dispatcher() { override fun dispatch(request: RecordedRequest): MockResponse {
            if (request.method != "POST") return MockResponse(code = 404)
            val o = Json.parseToJsonElement(request.body!!.utf8()).jsonObject; val titulo = "very short title" in o.toString(); if (!titulo) pedidos += o; val e = o["input"]!!.jsonArray.map { it.jsonObject }
            val ultimo = e.indexOfLast { it.texto("role") == "user" && "environment_context" !in it.toString() && "recado" !in it.toString() }; val n = e.drop(ultimo).count { it.texto("type").orEmpty().endsWith("_output") }; val dito = e[ultimo].toString()
            val p = if (titulo) null else passos(n, dito) // o nome da conversa ele pede à parte
            val item = if (p != null) buildJsonObject { put("type", "custom_tool_call"); put("call_id", "c$n"); put("namespace", "functions"); put("name", "exec"); put("input", p) } else Json.parseToJsonElement("""{"type":"message","role":"assistant","content":[{"type":"output_text","text":"pronto"}]}""")
            val u = """{"input_tokens":100,"input_tokens_details":{"cached_tokens":10},"output_tokens":5,"output_tokens_details":{"reasoning_tokens":0},"total_tokens":105}"""
            return MockResponse.Builder().setHeader("content-type", "text/event-stream").body(listOf("""{"type":"response.created","response":{"id":"r"}}""", """{"type":"response.output_item.done","item":$item}""", """{"type":"response.completed","response":{"id":"r","usage":$u}}""").joinToString("") { "event: ${Json.parseToJsonElement(it).jsonObject.texto("type")}\ndata: $it\n\n" }).build()
        } }
        api.start(java.net.InetAddress.getByName("127.0.0.1"), 0)
        val real = Agente.TODOS.first { it.id == "codex" }; assumeTrue(real.em(l))
        val a = "CODEX_CONFIG='{"; assertTrue(a in real.abre)
        return Agente("codex", "Codex", 0, "", "", "export HOME=${pasta.path}/.casa FALSO=x; mkdir -p \$HOME; " + real.abre.replace(a, a + """"model_provider":"falso","features":{"enable_request_compression":false},"model_providers":{"falso":{"name":"falso","base_url":"http://127.0.0.1:${api.port}/v1","wire_api":"responses","env_key":"FALSO"}},"""), null, "", real.modo)
    }
    private val astra = Modelo("@codex/gpt-6.3-astra", 200_000)

    @Test fun `Codex - pede licenca para editar e rodar, e usa as nossas ferramentas sem perguntar duas vezes`() {
        assumeTrue(base != null); pasta.resolve("a.txt").writeText("um\n")
        val a = codex { n, _ -> listOf("const r = await tools.exec_command({cmd:'echo oi > b.txt; echo feito'}); text(r.output)", "text(await tools.apply_patch('*** Begin Patch\\n*** Update File: a.txt\\n@@\\n-um\\n+dois\\n*** End Patch\\n'))",
            "const r = await tools.mcp__newcodex__ask_user({questions:[{question:'Que cor?',options:[{label:'Verde',detail:'v'},{label:'Azul',detail:'a'}]}]}); text(JSON.stringify(r))").getOrNull(n) }
        val s = sessao(); s.diz(a, "faça", astra, "high"); println(eventos.joinToString("\n")); println(saidas); pedidos.last()["input"]!!.jsonArray.takeLast(3).forEach { println("ULTIMO " + it.toString().take(900)) }
        assertEquals("pronto", s.dito()); assertEquals("dois\n", pasta.resolve("a.txt").readText()); assertEquals("oi\n", pasta.resolve("b.txt").readText())
        assertTrue("o comando aparece sem o embrulho", "aprova shell echo oi > b.txt; echo feito" in eventos); assertTrue("aprova edit_file" in eventos); assertEquals("a nossa ferramenta não pede licença", 2, eventos.count { it.startsWith("aprova") })
        assertTrue(eventos.toString(), eventos.any { it.startsWith("pergunta [(Que cor?, [Verde, Azul])]") }); assertTrue(pedidos.last().toString(), "-> Verde" in pedidos.last().toString()); assertTrue(saidas.joinToString(""), "feito" in saidas.joinToString(""))
        assertEquals("gpt-6.3-astra", pedidos.last().texto("model")); assertEquals("high", pedidos.last().obj("reasoning")!!.texto("effort")); assertEquals(105 to 258400, s.doAgente("codex")!!.memoria); assertTrue(s.doAgente("codex")!!.comandos.any { it.nome == "compact" })
        // Outro modelo na mesma conversa, com o programa fechado e reaberto; e quem recusa não deixa mudar.
        s.dormem(); responde = { Resposta.Nao() }; val antes = pedidos.size; val c = s.doAgente("codex")!!.conversa
        s.diz(a, "de novo", Modelo("@codex/gpt-6.1-sol", 200_000), "low"); assertEquals("gpt-6.1-sol", pedidos.last().texto("model")); assertTrue("a conversa continuou", pedidos.size > antes && "faça" in pedidos.last().toString()); assertEquals(c, s.doAgente("codex")!!.conversa)
        s.fotos.desfaz()
    }
    @Test fun `Codex - recusar vale, planejar nao muda nada, e um recado entra no meio`() {
        assumeTrue(base != null)
        val a = codex { n, d -> if ("rapido" in d) null else if (n == 0) "const r = await tools.exec_command({cmd:'sleep 3; echo x > c.txt'}); text(r.output)" else null }
        val s = sessao(); responde = { Resposta.Nao() }; s.diz(a, "faça", astra); assertFalse(pasta.resolve("c.txt").exists())
        responde = { Resposta.Sim }; val m = pedidos.size
        runBlocking { withTimeout(60_000) { val t = launch(Dispatchers.Default) { s.turnoDe(a, JsonPrimitive("segundo"), astra) }; while (pedidos.size == m) delay(50); delay(700); s.recado(JsonPrimitive("recado no meio")); t.join() } }
        assertTrue("o recado chegou ao modelo no mesmo pedido", pedidos.any { "recado no meio" in it.toString() }); assertNull(s.sobrou())
    }
    @Test fun `Codex - sem login, a conta diz que ninguem entrou`() = runBlocking {
        assumeTrue(base != null); val real = Agente.TODOS.first { it.id == "codex" }; assumeTrue(real.em(l))
        val a = Agente("codex", "Codex", 0, "", "", "export HOME=${pasta.path}/.casa; mkdir -p \$HOME; " + real.abre, null)
        withTimeout(60_000) { val r = Acp(a, l, pasta).retrato(); assertNull(r.conta); assertTrue(r.modelos.isEmpty()) }
    }

    @Test fun `OpenCode - as contas pela API dele, com senha`() = runBlocking {
        assumeTrue(base != null && Agente.TODOS.first { it.id == "opencode" }.em(l))
        withTimeout(60_000) { ContasDoOpenCode.abre(l, pasta, "env HOME=${pasta.path}/.casa opencode").use { c ->
            val p = c.provedores(); println(p.filter { it.id in ContasDoOpenCode.PLANOS }.joinToString("\n") { "${it.id} ${it.nome} ${it.ligado} ${it.jeitos.map { j -> j.nome to j.porChave }} ${it.modelos.size}" })
            assertTrue(p.size > 50); assertEquals(setOf("openai", "opencode-go", "opencode", "github-copilot", "xai"), p.map { it.id }.toSet() intersect setOf("openai", "opencode-go", "opencode", "github-copilot", "xai"))
            assertTrue(p.first { it.id == "opencode" }.modelos.any { it.slug.startsWith("@opencode/opencode/") }); assertTrue(p.first { it.id == "openai" }.jeitos.none { "browser" in it.nome }); assertEquals("deploymentType", p.first { it.id == "github-copilot" }.jeitos[0].perguntas[0].chave)
            c.guardaChave("opencode-go", "chave-falsa"); val go = c.provedores().first { it.id == "opencode-go" }; assertTrue(go.ligado && go.modelos.isNotEmpty()); println(go.modelos.map { it.slug to it.esforcos }.take(6))
            c.sai("opencode-go"); assertFalse(c.provedores().first { it.id == "opencode-go" }.ligado)
        } }
    }
    @Test fun `OpenCode - modelo escolhido, a nossa ferramenta e a retomada`() {
        assumeTrue(base != null); val real = Agente.TODOS.first { it.id == "opencode" }; assumeTrue(real.em(l))
        api.dispatcher = object : Dispatcher() { override fun dispatch(request: RecordedRequest): MockResponse {
            val m = Json.parseToJsonElement(request.body?.utf8().orEmpty()).jsonObject; if (!(m["tools"] as? JsonArray).isNullOrEmpty()) pedidos += m; val n = m["messages"]!!.jsonArray.count { it.jsonObject.texto("role") == "tool" }
            val p = if ((m["tools"] as? JsonArray).isNullOrEmpty() || n > 1) null else if (n == 0) "newcodex_ask_user" to """{"questions":[{"question":"Que cor?","options":[{"label":"Verde","detail":"v"},{"label":"Azul","detail":"a"}]}]}""" else "bash" to """{"command":"echo oi > feito.txt","description":"x"}"""
            fun ev(delta: String, fim: String) = "data: {\"id\":\"x\",\"object\":\"chat.completion.chunk\",\"created\":1,\"model\":\"f\",\"choices\":[{\"index\":0,\"delta\":$delta,\"finish_reason\":$fim}]}\n\n"
            return MockResponse.Builder().setHeader("content-type", "text/event-stream").body((if (p != null) ev("""{"role":"assistant","tool_calls":[{"index":0,"id":"c$n","type":"function","function":{"name":"${p.first}","arguments":${JsonPrimitive(p.second)}}}]}""", "null") + ev("{}", "\"tool_calls\"") else ev("""{"role":"assistant","content":"pronto"}""", "null") + ev("{}", "\"stop\"")) + "data: [DONE]\n\n").build()
        } }
        api.start(java.net.InetAddress.getByName("127.0.0.1"), 0)
        fun m(n: String) = """"$n":{"name":"$n","tool_call":true,"limit":{"context":50000,"output":1000}}"""
        pasta.resolve("opencode.json").writeText("""{"model":"falso/f","small_model":"falso/f","provider":{"falso":{"npm":"@ai-sdk/openai-compatible","options":{"baseURL":"http://127.0.0.1:${api.port}/v1","apiKey":"x"},"models":{${m("f")},${m("g")}}}}}""")
        val a = Agente("opencode", "OpenCode", 0, "", "", "export HOME=${pasta.path}/.casa; mkdir -p \$HOME; " + real.abre, null, "", real.modo)
        val s = sessao(); s.diz(a, "faz", Modelo("@opencode/falso/g", 50_000)); println(eventos.joinToString("\n"))
        assertEquals("pronto", s.dito()); assertEquals("g", pedidos.last().texto("model")); assertTrue("-> Verde" in pedidos.last().toString()); assertTrue(eventos.any { it.startsWith("pergunta") }); assertEquals("oi\n", pasta.resolve("feito.txt").readText())
        assertEquals("só o comando pede licença", listOf("aprova shell echo oi > feito.txt"), eventos.filter { it.startsWith("aprova") })
        s.dormem(); s.diz(a, "mais", Modelo("@opencode/falso/f", 50_000)); assertEquals("f", pedidos.last().texto("model")); assertTrue("a conversa continuou", "\"faz" in pedidos.last().toString() || "faz\"" in pedidos.last().toString())
        // Planejando, nem licença ele pede: a edição é recusada.
        s.planejando = true; s.diz(a, "planeje", Modelo("@opencode/falso/f", 50_000)); assertTrue(pedidos.last().toString().let { "plan" in it.lowercase() })
    }
}
