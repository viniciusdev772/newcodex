// Comentários demais: quantas das linhas novas são só comentário, a linha no resumo e o /trim.
import assert from 'node:assert/strict';
import { after, beforeEach, test } from 'node:test';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { spawnSync } from 'node:child_process';
import { pathToFileURL } from 'node:url';

const raiz = fs.realpathSync(fs.mkdtempSync(path.join(os.tmpdir(), 'newcodex-c-')));
process.env.USERPROFILE = process.env.HOME = path.join(raiz, 'casa');
const daqui = process.cwd();
after(() => { process.chdir(daqui); fs.rmSync(raiz, { recursive: true, force: true, maxRetries: 10, retryDelay: 300 }); });
globalThis.WebSocket = undefined;
const { PASTA, gravaJson } = await import('../src/provedores/auth.mjs');
const { Sessao } = await import('../src/agente/agente.mjs');
const { contaEm, frase, listaDe, notavel, separa, soComentario } = await import('../src/agente/comentarios.mjs');
const { ENXUGAR } = await import('../src/agente/prompts.mjs');
const { Fotos } = await import('../src/ferramentas/fotos.mjs');
const { linguaDe } = await import('../src/sintaxe.mjs');
const { Tui } = await import('../src/tela/tui.mjs');
const { monta } = await import('../src/tela/blocos.mjs');
assert.ok(PASTA.startsWith(raiz), 'o teste não pode tocar no login real');

let n = 0;
beforeEach(() => {
  process.chdir(fs.mkdirSync(path.join(raiz, `p${n}`, 'x'), { recursive: true }) && path.join(raiz, `p${n++}`));
  gravaJson(path.join(PASTA, 'auth.json'), { client_id: 'c', access_token: 'a', refresh_token: 'r', expira: Date.now() + 3.6e6 });
});

/** Os números das linhas que são só comentário. */
const quais = (arquivo, ...linhas) => soComentario(linhas.join('\n'), linguaDe(arquivo)).flatMap((c, i) => (c ? [i + 1] : []));

test('só comentário, em cada linguagem: quem decide é a gramática, não a cara da linha', () => {
  assert.deepEqual(quais('a.js', '// um', 'const u = "https://a.b"; // dois', "const s = '// três';", '/**', ' * @param {string} x quatro', '', ' */', 'const t = `', '// cinco', '`;', '  /* a */ // b', 'f(/* c */);'), [1, 4, 5, 7, 11]);
  assert.deepEqual(quais('a.py', '# um', 's = "# dois"', 't = """', '# três', '"""', 'x = 1  # quatro', 'u = "http://a"', '    # cinco'), [1, 8]);
  assert.deepEqual(quais('a.cpp', '/* um', 'int x = 1;', '#define dois */', '#include <a.h>', 'auto u = "//três";', '// quatro'), [1, 2, 3, 6]);
  assert.deepEqual(quais('A.cs', '/// <summary>', '/// Um & "dois"', '/// </summary>', 'var u = @"', '// três";', '/* quatro */', '#region cinco'), [1, 2, 3, 6]);
  assert.deepEqual(quais('a.sql', '-- um', "select '-- dois';"), [1]);
  assert.deepEqual(quais('a.html', '<!-- um', 'dois -->', '<a href="//b">c</a>'), [1, 2]);
  assert.equal(soComentario('// x', linguaDe('a.desconhecida')), null);
});

const diff = (...arquivos) => arquivos.map((linhas) => ['diff --git a/x b/x', '--- a/x', '+++ b/x', '@@ -1 +1 @@', ...linhas, ''].join('\n')).join('');
const mede = (caminhos, ...arquivos) => contaEm(separa(diff(...arquivos)).map((a, i) => ({ ...a, path: caminhos[i] })));

test('conta só as linhas novas, com o arquivo inteiro para saber onde o bloco começa', async () => {
  assert.deepEqual(await mede(['a.js'], [' /*', '  velho', '+ novo', ' */', '+', '+f();', '+// g', '-antes();', '\\ No newline at end of file']),
    { comentarios: 2, linhas: 3, arquivos: [{ path: 'a.js', comentarios: 2, onde: '3, 7' }] });
  // linha tirada que parece cabeçalho, linha em branco sem o espaço, fim de linha do Windows
  assert.deepEqual(await mede(['a.sql'], ['--- a/x', '', '+-- um\r', '+-- dois\r']), { comentarios: 2, linhas: 2, arquivos: [{ path: 'a.sql', comentarios: 2, onde: '2-3' }] });
});

test('o que só mudou de lugar ou de recuo não é novo; cada linha tirada paga uma', async () => {
  const r = await mede(['a.js', 'b.js'], ['-// um', '-f();', '+  // um'], ['+// um', '+f();', '+// dois']);
  assert.deepEqual(r, { comentarios: 2, linhas: 2, arquivos: [{ path: 'b.js', comentarios: 2, onde: '1, 3' }] });
});

test('texto, configuração, linguagem desconhecida e arquivo enorme ficam de fora', async () => {
  const c = ['+# um', '+# dois'];
  assert.deepEqual(await mede(['a.md', 'a.yml', 'a.toml', '.env', 'a.txt', 'a.csproj', '.gitignore'], c, c, c, c, c, c, c), { comentarios: 0, linhas: 0, arquivos: [] });
  assert.equal((await mede(['a.js'], [`+// ${'x'.repeat(300_001)}`])).linhas, 0);
  assert.equal((await mede(['A.vue'], ['+<!-- um -->', '+<p>a</p>'])).comentarios, 1); // lido como xml, mas é código
});

test('limiar: 8 linhas e um quarto do que é novo', () => {
  const v = (comentarios, linhas) => notavel({ comentarios, linhas });
  assert.deepEqual([v(8, 32), v(8, 33), v(7, 7), v(100, 1000), v(18, 60), notavel(null)], [true, false, false, false, true, false]);
  assert.equal(frase({ comentarios: 18, linhas: 60 }), '18 de 60 linhas novas são comentário');
});

test('a lista para o modelo não cresce sem fim', () => {
  const l = listaDe({ arquivos: [{ path: 'a.js', comentarios: 2, onde: '1, 3' }, { path: 'b.js', comentarios: 300, onde: Array.from({ length: 300 }, (_, i) => i * 2 + 1).join(', ') }] });
  assert.match(l, /\n- a\.js: 2 \(1, 3\)\n- b\.js: 300 \(1, 3, [\d, ]+\d, \.\.\.\)$/);
  assert.ok(l.length < 700);
});

const texto = (b) => monta(b, 100, false, 0).map((l) => l.map(([t]) => t).join('')).join('\n');
test('resumo: uma linha discreta, só quando há o que dizer', () => {
  const b = { tipo: 'resumo', ms: 1000, arquivos: [{ path: 'a.js', tipo: 'M', mais: 60, menos: 0 }] };
  assert.match(texto({ ...b, comentarios: { comentarios: 18, linhas: 60 } }), /\n {2}· 18 de 60 linhas novas são comentário · \/trim tira os desnecessários$/);
  assert.doesNotMatch(texto({ ...b, comentarios: null }), /trim/);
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
function tela() {
  const t = new Tui({ lista: [], modelo: { slug: 'm', esforcos: [], contexto: 100_000 }, auto: true, salva() {} });
  t.sessao = new Sessao();
  t.pede = t.desenha = t.propoe = t.aprende = t.listaArquivos = t.atualizaEdicoes = () => {};
  return t;
}
const falador = [...Array.from({ length: 9 }, (_, i) => `// passo ${i}`), 'module.exports = 1;', ''].join('\n');

test('/trim: manda ao modelo os fatos do último pedido que mudou arquivos, não se sugere de novo, e o /undo desfaz', async () => {
  const t = tela();
  const ultimo = () => t.blocos.findLast((b) => b.tipo === 'info').texto;
  await t.comando('/trim');
  assert.match(ultimo(), /Nenhum pedido mudou arquivos/);

  fs.writeFileSync('velho.js', '// já estava aqui\nmodule.exports = 0;\n');
  const pedidos = api(
    [usa('write_file', { path: 'pasta/ação.js', content: falador })], [fala('pronto')], [fala('pronto mesmo')],
    [fala('é um arquivo')],
    [usa('read_file', { path: 'pasta/ação.js' })], [usa('write_file', { path: 'pasta/ação.js', content: `// nota nova 1\n${falador}` })], [fala('tirei')], [fala('tirei')],
  );
  await t.envia('crie');
  assert.deepEqual(t.blocos.findLast((b) => b.tipo === 'resumo').comentarios, { comentarios: 9, linhas: 10, arquivos: [{ path: 'pasta/ação.js', comentarios: 9, onde: '1-9' }] });
  assert.equal(pedidos.length, 3); // a 3ª é a cobrança de sempre: mudou código e não rodou nada
  assert.doesNotMatch(JSON.stringify(pedidos.map((p) => p.input)), /comentário|comment-only|only comment/);

  await t.envia('o que é isto?'); // não mudou nada: o /trim continua valendo para o de antes
  await t.comando('/trim');
  const enviado = pedidos[4].input.findLast((i) => i.role === 'user').content;
  const lido = typeof enviado === 'string' ? enviado : enviado.map((c) => c.text).join('');
  assert.ok(lido.startsWith(ENXUGAR));
  assert.match(lido, /\n- pasta\/ação\.js: 9 \(1-9\)$/);
  assert.doesNotMatch(lido, /velho\.js/);
  assert.equal(t.blocos.findLast((b) => b.tipo === 'resumo').comentarios, null);
  await t.sessao.desfaz();
  assert.equal(fs.readFileSync('pasta/ação.js', 'utf8'), falador);
  t.sessao.fecha();
});

test('/trim sem nada para tirar avisa e não gasta uma chamada; com o agente trabalhando, espera', async () => {
  const t = tela();
  const pedidos = api([usa('write_file', { path: 'a.js', content: 'module.exports = 1;\n' })], [fala('pronto')], [fala('pronto')]);
  await t.envia('crie');
  const antes = pedidos.length;
  await t.comando('/trim');
  assert.match(t.blocos.at(-1).texto, /Nada para enxugar/);
  t.controle = new AbortController();
  await t.comando('/trim');
  assert.match(t.blocos.at(-1).texto, /Espere o agente terminar/);
  t.controle = null;
  assert.deepEqual([pedidos.length, t.fila.length], [antes, 0]);
  t.sessao.fecha();
});

test('fotos: arquivo apagado paga o que mudou de nome, e a ordem não depende da configuração do Git', async () => {
  const mudo = { mensagem() {}, texto() {}, raciocinio() {}, aviso() {}, ferramenta() {}, resultado() {}, uso() {}, aprova: async () => 'sim' };
  fs.mkdirSync(process.env.HOME, { recursive: true });
  fs.writeFileSync(path.join(process.env.HOME, 'ordem'), 'z.py\n');
  fs.writeFileSync(path.join(process.env.HOME, '.gitconfig'), `[diff]\n\torderFile = ${path.join(process.env.HOME, 'ordem').replaceAll('\\', '/')}\n\tnoprefix = true\n\tsuppressBlankEmpty = true\n[color]\n\tui = always\n`);
  fs.writeFileSync('b.js', falador);
  api([usa('write_file', { path: 'z.py', content: '# um\n\nx = 1\n' }), usa('write_file', { path: 'a.js', content: `${falador}// dois\n` }), usa('shell', { command: 'node -e "require(\'fs\').unlinkSync(\'b.js\')"' })], [fala('ok')], [fala('ok')]);
  const s = new Sessao();
  await s.turno('mova', { modelo: { slug: 'm' }, ui: mudo, auto: () => true, bypass: () => true, sinal: new AbortController().signal });
  assert.equal(fs.existsSync('b.js'), false);
  assert.deepEqual(await s.comentarios(), { comentarios: 2, linhas: 3, arquivos: [{ path: 'a.js', comentarios: 1, onde: '11' }, { path: 'z.py', comentarios: 1, onde: '1' }] });
  s.fecha();
  fs.rmSync(path.join(process.env.HOME, '.gitconfig'));
});

test('arquivo gerado enorme nem é lido, e não impede de contar o resto', async () => {
  const f = new Fotos(path.join(raiz, 'foto-enorme'));
  fs.writeFileSync('pacote.js', 'a();\n');
  const antes = await f.tira();
  fs.writeFileSync('pacote.js', '// gerado\n'.repeat(200_000));
  fs.writeFileSync('a.js', falador);
  const depois = await f.tira();
  const lidos = [];
  const inteiros = f.inteiros.bind(f);
  f.inteiros = (a, b, arquivos) => { lidos.push(...arquivos); return inteiros(a, b, arquivos); };
  const { mede: doPedido } = await import('../src/agente/comentarios.mjs');
  assert.deepEqual([(await doPedido(f, antes, depois)).comentarios, lidos], [9, ['a.js']]);
});

test('newcodex exec: a mesma linha, sem citar o /trim, que ali não existe', () => {
  const rede = path.join(raiz, 'rede.mjs');
  fs.writeFileSync(rede, `globalThis.WebSocket = undefined;
let n = 0;
globalThis.fetch = async (_, o) => {
  if (!o?.body) return Response.json({ models: [{ slug: 'gpt-6.3-astra', visibility: 'list', supported_in_api: true, supported_reasoning_levels: [], context_window: 100000, priority: 1 }] });
  const item = n++ ? { type: 'message', role: 'assistant', content: [{ type: 'output_text', text: 'pronto' }] } : { type: 'function_call', call_id: 'x', name: 'write_file', arguments: ${JSON.stringify(JSON.stringify({ path: 'a.js', content: falador }))} };
  return new Response([{ type: 'response.output_item.done', item }, { type: 'response.completed', response: { model: 'm', usage: {} } }].map((e) => 'data: ' + JSON.stringify(e) + '\\n\\n').join(''));
};`);
  const { stderr: saida } = spawnSync(process.execPath, ['--import', pathToFileURL(rede).href, path.join(daqui, 'cli.mjs'), 'exec', '--auto', '--lang', 'pt', 'crie'], { encoding: 'utf8', timeout: 60_000, env: { ...process.env, NO_COLOR: '1' } });
  assert.match(saida, /\n· 9 de 10 linhas novas são comentário\n/);
  assert.doesNotMatch(saida, /\/trim/);
});
