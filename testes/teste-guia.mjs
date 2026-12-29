// O guia que o agente lê sobre o próprio NewCodex: o que existe no código está nele, e o que ele cita existe.
import assert from 'node:assert/strict';
import { after, test } from 'node:test';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';

const raiz = fs.realpathSync.native(fs.mkdtempSync(path.join(os.tmpdir(), 'newcodex-guia-')));
process.env.USERPROFILE = process.env.HOME = path.join(raiz, 'casa');
fs.mkdirSync(process.env.HOME);
const daqui = process.cwd();
after(() => { process.chdir(daqui); fs.rmSync(raiz, { recursive: true, force: true, maxRetries: 10, retryDelay: 300 }); });
globalThis.WebSocket = undefined;
const { GUIA, carrega, catalogo, descobre } = await import('../src/ferramentas/skills.mjs');
const { COMANDOS, canonico } = await import('../src/tela/comandos.mjs');
const { EVENTOS } = await import('../src/hooks/hooks-config.mjs');
const { Sessao } = await import('../src/agente/agente.mjs');
const { usaIdioma } = await import('../src/idioma.mjs');

const pasta = path.join(GUIA, 'newcodex');
const le = (n) => fs.readFileSync(path.join(pasta, n), 'utf8').replaceAll('\r\n', '\n');
const capitulos = fs.readdirSync(pasta).filter((n) => n !== 'SKILL.md');
const tudo = ['SKILL.md', ...capitulos].map(le).join('\n');
const fonte = (p) => fs.readFileSync(new URL(`../src/${p}`, import.meta.url), 'utf8');

test('todo comando está no guia, e todo comando que ele cita existe', () => {
  const comandos = COMANDOS().map(([c]) => c);
  const lista = le('commands.md');
  for (const c of comandos) assert.ok(lista.includes(`\`${c}\``) || lista.includes(`\`${c} `), `falta ${c} em commands.md`);
  const nomes = ['/name']; // o de uma skill qualquer
  for (const [, c] of tudo.matchAll(/`(\/[a-z-]+)(?=[ `])/g)) assert.ok(nomes.includes(c) || (comandos.includes(c) && canonico(c) === c), `o guia cita ${c}, que não existe`);
});

test('opções da linha de comando, chaves de configuração e eventos de hook estão no guia', () => {
  const cli = fonte('cli.mjs');
  const opcoes = [...cli.slice(cli.indexOf('auto: chave('), cli.indexOf('task: texto()')).matchAll(/'?([a-z-]+)'?: (?:chave|texto|\{ type)/g)].map((m) => m[1]);
  assert.ok(opcoes.length > 12);
  for (const o of opcoes) assert.ok(le('setup.md').includes(`--${o}`), `falta --${o} em setup.md`);
  const chaves = new Set([...cli.matchAll(/\bconfig\.([a-zA-Z]+)\b/g)].map((m) => m[1]).filter((k) => !['json', 'mjs'].includes(k)));
  for (const k of [...chaves, 'mcp', 'idioma', 'atualizar']) if (k !== 'compactar') assert.ok(le('setup.md').includes(`\`${k}\``), `falta a chave ${k} em setup.md`); // compactar é o limiar interno
  for (const e of EVENTOS) assert.ok(le('extend.md').includes(`\`${e}\``), `falta o evento ${e}`);
});

test('uma linha na lista, capítulos que existem, e o seu de mesmo nome ganha', () => {
  const { skills, avisos } = descobre({ pasta: raiz, embutidas: [GUIA] });
  assert.deepEqual([skills.map((s) => [s.nome, s.origem]), avisos], [[['newcodex', 'embutida']], []]);
  assert.ok(skills[0].descricao.length < 260, 'esta linha vai em toda conversa');
  assert.match(catalogo(skills).texto, /- newcodex: How NewCodex itself works/);
  const aberta = carrega(skills[0]);
  for (const c of capitulos) assert.ok(le('SKILL.md').includes(`\`${c}\``) && aberta.includes(`- ${c}`), c);
  for (const [, c] of le('SKILL.md').matchAll(/`([a-z]+\.md)`/g)) assert.ok(capitulos.includes(c), c);
  assert.ok(aberta.length < 4000);
  for (const c of capitulos) assert.ok(le(c).length < 8000, `${c} cresceu demais: cada um é lido inteiro`);
  const sua = path.join(raiz, '.agents/skills/newcodex/SKILL.md');
  fs.mkdirSync(path.dirname(sua), { recursive: true });
  fs.writeFileSync(sua, '---\ndescription: a minha\n---\nx\n');
  assert.equal(descobre({ pasta: raiz, embutidas: [GUIA] }).skills[0].origem, 'projeto');
  fs.rmSync(sua);
  assert.equal(descobre({ pasta: raiz, embutidas: [GUIA], desativadas: ['newcodex'] }).skills.length, 0);
});

test('o agente abre o guia e lê um capítulo sem perguntar, mesmo com ele fora do projeto', async () => {
  usaIdioma('pt');
  const projeto = path.join(raiz, 'projeto');
  fs.mkdirSync(projeto);
  process.chdir(projeto);
  const usa = (name, args) => [{ type: 'response.output_item.done', item: { type: 'function_call', call_id: name, name, arguments: JSON.stringify(args) } }];
  const fim = [{ type: 'response.output_item.done', item: { type: 'message', role: 'assistant', content: [{ type: 'output_text', text: 'ok' }] } }];
  const passos = [usa('use_skill', { name: 'newcodex' }), usa('read_file', { path: path.join(pasta, 'setup.md') }), fim];
  const corpos = [];
  const { gravaJson, arquivoDe } = await import('../src/provedores/auth.mjs');
  gravaJson(arquivoDe('main'), { client_id: 'c', access_token: 't', refresh_token: 'r', expira: Date.now() + 3.6e6 });
  globalThis.fetch = async (_, o) => {
    corpos.push(o.body);
    return new Response([...passos[corpos.length - 1] ?? fim, { type: 'response.completed', response: { model: 'm', usage: {} } }].map((e) => `data: ${JSON.stringify(e)}\n\n`).join(''));
  };
  const perguntas = [];
  const ui = { mensagem() {}, texto() {}, raciocinio() {}, aviso() {}, ferramenta() {}, resultado() {}, uso() {}, aprova: async (p) => { perguntas.push(p); return 'nao'; } };
  const s = new Sessao({ extras: { skills: descobre({ embutidas: [GUIA] }).skills } });
  try { await s.turno('como adiciono um MCP?', { modelo: { slug: 'm' }, ui, auto: () => false, sinal: new AbortController().signal }); } finally { s.fecha(); }
  assert.deepEqual(perguntas, []);
  assert.match(corpos[1], /NewCodex, from the inside/);
  assert.match(corpos[2], /There is no `--transport`/);
});

test('os exemplos do guia são aceitos pelo próprio NewCodex', async () => {
  const { configHooks } = await import('../src/hooks/hooks-config.mjs');
  const { leTarefas } = await import('../src/agente/bench.mjs');
  const { lePessoal } = await import('../src/lsp/servidores.mjs');
  const { tabela } = await import('../src/depura/adaptadores.mjs');
  const { comandoMcp } = await import('../src/mcp/mcp-config.mjs');
  const { leQuando } = await import('../src/agente/horario.mjs');
  const json = (cap) => [...le(cap).matchAll(/```json\n([\s\S]*?)```/g)].map((m) => m[1]);
  const [hooks, lsp] = json('extend.md');
  const casa = path.join(raiz, 'casa-exemplo');
  fs.mkdirSync(path.join(casa, '.newcodex'), { recursive: true });
  fs.writeFileSync(path.join(casa, '.newcodex', 'hooks.json'), hooks);
  const lidos = configHooks({ pasta: fs.mkdtempSync(path.join(raiz, 'h-')), casa }).lista;
  assert.deepEqual(lidos.map((h) => [h.evento, h.estado]), [['PreToolUse', 'ligado'], ['PostToolUse', 'ligado']]);
  assert.equal(lePessoal('zig', JSON.parse(`{${lsp}}`).lsp.servers.zig).servidores[0].comando[0], 'zls');
  assert.equal(tabela({ adapters: { x: { command: ['a'], extensions: ['.x'], launch: {}, port: false } } })[0].id, 'x');
  const tarefas = path.join(raiz, 'bench.json');
  fs.writeFileSync(tarefas, json('automate.md')[0]);
  assert.equal(leTarefas(tarefas)[0].name, 'login-fix');
  let mcp = {};
  await comandoMcp(['add', 'foo', '--url', 'https://x/mcp', '--bearer-token-env-var', 'VAR'], { le: () => mcp, grava: (m) => { mcp = m; }, autoriza: {}, escreve() {} });
  assert.deepEqual(mcp.foo, { url: 'https://x/mcp', bearer_token_env_var: 'VAR' });
  for (const q of ['in 30m', '18:30', 'tomorrow 9:00', 'every 1h', 'every day 9:00']) assert.equal(leQuando(`${q} x`).resto, 'x', q);
});
