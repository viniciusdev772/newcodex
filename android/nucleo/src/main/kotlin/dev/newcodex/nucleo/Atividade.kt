package dev.newcodex.nucleo

/** Como a conversa mostra o trabalho: as ações seguidas do agente viram um bloco só, e a resposta dele volta a ser o que se lê primeiro. */
object Atividade {
    /** Ações vizinhas ficam na mesma lista; o resto, cada um na sua. O que não aparece (`some`) sai, e não separa quem está dos dois lados. */
    fun <T> agrupa(l: List<T>, acao: (T) -> Boolean, some: (T) -> Boolean): List<List<T>> { val fora = ArrayList<List<T>>(); var junta: ArrayList<T>? = null
        for (x in l) if (acao(x)) { val j = junta; if (j != null) j += x else junta = arrayListOf(x).also { fora += it } } else if (!some(x)) { junta = null; fora += listOf(x) }
        return fora }
    /** Quantas de cada tipo, na ordem em que apareceram: "Leu 4 · Editou 2". Além de `cabem`, as outras são contadas juntas, sem nome. */
    fun conta(nomes: List<String>, cabem: Int = 3): Pair<List<Pair<String, Int>>, Int> { val l = nomes.groupingBy { it }.eachCount().toList(); return if (l.size <= cabem) l to 0 else l.take(cabem) to l.drop(cabem).sumOf { it.second } }
}

/** A busca da lista de comandos: o começo do nome vem antes, depois o meio dele e, por fim, o que ele faz. */
object Paleta { fun <T> acha(l: List<T>, busca: String, nome: (T) -> String, dito: (T) -> String): List<T> { val b = busca.trim(); if (b.isEmpty()) return l
    return l.mapNotNull { x -> val n = nome(x); (if (n.equals(b, true)) 0 else if (n.startsWith(b, true)) 1 else if (n.contains(b, true)) 2 else if (b.length > 2 && dito(x).contains(b, true)) 3 else null)?.let { it to x } }.sortedBy { it.first }.map { it.second } } }
