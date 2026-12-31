package dev.newcodex.nucleo

import java.io.InputStream
import java.io.OutputStream

/** O que o JGit chama e só existe do Android 13 em diante. O build do app troca as chamadas dele por estas (app/build.gradle.kts). */
object Antigo {
    @JvmStatic fun transferTo(de: InputStream, para: OutputStream): Long = de.copyTo(para, 16_384)
}
