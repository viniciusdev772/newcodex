package dev.newcodex.nucleo

import java.io.File
import java.util.Collections
import java.util.WeakHashMap
import kotlinx.coroutines.CancellationException
import kotlinx.serialization.json.*

/**
 * Os erros do app durante o uso, guardados no aparelho para alguém corrigir depois. O mesmo erro no mesmo lugar é um registro só, com quantas
 * vezes aconteceu. Nada sai daqui sozinho: quem envia é a pessoa. `segredos`: valores exatos (logins, tokens) que não podem ficar escritos.
 */
class Falhas(private val arquivo: File, private val versao: String, private val segredos: () -> Collection<String> = { emptyList() }, private val agora: () -> Long = System::currentTimeMillis) {
    /** FECHOU: derrubou o app. TRAVOU: o Android o encerrou por não responder. APARECEU: um erro que o app não sabe explicar. PREVISTO: rede, limite, login e outros que ele explica. */
    enum class Tipo { FECHOU, TRAVOU, APARECEU, PREVISTO }
    class Falha(val id: String, val tipo: Tipo, val erro: String, val mensagem: String, val pilha: String, val onde: String, val versao: String, val primeira: Long, val ultima: Long, val vezes: Int) {
        internal fun outraVez(quando: Long, dito: String) = Falha(id, tipo, erro, dito, pilha, onde, versao, primeira, maxOf(ultima, quando), vezes + 1)
        internal fun json() = buildJsonObject { put("id", id); put("tipo", tipo.name); put("erro", erro); put("mensagem", mensagem); put("pilha", pilha); put("onde", onde); put("versao", versao); put("primeira", primeira); put("ultima", ultima); put("vezes", vezes) }
    }

    /** A tela redesenha e pede a mesma frase de novo: a mesma exceção só conta uma vez. */
    private val vistas = Collections.newSetFromMap(WeakHashMap<Throwable, Boolean>())
    private var lidas: LinkedHashMap<String, Falha>? = null
    private fun todas(): LinkedHashMap<String, Falha> = lidas ?: LinkedHashMap<String, Falha>().also { m ->
        // Um registro que não se lê é pulado: um arquivo estragado não pode impedir de anotar o próximo erro.
        runCatching { Json.parseToJsonElement(arquivo.readText()).jsonArray }.getOrNull()?.forEach { e -> runCatching { de(e.jsonObject) }.getOrNull()?.let { m[it.id] = it } }
        lidas = m
    }
    private fun de(o: JsonObject): Falha {
        fun t(k: String) = o.getValue(k).jsonPrimitive.content
        return Falha(t("id"), Tipo.valueOf(t("tipo")), t("erro"), t("mensagem"), t("pilha"), t("onde"), t("versao"), t("primeira").toLong(), t("ultima").toLong(), t("vezes").toInt())
    }
    private fun grava() {
        arquivo.parentFile?.mkdirs(); val novo = arquivo.resolveSibling(arquivo.name + ".novo")
        novo.writeText(JsonArray(todas().values.map { it.json() }).toString()); if (!novo.renameTo(arquivo)) { arquivo.writeText(novo.readText()); novo.delete() } // nunca pela metade
    }

    /** Devolve se anotou. Usa o disco. */
    @Synchronized fun guarda(e: Throwable, tipo: Tipo, onde: String = ""): Boolean {
        if (e is CancellationException || !vistas.add(e)) return false
        val causas = generateSequence(e) { it.cause }.take(8).toList(); val raiz = causas.last()
        val lugar = raiz.stackTrace.take(4).joinToString("|") { "${it.className}.${it.methodName}" }
        return anota(tipo, e.javaClass.name, e.message.orEmpty(), e.stackTraceToString(), onde, causas.joinToString("|") { it.javaClass.name } + "|" + lugar, agora())
    }
    /** O que só se sabe depois, pelo Android: não há exceção, só o que ele guardou. */
    @Synchronized fun guarda(tipo: Tipo, erro: String, mensagem: String, pilha: String, quando: Long): Boolean =
        anota(tipo, erro, mensagem, pilha, "", erro + "|" + pilha.lineSequence().map(String::trim).filter { it.startsWith("at ") }.take(4).joinToString("|"), quando)

    private fun anota(tipo: Tipo, erro: String, mensagem: String, pilha: String, onde: String, chave: String, quando: Long): Boolean {
        val m = todas(); val id = Integer.toHexString("$tipo|$versao|$chave".hashCode()); val dito = esconde(mensagem).take(2000)
        val f = m.remove(id)?.outraVez(quando, dito) ?: Falha(id, tipo, erro, dito, esconde(pilha).take(16_000), onde, versao, quando, quando, 1)
        m[id] = f
        // Cheio, sai primeiro o que o app já sabe explicar, e depois o mais antigo.
        while (m.size > MAXIMO) m.remove((m.values.firstOrNull { it.tipo == Tipo.PREVISTO } ?: m.values.first()).id)
        grava(); return true
    }
    private fun esconde(t: String) = segredos().filter { it.length >= 8 }.sortedByDescending { it.length }.fold(t) { x, s -> x.replace(s, "<SECRET>") }

    /** O que pede conserto primeiro; em cada grupo, o mais recente. */
    @Synchronized fun lista(): List<Falha> = todas().values.sortedWith(compareBy<Falha> { it.tipo }.thenByDescending { it.ultima })
    @Synchronized fun apaga(ids: Collection<String>) { ids.forEach { todas().remove(it) }; grava() }

    companion object {
        const val MAXIMO = 200
        /** O que se entrega a quem vai corrigir. Em inglês, como tudo o que um modelo pode ler. */
        fun relatorio(l: List<Falha>, aparelho: String): String = buildString {
            append("# NewCodex for Android: ${l.size} recorded errors\n\n$aparelho\n")
            for (f in l) {
                append("\n## ${NOMES.getValue(f.tipo)}: ${f.erro}\n\n- App version: ${f.versao}\n- Times: ${f.vezes}\n- First: ${java.time.Instant.ofEpochMilli(f.primeira)}\n- Last: ${java.time.Instant.ofEpochMilli(f.ultima)}\n")
                if (f.onde.isNotEmpty()) append("- Thread: ${f.onde}\n")
                val cerca = "`".repeat(maxOf(3, (Regex("`+").findAll(f.mensagem + "\n" + f.pilha).maxOfOrNull { it.value.length } ?: 0) + 1))
                append("\n$cerca\n${f.mensagem}\n\n${f.pilha.trimEnd()}\n$cerca\n")
            }
        }
        private val NOMES = mapOf(Tipo.FECHOU to "Crash", Tipo.TRAVOU to "Not responding", Tipo.APARECEU to "Unexpected error", Tipo.PREVISTO to "Expected error")
    }
}
