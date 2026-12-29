// Idiomas: todo texto da tela tem tradução, com as mesmas lacunas, e os comandos de barra são os mesmos em qualquer um.
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { afterEach, test } from 'node:test';
import { IDIOMAS, detecta, idioma, idiomaDe, mil, porIdioma, tr, usaIdioma } from '../src/idioma.mjs';
import { COMANDOS, TECLAS, canonico, palavra } from '../src/tela/comandos.mjs';
import { tempo } from '../src/tela/blocos.mjs';
import { ETIQUETA } from '../src/ferramentas/colar.mjs';
import { chaves } from './chaves.mjs';

const raiz = path.dirname(import.meta.dirname);
const dicionario = (id) => JSON.parse(fs.readFileSync(path.join(raiz, 'src/idiomas', `${id}.json`), 'utf8'));
const lacunas = (s) => [...s.matchAll(/\{\d+\}/g)].map(String).sort();
afterEach(() => usaIdioma('pt'));

test('cada idioma traduz todos os textos do código, sem sobra e com as mesmas lacunas', () => {
  const codigo = chaves(raiz);
  assert.ok(codigo.size > 800);
  for (const id of Object.keys(IDIOMAS).filter((x) => x !== 'pt')) {
    const d = dicionario(id);
    assert.deepEqual([...codigo].filter(([k]) => !d[k]).map(([k, onde]) => `${onde[0]}: ${k}`), [], `falta traduzir para ${id}`);
    assert.deepEqual(Object.keys(d).filter((k) => !codigo.has(k)), [], `${id} traduz o que o código não usa mais`);
    for (const [k, v] of Object.entries(d)) {
      assert.deepEqual(lacunas(v), lacunas(k), `${id}: ${k}`);
      assert.deepEqual([v.match(/^\s*/)[0], v.match(/\s*$/)[0]], [k.match(/^\s*/)[0], k.match(/\s*$/)[0]], `espaços em ${id}: ${k}`);
      // O nome de um comando não se traduz.
      assert.deepEqual([...v.matchAll(/(?<![\w./])\/[a-z]{3,}/g)].map(String).sort(), [...k.matchAll(/(?<![\w./])\/[a-z]{3,}/g)].map(String).sort().map((c) => (id !== 'pt' && c === '/nome' ? { en: '/name', es: '/nombre' }[id] : c)), `comandos em ${id}: ${k}`);
    }
  }
});

test('trocar de idioma vale na hora, inclusive no que já foi mostrado e nas tabelas', () => {
  const frase = (n) => tr`Copiado: ${n} linhas`;
  const tabela = porIdioma(() => [tr`Pular`]);
  assert.deepEqual([frase(3), tabela()[0], mil(872_000), mil(1_500_000), tempo(2500)], ['Copiado: 3 linhas', 'Pular', '872 mil', '1,5 mi', '2,5s']);
  usaIdioma('en');
  assert.deepEqual([frase(3), tabela()[0], mil(872_000), mil(1_500_000), tempo(2500)], ['Copied: 3 lines', 'Skip', '872k', '1.5M', '2.5s']);
  assert.equal(tabela(), tabela()); // não remonta à toa
  usaIdioma('es');
  assert.deepEqual([frase(3), tabela()[0]], ['Copiado: 3 líneas', 'Omitir']);
  assert.equal(usaIdioma('xx'), 'es'); // o que não existe não muda nada
  assert.equal(usaIdioma('__proto__'), 'es');
  assert.equal(tr`isto não está no dicionário ${1}`, 'isto não está no dicionário 1');
});

test('detecta o idioma: variáveis do sistema primeiro, depois o Intl; o que não temos vira inglês', () => {
  assert.equal(detecta({ LANG: 'pt_BR.UTF-8' }, 'en-US'), 'pt');
  assert.equal(detecta({ LC_ALL: 'es_MX.UTF-8', LANG: 'pt_BR.UTF-8' }, 'en-US'), 'es');
  assert.equal(detecta({ LANG: 'C.UTF-8' }, 'pt-BR'), 'pt');
  assert.equal(detecta({}, 'es-419'), 'es');
  assert.equal(detecta({ LANG: 'de_DE.UTF-8' }, 'pt-BR'), 'en');
  assert.deepEqual(['EN', 'pt-PT', 'ja', undefined].map(idiomaDe), ['en', 'pt', 'en', 'en']);
  assert.equal(idioma(), 'pt');
});

test('comandos: em inglês em todo idioma; os antigos em português e os apelidos ainda abrem', () => {
  const nomes = COMANDOS().map(([c]) => c);
  assert.equal(new Set(nomes).size, nomes.length);
  for (const id of Object.keys(IDIOMAS)) {
    usaIdioma(id);
    assert.deepEqual(COMANDOS().map(([c]) => c), nomes);
    for (const citado of TECLAS().match(/`\/[a-z]+/g)) assert.ok([...nomes, '/nome', '/name', '/nombre'].includes(citado.slice(1)), citado);
  }
  for (const [de, para] of Object.entries({ '/desfazer': '/undo', '/compactar': '/compact', '/modelo': '/model', '/objetivo': '/goal', '/time': '/team', '/tela': '/window', '/sair': '/exit', '/clear': '/new', '/undo': '/undo', '/minha-skill': '/minha-skill' })) assert.equal(canonico(de), para);
  for (const velho of ['edicoes', 'desfazer', 'modelo', 'decisoes', 'esforco', 'rapido', 'plano', 'duplo', 'objetivo', 'time', 'memoria', 'aprendido', 'aprender', 'compactar', 'contexto', 'revisar', 'iniciar', 'imagem', 'ver', 'tela', 'novo', 'retomar', 'copiar', 'exportar', 'sugestoes', 'tema', 'painel', 'imagens', 'ajuda', 'sair', 'tarefas']) assert.ok(nomes.includes(canonico(`/${velho}`)), velho);
  assert.equal(canonico('/ver', (n) => n === 'ver'), '/ver'); // uma skill com esse nome vale mais que o apelido
  assert.equal(canonico('/constructor'), '/constructor');
  assert.deepEqual(['desligar', 'esquecer estilo de commit', 'off $x', 'claro', ''].map(palavra), ['off', 'forget estilo de commit', 'off $x', 'light', '']);
});

test('etiquetas coladas valem em qualquer idioma: a conversa pode ser retomada em outro', () => {
  for (const id of Object.keys(IDIOMAS)) {
    usaIdioma(id);
    for (const e of [tr`[Imagem ${2}]`, tr`[Texto ${3} · ${80} linhas]`]) assert.equal(e.match(ETIQUETA)?.[0], e);
  }
});
