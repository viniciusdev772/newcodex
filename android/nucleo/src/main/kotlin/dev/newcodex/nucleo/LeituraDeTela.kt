package dev.newcodex.nucleo

/** O texto de uma lista comprida, lida aos pedaços enquanto rola: uma linha por item, sem repetir o que apareceu em duas telas. */
internal object Linhas {
    /** As linhas da lista `rola` (o caminho dela), cada uma com os textos do item. Sem lista, a tela inteira. */
    fun de(nos: List<Celular.No>, rola: String?): List<String> { val dentro = if (rola == null) nos else nos.filter { it.caminho.startsWith("$rola.") }
        // O item é o primeiro nível que se divide: muitas listas têm uma caixa só por dentro.
        var base = rola ?: dentro.firstOrNull()?.caminho.orEmpty(); while (true) { val filhos = dentro.mapNotNull { filho(it.caminho, base) }.distinct(); if (filhos.size != 1) break; base = "$base.${filhos[0]}"; if (dentro.none { it.caminho.startsWith("$base.") }) break }
        val grupos = LinkedHashMap<String, ArrayList<String>>()
        for (n in dentro) { val t = listOf(n.texto, n.dito).firstOrNull { it.isNotBlank() }?.replace('\n', ' ')?.trim() ?: continue; val l = grupos.getOrPut(filho(n.caminho, base) ?: "") { ArrayList() }; val dito = if (n.marca) (if (n.marcado) "[x] " else "[ ] ") + t else t; if (dito !in l && l.none { dito.length > 3 && dito in it }) l += dito }
        return grupos.values.map { it.joinToString(" | ") }.filter { it.isNotEmpty() } }
    private fun filho(c: String, base: String) = if (c.startsWith("$base.")) c.substring(base.length + 1).substringBefore('.') else null

    /** Junta a tela nova às anteriores pelo maior trecho igual. O último item de uma tela costuma estar cortado: vale o da nova. */
    fun junta(ja: List<String>, nova: List<String>): List<String> { if (ja.isEmpty() || nova.isEmpty()) return ja + nova; var melhor = 0; var onde = -1; var em = 0
        for (i in maxOf(0, ja.size - 80) until ja.size) for (j in nova.indices) { var k = 0; while (i + k < ja.size && j + k < nova.size && ja[i + k] == nova[j + k]) k++; if (k > 0 && (k > melhor || k == melhor && i > onde)) { melhor = k; onde = i; em = j } }
        return if (melhor == 0) ja + nova else ja.take(onde) + nova.drop(em) }
}

/** O que o Tesseract leu de uma foto (`tsv`), em frases com o centro delas de 0 a 1000: o mesmo ponto que `tap_point` entende. */
class TextoDaFoto(val frases: List<Frase>) {
    class Frase(val texto: String, val x: Int, val y: Int)
    fun paraModelo() = frases.joinToString("\n") { "(${it.x},${it.y}) ${it.texto}" }
    companion object {
        /** `l` e `a`: o tamanho da foto lida. `corte`: o que vale dela (esquerda, topo, direita, baixo), de 0 a 1: a janela do app. */
        fun le(tsv: String, l: Int, a: Int, corte: List<Double> = listOf(0.0, 0.0, 1.0, 1.0)): TextoDaFoto { class P(val linha: String, val e: Int, val t: Int, val d: Int, val b: Int, val s: String)
            val p = tsv.lineSequence().mapNotNull { x -> val c = x.split('\t'); if (c.size < 12 || c[0] != "5" || (c[10].toDoubleOrNull() ?: 0.0) < 40 || c[11].isBlank()) null else { val e = c[6].toIntOrNull() ?: return@mapNotNull null; val t = c[7].toIntOrNull() ?: return@mapNotNull null; P(c.subList(1, 5).joinToString("."), e, t, e + (c[8].toIntOrNull() ?: 0), t + (c[9].toIntOrNull() ?: 0), c[11].trim()) } }.toList()
            val saida = ArrayList<ArrayList<P>>(); for (x in p) { val u = saida.lastOrNull()?.last(); if (u != null && u.linha == x.linha && x.e - u.d < 2 * maxOf(u.b - u.t, x.b - x.t)) saida.last() += x else saida += arrayListOf(x) } // um vão grande na mesma linha são dois botões
            fun escala(v: Double, de: Double, ate: Double) = ((v - de) / (ate - de) * 1000).toInt()
            return TextoDaFoto(saida.map { g -> Frase(g.joinToString(" ") { it.s }, escala((g.minOf { it.e } + g.maxOf { it.d }) / 2.0 / l, corte[0], corte[2]), escala((g.minOf { it.t } + g.maxOf { it.b }) / 2.0 / a, corte[1], corte[3])) }.filter { it.x in 0..1000 && it.y in 0..1000 }) }
    }
}
