// Os comandos da CLI que o app Android roda no Linux dele (android/comandos.mjs), como o Kotlin os chama: pela oficina empacotada, num processo à parte.
import assert from 'node:assert/strict';
import { after, before, beforeEach, test } from 'node:test';
import { execFileSync, spawn } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { createInterface } from 'node:readline';

const raiz = fs.realpathSync.native(fs.mkdtempSync(path.join(os.tmpdir(), 'newcodex-app-')));
const daqui = path.dirname(import.meta.dirname);
const casa = path.join(raiz, 'casa');
fs.mkdirSync(casa);
let oficina;
let chegou = () => {};
before(() => {
  // O que vai dentro do APK, e nada mais: um módulo que faltasse no pacote só apareceria no celular.
  const pacote = path.join(raiz, 'oficina.json');
  execFileSync(process.execPath, [path.join(daqui, 'android/empacota-oficina.mjs'), pacote], { cwd: daqui });
  for (const [nome, t] of Object.entries(JSON.parse(fs.readFileSync(pacote, 'utf8')).arquivos)) { const f = path.join(raiz, 'pacote', nome); fs.mkdirSync(path.dirname(f), { recursive: true }); fs.writeFileSync(f, t); }
});
after(() => { oficina?.kill(); fs.rmSync(raiz, { recursive: true, force: true, maxRetries: 10, retryDelay: 300 }); });

let n = 0;
let projeto;
beforeEach(() => {
  oficina?.kill();
  projeto = path.join(raiz, `p${n++}`);
  fs.mkdirSync(projeto);
  oficina = spawn(process.execPath, ['--no-warnings', path.join(raiz, 'pacote/android/oficina.mjs')], { cwd: projeto, env: { ...process.env, HOME: casa, USERPROFILE: casa }, stdio: ['pipe', 'pipe', 'pipe'] });
  oficina.stderr.on('data', () => {});
  createInterface({ input: oficina.stdout }).on('line', (l) => chegou(JSON.parse(l)));
});
const grava = (arquivos) => { for (const [p, t] of Object.entries(arquivos)) { fs.mkdirSync(path.dirname(path.join(projeto, p)), { recursive: true }); fs.writeFileSync(path.join(projeto, p), t); } };
const b64 = (t) => Buffer.from(t).toString('base64');

/** Manda o comando como o Kotlin manda. `responde(pergunta)` devolve os índices escolhidos. */
function roda(nome, arg, { mudados = {}, responde = () => [], lingua = 'pt' } = {}) {
  const mostrou = [];
  const perguntas = [];
  return new Promise((ok, nao) => {
    const t = setTimeout(() => nao(new Error(`demorou: ${JSON.stringify(mostrou)}`)), 90_000);
    chegou = (m) => {
      if (m.escolhe) { perguntas.push(m.escolhe); oficina.stdin.write(`${JSON.stringify({ responde: m.pede, escolhidos: responde(m.escolhe) })}\n`); } else if (m.mostra) mostrou.push(m.mostra);
      else if (m.ok !== undefined && m.id === 'k1') { clearTimeout(t); if (m.ok) ok({ mostrou, perguntas, ...m.fim }); else nao(new Error(m.saida)); }
    };
    oficina.stdin.write(`${JSON.stringify({ id: 'k1', comando: { nome, arg, mudados, ultimo: 'some os números', lingua } })}\n`);
  });
}
const textos = (r) => r.mostrou.map((x) => x.texto).join('\n');

test('/check: guarda, roda, e o que o pedido quebrou vira um pedido ao agente', async () => {
  grava({ 'soma.js': 'module.exports = (a, b) => a - b;\n', 'teste.js': "const s = require('./soma.js'); if (s(1, 2) !== 3) { console.error('errou'); process.exit(1); }\n" });
  assert.match(textos(await roda('check', 'add node teste.js')), /Guardado neste projeto: node teste\.js/);
  const r = await roda('check', '', { mudados: { 'soma.js': b64('module.exports = (a, b) => a + b;\n') }, responde: () => [0] });
  assert.match(r.perguntas[0].titulo, /quebrou o que passava/);
  assert.match(r.pedido, /node teste\.js/);
  assert.match(textos(await roda('check', 'list', { lingua: 'en' })), /1\. node teste\.js/);
});

test('/mutate: as mudanças que nenhum teste percebeu', async () => {
  grava({ 'soma.js': 'module.exports = (a, b) => {\n  if (a > 100) return 0;\n  return a + b;\n};\n', 'teste.js': "const s = require('./soma.js'); if (s(1, 2) !== 3) process.exit(1);\n" });
  const r = await roda('mutate', 'node teste.js', { mudados: { 'soma.js': null }, responde: () => [0] });
  assert.match(textos(r), /mudanças, uma por vez/);
  assert.match(r.perguntas[0].titulo, /despercebidas/);
  assert.match(r.pedido, /node teste\.js/);
});

test('/map, /api e /dedupe: o que o último pedido mudou, em texto', async () => {
  grava({ 'a.mjs': "import { dobro } from './b.mjs';\nexport const usa = () => dobro(2);\n", 'b.mjs': 'export function dobro(n) {\n  return n * 2;\n}\n' });
  const mudados = { 'a.mjs': b64('export const usa = () => 4;\n'), 'b.mjs': null };
  const mapa = await roda('map', '', { mudados });
  assert.equal(mapa.mostrou.at(-1).tom, 'desenho');
  assert.match(textos(mapa), /b\.mjs/);
  assert.ok(textos(mapa).split('\n').every((l) => [...l].length <= 60));
  assert.match(textos(await roda('api', '', { mudados })), /dobro/);
  assert.match(textos(await roda('dedupe', '', { mudados })), /Nenhuma função nova/);
});

test('/trim lê a sintaxe com o highlight.js que vai no pacote; sem mudança nenhuma, diz isso', async () => {
  grava({ 'a.js': '// um\n// dois\nconst x = 1;\n' });
  const r = await roda('trim', '', { mudados: { 'a.js': b64('const x = 1;\n') } });
  assert.match(r.pedido ?? textos(r), /a\.js/);
  assert.match(textos(await roda('trim', '')), /Nenhum pedido mudou arquivos/);
});

test('/merge ensaia numa cópia e não toca no projeto', async () => {
  const git = (...a) => execFileSync('git', ['-c', 'user.name=x', '-c', 'user.email=x@x', ...a], { cwd: projeto, encoding: 'utf8' });
  git('init', '-q', '-b', 'main');
  grava({ 'a.txt': 'um\n' });
  git('add', '.'); git('commit', '-qm', 'a');
  git('checkout', '-qb', 'outro'); grava({ 'a.txt': 'dele\n' }); git('commit', '-qam', 'b');
  git('checkout', '-q', 'main'); grava({ 'a.txt': 'meu\n' }); git('commit', '-qam', 'c');
  const r = await roda('merge', 'outro', { responde: () => [1] });
  assert.match(textos(r), /a\.txt/);
  assert.match(textos(r), /nada mudou no projeto/);
  assert.ok(r.pedido.includes('a.txt'));
  assert.equal(fs.readFileSync(path.join(projeto, 'a.txt'), 'utf8'), 'meu\n');
});
