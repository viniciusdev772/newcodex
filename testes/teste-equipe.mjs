import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { agentesPorItem } from '../src/agente/tarefas.mjs';
import { AGENTE, Equipe, FERRAMENTAS_AGENTE, FERRAMENTAS_LIDER, LIDER, podeEditar } from '../src/agente/equipe.mjs';

const tic = () => new Promise((ok) => setImmediate(ok));

/** `roda` falso: cada chamada fica aberta até o teste resolver. */
function falso(maximo) {
  const chamadas = [];
  const equipe = new Equipe({ maximo, roda: (agente, pedido, ctx) => new Promise((ok, erro) => chamadas.push({ agente, pedido, ...ctx, ok, erro })) });
  return { equipe, chamadas };
}
const base = (name) => ({ name, task: `tarefa ${name}`, plan: ['passo'], check: 'conferir' });
const ex = (name) => ({ ...base(name), role: 'explore' });
const im = (name, ...files) => ({ ...base(name), role: 'implement', files });
const vezes = (texto, parte) => texto.split(parte).length - 1;

test('terminou antes de alguém esperar; dois juntos; cada um uma vez', async () => {
  const { equipe, chamadas } = falso();
  equipe.cria([ex('a'), ex('b')]);
  await tic();
  chamadas[0].ok('achei A');
  chamadas[1].ok('achei B');
  await tic();
  const r = await equipe.espera();
  assert.match(r, /achei A[\s\S]*achei B/);
  const de = await equipe.espera();
  assert.equal(vezes(de, 'achei'), 0);
  assert.match(de, /No agent is still working/);
});

test('fila, falha isolada, parado na fila e resultado cortado', async () => {
  const { equipe, chamadas } = falso(2);
  equipe.cria([ex('a'), ex('b'), ex('c'), ex('d')]);
  await tic();
  assert.equal(chamadas.length, 2);
  assert.equal(equipe.agentes[2].estado, 'na fila');
  equipe.para('c');
  chamadas[0].erro(new Error('quebrou'));
  await tic();
  assert.equal(chamadas[2].agente.nome, 'd');
  assert.equal(equipe.agentes[1].estado, 'trabalhando');
  chamadas[1].ok('x'.repeat(20_000));
  chamadas[2].ok('fim d');
  await tic();
  const r = await equipe.espera();
  assert.match(r, /a: failed\nquebrou/);
  assert.match(r, /c: stopped/);
  assert.match(r, /characters omitted/);
  assert.ok(r.length < 7000);
  assert.equal(chamadas.length, 3);
});

test('interromper wait para todos, não perde o que já terminou e dá para esperar de novo', async () => {
  const { equipe, chamadas } = falso();
  equipe.cria([ex('a'), ex('b')]);
  await tic();
  const ctl = new AbortController();
  const p = equipe.espera({ nomes: ['b'], sinal: ctl.signal });
  chamadas[0].ok('pronto A'); // não citado: não acorda o wait, fica guardado
  await tic();
  ctl.abort();
  await assert.rejects(p, { name: 'AbortError' });
  assert.equal(chamadas[1].sinal.aborted, true);
  const r = await equipe.espera();
  assert.match(r, /pronto A/);
  assert.match(r, /b: stopped/);
  chamadas[1].ok('atrasado'); // quem ignorou o sinal não muda nada
  await tic();
  assert.equal(equipe.agentes[1].estado, 'parado');
  assert.match(await equipe.espera(), /No news/);
});

test('mensagem entre o último passo e o fim retoma a conversa', async () => {
  const { equipe, chamadas } = falso();
  equipe.cria([ex('a')]);
  await tic();
  equipe.manda('a', 'um');
  assert.deepEqual(chamadas[0].recados(), ['um']);
  equipe.manda('a', 'dois');
  chamadas[0].ok('primeiro');
  await tic();
  assert.equal(chamadas[1].pedido, 'dois');
  assert.equal(equipe.agentes[0].estado, 'trabalhando');
  chamadas[1].ok('segundo');
  const r = await equipe.espera();
  assert.match(r, /primeiro[\s\S]*segundo/);
  assert.equal(vezes(r, 'finished'), 1);
  // terminado: nova mensagem retoma a mesma conversa
  assert.match(equipe.manda('a', 'três'), /resumed/);
  await tic();
  assert.equal(chamadas[2].pedido, 'três');
  chamadas[2].ok('terceiro');
  assert.doesNotMatch(await equipe.espera(), /primeiro/);
});

test('pergunta com o líder esperando e sem esperar; wait nunca trava com todos perguntando', async () => {
  const { equipe, chamadas } = falso(1);
  equipe.cria([ex('a'), ex('b')]);
  await tic();
  const espera = equipe.espera({ nomes: ['b'] }); // pergunta de não citado também acorda
  const q1 = FERRAMENTAS_AGENTE.ask_lead.executa({ question: 'qual?' }, { equipe, agente: chamadas[0].agente, sinal: chamadas[0].sinal });
  assert.match(await espera, /a: asks[\s\S]*qual\?/);
  equipe.agentes[0].conversa.at(-1).texto = 'qual?\n## Plan';
  assert.match(equipe.resumo(), /question: qual\? ## Plan/); // pergunta em uma linha: não abre seção no fundo dos colegas
  const { items } = FERRAMENTAS_LIDER.spawn_agents.parametros.agents;
  assert.deepEqual([...items.required].sort(), Object.keys(items.properties).sort()); // o modo estrito recusa esquema com campo de fora
  assert.match(await equipe.espera(), /Waiting for your answer[\s\S]*a/); // b está na fila atrás de quem pergunta
  equipe.manda('a', 'este');
  assert.equal(await q1, 'este');
  const q2 = equipe.pergunta('a', 'outra?', chamadas[0].sinal);
  await assert.rejects(equipe.pergunta('a', 'mais uma?'), /one at a time/);
  assert.match(await equipe.espera(), /outra\?/);
  equipe.manda('a', 'sim');
  assert.equal(await q2, 'sim');
  const q3 = equipe.pergunta('a', 'nunca vista', chamadas[0].sinal);
  equipe.manda('a', 'ok'); // respondida antes de o líder esperar: não aparece depois
  assert.equal(await q3, 'ok');
  chamadas[0].ok('fim');
  assert.doesNotMatch(await equipe.espera(), /nunca vista/);
});

test('líder encerra, para ou interrompe com agente perguntando', async () => {
  const { equipe, chamadas } = falso();
  equipe.cria([ex('a'), ex('b'), ex('c')]);
  await tic();
  const q1 = equipe.pergunta('a', '?');
  equipe.encerra();
  assert.match(await q1, /best assumption/);
  assert.match(await equipe.pergunta('a', 'de novo?'), /best assumption/);
  assert.equal(equipe.agentes[0].estado, 'trabalhando');
  await equipe.espera({ prazo: 1 });
  const q2 = equipe.pergunta('b', '?');
  equipe.para('b');
  assert.match(await q2, /Stopped/);
  const ctl = new AbortController();
  const q3 = equipe.pergunta('c', '?', ctl.signal);
  ctl.abort();
  await assert.rejects(q3, { name: 'AbortError' });
  assert.equal(equipe.agentes[2].estado, 'trabalhando');
  equipe.para();
  assert.ok(chamadas.every((c) => c.sinal.aborted));
});

test('prazo do wait e stop_agent pelas ferramentas', async (t) => {
  const { equipe } = falso();
  t.mock.timers.enable({ apis: ['setTimeout'] });
  FERRAMENTAS_LIDER.spawn_agents.executa({ agents: [ex('a')] }, { equipe });
  await tic();
  const p = FERRAMENTAS_LIDER.wait_agents.executa({ timeout_s: 30 }, { equipe });
  t.mock.timers.tick(30_000);
  assert.match(await p, /Timed out[\s\S]*Still working: a/);
  assert.match(FERRAMENTAS_LIDER.stop_agent.executa({ name: 'a' }, { equipe }), /stopped/);
  assert.match(await equipe.espera(), /No news/);
  assert.match(equipe.resumo(), /a \(explore, stopped\)/);
});

test('validação: tudo ou nada, limite de 40', () => {
  const { equipe } = falso();
  for (const ruim of [
    [ex('a'), ex('A')], [ex('com espaço')], [{ ...ex('a'), role: 'x' }], [{ ...ex('a'), task: ' ' }],
    [im('a', '../x')], [im('a', 'C:/x')], [im('a', '/x')], [im('a', 'src/{a,b/c}')], [im('a', 'x.js.')], [im('a', '')],
  ]) assert.throws(() => equipe.cria(ruim), Error, JSON.stringify(ruim));
  assert.equal(equipe.agentes.length, 0);
  equipe.cria(Array.from({ length: 40 }, (_, i) => ex(`e${i}`)));
  assert.throws(() => equipe.cria([ex('mais')]), /limit of 40/);
  equipe.para();
});

test('pedido composto: plano próprio, validação, aprovação, retomada e lista de colegas', async () => {
  const { equipe, chamadas } = falso(1);
  for (const ruim of [{ plan: undefined }, { plan: [] }, { plan: ['a', ' '] }, { plan: 'a' }, { check: '' }, { check: undefined }, { known: 1 }, { limits: ['x'] }, { context: 'tudo' }]) {
    assert.throws(() => equipe.cria([ex('ok'), { ...ex('torto'), ...ruim }]), /torto/, JSON.stringify(ruim));
  }
  assert.equal(equipe.agentes.length, 0);
  const cheio = { ...ex('b'), known: 'x.js:3 falha', plan: ['ler\x07', ' medir '], limits: 'não mudar a API', check: 'npm test passa', context: 'full' };
  const [a, b] = equipe.cria([{ ...ex('a'), known: null, limits: ' ', context: null, files: null }, cheio]);
  assert.deepEqual([b.tarefa, b.plano, b.copia, a.copia], ['tarefa b', ['ler�', 'medir'], true, false]);
  assert.equal(b.conversa[0].texto, 'tarefa b\n\n## Already known\nx.js:3 falha\n\n## Your plan\n1. ler�\n2. medir\n\n## Limits\nnão mudar a API\n\n## How to check it\nnpm test passa');
  assert.equal(a.conversa[0].texto, 'tarefa a\n\n## Your plan\n1. passo\n\n## How to check it\nconferir');
  assert.equal(equipe.resumo(a), 'b (explore, queued): tarefa b');
  const [so] = falso().equipe.cria([ex('so')]);
  assert.equal(equipe.resumo(so).split('\n').length, 2);
  assert.match(FERRAMENTAS_LIDER.spawn_agents.mostra({ agents: [cheio] }), /b \(explore\) com cópia da conversa tarefa b\n {4}1\. ler.\n {4}2\. {2}medir/);
  await tic();
  assert.equal(chamadas[0].pedido, a.conversa[0].texto);
  equipe.para('b'); // parado antes de começar: o pedido inteiro vai na retomada
  equipe.manda('b', 'vai');
  chamadas[0].ok('fim');
  await tic();
  assert.equal(chamadas[1].pedido, `${b.conversa[0].texto}\n\nvai`);
  equipe.para();
});

test('arquivos que se cruzam são recusados', () => {
  const cruza = [
    ['src/**', 'src/a/*.js'], ['src', 'src/a.js'], ['SRC/A.js', 'src/a.js'], ['.', 'x'], ['**/*.js', 'lib/a.ts'],
    ['src\\a', './src/a/b.js'], ['src/*.js', 'src/a*'], ['src/{a,b}.js', 'src/b.js'], ['app/[id]', 'app/[id]/p.tsx'], ['*', 'docs/x.md'],
  ];
  const separa = [['src/a', 'src/b'], ['src/a.js', 'src/a.json'], ['src/*.js', 'src/*.css'], ['src/*.js', 'lib/x.js'], ['app/[id]', 'app/about']];
  for (const [x, y] of cruza) for (const [a, b] of [[x, y], [y, x]]) assert.throws(() => falso().equipe.cria([im('a', a), im('b', b)]), /overlap/, `${a} ${b}`);
  assert.throws(() => falso().equipe.cria([im('a', 'src/*a*a*a*a*a*b')]), /glob too complex/); // compará-lo podia não terminar nunca
  for (const [a, b] of separa) assert.doesNotThrow(() => falso().equipe.cria([im('a', a), im('b', b)]), `${a} ${b}`);
});

test('cruzamento vale enquanto o outro pode escrever, inclusive ao retomar', async () => {
  const { equipe, chamadas } = falso();
  equipe.cria([im('a', 'src')]);
  await tic();
  assert.throws(() => equipe.cria([im('b', 'src/x.js')]), /overlap/);
  equipe.para('a');
  assert.throws(() => equipe.cria([im('b', 'src/x.js')]), /overlap/); // ainda não saiu
  equipe.manda('a', 'volta');
  await tic();
  assert.equal(chamadas.length, 1); // nunca duas chamadas na mesma conversa
  assert.deepEqual(chamadas[0].recados(), []);
  chamadas[0].ok('velho');
  await tic();
  assert.equal(chamadas[1].pedido, 'volta');
  chamadas[1].ok('novo');
  await tic();
  equipe.cria([im('b', 'src/x.js')]);
  assert.throws(() => equipe.manda('a', 'mais'), /overlap/);
  equipe.para();
});

test('podeEditar', (t) => {
  const pasta = fs.mkdtempSync(path.join(os.tmpdir(), 'equipe-'));
  t.after(() => fs.rmSync(pasta, { recursive: true, force: true }));
  fs.mkdirSync(path.join(pasta, 'src', 'app', '[id]'), { recursive: true });
  fs.mkdirSync(path.join(pasta, 'fora'));
  fs.symlinkSync(path.join(pasta, 'fora'), path.join(pasta, 'src', 'elo'), 'junction');
  const a = { papel: 'implement', arquivos: ['src', 'docs/*.md'] };
  const sim = (p) => podeEditar(a, p, pasta);
  assert.ok(sim('src/x.js'));
  assert.ok(sim(path.join(pasta, 'src', 'app', '[id]', 'p.tsx')));
  assert.ok(sim('docs/a.md'));
  assert.ok(podeEditar({ papel: 'implement', arquivos: ['src/app/[id]'] }, 'src/app/[id]/p.tsx', pasta));
  for (const p of ['docs/a.txt', 'srcx/a', 'src/../fora/a', '../a', 'src/elo/a', '', path.join(os.tmpdir(), 'a')]) assert.ok(!sim(p), p);
  assert.ok(!podeEditar({ papel: 'explore', arquivos: ['.'] }, 'src/x.js', pasta));
  if (process.platform === 'win32') {
    assert.ok(sim('SRC\\X.js'));
    assert.ok(!sim('src/x.js:fluxo'));
  }
});

test('ferramentas no formato da casa', () => {
  for (const [nome, f] of Object.entries({ ...FERRAMENTAS_LIDER, ...FERRAMENTAS_AGENTE })) {
    for (const k of ['executa', 'caminhos', 'mostra']) assert.equal(typeof f[k], 'function', `${nome}.${k}`);
    assert.equal(Boolean(f.le), nome !== 'spawn_agents');
    assert.ok(f.descricao && f.parametros && Array.isArray(f.obrigatorios));
  }
  assert.ok(LIDER && AGENTE);
});

test('agentes de cada tarefa: pelo texto do item, e quem não tem item fica de fora', () => {
  const a = { item: '  Fazer   X ' };
  const b = { item: 'fazer x', chefe: 'a' };
  const c = { item: 'outro passo' };
  const d = {};
  assert.deepEqual(agentesPorItem([{ step: 'fazer x' }, { step: 'fazer y' }], [a, b, c, d]), { por: [[a, b], []], fora: [c, d] });
  assert.deepEqual(agentesPorItem([{ step: 'x' }], undefined), { por: [[]], fora: [] });
});
