// O número de tokens da conversa: o que o servidor contou, o que se estima do resto e o que isso decide. docs/contexto.md.
import assert from 'node:assert/strict';
import { beforeEach, test } from 'node:test';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';

const raiz = fs.mkdtempSync(path.join(os.tmpdir(), 'newcodex-ctx-'));
process.env.USERPROFILE = process.env.HOME = raiz;
globalThis.WebSocket = undefined;
process.on('exit', () => { process.chdir(os.tmpdir()); fs.rmSync(raiz, { recursive: true, force: true, maxRetries: 5 }); });
const { PASTA, gravaJson } = await import('../src/provedores/auth.mjs');
const { Sessao } = await import('../src/agente/agente.mjs');
const { estima, estimaFerramentas } = await import('../src/agente/estima.mjs');
const { guardadas, pecas } = await import('../src/agente/pecas.mjs');
const { contador } = await import('../src/provedores/qual.mjs');

let n = 0;
beforeEach(() => { const p = path.join(raiz, `p${n++}`); fs.mkdirSync(p); process.chdir(p); gravaJson(path.join(PASTA, 'auth.json'), { client_id: 'c', access_token: 'a', refresh_token: 'r', expira: Date.now() + 864e5 }); });
const feito = (item) => ({ type: 'response.output_item.done', item });
const fim = (total_tokens, id = 'r') => ({ type: 'response.completed', response: { id, model: 'm', usage: total_tokens ? { total_tokens, input_tokens: total_tokens } : {} } });
const fala = (text) => feito({ type: 'message', role: 'assistant', content: [{ type: 'output_text', text }] });
const usa = (name, args) => feito({ type: 'function_call', call_id: `c${Math.random()}`, name, arguments: JSON.stringify(args) });
const resumo = feito({ type: 'compaction', encrypted_content: 'opaco' });
function api(...respostas) { const pedidos = []; globalThis.fetch = async (_, o) => { pedidos.push(JSON.parse(o.body)); const r = respostas.shift(); assert.ok(r, 'chamada inesperada à API'); return r.erro ? Response.json({ error: r.erro }, { status: 400 }) : new Response(r.map((e) => `data: ${JSON.stringify(e)}\n\n`).join('')); }; return pedidos; }
const ui = { mensagem() {}, texto() {}, raciocinio() {}, aviso() {}, ferramenta() {}, resultado() {}, uso() {}, aprova: async () => 'sim' };
const modelo = { slug: 'gpt-6-luna', contexto: 100_000, padrao: 'high' };
const opcoes = (extra) => ({ modelo, ui, auto: () => true, sinal: new AbortController().signal, ...extra });
const cheia = { erro: { code: 'context_length_exceeded', message: 'grande' } };
const msg = (role, content) => ({ type: 'message', role, content });
const compactou = (p) => p.input.at(-1).type === 'compaction_trigger';

test('estimativa: nada do que ocupa a conversa sai de graça, e o que pesa em dobro é contado em dobro', () => {
  const um = (i, slug) => estima([i], slug);
  assert.ok(um({ type: 'reasoning', encrypted_content: 'x'.repeat(8000) }) > 1000, 'o raciocínio cifrado');
  assert.ok(um({ type: 'compaction', encrypted_content: 'x'.repeat(100_000) }) > 8000, 'o resumo do servidor');
  assert.ok(um({ type: 'reasoning', de: 'claude-opus-5-6', bloco: { type: 'thinking', thinking: 'pensando '.repeat(1000), signature: 's' } }, 'claude-opus-5-6') > 2000);
  // Medidos com o o200k_base: [texto, tokens].
  for (const [t, certo] of [['3f2a9c4e-8b1d-4f6a-9e7c-2d5b8a1c6f3e\n'.repeat(50), 1850], ['你好，请帮我修复这个错误。'.repeat(50), 450], ['O carrinho perde os itens quando a página é recarregada. '.repeat(50), 751]]) {
    const e = um(msg('user', t)); assert.ok(e >= certo && e <= certo * 1.8, `${t.slice(0, 20)}: ${e} para ${certo}`);
  }
  assert.ok(um(msg('user', `${' '.repeat(5000)}x`)) < 400, 'espaços seguidos quase não pesam');
  assert.ok(um(msg('user', 'o mesmo texto '.repeat(100)), 'claude-opus-5-6') > um(msg('user', 'o mesmo texto '.repeat(100)), 'gpt-6-luna'));
  const png = (l, a) => { const b = Buffer.alloc(24); b.writeUInt32BE(0x89504e47); b.writeUInt32BE(l, 16); b.writeUInt32BE(a, 20); return { type: 'message', role: 'user', content: [{ type: 'input_image', image_url: `data:image/png;base64,${b.toString('base64')}` }] }; };
  assert.deepEqual([um(png(3840, 2160)), um(png(3840, 2160), 'claude-opus-5-6')], [9800, 4792], 'a imagem pesa pelo tamanho, e em cada modelo de um jeito');
  assert.equal(um({ type: 'reasoning', encrypted_content: 'x'.repeat(8000) }, 'claude-opus-5-6'), 0, 'o que não vai para este modelo não ocupa nada');
  assert.doesNotThrow(() => estima([{ type: 'message', role: 'user', content: null }, { type: 'x' }, { type: 'message', content: [null, 'a'] }]));
  assert.ok(estimaFerramentas([{ name: 'a', tools: [{ name: 'x', description: 'd'.repeat(4000), defer_loading: true }] }], 'gpt-6-luna') < 100, 'a que fica atrás da busca só pesa se usada');
});

test('antes de o servidor contar, as ferramentas entram; depois vale o número dele', async () => {
  const s = new Sessao();
  api([usa('list_dir', {}), fim(0)], [fala('ok'), fim(5000)]);
  await s.turno('oi', opcoes());
  assert.equal(s.contexto, 5000);
  const outra = new Sessao();
  api([fala('ok'), fim(0)]);
  await outra.turno('oi', opcoes());
  assert.ok(outra.contexto > estima(outra.historico, modelo.slug) + 1000, `${outra.contexto}`);
});

test('fechar e reabrir, e desfazer, não perdem o número do servidor', async () => {
  const s = new Sessao();
  api([fala('um'), fim(40_000)], [fala('dois'), fim(60_000)]);
  await s.turno('a', opcoes());
  await s.turno('b', opcoes());
  const aberta = Sessao.abre(s.id);
  assert.equal(aberta.contexto, 60_000);
  await s.desfaz();
  assert.equal(s.contexto, 40_000);
  const p = api([fala('três'), fim(61_000)]);
  await aberta.turno('c', opcoes());
  assert.doesNotMatch(JSON.stringify(p[0].input), /"soma"|"visto"/, 'é do harness: nunca vai ao modelo');
});

test('trocar para quem conta diferente refaz a estimativa, com as ferramentas dele', async () => {
  const s = new Sessao();
  api([fala('um'), fim(50_000)]);
  await s.turno('a', opcoes());
  s.opcoes = { ...s.opcoes, modelo: { slug: 'gpt-6.3-astra', contexto: 100_000 } };
  assert.equal(s.contexto, 50_000, 'o mesmo tokenizador, pelo mesmo caminho');
  s.opcoes = { ...s.opcoes, modelo: { slug: 'claude-opus-5-6', contexto: 1e6 } };
  assert.ok(s.contexto < 50_000 && s.contexto > 0);
  assert.notEqual(contador('openai/gpt-6'), contador('gpt-6-luna'));
  assert.equal(contador('anthropic/claude-opus-5.6'), contador('~anthropic/claude-sonnet-latest'));
});

test('compactar na hora do pedido: ele e as imagens chegam inteiros', async () => {
  const s = new Sessao();
  api([fala('um'), fim(89_000)]);
  await s.turno('a', opcoes());
  const meio = `começo ${'palavra '.repeat(4000)}NO-MEIO ${'palavra '.repeat(4000)}fim`;
  const pedidos = api([resumo, fim(100)], [fala('li'), fim(20_000)]);
  await s.turno([{ type: 'input_text', text: meio }, { type: 'input_image', image_url: 'data:image/png;base64,AAAA' }], opcoes());
  assert.ok(compactou(pedidos[0]));
  assert.doesNotMatch(JSON.stringify(pedidos[0].input), /NO-MEIO/, 'o resumo é do que veio antes');
  assert.deepEqual(pedidos[1].input.at(-1).content, [{ type: 'input_text', text: meio }, { type: 'input_image', image_url: 'data:image/png;base64,AAAA' }]);
  assert.equal(Sessao.abre(s.id).registro.pedidos.length, 2, 'e é contado uma vez só');
});

test('um pedido que sozinho não cabe vai cortado, com a transcrição para o resto', async () => {
  const s = new Sessao();
  const pedidos = api(cheia, [fala('li'), fim(20_000)]);
  await s.turno(`começo ${'palavra '.repeat(60_000)}fim`, opcoes());
  assert.ok(JSON.stringify(pedidos[1].input).length < 60_000);
  assert.match(JSON.stringify(pedidos[1].input), /Full transcript up to here/);
});

test('o que a compactação deixou é medido pelo servidor: ela não se repete a cada passo', async () => {
  const s = new Sessao();
  api([fala('um'), fim(60_000)]);
  await s.turno('a', opcoes({ limite: 50_000 }));
  const passo = [usa('list_dir', {}), fim(48_000)];
  const pedidos = api([resumo, fim(100)], passo, passo, passo, passo, [fala('pronto'), fim(48_500)]);
  await s.turno('b', opcoes({ limite: 50_000 }));
  assert.equal(pedidos.filter(compactou).length, 1);
  assert.equal(s.piso, 48_000);
});

test('encher duas vezes no mesmo pedido: compacta nas duas', async () => {
  const s = new Sessao();
  api([fala('um'), fim(1000)]);
  await s.turno('a', opcoes());
  const pedidos = api(cheia, [resumo, fim(1)], [usa('list_dir', {}), fim(1000)], cheia, [resumo, fim(1)], [fala('pronto'), fim(1000)]);
  await s.turno('b', opcoes());
  assert.equal(pedidos.length, 6);
});

test('um modelo menor que a conversa: quem a leu até aqui faz o resumo', async () => {
  const s = new Sessao();
  api([fala('um'), fim(90_000)]);
  await s.turno('a', opcoes());
  const pedidos = api([resumo, fim(1)], [fala('ok'), fim(1000)]);
  await s.turno('b', opcoes({ modelo: { slug: 'gpt-6-mini', contexto: 40_000, padrao: 'high' } }));
  assert.deepEqual(pedidos.map((p) => p.model), ['gpt-6-luna', 'gpt-6-mini']);
});

test('busca na web: a soma das passadas não vira o tamanho da conversa', async () => {
  const s = new Sessao();
  const pedidos = api([feito({ type: 'web_search_call', action: { type: 'search', query: 'x' } }), fala('achei'), fim(95_000)], [fala('dois'), fim(3000)]);
  await s.turno('a', opcoes());
  assert.ok(s.contexto < 20_000, `${s.contexto}`);
  await s.turno('b', opcoes());
  assert.equal(pedidos.length, 2, 'não compacta à toa');
});

test('o aviso de quanto resta não vai junto de uma peça mantida', () => {
  const h = [{ type: 'function_call', call_id: 'a', name: 'shell', arguments: '{"command":"ls"}', soma: [1, 'm'] }, { type: 'function_call_output', call_id: 'a', output: 'x', resta: 1 }];
  for (const i of guardadas(h, pecas(h))) assert.ok(!('resta' in i) && !('soma' in i));
});
