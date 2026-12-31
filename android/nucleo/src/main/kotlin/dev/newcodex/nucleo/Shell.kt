package dev.newcodex.nucleo

import java.io.File
import java.util.concurrent.TimeUnit
import kotlinx.coroutines.*

object Shell {
    private const val GUARDADO = 10_000_000
    private val sh = listOf("/system/bin/sh", "/bin/sh").first { File(it).exists() }
    private val setsid = listOf("/system/bin/setsid", "/usr/bin/setsid", "/bin/setsid").firstOrNull { File(it).exists() }

    /** Roda e devolve a saída com o código. Cancelar a corrotina mata o comando e o que ele abriu. */
    suspend fun roda(comando: String, pasta: File, segundos: Int = 120, aoSair: (String) -> Unit = {}): String = withContext(Dispatchers.IO) {
        // Num grupo próprio, e com o número dele na primeira linha: assim dá para matar os filhos junto.
        val args = if (setsid != null) listOf(setsid, sh, "-c", "echo $$; exec \"$0\" -c \"$1\"", sh, comando) else listOf(sh, "-c", comando)
        val p = ProcessBuilder(args).directory(pasta).redirectErrorStream(true).redirectInput(File("/dev/null")).start()
        val texto = StringBuilder()
        var grupo: String? = null
        val leitor = Thread {
            try {
                val r = p.inputStream.bufferedReader()
                if (setsid != null) grupo = r.readLine()
                val pedaco = CharArray(8192)
                while (true) {
                    val n = r.read(pedaco)
                    if (n < 0) break
                    val novo = String(pedaco, 0, n)
                    synchronized(texto) { texto.append(novo); if (texto.length > GUARDADO) texto.delete(0, texto.length - GUARDADO / 2) } // guarda o fim
                    aoSair(novo)
                }
            } catch (_: java.io.IOException) { /* fechado por nós */ }
        }.apply { isDaemon = true; start() }
        val mata = {
            grupo?.toIntOrNull()?.let { ProcessBuilder(sh, "-c", "kill -9 -$it").redirectErrorStream(true).start().waitFor(2, TimeUnit.SECONDS) }
            p.destroyForcibly()
        }
        val prazo = segundos.coerceIn(1, 3600)
        val acabou = try { runInterruptible { p.waitFor(prazo.toLong(), TimeUnit.SECONDS) } } catch (e: CancellationException) { mata(); throw e }
        if (!acabou) mata()
        leitor.join(500) // o que ficou em segundo plano segura a saída para sempre: não dá para esperar por ele
        "${synchronized(texto) { texto.toString() }}\n[${if (acabou) "exit code ${p.exitValue()}" else "timed out after ${prazo}s, process killed"}]"
    }
}
