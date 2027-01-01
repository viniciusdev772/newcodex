package dev.newcodex.nucleo

import java.io.IOException
import java.math.BigInteger
import java.net.InetAddress
import java.net.ServerSocket
import java.security.KeyFactory
import java.security.MessageDigest
import java.security.SecureRandom
import java.security.Signature
import java.security.spec.RSAPublicKeySpec
import java.util.Base64
import java.util.UUID
import kotlinx.coroutines.*
import kotlinx.coroutines.sync.Mutex
import kotlinx.coroutines.sync.withLock
import kotlinx.serialization.json.*
import okhttp3.*
import okhttp3.HttpUrl.Companion.toHttpUrl
import okhttp3.RequestBody.Companion.toRequestBody

/** Onde os logins ficam. No app, cifrado pelo Keystore do Android; nos testes, na memória. */
interface Guarda {
    fun le(nome: String): String?
    fun grava(nome: String, valor: String?)
}

private val B64 = Base64.getUrlEncoder().withoutPadding()
internal fun aleatorio() = B64.encodeToString(ByteArray(32).also { SecureRandom().nextBytes(it) })
internal fun desafio(verificador: String) = B64.encodeToString(MessageDigest.getInstance("SHA-256").digest(verificador.encodeToByteArray()))

/** Espera o navegador voltar em 127.0.0.1. Só o pedido com o nosso `state` conta: qualquer app do aparelho pode bater nesta porta. */
internal class Retorno(porta: Int, private val caminho: String) : AutoCloseable {
    private val srv = try { ServerSocket(porta, 8, InetAddress.getByName("127.0.0.1")) } catch (e: IOException) { if (porta == 0) throw e; ServerSocket(0, 8, InetAddress.getByName("127.0.0.1")) }
    val porta get() = srv.localPort

    suspend fun espera(state: String, pagina: String): HttpUrl = withTimeout(600_000) {
        withContext(Dispatchers.IO) {
            fechandoAoCancelar(srv::close) {
                var achado: HttpUrl? = null
                while (achado == null) {
                    achado = srv.accept().use { s ->
                        try {
                            s.soTimeout = 5000
                            val linha = s.getInputStream().bufferedReader().readLine().orEmpty().split(' ')
                            val url = linha.getOrNull(1)?.takeIf { linha[0] == "GET" && it.startsWith("/") }?.let { runCatching { "http://127.0.0.1$it".toHttpUrl() }.getOrNull() }
                            val nosso = url?.encodedPath == caminho && url.queryParameter("state") == state
                            val corpo = if (nosso) "<!doctype html><meta charset=utf-8><meta name=viewport content=\"width=device-width\"><p>$pagina".encodeToByteArray() else ByteArray(0)
                            s.getOutputStream().apply { write("HTTP/1.1 ${if (nosso) "200 OK" else "404 Not Found"}\r\ncontent-type: text/html\r\ncontent-length: ${corpo.size}\r\nconnection: close\r\n\r\n".encodeToByteArray()); write(corpo); flush() }
                            url.takeIf { nosso }
                        } catch (_: IOException) { null } // um cliente que caiu não encerra o login
                    }
                }
                achado
            }
        }
    }
    override fun close() = srv.close()
}

class RecusouLogin(motivo: String) : IOException(motivo)

/** "Sign in with ChatGPT", o caminho oficial para apps locais: https://developers.openai.com/siwc/token-sharing-open-source/sign-in. O mesmo de src/provedores/auth.mjs. */
/** `id`: onde ela é guardada. A pessoa pode ter mais de uma; a primeira é "chatgpt". */
class ContaChatGpt(private val guarda: Guarda, private val http: OkHttpClient = clienteHttp, private val emissor: String = "https://auth.openai.com", val id: String = "chatgpt") {
    private companion object {
        const val RECURSO = "https://api.openai.com/v1"
        const val PLANO = "chatgpt.tokens.use.direct"
        /** Só estes significam que a sessão acabou; o resto é falha temporária e preserva o login. */
        val ACABOU = setOf("invalid_grant", "invalid_refresh_token", "token_expired", "refresh_token_expired", "refresh_token_invalidated", "refresh_token_reused")
    }
    private val vez = Mutex() // o refresh token muda a cada uso: duas renovações juntas derrubariam o login

    private fun conta() = guarda.le(id)?.let { Json.parseToJsonElement(it).jsonObject } ?: JsonObject(emptyMap())
    private fun grava(o: Map<String, JsonElement>) = guarda.grava(id, JsonObject(o).toString())
    val email get() = conta().takeIf { "refresh_token" in it }?.texto("email")

    private suspend fun posta(caminho: String, vararg campos: Pair<String, String>): JsonObject = http.usa(Request.Builder().url("$emissor$caminho").post(FormBody.Builder().apply { campos.forEach { (k, v) -> add(k, v) } }.build()).build()) { r ->
        val o = r.json()
        if (!r.isSuccessful) { val e = o["error"]; val motivo = o.texto("error_description") ?: (e as? JsonObject)?.texto("message") ?: "${r.code}"; throw ErroApiDito(ErroApi.Tipo.OUTRO, "OpenAI refused: $motivo", "openai_recusou", listOf(motivo), (e as? JsonObject)?.texto("code") ?: (e as? JsonPrimitive)?.content, temporario = r.code >= 500) }
        o
    }
    private fun tokens(t: JsonObject) = mapOf("access_token" to t.getValue("access_token"), "refresh_token" to t.getValue("refresh_token"), "expira" to JsonPrimitive(System.currentTimeMillis() + (t.inteiro("expires_in") ?: 0) * 1000L))

    /** `abre` mostra o endereço no navegador do sistema; `pagina`, o que ele diz no fim. Devolve o e-mail. */
    suspend fun entra(pagina: String, abre: (String) -> Unit): String {
        if (conta().texto("host_id") == null) grava(conta() + ("host_id" to JsonPrimitive("urn:uuid:${UUID.randomUUID()}"))) // identifica este aparelho, antes do primeiro login
        val c = conta()
        val registrado = c.texto("client_id")
        val (state, nonce, verificador) = List(3) { aleatorio() }
        return Retorno(1455, "/auth/callback").use { srv ->
            val volta = "http://127.0.0.1:${srv.porta}/auth/callback"
            val url = "$emissor/api/accounts/authorize".toHttpUrl().newBuilder().apply {
                if (registrado == null) { addQueryParameter("client_id", "dynamic_agent_client"); addQueryParameter("agent_name_hint", "NewCodex") }
                else { addQueryParameter("client_id", registrado); addQueryParameter("login_hint", c.texto("email").orEmpty()); if (c.sim("sem_plano")) addQueryParameter("prompt", "consent") }
                for ((k, v) in listOf("ext_agent_host_id" to c.texto("host_id")!!, "response_type" to "code", "redirect_uri" to volta, "scope" to "openid profile email offline_access resource.invoke $PLANO", "resource" to RECURSO,
                    "state" to state, "nonce" to nonce, "code_challenge_method" to "S256", "code_challenge" to desafio(verificador))) addQueryParameter(k, v)
            }.build()
            coroutineScope {
                val chegou = async { srv.espera(state, pagina) }
                abre(url.toString())
                val p = chegou.await()
                val codigo = p.queryParameter("code") ?: throw RecusouLogin(p.queryParameter("error") ?: "no code")
                val veio = p.queryParameter("client_id")
                val cliente = registrado ?: veio ?: throw FalhaDita("OpenAI returned no client_id", "login_nao_conferiu")
                if (veio != null && veio != cliente) throw FalhaDita("OpenAI returned another client_id", "login_nao_conferiu")
                val t = posta("/api/accounts/oauth/token", "grant_type" to "authorization_code", "client_id" to cliente, "code" to codigo, "code_verifier" to verificador, "redirect_uri" to volta, "resource" to RECURSO)
                val chaves = http.usa(Request.Builder().url("$emissor/.well-known/jwks.json").build()) { it.json()["keys"]?.jsonArray.orEmpty().map { k -> k.jsonObject } }
                val quem = confereIdToken(t.texto("id_token").orEmpty(), cliente, nonce, chaves)
                if (c.texto("sub") != null && c.texto("sub") != quem.texto("sub")) throw RecusouLogin("other account")
                val base = mapOf("host_id" to c.getValue("host_id"), "client_id" to JsonPrimitive(cliente), "sub" to quem.getValue("sub"), "email" to JsonPrimitive(quem.texto("email").orEmpty()))
                if (PLANO !in t.texto("scope").orEmpty().split(' ')) { grava(base + ("sem_plano" to JsonPrimitive(true))); throw RecusouLogin("no plan permission") }
                grava(base + tokens(t))
                quem.texto("email").orEmpty()
            }
        }
    }

    internal fun confereIdToken(jwt: String, cliente: String, nonce: String, chaves: List<JsonObject>): JsonObject {
        val d = Base64.getUrlDecoder()
        val partes = jwt.split('.')
        val ok = partes.size == 3 && runCatching {
            val cab = Json.parseToJsonElement(d.decode(partes[0]).decodeToString()).jsonObject
            val k = chaves.first { it.texto("kid") == cab.texto("kid") && it.texto("kty") == "RSA" }
            cab.texto("alg") == "RS256" && Signature.getInstance("SHA256withRSA").run {
                initVerify(KeyFactory.getInstance("RSA").generatePublic(RSAPublicKeySpec(BigInteger(1, d.decode(k.texto("n"))), BigInteger(1, d.decode(k.texto("e"))))))
                update("${partes[0]}.${partes[1]}".encodeToByteArray()); verify(d.decode(partes[2]))
            }
        }.getOrDefault(false)
        if (!ok) throw FalhaDita("invalid ID token signature", "login_nao_conferiu")
        val c = Json.parseToJsonElement(d.decode(partes[1]).decodeToString()).jsonObject
        val aud = c["aud"].let { if (it is JsonArray) it.map { a -> a.jsonPrimitive.content } else listOfNotNull(c.texto("aud")) }
        if (c.texto("iss") != emissor || cliente !in aud || c.texto("nonce") != nonce || ((c["exp"] as? JsonPrimitive)?.longOrNull ?: 0) * 1000 <= System.currentTimeMillis()) throw FalhaDita("the ID token is not from this login", "login_nao_conferiu")
        return c
    }

    suspend fun token(recusado: String? = null): String = vez.withLock {
        val c = conta()
        c.texto("access_token")?.takeIf { it != recusado && ((c["expira"] as? JsonPrimitive)?.longOrNull ?: 0) - System.currentTimeMillis() > 300_000 }?.let { return it }
        val renova = c.texto("refresh_token") ?: throw ErroApi(ErroApi.Tipo.DESCONECTADO, "ChatGPT is not connected")
        // Cancelar entre a resposta e a gravação perderia o token novo, e com ele o login.
        withContext(NonCancellable) {
            try {
                val t = posta("/api/accounts/oauth/token", "grant_type" to "refresh_token", "client_id" to c.texto("client_id").orEmpty(), "refresh_token" to renova, "resource" to RECURSO)
                grava(c + tokens(t))
                t.texto("access_token")!!
            } catch (e: ErroApi) {
                if (e.codigo !in ACABOU) throw e
                grava(c - setOf("access_token", "refresh_token", "expira"))
                throw ErroApi(ErroApi.Tipo.DESCONECTADO, "the ChatGPT session ended")
            }
        }
    }

    /** Devolve false se a OpenAI não confirmou a revogação. */
    suspend fun sai(): Boolean = vez.withLock {
        val c = conta()
        val ok = c.texto("refresh_token")?.let { r -> try { posta("/api/accounts/oauth/revoke", "token" to r, "token_type_hint" to "refresh_token", "client_id" to c.texto("client_id").orEmpty()); true } catch (_: IOException) { false } } ?: true
        grava(c - setOf("access_token", "refresh_token", "expira"))
        ok
    }
}

/** A chave de API da Anthropic, criada pela pessoa no site. O login da assinatura não entra aqui: a Anthropic não deixa outro programa usá-lo. */
class ContaAnthropic(private val guarda: Guarda, private val confere: suspend (String) -> List<Modelo> = { k -> Anthropic { k }.modelos() }) {
    val chave get() = guarda.le("anthropic")
    /** Confere a chave com uma chamada que não custa nada, e só então a guarda. Devolve os modelos que ela pode usar. */
    suspend fun usa(chave: String): List<Modelo> {
        val k = chave.trim(); require(k.isNotEmpty() && k.all { it in '!'..'~' }) { "invalid key" }; if (k.startsWith("sk-ant-oat")) throw FalhaDita("this is the subscription sign-in, which other programs may not use", "anthropic_assinatura")
        return confere(k).ifEmpty { throw FalhaDita("the key works, but gives no access to these models", "anthropic_sem_modelo") }.also { guarda.grava("anthropic", k) }
    }
    fun sai() = guarda.grava("anthropic", null)
}

/** Login do OpenRouter por OAuth PKCE: a pessoa autoriza no navegador, e a chave criada é só deste app. */
class ContaOpenRouter(private val guarda: Guarda, private val http: OkHttpClient = clienteHttp, private val site: String = "https://openrouter.ai") {
    val chave get() = guarda.le("openrouter")
    fun usa(chave: String) = guarda.grava("openrouter", chave.trim().also { require(it.isNotEmpty() && it.all { c -> c in '!'..'~' }) { "invalid key" } })
    /** Esquece a chave aqui. Revogar de verdade só no site. */
    fun sai() = guarda.grava("openrouter", null)

    suspend fun entra(pagina: String, abre: (String) -> Unit) {
        val (verificador, state) = List(2) { aleatorio() }
        Retorno(0, "/callback").use { srv ->
            coroutineScope {
                val chegou = async { srv.espera(state, pagina) }
                abre("$site/auth".toHttpUrl().newBuilder().addQueryParameter("code_challenge", desafio(verificador)).addQueryParameter("code_challenge_method", "S256").addQueryParameter("key_label", "NewCodex Android")
                    .addQueryParameter("callback_url", "http://localhost:${srv.porta}/callback").addQueryParameter("state", state).build().toString())
                val codigo = chegou.await().queryParameter("code") ?: throw RecusouLogin("no code")
                val corpo = buildJsonObject { put("code", codigo); put("code_verifier", verificador); put("code_challenge_method", "S256") }.toString().toRequestBody(JSON)
                usa(http.usa(Request.Builder().url("$site/api/v1/auth/keys").post(corpo).build()) { r -> r.json().texto("key") ?: throw FalhaDita("OpenRouter did not accept the code (HTTP ${r.code})", "openrouter_codigo", r.code) })
            }
        }
    }
}
