// A estrutura do código: o leitor de várias linguagens, a função repetida, o que mudou para quem usa e o mapa da mudança.
import assert from 'node:assert/strict';
import { after, beforeEach, test } from 'node:test';
import { stripVTControlCharacters } from 'node:util';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';

const raiz = fs.realpathSync.native(fs.mkdtempSync(path.join(os.tmpdir(), 'newcodex-e-')));
process.env.USERPROFILE = process.env.HOME = path.join(raiz, 'casa');
const daqui = process.cwd();
after(() => { process.chdir(daqui); fs.rmSync(raiz, { recursive: true, force: true, maxRetries: 10, retryDelay: 300 }); });
globalThis.WebSocket = undefined;
const { PASTA, gravaJson } = await import('../src/provedores/auth.mjs');
const { Sessao } = await import('../src/agente/agente.mjs');
const { Fotos } = await import('../src/ferramentas/fotos.mjs');
const { VariasFotos } = await import('../src/ferramentas/varias-fotos.mjs');
const { digere, le, parecidos } = await import('../src/estrutura/estrutura.mjs');
const { separa } = await import('../src/estrutura/tokens.mjs');
const { ESTRUTURA, indiceDe } = await import('../src/estrutura/indice.mjs');
const repetido = await import('../src/estrutura/repetido.mjs');
const interfaces = await import('../src/estrutura/interface.mjs');
const { mapa } = await import('../src/estrutura/mapa.mjs');
const { doFim } = await import('../src/estrutura/fim.mjs');
const { desenhaMapa } = await import('../src/tela/mapa-tela.mjs');
const { larguraLinha } = await import('../src/tela/texto.mjs');
const { Tela } = await import('../src/tela/tela.mjs');
const { Tui } = await import('../src/tela/tui.mjs');
assert.ok(PASTA.startsWith(raiz), 'o teste não pode tocar no login real');

let n = 0;
beforeEach(() => {
  const pasta = path.join(raiz, `p${n++}`);
  fs.mkdirSync(pasta);
  process.chdir(pasta);
  gravaJson(path.join(PASTA, 'auth.json'), { client_id: 'c', access_token: 'a', refresh_token: 'r', expira: Date.now() + 3.6e6 });
});
const poe = (arquivos) => { for (const [p, t] of Object.entries(arquivos)) { if (t === null) { fs.rmSync(p); continue; } fs.mkdirSync(path.dirname(p), { recursive: true }); fs.writeFileSync(p, t); } };
/** Duas fotos do projeto: como era, e depois destas mudanças. */
async function fotosDe(era, muda) {
  const f = new VariasFotos(new Fotos(path.join(raiz, `fotos${n}-${Math.random()}`), ['node_modules', 'dist']), () => { throw new Error('sem outras pastas'); });
  poe(era);
  const antes = await f.tira();
  poe(muda);
  return [f, antes, await f.tira()];
}
const funcoes = (p, t) => le(p, t)?.funcoes.map((f) => `${f.dono ? `${f.dono}.` : ''}${f.nome}(${f.params.map((x) => x.nome + (x.padrao === undefined ? '' : `=${x.padrao}`)).join(',')}) ${f.linha}-${f.ate}`);

// ---------- o leitor ----------

test('JavaScript e TypeScript: funções de todos os jeitos, com linha e parâmetros, também com CRLF', () => {
  const codigo = `import { a } from './a.js';
export function soma(x, y = 2, ...resto) {
  return x / y; // { não conta
}
export const dobra = (x) => x * 2;
const lista = async (a, { b, c }) => { await a; };
class Loja extends Base {
  #cofre = 1;
  static abre(chave) { if (chave) { return \`\${chave}{\`; } }
  get total() { return this.itens.length; }
}
module.exports.velha = function (z) { return /[}"']/.test(z); };
`;
  const quer = ['soma(x,y=2,resto) 2-4', 'dobra(x) 5-5', 'lista(a,{}) 6-6', 'Loja.abre(chave) 9-9', 'Loja.total() 10-10', 'velha(z) 12-12'];
  assert.deepEqual(funcoes('a.js', codigo), quer);
  assert.deepEqual(funcoes('a.js', codigo.replaceAll('\n', '\r\n')), quer);
  assert.deepEqual([...le('a.js', codigo).exporta.keys()], ['soma', 'dobra', 'velha']);
  assert.deepEqual(funcoes('a.ts', 'export function le<T>(a: Map<string, T>, b?: number): { x: T } { return { x: a }; }\nconst f = (x: string): Promise<void> => { y(); };'), ['le(a,b) 1-1', 'f(x) 2-2']);
  assert.deepEqual(funcoes('a.tsx', "const Aviso = ({ texto }) => <p>Don't {texto} // http://x</p>;\nfunction b() { return 1; }"), ['Aviso({}) 1-1', 'b() 2-2']);
});

test('TypeScript: com o tipo escrito por extenso, o nome é o da variável, e não o do tipo', () => {
  const nomes = (t) => le('a.tsx', t).funcoes.map((f) => f.nome);
  assert.deepEqual(nomes('export const App: React.FC = () => 1;\nconst B: typeof C = (a) => a;\nlet x: T, y = () => 2;\na.b = (k) => k;\nconst D: Foo = () => 3;\n'), ['App', 'B', 'y', 'b', 'D']);
});

test('as outras linguagens: Python, Go, Java, C#, PHP, Ruby, Rust e C++', () => {
  assert.deepEqual(funcoes('a.py', 'class A:\n    async def le(self, x: int = 1, *a, **k) -> str:\n        """doc: { ("""\n        return f"{x}"\n\ndef solta(a,\n          b=None):\n    return a\n'), ['A.le(self,x=1,a,k) 2-4', 'solta(a,b=None) 6-8']);
  assert.deepEqual(funcoes('a.go', 'package x\n\nfunc (s *Loja) Abre(a, b int) (int, error) {\n\treturn `}`, nil\n}\n'), ['Loja.Abre(a,b) 3-5']);
  assert.deepEqual(funcoes('A.java', 'class A {\n  @Override public Map<String, Integer> le(Map<String, Integer> m, int n) throws X {\n    if (n > 1) { return m; }\n    return null;\n  }\n}'), ['A.le(m,n) 2-5']);
  assert.deepEqual(funcoes('A.cs', 'namespace N;\nclass A {\n  public string Nome(int x) => $"{x}}}";\n  void B(string s = "a") { var v = @"c:\\"; }\n}').map((f) => f.split(' ')[0]), ['A.Nome(x)', 'A.B(s="a")']);
  assert.deepEqual(funcoes('a.php', '<h1>}</h1>\n<?php\nclass A { private function le($x, $y = 1) { return "{$x["a"]}"; } }\n?>'), ['A.le(x,y=1) 3-3']);
  assert.deepEqual(funcoes('a.rb', "class A\n  def le(x, y = 1)\n    return if x.empty?\n    <<~FIM\n      end {\n    FIM\n  rescue\n    %w[a b]\n  end\n  def curta; end\nend\n"), ['A.le(x,y=1) 2-9']);
  assert.deepEqual(funcoes('a.rs', "impl<T> Loja<T> {\n    pub fn le<'a>(&self, x: &'a str) -> char { '{' }\n}\n"), ['Loja.le(self,x) 2-2']);
  assert.deepEqual(funcoes('a.cpp', '#ifdef A\nint f(int a) {\n#else\nint f(long a) {\n#endif\n  return a;\n}\nLoja::Loja(int x) : a(x), b{1} { c(); }\n').map((f) => f.split(' ')[0]), ['f(a)', 'Loja.Loja(x)']);
});

test('o que não fecha, o que é gerado e o que não é código não é lido', () => {
  for (const [p, t] of [['a.js', 'function a() { return 1;'], ['a.js', 'a)'], ['a.go', 'func a() { x := "sem fim\n }'], ['a.js', '/* @generated */ function a() {}'], ['a.go', '// Code generated by x. DO NOT EDIT.\npackage a'], ['a.min.js', 'function a(){}'], ['a.md', '# a'], ['a.js', `var a = [${'1,'.repeat(3000)}]`]]) assert.equal(le(p, t), null, t.slice(0, 40));
  assert.equal(separa('a = "x', 'py'), null);
});

const corpo = (t, p = 'a.js') => { const e = le(p, t); return digere(e.leitor, e.funcoes[0]); };
test('a comparação ignora nomes locais, aspas e formato, e não ignora textos, números nem nomes de fora', () => {
  const a = corpo("function data(d) { const m = d.getMonth() + 1; return `${m}` + pad(m, '0'); }");
  assert.equal(corpo('const formata = (quando) => {\n  const mes = quando.getMonth() + 1 // mês\n  return `${mes}` + pad(mes, "0",)\n}').hash, a.hash);
  for (const outra of ["function data(d) { const m = d.getYear() + 1; return `${m}` + pad(m, '0'); }", "function data(d) { const m = d.getMonth() + 2; return `${m}` + pad(m, '0'); }", "function data(d) { const m = d.getMonth() + 1; return `${m}` + pad(m, '1'); }", "function data(d) { const m = d.getMonth() + 1; return `${m}` + pad(d, '0'); }"]) assert.notEqual(corpo(outra).hash, a.hash, outra);
  assert.equal(corpo('def a(x):\n    """doc"""\n    y = x.b(1)\n    return y\n', 'a.py').hash, corpo('def c(z):\n    k = z.b(1)\n    return k\n', 'a.py').hash);
  assert.equal(parecidos([1, 2, 3], [1, 2, 3]), 1);
  assert.equal(parecidos([1, 2], [3, 4]), 0);
});

// ---------- repetida ----------

const FORMATA = "export function formatDate(d) {\n  const [y, m, day] = [d.getFullYear(), d.getMonth() + 1, d.getDate()];\n  return `${y}-${String(m).padStart(2, '0')}-${String(day).padStart(2, '0')}`;\n}\n";
const COPIA = "\nconst emTexto = (quando) => {\n  const [y, m, day] = [quando.getFullYear(), quando.getMonth() + 1, quando.getDate()];\n  return `${y}-${String(m).padStart(2, '0')}-${String(day).padStart(2, '0')}`;\n};\n";

test('função nova que repete outra: diz onde está, mesmo com outro nome, e o pedido leva só fatos', async () => {
  const [f, a, b] = await fotosDe({ 'src/utils.js': `// datas\n\n${FORMATA}`, 'src/a.js': 'export const x = 1;\n' }, { 'src/a.js': `export const x = 1;\n${COPIA}` });
  const r = await repetido.repetidas(f, a, b);
  assert.deepEqual(r, [{ nome: 'emTexto', path: 'src/a.js', linha: 3, de: { nome: 'formatDate', path: 'src/utils.js', linha: 3 }, igual: true }]);
  assert.equal(repetido.conta(r[0]), 'emTexto, em src/a.js:3, repete formatDate, que já existia em src/utils.js:3');
  assert.match(repetido.pedido(r), /emTexto \(src\/a\.js:3\) has the same body as formatDate \(src\/utils\.js:3\)/);
  assert.match(await repetido.linha(f, a, b), /repete formatDate.*\/dedupe/);
});

test('quase igual só entre arquivos diferentes, com o quanto', async () => {
  const longa = (nome, fim) => `export function ${nome}(lista, chave) {\n  const saida = new Map();\n  for (const item of lista) {\n    const k = item[chave];\n    if (!saida.has(k)) saida.set(k, []);\n    saida.get(k).push(item);\n  }\n  const nomes = [...saida.keys()].filter(Boolean).sort();\n  return nomes.map((k) => [k, saida.get(k).length${fim}]);\n}\n`;
  const [f, a, b] = await fotosDe({ 'src/u.js': longa('agrupa', '') }, { 'src/b.js': longa('junta', ' + 1') });
  const [r] = await repetido.repetidas(f, a, b);
  assert.ok(r.igual > 0.9 && r.igual < 1, r.igual);
  assert.match(repetido.conta(r), /é 9\d% igual a agrupa/);
  const [g, c, d] = await fotosDe({ 'src/u.js': longa('agrupa', '') }, { 'src/b.js': null, 'src/u.js': longa('agrupa', '') + longa('irma', ' + 1') });
  assert.deepEqual(await repetido.repetidas(g, c, d), []);
});

test('mover, renomear, extrair, repetir em teste ou no que é curto não é repetir', async () => {
  const vazio = async (era, muda) => { const pasta = path.join(raiz, `p${n++}`); fs.mkdirSync(pasta); process.chdir(pasta); const [f, a, b] = await fotosDe(era, muda); assert.deepEqual(await repetido.repetidas(f, a, b), [], JSON.stringify(Object.keys(muda))); };
  await vazio({ 'src/v.js': FORMATA }, { 'src/v.js': null, 'src/w.js': FORMATA }); // arquivo renomeado
  await vazio({ 'src/k.js': `${FORMATA}export const k = 1;\n` }, { 'src/k.js': 'export const k = 1;\n', 'src/j.js': FORMATA }); // função movida
  await vazio({ 'src/j.js': FORMATA.replace('formatDate', 'era') }, { 'src/j.js': `${FORMATA.replace('formatDate', 'nova')}export function era(d) { return nova(d); }\n` }); // o corpo saiu para outra
  await vazio({ 'testes/x.test.js': 'const a = 1;\n' }, { 'testes/x.test.js': `const a = 1;\n${COPIA}` });
  await vazio({ 'src/c.js': 'export const id = (x) => x.id;\n' }, { 'src/d.js': 'export const id = (x) => x.id;\n' });
  await vazio({ 'dist/z.js': FORMATA.replace("'0'", "'9'") }, { 'src/z.js': FORMATA.replace("'0'", "'9'") }); // saída de build
});

test('o índice guarda o que leu, para no prazo e continua dali; o que foi guardado por outra versão não vale', async () => {
  const muitos = Object.fromEntries(Array.from({ length: 30 }, (_, i) => [`src/m${i}.js`, `export const x${i} = ${i};\n`]));
  const [f, a, b] = await fotosDe({ ...muitos, 'src/utils.js': FORMATA }, { 'src/a.js': COPIA });
  assert.equal(await repetido.repetidas(f, a, b, { prazo: -1 }), null); // sem tempo: nada a dizer, em vez de "não há"
  let lidos = 0;
  const espia = { git: f.git, mudancas: (...x) => f.mudancas(...x), blobs: (...x) => f.blobs(...x), arvore: (x) => f.arvore(x), textos: (i) => { lidos += i.length; return f.textos(i); } };
  assert.equal((await repetido.repetidas(espia, a, b)).length, 1);
  assert.equal(lidos, 31);
  assert.equal((await repetido.repetidas(espia, a, b)).length, 1);
  assert.equal(lidos, 31, 'o que não mudou não é lido de novo');
  const arquivo = indiceDe(f.git.cwd).arquivo;
  assert.ok(arquivo.startsWith(ESTRUTURA) && fs.readFileSync(arquivo, 'utf8').startsWith('newcodex 2\n'));
});

// ---------- para quem usa ----------

const ditos = async (era, muda, dentro = false) => { const [f, a, b] = await fotosDe(era, muda); return (await interfaces.mudancas(f, a, b)).filter((s) => dentro || !s.dentro).map(interfaces.frase); };

test('opções e comandos: parseArgs, commander, yargs, argparse, click e cobra, com o padrão que mudou', async () => {
  const node = (o) => `import { parseArgs } from 'node:util';\nconst options = { ${o} };\nparseArgs({ options });\n`;
  assert.deepEqual(await ditos({ 'a.mjs': node("auto: { type: 'boolean', default: false }, velha: { type: 'string' }") }, { 'a.mjs': node("auto: { type: 'boolean', default: true }, all: { type: 'boolean' }") }), ['padrão de --auto: false → true', '+opção --all', '−opção --velha']);
  const comm = (o) => `const { program } = require('commander');\nprogram.command('lista <x>')${o};\n`;
  assert.deepEqual(await ditos({ 'b.js': comm(".option('-p, --porta <n>', 'a porta', '80')") }, { 'b.js': comm(".option('-p, --porta <n>', 'a porta', '81').option('--tudo', 'x', false)") }), ["padrão de --porta: '80' → '81'", '+opção --tudo']);
  assert.deepEqual(await ditos({ 'c.js': "import yargs from 'yargs';\nyargs().parse();\n" }, { 'c.js': "import yargs from 'yargs';\nyargs().command('sobe [p]', 'x').option('v', { default: 1 }).parse();\n" }), ['+opção --v', '+comando sobe']);
  assert.deepEqual(await ditos({ 'd.py': 'import argparse\np = argparse.ArgumentParser()\np.add_argument("-n", "--nome", default="a")\n' }, { 'd.py': 'import argparse\np = argparse.ArgumentParser()\np.add_argument("-n", "--nome", default="b")\np.add_argument("alvo")\n' }), ['padrão de --nome: "a" → "b"', '+opção <alvo>']);
  assert.deepEqual(await ditos({ 'e.py': 'import click\n@click.command()\n@click.option("--a")\ndef manda_tudo(a):\n    pass\n' }, { 'e.py': 'import click\n@click.command()\ndef manda_tudo():\n    pass\n' }), ['−opção --a']);
  const cobra = (o) => `package cmd\nimport "github.com/spf13/cobra"\nvar c = &cobra.Command{Use: "sobe [x]"}\nfunc init() {\n\tc.Flags().StringVarP(&v, "saida", "s", ${o}, "x")\n}\n`;
  assert.deepEqual(await ditos({ 'f.go': cobra('"a"') }, { 'f.go': cobra('"b"') }), ['padrão de --saida: "a" → "b"']);
});

test('rotas e variáveis de ambiente: só com a biblioteca importada, e só se ninguém mais as usa', async () => {
  const app = (r) => `import express from 'express';\nconst app = express();\n${r}\naxios.get('/fora', x);\n`;
  assert.deepEqual(await ditos({ 'a.js': app("app.get('/x', f);") }, { 'a.js': app("app.post('/x', f);\napp.get('titulo');") }), ['+rota POST /x', '−rota GET /x']);
  assert.deepEqual(await ditos({ 'b.py': 'from fastapi import FastAPI\napp = FastAPI()\n@app.get("/i")\ndef i(): pass\n' }, { 'b.py': 'from fastapi import FastAPI\napp = FastAPI()\n@app.put("/i")\ndef i(): pass\n' }), ['+rota PUT /i', '−rota GET /i']);
  assert.deepEqual(await ditos({ 'c.js': 'go(process.env.UM, process.env.DOIS);\n', 'd.js': 'x(process.env.DOIS);\n' }, { 'c.js': "go(process.env['TRES']);\n" }), ['+variável de ambiente TRES', '−variável de ambiente UM']);
  assert.deepEqual(await ditos({ 'e.js': "client.get('/x', y);\n" }, { 'e.js': "client.post('/x', y);\n" }), []);
  assert.deepEqual(await ditos({ 'g.js': 'go(1);\n' }, { 'g.js': 'const { QUATRO, CINCO: c = 1 } = process.env;\nconst { SEIS } = import.meta.env;\n' }), ['QUATRO', 'CINCO', 'SEIS'].map((n) => `+variável de ambiente ${n}`));
});

test('package.json e funções: o que sai do pacote conta, o que é de dentro fica à parte', async () => {
  const lib = (o) => JSON.stringify({ name: 'l', main: './index.js', bin: { l: 'a.js' }, ...o }, null, 2);
  const era = { 'package.json': lib(), 'index.js': "export { ordena } from './src/o.js';\n", 'src/o.js': 'export function ordena(a, b) { return a; }\nexport function interna(x) { return x; }\n' };
  const muda = { 'package.json': lib({ bin: { l: 'b.js' }, scripts: { x: 'y' } }), 'src/o.js': 'export function ordena(a, b, sentido = 1) { return a; }\nexport function interna(x, y) { return x; }\n' };
  assert.deepEqual(await ditos(era, muda), ['l: a.js → b.js', 'ordena(): novo parâmetro sentido']);
  assert.deepEqual(await ditos(era, muda, true), ['l: a.js → b.js', '+script x', 'ordena(): novo parâmetro sentido', 'interna(): novo parâmetro y']);
  assert.deepEqual(await ditos({ ...era, 'package.json': lib({ private: true }) }, { 'src/o.js': muda['src/o.js'] }), []); // um programa: ninguém importa
  const p = (t) => le('a.js', `function f(${t}) {}`).funcoes[0].params;
  assert.equal(interfaces.parametros(p('a, b'), p('a, c')), 'b virou c');
  assert.equal(interfaces.parametros(p('a, b = 1'), p('b, a')), 'parâmetros em outra ordem; b perdeu o padrão 1');
  assert.equal(interfaces.parametros(p('a, b'), p('a, b')), null);
});

test('a linha do fim só sai quando algo que existia mudou ou há uma opção nova, e nunca derruba o pedido', async () => {
  const [f, a, b] = await fotosDe({ 'a.js': 'x(1);\n' }, { 'a.js': 'x(process.env.NOVA);\n' });
  assert.equal(await interfaces.linha(f, a, b), null);
  const [g, c, d] = await fotosDe({ 'b.js': 'x(process.env.VELHA);\n' }, { 'b.js': 'x(1);\n' });
  assert.equal(await interfaces.linha(g, c, d), 'muda para quem usa: −variável de ambiente VELHA · /api mostra tudo');
  const quebrada = { git: f.git, blobs: async () => { throw new Error('sem foto'); } };
  assert.deepEqual(await doFim(quebrada, a, b, [{ tipo: 'M', path: 'a.js' }]), []);
  assert.deepEqual(await doFim({}, a, b, [{ tipo: 'M', path: 'LEIA.md' }]), []);
});

// ---------- mapa ----------

const semCor = (linhas) => linhas.map((l) => l.map(([t]) => t).join('').trimEnd());
test('o que roda no fim tem prazo: sem tempo, não diz nada; e uma variável de ambiente nova não custa uma busca', async () => {
  const [f, a, b] = await fotosDe({ 'a.js': "import { parseArgs } from 'node:util';\nparseArgs({ options: {} });\n" }, { 'a.js': "import { parseArgs } from 'node:util';\nparseArgs({ options: { all: {} } });\nx(process.env.NOVA);\n" });
  assert.equal(await interfaces.mudancas(f, a, b, { prazo: -1 }), null);
  assert.equal(await repetido.repetidas(f, a, b, { prazo: -1 }), null);
  let buscas = 0;
  const conta = new Proxy(f, { get: (o, k) => (k === 'comPalavra' ? (...x) => { buscas++; return o.comPalavra(...x); } : typeof o[k] === 'function' ? o[k].bind(o) : o[k]) });
  assert.equal((await interfaces.mudancas(conta, a, b, { resumido: true })).some((s) => s.nome === '--all'), true);
  assert.equal(buscas, 0);
});

test('mapa: arquivos tocados, ligações novas e que saíram, e a pasta que nunca tinha usado a outra', async () => {
  const [f, a, b] = await fotosDe({ 'src/tela/botao.js': "import { cor } from './cor.js';\n", 'src/tela/cor.js': 'export const cor = 1;\n', 'src/banco/sql.js': 'export const q = 1;\n', 'src/regra/r.js': "import { q } from '../banco/sql.js';\n" },
    { 'src/tela/botao.js': "import { q } from '../banco/sql.js';\nimport { n } from './novo.js';\nimport z from 'zod';\n", 'src/tela/novo.js': 'export const n = 1;\n', 'src/tela/a.test.js': 'x();\n' });
  const m = await mapa(f, a, b);
  assert.deepEqual(m.ligacoes.map((l) => [l.de, l.para, l.tipo, Boolean(l.inedita)]).sort(), [['src/tela/botao.js', 'src/banco/sql.js', 'nova', true], ['src/tela/botao.js', 'src/tela/cor.js', 'saiu', false], ['src/tela/botao.js', 'src/tela/novo.js', 'nova', false]]);
  assert.deepEqual([m.ineditas, m.pacotes, m.testes], [[{ de: 'src/tela', para: 'src/banco' }], [{ nome: 'zod', acao: '+' }], ['src/tela/a.test.js']]);
  const linhas = desenhaMapa(m, 76);
  const t = semCor(linhas);
  assert.match(t[1], /! src\/tela passou a usar src\/banco/);
  const botao = t.find((l) => l.includes('botao.js'));
  assert.equal((botao.match(/●/g) ?? []).length, 3);
  assert.ok(t.some((l) => /\+ novo\.js.*◀/.test(l)) && t.some((l) => /· sql\.js.*◀/.test(l)));
  assert.equal(linhas.find((l) => l.map(([x]) => x).join('').includes('botao.js')).arquivo, 'src/tela/botao.js');
  assert.equal(linhas.find((l) => l.map(([x]) => x).join('').includes('sql.js')).arquivo, undefined); // não mudou: não há diff
});

test('mapa: muitos arquivos viram pastas, e nenhuma linha passa da largura', async () => {
  const pasta = (i) => `src/p${i % 6}`;
  const era = Object.fromEntries(Array.from({ length: 30 }, (_, i) => [`${pasta(i)}/a${i}.js`, 'x();\n']));
  const muda = Object.fromEntries(Array.from({ length: 30 }, (_, i) => [`${pasta(i)}/a${i}.js`, `import '../p${(i + 1) % 6}/a${(i + 1) % 30}.js';\nimport '../p${(i + 2) % 6}/a${(i + 2) % 30}.js';\n`]));
  const [f, a, b] = await fotosDe(era, muda);
  const m = await mapa(f, a, b);
  assert.ok(m.porPasta && m.nos.length === 6);
  const cheio = await mapa(f, a, b, { cabem: 99 });
  assert.equal(cheio.nos.length, 30);
  for (const max of [36, 60, 76, 116]) for (const x of [m, cheio]) for (const l of desenhaMapa(x, max)) assert.ok(larguraLinha(l) <= max, `${max}: ${l.map(([t]) => t).join('')}`);
});

test('mapa por pasta: se outro arquivo dela, que ninguém tocou, já usava a outra, a ligação não é nova', async () => {
  const [f, a, b] = await fotosDe({ 'src/p0/velho.js': "import '../p1/a1.js';\n", 'src/p1/a1.js': 'x();\n', 'src/p0/a0.js': 'x();\n', 'src/p2/a2.js': 'x();\n' }, { 'src/p0/a0.js': "import '../p1/a1.js';\nimport '../p2/a2.js';\n" });
  assert.deepEqual((await mapa(f, a, b, { cabem: 0 })).ligacoes.map((l) => `${l.de}>${l.para} ${l.tipo}`), ['src/p0>src/p2 nova']);
});

test('mapa: Python, Go e tsconfig acham o arquivo do import; o que não dá para saber fica de fora', async () => {
  const [f, a, b] = await fotosDe({ 'pk/__init__.py': '', 'pk/m.py': 'x = 1\n', 'pk/u.py': 'x = 1\n', 'tsconfig.json': '{ // c\n "compilerOptions": { "paths": { "@/*": ["./web/*"] } } }', 'web/l.ts': 'export const l = 1;\n', 'web/t.ts': 'x();\n' },
    { 'pk/m.py': 'import weakref\nfrom .u import x\n', 'web/t.ts': "import { l } from '@/l';\nimport fs from 'fs';\n" });
  const m = await mapa(f, a, b);
  assert.deepEqual(m.ligacoes.map((l) => `${l.de}>${l.para}`).sort(), ['pk/m.py>pk/u.py', 'web/t.ts>web/l.ts']);
  assert.deepEqual(m.pacotes, []);
  const [g, c, d] = await fotosDe({ 'go.mod': 'module ex.com/x\n', 'main.go': 'package main\n', 'db/d.go': 'package db\n' }, { 'main.go': 'package main\n\nimport "ex.com/x/db"\n' });
  assert.deepEqual((await mapa(g, c, d)).ligacoes.map((l) => `${l.de}>${l.para} ${l.tipo}`), ['.>db nova']);
});

// ---------- na conversa ----------

test('no fim do pedido e nos comandos /dedupe, /api e /map; clicar num arquivo do mapa abre o diff', async () => {
  poe({ 'src/utils.js': FORMATA, 'src/cli.mjs': "import { parseArgs } from 'node:util';\nparseArgs({ options: { a: { type: 'boolean' } } });\n" });
  const feito = (item) => ({ type: 'response.output_item.done', item });
  const usa = (name, args) => feito({ type: 'function_call', call_id: `c${Math.random()}`, name, arguments: JSON.stringify(args) });
  const corpos = [];
  const passos = [[usa('read_file', { path: 'src/cli.mjs' })], [usa('write_file', { path: 'src/novo.mjs', content: COPIA }), usa('write_file', { path: 'src/cli.mjs', content: "import { parseArgs } from 'node:util';\nimport './novo.mjs';\nparseArgs({ options: { a: { type: 'boolean' }, all: { type: 'boolean' } } });\n" })]];
  globalThis.fetch = async (_, o) => {
    corpos.push(JSON.parse(o.body));
    return new Response([...passos.shift() ?? [feito({ type: 'message', role: 'assistant', content: [{ type: 'output_text', text: 'pronto' }] })], { type: 'response.completed', response: { model: 'm', usage: {} } }].map((e) => `data: ${JSON.stringify(e)}\n\n`).join(''));
  };
  const t = new Tui({ lista: [], modelo: { slug: 'm', esforcos: [], contexto: 100_000 }, auto: true, sugerir: false, salva() {} });
  t.tela = Object.assign(new Tela({ write: () => true }, () => {}), { ativa: true });
  Object.defineProperties(t.tela, { colunas: { value: 100 }, linhas: { value: 60 } });
  t.pede = () => {};
  t.troca(new Sessao());
  t.auto = true;
  const { prazos } = await import('../src/estrutura/indice.mjs');
  const era = prazos.fim;
  prazos.fim = Infinity; // aqui se mede o que é dito, não a velocidade da máquina
  try {
    await t.envia('faça');
    const prova = t.blocos.find((b) => b.tipo === 'resumo').prova.map((p) => p.texto);
    assert.ok(prova.some((p) => p.startsWith('muda para quem usa: +opção --all')), prova.join('\n'));
    assert.ok(prova.some((p) => p.startsWith('emTexto, em src/novo.mjs:2, repete formatDate')), prova.join('\n'));
    assert.ok(!JSON.stringify(corpos).includes('formatDate, que'), 'o modelo não fica sabendo sem você pedir');
    await t.atualizaEdicoes();
    await t.comando('/api');
    await t.comando('/map');
    t.desenha();
    const tela = t.tela.antes ?? [];
    const texto = t.blocos.filter((b) => b.tipo === 'desenho').map((b) => semCor(b.desenha(90)).join('\n'));
    assert.match(texto[0], /\+ opção --all {2}src\/cli\.mjs:3/);
    assert.match(texto[1], /Mapa do último pedido[^]*cli\.mjs[^]*\+ novo\.mjs/);
    assert.ok(Array.isArray(tela));
    const y = t.mapa.findIndex((l) => l?.texto.includes('~ cli.mjs') && l.texto.includes('●'));
    t.cliques.find((c) => c.y === y).faz();
    await new Promise((r) => { setTimeout(r, 200); });
    assert.equal(t.visor?.path, 'src/cli.mjs');
    t.visor = null;
    await t.comando('/map all');
    assert.match(semCor(t.blocos.at(-1).desenha(76))[0], /Mapa desta conversa/);
    await t.comando('/map x').catch((e) => t.poe('erro', e.message));
    assert.match(t.blocos.at(-1).texto, /\/map all/);
    await t.comando('/dedupe');
    const pedido = JSON.stringify(corpos.at(-1).input);
    assert.match(pedido, /emTexto \(src\/novo\.mjs:2\) has the same body as formatDate \(src\/utils\.js:1\)/);
    assert.match(stripVTControlCharacters(t.blocos.map((b) => b.texto).join('\n')), /repete formatDate/);
  } finally {
    prazos.fim = era; t.sessao.fecha(); }
});
