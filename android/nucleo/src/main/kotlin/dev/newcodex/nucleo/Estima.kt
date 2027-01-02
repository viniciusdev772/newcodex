package dev.newcodex.nucleo

import kotlinx.serialization.json.*

/**
 * Quantos tokens ocupa o que o servidor ainda não contou. É src/agente/estima.mjs, e tem de dar o mesmo número: `IgualdadeTest` compara os dois. Nenhum tokenizador cabe
 * aqui: é aritmética sobre os caracteres, com pesos medidos contra o o200k_base. Fica entre o valor certo e 1,8 vez ele, porque errar para menos enche a conversa sem aviso.
 */
internal object Estima {
    private val PESOS = intArrayOf(15, 40, 75, 42, 46, 90, 22, 30, 77, 128) // centésimos de token: a-z, A-Z, 0-9, espaço, quebra, símbolo, acentos e cirílico, outros alfabetos, ideogramas, emoji

    /** Centésimos de token de um texto. */
    fun centesimos(t: String): Long {
        var n = 0L; var antes = -1; var letra = false; var ultimo = -1
        for (x in t) {
            val c = x.code
            val k = if (c in 97..122) 0 else if (c in 65..90) 1 else if (c in 48..57) 2 else if (c == 32) 3 else if (c == 9 || c == 10 || c == 13) 4 else if (c < 128) 5 else if (c < 0x590) 6 else if (c < 0x2e80) 7 else if (c in 0xd800..0xdfff) 9 else 8
            n += if (c == ultimo) (if (k == 3 || k == 4) 3 else 60) else PESOS[k] // espaços seguidos viram um token só
            val ehLetra = k < 2
            if (ehLetra && !letra && antes != 6) n += 25 // começo de palavra
            if ((k == 1 && antes == 0) || (k == 2 && (antes == 0 || antes == 1)) || (ehLetra && antes == 2)) n += 100 // a troca no meio de um hash, de base64 ou de umNomeAssim
            antes = k; letra = ehLetra; ultimo = c
        }
        return n
    }
    private fun cifrado(n: Int) = maxOf(0L, n * 3L / 4 - 650) * 25 // raciocínio cifrado: a conta do Codex CLI
    private fun teto(a: Long, b: Long) = (a + b - 1) / b

    /** Largura e altura, pelo cabeçalho da imagem. null se não der para saber. */
    private fun dimensoes(url: String): Pair<Long, Long>? {
        val v = url.indexOf(','); if (!url.startsWith("data:") || v < 0) return null
        val s = url.substring(v + 1, minOf(url.length, v + 1 + 349_524)) // no JPEG, o tamanho vem depois dos metadados
        val b = try { java.util.Base64.getMimeDecoder().decode(s.substring(0, s.length - s.length % 4)) } catch (_: IllegalArgumentException) { return null }
        fun u(i: Int) = b[i].toInt() and 255
        fun be(i: Int) = u(i) * 256L + u(i + 1)
        if (b.size >= 24 && u(0) == 0x89 && u(1) == 0x50) return (be(16) * 65536 + be(18)) to (be(20) * 65536 + be(22))
        if (b.size >= 10 && u(0) == 0x47 && u(1) == 0x49) return (u(6) + u(7) * 256L) to (u(8) + u(9) * 256L)
        if (b.size >= 4 && u(0) == 0xff && u(1) == 0xd8) { var i = 2
            while (i + 9 <= b.size && u(i) == 0xff) { val m = u(i + 1)
                if (m == 0xff) { i++; continue }
                if (m in 0xc0..0xcf && m != 0xc4 && m != 0xc8 && m != 0xcc) return be(i + 7) to be(i + 5)
                i += 2 + be(i + 2).toInt() } }
        return null
    }
    /** Tokens de uma imagem: quadros de 32 pixels no GPT, sem reduzir, e de 28 no Claude, reduzida a 2576 pixels. */
    private fun imagem(url: String, claude: Boolean): Long {
        var (l, a) = dimensoes(url)?.takeIf { it.first > 0 && it.second > 0 } ?: return 5000
        if (!claude) return teto(minOf(30_000L, teto(l, 32) * teto(a, 32)) * 6, 5)
        val maior = maxOf(l, a); if (maior > 2576) { l = l * 2576 / maior; a = a * 2576 / maior }
        return minOf(4784L, teto(l, 28) * teto(a, 28))
    }

    /** Por onde um modelo é chamado e o tokenizador dele. Dois com o mesmo contador dão o mesmo número à mesma conversa; trocar muda o número, as ferramentas e o raciocínio que atravessa. */
    fun contador(slug: String): String { val m = Modelo(slug, 0)
        val rota = if (m.doOpenCode) "opencode" else if (m.doOpenRouter) "openrouter" else if (m.doClaude) "plan" else if (m.daAnthropic) "anthropic" else if (m.agente != null) "agente" else "chatgpt"
        return "$rota ${if (ehClaude(slug)) "claude" else if (rota == "chatgpt" || "openai/" in slug) "gpt" else slug}" }
    private fun ehClaude(slug: String) = "claude-" in slug
    private fun doClaude(n: Long, claude: Boolean) = if (claude) n * 13 / 10 else n // o tokenizador novo deles gera cerca de 30% a mais, segundo a Anthropic

    /** O raciocínio e a compactação de um provedor não vão para outro: lá, não ocupam nada. */
    private fun vai(i: Item, slug: String): Boolean {
        if (slug.isEmpty()) return true
        val m = Modelo(slug, 0); val de = i.de
        if (de != null) return de == slug || (i.json["bloco"] is JsonObject && de.startsWith("claude-") && m.daAnthropic)
        return (i.tipo != "reasoning" && i.tipo != "compaction") || m.doChatGpt
    }
    private fun conta(o: JsonObject, claude: Boolean): Int {
        var n = 0L; var fixo = 800L // `n` leva a correção do tokenizador; `fixo` já é token
        val b = o["bloco"] as? JsonObject; val tipo = o.texto("type")
        if (b != null) { val t = b.texto("type")
            fixo += if (t == "thinking" || t == "redacted_thinking") maxOf(centesimos(b.texto("thinking").orEmpty()) * 13 / 10, cifrado((b.texto("signature") ?: b.texto("data")).orEmpty().length)) else b.toString().length * 75L / 4
        } else if (tipo == "compaction") fixo += o.texto("encrypted_content").orEmpty().length * 25L / 3
        else if (tipo == "reasoning") fixo += cifrado(o.texto("encrypted_content").orEmpty().length)
        else {
            n += centesimos(o.texto("name").orEmpty())
            when (val c = listOf("content", "output", "arguments", "input", "tools").firstNotNullOfOrNull { k -> o[k]?.takeIf { it !is JsonNull } }) {
                null -> {}
                is JsonPrimitive -> n += centesimos(c.content)
                is JsonArray -> if (c === o["tools"]) n += centesimos(c.toString()) else for (e in c) { val p = e as? JsonObject ?: continue
                    when (p.texto("type")) { "input_image" -> fixo += 100 * imagem(p.texto("image_url").orEmpty(), claude); "input_file" -> fixo += minOf(15_000_000L, p.texto("file_data").orEmpty().length * 5L / 2); else -> n += centesimos((p.texto("text") ?: p.texto("refusal")).orEmpty()) } }
                is JsonObject -> n += centesimos(c.toString())
            }
        }
        return teto(doClaude(n, claude) + fixo, 100).toInt()
    }
    /** Tokens de um item no modelo `slug`. Folgada de propósito. Ele não muda depois de guardado: cada um é contado uma vez. */
    fun de(i: Item, slug: String = ""): Int {
        if (!vai(i, slug)) return 0
        return if (ehClaude(slug)) (if (i.noClaude >= 0) i.noClaude else conta(i.json, true).also { i.noClaude = it }) else if (i.noGpt >= 0) i.noGpt else conta(i.json, false).also { i.noGpt = it }
    }
    /** As ferramentas, que vão em toda chamada e não estão no histórico. */
    fun ferramentas(t: String, slug: String): Int = teto(doClaude(centesimos(t), ehClaude(slug)), 100).toInt()
}
/** O que o servidor contou: tantos tokens, pelo modelo `de`, até o item `ate`. */
internal class Contado(val tokens: Int, val de: String, val ate: Int)
internal fun estima(i: Item, slug: String = "") = Estima.de(i, slug)
