package dev.newcodex.nucleo

import java.io.File
import java.util.Base64
import kotlinx.serialization.ExperimentalSerializationApi
import kotlinx.serialization.json.*
import okhttp3.HttpUrl.Companion.toHttpUrlOrNull

/** As configurações de MCP que existem por aí, lidas para o nosso formato, e o que a pessoa precisa ver antes de ligar um servidor. */
object ConfigMcp {
    @OptIn(ExperimentalSerializationApi::class) private val FROUXO = Json { allowComments = true; allowTrailingComma = true; isLenient = true }
    /** Variáveis que mudam QUE código o programa carrega. */
    private val PERIGOSAS = listOf("LD_", "DYLD_", "PYTHON", "PERL5", "NPM_CONFIG_", "PIP_", "UV_", "GIT_"); private val PERIGOSAS_INTEIRAS = setOf("PATH", "NODE_OPTIONS", "NODE_PATH", "RUBYOPT", "JAVA_TOOL_OPTIONS", "BASH_ENV")
    private val SEGREDOS = listOf("token", "secret", "password", "passwd", "senha", "api_key", "api-key", "apikey", "auth", "credential", "cookie")
    fun ehSegredo(nome: String) = nome.lowercase().let { n -> SEGREDOS.any { it in n } || n.endsWith("key") }
    fun nomeBom(n: String) = n.map { if (it.isLetterOrDigit() || it in "._-") it else '-' }.joinToString("").trim('-').take(50).ifEmpty { "mcp" }

    /** Um servidor, venha do Claude, Cursor, VS Code, Codex, Gemini, Windsurf, Zed ou OpenCode. Lança se não tem nem comando nem endereço. */
    fun normaliza(o: JsonObject): JsonObject = buildJsonObject {
        val dentro = o.obj("command"); val c = o["command"]; val url = o.texto("url") ?: o.texto("serverUrl") ?: o.texto("httpUrl")
        val comando: List<String>? = when { c is JsonArray -> c.map { textoDe(it) }; dentro != null -> listOf(dentro.texto("path").orEmpty()) + (dentro["args"] as? JsonArray).orEmpty().map { textoDe(it) }; c is JsonPrimitive && c !is JsonNull -> listOf(c.content) + (o["args"] as? JsonArray).orEmpty().map { textoDe(it) }; else -> null }?.takeIf { it.firstOrNull().orEmpty().isNotBlank() }
        if ((comando == null) == (url == null)) throw PedidoRuim("a server needs either a command or a url", "mcp_sem_nada")
        if (url != null) { if (!(url.startsWith("https://") || url.startsWith("http://") || url.startsWith("\${")) || url.any { it.isWhitespace() || it == '\\' }) throw PedidoRuim("invalid url", "mcp_endereco", url.take(80)); put("url", url); (o.obj("headers") ?: o.obj("http_headers"))?.let { put("headers", it) }; if (o.texto("type") == "sse") put("type", "sse") }
        else { put("command", comando!![0]); putJsonArray("args") { comando.drop(1).forEach { add(it) } } }
        (o.obj("env") ?: o.obj("environment") ?: dentro?.obj("env"))?.takeIf { it.isNotEmpty() }?.let { put("env", it) }; o.texto("cwd")?.let { put("cwd", it) }
        for (k in listOf("enabled_tools", "disabled_tools", "allowed_tools", "scopes")) (o[k] as? JsonArray)?.let { put(k, it) }; (o["includeTools"] as? JsonArray)?.let { put("enabled_tools", it) }; (o["excludeTools"] as? JsonArray)?.let { put("disabled_tools", it) }
        for (k in listOf("startup_timeout_sec", "tool_timeout_sec")) o.inteiro(k)?.let { put(k, it) }; o.inteiro("timeout")?.takeIf { it >= 1000 }?.let { put("tool_timeout_sec", it / 1000) }
        (o.texto("oauth_client_id") ?: o.obj("oauth")?.let { it.texto("client_id") ?: it.texto("clientId") })?.let { put("oauth_client_id", it) }
        if (o.sim("trust_read_only")) put("trust_read_only", true); if (o.sim("disabled") || (o["enabled"] as? JsonPrimitive)?.booleanOrNull == false) put("disabled", true)
    }

    /** O que a pessoa colou: um JSON, um endereço, um link de instalar ou a linha de um terminal. Devolve nome -> configuração. */
    fun entende(t: String, nome: String = ""): Map<String, JsonObject> { val x = t.trim().trim('`').trim()
        if (x.startsWith("{") || x.startsWith("\"")) return deJson(x, nome)
        val url = x.toHttpUrlOrNull()
        if (x.startsWith("vscode:mcp/install?") || x.startsWith("vscode-insiders:mcp/install?")) return deJson(java.net.URLDecoder.decode(x.substringAfter('?'), "UTF-8"), nome)
        val link = if (x.startsWith("cursor://")) "https://cursor.com/${x.substringAfter("cursor://")}".toHttpUrlOrNull() else url?.takeIf { it.queryParameter("config") != null && it.queryParameter("name") != null }
        if (link != null) { val c = link.queryParameter("config") ?: throw PedidoRuim("the link has no configuration", "mcp_link"); val j = if (c.trim().startsWith("{")) c else runCatching { Base64.getMimeDecoder().decode(c.replace('-', '+').replace('_', '/').replace(' ', '+')).decodeToString() }.getOrElse { throw PedidoRuim("the link has no configuration", "mcp_link") }; return deJson(j, nome.ifBlank { link.queryParameter("name").orEmpty() }) }
        if (url != null) return mapOf(nomeBom(nome.ifBlank { daUrl(url.host) }) to normaliza(buildJsonObject { put("url", x) }))
        return deLinha(x, nome) }
    private fun daUrl(h: String) = h.split('.').filter { it !in setOf("mcp", "www", "api", "com", "dev", "ai", "io", "app", "net", "org", "co", "server") }.lastOrNull() ?: h
    fun deJson(t: String, nome: String = ""): Map<String, JsonObject> { val o = try { FROUXO.parseToJsonElement(if (t.startsWith("\"")) "{$t}" else t) as? JsonObject } catch (_: IllegalArgumentException) { null } ?: throw PedidoRuim("this is not valid JSON", "json")
        val l = o.obj("mcpServers") ?: o.obj("servers") ?: o.obj("mcp_servers") ?: o.obj("context_servers") ?: o.obj("mcp")?.let { it.obj("servers") ?: it }
        if (l == null && listOf("command", "url", "serverUrl", "httpUrl").any { it in o }) return mapOf(nomeBom(nome.ifBlank { o.texto("name") ?: o.texto("url")?.toHttpUrlOrNull()?.let { daUrl(it.host) } ?: doComando(listOf(o.texto("command").orEmpty()) + (o["args"] as? JsonArray).orEmpty().map { textoDe(it) }) }) to normaliza(o))
        return (l ?: o).mapNotNull { (k, v) -> (v as? JsonObject)?.let { nomeBom(k) to normaliza(it) } }.toMap().ifEmpty { throw PedidoRuim("no server in this JSON", "mcp_sem_nada") } }
    /** O nome do pacote, sem o escopo nem o "mcp". */
    private fun doComando(c: List<String>): String { val p = c.drop(1).firstOrNull { !it.startsWith("-") && it !in setOf("run", "exec", "dlx", "tool", "x") } ?: c.first(); return p.substringAfterLast('/').substringBefore('@').substringBefore("==").split('-', '_').filter { it.lowercase() !in setOf("mcp", "server", "") }.joinToString("-").ifEmpty { p.substringAfterLast('/') } }
    /** `claude mcp add …`, `codex mcp add …`, `gemini mcp add …`, `code --add-mcp …`, ou só o comando do servidor. */
    private fun deLinha(t: String, nome: String): Map<String, JsonObject> { val linhas = t.lines().map { it.trim().removePrefix("$ ") }.filter { it.isNotEmpty() && !it.startsWith("#") }.joinToString(" ") { it.removeSuffix("\\") }
        val p = Lexico.separa(linhas).singleOrNull()?.palavras?.map { it.t }
        // Uma linha com mais que um comando é do shell, e roda nele.
        if (p == null) return mapOf(nomeBom(nome.ifBlank { "mcp" }) to normaliza(buildJsonObject { put("command", "sh"); putJsonArray("args") { add("-c"); add(linhas) } }))
        p.indexOf("--add-mcp").takeIf { it >= 0 }?.let { return deJson(p.getOrElse(it + 1) { "" }, nome) }
        val m = p.indexOf("mcp"); val porMcp = m in 1..3 && p.getOrNull(m + 1) in setOf("add", "add-json"); if (!porMcp) { var i = 0; val env = LinkedHashMap<String, String>(); while (i < p.size && p[i].substringBefore('=', "").let { k -> k.isNotEmpty() && k.all { it.isLetterOrDigit() || it == '_' } }) { env[p[i].substringBefore('=')] = p[i].substringAfter('='); i++ }
            val c = p.drop(i).ifEmpty { throw PedidoRuim("empty command", "mcp_sem_nada") }; return mapOf(nomeBom(nome.ifBlank { doComando(c) }) to monta(c, env)) }
        val r = ArrayDeque(p.drop(m + 2)); val soltas = ArrayList<String>(); val env = LinkedHashMap<String, String>(); val cab = LinkedHashMap<String, String>(); var url: String? = null; var tipo = ""; var cliente: String? = null; var resto: List<String>? = null
        while (r.isNotEmpty()) { val a = r.removeFirst(); val (k, junto) = if (a.startsWith("--") && '=' in a) a.substringBefore('=') to a.substringAfter('=') else a to null; fun v() = junto ?: r.removeFirstOrNull().orEmpty()
            when (k) { "--" -> { resto = r.toList(); r.clear() }; "-e", "--env" -> { var x = v(); while (true) { env[x.substringBefore('=')] = x.substringAfter('=', ""); val prox = r.firstOrNull() ?: break; if (soltas.isEmpty() || '=' !in prox || prox.startsWith("-") || !prox.substringBefore('=').all { it.isUpperCase() || it.isDigit() || it == '_' }) break; x = r.removeFirst() } }
                "-H", "--header" -> v().let { cab[it.substringBefore(':').trim()] = it.substringAfter(':', "").trim() }; "--url" -> url = v(); "-t", "--transport" -> tipo = v(); "--oauth-client-id", "--client-id" -> cliente = v(); "-s", "--scope", "--callback-port", "--timeout", "--description" -> v(); "--bearer-token-env-var" -> cab["Authorization"] = "Bearer \${${v()}}"; else -> if (soltas.isNotEmpty() && (soltas.size > 1 || !a.startsWith("-"))) { soltas += a; if (!soltas[1].startsWith("http")) { soltas += r; r.clear() } } else if (!a.startsWith("-")) soltas += a } }
        val n = nomeBom(nome.ifBlank { soltas.firstOrNull() ?: "mcp" }); if (p[m + 1] == "add-json") return deJson(soltas.getOrElse(1) { "" }, n)
        val u = url ?: soltas.getOrNull(1)?.takeIf { it.startsWith("http") }
        return mapOf(n to if (u != null) normaliza(buildJsonObject { put("url", u); if (cab.isNotEmpty()) putJsonObject("headers") { cab.forEach { (k, v) -> put(k, v) } }; if (tipo == "sse") put("type", "sse"); cliente?.let { put("oauth_client_id", it) } }) else monta(resto ?: soltas.drop(1), env)) }
    private fun monta(c: List<String>, env: Map<String, String>) = normaliza(buildJsonObject { put("command", c.firstOrNull().orEmpty()); putJsonArray("args") { c.drop(1).forEach { add(it) } }; if (env.isNotEmpty()) putJsonObject("env") { env.forEach { (k, v) -> put(k, v) } } })

    /** As variáveis `${NOME}` que esta configuração cita. */
    fun citadas(o: JsonObject): List<String> { val t = o.toString(); val l = LinkedHashSet<String>(); var i = t.indexOf("\${"); while (i >= 0) { val f = t.indexOf('}', i); if (f < 0) break; val d = t.substring(i + 2, f); if (":-" !in d) l += d.substringAfter("env:").substringAfter("input:"); i = t.indexOf("\${", f) }; return l.toList() }
    fun perigosas(o: JsonObject) = o.obj("env").orEmpty().keys.filter { k -> k.uppercase().let { u -> u in PERIGOSAS_INTEIRAS || PERIGOSAS.any { u.startsWith(it) } } }
    /** O que vai rodar ou ser acessado, inteiro: é o que a pessoa lê para decidir. */
    fun mostra(o: JsonObject) = limpa(o.texto("url") ?: (listOf(o.texto("command").orEmpty()) + (o["args"] as? JsonArray).orEmpty().map { textoDe(it) }).joinToString(" ") { if (it.isNotEmpty() && it.all { c -> c.isLetterOrDigit() || c in "@%+=:,./_-" }) it else entreAspas(it) })
    /** Para mostrar a outra pessoa: os segredos viram `${NOME}`. */
    fun semSegredos(o: JsonObject, nome: String): JsonObject { fun cita(k: String) = JsonPrimitive("\${${(if (k.equals("authorization", true)) "${nome}_TOKEN" else k).uppercase().map { if (it.isLetterOrDigit()) it else '_' }.joinToString("")}}")
        fun tira(m: JsonObject) = JsonObject(m.mapValues { (k, v) -> if ("\${" in textoDe(v) || !ehSegredo(k)) v else if (k.equals("authorization", true) && ' ' in textoDe(v)) JsonPrimitive("${textoDe(v).substringBefore(' ')} ${cita(k).content}") else cita(k) })
        return JsonObject(o.filterKeys { it !in setOf("allowed_tools", "trust_read_only", "disabled") }.mapValues { (k, v) -> if (k == "env" || k == "headers") tira(v.jsonObject) else if (k == "args") { val l = v.jsonArray.map { textoDe(it) }; JsonArray(l.mapIndexed { i, a -> val antes = l.getOrNull(i - 1).orEmpty(); if (antes.startsWith("-") && '=' !in antes && ehSegredo(antes) && !a.startsWith("-")) cita(antes.trimStart('-')) else if (a.startsWith("-") && '=' in a && ehSegredo(a.substringBefore('='))) JsonPrimitive("${a.substringBefore('=')}=${cita(a.substringBefore('=').trimStart('-')).content}") else JsonPrimitive(a) }) } else v }) }

    class Achado(val nome: String, val config: JsonObject, val origem: String, /** Muda se a configuração mudar: a aprovação vale só para o que a pessoa leu. */ val chave: String)
    private fun chave(f: File, n: String, c: JsonObject) = java.security.MessageDigest.getInstance("SHA-256").digest("${f.path}\n$n\n${estavel(c)}".encodeToByteArray()).joinToString("") { "%02x".format(it) }
    private fun estavel(e: JsonElement): JsonElement = when (e) { is JsonObject -> JsonObject(e.toSortedMap().mapValues { estavel(it.value) }); is JsonArray -> JsonArray(e.map(::estavel)); else -> e }
    private fun de(f: File, origem: String) = if (!f.isFile || f.length() > 2_000_000) emptyList() else runCatching { FROUXO.parseToJsonElement(f.readText().removePrefix("\uFEFF")).jsonObject }.getOrNull()?.let { o -> (o.obj("mcpServers") ?: o.obj("servers") ?: o.obj("mcp")).orEmpty().mapNotNull { (n, v) -> runCatching { normaliza(v as JsonObject) }.getOrNull()?.let { Achado(nomeBom(n), it, origem, chave(f, n, it)) } } }.orEmpty()
    /** Os que o projeto traz. Nada liga sozinho: quem clona um repositório não escolheu rodar os programas dele. */
    fun doProjeto(raiz: File): List<Achado> = listOf(".mcp.json", ".cursor/mcp.json", ".vscode/mcp.json", ".gemini/settings.json", "opencode.json").flatMap { de(raiz.resolve(it), it) }.distinctBy { it.nome }
    /** Os que a pessoa já tem em outros programas do Linux do app. `casa`: a pasta pessoal lá dentro. */
    fun deOutros(casa: File): List<Achado> = listOf(".claude.json" to "Claude Code", ".gemini/settings.json" to "Gemini CLI", ".config/opencode/opencode.json" to "OpenCode", ".config/opencode/opencode.jsonc" to "OpenCode", ".cursor/mcp.json" to "Cursor").flatMap { (f, o) -> de(casa.resolve(f), o) }.distinctBy { it.nome }
}
