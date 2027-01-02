package dev.newcodex.nucleo

import java.io.File
import java.util.concurrent.CopyOnWriteArrayList
import kotlinx.coroutines.*
import kotlinx.serialization.json.*
import org.junit.After
import org.junit.Assert.*
import org.junit.Assume.assumeTrue
import org.junit.Rule
import org.junit.Test
import org.junit.rules.TemporaryFolder

/** O Claude pela assinatura: o programa dele só como motor, com as nossas ferramentas. O motor de mentira é o do computador (testes/acp/motor-falso.mjs). */
class ClaudeDoPlanoTest {
    @get:Rule val tmp = TemporaryFolder()
    @get:Rule val prazo: org.junit.rules.Timeout = org.junit.rules.Timeout.seconds(40)
    private val motor = File("../../testes/acp/motor-falso.mjs").canonicalPath
    private val registro by lazy { tmp.root.resolve("registro.jsonl") }
    private val raiz by lazy { tmp.newFolder("projeto").canonicalFile }
    private val modelo = ClaudeDoPlano.TODOS[0]
    private val texto = StringBuffer(); private val pediu = CopyOnWriteArrayList<String>()
    private val provedores = CopyOnWriteArrayList<ClaudeDoPlano>()
    private fun novo(onde: Ambiente = DoAndroid, programa: String = "env MOTOR_REGISTRO=$registro node $motor") = ClaudeDoPlano(onde, raiz, programa).also { provedores += it }
    private fun sessao(p: Provedor, arquivo: File? = null) = Sessao("c", Projeto(raiz, tmp.root.resolve("saidas")), arquivo, object : Tela {
        override fun texto(pedaco: String) { texto.append(pedaco) }
        override suspend fun aprova(a: Acao): Resposta { pediu += a.nome; return Resposta.Sim }
    }) { p }
    private fun Sessao.diz(t: String) = runBlocking { turno(JsonPrimitive(t), modelo) }
    private fun Sessao.dito() = historico.lista().last { it.papel == "assistant" }.texto
    private fun abertos() = registro.readLines().map { Json.parseToJsonElement(it).jsonObject }
    @After fun fecha() { provedores.forEach { it.fecha() } }

    @Test fun `as ferramentas sao so as nossas, e quem executa e o nosso laco`() {
        raiz.resolve("a.txt").writeText("conteudo de a")
        val s = sessao(novo())
        s.diz("FAZ [[{\"nome\":\"read_file\",\"args\":{\"path\":\"a.txt\"}},{\"nome\":\"list_dir\",\"args\":{}}],[{\"nome\":\"write_file\",\"args\":{\"path\":\"b.md\",\"content\":\"novo\"}}],[{\"nome\":\"apply_patch\",\"args\":{\"patch\":\"*** Begin Patch\\n*** Update File: a.txt\\n-conteudo de a\\n+outro\\n*** End Patch\"}}]]")
        assertEquals("novo", raiz.resolve("b.md").readText()); assertEquals("outro", raiz.resolve("a.txt").readText().trim())
        assertEquals(listOf("write_file", "apply_patch"), pediu.toList()); assertTrue(s.dito(), "conteudo de a" in s.dito())
        assertEquals("um processo só do começo ao fim", 1, abertos().size)
        val o = abertos()[0]; val args = o["args"]!!.jsonArray.map { it.jsonPrimitive.content }
        assertEquals("WebSearch,ToolSearch", args[args.indexOf("--tools") + 1]); assertEquals("dontAsk", args[args.indexOf("--permission-mode") + 1]); assertEquals("claude-opus-5-6", args[args.indexOf("--model") + 1])
        assertEquals(JsonNull, o["chave"]); assertEquals("""{"disableAllHooks":true}""", o["ajustes"].toString())
        assertTrue("o resto do contexto vai no fim do resultado", "tokens left before" in s.dito())
        s.fotos.desfaz(); assertFalse(raiz.resolve("b.md").exists())
        s.diz("tudo"); val t = Json.parseToJsonElement(s.dito()).jsonObject
        assertEquals("a conversa segue no mesmo processo", 1, abertos().size)
        assertTrue(t.texto("sistema")!!.let { "# How you are connected" in it && "# Judgment" in it && "user's phone" in it })
        val nomes = t["ferramentas"]!!.jsonArray.map { it.jsonPrimitive.content }; assertTrue("shell" in nomes && "check_page" in nomes && "ask_lead" !in nomes)
    }

    @Test fun `trocar o esforco ou dormir retoma a mesma conversa, e o que veio de outro modelo vai como registro`() {
        val p = novo(); val s = sessao(p)
        s.diz("oi"); runBlocking { s.turno(JsonPrimitive("de novo"), modelo, "high") }; p.dorme(); runBlocking { s.turno(JsonPrimitive("e mais"), modelo, "high") }
        assertEquals("ouvi: e mais", s.dito()); val a = abertos().map { o -> o["args"]!!.jsonArray.map { it.jsonPrimitive.content } }
        assertEquals(listOf(false, true, true), a.map { "--resume" in it })
        val arquivo = tmp.root.resolve("c.jsonl"); sessao(novo(), arquivo).diz("oi antigo")
        val outra = sessao(novo(), arquivo); outra.diz("tudo")
        val pedido = Json.parseToJsonElement(outra.dito()).jsonObject.texto("pedido")!!
        assertTrue(pedido, "<conversation_so_far>" in pedido && "oi antigo" in pedido && pedido.trimEnd().endsWith("tudo"))
    }

    @Test fun `limite, falta de login, parada no meio e recado`() = runBlocking {
        val s = sessao(novo())
        assertEquals(ErroApi.Tipo.LIMITE, (runCatching { s.turno(JsonPrimitive("limite"), modelo) }.exceptionOrNull() as ErroApi).let { assertEquals(1798700000000, it.volta); it.tipo })
        assertTrue(runCatching { s.turno(JsonPrimitive("sem conta"), modelo) }.exceptionOrNull() is PedeLogin)
        val t = launch(Dispatchers.Default) { runCatching { s.turno(JsonPrimitive("trava"), modelo) } }
        while ("comecei" !in texto) delay(20)
        t.cancelAndJoin(); s.turno(JsonPrimitive("segue"), modelo); assertEquals("ouvi: segue", s.dito())
        val u = launch(Dispatchers.Default) { s.turno(JsonPrimitive("FAZ [[{\"nome\":\"shell\",\"args\":{\"command\":\"sleep 1\"}}]]"), modelo) }
        while ("shell" !in pediu) delay(20)
        s.recado(JsonPrimitive("e olhe b")); u.join()
        assertTrue(s.dito(), "e olhe b" in s.dito())
    }

    @Test fun `a janela que ele informa fica guardada, e a recusa por tamanho compacta e segue`() {
        val cheio = tmp.root.resolve("cheio"); val disco = tmp.root.resolve("janelas.json"); val janelas = JanelasDoClaude(disco)
        val p = ClaudeDoPlano(DoAndroid, raiz, "env MOTOR_REGISTRO=$registro MOTOR_CHEIO=$cheio node $motor", janelas = janelas).also { provedores += it }; val s = sessao(p)
        assertEquals(1_000_000, p.janela(modelo)); s.diz("janela"); assertEquals(200_000, p.janela(modelo)); assertEquals(180_000, s.pesos(modelo).limite)
        assertEquals("com o app aberto de novo", 200_000, JanelasDoClaude(disco).de(modelo.slug)); assertNull(JanelasDoClaude(tmp.root.resolve("nada.json")).de(modelo.slug))
        s.diz("um"); assertEquals("se ele informar outra, vale a nova", 1_000_000, p.janela(modelo))
        cheio.writeText(""); s.diz("dois"); assertTrue(s.dito(), "ouvi: dois" in s.dito()); assertEquals(1, s.historico.registro.vezes)
    }

    /** O Claude Code publicado, contra uma API de mentira que pede as nossas ferramentas. NEWCODEX_CLAUDE=<pasta de trabalho>. */
    @Test fun `o Claude Code publicado so tem as nossas ferramentas`() {
        val base = System.getenv("NEWCODEX_CLAUDE"); assumeTrue(base != null)
        val l = Linux(File(base, "linux"), File(base), "x86_64", File(System.getenv("NEWCODEX_PROOT") ?: "/usr/bin/proot"), dono = false)
        val pasta = File(base, "proj-api3").apply { deleteRecursively(); mkdirs() }.canonicalFile
        val passos = listOf("shell" to """{"command":"echo oi > feito.md; pwd"}""", "write_file" to """{"path":"novo.md","content":"conteudo"}""", "read_file" to """{"path":"novo.md"}""")
        val vieram = CopyOnWriteArrayList<JsonObject>()
        mockwebserver3.MockWebServer().use { api ->
            api.dispatcher = object : mockwebserver3.Dispatcher() { override fun dispatch(request: mockwebserver3.RecordedRequest): mockwebserver3.MockResponse {
                if (request.url.encodedPath != "/v1/messages") return mockwebserver3.MockResponse(body = "{}")
                val m = Json.parseToJsonElement(request.body!!.utf8()).jsonObject; vieram += m
                val n = m["messages"]!!.jsonArray.count { x -> (x.jsonObject["content"] as? JsonArray)?.any { it.jsonObject.texto("type") == "tool_result" } == true }
                val p = passos.getOrNull(n); fun ev(t: String) = "event: ${Json.parseToJsonElement(t).jsonObject.texto("type")}\ndata: $t\n\n"
                return mockwebserver3.MockResponse.Builder().setHeader("content-type", "text/event-stream").body(ev("""{"type":"message_start","message":{"id":"m$n","type":"message","role":"assistant","model":"claude-opus-5-6","content":[],"stop_reason":null,"stop_sequence":null,"usage":{"input_tokens":5,"output_tokens":1}}}""") +
                    (if (p != null) ev("""{"type":"content_block_start","index":0,"content_block":{"type":"tool_use","id":"toolu_$n","name":"mcp__newcodex__${p.first}","input":{}}}""") + ev("""{"type":"content_block_delta","index":0,"delta":{"type":"input_json_delta","partial_json":${JsonPrimitive(p.second)}}}""")
                    else ev("""{"type":"content_block_start","index":0,"content_block":{"type":"text","text":""}}""") + ev("""{"type":"content_block_delta","index":0,"delta":{"type":"text_delta","text":"Tudo pronto."}}""")) +
                    ev("""{"type":"content_block_stop","index":0}""") + ev("""{"type":"message_delta","delta":{"stop_reason":"${if (p != null) "tool_use" else "end_turn"}","stop_sequence":null},"usage":{"output_tokens":5}}""") + ev("""{"type":"message_stop"}""")).build()
            } }
            api.start(java.net.InetAddress.getByName("127.0.0.1"), 0)
            val p = ClaudeDoPlano(l, pasta, "env IS_DEMO=1 ANTHROPIC_BASE_URL=http://127.0.0.1:${api.port} ANTHROPIC_AUTH_TOKEN=falso CLAUDE_CODE_DISABLE_NONESSENTIAL_TRAFFIC=1 claude").also { provedores += it }
            val s = Sessao("r", Projeto(pasta, tmp.root.resolve("saidas")), null, object : Tela { override suspend fun aprova(a: Acao): Resposta { pediu += a.nome; return Resposta.Sim } }, object : Aparelho { override val ambiente = l }) { p }
            s.diz("faz")
            assertEquals("Tudo pronto.", s.dito()); assertEquals("conteudo", pasta.resolve("novo.md").readText()); assertTrue(pasta.resolve("feito.md").exists())
            assertEquals(listOf("shell", "write_file"), pediu.toList())
            val nomes = vieram[0]["tools"]!!.jsonArray.map { it.jsonObject.texto("name")!! }
            assertEquals("das dele, só as duas buscas e o marcador das ferramentas adiadas", emptySet<String>(), nomes.filterNot { it.startsWith("mcp__newcodex__") }.toSet() - setOf("WebSearch", "ToolSearch", "DeferredToolPlaceholder"))
            assertTrue(vieram[0]["system"].toString(), "You are NewCodex" in vieram[0]["system"].toString())
            s.diz("mais uma"); assertTrue("mais uma" in vieram.last()["messages"].toString())
        }
    }
}
