// Ensaio: antes de você aprovar um comando que apaga ou troca arquivos, ele roda numa cópia descartável e mostra o que faria.
// O projeto não é tocado: a cópia não tem ligação nenhuma com ele (nem as das dependências, que o run_before usa), e só entra no ensaio
// o comando que conhecemos inteiro, palavra por palavra. Na dúvida, diz que não dá e por quê.
import { execFileSync } from 'node:child_process';
import { randomUUID } from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import { tr } from '../idioma.mjs';
import { COPIAS } from './antes.mjs';
import { DEPENDENCIAS, apagaCopia } from './copias.mjs';
import { SHELL, limpa, shell } from './ferramentas.mjs';
import { contemPastaPessoal } from './fotos.mjs';
import { nomeDe, separa } from './lexico.mjs';

const MAXIMO = 30_000; // arquivos na cópia
const CONTEUDO = 300e6; // bytes copiados de verdade; o que passar disto entra vazio
const VAZIO = '.newcodex-pasta'; // representa o conteúdo de uma pasta que entrou só pelo nome
const WINDOWS = process.platform === 'win32';

const lista = (s) => s.split(' ');
/** Programas que só mexem em arquivos citados. `sem`: opções sem valor (as de uma letra podem vir juntas); `valor`: as que levam um. Outra opção: não ensaia. */
const POSIX = {
  rm: { sem: lista('-r -R -f -i -I -v -d --recursive --force --verbose --dir --preserve-root --one-file-system'), apaga: true },
  rmdir: { sem: lista('-p -v --parents --verbose --ignore-fail-on-non-empty'), apaga: true },
  unlink: { sem: [], apaga: true },
  mv: { sem: lista('-f -n -v -i -u -T --force --no-clobber --verbose --update'), apaga: true },
  cp: { sem: lista('-r -R -a -f -n -p -v -i -u -T -d -P --recursive --archive --force --no-clobber --verbose --preserve --update'), apaga: true },
  truncate: { sem: lista('-c --no-create'), valor: lista('-s --size'), apaga: true },
  tee: { sem: lista('-a --append'), apaga: true },
  mkdir: { sem: lista('-p -v --parents --verbose') }, touch: { sem: lista('-a -c -m') },
  ls: { sem: lista('-l -a -A -h -R -1 -t -S -r -d -F -s') }, cat: { sem: lista('-n -A') }, pwd: { sem: [] }, true: { sem: [] },
  echo: { texto: true }, printf: { texto: true },
};
const FIND = { teste: lista('-name -iname -path -ipath -wholename -regex -iregex -type -maxdepth -mindepth -mtime -mmin -ctime -cmin -atime -amin -size -newer -perm'), solto: lista('-delete -print -print0 -o -or -a -and -not ! ( ) -prune -empty -depth -mount -xdev -true -false') };
const GIT = {
  reset: { sem: lista('--hard --soft --mixed --merge --keep -q --quiet') }, checkout: { sem: lista('-f --force -q --quiet --ours --theirs -m --merge --no-overlay --overlay') },
  restore: { sem: lista('-S --staged -W --worktree -q --quiet --ours --theirs --overlay --no-overlay'), valor: lista('-s --source') },
  clean: { sem: lista('-f --force -d -x -X -q --quiet -n --dry-run'), valor: lista('-e --exclude') },
  rm: { sem: lista('-r -f --force -q --quiet --cached -n --dry-run --ignore-unmatch') }, mv: { sem: lista('-f --force -k -v --verbose -n --dry-run') },
};
// No PowerShell a opção pode vir encurtada (-r, -fo). `outro`: valores que não são caminho.
const COMUNS = { sem: lista('-verbose -whatif -confirm:$false'), outro: lista('-erroraction -ea -warningaction') };
const psCmd = (nomes, d) => nomes.map((n) => [n, d]);
const POWERSHELL = Object.fromEntries([
  ...psCmd(['remove-item', 'ri', 'rm', 'del', 'erase', 'rd', 'rmdir'], { sem: ['-recurse', '-force'], caminho: ['-path', '-literalpath'], outro: ['-include', '-exclude', '-filter'], apaga: true }),
  ...psCmd(['move-item', 'mi', 'mv', 'move'], { sem: ['-force'], caminho: ['-path', '-literalpath', '-destination'], outro: ['-include', '-exclude', '-filter'], apaga: true }),
  ...psCmd(['copy-item', 'cpi', 'cp', 'copy'], { sem: ['-recurse', '-force', '-container'], caminho: ['-path', '-literalpath', '-destination'], outro: ['-include', '-exclude', '-filter'], apaga: true }),
  ...psCmd(['rename-item', 'rni', 'ren'], { sem: ['-force'], caminho: ['-path', '-literalpath', '-newname'], apaga: true }),
  ...psCmd(['clear-content', 'clc'], { sem: ['-force'], caminho: ['-path', '-literalpath'], apaga: true }),
  ...psCmd(['set-content', 'sc', 'add-content', 'ac'], { sem: ['-force', '-nonewline'], caminho: ['-path', '-literalpath'], outro: ['-value', '-encoding'], segundo: true, apaga: true }),
  ...psCmd(['out-file'], { sem: ['-force', '-append', '-nonewline', '-noclobber'], caminho: ['-filepath', '-literalpath'], outro: ['-encoding', '-width'], apaga: true }),
  ...psCmd(['get-childitem', 'gci', 'ls', 'dir'], { sem: ['-recurse', '-force', '-file', '-directory', '-name', '-hidden'], caminho: ['-path', '-literalpath'], outro: ['-include', '-exclude', '-filter', '-depth'] }),
  ...psCmd(['get-content', 'gc', 'cat', 'type'], { sem: ['-raw', '-force'], caminho: ['-path', '-literalpath'], outro: ['-encoding', '-tail', '-totalcount'] }),
  ...psCmd(['out-null', 'get-location', 'pwd', 'gl'], { sem: [] }),
  ...psCmd(['write-output', 'write-host', 'echo'], { texto: true }),
]);
const PASTAS = new Set(['cd', 'chdir', 'set-location', 'sl']);
const TORTAS = /[\u2013-\u2015\u2018-\u201e]/;
const NADA = new Set(['/dev/null', '$null', 'nul']);

const nao = (motivo) => { throw Object.assign(new Error(motivo), { recusa: true }); };
const absoluto = (t, ps) => t.startsWith('/') || (ps && (t.startsWith('\\') || t.includes(':')));

/** Só para onde o texto aponta, a partir de cada pasta em que o comando pode estar; lança se sair do projeto ou passar por uma ligação. */
function confereCaminho(w, ctx) {
  const { ps } = ctx;
  if (!w.certa) nao(tr`usa uma variável ou um subcomando`);
  if (w.chaves) nao(tr`usa chaves, que viram outros caminhos`);
  if (w.til || (ps && w.t.startsWith('~')) || absoluto(w.t, ps)) nao(tr`cita um caminho absoluto ou a pasta pessoal: ${w.t}`);
  const barras = ps || WINDOWS ? /[\\/]/ : '/';
  const partes = w.t.split(barras);
  const glob = w.globs.length ? w.t.slice(0, w.globs[0]).split(barras).length - 1 : partes.length;
  if (partes.slice(glob).some((p) => p === '..' || (p[0] === '.' && '*?['.includes(p[1])))) nao(tr`o * poderia sair da pasta: ${w.t}`);
  return ctx.pastas.map((pasta) => {
    try { return apartirDe(pasta, partes.slice(0, glob), partes.slice(glob), w, ctx); } catch (e) {
      if (e.recusa && ctx.pastas.length > 1) nao(tr`muda de pasta de um jeito que não sei seguir`);
      throw e;
    }
  });
}

function apartirDe(pasta, certas, resto, w, ctx) {
  const { raiz } = ctx;
  let alvo = pasta;
  let rel = path.relative(raiz, alvo);
  // Degrau a degrau: "../projeto/x" volta para dentro no texto, e na cópia, que tem outro nome, cairia fora dela.
  for (const p of certas) {
    alvo = path.resolve(alvo, p || '.');
    rel = path.relative(raiz, alvo);
    if (rel === '..' || rel.startsWith(`..${path.sep}`) || path.isAbsolute(rel)) nao(tr`mexe fora do projeto: ${w.t}`);
  }
  const degraus = rel.split(path.sep).filter(Boolean);
  const inteiro = [...degraus, ...resto].filter(Boolean);
  if (inteiro.some((p, i) => p.toLowerCase() === '.git' && i < inteiro.length - 1)) nao(tr`mexe dentro da pasta .git`);
  for (let i = 1; i <= degraus.length; i++) {
    const p = path.join(raiz, ...degraus.slice(0, i));
    const st = fs.lstatSync(p, { throwIfNoEntry: false });
    if (!st) break;
    if (st.isSymbolicLink()) nao(tr`passa por uma ligação para outra pasta: ${path.relative(raiz, p)}`);
  }
  // Entra numa pasta de dependências (node_modules/.cache): aí ela precisa estar na cópia com tudo o que tem dentro.
  ctx.fundo ||= inteiro.some((p, i) => i < inteiro.length - 1 && DEPENDENCIAS.test(`${p}/`));
  return alvo;
}

/** Lê as opções; devolve as palavras soltas. */
function opcoesPosix(args, { sem = [], valor = [] }, ctx) {
  const soltos = [];
  for (let i = 0; i < args.length; i++) {
    const { t, certa } = args[i];
    if (!certa) nao(tr`usa uma variável ou um subcomando`);
    if (t === '--') { soltos.push(...args.slice(i + 1)); break; }
    if (!t.startsWith('-') || t === '-') { soltos.push(args[i]); continue; }
    if (sem.includes(t) || (!t.startsWith('--') && [...t.slice(1)].every((c) => sem.includes(`-${c}`)))) continue;
    if (valor.includes(t)) { i++; continue; }
    if (valor.some((v) => t.startsWith(v.startsWith('--') ? `${v}=` : v))) continue;
    nao(tr`usa uma opção que não conheço: ${t}`);
  }
  if (ctx.git) for (const s of soltos) if (!s.certa) nao(tr`usa uma variável ou um subcomando`);
  return soltos;
}

function confereFind(args, ctx) {
  ctx.fundo = true;
  let i = 0;
  for (; i < args.length && !(args[i].t.startsWith('-') || args[i].t === '!' || args[i].t === '('); i++) confereCaminho(args[i], ctx);
  for (; i < args.length; i++) {
    const { t, certa } = args[i];
    if (!certa) nao(tr`usa uma variável ou um subcomando`);
    if (t === '-exec') {
      const f = args.findIndex((a, k) => k > i && (a.t === ';' || (a.t === '+' && args[k - 1].t === '{}')));
      if (f < 0) nao(tr`usa uma opção que não conheço: ${t}`);
      const dele = args.slice(i + 1, f);
      if (!['rm', 'mv', 'cp', 'truncate', 'touch', 'rmdir', 'unlink'].includes(dele[0]?.t)) nao(tr`chama outro programa: ${dele[0]?.t ?? ''}`);
      confereComando({ palavras: dele.map((a) => (a.t === '{}' ? { ...a, t: 'x', chaves: false } : a)), redir: [], env: {} }, ctx);
      i = f;
    } else if (FIND.teste.includes(t)) {
      if (t === '-newer') confereCaminho(args[i + 1] ?? nao(tr`usa uma opção que não conheço: ${t}`), ctx);
      i++;
    } else if (FIND.solto.includes(t)) { if (t === '-delete') ctx.apaga = true; } else nao(tr`usa uma opção que não conheço: ${t}`);
  }
}

function conferePowershell(args, d, ctx) {
  let soltos = 0;
  for (let i = 0; i < args.length; i++) {
    const { t, certa } = args[i];
    if (!t.startsWith('-') || t === '-') {
      if (!certa) nao(tr`usa uma variável ou um subcomando`);
      if (!(d.segundo && soltos > 0)) confereCaminho(args[i], ctx); // Set-Content arquivo conteúdo
      soltos++;
      continue;
    }
    const n = t.toLowerCase();
    if (COMUNS.sem.includes(n)) continue;
    const todas = [...(d.sem ?? []), ...(d.caminho ?? []), ...(d.outro ?? []), ...COMUNS.outro];
    const servem = todas.includes(n) ? [n] : todas.filter((o) => o.startsWith(n));
    if (servem.length !== 1) nao(tr`usa uma opção que não conheço: ${t}`);
    if (d.sem?.includes(servem[0])) { if (servem[0] === '-recurse') ctx.varre = true; continue; }
    // Uma lista (-Include *.log,*.tmp) chega em palavras separadas; as que sobram são lidas como caminho, que é o lado seguro.
    const v = args[++i];
    if (!v) nao(tr`usa uma opção que não conheço: ${t}`);
    if (!v.certa) nao(tr`usa uma variável ou um subcomando`);
    if (d.caminho?.includes(servem[0])) { confereCaminho(v, ctx); soltos++; } else if (['-include', '-exclude', '-filter'].includes(servem[0])) ctx.filtra = true;
  }
}

const ehPasta = (p) => Boolean(fs.statSync(p, { throwIfNoEntry: false })?.isDirectory());

/**
 * Um `cd` que falha, ou que nem roda, deixa o resto do comando na pasta de antes, e aí um "../.." sairia da cópia. Só vale como certo o que
 * entra numa pasta que existe, sem nada antes que a tire do lugar. Num `cd x && …`, vale até o fim dos `&&`; no resto, valem as duas pastas.
 */
function mudaDePasta(c, novas, ctx) {
  const solto = ['|', '||'].includes(ctx.vinha) || c.fim === '|'; // num cano ele roda em outro shell; depois de ||, talvez nem rode
  if (!solto && ctx.vinha !== '&&' && !ctx.apaga && !c.redir.length && novas.every(ehPasta)) ctx.pastas = novas;
  else if (!solto && c.fim === '&&') { ctx.volta.push(...ctx.pastas); ctx.pastas = novas; } else ctx.pastas = [...new Set([...ctx.pastas, ...novas])];
}

function confereComando(c, ctx) {
  const { ps } = ctx;
  if (Object.keys(c.env).length) nao(tr`muda uma variável de ambiente`);
  for (const { op, alvo } of c.redir) {
    if (NADA.has(alvo.t.toLowerCase())) continue;
    if (ps && TORTAS.test(alvo.t)) nao(tr`usa uma opção que não conheço: ${alvo.t}`);
    confereCaminho(alvo, ctx);
    if (op.startsWith('>') && !op.startsWith('>>') && ctx.pastas.some((p) => fs.existsSync(path.resolve(p, alvo.t)))) ctx.trocaPorSinal = true;
  }
  const [prog, ...args] = c.palavras;
  if (!prog) return;
  // Para o PowerShell, aspas e traços tipográficos valem como os comuns; o leitor os toma por letras.
  const torta = ps && c.palavras.find((w) => TORTAS.test(w.t));
  if (torta) nao(tr`usa uma opção que não conheço: ${torta.t}`);
  if (!prog.certa) nao(tr`usa uma variável ou um subcomando`);
  const nome = nomeDe(prog.t);
  if (nome !== prog.t.toLowerCase() && !(nome === 'git' && prog.t.toLowerCase() === 'git.exe')) nao(tr`chama outro programa: ${prog.t}`); // ./rm não é o rm
  if (PASTAS.has(nome)) {
    if (args.length !== 1 || args[0].globs.length || args[0].t.startsWith('-')) nao(tr`muda de pasta de um jeito que não sei seguir`);
    mudaDePasta(c, confereCaminho(args[0], ctx), ctx);
    return;
  }
  if (nome === 'git') {
    const [sub, ...resto] = args;
    if (!sub?.certa || !Object.hasOwn(GIT, sub.t)) nao(tr`chama outro programa: ${`git ${sub?.t ?? ''}`.trim()}`);
    ctx.git = ctx.apaga = true;
    for (const w of opcoesPosix(resto.filter((a) => !(a.t === '--' && a.certa)), GIT[sub.t], ctx)) if (!w.t.startsWith(':')) confereCaminho({ ...w, globs: [] }, ctx); // HEAD~3 e origin/main passam por caminho; não faz mal
    return;
  }
  if (!ps && nome === 'find') return confereFind(args, ctx);
  const tabela = ps ? POWERSHELL : POSIX;
  if (!Object.hasOwn(tabela, nome)) nao(tr`chama outro programa: ${prog.t}`);
  const d = tabela[nome];
  if (d.apaga) ctx.apaga = true;
  if (d.texto) { if (args.some((a) => !a.certa)) nao(tr`usa uma variável ou um subcomando`); return; }
  if (ps) return conferePowershell(args, d, ctx);
  for (const w of opcoesPosix(args, d, ctx)) confereCaminho(w, ctx);
}

const DESTROI = new Set(['rm', 'rmdir', 'unlink', 'mv', 'cp', 'truncate', 'shred', 'remove-item', 'ri', 'del', 'erase', 'rd', 'move-item', 'mi', 'move', 'copy-item', 'cpi', 'copy', 'clear-content', 'clc', 'rename-item', 'ren', 'rni', 'set-content', 'sc']);
/** Cita um programa que apaga ou troca arquivos: só aí vale dizer que o ensaio não dá. */
const mexeEmArquivo = ({ palavras: [p, sub, ...resto] }) => {
  const n = p ? nomeDe(p.t) : '';
  return DESTROI.has(n) || (n === 'git' && Object.hasOwn(GIT, sub?.t ?? '')) || (n === 'find' && [sub, ...resto].some((a) => a?.t === '-delete' || a?.t === '-exec'));
};

/** null: o comando não apaga nem troca arquivos. { motivo }: não dá para ensaiar. { plano }: dá. */
export function ensaiavel(comando, { sh = SHELL, pasta = process.cwd() } = {}) {
  const ps = sh !== 'bash';
  const { comandos, simples } = separa(comando, sh);
  const mexe = comandos.some(mexeEmArquivo);
  const ctx = { ps, raiz: path.resolve(pasta), pastas: [path.resolve(pasta)], volta: [], vinha: '', apaga: false, git: false, fundo: false };
  try {
    if (contemPastaPessoal(ctx.raiz)) nao(tr`o projeto é a sua pasta pessoal`);
    if (!simples) nao(tr`tem um bloco, um laço ou um subcomando`);
    for (const c of comandos) {
      if (c.fim === '&') nao(tr`deixa algo rodando em segundo plano`);
      confereComando(c, ctx);
      if (c.fim !== '&&' && ctx.volta.length) { ctx.pastas = [...new Set([...ctx.pastas, ...ctx.volta])]; ctx.volta = []; }
      ctx.vinha = c.fim;
    }
  } catch (e) {
    if (!e.recusa) return null; // caminho que o sistema não aceita, por exemplo: o comando vai falhar sozinho
    return mexe ? { motivo: e.message } : null;
  }
  // Uma busca que filtra entra nas pastas de dependências; apagar a pasta inteira não precisa.
  return ctx.apaga || ctx.trocaPorSinal ? { plano: { git: ctx.git, fundo: ctx.fundo || Boolean(ctx.varre && (ctx.filtra || comandos.some((c) => c.fim === '|'))), ps } } : null;
}

// ---------- a cópia ----------

/** A pasta .git da cópia: as mesmas versões, lidas do repositório de verdade (que só é lido), sem hooks, endereços nem configuração dele. */
function gitDaCopia(raiz, copia) {
  const pega = (...args) => execFileSync('git', args, { cwd: raiz, encoding: 'utf8', windowsHide: true, stdio: ['ignore', 'pipe', 'ignore'] }).trim();
  const [dele, comum] = pega('rev-parse', '--path-format=absolute', '--git-dir', '--git-common-dir').split('\n').map((l) => l.trim());
  const g = path.join(copia, '.git');
  if (fs.existsSync(path.join(comum, 'reftable'))) nao(tr`o repositório usa um formato do Git que não sei copiar`);
  fs.mkdirSync(path.join(g, 'objects', 'info'), { recursive: true });
  fs.mkdirSync(path.join(g, 'refs'));
  fs.writeFileSync(path.join(g, 'objects', 'info', 'alternates'), `${path.join(comum, 'objects').replaceAll('\\', '/')}\n`);
  for (const f of ['HEAD', 'index']) if (fs.existsSync(path.join(dele, f))) fs.copyFileSync(path.join(dele, f), path.join(g, f));
  for (const f of ['packed-refs', 'shallow', path.join('info', 'exclude'), path.join('info', 'attributes')]) {
    if (!fs.existsSync(path.join(comum, f))) continue;
    fs.mkdirSync(path.dirname(path.join(g, f)), { recursive: true });
    fs.copyFileSync(path.join(comum, f), path.join(g, f));
  }
  if (fs.existsSync(path.join(comum, 'refs'))) fs.cpSync(path.join(comum, 'refs'), path.join(g, 'refs'), { recursive: true });
  const conf = ['[core]', '\trepositoryformatversion = 0', '\tbare = false', `\thooksPath = ${path.join(g, 'sem-hooks').replaceAll('\\', '/')}`,
    '\tsymlinks = false']; // o Git não cria ligação nenhuma: uma que está no commit poderia levar o resto do comando para fora da cópia
  for (const k of ['autocrlf', 'eol', 'safecrlf', 'fileMode', 'ignoreCase', 'longpaths', 'precomposeUnicode']) {
    let v;
    try { v = pega('config', '--get', `core.${k}`); } catch { continue; }
    if (v) conf.push(`\t${k} = ${v}`);
  }
  fs.writeFileSync(path.join(g, 'config'), `${conf.join('\n')}\n`);
}

/** Monta a cópia andando pelo projeto. Nenhuma ligação que saia dela entra: vira um arquivo vazio. Devolve o que há nela. */
async function monta(raiz, copia, { git, fundo }) {
  let [n, bytes] = [0, 0];
  const cheio = () => { if (++n > MAXIMO) nao(tr`o projeto tem arquivos demais (mais de ${MAXIMO})`); };
  const escreveVazio = (p) => fs.writeFileSync(p, '');
  const copias = [];
  /** `oco`: só a forma da pasta, sem conteúdo. */
  const anda = (de, para, oco, topo) => {
    fs.mkdirSync(para, { recursive: true });
    for (const e of fs.readdirSync(de, { withFileTypes: true })) {
      const [a, b] = [path.join(de, e.name), path.join(para, e.name)];
      cheio();
      if (e.name === '.git') {
        if (topo && git) continue; // a dele entra depois
        if (git) nao(tr`há outro repositório dentro deste: ${path.relative(raiz, de)}`);
        if (!e.isDirectory()) escreveVazio(b); else if (fundo) anda(a, b, true); else { fs.mkdirSync(b); escreveVazio(path.join(b, VAZIO)); }
        continue;
      }
      if (e.isSymbolicLink()) {
        const alvo = fs.readlinkSync(a);
        const la = path.resolve(path.dirname(b), alvo);
        const rel = path.relative(copia, la);
        if (oco || path.isAbsolute(alvo) || rel.startsWith('..') || path.isAbsolute(rel)) escreveVazio(b);
        else try { fs.symlinkSync(alvo, b, fs.statSync(a, { throwIfNoEntry: false })?.isDirectory() ? 'dir' : 'file'); } catch { escreveVazio(b); } // o Windows pode não deixar criar
      } else if (e.isDirectory()) {
        const dep = oco || DEPENDENCIAS.test(`${e.name}/`);
        if (dep && !oco && !fundo) { fs.mkdirSync(b); escreveVazio(path.join(b, VAZIO)); } else anda(a, b, dep);
      } else if (!e.isFile() || oco) escreveVazio(b);
      else {
        bytes += fs.statSync(a).size;
        if (bytes <= CONTEUDO) copias.push([a, b]);
        else if (git) nao(tr`o projeto é grande demais para copiar (mais de ${CONTEUDO / 1e6} MB)`); else escreveVazio(b);
      }
    }
  };
  anda(raiz, copia, false, true);
  for (let i = 0; i < copias.length; i += 64) await Promise.all(copias.slice(i, i + 64).map(([a, b]) => fs.promises.copyFile(a, b, fs.constants.COPYFILE_FICLONE)));
  if (git) gitDaCopia(raiz, copia);
  // Uma ligação que passa por outra só mostra para onde vai com tudo no lugar.
  const real = fs.realpathSync.native(copia);
  for (const [rel, x] of retrato(copia)) {
    if (!x.ligacao) continue;
    const p = path.join(copia, rel);
    let destino;
    try { destino = fs.realpathSync.native(p); } catch { destino = null; }
    const la = destino && path.relative(real, destino);
    if (destino && (la === '..' || la.startsWith(`..${path.sep}`) || path.isAbsolute(la))) { fs.unlinkSync(p); escreveVazio(p); }
  }
}

/** Tudo o que há na pasta: caminho com "/" -> { pasta, ligacao, marca }. Não segue ligações nem entra no .git do topo. */
function retrato(copia, git = false) {
  const m = new Map();
  const anda = (dir, rel) => {
    for (const e of fs.readdirSync(dir, { withFileTypes: true })) {
      const r = rel ? `${rel}/${e.name}` : e.name;
      const p = path.join(dir, e.name);
      if (e.isDirectory()) { m.set(r, { pasta: true }); if (!(git && r === '.git')) anda(p, r); continue; }
      const st = fs.lstatSync(p);
      m.set(r, { ligacao: st.isSymbolicLink(), marca: `${st.size} ${st.mtimeMs} ${st.ctimeMs} ${st.ino}` });
    }
  };
  anda(copia, '');
  return m;
}

const iguais = (a, b) => { try { const [x, y] = [fs.statSync(a), fs.statSync(b)]; return x.size === y.size && fs.readFileSync(a).equals(fs.readFileSync(b)); } catch { return false; } };

/** Junta o que é de uma pasta que saiu ou entrou inteira. Devolve [{ path, n }], n nulo quando não contamos o que há dentro. */
function junta(nomes, m, outro) {
  const some = nomes.filter((r) => m.get(r).pasta && !outro.has(r)).sort((a, b) => a.length - b.length);
  const pastas = [];
  for (const r of some) if (!pastas.some((p) => r.startsWith(`${p}/`))) pastas.push(r);
  const n = new Map(pastas.map((p) => [p, 0]));
  const soltos = [];
  for (const r of nomes) {
    if (m.get(r).pasta) continue;
    let dona = r;
    do { dona = dona.slice(0, Math.max(0, dona.lastIndexOf('/'))); } while (dona && !n.has(dona));
    if (!dona) soltos.push({ path: r }); else if (r.endsWith(`/${VAZIO}`)) n.set(dona, NaN); else n.set(dona, n.get(dona) + 1);
  }
  return [...pastas.map((p) => ({ path: `${p}/`, n: Number.isNaN(n.get(p)) ? null : n.get(p) })), ...soltos].sort((a, b) => (a.path < b.path ? -1 : 1));
}

/**
 * Roda o comando na cópia e devolve { apagados, mudados, criados, codigo, saida, git }. Lança (com `recusa`) quando não dá.
 * A cópia some no fim, também quando algo falha.
 */
export async function ensaia(comando, { git, fundo }, { sinal, ui, pasta = process.cwd() } = {}) {
  let raiz = path.resolve(pasta);
  if (git) { // clean e reset valem para o repositório inteiro, mesmo de dentro de uma subpasta
    try { raiz = path.resolve(execFileSync('git', ['rev-parse', '--path-format=absolute', '--show-toplevel'], { cwd: raiz, encoding: 'utf8', windowsHide: true, stdio: ['ignore', 'pipe', 'ignore'] }).trim()); } catch { nao(tr`esta pasta não é um repositório Git`); }
    if (contemPastaPessoal(raiz)) nao(tr`o projeto é a sua pasta pessoal`);
  }
  // Segunda defesa: a análise do comando já recusa o que sai da cópia, mas ela mora perto do login. Com doze pastas vazias acima, um "../.."
  // que escapasse só encontraria o vazio.
  const fosso = path.join(COPIAS, randomUUID().slice(0, 8));
  const copia = path.join(fosso, ...'abcdefghijkl');
  let sobrou = false;
  try {
    fs.mkdirSync(copia, { recursive: true, mode: 0o700 });
    await monta(raiz, copia, { git, fundo });
    sinal?.throwIfAborted();
    const antes = retrato(copia, git);
    const dentroDela = path.join(copia, path.relative(fs.realpathSync.native(raiz), fs.realpathSync.native(pasta)));
    // Nada do ambiente pode apontar o Git de volta para o repositório de verdade, nem levar um `cd src` a outra pasta de mesmo nome (CDPATH).
    const ambiente = { ...Object.fromEntries(Object.keys(process.env).filter((k) => k.toUpperCase().startsWith('GIT_')).map((k) => [k, undefined])), CDPATH: undefined, GIT_LFS_SKIP_SMUDGE: '1', GIT_TERMINAL_PROMPT: '0', GIT_CEILING_DIRECTORIES: path.dirname(copia) };
    const bruto = await shell({ command: comando, timeout_s: 30 }, { sinal, pasta: dentroDela, ambiente, inteiro: true });
    sinal?.throwIfAborted();
    const fim = bruto.lastIndexOf('\n[');
    const depois = retrato(copia, git);
    const apagados = [...antes.keys()].filter((r) => !depois.has(r));
    const criados = [...depois.keys()].filter((r) => !antes.has(r));
    const mudados = [...depois].filter(([r, x]) => { const a = antes.get(r); return a && !x.pasta && a.marca !== x.marca && !(fs.existsSync(path.join(raiz, r)) && iguais(path.join(raiz, r), path.join(copia, r))); }).map(([r]) => ({ path: r }));
    return { apagados: junta(apagados, antes, depois), criados: junta(criados, depois, antes), mudados, fim: bruto.slice(fim + 2, -1), saida: bruto.slice(0, fim).trim(), git };
  } finally {
    try { sobrou = !apagaCopia(fosso, []); } catch { sobrou = true; }
    if (sobrou) ui?.aviso?.(tr`não consegui apagar a cópia temporária em ${fosso}`);
  }
}

const MOSTRA = 40;
/** O que você lê antes de decidir. */
export function relatorio({ apagados, mudados, criados, fim, saida, git }) {
  const bloco = (titulo, sinal, itens) => (itens.length ? [titulo, ...itens.slice(0, MOSTRA).map((x) => `${sinal} ${limpa(x.path)}${x.n === null ? ` ${tr`(a pasta inteira)`}` : x.n ? ` ${tr`(${x.n} arquivos)`}` : ''}`), ...(itens.length > MOSTRA ? [tr`… mais ${itens.length - MOSTRA}`] : [])] : []);
  const nada = !apagados.length && !mudados.length && !criados.length;
  return [tr`Ensaio numa cópia; o seu projeto não foi tocado:`,
    ...bloco(tr`Apagaria:`, '-', apagados), ...bloco(tr`Mudaria:`, '~', mudados), ...bloco(tr`Criaria:`, '+', criados),
    ...(nada ? [tr`Nenhum arquivo mudaria.`] : []),
    ...(fim === 'exit code 0' ? [] : [tr`Na cópia o comando não terminou bem (${limpa(fim)}): ${limpa(saida).split('\n').slice(-3).join(' ')}`]),
    ...(git ? [tr`O ensaio mostra os arquivos, não o histórico: commits e o que está no stage podem mudar também.`] : [])].join('\n');
}
