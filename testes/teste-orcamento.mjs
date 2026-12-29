// Limite de gasto por pedido: o valor digitado, a conta, o que acontece ao chegar lá e a linha de atividade. OpenAI falsa, pastas temporárias.
import assert from 'node:assert/strict';
import { spawn } from 'node:child_process';
import { after, afterEach, beforeEach, test } from 'node:test';
import { once } from 'node:events';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { pathToFileURL } from 'node:url';
import { stripVTControlCharacters } from 'node:util';

const raiz = fs.realpathSync(fs.mkdtempSync(path.join(os.tmpdir(), 'newcodex-g-')));
process.env.USERPROFILE = process.env.HOME = path.join(raiz, 'casa');
const daqui = process.cwd();
after(() => { process.chdir(daqui); fs.rmSync(raiz, { recursive: true, force: true, maxRetries: 10, retryDelay: 300 }); });
globalThis.WebSocket = undefined;
const { PASTA, gravaJson } = await import('../src/provedores/auth.mjs');
const { Sessao } = await import('../src/agente/agente.mjs');
const { textoDe } = await import('../src/agente/compacta.mjs');
const { Conta, escreveOrcamento, leOrcamento } = await import('../src/agente/orcamento.mjs');
const { usaIdioma } = await import('../src/idioma.mjs');
const { Tela } = await import('../src/tela/tela.mjs');
const { largura } = await import('../src/tela/texto.mjs');
const { Tui } = await import('../src/tela/tui.mjs');
assert.ok(PASTA.startsWith(raiz), 'o teste não pode tocar no login real');

let n = 0;
beforeEach(() => {
  const p = path.join(raiz, `p${n++}`);
  fs.mkdirSync(p);
  process.chdir(p);
  gravaJson(path.join(PASTA, 'auth.json'), { client_id: 'c', access_token: 'a', refresh_token: 'r', expira: Date.now() + 9e9 });
});
afterEach(() => usaIdioma('pt'));

// ---------- a conta ----------

test('valor digitado: tokens, dólares, off, e o que não dá para ler', () => {
  const tk = (valor) => ({ tipo: 'tokens', valor });
  const us = (valor) => ({ tipo: 'dolares', valor });
  for (const [t, v] of [['200k', tk(200_000)], ['200 mil', tk(200_000)], ['1.5m', tk(1_500_000)], ['1,5 mi', tk(1_500_000)], ['200000', tk(200_000)], ['200 mil tokens', tk(200_000)],
    ['$2', us(2)], ['$2,50', us(2.5)], ['US$ 0.5', us(0.5)], ['2usd', us(2)], ['OFF', null]]) assert.deepEqual(leOrcamento(t), v, t);
  for (const t of ['', '200', '0', '-5k', '$0', '$', 'k', 'muito', '1,500,000', 'r$2', '1e9', 'infinity', '$1,000', 'US$ 1.000', '1,000k']) assert.throws(() => leOrcamento(t), /Não entendi o limite/, t);
  for (const t of ['200k', '$2.5', 'off']) assert.deepEqual(leOrcamento(escreveOrcamento(leOrcamento(t)) ?? 'off'), leOrcamento(t)); // o que vai para a configuração volta igual
});

test('conta: só o que é deste pedido e pesa na cota; renovar, liberar e trocar o limite no meio', () => {
  const g = { entrada: 900_000, cache: 0, saida: 5, dolares: 9 };
  let limite = leOrcamento('100k');
  const c = new Conta(g, () => limite);
  assert.deepEqual([c.passou, c.texto()], [false, '0 de 100 mil tokens']);
  g.entrada += 500_000; g.cache += 450_000; g.saida += 10_000; // 60 mil contam
  assert.deepEqual([c.passou, c.texto()], [false, '60 mil de 100 mil tokens']);
  g.saida += 70_000;
  assert.deepEqual([c.passou, c.texto()], [true, '130 mil de 100 mil tokens']);
  c.renova(); // mais 100 mil contados de agora
  assert.deepEqual([c.passou, c.texto()], [false, '130 mil de 230 mil tokens']);
  g.saida += 100_000;
  assert.equal(c.passou, true);
  c.libera();
  assert.deepEqual([c.passou, c.texto()], [false, '230 mil tokens']);
  limite = leOrcamento('200k'); // um /budget novo volta a valer
  c.renova(); assert.equal(c.passou, false); g.saida += 200_000; assert.equal(c.passou, true);
  limite = leOrcamento('$1');
  assert.deepEqual([c.passou, c.texto(false), c.texto(true)], [false, '430 mil tokens', 'US$ 0,00 de US$ 1,00']); // no plano, dizer "US$ 0,00" enganaria
  g.dolares += 1;
  assert.deepEqual([c.passou, c.texto(true)], [true, 'US$ 1,00 de US$ 1,00']);
  limite = null;
  assert.deepEqual([c.passou, c.texto(true)], [false, 'US$ 1,00']);
  c.fecha(); g.saida += 1e6;
  assert.deepEqual([c.fechada, c.texto()], [true, '430 mil tokens']); // o que veio depois não é dele
  assert.equal(new Conta(g).texto(), '');
});

// ---------- o turno ----------

const feito = (item) => ({ type: 'response.output_item.done', item });
const fala = (text) => feito({ type: 'message', role: 'assistant', content: [{ type: 'output_text', text }] });
const usa = (name, args) => feito({ type: 'function_call', call_id: `${Math.random()}`, name, arguments: JSON.stringify(args) });
const le = (k) => usa('find_files', { glob: `*.${k}` });
const sse = (evs, saida) => [...evs, { type: 'response.completed', response: { model: 'm', usage: { input_tokens: 5000, input_tokens_details: { cached_tokens: 5000 }, output_tokens: saida } } }].map((e) => `data: ${JSON.stringify(e)}\n\n`).join('');
/** Cada resposta gasta 1000 tokens. `responde(vez, corpo, conversa)`: `conversa` é a primeira linha do pedido, que separa líder e agentes. */
function api(responde, confere = 'DONE') {
  const pedidos = [];
  globalThis.fetch = async (_, o) => {
    const corpo = JSON.parse(o.body);
    if (textoDe(corpo.input[0].content).startsWith('You check whether')) return new Response(sse([{ type: 'response.output_text.delta', delta: confere }], 0));
    // Nenhum aviso pode cair entre uma chamada e a resposta dela.
    const feitas = new Set(corpo.input.filter((i) => i.type === 'function_call_output').map((i) => i.call_id));
    for (const i of corpo.input) if (i.type === 'function_call') assert.ok(feitas.has(i.call_id), 'chamada sem resposta');
    const conversa = textoDe(corpo.input.find((i) => i.role === 'user').content).split('\n')[0];
    pedidos.push({ corpo, conversa });
    return new Response(sse(await responde(pedidos.filter((p) => p.conversa === conversa).length, corpo, conversa), 1000));
  };
  return pedidos;
}
const avisos = [];
const ui = (extra) => ({ mensagem() {}, texto() {}, raciocinio() {}, aviso: (t) => avisos.push(t), ferramenta() {}, resultado() {}, uso() {}, aprova: async () => 'sim', ...extra });
const opcoes = (limite, extra) => { avisos.length = 0; const l = limite && leOrcamento(limite); return { modelo: { slug: 'm', esforcos: [] }, ui: ui(), auto: () => true, sinal: new AbortController().signal, orcamento: () => l, ...extra }; };
const doHarness = (p) => p.corpo.input.filter((i) => i.role === 'developer').map((i) => textoDe(i.content));
const CHEGOU = /^The spending limit the user set for this request was reached/;
const quantos = (p) => doHarness(p).filter((t) => CHEGOU.test(t)).length;

test('ao chegar: pergunta entre um passo e outro; mais um tanto, sem limite, e depois ninguém pergunta', async () => {
  const perguntas = [];
  const respostas = ['mais', 'livre'];
  const pedidos = api((vez) => (vez <= 12 ? [le(vez)] : [fala('pronto')]));
  const s = new Sessao();
  await s.turno('x', opcoes('3k', { ui: ui({ passouDoTeto: async (_, p) => { perguntas.push([pedidos.length, p.usado, p.limite.valor]); return respostas.shift(); } }) }));
  assert.deepEqual(perguntas, [[3, '3 mil de 3 mil tokens', 3000], [6, '6 mil de 6 mil tokens', 3000]]);
  assert.equal(pedidos.length, 13);
  assert.equal(quantos(pedidos.at(-1)), 0); // o modelo nem fica sabendo
  assert.equal(s.turnos[0].conta.texto(), '13 mil tokens');
  // O próximo pedido começa do zero.
  api(() => [fala('ok')]);
  await s.turno('y', opcoes('3k', { ui: ui({ passouDoTeto: () => assert.fail('não era para perguntar') }) }));
  assert.equal(s.turnos[1].conta.texto(), '1 mil de 3 mil tokens');
});

test('parar: um aviso só ao modelo, que arremata; quem não encerra é cortado em 15 passos', async () => {
  let pedidos = api((vez) => (vez <= 4 ? [le(vez)] : [fala('feito isto, falta aquilo')]));
  const s = new Sessao();
  await s.turno('x', opcoes('2k', { ui: ui({ passouDoTeto: async () => 'para' }) }));
  assert.deepEqual([pedidos.length, quantos(pedidos[1]), quantos(pedidos[2]), quantos(pedidos[4])], [5, 0, 1, 1]);
  assert.ok(s.turnos[0].conta.encerrou);
  assert.match(avisos.join('\n'), /limite de gasto do pedido atingido/);
  pedidos = api((vez) => [le(vez)]);
  await assert.rejects(new Sessao().turno('x', opcoes('2k', { ui: ui({ passouDoTeto: async () => 'para' }) })), /limite de gasto acabou e o agente não encerrou/);
  assert.equal(pedidos.length, 2 + 17); // a mesma folga do prazo do /goal
});

test('sem ninguém para responder: no exec arremata na hora; no objetivo, depois do tempo de ausência, e ele continua retomável', async () => {
  let pedidos = api((vez) => (vez <= 2 ? [le(vez)] : [fala('parcial')]));
  await new Sessao().turno('x', opcoes('2k')); // o `ui` do exec não tem a pergunta
  assert.equal(quantos(pedidos[2]), 1);
  pedidos = api((vez) => (vez <= 2 ? [le(vez)] : [fala('parcial')]), 'MISSING\n- tudo');
  const s = new Sessao();
  const segura = setTimeout(() => {}, 5000); // o relógio da ausência não segura o processo
  await s.turno('meta', opcoes('2k', { objetivo: { texto: 'meta' }, ausente: 30, ui: ui({ passouDoTeto: (sinal) => new Promise((_, erro) => { sinal.addEventListener('abort', () => erro(sinal.reason)); }) }) }));
  clearTimeout(segura);
  assert.deepEqual([quantos(pedidos.at(-1)), s.turnos[0].veredito.estado, s.registro.objetivo], [1, 'orcamento', 'meta']);
});

test('compactação: a pergunta vem antes dela, e a ordem de arrematar volta se ela a levar', async () => {
  for (const objetivo of [undefined, { texto: 'faz' }]) {
    const fila = [];
    let vez = 0;
    globalThis.fetch = async (_, o) => {
      const { input } = JSON.parse(o.body);
      const resumo = input.at(-1).type === 'compaction_trigger';
      const ordem = input.some((i) => i.role === 'developer' && textoDe(i.content).startsWith('The spending limit'));
      fila.push(resumo ? 'compacta' : ordem ? 'ordem' : 'passo');
      const itens = resumo ? [{ type: 'compaction', encrypted_content: 'x' }] : ordem && fila.filter((f) => f === 'ordem').length === 2 ? [{ type: 'message', role: 'assistant', content: [{ type: 'output_text', text: 'parcial' }] }]
        : [{ type: 'function_call', call_id: `c${++vez}`, name: 'find_files', arguments: JSON.stringify({ glob: `*.${vez}` }) }];
      const total = fila.includes('compacta') ? 5000 : 99_000;
      return new Response([...itens.map((item) => ({ type: 'response.output_item.done', item })), { type: 'response.completed', response: { usage: { input_tokens: total, input_tokens_details: { cached_tokens: total }, output_tokens: 5000, total_tokens: total } } }]
        .map((e) => `data: ${JSON.stringify(e)}\n\n`).join(''));
    };
    const s = new Sessao();
    await s.turno('faz', opcoes('3k', { modelo: { slug: 'm', esforcos: [], contexto: 100_000 }, objetivo, ui: ui({ passouDoTeto: async () => { fila.push('pergunta'); return 'para'; } }) }));
    assert.deepEqual(fila, ['passo', 'pergunta', 'compacta', 'ordem', 'ordem']);
    assert.equal(s.turnos[0].veredito?.estado, objetivo && 'orcamento');
    s.fecha();
  }
});

test('resposta que veio pela metade também entra na conta', async () => {
  globalThis.fetch = async () => new Response(`data: ${JSON.stringify({ type: 'response.incomplete', response: { usage: { input_tokens: 50_000, output_tokens: 9000 }, incomplete_details: { reason: 'max' } } })}\n\n`);
  const s = new Sessao();
  await assert.rejects(s.turno('oi', opcoes('200k')), /incompleta/);
  assert.deepEqual([s.gasto.entrada, s.gasto.saida], [50_000, 9000]);
});

test('time: continuar muitas vezes não vira repetição do líder que espera', async () => {
  let perguntas = 0;
  const pedidos = api((vez, corpo, conversa) => (conversa !== 'divide' ? (vez > 24 ? [fala('fim')] : [le(vez)])
    : vez === 1 ? [usa('spawn_agents', { agents: [agente('um')] })] : JSON.stringify(corpo.input).includes('um: finished') ? [fala('tudo')] : [usa('wait_agents', {})]));
  await new Sessao().turno('divide', opcoes('2k', { time: true, ui: ui({ agente: () => ui(), passouDoTeto: async () => { perguntas++; return 'mais'; } }) }));
  assert.ok(perguntas >= 9, `${perguntas}`);
  assert.doesNotMatch(JSON.stringify(pedidos.at(-1).input ?? pedidos.at(-1)), /same result/);
});

test('Esc com a pergunta aberta interrompe o pedido', async () => {
  const ctl = new AbortController();
  api((vez) => [le(vez)]);
  const s = new Sessao();
  const p = s.turno('x', opcoes('1k', { sinal: ctl.signal, ui: ui({ passouDoTeto: (sinal) => new Promise((_, erro) => { sinal.addEventListener('abort', () => erro(sinal.reason)); setTimeout(() => ctl.abort(), 5); }) }) }));
  await assert.rejects(p, { name: 'AbortError' });
  assert.ok(s.turnos[0].conta.fechada);
  assert.equal(doHarness({ corpo: { input: s.historico } }).filter((t) => CHEGOU.test(t)).length, 0);
});

test('dólares num modelo do plano: avisa uma vez, em vez de nunca disparar calado', async () => {
  api(() => [fala('ok')]);
  const s = new Sessao();
  const o = opcoes('$2');
  await s.turno('x', o); await s.turno('y', o);
  assert.equal(avisos.filter((t) => t.includes('não conta em dólares')).length, 1);
});

const agente = (name) => ({ name, role: 'explore', task: `tarefa ${name}`, known: null, plan: ['ler'], limits: null, check: 'nada', files: null, context: null, effort: null, step: null });
test('time: só o líder pergunta, os agentes esperam a resposta, e parar vale para todos', async () => {
  for (const resposta of ['mais', 'para']) {
    let perguntas = 0;
    let durante;
    const pedidos = api((vez, corpo, conversa) => {
      const visto = JSON.stringify(corpo.input);
      if (conversa === 'divide') return vez === 1 ? [usa('spawn_agents', { agents: [agente('um'), agente('dois')] })] : visto.includes('um: finished') && visto.includes('dois: finished') ? [fala('tudo')] : [usa('wait_agents', {})];
      return visto.includes('The spending limit') || vez > 6 ? [fala(`fim ${conversa}`)] : [le(vez)];
    });
    const s = new Sessao();
    await s.turno('divide', opcoes('6k', { time: true, ui: ui({
      agente: () => ui({ passouDoTeto: () => assert.fail('agente não pergunta') }),
      passouDoTeto: async () => {
        if (perguntas++) return 'livre';
        await new Promise((r) => { setTimeout(r, 150); }); // o passo que já ia pela metade acaba
        const antes = pedidos.length;
        await new Promise((r) => { setTimeout(r, 400); });
        durante = pedidos.length - antes;
        return resposta;
      },
    }) }));
    assert.equal(durante, 0, 'ninguém gasta com a pergunta aberta');
    const dele = (c) => pedidos.filter((p) => p.conversa === c);
    if (resposta === 'mais') assert.equal(dele('tarefa um').length, 7);
    else { assert.equal(perguntas, 1); for (const c of ['tarefa um', 'tarefa dois', 'divide']) assert.equal(quantos(dele(c).at(-1)), 1, c); }
  }
});

// ---------- a linha de comando ----------

test('exec --budget: arremata sem perguntar, sai com código 2, e valor ruim é recusado', async () => {
  // Rede falsa dentro do processo de verdade: 1000 tokens por passo, e ele só encerra quando o harness manda.
  const falsa = path.join(raiz, 'falsa.mjs');
  fs.writeFileSync(falsa, `globalThis.WebSocket = undefined;
let vez = 0;
globalThis.fetch = async (url, o) => {
  if (String(url).includes('/models')) return Response.json({ models: [{ slug: 'm', visibility: 'list', context_window: 100000 }] });
  vez++;
  const item = o.body.includes('The spending limit the user set') ? { type: 'message', role: 'assistant', content: [{ type: 'output_text', text: 'parcial' }] }
    : { type: 'function_call', call_id: 'c' + vez, name: 'find_files', arguments: JSON.stringify({ glob: '*.' + vez }) };
  const evs = [...(item.type === 'message' ? [{ type: 'response.output_text.delta', delta: 'parcial' }] : []), { type: 'response.output_item.done', item }, { type: 'response.completed', response: { model: 'm', usage: { input_tokens: 0, output_tokens: 1000 } } }];
  return new Response(evs.map((e) => 'data: ' + JSON.stringify(e) + '\\n\\n').join(''));
};`);
  const roda = async (...args) => {
    const p = spawn(process.execPath, ['--import', pathToFileURL(falsa).href, path.join(daqui, 'cli.mjs'), 'exec', ...args], { env: { ...process.env, LANG: 'pt_BR.UTF-8', LC_ALL: '' }, stdio: ['ignore', 'pipe', 'pipe'] });
    let erro = '';
    p.stderr.on('data', (d) => { erro += d; });
    let saida = '';
    p.stdout.on('data', (d) => { saida += d; });
    const [codigo] = await once(p, 'close');
    return { codigo, erro, saida };
  };
  const ruim = await roda('--budget', 'muito', 'oi');
  assert.equal(ruim.codigo, 1);
  assert.match(ruim.erro, /Não entendi o limite "muito"/);
  const r = await roda('--budget', '2k', 'oi');
  assert.deepEqual([r.codigo, r.saida.trim()], [2, 'parcial'], r.erro);
  assert.match(r.erro, /limite de gasto do pedido atingido[\s\S]*3 chamadas/);
  gravaJson(path.join(PASTA, 'config.json'), { orcamento: '2k' }); // o que ficou salvo vale; --budget muda só esta execução
  assert.match((await roda('oi')).erro, /3 chamadas/);
  assert.match((await roda('--budget', '4k', 'oi')).erro, /5 chamadas/);
  gravaJson(path.join(PASTA, 'config.json'), {});
});

// ---------- a tela ----------

function monta(columns = 120, extra = {}) {
  const salvos = [];
  const t = new Tui({ lista: [], modelo: { slug: 'm1', esforcos: [], contexto: 1000 }, auto: false, salva: (c) => salvos.push(c), ...extra });
  t.tela = new Tela({ columns, rows: 24, write() { return true; } });
  t.sessao = { id: 's', turnos: [], historico: [], edicoes: async () => [] };
  t.tela.desenha = (l) => { t.quadro = l.map(stripVTControlCharacters); t.quadro.forEach((x) => assert.equal(largura(x), columns, x)); };
  t.ve = () => { t.desenha(); return t.quadro.join('\n'); };
  return Object.assign(t, { salvos });
}
const trabalhando = (t, gasto, limite) => {
  const g = { entrada: 0, cache: 0, saida: 0, dolares: 0 };
  t.orcamento = limite && leOrcamento(limite);
  t.sessao.turnoAtual = { conta: new Conta(g, () => t.orcamento) };
  Object.assign(g, gasto);
  Object.assign(t, { controle: new AbortController(), inicio: Date.now(), fase: 'Pensando' });
};

test('linha de atividade: gasto, com e sem limite, e nunca estoura nem esconde o que ele está fazendo', () => {
  const t = monta();
  trabalhando(t, { saida: 45_000 });
  assert.match(t.ve(), /Pensando 0s · 45 mil tokens · Esc interrompe/);
  t.orcamento = leOrcamento('200k');
  assert.match(t.ve(), /Pensando 0s · 45 mil de 200 mil tokens · Esc interrompe/);
  t.sessao.turnoAtual.conta.fecha(); // ocupada com outra coisa, como o /compact
  assert.match(t.ve(), /Pensando 0s · Esc interrompe/);
  for (const idioma of ['pt', 'en', 'es']) {
    usaIdioma(idioma);
    for (let c = 24; c <= 90; c++) {
      const p = monta(c);
      trabalhando(p, { saida: 1_450_000 }, '200m');
      assert.match(p.ve(), /Pens/, `${idioma} ${c}`);
    }
  }
});

test('a pergunta na tela: três saídas, texto não responde, e Esc interrompe', async () => {
  const t = monta();
  trabalhando(t, { saida: 200_000 }, '200k');
  const abre = () => { const p = t.ui.passouDoTeto(t.controle.signal, { usado: '200 mil de 200 mil tokens', limite: t.orcamento }); return p; };
  let p = abre();
  assert.match(t.ve(), /200 mil de 200 mil tokens\. Como seguir\?[\s\S]*1\. Continuar com mais 200 mil tokens[\s\S]*2\. Continuar sem limite[\s\S]*3\. Parar e arrematar/);
  t.evento({ tecla: 'enter' }); assert.ok(t.menu, 'Enter que já vinha a caminho não gasta mais');
  t.menu.desde = 1;
  for (const c of 'pare depois de 2') t.evento({ texto: c }); // número no meio de um recado não escolhe
  assert.equal(t.editor.texto, 'pare depois de 2');
  t.evento({ tecla: 'enter' });
  assert.deepEqual([Boolean(t.menu), t.fila, t.editor.texto], [true, ['pare depois de 2'], '']);
  t.fila.length = 0;
  t.evento({ texto: '3' }); assert.equal(await p, 'para');
  for (const [k, v] of [['1', 'mais'], ['2', 'livre']]) { p = abre(); t.menu.desde = 1; t.evento({ texto: k }); assert.equal(await p, v); }
  p = abre(); t.evento({ tecla: 'esc' });
  await assert.rejects(p, { name: 'AbortError' });
  assert.equal(t.menu, null);
});

test('/budget: grava, avisa do plano, mostra o de agora no menu e desliga', async () => {
  const t = monta();
  await t.comando('/budget 250k');
  assert.deepEqual([t.orcamento, t.salvos.at(-1)], [{ tipo: 'tokens', valor: 250_000 }, { orcamento: '250000' }]);
  assert.equal(t.opcoes.call({ ...t, controle: new AbortController(), piloto() {}, orcamento: t.orcamento }).orcamento().valor, 250_000);
  t.guardaConfig(); assert.ok(!('orcamento' in t.salvos.at(-1))); // o --budget de uma execução não vira o de sempre
  await t.comando('/budget');
  assert.match(t.ve(), /sem limite[\s\S]*▸ 250 mil tokens +o de agora/);
  t.menu = null;
  await t.comando('/budget $2');
  assert.match(t.blocos.at(-1).texto, /não conta em dólares/);
  await assert.rejects(t.comando('/budget abc'), /Não entendi/);
  assert.equal(t.orcamento.tipo, 'dolares');
  await t.comando('/orcamento desligar');
  assert.deepEqual([t.orcamento, t.salvos.at(-1)], [null, { orcamento: undefined }]);
});

test('resumo do pedido: o gasto vai no título, e sai se não couber', async () => {
  for (const [c, mostra] of [[100, true], [40, false]]) {
    const t = monta(c);
    const conta = new Conta({ entrada: 0, cache: 0, saida: 0, dolares: 0 });
    conta.gasto.saida = 45_000; conta.fecha();
    t.sessao.turnos = [{ antes: 'x', depois: 'y', conta }];
    t.sessao.fotos = { resumo: async () => [{ path: 'a.js', tipo: 'M', mais: 1, menos: 1 }] };
    await t.poeResumo(83_000);
    assert.equal(/1 arquivo mudou em 1m23s +\+1 −1 +45 mil tokens/.test(t.ve()), mostra);
  }
});
