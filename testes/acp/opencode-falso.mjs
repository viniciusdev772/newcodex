#!/usr/bin/env node
// O servidor do OpenCode 2 de mentira: as rotas e os eventos que opencode.mjs usa, como a 2.6.6 os manda. O modelo dele entende "FAZ [[[nome,args]...]...]",
// uma lista por rodada, e chama as ferramentas do NewCodex pelo MCP que recebeu. "DEVAGAR" começa a responder e não acaba; "ERRO 429" falha.
import fs from 'node:fs';
import http from 'node:http';

const args = process.argv.slice(2);
if (args[0] !== 'serve') { console.error('Unrecognized command'); process.exit(1); }
const senha = `Basic ${Buffer.from(`opencode:${process.env.OPENCODE_SERVER_PASSWORD}`).toString('base64')}`;
const config = JSON.parse(process.env.OPENCODE_CONFIG_CONTENT);
const anota = (o) => process.env.OPENCODE_REGISTRO && fs.appendFileSync(process.env.OPENCODE_REGISTRO, `${JSON.stringify(o)}\n`);
anota({ abriu: process.pid, config, semClaude: process.env.OPENCODE_DISABLE_CLAUDE_CODE });
const mcps = new Map(); // "pasta\0nome" -> url
const sessoes = new Map();
const ouvintes = new Set();
let n = 0;
const diz = (type, s, d = {}) => { for (const r of ouvintes) r.write(`data: ${JSON.stringify({ id: `evt_${++n}`, created: Date.now(), type, data: { sessionID: s.id, ...d } })}\n\n`); };

async function mcp(url, method, params) {
  const r = await fetch(url, { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ jsonrpc: '2.0', id: ++n, method, params }) });
  return JSON.parse((await r.text()).split('\n').findLast((l) => l.startsWith('data:')).slice(5)).result;
}

async function responde(s) {
  diz('session.execution.started', s);
  s.rodando = true;
  while (s.fila.length && s.rodando) {
    const textos = s.fila.splice(0).map((p) => { diz('session.inbox.delivered', s, { inboxID: p.id }); return p.text; });
    const texto = textos.join('\n');
    const passo = async (fala, chamadas = []) => {
      diz('session.step.started', s);
      if (fala) { diz('session.text.started', s, { ordinal: 0 }); diz('session.text.delta', s, { ordinal: 0, delta: fala }); diz('session.text.ended', s, { ordinal: 0, text: fala }); }
      const pedidas = chamadas.map(([nome, a]) => ({ id: `tool_${++n}`, name: `${s.mcp}_${nome}`, nome, a }));
      for (const c of pedidas) { diz('session.tool.input.started', s, { id: c.id, name: c.name }); diz('session.tool.input.delta', s, { id: c.id, delta: JSON.stringify(c.a) }); diz('session.tool.called', s, { id: c.id, input: c.a, executed: false }); }
      diz('session.step.streamed', s);
      const saidas = await Promise.all(pedidas.map(async (c) => { const r = await mcp(s.url, 'tools/call', { name: c.nome, arguments: c.a }); diz('session.tool.success', s, { id: c.id, content: r.content }); return r.content.map((x) => x.text ?? `[${x.type}]`).join(''); }));
      diz('session.step.ended', s, { finish: chamadas.length ? 'tool-calls' : 'stop', cost: 0.01, tokens: { input: 60, output: 7, reasoning: 1, cache: { read: 40, write: 0 } } });
      return saidas;
    };
    if (/ERRO 429/.test(texto)) { diz('session.execution.failed', s, { error: { type: 'provider', message: 'quota exceeded', status: 429, retryAfterMs: 3_600_000 } }); s.rodando = false; return; }
    if (/DEVAGAR/.test(texto)) { diz('session.step.started', s); diz('session.text.started', s, { ordinal: 0 }); diz('session.text.delta', s, { ordinal: 0, delta: 'come' }); return; }
    const saidas = [];
    for (const rodada of JSON.parse(/FAZ (\[.*\])/s.exec(texto)?.[1] ?? '[]')) saidas.push(...await passo('vou', rodada));
    await passo(`fim: ${saidas.length ? saidas.join(' / ') : textos.at(-1).slice(-80)}`);
  }
  if (s.rodando) { s.rodando = false; diz('session.execution.succeeded', s); }
}

const s = http.createServer(async (q, r) => {
  const u = new URL(q.url, 'http://x');
  const manda = (codigo, corpo) => r.writeHead(codigo, { 'content-type': 'application/json' }).end(corpo === undefined ? undefined : JSON.stringify(corpo));
  if (q.headers.authorization !== senha) return manda(401, { _tag: 'UnauthorizedError', message: 'Authentication required' });
  let t = '';
  for await (const p of q) t += p;
  const corpo = t ? JSON.parse(t) : {};
  const rota = `${q.method} ${u.pathname.replace(/^\/api/, '')}`;
  const pasta = u.searchParams.get('location[directory]') ?? process.cwd();
  if (rota === 'GET /event') { r.writeHead(200, { 'content-type': 'text/event-stream' }); r.write(': ok\n\n'); ouvintes.add(r); return r.on('close', () => ouvintes.delete(r)); }
  if (rota === 'GET /model') return manda(200, { data: JSON.parse(process.env.OPENCODE_MODELOS ?? '[]') });
  if (rota === 'GET /credential') return manda(200, { data: [{ id: 'c', integrationID: 'copiloto' }] });
  if (rota === 'GET /experimental/usage/limits') return manda(200, { location: {}, data: null });
  if (rota === 'GET /mcp') return manda(200, { data: [...mcps.keys()].filter((k) => k.startsWith(`${pasta}\0`)).map((k) => ({ name: k.split('\0')[1], status: { status: 'connected' } })) });
  const servidor = /^(PUT|DELETE) \/experimental\/mcp\/(\w+)$/.exec(rota);
  if (servidor) { const k = `${pasta}\0${servidor[2]}`; if (servidor[1] === 'PUT') mcps.set(k, corpo.config.url); else mcps.delete(k); anota({ mcp: servidor[1] }); return manda(204); }
  if (rota === 'POST /session') {
    const nova = { id: `ses_${++n}`, fila: [], mcp: /^(\w+)_\*$/.exec(corpo.permissions.at(-1).action)?.[1] };
    nova.url = mcps.get(`${corpo.location.directory}\0${nova.mcp}`);
    sessoes.set(nova.id, nova);
    anota({ sessao: nova.id, modelo: corpo.model, permissoes: corpo.permissions, ferramentas: nova.url ? (await mcp(nova.url, 'tools/list')).tools.map((x) => x.name) : [] });
    return manda(200, { data: { id: nova.id } });
  }
  const [, metodo, id, resto] = /^(\w+) \/(?:experimental\/)?session\/(\w+)(.*)$/.exec(rota) ?? [];
  const esta = sessoes.get(id);
  if (!esta) return manda(404, { _tag: 'NotFound', message: 'not found' });
  if (metodo === 'DELETE' && !resto) { sessoes.delete(id); anota({ apagou: id }); return manda(204); }
  if (resto.startsWith('/instructions')) { anota({ instrucoes: corpo.value }); return corpo.value.length > 60_000 ? manda(413, { _tag: 'InstructionEntryValueTooLargeError', message: 'too large' }) : manda(204); }
  if (resto === '/interrupt') { const rodava = esta.rodando; esta.rodando = false; manda(200, { interrupted: Boolean(rodava) }); if (rodava) diz('session.execution.interrupted', esta, { reason: 'user' }); return; }
  if (resto === '/prompt') {
    anota({ pedido: corpo.text, fotos: corpo.files?.length ?? 0, sessao: id });
    esta.fila.push({ id: `msg_${++n}`, text: corpo.text });
    manda(200, { data: { id: 'x' } });
    if (!esta.rodando) responde(esta).catch((e) => diz('session.execution.failed', esta, { error: { type: 'x', message: e.message } }));
    return;
  }
  manda(404, { message: rota });
});
s.listen(0, '127.0.0.1', () => console.log(`server listening on http://127.0.0.1:${s.address().port}`));
