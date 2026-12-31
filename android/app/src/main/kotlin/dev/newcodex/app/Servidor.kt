package dev.newcodex.app

import androidx.compose.runtime.getValue
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.setValue
import dev.newcodex.nucleo.Comando
import dev.newcodex.nucleo.Locais
import dev.newcodex.nucleo.limpa
import java.io.File

/** O servidor de desenvolvimento do projeto, ligado pela pessoa. Um por projeto; continua com a tela fechada, até ela parar. */
class ServidorLocal(private val app: App, private val raiz: File, /** A saída também vai para cá, onde o agente pode ler. */ val registro: File) {
    var jeito by mutableStateOf<Locais.Jeito?>(null); private set
    var rodando by mutableStateOf(false); private set
    /** Como terminou. null: não terminou, ou foi a pessoa que parou. */
    var fim by mutableStateOf<String?>(null); private set
    /** O fim da saída, para mostrar. */
    var saida by mutableStateOf(""); private set
    @Volatile private var atual: Comando? = null
    fun tudo() = atual?.takeIf { it.vivo }?.tudo().orEmpty()

    fun inicia(j: Locais.Jeito) {
        val velho = atual; atual = null; jeito = j; rodando = true; fim = null; saida = ""
        Trabalho.liga(app)
        Thread {
            velho?.let { it.para("restarted"); it.espera(3000) }
            try {
                registro.parentFile?.mkdirs(); val log = registro.outputStream().bufferedWriter(); var escrito = 0
                // BROWSER=none: vários abririam um navegador que aqui não existe.
                val c = Comando(app.ambiente, "export BROWSER=none; ${j.linha}", raiz) { p -> if (escrito < 2_000_000) { val t = limpa(p); escrito += t.length; runCatching { log.write(t); log.flush() } } }
                atual = c
                var visto = ""; var conta = 0L
                while (true) { conta = c.aguarda(conta); Thread.sleep(if (app.aVista) 200 else 2000); val acabou = c.espera(0); if (atual !== c) break; val t = c.tudo().takeLast(24_000); if (t != visto || acabou) { visto = t; val limpo = limpa(t).takeLast(12_000); app.naTela { if (atual === c) { saida = limpo; if (acabou) { rodando = false; fim = c.fim.takeIf { c.motivo == null }; Trabalho.confere() } } } }; if (acabou) break }
                runCatching { log.close() }
            } catch (e: Exception) { app.naTela { rodando = false; fim = e.message ?: e.toString(); Trabalho.confere() } }
        }.apply { isDaemon = true }.start()
    }
    fun para() { val c = atual ?: return; Thread { c.para("stopped by the user") }.start() }
}
