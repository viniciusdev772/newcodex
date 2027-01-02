package dev.newcodex.maos

import android.accessibilityservice.AccessibilityService
import android.graphics.Bitmap
import android.graphics.Canvas
import android.graphics.Color
import android.graphics.Paint
import android.os.Build
import android.os.SystemClock
import java.io.ByteArrayOutputStream
import java.util.concurrent.CountDownLatch
import java.util.concurrent.TimeUnit
import org.json.JSONArray

/** A tela em JPEG, com a largura e a altura que ela tem de verdade. As `marcas` ([número, esquerda, topo, direita, baixo]) são os números da lista, desenhados sobre cada elemento. */
internal class Fotos(private val s: AccessibilityService) {
    fun tira(display: Int, marcas: JSONArray?, lado: Int = 1280): Triple<ByteArray, Int, Int>? { if (Build.VERSION.SDK_INT < 30) return null
        repeat(3) { var codigo = 0; val fim = CountDownLatch(1); var foto: Bitmap? = null
            s.takeScreenshot(display, s.mainExecutor, object : AccessibilityService.TakeScreenshotCallback {
                override fun onSuccess(r: AccessibilityService.ScreenshotResult) { try { r.hardwareBuffer.use { h -> foto = Bitmap.wrapHardwareBuffer(h, r.colorSpace)?.copy(Bitmap.Config.ARGB_8888, false) } } finally { fim.countDown() } }
                override fun onFailure(c: Int) { codigo = c; fim.countDown() } })
            fim.await(4, TimeUnit.SECONDS); foto?.let { b -> return Triple(reduz(b, marcas, lado), b.width, b.height) }
            if (codigo != AccessibilityService.ERROR_TAKE_SCREENSHOT_INTERVAL_TIME_SHORT) return null; SystemClock.sleep(400) } // o Android limita quantas por segundo
        return null }
    private fun reduz(b: Bitmap, marcas: JSONArray?, lado: Int): ByteArray { val f = minOf(1f, lado.coerceIn(320, 2400).toFloat() / maxOf(b.width, b.height)); val m = Bitmap.createScaledBitmap(b, (b.width * f).toInt(), (b.height * f).toInt(), true).copy(Bitmap.Config.ARGB_8888, true)
        if (marcas != null) { val c = Canvas(m); val linha = Paint().apply { style = Paint.Style.STROKE; strokeWidth = 2f; color = 0xFFE5005A.toInt() }; val fundo = Paint().apply { color = 0xFFE5005A.toInt() }; val letra = Paint(Paint.ANTI_ALIAS_FLAG).apply { color = Color.WHITE; textSize = 20f; isFakeBoldText = true }
            for (i in 0 until marcas.length()) { val x = marcas.getJSONArray(i); val n = x.getInt(0).toString(); val e = x.getInt(1) * f; val t = x.getInt(2) * f; c.drawRect(e, t, x.getInt(3) * f, x.getInt(4) * f, linha); val w = letra.measureText(n); c.drawRect(e, t, e + w + 8, t + 24, fundo); c.drawText(n, e + 4, t + 19, letra) } }
        var q = 72; while (true) { val s = ByteArrayOutputStream().also { m.compress(Bitmap.CompressFormat.JPEG, q, it) }.toByteArray(); if (s.size < 700_000 || q < 30) return s; q -= 15 } }
}
