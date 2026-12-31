package dev.newcodex.app

import androidx.compose.runtime.Stable
import androidx.compose.runtime.getValue
import androidx.compose.runtime.mutableStateListOf
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.setValue
import dev.newcodex.nucleo.*
import java.io.File
import java.io.IOException
import java.util.UUID
import kotlinx.coroutines.*
import kotlinx.serialization.json.*

/** O que aparece na conversa. Cada um é estável: chegar texto novo redesenha só o bloco dele. */
@Stable sealed class Bloco { val id: Long = proximo++; private companion object { var proximo = 0L } }
class DaPessoa(val texto: String, val imagens: Int = 0) : Bloco()
class DoAgente(inicial: String = "") : Bloco() { var texto by mutableStateOf(inicial); var pronto by mutableStateOf(false) }
enum class Estado { RODANDO, FEITO, FALHOU }
class DaAcao(val chamada: String, val nome: String, val args: Args) : Bloco() { var estado by mutableStateOf(Estado.RODANDO); var saida by mutableStateOf(""); var aberto by mutableStateOf(false) }
class DeAviso(val texto: String, val erro: Boolean = false, val refaz: Boolean = false) : Bloco()

class Mudanca(val arquivo: String, val linhas: List<LinhaDoDiff>, val mais: Int, val menos: Int)
class Pergunta(val acao: Acao, val resposta: CompletableDeferred<Resposta> = CompletableDeferred())

/** Uma conversa sobre um projeto, do jeito que a tela a vê. Todo estado muda na thread principal. */
class Motor(private val app: App, val projeto: String) {
    private val pasta = app.pastaDe(projeto).apply { mkdirs() }
    private val conversas = app.filesDir.resolve("conversas").resolve(projeto)
    val blocos = mutableStateListOf<Bloco>()
    var trabalhando by mutableStateOf(false); private set
    /** O que ele faz agora, numa frase curta: um trecho do raciocínio ou a nova tentativa. */
    var agora by mutableStateOf(""); private set
    var plano by mutableStateOf<List<Passo>>(emptyList()); private set
    var pergunta by mutableStateOf<Pergunta?>(null); private set
    var mudancas by mutableStateOf<List<Mudanca>>(emptyList()); private set
    var abrindo by mutableStateOf(true); private set
    var dolares by mutableStateOf(0.0); private set
    private var sessao: Sessao? = null
    private var tarefa: Job? = null
    private var provedores = HashMap<Boolean, Provedor>()

    init { abre(app.conversasDe(projeto).firstOrNull()) }

    /** Lê a conversa do disco fora da thread principal: uma longa tem megabytes. */
    fun abre(arquivo: File?) {
        if (trabalhando) return
        abrindo = true
        blocos.clear(); plano = emptyList(); mudancas = emptyList(); dolares = 0.0
        fechaConexoes()
        app.escopo.launch {
            val id = arquivo?.name?.removeSuffix(".jsonl") ?: "${System.currentTimeMillis()}-${UUID.randomUUID().toString().take(8)}"
            val (s, prontos) = withContext(Dispatchers.IO) {
                val s = Sessao(id, Projeto(pasta, app.filesDir.resolve("saidas").resolve(projeto)), conversas.resolve("$id.jsonl"), Olho()) { m -> provedor(m.doOpenRouter) }
                s to blocosDe(s.historico.lista())
            }
            s.permissao = app.permissao
            sessao = s
            blocos.addAll(prontos)
            plano = s.historico.registro.plano.orEmpty().takeIf { p -> p.any { it.status != "completed" } }.orEmpty()
            abrindo = false
        }
    }
    val conversa get() = sessao?.id

    @Synchronized private fun provedor(openRouter: Boolean): Provedor = provedores.getOrPut(openRouter) { if (openRouter) OpenRouter { app.openRouter.chave } else ChatGpt { app.chatGpt.token(it) } }
    @Synchronized private fun fechaConexoes() { provedores.values.forEach { it.fecha() }; provedores.clear() }
    fun mudouPermissao(p: Permissao) {
        sessao?.permissao = p
        // Com a pergunta aberta, se a permissão nova já não pede por isto, a ação segue.
        pergunta?.let { if (p == Permissao.SEM_PERGUNTAS || (p == Permissao.AUTOMATICO && !it.acao.perigo)) responde(Resposta.Sim) }
    }

    /** `imagens` em data: URL. Enquanto ele trabalha, a mensagem entra no próximo passo. */
    fun envia(texto: String, imagens: List<String> = emptyList()) {
        val s = sessao ?: return
        val modelo = app.modelo ?: return
        blocos += DaPessoa(texto, imagens.size)
        val conteudo: JsonElement = if (imagens.isEmpty()) JsonPrimitive(texto) else buildJsonArray {
            if (texto.isNotEmpty()) addJsonObject { put("type", "input_text"); put("text", texto) }
            for (i in imagens) addJsonObject { put("type", "input_image"); put("image_url", i) }
        }
        if (trabalhando) { s.recado(conteudo); return }
        roda {
            s.turno(conteudo, modelo, app.esforco)
            while (true) s.turno(s.sobrou() ?: break, modelo, app.esforco) // escrito no instante em que ele terminava
        }
    }

    private fun roda(faz: suspend () -> Unit) {
        trabalhando = true; agora = ""; mudancas = emptyList(); pasta.setLastModified(System.currentTimeMillis())
        Trabalho.liga(app)
        tarefa = app.escopo.launch {
            var fim = app.getString(R.string.pronto)
            try { faz() } catch (e: CancellationException) { blocos += DeAviso(app.getString(R.string.parado)); fim = "" } catch (e: Exception) {
                fim = emPalavras(e)
                blocos += DeAviso(fim, erro = true, refaz = e !is AgenteParou)
            } finally {
                withContext(NonCancellable) {
                    drena()
                    (blocos.lastOrNull { it is DoAgente } as DoAgente?)?.pronto = true
                    blocos.filterIsInstance<DaAcao>().filter { it.estado == Estado.RODANDO }.forEach { it.estado = Estado.FALHOU }
                    pergunta = null; agora = ""
                    mudancas = withContext(Dispatchers.IO) { medeMudancas() }
                    trabalhando = false
                    Trabalho.acabou(app, this@Motor, fim)
                }
            }
        }
    }
    fun para() { tarefa?.cancel() }
    fun continua() = envia(app.getString(R.string.continue_))
    fun responde(r: Resposta) { pergunta?.resposta?.complete(r); pergunta = null; Trabalho.atualiza(app) }

    private fun medeMudancas(): List<Mudanca> = sessao?.fotos?.mudados().orEmpty().map { (f, antes) ->
        val velho = antes?.decodeToString().orEmpty(); val novo = if (f.isFile) f.readBytes().decodeToString() else ""
        val l = if ('\u0000' in velho.take(8000) || '\u0000' in novo.take(8000)) emptyList() else Diferenca.linhas(velho, novo)
        val (mais, menos) = Diferenca.conta(l)
        Mudanca(f.relativeToOrSelf(pasta.canonicalFile).path, l, mais, menos)
    }
    fun desfaz() {
        if (trabalhando) return
        app.escopo.launch {
            withContext(Dispatchers.IO) { sessao?.let { s -> s.fotos.desfaz(); s.historico.guarda(Item.aviso("The user undid the file changes of the last request with the app's undo button. The files are as they were before it. Do not redo them unless asked.")) } }
            mudancas = emptyList(); blocos += DeAviso(app.getString(R.string.desfeito))
        }
    }

    fun emPalavras(e: Exception): String = when {
        e is AgenteParou -> app.getString(R.string.erro_repetiu)
        e is ErroApi -> when (e.tipo) {
            ErroApi.Tipo.DESCONECTADO -> app.getString(R.string.erro_desconectado)
            ErroApi.Tipo.LIMITE -> e.volta?.let { app.getString(R.string.erro_limite_volta, java.text.DateFormat.getDateTimeInstance(java.text.DateFormat.SHORT, java.text.DateFormat.SHORT).format(java.util.Date(it))) } ?: app.getString(R.string.erro_limite)
            ErroApi.Tipo.SEM_CREDITO -> app.getString(R.string.erro_credito)
            ErroApi.Tipo.NAO_PERMITIDO -> app.getString(R.string.erro_plano)
            ErroApi.Tipo.BLOQUEADO -> app.getString(R.string.erro_bloqueado)
            else -> app.getString(R.string.erro_servidor, e.message)
        }
        e is IOException -> app.getString(R.string.erro_rede, e.message ?: e.javaClass.simpleName)
        else -> e.message ?: e.toString()
    }

    // ---------- o que o laço conta ----------

    /** O que o laço contou e a tela ainda não mostrou, na ordem: um StringBuilder (texto dele) ou algo a fazer. */
    private val fila = ArrayDeque<Any>()
    private var marcado = false

    /** Os pedaços chegam às centenas por segundo; a tela os recebe juntos, umas 25 vezes por segundo. */
    private fun poe(oque: Any) {
        val marca = synchronized(fila) {
            val ultimo = fila.lastOrNull()
            if (oque is String && ultimo is StringBuilder) ultimo.append(oque) else fila += if (oque is String) StringBuilder(oque) else oque
            !marcado.also { marcado = true }
        }
        if (marca) app.escopo.launch(Dispatchers.Main) { delay(40); drena() }
    }
    private fun drena() {
        val prontos = synchronized(fila) { marcado = false; fila.toList().also { fila.clear() } }
        for (x in prontos) if (x is StringBuilder) (blocos.lastOrNull() as? DoAgente ?: DoAgente().also { blocos += it }).texto += x.toString() else @Suppress("UNCHECKED_CAST") (x as () -> Unit)()
    }

    private inner class Olho : Tela {
        private fun naTela(faz: () -> Unit) = poe(faz)
        override fun texto(pedaco: String) = poe(pedaco)
        override fun mensagem() = naTela { (blocos.lastOrNull() as? DoAgente)?.pronto = true; agora = ""; blocos += DoAgente() }
        private val pensando = StringBuilder()
        override fun raciocinio(pedaco: String) {
            pensando.append(pedaco)
            if ('\n' in pedaco || pedaco.endsWith("**")) { val t = pensando.toString().trim().lines().last().replace("*", "").trim().take(120); if (t.isNotEmpty()) naTela { agora = t } }
        }
        /** Tira o texto pela metade: da fila, por ser o que vem depois da última coisa feita, e da tela. */
        override fun descarta() = naTela { while ((blocos.lastOrNull() as? DoAgente)?.pronto == false) blocos.removeAt(blocos.lastIndex) }
        override fun comecou(a: Acao) = naTela { (blocos.lastOrNull() as? DoAgente)?.pronto = true; agora = ""; if (a.nome != "update_plan") blocos += DaAcao(a.id, a.nome, a.args) }
        override fun saida(id: String, pedaco: String) = naTela { acao(id)?.let { it.saida = (it.saida + pedaco).takeLast(20_000) } }
        override fun acabou(id: String, resultado: JsonElement, falhou: Boolean) = naTela {
            val texto = textoDe(resultado)
            acao(id)?.let { it.estado = if (falhou || ruim(it.nome, texto)) Estado.FALHOU else Estado.FEITO; it.saida = texto.take(20_000) }
        }
        private fun acao(id: String) = blocos.lastOrNull { it is DaAcao && it.chamada == id } as DaAcao?
        override fun plano(passos: List<Passo>) = naTela { plano = passos }
        override fun uso(u: Uso) = naTela { dolares += u.dolares }
        override fun tentaDeNovo(erro: IOException, emMs: Long) = naTela { agora = app.getString(R.string.tentando, (emMs + 999) / 1000) }
        override fun compactou(antes: Int, depois: Int) = naTela { blocos += DeAviso(app.getString(R.string.compactou)) }
        override suspend fun aprova(a: Acao): Resposta = withContext(Dispatchers.Main) {
            drena()
            val p = Pergunta(a)
            pergunta = p
            Trabalho.atualiza(app)
            try { p.resposta.await() } finally { if (pergunta === p) { pergunta = null; Trabalho.atualiza(app) } }
        }
    }

    private companion object {
        fun ruim(nome: String, saida: String) = nome == "shell" && !saida.endsWith("[exit code 0]")

        /** A conversa guardada de volta em blocos. */
        fun blocosDe(itens: List<Item>): List<Bloco> {
            val saida = ArrayList<Bloco>()
            val abertas = HashMap<String, DaAcao>()
            for (i in itens) when {
                i.tipo == "message" && i.papel == "user" -> { val partes = i.json["content"] as? JsonArray; val n = partes?.count { it.jsonObject.texto("type") == "input_image" } ?: 0
                    saida += DaPessoa(if (partes == null) i.texto else partes.mapNotNull { it.jsonObject.texto("text") }.joinToString("\n"), n) }
                i.tipo == "message" && i.papel == "assistant" -> saida += DoAgente(i.texto).apply { pronto = true }
                i.ehChamada && i.nome != "update_plan" -> runCatching { Ferramentas.valida(i.nome, i.bruto) }.getOrNull()?.let { a -> DaAcao(i.chamada, i.nome, a).also { saida += it; abertas[i.chamada] = it } }
                i.tipo.endsWith("_call_output") -> abertas.remove(i.chamada)?.let { b -> val t = i.texto; b.saida = t.take(20_000); b.estado = if (t.startsWith("Error:") || t.startsWith(Registro.NEGADO) || t.startsWith("Interrupted") || ruim(b.nome, t)) Estado.FALHOU else Estado.FEITO }
            }
            return saida
        }
    }
}

/** O começo do primeiro pedido, para achar a conversa na lista. Lê só o começo do arquivo. */
fun tituloDe(arquivo: File): String? = arquivo.useLines { l ->
    l.take(12).mapNotNull { runCatching { Json.parseToJsonElement(it).jsonObject }.getOrNull() }.firstNotNullOfOrNull { o ->
        if (o.texto("role") == "user") textoDe(o["content"]) else (o["registro"] as? JsonObject)?.get("pedidos")?.jsonArray?.firstOrNull()?.jsonPrimitive?.content
    }
}?.lineSequence()?.firstOrNull { it.isNotBlank() }?.take(80)
