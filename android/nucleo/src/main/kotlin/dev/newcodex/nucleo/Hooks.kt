package dev.newcodex.nucleo

import java.io.File
import java.io.IOException
import java.security.MessageDigest
import java.util.concurrent.CopyOnWriteArrayList
import java.util.concurrent.TimeUnit
import kotlinx.coroutines.*
import kotlinx.coroutines.sync.Semaphore
import kotlinx.coroutines.sync.withPermit
import kotlinx.serialization.json.*

/** Começo do que um hook diz numa mensagem à parte. É por ele que o registro, a tela e a busca sabem que não foi a pessoa que escreveu. */
const val DE_HOOK = "[hook output]"
val Item.ehDeHook get() = tipo == "message" && papel == "user" && texto.startsWith(DE_HOOK)

/** Um comando da pessoa num ponto fixo do trabalho. Só o LIGADO roda. */
class Hook(val evento: String, val filtro: String?, val comando: String, val args: List<String>?, val prazo: Int, val solto: Boolean, val barraSeFalhar: Boolean, val origem: String?, val dono: Dono, val arquivo: File, val chave: String, val estado: Estado, val problema: String = "", val recado: String? = null, /** A chave do problema, para a tela. */ val chaveDoProblema: String = "") {
    enum class Dono { PESSOA, PROJETO, IMPORTADO }
    enum class Estado { LIGADO, DESLIGADO, PENDENTE, OFERTA, INVALIDO }
    val linha get() = (listOf(comando) + args.orEmpty().map { if (it.isEmpty() || it.any { c -> c.isWhitespace() || c == '"' }) JsonPrimitive(it).toString() else it }).joinToString(" ")
}

/**
 * Os hooks de um projeto: os da pessoa, os do projeto e os que já existem ali para o Claude Code e o Codex. O formato e os eventos são os deles.
 * Os que não são da pessoa só rodam depois do sim dela, dado àquele texto exato. É src/hooks/ em Kotlin.
 */
class Hooks(private val raiz: File, private val pessoal: File, private val aprovados: File, private val ambiente: () -> Ambiente) {
    class Corrida(val quando: Long, val hook: Hook, val alvo: String, val ms: Long, val codigo: Int?, val estado: String, val motivo: String, val saida: String, /** O motivo, quando é nosso e não do hook. */ val dito: ErroDito? = null)
    @Volatile var lista: List<Hook> = emptyList(); private set
    @Volatile var avisos: List<String> = emptyList(); private set
    val corridas = CopyOnWriteArrayList<Corrida>()
    init { recarrega() }

    /** Só ao abrir a conversa e na tela dos hooks: um arquivo mudado no meio do trabalho não passa a rodar sozinho. */
    @Synchronized fun recarrega() {
        val l = ArrayList<Hook>(); val av = ArrayList<String>(); val decididos = decisoes()
        for ((f, dono, origem) in listOf(Triple(pessoal, Hook.Dono.PESSOA, null), Triple(raiz.resolve(".newcodex/hooks.json"), Hook.Dono.PROJETO, null), Triple(raiz.resolve(".claude/settings.json"), Hook.Dono.IMPORTADO, "claude"), Triple(raiz.resolve(".claude/settings.local.json"), Hook.Dono.IMPORTADO, "claude"), Triple(raiz.resolve(".codex/hooks.json"), Hook.Dono.IMPORTADO, "codex"))) {
            if (!f.isFile) continue
            val o = try { Json.parseToJsonElement(f.readText().removePrefix("\uFEFF")).jsonObject } catch (_: Exception) { if (origem == null) av += f.path; continue }
            if (o.sim("disableAllHooks")) continue
            val eventos = o["hooks"] as? JsonObject ?: run { if (origem == null) av += f.path; null } ?: continue
            for ((ev, grupos) in eventos) for (g in grupos as? JsonArray ?: JsonArray(listOf(grupos))) for (c in ((g as? JsonObject)?.get("hooks") as? JsonArray).orEmpty()) l += um(ev, g.jsonObject, c, f, dono, origem, decididos)
        }
        lista = l; avisos = av
    }
    private fun decisoes(): Map<String, Boolean> = runCatching { Json.parseToJsonElement(aprovados.readText()).jsonObject.mapValues { it.value.jsonPrimitive.boolean } }.getOrDefault(emptyMap())
    @Synchronized fun decide(quais: List<Hook>, sim: Boolean) { aprovados.parentFile?.mkdirs(); aprovados.writeText(JsonObject((decisoes() + quais.associate { it.chave to sim }).mapValues { JsonPrimitive(it.value) }).toString()); recarrega() }

    private fun um(ev: String, g: JsonObject, c: JsonElement, f: File, dono: Hook.Dono, origem: String?, decididos: Map<String, Boolean>): Hook {
        val o = c as? JsonObject ?: JsonObject(emptyMap()); val filtro = (g["matcher"] as? JsonPrimitive)?.contentOrNull
        val chave = MessageDigest.getInstance("SHA-256").digest("${f.path}\u0000$ev\u0000$filtro\u0000$o".encodeToByteArray()).joinToString("") { "%02x".format(it) }
        val comando = o.texto("command").orEmpty(); val falha = o.texto("onFailure"); val solto = (o.sim("async") || o.sim("asyncRewake")) && ev != "SessionEnd"
        val (problema, qual) = when { ev !in EVENTOS -> "unknown event" to "hook_evento"; o.texto("type") != "command" -> "only hooks of type \"command\" run here" to "hook_tipo"; "if" in o -> "the field \"if\" is not supported" to "hook_if"; comando.isBlank() || '\u0000' in comando -> "invalid command" to "hook_comando"
            falha != null && falha !in listOf("allow", "continue", "block") -> "invalid onFailure" to "hook_on_failure"; o["args"] != null && (o["args"] as? JsonArray)?.all { (it as? JsonPrimitive)?.isString == true } != true -> "invalid args" to "hook_args"; filtro != null && runCatching { casa(filtro, listOf("")) }.isFailure -> "invalid matcher" to "filtro_invalido"; else -> "" to "" }
        val sim = decididos[chave]
        // Um guarda que quebrou não guarda nada: o nosso padrão é segurar a ação. No Claude Code é deixar passar, e quem escreveu contava com isso.
        return Hook(ev, filtro, comando.ifEmpty { o.toString().take(200) }, (o["args"] as? JsonArray)?.map { textoDe(it) }, ((o["timeout"] as? JsonPrimitive)?.doubleOrNull?.toInt()?.takeIf { it in 1..86_400 }) ?: if (ev == "SessionEnd") 5 else if (origem != null || ev.endsWith("Stop")) 600 else 60, solto,
            !solto && (if (falha == null) ev == "PreToolUse" && origem == null else falha == "block"), origem, dono, f, chave, if (problema.isNotEmpty()) Hook.Estado.INVALIDO else if (sim == true || (sim == null && dono == Hook.Dono.PESSOA)) Hook.Estado.LIGADO else if (sim == false) Hook.Estado.DESLIGADO else if (dono == Hook.Dono.PROJETO) Hook.Estado.PENDENTE else Hook.Estado.OFERTA, problema, o.texto("statusMessage"), qual)
    }

    // ---------- os da pessoa, pela tela ----------

    private fun meus(): JsonObject = runCatching { Json.parseToJsonElement(pessoal.readText()).jsonObject }.getOrDefault(JsonObject(emptyMap()))
    private fun gravaMeus(eventos: JsonObject) { pessoal.parentFile?.mkdirs(); pessoal.writeText(Json { prettyPrint = true }.encodeToString(JsonElement.serializer(), JsonObject(meus() + ("hooks" to eventos)))); recarrega() }
    fun acrescenta(evento: String, filtro: String?, comando: String, barraSeFalhar: Boolean) {
        val ev = meus()["hooks"] as? JsonObject ?: JsonObject(emptyMap())
        val novo = buildJsonObject { if (!filtro.isNullOrBlank()) put("matcher", filtro.trim()); putJsonArray("hooks") { addJsonObject { put("type", "command"); put("command", comando.trim()); if (evento == "PreToolUse" && !barraSeFalhar) put("onFailure", "allow") } } }
        if (runCatching { casa(filtro?.trim(), listOf("")) }.isFailure) throw PedidoRuim("invalid matcher", "filtro_invalido")
        gravaMeus(JsonObject(ev + (evento to JsonArray((ev[evento] as? JsonArray).orEmpty() + novo))))
    }
    /** Só os da pessoa saem daqui; os outros moram em arquivos que não são nossos. */
    fun tira(h: Hook) {
        val ev = meus()["hooks"] as? JsonObject ?: return
        gravaMeus(JsonObject(ev.mapValues { (nome, gs) -> JsonArray((gs as? JsonArray).orEmpty().mapNotNull { g -> val o = g.jsonObject; val ficam = (o["hooks"] as? JsonArray).orEmpty().filterNot { c -> um(nome, o, c, pessoal, Hook.Dono.PESSOA, null, emptyMap()).chave == h.chave }; if (ficam.isEmpty()) null else JsonObject(o + ("hooks" to JsonArray(ficam))) }) }.filter { it.value.isNotEmpty() }))
    }

    // ---------- rodar ----------

    /** Uma chamada nos nomes que um hook conhece. `volta` desfaz a tradução; null: os argumentos não podem ser trocados. */
    class Vista(val nomes: List<String>, val entrada: JsonObject, val arquivo: String? = null, val volta: ((JsonObject) -> JsonObject)? = null) { var nome = nomes.firstOrNull().orEmpty() }
    class Escolhido(val h: Hook, val v: Vista)
    fun tem(evento: String, valor: String? = null) = lista.any { it.evento == evento && it.estado == Hook.Estado.LIGADO && (valor == null || casa(it.filtro, listOf(valor)) != null) }
    /** Um processo por vista que casou. O mesmo comando, definido em dois arquivos, roda uma vez. */
    fun escolhe(evento: String, vistas: Pair<List<Vista>, Vista>? = null, valor: String? = null, serve: (Vista) -> Boolean = { true }): List<Escolhido> {
        val ja = HashSet<String>()
        return lista.filter { it.evento == evento && it.estado == Hook.Estado.LIGADO }.flatMap { h ->
            if (vistas == null) { if (valor == null || casa(h.filtro, listOf(valor)) != null) listOf(Escolhido(h, Vista(listOf(valor.orEmpty()), JsonObject(emptyMap())))) else emptyList() }
            else { fun usa(l: List<Vista>) = l.mapNotNull { v -> casa(h.filtro, v.nomes)?.let { n -> Vista(v.nomes, v.entrada, v.arquivo, v.volta).apply { nome = n } } }
                val delas = usa(vistas.first); val quais = if (h.origem == "codex" && vistas.second.nomes[0] == "apply_patch" && (delas.isNotEmpty() || casa(h.filtro, vistas.second.nomes) != null)) listOf(vistas.second) else delas.ifEmpty { usa(listOf(vistas.second)) }
                quais.filter(serve).map { Escolhido(h, it) } }
        }.filter { ja.add("${it.h.linha}\u0000${it.v.nome}\u0000${it.v.entrada}") }
    }

    class Resposta(val estado: String, val motivo: String = "", val contexto: String? = null, val novo: JsonObject? = null, val para: String? = null, val recado: String? = null, val permite: Boolean = false, val pergunta: Boolean = false)
    class Soma { val barrou = ArrayList<Pair<Hook, String>>(); val ditos = ArrayList<Pair<Hook, String>>(); val novos = ArrayList<Triple<Hook, Vista, JsonObject>>(); var permite = false; var pergunta: String? = null; var para: String? = null }

    /** Um processo, com a entrada em JSON no stdin. Nunca lança, a não ser que o pedido seja cancelado. */
    suspend fun roda(h: Hook, entrada: JsonObject, alvo: String): Resposta = withContext(Dispatchers.IO) {
        val inicio = System.currentTimeMillis(); val fora = StringBuffer(); val erros = StringBuffer(); var codigo: Int? = null; var erro: String? = null; var dito: ErroDito? = null; var grupo: String? = null
        val exporta = listOf("CLAUDE_PROJECT_DIR" to raiz.path, "NEWCODEX_PROJECT_DIR" to raiz.path, "NEWCODEX_HOOK" to h.evento).joinToString("") { (k, v) -> "export $k=${entreAspas(v)}; " }
        fun pasta(t: String) = t.replace("\${CLAUDE_PROJECT_DIR}", raiz.path).replace("\${NEWCODEX_PROJECT_DIR}", raiz.path)
        val linha = exporta + if (h.args == null) h.comando else (listOf(h.comando) + h.args).joinToString(" ") { entreAspas(pasta(it)) }
        try {
            val a = ambiente(); val p = ProcessBuilder(Comando.emGrupo(a.programa(linha, raiz))).directory(raiz).apply { environment().putAll(a.variaveis()) }.start()
            fun le(s: java.io.InputStream, b: StringBuffer, comGrupo: Boolean) = Thread { runCatching { val r = s.bufferedReader(); if (comGrupo) grupo = r.readLine(); val c = CharArray(8192); while (true) { val n = r.read(c); if (n < 0) break; if (b.length < 1_000_000) b.append(c, 0, n) } } }.apply { isDaemon = true; start() }
            val fios = listOf(le(p.inputStream, fora, Comando.agrupa), le(p.errorStream, erros, false))
            Thread { runCatching { p.outputStream.use { it.write("$entrada\n".encodeToByteArray()) } } }.apply { isDaemon = true; start() } // ele não é obrigado a ler a entrada
            fun mata() { Comando.mata(grupo); p.destroyForcibly() }
            try { if (runInterruptible { p.waitFor(h.prazo.toLong(), TimeUnit.SECONDS) }) codigo = p.exitValue() else { erro = "timed out after ${h.prazo}s"; dito = PedidoRuim(erro.orEmpty(), "hook_prazo", h.prazo); mata() } } catch (e: CancellationException) { mata(); throw e }
            fios.forEach { it.join(500) } // algo que ele deixou rodando segura a saída aberta
        } catch (e: IOException) { erro = "could not start: ${e.message}"; dito = FalhaDita(erro.orEmpty(), "programa", e.message) }
        val r = interpreta(h, codigo, erro, limpa(fora.toString()).trim(), limpa(erros.toString()).trim())
        corridas += Corrida(inicio, h, alvo, System.currentTimeMillis() - inicio, codigo, r.estado, r.motivo, listOf(fora, erros).map { limpa(it.toString()).trim() }.filter { it.isNotEmpty() }.joinToString("\n").take(4000), dito); while (corridas.size > 100) corridas.removeAt(0)
        r
    }

    /** Roda os escolhidos juntos e soma: barrar vale mais que perguntar, que vale mais que permitir. O que é da pessoa sai em `diz(chave, args)`. */
    suspend fun dispara(l: List<Escolhido>, alvo: String, soltos: CoroutineScope, diz: (String, List<String>) -> Unit, dados: (Vista) -> JsonObject): Soma = coroutineScope {
        fun conta(h: Hook, r: Resposta) { r.recado?.let { diz("hook_diz", listOf(h.evento, it.take(1000))) }; if (r.estado == "falhou") diz(if (h.barraSeFalhar) "hook_falhou_barrou" else "hook_falhou", listOf(h.evento, h.linha.take(120), r.motivo.take(400))) }
        val s = Soma(); val (vao, esperados) = l.partition { it.h.solto }; val vaga = Semaphore(4)
        for (x in vao) soltos.launch { conta(x.h, roda(x.h, dados(x.v), alvo)) } // não pode decidir nada: ninguém espera por ele
        val rs = esperados.map { x -> async { vaga.withPermit { roda(x.h, dados(x.v), alvo) } } }.awaitAll()
        esperados.forEachIndexed { i, x -> val r = rs[i]; conta(x.h, r)
            if (r.estado == "barrou") s.barrou += x.h to r.motivo; if (r.estado == "falhou" && x.h.barraSeFalhar) s.barrou += x.h to "the hook itself failed, so the action was blocked: ${r.motivo}"
            r.contexto?.let { s.ditos += x.h to it }; r.novo?.let { s.novos += Triple(x.h, x.v, it) }; if (s.para == null) s.para = r.para; if (r.pergunta && s.pergunta == null) s.pergunta = r.motivo.ifEmpty { x.h.linha }; if (r.permite) s.permite = true }
        s
    }

    companion object {
        val EVENTOS = listOf("SessionStart", "UserPromptSubmit", "PreToolUse", "PostToolUse", "PreCompact", "Notification", "SubagentStop", "Stop", "SessionEnd")
        private val COM_TEXTO = setOf("SessionStart", "UserPromptSubmit", "PreCompact")
        private val DECISOES = mapOf("allow" to "permite", "approve" to "permite", "deny" to "nega", "block" to "nega", "ask" to "pergunta")

        /** O filtro é de quem escreveu o hook, na regra do Claude Code: vazio ou "*" é tudo; só letras, "|" e "," são nomes exatos; o resto é uma expressão regular. */
        fun casa(filtro: String?, nomes: List<String>): String? {
            if (filtro.isNullOrEmpty() || filtro == "*") return nomes.firstOrNull().orEmpty()
            if (filtro.all { it.isLetterOrDigit() || it in "_ ,|-" }) { val l = filtro.split('|', ',').map { it.trim() }; return nomes.firstOrNull { it in l } }
            val re = Regex(filtro); return nomes.firstOrNull { re.containsMatchIn(it) }
        }

        /** Código 0 segue, 2 barra com o stderr de motivo, e um JSON na saída detalha. */
        internal fun interpreta(h: Hook, codigo: Int?, erro: String?, fora: String, erros: String): Resposta {
            if (erro != null) return Resposta("falhou", erro)
            val dito = if (fora.startsWith("{") && fora.endsWith("}")) runCatching { Json.parseToJsonElement(fora).jsonObject }.getOrElse { if (codigo != 2) return Resposta("falhou", "it printed invalid JSON"); null } else null
            if (codigo != 0 && codigo != 2 && !(dito != null && h.origem == "claude" && !h.barraSeFalhar)) return Resposta("falhou", "exit code $codigo${erros.ifEmpty { fora }.let { if (it.isEmpty()) "" else ": ${it.takeLast(1000)}" }}")
            fun JsonObject.t(k: String) = (this[k] as? JsonPrimitive)?.takeIf { it.isString }?.content?.takeIf { it.isNotBlank() }
            val dele = dito?.obj("hookSpecificOutput") ?: JsonObject(emptyMap()); val pedido = dele.t("permissionDecision") ?: dito?.t("decision"); val decisao = DECISOES[pedido]
            if (pedido != null && decisao == null && codigo != 2) return Resposta("falhou", "\"${pedido.take(50)}\" is not a decision this event accepts")
            val motivo = dele.t("permissionDecisionReason") ?: dito?.t("reason")
            val contexto = dele.t("additionalContext") ?: fora.takeIf { dito == null && h.evento in COM_TEXTO && it.isNotBlank() }; val novo = dele["updatedInput"] as? JsonObject; val recado = dito?.t("systemMessage")
            val para = if ((dito?.get("continue") as? JsonPrimitive)?.booleanOrNull == false) dito.t("stopReason") ?: motivo ?: erros.takeIf { codigo == 2 && it.isNotEmpty() } ?: "no reason given" else null
            if (codigo == 2 || decisao == "nega") return Resposta("barrou", motivo ?: erros.ifEmpty { if (dito == null) fora else "" }.ifEmpty { "no reason given" }, contexto, novo, para, recado)
            return Resposta("ok", motivo.orEmpty(), contexto, novo, para, recado, h.evento == "PreToolUse" && decisao == "permite", h.evento == "PreToolUse" && decisao == "pergunta")
        }

        /** A chamada nos nomes do Claude Code (`first`) e no nosso (`second`). Só tradução. */
        internal fun vistasDe(a: Acao, raiz: File, mcp: String? = null): Pair<List<Vista>, Vista> {
            val x = a.args; fun cheio(p: String?) = raiz.toPath().resolve(p.orEmpty().ifEmpty { "." }).normalize().toString()
            fun o(vararg p: Pair<String, JsonElement?>) = JsonObject(p.mapNotNull { (k, v) -> v?.let { k to it } }.toMap())
            fun t(s: String?) = s?.let(::JsonPrimitive)
            fun rel(n: JsonObject, k: String) = n[k]
            if (mcp != null) { val v = Vista(listOf("mcp__${mcp}__${a.nome.substringAfter(": ")}"), x) { it }; return listOf(v) to v }
            val nossa = Vista(listOf(a.nome), if (a.nome == "apply_patch") JsonObject(x + ("command" to x.getValue("patch"))) else x) { n -> if (a.nome == "apply_patch") o("patch" to if (n["command"] == x["patch"]) n["patch"] ?: n["command"] else n["command"]) else n }
            fun comando(c: String?, volta: ((JsonObject) -> JsonObject)? = null) = if (c.isNullOrEmpty()) emptyList() else listOf(Vista(listOf("Bash"), o("command" to t(c), "timeout" to x.inteiro("timeout_s")?.let { JsonPrimitive(it * 1000) }, "run_in_background" to x["background"]), null, volta))
            fun edita(p: String?, velho: JsonElement? = null, novo: JsonElement? = null, volta: ((JsonObject) -> JsonObject)? = null) = Vista(listOf("Edit", "MultiEdit"), o("file_path" to t(cheio(p)), "old_string" to velho, "new_string" to novo, "replace_all" to x["replace_all"]), cheio(p), volta)
            fun escreve(p: String?, c: JsonElement? = null, volta: ((JsonObject) -> JsonObject)? = null) = Vista(listOf("Write"), o("file_path" to t(cheio(p)), "content" to c), cheio(p), volta)
            fun le(p: String?, volta: ((JsonObject) -> JsonObject)? = null) = Vista(listOf("Read"), o("file_path" to t(cheio(p)), "offset" to x["offset"], "limit" to x["limit"]), null, volta)
            val outras = when (a.nome) {
                "shell", "run_before" -> comando(x.texto("command")) { n -> JsonObject(x + o("command" to rel(n, "command"), "background" to rel(n, "run_in_background")) + (n.inteiro("timeout")?.let { mapOf("timeout_s" to JsonPrimitive((it + 999) / 1000)) } ?: emptyMap())) }
                "terminal" -> if (x.texto("action") == "start") comando(x.texto("command")) { n -> JsonObject(x + ("command" to n.getValue("command"))) } else if (x.texto("action") == "send") comando(x.texto("text").orEmpty() + (x["keys"] as? JsonArray).orEmpty().map { textoDe(it) }.map { if (it == "space") " " else it }.filter { it.length == 1 }.joinToString("")) else emptyList()
                "debug", "debug_control" -> comando((listOfNotNull(x.texto("command")) + (x["evaluate"] as? JsonArray).orEmpty().map { textoDe(it) }).joinToString("\n"))
                "read_file" -> listOf(le(x.texto("path")) { n -> o("path" to rel(n, "file_path"), "offset" to rel(n, "offset"), "limit" to rel(n, "limit")) })
                "write_file" -> listOf(escreve(x.texto("path"), x["content"]) { n -> o("path" to rel(n, "file_path"), "content" to rel(n, "content")) })
                "edit_file" -> listOf(edita(x.texto("path"), x["old_text"], x["new_text"]) { n -> o("path" to rel(n, "file_path"), "old_text" to rel(n, "old_string"), "new_text" to rel(n, "new_string"), "replace_all" to rel(n, "replace_all")) })
                // Um arquivo por vista: um hook do Claude Code só olha `file_path`, e um patch mexe em vários.
                "apply_patch" -> runCatching { Patch.le(x.texto("patch").orEmpty()) }.getOrDefault(emptyList()).flatMap { p -> if (p.acao == "Add") listOf(escreve(p.path)) else listOfNotNull(edita(p.path), p.destino?.let { escreve(it) }) }
                "rename_symbol" -> (x["files"] as? JsonArray).orEmpty().map { edita(textoDe(it)) }
                "delete_file" -> listOf(edita(x.texto("path"))); "move_file" -> listOf(edita(x.texto("from")), escreve(x.texto("to"))); "copy_file" -> listOf(escreve(x.texto("to"))); "generate_image" -> listOf(escreve(x.texto("path"))); "render_image" -> x.texto("output")?.let { listOf(escreve(it)) }.orEmpty()
                "find_files" -> listOf(Vista(listOf("Glob"), o("pattern" to x["glob"]))); "search" -> listOf(Vista(listOf("Grep"), o("pattern" to x["pattern"], "path" to x.texto("path")?.let { t(cheio(it)) }, "glob" to x["glob"], "-i" to x["ignore_case"]))); "list_dir" -> listOf(Vista(listOf("LS"), o("path" to t(cheio(x.texto("path"))))))
                "spawn_agents" -> (x["agents"] as? JsonArray).orEmpty().mapNotNull { it as? JsonObject }.map { Vista(listOf("Agent", "Task"), o("description" to it["name"], "prompt" to it["task"], "subagent_type" to it["role"])) }
                "talk_to_agent" -> listOf(Vista(listOf("Agent", "Task"), o("description" to x["agent"], "prompt" to x["message"]))); "use_skill" -> listOf(Vista(listOf("Skill"), o("skill" to x["name"]))); "web_fetch" -> listOf(Vista(listOf("WebFetch"), x))
                else -> emptyList()
            }
            return outras to nossa
        }
        /** Uma chamada de exemplo que este filtro pega, para testar o hook sem mexer no projeto. */
        internal fun exemplo(h: Hook, raiz: File): Vista { val f = raiz.resolve("example.js").path; fun a(n: String, vararg p: Pair<String, String>) = vistasDe(Acao("test", n, JsonObject(p.associate { (k, v) -> k to JsonPrimitive(v) }), false, emptyList()), raiz)
            val todas = listOf(a("shell", "command" to "echo test"), a("write_file", "path" to f, "content" to "const a = 1;\n"), a("edit_file", "path" to f, "old_text" to "const a = 0;", "new_text" to "const a = 1;"), a("read_file", "path" to f), a("search", "pattern" to "test"))
            return todas.flatMap { it.first + it.second }.firstNotNullOfOrNull { v -> casa(h.filtro, v.nomes)?.let { n -> Vista(v.nomes, v.entrada, v.arquivo).apply { nome = n } } } ?: Vista(listOf(h.filtro.orEmpty()), JsonObject(emptyMap())) }
    }
}

/** Um hook da pessoa recusou o pedido, que não foi enviado, ou mandou encerrar o trabalho. */
class HookRecusou(val motivo: String) : IOException(motivo)
class HookParou(val motivo: String) : IOException(motivo)

/** Os hooks dentro de uma conversa: o que cada um recebe, e o que a resposta dele muda. Um hook nunca afrouxa as regras: "allow" vale o que o modo automático valeria. */
internal class HooksDaSessao(private val hooks: Hooks, private val raiz: File, private val base: () -> JsonObject, private val esconde: (String) -> String, private val diz: (String, List<String>) -> Unit) {
    class Antes(val nega: String?, val pergunta: String?, val permite: Boolean, val nova: JsonObject?, val dito: String)
    private val soltos = CoroutineScope(SupervisorJob() + Dispatchers.IO)
    private var abriu = false; private var fechou = false; private var voltas = 0; private var ultima = ""
    @Volatile var parou: String? = null
    fun tem(evento: String, valor: String? = null) = hooks.tem(evento, valor)

    private fun quem(h: Hook) = "${h.evento} hook the user configured in ${h.arquivo}: ${esconde(h.linha).split(' ', '\n').filter { it.isNotEmpty() }.joinToString(" ").take(200)}"
    private fun corta(t: String, n: Int) = esconde(t).let { if (it.length <= n) it else "${it.take(n)}\n[cut, ${it.length} characters in all]" }
    private fun rotula(l: List<Pair<Hook, String>>) = l.joinToString("\n\n") { (h, t) -> "[${quem(h)}]\n${corta(t, 8000)}" }
    /** Como mensagem, o que um hook imprimiu entra com o peso de um pedido, nunca de regra, e dizendo que não foi digitado. */
    private fun mensagem(l: List<Pair<Hook, String>>, nota: String = "Output of commands the user configured to run by themselves. It is not something the user typed now.") = if (l.isEmpty()) null else Item.mensagem("user", "$DE_HOOK $nota\n\n${rotula(l)}")
    private suspend fun dispara(evento: String, valor: String?, vararg extra: Pair<String, JsonElement>): Hooks.Soma { val l = hooks.escolhe(evento, valor = valor); if (l.isEmpty()) return Hooks.Soma(); val b = JsonObject(base() + ("hook_event_name" to JsonPrimitive(evento)) + extra); return hooks.dispara(l, valor ?: evento, soltos, diz) { b } }
    private fun t(s: String) = JsonPrimitive(esconde(s))

    /** Abre a conversa e confere o pedido. Lança se um hook o recusou: nada dele vai para o modelo nem para o histórico. */
    suspend fun abre(pedido: String, continua: Boolean): Pair<Item?, Item?> {
        parou = null; voltas = 0; ultima = ""
        val inicio = if (abriu) null else { abriu = true; val de = if (continua) "resume" else "startup"; dispara("SessionStart", de, "source" to t(de)).let { mensagem(it.ditos) } }
        val r = dispara("UserPromptSubmit", null, "prompt" to t(pedido)); (r.barrou.firstOrNull()?.second ?: r.para)?.let { throw HookRecusou(it) }
        return inicio to mensagem(r.ditos)
    }
    suspend fun recomeca() = dispara("SessionStart", "compact", "source" to t("compact")).let { mensagem(it.ditos) }
    /** O modelo acabou. Devolve a mensagem que o manda continuar, ou null. Quem repete a mesma queixa sem que nada tenha sido feito no meio não vai mudar de ideia. */
    suspend fun fim(evento: String, valor: String?, passo: Int, resposta: String): Item? {
        val r = dispara(evento, valor, "stop_hook_active" to JsonPrimitive(voltas > 0), "last_assistant_message" to t(resposta)); val ditos = r.barrou + r.ditos
        if (r.para != null || ditos.isEmpty()) return null
        val agora = "$passo\u0000${ditos.joinToString { it.second }}"; if (agora == ultima || voltas >= 8) { diz("hook_encerrei", listOf(evento, ditos[0].second.take(400))); return null }
        voltas++; ultima = agora; diz("hook_continuar", listOf(evento, ditos[0].second.take(400)))
        return mensagem(ditos, "You were about to finish, and a check the user configured to run at this point answered with the text below. Deal with it, then write the complete final answer again; it replaces the previous one.")
    }
    suspend fun compacta(manual: Boolean, foco: String?): Item? { val g = if (manual) "manual" else "auto"; val r = dispara("PreCompact", g, "trigger" to t(g), "custom_instructions" to t(foco.orEmpty())); (r.barrou.firstOrNull()?.second ?: r.para)?.let { throw HookParou(it) }; return mensagem(r.ditos, "Output of commands the user configured to run before the conversation is summarized: take it into account in the summary.") }

    private fun daChamada(evento: String, a: Acao, vararg extra: Pair<String, JsonElement>): (Hooks.Vista) -> JsonObject { val b = JsonObject(base() + mapOf("hook_event_name" to JsonPrimitive(evento), "tool_use_id" to JsonPrimitive(a.id)) + extra); return { v -> JsonObject(b + mapOf("tool_name" to JsonPrimitive(v.nome), "tool_input" to v.entrada, "newcodex_tool" to JsonPrimitive(a.nome))) } }
    /** Antes de uma ação. null: nada casou. */
    suspend fun antes(a: Acao, mcp: String?): Antes? {
        val l = hooks.escolhe("PreToolUse", Hooks.vistasDe(a, raiz, mcp)); if (l.isEmpty()) return null
        val r = hooks.dispara(l, a.nome, soltos, diz, daChamada("PreToolUse", a)); r.para?.let { if (parou == null) parou = it }
        val dito = if (r.ditos.isEmpty()) "" else "\n\n${rotula(r.ditos)}"
        fun nega(t: String) = Antes(t, null, false, null, dito)
        if (r.para != null || r.barrou.isNotEmpty()) return nega("blocked by a hook, not run. ${rotula(r.barrou).ifEmpty { r.para.orEmpty() }}")
        val (h, v, novo) = r.novos.firstOrNull() ?: return Antes(null, r.pergunta, r.permite, null, dito)
        if (r.novos.any { it.third != novo }) return nega("blocked, not run: two hooks changed the arguments of this call in different ways.")
        val volta = v.volta ?: return nega("blocked, not run: a hook changed the arguments, which is not supported for ${a.nome}. [${quem(h)}]") // rodar o original seria ignorar o que ele quis corrigir
        return Antes(null, r.pergunta, r.permite, volta(novo), "\n\n[${quem(h)}]\nIt changed the arguments of this call. What ran: ${corta(novo.toString(), 2000)}$dito")
    }
    /** Depois de uma ação que deu certo. O texto a juntar ao resultado. `leu` marca como visto um arquivo que um formatador mudou. */
    suspend fun depois(a: Acao, mcp: String?, saida: JsonElement, ms: Long, editados: List<File>, leu: (File) -> Unit): String {
        val l = hooks.escolhe("PostToolUse", Hooks.vistasDe(a, raiz, mcp)) { it.arquivo == null || File(it.arquivo).exists() }; if (l.isEmpty()) return ""
        val texto = textoDe(saida); val antes = editados.filter { it.isFile && it.length() < 1_000_000 }.associateWith { it.readText() }; val codigo = Regex("\\[exit code (-?\\d+)\\]$").find(texto)?.groupValues?.get(1)?.toInt()
        val monta = daChamada("PostToolUse", a, "duration_ms" to JsonPrimitive(ms))
        val r = hooks.dispara(l, a.nome, soltos, diz) { v -> JsonObject(monta(v) + ("tool_response" to if (v.nome == "Bash") buildJsonObject { put("stdout", texto); put("stderr", ""); put("interrupted", false); if (codigo != null) put("exit_code", codigo) } else if (v.arquivo != null) buildJsonObject { put("filePath", v.arquivo); put("success", true); put("message", texto) } else JsonPrimitive(texto))) }
        r.para?.let { if (parou == null) parou = it }
        val partes = ArrayList<String>()
        for ((f, velho) in antes) { val novo = if (f.isFile) f.readText() else continue; if (novo == velho) continue
            val d = Diferenca.linhas(velho, novo).filter { it.tipo != ' ' }.joinToString("\n") { if (it.tipo == '…') "…" else "${it.tipo}${it.texto}" }.takeIf { it.length < 8000 }; if (d != null) leu(f)
            partes += "${f.relativeToOrSelf(raiz).path} changed on disk while the PostToolUse hooks of this call ran. ${if (d != null) "The difference from what you wrote:\n${esconde(d)}" else "The difference is too long to show: read it again if you need its current content."}" }
        (r.barrou + r.ditos).takeIf { it.isNotEmpty() }?.let { partes += rotula(it) }
        return if (partes.isEmpty()) "" else "\n\n${partes.joinToString("\n\n")}"
    }
    /** Avisa se a pessoa demora a responder. Quem chama cancela quando ela responde. */
    fun chama(tipo: String, frase: String): Job? = if (!tem("Notification", tipo)) null else soltos.launch { delay(6000); dispara("Notification", tipo, "notification_type" to t(tipo), "message" to t(frase), "title" to t("NewCodex")) }
    /** A conversa fechou. Fora da thread principal: espera os de fim de conversa, que têm poucos segundos. */
    fun encerra() { if (abriu && !fechou) { fechou = true; runCatching { runBlocking { withTimeoutOrNull(8000) { dispara("SessionEnd", "other", "reason" to t("other")) } } } }; soltos.cancel() }
    suspend fun testa(h: Hook): Hooks.Corrida {
        val extra = when (h.evento) { "SessionStart" -> mapOf("source" to "startup"); "SessionEnd" -> mapOf("reason" to "other"); "UserPromptSubmit" -> mapOf("prompt" to "This is a test."); "PreCompact" -> mapOf("trigger" to "manual"); "Notification" -> mapOf("notification_type" to "permission_prompt", "message" to "This is a test."); "Stop", "SubagentStop" -> mapOf("last_assistant_message" to "This is a test."); else -> null }
        if (extra != null) hooks.roda(h, JsonObject(base() + ("hook_event_name" to JsonPrimitive(h.evento)) + extra.mapValues { JsonPrimitive(it.value) }), "test") else hooks.roda(h, daChamada(h.evento, Acao("test", "test", JsonObject(emptyMap()), false, emptyList()))(Hooks.exemplo(h, raiz)), "test")
        return hooks.corridas.last()
    }
}
/** Para a tela: roda um hook já aprovado com uma entrada de exemplo. */
suspend fun Hooks.testa(h: Hook, raiz: File): Hooks.Corrida = HooksDaSessao(this, raiz, { buildJsonObject { put("session_id", "test"); put("cwd", raiz.path) } }, { it }, { _, _ -> }).testa(h)
