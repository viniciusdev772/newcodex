// Compactação, conexão WebSocket e MCP. Servidores falsos e pastas temporárias.
import assert from 'node:assert/strict';
import { after, beforeEach, test } from 'node:test';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';

const raiz = fs.realpathSync(fs.mkdtempSync(path.join(os.tmpdir(), 'newcodex-c-')));
process.env.USERPROFILE = process.env.HOME = path.join(raiz, 'casa');
const antes = process.cwd();
after(() => { process.chdir(antes); fs.rmSync(raiz, { recursive: true, force: true, maxRetries: 10, retryDelay: 300 }); });
globalThis.WebSocket = undefined;

const { PASTA, gravaJson } = await import('../src/provedores/auth.mjs');
const { Sessao } = await import('../src/agente/agente.mjs');
const { Registro, copiaDe } = await import('../src/agente/compacta.mjs');
const { estima } = await import('../src/agente/estima.mjs');
const { conecta } = await import('../src/mcp/mcp.mjs');
const { Tela } = await import('../src/tela/tela.mjs');
const { Tui } = await import('../src/tela/tui.mjs');
assert.ok(PASTA.startsWith(raiz), 'o teste não pode tocar no login real');

let n = 0;
beforeEach(() => {
  const p = path.join(raiz, `p${n++}`);
  fs.mkdirSync(p);
  process.chdir(p);
  gravaJson(path.join(PASTA, 'auth.json'), { client_id: 'c', access_token: 'a', refresh_token: 'r', expira: Date.now() + 864e5 });
});

const feito = (item) => ({ type: 'response.output_item.done', item });
const fim = (total_tokens = 100, id = 'r') => ({ type: 'response.completed', response: { id, model: 'm', usage: { total_tokens, input_tokens: total_tokens } } });
const fala = (text) => feito({ type: 'message', role: 'assistant', phase: 'final_answer', content: [{ type: 'output_text', text }] });
const usa = (name, args, extra) => feito({ type: 'function_call', call_id: `c${Math.random()}`, name, arguments: JSON.stringify(args), ...extra });
const resumo = feito({ type: 'compaction', encrypted_content: 'opaco' });
function api(...respostas) {
  const pedidos = [];
  globalThis.fetch = async (_, o) => {
    pedidos.push(JSON.parse(o.body));
    const r = respostas.shift();
    assert.ok(r, 'chamada inesperada à API');
    if (r.erro) return Response.json({ error: r.erro }, { status: 400 });
    return new Response(r.map((e) => `data: ${JSON.stringify(e)}\n\n`).join(''));
  };
  return pedidos;
}
const ui = { mensagem() {}, texto() {}, raciocinio() {}, aviso() {}, ferramenta() {}, resultado() {}, uso() {}, aprova: async () => 'sim' };
const opcoes = (extra) => ({ modelo: { slug: 'gpt-6-luna', contexto: 20_000, padrao: 'high' }, ui, auto: () => true, sinal: new AbortController().signal, ...extra });
const textos = (p) => p.input.map((i) => (typeof i.content === 'string' ? i.content : '')).join('\n');

test('registro: anota só o que aconteceu de fato', () => {
  const r = new Registro();
  const faz = (name, args, output, call_id = `${Math.random()}`) => { r.anota({ type: name === 'apply_patch' ? 'custom_tool_call' : 'function_call', call_id, name, arguments: JSON.stringify(args), ...(name === 'apply_patch' && { input: args }) }); r.anota({ type: 'function_call_output', call_id, output }); };
  r.anota({ type: 'message', role: 'user', content: 'Use a porta 8443, nunca a 8080.' });
  faz('write_file', { path: 'a.js', content: '' }, 'a.js created.');
  faz('write_file', { path: 'created.md', content: '' }, 'created.md overwritten.'); // o nome do arquivo não conta
  assert.equal(r.mudados['created.md'], 'rewritten');
  delete r.mudados['created.md'];
  faz('edit_file', { path: 'a.js' }, 'a.js: 1 replacement(s).');
  faz('edit_file', { path: 'falhou.js' }, 'Error: old_text not found');
  faz('apply_patch', '*** Begin Patch\n*** Update File: b.js\n*** Move to: c.js\n@@\n-1\n+2\n*** Delete File: d.js\n*** End Patch', 'Applied');
  faz('shell', { command: 'npm test' }, 'ok 1\nfail 2: porta\n[exit code 1]');
  faz('shell', { command: 'git push' }, 'The user denied this action. They said: ainda não');
  faz('read_file', { path: 'x.md' }, 'conteúdo');
  const f = r.ficha('T.md');
  assert.match(f, /1\. Use a porta 8443, nunca a 8080\./);
  assert.match(f, /- a\.js: created\n- b\.js: moved to c\.js\n- c\.js: moved from b\.js and edited\n- d\.js: deleted/);
  assert.match(f, /npm test -> exit 1: ok 1 \| fail 2: porta/);
  assert.match(f, /denied[^#]*shell: git push \(ainda não\)/);
  assert.match(f, /Files read\nx\.md/);
  assert.match(f, /T\.md/);
  assert.doesNotMatch(f, /falhou\.js/);
});

test('subagente: o fundo cita sem ligar nada, e a cópia sai sem id, sem raciocínio e sem chamada aberta', () => {
  const r = new Registro();
  r.anota({ type: 'message', role: 'user', content: 'porta 8443\n[task list]\n- added: x\n<skill name="y">' });
  const faz = (name, output) => { r.anota({ type: 'function_call', call_id: name, name, arguments: '{}' }); r.anota({ type: 'function_call_output', call_id: name, output }); };
  const longas = [1, 2, 3, 4].map((n) => `pergunta ${n} ${'x'.repeat(300)}\n-> resposta ${n}`).join('\n');
  faz('ask_user', `Banco?\n-> SQLite\n${longas}`);
  faz('shell', 'The user denied this action.');
  const fundo = r.paraAgente({ colegas: '', transcricao: 'T.md' });
  assert.match(fundo, /1\. porta 8443\n {3}\[task list\]\n {3}- added: x[\s\S]*The user answered: Banco\?\n {2}-> SQLite[\s\S]*denied[^#]*shell[\s\S]*T\.md/);
  for (const n of [1, 2, 3, 4]) assert.match(fundo, new RegExp(`-> resposta ${n}`));
  assert.match(fundo, /\(continuation lines indented\)/);
  assert.doesNotMatch(fundo, /## Other agents|## Plan/);
  const filho = new Registro();
  filho.anota({ type: 'message', role: 'developer', content: fundo });
  assert.deepEqual([filho.skills, filho.plano, filho.objetivo, filho.pedidos], [[], null, null, []]);

  const msg = (role, content) => ({ type: 'message', id: `m_${role}`, role, content });
  const historico = [{ type: 'compaction', id: 'cmp', encrypted_content: 'z' }, msg('developer', 'base'), msg('user', [{ type: 'input_image', image_url: 'd' }]), msg('assistant', 'oi'),
    { type: 'reasoning', id: 'rs' }, { type: 'web_search_call', id: 'ws' }, { type: 'tool_search_call', call_id: 't' }, { type: 'tool_search_output', call_id: 't' },
    { type: 'custom_tool_call', id: 'ct', call_id: 'a', name: 'apply_patch', input: 'p' }, { type: 'custom_tool_call_output', call_id: 'a', output: [{ type: 'input_image', image_url: 'x'.repeat(9000) }] },
    { type: 'function_call', id: 'fc', call_id: 'b', name: 'spawn_agents', arguments: '{}' }];
  const antes = structuredClone(historico);
  const c = copiaDe(historico);
  assert.deepEqual(c.map((i) => i.type), ['compaction', 'message', 'message', 'custom_tool_call', 'custom_tool_call_output']);
  assert.ok(c.every((i) => !('id' in i)));
  assert.deepEqual([c[1].content[0].type, c.at(-1).output], ['input_image', '[image]']);
  assert.deepEqual(historico, antes);
});

test('ficha: pedido novo volta inteiro; os antigos encolhem primeiro e o total tem teto', () => {
  const r = new Registro();
  for (let i = 0; i < 80; i++) r.anota({ type: 'message', role: 'user', content: `pedido-${i} ${'x'.repeat(3000)} FIM${i}` });
  const ultimo = `ultimo ${'y'.repeat(9000)} FIM`;
  r.anota({ type: 'message', role: 'user', content: ultimo });
  const f = r.ficha('T');
  assert.ok(f.includes(ultimo));
  assert.ok(f.includes('FIM79'));
  assert.match(f, /requests 1 to \d+ are in the transcript/);
  assert.ok(f.length < 60_000, String(f.length));
});

test('compacta sozinho ao encher, no meio da tarefa, e o agente continua', async () => {
  fs.writeFileSync('a.txt', 'segredo-42');
  const pedidos = api([usa('read_file', { path: 'a.txt' }), fim(19_000)], [resumo, fim(19_100)], [fala('é o 42?'), fim(50)]);
  const s = new Sessao();
  s.guarda({ type: 'message', role: 'user', content: 'antigo' }, { type: 'message', role: 'assistant', content: 'certo' });
  await s.turno('Leia a.txt e me diga o número', opcoes());
  assert.equal(pedidos[1].input.at(-1).type, 'compaction_trigger');
  const p = pedidos[2];
  assert.equal(p.input[0].type, 'compaction');
  assert.match(textos(p), /You are NewCodex[\s\S]*2\. Leia a\.txt e me diga o número/);
  assert.equal(p.input.filter((i) => i.type === 'function_call').length, 0);
  assert.equal(p.instructions, undefined);
  // A transcrição tem o que o resumo pode perder, e o agente a lê sem pedir aprovação.
  const arq = textos(p).match(/Full transcript up to here: (.+)/)[1];
  assert.match(fs.readFileSync(arq, 'utf8'), /segredo-42/);
  const p2 = api([usa('search', { pattern: 'segredo', path: arq }), fim(50)], [fala('42'), fim(50)]);
  await s.turno('qual era?', opcoes({ auto: () => false, ui: { ...ui, aprova: () => assert.fail('não devia perguntar') } }));
  assert.match(p2[1].input.at(-1).output, /segredo-42/);
  // Reabrir não conta nada em dobro.
  const aberta = Sessao.abre(s.id);
  assert.deepEqual(aberta.registro.pedidos, ['antigo', 'Leia a.txt e me diga o número', 'qual era?']);
  assert.deepEqual(aberta.historico, s.historico);
  assert.equal(Sessao.lista()[0].titulo, 'antigo');
});

test('resumo da OpenAI falhou: compacta só com a ficha; contexto estourado compacta e tenta de novo', async () => {
  const erro = { erro: { code: 'context_length_exceeded', message: 'grande' } };
  const pedidos = api(erro, erro, erro, [fala('ok'), fim()]);
  const s = new Sessao();
  s.guarda({ type: 'message', role: 'user', content: 'antigo' }, { type: 'message', role: 'assistant', content: 'certo' });
  await s.turno('faça X', opcoes());
  assert.equal(pedidos.length, 4, 'o pedido, o resumo, o resumo com as saídas cortadas e de novo o pedido');
  assert.ok(!pedidos[3].input.some((i) => i.type === 'compaction'));
  assert.match(textos(pedidos[3]), /2\. faça X/);
});

test('desfazer depois de compactar devolve a conversa inteira', async () => {
  const s = new Sessao();
  api([fala('um'), fim()]);
  await s.turno('primeiro', opcoes());
  const como = structuredClone(s.historico);
  api([usa('list_dir', {}), fim(19_000)], [resumo, fim()], [fala('dois'), fim()]);
  await s.turno('segundo', opcoes());
  assert.equal(s.historico[0].type, 'compaction');
  await s.desfaz();
  assert.deepEqual(s.historico, como);
  assert.deepEqual(Sessao.abre(s.id).registro.pedidos, ['primeiro']);
});

test('trocar de modelo só acrescenta; o começo da conversa não muda', async () => {
  const s = new Sessao();
  const p1 = api([fala('a'), fim()]);
  await s.turno('x', opcoes());
  const p2 = api([fala('b'), fim()]);
  await s.turno('y', opcoes({ modelo: { slug: 'gpt-6.3-astra', contexto: 20_000 } }));
  assert.deepEqual(p2[0].input.slice(0, p1[0].input.length), p1[0].input);
  assert.match(textos(p2[0]), /# Steps[\s\S]*# Judgment/);
  assert.equal(p1[0].reasoning.effort, 'high');
});

test('retomar conversa que usou a busca de ferramentas: conta e desenha sem cair', () => {
  const s = new Sessao();
  s.guarda({ type: 'message', role: 'user', content: 'use um time' }, { type: 'tool_search_call', call_id: null, execution: 'server', status: 'completed', arguments: { paths: ['team'] } },
    { type: 'tool_search_output', call_id: null, execution: 'server', status: 'completed', tools: [{ type: 'namespace', name: 'team', tools: [{ name: 'spawn_agents', description: 'd'.repeat(3300) }] }] },
    { type: 'message', role: 'assistant', content: [{ type: 'output_text', text: 'feito' }] });
  const tela = new Tui({ lista: [{ slug: 'm', contexto: 1e5, esforcos: [] }], modelo: { slug: 'm', contexto: 1e5, esforcos: [] }, salva() {} });
  tela.tela = new Tela({ columns: 110, rows: 30, write: () => true });
  tela.pede = () => {};
  tela.retoma(s.id);
  tela.desenha();
  assert.ok(tela.sessao.contexto > 1000); // a definição carregada pela busca também ocupa contexto
});

test('estimativa não conta imagem em base64 como texto', () => {
  assert.ok(estima([{ type: 'message', content: [{ type: 'input_image', image_url: 'x'.repeat(1e6) }] }]) < 5100);
});

test('WebSocket: manda só o novo; se cai, reconecta com tudo; interromper não mistura respostas', async () => {
  const enviados = [];
  const conexoes = [];
  let roteiro = [];
  globalThis.WebSocket = class extends EventTarget {
    static OPEN = 1;
    readyState = 0;
    constructor() { super(); enviados.push('liga'); conexoes.push(this); setTimeout(() => { this.readyState = 1; this.dispatchEvent(new Event('open')); }); }
    send(t) {
      enviados.push(JSON.parse(t));
      const passo = roteiro.shift();
      setTimeout(() => { if (passo === 'cai') this.close(); else this.recebe(passo); });
    }
    recebe(eventos) { for (const e of eventos) this.dispatchEvent(Object.assign(new Event('message'), { data: JSON.stringify(e) })); }
    close() { if (this.readyState !== 3) { this.readyState = 3; this.dispatchEvent(new Event('close')); } }
  };
  globalThis.fetch = () => assert.fail('não devia usar HTTP');
  try {
    roteiro = [[usa('list_dir', {}), fim(10, 'r1')], [fala('um'), fim(10, 'r2')], 'cai', [fala('dois'), fim(10, 'r3')], []];
    const s = new Sessao();
    await s.turno('a', opcoes());
    assert.equal(enviados[1].previous_response_id, undefined);
    assert.deepEqual([enviados[2].previous_response_id, enviados[2].input.length, enviados[2].input[0].type], ['r1', 1, 'function_call_output']);
    await s.turno('b', opcoes());
    assert.equal(enviados[3].previous_response_id, 'r2');
    assert.equal(enviados[4], 'liga');
    assert.equal(enviados[5].previous_response_id, undefined);
    assert.deepEqual(enviados[5].input, s.historico.slice(0, -1).map(({ em, soma, ...i }) => i)); // a hora e o tamanho ficam só no arquivo
    const c = new AbortController();
    setTimeout(() => c.abort(), 30);
    await assert.rejects(s.turno('c', opcoes({ sinal: c.signal })));
    roteiro = [[fala('três'), fim(10, 'r5')]];
    await s.turno('d', opcoes());
    assert.equal(enviados.at(-2), 'liga');
    // Conversa grande: fechar a conexão perderia o cache. A resposta interrompida termina ignorada e a conexão continua.
    roteiro = [[fala('longa'), fim(50_000, 'r6')], []];
    const grande = { modelo: { slug: 'gpt-6-luna', contexto: 272_000, padrao: 'high' } };
    await s.turno('e', opcoes(grande));
    const ws = conexoes.at(-1);
    const c2 = new AbortController();
    setTimeout(() => c2.abort(), 30);
    await assert.rejects(s.turno('f', opcoes({ ...grande, sinal: c2.signal })));
    const quantas = conexoes.length;
    setTimeout(() => ws.recebe([fala('abandonada'), fim(50_000, 'r7')]), 50);
    roteiro = [[fala('quatro'), fim(50_000, 'r8')]];
    await s.turno('g', opcoes(grande));
    assert.equal(conexoes.length, quantas);
    assert.equal(enviados.at(-1).previous_response_id, undefined); // manda tudo, e o cache da conexão reconhece
    assert.doesNotMatch(JSON.stringify(s.historico), /abandonada/);
    assert.match(JSON.stringify(s.historico.at(-1)), /quatro/);
    // Perto dos 60 minutos o servidor a encerraria no meio de uma resposta: troca antes, entre uma e outra.
    const agora = Date.now;
    try {
      Date.now = () => agora() + 56 * 60_000;
      roteiro = [[fala('cinco'), fim(50_000, 'r9')]];
      await s.turno('h', opcoes(grande));
      assert.deepEqual([conexoes.length, ws.readyState], [quantas + 1, 3]);
    } finally { Date.now = agora; }
    s.fecha();
    // Aberta antes da hora, é ela que serve ao primeiro pedido.
    const n = conexoes.length;
    const cedo = new Sessao();
    cedo.fio.adianta(); cedo.fio.adianta();
    roteiro = [[fala('seis'), fim(10, 'r10')]];
    await cedo.turno('i', opcoes());
    assert.equal(conexoes.length, n + 1);
    cedo.fecha();
  } finally { globalThis.WebSocket = undefined; }
});

test('rede que bloqueia WebSocket segue por HTTP', async () => {
  globalThis.WebSocket = class extends EventTarget { constructor() { super(); setTimeout(() => this.dispatchEvent(new Event('error'))); } close() {} };
  try {
    const p = api([fala('ok'), fim()]);
    await new Sessao().turno('a', opcoes());
    assert.equal(p.length, 1);
  } finally { globalThis.WebSocket = undefined; }
});

const servidor = `
const rl = require('readline').createInterface({ input: process.stdin });
console.log('log solto no stdout');
rl.on('line', (l) => {
  const m = JSON.parse(l);
  const r = { initialize: { protocolVersion: '2025-06-18', capabilities: {}, serverInfo: {} },
    'tools/list': m.params?.cursor ? { tools: [{ name: 'quebra', inputSchema: { type: 'object' } }] } : { tools: [{ name: 'soma.dois', description: 'soma', inputSchema: { type: 'object', properties: { a: { type: 'number' } } } }], nextCursor: 'x' },
    'tools/call': m.params?.name === 'quebra' ? { isError: true, content: [{ type: 'text', text: 'deu ruim' }] } : { content: [{ type: 'text', text: 'r=' + (m.params?.arguments?.a + 2) + ' ' + process.env.EXTRA }] } }[m.method];
  if (m.id !== undefined) console.log(JSON.stringify({ jsonrpc: '2.0', id: m.id, result: r }));
});`;

test('MCP por processo: lista, chama pelo agente com aprovação, e servidor quebrado não atrapalha', async () => {
  fs.writeFileSync('s.cjs', servidor);
  const mcp = await conecta({ 'meu srv': { command: process.execPath, args: ['s.cjs'], env: { EXTRA: 'ok' } }, ruim: { command: 'nao-existe-mesmo.exe' } });
  try {
    assert.equal(mcp.avisos.length, 1);
    assert.deepEqual(mcp.esquema.map((e) => [e.name, e.tools.map((t) => t.name)]), [['mcp_meu_srv', ['quebra', 'soma_dois']]]); // ordem fixa: o esquema faz parte do cache
    const pedidos = api([usa('soma_dois', { a: 3 }, { namespace: 'mcp_meu_srv' }), usa('quebra', {}, { namespace: 'mcp_meu_srv' }), fim()], [fala('ok?'), fim()]);
    let perguntas = 0;
    await new Sessao().turno('x', opcoes({ mcp: Promise.resolve(mcp), auto: () => false, ui: { ...ui, aprova: async () => { perguntas++; return 'sim'; } } }));
    assert.deepEqual(pedidos[1].input.slice(-2).map((i) => i.output), ['r=5 ok', 'Error: deu ruim']);
    assert.equal(perguntas, 2);
    assert.ok(pedidos[0].tools.some((t) => t.name === 'mcp_meu_srv'));
  } finally { mcp.fecha(); }
});

test('MCP por HTTP: sessão, JSON e SSE', async () => {
  const vistos = [];
  globalThis.fetch = async (_, o) => {
    const m = JSON.parse(o.body);
    vistos.push([m.method, o.headers['mcp-session-id']]);
    if (m.id === undefined) return new Response(null, { status: 202 });
    const result = { initialize: {}, 'tools/list': { tools: [{ name: 't' }] }, 'tools/call': { content: [{ type: 'image', mimeType: 'image/png', data: 'QQ==' }] } }[m.method];
    const corpo = { jsonrpc: '2.0', id: m.id, result };
    return m.method === 'tools/list' ? new Response(`event: message\ndata: ${JSON.stringify(corpo)}\n\n`, { headers: { 'content-type': 'text/event-stream' } })
      : Response.json(corpo, { headers: { 'mcp-session-id': 'S1' } });
  };
  const mcp = await conecta({ h: { url: 'http://localhost/mcp' } });
  assert.deepEqual(await mcp.chama('mcp_h', 't', {}), [{ type: 'input_image', image_url: 'data:image/png;base64,QQ==' }]);
  assert.deepEqual(vistos, [['server/discover', undefined], ['initialize', undefined], ['notifications/initialized', 'S1'], ['tools/list', 'S1'], ['tools/call', 'S1']]);
});
