package dev.newcodex.nucleo

import java.io.IOException
import java.net.InetAddress
import java.util.Base64
import java.util.concurrent.ConcurrentHashMap
import java.util.concurrent.TimeUnit
import kotlinx.coroutines.*
import kotlinx.coroutines.sync.Mutex
import kotlinx.coroutines.sync.withLock
import kotlinx.serialization.json.*
import okhttp3.*
import okhttp3.HttpUrl.Companion.toHttpUrl
import okhttp3.HttpUrl.Companion.toHttpUrlOrNull
import okhttp3.RequestBody.Companion.toRequestBody

/** Login OAuth 2.1 dos servidores MCP, pelo navegador do celular: https://modelcontextprotocol.io/specification/2026-07-28/basic/authorization. O mesmo que src/mcp/mcp-login.mjs. */
class LoginMcp(private val guarda: Guarda, http: OkHttpClient = clienteHttp) {
    private val http = http.newBuilder().callTimeout(20, TimeUnit.SECONDS).build() // redirecionamento nunca é seguido: levaria o código e os tokens para onde não foi conferido
    private val vez = Mutex(); private val enviados = ConcurrentHashMap<String, String>(); private val desafios = ConcurrentHashMap<String, Map<String, String>>()
    private companion object { const val FOLGA = 60_000L }
    private class Negou(mensagem: String, val codigo: String) : IOException(mensagem)

    private fun tudo() = guarda.le("mcp-login")?.let { runCatching { Json.parseToJsonElement(it).jsonObject }.getOrNull() } ?: JsonObject(emptyMap())
    private fun grava(chave: String, o: JsonObject?) { val t = if (o == null) tudo() - chave else tudo() + (chave to o); guarda.grava("mcp-login", if (t.isEmpty()) null else JsonObject(t).toString()) }
    /** O nome e o endereço: a credencial nunca vai para outro lugar. */
    private fun chave(s: ServidorMcp) = "${s.nome}\n${s.url}"
    private fun JsonObject.numero(k: String) = (this[k] as? JsonPrimitive)?.longOrNull
    private fun serve(c: JsonObject, recusado: String? = null) = c.texto("access_token")?.takeIf { it != recusado && c.numero("expira").let { e -> e == null || e - System.currentTimeMillis() > FOLGA } }

    private fun local(h: String) = h == "localhost" || h.endsWith(".localhost") || h == "::1" || (h.startsWith("127.") && h.all { it.isDigit() || it == '.' })
    private suspend fun interno(h: String, todos: Boolean = false): Boolean { if (local(h)) return true
        val l = withContext(Dispatchers.IO) { runCatching { InetAddress.getAllByName(h).toList() }.getOrDefault(emptyList()) }; if (l.isEmpty()) return false
        fun privado(x: InetAddress): Boolean { val b = x.address; return x.isAnyLocalAddress || x.isLoopbackAddress || x.isLinkLocalAddress || x.isSiteLocalAddress || x.isMulticastAddress || (b.size == 16 && (b[0].toInt() and 0xfe) == 0xfc) || (b.size == 4 && (b[0].toInt() and 0xff) == 100 && (b[1].toInt() and 0xc0) == 64) }
        return if (todos) l.all(::privado) else l.any(::privado) }
    /** Um endereço que veio de fora é conferido antes de se buscar nele ou abri-lo. */
    private suspend fun confere(u: String?, publico: Boolean): HttpUrl { val x = u?.toHttpUrlOrNull() ?: throw FalhaDita("the server sent an invalid address", "mcp_endereco", "${u?.take(80)}")
        if (!(x.isHttps || local(x.host)) || x.username.isNotEmpty() || x.password.isNotEmpty() || (publico && interno(x.host))) throw FalhaDita("address refused: ${x.scheme}://${x.host}", "mcp_endereco", "${x.scheme}://${x.host}"); return x }
    private suspend fun json(u: HttpUrl): JsonObject? = try { http.usa(Request.Builder().url(u).header("accept", "application/json").build()) { r -> if (r.isSuccessful) runCatching { Json.parseToJsonElement(r.body.string()) as? JsonObject }.getOrNull() else null } } catch (e: IOException) { currentCoroutineContext().ensureActive(); null }

    /** Ao servidor de autorização. Um cliente com segredo o manda no corpo ou no Basic, como o registro disser. */
    private suspend fun posta(url: String, c: JsonObject, vararg campos: Pair<String, String?>): JsonObject { val segredo = c.texto("client_secret"); val id = c.texto("client_id").orEmpty()
        val f = FormBody.Builder(); for ((k, v) in campos) if (v != null) f.add(k, v); f.add("client_id", id); val r = Request.Builder().url(url).header("accept", "application/json")
        if (segredo != null) { if (c.texto("metodo") == "client_secret_post") f.add("client_secret", segredo) else r.header("authorization", "Basic ${Base64.getEncoder().encodeToString("${java.net.URLEncoder.encode(id, "UTF-8")}:${java.net.URLEncoder.encode(segredo, "UTF-8")}".encodeToByteArray())}") }
        return http.usa(r.post(f.build()).build()) { x -> val o = runCatching { Json.parseToJsonElement(x.body.string()).jsonObject }.getOrDefault(JsonObject(emptyMap())); if (!x.isSuccessful) { val e = limpa(o.texto("error") ?: "${x.code}").take(60); throw Negou("the authorization server refused ($e) ${limpa(o.texto("error_description").orEmpty()).take(200)}".trim(), e) }; o } }
    private fun tokens(t: JsonObject): Map<String, JsonElement> { val a = t.texto("access_token").orEmpty(); if (a.isEmpty() || !a.all { it in '!'..'~' } || !(t.texto("token_type") ?: "bearer").equals("bearer", true)) throw IOException("the authorization server returned an invalid token")
        return buildMap { put("access_token", JsonPrimitive(a)); t.texto("refresh_token")?.let { put("refresh_token", JsonPrimitive(it)) }; put("expira", t.inteiro("expires_in")?.takeIf { it > 0 }?.let { JsonPrimitive(System.currentTimeMillis() + it * 1000L) } ?: JsonNull) } }

    /** O token para este servidor, renovado se preciso. null: ninguém entrou. */
    suspend fun token(s: ServidorMcp): String? { val k = chave(s); val c = tudo().obj(k) ?: return null
        val t = serve(c) ?: renova(k, null) ?: c.texto("access_token")?.takeIf { (c.numero("expira") ?: Long.MAX_VALUE) > System.currentTimeMillis() }; if (t != null) enviados[k] = t; return t }
    /** O refresh token muda a cada uso: uma renovação por vez, e cancelar entre a resposta e a gravação perderia o login. */
    private suspend fun renova(k: String, recusado: String?): String? = vez.withLock { val c = tudo().obj(k) ?: return null; serve(c, recusado)?.let { return it }; val r = c.texto("refresh_token") ?: return null
        withContext(NonCancellable) { try { val t = posta(c.texto("token_endpoint")!!, c, "grant_type" to "refresh_token", "refresh_token" to r, "resource" to c.texto("resource")); grava(k, JsonObject(c + tokens(t))); t.texto("access_token") }
        catch (e: Negou) { if (e.codigo in setOf("invalid_grant", "invalid_client", "unauthorized_client")) grava(k, JsonObject(c - setOf("access_token", "refresh_token", "expira"))); null } catch (_: IOException) { null } } }

    private fun desafio(r: Response) = r.challenges().firstOrNull { it.scheme.equals("bearer", true) }?.authParams?.mapNotNull { (k, v) -> k?.lowercase()?.let { it to v } }?.toMap().orEmpty()
    /** Um 401 ou 403. true: há um token novo, vale tentar de novo. */
    suspend fun recusou(s: ServidorMcp, r: Response): Boolean { val k = chave(s); val d = desafio(r); desafios[k] = d
        if (r.code == 403) { if (d["error"] == "insufficient_scope") tudo().obj(k)?.let { c -> grava(k, JsonObject(c + ("pedir" to JsonPrimitive(junta(c.texto("pedir"), d["scope"]))))) }; return false } // só um novo consentimento resolve
        return renova(k, enviados[k]) != null }
    private fun junta(vararg e: Any?) = e.flatMap { x -> when (x) { is JsonArray -> x.map { textoDe(it) }; is List<*> -> x.map { "$it" }; null -> emptyList(); else -> "$x".split(' ') } }.filter { it.isNotEmpty() }.distinct().joinToString(" ")

    /** O que o servidor publica sobre quem autoriza: RFC 9728 e RFC 8414. */
    private suspend fun descobre(url: HttpUrl, d: Map<String, String>, publico: Boolean): Pair<JsonObject, JsonObject> {
        fun raiz(u: HttpUrl, c: String) = u.newBuilder().encodedPath(c).query(null).fragment(null).build()
        val caminho = url.encodedPath.trimEnd('/'); val onde = d["resource_metadata"]?.let { listOf(confere(it, publico)) } ?: (listOfNotNull(caminho.takeIf { it.isNotEmpty() }, "").map { raiz(url, "/.well-known/oauth-protected-resource$it") })
        var recurso: JsonObject? = null; for (o in onde) { recurso = json(o); if (recurso != null) break }
        val emissores = (recurso?.get("authorization_servers") as? JsonArray).orEmpty().map { textoDe(it) }; if (recurso == null || emissores.isEmpty()) throw FalhaDita("the server does not say how to sign in", "mcp_sem_login")
        val alvo = recurso.texto("resource")?.toHttpUrlOrNull(); if (alvo == null || alvo.host != url.host || alvo.port != url.port || alvo.scheme != url.scheme || !"$caminho/".startsWith("${alvo.encodedPath.trimEnd('/')}/")) throw FalhaDita("the sign-in metadata belongs to another resource", "mcp_endereco", "${recurso.texto("resource")?.take(80)}")
        for (e in emissores) { val i = confere(e, publico); val p = i.encodedPath.trimEnd('/')
            for (c in listOf("/.well-known/oauth-authorization-server$p", "/.well-known/openid-configuration$p", "$p/.well-known/openid-configuration").distinct()) { val m = json(raiz(i, c)) ?: continue; if (m.texto("issuer") != e) continue
                if ((m["code_challenge_methods_supported"] as? JsonArray).orEmpty().none { textoDe(it) == "S256" }) throw FalhaDita("the authorization server has no PKCE S256", "mcp_sem_login")
                for (k in listOf("authorization_endpoint", "token_endpoint")) confere(m.texto(k), publico); for (k in listOf("registration_endpoint", "revocation_endpoint")) m.texto(k)?.let { confere(it, publico) }
                return m to recurso } }
        throw FalhaDita("no valid authorization server metadata", "mcp_sem_login") }

    /** `abre` mostra o endereço no navegador; `pagina`, o que ele diz no fim. */
    suspend fun entra(s: ServidorMcp, pagina: String, abre: (String) -> Unit) {
        val url = s.url!!.toHttpUrlOrNull()?.newBuilder()?.fragment(null)?.build() ?: throw FalhaDita("invalid address", "mcp_endereco", s.url); if (!url.isHttps && !local(url.host)) throw FalhaDita("signing in needs https", "mcp_endereco", "http://${url.host}")
        val publico = !interno(url.host, true); val k = chave(s); val visto = desafios[k].orEmpty()
        // Pergunta ao próprio servidor onde e com que permissões entrar.
        val d = visto + (try { http.usa(Request.Builder().url(url).header("accept", "application/json, text/event-stream").post("{\"jsonrpc\":\"2.0\",\"id\":1,\"method\":\"ping\"}".toRequestBody(JSON)).build()) { desafio(it) } } catch (e: IOException) { currentCoroutineContext().ensureActive(); emptyMap() })
        val (m, recurso) = descobre(url, d, publico); val emissor = m.texto("issuer")!!; val antes = tudo().obj(k)?.takeIf { it.texto("emissor") == emissor }
        var escopo = junta(antes?.texto("escopo"), antes?.texto("pedir"), d["scope"] ?: recurso["scopes_supported"], s.escopos); if ((m["scopes_supported"] as? JsonArray).orEmpty().any { textoDe(it) == "offline_access" }) escopo = junta(escopo, "offline_access")
        Retorno(0, "/callback").use { srv -> val volta = "http://127.0.0.1:${srv.porta}/callback"
            val cliente: JsonObject = s.cliente?.let { buildJsonObject { put("client_id", it) } } ?: run { val r = m.texto("registration_endpoint") ?: throw FalhaDita("this server does not register new apps", "mcp_sem_registro")
                http.usa(Request.Builder().url(r).post(buildJsonObject { put("client_name", "NewCodex"); put("application_type", "native"); putJsonArray("redirect_uris") { add(volta) }; put("token_endpoint_auth_method", "none"); putJsonArray("grant_types") { add("authorization_code"); add("refresh_token") }; putJsonArray("response_types") { add("code") }; if (escopo.isNotEmpty()) put("scope", escopo) }.toString().toRequestBody(JSON)).build()) { x ->
                    val o = runCatching { Json.parseToJsonElement(x.body.string()).jsonObject }.getOrDefault(JsonObject(emptyMap())); val id = o.texto("client_id"); if (!x.isSuccessful || id == null) { val porque = limpa(o.texto("error_description") ?: o.texto("error") ?: "HTTP ${x.code}").take(200); throw FalhaDita("the server refused to register the app: $porque", "mcp_registro", porque) }
                    buildJsonObject { put("client_id", id); o.texto("client_secret")?.let { put("client_secret", it); put("metodo", o.texto("token_endpoint_auth_method")) } } } }
            val (state, verificador) = List(2) { aleatorio() }; val alvo = recurso.texto("resource")!!
            val p = coroutineScope { val chegou = async { srv.espera(state, pagina) }
                abre(m.texto("authorization_endpoint")!!.toHttpUrl().newBuilder().apply { for ((a, v) in listOf("response_type" to "code", "client_id" to cliente.texto("client_id")!!, "redirect_uri" to volta, "state" to state, "resource" to alvo, "code_challenge_method" to "S256", "code_challenge" to desafio(verificador)) + (if (escopo.isEmpty()) emptyList() else listOf("scope" to escopo))) setQueryParameter(a, v) }.build().toString()); chegou.await() }
            val iss = p.queryParameter("iss"); if (if (iss == null) m.sim("authorization_response_iss_parameter_supported") else iss != emissor) throw FalhaDita("the answer came from another authorization server", "login_nao_conferiu") // RFC 9207, antes de usar o código
            val codigo = p.queryParameter("code") ?: throw RecusouLogin(limpa(p.queryParameter("error") ?: "no code").take(100))
            withContext(NonCancellable) { val t = posta(m.texto("token_endpoint")!!, cliente, "grant_type" to "authorization_code", "code" to codigo, "code_verifier" to verificador, "redirect_uri" to volta, "resource" to alvo)
                vez.withLock { grava(k, JsonObject(cliente + tokens(t) + buildJsonObject { put("nome", s.nome); put("emissor", emissor); put("resource", alvo); put("token_endpoint", m.texto("token_endpoint")); m.texto("revocation_endpoint")?.let { put("revocation_endpoint", it) }; put("escopo", junta(escopo, t.texto("scope"))) })) } }
            desafios -= k }
    }
    fun entrou(s: ServidorMcp) = tudo().obj(chave(s))?.let { it.texto("refresh_token") != null || serve(it) != null } == true
    /** Esquece o login aqui. false: o servidor não confirmou que o cancelou. */
    suspend fun sai(s: ServidorMcp): Boolean { val k = chave(s); val c = vez.withLock { tudo().obj(k).also { grava(k, null) } } ?: return true; enviados -= k
        val t = c.texto("refresh_token") ?: c.texto("access_token") ?: return true; val onde = c.texto("revocation_endpoint") ?: return false
        return try { posta(onde, c, "token" to t, "token_type_hint" to if (c.texto("refresh_token") != null) "refresh_token" else "access_token"); true } catch (_: IOException) { false } }
}
