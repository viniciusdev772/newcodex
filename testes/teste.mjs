// Tudo roda contra uma OpenAI falsa (fetch trocado) e uma pasta de usuário temporária.
import assert from 'node:assert/strict';
import { generateKeyPairSync, sign } from 'node:crypto';
import { after, beforeEach, test } from 'node:test';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';

const raiz = fs.realpathSync(fs.mkdtempSync(path.join(os.tmpdir(), 'newcodex-')));
process.env.USERPROFILE = process.env.HOME = path.join(raiz, 'casa');
const projeto = path.join(raiz, 'projeto');
fs.mkdirSync(projeto, { recursive: true });
const antes = process.cwd();
process.chdir(projeto);
after(() => { process.chdir(antes); fs.rmSync(raiz, { recursive: true, force: true, maxRetries: 10, retryDelay: 300 }); });

globalThis.WebSocket = undefined; // os testes usam o caminho HTTP, com fetch falso; nada sai para a rede
const { PASTA, conta, gravaJson, token, validaIdToken } = await import('../src/provedores/auth.mjs');
const { Sessao } = await import('../src/agente/agente.mjs');
const { dentro, edita, limpa, shell, validaArgs } = await import('../src/ferramentas/ferramentas.mjs');
assert.ok(PASTA.startsWith(raiz), 'o teste não pode tocar no login real');

const AUTH = path.join(PASTA, 'auth.json');
const logado = (extra) => gravaJson(AUTH, { client_id: 'c', access_token: 'velho', refresh_token: 'r1', expira: Date.now() + 3.6e6, ...extra });
const sse = (...evs) => new Response(evs.map((e) => `event: ${e.type}\r\ndata: ${JSON.stringify(e)}\r\n\r\n`).join(''));
const feito = (item) => ({ type: 'response.output_item.done', item });
const completo = { type: 'response.completed', response: { usage: { total_tokens: 10 } } };
const fala = { type: 'message', role: 'assistant', content: [{ type: 'output_text', text: 'oi' }] };
const chamada = (call_id, name, args) => ({ type: 'function_call', call_id, name, namespace: 'workspace', arguments: JSON.stringify(args) });

const mudo = { mensagem() {}, texto() {}, raciocinio() {}, aviso() {}, ferramenta() {}, resultado() {}, uso() {}, aprova: async () => 'sim' };
const opcoes = (extra) => ({ modelo: { slug: 'm', contexto: 100_000 }, ui: mudo, auto: () => false, sinal: new AbortController().signal, ...extra });
/** Cada resposta é um Response ou uma função; devolve os corpos que o agente enviou. */
function api(...respostas) {
  const pedidos = [];
  globalThis.fetch = async (url, o) => {
    pedidos.push({ url, auth: o.headers?.authorization, corpo: typeof o.body === 'string' ? JSON.parse(o.body) : Object.fromEntries(o.body ?? []) });
    const r = respostas.shift();
    assert.ok(r, 'chamada inesperada à API');
    return typeof r === 'function' ? r() : r;
  };
  return pedidos;
}
beforeEach(() => logado());

test('turno: ferramenta roda, resultado volta e a sessão reabre igual', async () => {
  fs.writeFileSync('a.txt', 'conteúdo');
  const pedidos = api(sse(feito(chamada('1', 'read_file', { path: 'a.txt' })), completo), sse(feito(fala), completo));
  const s = new Sessao();
  await s.turno('leia', opcoes());
  assert.equal(pedidos[1].corpo.input.at(-1).output, 'conteúdo');
  assert.match(pedidos[0].corpo.input[0].content, /# Environment/);
  assert.equal(pedidos[0].corpo.store, false);
  assert.equal(pedidos[0].corpo.tools[0].type, 'namespace');
  assert.deepEqual(Sessao.abre(s.id).historico, s.historico);
  assert.equal(Sessao.lista()[0].titulo, 'leia');
});

test('grupo com nome reservado pela OpenAI: vai com outro nome, volta com o nosso, e um nome novo na lista dela não para o pedido', async () => {
  fs.writeFileSync('a.txt', 'conteúdo');
  const grupos = (p) => p.corpo.tools.filter((t) => t.type === 'namespace').map((t) => t.name);
  const daWeb = { ...chamada('1', 'web_fetch', { url: 'nada' }), namespace: 'newcodex_web' };
  const busca = { type: 'tool_search_output', call_id: null, tools: [{ type: 'namespace', name: 'web', tools: [] }] };
  const recusa = (n) => Response.json({ error: { message: `Invalid Value: 'tools'. Function '${n}.x' is not allowed in reserved namespace '${n}'.`, param: 'tools' } }, { status: 400 });
  const pedidos = api(sse(feito(busca), feito(daWeb), completo), sse(feito(fala), completo), recusa('music'), sse(feito(fala), completo), recusa('music'));
  const s = new Sessao();
  await s.turno('leia', opcoes());
  assert.ok(grupos(pedidos[0]).includes('newcodex_web') && !grupos(pedidos[0]).includes('web'));
  assert.equal(s.historico.find((i) => i.type === 'function_call').namespace, 'web', 'aqui dentro, e numa conversa antiga, o nome é o nosso');
  assert.equal(pedidos[1].corpo.input.find((i) => i.type === 'function_call').namespace, 'newcodex_web');
  assert.equal(pedidos[1].corpo.input.find((i) => i.type === 'tool_search_output').tools[0].name, 'newcodex_web');
  await s.turno('e agora?', opcoes());
  assert.ok(grupos(pedidos[2]).includes('music'));
  assert.ok(grupos(pedidos[3]).includes('newcodex_music') && !grupos(pedidos[3]).includes('music'));
  await assert.rejects(s.turno('de novo', opcoes()), /reserved namespace 'music'/, 'trocado e recusado outra vez: mostra o erro, sem repetir para sempre');
  assert.equal(pedidos.length, 5);
});

test('conexão que cai no meio é refeita sem sujar o histórico', async () => {
  api(sse(feito(fala)), sse(feito(fala), completo));
  const s = new Sessao();
  await s.turno('oi', opcoes());
  assert.equal(s.historico.length, 4); // instruções, perfil do modelo, pedido e resposta
});

test('limite do plano não é repetido', async () => {
  const pedidos = api(sse({ type: 'response.failed', response: { error: { code: 'subscription_sharing_usage_limit_exceeded' } } }));
  await assert.rejects(new Sessao().turno('oi', opcoes()), /Limite de uso/);
  assert.equal(pedidos.length, 1);
});

test('conversa parada pelo monitor da OpenAI: não insiste, nem antes nem no meio da resposta, e diz o que fazer', async () => {
  const error = { type: 'invalid_request_error', code: 'misalignment_policy_violation', message: 'stopped' };
  for (const passo of [() => Response.json({ error }, { status: 403 }), () => sse({ type: 'response.failed', response: { error } }), () => sse({ type: 'error', error })]) {
    const pedidos = api(passo());
    await assert.rejects(new Sessao().turno('oi', opcoes()), (e) => e.code === error.code && !e.temporario && /\/diff mostra, \/undo volta.*\/new.*\(stopped\)/.test(e.message));
    assert.equal(pedidos.length, 1);
  }
});

test('conta sem busca na web segue sem ela', async () => {
  const erro = { error: { code: 'subscription_sharing_unsupported_capability', param: 'tools[1]', message: 'x' } };
  const pedidos = api(Response.json(erro, { status: 400 }), sse(feito(fala), completo));
  await new Sessao().turno('oi', opcoes());
  assert.deepEqual(pedidos.map((p) => p.corpo.tools.some((t) => t.type === 'web_search')), [true, false]);
});

test('negar impede a execução; interromper responde todas as chamadas', async () => {
  const cria = (id, p) => chamada(id, 'write_file', { path: p, content: 'x' });
  const pedidos = api(sse(feito(cria('1', 'negado.txt')), completo), sse(feito(fala), completo));
  await new Sessao().turno('crie', opcoes({ ui: { ...mudo, aprova: async () => 'faça diferente' } }));
  assert.ok(!fs.existsSync('negado.txt'));
  assert.match(pedidos[1].corpo.input.at(-1).output, /denied.*faça diferente/);

  api(sse(feito(cria('1', 'x1.txt')), feito(cria('2', 'x2.txt')), completo));
  const c = new AbortController();
  const s = new Sessao();
  await assert.rejects(s.turno('crie', opcoes({ sinal: c.signal, ui: { ...mudo, aprova: async () => { c.abort(); return 'sim'; } } })));
  assert.equal(s.historico.filter((i) => i.type === 'function_call_output').length, 2);
  assert.ok(!fs.existsSync('x1.txt') && !fs.existsSync('x2.txt'));
});

test('sessão morta no meio de uma ferramenta volta utilizável, e a compactação corta o passado', () => {
  const s = new Sessao();
  s.guarda({ type: 'message', role: 'user', content: 'antigo' }, { type: 'compaction', encrypted_content: 'z' }, chamada('9', 'shell', {}));
  fs.appendFileSync(s.arquivo, '{"cortad');
  Sessao.abre(s.id);
  assert.deepEqual(Sessao.abre(s.id).historico.map((i) => i.type), ['compaction', 'function_call', 'function_call_output']);
});

test('token: renovações simultâneas usam o refresh token uma vez só', async () => {
  logado({ expira: 0 });
  const pedidos = api(() => Response.json({ access_token: 'novo', refresh_token: 'r2', expires_in: 3600 }));
  assert.deepEqual(await Promise.all([token(), token(), token()]), ['novo', 'novo', 'novo']);
  assert.equal(pedidos.length, 1);
  assert.equal(conta().refresh_token, 'r2');
});

test('token: queda de rede preserva o login, sessão revogada limpa', async () => {
  logado({ expira: 0 });
  api(new Response('', { status: 503 }));
  await assert.rejects(token());
  assert.equal(conta().refresh_token, 'r1');
  api(Response.json({ error: 'invalid_grant' }, { status: 400 }));
  await assert.rejects(token(), /newcodex login/);
  assert.equal(conta().refresh_token, undefined);
  assert.equal(conta().client_id, 'c');
});

test('401 renova o token e repete', async () => {
  const pedidos = api(new Response('{}', { status: 401 }), Response.json({ access_token: 'novo', refresh_token: 'r2', expires_in: 3600 }), sse(feito(fala), completo));
  await new Sessao().turno('oi', opcoes());
  assert.equal(pedidos[2].auth, 'Bearer novo');
});

test('ID token: aceita o certo, recusa nonce, público, validade e assinatura errados', async () => {
  const { publicKey, privateKey } = generateKeyPairSync('rsa', { modulusLength: 2048 });
  const chaves = [{ ...publicKey.export({ format: 'jwk' }), kid: 'k' }];
  const b = (o) => Buffer.from(JSON.stringify(o)).toString('base64url');
  const faz = (extra, alg = 'RS256') => {
    const m = `${b({ alg, kid: 'k' })}.${b({ iss: 'https://auth.openai.com', aud: 'c', nonce: 'n', exp: Date.now() / 1000 + 60, sub: 'u', ...extra })}`;
    return `${m}.${sign('RSA-SHA256', Buffer.from(m), privateKey).toString('base64url')}`;
  };
  const v = (jwt) => validaIdToken(jwt, { clientId: 'c', nonce: 'n', chaves });
  assert.equal((await v(faz())).sub, 'u');
  for (const ruim of [faz({ nonce: 'x' }), faz({ aud: 'x' }), faz({ exp: 1 }), faz({ iss: 'x' }), faz({}, 'none'), `${faz().slice(0, -8)}AAAAAAAA`]) {
    await assert.rejects(v(ruim));
  }
});

test('edição preserva CRLF, não interpreta $& e recusa trecho ambíguo', () => {
  fs.writeFileSync('w.txt', 'a\r\nb\r\na\r\n');
  assert.throws(() => edita({ path: 'w.txt', old_text: 'a', new_text: 'z' }), /2 times/);
  edita({ path: 'w.txt', old_text: 'a\nb', new_text: '$&\nc' });
  assert.equal(fs.readFileSync('w.txt', 'utf8'), '$&\r\nc\r\na\r\n');
  fs.writeFileSync('l.txt', Buffer.from([0x61, 0xe7, 0x61]));
  assert.throws(() => edita({ path: 'l.txt', old_text: 'a', new_text: 'b' }), /UTF-8/);
});

test('caminhos fora do projeto são reconhecidos, inclusive por link', () => {
  fs.mkdirSync(path.join(raiz, 'fora'), { recursive: true });
  fs.symlinkSync(path.join(raiz, 'fora'), 'atalho', 'junction');
  assert.ok(dentro('novo/x.txt') && dentro('..nome'));
  for (const p of ['../fora/x', 'atalho/x', raiz, '\\\\servidor\\pasta']) assert.ok(!dentro(p) || (p[0] === '\\' && process.platform !== 'win32'), p);
});

test('argumentos inválidos e texto que mexe no terminal são barrados', () => {
  assert.throws(() => validaArgs('constructor', '{}'), /unknown/);
  assert.throws(() => validaArgs('shell', '{"command":1}'), /string/);
  assert.throws(() => validaArgs('shell', '{}'), /missing/);
  assert.equal(limpa('rm x\r\x1b[2Kls\u202e').includes('\x1b'), false);
  assert.doesNotMatch(limpa('a\rb\u202e'), /[\r\u202e]/);
});

test('shell: acentos, código de saída, tempo esgotado e processo em segundo plano', async () => {
  const cronometra = async (args) => { const t = Date.now(); return [await shell(args), Date.now() - t]; };
  // O processo de fundo roda em outra pasta para não prender a pasta temporária do teste.
  const fundo = process.platform === 'win32' ? 'Start-Process -NoNewWindow -WorkingDirectory C:\\ ping "-n 12 127.0.0.1"' : 'cd / && sleep 11 &';
  const [eco, saida3, lento, solto] = await Promise.all([{ command: 'echo "ação ✓"' }, { command: 'exit 3' }, { command: 'sleep 30', timeout_s: 2 }, { command: fundo }].map(cronometra));
  const aoVivo = [];
  const inteira = await shell({ command: process.platform === 'win32' ? "'um'; Start-Sleep -Milliseconds 700; 'dois'" : 'echo um; sleep 0.7; echo dois' }, { chamada: 'c', ui: { saida: (c, t) => aoVivo.push([c, t.trim(), Date.now()]) } });
  assert.deepEqual(aoVivo.filter(([, t]) => t).map(([c, t]) => [c, t]), [['c', 'um'], ['c', 'dois']]);
  assert.ok(aoVivo.at(-1)[2] - aoVivo[0][2] > 400, 'a primeira linha tem de chegar antes de o comando acabar');
  assert.match(inteira, /um\s+dois\s+\[exit code 0\]/);
  assert.match(eco[0], /ação ✓\s+\[exit code 0\]/);
  assert.match(saida3[0], /exit code 3/);
  assert.match(lento[0], /timed out/);
  assert.ok(lento[1] < 10_000);
  assert.ok(solto[1] < 9000, 'não pode esperar o processo em segundo plano');
});
