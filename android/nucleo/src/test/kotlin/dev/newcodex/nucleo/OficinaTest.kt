package dev.newcodex.nucleo

import java.io.File
import java.util.concurrent.CopyOnWriteArrayList
import kotlinx.coroutines.*
import kotlinx.serialization.json.*
import org.junit.After
import org.junit.Assert.*
import org.junit.Rule
import org.junit.Test
import org.junit.rules.TemporaryFolder

/** As ferramentas do computador que rodam na oficina, e as portadas: um modelo de mentira as chama, e o resto é de verdade. */
class OficinaTest {
    @get:Rule val tmp = TemporaryFolder()
    @get:Rule val prazo: org.junit.rules.Timeout = org.junit.rules.Timeout.seconds(50)
    private val casa by lazy { tmp.newFolder("oficina") }
    private val aqui = object : Ambiente by DoAndroid { override fun oficina() = casa to casa.path }
    private val raiz by lazy { tmp.newFolder("projeto").canonicalFile }
    private val oficina by lazy { Oficina({ aqui }, raiz) }
    private val pediu = CopyOnWriteArrayList<String>(); private var resposta: (Acao) -> Resposta = { Resposta.Sim }
    private val vieram = CopyOnWriteArrayList<List<String>>()
    private val modelo = Modelo("x/y", 100_000)
    @After fun fecha() { oficina.fecha() }

    /** Cada passo é a lista de chamadas do modelo; no fim, "fim". */
    private inner class Roteiro(vararg val passos: List<Pair<String, String>>, val texto: String = "fim") : Provedor {
        var n = 0
        override suspend fun modelos() = listOf(modelo)
        override suspend fun pede(c: Chamada, evento: suspend (JsonObject) -> Unit) {
            vieram += Json.parseToJsonElement("[${c.ferramentas.openRouter}]").jsonArray.map { it.jsonObject.texto("name")!! }
            val p = passos.getOrNull(n++)
            suspend fun item(t: JsonObject) = evento(buildJsonObject { put("type", "response.output_item.done"); put("item", t) })
            if (p == null) { evento(buildJsonObject { put("type", "response.output_text.delta"); put("delta", texto) }); item(Item.mensagem("assistant", texto).json) }
            else p.forEachIndexed { i, (nome, a) -> item(c.ferramentas.comoChamada(nome, Json.parseToJsonElement(a).jsonObject, "c$n-$i")) }
            evento(buildJsonObject { put("type", "response.completed"); putJsonObject("response") { putJsonObject("usage") { put("total_tokens", 10) } } })
        }
    }
    private val aparelho = object : Aparelho { override val ambiente = aqui; override suspend fun desenha(raiz: File, a: Args) = byteArrayOf(1, 2) }
    private fun sessao(p: Provedor, outro: (Modelo) -> Provedor = { p }, arquivo: File? = null) = Sessao("s1", Projeto(raiz, tmp.root.resolve("saidas")), arquivo, object : Tela {
        override suspend fun aprova(a: Acao): Resposta { pediu += "${a.nome}${if (a.perigo) "!" else ""}"; return resposta(a) }
        override suspend fun senha(comando: String, linha: String): String { pediu += "senha: $linha"; return "abracadabra" }
    }, aparelho, novoProvedor = outro, oficina = oficina) { p }
    private fun Sessao.diz(t: String) = runBlocking { turno(JsonPrimitive(t), modelo) }
    private fun Sessao.saida(id: String) = historico.lista().first { it.tipo.endsWith("_output") && it.chamada == id }.texto
    private fun j(vararg p: Pair<String, String>) = JsonObject(p.associate { (k, v) -> k to JsonPrimitive(v) }.toMap()).toString()

    @Test fun `run_program chama as ferramentas com as permissoes de sempre`() {
        raiz.resolve("a.txt").writeText("um"); raiz.resolve("b.txt").writeText("dois")
        val codigo = """const l = await Promise.all(['a.txt','b.txt'].map((path) => tools.read_file({path}))); text(l.join('+'));
            await tools.write_file({path:'c.md', content: l.join('')}); try { await tools.shell({command:'rm -rf x'}); } catch (e) { text('negado: ' + e.message); } try { await tools.ask_user({}); } catch (e) { text(e.message); }"""
        resposta = { if (it.perigo) Resposta.Nao("isso não") else Resposta.Sim }
        val s = sessao(Roteiro(listOf("run_program" to j("code" to codigo)))); s.diz("faz")
        val r = s.saida("c1-0")
        assertTrue(r, "um+dois" in r && "isso não" in r && "ask_user cannot be called from a program" in r && "[files changed: c.md (changed)]" in r && "2 read_file" in r)
        assertEquals("umdois", raiz.resolve("c.md").readText()); assertEquals(listOf("write_file", "shell!"), pediu.toList())
        s.fotos.desfaz(); assertFalse(raiz.resolve("c.md").exists())
    }

    @Test fun `check com o codigo da CLI guarda, pergunta e diz o que o pedido quebrou`() = runBlocking {
        raiz.resolve("soma.js").writeText("module.exports = (a, b) => a - b;\n"); raiz.resolve("teste.js").writeText("if (require('./soma.js')(1, 2) !== 3) process.exit(1);\n")
        val disse = CopyOnWriteArrayList<String>(); val perguntou = CopyOnWriteArrayList<String>()
        val visor = object : Oficina.Mostra {
            override fun mostra(tom: String, texto: String) { disse += "$tom: $texto" }
            override suspend fun escolhe(e: Oficina.Escolha): Oficina.Escolhido { perguntou += "${e.titulo} ${e.varios} ${e.itens.map { it.first }}"; return Oficina.Escolhido(listOf(0)) }
        }
        suspend fun roda(arg: String) = oficina.comando(Oficina.Comando("check", arg, mapOf("soma.js" to "module.exports = (a, b) => a + b;\n".toByteArray()), "troque a soma", listOf("node teste.js")), visor)
        val casaDeAntes = raiz.resolve("soma.js").readText()
        assertNull(roda("remove node teste.js").pedido)
        assertNull(roda("pick").pedido); assertTrue(perguntou.toString(), perguntou.single().endsWith("true [node teste.js]")); assertTrue(disse.toString(), disse.any { "node teste.js" in it })
        val r = roda("")
        assertTrue(disse.toString(), "node teste.js" in r.pedido.orEmpty() && disse.any { it.startsWith("erro: ") }); assertFalse(r.auto)
        assertTrue(roda("auto on").auto); assertFalse(roda("auto off").auto); assertEquals(casaDeAntes, raiz.resolve("soma.js").readText())
    }

    @Test fun `verify le o ultimo pedido da conversa com outro olhar`() = runBlocking {
        val s = sessao(Roteiro(listOf("write_file" to j("path" to "a.js", "content" to "const a = 1;\n")), listOf("shell" to j("command" to "exit 3")), texto = "Tudo passou."))
        assertTrue(s.doPedido().itens.isEmpty())
        s.diz("faz"); val d = s.doPedido(); assertTrue(d.inteira && d.antes.none { it.papel == "user" } && d.itens.first().texto == "faz")
        val disse = CopyOnWriteArrayList<String>(); var leu = ""
        val visor = object : Oficina.Mostra {
            override fun mostra(tom: String, texto: String) { disse += "$tom: $texto" }
            override suspend fun escolhe(e: Oficina.Escolha) = Oficina.Escolhido(listOf(1))
            override suspend fun le(instrucoes: String, conteudo: String): Pair<String, Int> { leu = conteudo; return """[{"quote":"Tudo passou","verdict":"contradicted","record":"R2"}]""" to 7 }
        }
        val r = oficina.comando(Oficina.Comando("verify", "", mapOf("a.js" to null), "faz", conversa = "t${System.nanoTime()}", doPedido = d), visor)
        assertTrue(leu, "command: exit 3 -> exit code 3" in leu); assertTrue(disse.toString(), disse.any { "Tudo passou" in it }); assertTrue(r.pedido.orEmpty(), "Tudo passou" in r.pedido.orEmpty())
    }

    @Test fun `o modelo de decisao aprova o comum, e o texto escondido e contado aos dois`() {
        val srv = mockwebserver3.MockWebServer().apply { start() }; val disse = CopyOnWriteArrayList<String>()
        srv.enqueue(mockwebserver3.MockResponse.Builder().body("""{"answers":{"reversible":{"type":"noul","noul":0.97},"serves_task":{"type":"noul","noul":0.95}}}""").build())
        raiz.resolve("a.md").writeText("veja" + "oi".map { String(Character.toChars(0xE0000 + it.code)) }.joinToString(""))
        val conf = Conferente(oficina, { "pt" }, { true }, { false }, { Conferente.JUIZ }, srv.url("/").toString().trimEnd('/')) { "chave" }
        val p = Roteiro(listOf("shell" to j("command" to "node --version")), listOf("read_file" to j("path" to "a.md")))
        val s = Sessao("s1", Projeto(raiz, tmp.root.resolve("saidas")), null, object : Tela { override suspend fun aprova(a: Acao) = Resposta.Nao("não devia perguntar"); override fun recado(chave: String, args: List<String>) { disse += args } }, aparelho, oficina = oficina, extras = Extras(conferente = conf)) { p }
        s.diz("veja a versão")
        assertTrue(s.saida("c1-0"), "[exit code 0]" in s.saida("c1-0")); assertEquals("Bearer chave", srv.takeRequest().headers["authorization"]); srv.close()
        assertTrue(s.saida("c2-0"), "Unicode tag characters" in s.saida("c2-0")); assertTrue(disse.toString(), disse.any { "jev" in it } && disse.any { "letras de tag" in it })
    }

    @Test fun `antes de encerrar, o que o check auto achou volta uma vez ao agente`() {
        var vezes = 0
        val s = Sessao("s1", Projeto(raiz, tmp.root.resolve("saidas")), null, object : Tela { override suspend fun aprova(a: Acao) = Resposta.Sim; override suspend fun confereNoFim(): String { vezes++; return "Measured: quebrou" } }, aparelho) { Roteiro() }
        s.diz("faz"); assertEquals(1, vezes); assertEquals(1, s.historico.lista().count { it.papel == "developer" && it.texto == "Measured: quebrou" })
    }

    @Test fun `terminal responde a perguntas, e a senha e da pessoa`() {
        val s = sessao(Roteiro(
            listOf("terminal" to j("action" to "start", "command" to "printf 'nome? '; read n; echo \"oi \$n\"", "wait_for" to "nome?")), listOf("terminal" to """{"action":"send","id":"c1","text":"ana\n","wait_for":"oi ana"}"""),
            listOf("terminal" to j("action" to "start", "command" to "python3 -c 'import getpass; print(len(getpass.getpass()))'", "wait_for" to "11")), listOf("terminal" to j("action" to "start", "command" to "sh")), listOf("terminal" to """{"action":"send","id":"c3","text":"rm -rf nada\n"}""")))
        s.diz("faz")
        assertTrue(s.saida("c1-0"), "nome?" in s.saida("c1-0")); assertTrue(s.saida("c2-0"), "oi ana" in s.saida("c2-0"))
        assertTrue(s.saida("c3-0"), "11" in s.saida("c3-0") && "abracadabra" !in s.historico.lista().joinToString { it.cru }); assertTrue(pediu.any { it.startsWith("senha: Password") })
        assertEquals("terminal!", pediu.last())
    }

    @Test fun `debug mostra valores, e code diz o que falta`() {
        raiz.resolve("a.js").writeText("function soma(a, b) {\n  const c = a + b;\n  return c;\n}\nconsole.log(soma(1, 2));\n")
        val s = sessao(Roteiro(listOf("debug" to """{"command":"node a.js","breakpoints":[{"file":"a.js","line":3,"log":["c","a"]}]}"""), listOf("code" to j("action" to "symbols", "path" to "a.js"))))
        s.diz("faz"); assertTrue(s.saida("c1-0"), "3 | 1" in s.saida("c1-0")); assertTrue(s.saida("c2-0"), "language server" in s.saida("c2-0")); assertEquals(listOf("debug"), pediu.toList())
    }

    @Test fun `run_before roda no codigo de antes, sem tocar no projeto nem nas dependencias`() {
        raiz.resolve("a.txt").writeText("antes"); raiz.resolve("node_modules/x").mkdirs(); raiz.resolve("node_modules/x/i.js").writeText("dep")
        val s = sessao(Roteiro(listOf("write_file" to j("path" to "novo.txt", "content" to "n"), "edit_file" to j("path" to "a.txt", "old_text" to "antes", "new_text" to "depois")),
            listOf("run_before" to j("command" to "cat a.txt node_modules/x/i.js; ls; echo sujo > a.txt")), listOf("run_before" to """{"command":"cat novo.txt; exit 3","with":["novo.txt"]}"""), listOf("run_before" to j("command" to "ls $raiz"))))
        s.diz("faz")
        val r = s.saida("c2-0"); assertTrue(r, "antes" in r && "dep" in r && "novo.txt" !in r && "[exit code 0]" in r)
        assertTrue(s.saida("c3-0"), s.saida("c3-0").endsWith("n\n[exit code 3]")); assertTrue("not run" in s.saida("c4-0"))
        assertEquals("depois", raiz.resolve("a.txt").readText()); assertEquals("dep", raiz.resolve("node_modules/x/i.js").readText())
        assertTrue(tmp.root.resolve("saidas").listFiles()!!.none { it.name.startsWith("antes-") })
    }

    @Test fun `search_sessions acha e le conversas antigas, e so as outras`() {
        val pasta = tmp.newFolder("conversas"); fun conversa(n: String, vararg i: Item) = pasta.resolve("$n.jsonl").writeText(i.joinToString("") { it.cru + "\n" })
        conversa("velha", Item.mensagem("user", "conserte o Login com ação"), Item.mensagem("assistant", "o login falhava pelo fuso horário")); conversa("outra", Item.mensagem("user", "mude a cor"))
        val s = sessao(Roteiro(listOf("search_sessions" to j("query" to "acao fuso")), listOf("search_sessions" to """{"id":"velha","around":1}"""), listOf("search_sessions" to "{}")), arquivo = pasta.resolve("s1.jsonl"))
        s.diz("lembra?"); assertTrue(s.saida("c1-0"), "1 earlier conversations match" in s.saida("c1-0") && "id velha" in s.saida("c1-0")); assertTrue("[1] AGENT: o login falhava" in s.saida("c2-0")); assertTrue(s.saida("c3-0").let { "mude a cor" in it && "lembra?" !in it })
    }

    @Test fun `o conselheiro recebe os fatos e so aparece quando escolhido`() {
        raiz.resolve("a.txt").writeText("um\n"); val sozinho = sessao(Roteiro()); sozinho.diz("oi"); assertFalse("ask_advisor" in vieram.last())
        var pacote = ""
        val s = sessao(Roteiro(listOf("edit_file" to j("path" to "a.txt", "old_text" to "um", "new_text" to "dois")), listOf("ask_advisor" to """{"question":"está certo?","files":["a.txt"]}""")), { object : Provedor { override suspend fun modelos() = emptyList<Modelo>()
            override suspend fun pede(c: Chamada, evento: suspend (JsonObject) -> Unit) { pacote = c.historico.lista().joinToString("\n") { it.texto }; assertEquals("", c.ferramentas.openRouter); evento(buildJsonObject { put("type", "response.output_text.delta"); put("delta", "está") }) } } })
        s.conselheiro = Modelo("z/forte", 1000) to "high"; s.diz("faz")
        assertTrue("ask_advisor" in vieram.last()); assertTrue(pacote, "-um\n+dois" in pacote && "está certo?" in pacote && "You advise a coding agent" in pacote); assertTrue(s.saida("c2-0").let { "z/forte high" in it && it.endsWith("está") })
    }

    @Test fun `revisao com outros modelos junta os achados e recusa os mal feitos`() {
        Repositorio(raiz) { null }.muda(buildJsonObject { put("action", "init") }); raiz.resolve("a.js").writeText("um\ndois\ntres\n")
        fun achado(linha: Int, g: String) = """{"findings":[{"file":"a.js","line":$linha,"end_line":null,"severity":"$g","problem":"quebra","scenario":"vazio","fix":null}]}"""
        val s = sessao(Roteiro(), { m -> if (m.slug == "m/a") Roteiro(listOf("read_file" to j("path" to "a.js"), "report_findings" to achado(99, "high")), listOf("report_findings" to achado(2, "high"))) else Roteiro(listOf("write_file" to j("path" to "mau", "content" to "x")), listOf("report_findings" to achado(3, "critical"))) })
        val pedido = runBlocking { s.revisa(listOf(Modelo("m/a", 1000) to null, Modelo("m/b", 1000) to null), "o login") }!!
        assertTrue(pedido, "I asked to focus on: o login" in pedido && """"lines":"2-3"""" in pedido && """"model":"m/a"""" in pedido && """"model":"m/b"""" in pedido); assertFalse(raiz.resolve("mau").exists())
        assertTrue(vieram.all { "write_file" !in it && "report_findings" in it })
    }

    @Test fun `o modelo fala com um agente de fora, que so muda algo se puder`() {
        raiz.resolve("x.txt").writeText("um\n")
        val falso = Agente("codex", "Codex", 0, "", "", "exec node ${File("../../testes/acp/agente-falso.mjs").canonicalPath}", null)
        val p = Roteiro(listOf("talk_to_agent" to j("agent" to "codex", "message" to "edita x.txt")), listOf("talk_to_agent" to """{"agent":"Codex","message":"edita x.txt","can_edit":true}"""), listOf("talk_to_agent" to j("agent" to "outro", "message" to "oi")))
        val s = Sessao("t", Projeto(raiz, tmp.root.resolve("saidas")), null, object : Tela { override suspend fun aprova(a: Acao): Resposta { pediu += a.nome; assertEquals("um\n", raiz.resolve("x.txt").readText()); return Resposta.Sim } }, aparelho, novoProvedor = { p }, convidados = { listOf(falso) }) { p }
        s.diz("faz"); s.dormem()
        assertTrue(s.saida("c1-0"), "escolha: nao" in s.saida("c1-0")); assertTrue(s.saida("c2-0"), "escolha: uma" in s.saida("c2-0") && "- edit_file" in s.saida("c2-0")); assertTrue("no agent called" in s.saida("c3-0"))
        assertEquals("dois\n", raiz.resolve("x.txt").readText()); assertEquals(listOf("edit_file"), pediu.toList())
    }

    /** A oficina no Alpine de verdade. NEWCODEX_CLAUDE=<pasta de trabalho>. */
    @Test fun `no Linux do celular`() {
        val base = System.getenv("NEWCODEX_CLAUDE"); org.junit.Assume.assumeTrue(base != null)
        val l = Linux(File(base, "linux"), File(base), "x86_64", File(System.getenv("NEWCODEX_PROOT") ?: "/usr/bin/proot"), dono = false); val pasta = File(base, "proj-of").apply { deleteRecursively(); mkdirs() }.canonicalFile
        pasta.resolve("a.js").writeText("const x = 41;\nconsole.log(x + 1);\n"); val o = Oficina({ l }, pasta)
        try { runBlocking {
            assertTrue("oi 5" in o.faz("s", "run_program", buildJsonObject { put("code", "text('oi ' + (2 + 3))"); putJsonArray("leem") {}; putJsonArray("podem") {} }).texto("saida")!!)
            assertTrue(o.faz("s", "debug", Json.parseToJsonElement("""{"command":"node a.js","breakpoints":[{"file":"a.js","line":2,"log":["x"]}]}""").jsonObject).texto("saida")!!.contains("41"))
            assertTrue(o.faz("s", "terminal", buildJsonObject { put("action", "start"); put("command", "tty; uname -m"); put("wait_for", "x86_64") }).texto("saida")!!.also(::println).contains("/dev/pts/"))
        } } finally { o.fecha() }
    }

    @Test fun `render_image e o jogo - passos conferidos antes`() {
        raiz.resolve("d.svg").writeText("<svg/>")
        val s = sessao(Roteiro(listOf("render_image" to j("path" to "d.svg", "output" to "d.png")), listOf("render_image" to j("path" to "d.svg", "output" to "d.png")))); s.diz("faz")
        assertArrayEquals(byteArrayOf(1, 2), raiz.resolve("d.png").readBytes()); assertTrue("already exists" in s.saida("c2-0"))
        fun erro(t: String) = runCatching { Jogo.confere(Json.parseToJsonElement(t).jsonObject) }.exceptionOrNull()?.message.orEmpty()
        assertTrue("unknown key" in erro("""{"steps":[{"do":"press","keys":["Foo"]}]}""")); assertTrue("limit is 180s" in erro("""{"steps":[${List(4) { """{"do":"wait","ms":60000}""" }.joinToString()}]}"""))
        val p = Jogo.confere(Json.parseToJsonElement("""{"steps":[{"do":"press","keys":["w","ArrowLeft","digit0"]},{"do":"frames","count":3}]}""").jsonObject)
        assertEquals(listOf(17 to 51, 105 to 21, 11 to 7), p[0].teclas.map { it.fisica to it.android }); assertEquals(3, p[1].quantos)
        assertEquals(listOf("every pixel of the page is the single colour #000000"), Jogo.fatos(listOf(IntArray(4) { 0xff000000.toInt() }))); assertEquals("all the frames are identical: nothing moved", Jogo.fatos(listOf(intArrayOf(1, 2), intArrayOf(1, 2))).last())
    }
}
