package dev.newcodex.app

import android.content.Context
import dev.newcodex.nucleo.*

/** A ação em poucas palavras: o verbo e o alvo. */
/** "background_command" acompanha um comando já aberto. */
fun verbo(c: Context, nome: String): String = c.getString(when (nome) {
    !in Dados.ferramentas -> R.string.usou
    "read_file" -> R.string.leu; "list_dir" -> R.string.listou; "find_files" -> R.string.achou; "search" -> R.string.buscou; "apply_patch", "edit_file" -> R.string.editou; "write_file" -> R.string.criou
    "git_read", "git_write" -> R.string.git; "github_api" -> R.string.github; "web_fetch" -> R.string.abriu; "remember" -> R.string.lembrou; "recall" -> R.string.consultou; "forget" -> R.string.esqueceu; "use_skill" -> R.string.usou_skill; "spawn_agents" -> R.string.delegou; "message_agent" -> R.string.disse_a; "wait_agents" -> R.string.esperou; "stop_agent" -> R.string.parou_agente; "ask_lead" -> R.string.perguntou_lider; "list_models" -> R.string.viu_modelos; "run_program" -> R.string.programou; "terminal" -> R.string.terminal; "search_sessions" -> R.string.procurou_conversas; "code" -> R.string.consultou_codigo; "rename_symbol" -> R.string.renomeou; "debug", "debug_control" -> R.string.depurou; "generate_image", "render_image" -> R.string.desenhou; "play_game" -> R.string.jogou; "ask_advisor" -> R.string.consultou_modelo; "talk_to_agent" -> R.string.disse_a; "list_mcp_resources", "read_mcp_resource" -> R.string.leu; "background_command" -> R.string.acompanhou; "check_page" -> R.string.testou; "music" -> R.string.mu_verbo
    "move_file" -> R.string.moveu; "copy_file" -> R.string.copiou; "use_phone", "use_app" -> R.string.cel_usou; "delete_file" -> R.string.apagou; else -> R.string.rodou
})
/** Uma ferramenta que só um agente de fora tem: o nome dela e o que veio, sem interpretar. */
private fun estranha(nome: String, a: Args) = nome + a.entries.joinToString("") { (k, v) -> "\n$k: ${if (v is kotlinx.serialization.json.JsonPrimitive) v.content else v}" }
private fun agentes(a: Args) = (a["agents"] as? kotlinx.serialization.json.JsonArray)?.mapNotNull { x -> (x as? kotlinx.serialization.json.JsonObject)?.let { (it.texto("name").orEmpty() + if (it.texto("role") == "implement") " ✎" + (it["files"] as? kotlinx.serialization.json.JsonArray)?.joinToString(", ", " ") { f -> textoDe(f) }.orEmpty() else "") to it.texto("task").orEmpty() } }.orEmpty()
fun alvo(nome: String, a: Args): String = when (nome) {
    !in Dados.ferramentas -> nome + a.values.firstOrNull { it is kotlinx.serialization.json.JsonPrimitive }?.let { " " + (it as kotlinx.serialization.json.JsonPrimitive).content }.orEmpty()
    "apply_patch" -> runCatching { Patch.le(a.texto("patch").orEmpty()).map { it.path }.distinct() }.getOrDefault(emptyList()).let { p -> p.firstOrNull().orEmpty().substringAfterLast('/') + if (p.size > 1) " +${p.size - 1}" else "" }
    "move_file", "copy_file" -> "${a.texto("from")} → ${a.texto("to")}"
    "run_program" -> a.texto("code").orEmpty(); "run_before" -> a.texto("command").orEmpty(); "debug" -> a.texto("command").orEmpty(); "debug_control" -> a.texto("action").orEmpty()
    "terminal" -> a.texto("command") ?: listOfNotNull(a.texto("id"), a.texto("text"), (a["keys"] as? kotlinx.serialization.json.JsonArray)?.joinToString("+") { textoDe(it) }).joinToString(" ")
    "search_sessions" -> a.texto("query") ?: a.texto("id").orEmpty(); "code", "rename_symbol" -> listOfNotNull(a.texto("symbol"), a.texto("new_name")).joinToString(" → ").ifEmpty { a.texto("path").orEmpty() }; "ask_advisor" -> a.texto("question").orEmpty(); "talk_to_agent" -> "${a.texto("agent")}: ${a.texto("message")}"
    "read_mcp_resource" -> a.texto("uri").orEmpty(); "list_mcp_resources" -> ""; "report_findings" -> ""; "play_game" -> a.texto("path") ?: a.texto("url").orEmpty()
    "find_files" -> a.texto("glob").orEmpty(); "search" -> a.texto("pattern").orEmpty(); "shell" -> a.texto("command").orEmpty()
    "remember", "recall", "forget", "use_skill" -> a.texto("name").orEmpty()
    "spawn_agents" -> agentes(a).joinToString(", ") { it.first }; "message_agent", "stop_agent" -> a.texto("name").orEmpty(); "wait_agents" -> (a["names"] as? kotlinx.serialization.json.JsonArray)?.joinToString(", ") { textoDe(it) }.orEmpty(); "ask_lead" -> a.texto("question").orEmpty(); "list_models" -> a.texto("query").orEmpty(); "background_command" -> a.texto("id").orEmpty()
    "git_read" -> listOfNotNull(a.texto("what"), a.texto("path")).joinToString(" ")
    "git_write" -> listOfNotNull(a.texto("action"), a.texto("name"), a.texto("message")).joinToString(" ")
    "github_api" -> "${a.texto("method")} ${a.texto("path")}"; "web_fetch" -> a.texto("url").orEmpty(); "music" -> a.texto("query")?.ifEmpty { null } ?: a.texto("action").orEmpty(); "use_phone", "use_app" -> noCelular(a)
    else -> a.texto("path").orEmpty().ifEmpty { "." }
}.let(::limpa).replace('\n', ' ')

/** O que se faz noutro app: o botão ou a pessoa, e nunca só um número. */
private fun noCelular(a: Args) = listOfNotNull(a.texto("action"), a.texto("app") ?: a.texto("in_app"), a.texto("to"), a.texto("element_name")?.let { "“$it”" } ?: a.inteiro("element")?.let { "#$it" }, a.texto("path"), a.texto("title"), a.texto("query"), a.texto("url"), a.texto("time"), a.inteiro("minutes")?.let { "$it min" }).filter { it.isNotBlank() }.joinToString(" · ")

fun contagem(nome: String, a: Args): Pair<Int, Int>? = when (nome) {
    "edit_file" -> Diferenca.conta(Diferenca.linhas(a.texto("old_text").orEmpty(), a.texto("new_text").orEmpty()))
    "write_file" -> (a.texto("content").orEmpty().trimEnd('\n').count { it == '\n' } + 1) to 0
    "apply_patch" -> runCatching { Patch.le(a.texto("patch").orEmpty()) }.getOrNull()?.let { ops -> ops.sumOf { o -> o.conteudo.size + o.partes.sumOf { p -> p.linhas.count { it.first == '+' } } } to ops.sumOf { o -> o.partes.sumOf { p -> p.linhas.count { it.first == '-' } } } }
    else -> null
}
fun medida(nome: String, a: Args): String = contagem(nome, a)?.let { (m, n) -> listOfNotNull("+$m".takeIf { m > 0 }, "−$n".takeIf { n > 0 }).joinToString(" ") }.orEmpty()

fun titulo(c: Context, a: Acao): String = c.getString(when (a.nome) { !in Dados.ferramentas -> R.string.q_acao; "shell" -> R.string.q_rodar; "delete_file" -> R.string.q_apagar; "read_file", "list_dir", "search", "find_files" -> R.string.q_ler; "git_write" -> R.string.q_git; "remember" -> R.string.q_lembrar; "use_phone", "use_app" -> R.string.cel_pode; "forget" -> R.string.q_esquecer; "spawn_agents" -> R.string.q_delegar; "github_api" -> R.string.q_github; "web_fetch" -> R.string.q_web; "check_page" -> R.string.q_pagina; "run_before", "debug", "debug_control", "terminal" -> R.string.q_rodar; "play_game" -> R.string.q_jogar; "generate_image" -> R.string.q_imagem; "render_image" -> R.string.q_pagina; "read_mcp_resource" -> R.string.q_ler; "rename_symbol" -> R.string.q_editar; else -> R.string.q_editar })

/** Tudo o que vai acontecer, para ler antes de aprovar. Nada aqui é cortado em silêncio. */
/** As cores do que `frase` mostra: um patch com a linguagem de cada arquivo, um comando, ou o conteúdo de um arquivo novo. */
fun coresDaFrase(t: String, nome: String, a: Args): List<Realce.Faixa> = when (nome) {
    "shell", "run_before", "terminal" -> Realce.faixas(t, "bash"); "run_program" -> Realce.faixas(t, "js"); "apply_patch", "rename_symbol" -> Realce.faixas(t, "diff"); "edit_file" -> Realce.remendo(t, a.texto("path").orEmpty())
    "write_file", "check_page", "github_api" -> { val de = t.indexOf('\n') + 1; if (de == 0) emptyList() else Realce.faixas(t.substring(de), when (nome) { "write_file" -> a.texto("path").orEmpty(); "check_page" -> "js"; else -> "json" }).map { Realce.Faixa(it.de + de, it.ate + de, it.tipo) } }
    else -> emptyList()
}
/** E do que voltou: um arquivo lido, ou um diff. */
fun coresDaSaida(t: String, nome: String, a: Args): List<Realce.Faixa> = if (nome == "read_file") Realce.faixas(t, a.texto("path").orEmpty()) else if (t.startsWith("diff --git ")) Realce.faixas(t, "diff") else emptyList()

fun frase(@Suppress("UNUSED_PARAMETER") c: Context, nome: String, a: Args): String = limpa(when (nome) {
    !in Dados.ferramentas -> estranha(nome, a)
    "shell" -> a.texto("command").orEmpty()
    "apply_patch" -> a.texto("patch").orEmpty().removePrefix("*** Begin Patch\n").removeSuffix("\n*** End Patch")
    "edit_file" -> "${a.texto("path")}\n" + Diferenca.linhas(a.texto("old_text").orEmpty(), a.texto("new_text").orEmpty()).joinToString("\n") { "${it.tipo} ${it.texto}" }
    "write_file" -> "${a.texto("path")}\n\n${a.texto("content")}"
    "git_write" -> listOfNotNull(a.texto("action"), a.texto("name"), a.texto("url"), a.texto("message"), (a["paths"] as? kotlinx.serialization.json.JsonArray)?.joinToString("\n") { textoDe(it) }).joinToString("\n")
    "github_api" -> "${a.texto("method")} ${a.texto("path")}\n${a.texto("body").orEmpty()}".trim()
    "remember" -> "${a.texto("name")} (${a.texto("scope") ?: "project"})\n${a.texto("description")}\n\n${a.texto("content")}"
    "spawn_agents" -> agentes(a).joinToString("\n\n") { "${it.first}\n${it.second}" }
    "rename_symbol" -> a.texto("changes") ?: alvo(nome, a)
    "generate_image" -> listOfNotNull(a.texto("path"), a.texto("prompt"), (a["references"] as? kotlinx.serialization.json.JsonArray)?.takeIf { it.isNotEmpty() }?.joinToString("\n") { textoDe(it) }).joinToString("\n\n")
    "debug", "debug_control", "play_game" -> a.entries.joinToString("\n") { (k, v) -> "$k: ${if (v is kotlinx.serialization.json.JsonPrimitive) v.content else if (v is kotlinx.serialization.json.JsonArray) v.joinToString("") { "\n  $it" } else v}" }
    "music" -> alvo(nome, a); "use_phone", "use_app" -> listOfNotNull(noCelular(a), a.texto("text")?.ifBlank { null }).joinToString("\n\n")
    "check_page" -> "${a.texto("path")}\n${a.texto("script").orEmpty()}".trim()
    else -> alvo(nome, a)
}).replace(Regex("\\s{60,}")) { "\n… ${it.value.length} …\n" } // um vão enorme empurraria para fora da tela o que importa
