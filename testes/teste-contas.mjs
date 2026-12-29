// Várias contas da mesma pessoa: arquivos à parte, renovação que não se mistura, a conta de cada pasta e a troca, que começa outra conversa.
import assert from 'node:assert/strict';
import { after, beforeEach, test } from 'node:test';
import { createSign, generateKeyPairSync } from 'node:crypto';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';

const raiz = fs.realpathSync.native(fs.mkdtempSync(path.join(os.tmpdir(), 'newcodex-contas-')));
process.env.USERPROFILE = process.env.HOME = path.join(raiz, 'casa');
const daqui = process.cwd();
after(() => { process.chdir(daqui); fs.rmSync(raiz, { recursive: true, force: true, maxRetries: 10, retryDelay: 300 }); });
globalThis.WebSocket = undefined;
const reais = globalThis.fetch;
const { PASTA, arquivoDe, conta, contaEmUso, gravaJson, leJson, token, usaConta } = await import('../src/provedores/auth.mjs');
const { acha, apaga, contas, entra, fazPadrao, ligaPasta, qual, renomeia } = await import('../src/provedores/contas.mjs');
const openrouter = await import('../src/provedores/openrouter.mjs');
const { Fio } = await import('../src/provedores/rede.mjs');
const { Sessao } = await import('../src/agente/agente.mjs');
const { procuraConversas } = await import('../src/ferramentas/conversas.mjs');
const { ContasNaTela } = await import('../src/tela/contas-tela.mjs');
assert.ok(PASTA.startsWith(raiz), 'o teste não pode tocar no login real');

const login = (nome, mais = {}) => ({ client_id: `c-${nome}`, sub: `s-${nome}`, email: `${nome}@x.com`, access_token: `a-${nome}`, refresh_token: `r-${nome}`, expira: Date.now() + 3.6e6, ...mais });
const TRABALHO = 'aaaa1111';
const duas = (mais) => {
  gravaJson(arquivoDe('main'), { host_id: 'urn:uuid:h', ...login('casa', mais) });
  gravaJson(arquivoDe(TRABALHO), login('work', mais));
  gravaJson(path.join(PASTA, 'contas.json'), { nomes: { [TRABALHO]: 'work' } });
  usaConta(qual());
};
let n = 0;
beforeEach(() => {
  fs.rmSync(PASTA, { recursive: true, force: true });
  usaConta({ id: 'main', nome: '' });
  const p = path.join(raiz, `p${n++}`);
  fs.mkdirSync(path.join(p, 'dentro', 'mais'), { recursive: true });
  process.chdir(p);
  globalThis.fetch = async (url) => { throw new Error(`rede: ${url}`); };
});
const responde = (corpo) => new Response(JSON.stringify(corpo), { status: 200 });

test('uma conta só: o arquivo de sempre, sem índice, sem nome na tela', async () => {
  gravaJson(path.join(PASTA, 'auth.json'), login('casa'));
  assert.deepEqual(qual(), { id: 'main', nome: '' });
  assert.equal(await token(), 'a-casa');
  assert.deepEqual(contas().map((c) => [c.nome, c.email, c.padrao]), [['main', 'casa@x.com', true]]);
  assert.deepEqual(fs.readdirSync(PASTA), ['auth.json']); // nada migrou: a versão antiga continua abrindo
});

test('renovar as duas ao mesmo tempo: cada token no seu arquivo, e a principal guarda os campos que a versão antiga lê', async () => {
  duas({ expira: 0 });
  const pedidos = [];
  globalThis.fetch = async (url, { body }) => {
    const c = body.get('client_id');
    pedidos.push(c);
    assert.equal(body.get('refresh_token'), c.replace('c-', 'r-'));
    await new Promise((ok) => { setTimeout(ok, 40); });
    return responde({ access_token: `novo-${c}`, refresh_token: `r2-${c}`, expires_in: 3600 });
  };
  const work = { id: TRABALHO, nome: 'work' };
  assert.deepEqual(await Promise.all([token(), token(undefined, work), token(undefined, work), token()]), ['novo-c-casa', 'novo-c-work', 'novo-c-work', 'novo-c-casa']);
  assert.deepEqual(pedidos.sort(), ['c-casa', 'c-work']); // o refresh token só vale uma vez
  assert.equal(leJson(path.join(PASTA, 'auth.json')).refresh_token, 'r2-c-casa');
  assert.equal(conta(TRABALHO).refresh_token, 'r2-c-work');
  if (process.platform !== 'win32') assert.equal(fs.statSync(arquivoDe(TRABALHO)).mode & 0o777, 0o600);
});

test('sessão que acabou numa conta não derruba a outra, e o erro diz qual login rodar', async () => {
  duas({ expira: 0 });
  globalThis.fetch = async () => new Response(JSON.stringify({ error: 'invalid_grant' }), { status: 400 });
  await assert.rejects(token(undefined, { id: TRABALHO, nome: 'work' }), /newcodex login --account work/);
  assert.equal(conta(TRABALHO).refresh_token, undefined);
  assert.equal(conta('main').refresh_token, 'r-casa');
});

test('a conta: pedida, da pasta mais próxima, padrão; e --account com nome que não existe lança', async () => {
  duas();
  assert.equal(qual().nome, 'main');
  await ligaPasta('work', 'dentro');
  assert.equal(qual({ pasta: path.join('dentro', 'mais') }).nome, 'work');
  assert.equal(qual().nome, 'main');
  await ligaPasta('main', path.join('dentro', 'mais'));
  assert.equal(qual({ pasta: path.join('dentro', 'mais') }).nome, 'main');
  assert.equal(qual({ pedida: 'WORK' }).id, TRABALHO);
  assert.throws(() => qual({ pedida: 'nada' }), /nada.*main, work/);
  await fazPadrao('work');
  assert.equal(qual().nome, 'work');
  assert.deepEqual((await ligaPasta(undefined, 'dentro')).havia, true);
  assert.deepEqual((await ligaPasta(undefined, 'dentro')).havia, false);
});

test('renomear e apagar: nomes únicos, a em uso não sai, a pasta ligada volta para a padrão', async () => {
  duas();
  await assert.rejects(renomeia('work', 'Main'), /Já existe/);
  await assert.rejects(renomeia('work', '-x'), /Nome de conta/);
  await renomeia('main', 'casa');
  assert.equal(contaEmUso().nome, 'casa');
  await assert.rejects(apaga('casa'), /usando/);
  await ligaPasta('work');
  gravaJson(arquivoDe(TRABALHO, 'openrouter'), { key: 'sk-w' });
  const revogados = [];
  globalThis.fetch = async (url, { body }) => { revogados.push(body.get('token')); return new Response('', { status: 200 }); };
  const r = await apaga('work');
  assert.deepEqual([r.revogado, r.pastas, r.tinhaChave, revogados], [true, [process.cwd()], true, ['r-work']]);
  assert.deepEqual(fs.readdirSync(path.join(PASTA, 'contas')), []);
  assert.deepEqual([qual(), contaEmUso().nome], [{ id: 'main', nome: '' }, '']);
});

test('apagar a principal: o host_id da máquina fica, e a outra passa a ser a que abre', async () => {
  duas();
  usaConta(qual({ pedida: 'work' }));
  globalThis.fetch = async () => new Response('', { status: 200 });
  await apaga('main');
  assert.deepEqual(conta('main'), { host_id: 'urn:uuid:h' });
  assert.deepEqual([contas().map((c) => c.nome), qual().id], [['work'], TRABALHO]);
});

// O login inteiro, com um navegador e uma OpenAI de mentira.
const { publicKey, privateKey } = generateKeyPairSync('rsa', { modulusLength: 2048 });
function openai(email) {
  let nonce;
  const vistos = [];
  const real = fetch;
  const abre = (url) => {
    const p = new URL(url).searchParams;
    vistos.push(p);
    nonce = p.get('nonce');
    setImmediate(() => reais(`${p.get('redirect_uri')}?${new URLSearchParams({ state: p.get('state'), code: 'k', client_id: p.get('client_id') === 'dynamic_agent_client' ? `c-${email}` : p.get('client_id') })}`));
  };
  globalThis.fetch = async (url, o) => {
    if (String(url).endsWith('jwks.json')) return responde({ keys: [{ ...publicKey.export({ format: 'jwk' }), kid: 'k1' }] });
    if (!String(url).endsWith('/oauth/token')) return real(url, o);
    const b64 = (x) => Buffer.from(JSON.stringify(x)).toString('base64url');
    const corpo = `${b64({ alg: 'RS256', kid: 'k1' })}.${b64({ iss: 'https://auth.openai.com', aud: o.body.get('client_id'), nonce, sub: `s-${email}`, email, exp: Date.now() / 1000 + 600 })}`;
    return responde({ access_token: `a-${email}`, refresh_token: `r-${email}`, expires_in: 3600, scope: 'chatgpt.tokens.use.direct', id_token: `${corpo}.${createSign('RSA-SHA256').update(corpo).sign(privateKey, 'base64url')}` });
  };
  return { abre, vistos, avisa() {} };
}


test('login --account: o primeiro de todos vira a principal com esse nome; o segundo ganha arquivo próprio e o mesmo host_id', async () => {
  const um = openai('casa@x.com');
  assert.deepEqual(await entra('personal', um), { email: 'casa@x.com', nova: true, repetida: undefined });
  assert.equal(leJson(path.join(PASTA, 'auth.json')).refresh_token, 'r-casa@x.com');
  assert.deepEqual(contas().map((c) => c.nome), ['personal']);
  const dois = openai('eu@empresa.com');
  await entra('work', dois);
  assert.equal(dois.vistos[0].get('client_id'), 'dynamic_agent_client'); // registro novo, e não o da outra
  assert.equal(dois.vistos[0].get('ext_agent_host_id'), um.vistos[0].get('ext_agent_host_id'));
  assert.equal(conta('main').email, 'casa@x.com');
  assert.deepEqual([contas().map((c) => [c.nome, c.email]), contaEmUso().nome], [[['personal', 'casa@x.com'], ['work', 'eu@empresa.com']], 'personal']);
  // Entrar de novo reaproveita o registro dela; o mesmo e-mail num nome novo é avisado.
  const denovo = openai('eu@empresa.com');
  assert.equal((await entra('work', denovo)).nova, false);
  assert.equal(denovo.vistos[0].get('client_id'), 'c-eu@empresa.com');
  assert.equal((await entra('extra', openai('casa@x.com'))).repetida, 'personal');
});

test('login que falha não deixa conta pela metade', async () => {
  gravaJson(arquivoDe('main'), { host_id: 'h', ...login('casa') });
  const { abre } = openai('x@x.com');
  const real = globalThis.fetch;
  globalThis.fetch = async (url, o) => (String(url).endsWith('/oauth/token') ? new Response('{"error":"server"}', { status: 500 }) : real(url, o));
  await assert.rejects(entra('work', { abre, avisa() {} }));
  assert.deepEqual(contas().map((c) => c.nome), ['main']);
});

test('a chave do OpenRouter é de cada conta', () => {
  duas();
  gravaJson(path.join(PASTA, 'openrouter.json'), { key: 'sk-casa' });
  assert.equal(openrouter.chave(), 'sk-casa');
  usaConta(qual({ pedida: 'work' }));
  assert.equal(openrouter.chave(), undefined);
  assert.equal(openrouter.chave({ id: 'main' }), 'sk-casa');
});

test('uma chamada atrasada sai com a conta da conversa, mesmo depois da troca', async () => {
  duas();
  const fio = new Fio();
  usaConta(qual({ pedida: 'work' }));
  const usadas = [];
  globalThis.fetch = async (url, { headers }) => { usadas.push(headers.authorization); return new Response('data: {"type":"x"}\n\n'); };
  for (const f of [fio, new Fio()]) for await (const e of f.pede({ model: 'm' }, [], [], new AbortController().signal)) void e;
  assert.deepEqual(usadas, ['Bearer a-casa', 'Bearer a-work']);
});

const tela = (sessao) => {
  const t = { blocos: [], sessao, extras: {}, pastas: [], lista: [], modelo: { slug: 'm1' }, base: { slug: 'm1' }, esforco: 'high', poe: (tipo, texto) => t.blocos.push([tipo, texto]),
    trabalha: async (fn) => { try { await fn(new AbortController().signal); } catch (e) { t.poe('erro', e.message); } }, troca: (s) => { t.sessao = s; }, retoma: (id) => { t.sessao = Sessao.abre(id, {}); } };
  return t;
};

test('/account use: começa outra conversa, a de antes fica na conta dela e o /resume volta para ela', async () => {
  duas();
  const s = new Sessao();
  s.guarda({ type: 'message', role: 'user', content: 'segredo pessoal' }, { type: 'reasoning', id: 'r', encrypted_content: 'cifrado' });
  const t = tela(s);
  const c = new ContasNaTela(t, { lista: async () => [{ slug: 'm2', esforcos: [] }] });
  await c.comando('use work', null, () => true);
  assert.deepEqual([contaEmUso().nome, t.sessao.historico, t.sessao.conta.id, t.modelo.slug, t.esforco], ['work', [], TRABALHO, 'm2', undefined]);
  assert.match(t.blocos.at(-1)[1], /conta work[\s\S]*conversa nova/);
  assert.match(await procuraConversas({ query: 'segredo pessoal' }), /Nothing/); // a busca do agente não atravessa contas
  const [velha] = Sessao.lista();
  assert.deepEqual([velha.id, velha.conta, c.de(velha.conta)], [s.id, 'main', 'conta main']);
  await c.retoma(velha);
  assert.deepEqual([contaEmUso().nome, t.sessao.id, t.sessao.historico.length, t.sessao.conta.id], ['main', s.id, 2, 'main']);
  assert.match(await procuraConversas({ query: 'segredo pessoal' }), /segredo/);
  await assert.rejects(c.retoma({ id: 'x', conta: 'sumiu' }), /não está mais aqui/);
});

test('/account use que não consegue listar os modelos deixa tudo como estava', async () => {
  duas();
  const s = new Sessao();
  const t = tela(s);
  await new ContasNaTela(t, { lista: async () => { throw new Error('sem rede'); } }).comando('use work', null, () => true);
  assert.deepEqual([contaEmUso().nome, t.sessao, t.modelo.slug, t.blocos], ['main', s, 'm1', [['erro', 'sem rede']]]);
  await assert.rejects(new ContasNaTela(t).comando('use work here ja', null, () => true), /Use \/account/);
  assert.equal(acha('work').pastas.length, 0);
});

test('conversa de antes das contas é da principal', () => {
  duas();
  fs.mkdirSync(path.join(PASTA, 'sessoes'), { recursive: true });
  fs.writeFileSync(path.join(PASTA, 'sessoes', '2026-01-01.jsonl'), `${JSON.stringify({ cwd: process.cwd() })}\n${JSON.stringify({ type: 'message', role: 'user', content: 'oi' })}\n`);
  assert.equal(Sessao.lista()[0].conta, 'main');
});
