package dev.newcodex.nucleo

import kotlinx.serialization.json.*
import org.junit.Assert.assertEquals
import org.junit.Test

/** As mesmas entradas, as mesmas respostas do JavaScript de src/ (exporta.mjs as grava a cada build). Se src/ mudar e o Kotlin não, é aqui que aparece. */
class IgualdadeTest {
    private val js = Json.parseToJsonElement(javaClass.getResource("/igualdade.json")!!.readText()).jsonObject
    private val conversa = js.getValue("conversa").jsonArray.map { Item(it.jsonObject) }
    private fun JsonElement.t() = jsonPrimitive.content

    @Test fun `conversa para o OpenRouter`() = js.getValue("openrouter").jsonObject.forEach { (caso, esperado) ->
        val m = Modelo(caso.substringBefore('#'), 1, imagens = '#' !in caso)
        // De uma vez e aos poucos: a tradução incremental não pode mudar o resultado.
        assertEquals(caso, esperado, JsonArray(Tradutor(m).traduz(conversa).map(Json::parseToJsonElement)))
        val aosPoucos = Tradutor(m)
        for (n in 1..conversa.size) aosPoucos.traduz(conversa.take(n))
        assertEquals(caso, esperado, JsonArray(aosPoucos.traduz(conversa).map(Json::parseToJsonElement)))
    }
    @Test fun `conversa para a Anthropic`() = js.getValue("anthropic").jsonArray.forEachIndexed { n, c ->
        val itens = c.jsonObject.getValue("itens").jsonArray.map { Item.doDisco(it.jsonObject) }; val t = Anthropic.paraLa(itens)
        assertEquals("caso $n", c.jsonObject.getValue("sai"), buildJsonObject { put("system", JsonArray(t.system)); put("messages", JsonArray(t.messages)); put("segurou", t.segurou) })
    }
    @Test fun `estimativa e transcricao`() {
        assertEquals(js.getValue("estima").jsonArray.map { it.jsonPrimitive.int }, (conversa + js.getValue("pesados").jsonArray.map { Item(it.jsonObject) }).flatMap { i -> listOf("", "gpt-6-luna", "claude-opus-5-6", "x/y").map { estima(i, it) } })
        assertEquals(js.getValue("transcricao").t(), transcreve(conversa))
    }
    @Test fun `ficha da compactacao`() {
        val r = Registro()
        conversa.forEach(r::anota)
        r.tarefa = 0
        r.aprovado = "o plano"
        assertEquals(js.getValue("ficha").t(), r.ficha("/t.md", conversa))
        val deVolta = Registro().apply { recebe(Json.parseToJsonElement(r.paraJson().toString()).jsonObject) }
        assertEquals(r.ficha("/t.md", conversa), deVolta.ficha("/t.md", conversa))
    }
    @Test fun `comandos perigosos`() = js.getValue("perigosos").jsonArray.forEach { p -> assertEquals(p.jsonArray[0].t(), p.jsonArray[1].jsonPrimitive.boolean, Dados.perigoso(p.jsonArray[0].t())) }
    @Test fun `perfil de cada modelo`() = js.getValue("perfis").jsonArray.forEach { p -> assertEquals(p.jsonArray[1].t(), Dados.perfilDe(p.jsonArray[0].t())) }
    @Test fun `texto limpo`() = js.getValue("limpos").jsonArray.forEach { p -> assertEquals(p.jsonArray[1].t(), limpa(p.jsonArray[0].t())) }
    @Test fun patches() = js.getValue("remendos").jsonArray.forEach { p ->
        val (texto, patch) = p.jsonArray.take(2).map { it.t() }
        assertEquals(patch, p.jsonArray[2].jsonPrimitive.contentOrNull, try { Patch.aplica(texto, Patch.le(patch)[0].partes) } catch (_: IllegalArgumentException) { null })
    }
    @Test fun `cabeca das skills e lembrancas`() = js.getValue("cabecas").jsonArray.forEach { p ->
        val (t, nome, descricao, corpo) = p.jsonArray.map { it.jsonPrimitive.contentOrNull }
        val c = try { Cabeca.de(t!!) } catch (_: IllegalArgumentException) { null }
        assertEquals(t, listOf(nome, descricao, corpo), listOf(c?.nome, c?.descricao, c?.corpo))
    }
    @Test fun globs() = js.getValue("globs").jsonArray.forEach { g ->
        val casa = Glob(g.jsonArray[0].t())
        assertEquals(g.jsonArray[0].t(), g.jsonArray[1].jsonArray.map { it.t() }, js.getValue("nomes").jsonArray.map { it.t() }.filter(casa::casa))
    }
}
