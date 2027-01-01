package dev.newcodex.nucleo

import java.io.File
import java.io.IOException
import java.util.concurrent.ConcurrentHashMap
import java.util.concurrent.atomic.AtomicInteger
import kotlinx.coroutines.*
import kotlinx.serialization.json.*

// Agentes de fora, por ACP, cada um com o login e as ferramentas dele, rodando no Linux do celular. É o src/acp/ em Kotlin: o que um deles pede para
// fazer vira uma ação nossa e passa pelas mesmas regras e pela mesma aprovação (Sessao.recusa), mas quem executa é ele.

private fun JsonObject.txt(k: String) = (this[k] as? JsonPrimitive)?.contentOrNull
private fun JsonObject.lista(k: String) = (this[k] as? JsonArray).orEmpty().mapNotNull { it as? JsonObject }
internal fun entreAspas(s: String) = "'" + s.replace("'", "'\\''") + "'"

/** O que um agente quer fazer ou fez: o tipo, o diff e os lugares. O título é texto dele: por ele nada é decidido. */
class Pedido(val id: String, val acp: JsonObject)
class Decisao(val ok: Boolean, val sempre: Boolean = false)

interface Ouvinte {
    fun texto(pedaco: String)
    fun raciocinio(pedaco: String)
    fun acao(p: Pedido)
    /** `imagem`: a que ele fez, como endereço "data:". */
    fun acabou(id: String, ok: Boolean, saida: String, imagem: String? = null)
    fun plano(passos: List<Passo>)
    suspend fun permissao(p: Pedido): Decisao
    /** A saída de uma ação, enquanto ela roda. */
    fun saida(id: String, pedaco: String) {}
    /** Uma resposta por pergunta; null deixa com ele. */
    suspend fun responde(perguntas: List<Questao>): List<String?> = perguntas.map { null }
    fun gastou(dolares: Double) {}
    /** O provedor dele falhou, e ele tenta de novo. */
    fun tentaDeNovo(erro: String, emMs: Long) {}
    fun aviso(chave: String) {}
    /** O recado não entrou no trabalho em andamento: é um pedido novo. */
    fun sobrou(texto: String, imagens: List<String>) {}
}

/** O agente pede login: quem o faz é a pessoa, no programa dele. */
class PedeLogin(val agente: String) : IOException("$agente is not signed in")

/** Ele recusou, caiu ou bateu num limite: `message` é o que ele disse. */
class AgenteFalhou(val agente: String, dito: String, causa: Throwable? = null) : IOException(dito, causa)

/** `mb`: quanto ocupa, medido na instalação de x86_64 de 31/12/2026. `entra`: o comando do próprio programa que faz o login. */
class Agente(val id: String, val nome: String, val mb: Int, val instala: String, private val prova: String, internal val abre: String, val entra: String?, val tira: String = "", /** O modo em que ele pede licença para tudo, planejando ou não. null: ele não tem modos. */ internal val modo: (Boolean) -> String? = { null }) {
    val confere get() = "${prova.substringAfterLast('/')} --version"
    fun em(l: Linux) = l.raiz.resolve(prova).let { it.exists() || java.nio.file.Files.isSymbolicLink(it.toPath()) }
    /** Como aparece entre os modelos. O slug de um agente começa com "@"; o Claude é um modelo como os outros, com as nossas ferramentas. */
    fun comoModelos() = if (id == "claude") ClaudeDoPlano.TODOS else listOf(Modelo("@$id", 200_000))
    /** Como a pessoa o abre no terminal, com a tela dele. */
    val naTela get() = if (id == "codex") CODEX else id
    /** O mesmo, na última conversa desta pasta. */
    val retoma get() = naTela + when (id) { "codex" -> " resume --last"; "gemini" -> " --resume latest"; else -> " --continue" }
    /** As contas dele se ligam pelo app, sem terminal. */
    val temContas get() = id == "codex" || id == "opencode"

    companion object {
        private const val DO_CODEX = "/usr/local/lib/node_modules/@agentclientprotocol/codex-acp/node_modules/.bin/codex"
        /** A caixa de proteção dele (bubblewrap) não funciona no celular: sem isto, todo comando falha. Ele pergunta quando julga preciso; não há mais o modo que pergunta sempre. */
        const val CODEX = "$DO_CODEX -s danger-full-access -a on-request"
        const val RETOMA_NEWCODEX = "newcodex resume"
        /** O NewCodex do computador, na primeira vez instalado do npm. */
        const val NEWCODEX = "command -v newcodex >/dev/null || { apk add --no-cache nodejs npm git bash ripgrep python3 && npm install -g --no-fund --no-audit newcodex; } && newcodex"
        private const val NPM = "apk add --no-cache nodejs npm git bash ripgrep && npm install -g --no-fund --no-audit"
        val TODOS = listOf(
            // O pacote oficial para Alpine, com a chave conferida: https://code.claude.com/docs/en/setup. Ele só serve de motor para o Claude da assinatura (ClaudeDoPlano.kt).
            // O canal é o latest, o mesmo de que fala o aviso de versão nova dele: o stable fica dias atrás, e o aviso não sairia nunca. Serve também para atualizar.
            Agente("claude", "Claude Code", 310, "apk add --no-cache bash curl git ripgrep && curl -fsSL -o /tmp/claude-code.rsa.pub https://downloads.claude.ai/keys/claude-code.rsa.pub && echo '395759c1f7449ef4cdef305a42e820f3c766d6090d142634ebdb049f113168b6  /tmp/claude-code.rsa.pub' | sha256sum -c && mv /tmp/claude-code.rsa.pub /etc/apk/keys/ && sed -i '/claude-code.apk/d' /etc/apk/repositories && echo https://downloads.claude.ai/claude-code/apk/latest >> /etc/apk/repositories && apk add --no-cache --upgrade claude-code",
                "usr/bin/claude", "", "claude auth login", "apk del claude-code"),
            Agente("codex", "Codex", 435, "$NPM @agentclientprotocol/codex-acp", "usr/local/bin/codex-acp", "export CODEX_ACP_EXTERNAL_SANDBOX=true INITIAL_AGENT_MODE=external-sandbox CODEX_CONFIG='{\"mcp_servers\":{\"newcodex\":{\"default_tools_approval_mode\":\"approve\",\"tool_timeout_sec\":86400}}}'; exec codex-acp", "$DO_CODEX login --device-auth", "npm uninstall -g @agentclientprotocol/codex-acp",
                // Sem isto todo comando dele falha: ele monta a própria caixa de proteção (bubblewrap), que o celular não permite. Neste modo ele conta com a
                // do hospedeiro, que aqui é a do Android para o app inteiro, e pede licença para cada comando que não seja de leitura e para cada edição.
                { "external-sandbox" }),
            Agente("gemini", "Gemini CLI", 125, "$NPM @google/gemini-cli", "usr/local/bin/gemini", "exec gemini --acp",
                "printf 'Gemini API key (aistudio.google.com/apikey): '; read -r k; mkdir -p ~/.gemini; printf 'GEMINI_API_KEY=%s\\n' \"\$k\" > ~/.gemini/.env; [ -f ~/.gemini/settings.json ] || echo '{\"security\":{\"auth\":{\"selectedType\":\"gemini-api-key\"}}}' > ~/.gemini/settings.json; echo OK", "npm uninstall -g @google/gemini-cli"),
            // Só serve de motor para os modelos das contas dele (DoOpenCode.kt).
            Agente("opencode", "OpenCode", 840, "$NPM --allow-scripts=opencode-ai opencode-ai", "usr/local/bin/opencode", "", null, "npm uninstall -g opencode-ai"),
        )
        fun de(slug: String?): Agente? = if (slug?.startsWith("@") == true) TODOS.firstOrNull { it.id == slug.drop(1).substringBefore('/') } else null
        /** O modelo dele, no nome que ele usa. "": o que ele escolher. */
        fun modeloDe(slug: String) = slug.substringAfter('/', "")
        /** O programa do Linux de que este modelo precisa, ou null. */
        fun motorDe(m: Modelo): Agente? = if (m.doClaude) TODOS.first { it.id == "claude" } else if (m.doOpenCode) TODOS.first { it.id == "opencode" } else m.agente
        fun nomeDe(slug: String): String = de(slug)?.let { a -> modeloDe(slug).let { m -> if (m.isEmpty()) a.nome else if (a.id == "opencode") m.substringAfterLast('/') else "${a.nome} · ${m.substringAfterLast('/')}" } } ?: when (slug) { "claude-opus-5-6@plan" -> "Claude Opus 5.6"; "claude-sonnet-5-6@plan" -> "Claude Sonnet 5.6"; else -> slug }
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
    /** Os comandos dele, que começam com "/". */
    val comandos: List<ComandoDele> get() = emptyList()
    /** Quanto da memória dele está em uso, e quanto cabe. */
    val memoria: Pair<Int, Int>? get() = null
}
class ComandoDele(val nome: String, val descricao: String)

/** O que ele precisa saber deste lugar. Curto: ele já tem as instruções dele. */
internal fun apresenta(ambiente: Ambiente) = "You are in a conversation hosted by NewCodex, an app on an Android phone where the user works with several agents on the project in the current folder. You keep your own tools and judgment. Another agent may have worked on the same files, so read a file again before you rely on what you remember of it. Follow the project's AGENTS.md or CLAUDE.md, if there is one. The user reads your answers on a small screen.\n\n${ambiente.paraModelo().replace("start a server with background", "start a server in the background", true).replace(" and check_page opens it for you", "")}"

// ---------- o que ele quer fazer, com os nossos nomes ----------

private fun args(vararg a: Pair<String, JsonElement?>) = JsonObject(a.mapNotNull { (k, v) -> v?.takeIf { it !is JsonNull }?.let { k to it } }.toMap())

/** As ações nossas que equivalem à dele, ou vazio quando não há equivalente e só resta perguntar à pessoa. O mesmo que `traduz` em src/acp/convidados.mjs. */
internal fun traduz(p: Pedido): List<Pair<String, Args>> {
    val tipo = p.acp.txt("kind")
    if (tipo == "execute") { // antes do diff: um comando que traz um continua sendo um comando
        val c = (p.acp["rawInput"] as? JsonObject)?.get("command").let { c -> if (c is JsonArray) c.joinToString(" ") { textoDe(it) } else textoDe(c) }.let(::desembrulha)
        return if (c.isEmpty()) emptyList() else listOf("shell" to args("command" to JsonPrimitive(c)))
    }
    val diffs = p.acp.lista("content").filter { it.txt("type") == "diff" && it.txt("path") != null }
    if (diffs.isNotEmpty()) return diffs.map { d -> val novo = JsonPrimitive(d.txt("newText").orEmpty()); if (d.txt("oldText").isNullOrEmpty()) "write_file" to args("path" to d["path"], "content" to novo) else "edit_file" to args("path" to d["path"], "old_text" to d["oldText"], "new_text" to novo) }
    val onde = p.acp.lista("locations").mapNotNull { it.txt("path") }.filter { it.startsWith("/") }
    return when (tipo) { "read" -> onde.map { "read_file" to args("path" to JsonPrimitive(it)) }; "delete" -> onde.map { "delete_file" to args("path" to JsonPrimitive(it)) }; "edit" -> onde.map { "write_file" to args("path" to JsonPrimitive(it), "content" to JsonPrimitive("")) }; else -> emptyList() }
}
/** "/bin/sh -lc 'npm test'" é `npm test`: o Codex embrulha todo comando assim, e a pessoa, as regras e a lista de perigos precisam ver o de dentro. */
internal fun desembrulha(c: String): String {
    val l = Lexico.separa(c).singleOrNull()?.takeIf { it.redir.isEmpty() }?.palavras ?: return c
    return if (l.size == 3 && l.all { it.certa } && l[0].t.substringAfterLast('/') in setOf("sh", "bash", "zsh", "ash") && l[1].t in setOf("-c", "-lc")) l[2].t else c
}
/** Como a ação aparece quando não é uma das nossas. */
internal fun titulo(p: Pedido) = limpa(p.acp.txt("title") ?: p.acp.txt("kind") ?: "?").take(200)
internal fun detalhe(p: Pedido) = p.acp["rawInput"] as? JsonObject ?: JsonObject(emptyMap())

/** O pedido em andamento. As perguntas à pessoa vivem no escopo dele e somem se ele for interrompido. */
private class Vez(val o: Ouvinte, val escopo: CoroutineScope) {
    val fim = CompletableDeferred<Unit>()
    val texto = StringBuilder()
    fun diz(t: String) { texto.append(t); o.texto(t) }
    suspend fun permissao(p: Pedido): Decisao = escopo.async { o.permissao(p) }.await()
}

// ---------- ACP ----------

/** O que se vê de um agente sem conversar com ele. `conta`: null, não entrou. */
class RetratoDele(val conta: String?, val modelos: List<Modelo>, val cota: Cota? = null)

/** Um agente que fala o Agent Client Protocol, versão 1: https://agentclientprotocol.com/protocol/v1/overview. */
class Acp internal constructor(private val nome: String, private val ambiente: Ambiente, private val pasta: File, private val abre: String, override var conversa: String?, private val modo: (Boolean) -> String? = { null },
    /** As nossas ferramentas que ele recebe por MCP, e quem as executa. */ private val nossas: () -> JsonArray = { JsonArray(emptyList()) }, private val usa: suspend (String, JsonObject) -> JsonElement = { _, _ -> JsonPrimitive("") },
    /** Quanto do plano já foi, quando ele conta. */ private val cota: (Cota) -> Unit = {}) : Convidado {
    constructor(agente: Agente, ambiente: Ambiente, pasta: File) : this(agente.nome, ambiente, pasta, agente.abre, null)
    private class ErroRpc(mensagem: String, val codigo: Int, val dados: JsonObject?) : IOException(mensagem)
    private var programa: Falante? = null
    private var ponte: Ponte? = null
    private var pode = JsonObject(emptyMap())
    @Volatile private var pronto = false
    @Volatile private var recadoServe = false
    @Volatile private var vez: Vez? = null
    @Volatile private var parou = false
    @Volatile private var mostraEndereco: ((String, String) -> Unit)? = null
    private var mensagem: String? = null
    private val ids = AtomicInteger()
    private val esperas = ConcurrentHashMap<Int, CompletableDeferred<JsonObject>>()
    /** O que já se sabe de cada ação: as atualizações trazem só o que mudou. */
    private val acoes = ConcurrentHashMap<String, JsonObject>()
    private val saidas = ConcurrentHashMap<String, StringBuffer>()
    @Volatile private var opcoes: List<JsonObject> = emptyList()
    @Volatile private var custo: Double? = null
    private var marca = ""; private var apresentado = false
    @Volatile override var comandos: List<ComandoDele> = emptyList(); private set
    @Volatile override var memoria: Pair<Int, Int>? = null; private set
    /** O modelo e o esforço que a pessoa escolheu, nos nomes dele. */
    @Volatile var modelo = ""
    @Volatile var esforco: String? = null
    @Volatile var planeja = false

    private fun manda(m: JsonObject) = (programa ?: throw FalhaDita("$nome closed", "fechou", nome)).escreve(JsonObject(mapOf("jsonrpc" to JsonPrimitive("2.0")) + m))
    private suspend fun pede(metodo: String, p: JsonObject, prazo: Long = Long.MAX_VALUE): JsonObject {
        val id = ids.incrementAndGet(); val r = CompletableDeferred<JsonObject>().also { esperas[id] = it }
        try {
            withContext(Dispatchers.IO) { manda(buildJsonObject { put("id", id); put("method", metodo); put("params", p) }) }
            return withTimeoutOrNull(prazo) { r.await() } ?: throw FalhaDita("$nome did not answer to $metodo", "sem_resposta", nome)
        } finally { esperas -= id }
    }

    private fun chegou(m: JsonObject) {
        val metodo = m.txt("method"); val id = m["id"]
        if (metodo == null) { val r = (id as? JsonPrimitive)?.intOrNull?.let { esperas[it] } ?: return; m.obj("error")?.let { e -> r.completeExceptionally(ErroRpc(limpa(e.txt("message").orEmpty()).take(600), e.inteiro("code") ?: 0, e.obj("data"))) } ?: r.complete(m.obj("result") ?: JsonObject(emptyMap())); return }
        val p = m.obj("params") ?: JsonObject(emptyMap())
        if (id == null) { when (metodo) { "session/update" -> if (conversa == null || p.txt("sessionId") == conversa) p.obj("update")?.let(::ouve); "quota/status_update" -> Cota.doCodex(p, System.currentTimeMillis())?.let(cota) }; return }
        val v = vez
        fun responde(r: JsonObject) { runCatching { manda(JsonObject(mapOf("id" to id) + r)) } }
        if (metodo == "elicitation/create") return pergunta(p, v, ::responde)
        if (metodo != "session/request_permission") return responde(buildJsonObject { putJsonObject("error") { put("code", -32601); put("message", "Method not found") } })
        val cancelado = buildJsonObject { putJsonObject("result") { putJsonObject("outcome") { put("outcome", "cancelled") } } }
        if (v == null || parou || p.txt("sessionId") != conversa) return responde(cancelado)
        val acao = junta(p.obj("toolCall") ?: JsonObject(emptyMap()))
        v.escopo.launch {
            val d = try { v.o.permissao(Pedido(acao.txt("toolCallId").orEmpty(), acao)) } catch (e: CancellationException) { withContext(NonCancellable + Dispatchers.IO) { responde(cancelado) }; throw e }
            // "Permitir sempre" valeria para o que a pessoa não viu: só vai se não houver outra opção. Quem lembra do sempre dela é o app.
            val tipos = if (!d.ok) listOf("reject_once", "reject_always") else listOf("allow_once", "allow_always")
            val opcao = tipos.firstNotNullOfOrNull { t -> p.lista("options").firstOrNull { it.txt("kind") == t } }
            withContext(Dispatchers.IO) { responde(if (opcao == null) cancelado else buildJsonObject { putJsonObject("result") { putJsonObject("outcome") { put("outcome", "selected"); put("optionId", opcao["optionId"]!!) } } }) }
        }
    }

    /** Ele pergunta algo à pessoa, por um formulário, ou manda abrir um endereço para ela entrar na conta. */
    private fun pergunta(p: JsonObject, v: Vez?, responde: (JsonObject) -> Unit) {
        fun diz(acao: String, conteudo: JsonObject? = null) = responde(buildJsonObject { putJsonObject("result") { put("action", acao); if (conteudo != null) put("content", conteudo) } })
        if (p.txt("mode") == "url") { val m = mostraEndereco; val u = p.txt("url"); if (m != null && u?.startsWith("https://") == true) { m(u, limpa(p.txt("message").orEmpty())); diz("accept") } else diz("decline"); return }
        val campos = p.obj("requestedSchema")?.obj("properties").orEmpty().mapValues { it.value as? JsonObject ?: JsonObject(emptyMap()) }.filterKeys { k -> !k.endsWith("_custom") }
        if (v == null || parou || campos.isEmpty() || p.txt("sessionId").let { it != null && it != conversa }) return diz("cancel")
        fun opcoesDe(c: JsonObject): List<Pair<String, JsonElement>> = (c["oneOf"] ?: c["anyOf"] ?: c.obj("items")?.let { it["oneOf"] ?: it["anyOf"] }).let { it as? JsonArray }?.mapNotNull { x -> (x as? JsonObject)?.let { o -> o["const"]?.let { (o.txt("title") ?: textoDe(it)) to it } } }
            ?: (c["enum"] ?: c.obj("items")?.get("enum")).let { it as? JsonArray }?.map { textoDe(it) to it } ?: if (c.txt("type") == "boolean") listOf("Yes" to JsonPrimitive(true), "No" to JsonPrimitive(false)) else emptyList()
        v.escopo.launch {
            val dito = p.txt("message").orEmpty()
            val q = campos.entries.map { (k, c) -> Questao(limpa(listOfNotNull(dito.takeIf { campos.size == 1 || it.isNotBlank() && k == campos.keys.first() }, c.txt("title"), c.txt("description")).filter { it.isNotBlank() }.distinct().joinToString("\n").ifEmpty { k }), c.txt("type") == "array", opcoesDe(c).map { Questao.Opcao(limpa(it.first), "", "") }) }
            val r = try { v.o.responde(q) } catch (e: CancellationException) { withContext(NonCancellable + Dispatchers.IO) { diz("cancel") }; throw e }
            val resposta = buildJsonObject { campos.entries.forEachIndexed { i, (k, c) -> val t = r.getOrNull(i)?.trim().orEmpty(); if (t.isEmpty()) return@forEachIndexed
                val o = opcoesDe(c); val temLivre = "${k}_custom" in p.obj("requestedSchema")!!.obj("properties")!!
                if (c.txt("type") == "array") { val ditos = t.split("; "); val certos = o.filter { limpa(it.first) in ditos }; put(k, JsonArray(certos.map { it.second })); val resto = ditos.filter { d -> certos.none { limpa(it.first) == d } }; if (resto.isNotEmpty() && temLivre) put("${k}_custom", resto.joinToString("; ")) }
                else { val certo = o.firstOrNull { limpa(it.first) == t }?.second; when { certo != null -> put(k, certo); o.isNotEmpty() -> if (temLivre) put("${k}_custom", t); c.txt("type") == "integer" || c.txt("type") == "number" -> t.replace(',', '.').toDoubleOrNull()?.let { n -> if (c.txt("type") == "integer") put(k, n.toLong()) else put(k, n) }; else -> put(k, t) } }
            } }
            withContext(Dispatchers.IO) { if (resposta.isEmpty()) diz("decline") else diz("accept", resposta) }
        }
    }

    private fun junta(u: JsonObject): JsonObject {
        val id = u.txt("toolCallId").orEmpty()
        val antes = if (u.txt("sessionUpdate") == "tool_call") emptyMap() else acoes[id] ?: emptyMap() // uma ação nova não herda nada de outra com o mesmo id
        return JsonObject(antes + u.filter { (k, v) -> k != "sessionUpdate" && v !is JsonNull }).also { acoes[id] = it }
    }
    /** Uma ferramenta nossa, chamada por ele: ela já aparece quando roda aqui, e mostrar duas vezes confunde. Só decide o que se vê, nunca uma licença. */
    private fun daPonte(a: JsonObject) = ponte != null && ((a["rawInput"] as? JsonObject)?.txt("server") == "newcodex" || a.txt("title").orEmpty().let { it.startsWith("newcodex_") || it.startsWith("mcp.newcodex.") || it.startsWith("mcp__newcodex__") })

    private fun ouve(u: JsonObject) {
        val tipo = u.txt("sessionUpdate")
        if (tipo == "available_commands_update") { comandos = u.lista("availableCommands").mapNotNull { c -> c.txt("name")?.let { ComandoDele(it, limpa(c.txt("description").orEmpty()).take(200)) } }; return }
        if (tipo == "config_option_update") { opcoes = u.lista("configOptions"); return }
        val v = vez ?: return
        fun bloco(c: JsonObject?) = c?.txt("text") ?: c?.obj("resource")?.txt("text").orEmpty()
        when (tipo) {
            "agent_message_chunk" -> { val t = bloco(u.obj("content")); val qual = u.txt("messageId")
                if (t.isNotEmpty()) v.diz((if (qual != null && mensagem != null && mensagem != qual && v.texto.isNotEmpty()) "\n\n" else "") + t); if (qual != null) mensagem = qual }
            "agent_thought_chunk" -> v.o.raciocinio(bloco(u.obj("content")))
            "tool_call", "tool_call_update" -> {
                val a = junta(u); val id = a.txt("toolCallId").orEmpty(); val mostra = !daPonte(a)
                if (mostra) v.o.acao(Pedido(id, a))
                u.obj("_meta")?.obj("terminal_output_delta")?.txt("data")?.takeIf { it.isNotEmpty() }?.let { d -> saidas.getOrPut(id) { StringBuffer() }.let { if (it.length < 200_000) it.append(d) }; if (mostra) v.o.saida(id, d) }
                val estado = u.txt("status")
                if (estado == "completed" || estado == "failed") {
                    acoes -= id; val dita = saidas.remove(id)?.toString().orEmpty()
                    if (mostra) v.o.acabou(id, estado == "completed", a.lista("content").mapNotNull { c -> if (c.txt("type") == "content") bloco(c.obj("content")) else null }.filter { it.isNotEmpty() }.joinToString("\n").ifEmpty { dita }.ifEmpty { (a["rawOutput"] as? JsonPrimitive)?.contentOrNull ?: (a["rawOutput"] as? JsonObject)?.txt("output").orEmpty() }, a.lista("content").firstNotNullOfOrNull { c -> c.obj("content")?.takeIf { it.txt("type") == "image" }?.let { m -> m.txt("data")?.let { "data:${m.txt("mimeType") ?: "image/png"};base64,$it" } } })
                }
            }
            "plan" -> v.o.plano(u.lista("entries").map { Passo(it.txt("content").orEmpty(), it.txt("status").orEmpty()) })
            "usage_update" -> {
                val usados = u.inteiro("used"); val cabe = u.inteiro("size"); if (usados != null && cabe != null && cabe > 0) memoria = usados to cabe
                u.obj("cost")?.takeIf { it.txt("currency") == "USD" }?.let { c -> (c["amount"] as? JsonPrimitive)?.doubleOrNull }?.let { agora -> val antes = custo; custo = agora; if (antes != null && agora > antes) v.o.gastou(agora - antes) }
            }
            "session_info_update" -> u.obj("_meta")?.let { x ->
            }
        }
    }

    // ---------- abrir ----------

    private suspend fun inicia() {
        withContext(Dispatchers.IO) { synchronized(this@Acp) {
            lateinit var este: Falante; var nasceu = false
            este = Falante(ambiente, abre, pasta, { l -> runCatching { Json.parseToJsonElement(l) as? JsonObject }.getOrNull()?.let(::chegou) }) { motivo ->
                synchronized(this@Acp) { if (nasceu && programa !== este) return@Falante; programa = null; pronto = false }
                val e = FalhaDita("$nome closed ($motivo)", "fechou_motivo", nome, motivo); esperas.values.forEach { it.completeExceptionally(e) }
            }
            programa = este; nasceu = true
        } }
        val i = pede("initialize", buildJsonObject { put("protocolVersion", 1); putJsonObject("clientInfo") { put("name", "newcodex"); put("title", "NewCodex"); put("version", Dados.versao) }
            putJsonObject("clientCapabilities") { putJsonObject("fs") { put("readTextFile", false); put("writeTextFile", false) }; put("terminal", false); putJsonObject("elicitation") { putJsonObject("form") {}; putJsonObject("url") {} } } }, PRAZO)
        if (i.inteiro("protocolVersion") != 1) throw FalhaDita("$nome speaks version ${i["protocolVersion"]} of ACP, and this app speaks 1", "versao_acp", nome, i["protocolVersion"])
        pode = i.obj("agentCapabilities") ?: JsonObject(emptyMap()); recadoServe = i.obj("_meta")?.obj("steering")?.sim("supported") == true
    }

    /** true se a conversa é nova: ele ainda não sabe onde está. */
    private suspend fun liga(): Boolean {
        val lista = nossas(); val agora = lista.toString()
        if (pronto && agora != marca) dorme() // ele lê a lista uma vez, ao abrir: se mudou, abre de novo na mesma conversa
        if (pronto) return false
        inicia(); marca = agora
        if (lista.isNotEmpty() && pode.obj("mcpCapabilities")?.sim("http") == true) ponte = Ponte(lista) { n, a -> usa(n, a) }
        val onde = buildJsonObject { put("cwd", pasta.path); putJsonArray("mcpServers") { ponte?.let { addJsonObject { put("type", "http"); put("name", "newcodex"); put("url", it.url); putJsonArray("headers") {} } } } }
        conversa?.takeIf { pode.obj("sessionCapabilities")?.obj("resume") != null }?.let { c ->
            try { opcoes = pede("session/resume", JsonObject(onde + ("sessionId" to JsonPrimitive(c))), PRAZO).lista("configOptions"); pronto = true; return false } catch (_: ErroRpc) { conversa = null /* não guardou: começa outra */ }
        }
        try { val r = pede("session/new", onde, PRAZO); conversa = r.txt("sessionId"); opcoes = r.lista("configOptions") } catch (e: ErroRpc) { throw traduzido(e) }
        pronto = true; custo = 0.0
        return true
    }

    private fun opcao(categoria: String) = opcoes.firstOrNull { it.txt("category") == categoria } ?: opcoes.firstOrNull { it.txt("id") == categoria }
    private suspend fun escolhe(categoria: String, valor: String?) {
        val o = opcao(categoria) ?: return
        if (valor.isNullOrEmpty() || o.txt("currentValue") == valor || valor !in valores(o)) return
        val r = pede("session/set_config_option", buildJsonObject { put("sessionId", conversa); put("configId", o["id"]!!); put("value", valor) }, PRAZO)
        opcoes = r.lista("configOptions").ifEmpty { opcoes.map { x -> if (x === o) JsonObject(x + ("currentValue" to JsonPrimitive(valor))) else x } }
    }
    private suspend fun ajusta() {
        val quer = modo(planeja)
        escolhe("mode", quer)
        // Num modo que decide sozinho, ele mudaria arquivos sem passar pela permissão da pessoa.
        if (quer != null && opcao("mode")?.txt("currentValue") != quer) throw FalhaDita("$nome did not accept the mode that asks before acting ($quer)", "modo_recusado", nome)
        escolhe("model", modelo); escolhe("thought_level", esforco)
    }

    private fun traduzido(e: ErroRpc): IOException = when (e.codigo) {
        -32000 -> PedeLogin(nome)
        -32003 -> ErroApi(ErroApi.Tipo.LIMITE, e.message.orEmpty(), volta = e.dados?.txt("resetsAt")?.let { t -> runCatching { java.time.OffsetDateTime.parse(t).toInstant().toEpochMilli() }.getOrNull() })
        else -> e
    }

    // ---------- conversar ----------

    private fun pedacos(texto: String, imagens: List<String>) = buildJsonArray {
        if (texto.isNotEmpty()) addJsonObject { put("type", "text"); put("text", texto) }
        if (pode.obj("promptCapabilities")?.sim("image") == true) for (i in imagens) addJsonObject { put("type", "image"); put("mimeType", i.substringAfter("data:").substringBefore(';')); put("data", i.substringAfter("base64,")) }
    }

    override fun recado(texto: String, imagens: List<String>): Boolean {
        val v = vez ?: return false; if (!recadoServe || parou || !pronto) return false
        v.escopo.launch {
            val r = try { pede("_session/steering", buildJsonObject { put("sessionId", conversa); put("prompt", pedacos(texto, imagens)); putJsonObject("_meta") { putJsonObject("steering") { put("idleBehavior", "promptRequired") } } }).txt("outcome") } catch (_: ErroRpc) { null }
            if (r != "injected" && r != "startedNewTurn") v.o.sobrou(texto, imagens)
        }
        return true
    }

    override suspend fun fala(texto: String, imagens: List<String>, ouvinte: Ouvinte): String = coroutineScope {
        val v = Vez(ouvinte, this); parou = false; mensagem = null; acoes.clear(); saidas.clear()
        try {
            vez = v
            if (liga()) apresentado = false
            ajusta()
            // Um comando dele tem de ser a primeira coisa da mensagem.
            val comando = texto.startsWith("/") && comandos.any { it.nome == texto.drop(1).substringBefore(' ').trim() }
            val inteiro = if (apresentado || comando || conversa == null) texto else "${apresenta(ambiente)}\n\nThe user says:\n$texto"
            if (!comando) apresentado = true
            val r = try { pede("session/prompt", buildJsonObject { put("sessionId", conversa); put("prompt", pedacos(inteiro, imagens)) }) } catch (e: ErroRpc) { throw traduzido(e) }
            when (r.txt("stopReason")) { "refusal" -> throw FalhaDita("$nome refused to answer", "recusou_responder", nome); "max_tokens", "max_turn_requests" -> v.o.aviso("agente_limite") }
            v.texto.toString()
        } catch (e: Throwable) {
            // Pede para parar e encerra: a conversa ele retoma no próximo pedido, e nada fica rodando escondido.
            parou = true
            withContext(NonCancellable + Dispatchers.IO) { if (pronto && e is CancellationException) { runCatching { manda(buildJsonObject { put("method", "session/cancel"); putJsonObject("params") { put("sessionId", conversa) } }) }; delay(500) }; dorme() }
            throw e
        } finally { vez = null; coroutineContext.cancelChildren() }
    }

    override fun dorme() { val (p, b) = synchronized(this) { (programa to ponte).also { programa = null; pronto = false; ponte = null } }; b?.close(); p?.fecha() }

    // ---------- a conta dele, sem conversar ----------

    /** Quem entrou, que modelos há e quanto do plano já foi. */
    suspend fun retrato(): RetratoDele = try {
        inicia()
        val estado = pede("auth/status", JsonObject(emptyMap()), PRAZO)
        if (estado.txt("state") != "authenticated") RetratoDele(null, emptyList()) else {
            val contas = estado.lista("accounts"); val c = contas.firstOrNull { it.sim("active") } ?: contas.firstOrNull()
            val o = pede("session/options", buildJsonObject { put("cwd", pasta.path) }, PRAZO).lista("configOptions"); opcoes = o
            val esforcos = opcao("thought_level")?.let(::valores).orEmpty().filter { it != "persistent" && it != "ultra" } // só existem dentro do Codex
            val uso = try { Cota.doCodex(pede("quota/status", JsonObject(emptyMap()), PRAZO), System.currentTimeMillis()) } catch (_: ErroRpc) { null }
            RetratoDele(listOfNotNull(c?.txt("label"), c?.txt("description")).joinToString(" · ").ifEmpty { nome }, opcao("model")?.let(::valores).orEmpty().map { Modelo("@codex/$it", 258_000, esforcos, opcao("thought_level")?.txt("currentValue")) }, uso)
        }
    } catch (e: ErroRpc) { throw traduzido(e) } finally { withContext(NonCancellable + Dispatchers.IO) { dorme() } }

    /** Entra com o plano do ChatGPT por código: `mostra` recebe o endereço e o que digitar nele. O login fica com ele; o app não o vê. */
    suspend fun entra(mostra: (String, String) -> Unit) = try { mostraEndereco = mostra; inicia(); pede("authenticate", buildJsonObject { put("methodId", "chat-gpt-device-code") }, 15 * 60_000); Unit }
        catch (e: ErroRpc) { throw if (e.codigo == -32000) RecusouLogin(e.message.orEmpty()) else e } finally { mostraEndereco = null; withContext(NonCancellable + Dispatchers.IO) { dorme() } }
    suspend fun sai() = try { inicia(); pede("logout", JsonObject(emptyMap()), PRAZO); Unit } finally { withContext(NonCancellable + Dispatchers.IO) { dorme() } }

    private companion object {
        const val PRAZO = 120_000L // no celular, o Node e o proot demoram a abrir
        /** As opções vêm soltas ou em grupos. */
        fun valores(o: JsonObject): List<String> = o.lista("options").flatMap { x -> x.txt("value")?.let(::listOf) ?: x.lista("options").mapNotNull { it.txt("value") } }
    }
}
