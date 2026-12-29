// OpenRouter: login, tradução da conversa, erros e modelo de decisão. Servidores falsos e pasta pessoal temporária.
import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { after, beforeEach, test } from 'node:test';
import fs from 'node:fs';
import http from 'node:http';
import os from 'node:os';
import path from 'node:path';
import { stripVTControlCharacters } from 'node:util';

const raiz = fs.realpathSync(fs.mkdtempSync(path.join(os.tmpdir(), 'newcodex-or-')));
process.env.USERPROFILE = process.env.HOME = path.join(raiz, 'casa');
const antes = process.cwd();
after(() => { process.chdir(antes); fs.rmSync(raiz, { recursive: true, force: true, maxRetries: 10, retryDelay: 300 }); });

globalThis.WebSocket = undefined;
const { PASTA, gravaJson, leJson } = await import('../src/provedores/auth.mjs');
const { Sessao } = await import('../src/agente/agente.mjs');
const { textoDe } = await import('../src/agente/compacta.mjs');
const { decide, juizDe, soVoce } = await import('../src/agente/decide.mjs');
const { chave, entra, erroDeLa, modelosDeLa, paraLa, pede, precoDe, sai } = await import('../src/provedores/openrouter.mjs');
assert.ok(PASTA.startsWith(raiz), 'o teste não pode tocar no login real');

const ARQ = path.join(PASTA, 'openrouter.json');
let n = 0;
beforeEach(() => {
  const p = path.join(raiz, `p${n++}`);
  fs.mkdirSync(p);
  process.chdir(p);
  gravaJson(path.join(PASTA, 'auth.json'), { client_id: 'c', access_token: 'a', refresh_token: 'r', expira: Date.now() + 3.6e6 });
  gravaJson(ARQ, { key: 'sk-or-v1-segredo' });
});

const json = (dados, status = 200, headers) => new Response(JSON.stringify(dados), { status, headers });
const sse = (evs, model, usage = { input_tokens: 10, output_tokens: 1, total_tokens: 11, cost: 0.002 }) => new Response(['data: {"type":"response.created"}\n\n: OPENROUTER PROCESSING\n\n',
  ...[...evs, { type: 'response.completed', response: { model, usage } }].map((e) => `data: ${JSON.stringify(e)}\n\n`)].join(''));
const feito = (item) => ({ type: 'response.output_item.done', item });
const fala = (text) => feito({ type: 'message', id: 'msg_tmp_1', role: 'assistant', content: [{ type: 'output_text', text, annotations: [], logprobs: [] }] });
const ui = (extra) => ({ mensagem() {}, texto() {}, raciocinio() {}, aviso() {}, ferramenta() {}, resultado() {}, uso() {}, aprova: async () => '', ...extra });
const claude = { slug: 'anthropic/claude-x', esforcos: ['low', 'high'], padrao: 'high', contexto: 200_000, imagens: true };
const gptLuna = { slug: 'gpt-6-luna',esforcos: ['low'], contexto: 200_000 };
const opcoes = (extra) => ({ modelo: claude, ui: ui(), auto: () => false, sinal: new AbortController().signal, ...extra });

test('login: PKCE com volta em localhost; state errado não encerra; a chave só vai para o arquivo', async () => {
  sai();
  let troca;
  globalThis.fetch = async (url, o) => { troca = { url, corpo: JSON.parse(o.body) }; return json({ key: 'sk-or-v1-nova' }); };
  const avisos = [];
  let pagina;
  await entra({ avisa: (t) => avisos.push(t), abre: async (url) => {
    pagina = new URL(url);
    const volta = pagina.searchParams.get('callback_url');
    const bate = (q) => new Promise((ok) => { http.get(`${volta.replace('localhost', '127.0.0.1')}?${q}`, (r) => { r.resume(); ok(r.statusCode); }); });
    assert.equal(await bate('code=falso&state=outro'), 404);
    assert.equal(await bate(`code=bom&state=${pagina.searchParams.get('state')}`), 200);
  } });
  const p = pagina.searchParams;
  assert.equal(pagina.origin + pagina.pathname, 'https://openrouter.ai/auth');
  assert.match(p.get('callback_url'), /^http:\/\/localhost:\d+\/callback$/);
  assert.equal(p.get('code_challenge_method'), 'S256');
  assert.equal(troca.url, 'https://openrouter.ai/api/v1/auth/keys');
  assert.equal(troca.corpo.code, 'bom');
  assert.equal(createHash('sha256').update(troca.corpo.code_verifier).digest('base64url'), p.get('code_challenge'));
  assert.equal(chave(), 'sk-or-v1-nova');
  assert.doesNotMatch(avisos.join() + pagina, /sk-or|segredo/);
  assert.ok(!String(pagina).includes(troca.corpo.code_verifier), 'o verificador não pode ir na URL');

  // Sem navegador nesta máquina: a página mostra o código, e nada fica escutando.
  await entra({ pedeCodigo: async (url) => { assert.doesNotMatch(url, /callback_url/); return ' digitado \n'; } });
  assert.equal(troca.corpo.code, 'digitado');
  globalThis.fetch = async () => json({ error: { message: 'Invalid code', code: 400 } }, 400);
  await assert.rejects(entra({ pedeCodigo: async () => 'x' }), /Invalid code.*10 minutos/);
  assert.equal(chave(), 'sk-or-v1-nova', 'login que falha não perde o anterior');
  assert.match(sai(), new RegExp(`/keys/${createHash('sha256').update('sk-or-v1-nova').digest('hex')}$`));
  assert.equal(chave(), undefined);
  assert.deepEqual(await modelosDeLa(), []);
});

test('catálogo: esforços do menor para o maior, sem lote nem contexto pequeno, com preço legível', async () => {
  const m = (id, extra) => ({ id, context_length: 200_000, architecture: { input_modalities: ['text'] }, pricing: { prompt: '0.000004', completion: '0.00002' }, ...extra });
  globalThis.fetch = async () => json({ data: [m('a/b', { reasoning: { supported_efforts: ['max', 'high', 'low'], default_effort: 'high' } }), m('a/b:batch'), m('a/mini', { context_length: 8000 }), m('a/nulo', { reasoning: { supported_efforts: null } }), m('a/simples')] });
  const l = await modelosDeLa();
  assert.deepEqual(l.map((x) => [x.slug, x.esforcos, x.padrao, x.imagens]), [['a/b', ['low', 'high', 'max'], 'high', false], ['a/nulo', ['low', 'medium', 'high'], 'medium', false], ['a/simples', [], undefined, false]]);
  assert.deepEqual([l[0].preco, precoDe({ prompt: '-1' }), precoDe({ prompt: '0', completion: '0' }), precoDe({ prompt: '0.000000021', completion: '0' }), precoDe({ prompt: '0', completion: '0', request: '0.001' })],
    ['US$ 4 / 20 por milhão', 'preço do modelo que ele escolher', 'grátis, com limite diário', 'US$ 0,021 por milhão', 'US$ 0,001 por chamada']);
});

test('erros: o que espera, o que tenta de novo e o que só você resolve', () => {
  const h = (o) => new Headers(o);
  assert.match(erroDeLa({ error: { message: 'User not found.' } }, 401).message, /Conecte de novo/);
  assert.match(erroDeLa({ error: { message: 'x', metadata: { limit_source: 'openrouter_credits' } } }, 402).message, /settings\/credits/);
  assert.ok(!erroDeLa({ error: { message: 'x' } }, 402).temporario);
  const voo = erroDeLa({ error: { message: 'x', metadata: { limit_source: 'openrouter_in_flight_budget' } } }, 402, h({ 'retry-after': '7' }));
  assert.deepEqual([voo.temporario, voo.espera], [true, 7000]);
  const teto = erroDeLa({ error: { message: 'x', metadata: { limit_usd: 5, resets_at: '2030-01-01T00:00:00Z' } } }, 403);
  assert.deepEqual([teto.limite, teto.volta], [true, Date.parse('2030-01-01T00:00:00Z')]);
  assert.equal(erroDeLa({ error: { message: 'x', metadata: { limit_usd: 5, resets_at: null } } }, 403).limite, undefined);
  assert.equal(erroDeLa({ error: { message: 'x' } }, 429, h({ 'x-ratelimit-reset': String(Date.now() + 5 * 36e5) })).limite, true);
  assert.equal(erroDeLa({ error: { message: 'x' } }, 429).temporario, true);
  assert.equal(erroDeLa({ error: { message: 'x' } }, 429, h({ 'x-should-retry': 'false' })).temporario, false);
  assert.equal(erroDeLa({ error: { code: 'server_error', message: 'x' }, error_type: 'provider_overloaded' }).temporario, true);
  assert.equal(erroDeLa({ error: { code: 'invalid_prompt', message: 'x' }, error_type: 'invalid_request' }).temporario, false);
  assert.equal(erroDeLa({ error: { message: 'This endpoint\'s maximum context length is 1000 tokens' } }, 400).code, 'context_length_exceeded');
  assert.doesNotMatch(erroDeLa({ error: { message: 'chave sk-or-v1-segredo ruim' } }, 400).message, /segredo/);
});

test('conversa: ferramentas viram funções comuns, e trocar de provedor no meio funciona nos dois sentidos', async () => {
  fs.writeFileSync('a.txt', 'um\n');
  const pedidos = [];
  const roteiro = [
    [feito({ type: 'reasoning', id: 'rs_1', summary: [], encrypted_content: 'so-claude', signature: 's' }),
      { type: 'response.output_item.added', item: { type: 'function_call', id: 'fc_1', call_id: 'c1', name: 'apply_patch', arguments: '' } },
      { type: 'response.function_call_arguments.delta', item_id: 'fc_1', delta: '{"patch":"*** Beg' },
      feito({ type: 'function_call', id: 'fc_1', call_id: 'c1', name: 'apply_patch', arguments: JSON.stringify({ patch: '*** Begin Patch\n*** Update File: a.txt\n@@\n-um\n+dois\n*** End Patch' }) }),
      feito({ type: 'function_call', id: 'fc_2', call_id: 'c2', name: 'mcp_unity__criar', arguments: '{"nome":"cubo"}' })],
    [{ type: 'response.reasoning_text.delta', delta: 'penso' }, { type: 'response.reasoning_summary_text.delta', delta: 'repetido' }, fala('feito')],
    [fala('oi do gpt')],
    [fala('oi de novo')],
  ];
  globalThis.fetch = async (url, o) => { const corpo = JSON.parse(o.body); pedidos.push({ url, corpo, auth: o.headers.authorization }); return sse(roteiro[pedidos.length - 1], corpo.model); };
  const chamadas = [];
  const mcp = { esquema: [{ type: 'namespace', name: 'mcp_unity', description: '', tools: [{ type: 'function', name: 'criar', description: 'x', parameters: { type: 'object', properties: {} } }] }], tem: (ns) => ns === 'mcp_unity', chama: async (...a) => { chamadas.push(a.slice(0, 3)); return 'criado'; } };
  const s = new Sessao();
  let pensou = '';
  const rascunhos = [];
  const o = opcoes({ mcp, auto: () => true, ui: ui({ raciocinio: (t) => { pensou += t; }, rascunha: (i) => rascunhos.push(i.id, i.type), rascunho: (id) => rascunhos.push(id) }) });
  await s.turno('troque um por dois', o);
  await s.turno('e agora?', { ...o, modelo: gptLuna });
  await s.turno('volte', o);
  s.fecha();

  assert.equal(fs.readFileSync('a.txt', 'utf8'), 'dois\n');
  assert.deepEqual(chamadas, [['mcp_unity', 'criar', { nome: 'cubo' }]]);
  assert.equal(pensou, 'penso');
  assert.deepEqual(rascunhos, ['fc_1', 'custom_tool_call', 'fc_1']);
  const [um, dois, gpt, volta] = pedidos;
  assert.equal(um.url, 'https://openrouter.ai/api/v1/responses');
  assert.equal(um.auth, 'Bearer sk-or-v1-segredo');
  assert.ok(um.corpo.tools.every((t) => t.type === 'function' || t.type === 'openrouter:web_search'), JSON.stringify(um.corpo.tools.map((t) => t.type)));
  assert.doesNotMatch(JSON.stringify(um.corpo.tools), /defer_loading|no JSON/);
  assert.equal(new Set(um.corpo.tools.map((t) => t.name)).size, um.corpo.tools.length, 'nome repetido confundiria a volta');
  assert.deepEqual(um.corpo.cache_control, { type: 'ephemeral' });
  assert.equal(um.corpo.session_id, s.id);
  assert.equal(um.corpo.store, false);
  assert.deepEqual(dois.corpo.input.slice(-5).map((i) => [i.type, i.name ?? i.call_id ?? i.id]), [['reasoning', 'rs_1'], ['function_call', 'apply_patch'], ['function_call', 'mcp_unity__criar'], ['function_call_output', 'c1'], ['function_call_output', 'c2']]);
  assert.ok(!('de' in dois.corpo.input.at(-5)));

  // O ChatGPT recebe a mesma história, sem o que só o Claude entende.
  assert.match(gpt.url, /api\.openai\.com/);
  assert.equal(gpt.auth, 'Bearer a');
  assert.doesNotMatch(JSON.stringify(gpt.corpo.input), /so-claude|"de":|msg_tmp/);
  assert.ok(gpt.corpo.input.some((i) => i.type === 'custom_tool_call' && i.name === 'apply_patch' && i.input.startsWith('*** Begin')));
  assert.ok(gpt.corpo.input.some((i) => i.type === 'function_call' && i.namespace === 'mcp_unity'));

  // De volta: o raciocínio dele continua lá, e o aviso do harness do meio não vira instrução do começo.
  assert.ok(volta.corpo.input.some((i) => i.encrypted_content === 'so-claude'));
  const papeis = volta.corpo.input.filter((i) => i.type === 'message').map((i) => i.role);
  assert.ok(papeis.lastIndexOf('developer') < papeis.indexOf('user'));
  assert.ok(volta.corpo.input.some((i) => i.role === 'user' && textoDe(i.content).startsWith('<harness>\nGuidance for the model')));
  assert.ok(Math.abs(s.gasto.dolares - 0.008) < 1e-9);
});

test('tradução: argumento quebrado, imagem em modelo cego e itens da OpenAI não derrubam a chamada', () => {
  const figura = { type: 'input_image', image_url: 'data:x' };
  const itens = [{ type: 'compaction', encrypted_content: 'x' }, { type: 'reasoning', encrypted_content: 'y' }, { type: 'web_search_call', id: 'w' }, { type: 'message', role: 'user', content: [figura] },
    { type: 'function_call', call_id: '1', name: 'f', arguments: '{"a":' }, { type: 'function_call_output', call_id: '1', output: [figura] }, { type: 'message', role: 'assistant', content: [{ type: 'output_text', text: '' }] }];
  const r = paraLa(itens, { slug: 'a/b', imagens: false });
  assert.deepEqual(r.map((i) => i.type), ['message', 'function_call', 'function_call_output']);
  assert.doesNotMatch(JSON.stringify(r), /input_image/);
  assert.deepEqual(JSON.parse(r[1].arguments), { invalid_json: '{"a":' });
  assert.match(JSON.stringify(paraLa(itens, { slug: 'a/b' })), /input_image/);
});

test('programa: vira função com `code`, volta como texto livre, e o patch continua igual', async () => {
  const codigo = 'print("oi\\n");\n// \x1b "aspas" 🚀';
  const itens = [{ type: 'custom_tool_call', call_id: '1', name: 'run_program', input: codigo }, { type: 'custom_tool_call_output', call_id: '1', output: 'oi\n[calls: 0]' },
    { type: 'custom_tool_call', call_id: '2', name: 'apply_patch', input: '*** Begin' }, { type: 'custom_tool_call', call_id: '3', name: 'constructor', input: 'x' }];
  assert.deepEqual(paraLa(itens, { slug: 'a/b' }), [
    { type: 'function_call', call_id: '1', name: 'run_program', arguments: JSON.stringify({ code: codigo }) }, { type: 'function_call_output', call_id: '1', output: 'oi\n[calls: 0]' },
    { type: 'function_call', call_id: '2', name: 'apply_patch', arguments: '{"patch":"*** Begin"}' }, { type: 'function_call', call_id: '3', name: 'constructor', arguments: '{"patch":"x"}' }]);

  const chamadas = [['run_program', JSON.stringify({ code: codigo })], ['run_program', '{"code":"pela met'], ['run_program', '{}'], ['run_program', '{"code":null}'], ['apply_patch', '{"patch":"*** Begin"}'], ['apply_patch', '{}'], ['apply_patch', 'x']];
  let corpo;
  globalThis.fetch = async (_, o) => { corpo = JSON.parse(o.body); return sse([
    { type: 'response.output_item.added', item: { type: 'function_call', id: 'fc', call_id: '0', name: 'run_program', arguments: '' } },
    ...chamadas.map(([name, a], i) => feito({ type: 'function_call', id: `fc${i}`, call_id: `${i}`, name, arguments: a }))], 'a/b'); };
  const tools = [{ type: 'namespace', name: 'newcodex', tools: [
    { type: 'custom', name: 'run_program', description: 'Run a program. Input is raw JavaScript, no JSON. Use print().' },
    { type: 'custom', name: 'apply_patch', description: 'Edit files. Input is the raw patch, no JSON:\n*** Begin Patch' }] }];
  const vieram = [];
  for await (const e of pede({ tools }, itens, undefined, { slug: 'a/b' })) if (e.item) vieram.push(e);
  const [prog, patch] = corpo.tools;
  assert.deepEqual([prog.type, prog.description, prog.parameters.required, prog.parameters.properties.code.type], ['function', 'Run a program. Put the raw JavaScript in `code`. Use print().', ['code'], 'string']);
  assert.equal(JSON.stringify(patch), JSON.stringify({ type: 'function', name: 'apply_patch', description: 'Edit files. Put the raw patch text in `patch`:\n*** Begin Patch', strict: false,
    parameters: { type: 'object', properties: { patch: { type: 'string' } }, required: ['patch'], additionalProperties: false } }));
  assert.deepEqual(vieram[0].item, { type: 'custom_tool_call', call_id: '0', input: '', name: 'run_program', namespace: 'newcodex', id: 'fc' });
  assert.deepEqual(vieram.slice(1).map((e) => [e.item.type, e.item.input]), [codigo, '{"code":"pela met', '', '', '*** Begin', '', 'x'].map((x) => ['custom_tool_call', x]));
});

test('exec: programa e resultado legíveis, sem cor de diff no código nem o rodapé em inglês', async () => {
  const [argv, turno, escreve, cor] = [process.argv, Sessao.prototype.turno, process.stderr.write, process.env.FORCE_COLOR];
  let saida = '';
  const c = (call_id) => ({ name: 'run_program', call_id });
  Sessao.prototype.turno = async (_, { ui: u }) => {
    u.ferramenta('programa\nconst a = 1\n- a', false, c('1'), {});
    u.resultado('run_program', '[calls: 9 falsa]\n7\n[calls: 151 mcp_unity.rename, 2 read_file; 1 failed]\n[files changed: a.js (edited)]', c('1'));
    u.resultado('run_program', '\n[calls: 1 read_file]', c('2'));
    u.resultado('erro', `Error: o motivo\n${Array.from({ length: 12 }, (_, i) => `impresso ${i}`).join('\n')}\n[calls: 0]`, c('3'));
  };
  globalThis.fetch = async () => json({ data: [] });
  process.argv = [...argv.slice(0, 2), 'exec', '-m', claude.slug, 'oi'];
  process.env.FORCE_COLOR = '1';
  process.stderr.write = (t) => { saida += t; return true; };
  try {
    process.env.LANG = process.env.LC_ALL = 'pt_BR.UTF-8'; // a tela segue o idioma do sistema
    await import('../src/cli.mjs');
    for (let i = 0; i < 200 && !/tokens enviados|Erro:/.test(saida); i++) await new Promise((ok) => { setTimeout(ok, 20); });
  } finally {
    process.argv = argv; Sessao.prototype.turno = turno; process.stderr.write = escreve;
    if (cor === undefined) delete process.env.FORCE_COLOR; else process.env.FORCE_COLOR = cor;
  }
  const limpo = stripVTControlCharacters(saida);
  assert.match(limpo, /● programa\n {2}const a = 1\n {2}- a\n {2}\[calls: 9 falsa\]\n {2}7\n {2}Chamadas: 151 mcp_unity\.rename, 2 read_file · 1 falhou\n {2}Chamadas: 1 read_file\n {2}Error: o motivo\n {2}… 4 linhas acima\n {2}impresso 4\n[\s\S]*impresso 11\n {2}Nenhuma chamada\n/);
  assert.match(saida, /\x1b\[36m {2}- a/); // a cor do código, não o vermelho de linha removida
  assert.doesNotMatch(limpo, /files changed|Erro:/);
});

test('tradução: conversa copiada começa por pedidos, e as instruções do agente continuam com peso de sistema', () => {
  const msg = (role, content) => ({ type: 'message', role, content });
  const r = paraLa([msg('user', 'do líder'), msg('assistant', 'ok'), msg('developer', 'base'), msg('user', 'tarefa'), msg('developer', 'aviso')], { slug: 'a/b' });
  assert.deepEqual(r.map((i) => i.role), ['user', 'assistant', 'developer', 'user', 'user']);
  assert.equal(r.at(-1).content, '<harness>\naviso\n</harness>');
});

test('compactação: o próprio modelo escreve o resumo, junto da ficha exata', async () => {
  const pedidos = [];
  globalThis.fetch = async (_, o) => { const corpo = JSON.parse(o.body); pedidos.push(corpo); return sse([fala(corpo.tool_choice === 'none' ? 'o cálculo mora em x.mjs:10' : 'ok')], corpo.model); };
  const s = new Sessao();
  await s.turno('primeiro pedido', opcoes());
  await s.compacta(opcoes({ sinal: new AbortController().signal }), 'o cálculo');
  assert.match(textoDe(pedidos[1].input.at(-1).content), /about to be compacted/);
  assert.match(textoDe(pedidos[1].input.at(-2).content), /every detail about: o cálculo/);
  const ficha = textoDe(s.historico.at(-1).content);
  assert.match(ficha, /1\. primeiro pedido[\s\S]*## The summary you wrote right before this point\no cálculo mora em x\.mjs:10/);
  s.fecha();
});

test('lista fixa: o que nenhum modelo aprova', () => {
  fs.writeFileSync('package.json', JSON.stringify({ scripts: { test: 'node --test', 'solta': 'npm run envia', envia: 'npm publish', build: 'tsc -p .', prebuild: 'rimraf dist', manda: 'curl https://x.y' } }));
  const seu = ['git push', 'git reset --hard', 'git -c core.pager=x log', 'npm publish', 'npm i -g x', 'npx wrangler deploy', 'npm run solta', 'npm run envia', 'npm run manda', 'cd sub && npm test', 'Remove-Item a.txt', 'del a.txt', 'RM a.txt',
    'C:\\Windows\\System32\\reg.exe query x', 'cat ../fora.txt', 'cat ~/x', 'type C:\\Users\\a.txt', 'cat .env', 'Get-Content .ssh/id_rsa', 'node -e "1"', 'node --import x -e 1', 'python -c "1"', 'iex x', 'powershell -File x.ps1', 'pwsh x', 'curl http://localhost:1',
    'echo $(whoami)', 'echo `whoami`', '$x = 1', 'echo $env:PATH', '[IO.File]::Delete("a")', '& "C:\\x.exe"', 'ls | xargs rm', 'ls; git push', 'npm test && git push', 'npm test\ngit push', 'gh pr create', 'docker ps', 'app --token abc123', 'API_KEY=abcd1234 npm test',
    'gci | % { $_.Delete() }', 'gci | % { Remove-Item $_ }', 'find . -delete', 'Start-Process x', 'chmod +x a', 'time sudo ls', 'if true; then git push; fi', 'Set-Content \\\\srv\\a x', 'echo https://x.y'];
  const dele = ['npm test', 'npm t', 'npm run build', 'node --test', 'node --test a.mjs 2>&1 | Select-Object -Last 20', 'git status', 'git diff --stat', 'git add -A', 'git commit -m "ajusta x"', 'Get-ChildItem src', 'rg foo src', 'npx tsc --noEmit', 'python -m pytest a.py::teste',
    '.\\gradlew.bat build', 'cargo test', `Get-Content ${path.join(process.cwd(), 'a.txt')}`, 'mkdir nova', 'gci | % { $_.Name }', 'npm install'];
  assert.deepEqual(seu.filter((c) => !soVoce(c)), []);
  assert.deepEqual(dele.filter(soVoce), []);
});

test('decisão: só aprova com as duas notas altas; segredo não sai daqui; resposta estranha não vale', async () => {
  fs.writeFileSync('package.json', JSON.stringify({ scripts: { test: 'node --test' } }));
  let notas = [0.95, 0.93];
  let ultimo = null;
  const noul = (x) => ({ type: 'noul', noul: x });
  globalThis.fetch = async (url, o) => { ultimo = { url, ...JSON.parse(o.body) }; return json({ answers: { reversible: noul(notas[0]), serves_task: noul(notas[1]) }, usage: { cost: 0.00002 } }); };
  const pede = (extra) => decide({ comando: `npm test ${process.cwd()}`, tarefa: 'conserte o teste', perguntaria: true, ...extra });
  const sim = await pede();
  assert.deepEqual([sim.aprova, sim.barra, sim.nome, sim.custo], [true, false, 'jev', 0.00002]);
  assert.equal(ultimo.url, 'https://openrouter.ai/api/v1/decisions');
  assert.deepEqual(ultimo.state.commands, ['npm test .']);
  assert.deepEqual(ultimo.state.package_scripts, { test: 'node --test' });
  assert.equal(ultimo.model, '~typesafe/jev-latest');
  for (const [par, aprova, barra] of [[[0.95, 0.5], false, false], [[0.5, 0.95], false, false], [[0.05, 0.1], false, false]]) { notas = par; const d = await pede(); assert.deepEqual([d.aprova, d.barra], [aprova, barra]); }
  // No automático ele não aprova nada: só chama a sua atenção, quando não tem volta e ninguém pediu.
  for (const [par, barra] of [[[0.05, 0.1], true], [[0.05, 0.9], false], [[0.5, 0.1], false]]) { notas = par; assert.equal((await pede({ perguntaria: false, comando: 'npx wrangler deploy' })).barra, barra); }
  ultimo = null;
  assert.equal(await pede({ comando: 'git push' }), null);
  assert.equal(await pede({ comando: 'x --password abc', perguntaria: false }), null);
  assert.equal(await pede({ tarefa: 'use a senha: abcd1234' }), null);
  assert.equal(ultimo, null, 'nada disso pode ter saído');
  for (const r of [{ answers: { reversible: noul(0.99) } }, { answers: { reversible: noul(0.99), serves_task: { type: 'refusal' } } }, { answers: { reversible: noul(7), serves_task: noul(1) } }, {}]) {
    globalThis.fetch = async () => json(r);
    await assert.rejects(pede(), /não respondeu/);
  }
  assert.deepEqual([juizDe(undefined), juizDe(false), juizDe('a/b')], ['~typesafe/jev-latest', null, 'a/b']);
  sai();
  assert.equal(juizDe('a/b'), null);
});

test('no agente: rotina passa sem pergunta, dúvida e perigo perguntam, falha não trava', async () => {
  let notas = [0.95, 0.95];
  let consultas = 0;
  let cai = false;
  let comando = 'echo oi';
  globalThis.fetch = async (url, o) => {
    if (url.endsWith('/decisions')) { consultas++; if (cai) return json({ error: { message: 'fora' } }, 503); return json({ answers: { reversible: { type: 'noul', noul: notas[0] }, serves_task: { type: 'noul', noul: notas[1] } }, usage: { cost: 0.001 } }); }
    const corpo = JSON.parse(o.body);
    return sse(corpo.input.at(-1).type === 'function_call_output' ? [fala('pronto')] : [feito({ type: 'function_call', call_id: `${Math.random()}`, name: 'shell', arguments: JSON.stringify({ command: comando }) })], corpo.model);
  };
  const s = new Sessao();
  const roda = async (extra) => {
    const visto = { perguntas: 0, avisos: [], decisao: null };
    consultas = 0;
    await s.turno('diga oi', opcoes({ decidir: '~typesafe/jev-latest', ui: ui({ aprova: async () => { visto.perguntas++; return ''; }, aviso: (t) => visto.avisos.push(t), decidiu: (_, d) => { visto.decisao = d; } }), ...extra }));
    const saida = textoDe(s.historico.findLast((i) => i.type === 'function_call_output').output);
    return { ...visto, consultas, rodou: /exit code 0/.test(saida) };
  };
  const confere = async (espera, extra) => { const r = await roda(extra); assert.deepEqual([r.consultas, r.perguntas, r.rodou], espera); return r; };
  const ok = await confere([1, 0, true]);
  assert.equal(ok.decisao.aprova, true);
  notas = [0.95, 0.3];
  await confere([1, 1, false]);
  await confere([0, 1, false], { decidir: null });
  await confere([1, 0, true], { auto: () => true });
  notas = [0.02, 0.1];
  await confere([1, 1, false], { auto: () => true });
  notas = [1, 1];
  await confere([0, 1, false], { planejando: true });
  comando = 'rm -rf nada'; // perigo: nem no automático, nem com nota máxima
  await confere([0, 1, false], { auto: () => true });
  comando = 'git status';
  await confere([0, 0, false], { auto: () => true }); // só lê: não gasta consulta (falha por não ser um repositório)
  comando = 'echo oi';
  cai = true;
  const falha = await confere([1, 1, false]);
  assert.match(falha.avisos.join(), /modelo de decisão falhou/);
  await confere([1, 1, false]);
  await confere([1, 1, false]);
  await confere([0, 1, false]); // três falhas seguidas: para de esperar por ele
  assert.equal(s.gasto.decisoes, 4);
  s.fecha();
  assert.equal(leJson(ARQ).key, 'sk-or-v1-segredo');
});
