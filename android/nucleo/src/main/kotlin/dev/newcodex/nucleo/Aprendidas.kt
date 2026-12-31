package dev.newcodex.nucleo

import java.io.File
import java.util.concurrent.ConcurrentHashMap
import kotlinx.serialization.json.*

/**
 * Skills que o agente escreve sozinho, a partir do que deu certo. O modelo propõe; quem aceita é este arquivo, e só com prova: um comando que
 * terminou bem nesta conversa, uma ferramenta de MCP que respondeu, ou uma frase que a pessoa escreveu, literal. É src/ferramentas/aprendidas.mjs.
 */
class Aprendidas(doProjeto: File, geral: File) {
    class Aprendida(val nome: String, val escopo: String, val descricao: String, val arquivo: File, val usos: Int, val visto: Long, val porque: String, val provas: List<String>)
    val pastas = mapOf("project" to doProjeto, "general" to geral)

    private fun ficha(escopo: String): MutableMap<String, JsonObject> = runCatching { Json.parseToJsonElement(pastas.getValue(escopo).resolve("uso.json").readText()).jsonObject.mapValues { it.value.jsonObject }.toMutableMap() }.getOrDefault(mutableMapOf())
    @Synchronized private fun anota(escopo: String, nome: String, campos: JsonObject?) { val f = ficha(escopo); if (campos == null) f -= nome else f[nome] = JsonObject(f[nome].orEmpty() + campos); pastas.getValue(escopo).apply { mkdirs() }.resolve("uso.json").writeText(JsonObject(f).toString()) }
    fun lista(): List<Aprendida> = pastas.flatMap { (e, d) -> val f = ficha(e); d.listFiles { x -> x.isDirectory && NOME.matches(x.name) && x.resolve("SKILL.md").isFile }.orEmpty().sortedBy { it.name }.map { x -> val o = f[x.name] ?: JsonObject(emptyMap()); val a = x.resolve("SKILL.md")
        Aprendida(x.name, e, runCatching { Cabeca.de(a.readText()).descricao }.getOrNull().orEmpty(), a, o.inteiro("usos") ?: 0, (o["visto"] as? JsonPrimitive)?.longOrNull ?: a.lastModified(), o.texto("porque").orEmpty(), (o["provas"] as? JsonArray).orEmpty().map { textoDe(it) }) } }
    private fun acha(nome: String) = lista().firstOrNull { it.nome == nome } ?: throw IllegalArgumentException("nothing learned is named $nome")

    /** Guarda uma proposta já aceita por `recusa`. A versão anterior fica: nada é trocado em silêncio. Devolve se já existia. */
    fun guarda(x: JsonObject): Boolean {
        val nome = x.texto("name")!!; val antiga = lista().firstOrNull { it.nome == nome }; val e = antiga?.escopo ?: if (x.texto("scope") == "general") "general" else "project"
        val f = pastas.getValue(e).resolve(nome).resolve("SKILL.md")
        if (antiga != null) f.copyTo(pastas.getValue(e).resolve(".versoes").resolve(nome).apply { mkdirs() }.resolve("${System.currentTimeMillis()}.md"), true)
        f.parentFile.mkdirs(); f.writeText("---\nname: $nome\ndescription: ${JsonPrimitive(limpa(x.texto("description")!!).split(' ', '\n', '\t').filter { it.isNotEmpty() }.joinToString(" ").take(240))}\n---\n\n${limpa(x.texto("content")!!).trim()}\n")
        anota(e, nome, buildJsonObject { put("visto", System.currentTimeMillis()); put("porque", limpa(x.texto("why").orEmpty()).take(300)); put("provas", JsonArray((x["evidence"] as JsonArray).take(6).map { JsonPrimitive(limpa(textoDe(it)).take(300)) })) })
        poda(); return antiga != null
    }
    fun usou(nome: String) { runCatching { lista().firstOrNull { it.nome == nome }?.let { a -> anota(a.escopo, nome, buildJsonObject { put("usos", a.usos + 1); put("visto", System.currentTimeMillis()) }) } } }
    /** Volta a versão anterior; se era a primeira, tira. Devolve se voltou. */
    fun desfaz(nome: String): Boolean { val a = acha(nome); val v = pastas.getValue(a.escopo).resolve(".versoes").resolve(nome).listFiles().orEmpty().maxByOrNull { it.name } ?: run { esquece(nome); return false }; v.copyTo(a.arquivo, true); v.delete(); return true }
    /** Vai para o arquivo: nada é apagado de verdade. */
    fun esquece(nome: String) { val a = acha(nome); val para = pastas.getValue(a.escopo).resolve(".arquivo").apply { mkdirs() }.resolve("$nome-${System.currentTimeMillis()}"); a.arquivo.parentFile.renameTo(para); anota(a.escopo, nome, null) }
    /** Arquiva as paradas há 45 dias e as que passam de 40 por escopo. */
    private fun poda(agora: Long = System.currentTimeMillis()) = lista().groupBy { it.escopo }.values.forEach { l -> l.sortedByDescending { it.visto }.filterIndexed { i, a -> i >= 40 || agora - a.visto > 45 * 86_400_000L }.forEach { esquece(it.nome) } }

    companion object {
        private val NOME = Regex("[a-z0-9][a-z0-9-]{2,49}")
        private val SAIU = Regex("\\[exit code (-?\\d+)\\]")
        private val BLOCO = Regex("```(\\w*)[^\\n]*\\n([\\s\\S]*?)(?:```|$)")
        private val DE_SHELL = setOf("", "sh", "bash", "shell", "console", "text")
        internal fun igual(s: String) = java.text.Normalizer.normalize(s, java.text.Normalizer.Form.NFC).split(' ', '\n', '\t', '\r').filter { it.isNotEmpty() }.joinToString(" ").lowercase()
        /** Programa e subcomando de cada pedaço: "cd x && npm run build -- --fast" dá "cd x" e "npm run". */
        internal fun partes(comando: String) = comando.split("&&", "||", ";", "|", "\n", "(", ")", "{", "}").map { igual(it).removePrefix("$ ").removePrefix("> ").split(' ').take(2).joinToString(" ") }.filter { it.isNotEmpty() }
        private fun comandoDe(c: Item) = if (c.nome != "shell") null else runCatching { Json.parseToJsonElement(c.bruto).jsonObject.texto("command") }.getOrNull()

        class Provas(val comandos: Map<String, Pair<String, Boolean>>, val mcp: Set<String>, val suas: List<String>)
        /** O que esta conversa prova: comandos cujo último resultado foi bom, chamadas de MCP que responderam e o que a pessoa escreveu. */
        internal fun provasDe(historico: List<Item>): Provas {
            val comandos = HashMap<String, Pair<String, Boolean>>(); val mcp = HashSet<String>(); val suas = ArrayList<String>(); val abertas = HashMap<String, Item>()
            for (i in historico) if (i.tipo == "message" && i.papel == "user" && !i.ehDeHook) suas += igual(i.texto) else if (i.ehChamada) abertas[i.chamada] = i else if (i.tipo.endsWith("_call_output")) { val c = abertas[i.chamada] ?: continue; val s = i.texto; val ns = c.json.texto("namespace").orEmpty()
                if (ns.startsWith("mcp_")) { if (listOf("Error", "Interrupted", "The user denied").none(s::startsWith)) mcp += igual("$ns.${c.nome}"); continue }
                val comando = comandoDe(c) ?: continue; SAIU.findAll(s).lastOrNull()?.let { comandos[igual(comando)] = comando to (it.groupValues[1] == "0") } }
            return Provas(comandos, mcp, suas)
        }
        /** Por que esta proposta não pode ser guardada, ou null. */
        internal fun recusa(x: JsonObject, p: Provas): String? {
            val tipo = x.texto("kind"); if (tipo != "skill" && tipo != "memory") return "unknown kind"
            val (nome, descricao, corpo) = listOf("name", "description", "content").map { x.texto(it)?.takeIf { t -> t.isNotBlank() } ?: return "name, description and content are required" }
            if (!NOME.matches(nome)) return "bad name"
            if (Regex(Dados.credencial, RegexOption.MULTILINE).containsMatchIn("$descricao\n$corpo")) return "looks like a credential"
            val citadas = (x["evidence"] as? JsonArray).orEmpty().mapNotNull { (it as? JsonPrimitive)?.takeIf { v -> v.isString }?.content }
            val falsa = citadas.firstOrNull { e -> val i = igual(e); !(p.comandos[i]?.second == true || i in p.mcp || (i.length >= 8 && p.suas.any { i in it })) } // frase curta demais bateria por acaso
            if (citadas.isEmpty() || falsa != null) return "no proof" + if (falsa == null) "" else ": ${falsa.take(120)}"
            if (tipo == "memory") return if (p.suas.any { s -> citadas.any { igual(it) in s } }) null else "a memory needs the user's own words"
            if (corpo.length > 6000) return "too long"
            // Comando que ela manda rodar tem de ser de um programa que rodou aqui e deu certo. Fecha a porta para o que uma página lida tentasse plantar.
            val rodaram = p.comandos.values.filter { it.second }.flatMap { partes(it.first) }.toSet()
            for (m in BLOCO.findAll(corpo)) if (m.groupValues[1].lowercase() in DE_SHELL) partes(m.groupValues[2].lines().filterNot { it.trimStart().startsWith("#") }.joinToString("\n")).firstOrNull { it !in rodaram }?.let { return "command never ran here: $it" }
            return null
        }

        private val EDITA = setOf("apply_patch", "edit_file", "write_file", "move_file", "delete_file")
        /** O que aconteceu neste pedido que vale uma revisão. Vazia: nada a aprender, e nenhuma chamada é gasta. */
        internal fun sinais(itens: List<Item>, usadas: List<String> = emptyList()): List<String> {
            val achados = LinkedHashSet<String>(); val falhas = HashMap<String, Pair<String, Int>>(); val chamadas = HashMap<String, Item>(); var n = 0; var superou = ""; var falhou = false; var falas = 0
            for (i in itens) {
                if (i.ehChamada) { chamadas[i.chamada] = i; n++ }
                if (i.tipo == "message" && i.papel == "user" && !i.ehDeHook && ++falas == 2) achados += "the user sent a message while the agent was working"
                if (!i.tipo.endsWith("_call_output")) continue
                val s = i.texto; if (s.startsWith("The user denied") && "They said:" in s) achados += "the user refused an action and said why"
                val c = chamadas[i.chamada] ?: continue
                if (c.nome in EDITA && !s.startsWith("Error")) falhas.clear() // falhar, editar e passar é o trabalho normal
                val comando = comandoDe(c) ?: continue; val codigo = SAIU.findAll(s).lastOrNull()?.groupValues?.get(1) ?: continue
                if (codigo != "0") { falhou = true; for (p in partes(comando)) falhas.putIfAbsent(p, comando to n); continue }
                for (p in partes(comando)) falhas.remove(p)?.let { (antes, desde) -> if (antes != comando || n - desde > 1) superou = p } // repetir igual, logo em seguida, é só instabilidade
            }
            if (superou.isNotEmpty()) achados += "\"$superou\" failed, then worked without any change to the code: something had to be found out first"
            if (n >= 25) achados += "it took $n tool calls"
            if (usadas.isNotEmpty() && falhou) achados += "a learned skill was in use and something still failed: ${usadas.joinToString()}"
            return achados.toList()
        }
        internal fun propostas(t: String): List<JsonObject> = runCatching { (Json.parseToJsonElement(t.substring(t.indexOf('{'), t.lastIndexOf('}') + 1)).jsonObject["save"] as JsonArray).take(2).mapNotNull { it as? JsonObject } }.getOrDefault(emptyList())
        internal fun materia(itens: List<Item>, achados: List<String>, foco: String?, conhecidas: List<Pair<String, String>>, memorias: List<Pair<String, String>>, regras: String) = listOfNotNull(
            if (foco != null) "# The user asked to learn this\n$foco" else "# Why this is being reviewed\n${achados.joinToString("\n") { "- $it" }}",
            "# Already learned\n${conhecidas.joinToString("\n") { (n, t) -> if ('\n' in t) "## $n (was used in this work)\n$t" else "- $n: $t" }.ifEmpty { "(nothing)" }}",
            if (memorias.isEmpty()) null else "# Memories\n${memorias.joinToString("\n") { (n, d) -> "- $n: $d" }}", if (regras.isEmpty()) null else "# What every conversation already gets\n${regras.take(6000)}",
            "# The record\n${ultimosPassos(itens, 400, 1800, 45_000)}").joinToString("\n\n")
    }
}

/** Sugestões do próximo pedido. O modelo lê o registro exato, não o histórico inteiro: custa pouco e não mexe na conexão da conversa. É src/agente/sugere.mjs. */
internal object Sugere {
    fun contexto(r: Registro, historico: List<Item>, memorias: List<String>, ultima: String, planejando: Boolean) = listOfNotNull(r.ficha("(not needed here)", emptyList()), ultimosPassos(historico, 24, 2400, 12_000).takeIf { it.isNotEmpty() }?.let { "# The latest steps, with the code written and what commands printed\n$it" },
        if (memorias.isEmpty()) null else "# Lasting preferences of the user\n${memorias.joinToString("\n") { "- $it" }}", if (planejando) "The agent is in plan mode: it only reads and proposes until the user approves a plan." else null,
        "# The agent's last answer, which the user is reading now\n${if (ultima.length <= 6000) ultima else "${ultima.take(2000)}\n[...]\n${ultima.takeLast(4000)}"}", "Write the user's next message.").joinToString("\n\n")
    private fun igual(s: String) = java.text.Normalizer.normalize(s.lowercase(), java.text.Normalizer.Form.NFD).map { if (it.isLetterOrDigit()) it else if (Character.getType(it) == Character.NON_SPACING_MARK.toInt()) '\u0000' else ' ' }.filter { it != '\u0000' }.joinToString("").split(' ').filter { it.isNotEmpty() }.joinToString(" ")
    /** Descarta só o que não serve pela forma: repetido, comprido ou numerado. NONE é o combinado para "nada". */
    fun aproveita(texto: String, pedidos: List<String>): List<String> {
        if (texto.trim() == "NONE") return emptyList()
        val vistos = pedidos.mapTo(HashSet(), ::igual)
        return limpa(texto).lines().map { l -> l.trim().let { x -> if (x.take(2) in listOf("- ", "* ", "• ")) x.drop(2) else x.trimStart { it.isDigit() }.let { y -> if (y != x && (y.startsWith(". ") || y.startsWith(") "))) y.drop(2) else x } }.trim().let { x -> if (x.length > 2 && x.first() in "\"“'`" && x.last() in "\"”'`") x.substring(1, x.length - 1) else x }.trim() }
            .filter { it.length in 1..160 && it[0] !in "/!" && igual(it).let { k -> k.isNotEmpty() && vistos.add(k) } }.take(3)
    }
}
