package dev.newcodex.nucleo

import java.io.File
import java.io.IOException
import java.io.InputStream
import java.nio.file.FileVisitResult
import java.nio.file.Files
import java.nio.file.LinkOption.NOFOLLOW_LINKS
import java.nio.file.Path
import java.nio.file.SimpleFileVisitor
import java.nio.file.StandardCopyOption.COPY_ATTRIBUTES
import java.nio.file.attribute.BasicFileAttributes
import java.util.zip.ZipEntry
import java.util.zip.ZipFile
import java.util.zip.ZipOutputStream

/** O tipo de um arquivo e o jeito de mostrá-lo. A extensão diz quase tudo; quando ela falta ou mente, valem os primeiros bytes. */
class Tipo(val mime: String, val jeito: Jeito) {
    enum class Jeito { TEXTO, MARKDOWN, HTML, SVG, TABELA, IMAGEM, PDF, VIDEO, AUDIO, ZIP, FONTE, BANCO, BINARIO }
    companion object {
        private val POR_EXTENSAO = HashMap<String, Tipo>().apply {
            fun poe(j: Jeito, vararg l: String) = l.forEach { x -> val (e, m) = x.split('='); e.split(' ').forEach { put(it, Tipo(m, j)) } }
            poe(Jeito.MARKDOWN, "md markdown mdx=text/markdown"); poe(Jeito.HTML, "html htm xhtml=text/html"); poe(Jeito.SVG, "svg=image/svg+xml"); poe(Jeito.TABELA, "csv=text/csv", "tsv=text/tab-separated-values")
            poe(Jeito.IMAGEM, "png=image/png", "jpg jpeg jfif=image/jpeg", "webp=image/webp", "gif=image/gif", "bmp=image/bmp", "ico=image/x-icon", "heic heif=image/heic", "avif=image/avif"); poe(Jeito.PDF, "pdf=application/pdf")
            poe(Jeito.VIDEO, "mp4 m4v=video/mp4", "webm=video/webm", "mkv=video/x-matroska", "3gp=video/3gpp", "mov=video/quicktime"); poe(Jeito.AUDIO, "mp3=audio/mpeg", "ogg oga opus=audio/ogg", "wav=audio/wav", "m4a aac=audio/mp4", "flac=audio/flac", "mid midi=audio/midi")
            poe(Jeito.ZIP, "zip=application/zip", "jar=application/java-archive", "apk=application/vnd.android.package-archive", "aab epub cbz whl=application/zip", "docx=application/vnd.openxmlformats-officedocument.wordprocessingml.document", "xlsx=application/vnd.openxmlformats-officedocument.spreadsheetml.sheet", "pptx=application/vnd.openxmlformats-officedocument.presentationml.presentation", "odt=application/vnd.oasis.opendocument.text")
            poe(Jeito.FONTE, "ttf=font/ttf", "otf=font/otf"); poe(Jeito.BANCO, "db sqlite sqlite3=application/vnd.sqlite3")
            poe(Jeito.TEXTO, "txt log=text/plain", "json jsonl webmanifest map=application/json", "js mjs cjs jsx=text/javascript", "ts tsx=text/typescript", "css=text/css", "xml=text/xml", "yml yaml=application/yaml", "sh bash=application/x-sh", "py=text/x-python", "kt kts=text/x-kotlin", "java=text/x-java", "c h=text/x-c", "cpp hpp cc=text/x-c++", "rs=text/x-rust", "go=text/x-go", "php=text/x-php", "rb=text/x-ruby", "sql=application/sql", "toml=application/toml")
            poe(Jeito.BINARIO, "gz tgz=application/gzip", "tar=application/x-tar", "7z=application/x-7z-compressed", "rar=application/vnd.rar", "woff=font/woff", "woff2=font/woff2", "wasm=application/wasm", "glb=model/gltf-binary", "so o a bin exe dll class dex pyc=application/octet-stream")
        }
        /** Olha o disco: fora da thread principal. */
        fun de(f: File): Tipo {
            val e = f.name.substringAfterLast('.', "").lowercase(); val t = POR_EXTENSAO[e]
            val b = runCatching { f.inputStream().use { i -> val x = ByteArray(4096); val n = i.read(x); if (n <= 0) ByteArray(0) else x.copyOf(n) } }.getOrNull() ?: return t ?: Tipo("application/octet-stream", Jeito.BINARIO)
            val m = magico(b)
            if (t != null) return if (t.jeito in setOf(Jeito.TEXTO, Jeito.MARKDOWN, Jeito.HTML, Jeito.TABELA) && 0.toByte() in b) m ?: Tipo("application/octet-stream", Jeito.BINARIO) // ".ts" também é vídeo, e ".map" qualquer coisa
                else if (t.jeito == Jeito.BANCO && m == null) Tipo("application/octet-stream", Jeito.BINARIO) else if (m != null && t.jeito == Jeito.IMAGEM) m else t
            return m ?: if (ehTexto(b)) Tipo("text/plain", Jeito.TEXTO) else Tipo("application/octet-stream", Jeito.BINARIO)
        }
        private fun magico(b: ByteArray): Tipo? {
            fun c(de: Int, s: String) = b.size >= de + s.length && s.indices.all { b[de + it] == s[it].code.toByte() }
            return when { c(0, "\u0089PNG") -> POR_EXTENSAO["png"]; b.size > 2 && b[0] == 0xff.toByte() && b[1] == 0xd8.toByte() && b[2] == 0xff.toByte() -> POR_EXTENSAO["jpg"]; c(0, "GIF8") -> POR_EXTENSAO["gif"]; c(0, "RIFF") && c(8, "WEBP") -> POR_EXTENSAO["webp"]; c(0, "RIFF") && c(8, "WAVE") -> POR_EXTENSAO["wav"]
                c(4, "ftypavif") -> POR_EXTENSAO["avif"]; c(4, "ftyphei") || c(4, "ftypmif1") -> POR_EXTENSAO["heic"]; c(4, "ftypM4A") -> POR_EXTENSAO["m4a"]; c(4, "ftyp") -> POR_EXTENSAO["mp4"]; c(0, "%PDF-") -> POR_EXTENSAO["pdf"]; c(0, "PK\u0003\u0004") -> POR_EXTENSAO["zip"]; c(0, "SQLite format 3") -> POR_EXTENSAO["db"]
                c(0, "OggS") -> POR_EXTENSAO["ogg"]; c(0, "ID3") -> POR_EXTENSAO["mp3"]; c(0, "fLaC") -> POR_EXTENSAO["flac"]; c(0, "OTTO") -> POR_EXTENSAO["otf"]; b.size > 3 && b[0] == 0x1f.toByte() && b[1] == 0x8b.toByte() -> POR_EXTENSAO["gz"]; b.size > 3 && b[0] == 0x1a.toByte() && b[1] == 0x45.toByte() && b[2] == 0xdf.toByte() -> POR_EXTENSAO["mkv"]; else -> null }
        }
        /** UTF-8 sem zeros; um caractere cortado no fim do pedaço não conta. */
        internal fun ehTexto(b: ByteArray): Boolean { if (0.toByte() in b) return false; for (corta in 0..3) if (b.size >= corta && runCatching { b.decodeToString(0, b.size - corta, true) }.isSuccess) return true; return false }
    }
}

/** O que o explorador faz com os arquivos. Nenhuma ligação é seguida: apagar uma nunca apaga o que está do outro lado. Tudo aqui usa o disco. */
class Explorador(private val lixeira: File) {
    enum class Ordem { NOME, DATA, TAMANHO, TIPO }
    class Linha(val f: File, val pasta: Boolean, val ligacao: Boolean, val tamanho: Long, val quando: Long)
    class Apagado(val de: File, internal val em: File)

    fun lista(pasta: File, ordem: Ordem = Ordem.NOME, ocultos: Boolean = true, contrario: Boolean = false): List<Linha> {
        val l = pasta.listFiles().orEmpty().filter { ocultos || !it.name.startsWith(".") }.map { f -> Linha(f, f.isDirectory, Files.isSymbolicLink(f.toPath()), f.length(), f.lastModified()) }
        val nome = Comparator<Linha> { a, b -> natural(a.f.name, b.f.name) }
        val por = when (ordem) { Ordem.NOME -> nome; Ordem.DATA -> compareByDescending<Linha> { it.quando }.then(nome); Ordem.TAMANHO -> compareByDescending<Linha> { it.tamanho }.then(nome); Ordem.TIPO -> compareBy<Linha> { it.f.extension.lowercase() }.then(nome) }
        return l.sortedWith(compareByDescending<Linha> { it.pasta }.then(if (contrario) por.reversed() else por))
    }

    /** Copia ou move para dentro de `para`. Um nome que já existe ganha um número: nada é escrito por cima. */
    fun leva(quais: List<File>, para: File, move: Boolean): List<File> {
        val destino = para.canonicalFile; if (!destino.isDirectory) throw PedidoRuim("not a folder", "nao_pasta")
        for (f in quais) if (f.isDirectory && !Files.isSymbolicLink(f.toPath()) && destino.toPath().startsWith(f.canonicalFile.toPath())) throw DentroDeSi(f.name)
        return quais.mapNotNull { f ->
            if (!existe(f)) return@mapNotNull null
            if (move && f.parentFile?.canonicalFile == destino) return@mapNotNull f // já está lá
            val novo = livre(destino.resolve(f.name))
            if (move) renomeiaOuLeva(f, novo) else copia(f.toPath(), novo.toPath())
            novo
        }
    }
    class DentroDeSi(val nome: String) : IOException("a folder cannot go inside itself"), ErroDito { override val chave = "dentro"; override val args get() = listOf(nome) }

    fun renomeia(f: File, nome: String): File { val n = nomeValido(nome); val novo = f.resolveSibling(n); if (novo == f) return f; if (existe(novo) && !novo.path.equals(f.path, true)) throw JaExiste(n); if (!f.renameTo(novo)) throw FalhaDita("could not rename", "renomear"); return novo }
    fun cria(pasta: File, nome: String, ehPasta: Boolean): File {
        val partes = nome.trim().trim('/').split('/').map(::nomeValido) // "src/util/a.js" cria as pastas do caminho
        val f = partes.fold(pasta) { p, n -> p.resolve(n) }; if (existe(f)) throw JaExiste(partes.last())
        if (ehPasta) { if (!f.mkdirs()) throw FalhaDita("could not create the folder", "criar_pasta") } else { f.parentFile!!.mkdirs(); if (!f.createNewFile()) throw FalhaDita("could not create the file", "criar_arquivo") }
        return f
    }
    class JaExiste(val nome: String) : IOException("$nome already exists"), ErroDito { override val chave = "existe"; override val args get() = listOf(nome) }
    class NomeRuim : IOException("invalid name"), ErroDito { override val chave = "nome_ruim"; override val args = emptyList<String>() }
    private fun nomeValido(n: String): String { val t = n.trim(); if (t.isEmpty() || t == "." || t == ".." || t.length > 200 || t.any { it == '/' || it < ' ' }) throw NomeRuim(); return t }

    /** Vai para a lixeira, de onde dá para voltar. */
    fun apaga(quais: List<File>): List<Apagado> = quais.filter(::existe).map { f -> val em = lixeira.apply { mkdirs() }.resolve("${System.nanoTime()}-${f.name}".take(240)); renomeiaOuLeva(f, em); Apagado(f, em) }
    fun restaura(l: List<Apagado>) = l.forEach { a -> if (existe(a.em)) { a.de.parentFile?.mkdirs(); renomeiaOuLeva(a.em, livre(a.de)) } }
    /** Some com o que está na lixeira há mais que isto. */
    fun esvazia(idade: Long = 0) { for (f in lixeira.listFiles().orEmpty()) if (idade == 0L || (f.name.substringBefore('-').toLongOrNull()?.let { System.nanoTime() - it }?.let { it < 0 || it / 1_000_000 > idade } != false)) some(f.toPath()) }

    /** Arquivos, pastas e bytes. */
    fun mede(f: File): Triple<Int, Int, Long> { var a = 0; var p = 0; var b = 0L; anda(f.toPath()) { x, s -> if (s.isDirectory) { if (x != f.toPath()) p++ } else { a++; b += s.size() } }; return Triple(a, p, b) }

    fun compacta(quais: List<File>, para: File): File {
        val novo = livre(para)
        try { ZipOutputStream(novo.outputStream().buffered()).use { z -> for (f in quais) { val base = f.parentFile!!.toPath(); anda(f.toPath()) { x, s -> if (x == novo.toPath() || s.isSymbolicLink) return@anda; z.putNextEntry(ZipEntry(base.relativize(x).toString() + if (s.isDirectory) "/" else "")); if (s.isRegularFile) Files.copy(x, z); z.closeEntry() } } } } catch (e: Throwable) { novo.delete(); throw e }
        return novo
    }
    class DoZip(val nome: String, val pasta: Boolean, val tamanho: Long)
    fun olhaZip(f: File): List<DoZip> = ZipFile(f).use { z -> z.entries().asSequence().take(20_000).map { DoZip(it.name, it.isDirectory, it.size) }.toList() }.sortedBy { it.nome }
    fun leDoZip(f: File, nome: String, para: File): File = ZipFile(f).use { z -> val e = z.getEntry(nome) ?: throw FalhaDita("not in the archive", "fora_do_zip"); para.parentFile!!.mkdirs(); z.getInputStream(e).use { i -> escreve(i, para, 200_000_000) }; para }
    /** Abre .zip, .tar, .tar.gz e .tgz numa pasta nova ao lado. Um caminho que sairia dela é recusado, e uma bomba para no limite. */
    fun extrai(f: File): File {
        val nome = f.name.lowercase().let { n -> val s = listOf(".tar.gz", ".tgz", ".tar").firstOrNull { n.endsWith(it) }; if (s != null) f.name.dropLast(s.length) else f.nameWithoutExtension }.ifEmpty { "arquivos" }
        val para = livre(f.resolveSibling(nome)); para.mkdirs(); val topo = para.canonicalFile.toPath()
        try {
            if (f.name.lowercase().let { it.endsWith(".tar") || it.endsWith(".tgz") || it.endsWith(".tar.gz") }) f.inputStream().buffered().use { e -> Tar.extrai(if (f.name.endsWith(".tar", true)) e else java.util.zip.GZIPInputStream(e), para) }
            else ZipFile(f).use { z -> var total = 0L; var n = 0; for (e in z.entries()) {
                val x = topo.resolve(e.name.replace('\\', '/')).normalize(); if (!x.startsWith(topo)) throw FalhaDita("bad path in the archive: ${e.name}", "caminho_ruim", e.name)
                if (++n > 100_000) throw FalhaDita("too many files", "arquivos_demais")
                if (e.isDirectory) Files.createDirectories(x) else { Files.createDirectories(x.parent); total += z.getInputStream(e).use { escreve(it, x.toFile(), 2_000_000_000 - total) } }
            } }
        } catch (e: Throwable) { some(para.toPath()); throw e }
        return para
    }
    private fun escreve(e: InputStream, f: File, limite: Long): Long { var t = 0L; f.outputStream().use { s -> val b = ByteArray(65536); while (true) { val n = e.read(b); if (n < 0) break; t += n; if (t > limite) throw FalhaDita("too large", "grande_demais"); s.write(b, 0, n) } }; return t }

    /** Pelo nome, na pasta e abaixo dela. */
    fun procura(pasta: File, texto: String, ocultos: Boolean, maximo: Int = 300, parou: () -> Boolean = { false }): List<Linha> {
        val palavras = texto.lowercase().split(' ').filter { it.isNotEmpty() }; if (palavras.isEmpty()) return emptyList()
        val s = ArrayList<Linha>(); val topo = pasta.toPath()
        Files.walkFileTree(topo, object : SimpleFileVisitor<Path>() {
            fun ve(p: Path, a: BasicFileAttributes) { val r = topo.relativize(p).toString().lowercase(); if (p != topo && palavras.all { it in r } && palavras.any { it in p.fileName.toString().lowercase() }) s += Linha(p.toFile(), a.isDirectory, a.isSymbolicLink, a.size(), a.lastModifiedTime().toMillis()) }
            override fun preVisitDirectory(dir: Path, a: BasicFileAttributes): FileVisitResult { if (parou() || s.size >= maximo) return FileVisitResult.TERMINATE; val n = dir.fileName?.toString().orEmpty(); if (dir != topo && (n == ".git" || n == "node_modules" || (!ocultos && n.startsWith(".")))) return FileVisitResult.SKIP_SUBTREE; ve(dir, a); return FileVisitResult.CONTINUE }
            override fun visitFile(p: Path, a: BasicFileAttributes): FileVisitResult { if (ocultos || !p.fileName.toString().startsWith(".")) ve(p, a); return if (s.size >= maximo) FileVisitResult.TERMINATE else FileVisitResult.CONTINUE }
            override fun visitFileFailed(p: Path, e: IOException) = FileVisitResult.CONTINUE
        })
        return s.sortedWith(compareBy<Linha> { !it.f.name.lowercase().startsWith(palavras[0]) }.thenBy { it.f.path.length })
    }

    /** O nome, ou o primeiro com número que esteja livre: "a.txt", "a (2).txt". */
    fun livre(f: File): File { if (!existe(f)) return f; val p = f.name.lastIndexOf('.').takeIf { it > 0 } ?: f.name.length; val (n, e) = f.name.substring(0, p) to f.name.substring(p); return generateSequence(2) { it + 1 }.map { f.resolveSibling("$n ($it)$e") }.first { !existe(it) } }

    private fun existe(f: File) = Files.exists(f.toPath(), NOFOLLOW_LINKS)
    private fun renomeiaOuLeva(de: File, para: File) { if (!de.renameTo(para)) { copia(de.toPath(), para.toPath()); some(de.toPath()) } }
    private fun copia(de: Path, para: Path) { try { anda(de) { x, a -> val y = para.resolve(de.relativize(x).toString()); if (a.isDirectory) Files.createDirectories(y) else Files.copy(x, y, COPY_ATTRIBUTES, NOFOLLOW_LINKS) } } catch (e: Throwable) { some(para); throw e } }
    private fun anda(p: Path, ve: (Path, BasicFileAttributes) -> Unit) { Files.walkFileTree(p, object : SimpleFileVisitor<Path>() {
        override fun preVisitDirectory(dir: Path, a: BasicFileAttributes): FileVisitResult { ve(dir, a); return FileVisitResult.CONTINUE }
        override fun visitFile(f: Path, a: BasicFileAttributes): FileVisitResult { ve(f, a); return FileVisitResult.CONTINUE }
    }) }
    private fun some(p: Path) { if (!Files.exists(p, NOFOLLOW_LINKS)) return; Files.walkFileTree(p, object : SimpleFileVisitor<Path>() {
        override fun visitFile(f: Path, a: BasicFileAttributes): FileVisitResult { Files.delete(f); return FileVisitResult.CONTINUE }
        override fun postVisitDirectory(d: Path, e: IOException?): FileVisitResult { Files.delete(d); return FileVisitResult.CONTINUE }
    }) }

    companion object {
        /** "a2" antes de "a10", sem diferença de maiúsculas. */
        fun natural(a: String, b: String): Int {
            var i = 0; var j = 0
            while (i < a.length && j < b.length) {
                if (a[i] in '0'..'9' && b[j] in '0'..'9') {
                    var x = i; while (x < a.length && a[x] in '0'..'9') x++; var y = j; while (y < b.length && b[y] in '0'..'9') y++
                    val m = a.substring(i, x).trimStart('0'); val n = b.substring(j, y).trimStart('0'); val c = if (m.length != n.length) m.length - n.length else m.compareTo(n); if (c != 0) return c; i = x; j = y
                } else { val c = a[i].lowercaseChar().compareTo(b[j].lowercaseChar()); if (c != 0) return c; i++; j++ }
            }
            return (a.length - i).compareTo(b.length - j).let { if (it != 0) it else a.compareTo(b) }
        }
        /** Linhas de um CSV, com aspas e quebras dentro delas. O separador é o que mais aparece na primeira linha. */
        fun csv(t: String, maximo: Int = 2000): List<List<String>> {
            val sep = t.lineSequence().firstOrNull().orEmpty().let { l -> listOf(',', ';', '\t', '|').maxBy { c -> l.count { it == c } } }
            val s = ArrayList<List<String>>(); var l = ArrayList<String>(); val b = StringBuilder(); var aspas = false; var i = 0
            fun fecha() { l += b.toString(); b.clear() }
            while (i < t.length && s.size < maximo) { val c = t[i]
                if (aspas) { if (c == '"') { if (t.getOrNull(i + 1) == '"') { b.append('"'); i++ } else aspas = false } else b.append(c) }
                else if (c == '"' && b.isEmpty()) aspas = true else if (c == sep) fecha() else if (c == '\n') { fecha(); s += l; l = ArrayList() } else if (c != '\r') b.append(c)
                i++ }
            if (s.size < maximo && (b.isNotEmpty() || l.isNotEmpty())) { fecha(); s += l }
            return s
        }
        /** Bytes como num editor hexadecimal: endereço, hexadecimal e texto. */
        fun hexa(b: ByteArray, de: Long = 0): List<String> = b.asList().chunked(8).mapIndexed { i, l -> "%06x  %s  %s".format(de + i * 8, l.joinToString(" ") { "%02x".format(it) }.padEnd(23), l.joinToString("") { val c = it.toInt() and 255; if (c in 32..126) c.toChar().toString() else "·" }) }
    }
}

/** Apaga a pasta inteira sem seguir ligações: `deleteRecursively` entraria numa que aponta para fora e apagaria o que está lá. */
fun File.apagaTudo(): Boolean = runCatching {
    val p = toPath()
    if (Files.exists(p, NOFOLLOW_LINKS)) Files.walkFileTree(p, object : SimpleFileVisitor<Path>() {
        override fun visitFile(f: Path, a: BasicFileAttributes): FileVisitResult { Files.deleteIfExists(f); return FileVisitResult.CONTINUE }
        override fun visitFileFailed(f: Path, e: java.io.IOException) = FileVisitResult.CONTINUE
        override fun postVisitDirectory(d: Path, e: java.io.IOException?): FileVisitResult { runCatching { Files.deleteIfExists(d) }; return FileVisitResult.CONTINUE }
    })
    !Files.exists(p, NOFOLLOW_LINKS)
}.getOrDefault(false)
