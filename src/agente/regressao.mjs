// O que já passava ainda passa? Guarda, por pasta de projeto, os comandos de conferência que a pessoa marcou e quando passaram, e os roda de
// novo: com /check, ou no fim do pedido com /check auto. Quem diz que um comando é conferência é ela; se quebrou, quem diz é o código de saída.
import { createHash } from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import { citaProjeto, naCopia } from '../ferramentas/antes.mjs';
import { cofre } from '../ferramentas/cofre.mjs';
import { SAIDAS, perigoso, shell } from '../ferramentas/ferramentas.mjs';
import { tr } from '../idioma.mjs';
import { PASTA, gravaJson, leJson } from '../provedores/auth.mjs';
import { soLe } from './plano.mjs';
import { confere, mascarado } from './prova.mjs';

const VISTOS = 30;
const TEMPO = 600; // segundos para um comando que ainda não se sabe quanto leva
const TOTAL = 1200; // segundos para a conferência automática inteira

const arquivoDe = (pasta) => path.join(PASTA, 'conferencias', `${createHash('sha256').update(path.resolve(pasta)).digest('hex').slice(0, 16)}.json`);

/** { pasta, auto, comandos: [{ comando, passou, ms }], vistos: [{ comando, quando }] }. `passou` é a data da última vez, ou null se nunca vimos passar. */
export const conhecidas = (pasta = process.cwd()) => ({ pasta, auto: false, comandos: [], vistos: [], ...leJson(arquivoDe(pasta)) });
/** Lê de novo antes de gravar: pode haver outro terminal aberto na mesma pasta. */
function muda(fn, pasta = process.cwd()) {
  const tudo = conhecidas(pasta);
  const r = fn(tudo);
  gravaJson(arquivoDe(pasta), tudo);
  return r;
}

/** Um comando do agente ou da pessoa saiu com código 0. Só anota: vira conferência quando ela o marcar. Nunca lança. */
export function passou(comando) {
  if (!comando || comando.length > 300 || comando.includes('\n')) return;
  try {
    comando = cofre.esconde(comando); // no disco fica a marca do segredo; o shell a troca pelo valor na hora de rodar
    const { comandos, vistos } = conhecidas();
    const novo = !comandos.some((c) => c.comando === comando);
    if (novo && (vistos[0]?.comando === comando || soLe(comando) || perigoso(cofre.revela(comando)) || mascarado(comando))) return;
    muda((t) => {
      const c = t.comandos.find((x) => x.comando === comando);
      const quando = new Date().toISOString();
      if (c) c.passou = quando;
      else t.vistos = [{ comando, quando }, ...t.vistos.filter((v) => v.comando !== comando)].slice(0, VISTOS);
    });
  } catch { /* arquivo com defeito ou disco cheio não pode derrubar o pedido */ }
}

/** O que passou aqui e ainda não foi marcado, com o que parece teste primeiro. É a ordem de uma lista que a pessoa lê. */
export const candidatos = (vistos = conhecidas().vistos) => [...vistos.filter((v) => confere(v.comando)), ...vistos.filter((v) => !confere(v.comando))];

export function marca(comandos) {
  comandos = comandos.map((c) => cofre.esconde(c));
  for (const c of comandos) {
    if (perigoso(cofre.revela(c))) throw new Error(tr`Não guardo comando destrutivo como conferência: ${c}`);
    if (c.includes('\n')) throw new Error(tr`Use um comando de uma linha só.`);
  }
  muda((t) => {
    for (const comando of comandos) {
      if (!t.comandos.some((c) => c.comando === comando)) t.comandos.push({ comando, passou: t.vistos.find((v) => v.comando === comando)?.quando ?? null });
      t.vistos = t.vistos.filter((v) => v.comando !== comando);
    }
  });
}
/** `qual` é o comando ou o número dele na lista. Devolve o comando que saiu. */
export const desmarca = (qual) => muda((t) => {
  const i = t.comandos.findIndex((c, n) => c.comando === qual || String(n + 1) === qual);
  return i < 0 ? null : t.comandos.splice(i, 1)[0].comando;
});
export const ligaAuto = (auto) => muda((t) => { t.auto = auto; });

/** Roda um comando até o fim ou o limite, em segundos. `codigo` é null quando ele não terminou sozinho. */
export async function mede(comando, { limite = TEMPO, sinal, pasta, ui, chamada } = {}) {
  const inicio = Date.now();
  const saida = await shell({ command: comando, timeout_s: limite }, { sinal, pasta, ui, chamada, inteiro: true });
  sinal?.throwIfAborted();
  const codigo = saida.match(/\[exit code (-?\d+)\]$/)?.[1]; // a última linha é do harness
  return { codigo: codigo === undefined ? null : Number(codigo), saida, ms: Date.now() - inicio };
}

/**
 * Roda as conferências, uma depois da outra. A que falha é repetida em duas cópias iguais em tudo, menos no código: o de agora e o de
 * `antes`. Só é 'quebrou' quando falha na primeira e passa na segunda. Os outros estados: 'passou', 'ja' (já falhava), 'instavel' (falha
 * no projeto e passa na cópia do mesmo código), 'tempo' (não terminou) e 'falhou' (sem como comparar).
 */
export async function conferir(comandos, { fotos, antes, sinal, ui, total = Infinity, roda = mede, aoComparar }) {
  const saida = [];
  const fim = Date.now() + total * 1000;
  const resta = () => Math.floor((fim - Date.now()) / 1000);
  for (const { comando, ms } of comandos) {
    const limite = () => Math.min(ms ? Math.min(Math.max(60, Math.ceil(ms / 250)), 3600) : TEMPO, resta()); // quatro vezes o que levou da última
    if (resta() < 1) { saida.push({ comando, estado: 'pulou' }); continue; }
    const r = { comando, ...await roda(comando, { limite: limite(), sinal }) };
    saida.push(r);
    r.estado = r.codigo === 0 ? 'passou' : r.codigo === null ? 'tempo' : 'falhou';
    if (r.estado === 'passou') {
      try { muda((t) => { const c = t.comandos.find((x) => x.comando === comando); if (c) Object.assign(c, { passou: new Date().toISOString(), ms: r.ms }); }); } catch { /* só a data deixa de ser atualizada */ }
    }
    if (r.estado !== 'falhou' || !antes || fotos.pontual || citaProjeto(cofre.revela(comando), fotos)) continue; // com o caminho inteiro, ele rodaria no projeto as três vezes
    aoComparar?.(comando);
    try {
      const em = async (foto) => (resta() < 1 ? null : (await naCopia(fotos, foto, ({ cwd }) => mede(comando, { limite: limite(), sinal, pasta: cwd }), { ui })).codigo);
      const agora = await em(await fotos.tira());
      if (agora === null) continue;
      if (agora === 0) { r.estado = 'instavel'; continue; }
      const velho = await em(antes);
      if (velho !== null) r.estado = velho === 0 ? 'quebrou' : fotos.temOutras ? 'falhou' : 'ja'; // as pastas acrescentadas não vão nas cópias: pode ter falhado por falta delas
    } catch (e) {
      sinal?.throwIfAborted();
      ui?.aviso?.(tr`não consegui comparar com o código de antes: ${e.message}`);
    }
  }
  return saida;
}

/** A conferência automática do fim de um pedido. `feito` é o comando que acabou de passar, sem nada mudar depois dele. Desligada, só custa ler um arquivo. */
export async function automatica({ fotos, antes, feito, mudouCodigo, sinal, ui }) {
  let t;
  try { t = conhecidas(); } catch { return []; }
  const todos = t.auto ? t.comandos.filter((c) => c.passou) : [];
  if (!todos.length || !(await mudouCodigo())) return [];
  const comandos = todos.filter((c) => c.comando !== feito);
  const prontos = todos.filter((c) => c.comando === feito).map((c) => ({ comando: c.comando, codigo: 0, estado: 'passou' }));
  if (!comandos.length) return prontos;
  ui.aviso(tr`conferindo o que já passava: ${comandos.map((c) => c.comando).join(' · ')}`);
  return [...prontos, ...await conferir(comandos, { fotos, antes, sinal, ui, total: TOTAL })];
}

/** O que a pessoa lê, no formato do laudo de prova.mjs. */
export const linhas = (resultados) => resultados.map(({ comando, codigo, estado }) => ({
  tom: { passou: 'ok', quebrou: 'erro', ja: 'erro', falhou: 'erro' }[estado] ?? 'aviso',
  texto: {
    passou: () => tr`${comando} passou`,
    quebrou: () => tr`${comando} falhou (código ${codigo}), e passa no código de antes do pedido`,
    ja: () => tr`${comando} falhou (código ${codigo}); também falha no código de antes do pedido`,
    falhou: () => tr`${comando} falhou (código ${codigo}); não deu para comparar com o código de antes`,
    instavel: () => tr`${comando} falhou no projeto e passou numa cópia do mesmo código: é instável, ou depende de arquivos fora do Git`,
    tempo: () => tr`${comando} não terminou no tempo limite`,
    pulou: () => tr`${comando} não rodou: o tempo da conferência acabou`,
  }[estado](),
}));

/**
 * O que o modelo recebe: só o que foi medido como quebrado, ou null. A saída vai em arquivo, para ele a ler como resultado de ferramenta:
 * dentro da mensagem, o que um teste imprime ganharia peso de instrução.
 */
export function fatos(resultados, pedido = 'this request') {
  const quebrados = resultados.filter((r) => r.estado === 'quebrou');
  if (!quebrados.length) return null;
  fs.mkdirSync(SAIDAS, { recursive: true, mode: 0o700 });
  return `Measured by the harness after your last change, with checks the user registered for this project:\n${quebrados.map((r, i) => {
    const arq = path.join(SAIDAS, `check-${Date.now()}-${process.pid}-${i}.txt`);
    fs.writeFileSync(arq, r.saida, { mode: 0o600 });
    return `- ${JSON.stringify(r.comando)}: exit code ${r.codigo} in the project and in a clean copy of the current code; exit code 0 in the same kind of copy with the code from before ${pedido}. Full output: ${arq}`;
  }).join('\n')}\nRead the output and fix what broke. If the new behavior is what the user asked for, say so instead. Then write the complete final answer again; it replaces the previous one.`;
}
