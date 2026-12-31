package dev.newcodex.nucleo

import kotlinx.serialization.json.*

/** Uma tecla: o nome do DOM, o código do Android e o do teclado físico (evdev), de que o navegador tira o `code`. */
class Tecla(val code: String, val android: Int, val fisica: Int)

/** Os passos de play_game, conferidos antes de abrir a página: um errado no meio custaria a partida. É a parte de src/ferramentas/joga.mjs que não depende do navegador. */
object Jogo {
    const val PASSOS = 80; const val TEMPO = 180_000L; const val IMAGENS = 8; const val QUADROS = 16
    private val COM_TECLAS = setOf("press", "down", "up"); private val COM_CODIGO = setOf("eval", "until", "bot")
    private val COM_PONTO = setOf("move", "click", "drag", "mouse_down", "mouse_up", "wheel", "tap")
    private val FAZEM = setOf("wait") + COM_TECLAS + COM_PONTO + setOf("advance", "state") + COM_CODIGO + setOf("shot", "frames", "measure", "viewport", "reload")
    private val PADRAO = mapOf("wait" to 500, "press" to 100, "click" to 60, "drag" to 300, "tap" to 60, "until" to 10_000, "bot" to 20_000, "measure" to 2000, "advance" to 1000)
    private val DURA = setOf("wait", "press", "move", "click", "drag", "tap", "until", "bot", "measure")

    private val teclas = HashMap<String, Tecla>().apply {
        fun poe(code: String, android: Int, fisica: Int, vararg nomes: String) { val t = Tecla(code, android, fisica); for (n in listOf(code) + nomes) putIfAbsent(n.lowercase(), t) }
        poe("ArrowUp", 19, 103, "Up"); poe("ArrowDown", 20, 108, "Down"); poe("ArrowLeft", 21, 105, "Left"); poe("ArrowRight", 22, 106, "Right")
        val linhas = listOf("qwertyuiop" to 16, "asdfghjkl" to 30, "zxcvbnm" to 44)
        for ((l, i) in linhas) l.forEachIndexed { k, c -> poe("Key${c.uppercaseChar()}", 29 + (c - 'a'), i + k, c.toString()) }
        for (d in 0..9) poe("Digit$d", 7 + d, if (d == 0) 11 else 1 + d, d.toString())
        for (n in 1..12) poe("F$n", 130 + n, if (n <= 10) 58 + n else 76 + n)
        poe("Space", 62, 57, " ", "spacebar"); poe("Enter", 66, 28, "return"); poe("Escape", 111, 1, "esc"); poe("Tab", 61, 15); poe("Backspace", 67, 14); poe("Delete", 112, 111)
        poe("ShiftLeft", 59, 42, "Shift"); poe("ShiftRight", 60, 54); poe("ControlLeft", 113, 29, "Control", "ctrl"); poe("ControlRight", 114, 97); poe("AltLeft", 57, 56, "Alt"); poe("AltRight", 58, 100)
        poe("Comma", 55, 51, ","); poe("Period", 56, 52, "."); poe("Slash", 76, 53, "/"); poe("Semicolon", 74, 39, ";"); poe("Quote", 75, 40, "'"); poe("BracketLeft", 71, 26, "["); poe("BracketRight", 72, 27, "]")
        poe("Minus", 69, 12, "-"); poe("Equal", 70, 13, "="); poe("Backquote", 68, 41, "`")
    }
    fun tecla(nome: String) = teclas[nome.lowercase()] ?: throw IllegalArgumentException("unknown key \"$nome\": use names such as \"KeyW\", \"ArrowLeft\", \"Space\", \"Enter\", \"Escape\", \"ShiftLeft\", \"Digit1\"")

    class Passo(val faz: String, val ms: Long, val teclas: List<Tecla>, val codigo: String, val x: Double?, val y: Double?, val ateX: Double?, val ateY: Double?, val seletor: String?, val botao: String, val quanto: Double, val nome: String?, val quantos: Int, val cada: Long, val avanca: Boolean, val largura: Int, val altura: Int, val movel: Boolean, val busca: String?) {
        fun descreve() = listOfNotNull(faz, teclas.joinToString("+") { it.code }.ifEmpty { null }, seletor ?: x?.let { "${it.toInt()},${y?.toInt()}" }, nome, if (ms > 0) "${ms}ms" else null).joinToString(" ")
    }

    fun confere(a: Args): List<Passo> {
        val l = (a["steps"] as? JsonArray)?.map { it as? JsonObject ?: throw IllegalArgumentException("each step is an object") } ?: listOf(buildJsonObject { put("do", "wait"); put("ms", 1000) }, buildJsonObject { put("do", "shot") })
        require(l.size in 1..PASSOS) { "steps takes 1 to $PASSOS items" }
        var tempo = 0.0; var imagens = 0
        val prontos = l.mapIndexed { i, p ->
            val onde = "step ${i + 1}"; val f = p.texto("do").orEmpty()
            require(f in FAZEM) { "$onde: \"do\" must be one of ${FAZEM.joinToString(", ")}" }
            fun numero(k: String, min: Double, max: Double, padrao: Double? = null): Double? {
                val v = p[k]?.takeIf { it !is JsonNull } ?: return padrao
                val n = (v as? JsonPrimitive)?.takeIf { !it.isString }?.doubleOrNull
                require(n != null && n in min..max) { "$onde: $k must be a number from ${min.toInt()} to ${max.toInt()}" }
                return n
            }
            fun texto(k: String) = (p[k] as? JsonPrimitive)?.contentOrNull
            val ms = numero("ms", 0.0, if (f == "advance") 600_000.0 else 60_000.0, PADRAO[f]?.toDouble()) ?: 0.0
            val teclas = if (f in COM_TECLAS) (p["keys"] as? JsonArray).orEmpty().map { tecla(textoDe(it)) }.also { require(it.size in 1..6) { "$onde: $f needs \"keys\", a list of 1 to 6" } } else emptyList()
            if (f in COM_CODIGO) require(!texto("code").isNullOrBlank()) { "$onde: $f needs \"code\"" }
            val x = numero("x", -10_000.0, 10_000.0); val y = numero("y", -10_000.0, 10_000.0); val seletor = texto("selector")
            if (f in COM_PONTO && seletor == null && !(f == "mouse_up" && x == null)) require(x != null && y != null) { "$onde: $f needs \"x\" and \"y\", in page pixels, or \"selector\"" }
            val ax = numero("to_x", -10_000.0, 10_000.0); val ay = numero("to_y", -10_000.0, 10_000.0)
            if (f == "drag") require(ax != null && ay != null) { "$onde: drag needs \"to_x\" and \"to_y\"" }
            val w = numero("width", 200.0, 3840.0)?.toInt() ?: 0; val h = numero("height", 200.0, 2160.0)?.toInt() ?: 0
            if (f == "viewport") require(w > 0 && h > 0) { "$onde: viewport needs \"width\" and \"height\"" }
            val quantos = if (f == "frames") numero("count", 2.0, QUADROS.toDouble(), 8.0)!!.toInt() else 1
            val cada = if (f == "frames") numero("every_ms", 0.0, 5000.0, 100.0)!! else 0.0
            tempo += quantos * cada + if (f in DURA) ms else 0.0
            if (f == "shot" || f == "frames") imagens++
            Passo(f, ms.toLong(), teclas, texto("code").orEmpty(), x, y, ax, ay, seletor, texto("button") ?: "left", numero("amount", -100_000.0, 100_000.0, 100.0)!!, texto("name"), quantos, cada.toLong(), p.sim("advance"), w, h, p.sim("mobile"), texto("query"))
        }
        require(imagens <= IMAGENS) { "at most $IMAGENS images per call (each \"shot\" or \"frames\" is one); this asks for $imagens" }
        require(tempo <= TEMPO) { "the steps add up to ${(tempo / 1000).toInt()}s; the limit is ${TEMPO / 1000}s. Use \"advance\" to pass game time quickly" }
        return prontos
    }

    /** Média e percentis, em ms, com o mínimo de quadros para dizer algo. */
    fun tempos(l: List<Double>): String {
        if (l.size < 20) return "Too few frames to give frame times."
        val o = l.sorted(); fun p(q: Double) = "%.1f".format(java.util.Locale.US, o[minOf(o.size - 1, (o.size * q).toInt())])
        return "Frame times over ${o.size} frames, outside screenshots and evals: mean ${"%.1f".format(java.util.Locale.US, o.average())} ms, p95 ${p(0.95)}, p99 ${p(0.99)}, max ${p(1.0)}."
    }
    /** O que as imagens provam sozinhas: a cor que domina cada quadro e quanto muda de um para o outro. `quadros`: os pontos, em ARGB. */
    fun fatos(quadros: List<IntArray>): List<String> = buildList {
        quadros.forEachIndexed { i, p ->
            var cor = 0; var n = 0; for (v in p) { if (n == 0) cor = v; n += if (v == cor) 1 else -1 }
            val parte = p.count { it == cor }.toDouble() / maxOf(1, p.size)
            if (parte >= 0.985 && none { "single colour" in it }) add("${if (quadros.size > 1) "in frame ${i + 1}, " else ""}${if (parte == 1.0) "every pixel" else "${"%.1f".format(java.util.Locale.US, parte * 100)}%"} of the page is the single colour #${"%06x".format(cor and 0xffffff)}")
        }
        if (quadros.size > 1) {
            val m = quadros.zipWithNext { a, b -> if (a.size != b.size) 1.0 else a.indices.count { a[it] != b[it] }.toDouble() / maxOf(1, a.size) }.max()
            add(if (m > 0) "at most ${"%.2f".format(java.util.Locale.US, m * 100)}% of the pixels change from one frame to the next" else "all the frames are identical: nothing moved")
        }
    }
}
