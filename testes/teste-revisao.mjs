// A revisão do que mudou: recusar trechos sem estragar o arquivo, contar ao modelo, o guia de leitura, /explain e /why.
import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { after, beforeEach, test } from 'node:test';
import { stripVTControlCharacters } from 'node:util';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';

const raiz = fs.realpathSync(fs.mkdtempSync(path.join(os.tmpdir(), 'newcodex-r-')));
process.env.USERPROFILE = process.env.HOME = path.join(raiz, 'casa');
const daqui = process.cwd();
after(() => { process.chdir(daqui); fs.rmSync(raiz, { recursive: true, force: true, maxRetries: 10, retryDelay: 300 }); });
globalThis.WebSocket = undefined;
const { PASTA, gravaJson } = await import('../src/provedores/auth.mjs');
const { Sessao } = await import('../src/agente/agente.mjs');
const { textoDe } = await import('../src/agente/compacta.mjs');
const { alinha, escreve, leAlvo, linhaAntes, origem, procura } = await import('../src/agente/origem.mjs');
const { avisaRecusas, comentario, faixa, leGuia, materialDoGuia, recusasEm, semTrechos, trechosDe } = await import('../src/agente/revisao.mjs');
const { largura } = await import('../src/tela/texto.mjs');
const { Tela } = await import('../src/tela/tela.mjs');
const { Tui } = await import('../src/tela/tui.mjs');
assert.ok(PASTA.startsWith(raiz), 'o teste não pode tocar no login real');

let n = 0;
beforeEach(() => {
  process.chdir(fs.mkdirSync(path.join(raiz, `p${n++}`, 'x'), { recursive: true }) && path.join(raiz, `p${n - 1}`));
  gravaJson(path.join(PASTA, 'auth.json'), { client_id: 'c', access_token: 'a', refresh_token: 'r', expira: Date.now() + 3.6e6 });
});

const feito = (item) => ({ type: 'response.output_item.done', item });
const fala = (text) => feito({ type: 'message', role: 'assistant', content: [{ type: 'output_text', text }] });
const usa = (name, args) => feito({ type: 'function_call', call_id: `c${Math.random()}`, name, arguments: JSON.stringify(args) });
const livre = (name, input) => feito({ type: 'custom_tool_call', call_id: `c${Math.random()}`, name, input });
const mudo = { mensagem() {}, texto() {}, raciocinio() {}, aviso() {}, ferramenta() {}, resultado() {}, uso() {}, aprova: async () => 'sim' };
const pedidos = []; // os corpos que iriam ao modelo
/** Um pedido: cada passo é a resposta do modelo a uma chamada, ou uma função que mexe no disco antes de responder. */
async function pede(s, texto, passos = []) {
  const fila = [...passos];
  globalThis.fetch = async (_, o) => {
    pedidos.push(JSON.parse(o.body));
    const p = fila.shift() ?? [fala('pronto')];
    return new Response([...(typeof p === 'function' ? p() : p), { type: 'response.completed', response: { model: 'm', usage: {} } }].map((e) => `data: ${JSON.stringify(e)}\n\n`).join(''));
  };
  await s.turno(texto, { modelo: { slug: 'm' }, ui: mudo, auto: () => true, sinal: new AbortController().signal });
  return s;
}
const poe = (p, t) => fs.writeFileSync(p, t);
const tem = (p) => fs.readFileSync(p, 'latin1');
const doze = (fim = '\n') => Array.from({ length: 12 }, (_, i) => `l${i + 1}`).join(fim) + fim;
/** O que a pessoa vê no /diff: as fotos e os trechos. */
async function ve(s) {
  const edicoes = await s.edicoes();
  const mostrado = { base: s.base, agora: s.agora };
  return { edicoes, mostrado, trechos: s.base ? await s.revisao.todos(mostrado) : [] };
}
const doModelo = (s) => s.historico.filter((i) => i.role === 'developer').map((i) => textoDe(i.content)).filter((t) => t.startsWith('[diff review]'));

test('trechos: linhas mexidas sem o contexto, e a volta byte por byte', () => {
  const [a] = trechosDe('diff --git a/x b/x\nindex 1..2\n--- a/x\n+++ b/x\n@@ -1,5 +1,6 @@ f()\n a\n-b\n+B\n+C\n c\n d\n-e\n\\ No newline at end of file\n+e\n');
  assert.deepEqual([a.trechos[0].a, a.trechos[0].b, faixa(a.trechos[0])], [[1, 5], [1, 6], '2-6']);
  const volta = (agora, antes, ts) => semTrechos(Buffer.from(agora, 'latin1'), Buffer.from(antes, 'latin1'), ts).toString('latin1');
  assert.equal(volta('a\nB\nC\nc\nd\ne\n', 'a\nb\nc\nd\ne', a.trechos), 'a\nb\nc\nd\ne');
  // Com CRLF, byte que não é UTF-8, e trechos sem nenhuma linha de um dos lados (o Git diz a de cima).
  assert.equal(volta('a\r\nnova\r\n\xe9\r\n', 'a\r\n\xe9\r\n', [{ a: [1, 0], b: [2, 1] }]), 'a\r\n\xe9\r\n');
  assert.equal(volta('a\r\nc\r\n', 'a\r\n\xff\r\nc\r\n', [{ a: [2, 1], b: [1, 0] }]), 'a\r\n\xff\r\nc\r\n');
  assert.equal(volta('X\n2\n3\nY\n', '1\n2\n3\n4\n5\n', [{ a: [1, 1], b: [1, 1] }, { a: [4, 2], b: [4, 1] }]), '1\n2\n3\n4\n5\n');
});

test('recusar um trecho: só ele volta, com CRLF; o modelo sabe no pedido seguinte e o /undo continua inteiro', async () => {
  const original = doze('\r\n');
  poe('a.js', original);
  const s = await pede(new Sessao(), 'mude as pontas', [[usa('read_file', { path: 'a.js' })], [usa('edit_file', { path: 'a.js', old_text: 'l1\nl2', new_text: 'UM\nl2' }), usa('edit_file', { path: 'a.js', old_text: 'l12', new_text: 'DOZE' })]]);
  const mudado = tem('a.js');
  let v = await ve(s);
  assert.deepEqual(v.trechos.map((t) => [t.path, faixa(t), t.inteiro]), [['a.js', '1', false], ['a.js', '12', false]]);
  const r = await s.revisao.recusa(v.mostrado, [v.trechos[0]]);
  assert.deepEqual([r.feitos.length, r.mudaram, r.falhas], [1, [], []]);
  assert.equal(tem('a.js'), original.replace('l12', 'DOZE'));
  // Desfazer a recusa apaga o recado; recusar de novo o traz de volta.
  await s.revisao.volta();
  assert.equal(tem('a.js'), mudado);
  assert.equal(s.revisao.fatos.length, 0);
  assert.equal(await s.revisao.volta(), null);
  v = await ve(s);
  await s.revisao.recusa(v.mostrado, [v.trechos[0]]);
  assert.equal((await ve(s)).trechos.length, 1);
  assert.ok(s.vistos.mudou('a.js')); // o modelo viu a versão com o trecho: sobrescrever exige reler
  await pede(s, 'e agora?', [[usa('write_file', { path: 'a.js', content: 'x' })]]);
  assert.match(doModelo(s)[0], /undid these parts[^\n]*\n- "a\.js": lines 1 \(\+1 -1\)\nEach one is a decision/);
  assert.match(textoDe(s.historico.findLast((i) => i.type === 'function_call_output').output), /changed on disk after you last read it/);
  assert.deepEqual(s.registro.negados, ['undone in review: "a.js": lines 1 (+1 -1)']);
  assert.deepEqual(Sessao.abre(s.id).registro.negados, s.registro.negados); // relido do arquivo
  await pede(s, 'mais uma');
  assert.equal(doModelo(s).length, 1); // conta uma vez só
  // Os pedidos saem um a um; o primeiro volta tudo, mesmo com um trecho recusado depois dele.
  await s.desfaz(); await s.desfaz();
  assert.equal(s.revisao.fatos.length, 1); // o pedido que contou sumiu da conversa: o recado volta a esperar
  const u = await s.desfaz();
  assert.deepEqual([u.feitos, u.pulados], [['a.js'], []]);
  assert.equal(tem('a.js'), original);
  assert.equal(s.revisao.fatos.length, 0); // falava do pedido desfeito
});

test('o arquivo mudou enquanto a pessoa lia: nada é tocado', async () => {
  poe('a.js', doze()); poe('b.js', 'x\n');
  const s = await pede(new Sessao(), 'mude', [[usa('edit_file', { path: 'a.js', old_text: 'l12', new_text: 'DOZE' }), usa('edit_file', { path: 'b.js', old_text: 'x', new_text: 'y' })]]);
  const v = await ve(s);
  fs.appendFileSync('a.js', 'da pessoa\n');
  const r = await s.revisao.recusa(v.mostrado, v.trechos);
  assert.deepEqual([r.mudaram, r.feitos.map((f) => f.path)], [['a.js'], ['b.js']]);
  assert.match(tem('a.js'), /DOZE\nda pessoa/);
  assert.equal(tem('b.js'), 'x\n');
  poe('b.js', 'outra coisa\n'); // e desfazer também confere
  assert.deepEqual((await s.revisao.volta()).mudaram, ['b.js']);
  assert.equal(tem('b.js'), 'outra coisa\n');
});

test('arquivo novo, apagado, renomeado, binário e sem quebra no fim', async () => {
  poe('sai.js', 'um\r\ndois'); poe('velho.js', doze()); poe('foto.bin', Buffer.from([0, 1, 2, 255])); poe('fim.js', 'a\nb');
  const s = await pede(new Sessao(), 'mude tudo', [[usa('write_file', { path: 'pasta/novo.js', content: 'novo\n' }), usa('delete_file', { path: 'sai.js' }), usa('move_file', { from: 'velho.js', to: 'nome.js' }), usa('edit_file', { path: 'fim.js', old_text: 'b', new_text: 'b\nc\n' })],
    () => { poe('foto.bin', Buffer.from([0, 9, 8])); return [fala('pronto')]; }]);
  const v = await ve(s);
  assert.deepEqual(v.trechos.map((t) => [t.path, t.tipo, t.inteiro]), [['fim.js', 'M', false], ['nome.js', 'A', true], ['pasta/novo.js', 'A', true], ['sai.js', 'D', true], ['velho.js', 'D', true], ['foto.bin', 'M', true]].sort((a, b) => (a[0] < b[0] ? -1 : 1)));
  const pega = (p) => v.trechos.filter((t) => t.path === p);
  // Recusar só o nome novo traz o velho junto: senão o conteúdo se perderia.
  const r = await s.revisao.recusa(v.mostrado, pega('nome.js'));
  assert.deepEqual(r.feitos.map((f) => f.path).sort(), ['nome.js', 'velho.js']);
  assert.deepEqual([fs.existsSync('nome.js'), tem('velho.js')], [false, doze()]);
  assert.match(s.revisao.fatos.map((f) => f.linha).join('\n'), /^"nome\.js": the rename; the file is back as "velho\.js", with its old content$/);
  await s.revisao.recusa(v.mostrado, ['pasta/novo.js', 'sai.js', 'fim.js', 'foto.bin'].flatMap(pega));
  assert.deepEqual([fs.existsSync('pasta/novo.js'), tem('sai.js'), tem('fim.js'), [...fs.readFileSync('foto.bin')]], [false, 'um\r\ndois', 'a\nb', [0, 1, 2, 255]]);
  assert.deepEqual((await ve(s)).edicoes, []);
  await s.revisao.volta(); await s.revisao.volta();
  assert.deepEqual([tem('pasta/novo.js'), fs.existsSync('sai.js'), fs.existsSync('velho.js'), tem('nome.js'), tem('fim.js'), [...fs.readFileSync('foto.bin')]], ['novo\n', false, false, doze(), 'a\nb\nc\n', [0, 9, 8]]);
});

test('recusa de um pedido anterior: desfazer o último pedido não a traz de volta', async () => {
  poe('a.js', doze()); poe('b.js', 'x\n');
  const s = await pede(new Sessao(), 'primeiro', [[usa('edit_file', { path: 'a.js', old_text: 'l12', new_text: 'DOZE' })]]);
  await pede(s, 'segundo', [[usa('edit_file', { path: 'b.js', old_text: 'x', new_text: 'y' })]]);
  const v = await ve(s);
  await s.revisao.recusa(v.mostrado, v.trechos.filter((t) => t.path === 'a.js'));
  assert.deepEqual((await s.desfaz()).feitos, ['b.js']);
  assert.deepEqual([tem('a.js'), tem('b.js')], [doze(), 'x\n']);
  assert.equal(s.revisao.fatos.length, 1); // é do primeiro pedido, que continua na conversa
  s.fecha(); // sem outro pedido, fica no arquivo para quando a conversa voltar
  assert.equal(doModelo(Sessao.abre(s.id)).length, 1);
});

test('o aviso e a ficha: recusar, voltar atrás e o que é texto de outro', () => {
  const fato = { linha: '"a.js": lines 3 (+1 -0)' };
  const um = recusasEm(avisaRecusas([fato]), ['shell: rm x']);
  assert.deepEqual(um, ['shell: rm x', 'undone in review: "a.js": lines 3 (+1 -0)']);
  assert.deepEqual(recusasEm(avisaRecusas([{ ...fato, voltou: true }]), um), ['shell: rm x']);
  assert.equal(recusasEm('- "a.js": lines 3', []), null);
  assert.ok(avisaRecusas(Array.from({ length: 500 }, () => fato)).length < 5000);
});

test('/diff guide: a ordem vem do modelo, conferida contra os trechos; sem ela, a de sempre; e o gasto conta', async () => {
  poe('a.js', doze());
  const s = await pede(new Sessao(), 'mude as pontas', [[usa('edit_file', { path: 'a.js', old_text: 'l1\nl2', new_text: 'UM\nl2' }), usa('edit_file', { path: 'a.js', old_text: 'l12', new_text: 'DOZE' })]]);
  const { trechos } = await ve(s);
  const antes = s.gasto.entrada;
  const responde = (texto) => { globalThis.fetch = async (_, o) => { pedidos.push(JSON.parse(o.body)); return new Response([{ type: 'response.output_text.delta', delta: texto }, { type: 'response.completed', response: { model: 'm', usage: { input_tokens: 70, output_tokens: 5 } } }].map((e) => `data: ${JSON.stringify(e)}\n\n`).join('')); }; };
  responde('[{"hunk":2,"why":"é o centro","risk":"fim\\ndo laço"},{"hunk":9,"why":"não existe"},{"hunk":2,"why":"repetido"}]');
  const r = await s.guiaDoDiff({ modelo: { slug: 'leve' } });
  assert.deepEqual(r.passos, [{ path: 'a.js', chave: trechos[1].chave, porque: 'é o centro', risco: 'fim do laço' }, { path: 'a.js', chave: trechos[0].chave, porque: '', risco: '' }]);
  assert.equal(s.gasto.entrada - antes, 70);
  const [instrucao, material] = pedidos.at(-1).input.map((i) => textoDe(i.content));
  assert.match(instrucao, /in Português/);
  assert.match(material, /- mude as pontas[\s\S]*## Hunk 1: "a\.js", lines 1 \(\+1 -1\)\n-l1\n\+UM/);
  assert.equal(pedidos.at(-1).model, 'leve');
  for (const ruim of ['não sei', '[]', '[{"hunk":"1"}]', '{"hunk":1}']) { responde(ruim); assert.equal((await s.guiaDoDiff({ modelo: { slug: 'leve' } })).passos, null, ruim); }
  assert.equal(leGuia('[{"hunk":1}] e [mais]', trechos), null);
  assert.equal(leGuia('```json\n[{"hunk":1}]\n```', trechos).length, 2);
  assert.ok(materialDoGuia(Array.from({ length: 300 }, () => ({ ...trechos[0], linhas: ['+'.repeat(5000)] })), []).length < 100_000);
});

test('comentário num trecho: o texto, onde e o trecho, numa cerca que o código não fecha', () => {
  const [{ trechos: [t] }] = trechosDe('diff --git a/x b/x\n--- a/x\n+++ b/x\n@@ -3,1 +3,2 @@\n a\n+```js\n');
  assert.equal(comentario('por quê?', t, 'src/x'), 'por quê?\n\nsrc/x:4\n````diff\n a\n+```js\n````');
});

// ---------- a tela ----------

function tela(sessao, columns = 130, rows = 24) {
  const t = new Tui({ lista: [{ slug: 'm', esforcos: [], contexto: 1000 }], modelo: { slug: 'm', esforcos: [], contexto: 1000 }, auto: false, salva() {} });
  t.tela = new Tela({ columns, rows, write() { return true; } });
  t.sessao = sessao;
  const desenha = t.tela.desenha.bind(t.tela);
  t.tela.desenha = (l, c) => { t.quadro = l.map(stripVTControlCharacters); assert.equal(l.length, rows); t.quadro.forEach((x, i) => assert.equal(largura(x), columns, `linha ${i}: ${x}`)); desenha(l, c); };
  t.ve = () => { t.desenha(); return t.quadro.join('\n'); };
  t.envia = (x) => { t.enviado = x; };
  return t;
}
const ate = async (f) => { for (let i = 0; i < 400; i++) { if (f()) return; await new Promise((r) => { setTimeout(r, 20); }); } assert.fail(`demorou: ${f}`); };
const pronto = (t) => ate(() => !t.recusando && !t.medindo && t.visor?.linhas && t.visor.vai === undefined && t.visor.mostrado);
const clica = (t, texto) => { t.ve(); const y = t.quadro.findIndex((l) => l.includes(texto)); assert.ok(y >= 0, `não achei ${texto}\n${t.quadro.join('\n')}`); const x = largura(t.quadro[y].slice(0, t.quadro[y].indexOf(texto))) + 1; t.evento({ mouse: 'aperta', x, y }); t.evento({ mouse: 'solta', x, y }); };

test('no /diff: andar, marcar, recusar, confirmar, desfazer e comentar, com teclado e mouse', async () => {
  poe('a.js', doze()); poe('b.js', 'x\n');
  const s = await pede(new Sessao(), 'mude', [[usa('edit_file', { path: 'a.js', old_text: 'l1\nl2', new_text: 'UM\nl2' }), usa('edit_file', { path: 'a.js', old_text: 'l12', new_text: 'DOZE' }), usa('edit_file', { path: 'b.js', old_text: 'x', new_text: 'y' })]]);
  const t = tela(s);
  await t.atualizaEdicoes();
  await t.comando('/diff'); await pronto(t);
  assert.match(t.ve(), /a\.js.*trecho 1 de 2[\s\S]*▸┄.*marcar visto {2}recusar {2}comentar/);
  t.evento({ texto: ' ' }); // visto: segue para o próximo
  assert.match(t.ve(), /trecho 2 de 2 · 1 vistos[\s\S]*✓ visto/);
  t.evento({ texto: 'n' }); await pronto(t);
  assert.match(t.ve(), /Edições .*b\.js.*trecho 1 de 1/);
  t.evento({ texto: 'p' }); await pronto(t);
  assert.match(t.ve(), /a\.js.*trecho 2 de 2/);
  t.evento({ texto: 'x' }); await pronto(t);
  assert.equal(tem('a.js'), doze().replace('l1\n', 'UM\n'));
  assert.match(t.ve(), /a\.js.*trecho 1 de 1 · 1 vistos[\s\S]*Recusado · U desfaz/); // a marca segue com o trecho
  t.evento({ texto: 'u' }); await pronto(t);
  assert.match(tem('a.js'), /DOZE/);
  // Tudo o que não foi marcado, com confirmação: Esc desiste, Enter faz.
  t.evento({ texto: 'A' }); await ate(() => t.visor.confirma);
  assert.match(t.ve(), /não marcou como visto: 2 trechos em 2 arquivos\? .*Enter recusa .*Esc desiste/);
  t.evento({ tecla: 'esc' }); assert.match(tem('a.js'), /DOZE/); assert.ok(t.visor);
  t.evento({ texto: 'A' }); await ate(() => t.visor.confirma);
  clica(t, 'Enter recusa'); await pronto(t);
  assert.deepEqual([tem('a.js'), tem('b.js')], [doze().replace('l1\n', 'UM\n'), 'x\n']);
  t.evento({ texto: 'u' }); await pronto(t);
  clica(t, 'recusar'); await pronto(t); // o botão do trecho
  assert.equal(tem('a.js'), doze().replace('l12', 'DOZE'));
  // Com o agente trabalhando, recusar espera.
  t.controle = new AbortController(); t.evento({ texto: 'x' });
  assert.match(t.ve(), /Espere o agente terminar para recusar/); t.controle = null; t.recado = null;
  t.evento({ texto: 'c' }); t.evento({ texto: 'por que x?' }); t.cola(' colado\naqui');
  assert.match(t.ve(), /Comentar o trecho .*por que x\? colado aqui/);
  t.evento({ tecla: 'enter' });
  assert.match(t.enviado, /^por que x\? colado aqui\n\na\.js:12\n```diff\n l9\n[\s\S]*\+DOZE\n```$/);
  assert.equal(t.visor, null);
  // O arquivo inteiro, e o último da lista: sem mais nada, volta para a conversa.
  await t.abreEdicoes('b.js'); t.evento({ texto: 'X' });
  assert.match(t.ve(), /Recusar b\.js inteiro\? 1 trecho volta/);
  t.evento({ tecla: 'enter' }); await pronto(t);
  assert.match(t.ve(), /Edições .*a\.js/);
  t.evento({ texto: 'x' }); await ate(() => !t.recusando && !t.visor);
  assert.deepEqual([tem('a.js'), tem('b.js')], [doze(), 'x\n']);
});

test('o visor com guia, comentário ou confirmação cabe em qualquer janela', async () => {
  poe('a.js', doze());
  const s = await pede(new Sessao(), 'mude', [[usa('edit_file', { path: 'a.js', old_text: 'l1\nl2', new_text: 'UM\nl2' }), usa('edit_file', { path: 'a.js', old_text: 'l12', new_text: 'DOZE 日本 🚀' })]]);
  s.guiaDoDiff = async () => { const { trechos } = await ve(s); return { trechos, passos: trechos.toReversed().map(({ path: p, chave }) => ({ path: p, chave, porque: 'por ser o centro de tudo '.repeat(5), risco: 'o fim do laço' })) }; };
  for (const [c, r] of [[130, 24], [100, 12], [60, 14], [45, 10], [24, 8]]) {
    const t = tela(s, c, r);
    await t.atualizaEdicoes();
    await t.comando('/diff guide'); await pronto(t);
    const q = t.ve();
    if (c > 100) assert.match(q, /trecho 2 de 2[\s\S]*Guia 1\/2 {2}por ser o centro[\s\S]*Risco: o fim do laço/);
    t.evento({ texto: 'n' }); await pronto(t); t.ve();
    assert.equal(t.visor.k, 0);
    t.evento({ texto: 'n' }); if (c > 100) assert.match(t.ve(), /Fim do guia/);
    t.evento({ texto: 'c' }); t.evento({ texto: '日本語 comprido '.repeat(20) }); t.ve(); t.evento({ tecla: 'esc' });
    t.evento({ texto: 'X' }); t.ve(); t.evento({ tecla: 'esc' }); t.ve();
  }
});

test('/explain: um pedido comum, com os arquivos medidos; o quiz só quando pedido', async () => {
  poe('a.js', 'x\n');
  const s = await pede(new Sessao(), 'mude', [[usa('edit_file', { path: 'a.js', old_text: 'x', new_text: 'y' })]]);
  const t = tela(s);
  await t.comando('/explain o cache');
  assert.match(t.enviado, /Do not change any file[\s\S]*Focus on: o cache[\s\S]*- a\.js \+1 -1$/);
  assert.doesNotMatch(t.enviado, /questions that I can only answer/);
  await t.comando('/explain quiz a.js');
  assert.match(t.enviado, /up to 3 short questions[\s\S]*Focus on: a\.js/);
  const vazia = tela(new Sessao());
  await vazia.comando('/explain');
  assert.match(vazia.enviado, /no measured list/);
});

// ---------- /why ----------

const sessoes = path.join(PASTA, 'sessoes');
const linha = (i) => `${JSON.stringify(i)}\n`;
const chama = (id, name, args, output) => linha({ type: 'function_call', call_id: id, name, arguments: JSON.stringify(args) }) + linha({ type: 'function_call_output', call_id: id, output });
const porque = async (s, alvo, extra) => { const r = await origem(leAlvo(alvo), s, extra); return { ...r, dito: escreve(r, s.id) }; };

test('/why: o alvo, o alinhamento e a conta das linhas', () => {
  assert.deepEqual(leAlvo('C:\\p\\a.js:42'), { arquivo: 'C:\\p\\a.js', linha: 42 });
  assert.deepEqual(leAlvo('@src/a b.js:7'), { arquivo: 'src/a b.js', linha: 7 });
  assert.deepEqual(leAlvo('"C:\\a b.js":3'), { arquivo: 'C:\\a b.js', linha: 3 });
  for (const ruim of ['', 'a.js', 'a.js:', 'a.js:0', ':3', 'a.js:x', 'a.js:1.5']) assert.equal(leAlvo(ruim), null, ruim);
  assert.deepEqual(alinha(['a', 'b', 'c', 'd'], ['a', 'x', 'c', 'c', 'd']), [true, false, false, true, true]);
  const d = 'diff --git a/x b/x\n@@ -2,1 +1,0 @@\n-b\n@@ -5,0 +5,2 @@\n+n\n+m\n';
  assert.deepEqual([1, 2, 4, 5, 6, 7].map((x) => linhaAntes(d, x)), [1, 3, 5, null, null, 6]);
});

test('/why nesta conversa: medido nas fotos, também o que um comando fez; e o que mudou por fora', async () => {
  poe('a.js', doze());
  const s = await pede(new Sessao(), 'ponha DOZE no fim', [[usa('edit_file', { path: 'a.js', old_text: 'l12', new_text: 'DOZE' })]]);
  await pede(s, 'agora uma linha no começo', [[usa('shell', { command: `node -e "const f=require('fs');f.writeFileSync('a.js','zero\\n'+f.readFileSync('a.js','utf8'))"` })]]);
  assert.match(tem('a.js'), /^zero\nl1\n/);
  assert.match((await porque(s, 'a.js:1')).dito, /nesta conversa, no pedido:\n«agora uma linha no começo»/);
  assert.match((await porque(s, 'a.js:13')).dito, /«ponha DOZE no fim»/);
  assert.equal((await porque(s, 'a.js:5')).como, 'nada'); // já estava lá
  poe('a.js', tem('a.js').replace('l5', 'da pessoa'));
  const r = await porque(s, 'a.js:6');
  assert.equal(r.como, 'fora');
  assert.match(r.dito, /Mudou fora dos pedidos[^\n]*\n«agora uma linha no começo»/);
  assert.match((await porque(s, 'a.js:13')).dito, /«ponha DOZE no fim»/); // continua achando a linha depois disso
  await assert.rejects(porque(s, 'a.js:99'), /só 13 linhas/);
  await assert.rejects(porque(s, 'nada.js:1'), /Não achei/);
});

test('/why em conversas anteriores: edição, patch, arquivo novo, renome, repetida, agente e compactação', async () => {
  poe('velho.js', 'um();\nfim();\n');
  const a = await pede(new Sessao(), 'crie o arquivo', [[usa('write_file', { path: 'a.js', content: 'function f() {\n  return 1;\n}\n' })]]);
  await pede(a, 'some a função g', [[livre('apply_patch', '*** Begin Patch\n*** Update File: a.js\n@@\n   return 1;\n }\n+function g() {\n+  return 2;\n+}\n*** End Patch')]]);
  await pede(a, 'troque o valor', [[usa('edit_file', { path: 'a.js', old_text: 'return 1', new_text: 'return 10' })]]);
  await pede(a, 'renomeie', [[usa('edit_file', { path: 'velho.js', old_text: 'um()', new_text: 'dois()' }), usa('move_file', { from: 'velho.js', to: 'novo.js' })]]);
  a.fecha();
  const b = new Sessao();
  const dito = async (alvo) => (await porque(b, alvo));
  let r = await dito('a.js:2');
  assert.deepEqual([r.como, r.edicao.pedido, r.edicao.id], ['lugar', 'troque o valor', a.id]);
  assert.match(r.dito, new RegExp(`id ${a.id}, no pedido:\\n«troque o valor»[\\s\\S]*/resume, e escolha .*crie o arquivo`));
  assert.equal((await dito('a.js:1')).edicao.pedido, 'crie o arquivo');
  assert.equal((await dito('a.js:5')).edicao.pedido, 'some a função g');
  assert.equal((await dito('a.js:6')).edicao.pedido, 'some a função g'); // "}" repetida, mas as linhas que ele pôs estão juntas ali
  assert.equal((await dito('novo.js:1')).edicao.pedido, 'renomeie');
  assert.equal((await dito('novo.js:2')).como, 'nada');
  // O trecho mudou em volta: a linha única ainda se acha, a repetida não.
  poe('a.js', tem('a.js').replace('function g() {', 'function g(x) {'));
  r = await dito('a.js:5');
  assert.deepEqual([r.como, r.edicao.pedido], ['texto', 'some a função g']);
  r = await dito('a.js:6');
  assert.equal(r.como, 'duvida');
  assert.match(r.dito, /Não dá para ter certeza[\s\S]*some a função g[\s\S]*crie o arquivo/);
  assert.match((await dito('a.js:4')).dito, /Não dá para saber por aqui/);
});

test('/why: o agente de um time, o que a compactação tirou, segredo e conversa de outro projeto', async () => {
  const diz = (role, content) => linha({ type: 'message', role, content });
  fs.mkdirSync(sessoes, { recursive: true });
  poe('t.js', 'do agente\ndo compacto\nde fora\nnegado\n'); poe('.env', 'CHAVE=segredo-muito-secreto-123456\n'); poe('k.js', 'k = "segredo-muito-secreto-123456";\n');
  const id = '2026-01-02T03-04-05-000Z-abcdef12';
  poe(path.join(sessoes, `${id}.antes-1.md`), '## USER\npedido antigo\n\n## CALL edit_file c1\n{"path":"t.js","old_text":"x","new_text":"do compacto"}\n\n## OUTPUT c1\nt.js: 1 replacement(s).');
  poe(path.join(sessoes, `${id}.jsonl`), linha({ cwd: process.cwd(), registro: { pedidos: ['pedido antigo'], vezes: 1 } })
    + diz('user', 'divida o trabalho') + chama('c2', 'spawn_agents', { agents: [{ name: 'Ana', task: 'faça t.js' }] }, 'ok') + diz('user', 'outro pedido')
    + chama('c3', 'edit_file', { path: 't.js', old_text: 'x', new_text: 'negado' }, 'The user denied this action.')
    + chama('c4', 'edit_file', { path: 'k.js', old_text: 'x', new_text: 'k = "<SECRET:CHAVE>";' }, 'k.js: 1 replacement(s).'));
  poe(path.join(sessoes, `${id}.agente-1.jsonl`), linha({ cwd: process.cwd() }) + diz('user', 'faça t.js\n\nYour files: t.js') + chama('d1', 'edit_file', { path: 't.js', old_text: 'x', new_text: 'do agente' }, 't.js: 1 replacement(s).'));
  poe(path.join(sessoes, '2026-02-02T03-04-05-000Z-abcdef13.jsonl'), linha({ cwd: path.join(raiz, 'outro') }) + diz('user', 'x') + chama('e1', 'edit_file', { path: path.resolve('t.js'), old_text: 'x', new_text: 'de fora' }, 'ok'));
  const { cofre } = await import('../src/ferramentas/cofre.mjs');
  cofre.atualiza({ anda: true });
  const s = new Sessao();
  assert.match((await porque(s, 't.js:1')).dito, /conversa de 2026-01-02 03:04 \(UTC\), id .*, pelo agente Ana, no pedido:\n«divida o trabalho»/);
  assert.match((await porque(s, 't.js:2')).dito, /«pedido antigo»/);
  assert.equal((await porque(s, 't.js:3')).como, 'nada');
  assert.equal((await porque(s, 't.js:4')).como, 'nada');
  assert.equal((await porque(s, 'k.js:1')).edicao?.pedido, 'outro pedido');
});

test('/why: o que veio de outro agente pelo hub é dele, e não do último pedido da pessoa, também depois de compactar', async () => {
  const { recado } = await import('../src/hub/ligacao.mjs');
  poe('h.js', 'pelo hub\n'); poe('p.js', 'por programa\n');
  const id = '2026-03-02T03-04-05-000Z-abcdef14';
  poe(path.join(sessoes, `${id}.antes-1.md`), `## USER\nmeu pedido\n\n## CALL run_program p1\n1\n\n## OUTPUT p1\nok\n[calls: 1 edit_file]\n[files changed: p.js (edited)]\n\n## OTHER AGENT\n${recado('B', 'agora h.js')}\n\n## CALL edit_file h1\n{"path":"h.js","old_text":"x","new_text":"pelo hub"}\n\n## OUTPUT h1\nh.js: 1 replacement(s).`);
  poe(path.join(sessoes, `${id}.jsonl`), linha({ cwd: process.cwd(), registro: { pedidos: ['meu pedido'], vezes: 1 } }));
  const s = new Sessao();
  assert.match((await porque(s, 'h.js:1')).dito, /no pedido:\n«B: agora h\.js»/);
  assert.match((await porque(s, 'p.js:1')).dito, /Um programa do agente também mexeu neste arquivo[\s\S]*«meu pedido»/);
});

test('/why: a conversa de outra conta abre pela conta dela, e nunca na que está em uso', async () => {
  fs.mkdirSync(sessoes, { recursive: true });
  poe('t.js', 'da outra conta\n');
  const id = '2026-01-03T03-04-05-000Z-abcdef14';
  poe(path.join(sessoes, `${id}.jsonl`), linha({ cwd: process.cwd(), conta: 'aaaa1111' }) + linha({ type: 'message', role: 'user', content: 'pedido do trabalho' }) + chama('w1', 'edit_file', { path: 't.js', old_text: 'x', new_text: 'da outra conta' }, 't.js: 1 replacement(s).'));
  const t = tela(new Sessao());
  const abertas = [];
  t.contasNaTela.retoma = async (x) => { abertas.push([x.id, x.conta]); };
  t.retoma = () => assert.fail('abriria com a conta em uso');
  await t.comando('/why t.js:1');
  await t.menu.escolhe(t.menu.itens[1]);
  assert.deepEqual(abertas, [[id, 'aaaa1111']]);
});

test('/why: reescrita inteira, programa e arquivo apagado antes', () => {
  const e = (x) => ({ arquivo: path.resolve('a.js'), id: 's', ...x });
  const bloco = (texto) => [{ texto, novas: texto.split('\n') }];
  const acha = (edicoes, conteudo, k = 0) => { const r = procura(edicoes, 'a.js', conteudo, k); return [r.como, r.edicao?.pedido, r.opacas.length]; };
  assert.deepEqual(acha([e({ tipo: 'inteiro', texto: 'a\nb', pedido: 'reescreve' })], 'a\nb\n'), ['inteiro', 'reescreve', 0]);
  assert.deepEqual(acha([e({ tipo: 'inteiro', texto: 'a\nb', pedido: 'reescreve' }), e({ tipo: 'edita', blocos: bloco('a'), pedido: 'antes' })], 'a\nb\n'), ['lugar', 'antes', 0]);
  assert.deepEqual(acha([e({ tipo: 'opaco', pedido: 'p' }), e({ tipo: 'apaga' }), e({ tipo: 'edita', blocos: bloco('a'), pedido: 'antes' })], 'a\n'), ['nada', undefined, 1]);
  assert.deepEqual(acha([e({ tipo: 'edita', blocos: bloco('z'), pedido: 'p' })], 'a\n'), ['nada', undefined, 0]);
});

test('/why com Git: o commit complementa', async () => {
  const git = (...a) => execFileSync('git', ['-c', 'user.name=Ana', '-c', 'user.email=a@a', '-c', 'core.autocrlf=false', ...a], { stdio: 'pipe' });
  git('init', '-q'); poe('a.js', 'um\n'); git('add', '.'); git('commit', '-qm', 'começo de tudo');
  poe('a.js', 'um\nsolta\n');
  const s = new Sessao();
  assert.match((await porque(s, 'a.js:1')).dito, /Não dá para saber[\s\S]*Git: commit [0-9a-f]{10}, de Ana em .*: começo de tudo$/);
  assert.match((await porque(s, 'a.js:2')).dito, /ainda não está em nenhum commit/);
  const t = tela(s);
  await t.comando('/why a.js'); assert.match(t.blocos.at(-1).texto, /Diga o arquivo e a linha/);
  await t.comando('/why a.js:1'); assert.match(t.blocos.at(-1).texto, /começo de tudo/);
});
