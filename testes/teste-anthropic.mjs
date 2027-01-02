// O provedor da Anthropic: a conversa traduzida, a resposta em fluxo, a chave, os erros, o preço, os prompts e o Game Dev com os Claude.
import assert from 'node:assert/strict';
import { after, beforeEach, test } from 'node:test';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { spawn } from 'node:child_process';
import { text as leTudo } from 'node:stream/consumers';
import { pathToFileURL } from 'node:url';

const raiz = fs.realpathSync.native(fs.mkdtempSync(path.join(os.tmpdir(), 'newcodex-a-')));
process.env.USERPROFILE = process.env.HOME = path.join(raiz, 'casa');
delete process.env.ANTHROPIC_API_KEY;
globalThis.WebSocket = undefined;
const daqui = process.cwd();
after(() => { process.chdir(daqui); fs.rmSync(raiz, { recursive: true, force: true, maxRetries: 10, retryDelay: 300 }); });
const a = await import('../src/provedores/anthropic.mjs');
const { PASTA, gravaJson, leJson } = await import('../src/provedores/auth.mjs');
const { daAnthropic, doPlano, porUso } = await import('../src/provedores/qual.mjs');
const { Sessao } = await import('../src/agente/agente.mjs');
const { COMANDO_LENTO, PAROU_NO_FILTRO, ehOpus, perfil, perfilDe } = await import('../src/agente/prompts.mjs');
const { afinadoPara, esforcoDe, textoDo } = await import('../src/agente/especial.mjs');
const { destinoDe, nomeDoDestino } = await import('../src/agente/conselheiro.mjs');
const { contas } = await import('../src/provedores/contas.mjs');
const openrouter = await import('../src/provedores/openrouter.mjs');
assert.ok(PASTA.startsWith(raiz), 'o teste não pode tocar no login real');

const ARQ = path.join(PASTA, 'anthropic.json');
const CHAVE = 'chave-falsa-da-anthropic';
let n = 0;
beforeEach(() => {
  const p = path.join(raiz, `p${n++}`);
  fs.mkdirSync(p);
  process.chdir(p);
  delete process.env.ANTHROPIC_API_KEY;
  gravaJson(ARQ, { key: CHAVE });
});

const OPUS = { slug: 'claude-opus-5-6', esforcos: ['low', 'medium', 'high', 'xhigh', 'max'], padrao: 'medium', contexto: 1_000_000, imagens: true };
const SONNET = { ...OPUS, slug: 'claude-sonnet-5-6' };

/** Os eventos de uma mensagem, como a API os manda. */
function fluxo(blocos, { stop = 'end_turn', usage = {}, detalhe } = {}) {
  const evs = [{ type: 'message_start', message: { model: 'claude-opus-5-6', usage: { input_tokens: 100, cache_read_input_tokens: 0, cache_creation_input_tokens: 0, output_tokens: 1 } } }, { type: 'ping' }];
  blocos.forEach((b, index) => {
    const abre = { text: { ...b, text: '' }, thinking: { type: 'thinking', thinking: '', signature: '' }, tool_use: { ...b, input: {} }, server_tool_use: { ...b, input: {} } }[b.type] ?? b;
    if (b.type === 'text') delete abre.citations;
    evs.push({ type: 'content_block_start', index, content_block: abre });
    const d = (delta) => evs.push({ type: 'content_block_delta', index, delta });
    if (b.type === 'text') { for (const c of b.citations ?? []) d({ type: 'citations_delta', citation: c }); d({ type: 'text_delta', text: b.text.slice(0, 3) }); d({ type: 'text_delta', text: b.text.slice(3) }); }
    if (b.type === 'thinking') { d({ type: 'thinking_delta', thinking: '' }); if (b.thinking) d({ type: 'thinking_delta', thinking: b.thinking }); d({ type: 'signature_delta', signature: b.signature }); }
    if (b.type === 'tool_use' || b.type === 'server_tool_use') { const t = b.cru ?? JSON.stringify(b.input); d({ type: 'input_json_delta', partial_json: '' }); d({ type: 'input_json_delta', partial_json: t.slice(0, 5) }); d({ type: 'input_json_delta', partial_json: t.slice(5) }); }
    evs.push({ type: 'content_block_stop', index });
  });
  evs.push({ type: 'message_delta', delta: { stop_reason: stop, ...(detalhe && { stop_details: detalhe }) }, usage: { output_tokens: 50, ...usage } }, { type: 'message_stop' });
  return evs;
}
/** Um servidor falso: cada passo é a lista de eventos, ou uma Response pronta. Guarda o que foi pedido. */
function api(...passos) {
  const pedidos = [];
  globalThis.fetch = async (url, o) => {
    pedidos.push({ url: String(url), headers: o.headers, corpo: o.body && JSON.parse(o.body) });
    const p = passos[pedidos.length - 1] ?? fluxo([{ type: 'text', text: 'fim' }]);
    return p instanceof Response ? p : new Response(p.map((e) => `event: ${e.type}\ndata: ${JSON.stringify(e)}\n\n`).join(''));
  };
  return pedidos;
}
const mudo = { mensagem() {}, texto() {}, raciocinio() {}, aviso() {}, ferramenta() {}, resultado() {}, uso() {}, aprova: async () => 'sim' };
const opcoes = (extra) => ({ modelo: OPUS, ui: mudo, auto: () => true, sinal: new AbortController().signal, ...extra });
const dev = (content) => ({ type: 'message', role: 'developer', content });
const eu = (content) => ({ type: 'message', role: 'user', content });
const ele = (text) => ({ type: 'message', role: 'assistant', content: [{ type: 'output_text', text }] });
const chama = (call_id, name, args = {}) => ({ type: 'function_call', call_id, name, arguments: JSON.stringify(args) });
const saida = (call_id, output) => ({ type: 'function_call_output', call_id, output });
const pensa = (thinking, signature, de = OPUS.slug) => ({ type: 'reasoning', de, bloco: { type: 'thinking', thinking, signature } });
const txt = (m) => m.content.map((b) => b.text ?? '').join('\n');

/** As regras da API que dariam erro 400. */
function valida({ messages, tools = [], system }) {
  assert.equal(messages[0].role, 'user');
  messages.forEach((m, i) => {
    assert.ok(Array.isArray(m.content) && m.content.length, `mensagem ${i} vazia`);
    for (const b of m.content) if (b.type === 'text') assert.ok(b.text.trim(), 'texto em branco');
    const [antes, depois] = [messages[i - 1], messages[i + 1]];
    if (m.role === 'system') { assert.equal(antes.role, 'user'); assert.ok(!depois || depois.role === 'assistant', `sistema fora do lugar em ${i}`); }
    if (m.role === 'assistant') {
      const chamadas = m.content.filter((b) => b.type === 'tool_use').map((b) => b.id);
      if (chamadas.length) assert.deepEqual(depois.content.slice(0, chamadas.length).map((b) => b.tool_use_id).toSorted(), chamadas.toSorted());
      for (const b of m.content) if (b.type === 'tool_use') { assert.equal(typeof b.input, 'object'); assert.match(b.id, /^[\w-]+$/); }
    }
  });
  for (const t of tools) if (!t.type) { assert.match(t.name, /^[\w-]{1,128}$/); assert.equal(t.input_schema.type, 'object'); assert.ok(!('strict' in t)); }
  const marcas = JSON.stringify({ system, messages }).match(/"cache_control"/g)?.length ?? 0;
  assert.ok(marcas + 1 <= 4, 'a API aceita até 4 marcas de cache');
}
const semMarca = (x) => JSON.parse(JSON.stringify(x), (k, v) => (k === 'cache_control' ? undefined : v));

test('de quem é cada modelo', () => {
  assert.deepEqual(['gpt-6.3-astra', 'claude-opus-5-6', 'anthropic/claude-opus-5.6', undefined].map((s) => [doPlano(s), daAnthropic(s), porUso(s)]), [[true, false, false], [false, true, true], [false, false, true], [true, false, false]]);
  assert.deepEqual([destinoDe(OPUS), nomeDoDestino('anthropic'), destinoDe({ slug: 'gpt-6-luna' })], ['anthropic', 'Anthropic', 'openai']);
});

test('chave: confere antes de guardar, recusa a da assinatura, e a do ambiente só vale sem uma guardada', async () => {
  gravaJson(ARQ, {});
  assert.deepEqual([a.chave(), a.modelosDaAnthropic()], [undefined, []]);
  process.env.ANTHROPIC_API_KEY = 'do-ambiente';
  assert.deepEqual([a.chave(), a.doAmbiente(), a.modelosDaAnthropic().map((m) => m.slug)], ['do-ambiente', true, ['claude-opus-5-6', 'claude-sonnet-5-6']]);
  let pedidos = api();
  await assert.rejects(a.conecta('sk-ant-oat' + '01-falso'), /assinatura do Claude/);
  await assert.rejects(a.conecta('duas palavras'), /não parece uma chave/);
  assert.equal(pedidos.length, 0, 'nada foi enviado');
  pedidos = api(new Response(JSON.stringify({ error: { type: 'authentication_error', message: 'invalid x-api-key' } }), { status: 401 }));
  await assert.rejects(a.conecta('errada'), /recusou a sua chave/);
  assert.deepEqual(leJson(ARQ), {}, 'a errada não fica guardada');
  pedidos = api(new Response(JSON.stringify({ data: [{ id: 'claude-sonnet-5-6' }, { id: 'claude-haiku-5-5' }] })));
  assert.deepEqual(await a.conecta(' boa \n'), ['claude-sonnet-5-6']);
  assert.deepEqual([pedidos[0].url, pedidos[0].headers['x-api-key'], pedidos[0].corpo], ['https://api.anthropic.com/v1/models?limit=1000', 'boa', undefined]);
  assert.deepEqual([a.chave(), a.doAmbiente(), a.modelosDaAnthropic().map((m) => m.slug)], ['boa', false, ['claude-sonnet-5-6']]);
  assert.equal(contas()[0].anthropic, true);
  a.sai();
  assert.equal(a.chave(), 'do-ambiente');
});

test('tradução: instruções no começo, avisos no lugar certo, ferramentas aos pares', () => {
  const itens = [dev('núcleo'), dev('perfil'), eu('faça'), pensa('hum', 's1'), ele('vou ler'), chama('call:1', 'read_file', { path: 'a' }), chama('c2', 'shell', { command: 'ls' }),
    saida('call:1', 'A'), saida('c2', ''), dev('[harness] aviso'), eu('e mais isto'), pensa('', 's2'), ele('pronto'), dev('confira'), ele('conferi'), dev('modo novo'), eu('outra coisa')];
  const { system, messages } = a.paraLa(itens);
  valida({ messages });
  assert.deepEqual(system.map((b) => b.text), ['núcleo', 'perfil']);
  assert.deepEqual(messages.map((m) => m.role), ['user', 'assistant', 'user', 'system', 'assistant', 'user', 'system', 'assistant', 'user', 'system']);
  assert.deepEqual(messages[1].content.map((b) => b.type), ['thinking', 'text', 'tool_use', 'tool_use']);
  assert.deepEqual(messages[2].content, [{ type: 'tool_result', tool_use_id: 'call_1', content: [{ type: 'text', text: 'A' }] }, { type: 'tool_result', tool_use_id: 'c2', content: [] }, { type: 'text', text: 'e mais isto' }]);
  assert.match(txt(messages[3]), /^This app received the following while you were working\.\n\[harness\] aviso$/);
  assert.deepEqual(messages[4].content[0], { type: 'thinking', thinking: '', signature: 's2' }, 'o bloco vazio volta como veio');
  assert.deepEqual([txt(messages[5]), txt(messages[6])], ['Continue.', 'confira']);
  assert.deepEqual([txt(messages[8]), txt(messages[9])], ['outra coisa', 'modo novo'], 'o aviso vem depois do pedido, como a API exige');
});

test('tradução: o que já foi enviado sai igual nas chamadas seguintes', () => {
  const itens = [dev('i'), eu('a'), pensa('p', 's'), chama('1', 'shell', { command: 'x' }), saida('1', 'ok'), dev('aviso'), pensa('q', 't'), chama('2', 'shell', { command: 'y' }), saida('2', 'ok'), eu('recado'), dev('w'), ele('fim'), dev('plano'), eu('b'), ele('c')];
  const inteiro = JSON.stringify(a.paraLa(itens).messages);
  for (let k = 2; k < itens.length; k++) {
    if (['message', 'function_call', 'reasoning'].includes(itens[k].type) && itens[k].role !== 'user' && itens[k].role !== 'developer') continue; // uma chamada só sai depois da nossa vez
    const seguinte = itens[k + 1];
    if (seguinte && seguinte.type !== 'reasoning' && seguinte.role !== 'assistant') continue;
    const parte = JSON.stringify(a.paraLa(itens.slice(0, k + 1)).messages).slice(1, -1);
    assert.ok(inteiro.includes(parte), `mudou depois do item ${k}`);
  }
});

test('tradução: histórico de outro provedor, chamada sem resultado, resultado sem chamada, só instruções, e assinatura de outro Claude', () => {
  const { messages } = a.paraLa([dev('i'), eu('x'), { type: 'reasoning', encrypted_content: 'z' }, { type: 'reasoning', de: 'openai/gpt', id: 'r' }, chama('1', 'shell'), chama('2', 'shell'), saida('2', 'b'), saida('9', 'perdida'), { type: 'compaction' }]);
  valida({ messages });
  assert.deepEqual(messages[2].content.map((b) => [b.tool_use_id, Boolean(b.is_error)]), [['1', true], ['2', false]]);
  const so = a.paraLa([dev('i'), dev('ficha')]);
  valida(so);
  assert.deepEqual([so.system.length, txt(so.messages[0])], [2, 'Continue.']);
  valida(a.paraLa([ele('começo copiado'), dev('i'), eu('x')]));
  assert.equal(a.paraLa([eu('x'), pensa('p', 's', 'claude-sonnet-5-6'), ele('y')]).messages[1].content[0].signature, 's');
  const invalido = a.paraLa([eu('x'), { ...chama('1', 'shell'), arguments: '{"a":' }, saida('1', 'erro')]).messages[1].content[0];
  assert.deepEqual(invalido.input, { invalid_json: '{"a":' });
});

test('tradução: imagens, e as grandes demais quando passam de 20', () => {
  const png = (w, h) => { const b = Buffer.alloc(33); b.write('\x89PNG\r\n\x1a\n', 0, 'latin1'); b.writeUInt32BE(13, 8); b.write('IHDR', 12, 'latin1'); b.writeUInt32BE(w, 16); b.writeUInt32BE(h, 20); return `data:image/png;base64,${b.toString('base64')}`; };
  const foto = (w) => ({ type: 'input_image', image_url: png(w, 10) });
  let { messages } = a.paraLa([eu([{ type: 'input_text', text: 'veja' }, foto(3000), { type: 'input_image', image_url: 'https://x.test/a.png' }])]);
  assert.deepEqual(messages[0].content.map((b) => b.source?.type), [undefined, 'base64', 'url']);
  assert.equal(messages[0].content[1].source.media_type, 'image/png');
  ({ messages } = a.paraLa([eu([foto(3500), ...Array.from({ length: 19 }, () => foto(100))]), chama('1', 'view'), saida('1', [foto(3200), foto(2500)])]));
  assert.match(messages[0].content[0].text, /over 3000 pixels/);
  assert.deepEqual(messages[2].content[0].content.map((b) => b.type), ['text', 'image']);
  // Acima do limite de sempre, qualquer que seja o formato: nem uma só pode ir.
  const jpeg = (w) => { const b = Buffer.alloc(80); b.writeUInt32BE(0xffd8ffe1, 0); b.writeUInt16BE(50, 4); b.writeUInt16BE(0xffc2, 54); b.writeUInt16BE(17, 56); b.writeUInt16BE(20, 59); b.writeUInt16BE(w, 61); return b; };
  const gif = (w) => { const b = Buffer.alloc(40); b.write('GIF89a'); b.writeUInt16LE(w, 6); return b; };
  const webp = (w) => { const b = Buffer.alloc(40); b.write('RIFF'); b.write('WEBPVP8X', 8); b.writeUIntLE(w - 1, 24, 3); return b; };
  const url = (tipo, b) => ({ type: 'input_image', image_url: `data:image/${tipo};base64,${b.toString('base64')}` });
  const tipos = (...p) => a.paraLa([eu(p)]).messages[0].content.map((b) => b.type);
  assert.deepEqual(tipos(foto(9000), url('jpeg', jpeg(9000)), url('gif', gif(9000)), url('webp', webp(9000)), url('png', Buffer.alloc(8e6))), Array(5).fill('text'));
  assert.deepEqual(tipos(foto(8000), url('jpeg', jpeg(8000)), url('gif', gif(8000)), url('webp', webp(8000))), Array(4).fill('image'));
  assert.equal(tipos(url('jpeg', jpeg(3500)), ...Array.from({ length: 20 }, () => foto(100)))[0], 'text');
});

test('tradução: um PDF lido vai como documento, e um esquema de MCP que a API recusaria vira um de objeto', async () => {
  const pdf = { type: 'input_file', filename: 'a.pdf', file_data: 'data:application/pdf;base64,JVBERg==' };
  assert.deepEqual(a.paraLa([eu('x'), chama('1', 'read_file'), saida('1', [pdf])]).messages[2].content[0].content, [{ type: 'document', source: { type: 'base64', media_type: 'application/pdf', data: 'JVBERg==' }, title: 'a.pdf' }]);
  const pedidos = api();
  const parameters = [{ anyOf: [{ properties: { id: { type: 'string' } }, required: ['id'] }, { properties: { nome: { type: 'string' } } }] }, {}];
  const tools = [{ type: 'namespace', name: 'mcp_x', tools: parameters.map((p, i) => ({ type: 'function', name: `f${i}`, description: 'd', parameters: p })) }];
  for await (const e of a.pede({ tools }, [eu('x')], undefined, OPUS)) void e;
  assert.deepEqual(pedidos[0].corpo.tools.map((t) => t.input_schema), [{ type: 'object', properties: { id: { type: 'string' }, nome: { type: 'string' } } }, { type: 'object', properties: {} }]);
});

test('uma chamada por vez, quando quem pede quer assim, e compactar sem resumo avisa', async () => {
  const pedidos = api();
  const tools = [{ type: 'namespace', name: 'window', tools: [{ type: 'function', name: 'act', description: 'd', parameters: { type: 'object', properties: {} } }] }];
  for await (const e of a.pede({ tools, parallel_tool_calls: false }, [eu('x')], undefined, OPUS)) void e;
  assert.deepEqual(pedidos[0].corpo.tool_choice, { type: 'auto', disable_parallel_tool_use: true });
  api(fluxo([{ type: 'text', text: 'oi' }]), fluxo([{ type: 'tool_use', id: 't1', name: 'read_file', input: { path: 'a' } }], { stop: 'tool_use' }));
  const s = new Sessao();
  const avisos = [];
  const o = opcoes({ ui: { ...mudo, aviso(t) { avisos.push(t); } } });
  await s.turno('x', o);
  await s.compacta(o);
  s.fecha();
  assert.match(avisos.join('\n'), /o resumo do modelo falhou \(ele não escreveu nada\)/);
});

test('recado escrito com uma busca na web pendente: vai na chamada seguinte, e o pedido não acaba sem ele', async () => {
  fs.writeFileSync('a.txt', 'oi');
  const busca = { type: 'server_tool_use', id: 'srv_1', name: 'web_search', input: { query: 'q' } };
  const achou = { type: 'web_search_tool_result', tool_use_id: 'srv_1', content: [] };
  const pedidos = api(fluxo([busca, { type: 'tool_use', id: 't1', name: 'read_file', input: { path: 'a.txt' } }], { stop: 'tool_use' }), fluxo([achou, { type: 'text', text: 'pronto' }]), fluxo([{ type: 'text', text: 'com o recado' }]));
  const recados = [['use tabs'], []];
  const s = new Sessao();
  await s.turno('procure', opcoes({ recados: () => recados.shift() ?? [] }));
  s.fecha();
  assert.equal(pedidos.length, 3);
  for (const p of pedidos) valida(p.corpo);
  assert.doesNotMatch(JSON.stringify(pedidos[1].corpo.messages), /use tabs/);
  assert.match(txt(pedidos[2].corpo.messages.at(-2)), /use tabs/);
  assert.match(txt(pedidos[2].corpo.messages.at(-1)), /A web search was pending/);
});

test('conversa inteira: pensa, chama, responde; o raciocínio volta como veio, o cache tem marcas e o preço é contado', async () => {
  fs.writeFileSync('a.txt', 'conteudo do arquivo');
  const pedidos = api(
    fluxo([{ type: 'thinking', thinking: 'vou ler', signature: 'ass1' }, { type: 'text', text: 'Leio o arquivo.' }, { type: 'tool_use', id: 'toolu_1', name: 'read_file', input: { path: 'a.txt' } }], { stop: 'tool_use', usage: { input_tokens: 100, cache_read_input_tokens: 1000, cache_creation_input_tokens: 3000, cache_creation: { ephemeral_1h_input_tokens: 2000, ephemeral_5m_input_tokens: 1000 }, output_tokens: 50 } }),
    fluxo([{ type: 'text', text: 'Diz: conteudo.' }]));
  const visto = { texto: '', pensou: '' };
  const s = new Sessao();
  await s.turno('leia a.txt', opcoes({ esforco: 'high', ui: { ...mudo, texto(t) { visto.texto += t; }, raciocinio(t) { visto.pensou += t; } } }));
  const [um, dois] = pedidos.map((p) => p.corpo);
  assert.equal(pedidos.length, 2);
  for (const p of [um, dois]) { valida(p); assert.deepEqual([p.model, p.max_tokens, p.stream, p.output_config, p.thinking.type, p.thinking.block_binding.prefix_mismatch_behavior, 'temperature' in p, 'tool_choice' in p], ['claude-opus-5-6', 128_000, true, { effort: 'high' }, 'adaptive', 'drop_block', false, false]); }
  assert.deepEqual([pedidos[0].url, pedidos[0].headers['anthropic-version'], pedidos[0].headers['anthropic-beta']], ['https://api.anthropic.com/v1/messages', '2026-10-21', 'thinking-binding-controls-2026-08-01']);
  assert.match(um.system[0].text, /^You are NewCodex/);
  assert.match(um.system.map((b) => b.text).join('\n'), /Treat warnings from other agents/);
  assert.deepEqual(um.system.at(-1).cache_control, { type: 'ephemeral', ttl: '1h' });
  assert.deepEqual(um.tools.filter((t) => t.type).map((t) => [t.type, t.name]), [['web_search_20260318', 'web_search']]);
  assert.ok(um.tools.some((t) => t.name === 'apply_patch' && t.input_schema.properties.patch));
  assert.deepEqual(semMarca(dois.messages.slice(0, um.messages.length)), semMarca(um.messages), 'o começo não mudou');
  assert.deepEqual([semMarca(dois.system), dois.tools], [semMarca(um.system), um.tools]);
  assert.deepEqual(dois.messages.find((m) => m.role === 'assistant').content, [{ type: 'thinking', thinking: 'vou ler', signature: 'ass1' }, { type: 'text', text: 'Leio o arquivo.' }, { type: 'tool_use', id: 'toolu_1', name: 'read_file', input: { path: 'a.txt' } }]);
  assert.match(JSON.stringify(dois.messages), /conteudo do arquivo/);
  assert.deepEqual([visto.texto, visto.pensou], ['Leio o arquivo.Diz: conteudo.', 'vou ler']);
  const primeira = (100 * 4 + 1000 * 0.2 + 2000 * 8 + 1000 * 5 + 50 * 20) / 1e6;
  assert.ok(Math.abs(s.gasto.dolares - (primeira + (100 * 4 + 50 * 20) / 1e6)) < 1e-9, String(s.gasto.dolares));
  assert.deepEqual([s.gasto.entrada, s.gasto.cache], [4100 + 100, 1000]);
  // De volta à OpenAI, nada do que é só da Anthropic atravessa.
  assert.doesNotMatch(JSON.stringify(openrouter.paraLa(s.historico, { slug: 'x/y' })), /ass1|bloco|claude/);
  s.fecha();
});

test('busca na web: pausa e continua sozinha, com citações e resultados de volta', async () => {
  const uso = { type: 'server_tool_use', id: 'srv_1', name: 'web_search', input: { query: 'godot' } };
  const achou = { type: 'web_search_tool_result', tool_use_id: 'srv_1', content: [{ type: 'web_search_result', url: 'https://x.test', encrypted_content: 'enc' }] };
  const cita = { type: 'web_search_result_location', url: 'https://x.test', encrypted_index: 'i', cited_text: 'c' };
  const pedidos = api(fluxo([uso, achou], { stop: 'pause_turn', usage: { server_tool_use: { web_search_requests: 1 } } }), fluxo([{ type: 'text', text: 'Achei.', citations: [cita] }]), fluxo([{ type: 'text', text: 'sim' }]));
  const s = new Sessao();
  await s.turno('procure', opcoes());
  assert.equal(pedidos.length, 2);
  assert.deepEqual(pedidos[1].corpo.messages.at(-1), { role: 'assistant', content: [uso, achou] });
  assert.ok(s.gasto.dolares > 0.01, 'a busca também custa');
  await s.turno('certeza?', opcoes());
  valida(pedidos[2].corpo);
  assert.deepEqual(semMarca(pedidos[2].corpo.messages[1].content), [uso, achou, { type: 'text', text: 'Achei.', citations: [cita] }]);
  s.fecha();
  // Busca pendente junto de uma ferramenta nossa: a resposta só pode ter resultados, e o resto vai na volta seguinte.
  const { messages } = a.paraLa([eu('x'), { type: 'web_search_call', de: OPUS.slug, bloco: uso }, chama('1', 'shell'), saida('1', 'ok'), eu('recado'), dev('aviso'), ele('y'), eu('z')]);
  valida({ messages });
  assert.deepEqual(messages[2].content.map((b) => b.type), ['tool_result']);
  assert.deepEqual([txt(messages[4]), txt(messages[5])], ['recado\nz', 'aviso']);
});

test('fim que não é resposta: recusa, corte, conversa cheia e conexão caída', async () => {
  const roda = async (...passos) => { const pedidos = api(...passos); const s = new Sessao(); try { await s.turno('x', opcoes()); return { pedidos, s }; } catch (e) { return { e, pedidos, s }; } finally { s.fecha(); } };
  let r = await roda(fluxo([{ type: 'text', text: 'comecei' }], { stop: 'refusal', detalhe: { type: 'refusal', category: 'cyber' } }));
  assert.match(r.e.message, /filtro de segurança.*categoria: cyber/);
  assert.equal(r.pedidos.length, 1, 'não insiste');
  assert.ok(r.s.gasto.dolares > 0);
  r = await roda(fluxo([{ type: 'text', text: 'meio' }], { stop: 'max_tokens' }));
  assert.match(r.e.message, /max_tokens/);
  const pedidos = api(fluxo([{ type: 'text', text: 'oi' }]), fluxo([], { stop: 'model_context_window_exceeded' }), fluxo([{ type: 'text', text: 'resumo' }]), fluxo([{ type: 'text', text: 'segui' }]));
  const s = new Sessao();
  await s.turno('x', opcoes()); await s.turno('e agora?', opcoes()); s.fecha();
  assert.match(JSON.stringify(pedidos[3].corpo.system), /The summary you wrote right before this point\\nresumo/);
  assert.match(JSON.stringify(pedidos[3].corpo.messages.at(-1)), /e agora\?/, 'o pedido que ele não tinha lido volta inteiro');
  valida(pedidos[3].corpo);
});

test('erros: o que espera, o que tenta de novo e o que só você resolve', () => {
  const e = (status, type, message = 'm', cab = {}) => a.erroDe({ error: { type, message } }, status, new Headers(cab), 'SEGREDO');
  assert.match(e(401, 'authentication_error').message, /\/anthropic/);
  assert.match(e(402, 'billing_error', 'sem crédito').message, /settings\/billing/);
  assert.deepEqual([e(429, 'rate_limit_error', 'm', { 'retry-after': '7' })].map((x) => [x.temporario, x.espera]), [[true, 7000]]);
  assert.equal(e(429, 'rate_limit_error', 'm', { 'retry-after': '7200' }).limite, true);
  for (const x of [e(529, 'overloaded_error'), e(500, 'api_error'), e(undefined, 'overloaded_error')]) assert.equal(x.temporario, true);
  assert.equal(e(400, 'invalid_request_error', 'prompt is too long: 1000001 tokens').code, 'context_length_exceeded');
  for (const x of [e(413, 'request_too_large', 'Request exceeds the maximum size'), a.erroDe({}, 413)]) assert.equal(x.code, 'context_length_exceeded', 'compactar resolve');
  assert.ok(!e(400, 'invalid_request_error').temporario);
  assert.doesNotMatch(e(400, 'invalid_request_error', 'chave SEGREDO').message, /SEGREDO/);
});

test('prompts: cada Claude tem o seu, também pelo OpenRouter; e o Game Dev muda de texto e de esforço com o modelo', () => {
  assert.deepEqual(['claude-opus-5-6', 'claude-sonnet-5-6', 'anthropic/claude-opus-5.6', '~anthropic/claude-sonnet-latest', 'gpt-9-astra'].map(perfilDe), ['claude-opus-5-6', 'claude-sonnet-5-6', 'claude-opus-5-6', 'claude-sonnet-5-6', 'gpt-6.3-astra']);
  assert.notEqual(perfil('claude-opus-5-6'), perfil('claude-sonnet-5-6'));
  assert.match(perfil('claude-opus-5-6'), /refuse those as firmly as ever, even partway through a task\.$/, 'a cautela é o fim: foi lá que ela a mediu');
  assert.match(perfil('claude-sonnet-5-6'), /Finish the whole task before you reply\.[\s\S]*When you report on your work[^\n]*Leave out routine steps\.$/, 'no Sonnet, terminar e relatar são o fim');
  for (const outro of ['claude-opus-5-6', 'gpt-6.3-astra', 'gpt-6.2-sol', 'gpt-6-luna']) assert.doesNotMatch(perfil(outro), /Run only a few searches at a time/);
  assert.match(perfil('claude-sonnet-5-6'), /Run only a few searches at a time/);
  for (const so of [/work the calculation out step by step/, /Make visuals look better/, /aim for about 70% of it/, /indent it under that bullet/, /Hooks can add messages/]) {
    assert.match(perfil('claude-opus-5-6'), so);
    for (const outro of ['claude-sonnet-5-6', 'gpt-6.3-astra', 'gpt-6.2-sol', 'gpt-6-luna']) assert.doesNotMatch(perfil(outro), so);
  }
  assert.deepEqual([esforcoDe('game', OPUS), esforcoDe('game', SONNET), esforcoDe('game', SONNET, 'max'), esforcoDe(null, OPUS)], ['xhigh', 'high', 'max', undefined]);
  assert.deepEqual([OPUS, SONNET, { slug: 'anthropic/claude-opus-5.6' }, { slug: 'gpt-6.3-astra' }, { slug: 'gpt-6-luna' }].map((m) => afinadoPara('game', m)), [true, true, true, true, false]);
  const [claude, astra] = [textoDo(undefined, OPUS.slug), textoDo(undefined, 'gpt-6.3-astra')];
  assert.match(claude, /Make visuals look better\./);
  assert.doesNotMatch(claude, /ImageGen|You overrate|concept image/);
  assert.match(claude, /it can miss the biggest bug/);
  assert.match(astra, /ImageGen[\s\S]*You overrate/);
  assert.doesNotMatch(textoDo({ papel: 'implement' }, OPUS.slug), /fresh explore agent/);
  assert.ok(claude.length < 2200, String(claude.length));
});

test('Game Dev com o Claude: o texto dele e a play_game vão na chamada; trocar de modelo acrescenta, sem reescrever', async () => {
  const pedidos = api();
  const s = new Sessao();
  await s.turno('um jogo', opcoes({ especial: 'game', esforco: 'xhigh' }));
  await s.turno('mais', opcoes({ especial: 'game', modelo: SONNET, esforco: 'high' }));
  const [um, dois] = pedidos.map((p) => p.corpo);
  valida(um); valida(dois);
  assert.match(JSON.stringify(um.system), /Game Dev mode is ON/);
  assert.ok(um.tools.some((t) => t.name === 'play_game'));
  assert.deepEqual(semMarca(dois.system), semMarca(um.system));
  assert.match(txt(dois.messages.find((m) => m.role === 'system')), /Finish the whole task before you reply/);
  s.fecha();
});

test('contexto que resta: escrito no fim do resultado para os Claude, sempre igual, e fora do que vai à OpenAI', async () => {
  const pedidos = api(fluxo([{ type: 'tool_use', id: 't1', name: 'shell', input: { command: 'echo oi' } }], { stop: 'tool_use' }));
  const s = new Sessao();
  await s.turno('rode', opcoes({ limite: 100_000 }));
  const resultado = () => pedidos.at(-1).corpo.messages.flatMap((m) => m.content).find((b) => b.type === 'tool_result');
  const dito = JSON.stringify(resultado().content);
  assert.match(dito, /\[context: about [6-9]\dk tokens left before this conversation is summarized\]/);
  await s.turno('mais', opcoes({ limite: 100_000 }));
  assert.equal(JSON.stringify(resultado().content), dito);
  const { comResta } = openrouter;
  assert.deepEqual([comResta({ output: 'x' }), comResta({ output: [1], resta: 5 }).length], ['x', 2]);
  s.fecha();
});

test('comando lento: o lembrete vai só para o Opus, sozinho, e não a cada comando', async () => {
  const lento = (id) => fluxo([{ type: 'tool_use', id, name: 'shell', input: { command: 'echo oi' } }], { stop: 'tool_use' });
  const roda = async (modelo) => {
    const pedidos = api(lento('t1'), lento('t2'));
    const s = new Sessao();
    const relogio = Date.now;
    const { shell } = (await import('../src/ferramentas/ferramentas.mjs')).FERRAMENTAS;
    const { executa } = shell;
    let soma = 0;
    Date.now = () => relogio() + soma;
    shell.executa = async (...x) => { const r = await executa(...x); soma += 20_000; return r; };
    try { await s.turno('rode', opcoes({ modelo })); } finally { Date.now = relogio; shell.executa = executa; s.fecha(); }
    return pedidos.at(-1).corpo.messages.filter((m) => m.role === 'system').map(txt).filter((t) => t.includes(COMANDO_LENTO));
  };
  assert.deepEqual(await roda(OPUS), [COMANDO_LENTO], 'uma vez por minuto, e sem frase de abertura');
  assert.deepEqual(await roda(SONNET), []);
  assert.deepEqual(['claude-opus-5-6@plan', 'anthropic/claude-opus-5.6', 'anthropic/claude-haiku-5.5', 'gpt-6.3-astra'].map(ehOpus), [true, true, false, false], 'por qualquer caminho, e só ele');
});

test('Opus: depois de um passo de quase 5 minutos, o cache da conversa passa a durar 1 hora; no Sonnet, não', async () => {
  const roda = async (modelo) => {
    const pedidos = api(fluxo([{ type: 'tool_use', id: 't1', name: 'shell', input: { command: 'echo oi' } }], { stop: 'tool_use' }));
    const s = new Sessao();
    const relogio = Date.now;
    const { shell } = (await import('../src/ferramentas/ferramentas.mjs')).FERRAMENTAS;
    const { executa } = shell;
    let soma = 0;
    Date.now = () => relogio() + soma;
    shell.executa = async (...x) => { const r = await executa(...x); soma += 280_000; return r; };
    try { await s.turno('rode', opcoes({ modelo })); } finally { Date.now = relogio; shell.executa = executa; s.fecha(); }
    pedidos.forEach((p) => valida(p.corpo));
    return pedidos.map(({ corpo }) => [corpo.cache_control.ttl, ...corpo.messages.flatMap((m) => m.content).filter((b) => b.cache_control).map((b) => b.cache_control.ttl)]);
  };
  assert.deepEqual(await roda(OPUS), [[undefined], ['1h', '1h']]);
  assert.deepEqual(await roda(SONNET), [[undefined], [undefined, undefined]]);
});

test('Opus: um filtro parou a resposta, e o próximo passo sabe disso sem que a nota passe por pedido seu', async () => {
  const roda = async (modelo) => {
    const pedidos = api(fluxo([{ type: 'text', text: 'comecei' }], { stop: 'refusal' }), fluxo([{ type: 'text', text: 'certo' }]));
    const s = new Sessao();
    await assert.rejects(s.turno('primeiro', opcoes({ modelo })), /filtro de segurança/);
    await s.turno('segundo', opcoes({ modelo }));
    s.fecha();
    const { corpo } = pedidos.at(-1);
    valida(corpo);
    assert.deepEqual(s.registro.pedidos, ['primeiro', 'segundo']);
    return corpo.messages.filter((m) => m.role === 'user').flatMap((m) => m.content.map((b) => b.text));
  };
  assert.deepEqual(await roda(OPUS), ['primeiro', PAROU_NO_FILTRO, 'segundo']);
  assert.deepEqual(await roda(SONNET), ['primeiro', 'segundo']);
});

test('a lista do plano falhou: segue no modelo de sempre, em vez de passar para um Claude pago sem você escolher', async () => {
  const casa = path.join(raiz, 'casa-sem-lista');
  gravaJson(path.join(casa, '.newcodex', 'auth.json'), { client_id: 'c', access_token: 'a', refresh_token: 'r', expira: Date.now() + 3.6e6 });
  gravaJson(path.join(casa, '.newcodex', 'config.json'), { modelo: 'gpt-6-luna', idioma: 'pt-BR' });
  const falsa = path.join(raiz, 'sem-lista.mjs');
  fs.writeFileSync(falsa, `globalThis.WebSocket = undefined;
globalThis.fetch = async (url, o) => {
  if (String(url).includes('/models')) return new Response('{}', { status: 403 });
  console.error('PEDIU ' + new URL(url).host + ' ' + JSON.parse(o.body).model);
  return new Response('{"error":{"message":"fim do teste"}}', { status: 400 });
};`);
  const roda = (...args) => leTudo(spawn(process.execPath, ['--import', pathToFileURL(falsa).href, path.join(daqui, 'cli.mjs'), 'exec', ...args, 'oi'], { env: { ...process.env, HOME: casa, USERPROFILE: casa, ANTHROPIC_API_KEY: 'do-ambiente' }, stdio: ['ignore', 'pipe', 'pipe'] }).stderr);
  let erros = await roda();
  assert.match(erros, /PEDIU api\.openai\.com gpt-6-luna/);
  assert.doesNotMatch(erros, /anthropic\.com/);
  gravaJson(path.join(casa, '.newcodex', 'openrouter.json'), { key: 'k' });
  gravaJson(path.join(casa, '.newcodex', 'config.json'), { modelo: 'x/y', idioma: 'pt-BR' });
  erros = await roda();
  assert.match(erros, /PEDIU openrouter\.ai x\/y/);
  assert.doesNotMatch(erros, /anthropic\.com/);
  // Um Claude que não está na lista não tem preço aqui: é recusado, em vez de rodar contando zero.
  erros = await roda('--model', 'claude-haiku-5-5');
  assert.match(erros, /Modelo desconhecido: claude-haiku-5-5. Disponíveis: claude-opus-5-6, claude-sonnet-5-6/);
  assert.doesNotMatch(erros, /PEDIU/);
});

test('na tela: /anthropic pede a chave escondida, põe os modelos no /model com preço, e sair devolve o modelo', async () => {
  const { Tui } = await import('../src/tela/tui.mjs');
  const { Tela } = await import('../src/tela/tela.mjs');
  const { stripVTControlCharacters } = await import('node:util');
  gravaJson(ARQ, {});
  const luna = { slug: 'gpt-6-luna', esforcos: ['low', 'high'], padrao: 'low', contexto: 1000 };
  const salvos = [];
  const t = new Tui({ lista: [luna], modelo: luna, auto: false, salva: (c) => salvos.push(c) });
  t.tela = new Tela({ columns: 100, rows: 30, write: () => true });
  t.sessao = { id: 's', turnos: [], edicoes: async () => [], historico: [], registro: { vezes: 0 }, gasto: { entrada: 0, cache: 0, saida: 0, dolares: 0 } };
  const desenha = t.tela.desenha.bind(t.tela);
  t.tela.desenha = (l, ...r) => { t.quadro = l.map(stripVTControlCharacters); desenha(l, ...r); };
  const ve = () => { t.desenha(); return t.quadro.join('\n'); };
  const ate = async (f) => { for (let i = 0; i < 200 && !f(); i++) await new Promise((r) => { setTimeout(r, 5); }); assert.ok(f(), 'não chegou lá'); };
  api(new Response(JSON.stringify({ data: [{ id: OPUS.slug }, { id: SONNET.slug }] })));
  const ligando = t.comando('/anthropic');
  await ate(() => t.menu?.oculto);
  assert.match(ve(), /Chave de API da Anthropic/);
  t.menu.desde = 0; // o menu ignora teclas por um instante depois de abrir
  t.editor.insere('minha-chave-falsa');
  assert.match(ve(), /•{17}/);
  assert.doesNotMatch(ve(), /minha-chave/);
  t.evento({ tecla: 'enter' });
  await ligando;
  assert.equal(leJson(ARQ).key, 'minha-chave-falsa');
  assert.doesNotMatch(JSON.stringify(t.blocos), /minha-chave/);
  await t.comando('/model');
  assert.match(ve(), /claude-opus-5-6\s+US\$ 4 \/ 20 por milhão · contexto de 1,0 mi/);
  t.evento({ tecla: 'esc' });
  await t.comando('/model claude-opus-5-6');
  assert.match(ve(), /claude-opus-5-6 medium · Anthropic US\$/);
  await t.comando('/game on');
  assert.match(t.blocos.at(-1).texto, /claude-opus-5-6, esforço xhigh\. O agente joga o jogo para testar, e isso custa mais/);
  assert.doesNotMatch(t.blocos.at(-1).texto, /afinado/);
  await t.comando('/anthropic');
  t.menu.i = t.menu.itens.length - 1;
  await t.menu.escolhe(t.menu.itens.at(-1));
  assert.deepEqual([leJson(ARQ), t.modelo.slug, t.lista.length], [{}, 'gpt-6-luna', 1]);
  // Com a chave do ambiente, sair da guardada não tira os modelos nem troca o que está em uso.
  gravaJson(ARQ, { key: CHAVE });
  process.env.ANTHROPIC_API_KEY = 'do-ambiente';
  t.lista = [luna, ...a.modelosDaAnthropic()];
  await t.comando('/model claude-opus-5-6');
  await t.comando('/anthropic');
  await t.menu.escolhe(t.menu.itens.at(-1));
  assert.deepEqual([leJson(ARQ), t.modelo.slug, t.lista.length], [{}, 'claude-opus-5-6', 3]);
  // Uma chave nova que não alcança o modelo em uso: ele sai, em vez de falhar no próximo pedido.
  api(new Response(JSON.stringify({ data: [{ id: SONNET.slug }] })));
  const trocando = t.conectaAnthropic();
  await ate(() => t.menu?.oculto);
  t.menu.desde = 0;
  t.editor.insere('so-sonnet');
  t.evento({ tecla: 'enter' });
  await trocando;
  assert.deepEqual([t.modelo.slug, t.lista.map((m) => m.slug)], ['gpt-6-luna', ['gpt-6-luna', 'claude-sonnet-5-6']]);
});
