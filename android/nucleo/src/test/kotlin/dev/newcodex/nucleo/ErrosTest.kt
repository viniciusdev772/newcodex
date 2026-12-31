package dev.newcodex.nucleo

import java.io.IOException
import java.nio.file.Files
import kotlinx.serialization.json.*
import org.junit.Assert.*
import org.junit.Test

/** A tela reconhece o erro pela chave; o modelo continua lendo a mesma frase em inglês, e os `catch` o mesmo tipo. */
class ErrosTest {
    private fun dito(e: Throwable) = (e as ErroDito).let { it.chave to it.args }

    @Test fun `a chave vai junto e a mensagem e o tipo ficam`() {
        val pasta = Files.createTempDirectory("erros").toFile()
        val nome = assertThrows(IOException::class.java) { Explorador(pasta.resolve("lixeira")).cria(pasta, "..", false) }
        assertEquals("invalid name", nome.message); assertEquals("nome_ruim" to emptyList<String>(), dito(nome))
        val git = assertThrows(IllegalArgumentException::class.java) { Repositorio(pasta) { null }.muda(JsonObject(mapOf("action" to JsonPrimitive("push")))) }
        assertEquals("this project is not a Git repository; git_write with action init creates one", git.message); assertEquals("sem_git", dito(git).first)
        val trava = assertThrows(IllegalArgumentException::class.java) { Regras.le(buildJsonObject { put("type", "tool"); putJsonArray("names") { add("nada") } }) }
        assertEquals("no tool named nada", trava.message); assertEquals("sem_ferramenta" to listOf("nada"), dito(trava))
        pasta.apagaTudo()
    }

    @Test fun `o que deu certo no Git tambem e dito por chave`() {
        val pasta = Files.createTempDirectory("erros").toFile()
        val avisos = ArrayList<String>()
        assertEquals("Repository created, on branch main.", Repositorio(pasta) { null }.muda(JsonObject(mapOf("action" to JsonPrimitive("init")))) { chave, _ -> avisos += chave })
        assertEquals(listOf("git_criado"), avisos)
        pasta.apagaTudo()
    }
}
