package dev.newcodex.nucleo

import java.io.File
import kotlinx.coroutines.runBlocking
import org.junit.Assert.assertTrue
import org.junit.Assume.assumeTrue
import org.junit.Test

/** O Claude Code, instalado pelo caminho oficial, abre no Linux do app? Sem login: só o programa e o protocolo. NEWCODEX_CLAUDE=<pasta de trabalho>. */
class ClaudeCodeTest {
    @Test fun `instala, abre e fala stream-json`() = runBlocking {
        val base = System.getenv("NEWCODEX_CLAUDE"); assumeTrue(base != null)
        val l = Linux(File(base, "linux"), File(base), "x86_64", File("/usr/bin/proot"), dono = false)
        if (!l.instalado) l.instala()
        val proj = File(base, "proj").apply { mkdirs() }.canonicalFile
        val ca = System.getenv("SSL_CERT_FILE")?.let { File(it).readBytes() }
        if (ca != null) l.raiz.resolve("root/ca.crt").writeBytes(ca)
        val proxy = System.getenv("HTTPS_PROXY")?.let { "cat /root/ca.crt >> /etc/ssl/certs/ca-certificates.crt; export https_proxy=$it http_proxy=$it HTTPS_PROXY=$it NODE_EXTRA_CA_CERTS=/root/ca.crt; " }.orEmpty()
        fun roda(c: String, s: Long = 200) = Comando(l, proxy + c, proj).let { val ok = it.espera(s * 1000); if (!ok) it.para("prazo"); (it.tudo() + it.fim).also { t -> println("\$ $c\n${t.takeLast(2500)}\n") } }
        // Uma tentativa a mais: NEWCODEX_COMANDOS, separados por uma linha "---".
        for (c in System.getenv("NEWCODEX_COMANDOS")?.split("\n---\n").orEmpty()) roda(c)
        roda("apk add --no-cache bash curl")
        // A chave é a que a documentação publica: https://code.claude.com/docs/en/setup
        assertTrue("OK" in roda("curl -fsSL -o /etc/apk/keys/claude-code.rsa.pub https://downloads.claude.ai/keys/claude-code.rsa.pub; echo '395759c1f7449ef4cdef305a42e820f3c766d6090d142634ebdb049f113168b6  /etc/apk/keys/claude-code.rsa.pub' | sha256sum -c; grep -q claude-code /etc/apk/repositories || echo 'https://downloads.claude.ai/claude-code/apk/stable' >> /etc/apk/repositories; apk add --no-cache claude-code"))
        assertTrue("exit code 0" in roda("claude --version", 60))
        val fala = roda("""echo '{"type":"user","message":{"role":"user","content":"oi"},"parent_tool_use_id":null}' | claude -p --input-format stream-json --output-format stream-json --verbose --permission-mode manual --setting-sources user""", 90)
        assertTrue("sem login ele responde no protocolo, pedindo o login", "\"type\":\"result\"" in fala && "Not logged in" in fala)
    }
}
