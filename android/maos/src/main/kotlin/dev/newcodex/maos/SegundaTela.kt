package dev.newcodex.maos

import android.annotation.SuppressLint
import android.content.Context
import android.content.ContextWrapper
import android.content.AttributionSource
import android.graphics.PixelFormat
import android.hardware.display.DisplayManager
import android.hardware.display.VirtualDisplay
import android.media.ImageReader
import android.os.Build
import android.os.Handler
import android.os.HandlerThread
import android.os.Looper
import android.view.Surface
import kotlin.system.exitProcess
import org.json.JSONObject

/**
 * Uma segunda tela, que não aparece, onde um app pode ficar aberto enquanto a pessoa usa o celular. Não roda no app: quem a abre é o `adb shell` do próprio celular, com
 * `app_process` e a classe deste APK, porque só o usuário do shell pode criar uma tela pública. É a técnica do `--new-display` do scrcpy.
 *
 * Fala por linhas de JSON. Só sabe abrir um app nesta tela, apertar voltar nela e fechar; ler e tocar é com a acessibilidade. Quando a conversa com o NewCodex acaba, acaba também.
 * Não usa ALWAYS_UNLOCKED, que mostraria apps com o celular bloqueado.
 */
@SuppressLint("PrivateApi", "DiscouragedPrivateApi", "BlockedPrivateApi") object SegundaTela {
    private const val PUBLICA = 1; private const val APRESENTA = 1 shl 1; private const val SO_DELA = 1 shl 3; private const val TOQUE = 1 shl 6; private const val GIRA = 1 shl 7; private const val LEVA_JUNTO = 1 shl 8; private const val CONFIAVEL = 1 shl 10; private const val GRUPO = 1 shl 11; private const val SEM_BOLINHAS = 1 shl 13; private const val FOCO = 1 shl 14; private const val GRUPO_DO_APARELHO = 1 shl 15
    /** O Android confere o pacote com o usuário do processo: o do shell é com.android.shell. */
    private class DoShell(c: Context) : ContextWrapper(c) { override fun getPackageName() = "com.android.shell"; override fun getOpPackageName() = "com.android.shell"; override fun getApplicationContext() = this
        @android.annotation.TargetApi(31) override fun getAttributionSource(): AttributionSource = AttributionSource.Builder(2000).setPackageName("com.android.shell").build() }
    private fun contexto(): Context { Looper.prepareMainLooper(); val t = Class.forName("android.app.ActivityThread"); val x = t.getDeclaredConstructor().apply { isAccessible = true }.newInstance(); t.getDeclaredField("sCurrentActivityThread").apply { isAccessible = true }.set(null, x); t.getDeclaredField("mSystemThread").apply { isAccessible = true }.setBoolean(x, true)
        return DoShell(t.getDeclaredMethod("getSystemContext").apply { isAccessible = true }.invoke(x) as Context) }
    private fun cria(c: Context, l: Int, a: Int, dpi: Int, onde: Surface): VirtualDisplay { val dm = DisplayManager::class.java.getDeclaredConstructor(Context::class.java).apply { isAccessible = true }.newInstance(c)
        var s = PUBLICA or APRESENTA or SO_DELA or TOQUE or GIRA or LEVA_JUNTO; // sem a última, o app que estava nela pularia para a tela da pessoa
        if (Build.VERSION.SDK_INT >= 33) s = s or CONFIAVEL or GRUPO or SEM_BOLINHAS; if (Build.VERSION.SDK_INT >= 34) s = s or FOCO or GRUPO_DO_APARELHO
        return dm.createVirtualDisplay("newcodex", l, a, dpi, onde, s) ?: throw IllegalStateException("no display") }
    private fun diz(o: JSONObject) { println(o.toString()); System.out.flush() }
    /** Só nomes de componente: nada do que chega vira outro comando. */
    private fun roda(vararg p: String): String { val x = ProcessBuilder(*p).redirectErrorStream(true).start(); val t = x.inputStream.bufferedReader().readText().trim(); x.waitFor(); return t }

    @JvmStatic fun main(a: Array<String>) { try {
        val (l, h, dpi) = a.take(3).map { it.toInt() }; val c = contexto(); val fio = HandlerThread("quadros").apply { start() }
        // Sem ninguém para consumir os quadros, o app para de desenhar. Eles são jogados fora: a foto é com a acessibilidade.
        val leitor = ImageReader.newInstance(l, h, PixelFormat.RGBA_8888, 2).apply { setOnImageAvailableListener({ r -> runCatching { r.acquireLatestImage()?.close() } }, Handler(fio.looper)) }
        val tela = cria(c, l, h, dpi, leitor.surface); val id = tela.display.displayId; diz(JSONObject().put("display", id))
        while (true) { val linha = readlnOrNull() ?: break; val o = runCatching { JSONObject(linha) }.getOrNull() ?: continue
            when (o.optString("op")) { "abre" -> { val x = o.getString("componente"); if (!Regex("[\\w.]+/[\\w.$]+").matches(x)) { diz(JSONObject().put("erro", "bad component")); continue }; val t = roda("am", "start", "--display", "$id", "-n", x); diz(JSONObject().put("feito", "abre").apply { if ("Error" in t || "Exception" in t) put("erro", t.take(300)) }) }
                "volta" -> diz(JSONObject().put("feito", "volta").put("erro", roda("input", "-d", "$id", "keyevent", "4").ifEmpty { null }))
                "fecha" -> break } }
        tela.release() } catch (e: Throwable) { diz(JSONObject().put("erro", "${e.javaClass.simpleName}: ${e.message} ${e.cause?.message.orEmpty()}")) }
        exitProcess(0) }
}
