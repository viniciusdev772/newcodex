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
@Immutable class Cores(val fundo: Color, val texto: Color, val fraco: Color, val linha: Color, val caixa: Color, val azul: Color, val noAzul: Color, val bom: Color, val ruim: Color, val fundoBom: Color, val fundoRuim: Color, /** Só no código. */ val palavra: Color, val numero: Color, val classe: Color)
private val CLARO = Cores(Color(0xFFFFFFFF), Color(0xFF15181E), Color(0xFF5B6270), Color(0xFFE4E7EC), Color(0xFFF4F5F8), Color(0xFF1F56D8), Color.White, Color(0xFF19703F), Color(0xFFB3261E), Color(0xFFE8F5EC), Color(0xFFFCECEA), Color(0xFF8A3FC4), Color(0xFFA3530B), Color(0xFF0B6B78))
private val ESCURO = Cores(Color(0xFF111317), Color(0xFFE8EAEF), Color(0xFFA0A7B5), Color(0xFF2A2E37), Color(0xFF1B1E25), Color(0xFF8DB1FF), Color(0xFF0C1A3A), Color(0xFF6FD39A), Color(0xFFFF9A90), Color(0xFF15291E), Color(0xFF321B1B), Color(0xFFCFA3FF), Color(0xFFF2B880), Color(0xFF7ED4E0))
private val LocalCores = staticCompositionLocalOf { CLARO }
val cores @Composable @ReadOnlyComposable get() = LocalCores.current

@Composable fun Folha(conteudo: @Composable () -> Unit) {
    val escuro = isSystemInDarkTheme()
    val c = if (escuro) ESCURO else CLARO
    val base = if (escuro) darkColorScheme() else lightColorScheme()
    CompositionLocalProvider(LocalCores provides c) {
        MaterialTheme(base.copy(primary = c.azul, onPrimary = c.noAzul, background = c.fundo, onBackground = c.texto, surface = c.fundo, onSurface = c.texto, onSurfaceVariant = c.fraco, outline = c.linha, outlineVariant = c.linha, error = c.ruim,
            surfaceContainerLowest = c.fundo, surfaceContainerLow = c.fundo, surfaceContainer = c.fundo, surfaceContainerHigh = c.fundo, surfaceContainerHighest = c.caixa, secondaryContainer = androidx.compose.ui.graphics.lerp(c.caixa, c.azul, 0.18f), onSecondaryContainer = c.azul)) {
            Surface(color = c.fundo, contentColor = c.texto) { ComJanelas(conteudo) }
        }
    }
}

private fun traco(d: String) = ImageVector.Builder(defaultWidth = 24.dp, defaultHeight = 24.dp, viewportWidth = 24f, viewportHeight = 24f)
    .addPath(PathParser().parsePathString(d).toNodes(), stroke = SolidColor(Color.Black), strokeLineWidth = 1.8f, strokeLineCap = StrokeCap.Round, strokeLineJoin = StrokeJoin.Round).build()
object Icones {
    val painel = traco("M4.5,4.5 H10 V10 H4.5 Z M14,4.5 H19.5 V10 H14 Z M4.5,14 H10 V19.5 H4.5 Z M14,14 H19.5 V19.5 H14 Z"); val desce = traco("M12,5 V19 M6,13 L12,19 L18,13"); val esquerda = traco("M19,12 H5 M11,6 L5,12 L11,18"); val direita = traco("M5,12 H19 M13,6 L19,12 L13,18"); val enter = traco("M19,5 V13 H6 M10,8.5 L5.5,13 L10,17.5")
    val clipe = traco("M18.5,11 L11.8,17.7 A3.9,3.9 0 0 1 6.3,12.2 L13.2,5.3 A2.6,2.6 0 0 1 16.9,9 L10.2,15.7 A1.3,1.3 0 0 1 8.3,13.8 L14.4,7.7")
    val ajustes = traco("M4,8 H12.5 M17.5,8 H20 M15,10.5 A2.5,2.5 0 1 1 15,5.5 A2.5,2.5 0 1 1 15,10.5 M4,16 H6.5 M11.5,16 H20 M9,18.5 A2.5,2.5 0 1 1 9,13.5 A2.5,2.5 0 1 1 9,18.5"); val alfinete = traco("M9,4 H15 L14.3,10 L17,13.5 H7 L9.7,10 Z M12,13.5 V20"); val frente = traco("M9,6 L15,12 L9,18")
    val foto = traco("M4,6 H20 V18.5 H4 Z M4,16 L9,11.5 L13,15 L15.5,13 L20,16.5 M15,9.5 V9.51"); val escudo = traco("M12,4 L18.5,6.5 V11.5 C18.5,15.5 16,18.5 12,20 C8,18.5 5.5,15.5 5.5,11.5 V6.5 Z"); val barra = traco("M14.5,5 L9.5,19"); val alvo = traco("M12,20 A8,8 0 1 1 12,4 A8,8 0 1 1 12,20 M12,15 A3,3 0 1 1 12,9 A3,3 0 1 1 12,15"); val time = traco("M9,11 A3,3 0 1 1 9,5 A3,3 0 1 1 9,11 M3.5,19 C4,15.5 6,14 9,14 C12,14 14,15.5 14.5,19 M15.5,5.5 A2.8,2.8 0 0 1 15.5,10.8 M17,14.3 C19,15 20.2,16.5 20.5,19"); val balao = traco("M4.5,5.5 H19.5 V16 H11 L7,19.5 V16 H4.5 Z"); val erro = traco("M12,4.5 L20.5,19 H3.5 Z M12,10 V14 M12,16.5 V16.51"); val livro = traco("M12,7 C10,5.5 7,5 4,5.5 V18 C7,17.5 10,18 12,19.5 C14,18 17,17.5 20,18 V5.5 C17,5 14,5.5 12,7 Z M12,7 V19.5"); val pagina = traco("M4,5 H20 V19 H4 Z M4,9 H20 M6.5,7 V7.01"); val jogo = traco("M7,8 H17 C20,8 21,17 18.5,17 C17,17 16.5,14.5 15,14.5 H9 C7.5,14.5 7,17 5.5,17 C3,17 4,8 7,8 Z M8.5,10 V12.5 M7.2,11.2 H9.8 M15.5,11.2 V11.21")
    val celular = traco("M7.5,3.5 H16.5 V20.5 H7.5 Z M11,17.8 H13"); val computador = traco("M3.5,5 H20.5 V16 H3.5 Z M9,20 H15 M12,16 V20"); val camera = traco("M4,8 H8 L9.5,5.5 H14.5 L16,8 H20 V18.5 H4 Z M12,16 A3,3 0 1 1 12,10 A3,3 0 1 1 12,16")
    val lupa = traco("M10.5,17 A6.5,6.5 0 1 1 10.5,4 A6.5,6.5 0 1 1 10.5,17 M15.2,15.2 L20,20")
    val menu = traco("M4,8 H20 M4,16 H15"); val play = traco("M8,5.5 V18.5 L18.5,12 Z"); val mais = traco("M12,5 V19 M5,12 H19"); val sobe = traco("M12,19 V5 M6,11 L12,5 L18,11")
    val mic = traco("M9,6.5 A3,3 0 0 1 15,6.5 V11.5 A3,3 0 0 1 9,11.5 Z M5.5,11.5 A6.5,6.5 0 0 0 18.5,11.5 M12,18 V21"); val ok = traco("M5,12.5 L9.5,17 L19,7.5"); val x = traco("M6,6 L18,18 M18,6 L6,18"); val volta = traco("M15,5 L8,12 L15,19")
    val para = traco("M7,7 H17 V17 H7 Z"); val pontos = traco("M12,5 V5.01 M12,12 V12.01 M12,19 V19.01"); val recarrega = traco("M19,12 A7,7 0 1 1 16.5,6.6 M17,3 V7 H13"); val baixo = traco("M6,9 L12,15 L18,9")
    val pasta = traco("M3.5,18.5 V6 H9.5 L11.5,8.5 H20.5 V18.5 Z"); val ramo = traco("M7,8.5 V15.5 M7,8.5 A2,2 0 1 1 7,4.5 A2,2 0 1 1 7,8.5 M7,19.5 A2,2 0 1 1 7,15.5 A2,2 0 1 1 7,19.5 M17,9.5 A2,2 0 1 1 17,5.5 A2,2 0 1 1 17,9.5 C17,13 12,12 7.5,15.5")
    val terminal = traco("M4,5 H20 V19 H4 Z M7.5,9.5 L10.5,12 L7.5,14.5 M12.5,15 H16.5"); val chip = traco("M7,7 H17 V17 H7 Z M10,3.5 V7 M14,3.5 V7 M10,17 V20.5 M14,17 V20.5 M3.5,10 H7 M3.5,14 H7 M17,10 H20.5 M17,14 H20.5")
    val nota = traco("M9,17.5 V6 L19,4 V15.5 M9,17.5 A2.5,2.5 0 1 1 4,17.5 A2.5,2.5 0 1 1 9,17.5 M19,15.5 A2.5,2.5 0 1 1 14,15.5 A2.5,2.5 0 1 1 19,15.5"); val pausa = traco("M9,6 V18 M15,6 V18"); val proxima = traco("M6,6 V18 L15,12 Z M18,6 V18"); val anterior = traco("M18,6 V18 L9,12 Z M6,6 V18")
    val coracao = traco("M12,19 C5,14.5 3.5,11 4.5,8.3 C5.6,5.4 9.6,5 12,8.3 C14.4,5 18.4,5.4 19.5,8.3 C20.5,11 19,14.5 12,19 Z"); val sorteia = traco("M4,7.5 H7.5 L15.5,16.5 H20 M4,16.5 H7.5 L9.5,14.2 M13.5,9.8 L15.5,7.5 H20 M17.5,5 L20,7.5 L17.5,10 M17.5,14 L20,16.5 L17.5,19"); val repete = traco("M5,11.5 V10 A3,3 0 0 1 8,7 H19 M16.5,4.5 L19,7 L16.5,9.5 M19,12.5 V14 A3,3 0 0 1 16,17 H5 M7.5,14.5 L5,17 L7.5,19.5"); val onda = traco("M12,12 V12.01 M8.5,15.5 A5,5 0 0 1 8.5,8.5 M15.5,8.5 A5,5 0 0 1 15.5,15.5 M5.7,18.3 A9,9 0 0 1 5.7,5.7 M18.3,5.7 A9,9 0 0 1 18.3,18.3")
    val mao = traco("M8.5,12 V6.3 A1.4,1.4 0 0 1 11.3,6.3 V11 M11.3,10.5 V4.9 A1.4,1.4 0 0 1 14.1,4.9 V11 M14.1,10.5 V6.3 A1.4,1.4 0 0 1 16.9,6.3 V13.5 C16.9,17.5 15,20 12,20 C9.5,20 8.3,18.8 7,16.5 L4.9,12.9 A1.3,1.3 0 0 1 7.1,11.5 L8.5,13.5"); val estrela = traco("M12,4 L14.4,9.2 L20,9.9 L15.9,13.8 L17,19.4 L12,16.6 L7,19.4 L8.1,13.8 L4,9.9 L9.6,9.2 Z"); val lapis = traco("M5,19 L6,15 L15.5,5.5 L18.5,8.5 L9,18 Z M13.5,7.5 L16.5,10.5")
    val mudancas = traco("M12,4 V14 M7,9 H17 M7,19 H17"); val losango = traco("M12,3.5 L20.5,12 L12,20.5 L3.5,12 Z M10.5,9 L13.5,12 L10.5,15") // um mais e um menos, como num diff; e a marca, que é o agente
    val pessoa = traco("M12,12 A3.8,3.8 0 1 1 12,4.4 A3.8,3.8 0 1 1 12,12 M4.5,20 C5,16 8,14.5 12,14.5 C16,14.5 19,16 19.5,20")
}
@Composable fun Icone(i: ImageVector, cor: Color = LocalContentColor.current, tamanho: Dp = 24.dp, dito: String? = null) = Icon(i, dito, Modifier.size(tamanho), cor)
