// /rules: a regra da pessoa vira trava, e quem a faz valer é o harness, em todo modo. Aqui: o formato, o que ela pega e o que não pega, e o laço inteiro.
import assert from 'node:assert/strict';
import { after, beforeEach, test } from 'node:test';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';

const raiz = fs.realpathSync.native(fs.mkdtempSync(path.join(os.tmpdir(), 'newcodex-r-')));
process.env.USERPROFILE = process.env.HOME = path.join(raiz, 'casa');
const daqui = process.cwd();
after(() => { process.chdir(daqui); fs.rmSync(raiz, { recursive: true, force: true, maxRetries: 10, retryDelay: 300 }); });
globalThis.WebSocket = undefined;
const { PASTA, gravaJson } = await import('../src/provedores/auth.mjs');
const { Sessao } = await import('../src/agente/agente.mjs');
const travas = await import('../src/agente/travas.mjs');
const { SHELL } = await import('../src/ferramentas/ferramentas.mjs');
const { programas } = await import('../src/ferramentas/lexico.mjs');
const { usaPastas } = await import('../src/ferramentas/pastas.mjs');
const { comandoRegras, ofereceVolta } = await import('../src/tela/regras-tela.mjs');
assert.ok(PASTA.startsWith(raiz), 'o teste não pode tocar no login real');
const { ARQUIVO, Travas, guarda, guardadas, valida } = travas;

let n = 0;
beforeEach(() => {
  const p = path.join(raiz, `p${n++}`);
  fs.mkdirSync(path.join(p, '.git'), { recursive: true }); // a raiz do projeto; as fotos seguem sem um repositório de verdade
  process.chdir(p);
  fs.rmSync(ARQUIVO, { force: true });
  gravaJson(path.join(PASTA, 'auth.json'), { client_id: 'c', access_token: 'a', refresh_token: 'r', expira: Date.now() + 3.6e6 });
});
const poe = (p, t = 'x\n') => { fs.mkdirSync(path.dirname(path.resolve(p)), { recursive: true }); fs.writeFileSync(p, t); };
const regra = (text, locks, o = {}) => guarda({ text, scope: process.cwd(), effect: 'block', ...o, locks: [locks].flat().map((t) => valida(t)) });

const feito = (item) => ({ type: 'response.output_item.done', item });
const fala = (text) => feito({ type: 'message', role: 'assistant', content: [{ type: 'output_text', text }] });
const usa = (name, args, extra) => feito({ type: 'function_call', call_id: `${Math.random()}`, name, arguments: JSON.stringify(args), ...extra });
const programa = (input) => feito({ type: 'custom_tool_call', call_id: `${Math.random()}`, name: 'run_program', input });
function api(...passos) {
  const pedidos = [];
  globalThis.fetch = async (_, o) => {
    pedidos.push(JSON.parse(o.body));
    const evs = passos[pedidos.length - 1] ?? [fala('fim')];
    return new Response([...evs, { type: 'response.completed', response: { model: 'm', usage: {} } }].map((e) => `data: ${JSON.stringify(e)}\n\n`).join(''));
  };
  return pedidos;
}
function tela(resposta = 'sim') {
  const u = { avisos: [], perguntas: 0, mensagem() {}, texto() {}, raciocinio() {}, aviso: (t) => u.avisos.push(t), ferramenta() {}, resultado() {}, uso() {}, aprova: async () => { u.perguntas++; return resposta; } };
  return u;
}
/** A mesma tela no automático: sem permissões, uma regra que só pergunta não segura nada. */
const perguntando = (resposta) => Object.assign(tela(resposta), { soAuto: true });
const opcoes = (ui, extra) => ({ modelo: { slug: 'm' }, ui, auto: () => true, bypass: () => !ui.soAuto,sinal: new AbortController().signal, ...extra });
const saidas = (corpo) => corpo.input.filter((i) => i.type?.endsWith('_call_output')).map((i) => (typeof i.output === 'string' ? i.output : JSON.stringify(i.output)));
/** Um script do Node num arquivo: o mesmo comando em qualquer shell. */
const no = (codigo) => { const f = `s${n}-${Math.random().toString(36).slice(2, 7)}.cjs`; fs.writeFileSync(f, codigo); return `node ${f}`; };
async function roda(ui, ...passos) {
  const pedidos = api(...passos);
  const s = new Sessao();
  await s.turno('faça', opcoes(ui));
  return { s, pedidos, ditos: saidas(pedidos.at(-1)) };
}

test('o formato é fechado: campo a mais, tipo ou ferramenta que não existe e caminho para fora são recusados', () => {
  for (const t of [null, { type: 'x' }, { type: 'edit' }, { type: 'edit', paths: [] }, { type: 'edit', paths: ['a'], nota: 'b' }, { type: 'edit', paths: ['../a'] }, { type: 'tool', names: ['voar'] }, { type: 'command', program: '' }, { type: 'command', program: 'git push' }, { type: 'check', command: 'a\nb' }, { type: 'check', command: 'rm -rf /' }, { type: 'packages', x: 1 }]) assert.throws(() => valida(t), Error, JSON.stringify(t));
  assert.deepEqual(valida({ type: 'edit', paths: ['migrations/', 'src\\a.js', '.'] }), { type: 'edit', paths: ['migrations', 'src/a.js', '**'] });
  assert.deepEqual(valida({ type: 'edit', paths: [path.resolve('src/x')] }).paths, ['./src/x']); // inteiro e do projeto: vale também na cópia do /best
  assert.deepEqual(valida({ type: 'command', program: 'C:\\Git\\git.exe', args: ['push'] }), { type: 'command', program: 'git', args: ['push'] });
  assert.deepEqual(valida({ type: 'tool', names: ['web_search', 'mcp:github', 'mcp:github.create_issue'] }).names.length, 3);
});

test('os caminhos valem como no .gitignore, e um arquivo com ponto ou uma ligação não escapam', () => {
  const t = (paths, except) => { fs.rmSync(ARQUIVO, { force: true }); regra('r', { type: 'edit', paths, except }); const x = new Travas(); return (p) => Boolean(x.antes({ f: { edita: true }, caminhos: [p], valores: {} }, { name: 'write_file' })); };
  const a = t(['migrations'], ['migrations/README.md']);
  assert.deepEqual(['migrations/1.sql', 'app/migrations/fundo/2.sql', 'migrations/.oculto', 'migrations', path.resolve('migrations/1.sql'), './migrations/../migrations/1.sql'].map(a), Array(6).fill(true));
  assert.deepEqual(['migrations/README.md', 'migrations-novas/a', 'src/migrations.js'].map(a), [false, false, false]);
  const b = t(['src/*.js', './LICENSE', 'app/[id]/page.tsx', '**/*.{key,pem}']);
  assert.deepEqual(['src/a.js', 'LICENSE', 'app/[id]/page.tsx', 'c.key', 'x/y/d.pem'].map(b), Array(5).fill(true));
  assert.deepEqual(['src/b/a.js', 'x/LICENSE', 'app/i/page.tsx', 'pem'].map(b), Array(4).fill(false));
  fs.mkdirSync('guardado'); fs.symlinkSync(path.resolve('guardado'), path.resolve('atalho'), 'junction');
  assert.equal(t(['guardado'])('atalho/novo.txt'), true);
  if (process.platform === 'win32') assert.equal(t(['migrations'])('Migrations\\1.sql'), true);
});

test('comando proibido: pelo programa e pelas palavras, não pelo texto', () => {
  const pega = (args, comando, sh = 'bash') => programas(comando, sh).some((p) => travas.ehEsteComando({ program: 'git', args }, p));
  for (const c of ['git push', 'git push origin main', 'cd x && git push', 'git -C sub push', 'git --no-pager push', 'sudo git push', "bash -c 'git push'", '/usr/bin/git push', 'git "$ACAO"', 'X=1 git push']) assert.equal(pega(['push'], c), true, c);
  for (const c of ['git status', 'git commit -m push', 'git stash push', 'git log push', 'echo git push', 'git commit -m "git push"', 'git commit -m "$MSG"', 'git -C "$DIR" status', 'gitk push']) assert.equal(pega(['push'], c), false, c);
  assert.equal(pega(['push', '--force'], 'git push origin main --force'), true);
  assert.equal(pega(['push', '--force'], 'git push origin main'), false);
  assert.equal(pega(['push', '-f'], 'git push -uf origin'), true);
  const rm = (args, comando) => programas(comando, 'bash').some((p) => travas.ehEsteComando({ program: 'rm', args }, p));
  assert.deepEqual(['rm -rf x', 'rm -fr x', 'rm -r -f x', 'rm -rfv x', 'rm -r x', 'rm x'].map((c) => rm(['-rf'], c)), [true, true, true, true, false, false]);
  assert.equal(pega(['push'], '& "C:\\Program Files\\Git\\git.exe" push', 'powershell'), true);
});

test('dependências: os nomes que cada manifesto declara', () => {
  const d = (n2, t) => [...travas.dependenciasDe(n2, t) ?? ['?']].sort().join(' ');
  assert.equal(d('package.json', '{"dependencies":{"b":"1"},"devDependencies":{"a":"1"},"version":"2"}'), 'a b');
  assert.equal(d('package.json', '{'), '?');
  assert.equal(d('requirements-dev.txt', '# x\r\n-r base.txt\r\nDjango>=4\r\nzope.interface==1 # y\r\n'), 'django zope-interface');
  assert.equal(d('go.mod', 'module x\n\nrequire a.com/b v1\nrequire (\n\tc.com/d v2 // indirect\n)\n'), 'a.com/b c.com/d');
  assert.equal(d('Cargo.toml', '[package]\nname = "x"\n[dependencies]\nserde = { version = "1" }\ntokio.workspace = true\n[dev-dependencies.rand]\nversion = "1"\n'), 'rand serde tokio');
  assert.equal(d('pyproject.toml', '[project]\nname = "x"\ndependencies = [\n  "httpx[http2]>=1",\n  "rich",\n]\nrequires-python = ">=3"\n[project.optional-dependencies]\ntest = ["pytest"]\n[tool.poetry.dependencies]\npython = "^3"\n[tool.ruff]\nselect = ["E"]\n'), 'httpx pytest python rich');
  assert.equal(d('A.csproj', '<ItemGroup><PackageReference Include="Dapper" Version="1" /></ItemGroup>'), 'dapper');
  assert.equal(d('Gemfile', "source 'x'\ngem 'rails', '~> 7'\n"), 'rails');
});

test('sem regra nenhuma, nada muda: nem mensagem, nem medida, nem arquivo', async () => {
  const t = new Travas();
  assert.equal(t.paraModelo(), '');
  assert.equal(t.cerca({ f: {}, muda: true, noShell: true, caminhos: [] }, { name: 'shell' }, {}), null);
  const { s, pedidos } = await roda(tela(), [usa('write_file', { path: 'a.txt', content: 'x' })]);
  assert.doesNotMatch(JSON.stringify(pedidos), /user locked/);
  assert.equal(fs.existsSync(ARQUIVO), false);
  s.fecha();
});

test('no agente, sem permissões ligadas: editar, criar, mover e o programa são barrados com as palavras da pessoa, e a conta sobe', async () => {
  poe('migrations/1.sql'); poe('db/migrations/2.sql'); poe('livre.txt');
  regra('não mexa em migrations/', { type: 'edit', paths: ['migrations'] });
  const patch = '*** Begin Patch\n*** Update File: migrations/1.sql\n@@\n-x\n+y\n*** End Patch';
  const ui = tela();
  const { s, pedidos, ditos } = await roda(ui, [usa('write_file', { path: 'migrations/3.sql', content: 'x' }), feito({ type: 'custom_tool_call', call_id: 'p', name: 'apply_patch', input: patch }), usa('move_file', { from: 'db', to: 'db2' }), usa('delete_file', { path: 'migrations/1.sql' }), usa('copy_file', { from: 'livre.txt', to: 'migrations/4.sql' })],
    [programa("try { await tools.write_file({ path: 'migrations/9.sql', content: 'x' }); } catch (e) { text(e.message); }"), usa('shell', { command: 'echo x > migrations/5.sql' })],
    [usa('read_file', { path: 'migrations/1.sql' }), usa('copy_file', { from: 'migrations/1.sql', to: 'copia.sql' })]);
  assert.equal(ditos.filter((d) => d.includes('not done: the user\'s rule "não mexa em migrations/"')).length, 7, ditos.join('\n---\n'));
  assert.deepEqual(fs.readdirSync('migrations'), ['1.sql']);
  assert.equal(fs.readFileSync('migrations/1.sql', 'utf8'), 'x\n');
  assert.ok(fs.existsSync('copia.sql') && fs.existsSync('db'));
  assert.equal(guardadas()[0].held, 7);
  assert.equal(ui.perguntas, 0);
  assert.match(JSON.stringify(pedidos[0].input), /Rules the user locked[\s\S]*não mexa em migrations\/[\s\S]*no editing migrations/);
  assert.equal(JSON.stringify(pedidos.at(-1).input).split('Rules the user locked').length, 2, 'dita uma vez só');
  s.fecha();
});

test('perguntar em vez de barrar: pergunta até no automático, e o "não" vale; sem permissões, segue', async () => {
  poe('migrations/1.sql');
  regra('pergunte antes de mexer em migrations', { type: 'edit', paths: ['migrations'] }, { effect: 'ask' });
  const livre = tela('');
  const c = await roda(livre, [usa('write_file', { path: 'migrations/2.sql', content: 'x' })]);
  assert.deepEqual([livre.perguntas, fs.existsSync('migrations/2.sql'), guardadas()[0].held ?? 0], [0, true, 0]);
  c.s.fecha();
  const nao = perguntando('');
  const a = await roda(nao, [usa('delete_file', { path: 'migrations/1.sql' })]);
  assert.equal(nao.perguntas, 1);
  assert.match(a.ditos[0], /denied this action\. \(The user's rule "pergunte antes/);
  a.s.fecha();
  const sim = perguntando();
  const b = await roda(sim, [usa('read_file', { path: 'migrations/1.sql' })], [usa('delete_file', { path: 'migrations/1.sql' })]);
  assert.equal(sim.perguntas, 1);
  assert.equal(fs.existsSync('migrations/1.sql'), false);
  assert.equal(guardadas()[0].held, 2);
  b.s.fecha();
});

test('o que um comando mudou só se sabe depois: a pessoa e o modelo ficam sabendo, e o arquivo volta', async () => {
  poe('migrations/1.sql', 'um\n'); poe('migrations/2.sql', 'dois\n'); poe('.env.local', 'A=1\n'); poe('.gitignore', '.env.local\n');
  regra('não mexa em migrations/', { type: 'edit', paths: ['migrations', '.env.local'] });
  const ui = tela();
  const comando = no("const fs = require('fs'); fs.writeFileSync('migrations/1.sql', 'outro'); fs.rmSync('migrations/2.sql'); fs.writeFileSync('migrations/3.sql', 'novo'); fs.writeFileSync('.env.local', 'A=2'); fs.writeFileSync('livre.txt', 'x');");
  const { s, ditos } = await roda(ui, [usa('shell', { command: comando })]);
  assert.match(ditos[0], /\[harness\] While this ran, files that the user's rule "não mexa em migrations\/" protects changed on disk: /);
  for (const x of ['M migrations/1.sql', 'D migrations/2.sql', 'A migrations/3.sql', 'M .env.local']) assert.ok(ditos[0].includes(x), x);
  assert.doesNotMatch(ditos[0], /livre\.txt/);
  assert.ok(ui.avisos.some((x) => x.includes('/rules restore')));
  assert.ok(s.turnos[0].prova.some((p) => p.tom === 'erro' && p.texto.includes('migrations/1.sql')));
  fs.writeFileSync('migrations/3.sql', 'a pessoa mudou depois');
  const r = s.travas.restaura();
  assert.deepEqual([r.feitos.sort(), r.pulados], [['.env.local', 'migrations/1.sql', 'migrations/2.sql'], ['migrations/3.sql']]);
  assert.deepEqual([fs.readFileSync('migrations/1.sql', 'utf8'), fs.readFileSync('migrations/2.sql', 'utf8'), fs.readFileSync('.env.local', 'utf8')], ['um\n', 'dois\n', 'A=1\n']);
  s.fecha();
});

test('o que a pessoa permitiu ao ser perguntada não vira "mudou apesar da regra", e um cd antes do > não escapa', async () => {
  poe('migrations/1.sql', 'um\n');
  regra('pergunte antes', { type: 'edit', paths: ['migrations'] }, { effect: 'ask' });
  const ui = perguntando();
  const { s, ditos } = await roda(ui, [usa('shell', { command: 'cd migrations; echo x > 1.sql' })], [usa('move_file', { from: 'migrations/1.sql', to: 'fora.sql' })]);
  assert.equal(ui.perguntas, 2);
  assert.ok(fs.existsSync('fora.sql'));
  assert.doesNotMatch(ditos.join('\n'), /While this ran/);
  assert.deepEqual([s.travas.mudados.size, s.turnos[0].prova.filter((p) => p.tom === 'erro')], [0, []]);
  s.fecha();
});

test('com um comando em segundo plano: uma regra nova não acusa o que já existia, e o que ele apaga aparece mesmo com as regras lidas de novo', async () => {
  poe('migrations/1.sql', 'um\n');
  const t = new Travas();
  t.recarrega();
  t.soltou();
  regra('não mexa', { type: 'edit', paths: ['migrations'] });
  t.recarrega();
  assert.equal(t.fim({}, { ui: tela(), rodando: 1 }), null);
  assert.deepEqual([t.mudados.size, t.restaura().feitos], [0, []]);
  t.recarrega(); // o começo de outro pedido
  fs.rmSync('migrations/1.sql');
  assert.match(t.fim({}, { ui: tela(), rodando: 1 }).texto, /migrations\/1\.sql/);
  assert.deepEqual(t.restaura().feitos, ['migrations/1.sql']);
  assert.equal(fs.readFileSync('migrations/1.sql', 'utf8'), 'um\n');
});

test('o que mudou entre dois pedidos, com um comando ainda rodando, é dito sem culpado e sem oferta de desfazer', () => {
  poe('migrations/1.sql', 'a');
  travas.guarda({ text: 'não mexa em migrations', scope: travas.raizDoProjeto(), effect: 'block', locks: [{ type: 'edit', paths: ['migrations'] }] });
  const t = new travas.Travas();
  t.recarrega();
  t.soltou();
  poe('migrations/1.sql', 'a pessoa editou');
  const avisos = [];
  const ui = { aviso: (x) => avisos.push(x) };
  t.recarrega();
  t.comeca({ ui });
  assert.equal(avisos.length, 1);
  assert.match(avisos[0], /M migrations\/1\.sql\. Pode ter sido você/);
  assert.equal(t.fim({}, { ui, rodando: 1 }), null);
  assert.equal(avisos.length, 1); // e não conta de novo no fim
  assert.deepEqual([t.mudados.size, t.restaura().feitos, fs.readFileSync('migrations/1.sql', 'utf8')], [0, [], 'a pessoa editou']);
});

test('o que o agente desfez depois não fica como mudado, nem conta outra vez', async () => {
  poe('migrations/1.sql', 'um\n');
  regra('não mexa', { type: 'edit', paths: ['migrations'] });
  const ui = tela();
  const { s, ditos } = await roda(ui, [usa('shell', { command: no("const fs = require('fs'); fs.writeFileSync('migrations/1.sql', 'dois'); fs.writeFileSync('migrations/2.sql', 'x');") })], [usa('shell', { command: no("const fs = require('fs'); fs.writeFileSync('migrations/1.sql', 'um\\n'); fs.rmSync('migrations/2.sql');") })]);
  assert.match(ditos[0], /While this ran/);
  assert.doesNotMatch(ditos[1], /While this ran/);
  assert.deepEqual([s.travas.mudados.size, guardadas()[0].held, ui.avisos.filter((x) => x.includes('/rules restore')).length, s.turnos[0].prova.filter((p) => p.tom === 'erro')], [0, 1, 1, []]);
  s.fecha();
});

test('com um comando em segundo plano, a dependência que a pessoa permitiu não vira culpa dele', async () => {
  poe('package.json', '{"dependencies":{"a":"1"}}');
  regra('pergunte antes de pôr dependência', { type: 'packages' }, { effect: 'ask' });
  const t = new Travas();
  t.recarrega();
  t.soltou();
  const cerca = t.cerca({ f: { edita: true }, caminhos: ['package.json'], valores: {} }, { name: 'edit_file' }, { ui: tela(), turno: {}, confirma: async () => 'sim' });
  poe('package.json', '{"dependencies":{"a":"1","b":"2"}}');
  assert.equal(await cerca.depois(), '');
  assert.equal(t.fim({}, { ui: tela(), rodando: 1 }), null);
  assert.equal(t.mudados.size, 0);
});

test('um comando que só lê ou só regrava igual não vira aviso, e o que a pessoa muda entre um e outro não é culpa dele', async () => {
  poe('migrations/1.sql', 'um\n');
  regra('não mexa', { type: 'edit', paths: ['migrations'] });
  const ui = tela();
  const { s, ditos } = await roda(ui, [usa('shell', { command: no("const fs = require('fs'); fs.writeFileSync('migrations/1.sql', fs.readFileSync('migrations/1.sql'));") })]);
  assert.doesNotMatch(ditos[0], /harness\] While/);
  assert.deepEqual([s.travas.mudados.size, guardadas()[0].held], [0, 0]);
  s.fecha();
});

test('não ler: a ferramenta, a cópia, a busca e o comando que cita o arquivo; o resto segue', async () => {
  poe('segredos/chave.txt', 'abacaxi\n'); poe('src/a.txt', 'abacaxi\n');
  regra('não leia segredos', { type: 'read', paths: ['segredos'] });
  const ver = SHELL === 'bash' ? 'cat' : 'Get-Content';
  const { s, ditos } = await roda(tela(), [usa('read_file', { path: 'segredos/chave.txt' }), usa('copy_file', { from: 'segredos/chave.txt', to: 'c.txt' }), usa('shell', { command: `${ver} segredos/chave.txt` }), usa('shell', { command: `cd segredos; ${ver} chave.txt` }), usa('search', { pattern: 'abacaxi' }), usa('shell', { command: 'echo segredos/nada' }), usa('read_file', { path: 'src/a.txt' })]);
  assert.deepEqual(ditos.slice(0, 4).map((d) => d.includes('does not allow it')), [true, true, true, true]);
  assert.match(ditos[4], /src[\\/]a\.txt:1: abacaxi\n\[1 files not searched/);
  assert.doesNotMatch(ditos[4], /segredos/);
  assert.match(ditos[5], /exit code 0/);
  assert.match(ditos[6], /abacaxi/);
  s.fecha();
});

test('num terminal aberto em outra pasta, os caminhos do comando contam de lá; e o recurso de um servidor MCP vale pelo nome dele nas ferramentas', () => {
  poe('segredos/chave.txt'); poe('sub/migrations/a'); poe('migrations/a');
  regra('não leia', { type: 'read', paths: ['./segredos'] });
  regra('não mexa', { type: 'edit', paths: ['./migrations'] });
  regra('sem o servidor', { type: 'tool', names: ['mcp:meu_servidor'] });
  const t = new Travas();
  const pega = (comando, valores) => t.antes({ f: {}, comando, caminhos: [], valores }, { name: 'terminal' })?.regra.text;
  const sub = { action: 'start', cwd: 'sub' };
  assert.deepEqual([pega('cat ../segredos/chave.txt', sub), pega('echo x > ../migrations/a', sub), pega('echo x > migrations/a', sub), pega('echo x > migrations/a', { action: 'start' })], ['não leia', 'não mexa', undefined, 'não mexa']);
  assert.equal(t.antes({ f: {}, caminhos: [], valores: { server: 'meu.servidor', uri: 'x' } }, { name: 'read_mcp_resource' })?.regra.text, 'sem o servidor');
});

test('ferramenta, busca na web e comando proibidos', async () => {
  regra('sem web', { type: 'tool', names: ['web_search', 'find_files'] });
  regra('nunca dê push', { type: 'command', program: 'git', args: ['push'] });
  const { s, pedidos, ditos } = await roda(tela(), [usa('find_files', { glob: '*' }), usa('shell', { command: 'git status; git push' }), usa('run_before', { command: 'git push' })]);
  assert.ok(ditos.slice(0, 3).every((d) => d.includes('does not allow it')), ditos.join('\n'));
  assert.equal(pedidos[0].tools.some((t) => t.type === 'web_search'), false);
  s.fecha();
});

test('sem dependência nova: o comando que instala, a edição do manifesto e o que um script fez', async () => {
  poe('package.json', '{\n  "dependencies": { "a": "1" },\n  "version": "1"\n}\n');
  regra('sem dependências novas', { type: 'packages' });
  const { s, ditos } = await roda(tela(), [usa('read_file', { path: 'package.json' }), usa('shell', { command: 'npm install left-pad' })],
    [usa('edit_file', { path: 'package.json', old_text: '"a": "1"', new_text: '"a": "1", "b": "2"' })],
    [usa('edit_file', { path: 'package.json', old_text: '"version": "1"', new_text: '"version": "2"' })],
    [usa('shell', { command: no("const fs = require('fs'); const j = JSON.parse(fs.readFileSync('package.json')); j.dependencies.c = '1'; fs.writeFileSync('package.json', JSON.stringify(j));") })]);
  assert.match(ditos[1], /installing left-pad/);
  assert.match(ditos[2], /adding b\)[\s\S]*The edit was taken back/);
  assert.match(ditos[3], /1 replacement/);
  assert.match(ditos[4], /M package\.json \(\+c\)/);
  assert.deepEqual(s.travas.restaura().feitos, ['package.json']);
  assert.deepEqual(JSON.parse(fs.readFileSync('package.json', 'utf8')), { dependencies: { a: '1' }, version: '2' });
  s.fecha();
});

test('sem dependência nova: instalar o que um manifesto já declara não é novidade, em nenhuma linguagem', () => {
  poe('requirements.txt', 'Zope.Interface==1\n'); poe('Cargo.toml', '[dependencies]\nserde_json = "1"\n'); poe('go.mod', 'module x\n\nrequire a.com/b v1\n');
  regra('sem dependências novas', { type: 'packages' });
  fs.mkdirSync('sub');
  process.chdir('sub');
  const t = new Travas();
  const pega = (comando) => t.antes({ f: {}, comando, caminhos: [], valores: {} }, { name: 'shell' })?.fato;
  assert.deepEqual(['pip install zope-interface', 'cargo add serde-json', 'go get a.com/b@v2'].map(pega), [undefined, undefined, undefined]);
  assert.deepEqual(['pip install flask', 'cargo add zope-interface', 'pip install zope-interface flask'].map(pega), ['installing flask', 'installing zope-interface', 'installing flask']);
});

test('comando que tem de passar: o de uma pasta acrescentada roda nela, e o de todos os projetos uma vez só', async () => {
  const outra = path.join(raiz, `outra-${n}`);
  fs.mkdirSync(path.join(outra, '.git'), { recursive: true });
  fs.writeFileSync(path.join(outra, 'so-la.cjs'), '');
  poe('so-aqui.cjs', '');
  regra('testes de lá', { type: 'check', command: 'node so-la.cjs' }, { scope: outra });
  regra('testes de todos', { type: 'check', command: 'node so-aqui.cjs' }, { scope: 'all' });
  const pedidos = api([usa('write_file', { path: 'a.txt', content: 'x' })]);
  const s = new Sessao(); // uma conversa nova começa sem pastas acrescentadas
  usaPastas([{ pasta: outra, real: outra }]);
  try {
    const ui = tela();
    await s.turno('faça', opcoes(ui));
    assert.equal(pedidos.length, 2, ui.avisos.join('\n'));
    assert.equal(ui.avisos.filter((x) => x.startsWith('rodando o que a sua regra pede')).length, 2);
    assert.deepEqual(s.turnos[0].prova.filter((p) => p.tom === 'erro'), []);
  } finally { usaPastas([]); s.fecha(); }
});

test('comando que tem de passar: segura uma vez, só pelo código de saída, e só se algo mudou', async () => {
  poe('confere.cjs', "process.exit(require('fs').readFileSync('a.txt', 'utf8') === 'certo' ? 0 : 3)");
  poe('a.txt', 'nada');
  regra('os testes têm de passar', { type: 'check', command: 'node confere.cjs' });
  const so = await roda(tela(), [fala('só conversa')]);
  assert.equal(so.pedidos.length, 1);
  so.s.fecha();
  const ui = tela();
  const a = await roda(ui, [usa('edit_file', { path: 'a.txt', old_text: 'nada', new_text: 'errado' })], [fala('pronto')], [fala('pronto de novo')]);
  assert.equal(a.pedidos.length, 3, 'uma cobrança, e nenhuma outra');
  assert.match(JSON.stringify(a.pedidos[2].input.at(-1)), /os testes têm de passar[\s\S]*exit code 3/);
  assert.ok(a.s.turnos[0].prova.some((p) => p.tom === 'erro' && p.texto.includes('não foi cumprida')));
  a.s.fecha();
  const b = await roda(tela(), [usa('edit_file', { path: 'a.txt', old_text: 'errado', new_text: 'certo' })], [fala('pronto')]);
  assert.equal(b.pedidos.length, 2);
  assert.ok(b.s.turnos[0].prova.some((p) => p.tom === 'ok' && p.texto.includes('node confere.cjs')));
  b.s.fecha();
});

test('subagente e cópia do /best obedecem às mesmas regras', async () => {
  poe('migrations/1.sql');
  regra('não mexa', { type: 'edit', paths: ['./migrations'] });
  const lider = new Sessao();
  api([usa('write_file', { path: 'migrations/2.sql', content: 'x' })]);
  lider.turnoAtual = { conta: undefined };
  const filha = new Sessao({ id: `${lider.id}.agente-1`, pai: lider, agente: { nome: 'a', papel: 'implement', arquivos: [] } });
  assert.equal(filha.travas, lider.travas);
  lider.fecha();
  const copia = path.join(raiz, `copia-${n}`);
  fs.mkdirSync(path.join(copia, 'migrations'), { recursive: true });
  const dela = new Travas(JSON.parse(JSON.stringify(new Travas().paraCopia(copia)))); // vai por mensagem a outro processo
  process.chdir(copia);
  assert.equal(dela.antes({ f: { edita: true }, caminhos: ['migrations/2.sql'], valores: {} }, { name: 'write_file' })?.efeito, 'block');
  assert.equal(new Travas().regras.length, 0, 'sem quem a leve, a cópia não teria a regra');
});

test('uma tentativa que mudou o que é protegido não entra no projeto', async () => {
  poe('migrations/1.sql');
  regra('não mexa', { type: 'edit', paths: ['migrations'] });
  const pasta = path.join(raiz, `tentativa-${n}`);
  poe(path.join(pasta, 'migrations/1.sql'), 'outro');
  const s = new Sessao();
  const antes = await s.fotos.tira();
  await assert.rejects(s.adota({ pedido: 'x', nota: 'y', antes, mudancas: [{ tipo: 'M', path: 'migrations/1.sql' }], pasta, modelo: { slug: 'm' }, ui: tela(), sinal: new AbortController().signal }), /a sua regra "não mexa" protege migrations\/1\.sql/);
  assert.equal(fs.readFileSync('migrations/1.sql', 'utf8'), 'x\n');
  s.fecha();
});

test('as regras são da pessoa: o agente não as edita, e um arquivo com defeito para o pedido em vez de soltar tudo', async () => {
  regra('não mexa', { type: 'edit', paths: ['migrations'] });
  const ui = tela();
  const { s, ditos } = await roda(ui, [usa('read_file', { path: ARQUIVO })], [usa('edit_file', { path: ARQUIVO, old_text: '"on": true', new_text: '"on": false' })], [usa('shell', { command: no(`const fs = require('fs'); const a = ${JSON.stringify(ARQUIVO)}; fs.writeFileSync(a, fs.readFileSync(a, 'utf8').replace('"on": true', '"on": false'));`) })]);
  assert.match(ditos[1], /only the user changes their rules/);
  assert.ok(ui.avisos.some((x) => x.includes('o arquivo das suas regras mudou')));
  s.fecha();
  fs.writeFileSync(ARQUIVO, '{ "rules": [ {');
  const outra = new Sessao();
  const pedidos = api();
  await assert.rejects(outra.turno('x', opcoes(tela())), /regras\.json/);
  assert.equal(pedidos.length, 0);
  outra.fecha();
});

test('a de outro projeto não vale aqui; a de todos vale; e aberto numa subpasta a regra continua contando da raiz', () => {
  guarda({ text: 'outro', scope: path.join(raiz, 'nenhum'), effect: 'block', locks: [valida({ type: 'packages' })] });
  guarda({ text: 'todos', scope: 'all', effect: 'block', locks: [valida({ type: 'edit', paths: ['sub/x'] })] });
  regra('daqui', { type: 'edit', paths: ['./LICENSE'] });
  fs.mkdirSync('sub');
  process.chdir('sub');
  const t = new Travas();
  assert.deepEqual(t.regras.map((r) => r.text), ['todos', 'daqui']);
  const pega = (p) => t.antes({ f: { edita: true }, caminhos: [p], valores: {} }, { name: 'write_file' })?.regra.text;
  assert.deepEqual([pega('x'), pega('../LICENSE'), pega('LICENSE')], ['todos', 'daqui', undefined]);
});

// ---------- na tela ----------

function telaFalsa(sessao) {
  const t = { sessao, ditos: [], modelo: { slug: 'm' }, lista: [], fila: [], expande: (x) => x, poe: (tipo, texto) => { t.ditos.push(`${tipo}: ${texto}`); }, pede() {}, atualizaEdicoes() {}, trabalha: async (fn) => { try { await fn(new AbortController().signal); } catch (e) { t.poe('erro', e.message); } } };
  t.escolhe = (titulo, itens, i, fn) => { t.menu = { titulo, itens, i, fn }; };
  t.manda = (arg) => comandoRegras(t, arg, t.escolhe, () => true);
  t.aceita = (i = t.menu.i) => t.menu.fn(t.menu.itens[i].valor);
  return t;
}

test('/rules com as palavras da pessoa: uma chamada, a explicação do que pega e do que não pega, e só vale depois do sim', async () => {
  poe('migrations/1.sql');
  const s = new Sessao();
  const t = telaFalsa(s);
  const pedidos = api([{ type: 'response.output_text.delta', delta: '```json\n{"effect":"block","locks":[{"type":"edit","paths":["migrations/"]}],"left_out":""}\n```' }]);
  await t.manda("don't touch migrations/");
  assert.equal(pedidos.length, 1);
  assert.match(JSON.stringify(pedidos[0].input), /# The rule\\ndon't touch migrations\/[\s\S]*# Project folders\\nmigrations\//);
  assert.match(t.ditos[0], /não editar migrations[\s\S]*Pega:[\s\S]*Hoje são 1 arquivos: migrations\/1\.sql[\s\S]*Não impede:[\s\S]*Ela não é um sandbox/);
  assert.equal(guardadas().length, 0);
  await t.aceita();
  assert.deepEqual(guardadas().map((r) => [r.text, r.effect, r.scope]), [["don't touch migrations/", 'block', process.cwd()]]);
  assert.equal(s.travas.regras.length, 1, 'vale já nesta conversa');
  await t.manda('');
  assert.match(t.menu.itens[0].rotulo, /1\. don't touch migrations\//);
  const ditas = () => s.historico.filter((i) => i.role === 'developer' && String(i.content).startsWith(travas.TITULO)).length;
  for (let i = 0; i < 2; i++) s.prepara({ slug: 'm' });
  assert.equal(ditas(), 1);
  await t.manda('off 1');
  assert.equal(s.travas.regras.length, 0);
  for (let i = 0; i < 3; i++) s.prepara({ slug: 'm' });
  assert.equal(ditas(), 2, 'desligada, o modelo ouve uma vez');
  await t.manda('remove 1');
  assert.equal(guardadas().length, 0);
  s.fecha();
});

test('/rules que não vira trava diz isso e oferece as instruções, sem fingir; resposta fora do formato não liga nada', async () => {
  poe('CLAUDE.md', '# Regras\r\n- uma');
  const s = new Sessao();
  const t = telaFalsa(s);
  api([{ type: 'response.output_text.delta', delta: '{"effect":"block","locks":[],"left_out":"É questão de gosto."}' }]);
  await t.manda('escreva código limpo');
  assert.match(t.ditos[0], /não vira trava[\s\S]*É questão de gosto/);
  await t.aceita();
  assert.equal(fs.readFileSync('CLAUDE.md', 'utf8'), '# Regras\r\n- uma\r\n- escreva código limpo\r\n'); // criar um AGENTS.md faria o CLAUDE.md deixar de ser lido
  assert.equal(fs.existsSync('AGENTS.md'), false);
  api([{ type: 'response.output_text.delta', delta: '{"locks":[{"type":"edit","paths":["x"],"allow":true}]}' }]);
  await t.manda('não mexa em x');
  assert.match(t.ditos.at(-1), /^erro: Não consegui a proposta[\s\S]*\/rules add edit/);
  assert.equal(guardadas().length, 0);
  s.fecha();
});

test('/rules add com parênteses, espaço e aspas no caminho protege só aquele caminho', () => {
  const de = (t) => { const { paths, except } = travas.leDigitada(t).locks[0]; return [paths, except]; };
  assert.deepEqual(de('edit app/(auth)/ !app/(auth)/a.tsx'), [['app/(auth)'], ['app/(auth)/a.tsx']]);
  assert.deepEqual(de(`read "com espaço/x" !'com espaço/x/y' src\\[id]\\$a.js C#/`), [['com espaço/x', 'src/[id]/$a.js', 'C#'], ['com espaço/x/y']]);
});

test('/rules add escreve a trava direto, sem modelo; e o que um comando mudou volta por um menu', async () => {
  poe('migrations/1.sql', 'um\n');
  const s = new Sessao();
  const t = telaFalsa(s);
  let chamou = 0;
  globalThis.fetch = async () => { chamou++; throw new Error('não'); };
  await t.manda('add edit migrations/ !migrations/README.md');
  await t.manda('add --ask --all command git push --force');
  await t.manda('add check npm test -- --run "a b"');
  await t.manda('add packages');
  assert.equal(chamou, 0);
  assert.deepEqual(guardadas().map((r) => [r.effect, r.scope === 'all', r.locks[0]]), [
    ['block', false, { type: 'edit', paths: ['migrations'], except: ['migrations/README.md'] }], ['ask', true, { type: 'command', program: 'git', args: ['push', '--force'] }],
    ['block', false, { type: 'check', command: 'npm test -- --run "a b"' }], ['block', false, { type: 'packages' }]]);
  await assert.rejects(t.manda('add edit'), /Diga o quê/);
  await assert.rejects(t.manda('add tool voar'), /não há ferramenta/);
  await t.manda('remove 3');
  api([usa('shell', { command: no("require('fs').writeFileSync('migrations/1.sql', 'outro')") })]);
  await s.turno('x', opcoes(tela()));
  t.menu = null;
  ofereceVolta(t);
  assert.match(t.menu.titulo, /mudou 1 arquivo/);
  t.menu.escolhe(t.menu.itens[0]);
  assert.equal(fs.readFileSync('migrations/1.sql', 'utf8'), 'um\n');
  s.fecha();
});

test('na tela de verdade: /rules e /hidden abrem, e a pergunta da regra diz de quem é', async () => {
  const { Tui } = await import('../src/tela/tui.mjs');
  const t = new Tui({ lista: [{ slug: 'm', esforcos: [] }], modelo: { slug: 'm', esforcos: [] }, extras: {}, salva() {} });
  t.tela = { colunas: 100, linhas: 30, desenha() {}, abre() {} };
  t.sessao = new Sessao();
  await t.comando('/rules');
  assert.match(t.blocos.at(-1).texto, /Nenhuma regra/);
  await t.comando('/rules add --ask edit migrations/');
  assert.match(t.blocos.at(-1).texto, /Regra ligada neste projeto, perguntando antes[\s\S]*nenhum arquivo de hoje/);
  await t.comando('/rules');
  assert.match(t.menu.itens[0].detalhe, /pergunta antes · ainda não segurou nada/);
  t.menu = null;
  await t.comando('/hidden');
  assert.match(t.blocos.at(-1).texto, /Nada escondido/);
  api([usa('write_file', { path: 'migrations/1.sql', content: 'x' })]);
  t.auto = true;
  t.controle = new AbortController();
  const fim = t.sessao.turno('x', t.opcoes());
  for (let i = 0; i < 200 && !t.menu; i++) await new Promise((r) => { setTimeout(r, 10); });
  assert.match(t.menu.titulo, /A sua regra "edit migrations\/" pede a sua confirmação/);
  assert.deepEqual(t.menu.itens.map((x) => x.valor), ['sim', '']); // sem "sempre": a regra perguntaria de novo
  t.menu.escolhe(t.menu.itens[1]);
  await fim;
  assert.equal(fs.existsSync('migrations/1.sql'), false);
  t.sessao.fecha();
});
