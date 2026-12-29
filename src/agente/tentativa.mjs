// Uma tentativa: um pedido, um modelo e uma cópia do projeto, com limite de tempo e de gasto, e a conferência no fim. É a peça do `newcodex bench`
// (bench.mjs) e do /best (melhor.mjs). Quem decide se deu certo é o código de saída da conferência, nunca o que o modelo diz.
import { fork } from 'node:child_process';
import { randomUUID } from 'node:crypto';
import path from 'node:path';
import { cofre } from '../ferramentas/cofre.mjs';
import { citaPasta } from '../ferramentas/copias.mjs';
import { ignoradas, mata, shell } from '../ferramentas/ferramentas.mjs';
import { Fotos } from '../ferramentas/fotos.mjs';
import { hooksParaCopia } from '../hooks/hooks-config.mjs';
import { idioma, tr } from '../idioma.mjs';
import { contaEmUso } from '../provedores/auth.mjs';
import { Travas } from './travas.mjs';

const FILHO = path.join(import.meta.dirname, 'tentativa-filho.mjs');
const PACIENCIA = 5000; // ms entre pedir para parar e matar
export const ZERO = { pedidos: 0, entrada: 0, cache: 0, saida: 0, dolares: 0, decisoes: 0 };
/** Tokens que pesam na cota, como no /budget: o que foi fora do cache, mais o gerado. */
export const pesam = (g) => g.entrada - g.cache + g.saida;
export const nomeDe = ({ modelo, esforco }) => `${modelo.slug}:${esforco ?? modelo.padrao ?? 'auto'}`.replace(/:auto$/, '');

const novoId = () => `${new Date().toISOString().replace(/[:.]/g, '-')}-tentativa-${randomUUID().slice(0, 8)}`;

/** Roda `faz` sobre a lista, até `n` ao mesmo tempo, na ordem dada. `para()` verdadeiro não começa mais nenhum. */
export async function emParalelo(lista, n, faz, para = () => false) {
  const fila = [...lista.entries()];
  const saidas = [];
  await Promise.all(Array.from({ length: Math.min(n, fila.length) }, async () => {
    while (fila.length && !para()) { const [i, x] = fila.shift(); saidas[i] = await faz(x, i); }
  }));
  return saidas;
}

/** O ambiente de quem trabalha na cópia: sem as variáveis que dizem onde fica o projeto de verdade. */
function ambienteDe(copia) {
  const env = { ...process.env, GIT_CEILING_DIRECTORIES: copia.raiz };
  for (const n of ['PWD', 'OLDPWD', 'INIT_CWD', 'GIT_DIR', 'GIT_WORK_TREE', 'GIT_INDEX_FILE']) delete env[n];
  return env;
}

/** O processo do agente. Nunca rejeita: devolve { estado: 'ok' | 'tempo' | 'parou' | 'fora' | 'perdido', ... }. `fora` é falha que não é do modelo. */
function trabalha({ copia, comeca, ms, sinal, avisa }) {
  return new Promise((ok) => {
    const r = { estado: 'fora', texto: '', gasto: ZERO, passos: 0 };
    const filho = fork(FILHO, [], { cwd: copia.aqui, env: ambienteDe(copia), stdio: ['ignore', 'ignore', 'pipe', 'ipc'], windowsHide: true, detached: process.platform !== 'win32' });
    let [motivo, erros, relogio] = ['', '', undefined];
    const para = (m) => {
      if (motivo) return;
      motivo = m;
      if (filho.connected) filho.send({ para: true }, () => {});
      relogio = setTimeout(() => mata(filho), PACIENCIA);
    };
    const aborta = () => para('parou');
    const prazo = setTimeout(() => para('tempo'), ms);
    sinal?.addEventListener('abort', aborta, { once: true });
    if (sinal?.aborted) aborta();
    filho.stderr.setEncoding('utf8').on('data', (d) => { erros = (erros + d).slice(-2000); });
    filho.on('message', (m) => {
      const { fim, ...campos } = m;
      Object.assign(r, campos.gasto && { gasto: campos.gasto, passos: campos.passos });
      if (fim) Object.assign(r, fim, { gasto: fim.gasto ?? r.gasto, estado: !fim.erro ? 'ok' : fim.deFora ? 'fora' : 'perdido' });
      avisa?.(m);
    });
    let acabou = false;
    const fecha = (erro) => {
      if (acabou) return;
      acabou = true;
      clearTimeout(prazo);
      clearTimeout(relogio);
      sinal?.removeEventListener('abort', aborta);
      if (motivo) r.estado = motivo;
      else if (r.estado === 'fora') r.erro ??= erro ?? (erros.trim().split('\n').at(-1) || 'the process ended early');
      ok(r);
    };
    filho.on('error', (e) => fecha(e.message));
    filho.on('close', () => fecha());
    filho.send({ comeca: { ...comeca, conta: contaEmUso() } }, () => {});
  });
}

/** Uma conferência com o caminho inteiro do projeto daria a nota dele a todas as cópias. */
export function exigeRelativo(comando, topo) {
  if (comando && citaPasta(comando, [topo, process.cwd()])) throw new Error(tr`${comando} cita a pasta do projeto pelo caminho inteiro, e aqui ele roda numa cópia: escreva-o a partir da pasta atual`);
}

/** Roda a conferência na cópia. Passa quando o código de saída é 0. */
export async function confere({ copia, comando, ms, sinal }) {
  exigeRelativo(comando, copia.topo);
  const inicio = Date.now();
  const saida = await shell({ command: comando, timeout_s: Math.ceil(ms / 1000) }, { sinal, pasta: copia.aqui });
  sinal?.throwIfAborted();
  const linha = saida.slice(saida.lastIndexOf('\n') + 1); // a que shell() sempre põe no fim
  return { passou: linha === '[exit code 0]', fim: linha.slice(1, -1), saida: saida.slice(0, -linha.length).trimEnd().slice(-4000), ms: Date.now() - inicio };
}

/**
 * A tentativa inteira. `antesDeConferir()` põe na cópia o que o agente não podia ver. Devolve o que aconteceu, medido: o que mudou sai da
 * diferença entre as fotos da cópia. `hooks` são os do projeto de verdade; só os ligados, e de ferramenta, rodam lá. Quem abriu a cópia é que a fecha.
 */
export async function tenta({ copia, pedido, fundoPara, modelo, esforco, rapido, especial, orcamento, comando, ms, web = true, desativadas, agentes, hooks = [], sinal, avisa, antesDeConferir }) {
  const fotos = new Fotos(path.join(copia.raiz, 'fotos'), ignoradas(), copia.pasta);
  const antes = await fotos.tira();
  const id = novoId();
  const inicio = Date.now();
  const nota = `You are working on a disposable copy of the project, in the current directory. Only files inside it can be used, and nobody is there to answer questions.${copia.inteiras.length ? ` These dependency folders are links shared with other copies, so do not install into them or change them: ${copia.inteiras.join(', ')}.` : ''}`;
  const comeca = { id, cofre: cofre.paraCopia, pedido, fundo: fundoPara?.(id), isolada: copia.isolada, nota, modelo, esforco, rapido, especial, orcamento, web, desativadas, agentes, hooks: hooksParaCopia(hooks, copia), travas: new Travas().paraCopia(copia.pasta), idioma: idioma(), segredos: cofre.config && { ...cofre.config, projetos: { [copia.aqui]: cofre.config.projetos?.[process.cwd()] } } };
  const r = await trabalha({ copia, comeca, ms, sinal, avisa });
  r.ms = Date.now() - inicio;
  const depois = await fotos.tira();
  r.arquivos = await fotos.resumo(antes, depois);
  const diff = (arquivo) => fotos.diff(antes, depois, arquivo);
  if (comando && ['ok', 'perdido'].includes(r.estado)) {
    avisa?.({ fazendo: `$ ${comando}` });
    antesDeConferir?.();
    r.conferencia = await confere({ copia, comando, ms, sinal });
  }
  return { ...r, diff };
}
