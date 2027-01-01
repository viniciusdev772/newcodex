package dev.newcodex.app

import android.provider.Settings
import androidx.compose.foundation.clickable
import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.Row
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.padding
import androidx.compose.material3.Text
import androidx.compose.runtime.*
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.platform.LocalContext
import androidx.compose.ui.res.stringResource
import androidx.compose.ui.semantics.clearAndSetSemantics
import androidx.compose.ui.unit.dp
import androidx.compose.ui.unit.sp
import kotlinx.coroutines.delay

/**
 * /buddy: um companheiro pequeno acima da caixa. Reage só ao que a tela já sabe, não chama modelo nenhum e nada dele entra na conversa. É src/tela/bichinho.mjs,
 * com os mesmos desenhos; `@` é um olho.
 */
private val ESPECIES = listOf("   _n_\n c(@ @)>\n   ~~~", "  .-~~-.\n ( @  @ )\n  ' ' '", "   \\|/\n  [@ @]\n   \\_/", "   ,;,.\n  /@ @ \\\n (______)", "   _^_\n  |@ @|\n  |_-_|")
private val NOMES = listOf("Pipo", "Fubá", "Tuim", "Nuri", "Zeca", "Bolota", "Quim", "Moti", "Lume", "Tico", "Oto", "Jujuba")
private enum class Humor(val olho: Char, val falas: Int) { NORMAL('o', R.string.bi_nasceu), ESPERA('O', R.string.bi_espera), LONGO('-', R.string.bi_longo), TERMINOU('^', R.string.bi_terminou), FALHOU('.', R.string.bi_falhou) }

/** O mesmo celular dá sempre o mesmo bichinho. */
@android.annotation.SuppressLint("HardwareIds") private fun semente(app: App) = (Settings.Secure.getString(app.contentResolver, Settings.Secure.ANDROID_ID) ?: "newcodex").hashCode().ushr(1)
fun nomeDoBichinho(app: App) = app.nomeDoBichinho.ifEmpty { NOMES[semente(app) / 7 % NOMES.size] }

@Composable fun Bichinho(m: Motor) {
    val app = LocalContext.current.app; if (!app.bichinho) return
    var humor by remember(m) { mutableStateOf(Humor.NORMAL) }; var fala by remember(m) { mutableStateOf("") }; var vezes by remember { mutableIntStateOf(0) }
    val frases = stringResource(humor.falas).split('|')
    LaunchedEffect(m.esperaVoce, m.trabalhando) {
        val ultimo = m.blocos.lastOrNull()
        humor = if (m.esperaVoce) Humor.ESPERA else if (m.trabalhando) Humor.NORMAL else if (ultimo is DeAviso && ultimo.erro) Humor.FALHOU else if (humor == Humor.NORMAL && vezes == 0) Humor.NORMAL else Humor.TERMINOU
        if (m.trabalhando && !m.esperaVoce) { delay(5 * 60_000L); humor = Humor.LONGO } else if (!m.esperaVoce) { delay(20_000); humor = Humor.NORMAL }
    }
    // A cara muda sempre; a fala fica alguns segundos e some. Fora da tela, nenhum relógio anda.
    LaunchedEffect(humor) { if (humor != Humor.NORMAL || vezes == 0) { fala = frases[vezes++ % frases.size]; delay(7000) }; fala = "" }
    Row(Modifier.fillMaxWidth().padding(20.dp, 0.dp, 20.dp, 2.dp).clickable { fala = nomeDoBichinho(app) }.clearAndSetSemantics {}, Arrangement.spacedBy(10.dp, Alignment.End), Alignment.Bottom) {
        if (fala.isNotEmpty()) Text(fala, Modifier.weight(1f, false), fontSize = 13.sp, lineHeight = 18.sp, color = cores.fraco)
        Text(ESPECIES[semente(app) % ESPECIES.size].replace('@', humor.olho), style = Mono.copy(fontSize = 10.sp, lineHeight = 11.sp), color = cores.azul, softWrap = false)
    }
}
