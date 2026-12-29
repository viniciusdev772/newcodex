// O que não pode perder nem trocar um arquivo da pessoa: /undo, recusa, /best, ensaio e as conferências em cópias.
import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { after, beforeEach, test } from 'node:test';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';

const raiz = fs.realpathSync.native(fs.mkdtempSync(path.join(os.tmpdir(), 'newcodex-dados-')));
process.env.USERPROFILE = process.env.HOME = path.join(raiz, 'casa');
const daqui = process.cwd();
after(() => { process.chdir(daqui); fs.rmSync(raiz, { recursive: true, force: true, maxRetries: 10, retryDelay: 300 }); });
globalThis.WebSocket = undefined;
globalThis.fetch = async () => { throw new Error('sem rede'); };
const { PASTA } = await import('../src/provedores/auth.mjs');
const { Sessao } = await import('../src/agente/agente.mjs');
const { conferir } = await import('../src/agente/regressao.mjs');
const { testa } = await import('../src/agente/mutantes.mjs');
const { COPIAS, varreAntigas } = await import('../src/ferramentas/antes.mjs');
const { abreCopia, citaPasta } = await import('../src/ferramentas/copias.mjs');
const { ensaiavel } = await import('../src/ferramentas/ensaio.mjs');
const { FERRAMENTAS } = await import('../src/ferramentas/ferramentas.mjs');
const { pacotesDe } = await import('../src/ferramentas/pacotes.mjs');
const { Guarda } = await import('../src/ferramentas/registros.mjs');
assert.ok(PASTA.startsWith(raiz), 'o teste não pode tocar no login real');

let n = 0;
beforeEach(() => { const p = path.join(raiz, `p${n++}`); fs.mkdirSync(p); process.chdir(p); execFileSync('git', ['init', '-q']); });
const poe = (p, t = '') => { fs.mkdirSync(path.dirname(p), { recursive: true }); fs.writeFileSync(p, t); };
const le = (p) => { try { return fs.readFileSync(p, 'utf8'); } catch { return null; } };
/** Uma conversa em que um pedido fez `muda`. */
async function pedido(muda) {
  const s = new Sessao();
  const antes = await s.fotos.tira();
  muda();
  const depois = await s.fotos.tira();
  s.base = antes;
  s.turnos.push({ antes, depois, historico: [], tamanho: 0, registro: {}, vistos: s.vistos });
  return { s, antes, depois };
}

test('/undo: tirar algo do .gitignore não faz o .env que já existia parecer criado pelo pedido', async () => {
  poe('.gitignore', '.env\ndist/\n'); poe('.env', 'A=1'); poe('dist/velho.js', '1'); poe('a.js', '1'); poe('sub/.gitignore', '*.log\n'); poe('sub/x.log', '1');
  const { s, antes, depois } = await pedido(() => { poe('.gitignore'); poe('sub/.gitignore'); poe('dist/novo.js', '2'); fs.renameSync('a.js', 'b.js'); });
  assert.deepEqual((await s.fotos.mudancas(antes, depois)).map((m) => `${m.tipo} ${m.path}`), ['M .gitignore', 'D a.js', 'A b.js', 'A dist/novo.js', 'M sub/.gitignore']);
  await s.desfaz();
  assert.deepEqual(['.env', 'dist/velho.js', 'sub/x.log', 'a.js', 'b.js', 'dist/novo.js'].map(le), ['A=1', '1', '1', '1', null, null]);
  s.fecha();
});

test('/undo: o que a pessoa pôs no lugar de um arquivo a restaurar fica', async () => {
  poe('a', 'arquivo'); poe('d/x', '1');
  const { s } = await pedido(() => { fs.rmSync('a'); poe('a/b', '1'); fs.rmSync('d', { recursive: true }); });
  poe('a/meu', 'da pessoa'); poe('d', 'da pessoa');
  const r = await s.desfaz();
  assert.deepEqual([r.feitos, r.pulados, le('a/meu'), le('d')], [['a/b'], ['a', 'd/x'], 'da pessoa', 'da pessoa']);
  s.fecha();
});

test('pasta que virou arquivo, e o contrário: a foto sai, e recusar, voltar atrás e /undo restauram', async () => {
  poe('d/x', '1'); poe('d/y', '2'); poe('f', 'arq');
  const { s, antes, depois } = await pedido(() => { fs.rmSync('d', { recursive: true }); poe('d', 'virou'); fs.rmSync('f'); poe('f/z/w', '3'); });
  assert.ok(depois);
  const so = await s.revisao.recusa({ base: antes, agora: depois }, [{ path: 'd/x' }]);
  assert.deepEqual([so.feitos, so.falhas.map((f) => f.path), le('d')], [[], ['d/x'], 'virou']);
  await s.revisao.recusa({ base: antes, agora: depois }, [{ path: 'd' }, { path: 'd/x' }, { path: 'd/y' }]);
  assert.deepEqual([le('d/x'), le('d/y')], ['1', '2']);
  await s.revisao.volta();
  assert.equal(le('d'), 'virou');
  await s.desfaz();
  assert.deepEqual([le('d/x'), le('d/y'), le('f')], ['1', '2', 'arq']);
  s.fecha();
});

test('pasta que mudou de lugar e deixou uma ligação: a foto sai e o /undo volta tudo', { skip: process.platform === 'win32' && 'criar ligação pede administrador' }, async () => {
  poe('lib/x', '1'); poe('lib/y', '2');
  execFileSync('git', ['add', '-A'], { stdio: 'ignore' });
  const { s, depois } = await pedido(() => { fs.mkdirSync('comum'); fs.renameSync('lib', 'comum/lib'); fs.symlinkSync('comum/lib', 'lib'); poe('comum/lib/x', 'mudou'); });
  assert.ok(depois);
  await s.desfaz();
  assert.deepEqual([fs.lstatSync('lib').isDirectory(), le('lib/x'), le('lib/y'), le('comum/lib/x')], [true, '1', '2', null]);
  s.fecha();
});

test('/best: a tentativa escolhida traz também a pasta que virou arquivo e a permissão', async () => {
  poe('d/x', '1'); poe('s.sh', 'x'); poe('cheia/x', '1'); poe('.gitignore', '*.seu\n'); poe('cheia/y.seu', 'da pessoa');
  fs.chmodSync('s.sh', 0o644);
  const s = new Sessao();
  const pasta = path.join(raiz, `feita-${n}`);
  for (const f of ['d', 's.sh', 'cheia']) poe(path.join(pasta, f), 'x');
  fs.chmodSync(path.join(pasta, 's.sh'), 0o755);
  const base = { pedido: 'x', nota: 'n', antes: await s.fotos.tira(), pasta, modelo: { slug: 'm' } };
  await assert.rejects(s.adota({ ...base, mudancas: [{ tipo: 'M', path: 's.sh' }, { tipo: 'D', path: 'cheia/x' }, { tipo: 'A', path: 'cheia' }] }));
  assert.deepEqual([le('cheia/x'), le('cheia/y.seu')], ['1', 'da pessoa']);
  await s.adota({ ...base, mudancas: [{ tipo: 'D', path: 'd/x' }, { tipo: 'A', path: 'd' }, { tipo: 'M', path: 's.sh' }] });
  assert.equal(le('d'), 'x');
  if (process.platform !== 'win32') assert.equal(fs.statSync('s.sh').mode & 0o777, 0o755);
  s.fecha();
});

test('cópia: o que se tira dela não passa por uma ligação até o arquivo de verdade', async () => {
  const fora = path.join(raiz, `fora-${n}`);
  poe(path.join(fora, 't.js'), 'original');
  poe('a.js', '1');
  const s = new Sessao();
  const foto = await s.fotos.tira();
  // O Git do Windows guarda uma junção como pasta comum: a ligação é posta direto na cópia.
  const fotos = { git: s.fotos.git, copia: async (f, p) => { await s.fotos.copia(f, p); fs.symlinkSync(fora, path.join(p, 'lig'), 'junction'); }, ignorados: () => s.fotos.ignorados() };
  await assert.rejects(abreCopia({ fotos, foto, sem: ['lig/t.js'] }), /ligação para fora/);
  assert.equal(le(path.join(fora, 't.js')), 'original');
  s.fecha();
});

test('comando com o caminho inteiro do projeto não vale como prova numa cópia', async () => {
  poe('c.js', "require('fs').readFileSync('ok.txt')"); poe('ok.txt', '1'); poe('m.js', 'const a = 1 < 2;');
  const { s, antes } = await pedido(() => fs.rmSync('ok.txt'));
  const estado = async (comando) => (await conferir([{ comando }], { fotos: s.fotos, antes }))[0].estado;
  const inteiro = `cd "${process.cwd()}"; node c.js`;
  assert.deepEqual([await estado('node c.js'), await estado(inteiro)], ['quebrou', 'falhou']); // e não "já falhava antes"
  s.turnoAtual = { antes };
  await assert.rejects(FERRAMENTAS.run_before.executa({ command: inteiro }, { sessao: s }), /relative to the current directory/);
  await assert.rejects(testa(inteiro, [{ path: 'm.js', linha: 1, ini: 12, fim: 13, de: '<', para: '<=' }], { fotos: s.fotos, foto: antes }), /numa cópia/);
  s.fecha();
  for (const [c, cita] of [['ls src/app', false], ['cat ./app/x', false], ['ls /app-2', false], ['ls /app', true], ['x --prefix=/app/y', true], ['cd "/app"; ls', true], ['tar -C/app -x', true], ['ls //app', true], ['file:///app/x', true], ['ls ../app', false]]) assert.equal(citaPasta(c, ['/app']), cita, c);
});

test('ensaio no PowerShell: ~ entre aspas é a pasta pessoal, e aspas e traços tipográficos valem como os comuns', () => {
  poe('x', '1');
  for (const c of ['Remove-Item "~/x"', "Remove-Item '~\\x' -Recurse", 'cd "~"; Remove-Item x', 'Remove-Item “/x”', 'Set-Content –Value a C:\\x', 'Remove-Item ‘x’']) assert.ok(ensaiavel(c, { sh: 'powershell' })?.motivo, c);
  assert.ok(ensaiavel('Remove-Item x', { sh: 'powershell' }).plano);
  assert.ok(ensaiavel("rm '~/x'", { sh: 'bash' }).plano); // no Bash, entre aspas, é um nome comum
});

test('sobras de cópias: as antigas saem sem levar as dependências de verdade; as novas ficam', () => {
  poe('node_modules/dep/index.js', '1');
  for (const nome of ['velha', 'nova']) { poe(path.join(COPIAS, nome, '.env'), 'A=1'); fs.mkdirSync(path.join(COPIAS, nome, 'node_modules')); fs.symlinkSync(path.resolve('node_modules/dep'), path.join(COPIAS, nome, 'node_modules', 'dep'), 'junction'); }
  const oito = Date.now() / 1000 - 8 * 86_400;
  fs.utimesSync(path.join(COPIAS, 'velha'), oito, oito);
  varreAntigas();
  assert.deepEqual([fs.readdirSync(COPIAS), le('node_modules/dep/index.js')], [['nova'], '1']);
});

test('guarda de pacotes: um pacote fundo de um módulo Go existe, e um programa do workspace não é do registro', async () => {
  const era = globalThis.fetch;
  globalThis.fetch = async (u) => (String(u).includes('/envoyproxy/go-control-plane/@latest') ? new Response('{"Time":"2020-01-01T00:00:00Z"}') : new Response('', { status: 404 }));
  try { assert.equal(await new Guarda({ arquivo: path.join(raiz, 'g.json') }).confere('go get github.com/envoyproxy/go-control-plane/envoy/extensions/filters/http/router/v3', { sh: 'bash' }), null); } finally { globalThis.fetch = era; }
  assert.deepEqual(pacotesDe('npx -w pacote programa-interno', 'bash'), []);
});

test('PowerShell 5.1 e 7: programa que sai com 0 e escreve em stderr passou; falha de verdade continua falha', { skip: process.platform !== 'win32' && 'só no Windows' }, async () => {
  const { FIM_DO_POWERSHELL } = await import('../src/ferramentas/ferramentas.mjs');
  const { spawnSync } = await import('node:child_process');
  const node = (codigo) => `node -e "console.error('aviso'); process.exitCode = ${codigo}"`;
  const roda = (sh, c) => spawnSync(sh, ['-NoProfile', '-NonInteractive', '-EncodedCommand', Buffer.from(`$ProgressPreference='SilentlyContinue'\n${c}\n${FIM_DO_POWERSHELL}`, 'utf16le').toString('base64')], { encoding: 'utf8', windowsHide: true });
  for (const sh of ['powershell', 'pwsh']) {
    if (roda(sh, 'exit 0').error) continue; // o 7 nem sempre está instalado
    for (const [c, codigo] of [[`${node(0)} 2>&1`, 0], [node(0), 0], [`${node(3)} 2>&1`, 3], [node(3), 3], ['Get-Item nao-existe-aqui', 1], [`${node(0)} 2>&1; Get-Item nao-existe-aqui`, 1]]) {
      const r = roda(sh, c);
      assert.equal(r.status, codigo, `${sh}: ${c}\n${r.stdout}${r.stderr}`);
    }
  }
});
