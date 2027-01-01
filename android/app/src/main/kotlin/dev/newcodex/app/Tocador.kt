package dev.newcodex.app

import android.Manifest
import android.app.PendingIntent
import android.content.ComponentName
import android.content.ContentUris
import android.content.Intent
import android.content.pm.PackageManager
import android.net.Uri
import android.os.Build
import android.provider.MediaStore
import androidx.annotation.OptIn
import androidx.compose.runtime.*
import androidx.core.content.edit
import androidx.media3.common.AudioAttributes
import androidx.media3.common.C
import androidx.media3.common.MediaItem
import androidx.media3.common.MediaMetadata
import androidx.media3.common.PlaybackException
import androidx.media3.common.Player
import androidx.media3.common.util.UnstableApi
import androidx.media3.exoplayer.ExoPlayer
import androidx.media3.session.DefaultMediaNotificationProvider
import androidx.media3.session.MediaController
import androidx.media3.session.MediaSession
import androidx.media3.session.MediaSessionService
import androidx.media3.session.SessionToken
import com.google.common.util.concurrent.Futures
import com.google.common.util.concurrent.ListenableFuture
import dev.newcodex.nucleo.*
import java.util.concurrent.ConcurrentHashMap
import kotlin.coroutines.resume
import kotlinx.coroutines.*
import kotlinx.serialization.json.*

/** Quem toca. Vive à parte das telas: o som segue com o app fechado, e o Android põe os botões na notificação, na tela de bloqueio e no fone. */
@OptIn(UnstableApi::class) class MusicaServico : MediaSessionService() {
    private var sessao: MediaSession? = null
    override fun onCreate() { super.onCreate()
        setMediaNotificationProvider(DefaultMediaNotificationProvider.Builder(this).build().apply { setSmallIcon(R.drawable.aviso) })
        val som = AudioAttributes.Builder().setUsage(C.USAGE_MEDIA).setContentType(C.AUDIO_CONTENT_TYPE_MUSIC).build()
        // Para numa ligação e quando o fone sai; segura a rede só enquanto toca.
        val p = ExoPlayer.Builder(this).setAudioAttributes(som, true).setHandleAudioBecomingNoisy(true).setWakeMode(C.WAKE_MODE_NETWORK).build()
        sessao = MediaSession.Builder(this, p).setSessionActivity(PendingIntent.getActivity(this, 7, Intent(this, Principal::class.java), PendingIntent.FLAG_IMMUTABLE or PendingIntent.FLAG_UPDATE_CURRENT)).setCallback(object : MediaSession.Callback {
            // Só toca o que o app pôs na fila: um endereço que venha de fora não vale.
            override fun onAddMediaItems(mediaSession: MediaSession, controller: MediaSession.ControllerInfo, mediaItems: MutableList<MediaItem>): ListenableFuture<MutableList<MediaItem>> = Futures.immediateFuture(mediaItems.mapNotNull { i -> app.tocador.conhecida(i.mediaId)?.let(::item) }.toMutableList())
        }).build()
    }
    override fun onGetSession(controllerInfo: MediaSession.ControllerInfo) = sessao
    override fun onDestroy() { sessao?.run { player.release(); release() }; sessao = null; super.onDestroy() }
}
private fun item(f: Faixa) = MediaItem.Builder().setMediaId(f.id).setUri(f.url).setMediaMetadata(MediaMetadata.Builder().setTitle(f.titulo).setArtist(f.artista).setStation(if (f.radio) f.titulo else null).setArtworkUri(f.capa?.let(Uri::parse)).setIsPlayable(true).setIsBrowsable(false).build()).build()

/** O que a tela e o agente veem do tocador: a fila, o que toca agora, as favoritas. Tudo na thread principal. */
class Tocador(private val app: App) {
    val fontes = Musicas()
    var atual by mutableStateOf<Faixa?>(null); private set
    var tocando by mutableStateOf(false); private set
    var carregando by mutableStateOf(false); private set
    var erro by mutableStateOf<Exception?>(null); private set
    /** O que a rádio diz que está no ar. */
    var noAr by mutableStateOf(""); private set
    var fila by mutableStateOf<List<Faixa>>(emptyList()); private set
    var sorteia by mutableStateOf(false); private set
    var repete by mutableStateOf(false); private set
    var dormeAs by mutableStateOf<Long?>(null); private set
    private var timer: Job? = null
    val favoritas = mutableStateListOf<Faixa>(); val recentes = mutableStateListOf<Faixa>()
    private val conhecidas = ConcurrentHashMap<String, Faixa>(); fun conhecida(id: String) = conhecidas[id]
    private val guardado = app.filesDir.resolve("musica.json"); private val prefs = app.getSharedPreferences("musica", 0)
    /** Toca enquanto o agente trabalha: o silêncio avisa que ele terminou. */
    var comAgente by mutableStateOf(prefs.getBoolean("comAgente", false)); private set
    private var esperaAgente = false
    private var controle: MediaController? = null; private var abrindo: Deferred<MediaController>? = null; private var falhas = 0

    init { app.escopo.launch { val o = withContext(Dispatchers.IO) { runCatching { Json.parseToJsonElement(guardado.readText()).jsonObject }.getOrNull() }
            fun l(k: String) = (o?.get(k) as? JsonArray).orEmpty().mapNotNull { Faixa.de(it.jsonObject) }
            withContext(Dispatchers.Main) { favoritas.addAll(l("favoritas").filter { it !in favoritas }); recentes.addAll(l("recentes").filter { it !in recentes }) } }
        app.escopo.launch(Dispatchers.Main) { snapshotFlow { app.trabalhando.isNotEmpty() }.collect { trabalha -> if (!comAgente) return@collect
            if (!trabalha && tocando) { esperaAgente = true; controle?.pause() } else if (trabalha && esperaAgente) { esperaAgente = false; controle?.play() } } } }
    private var gravando: Job? = null
    private fun guarda() { gravando?.cancel(); val o = buildJsonObject { put("favoritas", JsonArray(favoritas.map { it.json() })); put("recentes", JsonArray(recentes.map { it.json() })) }.toString(); gravando = app.escopo.launch(Dispatchers.IO) { delay(400); val t = guardado.resolveSibling("musica.novo"); t.writeText(o); t.renameTo(guardado) } }

    private suspend fun abre(): MediaController { controle?.takeIf { it.isConnected }?.let { return it }
        return (abrindo?.takeIf { it.isActive } ?: app.escopo.async(Dispatchers.Main.immediate) { val f = MediaController.Builder(app, SessionToken(app, ComponentName(app, MusicaServico::class.java))).buildAsync()
            suspendCancellableCoroutine { c -> f.addListener({ c.resume(Unit) }, app.mainExecutor) }; f.get().also { it.addListener(ouve); it.repeatMode = if (repete) Player.REPEAT_MODE_ALL else Player.REPEAT_MODE_OFF; controle = it } }.also { abrindo = it }).await() }
    private val ouve = object : Player.Listener {
        override fun onIsPlayingChanged(isPlaying: Boolean) { tocando = isPlaying; if (isPlaying) { erro = null; falhas = 0 } }
        override fun onEvents(player: Player, events: Player.Events) { carregando = player.playbackState == Player.STATE_BUFFERING && player.playWhenReady }
        override fun onPlayWhenReadyChanged(playWhenReady: Boolean, reason: Int) { if (reason == Player.PLAY_WHEN_READY_CHANGE_REASON_USER_REQUEST && playWhenReady) esperaAgente = false }
        override fun onMediaItemTransition(mediaItem: MediaItem?, reason: Int) { noAr = ""; val f = mediaItem?.let { conhecidas[it.mediaId] }; atual = f
            if (f != null) { recentes.remove(f); recentes.add(0, f); while (recentes.size > 40) recentes.removeAt(recentes.lastIndex); guarda(); if (f.radio) app.escopo.launch(Dispatchers.IO) { runCatching { fontes.ouviu(f) } } } }
        override fun onMediaMetadataChanged(mediaMetadata: MediaMetadata) { val f = atual; if (f?.radio == true) noAr = mediaMetadata.title?.toString()?.let(::limpa)?.takeIf { it.isNotBlank() && it != f.titulo }.orEmpty() }
        // Uma que não toca é pulada; várias seguidas é a rede, e aí não adianta insistir.
        override fun onPlayerError(error: PlaybackException) { carregando = false; erro = FalhaDita("could not play ${atual?.titulo}: ${error.errorCodeName}", "nao_toca", atual?.titulo ?: "?"); val c = controle ?: return; if (++falhas < 3 && c.hasNextMediaItem()) { c.seekToNextMediaItem(); c.prepare(); c.play() } }
        override fun onShuffleModeEnabledChanged(shuffleModeEnabled: Boolean) { sorteia = shuffleModeEnabled }
        override fun onRepeatModeChanged(repeatMode: Int) { repete = repeatMode != Player.REPEAT_MODE_OFF }
    }
    private fun faz(x: suspend (MediaController) -> Unit) { app.escopo.launch(Dispatchers.Main) { try { x(abre()) } catch (e: CancellationException) { throw e } catch (e: Exception) { erro = e; carregando = false } } }

    fun toca(l: List<Faixa>, qual: Int = 0) { if (l.isNotEmpty()) faz { poe(it, l, qual) } }
    private fun poe(c: MediaController, l: List<Faixa>, qual: Int) { conhecidas.clear(); l.forEach { conhecidas[it.id] = it }; fila = l; erro = null; falhas = 0; esperaAgente = false; carregando = true; c.setMediaItems(l.map(::item), qual, C.TIME_UNSET); c.prepare(); c.play() }
    /** Logo depois da que toca, ou no fim. */
    fun acrescenta(l: List<Faixa>, jaDepois: Boolean = false) { val n = l.filter { it !in fila }; if (fila.isEmpty()) toca(l) else if (n.isNotEmpty()) faz { c -> n.forEach { conhecidas[it.id] = it }; val onde = if (jaDepois) (c.currentMediaItemIndex + 1).coerceAtMost(fila.size) else fila.size; fila = fila.take(onde) + n + fila.drop(onde); c.addMediaItems(onde, n.map(::item)) } }
    fun alterna() { if (tocando || carregando) pausa() else continua() }
    fun pausa() { esperaAgente = false; controle?.pause() }
    fun continua() { if (fila.isEmpty()) recentes.firstOrNull()?.let { toca(listOf(it)) } else faz { if (it.playbackState == Player.STATE_IDLE) it.prepare(); if (it.playbackState == Player.STATE_ENDED) it.seekTo(0, 0); it.play() } }
    fun proxima() = faz { it.seekToNextMediaItem(); it.prepare(); it.play() }
    fun anterior() = faz { it.seekToPrevious(); it.play() }
    fun vaiPara(i: Int) = faz { it.seekTo(i, C.TIME_UNSET); it.prepare(); it.play() }
    fun procura(ms: Long) { controle?.seekTo(ms) }
    val posicao get() = controle?.currentPosition ?: 0L
    val duracao get() = controle?.duration?.takeIf { it > 0 } ?: ((atual?.segundos ?: 0) * 1000L)
    fun mudaSorteio() = faz { it.shuffleModeEnabled = !sorteia }
    fun mudaRepete() = faz { it.repeatMode = if (repete) Player.REPEAT_MODE_OFF else Player.REPEAT_MODE_ALL }
    /** Para de vez: solta o serviço, a notificação e a rede. */
    fun para() { dorme(null); esperaAgente = false; controle?.run { stop(); clearMediaItems(); release() }; controle = null; abrindo = null; atual = null; tocando = false; carregando = false; erro = null; noAr = ""; fila = emptyList() }
    fun dorme(minutos: Int?) { timer?.cancel(); dormeAs = minutos?.let { System.currentTimeMillis() + it * 60_000L }; if (minutos != null) timer = app.escopo.launch(Dispatchers.Main) { delay(minutos * 60_000L); dormeAs = null; pausa() } }
    fun favorita(f: Faixa) { if (!favoritas.remove(f)) favoritas.add(0, f); guarda() }
    fun toca(comAgente: Boolean) { this.comAgente = comAgente; esperaAgente = false; prefs.edit { putBoolean("comAgente", comAgente) } }

    // ---------- as músicas do celular ----------
    val licenca = if (Build.VERSION.SDK_INT >= 33) Manifest.permission.READ_MEDIA_AUDIO else Manifest.permission.READ_EXTERNAL_STORAGE
    val podeLer get() = app.checkSelfPermission(licenca) == PackageManager.PERMISSION_GRANTED
    suspend fun doCelular(q: String): List<Faixa> = withContext(Dispatchers.IO) { val m = MediaStore.Audio.Media.EXTERNAL_CONTENT_URI; val l = ArrayList<Faixa>(); val t = "%${q.trim()}%"
        app.contentResolver.query(m, arrayOf("_id", "title", "artist", "album_id", "duration"), "is_music != 0 AND (title LIKE ? OR artist LIKE ? OR album LIKE ?)", arrayOf(t, t, t), "title COLLATE NOCASE")?.use { c -> while (c.moveToNext() && l.size < 2000) l += Faixa("celular:${c.getLong(0)}", c.getString(1).orEmpty(), c.getString(2)?.takeIf { it != "<unknown>" }.orEmpty(), ContentUris.withAppendedId(m, c.getLong(0)).toString(), ContentUris.withAppendedId(Uri.parse("content://media/external/audio/albumart"), c.getLong(3)).toString(), c.getInt(4) / 1000, Fonte.CELULAR) }; l }

    // ---------- o agente ----------
    private var achados: Pair<String, List<Any>>? = null
    private fun dita(f: Faixa) = "${f.titulo}${if (f.artista.isNotEmpty()) " - ${f.artista}" else ""}${if (f.segundos > 0) " (%d:%02d)".format(f.segundos / 60, f.segundos % 60) else ""}${if (f.fonte.nome.isNotEmpty()) " [${f.fonte.nome}]" else ""}"
    private fun estado() = atual?.let { "${if (tocando) "Playing" else if (carregando) "Loading" else "Paused"}: ${dita(it)}${if (noAr.isNotEmpty()) ", on air now: $noAr" else ""}. ${fila.size} in the queue." } ?: "Nothing is playing."
    private suspend fun acha(q: String, tipo: String): List<Any> { achados?.takeIf { it.first == "$tipo:$q" }?.let { return it.second }
        val l: List<Any> = when (tipo) { "radio" -> if (q.isEmpty()) fontes.radiosDe(pais()) else fontes.radios(q); "album" -> { require(q.isNotEmpty()) { "query is required for an album" }; fontes.albuns(q) }; "phone" -> { require(podeLer) { "the user has not allowed reading the music on the phone; they can do it in Music > Phone" }; doCelular(q) }; else -> if (q.isEmpty()) fontes.emAlta() else fontes.musicas(q) }
        achados = "$tipo:$q" to l; return l }
    /** A ferramenta `music`. */
    suspend fun pede(a: Args): String = withContext(Dispatchers.Main) { val q = a.texto("query").orEmpty().trim(); val tipo = a.texto("kind") ?: "song"
        when (val acao = a.texto("action")) {
            "pause" -> { pausa(); "Paused." }; "stop" -> { para(); "Stopped." }; "status" -> estado()
            "resume", "next", "previous" -> { require(atual != null || (acao == "resume" && recentes.isNotEmpty())) { "nothing is in the queue" }; when (acao) { "next" -> proxima(); "previous" -> anterior(); else -> continua() }; espera(); estado() }
            "open_app" -> { require(q.isNotEmpty()) { "query is required" }; require(app.aVista) { "the app is not on screen, so it cannot open another one; tell the user" }; val n = NoApp.entries.firstOrNull { it.id == a.texto("app") } ?: NoApp.SPOTIFY; abreNoNavegador(app, n.busca(q)); "Opened the search for \"$q\" in ${n.nome}. The user has to press play there." }
            "search" -> { val l = acha(q, tipo); if (l.isEmpty()) "No results." else l.take(15).mapIndexed { i, x -> "${i + 1}. ${if (x is Faixa) dita(x) else (x as Album).let { "${it.titulo} - ${it.artista} [${it.fonte.nome}]" }}" }.joinToString("\n") }
            "play", "add" -> { val l = acha(q, tipo); val i = (a.inteiro("pick") ?: 1) - 1; if (l.isEmpty()) return@withContext "No results for \"$q\". Nothing changed."; require(i in l.indices) { "pick is between 1 and ${l.size}" }
                val x = l[i]; val faixas = if (x is Album) fontes.faixas(x) else l.filterIsInstance<Faixa>(); if (faixas.isEmpty()) return@withContext "That album has nothing that can be played."
                if (acao == "add") { acrescenta(if (x is Faixa && a["pick"] != null) listOf(x) else faixas); "Added to the queue." } else { poe(abre(), faixas, if (x is Faixa) i else 0); espera(); erro?.let { throw java.io.IOException(it.message) }; estado() } }
            else -> throw IllegalArgumentException("unknown action: $acao")
        } }
    /** Um instante, para dizer ao modelo o que de fato aconteceu. */
    private suspend fun espera() { withTimeoutOrNull(8000) { delay(150); while (!tocando && erro == null) delay(100) } }
    fun pais(): String = (app.getSystemService(android.telephony.TelephonyManager::class.java)?.networkCountryIso?.ifEmpty { null } ?: java.util.Locale.getDefault().country).uppercase().ifEmpty { "BR" }
}
