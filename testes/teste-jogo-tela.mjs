// O Game Dev na tela: a chave do /model, o /game, o esforço que vale, e as animações, que são função do tempo e param quando nada se mexe.
import assert from 'node:assert/strict';
import { after, afterEach, mock, test } from 'node:test';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { stripVTControlCharacters } from 'node:util';

const casa = fs.mkdtempSync(path.join(os.tmpdir(), 'newcodex-jogo-'));
process.env.USERPROFILE = process.env.HOME = casa;
Object.assign(process.env, { TERM: 'xterm-256color', COLORTERM: 'truecolor' });
for (const k of ['NO_MOTION', 'SSH_CONNECTION', 'SSH_TTY']) delete process.env[k];
globalThis.WebSocket = undefined;
globalThis.fetch = async () => { throw new Error('sem rede'); };
const { usaIdioma } = await import('../src/idioma.mjs');
const J = await import('../src/tela/jogo-tela.mjs');
const { de256 } = await import('../src/tela/pixels.mjs');
const { Tela } = await import('../src/tela/tela.mjs');
const { largura, larguraLinha } = await import('../src/tela/texto.mjs');
const { Tui } = await import('../src/tela/tui.mjs');
usaIdioma('pt');
afterEach(() => mock.timers.reset());
after(() => fs.rmSync(casa, { recursive: true, force: true, maxRetries: 10, retryDelay: 300 }));

const pisca = () => new Promise((r) => { setImmediate(r); });
const novo = (env = { COLORTERM: 'truecolor' }) => {
  const j = new J.Jogo({ env, plataforma: 'linux', agora: () => j.t });
  j.t = 1000; j.ligado = true; j.comeca();
  return j;
};

// ---------- as animações ----------

test('faixa: todo quadro tem a largura exata, em qualquer janela, tema e paleta, e o mesmo tempo dá o mesmo desenho', () => {
  for (const em256 of [false, true]) for (const claro of [false, true]) for (const [L, n] of [[44, 3], [80, 4], [120, 5], [201, 5]]) {
    const j = novo();
    j.fato('edicao'); j.t = 2500; j.fato('passou'); j.fato('falhou'); j.sincroniza({ esperando: false, time: 9, jogando: true });
    j.t = 7000; j.sincroniza({ esperando: false, time: 1, jogando: false }); j.t = 9000; j.termina(true, [{ tom: 'erro' }]);
    for (let t = 1000; t < 12_000; t += 130) {
      const q = J.quadro(t, j.estado, L, n, { claro, em256 });
      assert.equal(q.length, n);
      for (const l of q) assert.equal(larguraLinha(l), L);
      if (t % 1300 < 130) assert.deepEqual(q, J.quadro(t, j.estado, L, n, { claro, em256 }));
    }
    assert.equal(larguraLinha(J.mini(3000, j.estado)), 8);
  }
});

test('o corredor nunca anda para trás nem aos saltos, mesmo com perguntas no meio, e para quando algo espera você', () => {
  const j = novo();
  for (const [t, esperando] of [[3000, true], [3100, false], [5000, true], [9000, false]]) { j.t = t; j.sincroniza({ esperando, time: 0, jogando: false }); }
  j.t = 12_000; j.termina(true);
  let antes = 0;
  for (let t = 1000; t < 14_000; t += 10) { const d = J.andou(t, j.estado); assert.ok(d >= antes && d - antes < 0.4, `${t}: ${antes} -> ${d}`); antes = d; }
  assert.equal(J.andou(6000, j.estado), J.andou(8900, j.estado));
  assert.equal(J.andou(13_000, j.estado), J.andou(Infinity, j.estado));
});

test('só conta fatos; numa rajada, os que não cabem na cena entram na conta', () => {
  const j = novo();
  for (let i = 0; i < 40; i++) j.fato('edicao');
  j.fato('passou'); j.fato('falhou');
  assert.deepEqual(j.estado.conta, { edicao: 40, passou: 1, falhou: 1 });
  assert.equal(j.estado.fatos.length, 3);
  const p = j.estado.fatos.map((f) => f.p);
  assert.ok(p.every((x, i) => !i || x - p[i - 1] >= 13), `${p}`);
  assert.equal(J.placar(j.estado).map(([t]) => t).join('').replace(/ +/g, ' '), '◆ 40 edições ✓ 1 ✗ 1 comandos ');
  j.termina(true); j.fato('edicao');
  assert.equal(j.estado.conta.edicao, 40);
});

test('o final vem da prova medida, e depois dele nenhum relógio anda', () => {
  for (const [seguiu, prova, como] of [[true, [{ tom: 'ok' }], 'ok'], [true, [{ tom: 'ok' }, { tom: 'erro' }], 'erro'], [true, [{ tom: 'aviso' }], 'nada'], [true, undefined, 'nada'], [false, [], 'parou']]) {
    const j = novo();
    assert.equal(j.espera(), 50);
    j.t = 5000; j.termina(seguiu, prova);
    assert.equal(j.estado.fim.como, como);
    assert.equal(j.espera(), 50);
    j.t += 3000;
    assert.deepEqual([j.espera(), j.acabou], [null, true]);
    j.tecla();
    assert.equal(j.estado, null);
  }
  const j = novo();
  j.t = 4000; j.sincroniza({ esperando: true, time: 0, jogando: false }); j.t = 5500;
  assert.equal(j.espera(), null);
});

test('NO_MOTION e terminal simples: sem faixa; SSH: menos quadros; sem COLORTERM: 256 cores', () => {
  assert.equal(novo({ NO_MOTION: '1' }).estado, null);
  assert.equal(novo({ TERM: 'dumb' }).estado, null);
  assert.deepEqual([novo({ SSH_CONNECTION: 'x' }).ms, novo({}).em256, novo().em256, J.jeitoDe({}, 'win32').em256], [100, true, false, false]);
  assert.deepEqual([[0, 0, 0], [255, 255, 255], [255, 0, 0], [128, 128, 128]].map(de256), [16, 231, 196, 244]);
  const j = novo({});
  for (const l of J.quadro(4000, j.estado, 80, 4, { em256: true })) for (const [, e] of l) assert.doesNotMatch(e, /[34]8;2;/);
});

test('abertura e fechamento: cabem, acabam, e a luz da tela não pisca', () => {
  for (const [fn, fim] of [[J.abertura, J.ABERTURA], [J.fechamento, J.FECHAMENTO]]) for (const claro of [false, true]) {
    const luzes = [];
    for (let ms = 0; ms < fim; ms += 16) {
      const q = fn(ms, 90, { legenda: 'gpt-6.3-astra xhigh', claro });
      assert.ok(q.length <= J.LINHAS_ABERTURA);
      for (const l of q) assert.equal(larguraLinha(l), 90);
      if (q.length === J.LINHAS_ABERTURA) { let s = 0; for (const l of q) for (const [t, e] of l) { const [r, g, b] = e.match(/48;2;(\d+);(\d+);(\d+)/).slice(1).map(Number); s += (0.21 * r + 0.72 * g + 0.07 * b) * largura(t); } luzes.push(s / (90 * q.length * 255)); }
    }
    assert.ok(Math.max(...luzes) - Math.min(...luzes) < 0.1); // clarão é uma mudança de 10% ou mais
    assert.equal(fn(fim, 90), null);
  }
});

// ---------- na tela ----------

const astra = { slug: 'gpt-6.3-astra', esforcos: ['low', 'medium', 'high', 'xhigh'], padrao: 'medium', contexto: 1000 };
const outro = { slug: 'gpt-6-luna', esforcos: ['low', 'medium', 'high'], padrao: 'low', contexto: 1000 };

/** Guarda as celas como um terminal faria: é o que a pessoa vê, com os remendos da faixa. */
class Terminal {
  constructor(columns, rows) { Object.assign(this, { columns, rows, x: 0, y: 0, estilo: {}, celas: Array.from({ length: rows }, () => Array(columns).fill('')) }); }
  pinta(m) {
    if (!m || m === '0') this.estilo = {};
    for (const [, k, v] of m.matchAll(/([34]8);(2;\d+;\d+;\d+|5;\d+)/g)) this.estilo[k] = v;
    for (const [n] of m.replace(/[34]8;(2;\d+;\d+;\d+|5;\d+)/g, '').matchAll(/\d+/g)) if (n === '1' || n === '22') this.estilo.forte = n === '1';
  }
  write(s) {
    for (const [, y, x, m, c] of s.matchAll(/\x1b\[(\d+);(\d+)H|\x1b\[([\d;]*)m|\x1b\[[?>\d;]*[a-zA-Z]|\x1b\][^\x07]*\x07|([^\x1b])/gu)) {
      if (y) { this.y = y - 1; this.x = x - 1; } else if (m !== undefined) this.pinta(m);
      else if (c !== undefined) { assert.ok(this.x < this.columns && this.y < this.rows); this.celas[this.y][this.x++] = [c, c === ' ' ? '' : this.estilo[38], this.estilo[48], c === ' ' || c === '▀' ? '' : this.estilo.forte].join('|'); }
    }
    return true;
  }
}

function monta(L = 100, A = 30, op = {}) {
  const salvos = [];
  const t = new Tui({ lista: [astra, outro], modelo: astra, auto: false, salva: (c) => salvos.push(c), ...op });
  t.salvos = salvos;
  t.terminal = new Terminal(L, A);
  t.tela = new Tela(t.terminal);
  t.tela.entra();
  t.sessao = { id: 's', turnos: [], edicoes: async () => [], historico: [], registro: { vezes: 0 }, gasto: { entrada: 0, cache: 0 }, limiteDe: () => 900 };
  const desenha = t.tela.desenha.bind(t.tela);
  t.tela.desenha = (l, ...r) => { t.quadro = l.map(stripVTControlCharacters); assert.equal(l.length, A); t.quadro.forEach((x) => assert.equal(largura(x), L, x)); desenha(l, ...r); };
  t.ve = () => { t.desenha(); return t.quadro.join('\n'); };
  t.trabalha1 = () => { t.controle = new AbortController(); t.inicio = Date.now(); t.jogo.comeca(); };
  return t;
}

test('/models: Tab vira a chave sem sair do menu, Enter aplica os dois, Esc não muda nada', async () => {
  const t = monta();
  await t.comando('/models');
  assert.match(t.ve(), /Modelo +\n +Game Dev desligado · feito para este modelo[\s\S]*Esc não muda nada/);
  t.evento({ tecla: 'tab' });
  assert.match(t.ve(), /Game Dev ligado · esforço xhigh · feito para este modelo/);
  t.evento({ tecla: 'esc' });
  assert.deepEqual([t.menu, t.especial, t.salvos], [null, null, []]);
  await t.comando('/model');
  assert.match(t.ve(), /Game Dev desligado/);
  const y = t.quadro.findIndex((l) => l.includes('Game Dev desligado'));
  t.evento({ mouse: 'aperta', x: 5, y }); t.evento({ mouse: 'solta', x: 5, y }); // o clique também vira
  assert.match(t.ve(), /Game Dev ligado/);
  t.evento({ tecla: 'baixo' });
  assert.match(t.ve(), /esforço high · funciona com este, afinado para GPT-6\.3 Astra, Claude 5\.6/);
  t.evento({ tecla: 'enter' }); await pisca();
  assert.deepEqual([t.modelo.slug, t.especial, t.esforcoAgora, t.esforco, t.salvos.at(-1)], ['gpt-6-luna', 'game', 'high', undefined, { especial: 'game' }]);
  assert.match(t.blocos.at(-1).texto, /^Game Dev ligado: gpt-6-luna, esforço high\. Gasta mais cota, e o agente joga o jogo para testar\. Funciona com este modelo, mas foi afinado/);
  assert.match(t.ve(), /GAME DEV[\s\S]*gpt-6-luna high/);
  await t.comando('/model gpt-6.3-astra'); // direto, sem menu: a chave fica como estava
  assert.deepEqual([t.modelo.slug, t.especial, t.esforcoAgora], ['gpt-6.3-astra', 'game', 'xhigh']);
});

test('a chave com a lista comprida, sem resultado no filtro e em janela mínima', async () => {
  const lista = [astra, outro, ...Array.from({ length: 300 }, (_, i) => ({ slug: `autor/modelo-${i}`, esforcos: [], contexto: 1000 })), { slug: 'openai/gpt-6.3-astra', esforcos: ['high'], contexto: 1000 }];
  for (const [L, A] of [[100, 30], [45, 14], [24, 10], [20, 8]]) {
    const t = monta(L, A, { lista });
    await t.comando('/model');
    for (const q of 'zzz') t.evento({ texto: q });
    t.evento({ tecla: 'tab' });
    assert.ok(t.menu.interruptor.ligado);
    t.ve();
    for (let i = 0; i < 3; i++) t.evento({ tecla: 'volta' });
    for (const q of 'openai') t.evento({ texto: q });
    if (L > 24) assert.match(t.ve(), /openai\/gpt-6\.3-astra/); else t.ve();
    if (L === 100) assert.match(t.quadro.join('\n'), /Game Dev ligado · esforço high · feito para este modelo/);
  }
});

test('/game liga e desliga; no meio de um pedido vale no próximo, e diz isso', async () => {
  const t = monta();
  await t.comando('/game');
  assert.equal(t.especial, 'game');
  t.controle = new AbortController();
  await t.comando('/game off');
  assert.equal(t.especial, null);
  assert.match(t.blocos.at(-1).texto, /^Game Dev desligado: esforço medium\. Vale a partir do próximo pedido\.$/);
  await t.comando('/game talvez');
  assert.match(t.blocos.at(-1).texto, /\/game on ou \/game off/);
  t.esforco = 'low';
  await t.comando('/game on');
  assert.match(t.blocos.at(-1).texto, /esforço low, que você fixou/);
  assert.equal(t.opcoes().esforco, 'low');
});

test('o esforço que vale aparece em todo lugar e vai no pedido; o que você fixou e o automático mandam', async () => {
  const t = monta(120, 30, { especial: 'game', planejar: { modelo: outro, esforco: 'low' } });
  t.controle = new AbortController();
  let o = t.opcoes();
  assert.deepEqual([o.especial, o.esforco, o.planejar], ['game', 'xhigh', { modelo: outro, esforco: 'low' }]);
  assert.match(t.ve(), /gpt-6\.3-astra xhigh/);
  t.planejando = true; assert.match(t.ve(), /gpt-6-luna low/); t.planejando = false;
  await t.comando('/effort');
  assert.match(t.ve(), /▸ padrão do Game Dev \(xhigh\) +o que o modo usa/);
  t.menu = null;
  await t.comando('/status');
  assert.match(t.blocos.at(-1).texto, /esforço xhigh[\s\S]*\*\*Modo\*\* Game Dev/);
  t.escolher = { esforco: true }; o = t.opcoes();
  assert.equal(o.esforco, undefined);
  t.escolher = {}; t.especial = null;
  assert.deepEqual([t.opcoes().especial, t.opcoes().esforco], [null, undefined]);
  assert.equal(monta(100, 30, { especial: 'outro' }).especial, null);
});

test('--game numa execução não vira o de sempre porque você trocou outra coisa', async () => {
  const t = monta(100, 30, { especial: 'game' });
  await t.comando('/panel'); await t.comando('/theme dark'); await t.comando('/model gpt-6-luna');
  assert.ok(t.salvos.length >= 3 && t.salvos.every((s) => !('especial' in s)));
  await t.comando('/model'); t.evento({ tecla: 'enter' }); await pisca();
  assert.ok(t.salvos.every((s) => !('especial' in s)));
});

test('a abertura não esconde o que vem depois: qualquer tecla a pula, e continua valendo', async () => {
  mock.timers.enable({ apis: ['Date', 'setTimeout'], now: 1e6 });
  const t = monta();
  await t.comando('/game on');
  mock.timers.setTime(1e6 + 900);
  assert.equal(t.ve().split('gpt-6.3-astra xhigh').length, 3); // no letreiro e no rodapé
  assert.ok(t.letreiro);
  t.evento({ texto: 'faça' });
  assert.deepEqual([t.letreiro, t.editor.texto], [null, 'faça']);
  await t.comando('/game off'); t.ve(); mock.timers.setTime(1e6 + 900 + J.FECHAMENTO + 1); t.ve();
  assert.equal(t.letreiro, null);
  const quieto = monta(); quieto.jogo.parada = true;
  await quieto.comando('/game on');
  assert.equal(quieto.letreiro, undefined);
});

test('faixa: os remendos dão a mesma tela que um desenho inteiro, e parada não escreve nada', () => {
  mock.timers.enable({ apis: ['Date', 'setTimeout'], now: 1e6 });
  const t = monta(100, 30, { especial: 'game' });
  t.poe('texto', 'uma resposta');
  t.trabalha1();
  const ch = { name: 'edit_file', call_id: '1' };
  t.desenha();
  assert.equal(t.ondeFaixa.n, 4);
  t.ui.ferramenta('editar a.js\n- a\n+ b', false, ch); t.ui.resultado('edit_file', 'ok', ch);
  const sh = { name: 'shell', call_id: '2' };
  t.ui.ferramenta('$ npm test', false, sh); t.ui.resultado('shell', 'x\n[exit code 1]', sh);
  assert.deepEqual(t.jogo.estado.conta, { edicao: 1, passou: 0, falhou: 1 });
  for (let i = 0; i < 80; i++) mock.timers.tick(50);
  const { y } = t.ondeFaixa;
  const vista = JSON.stringify(t.terminal.celas.slice(y, y + 4));
  t.terminal.celas = t.terminal.celas.map((l) => l.map(() => ''));
  t.tela.limpa(); t.desenha();
  assert.equal(JSON.stringify(t.terminal.celas.slice(y, y + 4)), vista);
  t.jogo.comeca(); mock.timers.tick(50); mock.timers.tick(50); // outro pedido, antes de a tela ser refeita
  assert.ok(t.jogo.faixa);
  t.controle = null; t.jogo.termina(true, [{ tom: 'erro' }]); t.pede();
  for (let i = 0; i < 80; i++) mock.timers.tick(50);
  let escritas = 0;
  t.terminal.write = () => { escritas++; return true; };
  mock.timers.tick(60_000);
  assert.equal(escritas, 0);
  t.evento({ texto: 'o' }); t.desenha();
  assert.deepEqual([t.ondeFaixa, t.editor.texto], [null, 'o']);
});

test('a faixa cede o lugar: menu aberto em janela média, outra aba, diff, janela baixa; e não muda de tamanho com o mouse apertado', async () => {
  const t = monta(100, 24, { especial: 'game' });
  for (let i = 0; i < 30; i++) t.poe('texto', `linha ${i}`);
  t.trabalha1();
  t.ve(); assert.equal(t.ondeFaixa.n, 3);
  t.evento({ mouse: 'aperta', x: 4, y: 5 }); t.evento({ mouse: 'arrasta', x: 9, y: 7 });
  const antes = t.ve().split('\n')[6];
  t.jogo.termina(true); t.jogo.para();
  assert.equal(t.ve().split('\n')[6], antes);
  t.copia = () => {}; t.evento({ mouse: 'solta', x: 9, y: 7 });
  t.ve(); assert.equal(t.ondeFaixa, null);
  t.jogo.comeca(); t.ve(); assert.ok(t.ondeFaixa);
  t.menu = { titulo: 'x', cor: '', itens: Array.from({ length: 10 }, (_, i) => ({ rotulo: `${i}` })), i: 0 }; t.ve();
  assert.equal(t.ondeFaixa, null); // o corredor continua na linha de atividade
  t.menu = null; t.aba = 'tarefas'; t.ve(); assert.equal(t.ondeFaixa, null);
  t.aba = 'conversa'; t.ve(); assert.ok(t.ondeFaixa);
  t.visor = { path: 'a', topo: 0, linhas: [] }; t.desenha(); assert.equal(t.ondeFaixa, null);
  for (const [L, A] of [[100, 16], [43, 30], [24, 8]]) { const p = monta(L, A, { especial: 'game' }); p.trabalha1(); p.ve(); assert.equal(p.ondeFaixa, null); }
});

test('pergunta esperando você: o corredor para; o time corre junto', () => {
  const t = monta(120, 40, { especial: 'game' });
  t.trabalha1();
  t.equipe = { agentes: [{ nome: 'a', estado: 'trabalhando' }, { nome: 'b', estado: 'pronto' }] };
  t.ve();
  assert.equal(t.jogo.estado.time.length, 1);
  const ch = { name: 'play_game', call_id: '9' };
  t.ui.ferramenta('jogar', false, ch); t.ve();
  assert.equal(t.jogo.estado.joga.ate, Infinity);
  t.ui.resultado('play_game', 'ok', ch);
  t.ui.aprova(t.controle.signal, false, ch).catch(() => {}); t.ve();
  assert.equal(t.jogo.estado.paradas.at(-1).ate, Infinity);
  assert.notEqual(t.jogo.estado.joga.ate, Infinity);
  t.menu.escolhe({ valor: 'sim' }); t.ve();
  assert.notEqual(t.jogo.estado.paradas.at(-1).ate, Infinity);
});
