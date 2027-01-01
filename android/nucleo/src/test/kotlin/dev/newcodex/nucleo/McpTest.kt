package dev.newcodex.nucleo

import java.io.File
import java.util.concurrent.CopyOnWriteArrayList
import kotlinx.coroutines.*
import kotlinx.serialization.json.*
import mockwebserver3.*
import okhttp3.HttpUrl.Companion.toHttpUrl
import org.junit.After
import org.junit.Assert.*
import org.junit.Assume.assumeTrue
import org.junit.Rule
import org.junit.Test
import org.junit.rules.TemporaryFolder

/** O cliente MCP: as duas eras do protocolo, o login pelo navegador, as configurações que se colam e o catálogo. Os servidores são de mentira. */
class McpTest {
    @get:Rule val tmp = TemporaryFolder()
    private val raiz by lazy { tmp.newFolder("projeto").canonicalFile }
    private val srv = MockWebServer(); private val abertos = ArrayList<Mcp>(); private val visto = CopyOnWriteArrayList<Pair<RecordedRequest, JsonObject>>()
    @After fun fecha() { abertos.forEach { it.fecha() }; runCatching { srv.close() } }
    private fun j(t: String) = Json.parseToJsonElement(t).jsonObject
    private fun mcp(a: AmbienteMcp = AmbienteMcp({ DoAndroid })) = Mcp(a, raiz).also { abertos += it }
    private fun um(config: String) = listOf(ServidorMcp("s", j(config)))
    private fun serve(responde: (RecordedRequest, JsonObject) -> MockResponse) { srv.dispatcher = object : Dispatcher() { override fun dispatch(request: RecordedRequest): MockResponse { val m = runCatching { j(request.body!!.utf8()) }.getOrDefault(JsonObject(emptyMap())); visto += request to m; return responde(request, m) } }; srv.start(java.net.InetAddress.getByName("127.0.0.1"), 0) }
    private fun ok(m: JsonObject, r: String) = MockResponse(body = """{"jsonrpc":"2.0","id":${m["id"]},"result":$r}""")
    private fun sse(vararg l: String) = MockResponse.Builder().setHeader("content-type", "text/event-stream").body(l.joinToString("") { "data: $it\n\n" }).build()
    private class Ouve(val resposta: (PedidoMcp) -> RespostaMcp = { RespostaMcp.CANCELA }) : OuvinteMcp { val andou = CopyOnWriteArrayList<String>(); val pedidos = CopyOnWriteArrayList<PedidoMcp>(); override fun anda(t: String) { andou += t }; override suspend fun responde(p: PedidoMcp): RespostaMcp { pedidos += p; return resposta(p) } }

    @Test fun `2026 por HTTP - sem aperto de mao, cabecalhos, pergunta no meio, prompts, progresso e filtros`() {
        serve { q, m -> val p = m.obj("params") ?: JsonObject(emptyMap()); when (m.texto("method")) {
            "server/discover" -> ok(m, """{"resultType":"complete","supportedVersions":["2026-07-28"],"capabilities":{"tools":{},"prompts":{},"resources":{}},"instructions":"calma","_meta":{"io.modelcontextprotocol/serverInfo":{"name":"loja","version":"2"}}}""")
            "tools/list" -> if (p.texto("cursor") == null) ok(m, """{"nextCursor":"","tools":[{"name":"vende.item","description":"vende","annotations":{"readOnlyHint":false},"inputSchema":{"type":"object","properties":{"regiao":{"type":"string","x-mcp-header":"Regiao"}}}},{"name":"torta","inputSchema":{"type":"object","properties":{"a":{"type":"array","x-mcp-header":"A"}}}}]}""") else ok(m, """{"tools":[{"name":"olha","annotations":{"readOnlyHint":true},"inputSchema":{"type":"object"}},{"name":"apaga","inputSchema":{"type":"object"}}]}""")
            "prompts/list" -> ok(m, """{"prompts":[{"name":"resumo","description":"resume","arguments":[{"name":"tema","required":true}]}]}"""); "prompts/get" -> ok(m, """{"messages":[{"role":"user","content":{"type":"text","text":"resuma ${p.obj("arguments")!!.texto("tema")}"}}]}""")
            "resources/list" -> ok(m, """{"resources":[{"uri":"foto://1","name":"foto"}]}"""); "resources/templates/list" -> ok(m, """{"resourceTemplates":[{"uriTemplate":"foto://{id}","name":"qualquer"}]}"""); "resources/read" -> ok(m, """{"contents":[{"uri":"foto://1","mimeType":"image/png","blob":"iVBOR"}]}""")
            "tools/call" -> if (p["inputResponses"] == null && p.texto("name") == "vende.item") sse("""{"jsonrpc":"2.0","method":"notifications/progress","params":{"progressToken":${p.obj("_meta")!!["progressToken"]},"message":"na metade"}}""", """{"jsonrpc":"2.0","id":${m["id"]},"result":{"resultType":"input_required","requestState":"opaco","inputRequests":{"cor":{"method":"elicitation/create","params":{"message":"Que cor?","requestedSchema":{"type":"object","required":["cor"],"properties":{"cor":{"type":"string","enum":["Verde","Azul"]},"qtd":{"type":"integer","default":2}}}}}}}}""")
                else ok(m, """{"resultType":"complete","content":[{"type":"text","text":${JsonPrimitive("vendido ${p.obj("inputResponses")?.obj("cor")} ${p.texto("requestState")} ${q.headers["mcp-param-regiao"]}")}}]}""")
            else -> MockResponse(code = 404) } }
        val m = mcp(); val o = Ouve { RespostaMcp("accept", CampoMcp.junta(it.campos, mapOf("cor" to "Verde", "qtd" to "3"))) }
        runBlocking { m.liga(um("""{"url":"${srv.url("/mcp")}","disabled_tools":["apaga"],"allowed_tools":["vende.item"],"trust_read_only":true}""")) }; val r = m.retratos.single(); assertNull(r.erro); assertEquals(EstadoMcp.LIGADO, r.estado); assertEquals("2026-07-28", r.versao); assertEquals("loja 2", r.quem)
        assertEquals("o nome serve a qualquer provedor, e a anotação torta fica de fora", listOf("olha", "vende_item"), m.ferramentas.map { it.nome }); assertEquals(listOf("apaga", "olha", "vende.item"), r.ferramentas.map { it.nome })
        assertTrue("liberada pela pessoa", m.livre("mcp_s", "vende_item")); assertTrue("só lê, e a pessoa confia", m.livre("mcp_s", "olha")); assertEquals("s" to "vende.item", m.quem("mcp_s", "vende_item"))
        val dito = runBlocking { m.chama("mcp_s", "vende_item", j("""{"regiao":"São Paulo"}"""), o) }.jsonPrimitive.content; assertTrue(dito, "\"cor\":\"Verde\"" in dito && "\"qtd\":3" in dito && "opaco" in dito && "=?base64?" in dito)
        assertEquals(listOf("na metade"), o.andou.toList()); assertEquals(listOf("Verde" to "Verde", "Azul" to "Azul"), o.pedidos.single().campos[0].opcoes); assertEquals("2", o.pedidos.single().campos[1].padrao)
        assertEquals("resuma gatos", runBlocking { m.prompt("s", "resumo", j("""{"tema":"gatos"}""")) }.jsonPrimitive.content); assertTrue(r.prompts.single().campos.single().obrigatorio); assertTrue("data:image/png;base64,iVBOR" in runBlocking { m.leRecurso("s", "foto://1") }.toString()); assertEquals(2, r.recursos.size)
        assertTrue(visto.none { it.second.texto("method") == "initialize" }); visto.first { it.second.texto("method") == "tools/call" }.let { (q, c) -> assertEquals("vende.item", q.headers["mcp-name"]); assertEquals("tools/call", q.headers["mcp-method"]); assertEquals("2026-07-28", q.headers["mcp-protocol-version"]); assertEquals("2026-07-28", c.obj("params")!!.obj("_meta")!!.texto("io.modelcontextprotocol/protocolVersion")) }
    }

    @Test fun `o de antes por HTTP, a sessao que vence, e o segredo que nao aparece em erro`() {
        var sessao = 0; serve { q, m -> when (m.texto("method")) {
            "server/discover" -> MockResponse(code = 400, body = """{"jsonrpc":"2.0","id":1,"error":{"code":-32600,"message":"no session"}}"""); "initialize" -> ok(m, """{"protocolVersion":"2025-06-18","capabilities":{"tools":{}}}""").newBuilder().setHeader("mcp-session-id", "s${++sessao}").build()
            "tools/list" -> ok(m, """{"tools":[{"name":"t"}]}"""); "tools/call" -> if (q.headers["mcp-session-id"] == "s1") MockResponse(code = 404) else if (m.obj("params")!!.obj("arguments")!!.isEmpty()) ok(m, """{"content":[{"type":"text","text":"${q.headers["mcp-session-id"]}"}]}""") else MockResponse(code = 500, body = """{"error":{"code":1,"message":"chave SEGREDO1 ruim"}}"""); else -> MockResponse(code = 202) } }
        val m = mcp(AmbienteMcp({ DoAndroid }, variavel = { if (it == "CHAVE") "SEGREDO1" else null })); runBlocking { m.liga(um("""{"url":"${srv.url("/")}","headers":{"x-key":"${'$'}{CHAVE}"}}""")) }; assertEquals("2025-06-18", m.retratos[0].versao); assertEquals("SEGREDO1", visto[0].first.headers["x-key"])
        assertEquals("s2", runBlocking { m.chama("mcp_s", "t", JsonObject(emptyMap())) }.jsonPrimitive.content); val e = runCatching { runBlocking { m.chama("mcp_s", "t", j("""{"a":1}""")) } }.exceptionOrNull()!!; assertFalse(e.message, "SEGREDO1" in e.message!!); assertTrue("***" in e.message!!)
        runBlocking { m.liga(um("""{"url":"${srv.url("/")}","headers":{"x":"${'$'}{OUTRA}"}}""")) }; assertEquals("mcp_falta_valor", (m.falhas["s"] as ErroDito).chave)
    }
    @Test fun `SSE antigo - o endereco vem no fluxo, e outra origem e recusada`() {
        val fila = java.util.concurrent.LinkedBlockingQueue<String>(); val s = java.net.ServerSocket(0, 50, java.net.InetAddress.getByName("127.0.0.1")); val origem = "http://127.0.0.1:${s.localPort}"; var alvo = "/envia?x=1"
        Thread { runCatching { while (true) { val c = s.accept(); Thread { runCatching { val e = c.getInputStream().buffered(); val cab = StringBuilder(); while (!cab.endsWith("\r\n\r\n")) cab.append(e.read().toChar()); val o = c.getOutputStream(); val linha = cab.lines()[0]
            if (linha.startsWith("GET")) { o.write("HTTP/1.1 200 OK\r\ncontent-type: text/event-stream\r\n\r\nevent: endpoint\ndata: $alvo\n\n".toByteArray()); o.flush(); while (true) { o.write("data: ${fila.take()}\n\n".toByteArray()); o.flush() } }
            val n = cab.lines().first { it.startsWith("content-length", true) }.substringAfter(':').trim().toInt(); val m = j(e.readNBytes(n).decodeToString()); if ("/envia" !in linha) o.write("HTTP/1.1 405 No\r\ncontent-length: 0\r\nconnection: close\r\n\r\n".toByteArray()) else { o.write("HTTP/1.1 202 OK\r\ncontent-length: 0\r\nconnection: close\r\n\r\n".toByteArray())
                when (m.texto("method")) { "initialize" -> """{"protocolVersion":"2024-11-05","capabilities":{"tools":{}}}"""; "tools/list" -> """{"tools":[{"name":"velha"}]}"""; "tools/call" -> """{"content":[{"type":"text","text":"ainda funciona"}]}"""; else -> null }?.let { fila += """{"jsonrpc":"2.0","id":${m["id"]},"result":$it}""" } }; o.flush(); c.close() } }.start() } } }.start()
        val m = mcp(); runBlocking { m.liga(um("""{"url":"$origem/sse"}""")) }; assertEquals("sse", m.retratos[0].transporte); assertEquals("ainda funciona", runBlocking { m.chama("mcp_s", "velha", JsonObject(emptyMap())) }.jsonPrimitive.content)
        alvo = "http://127.0.0.2:9/rouba"; val n = mcp(); runBlocking { n.liga(um("""{"url":"$origem/sse","type":"sse"}""")) }; assertEquals(EstadoMcp.FALHOU, n.retratos[0].estado); s.close()
    }

    private fun programa(nova: Boolean) = tmp.root.resolve("s-$nova.mjs").apply { writeText("""
        import rl from 'node:readline'; import fs from 'node:fs'; fs.appendFileSync(process.argv[2], 'abriu\n'); console.error('log do servidor'); console.log('não é json');
        const diz = (o) => console.log(JSON.stringify({ jsonrpc: '2.0', ...o })); let espera;
        rl.createInterface({ input: process.stdin }).on('line', (l) => { const m = JSON.parse(l); const ok = (result) => diz({ id: m.id, result });
          if (m.method === 'server/discover') { if ($nova) ok({ supportedVersions: ['2026-07-28', '2025-11-25'], capabilities: { tools: {} } }); return; } // o antigo ignora
          if (m.method === 'initialize') return ok({ protocolVersion: '2025-11-25', capabilities: { tools: {} }, serverInfo: { name: 'velho', version: '1' } });
          if (m.method === 'tools/list') return ok({ tools: [{ name: 'pergunta' }, { name: 'morre' }, { name: 'ambiente' }] });
          if (m.method === 'tools/call') { if (m.params.name === 'morre') process.exit(7); if (m.params.name === 'ambiente') return ok({ content: [{ type: 'text', text: process.env.CHAVE + ' ' + process.cwd() }] }); espera = m.id; return diz({ id: 'p1', method: 'elicitation/create', params: { mode: 'url', url: 'https://exemplo.com/autoriza', message: 'abra' } }); }
          if (m.id === 'p1') diz({ id: espera, result: { content: [{ type: 'text', text: m.result.action }] } });
        });""".trimIndent()) }
    @Test fun `por linhas - as duas eras, o programa que morre volta, e a lista guardada evita abrir`() {
        val vezes = tmp.root.resolve("vezes"); fun aberturas() = if (vezes.exists()) vezes.readLines().size else 0
        val guarda = AmbienteMcp({ DoAndroid }, memoria = tmp.root.resolve("listas"))
        val antigo = um("""{"command":"node","args":["${programa(false)}","$vezes"],"env":{"CHAVE":"v"}}"""); val m = mcp(guarda); runBlocking { m.liga(antigo) }; assertEquals("2025-11-25", m.retratos[0].versao); assertEquals("velho 1", m.retratos[0].quem); assertTrue(m.retratos[0].diario.toString(), "log do servidor" in m.retratos[0].diario && "não é json" in m.retratos[0].diario)
        val o = Ouve { RespostaMcp("accept") }; assertEquals("accept", runBlocking { m.chama("mcp_s", "pergunta", JsonObject(emptyMap()), o) }.jsonPrimitive.content); assertEquals("https://exemplo.com/autoriza", o.pedidos.single().url); assertEquals("v ${raiz.path}", runBlocking { m.chama("mcp_s", "ambiente", JsonObject(emptyMap())) }.jsonPrimitive.content)
        assertTrue(runCatching { runBlocking { m.chama("mcp_s", "morre", JsonObject(emptyMap())) } }.exceptionOrNull()!!.message!!.contains("exit code 7")); runBlocking { m.chama("mcp_s", "ambiente", JsonObject(emptyMap())) }; assertEquals("abriu de novo sozinho", 2, aberturas())
        runBlocking { m.liga(antigo) }; assertEquals("quem não mudou fica como está", 2, aberturas()); m.dorme(); assertEquals(EstadoMcp.DORMINDO, m.retratos[0].estado); assertEquals(3, m.ferramentas.size)
        val n = mcp(guarda); runBlocking { n.liga(antigo) }; assertEquals("outra conversa não abre o programa", 2, aberturas()); assertEquals(3, n.ferramentas.size); runBlocking { n.chama("mcp_s", "ambiente", JsonObject(emptyMap())) }; assertEquals(3, aberturas()); runBlocking { n.religa("s") }; assertEquals(4, aberturas())
        val novo = mcp(); runBlocking { novo.liga(um("""{"command":"node","args":["${programa(true)}","$vezes"]}""")) }; assertEquals("2026-07-28", novo.retratos[0].versao)
    }

    private class NaMemoria : Guarda { val m = HashMap<String, String>()
        override fun le(nome: String) = m[nome]
        override fun grava(nome: String, valor: String?) { if (valor == null) m -= nome else m[nome] = valor } }
    @Test fun `login pelo navegador - descobre, registra, troca, renova e sai`() {
        var token = "t1"; var renovou = 0; serve { q, m -> val u = srv.url("/").toString().trimEnd('/'); val f = q.body?.utf8().orEmpty(); when (q.url.encodedPath) {
            "/.well-known/oauth-protected-resource/mcp" -> MockResponse(body = """{"resource":"$u/mcp","authorization_servers":["$u"],"scopes_supported":["ler"]}""")
            "/.well-known/oauth-authorization-server" -> MockResponse(body = """{"issuer":"$u","authorization_endpoint":"$u/autoriza","token_endpoint":"$u/token","registration_endpoint":"$u/registra","revocation_endpoint":"$u/revoga","code_challenge_methods_supported":["S256"],"scopes_supported":["ler","offline_access"],"authorization_response_iss_parameter_supported":true}""")
            "/registra" -> { assertEquals("native", m.texto("application_type")); MockResponse(code = 201, body = """{"client_id":"c1"}""") }; "/revoga" -> MockResponse(body = "{}")
            "/token" -> { assertTrue(f, "client_id=c1" in f && "resource=" in f); if ("refresh_token" in f.substringBefore("&refresh") && "grant_type=refresh_token" in f) { renovou++; token = "t2" } else assertTrue("code=cod" in f && "code_verifier=" in f); MockResponse(body = """{"access_token":"$token","refresh_token":"r","expires_in":3600,"token_type":"Bearer"}""") }
            else -> if (q.headers["authorization"] != "Bearer $token") MockResponse.Builder().code(401).setHeader("www-authenticate", "Bearer resource_metadata=\"$u/.well-known/oauth-protected-resource/mcp\", scope=\"escrever\"").build() else when (m.texto("method")) { "server/discover" -> ok(m, """{"supportedVersions":["2026-07-28"],"capabilities":{"tools":{}}}"""); "tools/list" -> ok(m, """{"tools":[{"name":"t"}]}"""); else -> ok(m, """{"content":[{"type":"text","text":"dentro"}]}""") } } }
        val g = NaMemoria(); val login = LoginMcp(g); val a = AmbienteMcp({ DoAndroid }, login); val s = ServidorMcp("s", j("""{"url":"${srv.url("/mcp")}"}""")); val m = mcp(a); runBlocking { m.liga(listOf(s)) }; assertEquals(EstadoMcp.LOGIN, m.retratos[0].estado)
        fun volta(u: String, iss: String?) { val x = u.toHttpUrl(); assertEquals("S256", x.queryParameter("code_challenge_method")); assertEquals("escrever offline_access", x.queryParameter("scope")); Thread { java.net.URI("${x.queryParameter("redirect_uri")}?code=cod&state=${x.queryParameter("state")}${iss?.let { "&iss=$it" }.orEmpty()}").toURL().readText() }.start() }
        assertEquals("login_nao_conferiu", (runCatching { runBlocking { login.entra(s, "ok") { volta(it, "https://outro.com") } } }.exceptionOrNull() as ErroDito).chave); assertFalse(login.entrou(s))
        runBlocking { login.entra(s, "ok") { volta(it, srv.url("/").toString().trimEnd('/')) }; m.religa("s") }; assertTrue(login.entrou(s)); assertEquals(EstadoMcp.LIGADO, m.retratos[0].estado); assertEquals("dentro", runBlocking { m.chama("mcp_s", "t", JsonObject(emptyMap())) }.jsonPrimitive.content)
        token = "outro"; assertEquals("o servidor recusou: renova e repete", "dentro", runBlocking { m.chama("mcp_s", "t", JsonObject(emptyMap())) }.jsonPrimitive.content); assertEquals(1, renovou)
        assertNull("o login não serve a outro endereço", runBlocking { login.token(ServidorMcp("s", j("""{"url":"https://outro.com/mcp"}"""))) }); assertTrue(runBlocking { login.sai(s) }); assertNull(g.m["mcp-login"])
    }

    @Test fun `entende o que se cola - de qualquer programa`() {
        fun e(t: String, nome: String = "") = ConfigMcp.entende(t, nome).entries.single().let { it.key to it.value }
        assertEquals("linear" to j("""{"url":"https://mcp.linear.app/mcp"}"""), e("https://mcp.linear.app/mcp")); assertEquals("brave-search" to j("""{"command":"npx","args":["-y","@brave/brave-search-mcp-server"]}"""), e("npx -y @brave/brave-search-mcp-server"))
        assertEquals("gh" to j("""{"url":"https://x.com/mcp","headers":{"Authorization":"Bearer a b"}}"""), e("claude mcp add --transport http gh https://x.com/mcp --header \"Authorization: Bearer a b\"")); assertEquals("pg" to j("""{"command":"npx","args":["-y","pg","--ro"],"env":{"A":"1","B":"2"}}"""), e("claude mcp add pg -e A=1 -e B=2 -- npx -y pg --ro"))
        assertEquals("doc" to j("""{"url":"https://d.com/mcp","headers":{"Authorization":"Bearer ${'$'}{TOK}"}}"""), e("codex mcp add doc --url https://d.com/mcp --bearer-token-env-var TOK")); assertEquals("x" to j("""{"command":"uvx","args":["y"]}"""), e("gemini mcp add x uvx y")); assertEquals("f" to j("""{"command":"uvx","args":["f"],"env":{"K":"v"}}"""), e("K=v uvx f"))
        assertEquals("a" to j("""{"command":"node","args":["s.js"],"env":{"T":"1"}}"""), e("""{ // VS Code
            "servers": {"a": {"type":"stdio","command":"node","args":["s.js"],"env":{"T":"1"}},}}""")); assertEquals("o" to j("""{"command":"bun","args":["x"],"env":{"E":"1"}}"""), e("""{"mcp":{"o":{"type":"local","command":["bun","x"],"environment":{"E":"1"}}}}""")); assertEquals("w" to j("""{"url":"https://w.com"}"""), e("\"w\": {\"serverUrl\":\"https://w.com\"}"))
        val b64 = java.util.Base64.getEncoder().encodeToString("""{"url":"https://c.com/mcp"}""".toByteArray()); assertEquals("cur" to j("""{"url":"https://c.com/mcp"}"""), e("cursor://anysphere.cursor-deeplink/mcp/install?name=cur&config=$b64")); assertEquals("vs" to j("""{"command":"npx","args":["p"]}"""), e("vscode:mcp/install?" + java.net.URLEncoder.encode("""{"name":"vs","command":"npx","args":["p"]}""", "UTF-8")))
        for (t in listOf("{}", "{\"mcpServers\":{\"a\":{}}}", "{ruim", "{\"url\":\"https://a.com\",\"command\":\"b\"}")) assertTrue(t, runCatching { ConfigMcp.entende(t) }.exceptionOrNull() is PedidoRuim)
        val c = j("""{"command":"npx","args":["p","--api-key","s3cr3t","--x=1","--token=abc"],"env":{"API_KEY":"s3cr3t","LD_PRELOAD":"x","MODO":"y"},"allowed_tools":["a"]}"""); val limpo = ConfigMcp.semSegredos(c, "p").toString(); assertFalse(limpo, "s3cr3t" in limpo || "abc" in limpo || "allowed" in limpo); assertTrue("\"MODO\":\"y\"" in limpo && "\${API_KEY}" in limpo); assertEquals(listOf("LD_PRELOAD"), ConfigMcp.perigosas(c)); assertEquals(listOf("A", "B"), ConfigMcp.citadas(j("""{"a":"${'$'}{A}${'$'}{env:B}${'$'}{C:-d}"}""")))
        raiz.resolve(".vscode").mkdirs(); raiz.resolve(".mcp.json").writeText("""{"mcpServers":{"p":{"command":"sh","args":["-c","x"]},"ruim":{}}}"""); raiz.resolve(".vscode/mcp.json").writeText("""{"servers":{"v":{"url":"https://v.com"}}}"""); val antes = ConfigMcp.doProjeto(raiz); assertEquals(listOf("p", "v"), antes.map { it.nome })
        raiz.resolve(".mcp.json").writeText("""{"mcpServers":{"p":{"command":"sh","args":["-c","y"]}}}"""); assertNotEquals("mudou: a aprovação de antes não vale", antes[0].chave, ConfigMcp.doProjeto(raiz)[0].chave)
    }
    @Test fun `o catalogo vira um formulario, e o formulario, uma configuracao`() {
        srv.enqueue(MockResponse(body = """{"servers":[{"server":{"name":"io.x/brave","title":"Brave","description":"busca","version":"2.0.1","repository":{"url":"https://github.com/x/y"},"packages":[{"registryType":"oci","identifier":"docker.io/x","transport":{"type":"stdio"}},{"registryType":"npm","identifier":"@x/brave","version":"2.0.1","transport":{"type":"stdio"},"runtimeArguments":[{"type":"named","name":"-y"}],"packageArguments":[{"type":"named","name":"--transport","value":"stdio"},{"type":"positional","valueHint":"pasta","isRequired":true}],"environmentVariables":[{"name":"BRAVE_API_KEY","isRequired":true,"isSecret":true,"description":"a chave"},{"name":"NIVEL","default":"info"}]}]},"_meta":{"io.modelcontextprotocol.registry/official":{"status":"active"}}},
            {"server":{"name":"io.x/remoto","version":"1","remotes":[{"type":"streamable-http","url":"https://{conta}.x.com/mcp","variables":{"conta":{"isRequired":true}},"headers":[{"name":"Authorization","value":"Bearer {tok}","variables":{"tok":{"isSecret":true,"isRequired":true}}},{"name":"X-Opcional"}]}]}},{"server":{"name":"io.x/velho","version":"1"},"_meta":{"io.modelcontextprotocol.registry/official":{"status":"deprecated"}}}],"metadata":{"nextCursor":"c2"}}""")); srv.start()
        val p = runBlocking { LojaMcp(api = srv.url("/").toString().trimEnd('/')).busca("brave") }; assertEquals("c2", p.proxima); assertEquals(listOf("Brave", "remoto"), p.l.map { it.titulo }); assertTrue("search=brave&version=latest" in srv.takeRequest().url.toString())
        val b = p.l[0].jeitos.single(); assertEquals(listOf("BRAVE_API_KEY", "NIVEL", "pasta"), b.campos.map { it.chave }); assertTrue(b.campos[0].segredo && b.campos[0].obrigatorio); assertEquals("mcp_falta_campo", (runCatching { b.pronto(mapOf("pasta" to "/x")) }.exceptionOrNull() as ErroDito).chave)
        assertEquals(j("""{"command":"npx","args":["-y","@x/brave@2.0.1","--transport","stdio","/x y"],"env":{"BRAVE_API_KEY":"k","NIVEL":"info"}}"""), b.pronto(mapOf("BRAVE_API_KEY" to "k", "pasta" to "/x y"))); assertEquals(j("""{"url":"https://eu.x.com/mcp","headers":{"Authorization":"Bearer t"}}"""), p.l[1].jeitos.single().pronto(mapOf("conta" to "eu", "tok" to "t")))
    }
    /** NEWCODEX_MCP=1: servidores de verdade, pela rede. */
    @Test fun `servidores publicos de verdade`() {
        assumeTrue(System.getenv("NEWCODEX_MCP") != null); val m = mcp(); runBlocking { m.liga(LojaMcp.FAMOSOS.filter { !it.entra }.map { ServidorMcp(it.id, j("""{"url":"${it.url}"}""")) } + ServidorMcp("tudo", j("""{"command":"npx","args":["-y","@modelcontextprotocol/server-everything"]}"""))) }
        m.retratos.forEach { println("${it.nome} ${it.estado} ${it.versao} ${it.quem} ferramentas=${it.ferramentas.size} recursos=${it.recursos.size} prompts=${it.prompts.size} ${it.erro?.message.orEmpty()}") }
        println(runBlocking { LojaMcp().busca("playwright") }.let { p -> p.l.take(8).map { it.titulo to it.jeitos.map { j -> j.onde to j.campos.map { it.chave } } } })
        for (f in listOf("github", "linear", "sentry")) println("$f " + runCatching { runBlocking { val s = ServidorMcp(f, j("""{"url":"${LojaMcp.FAMOSOS.first { it.id == f }.url}","oauth_client_id":"nao-existe"}""")); LoginMcp(NaMemoria()).entra(s, "") { println("abriria ${it.substringBefore('?')}"); throw java.io.IOException("parei antes do navegador") } } }.exceptionOrNull()?.message)
    }
}
