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
        val texto = StringBuffer(); val feitos = CopyOnWriteArrayList<String>(); val tentou = CopyOnWriteArrayList<String>(); val compactou = CopyOnWriteArrayList<Pair<Int, Int>>()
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
        srv.enqueue(sse(eventos(chama("6", "write_file", """{"path":"n","content":"x"}"""), chama("7", "shell", """{"command":"git push --force"}""")))); srv.enqueue(sse(eventos(fala("ok"))))
        s.roda("x"); assertEquals(listOf("7!"), pediu)
        pediu.clear(); s.permissao = Permissao.SEM_PERGUNTAS
        srv.enqueue(sse(eventos(chama("8", "shell", """{"command":"rm -rf nada"}""")))); srv.enqueue(sse(eventos(fala("ok"))))
        s.roda("x"); assertEquals(emptyList<String>(), pediu)
    }

    @Test fun `modo plano so le ate aprovar, e a pergunta volta respondida`() {
        srv.enqueue(sse(eventos(chama("1", "write_file", """{"path":"n","content":"x"}"""), chama("2", "ask_user", """{"questions":[{"question":"Cor?","options":[{"label":"Azul"},{"label":"Verde"}]}]}"""))))
        srv.enqueue(sse(eventos(chama("3", "present_plan", """{"plan":"fazer n"}"""))))
        srv.enqueue(sse(eventos(chama("4", "write_file", """{"path":"n","content":"x"}"""))))
        srv.enqueue(sse(eventos(fala("ok"))))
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

    @Test fun `exploradores leem ao mesmo tempo, e so leem`() {
        raiz.resolve("a.js").writeText("um")
        val base = srv.url("/").toString().trimEnd('/')
        srv.dispatcher = object : Dispatcher() {
            override fun dispatch(request: RecordedRequest): MockResponse {
                val o = j(request.body!!.utf8()); val entrada = o.getValue("input").toString()
                val nomes = o.getValue("tools").jsonArray.mapNotNull { it.jsonObject.texto("name") }
                return when {
                    "TAREFA" in entrada && "function_call_output" !in entrada -> { assertFalse("write_file" in nomes || "shell" in nomes); assertFalse("run_program" in entrada || "Use apply_patch" in entrada); sse(eventos(chama("e1", "read_file", """{"path":"a.js"}"""), chama("e2", "write_file", """{"path":"mau","content":"x"}"""))) }
                    "TAREFA" in entrada && "You are a subagent" in entrada -> { assertTrue("unknown tool" in entrada); sse(eventos(fala("achei " + if ("TAREFA1" in entrada) "1" else "2"))) }
                    "achei 1" in entrada -> sse(eventos(fala("fim")))
                    else -> sse(eventos(chama("x", "explore", """{"agents":[{"name":"um","task":"TAREFA1"},{"name":"dois","task":"TAREFA2"}]}""")))
                }
            }
        }
        val tela = Falsa { assertEquals("explore", it.nome); Resposta.Sim }
        val s = Sessao("s9", Projeto(raiz, pasta.root.resolve("saidas")), arquivo, tela, novoProvedor = { OpenRouter(http, base) { "k" } }) { p0 }.also { p0 = OpenRouter(http, base) { "k" } }
        s.roda("pesquise")
        assertEquals("## um\nachei 1\n\n## dois\nachei 2", s.historico.lista().first { it.tipo == "function_call_output" }.texto)
        assertEquals("fim", s.historico.lista().last().texto); assertFalse(raiz.resolve("mau").exists())
    }
    private lateinit var p0: Provedor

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
