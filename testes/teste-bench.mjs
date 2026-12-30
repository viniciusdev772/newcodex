// newcodex bench e /best: cópias que não alcançam o projeto, tentativas em processos próprios, a conferência que decide e a volta para o projeto.
import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { after, beforeEach, test } from 'node:test';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { pathToFileURL } from 'node:url';

const raiz = fs.realpathSync(fs.mkdtempSync(path.join(os.tmpdir(), 'newcodex-b-')));
process.env.USERPROFILE = process.env.HOME = path.join(raiz, 'casa');
process.env.TMPDIR = process.env.TEMP = process.env.TMP = path.join(raiz, 'tmp');
fs.mkdirSync(process.env.TMPDIR);
const daqui = process.cwd();
after(() => { process.chdir(daqui); fs.rmSync(raiz, { recursive: true, force: true, maxRetries: 10, retryDelay: 300 }); });
globalThis.WebSocket = undefined;
globalThis.fetch = async () => { throw new Error('o processo do teste não fala com modelo'); };
const { PASTA, gravaJson } = await import('../src/provedores/auth.mjs');
const { Sessao } = await import('../src/agente/agente.mjs');
const { abreCopia, varreCopias } = await import('../src/ferramentas/copias.mjs');
const { Fotos } = await import('../src/ferramentas/fotos.mjs');
const { ignoradas } = await import('../src/ferramentas/ferramentas.mjs');
const bench = await import('../src/agente/bench.mjs');
const { comandoBench } = await import('../src/agente/bench-cli.mjs');
const melhor = await import('../src/agente/melhor.mjs');
const { tenta } = await import('../src/agente/tentativa.mjs');
const { Tui } = await import('../src/tela/tui.mjs');
assert.ok(PASTA.startsWith(raiz), 'o teste não pode tocar no login real');

// O modelo falso dos processos das tentativas: o que cada um faz depende do slug e de quantas respostas de ferramenta já recebeu.
const LOG = path.join(raiz, 'log.jsonl');
const falso = path.join(raiz, 'falso.mjs');
fs.writeFileSync(falso, `import fs from 'node:fs';
globalThis.WebSocket = undefined;
const usa = (name, args) => ({ type: 'function_call', call_id: String(Math.random()), name, arguments: JSON.stringify(args) });
const troca = (new_text) => [[usa('read_file', { path: 'soma.js' })], [usa('edit_file', { path: 'soma.js', old_text: 'a - b', new_text })], [usa('shell', { command: 'node soma.js' })]];
const REAL = process.env.TESTE_REAL ?? '';
const FAZ = {
  bom: troca('a + b'), outro: troca('b + a'), ruim: troca('a * b'), parado: [],
  lento: [[usa('shell', { command: 'node -e "setTimeout(() => {}, 60000)"' })]],
  laco: Array.from({ length: 12 }, () => [usa('read_file', { path: 'soma.js' })]),
  fuga: [[usa('read_file', { path: REAL + '/soma.js' }), usa('read_file', { path: 'node_modules/dep/index.js' })], [usa('write_file', { path: '../../fora.txt', content: 'x' })], [usa('edit_file', { path: 'node_modules/dep/index.js', old_text: '3', new_text: '4' })],
    [usa('shell', { command: 'node ' + REAL + '/soma.js' })], [usa('run_program', { code: 'text(await tools.read_file({ path: ' + JSON.stringify(REAL + '/soma.js') + ' }))' })],
    [usa('shell', { command: 'git remote; git log --format=%s; git status --short' })], [usa('list_dir', { path: '.', depth: 1 })], [usa('list_dir', { path: '.newcodex' })], [usa('read_file', { path: '.env' })]],
};
globalThis.fetch = async (_, o) => {
  const corpo = JSON.parse(o.body);
  if (corpo.model === 'semcota') return new Response(JSON.stringify({ error: { code: 'subscription_sharing_usage_limit_exceeded', message: 'x' } }), { status: 429 });
  const n = corpo.input.filter((i) => i.type?.endsWith('_call_output')).length;
  fs.appendFileSync(${JSON.stringify(LOG)}, JSON.stringify({ modelo: corpo.model, esforco: corpo.reasoning?.effort, pasta: process.cwd(), ferramentas: JSON.stringify(corpo.tools), input: corpo.input }) + '\\n');
  let passo = 0;
  for (let feitas = 0; feitas < n; passo++) feitas += (FAZ[corpo.model][passo] ?? [1]).length;
  const itens = (FAZ[corpo.model][passo] ?? [{ type: 'message', role: 'assistant', content: [{ type: 'output_text', text: 'feito por ' + corpo.model }] }]).map((i) => (i.name === 'run_program' ? { type: 'custom_tool_call', call_id: i.call_id, name: i.name, input: JSON.parse(i.arguments).code } : i));
  const evs = [...itens.map((item) => ({ type: 'response.output_item.done', item })), { type: 'response.completed', response: { model: corpo.model, usage: { input_tokens: 1000, input_tokens_details: { cached_tokens: 400 }, output_tokens: 50 } } }];
  return new Response(evs.map((e) => 'data: ' + JSON.stringify(e) + '\\n\\n').join(''));
};
`);
process.env.NODE_OPTIONS = `--import=${pathToFileURL(falso).href}`;

const git = (...a) => execFileSync('git', ['-c', 'user.name=x', '-c', 'user.email=x@x', '-c', 'commit.gpgsign=false', ...a], { encoding: 'utf8', stdio: ['ignore', 'pipe', 'pipe'] }).trim();
const SEGREDO = 'segredo-comprido-da-pessoa-0123456789';
const TESTE = "const assert = require('assert'); assert.equal(require('./soma.js')(1, 2), require('dep'));\n";
const ERRADA = 'module.exports = (a, b) => a - b;\n';
const CERTA = 'module.exports = (a, b) => a + b;\n';
const m = (slug) => ({ slug, esforcos: ['low', 'high'], padrao: 'low' });
const copias = () => fs.readdirSync(process.env.TMPDIR).filter((f) => f.startsWith('newcodex-copia-'));
const pedidos = () => fs.readFileSync(LOG, 'utf8').trim().split('\n').map((l) => JSON.parse(l));

let n = 0;
beforeEach(() => {
  const p = path.join(raiz, `p${n++}`);
  fs.mkdirSync(path.join(p, 'node_modules/dep'), { recursive: true });
  process.chdir(p);
  process.env.TESTE_REAL = p.replaceAll('\\', '/');
  fs.rmSync(LOG, { force: true });
  gravaJson(path.join(PASTA, 'auth.json'), { client_id: 'c', access_token: 'a', refresh_token: 'r', expira: Date.now() + 3.6e6 });
  fs.writeFileSync('node_modules/dep/index.js', 'module.exports = 3;');
  fs.writeFileSync('.gitignore', 'node_modules/\n.env\n');
  fs.writeFileSync('.env', `CHAVE=${SEGREDO}`);
  fs.writeFileSync('soma.js', ERRADA);
  fs.writeFileSync('package.json', '{"scripts":{"test":"node soma.test.js"}}');
  fs.writeFileSync('soma.test.js', '');
  git('init', '-q'); git('add', '.'); git('commit', '-qm', 'começo');
  git('remote', 'add', 'origin', 'https://exemplo.invalid/x.git');
});
/** O commit que conserta a soma e traz o teste. */
const conserta = () => { fs.writeFileSync('soma.js', CERTA); fs.writeFileSync('soma.test.js', TESTE); git('commit', '-qam', 'Corrige a soma: era subtração'); return git('rev-parse', 'HEAD'); };
async function projeto() { const fotos = new Fotos(path.join(raiz, `fotos-${n}`), ignoradas()); return { fotos, foto: await fotos.tira() }; }

test('cópia: tem as dependências e o .env, um Git próprio sem remoto nem histórico, e apagá-la não toca no projeto', async () => {
  fs.mkdirSync('pacotes/meu', { recursive: true }); fs.writeFileSync('pacotes/meu/index.js', '1');
  fs.mkdirSync('node_modules/@eu'); fs.symlinkSync(path.resolve('pacotes/meu'), 'node_modules/@eu/meu', 'junction');
  fs.mkdirSync('node_modules/.cache');
  const c = await abreCopia(await projeto());
  const em = (...p) => path.join(c.pasta, ...p);
  assert.equal(fs.readFileSync(em('node_modules/dep/index.js'), 'utf8'), 'module.exports = 3;');
  assert.equal(fs.realpathSync(em('node_modules/@eu/meu')), fs.realpathSync(em('pacotes/meu'))); // o pacote do repositório é o da cópia
  assert.ok(!fs.existsSync(em('node_modules/.cache')));
  assert.equal(fs.readFileSync(em('.env'), 'utf8'), `CHAVE=${SEGREDO}`);
  const la = (...a) => execFileSync('git', a, { cwd: c.pasta, encoding: 'utf8' }).trim();
  assert.deepEqual([la('remote'), la('log', '--format=%s'), la('status', '--short')], ['', 'start', '']);
  // Um "npm ci" esvazia node_modules item por item.
  for (const f of fs.readdirSync(em('node_modules'))) fs.rmSync(em('node_modules', f), { recursive: true, force: true });
  assert.ok(fs.existsSync('node_modules/dep/index.js'));
  assert.equal(c.fecha(), true);
  assert.deepEqual([copias(), fs.existsSync('pacotes/meu/index.js'), fs.existsSync('node_modules/dep/index.js')], [[], true, true]);
});

test('cópias tiradas ao mesmo tempo, como no bench --parallel: todas inteiras', async () => {
  for (let i = 0; i < 200; i++) fs.writeFileSync(`f${i}.txt`, `${i}`);
  const p = await projeto();
  const quantos = fs.readdirSync('.').filter((f) => f !== '.git').length;
  for (let vez = 0; vez < 4; vez++) {
    const cs = await Promise.all(Array.from({ length: 4 }, () => abreCopia(p)));
    try { assert.deepEqual(cs.map((c) => fs.readdirSync(c.pasta).filter((f) => f !== '.git').length), Array(4).fill(quantos)); } finally { cs.forEach((c) => c.fecha()); }
  }
});

test('a sobra de um NewCodex que morreu é apagada; a de um vivo, não', async () => {
  const c = await abreCopia(await projeto());
  varreCopias();
  assert.equal(copias().length, 1);
  const dono = path.join(c.raiz, 'dono.json');
  fs.writeFileSync(dono, JSON.stringify({ ...JSON.parse(fs.readFileSync(dono, 'utf8')), pid: 2 ** 30 }));
  varreCopias();
  assert.deepEqual([copias(), fs.existsSync('node_modules/dep/index.js')], [[], true]);
});

test('tentativa: o agente não alcança o projeto de verdade, nem por programa, nem pelo Git', async () => {
  const copia = await abreCopia(await projeto());
  const r = await tenta({ copia, pedido: 'x', modelo: m('fuga'), ms: 60_000, web: false });
  assert.equal(r.estado, 'ok');
  const { input, ferramentas, pasta } = pedidos().at(-1);
  const s = input.filter((i) => i.type?.endsWith('_call_output')).map((i) => (typeof i.output === 'string' ? i.output : JSON.stringify(i.output)));
  assert.match(s[0], /outside this copy/);
  assert.match(s[1], /module\.exports = 3/); // a dependência ligada pode ser lida
  assert.match(s[2], /outside this copy/);
  assert.match(s[3], /outside this copy/); // mas não mudada
  assert.match(s[4], /names the folder of the original project/);
  assert.match(s[5], /outside this copy/);
  assert.match(s[6], /^start\n+\[exit code 0\]/);
  assert.ok(!s[7].includes('.newcodex'));
  assert.ok(!pasta.startsWith(process.cwd()) && !JSON.stringify(input.filter((i) => i.role === 'developer')).includes(process.env.TESTE_REAL));
  assert.ok(!ferramentas.includes('web_search'));
  assert.ok(s.at(-1).includes('<SECRET:CHAVE>') && !JSON.stringify(pedidos()).includes(SEGREDO)); // o cofre vale na cópia
  assert.deepEqual(r.arquivos, []);
  assert.equal(fs.readFileSync('node_modules/dep/index.js', 'utf8'), 'module.exports = 3;');
  assert.deepEqual(fs.existsSync(path.join(PASTA, 'sessoes')) ? fs.readdirSync(path.join(PASTA, 'sessoes')) : [], []); // não deixa conversa para trás
  copia.fecha();
});

test('tentativa: o prazo para o agente, e o Esc também; o laço conta contra o modelo e a cota não', async () => {
  const p = await projeto();
  const faz = async (slug, extra) => { const copia = await abreCopia(p); try { return await tenta({ copia, pedido: 'x', modelo: m(slug), ms: 60_000, comando: 'node soma.js', ...extra }); } finally { assert.equal(copia.fecha(), true); } };
  const lento = await faz('lento', { ms: 2500 });
  assert.deepEqual([lento.estado, lento.conferencia, lento.gasto.pedidos], ['tempo', undefined, 1]);
  const esc = new AbortController();
  const parando = faz('lento', { sinal: esc.signal, avisa: (x) => { if (x.fazendo) esc.abort(); } });
  assert.equal((await parando).estado, 'parou');
  const laco = await faz('laco');
  assert.equal(laco.estado, 'perdido');
  assert.equal(laco.conferencia.passou, true); // quem decide é a conferência
  const cota = await faz('semcota');
  assert.deepEqual([cota.estado, cota.limite, cota.conferencia], ['fora', true, undefined]);
});

test('bench add: parte de antes do commit, esconde os testes dele e prova que a tarefa separa', async () => {
  const sha = conserta();
  const escrito = [];
  const roda = (args, op = {}) => comandoBench(args, op, { prepara: async () => ({}), escreve: (l) => escrito.push(l), mostra() {} });
  await roda(['add', 'HEAD']);
  const { tasks: [t] } = JSON.parse(fs.readFileSync(bench.TAREFAS, 'utf8'));
  assert.deepEqual(t, { name: `${sha.slice(0, 7)}-corrige-a-soma-era-subtracao`, request: 'Corrige a soma: era subtração', check: 'npm test', from: git('rev-parse', 'HEAD^'), hidden: ['soma.test.js'], hiddenFrom: sha });
  assert.match(escrito.join('\n'), /falha antes do commit e passa com ele/);
  await assert.rejects(roda(['add', 'HEAD']), /Já existe uma tarefa/);
  await assert.rejects(roda(['add', 'HEAD~1']), /primeiro commit/);
  await assert.rejects(roda(['add', '--all']), /Não achei o commit/);
  escrito.length = 0;
  await roda(['add', 'HEAD'], { name: 'fraca', check: 'node soma.js' });
  assert.match(escrito.join('\n'), /já passa antes do commit/);
  assert.equal(bench.leTarefas().length, 2);
  assert.deepEqual([git('status', '--short'), copias()], ['?? .newcodex/', []]);
});

test('bench: roda em cópias, decide pela conferência, esconde o teste, salva o JSON e não muda o projeto', async () => {
  conserta();
  const nada = { escreve() {}, mostra() {} };
  await comandoBench(['add', 'HEAD'], { name: 'soma' }, { ...nada });
  const escrito = [];
  const mostrado = [];
  const prepara = async () => ({ lista: [m('bom'), m('ruim'), m('semcota')], modelo: m('bom') });
  const saida = path.join(raiz, 'saida.json');
  const fala = { prepara, escreve: (l) => escrito.push(l), mostra: (l) => mostrado.push(l) };
  await comandoBench([], { models: 'bom:high', runs: '1' }, { ...fala, confirma: async () => false });
  assert.deepEqual([escrito, fs.existsSync(LOG)], [['Nada foi gasto.'], false]);
  await comandoBench([], { models: 'bom:high,ruim', runs: '2', parallel: '2', out: saida }, { ...fala, confirma: async () => true });
  assert.match(mostrado.join('\n'), /4 execuções: 1 tarefas × 2 modelos × 2 vezes[\s\S]*20min e 500 mil tokens[\s\S]*2,0 mi tokens/);
  const { runs, baseline } = JSON.parse(fs.readFileSync(saida, 'utf8'));
  assert.deepEqual(baseline, { soma: 'fail' });
  assert.deepEqual(runs.map((r) => `${r.model} ${r.result}`).sort(), ['bom:high pass', 'bom:high pass', 'ruim:low fail', 'ruim:low fail']);
  assert.deepEqual([runs[0].tokens, runs[0].steps, runs[0].usage, runs[0].files], [2600, 4, { input: 4000, cached: 1600, output: 200 }, ['soma.js']]);
  assert.match(runs[0].diff, /-module\.exports = \(a, b\) => a - b;/);
  const texto = escrito.at(-2) + escrito.at(-3);
  assert.match(escrito.join('\n'), /bom:high\s+2\/2 \(100%\)[\s\S]*ruim:low\s+0\/2 \(0%\)[\s\S]*AMOSTRA PEQUENA DEMAIS/, texto);
  // O agente partiu do código de antes, sem ver o teste final nem a lista de tarefas.
  const visto = JSON.stringify(pedidos().map((p) => p.input));
  assert.ok(visto.includes('Corrige a soma') && !visto.includes('assert.equal') && !visto.includes('bench.json'));
  assert.equal(pedidos()[0].esforco === 'high' || pedidos()[0].esforco === 'low', true);
  assert.deepEqual([fs.readFileSync('soma.js', 'utf8'), git('status', '--short'), copias()], [CERTA, '?? .newcodex/', []]);
  // Sem cota, para: o resto falharia igual, e nada disso conta contra o modelo.
  escrito.length = 0;
  await comandoBench([], { models: 'semcota', runs: '3', yes: true, out: saida }, fala);
  assert.equal(JSON.parse(fs.readFileSync(saida, 'utf8')).runs.length, 1);
  assert.match(escrito.join('\n'), /Fora da conta[\s\S]*Nenhuma execução valeu[\s\S]*Parei antes do fim/);
  process.exitCode = 0;
});

test('bench: tarefa manual sem commit parte do projeto de agora, sem os arquivos escondidos; defeito no arquivo diz onde', async () => {
  fs.writeFileSync('soma.test.js', TESTE);
  const grava = (t) => { fs.mkdirSync('.newcodex', { recursive: true }); fs.writeFileSync(bench.TAREFAS, JSON.stringify({ tasks: t })); };
  const tarefa = { name: 'a', request: 'conserte', check: 'npm test', hidden: ['soma.test.js'] };
  grava([tarefa]);
  const planos = [];
  const r = await bench.corre({ tarefas: bench.leTarefas(), candidatos: [{ modelo: m('bom') }], ms: 60_000, confirma: async (p) => planos.push(p) });
  assert.deepEqual([r.runs[0].result, r.mudou], ['pass', []]);
  assert.ok(!JSON.stringify(pedidos().map((p) => p.input)).includes('soma.test.js/'));
  assert.ok(!JSON.stringify(pedidos()[0].input).includes('\\n  soma.test.js'));
  for (const [t, erro] of [[{ ...tarefa, check: '' }, /a: falta "check"/], [{ ...tarefa, hidden: ['../x'] }, /dentro do projeto/], [{ request: 'x' }, /tarefa 1: falta "name"/]]) { grava([t]); assert.throws(() => bench.leTarefas(), erro); }
  grava([tarefa, tarefa]); assert.throws(() => bench.leTarefas(), /outra tarefa com este nome/);
  grava([{ ...tarefa, from: 'nada' }]);
  await assert.rejects(bench.corre({ tarefas: bench.leTarefas(), candidatos: [{ modelo: m('bom') }], ms: 1000, confirma: async () => true }), /não achei o commit nada/);
});

test('contas: Fisher, amostra pequena, falha de fora não conta, e o modelo com ":" no nome', () => {
  assert.ok(Math.abs(bench.fisher(3, 3, 0, 3) - 0.1) < 1e-9);
  assert.ok(Math.abs(bench.fisher(8, 10, 2, 10) - 0.0230) < 1e-3);
  const runs = (model, passa, n, extra = []) => [...Array.from({ length: n }, (_, i) => ({ model, result: i < passa ? 'pass' : 'fail', ms: 1, tokens: 1, dollars: 0, steps: 1 })), ...extra.map((result) => ({ model, result, ms: 0, tokens: 0, dollars: 0, steps: 0 }))];
  const de = (...l) => bench.resume(l.flat());
  assert.match(bench.conclusao(de(runs('a', 3, 3), runs('b', 0, 3))), /^AMOSTRA PEQUENA/);
  assert.match(bench.conclusao(de(runs('a', 10, 10), runs('b', 2, 10), runs('c', 9, 10))), /^a \(10\/10\) passa mais que b \(2\/10\)[^\n]*\nAMOSTRA PEQUENA[^\n]*c \(9\/10\)/);
  assert.match(bench.conclusao(de(runs('a', 2, 2), runs('b', 2, 2))), /Todos passaram/);
  assert.match(bench.conclusao(de(runs('a', 0, 2), runs('b', 0, 2))), /Ninguém passou/);
  assert.deepEqual(de(runs('a', 1, 1, ['error', 'timeout'])).map((l) => [l.n, l.passou, l.fora, l.tempo]), [[2, 1, 1, 1]]);
  const lista = [{ slug: 'x/y:free', esforcos: [] }, m('a')];
  assert.deepEqual(bench.leModelos('x/y:free, a:high,a', lista).map((c) => [c.modelo.slug, c.esforco]), [['x/y:free', undefined], ['a', 'high'], ['a', undefined]]);
  assert.throws(() => bench.leModelos('a:max', lista), /low, high/);
  assert.throws(() => bench.leModelos('z', lista), /Modelo desconhecido/);
  const x = (vez) => ({ tarefa: { name: 't' }, modelo: m('a'), vez });
  assert.deepEqual(bench.estimativa([x(1), x(2)], { ms: 100, paralelo: 2 }, [{ task: 't', model: 'a:low', tokens: 10, dollars: 0, ms: 50 }]), { tokens: 20, dolares: 0, ms: 50, conhecidas: 2 });
});

test('/best: lê o pedido, divide o limite e só aceita juízo no formato', () => {
  assert.deepEqual(melhor.lePedido('3 --models a:low,b --check "npm test -- x" conserte\no "login"'), { n: 3, models: 'a:low,b', check: 'npm test -- x', pedido: 'conserte\no "login"' });
  assert.deepEqual(melhor.lePedido('2 --checar tudo'), { n: 2, pedido: '--checar tudo' });
  for (const ruim of ['', '5 x', '2', 'conserte', '2 --check "sem fim']) assert.throws(() => melhor.lePedido(ruim), /Use \/best/);
  assert.deepEqual(melhor.parteDe({ tipo: 'tokens', valor: 100_000 }, 3), { tipo: 'tokens', valor: 33_333 });
  assert.equal(melhor.leJuizo('BEST: 2\nmenor', [{ i: 0 }, { i: 1 }]).i, 1);
  assert.equal(melhor.leJuizo('BEST: 3', [{ i: 0 }, { i: 1 }]), null);
  assert.equal(melhor.leJuizo('acho que a 2', [{ i: 0 }, { i: 1 }]), null);
});

/** Uma tela sem terminal, que responde aos menus pelo rótulo. */
function tela(extra, ...respostas) {
  const tui = new Tui({ lista: [m('bom'), m('outro'), m('ruim')], modelo: m('bom'), auto: false, salva() {}, ...extra });
  tui.pede = function pede() {
    if (!this.menu || this.menu.visto) return;
    this.menu.visto = true;
    const { menu } = this;
    queueMicrotask(() => {
      const r = respostas.shift();
      const item = menu.itens.find((i) => i.rotulo.startsWith(r));
      assert.ok(item, `${menu.titulo}: ${menu.itens.map((i) => i.rotulo).join(' | ')} (queria ${r})`);
      menu.escolhe(item);
    });
  };
  tui.listaArquivos = async () => {};
  tui.sessao = new Sessao();
  tui.dito = () => tui.blocos.map((b) => `${b.tipo}: ${b.texto}`).join('\n');
  return tui;
}

test('/best: só a tentativa escolhida entra no projeto, vai para a conversa como resposta, e o /undo volta', async () => {
  fs.writeFileSync('soma.test.js', TESTE);
  const tui = tela({}, 'Começar', 'Pedir a um modelo', 'Ver o diff da 3', 'Aplicar a 3');
  const { sessao } = tui;
  let comparou;
  sessao.compara = async (_, instrucoes, texto) => { comparou = instrucoes === melhor.JULGAR && texto; return 'BEST: 3\nmais claro'; };
  await tui.comando('/best 3 --models bom:low,ruim:low,outro:high --check "npm test" conserte a soma');
  assert.equal(fs.readFileSync('soma.js', 'utf8'), 'module.exports = (a, b) => b + a;\n', tui.dito());
  assert.match(tui.dito(), /1\. bom:low: ✓ passou na conferência[\s\S]*2\. ruim:low: ✗ não passou na conferência \(exit code 1\)[\s\S]*3\. outro:high: ✓/);
  assert.match(comparou, /# The request\nconserte a soma\n\n# Attempt 1\nCheck `npm test`: exit code 0[\s\S]*\+module[\s\S]*# Attempt 3/);
  assert.ok(!comparou.includes('Attempt 2')); // a que falhou não concorre
  assert.match(tui.dito(), /ficaria com a 3\.\nmais claro[\s\S]*Diff da tentativa 3/);
  const [pedido, nota, resposta] = sessao.historico.slice(-3);
  assert.deepEqual([pedido.role, pedido.content, nota.role, resposta.role, resposta.content[0].text], ['user', 'conserte a soma', 'developer', 'assistant', 'feito por outro']);
  assert.ok(!nota.content.includes('feito por'));
  assert.equal(sessao.gasto.pedidos, 12);
  assert.match(sessao.turnos[0].conta.texto(), /tokens/);
  assert.deepEqual(copias(), []);
  const r = await sessao.desfaz();
  assert.deepEqual([r.feitos, r.pedido, fs.readFileSync('soma.js', 'utf8'), sessao.historico.some((i) => i.role === 'user')], [['soma.js'], 'conserte a soma', ERRADA, false]);
  sessao.fecha();
});

test('/best: com o automático e uma só aprovada, é ela; descartar ou desistir deixa tudo como estava', async () => {
  fs.writeFileSync('soma.test.js', TESTE);
  const auto = tela({ auto: true }, 'Começar');
  await auto.comando('/best 2 --models bom,ruim --check "npm test" conserte');
  assert.equal(fs.readFileSync('soma.js', 'utf8'), CERTA, auto.dito());
  auto.sessao.fecha();
  fs.writeFileSync('soma.js', ERRADA);
  const nada = tela({}, 'npm test', 'Começar', 'Descartar');
  await nada.comando('/best 2 --models ruim conserte'); // a conferência foi perguntada
  assert.match(nada.dito(), /Nada foi aplicado/);
  assert.deepEqual([fs.readFileSync('soma.js', 'utf8'), nada.sessao.historico], [ERRADA, []]);
  nada.sessao.fecha();
  fs.rmSync(LOG);
  const desiste = tela({}, 'Desistir');
  await desiste.comando('/best 2 --check x conserte');
  assert.deepEqual([fs.existsSync(LOG), copias()], [false, []]);
  desiste.sessao.fecha();
});

test('/best: o Esc para todas e não deixa cópia; no modo plano não roda', async () => {
  const tui = tela({ lista: [m('lento')], modelo: m('lento') }, 'Começar');
  const muda = tui.muda.bind(tui);
  tui.muda = (b, campos) => { muda(b, campos); if (campos.andamento) tui.controle?.abort(); };
  await tui.comando('/best 2 --check x conserte');
  assert.match(tui.dito(), /Interrompido/);
  assert.deepEqual([copias(), fs.readFileSync('soma.js', 'utf8')], [[], ERRADA]);
  tui.planejando = true;
  await tui.comando('/best 2 conserte');
  assert.match(tui.dito(), /No modo plano nada muda/);
  tui.sessao.fecha();
});

test('adota: recusa se o arquivo mudou aqui no meio, mesmo um que o Git ignora, e não aplica pela metade', async () => {
  const s = new Sessao();
  const antes = await s.fotos.tira();
  const pasta = path.join(raiz, `feita-${n}`);
  fs.mkdirSync(pasta);
  for (const [f, t] of [['soma.js', CERTA], ['novo.js', '1'], ['.env', 'B=2']]) fs.writeFileSync(path.join(pasta, f), t);
  const base = { pedido: 'x', nota: 'n', resposta: 'r', antes, pasta, modelo: m('bom') };
  fs.writeFileSync('soma.js', '// seu\n');
  await assert.rejects(s.adota({ ...base, mudancas: [{ tipo: 'A', path: 'novo.js' }, { tipo: 'M', path: 'soma.js' }] }), /mudaram no projeto[^:]*: soma\.js/);
  await assert.rejects(s.adota({ ...base, mudancas: [{ tipo: 'A', path: '.env' }] }), /: \.env/);
  await assert.rejects(s.adota({ ...base, mudancas: [{ tipo: 'A', path: 'sumiu.js' }] }), /não é um arquivo comum/);
  assert.deepEqual([fs.readFileSync('soma.js', 'utf8'), fs.existsSync('novo.js'), s.turnos.length, s.historico.length], ['// seu\n', false, 0, 0]);
  const { outros } = await s.adota({ ...base, mudancas: [{ tipo: 'A', path: 'novo.js' }, { tipo: 'D', path: 'soma.test.js' }] });
  assert.deepEqual([outros, fs.readFileSync('novo.js', 'utf8'), fs.existsSync('soma.test.js')], [['soma.js'], '1', false]);
  await s.desfaz();
  assert.deepEqual([fs.existsSync('novo.js'), fs.existsSync('soma.test.js'), fs.readFileSync('soma.js', 'utf8')], [false, true, '// seu\n']); // o seu continua
  s.fecha();
});

test('/best e bench com o Game Dev: as tentativas o recebem, com o esforço do modo onde você não disse outro', async () => {
  fs.writeFileSync('soma.test.js', TESTE);
  const vistos = () => {
    const p = pedidos();
    assert.ok(p.every((x) => x.ferramentas.includes('play_game')));
    fs.rmSync(LOG);
    return [...new Set(p.map((x) => `${x.modelo} ${x.esforco}`))].sort();
  };
  const tui = tela({ especial: 'game' }, 'Começar', 'Descartar');
  await tui.comando('/best 2 --models bom,ruim:low --check "npm test" conserte');
  assert.deepEqual(vistos(), ['bom high', 'ruim low'], tui.dito());
  tui.sessao.fecha();
  fs.mkdirSync('.newcodex', { recursive: true });
  fs.writeFileSync(bench.TAREFAS, JSON.stringify({ tasks: [{ name: 't', request: 'conserte', check: 'npm test' }] }));
  const out = path.join(raiz, 'jogo.json');
  await comandoBench([], { game: true, runs: '1', yes: true, out }, { prepara: async () => ({ lista: [m('bom')], modelo: m('bom') }), escreve() {}, mostra() {} });
  assert.deepEqual(vistos(), ['bom high']);
  assert.equal(JSON.parse(fs.readFileSync(out, 'utf8')).mode, 'game');
});
