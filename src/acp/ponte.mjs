// A volta da conversa: um servidor MCP só desta máquina, dentro do próprio NewCodex, por onde um convidado pede permissão e pergunta coisas ao
// modelo. Uma porta para todos, e um endereço secreto por convidado: outro programa da máquina não tem como falar aqui.
import { randomBytes } from 'node:crypto';
import http from 'node:http';
import { VERSAO } from '../versao.mjs';

const TETO = 20e6; // letras de um pedido
const PULSO = 10_000; // ms entre sinais de vida: a pessoa pode demorar para aprovar, e a conexão não pode cair por isso

let servidor = null;
const portas = new Map(); // segredo -> { ferramentas, chama }

async function le(req) {
  let t = '';
  req.setEncoding('utf8');
  for await (const p of req) { t += p; if (t.length > TETO) throw new Error('too large'); }
  return JSON.parse(t);
}

/** O resultado de uma ferramenta nossa, no formato do MCP: texto e imagens. */
function conteudo(r) {
  if (typeof r === 'string') return [{ type: 'text', text: r }];
  return r.flatMap((p) => {
    const [, mimeType, data] = /^data:([^;]+);base64,(.+)$/s.exec(p.image_url ?? '') ?? [];
    return data ? [{ type: 'image', mimeType, data }] : p.text ? [{ type: 'text', text: p.text }] : [];
  });
}

async function responde(m, dono) {
  switch (m.method) {
    case 'initialize': return { protocolVersion: m.params?.protocolVersion ?? '2025-06-18', capabilities: { tools: {} }, serverInfo: { name: 'newcodex', version: VERSAO } };
    case 'ping': return {};
    case 'tools/list': return { tools: dono.ferramentas };
    case 'tools/call': {
      if (!dono.ferramentas.some((f) => f.name === m.params?.name)) return { content: [{ type: 'text', text: `unknown tool: ${m.params?.name}` }], isError: true };
      try { return { content: conteudo(await dono.chama(m.params.name, m.params.arguments ?? {})) }; } catch (e) { return { content: [{ type: 'text', text: `Error: ${e.message}` }], isError: true }; }
    }
    default: throw Object.assign(new Error('Method not found'), { code: -32601 });
  }
}

async function atende(req, res) {
  const fim = (codigo) => res.writeHead(codigo).end();
  const dono = portas.get(/^\/mcp\/([\w-]+)$/.exec(req.url)?.[1]);
  if (!dono || req.headers.host !== `127.0.0.1:${servidor.address().port}` || req.headers.origin) return fim(404); // um site aberto no navegador manda Origin
  if (req.method !== 'POST') return fim(405);
  let m;
  try { m = await le(req); } catch { return fim(400); }
  if (m.hook_event_name) return res.writeHead(200, { 'Content-Type': 'application/json' }).end(JSON.stringify(dono.evento?.(m) ?? {})); // um hook do Claude Code, e não o MCP
  if (m.id === undefined) return fim(202); // aviso: não tem resposta
  res.writeHead(200, { 'Content-Type': 'text/event-stream', 'Cache-Control': 'no-store' });
  res.write(': ok\n\n');
  const pulso = setInterval(() => res.write(': ok\n\n'), PULSO);
  let r;
  try { r = { result: await responde(m, dono) }; } catch (e) { r = { error: { code: e.code ?? -32603, message: e.message } }; }
  clearInterval(pulso);
  res.end(`event: message\ndata: ${JSON.stringify({ jsonrpc: '2.0', id: m.id, ...r })}\n\n`);
}

/** Abre um endereço para um convidado. `ferramentas` no formato do MCP; `chama(nome, args)` devolve texto, ou as partes de um resultado com imagem. `evento(m)` responde aos hooks do Claude Code. */
export async function abrePorta(dono) {
  if (!servidor) {
    const s = http.createServer((q, r) => { atende(q, r).catch(() => r.destroy()); });
    s.requestTimeout = 0;
    await new Promise((ok, nao) => { s.once('error', nao); s.listen(0, '127.0.0.1', ok); });
    if (servidor) s.close(); else { servidor = s; s.unref(); } // dois ao mesmo tempo
  }
  const segredo = randomBytes(24).toString('base64url');
  portas.set(segredo, dono);
  return { url: `http://127.0.0.1:${servidor.address().port}/mcp/${segredo}`,
    fecha() { portas.delete(segredo); if (!portas.size && servidor) { const s = servidor; servidor = null; s.closeAllConnections(); s.close(); } } };
}
