// /tela: as regras, com um ajudante de mentira. Nada aqui fotografa, clica ou digita no computador de quem roda.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { EventEmitter } from 'node:events';
import { PassThrough } from 'node:stream';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';

const casa = fs.mkdtempSync(path.join(os.tmpdir(), 'nc-janela-'));
process.env.USERPROFILE = process.env.HOME = casa;
process.chdir(casa);
fs.mkdirSync(path.join(casa, '.newcodex'));
fs.writeFileSync(path.join(casa, '.newcodex', 'auth.json'), JSON.stringify({ client_id: 'c', access_token: 'a', refresh_token: 'r', expira: Date.now() + 3.6e6 }));
globalThis.WebSocket = class { constructor() { setTimeout(() => this.onerror?.({}), 0); } close() {} send() {} };

const { Tela, codigos, confere, risco } = await import('../src/ferramentas/janela.mjs');
const { Sessao } = await import('../src/agente/agente.mjs');
const { textoDe } = await import('../src/agente/compacta.mjs');

/** Um ajudante que responde na hora. `responde(pedido)` troca a resposta; `feitos` são os pedidos, na ordem. */
function falsa(responde = () => undefined) {
  const feitos = [];
  const p = Object.assign(new EventEmitter(), { stdin: new PassThrough(), stdout: new PassThrough() });
  const diz = (o) => p.stdout.write(`${JSON.stringify(o)}\n`);
  p.stdin.setEncoding('utf8').on('data', (t) => t.split('\n').filter(Boolean).map((l) => JSON.parse(l)).forEach(({ n, ...x }) => {
    feitos.push(x);
    if (x.op !== 'para') diz({ n, ...(responde(x, diz) ?? (x.op === 'foto' ? { jpeg: 'AAAA', w: 800, h: 600, titulo: 'Jogo' } : {})) });
  }));
  const tela = new Tela(() => p);
  tela.janela = { titulo: 'Jogo', exe: 'jogo' };
  return { tela, feitos, ops: () => feitos.map((f) => f.op).join(' '), p };
}
const clique = (x = 10, y = 10) => ({ do: 'click', x, y });

test('confere a lista inteira antes de fazer qualquer coisa', async () => {
  assert.deepEqual(codigos('Ctrl+Shift+S'), [17, 16, 83]);
  assert.deepEqual(codigos('w+d'), [87, 68]);
  assert.deepEqual(codigos('f12'), [123]);
  for (const k of ['alt+tab', 'ctrl+esc', 'alt+esc', 'ctrl+shift+esc', 'alt+space']) assert.throws(() => codigos(k), /leaves the window/);
  for (const k of ['win', 'win+r', '', 'f13', undefined]) assert.throws(() => codigos(k), /unknown key/);
  assert.deepEqual(confere([{ do: 'type', text: 'a\r\nb' }]).map((a) => a.do), ['type', 'key', 'type']); // a quebra de linha é um Enter
  assert.throws(() => confere(Array(21).fill(clique())), /at most 20/);
  assert.throws(() => confere([{ do: 'click', x: 1 }]), /integer y/);
  const { tela, ops } = falsa();
  await assert.rejects(tela.usa([clique()], {}), /no actions first/);
  await tela.usa([], {});
  await assert.rejects(tela.usa([clique(), clique(800, 0)], {}), /outside the 800x600/);
  assert.equal(ops(), 'foto');
});

test('o que é perigoso: nome do botão, Enter em campo, Delete, senha e programa que não responde', () => {
  const botao = (nome, a = clique()) => Boolean(risco(a, { nomes: [nome], tipo: 'Button' }).motivo);
  for (const n of ['Enviar', 'Excluir tudo', 'Send', 'Pagar agora', 'Não salvar', 'Don’t save', 'Place order', 'Publicar']) assert.ok(botao(n), n);
  for (const n of ['Somar 1', 'Jogar', 'Sender', 'Payload', 'Postura', `${'texto longo '.repeat(9)} enviar`]) assert.ok(!botao(n), n);
  const tecla = (keys, tipo, nomes = []) => Boolean(risco({ do: 'key', keys, vks: codigos(keys) }, { tipo, nomes }).motivo);
  assert.deepEqual([tecla('enter', 'Edit'), tecla('ctrl+enter', 'Document'), tecla('enter', 'Document'), tecla('enter', 'Pane'), tecla('space', 'Button', ['Excluir']), tecla('delete', 'List'), tecla('delete', 'Edit')], [true, true, false, false, true, true, false]);
  assert.ok(risco({ do: 'type', text: 'x' }, { senha: true }).proibe);
  assert.ok(risco(clique(), { mudo: true }).motivo);
  assert.deepEqual(risco(clique()), {}); // jogo não diz nada, e segue
});

test('botão perigoso pergunta com o terminal na frente; negado, o resto da lista não roda', async () => {
  const { tela, feitos, ops } = falsa((x) => (x.op === 'elemento' ? { nomes: [x.x === 50 ? 'Enviar' : 'Jogar'] } : undefined));
  await tela.usa([], {});
  const motivos = [];
  const pede = (resposta) => tela.usa([clique(), clique(50), clique(90)], { confirma: async (m) => { motivos.push([m, feitos.at(-1).op]); return resposta; } });
  assert.match((await pede('agora não'))[0].text, /^Stopped after 1 of 3 actions: the user did not allow it \(clicar em “Enviar”\)\. They said: agora não/);
  assert.deepEqual(motivos, [['clicar em “Enviar”', 'volta']]);
  assert.equal(ops(), 'foto arma elemento clica elemento volta foto');
  assert.match((await pede('sim'))[0].text, /^Window/);
  assert.equal(feitos.filter((f) => f.op === 'clica').length, 4);
  feitos.length = 0;
  await tela.usa([clique(50)], { avisado: true }); // o modelo já tinha declarado, e você aprovou sabendo
  assert.equal(ops(), 'elemento clica foto');
});

test('mouse mexido para na hora e a próxima ação pergunta, mesmo liberada; Esc avisa a tela', async () => {
  let mexe = true;
  const { tela, ops, feitos } = falsa((x, diz) => { if (x.op === 'teclas' && mexe) { diz({ evento: 'mouse' }); return { parou: true }; } });
  await tela.usa([], {});
  assert.match((await tela.usa([{ do: 'key', keys: 'w', ms: 5000 }, clique()], {}))[0].text, /Stopped after 0 of 2 actions: the user moved the mouse/);
  assert.equal(tela.pausada, true);
  mexe = false;
  feitos.length = 0;
  await tela.usa([{ do: 'key', keys: 'w' }], { perguntou: true });
  assert.equal(ops(), 'arma foco teclas foto');
  assert.equal(tela.pausada, false);
  let esc = 0;
  tela.aoEsc = () => esc++;
  tela.processo.stdout.write('{"evento":"esc"}\n');
  await new Promise(setImmediate);
  assert.equal(esc, 1);
});

test('interromper solta as teclas; ajudante que morre devolve erro em vez de ficar esperando', async () => {
  const c = new AbortController();
  const { tela, ops } = falsa((x) => { if (x.op === 'teclas') c.abort(); }); // com a tecla ainda apertada
  await tela.usa([], {});
  await assert.rejects(tela.usa([{ do: 'key', keys: 'w', ms: 9000 }, clique()], { sinal: c.signal }), { name: 'AbortError' });
  assert.equal(ops(), 'foto arma foco teclas para');
  const morre = falsa((x) => { if (x.op === 'foto') { morre.p.emit('exit', 1); return { n: -1 }; } });
  for (let i = 0; i < 2; i++) await assert.rejects(morre.tela.usa([], {}), /window helper stopped/);
});

test('no agente: só existe com a janela escolhida, olhar não pergunta, agir pergunta, e o fim devolve o terminal', async () => {
  const pedidos = [];
  let vez = 0;
  const usa = (args) => ({ type: 'function_call', call_id: `${Math.random()}`, namespace: 'window', name: 'screen', arguments: JSON.stringify(args) });
  const roteiro = [usa({}), usa({ actions: [clique()] }), usa({ actions: [clique()], sensitive: 'enviar o formulário' })];
  globalThis.fetch = async (_, o) => {
    pedidos.push(JSON.parse(o.body));
    const item = roteiro[vez++] ?? { type: 'message', role: 'assistant', content: [{ type: 'output_text', text: 'ok?' }] };
    return new Response([{ type: 'response.output_item.done', item }, { type: 'response.completed', response: { usage: {} } }].map((e) => `data: ${JSON.stringify(e)}\n\n`).join(''), { headers: { 'content-type': 'text/event-stream' } });
  };
  const perguntas = [];
  const nada = () => {};
  const ui = { mensagem: nada, texto: nada, raciocinio: nada, aviso: nada, uso: nada, resultado: nada, rascunha: nada, rascunho: nada, ferramenta: (t, p) => { if (p) perguntas.push(t.split('\n')[0]); }, aprova: async (_, perigo) => (perigo ? '' : 'sempre') };
  const opcoes = { modelo: { slug: 'gpt-6.3-astra', esforcos: ['low'] }, esforco: 'low', ui, auto: () => false, sinal: new AbortController().signal };
  const temTela = (p) => JSON.stringify(p.tools).includes('"screen"');
  const s = new Sessao();
  const { tela, ops } = falsa();
  s.usaTela(tela);
  await s.turno('x', opcoes);
  assert.ok(temTela(pedidos[0]));
  assert.deepEqual(perguntas, ['tela: clicar em (10, 10)', 'tela: enviar o formulário']);
  const saidas = pedidos.at(-1).input.filter((i) => i.type === 'function_call_output').map((i) => i.output);
  assert.equal(saidas[0][1].type, 'input_image');
  assert.match(textoDe(saidas[2]), /The user denied/);
  assert.equal(ops(), 'foto arma elemento clica foto volta'); // o negado nem chegou à janela
  s.usaTela();
  vez = 1; // agora o modelo insiste numa ferramenta que não existe mais
  const antes = pedidos.length;
  await s.turno('y', opcoes);
  assert.ok(!temTela(pedidos[antes]));
  assert.match(textoDe(pedidos.at(-1).input.findLast((i) => i.type === 'function_call_output').output), /unknown tool: screen/);
  s.fecha();
});

test('o ajudante de verdade compila neste Windows, responde e sai quando o NewCodex fecha', { skip: process.platform !== 'win32' }, async () => {
  const tela = new Tela();
  const janelas = await tela.janelas();
  assert.ok(Array.isArray(janelas) && janelas.every((j) => !/terminal|powershell|^cmd$/i.test(j.exe)));
  await assert.rejects(tela.pede('abre', { h: 1 }), /closed/);
  const saiu = new Promise((ok) => { tela.processo.on('exit', ok); });
  tela.fecha();
  assert.equal(await saiu, 0);
});
