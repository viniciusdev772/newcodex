package dev.newcodex.nucleo

import java.io.InputStream
import java.io.OutputStream
import java.util.zip.Inflater
import java.util.zip.InflaterInputStream

/** O que no Android é diferente do Java para o qual o JGit foi escrito. O build do app troca as chamadas dele por estas (app/build.gradle.kts). */
object Antigo {
    /** InputStream.transferTo só existe do Android 13 em diante. */
    @JvmStatic fun transferTo(de: InputStream, para: OutputStream): Long = de.copyTo(para, 16_384)
}

/**
 * No Android, fechar um InflaterInputStream destrói até o Inflater que veio de fora (libcore, b/26462400). O JGit guarda os dele para usar de
 * novo, e o seguinte falhava com "Inflater has been closed": baixar um repositório com arquivo grande nunca terminava. Este só fecha a origem.
 */
open class LeitorQuePoupa(origem: InputStream, inflater: Inflater, tamanho: Int) : InflaterInputStream(origem, inflater, tamanho) {
    constructor(origem: InputStream, inflater: Inflater) : this(origem, inflater, 512)
    private var fechado = false
    override fun close() { if (!fechado) { fechado = true; `in`.close() } }
}
