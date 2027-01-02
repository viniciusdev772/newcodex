package dev.newcodex.nucleo

import java.io.File
import java.io.IOException
import kotlinx.coroutines.runBlocking
import kotlinx.serialization.json.*
import mockwebserver3.*
import okhttp3.OkHttpClient
import org.junit.Assert.*
import org.junit.Assume.assumeTrue
import org.junit.Rule
import org.junit.Test
import org.junit.rules.TemporaryFolder

/** Quanto das assinaturas já foi. */
class CotaTest {
    @get:Rule val tmp = TemporaryFolder()
    private fun j(t: String) = Json.parseToJsonElement(t).jsonObject
    private val resposta = """{"session":{},"subscription_type":"max","rate_limits_available":true,"behaviors":null,"rate_limits":{"five_hour":{"utilization":24,"utilization_precise":24.3,"resets_at":"2026-12-31T21:00:00.123456+00:00"},"seven_day":{"utilization":13,"resets_at":"2027-01-04T10:00:00Z"},"seven_day_opus":null,"model_scoped":[{"display_name":"Fable","utilization":61,"resets_at":null},{"display_name":"X","utilization":null,"resets_at":null}],"extra_usage":null}}"""

    /** Os mesmos casos de teste-uso.mjs. */
    @Test fun `o ritmo diz quando acaba ou a quanto chega, e cala quando seria chute`() { val h = 3_600_000L; val agora = 1_000 * h
        fun r(id: String, usado: Double, falta: Long) = Janela(id, usado, agora + falta).ritmo(agora)
        assertEquals(agora + h / 2, r("five_hour", 80.0, 3 * h)!!.acaba); assertNull(r("five_hour", 80.0, 3 * h)!!.chega)
        assertEquals(50.0, r("five_hour", 20.0, 3 * h)!!.chega!!, 1e-9); assertEquals(70.0, r("seven_day", 10.0, 6 * 24 * h)!!.chega!!, 1e-9)
        for (x in listOf(r("five_hour", 5.0, 5 * h - 60_000), r("five_hour", 0.0, 2 * h), r("five_hour", 100.0, 2 * h), r("month", 50.0, 9 * h), r("Opus", 50.0, 9 * h), r("five_hour", 50.0, -1), Janela("five_hour", 50.0, null).ritmo(agora))) assertNull(x)
    }
    @Test fun `le o get_usage e o que cada resposta conta`() {
        val c = Cota.doPedido(j(resposta), 1000)!!; assertEquals("max", c.plano); assertEquals(listOf("five_hour", "seven_day", "Fable"), c.janelas.map { it.id }); assertEquals(24.3, c.janelas[0].usado, 0.001)
        assertEquals(java.time.Instant.parse("2027-01-04T10:00:00Z").toEpochMilli(), c.janelas[1].volta); assertEquals(java.time.Instant.parse("2026-12-31T21:00:00.123Z").toEpochMilli(), c.janelas[0].volta); assertEquals("Fable", c.maior(0)!!.id); assertEquals(c, Cota.le(c.texto()))
        assertNull(Cota.doPedido(j("""{"subscription_type":null,"rate_limits_available":false,"rate_limits":null}"""), 0)); assertNull(Cota.le("nada"))
        // Desde dezembro de 2026 as 5 horas às vezes não vêm no evento: o que já se sabia fica.
        val l = Cota.doEvento(j("""{"status":"allowed","rateLimitType":"seven_day","unifiedWindows":{"seven_day":{"utilization":0.15,"resetsAt":1799056800},"outra":{"utilization":1}}}""")); assertEquals(1, l.size)
        val d = c.com(l, 2000); assertEquals(listOf("five_hour", "seven_day", "Fable"), d.janelas.map { it.id }); assertEquals(15.0, d.janelas[1].usado, 0.001); assertEquals(1_799_056_800_000, d.janelas[1].volta); assertEquals(24.3, d.janelas[0].usado, 0.001)
        assertEquals("uma janela que já voltou não conta", listOf("seven_day", "Fable"), d.valem(d.janelas[0].volta!! + 1).map { it.id }); assertTrue(Cota.doEvento(j("""{"status":"allowed"}""")).isEmpty())
    }
    private fun falso(diz: String) = tmp.newFile("claude-${System.nanoTime()}.sh").apply { writeText("read l\necho '{\"type\":\"system\",\"subtype\":\"init\"}'\nprintf '%s' \"\$l\" > '${tmp.root.path}/pedido'\n$diz\nread fim\n") }.let { "sh ${it.path}" }
    @Test fun `pergunta ao Claude Code sem chamar o modelo`() = runBlocking {
        val c = Cota.pergunta(DoAndroid, tmp.root, falso("echo '{\"type\":\"control_response\",\"response\":{\"subtype\":\"success\",\"request_id\":\"uso\",\"response\":$resposta}}'"))!!
        assertEquals(3, c.janelas.size); assertEquals("get_usage", j(tmp.root.resolve("pedido").readText()).obj("request")!!.texto("subtype"))
        for ((diz, erro) in listOf("echo '{\"type\":\"control_response\",\"response\":{\"subtype\":\"error\",\"request_id\":\"uso\",\"error\":\"Unsupported\"}}'" to "Unsupported", "echo sem login >&2; exit 1" to "sem login", "sleep 5" to "did not answer"))
            try { Cota.pergunta(DoAndroid, tmp.root, falso(diz), prazo = 1500); fail(erro) } catch (e: IOException) { assertTrue(e.message, erro in e.message!!) }
    }
    /** O programa de verdade, sem login: prova que ele conhece o pedido e o formato. NEWCODEX_CLAUDE=<pasta de trabalho>. */
    @Test fun `o Claude Code de verdade responde ao get_usage`() = runBlocking {
        val base = System.getenv("NEWCODEX_CLAUDE"); assumeTrue(base != null)
        val l = Linux(File(base, "linux"), File(base), "x86_64", File(System.getenv("NEWCODEX_PROOT") ?: "/usr/bin/proot"), dono = false); val t = System.nanoTime()
        assertNull("sem login não há plano", Cota.pergunta(l, File(base, "proj").canonicalFile)); println("get_usage em ${(System.nanoTime() - t) / 1_000_000} ms")
    }
    @Test fun `conta o que o app usou do ChatGPT, e quando o limite volta`() {
        val f = tmp.root.resolve("uso.json"); val h = 3_600_000L; val agora = 1_800_000_000_000; val m = Medidor(f)
        m.anota(100, agora - 40 * 24 * h); m.anota(1000, agora - 30 * h); m.anota(200, agora - 2 * h); m.anota(50, agora); assertEquals(250L, m.ultimas(5, agora).tokens); assertEquals(2, m.ultimas(5, agora).pedidos); assertEquals(1250L, m.ultimas(168, agora).tokens)
        m.acabou(agora + h, agora); Medidor(f).let { assertEquals(agora + h, it.limite); assertEquals(1250L, it.ultimas(168, agora).tokens); assertEquals(3, it.ultimas(24 * 30, agora).pedidos); it.anota(1, agora); assertNull("respondeu: o limite voltou", it.limite) }
        val srv = MockWebServer().apply { start() }; val g = Medidor(tmp.root.resolve("g.json")); val p = ChatGpt(OkHttpClient(), srv.url("/v1").toString(), g) { "t" }; fun pede() = runBlocking { p.pede(Chamada(Modelo("gpt", 1000, listOf("low"), "low"), "low", "s", Historico(null).apply { guarda(Item.aviso("oi")) })) {} }
        srv.dispatcher = object : Dispatcher() { override fun dispatch(request: RecordedRequest) = if (request.method == "GET") MockResponse(code = 404) else MockResponse.Builder().body("data: {\"type\":\"response.completed\",\"response\":{\"id\":\"r\",\"usage\":{\"input_tokens\":1000,\"input_tokens_details\":{\"cached_tokens\":900},\"output_tokens\":7,\"total_tokens\":1007}}}\n\n").build() } // sem WebSocket: segue por HTTP
        repeat(2) { pede() }; srv.close(); p.fecha(); assertEquals(214L, g.ultimas(5).tokens)
    }
}
