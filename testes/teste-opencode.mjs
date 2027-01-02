// Os modelos das contas do OpenCode como mais um provedor: o servidor dele (de mentira, um processo de verdade) é só o motor, e quem executa é o laço de sempre.
import assert from 'node:assert/strict';
import { after, beforeEach, test } from 'node:test';
import { spawnSync } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';

const raiz = fs.realpathSync.native(fs.mkdtempSync(path.join(os.tmpdir(), 'newcodex-oc-')));
process.env.USERPROFILE = process.env.HOME = path.join(raiz, 'casa');
for (const p of ['Local', 'Roaming']) fs.mkdirSync(path.join(raiz, 'casa/AppData', p), { recursive: true });
const WINDOWS = process.platform === 'win32';
const falso = path.join(import.meta.dirname, 'acp/opencode-falso.mjs');
const programa = path.join(raiz, WINDOWS ? 'opencode.cmd' : 'opencode');
fs.writeFileSync(programa, WINDOWS ? `@"${process.execPath}" "${falso}" %*\r\n` : `#!/bin/sh\nexec "${process.execPath}" "${falso}" "$@"\n`, { mode: 0o755 });
const modeloDele = (providerID, id, mais = {}) => ({ id, providerID, name: id, enabled: true, status: 'active', capabilities: { tools: true, input: ['text', 'image'] }, variants: [{ id: 'low' }, { id: 'high' }], cost: [{ input: 1, output: 2 }], limit: { context: 200_000 }, ...mais });
Object.assign(process.env, { NEWCODEX_OPENCODE: programa, OPENCODE_REGISTRO: path.join(raiz, 'registro'), OPENCODE_MODELOS: JSON.stringify([modeloDele('copiloto', 'gpt-x'), modeloDele('outro', 'sem-conta'), modeloDele('zen', 'gratis', { cost: [{ input: 0, output: 0 }], variants: [], capabilities: { tools: true, input: ['text'] } }), modeloDele('copiloto', 'sem-ferramenta', { capabilities: { tools: false } }), modeloDele('copiloto', 'velho', { status: 'deprecated' })]) });
globalThis.WebSocket = undefined;
const rede = globalThis.fetch;
globalThis.fetch = (url, o) => { if (String(url).startsWith('http://127.0.0.1')) return rede(url, o); throw new Error(`saiu para a rede: ${url}`); };
const daqui = process.cwd();
const abertas = [];
after(() => { for (const s of abertas) s.fecha(); process.chdir(daqui); fs.rmSync(raiz, { recursive: true, force: true, maxRetries: 10, retryDelay: 300 }); });
const { PASTA } = await import('../src/provedores/auth.mjs');
const { Sessao } = await import('../src/agente/agente.mjs');
const { atualizaModelos, modelosDoOpenCode, nomeDele } = await import('../src/provedores/opencode.mjs');
const { daAnthropic, daAssinatura, deLa, doOpenCode, doPlano, porUso } = await import('../src/provedores/qual.mjs');
const { destinoDe, nomeDoDestino } = await import('../src/agente/conselheiro.mjs');
const { listaModelos } = await import('../src/agente/equipe.mjs');
const { gastou } = await import('../src/provedores/uso.mjs');
assert.ok(PASTA.startsWith(raiz), 'o teste não pode tocar no login real');

let n = 0;
beforeEach(() => {
  const p = path.join(raiz, `p${n++}`);
  fs.mkdirSync(p);
  process.chdir(p);
  spawnSync('git', ['init', '-q']);
  fs.writeFileSync('a.txt', 'conteúdo A\n');
  fs.writeFileSync('b.txt', 'conteúdo B\n');
  fs.rmSync(process.env.OPENCODE_REGISTRO, { force: true });
});
const registro = () => fs.readFileSync(process.env.OPENCODE_REGISTRO, 'utf8').trim().split('\n').map((l) => JSON.parse(l));
const so = (k) => registro().filter((x) => k in x);
const modelo = { slug: '@opencode/copiloto/gpt-x', contexto: 200_000, esforcos: ['low', 'high'], imagens: true };
const vistos = () => { const v = { texto: '', avisos: [], acoes: [] }; v.ui = { mensagem() {}, texto: (t) => { v.texto += t; }, raciocinio() {}, aviso: (t) => v.avisos.push(t), ferramenta: (t, p, c) => v.acoes.push(c.name), resultado() {}, uso() {}, aprova: async () => 'sim' }; return v; };
const opcoes = (v, extra) => ({ modelo, ui: v.ui, auto: () => true, sinal: new AbortController().signal, ...extra });
const nova = () => { const s = new Sessao(); abertas.push(s); return s; };
const faz = (...rodadas) => `FAZ ${JSON.stringify(rodadas)}`;

test('de quem é: nem do OpenRouter, apesar da barra, nem do plano, nem por uso; e o destino diz o provedor', () => {
  assert.deepEqual([doOpenCode, deLa, doPlano, daAnthropic, daAssinatura, porUso].map((f) => f(modelo.slug)), [true, false, false, false, false, false]);
  assert.deepEqual([deLa('a/b'), doOpenCode('a/b'), doPlano('gpt-x')], [true, false, true]);
  assert.equal(nomeDoDestino(destinoDe(modelo)), 'copiloto, pelo OpenCode');
  assert.equal(nomeDele(modelo.slug), 'copiloto/gpt-x');
});

test('a lista: de conta ligada ou grátis, com ferramentas; fica guardada, e o time a acha pelo nome', async () => {
  const { modelos, contas } = await atualizaModelos(new AbortController().signal);
  assert.deepEqual(contas, ['copiloto']);
  assert.deepEqual(modelos.map((m) => [m.slug, m.contexto, m.esforcos, m.imagens, Boolean(m.gratis)]), [['@opencode/copiloto/gpt-x', 200_000, ['low', 'high'], true, false], ['@opencode/zen/gratis', 200_000, [], false, true]]);
  assert.deepEqual(modelosDoOpenCode(), modelos);
  assert.match(listaModelos(modelos), /OpenCode accounts have 2 more/);
  assert.match(listaModelos(modelos, 'gpt-x'), /@opencode\/copiloto\/gpt-x: OpenCode account/);
});

test('um pedido inteiro: ler em paralelo, escrever, responder; o pedido seguinte segue na mesma conversa dele', async () => {
  const v = vistos();
  const s = nova();
  await s.turno(faz([['read_file', { path: 'a.txt' }], ['read_file', { path: 'b.txt' }]], [['write_file', { path: 'c.txt', content: 'novo\n' }]]), opcoes(v, { esforco: 'high' }));
  assert.match(v.texto, /fim: conteúdo A\s+\/ conteúdo B\s+\/ .*c\.txt/);
  assert.equal(fs.readFileSync('c.txt', 'utf8'), 'novo\n');
  assert.deepEqual(v.acoes, ['read_file', 'read_file', 'write_file']);
  assert.deepEqual((await s.edicoes()).map((e) => e.path), ['c.txt']);
  await s.turno('e agora?', opcoes(v, { esforco: 'high' }));
  assert.match(v.texto, /fim: e agora\?$/);
  const [um, ...mais] = so('permissoes');
  assert.equal(mais.length, 0);
  assert.deepEqual([um.modelo, um.permissoes[0]], [{ providerID: 'copiloto', id: 'gpt-x', variant: 'high' }, { action: '*', resource: '*', effect: 'deny' }]);
  assert.ok(um.ferramentas.includes('read_file') && um.ferramentas.includes('shell'));
  assert.deepEqual(so('pedido').map((x) => x.pedido.slice(0, 8)), ['FAZ [[["', 'e agora?']);
  const [{ config, semClaude }] = so('abriu');
  assert.deepEqual([config.permissions, config.share, semClaude], [[{ action: '*', resource: '*', effect: 'deny' }], 'disabled', '1']);
  assert.match(so('instrucoes')[0].instrucoes, /Your tools have the prefix n\w+_/);
  assert.ok(s.contexto > 100 && s.gasto.dolares > 0.03 && s.gasto.cache > 0);
  assert.ok(gastou('@opencode/copiloto', 5).tokens > 0);
});

test('Esc no meio, e a conversa continua de onde estava', async () => {
  const v = vistos();
  const s = nova();
  const ctl = new AbortController();
  setTimeout(() => ctl.abort(), 1500);
  await assert.rejects(s.turno('DEVAGAR', opcoes(v, { sinal: ctl.signal })));
  await s.turno('voltei', opcoes(v));
  assert.match(v.texto, /fim: voltei$/);
  assert.deepEqual([so('permissoes').length, v.avisos], [1, []]);
});

test('trocar de esforço ou de modelo abre outra conversa com a transcrição, e a velha some do banco dele', async () => {
  const v = vistos();
  const s = nova();
  await s.turno('guarde o número 42', opcoes(v));
  await s.turno('qual era?', opcoes(v, { esforco: 'low' }));
  assert.equal(so('permissoes').length, 2);
  assert.match(so('pedido').at(-1).pedido, /<conversation_so_far>[\s\S]*guarde o número 42/);
  await new Promise((ok) => { setTimeout(ok, 200); });
  assert.equal(so('apagou').length, 1);
});

test('limite do plano chega com a hora de voltar', async () => {
  const v = vistos();
  await assert.rejects(nova().turno('ERRO 429', opcoes(v)), (e) => { assert.match(e.message, /quota exceeded/); return e.limite && e.volta > Date.now() + 3_000_000; });
});

test('subagentes dividem o mesmo servidor, cada um com a conversa e as ferramentas dele', async () => {
  const v = vistos();
  const s = nova();
  await s.turno(faz([['spawn_agents', { agents: [{ name: 'ana', role: 'explore', plan: ['ler'], check: 'diz o que leu', task: faz([['read_file', { path: 'a.txt' }]]) }] }]], [['wait_agents', {}]]), opcoes(v));
  assert.match(v.texto, /conteúdo A/);
  assert.equal(so('abriu').length <= 1, true);
  const [lider, ana] = so('permissoes');
  assert.notEqual(lider.permissoes.at(-1).action, ana.permissoes.at(-1).action);
});

test('o tamanho da conversa inclui o resultado que o OpenCode ainda não contou, e o limite é o da entrada', async () => {
  fs.writeFileSync('grande.txt', 'linha de texto qualquer aqui\n'.repeat(900));
  const s = nova();
  const v = vistos();
  const tamanhos = [];
  await s.turno(faz([['read_file', { path: 'grande.txt' }]], [['read_file', { path: 'a.txt' }]]), opcoes(v, { ui: { ...v.ui, uso: () => tamanhos.push(s.contexto) } }));
  assert.ok(tamanhos[1] > 5000, `depois de ler o arquivo grande: ${tamanhos}`);
  const { dosDele } = await import('../src/provedores/opencode.mjs');
  const um = (limit) => dosDele([{ id: 'x', providerID: 'p', enabled: true, capabilities: { tools: true }, limit }], [{ integrationID: 'p' }])[0].contexto;
  assert.deepEqual([um({ context: 400_000, input: 272_000 }), um({ context: 200_000 }), um(undefined)], [272_000, 200_000, 128_000]);
});
