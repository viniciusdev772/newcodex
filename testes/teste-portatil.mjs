// O .exe portátil sem montar os 90 MB: a lista do pacote e, no Windows, o lançador de verdade com um "node.exe" de mentira.
import assert from 'node:assert/strict';
import { execFile, execFileSync } from 'node:child_process';
import { after, test } from 'node:test';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { promisify } from 'node:util';
import { CSC, TAR, compila, itensDoPacote } from '../empacota/portatil.mjs';

const raiz = fs.realpathSync.native(fs.mkdtempSync(path.join(os.tmpdir(), 'newcodex-p-')));
after(() => fs.rmSync(raiz, { recursive: true, force: true, maxRetries: 10, retryDelay: 300 }));
const soWindows = { skip: process.platform !== 'win32' };

test('o pacote leva o que o package.json lista e as dependências de produção do lock', () => {
  const lock = { packages: { '': {}, 'node_modules/a': {}, 'node_modules/a/node_modules/b': {}, 'node_modules/@x/c': {}, 'node_modules/d': { dev: true }, 'node_modules/e': { optional: true } } };
  const tem = (p) => !p.endsWith('e');
  assert.deepEqual(itensDoPacote({ files: ['cli.mjs', 'src'] }, lock, tem), ['cli.mjs', 'src', 'package.json', 'LICENSE', 'node_modules/a', 'node_modules/@x/c']);
  assert.throws(() => itensDoPacote({ files: [] }, lock, () => false), /npm ci/);
});

/** Um lançador com o zip dado. */
function lancador(nome, zip) {
  const exe = path.join(raiz, `${nome}.exe`);
  compila(zip, nome, exe);
  return exe;
}

// Faz o papel do node.exe: devolve os argumentos, a entrada e a variável do portátil, e sai com o código pedido.
const ECO = `using System; class E { static int Main(string[] a) { Console.OutputEncoding = new System.Text.UTF8Encoding(false);
  for (var i = 1; i < a.Length; i++) Console.Write("[" + a[i] + "]");
  if (Console.IsInputRedirected) Console.Write(Console.In.ReadToEnd().Trim());
  Console.Write(Environment.GetEnvironmentVariable("NEWCODEX_PORTATIL"));
  return Array.IndexOf(a, "falha") > 0 ? 7 : 0; } }`;

test('lançador: argumentos, entrada, código de saída, duas primeiras aberturas juntas', soWindows, async () => {
  const dentro = path.join(raiz, 'dentro');
  fs.mkdirSync(dentro);
  fs.writeFileSync(path.join(raiz, 'eco.cs'), ECO);
  execFileSync(CSC, ['/nologo', `/out:${path.join(dentro, 'node.exe')}`, path.join(raiz, 'eco.cs')]);
  fs.writeFileSync(path.join(dentro, 'cli.mjs'), '');
  const zip = path.join(raiz, 'eco.zip');
  execFileSync(TAR, ['-a', '-cf', zip, '-C', dentro, 'node.exe', 'cli.mjs']);
  const pasta = path.join(raiz, 'com espaço e ação');
  fs.mkdirSync(pasta);
  const exe = path.join(pasta, 'newcodex.exe');
  fs.renameSync(lancador('eco', zip), exe);
  const opcoes = { encoding: 'utf8', env: { ...process.env, LOCALAPPDATA: path.join(raiz, 'local') } };

  const args = ['com espaço', 'aspas "dentro"', 'barra no fim\\', 'com espaço e barra\\\\', '', 'ação', '%PATH%', 'a&b|c^d'];
  const esperado = `${args.map((a) => `[${a}]`).join('')}1`;
  const roda = (...a) => { const p = promisify(execFile)(...a); p.child.stdin.end(); return p; };
  const juntas = await Promise.all([roda(exe, args, opcoes), roda(exe, args, opcoes)]);
  assert.deepEqual(juntas.map((r) => r.stdout), [esperado, esperado]);
  assert.deepEqual(fs.readdirSync(path.join(raiz, 'local', 'newcodex-portatil')), ['eco']); // nenhuma sobra
  assert.equal(execFileSync(exe, ['x'], { ...opcoes, input: 'pelo cano\n' }), '[x]pelo cano1');
  assert.throws(() => execFileSync(exe, ['falha'], { ...opcoes, input: '' }), { status: 7 });
});

test('lançador: entrada do zip com ".." é recusada e nada sai da pasta', soWindows, () => {
  // O tar não grava "..": grava um nome do mesmo tamanho e troca nos bytes do zip.
  fs.writeFileSync(path.join(raiz, 'QQ_fora'), 'x');
  const zip = path.join(raiz, 'mau.zip');
  execFileSync(TAR, ['-a', '-cf', zip, '-C', raiz, 'QQ_fora']);
  const bytes = fs.readFileSync(zip).toString('latin1');
  assert.ok(bytes.includes('QQ_fora'));
  fs.writeFileSync(zip, bytes.replaceAll('QQ_fora', '../fora'), 'latin1');
  const exe = lancador('mau', zip);
  const local = path.join(raiz, 'local-mau');
  assert.throws(() => execFileSync(exe, [], { env: { ...process.env, LOCALAPPDATA: local }, stdio: 'pipe' }), { status: 1 });
  assert.deepEqual(fs.readdirSync(path.join(local, 'newcodex-portatil')), []);
});
