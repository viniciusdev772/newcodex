package dev.newcodex.app

import android.content.ClipData
import android.content.Context
import android.content.Intent
import androidx.activity.compose.BackHandler
import androidx.compose.foundation.background
import androidx.compose.foundation.clickable
import androidx.compose.foundation.layout.*
import androidx.compose.foundation.lazy.LazyColumn
import androidx.compose.foundation.lazy.LazyListScope
import androidx.compose.foundation.lazy.items
import androidx.compose.foundation.rememberScrollState
import androidx.compose.foundation.shape.CircleShape
import androidx.compose.foundation.text.KeyboardActions
import androidx.compose.foundation.text.KeyboardOptions
import androidx.compose.foundation.text.selection.SelectionContainer
import androidx.compose.foundation.verticalScroll
import androidx.compose.material3.*
import androidx.compose.runtime.*
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.draw.clip
import androidx.compose.ui.graphics.asImageBitmap
import androidx.compose.ui.platform.LocalContext
import androidx.compose.ui.res.pluralStringResource
import androidx.compose.ui.res.stringResource
import androidx.compose.ui.text.font.FontWeight
import androidx.compose.ui.text.input.ImeAction
import androidx.compose.ui.text.input.KeyboardType
import androidx.compose.ui.text.input.PasswordVisualTransformation
import androidx.compose.ui.text.input.VisualTransformation
import androidx.compose.ui.text.style.TextOverflow
import androidx.compose.ui.unit.dp
import androidx.compose.ui.unit.sp
import dev.newcodex.nucleo.*
import dev.newcodex.nucleo.LojaMcp.Companion.Famoso
import kotlinx.coroutines.CancellationException
import kotlinx.coroutines.Dispatchers
import kotlinx.coroutines.launch
import kotlinx.coroutines.withContext
import kotlinx.serialization.json.*

private sealed interface Onde { data object Lista : Onde; data object Catalogo : Onde; data object Colar : Onde; data object Importar : Onde; data object Valores : Onde; class Anuncio(val a: AnuncioMcp) : Onde; class Um(val nome: String) : Onde; class Editar(val nome: String) : Onde }

/** Os servidores MCP: os da pessoa, que valem em todo projeto, e os que o projeto traz e ela aprovou. */
@Composable fun TelaMcp(m: Motor, volta: () -> Unit) {
    val app = LocalContext.current.app; var onde by remember { mutableStateOf<Onde>(Onde.Lista) }
    fun sobe() { onde = when (val o = onde) { is Onde.Anuncio -> Onde.Catalogo; is Onde.Editar -> Onde.Um(o.nome); Onde.Lista -> { volta(); return }; else -> Onde.Lista } }
    BackHandler { sobe() }
    LaunchedEffect(app.mcpVez) { m.olhaMcp() }
    val pagina = "${stringResource(R.string.login_pronto)}<p><a href=\"newcodex://volta\">${stringResource(R.string.login_abrir)}</a>"
    fun entra(nome: String) { ServidorMcp.le(app.mcpTexto).plus(app.aprovadosMcp(m.projeto).map { ServidorMcp(it.nome, it.config) }).firstOrNull { it.nome == nome }?.let { s -> app.entraMcp(s, pagina) { m.religaMcp(nome) } } }
    /** Guarda com um nome livre e mostra o servidor; se ele pede login, já abre o navegador. */
    fun poe(nome: String, c: JsonObject, login: Boolean = false) { val n = app.nomeLivreMcp(nome); app.mudaMcp(n) { c }; onde = Onde.Um(n); if (login) entra(n) }
    when (val o = onde) {
        Onde.Lista -> Lista(m, ::sobe) { onde = it }
        Onde.Catalogo -> Catalogo(::sobe, { f -> if (f.id == "github") { if (app.gitHub != null) poe(f.id, buildJsonObject { put("url", f.url); putJsonObject("headers") { put("Authorization", "Bearer \${$GITHUB_DAQUI}") } }) else poe(f.id, buildJsonObject { put("url", f.url) }) } else poe(f.id, buildJsonObject { put("url", f.url) }, f.entra) }) { onde = Onde.Anuncio(it) }
        is Onde.Anuncio -> Anuncio(o.a, ::sobe) { c -> poe(ConfigMcp.nomeBom(o.a.id.substringAfterLast('/').removePrefix("mcp-").removeSuffix("-mcp").removeSuffix("-mcp-server")), c) }
        Onde.Colar -> Colar(::sobe) { l -> val (n, c) = l.entries.first(); if (l.size == 1) poe(n, c) else { l.forEach { (k, v) -> app.mudaMcp(app.nomeLivreMcp(k)) { v } }; onde = Onde.Lista } }
        Onde.Importar -> Importar(::sobe) { l -> l.forEach { a -> app.mudaMcp(app.nomeLivreMcp(a.nome)) { a.config } }; onde = Onde.Lista }
        Onde.Valores -> Valores(::sobe)
        is Onde.Um -> Um(o.nome, m, ::sobe, { entra(o.nome) }, { onde = Onde.Editar(o.nome) }, { onde = Onde.Lista }, volta)
        is Onde.Editar -> Editar(o.nome, ::sobe) { onde = Onde.Um(o.nome) }
    }
}

@Composable private fun corDe(e: EstadoMcp?) = when (e) { EstadoMcp.LIGADO, EstadoMcp.DORMINDO -> cores.bom; EstadoMcp.LOGIN -> cores.numero; EstadoMcp.FALHOU -> cores.ruim; else -> cores.fraco }
private fun nomeDo(e: EstadoMcp?) = when (e) { EstadoMcp.LIGADO -> R.string.m_ligado; EstadoMcp.DORMINDO -> R.string.m_dormindo; EstadoMcp.LIGANDO -> R.string.m_ligando; EstadoMcp.LOGIN -> R.string.m_pede_login; EstadoMcp.FALHOU -> R.string.m_falhou; else -> R.string.m_desligado }

@OptIn(ExperimentalMaterial3Api::class) @Composable private fun Lista(m: Motor, volta: () -> Unit, vai: (Onde) -> Unit) {
    val c = LocalContext.current; val app = c.app; val meus = remember(app.mcpVez) { ServidorMcp.le(app.mcpTexto) }; val vivos = remember(app.mcpEstado, app.mcpVez) { m.mcp.retratos.associateBy { it.nome } }; var novo by remember { mutableStateOf(false) }
    val doProjeto by produceState(emptyList<ConfigMcp.Achado>() to emptyList<ConfigMcp.Achado>(), app.mcpVez) { value = withContext(Dispatchers.IO) { app.pendentesMcp(m.projeto) to app.aprovadosMcp(m.projeto) } }
    Column(Modifier.fillMaxSize().safeDrawingPadding()) {
        Cabeca(stringResource(R.string.mcp), volta) { Cardapio(Icones.pontos, stringResource(R.string.arq_acoes)) { fecha -> Item(R.string.m_religar_todos) { fecha(); (meus.map { it.nome } + doProjeto.second.map { it.nome }).forEach(m::religaMcp) }; Item(R.string.m_valores) { fecha(); vai(Onde.Valores) }; if (meus.isNotEmpty()) Item(R.string.m_exportar) { fecha(); manda(c, meus.associate { it.nome to ConfigMcp.semSegredos(it.cru, it.nome) }) } } }
        if (vivos.values.any { it.estado == EstadoMcp.LIGANDO }) LinearProgressIndicator(Modifier.fillMaxWidth()) else HorizontalDivider()
        LazyColumn(Modifier.weight(1f), contentPadding = PaddingValues(16.dp, 12.dp, 16.dp, 24.dp), verticalArrangement = Arrangement.spacedBy(10.dp)) {
            item { Text(stringResource(R.string.m_dica), Modifier.padding(horizontal = 4.dp), fontSize = 15.sp, lineHeight = 22.sp, color = cores.fraco) }
            items(doProjeto.first, key = { "p" + it.chave }) { a -> Cartao { Column(Modifier.padding(16.dp), Arrangement.spacedBy(10.dp)) {
                Text(stringResource(R.string.m_do_projeto, a.nome), fontSize = 17.sp, lineHeight = 24.sp, fontWeight = FontWeight.SemiBold); OQueRoda(a.config); Text(stringResource(R.string.m_do_projeto_d, a.origem), fontSize = 14.sp, lineHeight = 20.sp, color = cores.fraco)
                Row(horizontalArrangement = Arrangement.spacedBy(10.dp)) { Borda(stringResource(R.string.m_agora_nao), true, Modifier.weight(1f)) { app.decideMcp(a, false) }; Cheio(stringResource(R.string.m_ligar), true, Modifier.weight(1f)) { app.decideMcp(a, true) } } } } }
            val todos = meus.map { Triple(it.nome, it.ligado, false) } + doProjeto.second.filter { a -> meus.none { it.nome == a.nome } }.map { Triple(it.nome, true, true) }
            if (todos.isNotEmpty()) item { Cartao { todos.forEachIndexed { i, (nome, ligado, dele) -> if (i > 0) Risca(); val r = vivos[nome]; val aqui = app.valeAqui(m.projeto, nome)
                Row(Modifier.fillMaxWidth().clickable { vai(Onde.Um(nome)) }.heightIn(min = 68.dp).padding(16.dp, 10.dp, 10.dp, 10.dp), verticalAlignment = Alignment.CenterVertically) {
                    Box(Modifier.size(9.dp).clip(CircleShape).background(if (ligado && aqui) corDe(r?.estado) else cores.linha))
                    Column(Modifier.weight(1f).padding(start = 14.dp, end = 8.dp)) { Text(nome, fontSize = 16.sp, fontWeight = FontWeight.Medium, maxLines = 1, overflow = TextOverflow.Ellipsis)
                        Text(if (!aqui) stringResource(R.string.m_fora_daqui) else if (!ligado) stringResource(R.string.m_desligado) else listOfNotNull(stringResource(nomeDo(r?.estado)), r?.ferramentas?.size?.takeIf { it > 0 }?.let { pluralStringResource(R.plurals.m_ferramentas, it, it) }, if (dele) stringResource(R.string.m_deste_projeto) else null).joinToString(" · "), fontSize = 14.sp, color = if (ligado && aqui && r?.estado in setOf(EstadoMcp.FALHOU, EstadoMcp.LOGIN)) corDe(r?.estado) else cores.fraco, maxLines = 1, overflow = TextOverflow.Ellipsis) }
                    if (!dele) Switch(ligado, { sim -> app.mudaMcp(nome) { JsonObject(if (sim) it - "disabled" - "enabled" else it - "enabled" + ("disabled" to JsonPrimitive(true))) } }) else Icone(Icones.frente, cores.fraco, 18.dp)
                } } } }
            item { Cheio(stringResource(R.string.m_acrescentar), modifier = Modifier.fillMaxWidth()) { novo = true } }
        }
    }
    if (novo) ModalBottomSheet({ novo = false }, containerColor = cores.fundo) { Column(Modifier.padding(16.dp, 0.dp, 16.dp, 28.dp), Arrangement.spacedBy(10.dp)) { Text(stringResource(R.string.m_acrescentar), Modifier.padding(horizontal = 4.dp), fontSize = 20.sp, fontWeight = FontWeight.SemiBold)
        Cartao { LinhaDoCartao(Icones.lupa, stringResource(R.string.m_catalogo), stringResource(R.string.m_catalogo_d)) { novo = false; vai(Onde.Catalogo) }; Risca(); LinhaDoCartao(Icones.lapis, stringResource(R.string.m_colar), stringResource(R.string.m_colar_d)) { novo = false; vai(Onde.Colar) }; Risca(); LinhaDoCartao(Icones.computador, stringResource(R.string.m_importar), stringResource(R.string.m_importar_d)) { novo = false; vai(Onde.Importar) } } } }
}

/** O comando inteiro ou o endereço, e o que nele merece atenção. */
@Composable private fun OQueRoda(c: JsonObject) { val perigo = ConfigMcp.perigosas(c)
    SelectionContainer { Text((if (c.texto("url") == null) "$ " else "") + ConfigMcp.mostra(c), Modifier.fillMaxWidth().clip(androidx.compose.foundation.shape.RoundedCornerShape(10.dp)).background(cores.fundo).padding(12.dp), style = Mono) }
    val env = c.obj("env").orEmpty().keys; if (env.isNotEmpty()) Text(stringResource(R.string.m_variaveis, env.joinToString()), fontSize = 13.sp, lineHeight = 18.sp, color = cores.fraco)
    if (perigo.isNotEmpty()) Text(stringResource(R.string.m_perigo, perigo.joinToString { k -> "$k=${limpa(textoDe(c.obj("env")!!.getValue(k)))}" }), fontSize = 14.sp, lineHeight = 20.sp, color = cores.ruim) }

private fun manda(c: Context, l: Map<String, JsonObject>) { val t = Json { prettyPrint = true }.encodeToString(JsonObject.serializer(), buildJsonObject { put("mcpServers", JsonObject(l)) }); runCatching { c.startActivity(Intent.createChooser(Intent(Intent.ACTION_SEND).setType("text/plain").putExtra(Intent.EXTRA_TEXT, t), null)) } }

// ---------- um servidor ----------

@OptIn(ExperimentalMaterial3Api::class) @Composable private fun Um(nome: String, m: Motor, volta: () -> Unit, entra: () -> Unit, edita: () -> Unit, sumiu: () -> Unit, paraConversa: () -> Unit) {
    val c = LocalContext.current; val app = c.app; val escopo = rememberCoroutineScope(); val meu = remember(app.mcpVez) { ServidorMcp.le(app.mcpTexto).firstOrNull { it.nome == nome } }
    val dele by produceState<ConfigMcp.Achado?>(null, app.mcpVez) { value = withContext(Dispatchers.IO) { app.aprovadosMcp(m.projeto).firstOrNull { it.nome == nome } } }; val s = meu ?: dele?.let { ServidorMcp(it.nome, it.config) }
    val r = remember(app.mcpEstado, app.mcpVez) { m.mcp.retratos.firstOrNull { it.nome == nome } }; var certeza by remember { mutableStateOf(false) }; var diario by remember { mutableStateOf(false) }; var ferramenta by remember { mutableStateOf<FerramentaMcp?>(null) }; var prompt by remember { mutableStateOf<PromptMcp?>(null) }; var procura by remember { mutableStateOf("") }
    val entrou = remember(app.mcpVez, app.mcpEstado, app.mcpEntrando) { s?.let(app.loginMcp::entrou) == true }; val porNavegador = s != null && !s.temCredencial; fun escolhe(muda: (JsonObject) -> JsonObject) = app.mudaMcp(nome) { muda(it) }
    Column(Modifier.fillMaxSize().safeDrawingPadding()) {
        Cabeca(nome, volta) { Cardapio(Icones.pontos, stringResource(R.string.arq_acoes)) { fecha -> Item(R.string.m_religar) { fecha(); m.religaMcp(nome) }; if (meu != null) { Item(R.string.m_editar) { fecha(); edita() }; Item(R.string.m_exportar_um) { fecha(); manda(c, mapOf(nome to ConfigMcp.semSegredos(meu.cru, nome))) } }; if (entrou) Item(R.string.sair) { fecha(); escopo.launch { s?.let { app.loginMcp.sai(it) }; m.religaMcp(nome) } }; HorizontalDivider(); Item(R.string.apagar, ruim = true) { fecha(); certeza = true } } }
        if (r?.estado == EstadoMcp.LIGANDO || app.mcpEntrando == nome) LinearProgressIndicator(Modifier.fillMaxWidth()) else HorizontalDivider()
        LazyColumn(Modifier.weight(1f).imePadding(), contentPadding = PaddingValues(16.dp, 12.dp, 16.dp, 32.dp), verticalArrangement = Arrangement.spacedBy(8.dp)) {
            item { Cartao { Column(Modifier.padding(16.dp), Arrangement.spacedBy(10.dp)) {
                Row(verticalAlignment = Alignment.CenterVertically) { Box(Modifier.size(10.dp).clip(CircleShape).background(corDe(r?.estado))); Text(stringResource(nomeDo(r?.estado)), Modifier.weight(1f).padding(start = 10.dp), fontSize = 17.sp, fontWeight = FontWeight.SemiBold); if (entrou) Text(stringResource(R.string.m_conectado), fontSize = 14.sp, color = cores.bom) }
                listOfNotNull(r?.quem?.ifEmpty { null }, r?.transporte?.ifEmpty { null }?.let { if (it == "stdio") "Linux" else it.uppercase() }, r?.versao?.ifEmpty { null }?.let { stringResource(R.string.m_protocolo, it) }).joinToString(" · ").let { if (it.isNotEmpty()) Text(it, fontSize = 14.sp, lineHeight = 20.sp, color = cores.fraco) }
                if (r?.estado == EstadoMcp.DORMINDO) Text(stringResource(R.string.m_dormindo_d), fontSize = 14.sp, lineHeight = 20.sp, color = cores.fraco)
                val erro = app.mcpErro?.takeIf { it.first == nome }?.second ?: r?.erro?.takeIf { r.estado == EstadoMcp.FALHOU }; if (erro != null) SelectionContainer { Text(app.diz(erro as? Exception ?: Exception(erro)), fontSize = 15.sp, lineHeight = 22.sp, color = cores.ruim) }
                if (app.mcpEntrando == nome) Row(verticalAlignment = Alignment.CenterVertically) { Text(stringResource(R.string.esperando), Modifier.weight(1f), fontSize = 14.sp, color = cores.fraco); Leve(stringResource(R.string.cancelar)) { app.desisteDoMcp() } }
                else if (r?.estado == EstadoMcp.LOGIN) { if (porNavegador) { Cheio(stringResource(R.string.m_entrar), modifier = Modifier.fillMaxWidth(), aoTocar = entra) }; if (meu != null) ComToken(nome, nome == "github" && app.gitHub != null) }
                else if (r?.estado == EstadoMcp.FALHOU) Borda(stringResource(R.string.m_religar), modifier = Modifier.fillMaxWidth()) { app.mcpErro = null; m.religaMcp(nome) }
                s?.let { ConfigMcp.citadas(it.cru).filter { v -> app.valorMcp(v) == null }.forEach { v -> key(v) { Valor(v) } } }
            } } }
            item { Cartao { Chave(R.string.m_neste_projeto, R.string.m_neste_projeto_d, app.valeAqui(m.projeto, nome)) { app.poeAqui(m.projeto, nome, it) }; if (meu != null) { Risca(); Chave(R.string.m_confia, R.string.m_confia_d, meu.confiaLeitura) { sim -> escolhe { JsonObject(if (sim) it + ("trust_read_only" to JsonPrimitive(true)) else it - "trust_read_only") } } } } }
            val f = r?.ferramentas.orEmpty(); if (f.isNotEmpty()) { item { Secao(R.string.m_ferramentas_t) }; if (f.size > 12) item { OutlinedTextField(procura, { procura = it }, Modifier.fillMaxWidth(), singleLine = true, placeholder = { Text(stringResource(R.string.m_procura, f.size)) }) }
                items(f.filter { procura.isBlank() || procura.trim().lowercase() in "${it.nome} ${it.titulo} ${it.descricao}".lowercase() }, key = { "f" + it.nome }) { t -> val desligada = s != null && (t.nome in s.sem || (s.so != null && t.nome !in s.so.orEmpty())); val livre = s != null && (t.nome in s.livres || (s.confiaLeitura && t.le && !t.apaga))
                    Cartao { Row(Modifier.fillMaxWidth().clickable { ferramenta = t }.padding(16.dp, 10.dp, 6.dp, 10.dp), verticalAlignment = Alignment.CenterVertically) {
                        Column(Modifier.weight(1f)) { Text(t.titulo.ifEmpty { t.nome }, fontSize = 15.sp, fontWeight = FontWeight.Medium, color = if (desligada) cores.fraco else cores.texto); if (t.descricao.isNotEmpty()) Text(t.descricao.lineSequence().first(), fontSize = 13.sp, lineHeight = 18.sp, color = cores.fraco, maxLines = 2, overflow = TextOverflow.Ellipsis)
                            Text(stringResource(if (desligada) R.string.m_desligada else if (livre) R.string.m_livre else R.string.m_pergunta), fontSize = 13.sp, color = if (livre && !desligada) cores.bom else cores.fraco) }
                        if (meu != null) Cardapio(Icones.baixo, stringResource(R.string.arq_acoes)) { fecha -> Item(R.string.m_pergunta, !desligada && t.nome !in meu.livres) { fecha(); escolhe { o -> liga(app, app.lista(o, "allowed_tools", t.nome, false), t.nome) } }; Item(R.string.m_livre, !desligada && t.nome in meu.livres) { fecha(); escolhe { o -> liga(app, app.lista(o, "allowed_tools", t.nome, true), t.nome) } }; Item(R.string.m_desligada, desligada) { fecha(); escolhe { o -> app.lista(app.lista(o, "allowed_tools", t.nome, false), "disabled_tools", t.nome, true) } } }
                    } } } }
            val ps = r?.prompts.orEmpty(); if (ps.isNotEmpty()) item { Secao(R.string.m_prompts); Cartao { ps.forEachIndexed { i, p -> if (i > 0) Risca(); LinhaDoCartao(Icones.balao, "/$nome:${p.nome}", p.descricao) { if (p.campos.isEmpty()) { m.usaPrompt(nome, p, JsonObject(emptyMap())) { app.mcpErro = nome to it }; paraConversa() } else prompt = p } } } }
            val rs = r?.recursos.orEmpty(); if (rs.isNotEmpty()) item { val modelo = stringResource(R.string.m_usa_recurso); Secao(R.string.m_recursos); Cartao { rs.take(60).forEachIndexed { i, x -> if (i > 0) Risca(); LinhaDoCartao(Icones.pasta, x.nome.ifEmpty { x.uri }, x.uri) { m.rascunho = (m.rascunho.trimEnd() + " " + modelo.format(x.uri, nome)).trim() + " "; m.foco++; paraConversa() } } } }
            if (!r?.instrucoes.isNullOrEmpty()) item { Secao(R.string.m_recado); Cartao { SelectionContainer { Text(r.instrucoes, Modifier.padding(16.dp), fontSize = 14.sp, lineHeight = 21.sp, color = cores.fraco) } } }
            s?.let { item { Secao(R.string.m_como_liga); Cartao { Column(Modifier.padding(12.dp), Arrangement.spacedBy(8.dp)) { OQueRoda(it.cru) } } } }
            val l = r?.diario.orEmpty(); if (l.isNotEmpty()) item { Row(Modifier.fillMaxWidth().clickable { diario = !diario }.padding(4.dp, 12.dp), verticalAlignment = Alignment.CenterVertically) { Text(stringResource(R.string.m_diario, l.size), Modifier.weight(1f), fontSize = 14.sp, fontWeight = FontWeight.Medium, color = cores.fraco); Icone(if (diario) Icones.baixo else Icones.frente, cores.fraco, 18.dp) }; if (diario) Cartao { SelectionContainer { Text(l.takeLast(80).joinToString("\n"), Modifier.padding(14.dp), style = Mono) } } }
        }
    }
    if (certeza) Certeza(stringResource(R.string.m_apagar_certeza, nome), stringResource(R.string.apagar), { certeza = false }) { certeza = false; val x = s; escopo.launch { if (x != null && entrou) app.loginMcp.sai(x); if (meu != null) app.mudaMcp(nome) { null } else dele?.let(app::esqueceMcp); sumiu() } }
    ferramenta?.let { t -> Ferramenta(nome, t, s != null && (t.nome in s.sem || (s.so != null && t.nome !in s.so.orEmpty())), m) { ferramenta = null } }
    prompt?.let { p -> FolhaDeCampos("/$nome:${p.nome}", p.descricao, p.campos, stringResource(R.string.enviar), { prompt = null }) { args -> prompt = null; m.usaPrompt(nome, p, args) { app.mcpErro = nome to it }; paraConversa() } }
    m.pedidoMcp?.let { p -> key(p) { FolhaDoPedido(p.pedido) { p.resposta.complete(it) } } }
}
/** Tira a ferramenta da lista das desligadas; numa lista de "só estas", ela entra. */
private fun liga(app: App, o: JsonObject, t: String): JsonObject { val x = app.lista(o, "disabled_tools", t, false); return if ("enabled_tools" in x) app.lista(x, "enabled_tools", t, true) else x }

/** Um token do próprio servidor, no lugar do login pelo navegador. */
@Suppress("DEPRECATION") @Composable private fun ComToken(nome: String, github: Boolean) { val app = LocalContext.current.app; var aberto by remember { mutableStateOf(github) }; var t by remember { mutableStateOf("") }
    fun poe(v: String) = app.mudaMcp(nome) { o -> JsonObject(o + ("headers" to JsonObject(o.obj("headers").orEmpty() + ("Authorization" to JsonPrimitive(v))))) }
    if (github) Borda(stringResource(R.string.m_usa_github), modifier = Modifier.fillMaxWidth()) { poe("Bearer \${$GITHUB_DAQUI}") }
    if (!aberto) Leve(stringResource(R.string.m_com_token)) { aberto = true } else { OutlinedTextField(t, { t = it }, Modifier.fillMaxWidth(), singleLine = true, label = { Text(stringResource(R.string.mcp_token)) }, visualTransformation = PasswordVisualTransformation(), keyboardOptions = KeyboardOptions(keyboardType = KeyboardType.Password)); Borda(stringResource(R.string.concluir), t.isNotBlank(), Modifier.fillMaxWidth()) { poe(t.trim().let { if (' ' in it) it else "Bearer $it" }) } } }
/** O valor que uma configuração cita e ainda não foi dado. */
@Suppress("DEPRECATION") @Composable private fun Valor(nome: String) { val app = LocalContext.current.app; var t by remember { mutableStateOf("") }; val segredo = ConfigMcp.ehSegredo(nome)
    OutlinedTextField(t, { t = it }, Modifier.fillMaxWidth(), singleLine = true, label = { Text(nome) }, visualTransformation = if (segredo) PasswordVisualTransformation() else VisualTransformation.None, keyboardOptions = KeyboardOptions(autoCorrectEnabled = false)); Borda(stringResource(R.string.m_guardar), t.isNotBlank(), Modifier.fillMaxWidth()) { app.guardaValor(nome, t.trim()) } }

/** O que a ferramenta faz e pede, e um jeito de a pessoa experimentar sem gastar modelo. */
@OptIn(ExperimentalMaterial3Api::class) @Composable private fun Ferramenta(servidor: String, t: FerramentaMcp, desligada: Boolean, m: Motor, fecha: () -> Unit) { val app = LocalContext.current.app; val escopo = rememberCoroutineScope(); val campos = remember { CampoMcp.de(t.esquema) }; val dito = remember { mutableStateMapOf<String, String>().apply { campos.forEach { if (it.padrao.isNotEmpty()) put(it.chave, it.padrao) } } }
    var ocupado by remember { mutableStateOf(false) }; var saida by remember { mutableStateOf("") }; var erro by remember { mutableStateOf("") }; var imagem by remember { mutableStateOf<String?>(null) }; var tentando by remember { mutableStateOf(false) }
    ModalBottomSheet(fecha, sheetState = rememberModalBottomSheetState(skipPartiallyExpanded = true), containerColor = cores.fundo) { Column(Modifier.verticalScroll(rememberScrollState()).padding(20.dp, 0.dp, 20.dp, 28.dp).imePadding(), Arrangement.spacedBy(12.dp)) {
        Text(t.titulo.ifEmpty { t.nome }, fontSize = 20.sp, fontWeight = FontWeight.SemiBold); if (t.titulo.isNotEmpty()) Text(t.nome, style = Mono, color = cores.fraco)
        if (t.descricao.isNotEmpty()) { var inteira by remember { mutableStateOf(false) }; Text(t.descricao, Modifier.clickable { inteira = !inteira }, fontSize = 15.sp, lineHeight = 22.sp, maxLines = if (inteira) Int.MAX_VALUE else 6, overflow = TextOverflow.Ellipsis) }
        if (t.le || t.apaga) Text(stringResource(if (t.apaga) R.string.m_diz_apaga else R.string.m_diz_le), fontSize = 14.sp, lineHeight = 20.sp, color = if (t.apaga) cores.ruim else cores.fraco)
        if (!tentando) { if (campos.isNotEmpty()) { Text(stringResource(R.string.m_recebe), fontSize = 14.sp, fontWeight = FontWeight.Medium, color = cores.fraco); for (x in campos) Column { Text(x.chave + if (x.obrigatorio) " *" else "", style = Mono); if (x.descricao.isNotEmpty()) Text(x.descricao, fontSize = 13.sp, lineHeight = 18.sp, color = cores.fraco) } }; if (!desligada) Borda(stringResource(R.string.m_experimentar), modifier = Modifier.fillMaxWidth()) { tentando = true } }
        else { Text(stringResource(R.string.m_experimentar_d), fontSize = 14.sp, lineHeight = 20.sp, color = cores.fraco); Campos(campos, dito)
            Cheio(stringResource(if (ocupado) R.string.carregando else R.string.m_rodar), !ocupado, Modifier.fillMaxWidth()) { ocupado = true; erro = ""; saida = ""; imagem = null; escopo.launch { try { val r = withContext(Dispatchers.Default) { m.mcp.experimenta(servidor, t.nome, CampoMcp.junta(campos, dito), object : OuvinteMcp by m.ouvinte { override fun anda(t: String) { escopo.launch { saida = t } } }) }; saida = if (r is JsonArray) r.mapNotNull { it.jsonObject.texto("text") }.joinToString("\n") else textoDe(r); imagem = (r as? JsonArray)?.firstNotNullOfOrNull { it.jsonObject.texto("image_url") } } catch (e: CancellationException) { throw e } catch (e: Exception) { erro = app.diz(e) } finally { ocupado = false } } } }
        if (erro.isNotEmpty()) SelectionContainer { Text(erro, fontSize = 14.sp, lineHeight = 20.sp, color = cores.ruim) }
        imagem?.let { u -> val b = remember(u) { runCatching { android.util.Base64.decode(u.substringAfter("base64,"), android.util.Base64.DEFAULT).let { android.graphics.BitmapFactory.decodeByteArray(it, 0, it.size) } }.getOrNull() }; if (b != null) androidx.compose.foundation.Image(b.asImageBitmap(), null, Modifier.fillMaxWidth()) }
        if (saida.isNotEmpty()) Cartao { SelectionContainer { Text(saida.take(20_000), Modifier.padding(14.dp), style = Mono) } }
    } } }

// ---------- formulários ----------

@OptIn(ExperimentalLayoutApi::class) @Suppress("DEPRECATION") @Composable fun Campos(l: List<CampoMcp>, dito: MutableMap<String, String>) { for (x in l) key(x.chave) { val v = dito[x.chave].orEmpty(); val rotulo = x.titulo + if (x.obrigatorio) " *" else ""
    Column(Modifier.fillMaxWidth(), Arrangement.spacedBy(6.dp)) { when (x.tipo) {
        CampoMcp.Tipo.SIM -> Row(verticalAlignment = Alignment.CenterVertically) { Text(rotulo, Modifier.weight(1f), fontSize = 16.sp); Switch(v == "true", { dito[x.chave] = "$it" }) }
        CampoMcp.Tipo.UM, CampoMcp.Tipo.VARIOS -> { Text(rotulo, fontSize = 15.sp); val marcados = v.split('\n').filter { it.isNotEmpty() }.toSet(); FlowRow(horizontalArrangement = Arrangement.spacedBy(8.dp)) { for ((o, n) in x.opcoes) FilterChip(o in marcados, { dito[x.chave] = if (x.tipo == CampoMcp.Tipo.UM) (if (o in marcados && !x.obrigatorio) "" else o) else (if (o in marcados) marcados - o else marcados + o).joinToString("\n") }, { Text(n) }) } }
        else -> OutlinedTextField(v, { dito[x.chave] = it }, Modifier.fillMaxWidth(), label = { Text(rotulo) }, placeholder = if (x.tipo == CampoMcp.Tipo.JSON) ({ Text("{ }  [ ]") }) else null, singleLine = x.segredo || x.tipo != CampoMcp.Tipo.TEXTO && x.tipo != CampoMcp.Tipo.JSON, visualTransformation = if (x.segredo) PasswordVisualTransformation() else VisualTransformation.None, keyboardOptions = KeyboardOptions(autoCorrectEnabled = !x.segredo, keyboardType = if (x.tipo == CampoMcp.Tipo.NUMERO || x.tipo == CampoMcp.Tipo.INTEIRO) KeyboardType.Number else if (x.segredo) KeyboardType.Password else KeyboardType.Text)) }
        if (x.descricao.isNotEmpty()) Text(x.descricao, fontSize = 13.sp, lineHeight = 18.sp, color = cores.fraco) } } }

@OptIn(ExperimentalMaterial3Api::class) @Composable fun FolhaDeCampos(titulo: String, dica: String, campos: List<CampoMcp>, botao: String, fecha: () -> Unit, pronto: (JsonObject) -> Unit) { val app = LocalContext.current.app; val dito = remember { mutableStateMapOf<String, String>().apply { campos.forEach { if (it.padrao.isNotEmpty()) put(it.chave, it.padrao) } } }; var erro by remember { mutableStateOf("") }
    ModalBottomSheet(fecha, sheetState = rememberModalBottomSheetState(skipPartiallyExpanded = true), containerColor = cores.fundo) { Column(Modifier.verticalScroll(rememberScrollState()).padding(20.dp, 0.dp, 20.dp, 28.dp).imePadding(), Arrangement.spacedBy(14.dp)) { Text(titulo, fontSize = 20.sp, lineHeight = 27.sp, fontWeight = FontWeight.SemiBold); if (dica.isNotEmpty()) Text(dica, fontSize = 15.sp, lineHeight = 22.sp, color = cores.fraco)
        Campos(campos, dito); if (erro.isNotEmpty()) Text(erro, fontSize = 14.sp, color = cores.ruim); Cheio(botao, modifier = Modifier.fillMaxWidth()) { try { pronto(CampoMcp.junta(campos, dito)) } catch (e: IllegalArgumentException) { erro = app.diz(e) } } } } }

/** Um servidor pergunta algo no meio do trabalho. Quem pergunta fica à vista: ele pode estar pedindo mais do que devia. */
@OptIn(ExperimentalMaterial3Api::class) @Composable fun FolhaDoPedido(p: PedidoMcp, responde: (RespostaMcp) -> Unit) { val c = LocalContext.current; val app = c.app; val dito = remember { mutableStateMapOf<String, String>().apply { p.campos.forEach { if (it.padrao.isNotEmpty()) put(it.chave, it.padrao) } } }; var erro by remember { mutableStateOf("") }
    ModalBottomSheet({}, sheetState = rememberModalBottomSheetState(skipPartiallyExpanded = true, confirmValueChange = { it != SheetValue.Hidden }), containerColor = cores.fundo, dragHandle = null, properties = ModalBottomSheetProperties(shouldDismissOnBackPress = false)) { Column(Modifier.verticalScroll(rememberScrollState()).padding(20.dp, 24.dp, 20.dp, 20.dp).imePadding(), Arrangement.spacedBy(14.dp)) {
        Text(stringResource(R.string.m_quer_saber, p.servidor), fontSize = 20.sp, lineHeight = 27.sp, fontWeight = FontWeight.SemiBold); Text(p.mensagem, style = Corpo)
        val u = p.url; if (u != null) SelectionContainer { Text(u, style = Mono, color = cores.azul) } else Campos(p.campos, dito); Text(stringResource(if (u != null) R.string.m_url_cuidado else R.string.m_dados_cuidado), fontSize = 13.sp, lineHeight = 18.sp, color = cores.fraco); if (erro.isNotEmpty()) Text(erro, fontSize = 14.sp, color = cores.ruim)
        Row(horizontalArrangement = Arrangement.spacedBy(12.dp)) { Borda(stringResource(R.string.recusar), true, Modifier.weight(1f)) { responde(RespostaMcp.RECUSA) }; Cheio(stringResource(if (u != null) R.string.a_abre else R.string.enviar), true, Modifier.weight(1f)) { if (u != null) { abreNoNavegador(c, u); responde(RespostaMcp("accept")) } else try { responde(RespostaMcp("accept", CampoMcp.junta(p.campos, dito))) } catch (e: IllegalArgumentException) { erro = app.diz(e) } } }
    } } }

// ---------- acrescentar ----------

private val TEMAS = mapOf(Famoso.Tema.CODIGO to R.string.m_t_codigo, Famoso.Tema.DADOS to R.string.m_t_dados, Famoso.Tema.BUSCA to R.string.m_t_busca, Famoso.Tema.TRABALHO to R.string.m_t_trabalho, Famoso.Tema.DESENHO to R.string.m_t_desenho, Famoso.Tema.DINHEIRO to R.string.m_t_dinheiro)

@Composable private fun Catalogo(volta: () -> Unit, famoso: (Famoso) -> Unit, abre: (AnuncioMcp) -> Unit) { val app = LocalContext.current.app; val escopo = rememberCoroutineScope(); var q by rememberSaveableText(); var l by remember { mutableStateOf<List<AnuncioMcp>?>(null) }; var mais by remember { mutableStateOf<String?>(null) }; var ocupado by remember { mutableStateOf(false) }; var erro by remember { mutableStateOf("") }
    fun busca(cursor: String? = null) { if (ocupado || q.trim().length < 2) return; ocupado = true; erro = ""; escopo.launch { try { val p = withContext(Dispatchers.Default) { app.lojaMcp.busca(q, cursor) }; l = (if (cursor == null) emptyList() else l.orEmpty()) + p.l; mais = p.proxima } catch (e: CancellationException) { throw e } catch (e: Exception) { erro = app.diz(e) } finally { ocupado = false } } }
    LaunchedEffect(Unit) { if (q.isNotBlank()) busca() }
    Column(Modifier.fillMaxSize().safeDrawingPadding()) { Cabeca(stringResource(R.string.m_catalogo), volta); if (ocupado) LinearProgressIndicator(Modifier.fillMaxWidth()) else HorizontalDivider()
        OutlinedTextField(q, { q = it; if (it.isBlank()) { l = null; erro = "" } }, Modifier.fillMaxWidth().padding(16.dp, 12.dp, 16.dp, 4.dp), singleLine = true, placeholder = { Text(stringResource(R.string.m_busca)) }, leadingIcon = { Icone(Icones.lupa, cores.fraco, 20.dp) }, keyboardOptions = KeyboardOptions(imeAction = ImeAction.Search), keyboardActions = KeyboardActions { busca() })
        LazyColumn(Modifier.weight(1f).imePadding(), contentPadding = PaddingValues(16.dp, 8.dp, 16.dp, 32.dp), verticalArrangement = Arrangement.spacedBy(8.dp)) {
            if (erro.isNotEmpty()) item { Text(erro, fontSize = 15.sp, color = cores.ruim) }
            val x = l; if (x == null) famosos(famoso) else { item { Text(stringResource(R.string.m_catalogo_aviso), Modifier.padding(4.dp), fontSize = 13.sp, lineHeight = 18.sp, color = cores.fraco) }; if (x.isEmpty() && !ocupado) item { Text(stringResource(R.string.m_nada), Modifier.padding(4.dp), style = Corpo, color = cores.fraco) }
                items(x, key = { it.id }) { a -> Cartao { Column(Modifier.fillMaxWidth().clickable { abre(a) }.padding(16.dp, 12.dp), Arrangement.spacedBy(3.dp)) { Text(a.titulo, fontSize = 16.sp, lineHeight = 22.sp, fontWeight = FontWeight.Medium); Text(a.id, fontSize = 13.sp, color = cores.fraco, maxLines = 1, overflow = TextOverflow.Ellipsis); if (a.descricao.isNotEmpty()) Text(a.descricao, fontSize = 14.sp, lineHeight = 20.sp, color = cores.fraco, maxLines = 3, overflow = TextOverflow.Ellipsis)
                    Text(if (a.jeitos.isEmpty()) stringResource(R.string.m_nao_roda) else listOfNotNull(if (a.jeitos.any { it.remoto }) stringResource(R.string.m_remoto) else null, if (a.jeitos.any { !it.remoto }) stringResource(R.string.m_no_linux) else null).joinToString(" · "), fontSize = 13.sp, color = if (a.jeitos.isEmpty()) cores.numero else cores.azul) } } }
                if (mais != null) item { Borda(stringResource(R.string.m_mais), !ocupado, Modifier.fillMaxWidth()) { busca(mais) } } }
        } } }
@Composable private fun rememberSaveableText() = androidx.compose.runtime.saveable.rememberSaveable { mutableStateOf("") }
private fun LazyListScope.famosos(toca: (Famoso) -> Unit) { for ((tema, l) in LojaMcp.FAMOSOS.groupBy { it.tema }) { item { Secao(TEMAS.getValue(tema)) }; item { Cartao { l.forEachIndexed { i, f -> if (i > 0) Risca(); LinhaDoCartao(if (f.entra) Icones.pessoa else Icones.mais, f.nome, stringResource(if (f.id == "github") R.string.m_f_github else if (f.entra) R.string.m_f_login else R.string.m_f_livre)) { toca(f) } } } } } }

@OptIn(ExperimentalLayoutApi::class) @Composable private fun Anuncio(a: AnuncioMcp, volta: () -> Unit, pronto: (JsonObject) -> Unit) { val c = LocalContext.current; val app = c.app; var qual by remember { mutableIntStateOf(0) }; val dito = remember { mutableStateMapOf<String, String>() }; var erro by remember { mutableStateOf("") }
    Column(Modifier.fillMaxSize().safeDrawingPadding().imePadding()) { Cabeca(a.titulo, volta); HorizontalDivider()
        Column(Modifier.weight(1f).verticalScroll(rememberScrollState()).padding(20.dp, 14.dp), Arrangement.spacedBy(14.dp)) {
            Text("${a.id} · ${a.versao}", fontSize = 14.sp, color = cores.fraco); if (a.descricao.isNotEmpty()) Text(a.descricao, style = Corpo)
            FlowRow(horizontalArrangement = Arrangement.spacedBy(8.dp)) { a.repo?.let { u -> AssistChip({ abreNoNavegador(c, u) }, { Text(stringResource(R.string.m_codigo)) }) }; a.site?.let { u -> AssistChip({ abreNoNavegador(c, u) }, { Text(stringResource(R.string.m_site)) }) } }
            val j = a.jeitos.getOrNull(qual); if (j == null) Text(stringResource(R.string.m_nao_roda_d), fontSize = 15.sp, lineHeight = 22.sp, color = cores.numero) else {
                if (a.jeitos.size > 1) a.jeitos.forEachIndexed { i, x -> Row(Modifier.fillMaxWidth().clickable { qual = i }, verticalAlignment = Alignment.CenterVertically) { RadioButton(i == qual, { qual = i }); Column(Modifier.weight(1f)) { Text(stringResource(if (x.remoto) R.string.m_remoto else R.string.m_no_linux), fontSize = 15.sp); Text(x.onde, style = Mono, color = cores.fraco, maxLines = 2, overflow = TextOverflow.Ellipsis) } } } else Text((if (j.remoto) "" else "$ ") + j.onde, style = Mono, color = cores.fraco)
                Campos(j.campos, dito); Text(stringResource(if (j.remoto) R.string.m_cuidado_remoto else R.string.m_cuidado_linux), fontSize = 14.sp, lineHeight = 20.sp, color = cores.fraco) }
            if (erro.isNotEmpty()) Text(erro, fontSize = 15.sp, color = cores.ruim) }
        a.jeitos.getOrNull(qual)?.let { j -> Cheio(stringResource(R.string.m_acrescentar), modifier = Modifier.fillMaxWidth().padding(20.dp, 12.dp)) { try { pronto(j.pronto(j.campos.associate { it.chave to dito[it.chave].orEmpty() })) } catch (e: IllegalArgumentException) { erro = app.diz(e) } } } } }

@Composable private fun Colar(volta: () -> Unit, pronto: (Map<String, JsonObject>) -> Unit) { val c = LocalContext.current; val app = c.app; var t by remember { mutableStateOf("") }; var nome by remember { mutableStateOf("") }
    val lido = remember(t, nome) { if (t.isBlank()) null else runCatching { ConfigMcp.entende(t, nome.trim()) } }
    Column(Modifier.fillMaxSize().safeDrawingPadding().imePadding()) { Cabeca(stringResource(R.string.m_colar), volta) { TextButton({ c.getSystemService(android.content.ClipboardManager::class.java).primaryClip?.takeIf { it.itemCount > 0 }?.getItemAt(0)?.coerceToText(c)?.let { t = "$it" } }) { Text(stringResource(R.string.m_cola), fontSize = 15.sp) } }; HorizontalDivider()
        Column(Modifier.weight(1f).verticalScroll(rememberScrollState()).padding(20.dp, 14.dp), Arrangement.spacedBy(14.dp)) { Text(stringResource(R.string.m_colar_dica), fontSize = 15.sp, lineHeight = 22.sp, color = cores.fraco)
            OutlinedTextField(t, { t = it }, Modifier.fillMaxWidth().heightIn(min = 130.dp), textStyle = Mono, placeholder = { Text("https://…/mcp\nnpx -y …\n{ \"mcpServers\": … }", style = Mono) }, keyboardOptions = KeyboardOptions(autoCorrectEnabled = false))
            val l = lido?.getOrNull(); if (l != null) { if (l.size == 1) OutlinedTextField(nome, { nome = it }, Modifier.fillMaxWidth(), singleLine = true, label = { Text(stringResource(R.string.nome)) }, placeholder = { Text(l.keys.first()) }); for ((n, x) in l) { Text(n, fontSize = 16.sp, fontWeight = FontWeight.SemiBold); OQueRoda(x) } }
            lido?.exceptionOrNull()?.let { e -> Text(app.diz(e as? Exception ?: Exception(e)), fontSize = 15.sp, lineHeight = 22.sp, color = cores.fraco) } }
        Cheio(stringResource(R.string.m_acrescentar), lido?.isSuccess == true, Modifier.fillMaxWidth().padding(20.dp, 12.dp)) { lido?.getOrNull()?.let(pronto) } } }

@Composable private fun Importar(volta: () -> Unit, pronto: (List<ConfigMcp.Achado>) -> Unit) { val app = LocalContext.current.app; val l by produceState<List<ConfigMcp.Achado>?>(null) { value = withContext(Dispatchers.IO) { if (app.linux.instalado) ConfigMcp.deOutros(app.linux.raiz.resolve("root")) else emptyList() } }; val marcados = remember { mutableStateListOf<String>() }
    Column(Modifier.fillMaxSize().safeDrawingPadding()) { Cabeca(stringResource(R.string.m_importar), volta); HorizontalDivider()
        LazyColumn(Modifier.weight(1f), contentPadding = PaddingValues(16.dp, 12.dp), verticalArrangement = Arrangement.spacedBy(8.dp)) { item { Text(stringResource(if (l?.isEmpty() == true) R.string.m_importar_nada else R.string.m_importar_dica), Modifier.padding(4.dp), fontSize = 15.sp, lineHeight = 22.sp, color = cores.fraco) }
            items(l.orEmpty(), key = { it.chave }) { a -> Cartao { Row(Modifier.fillMaxWidth().clickable { if (!marcados.remove(a.chave)) marcados += a.chave }.padding(16.dp, 12.dp, 8.dp, 12.dp), verticalAlignment = Alignment.CenterVertically) { Column(Modifier.weight(1f), Arrangement.spacedBy(6.dp)) { Text("${a.nome} · ${a.origem}", fontSize = 16.sp, fontWeight = FontWeight.Medium); OQueRoda(a.config) }; Checkbox(a.chave in marcados, { if (!marcados.remove(a.chave)) marcados += a.chave }) } } } }
        if (marcados.isNotEmpty()) Cheio(stringResource(R.string.m_acrescentar), modifier = Modifier.fillMaxWidth().padding(20.dp, 12.dp)) { pronto(l.orEmpty().filter { it.chave in marcados }) } } }

/** A configuração como texto, para o que a tela não oferece: prazos, pastas, cabeçalhos. */
@Composable private fun Editar(nome: String, volta: () -> Unit, pronto: () -> Unit) { val app = LocalContext.current.app; val de = remember { ServidorMcp.le(app.mcpTexto).firstOrNull { it.nome == nome }?.cru ?: JsonObject(emptyMap()) }; var t by remember { mutableStateOf(Json { prettyPrint = true }.encodeToString(JsonObject.serializer(), de)) }; var erro by remember { mutableStateOf("") }
    Column(Modifier.fillMaxSize().safeDrawingPadding().imePadding()) { Cabeca(stringResource(R.string.m_editar), volta); HorizontalDivider(); Column(Modifier.weight(1f).verticalScroll(rememberScrollState()).padding(20.dp, 14.dp), Arrangement.spacedBy(12.dp)) { Text(stringResource(R.string.m_editar_d), fontSize = 14.sp, lineHeight = 20.sp, color = cores.fraco); OutlinedTextField(t, { t = it }, Modifier.fillMaxWidth(), textStyle = Mono, keyboardOptions = KeyboardOptions(autoCorrectEnabled = false)); if (erro.isNotEmpty()) Text(erro, fontSize = 15.sp, color = cores.ruim) }
        Cheio(stringResource(R.string.m_guardar), modifier = Modifier.fillMaxWidth().padding(20.dp, 12.dp)) { try { val c = ConfigMcp.deJson(t, nome).values.single(); app.mudaMcp(nome) { c }; pronto() } catch (e: IllegalArgumentException) { erro = app.diz(e) } catch (_: NoSuchElementException) { erro = app.getString(R.string.e_json) } } } }

/** Os valores citados como ${NOME}. Eles não aparecem: dá para trocar ou apagar. */
@Composable private fun Valores(volta: () -> Unit) { val app = LocalContext.current.app; val l = remember(app.mcpVez) { app.nomesDeValor }; var novo by remember { mutableStateOf("") }; var troca by remember { mutableStateOf<String?>(null) }
    Column(Modifier.fillMaxSize().safeDrawingPadding().imePadding()) { Cabeca(stringResource(R.string.m_valores), volta); HorizontalDivider(); Column(Modifier.verticalScroll(rememberScrollState()).padding(20.dp, 14.dp), Arrangement.spacedBy(12.dp)) { Text(stringResource(R.string.m_valores_d), fontSize = 15.sp, lineHeight = 22.sp, color = cores.fraco)
        if (l.isNotEmpty()) Cartao { l.forEachIndexed { i, n -> if (i > 0) Risca(); Row(Modifier.fillMaxWidth().clickable { troca = n }.padding(16.dp, 6.dp, 6.dp, 6.dp), verticalAlignment = Alignment.CenterVertically) { Text(n, Modifier.weight(1f), style = Mono); Text("••••", color = cores.fraco); IconButton({ app.guardaValor(n, null) }) { Icone(Icones.x, cores.ruim, 20.dp, stringResource(R.string.apagar)) } } } }
        troca?.let { n -> key(n, app.mcpVez) { Valor(n) } }; OutlinedTextField(novo, { x -> novo = x.filter { it.isLetterOrDigit() || it == '_' } }, Modifier.fillMaxWidth(), singleLine = true, label = { Text(stringResource(R.string.m_valor_novo)) }, keyboardOptions = KeyboardOptions(autoCorrectEnabled = false)); Borda(stringResource(R.string.m_acrescentar_valor), novo.isNotBlank(), Modifier.fillMaxWidth()) { troca = novo; novo = "" } } } }
