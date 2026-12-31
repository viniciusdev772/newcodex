package dev.newcodex.nucleo

import java.io.File
import java.util.UUID
import kotlinx.serialization.json.*

/** Uma trava: o que o harness consegue fazer valer com um fato exato. É o formato de src/agente/travas.mjs, sem a de pacotes. */
data class Trava(val tipo: String, val lista: List<String>, val menos: List<String> = emptyList()) {
    /** Para o modelo. */
    fun fato() = when (tipo) { "edit" -> "no editing ${nomes()}"; "read" -> "no reading ${nomes()}"; "tool" -> "no use of ${nomes()}"; "command" -> "no running `${lista.joinToString(" ")}`"; else -> "`${lista[0]}` must exit with 0 before a request that changed files ends" }
    fun nomes() = lista.joinToString(", ") + if (menos.isEmpty()) "" else " (except ${menos.joinToString(", ")})"
    fun json() = buildJsonObject { put("type", tipo); fun l(k: String, v: List<String>) = put(k, JsonArray(v.map(::JsonPrimitive)))
        when (tipo) { "edit", "read" -> { l("paths", lista); if (menos.isNotEmpty()) l("except", menos) }; "tool" -> l("names", lista); "command" -> { put("program", lista[0]); l("args", lista.drop(1)) }; else -> put("command", lista[0]) } }
}
/** `onde`: "all" ou o nome do projeto. `pergunta`: em vez de barrar, pede a confirmação da pessoa. */
class Regra(val id: String, val texto: String, val onde: String, val pergunta: Boolean, val ligada: Boolean, val travas: List<Trava>, val vezes: Int)
class Proposta(val pergunta: Boolean, val travas: List<Trava>, /** A parte da regra que nenhuma trava cobre. */ val fora: String)

/**
 * As regras que a pessoa escreveu. Valem em todo modo, "sem perguntas" incluído: só apertam, nunca liberam. Quem as faz valer é o app, com
 * fatos (o caminho, a ferramenta, o programa que o comando roda, o que mudou no disco, o código de saída), e nunca uma interpretação.
 */
class Regras(private val arquivo: File, private val raiz: File, private val projeto: String, private val ambiente: () -> Ambiente = { DoAndroid }) {
    class Segura(val regra: Regra, val fato: String)
    @Volatile var todas: List<Regra> = emptyList(); private set
    val daqui get() = todas.filter { it.ligada && (it.onde == "all" || it.onde == projeto) }
    init { runCatching { recarrega() } } // com defeito, quem reclama é o próximo pedido

    /** Lança se o arquivo está com defeito: seguir sem as regras seria ignorá-las. */
    @Synchronized fun recarrega() { todas = if (!arquivo.isFile) emptyList() else try { Json.parseToJsonElement(arquivo.readText()).jsonObject.getValue("rules").jsonArray.map { r -> val o = r.jsonObject
        Regra(o.texto("id")!!, o.texto("text")!!, o.texto("scope")!!, o.texto("effect") == "ask", o.sim("on"), o.getValue("locks").jsonArray.map { le(it.jsonObject) }, o.inteiro("held") ?: 0) } } catch (e: Exception) { throw FalhaDita("the rules file is damaged: ${e.message}", "regras_estragadas", e.message) } }
    @Synchronized private fun grava(l: List<Regra>) {
        arquivo.parentFile?.mkdirs(); val novo = File(arquivo.path + ".novo")
        novo.writeText(buildJsonObject { put("version", 1); putJsonArray("rules") { for (r in l) addJsonObject { put("id", r.id); put("text", r.texto); put("scope", r.onde); put("effect", if (r.pergunta) "ask" else "block"); put("on", r.ligada); put("locks", JsonArray(r.travas.map { it.json() })); put("held", r.vezes) } } }.toString())
        java.nio.file.Files.move(novo.toPath(), arquivo.toPath(), java.nio.file.StandardCopyOption.REPLACE_EXISTING); todas = l
    }
    private fun troca(id: String, com: (Regra) -> Regra?) { recarrega(); grava(todas.mapNotNull { if (it.id == id) com(it) else it }) }
    fun guarda(texto: String, emTodos: Boolean, p: Proposta) { require(p.travas.isNotEmpty()); recarrega(); grava(todas + Regra(UUID.randomUUID().toString().take(8), texto.split(' ', '\n').filter { it.isNotEmpty() }.joinToString(" ").take(1000), if (emTodos) "all" else projeto, p.pergunta, true, p.travas, 0)) }
    fun liga(id: String, sim: Boolean) = troca(id) { Regra(it.id, it.texto, it.onde, it.pergunta, sim, it.travas, it.vezes) }
    fun apaga(id: String) = troca(id) { null }
    fun segurou(r: Regra) { runCatching { troca(r.id) { Regra(it.id, it.texto, it.onde, it.pergunta, it.ligada, it.travas, it.vezes + 1) } } }

    fun paraModelo(): String = daqui.let { l -> if (l.isEmpty()) "" else "$TITULO\nNewCodex checks each of them before every action, for you and your agents, in every permission mode. If the work needs what a rule holds, say so instead of looking for another route.\n" + l.joinToString("\n") { r -> "- \"${r.texto}\" (${r.travas.joinToString("; ") { it.fato() }}${if (r.pergunta && r.travas.any { it.tipo != "check" }) "; the user is asked first" else ""})" } }
    val semWeb get() = daqui.any { r -> !r.pergunta && r.travas.any { it.tipo == "tool" && "web_search" in it.lista } }
    val exigencias get() = daqui.flatMap { r -> r.travas.filter { it.tipo == "check" }.map { r to it.lista[0] } }

    /** A regra que segura esta ação, ou null. Barrar vale mais que perguntar. `comando`: o que passaria a rodar com ela. */
    fun antes(a: Acao, comando: String?, mcp: String? = null): Segura? {
        // As regras são da pessoa: nem sem perguntas o agente mexe nelas com uma ferramenta de edição.
        var achou: Segura? = null
        for (r in daqui) for (t in r.travas) { val f = pega(t, a, comando, mcp) ?: continue; if (!r.pergunta) return Segura(r, f); if (achou == null) achou = Segura(r, f) }
        return achou
    }
    private fun pega(t: Trava, a: Acao, comando: String?, mcp: String?): String? {
        val f = Dados.ferramentas[a.nome]; val caminhos = if (f == null) emptyList() else runCatching { Ferramentas.caminhos(a.nome, a.args) }.getOrDefault(emptyList())
        fun um(ps: List<String>, verbo: String, pasta: Boolean = false) = ps.firstOrNull { p -> alcanca(t, p) || (pasta && onde(p).let { d -> d.isDirectory && d.walkTopDown().any { alcanca(t, it.path) } }) }?.let { "$verbo $it" }
        return when (t.tipo) {
            "edit" -> { val alvos = if (f?.edita == true) (if (a.nome == "copy_file") listOfNotNull(a.args.texto("to")) else caminhos) else if (a.nome == "render_image") listOfNotNull(a.args.texto("output")) else emptyList()
                um(alvos, "changing", a.nome == "move_file") ?: comando?.let { um(cita(it, ">"), "the command writes to") } }
            "read" -> { val alvos = if (a.nome == "copy_file" || a.nome == "move_file") listOfNotNull(a.args.texto("from")) else if (a.nome == "list_dir" || f?.edita == true) emptyList() else caminhos
                um(alvos, "reading", a.nome == "copy_file" || a.nome == "move_file") ?: comando?.let { um(cita(it, "<").filter { p -> onde(p).exists() || p.any { x -> x in "*?" } }, "the command names") } }
            "tool" -> if (t.lista.any { n -> if (mcp == null) n == a.nome else n == "mcp:$mcp" || n == "mcp:$mcp.${a.nome.substringAfter(": ")}" }) "using ${a.nome}" else null
            "command" -> if (comando != null && Lexico.programas(comando).any { ehEste(t.lista, it) }) "running ${t.lista.joinToString(" ")}" else null
            else -> null
        }
    }
    private fun onde(p: String) = raiz.toPath().resolve(p.ifEmpty { "." }).normalize().toFile()
    private fun alcanca(t: Trava, p: String): Boolean {
        val f = onde(p); val real = runCatching { f.canonicalFile }.getOrDefault(f)
        return listOf(f, real).distinct().any { x -> val rel = if (x.toPath().startsWith(raiz.toPath())) x.relativeTo(raiz).invariantSeparatorsPath else null
            fun em(l: List<String>) = l.any { g -> val (inteiro, re) = compila(g); (if (inteiro) x.path else rel)?.let(re::matches) == true }
            em(t.lista) && !em(t.menos) }
    }
    /** Os caminhos que um comando cita ("<"), ou só onde ele escreve (">"), contando os `cd` dele. */
    private fun cita(comando: String, sinal: String): List<String> {
        var pasta = raiz.toPath(); val l = ArrayList<String>()
        for (x in Lexico.separa(comando)) {
            fun poe(t: String) { if (t.isNotEmpty() && t.length < 1000) l += pasta.resolve(t).normalize().toString() }
            for ((op, p) in x.redir) if (p.certa && op == sinal) poe(p.t)
            val certas = x.palavras.drop(1).filter { it.certa }.map { it.t }
            if (sinal == "<") for (t in certas) { poe(t); if ('=' in t) poe(t.substringAfter('=')) } else if (x.palavras.firstOrNull()?.t == "tee") certas.filter { !it.startsWith("-") }.forEach(::poe)
            if (x.palavras.firstOrNull()?.t == "cd" && certas.size == 1) pasta = pasta.resolve(certas[0]).normalize()
        }
        return l
    }

    /** O que as travas de edição protegem, como está agora. Um comando pode mudar um arquivo sem dizer: depois dele, o que mudou volta. */
    fun retrato(): Map<File, ByteArray>? {
        val ts = daqui.filter { !it.pergunta }.flatMap { r -> r.travas.filter { it.tipo == "edit" } }; if (ts.isEmpty()) return null
        val m = LinkedHashMap<File, ByteArray>(); var soma = 0L; var vistos = 0
        // ponytail: até 100 mil itens, arquivos de até 1 MB e 30 MB ao todo; o que passar disso é protegido só nas ferramentas de edição.
        raiz.walkTopDown().onEnter { it.name !in listOf(".git", "node_modules") }.takeWhile { ++vistos < 100_000 && soma < 30_000_000 }.forEach { f -> if (f.isFile && f.length() < 1_000_000 && ts.any { alcanca(it, f.path) }) { m[f] = f.readBytes(); soma += f.length() } }
        return m
    }
    /** Devolve os que tiveram de voltar. */
    fun repoe(antes: Map<File, ByteArray>): List<String> = antes.filter { (f, b) -> !f.isFile || !f.readBytes().contentEquals(b) }.map { (f, b) -> f.parentFile.mkdirs(); f.writeBytes(b); f.relativeTo(raiz).path }

    /** Roda uma exigência. null: passou. */
    fun confere(comando: String): String? { val c = Comando(ambiente(), comando, raiz); val acabou = c.espera(600_000); if (!acabou) c.para("timed out after 600s"); return if (c.fim == "exit code 0") null else "${c.fim}\n${limpa(c.tudo()).trimEnd().takeLast(4000)}" }

    /** O que o modelo recebe para propor travas: as pastas, os scripts e os servidores que existem. */
    fun material(regra: String, servidores: List<String>): String {
        val arquivos = runCatching { Arvore.arquivos(raiz) }.getOrDefault(emptyList()); val pastas = arquivos.flatMap { p -> val x = p.split('/'); (1 until minOf(x.size, 5)).map { x.take(it).joinToString("/") + "/" } }.distinct().sorted().take(400)
        val scripts = runCatching { Json.parseToJsonElement(raiz.resolve("package.json").readText()).jsonObject.obj("scripts")!!.map { (k, v) -> "$k: ${textoDe(v).take(200)}" } }.getOrDefault(emptyList())
        return listOf("# The rule\n$regra", "# Project folders\n${pastas.joinToString("\n").ifEmpty { "(none)" }}", "# Files at the root\n${arquivos.filter { '/' !in it }.take(100).joinToString("\n").ifEmpty { "(none)" }}", "# package.json scripts\n${scripts.joinToString("\n").ifEmpty { "(none)" }}",
            "# MCP servers\n${servidores.joinToString("\n").ifEmpty { "(none)" }}", "# Tools\n${Dados.ferramentas.keys.joinToString(", ")}, web_search. Running any command is shell, run_before, terminal and debug.").joinToString("\n\n")
    }
    /** Uma regra que não vira trava vai para as instruções do projeto. Devolve o nome do arquivo. */
    fun poeNasInstrucoes(regra: String): String { val f = listOf("AGENTS.md", "CLAUDE.md").map(raiz::resolve).firstOrNull { it.isFile } ?: raiz.resolve("AGENTS.md"); val t = if (f.isFile) f.readText() else ""; f.writeText(t + (if (t.isEmpty() || t.endsWith("\n")) "" else "\n") + "- ${regra.split(' ', '\n').filter { it.isNotEmpty() }.joinToString(" ")}\n"); return f.name }

    companion object {
        const val TITULO = "# Rules the user locked"
        private fun texto(v: JsonElement?) = (v as? JsonPrimitive)?.takeIf { it.isString }?.content?.trim()?.takeIf { it.isNotEmpty() && it.length <= 300 && '\n' !in it && '\u0000' !in it }
        private fun lista(v: JsonElement?): List<String> = (v as? JsonArray)?.map { texto(it) ?: throw PedidoRuim("invalid lock", "trava_invalida") }?.takeIf { it.size <= 40 } ?: emptyList()
        /** Confere campo por campo. O que veio do modelo e o que está no arquivo passam pelo mesmo lugar. */
        fun le(o: JsonObject): Trava {
            val tipo = o.texto("type").orEmpty()
            fun caminho(g: String): String { val x = g.replace('\\', '/').trimEnd('/').ifEmpty { "/" }; if (".." in x.split('/')) throw PedidoRuim("a path leaves the project", "trava_fora"); return if (x == "." || x == "./") "**" else x }
            return when (tipo) {
                "edit", "read" -> Trava(tipo, lista(o["paths"]).map(::caminho), lista(o["except"]).map(::caminho))
                "tool" -> Trava(tipo, lista(o["names"]).onEach { n -> if (n != "web_search" && n !in Dados.ferramentas && !(n.startsWith("mcp:") && n.length > 4)) throw PedidoRuim("no tool named $n", "sem_ferramenta", n) }.distinct())
                "command" -> Trava(tipo, listOf((texto(o["program"])?.takeIf { ' ' !in it } ?: throw PedidoRuim("invalid program", "trava_invalida")).substringAfterLast('/')) + lista(o["args"]))
                "check" -> Trava(tipo, listOf((texto(o["command"]) ?: throw PedidoRuim("invalid command", "trava_invalida")).also { if (Dados.perigoso(it)) throw PedidoRuim("a destructive command is not kept as a check", "comando_destrutivo") }))
                else -> throw PedidoRuim("unknown lock: $tipo", "trava_invalida")
            }.also { if (it.lista.isEmpty()) throw PedidoRuim("an empty lock", "trava_invalida") }
        }
        fun proposta(resposta: String): Proposta { val i = resposta.indexOf('{'); val f = resposta.lastIndexOf('}'); if (i !in 0..<f) throw PedidoRuim("the answer did not come in the expected format", "resposta_formato"); val o = Json.parseToJsonElement(resposta.substring(i, f + 1)).jsonObject; val l = o["locks"] as? JsonArray; if (l == null || l.size > 10) throw PedidoRuim("the answer did not come in the expected format", "resposta_formato")
            return Proposta(o.texto("effect") == "ask", l.map { le(it.jsonObject) }, o.texto("left_out").orEmpty().trim().take(500)) }

        /** O programa foi chamado com estas palavras? `git -C x push` é `git push`; `git stash push` não. Uma opção pode estar em qualquer lugar, e `-rf` é `-r -f`. */
        internal fun ehEste(quer: List<String>, p: Lexico.Programa): Boolean {
            if (p.nome != quer[0]) return false
            var de = 0
            return quer.drop(1).all { q ->
                if (q.startsWith("-")) return@all p.args.any { it.t == q || it.t.startsWith("$q=") } || (!q.startsWith("--") && q.length <= 4 && q.drop(1).all { c -> p.args.any { a -> a.t.startsWith("-") && !a.t.startsWith("--") && a.t.length <= 5 && c in a.t } })
                for (i in de until p.args.size) { val a = p.args[i]; if (a.t == q) { de = i + 1; return@all true }; if (a.t.startsWith("-") || p.args.getOrNull(i - 1)?.t?.startsWith("-") == true) continue; if (a.certa) return@all false; de = i + 1; return@all true } // uma variável no lugar da palavra: na dúvida, conta
                false
            }
        }
        private val prontas = java.util.concurrent.ConcurrentHashMap<String, Pair<Boolean, Regex>>()
        /** Como num .gitignore: sem barra, em qualquer pasta; com barra, a partir da raiz; e uma pasta leva tudo o que há dentro. */
        private fun compila(g: String) = prontas.getOrPut(g) {
            fun miolo(x: String): String = buildString { var i = 0; while (i < x.length) { val c = x[i]
                if (x.startsWith("**/", i)) { append("(?:.*/)?"); i += 3 } else if (x.startsWith("**", i)) { append(".*"); i += 2 } else if (c == '*') { append("[^/]*"); i++ } else if (c == '?') { append("[^/]"); i++ }
                else if (c == '{' && x.indexOf('}', i) > 0) { val f = x.indexOf('}', i); append("(?:" + x.substring(i + 1, f).split(',').joinToString("|") { miolo(it) } + ")"); i = f + 1 } else { append(Regex.escape(c.toString())); i++ } } }
            val p = g.removePrefix("./").let { var x = it; while (x.endsWith("/**")) x = x.dropLast(3); x }
            g.startsWith("/") to Regex((if ('/' !in g) "(?:.*/)?" else "") + miolo(p) + "(?:/.*)?", RegexOption.DOT_MATCHES_ALL)
        }
    }
}
