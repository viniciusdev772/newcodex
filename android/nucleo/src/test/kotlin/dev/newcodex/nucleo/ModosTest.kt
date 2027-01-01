package dev.newcodex.nucleo

import java.util.concurrent.CopyOnWriteArrayList
import kotlinx.coroutines.runBlocking
import kotlinx.coroutines.withTimeout
import kotlinx.serialization.json.*
import org.junit.Assert.*
import org.junit.Rule
import org.junit.Test
import org.junit.rules.TemporaryFolder

/** O modo Game Dev, os dois modelos do /dual, a lista de tarefas da pessoa, os segredos liberados um a um e o /discuss. */
class ModosTest {
    @get:Rule val tmp = TemporaryFolder()
    private val raiz by lazy { tmp.newFolder("projeto").canonicalFile }
    private val grande = Modelo("gpt-6.3-astra", 100_000, listOf("high", "xhigh"), "high", rapido = true); private val leve = Modelo("x/leve", 100_000, listOf("low"), "low")
    private val veio = CopyOnWriteArrayList<Chamada>()

    /** Responde com o que `diz` devolver: um texto, ou "nome {args}" para chamar uma ferramenta. */
    private inner class Falso(val diz: (Chamada) -> String) : Provedor {
        var n = 0
        override suspend fun modelos() = listOf(grande, leve)
        override suspend fun pede(c: Chamada, evento: suspend (JsonObject) -> Unit) {
            veio += c; val r = diz(c); val nome = r.substringBefore(" {")
            val item = if (nome in Dados.ferramentas) c.ferramentas.comoChamada(nome, Json.parseToJsonElement(r.substring(nome.length + 1)).jsonObject, "c${n++}") else Item.mensagem("assistant", r).json
            if (nome !in Dados.ferramentas) evento(buildJsonObject { put("type", "response.output_text.delta"); put("delta", r) })
            evento(buildJsonObject { put("type", "response.output_item.done"); put("item", item) })
            evento(buildJsonObject { put("type", "response.completed"); putJsonObject("response") { putJsonObject("usage") { put("total_tokens", 10) } } })
        }
    }
    private val tela = object : Tela { override suspend fun aprova(a: Acao) = Resposta.Sim; override suspend fun aprovaPlano(plano: String): Resposta = Resposta.Sim }
    private fun sessao(p: Provedor, projeto: Projeto = Projeto(raiz, tmp.root.resolve("saidas"))) = Sessao("s1", projeto, null, tela, novoProvedor = { p }) { p }
    private fun Sessao.diz(t: String, m: Modelo = leve, e: String? = "low") = runBlocking { withTimeout(20_000) { turno(JsonPrimitive(t), m, e) } }
    private fun Sessao.avisos() = historico.lista().filter { it.papel == "developer" }.map { it.texto }

    @Test fun `as engines sao lidas dos arquivos do projeto`() {
        raiz.resolve("jogo").mkdirs(); raiz.resolve("jogo/project.godot").writeText("config/features=PackedStringArray(\"4.5\", \"Forward Plus\")\n")
        raiz.resolve("package.json").writeText("""{"dependencies":{"three":"^0.180.0"}}"""); raiz.resolve("Cargo.toml").writeText("[dependencies]\nbevy = \"0.17\"\n")
        val (l, paginas, inteiro) = GameDev.engines(raiz)
        assertEquals(listOf("Bevy 0.17 Cargo.toml", "three.js ^0.180.0 package.json", "Godot 4.5 jogo/project.godot"), l.map { "${it.nome} ${it.versao} ${it.onde}" }); assertFalse(paginas); assertTrue(inteiro)
        assertFalse(GameDev.deNavegador(raiz))
    }

    @Test fun `o modo de jogo entra uma vez, pede para jogar, e sai com um aviso`() {
        raiz.resolve("index.html").writeText("<canvas></canvas>")
        var passo = 0
        val s = sessao(Falso { if (passo++ == 0) "write_file {\"path\":\"jogo.js\",\"content\":\"1\"}" else "pronto" }); s.jogo = true; s.diz("faça")
        val modo = s.avisos().filter { it.startsWith("Game Dev mode is") }; assertEquals(1, modo.size); assertTrue(modo[0], "choosing.md" in modo[0] && "\u0000" !in modo[0])
        assertTrue(tmp.root.resolve("saidas/guia-game-dev/web.md").isFile)
        assertEquals(1, s.avisos().count { "the game was not played: jogo.js" in it })
        s.jogo = false; s.diz("mais"); s.diz("mais"); assertEquals(2, s.avisos().count { it.startsWith("Game Dev mode is") })
        assertEquals("xhigh", GameDev.esforco(grande)); assertNull(GameDev.esforco(leve))
    }

    @Test fun `sem o modo, nada dele vai ao modelo`() { val s = sessao(Falso { "pronto" }); s.diz("oi"); assertTrue(s.avisos().none { "Game Dev" in it }) }

    @Test fun `o planejador planeja, e o modelo da conversa implementa`() {
        val s = sessao(Falso { c -> if (c.modelo == grande) "present_plan {\"plan\":\"fazer\"}" else "feito" }); s.planejador = grande to "high"; s.rapido = true; s.planejando = true
        s.diz("faça")
        assertEquals(listOf("gpt-6.3-astra high", "x/leve low"), veio.map { "${it.modelo.slug} ${it.esforco}" }); assertTrue(veio.all { it.rapido })
        veio.clear(); s.diz("outra"); assertEquals(listOf("x/leve"), veio.map { it.modelo.slug })
    }

    @Test fun `o que a pessoa poe na lista volta se o modelo esquece`() {
        var passo = 0
        val s = sessao(Falso { if (passo++ == 0) "update_plan {\"steps\":[{\"step\":\"outra\",\"status\":\"completed\"}]}" else "pronto?" })
        s.mudaTarefas(listOf(Tarefas.Verbo.POE to "corrigir  o login"), false)
        assertTrue(s.avisos().last(), s.avisos().last().startsWith("[task list] The user changed the task list:\n- added: corrigir o login\nDo what was added"))
        s.diz("vá"); assertEquals(listOf("outra", "corrigir o login"), s.historico.registro.plano!!.map { it.step })
        s.mudaTarefas(listOf(Tarefas.Verbo.FEITO to "Corrigir o login", Tarefas.Verbo.TIRA to "outra"), false)
        assertEquals(listOf(Passo("corrigir o login", "completed")), s.historico.registro.plano); assertTrue(s.historico.registro.seus.isEmpty())
    }

    @Test fun `um segredo liberado aparece, e sem protecao o arquivo abre`() {
        raiz.resolve(".env").writeText("API_KEY=abcdefgh123\nOUTRA=12345678xyz\n"); var livres: Set<String>? = setOf("API_KEY")
        val p = Projeto(raiz, tmp.root.resolve("saidas")) { livres }
        assertEquals(listOf("API_KEY" to ".env", "OUTRA" to ".env"), p.segredos()); assertEquals("abcdefgh123 <SECRET:OUTRA>", p.esconde("abcdefgh123 12345678xyz")); assertTrue(p.ehSegredo(".env"))
        livres = null; assertEquals("12345678xyz", p.esconde("12345678xyz")); assertFalse(p.ehSegredo(".env"))
    }

    @Test fun `as tentativas correm em copias, e so a escolhida entra no projeto`() {
        raiz.resolve("a.txt").writeText("um\n"); raiz.resolve("node_modules/x").mkdirs(); raiz.resolve("node_modules/x/i.js").writeText("1")
        val s = sessao(Falso { c -> val fez = c.historico.lista().any { it.tipo == "function_call_output" }; if (fez) "feito pelo ${c.modelo.slug}" else "edit_file {\"path\":\"a.txt\",\"old_text\":\"um\",\"new_text\":\"${if (c.modelo == leve) "certo" else "errado"}\"}" })
        val l = runBlocking { withTimeout(40_000) { s.tentativas(listOf(grande to "high", leve to "low"), "mude", "grep -q certo a.txt") { _, _ -> } } }
        assertEquals("um\n", raiz.resolve("a.txt").readText()); assertEquals(listOf(false, true), l.map { it.passou }); assertTrue(l.all { it.serve && it.mudou.map { m -> m.caminho } == listOf("a.txt") }); assertEquals(1 to 1, l[1].conta)
        assertTrue(raiz.resolve("node_modules/x/i.js").isFile); assertTrue(tmp.root.resolve("saidas").listFiles()!!.none { it.name.startsWith("melhor-") })
        assertSame(l[1], Melhor.juizo("BEST: 2\nmais simples", l)!!.first); assertNull(Melhor.juizo("a segunda", l)); assertTrue("Check `grep -q certo a.txt`: exit code 1" in Melhor.material("mude", l, "grep -q certo a.txt"))
        runBlocking { s.adota("mude", l[1], 2, "grep -q certo a.txt") }
        assertEquals("certo\n", raiz.resolve("a.txt").readText()); assertEquals("feito pelo x/leve", s.historico.lista().last().texto); assertTrue(s.avisos().last(), "M a.txt" in s.avisos().last())
        assertThrows(IllegalArgumentException::class.java) { runBlocking { s.adota("mude", l[0], 2, null) } } // o arquivo já não é o de quando as cópias saíram
        s.fotos.desfaz(); assertEquals("um\n", raiz.resolve("a.txt").readText())
    }

    @Test fun `outra pasta junta a conversa vale como o projeto, e o modelo fica sabendo`() {
        val outra = tmp.newFolder("api").canonicalFile; outra.resolve("AGENTS.md").writeText("regra da api"); outra.resolve("x.txt").writeText("um")
        val p = Projeto(raiz, tmp.root.resolve("saidas")); assertFalse(p.dentro("$outra/x.txt")); p.pastas = listOf(outra); assertTrue(p.dentro("$outra/x.txt"))
        var passo = 0; val s = sessao(Falso { if (passo++ == 0) "edit_file {\"path\":\"$outra/x.txt\",\"old_text\":\"um\",\"new_text\":\"dois\"}" else "feito" }, p); s.diz("mude lá")
        assertEquals("dois", outra.resolve("x.txt").readText()); val dito = s.avisos().filter { it.startsWith(Projeto.PASTAS) }; assertEquals(1, dito.size); assertTrue(dito[0], "- $outra" in dito[0] && "regra da api" in dito[0])
        s.fotos.desfaz(); assertEquals("um", outra.resolve("x.txt").readText())
        p.pastas = emptyList(); s.diz("e agora?"); assertTrue("removed the added folders" in s.avisos().last { it.startsWith(Projeto.PASTAS) })
    }

    @Test fun `um modelo leve escolhe o esforco, e o modelo so no primeiro pedido`() {
        val luna = Modelo("gpt-6-luna", 1, listOf("low", "high"), "low"); val lista = listOf(grande, luna); var diz = "gpt-6-luna high"
        val s = sessao(Falso { c -> if (c.cache.endsWith("-aparte")) diz else "feito" })
        fun escolhe(usado: String? = null) = runBlocking { s.escolhe(JsonPrimitive("arrume o login"), grande, "high", lista, true, true, usado, null, false) }.let { (m, e) -> "${m.slug} $e" }
        assertEquals("gpt-6-luna high", escolhe()); val instrucao = veio.last().historico.lista().first().texto; assertEquals("gpt-6-luna low", "${veio.last().modelo.slug} ${veio.last().esforco}")
        assertTrue(instrucao, "Options:\n- gpt-6.3-astra: high, xhigh (default: high)\n- gpt-6-luna: low, high (default: low)\n" in instrucao && "\u0001" !in instrucao)
        diz = "o astra, claro"; assertEquals("gpt-6.3-astra high", escolhe()) // fora das opções: fica como estava
        s.diz("vá", grande, "high"); diz = "xhigh"; assertEquals("gpt-6.3-astra xhigh", escolhe("high")); assertTrue("The last request used high" in veio.last().historico.lista().last().texto)
        diz = "?"; assertEquals("gpt-6.3-astra xhigh", escolhe("xhigh"))
    }

    @Test fun `um trecho recusado volta, e o resto da mudanca fica`() {
        val antes = "a\nb\nc\nd\ne\nf\ng\nh\ni\n"; val depois = "a\nB\nc\nd\ne\nf\ng\ni\nj\n"; val l = Diferenca.linhas(antes, depois)
        fun sem(texto: String, tipo: Char) = Diferenca.recusa(antes, depois, l, Diferenca.trecho(l, l.indexOfFirst { it.tipo == tipo && it.texto == texto }))
        assertEquals("a\nb\nc\nd\ne\nf\ng\ni\nj\n", sem("B", '+')); assertEquals("a\nB\nc\nd\ne\nf\ng\nh\ni\nj\n", sem("h", '-')); assertEquals("a\nB\nc\nd\ne\nf\ng\ni\n", sem("j", '+'))
        assertTrue(Diferenca.trecho(l, l.indexOfFirst { it.tipo == ' ' }).isEmpty()); assertEquals("x\n", Diferenca.linhas("x\n", "").let { Diferenca.recusa("x\n", "", it, Diferenca.trecho(it, 0)) })
        val s = sessao(Falso { "ok" }); s.recusou(listOf("a.js:2 + B")); assertTrue(s.avisos().last(), "- a.js:2 + B\nEach one is a decision of theirs" in s.avisos().last())
    }

    @Test fun `a hora de cada mensagem fica no disco e nao vai ao modelo`() {
        val f = tmp.root.resolve("c.jsonl"); Historico(f).guarda(Item.mensagem("user", "oi"), Item.aviso("nota"))
        val l = Historico(f).lista(); assertTrue(l[0].em!! > 1_700_000_000_000); assertNull(l[1].em); assertFalse("\"em\"" in l[0].cru); assertTrue("\"em\"" in f.readText())
    }

    @Test fun `o pedido do best separa as opcoes do comeco`() {
        Melhor.le("3 --models a:low,b --check \"npm test\" conserte --models")!!.let { assertEquals(3, it.n); assertEquals(listOf("a:low", "b"), it.modelos); assertEquals("npm test", it.confere); assertEquals("conserte --models", it.texto) }
        assertNull(Melhor.le("5 x")); assertNull(Melhor.le("2")); assertNull(Melhor.le("conserte"))
    }

    @Test fun `o debate acaba quando todos concordam, e cada um so ouve o que e novo`() {
        val falas = CopyOnWriteArrayList<String>(); var vez = 0
        val s = sessao(Falso { c -> vez++; if (vez == 1) "acho A\nSTATUS: open" else if (c.modelo == leve) "B convence\nSTATUS: agree" else "concordo\n**STATUS: agree**" })
        val pedido = runBlocking { withTimeout(20_000) { s.discute(listOf(grande, leve), "A ou B?") { quem, dito -> falas += "$quem: $dito" } } }
        assertEquals(listOf("gpt-6.3-astra: acho A", "x/leve: B convence", "gpt-6.3-astra: concordo"), falas.toList())
        assertTrue(pedido, pedido.startsWith("A ou B?\n\nThe discussion the user asked for. They agreed at the end.") && "## x/leve\nB convence" in pedido)
        val ultima = veio.last().historico.lista().last { it.papel == "user" }.texto; assertEquals("# x/leve said\nB convence", ultima)
    }
}
