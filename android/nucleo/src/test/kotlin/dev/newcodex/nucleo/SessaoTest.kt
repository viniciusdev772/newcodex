package dev.newcodex.nucleo

import java.io.IOException
import java.security.KeyPairGenerator
import java.security.Signature
import java.security.interfaces.RSAPublicKey
import java.util.Base64
import java.util.concurrent.CopyOnWriteArrayList
import java.util.concurrent.TimeUnit
import kotlin.system.measureNanoTime
import kotlinx.coroutines.*
import kotlinx.serialization.json.*
import mockwebserver3.Dispatcher
import mockwebserver3.MockResponse
import mockwebserver3.MockWebServer
import mockwebserver3.RecordedRequest
import okhttp3.HttpUrl.Companion.toHttpUrl
import okhttp3.OkHttpClient
import okhttp3.Request
import okhttp3.Response
import okhttp3.WebSocket
import okhttp3.WebSocketListener
import org.junit.After
import org.junit.Assert.*
import org.junit.Rule
import org.junit.Test
import org.junit.rules.TemporaryFolder

private fun j(t: String) = Json.parseToJsonElement(t).jsonObject
private fun fala(t: String) = """{"type":"message","role":"assistant","content":[{"type":"output_text","text":"$t"}]}"""
private fun chama(id: String, nome: String, args: String) = """{"type":"function_call","call_id":"$id","name":"$nome","arguments":${JsonPrimitive(args)}}"""
private fun eventos(vararg itens: String, total: Int = 100, id: String = "r") = itens.map { """{"type":"response.output_item.done","item":$it}""" } + """{"type":"response.completed","response":{"id":"$id","usage":{"total_tokens":$total}}}"""
private fun sse(e: List<String>) = MockResponse.Builder().body(e.joinToString("") { "data: $it\n\n" } + "data: [DONE]\n\n").build()

class SessaoTest {
    @get:Rule val pasta = TemporaryFolder()
    private val srv = MockWebServer().apply { start() }
    private val http = OkHttpClient()
    private val modelo = Modelo("x/y", 100_000, listOf("low", "medium"), "medium")
    private val raiz by lazy { pasta.newFolder("projeto") }
    private val arquivo by lazy { pasta.root.resolve("conversa.jsonl") }
    @After fun fecha() = srv.close()

    private inner class Falsa(var resposta: (Acao) -> Resposta = { fail("não devia perguntar: ${it.nome}"); Resposta.Sim }) : Tela {
        val texto = StringBuffer(); val feitos = CopyOnWriteArrayList<String>(); val tentou = CopyOnWriteArrayList<String>(); val compactou = CopyOnWriteArrayList<Pair<Int, Int>>(); val cobrou = CopyOnWriteArrayList<List<String>>(); val vereditos = CopyOnWriteArrayList<Objetivo.Estado>()
        override fun cobrou(motivos: List<String>) { cobrou += motivos }
        override fun objetivo(v: Objetivo.Veredito?) { if (v != null) vereditos += v.estado }
        override fun texto(pedaco: String) { texto.append(pedaco) }
        override fun acabou(id: String, resultado: JsonElement, falhou: Boolean) { feitos += "$id:$falhou" }
        override fun tentaDeNovo(erro: IOException, emMs: Long) { tentou += erro.message.orEmpty() }
        override fun compactou(antes: Int, depois: Int) { compactou += antes to depois }
        override suspend fun aprova(a: Acao) = resposta(a)
    }
    private fun sessao(tela: Tela) = OpenRouter(http, srv.url("/").toString().trimEnd('/')) { "chave" }.let { p -> Sessao("s1", Projeto(raiz, pasta.root.resolve("saidas")), arquivo, tela) { p } }
    private fun Sessao.roda(t: String, m: Modelo = modelo) = runBlocking { withTimeout(20_000) { turno(JsonPrimitive(t), m) } }
    private fun recebido() = j(srv.takeRequest(5, TimeUnit.SECONDS)!!.body!!.utf8())
    private fun saidas(o: JsonObject) = o.getValue("input").jsonArray.map { it.jsonObject }.filter { it.texto("type") == "function_call_output" }.associate { it.texto("call_id")!! to it.texto("output")!! }

    @Test fun `le em paralelo, edita com aprovacao e responde`() {
        raiz.resolve("a.js").writeText("um")
        srv.enqueue(sse(eventos(chama("1", "read_file", """{"path":"a.js"}"""), chama("2", "list_dir", "{}"))))
        srv.enqueue(sse(eventos(chama("3", "edit_file", """{"path":"a.js","old_text":"um","new_text":"dois"}"""))))
        srv.enqueue(sse(listOf("""{"type":"response.output_text.delta","delta":"Pron"}""", """{"type":"response.output_text.delta","delta":"to"}""") + eventos(fala("Pronto"))))
        srv.enqueue(sse(eventos(fala("Pronto, sem teste a rodar")))) // a cobrança: mudou código e nada rodou depois
        val pediu = mutableListOf<String>()
        val tela = Falsa { pediu += it.nome; Resposta.Sim }
        val s = sessao(tela)
        s.roda("troque")
        assertEquals("Pronto", tela.texto.toString()); assertEquals("dois", raiz.resolve("a.js").readText())
        assertEquals(listOf("edit_file"), pediu)
        val primeiro = recebido()
        assertEquals("medium", primeiro.obj("reasoning")!!.texto("effort")); assertEquals("s1", primeiro.texto("session_id"))
        assertEquals(listOf("developer", "developer", "developer", "user"), primeiro.getValue("input").jsonArray.map { it.jsonObject.texto("role") })
        val segundo = recebido()
        assertEquals("um", saidas(segundo)["1"])
        // O começo da conversa é igual byte a byte: é disso que o cache do servidor depende.
        assertEquals(primeiro.getValue("input").jsonArray.toList(), segundo.getValue("input").jsonArray.take(4))
        assertEquals("a.js: 1 replacement(s).", saidas(recebido())["3"])
        assertTrue("ran nothing afterwards" in recebido().getValue("input").toString()); assertEquals(listOf("conferir"), tela.cobrou.single())
        s.fotos.desfaz(); assertEquals("um", raiz.resolve("a.js").readText())
    }

    @Test fun `permissoes`() {
        val pediu = mutableListOf<String>()
        val tela = Falsa { pediu += "${it.id}${if (it.perigo) "!" else ""}"; if (it.id == "3") Resposta.Nao("não apague") else Resposta.Sempre }
        val s = sessao(tela)
        srv.enqueue(sse(eventos(chama("1", "shell", """{"command":"echo a"}"""), chama("2", "shell", """{"command":"echo b"}"""), chama("3", "shell", """{"command":"rm -rf x"}"""), chama("4", "write_file", """{"path":"../fora","content":"x"}"""), chama("5", "read_file", """{"path":"/etc/hostname"}"""))))
        srv.enqueue(sse(eventos(fala("ok"))))
        s.roda("x")
        assertEquals("o perigoso pergunta mesmo depois de um sempre", listOf("1", "3!", "4!", "5"), pediu)
        recebido(); assertTrue(saidas(recebido()).getValue("3").let { it.startsWith("The user denied") && it.endsWith("They said: não apague") })
        pediu.clear(); s.permissao = Permissao.AUTOMATICO
        srv.enqueue(sse(eventos(chama("6", "write_file", """{"path":"n.md","content":"x"}"""), chama("7", "shell", """{"command":"git push --force"}""")))); srv.enqueue(sse(eventos(fala("ok"))))
        s.roda("x"); assertEquals(listOf("7!"), pediu)
        pediu.clear(); s.permissao = Permissao.SEM_PERGUNTAS
        srv.enqueue(sse(eventos(chama("8", "shell", """{"command":"rm -rf nada"}""")))); srv.enqueue(sse(eventos(fala("ok"))))
        s.roda("x"); assertEquals(emptyList<String>(), pediu)
    }

    @Test fun `modo plano so le ate aprovar, e a pergunta volta respondida`() {
        srv.enqueue(sse(eventos(chama("1", "write_file", """{"path":"n","content":"x"}"""), chama("2", "ask_user", """{"questions":[{"question":"Cor?","options":[{"label":"Azul"},{"label":"Verde"}]}]}"""))))
        srv.enqueue(sse(eventos(chama("3", "present_plan", """{"plan":"fazer n"}"""))))
        srv.enqueue(sse(eventos(chama("4", "write_file", """{"path":"n","content":"x"}"""))))
        repeat(2) { srv.enqueue(sse(eventos(fala("ok")))) }
        val tela = object : Tela {
            override suspend fun aprova(a: Acao) = Resposta.Sim
            override suspend fun responde(perguntas: List<Questao>) = listOf("Verde")
            override suspend fun aprovaPlano(plano: String) = Resposta.Sim.also { assertEquals("fazer n", plano); assertFalse(raiz.resolve("n").exists()) }
        }
        val s = sessao(tela); s.planejando = true; s.roda("x")
        assertFalse(s.planejando); assertEquals("x", raiz.resolve("n").readText())
        assertTrue(Dados.planejar in recebido().toString().let { Json.parseToJsonElement(it).jsonObject.getValue("input").jsonArray.map { i -> i.jsonObject.texto("content") } })
        val r = saidas(recebido()); assertTrue("plan mode is on" in r.getValue("1")); assertEquals("Cor?\n-> Verde", r["2"])
        assertTrue(Dados.implementar in recebido().getValue("input").toString())
    }

    private fun AG(nome: String, papel: String, arquivos: String = "[]") = """{"name":"$nome","role":"$papel","task":"TAREFA-$nome","known":null,"plan":["um"],"limits":null,"check":"ver","files":$arquivos,"context":"brief","effort":null,"model":null,"step":null}"""

    @Test fun `o time trabalha junto, com aprovacao, e ninguem mexe no arquivo do outro`() {
        val base = srv.url("/").toString().trimEnd('/')
        srv.dispatcher = object : Dispatcher() {
            override fun dispatch(request: RecordedRequest): MockResponse {
                val o = j(request.body!!.utf8()); val entrada = o.getValue("input").toString(); val nomes = o.getValue("tools").jsonArray.mapNotNull { it.jsonObject.texto("name") }
                if ("You are a subagent" !in entrada) {
                    assertTrue("spawn_agents" in nomes && "ask_lead" !in nomes)
                    return when { "a finished" in entrada || ("## a: finished" in entrada && "## b: finished" in entrada) -> sse(eventos(fala("fim")))
                        "asks (reply" in entrada && "Answer delivered" !in entrada -> sse(eventos(chama("m", "message_agent", """{"name":"b","message":"azul"}""")))
                        "Started:" in entrada -> sse(eventos(chama("w${entrada.length}", "wait_agents", "{}")))
                        else -> sse(eventos(chama("x", "spawn_agents", """{"agents":[${AG("a", "implement", "[\"src\"]")},${AG("b", "explore")}]}"""))) }
                }
                assertTrue("ask_lead" in nomes && "spawn_agents" !in nomes && "present_plan" !in nomes); assertTrue("Background from the lead" in entrada && "faça em time" in entrada)
                return if ("TAREFA-a" in entrada && "Your files" in entrada) when { "function_call_output" !in entrada -> sse(eventos(chama("a1", "write_file", """{"path":"src/x.md","content":"do a"}"""), chama("a2", "shell", """{"command":"sleep 1"}"""))); else -> sse(eventos(fala("fiz x"))) }
                else when { "function_call_output" !in entrada -> sse(eventos(chama("b1", "ask_lead", """{"question":"que cor?"}"""))); "belongs to agent" !in entrada && "b2" !in entrada -> { assertTrue("azul" in entrada); sse(eventos(chama("b2", "write_file", """{"path":"src/x.md","content":"do b"}"""))) }; else -> sse(eventos(fala("vi tudo"))) }
            }
        }
        val pediu = CopyOnWriteArrayList<String>(); val vistos = CopyOnWriteArrayList<String>()
        val tela = object : Tela { override suspend fun aprova(a: Acao): Resposta { pediu += "${a.de}:${a.nome}"; return Resposta.Sim }; override fun time(agentes: List<Ajudante>) { vistos += agentes.joinToString { "${it.nome}=${it.estado}" } } }
        val s = Sessao("s9", Projeto(raiz, pasta.root.resolve("saidas")), arquivo, tela, novoProvedor = { OpenRouter(http, base) { "k" } }) { p0 }.also { p0 = OpenRouter(http, base) { "k" } }
        s.roda("faça em time")
        assertEquals("fim", s.historico.lista().last().texto); assertTrue(raiz.resolve("src/x.md").exists())
        assertTrue(pediu.toString(), "null:spawn_agents" in pediu && "a:write_file" in pediu); assertTrue(vistos.last(), vistos.last() == "a=PRONTO, b=PRONTO")
        s.fotos.desfaz(); assertFalse("o desfazer cobre o time", raiz.resolve("src/x.md").exists())
    }
    private lateinit var p0: Provedor

    @Test fun `time - arquivos que se cruzam e nomes ruins sao recusados inteiros`() {
        val e = Equipe(roda = { _, _, _ -> "ok" })
        fun cria(vararg a: String) = runCatching { e.cria(a.map { j(it) }, null, null) }.exceptionOrNull()?.message.orEmpty()
        assertTrue("overlap" in cria(AG("a", "implement", "[\"src\"]"), AG("b", "implement", "[\"src/b.js\"]")))
        assertTrue("overlap" in cria(AG("a", "implement", "[\"src/**\"]"), AG("b", "implement", "[\"SRC/x\"]")))
        assertTrue("leaves the project" in cria(AG("a", "implement", "[\"../x\"]"))); assertTrue("each agent needs" in cria(AG("a b", "explore")))
        assertEquals(0, e.agentes.size); assertEquals("", cria(AG("a", "implement", "[\"src/a\"]"), AG("b", "implement", "[\"src/b\"]")))
        assertTrue(runBlocking { e.espera() }.contains("finished"))
    }

    @Test fun `objetivo - so encerra quando a conferencia confirma`() {
        val base = srv.url("/").toString().trimEnd('/'); val vieram = CopyOnWriteArrayList<String>()
        srv.dispatcher = object : Dispatcher() { override fun dispatch(request: RecordedRequest): MockResponse {
            val entrada = request.body!!.utf8(); vieram += entrada
            return if ("You check whether a coding agent" in entrada) { assertFalse("sem ferramentas", "\"tools\"" in entrada); sse(listOf("""{"type":"response.output_text.delta","delta":"${if ("feito agora" in entrada) "DONE" else "MISSING\\n- o arquivo b"}"}""") + eventos(fala("x"))) }
            else sse(eventos(fala(if ("found this missing" in entrada) "feito agora" else "quase")))
        } }
        val tela = Falsa(); val s = Sessao("g", Projeto(raiz, pasta.root.resolve("saidas")), arquivo, tela, novoProvedor = { OpenRouter(http, base) { "k" } }) { p0 }.also { p0 = OpenRouter(http, base) { "k" } }
        runBlocking { withTimeout(20_000) { s.turno(JsonPrimitive("migrar tudo"), modelo, null, Objetivo.le("2h migrar tudo")) } }
        assertEquals(listOf(Objetivo.Estado.DONE), tela.vereditos.toList()); assertEquals("feito agora", s.historico.lista().last { it.papel == "assistant" }.texto)
        assertTrue(vieram.any { "- o arquivo b" in it }); assertNull(s.historico.registro.objetivo)
        assertEquals(5_400_000L, Objetivo.le("1h30 x").ms); assertNull(Objetivo.le("3 horas de vídeo").ms); assertEquals(Objetivo.Estado.MISSING, Objetivo.veredito("talvez").estado)
        assertEquals(Objetivo.Estado.BLOCKED, Objetivo.veredito("**BLOCKED**\n- a senha").estado)
    }

    @Test fun `MCP por HTTP - lista, pergunta antes de chamar, e o erro volta para o modelo`() {
        val mcp = MockWebServer().apply { dispatcher = object : Dispatcher() { override fun dispatch(request: RecordedRequest): MockResponse {
            assertEquals("Bearer t", request.headers["authorization"]); val m = j(request.body!!.utf8()); val id = m["id"]
            fun r(t: String) = MockResponse.Builder().setHeader("content-type", "text/event-stream").setHeader("mcp-session-id", "s").body("data: {\"jsonrpc\":\"2.0\",\"id\":$id,\"result\":$t}\n\n").build()
            return when (m.texto("method")) { "initialize" -> r("""{"protocolVersion":"2025-06-18","capabilities":{"tools":{},"resources":{}},"instructions":"use com calma"}""")
                "tools/list" -> { assertEquals("s", request.headers["mcp-session-id"]); assertEquals("2025-06-18", request.headers["mcp-protocol-version"]); r("""{"tools":[{"name":"soma","description":"soma dois","inputSchema":{"type":"object","properties":{"a":{"type":"integer"}}}}]}""") }
                "resources/list" -> r("""{"resources":[{"uri":"nota://1","name":"nota"}]}"""); "resources/templates/list" -> MockResponse(body = """{"jsonrpc":"2.0","id":$id,"error":{"code":-32601,"message":"não há"}}""")
                "resources/read" -> r("""{"contents":[{"uri":"nota://1","text":"o texto da nota"}]}""")
                "tools/call" -> if (m.obj("params")!!.obj("arguments")!!.inteiro("a") == 1) r("""{"content":[{"type":"text","text":"dois"}]}""") else r("""{"content":[{"type":"text","text":"não dá"}],"isError":true}"""); else -> MockResponse(code = 202) }
        } }; start() }
        val m = Mcp({ DoAndroid }, raiz, http)
        runBlocking { m.liga(ServidorMcp.le("""{"mcpServers":{"Conta 1":{"url":"${mcp.url("/mcp")}","headers":{"authorization":"Bearer t"}},"quebrado":{"command":"sh","args":["-c","exit 3"]}}}""")) }
        assertEquals("", m.estado["Conta 1"]); assertTrue(m.estado["quebrado"], "exit code 3" in m.estado["quebrado"]!!)
        srv.enqueue(sse(eventos(chama("1", "mcp_conta_1__soma", """{"a":1}"""), chama("2", "mcp_conta_1__soma", """{"a":2}"""), chama("3", "list_mcp_resources", "{}"), chama("4", "read_mcp_resource", """{"server":"Conta 1","uri":"nota://1"}""")))); srv.enqueue(sse(eventos(fala("ok"))))
        val pediu = mutableListOf<String>()
        val p = OpenRouter(http, srv.url("/").toString().trimEnd('/')) { "k" }
        Sessao("m", Projeto(raiz, pasta.root.resolve("saidas")), arquivo, Falsa { pediu += it.nome; Resposta.Sim }, mcp = m) { p }.roda("some")
        assertEquals(listOf("conta_1: soma", "conta_1: soma", "read_mcp_resource"), pediu)
        val primeiro = recebido(); assertTrue("mcp_conta_1__soma" in primeiro.getValue("tools").toString()); assertTrue("use com calma" in primeiro.getValue("input").toString())
        val r = saidas(recebido()); assertEquals("dois", r["1"]); assertEquals("Error: não dá", r["2"]); assertEquals("Conta 1 nota://1 nota", r["3"]); assertEquals("o texto da nota", r["4"])
        m.fecha(); mcp.close()
    }

    @Test fun `cai, insiste e nao repete o que chegou pela metade`() {
        srv.enqueue(MockResponse.Builder().code(503).body("""{"error":{"message":"cheio","code":503}}""").build())
        srv.enqueue(MockResponse.Builder().body("data: {\"type\":\"response.output_item.done\",\"item\":${fala("metade")}}\n\n").build())
        srv.enqueue(sse(eventos(fala("inteira"))))
        val tela = Falsa(); val s = sessao(tela); s.roda("oi")
        assertEquals(2, tela.tentou.size); assertEquals(listOf("inteira"), s.historico.lista().filter { it.papel == "assistant" }.map { it.texto })
        srv.enqueue(MockResponse.Builder().code(401).body("""{"error":{"message":"chave ruim: chave"}}""").build())
        val e = assertThrows(ErroApi::class.java) { s.roda("oi") }
        assertEquals(ErroApi.Tipo.DESCONECTADO, e.tipo); assertFalse("a chave não aparece no erro", "chave" in e.message!!)
    }

    @Test fun `cancelar no meio deixa a conversa valida, e ela volta do disco`() {
        srv.enqueue(sse(eventos(chama("1", "shell", """{"command":"sleep 30"}"""), chama("2", "list_dir", "{}"))))
        val s = sessao(Falsa { Resposta.Sim })
        runBlocking {
            val t = launch { s.turno(JsonPrimitive("x"), modelo) }
            while (s.historico.tamanho < 6) delay(20)
            delay(200)
            withTimeout(5000) { t.cancelAndJoin() }
        }
        assertEquals(listOf("1", "2"), s.historico.lista().filter { it.tipo == "function_call_output" }.map { it.chamada })
        arquivo.appendText(chama("9", "shell", "{}") + "\n{\"type\":\"mess") // o app morreu escrevendo
        val tela = Falsa(); val volta = sessao(tela)
        assertEquals(s.historico.lista().map { it.cru }, volta.historico.lista().take(s.historico.tamanho).map { it.cru })
        assertTrue(volta.historico.lista().last().let { it.chamada == "9" && it.texto.startsWith("Interrupted") })
        srv.enqueue(sse(eventos(fala("segue")))); volta.roda("continue")
        // E o que foi gravado depois da linha cortada também volta.
        assertEquals(volta.historico.lista().map { it.cru }, sessao(tela).historico.lista().map { it.cru })
    }

    @Test fun `compacta quando enche`() {
        srv.enqueue(sse(eventos(chama("1", "list_dir", "{}"), total = 95_000)))
        srv.enqueue(sse(eventos(fala("resumo do modelo"))))
        srv.enqueue(sse(eventos(fala("fim"))))
        val tela = Falsa(); val s = sessao(tela); s.roda("tarefa grande")
        assertEquals(1, tela.compactou.size); assertTrue(tela.compactou[0].second < 20_000)
        recebido(); assertEquals("none", recebido().texto("tool_choice"))
        val depois = recebido().getValue("input").toString()
        assertTrue("tarefa grande" in depois && "resumo do modelo" in depois && Registro.FICHA in depois)
        assertEquals(s.historico.registro.paraJson(), sessao(tela).historico.registro.paraJson().let { JsonObject(it) }.also { assertTrue("pedidos" in it) })
    }

    private fun corpo() = srv.takeRequest(5, TimeUnit.SECONDS)!!.body!!.utf8()
    private fun cheia() = MockResponse.Builder().code(400).body("""{"error":{"message":"too many input tokens"}}""").build()

    @Test fun `antes de o servidor contar entram as ferramentas, e reabrir nao perde o numero dele`() {
        srv.enqueue(sse(eventos(fala("um"), total = 0))); val s = sessao(Falsa()); s.roda("a")
        assertTrue(s.contexto > s.historico.lista().sumOf { estima(it, modelo.slug) } + 2000)
        srv.enqueue(sse(eventos(fala("dois"), total = 60_000))); s.roda("b"); assertEquals(60_000, s.contexto)
        val outra = sessao(Falsa()); assertEquals(60_000, outra.contexto); srv.enqueue(sse(eventos(fala("três"), total = 61_000))); outra.roda("c")
        repeat(2) { corpo() }; corpo().let { assertFalse("\"soma\"" in it || "\"visto\"" in it) }
        assertEquals(61_000, outra.pesos(modelo).total); assertEquals("o limite é o do modelo", 90_000, outra.pesos(modelo).limite)
    }
    @Test fun `compactar na hora do pedido, e ele e as imagens chegam inteiros`() {
        srv.enqueue(sse(eventos(fala("um"), total = 89_000))); val tela = Falsa(); val s = sessao(tela); s.roda("a")
        val meio = "começo ${"palavra ".repeat(4000)}NO-MEIO ${"palavra ".repeat(4000)}fim"
        srv.enqueue(sse(eventos(fala("resumo do modelo")))); srv.enqueue(sse(eventos(fala("li"), total = 20_000)))
        runBlocking { withTimeout(20_000) { s.turno(Json.parseToJsonElement("""[{"type":"input_text","text":"$meio"},{"type":"input_image","image_url":"data:image/png;base64,AAAA"}]"""), modelo) } }
        corpo(); assertFalse("o resumo é do que veio antes", "NO-MEIO" in corpo()); corpo().let { assertTrue("NO-MEIO" in it && "base64,AAAA" in it) }
        assertEquals(1, tela.compactou.size); assertEquals("contado uma vez só", 2, sessao(Falsa()).historico.registro.todosOsPedidos.size)
    }
    @Test fun `o que a compactacao deixou e medido pelo servidor, e ela nao se repete a cada passo`() {
        srv.enqueue(sse(eventos(fala("um"), total = 60_000))); val tela = Falsa(); val s = sessao(tela); s.limiteDaPessoa = 50_000; s.roda("a")
        srv.enqueue(sse(eventos(fala("resumo")))); repeat(4) { srv.enqueue(sse(eventos(chama("$it", "list_dir", "{}"), total = 48_000))) }; srv.enqueue(sse(eventos(fala("pronto"), total = 48_500))); s.roda("b")
        assertEquals(1, tela.compactou.size)
    }
    @Test fun `encher duas vezes no mesmo pedido compacta nas duas`() {
        srv.enqueue(sse(eventos(fala("um")))); val tela = Falsa(); val s = sessao(tela); s.roda("a")
        srv.enqueue(cheia()); srv.enqueue(sse(eventos(fala("resumo")))); srv.enqueue(sse(eventos(chama("1", "list_dir", "{}")))); srv.enqueue(cheia()); srv.enqueue(sse(eventos(fala("resumo")))); srv.enqueue(sse(eventos(fala("pronto")))); s.roda("b")
        assertEquals(2, tela.compactou.size)
    }
    @Test fun `um modelo menor que a conversa deixa o resumo para quem a leu, e a busca na web nao incha a conta`() {
        srv.enqueue(sse(eventos(fala("um"), total = 90_000))); val s = sessao(Falsa()); s.roda("a", Modelo("openai/grande", 100_000))
        srv.enqueue(sse(eventos(fala("resumo")))); srv.enqueue(sse(eventos("""{"type":"openrouter:web_search_call","action":{}}""", fala("ok"), total = 39_000))); s.roda("b", Modelo("openai/mini", 40_000))
        corpo(); assertEquals(listOf("openai/grande", "openai/mini"), List(2) { j(corpo()).texto("model") }); assertTrue("${s.contexto}", s.contexto < 20_000)
    }
    @Test fun `o que falhou tambem foi cobrado, e o Claude sabe quanto resta`() {
        val gasto = ArrayList<Uso>(); val claude = Modelo("anthropic/claude-opus-5.6", 1_000_000)
        val s = sessao(object : Tela { override fun uso(u: Uso) { gasto += u }; override suspend fun aprova(a: Acao) = Resposta.Sim })
        srv.enqueue(sse(listOf("""{"type":"response.incomplete","response":{"usage":{"input_tokens":700,"output_tokens":9,"total_tokens":709},"incomplete_details":{"reason":"max_output_tokens"}}}""")))
        assertThrows(ErroApi::class.java) { s.roda("a", claude) }; assertEquals(listOf(700), gasto.map { it.entrada })
        srv.enqueue(sse(eventos(chama("1", "list_dir", "{}"), total = 100_000))); srv.enqueue(sse(eventos(chama("2", "list_dir", "{}"), total = 200_000))); srv.enqueue(sse(eventos(fala("ok"), total = 200_500))); s.roda("b", claude)
        repeat(2) { corpo() }; val um = saidas(j(corpo())); val dois = saidas(j(corpo()))
        assertTrue(um.getValue("1"), "about 800k tokens left" in um.getValue("1")); assertEquals("o que já foi não muda", um["1"], dois["1"]); assertTrue("about 700k tokens left" in dois.getValue("2"))
    }

    @Test fun `para quando repete a mesma acao`() {
        repeat(8) { srv.enqueue(sse(eventos(chama("$it", "list_dir", "{}")))) }
        assertThrows(AgenteParou::class.java) { sessao(Falsa()).roda("x") }
    }

    @Test fun `ChatGPT por WebSocket manda so o que e novo`() {
        val vieram = CopyOnWriteArrayList<JsonObject>()
        val respostas = ArrayDeque(listOf(eventos(chama("1", "list_dir", "{}"), id = "r1"), eventos(fala("um"), id = "r2"), eventos(fala("dois"), id = "r3")))
        srv.enqueue(MockResponse.Builder().webSocketUpgrade(object : WebSocketListener() {
            override fun onMessage(webSocket: WebSocket, text: String) { vieram += j(text); respostas.removeFirst().forEach { webSocket.send(it) } }
        }).build())
        val p = ChatGpt(http, srv.url("/").toString().trimEnd('/')) { "tok" }
        val s = Sessao("s2", Projeto(raiz, pasta.root.resolve("saidas")), null, Falsa()) { p }
        val m = Modelo("gpt-6.3-astra", 100_000, listOf("medium"), "medium")
        s.roda("a", m); s.roda("b", m)
        assertEquals(listOf(null, "r1", "r2"), vieram.map { it.texto("previous_response_id") })
        assertEquals(listOf(4, 1, 1), vieram.map { it.getValue("input").jsonArray.size })
        assertEquals("Bearer tok", srv.takeRequest().headers["authorization"]); assertEquals("nada de nova conexão", 1, srv.requestCount)
        p.fecha()
    }

    @Test fun `ChatGPT sem WebSocket segue por HTTP, renovando o acesso`() {
        val pediu = mutableListOf<String?>()
        srv.dispatcher = object : Dispatcher() {
            override fun dispatch(request: RecordedRequest) = when { request.headers["upgrade"] != null -> MockResponse(code = 403); request.headers["authorization"] == "Bearer velho" -> MockResponse(code = 401); else -> sse(eventos(fala("ok"))) }
        }
        val p = ChatGpt(http, srv.url("/").toString().trimEnd('/')) { r -> synchronized(pediu) { pediu += r }; if (r == null) "velho" else "novo" }
        val s = Sessao("s3", Projeto(raiz, pasta.root.resolve("saidas")), null, Falsa()) { p }
        s.roda("a", Modelo("gpt-6-sol", 100_000))
        assertEquals("ok", s.historico.lista().last().texto); assertEquals("velho", pediu.last())
    }

    @Test fun `login do ChatGPT confere tudo e renova uma vez so`() = runBlocking {
        val par = KeyPairGenerator.getInstance("RSA").apply { initialize(2048) }.generateKeyPair()
        val b = Base64.getUrlEncoder().withoutPadding(); fun e(t: String) = b.encodeToString(t.encodeToByteArray())
        val base = srv.url("/").toString().trimEnd('/')
        var nonce = ""; var trocas = 0
        srv.dispatcher = object : Dispatcher() {
            override fun dispatch(request: RecordedRequest): MockResponse = if (request.url.encodedPath.endsWith("jwks.json")) {
                val k = par.public as RSAPublicKey
                MockResponse(body = """{"keys":[{"kty":"RSA","kid":"k","n":"${b.encodeToString(k.modulus.toByteArray())}","e":"${b.encodeToString(k.publicExponent.toByteArray())}"}]}""")
            } else {
                trocas++
                val corpo = e("""{"alg":"RS256","kid":"k"}""") + "." + e("""{"iss":"$base","aud":"cli","sub":"u","email":"a@b.c","nonce":"$nonce","exp":${System.currentTimeMillis() / 1000 + 600}}""")
                val assinatura = Signature.getInstance("SHA256withRSA").run { initSign(par.private); update(corpo.encodeToByteArray()); b.encodeToString(sign()) }
                MockResponse(body = """{"access_token":"t$trocas","refresh_token":"r$trocas","expires_in":3600,"scope":"openid chatgpt.tokens.use.direct","id_token":"$corpo.$assinatura"}""")
            }
        }
        val mapa = java.util.concurrent.ConcurrentHashMap<String, String>()
        val guarda = object : Guarda { override fun le(nome: String) = mapa[nome]; override fun grava(nome: String, valor: String?) { if (valor == null) mapa.remove(nome) else mapa[nome] = valor } }
        val conta = ContaChatGpt(guarda, http, base)
        val email = withTimeout(10_000) { conta.entra("Pronto") { url ->
            val u = url.toHttpUrl(); nonce = u.queryParameter("nonce")!!
            val volta = u.queryParameter("redirect_uri")!!.toHttpUrl()
            launch(Dispatchers.IO) {
                fun abre(state: String) = http.newCall(Request.Builder().url(volta.newBuilder().addQueryParameter("code", "c").addQueryParameter("client_id", "cli").addQueryParameter("state", state).build()).build()).execute().use { it.code }
                assertEquals(404, abre("de outro app")); assertEquals(200, abre(u.queryParameter("state")!!))
            }
        } }
        assertEquals("a@b.c", email); assertEquals("t1", conta.token())
        assertEquals(setOf("t2"), withContext(Dispatchers.IO) { List(5) { async { conta.token("t1") } }.awaitAll().toSet() })
        assertEquals("cinco pedidos, uma renovação", 2, trocas)
        assertThrows(IOException::class.java) { conta.confereIdToken(e("""{"alg":"none","kid":"k"}""") + "." + e("{}") + ".", "cli", "n", emptyList()) }
        Unit
    }

    @Test fun `conversa grande nao fica mais cara a cada passo`() {
        val h = Historico(null)
        repeat(3000) { h.guarda(Item(j(chama("$it", "shell", """{"command":"ls $it"}"""))), Item(j("""{"type":"function_call_output","call_id":"$it","output":"${"x".repeat(1500)}"}"""))) }
        val t = Tradutor(modelo); val primeira = measureNanoTime { t.traduz(h.lista()) }
        h.guarda(Item.mensagem("user", "mais")); val seguinte = measureNanoTime { t.traduz(h.lista()) }
        println("preparar 6 mil itens: ${primeira / 1_000_000} ms; o passo seguinte: ${seguinte / 1000} µs")
        assertTrue(seguinte < primeira / 10)
    }
}
