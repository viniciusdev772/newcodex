// A prova do que o agente diz: teste afrouxado, teste vermelho no fim, e o mesmo comando no código de antes do pedido.
import assert from 'node:assert/strict';
import { after, beforeEach, test } from 'node:test';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';

const raiz = fs.realpathSync(fs.mkdtempSync(path.join(os.tmpdir(), 'newcodex-p-')));
process.env.USERPROFILE = process.env.HOME = path.join(raiz, 'casa');
const daqui = process.cwd();
after(() => { process.chdir(daqui); fs.rmSync(raiz, { recursive: true, force: true, maxRetries: 10, retryDelay: 300 }); });
globalThis.WebSocket = undefined;
const { PASTA, gravaJson } = await import('../src/provedores/auth.mjs');
const { Sessao } = await import('../src/agente/agente.mjs');
const { Vigia } = await import('../src/agente/harness.mjs');
const { afrouxou, confere, ehTeste, laudo, mascarado } = await import('../src/agente/prova.mjs');
const { apagaCopia } = await import('../src/ferramentas/antes.mjs');
assert.ok(PASTA.startsWith(raiz), 'o teste não pode tocar no login real');

let n = 0;
beforeEach(() => {
  process.chdir(fs.mkdirSync(path.join(raiz, `p${n++}`, 'x'), { recursive: true }) && path.join(raiz, `p${n - 1}`));
  gravaJson(path.join(PASTA, 'auth.json'), { client_id: 'c', access_token: 'a', refresh_token: 'r', expira: Date.now() + 3.6e6 });
});

const diff = (texto, p = 'a.test.js') => [{ path: p, diff: `--- a/${p}\n+++ b/${p}\n@@ -1 +1 @@\n${texto}` }];
const tipos = (d) => afrouxou(d).map((a) => `${a.tipo} ${a.n}`);

test('teste afrouxado: pulado, apagado, comentado, sem verificação ou que nunca falha', () => {
  assert.deepEqual(tipos(diff("-it('soma', () => {\n+it.skip('soma', () => {")), ['pulado 1']);
  assert.deepEqual(tipos(diff('+@pytest.mark.xfail\n def test_a():')), ['pulado 1']);
  assert.deepEqual(tipos(diff("-test('a', () => {\n-  expect(x).toBe(1)\n-})")), ['casos 1']);
  assert.deepEqual(tipos(diff("-it('a', () => {\n+// it('a', () => {")), ['casos 1']);
  assert.deepEqual(tipos(diff('-  assert.equal(soma(1, 2), 3);')), ['afirma 1']);
  assert.deepEqual(tipos(diff('-    assert total == 3\n+    assert True')), ['vazia 1', 'afirma 1']);
  assert.deepEqual(tipos(diff('-\tassert(x == 1);\n+\tassert(x == 1 || true);')), ['vazia 1', 'afirma 1']);
  assert.deepEqual(tipos(diff('+#[ignore]\n #[test]')), ['pulado 1']);
  assert.deepEqual(tipos(diff('-func TestA(t *testing.T) {')), ['casos 1']);
});

test('o que é trabalho normal com testes não acusa', () => {
  assert.deepEqual(tipos(diff("+it('novo', () => {\n+  expect(x).toBe(1)")), []);
  assert.deepEqual(tipos(diff('-  expect(a).toBe(1)\n+  expect(a).toBe(2)')), []); // valor trocado: quem pega é o run_before
  assert.deepEqual(tipos(diff("-it.skip('a', () => {\n+it('a', () => {")), []);
  assert.deepEqual(tipos(diff("-import assert from 'node:assert';\n+    model.fit(x)")), []);
  // mudou de arquivo: some de um, aparece no outro
  assert.deepEqual(tipos([...diff("-it('a', () => {\n-  expect(1).toBe(x)"), ...diff("+it('a', () => {\n+  expect(1).toBe(x)", 'b.test.js')]), []);
});

test('reconhece arquivos de teste, comandos que conferem e saída mascarada', () => {
  for (const p of ['src/a.test.ts', 'tests/util.py', 'test_soma.py', 'soma_test.go', 'testes/teste-x.mjs', 'src/SomaTest.java', 'Loja.Tests/CarrinhoTests.cs']) assert.ok(ehTeste(p), p);
  for (const p of ['src/latest.js', 'src/contest.py', 'tests/dados.json', 'src/attestation.ts']) assert.ok(!ehTeste(p), p);
  for (const c of ['npm test', 'npm run build', 'npx vitest run', 'cargo test --all', 'python -m pytest -q', 'node --test', 'cd app && npm test', '.\\gradlew.bat test', 'dotnet build', 'tsc -p .', './RunUAT.bat BuildCookRun', 'npm run test:unit']) assert.ok(confere(c), c);
  for (const c of ['git commit -m "test"', 'ls tests', 'npm install', 'npm run dev', 'cat build', 'rm -rf build', 'node server.js']) assert.ok(!confere(c), c);
  for (const c of ['npm test | tail -5', 'npm test || true', 'npm test; echo ok']) assert.ok(mascarado(c), c);
  for (const c of ['npm test', 'cd a && npm test', 'npx jest -t "a | b"']) assert.ok(!mascarado(c), c);
});

const m = (text) => [{ content: [{ text }] }];
const roda = (v, command, codigo, nome = 'shell', extra) => v.registra(nome, JSON.stringify({ command, ...extra }), [], `saída\n[exit code ${codigo}]`, false);
test('cobra o teste vermelho no fim, uma vez; não cobra se ele falhava antes e isso foi medido', () => {
  const v = new Vigia();
  roda(v, 'npm test', 1);
  assert.match(v.falta(m('pronto')), /failed \(exit 1\): npm test[\s\S]*run_before/);
  assert.equal(v.falta(m('pronto')), null);
  const medido = new Vigia();
  roda(medido, 'npm test', 1); roda(medido, 'npm test', 1, 'run_before');
  assert.equal(medido.falta(m('já falhava')), null);
  const verde = new Vigia();
  roda(verde, 'npm test', 1); roda(verde, 'npm test', 0);
  assert.equal(verde.falta(m('pronto')), null);
  // rodar no código antigo não conta como testar o novo
  const so = new Vigia();
  so.registra('edit_file', '1', ['a.js'], 'ok', false); roda(so, 'npm test', 0, 'run_before');
  assert.match(so.falta(m('pronto')), /ran nothing/);
  const solto = new Vigia();
  solto.registra('shell', '{"command":"npm run build"}', [], 'x\n[running in the background as c1. To wait for it, call. Do not start it again. You are told when it ends.]', false);
  solto.registra('background_command', '{"id":"c1"}', [], 'erro\n[c1: exit code 2]', false);
  assert.match(solto.falta(m('pronto')), /exit 2\): npm run build/);
  const fraco = Object.assign(new Vigia(), { achados: afrouxou(diff("+it.only('a', () => {")) });
  assert.match(fraco.falta(m('pronto')), /tests are weaker: 1 skipped or focused[\s\S]*a\.test\.js/);
  assert.equal(Object.assign(new Vigia(), { achados: fraco.achados, negou: true }).falta(m('pronto')), null);
});

test('cano que esconde o resultado: avisa o modelo uma vez, e o laudo não chama de aprovado', () => {
  const v = new Vigia();
  assert.match(roda(v, 'npm test | tail -3', 0), /no proof that the check passed/);
  assert.equal(roda(v, 'npm test | tail -4', 0), '');
  assert.deepEqual(laudo({ ultima: v.ultima }).map((l) => l.tom), ['aviso']);
});

test('laudo: passou, falhou, já falhava, prova a mudança, velho ou nada', () => {
  const l = (ultima, antes) => laudo({ codigo: ['a.js'], ultima, antes: antes && new Map([['npm test', antes]]) }).map((x) => `${x.tom}: ${x.texto}`)[0];
  assert.equal(l({ comando: 'npm test', codigo: 0 }), 'ok: npm test passou depois da última mudança');
  assert.equal(l({ comando: 'npm test', codigo: 0 }, { codigo: 1, com: ['a.test.js'] }), 'ok: npm test passou, e o mesmo teste falha no código de antes deste pedido');
  assert.equal(l({ comando: 'npm test', codigo: 0 }, { codigo: 1, com: [] }), 'ok: npm test passou, e falhava antes deste pedido');
  assert.equal(l({ comando: 'npm test', codigo: 1 }), 'erro: npm test falhou (código 1)');
  assert.match(l({ comando: 'npm test', codigo: 1 }, { codigo: 1, com: [] }), /também falha no código de antes/);
  assert.match(l({ comando: 'npm test', codigo: 0, velha: true }), /mudou depois do último teste/);
  assert.match(l(null), /nenhum teste ou build/);
  assert.deepEqual(laudo({}), []);
});

const feito = (item) => ({ type: 'response.output_item.done', item });
const fala = (text) => feito({ type: 'message', role: 'assistant', content: [{ type: 'output_text', text }] });
const usa = (name, args) => feito({ type: 'function_call', call_id: `${Math.random()}`, name, arguments: JSON.stringify(args) });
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
const opcoes = (extra) => ({ modelo: { slug: 'm' }, ui: mudo, auto: () => true, sinal: new AbortController().signal, ...extra });
const saida = (corpo) => corpo.input.at(-1).output;

test('run_before: roda no código de antes, com o teste de agora, sem tocar no projeto nem nas dependências', async () => {
  fs.writeFileSync('package.json', '{"scripts":{"test":"node roda.test.js"}}');
  fs.writeFileSync('soma.js', 'module.exports = (a, b) => a - b;');
  fs.writeFileSync('roda.test.js', '');
  fs.mkdirSync('node_modules/dep', { recursive: true });
  fs.writeFileSync('node_modules/dep/index.js', 'module.exports = 3;');
  const teste = "const assert = require('assert'); assert.equal(require('./soma.js')(1, 2), require('dep'));";
  const pedidos = api(
    [usa('write_file', { path: 'nada.txt', content: 'x' }), usa('read_file', { path: 'soma.js' }), usa('read_file', { path: 'roda.test.js' })],
    [usa('edit_file', { path: 'soma.js', old_text: 'a - b', new_text: 'a + b' }), usa('write_file', { path: 'roda.test.js', content: teste })],
    [usa('run_before', { command: 'npm test', with: ['roda.test.js'] })],
    [usa('run_before', { command: 'node -p "require(\'fs\').readFileSync(\'soma.js\', \'utf8\')"' })],
    [usa('run_before', { command: 'npm test', with: ['../fora.js'] })],
    [usa('shell', { command: 'npm test' })],
    [fala('pronto')],
  );
  const s = new Sessao();
  await s.turno('conserte a soma', opcoes());
  assert.match(saida(pedidos[3]), /as it was before the current request, with your current roda\.test\.js[\s\S]*dependencies are shared[\s\S]*AssertionError[\s\S]*\[exit code 1\]/);
  assert.match(saida(pedidos[4]), /a - b/);
  assert.match(saida(pedidos[5]), /existing files of the project/);
  assert.match(saida(pedidos[6]), /\[exit code 0\]/);
  assert.equal(fs.readFileSync('soma.js', 'utf8'), 'module.exports = (a, b) => a + b;');
  assert.equal(fs.readFileSync('node_modules/dep/index.js', 'utf8'), 'module.exports = 3;'); // a cópia sumiu; a dependência, não
  assert.deepEqual(fs.readdirSync(path.join(PASTA, 'antes')), []);
  assert.match(s.turnos[0].prova[0].texto, /o mesmo teste falha no código de antes/);
  assert.equal(pedidos.length, 7);
  s.fecha();
});

test('no agente: teste afrouxado volta para ele uma vez e aparece para você mesmo que ele não conserte', async () => {
  fs.writeFileSync('a.js', 'module.exports = 1;');
  fs.writeFileSync('a.test.js', "it('um', () => { expect(a).toBe(1) });\nit('dois', () => { expect(b).toBe(2) });\n");
  const pedidos = api([usa('read_file', { path: 'a.test.js' })], [usa('edit_file', { path: 'a.test.js', old_text: "it('dois'", new_text: "it.skip('dois'" })], [fala('todos passam')], [fala('deixei assim')]);
  const s = new Sessao();
  await s.turno('conserte', opcoes());
  assert.match(pedidos[3].input.at(-1).content, /tests are weaker: 1 skipped/);
  assert.equal(pedidos.length, 4);
  assert.deepEqual(s.turnos[0].prova.map((p) => p.tom), ['aviso', 'aviso']);
  assert.match(s.turnos[0].prova[1].texto, /testes pulados: 1 em a\.test\.js/);
  s.fecha();
});

test('run_before pede a mesma aprovação de um comando, e o destrutivo pergunta até no automático', async () => {
  let perguntas = 0;
  const pedidos = api([usa('run_before', { command: 'rm -rf x' })], [fala('ok')]);
  const s = new Sessao();
  await s.turno('x', opcoes({ ui: { ...mudo, aprova: async () => { perguntas++; return ''; } } }));
  assert.equal(perguntas, 1);
  assert.match(saida(pedidos[1]), /denied/);
  assert.ok(fs.existsSync('x'));
  s.fecha();
});

test('apagar a cópia nunca segue uma ligação', () => {
  fs.mkdirSync('real/fundo', { recursive: true }); fs.writeFileSync('real/fundo/a', '1'); fs.mkdirSync('copia');
  fs.symlinkSync(path.resolve('real'), path.resolve('copia/ligada'), 'junction');
  assert.equal(apagaCopia(path.resolve('copia'), [path.resolve('copia/ligada')]), true);
  assert.deepEqual([fs.existsSync('copia'), fs.readFileSync('real/fundo/a', 'utf8')], [false, '1']);
});
