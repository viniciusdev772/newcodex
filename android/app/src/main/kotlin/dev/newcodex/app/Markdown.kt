package dev.newcodex.app

import androidx.compose.foundation.background
import androidx.compose.foundation.horizontalScroll
import androidx.compose.foundation.layout.*
import androidx.compose.foundation.rememberScrollState
import androidx.compose.foundation.shape.RoundedCornerShape
import androidx.compose.foundation.text.selection.SelectionContainer
import androidx.compose.material3.Text
import androidx.compose.runtime.*
import androidx.compose.ui.Modifier
import androidx.compose.ui.graphics.Color
import androidx.compose.ui.text.*
import androidx.compose.ui.text.font.FontFamily
import androidx.compose.ui.text.font.FontStyle
import androidx.compose.ui.text.font.FontWeight
import androidx.compose.ui.unit.dp
import androidx.compose.ui.unit.sp

val Mono = TextStyle(fontFamily = FontFamily.Monospace, fontSize = 14.sp, lineHeight = 21.sp)
val Corpo = TextStyle(fontSize = 16.sp, lineHeight = 24.sp)

private sealed interface Parte { data class Texto(val t: String) : Parte; data class Titulo(val t: String) : Parte; data class Item(val marca: String, val t: String, val nivel: Int) : Parte; data class Codigo(val t: String) : Parte }

/** O Markdown simples que o prompt pede: parágrafos, títulos, listas, código, negrito e links. O resto aparece como veio. */
private fun partes(md: String): List<Parte> {
    val saida = ArrayList<Parte>(); val junto = StringBuilder()
    fun fecha() { if (junto.isNotBlank()) saida += Parte.Texto(junto.toString().trimEnd()); junto.clear() }
    var codigo: StringBuilder? = null
    for (l in md.split('\n')) {
        val c = codigo; val t = l.trimStart()
        if (t.startsWith("```")) { if (c == null) { fecha(); codigo = StringBuilder() } else { saida += Parte.Codigo(c.toString().trimEnd('\n')); codigo = null }; continue }
        if (c != null) { c.append(l).append('\n'); continue }
        val nivel = (l.length - t.length) / 2
        val numero = t.takeWhile { it.isDigit() }
        when {
            t.isEmpty() -> fecha()
            t.startsWith("#") && t.trimStart('#').startsWith(" ") -> { fecha(); saida += Parte.Titulo(t.trimStart('#').trim()) }
            t.startsWith("- ") || t.startsWith("* ") -> { fecha(); saida += Parte.Item("•", t.substring(2), nivel) }
            numero.length in 1..3 && t.startsWith("$numero. ") -> { fecha(); saida += Parte.Item("$numero.", t.substring(numero.length + 2), nivel) }
            else -> { if (junto.isNotEmpty()) junto.append('\n'); junto.append(l) }
        }
    }
    fecha()
    codigo?.let { saida += Parte.Codigo(it.toString().trimEnd('\n')) } // ainda chegando
    return saida
}

private fun rico(t: String, azul: Color, caixa: Color): AnnotatedString = buildAnnotatedString {
    var i = 0
    while (i < t.length) {
        val fimDe = { m: String -> t.indexOf(m, i + m.length).takeIf { it > i + m.length } }
        when {
            t[i] == '`' && fimDe("`") != null -> { val f = fimDe("`")!!; withStyle(SpanStyle(fontFamily = FontFamily.Monospace, fontSize = 14.5.sp, background = caixa)) { append(t.substring(i + 1, f)) }; i = f + 1 }
            t.startsWith("**", i) && fimDe("**") != null -> { val f = fimDe("**")!!; withStyle(SpanStyle(fontWeight = FontWeight.SemiBold)) { append(rico(t.substring(i + 2, f), azul, caixa)) }; i = f + 2 }
            t[i] == '*' && t.getOrNull(i + 1)?.isWhitespace() == false && fimDe("*")?.let { !t[it - 1].isWhitespace() && '\n' !in t.substring(i, it) } == true -> { val f = fimDe("*")!!; withStyle(SpanStyle(fontStyle = FontStyle.Italic)) { append(t.substring(i + 1, f)) }; i = f + 1 }
            t[i] == '[' && t.indexOf("](", i) > i && t.indexOf(')', t.indexOf("](", i)) > 0 && '\n' !in t.substring(i, t.indexOf("](", i)) -> {
                val m = t.indexOf("](", i); val f = t.indexOf(')', m); val url = t.substring(m + 2, f)
                if (url.startsWith("https://") || url.startsWith("http://")) withLink(LinkAnnotation.Url(url, TextLinkStyles(SpanStyle(color = azul)))) { append(t.substring(i + 1, m)) } else append(t.substring(i + 1, m))
                i = f + 1
            }
            else -> { append(t[i]); i++ }
        }
    }
}

@Composable fun Markdown(texto: String, modifier: Modifier = Modifier) {
    val c = cores
    val partes = remember(texto) { partes(texto) }
    SelectionContainer(modifier) {
        Column(verticalArrangement = Arrangement.spacedBy(10.dp)) {
            for (p in partes) when (p) {
                is Parte.Texto -> Text(remember(p, c) { rico(p.t, c.azul, c.caixa) }, style = Corpo)
                is Parte.Titulo -> Text(remember(p, c) { rico(p.t, c.azul, c.caixa) }, style = Corpo.copy(fontSize = 18.sp, fontWeight = FontWeight.SemiBold), modifier = Modifier.padding(top = 4.dp))
                is Parte.Item -> Row(Modifier.padding(start = (p.nivel.coerceAtMost(4) * 16).dp)) { Text(p.marca, style = Corpo, color = c.fraco, modifier = Modifier.widthIn(min = 20.dp).padding(end = 6.dp)); Text(remember(p, c) { rico(p.t, c.azul, c.caixa) }, style = Corpo) }
                is Parte.Codigo -> Caixa(p.t)
            }
        }
    }
}

@Composable fun Caixa(t: String, modifier: Modifier = Modifier) = Box(modifier.fillMaxWidth().background(cores.caixa, RoundedCornerShape(12.dp)).horizontalScroll(rememberScrollState()).padding(horizontal = 14.dp, vertical = 12.dp)) { Text(t, style = Mono, softWrap = false) }
