package dev.newcodex.app

import android.app.Application
import android.content.Context
import android.security.keystore.KeyGenParameterSpec
import android.security.keystore.KeyProperties
import android.util.Base64
import androidx.compose.runtime.getValue
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.setValue
import androidx.core.content.edit
import dev.newcodex.nucleo.*
import java.io.File
import java.security.KeyStore
import javax.crypto.Cipher
import javax.crypto.KeyGenerator
import javax.crypto.SecretKey
import javax.crypto.spec.GCMParameterSpec
import kotlinx.coroutines.CoroutineScope
import kotlinx.coroutines.Dispatchers
import kotlinx.coroutines.SupervisorJob

/** O que vive enquanto o processo vive: contas, projetos e as conversas abertas. A tela pode sumir; isto não. */
class App : Application() {
    val escopo = CoroutineScope(SupervisorJob() + Dispatchers.Main.immediate)
    val guarda by lazy { Cofre(this) }
    val chatGpt by lazy { ContaChatGpt(guarda) }
    val openRouter by lazy { ContaOpenRouter(guarda) }
    val suasRegras: File get() = filesDir.resolve("AGENTS.md")
    val navegador by lazy { Navegador(this) }
    var gitHub: GitHub?
        get() = guarda.le("github")?.split('\n')?.let { GitHub(it[0], it[1].toLong(), it[2]) }
        set(c) = guarda.grava("github", c?.let { "${it.login}\n${it.id}\n${it.token}" })
    private val prefs by lazy { getSharedPreferences("ajustes", MODE_PRIVATE) }
    private val motores = HashMap<String, Motor>()

    /** Muda quando se entra ou sai de uma conta: as telas releem. */
    var contas by mutableStateOf(0)
    var modelo by mutableStateOf<Modelo?>(null); private set
    var esforco by mutableStateOf<String?>(null); private set
    var permissao by mutableStateOf(Permissao.PERGUNTA); private set
    var projeto by mutableStateOf<String?>(null); private set
    /** A tela está à vista: aí a aprovação aparece nela, e não numa notificação. */
    @Volatile var aVista = false

    override fun onCreate() {
        super.onCreate()
        val p = prefs
        p.getString("modelo", null)?.let { s ->
            modelo = Modelo(s, p.getInt("contexto", 128_000), p.getString("esforcos", "")!!.split(',').filter { it.isNotEmpty() }, p.getString("padrao", null), p.getBoolean("imagens", true), p.getString("verbosidade", null))
        }
        esforco = p.getString("esforco", null)
        permissao = Permissao.entries.firstOrNull { it.name == p.getString("permissao", null) } ?: Permissao.PERGUNTA
        projeto = p.getString("projeto", null)?.takeIf { pastaDe(it).isDirectory } ?: projetos().firstOrNull()
    }

    val conectado get() = contas >= 0 && (chatGpt.email != null || openRouter.chave != null)

    fun escolhe(m: Modelo) {
        modelo = m; esforco = m.padrao
        prefs.edit { putString("modelo", m.slug); putInt("contexto", m.contexto); putString("esforcos", m.esforcos.joinToString(",")); putString("padrao", m.padrao); putBoolean("imagens", m.imagens); putString("verbosidade", m.verbosidade); putString("esforco", m.padrao) }
    }
    fun esforca(e: String) { esforco = e; prefs.edit { putString("esforco", e) } }
    fun permite(p: Permissao) { permissao = p; prefs.edit { putString("permissao", p.name) }; motores.values.forEach { it.mudouPermissao(p) } }

    // ---------- projetos ----------

    private val base get() = filesDir.resolve("projetos").apply { mkdirs() }
    fun pastaDe(nome: String) = base.resolve(nome)
    fun projetos(): List<String> = base.listFiles { f -> f.isDirectory }.orEmpty().sortedByDescending { it.lastModified() }.map { it.name }
    fun nomeLivre(quer: String): String {
        val limpo = quer.trim().map { if (it.isLetterOrDigit() || it in " -_.") it else '-' }.joinToString("").trim('.', ' ').take(60).ifEmpty { "projeto" }
        return generateSequence(1) { it + 1 }.map { if (it == 1) limpo else "$limpo $it" }.first { !pastaDe(it).exists() }
    }
    fun cria(quer: String): String = nomeLivre(quer).also { pastaDe(it).mkdirs(); abre(it) }
    /** Baixa um repositório como projeto novo. */
    suspend fun clona(quer: String, anda: (String) -> Unit) {
        val url = Repositorio.enderecoDe(quer)
        val nome = nomeLivre(url.removeSuffix(".git").substringAfterLast('/')); val pasta = pastaDe(nome)
        try { kotlinx.coroutines.runInterruptible(Dispatchers.IO) { Repositorio.clona(url, pasta, gitHub, anda) } } catch (e: Throwable) { pasta.deleteRecursively(); throw e }
        abre(nome)
    }
    fun abre(nome: String) { projeto = nome; prefs.edit { putString("projeto", nome) } }
    fun apaga(nome: String) {
        motores.remove(nome)?.para()
        for (p in listOf("projetos", "conversas", "saidas")) filesDir.resolve(p).resolve(nome).deleteRecursively()
        if (projeto == nome) projetos().firstOrNull().let { projeto = it; prefs.edit { putString("projeto", it) } }
    }
    fun conversasDe(nome: String): List<File> = filesDir.resolve("conversas").resolve(nome).listFiles { f -> f.name.endsWith(".jsonl") }.orEmpty().sortedByDescending { it.lastModified() }

    fun motor(nome: String): Motor = motores.getOrPut(nome) { Motor(this, nome) }
    val trabalhando get() = motores.values.filter { it.trabalhando }
    fun comPergunta() = motores.values.firstOrNull { it.pergunta != null }
}

val Context.app get() = applicationContext as App

/** Os logins, cifrados com uma chave que fica no Keystore do aparelho e não sai dele. */
class Cofre(contexto: Context) : Guarda {
    private val prefs = contexto.getSharedPreferences("cofre", Context.MODE_PRIVATE)
    private val chave: SecretKey by lazy {
        val ks = KeyStore.getInstance("AndroidKeyStore").apply { load(null) }
        ks.getKey("newcodex", null) as? SecretKey ?: KeyGenerator.getInstance(KeyProperties.KEY_ALGORITHM_AES, "AndroidKeyStore").run {
            init(KeyGenParameterSpec.Builder("newcodex", KeyProperties.PURPOSE_ENCRYPT or KeyProperties.PURPOSE_DECRYPT).setBlockModes(KeyProperties.BLOCK_MODE_GCM).setEncryptionPaddings(KeyProperties.ENCRYPTION_PADDING_NONE).build())
            generateKey()
        }
    }
    private val lidos = java.util.concurrent.ConcurrentHashMap<String, String>() // o Keystore é lento, e isto é lido a cada tela

    @Synchronized override fun le(nome: String): String? = lidos[nome] ?: prefs.getString(nome, null)?.let { t ->
        // Chave do aparelho perdida (raro): o login não volta, e a pessoa entra de novo.
        runCatching {
            val b = Base64.decode(t, Base64.NO_WRAP)
            Cipher.getInstance("AES/GCM/NoPadding").run { init(Cipher.DECRYPT_MODE, chave, GCMParameterSpec(128, b, 0, 12)); doFinal(b, 12, b.size - 12).decodeToString() }
        }.getOrNull()?.also { lidos[nome] = it }
    }
    @Synchronized override fun grava(nome: String, valor: String?) {
        if (valor == null) { lidos.remove(nome); prefs.edit(commit = true) { remove(nome) }; return }
        val c = Cipher.getInstance("AES/GCM/NoPadding").apply { init(Cipher.ENCRYPT_MODE, chave) }
        prefs.edit(commit = true) { putString(nome, Base64.encodeToString(c.iv + c.doFinal(valor.encodeToByteArray()), Base64.NO_WRAP)) }
        lidos[nome] = valor
    }
}
