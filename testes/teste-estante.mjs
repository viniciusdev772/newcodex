// As conversas guardadas: por pasta e todas, com nome, fixas, busca e /resume, /rename, /pin e /delete na tela.
import assert from 'node:assert/strict';
import { after, test } from 'node:test';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';

const raiz = fs.realpathSync.native(fs.mkdtempSync(path.join(os.tmpdir(), 'newcodex-estante-')));
process.env.USERPROFILE = process.env.HOME = path.join(raiz, 'casa');
const sessoes = path.join(raiz, 'casa/.newcodex/sessoes');
fs.mkdirSync(sessoes, { recursive: true });
globalThis.WebSocket = undefined;
const daqui = process.cwd();
after(() => { process.chdir(daqui); fs.rmSync(raiz, { recursive: true, force: true, maxRetries: 10, retryDelay: 300 }); });
const [aqui, la] = ['aqui', 'la'].map((n) => { const p = path.join(raiz, n); fs.mkdirSync(p); return p; });
process.chdir(aqui);
const { Sessao } = await import('../src/agente/agente.mjs');
const { conversas, esquece, fixa, nomeDe, procura, renomeia } = await import('../src/agente/estante.mjs');
const tela = await import('../src/tela/estante-tela.mjs');

const msg = (role, text) => ({ type: 'message', role, content: [{ type: role === 'user' ? 'input_text' : 'output_text', text }] });
const grava = (id, cwd, ...itens) => fs.writeFileSync(path.join(sessoes, `${id}.jsonl`), `${[{ cwd }, ...itens].map((x) => JSON.stringify(x)).join('\n')}\n`);
grava('2030-01-01T10-00-a', aqui, msg('developer', 'regras'), msg('user', 'corrija o\nlogin'), msg('assistant', 'Era a sessão que expirava no servidor.'));
grava('2030-01-02T10-00-b', la, msg('user', 'faça um jogo'));
grava('2030-01-03T10-00-c', aqui, msg('user', 'escreva o README'));
fs.writeFileSync(path.join(sessoes, '2030-01-04T10-00-d.agente-x.jsonl'), '{}');
fs.writeFileSync(path.join(sessoes, '2030-01-05T10-00-e.jsonl'), 'cortada');

test('por pasta, da mais nova para a mais velha; todas, com a pasta de cada uma', () => {
  assert.deepEqual(conversas().map((x) => [x.id.at(-1), x.titulo]), [['c', 'escreva o README'], ['a', 'corrija o login']]);
  assert.deepEqual(Sessao.lista().map((x) => x.id.at(-1)), ['c', 'a']);
  assert.deepEqual(conversas({ todas: true }).map((x) => [x.id.at(-1), x.pasta]), [['c', aqui], ['b', la], ['a', aqui]]);
});

test('nome e fixas ficam à parte: a conversa não muda', () => {
  const id = '2030-01-01T10-00-a';
  const antes = fs.readFileSync(path.join(sessoes, `${id}.jsonl`), 'utf8');
  renomeia(id, '  Login\n do Google ');
  assert.equal(fixa(id), true);
  assert.deepEqual(conversas().map((x) => [x.titulo, x.fixa]), [['escreva o README', false], ['Login do Google', true]]);
  assert.equal(fixa(id), false);
  renomeia(id, '');
  assert.equal(nomeDe(id), undefined);
  assert.equal(conversas().at(-1).titulo, 'corrija o login');
  assert.equal(fs.readFileSync(path.join(sessoes, `${id}.jsonl`), 'utf8'), antes);
});

test('a busca olha o título e o que foi dito, sem acento, e mostra o pedaço', async () => {
  const todas = conversas({ todas: true });
  assert.deepEqual((await procura('readme', todas)).map((x) => [x.id.at(-1), x.trecho]), [['c', undefined]]);
  const [achada] = await procura('SESSAO que', todas);
  assert.equal(achada.id.at(-1), 'a');
  assert.match(achada.trecho, /^Era a sessão que expirava/);
  assert.deepEqual(await procura('regras', todas), []); // o que o harness escreveu não foi dito por ninguém
});

test('na tela: fixa no começo, a de outra pasta vira o comando que a abre, e apagar pergunta antes', async () => {
  const ditos = [];
  const copiados = [];
  const abertas = [];
  let menu;
  const escolhe = (titulo, itens, i, fn) => { menu = { titulo, itens, fn }; };
  const t = { sessao: { id: 'nova', historico: [] }, extras: {}, pastas: [], poe: (tipo, x) => ditos.push(x), copia: (x) => copiados.push(x), troca(s) { this.sessao = s; }, contasNaTela: { de: () => '', retoma: (x) => abertas.push(x.id) } };
  fixa('2030-01-01T10-00-a');
  await tela.retomaUma(t, '', escolhe);
  assert.deepEqual(menu.itens.map((x) => x.rotulo), ['★ corrija o login', 'escreva o README']);
  await menu.fn(menu.itens[0].valor);
  assert.deepEqual(abertas, ['2030-01-01T10-00-a']);
  await tela.retomaUma(t, 'all jogo', escolhe);
  assert.deepEqual(menu.itens.map((x) => x.rotulo), ['faça um jogo']);
  await menu.fn(menu.itens[0].valor);
  assert.deepEqual([abertas.length, copiados], [1, ['newcodex resume --conversation 2030-01-02T10-00-b']]);
  await tela.retomaUma(t, 'não existe isto', escolhe);
  assert.match(ditos.at(-1), /Nenhuma conversa com "não existe isto"\. \/resume all/);

  tela.renomeiaEsta(t, 'x');
  assert.match(ditos.at(-1), /ainda está vazia/);
  t.sessao = Sessao.abre('2030-01-01T10-00-a', {});
  tela.renomeiaEsta(t, 'Login do Google');
  assert.equal(nomeDe(t.sessao.id), 'Login do Google');
  tela.apagaEsta(t, escolhe);
  await menu.fn(false);
  assert.ok(fs.existsSync(path.join(sessoes, '2030-01-01T10-00-a.jsonl')));
  await menu.fn(true);
  assert.ok(!fs.existsSync(path.join(sessoes, '2030-01-01T10-00-a.jsonl')));
  assert.equal(nomeDe('2030-01-01T10-00-a'), undefined);
  assert.equal(t.sessao.historico.length, 0);
  esquece('2030-01-03T10-00-c');
});
