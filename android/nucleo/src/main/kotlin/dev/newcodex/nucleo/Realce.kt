package dev.newcodex.nucleo

import com.gallatinapps.syntaxmp.tokenizer.SyntaxTokenizer

/**
 * As cores do código. Quem lê cada linguagem é a biblioteca SyntaxMP (39 linguagens, Kotlin puro); aqui ficam só a escolha da linguagem, os
 * poucos tipos que têm cor no app e o diff, cujos dois lados são lidos como o código que são. O que ela não conhece fica sem cor.
 */
object Realce {
    enum class Tipo { COMENTARIO, TEXTO, NUMERO, PALAVRA, FUNCAO, CHAVE, CLASSE, MAIS, MENOS }
    class Faixa(val de: Int, val ate: Int, val tipo: Tipo)

    private val leitor by lazy { SyntaxTokenizer() }
    // ponytail: linguagens parecidas usam o leitor da irmã; o que só uma delas tem fica sem cor.
    private val IRMAS = HashMap<String, String>().apply {
        fun poe(l: String, n: String) = n.split(' ').forEach { put(it, l) }
        poe("javascript", "mjs cjs node"); poe("typescript", "mts cts"); poe("json", "json5 jsonc jsonl webmanifest map ipynb"); poe("html", "vue svelte astro xhtml ejs"); poe("xml", "svg plist xaml csproj vcxproj xsd"); poe("css", "scss less sass")
        poe("cpp", "glsl hlsl shader vert frag comp usf ush ino cu metal objc m mm hxx cxx cc hpp hh"); poe("java", "groovy gradle"); poe("kotlin", "scala"); poe("python", "gd gdscript python3 pyi pyw"); poe("ini", "conf cfg editorconfig uproject.ini gitconfig"); poe("bash", "console terminal fish bashrc profile zshrc"); poe("shell", "ksh"); poe("ruby", "gemfile rakefile podfile gemspec"); poe("makefile", "mk gnumakefile"); poe("dockerfile", "containerfile"); poe("json", "uproject uplugin"); poe("diff", "patch")
    }
    /** `nome`: um arquivo ("src/a.kt", "Dockerfile") ou o que vem depois da cerca ("kt"). */
    fun lingua(nome: String): String? {
        val n = nome.substringAfterLast('/').lowercase().trim(); if (n.isEmpty()) return null
        if (n == ".env" || n.startsWith(".env.")) return "dotenv"
        return listOf(n, n.substringAfterLast('.'), n.substringBefore('.')).firstNotNullOfOrNull { x -> (IRMAS[x] ?: x).takeIf { leitor.resolveLanguageId(it) != null } }
    }

    fun faixas(t: String, nome: String): List<Faixa> { val l = lingua(nome) ?: return emptyList(); return if (l == "diff") remendo(t) else le(t, l) }
    private fun le(t: String, l: String?): List<Faixa> = if (l == null || l == "diff") emptyList() else leitor.tokenize(t, l).mapNotNull { x -> tipo(x.role.value)?.let { Faixa(x.start, x.endExclusive, it) } }
    private fun tipo(papel: String): Tipo? = when (papel.substringBefore('.')) {
        "keyword", "tag" -> Tipo.PALAVRA; "string" -> Tipo.TEXTO; "comment" -> Tipo.COMENTARIO; "number", "constant", "escape", "annotation" -> Tipo.NUMERO; "function" -> Tipo.FUNCAO; "property", "attribute" -> Tipo.CHAVE; "type" -> Tipo.CLASSE; "markup" -> if ("heading" in papel) Tipo.PALAVRA else if ("link" in papel || "code" in papel) Tipo.CHAVE else null
        else -> null // variável, operador e pontuação: a cor do texto
    }

    /** As faixas de um texto levadas para ele depois de mudado, sem reler: o começo e o fim iguais mantêm as suas. */
    fun acompanha(antes: String, depois: String, f: List<Faixa>): List<Faixa> {
        if (antes == depois) return f
        val menor = minOf(antes.length, depois.length); var a = 0; while (a < menor && antes[a] == depois[a]) a++
        var z = 0; while (z < menor - a && antes[antes.length - 1 - z] == depois[depois.length - 1 - z]) z++
        val anda = depois.length - antes.length; val fim = antes.length - z
        return f.mapNotNull { x -> val de = if (x.de <= a) x.de else if (x.de >= fim) x.de + anda else return@mapNotNull null; val ate = if (x.ate >= fim) x.ate + anda else if (x.ate <= a) x.ate else return@mapNotNull null; if (de < ate) Faixa(de, ate, x.tipo) else null }
    }

    /** As faixas de cada linha, contadas do começo dela: a tela desenha linha por linha. */
    fun porLinha(t: String, nome: String): List<List<Faixa>> {
        val todas = faixas(t, nome); val saida = ArrayList<List<Faixa>>(); var p = 0; var k = 0
        for (l in t.split('\n')) {
            val fim = p + l.length; while (k < todas.size && todas[k].ate <= p) k++
            var i = k; val s = ArrayList<Faixa>(); while (i < todas.size && todas[i].de < fim) { val x = todas[i++]; val a = maxOf(x.de, p); val b = minOf(x.ate, fim); if (a < b) s += Faixa(a - p, b - p, x.tipo) }
            saida += s; p = fim + 1
        }
        return saida
    }

    /** Um diff já separado em linhas. Onde linhas foram puladas ('…') a leitura recomeça. */
    fun doDiff(l: List<LinhaDoDiff>, arquivo: String): List<List<Faixa>> = lados(l.map { it.tipo to it.texto }, lingua(arquivo))

    /** Lê o lado novo (iguais e acrescentadas) e o velho (iguais e tiradas) como dois textos inteiros: uma linha solta não diz se está dentro de um comentário. */
    private fun lados(l: List<Pair<Char, String>>, lingua: String?): List<List<Faixa>> {
        val saida = ArrayList<List<Faixa>>(l.size); repeat(l.size) { saida += emptyList<Faixa>() }; if (lingua == null) return saida
        var de = 0
        while (de < l.size) {
            if (l[de].first !in "+- ") { de++; continue }
            var ate = de; while (ate < l.size && l[ate].first in "+- ") ate++
            for (fora in "+-") { val quais = (de until ate).filter { l[it].first != fora }; if (quais.isEmpty()) continue; val f = porLinha(quais.joinToString("\n") { l[it].second }, lingua); quais.forEachIndexed { i, q -> saida[q] = f[i] } }
            de = ate
        }
        return saida
    }

    /** Um diff em texto: do Git, do `apply_patch` ou nosso. O nome do arquivo, quando aparece, dá a linguagem das linhas seguintes. */
    fun remendo(t: String, arquivo: String = ""): List<Faixa> {
        val linhas = t.split('\n'); val inicio = IntArray(linhas.size); var p = 0; linhas.forEachIndexed { i, x -> inicio[i] = p; p += x.length + 1 }
        val saida = ArrayList<Faixa>(); val trecho = ArrayList<Int>(); var lingua = lingua(arquivo); var mexe = arquivo.isNotEmpty()
        fun fecha() { val f = lados(trecho.map { i -> linhas[i][0] to linhas[i].substring(1) }, lingua); trecho.forEachIndexed { k, i -> val d = inicio[i]; if (linhas[i][0] != ' ') saida += Faixa(d, d + linhas[i].length, if (linhas[i][0] == '+') Tipo.MAIS else Tipo.MENOS); f[k].forEach { saida += Faixa(d + 1 + it.de, d + 1 + it.ate, it.tipo) } }; trecho.clear() }
        linhas.forEachIndexed { i, x ->
            // "--- a/x" e "+++ b/x" só são cabeçalho quando vêm em par: "--- x" sozinha é uma linha tirada que começa com "--".
            val nome = if (x.startsWith("*** ") && " File: " in x) x.substringAfter(" File: ") else if (x.startsWith("+++ ") && i > 0 && linhas[i - 1].startsWith("--- ")) x.substring(4) else null
            val cabeca = nome != null || x.startsWith("@@") || x.startsWith("diff --git ") || (x.startsWith("--- ") && linhas.getOrNull(i + 1)?.startsWith("+++ ") == true)
            if (cabeca) { fecha(); mexe = true; if (nome != null) lingua = lingua(nome.substringBefore('\t').trim()); if (x.isNotEmpty()) saida += Faixa(inicio[i], inicio[i] + x.length, Tipo.COMENTARIO) }
            else if (x.isNotEmpty() && (x[0] in "+-" || (mexe && x[0] == ' '))) trecho += i else fecha()
        }
        fecha(); return saida
    }
}
