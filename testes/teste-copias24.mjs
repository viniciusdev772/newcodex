// Testes de antes no código novo (/check tests), o que dá para tirar (/prune) e o ensaio de merge (/merge): tudo em cópias, por código de saída.
import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { after, beforeEach, test } from 'node:test';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';

const raiz = fs.realpathSync.native(fs.mkdtempSync(path.join(os.tmpdir(), 'newcodex-c24-')));
process.env.USERPROFILE = process.env.HOME = path.join(raiz, 'casa');
process.env.GIT_CONFIG_GLOBAL = path.join(raiz, 'gitconfig');
process.env.GIT_CONFIG_NOSYSTEM = '1';
fs.writeFileSync(process.env.GIT_CONFIG_GLOBAL, '[user]\n\tname = t\n\temail = t@t\n[init]\n\tdefaultBranch = main\n[core]\n\tautocrlf = false\n');
const daqui = process.cwd();
after(() => { process.chdir(daqui); fs.rmSync(raiz, { recursive: true, force: true, maxRetries: 10, retryDelay: 300 }); });
globalThis.WebSocket = undefined;
const { PASTA, gravaJson } = await import('../src/provedores/auth.mjs');
const { Sessao } = await import('../src/agente/agente.mjs');
const { ensaia, leMergeTree, linhas, pedidoDe } = await import('../src/agente/juncao.mjs');
const { testa } = await import('../src/agente/mutantes.mjs');
const { pedacos, relatorio: relatoDaPoda, saemJuntos } = await import('../src/agente/poda.mjs');
const { ligaAuto, marca, passou } = await import('../src/agente/regressao.mjs');
const { compara, mudados, relatorio, ultimo } = await import('../src/agente/testes-velhos.mjs');
const { Tui } = await import('../src/tela/tui.mjs');
assert.ok(PASTA.startsWith(raiz), 'o teste não pode tocar no login real');

let n = 0;
beforeEach(() => {
  const pasta = path.join(raiz, `p${n++}`);
  fs.mkdirSync(pasta);
  process.chdir(pasta);
  gravaJson(path.join(PASTA, 'auth.json'), { client_id: 'c', access_token: 'a', refresh_token: 'r', expira: Date.now() + 3.6e6 });
});

const feito = (item) => ({ type: 'response.output_item.done', item });
const fala = (text) => feito({ type: 'message', role: 'assistant', content: [{ type: 'output_text', text }] });
const usa = (name, args) => feito({ type: 'function_call', call_id: `${Math.random()}`, name, arguments: JSON.stringify(args) });
function api(...passos) {
  const pedidos = [];
  globalThis.fetch = async (_, o) => {
    pedidos.push(JSON.parse(o.body));
    return new Response([...passos[pedidos.length - 1] ?? [fala('fim')], { type: 'response.completed', response: { model: 'm', usage: {} } }].map((e) => `data: ${JSON.stringify(e)}\n\n`).join(''));
  };
  return pedidos;
}
const sinal = () => new AbortController().signal;
const mudo = { mensagem() {}, texto() {}, raciocinio() {}, aviso() {}, ferramenta() {}, resultado() {}, uso() {}, aprova: async () => 'sim' };
/** Um pedido em que o agente roda um comando que grava estes arquivos (null apaga). Fica fora do projeto o que o faz. */
async function pede(s, arquivos, ...depois) {
  const passo = path.join(raiz, `passo-${n}-${Math.random()}.json`);
  fs.writeFileSync(passo, JSON.stringify(arquivos));
  const pedidos = api([usa('shell', { command: `node "${escreve}" "${passo.replaceAll('\\', '/')}"` })], ...depois, [fala('ok')]);
  await s.turno('mude', { modelo: { slug: 'm' }, ui: mudo, auto: () => true, sinal: sinal() });
  return pedidos;
}
const escreve = path.join(raiz, 'escreve.cjs').replaceAll('\\', '/');
fs.writeFileSync(escreve, "const fs = require('fs'), path = require('path'); for (const [p, c] of Object.entries(JSON.parse(fs.readFileSync(process.argv[2], 'utf8')))) { if (c === null) fs.rmSync(p); else { fs.mkdirSync(path.dirname(p), { recursive: true }); fs.writeFileSync(p, c); } }");
const poe = (arquivos) => { for (const [p, c] of Object.entries(arquivos)) { fs.mkdirSync(path.dirname(p), { recursive: true }); fs.writeFileSync(p, c); } };
const RODA = "const fs = require('fs'); for (const f of fs.readdirSync('test').filter((x) => x.endsWith('.test.js')).sort()) require('./test/' + f);\n";
const base = (s, x) => ({ fotos: s.fotos, antes: x.turno.antes, agora: x.agora, testes: x.testes, sinal: sinal(), ui: mudo });
const semCopias = () => assert.deepEqual(fs.existsSync(path.join(PASTA, 'antes')) ? fs.readdirSync(path.join(PASTA, 'antes')) : [], []);
const retrato = () => Object.fromEntries(fs.readdirSync('.', { recursive: true }).map(String).filter((p) => !p.startsWith('.git') && !p.startsWith('node_modules') && fs.statSync(p).isFile()).sort().map((p) => [p, fs.readFileSync(p, 'latin1')]));

// ---------- testes de antes ----------

const A = "const assert = require('assert');\nconst { soma } = require('../soma.js');\nassert.equal(soma(1, 2), 3);\n// meio\n// meio\nassert.equal(soma(0, 0), 0);\n";

test('valor esperado trocado: o teste de antes falha no código novo, com a linha e sem acusar', async () => {
  poe({ 'roda.js': RODA, 'soma.js': 'exports.soma = (a, b) => a + b;\n', 'test/a.test.js': A, 'test/b.test.js': "require('assert').ok(true); // b\n" });
  const s = new Sessao();
  const pedidos = await pede(s, { 'soma.js': 'exports.soma = (a, b) => a + b + (a && 1);\n', 'test/a.test.js': A.replace('2), 3', '2), 4').replace('0, 0), 0', '0, 0), -0 + 0'), 'test/b.test.js': "require('assert').ok(1); // b\n" }, [usa('shell', { command: 'node roda.js' })]);
  const fim = s.turnos[0].prova.at(-1);
  assert.deepEqual([fim.tom, fim.texto], ['aviso', 'este pedido mudou testes que já existiam: test/a.test.js, test/b.test.js · /check tests roda os de antes no código novo']);
  assert.ok(!JSON.stringify(pedidos).includes('check tests')); // só para a pessoa
  const antes = retrato();
  const alvo = await ultimo(s);
  assert.deepEqual(alvo.testes.map((t) => t.path), ['test/a.test.js', 'test/b.test.js']);
  const r = await compara('node roda.js', base(s, alvo));
  assert.equal(r.estado, 'falha');
  assert.deepEqual(r.arquivos.map((t) => [t.path, t.trechos.map((x) => x.linhas)]), [['test/a.test.js', [['-assert.equal(soma(1, 2), 3);', '+assert.equal(soma(1, 2), 4);']]]]);
  assert.match(relatorio(r), /falham no código novo.*de propósito\ntest\/a\.test\.js: .*código 1.*\n {2}linha 3\n {2}-assert\.equal\(soma\(1, 2\), 3\);\n {2}\+assert\.equal\(soma\(1, 2\), 4\);$/s);
  assert.deepEqual(retrato(), antes);
  semCopias();
  s.fecha();
});

test('o código de saída separa o teste que falhou do que nem carrega, quando o comando os separa', async () => {
  // Como o pytest: 1 quando um teste falha, 2 quando o arquivo não carrega.
  poe({ 'roda.js': "let t; try { t = require('./test/a.test.js'); } catch { process.exit(2); } try { t(); } catch { process.exit(1); }\n", 'x.js': 'exports.f = () => 1; exports.g = 1;\n', 'test/a.test.js': "const x = require('../x.js');\nmodule.exports = () => { if (x.f() !== 1) throw 1; };\n" });
  const s = new Sessao();
  await pede(s, { 'x.js': 'exports.f = () => 2;\n', 'test/a.test.js': "const x = require('../x.js');\nmodule.exports = () => { if (x.f() !== 2) throw 1; };\n" });
  let r = await compara('node roda.js', base(s, await ultimo(s)));
  assert.deepEqual([r.estado, r.arquivos[0].codigo, r.arquivos[0].rodou], ['falha', 1, true]);
  assert.match(relatorio(r), /o teste antigo rodou e falhou com código 1/);
  // O que o teste importava saiu: sai com o mesmo código de um arquivo que não carrega, e não se afirma que ele falhou.
  poe({ 'x.js': 'exports.f = () => 2;\n', 'test/a.test.js': "const { f } = require('../x.js');\nif (!f) throw 1;\nmodule.exports = () => {};\n" });
  const s2 = new Sessao();
  await pede(s2, { 'x.js': 'exports.h = () => 2;\n', 'test/a.test.js': "const { h } = require('../x.js');\nif (!h) throw 1;\nmodule.exports = () => {};\n" });
  r = await compara('node roda.js', base(s2, await ultimo(s2)));
  assert.deepEqual([r.estado, r.arquivos[0].codigo, r.arquivos[0].rodou], ['falha', 2, null]);
  assert.match(relatorio(r), /não dá para saber se ele chegou a rodar/);
  s.fecha(); s2.fecha();
});

test('sem acusar: só acrescentar, mudar de lugar, já falhar antes, falhar com os de agora, passar; e o apagado que falharia', async () => {
  poe({ 'roda.js': RODA, 'soma.js': 'exports.soma = (a, b) => a + b;\n', 'test/a.test.js': A, 'test/velho.test.js': "require('assert').ok(1);\n" });
  const s = new Sessao();
  await pede(s, { 'test/a.test.js': `${A}assert.equal(soma(2, 2), 4);\n`, 'test/novo.test.js': "require('assert').ok(1);\n", 'test/velho.test.js': null });
  assert.equal(await ultimo(s), null);
  assert.ok(!s.turnos[0].prova.some((p) => p.texto.includes('/check tests')));
  await pede(s, { 'test/a.test.js': A.replace('3);', '1 + 2);') });
  let alvo = await ultimo(s);
  assert.equal((await compara('node roda.js', base(s, alvo))).estado, 'passa');
  assert.equal((await compara('node roda.js | node -e "1"', base(s, alvo))).estado, 'esconde');
  assert.equal((await compara(`node "${process.cwd().replaceAll('\\', '/')}/roda.js"`, base(s, alvo))).estado, 'cita');
  assert.equal((await compara('node -e "process.exit(5)"', base(s, alvo))).estado, 'base');
  await pede(s, { 'soma.js': 'exports.soma = () => 9;\n', 'test/a.test.js': null });
  alvo = await ultimo(s);
  const r = await compara('node roda.js', base(s, alvo));
  assert.deepEqual([r.estado, r.arquivos.map((t) => t.tipo)], ['falha', ['D']]);
  assert.match(relatorio(r), /apagado neste pedido/);
  poe({ 'test/a.test.js': 'process.exit(3);\n' });
  await pede(s, { 'test/a.test.js': '// nada\n' });
  assert.equal((await compara('node roda.js', base(s, await ultimo(s)))).estado, 'ja');
  assert.deepEqual(await mudados(s.fotos, s.turnos[0].antes, s.turnos[0].antes), []);
  s.fecha();
});

test('CRLF e vários arquivos: só o culpado aparece, e o resultado esperado em arquivo também conta', async () => {
  poe({ 'roda.js': RODA, 'f.js': 'exports.f = () => 1;\r\n', 'test/esperado.json': '{\r\n  "f": 1\r\n}\r\n', 'test/a.test.js': "const e = require('./esperado.json');\r\nif (require('../f.js').f() !== e.f) process.exit(7);\r\n", 'test/c.test.js': '// c\r\n' });
  const s = new Sessao();
  await pede(s, { 'f.js': 'exports.f = () => 2;\r\n', 'test/esperado.json': '{\r\n  "f": 2\r\n}\r\n', 'test/c.test.js': '// d\r\n' });
  const r = await compara('node roda.js', base(s, await ultimo(s)));
  assert.deepEqual(r.arquivos.map((t) => [t.path, t.codigo]), [['test/esperado.json', 7]]);
  assert.match(relatorio(r), / {2}- {2}"f": 1\n {2}\+ {2}"f": 2/);
  s.fecha();
});

test('/check auto: uma linha com o que foi medido, e nada vai ao modelo', async () => {
  poe({ 'roda.js': RODA, 'soma.js': 'exports.soma = (a, b) => a + b;\n', 'test/a.test.js': A });
  passou('node roda.js'); marca(['node roda.js']); ligaAuto(true);
  const s = new Sessao();
  const pedidos = await pede(s, { 'soma.js': 'exports.soma = (a, b) => a + b + (a && 1);\n', 'test/a.test.js': A.replace('2), 3', '2), 4') });
  assert.equal(pedidos.length, 2);
  assert.match(s.turnos[0].prova.at(-1).texto, /^testes de antes deste pedido falham no código novo: test\/a\.test\.js · \/check tests/);
  await pede(s, { 'test/a.test.js': A.replace('2), 3', '2), 2 + 2') });
  assert.deepEqual([s.turnos[1].prova.at(-1).tom, /também passam/.test(s.turnos[1].prova.at(-1).texto)], ['ok', true]);
  semCopias();
  s.fecha();
});

// ---------- /prune ----------

const MIOLO = Array.from({ length: 12 }, (_, i) => `// ${i}`).join('\n');
const FONTE = `exports.f = (a) => a;\n${MIOLO}\nexports.g = 1;\n${MIOLO}\nexports.h = 1;\n${MIOLO}\n// fim\n`;

test('/prune: acha o que nenhum teste percebe, pula comentário e teste, e confere todos juntos', async () => {
  poe({ 'a.js': FONTE, 'confere.js': "const a = require('./a.js'); if (a.f(1) !== 2) process.exit(1); if (!a.g && !a.h) process.exit(2);\n" });
  const s = new Sessao();
  await pede(s, { 'a.js': FONTE.replace('=> a;', '=> a + 1;').replace('exports.g = 1;', 'exports.g = 2;').replace('// fim', '// outro fim'), 'novo.js': 'exports.x = 1;\n', 'usa.js': '// só nota\n', 'test/x.test.js': '1;\n', 'LEIA.md': 'oi\n' });
  const antes = retrato();
  const alvo = await pedacos(s);
  assert.deepEqual(alvo.todos.map((t) => [t.path, t.linha, t.novo === null]), [['a.js', 1, false], ['a.js', 14, false], ['novo.js', 1, true]]);
  for (const copias of [1, 2]) {
    const r = await testa('node confere.js', alvo.todos, { fotos: s.fotos, foto: alvo.foto, sinal: sinal(), ui: mudo, copias });
    assert.deepEqual([r.pegos, r.vivos.map((t) => t.path)], [1, ['a.js', 'novo.js']]);
    const j = await saemJuntos('node confere.js', r.vivos, { alvo, fotos: s.fotos, sinal: sinal(), ui: mudo, total: 60 });
    assert.deepEqual([j.juntos.length, j.conferido], [2, true]);
    assert.match(relatoDaPoda('node confere.js', r, { achados: 3, ...j }), /- a\.js:14 \(\+1 −1\)\n- novo\.js \(arquivo novo, \+1\)\nSem todos estes 2 juntos.*\nNenhum teste perceber não é o mesmo que ser inútil/);
  }
  assert.deepEqual(retrato(), antes);
  semCopias();
  s.fecha();
});

test('/prune: um serve de reserva do outro: sozinhos saem, juntos não', async () => {
  poe({ 'a.js': `\n${MIOLO}\n// x\n`, 'confere.js': "const a = require('./a.js'); if (!a.g && !a.h) process.exit(2);\n" });
  const s = new Sessao();
  await pede(s, { 'a.js': `exports.g = 1;\n${MIOLO}\nexports.h = 1;\n` });
  const alvo = await pedacos(s);
  const r = await testa('node confere.js', alvo.todos, { fotos: s.fotos, foto: alvo.foto, sinal: sinal(), ui: mudo });
  assert.equal(r.vivos.length, 2);
  const j = await saemJuntos('node confere.js', r.vivos, { alvo, fotos: s.fotos, sinal: sinal(), ui: mudo, total: 60 });
  assert.equal(j.juntos.length, 1);
  assert.match(relatoDaPoda('node confere.js', r, { achados: 2, ...j }), /só podem sair sozinhos/);
  assert.equal((await saemJuntos('node confere.js', r.vivos, { alvo, fotos: s.fotos, sinal: sinal(), ui: mudo, total: 0 })).conferido, false);
  s.fecha();
});

test('/prune: só o que o último pedido mudou; um arquivo criado antes fica de fora e é dito', async () => {
  poe({ 'a.js': FONTE });
  const s = new Sessao();
  await pede(s, { 'a.js': FONTE.replace('=> a;', '=> a + 1;'), 'criado.js': 'exports.x = 1;\n' });
  await pede(s, { 'a.js': FONTE.replace('=> a;', '=> a + 1;').replace('exports.h = 1;', 'exports.h = 3;'), 'criado.js': 'exports.x = 2;\n' });
  const alvo = await pedacos(s);
  assert.deepEqual([alvo.todos.map((t) => t.linha), alvo.criados], [[27], ['criado.js']]);
  s.fecha();
});

// ---------- /merge ----------

const g = (...a) => execFileSync('git', a, { encoding: 'utf8', stdio: ['ignore', 'pipe', 'pipe'] });
const commit = (arquivos, m = 'x') => { for (const [p, c] of Object.entries(arquivos)) if (c === null) fs.rmSync(p); else poe({ [p]: c }); g('add', '-A'); g('commit', '-qm', m); };
/** O que não pode mudar num ensaio: ramos, índice, stash, estado de merge, objetos e os arquivos. */
const estadoDoGit = () => [g('for-each-ref'), g('ls-files', '-s'), g('stash', 'list'), g('rev-parse', 'HEAD'), fs.readFileSync('.git/index', 'latin1'), fs.readdirSync('.git').sort().join(), g('count-objects', '-v'), retrato()];
const NUM = Array.from({ length: 12 }, (_, i) => `// ${i}\n`).join('');
async function ensaio(ramo, comandos = [], extra) {
  const s = new Sessao();
  const antes = estadoDoGit();
  try { return await ensaia(ramo, comandos, { fotos: s.fotos, sinal: sinal(), ui: mudo, ...extra }); } finally {
    s.fecha();
    assert.deepEqual(estadoDoGit(), antes, 'o ensaio mexeu no repositório');
    semCopias();
    assert.deepEqual(fs.readdirSync(os.tmpdir()).filter((x) => x.startsWith('newcodex-merge-')), []);
  }
}
const textos = (x) => linhas(x).map((l) => l.texto).join('\n');

test('/merge: conflitos por arquivo, com o que não tem commit, nos dois modos do Git', async () => {
  g('init', '-q');
  commit({ 'a.js': 'um\n', 'b.js': 'b\n', 'c.js': 'c\n', 'd.js': 'd\n' });
  g('checkout', '-qb', 'outro');
  commit({ 'a.js': 'dois\n', 'b.js': null, 'c.js': 'c2\n' });
  g('checkout', '-q', 'main');
  for (const p of ['vazio', 'alheio']) { fs.mkdirSync(p); execFileSync('git', ['init', '-q'], { cwd: p }); } // outros repositórios dentro deste
  fs.writeFileSync('alheio/x', '1');
  poe({ 'a.js': 'três\n', 'b.js': 'b mudado\n', 'solto.js': 'novo\n' }); // sem commit
  g('add', 'solto.js');
  for (const antigo of [false, true]) {
    const x = await ensaio('outro', ['node -e "1"'], { antigo });
    assert.deepEqual([x.estado, x.solto, x.conferidos.length], ['conflito', true, 0]);
    assert.deepEqual(x.conflitos, [{ path: 'a.js', tipo: antigo ? null : 'contents' }, { path: 'b.js', tipo: antigo ? null : 'modify/delete' }]);
    assert.match(textos(x), /Juntar outro com main \(com o que ainda não tem commit\) dá conflito em 2 arquivo\(s\):\n- a\.js\n- b\.js/);
    const p = pedidoDe(x, () => assert.fail());
    assert.match(p, /- "a\.js"[\s\S]*do not discard or stash[\s\S]*git merge --no-commit --no-ff [0-9a-f]{40}/);
  }
});

test('/merge: os dois lados passam sozinhos e juntos quebram, e o agente só recebe fatos', async () => {
  g('init', '-q');
  commit({ 'soma.js': `exports.soma = (a, b) => a + b;\n${NUM}`, 'usa.js': '1;\n', 'confere.js': "try { require('./usa.js'); } catch { process.exit(4); }\n", '.gitignore': 'node_modules/\n' });
  fs.mkdirSync('node_modules/dep', { recursive: true });
  fs.writeFileSync('node_modules/dep/index.js', '');
  g('checkout', '-qb', 'outro');
  commit({ 'soma.js': `exports.adiciona = (a, b) => a + b;\n${NUM}` });
  g('checkout', '-q', 'main');
  commit({ 'usa.js': "require('dep'); require('./soma.js').soma(1, 2);\n" });
  for (const antigo of [false, true]) {
    const x = await ensaio('outro', ['node confere.js', 'node -e "1"'], { antigo });
    assert.deepEqual([x.estado, x.solto, x.conferidos.map((c) => [c.estado, c.codigo])], ['limpo', false, [['soma', 4], ['passou', 0]]]);
    assert.match(textos(x), /passa em cada lado sozinho e falha com os dois juntos \(código 4\)/);
    assert.match(pedidoDe(x, () => 'arq.txt'), /"node confere\.js": exit code 0 on each side alone, exit code 4 on the merged code, twice\. Full output: arq\.txt/);
  }
  assert.ok(fs.existsSync('node_modules/dep/index.js'));
  // Já falha no outro ramo: não é culpa da junção.
  g('checkout', '-q', 'outro');
  commit({ 'confere.js': 'process.exit(6);\n' });
  g('checkout', '-q', 'main');
  const x = await ensaio('outro', ['node confere.js']);
  assert.equal(x.conferidos[0].estado, 'dele');
  assert.equal(pedidoDe(x, () => ''), null);
});

test('/merge: nada a juntar, sem base em comum, ramo que não existe, merge pela metade e pasta sem Git', async () => {
  await assert.rejects(async () => { const s = new Sessao(); try { await ensaia('x', [], { fotos: s.fotos, sinal: sinal(), ui: mudo }); } finally { s.fecha(); } }, /não é um repositório Git/);
  g('init', '-q');
  commit({ 'a.js': '1\n' });
  g('branch', 'velho');
  commit({ 'a.js': '2\n' });
  assert.equal((await ensaio('velho')).estado, 'nada');
  await assert.rejects(ensaio('nenhum'), /Não achei o ramo ou commit nenhum/);
  await assert.rejects(ensaio('--upload-pack=x'), /Não achei/);
  g('checkout', '-q', '--orphan', 'sozinho');
  commit({ 'z.js': '1\n' });
  const x = await ensaio('main');
  assert.equal(x.estado, 'semBase');
  assert.match(textos(x), /nenhum commit em comum/);
  assert.equal(pedidoDe(x, () => ''), null);
  g('checkout', '-q', 'velho');
  commit({ 'a.js': '3\n' });
  assert.throws(() => g('merge', 'main'));
  await assert.rejects(ensaio('main'), /merge pela metade/);
});

test('/merge: hooks, filtros e drivers da pessoa não rodam, e um arquivo com filtro é dito', async () => {
  g('init', '-q');
  const marcaFora = path.join(raiz, `rodou-${n}`).replaceAll('\\', '/');
  const dedo = `node -e "require('fs').writeFileSync('${marcaFora}','x');process.stdin.pipe(process.stdout)"`;
  commit({ '.gitattributes': '*.bin filter=meu\n*.lock merge=trava\n', 'g.bin': 'g\n', 'p.lock': '1\n', 'a.js': '1\n' });
  g('checkout', '-qb', 'outro');
  commit({ 'g.bin': 'g2\n', 'p.lock': '2\n' });
  g('checkout', '-q', 'main');
  commit({ 'p.lock': '3\n' });
  for (const v of ['clean', 'smudge']) g('config', `filter.meu.${v}`, dedo);
  g('config', 'filter.meu.required', 'true');
  g('config', 'merge.trava.driver', dedo);
  for (const h of ['post-index-change', 'post-checkout', 'pre-merge-commit', 'post-merge', 'pre-commit', 'reference-transaction']) fs.writeFileSync(`.git/hooks/${h}`, `#!/bin/sh\necho x > "${marcaFora}"\n`, { mode: 0o755 });
  poe({ 'a.js': '2\n' });
  const s = new Sessao();
  for (const antigo of [false, true]) {
    const x = await ensaia('outro', [], { fotos: s.fotos, sinal: sinal(), ui: mudo, antigo });
    assert.deepEqual([x.conflitos.map((c) => c.path), x.filtrados], [['p.lock'], ['g.bin']]);
    assert.match(textos(x), /não roda filtros do Git/);
  }
  poe({ 'g.bin': 'mudou aqui\n' });
  const x = await ensaia('outro', [], { fotos: s.fotos, sinal: sinal(), ui: mudo });
  assert.match(textos(x), /filtro do Git, como o LFS, que o ensaio não roda, e o conflito pode não existir: g\.bin/);
  assert.ok(!fs.existsSync(marcaFora), 'algo da pessoa rodou');
  s.fecha();
});

test('/merge: fim de linha do Windows não vira conflito, e o resto da cópia fica como no disco', async () => {
  g('init', '-q');
  g('config', 'core.autocrlf', 'true');
  commit({ 'a.js': `// a\r\n${NUM.replaceAll('\n', '\r\n')}module.exports = 1;\r\n`, 'pasta/b.js': '1;\r\n', 'confere.js': "const fs = require('fs'); if (require('./a.js') !== 2 || !fs.readFileSync('a.js', 'utf8').startsWith('// eu\\r\\n') || fs.existsSync('pasta')) process.exit(1);\r\n" });
  g('checkout', '-qb', 'outro');
  commit({ 'a.js': `// a\r\n${NUM.replaceAll('\n', '\r\n')}module.exports = 2;\r\n`, 'pasta/b.js': null });
  g('checkout', '-q', 'main');
  poe({ 'a.js': `// eu\r\n${NUM.replaceAll('\n', '\r\n')}module.exports = 1;\r\n` });
  for (const antigo of [false, true]) {
    const x = await ensaio('outro', ['node confere.js'], { antigo });
    assert.deepEqual([x.estado, x.conferidos[0]?.estado], ['limpo', 'passou'], JSON.stringify(x));
  }
});

test('/merge: um ramo que tem dentro o que aqui é uma ligação não escreve nas dependências de verdade', async () => {
  g('init', '-q');
  commit({ '.gitignore': 'vendor/\n', 'a.js': '1\n' });
  g('checkout', '-qb', 'outro');
  poe({ 'vendor/x.js': 'do ramo\n' });
  g('add', '-f', 'vendor/x.js'); g('commit', '-qm', 'v');
  g('checkout', '-q', 'main');
  poe({ 'vendor/x.js': 'meu\n' });
  const s = new Sessao();
  await assert.rejects(ensaia('outro', ['node -e "1"'], { fotos: s.fotos, sinal: sinal(), ui: mudo }), /passa por uma ligação para fora/);
  assert.equal(fs.readFileSync('vendor/x.js', 'utf8'), 'meu\n');
  s.fecha();
});

test('a resposta do merge-tree: nomes, tipos e o que não é conflito', () => {
  assert.deepEqual(leMergeTree('abc\0a b.js\0c.js\0\x001\0a b.js\0Auto-merging\0Auto-merging a b.js\n\x001\0a b.js\0CONFLICT (contents)\0CONFLICT (content): ...\n\x002\0c.js\0d.js\0CONFLICT (rename/delete)\0...\n\0'),
    { arvore: 'abc', conflitos: [{ path: 'a b.js', tipo: 'contents' }, { path: 'c.js', tipo: 'rename/delete' }] });
  assert.deepEqual(leMergeTree('abc\0\x001\0a\0Auto-merging\0x\n\0'), { arvore: 'abc', conflitos: [] });
  assert.deepEqual(leMergeTree('abc\0'), { arvore: 'abc', conflitos: [] });
});

// ---------- na tela ----------

const tela = (sessao) => {
  const t = new Tui({ lista: [], modelo: { slug: 'm', esforcos: [] }, auto: true, salva() {}, sugerir: false });
  return Object.assign(t, { sessao, pede() {}, enviados: [], envia: async (x) => { t.enviados.push(x); } });
};
const ditos = (t) => t.blocos.filter((b) => b.texto).map((b) => b.texto).join('\n');

test('na tela: /check tests, /check, /prune até o X no /diff, e /merge', async () => {
  g('init', '-q');
  commit({ 'roda.js': RODA, 'soma.js': 'exports.soma = (a, b) => a + b;\n', 'test/a.test.js': A });
  g('branch', 'outro');
  const s = new Sessao();
  const t = tela(s);
  await t.comando('/check tests');
  assert.match(ditos(t), /Nenhum pedido mudou arquivos/);
  await pede(s, { 'soma.js': 'exports.soma = (a, b) => a + b + (a && 1);\n', 'sobra.js': 'exports.x = 1;\n', 'test/a.test.js': A.replace('2), 3', '2), 4') }, [usa('shell', { command: 'node roda.js' })], [usa('shell', { command: 'node --test nada.js' })]);
  await t.comando('/check tests node roda.js');
  assert.match(ditos(t), /-assert\.equal\(soma\(1, 2\), 3\);/);
  await t.comando('/check add node roda.js');
  t.blocos.length = 0;
  await t.comando('/check');
  assert.match(ditos(t), /node roda\.js passou\n.*falham no código novo/s);
  assert.equal(t.menu, null); // não vira pedido ao agente
  await t.comando('/prune');
  assert.match(ditos(t), /- sobra\.js \(arquivo novo/, ditos(t));
  await t.menu.escolhe(t.menu.itens[0]);
  assert.equal(t.visor.path, 'sobra.js');
  assert.match(t.guia.passos[0].porque, /X tira/);
  for (let i = 0; i < 100 && !t.visor.trechos.length; i++) await new Promise((r) => { setTimeout(r, 20); });
  await t.recusa([t.visor.trechos[t.visor.k]]);
  assert.ok(!fs.existsSync('sobra.js') && fs.existsSync('soma.js'));
  t.visor = null;
  await t.comando('/merge outro');
  assert.match(ditos(t), /Nada para juntar/);
  g('checkout', '-q', '--', 'soma.js', 'test');
  g('checkout', '-q', 'outro'); commit({ 'soma.js': 'outro\n' }); g('checkout', '-q', 'main');
  poe({ 'soma.js': 'meu\n' });
  await t.comando('/merge outro');
  assert.match(ditos(t), /conflito em 1 arquivo.*soma\.js.*nada mudou no projeto/s);
  assert.equal(t.enviados.length, 0);
  await t.menu.escolhe(t.menu.itens[1]);
  assert.match(t.enviados[0], /^Merge "outro" \(commit/);
  await t.comando('/merge');
  assert.match(ditos(t), /Diga o ramo/);
  s.fecha();
});
