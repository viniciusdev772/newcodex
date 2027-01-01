package dev.newcodex.nucleo

import kotlinx.coroutines.runBlocking
import mockwebserver3.*
import org.junit.After
import org.junit.Assert.*
import org.junit.Assume.assumeTrue
import org.junit.Test

class MusicaTest {
    private val srv = MockWebServer(); @After fun fecha() { runCatching { srv.close() } }
    private fun serve(f: (RecordedRequest) -> MockResponse): Musicas { srv.dispatcher = object : Dispatcher() { override fun dispatch(request: RecordedRequest) = f(request) }; srv.start(); val u = srv.url("/").toString().trimEnd('/'); return Musicas(audius = u, arquivo = u, radios = listOf("$u/ruim", "$u/bom")) }

    @Test fun `so entra o que toca inteiro, e as paginas vem de https`() {
        val m = serve { q -> assertEquals("NewCodex", q.url.queryParameter("app_name")); MockResponse(body = """{"data":[{"id":"a","title":"Boa","user":{"name":"Ana"},"duration":61,"permalink":"/ana/boa","is_streamable":true,"access":{"stream":true},"artwork":{"480x480":"https://i/x.jpg"}},{"id":"b","title":"Paga","is_stream_gated":true},{"id":"c","title":"Some","is_delete":true},{"id":"d","title":"Sem","access":{"stream":false}},{"id":"e","title":"Não","is_streamable":false}]}""") }
        val l = runBlocking { m.musicas("boa") }; assertEquals(listOf("Boa"), l.map { it.titulo }); val f = l[0]; assertEquals("Ana", f.artista); assertTrue(f.url.endsWith("/tracks/a/stream?app_name=NewCodex")); assertEquals("https://audius.co/ana/boa", f.pagina); assertEquals(61, f.segundos)
        val g = Faixa.de(f.json())!!; assertEquals(f, g); assertEquals(listOf(f.titulo, f.url, f.capa, f.fonte), listOf(g.titulo, g.url, g.capa, g.fonte))
    }
    @Test fun `album do Archive - um mp3 por musica, na ordem, e a busca nao aceita comandos dele`() {
        var q = ""; val m = serve { r -> when (r.url.encodedPath) { "/advancedsearch.php" -> { q = r.url.queryParameter("q")!!; MockResponse(body = """{"response":{"docs":[{"identifier":"show1","title":"Show","creator":["A","B"]}]}}""") }; "/playlists/search" -> MockResponse(code = 500)
            else -> MockResponse(body = """{"metadata":{"creator":"Banda"},"files":[{"name":"d1/02 á.mp3","source":"original","format":"VBR MP3","title":"Dois","track":"2","length":"01:20"},{"name":"01.mp3","source":"derivative","original":"01.flac","format":"VBR MP3","title":"Um","track":"1/2","length":"80.7"},{"name":"01_64kb.mp3","source":"derivative","original":"01.flac","format":"64Kbps MP3","track":"1"},{"name":"capa.jpg"}]}""") } }
        val a = runBlocking { m.albuns("rock) OR collection:(x") }.single(); assertEquals("A, B", a.artista); assertTrue(q, q.startsWith("(title:(rock AND collection AND x) OR creator:("))
        val l = runBlocking { m.faixas(a) }; assertEquals(listOf("Um", "Dois"), l.map { it.titulo }); assertEquals(listOf(80, 80), l.map { it.segundos }); assertTrue(l[1].url, l[1].url.endsWith("/download/show1/d1/02%20%C3%A1.mp3")); assertEquals("Banda", l[0].artista)
    }
    @Test fun `radio - o espelho que caiu e pulado, e so entra https que toca`() {
        val m = serve { r -> if ("/ruim" in r.url.encodedPath) MockResponse(code = 502) else { assertEquals("true", r.url.queryParameter("is_https")); MockResponse(body = """[{"stationuuid":"1","name":" MPB FM ","url_resolved":"https://a/s","tags":"mpb,samba,x","state":"Bahia","hls":0,"favicon":"http://a/i.png"},{"stationuuid":"2","name":"H","url_resolved":"https://a/h.m3u8","hls":1},{"stationuuid":"3","name":"S","url_resolved":"http://a/s"}]""") } }
        val f = runBlocking { m.radios("mpb") }.single(); assertEquals("MPB FM", f.titulo); assertEquals("mpb, samba · Bahia", f.artista); assertTrue(f.radio); assertNull(f.capa)
        assertEquals("https://open.spotify.com/search/Legi%C3%A3o%20Urbana", NoApp.SPOTIFY.busca(" Legião Urbana"))
    }
    /** NEWCODEX_MUSICA=1: os serviços de verdade, e um pedaço do áudio de cada um. */
    @Test fun `os servicos de verdade`() { assumeTrue(System.getenv("NEWCODEX_MUSICA") != null); val m = Musicas()
        fun audio(f: Faixa) = java.net.URI(f.url).toURL().openConnection().let { c -> c.setRequestProperty("user-agent", "newcodex"); c.connectTimeout = 15000; c.readTimeout = 15000; c.getInputStream().use { val n = it.readNBytes(4000).size; "${c.contentType} $n" } }
        runBlocking { for ((n, l) in listOf("lofi" to m.musicas("lofi"), "alta" to m.emAlta(), "alta Electronic" to m.emAlta("Electronic"), "samba" to m.musicas("samba"), "BR" to m.radiosDe("BR"), "jazz" to m.radios("jazz"), "sertanejo" to m.radios("sertanejo"))) println("$n ${l.size}: ${l.take(4).map { "${it.titulo} / ${it.artista}" }} -> ${runCatching { audio(l[0]) }}")
            for (q in listOf("grateful dead", "bossa nova")) { val a = m.albuns(q); println("$q ${a.size}: ${a.take(9).map { it.fonte.name + " " + it.titulo }}"); for (x in listOfNotNull(a.firstOrNull { it.fonte == Fonte.ARQUIVO }, a.firstOrNull { it.fonte == Fonte.AUDIUS })) { val l = m.faixas(x); println("  ${x.titulo}: ${l.size} ${l.take(3).map { it.titulo + " " + it.segundos }} -> ${l.firstOrNull()?.let { runCatching { audio(it) } }}") } } } }
}
