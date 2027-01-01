package dev.newcodex.nucleo

import java.io.File
import java.time.Instant
import java.time.LocalDate
import java.time.LocalTime
import java.time.ZoneId
import kotlinx.serialization.json.*

/**
 * /schedule: pedidos para depois. Quem acorda o celular na hora é o Android (Despertador.kt, no app); aqui ficam o horário que a pessoa digita, a lista no
 * disco e quando cada um roda de novo. O horário é src/agente/horario.mjs: as primeiras palavras, nunca algo procurado dentro do pedido.
 */
class Agenda(private val arquivo: File) {
    enum class Tipo { EM, UMA, CADA, DIA }
    /** `ms`: o intervalo de CADA. `hora`: a de DIA, em minutos do dia. `projeto` e `conversa`: onde o pedido roda. */
    data class Item(val id: String, val projeto: String, val conversa: String, val texto: String, val tipo: Tipo, val quando: Long, val ms: Long = 0, val hora: Int = 0)
    class Quando(val tipo: Tipo, val quando: Long, val ms: Long, val hora: Int, val resto: String)
    /** Não deu para ler o horário. `motivo`: "quando", "data", "passou", "curto" ou "longo"; a tela tem a frase de cada um. */
    class NaoLi(val motivo: String, val trecho: String) : IllegalArgumentException("$motivo: $trecho")

    companion object {
        const val MINIMO = 5 * 60_000L; private const val MAXIMO = 30 * 86_400_000L
        private val DURACAO = Regex("(?:(\\d{1,3})d|(\\d{1,3})h(?:(\\d{1,2})(?:m|min)?)?|(\\d{1,4})(?:m|min))", RegexOption.IGNORE_CASE)
        private val HORA = Regex("(\\d{1,2})(?::(\\d{2})|h(\\d{2})?)?(am|pm)?", RegexOption.IGNORE_CASE)
        private val ISO = Regex("(\\d{4})-(\\d{1,2})-(\\d{1,2})"); private val CURTA = Regex("(\\d{1,2})/(\\d{1,2})(?:/(\\d{4}))?")
        private val AMANHA = setOf("tomorrow", "amanhã", "amanha", "mañana", "manana")

        private fun primeira(t: String): Pair<String, String> { val x = t.trimStart(); val i = x.indexOfFirst { it.isWhitespace() }; return if (i < 0) x to "" else x.take(i) to x.drop(i).trimStart() }
        private fun n(s: String) = s.toLongOrNull() ?: 0L
        private fun duracao(t: String): Long? = DURACAO.matchEntire(t)?.destructured?.let { (d, h, hm, m) -> (n(d) * 1440 + n(h) * 60 + n(hm) + n(m)) * 60_000 }?.takeIf { it > 0 }
        /** Em minutos do dia. "18" sozinho pode ser parte do pedido. */
        private fun hora(t: String): Int? { val x = HORA.matchEntire(t) ?: return null; if (x.value == x.groupValues[1]) return null
            val (_, hh, m1, m2, ap) = x.groupValues; val m = (m1.ifEmpty { m2 }).ifEmpty { "0" }.toInt(); var h = hh.toInt()
            if (ap.isNotEmpty()) { if (h !in 1..12) return null; h = h % 12 + if (ap.equals("pm", true)) 12 else 0 }
            return if (h < 24 && m < 60) h * 60 + m else null }
        private fun em(dia: LocalDate, minutos: Int, z: ZoneId) = dia.atTime(LocalTime.of(minutos / 60, minutos % 60)).atZone(z).toInstant().toEpochMilli()
        /** O próximo dia, depois de `agora`, em que o relógio marca esta hora. Pelo calendário: num dia de mudança de horário, continua a mesma hora. */
        fun proxima(minutos: Int, agora: Long, z: ZoneId = ZoneId.systemDefault()): Long { val hoje = Instant.ofEpochMilli(agora).atZone(z).toLocalDate(); return em(hoje, minutos, z).takeIf { it > agora } ?: em(hoje.plusDays(1), minutos, z) }

        /** "in 30m", "18:30", "29/12 18:30" (em inglês, "12/29"), "amanhã 9h", "every 1h" ou "every day 9h", e o pedido. */
        fun le(texto: String, agora: Long, ingles: Boolean, z: ZoneId = ZoneId.systemDefault()): Quando {
            val (a, resto) = primeira(texto); if (a.isEmpty()) throw NaoLi("quando", "")
            if (a.lowercase() in setOf("in", "em", "en")) { val (t, r) = primeira(resto); val ms = duracao(t) ?: throw NaoLi("quando", "$a $t"); if (ms > MAXIMO) throw NaoLi("longo", t); return Quando(Tipo.EM, agora + ms, ms, 0, r) }
            if (a.lowercase() in setOf("every", "cada")) {
                val (t, r) = primeira(resto)
                if (t.lowercase() in setOf("day", "dia", "día")) { val (t2, r2) = primeira(r); val h = hora(t2) ?: throw NaoLi("quando", "$a $t $t2"); return Quando(Tipo.DIA, proxima(h, agora, z), 0, h, r2) }
                val ms = duracao(t) ?: throw NaoLi("quando", "$a $t"); if (ms < MINIMO) throw NaoLi("curto", t); if (ms > MAXIMO) throw NaoLi("longo", t)
                return Quando(Tipo.CADA, agora + ms, ms, 0, r)
            }
            val hoje = Instant.ofEpochMilli(agora).atZone(z).toLocalDate()
            val iso = ISO.matchEntire(a); val curta = CURTA.matchEntire(a)
            if (a.lowercase() in AMANHA || iso != null || curta != null) {
                val (t, r) = primeira(resto); val h = hora(t) ?: throw NaoLi("quando", "$a $t")
                fun dia(ano: Int, m: Int, d: Int) = runCatching { LocalDate.of(ano, m, d) }.getOrNull()
                val quando = if (iso != null) iso.destructured.let { (y, m, d) -> dia(y.toInt(), m.toInt(), d.toInt()) }?.let { em(it, h, z) } else if (curta != null) curta.destructured.let { (x, y, ano) -> val (d, m) = (if (ingles) y to x else x to y).let { it.first.toInt() to it.second.toInt() }
                    // Sem o ano, é o próximo que existir: 29/2 pode estar a alguns anos.
                    if (ano.isNotEmpty()) dia(ano.toInt(), m, d)?.let { em(it, h, z) } else (0..8).firstNotNullOfOrNull { i -> dia(hoje.year + i, m, d)?.let { em(it, h, z) }?.takeIf { it > agora } } } else em(hoje.plusDays(1), h, z)
                if (quando == null) throw NaoLi("data", a); if (quando <= agora) throw NaoLi("passou", "$a $t")
                return Quando(Tipo.UMA, quando, 0, 0, r)
            }
            val h = hora(a) ?: throw NaoLi("quando", a)
            return Quando(Tipo.UMA, proxima(h, agora, z), 0, 0, resto)
        }
    }

    private var itens: List<Item> = runCatching { Json.parseToJsonElement(arquivo.readText()).jsonArray.map { it.jsonObject }.map { Item(it.texto("id")!!, it.texto("projeto")!!, it.texto("conversa")!!, it.texto("texto")!!, Tipo.valueOf(it.texto("tipo")!!), it["quando"]!!.jsonPrimitive.long, it["ms"]!!.jsonPrimitive.long, it.inteiro("hora") ?: 0) } }.getOrDefault(emptyList())
    @Synchronized fun lista() = itens.sortedBy { it.quando }
    @Synchronized private fun muda(novos: List<Item>) {
        itens = novos; arquivo.parentFile.mkdirs(); val tmp = File(arquivo.path + ".tmp")
        tmp.writeText(buildJsonArray { for (x in novos) addJsonObject { put("id", x.id); put("projeto", x.projeto); put("conversa", x.conversa); put("texto", x.texto); put("tipo", x.tipo.name); put("quando", x.quando); put("ms", x.ms); put("hora", x.hora) } }.toString())
        java.nio.file.Files.move(tmp.toPath(), arquivo.toPath(), java.nio.file.StandardCopyOption.REPLACE_EXISTING)
    }
    @Synchronized fun poe(x: Item) = muda(itens + x)
    @Synchronized fun tira(id: String) = muda(itens.filter { it.id != id })
    @Synchronized fun proximo(): Long? = itens.minOfOrNull { it.quando }
    /** Os que já chegaram. Um de uma vez só sai da lista; o que se repete vai para a próxima, e o atraso não se acumula: roda uma vez só. */
    @Synchronized fun vez(agora: Long): List<Item> {
        val l = itens.filter { it.quando <= agora }.sortedBy { it.quando }; if (l.isEmpty()) return l
        muda(itens.mapNotNull { x -> if (x.quando > agora) x else when (x.tipo) { Tipo.EM, Tipo.UMA -> null; Tipo.CADA -> x.copy(quando = agora + x.ms); Tipo.DIA -> x.copy(quando = proxima(x.hora, agora)) } })
        return l
    }
}
