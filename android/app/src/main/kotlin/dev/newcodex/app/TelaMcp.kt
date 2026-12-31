package dev.newcodex.app

import androidx.activity.compose.BackHandler
import androidx.compose.foundation.layout.*
import androidx.compose.foundation.lazy.LazyColumn
import androidx.compose.foundation.lazy.items
import androidx.compose.material3.*
import androidx.compose.runtime.*
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.platform.LocalContext
import androidx.compose.ui.res.stringResource
import androidx.compose.ui.text.font.FontWeight
import androidx.compose.ui.text.input.PasswordVisualTransformation
import androidx.compose.ui.unit.dp
import androidx.compose.ui.unit.sp
import dev.newcodex.nucleo.*
import kotlinx.serialization.json.*

/** Os servidores MCP: valem para todos os projetos. Cada chamada pergunta antes, como as outras ações. */
@Suppress("DEPRECATION") @Composable fun TelaMcp(m: Motor, volta: () -> Unit) {
    val app = LocalContext.current.app
    val lista = remember(app.mcpVez) { ServidorMcp.le(app.mcpTexto) }
    var nome by remember { mutableStateOf("") }; var onde by remember { mutableStateOf("") }; var token by remember { mutableStateOf("") }; var erro by remember { mutableStateOf("") }
    fun grava(muda: (MutableMap<String, JsonElement>) -> Unit) {
        val atual = runCatching { Json.parseToJsonElement(app.mcpTexto.ifBlank { "{}" }).jsonObject["mcpServers"]!!.jsonObject }.getOrDefault(JsonObject(emptyMap()))
        val novo = LinkedHashMap(atual).also(muda)
        app.mcpTexto = if (novo.isEmpty()) "" else buildJsonObject { put("mcpServers", JsonObject(novo)) }.toString()
    }
    BackHandler { volta() }
    Column(Modifier.fillMaxSize().safeDrawingPadding().imePadding()) {
        Cabeca(stringResource(R.string.mcp), volta) {}
        LazyColumn(contentPadding = PaddingValues(20.dp, 8.dp, 20.dp, 32.dp), verticalArrangement = Arrangement.spacedBy(12.dp)) {
            item { Text(stringResource(R.string.mcp_dica), style = Corpo, color = cores.fraco) }
            items(lista, key = { it.nome }) { s -> Row(Modifier.fillMaxWidth().heightIn(min = 56.dp), verticalAlignment = Alignment.CenterVertically) {
                Column(Modifier.weight(1f)) {
                    Text(s.nome, fontSize = 16.sp, fontWeight = FontWeight.Medium)
                    val e = m.mcp.falhas[s.nome]?.let { app.diz(it) } ?: m.mcp.estado[s.nome]
                    Text(if (!e.isNullOrEmpty()) e else if (e != null) stringResource(R.string.mcp_ligado, m.mcp.quantas[s.nome] ?: 0) else s.url ?: s.comando.orEmpty(), fontSize = 13.sp, lineHeight = 18.sp, color = if (!e.isNullOrEmpty()) cores.ruim else cores.fraco, maxLines = 3)
                }
                Switch(s.ligado, { sim -> grava { l -> l[s.nome] = JsonObject(l.getValue(s.nome).jsonObject + ("disabled" to JsonPrimitive(!sim))) } })
                IconButton({ grava { it.remove(s.nome) } }) { Icone(Icones.x, cores.ruim, 20.dp, stringResource(R.string.apagar)) }
            } }
            item { Column(verticalArrangement = Arrangement.spacedBy(10.dp)) {
                Text(stringResource(R.string.mcp_novo), Modifier.padding(top = 12.dp), fontSize = 17.sp, fontWeight = FontWeight.SemiBold)
                OutlinedTextField(nome, { nome = it }, Modifier.fillMaxWidth(), singleLine = true, label = { Text(stringResource(R.string.nome)) })
                OutlinedTextField(onde, { onde = it }, Modifier.fillMaxWidth(), label = { Text(stringResource(R.string.mcp_onde)) }, placeholder = { Text("https://…/mcp") })
                OutlinedTextField(token, { token = it }, Modifier.fillMaxWidth(), singleLine = true, visualTransformation = PasswordVisualTransformation(), label = { Text(stringResource(R.string.mcp_token)) })
                Cheio(stringResource(R.string.concluir), onde.isNotBlank() && (nome.isNotBlank() || "mcpServers" in onde), Modifier.fillMaxWidth()) {
                    val t = onde.trim(); erro = ""
                    try {
                        // Um JSON inteiro, como o que os servidores publicam, entra como veio.
                        if (t.startsWith("{")) { val o = Json.parseToJsonElement(t).jsonObject; val dentro = o["mcpServers"] as? JsonObject; grava { l -> if (dentro != null) l.putAll(dentro) else l[nome.trim()] = o } }
                        else grava { l -> l[nome.trim()] = buildJsonObject {
                            if (t.startsWith("http://") || t.startsWith("https://")) { put("url", t); if (token.isNotBlank()) putJsonObject("headers") { put("Authorization", if (' ' in token.trim()) token.trim() else "Bearer ${token.trim()}") } }
                            else { put("command", "sh"); putJsonArray("args") { add("-c"); add(t) } }
                        } }
                        nome = ""; onde = ""; token = ""
                    } catch (e: IllegalArgumentException) { erro = app.conhecido(e) ?: app.getString(R.string.e_json) }
                }
                if (erro.isNotEmpty()) Text(erro, color = cores.ruim, fontSize = 15.sp)
            } }
        }
    }
}
