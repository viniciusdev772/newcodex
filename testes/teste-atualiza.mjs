// Atualização automática: quando instala, quando só avisa, e que nunca impede o programa de abrir. npm e rede falsos.
import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { after, test } from 'node:test';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';

const raiz = fs.realpathSync(fs.mkdtempSync(path.join(os.tmpdir(), 'newcodex-a-')));
process.env.USERPROFILE = process.env.HOME = path.join(raiz, 'casa');
delete process.env.NEWCODEX_ATUALIZADO;
after(() => fs.rmSync(raiz, { recursive: true, force: true, maxRetries: 10, retryDelay: 300 }));
const { atualiza, maiorTag, maisNova } = await import('../src/atualiza.mjs');
const { VERSAO } = await import('../src/versao.mjs');

const global = path.join(raiz, 'global', 'node_modules');
const aqui = path.join(global, 'newcodex');
fs.mkdirSync(aqui, { recursive: true });
let n = 0;
/** Roda uma abertura e conta o que aconteceu. */
async function abre(extra = {}, arquivo = path.join(raiz, `f${n++}.json`)) {
  const r = { npm: [], avisos: [], reabriu: null };
  r.codigo = await atualiza(['resume', '-C', 'x'], {
    aqui, versao: '1.2.3', arquivo, busca: async () => '1.3.0', tag: async () => null, ponta: async () => null, avisa: (t) => r.avisos.push(t),
    roda: async (a) => { r.npm.push(a.join(' ')); return a[0] === 'root' ? global : ''; }, abre: async (a, de) => { r.reabriu = [a, de]; return 7; }, ...extra,
  });
  return r;
}

test('versões: só estável e maior', () => {
  for (const [a, b] of [['1.3.0', '1.2.9'], ['1.10.0', '1.9.9'], ['2.0.0', '1.99.99'], ['1.2.4', '1.2.3']]) { assert.ok(maisNova(a, b)); assert.ok(!maisNova(b, a)); }
  for (const v of ['0.0.0-stage', '9.0.0-beta.1', '', null, undefined, '1.2', 'latest; rm -rf /']) assert.ok(!maisNova(v, '0.0.1'), String(v));
  assert.ok(!maisNova('1.2.3', '1.2.3'));
  assert.match(VERSAO, /^\d+\.\d+\.\d+$/);
});

test('portátil: só avisa da release mais nova, com o endereço; desligada ou sem rede, nada', async () => {
  const com = await abre({ portatil: true, release: async () => '1.3.0' });
  assert.match(com.avisos.join(), /1\.3\.0.*github\.com\/viniciusdev772\/newcodex\/releases\/latest/);
  assert.deepEqual([com.codigo, com.npm, com.reabriu], [undefined, [], null]);
  for (const extra of [{ release: async () => '1.2.3' }, { release: async () => { throw new Error('sem rede'); } }, { release: async () => '1.3.0', liga: false }]) {
    assert.deepEqual((await abre({ portatil: true, ...extra })).avisos, []);
  }
});

test('o cli.mjs fica na raiz do pacote: a 0.5.0 e as seguintes reabrem por esse caminho depois de atualizar', () => {
  const pacote = path.dirname(import.meta.dirname);
  assert.equal(JSON.parse(fs.readFileSync(path.join(pacote, 'package.json'), 'utf8')).bin.newcodex, 'cli.mjs');
  assert.equal(execFileSync(process.execPath, [path.join(pacote, 'cli.mjs'), '-v'], { encoding: 'utf8' }).trim(), VERSAO);
});

test('versão nova: instala exatamente ela, sem scripts, e reabre com os mesmos argumentos', async () => {
  const r = await abre();
  assert.deepEqual(r.npm, ['root -g', 'install -g newcodex@1.3.0 --ignore-scripts --no-audit --no-fund --prefer-online']);
  assert.deepEqual([r.codigo, r.reabriu], [7, [['resume', '-C', 'x'], '1.2.3']]);
  assert.match(r.avisos[0], /1\.2\.3 → 1\.3\.0/);
});

const doGit = (ref) => `install -g https://codeload.github.com/viniciusdev772/newcodex/tar.gz/${ref} --ignore-scripts --no-audit --no-fund --prefer-online`;
test('GitHub: a tag mais nova que o npm vem de lá, o npm que falha tem o GitHub de reserva, e a tag velha não conta', async () => {
  const refs = ['0', 'refs/heads/v9.9.9', 'refs/tags/v0.9.0', 'refs/tags/v0.27.0', 'refs/tags/v0.27.0^{}', 'refs/tags/v0.3.0', 'refs/tags/v1.0.0-beta', 'refs/pull/1/head'].map((x) => `003e${'a'.repeat(40)} ${x}\n`).join('');
  assert.deepEqual([maiorTag(refs), maiorTag('')], ['0.27.0', '0.0.0']);
  let r = await abre({ busca: async () => '1.2.3', tag: async () => '1.3.0' });
  assert.deepEqual([r.npm, r.codigo], [['root -g', doGit('refs/tags/v1.3.0')], 7]);
  r = await abre({ busca: async () => { throw new TypeError('fetch failed'); }, tag: async () => '1.3.0' });
  assert.equal(r.npm.at(-1), doGit('refs/tags/v1.3.0'));
  const feitos = [];
  const roda = async (a) => { feitos.push(a.join(' ')); if (a[0] === 'root') return global; if (a[2].startsWith('newcodex@')) throw new Error('ETARGET'); return ''; };
  r = await abre({ tag: async () => '1.3.0', roda });
  assert.deepEqual([feitos.length, feitos.at(-1), r.codigo], [3, doGit('refs/tags/v1.3.0'), 7]);
  r = await abre({ tag: async () => '1.2.9' });
  assert.match(r.npm.at(-1), /newcodex@1\.3\.0/);
  assert.deepEqual((await abre({ busca: async () => '1.2.3', tag: async () => '1.0.0' })).npm, []);
});

test('"atualizar": "main": instala o commit testado, não repete o que já tem, e sem resposta fica com as versões', async () => {
  const [um, dois] = ['a'.repeat(40), 'b'.repeat(40)];
  let r = await abre({ main: true, ponta: async () => um });
  assert.deepEqual([r.npm.at(-1), r.reabriu[1]], [doGit(um), '1.2.3']);
  assert.match(r.avisos[0], /1\.2\.3 → main \(aaaaaaa\)/);
  assert.deepEqual((await abre({ main: true, ponta: async () => um })).npm, []);
  r = await abre({ main: true, ponta: async () => dois });
  assert.deepEqual([r.npm.at(-1), r.reabriu[1]], [doGit(dois), '1.2.3 (aaaaaaa)']);
  for (const ponta of [async () => null, async () => 'x; rm -rf /', async () => { throw new Error('403'); }]) assert.match((await abre({ main: true, ponta })).npm.at(-1), /newcodex@1\.3\.0/);
  let olhou = false;
  await abre({ ponta: async () => { olhou = true; return um; } });
  assert.equal(olhou, false); // só quem pediu segue a main
  fs.rmSync(path.join(aqui, '.commit'));
});

test('segue com esta versão, calado: em dia, sem internet, desligado, recém-atualizado, código-fonte ou npm link', async () => {
  const fonte = path.join(raiz, 'fonte');
  fs.mkdirSync(fonte);
  const ligado = path.join(raiz, 'g2', 'node_modules', 'newcodex');
  fs.mkdirSync(path.dirname(ligado), { recursive: true });
  fs.symlinkSync(fonte, ligado, 'junction');
  for (const extra of [{ busca: async () => '1.2.3' }, { busca: async () => null }, { busca: async () => { throw new TypeError('fetch failed'); } }, { liga: false }, { aqui: fonte }, { aqui: ligado }]) {
    const r = await abre(extra);
    assert.deepEqual([r.codigo, r.npm, r.avisos], [undefined, [], []], JSON.stringify(Object.keys(extra)));
  }
  process.env.NEWCODEX_ATUALIZADO = '1.0.0'; // sem isto, uma versão mal publicada reabriria para sempre
  assert.deepEqual((await abre()).npm, []);
  delete process.env.NEWCODEX_ATUALIZADO;
});

test('cópia que não é do npm global só avisa', async () => {
  const r = await abre({ roda: async () => path.join(raiz, 'outro') });
  assert.equal(r.codigo, undefined);
  assert.match(r.avisos.at(-1), /não veio do npm global/);
});

test('falhou: abre assim mesmo, diz o motivo, e não insiste no mesmo dia; versão seguinte tenta de novo', async () => {
  const arquivo = path.join(raiz, 'falha.json');
  let tentou = 0;
  const roda = async (a) => { if (a[0] === 'root') return global; tentou++; throw new Error('EPERM: sem permissão'); };
  let r = await abre({ roda }, arquivo);
  assert.equal(r.codigo, undefined);
  assert.match(r.avisos.at(-1), /EPERM: sem permissão[\s\S]*Seguindo com a 1\.2\.3[\s\S]*npm install -g newcodex@latest/);
  r = await abre({ roda }, arquivo);
  assert.equal(tentou, 1);
  assert.match(r.avisos[0], /falhou hoje/);
  await abre({ roda, busca: async () => '1.3.1' }, arquivo);
  assert.equal(tentou, 2);
  const chegando = path.join(raiz, 'chegando.json');
  r = await abre({ roda: async (a) => { if (a[0] === 'root') return global; throw new Error('ETARGET'); } }, chegando);
  assert.match(r.avisos.at(-1), /ainda está chegando/);
  assert.ok(!fs.existsSync(chegando)); // tenta de novo na próxima abertura
  assert.equal((await abre({ abre: async () => null })).codigo, undefined); // nem reabrir conseguiu: segue nesta
});
