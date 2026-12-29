// Cópias descartáveis do projeto, onde outro agente ou um comando trabalha sem tocar no de verdade. Usadas pelo run_before (antes.mjs),
// pelo `newcodex bench` e pelo /best. Não é sandbox: a cópia separa os arquivos, e o que aponta para fora dela é recusado pelo caminho escrito.
import { execFile } from 'node:child_process';
import { promisify } from 'node:util';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { tr } from '../idioma.mjs';
import { dentro } from './ferramentas.mjs';
import { pastas } from './pastas.mjs';

const WINDOWS = process.platform === 'win32';
/** Dependências: caras de instalar, e ninguém as gera a partir do código. O que um build escreve não entra: a versão antiga escreveria por cima da sua. */
export const DEPENDENCIAS = /(^|\/)(node_modules|\.venv|venv|vendor|bower_components|Pods)\/$/;
const CACHES = ['.cache', '.vite', '.vite-temp', '.vitest']; // dentro de node_modules: duas cópias escreveriam no mesmo
const PREFIXO = 'newcodex-copia-';
const DONO = 'dono.json';

const git = (args, opcoes = {}) => promisify(execFile)('git', ['-c', 'core.fsmonitor=false', '-c', 'core.longpaths=true', ...args], { maxBuffer: 200e6, windowsHide: true, ...opcoes })
  .then((r) => r.stdout, (e) => { throw new Error(String(e.stderr ?? '').trim().split('\n').at(-1) || e.message); });

/** Apaga a cópia. As ligações saem antes, uma a uma: seguir uma delas apagaria as dependências de verdade. */
export function apagaCopia(pasta, ligacoes) {
  const segue = (l) => fs.lstatSync(l, { throwIfNoEntry: false })?.isSymbolicLink(); // uma instalação na cópia pode ter posto uma pasta de verdade no lugar
  for (const l of ligacoes) if (segue(l)) { try { fs.unlinkSync(l); } catch { try { fs.rmdirSync(l); } catch { /* confere abaixo */ } } }
  if (ligacoes.some(segue)) return false;
  fs.rmSync(pasta, { recursive: true, force: true, maxRetries: 5, retryDelay: 200 });
  return true;
}

// ---------- dependências ----------

const semBarra = (p) => p.replace(/[\\/]$/, '');

/**
 * node_modules vira uma pasta de verdade com um item ligado de cada vez. Ligada inteira, um "npm ci" na cópia esvaziaria a do projeto. E o pacote
 * do próprio repositório (workspace) tem de ser o da cópia, não o de agora.
 */
function ligaPacotes(de, para, topo, pasta, liga) {
  fs.mkdirSync(para, { recursive: true });
  for (const e of fs.readdirSync(de, { withFileTypes: true })) {
    if (CACHES.includes(e.name) || !fs.existsSync(path.join(de, e.name))) continue; // uma ligação quebrada não faz falta
    const [origem, destino] = [path.join(de, e.name), path.join(para, e.name)];
    if (e.name === '.bin') { fs.cpSync(origem, destino, { recursive: true, verbatimSymlinks: true }); continue; }
    if (e.isSymbolicLink()) {
      const real = path.relative(topo, fs.realpathSync.native(origem));
      const daqui = real && !real.startsWith('..') && !path.isAbsolute(real) && !real.split(path.sep).includes('node_modules');
      if (daqui ? fs.existsSync(path.join(pasta, real)) : fs.statSync(origem).isDirectory()) liga(daqui ? path.join(pasta, real) : fs.realpathSync.native(origem), destino);
    } else if (!e.isDirectory()) fs.copyFileSync(origem, destino);
    else if (e.name[0] === '@') ligaPacotes(origem, destino, topo, pasta, liga);
    else liga(origem, destino);
  }
}

/** Põe na cópia o que o .gitignore esconde e o projeto precisa para rodar. `ligacoes` vai sendo preenchida: se algo falhar no meio, quem apaga sabe o que tirar. */
export function ligaDependencias({ topo, pasta, ignorados, ligacoes }) {
  const inteiras = [];
  const postos = [];
  topo = fs.realpathSync.native(topo); // a comparação de cada pacote é com o caminho real; .native também desfaz os nomes curtos do Windows (RUNNER~1)
  const liga = (de, para) => { fs.symlinkSync(de, para, 'junction'); ligacoes.push(para); }; // junção: no Windows não pede administrador
  for (const f of ignorados) {
    const [de, para] = [path.join(topo, f), path.join(pasta, f)];
    const dep = DEPENDENCIAS.test(f);
    if (!dep && !/(^|\/)\.env[^/]*$/.test(f)) continue;
    fs.mkdirSync(path.dirname(semBarra(para)), { recursive: true });
    postos.push(semBarra(f));
    if (!dep) fs.copyFileSync(de, para);
    else if (path.basename(semBarra(f)) === 'node_modules') ligaPacotes(de, semBarra(para), topo, pasta, liga);
    else { liga(semBarra(de), semBarra(para)); inteiras.push(semBarra(f)); }
  }
  return { inteiras, postos };
}

/**
 * Copia para a cópia os scripts dos hooks que o .gitignore esconde (.claude/hooks, .codex/hooks, .newcodex/hooks): sem eles, um hook que a pessoa
 * usa de regra falharia, e alguns deixam passar quando falham. Devolve o que pôs, a partir do topo.
 */
export function levaScripts(topo, pasta, dirs) {
  const postos = [];
  for (const d of new Set(dirs)) {
    for (const p of arquivosDosScripts(path.join(topo, d))) {
      const [de, para] = [path.join(topo, d, p), path.join(pasta, d, p)];
      if (fs.lstatSync(para, { throwIfNoEntry: false }) || !fs.statSync(de, { throwIfNoEntry: false })?.isFile()) continue;
      fs.mkdirSync(path.dirname(para), { recursive: true });
      fs.copyFileSync(de, para);
      postos.push(path.join(d, p).replaceAll('\\', '/'));
    }
  }
  return postos;
}
/** O que há nas pastas de scripts de hooks de uma pasta, sem as dependências instaladas nelas. */
export function arquivosDosScripts(dir) {
  const anda = (rel) => {
    let itens;
    try { itens = fs.readdirSync(path.join(dir, rel), { withFileTypes: true }); } catch { return []; }
    return itens.flatMap((e) => (!e.isDirectory() ? [path.join(rel, e.name)] : DEPENDENCIAS.test(`${e.name}/`) ? [] : anda(path.join(rel, e.name))));
  };
  return ['.claude', '.codex', '.newcodex'].flatMap((agente) => anda(path.join(agente, 'hooks')));
}

/**
 * Grava arquivos numa cópia; null apaga. Make, Python e outros decidem o que refazer pela data em segundos: cada gravação tem a sua, senão um
 * teste rodaria o código da anterior.
 */
export function gravador() {
  let relogio = Math.floor(Date.now() / 1000);
  const modos = new Map(); // dos que saíram, para voltarem com a permissão que tinham
  return (arq, conteudo) => {
    const st = fs.lstatSync(arq, { throwIfNoEntry: false });
    if (st) modos.set(arq, st.mode);
    if (conteudo === null) return fs.rmSync(arq, { force: true });
    fs.mkdirSync(path.dirname(arq), { recursive: true });
    if (st?.isSymbolicLink()) fs.rmSync(arq, { force: true }); // escrever nela mudaria o arquivo para onde aponta
    fs.writeFileSync(arq, conteudo, modos.has(arq) && !st ? { mode: modos.get(arq) } : undefined);
    relogio = Math.max(relogio + 1, Math.floor(Date.now() / 1000));
    return fs.utimesSync(arq, relogio, relogio);
  };
}

// ---------- commits ----------

/** O sha inteiro de um commit que a pessoa escreveu. */
export async function commitDe(ref, topo) {
  try { return (await git(['rev-parse', '--verify', '--quiet', '--end-of-options', `${ref}^{commit}`], { cwd: topo })).trim(); } catch { return null; }
}
export const gitDe = (topo, ...args) => git(args, { cwd: topo });

/** Escreve um commit (ou só alguns arquivos dele) numa pasta, com os filtros do repositório, como num checkout. O índice da pessoa não é tocado. */
export async function escreveCommit(topo, commit, pasta, arquivos) {
  const indice = path.join(pasta, '..', `indice-${process.hrtime.bigint()}`);
  const opcoes = { cwd: topo, env: { ...process.env, GIT_INDEX_FILE: indice } };
  try {
    await git(['read-tree', commit], opcoes);
    // Aos poucos: a linha de comando do Windows tem limite.
    const lotes = arquivos ? Array.from({ length: Math.ceil(arquivos.length / 50) }, (_, i) => ['--', ...arquivos.slice(i * 50, i * 50 + 50)]) : [['-a']];
    for (const l of lotes) await git(['checkout-index', '-f', `--prefix=${pasta.replaceAll('\\', '/')}/`, ...l], opcoes);
  } finally { fs.rmSync(indice, { force: true }); }
}

// ---------- a cópia de um agente ----------

/** Cópias de um NewCodex que morreu no meio. Só as que têm o nosso registro, e só se o dono não existe mais. */
export function varreCopias(base = os.tmpdir()) {
  for (const nome of fs.readdirSync(base).filter((n) => n.startsWith(PREFIXO))) {
    let raiz;
    try {
      raiz = fs.realpathSync.native(path.join(base, nome)); // as ligações foram anotadas com o nome longo
      const { pid, ligacoes } = JSON.parse(fs.readFileSync(path.join(raiz, DONO), 'utf8'));
      try { process.kill(pid, 0); continue; } catch (e) { if (e.code !== 'ESRCH') continue; }
      if (ligacoes.every((l) => l.startsWith(raiz + path.sep))) apagaCopia(raiz, ligacoes);
    } catch { /* de outra pessoa, ou ainda em uso */ }
  }
}

const caminhoDe = (p) => (WINDOWS ? p.replaceAll('/', '\\').toLowerCase() : p);

/**
 * Uma cópia do projeto para um agente: `foto` (de `fotos`, que já a tirou) ou `commit`. Fica fora de ~/.newcodex, onde editar pede sempre permissão.
 * Tem um repositório Git próprio, com um commit só: sem remoto para onde enviar e sem o histórico, que mostraria a solução. `sem` são caminhos que não
 * entram, e `hooks`, os que vão rodar nela (só o topo deles importa aqui). Devolve { raiz, pasta, topo, aqui, isolada, inteiras, fecha }: `aqui` é a pasta em que você está, dentro da cópia.
 */
export async function abreCopia({ fotos, foto, commit, sem = [], hooks = [] }) {
  if (fotos.pontual) throw new Error(tr`não dá para copiar a pasta pessoal: rode dentro de um projeto`);
  const topo = fs.realpathSync.native(fotos.git.cwd);
  const raiz = fs.realpathSync.native(fs.mkdtempSync(path.join(os.tmpdir(), PREFIXO)));
  const ligacoes = [];
  const anota = () => fs.writeFileSync(path.join(raiz, DONO), JSON.stringify({ pid: process.pid, ligacoes }));
  const fecha = () => { try { return apagaCopia(raiz, ligacoes); } catch { return false; } };
  try {
    if (dentro(raiz, topo)) throw new Error(tr`a pasta temporária do sistema fica dentro deste projeto`);
    anota();
    const pasta = path.join(raiz, path.basename(topo) || 'projeto');
    fs.mkdirSync(pasta);
    if (commit) await escreveCommit(topo, commit, pasta); else await fotos.copia(foto, pasta);
    for (const s of sem) { exigeNaCopia(pasta, s); fs.rmSync(path.join(pasta, s), { recursive: true, force: true }); }
    const meu = (...a) => git([...['core.hooksPath=.git/hooks', 'commit.gpgsign=false', 'gc.auto=0', 'core.safecrlf=false', 'user.name=newcodex', 'user.email=newcodex@localhost'].flatMap((c) => ['-c', c]), ...a], { cwd: pasta });
    await meu('init', '-q', '--template=');
    await meu('add', '-A', '-f', '.');
    await meu('commit', '-q', '--allow-empty', '--no-verify', '-m', 'start');
    const { inteiras, postos } = ligaDependencias({ topo, pasta, ignorados: await fotos.ignorados(), ligacoes });
    anota();
    if (hooks.length) postos.push(...levaScripts(topo, pasta, hooks.map((h) => path.relative(topo, fs.realpathSync.native(h.dir))).filter((d) => !d.startsWith('..') && !path.isAbsolute(d))));
    // Um .gitignore com "node_modules/" não vale para uma ligação de mesmo nome: sem isto ela pareceria um arquivo novo.
    fs.mkdirSync(path.join(pasta, '.git', 'info'), { recursive: true });
    fs.writeFileSync(path.join(pasta, '.git', 'info', 'exclude'), postos.map((p) => `/${p.replace(/[\\*?[\]#! ]/g, '\\$&')}\n`).join(''));
    const aqui = path.join(pasta, path.relative(topo, fs.realpathSync.native(process.cwd())));
    fs.mkdirSync(aqui, { recursive: true });
    return { raiz, pasta, topo, aqui, inteiras, fecha, isolada: { reais: [...new Set([topo, path.resolve(fotos.git.cwd), process.cwd(), ...pastas().flatMap((p) => [p.pasta, p.real])])], ligacoes } };
  } catch (e) { fecha(); throw e; }
}

/** Um caminho da cópia que passa por uma ligação para fora dela levaria ao arquivo de verdade. */
export function exigeNaCopia(pasta, p) {
  if (!dentro(path.dirname(path.join(pasta, p)), pasta)) throw new Error(tr`${p} passa por uma ligação para fora do projeto`);
}

/** O comando cita uma destas pastas pelo caminho inteiro? "/a/loja" não é "/a/loja-2", nem o fim de "./src/a/loja"; em "-C/a/loja" e "//a/loja", é. */
export function citaPasta(comando, pastas) {
  const c = caminhoDe(comando);
  const comeca = (i) => { const antes = /[^\s"'`=;|&(){}<>,:]*$/.exec(c.slice(Math.max(0, i - 300), i))[0]; return !antes || antes[0] === '-' || /[\\/]$/.test(antes); };
  return pastas.map(caminhoDe).some((r) => {
    for (let i = c.indexOf(r); i >= 0; i = c.indexOf(r, i + 1)) if (!/[\p{L}\d_-]/u.test(c[i + r.length] ?? '') && comeca(i)) return true;
    return false;
  });
}

/** O que um agente que trabalha numa cópia não pode, com ou sem aprovação. `fora` são os caminhos da chamada que saem da pasta dele. */
export function barraCopia({ f, args, fora }, { reais, ligacoes }) {
  for (const c of fora) {
    const p = path.resolve(c);
    if (f.le && ligacoes.some((l) => p === l || p.startsWith(l + path.sep))) continue; // ler uma dependência ligada
    throw new Error(`${c} is outside this copy of the project. Only files inside the current directory can be used.`);
  }
  if (typeof args.command === 'string' && citaPasta(args.command, reais)) throw new Error('not run: the command names the folder of the original project, and you work on a copy of it. Use paths relative to the current directory.');
}
