// /compact pick: o que você marca volta palavra por palavra depois da compactação. Servidores falsos e pastas temporárias.
import assert from 'node:assert/strict';
import { after, beforeEach, test } from 'node:test';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { stripVTControlCharacters } from 'node:util';

const raiz = fs.realpathSync(fs.mkdtempSync(path.join(os.tmpdir(), 'newcodex-e-')));
process.env.USERPROFILE = process.env.HOME = path.join(raiz, 'casa');
const daqui = process.cwd();
after(() => { process.chdir(daqui); fs.rmSync(raiz, { recursive: true, force: true, maxRetries: 10, retryDelay: 300 }); });
globalThis.WebSocket = undefined;
const { PASTA, gravaJson } = await import('../src/provedores/auth.mjs');
const { Sessao } = await import('../src/agente/agente.mjs');
const { ESCOLHIDAS, textoDe } = await import('../src/agente/compacta.mjs');
const { guardadas, pecas, teto } = await import('../src/agente/pecas.mjs');
const { paraLa } = await import('../src/provedores/openrouter.mjs');
const { Tela } = await import('../src/tela/tela.mjs');
const { Tui } = await import('../src/tela/tui.mjs');
assert.ok(PASTA.startsWith(raiz), 'o teste não pode tocar no login real');

let n = 0;
beforeEach(() => {
  const p = path.join(raiz, `p${n++}`);
  fs.mkdirSync(p);
  process.chdir(p);
  gravaJson(path.join(PASTA, 'auth.json'), { client_id: 'c', access_token: 'a', refresh_token: 'r', expira: Date.now() + 864e5 });
  gravaJson(path.join(PASTA, 'openrouter.json'), { key: 'sk-or-1' });
});

const msg = (role, content) => ({ type: 'message', role, content });
const resposta = (text) => ({ type: 'message', id: 'm1', role: 'assistant', phase: 'final_answer', content: [{ type: 'output_text', text }] });
let c = 0;
const chama = (name, args, output, extra) => { const call_id = `c${c++}`; return [{ type: 'function_call', id: `fc_${call_id}`, call_id, name, arguments: JSON.stringify(args), ...extra }, { type: 'function_call_output', call_id, output }]; };
const programa = (code, output) => { const call_id = `c${c++}`; return [{ type: 'custom_tool_call', id: `ct_${call_id}`, call_id, name: 'run_program', input: code }, { type: 'custom_tool_call_output', call_id, output }]; };
const imagem = { type: 'input_image', image_url: 'data:image/png;base64,AA' };
const conversa = () => [msg('user', 'arrume o login'),
  ...chama('read_file', { path: 'login.js' }, `versão velha ${'x'.repeat(900)}`),
  ...chama('shell', { command: 'npm test' }, 'falhou: porta 8443\n[exit code 1]'),
  ...chama('find', { q: 'login' }, [{ type: 'input_text', text: 'ISSUE-42 do servidor' }, imagem], { namespace: 'mcp_issues' }),
  resposta('A causa é a porta 8443.'),
  ...chama('read_file', { path: './login.js' }, `versão nova ${'y'.repeat(600)}`)];
const nomes = (l) => l.map((p) => p.nome ?? 'resposta');

const feito = (item) => ({ type: 'response.output_item.done', item });
const fim = { type: 'response.completed', response: { id: 'r', model: 'm', usage: { total_tokens: 100, input_tokens: 100 } } };
const resumo = [feito({ type: 'compaction', encrypted_content: 'opaco' }), fim];
function api(...respostas) {
  const pedidos = [];
  globalThis.fetch = async (_, o) => {
    pedidos.push(JSON.parse(o.body));
    const r = respostas.shift();
    assert.ok(r, 'chamada inesperada à API');
    return new Response(r.map((e) => `data: ${JSON.stringify(e)}\n\n`).join(''));
  };
  return pedidos;
}
const ui = { mensagem() {}, texto() {}, raciocinio() {}, aviso() {}, ferramenta() {}, resultado() {}, uso() {}, aprova: async () => 'sim' };
const opcoes = (extra) => ({ modelo: { slug: 'gpt-6-luna', contexto: 200_000, padrao: 'high' }, ui, auto: () => true, sinal: new AbortController().signal, ...extra });
const nova = (itens = conversa()) => { const s = new Sessao(); s.guarda(...itens); return s; };
/** Toda saída tem a sua chamada antes, uma vez só, e nada leva `id` solto. */
const casados = (itens) => {
  const abertas = new Set();
  for (const i of itens) {
    if (i.type === 'function_call' || i.type === 'custom_tool_call') { assert.ok(!abertas.has(i.call_id)); assert.ok(!('id' in i)); abertas.add(i.call_id); }
    if (i.type.endsWith('_call_output')) assert.ok(abertas.delete(i.call_id), 'saída sem chamada');
  }
  assert.equal(abertas.size, 0);
};

test('lista: da mais pesada para a mais leve, com a leitura nova no lugar da velha e sem imagem', () => {
  const l = pecas(conversa());
  assert.deepEqual(nomes(l).sort(), ['issues.find', 'read_file', 'resposta', 'shell']);
  assert.equal(l[0].nome, 'read_file');
  assert.match(l[0].texto, /^versão nova/);
  assert.ok(l.every((p, i) => !i || l[i - 1].tokens >= p.tokens));
  assert.doesNotMatch(JSON.stringify(l), /input_image|base64/);
  assert.match(JSON.stringify(l.find((p) => p.mcp).itens), /ISSUE-42/);
});

test('lista: pedaços diferentes de um arquivo ficam; falha, negativa, edição e só imagem não entram', () => {
  const l = pecas([
    ...chama('read_file', { path: 'g.js', offset: 1, limit: 100 }, 'começo'),
    ...chama('read_file', { path: 'g.js', offset: 101, limit: 100 }, 'meio'),
    ...chama('read_file', { path: 'g.js', offset: 120, limit: 10 }, 'miolo'),
    ...chama('read_file', { path: 'g.js', offset: 90, limit: 200 }, 'meio novo'),
    ...chama('read_file', { path: 'g.js' }, 'Error: file not found'),
    ...chama('shell', { command: 'x' }, 'The user denied this action.'),
    ...chama('edit_file', { path: 'g.js', old_text: 'a', new_text: 'b' }, 'g.js: 1 replacement(s).'),
    ...chama('read_file', { path: 'logo.png' }, [imagem]),
    ...programa('text(1)', 'saída do programa'),
    ...chama('read_file', { path: 'sem-resposta.js' }, 'x').slice(0, 1),
    ...chama('shell', { command: 'y' }, 'órfã').slice(1),
  ]);
  assert.deepEqual(l.map((p) => p.texto).sort(), ['começo', 'meio novo', 'saída do programa']);
  assert.deepEqual(pecas([msg('user', 'oi')]), []);
});

test('lista: leitura nova cortada pelo tamanho não esconde a antiga, que pode ter o que ela não mostrou', () => {
  const l = pecas([...chama('read_file', { path: 'g.js', offset: 900, limit: 50 }, 'linha 900'), ...chama('read_file', { path: 'g.js' }, 'linha 1\n[lines 1-400 of 2000; cut by size, continue with offset]')]);
  assert.equal(l.length, 2);
});

test('monta: na ordem da conversa, com a saída como saída de ferramenta e o rótulo sem o conteúdo', () => {
  const h = conversa();
  const l = pecas(h);
  const antes = structuredClone(h);
  const g = guardadas(h, l); // na ordem do menu, que é por peso
  assert.deepEqual(g.map((i) => i.type), ['message', 'function_call', 'function_call_output', 'function_call', 'function_call_output', 'message', 'function_call', 'function_call_output']);
  assert.ok(g[0].role === 'developer' && g[0].content.startsWith(ESCOLHIDAS));
  assert.doesNotMatch(g[0].content, /8443|ISSUE|login/);
  assert.equal(g[5].role, 'assistant');
  assert.equal(g.at(-1).output, h.at(-1).output);
  casados(g);
  assert.deepEqual(h, antes);
  assert.deepEqual(guardadas(h, []), []);
});

test('teto: sobra espaço para trabalhar em qualquer limite', () => {
  const m = (contexto) => ({ modelo: { contexto } });
  assert.equal(teto(m(400_000), 10_000), 180_000);
  assert.equal(teto({ ...m(400_000), limite: 100_000 }, 10_000), 40_000);
  assert.equal(teto(m(20_000), 10_000), 0);
  for (const contexto of [50_000, 100_000, 272_000, 1_000_000]) {
    const cheio = contexto * 0.9;
    assert.ok(cheio - teto(m(contexto), 8000) - 8000 >= Math.min(30_000, cheio / 2), String(contexto));
  }
});

test('compacta: o marcado volta depois da ficha, vale ao retomar do disco e pode ser marcado de novo', async () => {
  const pedidos = api(resumo, [feito(resposta('ok')), fim], resumo, resumo);
  const s = nova();
  const l = pecas(s.historico);
  await s.compacta(opcoes(), '', l.filter((p) => p.nome === 'shell' || p.nome === 'read_file' || !p.nome));
  const h = s.historico;
  const rotulo = h.findIndex((i) => textoDe(i.content).startsWith(ESCOLHIDAS));
  assert.match(textoDe(h[rotulo - 1].content), /^# Exact record/);
  assert.equal(h[0].type, 'compaction');
  assert.deepEqual(h.slice(rotulo + 1).map((i) => i.type), ['function_call', 'function_call_output', 'message', 'function_call', 'function_call_output']);
  assert.doesNotMatch(JSON.stringify(h.slice(rotulo)), /ISSUE-42|versão velha/);
  assert.deepEqual([s.registro.comandos.length, s.registro.respostas.length, s.registro.pedidos.length], [1, 1, 1]); // não anota duas vezes
  assert.equal(s.piso, s.contexto);

  const volta = Sessao.abre(s.id);
  assert.deepEqual(volta.historico, h);
  assert.deepEqual([volta.registro.comandos.length, volta.registro.respostas.length], [1, 1]);

  await volta.turno('siga', opcoes({ recados: () => [], mcp: undefined }));
  assert.match(JSON.stringify(pedidos[1].input), /versão nova y/);
  casados(pedidos[1].input);
  assert.equal(volta.registro.pedidos.length, 2); // depois do seu pedido, volta a anotar
  assert.equal(volta.registro.respostas.length, 2);

  // a segunda oferece as mesmas; sem marcar, elas saem
  const de = pecas(volta.historico);
  assert.deepEqual(nomes(de).filter((x) => x !== 'resposta').sort(), ['read_file', 'shell']);
  await volta.compacta(opcoes(), '', de.filter((p) => p.nome === 'shell'));
  assert.deepEqual(nomes(pecas(volta.historico)), ['shell']);
  casados(volta.historico);
  await volta.compacta(opcoes());
  assert.deepEqual(pecas(volta.historico), []);
});

test('compacta: acima do teto recusa antes de mexer em qualquer coisa', async () => {
  const pedidos = api();
  const s = nova();
  const antes = structuredClone(s.historico);
  const [p] = pecas(s.historico);
  await assert.rejects(s.compacta(opcoes(), '', [{ ...p, tokens: s.tetoDasPecas(opcoes()) + 1 }]), /não deixa espaço/);
  assert.deepEqual([s.historico, s.registro.vezes, pedidos.length], [antes, 0, 0]);
});

test('OpenRouter: chamadas e saídas viram funções comuns, e o rótulo fica junto delas', async () => {
  const modelo = { slug: 'anthropic/claude-x', contexto: 200_000 };
  api([feito({ type: 'message', content: [{ type: 'output_text', text: 'RESUMO ESCRITO' }] }), fim]);
  const s = nova([...conversa(), ...programa('text(1)', 'saída do programa')]);
  await s.compacta(opcoes({ modelo }), '', pecas(s.historico));
  const la = paraLa(s.historico, modelo);
  casados(la);
  const r = la.findIndex((i) => textoDe(i.content).startsWith(`<harness>\n${ESCOLHIDAS}`));
  assert.equal(la[r].role, 'user'); // a conversa não pode começar pelo modelo
  assert.ok(la.slice(0, r).every((i) => i.role === 'developer'));
  assert.match(textoDe(la[r - 1].content), /RESUMO ESCRITO/);
  assert.deepEqual(la.slice(r + 1).map((i) => i.type).filter((t) => t !== 'message' && !t.startsWith('function_call')), []);
  assert.ok(la.some((i) => i.name === 'mcp_issues__find'));
  assert.equal(paraLa(s.historico, { slug: 'openai/gpt-x' })[r].role, 'developer');
});

function monta(historico) {
  const t = new Tui({ lista: [], modelo: { slug: 'gpt-6-luna', contexto: 200_000, esforcos: [], padrao: 'high' }, auto: false, salva() {} });
  t.tela = new Tela({ columns: 100, rows: 30, write() { return true; } });
  t.sessao = nova(historico);
  t.feitas = [];
  t.sessao.compacta = async (_, foco, ficam) => { t.feitas.push([foco, ficam]); return { antes: 9, depois: 1, transcricao: 'x' }; };
  t.listaArquivos = t.atualizaEdicoes = t.propoe = () => {};
  t.tela.desenha = (l) => { t.quadro = l.map(stripVTControlCharacters).join('\n'); };
  t.ve = () => { t.desenha(); return t.quadro; };
  t.escreve = async (texto) => { t.evento({ texto }); t.evento({ tecla: 'enter' }); await dorme(5); if (t.menu) t.menu.desde = 1; };
  return t;
}
const dorme = (ms) => new Promise((r) => { setTimeout(r, ms); });

test('menu: espaço e número marcam, Enter compacta com o marcado e mostra a soma', async () => {
  const t = monta();
  await t.escreve('/compact pick');
  assert.match(t.ve(), /Manter por inteiro: 0 de \d+ mil tokens[\s\S]*1\. \[ \] ler \.\/login\.js[\s\S]*resposta: A causa é a porta 8443/);
  assert.match(t.quadro, /\$ npm test +\d+ tokens · falhou: porta 8443/);
  t.evento({ texto: ' ' }); t.evento({ texto: '3' }); t.evento({ texto: '3' }); t.evento({ tecla: 'baixo' }); t.evento({ texto: ' ' });
  const l = t.menu.itens.map((x) => x.valor);
  assert.ok(t.ve().includes(`Manter por inteiro: ${l[0].tokens + l[1].tokens} de`));
  t.evento({ tecla: 'enter' }); await dorme(5);
  assert.deepEqual(t.feitas, [['', [l[0], l[1]]]]);
  assert.equal(t.menu, null);
  assert.match(t.ve(), /Ficaram por inteiro: 2/);
});

test('menu: Enter sem marcar compacta como sempre, Esc desiste, e /compact com ou sem foco não abre nada', async () => {
  const t = monta();
  await t.escreve('/compact pick'); t.evento({ tecla: 'enter' }); await dorme(5);
  assert.deepEqual(t.feitas, [['', []]]);
  await t.escreve('/compact pick'); t.evento({ texto: ' ' }); t.evento({ tecla: 'esc' }); await dorme(5);
  assert.deepEqual([t.menu, t.feitas.length], [null, 1]);
  await t.escreve('/compact o login'); assert.ok(!t.menu); await dorme(5);
  await t.escreve('/compact'); assert.ok(!t.menu); await dorme(5);
  assert.deepEqual(t.feitas.slice(1).map(([foco, ficam]) => [foco, ficam]), [['o login', undefined], ['', undefined]]);
  const vazia = monta([msg('user', 'oi')]);
  await vazia.escreve('/compact pick');
  assert.ok(!vazia.menu);
  assert.match(vazia.ve(), /Nada aqui para manter/);
});

test('menu: lista longa rola com as setas, e acima do teto o Enter não sai', async () => {
  const muitos = [msg('user', 'x'), ...Array.from({ length: 40 }, (_, i) => chama('shell', { command: `cmd-${String(i).padStart(2, '0')}` }, 'z'.repeat(60_000 - i * 1000))).flat()];
  const t = monta(muitos);
  await t.escreve('/compact pick');
  assert.doesNotMatch(t.ve(), /cmd-25/);
  for (let i = 0; i < 25; i++) t.evento({ tecla: 'baixo' });
  assert.match(t.ve(), /▸ 26\. \[ \] \$ cmd-25[\s\S]*/);
  t.evento({ texto: ' ' });
  assert.match(t.ve(), /26\. \[x\] \$ cmd-25/);
  for (let i = 1; i <= 9; i++) t.evento({ texto: String(i) });
  assert.match(t.ve(), /Não cabe, desmarque algo · Manter/);
  t.evento({ tecla: 'enter' }); await dorme(5);
  assert.ok(t.menu && !t.feitas.length);
  for (let i = 2; i <= 9; i++) t.evento({ texto: String(i) });
  assert.doesNotMatch(t.ve(), /Não cabe/);
  t.evento({ tecla: 'enter' }); await dorme(5);
  assert.equal(t.feitas[0][1].length, 2);
});
