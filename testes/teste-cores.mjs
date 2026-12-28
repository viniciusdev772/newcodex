// Cores de sintaxe: o texto nunca muda, a cor certa cai no lugar certo, e nada trava com código pela metade.
import assert from 'node:assert/strict';
import { test } from 'node:test';
import fs from 'node:fs';
import { linguaDe, realca, realcaDiff } from '../src/tela/cores.mjs';
import { monta } from '../src/tela/blocos.mjs';
import { COR, fatiaLinha, larguraLinha, markdown, tema } from '../src/tela/texto.mjs';

const texto = (l) => l.map(([t]) => t).join('');
const corDe = (linhas, trecho) => linhas.flat().find(([t]) => t.trim() === trecho)?.[1];

test('linguagem pelo caminho ou pela cerca; o que não é código fica sem', () => {
  const casos = { 'src/a.tsx': 'tsx', 'C:\\x\\B.CS': 'cs', Dockerfile: 'dockerfile', 'a/CMakeLists.txt': 'cmake', 'p.shader': 'cpp', 'cena.unity': 'yaml', 'App.vue': 'xml', python: 'python', 'x.jl': 'julia', '.env': 'ini' };
  for (const [nome, l] of Object.entries(casos)) assert.equal(linguaDe(nome), l, nome);
  for (const nome of ['', undefined, 'notas.txt', 'LICENSE', 'x.desconhecida', 'constructor', '__proto__', 'saida.log']) assert.equal(linguaDe(nome), null, String(nome));
});

test('o texto volta idêntico, linha por linha, em arquivos de verdade e cortados em qualquer ponto', () => {
  for (const [arq, l] of [['../src/tela/tui.mjs', 'js'], ['../README.md', 'markdown'], ['../package.json', 'json']]) {
    const t = fs.readFileSync(new URL(arq, import.meta.url), 'utf8').replaceAll('\r', '');
    for (const parte of [t, t.slice(0, 7001), t.slice(333, 4444)]) assert.deepEqual(realca(parte, l).map(texto), parte.split('\n'), arq);
  }
  const chato = '<a b="1">&amp; & \'x\' "y" &lt;</a>\n\n';
  assert.deepEqual(realca(chato, 'html').map(texto), chato.split('\n'));
  assert.equal(realca('x', null), null);
  assert.equal(realca('x'.repeat(300_001), 'js'), null);
});

test('cores: comentário de várias linhas, e a troca de tema não reaproveita a cor velha', () => {
  const c = 'const n = 42; /* um\ndois */ function soma() { return "oi"; }';
  const l = realca(c, 'js');
  assert.deepEqual([corDe(l, 'const'), corDe(l, '42'), corDe(l, 'dois */'), corDe(l, 'soma'), corDe(l, '"oi"')], [COR.palavra, COR.numero, COR.comentario, COR.funcao, COR.texto]);
  assert.equal(realca(c, 'js'), l); // guardado
  tema(true);
  assert.notEqual(corDe(realca(c, 'js'), 'const'), corDe(l, 'const'));
  tema(false);
});

test('diff: cada lado é lido por inteiro, e o trecho seguinte começa do zero', () => {
  const linhas = [[' ', '/* abre'], ['-', 'velho = 1'], ['+', 'novo = 2'], [' ', 'fecha */ let a = 1'], ['@', 'função'], ['+', 'let b = 2']].map(([tipo, t]) => ({ tipo, texto: t }));
  const r = realcaDiff(linhas, 'js');
  assert.equal(r[1][0][1], COR.comentario);
  assert.equal(r[2][0][1], COR.comentario);
  assert.equal(r[4], null);
  assert.equal(corDe([r[5]], 'let'), COR.palavra);
  assert.deepEqual(realcaDiff(linhas, null), Array(6).fill(null));
});

test('quebra de linha colorida respeita a largura e não perde nada', () => {
  const linha = [['const ', 'a'], ['日本語', 'b'], [' = "palavra comprida";', 'c'], ['', 'd'], ['fim', 'e']];
  for (let w = 1; w < 40; w++) {
    const r = fatiaLinha(linha, w);
    assert.equal(r.map(texto).join(''), texto(linha));
    if (w > 1) for (const l of r) assert.ok(larguraLinha(l) <= w);
  }
  assert.deepEqual(fatiaLinha([], 5), [[]]);
});

test('markdown: cerca com linguagem, aberta, com til, com cerca dentro, e a comprida que ainda chega', () => {
  const l = markdown('veja:\n```js\nconst a = 1;\n```\nfim `x`\n~~~md\n```\nconst\n```\n~~~\n```py\ndef f():', 60);
  assert.deepEqual(l.map(texto), ['veja:', '│ const a = 1;', 'fim x', '│ ```', '│ const', '│ ```', '', '│ def f():']);
  assert.equal(corDe([l[1]], 'const'), COR.palavra);
  assert.equal(corDe([l.at(-1)], 'def'), COR.palavra); // aberta, mas curta: já tem cor
  const longa = `\`\`\`js\n${'const a = 1;\n'.repeat(1200)}`;
  assert.equal(corDe(markdown(longa, 60), 'const'), undefined);
  assert.equal(corDe(markdown(`${longa}\`\`\``, 60), 'const'), COR.palavra);
});

test('blocos: arquivo escrito, rascunho, edição e patch de vários arquivos', () => {
  const b = (campos) => ({ tipo: 'acao', estado: 'ok', saida: '', corpo: [], edita: true, versao: 0, ...campos });
  const novo = monta(b({ nome: 'write_file', texto: 'Escrever a.js', corpo: ['+ const a = 1;', '+ // nota'], saida: 'a.js created.' }), 80, true, 0);
  assert.deepEqual([corDe(novo, 'const'), corDe(novo, '// nota')], [COR.palavra, COR.comentario]);
  const vivo = monta(b({ nome: 'write_file', texto: 'x', estado: 'rodando', rascunho: '{"path":"a.py","content":"def f():\\n  retur' }), 80, true, 0);
  assert.equal(corDe(vivo, 'def'), COR.palavra);
  const patch = ['*** Begin Patch', '*** Update File: a.py', '@@ def f', ' import os', '-x = 1', '+x = None', '*** Add File: b.css', '+a { color: red }', '*** End Patch'];
  const p = monta(b({ nome: 'apply_patch', texto: 'Editar a.py, b.css', corpo: patch }), 80, true, 0);
  assert.deepEqual(p.map(texto).slice(1).map((t) => t.trim()), ['▸ altera a.py', '⋯ def f', 'import os', '− x = 1', '+ x = None', '▸ cria b.css', '+ a { color: red }']);
  assert.deepEqual([corDe(p, 'import'), corDe(p, 'None'), corDe(p, 'color')], [COR.palavra, COR.palavra, COR.campo]);
  assert.equal(p.find((l) => texto(l).includes('None')).fundo, COR.mais);
  const programa = b({ nome: 'run_program', texto: 'Programa', edita: false, corpo: ['const a = 1;', '- a; // nota'], saida: 'let a' });
  for (const p of [programa, { ...programa, estado: 'rodando', rascunho: '{"code":"const a = 1;\\n- a; // nota' }, { ...programa, estado: 'rodando', rascunho: 'const a = 1;\n- a; // nota' }]) {
    const l = monta(p, 80, true, 0);
    assert.deepEqual([corDe(l, 'const'), corDe(l, '// nota'), l.some((x) => x.fundo)], [COR.palavra, COR.comentario, false]);
    assert.equal(corDe(l, 'let a'), p === programa ? COR.fraco : undefined); // o que ele imprimiu não é código
  }
  const edit = monta(b({ nome: 'edit_file', texto: 'Editar x.desconhecida', corpo: ['- velho', '+ novo'] }), 80, true, 0);
  assert.deepEqual(edit.slice(1).map(texto), ['− velho', '+ novo']);
  const lido = monta(b({ nome: 'read_file', edita: false, texto: 'Ler a.js (linha 5)', saida: 'let a = 1\n[lines 5-5 of 9]' }), 80, true, 0);
  assert.equal(corDe(lido, 'let'), COR.palavra);
});
