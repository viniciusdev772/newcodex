package dev.newcodex.app

import android.content.Context
import dev.newcodex.nucleo.*

/** A ação em poucas palavras: o verbo e o alvo. */
fun verbo(c: Context, nome: String): String = c.getString(when (nome) {
    "read_file" -> R.string.leu; "list_dir" -> R.string.listou; "find_files" -> R.string.achou; "search" -> R.string.buscou; "apply_patch", "edit_file" -> R.string.editou; "write_file" -> R.string.criou
    "git_read", "git_write" -> R.string.git; "github_api" -> R.string.github; "web_fetch" -> R.string.abriu; "check_page" -> R.string.testou
    "move_file" -> R.string.moveu; "copy_file" -> R.string.copiou; "delete_file" -> R.string.apagou; else -> R.string.rodou
})
fun alvo(nome: String, a: Args): String = when (nome) {
    "apply_patch" -> runCatching { Patch.le(a.texto("patch").orEmpty()).map { it.path }.distinct() }.getOrDefault(emptyList()).let { p -> p.firstOrNull().orEmpty().substringAfterLast('/') + if (p.size > 1) " +${p.size - 1}" else "" }
    "move_file", "copy_file" -> "${a.texto("from")} → ${a.texto("to")}"
    "find_files" -> a.texto("glob").orEmpty(); "search" -> a.texto("pattern").orEmpty(); "shell" -> a.texto("command").orEmpty()
    "git_read" -> listOfNotNull(a.texto("what"), a.texto("path")).joinToString(" ")
    "git_write" -> listOfNotNull(a.texto("action"), a.texto("name"), a.texto("message")).joinToString(" ")
    "github_api" -> "${a.texto("method")} ${a.texto("path")}"; "web_fetch" -> a.texto("url").orEmpty()
    else -> a.texto("path").orEmpty().ifEmpty { "." }
}.let(::limpa).replace('\n', ' ')

private fun contagem(nome: String, a: Args): Pair<Int, Int>? = when (nome) {
    "edit_file" -> Diferenca.conta(Diferenca.linhas(a.texto("old_text").orEmpty(), a.texto("new_text").orEmpty()))
    "write_file" -> (a.texto("content").orEmpty().trimEnd('\n').count { it == '\n' } + 1) to 0
    "apply_patch" -> runCatching { Patch.le(a.texto("patch").orEmpty()) }.getOrNull()?.let { ops -> ops.sumOf { o -> o.conteudo.size + o.partes.sumOf { p -> p.linhas.count { it.first == '+' } } } to ops.sumOf { o -> o.partes.sumOf { p -> p.linhas.count { it.first == '-' } } } }
    else -> null
}
fun medida(nome: String, a: Args): String = contagem(nome, a)?.let { (m, n) -> listOfNotNull("+$m".takeIf { m > 0 }, "−$n".takeIf { n > 0 }).joinToString(" ") }.orEmpty()

fun titulo(c: Context, a: Acao): String = c.getString(when (a.nome) { "shell" -> R.string.q_rodar; "delete_file" -> R.string.q_apagar; "read_file", "list_dir", "search", "find_files" -> R.string.q_ler; "git_write" -> R.string.q_git; "github_api" -> R.string.q_github; "web_fetch" -> R.string.q_web; "check_page" -> R.string.q_pagina; else -> R.string.q_editar })

/** Tudo o que vai acontecer, para ler antes de aprovar. Nada aqui é cortado em silêncio. */
fun frase(@Suppress("UNUSED_PARAMETER") c: Context, nome: String, a: Args): String = limpa(when (nome) {
    "shell" -> a.texto("command").orEmpty()
    "apply_patch" -> a.texto("patch").orEmpty().removePrefix("*** Begin Patch\n").removeSuffix("\n*** End Patch")
    "edit_file" -> "${a.texto("path")}\n" + Diferenca.linhas(a.texto("old_text").orEmpty(), a.texto("new_text").orEmpty()).joinToString("\n") { "${it.tipo} ${it.texto}" }
    "write_file" -> "${a.texto("path")}\n\n${a.texto("content")}"
    "git_write" -> listOfNotNull(a.texto("action"), a.texto("name"), a.texto("message"), (a["paths"] as? kotlinx.serialization.json.JsonArray)?.joinToString("\n") { textoDe(it) }).joinToString("\n")
    "github_api" -> "${a.texto("method")} ${a.texto("path")}\n${a.texto("body").orEmpty()}".trim()
    "check_page" -> "${a.texto("path")}\n${a.texto("script").orEmpty()}".trim()
    else -> alvo(nome, a)
}).replace(Regex("\\s{60,}")) { "\n… ${it.value.length} …\n" } // um vão enorme empurraria para fora da tela o que importa
