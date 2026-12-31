package dev.newcodex.nucleo

import java.net.InetAddress
import java.net.UnknownHostException
import kotlinx.serialization.json.*
import okhttp3.*
import okhttp3.HttpUrl.Companion.toHttpUrlOrNull
import okhttp3.RequestBody.Companion.toRequestBody

/** Páginas públicas em texto. Um endereço da rede da pessoa ou do próprio aparelho é recusado, também depois de um redirecionamento. */
class Web(http: OkHttpClient = clienteHttp, private val soPublico: Boolean = true) {
    private val http = http.newBuilder().followRedirects(true).followSslRedirects(true).callTimeout(60, java.util.concurrent.TimeUnit.SECONDS).dns(object : Dns {
        override fun lookup(hostname: String): List<InetAddress> = Dns.SYSTEM.lookup(hostname).filter { !soPublico || publico(it) }.ifEmpty { throw UnknownHostException("$hostname is not a public address") }
    }).build()

    companion object {
        private const val MAXIMO = 5_000_000L
        const val PEDACO = 30_000
        fun publico(i: InetAddress): Boolean {
            val b = i.address.map { it.toInt() and 255 }
            return !(i.isLoopbackAddress || i.isAnyLocalAddress || i.isSiteLocalAddress || i.isLinkLocalAddress || i.isMulticastAddress || (b.size == 4 && (b[0] == 0 || b[0] >= 240 || (b[0] == 100 && b[1] in 64..127))) || (b.size == 16 && (b[0] and 254) == 252))
        }

        private val FORA = setOf("script", "style", "noscript", "svg", "template", "head")
        private val QUEBRA = setOf("p", "div", "br", "li", "tr", "h1", "h2", "h3", "h4", "h5", "h6", "section", "article", "header", "footer", "ul", "ol", "table", "pre", "blockquote", "dt", "dd", "main", "nav")
        private val NOMES = mapOf("amp" to "&", "lt" to "<", "gt" to ">", "quot" to "\"", "apos" to "'", "nbsp" to " ", "mdash" to "—", "ndash" to "–", "hellip" to "…", "copy" to "©", "laquo" to "«", "raquo" to "»")

        /** O texto de um HTML, numa passada só: títulos com #, itens com -, links com o endereço. */
        fun emTexto(html: String): String {
            val s = StringBuilder(html.length / 3)
            var i = 0; var links: String? = null
            while (i < html.length) {
                val c = html[i]
                if (c == '<') {
                    if (html.startsWith("<!--", i)) { i = html.indexOf("-->", i + 4).let { if (it < 0) html.length else it + 3 }; continue }
                    val fim = html.indexOf('>', i); if (fim < 0) break
                    val fecha = html.getOrNull(i + 1) == '/'
                    val nome = html.substring(if (fecha) i + 2 else i + 1, fim).takeWhile { it.isLetterOrDigit() }.lowercase()
                    if (!fecha && nome in FORA) { val f = html.indexOf("</$nome", fim, true); i = if (f < 0) html.length else html.indexOf('>', f).let { if (it < 0) html.length else it + 1 }; continue }
                    if (nome in QUEBRA) s.append('\n')
                    if (!fecha && nome.length == 2 && nome[0] == 'h' && nome[1] in '1'..'6') s.append("#".repeat(nome[1] - '0')).append(' ')
                    if (!fecha && nome == "li") s.append("- ")
                    if ((nome == "td" || nome == "th") && fecha) s.append(" | ")
                    if (nome == "a") { if (fecha) { links?.let { s.append(" (").append(it).append(')') }; links = null } else links = html.substring(i, fim).let { t -> val h = t.indexOf("href=\"http", 0, true); if (h < 0) null else t.substring(h + 6).substringBefore('"') } }
                    i = fim + 1
                } else if (c == '&') {
                    val f = html.indexOf(';', i); val e = if (f in i + 2..i + 10) html.substring(i + 1, f) else null
                    val v = e?.let { if (it[0] == '#') (if (it.getOrNull(1) in listOf('x', 'X')) it.drop(2).toIntOrNull(16) else it.drop(1).toIntOrNull())?.takeIf(Character::isValidCodePoint)?.let { p -> String(Character.toChars(p)) } else NOMES[it] }
                    if (v != null) { s.append(v); i = f + 1 } else { s.append(c); i++ }
                } else { s.append(if (c.isWhitespace()) ' ' else c); i++ }
            }
            return s.lineSequence().map { l -> l.split(' ').filter { it.isNotEmpty() }.joinToString(" ") }.filter { it.isNotEmpty() && it != "-" }.joinToString("\n")
        }
    }

    suspend fun le(a: Args): String {
        val url = a.texto("url")!!.toHttpUrlOrNull() ?: throw IllegalArgumentException("invalid address; it needs http:// or https://")
        return http.usa(Request.Builder().url(url).header("user-agent", "Mozilla/5.0 (compatible; $AGENTE)").header("accept", "text/html,text/plain,application/json;q=0.9,*/*;q=0.5").build()) { r ->
            val tipo = r.header("content-type").orEmpty().lowercase()
            require(listOf("text/", "json", "xml", "javascript").any { it in tipo } || tipo.isEmpty()) { "not text: $tipo" }
            r.body.source().request(MAXIMO)
            val bruto = r.body.source().buffer.let { b -> b.readString(minOf(b.size, MAXIMO), r.body.contentType()?.charset() ?: Charsets.UTF_8) }
            val texto = limpa(if ("html" in tipo) emTexto(bruto) else bruto)
            val de = (a.inteiro("offset") ?: 0).coerceIn(0, texto.length)
            val fim = minOf(texto.length, de + PEDACO)
            "[HTTP ${r.code} ${r.request.url}]\n${texto.substring(de, fim)}" + if (fim < texto.length) "\n[characters $de-$fim of ${texto.length}; continue with offset $fim]" else ""
        }
    }

    suspend fun github(a: Args, conta: GitHub?): String {
        val caminho = a.texto("path")!!.removePrefix("https://api.github.com")
        require(caminho.startsWith("/") && !caminho.startsWith("//")) { "path must start with /" }
        val metodo = a.texto("method")!!
        val corpo = a.texto("body")?.takeIf { it.isNotBlank() }
        if (corpo != null) require(runCatching { Json.parseToJsonElement(corpo) }.isSuccess) { "body is not valid JSON" }
        val url = "https://api.github.com$caminho".toHttpUrlOrNull()?.takeIf { it.host == "api.github.com" } ?: throw IllegalArgumentException("invalid path")
        val p = Request.Builder().url(url).header("user-agent", AGENTE).header("accept", "application/vnd.github+json").header("x-github-api-version", "2022-11-28")
            .method(metodo, if (metodo == "GET") null else (corpo ?: "").toRequestBody(if (corpo == null) null else JSON))
        if (conta != null) p.header("authorization", "Bearer ${conta.token}")
        // Sem seguir redirecionamento: o token não sai de api.github.com.
        return clienteHttp.usa(p.build()) { r -> "[HTTP ${r.code}]\n${enxuga(r.body.string())}" + if (r.code in listOf(401, 403, 404) && conta == null) "\n[No GitHub account is connected. The user can connect one in the app, under Accounts.]" else "" }
    }

    /** As respostas do GitHub repetem dezenas de endereços e campos vazios: fora eles, cabe muito mais no contexto. */
    private fun enxuga(t: String): String {
        fun limpo(e: JsonElement): JsonElement = when (e) {
            is JsonObject -> JsonObject(e.filter { (k, v) -> !(v is JsonNull || k == "node_id" || k == "_links" || k == "gravatar_id" || (k.endsWith("_url") && k != "html_url" && k != "clone_url" && k != "details_url") || (k == "url")) }.mapValues { limpo(it.value) })
            is JsonArray -> JsonArray(e.map(::limpo))
            else -> e
        }
        return runCatching { limpo(Json.parseToJsonElement(t)).toString() }.getOrDefault(t)
    }

    /** Confere um token e diz de quem é. */
    suspend fun entraNoGitHub(token: String): GitHub {
        val t = token.trim().also { require(it.isNotEmpty() && it.all { c -> c in '!'..'~' }) { "invalid token" } }
        return clienteHttp.usa(Request.Builder().url("https://api.github.com/user").header("authorization", "Bearer $t").header("user-agent", AGENTE).build()) { r ->
            val o = r.json()
            GitHub(o.texto("login") ?: throw ErroApi(ErroApi.Tipo.DESCONECTADO, "GitHub refused the token (HTTP ${r.code})"), (o["id"] as? JsonPrimitive)?.longOrNull ?: 0, t)
        }
    }
    suspend fun repositorios(conta: GitHub): List<String> = clienteHttp.usa(Request.Builder().url("https://api.github.com/user/repos?sort=pushed&per_page=100").header("authorization", "Bearer ${conta.token}").header("user-agent", AGENTE).build()) { r ->
        (runCatching { Json.parseToJsonElement(r.body.string()) }.getOrNull() as? JsonArray).orEmpty().mapNotNull { it.jsonObject.texto("full_name") }
    }
}
