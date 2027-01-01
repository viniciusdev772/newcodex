package dev.newcodex.nucleo

import java.io.IOException
import kotlinx.serialization.json.*
import okhttp3.HttpUrl.Companion.toHttpUrl
import okhttp3.OkHttpClient
import okhttp3.Request

/** Um servidor do catálogo, e o que é preciso preencher para ligar. `jeitos` vazio: nada dele roda num celular. */
class AnuncioMcp(val id: String, val titulo: String, val descricao: String, val versao: String, val site: String?, val repo: String?, val jeitos: List<JeitoMcp>)
/** Um jeito de ligar: por endereço, ou um pacote que roda no Linux. */
class JeitoMcp(val remoto: Boolean, val onde: String, val campos: List<CampoMcp>, private val monta: (Map<String, String>) -> JsonObject) { fun pronto(dito: Map<String, String>): JsonObject { for (c in campos) if (c.obrigatorio && dito[c.chave].isNullOrBlank() && c.padrao.isEmpty()) throw PedidoRuim("${c.chave} is required", "mcp_falta_campo", c.titulo); return ConfigMcp.normaliza(monta(campos.associate { it.chave to (dito[it.chave]?.takeIf { v -> v.isNotBlank() } ?: it.padrao) })) } }

/** O catálogo oficial: https://modelcontextprotocol.io/registry. Ele só diz que o servidor existe e de quem é o nome; não garante que seja bom ou seguro. */
class LojaMcp(private val http: OkHttpClient = clienteHttp, private val api: String = "https://registry.modelcontextprotocol.io") {
    class Pagina(val l: List<AnuncioMcp>, val proxima: String?)
    suspend fun busca(q: String, cursor: String? = null): Pagina = http.usa(Request.Builder().url("$api/v0.1/servers".toHttpUrl().newBuilder().apply { if (q.isNotBlank()) addQueryParameter("search", q.trim()); addQueryParameter("version", "latest"); addQueryParameter("limit", "40"); cursor?.let { addQueryParameter("cursor", it) } }.build()).header("user-agent", AGENTE).build()) { r ->
        if (!r.isSuccessful) throw FalhaDita("HTTP ${r.code}", "http", r.code); val o = r.json()
        Pagina((o["servers"] as? JsonArray).orEmpty().mapNotNull { it as? JsonObject }.filter { it.obj("_meta")?.obj("io.modelcontextprotocol.registry/official")?.texto("status").let { s -> s == null || s == "active" } }.mapNotNull { it.obj("server")?.let(::anuncio) }, o.obj("metadata")?.get("nextCursor")?.let { (it as? JsonPrimitive)?.contentOrNull }?.ifEmpty { null }) }

    companion object {
        private fun entrada(k: String, o: JsonObject, obrigatorio: Boolean = o.sim("isRequired")) = CampoMcp(k, limpa(k).take(120), limpa(o.texto("description").orEmpty()).take(600), if (o["choices"] is JsonArray) CampoMcp.Tipo.UM else CampoMcp.Tipo.TEXTO, obrigatorio, (o["choices"] as? JsonArray).orEmpty().map { textoDe(it) to textoDe(it) }, o.texto("default").orEmpty(), o.sim("isSecret") || ConfigMcp.ehSegredo(k))
        /** Um valor fixo, com `{variáveis}`, ou um que a pessoa preenche. Devolve os campos e como escrever o valor. */
        private fun valor(k: String, o: JsonObject): Pair<List<CampoMcp>, (Map<String, String>) -> String> { val fixo = o.texto("value"); val v = o.obj("variables").orEmpty().mapNotNull { (n, x) -> (x as? JsonObject)?.let { n to it } }
            if (fixo == null) return listOf(entrada(k, o)) to { d -> d[k].orEmpty() }
            return v.map { (n, x) -> entrada(n, x) } to { d -> v.fold(fixo) { t, (n, _) -> t.replace("{$n}", d[n].orEmpty()) } } }
        fun anuncio(s: JsonObject): AnuncioMcp? { val id = s.texto("name") ?: return null
            val longe = (s["remotes"] as? JsonArray).orEmpty().mapNotNull { it as? JsonObject }.mapNotNull { r -> val u = r.texto("url") ?: return@mapNotNull null; val (cu, url) = valor("url", JsonObject(mapOf("value" to JsonPrimitive(u), "variables" to (r.obj("variables") ?: JsonObject(emptyMap()))))); val cab = (r["headers"] as? JsonArray).orEmpty().mapNotNull { it as? JsonObject }.mapNotNull { h -> h.texto("name")?.let { it to valor(it, h) } }
                JeitoMcp(true, u, (cu + cab.flatMap { it.second.first }).distinctBy { it.chave }) { d -> buildJsonObject { put("url", url(d)); if (r.texto("type") == "sse") put("type", "sse"); val h = cab.map { (n, x) -> n to x.second(d) }.filter { it.second.isNotBlank() }; if (h.isNotEmpty()) putJsonObject("headers") { h.forEach { (n, x) -> put(n, x) } } } } }
            val aqui = (s["packages"] as? JsonArray).orEmpty().mapNotNull { it as? JsonObject }.filter { it.obj("transport")?.texto("type").let { t -> t == null || t == "stdio" } }.mapNotNull(::pacote)
            return AnuncioMcp(id, limpa(s.texto("title") ?: id.substringAfterLast('/')).take(120), limpa(s.texto("description").orEmpty()).take(400), s.texto("version").orEmpty(), s.texto("websiteUrl")?.takeIf { it.startsWith("https://") }, s.obj("repository")?.texto("url")?.takeIf { it.startsWith("https://") }, longe + aqui) }
        /** npm e PyPI rodam no Linux do app. Docker, NuGet e os pacotes do computador, não. */
        private fun pacote(p: JsonObject): JeitoMcp? { val n = p.texto("identifier") ?: return null; val v = p.texto("version")?.takeIf { it.isNotEmpty() && it != "latest" }
            val (prog, alvo) = when (p.texto("registryType")) { "npm" -> listOf("npx", "-y") to (if (v == null) n else "$n@$v"); "pypi" -> listOf("uvx") to (if (v == null) n else "$n@$v"); else -> return null }
            fun args(k: String) = (p[k] as? JsonArray).orEmpty().mapNotNull { it as? JsonObject }.map { a -> val nome = a.texto("name"); val rot = (nome ?: a.texto("valueHint") ?: "argument").trimStart('-'); val soNome = nome != null && a.texto("value") == null && a.texto("default") == null && a.texto("valueHint") == null && a.texto("format") == null && !a.sim("isRequired")
                val (c, f) = if (soNome) emptyList<CampoMcp>() to { _: Map<String, String> -> "" } else valor(rot, a); c to { d: Map<String, String> -> val x = f(d); if (soNome) listOf(nome) else if (x.isBlank()) emptyList() else listOfNotNull(nome, x) } }
            val antes = args("runtimeArguments").filter { (_, f) -> f(emptyMap()) != listOf("-y") }; val depois = args("packageArguments"); val env = (p["environmentVariables"] as? JsonArray).orEmpty().mapNotNull { it as? JsonObject }.mapNotNull { e -> e.texto("name")?.let { it to valor(it, e) } }
            return JeitoMcp(false, "${prog[0]} $alvo", (env.flatMap { it.second.first } + antes.flatMap { it.first } + depois.flatMap { it.first }).distinctBy { it.chave }) { d -> buildJsonObject { put("command", prog[0]); putJsonArray("args") { (prog.drop(1) + antes.flatMap { it.second(d) } + alvo + depois.flatMap { it.second(d) }).forEach { add(it) } }
                val e = env.map { (k, x) -> k to x.second(d) }.filter { it.second.isNotBlank() }; if (e.isNotEmpty()) putJsonObject("env") { e.forEach { (k, x) -> put(k, x) } } } } }

        /** Os mais usados, com o endereço oficial de cada um, conferidos em 1/1/2027. `entra`: pede login pelo navegador. */
        class Famoso(val id: String, val nome: String, val url: String, val entra: Boolean, val tema: Tema) { enum class Tema { CODIGO, DADOS, BUSCA, TRABALHO, DESENHO, DINHEIRO } }
        private fun f(id: String, nome: String, url: String, entra: Boolean, t: Famoso.Tema) = Famoso(id, nome, url, entra, t)
        val FAMOSOS = listOf(
            f("github", "GitHub", "https://api.githubcopilot.com/mcp/", true, Famoso.Tema.CODIGO), f("context7", "Context7", "https://mcp.context7.com/mcp", false, Famoso.Tema.CODIGO), f("deepwiki", "DeepWiki", "https://mcp.deepwiki.com/mcp", false, Famoso.Tema.CODIGO), f("grep", "Grep.app", "https://mcp.grep.app", false, Famoso.Tema.CODIGO), f("sentry", "Sentry", "https://mcp.sentry.dev/mcp", true, Famoso.Tema.CODIGO), f("vercel", "Vercel", "https://mcp.vercel.com", true, Famoso.Tema.CODIGO),
            f("netlify", "Netlify", "https://netlify-mcp.netlify.app/mcp", true, Famoso.Tema.CODIGO), f("railway", "Railway", "https://mcp.railway.com", true, Famoso.Tema.CODIGO), f("cloudflare", "Cloudflare", "https://mcp.cloudflare.com/mcp", true, Famoso.Tema.CODIGO), f("huggingface", "Hugging Face", "https://huggingface.co/mcp", false, Famoso.Tema.CODIGO), f("mslearn", "Microsoft Learn", "https://learn.microsoft.com/api/mcp", false, Famoso.Tema.CODIGO),
            f("supabase", "Supabase", "https://mcp.supabase.com/mcp", true, Famoso.Tema.DADOS), f("neon", "Neon", "https://mcp.neon.tech/mcp", true, Famoso.Tema.DADOS), f("airtable", "Airtable", "https://mcp.airtable.com/mcp", true, Famoso.Tema.DADOS), f("posthog", "PostHog", "https://mcp.posthog.com/mcp", true, Famoso.Tema.DADOS),
            f("exa", "Exa", "https://mcp.exa.ai/mcp", false, Famoso.Tema.BUSCA), f("firecrawl", "Firecrawl", "https://mcp.firecrawl.dev/v2/mcp", false, Famoso.Tema.BUSCA), f("tavily", "Tavily", "https://mcp.tavily.com/mcp", true, Famoso.Tema.BUSCA),
            f("notion", "Notion", "https://mcp.notion.com/mcp", true, Famoso.Tema.TRABALHO), f("linear", "Linear", "https://mcp.linear.app/mcp", true, Famoso.Tema.TRABALHO), f("atlassian", "Atlassian", "https://mcp.atlassian.com/v1/mcp", true, Famoso.Tema.TRABALHO), f("todoist", "Todoist", "https://ai.todoist.net/mcp", true, Famoso.Tema.TRABALHO), f("clickup", "ClickUp", "https://mcp.clickup.com/mcp", true, Famoso.Tema.TRABALHO), f("monday", "monday.com", "https://mcp.monday.com/mcp", true, Famoso.Tema.TRABALHO), f("intercom", "Intercom", "https://mcp.intercom.com/mcp", true, Famoso.Tema.TRABALHO),
            f("figma", "Figma", "https://mcp.figma.com/mcp", true, Famoso.Tema.DESENHO), f("canva", "Canva", "https://mcp.canva.com/mcp", true, Famoso.Tema.DESENHO), f("webflow", "Webflow", "https://mcp.webflow.com/mcp", true, Famoso.Tema.DESENHO), f("wix", "Wix", "https://mcp.wix.com/mcp", true, Famoso.Tema.DESENHO),
            f("mercadopago", "Mercado Pago", "https://mcp.mercadopago.com/mcp", true, Famoso.Tema.DINHEIRO), f("stripe", "Stripe", "https://mcp.stripe.com", true, Famoso.Tema.DINHEIRO), f("paypal", "PayPal", "https://mcp.paypal.com/mcp", true, Famoso.Tema.DINHEIRO))
    }
}
