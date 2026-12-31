package dev.newcodex.nucleo

import java.io.File
import java.io.InputStream
import java.util.zip.Inflater
import java.util.zip.InflaterInputStream
import org.junit.Assert.*
import org.junit.Rule
import org.junit.Test
import org.junit.rules.TemporaryFolder
import org.objectweb.asm.ClassReader
import org.objectweb.asm.ClassWriter
import org.objectweb.asm.commons.ClassRemapper
import org.objectweb.asm.commons.SimpleRemapper

/** O close() do Android 10, copiado do comportamento da libcore: acaba com o Inflater de quem quer que seja. */
open class LeitorDoAndroid(origem: InputStream, inflater: Inflater, tamanho: Int) : InflaterInputStream(origem, inflater, tamanho) {
    constructor(origem: InputStream, inflater: Inflater) : this(origem, inflater, 512)
    private var fechado = false
    override fun close() { if (!fechado) { fechado = true; inf.end(); `in`.close() } }
}

/** O JGit com o leitor trocado, como o build do app faz: assim um defeito que só há no Android aparece aqui. */
private class Trocado(private val leitor: String) : ClassLoader(Trocado::class.java.classLoader) {
    override fun loadClass(name: String, resolve: Boolean): Class<*> = synchronized(getClassLoadingLock(name)) {
        val nosso = name.startsWith("org.eclipse.jgit.") || name.startsWith("dev.newcodex.nucleo.Repositorio")
        if (!nosso) return super.loadClass(name, resolve)
        findLoadedClass(name) ?: run {
            val w = ClassWriter(0)
            ClassReader(parent.getResourceAsStream(name.replace('.', '/') + ".class")!!.use { it.readBytes() }).accept(ClassRemapper(w, SimpleRemapper(if (name.startsWith("org.")) mapOf("java/util/zip/InflaterInputStream" to leitor) else emptyMap())), 0)
            w.toByteArray().let { defineClass(name, it, 0, it.size) }
        }
    }
    override fun getResource(name: String): java.net.URL? = parent.getResource(name)
}

class ComoAndroidTest {
    @get:Rule val pasta = TemporaryFolder()

    private fun clonaCom(leitor: String, origem: File, para: File) {
        val c = Trocado(leitor).loadClass("dev.newcodex.nucleo.Repositorio")
        val companheiro = c.getField("Companion").get(null)
        val m = companheiro.javaClass.methods.first { it.name == "clona" }
        try { m.invoke(companheiro, origem.toURI().toString(), para, null, { _: Int -> }) } catch (e: java.lang.reflect.InvocationTargetException) { throw e.targetException }
    }

    @Test fun `repositorio com arquivo grande baixa no Android`() {
        val origem = pasta.newFolder("origem")
        val r = java.util.Random(1)
        repeat(3) { i -> origem.resolve("grande$i.bin").writeBytes(ByteArray(5_000_000 + i).also(r::nextBytes)) }
        repeat(20) { origem.resolve("p$it.txt").writeText("arquivo $it\n".repeat(50)) }
        ProcessBuilder("sh", "-c", "git init -q -b main; git add .; git -c user.name=a -c user.email=a@a commit -qm um").directory(origem).start().waitFor()
        val erro = runCatching { clonaCom("dev/newcodex/nucleo/LeitorDoAndroid", origem, pasta.root.resolve("quebra")) }.exceptionOrNull()
        assertNotNull("sem a troca, quebra como no celular: Inflater has been closed", erro)
        val bom = pasta.root.resolve("bom")
        clonaCom("dev/newcodex/nucleo/LeitorQuePoupa", origem, bom)
        for (f in origem.listFiles()!!.filter { it.isFile }) assertArrayEquals(f.name, f.readBytes(), bom.resolve(f.name).readBytes())
    }
}
