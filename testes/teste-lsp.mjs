// Servidores de linguagem: o protocolo, achar o servidor, as perguntas do modelo, os erros novos de uma edição e renomear. O servidor é falso.
import assert from 'node:assert/strict';
import { after, afterEach, beforeEach, test } from 'node:test';
import { setTimeout as espera } from 'node:timers/promises';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';

const FALSO = path.join(import.meta.dirname, 'lsp-falso.mjs');
const raiz = fs.realpathSync.native(fs.mkdtempSync(path.join(os.tmpdir(), 'newcodex-l-')));
process.env.USERPROFILE = process.env.HOME = path.join(raiz, 'casa');
const daqui = process.cwd();
after(() => { process.chdir(daqui); fs.rmSync(raiz, { recursive: true, force: true, maxRetries: 10, retryDelay: 300 }); });
globalThis.WebSocket = undefined;
const { PASTA, gravaJson } = await import('../src/provedores/auth.mjs');
const { Sessao } = await import('../src/agente/agente.mjs');
const { Registro } = await import('../src/agente/compacta.mjs');
const { acha, esqueleto, mostraLugares } = await import('../src/ferramentas/codigo.mjs');
const { Lsp, errosNovos, memoriaDe } = await import('../src/lsp/lsp.mjs');
const { Hooks } = await import('../src/hooks/hooks.mjs');
const { Conexao, aplicaEdicoes, caminhoDe, chaveDe, colunasDe, diferenca, escreve, leitor, uriDe } = await import('../src/lsp/protocolo.mjs');
const { LINGUAGENS, lePessoal, linguagensDoProjeto, procuraServidor, raizDe, tabela } = await import('../src/lsp/servidores.mjs');
assert.ok(PASTA.startsWith(raiz), 'o teste não pode tocar no login real');

let n = 0;
let log;
const abertos = [];
beforeEach(() => {
  const p = path.join(raiz, `projeto ação ${n++}`);
  fs.mkdirSync(p);
  process.chdir(p);
  process.env.LSP_FALSO_LOG = log = path.join(raiz, `log${n}`);
  gravaJson(path.join(PASTA, 'auth.json'), { client_id: 'c', access_token: 'a', refresh_token: 'r', expira: Date.now() + 9e9 });
});
afterEach(() => { for (const s of abertos.splice(0)) s.fecha(); });

const config = (...opcoes) => ({ servers: { falso: { command: [process.execPath, FALSO, 'serve', ...opcoes], extensions: ['fk'], root: ['fk.toml'], settings: { falso: { nivel: 3 } } } } });
const recebido = () => fs.readFileSync(log, 'utf8').trim().split('\n').map((l) => JSON.parse(l));
const metodos = () => recebido().map((m) => m.method).filter(Boolean);
const ligou = () => fs.existsSync(log);
const poe = (arquivos) => { for (const [p, t] of Object.entries(arquivos)) { fs.mkdirSync(path.dirname(p), { recursive: true }); fs.writeFileSync(p, t); } };

// ---------- protocolo ----------

test('mensagens: chegam em qualquer pedaço, com acento, e lixo no stdout é recusado', () => {
  const tudo = Buffer.concat([escreve({ method: 'ação', params: '😀' }), escreve({ id: 1, result: 'x'.repeat(5000) })]);
  for (const tamanho of [1, 3, 1000, tudo.length]) {
    const vistas = [];
    const recebe = leitor((m) => vistas.push(m));
    for (let i = 0; i < tudo.length; i += tamanho) recebe(tudo.subarray(i, i + tamanho));
    assert.deepEqual([vistas.length, vistas[0].params, vistas[1].result.length], [2, '😀', 5000]);
  }
  assert.throws(() => leitor(() => {})(Buffer.from('Uso: servidor [opções]\r\n\r\n')), /not LSP/);
  assert.throws(() => leitor(() => {})(Buffer.from('Content-Length: 99999999999\r\n\r\n')), /not LSP/);
});

test('conexão: responde ao que o servidor pede, e desistir avisa o servidor', async () => {
  const saiu = [];
  const c = new Conexao({ manda: (b) => leitor((m) => saiu.push(m))(b), atende: (m) => { if (m === 'x') return 5; throw new Error('não'); } });
  c.recebe(escreve({ id: 'a', method: 'x' })); c.recebe(escreve({ id: 'b', method: 'y' }));
  assert.deepEqual(saiu.map((m) => m.result ?? m.error.code), [5, -32601]);
  await assert.rejects(c.pede('lento', {}, { prazo: 5 }), /no answer to lento/);
  const para = new AbortController();
  const p = c.pede('outro', {}, { sinal: para.signal });
  para.abort(new Error('esc'));
  await assert.rejects(p, /esc/);
  assert.deepEqual(saiu.slice(2).map((m) => m.method), ['lento', '$/cancelRequest', 'outro', '$/cancelRequest']);
  const q = c.pede('fica');
  c.morre(new Error('caiu'));
  await assert.rejects(q, /caiu/);
  await assert.rejects(c.pede('depois'), /caiu/);
});

test('endereços: letra do disco, espaço, acento, %3A do VS Code; rede e o que não é arquivo ficam de fora', () => {
  assert.equal(uriDe('C:\\Meus Jogos\\ação#1.ts', true), 'file:///C:/Meus%20Jogos/a%C3%A7%C3%A3o%231.ts');
  for (const u of ['file:///C:/Meus%20Jogos/a%C3%A7%C3%A3o%231.ts', 'file:///c%3A/Meus%20Jogos/a%C3%A7%C3%A3o%231.ts']) {
    assert.equal(chaveDe(caminhoDe(u, true), true), chaveDe('C:\\Meus Jogos\\ação#1.ts', true));
  }
  for (const u of ['file://servidor/pasta/a.ts', 'jdt://contents/x.class', 'untitled:1', '', undefined, 'file:///%zz']) assert.equal(caminhoDe(u, true), null, String(u));
  assert.equal(caminhoDe('file:///tmp/a%20b/%C3%A7.ts', false), '/tmp/a b/ç.ts');
});

test('colunas: nome inteiro antes de pedaço, o último nome de "a.b", e UTF-16 depois de um emoji', () => {
  assert.deepEqual(colunasDe('const valid = id; id()', 'id'), [14, 18]);
  assert.deepEqual(colunasDe('const valid = 1', 'id'), [9]); // só como pedaço
  assert.deepEqual(colunasDe('x = Loja.abre(1)', 'Loja.abre'), [9]);
  assert.deepEqual(colunasDe('abre();', 'abre()'), [0]);
  assert.deepEqual(colunasDe('"😀" + ação', 'ação'), [7]);
  assert.deepEqual(colunasDe('nada', 'x'), []);
  assert.deepEqual({ ...acha('a\r\nb x x', { path: 'p', line: 2, symbol: 'x' }), nota: '' }, { line: 1, character: 2, nota: '' });
  assert.match(acha('b x x', { path: 'p', line: 1, symbol: 'x' }).nota, /appears 2 times on line 1/);
  assert.equal(acha('b x x', { path: 'p', line: 1, symbol: 'x', occurrence: 2 }, true).character, 4);
  assert.equal(acha('a\nx', { path: 'p', symbol: 'x' }).line, 1);
  assert.throws(() => acha('b x x', { path: 'p', line: 1, symbol: 'x' }, true), /say which one with occurrence \(1 to 2\)/);
  assert.throws(() => acha('a\nx', { path: 'p', line: 1, symbol: 'x' }), /not on line 1 of p\. It is on line 2/);
  assert.throws(() => acha('a', { path: 'p', line: 9, symbol: 'x' }), /nor anywhere in the file/);
});

test('edições: de trás para a frente, com CRLF; as que se cruzam ou caem fora são recusadas', () => {
  const r = (a, b, c, d) => ({ start: { line: a, character: b }, end: { line: c, character: d } });
  assert.equal(aplicaEdicoes('um dois\r\ntrês um\r\n', [{ range: r(1, 5, 1, 7), newText: 'X' }, { range: r(0, 0, 0, 2), newText: 'longo' }]), 'longo dois\r\ntrês X\r\n');
  assert.throws(() => aplicaEdicoes('abc', [{ range: r(0, 0, 0, 2), newText: '' }, { range: r(0, 1, 0, 3), newText: '' }]), /overlap/);
  assert.throws(() => aplicaEdicoes('abc', [{ range: r(4, 0, 4, 0), newText: '' }]), /outside/);
  for (const [a, b] of [['a\r\nb', 'a\nb'], ['😀', '😁'], ['', 'x'], ['x\n', ''], ['aa', 'aaa'], ['a\r\nb\r\n', 'a\r\n\r\nb\r\n'], ['igual', 'igual']]) {
    const d = diferenca(a, b);
    assert.equal(aplicaEdicoes(a, [{ range: d.range, newText: d.text }]), b, JSON.stringify([a, b]));
  }
});

// ---------- achar o servidor ----------

test('qual servidor: o da máquina antes do que veio no projeto, nunca pela pasta atual, e o do TypeScript 7 só com ele', () => {
  const win = process.platform === 'win32';
  const cria = (pasta, nome) => { fs.mkdirSync(pasta, { recursive: true }); const p = path.join(pasta, nome + (win ? '.cmd' : '')); fs.writeFileSync(p, '', { mode: 0o755 }); return p; };
  const go = LINGUAGENS.find((l) => l.id === 'go');
  const ts = LINGUAGENS.find((l) => l.id === 'typescript');
  const env = { PATH: ['.', 'relativa', path.join(raiz, 'bin')].join(path.delimiter) };
  const aqui = process.cwd();
  cria('.', 'gopls'); cria('relativa', 'gopls');
  assert.equal(procuraServidor(go, aqui, { env }), null);
  const doProjeto = cria(path.resolve('node_modules/.bin'), 'typescript-language-server');
  assert.deepEqual(procuraServidor(ts, aqui, { env }), { programa: doProjeto, args: ['--stdio'], doProjeto: true });
  const daMaquina = cria(path.join(raiz, 'bin'), 'typescript-language-server');
  assert.deepEqual(procuraServidor(ts, aqui, { env }), { programa: daMaquina, args: ['--stdio'], doProjeto: false });
  const tsc = cria(path.resolve('node_modules/.bin'), 'tsc');
  assert.equal(procuraServidor(ts, aqui, { env }).programa, daMaquina);
  poe({ 'node_modules/typescript/package.json': '{"version":"7.1.2"}' });
  assert.deepEqual(procuraServidor(ts, aqui, { env }), { programa: tsc, args: ['--lsp', '--stdio'], doProjeto: true });
  fs.rmSync(path.join(raiz, 'bin'), { recursive: true });
});

test('linguagens do projeto, a raiz de cada arquivo e a configuração da pessoa', () => {
  poe({ 'a.py': '', 'src/b.go': '', 'src/c.go': '', 'node_modules/x/y.rs': '', 'mod/go.mod': '', 'mod/fundo/go.mod': '', 'mod/fundo/d.go': '', 'leia.md': '' });
  const lista = tabela({});
  assert.deepEqual(linguagensDoProjeto(lista).map(({ linguagem, arquivos }) => [linguagem.id, arquivos]), [['go', 3], ['python', 1]]);
  assert.equal(raizDe('mod/fundo/d.go', ['go.mod']), path.resolve('mod')); // um servidor só para os módulos de dentro
  assert.equal(raizDe('src/b.go', ['go.mod']), process.cwd());
  assert.equal(raizDe(path.join(raiz, 'fora.go'), ['go.mod']), process.cwd());
  const erros = [];
  const sua = tabela({ servers: { zig: { command: 'zls', args: ['-x'], extensions: ['.ZIG'] }, go: { enabled: false }, ruim: { extensions: ['.x'] }, pior: { command: ['x'] }, nulo: undefined } }, erros);
  assert.deepEqual([sua[0].servidores[0].comando, Object.keys(sua[0].linguagens)], [['zls', '-x'], ['.zig']]);
  assert.equal(sua.filter((l) => l.id === 'go').length, 1);
  assert.equal(erros.length, 2);
  assert.match(erros.join(), /"ruim": falta "command"[\s\S]*"pior": falta "extensions"/);
  assert.equal(lePessoal('python', { command: ['meu'] }).linguagens['.py'], 'python');
  assert.equal(new Lsp({ enabled: false }).serve(), false);
});

test('erros novos: a linha que andou não conta; o que se repete aponta para o lugar novo', () => {
  const e = (message, linha, line = 0) => ({ chave: message, linha, range: { start: { line } } });
  assert.deepEqual(errosNovos([e('a', 'x', 1)], [e('a', 'x', 50)]), []);
  assert.deepEqual(errosNovos([e('a', 'x')], [e('a', 'novo', 1), e('a', 'x', 9)]).map((d) => d.linha), ['novo']);
  assert.deepEqual(errosNovos([e('a', 'x')], [e('a', 'x mudou')]), []); // mexeu na linha de um erro que já existia
  assert.equal(errosNovos([], [e('a', 'x'), e('a', 'x')]).length, 2);
});

test('lugares: um por linha, em ordem, com corte; de fora do projeto, só o caminho', () => {
  poe({ 'a.fk': 'um\ndois\n' });
  fs.writeFileSync(path.join(raiz, 'segredo.fk'), 'senha');
  const em = (p, line) => ({ uri: uriDe(path.resolve(p)), range: { start: { line, character: 0 }, end: { line, character: 1 } } });
  assert.equal(mostraLugares([em('a.fk', 1), em('a.fk', 0), em('a.fk', 1), { uri: 'jdt://x', range: {} }]).texto, 'a.fk:1: um\na.fk:2: dois\n[1 in places that are not files, such as compiled libraries]');
  assert.doesNotMatch(mostraLugares([em(path.join(raiz, 'segredo.fk'), 0)]).texto, /senha/);
  assert.match(mostraLugares(Array.from({ length: 130 }, (_, i) => em('b.fk', i))).texto, /\[30 more lines: b\.fk \(30\)\]$/);
  const s = (name, kind, line, children) => ({ name, kind, range: { start: { line }, end: { line: line + 1 } }, children });
  assert.equal(esqueleto([s('g', 12, 9, [s('local', 13, 9)]), s('C', 5, 0, [s('m', 6, 1)])]), '1-2 class C\n  2-3 method m\n10-11 function g');
});

// ---------- no agente ----------

const feito = (item) => ({ type: 'response.output_item.done', item });
const fala = (text) => feito({ type: 'message', role: 'assistant', content: [{ type: 'output_text', text }] });
const usa = (name, args) => feito({ type: 'function_call', call_id: `${Math.random()}`, name, arguments: JSON.stringify(args) });
function api(...passos) {
  const pedidos = [];
  globalThis.fetch = async (_, o) => {
    pedidos.push(JSON.parse(o.body));
    const evs = passos[pedidos.length - 1] ?? [fala('fim?')];
    return new Response([...(typeof evs === 'function' ? evs() : evs), { type: 'response.completed', response: { model: 'm', usage: {} } }].map((e) => `data: ${JSON.stringify(e)}\n\n`).join(''));
  };
  return pedidos;
}
const mudo = { mensagem() {}, texto() {}, raciocinio() {}, aviso() {}, ferramenta() {}, resultado() {}, uso() {}, aprova: async () => 'sim' };
const opcoes = (extra) => ({ modelo: { slug: 'm' }, ui: mudo, auto: () => true, sinal: new AbortController().signal, ...extra });
const saidas = (corpo, k = 1) => corpo.input.filter((i) => i.type.endsWith('_output')).slice(-k).map((i) => i.output);
const sessao = (lsp = config()) => { const s = new Sessao({ extras: { lsp } }); abertos.push(s); return s; };

test('sem servidor para o projeto, a ferramenta nem aparece; com um, vai sob demanda e nada liga sozinho', async () => {
  poe({ 'a.txt': 'x' });
  let pedidos = api([fala('ok?')]);
  await sessao().turno('oi', opcoes());
  assert.ok(!pedidos[0].tools.some((t) => t.name === 'code'));
  poe({ 'a.fk': 'def loja\n' });
  pedidos = api([usa('edit_file', { path: 'a.fk', old_text: 'loja', new_text: 'ERRO x' })], [fala('ok?')]);
  await sessao().turno('oi', opcoes());
  const grupo = pedidos[0].tools.find((t) => t.name === 'code');
  assert.deepEqual(grupo.tools.map((t) => [t.name, t.defer_loading]), [['code', true], ['rename_symbol', true]]);
  assert.equal(saidas(pedidos[1])[0], 'a.fk: 1 replacement(s).'); // editar não liga nem espera
  assert.ok(!ligou());
});

test('as perguntas: definição, usos, tipo, símbolos e erros, com o disco de agora', async () => {
  poe({ 'src/a.fk': '\uFEFFdef loja\r\ndef ação\r\n  loja + ação\r\n', 'src/b.fk': 'loja\nAVISO cuidado\nERRO grave\n', 'x.zz': 'a' });
  const pedidos = api(
    [usa('code', { action: 'definition', path: 'src/b.fk', symbol: 'loja' })],
    [usa('code', { action: 'references', path: 'src/a.fk', line: 1, symbol: 'loja' }), usa('code', { action: 'hover', path: 'src/a.fk', line: 3, symbol: 'ação' }), usa('code', { action: 'symbols', path: 'src/a.fk' }), usa('code', { action: 'symbols', symbol: 'aç' }), usa('code', { action: 'diagnostics', path: 'src/b.fk' }), usa('code', { action: 'references', path: 'src/a.fk', line: 2, symbol: 'loja' }), usa('code', { action: 'implementations', path: 'src/a.fk', symbol: 'loja' }), usa('code', { action: 'inventada', path: 'src/a.fk', symbol: 'loja' })],
    () => { poe({ 'src/c.fk': 'loja\n', 'src/b.fk': 'nada\n' }); return [usa('code', { action: 'references', path: 'src/a.fk', symbol: 'loja' }), usa('code', { action: 'definition', path: 'x.zz', symbol: 'a' }), usa('code', { action: 'diagnostics' })]; },
  );
  await sessao().turno('oi', opcoes());
  assert.equal(saidas(pedidos[1])[0], 'src/a.fk:1: def loja');
  const [usos, tipo, contorno, nomes, erros, longe, naoFaz, inventada] = saidas(pedidos[2], 8);
  assert.equal(usos, '3 lines in 2 files, the declaration included:\nsrc/a.fk:1: def loja\nsrc/a.fk:3: loja + ação\nsrc/b.fk:1: loja');
  assert.equal(tipo, 'def ação');
  assert.equal(contorno, '1 function loja\n2 function ação');
  assert.equal(nomes, 'src/a.fk:2 function ação');
  assert.equal(erros, '1 error and 1 warning in src/b.fk.\nerror src/b.fk:3:1 grave (7)\nwarning src/b.fk:2:1 cuidado (7)');
  assert.match(longe, /^Error: "loja" is not on line 2 of src\/a\.fk\. It is on lines 1, 3/);
  assert.match(naoFaz, /does not support implementations/);
  assert.match(inventada, /unknown action/);
  const [agora, semServidor, nenhum] = saidas(pedidos[3], 3);
  assert.match(agora, /^3 lines in 2 files[\s\S]*src\/c\.fk:1: loja$/); // b.fk mudou e c.fk nasceu por fora
  assert.match(semServidor, /no language server is known for \.zz files\. Use search instead/);
  assert.match(nenhum, /you have not edited a file/);
  const mudancas = recebido().filter((m) => m.method === 'workspace/didChangeWatchedFiles').flatMap((m) => m.params.changes);
  assert.deepEqual(mudancas.map((c) => [path.basename(caminhoDe(c.uri)), c.type]).sort(), [['b.fk', 2], ['c.fk', 1]]);
  assert.deepEqual(recebido().filter((m) => m.method === undefined).map((r) => r.result), [[3, null], { applied: false, failureReason: 'edits need the approval of the user' }]);
  assert.equal(metodos().filter((m) => m === 'initialize').length, 1);
});

test('ligar pergunta como um comando: uma vez, mostrando o que roda; negado, nada liga; no plano, até no automático', async () => {
  poe({ 'a.fk': 'def loja\n' });
  const perguntas = [];
  const ui = (r) => ({ ...mudo, ferramenta: (t, p) => { if (p) perguntas.push(t); }, aprova: async () => r });
  const pergunta = usa('code', { action: 'definition', path: 'a.fk', symbol: 'loja' });
  let pedidos = api([pergunta]);
  await sessao().turno('oi', opcoes({ auto: () => false, ui: ui('') }));
  assert.match(saidas(pedidos[1])[0], /denied/);
  assert.ok(!ligou());
  assert.match(perguntas[0], /^consultar definição de loja · a\.fk\nLiga o servidor de linguagem de falso, que pode rodar código deste projeto[\s\S]*lsp-falso\.mjs/);
  pedidos = api([pergunta], [pergunta]);
  await sessao().turno('oi', opcoes({ auto: () => false, ui: ui('sim') }));
  assert.equal(perguntas.length, 2);
  assert.equal(saidas(pedidos[2])[0], 'a.fk:1: def loja');
  api([pergunta]);
  await sessao().turno('oi', opcoes({ planejando: true, ui: ui('') }));
  assert.equal(perguntas.length, 3);
});

for (const modo of [[], ['push']]) {
  test(`erros novos de uma edição (${modo[0] ?? 'pull'}): só os que ela criou, uma vez, no fim do passo`, async () => {
    poe({ 'a.fk': 'def loja\nERRO velho\nfim\n', 'b.fk': 'loja\nresto\n' });
    const pedidos = api(
      [usa('code', { action: 'definition', path: 'b.fk', symbol: 'loja' })],
      [usa('edit_file', { path: 'a.fk', old_text: 'def loja', new_text: 'def loja\nlinha\nERRO novo' })],
      [usa('edit_file', { path: 'a.fk', old_text: 'fim', new_text: 'fim ERRO meio' }), usa('edit_file', { path: 'a.fk', old_text: ' ERRO meio', new_text: '\nAVISO nada' }), usa('write_file', { path: 'c.fk', content: 'ERRO criado\n' }), usa('read_file', { path: 'b.fk' })],
      [usa('edit_file', { path: 'a.fk', old_text: 'linha\nERRO novo\n', new_text: '' })],
      [usa('move_file', { from: 'a.fk', to: 'd.fk' })],
      [usa('code', { action: 'diagnostics' })],
    );
    await sessao(config(...modo)).turno('oi', opcoes());
    assert.equal(saidas(pedidos[2])[0], 'a.fk: 1 replacement(s).\n\n[language server] 1 new error in the files you edited, compared with before. This is the state right now; a change that is not finished yet can cause it:\na.fk:3:1 novo (7)');
    const [um, dois, criou, leu] = saidas(pedidos[3], 4);
    assert.deepEqual([um, dois, leu], ['a.fk: 1 replacement(s).', 'a.fk: 1 replacement(s).', 'loja\nresto\n']); // o erro do meio do caminho não interessa
    assert.match(criou, /1 new error[\s\S]*c\.fk:1:1 criado/);
    assert.equal(saidas(pedidos[4])[0], 'a.fk: 1 replacement(s).');
    assert.equal(saidas(pedidos[5])[0], 'a.fk -> d.fk'); // o erro velho mudou de arquivo, não nasceu
    assert.match(saidas(pedidos[6])[0], /^2 errors and 1 warning in the 2 files you edited/);
  });
}

test('erros novos: desligados pela pessoa, e servidor lento não segura o modelo nem acusa o que já havia', async () => {
  poe({ 'a.fk': 'def loja\nERRO velho\n' });
  const passos = [[usa('code', { action: 'definition', path: 'a.fk', symbol: 'loja' })], [usa('edit_file', { path: 'a.fk', old_text: 'def loja', new_text: 'def loja ERRO novo' })]];
  let pedidos = api(...passos);
  await sessao({ ...config(), errors: false }).turno('oi', opcoes());
  assert.equal(saidas(pedidos[2])[0], 'a.fk: 1 replacement(s).');

  poe({ 'a.fk': 'def loja\nERRO velho\n' });
  let levou;
  const pausa = [usa('shell', { command: 'node -e "setTimeout(() => {}, 2500)"' })];
  pedidos = api(passos[0], () => { levou = Date.now(); return passos[1]; }, () => { levou = Date.now() - levou; return pausa; },
    [usa('edit_file', { path: 'a.fk', old_text: 'velho', new_text: 'velho\nfim' })], pausa, [usa('edit_file', { path: 'a.fk', old_text: 'fim', new_text: 'acabou' })]);
  await sessao(config('lento=2000')).turno('oi', opcoes());
  assert.equal(saidas(pedidos[2])[0], 'a.fk: 1 replacement(s).');
  assert.ok(levou >= 1400 && levou < 10_000, `${levou} ms`);
  for (const p of [pedidos[2], pedidos[4], pedidos[6]]) assert.doesNotMatch(saidas(p)[0], /velho \(7\)/);
});

test('servidor que cai: o erro diz por quê, ele volta no próximo uso, e na terceira vez fica de fora', async () => {
  poe({ 'a.fk': 'def morre\ndef loja\n' });
  const cai = [usa('code', { action: 'references', path: 'a.fk', symbol: 'morre' })];
  const pedidos = api(cai, [usa('code', { action: 'definition', path: 'a.fk', symbol: 'loja' })], cai, cai, cai);
  const avisos = [];
  const s = sessao();
  await s.turno('oi', opcoes({ ui: { ...mudo, aviso: (t) => avisos.push(t) } }));
  assert.match(saidas(pedidos[1])[0], /^Error: the language server stopped: it exited with code 3\nacabou a memória/);
  assert.equal(saidas(pedidos[2])[0], 'a.fk:2: def loja');
  assert.match(saidas(pedidos[5])[0], /is off in this conversation: it exited with code 3/);
  assert.equal(metodos().filter((m) => m === 'initialize').length, 3);
  assert.equal(avisos.filter((t) => /caiu 3 vezes/.test(t)).length, 1);
  assert.deepEqual(s.lsp.lista().map((l) => [l.id, l.estado]), [['falso', 'caiu']]);
  await s.lsp.religa(); // /lsp restart
  assert.ok(await s.lsp.pega('a.fk'));
});

test('servidor que não liga ou não existe: o modelo recebe o motivo e segue', async () => {
  poe({ 'a.fk': 'def loja\n' });
  const pedidos = api([usa('code', { action: 'definition', path: 'a.fk', symbol: 'loja' })]);
  await sessao(config('recusa')).turno('oi', opcoes());
  assert.match(saidas(pedidos[1])[0], /did not start: falta o SDK\. Use search instead/);
  const lsp = new Lsp({ servers: { falso: { command: ['nao-existe-nenhum'], extensions: ['.fk'] } } });
  assert.equal(lsp.serve(), false);
  assert.equal(lsp.liga('a.fk'), null);
  await assert.rejects(lsp.pega('a.fk'), /no language server for falso is installed/);
  assert.deepEqual(lsp.lista().map((l) => l.estado), ['falta']);
});

test('espera o servidor acabar de ler o projeto antes de perguntar', async () => {
  poe({ 'a.fk': 'def loja\n' });
  const pedidos = api([usa('code', { action: 'references', path: 'a.fk', symbol: 'loja' })]);
  const de = Date.now();
  await sessao(config('carrega=700')).turno('oi', opcoes());
  assert.ok(Date.now() - de >= 700);
  assert.match(saidas(pedidos[1])[0], /^1 line in 1 file/);
});

test('para quando ninguém usa, quando passa da memória e quando a conversa fecha, com os filhos dele', async () => {
  poe({ 'a.fk': 'def loja\n' });
  const vivo = (pid) => { try { process.kill(pid, 0); } catch { return false; } try { return fs.readFileSync(`/proc/${pid}/stat`, 'utf8').split(')').at(-1).trim()[0] !== 'Z'; } catch { return true; } }; // morto e ainda não recolhido não conta
  const some = async (pid) => { for (let i = 0; i < 200 && vivo(pid); i++) await espera(50); return !vivo(pid); };
  const avisos = [];
  const lsp = new Lsp({ ...config('filho'), memory: 100 }, { ocioso: 1e6, aviso: (t) => avisos.push(t) });
  abertos.push(lsp);
  let s = await lsp.pega('a.fk');
  assert.ok(await memoriaDe(s.processo.pid) > 10);
  await lsp.confereUso(async () => 50);
  assert.equal(lsp.vivos.length, 1);
  lsp.ocioso = 0;
  await lsp.confereUso(async () => 50);
  assert.equal(lsp.vivos.length, 0);
  assert.ok(metodos().includes('shutdown') && metodos().includes('exit'));
  lsp.ocioso = 1e6;
  s = await lsp.pega('a.fk'); // voltou sozinho
  await lsp.confereUso(async () => 900);
  assert.match(avisos[0], /passou de 100 MB/);
  await assert.rejects(lsp.pega('a.fk'), /it used 900 MB of memory/);
  await lsp.religa();
  s = await lsp.pega('a.fk');
  const [pid, filho] = [s.processo.pid, Number(fs.readFileSync(`${log}.filho`, 'utf8'))];
  lsp.fecha();
  assert.ok(await some(pid) && await some(filho));
  assert.equal(lsp.relogio, undefined);
});

// ---------- renomear ----------

const renomeia = (extra) => usa('rename_symbol', { path: 'a.fk', line: 1, symbol: 'loja', new_name: 'venda', ...extra });
const liga = [usa('code', { action: 'references', path: 'a.fk', symbol: 'loja' })];

test('renomear: mostra tudo antes, grava com CRLF e BOM, entra na ficha, e /undo desfaz', async () => {
  const antes = { 'a.fk': '\uFEFFdef loja\r\nloja😀loja\r\n', 'sub/b.fk': 'x\nloja\n' };
  poe(antes);
  const mostrou = [];
  const pedidos = api(liga, [renomeia()], [usa('write_file', { path: 'sub/b.fk', content: 'z' })]);
  const s = sessao();
  await s.turno('oi', opcoes({ auto: () => false, ui: { ...mudo, ferramenta: (t, p, c) => { if (p && c.name === 'rename_symbol') mostrou.push(t); } } }));
  assert.equal(mostrou[0], 'renomear loja para venda (4 lugares em 2 arquivos)\n*** Update File: a.fk\n@@ 1\n-def loja\n+def venda\n@@ 2\n-loja😀loja\n+venda😀venda\n*** Update File: sub/b.fk\n@@ 2\n-loja\n+venda');
  assert.equal(saidas(pedidos[2])[0], 'Renamed loja to venda: 4 places in 2 files.\nM a.fk (3)\nM sub/b.fk (1)');
  assert.deepEqual([fs.readFileSync('a.fk', 'utf8'), fs.readFileSync('sub/b.fk', 'utf8')], ['\uFEFFdef venda\r\nvenda😀venda\r\n', 'x\nvenda\n']);
  assert.match(saidas(pedidos[3])[0], /you have not read its current version/); // renomear não é ter lido
  assert.deepEqual({ ...s.registro.mudados }, { 'a.fk': 'edited', 'sub/b.fk': 'edited' });
  assert.deepEqual((await s.desfaz()).feitos.sort(), ['a.fk', 'sub/b.fk']);
  assert.deepEqual([fs.readFileSync('a.fk', 'utf8'), fs.readFileSync('sub/b.fk', 'utf8')], Object.values(antes));
});

test('renomear: negado não muda nada; sem servidor ligado pede para perguntar antes; no plano, não', async () => {
  poe({ 'a.fk': 'def loja\n' });
  let pedidos = api([renomeia()], liga, [renomeia()]);
  await sessao().turno('oi', opcoes({ auto: () => false, ui: { ...mudo, aprova: async (_, __, c) => (c.name === 'code' ? 'sim' : 'use outro nome') } }));
  assert.match(saidas(pedidos[1])[0], /is not running yet: call code/);
  assert.match(saidas(pedidos[3])[0], /denied this action\. They said: use outro nome/);
  pedidos = api([renomeia()]);
  await sessao().turno('oi', opcoes({ planejando: true }));
  assert.match(saidas(pedidos[1])[0], /plan mode is on/);
  assert.equal(fs.readFileSync('a.fk', 'utf8'), 'def loja\n');
});

test('renomear: arquivo de dependência, mudança no meio da pergunta, e o que não é deste agente ficam de fora', async () => {
  poe({ 'a.fk': 'def loja\n', 'node_modules/x/i.fk': 'loja\n' });
  let pedidos = api(liga, [renomeia()]);
  await sessao().turno('oi', opcoes());
  assert.match(saidas(pedidos[2])[0], /would change node_modules\/x\/i\.fk/);
  fs.rmSync('node_modules', { recursive: true });

  poe({ 'b.fk': 'loja\n' });
  pedidos = api(liga, [renomeia()]);
  await sessao().turno('oi', opcoes({ auto: () => false, ui: { ...mudo, aprova: async (_, __, c) => { if (c.name === 'rename_symbol') fs.appendFileSync('b.fk', 'sua linha\n'); return 'sim'; } } }));
  assert.match(saidas(pedidos[2])[0], /b\.fk changed while the rename was being decided\. Nothing was changed/);
  assert.equal(fs.readFileSync('a.fk', 'utf8'), 'def loja\n');

  // um agente do time: divide os servidores do líder, e a renomeação que sai dos arquivos dele é recusada inteira
  const lider = sessao();
  lider.comLsp = true;
  const agente = (papel) => new Sessao({ pai: lider, agente: { nome: 'x', papel, arquivos: ['a.fk'] }, extras: {} });
  const [faz, le] = [agente('implement'), agente('explore')];
  abertos.push(faz, le);
  assert.equal(faz.lsp, lider.lsp);
  lider.turnoAtual = {}; lider.opcoes = opcoes();
  pedidos = api(liga, [renomeia()]);
  await faz.turno('oi', opcoes());
  assert.match(saidas(pedidos[2])[0], /b\.fk is not in the files you were given/);
  assert.equal(fs.readFileSync('a.fk', 'utf8'), 'def loja\n');
  pedidos = api(liga, [renomeia()]);
  await le.turno('oi', opcoes());
  assert.match(saidas(pedidos[1])[0], /^2 lines in 2 files/);
  assert.match(saidas(pedidos[2])[0], /unknown tool: rename_symbol/);
});

test('um hook que protege um arquivo vê todos os que a renomeação alcança', async () => {
  poe({ 'a.fk': 'def loja\n', 'sub/b.fk': 'loja\n' });
  const [script, visto] = [path.join(raiz, 'guarda.mjs'), path.join(raiz, 'visto.txt')];
  fs.writeFileSync(script, `import fs from 'node:fs';\nconst e = JSON.parse(fs.readFileSync(0, 'utf8'));\nfs.appendFileSync(${JSON.stringify(visto)}, JSON.stringify(e.tool_input) + '\\n');\nif (e.tool_input.file_path.endsWith('b.fk')) { console.error('b.fk é protegido'); process.exit(2); }\n`);
  gravaJson(path.join(PASTA, 'hooks.json'), { hooks: { PreToolUse: [{ matcher: 'Edit', hooks: [{ type: 'command', command: process.execPath, args: [script] }] }] } });
  const pedidos = api(liga, [renomeia()]);
  const s = new Sessao({ extras: { lsp: config(), hooks: new Hooks() } });
  abertos.push(s);
  await s.turno('oi', opcoes());
  fs.rmSync(path.join(PASTA, 'hooks.json'));
  assert.match(saidas(pedidos[2])[0], /blocked by a hook[\s\S]*b\.fk é protegido/);
  assert.deepEqual(fs.readFileSync(visto, 'utf8').trim().split('\n').map((l) => JSON.parse(l)).map((x) => [path.basename(x.file_path), x.old_string, x.new_string]).sort(), [['a.fk', 'def loja', 'def venda'], ['b.fk', 'loja', 'venda']]);
  assert.equal(fs.readFileSync('a.fk', 'utf8'), 'def loja\n');
});

test('segredo do .env não sai nas respostas nem na edição mostrada, e fica inteiro no arquivo', async () => {
  const segredo = 'sk-abcdefghij0123456789abcdefghij';
  poe({ '.env': `CHAVE_API=${segredo}\n`, 'a.fk': `def loja ${'x'.repeat(140)} ${segredo}\nERRO ruim ${segredo}\n` });
  const mostrou = [];
  const pedidos = api(liga, [usa('code', { action: 'diagnostics', path: 'a.fk' })], [renomeia()]);
  await sessao().turno('oi', opcoes({ ui: { ...mudo, ferramenta: (t) => mostrou.push(t) } }));
  assert.doesNotMatch(JSON.stringify([pedidos, mostrou]), /sk-abc/);
  assert.match(saidas(pedidos[2])[0], /ruim <SECRET:CHAVE_API>/);
  assert.match(fs.readFileSync('a.fk', 'utf8'), new RegExp(`^def venda x+ ${segredo}\n`));
});

test('a ficha lê os arquivos de uma renomeação', () => {
  const r = new Registro();
  r.anota({ type: 'function_call', call_id: '1', name: 'rename_symbol', arguments: '{"path":"a b.fk"}' });
  r.anota({ type: 'function_call_output', call_id: '1', output: 'Renamed a to b: 2 places in 1 file.\nM pasta (1)/a b.fk (2)' });
  assert.deepEqual({ ...r.mudados }, { 'pasta (1)/a b.fk': 'edited' });
});

// ---------- /lsp ----------

test('/lsp: mostra, para, desliga, acrescenta e guarda', async () => {
  const { menuLsp } = await import('../src/tela/lsp-tela.mjs');
  poe({ 'a.fk': 'def loja\n' });
  const s = sessao();
  const salvos = [];
  const t = { sessao: s, extras: {}, salva: (c) => salvos.push(structuredClone(c)), avisos: [], poe(tipo, x) { this.avisos.push(`${tipo}: ${x}`); }, menuLsp(arg, e) { return menuLsp(this, arg, e); } };
  let menu;
  const escolhe = (titulo, itens, _, fn) => { menu = { titulo, itens, usa: (rotulo) => fn(itens.find((i) => i.rotulo === rotulo).valor) }; };
  await s.lsp.pega('a.fk');
  await t.menuLsp('', escolhe);
  assert.match(menu.itens.find((i) => i.rotulo === 'falso').detalhe, /^ligado · /);
  await menu.usa('falso'); await menu.usa('Parar');
  assert.equal(s.lsp.vivos.length, 0);
  await t.menuLsp('', escolhe); await menu.usa('falso'); await menu.usa('Não usar');
  assert.equal(salvos.at(-1).lsp.servers.falso.enabled, false);
  await assert.rejects(s.lsp.pega('a.fk'), /no language server is known/);
  await t.menuLsp('', escolhe); await menu.usa('falso'); await menu.usa('Voltar a usar');
  assert.ok(salvos.at(-1).lsp.servers.falso.command && s.lsp.liga('a.fk') === null); // já tinha sido aprovado nesta conversa
  await t.menuLsp('add .zig .zon zls --x', escolhe);
  assert.deepEqual(salvos.at(-1).lsp.servers.zig, { extensions: ['.zig', '.zon'], command: ['zls', '--x'] });
  await t.menuLsp('add zls', escolhe); assert.match(t.avisos.at(-1), /^erro: Uso: \/lsp add/);
  await t.menuLsp('errors off', escolhe); assert.deepEqual([s.lsp.avisaErros, salvos.at(-1).lsp.errors], [false, false]);
  await t.menuLsp('xyz', escolhe); assert.match(t.avisos.at(-1), /Não conheço/);
  await t.menuLsp('off', escolhe); assert.equal(new Lsp(t.extras.lsp).serve(), false);
});
