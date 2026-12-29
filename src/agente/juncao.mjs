// Ensaio de merge: junta um ramo ao estado de agora, com o que ainda não tem commit, sem tocar no projeto. O Git trabalha sobre um índice e
// objetos temporários: nada muda no índice, nos ramos, no stash nem no disco da pessoa, e nenhum hook, filtro ou driver dela roda. Sem
// conflito, a conferência roda no resultado numa cópia; se falhar, também em cada lado sozinho, porque os dois podem passar e a soma não.
import { execFile } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { citaProjeto, naCopia } from '../ferramentas/antes.mjs';
import { cofre } from '../ferramentas/cofre.mjs';
import { commitDe, exigeNaCopia, gitDe } from '../ferramentas/copias.mjs';
import { tr } from '../idioma.mjs';
import { mascarado } from './prova.mjs';
import { mede } from './regressao.mjs';

const TEMPO = 1200; // segundos para todas as conferências
const lista = (s) => s.split('\0').filter(Boolean);

/** Um erro daqui leva o código de saída e o que já tinha saído: o merge-tree responde com 1 quando há conflito. */
const git = (args, { entrada, ...opcoes }) => new Promise((ok, erro) => {
  const p = execFile('git', ['-c', 'core.fsmonitor=false', '-c', 'core.longpaths=true', ...args], { maxBuffer: 200e6, windowsHide: true, ...opcoes }, (e, saida, stderr) => {
    if (!e) return ok(saida);
    if (opcoes.signal?.aborted) return erro(opcoes.signal.reason);
    return erro(Object.assign(new Error(String(stderr).trim().split('\n').at(-1) || e.message), { codigo: e.code, saida }));
  });
  p.stdin.on('error', () => {}).end(entrada ?? '');
});

/**
 * Um Git de mentira sobre o repositório de verdade: lê tudo dele e escreve só em `pasta`. `config` desliga hooks, filtros externos (LFS, git-crypt)
 * e drivers de merge, que são programas; um arquivo com driver próprio e mudado dos dois lados vira conflito. A conversão de fim de linha continua valendo.
 */
async function bancada(topo, pasta, signal) {
  const [dir, objetos, indice] = (await gitDe(topo, 'rev-parse', '--path-format=absolute', '--absolute-git-dir', '--git-path', 'objects', '--git-path', 'index')).trim().split(/\r?\n/);
  fs.mkdirSync(path.join(pasta, 'objetos', 'info'), { recursive: true });
  fs.mkdirSync(path.join(pasta, 'sem-hooks'));
  fs.writeFileSync(path.join(pasta, 'objetos', 'info', 'alternates'), `${objetos.replaceAll('\\', '/')}\n`);
  const meu = path.join(pasta, 'indice');
  if (fs.existsSync(indice)) {
    fs.copyFileSync(indice, meu);
    const s = Math.floor(fs.statSync(indice).mtimeMs / 1000); // com a data de agora, o Git deixaria de conferir um arquivo salvo no mesmo segundo
    fs.utimesSync(meu, s, s);
  }
  const chaves = lista(await gitDe(topo, 'config', '-z', '--name-only', '--get-regexp', '^(filter|merge)\\..*\\.(clean|smudge|process|required|driver)$').catch(() => '')); // sai com 1 quando não há nenhum
  const config = [`core.hooksPath=${path.join(pasta, 'sem-hooks').replaceAll('\\', '/')}`, 'core.splitIndex=false', 'core.untrackedCache=false', 'core.safecrlf=false', 'gc.auto=0', 'core.compression=1',
    ...new Set(chaves.map((k) => `${k}=${/\.(required|driver)$/.test(k) ? 'false' : ''}`))].flatMap((c) => ['-c', c]);
  const env = { ...process.env, LC_ALL: 'C', GIT_DIR: dir, GIT_WORK_TREE: topo, GIT_INDEX_FILE: meu, GIT_OBJECT_DIRECTORY: path.join(pasta, 'objetos'), GIT_NO_LAZY_FETCH: '1', GIT_LFS_SKIP_SMUDGE: '1', GIT_TERMINAL_PROMPT: '0',
    GIT_AUTHOR_NAME: 'newcodex', GIT_AUTHOR_EMAIL: 'newcodex@localhost', GIT_COMMITTER_NAME: 'newcodex', GIT_COMMITTER_EMAIL: 'newcodex@localhost' };
  const roda = (args, extra) => git([...config, ...args], { cwd: topo, env, signal, ...extra });
  return { roda, env, topo, pasta };
}

/** O resultado do merge-tree: { arvore, conflitos: [{ path, tipo }] }. `tipo` é o que o Git diz, como "modify/delete"; null se ele não disse. */
export function leMergeTree(saida) {
  const [arvore, ...resto] = saida.split('\0');
  const fim = resto.indexOf('');
  const nomes = fim < 0 ? resto.filter(Boolean) : resto.slice(0, fim);
  const tipos = new Map();
  for (let i = fim < 0 ? resto.length : fim + 1; i < resto.length;) {
    const n = Number(resto[i]);
    if (!resto[i] || !Number.isInteger(n)) break;
    const tipo = resto[i + 1 + n]?.match(/^CONFLICT \((.+)\)$/)?.[1];
    if (tipo) for (const p of resto.slice(i + 1, i + 1 + n)) if (!tipos.has(p)) tipos.set(p, tipo);
    i += n + 3;
  }
  return { arvore, conflitos: [...new Set(nomes)].map((p) => ({ path: p, tipo: tipos.get(p) ?? null })) };
}

/** O merge sem merge-tree --write-tree, que só existe no Git 2.38 ou mais novo: um `git merge` de verdade num repositório vazio e temporário. */
async function mergeAntigo(b, meu, dele) {
  const repo = path.join(b.pasta, 'repo');
  const arvore = path.join(b.pasta, 'arvore');
  fs.mkdirSync(arvore);
  await git(['init', '-q', '--template=', `--separate-git-dir=${repo}`, arvore], {});
  const extra = { cwd: arvore, env: { ...b.env, GIT_DIR: repo, GIT_WORK_TREE: arvore, GIT_INDEX_FILE: path.join(repo, 'index') } };
  const roda = (...a) => b.roda(['-c', 'commit.gpgsign=false', '-c', 'merge.ff=false', ...a], extra);
  await roda('update-ref', 'HEAD', meu);
  await roda('read-tree', '-u', '--reset', meu);
  let limpo = true;
  try { await roda('merge', '--no-commit', '--no-ff', '--no-verify', '-q', dele); } catch (e) { if (e.codigo !== 1) throw e; limpo = false; }
  const conflitos = lista(await roda('diff', '--name-only', '--diff-filter=U', '-z'));
  if (!limpo && !conflitos.length) throw new Error(tr`o Git não conseguiu juntar os dois`);
  return { arvore: conflitos.length ? null : (await roda('write-tree')).trim(), conflitos: conflitos.map((p) => ({ path: p, tipo: null })) };
}

/**
 * Junta `ramo` ao estado de agora, só nos objetos temporários de `pasta`. Devolve { estado, dele, sha, conflitos, arvores: { meu, dele, soma }, ... }:
 * 'limpo', 'conflito', 'nada' (já está tudo aqui) ou 'semBase' (não há commit em comum). Lança se não der para começar.
 */
export async function junta(topo, ramo, pasta, { antigo = false, sinal } = {}) {
  const sha = await commitDe(ramo, topo);
  if (!sha) throw new Error(tr`Não achei o ramo ou commit ${ramo} neste repositório. O que está só no servidor precisa de um git fetch antes.`);
  if (await gitDe(topo, 'ls-files', '-u', '-z')) throw new Error(tr`Há um merge pela metade neste projeto, com conflitos por resolver: termine ou desista dele antes de ensaiar outro.`);
  const cabeca = await commitDe('HEAD', topo);
  if (!cabeca) return { estado: 'semBase', sha, raso: false, conflitos: [] };
  const b = await bancada(topo, pasta, sinal);
  // No índice temporário: o que você ainda não pôs em commit entra na conta. Outro repositório dentro deste (a barra no fim) não é do projeto.
  const alheios = lista(await b.roda(['ls-files', '-o', '-z', '--exclude-standard'])).filter((p) => p.endsWith('/')).map((p) => `:(top,exclude,literal)${p.slice(0, -1)}`);
  await b.roda(['add', '-A', '--pathspec-from-file=-', '--pathspec-file-nul'], { entrada: ['.', ...alheios].join('\0') });
  const arvore = async (x) => (await b.roda(['rev-parse', '--verify', `${x}^{tree}`])).trim();
  const minha = (await b.roda(['write-tree'])).trim();
  const solto = minha !== await arvore(cabeca);
  const meu = solto ? (await b.roda(['commit-tree', minha, '-p', cabeca, '-m', 'working tree'])).trim() : cabeca;
  const base = (await b.roda(['merge-base', meu, sha]).catch((e) => { if (e.codigo === 1) return ''; throw e; })).trim();
  const comum = { sha, solto, atual: (await gitDe(topo, 'rev-parse', '--abbrev-ref', 'HEAD')).trim(), b };
  if (!base) return { ...comum, estado: 'semBase', raso: (await gitDe(topo, 'rev-parse', '--is-shallow-repository')).trim() === 'true' };
  if (base === sha) return { ...comum, estado: 'nada' };
  let r = null;
  if (!antigo) {
    try { r = leMergeTree(await b.roda(['merge-tree', '--write-tree', '-z', '--name-only', '--messages', meu, sha])); } catch (e) {
      if (e.codigo === 1) r = leMergeTree(e.saida); // com conflito, sai com 1 e a resposta vem do mesmo jeito
      else if (e.codigo !== 129) throw e; // 129: este Git não conhece --write-tree
    }
  }
  r ??= await mergeAntigo(b, meu, sha);
  const arvores = { meu: minha, dele: await arvore(sha), soma: r.arvore };
  const mudou = lista(await b.roda(['diff-tree', '-r', '-z', '--no-renames', '--name-only', minha, arvores.dele]));
  const atributos = mudou.length ? (await b.roda(['check-attr', '-z', '--stdin', 'filter'], { entrada: `${mudou.join('\0')}\0` })).split('\0') : [];
  const filtrados = mudou.filter((_, i) => !['unspecified', 'unset', 'set', undefined, ''].includes(atributos[i * 3 + 2]));
  const ligados = async (x) => lista(await b.roda(['ls-tree', '-r', '-z', x])).filter((l) => l.startsWith('160000 ')).map((l) => l.slice(l.indexOf('\t') + 1));
  const submodulos = [...new Set([...await ligados(cabeca), ...await ligados(sha)])];
  return { ...comum, estado: r.conflitos.length ? 'conflito' : 'limpo', conflitos: r.conflitos, arvores, filtrados, submodulos };
}

/** Troca, numa cópia que está em `de`, os arquivos que são outros em `para`. O resto fica byte por byte como no projeto. */
async function leva(b, copia, de, para) {
  const campos = lista(await b.roda(['diff-tree', '-r', '-z', '--no-renames', '--name-status', de, para]));
  const mudancas = Array.from({ length: campos.length / 2 }, (_, i) => ({ tipo: campos[i * 2], path: campos[i * 2 + 1] }));
  const saem = mudancas.filter((m) => m.tipo === 'D' || m.tipo === 'T').map((m) => m.path);
  for (const p of saem) {
    exigeNaCopia(copia, p); // uma pasta ligada, como vendor/, é a de verdade
    const alvo = path.join(copia, p);
    fs.rmSync(alvo, { force: true, recursive: true });
    for (let d = path.dirname(alvo); d !== copia && fs.existsSync(d) && !fs.readdirSync(d).length; d = path.dirname(d)) fs.rmdirSync(d);
  }
  const entram = mudancas.filter((m) => m.tipo !== 'D').map((m) => m.path);
  for (const p of entram) exigeNaCopia(copia, p);
  if (!entram.length) return;
  const env = { ...b.env, GIT_WORK_TREE: copia, GIT_INDEX_FILE: path.join(b.pasta, `indice-${process.hrtime.bigint()}`) };
  await b.roda(['read-tree', para], { cwd: copia, env });
  await b.roda(['checkout-index', '-f', '-z', '--stdin'], { cwd: copia, env, entrada: entram.join('\0') });
}

/**
 * Roda `comando` no resultado e, se falhar, em cada lado sozinho: { comando, estado, codigo, saida }. 'passou'; 'soma': os dois lados passam e
 * juntos falha, duas vezes; 'meu', 'dele' e 'ambos': já falha sem juntar; 'instavel'; 'tempo'; 'esconde' e 'cita', como em testes-velhos.mjs.
 */
async function confere(comando, x, { fotos, foto, sinal, ui, resta, aoAndar }) {
  if (mascarado(comando)) return { comando, estado: 'esconde' };
  if (citaProjeto(cofre.revela(comando), fotos)) return { comando, estado: 'cita' };
  const em = async (lado) => {
    if (resta() < 1) return { codigo: null };
    aoAndar?.(lado);
    return naCopia(fotos, foto, async ({ pasta, cwd }) => {
      if (lado !== 'meu') await leva(x.b, pasta, x.arvores.meu, x.arvores[lado]);
      fs.mkdirSync(cwd, { recursive: true }); // a pasta em que você está pode não existir no ramo
      return mede(comando, { limite: Math.max(1, resta()), sinal, pasta: cwd });
    }, { ui });
  };
  const soma = await em('soma');
  const r = { comando, codigo: soma.codigo, saida: soma.saida };
  if (soma.codigo === null) return { ...r, estado: 'tempo' };
  if (soma.codigo === 0) return { ...r, estado: 'passou' };
  const meu = await em('meu');
  const dele = x.arvores.dele === x.arvores.soma ? soma : await em('dele');
  if (meu.codigo === null || dele.codigo === null) return { ...r, estado: 'tempo' };
  if (meu.codigo || dele.codigo) return { ...r, estado: meu.codigo && dele.codigo ? 'ambos' : meu.codigo ? 'meu' : 'dele' };
  const outra = await em('soma');
  return { ...r, estado: outra.codigo === null ? 'tempo' : outra.codigo === 0 ? 'instavel' : 'soma' };
}

/** O ensaio inteiro. `comandos` são as conferências da pessoa. Devolve o de junta(), com `conferidos`. Os temporários somem no fim. */
export async function ensaia(ramo, comandos, { fotos, sinal, ui, aoAndar, total = TEMPO, antigo }) {
  const foto = await fotos.tira();
  if (fotos.pontual) throw new Error(tr`Na pasta pessoal não dá para ensaiar um merge: abra o NewCodex dentro do projeto.`);
  const topo = fs.realpathSync.native(fotos.git.cwd);
  if (!(await gitDe(topo, 'rev-parse', '--git-dir').catch(() => ''))) throw new Error(tr`Esta pasta não é um repositório Git.`);
  const pasta = fs.realpathSync.native(fs.mkdtempSync(path.join(os.tmpdir(), 'newcodex-merge-')));
  try {
    const x = await junta(topo, ramo, pasta, { antigo, sinal });
    const conferidos = [];
    const fim = Date.now() + total * 1000;
    if (x.estado === 'limpo') for (const c of comandos) conferidos.push(await confere(c, x, { fotos, foto, sinal, ui, aoAndar, resta: () => Math.floor((fim - Date.now()) / 1000) }));
    return { ...x, b: undefined, ramo, conferidos };
  } finally { fs.rmSync(pasta, { recursive: true, force: true, maxRetries: 5, retryDelay: 200 }); }
}

const alguns = (em) => (em.length > 5 ? `${em.slice(0, 5).join(', ')} +${em.length - 5}` : em.join(', '));
const MOSTRA = 40;

/** O que a pessoa lê: [{ tom, texto }]. */
export function linhas(x) {
  const { ramo, estado } = x;
  if (estado === 'semBase') return [{ tom: 'erro', texto: x.raso ? tr`Não achei um commit em comum com ${ramo}. Este clone é raso, e o commit pode estar no histórico que falta (git fetch --unshallow).` : tr`${ramo} não tem nenhum commit em comum com o seu ramo: o git merge se recusa a juntar os dois.` }];
  if (estado === 'nada') return [{ tom: 'ok', texto: tr`Nada para juntar: tudo o que há em ${ramo} já está aqui.` }];
  const saida = [];
  const aqui = x.solto ? tr`${x.atual} (com o que ainda não tem commit)` : x.atual;
  if (estado === 'conflito') {
    saida.push({ tom: 'erro', texto: [tr`Juntar ${ramo} com ${aqui} dá conflito em ${x.conflitos.length} arquivo(s):`, ...x.conflitos.slice(0, MOSTRA).map((c) => `- ${c.path}${c.tipo && c.tipo !== 'contents' ? ` (${c.tipo})` : ''}`), ...(x.conflitos.length > MOSTRA ? [`  … +${x.conflitos.length - MOSTRA}`] : [])].join('\n') });
    const duvida = x.conflitos.map((c) => c.path).filter((p) => x.filtrados.includes(p));
    if (duvida.length) saida.push({ tom: 'aviso', texto: tr`Estes passam por um filtro do Git, como o LFS, que o ensaio não roda, e o conflito pode não existir: ${alguns(duvida)}. Rode git status e ensaie de novo para tirar a dúvida.` });
  } else saida.push({ tom: 'ok', texto: tr`${ramo} se junta com ${aqui} sem conflito de texto.` });
  for (const { comando, estado: e, codigo } of x.conferidos) saida.push({
    tom: { passou: 'ok', soma: 'erro' }[e] ?? 'aviso',
    texto: {
      passou: () => tr`${comando} passou no resultado do merge`,
      soma: () => tr`${comando} passa em cada lado sozinho e falha com os dois juntos (código ${codigo}): o texto não conflita, mas o comportamento sim`,
      meu: () => tr`${comando} falha no resultado (código ${codigo}), e já falha no seu lado sozinho; em ${ramo} passa`,
      dele: () => tr`${comando} falha no resultado (código ${codigo}), e já falha em ${ramo} sozinho; no seu lado passa`,
      ambos: () => tr`${comando} falha no resultado (código ${codigo}), e já falha em cada lado sozinho`,
      instavel: () => tr`${comando} falhou uma vez no resultado e passou na outra: é instável`,
      tempo: () => tr`${comando} não terminou no tempo limite`,
      esconde: () => tr`${comando} esconde o próprio código de saída, então não dá para comparar`,
      cita: () => tr`${comando} cita a pasta do projeto pelo caminho inteiro, e aqui ele roda numa cópia: escreva-o a partir da pasta atual`,
    }[e](),
  });
  if (estado === 'limpo' && !x.conferidos.length) saida.push({ tom: 'aviso', texto: tr`Nenhum teste rodou. Diga um comando, /merge ${ramo} npm test, ou guarde um com /check add.` });
  if (x.conferidos.some((c) => ['dele', 'ambos', 'soma'].includes(c.estado))) saida.push({ tom: 'info', texto: tr`As cópias usam as dependências instaladas aqui. Se ${ramo} mudou as dele, a falha pode ser por isso.` });
  if (x.filtrados.length) saida.push({ tom: 'aviso', texto: tr`O ensaio não roda filtros do Git, como o LFS: na versão de ${ramo}, estes arquivos ficaram como estão guardados, sem o conteúdo de verdade: ${alguns(x.filtrados)}` });
  if (x.submodulos.length) saida.push({ tom: 'aviso', texto: tr`Os submódulos não vão nas cópias, e o merge só troca o commit para onde apontam: ${alguns(x.submodulos)}` });
  return saida;
}

/** O que dá para mandar ao agente, só se a pessoa pedir, ou null. */
export function pedidoDe(x, salva) {
  const juntos = (x.conferidos ?? []).filter((c) => c.estado === 'soma');
  if (x.estado !== 'conflito' && !juntos.length) return null;
  const fatos = x.estado === 'conflito'
    ? `These files conflict:\n${x.conflitos.map((c) => `- ${JSON.stringify(c.path)}${c.tipo ? ` (${c.tipo})` : ''}`).join('\n')}`
    : `Git merges the text cleanly, but:\n${juntos.map((c) => `- ${JSON.stringify(c.comando)}: exit code 0 on each side alone, exit code ${c.codigo} on the merged code, twice. Full output: ${salva(c.saida)}`).join('\n')}`;
  return `Merge ${JSON.stringify(x.ramo)} (commit ${x.sha}) into the current branch and resolve what the rehearsal below found. The rehearsal ran in temporary copies: nothing has been merged in this project yet.

${fatos}

${x.solto ? 'The rehearsal included uncommitted changes in this project. If Git refuses to merge because of them, ask me what to do with them: do not discard or stash them on your own.\n' : ''}Use "git merge --no-commit --no-ff ${x.sha}". Read what each side was trying to do (git log and git diff from the merge base) and keep the intent of both. If they really contradict each other, ask me. Run the checks at the end. Do not commit or push: leave the merge ready for me to review.`;
}
