package dev.newcodex.nucleo

import java.io.File
import java.util.Base64
import kotlinx.serialization.json.*

typealias Args = JsonObject
fun Args.texto(k: String) = (this[k] as? JsonPrimitive)?.content
fun Args.inteiro(k: String) = (this[k] as? JsonPrimitive)?.intOrNull
internal fun Args.sim(k: String) = (this[k] as? JsonPrimitive)?.booleanOrNull ?: false

/** Item da lista de tarefas. `status`: pending, in_progress ou completed. */
data class Passo(val step: String, val status: String)

/** O que só o aparelho sabe fazer. */
interface Aparelho {
    /** Abre a página do projeto num navegador de verdade: imagem, erros e o que o script devolveu. */
    suspend fun pagina(raiz: File, a: Args): JsonElement = throw IllegalArgumentException("check_page is not available here")
    /** Joga uma página do projeto, ou de um servidor local, com os passos de Jogo.kt. */
    suspend fun joga(raiz: File, a: Args, anda: (String) -> Unit): JsonElement = throw IllegalArgumentException("play_game is not available here")
    /** Desenha um .svg ou .html em PNG; o endereço de um arquivo, se foi pedido, é `saida`. */
    suspend fun desenha(raiz: File, a: Args): ByteArray = throw IllegalArgumentException("render_image is not available here")
    /** Toca, para e procura música. null: aqui não há som. */
    val musica: (suspend (Args) -> String)? get() = null
    /** Abre outros apps, começa mensagens e ligações, lê e responde notificações. null: aqui não há celular. */
    val telefone: (suspend (Args) -> String)? get() = null
    /** Usar a tela de outro app. null: o ajudante não está instalado e ligado. `achaApp`, do nome para o pacote. */
    val celular: Celular? get() = null
    fun achaApp(nome: String): String = throw IllegalArgumentException("no app called $nome")
    val github: GitHub? get() = null
    /** Quem gera imagens agora. null: o Codex instalado, com o plano do ChatGPT. */
    val desenhista: Desenhista? get() = null
    /** A imagem em PNG, venha como vier. */
    suspend fun emPng(imagem: ByteArray): ByteArray = throw IllegalArgumentException("the image came in a format that cannot be converted here")
    /** Lido a cada comando: a pessoa pode ligar o Linux no meio da conversa. */
    val ambiente: Ambiente get() = DoAndroid
}

/** As ferramentas do modelo sobre um projeto. Quem decide se podem rodar é a Sessao. */
class Ferramentas(val projeto: Projeto, private val aparelho: Aparelho = object : Aparelho {}, private val memoria: Memoria? = null, val skills: Skills? = null, private val web: Web = Web(), private val aoListar: (List<Passo>) -> Unit = {}) {
    private val git = Repositorio(projeto.raiz) { aparelho.github }
    val vistos = Vistos()
    val processos = Processos()
    @Volatile var fotos = Fotos()

    companion object {
        private const val LEITURA = 40_000
        private val IMAGENS = mapOf("png" to "png", "jpg" to "jpeg", "jpeg" to "jpeg", "webp" to "webp", "gif" to "gif")
        private val ESTADOS = listOf("pending", "in_progress", "completed")

        /** Confere os argumentos do modelo contra o esquema antes de usar qualquer um deles. */
        fun valida(nome: String, bruto: String): Args {
            val f = requireNotNull(Dados.ferramentas[nome]) { "unknown tool: $nome" }
            if (f.livre != null) return buildJsonObject { put(f.livre, bruto) }
            val dados = try { Json.parseToJsonElement(bruto.ifEmpty { "{}" }) as? JsonObject } catch (_: Exception) { null } ?: throw IllegalArgumentException("the arguments are not valid JSON")
            return JsonObject(f.tipos.mapNotNull { (k, tipo) ->
                val v = dados[k]
                if (v == null || v is JsonNull) { require(k !in f.obrigatorios) { "missing argument $k" }; return@mapNotNull null }
                require(when (tipo) { "integer" -> v is JsonPrimitive && !v.isString && v.intOrNull != null; "boolean" -> v is JsonPrimitive && !v.isString && v.booleanOrNull != null; "array" -> v is JsonArray; else -> v is JsonPrimitive && v.isString }) { "argument $k must be $tipo" }
                k to v
            }.toMap())
        }

        fun caminhos(nome: String, a: Args): List<String> = when (nome) {
            "apply_patch" -> Patch.le(a.texto("patch")!!).flatMap { listOfNotNull(it.path, it.destino) }
            "move_file", "copy_file" -> listOf(a.texto("from")!!, a.texto("to")!!)
            "git_write" -> (a["paths"] as? JsonArray)?.map { textoDe(it) }.orEmpty()
            "use_phone" -> listOfNotNull(a.texto("path").takeIf { a.texto("action") == "share" }) // o que sai do projeto passa pela mesma conferência de quem lê
            "github_api", "web_fetch", "music", "use_app", "read_mcp_resource", "search_sessions" -> emptyList()
            "play_game" -> listOfNotNull(a.texto("path")?.substringBefore('?')?.substringBefore('#'))
            "render_image" -> listOfNotNull(a.texto("path"), a.texto("output"))
            "generate_image" -> listOf(a.texto("path")!!) + (a["references"] as? JsonArray).orEmpty().map { textoDe(it) }
            "ask_advisor" -> (a["files"] as? JsonArray).orEmpty().map { textoDe(it) }
            "terminal" -> listOfNotNull(a.texto("cwd").takeIf { a.texto("action") == "start" })
            "debug", "debug_control" -> (a["breakpoints"] as? JsonArray).orEmpty().mapNotNull { (it as? JsonObject)?.texto("file") }
            "list_dir" -> listOf(a.texto("path").orEmpty().ifEmpty { "." })
            else -> listOfNotNull(a.texto("path")?.ifEmpty { "." })
        }
    }

    /** Texto, ou uma lista quando é imagem ou PDF. Lança IllegalArgumentException ou IOException com o que o modelo deve ler. */
    suspend fun roda(nome: String, a: Args, aoSair: (String) -> Unit = {}): JsonElement = try { faz(nome, a, aoSair) } finally { if (Dados.ferramentas[nome]?.le != true) andados = null }
    private suspend fun faz(nome: String, a: Args, aoSair: (String) -> Unit): JsonElement = when (nome) {
        "read_file" -> le(a)
        "list_dir" -> JsonPrimitive(Arvore.mostra(arquivo(a, "path"), a.inteiro("depth") ?: 2))
        "find_files" -> {
            val g = Glob(a.texto("glob")!!)
            val achados = arquivos().filter(g::casa)
            JsonPrimitive(achados.take(500).joinToString("\n").ifEmpty { "No files." } + if (achados.size > 500) "\n[${achados.size - 500} more; narrow the glob]" else "")
        }
        "search" -> busca(a)
        "apply_patch" -> JsonPrimitive(remenda(a.texto("patch")!!))
        "edit_file" -> JsonPrimitive(edita(a))
        "write_file" -> JsonPrimitive(escreve(a))
        "move_file", "copy_file" -> JsonPrimitive(leva(a, move = nome == "move_file"))
        "delete_file" -> JsonPrimitive(apaga(a))
        "shell" -> JsonPrimitive(shell(a, aoSair))
        "background_command" -> emOutra { processos.le(a.texto("id")!!, a.inteiro("wait_s") ?: 0, a.sim("stop")) }.let { (novo, estado) -> JsonPrimitive(projeto.resume(limpa(novo.trimEnd())).ifEmpty { "(no new output)" } + "\n" + estado) }
        "update_plan" -> JsonPrimitive(planeja(a))
        "git_read" -> JsonPrimitive(projeto.resume(limpa(emOutra { git.le(a) })))
        "git_write" -> JsonPrimitive(projeto.esconde(emOutra { git.muda(a) }))
        "github_api" -> JsonPrimitive(projeto.resume(limpa(web.github(a, aparelho.github)), 40_000))
        "web_fetch" -> JsonPrimitive(projeto.esconde(web.le(a)))
        "remember" -> JsonPrimitive(semMemoria().guarda(a))
        "recall" -> JsonPrimitive(projeto.esconde(semMemoria().le(a.texto("name")!!)))
        "forget" -> JsonPrimitive(semMemoria().esquece(a.texto("name")!!))
        "use_skill" -> JsonPrimitive(projeto.esconde((skills ?: throw IllegalArgumentException("no skills here")).carrega(a.texto("name")!!, a.texto("arguments").orEmpty())))
        "check_page" -> aparelho.pagina(projeto.raiz, a)
        "use_phone" -> JsonPrimitive(projeto.esconde((aparelho.telefone ?: throw IllegalArgumentException("there is no phone here"))(if (a.texto("action") == "share") JsonObject(a + ("path" to JsonPrimitive(projeto.arquivo(a.texto("path") ?: throw IllegalArgumentException("path is required")).path))) else a)))
        "use_app" -> (aparelho.celular ?: throw IllegalArgumentException("the NewCodex helper is off. The user turns it on in Settings, Phone control.")).usa(a, aparelho::achaApp).let { if (it is JsonPrimitive) JsonPrimitive(projeto.esconde(it.content)) else it }
        "music" -> JsonPrimitive((aparelho.musica ?: throw IllegalArgumentException("there is no music player here"))(a))
        else -> throw IllegalArgumentException("unknown tool: $nome")
    }

    private fun semMemoria() = memoria ?: throw IllegalArgumentException("memory is not available here")
    /** O que passa do prazo continua em segundo plano em vez de morrer: matar um build de minutos é jogar o trabalho fora. Cancelar mata. */
    private suspend fun shell(a: Args, aoSair: (String) -> Unit): String {
        val fundo = a.sim("background")
        require(!fundo || !processos.cheio) { "too many background commands; stop one with background_command" }
        val prazo = (a.inteiro("timeout_s") ?: 120).coerceIn(1, 28_800)
        var mostra = true
        val c = Comando(aparelho.ambiente, a.texto("command")!!, projeto.raiz, mais = projeto.pastas) { if (mostra) aoSair(projeto.esconde(it)) }
        // Em segundo plano, um instante antes de soltar: porta ocupada e comando errado aparecem já na resposta.
        val acabou = try { emOutra { c.espera(if (fundo) 2500L else prazo * 1000L) } } catch (e: kotlinx.coroutines.CancellationException) { c.para("interrupted by the user"); throw e }
        mostra = false
        val texto = projeto.resume(limpa(c.tudo()))
        if (acabou) return "$texto\n[${c.fim}]"
        if (processos.cheio) { c.para("timed out after ${prazo}s, process killed"); return "$texto\n[${c.motivo}]" }
        return "$texto\n" + processos.poe(c, if (fundo) "running" else "still running after ${prazo}s${c.silencio()}, so it goes on")
    }

    /** O Git bloqueia a thread; cancelar a interrompe. */
    private suspend fun <T> emOutra(faz: () -> T): T = kotlinx.coroutines.runInterruptible(kotlinx.coroutines.Dispatchers.IO, faz)
    private fun arquivo(a: Args, k: String) = projeto.arquivo(a.texto(k).orEmpty())
    private fun leTexto(f: File): String {
        val bytes = f.readBytes()
        return try { require(bytes.none { it == 0.toByte() }); bytes.decodeToString(throwOnInvalidSequence = true) } catch (_: Exception) { throw IllegalArgumentException("$f is not UTF-8 text") }
    }
    /** Andar por um repositório grande custa; várias buscas seguidas usam a mesma lista, que cai quando algo muda. */
    @Volatile private var andados: Pair<Long, List<String>>? = null
    private suspend fun arquivos(): List<String> = andados?.takeIf { System.nanoTime() - it.first < 5_000_000_000 }?.second ?: anda().also { andados = System.nanoTime() to it }
    private suspend fun anda(): List<String> = kotlinx.coroutines.currentCoroutineContext().let { c -> kotlinx.coroutines.withContext(kotlinx.coroutines.Dispatchers.IO) { Arvore.arquivos(projeto.raiz) { if (c[kotlinx.coroutines.Job]?.isActive == false) throw kotlinx.coroutines.CancellationException() } } }

    private fun le(a: Args): JsonElement {
        val f = arquivo(a, "path")
        require(f.exists()) { "$f does not exist" }
        require(!f.isDirectory) { "$f is a directory; use list_dir" }
        require(!projeto.ehSegredo(f.path)) { "$f holds the user's secrets and is not readable here. Ask the user if you need to know what it defines." }
        vistos.esquece(f)
        val fim = f.extension.lowercase()
        IMAGENS[fim]?.let { tipo ->
            require(f.length() <= 15_000_000) { "image larger than 15 MB" }
            return buildJsonArray { addJsonObject { put("type", "input_image"); put("image_url", "data:image/$tipo;base64,${Base64.getEncoder().encodeToString(f.readBytes())}") } }
        }
        if (fim == "pdf") {
            require(f.length() <= 30_000_000) { "PDF larger than 30 MB" }
            return buildJsonArray { addJsonObject { put("type", "input_file"); put("filename", f.name); put("file_data", "data:application/pdf;base64,${Base64.getEncoder().encodeToString(f.readBytes())}") } }
        }
        require(f.length() <= 20_000_000) { "file larger than 20 MB; read a part with shell" }
        val texto = leTexto(f)
        val linhas = texto.split('\n').map { it.removeSuffix("\r") }
        val ini = maxOf(a.inteiro("offset") ?: 1, 1) - 1
        val limite = maxOf(a.inteiro("limit") ?: 1000, 1)
        var trecho = projeto.esconde(linhas.drop(ini).take(limite).joinToString("\n"))
        val cortado = trecho.length > LEITURA
        if (cortado) trecho = trecho.take(LEITURA)
        val ate = if (cortado) ini + trecho.count { it == '\n' } + 1 else minOf(ini + limite, linhas.size)
        vistos.viu(f, texto.encodeToByteArray())
        return JsonPrimitive(trecho + if (ini > 0 || ate < linhas.size || cortado) "\n[lines ${ini + 1}-$ate of ${linhas.size}${if (cortado) "; cut by size, continue with offset" else ""}]" else "")
    }

    private suspend fun busca(a: Args): JsonElement {
        val onde = a.texto("path")?.takeIf { it.isNotEmpty() }?.let(projeto::arquivo)
        val um = onde?.isFile == true
        require(onde == null || onde.exists()) { "$onde does not exist" }
        val prefixo = onde?.takeIf { it != projeto.raiz }?.let { "${it.relativeTo(projeto.raiz).invariantSeparatorsPath}/" }.orEmpty()
        val glob = a.texto("glob")?.takeIf { it.isNotEmpty() }?.let(::Glob)
        var lista = if (um) listOf(onde.path) else arquivos().filter { it.startsWith(prefixo) && glob?.casa(it) != false }
        val todos = lista.size
        lista = lista.filter { !projeto.ehSegredo(it) }
        val texto = Busca.procura(projeto.raiz, Busca.Pedido(a.texto("pattern")!!, lista, a.sim("ignore_case"), a.inteiro("context") ?: 0, qualquerTamanho = um))
        return JsonPrimitive(projeto.resume(texto) + if (lista.size < todos) "\n[${todos - lista.size} files not searched: they hold the user's secrets]" else "")
    }

    private fun grava(f: File, texto: String) {
        val velha = vistos.mudou(f) // o trecho encaixou, mas o resto do arquivo o modelo ainda não viu
        f.parentFile.mkdirs()
        val bytes = texto.encodeToByteArray()
        f.writeBytes(bytes)
        if (!velha) vistos.viu(f, bytes)
    }
    private fun exigeEmDia(f: File, oque: String) = require(!vistos.mudou(f)) { "$f changed on disk after you last read it, so it was not $oque. Read it again first." }
    private fun semSegredo(f: File) = require(!projeto.ehSegredo(f.path)) { "$f holds the user's secrets: ask the user to change it" }

    private fun edita(a: Args): String {
        val f = arquivo(a, "path")
        semSegredo(f)
        val velho = a.texto("old_text")!!
        require(velho.isNotEmpty()) { "old_text is empty; use write_file to create a file" }
        require(f.isFile) { "$f does not exist" }
        val texto = leTexto(f)
        val nl = { s: String -> s.replace("\r\n", "\n").let { if ("\r\n" in texto) it.replace("\n", "\r\n") else it } } // o modelo só vê \n
        val partes = texto.split(nl(velho))
        val n = partes.size - 1
        require(n > 0) { "old_text not found; ${Patch.dica(texto, velho)}" }
        require(n == 1 || a.sim("replace_all")) { "old_text appears $n times; include more context or use replace_all" }
        fotos.guarda(f)
        grava(f, partes.joinToString(nl(a.texto("new_text")!!)))
        return "${a.texto("path")}: $n replacement(s)."
    }

    private fun escreve(a: Args): String {
        val f = arquivo(a, "path")
        semSegredo(f)
        require(!f.isDirectory) { "$f is a directory" }
        val existia = f.exists()
        var texto = a.texto("content")!!
        if (existia) {
            exigeEmDia(f, "overwritten")
            require(vistos.tem(f)) { "$f already exists and you have not read its current version; read it first, or use edit_file" }
            if ("\r\n" in runCatching { leTexto(f) }.getOrDefault("")) texto = texto.replace("\r\n", "\n").replace("\n", "\r\n")
        }
        fotos.guarda(f)
        grava(f, texto)
        return "${a.texto("path")} ${if (existia) "overwritten" else "created"}."
    }

    private fun remenda(texto: String): String {
        // Primeiro calcula tudo; só então grava. Um trecho que não encaixa não deixa o patch pela metade.
        val novo = LinkedHashMap<File, String?>()
        val agora = { f: File -> if (f in novo) novo[f] else if (f.exists()) leTexto(f) else null }
        val feitos = mutableListOf<String>()
        val levados = mutableListOf<Pair<File, File>>()
        for (op in Patch.le(texto)) {
            val f = projeto.arquivo(op.path)
            val destino = op.destino?.let(projeto::arquivo)
            listOfNotNull(f, destino).forEach(::semSegredo)
            val antes = agora(f)
            when (op.acao) {
                "Add" -> {
                    require(antes == null) { "${op.path} already exists; use Update File" }
                    novo[f] = op.conteudo.joinToString("\n") + if (op.conteudo.isNotEmpty()) "\n" else ""
                    feitos += "A ${op.path}"
                }
                "Delete" -> {
                    require(f.isFile) { "${op.path} is not a file" }
                    exigeEmDia(f, "deleted, and nothing in this patch was applied")
                    novo[f] = null
                    feitos += "D ${op.path}"
                }
                else -> {
                    requireNotNull(antes) { "${op.path} does not exist" }
                    val depois = try { Patch.aplica(antes, op.partes) } catch (e: IllegalArgumentException) { throw IllegalArgumentException("${op.path}: ${e.message}. Nothing was changed.") }
                    if (destino != null) {
                        require(agora(destino) == null) { "${op.destino} already exists" }
                        if (vistos.mudou(f)) levados += f to destino
                        novo[f] = null
                    }
                    novo[destino ?: f] = depois
                    feitos += "M ${op.path}" + (op.destino?.let { " -> $it" } ?: "")
                }
            }
        }
        novo.keys.forEach(fotos::guarda)
        for ((f, t) in novo) if (t != null) grava(f, t)
        for ((f, t) in novo) if (t == null) f.delete()
        for ((de, para) in levados) vistos.leva(de, para) // continua desatualizado no nome novo
        return "Applied:\n${feitos.joinToString("\n")}"
    }

    private fun leva(a: Args, move: Boolean): String {
        val (de, para) = arquivo(a, "from") to arquivo(a, "to")
        require(de.exists()) { "$de does not exist" }
        require(!para.exists()) { "$para already exists" }
        listOf(de, para).forEach(::semSegredo)
        if (de.isDirectory) require(!para.toPath().startsWith(de.toPath())) { "cannot put $de inside itself" }
        for (f in if (de.isDirectory) de.walkTopDown().filter { it.isFile }.toList() else listOf(de)) { if (move) fotos.guarda(f); fotos.guarda(if (f == de) para else para.resolve(f.relativeTo(de))) }
        para.parentFile.mkdirs()
        if (move) java.nio.file.Files.move(de.toPath(), para.toPath()) else de.copyRecursively(para)
        vistos.leva(de, para)
        return if (move) "${a.texto("from")} -> ${a.texto("to")}" else "${a.texto("from")} copied to ${a.texto("to")}"
    }

    private fun apaga(a: Args): String {
        val f = arquivo(a, "path")
        semSegredo(f)
        if (f.isFile) { exigeEmDia(f, "deleted"); fotos.guarda(f) }
        java.nio.file.Files.delete(f.toPath()) // pasta, só vazia: o resto passa pelo shell, com o freio
        return "${a.texto("path")} deleted."
    }

    private fun planeja(a: Args): String {
        val passos = passosDe(a) ?: throw IllegalArgumentException("each step needs \"step\" and \"status\" (${ESTADOS.joinToString()})")
        aoListar(passos)
        return "Plan updated." + if (soFaltaUm(passos)) " Only the step in progress is left: when it is done, write the final answer, which completes it. Do not call update_plan again for that." else ""
    }
}

fun passosDe(a: Args): List<Passo>? = (a["steps"] as? JsonArray)?.map { p ->
    val o = p as? JsonObject ?: return null
    Passo(o.texto("step") ?: return null, o.texto("status")?.takeIf { it in listOf("pending", "in_progress", "completed") } ?: return null)
}?.takeIf { it.isNotEmpty() }
internal fun soFaltaUm(p: List<Passo>?) = p.orEmpty().filter { it.status != "completed" }.let { it.size == 1 && it[0].status == "in_progress" }
