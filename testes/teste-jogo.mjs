// O modo Game Dev, do lado do agente: o texto do modo, o motor achado nos arquivos, o guia, a ferramenta que joga e o fato no fim do pedido.
import assert from 'node:assert/strict';
import { after, beforeEach, test } from 'node:test';
import { spawnSync } from 'node:child_process';
import fs from 'node:fs';
import http from 'node:http';
import os from 'node:os';
import path from 'node:path';

const raiz = fs.realpathSync.native(fs.mkdtempSync(path.join(os.tmpdir(), 'newcodex-g-')));
process.env.USERPROFILE = process.env.HOME = path.join(raiz, 'casa');
for (const p of ['Local', 'Roaming']) fs.mkdirSync(path.join(raiz, 'casa/AppData', p), { recursive: true }); // no Windows, o Chrome abre e fica parado se a pasta pessoal não as tem
const daqui = process.cwd();
after(() => { process.chdir(daqui); fs.rmSync(raiz, { recursive: true, force: true, maxRetries: 10, retryDelay: 300 }); });
const { FERRAMENTAS_JOGO, Lista, alvoDe, confere, teclaDe, tempos } = await import('../src/ferramentas/joga.mjs').then(async (m) => { await import('../src/agente/agente.mjs'); return m; }); // antes de tirar o WebSocket: é por ele que se fala com o navegador
const { temNavegador } = await import('../src/ferramentas/navegador.mjs');
globalThis.WebSocket = undefined;
const { PASTA, gravaJson } = await import('../src/provedores/auth.mjs');
const { Sessao } = await import('../src/agente/agente.mjs');
const { ESPECIAIS, TITULO, fatoDoProjeto, guiaDe, textoDo } = await import('../src/agente/especial.mjs');
const { deNavegador, linhaDoJogo, motores } = await import('../src/agente/jogo.mjs');
const { Vigia } = await import('../src/agente/harness.mjs');
const { arquivoDe, serve } = await import('../src/ferramentas/servidor-local.mjs');
const { GUIA, carrega, catalogo, descobre } = await import('../src/ferramentas/skills.mjs');
const { vistasDe } = await import('../src/hooks/nomes.mjs');
assert.ok(PASTA.startsWith(raiz), 'o teste não pode tocar no login real');

const JOGOS = path.join(import.meta.dirname, 'jogos');
const semNavegador = temNavegador() ? false : 'sem Chrome nem Edge nesta máquina';
let n = 0;
beforeEach(() => {
  const p = path.join(raiz, `p${n++}`);
  fs.mkdirSync(p);
  process.chdir(p);
  gravaJson(path.join(PASTA, 'auth.json'), { client_id: 'c', access_token: 'a', refresh_token: 'r', expira: Date.now() + 3.6e6 });
});
const poe = (p, texto = '') => { fs.mkdirSync(path.dirname(path.resolve(p)), { recursive: true }); fs.writeFileSync(p, texto); };

const feito = (item) => ({ type: 'response.output_item.done', item });
const fala = (text) => feito({ type: 'message', role: 'assistant', content: [{ type: 'output_text', text }] });
const usa = (name, args) => feito({ type: 'function_call', call_id: `${Math.random()}`, name, arguments: JSON.stringify(args) });
function api(...passos) {
  const pedidos = [];
  globalThis.fetch = async (_, o) => {
    pedidos.push(JSON.parse(o.body));
    const evs = passos[pedidos.length - 1] ?? [fala('fim')];
    return new Response([...evs, { type: 'response.completed', response: { model: 'm', usage: {} } }].map((e) => `data: ${JSON.stringify(e)}\n\n`).join(''));
  };
  return pedidos;
}
const mudo = { mensagem() {}, texto() {}, raciocinio() {}, aviso() {}, ferramenta() {}, resultado() {}, uso() {}, aprova: async () => 'sim' };
const opcoes = (extra) => ({ modelo: { slug: 'm' }, ui: mudo, auto: () => true, sinal: new AbortController().signal, ...extra });
const txt = (c) => (typeof c === 'string' ? c : (c ?? []).map((x) => x.text ?? '').join('\n'));
const doModo = (corpo) => corpo.input.filter((i) => i.role === 'developer' && txt(i.content).startsWith(TITULO)).map((i) => txt(i.content));
const saida = (corpo) => txt(corpo.input.at(-1).output);

// ---------- o texto ----------

test('desligado, nem um byte a mais vai ao modelo; e a skill do modo não aparece em lista nenhuma', async () => {
  const limpo = (c) => JSON.stringify(c).replace(new RegExp(c.prompt_cache_key, 'g'), '');
  const corpos = [];
  for (const especial of [undefined, null, 'nao-existe', '__proto__']) {
    const pedidos = api([fala('oi')]);
    const s = new Sessao({ extras: { skills: descobre({ embutidas: [GUIA] }).skills } });
    await s.turno('faça um jogo', opcoes({ especial }));
    s.fecha();
    corpos.push(limpo(pedidos[0]));
  }
  assert.equal(new Set(corpos).size, 1);
  assert.doesNotMatch(corpos[0], /Game Dev|play_game|game-dev/);
  assert.deepEqual(descobre({ pasta: process.cwd(), embutidas: [GUIA] }).skills.map((s) => s.nome), ['newcodex']);
});

test('ligado: o texto entra uma vez, desligar diz uma frase, a compactação o traz de volta, e nada é reescrito', async () => {
  poe('project.godot', 'config_version=5\nconfig/features=PackedStringArray("4.8", "Forward Plus")\n');
  const pedidos = api([fala('1')], [fala('2')], [fala('3')], [fala('4')], [fala('5')]);
  const s = new Sessao();
  await s.turno('um jogo', opcoes({ especial: 'game' }));
  await s.turno('mais', opcoes({ especial: 'game' }));
  assert.deepEqual(doModo(pedidos[1]).length, 1);
  assert.match(doModo(pedidos[1])[0], /Godot 4\.8 \(project\.godot\)\. Read godot\.md/);
  assert.ok(pedidos[0].tools.some((t) => t.name === 'game' && t.tools[0].name === 'play_game' && t.tools[0].defer_loading), 'só entra quando procurada');
  await s.turno('outra coisa', opcoes({ especial: null }));
  assert.deepEqual(doModo(pedidos[2]).map((t) => t.split('.')[0]), [`${TITULO} ON`, `${TITULO} OFF`]);
  assert.ok(!pedidos[2].tools.some((t) => t.name === 'game'));
  assert.deepEqual(pedidos[2].input.slice(0, pedidos[1].input.length), pedidos[1].input, 'o histórico só cresce');
  await s.turno('volta', opcoes({ especial: 'game' }));
  assert.equal(doModo(pedidos[3]).length, 3);
  api([feito({ type: 'compaction', encrypted_content: 'x' })]);
  await s.compacta(opcoes({ especial: 'game' }));
  assert.equal(s.historico.filter((i) => txt(i.content).startsWith(TITULO)).length, 1);
  s.fecha();
});

test('o texto é curto, tem a frase da OpenAI, e o do subagente não manda chamar outro', () => {
  for (const papel of [undefined, 'implement', 'explore']) assert.ok(textoDo(papel && { papel }).length < 2200, papel);
  const [lider, faz, olha] = [textoDo(), textoDo({ papel: 'implement' }), textoDo({ papel: 'explore' })];
  assert.match(lider, /avoiding flat 2D warping or morphing of ImageGen-generated images\./);
  assert.match(lider, /fresh explore agent/);
  assert.doesNotMatch(faz, /explore agent/);
  assert.match(olha, /demanding player/);
  assert.ok(olha.length < 600);
  assert.ok(fatoDoProjeto().length < 700 + GUIA.length);
});

test('quem trabalha recebe o modo; quem revisa a mudança, não', async () => {
  const pedidos = api([fala('ok')], [fala('ok')], [fala('ok')]);
  const pai = new Sessao();
  pai.opcoes = opcoes({ especial: 'game' });
  pai.turnoAtual = { ata: [] };
  for (const agente of [{ nome: 'a', papel: 'implement', arquivos: ['.'] }, { nome: 'b', papel: 'explore', arquivos: [] }, { nome: 'c', papel: 'explore', arquivos: [], mudanca: { arquivos: [] } }]) {
    const f = new Sessao({ pai, agente });
    await f.turno('x', opcoes({ especial: 'game' }));
    if (agente.mudanca) { await f.compacta(opcoes({ especial: 'game' })); assert.ok(!f.historico.some((i) => i.role === 'developer' && txt(i.content).startsWith(TITULO))); }
    f.fecha();
  }
  pai.fecha();
  pedidos.splice(3); // o resumo da compactação
  assert.deepEqual(pedidos.map((p) => [doModo(p).length, p.tools.some((t) => t.name === 'game')]), [[1, true], [1, true], [0, false]]);
});

// ---------- o motor ----------

test('motor: lido dos arquivos, com a versão, perto do topo, sem olhar pastas geradas', () => {
  const acha = () => motores().achados.map((m) => `${m.nome} ${m.versao} ${m.onde} ${m.capitulo}`);
  assert.deepEqual([acha(), deNavegador()], [[], false]);
  poe('package.json', '{"dependencies":{"three":"^0.188.0"},"devDependencies":{"vite":"9"}}');
  poe('dist/package.json', '{"dependencies":{"phaser":"4"}}');
  assert.deepEqual([acha(), deNavegador()], [['three.js ^0.188.0 package.json web.md'], true]);
  poe('node_modules/three/package.json', '{"version":"0.188.1"}');
  assert.deepEqual(acha(), ['three.js 0.188.1 package.json web.md']);
  poe('jogo/ProjectSettings/ProjectVersion.txt', 'm_EditorVersion: 6000.7.1f1\r\nm_EditorVersionWithRevision: x\r\n');
  assert.deepEqual([acha().at(-1), deNavegador()], ['Unity 6000.7.1f1 jogo/ProjectSettings/ProjectVersion.txt unity.md', false]);
  fs.rmSync('jogo', { recursive: true }); fs.rmSync('package.json');
  poe('Corrida.uproject', '\uFEFF{"EngineAssociation":"5.9"}');
  poe('rust/Cargo.toml', '[dependencies]\nbevy = { version = "0.20", features = [] }\n');
  poe('py/pyproject.toml', '[project]\ndependencies = ["pygame-ce>=2.5.9"]\n');
  assert.deepEqual(acha().toSorted(), ['Bevy 0.20 rust/Cargo.toml other.md', 'Unreal Engine 5.9 Corrida.uproject unreal.md', 'pygame-ce 2.5.9 py/pyproject.toml other.md']);
  poe('rust/Cargo.lock', '[[package]]\r\nname = "bevy"\r\nversion = "0.20.1"\r\n');
  assert.ok(acha().includes('Bevy 0.20.1 rust/Cargo.toml other.md'));
});

test('motor: página com importmap, arquivo com defeito, nome parecido, e projeto enorme com limite', () => {
  poe('package.json', '{ quebrado');
  poe('requirements.txt', '# pygame\npygame-menu==1\n');
  assert.deepEqual(motores().achados, []);
  poe('index.html', '<script type="importmap">{"imports":{"three":"https://cdn.jsdelivr.net/npm/three@0.188.0/build/three.module.js"}}</script>');
  assert.deepEqual(motores().achados.map((m) => [m.nome, m.versao]), [['three.js', '0.188.0']]);
  for (let i = 0; i < 400; i++) fs.mkdirSync(`d/${i}`, { recursive: true });
  const r = motores();
  assert.deepEqual([r.inteiro, r.achados.length], [false, 1]);
});

// ---------- o guia ----------

test('guia: capítulos que existem, curtos, lidos sem perguntar só com o modo ligado', async () => {
  const guia = guiaDe('game');
  const capitulos = fs.readdirSync(guia.pasta).filter((f) => f !== 'SKILL.md');
  const inicio = fs.readFileSync(guia.arquivo, 'utf8');
  const citados = [inicio, fatoDoProjeto()].map((t) => [...new Set([...t.matchAll(/([a-z]+\.md)/g)].map((m) => m[1]))].toSorted());
  assert.deepEqual(citados, [capitulos.toSorted(), capitulos.toSorted()]);
  for (const c of capitulos) assert.ok(fs.readFileSync(path.join(guia.pasta, c), 'utf8').length < 8000, `${c}: cada um é lido inteiro`);
  assert.match(carrega(guia), /<skill name="game-dev">\n# Game development guide/);
  assert.doesNotMatch(catalogo(descobre({ pasta: process.cwd(), embutidas: [GUIA] }).skills).texto, /game-dev/);
  for (const [especial, perguntou] of [['game', 0], [null, 1]]) {
    let perguntas = 0;
    const pedidos = api([usa('read_file', { path: path.join(guia.pasta, 'godot.md') })], [fala('ok')]);
    const s = new Sessao();
    await s.turno('x', opcoes({ especial, auto: () => false, ui: { ...mudo, aprova: async () => { perguntas++; return 'nao'; } } }));
    s.fecha();
    assert.equal(perguntas, perguntou, String(especial));
    if (!perguntou) assert.match(saida(pedidos[1]), /Seen on 2026-12-29: 4\.8/);
  }
});

// ---------- servidor e argumentos ----------

test('servidor: tipos, faixas, comprimidos, e nada de fora da pasta nem escondido', async () => {
  poe('fora.txt', 'segredo'); poe('www/index.html', '<p>oi'); poe('www/a b.mjs', 'export default 1'); poe('www/j.wasm.br', 'xx'); poe('www/m.glb', '0123456789'); poe('www/.env', 'A=1'); poe('www/prod.env', 'A=1'); poe('www/sub/index.html', 'sub');
  const pasta = path.resolve('www');
  fs.symlinkSync(raiz, path.join(pasta, 'atalho'), 'junction');
  for (const u of ['/../fora.txt', '/%2e%2e/fora.txt', '/..%5cfora.txt', '/..%2ffora.txt', '/.env', '/prod.env', '/atalho/casa', `/atalho/${path.basename(path.dirname(pasta))}/fora.txt`, '/nada', '/%', '/C:/x', '/a%00']) assert.equal(arquivoDe(pasta, u), null, u);
  assert.equal(arquivoDe(pasta, '/a%20b.mjs?v=1').arquivo, path.join(pasta, 'a b.mjs'));
  const s = await serve(pasta, { isola: true });
  const pede = (u, headers = {}, method = 'GET') => new Promise((ok, nao) => {
    http.request(s.origem + u, { headers, method }, (r) => { let t = ''; r.setEncoding('utf8'); r.on('data', (d) => { t += d; }); r.on('end', () => ok([r.statusCode, r.headers, t])); }).on('error', nao).end();
  });
  try {
    const [c, h, t] = await pede('/');
    assert.deepEqual([c, h['content-type'], h['cross-origin-opener-policy'], t], [200, 'text/html; charset=utf-8', 'same-origin', '<p>oi']);
    assert.equal((await pede('/a%20b.mjs'))[1]['content-type'], 'text/javascript; charset=utf-8');
    const br = (await pede('/j.wasm.br'))[1];
    assert.deepEqual([br['content-type'], br['content-encoding']], ['application/wasm', 'br']);
    for (const [faixa, codigo, corpo] of [['bytes=2-4', 206, '234'], ['bytes=-3', 206, '789'], ['bytes=8-', 206, '89'], ['bytes=50-', 416, '']]) {
      const r = await pede('/m.glb', { Range: faixa });
      assert.deepEqual([r[0], r[2]], [codigo, corpo], faixa);
    }
    assert.equal((await pede('/sub'))[2], 'sub');
    assert.equal((await pede('/', { Host: 'mau.example' }))[0], 403);
    assert.equal((await pede('/', {}, 'POST'))[0], 405);
    assert.deepEqual([(await pede('/x.js'))[0], (await pede('/favicon.ico'))[0]], [404, 204]);
  } finally { s.fecha(); }
});

test('play_game: o que abrir e os passos são conferidos antes de abrir o navegador', () => {
  poe('web/index.html'); poe('vazia/a.txt'); poe('j/a b.html');
  assert.deepEqual(alvoDe({ path: 'web' }), { raiz: path.resolve('web'), pagina: '/' });
  assert.deepEqual(alvoDe({ path: 'j/a b.html?seed=1' }), { raiz: process.cwd(), pagina: '/j/a%20b.html?seed=1' });
  assert.equal(alvoDe({ url: 'http://localhost:5173/x?y=1' }).url, 'http://localhost:5173/x?y=1');
  for (const [a, re] of [[{}, /either "path"/], [{ path: 'web', url: 'http://localhost' }, /either/], [{ path: '..' }, /outside the project/], [{ path: 'nada.html' }, /does not exist/], [{ path: 'vazia' }, /no index\.html/], [{ path: 'vazia/a.txt' }, /\.html file/],
    ...['http://example.com/', 'http://localhost.example.com/', 'file:///etc/passwd', 'http://a:b@localhost/', 'x'].map((url) => [{ url }, /localhost/])]) assert.throws(() => alvoDe(a), re, JSON.stringify(a));
  assert.deepEqual(confere().map((p) => p.do), ['wait', 'shot']);
  for (const [p, re] of [[[], /1 to 80/], [[{ do: 'voa' }], /step 1: "do"/], [[{ do: 'press' }], /needs "keys"/], [[{ do: 'press', keys: ['Hyper'] }], /unknown key "Hyper"/], [[{ do: 'click' }], /"x" and "y"/], [[{ do: 'wait', ms: 1e9 }], /ms must be/], [[{ do: 'eval' }], /needs "code"/],
    [Array(5).fill({ do: 'wait', ms: 50_000 }), /the limit is 180s/], [Array(9).fill({ do: 'shot' }), /at most 8 images/], [[{ do: 'frames', count: 40 }], /count/], [[{ do: 'drag', x: 1, y: 1 }], /to_x/], [[null], /step 1/]]) assert.throws(() => confere(p), re, JSON.stringify(p));
  assert.deepEqual(['right', 'KeyW', 'w', 'space', 'esc', 'Shift', 'ctrl'].map((k) => teclaDe(k).code), ['ArrowRight', 'KeyW', 'KeyW', 'Space', 'Escape', 'ShiftLeft', 'ControlLeft']);
  assert.equal(tempos([16]), null);
  assert.deepEqual(tempos([...Array(98).fill(10), 50, 90]), { n: 100, media: 11.2, p95: 10, p99: 90, max: 90 });
  const l = new Lista(); l.poe('a'); l.poe('a'); l.poe('b');
  assert.equal(l.mostra('Erros', 1), 'Erros (3):\n- a [x2]\n[1 more kinds]');
  const { mostra } = FERRAMENTAS_JOGO.play_game;
  assert.match(mostra({ path: 'web', hosts: ['cdn.x.dev'], steps: [{ do: 'eval', code: 'fetch(1)' }] }), /com acesso a cdn\.x\.dev\neval code=fetch\(1\)/, 'quem aprova vê o código e a rede');
  const vistas = vistasDe({ name: 'play_game' }, { path: 'web?x', steps: [{ do: 'eval', code: 'a()' }, { do: 'shot' }] });
  assert.deepEqual(vistas.outras.map((v) => [v.nomes[0], v.input.command ?? v.input.file_path]), [['Read', path.resolve('web')], ['Bash', 'a()']]);
});

// ---------- jogar de verdade ----------

const joga = async (args, extra = {}) => {
  const r = await FERRAMENTAS_JOGO.play_game.executa(args, extra);
  const partes = Array.isArray(r) ? r : [{ type: 'input_text', text: r }];
  return { t: partes.filter((p) => p.text).map((p) => p.text).join('\n'), fotos: partes.filter((p) => p.type === 'input_image') };
};
const ESTADO = 'JSON.parse(render_game_to_text())';

test('joga até ganhar, perde, recomeça: teclado de verdade, estado, imagens e nada aberto depois', { skip: semNavegador, timeout: 180_000 }, async () => {
  fs.cpSync(JOGOS, 'jogos', { recursive: true });
  const { t, fotos } = await joga({ path: 'jogos/canvas/index.html', width: 900, height: 500, steps: [
    { do: 'press', keys: ['Enter'] },
    { do: 'bot', ms: 40_000, code: `(() => { const s = ${ESTADO}; if (s.tela !== 'jogo') return 'stop'; return s.x > 295 && s.x < 345 ? ['ArrowRight', 'Space'] : ['ArrowRight']; })()` },
    { do: 'state' }, { do: 'shot', name: 'vitoria' },
    { do: 'reload' }, { do: 'press', keys: ['Enter'] }, { do: 'down', keys: ['right'] }, { do: 'frames', count: 4, every_ms: 60 },
    { do: 'until', code: `${ESTADO}.tela === 'perdeu'`, ms: 20_000 }, { do: 'up', keys: ['right'] }, { do: 'press', keys: ['Enter'] }, { do: 'state' }, { do: 'advance', ms: 1000 },
  ] });
  assert.match(t, /Steps done: 13 of 13/);
  assert.match(t, /3 state: \{"tela":"ganhou","x":\d+,"y":380,"pontos":3/);
  assert.match(t, /9 until: true/);
  assert.match(t, /12 state: \{"tela":"jogo","x":60/);
  assert.match(t, /No uncaught exceptions and no console errors/);
  assert.match(t, /Largest canvas: 2d, 800x450/);
  assert.match(t, /Image 1 \(vitoria\), 900x500[\s\S]*Image 2, 4 frames/);
  assert.doesNotMatch(t, /all the frames are identical/);
  assert.equal(fotos.length, 2);
  if (process.platform !== 'win32') assert.deepEqual(fs.readdirSync(os.tmpdir()).filter((f) => f.startsWith('newcodex-jogo-')).filter((f) => Date.now() - fs.statSync(path.join(os.tmpdir(), f)).birthtimeMs < 60_000 && fs.readdirSync(path.join(os.tmpdir(), f)).length > 3), [], 'o perfil temporário fica apagado');
});

test('WebGL com mouse, tecla segurada e outro tamanho', { skip: semNavegador, timeout: 180_000 }, async () => {
  fs.cpSync(JOGOS, 'jogos', { recursive: true });
  const s = await serve(path.resolve('jogos/webgl')); // como um servidor de desenvolvimento, por url
  const { t } = await joga({ url: `${s.origem}/`, steps: [{ do: 'click', x: 640, y: 360 }, { do: 'down', keys: ['KeyD'] }, { do: 'until', code: `${ESTADO}.x > .55`, ms: 40_000 }, { do: 'up', keys: ['KeyD'] }, { do: 'until', code: `${ESTADO}.venceu`, ms: 20_000 }, { do: 'state' }, { do: 'viewport', width: 390, height: 844 }, { do: 'shot' }, { do: 'measure', ms: 1500 }] }).finally(() => s.fecha());
  assert.match(t, /3 until: true[\s\S]*5 until: true[\s\S]*"mouse":\[640,360\]/);
  assert.match(t, /Largest canvas: webgl2, 390x844, shown at 390x844 in a 390x844 page/);
  assert.match(t, /Frame times over \d+ frames/);
});

test('página com defeitos: erros, exceção, arquivo que falta, rede de fora, janelas e canvas de uma cor só', { skip: semNavegador, timeout: 180_000 }, async () => {
  fs.cpSync(JOGOS, 'jogos', { recursive: true });
  poe('.env', 'CHAVE_DO_JOGO=valor-bem-secreto-123\n');
  const { cofre } = await import('../src/ferramentas/cofre.mjs');
  cofre.atualiza({ anda: true });
  const { t } = await joga({ path: 'jogos/ruim', steps: [{ do: 'shot' }, { do: 'frames', count: 2, every_ms: 20 }, { do: 'press', keys: ['ShiftLeft', 'a'], ms: 1200 }, { do: 'eval', code: '[repetidas > 3, cruas.slice(0, 2)]' }, { do: 'click', selector: '#b' }, { do: 'state' }, { do: 'click', selector: '#nada' },
    { do: 'eval', code: "await Promise.all(['http://1.1.1.1/', '/.env'].map((u) => fetch(u).then((r) => r.status, () => 'barrado')))" }, { do: 'eval', code: "'valor-bem-' + 'secreto-123'" }] });
  assert.match(t, /every pixel of the canvas area is the single colour #112233/);
  assert.match(t, /all the frames are identical: nothing moved/);
  assert.match(t, /4 eval: \[true,\[\["Shift","ShiftLeft",true,true\],\["A","KeyA",true,true\]\]\]/);
  assert.match(t, /6 state: failed: TypeError: window\.render_game_to_text is not a function/);
  assert.match(t, /7 click: failed: nothing matches #nada/);
  assert.match(t, /8 eval: \["barrado",404\]/);
  assert.match(t, /9 eval: <SECRET:CHAVE_DO_JOGO>/);
  assert.match(t, /Uncaught exceptions \(1\):\n- Error: quebrei no meio/);
  assert.match(t, /Console errors \(3\):\n- textura não carregou 0 \[x2\]/);
  assert.match(t, /- 404 \/falta\.js/);
  assert.match(t, /- confirm: sair\?/);
  assert.match(t, /- popup/);
  assert.match(t, /other hosts are off: cdn\.example\.test \[x1\], 1\.1\.1\.1/);
});

test('Esc no meio fecha o navegador e o servidor; servidor parado vira um erro claro', { skip: semNavegador, timeout: 120_000 }, async () => {
  fs.cpSync(JOGOS, 'jogos', { recursive: true });
  const c = new AbortController();
  const inicio = Date.now();
  await assert.rejects(joga({ path: 'jogos/canvas', steps: [{ do: 'wait', ms: 60_000 }] }, { sinal: c.signal, ui: { andamento: () => setTimeout(() => c.abort(), 200) } }), { name: 'AbortError' });
  assert.ok(Date.now() - inicio < 50_000);
  const s = http.createServer(); await new Promise((ok) => { s.listen(0, '127.0.0.1', ok); });
  const { port } = s.address(); await new Promise((ok) => { s.close(ok); });
  await assert.rejects(joga({ url: `http://127.0.0.1:${port}/` }), /could not open .*REFUSED.*Is the dev server running/);
});

// ---------- no agente ----------

test('no agente: pergunta como um comando, o explorador pode jogar, e fora do modo ela não existe', async () => {
  poe('index.html', '<p>');
  let perguntas = 0;
  const nega = { ...mudo, aprova: async () => { perguntas++; return 'nao'; } };
  let pedidos = api([usa('play_game', { path: 'index.html' })], [fala('ok')]);
  let s = new Sessao();
  await s.turno('x', opcoes({ especial: 'game', auto: () => false, ui: nega }));
  assert.deepEqual([perguntas, /denied/.test(saida(pedidos[1]))], [1, true]);
  s.fecha();
  pedidos = api([usa('play_game', { path: '../nada.html' })], [fala('ok')]);
  const pai = new Sessao(); pai.opcoes = opcoes({ especial: 'game' }); pai.turnoAtual = { ata: [] };
  s = new Sessao({ pai, agente: { nome: 'b', papel: 'explore', arquivos: [] } });
  await s.turno('x', opcoes({ especial: 'game' }));
  assert.match(saida(pedidos[1]), /outside the project/, 'chegou à ferramenta: o explorador não foi barrado');
  s.fecha(); pai.fecha();
  pedidos = api([usa('play_game', { path: 'index.html' })], [fala('ok')]);
  s = new Sessao();
  await s.turno('x', opcoes());
  assert.match(saida(pedidos[1]), /unknown tool: play_game/);
  s.fecha();
});

test('no fim: o fato sai uma vez, só se o jogo mudou depois de jogado, e a pessoa lê uma linha', { skip: semNavegador, timeout: 180_000 }, async () => {
  spawnSync('git', ['init', '-q']);
  const pagina = (cor) => ({ path: 'index.html', content: `<canvas id=c></canvas><script>const x=c.getContext('2d');x.fillStyle='${cor}';x.fillRect(0,0,9,9)</script>` });
  const doJogo = (s) => s.turnos.at(-1).prova.map((p) => p.texto).filter((t) => /jogo|jogou/.test(t));
  let pedidos = api([usa('write_file', pagina('red'))], [fala('pronto')], [usa('play_game', { path: 'index.html' })], [fala('joguei')]);
  let s = new Sessao();
  await s.turno('um jogo', opcoes({ especial: 'game' }));
  assert.match(txt(pedidos[2].input.at(-1).content), /^These files changed in this request, and the game was not played: index\.html\. Play the part/);
  assert.equal(pedidos.length, 4, 'jogou depois: nada mais a dizer');
  assert.deepEqual(doJogo(s), ['o agente jogou depois da última mudança, sem erros na página']);
  s.fecha();
  // jogou e mudou de novo, por um comando: a foto vê o que o texto do comando não diz
  pedidos = api([usa('play_game', { path: 'index.html' })], [usa('shell', { command: `node -e "require('fs').appendFileSync('index.html','<p>')"` })], [fala('pronto')], [fala('não precisa')]);
  s = new Sessao();
  await s.turno('muda', opcoes({ especial: 'game' }));
  assert.match(txt(pedidos[3].input.at(-1).content), /^These files changed after the last time the game was played in this request: index\.html\./);
  assert.equal(pedidos.length, 4, 'uma vez só');
  assert.deepEqual(doJogo(s), ['o jogo mudou depois da última vez que o agente jogou']);
  s.fecha();
});

test('no fim: calado fora do modo, no modo plano, só com texto, sem jogo de navegador ou quando a pessoa negou', async () => {
  const roda = async (passos, extra) => { const pedidos = api(...passos, [fala('pronto')], [fala('pronto')], [fala('pronto')]); const s = new Sessao(); await s.turno('x', opcoes({ especial: 'game', ...extra })); s.fecha(); return pedidos.some((p) => p.input.some((i) => /game was not played/.test(txt(i.content)))); };
  spawnSync('git', ['init', '-q']);
  assert.equal(await roda([[usa('write_file', { path: 'solto.js', content: '1' })]]), false, 'nenhuma página: não é de navegador');
  poe('index.html', '<p>');
  assert.equal(await roda([[usa('write_file', { path: 'a.md', content: '1' })]]), false);
  assert.equal(await roda([[usa('write_file', { path: 'a.js', content: '1' })]], { especial: null }), false);
  assert.equal(await roda([[usa('shell', { command: 'echo 1' })]], { planejando: true }), false);
  assert.equal(await roda([[usa('write_file', { path: 'b.js', content: '1' })], [usa('shell', { command: 'rm -rf x' })]], { ui: { ...mudo, aprova: async () => 'nao' } }), false);
  if (!semNavegador) assert.equal(await roda([[usa('write_file', { path: 'c.js', content: '1' })]]), true);
  poe('project.godot', '');
  assert.equal(await roda([[usa('write_file', { path: 'd.js', content: '1' })]]), false, 'com outro motor, o navegador não é o lugar de jogar');
});

test('vigia e linha da pessoa: o fato do jogo toma o lugar da cobrança de teste, uma vez', () => {
  const v = new Vigia();
  v.registra('write_file', '{}', ['a.js'], 'ok', false);
  const m = [{ content: [{ text: 'pronto' }] }];
  const dito = v.falta(m, null, 'O JOGO.');
  assert.match(dito, /^O JOGO\./);
  assert.doesNotMatch(dito, /ran nothing/);
  assert.deepEqual([v.falta(m, null, 'O JOGO.'), v.podeJogar], [null, false]);
  const outro = new Vigia();
  outro.registra('write_file', '{}', ['a.js'], 'ok', false);
  outro.registra('play_game', '{}', [], 'Played', false);
  assert.equal(outro.falta(m, null), null, 'jogar também é conferir');
  assert.deepEqual([[undefined, ['a']], [{ erros: 0 }, []], [{ erros: 2 }, []], [{ erros: 0, parou: true }, []], [{ erros: 0 }, ['a']]].map(([j, x]) => linhaDoJogo(j, x).tom), ['aviso', 'ok', 'aviso', 'aviso', 'aviso']);
  assert.equal(ESPECIAIS.game.guia, 'game-dev');
});

test('play_game: uma regra de não ler vale para o que a página pede, e recarregar com #trecho recomeça', { skip: semNavegador }, async () => {
  poe('index.html', '<!doctype html><script>window.n = 0</script>');
  poe('privado.json', '{"k":1}');
  const { executa } = (await import('../src/ferramentas/joga.mjs')).FERRAMENTAS_JOGO.play_game;
  const sessao = { travas: { naoLe: (p) => p.endsWith('privado.json') } };
  const inicio = Date.now();
  const r = await executa({ path: 'index.html#fase', steps: [{ do: 'eval', code: "(await fetch('/privado.json')).status" }, { do: 'eval', code: 'window.n = 5' }, { do: 'reload' }, { do: 'eval', code: 'window.n' }] }, { sinal: new AbortController().signal, sessao });
  assert.match(r, /1 eval: 403[\s\S]*4 eval: 0/);
  assert.ok(Date.now() - inicio < 15_000);
});

test('play_game: um script que não carregou conta como erro na página, falte o arquivo ou a rede', { skip: semNavegador }, async () => {
  const { executa } = (await import('../src/ferramentas/joga.mjs')).FERRAMENTAS_JOGO.play_game;
  for (const [src, erros] of [['jogo.js', 0], ['falta.js', 1], ['https://cdn.example.test/three.js', 1]]) {
    poe('jogo.js', '');
    poe('index.html', `<!doctype html><script type="module" src="${src}"></script>`);
    const turnoAtual = {};
    await executa({ path: 'index.html', steps: [{ do: 'wait', ms: 300 }] }, { sinal: new AbortController().signal, sessao: { dono: { turnoAtual, fotos: { tira: async () => 'f' } } } });
    assert.equal(turnoAtual.jogada.erros, erros, src);
  }
});

test('play_game: o "sempre" dado a um jogo sem rede não vale quando ele pede outros endereços', async () => {
  let perguntas = 0;
  const joga = (hosts) => usa('play_game', { path: 'nada.html', ...(hosts && { hosts }) });
  api([joga()], [joga()], [joga(['b.test', 'a.test'])], [joga(['a.test', 'b.test'])], [fala('ok')]);
  const s = new Sessao();
  await s.turno('x', opcoes({ especial: 'game', auto: () => false, ui: { ...mudo, aprova: async () => { perguntas++; return 'sempre'; } } }));
  s.fecha();
  assert.equal(perguntas, 2);
});
