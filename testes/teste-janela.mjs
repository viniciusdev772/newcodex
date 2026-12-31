// /window: as regras, com um ajudante de mentira. Nada aqui fotografa, clica ou digita no computador de quem roda.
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
const { leitor, pilota } = await import('../src/agente/piloto.mjs');
const { Sessao } = await import('../src/agente/agente.mjs');
const { textoDe } = await import('../src/agente/compacta.mjs');

/** Um ajudante que responde na hora. `responde(pedido)` troca a resposta; `feitos` são os pedidos, na ordem. */
function falsa(responde = () => undefined) {
  const feitos = [];
  const p = Object.assign(new EventEmitter(), { stdin: new PassThrough(), stdout: new PassThrough() });
  const diz = (o) => p.stdout.write(`${JSON.stringify(o)}\n`);
  p.stdin.setEncoding('utf8').on('data', (t) => t.split('\n').filter(Boolean).map((l) => JSON.parse(l)).forEach(({ n, ...x }) => {
    feitos.push(x);
    if (x.n === undefined && !['para', 'barra'].includes(x.op)) diz({ n, ...(responde(x, diz) ?? (x.op === 'foto' ? { jpeg: 'AAAA', w: 800, h: 600, titulo: 'Jogo' } : {})) });
  }));
  const tela = new Tela(() => p);
  tela.janela = { titulo: 'Jogo', exe: 'jogo' };
  return { tela, feitos, diz, ops: () => feitos.filter((f) => f.op !== 'barra').map((f) => f.op).join(' '), barra: () => feitos.filter((f) => f.op === 'barra').map((f) => f.texto), p };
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

test('botão perigoso pergunta; negado, o resto da lista não roda', async () => {
  const { tela, feitos, ops } = falsa((x) => (x.op === 'elemento' ? { nomes: [x.x === 50 ? 'Enviar' : 'Jogar'] } : undefined));
  await tela.usa([], {});
  const motivos = [];
  const pede = (resposta) => tela.usa([clique(), clique(50), clique(90)], { confirma: async (m) => { motivos.push(m); return resposta; } });
  assert.match((await pede('agora não'))[0].text, /^Stopped after 1 of 3 actions: the user did not allow it \(clicar em “Enviar”\)\. They said: agora não/);
  assert.deepEqual(motivos, ['clicar em “Enviar”']);
  assert.equal(ops(), 'foto arma elemento clica elemento foto');
  assert.match((await pede('sim'))[0].text, /^Window/);
  assert.equal(feitos.filter((f) => f.op === 'clica').length, 4);
  feitos.length = 0;
  await tela.usa([{ ...clique(), sensitive: 'aceitar o contrato' }], { confirma: async (m) => { motivos.push(m); return 'sim'; } }); // o que o modelo avisa vale mesmo em botão comum
  assert.equal(motivos.at(-1), 'aceitar o contrato');
  assert.equal(ops(), 'elemento arma clica foto');
});

test('tecla segurada: só as de jogo, e nunca o que apaga, envia ou é atalho', async () => {
  assert.deepEqual(confere([{ do: 'hold', keys: 'w+shift' }, { do: 'release' }, { do: 'look', dx: 9999, dy: -5 }]).map((a) => a.vks ?? [a.dx, a.dy]), [[87, 16], [], [4000, -5]]);
  for (const k of ['enter', 'delete', 'backspace', 'ctrl+w', 'alt+f4', 'tab']) assert.throws(() => confere([{ do: 'hold', keys: k }]), /movement and game keys|leaves/, k);
  assert.ok(risco({ do: 'hold', keys: 'a', vks: [65] }, { senha: true }).proibe);
});

test('"Agir sem perguntar": mexer no mouse faz esperar e continuar, contando ao modelo', async () => {
  const { tela, ops, barra } = falsa((x, diz) => { if (x.op === 'teclas') { diz({ evento: 'mouse' }); return { parou: true }; } });
  tela.solta = true;
  await tela.usa([], {});
  assert.match((await tela.usa([{ do: 'key', keys: 'w', ms: 5000 }, clique()], {}))[0].text, /Stopped after 0 of 2 actions: the user used the mouse for a moment/);
  assert.equal(ops(), 'foto arma foco teclas calmo arma foto');
  assert.match(barra()[0], /Esperando você largar o mouse/);
  assert.equal(tela.pausada, false);
  // Com o /bypass é igual, e só enquanto ele está ligado.
  let livre = true;
  Object.assign(tela, { solta: false, livre: () => livre });
  assert.match((await tela.usa([{ do: 'key', keys: 'w', ms: 5000 }], {}))[0].text, /for a moment/);
  assert.equal(tela.pausada, false);
  livre = false;
  await tela.usa([{ do: 'key', keys: 'w', ms: 5000 }], {});
  assert.equal(tela.pausada, true);
});

// ---------- piloto ----------

const act = (args, id = `c${Math.random()}`) => ({ type: 'function_call', call_id: id, namespace: 'window', name: 'act', arguments: JSON.stringify(args) });
const fala = (text) => ({ type: 'message', role: 'assistant', content: [{ type: 'output_text', text }] });
/** Cada volta é a lista de eventos, ou uma função que os gera. Guarda o histórico que o modelo viu. */
function conversaFalsa(voltas) {
  const vistos = [];
  return { vistos, conversa: async function* conversa(_, historico) {
    vistos.push(structuredClone(historico));
    const v = voltas.shift();
    if (typeof v === 'function') return yield* v();
    yield { type: 'response.output_item.done', item: v };
    yield { type: 'response.completed', response: { usage: {} } };
  } };
}
const voa = (f, voltas, extra) => { const c = conversaFalsa(voltas); f.tela.solta = true; return pilota({ tela: f.tela, objetivo: 'pegar a moeda', modelo: { slug: 'm' }, conversa: c.conversa, sinal: new AbortController().signal, confirma: async () => 'sim', ...extra }).then((r) => ({ r, ...c })); };

test('piloto: lê a lista em pedaços e entrega cada ação quando ela fecha', () => {
  const lista = [{ do: 'type', text: 'a "}{][" \\ é' }, { do: 'click', x: 1, y: 2 }, { do: 'wait' }];
  const json = JSON.stringify({ actions: lista, say: 'oi {' });
  for (const n of [1, 3, 1000]) {
    const saiu = [];
    const le = leitor((a) => saiu.push(a));
    for (let i = 0; i < json.length; i += n) le(json.slice(i, i + n));
    assert.deepEqual(saiu, lista);
  }
});

test('piloto: age com a resposta ainda chegando, segue do que vê, e devolve o que disse com o filme', async () => {
  let solta;
  const f = falsa((x) => { if (x.op === 'segura') solta?.(); return x.op === 'foto' ? { jpeg: 'AAAA', w: 800, h: 600, titulo: 'Jogo', ...(x.filme && { filme: 'BBBB' }) } : undefined; });
  const item = act({ actions: [{ do: 'hold', keys: 'd' }, { do: 'wait', ms: 1 }], say: 'Indo' });
  let antes;
  const { r, vistos } = await voa(f, [async function* volta() {
    const agiu = new Promise((ok) => { solta = ok; });
    yield { type: 'response.function_call_arguments.delta', delta: '{"actions":[{"do":"hold","keys":"d"},' };
    await agiu; // sem isto acontecer antes do fim da resposta, o teste nunca acaba
    antes = f.ops();
    yield { type: 'response.function_call_arguments.delta', delta: '{"do":"wait","ms":1}],"say":"Indo"}' };
    yield { type: 'response.output_item.done', item };
    yield { type: 'response.completed', response: { usage: {} } };
  }, fala('Peguei; o contador mostra 1.')]);
  assert.equal(antes, 'arma foto foto foco segura');
  assert.equal(f.feitos.filter((x) => x.op === 'segura').length, 1); // o item completo não repete o que já rodou
  assert.ok(f.barra().includes('Indo'));
  assert.equal(vistos[1].at(-1).call_id, item.call_id);
  assert.ok(vistos[1].at(-1).output.every((p) => !/BBBB/.test(p.image_url)));
  assert.match(r[0].text, /^The pilot finished \(2 actions in \d+ s\)\nThe pilot says: Peguei/);
  assert.match(JSON.stringify(r), /BBBB.*AAAA/);
});

test('piloto: recado chega no meio; queda da conexão segue da tela de agora; quatro seguidas desistem', async () => {
  const recados = [['pule'], []];
  const { r, vistos } = await voa(falsa(), [act({ actions: [clique()] }), fala('ok')], { recados: () => recados.shift() ?? [] });
  assert.match(textoDe(vistos[1].at(-1).content), /The user says, now: pule/);
  assert.match(r[0].text, /Meanwhile the user said to the pilot: pule/);
  let esqueceu = 0;
  const cai = async function* cai() { yield { type: 'response.function_call_arguments.delta', delta: '{"actions":[{"do":"click","x":1,"y":1},' }; throw new Error('caiu'); };
  const f = falsa();
  const v = (await voa(f, [cai, fala('ok')], { esquece: () => esqueceu++ })).vistos;
  assert.equal(f.feitos.filter((x) => x.op === 'clica').length, 1);
  assert.match(textoDe(v[1].at(-1).content), /connection dropped/);
  assert.equal(esqueceu, 1);
  await assert.rejects(voa(falsa(), [cai, cai, cai, cai, fala('ok')]), /caiu/);
});

test('piloto: ação inválida ou negada para a lista e é contada; Esc interrompe', async () => {
  const f = falsa((x) => (x.op === 'elemento' ? { nomes: ['Excluir'] } : undefined));
  const { vistos } = await voa(f, [act({ actions: [{ do: 'voa' }, clique()] }), act({ actions: [clique(), { do: 'key', keys: 'a' }] }), fala('ok')], { confirma: async () => '' });
  assert.match(textoDe(vistos[1].at(-1).output), /^Stopped early: unknown action "voa"/);
  assert.match(textoDe(vistos[2].at(-1).output), /^Stopped early: the user did not allow it/);
  assert.doesNotMatch(f.ops(), /clica|teclas/);
  const c = new AbortController();
  await assert.rejects(voa(falsa((x) => { if (x.op === 'clica') c.abort(); }), [act({ actions: [clique()] }), fala('ok')], { sinal: c.signal }), { name: 'AbortError' });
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
  const roteiro = [usa({}), usa({ actions: [clique()] }), usa({ actions: [{ ...clique(), sensitive: 'enviar o formulário' }] }), usa({ actions: [{ ...clique(), sensitive: 'apagar a conta' }] })];
  globalThis.fetch = async (_, o) => {
    pedidos.push(JSON.parse(o.body));
    const item = roteiro[vez++] ?? { type: 'message', role: 'assistant', content: [{ type: 'output_text', text: 'ok?' }] };
    return new Response([{ type: 'response.output_item.done', item }, { type: 'response.completed', response: { usage: {} } }].map((e) => `data: ${JSON.stringify(e)}\n\n`).join(''), { headers: { 'content-type': 'text/event-stream' } });
  };
  const perguntas = [];
  const nada = () => {};
  const ui = { mensagem: nada, texto: nada, raciocinio: nada, aviso: nada, uso: nada, resultado: nada, rascunha: nada, rascunho: nada, ferramenta: (t, p) => { if (p) perguntas.push(t.split('\n')[0]); }, 
    // A 1ª pergunta você responde no terminal; o envio nega no terminal; o último, permite na barra, e a do terminal some.
    aprova: (sinal, perigo) => (perguntas.length === 3 ? new Promise((_, erro) => { sinal.addEventListener('abort', () => erro(sinal.reason)); setTimeout(() => f.diz({ evento: 'resposta', texto: 'sim' }), 5); }) : Promise.resolve(perigo ? '' : 'sempre')) };
  const opcoes = { modelo: { slug: 'gpt-6.3-astra', esforcos: ['low'] }, esforco: 'low', ui, auto: () => false, sinal: new AbortController().signal };
  const temTela = (p) => JSON.stringify(p.tools).includes('"screen"');
  const s = new Sessao();
  const f = falsa();
  const { tela, ops } = f;
  s.usaTela(tela);
  await s.turno('x', opcoes);
  assert.ok(temTela(pedidos[0]));
  assert.deepEqual(perguntas, ['tela: clicar em (10, 10)', 'enviar o formulário', 'apagar a conta']);
  assert.ok(['Posso clicar em (10, 10)?', 'Posso enviar o formulário?', 'ok?'].every((t) => f.barra().includes(t)));
  const saidas = pedidos.at(-1).input.filter((i) => i.type === 'function_call_output').map((i) => i.output);
  assert.equal(saidas[0][1].type, 'input_image');
  assert.match(textoDe(saidas[2]), /Stopped after 0 of 1 actions: the user did not allow it \(enviar o formulário\)/);
  assert.match(textoDe(saidas[3]), /^Window/);
  assert.equal(f.feitos.filter((x) => x.op === 'clica').length, 2); // o negado nem chegou à janela
  assert.match(ops(), /foto para volta$/);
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
