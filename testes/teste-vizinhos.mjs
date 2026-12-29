// Dois agentes, ou você no editor, na mesma pasta: ninguém apaga o trabalho do outro sem ninguém saber.
import assert from 'node:assert/strict';
import { spawn } from 'node:child_process';
import { once } from 'node:events';
import { after, beforeEach, test } from 'node:test';
import { pathToFileURL } from 'node:url';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';

const raiz = fs.realpathSync.native(fs.mkdtempSync(path.join(os.tmpdir(), 'newcodex-v-'))); // native: no Windows do CI a pasta temporária vem com o nome curto
process.env.USERPROFILE = process.env.HOME = path.join(raiz, 'casa');
const daqui = process.cwd();
const filhos = [];
after(async () => {
  for (const f of filhos) await mata(f);
  process.chdir(daqui);
  fs.rmSync(raiz, { recursive: true, force: true, maxRetries: 10, retryDelay: 300 });
});
globalThis.WebSocket = undefined;
const { PASTA, gravaJson } = await import('../src/provedores/auth.mjs');
const { Sessao } = await import('../src/agente/agente.mjs');
const viz = await import('../src/ferramentas/vizinhos.mjs');
assert.ok(PASTA.startsWith(raiz), 'o teste não pode tocar no login real');

let n = 0;
beforeEach(() => {
  process.chdir(fs.mkdirSync(path.join(raiz, `p${n++}`, 'x'), { recursive: true }) && path.join(raiz, `p${n - 1}`));
  gravaJson(path.join(PASTA, 'auth.json'), { client_id: 'c', access_token: 'a', refresh_token: 'r', expira: Date.now() + 3.6e6 });
});

const feito = (item) => ({ type: 'response.output_item.done', item });
const fala = (text) => feito({ type: 'message', role: 'assistant', content: [{ type: 'output_text', text }] });
const usa = (name, args, namespace) => feito({ type: 'function_call', call_id: `${Math.random()}`, name, ...(namespace && { namespace }), arguments: JSON.stringify(args) });
const livre = (name, input) => feito({ type: 'custom_tool_call', call_id: `${Math.random()}`, name, input });
/** `passos` são da conversa inteira; uma função mexe no disco por fora e devolve a resposta. `delas` tem os passos de cada agente, pela tarefa. */
function api(passos, delas = {}) {
  const saidas = [];
  const vez = {};
  globalThis.fetch = async (_, o) => {
    const { input } = JSON.parse(o.body);
    const conversa = [input.find((i) => i.role === 'user').content].flat().map((p) => p.text ?? p).join('').split('\n')[0];
    if (!delas[conversa]) saidas.push(input.at(-1).output);
    vez[conversa] = (vez[conversa] ?? -1) + 1;
    const p = (delas[conversa] ?? passos)[vez[conversa]] ?? [fala('fim')];
    const evs = typeof p === 'function' ? p() : p;
    return new Response([...evs, { type: 'response.completed', response: { model: 'm', usage: {} } }].map((e) => `data: ${JSON.stringify(e)}\n\n`).join(''));
  };
  return saidas;
}
const mudo = { mensagem() {}, texto() {}, raciocinio() {}, aviso() {}, ferramenta() {}, resultado() {}, uso() {}, aprova: async () => 'sim' };
const opcoes = (extra) => ({ modelo: { slug: 'm' }, ui: mudo, auto: () => true, sinal: new AbortController().signal, ...extra });
const poe = (p, t) => fs.writeFileSync(p, t);
const tem = (p) => fs.readFileSync(p, 'utf8');
/** Um turno; devolve o que cada chamada respondeu, na ordem. */
async function turno(passos, { s = new Sessao(), delas, ...extra } = {}) {
  const saidas = api([...passos, [fala('pronto')]], delas);
  await s.turno('x', opcoes(extra));
  return { s, saidas: saidas.slice(1) };
}
const le = (p) => [usa('read_file', { path: p })];
const grava = (p, content) => [usa('write_file', { path: p, content })];
const roda = (command, extra) => [usa('shell', { command, ...extra })];
const MUDOU = /^Error: a\.js changed on disk after you last read it, so it was not (overwritten|deleted)\. Read it again first\./;

test('mudou por fora: sobrescrever e apagar são recusados uma vez, e passam depois de reler', async () => {
  poe('a.js', 'um\n');
  const { s, saidas } = await turno([le('a.js'), () => { poe('a.js', 'seu\n'); return grava('a.js', 'meu\n'); }, le('a.js'), grava('a.js', 'meu\n'),
    () => { poe('a.js', 'seu2\n'); return [usa('delete_file', { path: 'a.js' })]; }, [livre('apply_patch', '*** Begin Patch\n*** Delete File: a.js\n*** End Patch')], le('a.js'), [usa('delete_file', { path: 'a.js' })]]);
  assert.match(saidas[1], MUDOU);
  assert.match(saidas[2], /^seu/);
  assert.match(saidas[3], /^a\.js overwritten/);
  assert.match(saidas[4], MUDOU);
  assert.match(saidas[5], /not deleted, and nothing in this patch was applied/);
  assert.match(saidas[7], /^a\.js deleted/);
  assert.equal(fs.existsSync('a.js'), false);
  s.fecha();
});

test('salvar sem mudar, ou mudar e voltar atrás, não recusa; o que nunca foi lido segue a regra de sempre', async () => {
  poe('a.js', 'um\r\ndois\r\n'); poe('b.js', 'b');
  const { s, saidas } = await turno([le('a.js'), () => { poe('a.js', 'outra coisa'); poe('a.js', 'um\r\ndois\r\n'); fs.utimesSync('a.js', 1, 1); return grava('a.js', 'um\ntrês\n'); },
    grava('a.js', 'um\nquatro\n'), grava('b.js', 'x'), [usa('delete_file', { path: 'b.js' })]]);
  assert.match(saidas[1], /overwritten/);
  assert.match(saidas[2], /overwritten/);
  assert.equal(tem('a.js'), 'um\r\nquatro\r\n');
  assert.match(saidas[3], /already exists and you have not read/);
  assert.match(saidas[4], /deleted/); // apagar sem ler nunca foi recusado
  s.fecha();
});

test('edit_file e apply_patch encaixam pelo contexto e passam, mas não contam como ter lido o que mudou', async () => {
  poe('a.js', 'um\ndois\ntrês\n');
  const { s, saidas } = await turno([le('a.js'), () => { poe('a.js', 'um\ndois\ntrês\nseu\n'); return [usa('edit_file', { path: 'a.js', old_text: 'um', new_text: '1' })]; },
    [livre('apply_patch', '*** Begin Patch\n*** Update File: a.js\n@@\n-dois\n+2\n*** End Patch')], grava('a.js', 'tudo meu\n'),
    [livre('apply_patch', '*** Begin Patch\n*** Update File: a.js\n*** Move to: c.js\n@@\n-2\n+II\n*** End Patch')], grava('c.js', 'x'), [usa('move_file', { from: 'c.js', to: 'd/e.js' })], grava('d/e.js', 'x'), le('d/e.js'), grava('d/e.js', 'x')]);
  assert.match(saidas[1], /1 replacement/);
  assert.match(saidas[2], /Applied/);
  assert.match(saidas[3], MUDOU);
  assert.match(saidas[5], /c\.js changed on disk/);
  assert.match(saidas[7], /d\/e\.js changed on disk/);
  assert.match(saidas[8], /^1\nII\ntrês\nseu/);
  assert.match(saidas[9], /overwritten/);
  s.fecha();
});

test('o formatador do próprio agente não atrapalha, direto ou num programa; o que você mudou antes dele continua valendo', async () => {
  poe('fmt.js', "const fs = require('fs'); for (const f of process.argv.slice(2)) fs.writeFileSync(f, fs.readFileSync(f, 'utf8').trim() + ';\\n');");
  poe('b.js', 'b');
  const { s, saidas } = await turno([grava('a.js', 'x = 1'), roda('node fmt.js a.js'), grava('a.js', 'x = 2'),
    [livre('run_program', "await tools.shell({ command: 'node fmt.js a.js' }); await tools.write_file({ path: 'a.js', content: 'x = 3' }); text('ok');")], le('b.js'),
    () => { poe('b.js', 'seu'); return roda('node fmt.js a.js b.js'); }, grava('a.js', 'x = 4'), grava('b.js', 'meu')]);
  assert.match(saidas[2], /overwritten/);
  assert.match(saidas[3], /^ok/);
  assert.match(saidas[6], /overwritten/);
  assert.match(saidas[7], /b\.js changed on disk/);
  assert.equal(tem('b.js'), 'seu;\n');
  s.fecha();
});

test('comando em segundo plano: o que ele muda depois de solto pede uma releitura, e só', async () => {
  poe('a.js', 'um');
  poe('lento.js', "setTimeout(() => require('fs').writeFileSync('a.js', 'gerado'), 2500);");
  const { s, saidas } = await turno([le('a.js'), roda('node lento.js', { background: true }), [usa('background_command', { id: 'c1', wait_s: 30 })], grava('a.js', 'x'), le('a.js'), grava('a.js', 'x')]);
  assert.match(saidas[2], /exit code 0/);
  assert.match(saidas[3], MUDOU);
  assert.match(saidas[5], /overwritten/);
  s.fecha();
});

const agente = (name, task, files) => ({ name, role: 'implement', task, files, plan: ['x'], check: 'x' });
test('time: o líder não apaga o que o agente fez, e o agente trabalha no que o líder já leu', async () => {
  poe('a.js', 'um\n'); poe('b.js', 'b\n');
  const { s, saidas } = await turno([le('a.js'), [usa('spawn_agents', { agents: [agente('mao', 'tarefa mao', ['a.js'])] }, 'team')], [usa('wait_agents', {}, 'team')],
    [usa('edit_file', { path: 'a.js', old_text: 'agente', new_text: 'AGENTE' })], grava('a.js', 'velho'), le('a.js'), grava('a.js', 'novo')],
  { delas: { 'tarefa mao': [le('a.js'), grava('a.js', 'um\nagente\n'), grava('a.js', 'um\nagente\nfim\n'), [fala('feito')]] } });
  assert.match(saidas[1], /Started/);
  assert.match(saidas[2], /mao: finished/);
  assert.match(saidas[3], /1 replacement/); // o comum: ajustar o que ele fez
  assert.match(saidas[4], MUDOU);
  assert.match(saidas[5], /^um\nAGENTE\nfim/);
  assert.match(saidas[6], /overwritten/);
  s.fecha();
});

test('mudança de outro agente durante um comando não passa por mudança do comando', () => {
  poe('a.js', 'um'); poe('b.js', 'b');
  const [lider, dele] = [new viz.Vistos('lider'), new viz.Vistos('outro')];
  for (const f of ['a.js', 'b.js']) lider.viu(f, tem(f));
  const antes = lider.antes();
  poe('a.js', 'do agente'); dele.viu('a.js', 'do agente'); viz.editou(['a.js'], 'outro');
  poe('b.js', 'formatado');
  lider.depois(antes);
  assert.deepEqual([lider.mudou('a.js'), lider.mudou('b.js'), dele.mudou('a.js')], [true, false, false]);
});

test('/undo: o arquivo que voltou está em dia; o que você mexeu depois, não', async () => {
  poe('a.js', 'um\n'); poe('b.js', 'b\n');
  const { s } = await turno([le('a.js'), le('b.js')]);
  await turno([grava('a.js', 'dois\n'), grava('b.js', 'bb\n')], { s });
  poe('b.js', 'seu\n');
  await s.desfaz();
  assert.deepEqual([tem('a.js'), tem('b.js')], ['um\n', 'seu\n']);
  const { saidas } = await turno([grava('a.js', 'três\n'), grava('b.js', 'x')], { s });
  assert.match(saidas[0], /overwritten/);
  assert.match(saidas[1], /b\.js changed on disk/);
  s.fecha();
});

test('cada conversa tem a própria memória: uma nova não herda o que a outra leu', async () => {
  poe('a.js', 'um');
  const { s } = await turno([le('a.js')]);
  const { s: s2, saidas } = await turno([grava('a.js', 'x')]);
  assert.match(saidas[0], /have not read/);
  s.fecha(); s2.fecha();
});

// ---------- outro NewCodex aberto, num processo de verdade ----------

/** Outro NewCodex na `pasta`, que edita `arquivos`. Devolve o processo e o que ele diria à pessoa ao abrir. */
async function outro(pasta, arquivos = []) {
  const codigo = `const v = await import(${JSON.stringify(pathToFileURL(path.join(import.meta.dirname, '../src/ferramentas/vizinhos.mjs')).href)});
    const avisos = v.abre(${JSON.stringify(pasta)}); v.editou(${JSON.stringify(arquivos)}, 'dele'); console.log(JSON.stringify(avisos)); process.stdin.resume().on('end', () => process.exit(0));`;
  const f = spawn(process.execPath, ['--input-type=module', '-e', codigo], { stdio: ['pipe', 'pipe', 'inherit'], windowsHide: true });
  filhos.push(f);
  const [linha] = await once(f.stdout.setEncoding('utf8'), 'data');
  return { f, avisos: JSON.parse(linha) };
}
async function mata(f) { if (f.exitCode === null && f.signalCode === null) { f.kill('SIGKILL'); await once(f, 'exit'); } }
const registro = (pid) => path.join(viz.ABERTOS, `${pid}.json`);

test('abrir onde já há outro avisa: na mesma pasta, acima e abaixo; nunca numa vizinha', async () => {
  fs.mkdirSync('x/y', { recursive: true }); fs.mkdirSync('xis');
  const { f, avisos } = await outro(path.resolve('x'));
  assert.deepEqual(avisos, []);
  const abre = (p) => { try { return viz.abre(path.resolve(p)); } finally { viz.fecha(); } };
  assert.deepEqual(abre('x'), ['Outro NewCodex está aberto nesta pasta. Se os dois mexerem no mesmo arquivo, eu aviso.']);
  for (const p of ['.', 'x/y']) assert.match(abre(p)[0], /^Outro NewCodex está aberto em .*x\. /);
  assert.deepEqual(abre('xis'), []);
  viz.abre();
  assert.equal(JSON.parse(tem(registro(process.pid))).pasta, process.cwd());
  assert.match((await outro(path.resolve('x'))).avisos.sort().reverse().join(), /nesta pasta.*está aberto em /);
  viz.fecha();
  assert.equal(fs.existsSync(registro(process.pid)), false);
  f.stdin.end();
  await once(f, 'exit');
  assert.equal(fs.existsSync(registro(f.pid)), false); // quem sai apaga o seu
});

test('vai editar o que outro acabou de editar: avisa você uma vez por arquivo, sem travar nem contar ao modelo', async () => {
  poe('a.js', 'um'); poe('b.js', 'um'); poe('c.js', 'um');
  await outro(process.cwd(), ['a.js', 'b.js'].map((p) => path.resolve(p)));
  const avisos = [];
  const muda = (p, de, para) => [usa('edit_file', { path: p, old_text: de, new_text: para })];
  const { s, saidas } = await turno([muda('a.js', 'um', 'dois'), muda('./a.js', 'dois', 'três'), muda('c.js', 'um', 'dois'), [livre('run_program', "await tools.edit_file({ path: 'b.js', old_text: 'um', new_text: 'dois' });")]], { ui: { ...mudo, aviso: (t) => avisos.push(t) } });
  assert.deepEqual(avisos.filter((t) => t.startsWith('Outro NewCodex')), ['a.js', 'b.js'].map((p) => `Outro NewCodex aberto editou ${p} há poucos minutos. Confira se os dois não estão fazendo a mesma coisa.`));
  assert.deepEqual(['a.js', 'b.js', 'c.js'].map(tem), ['três', 'dois', 'dois']);
  assert.doesNotMatch(JSON.stringify([saidas, s.historico]), /Outro NewCodex/);
  s.fecha();
});

test('o que outro NewCodex editou durante um comando daqui não passa por mudança do comando', async () => {
  poe('a.js', 'um');
  const v = new viz.Vistos('eu');
  v.viu('a.js', 'um');
  const antes = v.antes();
  poe('a.js', 'do vizinho');
  const { f } = await outro(process.cwd(), [path.resolve('a.js')]);
  v.depois(antes);
  assert.equal(v.mudou('a.js'), true);
  await mata(f);
});

test('processo morto não conta e o registro dele some; pid reaproveitado, outra máquina e arquivo quebrado também não contam', async () => {
  const { f } = await outro(process.cwd(), [path.resolve('morto.js')]);
  const deles = () => viz.vizinhos().filter((r) => r.pasta === process.cwd());
  assert.equal(deles().length, 1);
  const r = JSON.parse(tem(registro(f.pid)));
  gravaJson(registro(f.pid), { ...r, maquina: 'outra' });
  assert.equal(deles().length, 0);
  assert.ok(fs.existsSync(registro(f.pid))); // de outra máquina não dá para saber: fica
  gravaJson(registro(f.pid), { ...r, desde: 1 }); // de antes de a máquina ligar
  assert.equal(deles().length, 0);
  assert.equal(fs.existsSync(registro(f.pid)), false);
  gravaJson(registro(f.pid), r);
  await mata(f);
  assert.ok(fs.existsSync(registro(f.pid)));
  poe(path.join(viz.ABERTOS, '1.json'), '{ quebr');
  assert.equal(deles().length, 0);
  assert.equal(fs.existsSync(registro(f.pid)), false);
  assert.deepEqual(viz.avisosDe(['morto.js']), []);
});
