package dev.newcodex.nucleo

/** Um pedaço de linha. */
sealed interface Trecho {
    data class Texto(val t: String) : Trecho
    data class Codigo(val t: String) : Trecho
    data class Forte(val filhos: List<Trecho>) : Trecho
    data class Enfase(val filhos: List<Trecho>) : Trecho
    data class Riscado(val filhos: List<Trecho>) : Trecho
    data class Link(val url: String, val filhos: List<Trecho>) : Trecho
    data class Imagem(val url: String, val alt: String) : Trecho
    data class Nota(val nome: String) : Trecho
}
sealed interface Marca {
    data class Paragrafo(val t: List<Trecho>) : Marca
    data class Titulo(val nivel: Int, val t: List<Trecho>) : Marca
    /** `aberto`: a cerca ainda não fechou; o código está chegando. */
    data class Codigo(val lingua: String, val t: String, val aberto: Boolean = false) : Marca
    data class Lista(val inicio: Int?, val itens: List<Item>, val solta: Boolean) : Marca
    data class Item(val feito: Boolean?, val blocos: List<Marca>)
    /** `tipo`: NOTE, TIP, IMPORTANT, WARNING ou CAUTION, como no GitHub; null, uma citação comum. */
    data class Citacao(val tipo: String?, val blocos: List<Marca>) : Marca
    /** `lados`: -1 esquerda, 0 centro, 1 direita. Toda linha tem o número de colunas da cabeça. */
    data class Tabela(val lados: List<Int>, val cabeca: List<List<Trecho>>, val linhas: List<List<List<Trecho>>>) : Marca
    data class Detalhes(val resumo: List<Trecho>, val blocos: List<Marca>) : Marca
    data class Rodape(val nome: String, val blocos: List<Marca>) : Marca
    data object Regua : Marca
}

/**
 * O leitor de Markdown do app: o do GitHub (CommonMark com tabelas, tarefas, riscado, notas, alertas e links soltos), com a tolerância que o
 * texto de um modelo pede. Nada some: o que não é entendido aparece como veio.
 *
 * Um texto que está chegando é relido só do último bloco em diante; os anteriores são os mesmos objetos, e a tela não os redesenha.
 */
class Marcacao {
    private var texto = ""
    private var chegava = false
    private var blocos: List<Marca> = emptyList()
    private var firmes = 0 // blocos que não mudam mais
    private var ate = 0 // onde começa, no texto, o que ainda pode mudar
    private var refs: Map<String, String> = emptyMap()

    fun le(novo: String, chegando: Boolean = false): List<Marca> {
        if (novo == texto && chegando == chegava && blocos.isNotEmpty()) return blocos
        val segue = novo.startsWith(texto) && texto.isNotEmpty()
        val r = referencias(novo)
        if (!segue || r != refs) { firmes = 0; ate = 0; refs = r }
        val base = blocos.take(firmes); val desde = ate
        val linhas = novo.substring(desde).split('\n').map { it.removeSuffix("\r").replace("\t", "    ") }
        val l = Leitor(refs, chegando)
        val lidos = l.blocos(linhas, 0, true)
        blocos = base + lidos
        // Só o último bloco pode mudar com o que ainda vem.
        if (lidos.size > 1) { val linha = l.comecos[lidos.size - 1]; firmes = blocos.size - 1; var p = desde; repeat(linha) { p = novo.indexOf('\n', p) + 1 }; ate = p }
        texto = novo; chegava = chegando
        return blocos
    }

    companion object {
        fun le(t: String) = Marcacao().le(t)
        /** O texto puro, sem as marcas. */
        fun puro(l: List<Trecho>): String = l.joinToString("") { when (it) { is Trecho.Texto -> it.t; is Trecho.Codigo -> it.t; is Trecho.Forte -> puro(it.filhos); is Trecho.Enfase -> puro(it.filhos); is Trecho.Riscado -> puro(it.filhos); is Trecho.Link -> puro(it.filhos); is Trecho.Imagem -> it.alt; is Trecho.Nota -> "" } }
        /** "[nome]: https://..." em qualquer lugar do texto, fora de código. */
        private fun referencias(t: String): Map<String, String> {
            if ("]:" !in t) return emptyMap()
            val m = HashMap<String, String>(); var cerca = false
            for (l in t.lineSequence()) { val s = l.trim(); if (s.startsWith("```") || s.startsWith("~~~")) cerca = !cerca; if (!cerca) Leitor.referencia(l)?.let { (n, u) -> m.putIfAbsent(n, u) } }
            return m
        }
    }
}

private class Leitor(private val refs: Map<String, String>, private val chegando: Boolean) {
    /** A linha em que cada bloco de fora começa. */
    val comecos = ArrayList<Int>()

    companion object {
        private const val FUNDO = 12 // listas e citações uma dentro da outra
        private val ALERTAS = setOf("NOTE", "TIP", "IMPORTANT", "WARNING", "CAUTION")
        fun referencia(l: String): Pair<String, String>? {
            val s = l.trim(); if (!s.startsWith("[") || s.startsWith("[^")) return null
            val f = s.indexOf("]:"); if (f < 2) return null
            val url = s.substring(f + 2).trim().substringBefore(' ').removeSurrounding("<", ">")
            return if (url.contains("://") || url.startsWith("#") || url.startsWith("/")) s.substring(1, f).lowercase() to url else null
        }
    }

    private fun recuo(l: String) = l.length - l.trimStart(' ').length
    private class Cerca(val sinal: Char, val n: Int, val info: String, val recuo: Int)
    private fun cerca(l: String): Cerca? {
        val r = recuo(l); val s = l.substring(r); val c = s.firstOrNull() ?: return null
        if (c != '`' && c != '~') return null
        val n = s.takeWhile { it == c }.length; val info = s.substring(n).trim()
        return if (n < 3 || (c == '`' && '`' in info)) null else Cerca(c, n, info, r)
    }
    private fun titulo(l: String): Pair<Int, String>? {
        if (recuo(l) > 3) return null
        val s = l.trim(); val n = s.takeWhile { it == '#' }.length
        if (n !in 1..6 || (s.length > n && s[n] != ' ')) return null
        val t = s.substring(n).trim(); val semFim = t.trimEnd('#')
        return n to if (semFim.isEmpty() || semFim.endsWith(' ')) semFim.trim() else t
    }
    private fun regua(l: String): Boolean { if (recuo(l) > 3) return false; val s = l.filter { it != ' ' }; return s.length >= 3 && s[0] in "-*_" && s.all { it == s[0] } }

    /** `dentro`: a coluna em que o texto do item começa. */
    private class Marcador(val sinal: Char, val numero: Int?, val recuo: Int, val dentro: Int)
    private fun marcador(l: String): Marcador? {
        val r = recuo(l); val s = l.substring(r); if (s.isEmpty()) return null
        val n = s.takeWhile { it in '0'..'9' }
        val tam = if (s[0] in "-*+•") 1 else if (n.length in 1..9 && s.getOrNull(n.length) in listOf('.', ')')) n.length + 1 else return null
        val resto = s.substring(tam); if (resto.isNotEmpty() && resto[0] != ' ') return null
        if (s[0] in "-*" && regua(l)) return null
        val vaos = resto.length - resto.trimStart(' ').length
        return Marcador(if (tam == 1) s[0] else s[tam - 1], n.toIntOrNull().takeIf { tam > 1 }, r, r + tam + if (vaos in 1..4 && resto.isNotBlank()) vaos else 1)
    }

    // ---------- tabela ----------

    /** Corta nas barras que não estão escapadas nem dentro de `código`. */
    private fun celulas(l: String): List<String> {
        val s = l.trim(); val saida = ArrayList<String>(); val b = StringBuilder(); var i = if (s.startsWith("|")) 1 else 0
        while (i < s.length) {
            val c = s[i]
            if (c == '\\' && s.getOrNull(i + 1) == '|') { b.append('|'); i += 2; continue }
            if (c == '`') { val n = s.substring(i).takeWhile { it == '`' }.length; val f = fimDoCodigo(s, i + n, n); if (f >= 0) { b.append(s.substring(i, f + n).replace("\\|", "|")); i = f + n; continue } }
            if (c == '|') { saida += b.toString().trim(); b.clear() } else b.append(c)
            i++
        }
        if (b.isNotBlank() || !s.endsWith("|")) saida += b.toString().trim()
        return saida
    }
    private fun divisoria(l: String): List<Int>? {
        if ('-' !in l || l.any { it !in "|:- " }) return null
        val c = celulas(l); if (c.isEmpty() || ('|' !in l && c.size < 2)) return null
        return c.map { x -> val m = x.replace(" ", ""); if (m.trim(':').isEmpty() || m.trim(':').any { it != '-' }) return null; if (m.startsWith(":") && m.endsWith(":")) 0 else if (m.endsWith(":")) 1 else -1 }
    }
    /** Começa uma tabela aqui? Chegando aos poucos, a cabeça já aparece como tabela antes da linha de traços. */
    private fun tabela(l: List<String>, i: Int): List<Int>? {
        val s = l[i].trim(); if ('|' !in s || recuo(l[i]) > 3) return null
        val prox = l.getOrNull(i + 1)
        if (prox != null) divisoria(prox)?.let { d -> if (d.size == celulas(s).size || s.startsWith("|")) return d }
        if (chegando && s.startsWith("|") && s.length > 1 && (prox == null || (i + 2 == l.size && prox.isNotEmpty() && prox.all { it in "|:- " }) || (i + 2 == l.size && prox.isEmpty()))) return emptyList()
        return null
    }

    private fun comeca(l: List<String>, i: Int): Boolean {
        val s = l[i]; val m = marcador(s)
        // Um número no meio de um parágrafo só abre lista se for 1: "em\n2026. Depois" é texto.
        return cerca(s) != null || titulo(s) != null || regua(s) || s.trimStart().startsWith(">") || (m != null && s.trim().length > 1 && (m.numero == null || m.numero == 1)) || tabela(l, i) != null || s.trimStart().startsWith("<details", true)
    }

    // ---------- blocos ----------

    fun blocos(l: List<String>, fundo: Int, fora: Boolean = false): List<Marca> {
        val saida = ArrayList<Marca>(); var i = 0
        fun poe(m: Marca, de: Int) { saida += m; if (fora) comecos += de }
        while (i < l.size) {
            val s = l[i]; val de = i
            if (s.isBlank()) { i++; continue }
            val c = cerca(s)
            if (c != null) {
                val b = ArrayList<String>(); i++; var fechou = false
                while (i < l.size) {
                    val f = cerca(l[i]); if (f != null && f.sinal == c.sinal && f.n >= c.n && f.info.isEmpty()) { fechou = true; i++; break }
                    b += l[i].let { x -> x.substring(minOf(c.recuo, recuo(x))) }; i++
                }
                if (!fechou && !chegando) while (b.isNotEmpty() && b.last().isBlank()) b.removeAt(b.lastIndex)
                poe(Marca.Codigo(c.info.substringBefore(' ').substringBefore('{').substringBefore(':').lowercase(), b.joinToString("\n"), !fechou), de); continue
            }
            val t = titulo(s); if (t != null) { poe(Marca.Titulo(t.first, linha(t.second)), de); i++; continue }
            if (regua(s)) { poe(Marca.Regua, de); i++; continue }
            if (s.trimStart().startsWith(">") && fundo < FUNDO) {
                val b = ArrayList<String>()
                while (i < l.size) { val x = l[i].trimStart(); if (x.startsWith(">")) b += x.substring(1).removePrefix(" ") else if (x.isEmpty() || comeca(l, i) || b.lastOrNull().isNullOrBlank()) break else b += x; i++ } // a linha seguinte, sem o ">", ainda é dela
                val tipo = b.firstOrNull()?.trim()?.takeIf { it.startsWith("[!") && it.endsWith("]") }?.let { it.substring(2, it.length - 1).uppercase() }?.takeIf { it in ALERTAS }
                poe(Marca.Citacao(tipo, blocos(if (tipo != null) b.drop(1) else b, fundo + 1)), de); continue
            }
            val lados = tabela(l, i)
            if (lados != null) {
                val cabeca = celulas(s); i += if (i + 1 < l.size && l[i + 1].isNotBlank()) 2 else 1
                val linhas = ArrayList<List<String>>()
                while (i < l.size && l[i].isNotBlank() && ('|' in l[i] || !comeca(l, i)) && cerca(l[i]) == null && titulo(l[i]) == null) { linhas += celulas(l[i]); i++ }
                val n = cabeca.size
                // Célula a mais é juntada na última, em vez de sumir como no GitHub.
                poe(Marca.Tabela(List(n) { lados.getOrElse(it) { -1 } }, cabeca.map(::linha), linhas.map { x -> List(n) { k -> linha(if (k == n - 1 && x.size > n) x.drop(k).joinToString(" | ") else x.getOrElse(k) { "" }) } }), de); continue
            }
            val m = marcador(s); if (m != null && fundo < FUNDO) { val (lista, fim) = lista(l, i, m, fundo); poe(lista, de); i = fim; continue }
            if (s.trimStart().startsWith("<details", true) && fundo < FUNDO) {
                var j = i; var nivel = 0
                while (j < l.size) { val x = l[j].lowercase(); nivel += x.windowed(8).count { it == "<details" } - x.windowed(10).count { it == "</details>" }; if (nivel <= 0) break; j++ }
                val tudo = l.subList(i, minOf(j + 1, l.size)).joinToString("\n"); val miolo = tudo.substring(tudo.indexOf('>') + 1).let { x -> x.lowercase().lastIndexOf("</details>").let { f -> if (f >= 0) x.substring(0, f) else x } }
                val a = miolo.lowercase().indexOf("<summary>"); val b = miolo.lowercase().indexOf("</summary>")
                poe(if (a in 0..<b) Marca.Detalhes(linha(miolo.substring(a + 9, b).trim()), blocos(miolo.substring(b + 10).split('\n'), fundo + 1)) else Marca.Detalhes(emptyList(), blocos(miolo.split('\n'), fundo + 1)), de)
                i = j + 1; continue
            }
            if (s.startsWith("[^") && "]:" in s) {
                val b = arrayListOf(s.substringAfter("]:").trim()); i++
                while (i < l.size && (l[i].startsWith("  ") || (l[i].isBlank() && l.getOrNull(i + 1)?.startsWith("  ") == true))) { b += l[i].trimStart(); i++ }
                poe(Marca.Rodape(s.substring(2, s.indexOf("]:")), blocos(b, fundo + 1)), de); continue
            }
            if (referencia(s) != null) { i++; continue }
            if (recuo(s) >= 4) {
                val b = ArrayList<String>(); while (i < l.size && (recuo(l[i]) >= 4 || l[i].isBlank())) { b += l[i].drop(4); i++ }
                poe(Marca.Codigo("", b.joinToString("\n").trimEnd()), de); continue
            }
            // Parágrafo, até uma linha vazia ou outro bloco. Uma linha de = ou - embaixo faz dele um título.
            val b = arrayListOf(s); i++; var nivel = 0
            while (i < l.size && l[i].isNotBlank()) {
                val x = l[i].trim(); if (recuo(l[i]) < 4 && (x.all { it == '=' } || (x.all { it == '-' } && x.length >= 2))) { nivel = if (x[0] == '=') 1 else 2; i++; break }
                if (comeca(l, i)) break
                b += l[i]; i++
            }
            // Numa conversa, a quebra que o modelo escreveu é para valer.
            val junto = b.joinToString("\n") { it.trim().removeSuffix("\\") }
            poe(if (nivel > 0) Marca.Titulo(nivel, linha(junto)) else Marca.Paragrafo(linha(junto)), de)
        }
        return saida
    }

    private fun lista(l: List<String>, de: Int, primeiro: Marcador, fundo: Int): Pair<Marca, Int> {
        val itens = ArrayList<Marca.Item>(); var i = de; var m = primeiro; var solta = false
        while (true) {
            val b = arrayListOf(l[i].drop(m.dentro)); i++; var vazia = false; var dentro = m.dentro
            while (i < l.size) {
                val x = l[i]
                if (x.isBlank()) { vazia = true; b += ""; i++; continue }
                val r = recuo(x); val outro = marcador(x)
                // Modelos recuam sublista de lista numerada com 2 espaços, e não com 3: vale como dentro.
                if (r < dentro && outro != null && r >= m.recuo + 2) dentro = r
                if (r >= dentro) { b += x.substring(dentro); vazia = false; i++; continue }
                if (outro != null || vazia || comeca(l, i)) break
                b += x.trimStart(); i++
            }
            while (b.isNotEmpty() && b.last().isBlank()) b.removeAt(b.lastIndex)
            val t = b.firstOrNull().orEmpty(); val feito = if (t.startsWith("[ ] ") || t == "[ ]") false else if (t.startsWith("[x] ", true) || t.equals("[x]", true)) true else null
            if (feito != null) b[0] = t.drop(3).trimStart()
            itens += Marca.Item(feito, blocos(b, fundo + 1))
            val prox = if (i < l.size) marcador(l[i]) else null
            if (prox == null || prox.sinal != m.sinal || prox.recuo < primeiro.recuo || l[i].isBlank()) break
            if (l[i - 1].isBlank()) solta = true
            m = prox
        }
        return Marca.Lista(primeiro.numero, itens, solta) to i
    }

    // ---------- dentro da linha ----------

    private fun fimDoCodigo(s: String, de: Int, n: Int): Int { var i = de; while (i < s.length) { if (s[i] != '`') { i++; continue }; var k = i; while (k < s.length && s[k] == '`') k++; if (k - i == n) return i; i = k }; return -1 }

    private class Peca(var trecho: Trecho?, val sinal: Char = ' ', var n: Int = 0, val abre: Boolean = false, val fecha: Boolean = false)

    fun linha(s: String): List<Trecho> = emTrechos(s, 0)
    private fun emTrechos(s: String, fundo: Int): List<Trecho> {
        val p = ArrayList<Peca>(); val b = StringBuilder(); var i = 0
        fun solta() { if (b.isNotEmpty()) { p += Peca(Trecho.Texto(b.toString())); b.clear() } }
        fun poe(t: Trecho) { solta(); p += Peca(t) }
        while (i < s.length) {
            val c = s[i]; val antes = s.getOrNull(i - 1)
            when {
                c == '\\' && s.getOrNull(i + 1)?.let { it in "!\"#$%&'()*+,-./:;<=>?@[\\]^_`{|}~" } == true -> { b.append(s[i + 1]); i += 2 }
                c == '`' -> {
                    var n = i; while (n < s.length && s[n] == '`') n++; n -= i; val f = fimDoCodigo(s, i + n, n)
                    if (f >= 0) { val t = s.substring(i + n, f).replace('\n', ' '); poe(Trecho.Codigo(if (t.length > 2 && t.first() == ' ' && t.last() == ' ' && t.isNotBlank()) t.substring(1, t.length - 1) else t)); i = f + n }
                    else if (chegando && fundo == 0 && n == 1 && i + 1 < s.length) { poe(Trecho.Codigo(s.substring(i + 1))); i = s.length } else { b.append(s, i, i + n); i += n }
                }
                c == '*' || c == '_' || (c == '~' && s.getOrNull(i + 1) == '~') -> {
                    var n = i; while (n < s.length && s[n] == c) n++; val depois = s.getOrNull(n)
                    val esq = !vao(depois) && (!pontua(depois) || vao(antes) || pontua(antes)); val dir = !vao(antes) && (!pontua(antes) || vao(depois) || pontua(depois))
                    solta(); p += Peca(null, c, n - i, if (c == '_') esq && (!dir || pontua(antes)) else esq, if (c == '_') dir && (!esq || pontua(depois)) else dir); i = n
                }
                c == '!' && s.getOrNull(i + 1) == '[' -> { val r = link(s, i + 1); if (r != null && r.url != null) { poe(Trecho.Imagem(r.url, r.texto)); i = r.fim } else { b.append(c); i++ } }
                c == '[' && s.getOrNull(i + 1) == '^' && s.indexOf(']', i).let { it > i + 2 && ' ' !in s.substring(i, it) } -> { val f = s.indexOf(']', i); poe(Trecho.Nota(s.substring(i + 2, f))); i = f + 1 }
                c == '[' && fundo < FUNDO -> { val r = link(s, i); if (r != null) { val dentro = emTrechos(r.texto, fundo + 1); if (r.url == null || !abre(r.url)) { solta(); dentro.forEach { p += Peca(it) }; if (r.url != null && r.url.isNotEmpty() && r.url !in r.texto && !r.url.startsWith("#")) b.append(" (").append(r.url).append(')') } else poe(Trecho.Link(r.url, dentro)); i = r.fim } else { b.append(c); i++ } }
                c == '<' -> {
                    val f = s.indexOf('>', i); val d = if (f > i) s.substring(i + 1, f) else ""; val tag = d.lowercase().trim().removeSuffix("/").trim()
                    val fecho = if (tag in setOf("b", "strong", "i", "em", "code", "kbd", "s", "del", "u", "sub", "sup", "mark", "small")) s.indexOf("</$tag>", f, true) else -1
                    when {
                        abre(d) && ' ' !in d -> { poe(Trecho.Link(d, listOf(Trecho.Texto(d)))); i = f + 1 }
                        tag == "br" -> { b.append('\n'); i = f + 1; if (s.getOrNull(i) == '\n') i++ }
                        fecho > 0 && fundo < FUNDO -> { val m = s.substring(f + 1, fecho); when (tag) { "b", "strong" -> poe(Trecho.Forte(emTrechos(m, fundo + 1))); "i", "em" -> poe(Trecho.Enfase(emTrechos(m, fundo + 1))); "code", "kbd" -> poe(Trecho.Codigo(m)); "s", "del" -> poe(Trecho.Riscado(emTrechos(m, fundo + 1))); else -> { solta(); emTrechos(m, fundo + 1).forEach { p += Peca(it) } } }; i = fecho + tag.length + 3 }
                        else -> { b.append(c); i++ }
                    }
                }
                c == '&' -> { val f = s.indexOf(';', i).takeIf { it in i + 2..i + 10 }; val e = f?.let { entidade(s.substring(i + 1, it)) }; if (e != null) { b.append(e); i = f + 1 } else { b.append(c); i++ } }
                (c == 'h' || c == 'H') && antes?.isLetterOrDigit() != true && (s.startsWith("https://", i, true) || s.startsWith("http://", i, true)) -> { val f = fimDaUrl(s, i); val u = s.substring(i, f); if (u.length > 10) poe(Trecho.Link(u, listOf(Trecho.Texto(u)))) else b.append(u); i = f }
                else -> { b.append(c); i++ }
            }
        }
        solta()
        return casa(p)
    }
    private fun vao(x: Char?) = x == null || x.isWhitespace()
    private fun pontua(x: Char?) = x != null && !x.isLetterOrDigit() && !x.isWhitespace()
    private fun abre(u: String) = u.startsWith("https://", true) || u.startsWith("http://", true) || u.startsWith("mailto:", true)
    /** O endereço solto termina antes da pontuação da frase e de um parêntese que não é dele. */
    private fun fimDaUrl(s: String, de: Int): Int {
        var f = de; while (f < s.length && !s[f].isWhitespace() && s[f] !in "<>\"`|") f++
        while (f > de) { val c = s[f - 1]; if (c in ".,;:!?*_~'" || (c == ')' && s.substring(de, f).let { u -> u.count { it == ')' } > u.count { it == '(' } }) || (c == ']' && '[' !in s.substring(de, f))) f-- else break }
        return f
    }
    private fun entidade(n: String): String? = when (n) { "amp" -> "&"; "lt" -> "<"; "gt" -> ">"; "quot" -> "\""; "apos" -> "'"; "nbsp" -> "\u00a0"; "mdash" -> "—"; "ndash" -> "–"; "hellip" -> "…"; "copy" -> "©"; "rarr" -> "→"; "larr" -> "←"; "times" -> "×"; "middot" -> "·"; "bull" -> "•"
        else -> (if (n.startsWith("#x", true)) n.drop(2).toIntOrNull(16) else if (n.startsWith("#")) n.drop(1).toIntOrNull() else null)?.takeIf { it in 32..0x10ffff && it !in 0xd800..0xdfff && it !in 0x202a..0x202e && it !in 0x2066..0x2069 && it !in 127..159 }?.let { String(Character.toChars(it)) } }

    /** `url` null: é só o texto de um link que ainda está chegando. */
    private class Achado(val texto: String, val url: String?, val fim: Int)
    private fun link(s: String, de: Int): Achado? {
        var nivel = 0; var i = de
        while (i < s.length) { val c = s[i]; if (c == '\\') { i += 2; continue }; if (c == '`') { var n = i; while (n < s.length && s[n] == '`') n++; val f = fimDoCodigo(s, n, n - i); i = if (f >= 0) f + (n - i) else n; continue }; if (c == '[') nivel++; if (c == ']' && --nivel == 0) break; i++ }
        if (i >= s.length) return null
        val texto = s.substring(de + 1, i); val prox = s.getOrNull(i + 1)
        if (prox == '(') {
            var f = i + 2; var par = 1; while (f < s.length && s[f] == ' ') f++
            if (s.getOrNull(f) == '<') { val g = s.indexOf('>', f); val h = if (g > 0) s.indexOf(')', g) else -1; return if (h > 0) Achado(texto, s.substring(f + 1, g), h + 1) else null }
            val a = f; while (f < s.length && s[f] != '\n') { if (s[f] == '\\') { f += 2; continue }; if (s[f] == '(') par++; if (s[f] == ')' && --par == 0) break; f++ }
            if (f >= s.length || s[f] != ')') return if (chegando && f >= s.length) Achado(texto, null, s.length) else null
            return Achado(texto, s.substring(a, f).trim().substringBefore(" \"").substringBefore(" '").trim(), f + 1)
        }
        val (nome, fim) = if (prox == '[' && s.indexOf(']', i + 2) > 0) { val f = s.indexOf(']', i + 2); s.substring(i + 2, f).ifEmpty { texto } to f + 1 } else texto to i + 1
        return refs[nome.lowercase()]?.let { Achado(texto, it, fim) }
    }

    /** Casa os sinais de ênfase pela regra do CommonMark: o mais próximo primeiro, com a soma que não pode dar múltiplo de 3. */
    private fun casa(p: ArrayList<Peca>): List<Trecho> {
        fun junta(de: Int, ate: Int): List<Trecho> = unidos(p.subList(de, ate).flatMap { x -> x.trecho?.let(::listOf) ?: if (x.n > 0) listOf(Trecho.Texto(x.sinal.toString().repeat(x.n))) else emptyList() })
        var f = 0
        while (f < p.size) {
            val c = p[f]; if (c.trecho != null || !c.fecha || c.n == 0) { f++; continue }
            var a = f - 1
            while (a >= 0) { val o = p[a]; if (o.trecho == null && o.sinal == c.sinal && o.abre && o.n > 0 && !((o.fecha || c.abre) && (o.n + c.n) % 3 == 0 && (o.n % 3 != 0 || c.n % 3 != 0)) && (c.sinal != '~' || (o.n >= 2 && c.n >= 2))) break; a-- }
            if (a < 0) { f++; continue }
            val n = if (p[a].n >= 2 && c.n >= 2) 2 else 1; val dentro = junta(a + 1, f)
            val novo = Peca(if (c.sinal == '~') Trecho.Riscado(dentro) else if (n == 2) Trecho.Forte(dentro) else Trecho.Enfase(dentro))
            p[a].n -= n; c.n -= n
            repeat(f - a - 1) { p.removeAt(a + 1) }; p.add(a + 1, novo)
            f = a + 2 // o sinal que fechou pode ter sobra
        }
        // Ainda chegando: o negrito que abriu e não fechou já aparece negrito, em vez de mostrar os asteriscos até o fim da frase.
        if (chegando) { val a = p.indexOfLast { it.trecho == null && it.abre && it.n in 1..2 && it.sinal != '_' }; if (a >= 0 && !(p[a].fecha && p[a].n == 1)) { val d = junta(a + 1, p.size); val x = p[a]; while (p.size > a) p.removeAt(p.lastIndex); if (d.isNotEmpty()) p += Peca(if (x.sinal == '~') Trecho.Riscado(d) else if (x.n == 2) Trecho.Forte(d) else Trecho.Enfase(d)) } else if (a < 0 && p.lastOrNull()?.let { it.trecho == null && it.sinal == '*' } == true) p.removeAt(p.lastIndex) }
        return junta(0, p.size)
    }
    private fun unidos(l: List<Trecho>): List<Trecho> { val s = ArrayList<Trecho>(); for (t in l) { val u = s.lastOrNull(); if (t is Trecho.Texto && u is Trecho.Texto) s[s.lastIndex] = Trecho.Texto(u.t + t.t) else s += t }; return s }
}
