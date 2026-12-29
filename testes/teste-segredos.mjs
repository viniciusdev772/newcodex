// Segunda revisão dos segredos: por onde um valor do .env, uma conta ou um comando do projeto ainda escapava.
import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { after, beforeEach, test } from 'node:test';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';

const raiz = fs.realpathSync.native(fs.mkdtempSync(path.join(os.tmpdir(), 'newcodex-s-')));
process.env.USERPROFILE = process.env.HOME = path.join(raiz, 'casa');
const daqui = process.cwd();
after(() => { process.chdir(daqui); fs.rmSync(raiz, { recursive: true, force: true, maxRetries: 10, retryDelay: 300 }); });
globalThis.WebSocket = undefined;
const { PASTA, arquivoDe, gravaJson, usaConta } = await import('../src/provedores/auth.mjs');
const { Sessao } = await import('../src/agente/agente.mjs');
const bench = await import('../src/agente/bench.mjs');
const { decide } = await import('../src/agente/decide.mjs');
const melhor = await import('../src/agente/melhor.mjs');
const { Cofre, cofre } = await import('../src/ferramentas/cofre.mjs');
const { interpreta } = await import('../src/hooks/hooks.mjs');
assert.ok(PASTA.startsWith(raiz), 'o teste não pode tocar no login real');

const CHAVE = 'chave-falsa-51HabcdefGHIJKLMNopqrstuv';
let n = 0;
beforeEach(() => {
  const pasta = path.join(raiz, `p${n++}`); // não o que o mkdirSync devolve: no Windows ele vem como \\?\C:\..., e ali o `cd` do PowerShell falha
  fs.mkdirSync(pasta);
  process.chdir(pasta);
  assert.ok(!process.cwd().startsWith('\\\\?'), process.cwd());
  for (const id of ['main', 'outra']) {
    gravaJson(arquivoDe(id), { client_id: 'c', access_token: `token-${id}`, refresh_token: 'r', expira: Date.now() + 3.6e6 });
    gravaJson(arquivoDe(id, 'openrouter'), { key: `chave-${id}` });
  }
  usaConta({ id: 'main', nome: '' });
  cofre.zera();
});
const poe = (p, texto) => { fs.mkdirSync(path.dirname(path.resolve(p)), { recursive: true }); fs.writeFileSync(p, texto); };
const fala = (text) => [{ type: 'response.output_text.delta', delta: text }, { type: 'response.output_item.done', item: { type: 'message', role: 'assistant', content: [{ type: 'output_text', text }] } }];
const usa = (name, args) => [{ type: 'response.output_item.done', item: { type: 'function_call', call_id: `${Math.random()}`, name, arguments: JSON.stringify(args) } }];
function api(...passos) {
  const pedidos = [];
  globalThis.fetch = async (url, o) => {
    pedidos.push({ corpo: o.body, dono: o.headers.authorization });
    if (String(url).endsWith('/decisions')) return new Response(JSON.stringify({ answers: { reversible: { type: 'noul', noul: 1 }, serves_task: { type: 'noul', noul: 1 } } }));
    return new Response([...passos[pedidos.length - 1] ?? fala('fim'), { type: 'response.completed', response: { model: 'm', usage: {} } }].map((e) => `data: ${JSON.stringify(e)}\n\n`).join(''));
  };
  return pedidos;
}
const mudo = { mensagem() {}, texto() {}, raciocinio() {}, aviso() {}, ferramenta() {}, resultado() {}, uso() {}, aprova: async () => 'sim' };
const opcoes = (extra) => ({ modelo: { slug: 'm' }, ui: mudo, auto: () => true, sinal: new AbortController().signal, ...extra });
/** Nem um pedaço de 12 letras da chave: meio segredo também é vazamento. */
const pedaco = (t) => { for (let i = 0; i + 12 <= CHAVE.length; i++) if (t.includes(CHAVE.slice(i, i + 12))) return CHAVE.slice(i, i + 12); return null; };
const limpo = (pedidos) => { for (const p of pedidos) assert.equal(pedaco(p.corpo), null); };
async function turno(pedido, extra) { const s = new Sessao(); try { await s.turno(pedido, opcoes(extra)); } finally { s.fecha(); } return s; }

test('um .env que ninguém tinha visto: numa pasta escondida, depois de um cd, e achado por uma busca', async () => {
  execFileSync('git', ['init', '-q']);
  poe('.docker/.env', `A=${CHAVE}\n`);
  let p = api(usa('shell', { command: 'cat .docker/.e*' }));
  await turno('oi');
  assert.match(p[1].corpo, /<SECRET:A@\.docker\/\.env>/);
  limpo(p);
  for (const chamada of [usa('shell', { command: 'cd a/b/c/d/e/f; cat .env' }), usa('shell', { command: 'cd a/b/c/d/e/f && cat .env' }), usa('search', { pattern: 'FUNDO=' })]) {
    fs.rmSync('.docker', { recursive: true, force: true });
    cofre.zera();
    poe('a/b/c/d/e/f/.env', `FUNDO=${CHAVE}\n`);
    p = api(chamada);
    await turno('oi');
    const lido = JSON.parse(p[1].corpo).input.find((i) => i.type === 'function_call_output');
    assert.match(JSON.stringify(lido), /<SECRET:FUNDO@a/, `${chamada[0].item.arguments}: ${JSON.stringify(lido)}`); // o corpo inteiro não caberia no erro
    limpo(p);
  }
});

test('o corte nunca vem antes da troca: escolha automática, lembrete do pedido, hook que falhou e comparação do /best', async () => {
  poe('.env', `K=${CHAVE}\n`);
  let p = api(fala('low'));
  await turno(`${'x'.repeat(1980)}${CHAVE}${'y'.repeat(4000)}`, { escolher: { esforco: true }, modelo: { slug: 'm', esforcos: ['low', 'high'], padrao: 'low' } });
  assert.ok(p.length >= 2);
  limpo(p);
  p = api(...Array.from({ length: 41 }, (_, i) => usa('list_dir', { path: '.', depth: i + 1 })));
  await turno(`${'x'.repeat(1480)}${CHAVE}${'y'.repeat(1500)}`);
  assert.ok(p.at(-1).corpo.includes('Checkpoint: 40 steps'));
  limpo(p);
  const hook = interpreta({ evento: 'PreToolUse', falha: 'block' }, { codigo: 1, stdout: '', stderr: `${'a'.repeat(50)}${CHAVE}${'b'.repeat(985)}` });
  assert.equal(pedaco(hook.motivo), null);
  assert.equal(pedaco(await melhor.material('p', [{ i: 0, diff: async () => `${'x'.repeat(39_980)}${CHAVE}zz` }], '')), null);
});

test('a conferência que falhou uma vez não é dada como feita na seguinte: nada sai até ela conseguir', () => {
  poe('.env', `K=${CHAVE}\n`);
  const original = RegExp.escape;
  const c = new Cofre();
  try {
    RegExp.escape = () => { throw new Error('defeito'); };
    for (let i = 0; i < 3; i++) assert.throws(() => c.paraFora({ input: CHAVE }), /não foi enviado/);
    assert.equal(pedaco(c.atualiza().esconde(CHAVE)), null);
  } finally { RegExp.escape = original; }
  assert.deepEqual(c.paraFora({ input: CHAVE }), { input: '<SECRET:K>' });
});

test('uma pasta conhecida que virou ligação em círculo não segura os pedidos', { skip: process.platform === 'win32' }, () => {
  poe('.env', `K=${CHAVE}\n`);
  poe('d/x', '1');
  cofre.perto([path.resolve('d')]);
  fs.rmSync('d', { recursive: true });
  fs.symlinkSync('d', 'd');
  assert.deepEqual(cofre.paraFora({ input: CHAVE }), { input: '<SECRET:K>' });
});

test('a cópia do /best herda o que o projeto esconde, mesmo sem o .env ter ido para ela', () => {
  poe('.env', `K=${CHAVE}\n`);
  const de = JSON.parse(JSON.stringify(cofre.atualiza().paraCopia)); // vai por mensagem entre processos
  process.chdir(fs.mkdirSync(path.join(raiz, `copia${n}`), { recursive: true }));
  const c = new Cofre();
  c.herda(de);
  c.configura({});
  const texto = `a "${CHAVE}" b`;
  assert.equal(c.atualiza({ anda: true }).esconde(texto), 'a "<SECRET:K>" b');
  assert.equal(c.revela(c.esconde(texto)), texto);
  poe('.env', 'OUTRA=um-valor-bem-comprido-daqui\n');
  assert.equal(c.atualiza().esconde(`${CHAVE} um-valor-bem-comprido-daqui`), '<SECRET:K> <SECRET:OUTRA>');
});

test('conselheiro e modelo de decisão usam a conta da conversa, mesmo depois de uma troca', async () => {
  const p = api(fala('siga'));
  const s = new Sessao();
  usaConta({ id: 'outra', nome: 'outra' });
  s.opcoes = opcoes({ turno: {}, conselheiro: { modelo: { slug: 'm' } } });
  await s.aconselha({ pergunta: 'e agora?' }, s.opcoes.sinal);
  await decide({ comando: 'npm test', tarefa: 't', perguntaria: true, conta: s.conta });
  s.fecha();
  assert.deepEqual(p.map((x) => x.dono), ['Bearer token-main', 'Bearer chave-main']);
});

test('bench: nenhum comando de .newcodex/bench.json roda antes do sim, e a que já passa pergunta de novo', async () => {
  execFileSync('git', ['init', '-q']);
  poe('a.txt', 'a');
  const marca = path.join(raiz, 'rodou.txt');
  const tarefas = [{ name: 'a', request: 'r', check: `node -e "require('fs').writeFileSync(process.argv[1], '1')" "${marca}"`, hidden: [] }];
  const candidatos = [{ modelo: { slug: 'm', esforcos: [] } }];
  const vistos = [];
  assert.equal(await bench.corre({ tarefas, candidatos, ms: 60_000, confirma: async (t) => { vistos.push(t); return false; } }), null);
  assert.deepEqual([vistos.length, vistos[0].includes(tarefas[0].check), fs.existsSync(marca)], [1, true, false]);
  vistos.length = 0;
  assert.equal(await bench.corre({ tarefas, candidatos, ms: 60_000, confirma: async (t) => vistos.push(t) === 1 }), null);
  assert.deepEqual([vistos.length, fs.existsSync(marca)], [2, true]);
  assert.match(vistos[1], /já passa sem ninguém mexer em nada em a\./);
});

test('com a pasta pessoal como projeto, o login não é lido nem achado por uma busca sem perguntar', async () => {
  process.chdir(process.env.HOME);
  execFileSync('git', ['init', '-q']); // há quem guarde a pasta pessoal no Git
  poe('notas.txt', 'nada aqui\n');
  const perguntas = [];
  const ui = { ...mudo, aprova: async (p) => { perguntas.push(p); return 'nao'; } };
  for (const chamada of [usa('read_file', { path: arquivoDe('main') }), usa('search', { pattern: 'access_tok' }), usa('search', { pattern: 'access_tok', path: PASTA })]) {
    const p = api(chamada);
    await turno('oi', { ui, auto: () => false });
    assert.doesNotMatch(p.map((x) => x.corpo).join('\n'), /token-main/);
  }
  assert.equal(perguntas.length, 2); // a busca no projeto inteiro só deixa a nossa pasta de fora
});
