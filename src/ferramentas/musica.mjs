// Música enquanto se trabalha (/music e a ferramenta `music`). Só o que pode ser ouvido inteiro e de graça, pelos endereços que cada um publica para
// isso: nenhuma chave, nenhuma conta. Artistas de gravadora não estão aqui: nenhum serviço deixa outro programa tocar o catálogo deles.
// As fontes são as de Musica.kt, no app. Quem toca é o próprio sistema no Windows, e o mpv, o ffplay ou o VLC nos outros.
import { spawn } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { setTimeout as dorme } from 'node:timers/promises';
import { pathToFileURL } from 'node:url';
import { abre, acha } from '../acp/processo.mjs';
import { tr } from '../idioma.mjs';
import { PASTA, abreNavegador, gravaJson, leJson } from '../provedores/auth.mjs';
import { VERSAO } from '../versao.mjs';
import { limpa } from './ferramentas.mjs';

const MUITAS = 300;
const AUDIUS = 'https://api.audius.co/v1';
const ARQUIVO = 'https://archive.org';
const RADIOS = ['https://all.api.radio-browser.info', 'https://de1.api.radio-browser.info', 'https://fi1.api.radio-browser.info'];
const ehObjeto = (v) => v !== null && typeof v === 'object' && !Array.isArray(v);
const lista = (v) => (Array.isArray(v) ? v : []).filter(ehObjeto);
const t = (v) => limpa(String(Array.isArray(v) ? v.join(', ') : v ?? '')).trim();

async function le(base, caminho, q = {}) {
  const url = new URL(base + caminho);
  for (const [k, v] of Object.entries(q)) for (const x of [v].flat()) url.searchParams.append(k, x);
  const r = await fetch(url, { headers: { 'user-agent': `newcodex/${VERSAO}`, accept: 'application/json' }, signal: AbortSignal.timeout(12_000) }); // um espelho mudo não segura a busca
  if (!r.ok) throw new Error(`${url.host}: HTTP ${r.status}`);
  return r.json();
}

// ---------- Audius: https://docs.audius.co/api ----------

const APP = { app_name: 'NewCodex' };
/** As pagas e as que o artista escondeu respondem com erro na hora de tocar. */
const doAudius = (x) => (!x.id || x.is_stream_gated || x.is_delete || x.is_streamable === false || x.access?.stream === false ? []
  : [{ id: `audius:${x.id}`, titulo: t(x.title), artista: t(x.user?.name), url: `${AUDIUS}/tracks/${x.id}/stream?app_name=NewCodex`, segundos: x.duration ?? 0, fonte: 'Audius' }]);
export const musicas = async (q) => lista((await le(AUDIUS, '/tracks/search', { query: q, limit: 40, ...APP })).data).flatMap(doAudius);
export const emAlta = async () => lista((await le(AUDIUS, '/tracks/trending', { limit: 40, time: 'week', ...APP })).data).flatMap(doAudius);

// ---------- álbuns, listas e shows ----------

const listas = async (q) => lista((await le(AUDIUS, '/playlists/search', { query: q, limit: 12, ...APP })).data).filter((p) => p.id).map((p) => ({ album: `audius:${p.id}`, titulo: t(p.playlist_name), artista: t(p.user?.name), fonte: 'Audius' }));
/** Shows autorizados pelas bandas, netlabels e o que tem licença livre. A busca deles tem comandos: daqui só vão palavras. */
async function doArquivo(q) {
  const termos = q.replace(/[^\p{L}\p{N}]+/gu, ' ').split(' ').filter((x) => x && !['AND', 'OR', 'NOT', 'TO'].includes(x)).join(' AND ');
  if (!termos) return [];
  const r = await le(ARQUIVO, '/advancedsearch.php', { q: `(title:(${termos}) OR creator:(${termos}) OR subject:(${termos})) AND mediatype:audio AND (collection:(etree OR netlabels) OR licenseurl:*creativecommons*)`,
    'fl[]': ['identifier', 'title', 'creator'], 'sort[]': 'downloads desc', rows: 24, output: 'json' });
  return lista(r.response?.docs).filter((d) => d.identifier).map((d) => ({ album: `arquivo:${d.identifier}`, titulo: t(d.title) || d.identifier, artista: t(d.creator), fonte: 'Internet Archive' }));
}
/** As duas fontes, juntas. Uma que não responde não esconde a outra. */
export async function albuns(q) {
  const [a, b] = await Promise.allSettled([listas(q), doArquivo(q)]);
  if (a.status === 'rejected' && b.status === 'rejected') throw a.reason;
  const [x, y] = [a.value ?? [], b.value ?? []];
  return [...x.slice(0, 6), ...y, ...x.slice(6)];
}
const segundos = (x) => (x ? Math.trunc(String(x).split(':').reduce((s, p) => s * 60 + (Number(p) || 0), 0)) : 0);
export async function faixasDe({ album, artista }) {
  const id = album.slice(album.indexOf(':') + 1);
  if (album.startsWith('audius:')) return lista((await le(AUDIUS, `/playlists/${id}/tracks`, APP)).data).flatMap(doAudius).slice(0, MUITAS);
  const o = await le(ARQUIVO, `/metadata/${id}`);
  const semFim = (n) => n.replace(/\.[^.]*$/, '');
  // Cada música vem em vários tamanhos: fica um MP3 de cada, o VBR se houver.
  const grupos = Object.values(Object.groupBy(lista(o.files).filter((f) => /\.mp3$/i.test(f.name ?? '')), (f) => semFim((f.source === 'derivative' && f.original) || f.name)));
  const ordem = (f) => parseInt(f.track, 10) || Infinity;
  return grupos.map((g) => g.find((f) => f.format === 'VBR MP3') ?? g.find((f) => !/64/.test(f.format ?? '')) ?? g[0]).sort((a, b) => (ordem(a) === ordem(b) ? a.name.localeCompare(b.name) : ordem(a) - ordem(b)))
    .map((f) => ({ id: `arquivo:${id}/${f.name}`, titulo: t(f.title) || semFim(path.posix.basename(f.name)), artista: t(f.creator ?? f.artist ?? o.metadata?.creator) || artista, url: `${ARQUIVO}/download/${id}/${f.name.split('/').map(encodeURIComponent).join('/')}`, segundos: segundos(f.length), fonte: 'Internet Archive' })).slice(0, MUITAS);
}

// ---------- Radio Browser: https://api.radio-browser.info ----------

/** São espelhos uns dos outros: vale o primeiro que responder. */
async function noRadio(caminho, q) { let erro; for (const r of RADIOS) try { return await le(r, caminho, q); } catch (e) { erro = e; } throw erro; }
const estacoes = async (q) => lista(await noRadio('/json/stations/search', { ...q, hidebroken: true, is_https: true, order: 'clickcount', reverse: true, limit: 40 })).flatMap((s) => {
  const url = s.url_resolved || s.url;
  if (s.hls === 1 || !s.stationuuid || !url?.startsWith('https://')) return [];
  return [{ id: `radio:${s.stationuuid}`, titulo: t(s.name), artista: [t(s.tags).split(',').filter(Boolean).slice(0, 2).join(', '), s.state || s.countrycode].filter(Boolean).map(t).join(' · '), url, segundos: 0, fonte: 'Radio Browser', radio: true }];
});
const pais = () => new Intl.Locale(Intl.DateTimeFormat().resolvedOptions().locale).region ?? 'BR';
export async function radios(q) {
  const todas = q ? (await Promise.all([estacoes({ name: q }), estacoes({ tag: q.toLowerCase() })])).flat() : await estacoes({ countrycode: pais() });
  return [...new Map(todas.map((f) => [f.url, f])).values()];
}

// ---------- as músicas deste computador ----------

const SOM = /\.(mp3|m4a|flac|ogg|opus|wav|wma|aac)$/i;
/** ponytail: só a pasta Música da pessoa, pelo nome do arquivo; sem ler as etiquetas de cada um. */
export function doComputador(q, pasta = [path.join(os.homedir(), 'Music'), path.join(os.homedir(), 'Música')].find((p) => fs.existsSync(p))) {
  if (!pasta) return [];
  const termos = q.toLowerCase().split(/\s+/).filter(Boolean);
  return fs.readdirSync(pasta, { recursive: true, withFileTypes: true }).filter((e) => e.isFile() && SOM.test(e.name)).map((e) => path.join(e.parentPath, e.name))
    .filter((f) => termos.every((x) => path.relative(pasta, f).toLowerCase().includes(x))).slice(0, 2000)
    .map((f) => ({ id: `arquivo-daqui:${f}`, titulo: limpa(path.basename(f).replace(SOM, '')), artista: limpa(path.basename(path.dirname(f))), url: pathToFileURL(f).href, segundos: 0, fonte: '' }));
}

// ---------- quem toca ----------

// Uma linha por comando: "toca <url>", "pausa", "segue". Ele conta o que muda: "tocando", "pausado", "fim", "erro <motivo>".
const NO_WINDOWS = `$ErrorActionPreference='Stop'
$null=[Windows.Media.Playback.MediaPlayer,Windows.Media,ContentType=WindowsRuntime]; $null=[Windows.Media.Core.MediaSource,Windows.Media,ContentType=WindowsRuntime]
$p=[Windows.Media.Playback.MediaPlayer]::new(); $antes=''; $tem=$false; $quer=$false; $desde=Get-Date
$l=[Console]::In.ReadLineAsync()
while($true){
 if($l.IsCompleted){ $c=$l.Result; if($null -eq $c){break}; $l=[Console]::In.ReadLineAsync()
  if($c.StartsWith('toca ')){ $p.Source=[Windows.Media.Core.MediaSource]::CreateFromUri([Uri]$c.Substring(5)); $p.Play(); $tem=$true; $quer=$true; $antes=''; $desde=Get-Date }
  elseif($c -eq 'pausa'){ $quer=$false; $p.Pause() } elseif($c -eq 'segue'){ $quer=$true; $p.Play() } }
 if($tem){ $s=$p.PlaybackSession; $e="$($s.PlaybackState)"; $d=$s.NaturalDuration.TotalSeconds; $o=$s.Position.TotalSeconds
  if($d -gt 0 -and $o -ge ($d-0.4) -and $e -ne 'Playing'){ $tem=$false; [Console]::Out.WriteLine('fim') }
  elseif($e -ne $antes){ $antes=$e; if($e -eq 'Playing'){[Console]::Out.WriteLine('tocando')} elseif($e -eq 'Paused' -and -not $quer){[Console]::Out.WriteLine('pausado')} elseif($e -eq 'None'){ $tem=$false; [Console]::Out.WriteLine('erro') } }
  elseif($e -eq 'Opening' -and ((Get-Date)-$desde).TotalSeconds -gt 15){ $tem=$false; [Console]::Out.WriteLine('erro') } }
 Start-Sleep -Milliseconds 150 }`;

/** { toca(url), pausa(), segue(), fecha() }, e `avisa` recebe o que muda. Lança se não há com que tocar. */
function aparelho(avisa) {
  if (process.platform === 'win32') {
    const p = abre('powershell.exe', ['-NoProfile', '-NonInteractive', '-EncodedCommand', Buffer.from(NO_WINDOWS, 'utf16le').toString('base64')]);
    let resto = '';
    p.filho.stdout.on('data', (d) => { const l = (resto + d).split(/\r?\n/); resto = l.pop(); for (const x of l) if (x) avisa(x); });
    p.saiu.then(() => avisa('morreu'));
    const manda = (x) => p.filho.stdin.write(`${x}\n`);
    return { toca: (url) => manda(`toca ${url}`), pausa: () => manda('pausa'), segue: () => manda('segue'), fecha: () => p.fecha() };
  }
  const [programa, args] = [['mpv', ['--no-video', '--really-quiet']], ['ffplay', ['-nodisp', '-autoexit', '-loglevel', 'quiet']], ['cvlc', ['--play-and-exit', '--quiet']]].find(([n]) => acha(n)) ?? [];
  if (!programa) throw new Error(tr`Para tocar música aqui, instale o mpv, o ffmpeg ou o VLC.`);
  let filho = null;
  const para = () => { const f = filho; filho = null; if (f) { f.kill('SIGCONT'); f.kill(); } };
  process.on('exit', para);
  return { toca(url) {
    para();
    const f = filho = spawn(programa, [...args, url], { stdio: 'ignore' });
    const inicio = Date.now();
    f.on('spawn', () => avisa('tocando'));
    f.on('exit', (codigo) => { if (filho !== f) return; filho = null; avisa(codigo && Date.now() - inicio < 5000 ? 'erro' : 'fim'); });
    f.on('error', () => { if (filho === f) { filho = null; avisa('erro'); } });
  }, pausa() { filho?.kill('SIGSTOP'); avisa('pausado'); }, segue() { filho?.kill('SIGCONT'); avisa('tocando'); }, fecha: para };
}

const GUARDADO = path.join(PASTA, 'musica.json');
const umas = (k) => { try { const l = leJson(GUARDADO)[k]; return Array.isArray(l) ? l : []; } catch { return []; } };
const guarda = (campos) => { try { gravaJson(GUARDADO, { favoritas: umas('favoritas'), recentes: umas('recentes'), ...campos }); } catch { /* sem disco, sem memória */ } };

/** O que toca neste NewCodex. Um só: a conversa, o time e a tela mandam no mesmo. */
export class Tocador {
  fila = [];
  i = -1;
  estado = 'parado'; // 'carregando', 'tocando', 'pausado'
  falhas = 0;
  #com = null;
  #relogio = null;
  constructor(monta = aparelho, aoMudar = () => {}) { Object.assign(this, { monta, aoMudar }); }

  get atual() { return this.fila[this.i]; }
  #muda(estado) { this.estado = estado; this.aoMudar(); }

  #avisou(x) {
    if (this.estado === 'parado') return;
    if (x === 'tocando') { this.falhas = 0; this.#muda('tocando'); }
    else if (x === 'pausado') this.#muda('pausado');
    else if (x === 'morreu') { this.#com = null; this.para(); }
    // Uma que não toca é pulada; várias seguidas é a rede, e aí não adianta insistir.
    else if (x === 'fim' || ++this.falhas < 3) this.#vai(this.i + 1);
    else { this.erro = tr`não consegui tocar ${this.atual?.titulo ?? ''}`; this.para(); }
  }

  #vai(i) {
    if (!this.fila[i]) return this.para();
    this.i = i;
    this.erro = undefined;
    const f = this.atual;
    this.#muda('carregando');
    (this.#com ??= this.monta((x) => this.#avisou(x))).toca(f.url);
    guarda({ recentes: [f, ...umas('recentes').filter((x) => x.id !== f.id)].slice(0, 40) });
    if (f.radio) noRadio(`/json/url/${f.id.slice(6)}`).catch(() => {}); // o catálogo pede que se conte quem ouviu: é assim que ele ordena as estações
  }

  toca(faixas, i = 0) { this.fila = faixas; this.falhas = 0; this.#vai(i); }
  acrescenta(faixas) { if (this.estado === 'parado') return this.toca(faixas); this.fila = [...this.fila, ...faixas.filter((f) => !this.fila.some((x) => x.id === f.id))]; }
  pausa() { this.esperaAgente = false; if (this.estado !== 'parado') this.#com?.pausa(); }
  segue() { if (this.estado === 'pausado') this.#com?.segue(); else if (this.estado === 'parado') { const [f] = umas('recentes'); if (!f) throw new Error('nothing is in the queue'); this.toca([f]); } }
  proxima() { this.#vai(this.i + 1); }
  anterior() { this.#vai(Math.max(0, this.i - 1)); }
  para() { clearTimeout(this.#relogio); this.#relogio = null; this.esperaAgente = false; this.#com?.fecha(); this.#com = null; this.fila = []; this.i = -1; this.#muda('parado'); }
  dormeEm(minutos) { clearTimeout(this.#relogio); this.#relogio = minutos ? setTimeout(() => this.para(), minutos * 60_000) : null; this.#relogio?.unref(); }

  /** Toca só enquanto o agente trabalha: o silêncio avisa que ele terminou. */
  trabalhando(sim) {
    if (!this.comAgente) return;
    if (!sim && this.estado === 'tocando') { this.pausa(); this.esperaAgente = true; } else if (sim && this.esperaAgente) { this.esperaAgente = false; this.segue(); }
  }

  get favoritas() { return umas('favoritas'); }
  /** Guarda ou tira a de agora. Devolve se ficou. */
  favorita() {
    const f = this.atual;
    if (!f) return undefined;
    const tinha = this.favoritas.some((x) => x.id === f.id);
    guarda({ favoritas: tinha ? this.favoritas.filter((x) => x.id !== f.id) : [f, ...this.favoritas] });
    return !tinha;
  }

  /** Um instante, para dizer ao modelo o que de fato aconteceu. */
  async espera(ms = 8000) { for (const ate = Date.now() + ms; this.estado === 'carregando' && Date.now() < ate;) await dorme(100); if (this.erro) throw new Error(this.erro); }
}
export const tocador = new Tocador();

// ---------- a ferramenta ----------

export const APPS = { spotify: ['Spotify', 'https://open.spotify.com/search/'], youtube_music: ['YouTube Music', 'https://music.youtube.com/search?q='], deezer: ['Deezer', 'https://www.deezer.com/search/'] };
export const dita = (f) => `${f.titulo}${f.artista ? ` - ${f.artista}` : ''}${f.segundos ? ` (${Math.floor(f.segundos / 60)}:${String(f.segundos % 60).padStart(2, '0')})` : ''}${f.fonte ? ` [${f.fonte}]` : ''}`;
const estado = (m) => (m.atual ? `${{ tocando: 'Playing', carregando: 'Loading', pausado: 'Paused' }[m.estado] ?? 'Stopped'}: ${dita(m.atual)}. ${m.fila.length} in the queue.` : 'Nothing is playing.');

let achados = null; // a última busca: "toque a 3" é dela
export async function busca(q, tipo = 'song') {
  if (achados?.de === `${tipo}:${q}`) return achados.l;
  if (tipo === 'album' && !q) throw new Error('query is required for an album');
  const l = await ({ radio: () => radios(q), album: () => albuns(q), computer: () => doComputador(q) }[tipo] ?? (() => (q ? musicas(q) : emAlta())))();
  achados = { de: `${tipo}:${q}`, l };
  return l;
}

async function executa({ action, query, kind, pick, app }, { musica = tocador, abreUrl = abreNavegador } = {}) {
  const q = (query ?? '').trim();
  switch (action) {
    case 'pause': musica.pausa(); return 'Paused.';
    case 'stop': musica.para(); return 'Stopped.';
    case 'status': return estado(musica);
    case 'resume': case 'next': case 'previous':
      if (!musica.atual && action !== 'resume') throw new Error('nothing is in the queue');
      ({ resume: () => musica.segue(), next: () => musica.proxima(), previous: () => musica.anterior() })[action]();
      await musica.espera();
      return estado(musica);
    case 'open_app': {
      if (!q) throw new Error('query is required');
      const [nome, url] = APPS[app] ?? APPS.spotify;
      abreUrl(url + encodeURIComponent(q));
      return `Opened the search for "${q}" in ${nome}. The user has to press play there.`;
    }
    case 'search': { const l = await busca(q, kind); return l.slice(0, 15).map((x, i) => `${i + 1}. ${dita(x)}`).join('\n') || 'No results.'; }
    default: {
      const l = await busca(q, kind);
      if (!l.length) return `No results for "${q}". Nothing changed.`;
      const i = (pick ?? 1) - 1;
      if (!l[i]) throw new Error(`pick is between 1 and ${l.length}`);
      const faixas = l[i].album ? await faixasDe(l[i]) : l;
      if (!faixas.length) return 'That album has nothing that can be played.';
      if (action === 'add') { musica.acrescenta(pick && !l[i].album ? [l[i]] : faixas); return 'Added to the queue.'; }
      musica.toca(faixas, l[i].album ? 0 : i);
      await musica.espera();
      return estado(musica);
    }
  }
}

const P = { type: 'string' };
export const FERRAMENTAS_MUSICA = {
  music: {
    executa, le: true, caminhos: () => [], mostra: (a) => limpa(tr`música: ${[a.action, a.query].filter(Boolean).join(' ')}`),
    descricao: "Play music on the user's computer, only when they ask for it. Free full tracks (Audius, Internet Archive), live radio from the whole world, and the files in their music folder. play replaces what is playing with the results of query, or with what is trending when there is no query; add puts them after it. Songs by artists of big labels are not in these sources: say so, and offer open_app, which opens the search in Spotify, YouTube Music or Deezer. It keeps playing while you work, so answer in one line and go on.",
    parametros: { action: { type: 'string', enum: ['play', 'add', 'search', 'pause', 'resume', 'next', 'previous', 'stop', 'status', 'open_app'] }, query: { ...P, description: 'Title, artist, genre or mood; for radio, a name or genre' },
      kind: { type: 'string', enum: ['song', 'radio', 'album', 'computer'], description: 'Default song' }, pick: { type: 'integer', description: 'For play and add: the number of one result of search with the same query and kind' }, app: { type: 'string', enum: Object.keys(APPS) } },
    obrigatorios: ['action'],
  },
};
