package dev.newcodex.nucleo

import java.io.File
import kotlinx.coroutines.runBlocking
import kotlinx.serialization.json.*
import mockwebserver3.*
import org.junit.Assert.*
import org.junit.Rule
import org.junit.Test
import org.junit.rules.TemporaryFolder

/** Os limites das contas do OpenCode, com respostas no formato que cada provedor manda, e as imagens pelo OpenRouter. Nada sai para a rede. */
class LimitesTest {
    @get:Rule val tmp = TemporaryFolder()
    private val chave = "SEGREDO-que-nao-pode-sair"
    private fun roda(contas: String, respostas: String, vararg so: String): Map<String, Limite> {
        val casa = tmp.newFolder(); casa.resolve(".local/share/opencode").mkdirs(); casa.resolve(".local/share/opencode/auth.json").writeText(contas)
        val falso = casa.resolve("falso.mjs").apply { writeText("""
            const R = $respostas; import fs from 'node:fs';
            globalThis.fetch = async (u, o) => { fs.appendFileSync('${casa.path}/foi.txt', u + ' ' + o.headers.authorization + '\n'); if (o.redirect !== 'error') throw new Error('segue redirecionamento'); const k = Object.keys(R).find((x) => u.startsWith(x)); if (!k) throw new Error('sem rede'); const [s, b] = Array.isArray(R[k]) ? R[k] : [200, R[k]]; return { ok: s < 400, status: s, text: async () => typeof b === 'string' ? b : JSON.stringify(b) }; };
        """.trimIndent()) }
        ultima = casa; return runBlocking { Limites.consulta(DoAndroid, casa, so.toList(), "env -u XDG_DATA_HOME HOME=${casa.path} node --import ${falso.path}") }.also { l -> assertFalse("a chave não chega ao app", chave in Limites.texto(l)) }.associateBy { it.id }
    }
    private lateinit var ultima: File
    private fun Limite.j(id: String) = janelas.first { it.id == id }
    private val api = """{"type":"api","key":"$chave"}"""; private val oauth = """{"type":"oauth","access":"$chave","refresh":"$chave","expires":4102444800000,"accountId":"acc"}"""

    @Test fun `os planos com janelas de 5 horas, semana e mes`() {
        val l = roda("""{"openai":$oauth,"opencode-go":$api,"github-copilot":$oauth,"xai":$oauth,"zai-coding-plan":$api,"kimi-code-plan-cn":$api,"kimi-code-plan-global":$api,"minimax-coding-plan":$api,"stepfun-ai-step-plan":$api,"commandcode":$api,"ollama-cloud":$api}""", """{
            'https://chatgpt.com/backend-api/wham/usage': { plan_type: 'plus', rate_limit: { primary_window: { used_percent: 20.5, limit_window_seconds: 18000, reset_at: 1893456000 }, secondary_window: { used_percent: 40, limit_window_seconds: 604800, reset_after_seconds: 3600 } }, additional_rate_limits: [{ limit_name: 'GPT-6.3-Spark', rate_limit: { primary_window: { used_percent: 7, limit_window_seconds: 18000 } } }], credits: { has_credits: true, balance: '12.5' }, rate_limit_reset_credits: { available_count: 2 } },
            'https://opencode.ai/zen/go/v1/usage': { usage: { rolling: { status: 'rate-limited', percent: 97, resetsAt: '2030-01-01T00:00:00Z' }, weekly: { status: 'ok', percent: 50, resetsAt: '2030-01-02T00:00:00Z' }, monthly: { status: 'ok', percent: 25, resetsAt: '2030-01-20T00:00:00Z' } } },
            'https://api.github.com/copilot_internal/user': { copilot_plan: 'individual', quota_reset_date: '2030-02-01', quota_snapshots: { premium_interactions: { entitlement: 300, remaining: 240, percent_remaining: 80, credits_used: 60 }, chat: { unlimited: true }, completions: { unlimited: true } } },
            'https://cli-chat-proxy.grok.com': { config: { currentPeriod: { type: 'USAGE_PERIOD_WEEKLY', end: '2030-01-05T00:00:00Z' }, creditUsagePercent: 33 } },
            'https://api.z.ai/api/monitor': { code: 200, success: true, data: { level: 'pro', limits: [{ type: 'TOKENS_LIMIT', unit: 3, percentage: 12, nextResetTime: 1893456000000 }, { type: 'TOKENS_LIMIT', unit: 6, percentage: 34 }, { type: 'TIME_LIMIT', unit: 5, usage: 1000, currentValue: 100, percentage: 10 }] } },
            'https://api.kimi.com/coding/v1/usages': { usages: { limit_5h: { used_ratio: '0.93', reset_time: '2030-01-01T00:00:00Z' }, limit_month_total: { used_ratio: 0.21 } } },
            'https://api.kimi.ai/coding/v1/usages': { usage: { limit: '100', used: '26' }, limits: [{ window: { duration: 300, timeUnit: 'TIME_UNIT_MINUTE' }, detail: { limit: '100', remaining: '85', resetTime: '2030-01-01T00:00:00Z' } }] },
            'https://api.minimax.io/v1/token_plan/remains': { base_resp: { status_code: 0 }, model_remains: [{ model_name: 'general', end_time: 1893456000000, current_interval_total_count: 1500, current_interval_usage_count: 1245, current_interval_remaining_percent: 83, current_weekly_total_count: 100, current_weekly_usage_count: 80 }] },
            'https://api.stepfun.ai/step_plan/v1/usage': { plan: { name: 'Plus' }, quota: { windows: [{ id: 'five_hour', used_percent: 5 }, { id: 'weekly', used_percent: 6 }], credit_buckets: [{ type: 'subscription', used_percent: 9, expires_at_ms: 1893456000000 }] } },
            'https://api.commandcode.ai/alpha/whoami': { success: true, org: { id: 'o 1' } }, 'https://api.commandcode.ai/alpha/billing/credits?orgId=o%201': { windowLimits: { fiveHour: { cap: 10, used: 1 }, weekly: { cap: 20, used: 10 } } },
            'https://ollama.com/api/balance': { included: { session: { remaining_percent: 60 }, weekly: { remaining_percent: 90 } }, purchased: { balance_usd: 3 } } }""")
        val gpt = l.getValue("openai"); assertEquals("plus", gpt.plano); assertEquals(20.5, gpt.j("five_hour").usado, 0.0); assertEquals(1893456000000, gpt.j("five_hour").volta); assertEquals(40.0, gpt.j("seven_day").usado, 0.0); assertTrue(gpt.j("seven_day").volta!! > System.currentTimeMillis() + 3_000_000); assertEquals(7.0, gpt.j("GPT-6.3-Spark · 5h").usado, 0.0); assertEquals(listOf(Saldo("creditos", 12.5, ""), Saldo("reinicios", 2.0, "")), gpt.saldos)
        assertEquals(listOf(100.0, 50.0, 25.0), l.getValue("opencode-go").janelas.map { it.usado }); assertEquals("five_hour", l.getValue("opencode-go").cota.maior()!!.id)
        assertEquals("60 / 300", l.getValue("github-copilot").janelas.single().detalhe); assertEquals(20.0, l.getValue("github-copilot").j("month").usado, 0.0); assertEquals(33.0, l.getValue("xai").j("seven_day").usado, 0.0)
        assertEquals(listOf("five_hour" to 12.0, "seven_day" to 34.0, "mcp" to 10.0), l.getValue("zai-coding-plan").janelas.map { it.id to it.usado })
        assertEquals(93.0, l.getValue("kimi-code-plan-cn").j("five_hour").usado, 0.001); assertEquals(listOf("five_hour" to 15.0, "seven_day" to 26.0), l.getValue("kimi-code-plan-global").janelas.map { it.id to it.usado })
        assertEquals(listOf("five_hour" to 17.0, "seven_day" to 20.0), l.getValue("minimax-coding-plan").janelas.map { it.id to it.usado }); assertEquals(3, l.getValue("stepfun-ai-step-plan").janelas.size); assertEquals(listOf(10.0, 50.0), l.getValue("commandcode").janelas.map { it.usado }); assertEquals(40.0, l.getValue("ollama-cloud").j("sessao").usado, 0.0)
        l.values.zip(Limites.le(Limites.texto(l.values))).forEach { (a, b) -> assertEquals(a, b) }
    }
    @Test fun `os que tem saldo, e cada tropeco dito pelo nome`() {
        val l = roda("""{"deepseek":$api,"openrouter":$api,"moonshotai":$api,"vercel":$api,"poe":$api,"novita-ai":$api,"xiaomi":$api,"chutes":$api,"synthetic":$api,"nano-gpt":$api,"openai":$api,"groq":$api,"zhipuai-coding-plan":$api,"xiaomi-token-plan-cn":$api,"venice":$api,"xai":{"type":"oauth","access":"$chave","refresh":"$chave","expires":1000},"opencode-go":$api,"minimax-cn-coding-plan":$api,"well":{"type":"wellknown","token":"$chave"}}""", """{
            'https://api.deepseek.com/user/balance': { balance_infos: [{ currency: 'USD', total_balance: '110.00' }] }, 'https://openrouter.ai/api/v1/key': { data: { limit: 20, limit_remaining: 5, limit_reset: 'monthly', usage_daily: 0.5, usage_weekly: 2, usage_monthly: 15 } }, 'https://openrouter.ai/api/v1/credits': [403, {}],
            'https://api.moonshot.ai/v1/users/me/balance': { data: { available_balance: 49.5 } }, 'https://ai-gateway.vercel.sh/v1/credits': { balance: '95.50', token_pass: null }, 'https://api.poe.com': { current_point_balance: 1500 }, 'https://api.novita.ai': { availableBalance: '1000000' }, 'https://api.xiaomimimo.com': { balance_infos: [{ currency: 'CNY', total_available: '65.27' }] },
            'https://api.chutes.ai': { used: 50, quota: 200 }, 'https://api.synthetic.new': { subscription: { limit: 135, requests: 27, renewsAt: '2030-01-01T00:00:00Z' } }, 'https://nano-gpt.com': { active: true, state: 'active', limits: { daily: 2000, monthly: 60000 }, daily: { used: 100, remaining: 1900, percentUsed: 0.05, resetAt: 1893456000000 }, monthly: { used: 600, percentUsed: 0.01 } },
            'https://open.bigmodel.cn': { code: 401, success: false, msg: 'x' }, 'https://token-plan-cn.xiaomimimo.com': 'isto não é json', 'https://opencode.ai/zen/go': [403, { error: { type: 'EntitlementError' } }], 'https://api.minimax.cn': { base_resp: { status_code: 1004 } } }""")
        assertEquals(Saldo("saldo", 110.0, "USD"), l.getValue("deepseek").saldos.single()); assertEquals(75.0, l.getValue("openrouter").j("month").usado, 0.0); assertEquals("${'$'}15.00 / ${'$'}20.00", l.getValue("openrouter").j("month").detalhe); assertEquals(100.0, l.getValue("novita-ai").saldos.single().valor, 0.0)
        assertEquals(25.0, l.getValue("chutes").j("day").usado, 0.0); assertEquals(20.0, l.getValue("synthetic").j("five_hour").usado, 0.0); assertEquals(5.0, l.getValue("nano-gpt").j("day").usado, 0.0); assertEquals(1500.0, l.getValue("poe").saldos.single().valor, 0.0); assertEquals("CNY", l.getValue("xiaomi").saldos.single().moeda); assertEquals(95.5, l.getValue("vercel").saldos.single().valor, 0.0)
        assertEquals(mapOf("openai" to "sem_api", "groq" to "sem_api", "zhipuai-coding-plan" to "login", "xiaomi-token-plan-cn" to "formato", "venice" to "rede", "xai" to "expirou", "opencode-go" to "sem_plano", "minimax-cn-coding-plan" to "login"), l.filterValues { it.erro != null }.mapValues { it.value.erro }); assertFalse("well" in l)
        val foi = ultima.resolve("foi.txt").readText(); assertFalse("login vencido não sai, e nem quem não tem consulta", "grok" in foi || "api.openai" in foi || "chatgpt" in foi)
        assertEquals(setOf("poe"), roda("""{"poe":$api,"deepseek":$api}""", "{ 'https://api.poe.com': { current_point_balance: 1 } }", "poe").keys)
        // Uma falha de rede não apaga o que já se sabia; perder o plano, sim.
        val bom = Limite("x", "pro", listOf(Janela("five_hour", 10.0, null)), emptyList(), null, 1); val ruim = Limite("x", null, emptyList(), emptyList(), "rede", 2); assertEquals(bom.copy(erro = "rede"), ruim.depoisDe(bom)); assertTrue(ruim.copy(erro = "sem_plano").depoisDe(bom).janelas.isEmpty())
    }
    @Test fun `o que se gastou de cada conta fica anotado, tambem o de antes`() {
        val f = tmp.root.resolve("uso.json").apply { writeText("""{"limite":null,"blocos":{"${System.currentTimeMillis() / 600_000}":[2,500]}}""") }; Medidor(f).anota(100, dolares = 0.25)
        val m = Medidor(f).ultimas(5); assertEquals(3, m.pedidos); assertEquals(600, m.tokens); assertEquals(0.25, m.dolares, 1e-9)
    }
    @Test fun `imagem pelo OpenRouter, com referencia, preco e desfazer`() {
        val png = "iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNk+M9QDwADhgGAWjR9awAAAABJRU5ErkJggg=="; val raiz = tmp.newFolder("p").canonicalFile; raiz.resolve("ref.png").writeBytes(java.util.Base64.getDecoder().decode(png))
        MockWebServer().use { s -> s.enqueue(MockResponse(body = """{"data":[{"b64_json":"$png"}],"usage":{"cost":0.04}}""")); s.enqueue(MockResponse(body = """{"data":[{"b64_json":"/9j/4AAQ"}]}""")); s.enqueue(MockResponse(code = 402, body = """{"error":{"message":"Insufficient credits"}}""")); s.start()
            val gastos = ArrayList<Uso>(); val fila = ArrayDeque(listOf("""{"prompt":"um gato","path":"img/gato.png","references":["ref.png"]}""", """{"prompt":"outro","path":"b.png"}""", """{"prompt":"mais","path":"c.png"}""", """{"prompt":"por cima","path":"ref.png"}"""))
            val sessao = Sessao("i", Projeto(raiz, tmp.root.resolve("s")), null, object : Tela { override suspend fun aprova(a: Acao) = Resposta.Sim; override fun uso(u: Uso) { gastos += u } }, object : Aparelho { override val desenhista = Desenhista("openai/gpt-image-2.6-flare", api = s.url("/v1").toString()) { "chave" }; override suspend fun emPng(imagem: ByteArray) = byteArrayOf(1, 2) }) { object : Provedor {
                override suspend fun modelos() = emptyList<Modelo>()
                override suspend fun pede(c: Chamada, evento: suspend (JsonObject) -> Unit) { val a = fila.removeFirstOrNull(); if (a != null) assertTrue("generate_image" in c.ferramentas.openRouter)
                    evento(buildJsonObject { put("type", "response.output_item.done"); put("item", if (a != null) c.ferramentas.comoChamada("generate_image", Json.parseToJsonElement(a).jsonObject, "c${fila.size}") else Json.parseToJsonElement("""{"type":"message","role":"assistant","content":[{"type":"output_text","text":"ok"}]}""")) }); evento(Json.parseToJsonElement("""{"type":"response.completed","response":{"usage":{"total_tokens":1}}}""").jsonObject) } } }
            runBlocking { sessao.turno(JsonPrimitive("desenhe"), Modelo("a/b", 100_000)) }
            val r = s.takeRequest(); assertEquals("/v1/images", r.url.encodedPath); assertEquals("Bearer chave", r.headers["authorization"]); val o = Json.parseToJsonElement(r.body!!.utf8()).jsonObject; assertEquals("um gato", o.texto("prompt")); assertEquals("png", o.texto("output_format")); assertTrue(o["input_references"].toString().contains("data:image/png;base64,$png"))
            assertTrue(raiz.resolve("img/gato.png").isFile); assertArrayEquals("o que não vem em PNG é convertido", byteArrayOf(1, 2), raiz.resolve("b.png").readBytes()); assertFalse(raiz.resolve("c.png").exists()); assertEquals(0.04, gastos.sumOf { it.dolares }, 1e-9)
            val saidas = sessao.historico.lista().filter { it.tipo.endsWith("_output") }.map { it.texto }; assertTrue(saidas.toString(), "Insufficient credits" in saidas[2] && "already exists" in saidas[3]); sessao.fotos.desfaz(); assertFalse(raiz.resolve("img/gato.png").exists()); assertTrue(raiz.resolve("ref.png").exists())
        }
    }
}
