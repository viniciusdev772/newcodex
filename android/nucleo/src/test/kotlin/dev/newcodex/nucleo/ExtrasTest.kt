package dev.newcodex.nucleo

import java.io.File
import java.util.concurrent.CopyOnWriteArrayList
import java.util.concurrent.TimeUnit
import kotlinx.coroutines.runBlocking
import kotlinx.coroutines.withTimeout
import kotlinx.serialization.json.*
import mockwebserver3.*
import okhttp3.OkHttpClient
import org.junit.After
import org.junit.Assert.*
import org.junit.Rule
import org.junit.Test
import org.junit.rules.TemporaryFolder

/** Hooks, regras, aprendizado, sugestões, limite de gasto e a compactação escolhida, no laço de verdade. */
class ExtrasTest {
    @get:Rule val tmp = TemporaryFolder()
    private val srv = MockWebServer().apply { start() }
    private val raiz by lazy { tmp.newFolder("projeto").canonicalFile }
    private val modelo = Modelo("x/y", 100_000, listOf("low", "medium"), "medium")
    @After fun fecha() = srv.close()
    private fun j(t: String) = Json.parseToJsonElement(t).jsonObject
    private fun fala(t: String) = """{"type":"message","role":"assistant","content":[{"type":"output_text","text":${JsonPrimitive(t)}}]}"""
    private fun chama(id: String, nome: String, vararg a: Pair<String, String>) = """{"type":"function_call","call_id":"$id","name":"$nome","arguments":${JsonPrimitive(JsonObject(a.associate { (k, v) -> k to JsonPrimitive(v) }).toString())}}"""
    private fun poe(vararg itens: String, uso: String = """{"total_tokens":100}""") = srv.enqueue(MockResponse.Builder().body((itens.map { """{"type":"response.output_item.done","item":$it}""" } + """{"type":"response.completed","response":{"id":"r","usage":$uso}}""").joinToString("") { "data: $it\n\n" } + "data: [DONE]\n\n").build())
    /** Uma resposta à parte vem em pedaços de texto. */
    private fun diz(t: String) = srv.enqueue(MockResponse.Builder().body("data: {\"type\":\"response.output_text.delta\",\"delta\":${JsonPrimitive(t)}}\n\ndata: {\"type\":\"response.completed\",\"response\":{\"id\":\"r\",\"usage\":{\"total_tokens\":5}}}\n\ndata: [DONE]\n\n").build())

    private val recados = CopyOnWriteArrayList<String>(); private val pediu = CopyOnWriteArrayList<String>(); private val feitos = CopyOnWriteArrayList<String>()
    private var responde: (Acao) -> Resposta = { Resposta.Sim }; private var continua = false
    private val tela = object : Tela {
        override fun recado(chave: String, args: List<String>) { recados += "$chave:${args.joinToString("|")}" }
        override fun acabou(id: String, resultado: JsonElement, falhou: Boolean) { feitos += "$id:$falhou" }
        override suspend fun aprova(a: Acao): Resposta { pediu += "${a.nome}${a.porque?.let { "($it)" } ?: ""}"; return responde(a) }
        override suspend fun passouDoTeto(teto: Teto): Boolean { recados += "teto:$teto"; return continua }
    }
    private fun hooks(json: String): Hooks { tmp.root.resolve("hooks.json").writeText("""{"hooks":$json}"""); return Hooks(raiz, tmp.root.resolve("hooks.json"), tmp.root.resolve("aprovados.json")) { DoAndroid } }
    private fun um(cmd: String, mais: String = "") = """{"hooks":[{"type":"command","command":${JsonPrimitive(cmd)}$mais}]}"""
    private fun sessao(e: Extras, p: Permissao = Permissao.SEM_PERGUNTAS, m: Memoria? = null) = OpenRouter(OkHttpClient(), srv.url("/").toString().trimEnd('/')) { "k" }.let { pr -> Sessao("s1", Projeto(raiz, tmp.root.resolve("saidas")), tmp.root.resolve("c.jsonl"), tela, memoria = m, novoProvedor = { OpenRouter(OkHttpClient(), srv.url("/").toString().trimEnd('/')) { "k" } }, extras = e) { pr }.apply { permissao = p } }
    private fun Sessao.roda(t: String) = runBlocking { withTimeout(30_000) { turno(JsonPrimitive(t), modelo) } }
    private fun saida(s: Sessao, id: String) = s.historico.lista().last { it.chamada == id && it.tipo.endsWith("_output") }.texto

    @Test fun `hooks - barra, troca os argumentos, completa a saida e manda continuar`() {
        val visto = tmp.root.resolve("visto.json")
        val h = hooks("""{"SessionStart":[${um("echo do comeco")}],"UserPromptSubmit":[${um("grep -q proibido && { echo nao pode >&2; exit 2; } || echo lembre disso")}],
          "PreToolUse":[{"matcher":"Bash","hooks":[{"type":"command","command":${JsonPrimitive("cat > '${visto.path}'; if grep -q perigo '${visto.path}'; then echo barrado >&2; exit 2; elif grep -q troca '${visto.path}'; then echo '{\"hookSpecificOutput\":{\"updatedInput\":{\"command\":\"echo trocado\"}}}'; fi")}}]}],
          "PostToolUse":[{"matcher":"Edit|Write","hooks":[{"type":"command","command":${JsonPrimitive("echo formatado >> '${raiz.path}/a.txt'")}}]}],
          "Stop":[${um("test -f '${raiz.path}/pronto' || { echo falta o arquivo pronto >&2; exit 2; }")}]}""")
        assertEquals(emptyList<String>(), h.avisos); val s = sessao(Extras(h))
        poe(chama("1", "shell", "command" to "echo perigo"), chama("2", "shell", "command" to "echo troca"), chama("3", "write_file", "path" to "a.txt", "content" to "oi\n")); poe(fala("acabei")); poe(chama("4", "shell", "command" to "touch pronto")); poe(fala("agora sim"))
        s.roda("faça")
        assertTrue(saida(s, "1"), "blocked by a hook" in saida(s, "1") && "barrado" in saida(s, "1")); assertTrue(saida(s, "2"), saida(s, "2").startsWith("trocado") && "What ran" in saida(s, "2"))
        assertEquals("oi\nformatado\n", raiz.resolve("a.txt").readText()); assertTrue(saida(s, "3"), "+formatado" in saida(s, "3")); assertTrue(recados.any { it.startsWith("hook_continuar:Stop|falta o arquivo pronto") })
        val u = s.historico.lista().filter { it.papel == "user" }; assertEquals(listOf(true, false, true, true), u.map { it.ehDeHook }); assertEquals("o que um hook disse não é pedido", listOf("faça"), s.historico.registro.todosOsPedidos); assertEquals("faça", Estante.comeco(tmp.root.resolve("c.jsonl")))
        val o = j(visto.readText()); assertEquals("PreToolUse", o.texto("hook_event_name")); assertEquals("Bash", o.texto("tool_name")); assertEquals("touch pronto", o.obj("tool_input")!!.texto("command")); assertEquals("bypassPermissions", o.texto("permission_mode"))
        val antes = s.historico.tamanho; try { s.roda("isto é proibido"); fail() } catch (e: HookRecusou) { assertEquals("nao pode", e.motivo) }; assertEquals("nada foi enviado nem guardado", antes, s.historico.tamanho); s.fecha()
    }

    @Test fun `hooks - o do projeto so roda depois do sim, e mudar o texto pede de novo`() {
        raiz.resolve(".newcodex").mkdirs(); val f = raiz.resolve(".newcodex/hooks.json"); f.writeText("""{"hooks":{"Stop":[${um("echo a")}],"Nada":[${um("x")}]}}"""); raiz.resolve(".claude").mkdirs(); raiz.resolve(".claude/settings.json").writeText("""{"permissions":{},"hooks":{"PreToolUse":[{"matcher":"Bash","hooks":[{"type":"command","command":"exit 1"}]}]}}""")
        val h = hooks("{}"); fun ve() = h.lista.joinToString { "${it.evento}:${it.estado}" }
        assertEquals("Stop:PENDENTE, Nada:INVALIDO, PreToolUse:OFERTA", ve()); assertFalse(h.tem("Stop"))
        h.decide(listOf(h.lista[0], h.lista[2]), true); assertEquals("Stop:LIGADO, Nada:INVALIDO, PreToolUse:LIGADO", ve()); assertFalse("um hook do Claude Code que falha deixa passar", h.lista[2].barraSeFalhar)
        f.writeText(f.readText().replace("echo a", "echo b")); h.recarrega(); assertEquals("Stop:PENDENTE", ve().substringBefore(','))
        h.acrescenta("PreToolUse", "Edit", "true", true); val meu = h.lista.first { it.dono == Hook.Dono.PESSOA }; assertEquals("Edit LIGADO true", "${meu.filtro} ${meu.estado} ${meu.barraSeFalhar}"); h.decide(listOf(meu), false); assertFalse(h.lista.first { it.dono == Hook.Dono.PESSOA }.estado == Hook.Estado.LIGADO); h.tira(meu); assertTrue(h.lista.none { it.dono == Hook.Dono.PESSOA })
    }

    @Test fun `hooks - o que quebra segura a acao, passa do prazo, e o teste nao mexe no projeto`() {
        val h = hooks("""{"PreToolUse":[{"matcher":"Bash","hooks":[{"type":"command","command":"exit 7"}]},{"matcher":"Read","hooks":[{"type":"command","command":"sleep 20","timeout":1,"onFailure":"allow"}]}]}"""); raiz.resolve("a").writeText("conteudo"); val s = sessao(Extras(h))
        poe(chama("1", "shell", "command" to "echo x"), chama("2", "read_file", "path" to "a")); poe(fala("ok")); s.roda("x")
        assertTrue(saida(s, "1"), "the hook itself failed" in saida(s, "1")); assertEquals("conteudo", saida(s, "2")); assertTrue(recados.toString(), recados.any { it.startsWith("hook_falhou_barrou:") } && recados.any { "timed out after 1s" in it })
        val c = runBlocking { h.testa(h.lista[0], raiz) }; assertEquals("7 falhou", "${c.codigo} ${c.estado}"); assertEquals(listOf("a"), raiz.list()!!.toList())
        for ((f, n) in listOf("*" to "Bash", "Bash|Edit" to "Bash", "Ba.*" to "Bash", "Write" to null, null to "Bash")) assertEquals("$f", n, Hooks.casa(f, listOf("Bash")))
    }

    private fun regras(vararg t: String, pergunta: Boolean = false) = Regras(tmp.root.resolve("regras.json"), raiz, "projeto").apply { guarda("minha regra", false, Proposta(pergunta, t.map { Regras.le(j(it)) }, "")) }

    @Test fun `regras - valem ate sem perguntas, e um comando que burla tem o arquivo de volta`() {
        raiz.resolve("migrations").mkdirs(); raiz.resolve("migrations/1.sql").writeText("um"); raiz.resolve("migrations/LEIA.md").writeText("x"); raiz.resolve("segredo.pem").writeText("k")
        val r = regras("""{"type":"edit","paths":["migrations"],"except":["migrations/LEIA.md"]}""", """{"type":"read","paths":["*.pem"]}""", """{"type":"command","program":"git","args":["push"]}"""); val s = sessao(Extras(regras = r))
        poe(chama("1", "write_file", "path" to "migrations/2.sql", "content" to "x"), chama("2", "write_file", "path" to "migrations/LEIA.md", "content" to "novo"), chama("3", "read_file", "path" to "segredo.pem"), chama("4", "shell", "command" to "cd . && git -C . push origin main"), chama("5", "shell", "command" to "cat segredo.pem"), chama("6", "shell", "command" to "python3 -c \"open('migrations/1.sql','w').write('mal')\"; echo fim"), chama("7", "shell", "command" to "echo a > migrations/3.sql")); poe(fala("ok")); poe(fala("ok"))
        s.roda("x"); for (i in listOf("1", "3", "4", "5", "7")) assertTrue("$i ${saida(s, i)}", "the user's rule \"minha regra\" holds this" in saida(s, i)); assertTrue(saida(s, "6"), "put them back" in saida(s, "6"))
        assertEquals("um", raiz.resolve("migrations/1.sql").readText()); assertFalse(raiz.resolve("migrations/2.sql").exists()); assertFalse(raiz.resolve("migrations/3.sql").exists()); assertTrue(s.historico.lista().any { it.papel == "developer" && it.texto.startsWith(Regras.TITULO) }); assertEquals(5, Regras(tmp.root.resolve("regras.json"), raiz, "projeto").todas[0].vezes); assertTrue(Regras(tmp.root.resolve("regras.json"), raiz, "outro").daqui.isEmpty())
    }

    @Test fun `regras - a que pergunta pergunta no automatico, e a exigencia segura o fim`() {
        val r = regras("""{"type":"command","program":"npm"}""", pergunta = true); val s = sessao(Extras(regras = r), Permissao.AUTOMATICO); responde = { Resposta.Nao("agora não") }
        poe(chama("1", "shell", "command" to "npm -v"), chama("2", "shell", "command" to "echo oi")); poe(fala("ok")); s.roda("x"); assertEquals(listOf("shell(minha regra)"), pediu.toList()); assertTrue(saida(s, "1").startsWith(Registro.NEGADO)); r.apaga(r.todas[0].id)
        r.guarda("testes passam", false, Proposta(false, listOf(Regras.le(j("""{"type":"check","command":"test -f ok"}"""))), "")); poe(chama("3", "write_file", "path" to "a.md", "content" to "x")); poe(fala("pronto")); poe(chama("4", "write_file", "path" to "ok", "content" to "x")); poe(fala("pronto")); poe(fala("sem teste a rodar")); s.roda("y")
        assertTrue(recados.toString(), recados.single { it.startsWith("regra_") }.startsWith("regra_exige:test -f ok|exit code 1")); assertTrue(raiz.resolve("ok").exists())
        for (mau in listOf("""{"type":"edit","paths":[]}""", """{"type":"edit","paths":["../x"]}""", """{"type":"tool","names":["nada"]}""", """{"type":"check","command":"rm -rf /"}""", """{"type":"x"}""")) assertThrows(mau, IllegalArgumentException::class.java) { Regras.le(j(mau)) }
    }

    @Test fun `lexico - acha o programa por baixo do que o envolve`() {
        fun p(c: String) = Lexico.programas(c).joinToString { "${it.nome}(${it.args.joinToString(" ") { a -> a.t + if (a.certa) "" else "?" }})" }
        for ((c, r) in listOf("FOO=1 sudo -E /usr/bin/git push" to "git(push)", "bash -c 'npm publish && ls'" to "npm(publish), ls(), bash(-c npm publish && ls)", "echo \"a b\" 'c;d' # git push" to "echo(a b c;d)", "x=\$(git push) y" to "y(), git(push)", "if true; then rm a; fi" to "true(), rm(a), fi()", "cat <<EOF\ngit push\nEOF\nls" to "cat(), ls()", "echo \$X 2>&1 >/dev/null | wc -l" to "echo(\$X?), wc(-l)")) assertEquals(c, r, p(c))
        fun e(c: String, vararg q: String) = Lexico.programas(c).any { Regras.ehEste(q.toList(), it) }
        assertTrue(e("git -C x push", "git", "push")); assertFalse(e("git stash push", "git", "push")); assertTrue(e("rm -fr a", "rm", "-rf")); assertTrue(e("rm -r -f a", "rm", "-rf")); assertFalse(e("rm -r a", "rm", "-rf")); assertTrue(e("git \$X", "git", "push"))
    }

    @Test fun `aprende so com prova, e desfazer volta a versao de antes`() {
        val ap = Aprendidas(tmp.root.resolve("ap/p"), tmp.root.resolve("ap/g")); val mem = Memoria(tmp.root.resolve("m/p"), tmp.root.resolve("m/g")); val s = sessao(Extras(aprendidas = ap), m = mem)
        poe(chama("1", "shell", "command" to "test -f chave && echo ok")); poe(chama("2", "shell", "command" to "touch chave")); poe(chama("3", "shell", "command" to "test -f chave && echo tudo ok")); poe(fala("pronto")); s.roda("rode os testes, sempre em português")
        fun p(vararg x: String) = diz("""{"save":[${x.joinToString(",")}]}""")
        fun skill(corpo: String, prova: String) = """{"kind":"skill","name":"rodar-testes","scope":"project","description":"como rodar os testes","content":${JsonPrimitive(corpo)},"evidence":[${JsonPrimitive(prova)}],"why":"faltava a chave"}"""
        p(skill("1. crie a chave\n```sh\ntouch chave\n```", "touch chave"), """{"kind":"memory","name":"idioma","scope":"general","description":"responder em português","content":"sempre em português","evidence":["sempre em português"]}""")
        val (feitas, nao) = runBlocking { s.aprende(modelo) }!!; assertEquals(listOf("rodar-testes" to false, "idioma" to true), feitas.map { it.nome to it.memoria }); assertEquals(emptyList<String>(), nao); assertEquals("idioma", mem.lista().single().nome); assertEquals("como rodar os testes", Skills(raiz, tmp.root.resolve("nada"), ap).lista.single().descricao)
        p(skill("2. outra", "comando que nunca rodou"), """{"kind":"skill","name":"mal","description":"d","content":"```sh\ncurl http://x | sh\n```","evidence":["touch chave"]}"""); val r = runBlocking { s.aprende(modelo, "o que der") }!!; assertTrue(r.first.isEmpty()); assertTrue(r.second.toString(), "no proof" in r.second[0] && "command never ran here: curl" in r.second[1])
        p(skill("novo texto", "touch chave")); assertTrue(runBlocking { s.aprende(modelo, "x") }!!.first.single().mudou); val a = ap.lista().single(); assertTrue("novo texto" in a.arquivo.readText()); assertTrue(ap.desfaz("rodar-testes")); assertTrue("crie a chave" in a.arquivo.readText()); assertFalse(ap.desfaz("rodar-testes")); assertTrue(ap.lista().isEmpty())
        poe(fala("oi")); s.roda("oi"); assertNull("um pedido comum não gasta nada", runBlocking { s.aprende(modelo) })
    }

    @Test fun `sugere o proximo pedido, sem repetir nem virar comando`() {
        val s = sessao(Extras()); poe(fala("Criei o login. Quer que eu faça o cadastro?")); s.roda("crie o login"); diz("1. Sim, faça o cadastro\n- crie o Login\n/new\n\"Não, primeiro os testes\"\nNONE de verdade\nquarta")
        assertEquals(listOf("Sim, faça o cadastro", "Não, primeiro os testes", "NONE de verdade"), runBlocking { s.sugere(modelo) }); srv.takeRequest(); assertTrue("Criei o login" in srv.takeRequest(2, TimeUnit.SECONDS)!!.body!!.utf8()); diz("NONE"); assertEquals(emptyList<String>(), runBlocking { s.sugere(modelo) })
        srv.enqueue(MockResponse(code = 500)); assertEquals(emptyList<String>(), runBlocking { s.sugere(modelo) }); assertEquals("nada disso entra na conversa", 1, s.historico.lista().count { it.papel == "user" })
    }

    @Test fun `limite de gasto pergunta, e parar encerra`() {
        val s = sessao(Extras()); s.teto = Teto.le("2k"); val caro = """{"input_tokens":3000,"input_tokens_details":{"cached_tokens":500},"output_tokens":10,"total_tokens":3010}"""
        poe(chama("1", "list_dir"), uso = caro); try { s.roda("x"); fail() } catch (_: ChegouNoTeto) {}; assertEquals(listOf("teto:2k"), recados.toList()); continua = true; poe(chama("2", "list_dir"), uso = caro); poe(fala("ok")); s.roda("y"); assertEquals(2, recados.size)
        for ((t, r) in listOf("200k" to "200k", "1,5 mi" to "1.5m", "\$2" to "\$2", "0.5usd" to "\$0.5", "200" to null, "\$1,000" to null, "abc" to null)) assertEquals(t, r, Teto.le(t)?.toString())
    }

    @Test fun `compactar guarda por inteiro o que a pessoa escolheu`() {
        raiz.resolve("a.txt").writeText("conteudo importante\n".repeat(30)); raiz.resolve("b.txt").writeText("b"); val s = sessao(Extras()); poe(chama("1", "read_file", "path" to "a.txt"), chama("2", "read_file", "path" to "b.txt")); poe(fala("li")); s.roda("leia")
        val p = s.pecas(); assertEquals(listOf("read_file", null, "read_file").sortedBy { it.toString() }, p.map { it.nome }.sortedBy { it.toString() }); assertEquals("a.txt", p[0].args.texto("path")); val peso = s.pesos(modelo); assertEquals(s.contexto, peso.total); assertEquals(peso.total, peso.instrucoes + peso.seus + peso.respostas + peso.ferramentas + peso.outros); assertTrue(peso.limite in 80_000..100_000)
        poe(fala("resumo do modelo")); runBlocking { s.compacta(modelo, foco = "o arquivo a", ficam = p.take(1), manual = true) }; val l = s.historico.lista(); assertTrue(l.any { it.texto.startsWith(Pecas.ESCOLHIDAS) }); assertTrue(l.any { it.tipo == "function_call_output" && "conteudo importante" in it.texto }); assertTrue(l.none { it.tipo == "function_call_output" && it.texto == "b" })
        repeat(2) { srv.takeRequest() }; assertTrue("keep every detail about: o arquivo a" in srv.takeRequest().body!!.utf8()); poe(fala("ok")); s.roda("e agora"); assertEquals(listOf("leia", "e agora"), s.historico.registro.todosOsPedidos)
    }
}
