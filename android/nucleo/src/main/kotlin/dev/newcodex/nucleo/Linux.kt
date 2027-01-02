package dev.newcodex.nucleo

import java.io.EOFException
import java.io.File
import java.io.IOException
import java.io.InputStream
import java.security.MessageDigest
import java.util.zip.GZIPInputStream
import kotlinx.coroutines.*
import okhttp3.OkHttpClient
import okhttp3.Request

/**
 * Um Linux de verdade no celular: o Alpine, aberto pelo proot, que vem no APK como biblioteca. Android não deixa executar o que o app
 * baixou; o proot carrega cada programa pelo seu próprio carregador, que veio no APK, e por isso funciona com as regras atuais.
 * `nativos`: onde o Android pôs as bibliotecas do app. `dono`: o que só o proot do Termux tem (o dos testes é o do Debian).
 */
class Linux(private val base: File, private val nativos: File, private val arquitetura: String, private val proot: File = nativos.resolve("libproot.so"), private val dono: Boolean = true, private val outras: List<File> = emptyList()) : Ambiente {
    companion object {
        const val VERSAO = "3.25.1"
        /** As somas que o Alpine publica em latest-releases.yaml: um arquivo diferente não é instalado. */
        val SOMAS = mapOf("aarch64" to "ec3045bc27d4fdb0a6f4405f7f8a71058477832225c03f853f062e949d442964", "armv7" to "8613f913a130001b88e2477f6c032da5c170eb7854aff9a5f3e25c6225235469", "x86_64" to "b1382140c8e6c1b83d2aa7a1e2f1ea96d049110e9e75f79ea64af63ec0fa5a53")
        class Pacote(val id: String, val nome: String, val apk: String, val prova: String)
        /** O que se instala com um toque. `prova`: o programa que mostra que já está lá. */
        val PACOTES = listOf(
            Pacote("base", "Git, curl, bash", "git curl bash openssh-client ripgrep jq zip unzip", "usr/bin/git"), Pacote("node", "Node.js, npm", "nodejs npm", "usr/bin/node"), Pacote("python", "Python, pip", "python3 py3-pip", "usr/bin/python3"),
            Pacote("c", "C, C++, CMake", "build-base cmake", "usr/bin/gcc"), Pacote("go", "Go", "go", "usr/bin/go"), Pacote("rust", "Rust, Cargo", "rust cargo", "usr/bin/cargo"),
            Pacote("java", "Java 21", "openjdk21-jdk", "usr/lib/jvm/java-21-openjdk/bin/java"), Pacote("php", "PHP, Composer", "php composer", "usr/bin/composer"), Pacote("ruby", "Ruby", "ruby ruby-dev", "usr/bin/ruby"), Pacote("sqlite", "SQLite, PostgreSQL (psql)", "sqlite postgresql-client", "usr/bin/sqlite3"),
        )
        /** Só para a tela em segundo plano (TelaEscondida.kt): não aparece na lista nem é dito ao modelo. */
        val ADB = Pacote("adb", "adb", "android-tools-adb", "usr/bin/adb")
        /** O texto de uma foto de tela (`read_image`). Também instalado só quando é usado. */
        val OCR = Pacote("ocr", "Tesseract", "tesseract-ocr tesseract-ocr-data-por tesseract-ocr-data-eng tesseract-ocr-data-spa", "usr/bin/tesseract")
    }
    val raiz = base.resolve("alpine")
    private val falsos = base.resolve("proc")
    private val rascunho = base.resolve("tmp")
    val servePara get() = arquitetura in SOMAS && proot.canExecute()
    val instalado get() = raiz.resolve(".pronto").isFile
    /** O Claude Code e os outros não têm versão de 32 bits. */
    fun aceita(@Suppress("UNUSED_PARAMETER") a: Agente) = arquitetura != "armv7"
    fun tem(p: Pacote) = raiz.resolve(p.prova).let { it.exists() || java.nio.file.Files.isSymbolicLink(it.toPath()) }

    /** Baixa, confere e abre. Ou fica inteiro, ou não fica nada. */
    suspend fun instala(http: OkHttpClient = clienteHttp, anda: (Int) -> Unit = {}) {
        val soma = SOMAS[arquitetura] ?: throw FalhaDita("no Linux for $arquitetura", "sem_linux", arquitetura)
        val url = "https://dl-cdn.alpinelinux.org/alpine/v${VERSAO.substringBeforeLast('.')}/releases/$arquitetura/alpine-minirootfs-$VERSAO-$arquitetura.tar.gz"
        val novo = base.resolve("novo"); val pacote = base.resolve("baixando")
        withContext(Dispatchers.IO) { novo.apagaTudo(); base.mkdirs() }
        try {
            http.usa(Request.Builder().url(url).header("user-agent", AGENTE).build()) { r ->
                if (!r.isSuccessful) throw FalhaDita("HTTP ${r.code}", "http", r.code)
                val total = r.body.contentLength(); var lido = 0L; val d = MessageDigest.getInstance("SHA-256")
                pacote.outputStream().use { s -> val b = ByteArray(65536); val e = r.body.byteStream(); while (true) { val n = e.read(b); if (n < 0) break; s.write(b, 0, n); d.update(b, 0, n); lido += n; if (total > 0) anda((lido * 100 / total).toInt()) } }
                if (d.digest().joinToString("") { "%02x".format(it) } != soma) throw FalhaDita("the download does not match the checksum published by Alpine", "soma_alpine")
            }
            withContext(Dispatchers.IO) {
                pacote.inputStream().buffered(65536).use { Tar.extrai(GZIPInputStream(it, 65536), novo) }
                prepara(novo)
                raiz.apagaTudo()
                if (!novo.renameTo(raiz)) throw FalhaDita("could not finish the installation", "instalacao")
                raiz.resolve(".pronto").writeText(VERSAO)
            }
        } finally { withContext(NonCancellable + Dispatchers.IO) { pacote.delete(); novo.apagaTudo() } }
    }
    private fun prepara(r: File) {
        // O Android não diz ao Linux que DNS usar.
        r.resolve("etc/resolv.conf").apply { delete(); writeText("nameserver 1.1.1.1\nnameserver 8.8.8.8\n") }
        r.resolve("etc/hosts").writeText("127.0.0.1 localhost\n::1 localhost\n")
        r.resolve("etc/profile.d/newcodex.sh").writeText("export PIP_BREAK_SYSTEM_PACKAGES=1 PIP_ROOT_USER_ACTION=ignore PYTHONDONTWRITEBYTECODE=1 npm_config_update_notifier=false GOMAXPROCS=4 UV_LINK_MODE=copy\n")
        r.resolve("tmp").mkdirs()
    }
    /** Onde um programa do terminal deixa o endereço que quer abrir no navegador do celular. */
    val pedidos get() = raiz.resolve("root/.newcodex")
    /** O que o terminal da pessoa precisa achar lá dentro. Escrito a cada aba, para quem já tinha o Linux também receber. */
    fun preparaTerminal() {
        pedidos.mkdirs()
        // O caminho do projeto é comprido demais para a largura do celular. O Claude Code pede o bash em SHELL e, no Alpine, o ripgrep do sistema.
        raiz.resolve(DO_TERMINAL.drop(1)).apply { parentFile?.mkdirs() }.writeText("export BROWSER=xdg-open USE_BUILTIN_RIPGREP=0 PS1='\\[\\e]0;\\W\\a\\]\\W \\$ '\ncase \":\$PATH:\" in *:/root/.local/bin:*) ;; *) export PATH=\"\$PATH:/root/.local/bin:/root/.cargo/bin\" ;; esac\n[ ! -x /bin/bash ] || export SHELL=/bin/bash\ncommand -v codex >/dev/null 2>&1 || alias codex='${Agente.CODEX}'\n")
        raiz.resolve("usr/local/bin/xdg-open").apply { parentFile?.mkdirs(); writeText("#!/bin/sh\n# Abre no navegador do celular (NewCodex).\nprintf '%s\\n' \"\$1\" > /root/.newcodex/abrir\n"); setExecutable(true, false) }
    }
    fun remove() { base.apagaTudo() }
    /** Em bytes. Percorre tudo: fora da thread principal. */
    fun tamanho(): Long = raiz.walkTopDown().onEnter { !java.nio.file.Files.isSymbolicLink(it.toPath()) }.filter { it.isFile }.sumOf { it.length() }

    /** O Android esconde estes arquivos do app, e programas como o Node e o top param sem eles. */
    private fun doProc(): List<String> {
        val f = mapOf("stat" to "cpu  1000 0 1000 10000 0 0 0 0 0 0\ncpu0 1000 0 1000 10000 0 0 0 0 0 0\nintr 1\nctxt 1\nbtime 1700000000\nprocesses 1\nprocs_running 1\nprocs_blocked 0\n", "loadavg" to "0.10 0.10 0.10 1/100 1000\n", "uptime" to "10000.00 40000.00\n", "version" to "Linux version 6.6.0 (newcodex) #1 SMP PREEMPT\n", "vmstat" to "nr_free_pages 100000\n")
        return f.filter { (n, _) -> runCatching { File("/proc/$n").inputStream().use { it.read() } }.isFailure }.flatMap { (n, t) -> val a = falsos.resolve(n); if (!a.isFile) { falsos.mkdirs(); a.writeText(t) }; listOf("-b", "$a:/proc/$n") }
    }

    /** A pasta do projeto aparece no mesmo endereço: o caminho que uma ferramenta diz vale na outra. O resto do app não aparece lá dentro. */
    override fun programa(comando: String, pasta: File, mais: List<File>): List<String> = buildList {
        rascunho.mkdirs()
        add(proot.path)
        if (dono) addAll(listOf("--link2symlink", "--sysvipc", "--kill-on-exit", "-L"))
        addAll(listOf("-0", "-r", raiz.path, "-b", "/dev", "-b", "/proc", "-b", "/sys", "-b", "/dev/urandom:/dev/random", "-b", "/proc/self/fd:/dev/fd", "-b", "${raiz.path}/tmp:/dev/shm"))
        addAll(doProc())
        for (o in outras + mais) if (o.isDirectory) addAll(listOf("-b", o.path)) // skills e saídas guardadas, no endereço que o modelo conhece
        addAll(listOf("-b", pasta.path, "-w", pasta.path))
        addAll(listOf("/usr/bin/env", "-i", "HOME=/root", "USER=root", "TERM=dumb", "LANG=C.UTF-8", "TMPDIR=/tmp", "PATH=/usr/local/sbin:/usr/local/bin:/usr/sbin:/usr/bin:/sbin:/bin:/root/.local/bin:/root/.cargo/bin", "TZ=${fuso()}", "/bin/sh", "-c", ". /etc/profile.d/newcodex.sh; $comando"))
    }
    override fun oficina() = if (instalado) raiz.resolve("opt/newcodex") to "/opt/newcodex" else null
    override fun rascunho() = java.util.UUID.randomUUID().toString().let { raiz.resolve("root/.newcodex/$it").apply { mkdirs() } to "/root/.newcodex/$it" }
    /** No formato POSIX, com o sinal ao contrário: não depende do pacote de fusos. */
    private fun fuso(): String { val s = java.util.TimeZone.getDefault().getOffset(System.currentTimeMillis()) / 60_000; return "<L>${if (s <= 0) "" else "-"}${Math.abs(s) / 60}:${"%02d".format(Math.abs(s) % 60)}" }
    override fun variaveis() = mapOf("PROOT_TMP_DIR" to rascunho.path) + if (!dono) emptyMap() else mapOf("PROOT_LOADER" to nativos.resolve("libproot-loader.so").path, "LD_LIBRARY_PATH" to nativos.path) + (nativos.resolve("libproot-loader32.so").takeIf { it.exists() }?.let { mapOf("PROOT_LOADER_32" to it.path) } ?: emptyMap())

    override fun paraModelo() = "# Shell\nCommands run as root in a Linux environment on the phone: Alpine $VERSAO ($arquitetura, musl, busybox sh), through proot. The project has the same path there. Installed: ${PACOTES.filter(::tem).joinToString { it.apk }.ifEmpty { "only the base system" }}. Install what is missing with `apk add <package>`; it stays for the next conversations. There is no systemd, Docker or real root. Start a server with background, on 127.0.0.1: the user opens it in the app and check_page opens it for you. Android may kill the app's commands when more than about 32 processes run at once, so keep parallelism low (for example make -j2)."
}

/** O bastante de tar para abrir um sistema: arquivos, pastas, ligações e nomes compridos. Nada sai de `para`. */
internal object Tar {
    fun extrai(e: InputStream, para: File) {
        para.mkdirs()
        val topo = para.canonicalFile
        val c = ByteArray(512)
        var nomeLongo: String? = null; var alvoLongo: String? = null
        while (le(e, c, 512)) {
            if (c.all { it == 0.toByte() }) return
            fun t(de: Int, n: Int) = String(c, de, n, Charsets.UTF_8).substringBefore('\u0000').trim()
            val tamanho = t(124, 12).ifEmpty { "0" }.toLong(8)
            val tipo = c[156].toInt().toChar()
            if (tipo in "xgLK") {
                val d = ByteArray(tamanho.toInt()).also { if (!le(e, it, it.size)) throw EOFException() }; pula(e, tamanho)
                val texto = d.decodeToString()
                when (tipo) { 'L' -> nomeLongo = texto.trimEnd('\u0000'); 'K' -> alvoLongo = texto.trimEnd('\u0000'); 'x' -> for (l in texto.lineSequence()) { val kv = l.substringAfter(' '); if (kv.startsWith("path=")) nomeLongo = kv.substring(5); if (kv.startsWith("linkpath=")) alvoLongo = kv.substring(9) } }
                continue
            }
            val nome = nomeLongo ?: (if (t(257, 5) == "ustar") t(345, 155).let { if (it.isEmpty()) "" else "$it/" } else "") + t(0, 100)
            val alvo = alvoLongo ?: t(157, 100)
            nomeLongo = null; alvoLongo = null
            val f = File(topo, nome).toPath().normalize().toFile()
            if (f == topo) continue // "./"
            // Sem seguir ligações já abertas: uma que apontasse para fora levaria o próximo arquivo junto.
            if (!f.toPath().startsWith(topo.toPath()) || !(f.parentFile ?: topo).let { it.mkdirs(); it.canonicalFile.toPath().startsWith(topo.toPath()) }) throw FalhaDita("bad path in archive: $nome", "caminho_ruim", nome)
            when (tipo) {
                '5' -> f.mkdirs()
                '2' -> { f.delete(); java.nio.file.Files.createSymbolicLink(f.toPath(), java.nio.file.Paths.get(alvo)) }
                '1' -> File(topo, alvo).copyTo(f, true) // o Android não deixa o app criar ligação física
                '0', '\u0000' -> { f.delete(); f.outputStream().use { s -> val b = ByteArray(65536); var falta = tamanho; while (falta > 0) { val n = e.read(b, 0, minOf(falta, b.size.toLong()).toInt()); if (n < 0) throw EOFException(); s.write(b, 0, n); falta -= n } }; pula(e, tamanho) }
            }
            if (tipo in "05\u0000") { val modo = t(100, 8).ifEmpty { "644" }.toInt(8); f.setExecutable(modo and 73 != 0, modo and 9 == 0) }
        }
    }
    private fun pula(e: InputStream, tamanho: Long) { val n = ((512 - tamanho % 512) % 512).toInt(); if (n > 0) le(e, ByteArray(n), n) }
    private fun le(e: InputStream, b: ByteArray, n: Int): Boolean { var i = 0; while (i < n) { val k = e.read(b, i, n - i); if (k < 0) return false; i += k }; return true }
}
