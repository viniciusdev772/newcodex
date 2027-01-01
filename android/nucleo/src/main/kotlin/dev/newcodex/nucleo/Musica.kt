package dev.newcodex.nucleo

import java.io.IOException
import java.net.URLEncoder
import kotlinx.coroutines.*
import kotlinx.serialization.json.*
import okhttp3.HttpUrl.Companion.toHttpUrl
import okhttp3.OkHttpClient
import okhttp3.Request

/** Algo que toca: uma música, ou uma rádio (que não tem duração). `id` diz também de onde veio. */
class Faixa(val id: String, val titulo: String, val artista: String, val url: String, val capa: String? = null, val segundos: Int = 0, val fonte: Fonte, val pagina: String? = null, val radio: Boolean = false) {
    fun json() = buildJsonObject { put("id", id); put("titulo", titulo); put("artista", artista); put("url", url); capa?.let { put("capa", it) }; put("segundos", segundos); put("fonte", fonte.name); pagina?.let { put("pagina", it) }; if (radio) put("radio", true) }
    override fun equals(other: Any?) = other is Faixa && other.id == id
    override fun hashCode() = id.hashCode()
    companion object { fun de(o: JsonObject): Faixa? { return Faixa(o.texto("id") ?: return null, o.texto("titulo").orEmpty(), o.texto("artista").orEmpty(), o.texto("url") ?: return null, o.texto("capa"), o.inteiro("segundos") ?: 0, Fonte.entries.firstOrNull { it.name == o.texto("fonte") } ?: return null, o.texto("pagina"), o.sim("radio")) } }
}
enum class Fonte(val nome: String) { AUDIUS("Audius"), ARQUIVO("Internet Archive"), RADIO("Radio Browser"), CELULAR("") }
/** Um álbum, um show ou uma lista: as faixas só são buscadas quando se abre. */
class Album(val id: String, val titulo: String, val artista: String, val capa: String?, val fonte: Fonte)

/**
 * De onde vem a música. Só o que pode ser ouvido inteiro e de graça, pelos endereços que cada um publica para isso: nenhuma chave, nenhuma conta.
 * Artistas de gravadora não estão aqui: nenhum serviço deixa outro app tocar o catálogo deles. Ver android/README.md.
 */
class Musicas(http: OkHttpClient = clienteHttp, private val audius: String = "https://api.audius.co/v1", private val arquivo: String = "https://archive.org", private val radios: List<String> = listOf("https://all.api.radio-browser.info", "https://de1.api.radio-browser.info", "https://fi1.api.radio-browser.info")) {
    private companion object { const val MUITAS = 300 }
    private val http = http.newBuilder().callTimeout(12, java.util.concurrent.TimeUnit.SECONDS).followRedirects(true).build() // um espelho mudo não segura a busca; e aqui não há chave que um redirecionamento leve
    private suspend fun le(base: String, caminho: String, vararg q: Pair<String, String>): JsonElement = http.usa(Request.Builder().url("$base$caminho".toHttpUrl().newBuilder().apply { for ((k, v) in q) addQueryParameter(k, v) }.build()).header("user-agent", AGENTE).header("accept", "application/json").build()) { r ->
        if (!r.isSuccessful) throw FalhaDita("HTTP ${r.code}", "http", r.code); try { Json.parseToJsonElement(r.body.string()) } catch (_: IllegalArgumentException) { throw IOException("invalid answer from ${r.request.url.host}") } }
    private fun JsonElement?.lista() = (this as? JsonArray).orEmpty().mapNotNull { it as? JsonObject }
    private fun https(u: String?) = u?.takeIf { it.startsWith("https://") }

    // ---------- Audius: https://docs.audius.co/api ----------
    private fun doAudius(t: JsonObject): Faixa? { val id = t.texto("id") ?: return null
        // As pagas e as que o artista escondeu respondem com erro na hora de tocar.
        if (t.sim("is_stream_gated") || t.sim("is_delete") || t["is_streamable"]?.let { !t.sim("is_streamable") } == true || t.obj("access")?.let { !it.sim("stream") } == true) return null
        return Faixa("audius:$id", limpa(t.texto("title").orEmpty()), limpa(t.obj("user")?.texto("name").orEmpty()), "$audius/tracks/$id/stream?app_name=NewCodex", https(t.obj("artwork")?.texto("480x480")), t.inteiro("duration") ?: 0, Fonte.AUDIUS, t.texto("permalink")?.let { "https://audius.co$it" }) }
    suspend fun musicas(q: String) = le(audius, "/tracks/search", "query" to q, "limit" to "40", "app_name" to "NewCodex").jsonObject["data"].lista().mapNotNull(::doAudius)
    suspend fun emAlta(genero: String? = null) = le(audius, "/tracks/trending", *listOfNotNull("limit" to "40", "time" to "week", "app_name" to "NewCodex", genero?.let { "genre" to it }).toTypedArray()).jsonObject["data"].lista().mapNotNull(::doAudius)
    private suspend fun listas(q: String) = le(audius, "/playlists/search", "query" to q, "limit" to "12", "app_name" to "NewCodex").jsonObject["data"].lista().mapNotNull { p -> p.texto("id")?.let { Album("audius:$it", limpa(p.texto("playlist_name").orEmpty()), limpa(p.obj("user")?.texto("name").orEmpty()), https(p.obj("artwork")?.texto("480x480")), Fonte.AUDIUS) } }

    // ---------- Internet Archive: shows autorizados pelas bandas, netlabels e o que tem licença livre ----------
    private suspend fun doArquivo(q: String): List<Album> { val termos = q.map { if (it.isLetterOrDigit()) it else ' ' }.joinToString("").split(' ').filter { it.isNotEmpty() && it !in setOf("AND", "OR", "NOT", "TO") }.ifEmpty { return emptyList() }.joinToString(" AND ")
        return le(arquivo, "/advancedsearch.php", "q" to "(title:($termos) OR creator:($termos) OR subject:($termos)) AND mediatype:audio AND (collection:(etree OR netlabels) OR licenseurl:*creativecommons*)", "fl[]" to "identifier", "fl[]" to "title", "fl[]" to "creator", "sort[]" to "downloads desc", "rows" to "24", "output" to "json").jsonObject.obj("response")?.get("docs").lista()
            .mapNotNull { d -> d.texto("identifier")?.let { Album("arquivo:$it", limpa(nome(d["title"])).ifEmpty { it }, limpa(nome(d["creator"])), "https://archive.org/services/img/$it", Fonte.ARQUIVO) } } }
    private fun nome(e: JsonElement?) = when (e) { is JsonArray -> e.joinToString(", ") { textoDe(it) }; null -> ""; else -> textoDe(e) }
    private fun segundos(t: String?): Int { if (t == null) return 0; if (':' !in t) return t.toDoubleOrNull()?.toInt() ?: 0; return t.split(':').fold(0) { s, p -> s * 60 + (p.toDoubleOrNull()?.toInt() ?: 0) } }

    /** As duas fontes de álbuns, juntas. Uma que não responde não esconde a outra. */
    suspend fun albuns(q: String): List<Album> = coroutineScope { val (a, b) = listOf(async { runCatching { listas(q) }.also { ensureActive() } }, async { runCatching { doArquivo(q) }.also { ensureActive() } }).awaitAll(); if (a.isFailure && b.isFailure) throw a.exceptionOrNull()!!; val (x, y) = a.getOrDefault(emptyList()) to b.getOrDefault(emptyList()); x.take(6) + y + x.drop(6) }
    suspend fun faixas(a: Album): List<Faixa> { val id = a.id.substringAfter(':')
        if (a.fonte == Fonte.AUDIUS) return le(audius, "/playlists/$id/tracks", "app_name" to "NewCodex").jsonObject["data"].lista().mapNotNull(::doAudius).take(MUITAS)
        val o = le(arquivo, "/metadata/$id").jsonObject; val quem = limpa(nome(o.obj("metadata")?.get("creator"))).ifEmpty { a.artista }
        // Cada música vem em vários tamanhos: fica um MP3 de cada, o VBR se houver.
        return o["files"].lista().filter { f -> f.texto("name").orEmpty().endsWith(".mp3", true) }.groupBy { f -> (f.texto("original")?.takeIf { f.texto("source") == "derivative" } ?: f.texto("name")!!).substringBeforeLast('.') }.values
            .map { l -> l.firstOrNull { it.texto("format") == "VBR MP3" } ?: l.firstOrNull { "64" !in it.texto("format").orEmpty() } ?: l[0] }.sortedWith(compareBy({ it.texto("track")?.substringBefore('/')?.toIntOrNull() ?: Int.MAX_VALUE }, { it.texto("name") }))
            .map { f -> val n = f.texto("name")!!; Faixa("arquivo:$id/$n", limpa(f.texto("title") ?: n.substringAfterLast('/').substringBeforeLast('.')), limpa(f.texto("creator") ?: f.texto("artist") ?: quem), "$arquivo/download/$id/${n.split('/').joinToString("/") { URLEncoder.encode(it, "UTF-8").replace("+", "%20") }}", a.capa, segundos(f.texto("length")), Fonte.ARQUIVO, "https://archive.org/details/$id") }.take(MUITAS) }

    // ---------- Radio Browser: https://api.radio-browser.info ----------
    /** São espelhos uns dos outros: vale o primeiro que responder. */
    private suspend fun noRadio(caminho: String, vararg q: Pair<String, String>): JsonElement { var e: IOException? = null; for (r in radios) try { return le(r, caminho, *q) } catch (x: IOException) { currentCoroutineContext().ensureActive(); e = x }; throw e!! }
    private suspend fun estacoes(vararg q: Pair<String, String>) = noRadio("/json/stations/search", *q, "hidebroken" to "true", "is_https" to "true", "order" to "clickcount", "reverse" to "true", "limit" to "40").lista().filter { it.inteiro("hls") != 1 }.mapNotNull { s ->
        val u = https(s.texto("url_resolved")?.ifEmpty { null } ?: s.texto("url")) ?: return@mapNotNull null
        Faixa("radio:${s.texto("stationuuid") ?: return@mapNotNull null}", limpa(s.texto("name").orEmpty().trim()), limpa(listOfNotNull(s.texto("tags")?.split(',')?.filter { it.isNotBlank() }?.take(2)?.joinToString(", ")?.ifEmpty { null }, s.texto("state")?.ifEmpty { null } ?: s.texto("countrycode")).joinToString(" · ")), u, https(s.texto("favicon")), 0, Fonte.RADIO, https(s.texto("homepage")), radio = true) }
    suspend fun radiosDe(pais: String) = estacoes("countrycode" to pais)
    suspend fun radios(q: String): List<Faixa> = coroutineScope { listOf(async { estacoes("name" to q) }, async { estacoes("tag" to q.lowercase()) }).awaitAll().flatten().distinctBy { it.id }.distinctBy { it.url } }
    /** A imagem de uma faixa, sem passar de 4 MB. */
    suspend fun capa(u: String): ByteArray? = http.usa(Request.Builder().url(u).header("user-agent", AGENTE).build()) { r -> if (!r.isSuccessful || r.body.contentLength() > 4_000_000) null else r.body.source().let { it.request(4_000_001); it.buffer.takeIf { b -> b.size <= 4_000_000 }?.readByteArray() } }
    /** O catálogo pede que se conte quem ouviu: é assim que ele ordena as estações. */
    suspend fun ouviu(f: Faixa) { if (f.fonte == Fonte.RADIO) try { noRadio("/json/url/${f.id.substringAfter(':')}") } catch (_: IOException) { currentCoroutineContext().ensureActive() } }
}

/** Onde mora o catálogo das gravadoras: só o app de cada serviço o toca. Aqui se abre a busca nele. */
enum class NoApp(val id: String, val nome: String, private val url: String) { SPOTIFY("spotify", "Spotify", "https://open.spotify.com/search/"), YOUTUBE("youtube_music", "YouTube Music", "https://music.youtube.com/search?q="), DEEZER("deezer", "Deezer", "https://www.deezer.com/search/"); fun busca(q: String) = url + URLEncoder.encode(q.trim(), "UTF-8").replace("+", "%20") }
