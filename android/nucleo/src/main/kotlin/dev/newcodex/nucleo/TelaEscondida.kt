package dev.newcodex.nucleo

import java.io.File
import java.util.concurrent.TimeUnit
import java.util.concurrent.atomic.AtomicReference
import kotlinx.coroutines.*
import kotlinx.coroutines.channels.Channel
import kotlinx.serialization.json.*

/**
 * O `adb` do Linux do app falando com o próprio celular, pela Depuração por Wi-Fi que a pessoa ligou e pareou. Serve só para abrir a tela escondida, com a classe `SegundaTela`
 * do ajudante: nenhum outro comando sai daqui, e o agente não tem ferramenta que chegue a ele.
 *
 * A chave do pareamento e o soquete do servidor moram em `casa`, que os comandos do agente não enxergam. O servidor do adb nasce e morre com cada uso: sem tela aberta, não há conexão.
 */
class Depuracao(private val ambiente: Ambiente, private val casa: File) {
    private fun cita(t: String) = "'" + t.replace("'", "'\\''") + "'"
    /** Um nome só. No Android `/data/user/0` é um atalho para `/data/data`: montar a pasta por um e dar o outro ao adb o faz abortar, sem achar onde guardar a chave. */
    private fun lugar(): File { casa.mkdirs(); return casa.canonicalFile }
    private fun comeco(c: File) = "export HOME=${cita(c.path)} TMPDIR=${cita(c.path)} ADB_SERVER_SOCKET=${cita("localfilesystem:${c.path}/s")} ADB_MDNS=0; "
    /** O que o adb disse de útil: sem as linhas de andamento nem as do proot, que só contam que ele caiu. */
    private fun motivo(t: String) = t.lines().map { it.trim() }.filter { l -> l.isNotEmpty() && listOf("*", "proot info", "Aborted", "error: protocol fault", "adb server killed").none(l::startsWith) }.map { if ("adb     : " in it) it.substringAfter("adb     : ").substringAfter(' ') else it }.distinct().takeLast(2).joinToString(" ").take(300)
    val pareada get() = casa.resolve(".pareada").isFile
    fun esquece() { casa.apagaTudo() }

    /** Devolve null se deu certo, ou o que o adb disse. */
    suspend fun pareia(porta: Int, codigo: String): String? = withContext(Dispatchers.IO) { require(porta in 1..65535 && codigo.length == 6 && codigo.all { it in '0'..'9' }) { "the code has six digits" }
        val c = lugar(); val x = Comando(ambiente, comeco(c) + "rm -f adb.*.log; adb pair 127.0.0.1:$porta $codigo || cat adb.*.log 2>/dev/null; adb kill-server", c); if (!x.espera(20_000)) x.para("timed out"); val t = limpa(x.tudo())
        if ("Successfully paired" in t) { casa.resolve(".pareada").writeText(""); null } else motivo(t).ifEmpty { "the phone did not answer" } }

    /** Uma tela escondida, aberta no primeiro uso. `porta`: a da Depuração por Wi-Fi agora, que muda a cada vez que ela liga; null, não foi achada. */
    fun tela(porta: suspend () -> Int?, medidas: () -> Triple<Int, Int, Int>, componente: (String) -> String): SegundoPlano = object : SegundoPlano {
        private val viva = AtomicReference<Ligada?>(null)
        private inner class Ligada(p: Int, m: Triple<Int, Int, Int>) { val ditos = Channel<JsonObject>(Channel.UNLIMITED); @Volatile var fim: String? = null; var display = 0
            val adb = "adb -s 127.0.0.1:$p"; val la = "CLASSPATH=\$(pm path dev.newcodex.maos | head -n 1 | cut -d: -f2-) exec app_process / dev.newcodex.maos.SegundaTela ${m.first} ${m.second} ${m.third}"
            val c = lugar()
            val f = Falante(ambiente, comeco(c) + "adb connect 127.0.0.1:$p >&2; exec $adb shell -T ${cita(la)}", c, { l -> runCatching { Json.parseToJsonElement(l) as? JsonObject }.getOrNull()?.let { ditos.trySend(it) } }) { fim = it; ditos.close() }
            suspend fun ouve(ms: Long): JsonObject = (withTimeoutOrNull(ms) { ditos.receiveCatching().getOrNull() } ?: throw IllegalArgumentException("the background screen stopped answering${fim?.let { " ($it)" }.orEmpty()}. The user checks it in Settings, Phone control, Background screen; meanwhile use side or here.")).also { o -> o.texto("erro")?.let { throw IllegalArgumentException("the background screen failed: ${it.take(300)}") } }
            suspend fun manda(ms: Long, vararg p: Pair<String, String>): JsonObject { while (ditos.tryReceive().isSuccess) { /* sobra de um pedido que demorou */ }; withContext(Dispatchers.IO) { f.escreve(JsonObject(p.associate { (k, v) -> k to JsonPrimitive(v) })) }; return ouve(ms) } }
        override suspend fun abre(pacote: String): Int { require(pareada) { "the background screen is not set up. The user does it in Settings, Phone control, Background screen; meanwhile use side or here." }
            val x = viva.get()?.takeIf { it.fim == null } ?: run { val p = porta() ?: throw IllegalArgumentException("Wireless debugging is off on the phone, and the background screen needs it. Ask the user to turn it on, or use side or here.")
                withContext(Dispatchers.IO) { Ligada(p, medidas()) }.also { n -> viva.set(n); try { n.display = n.ouve(30_000).inteiro("display") ?: throw IllegalArgumentException("the background screen did not open") } catch (e: Exception) { withContext(NonCancellable) { fecha() }; throw e } } }
            x.manda(15_000, "op" to "abre", "componente" to componente(pacote)); return x.display }
        override suspend fun volta() { (viva.get() ?: throw IllegalArgumentException("the background screen is closed")).manda(8_000, "op" to "volta") }
        override suspend fun fecha() { viva.getAndSet(null)?.let { withContext(Dispatchers.IO) { it.f.fecha() } } }
    }
}
