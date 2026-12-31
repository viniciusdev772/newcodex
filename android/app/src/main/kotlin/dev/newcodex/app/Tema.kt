package dev.newcodex.app

import androidx.compose.foundation.isSystemInDarkTheme
import androidx.compose.foundation.layout.size
import androidx.compose.material3.*
import androidx.compose.runtime.*
import androidx.compose.ui.Modifier
import androidx.compose.ui.graphics.Color
import androidx.compose.ui.graphics.SolidColor
import androidx.compose.ui.graphics.StrokeCap
import androidx.compose.ui.graphics.StrokeJoin
import androidx.compose.ui.graphics.vector.ImageVector
import androidx.compose.ui.graphics.vector.PathParser
import androidx.compose.ui.unit.Dp
import androidx.compose.ui.unit.dp

/** A Folha: uma página limpa, uma cor só. Verde e vermelho aparecem apenas em resultado, diff e perigo. */
@Immutable class Cores(val fundo: Color, val texto: Color, val fraco: Color, val linha: Color, val caixa: Color, val azul: Color, val noAzul: Color, val bom: Color, val ruim: Color, val fundoBom: Color, val fundoRuim: Color)
private val CLARO = Cores(Color(0xFFFFFFFF), Color(0xFF15181E), Color(0xFF5B6270), Color(0xFFE4E7EC), Color(0xFFF4F5F8), Color(0xFF1F56D8), Color.White, Color(0xFF19703F), Color(0xFFB3261E), Color(0xFFE8F5EC), Color(0xFFFCECEA))
private val ESCURO = Cores(Color(0xFF111317), Color(0xFFE8EAEF), Color(0xFFA0A7B5), Color(0xFF2A2E37), Color(0xFF1B1E25), Color(0xFF8DB1FF), Color(0xFF0C1A3A), Color(0xFF6FD39A), Color(0xFFFF9A90), Color(0xFF15291E), Color(0xFF321B1B))
private val LocalCores = staticCompositionLocalOf { CLARO }
val cores @Composable @ReadOnlyComposable get() = LocalCores.current

@Composable fun Folha(conteudo: @Composable () -> Unit) {
    val escuro = isSystemInDarkTheme()
    val c = if (escuro) ESCURO else CLARO
    val base = if (escuro) darkColorScheme() else lightColorScheme()
    CompositionLocalProvider(LocalCores provides c) {
        MaterialTheme(base.copy(primary = c.azul, onPrimary = c.noAzul, background = c.fundo, onBackground = c.texto, surface = c.fundo, onSurface = c.texto, onSurfaceVariant = c.fraco, outline = c.linha, outlineVariant = c.linha, error = c.ruim,
            surfaceContainerLowest = c.fundo, surfaceContainerLow = c.fundo, surfaceContainer = c.fundo, surfaceContainerHigh = c.fundo, surfaceContainerHighest = c.caixa, secondaryContainer = c.caixa, onSecondaryContainer = c.texto)) {
            Surface(color = c.fundo, contentColor = c.texto, content = conteudo)
        }
    }
}

private fun traco(d: String) = ImageVector.Builder(defaultWidth = 24.dp, defaultHeight = 24.dp, viewportWidth = 24f, viewportHeight = 24f)
    .addPath(PathParser().parsePathString(d).toNodes(), stroke = SolidColor(Color.Black), strokeLineWidth = 1.8f, strokeLineCap = StrokeCap.Round, strokeLineJoin = StrokeJoin.Round).build()
object Icones {
    val menu = traco("M4,8 H20 M4,16 H15"); val play = traco("M8,5.5 V18.5 L18.5,12 Z"); val mais = traco("M12,5 V19 M5,12 H19"); val sobe = traco("M12,19 V5 M6,11 L12,5 L18,11")
    val mic = traco("M9,6.5 A3,3 0 0 1 15,6.5 V11.5 A3,3 0 0 1 9,11.5 Z M5.5,11.5 A6.5,6.5 0 0 0 18.5,11.5 M12,18 V21"); val ok = traco("M5,12.5 L9.5,17 L19,7.5"); val x = traco("M6,6 L18,18 M18,6 L6,18"); val volta = traco("M15,5 L8,12 L15,19")
    val para = traco("M7,7 H17 V17 H7 Z"); val pontos = traco("M12,5 V5.01 M12,12 V12.01 M12,19 V19.01"); val recarrega = traco("M19,12 A7,7 0 1 1 16.5,6.6 M17,3 V7 H13"); val baixo = traco("M6,9 L12,15 L18,9")
}
@Composable fun Icone(i: ImageVector, cor: Color = LocalContentColor.current, tamanho: Dp = 24.dp, dito: String? = null) = Icon(i, dito, Modifier.size(tamanho), cor)
