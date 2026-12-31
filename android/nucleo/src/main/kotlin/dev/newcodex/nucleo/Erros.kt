package dev.newcodex.nucleo

import java.io.IOException

/** Algo que a pessoa lê. A tela o reconhece pela `chave` e o diz na língua dela; a mensagem continua em inglês, que é o que o modelo lê. */
interface ErroDito { val chave: String; val args: List<String> }

class FalhaDita(mensagem: String, override val chave: String, vararg com: Any?, causa: Throwable? = null) : IOException(mensagem, causa), ErroDito { override val args = com.map { "$it" } }

/** O mesmo para o que era IllegalArgumentException: quem apanhava continua apanhando. */
class PedidoRuim(mensagem: String, override val chave: String, vararg com: Any?) : IllegalArgumentException(mensagem), ErroDito { override val args = com.map { "$it" } }

/** A recusa de um servidor ou de um programa, sem deixar de ser a ErroApi que o laço trata. */
class ErroApiDito(tipo: ErroApi.Tipo, mensagem: String, override val chave: String, override val args: List<String> = emptyList(), codigo: String? = null, temporario: Boolean = false) : ErroApi(tipo, mensagem, codigo, temporario), ErroDito

/** Abre o programa; um que não abre é dito à pessoa, com o motivo do sistema. */
internal fun abrePrograma(b: ProcessBuilder): Process = try { b.start() } catch (e: IOException) { throw FalhaDita(e.message.orEmpty(), "programa", e.message, causa = e) }
