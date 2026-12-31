package dev.newcodex.nucleo

import java.io.File
import java.io.IOException
import java.util.UUID
import java.util.concurrent.ConcurrentHashMap
import java.util.concurrent.atomic.AtomicInteger
import kotlinx.coroutines.*
import kotlinx.serialization.json.*

// Agentes de fora, cada um com o login e as ferramentas dele, rodando no Linux do celular. É o src/acp/ em Kotlin: o que um deles pede para
// fazer vira uma ação nossa e passa pelas mesmas regras e pela mesma aprovação (Sessao.recusa), mas quem executa é ele.

private fun JsonObject.txt(k: String) = (this[k] as? JsonPrimitive)?.contentOrNull
private fun JsonObject.lista(k: String) = (this[k] as? JsonArray).orEmpty().mapNotNull { it as? JsonObject }
private fun entreAspas(s: String) = "'" + s.replace("'", "'\\''") + "'"

/** O que um agente quer fazer ou fez. O Claude Code diz `nome` e `args`; no ACP vêm o tipo, o diff e os lugares. O título é texto dele: por ele nada é decidido. */
class Pedido(val id: String, val nome: String? = null, val args: JsonObject = JsonObject(emptyMap()), val acp: JsonObject = JsonObject(emptyMap()))
class Decisao(val ok: Boolean, val motivo: String = "", val args: JsonObject? = null, val sempre: Boolean = false)

interface Ouvinte {
    fun texto(pedaco: String)
    fun raciocinio(pedaco: String)
    fun acao(p: Pedido)
    fun acabou(id: String, ok: Boolean, saida: String)
    fun plano(passos: List<Passo>)
    suspend fun permissao(p: Pedido): Decisao
}

/** O agente pede login: quem o faz é a pessoa, no programa dele. */
class PedeLogin(val agente: String) : IOException("$agente is not signed in")

/** Ele recusou, caiu ou bateu num limite: `message` é o que ele disse. */
class AgenteFalhou(val agente: String, dito: String) : IOException(dito)

/** `mb`: quanto ocupa, medido na instalação de x86_64 de 31/12/2026. `entra`: o comando do próprio programa que faz o login. */
class Agente(val id: String, val nome: String, val mb: Int, val instala: String, private val prova: String, internal val abre: String, val entra: String?, val modelos: List<String> = emptyList(), val esforcos: List<String> = emptyList()) {
    internal val ehClaude get() = id == "claude"
    val confere get() = "${prova.substringAfterLast('/')} --version"
    fun em(l: Linux) = l.raiz.resolve(prova).let { it.exists() || java.nio.file.Files.isSymbolicLink(it.toPath()) }
    /** Como aparece entre os modelos. O slug começa com "@": nunca vai a um provedor nosso. */
    fun comoModelos() = (listOf("") + modelos).map { Modelo("@$id" + if (it.isEmpty()) "" else ":$it", 200_000, esforcos) }

    companion object {
        private const val NPM = "apk add --no-cache nodejs npm git bash ripgrep && npm install -g --no-fund --no-audit"
        val TODOS = listOf(
            // O pacote oficial para Alpine, com a chave conferida: https://code.claude.com/docs/en/setup. A chave de API sai do ambiente: com ela, cobraria por uso em vez de usar a assinatura.
            Agente("claude", "Claude Code", 310, "apk add --no-cache bash curl git ripgrep && curl -fsSL -o /tmp/claude-code.rsa.pub https://downloads.claude.ai/keys/claude-code.rsa.pub && echo '395759c1f7449ef4cdef305a42e820f3c766d6090d142634ebdb049f113168b6  /tmp/claude-code.rsa.pub' | sha256sum -c && mv /tmp/claude-code.rsa.pub /etc/apk/keys/ && { grep -q claude-code/apk /etc/apk/repositories || echo https://downloads.claude.ai/claude-code/apk/stable >> /etc/apk/repositories; } && apk add --no-cache claude-code",
                "usr/bin/claude", "unset CLAUDECODE ANTHROPIC_API_KEY; export SHELL=/bin/bash CLAUDE_CODE_ENABLE_TODO_TOOLS=1 CLAUDE_CODE_ENABLE_TASKS=0; exec claude", "claude auth login", listOf("fable", "opus", "sonnet", "haiku"), listOf("low", "medium", "high", "xhigh", "max")),
            Agente("codex", "Codex", 435, "$NPM @agentclientprotocol/codex-acp", "usr/local/bin/codex-acp", "exec codex-acp", "/usr/local/lib/node_modules/@agentclientprotocol/codex-acp/node_modules/.bin/codex login --device-auth"),
            Agente("gemini", "Gemini CLI", 125, "$NPM @google/gemini-cli", "usr/local/bin/gemini", "exec gemini --acp",
                "printf 'Gemini API key (aistudio.google.com/apikey): '; read -r k; mkdir -p ~/.gemini; printf 'GEMINI_API_KEY=%s\\n' \"\$k\" > ~/.gemini/.env; [ -f ~/.gemini/settings.json ] || echo '{\"security\":{\"auth\":{\"selectedType\":\"gemini-api-key\"}}}' > ~/.gemini/settings.json; echo OK"),
            // Sem isto ele edita e roda comandos sem perguntar.
            Agente("opencode", "OpenCode", 840, "$NPM --allow-scripts=opencode-ai opencode-ai", "usr/local/bin/opencode", "export OPENCODE_CONFIG_CONTENT='{\"permission\":{\"edit\":\"ask\",\"bash\":\"ask\",\"webfetch\":\"ask\",\"external_directory\":\"ask\"},\"autoupdate\":false}'; exec opencode acp", null),
        )
        fun de(slug: String?): Agente? = if (slug?.startsWith("@") == true) TODOS.firstOrNull { it.id == slug.drop(1).substringBefore(':') } else null
        fun nomeDe(slug: String): String = de(slug)?.let { a -> a.nome + slug.substringAfter(':', "").let { if (it.isEmpty()) "" else " · $it" } } ?: slug
    }
}

/** Uma conversa aberta com um agente. Um pedido por vez; cancelar a corrotina o interrompe, e a conversa continua no próximo. */
interface Convidado {
    /** O nome dela para ele: guardado, continua mesmo com o app fechado e aberto de novo. */
    var conversa: String?
    suspend fun fala(texto: String, imagens: List<String>, ouvinte: Ouvinte): String
    /** Um recado no meio do trabalho. false: ele não aceita, e fica para depois. */
    fun recado(texto: String, imagens: List<String>): Boolean
    /** Encerra o programa e guarda a conversa: parado, ele ocupa centenas de megabytes. */
    fun dorme()
}

/** O que ele precisa saber deste lugar. Curto: ele já tem as instruções dele. */
internal fun apresenta(ambiente: Ambiente) = "You are in a conversation hosted by NewCodex, an app on an Android phone where the user works with several agents on the project in the current folder. You keep your own tools and judgment. Another agent may have worked on the same files, so read a file again before you rely on what you remember of it. Follow the project's AGENTS.md or CLAUDE.md, if there is one. The user reads your answers on a small screen.\n\n${ambiente.paraModelo().replace("start a server with background", "start a server in the background", true).replace(" and check_page opens it for you", "")}"

// ---------- o que ele quer fazer, com os nossos nomes ----------

private fun args(vararg a: Pair<String, JsonElement?>) = JsonObject(a.mapNotNull { (k, v) -> v?.takeIf { it !is JsonNull }?.let { k to it } }.toMap())

/** As ações nossas que equivalem à dele, ou vazio quando não há equivalente e só resta perguntar à pessoa. O mesmo que `traduz` em src/acp/convidados.mjs. */
internal fun traduz(p: Pedido): List<Pair<String, Args>> {
    val a = p.args
    if (p.nome != null) return listOfNotNull(when (p.nome) {
        "Bash" -> "shell" to args("command" to a["command"])
        "Write" -> "write_file" to args("path" to a["file_path"], "content" to a["content"])
        "Edit" -> "edit_file" to args("path" to a["file_path"], "old_text" to a["old_string"], "new_text" to a["new_string"], "replace_all" to a["replace_all"])
        "NotebookEdit" -> "write_file" to args("path" to a["notebook_path"], "content" to (a["new_source"] ?: JsonPrimitive("")))
        "Read" -> "read_file" to args("path" to a["file_path"], "offset" to a["offset"], "limit" to a["limit"])
        "Glob" -> if (a.txt("path") != null) "search" to args("pattern" to JsonPrimitive(""), "path" to a["path"], "glob" to a["pattern"]) else "find_files" to args("glob" to a["pattern"])
        "Grep" -> "search" to args("pattern" to a["pattern"], "path" to a["path"], "glob" to a["glob"])
        else -> null
    })
    val tipo = p.acp.txt("kind")
    if (tipo == "execute") { // antes do diff: um comando que traz um continua sendo um comando
        val c = (p.acp["rawInput"] as? JsonObject)?.get("command").let { c -> if (c is JsonArray) c.joinToString(" ") { textoDe(it) } else textoDe(c) }
        return if (c.isEmpty()) emptyList() else listOf("shell" to args("command" to JsonPrimitive(c)))
    }
    val diffs = p.acp.lista("content").filter { it.txt("type") == "diff" && it.txt("path") != null }
    if (diffs.isNotEmpty()) return diffs.map { d -> val novo = JsonPrimitive(d.txt("newText").orEmpty()); if (d.txt("oldText").isNullOrEmpty()) "write_file" to args("path" to d["path"], "content" to novo) else "edit_file" to args("path" to d["path"], "old_text" to d["oldText"], "new_text" to novo) }
    val onde = p.acp.lista("locations").mapNotNull { it.txt("path") }.filter { it.startsWith("/") }
    return when (tipo) { "read" -> onde.map { "read_file" to args("path" to JsonPrimitive(it)) }; "delete" -> onde.map { "delete_file" to args("path" to JsonPrimitive(it)) }; "edit" -> onde.map { "write_file" to args("path" to JsonPrimitive(it), "content" to JsonPrimitive("")) }; else -> emptyList() }
}
/** Como a ação aparece quando não é uma das nossas. */
internal fun titulo(p: Pedido) = limpa(p.nome ?: p.acp.txt("title") ?: p.acp.txt("kind") ?: "?").take(200)
internal fun detalhe(p: Pedido) = if (p.nome != null) p.args else p.acp["rawInput"] as? JsonObject ?: JsonObject(emptyMap())

/** O que os dois têm em comum: o pedido em andamento. As perguntas à pessoa vivem no escopo dele e somem se ele for interrompido. */
private class Vez(val o: Ouvinte, val escopo: CoroutineScope) {
    val fim = CompletableDeferred<Unit>()
    val texto = StringBuilder()
    fun diz(t: String) { texto.append(t); o.texto(t) }
    suspend fun permissao(p: Pedido): Decisao = escopo.async { o.permissao(p) }.await()
}

// ---------- Claude Code ----------

/** O Claude Code como foi publicado, por `claude -p` com stream-json: https://code.claude.com/docs/en/headless. O login é dele, e o app não o vê nem o recebe. */
internal class ClaudeCode(private val ambiente: Ambiente, private val pasta: File, private val abre: String, private val modelo: String?, private val esforco: String?, override var conversa: String?) : Convidado {
    private var programa: Falante? = null
    private var ponte: Ponte? = null
    private var rascunho: File? = null
    @Volatile private var vez: Vez? = null
    @Volatile private var semLogin = false
    @Volatile private var respondeu = false
    private val acoes = ConcurrentHashMap.newKeySet<String>()
    private val recados = ConcurrentHashMap.newKeySet<String>()

    @Synchronized private fun liga() {
        if (programa != null) return
        val regras = apresenta(ambiente)
        val aprova = buildJsonArray { addJsonObject { put("name", "approve"); put("description", "Ask the user of NewCodex for permission."); putJsonObject("inputSchema") { put("type", "object"); putJsonObject("properties") { putJsonObject("tool_name") { put("type", "string") }; putJsonObject("input") { put("type", "object") }; putJsonObject("tool_use_id") { put("type", "string") } }; putJsonArray("required") { add("tool_name"); add("input") } } } }
        val p = Ponte(aprova, { m -> if (m.txt("hook_event_name") != "SubagentStart") JsonObject(emptyMap()) else buildJsonObject { putJsonObject("hookSpecificOutput") { put("hookEventName", "SubagentStart"); put("additionalContext", regras) } } }) { _, a -> permite(a) }.also { ponte = it }
        val (aqui, la) = ambiente.rascunho(); rascunho = aqui
        // Por arquivo, e não na linha de comando: o endereço é secreto.
        aqui.resolve("mcp.json").writeText(buildJsonObject { putJsonObject("mcpServers") { putJsonObject("newcodex") { put("type", "http"); put("url", p.url); put("timeout", 86_400_000) } } }.toString()) // sem isto ele desiste de uma aprovação depois de 5 minutos
        aqui.resolve("ajustes.json").writeText(buildJsonObject { putJsonObject("hooks") { putJsonArray("SubagentStart") { addJsonObject { putJsonArray("hooks") { addJsonObject { put("type", "http"); put("url", p.url); put("timeout", 10) } } } } } }.toString()) // os subagentes dele não recebem o system prompt
        aqui.resolve("regras.md").writeText(regras)
        // As configurações do projeto ficam de fora: em -p, os hooks e servidores de um repositório clonado rodariam sem perguntar.
        val opcoes = listOf("-p", "--input-format", "stream-json", "--output-format", "stream-json", "--verbose", "--include-partial-messages", "--permission-mode", "manual", "--setting-sources", "user", "--strict-mcp-config", "--mcp-config", "$la/mcp.json", "--settings", "$la/ajustes.json", "--append-system-prompt-file", "$la/regras.md", "--permission-prompt-tool", "mcp__newcodex__approve") +
            (modelo?.let { listOf("--model", it) } ?: emptyList()) + (esforco?.let { listOf("--effort", it) } ?: emptyList()) + (conversa?.let { listOf("--resume", it) } ?: emptyList())
        respondeu = false
        lateinit var este: Falante
        val nasceu = CompletableDeferred<Unit>()
        este = Falante(ambiente, "$abre ${opcoes.joinToString(" ", transform = ::entreAspas)}", pasta, { l -> if (!nasceu.isCompleted || programa === este) runCatching { Json.parseToJsonElement(l) as? JsonObject }.getOrNull()?.let(::chegou) }) { motivo ->
            synchronized(this) { if (nasceu.isCompleted && programa !== este) return@Falante; larga() }
            vez?.fim?.completeExceptionally(IOException("Claude Code closed ($motivo)"))
        }
        programa = este; nasceu.complete(Unit)
    }

    private suspend fun permite(a: JsonObject): String {
        val nome = a.txt("tool_name").orEmpty()
        val d = vez?.permissao(Pedido(a.txt("tool_use_id") ?: UUID.randomUUID().toString(), nome, a.obj("input") ?: JsonObject(emptyMap()))) ?: Decisao(false, "There is no message being answered.")
        return buildJsonObject { put("behavior", if (d.ok) "allow" else "deny"); if (!d.ok) put("message", d.motivo.ifEmpty { "The user denied this action." }) else d.args?.let { put("updatedInput", it) } }.toString()
    }

    private fun chegou(m: JsonObject) {
        m.txt("session_id")?.let { conversa = it }
        val v = vez ?: return
        val filho = m.txt("parent_tool_use_id") != null
        when (m.txt("type")) {
            "stream_event" -> if (!filho) {
                val e = m.obj("event"); val d = e?.obj("delta")
                if (e?.txt("type") == "content_block_start" && e.obj("content_block")?.txt("type") == "text" && v.texto.isNotEmpty()) v.diz("\n\n")
                if (d?.txt("type") == "text_delta") { respondeu = true; v.diz(d.txt("text").orEmpty()) } else if (d?.txt("type") == "thinking_delta") v.o.raciocinio(d.txt("thinking").orEmpty())
            }
            "assistant" -> {
                if (m.txt("error") == "authentication_failed") semLogin = true
                for (b in m.obj("message")?.lista("content").orEmpty()) if (b.txt("type") == "tool_use") {
                    respondeu = true
                    val nome = b.txt("name").orEmpty(); val a = b.obj("input") ?: JsonObject(emptyMap())
                    if (nome == "TodoWrite") v.o.plano(a.lista("todos").map { Passo(it.txt("content").orEmpty(), it.txt("status").orEmpty()) })
                    else if (nome != "AskUserQuestion") { acoes += b.txt("id").orEmpty(); v.o.acao(Pedido(b.txt("id").orEmpty(), nome, a)) }
                }
            }
            "user" -> for (b in m.obj("message")?.lista("content").orEmpty()) if (b.txt("type") == "tool_result" && acoes.remove(b.txt("tool_use_id"))) v.o.acabou(b.txt("tool_use_id")!!, !b.sim("is_error"), textoDe(b["content"]))
            "result" -> {
                if (m.sim("is_error") || m.txt("subtype").let { it != null && it != "success" }) {
                    v.fim.completeExceptionally(if (semLogin) PedeLogin("Claude Code") else IOException(limpa(m.txt("result") ?: textoDe((m["errors"] as? JsonArray)?.joinToString("; ") { textoDe(it) }?.let(::JsonPrimitive)).ifEmpty { m.txt("subtype").orEmpty() }).take(600)))
                    return
                }
                if (v.texto.isBlank()) m.txt("result")?.takeIf { it.isNotBlank() }?.let(v::diz)
                // Um recado que ele só viu depois do fim começa outra resposta: ela ainda é deste pedido.
                (m["user_message_uuids"] as? JsonArray)?.forEach { recados.remove(textoDe(it)) }; m.txt("user_message_uuid")?.let { recados.remove(it) }
                if (recados.isEmpty()) v.fim.complete(Unit) else { recados.clear(); v.escopo.launch { delay(20_000); v.fim.complete(Unit) } }
            }
        }
    }

    private fun manda(texto: String, imagens: List<String>, uuid: String? = null) = programa?.escreve(buildJsonObject {
        put("type", "user"); put("parent_tool_use_id", JsonNull)
        putJsonObject("message") { put("role", "user"); if (imagens.isEmpty()) put("content", texto) else putJsonArray("content") {
            addJsonObject { put("type", "text"); put("text", texto) }
            for (i in imagens) addJsonObject { put("type", "image"); putJsonObject("source") { put("type", "base64"); put("media_type", i.substringAfter("data:").substringBefore(';')); put("data", i.substringAfter("base64,")) } }
        } }
        if (uuid != null) { put("uuid", uuid); put("priority", "next") }
    }) ?: throw IOException("Claude Code closed")

    override fun recado(texto: String, imagens: List<String>): Boolean {
        if (vez == null) return false
        val u = UUID.randomUUID().toString(); recados += u
        return runCatching { manda(texto, imagens, u) }.isSuccess.also { if (!it) recados -= u }
    }

    override suspend fun fala(texto: String, imagens: List<String>, ouvinte: Ouvinte): String {
        val retomando = programa == null && conversa != null
        try { return umaVez(texto, imagens, ouvinte) } catch (e: IOException) {
            // Ele não guardou aquela conversa (interrompido antes da primeira resposta, por exemplo): começa outra.
            if (!retomando || respondeu || e is PedeLogin) throw e
            dorme(); conversa = null
            return umaVez(texto, imagens, ouvinte)
        }
    }
    private suspend fun umaVez(texto: String, imagens: List<String>, ouvinte: Ouvinte): String = coroutineScope {
        val v = Vez(ouvinte, this); vez = v; semLogin = false; acoes.clear(); recados.clear()
        try {
            withContext(Dispatchers.IO) { liga(); manda(texto, imagens) }
            v.fim.await()
            v.texto.toString()
        } catch (e: Throwable) { withContext(NonCancellable + Dispatchers.IO) { dorme() }; throw e } finally { vez = null; coroutineContext.cancelChildren() }
    }

    @Synchronized private fun larga(): Falante? { val p = programa; programa = null; ponte?.close(); ponte = null; rascunho?.deleteRecursively(); rascunho = null; return p }
    override fun dorme() { larga()?.fecha() }
}

// ---------- ACP ----------

/** Um agente que fala o Agent Client Protocol, versão 1: https://agentclientprotocol.com/protocol/v1/overview. */
internal class Acp(private val nome: String, private val ambiente: Ambiente, private val pasta: File, private val abre: String, override var conversa: String?) : Convidado {
    private class ErroRpc(mensagem: String, val codigo: Int) : IOException(mensagem)
    private var programa: Falante? = null
    @Volatile private var pronto = false
    @Volatile private var imagensServem = false
    @Volatile private var vez: Vez? = null
    @Volatile private var parou = false
    private var mensagem: String? = null
    private val ids = AtomicInteger()
    private val esperas = ConcurrentHashMap<Int, CompletableDeferred<JsonObject>>()
    /** O que já se sabe de cada ação: as atualizações trazem só o que mudou. */
    private val acoes = ConcurrentHashMap<String, JsonObject>()

    private fun manda(m: JsonObject) = (programa ?: throw IOException("$nome closed")).escreve(JsonObject(mapOf("jsonrpc" to JsonPrimitive("2.0")) + m))
    private suspend fun pede(metodo: String, p: JsonObject, prazo: Long = Long.MAX_VALUE): JsonObject {
        val id = ids.incrementAndGet(); val r = CompletableDeferred<JsonObject>().also { esperas[id] = it }
        try {
            withContext(Dispatchers.IO) { manda(buildJsonObject { put("id", id); put("method", metodo); put("params", p) }) }
            return withTimeoutOrNull(prazo) { r.await() } ?: throw IOException("$nome did not answer to $metodo")
        } finally { esperas -= id }
    }

    private fun chegou(m: JsonObject) {
        val metodo = m.txt("method"); val id = m["id"]
        if (metodo == null) { val r = (id as? JsonPrimitive)?.intOrNull?.let { esperas[it] } ?: return; m.obj("error")?.let { e -> r.completeExceptionally(ErroRpc(limpa(e.txt("message").orEmpty()).take(600), e.inteiro("code") ?: 0)) } ?: r.complete(m.obj("result") ?: JsonObject(emptyMap())); return }
        val p = m.obj("params") ?: JsonObject(emptyMap())
        if (id == null) { if (metodo == "session/update" && p.txt("sessionId") == conversa) p.obj("update")?.let(::ouve); return }
        val v = vez
        fun responde(r: JsonObject) { runCatching { manda(JsonObject(mapOf("id" to id) + r)) } }
        if (metodo != "session/request_permission") return responde(buildJsonObject { putJsonObject("error") { put("code", -32601); put("message", "Method not found") } })
        val cancelado = buildJsonObject { putJsonObject("result") { putJsonObject("outcome") { put("outcome", "cancelled") } } }
        if (v == null || parou || p.txt("sessionId") != conversa) return responde(cancelado)
        val acao = junta(p.obj("toolCall") ?: JsonObject(emptyMap()))
        v.escopo.launch {
            val d = try { v.o.permissao(Pedido(acao.txt("toolCallId").orEmpty(), acp = acao)) } catch (e: CancellationException) { withContext(NonCancellable + Dispatchers.IO) { responde(cancelado) }; throw e }
            // "Permitir sempre" valeria para o que a pessoa não viu: só vai se ela escolheu isso, ou se não houver outra opção.
            val tipos = if (!d.ok) listOf("reject_once", "reject_always") else if (d.sempre) listOf("allow_always", "allow_once") else listOf("allow_once", "allow_always")
            val opcao = tipos.firstNotNullOfOrNull { t -> p.lista("options").firstOrNull { it.txt("kind") == t } }
            withContext(Dispatchers.IO) { responde(if (opcao == null) cancelado else buildJsonObject { putJsonObject("result") { putJsonObject("outcome") { put("outcome", "selected"); put("optionId", opcao["optionId"]!!) } } }) }
        }
    }

    private fun junta(u: JsonObject): JsonObject {
        val id = u.txt("toolCallId").orEmpty()
        val antes = if (u.txt("sessionUpdate") == "tool_call") emptyMap() else acoes[id] ?: emptyMap() // uma ação nova não herda nada de outra com o mesmo id
        return JsonObject(antes + u.filter { (k, v) -> k != "sessionUpdate" && v !is JsonNull }).also { acoes[id] = it }
    }

    private fun ouve(u: JsonObject) {
        val v = vez ?: return
        fun bloco(c: JsonObject?) = c?.txt("text") ?: c?.obj("resource")?.txt("text").orEmpty()
        when (u.txt("sessionUpdate")) {
            "agent_message_chunk" -> { val t = bloco(u.obj("content")); val qual = u.txt("messageId")
                if (t.isNotEmpty()) v.diz((if (qual != null && mensagem != null && mensagem != qual && v.texto.isNotEmpty()) "\n\n" else "") + t); if (qual != null) mensagem = qual }
            "agent_thought_chunk" -> v.o.raciocinio(bloco(u.obj("content")))
            "tool_call", "tool_call_update" -> {
                val a = junta(u); val id = a.txt("toolCallId").orEmpty()
                v.o.acao(Pedido(id, acp = a))
                val estado = u.txt("status")
                if (estado == "completed" || estado == "failed") {
                    acoes -= id
                    v.o.acabou(id, estado == "completed", a.lista("content").mapNotNull { c -> if (c.txt("type") == "content") bloco(c.obj("content")) else null }.filter { it.isNotEmpty() }.joinToString("\n").ifEmpty { (a["rawOutput"] as? JsonPrimitive)?.contentOrNull.orEmpty() })
                }
            }
            "plan" -> v.o.plano(u.lista("entries").map { Passo(it.txt("content").orEmpty(), it.txt("status").orEmpty()) })
        }
    }

    /** true se a conversa é nova: ele ainda não sabe onde está. */
    private suspend fun liga(): Boolean {
        if (pronto) return false
        withContext(Dispatchers.IO) { synchronized(this@Acp) {
            lateinit var este: Falante; var nasceu = false
            este = Falante(ambiente, abre, pasta, { l -> runCatching { Json.parseToJsonElement(l) as? JsonObject }.getOrNull()?.let(::chegou) }) { motivo ->
                synchronized(this@Acp) { if (nasceu && programa !== este) return@Falante; programa = null; pronto = false }
                val e = IOException("$nome closed ($motivo)"); esperas.values.forEach { it.completeExceptionally(e) }
            }
            programa = este; nasceu = true
        } }
        val prazo = 120_000L // no celular, o Node e o proot demoram a abrir
        val i = pede("initialize", buildJsonObject { put("protocolVersion", 1); putJsonObject("clientInfo") { put("name", "newcodex"); put("title", "NewCodex"); put("version", Dados.versao) }; putJsonObject("clientCapabilities") { putJsonObject("fs") { put("readTextFile", false); put("writeTextFile", false) }; put("terminal", false) } }, prazo)
        if (i.inteiro("protocolVersion") != 1) throw IOException("$nome speaks version ${i["protocolVersion"]} of ACP, and this app speaks 1")
        val pode = i.obj("agentCapabilities"); imagensServem = pode?.obj("promptCapabilities")?.sim("image") == true
        val onde = buildJsonObject { put("cwd", pasta.path); putJsonArray("mcpServers") {} }
        conversa?.takeIf { pode?.obj("sessionCapabilities")?.obj("resume") != null }?.let { c ->
            try { pede("session/resume", JsonObject(onde + ("sessionId" to JsonPrimitive(c))), prazo); pronto = true; return false } catch (_: ErroRpc) { /* não guardou: começa outra */ }
        }
        try { conversa = pede("session/new", onde, prazo).txt("sessionId") } catch (e: ErroRpc) { throw if (e.codigo == -32000) PedeLogin(nome) else e }
        pronto = true
        return true
    }

    override fun recado(texto: String, imagens: List<String>) = false // o ACP 1 não tem como: fica para o próximo pedido

    override suspend fun fala(texto: String, imagens: List<String>, ouvinte: Ouvinte): String = coroutineScope {
        val v = Vez(ouvinte, this); parou = false; mensagem = null; acoes.clear()
        try {
            vez = v
            val nova = liga()
            val pedido = async(start = CoroutineStart.UNDISPATCHED) { pede("session/prompt", buildJsonObject {
                put("sessionId", conversa)
                putJsonArray("prompt") {
                    addJsonObject { put("type", "text"); put("text", if (nova) "${apresenta(ambiente)}\n\nThe user says:\n$texto" else texto) }
                    if (imagensServem) for (i in imagens) addJsonObject { put("type", "image"); put("mimeType", i.substringAfter("data:").substringBefore(';')); put("data", i.substringAfter("base64,")) }
                }
            }) }
            val r = pedido.await()
            if (r.txt("stopReason") == "refusal") throw IOException("$nome refused to answer")
            v.texto.toString()
        } catch (e: Throwable) {
            // Pede para parar e encerra: a conversa ele retoma no próximo pedido, e nada fica rodando escondido.
            parou = true
            withContext(NonCancellable + Dispatchers.IO) { if (pronto && e is CancellationException) { runCatching { manda(buildJsonObject { put("method", "session/cancel"); putJsonObject("params") { put("sessionId", conversa) } }) }; delay(500) }; dorme() }
            throw e
        } finally { vez = null; coroutineContext.cancelChildren() }
    }

    override fun dorme() { val p = synchronized(this) { programa.also { programa = null; pronto = false } }; p?.fecha() }
}
