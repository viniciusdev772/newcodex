#!/usr/bin/env node
// O Claude Code de mentira como motor: sem ferramentas próprias, chama as do NewCodex por MCP. A linha "FAZ [[{nome,args}...]...]" diz as rodadas.
import fs from 'node:fs';
import { createInterface } from 'node:readline';

const args = process.argv.slice(2);
if (args[0] === 'auth') process.exit(process.env.MOTOR_SEM_CONTA ? 1 : 0);
const de = (n) => args[args.indexOf(n) + 1];
const url = JSON.parse(fs.readFileSync(de('--mcp-config'), 'utf8')).mcpServers.newcodex?.url;
const sistema = fs.readFileSync(de('--system-prompt-file'), 'utf8');
const sessao = args.includes('--resume') ? de('--resume') : `motor-${process.pid}`;
if (process.env.MOTOR_REGISTRO) fs.appendFileSync(process.env.MOTOR_REGISTRO, `${JSON.stringify({ args, chave: process.env.ANTHROPIC_API_KEY ?? null, sistema: sistema.length, ajustes: JSON.parse(fs.readFileSync(de('--settings'), 'utf8')) })}\n`);
const diz = (m) => process.stdout.write(`${JSON.stringify({ session_id: sessao, ...m })}\n`);
const ev = (event) => diz({ type: 'stream_event', parent_tool_use_id: null, event });
let n = 0;
async function mcp(method, params) {
  const t = await (await fetch(url, { method: 'POST', body: JSON.stringify({ jsonrpc: '2.0', id: ++n, method, params }) })).text();
  return JSON.parse(t.split('\n').find((l) => l.startsWith('data: ')).slice(6)).result;
}
const recebidas = [];
let acorda = () => {};
createInterface({ input: process.stdin }).on('line', (l) => { recebidas.push(JSON.parse(l)); acorda(); }).on('close', () => process.exit(0));
const textoDe = (m) => m.message.content.map((b) => b.text ?? `[${b.type}]`).join('\n');
const comeca = (model = de('--model')) => ev({ type: 'message_start', message: { model, usage: { input_tokens: 10, cache_read_input_tokens: 90 } } });
const acaba = () => { ev({ type: 'message_delta', usage: { output_tokens: 5 } }); ev({ type: 'message_stop' }); };

const ferramentas = url ? (await mcp('tools/list')).tools : [];
diz({ type: 'system', subtype: 'init', model: de('--model') });
for (;;) {
  if (!recebidas.length) await new Promise((ok) => { acorda = ok; });
  const m = recebidas.shift();
  const pedido = textoDe(m);
  const ids = [m.uuid].filter(Boolean);
  const fim = pedido.trimEnd().split('\n').at(-1);
  if (fim === 'limite') { diz({ type: 'rate_limit_event', rate_limit_info: { status: 'rejected', resetsAt: 1798700000 } }); diz({ type: 'result', subtype: 'success', is_error: true, api_error_status: 429, result: 'limit reached' }); continue; }
  if (fim === 'sem conta') { diz({ type: 'result', subtype: 'success', is_error: true, result: 'Not logged in · Please run /login' }); continue; }
  if (process.env.MOTOR_CHEIO && fs.existsSync(process.env.MOTOR_CHEIO)) { fs.rmSync(process.env.MOTOR_CHEIO); diz({ type: 'result', subtype: 'success', is_error: true, terminal_reason: 'prompt_too_long', result: 'Prompt is too long', modelUsage: { [de('--model')]: { contextWindow: 200_000 } } }); continue; }
  let dito = `ouvi: ${fim}`;
  if (fim === 'tudo') dito = JSON.stringify({ pedido, args, sistema, ferramentas: ferramentas.map((f) => f.name), inteiras: ferramentas.filter((f) => f._meta['anthropic/alwaysLoad']).map((f) => f.name) });
  if (fim === 'trava') { comeca(); ev({ type: 'content_block_start', index: 0, content_block: { type: 'text' } }); ev({ type: 'content_block_delta', index: 0, delta: { type: 'text_delta', text: 'comecei' } }); await new Promise(() => {}); }
  const faz = pedido.match(/^FAZ (.+)$/m);
  const saidas = [];
  for (const rodada of faz && !pedido.includes('<conversation_so_far>') ? JSON.parse(faz[1]) : []) {
    comeca();
    ev({ type: 'content_block_start', index: 0, content_block: { type: 'thinking' } });
    ev({ type: 'content_block_delta', index: 0, delta: { type: 'thinking_delta', thinking: 'penso' } });
    ev({ type: 'content_block_stop', index: 0 });
    rodada.forEach((c, k) => {
      ev({ type: 'content_block_start', index: k + 1, content_block: { type: 'tool_use', id: `tu_${++n}`, name: `mcp__newcodex__${c.nome}` } });
      ev({ type: 'content_block_delta', index: k + 1, delta: { type: 'input_json_delta', partial_json: JSON.stringify(c.args) } });
      ev({ type: 'content_block_stop', index: k + 1 });
    });
    acaba();
    // Como o de verdade: as que só leem, juntas; as outras, uma de cada vez.
    const chama = async (c) => (await mcp('tools/call', { name: c.nome, arguments: c.args })).content.map((b) => b.text ?? `[${b.type}]`).join('');
    const soLe = rodada.every((c) => ferramentas.find((f) => f.name === c.nome)?.annotations.readOnlyHint);
    if (soLe) saidas.push(...await Promise.all(rodada.map(chama))); else for (const c of rodada) saidas.push(await chama(c));
    while (recebidas[0]?.priority === 'next') { const r = recebidas.shift(); ids.push(r.uuid); saidas.push(`recado: ${textoDe(r)}`); }
  }
  if (saidas.length) dito = `fim: ${saidas.join(' | ')}`;
  comeca(fim === 'filtro' ? 'claude-opus-4-8' : undefined);
  if (fim === 'procura') { ev({ type: 'content_block_start', index: 0, content_block: { type: 'tool_use', id: 'ts', name: 'ToolSearch' } }); ev({ type: 'content_block_delta', index: 0, delta: { type: 'input_json_delta', partial_json: '{"query":"x"}' } }); ev({ type: 'content_block_stop', index: 0 }); }
  ev({ type: 'content_block_start', index: 0, content_block: { type: 'text' } });
  for (const t of [dito.slice(0, 3), dito.slice(3)]) ev({ type: 'content_block_delta', index: 0, delta: { type: 'text_delta', text: t } });
  ev({ type: 'content_block_stop', index: 0 });
  acaba();
  diz({ type: 'result', subtype: 'success', is_error: false, result: dito, user_message_uuids: ids, modelUsage: { [de('--model')]: { contextWindow: fim === 'janela' ? 200_000 : 1_000_000 } } });
}
