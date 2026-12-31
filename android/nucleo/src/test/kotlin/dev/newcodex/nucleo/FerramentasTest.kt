package dev.newcodex.nucleo

import java.io.File
import kotlin.system.measureTimeMillis
import kotlinx.coroutines.*
import kotlinx.serialization.json.*
import org.junit.Assert.*
import org.junit.Rule
import org.junit.Test
import org.junit.rules.TemporaryFolder

class FerramentasTest {
    @get:Rule val pasta = TemporaryFolder()
    private val raiz by lazy { pasta.newFolder("projeto") }
    private val f by lazy { Ferramentas(Projeto(raiz, pasta.newFolder("saidas"))) }
    private fun escreve(nome: String, texto: String) = raiz.resolve(nome).apply { parentFile.mkdirs(); writeText(texto) }
    private fun args(vararg p: Pair<String, Any>) = JsonObject(p.associate { (k, v) -> k to when (v) { is Int -> JsonPrimitive(v); is Boolean -> JsonPrimitive(v); else -> JsonPrimitive(v.toString()) } })
    private fun roda(nome: String, vararg p: Pair<String, Any>) = runBlocking { f.roda(nome, args(*p)).jsonPrimitive.content }
    private fun erro(nome: String, vararg p: Pair<String, Any>) = assertThrows(Exception::class.java) { roda(nome, *p) }.message.orEmpty()

    @Test fun `a lista de arquivos e a do Git`() {
        escreve(".gitignore", "*.log\n/so-na-raiz\npasta/\n!importante.log\ndocs/**/*.tmp\na\\ b\n[xy].txt\n{chave}\n# nada\n")
        escreve("src/.gitignore", "gerado.js\n!manter.log\n")
        for (n in listOf("a.log", "importante.log", "so-na-raiz", "src/so-na-raiz", "pasta/x", "src/pasta/y", "src/gerado.js", "gerado.js", "src/manter.log", "src/b.log", "docs/a/b.tmp", "docs/c.tmp", "c.tmp", "a b", "x.txt", "z.txt", "{chave}", "ação.js", "node_modules/m.js")) escreve(n, "x")
        fun git(vararg a: String) = ProcessBuilder("git", *a).directory(raiz).start().let { p -> p.inputStream.readBytes().decodeToString().also { p.waitFor() } }
        git("init", "-q")
        assertEquals(git("ls-files", "-coz", "--exclude-standard").split('\u0000').filter { it.isNotEmpty() }.sorted(), Arvore.arquivos(raiz).sorted())
    }

    @Test fun `busca com contexto, glob e limite`() {
        escreve("a.js", "um\ndois\ntrês\ndois\n"); escreve("b.txt", "dois"); escreve("bin", "dois\u0000")
        assertEquals("a.js:2: dois\na.js:4: dois\nb.txt:1: dois", roda("search", "pattern" to "dois"))
        assertEquals("a.js:1- um\na.js:2: dois\na.js:3- três\na.js:4: dois\na.js:5- ", roda("search", "pattern" to "^dois$", "glob" to "*.js", "context" to 1))
        assertEquals("No matches.", roda("search", "pattern" to "DOIS"))
        assertTrue("RE2" in erro("search", "pattern" to "(?=x)"))
    }

    @Test fun `uma expressao maldosa nao trava, e a busca e rapida`() {
        escreve("ruim.txt", "a".repeat(100_000) + "!")
        repeat(3000) { escreve("src/$it.kt", "class C$it {\n" + "  fun nada() = 0\n".repeat(60) + "}\n") }
        val ms = measureTimeMillis { assertEquals("No matches.", roda("search", "pattern" to "(a+)+$")) }
        assertTrue("levou $ms ms", ms < 10_000)
        repeat(3) { roda("search", "pattern" to "class C2999 ") }
        println("busca em 3 mil arquivos: ${measureTimeMillis { assertEquals("src/2999.kt:1: class C2999 {", roda("search", "pattern" to "class C2999 ")) }} ms")
    }

    @Test fun `edita, escreve e so sobrescreve o que foi lido`() {
        val a = escreve("a.js", "x\r\ny\r\n")
        assertEquals("a.js: 1 replacement(s).", roda("edit_file", "path" to "a.js", "old_text" to "x\ny", "new_text" to "z\nw"))
        assertEquals("z\r\nw\r\n", a.readText())
        escreve("b.js", "velho")
        assertTrue("not read" in erro("write_file", "path" to "b.js", "content" to "novo"))
        roda("read_file", "path" to "b.js")
        escreve("b.js", "mudou por fora")
        assertTrue("changed on disk" in erro("write_file", "path" to "b.js", "content" to "novo"))
        assertTrue("changed on disk" in erro("delete_file", "path" to "b.js"))
        roda("read_file", "path" to "b.js"); roda("write_file", "path" to "b.js", "content" to "novo")
        roda("write_file", "path" to "novo/c.js", "content" to "c")
        assertEquals(3, f.fotos.mudados().size)
        f.fotos.desfaz()
        assertEquals("x\r\ny\r\n", a.readText()); assertEquals("mudou por fora", raiz.resolve("b.js").readText()); assertFalse(raiz.resolve("novo/c.js").exists())
    }

    @Test fun `patch e tudo ou nada`() {
        val a = escreve("a.js", "um\n")
        val e = erro("apply_patch", "patch" to "*** Begin Patch\n*** Update File: a.js\n-um\n+dois\n*** Update File: a.js\n-nada\n+x\n*** End Patch")
        assertTrue(e, "Nothing was changed" in e); assertEquals("um\n", a.readText())
        assertEquals("Applied:\nM a.js -> b.js\nA c.js", roda("apply_patch", "patch" to "*** Begin Patch\n*** Update File: a.js\n*** Move to: b.js\n-um\n+dois\n*** Add File: c.js\n+c\n*** End Patch"))
        assertFalse(a.exists()); assertEquals("dois\n", raiz.resolve("b.js").readText())
    }

    @Test fun `os segredos do env nao aparecem`() {
        escreve(".env", "API_KEY=\"segredo-muito-grande\"\nMODO=dev\n"); escreve("a.js", "const k = 'segredo-muito-grande', m = 'dev';")
        assertTrue("secrets" in erro("read_file", "path" to ".env"))
        assertEquals("const k = '<SECRET:API_KEY>', m = 'dev';", roda("read_file", "path" to "a.js"))
        assertFalse("segredo-muito" in roda("shell", "command" to "cat .env"))
        assertTrue("1 files not searched" in roda("search", "pattern" to "API_KEY"))
    }

    @Test fun `dentro do projeto pelo disco, e nao so pelo texto`() {
        val p = f.projeto
        java.nio.file.Files.createSymbolicLink(raiz.resolve("fuga").toPath(), pasta.root.toPath())
        assertTrue(p.dentro("a/b/novo.js")); assertFalse(p.dentro("../x")); assertFalse(p.dentro("/etc/passwd")); assertFalse(p.dentro("fuga/x")); assertFalse(p.dentro("${raiz}2/x"))
    }

    @Test fun `shell devolve o codigo, corta a saida longa e mata os filhos`() = runBlocking {
        assertEquals("oi\nerro\n\n[exit code 3]", roda("shell", "command" to "echo oi; echo erro >&2; exit 3"))
        assertTrue("characters omitted" in roda("shell", "command" to "seq 1 20000"))
        val inicio = System.currentTimeMillis()
        assertTrue("in the background as c1" in roda("shell", "command" to "(sleep 2; touch vivo) & echo oi; sleep 20", "timeout_s" to 1))
        assertEquals("(no new output)", roda("background_command", "id" to "c1").lines()[0])
        assertTrue("[c1: stopped by you]" in roda("background_command", "id" to "c1", "stop" to true))
        assertTrue("[c2: exit code 4]" in roda("shell", "command" to "sleep 3; echo fim; exit 4", "background" to true).let { roda("background_command", "id" to "c2", "wait_s" to 5) })
        val j = launch(Dispatchers.IO) { f.roda("shell", args("command" to "(sleep 2; touch vivo) & sleep 20")) }
        delay(300); j.cancelAndJoin()
        assertTrue(System.currentTimeMillis() - inicio < 9000)
        delay(2300)
        assertFalse("um filho sobreviveu", File(raiz, "vivo").exists())
    }

    @Test fun `argumentos invalidos`() {
        for ((bruto, dito) in listOf("{}" to "missing argument path", "{" to "not valid JSON", "[]" to "not valid JSON", "{\"path\":1}" to "must be string", "{\"path\":\"a\",\"offset\":\"1\"}" to "must be integer"))
            assertTrue(dito in assertThrows(IllegalArgumentException::class.java) { Ferramentas.valida("read_file", bruto) }.message!!)
    }
}
