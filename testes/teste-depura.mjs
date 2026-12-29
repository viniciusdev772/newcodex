// O depurador: Node e Python de verdade, as outras linguagens com um adaptador de mentira, e as permissões por onde ele passa.
import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { after, afterEach, beforeEach, test } from 'node:test';
import { setTimeout as espera } from 'node:timers/promises';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';

const raiz = fs.realpathSync(fs.mkdtempSync(path.join(os.tmpdir(), 'newcodex-d-')));
process.env.USERPROFILE = process.env.HOME = path.join(raiz, 'casa');
const daqui = process.cwd();
after(() => { process.chdir(daqui); fs.rmSync(raiz, { recursive: true, force: true, maxRetries: 10, retryDelay: 300 }); });
globalThis.WebSocket = undefined;
delete process.env.NODE_TEST_CONTEXT; // senão um `node --test` aberto daqui acha que é parte desta suíte
const { PASTA, gravaJson } = await import('../src/provedores/auth.mjs');
const { Sessao } = await import('../src/agente/agente.mjs');
const { FERRAMENTAS_DEPURA, ondeParou } = await import('../src/depura/depurador.mjs');
const { escolhe, palavras, tabela } = await import('../src/depura/adaptadores.mjs');
const { Mapa } = await import('../src/depura/mapa.mjs');
const { mostra } = await import('../src/depura/mostra.mjs');
const { padrao } = await import('../src/depura/no.mjs');
const { cofre } = await import('../src/ferramentas/cofre.mjs');
const { vistasDe } = await import('../src/hooks/nomes.mjs');
const { monta } = await import('../src/tela/blocos.mjs');
assert.ok(PASTA.startsWith(raiz), 'o teste não pode tocar no login real');

let n = 0;
let sessao;
beforeEach(() => {
  process.chdir(fs.mkdirSync(path.join(raiz, `p ${n++}`, 'x'), { recursive: true }) && path.join(raiz, `p ${n - 1}`)); // com espaço: é comum no Windows
  gravaJson(path.join(PASTA, 'auth.json'), { client_id: 'c', access_token: 'a', refresh_token: 'r', expira: Date.now() + 3.6e6 });
  sessao = { extras: {} };
});
afterEach(() => sessao.depuracao?.para());

const usa = (nome, args, sinal = new AbortController().signal, ui) => FERRAMENTAS_DEPURA[nome].executa(args, { sessao, sinal, ui, chamada: { call_id: 'c' } });
const debug = (args, ...r) => usa('debug', args, ...r);
const anda = (args) => usa('debug_control', args);
const escreve = (nome, linhas) => { fs.mkdirSync(path.dirname(path.resolve(nome)), { recursive: true }); fs.writeFileSync(nome, Array.isArray(linhas) ? linhas.join('\n') : linhas); };

const LIB = ['export function soma(p) {', '  let total = 0;', '  for (const i of p.itens) {', "    if (i.preco === null) throw new TypeError('sem preço');", '    total += i.preco * i.qtd;', '  }', '  return total;', '}', ''];

// ---------- Node ----------

test('Node: uma chamada só devolve o que passou por uma linha, sem parar o programa', async () => {
  escreve('laco.cjs', ['let t = 0;', 'for (let i = 0; i < 300; i++) {', '  t += i;', '}', 'console.log(t);']);
  const r = await debug({ command: 'node laco.cjs', breakpoints: [{ file: 'laco.cjs', line: 3, log: ['i', 't', 'nada'] }, { file: 'laco.cjs', line: 5, log: [] }] });
  assert.match(r, /^The program ended\.\nTrace, in order:\n {2}laco\.cjs:3 records {2}i \| t \| nada\n {2}laco\.cjs:3 {2}0 \| 0 \| <ReferenceError: nada is not defined>\n {2}laco\.cjs:3 {2}1 \| 0 /);
  assert.match(r, /… 275 more passes at laco\.cjs:3, not shown\n {2}laco\.cjs:3 {2}295 \| /);
  assert.match(r, /laco\.cjs:3: passed 300 times\n {2}laco\.cjs:5: passed 1 time/);
  assert.match(r, /\nProgram output:\n44850\n\[exit code 0\]$/); // sem as linhas que o Node escreve quando alguém liga nele
  assert.equal(sessao.depuracao, undefined);
});

test('Node: para com condição, mostra pilha, variáveis e expressões, e anda', async () => {
  escreve('lib.mjs', LIB);
  escreve('app.mjs', ["import { soma } from './lib.mjs';", 'const r = soma({ itens: [{ preco: 1, qtd: 2 }, { preco: 5, qtd: 3 }] });', "console.log('fim', r);"]);
  const r = await debug({ command: 'node app.mjs', breakpoints: [{ file: 'lib.mjs', line: 5, condition: 'i.preco > 2' }], evaluate: ['i.preco * 10', 'p.itens.map((x) => x.qtd)', 'i.'] });
  assert.match(r, /^Stopped at lib\.mjs:5 \(breakpoint\)\n/);
  assert.equal(ondeParou(r), 'lib.mjs:5');
  assert.match(r, /\n> 5 \| {5}total \+= i\.preco \* i\.qtd;\n/);
  assert.match(r, /Stack:\n {2}0 soma lib\.mjs:5\n {2}1 \(anonymous\) app\.mjs:2\n {2}\[\d+ frames outside the project\]/);
  assert.match(r, /\n {2}i = \{ preco: 5, qtd: 3 \}/);
  assert.match(r, /\n {2}total = 2\n/);
  assert.match(r, /\n {2}i\.preco \* 10 = 50\n {2}p\.itens\.map\(\(x\) => x\.qtd\) = \[2, 3\]\n {2}i\. = <SyntaxError/);
  assert.match(r, /\[paused: [^\n]+\]$/);
  assert.match(await anda({ action: 'next' }), /^Stopped at lib\.mjs:3 \(step\)[\s\S]*total = 17/);
  assert.match(await anda({ frame: 1, evaluate: ['typeof soma'] }), /^At app\.mjs:2 in \(anonymous\)\n[\s\S]*typeof soma = "function"/);
  assert.match(await anda({ action: 'out' }), /^Stopped at app\.mjs:\d/);
  assert.match(await anda({ action: 'continue' }), /^The program ended\.[\s\S]*fim 17\n\[exit code 0\]$/);
  await assert.rejects(anda({ action: 'next' }), /no program is being debugged/);
});

test('Node: a exceção que ninguém pega, também num módulo ESM, vem com as variáveis de onde nasceu', async () => {
  escreve('lib.mjs', LIB);
  escreve('app.mjs', ["import { soma } from './lib.mjs';", "try { null.x; } catch { /* esta é tratada */ }", 'await null;', 'soma({ itens: [{ preco: 3, qtd: 1 }, { preco: null, qtd: 1 }] });']);
  const r = await debug({ command: 'node app.mjs' });
  assert.match(r, /^Stopped at lib\.mjs:4 \(uncaught exception\)\nTypeError: sem preço\n/);
  assert.match(r, /\n {2}total = 3/);
  assert.match(await anda({ action: 'continue' }), /\[exit code 1\]$/);
});

test('Node: com "all", para onde a verificação de um teste falha; "none" não para em nada', async () => {
  escreve('a.test.mjs', ["import test from 'node:test';", "import assert from 'node:assert';", "test('x', () => {", '  const r = 2;', '  assert.equal(r, 3);', '});']);
  const r = await debug({ command: 'node --test a.test.mjs', exceptions: 'all' });
  assert.match(r, /^Stopped at a\.test\.mjs:5 \(exception\)\nAssertionError[\s\S]*\n {2}r = 2\n/);
  assert.match(await debug({ command: 'node --test a.test.mjs', exceptions: 'none' }), /^The program ended\.[\s\S]*\[exit code 1\]$/); // e a sessão de antes foi encerrada
});

test('Node: TypeScript pelos tipos que o Node tira e pelo mapa de um arquivo compilado', async () => {
  escreve('tira.ts', ['interface P { a: number }', '', 'function dobra(p: P): number {', '  const antes: number = p.a;', '  return antes * 2;', '}', 'console.log(dobra({ a: 4 } as P));']);
  assert.match(await debug({ command: 'node tira.ts', breakpoints: [{ file: 'tira.ts', line: 5, log: ['antes'] }] }), /tira\.ts:5 {2}4\n/);
  // compilado com deslocamento de duas linhas: as linhas 3 e 4 de dist/calc.js são a 5 e a 6 de src/calc.ts
  escreve('src/calc.ts', ['interface P { a: number }', 'type Q = string;', '', 'export function dobra(p: P): number {', '  const antes: number = p.a;', '  return antes * 2;', '}', 'console.log(dobra({ a: 7 }));']);
  for (const [nome, cabeca] of [['calc.cjs', '"use strict";'], ['calc.mjs', '/* módulo */']]) {
    const mappings = ';AAGA;EACE;EACA;AACF;AACA';
    escreve(`dist/${nome}`, [cabeca, 'function dobra(p) {', '  const antes = p.a;', '  return antes * 2;', '}', 'console.log(dobra({ a: 7 }));', `//# sourceMappingURL=${nome}.map`]);
    escreve(`dist/${nome}.map`, JSON.stringify({ version: 3, sources: ['../src/calc.ts'], names: [], mappings }));
    const r = await debug({ command: `node dist/${nome}`, breakpoints: [{ file: 'src/calc.ts', line: 6 }] });
    assert.match(r, /^Stopped at src\/calc\.ts:6 \(breakpoint\)[\s\S]*0 dobra src\/calc\.ts:6\n[\s\S]*antes = 7/, nome);
    await anda({ action: 'stop' });
  }
});

test('Node: threads e processos filhos entram na mesma conta', async () => {
  escreve('lib.mjs', LIB);
  escreve('w.mjs', ["import { Worker, isMainThread } from 'node:worker_threads';", "import { execFileSync } from 'node:child_process';", "import { soma } from './lib.mjs';",
    "soma({ itens: [{ preco: isMainThread ? process.argv[2] ? 30 : 10 : 20, qtd: 1 }] });",
    "if (isMainThread && !process.argv[2]) new Worker(new URL(import.meta.url)).on('exit', () => execFileSync(process.execPath, ['w.mjs', 'filho']));"]);
  const r = await debug({ command: 'node w.mjs', breakpoints: [{ file: 'lib.mjs', line: 5, log: ['i.preco'] }] });
  assert.match(r, /lib\.mjs:5 {2}10\n {2}lib\.mjs:5 {2}20\n {2}lib\.mjs:5 {2}30\n[\s\S]*passed 3 times/);
});

test('Node: um laço sem fim é parado onde está quando o tempo acaba, e Esc mata o programa', async () => {
  escreve('gira.mjs', ["import fs from 'node:fs';", "fs.writeFileSync('pid', String(process.pid));", 'function gira() { let n = 0; while (n >= 0) { n = (n + 1) % 7; } }', 'gira();']);
  const vivo = (pid) => { try { process.kill(pid, 0); return true; } catch { return false; } };
  const morre = async () => { const pid = Number(fs.readFileSync('pid', 'utf8')); for (let i = 0; i < 50 && vivo(pid); i++) await espera(100); return !vivo(pid); };
  assert.match(await debug({ command: 'node gira.mjs', timeout_s: 2 }), /^Stopped at gira\.mjs:3 \(still running when the time ended[\s\S]*0 gira gira\.mjs:3/);
  assert.match(await anda({ action: 'stop' }), /\[stopped\]$/);
  assert.ok(await morre());
  fs.rmSync('pid');
  const esc = new AbortController();
  const espero = debug({ command: 'node gira.mjs', timeout_s: 60 }, esc.signal);
  while (!fs.existsSync('pid') || !fs.readFileSync('pid', 'utf8')) await espera(50);
  esc.abort();
  await assert.rejects(espero);
  assert.ok(await morre());
  assert.equal(sessao.depuracao, undefined);
});

test('o que não valeu é dito como fato: arquivo não carregado, linha movida, condição com erro, nada para depurar', async () => {
  escreve('a.cjs', ['// comentário', '', 'const x = 1;', 'console.log(x);']);
  escreve('b.cjs', 'console.log(1);');
  const r = await debug({ command: 'node a.cjs', breakpoints: [{ file: 'a.cjs', line: 1, log: ['1'] }, { file: 'a.cjs', line: 4, condition: 'y.z' }, { file: 'b.cjs', line: 1 }] });
  assert.match(r, /a\.cjs:1, placed at line 3, the next one with code: passed 1 time/);
  assert.match(r, /a\.cjs:4: never reached with the condition true; the condition failed: ReferenceError: y is not defined/);
  assert.match(r, /b\.cjs:1: never placed/);
  assert.match(await debug({ command: 'echo oi' }), /Nothing was debugged[\s\S]*oi\n\[exit code 0\]$/);
  await assert.rejects(debug({ command: 'node a.cjs', breakpoints: [{ file: 'a.cjs', line: 40 }] }), /has 4 lines/);
  await assert.rejects(debug({ command: 'node a.cjs', breakpoints: [{ file: 'nao.cjs', line: 1 }] }), /not found/);
  await assert.rejects(debug({ command: 'node a.cjs', breakpoints: [{ file: 'a.cjs', line: 3, log: ['x +'] }] }), /SyntaxError/);
});

test('o segredo não chega ao modelo, nem cortado ao meio', async () => {
  escreve('.env', 'CHAVE=abcdefghijklmnopqrstuvwxyz0123456789\n');
  cofre.zera().atualiza({ anda: true });
  escreve('s.cjs', ["const c = 'x'.repeat(190) + require('fs').readFileSync('.env', 'utf8').slice(6).trim();", 'const o = { c };', 'console.log(o.c.length);']);
  const r = await debug({ command: 'node s.cjs', breakpoints: [{ file: 's.cjs', line: 3 }], evaluate: ['o', 'c.slice(180)'] });
  cofre.zera();
  assert.doesNotMatch(r, /abcdef/);
  assert.match(r, /SECRET:CHAVE/);
});

// ---------- Python ----------

const PYTHON = ['python3', 'python'].find((p) => spawnSync(p, ['-c', 'import sys; sys.exit(0 if sys.version_info >= (3, 8) else 1)']).status === 0);
const comPython = { skip: !PYTHON && 'sem Python nesta máquina' };

test('Python: anota, para, anda e pega a exceção', comPython, async () => {
  escreve('lib.py', ['class Item:', '    def __init__(self, preco):', '        self.preco = preco', '', 'def total(itens):', '    t = 0', '    for i in itens:', '        t += i.preco', '    return t', '', 'def erra(x):', '    return x / 0', '']);
  escreve('app.py', ['import sys', 'from lib import Item, total, erra', 'itens = [Item(n) for n in range(30)]', 'print(total(itens))', 'if len(sys.argv) > 1:', '    erra(5)', '']);
  const r = await debug({ command: `${PYTHON} app.py`, breakpoints: [{ file: 'lib.py', line: 8, condition: 'i.preco > 26', log: ['i', 't', 'nada'] }] });
  assert.match(r, /lib\.py:8 {2}Item\(preco: 27\) \| 351 \| <NameError: name 'nada' is not defined>\n[\s\S]*passed 3 times\nProgram output:\n435\n\[exit code 0\]$/);
  assert.match(await debug({ command: `${PYTHON} app.py x`, breakpoints: [{ file: 'app.py', line: 4 }], evaluate: ['len(itens)', 'itens['] }), /^Stopped at app\.py:4 \(breakpoint\)[\s\S]*len\(itens\) = 30\n {2}itens\[ = <SyntaxError/);
  assert.match(await anda({ action: 'into' }), /^Stopped at lib\.py:6 \(step\)[\s\S]*0 total lib\.py:6\n {2}1 <module> app\.py:4/);
  assert.match(await anda({ action: 'next' }), /^Stopped at lib\.py:7 \(step\)[\s\S]*\n {2}t = 0/);
  assert.match(await anda({ action: 'out' }), /^Stopped at app\.py:5 \(step\)/);
  assert.match(await anda({ action: 'continue' }), /^Stopped at lib\.py:12 \(uncaught exception\)\nZeroDivisionError: division by zero[\s\S]*\n {2}x = 5/);
  assert.match(await anda({ action: 'continue' }), /ZeroDivisionError[\s\S]*\[exit code 1\]$/);
});

test('Python: um laço sem fim é parado onde está; e o sitecustomize do projeto continua valendo', comPython, async () => {
  escreve('dele/sitecustomize.py', "import builtins\nbuiltins.meu = 'veio'\n");
  escreve('gira.py', ['def gira():', '    n = 0', '    print(meu, flush=True)', '    while True:', '        n = (n + 1) % 7', '', 'gira()', '']);
  process.env.PYTHONPATH = path.resolve('dele');
  try {
    assert.match(await debug({ command: `${PYTHON} gira.py`, timeout_s: 2 }), /^Stopped at gira\.py:[45] \(still running[\s\S]*0 gira gira\.py[\s\S]*veio/);
  } finally { delete process.env.PYTHONPATH; }
});

test('Python com debugpy: o mesmo relatório', { skip: (!PYTHON || spawnSync(PYTHON, ['-c', 'import debugpy']).status !== 0) && 'sem debugpy nesta máquina' }, async () => {
  sessao.extras = { debug: { python: 'debugpy' } };
  escreve('a.py', ['def f(n):', '    r = n * 2', '    return r', '', 'print(f(3))', '']);
  assert.match(await debug({ command: `${PYTHON} a.py`, breakpoints: [{ file: 'a.py', line: 3, log: ['r'] }] }), /a\.py:3 {2}6\n[\s\S]*\[exit code 0\]$/);
  assert.match(await debug({ command: `${PYTHON} a.py`, breakpoints: [{ file: 'a.py', line: 3 }] }), /^Stopped at a\.py:3 \(breakpoint\)[\s\S]*Local variables:\n {2}n = 3\n {2}r = 6\n/);
});

// ---------- outras linguagens ----------

const FALSO = `
let resto = Buffer.alloc(0), seq = 0, pontos = [], onde = 0, args;
const manda = (m) => { const c = JSON.stringify({ seq: ++seq, ...m }); process.stdout.write('Content-Length: ' + Buffer.byteLength(c) + '\\r\\n\\r\\n' + c); };
const evento = (event, body = {}) => manda({ type: 'event', event, body });
const segue = () => { const b = pontos[onde++]; if (b) return evento('stopped', { reason: 'breakpoint', threadId: 1 }); evento('output', { category: 'stdout', output: 'saiu ' + args.args.join(',') + '\\n' }); evento('exited', { exitCode: 4 }); evento('terminated'); };
const RESPOSTAS = {
  initialize: () => ({ supportsConfigurationDoneRequest: true, exceptionBreakpointFilters: [{ filter: 'tudo' }, { filter: 'fatal', default: true }] }),
  launch: (a) => { args = a; setTimeout(evento, 5, 'initialized'); },
  setBreakpoints: (a) => { pontos = a.breakpoints.map((b) => ({ ...b, path: a.source.path })); return { breakpoints: pontos.map((b) => ({ verified: true, line: b.line })) }; },
  setExceptionBreakpoints: (a) => { evento('output', { category: 'stdout', output: 'filtros ' + a.filters + '\\n' }); },
  configurationDone: () => { setTimeout(segue, 5); }, continue: () => { setTimeout(segue, 5); return {}; }, next: () => { setTimeout(evento, 5, 'stopped', { reason: 'step', threadId: 1 }); },
  stackTrace: () => ({ stackFrames: [{ id: 7, name: 'principal', line: pontos[Math.max(0, onde - 1)].line, source: { path: pontos[0].path } }] }),
  scopes: () => ({ scopes: [{ name: 'Locals', variablesReference: 1 }, { name: 'Registers', variablesReference: 2 }] }),
  variables: (a) => ({ variables: a.variablesReference === 1 ? [{ name: 'x', value: '10', variablesReference: 0 }, { name: 'o', value: 'Ponto', variablesReference: 3 }] : [{ name: 'dentro', value: '1', variablesReference: 0 }] }),
  evaluate: (a) => { if (a.expression === 'ruim') throw Error('sem ' + a.expression); return { result: a.expression + '@' + a.frameId, variablesReference: 0 }; },
  threads: () => ({ threads: [{ id: 1 }] }), disconnect: () => { setTimeout(() => process.exit(), 20); },
};
process.stdin.on('data', (d) => {
  resto = Buffer.concat([resto, d]);
  for (let i; (i = resto.indexOf('\\r\\n\\r\\n')) >= 0;) {
    const t = Number(resto.toString('latin1', 0, i).split(':')[1]);
    if (resto.length < i + 4 + t) return;
    const p = JSON.parse(resto.toString('utf8', i + 4, i + 4 + t)); resto = resto.subarray(i + 4 + t);
    try { const body = RESPOSTAS[p.command](p.arguments); manda({ type: 'response', request_seq: p.seq, command: p.command, success: true, body }); } catch (e) { manda({ type: 'response', request_seq: p.seq, command: p.command, success: false, message: e.message }); }
  }
});`;

test('DAP: um adaptador da configuração, com trilha, parada, variáveis e código de saída', async () => {
  escreve('falso.cjs', FALSO);
  escreve('a.fal', 'um\ndois\ntrês\n');
  sessao.extras = { debug: { adapters: { falsa: { command: [process.execPath, 'falso.cjs'], extensions: ['fal'] } } } };
  const r = await debug({ command: './prog "a b" c', breakpoints: [{ file: 'a.fal', line: 2, log: ['x', 'ruim'] }, { file: 'a.fal', line: 3 }], evaluate: ['y'] });
  assert.match(r, /^Stopped at a\.fal:3 \(breakpoint\)[\s\S]*0 principal a\.fal:3\nLocal variables:\n {2}x = 10\n {2}o = Ponto \{ dentro: 1 \}\nEvaluated:\n {2}y = y@7\nTrace, in order:\n {2}a\.fal:2 records {2}x \| ruim\n {2}a\.fal:2 {2}x@7 \| <sem ruim>\n/);
  assert.match(r, /filtros fatal/);
  assert.match(await anda({ action: 'next' }), /\(step\)/);
  assert.match(await anda({ action: 'continue' }), /^The program ended\.[\s\S]*saiu a b,c\n\[exit code 4\]$/);
});

test('DAP: que depurador usar, e o que ele recebe', () => {
  const env = { PATH: raiz };
  assert.equal(escolhe(['a.ts', 'b.py']), null);
  assert.throws(() => escolhe(['a.zig', 'b.go'], {}, env), /same language/);
  assert.throws(() => escolhe(['a.xyz'], { adapters: { x: { command: ['nao-existe-mesmo'], extensions: ['.xyz'] } } }, env), /is installed on this machine/);
  const go = tabela().find((a) => a.id === 'go');
  const cwd = path.resolve('.');
  assert.deepEqual(go.launch(palavras('go test ./carro -run "TestA b" -v'), cwd), { request: 'launch', cwd, stopOnEntry: false, mode: 'test', program: path.join(cwd, 'carro'), args: ['-test.run', 'TestA b', '-test.v'] });
  assert.deepEqual(go.launch(palavras('go run ./cmd -- 1'), cwd).args, ['1']);
  assert.equal(go.launch(['./app', 'x'], cwd).mode, 'exec');
  assert.throws(() => go.launch(palavras('go test ./...'), cwd), /one package/);
  assert.throws(() => palavras('make && ./a', './a'), /without a shell/);
});

// ---------- peças ----------

test('mapa de código nos dois sentidos, padrão de endereço e valores curtos', () => {
  const m = new Mapa({ sources: ['a.ts', 'webpack://app/./src/b.ts'], mappings: 'AACA,IAAI;;ACFJ' }, path.resolve('dist'));
  assert.deepEqual(m.fontes, [path.resolve('dist/a.ts'), path.resolve('src/b.ts')]);
  assert.deepEqual(m.origem(0, 6), { arquivo: path.resolve('dist/a.ts'), linha: 1 });
  assert.equal(m.destino(0, 0).linha, 0); // a linha 0 não gerou nada: vale a 1
  assert.equal(m.destino(0, 5), null);
  const re = new RegExp(padrao(path.resolve('p (1)/a.ts')));
  assert.ok(re.test(path.resolve('p (1)/a.ts')) && !re.test(path.resolve('p (1)/a.tsx')) && !re.test(path.resolve('outro/a.ts')));
  assert.equal(mostra({ o: '{', c: '}', k: [['a', { s: 'x'.repeat(300), n: 300 }], ['b', { o: '[', c: ']', k: [[null, { t: '1' }]], m: 4 }]], m: 0 }), `{ a: "${'x'.repeat(200)}…" (300 chars), b: [1, … 4 more] }`);
  assert.ok(mostra({ o: '[', c: ']', k: Array.from({ length: 20 }, () => [null, { s: 'y'.repeat(150), n: 150 }]), m: 0 }).length < 900);
});

// ---------- no agente e na tela ----------

const feito = (item) => ({ type: 'response.output_item.done', item });
const fala = (text) => feito({ type: 'message', role: 'assistant', content: [{ type: 'output_text', text }] });
const chama = (name, args) => feito({ type: 'function_call', call_id: `${Math.random()}`, name, arguments: JSON.stringify(args) });
function api(...passos) {
  const pedidos = [];
  globalThis.fetch = async (_, o) => {
    pedidos.push(JSON.parse(o.body));
    const evs = passos[pedidos.length - 1] ?? [fala('fim')];
    return new Response([...evs, { type: 'response.completed', response: { model: 'm', usage: {} } }].map((e) => `data: ${JSON.stringify(e)}\n\n`).join(''));
  };
  return pedidos;
}
const mudo = { mensagem() {}, texto() {}, raciocinio() {}, aviso() {}, ferramenta() {}, resultado() {}, uso() {}, aprova: async () => 'sim' };
const opcoes = (extra) => ({ modelo: { slug: 'm' }, ui: mudo, auto: () => false, sinal: new AbortController().signal, ...extra });
const saida = (corpo) => corpo.input.at(-1).output;

test('permissões: rodar e avaliar perguntam como um comando; andar, não; expressão perigosa, até no automático', async () => {
  escreve('a.cjs', ['let x = 1;', 'x++;', 'x++;', 'console.log(x);']);
  const vistos = [];
  const ui = { ...mudo, ferramenta: (t, pergunta) => vistos.push([t.split('\n')[0], pergunta]) };
  const pedidos = api([chama('debug', { command: 'node a.cjs', breakpoints: [{ file: 'a.cjs', line: 2 }] })], [chama('debug_control', { action: 'next' })], [chama('debug_control', { evaluate: ['x = 50'] })], [fala('pronto')]);
  const s = new Sessao();
  await s.turno('depure', opcoes({ ui }));
  assert.deepEqual(vistos, [['depurar node a.cjs', true], ['depuração: próxima linha', false], ['depuração: olhar', true]]);
  assert.match(saida(pedidos[3]), /x = 50 = 50/);
  assert.ok(pedidos[0].tools.some((t) => t.name === 'debugger' && t.tools.every((f) => f.defer_loading)), 'só entra quando procurada');
  assert.equal(s.depuracao.fim, 'stopped'); // o pedido acabou, o programa também
  assert.match(s.registro.comandos.at(-1).comando, /^\(under the debugger\) node a\.cjs/);

  let perguntas = 0;
  const outros = api([chama('debug', { command: 'node a.cjs', breakpoints: [{ file: 'a.cjs', line: 2, log: ["require('child_process').execSync('rm -rf x')"] }] })], [fala('ok')]);
  await s.turno('x', opcoes({ auto: () => true, ui: { ...mudo, aprova: async () => { perguntas++; return ''; } } }));
  assert.equal(perguntas, 1);
  assert.match(saida(outros[1]), /denied/);
  assert.ok(fs.existsSync('x'));
  s.fecha();
});

test('permissões: agente que só lê não depura, e no modo plano pergunta', async () => {
  escreve('a.cjs', 'console.log(1);');
  const s = new Sessao({ agente: { nome: 'a', papel: 'explore', arquivos: [] }, pai: undefined });
  const pedidos = api([chama('debug', { command: 'node a.cjs' })], [fala('ok')]);
  await s.usa({ type: 'function_call', name: 'debug', call_id: 'z', arguments: '{"command":"node a.cjs"}' }, opcoes({ vigia: { registra: () => '' }, turno: {} })).then((r) => assert.match(r, /unknown tool: debug/));
  assert.equal(pedidos.length, 0);
  let perguntas = 0;
  api([chama('debug', { command: 'node a.cjs' })], [fala('ok')]);
  const lider = new Sessao();
  await lider.turno('x', opcoes({ auto: () => true, planejando: true, ui: { ...mudo, aprova: async () => { perguntas++; return 'sim'; } } }));
  assert.equal(perguntas, 1);
  lider.fecha();
});

test('um hook que vigia o Bash vê o comando depurado; e a tela resume onde parou', () => {
  const { outras } = vistasDe({ name: 'debug' }, { command: 'npm test', exceptions: 'all' });
  assert.ok(outras[0].nomes.includes('Bash'));
  assert.deepEqual([outras[0].input.command, outras[0].volta({ command: 'npm t' }).command, outras[0].volta({ command: 'npm t' }).exceptions], ['npm test', 'npm t', 'all']);
  // as expressões são código também, na mesma chamada ou depois
  const comExp = { command: 'npm test', evaluate: ['a()'], breakpoints: [{ file: 'a.js', line: 1, condition: 'b()', log: ['c()'] }] };
  assert.deepEqual(vistasDe({ name: 'debug' }, comExp).outras.map((v) => [v.nomes[0], v.input.command]), [['Bash', 'npm test'], ['Bash', 'a()\nb()\nc()']]);
  assert.equal(vistasDe({ name: 'debug_control' }, { evaluate: ['a()'] }).outras[0].input.command, 'a()');
  assert.deepEqual(vistasDe({ name: 'debug_control' }, { action: 'next' }).outras, []);
  const b = { tipo: 'acao', nome: 'debug', estado: 'ok', texto: 'Depurar npm test', corpo: [], saida: 'Stopped at src/a.js:12 (breakpoint, pass 3)\n> 12 | x', ms: 100 };
  const linhas = monta(b, 80, false, 0).map((l) => l.map(([t]) => t).join(''));
  assert.deepEqual(linhas, ['✓ Depurou npm test  parou em src/a.js:12  ▸']);
});
