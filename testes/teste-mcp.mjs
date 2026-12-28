// Testa o cliente MCP contra servidores falsos de verdade: processo por stdio e HTTP em 127.0.0.1.
import { test, after } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import http from 'node:http';
import { setTimeout as espera } from 'node:timers/promises';
import { conecta } from '../src/mcp/mcp.mjs';

const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'nc-mcp-'));
process.env.NC_TESTE = 'valor';
const abertos = [];
after(async () => {
  for (const x of abertos) x();
  await espera(300); // o taskkill é assíncrono
  fs.rmSync(tmp, { recursive: true, force: true, maxRetries: 5, retryDelay: 100 });
});

// O mesmo servidor falso responde pelas duas eras; o primeiro argumento escolhe o modo.
const SERVIDOR = `
const modo = process.argv[2];
const rl = require('readline').createInterface({ input: process.stdin });
const manda = (m) => process.stdout.write(JSON.stringify({ jsonrpc: '2.0', ...m }) + '\\n');
const esperando = new Map();
const cancelados = [];
let escuta, extra = false;
const obj = { type: 'object' };
const txt = (t) => ({ content: [{ type: 'text', text: t }] });
const pergunta = { mode: 'form', message: 'Qual é o seu nome?', requestedSchema: { type: 'object', properties: { nome: { type: 'string' } } } };
rl.on('line', async (l) => {
  const m = JSON.parse(l);
  const p = m.params ?? {};
  if (!m.method) return esperando.get(m.id)(m);
  const responde = (result) => manda({ id: m.id, result: modo === 'nova' ? { resultType: 'complete', ...result } : result });
  const falha = (code, message, data) => manda({ id: m.id, error: { code, message, data } });
  const pede = (id, method, params) => new Promise((ok) => { esperando.set(id, ok); manda({ id, method, params }); });
  if (m.method === 'notifications/cancelled') return void cancelados.push(p.requestId);
  if (m.id === undefined) return;
  if (modo === 'nova') {
    const meta = p._meta ?? {};
    if (meta['io.modelcontextprotocol/protocolVersion'] !== '2026-07-28' || !meta['io.modelcontextprotocol/clientCapabilities']) return falha(-32602, 'sem _meta');
    if (m.method === 'server/discover') return responde({ supportedVersions: ['2026-07-28'], capabilities: { tools: { listChanged: true }, resources: {}, prompts: {} }, instructions: 'Use com calma.' });
    if (m.method === 'initialize') return falha(-32601, 'não');
  } else {
    if (m.method === 'server/discover') return modo === 'surda' ? undefined : falha(-32601, 'método desconhecido');
    if (m.method === 'initialize') return responde({ protocolVersion: '2025-11-25', capabilities: { tools: { listChanged: true } }, serverInfo: {} });
  }
  if (m.method === 'subscriptions/listen') {
    escuta = m.id;
    return manda({ method: 'notifications/subscriptions/acknowledged', params: { notifications: p.notifications, _meta: { 'io.modelcontextprotocol/subscriptionId': m.id } } });
  }
  if (m.method === 'tools/list') {
    if (p.cursor === undefined) return responde({ tools: [{ name: 'zeta', inputSchema: obj }, { name: 'a_b', inputSchema: obj }], nextCursor: '' });
    const nomes = ['a.b', 'pergunta', 'lenta', 'muda', 'morre', 'midia', 'argv', 'cancelados', 'progresso', 'raizes', 'estruturado', ...(extra ? ['novata'] : [])];
    return responde({ tools: nomes.map((name) => ({ name, inputSchema: obj, ...(name === 'argv' && { annotations: { readOnlyHint: true } }) })) });
  }
  if (m.method === 'resources/list') return responde({ resources: [{ uri: 'mem://b', name: 'B' }, { uri: 'mem://a', name: 'A', mimeType: 'text/plain' }] });
  if (m.method === 'resources/templates/list') return responde({ resourceTemplates: [{ uriTemplate: 'mem://{x}', name: 'modelo' }] });
  if (m.method === 'resources/read') return responde({ contents: [{ uri: p.uri, mimeType: 'text/plain', text: 'conteúdo de ' + p.uri }] });
  if (m.method === 'prompts/list') return responde({ prompts: [{ name: 'revisa', arguments: [{ name: 'o', required: true }] }] });
  if (m.method === 'prompts/get') return responde({ messages: [{ role: 'user', content: { type: 'text', text: 'revise ' + p.arguments.o } }] });
  if (m.method !== 'tools/call') return falha(-32601, 'método desconhecido');
  if (p.name === 'zeta') return responde(txt('zeta ' + (process.env.EXTRA ?? '')));
  if (p.name === 'a.b') return responde(txt('ponto'));
  if (p.name === 'a_b') return responde(txt('sublinhado'));
  if (p.name === 'argv') return responde(txt(JSON.stringify(process.argv.slice(3))));
  if (p.name === 'lenta') return;
  if (p.name === 'morre') process.exit(3);
  if (p.name === 'cancelados') return responde(txt(String(cancelados.length)));
  if (p.name === 'estruturado') return responde({ content: [], structuredContent: [1, 2] });
  if (p.name === 'progresso') {
    manda({ method: 'notifications/progress', params: { progressToken: p._meta.progressToken, progress: 1, total: 2 } });
    manda({ method: 'notifications/message', params: { level: 'warning', data: 'atenção\\u001b[2J' } });
    return responde(txt('ok'));
  }
  if (p.name === 'midia') return responde({ content: [{ type: 'image', mimeType: 'image/png', data: 'QQ==' }, { type: 'audio', mimeType: 'audio/wav', data: 'QQ==' },
    { type: 'resource_link', uri: 'mem://z', name: 'z' }, { type: 'resource', resource: { uri: 'mem://e', text: 'embutido' } }] });
  if (p.name === 'muda') {
    extra = true;
    manda({ method: 'notifications/tools/list_changed', params: modo === 'nova' ? { _meta: { 'io.modelcontextprotocol/subscriptionId': escuta } } : {} });
    return responde(txt('mudou'));
  }
  if (p.name === 'pergunta') {
    if (modo !== 'nova') return responde(txt(JSON.stringify((await pede('e1', 'elicitation/create', pergunta)).result)));
    if (!p.inputResponses) return manda({ id: m.id, result: { resultType: 'input_required', inputRequests: { n: { method: 'elicitation/create', params: pergunta } }, requestState: 'estado-1' } });
    return responde(txt(JSON.stringify({ r: p.inputResponses.n, estado: p.requestState })));
  }
  if (p.name === 'raizes') return responde(txt((await pede('r1', 'roots/list', {})).result.roots[0].uri));
});
`;
const arquivo = path.join(tmp, 'servidor.cjs');
fs.writeFileSync(arquivo, SERVIDOR);
const processo = (modo, mais = {}) => ({ command: process.execPath, args: [arquivo, modo], ...mais });

async function liga(config, opcoes) {
  const mcp = await conecta(config, { pasta: tmp, ...opcoes });
  abertos.push(() => mcp.fecha());
  return mcp;
}
const nomes = (mcp, ns) => mcp.esquema.find((e) => e.name === ns).tools.map((t) => t.name);
const mudanca = (mcp) => new Promise((ok) => { mcp.aoMudar = ok; });

test('stdio 2026-07-28: paginação, colisão de nomes, mídia, MRTR, recursos, prompts e progresso', async () => {
  const pedidos = [];
  const avisos = [];
  const progresso = [];
  const mcp = await liga({ 'x y': processo('nova', { env: { EXTRA: '${NC_TESTE}-${NC_NADA:-pad}' } }), x_y: processo('nova', { disabled_tools: ['lenta'] }), fora: { command: 'x', enabled: false } }, {
    pergunta: async (nome, pedido) => { pedidos.push([nome, pedido.modo, pedido.mensagem]); return { action: 'accept', content: { nome: 'Ana' } }; },
    avisa: (_, t) => avisos.push(t),
  });
  assert.deepEqual(mcp.avisos, []);
  const s = mcp.servidores.find((x) => x.nome === 'x y');
  assert.deepEqual([s.estado, s.versao, s.transporte, s.recursos, s.prompts, s.instrucoes], ['ligado', '2026-07-28', 'stdio', 2, 1, 'Use com calma.']);
  assert.equal(mcp.servidores.find((x) => x.nome === 'fora').estado, 'desligado');
  assert.match(mcp.instrucoes, /"x y":\nUse com calma\./);
  assert.deepEqual(mcp.esquema.map((e) => e.name), ['mcp_x_y', 'mcp_x_y_2']);
  assert.deepEqual(nomes(mcp, 'mcp_x_y'), ['a_b', 'a_b_2', 'argv', 'cancelados', 'estruturado', 'lenta', 'midia', 'morre', 'muda', 'pergunta', 'progresso', 'raizes', 'zeta']);
  assert.ok(!nomes(mcp, 'mcp_x_y_2').includes('lenta'));
  assert.equal(await mcp.chama('mcp_x_y', 'a_b', {}), 'ponto');
  assert.equal(await mcp.chama('mcp_x_y', 'a_b_2', {}), 'sublinhado');
  assert.equal(mcp.le('mcp_x_y', 'argv'), true);
  assert.equal(mcp.le('mcp_x_y', 'zeta'), false);
  assert.equal(await mcp.chama('mcp_x_y', 'estruturado', {}), '[1,2]');

  const midia = await mcp.chama('mcp_x_y', 'midia', {});
  assert.equal(midia[0].image_url, 'data:image/png;base64,QQ==');
  assert.match(midia[1].text, /cannot play audio/);
  assert.match(midia[2].text, /mem:\/\/z/);
  assert.match(midia[3].text, /embutido/);

  assert.deepEqual(JSON.parse(await mcp.chama('mcp_x_y', 'pergunta', {})), { r: { action: 'accept', content: { nome: 'Ana' } }, estado: 'estado-1' });
  assert.deepEqual(pedidos, [['x y', 'form', 'Qual é o seu nome?']]);

  await mcp.chama('mcp_x_y', 'progresso', {}, undefined, (t) => progresso.push(t));
  assert.deepEqual(progresso, ['1/2']);
  assert.deepEqual(avisos, ['atenção']);

  assert.deepEqual(mcp.recursos().filter((r) => r.servidor === 'x y').map((r) => r.uri), ['mem://a', 'mem://b']);
  assert.equal(mcp.modelosDeRecurso()[0].uriTemplate, 'mem://{x}');
  assert.match(await mcp.leRecurso('x y', 'mem://a'), /conteúdo de mem:\/\/a/);
  assert.deepEqual(mcp.prompts()[0].argumentos, [{ name: 'o', description: '', required: true }]);
  assert.equal(await mcp.prompt('x y', 'revisa', { o: 'isto' }), 'revise isto');
  await assert.rejects(mcp.leRecurso('fora', 'mem://a'), /desligado/);
  mcp.fecha();
  await assert.rejects(mcp.leRecurso('x y', 'mem://a'), /desligado/);
});

test('stdio: variáveis expandidas no ambiente e variável sem valor', async () => {
  const mcp = await liga({ a: processo('antiga', { env: { EXTRA: '${NC_TESTE}-${NC_NADA:-pad}' } }), b: processo('antiga', { env: { X: '${NC_NADA}' } }) });
  assert.equal(await mcp.chama('mcp_a', 'zeta', {}), 'zeta valor-pad');
  assert.match(mcp.avisos[0], /NC_NADA não está definida/);
});

test('stdio 2026-07-28: mudança de lista, cancelamento, prazo, queda e religação', async () => {
  const mcp = await liga({ n: processo('nova', { tool_timeout_sec: 0.4 }) });
  const mudou = mudanca(mcp);
  await mcp.chama('mcp_n', 'muda', {});
  await mudou;
  assert.ok(nomes(mcp, 'mcp_n').includes('novata'));

  const para = new AbortController();
  const lenta = mcp.chama('mcp_n', 'lenta', {}, para.signal);
  setTimeout(() => para.abort(), 50);
  await assert.rejects(lenta, /interrompido/);
  await assert.rejects(mcp.chama('mcp_n', 'lenta', {}), /não respondeu em 0\.4s/);
  assert.equal(await mcp.chama('mcp_n', 'cancelados', {}), '2');

  await assert.rejects(mcp.chama('mcp_n', 'morre', {}), /o processo terminou \(código 3\)/);
  assert.equal(mcp.servidores[0].estado, 'falhou');
  assert.equal(await mcp.chama('mcp_n', 'a_b', {}), 'ponto');
  assert.equal(mcp.servidores[0].estado, 'ligado');
  await mcp.religa('n');
  assert.equal(await mcp.chama('mcp_n', 'a_b', {}), 'ponto');
});

test('stdio antigo: initialize, elicitation, roots, aviso de mudança e servidor que ignora a sonda', async () => {
  const mcp = await liga({ velho: processo('antiga'), surdo: processo('surda') }, { pergunta: async () => ({ action: 'decline', content: { x: 1 } }) });
  assert.deepEqual(mcp.avisos, []);
  assert.deepEqual(mcp.servidores.map((s) => [s.nome, s.estado, s.versao]), [['surdo', 'ligado', '2025-11-25'], ['velho', 'ligado', '2025-11-25']]);
  assert.deepEqual(JSON.parse(await mcp.chama('mcp_velho', 'pergunta', {})), { action: 'decline' });
  assert.match(await mcp.chama('mcp_velho', 'raizes', {}), /^file:\/\/.*nc-mcp-/);
  const mudou = mudanca(mcp);
  await mcp.chama('mcp_velho', 'muda', {});
  await mudou;
  assert.ok(nomes(mcp, 'mcp_velho').includes('novata'));
});

test('partida: prazo, stderr sem segredo e comando inexistente', async () => {
  const quebra = path.join(tmp, 'quebra.cjs');
  fs.writeFileSync(quebra, 'console.error("chave recusada: " + process.env.TOKEN); process.exit(1);');
  const mcp = await liga({
    quebra: { command: process.execPath, args: [quebra], env: { TOKEN: 'segredo-muito-secreto' } },
    mudo: { command: process.execPath, args: ['-e', 'setInterval(() => {}, 1000)'], startup_timeout_sec: 0.5 },
    nada: { command: 'nao-existe-mesmo.exe' },
  });
  const texto = mcp.avisos.join('\n');
  assert.equal(mcp.avisos.length, 3);
  assert.match(texto, /chave recusada: \*\*\*/);
  assert.match(texto, /mudo ficou de fora: não respondeu/);
  assert.doesNotMatch(texto + JSON.stringify(mcp.servidores), /segredo-muito/);
});

test('Windows: argumento com espaço, & e aspas atravessa o .cmd sem virar comando', { skip: process.platform !== 'win32' }, async () => {
  const args = ['a b', 'x&echo INJ>pwn.txt', '%PATH%', 'q"uo & echo INJ>pwn.txt', 'fim\\', '^|<>', '!x!', '', '(y)'];
  const direto = path.join(tmp, 'pasta com & espaço');
  fs.mkdirSync(direto);
  fs.writeFileSync(path.join(direto, 'direto.cmd'), `@"${process.execPath}" "${arquivo}" %*\r\n`);
  // Como os atalhos do npm: variável, goto e %* na última linha.
  fs.writeFileSync(path.join(tmp, 'atalho.cmd'), `@ECHO off\r\nSETLOCAL\r\nSET "_prog=${process.execPath}"\r\nendLocal & "${process.execPath}" "${arquivo}" %*\r\n`);
  const mcp = await liga({
    d: { command: path.join(direto, 'direto.cmd'), args: ['antiga', ...args] },
    a: { command: 'atalho', args: ['antiga', ...args], env: { PATH: `${tmp};${process.env.PATH}` } },
  });
  assert.deepEqual(mcp.avisos, []);
  for (const ns of ['mcp_d', 'mcp_a']) assert.deepEqual(JSON.parse(await mcp.chama(ns, 'argv', {})), args);
  assert.ok(!fs.existsSync(path.join(tmp, 'pwn.txt')));
});

// ---------- HTTP ----------

async function servidor(trata) {
  const srv = http.createServer(async (req, res) => {
    let corpo = '';
    for await (const p of req) corpo += p;
    trata(req, res, corpo ? JSON.parse(corpo) : undefined);
  });
  await new Promise((ok) => srv.listen(0, '127.0.0.1', ok));
  abertos.push(() => { srv.closeAllConnections(); srv.close(); });
  return `http://127.0.0.1:${srv.address().port}`;
}
const json = (res, status, corpo, cab) => { res.writeHead(status, { 'content-type': 'application/json', ...cab }); res.end(JSON.stringify(corpo)); };
const fluxo = (res) => res.writeHead(200, { 'content-type': 'text/event-stream' });
const evento = (res, m) => res.write(`data: ${JSON.stringify({ jsonrpc: '2.0', ...m })}\n\n`);
const obj = { type: 'object' };

test('HTTP 2026-07-28: cabeçalhos, x-mcp-header, SSE, assinatura, MRTR e cancelamento', async () => {
  let ouvinte;
  let fechou = 0;
  let extra = false;
  const url = await servidor((req, res, m) => {
    const p = m.params;
    const ok = (result) => json(res, 200, { jsonrpc: '2.0', id: m.id, result: { resultType: 'complete', ...result } });
    const alvo = p.name ?? p.uri;
    if (req.headers['mcp-protocol-version'] !== '2026-07-28' || req.headers['mcp-method'] !== m.method || (alvo && req.headers['mcp-name'] !== alvo)) {
      return json(res, 400, { jsonrpc: '2.0', id: m.id, error: { code: -32020, message: 'cabeçalho' } });
    }
    if (m.method === 'server/discover') return ok({ supportedVersions: ['2026-07-28'], capabilities: { tools: { listChanged: true } } });
    if (m.method === 'subscriptions/listen') {
      fluxo(res);
      ouvinte = { res, id: m.id };
      return evento(res, { method: 'notifications/subscriptions/acknowledged', params: { _meta: { 'io.modelcontextprotocol/subscriptionId': m.id } } });
    }
    if (m.method === 'tools/list') {
      const esquema = { type: 'object', properties: { regiao: { type: 'string', 'x-mcp-header': 'Region' }, o: { type: 'object', properties: { n: { type: 'integer', 'x-mcp-header': 'N' } } } } };
      return ok({ tools: [{ name: 'eco', inputSchema: esquema }, { name: 'ruim', inputSchema: { type: 'object', properties: { l: { type: 'array', items: { type: 'string', 'x-mcp-header': 'L' } } } } },
        { name: 'lenta', inputSchema: obj }, { name: 'muda', inputSchema: obj }, { name: 'url', inputSchema: obj }, ...(extra ? [{ name: 'novata', inputSchema: obj }] : [])] });
    }
    if (p.name === 'eco') {
      fluxo(res);
      evento(res, { method: 'notifications/progress', params: { progressToken: p._meta.progressToken, progress: 5, message: 'metade' } });
      evento(res, { id: m.id, result: { content: [{ type: 'text', text: `${req.headers['mcp-param-region']} ${req.headers['mcp-param-n']}` }] } });
      return res.end();
    }
    if (p.name === 'lenta') { fluxo(res); res.on('close', () => fechou++); return res.write(': vivo\n\n'); }
    if (p.name === 'muda') {
      extra = true;
      evento(ouvinte.res, { method: 'notifications/tools/list_changed', params: { _meta: { 'io.modelcontextprotocol/subscriptionId': ouvinte.id } } });
      return ok({ content: [] });
    }
    if (!p.inputResponses) return json(res, 200, { jsonrpc: '2.0', id: m.id, result: { resultType: 'input_required', inputRequests: { u: { method: 'elicitation/create', params: { mode: 'url', message: 'Abra', url: 'https://exemplo.com/a' } } } } });
    return ok({ content: [{ type: 'text', text: `${p.inputResponses.u.action} ${p.requestState}` }] });
  });
  const vistos = [];
  const mcp = await liga({ h: { url } }, { pergunta: async (_, pedido) => { vistos.push(pedido); return { action: 'accept' }; } });
  assert.deepEqual(mcp.avisos, []);
  assert.deepEqual([mcp.servidores[0].versao, mcp.servidores[0].transporte], ['2026-07-28', 'http']);
  assert.deepEqual(nomes(mcp, 'mcp_h'), ['eco', 'lenta', 'muda', 'url']);
  const progresso = [];
  assert.equal(await mcp.chama('mcp_h', 'eco', { regiao: 'são paulo', o: { n: 7 } }, undefined, (t) => progresso.push(t)), `=?base64?${Buffer.from('são paulo').toString('base64')}?= 7`);
  assert.deepEqual(progresso, ['metade']);
  assert.equal(await mcp.chama('mcp_h', 'url', {}), 'accept undefined');
  assert.deepEqual(vistos, [{ modo: 'url', mensagem: 'Abra', url: 'https://exemplo.com/a' }]);

  const para = new AbortController();
  const lenta = mcp.chama('mcp_h', 'lenta', {}, para.signal);
  setTimeout(() => para.abort(), 100);
  await assert.rejects(lenta, /interrompido/);
  await espera(50);
  assert.equal(fechou, 1);

  while (!ouvinte) await espera(10);
  const mudou = mudanca(mcp);
  await mcp.chama('mcp_h', 'muda', {});
  await mudou;
  assert.ok(nomes(mcp, 'mcp_h').includes('novata'));
});

test('HTTP antigo: recuo para initialize, sessão, SSE, elicitation, GET e sessão vencida', async () => {
  let sessao = 0;
  let canal;
  let extra = false;
  let apagada = false;
  const respostas = new Map();
  const url = await servidor((req, res, m) => {
    if (req.method === 'DELETE') { apagada = true; return res.writeHead(200).end(); }
    const id = req.headers['mcp-session-id'];
    if (req.method === 'GET') { fluxo(res); res.write(': oi\n\n'); canal = res; return; }
    if (m.method === 'initialize') return json(res, 200, { jsonrpc: '2.0', id: m.id, result: { protocolVersion: '2025-11-25', capabilities: { tools: { listChanged: true } }, instructions: 'antigo' } }, { 'mcp-session-id': `S${++sessao}` });
    if (!id) return res.writeHead(400).end();
    if (id !== `S${sessao}`) return res.writeHead(404).end();
    if (!m.method) { respostas.get(m.id)(m.result); return res.writeHead(202).end(); }
    if (m.id === undefined) return res.writeHead(202).end();
    assert.equal(req.headers['mcp-protocol-version'], '2025-11-25');
    const ok = (result) => { evento(res, { id: m.id, result }); res.end(); };
    fluxo(res);
    if (m.method === 'tools/list') return ok({ tools: [{ name: 'p' }, { name: 'muda' }, { name: 'vence' }, ...(extra ? [{ name: 'novata' }] : [])] });
    if (m.params.name === 'vence') { sessao++; return ok({ content: [] }); }
    if (m.params.name === 'muda') { extra = true; evento(canal, { method: 'notifications/tools/list_changed' }); return ok({ content: [] }); }
    respostas.set('q', (r) => ok({ content: [{ type: 'text', text: `${r.action} ${r.content.n}` }] }));
    evento(res, { id: 'q', method: 'elicitation/create', params: { message: 'nome?', requestedSchema: obj } });
  });
  const mcp = await liga({ v: { url } }, { pergunta: async () => ({ action: 'accept', content: { n: 'Bia' } }) });
  assert.deepEqual(mcp.avisos, []);
  assert.deepEqual([mcp.servidores[0].versao, mcp.servidores[0].instrucoes], ['2025-11-25', 'antigo']);
  assert.equal(await mcp.chama('mcp_v', 'p', {}), 'accept Bia');
  while (!canal) await espera(10);
  const mudou = mudanca(mcp);
  await mcp.chama('mcp_v', 'muda', {});
  await mudou;
  assert.ok(nomes(mcp, 'mcp_v').includes('novata'));
  await mcp.chama('mcp_v', 'vence', {});
  assert.equal(await mcp.chama('mcp_v', 'p', {}), 'accept Bia');
  mcp.fecha();
  for (let i = 0; i < 100 && !apagada; i++) await espera(10);
  assert.ok(apagada);
});

test('HTTP+SSE antigo, por recuo e por type: "sse"', async () => {
  const canais = new Map();
  let n = 0;
  const url = await servidor((req, res, m) => {
    if (req.method === 'GET') {
      fluxo(res);
      canais.set(String(++n), res);
      return res.write(`event: endpoint\ndata: /msg?s=${n}\n\n`);
    }
    if (!req.url.startsWith('/msg')) return res.writeHead(405).end();
    res.writeHead(202).end();
    if (m.id === undefined) return;
    const canal = canais.get(new URL(req.url, 'http://x').searchParams.get('s'));
    const result = { initialize: { protocolVersion: '2024-11-05', capabilities: {} }, 'tools/list': { tools: [{ name: 't' }] }, 'tools/call': { content: [{ type: 'text', text: 'sse ok' }] } }[m.method];
    evento(canal, { id: m.id, result });
  });
  const mcp = await liga({ a: { url: `${url}/sse` }, b: { url: `${url}/sse`, type: 'sse' } });
  assert.deepEqual(mcp.avisos, []);
  assert.deepEqual(mcp.servidores.map((s) => [s.transporte, s.versao]), [['sse', '2024-11-05'], ['sse', '2024-11-05']]);
  assert.equal(await mcp.chama('mcp_a', 't', {}), 'sse ok');
  assert.equal(await mcp.chama('mcp_b', 't', {}), 'sse ok');
});

test('login: 401 sem renovação vira estado "login"; com renovação repete uma vez; erro não vaza segredo', async () => {
  let pedidos = 0;
  const url = await servidor((req, res, m) => {
    pedidos++;
    if (req.url.startsWith('/eco')) return json(res, 500, { jsonrpc: '2.0', id: m.id, error: { code: -32603, message: `falhou com ${req.headers.authorization} e ${req.url} e ${req.headers['x-chave']}` } });
    if (req.headers.authorization !== 'Bearer novo') return res.writeHead(401, { 'www-authenticate': 'Bearer' }).end();
    const result = m.method === 'server/discover' ? { supportedVersions: ['2026-07-28'], capabilities: {} } : m.method === 'tools/list' ? { tools: [{ name: 't' }] } : { content: [] };
    json(res, 200, { jsonrpc: '2.0', id: m.id, result });
  });

  let falhas = 0;
  const negado = await liga({ n: { url } }, { autoriza: { cabecalhos: async () => ({}), falhou: async () => { falhas++; return false; } } });
  assert.deepEqual([negado.servidores[0].estado, falhas, pedidos], ['login', 1, 1]);
  assert.match(negado.avisos[0], /newcodex mcp login n/);

  let token = 'velho';
  const renovado = await liga({ r: { url } }, { autoriza: { cabecalhos: async () => ({ authorization: `Bearer ${token}` }), falhou: async (_, __, r) => { assert.equal(r.status, 401); token = 'novo'; return true; } } });
  assert.equal(renovado.servidores[0].estado, 'ligado');
  assert.equal(await renovado.chama('mcp_r', 't', {}), '(no output)');

  process.env.NC_CHAVE = 'chave-do-ambiente';
  process.env.NC_BEARER = 'portador-secreto';
  const eco = await liga({ e: { url: `${url}/eco?token=na-query-secreta`, headers: { 'x-chave': '${NC_CHAVE}' }, bearer_token_env_var: 'NC_BEARER' } });
  assert.equal(eco.servidores[0].estado, 'falhou');
  assert.match(eco.avisos[0], /HTTP 500: falhou com/);
  assert.doesNotMatch(eco.avisos[0] + eco.servidores[0].erro, /portador-secreto|na-query|chave-do-ambiente/);
});
