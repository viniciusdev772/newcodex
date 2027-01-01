package dev.newcodex.nucleo

import java.io.File
import java.util.concurrent.TimeUnit
import kotlinx.coroutines.*

/** Onde os comandos rodam: o shell do Android ou um Linux (Linux.kt). */
interface Ambiente {
    /** O programa e os argumentos que rodam `comando` em `pasta`. */
    /** `mais`: outras pastas que o comando precisa enxergar, no mesmo endereço. */
    fun programa(comando: String, pasta: File, mais: List<File> = emptyList()): List<String>
    fun variaveis(): Map<String, String> = emptyMap()
    /** O que o modelo precisa saber de lá. */
    fun paraModelo(): String
    /** Onde a oficina (Oficina.kt) mora, e que nome isso tem para os comandos. null: aqui não há como ter o Node. */
    fun oficina(): Pair<File, String>? = null
    /** Uma pasta de rascunho nova: onde ela está para o app e que nome tem para os comandos. */
    fun rascunho(): Pair<File, String> = java.nio.file.Files.createTempDirectory("newcodex-").toFile().let { it to it.path }
    /** O que roda numa aba do terminal da pessoa: o comando, se houver, e depois um shell. O Ctrl+C encerra o comando, e não a aba. */
    fun noTerminal(comando: String?, pasta: File, claro: Boolean = false): List<String> = programa("export TERM=xterm-256color COLORTERM=truecolor COLORFGBG='${if (claro) "0;15" else "15;0"}'\n[ ! -r $DO_TERMINAL ] || . $DO_TERMINAL\n" + (if (comando == null) "" else "trap : INT\n$comando\ntrap - INT\n") + "[ ! -x /bin/bash ] || exec /bin/bash -l\nexec sh -l", pasta)
}
internal const val DO_TERMINAL = "/etc/profile.d/newcodex-terminal.sh"

object DoAndroid : Ambiente {
    val sh = listOf("/system/bin/sh", "/bin/sh").first { File(it).exists() }
    override fun programa(comando: String, pasta: File, mais: List<File>) = listOf(sh, "-c", comando)
    override fun paraModelo() = "# Shell\nCommands run with Android's own sh. Only the system's tools exist (toybox: ls, grep, sed, find, tar...): no node, python, compiler, package manager or git program; for Git use the git tools. When the work needs more, tell the user they can turn on the Linux environment in the app's menu."
}

/** Espera pelo relógio de verdade: com o celular dormindo, `delay` para de contar, e uma hora viraria várias. */
suspend fun esperaAte(quando: Long) { while (true) { val falta = quando - System.currentTimeMillis(); if (falta <= 0) return; kotlinx.coroutines.delay(minOf(falta, 30_000)) } }

/** Um comando rodando. Não depende de corrotina: um servidor continua depois do pedido que o abriu. */
class Comando(ambiente: Ambiente, val texto: String, pasta: File, entrada: Boolean = false, mais: List<File> = emptyList(), private val aoSair: (String) -> Unit = {}) {
    companion object {
        private const val GUARDADO = 4_000_000
        private val setsid = listOf("/system/bin/setsid", "/usr/bin/setsid", "/bin/setsid").firstOrNull { File(it).exists() }
        internal val agrupa get() = setsid != null
        /** Num grupo próprio, e com o número dele na primeira linha: assim dá para matar os filhos junto. */
        internal fun emGrupo(programa: List<String>) = if (setsid != null) listOf(setsid, DoAndroid.sh, "-c", "echo $$; exec \"$0\" \"$@\"") + programa else programa
        internal fun mata(grupo: String?) { grupo?.toIntOrNull()?.let { g -> runCatching { ProcessBuilder(DoAndroid.sh, "-c", "kill -9 -$g").redirectErrorStream(true).start().waitFor(2, TimeUnit.SECONDS) } } }
    }
    val inicio = System.currentTimeMillis()
    private val saida = StringBuilder()
    @Volatile private var ultima = 0L
    @Volatile private var grupo: String? = null
    private var tirados = 0L
    @Volatile var motivo: String? = null; private set
    private val p: Process = abrePrograma(ProcessBuilder(emGrupo(ambiente.programa(texto, pasta, mais)))
        .directory(pasta).redirectErrorStream(true).apply { if (!entrada) redirectInput(File("/dev/null")); environment().putAll(ambiente.variaveis()) })
    private val trinco = java.util.concurrent.locks.ReentrantLock(); private val mudou = trinco.newCondition()
    private fun conta(quanto: Int) { trinco.lock(); try { contador += quanto; mudou.signalAll() } finally { trinco.unlock() } }
    private var contador = 0L
    private val acabou = java.util.concurrent.CountDownLatch(1)
    init { Thread(null, { runCatching { p.waitFor() }; acabou.countDown(); conta(0) }, "fim", 65_536).apply { isDaemon = true; start() } }
    private val leitor = Thread {
        try {
            val r = p.inputStream.bufferedReader()
            if (setsid != null) grupo = r.readLine()
            val pedaco = CharArray(8192)
            while (true) {
                val n = r.read(pedaco); if (n < 0) break
                val novo = String(pedaco, 0, n)
                synchronized(saida) { saida.append(novo); if (saida.length > GUARDADO) { tirados += saida.length - GUARDADO / 2; saida.delete(0, saida.length - GUARDADO / 2) } } // guarda o fim
                ultima = System.currentTimeMillis()
                aoSair(novo)
                conta(1)
            }
        } catch (_: java.io.IOException) { /* fechado por nós */ }
    }.apply { isDaemon = true; start() }

    val vivo get() = p.isAlive
    fun tudo(): String = synchronized(saida) { saida.toString() }
    /** O que saiu desde `de` caracteres, e até onde foi agora. Uma saída enorme perde o começo: mostra o que há. */
    fun desde(de: Long): Pair<String, Long> = synchronized(saida) { saida.substring((de - tirados).coerceIn(0, saida.length.toLong()).toInt()) to tirados + saida.length }
    /** Só o medido: um programa que espera alguém digitar fica assim, e quem decide o que é isso é o modelo. */
    fun silencio(): String = ((System.currentTimeMillis() - if (ultima == 0L) inicio else ultima) / 1000).let { s -> if (s < 10) "" else ", ${if (ultima == 0L) "no output yet, started" else "last output"} ${s}s ago" }
    fun escreve(t: String) { runCatching { p.outputStream.write(t.encodeToByteArray()); p.outputStream.flush() } }
    fun fechaEntrada() { runCatching { p.outputStream.close() } }

    /** Dorme até sair algo depois de `visto`, ou até o programa acabar. Ninguém precisa olhar de tempos em tempos: um servidor quieto não gasta nada. */
    fun aguarda(visto: Long): Long { trinco.lock(); try { while (contador == visto && acabou.count > 0) mudou.await(); return contador } finally { trinco.unlock() } }
    /** Espera acabar; false se o tempo passou antes. */
    fun espera(ms: Long): Boolean = acabou.await(ms, TimeUnit.MILLISECONDS).also { if (it) leitor.join(500) } // o que ficou em segundo plano segura a saída para sempre
    fun para(porque: String) {
        if (motivo == null && vivo) motivo = porque
        mata(grupo)
        p.destroyForcibly()
    }
    val fim: String? get() = if (vivo) null else motivo ?: "exit code ${p.exitValue()}"
}

/** Os comandos que ficaram rodando: servidor, build demorado, ou o que passou do prazo. */
class Processos {
    class Ligado(val id: String, val c: Comando) { internal var lido = 0L; internal var contado = false }
    private val todos = java.util.concurrent.CopyOnWriteArrayList<Ligado>()
    val rodando get() = todos.filter { it.c.vivo }
    val cheio get() = rodando.size >= 8

    fun poe(c: Comando, porque: String): String {
        val l = Ligado("c${todos.size + 1}", c).also { it.lido = c.desde(0).second; todos += it }
        return "[$porque in the background as ${l.id}. To wait for it, call the tool background_command with {\"id\":\"${l.id}\",\"wait_s\":600}; it also reads its output or stops it. Do not start it again. You are told when it ends.]"
    }
    fun le(id: String, esperaS: Int, para: Boolean): Pair<String, String> {
        val l = todos.firstOrNull { it.id == id } ?: throw IllegalArgumentException("no background command \"$id\". ${resumo().ifEmpty { "None is running." }}")
        if (para) l.c.para("stopped by you")
        if (para || esperaS > 0) l.c.espera(if (para) 3000 else esperaS.coerceAtMost(28_800) * 1000L)
        val (novo, ate) = l.c.desde(l.lido); l.lido = ate
        val fim = l.c.fim; if (fim != null) l.contado = true
        return novo to "[$id: ${fim ?: "still running, ${(System.currentTimeMillis() - l.c.inicio) / 1000}s so far${l.c.silencio()}"}]"
    }
    /** O que terminou e o modelo ainda não sabe. Sem a saída: numa mensagem do harness, o que um programa imprime ganharia peso de instrução. */
    fun novidades(): String = todos.filter { !it.c.vivo && !it.contado }.onEach { it.contado = true }.joinToString("\n\n") { "Background command ${it.id} (${linha(it)}) ended: ${it.c.fim}. Read its output with background_command if you need it." }
    fun resumo() = rodando.joinToString("\n") { "${it.id} (running): ${linha(it)}" }
    fun paraTudo() = rodando.forEach { it.contado = true; it.c.para("stopped with the conversation") }
    private fun linha(l: Ligado) = l.c.texto.split(' ', '\n', '\t').filter { it.isNotEmpty() }.joinToString(" ").take(200)
}
