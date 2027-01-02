package dev.newcodex.app

import android.Manifest
import android.app.PendingIntent
import android.content.ComponentName
import android.content.Context
import android.content.Intent
import android.content.pm.PackageInstaller
import android.content.pm.PackageManager
import android.net.Uri
import android.os.Build
import android.provider.AlarmClock
import android.provider.CalendarContract
import android.provider.ContactsContract.CommonDataKinds.Phone
import android.provider.ContactsContract.CommonDataKinds.Email
import android.provider.Settings
import android.telephony.PhoneNumberUtils
import android.telephony.TelephonyManager
import androidx.compose.runtime.*
import androidx.core.content.edit
import androidx.core.content.pm.PackageInfoCompat
import dev.newcodex.nucleo.*
import kotlinx.coroutines.*
import kotlinx.serialization.json.*
import java.io.File
import java.text.Normalizer

/**
 * Os outros apps do celular. Duas partes: o que qualquer app pode fazer (abrir outro já com a mensagem escrita, e a pessoa toca em enviar) e, com o ajudante
 * instalado (`maos/`), usar a tela deles e as notificações. O porquê de cada caminho está em `docs/controle-do-celular.md`.
 */
class Telefone(private val app: App) {
    private val prefs = app.getSharedPreferences("celular", Context.MODE_PRIVATE); private val pm = app.packageManager
    /** Os apps que o agente pode ver e usar. Começa vazio: cada um é uma escolha da pessoa. */
    var liberados by mutableStateOf(prefs.getStringSet("liberados", emptySet()).orEmpty().toSet()); private set
    fun libera(pacote: String, sim: Boolean) { liberados = if (sim) liberados + pacote else liberados - pacote; prefs.edit { putStringSet("liberados", liberados) } }

    // ---------- o ajudante ----------

    /** `meu`: assinado com a mesma chave. Um app com o mesmo nome e outra assinatura não é o ajudante, e nada é pedido a ele. */
    class Estado(val instalado: Boolean, val meu: Boolean, val tela: Boolean, val avisos: Boolean, /** O instalado é de antes do que este app sabe pedir. */ val velho: Boolean = false, /** A chave está ligada, mas o Android não deixou o serviço rodando. */ val parado: Boolean = false)
    var estado by mutableStateOf(Estado(false, false, false, false)); private set
    fun olha(): Estado { val versao = runCatching { pm.getPackageInfo(AJUDANTE, 0) }.getOrNull(); val meu = versao != null && pm.checkSignatures(app.packageName, AJUDANTE) == PackageManager.SIGNATURE_MATCH
        // As chaves do Android, e não o processo dele: ele pode estar dormindo.
        fun ligado(chave: String, classe: String) = meu && Settings.Secure.getString(app.contentResolver, chave).orEmpty().split(':').any { ComponentName.unflattenFromString(it) == ComponentName(AJUDANTE, classe) }
        val velho = meu && PackageInfoCompat.getLongVersionCode(versao!!) < PRECISA
        return Estado(versao != null, meu, ligado(Settings.Secure.ENABLED_ACCESSIBILITY_SERVICES, "$AJUDANTE.Maos"), ligado("enabled_notification_listeners", "$AJUDANTE.Ouvidos"), velho) }
    private var relendo: Job? = null
    fun rele() { relendo?.cancel(); relendo = app.escopo.launch { val e = withContext(Dispatchers.IO) { olha() }; val parado = e.tela && !e.velho && estado.parado; estado = Estado(e.instalado, e.meu, e.tela, e.avisos, e.velho, parado)
        if (e.tela && !e.velho) { val p = !acordado(); estado = Estado(e.instalado, e.meu, e.tela, e.avisos, e.velho, p) } } }
    /**
     * O serviço do ajudante está mesmo de pé? A HyperOS, sobretudo depois de atualizar um app, deixa a chave ligada e o serviço por abrir. Perguntar já acorda o processo dele, e o
     * Android pode terminar de ligá-lo em seguida: por isso a espera. Se não ligar, só a pessoa resolve, abrindo o ajudante uma vez.
     */
    suspend fun acordado(): Boolean { repeat(12) { if (it > 0) delay(500); if (runCatching { (chama(JsonObject(mapOf("op" to JsonPrimitive("estado")))).first["maos"] as? JsonPrimitive)?.booleanOrNull == true }.getOrDefault(false)) return true }; return false }
    fun religa(c: Context) { Fundo.abre(c, listOfNotNull(pm.getLaunchIntentForPackage(AJUDANTE))) }

    private suspend fun pede(o: JsonObject): Pair<JsonObject, ByteArray?> { val r = chama(o); if (r.first.texto("erro") != "desligado" || o.texto("op") in setOf("desliga", "larga", "resposta", "recados", "responde", "tira")) return r
        if (!withContext(Dispatchers.IO) { olha() }.tela) return r
        return if (acordado()) chama(o) else { rele(); JsonObject(mapOf("erro" to JsonPrimitive("parado_so"))) to null } }
    private suspend fun chama(o: JsonObject): Pair<JsonObject, ByteArray?> = withContext(Dispatchers.IO) { if (!olha().meu) return@withContext JsonObject(mapOf("erro" to JsonPrimitive("desligado"))) to null
        val b = try { app.contentResolver.call(Uri.parse("content://$AJUDANTE.porta"), "pede", o.toString(), null) } catch (e: RuntimeException) { throw IllegalArgumentException("the NewCodex helper did not answer: ${e.message}") } ?: throw IllegalArgumentException("the NewCodex helper did not answer")
        Json.parseToJsonElement(b.getString("r")!!).jsonObject to b.getByteArray("foto") }
    /** Uma vista da tela por conversa: duas ao mesmo tempo não se confundem. */
    fun celular(para: () -> Unit) = Celular(::pede, { liberados }, ::nomeDe, app.packageName, para, if (Build.VERSION.SDK_INT >= 30) fundo.tela() else null, ::leFoto)
    /** O Tesseract, no Linux do app: nada sai do celular. Instalado no primeiro uso. */
    private suspend fun leFoto(jpg: ByteArray): String = withContext(Dispatchers.IO) { require(app.linux.instalado) { "reading text from pictures needs the app's Linux environment, which the user turns on in the menu. Take a screenshot instead" }; val (aqui, la) = app.linux.rascunho()
        try { aqui.resolve("t.jpg").writeBytes(jpg); val pasta = app.filesDir.resolve("projetos").apply { mkdirs() }.canonicalFile; fun roda(c: String, s: Int) = Comando(app.linux, c, pasta).let { x -> if (!x.espera(s * 1000L)) x.para("timed out"); x }
            if (!app.linux.tem(Linux.OCR)) roda("apk add --no-cache ${Linux.OCR.apk}", 400).let { require(app.linux.tem(Linux.OCR)) { "the text reader could not be installed: ${limpa(it.tudo()).takeLast(300)}" } }
            roda("OMP_THREAD_LIMIT=2 tesseract $la/t.jpg $la/t -l por+eng+spa --psm 11 tsv", 60).let { x -> aqui.resolve("t.tsv").takeIf { it.isFile }?.readText() ?: throw IllegalArgumentException("the text could not be read: ${limpa(x.tudo()).takeLast(300)}") } } finally { aqui.deleteRecursively() } }
    /** A tela escondida, e o pareamento dela. */
    val fundo by lazy { SegundoPlanoDoApp(app) }

    /** A pergunta por cima do app em uso, para a pessoa aprovar vendo o que aprova. Devolve null se ela não respondeu por ali. */
    suspend fun perguntaPorCima(id: String, titulo: String, texto: String): Boolean? { if (!olha().let { it.tela && !it.velho }) return null; fun o(op: String, vararg p: Pair<String, String>) = JsonObject((listOf("op" to op, "id" to id) + p).associate { (k, v) -> k to JsonPrimitive(v) })
        try { if (pede(o("pergunta", "titulo" to titulo, "texto" to texto, "sim" to app.getString(R.string.cel_sim), "nao" to app.getString(R.string.cel_nao))).first.texto("erro") != null) return null
            while (true) when (pede(o("resposta")).first.texto("dita")) { "" -> Unit; "sim" -> return true; "nao" -> return false; else -> return null }
        } catch (_: IllegalArgumentException) { return null } finally { withContext(NonCancellable) { runCatching { pede(JsonObject(o("resposta") + ("cancela" to JsonPrimitive(true)))) } } } }
    fun desliga() { app.escopo.launch { runCatching { pede(JsonObject(mapOf("op" to JsonPrimitive("desliga")))) }; delay(600); rele() } }

    private val daqui = Atualizador(app.filesDir.resolve("ajudante"), indice = "maos.json")
    var quanto by mutableStateOf<Int?>(null); private set
    var erro by mutableStateOf<Exception?>(null)
    /** Baixa da mesma release do app, confere a soma e entrega ao instalador do Android, que pergunta à pessoa. */
    fun instala(c: Context) { if (quanto != null) return
        if (!pm.canRequestPackageInstalls()) { Fundo.abre(c, listOf(Intent(Settings.ACTION_MANAGE_UNKNOWN_APP_SOURCES, Uri.parse("package:${app.packageName}")))); return }
        quanto = 0; erro = null
        app.escopo.launch { try { val tem = withContext(Dispatchers.IO) { runCatching { PackageInfoCompat.getLongVersionCode(pm.getPackageInfo(AJUDANTE, 0)).toInt() }.getOrDefault(0) }; val v = daqui.procura(tem) ?: return@launch
            val f = daqui.baixa(v) { q -> app.naTela { quanto = q } }; withContext(Dispatchers.IO) { entrega(f) } } catch (e: CancellationException) { throw e } catch (e: Exception) { erro = e } finally { quanto = null } } }
    private fun entrega(f: File) { val quem = pm.packageInstaller; val id = quem.createSession(PackageInstaller.SessionParams(PackageInstaller.SessionParams.MODE_FULL_INSTALL).apply { setAppPackageName(AJUDANTE); setSize(f.length()) })
        try { quem.openSession(id).use { s -> s.openWrite("maos.apk", 0, f.length()).use { x -> f.inputStream().use { it.copyTo(x) }; s.fsync(x) }
            s.commit(PendingIntent.getBroadcast(app, id, Intent(app, Chegada::class.java).setAction(Chegada.AJUDANTE), PendingIntent.FLAG_UPDATE_CURRENT or if (Build.VERSION.SDK_INT >= 31) PendingIntent.FLAG_MUTABLE else 0).intentSender) } } catch (e: Exception) { runCatching { quem.abandonSession(id) }; throw e } }
    fun terminou(i: Intent) { when (val s = i.getIntExtra(PackageInstaller.EXTRA_STATUS, PackageInstaller.STATUS_FAILURE)) {
        PackageInstaller.STATUS_PENDING_USER_ACTION -> androidx.core.content.IntentCompat.getParcelableExtra(i, Intent.EXTRA_INTENT, Intent::class.java)?.let { x -> runCatching { app.startActivity(x.addFlags(Intent.FLAG_ACTIVITY_NEW_TASK)) }.onFailure { erro = it as? Exception } }
        PackageInstaller.STATUS_SUCCESS, PackageInstaller.STATUS_FAILURE_ABORTED -> rele()
        else -> erro = FalhaDita("install failed ($s)", "cel_instala", i.getStringExtra(PackageInstaller.EXTRA_STATUS_MESSAGE).orEmpty().ifEmpty { "$s" }) } }

    // ---------- apps e contatos ----------

    class Instalado(val pacote: String, val nome: String)
    fun apps(): List<Instalado> = pm.queryIntentActivities(Intent(Intent.ACTION_MAIN).addCategory(Intent.CATEGORY_LAUNCHER), 0).map { Instalado(it.activityInfo.packageName, it.loadLabel(pm).toString()) }.filter { it.pacote != app.packageName && it.pacote != AJUDANTE }.distinctBy { it.pacote }.sortedBy { simples(it.nome) }
    fun nomeDe(pacote: String): String = runCatching { pm.getApplicationLabel(pm.getApplicationInfo(pacote, 0)).toString() }.getOrDefault(pacote)
    /** Um nome só vale se aponta para um app só. */
    fun acha(nome: String): String { val n = simples(nome); val l = apps(); l.firstOrNull { it.pacote == nome.trim() }?.let { return it.pacote }
        val iguais = l.filter { simples(it.nome) == n }.ifEmpty { l.filter { simples(it.nome).startsWith(n) } }.ifEmpty { l.filter { n in simples(it.nome) } }
        return iguais.singleOrNull()?.pacote ?: throw IllegalArgumentException(if (iguais.isEmpty()) "no app called $nome is installed" else "several apps match: ${iguais.joinToString { "${it.nome} (${it.pacote})" }}. Use the package.") }

    val podeContatos get() = app.checkSelfPermission(Manifest.permission.READ_CONTACTS) == PackageManager.PERMISSION_GRANTED
    class Pessoa(val nome: String, val onde: String)
    private fun contatos(q: String, email: Boolean): List<Pessoa> { if (!podeContatos) throw IllegalArgumentException("the user has not allowed contacts. They can do it in Settings, Phone control; or ask them for the number.")
        val uri = Uri.withAppendedPath(if (email) Email.CONTENT_FILTER_URI else Phone.CONTENT_FILTER_URI, Uri.encode(q)); val campo = if (email) Email.ADDRESS else Phone.NUMBER
        return app.contentResolver.query(uri, arrayOf(Phone.DISPLAY_NAME, campo), null, null, null)?.use { c -> buildList { while (c.moveToNext()) add(Pessoa(c.getString(0).orEmpty(), c.getString(1).orEmpty())) } }.orEmpty().distinctBy { it.nome to it.onde.filter { c -> c.isDigit() || c == '@' || c.isLetter() } }.take(20) }
    /** De "Ana" ao número dela. Mais de um, e quem escolhe é a pessoa. */
    private fun destino(quem: String, email: Boolean): String { val t = quem.trim(); if (if (email) '@' in t else t.count { it.isDigit() } >= 5 && t.none { it.isLetter() }) return t
        val l = contatos(t, email); val exatos = l.filter { simples(it.nome) == simples(t) }.ifEmpty { l }
        return exatos.singleOrNull()?.onde ?: throw IllegalArgumentException(if (exatos.isEmpty()) "no contact called $t" else "several contacts match; ask the user which one: ${exatos.joinToString("; ") { "${it.nome}: ${it.onde}" }}") }
    /** Com o código do país, como o WhatsApp exige. */
    private fun inteiro(n: String): String { if (n.trim().startsWith("+")) return n.filter { it.isDigit() }; val t = app.getSystemService(TelephonyManager::class.java); val pais = listOf(t?.simCountryIso, t?.networkCountryIso, java.util.Locale.getDefault().country).firstOrNull { !it.isNullOrBlank() }.orEmpty().uppercase()
        return (PhoneNumberUtils.formatNumberToE164(n, pais) ?: throw IllegalArgumentException("$n is not a full phone number: it needs the country code")).filter { it.isDigit() } }

    // ---------- a ferramenta use_phone ----------

    private suspend fun mostra(i: Intent, dito: String): String { val e = withContext(Dispatchers.IO) { olha() }
        // Com o app fora da tela o Android ignora em silêncio um pedido de abrir outro. O ajudante, quando ligado, pode.
        if (!app.aVista) { val uri = i.data; require(e.tela && uri != null && i.extras == null) { "NewCodex is not on the screen, and Android only lets the app in front open another. Ask the user to open NewCodex and try again." }
            val r = pede(buildJsonObject { put("op", "link"); put("uri", uri.toString()); put("acao", i.action ?: Intent.ACTION_VIEW); i.`package`?.let { put("pacote", it) } }).first; r.texto("erro")?.let { throw IllegalArgumentException(it) }; return dito }
        return withContext(Dispatchers.Main) { try { app.startActivity(i.addFlags(Intent.FLAG_ACTIVITY_NEW_TASK)); dito } catch (_: android.content.ActivityNotFoundException) { throw IllegalArgumentException("no app on this phone does that") } catch (x: SecurityException) { throw IllegalArgumentException("the phone refused: ${x.message}") } } }
    private fun Args.pega(k: String) = texto(k)?.trim()?.ifEmpty { null } ?: throw IllegalArgumentException("$k is required")
    private fun hora(t: String) = Regex("([01]?\\d|2[0-3]):([0-5]\\d)").matchEntire(t)?.destructured?.let { (h, m) -> h.toInt() to m.toInt() } ?: throw IllegalArgumentException("time must be HH:MM")

    suspend fun faz(a: Args, c: Celular): String { val falta = "The user still has to tap send, or you do it with use_app if they allowed that app."; return when (val acao = a.texto("action")) {
        "list_apps" -> withContext(Dispatchers.IO) { val q = simples(a.texto("query").orEmpty()); val l = apps().filter { q in simples(it.nome) || q in it.pacote }; l.take(150).joinToString("\n") { "${it.nome} · ${it.pacote}${if (it.pacote in liberados) " · allowed for use_app" else ""}" }.ifEmpty { "No app matches." } }
        "open" -> { val u = a.texto("url")?.trim().orEmpty(); if (u.isNotEmpty()) { require(u.startsWith("https://") || u.startsWith("http://")) { "only http and https addresses" }; mostra(Intent(Intent.ACTION_VIEW, Uri.parse(u)).apply { a.texto("app")?.ifBlank { null }?.let { setPackage(acha(it)) } }, "Opened $u.") }
            else { val p = withContext(Dispatchers.IO) { acha(a.pega("app")) }; if (!app.aVista && p in liberados) { pede(buildJsonObject { put("op", "abre"); put("pacote", p) }).first.texto("erro")?.let { throw IllegalArgumentException(it) }; "Opened ${nomeDe(p)}." } else mostra(pm.getLaunchIntentForPackage(p) ?: throw IllegalArgumentException("${nomeDe(p)} cannot be opened"), "Opened ${nomeDe(p)}.") } }
        "message" -> { val onde = simples(a.texto("app") ?: "whatsapp"); val texto = a.texto("text").orEmpty(); val quem = a.texto("to")?.trim().orEmpty(); c.conta()
            if (quem.isEmpty()) { val p = withContext(Dispatchers.IO) { acha(onde) }; return mostra(Intent(Intent.ACTION_SEND).setType("text/plain").setPackage(p).putExtra(Intent.EXTRA_TEXT, texto), "${nomeDe(p)} is open with the text: the user picks the chat.") }
            val n = withContext(Dispatchers.IO) { destino(quem, false) }
            when { onde == "sms" || "mensagens" in onde || "messages" in onde -> mostra(Intent(Intent.ACTION_SENDTO, Uri.parse("smsto:${Uri.encode(n)}?body=${Uri.encode(texto)}")), "The SMS to $quem is written. $falta")
                "telegram" in onde -> mostra(Intent(Intent.ACTION_VIEW, Uri.parse("https://t.me/+${inteiro(n)}?text=${Uri.encode(texto)}")).setPackage(withContext(Dispatchers.IO) { acha("telegram") }), "The Telegram chat with $quem is open with the text. $falta")
                "whatsapp" in onde || "w4b" in onde -> { val p = withContext(Dispatchers.IO) { if ("business" in onde || "w4b" in onde) "com.whatsapp.w4b" else listOf("com.whatsapp", "com.whatsapp.w4b").firstOrNull { pm.getLaunchIntentForPackage(it) != null } ?: throw IllegalArgumentException("WhatsApp is not installed") }; mostra(Intent(Intent.ACTION_VIEW, Uri.parse("https://wa.me/${inteiro(n)}?text=${Uri.encode(texto)}")).setPackage(p), "The WhatsApp chat with $quem is open with the text. $falta") }
                else -> throw IllegalArgumentException("only whatsapp, telegram and sms open a chat by number. For another app leave to empty: the user picks the chat.") } }
        "call" -> { val n = withContext(Dispatchers.IO) { destino(a.pega("to"), false) }; mostra(Intent(Intent.ACTION_DIAL, Uri.parse("tel:${Uri.encode(n)}")), "The dialer is open with $n. The user taps call.") }
        "email" -> { val n = a.texto("to")?.ifBlank { null }?.let { withContext(Dispatchers.IO) { destino(it, true) } }.orEmpty(); mostra(Intent(Intent.ACTION_SENDTO, Uri.parse("mailto:${Uri.encode(n)}?subject=${Uri.encode(a.texto("title").orEmpty())}&body=${Uri.encode(a.texto("text").orEmpty())}")), "The email is written. $falta") }
        "alarm" -> { val (h, m) = hora(a.pega("time")); mostra(Intent(AlarmClock.ACTION_SET_ALARM).putExtra(AlarmClock.EXTRA_HOUR, h).putExtra(AlarmClock.EXTRA_MINUTES, m).putExtra(AlarmClock.EXTRA_MESSAGE, a.texto("text").orEmpty()), "The clock app is open with the alarm for %02d:%02d. Some phones ask the user to save it.".format(h, m)) }
        "timer" -> { val m = a.inteiro("minutes") ?: throw IllegalArgumentException("minutes is required"); require(m in 1..1440) { "minutes must be from 1 to 1440" }; mostra(Intent(AlarmClock.ACTION_SET_TIMER).putExtra(AlarmClock.EXTRA_LENGTH, m * 60).putExtra(AlarmClock.EXTRA_MESSAGE, a.texto("text").orEmpty()), "The clock app is open with a $m minute timer.") }
        "event" -> { val de = try { java.time.LocalDateTime.parse(a.pega("time")).atZone(java.time.ZoneId.systemDefault()).toInstant().toEpochMilli() } catch (_: java.time.format.DateTimeParseException) { throw IllegalArgumentException("time must be YYYY-MM-DDTHH:MM") }
            mostra(Intent(Intent.ACTION_INSERT, CalendarContract.Events.CONTENT_URI).putExtra(CalendarContract.EXTRA_EVENT_BEGIN_TIME, de).putExtra(CalendarContract.EXTRA_EVENT_END_TIME, de + (a.inteiro("minutes") ?: 60) * 60_000L).putExtra(CalendarContract.Events.TITLE, a.pega("title")).putExtra(CalendarContract.Events.DESCRIPTION, a.texto("text").orEmpty()), "The calendar is open with the event. The user taps save.") }
        "map" -> mostra(Intent(Intent.ACTION_VIEW, Uri.parse("geo:0,0?q=${Uri.encode(a.pega("query"))}")), "The map is open.")
        "contacts" -> withContext(Dispatchers.IO) { contatos(a.pega("query"), false).joinToString("\n") { "${it.nome} · ${it.onde}" }.ifEmpty { "No contact matches." } }
        "share" -> { val f = File(a.pega("path")); require(f.isFile) { "${f.name} is not a file" }; val p = a.texto("app")?.ifBlank { null }?.let { withContext(Dispatchers.IO) { acha(it) } }; val u = withContext(Dispatchers.IO) { endereco(app, f) }
            val i = Intent(Intent.ACTION_SEND).setType(Tipo.de(f).mime).setPackage(p).putExtra(Intent.EXTRA_STREAM, u).addFlags(Intent.FLAG_GRANT_READ_URI_PERMISSION).apply { clipData = android.content.ClipData.newRawUri("", u); a.texto("text")?.ifBlank { null }?.let { putExtra(Intent.EXTRA_TEXT, it) } }
            mostra(if (p == null) Intent.createChooser(i, null).addFlags(Intent.FLAG_GRANT_READ_URI_PERMISSION) else i, "${p?.let(::nomeDe) ?: "The share sheet"} is open with ${f.name}. The user picks who gets it. Nothing was sent yet.") }
        "wait_notification" -> c.espera(a.texto("app")?.ifBlank { null }?.let { withContext(Dispatchers.IO) { acha(it) } }, a.inteiro("seconds") ?: 120)
        "notifications" -> c.recados(); "reply" -> c.responde(a.pega("id"), a.pega("text")); "dismiss" -> c.tira(a.pega("id"))
        else -> throw IllegalArgumentException("unknown action: $acao") } }

    companion object { const val AJUDANTE = "dev.newcodex.maos"
        /** O `versionCode` do ajudante a partir do qual ele entende tudo o que se pede aqui. */
        private const val PRECISA = 4
        private fun simples(t: String) = Normalizer.normalize(t, Normalizer.Form.NFD).filter { Character.getType(it) != Character.NON_SPACING_MARK.toInt() }.lowercase().trim() }
}
