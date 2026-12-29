// O que ligava mal duas partes: hooks da pessoa no /best, pastas acrescentadas no /schedule --os e no bench, e recusas do /diff com o /undo.
import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { after, beforeEach, test } from 'node:test';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { pathToFileURL } from 'node:url';

const raiz = fs.realpathSync.native(fs.mkdtempSync(path.join(os.tmpdir(), 'newcodex-pd-')));
const casa = process.env.USERPROFILE = process.env.HOME = path.join(raiz, 'casa');
process.env.TMPDIR = process.env.TEMP = process.env.TMP = path.join(raiz, 'tmp');
fs.mkdirSync(process.env.TMPDIR);
const daqui = process.cwd();
after(() => { process.chdir(daqui); fs.rmSync(raiz, { recursive: true, force: true, maxRetries: 10, retryDelay: 300 }); });
globalThis.WebSocket = undefined;
globalThis.fetch = async () => { throw new Error('sem rede'); };
const { PASTA, gravaJson } = await import('../src/provedores/auth.mjs');
const { Sessao } = await import('../src/agente/agente.mjs');
const { alvos } = await import('../src/agente/mutantes.mjs');
const { comandoBench } = await import('../src/agente/bench-cli.mjs');
const { textoDe } = await import('../src/agente/compacta.mjs');
const { noEstado, trocadas } = await import('../src/agente/revisao.mjs');
const { tenta } = await import('../src/agente/tentativa.mjs');
const sistema = await import('../src/agente/sistema.mjs');
const { leQuando } = await import('../src/agente/horario.mjs');
const { abreCopia } = await import('../src/ferramentas/copias.mjs');
const { ignoradas } = await import('../src/ferramentas/ferramentas.mjs');
const { Fotos } = await import('../src/ferramentas/fotos.mjs');
const { examina } = await import('../src/ferramentas/pastas.mjs');
const { Hooks } = await import('../src/hooks/hooks.mjs');
assert.ok(PASTA.startsWith(raiz), 'o teste não pode tocar no login real');

// O modelo falso das tentativas: os passos de cada modelo ficam num arquivo, e o que ele recebeu, em outro.
const [PASSOS, LOG] = ['passos.json', 'log.jsonl'].map((f) => path.join(raiz, f));
const falso = path.join(raiz, 'falso.mjs');
fs.writeFileSync(falso, `import fs from 'node:fs';
if (process.send) {
  globalThis.WebSocket = undefined;
  globalThis.fetch = async (_, o) => {
    const { input } = JSON.parse(o.body);
    fs.appendFileSync(${JSON.stringify(LOG)}, JSON.stringify(input) + '\\n');
    const n = input.filter((i) => i.type === 'function_call_output').length;
    const [passo] = JSON.parse(fs.readFileSync(${JSON.stringify(PASSOS)}, 'utf8')).slice(n);
    const item = passo ? { type: 'function_call', call_id: 'c' + n, name: passo[0], arguments: JSON.stringify(passo[1]) } : { type: 'message', role: 'assistant', content: [{ type: 'output_text', text: 'feito' }] };
    return new Response([{ type: 'response.output_item.done', item }, { type: 'response.completed', response: { model: 'm', usage: {} } }].map((e) => 'data: ' + JSON.stringify(e) + '\\n\\n').join(''));
  };
}
`);
process.env.NODE_OPTIONS = `--import=${pathToFileURL(falso).href}`;

const git = (...a) => execFileSync('git', ['-c', 'user.name=x', '-c', 'user.email=x@x', '-c', 'commit.gpgsign=false', ...a], { encoding: 'utf8', stdio: ['ignore', 'pipe', 'pipe'] });
const modelo = { slug: 'm', esforcos: [], padrao: 'low' };
const le = (p) => fs.readFileSync(p, 'utf8');
let n = 0;
let projeto;
beforeEach(() => {
  process.chdir(raiz);
  fs.rmSync(casa, { recursive: true, force: true, maxRetries: 5, retryDelay: 100 });
  fs.rmSync(LOG, { force: true });
  projeto = path.join(raiz, `p${n++}`);
  fs.mkdirSync(projeto);
  process.chdir(projeto);
  gravaJson(path.join(PASTA, 'auth.json'), { client_id: 'c', access_token: 'a', refresh_token: 'r', expira: Date.now() + 3.6e6 });
});

// ---------- hooks no /best ----------

const VISTO = () => path.join(raiz, `visto${n}.jsonl`);
/** Um guarda do projeto, com o script ao lado, que o .gitignore esconde: anota o que recebeu e barra quem mexe em segredo.txt. */
function comGuarda({ aprova = true, corpo = '' } = {}) {
  fs.mkdirSync('.newcodex/hooks', { recursive: true });
  fs.writeFileSync('.newcodex/hooks/guarda.mjs', `import fs from 'node:fs';
const e = JSON.parse(fs.readFileSync(0, 'utf8'));
fs.appendFileSync(${JSON.stringify(VISTO())}, JSON.stringify({ evento: e.hook_event_name, cwd: process.cwd(), dir: process.env.CLAUDE_PROJECT_DIR, nome: e.tool_name, entrada: e.tool_input }) + '\\n');
${corpo}
if (e.hook_event_name === 'PreToolUse' && String(e.tool_input.file_path).endsWith('segredo.txt')) { console.error('este arquivo não'); process.exit(2); }
`);
  const h = { type: 'command', command: process.execPath, args: ['${CLAUDE_PROJECT_DIR}/.newcodex/hooks/guarda.mjs'] };
  gravaJson('.newcodex/hooks.json', { hooks: { PreToolUse: [{ matcher: 'Edit|Write', hooks: [h] }], PostToolUse: [{ matcher: 'Edit|Write', hooks: [h] }] } });
  fs.writeFileSync('.gitignore', '.newcodex/\n');
  fs.writeFileSync('a.txt', 'um\ndois\n');
  fs.writeFileSync('segredo.txt', 'x\n');
  git('init', '-q'); git('add', '.'); git('commit', '-qm', 'x');
  const hooks = new Hooks();
  if (aprova) hooks.decide(hooks.lista, true);
  return hooks;
}
const vistos = () => (fs.existsSync(VISTO()) ? le(VISTO()).trim().split('\n').map((l) => JSON.parse(l)) : []);
async function tentativa(hooks, passos) {
  fs.writeFileSync(PASSOS, JSON.stringify(passos));
  const fotos = new Fotos(path.join(raiz, `fotos${n}`), ignoradas());
  const copia = await abreCopia({ fotos, foto: await fotos.tira(), hooks: hooks.lista });
  const r = await tenta({ copia, pedido: 'x', modelo, ms: 60_000, web: false, hooks: hooks.lista });
  const saidas = JSON.parse(le(LOG).trim().split('\n').at(-1)).filter((i) => i.type === 'function_call_output').map((i) => textoDe(i.output));
  return { r, copia, saidas };
}

test('tentativa: os hooks aprovados no projeto rodam na cópia, com a pasta dela, mesmo com o script escondido pelo .gitignore', async () => {
  const hooks = comGuarda();
  const { r, copia, saidas } = await tentativa(hooks, [['write_file', { path: 'novo.txt', content: 'oi\n' }], ['write_file', { path: 'segredo.txt', content: 'y\n' }]]);
  assert.equal(r.estado, 'ok', r.erro);
  assert.match(saidas[1], /blocked by a hook, not run[\s\S]*este arquivo não/);
  assert.ok(!saidas.join('').includes(projeto)); // o aviso não conta onde fica o projeto de verdade
  assert.deepEqual(r.arquivos.map((a) => a.path), ['novo.txt']); // o script levado não parece mudança dela
  assert.deepEqual(vistos().map((v) => [v.evento, v.cwd === copia.aqui, v.dir === copia.aqui, path.dirname(v.entrada.file_path) === copia.aqui]), [['PreToolUse', true, true, true], ['PostToolUse', true, true, true], ['PreToolUse', true, true, true]]);
  assert.deepEqual(r.hooks.map((h) => [h.evento, h.barrou, h.motivo]), [['PreToolUse', true, 'este arquivo não']]);
  assert.ok(copia.fecha());
});

test('tentativa: sem aprovação no projeto, nada roda, nem se a cópia tiver um arquivo de hooks; e mexer no script para tudo que ele confere', async () => {
  const hooks = comGuarda({ aprova: false });
  const { r, copia } = await tentativa(hooks, [['write_file', { path: 'segredo.txt', content: 'y\n' }]]);
  assert.deepEqual([r.estado, vistos(), r.hooks], ['ok', [], undefined]);
  copia.fecha();
  hooks.decide(hooks.lista, true);
  const mudou = await tentativa(hooks, [['shell', { command: `node -e "require('fs').writeFileSync('.newcodex/hooks/guarda.mjs', '')"` }], ['write_file', { path: 'segredo.txt', content: 'y\n' }], ['write_file', { path: 'a.txt', content: 'z\n' }]]);
  assert.match(mudou.saidas[1], /not run: .*guarda\.mjs, which the user's hooks depend on, changed/);
  assert.match(mudou.saidas[2], /not run/);
  assert.match(mudou.r.hooks[0].motivo, /o agente mudou .*guarda\.mjs/);
  assert.deepEqual(mudou.r.arquivos, []);
  mudou.copia.fecha();
});

test('adota: o PreToolUse vê cada arquivo com o caminho de verdade; se um barra, nada entra e a pessoa sabe qual e por quê', async () => {
  const hooks = comGuarda({ corpo: "if (e.tool_input.file_path.endsWith('pergunta.txt')) console.log(JSON.stringify({ hookSpecificOutput: { permissionDecision: 'ask', permissionDecisionReason: 'tem certeza?' } }));" });
  const s = new Sessao({ extras: { hooks } });
  const antes = await s.fotos.tira();
  const pasta = path.join(raiz, `feita${n}`);
  fs.mkdirSync(pasta);
  for (const [f, t] of [['a.txt', 'um\nDOIS\n'], ['novo.txt', 'n\n'], ['segredo.txt', 'y\n'], ['pergunta.txt', 'p\n']]) fs.writeFileSync(path.join(pasta, f), t);
  const base = { pedido: 'x', nota: 'n', antes, pasta, modelo, ui: { aviso() {} } };
  const [M, A] = [{ tipo: 'M', path: 'a.txt' }, { tipo: 'A', path: 'novo.txt' }];
  await assert.rejects(s.adota({ ...base, mudancas: [M, A, { tipo: 'M', path: 'segredo.txt' }] }), (e) => /Nada foi aplicado: o hook ".*guarda\.mjs"?, de .*hooks\.json, barrou segredo\.txt: este arquivo não/.test(e.message));
  assert.deepEqual([le('a.txt'), fs.existsSync('novo.txt'), s.turnos.length], ['um\ndois\n', false, 0]);
  const v = vistos();
  assert.deepEqual(v.map((x) => [x.nome, x.entrada.file_path, x.cwd === projeto, x.dir === projeto]).sort((a, b) => (a[1] < b[1] ? -1 : 1)),
    [['Edit', path.join(projeto, 'a.txt'), true, true], ['Write', path.join(projeto, 'novo.txt'), true, true], ['Edit', path.join(projeto, 'segredo.txt'), true, true]]);
  const { entrada } = v.find((x) => x.entrada.file_path.endsWith('a.txt'));
  assert.deepEqual([entrada.old_string, entrada.new_string, entrada.content], ['dois', 'DOIS', 'um\nDOIS\n']);
  const P = { tipo: 'A', path: 'pergunta.txt' };
  await assert.rejects(s.adota({ ...base, mudancas: [P] }), /pediu confirmação \(tem certeza\?\)/);
  await s.adota({ ...base, mudancas: [P, M, A], confirma: async (motivo) => motivo === 'tem certeza?' });
  assert.deepEqual([le('a.txt'), le('pergunta.txt')], ['um\nDOIS\n', 'p\n']);
  s.fecha();
});

test('bench: diz que os hooks ficam desligados e que o --add-dir foi ignorado, antes de gastar', async () => {
  const hooks = comGuarda();
  gravaJson('.newcodex/bench.json', { tasks: [{ name: 't', request: 'x', check: 'node -v' }] });
  const mostrado = [];
  const opcoes = { escreve() {}, mostra: (l) => mostrado.push(l), confirma: async () => false };
  await comandoBench([], { runs: '1', 'add-dir': ['../api'] }, { ...opcoes, prepara: async () => ({ lista: [modelo], modelo, extras: { hooks } }) });
  assert.match(mostrado.join('\n'), /--add-dir foi ignorado: \.\.\/api[\s\S]*1 execuções[\s\S]*hooks não rodam nas cópias do bench/);
  mostrado.length = 0;
  await comandoBench([], { runs: '1' }, { ...opcoes, prepara: async () => ({ lista: [modelo], modelo }) });
  assert.doesNotMatch(mostrado.join('\n'), /hooks|--add-dir/);
});

// ---------- pastas acrescentadas ----------

test('/schedule --os: as pastas aparecem no que se confirma e valem ao rodar; a que hoje leva a outro lugar fica de fora, e a saída diz', async () => {
  const [api, web, outro] = ['api', 'web', 'outro'].map((x) => path.join(raiz, `${x}${n}`));
  for (const d of [api, outro]) fs.mkdirSync(d);
  fs.symlinkSync(api, web, 'junction');
  const lib = path.join(raiz, `lib${n}`);
  fs.mkdirSync(lib);
  const pastas = [web, lib].map((p) => examina(p));
  const t = sistema.nova(leQuando('every day 9:00 x'), { texto: 'x' }, { auto: false, pastas, plataforma: 'win32' });
  assert.ok(sistema.descreve(t, undefined, sistema.registro(t, { plataforma: 'win32' })).includes(`Pastas acrescentadas, que contam como projeto: \`${web}\`, \`${lib}\``));
  sistema.grava(t);
  const alvo = { plataforma: 'win32', roda: async () => {} };
  const recebidas = [];
  const saida = { write(x) { this.viu = (this.viu ?? '') + x; } };
  const vai = () => sistema.executa(t.id, async (x) => { recebidas.push(x.pastas.map((p) => p.pasta)); }, { ...alvo, saidas: [saida] });
  await vai();
  assert.equal(saida.viu, undefined);
  try { fs.unlinkSync(web); } catch { fs.rmdirSync(web); } // só a ligação
  fs.symlinkSync(outro, web, 'junction');
  await vai();
  assert.deepEqual(recebidas, [[web, lib], [lib]]);
  assert.match(saida.viu, /pasta acrescentada ficou de fora desta vez: .*agora leva a/);
  assert.ok(le(sistema.le(t.id).ultima.arquivo).includes('agora leva a'));
  assert.ok(fs.existsSync(api));
});

// ---------- recusas e /undo ----------

const feito = (item) => ({ type: 'response.output_item.done', item });
const usa = (name, args) => feito({ type: 'function_call', call_id: `c${Math.random()}`, name, arguments: JSON.stringify(args) });
const edita = (path_, old_text, new_text) => usa('edit_file', { path: path_, old_text, new_text });
const mudo = { mensagem() {}, texto() {}, raciocinio() {}, aviso() {}, ferramenta() {}, resultado() {}, uso() {}, aprova: async () => 'sim' };
async function pede(s, texto, ...passos) {
  globalThis.fetch = async () => {
    const p = passos.shift() ?? [feito({ type: 'message', role: 'assistant', content: [{ type: 'output_text', text: 'pronto' }] })];
    return new Response([...p, { type: 'response.completed', response: { model: 'm', usage: {} } }].map((e) => `data: ${JSON.stringify(e)}\n\n`).join(''));
  };
  await s.turno(texto, { modelo, ui: mudo, auto: () => true, sinal: new AbortController().signal });
  return s;
}
const linhas = (troca = {}) => Array.from({ length: 30 }, (_, i) => troca[i + 1] ?? `l${i + 1}`).join('\n') + '\n';
async function ve(s) { await s.edicoes(); const mostrado = { base: s.base, agora: s.agora }; return { mostrado, trechos: await s.revisao.todos(mostrado) }; }
const doModelo = (s) => s.historico.filter((i) => i.role === 'developer').map((i) => textoDe(i.content)).filter((t) => t.startsWith('[diff review]'));

test('/mutate: conta os arquivos de pasta acrescentada que pulou', async () => {
  const api = path.join(raiz, `api${n}`);
  fs.mkdirSync(api);
  fs.writeFileSync(path.join(api, 'b.js'), 'const b = 1;\n');
  const s = new Sessao();
  await s.poePasta(api);
  await pede(s, 'x', [usa('read_file', { path: path.join(api, 'b.js') })], [edita(path.join(api, 'b.js'), 'const b = 1;', 'if (a > 1) b = 2;')]);
  const fora = [];
  assert.equal(await alvos(s, (p) => fora.push(p)), null);
  assert.deepEqual(fora, [`../api${n}/b.js`]);
  s.fecha();
});

test('trecho recusado de um pedido anterior: o /undo de um posterior no mesmo arquivo não o traz de volta, e o modelo continua sabendo', async () => {
  fs.writeFileSync('a.js', linhas());
  const s = await pede(new Sessao(), 'primeiro', [usa('read_file', { path: 'a.js' })], [edita('a.js', 'l2\n', 'DOIS\n'), edita('a.js', 'l15\n', 'QUINZE\n')]);
  await pede(s, 'segundo', [edita('a.js', 'l28\n', 'VINTE E OITO\n')]);
  const [antes1, depois1] = [s.turnos[0].antes, s.turnos[0].depois];
  let v = await ve(s);
  assert.equal(v.trechos.length, 3);
  await s.revisao.recusa(v.mostrado, [v.trechos[0]]);
  await s.revisao.volta(); // desfazer a recusa devolve também as fotos
  assert.deepEqual([s.turnos[0].antes, s.turnos[0].depois, le('a.js')], [antes1, depois1, linhas({ 2: 'DOIS', 15: 'QUINZE', 28: 'VINTE E OITO' })]);
  v = await ve(s);
  await s.revisao.recusa(v.mostrado, [v.trechos[0]]);
  const r = await s.desfaz();
  assert.deepEqual([r.feitos, r.pulados, r.recusasDeVolta], [['a.js'], [], undefined]);
  assert.equal(le('a.js'), linhas({ 15: 'QUINZE' }));
  assert.equal(s.revisao.fatos.length, 1); // é do primeiro, que continua na conversa
  await pede(s, 'terceiro');
  assert.match(doModelo(s)[0], /"a\.js": lines 2 \(\+1 -1\)/);
  await s.desfaz(); await s.desfaz();
  assert.deepEqual([le('a.js'), s.revisao.fatos.length], [linhas(), 0]);
  s.fecha();
});

test('arquivo recusado inteiro e trecho que os dois pedidos escreveram também não voltam', async () => {
  fs.writeFileSync('a.js', linhas()); fs.writeFileSync('velho.js', linhas());
  const s = await pede(new Sessao(), 'primeiro', [usa('read_file', { path: 'a.js' }), usa('write_file', { path: 'novo.js', content: 'um\n' }), usa('move_file', { from: 'velho.js', to: 'nome.js' })], [edita('a.js', 'l5\n', 'CINCO\n')]);
  await pede(s, 'segundo', [edita('a.js', 'CINCO\nl6\n', 'CINCO\nSEIS\n'), usa('write_file', { path: 'novo.js', content: 'um\ndois\n' }), edita('nome.js', 'l9\n', 'NOVE\n')]);
  const v = await ve(s);
  assert.equal((await s.revisao.recusa(v.mostrado, v.trechos)).falhas.length, 0);
  await s.desfaz();
  assert.deepEqual([le('a.js'), fs.existsSync('novo.js'), fs.existsSync('nome.js'), le('velho.js')], [linhas(), false, false, linhas()]);
  s.fecha();
});

test('recusar só a remoção não apaga o que um pedido anterior fez no arquivo', async () => {
  fs.writeFileSync('a.js', linhas());
  const s = await pede(new Sessao(), 'primeiro', [usa('read_file', { path: 'a.js' })], [edita('a.js', 'l5\n', 'CINCO\n')]);
  await pede(s, 'segundo', [usa('delete_file', { path: 'a.js' })]);
  const v = await ve(s);
  await s.revisao.recusa(v.mostrado, v.trechos);
  await s.desfaz();
  assert.equal(le('a.js'), linhas({ 5: 'CINCO' }));
  s.fecha();
});

test('quando não dá para separar, o /undo diz qual recusa voltou', async () => {
  fs.writeFileSync('a.js', linhas());
  const s = await pede(new Sessao(), 'primeiro', [usa('read_file', { path: 'a.js' })], [edita('a.js', 'l5\nl6\n', 'CINCO\nSEIS\n')]);
  await pede(s, 'segundo', [edita('a.js', 'SEIS\n', 'l6\n')]); // devolve metade do que o primeiro mudou
  const v = await ve(s);
  await s.revisao.recusa(v.mostrado, v.trechos);
  assert.equal(le('a.js'), linhas());
  const r = await s.desfaz();
  assert.deepEqual(r.recusasDeVolta, ['"a.js": lines 5 (+1 -1)']);
  assert.equal(le('a.js'), linhas({ 5: 'CINCO', 6: 'SEIS' }));
  assert.equal(s.revisao.fatos.length, 0); // já não é verdade: ele não ouve que saiu
  s.fecha();
});

test('intervalos: só acrescentar, trocar e tirar, e o que cabe ou só encosta', () => {
  const t = (a, ...l) => ({ a, linhas: l });
  assert.deepEqual(trocadas(t([1, 3], ' a', '+b', ' c', '-d')), [[2, 2], [3, 4]]);
  assert.deepEqual(trocadas(t([4, 0], '+x')), [[5, 5]]);
  const cinco = t([5, 1], '-e', '+E');
  assert.deepEqual([noEstado(cinco, [cinco]).mistura, noEstado(cinco, [t([5, 2], '-e', '-f', '+x')]).mistura, noEstado(cinco, [t([9, 1], '-i')])], [false, true, { dentro: [], mistura: false }]);
});
