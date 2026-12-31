package dev.newcodex.nucleo

/** O formato de patch em que os modelos GPT são treinados. Calcula tudo em memória; quem chama só grava se o patch inteiro couber. */
object Patch {
    class Parte(val titulos: MutableList<String> = mutableListOf(), val linhas: MutableList<Pair<Char, String>> = mutableListOf(), var noFim: Boolean = false)
    class Op(val acao: String, val path: String) {
        var destino: String? = null
        val partes = mutableListOf<Parte>()
        val conteudo = mutableListOf<String>()
    }

    private val ACOES = listOf("Add", "Update", "Delete")

    fun le(patch: String): List<Op> {
        val linhas = patch.trim().split('\n').map { it.removeSuffix("\r") }
        require(linhas.first().trim() == "*** Begin Patch" && linhas.last().trim() == "*** End Patch") { "the patch must start with \"*** Begin Patch\" and end with \"*** End Patch\"" }
        val ops = mutableListOf<Op>()
        var parte: Parte? = null
        for (l in linhas.subList(1, maxOf(1, linhas.size - 1))) {
            val acao = ACOES.firstOrNull { l.startsWith("*** $it File: ") && l.length > it.length + 11 }
            if (acao != null) { ops += Op(acao, l.substring(acao.length + 11).trim()); parte = null; continue }
            val op = requireNotNull(ops.lastOrNull()) { "line outside a file: $l" }
            when {
                op.acao == "Add" -> { require(l.startsWith("+")) { "in Add File every line starts with \"+\": $l" }; op.conteudo += l.substring(1) }
                op.acao == "Delete" -> require(l.isBlank()) { "Delete File takes no content: $l" }
                l.startsWith("*** Move to: ") -> op.destino = l.substring(13).trim()
                l.trim() == "*** End of File" -> parte?.noFim = true
                l.startsWith("@@") -> {
                    val titulo = l.substring(2).trim()
                    val p = parte
                    if (p != null && p.linhas.isEmpty() && titulo.isNotEmpty()) p.titulos += titulo // @@ classe, depois @@ método
                    else parte = Parte().also { if (titulo.isNotEmpty()) it.titulos += titulo; op.partes += it }
                }
                else -> {
                    require(l.isEmpty() || l[0] in " +-") { "patch line without \" \", \"+\" or \"-\" at the start: $l" }
                    val p = parte ?: Parte().also { parte = it; op.partes += it }
                    p.linhas += (l.firstOrNull() ?: ' ') to l.drop(1)
                }
            }
        }
        require(ops.isNotEmpty()) { "empty patch" }
        return ops
    }

    private val NORMAS = listOf<(String) -> String>({ it.removeSuffix("\r") }, { it.trimEnd() }, { it.trim() })

    /** Onde o bloco aparece: exato; senão ignorando espaço no fim; senão ignorando a indentação. */
    private fun posicoes(linhas: List<String>, bloco: List<String>, de: Int): List<Int> {
        for (norma in NORMAS) {
            val alvo = bloco.map(norma)
            val achados = (maxOf(de, 0)..linhas.size - bloco.size).filter { i -> alvo.indices.all { norma(linhas[i + it]) == alvo[it] } }
            if (achados.isNotEmpty()) return achados
        }
        return emptyList()
    }

    /** Mostra ao modelo o que existe de parecido, para ele corrigir sem reler o arquivo todo. */
    fun dica(texto: String, procurado: String): String {
        val linhas = texto.split('\n').map { it.removeSuffix("\r") }
        val chave = procurado.split('\n').map { it.trim() }.filter { it.isNotEmpty() }.maxByOrNull { it.length }
        val i = if (chave == null) -1 else linhas.indexOfFirst { chave in it }
        return if (i < 0) "nothing similar in the file; read it again" else "similar text at line ${i + 1}:\n${linhas.subList(maxOf(0, i - 3), minOf(linhas.size, i + 4)).joinToString("\n")}"
    }

    fun aplica(texto: String, partes: List<Parte>): String {
        val linhas = texto.split('\n')
        val cr = if ("\r\n" in texto) "\r" else ""
        val saida = ArrayList<String>(linhas.size + 16)
        var cursor = 0
        for (p in partes) {
            var de = cursor
            for (t in p.titulos) {
                val j = posicoes(linhas, listOf(t), de).firstOrNull() ?: (de until linhas.size).firstOrNull { t in linhas[it] } ?: throw IllegalArgumentException("\"@@ $t\" not found; ${dica(texto, t)}")
                de = j + 1
            }
            val antigas = p.linhas.filter { it.first != '+' }.map { it.second }
            var em = de
            if (antigas.isNotEmpty()) {
                var achados = posicoes(linhas, antigas, de)
                if (achados.isEmpty() && p.titulos.isNotEmpty()) achados = posicoes(linhas, antigas, de - 1) // o "@@" pode repetir a primeira linha do trecho
                require(achados.isNotEmpty()) { "the context is not in the file; ${dica(texto, antigas.joinToString("\n"))}" }
                require(achados.size == 1 || p.titulos.isNotEmpty() || p.noFim) { "the context appears ${achados.size} times (lines ${achados.take(5).joinToString { "${it + 1}" }}); include more context or an \"@@ function\"" }
                em = if (p.noFim) achados.last() else achados.first()
            } else if (p.titulos.isEmpty()) em = if (linhas.last().isEmpty()) linhas.size - 1 else linhas.size
            // Com o "@@" repetido na primeira linha, `em` pode ficar uma linha atrás do cursor: nada a copiar.
            for (i in cursor until em) saida += linhas[i]
            cursor = em
            for ((s, l) in p.linhas) when (s) { '+' -> saida += l + cr; ' ' -> saida += linhas[cursor++]; else -> cursor++ }
        }
        for (i in cursor until linhas.size) saida += linhas[i]
        return saida.joinToString("\n")
    }
}
