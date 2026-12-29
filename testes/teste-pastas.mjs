// Várias pastas numa conversa (/add-dir): o que conta como projeto, o que é recusado, e um /undo que alcança todas sem perder nada.
import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { after, beforeEach, test } from 'node:test';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';

const raiz = fs.realpathSync.native(fs.mkdtempSync(path.join(os.tmpdir(), 'newcodex-pastas-')));
const casa = path.join(raiz, 'casa');
process.env.USERPROFILE = process.env.HOME = casa;
fs.mkdirSync(casa);
const daqui = process.cwd();
after(() => { process.chdir(daqui); fs.rmSync(raiz, { recursive: true, force: true, maxRetries: 10, retryDelay: 300 }); });
globalThis.WebSocket = undefined;
const { PASTA, gravaJson } = await import('../src/provedores/auth.mjs');
const { Sessao } = await import('../src/agente/agente.mjs');
const { podeEditar } = await import('../src/agente/equipe.mjs');
const { alvos } = await import('../src/agente/mutantes.mjs');
const { origem } = await import('../src/agente/origem.mjs');
const { regrasDeSubpasta } = await import('../src/agente/harness.mjs');
const { cofre } = await import('../src/ferramentas/cofre.mjs');
const { FERRAMENTAS, dentro, listaArquivos } = await import('../src/ferramentas/ferramentas.mjs');
const { confereSalvas, examina, pastas, relato, usaPastas } = await import('../src/ferramentas/pastas.mjs');
const vizinhos = await import('../src/ferramentas/vizinhos.mjs');
assert.ok(PASTA.startsWith(raiz), 'o teste não pode tocar no login real');

const git = (pasta, ...a) => execFileSync('git', ['-c', 'user.name=t', '-c', 'user.email=t@t', '-c', 'core.autocrlf=false', ...a], { cwd: pasta, stdio: 'pipe' });
const poe = (arq, texto) => { fs.mkdirSync(path.dirname(arq), { recursive: true }); fs.writeFileSync(arq, texto); };
const le = (arq) => fs.readFileSync(arq, 'utf8');
const desliga = (p) => { try { fs.unlinkSync(p); } catch { fs.rmdirSync(p); } }; // só a ligação, nunca o que há nela
let n = 0;
let base; // a pasta que guarda o projeto e a vizinha
let api; // a pasta acrescentada
beforeEach(() => {
  base = path.join(raiz, `t${n++}`);
  const app = path.join(base, 'app');
  api = path.join(base, 'api');
  poe(path.join(app, 'src/a.js'), 'const a = 1;\n');
  poe(path.join(api, 'src/b.js'), 'const b = 1;\n');
  poe(path.join(api, '.gitignore'), 'segredo.log\n');
  poe(path.join(api, 'segredo.log'), 'x');
  for (const p of [app, api]) { git(p, 'init', '-q'); git(p, 'add', '-A'); git(p, 'commit', '-qm', 'um'); }
  process.chdir(app);
  usaPastas();
  gravaJson(path.join(PASTA, 'auth.json'), { client_id: 'c', access_token: 'a', refresh_token: 'r', expira: Date.now() + 3.6e6 });
});

const feito = (item) => ({ type: 'response.output_item.done', item });
const fala = (text) => feito({ type: 'message', role: 'assistant', content: [{ type: 'output_text', text }] });
const usa = (name, args) => feito({ type: 'function_call', call_id: `${Math.random()}`, name, arguments: JSON.stringify(args) });
function servidor(...passos) {
  const pedidos = [];
  globalThis.fetch = async (_, o) => {
    pedidos.push(JSON.parse(o.body));
    const evs = passos[pedidos.length - 1] ?? [fala('fim')];
    return new Response([...evs, { type: 'response.completed', response: { model: 'm', usage: {} } }].map((e) => `data: ${JSON.stringify(e)}\n\n`).join(''));
  };
  return pedidos;
}
const avisos = [];
const mudo = { mensagem() {}, texto() {}, raciocinio() {}, aviso: (t) => avisos.push(t), ferramenta() {}, resultado() {}, uso() {}, aprova: async () => assert.fail('não era para perguntar') };
const opcoes = (extra) => ({ modelo: { slug: 'm' }, ui: mudo, auto: () => true, sinal: new AbortController().signal, ...extra });
const roda = async (s, pedido, ...passos) => { const p = servidor(...passos); await s.turno(pedido, opcoes()); return p; };
const nodeQue = (codigo) => `node -e "${codigo}"`; // só aspas simples dentro: vale no bash e no PowerShell

test('recusa, dizendo por quê, o que faria demais contar como projeto', () => {
  const nao = (p, re, tem) => assert.throws(() => examina(p, tem && { tem }), re);
  nao('../nada', /Não achei/);
  nao('src/a.js', /é um arquivo/);
  nao(path.parse(raiz).root, /raiz do disco/);
  nao('~', /pasta pessoal/);
  nao(raiz, /pasta pessoal/); // acima dela
  nao(PASTA, /login/);
  nao('src', /já faz parte/);
  nao('.', /já faz parte/);
  nao('..', /acima da pasta do projeto/);
  nao('', /qual pasta/);
  const tem = [examina('../api')];
  nao('../api', /já está na conversa/, tem);
  nao('../api/src', /já está na conversa/, tem);
  nao('../api', /contém/, [examina('../api/src')]);
  assert.deepEqual(examina('"../api"'), { pasta: api, real: api });
  assert.equal(examina('api', { base }).pasta, api); // o --add-dir é a partir de onde você escreveu
});

test('uma ligação não leva para fora: nem de dentro da pasta, nem trocando a própria pasta depois', () => {
  poe(path.join(base, 'fora/c.js'), 'c');
  fs.symlinkSync(path.join(base, 'fora'), path.join(api, 'ligada'), 'junction');
  fs.symlinkSync(api, path.join(base, 'atalho'), 'junction');
  usaPastas([examina('../atalho')]);
  assert.ok(dentro('../atalho/src/b.js') && dentro('../api/src/novo.js') && dentro('src/a.js'));
  assert.ok(!dentro('../atalho/ligada/c.js') && !dentro('../fora/c.js') && !dentro('../api-2/x') && !dentro('../atalho/../fora/c.js'));
  assert.ok(!dentro(path.join(api, 'src/b.js'), process.cwd())); // com raiz dita, só ela
  const salvas = structuredClone(pastas());
  assert.equal(confereSalvas(salvas).valem.length, 1);
  desliga(path.join(base, 'atalho'));
  fs.symlinkSync(path.join(base, 'fora'), path.join(base, 'atalho'), 'junction');
  assert.ok(!dentro('../atalho/c.js'));
  const { valem, mudaram } = confereSalvas(salvas);
  assert.deepEqual([valem.length, mudaram.length, mudaram[0].nova.real], [0, 1, path.join(base, 'fora')]);
  desliga(path.join(base, 'atalho'));
  assert.match(confereSalvas(salvas).mudaram[0].motivo, /Não achei/);
});

test('ler, editar, achar e buscar valem lá, sem perguntar; o vizinho que não foi acrescentado continua fora', async () => {
  poe(path.join(base, 'fora/c.js'), 'c');
  const s = new Sessao();
  await s.poePasta('../api');
  assert.deepEqual((await listaArquivos()).sort(), ['../api/.gitignore', '../api/src/b.js', 'src/a.js']);
  const p = await roda(s, 'mude', [usa('find_files', { glob: 'src/**' }), usa('search', { pattern: 'const b', path: '../api' }), usa('read_file', { path: '../api/src/b.js' })],
    [usa('edit_file', { path: '../api/src/b.js', old_text: 'b = 1', new_text: 'b = 2' }), usa('write_file', { path: path.join(api, 'src/novo.js'), content: 'n\n' })], [fala('ok')], [fala('ok')]);
  const saidas = p[1].input.slice(-3).map((i) => i.output);
  assert.deepEqual(saidas[0].split('\n').sort(), ['../api/src/b.js', 'src/a.js']);
  assert.match(saidas[1], /^\.\.\/api\/src\/b\.js:1: const b = 1;/);
  assert.equal(le(path.join(api, 'src/b.js')), 'const b = 2;\n');
  let perguntou = 0;
  servidor([usa('write_file', { path: '../fora/d.js', content: 'x' })], [fala('ok')]);
  await s.turno('fora', opcoes({ ui: { ...mudo, aprova: async () => { perguntou++; return ''; } } }));
  assert.equal(perguntou, 1);
  s.fecha();
});

test('/undo e /diff alcançam as duas pastas: volta o editado, o apagado e o que um comando mudou, e deixa o que é seu', async () => {
  const s = new Sessao();
  await s.poePasta('../api');
  poe(path.join(api, 'meu.txt'), 'meu, sem commit\n');
  poe(path.join(api, 'crlf.txt'), 'um\r\ndois\r\n');
  await roda(s, 'mexa', [usa('read_file', { path: '../api/src/b.js' })], [
    usa('edit_file', { path: '../api/src/b.js', old_text: 'b = 1', new_text: 'b = 2' }), usa('edit_file', { path: 'src/a.js', old_text: 'a = 1', new_text: 'a = 2' }),
    usa('shell', { command: nodeQue("const f=require('fs');f.rmSync('../api/crlf.txt');f.writeFileSync('../api/criado.txt','c');f.writeFileSync('../api/meu.txt','trocado');f.writeFileSync('../api/depois.txt','agente')") })], [fala('ok')], [fala('ok')]);
  const nomes = ['../api/criado.txt', '../api/crlf.txt', '../api/depois.txt', '../api/meu.txt', '../api/src/b.js', 'src/a.js'];
  assert.deepEqual((await s.edicoes()).map((e) => e.path).sort(), nomes);
  assert.match(await s.diff('../api/src/b.js'), /-const b = 1;\n\+const b = 2;/);
  assert.match(await s.diff('src/a.js'), /\+const a = 2;/);
  fs.writeFileSync(path.join(api, 'depois.txt'), 'agora é meu'); // você mexeu depois do pedido
  const r = await s.desfaz();
  assert.deepEqual([r.feitos.sort(), r.pulados], [nomes.filter((x) => !x.includes('depois')), ['../api/depois.txt']]);
  assert.deepEqual([le('src/a.js'), le(path.join(api, 'src/b.js')), le(path.join(api, 'meu.txt')), le(path.join(api, 'crlf.txt')), le(path.join(api, 'depois.txt'))], ['const a = 1;\n', 'const b = 1;\n', 'meu, sem commit\n', 'um\r\ndois\r\n', 'agora é meu']);
  assert.ok(!fs.existsSync(path.join(api, 'criado.txt')) && le(path.join(api, 'segredo.log')) === 'x');
  assert.equal(execFileSync('git', ['log', '--oneline'], { cwd: api, encoding: 'utf8' }).trim().split('\n').length, 1); // o Git da pessoa não é tocado
  const guardadas = [s.fotos.principal.pasta, `${s.fotos.principal.pasta}-1`];
  assert.ok(guardadas.every((p) => fs.existsSync(p)));
  s.fecha();
  assert.ok(guardadas.every((p) => !fs.existsSync(p)));
});

test('a pasta que entra no meio não aparece como mudada; a que sai ainda volta no /undo; a que some não deixa nada pela metade', async () => {
  const s = new Sessao();
  await roda(s, 'um', [usa('edit_file', { path: 'src/a.js', old_text: 'a = 1', new_text: 'a = 2' })], [fala('ok')], [fala('ok')]);
  poe(path.join(api, 'antes.txt'), 'já estava aqui');
  await s.poePasta('../api');
  assert.deepEqual((await s.edicoes()).map((e) => e.path), ['src/a.js']);
  await roda(s, 'dois', [usa('edit_file', { path: '../api/src/b.js', old_text: 'b = 1', new_text: 'b = 2' }), usa('edit_file', { path: 'src/a.js', old_text: 'a = 2', new_text: 'a = 3' })], [fala('ok')], [fala('ok')]);
  assert.deepEqual((await s.edicoes()).map((e) => e.path), ['src/a.js', '../api/src/b.js']);
  await s.tiraPasta(api);
  assert.ok(!dentro('../api/src/b.js'));
  assert.deepEqual((await s.edicoes()).map((e) => e.path), ['src/a.js']);
  fs.renameSync(api, `${api}-longe`);
  await assert.rejects(s.desfaz(), /Nada foi desfeito/);
  assert.equal(le('src/a.js'), 'const a = 3;\n');
  assert.equal(s.turnos.length, 2);
  fs.renameSync(`${api}-longe`, api);
  assert.deepEqual((await s.desfaz()).feitos, ['src/a.js', '../api/src/b.js']);
  assert.deepEqual([le(path.join(api, 'src/b.js')), le(path.join(api, 'antes.txt')), le('src/a.js')], ['const b = 1;\n', 'já estava aqui', 'const a = 2;\n']);
  await s.desfaz();
  assert.equal(le('src/a.js'), 'const a = 1;\n');
  s.fecha();
});

test('pasta sem Git, e outra pasta do mesmo repositório: uma foto por repositório, e nada é desfeito duas vezes', async () => {
  poe(path.join(base, 'solta/x.txt'), 'x\n');
  poe(path.join(base, 'solta/node_modules/m/i.js'), 'm');
  const s = new Sessao();
  await s.poePasta('../solta');
  assert.deepEqual(await listaArquivos(), ['src/a.js', '../solta/x.txt']);
  await roda(s, 'um', [usa('edit_file', { path: '../solta/x.txt', old_text: 'x', new_text: 'y' })], [fala('ok')], [fala('ok')]);
  assert.deepEqual((await s.desfaz()).feitos, ['../solta/x.txt']);
  assert.equal(le('../solta/x.txt'), 'x\n');
  s.fecha();
  // o projeto é uma subpasta de um repositório, e a acrescentada é a irmã
  poe(path.join(base, 'mono/um/a.txt'), 'a\n'); poe(path.join(base, 'mono/dois/b.txt'), 'b\n'); poe(path.join(base, 'mono/AGENTS.md'), 'regra do mono');
  git(path.join(base, 'mono'), 'init', '-q');
  process.chdir(path.join(base, 'mono/um'));
  const m = new Sessao();
  await m.poePasta('../dois');
  const p = await roda(m, 'dois', [usa('edit_file', { path: '../dois/b.txt', old_text: 'b', new_text: 'c' })], [fala('ok')], [fala('ok')]);
  assert.equal(JSON.stringify(p[0].input).split('regra do mono').length, 2); // o AGENTS.md do repositório vai uma vez só
  assert.deepEqual((await m.edicoes()).map((e) => e.path), ['dois/b.txt']);
  assert.deepEqual((await m.desfaz()).feitos, ['dois/b.txt']);
  assert.equal(le('../dois/b.txt'), 'b\n');
  m.fecha();
});

test('pasta que não dá para fotografar: avisa antes, o projeto continua coberto e o /undo diz o que não voltou', async () => {
  avisos.length = 0;
  const s = new Sessao();
  await s.poePasta('../api');
  await s.fotos.tira();
  const cria = s.fotos.principal.constructor.prototype.tira;
  s.fotos.principal.constructor.prototype.tira = function tira() { return this.raiz ? Promise.reject(new Error('sem espaço')) : cria.call(this); };
  try {
    await roda(s, 'x', [usa('edit_file', { path: 'src/a.js', old_text: 'a = 1', new_text: 'a = 2' }), usa('edit_file', { path: '../api/src/b.js', old_text: 'b = 1', new_text: 'b = 2' })], [fala('ok')], [fala('ok')]);
    assert.ok(avisos.some((t) => t.includes(`não vai cobrir ${api}`) && t.includes('sem espaço')));
    const r = await s.desfaz();
    assert.deepEqual([r.feitos, r.pastasSemFoto.map((p) => path.resolve(p))], [['src/a.js'], [api]]);
    assert.equal(le(path.join(api, 'src/b.js')), 'const b = 2;\n');
  } finally { s.fotos.principal.constructor.prototype.tira = cria; }
  s.fecha();
});

test('o modelo fica sabendo por uma mensagem no fim, com o AGENTS.md da pasta, e o histórico não é reescrito', async () => {
  poe(path.join(api, 'AGENTS.md'), 'regra da api');
  poe(path.join(api, 'src/AGENTS.md'), 'regra do src');
  const s = new Sessao();
  const [um] = await roda(s, 'um', [fala('ok')]);
  assert.ok(!JSON.stringify(um.input).includes('Folders of this project'));
  await s.poePasta('../api');
  const [dois] = await roda(s, 'dois', [fala('ok')]);
  assert.deepEqual(dois.input.slice(0, um.input.length), um.input);
  const nova = dois.input.slice(um.input.length).find((i) => i.role === 'developer');
  assert.ok(nova.content.includes(`- ${api} (from here: ../api)`) && nova.content.includes('regra da api') && !nova.content.includes('regra do src'));
  const p = await roda(s, 'três', [usa('read_file', { path: '../api/src/b.js' })], [fala('ok')]);
  assert.equal(p[0].input.filter((i) => i.role === 'developer' && String(i.content).startsWith('# Folders')).length, 1); // uma vez só
  assert.match(p[1].input.at(-1).output, /everything under \.\.\/api\/src\/, from its AGENTS\.md[\s\S]*regra do src/);
  await s.tiraPasta(api);
  const [quatro] = await roda(s, 'quatro', [fala('ok')]);
  assert.match(quatro.input.findLast((i) => i.role === 'developer').content, /removed the added folders/);
  assert.equal(relato(false), '');
  assert.equal(regrasDeSubpasta(['../api/src/b.js'], new Set()), '');
  s.fecha();
});

test('a conversa guarda as pastas: retomar traz de volta a mesma, e só ela', async () => {
  const s = new Sessao();
  await s.poePasta('../api');
  await roda(s, 'um', [fala('ok')]);
  poe(path.join(base, 'outra/z.txt'), 'z');
  await s.poePasta('../outra'); // com o arquivo já criado
  s.fecha();
  usaPastas();
  fs.rmSync(path.join(base, 'outra'), { recursive: true });
  const r = Sessao.abre(s.id, {});
  assert.deepEqual([pastas().map((p) => p.pasta), r.pastasMudadas.map((m) => [m.pasta, m.nova])], [[api], [[path.join(base, 'outra'), undefined]]]);
  assert.ok(dentro('../api/src/b.js'));
  r.fecha();
  const nova = new Sessao();
  assert.deepEqual([pastas(), nova.pastas], [[], []]); // outra conversa começa sem elas
  nova.fecha();
});

test('depois de compactar, o modelo ouve de novo quais são as pastas', async () => {
  poe(path.join(api, 'AGENTS.md'), 'regra da api');
  const s = new Sessao();
  await s.poePasta('../api');
  await roda(s, 'um', [fala('ok')]);
  servidor([feito({ type: 'compaction', encrypted_content: 'x' })]);
  await s.compacta(opcoes());
  assert.equal(s.historico.filter((i) => i.role === 'developer' && String(i.content).includes('# Folders') && i.content.includes('regra da api')).length, 1);
  s.fecha();
});

test('time: cada agente só mexe no que recebeu, também na pasta acrescentada', async () => {
  const s = new Sessao();
  await s.poePasta('../api');
  const filho = { papel: 'implement', arquivos: [`${api.replaceAll('\\', '/')}/src`] };
  assert.ok(podeEditar(filho, '../api/src/b.js') && podeEditar(filho, path.join(api, 'src/novo.js')));
  assert.ok(!podeEditar(filho, '../api/README.md') && !podeEditar(filho, 'src/a.js') && !podeEditar({ papel: 'implement', arquivos: ['src'] }, '../api/src/b.js') && !podeEditar({ papel: 'implement', arquivos: ['.'] }, '../api/src/b.js'));
  poe(path.join(base, 'fora/c.js'), 'c');
  fs.symlinkSync(path.join(base, 'fora'), path.join(api, 'src/ligada'), 'junction');
  assert.ok(!podeEditar(filho, '../api/src/ligada/c.js'));
  const agente = (name, files) => ({ name, role: 'implement', task: 't', plan: ['x'], check: 'npm test', files });
  const cria = async (...agents) => { const p = await roda(s, 'time', [usa('spawn_agents', { agents })], [fala('ok')]); return p.find((x) => x.input.at(-1).type === 'function_call_output')?.input.at(-1).output ?? ''; };
  assert.match(await cria(agente('um', ['../api/src']), agente('dois', [path.join(api, 'src/b.js')])), /^Error: .*(um|dois)/);
  assert.match(await cria(agente('tres', ['../fora/x'])), /added folders/);
  assert.doesNotMatch(await cria(agente('quatro', ['.']), agente('cinco', ['../api/src/**'])), /^Error/);
  s.fecha();
});

test('segredos da pasta acrescentada também não vão para o modelo', async () => {
  poe(path.join(api, '.env'), 'CHAVE_DA_API=zk93jd82hf74ks01lq\n');
  cofre.configura({});
  const s = new Sessao();
  await s.poePasta('../api');
  const p = await roda(s, 'x', [usa('read_file', { path: '../api/.env' })], [usa('shell', { command: nodeQue("console.log('zk93jd82hf74ks01lq')") })], [fala('ok')]);
  assert.ok(p.length >= 3 && !JSON.stringify(p).includes('zk93jd82hf74ks01lq'));
  assert.match(JSON.stringify(p[1].input.at(-1)), /<SECRET:CHAVE_DA_API@/);
  s.fecha();
});

test('cópias só têm o projeto: run_before recusa levar um arquivo de lá, e /mutate não o escolhe', async () => {
  const s = new Sessao();
  await s.poePasta('../api');
  const p = await roda(s, 'x', [usa('edit_file', { path: '../api/src/b.js', old_text: 'const b = 1;', new_text: 'if (a > 1) b = 2;' })],
    [usa('run_before', { command: 'node -v', with: ['../api/src/b.js'] })], [usa('run_before', { command: 'node -v' })], [fala('ok')], [fala('ok')]);
  assert.match(p[2].input.at(-1).output, /added folder/);
  assert.match(p[3].input.at(-1).output, /Neither are the folders the user added[\s\S]*exit code 0/);
  assert.equal(await alvos(s), null);
  assert.equal(le(path.join(api, 'src/b.js')), 'if (a > 1) b = 2;\n');
  s.fecha();
});

test('recusar um trecho no /diff e perguntar quem escreveu uma linha valem na pasta acrescentada', async () => {
  const s = new Sessao();
  await s.poePasta('../api');
  await roda(s, 'troque o b', [usa('edit_file', { path: '../api/src/b.js', old_text: 'b = 1', new_text: 'b = 2' })], [fala('ok')], [fala('ok')]);
  const r = await origem({ arquivo: '../api/src/b.js', linha: 1 }, s);
  assert.deepEqual([r.como, r.edicao.pedido], ['medido', 'troque o b']);
  await s.edicoes();
  const trechos = await s.revisao.todos({ base: s.base, agora: s.agora });
  assert.deepEqual([trechos.length, s.revisao.daqui(trechos[0].path)], [1, '../api/src/b.js']);
  assert.equal((await s.revisao.recusa({ base: s.base, agora: s.agora }, trechos)).feitos.length, 1);
  assert.equal(le(path.join(api, 'src/b.js')), 'const b = 1;\n');
  assert.equal((await s.revisao.volta()).feitos.length, 1);
  assert.equal(le(path.join(api, 'src/b.js')), 'const b = 2;\n');
  assert.deepEqual((await s.desfaz()).feitos, ['../api/src/b.js']);
  assert.equal(le(path.join(api, 'src/b.js')), 'const b = 1;\n');
  s.fecha();
});

test('o registro de quem está aberto leva as pastas acrescentadas', () => {
  vizinhos.abre();
  assert.deepEqual(vizinhos.abreOutras([api]), []);
  const meu = JSON.parse(le(path.join(vizinhos.ABERTOS, `${process.pid}.json`)));
  assert.equal(meu.outras.length, 1);
  // outro NewCodex, com o processo pai deste teste no lugar dele, já está na pasta que entra
  gravaJson(path.join(vizinhos.ABERTOS, `${process.ppid}.json`), { ...meu, pid: process.ppid, nasceu: undefined, pasta: path.join(base, 'longe'), outras: [api], arquivos: {} });
  vizinhos.abreOutras([]);
  assert.match(vizinhos.abreOutras([api]).join(), /Outro NewCodex está aberto em .*api/);
  vizinhos.fecha();
  fs.rmSync(path.join(vizinhos.ABERTOS, `${process.ppid}.json`));
});

test('sem pasta acrescentada, o identificador da foto e a lista de arquivos são os de sempre', async () => {
  const s = new Sessao();
  assert.match(await s.fotos.tira(), /^[0-9a-f]{40}$/);
  assert.equal(FERRAMENTAS.find_files.le, true);
  assert.deepEqual(await listaArquivos(), ['src/a.js']);
  s.fecha();
});
