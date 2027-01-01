// Música: o que cada fonte responde, a fila, tocar só enquanto o agente trabalha, a ferramenta e o /music. Nada sai para a rede nem faz som.
import assert from 'node:assert/strict';
import { after, afterEach, test } from 'node:test';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';

const raiz = fs.realpathSync.native(fs.mkdtempSync(path.join(os.tmpdir(), 'newcodex-musica-')));
process.env.USERPROFILE = process.env.HOME = raiz;
after(() => fs.rmSync(raiz, { recursive: true, force: true, maxRetries: 10, retryDelay: 300 }));
await import('../src/agente/agente.mjs');
const { FERRAMENTAS_MUSICA, Tocador, albuns, doComputador, faixasDe, musicas, radios } = await import('../src/ferramentas/musica.mjs');
const { comandoMusica } = await import('../src/tela/musica-tela.mjs');

const { fetch } = globalThis;
afterEach(() => { globalThis.fetch = fetch; });
const serve = (f) => { const pedidos = []; globalThis.fetch = async (u) => { const url = new URL(u); pedidos.push(url); const r = f(url); return r === undefined ? new Response('', { status: 502 }) : Response.json(r); }; return pedidos; };
const faixa = (n, mais = {}) => ({ id: `f:${n}`, titulo: n, artista: '', url: `https://x/${n}`, segundos: 0, fonte: 'X', ...mais });
/** Um tocador que só anota, e a quem o teste diz o que aconteceu. */
function falso({ sozinho = true } = {}) {
  const fez = [];
  let avisa;
  const m = new Tocador((a) => { avisa = a; return { toca: (u) => { fez.push(u); if (sozinho) setImmediate(a, 'tocando'); }, pausa: () => { fez.push('pausa'); a('pausado'); }, segue: () => { fez.push('segue'); a('tocando'); }, fecha: () => fez.push('fecha') }; });
  return { m, fez, avisa: (x) => avisa(x) };
}

test('Audius: as pagas, apagadas e escondidas ficam de fora', async () => {
  serve(() => ({ data: [{ id: 'a', title: ' Um ', user: { name: 'Ana' }, duration: 90 }, { id: 'b', is_stream_gated: true }, { id: 'c', is_delete: true }, { id: 'd', is_streamable: false }, { id: 'e', access: { stream: false } }, {}] }));
  assert.deepEqual(await musicas('x'), [{ id: 'audius:a', titulo: 'Um', artista: 'Ana', url: 'https://api.audius.co/v1/tracks/a/stream?app_name=NewCodex', segundos: 90, fonte: 'Audius' }]);
});

test('álbum: uma fonte que caiu não esconde a outra, um MP3 por música, na ordem, e a busca não aceita comandos dela', async () => {
  const pedidos = serve((u) => (u.pathname === '/advancedsearch.php' ? { response: { docs: [{ identifier: 'show1', title: 'Show', creator: ['A', 'B'] }] } }
    : u.pathname.startsWith('/metadata') ? { metadata: { creator: 'Banda' }, files: [{ name: 'd1/02 á.mp3', source: 'original', format: 'VBR MP3', title: 'Dois', track: '2', length: '01:20' }, { name: '01.mp3', source: 'derivative', original: '01.flac', format: 'VBR MP3', title: 'Um', track: '1/2', length: '80.7' }, { name: '01_64kb.mp3', source: 'derivative', original: '01.flac', format: '64Kbps MP3' }, { name: '01.flac', source: 'original' }] } : undefined));
  const [a, ...mais] = await albuns('rock) OR collection:(x');
  assert.deepEqual([mais.length, a.artista], [0, 'A, B']);
  assert.match(pedidos.find((u) => u.pathname === '/advancedsearch.php').searchParams.get('q'), /^\(title:\(rock AND collection AND x\) OR creator:\(/);
  const l = await faixasDe(a);
  assert.deepEqual(l.map((f) => [f.titulo, f.segundos, f.artista]), [['Um', 80, 'Banda'], ['Dois', 80, 'Banda']]);
  assert.ok(l[1].url.endsWith('/download/show1/d1/02%20%C3%A1.mp3'));
});

test('rádio: o espelho que caiu é pulado, e só entra https que não seja HLS, uma vez cada', async () => {
  const pedidos = serve((u) => (u.host.startsWith('all.') ? undefined : [{ stationuuid: '1', name: ' MPB FM ', url_resolved: 'https://a/s', tags: 'mpb,samba,x', state: 'Bahia', hls: 0 }, { stationuuid: '2', url_resolved: 'https://a/h.m3u8', hls: 1 }, { stationuuid: '3', url_resolved: 'http://a/x' }]));
  const l = await radios('mpb');
  assert.deepEqual(l.map((f) => [f.titulo, f.artista, f.radio]), [['MPB FM', 'mpb, samba · Bahia', true]]);
  assert.ok(pedidos.every((u) => u.searchParams.get('is_https') === 'true'));
});

test('deste computador: pelo nome do arquivo ou da pasta, só o que é som', () => {
  const p = path.join(raiz, 'som/Banda X');
  fs.mkdirSync(p, { recursive: true });
  for (const f of ['Sol.mp3', 'Lua.flac', 'capa.jpg']) fs.writeFileSync(path.join(p, f), '');
  assert.deepEqual(doComputador('banda', path.join(raiz, 'som')).map((f) => f.titulo).sort(), ['Lua', 'Sol']);
  const [sol] = doComputador('SOL', path.join(raiz, 'som'));
  assert.deepEqual([sol.artista, sol.url.startsWith('file:///')], ['Banda X', true]);
});

test('a fila: passa para a próxima no fim, pula a que não toca e desiste depois de três', async () => {
  const { m, fez, avisa } = falso();
  m.toca([faixa('a'), faixa('b'), faixa('c'), faixa('d'), faixa('e')]);
  await m.espera();
  assert.deepEqual([m.estado, m.atual.titulo], ['tocando', 'a']);
  avisa('fim');
  await m.espera();
  avisa('erro');
  assert.equal(m.atual.titulo, 'c');
  avisa('erro'); avisa('erro');
  assert.equal(m.estado, 'parado');
  await assert.rejects(m.espera(), /não consegui tocar/);
  assert.deepEqual(fez.filter((x) => x.startsWith('https')).map((x) => x.at(-1)), ['a', 'b', 'c', 'd']);
  assert.equal(fez.at(-1), 'fecha');
});

test('tocar só enquanto o agente trabalha: a pausa é dele, e a sua não é desfeita', async () => {
  const { m } = falso();
  m.comAgente = true;
  m.toca([faixa('a')]);
  await m.espera();
  m.trabalhando(false);
  assert.equal(m.estado, 'pausado');
  m.trabalhando(true);
  assert.equal(m.estado, 'tocando');
  m.pausa();
  m.trabalhando(false); m.trabalhando(true);
  assert.equal(m.estado, 'pausado');
  assert.equal(m.favorita(), true);
  assert.deepEqual(m.favoritas.map((f) => f.titulo), ['a']);
  assert.equal(m.favorita(), false);
});

test('a ferramenta: buscar e tocar a que se escolheu, e o que as gravadoras não deixam', async () => {
  const { m, fez } = falso();
  const abertos = [];
  const usa = (a) => FERRAMENTAS_MUSICA.music.executa(a, { musica: m, abreUrl: (u) => abertos.push(u) });
  serve(() => ({ data: ['a', 'b'].map((id) => ({ id, title: id.toUpperCase(), user: { name: 'N' }, duration: 61 })) }));
  assert.equal(await usa({ action: 'search', query: 'lofi' }), '1. A - N (1:01) [Audius]\n2. B - N (1:01) [Audius]');
  assert.equal(await usa({ action: 'play', query: 'lofi', pick: 2 }), 'Playing: B - N (1:01) [Audius]. 2 in the queue.');
  assert.match(fez.at(-1), /tracks\/b\/stream/);
  await assert.rejects(usa({ action: 'play', query: 'lofi', pick: 9 }), /between 1 and 2/);
  assert.match(await usa({ action: 'open_app', query: 'Legião Urbana', app: 'deezer' }), /Deezer/);
  assert.deepEqual(abertos, ['https://www.deezer.com/search/Legi%C3%A3o%20Urbana']);
  assert.equal(await usa({ action: 'stop' }), 'Stopped.');
  assert.equal(await usa({ action: 'status' }), 'Nothing is playing.');
  await assert.rejects(usa({ action: 'next' }), /nothing is in the queue/);
});

test('/music: a busca vira lista, e sem nada abre o menu', async () => {
  const { m } = falso();
  const ditos = [];
  const salvos = [];
  let menu;
  const t = { poe: (_, x) => ditos.push(x), avisa() {}, pede() {}, salva: (c) => salvos.push(c) };
  const escolhe = (titulo, itens, i, fn) => { menu = { titulo, itens, fn }; };
  serve(() => ({ data: [{ id: 'z', title: 'Zen', user: { name: 'N' } }] }));
  await comandoMusica(t, 'algo calmo', escolhe, m);
  await menu.fn(menu.itens[0].valor);
  assert.match(ditos.at(-1), /^Tocando: Zen - N/);
  await comandoMusica(t, '', escolhe, m);
  assert.equal(menu.itens[0].rotulo, 'Pausar');
  await comandoMusica(t, 'pause', escolhe, m);
  assert.equal(m.estado, 'pausado');
  await comandoMusica(t, 'working', escolhe, m);
  assert.deepEqual(salvos, [{ musicaComAgente: true }]);
  await comandoMusica(t, 'off', escolhe, m);
  assert.equal(m.estado, 'parado');
});
