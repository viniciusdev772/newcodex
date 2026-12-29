// Foto dos arquivos antes e depois de cada turno, para o /undo cobrir também o que o shell fez.
// Usa o Git só como depósito, num repositório nosso e temporário: o do usuário não é tocado.
import { execFile, spawn } from 'node:child_process';
import { once } from 'node:events';
import { randomUUID } from 'node:crypto';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { tr } from '../idioma.mjs';

const LIMITES = [10e6, 1e6, 200e3]; // por arquivo; desce um degrau enquanto a foto não couber em TOTAL
const TOTAL = 200e6; // soma dos arquivos de uma foto
const MAXIMO = 50_000; // arquivos por foto

/** `aceita`: um código de saída que também é resposta. */
function roda(args, { entrada, aceita, ...opcoes }) {
  return new Promise((ok, erro) => {
    const p = execFile('git', ['-c', 'core.fsmonitor=false', '-c', 'core.longpaths=true', ...(args[0] === 'check-ignore' ? [] : ['--literal-pathspecs']), ...args],
      { maxBuffer: 200e6, windowsHide: true, timeout: 120_000, ...opcoes },
      (e, saida, stderr) => (e && !(aceita && e.code === aceita) ? erro(new Error(String(stderr).trim().split('\n').at(-1) || e.message)) : ok(saida)));
    p.stdin.on('error', () => {}).end(entrada ?? '');
  });
}
const lista = (s) => s.split('\0').filter(Boolean);
/** lstat, ou undefined se não existe, também quando uma pasta do caminho virou arquivo: aí o throwIfNoEntry não basta fora do Windows. */
export function olha(p) {
  try { return fs.lstatSync(p, { throwIfNoEntry: false }); } catch (e) { if (['ENOTDIR', 'ELOOP'].includes(e.code)) return undefined; throw e; }
}
/** Pasta para o Git: no Windows, ele entra numa junção como numa pasta comum. */
const ehPasta = (p, st = olha(p)) => Boolean(st?.isDirectory() || (process.platform === 'win32' && st?.isSymbolicLink() && fs.statSync(p, { throwIfNoEntry: false })?.isDirectory()));
/** Pasta sem nenhum arquivo, nem nas de dentro. */
export const oca = (p) => fs.readdirSync(p, { withFileTypes: true }).every((e) => e.isDirectory() && oca(path.join(p, e.name)));

/** Pasta do usuário, ou uma acima dela: varrer isso levaria minutos e não é um projeto. */
export function contemPastaPessoal(pasta) {
  const rel = path.relative(pasta, os.homedir());
  return rel !== '..' && !rel.startsWith(`..${path.sep}`) && !path.isAbsolute(rel);
}

export class Fotos {
  /** `pasta` é só nossa e pode ser apagada; `ignora` vale quando o projeto não usa Git; `raiz` é o projeto, se não for a pasta atual. */
  constructor(pasta, ignora = [], raiz = undefined) {
    this.raiz = raiz;
    this.pasta = pasta;
    this.ignora = ignora;
    this.limite = LIMITES[0];
    // Quem ficou fora de uma foto fica fora de todas. Se entrasse só na segunda, pareceria criado
    // pelo agente, e desfazer apagaria um arquivo que já era do usuário.
    this.fora = new Set();
    this.tocados = new Set(); // só no modo pontual
  }

  get reduzida() { return this.limite < LIMITES[0]; }

  /** Descobre o repositório e abre o depósito. Uma vez só. */
  prepara() { return (this.pronto ??= this.#prepara()); }

  async #prepara() {
    let topo = this.raiz ?? process.cwd();
    let exclui = this.ignora.map((p) => `${p}/\n`).join('');
    this.versionados = [];
    try {
      const [t, arq] = (await roda(['rev-parse', '--path-format=absolute', '--show-toplevel', '--git-path', 'info/exclude'], { cwd: topo })).trim().split('\n');
      topo = t;
      exclui = fs.existsSync(arq) ? fs.readFileSync(arq, 'utf8') : '';
      this.versionados = lista(await roda(['ls-files', '-z'], { cwd: topo })); // inclui os que o .gitignore esconderia
    } catch { /* projeto sem Git */ }
    // Na pasta pessoal a foto cobre só os arquivos que o agente editar; varrer tudo levaria minutos.
    this.pontual = contemPastaPessoal(topo);
    if (this.pontual) this.versionados = [];
    fs.mkdirSync(this.pasta, { recursive: true });
    this.git = { cwd: topo, env: { ...process.env, GIT_DIR: this.pasta, GIT_WORK_TREE: topo, GIT_INDEX_FILE: path.join(this.pasta, 'index') } };
    await roda(['init', '-q'], this.git);
    fs.mkdirSync(path.join(this.pasta, 'info'), { recursive: true });
    fs.writeFileSync(path.join(this.pasta, 'info', 'exclude'), exclui);
    // Bytes exatos: sem conversão de fim de linha, LFS ou outro filtro, na ida e na volta.
    fs.writeFileSync(path.join(this.pasta, 'info', 'attributes'), '* -text -eol -filter -ident -working-tree-encoding\n');
  }

  /** Grava muitos arquivos num pacote só. O índice faria um arquivo por objeto, dezenas de vezes mais lento no Windows. */
  async #importa(arquivos) {
    const p = spawn('git', ['-c', 'core.compression=1', 'fast-import', '--quiet', '--done'], { ...this.git, windowsHide: true, stdio: ['pipe', 'ignore', 'ignore'] });
    p.stdin.on('error', () => {});
    const fim = once(p, 'close');
    for (let i = 0; i < arquivos.length && p.exitCode === null;) {
      const lote = [];
      for (let soma = 0; i < arquivos.length && lote.length < 64 && soma < 8e6; i++) {
        lote.push(fs.promises.readFile(path.join(this.git.cwd, arquivos[i][0])).catch(() => null));
        soma += arquivos[i][1];
      }
      for (const b of await Promise.all(lote)) {
        if (!b) continue;
        p.stdin.write(`blob\ndata ${b.length}\n`);
        p.stdin.write(b);
        if (!p.stdin.write('\n')) await Promise.race([once(p.stdin, 'drain'), fim]);
      }
    }
    p.stdin.end('done\n');
    await fim; // se falhou, o índice grava o que faltar; só fica mais lento
  }

  /** Guarda o estado atual e devolve o identificador dele. Uma por vez: as fotos dividem o mesmo índice. */
  tira() {
    const vez = Promise.resolve(this.fila).then(() => this.#tira());
    this.fila = vez.catch(() => {});
    return vez;
  }

  async #tira() {
    await this.prepara();
    const vistos = this.pontual ? [] : lista(await roda(['ls-files', '-omdtz', '--exclude-standard'], this.git)); // "? novo", "C mudado", "R apagado"
    const quando = Date.now() + 1;
    const novos = new Set(this.ultima ? vistos.filter((l) => l[0] === '?').map((l) => l.slice(2)) : []);
    // Atrás de uma pasta que hoje é uma ligação, o Git acharia outro arquivo e se recusaria a guardá-lo.
    const ligadas = new Map([['.', false]]);
    const ligada = (d) => { if (!ligadas.has(d)) ligadas.set(d, ligada(path.posix.dirname(d)) || Boolean(olha(path.join(this.git.cwd, d))?.isSymbolicLink() && !ehPasta(path.join(this.git.cwd, d)))); return ligadas.get(d); };
    const sairam = new Set(vistos.filter((l) => l[0] === 'R' || (l[0] === 'C' && ligada(path.posix.dirname(l.slice(2))))).map((l) => l.slice(2)));
    this.versionados = this.versionados.filter((f) => !ligada(path.posix.dirname(f)));
    const mudados = this.pontual ? this.tocados : new Set([...vistos.map((l) => l.slice(2)), ...this.versionados]);
    if (mudados.size > MAXIMO) throw new Error(tr`mais de ${MAXIMO} arquivos no projeto`);
    const tamanho = new Map();
    const velhos = []; // aparecem agora, mas nasceram antes da última foto
    for (const f of mudados) {
      if (f.endsWith('/') || this.fora.has(f)) continue; // barra no fim: outro repositório dentro deste
      const st = sairam.has(f) ? undefined : olha(path.join(this.git.cwd, f));
      if (st?.isDirectory()) { if (!this.versionados.includes(f)) sairam.add(f); continue; } // era arquivo e virou pasta; uma versionada é um submódulo
      if (sairam.has(f)) continue;
      tamanho.set(f, st?.size ?? 0);
      if (st && st.birthtimeMs < this.ultima?.quando && novos.has(f)) velhos.push(f);
    }
    // Um pedido que muda o .gitignore faria um .env que já existia parecer criado por ele, e desfazer o apagaria.
    if (velhos.length) for (const f of await this.#ignoradosEm(this.ultima.foto, velhos)) { this.fora.add(f); tamanho.delete(f); }
    const cabe = (limite) => [...tamanho.values()].reduce((s, t) => (t <= limite ? s + t : s), 0) <= TOTAL;
    const limite = LIMITES.find((l) => l <= this.limite && cabe(l));
    if (!limite) throw new Error(tr`mais de ${TOTAL / 1e6} MB só em arquivos pequenos`);
    this.limite = limite;
    const guarda = [];
    for (const par of tamanho) {
      if (par[1] <= limite) guarda.push(par);
      else this.fora.add(par[0]);
    }
    if (guarda.length > 200) await this.#importa(guarda);
    await this.#indexa(this.git, guarda.map(([f]) => f), [...sairam].filter((f) => !this.fora.has(f)));
    this.versionados = []; // já estão no nosso índice; daqui em diante só o que mudar
    const foto = (await roda(['write-tree'], this.git)).trim();
    this.ultima = { foto, quando };
    return foto;
  }

  /** Os que saem vão antes e sem olhar o disco: o Git se recusa a tirar um cujo lugar é hoje uma pasta, ou cuja pasta virou uma ligação. */
  async #indexa(git, entram, saem) {
    if (saem.length) await roda(['update-index', '--force-remove', '-z', '--stdin'], { ...git, entrada: saem.join('\0') });
    if (entram.length) await roda(['update-index', '--add', '--remove', '--replace', '-z', '--stdin'], { ...git, entrada: entram.join('\0') });
  }

  /** Este arquivo não está mais no lugar dele. O que se acha seguindo uma ligação é outro arquivo. */
  #sumiu(p) {
    const partes = p.split('/');
    const st = olha(path.join(this.git.cwd, p));
    return !st || st.isDirectory() || !partes.slice(1).every((_, i) => ehPasta(path.join(this.git.cwd, ...partes.slice(0, i + 1))));
  }

  /** Quais destes caminhos os .gitignore de uma foto escondiam. */
  async #ignoradosEm(foto, caminhos) {
    const regras = lista(await roda(['ls-tree', '-r', '-z', '--name-only', foto], this.git)).filter((f) => path.posix.basename(f) === '.gitignore');
    const pasta = path.join(this.pasta, `regras-${randomUUID().slice(0, 8)}`);
    fs.mkdirSync(pasta);
    try {
      if (regras.length) await this.copia(foto, pasta, regras);
      // Sai com 1 quando nenhum está. Não aceita --literal-pathspecs: o "./" impede que um nome com ":" no começo vire outra coisa.
      const git = { cwd: pasta, env: { ...this.git.env, GIT_WORK_TREE: pasta } };
      return await roda(['check-ignore', '--no-index', '-z', '--stdin'], { ...git, entrada: caminhos.map((c) => `./${c}`).join('\0'), aceita: 1 }).then((s) => lista(s).map((c) => c.slice(2)));
    } finally { fs.rmSync(pasta, { recursive: true, force: true, maxRetries: 3 }); }
  }

  /**
   * Modo pontual: o agente vai editar `caminhos` pela primeira vez. O conteúdo de agora entra nas fotos já
   * tiradas; sem isso o arquivo pareceria criado pelo agente, e desfazer o apagaria.
   */
  toca(caminhos, fotos) {
    const vez = Promise.resolve(this.fila).then(async () => {
      const novos = [...new Set(caminhos.map((c) => path.relative(this.git.cwd, path.resolve(c)).replaceAll('\\', '/')))]
        .filter((f) => !f.startsWith('../') && !path.isAbsolute(f) && !this.tocados.has(f) && !this.fora.has(f));
      const existem = [];
      for (const f of novos) {
        const st = olha(path.join(this.git.cwd, f));
        if (st && (!st.isFile() || st.size > this.limite)) { this.fora.add(f); continue; }
        this.tocados.add(f);
        if (st) existem.push(f);
      }
      if (!existem.length) return fotos;
      const git = { ...this.git, env: { ...this.git.env, GIT_INDEX_FILE: path.join(this.pasta, 'index-toca') } };
      const saida = [];
      for (const foto of fotos) {
        await roda(['read-tree', foto], git);
        await roda(['update-index', '--add', '-z', '--stdin'], { ...git, entrada: existem.join('\0') });
        saida.push((await roda(['write-tree'], git)).trim());
      }
      return saida;
    });
    this.fila = vez.catch(() => {});
    return vez;
  }

  async mudancas(a, b) {
    const campos = lista(await roda(['diff-tree', '-r', '-z', '--no-renames', '--name-status', a, b], this.git));
    return Array.from({ length: campos.length / 2 }, (_, i) => ({ tipo: campos[i * 2], path: campos[i * 2 + 1] }));
  }

  diff(a, b, arquivo) {
    return roda(['diff', '--no-ext-diff', '--no-textconv', '--no-renames', '--patch', a, b, ...(arquivo ? ['--', arquivo] : [])], this.git);
  }

  /** Quantos bytes cada um destes arquivos tem numa foto. O que não está nela não aparece. */
  async tamanhos(foto, arquivos) {
    return new Map(lista(await roda(['ls-tree', '-r', '-l', '-z', foto, '--', ...arquivos], this.git)).map((l) => { const t = l.indexOf('\t'); return [l.slice(t + 1), Number(l.slice(0, t).split(' ').at(-1)) || 0]; }));
  }

  /** Como diff(), de vários arquivos e com o conteúdo inteiro de cada um, na ordem de mudancas(). Não segue o diff.* do Git da pessoa, que mudaria a ordem. */
  inteiros(a, b, arquivos, contexto = 10_000_000) {
    return roda(['diff-tree', '-r', '--no-ext-diff', '--no-textconv', '--no-renames', '--patch', `-U${contexto}`, a, b, '--', ...arquivos], this.git);
  }

  /** Arquivos que mudaram, com linhas somadas e tiradas (null em arquivo binário). */
  async resumo(a, b) {
    const tipos = new Map((await this.mudancas(a, b)).map((m) => [m.path, m.tipo]));
    return lista(await roda(['diff', '--no-ext-diff', '--no-textconv', '--no-renames', '--numstat', '-z', a, b], this.git)).map((l) => {
      const [, mais, menos, arquivo] = l.match(/^(\S+)\t(\S+)\t([\s\S]+)$/);
      return { path: arquivo, tipo: tipos.get(arquivo), mais: mais === '-' ? null : Number(mais), menos: menos === '-' ? null : Number(menos) };
    });
  }

  /** Escreve uma foto, ou só estes arquivos dela, numa pasta vazia, sem tocar no projeto nem no índice das fotos. */
  async copia(foto, pasta, arquivos) {
    // Um índice por cópia: o bench tira várias ao mesmo tempo, todas com o nome do projeto, e uma apagaria o da outra no meio.
    const git = { ...this.git, env: { ...this.git.env, GIT_INDEX_FILE: path.join(this.pasta, `index-${randomUUID().slice(0, 8)}`) } };
    await roda(['read-tree', foto], git);
    await roda(['checkout-index', ...(arquivos ? ['-z', '--stdin'] : ['-a']), '-f', `--prefix=${pasta.replaceAll('\\', '/')}/`], { ...git, entrada: arquivos?.join('\0') });
    fs.rmSync(git.env.GIT_INDEX_FILE, { force: true });
  }

  /** O que o .gitignore esconde, sem entrar nas pastas inteiras: "node_modules/", ".env"... */
  async ignorados() {
    return lista(await roda(['ls-files', '-oiz', '--exclude-standard', '--directory'], this.git)).filter((f) => !f.startsWith('../'));
  }

  /** Volta de `depois` para `antes`. O que o usuário mudou depois do turno fica como está. */
  async desfaz(antes, depois) {
    const seus = new Set((await this.mudancas(depois, await this.tira())).map((m) => m.path));
    const todas = await this.mudancas(antes, depois);
    let voltar = todas.filter((m) => !seus.has(m.path));
    for (const m of voltar) if (m.tipo === 'A') fs.rmSync(path.join(this.git.cwd, m.path), { force: true });
    // O que ainda ocupa o lugar de um arquivo a restaurar não é do pedido.
    const presos = new Set(voltar.filter((m) => m.tipo !== 'A' && this.#ocupado(m.path)).map((m) => m.path));
    voltar = voltar.filter((m) => !presos.has(m.path));
    await this.repoe(antes, voltar.filter((m) => m.tipo !== 'A').map((m) => m.path));
    return { feitos: voltar.map((m) => m.path), pulados: todas.filter((m) => seus.has(m.path) || presos.has(m.path)).map((m) => m.path) };
  }

  /** Há outra coisa no lugar deste arquivo: uma pasta com algo dentro, ou um arquivo onde deveria haver uma pasta. O Git apagaria os dois sem dizer nada. */
  #ocupado(p) {
    const partes = p.split('/');
    for (let i = 1; i <= partes.length; i++) {
      const aqui = path.join(this.git.cwd, ...partes.slice(0, i));
      const st = fs.lstatSync(aqui, { throwIfNoEntry: false });
      if (!st) return false;
      if (i === partes.length) return st.isDirectory() && !oca(aqui);
      if (!ehPasta(aqui, st)) return true;
    }
  }

  /** O que há destes arquivos numa foto, sem o conteúdo: caminho -> "modo sha". Dois iguais são o mesmo arquivo. */
  async selos(foto, arquivos) {
    const quer = new Set(arquivos);
    return new Map(lista(await roda(['ls-tree', '-r', '-z', foto, ...(arquivos.length <= 50 ? ['--', ...arquivos] : [])], this.git)).flatMap((l) => {
      const t = l.indexOf('\t');
      const [modo, tipo, sha] = l.slice(0, t).split(' ');
      return tipo === 'blob' && quer.has(l.slice(t + 1)) ? [[l.slice(t + 1), `${modo} ${sha}`]] : [];
    }));
  }

  /** O conteúdo exato destes arquivos numa foto: caminho -> { modo, conteudo }. O que não está nela não aparece. Duas chamadas ao Git, sejam quantos forem. */
  async blobs(foto, arquivos) {
    const selos = await this.selos(foto, arquivos);
    const saida = new Map();
    if (!selos.size) return saida;
    const tudo = await roda(['cat-file', '--batch'], { ...this.git, encoding: 'buffer', entrada: [...selos.values()].map((s) => `${s.split(' ')[1]}\n`).join('') });
    let i = 0;
    for (const [p, selo] of selos) { // "<sha> blob <tamanho>\n<conteúdo>\n"
      const fim = tudo.indexOf(10, i);
      const n = Number(tudo.toString('latin1', i, fim).split(' ')[2]);
      saida.set(p, { modo: selo.split(' ')[0], conteudo: tudo.subarray(fim + 1, fim + 1 + n) });
      i = fim + 2 + n;
    }
    return saida;
  }

  /** Todos os arquivos comuns de uma foto: caminho -> sha do conteúdo. */
  async arvore(foto) {
    const pronta = this.arvores?.get(foto);
    if (pronta) return pronta;
    const saida = new Map();
    for (const l of lista(await roda(['ls-tree', '-r', '-z', foto], this.git))) if (l.startsWith('100')) { const t = l.indexOf('\t'); saida.set(l.slice(t + 1), l.slice(12, t)); } // "100644 blob <sha>"
    this.arvores = new Map([...this.arvores ?? [], [foto, saida]].slice(-2)); // a de depois de um pedido costuma ser a de antes do seguinte
    return saida;
  }

  /** O texto destes conteúdos, pelo sha, na mesma ordem. */
  async textos(shas) {
    const tudo = shas.length ? await roda(['cat-file', '--batch'], { ...this.git, encoding: 'buffer', entrada: shas.map((s) => `${s}\n`).join('') }) : null;
    let i = 0;
    return shas.map(() => {
      const fim = tudo.indexOf(10, i);
      const n = Number(tudo.toString('latin1', i, fim).split(' ')[2]);
      i = fim + 2 + n;
      return tudo.toString('utf8', fim + 1, fim + 1 + n);
    });
  }

  /** Os arquivos de uma foto em que esta palavra aparece. */
  async comPalavra(foto, palavra) {
    return lista(await roda(['grep', '-l', '-z', '-w', '-F', '-e', palavra, foto], { ...this.git, aceita: 1 })).map((f) => f.slice(foto.length + 1));
  }

  /** Arquivos que só mudaram de nome, ou quase: novo -> velho. */
  async renomes(a, b) {
    const campos = lista(await roda(['diff-tree', '-r', '-z', '-M', '--diff-filter=R', '--name-status', a, b], this.git));
    return new Map(Array.from({ length: campos.length / 3 }, (_, i) => [campos[i * 3 + 2], campos[i * 3 + 1]]));
  }

  /** O diff de um arquivo contra o nome que ele tinha. */
  diffDeRenome(a, b, velho, novo) {
    return roda(['diff', '--no-ext-diff', '--no-textconv', '-M', '--patch', a, b, '--', velho, novo], this.git);
  }

  /** Escreve no projeto estes arquivos como estão numa foto, com permissão e ligação simbólica. */
  async repoe(foto, arquivos) {
    const preso = arquivos.find((p) => this.#ocupado(p));
    if (preso) throw new Error(tr`há outra coisa no lugar de ${preso}`);
    if (arquivos.length) await roda(['restore', `--source=${foto}`, '--worktree', '--pathspec-from-file=-', '--pathspec-file-nul'], { ...this.git, entrada: arquivos.join('\0') });
  }

  /** Uma cópia desta foto em que estes arquivos estão como agora no disco. */
  encaixa(foto, arquivos) {
    const vez = Promise.resolve(this.fila).then(async () => {
      const git = { ...this.git, env: { ...this.git.env, GIT_INDEX_FILE: path.join(this.pasta, 'index-toca') } };
      await roda(['read-tree', foto], git);
      const saem = new Set(arquivos.filter((f) => this.#sumiu(f)));
      await this.#indexa(git, arquivos.filter((f) => !saem.has(f)), [...saem]);
      return (await roda(['write-tree'], git)).trim();
    });
    this.fila = vez.catch(() => {});
    return vez;
  }

  /** Uma cópia desta foto com estes arquivos trocados, sem passar pelo disco: caminho -> { modo, conteudo }, ou null para tirar. */
  monta(foto, itens) {
    const vez = Promise.resolve(this.fila).then(async () => {
      const git = { ...this.git, env: { ...this.git.env, GIT_INDEX_FILE: path.join(this.pasta, 'index-toca') } };
      const linhas = [];
      for (const [p, x] of itens) linhas.push(x ? `${x.modo} ${(await roda(['hash-object', '-w', '--no-filters', '--stdin'], { ...git, entrada: x.conteudo })).trim()}\t${p}` : `0 ${'0'.repeat(foto.length)}\t${p}`);
      await roda(['read-tree', foto], git);
      await roda(['update-index', '--replace', '-z', '--index-info'], { ...git, entrada: linhas.map((l) => `${l}\0`).join('') });
      return (await roda(['write-tree'], git)).trim();
    });
    this.fila = vez.catch(() => {});
    return vez;
  }

  apaga() {
    fs.rmSync(this.pasta, { recursive: true, force: true, maxRetries: 3 });
  }
}
