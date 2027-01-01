package dev.newcodex.nucleo

/** Uma linha do diff. `tipo`: '+', '-', ' ', ou '…' onde linhas iguais foram puladas. `numero` é o do lado dela. */
class LinhaDoDiff(val tipo: Char, val numero: Int, val texto: String)

object Diferenca {
    private const val CONTEXTO = 3
    private const val MAXIMO = 2000 // edições; mais que isso, troca-se o trecho inteiro em vez de procurar o menor diff

    fun linhas(antes: String, depois: String): List<LinhaDoDiff> {
        val a = separa(antes); val b = separa(depois)
        var ini = 0
        while (ini < a.size && ini < b.size && a[ini] == b[ini]) ini++
        var fa = a.size; var fb = b.size
        while (fa > ini && fb > ini && a[fa - 1] == b[fb - 1]) { fa--; fb-- }
        val tudo = ArrayList<LinhaDoDiff>()
        for (i in maxOf(0, ini - CONTEXTO) until ini) tudo += LinhaDoDiff(' ', i + 1, a[i])
        tudo += miolo(a.subList(ini, fa), b.subList(ini, fb), ini)
        for (i in fb until minOf(b.size, fb + CONTEXTO)) tudo += LinhaDoDiff(' ', i + 1, b[i])
        return encolhe(tudo)
    }

    /** O trecho mudado em volta da linha `i` do diff: as linhas vizinhas que entraram ou saíram. Vazio numa linha igual. */
    fun trecho(l: List<LinhaDoDiff>, i: Int): IntRange {
        fun muda(k: Int) = l.getOrNull(k)?.tipo in setOf('+', '-')
        if (!muda(i)) return IntRange.EMPTY
        var a = i; while (muda(a - 1)) a--; var b = i; while (muda(b + 1)) b++; return a..b }
    /** O arquivo de agora sem o trecho: o que entrou sai, e o que saiu volta, com o fim de linha que tinha. */
    fun recusa(antes: String, depois: String, l: List<LinhaDoDiff>, t: IntRange): String {
        val velhas = antes.split('\n'); val agora = depois.split('\n').toMutableList(); val bloco = l.slice(t); val entrou = bloco.filter { it.tipo == '+' }.map { it.numero }
        // Sem nenhuma linha nova, o lugar é logo depois da linha igual que vem antes do trecho; no começo do arquivo, o topo.
        val onde = entrou.minOrNull()?.minus(1) ?: l.getOrNull(t.first - 1)?.takeIf { it.tipo == ' ' }?.numero ?: 0
        for (n in entrou.sortedDescending()) agora.removeAt(n - 1)
        agora.addAll(onde, bloco.filter { it.tipo == '-' }.map { velhas[it.numero - 1] })
        return agora.joinToString("\n")
    }

    fun conta(l: List<LinhaDoDiff>) = l.count { it.tipo == '+' } to l.count { it.tipo == '-' }
    private fun separa(t: String) = if (t.isEmpty()) emptyList() else t.removeSuffix("\n").split('\n').map { it.removeSuffix("\r") }

    /** Myers: o menor número de linhas mudadas. */
    private fun miolo(a: List<String>, b: List<String>, base: Int): List<LinhaDoDiff> {
        val n = a.size; val m = b.size
        val teto = minOf(n + m, MAXIMO)
        val v = IntArray(2 * teto + 3)
        val passos = ArrayList<IntArray>()
        var achou = -1
        busca@ for (d in 0..teto) {
            passos += v.copyOfRange(teto + 1 - d - 1, teto + 1 + d + 2)
            for (k in -d..d step 2) {
                var x = if (k == -d || (k != d && v[teto + k] < v[teto + 2 + k])) v[teto + 2 + k] else v[teto + k] + 1
                while (x < n && x - k < m && x - k >= 0 && a[x] == b[x - k]) x++
                v[teto + 1 + k] = x
                if (x >= n && x - k >= m) { achou = d; break@busca }
            }
        }
        if (achou < 0) return a.mapIndexed { i, l -> LinhaDoDiff('-', base + i + 1, l) } + b.mapIndexed { i, l -> LinhaDoDiff('+', base + i + 1, l) }
        val saida = ArrayDeque<LinhaDoDiff>()
        var x = n; var y = m
        for (d in achou downTo 0) {
            val p = passos[d]; val em = { k: Int -> p[k + d + 1] }
            val k = x - y
            val deCima = k == -d || (k != d && em(k - 1) < em(k + 1))
            val xAntes = if (d == 0) 0 else if (deCima) em(k + 1) else em(k - 1)
            val yAntes = if (d == 0) 0 else xAntes - if (deCima) k + 1 else k - 1
            while (x > xAntes && y > yAntes && x > 0 && y > 0) { saida.addFirst(LinhaDoDiff(' ', base + y, b[y - 1])); x--; y-- }
            if (d > 0) { if (deCima) saida.addFirst(LinhaDoDiff('+', base + y, b[y - 1])) else saida.addFirst(LinhaDoDiff('-', base + x, a[x - 1])) }
            x = xAntes; y = yAntes
        }
        return saida
    }

    private fun encolhe(l: List<LinhaDoDiff>): List<LinhaDoDiff> {
        val fica = BooleanArray(l.size)
        for ((i, x) in l.withIndex()) if (x.tipo != ' ') for (k in maxOf(0, i - CONTEXTO)..minOf(l.size - 1, i + CONTEXTO)) fica[k] = true
        return buildList { for ((i, x) in l.withIndex()) if (fica[i]) add(x) else if (isNotEmpty() && last().tipo != '…') add(LinhaDoDiff('…', 0, "")) }.dropLastWhile { it.tipo == '…' }
    }
}
