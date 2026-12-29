// A hora de cada mensagem: gravada na conversa, mostrada só a quem ligou /timestamps, e nunca enviada ao modelo.
import assert from 'node:assert/strict';
import { after, afterEach, test } from 'node:test';
import { stripVTControlCharacters } from 'node:util';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';

const raiz = fs.realpathSync(fs.mkdtempSync(path.join(os.tmpdir(), 'newcodex-horas-')));
process.env.USERPROFILE = process.env.HOME = path.join(raiz, 'casa');
fs.mkdirSync(path.join(raiz, 'casa')); fs.mkdirSync(path.join(raiz, 'p'));
const daqui = process.cwd();
process.chdir(path.join(raiz, 'p'));
after(() => { process.chdir(daqui); fs.rmSync(raiz, { recursive: true, force: true, maxRetries: 10, retryDelay: 300 }); });
globalThis.WebSocket = undefined;
const { PASTA, gravaJson } = await import('../src/provedores/auth.mjs');
const { Sessao } = await import('../src/agente/agente.mjs');
const { carimba, comHoras, dia, hora, lugares } = await import('../src/agente/horas.mjs');
const { transcreve } = await import('../src/agente/compacta.mjs');
const { paraLa } = await import('../src/provedores/openrouter.mjs');
const { usaIdioma } = await import('../src/idioma.mjs');
const { monta, comHora } = await import('../src/tela/blocos.mjs');
const { larguraLinha } = await import('../src/tela/texto.mjs');
const { Tui } = await import('../src/tela/tui.mjs');
assert.ok(PASTA.startsWith(raiz), 'o teste não pode tocar no login real');
gravaJson(path.join(PASTA, 'auth.json'), { client_id: 'c', access_token: 'a', refresh_token: 'r', expira: Date.now() + 3.6e6 });
gravaJson(path.join(PASTA, 'openrouter.json'), { key: 'k' });
afterEach(() => usaIdioma('pt'));

const as = (...x) => new Date(...x).getTime(); // hora local
const m = (role, text, em) => ({ type: 'message', role, content: role === 'user' ? text : [{ type: 'output_text', text }], ...(em && { em }) });
const feito = (item) => ({ type: 'response.output_item.done', item });
function servidor(...passos) {
  const pedidos = [];
  globalThis.fetch = async (_, o) => {
    pedidos.push(o.body);
    return new Response([...(passos[pedidos.length - 1] ?? [feito(m('assistant', 'fim'))]), { type: 'response.completed', response: { model: 'm', usage: {} } }].map((e) => `data: ${JSON.stringify(e)}\n\n`).join(''));
  };
  return pedidos;
}
const mudo = { mensagem() {}, texto() {}, raciocinio() {}, aviso() {}, ferramenta() {}, resultado() {}, uso() {}, aprova: async () => 'sim' };

test('fica na conversa gravada, e nenhum dos dois provedores a recebe', async () => {
  const antes = Date.now();
  const s = new Sessao();
  for (const slug of ['m', 'autor/m']) {
    const pedidos = servidor();
    const o = { modelo: { slug }, ui: mudo, auto: () => true, sinal: new AbortController().signal };
    await s.turno('um', o);
    await s.turno('dois', o);
    assert.equal(pedidos.length, 2);
    for (const p of pedidos) { assert.ok(p.includes('dois') || p.includes('um')); assert.ok(!p.includes('"em":'), slug); }
  }
  const linhas = fs.readFileSync(s.arquivo, 'utf8').trim().split('\n').slice(1).map((l) => JSON.parse(l));
  for (const i of linhas) assert.equal(i.em >= antes && i.em <= Date.now(), i.role === 'user' || i.role === 'assistant');
  const r = Sessao.abre(s.id, {});
  assert.deepEqual(r.historico.map((i) => i.em), linhas.map((i) => i.em)); // retomar não muda a hora
  assert.ok(!JSON.stringify(paraLa([{ ...m('user', 'x', 5), de: 'q' }], { slug: 'q' })).includes('"em"'));
  s.fecha(); r.fecha();
});

test('carimba o próprio item, uma vez, e só mensagens', () => {
  const [a, b, c] = [m('user', 'a'), m('assistant', 'b', 5), { type: 'message', role: 'developer', content: 'c' }];
  carimba([a, b, c], 9);
  assert.deepEqual([a.em, b.em, c.em], [9, 5, undefined]);
});

test('a hora sai no formato do idioma', () => {
  const t = as(2026, 11, 29, 14, 3);
  assert.equal(hora(t), '14:03');
  assert.match(dia(t), /29\/12\/2026/);
  usaIdioma('en');
  assert.match(hora(t), /02:03\sPM/);
  assert.match(dia(t), /12\/29\/2026/);
});

test('exportar: a hora no título de cada mensagem, sem confundir um título escrito dentro dela', () => {
  const h = [m('user', 'olha:\n\n## USER\nfalso', as(2026, 0, 2, 9, 5)), { type: 'function_call', name: 'shell', call_id: 'c', arguments: '{}' }, m('assistant', 'sem hora'), m('assistant', 'fim', as(2026, 0, 3, 10, 6))];
  const t = comHoras(transcreve(h), lugares(h));
  assert.match(t, /^## USER · 02\/01\/2026, 09:05\nolha:\n\n## USER\nfalso/);
  assert.match(t, /## ASSISTANT\nsem hora\n\n## ASSISTANT · 03\/01\/2026, 10:06\nfim$/);
  assert.equal(comHoras('x', null), 'x');
  assert.equal(comHoras('outra coisa\nx', [[0, 5]]), 'outra coisa\nx'); // não casa com o texto: fica como está
});

const linha = (l) => l.map(([t]) => t).join('');
test('à direita, sem empurrar o texto nem entrar no que se copia', () => {
  const curto = comHora(monta, { tipo: 'usuario', texto: 'oi' }, 60, '14:03');
  assert.equal(larguraLinha(curto[0]), 60);
  assert.match(linha(curto[0]), /^▌ oi +14:03$/);
  assert.equal(curto[0].ate, 4);
  const longo = comHora(monta, { tipo: 'usuario', texto: 'palavra '.repeat(30).trim() }, 60, '14:03');
  assert.match(linha(longo[0]), /palavra +14:03$/);
  assert.ok(longo.every((l) => larguraLinha(l) <= 60));
  assert.equal(longo.map((l) => linha(l).replace('▌ ', '').replace(/ +14:03$/, '').trim()).join(' '), 'palavra '.repeat(30).trim());
  const cheia = comHora(monta, { tipo: 'texto', texto: 'x'.repeat(58) }, 60, '14:03');
  assert.deepEqual([cheia.length, cheia.at(-1).ate, larguraLinha(cheia.at(-1))], [2, 0, 60]);
});

function tela(colunas, extra = {}) {
  const guardou = [];
  const t = new Tui({ lista: [], modelo: { slug: 'm', esforcos: [] }, auto: false, salva: (x) => guardou.push(x), sugerir: false, ...extra });
  let quadro = [];
  t.tela = { colunas, linhas: 40, limpa() {}, desenha: (q) => { quadro = q.map((l) => stripVTControlCharacters(l)); } };
  t.listaArquivos = () => {};
  return { t, guardou, ve: () => { t.desenha(); return quadro.join('\n'); } };
}

test('na conversa retomada: desligada não muda nada; ligada, mostra as horas de verdade e a data onde o dia muda', async () => {
  const s = new Sessao();
  s.guarda(m('user', 'antigo'), m('assistant', 'sem hora gravada'));
  for (const i of s.historico) delete i.em;
  s.guarda(m('user', 'primeiro', as(2026, 0, 2, 9, 5)), m('assistant', 'vou ver', as(2026, 0, 2, 9, 6)), { type: 'function_call', name: 'list_dir', call_id: 'c', arguments: '{}' }, { type: 'function_call_output', call_id: 'c', output: 'x' },
    m('assistant', 'resposta um', as(2026, 0, 2, 9, 7)), m('user', 'segundo', as(2026, 0, 3, 10, 8)), m('assistant', 'resposta dois', as(2026, 0, 3, 10, 9)));
  const linhas = fs.readFileSync(s.arquivo, 'utf8').split('\n').map((l) => (l.includes('antigo') || l.includes('sem hora gravada') ? l.replace(/,"em":\d+/, '') : l));
  fs.writeFileSync(s.arquivo, linhas.join('\n'));
  s.fecha();
  const { t, guardou, ve } = tela(90);
  t.retoma(s.id);
  assert.doesNotMatch(ve(), /\d\d:\d\d/); // o padrão é a tela limpa
  await t.comando('/timestamps on');
  assert.deepEqual(guardou.at(-1), { horas: true });
  const q = ve();
  assert.match(q, /── .*02\/01\/2026 ─+[\s\S]*primeiro +09:05[\s\S]*vou ver *[│ ]*\n[\s\S]*resposta um +09:07[\s\S]*── .*03\/01\/2026 ─+[\s\S]*segundo +10:08[\s\S]*resposta dois +10:09/);
  assert.equal(q.match(/──/g).length > 0 && q.match(/\d\d:\d\d/g).length, 4);
  assert.match(q, /antigo *[│ ]*\n/);
  t.tela.colunas = 50;
  assert.doesNotMatch(ve(), /\d\d:\d\d|2026/); // estreita: como se estivesse desligada
  t.tela.colunas = 90;
  // selecionar a linha inteira copia só o texto
  ve();
  const y = t.mapa.findIndex((l) => l?.texto.includes('resposta dois'));
  t.selecao = { de: { x: 0, y }, ate: { x: 89, y } };
  assert.equal(t.textoSelecionado(), 'resposta dois');
  t.selecao = null;
  await t.comando('/timestamps off');
  assert.doesNotMatch(ve(), /\d\d:\d\d/);
  await t.comando('/export');
  const arq = fs.readdirSync('.').find((f) => f.startsWith('conversa-'));
  assert.match(fs.readFileSync(arq, 'utf8'), /^## USER\nantigo[\s\S]*## USER · 02\/01\/2026, 09:05\nprimeiro/);
  t.sessao.fecha();
});

test('no fim de um pedido, a resposta ganha a hora; o que foi compactado também sai com ela no /export', async () => {
  servidor([feito(m('assistant', 'pronto'))], [feito({ type: 'compaction', encrypted_content: 'x' })]);
  const { t, ve } = tela(90, { horas: true });
  t.troca(new Sessao());
  const pedido = t.envia('faça');
  t.poe('texto', 'pronto'); // o servidor falso não manda o texto aos pedaços
  await pedido;
  assert.match(ve(), /faça +\d\d:\d\d[\s\S]*pronto +\d\d:\d\d/);
  await t.compacta('');
  const transcricao = t.sessao.arquivo.replace('.jsonl', '.antes-1');
  assert.match(fs.readFileSync(`${transcricao}.md`, 'utf8'), /## USER\nfaça/); // a que o modelo lê não tem hora
  for (const f of fs.readdirSync('.')) fs.rmSync(f);
  await t.comando('/export');
  assert.match(fs.readFileSync(fs.readdirSync('.')[0], 'utf8'), /^## USER · \d\d\/\d\d\/\d{4}, \d\d:\d\d\nfaça/);
  t.sessao.fecha();
});

test('/add-dir na tela: acrescenta, mostra no topo e no /status, e tira pelo menu', async () => {
  const api = path.join(raiz, 'api');
  fs.mkdirSync(api);
  const { t, ve } = tela(120);
  t.troca(new Sessao());
  await t.comando('/add-dir ../api');
  assert.equal(t.sessao.pastas[0].pasta, api);
  assert.match(ve().split('\n')[0], / \+1/);
  await t.comando('/add-dir ../nada').catch((e) => assert.match(e.message, /Não achei/));
  await t.comando('/status');
  assert.ok(t.blocos.at(-1).texto.includes(`**Pastas acrescentadas** ${api}`));
  await t.comando('/add-dir');
  assert.deepEqual(t.menu.itens.map((i) => i.rotulo), [api]);
  await t.menu.escolhe(t.menu.itens[0]);
  assert.deepEqual(t.sessao.pastas, []);
  t.sessao.fecha();
  // retomada em que a pasta já leva a outro lugar: nada entra sem você dizer que sim
  const s = new Sessao();
  await s.poePasta('../api');
  s.guarda(m('user', 'x'));
  s.fecha();
  const linhas = fs.readFileSync(s.arquivo, 'utf8').split('\n');
  const cabeca = JSON.parse(linhas[0]);
  cabeca.pastas[0].real = path.join(raiz, 'outro');
  fs.writeFileSync(s.arquivo, [JSON.stringify(cabeca), ...linhas.slice(1)].join('\n'));
  t.retoma(s.id);
  assert.deepEqual(t.sessao.pastas, []);
  assert.match(t.menu.titulo, /agora leva a/);
  await t.menu.escolhe(t.menu.itens[1]);
  assert.deepEqual([t.sessao.pastas.map((p) => p.pasta), t.menu], [[api], null]);
  t.sessao.fecha();
});
