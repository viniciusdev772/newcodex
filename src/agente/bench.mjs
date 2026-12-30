// `newcodex bench`: compara modelos e esforços no projeto da pessoa. Cada tarefa roda numa cópia (copias.mjs), por um processo próprio
// (tentativa.mjs), e quem diz se passou é o código de saída da conferência. Aqui ficam as tarefas, o plano, a execução e as contas.
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { cofre } from '../ferramentas/cofre.mjs';
import { abreCopia, commitDe, escreveCommit, exigeNaCopia, gitDe, varreCopias } from '../ferramentas/copias.mjs';
import { ignoradas } from '../ferramentas/ferramentas.mjs';
import { Fotos } from '../ferramentas/fotos.mjs';
import { mil, tr } from '../idioma.mjs';
import { PASTA, gravaJson, leJson } from '../provedores/auth.mjs';
import { dolar } from '../provedores/openrouter.mjs';
import { mostraOrcamento } from './orcamento.mjs';
import { ehTeste } from './prova.mjs';
import { confere, emParalelo, nomeDe, pesam, tenta } from './tentativa.mjs';

export const TAREFAS = path.join('.newcodex', 'bench.json');
const RESULTADOS = path.join(PASTA, 'bench');
const MAXIMO = 500; // execuções de uma vez: acima disso quase sempre foi um número digitado errado

// ---------- tarefas ----------

const texto = (v) => typeof v === 'string' && v.trim().length > 0;
const DEFEITOS = () => ({ name: tr`falta "name"`, request: tr`falta "request", o pedido`, check: tr`falta "check", o comando que decide se deu certo` });

/** Lê e confere .newcodex/bench.json. O que estiver errado lança, dizendo onde. */
export function leTarefas(arquivo = TAREFAS) {
  if (!fs.existsSync(arquivo)) throw new Error(tr`Não há tarefas em ${arquivo}. Crie a primeira a partir de um commit que corrigiu algo: newcodex bench add <commit>`);
  let dados;
  try { dados = leJson(arquivo); } catch (e) { throw new Error(tr`${arquivo} não é um JSON válido: ${e.message}`); }
  const lista = Array.isArray(dados?.tasks) ? dados.tasks : [];
  if (!lista.length) throw new Error(tr`${arquivo} não tem nenhuma tarefa em "tasks".`);
  const nomes = new Set();
  return lista.map((t, i) => {
    const erra = (m) => { throw new Error(`${arquivo}, ${texto(t?.name) ? t.name : tr`tarefa ${i + 1}`}: ${m}`); };
    for (const [campo, m] of Object.entries(DEFEITOS())) if (!texto(t?.[campo])) erra(m);
    if (nomes.has(t.name)) erra(tr`há outra tarefa com este nome`);
    nomes.add(t.name);
    for (const c of ['from', 'hiddenFrom']) if (t[c] !== undefined && !texto(t[c])) erra(tr`"${c}" tem de ser um commit`);
    const hidden = t.hidden ?? [];
    if (!Array.isArray(hidden) || !hidden.every(texto)) erra(tr`"hidden" tem de ser uma lista de arquivos`);
    const escondidos = hidden.map((h) => path.posix.normalize(h.replaceAll('\\', '/')));
    if (escondidos.some((h) => h === '.' || h.startsWith('..') || path.posix.isAbsolute(h) || path.win32.isAbsolute(h))) erra(tr`"hidden" só aceita caminhos dentro do projeto, a partir do topo do repositório`);
    return { name: t.name, request: t.request, check: t.check, from: t.from, hidden: escondidos, hiddenFrom: t.hiddenFrom };
  });
}

/** "a:low,b:high" -> [{ modelo, esforco }]. O slug pode ter ":", como em "x/y:free". */
export function leModelos(texto, lista) {
  return texto.split(',').map((x) => x.trim()).filter(Boolean).map((x) => {
    const inteiro = lista.find((m) => m.slug === x);
    if (inteiro) return { modelo: inteiro };
    const i = x.lastIndexOf(':');
    const modelo = i > 0 && lista.find((m) => m.slug === x.slice(0, i));
    if (!modelo) throw new Error(tr`Modelo desconhecido: ${x}. Disponíveis: ${lista.slice(0, 12).map((m) => m.slug).join(', ')}${lista.length > 12 ? '…' : ''}`);
    const esforco = x.slice(i + 1);
    if (!modelo.esforcos.includes(esforco)) throw new Error(modelo.esforcos.length ? tr`${modelo.slug} aceita estes esforços: ${modelo.esforcos.join(', ')}` : tr`${modelo.slug} não tem níveis de esforço`);
    return { modelo, esforco };
  });
}

// ---------- o projeto de onde saem as cópias ----------

/** Abre o projeto da pasta atual: a foto de agora e como tirar cópias dele. */
async function abreProjeto() {
  varreCopias();
  const fotos = new Fotos(path.join(PASTA, 'fotos', `bench-${process.pid}-${Date.now()}`), ignoradas());
  try { return { fotos, foto: await fotos.tira(), topo: fotos.git.cwd, fecha: () => { try { fotos.apaga(); } catch { /* o sistema limpa */ } } }; } catch (e) { fotos.apaga(); throw e; }
}

/** O conteúdo dos arquivos escondidos, lido uma vez: mexer no projeto durante a rodada não muda a prova. */
async function leEscondidos({ hidden, hiddenFrom }, topo) {
  if (!hidden.length) return [];
  const pasta = fs.mkdtempSync(path.join(os.tmpdir(), 'newcodex-prova-'));
  try {
    if (hiddenFrom) await escreveCommit(topo, hiddenFrom, path.join(pasta, 'x'), hidden);
    return hidden.map((h) => {
      const arq = path.join(hiddenFrom ? path.join(pasta, 'x') : topo, h);
      if (!fs.statSync(arq, { throwIfNoEntry: false })?.isFile()) throw new Error(tr`não achei o arquivo escondido ${h}`);
      return { path: h, conteudo: fs.readFileSync(arq) };
    });
  } finally { fs.rmSync(pasta, { recursive: true, force: true, maxRetries: 3 }); }
}

const poeEscondidos = (copia, escondidos) => {
  for (const { path: p, conteudo } of escondidos) {
    exigeNaCopia(copia.pasta, p);
    const alvo = path.join(copia.pasta, p);
    fs.rmSync(alvo, { recursive: true, force: true }); // o agente pode ter criado outra coisa com este nome
    fs.mkdirSync(path.dirname(alvo), { recursive: true });
    fs.writeFileSync(alvo, conteudo);
  }
};

/** Resolve os commits e lê os arquivos escondidos. Uma versão antiga do teste, que já existia no commit de partida, continua à vista. */
async function preparaTarefa(t, projeto) {
  const commits = {};
  for (const c of ['from', 'hiddenFrom']) {
    if (t[c] === undefined) continue;
    commits[c] = await commitDe(t[c], projeto.topo);
    if (!commits[c]) throw new Error(tr`${t.name}: não achei o commit ${t[c]}`);
  }
  const pronta = { ...t, ...commits };
  try { return { ...pronta, escondidos: await leEscondidos(pronta, projeto.topo) }; } catch (e) { throw new Error(`${t.name}: ${e.message}`); }
}

async function copiaDaTarefa(t, projeto) {
  const { fotos, foto, topo } = projeto;
  const lista = path.relative(fs.realpathSync.native(topo), path.join(fs.realpathSync.native(process.cwd()), TAREFAS)); // tem os pedidos e as provas de todas
  // Partindo de um commit anterior ao teste, o que houver com o nome dele é de então, e fica.
  return abreCopia({ fotos, foto, commit: t.from, sem: [lista, ...(t.from && t.hiddenFrom ? [] : t.hidden)] });
}

/** Como a conferência se sai sem ninguém ter feito nada: se já passa, a tarefa não separa ninguém. */
async function partida(t, projeto, { ms, sinal }) {
  const copia = await copiaDaTarefa(t, projeto);
  try {
    poeEscondidos(copia, t.escondidos);
    return await confere({ copia, comando: t.check, ms, sinal });
  } finally { copia.fecha(); }
}

// ---------- newcodex bench add ----------

const apelido = (s) => s.toLowerCase().normalize('NFD').replace(/\p{M}/gu, '').replace(/[^a-z\d]+/g, '-').replace(/^-|-$/g, '').slice(0, 40).replace(/-$/, '');

/** Monta uma tarefa de um commit passado: o estado antes dele, a mensagem como pedido e os testes dele como prova escondida. */
export async function tarefaDoCommit(ref, { check, name } = {}) {
  const topo = (await gitDe(process.cwd(), 'rev-parse', '--path-format=absolute', '--show-toplevel').catch(() => { throw new Error(tr`Esta pasta não é um repositório Git.`); })).trim();
  const sha = await commitDe(ref, topo);
  if (!sha) throw new Error(tr`Não achei o commit ${ref}.`);
  const pai = await commitDe(`${sha}^`, topo);
  if (!pai) throw new Error(tr`${ref} é o primeiro commit: não há um estado anterior de onde partir.`);
  const mudou = (await gitDe(topo, 'diff-tree', '-r', '-z', '--no-renames', '--name-status', pai, sha)).split('\0').filter(Boolean);
  const testes = Array.from({ length: mudou.length / 2 }, (_, i) => [mudou[i * 2], mudou[i * 2 + 1]]).filter(([tipo, p]) => tipo !== 'D' && ehTeste(p)).map(([, p]) => p);
  const mensagem = (await gitDe(topo, 'log', '-1', '--format=%B', sha)).trim();
  let scripts;
  try { scripts = leJson('package.json').scripts; } catch { /* sem package.json legível */ }
  return {
    name: name ?? `${sha.slice(0, 7)}-${apelido(mensagem.split('\n')[0])}`.replace(/-$/, ''), request: mensagem || sha, check: check ?? (scripts?.test ? 'npm test' : ''),
    from: pai, ...(testes.length && { hidden: testes, hiddenFrom: sha }), commit: sha,
  };
}

/** Confere, sem modelo nenhum, que a tarefa prova algo: a conferência falha antes do commit e passa nele. */
export async function provaTarefa(tarefa, { ms, sinal }) {
  const projeto = await abreProjeto();
  try {
    const t = await preparaTarefa({ hidden: [], ...tarefa }, projeto);
    const antes = await partida(t, projeto, { ms, sinal });
    const depois = await partida({ ...t, from: tarefa.commit }, projeto, { ms, sinal });
    return { antes, depois };
  } finally { projeto.fecha(); }
}

/** Acrescenta a tarefa ao arquivo, sem mexer no resto dele. */
export function guardaTarefa({ commit: _, ...tarefa }, arquivo = TAREFAS) {
  const dados = leJson(arquivo);
  const tasks = Array.isArray(dados.tasks) ? dados.tasks : [];
  if (tasks.some((t) => t?.name === tarefa.name)) throw new Error(tr`Já existe uma tarefa chamada ${tarefa.name}. Use --name para dar outro nome.`);
  fs.mkdirSync(path.dirname(arquivo), { recursive: true });
  fs.writeFileSync(arquivo, `${JSON.stringify({ ...dados, tasks: [...tasks, tarefa] }, null, 2)}\n`);
}

// ---------- a rodada ----------

/** O que vai rodar, na ordem: uma repetição inteira de cada vez, para uma rodada interrompida ainda comparar todos por igual. */
export const plano = (tarefas, candidatos, vezes) => Array.from({ length: vezes }, (_, v) => tarefas.flatMap((tarefa) => candidatos.map((c) => ({ tarefa, ...c, vez: v + 1 })))).flat();

/** Rodadas anteriores deste projeto, para a estimativa. */
function historico() {
  try {
    return fs.readdirSync(RESULTADOS).filter((f) => f.endsWith('.json')).sort().slice(-30)
      .flatMap((f) => { try { const r = leJson(path.join(RESULTADOS, f)); return r.project === process.cwd() ? r.runs : []; } catch { return []; } })
      .filter((r) => ['pass', 'fail', 'timeout'].includes(r.result));
  } catch { return []; }
}

const media = (l) => (l.length ? l.reduce((s, x) => s + x, 0) / l.length : 0);
/** Quanto deve gastar: pela média das rodadas passadas onde há, e pelo limite onde não há. */
export function estimativa(execucoes, { orcamento, ms, paralelo }, passadas = historico()) {
  const soma = { tokens: 0, dolares: 0, ms: 0, conhecidas: 0 };
  for (const { tarefa, ...c } of execucoes) {
    const iguais = passadas.filter((r) => r.task === tarefa.name && r.model === nomeDe(c));
    soma.conhecidas += iguais.length > 0;
    soma.tokens += iguais.length ? media(iguais.map((r) => r.tokens)) : orcamento?.tipo === 'tokens' ? orcamento.valor : 0;
    soma.dolares += iguais.length ? media(iguais.map((r) => r.dollars)) : orcamento?.tipo === 'dolares' ? orcamento.valor : 0;
    soma.ms += iguais.length ? media(iguais.map((r) => r.ms)) : ms;
  }
  return { ...soma, ms: soma.ms / Math.min(paralelo, Math.max(1, execucoes.length)) };
}
export const mostraTempo = (ms) => (ms < 60_000 ? `${Math.round(ms / 1000)}s` : ms < 36e5 ? `${Math.round(ms / 60_000)}min` : `${Math.floor(ms / 36e5)}h${String(Math.round(ms % 36e5 / 60_000)).padStart(2, '0')}`);

/** Quando a conferência passa sem ninguém ter feito nada, a tarefa não compara ninguém: vale perguntar de novo antes de gastar. */
const jaPassam = (partidas) => {
  const ja = [...partidas].filter(([, c]) => c.passou).map(([t]) => t.name);
  return ja.length ? tr`Atenção: a conferência já passa sem ninguém mexer em nada em ${ja.join(', ')}. Essas tarefas não separam um modelo do outro.` : '';
};

export function textoDoPlano(execucoes, limites, { passadas } = {}) {
  const e = estimativa(execucoes, limites, passadas);
  const { orcamento, ms, paralelo } = limites;
  const unicas = [...new Set(execucoes.map((x) => x.tarefa))];
  return [
    tr`${execucoes.length} execuções: ${unicas.length} tarefas × ${new Set(execucoes.map(nomeDe)).size} modelos × ${Math.max(0, ...execucoes.map((x) => x.vez))} vezes, ${paralelo} ao mesmo tempo.`,
    ...unicas.map((t) => `  ${t.name} · ${t.check}`), ...[...new Set(execucoes.map(nomeDe))].map((n) => `  ${n}`),
    tr`Limite de cada execução: ${mostraTempo(ms)} e ${orcamento ? mostraOrcamento(orcamento) : tr`gasto sem limite`}. Ao chegar no de gasto, o agente ainda arremata, então pode passar um pouco.`,
    e.conhecidas === execucoes.length ? tr`Pela média das rodadas anteriores: ${mil(Math.round(e.tokens))} tokens${e.dolares ? ` (${dolar(e.dolares)})` : ''} e ${mostraTempo(e.ms)}.`
      : tr`Estimativa pelo limite${e.conhecidas ? tr` (e pela média, nas ${e.conhecidas} que já rodaram antes)` : ''}: até uns ${[e.tokens && `${mil(Math.round(e.tokens))} tokens`, e.dolares && dolar(e.dolares)].filter(Boolean).join(' + ') || '?'} e ${mostraTempo(e.ms)}. Costuma ser bem menos.`,
  ].join('\n');
}

const RESULTADO = { tempo: 'timeout', parou: 'stopped', fora: 'error' };
/** O registro de uma execução, como vai para o JSON. */
function registro({ tarefa, vez, ...c }, r) {
  return cofre.esconde({
    task: tarefa.name, model: nomeDe(c), run: vez, result: RESULTADO[r.estado] ?? (r.conferencia?.passou ? 'pass' : 'fail'), ms: r.ms ?? 0, steps: r.passos ?? 0,
    tokens: r.gasto ? pesam(r.gasto) : 0, dollars: r.gasto?.dolares ?? 0, usage: r.gasto && { input: r.gasto.entrada, cached: r.gasto.cache, output: r.gasto.saida },
    ...(r.encerrou && { hitSpendingLimit: true }), ...(r.erro && { error: r.erro }), check: r.conferencia && { ended: r.conferencia.fim, output: r.conferencia.saida },
    answer: (r.texto ?? '').slice(-3000), files: r.arquivos?.map((a) => a.path) ?? [], diff: r.patch,
  }); // o arquivo pode ser mostrado a alguém: os segredos dos .env não vão nele
}

/**
 * Roda tudo. `confirma(texto)` mostra o plano e devolve se pode gastar; `andamento({ feitas, total, ultima, fazendo })` acompanha.
 * Devolve { runs, parou, motivo, mudou, arquivo }, ou null se a pessoa desistiu.
 */
export async function corre({ tarefas, candidatos, vezes = 1, paralelo = 1, ms, orcamento, rapido, especial, desativadas, agentes, sinal, confirma, andamento = () => {}, saida, tentativa = tenta }) {
  const execucoesDe = (l) => plano(l, candidatos, vezes);
  if (execucoesDe(tarefas).length > MAXIMO) throw new Error(tr`São ${execucoesDe(tarefas).length} execuções; o máximo de uma vez é ${MAXIMO}.`);
  cofre.atualiza({ anda: true });
  const projeto = await abreProjeto();
  try {
    const prontas = [];
    const partidas = new Map();
    for (const t of tarefas) prontas.push(await preparaTarefa(t, projeto));
    const execucoes = execucoesDe(prontas);
    // Os comandos vêm de um arquivo do projeto, que pode ser de outra pessoa: nenhum roda antes de quem está aqui os ver e dizer que sim.
    if (!(await confirma(textoDoPlano(execucoes, { orcamento, ms, paralelo })))) return null;
    for (const t of prontas) { // sem modelo: só custa o tempo da conferência
      andamento({ fazendo: tr`conferindo ${t.name} como está, antes de gastar` });
      partidas.set(t, await partida(t, projeto, { ms, sinal }));
    }
    const ja = jaPassam(partidas);
    if (ja && !(await confirma(ja))) return null;
    const inicio = new Date();
    const arquivo = saida ?? path.join(RESULTADOS, `${inicio.toISOString().replace(/[:.]/g, '-')}.json`);
    const runs = [];
    let motivo = '';
    const grava = () => { fs.mkdirSync(path.dirname(path.resolve(arquivo)), { recursive: true }); gravaJson(arquivo, { project: process.cwd(), started: inicio.toISOString(), limits: { ms, budget: orcamento }, ...(especial && { mode: especial }), baseline: Object.fromEntries([...partidas].map(([t, c]) => [t.name, c.passou ? 'pass' : 'fail'])), runs }); };
    await emParalelo(execucoes, paralelo, async (x) => {
      let copia;
      let r;
      try {
        copia = await copiaDaTarefa(x.tarefa, projeto);
        r = await tentativa({
          copia, pedido: x.tarefa.request, modelo: x.modelo, esforco: x.esforco, rapido, especial, orcamento, comando: x.tarefa.check, ms, desativadas, agentes, sinal,
          web: false, // a resposta de um repositório público está a uma busca de distância
          antesDeConferir: () => poeEscondidos(copia, x.tarefa.escondidos), avisa: (m) => { if (m.fazendo) andamento({ feitas: runs.length, total: execucoes.length, fazendo: `${x.tarefa.name} · ${nomeDe(x)}: ${m.fazendo}` }); },
        });
        r.patch = (await r.diff()).slice(0, 100_000);
      } catch (e) { r = { ...r, estado: sinal?.aborted ? 'parou' : 'fora', erro: e.message }; }
      if (copia && !copia.fecha()) andamento({ aviso: tr`não consegui apagar a cópia temporária em ${copia.raiz}` });
      if (r.limite) motivo ||= r.erro; // a cota acabou: as próximas falhariam todas
      const linha = registro(x, r);
      runs.push(linha);
      grava(); // a cada uma: uma queda no meio não perde o que já custou
      andamento({ feitas: runs.length, total: execucoes.length, ultima: linha });
    }, () => Boolean(sinal?.aborted || motivo));
    const agora = await projeto.fotos.tira();
    return { runs, parou: Boolean(sinal?.aborted), motivo, mudou: (await projeto.fotos.mudancas(projeto.foto, agora)).map((m) => m.path), arquivo };
  } finally { projeto.fecha(); }
}

// ---------- as contas ----------

/** Fisher exato, bilateral: a chance de uma diferença assim, ou maior, se os dois fossem iguais. Serve para amostra pequena. */
export function fisher(a, n, b, m) {
  const logFat = (k) => { let s = 0; for (let i = 2; i <= k; i++) s += Math.log(i); return s; };
  const comb = (x, y) => logFat(x) - logFat(y) - logFat(x - y);
  const soma = a + b;
  const p = (k) => Math.exp(comb(n, k) + comb(m, soma - k) - comb(n + m, soma));
  const vista = p(a);
  let total = 0;
  for (let k = Math.max(0, soma - m); k <= Math.min(n, soma); k++) if (p(k) <= vista * (1 + 1e-9)) total += p(k);
  return Math.min(1, total);
}

/** Uma linha por modelo. Falha que não é dele (rede, cota) e execução interrompida ficam fora da conta. */
export function resume(runs) {
  const nomes = [...new Set(runs.map((r) => r.model))];
  return nomes.map((model) => {
    const dele = runs.filter((r) => r.model === model);
    const valem = dele.filter((r) => ['pass', 'fail', 'timeout'].includes(r.result));
    const de = (c) => media(valem.map((r) => r[c]));
    return { model, n: valem.length, passou: valem.filter((r) => r.result === 'pass').length, tempo: valem.filter((r) => r.result === 'timeout').length, fora: dele.length - valem.length, ms: de('ms'), tokens: de('tokens'), dolares: de('dollars'), passos: de('steps') };
  }).sort((a, b) => (b.n ? b.passou / b.n : -1) - (a.n ? a.passou / a.n : -1) || a.tokens - b.tokens);
}

/** O que dá, e o que não dá, para concluir. */
export function conclusao(linhas) {
  const valem = linhas.filter((l) => l.n);
  if (valem.length < 2) return valem.length ? tr`Só um modelo rodou: não há com quem comparar.` : tr`Nenhuma execução valeu: não há o que comparar.`;
  const [melhor, ...resto] = valem;
  const pct = (l) => `${l.passou}/${l.n}`;
  if (valem.every((l) => l.passou === l.n) || valem.every((l) => !l.passou)) {
    return valem[0].passou ? tr`Todos passaram em tudo: estas tarefas não separam os modelos por acerto. Compare o gasto e o tempo, ou acrescente tarefas mais difíceis.` : tr`Ninguém passou em nada: confira o pedido e a conferência das tarefas antes de culpar os modelos.`;
  }
  const batidos = resto.filter((l) => l.passou / l.n < melhor.passou / melhor.n && fisher(melhor.passou, melhor.n, l.passou, l.n) < 0.05);
  const duvida = resto.filter((l) => !batidos.includes(l));
  return [
    ...(batidos.length ? [tr`${melhor.model} (${pct(melhor)}) passa mais que ${batidos.map((l) => `${l.model} (${pct(l)})`).join(', ')} nestas tarefas, com diferença maior que a do acaso.`] : []),
    ...(duvida.length ? [tr`AMOSTRA PEQUENA DEMAIS para dizer que ${melhor.model} (${pct(melhor)}) acerta mais que ${duvida.map((l) => `${l.model} (${pct(l)})`).join(', ')}: a diferença cabe no acaso. Rode mais vezes (--runs) ou com mais tarefas.`] : []),
  ].join('\n');
}

export function tabela(linhas) {
  const comDolar = linhas.some((l) => l.dolares);
  const cabeca = [tr`modelo`, tr`passou`, tr`tempo`, 'tokens', ...(comDolar ? ['US$'] : []), tr`passos`];
  const corpo = linhas.map((l) => [l.model, l.n ? `${l.passou}/${l.n} (${Math.round(100 * l.passou / l.n)}%)` : '-', l.n ? mostraTempo(l.ms) : '-', l.n ? mil(Math.round(l.tokens)) : '-', ...(comDolar ? [dolar(l.dolares).replace('US$ ', '')] : []), l.n ? String(Math.round(l.passos)) : '-']);
  const larguras = cabeca.map((c, i) => Math.max(c.length, ...corpo.map((l) => l[i].length)));
  const fora = linhas.filter((l) => l.fora).map((l) => `${l.model}: ${l.fora}`);
  const tempo = linhas.filter((l) => l.tempo).map((l) => `${l.model}: ${l.tempo}`);
  return [
    ...[cabeca, ...corpo].map((l) => l.map((c, i) => (i ? c.padStart(larguras[i]) : c.padEnd(larguras[i]))).join('  ')),
    tr`Tempo, tokens (fora do cache, mais o gerado) e passos são a média por execução.`,
    ...(tempo.length ? [tr`Estouraram o tempo, e contam como falha: ${tempo.join(', ')}`] : []),
    ...(fora.length ? [tr`Fora da conta, por erro de rede, de cota ou por ter sido interrompida: ${fora.join(', ')}`] : []),
  ].join('\n');
}
