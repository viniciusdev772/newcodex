package dev.newcodex.nucleo

import java.util.concurrent.ConcurrentHashMap
import kotlinx.serialization.json.*
import okhttp3.OkHttpClient
import okhttp3.Request
import okhttp3.RequestBody.Companion.toRequestBody

/** O que as telas pedem ao GitHub. Uma lista que não mudou volta como "304", que não gasta dados nem o limite de pedidos. */
class GitHubApi(private val conta: () -> GitHub?, private val http: OkHttpClient = clienteHttp, private val base: String = "https://api.github.com") {
    data class Repo(val nome: String, val privado: Boolean, val descricao: String, val linguagem: String, val copia: Boolean)
    data class Tarefa(val numero: Int, val titulo: String, val autor: String, val rascunho: Boolean, val ehPr: Boolean, val ramo: String)
    data class Execucao(val nome: String, val estado: String, val url: String)
    data class Detalhe(val ramoPadrao: String, val podeEnviar: Boolean)

    private val guardados = ConcurrentHashMap<String, Pair<String, JsonElement>>()

    private suspend fun pede(caminho: String, corpo: JsonObject? = null, token: String? = conta()?.token): Pair<JsonElement, okhttp3.Headers> {
        val chave = "${token.hashCode()}$caminho"
        val velho = guardados[chave].takeIf { corpo == null }
        val p = Request.Builder().url(base + caminho).header("user-agent", AGENTE).header("accept", "application/vnd.github+json").header("x-github-api-version", "2022-11-28")
        if (token != null) p.header("authorization", "Bearer $token")
        if (velho != null) p.header("if-none-match", velho.first)
        if (corpo != null) p.post(corpo.toString().toRequestBody(JSON))
        return http.usa(p.build()) { r ->
            if (r.code == 304 && velho != null) return@usa velho.second to r.headers
            val e = runCatching { Json.parseToJsonElement(r.body.string()) }.getOrNull() ?: JsonObject(emptyMap())
            if (!r.isSuccessful) {
                val o = e as? JsonObject
                val erros = (o?.get("errors") as? JsonArray)?.mapNotNull { (it as? JsonObject)?.texto("message") }.orEmpty()
                throw ErroApi(if (r.code == 401) ErroApi.Tipo.DESCONECTADO else ErroApi.Tipo.OUTRO, (listOfNotNull(o?.texto("message")) + erros).joinToString(": ").ifEmpty { "HTTP ${r.code}" }, r.code.toString())
            }
            r.header("etag")?.let { if (corpo == null) guardados[chave] = it to e }
            e to r.headers
        }
    }
    private suspend fun lista(caminho: String) = (pede(caminho).first.let { if (it is JsonObject) it["items"] ?: it["workflow_runs"] else it } as? JsonArray).orEmpty().map { it.jsonObject }
    private fun repo(o: JsonObject) = Repo(o.texto("full_name").orEmpty(), o.sim("private"), limpa(o.txt("description")), o.txt("language"), o.sim("fork"))
    /** null do JSON vira vazio, e não a palavra "null". */
    private fun JsonObject.txt(k: String) = (this[k] as? JsonPrimitive)?.contentOrNull.orEmpty()

    /** Confere um token e diz de quem é, e até quando vale. */
    suspend fun entra(token: String): GitHub {
        val t = token.trim().also { require(it.isNotEmpty() && it.all { c -> c in '!'..'~' }) { "invalid token" } }
        val (e, cabecas) = pede("/user", token = t)
        val o = e.jsonObject
        return GitHub(o.txt("login"), (o["id"] as? JsonPrimitive)?.longOrNull ?: 0, t, cabecas["github-authentication-token-expiration"]?.take(10).orEmpty())
    }
    suspend fun meus(pagina: Int = 1): List<Repo> = lista("/user/repos?sort=pushed&per_page=100&page=$pagina").map(::repo)
    suspend fun procura(texto: String): List<Repo> = lista("/search/repositories?per_page=30&q=${java.net.URLEncoder.encode(texto, "UTF-8")}").map(::repo)
    suspend fun detalhe(repo: String): Detalhe = pede("/repos/$repo").first.jsonObject.let { Detalhe(it.txt("default_branch").ifEmpty { "main" }, it.obj("permissions")?.sim("push") ?: false) }
    /** Issues e pull requests abertos: para o GitHub, um PR também é uma issue. */
    suspend fun abertas(repo: String): List<Tarefa> = lista("/repos/$repo/issues?state=open&per_page=50").map { o -> Tarefa(o.inteiro("number") ?: 0, limpa(o.txt("title")), o.obj("user")?.txt("login").orEmpty(), o.sim("draft"), "pull_request" in o, "") }
    suspend fun execucoes(repo: String, ramo: String): List<Execucao> = lista("/repos/$repo/actions/runs?per_page=5&branch=${java.net.URLEncoder.encode(ramo, "UTF-8")}").map { o -> Execucao(limpa(o.txt("name")), o.txt("conclusion").ifEmpty { o.txt("status") }, o.txt("html_url")) }.distinctBy { it.nome }
    /** O endereço do pull request criado. */
    suspend fun criaPr(repo: String, titulo: String, texto: String, de: String, para: String): String = pede("/repos/$repo/pulls", buildJsonObject { put("title", titulo); put("body", texto); put("head", de); put("base", para) }).first.jsonObject.txt("html_url")
    /** Cria na conta da pessoa e devolve "dono/nome". Privado, a não ser que ela diga o contrário. */
    suspend fun criaRepo(nome: String, privado: Boolean, descricao: String = ""): String = pede("/user/repos", buildJsonObject { put("name", nome); put("private", privado); if (descricao.isNotEmpty()) put("description", descricao) }).first.jsonObject.txt("full_name")
    suspend fun prDoRamo(repo: String, ramo: String): String? = lista("/repos/$repo/pulls?state=open&head=${repo.substringBefore('/')}:${java.net.URLEncoder.encode(ramo, "UTF-8")}").firstOrNull()?.txt("html_url")

    companion object {
        /**
         * A página do GitHub que cria o token já com nome, prazo e permissões preenchidos. Falta escolher "All repositories": sem isso ele não
         * serve ao repositório que for criado depois. `administration` cria repositórios e muda os ajustes deles (também deixa apagar; o app
         * pergunta sempre antes de um DELETE).
         */
        const val CRIA_TOKEN = "https://github.com/settings/personal-access-tokens/new?name=NewCodex+Android&description=App+NewCodex&expires_in=90&administration=write&contents=write&pull_requests=write&issues=write&workflows=write&actions=write&pages=write&deployments=write&environments=write&statuses=write&repository_hooks=write&secrets=write&actions_variables=write&security_events=read&discussions=write&gists=write&starring=write"
        /** O token clássico: menos cuidadoso, mas serve também às organizações de que a pessoa participa e aos repositórios de outros. */
        const val CRIA_CLASSICO = "https://github.com/settings/tokens/new?description=NewCodex+Android&scopes=repo,workflow,gist,read:org,read:user,write:discussion"
    }
}
