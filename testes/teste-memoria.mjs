import assert from 'node:assert/strict';
import { spawn } from 'node:child_process';
import { once } from 'node:events';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { test } from 'node:test';
import { FERRAMENTAS_MEMORIA, memoria } from '../src/ferramentas/memoria.mjs';

const tmp = (t) => {
  const d = fs.mkdtempSync(path.join(os.tmpdir(), 'nc-memoria-'));
  t.after(() => fs.rmSync(d, { recursive: true, force: true }));
  return d;
};
const nota = { name: 'commit-style', description: 'Commits curtos: "sem" rodapé', content: 'Sem rodapé.', type: 'feedback' };

test('grava, indexa, relê, substitui e esquece sem apagar', (t) => {
  const base = tmp(t);
  const repo = path.join(base, 'app');
  fs.mkdirSync(path.join(repo, '.git'), { recursive: true });
  fs.mkdirSync(path.join(repo, 'sub'));
  const raiz = path.join(base, 'mem');
  const m = memoria({ pasta: path.join(repo, 'sub'), raiz });
  assert.equal(m.dirs.project, memoria({ pasta: repo, raiz }).dirs.project);
  assert.notEqual(m.dirs.project, memoria({ pasta: base, raiz }).dirs.project);
  assert.match(m.indice(), /No memories yet/);
  assert.equal(m.guarda(nota).substituiu, false);
  assert.equal(m.guarda({ ...nota, name: 'Commit-Style' }).substituiu, true);
  m.guarda({ ...nota, scope: 'general', content: 'Versão geral.' });
  assert.deepEqual(m.lista().map((e) => [e.nome, e.escopo, e.tipo, e.descricao]), [
    ['commit-style', 'project', 'feedback', nota.description], ['commit-style', 'general', 'feedback', nota.description]]);
  assert.match(m.indice(), /## This project\n- commit-style \(feedback\): Commits curtos/);
  assert.match(fs.readFileSync(path.join(m.dirs.project, 'MEMORY.md'), 'utf8'), /- commit-style/);
  assert.match(m.le('commit-style'), /Sem rodapé\.[\s\S]*Versão geral\./);
  assert.equal(m.esquece('commit-style').escopo, 'project');
  assert.ok(fs.existsSync(path.join(m.dirs.project, '_esquecidas', 'commit-style.md')));
  assert.doesNotMatch(fs.readFileSync(path.join(m.dirs.project, 'MEMORY.md'), 'utf8'), /commit-style/);
  m.guarda(nota);
  m.esquece('commit-style'); // o mesmo nome de novo não sobrescreve a esquecida anterior
  assert.equal(fs.readdirSync(path.join(m.dirs.project, '_esquecidas')).length, 2);
  assert.throws(() => m.esquece('nada'), /no memory/);
  assert.throws(() => m.le('../../x'), /no memory/);
});

test('arquivo editado na mão continua valendo', (t) => {
  const base = tmp(t);
  const m = memoria({ pasta: base, raiz: path.join(base, 'mem') });
  fs.mkdirSync(m.dirs.general, { recursive: true });
  fs.writeFileSync(path.join(m.dirs.general, 'Notas da API.md'), '# Usar o ambiente de teste\nsempre\n');
  fs.writeFileSync(path.join(m.dirs.general, 'torto.md'), '---\nsem fim\u001b[2J\n');
  assert.match(m.indice(), /- Notas da API: Usar o ambiente de teste/);
  assert.ok(!m.indice().includes('\u001b'));
  assert.match(m.le('notas da api'), /sempre/);
  assert.equal(m.guarda({ ...nota, name: 'Notas da API', scope: 'general' }).substituiu, true);
  assert.equal(m.lista().length, 2);
});

test('recusa segredo, nome que escapa, texto grande e valores errados', (t) => {
  const base = tmp(t);
  const m = memoria({ pasta: base, raiz: path.join(base, 'mem') });
  for (const c of ['sk-proj-abcdefghijklmnop1234', `ghp_${'a'.repeat(36)}`, 'AKIAABCDEFGHIJKLMNOP',
    'eyJhbGciOiJIUzI1NiJ9.eyJzdWIiOiIxMjMifQ.abc123def', '-----BEGIN RSA PRIVATE KEY-----', 'password=hunter2222',
    'API_KEY: "abc123456"', 'Authorization: Bearer abcdefghijklmnopqrstuvwxyz', 'postgres://user:s3nh4@db/x']) {
    assert.throws(() => m.guarda({ ...nota, content: c }), /credential/, c);
  }
  for (const name of ['../fora', 'a/b', 'a\\b', 'MEMORY', 'con', '.oculto', '']) assert.throws(() => m.guarda({ ...nota, name }), /name/, name);
  assert.throws(() => m.guarda({ ...nota, content: 'é'.repeat(5000) }), /bytes/);
  assert.throws(() => m.guarda({ ...nota, type: 'x' }), /type/);
  assert.throws(() => m.guarda({ ...nota, scope: '../x' }), /scope/);
  assert.equal(m.lista().length, 0);
  assert.throws(() => m.guarda({ ...nota, content: '{ "password": "hunter22",\n "x": 1 }' }), /credential/);
  m.guarda({ ...nota, content: 'A senha fica no cofre; a variável é TOKEN=${TOKEN}.\nSecret: always use the vault.\nmax_tokens: 100000' });
});

test('índice respeita 200 linhas e 25 KB e avisa o corte', (t) => {
  const base = tmp(t);
  const m = memoria({ pasta: base, raiz: path.join(base, 'mem') });
  fs.mkdirSync(m.dirs.project, { recursive: true });
  const poe = (n, texto) => { for (let i = 0; i < n; i++) fs.writeFileSync(path.join(m.dirs.project, `n${i}.md`), texto); };
  poe(250, 'curta');
  let i = m.indice();
  assert.ok(i.split('\n').length <= 200);
  assert.equal(Number(/(\d+) more memories/.exec(i)[1]), 250 - i.match(/^- n\d/gm).length);
  poe(150, 'é'.repeat(300));
  i = m.indice();
  assert.ok(Buffer.byteLength(i) <= 25_000 && i.includes('index cut'));
  assert.match(i, /merge or forget old ones\]$/);
  assert.match(m.indice(true), /more memories not shown\]$/); // quem só lê não tem como juntar nem esquecer
});

test('duas sessões gravando juntas não corrompem o índice', async (t) => {
  const base = tmp(t);
  const raiz = path.join(base, 'mem');
  const codigo = `import { memoria } from ${JSON.stringify(new URL('../src/ferramentas/memoria.mjs', import.meta.url).href)};
const m = memoria({ pasta: process.argv[1], raiz: process.argv[2] });
for (let i = 0; i < 15; i++) m.guarda({ name: process.argv[3] + i, description: 'd', content: 'c', type: 'user' });`;
  await Promise.all(['a', 'b'].map(async (p) => {
    const filho = spawn(process.execPath, ['--input-type=module', '-e', codigo, base, raiz, p], { stdio: 'inherit' });
    assert.equal((await once(filho, 'exit'))[0], 0);
  }));
  const m = memoria({ pasta: base, raiz });
  assert.equal(m.lista().length, 30);
  assert.equal(fs.readFileSync(path.join(m.dirs.project, 'MEMORY.md'), 'utf8').match(/^- /gm).length, 30);
  assert.equal(fs.readdirSync(m.dirs.project).filter((f) => f.endsWith('.tmp')).length, 0);
});

test('ferramentas', (t) => {
  const base = tmp(t);
  const ctx = { memoria: memoria({ pasta: base, raiz: path.join(base, 'mem') }) };
  const { remember, recall, forget } = FERRAMENTAS_MEMORIA;
  assert.ok(!remember.le && recall.le && !forget.le);
  assert.match(remember.executa(nota, ctx), /^Saved project memory commit-style/);
  assert.match(recall.executa({ name: 'commit-style' }, ctx), /Sem rodapé/);
  assert.match(forget.executa({ name: 'commit-style' }, ctx), /^Forgot/);
  for (const f of Object.values(FERRAMENTAS_MEMORIA)) assert.deepEqual(f.caminhos({}), []);
});
