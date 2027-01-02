package dev.newcodex.nucleo

import java.io.File
import java.io.IOException
import java.security.MessageDigest
import kotlinx.coroutines.*
import kotlinx.serialization.json.*
import okhttp3.HttpUrl.Companion.toHttpUrl
import okhttp3.OkHttpClient
import okhttp3.Request

/** O que mudou numa versão. `porIa` falso: o resumo não pôde ser feito, e no lugar vão os títulos das mudanças. */
class Novidade(val codigo: Int, val nome: String, val data: String, val porIa: Boolean, private val textos: Map<String, String>) { fun em(idioma: String) = textos[idioma] ?: textos["en"] ?: textos.values.firstOrNull().orEmpty() }

/** O `atualizacao.json` que o GitHub Actions publica ao lado do APK (`android/novidades.mjs`). */
class Versao(val codigo: Int, val nome: String, val apk: String, val soma: String, val tamanho: Long, val novidades: List<Novidade>) {
    /** Tudo o que mudou desde a instalada, mesmo que a pessoa tenha pulado versões. */
    fun desde(instalada: Int) = novidades.filter { it.codigo > instalada }.sortedByDescending { it.codigo }
    companion object {
        fun le(t: String): Versao = try {
            val o = Json.parseToJsonElement(t).jsonObject; fun c(x: JsonObject, k: String) = x.getValue(k).jsonPrimitive.content
            Versao(c(o, "versionCode").toInt(), limpa(c(o, "versionName")), c(o, "apk"), c(o, "sha256"), c(o, "tamanho").toLong(), o.getValue("novidades").jsonArray.map { it.jsonObject }.map { n ->
                Novidade(c(n, "versionCode").toInt(), limpa(c(n, "versionName")), limpa(c(n, "data")), c(n, "ia") == "true", n.getValue("textos").jsonObject.mapValues { limpa(it.value.jsonPrimitive.content) })
            })
        } catch (e: RuntimeException) { throw FalhaDita("unexpected answer: ${e.message}", "resposta_formato", causa = e) }
    }
}

/**
 * A atualização do app, da release `android` do repositório. É um endereço fixo, sem a API do GitHub, que limita os pedidos por hora de quem
 * não tem conta. A soma só diz que o arquivo chegou inteiro: quem garante de quem ele é, é o Android, que recusa um APK com outra assinatura.
 */
class Atualizador(private val pasta: File, http: OkHttpClient = clienteHttp, private val base: String = "https://github.com/viniciusdev772/newcodex/releases/download/android", /** O que diz qual é a última: o do app, ou o do ajudante. */ private val indice: String = "atualizacao.json") {
    // O GitHub manda o arquivo de outro endereço. Nenhum login vai nestes pedidos, e de https não se passa a http.
    private val http = http.newBuilder().followRedirects(true).followSslRedirects(false).build()
    private fun pedido(arquivo: String) = Request.Builder().url(base.toHttpUrl().newBuilder().addPathSegment(arquivo).build()).header("user-agent", AGENTE).build()

    /** A versão publicada, se for mais nova que a instalada. null: já é a última. */
    suspend fun procura(instalada: Int): Versao? = http.usa(pedido(indice)) { r ->
        if (r.code == 404) throw FalhaDita("no update has been published yet", "at_sem")
        if (!r.isSuccessful) throw FalhaDita("HTTP ${r.code}", "http", r.code)
        if (r.body.source().request(MAXIMO + 1)) throw FalhaDita("the answer is too large", "resposta_grande")
        Versao.le(r.body.string()).takeIf { it.codigo > instalada }
    }

    private fun arquivoDe(v: Versao) = pasta.resolve("${v.codigo}.apk")
    /** O APK, conferido. Se já foi baixado, não baixa de novo. */
    suspend fun baixa(v: Versao, anda: (Int) -> Unit = {}): File = withContext(Dispatchers.IO) {
        val pronto = arquivoDe(v); pasta.mkdirs()
        if (pronto.isFile && soma(pronto) == v.soma) return@withContext pronto
        val meio = pasta.resolve("baixando")
        try {
            http.usa(pedido(v.apk)) { r ->
                if (!r.isSuccessful) throw FalhaDita("HTTP ${r.code}", "http", r.code)
                var lido = 0L; var dito = -1
                meio.outputStream().use { s -> val b = ByteArray(65536); val e = r.body.byteStream(); while (true) { val n = e.read(b); if (n < 0) break; lido += n; if (lido > v.tamanho) throw naoConfere(); s.write(b, 0, n); val q = (lido * 100 / v.tamanho).toInt(); if (q != dito) { dito = q; anda(q) } } }
            }
            if (soma(meio) != v.soma) throw naoConfere()
            pronto.delete(); if (!meio.renameTo(pronto)) throw IOException("could not save the update")
            limpa(v); pronto
        } finally { meio.delete() }
    }
    private fun naoConfere() = FalhaDita("the download does not match the published checksum", "at_soma")
    /** Um APK ocupa dezenas de megabytes: só fica o que ainda vai ser instalado. */
    fun limpa(fica: Versao?) { val f = fica?.let(::arquivoDe); pasta.listFiles { x -> x.name.endsWith(".apk") && x != f }.orEmpty().forEach { it.delete() } }
    private fun soma(f: File): String { val d = MessageDigest.getInstance("SHA-256"); f.inputStream().use { e -> val b = ByteArray(65536); while (true) { val n = e.read(b); if (n < 0) break; d.update(b, 0, n) } }; return d.digest().joinToString("") { "%02x".format(it) } }
    private companion object { const val MAXIMO = 2_000_000L }
}
