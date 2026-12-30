#!/usr/bin/env node
// Um Claude Code de mentira: lê e escreve stream-json como o de verdade e pede permissão pela ferramenta MCP que recebeu. Sem rede nem modelo.
import fs from 'node:fs';
import { createInterface } from 'node:readline';

const args = process.argv.slice(2);
const de = (n) => args[args.indexOf(n) + 1];
const { url, timeout } = JSON.parse(fs.readFileSync(de('--mcp-config'), 'utf8')).mcpServers.newcodex;
const sessao = args.includes('--resume') ? de('--resume') : `conversa-${process.pid}`;
const diz = (m) => process.stdout.write(`${JSON.stringify({ session_id: sessao, ...m })}\n`);
let n = 0;
async function mcp(method, params) {
  const r = await fetch(url, { method: 'POST', headers: { 'content-type': 'application/json', accept: 'application/json, text/event-stream' }, body: JSON.stringify({ jsonrpc: '2.0', id: ++n, method, params }) });
  const linha = (await r.text()).split('\n').find((l) => l.startsWith('data: '));
  const m = JSON.parse(linha.slice(6));
  if (m.error) throw new Error(m.error.message);
  return m.result;
}
const ferramenta = async (name, a) => (await mcp('tools/call', { name, arguments: a })).content[0].text;
const texto = (t) => { for (const p of [t.slice(0, 4), t.slice(4)]) if (p) diz({ type: 'stream_event', parent_tool_use_id: null, event: { type: 'content_block_delta', index: 0, delta: { type: 'text_delta', text: p } } }); };
async function acao(id, name, input, faz) {
  diz({ type: 'assistant', parent_tool_use_id: null, message: { content: [{ type: 'tool_use', id, name, input }] } });
  const r = JSON.parse(await ferramenta('approve', { tool_name: name, input, tool_use_id: id }));
  let saida = r.message;
  if (r.behavior === 'allow') saida = faz(r.updatedInput ?? input);
  diz({ type: 'user', parent_tool_use_id: null, message: { content: [{ type: 'tool_result', tool_use_id: id, content: saida, is_error: r.behavior !== 'allow' }] } });
  return r;
}

await mcp('initialize', { protocolVersion: '2025-06-18' });
diz({ type: 'system', subtype: 'init', model: 'claude-falso', apiKeySource: process.env.ANTHROPIC_API_KEY ? 'user' : 'none', args });
const regras = fs.readFileSync(de('--append-system-prompt-file'), 'utf8');
const gancho = JSON.parse(fs.readFileSync(de('--settings'), 'utf8')).hooks.SubagentStart[0].hooks[0];
const linhas = createInterface({ input: process.stdin })[Symbol.asyncIterator]();
for (let l; !(l = await linhas.next()).done;) {
  const linha = l.value;
  const { content } = JSON.parse(linha).message;
  const pedido = typeof content === 'string' ? content : content[0].text;
  const fim = pedido.split('\n').at(-1);
  let lidos = [];
  if (fim === 'trava') { texto('travei'); continue; } // diz que recebeu, e nunca termina
  if (fim === 'cai') process.exit(3);
  if (fim === 'erra') { diz({ type: 'result', subtype: 'success', is_error: true, result: 'Invalid API key · Please run /login' }); continue; }
  let dito = `ouvi: ${fim}`;
  if (fim.startsWith('/compact')) { diz({ type: 'system', subtype: 'compact_boundary', compact_metadata: { trigger: 'manual', pre_tokens: 90000 } }); diz({ type: 'result', subtype: 'success', is_error: false, result: '', local_command: 'compact' }); continue; }
  if (fim === 'regras') dito = regras;
  if (fim === 'subagente') dito = await (await fetch(gancho.url, { method: 'POST', body: JSON.stringify({ hook_event_name: 'SubagentStart', agent_type: 'Explore' }) })).text();
  if (fim === 'limite') for (const status of ['allowed', 'allowed_warning', 'allowed_warning', 'rejected']) diz({ type: 'rate_limit_event', rate_limit_info: { status, resetsAt: 1798700000, utilization: 0.9 } });
  if (fim === 'tarefas') diz({ type: 'assistant', parent_tool_use_id: null, message: { content: [{ type: 'tool_use', id: 'td', name: 'TodoWrite', input: { todos: [{ content: 'um', status: 'in_progress', activeForm: 'x' }] } }] } });
  if (fim.startsWith('espera')) { // trabalha até chegar um recado
    texto('comecei');
    const r = JSON.parse((await linhas.next()).value);
    if (fim === 'espera e lê') lidos = [r.uuid];
    else { diz({ type: 'result', subtype: 'success', is_error: false, result: 'comecei', user_message_uuids: ['outro'] }); lidos = [r.uuid]; }
    dito = ` recado: ${r.message.content} ${r.priority}`;
  }
  if (fim.startsWith('escreve ')) { const r = await acao('t1', 'Write', { file_path: `${process.cwd()}/${fim.slice(8)}`, content: 'do convidado\n' }, (i) => { fs.writeFileSync(i.file_path, i.content); return 'ok'; }); dito = r.behavior === 'allow' ? 'escrevi' : `não pude: ${r.message}`; }
  if (fim.startsWith('roda ')) { const r = await acao('t2', 'Bash', { command: fim.slice(5) }, () => 'rodou'); dito = r.behavior === 'allow' ? 'rodei' : `não pude: ${r.message}`; }
  if (fim === 'navega') { const r = await acao('t3', 'WebFetch', { url: 'https://x.test' }, () => 'página'); dito = r.behavior; }
  if (fim === 'pergunta') {
    const r = JSON.parse(await ferramenta('approve', { tool_name: 'mcp__newcodex__ask_model', input: { question: 'qual porta?' }, tool_use_id: 'q' })); // o de verdade também pede para as ferramentas MCP
    dito = r.behavior === 'allow' ? `ele disse: ${await ferramenta('ask_model', { question: 'qual porta?' })}` : 'não deixaram perguntar';
  }
  if (fim === 'ferramentas') dito = (await mcp('tools/list')).tools.map((f) => f.name).join(' ');
  if (fim.startsWith('nossa ')) {
    const [, nome, a] = /^nossa (\S+) (.+)$/.exec(fim);
    dito = JSON.stringify(await mcp('tools/call', { name: nome, arguments: JSON.parse(a) }));
  }
  if (fim === 'recebido') dito = JSON.stringify({ recebido: pedido, imagens: typeof content === 'string' ? 0 : content.length - 1 });
  if (fim === 'ambiente') dito = JSON.stringify({ args, timeout, chave: process.env.ANTHROPIC_API_KEY ?? null, dentro: process.env.CLAUDECODE ?? null, sessao });
  if (pedido.includes('# The subject') || pedido.includes(' said\n')) dito = `penso que sim\n\nSTATUS: ${pedido.includes(' said\n') ? 'agree' : 'open'}`;
  texto(dito);
  diz({ type: 'result', subtype: 'success', is_error: false, result: dito, user_message_uuids: lidos, total_cost_usd: 0.01, usage: { input_tokens: 10, output_tokens: 5 } });
}
