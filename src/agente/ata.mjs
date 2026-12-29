// A ata de um pedido: o que foi feito, na ordem, anotado pelo harness no caminho das ferramentas. Vale também para o que rodou dentro de um
// programa e o que os subagentes fizeram, e não depende do histórico, que a compactação troca. Dela saem o /verify e o /choices.
import { textoDe } from './compacta.mjs';
import { limpa } from '../ferramentas/ferramentas.mjs';
import { cofre, ehEnv } from '../ferramentas/cofre.mjs';
import { tr } from '../idioma.mjs';

const ENTRADAS = 2000; // por pedido, na memória
const FIM = 1500; // caracteres do fim de cada saída que ficam na ata
const LINHAS = 14_000; // caracteres para as linhas da ata, sem as saídas
const SAIDAS = 14_000; // e para todas as saídas
const DIFF = 32_000; // caracteres do diff
const DO_ARQUIVO = 9000; // e de cada arquivo dele
const LINHA = 300; // de cada linha do diff
const ARQUIVOS = 200;
const CAMINHOS = 20_000; // a linha de comando do Windows vai até 32 mil
const GRANDE = 300_000; // bytes: um arquivo gerado não ajuda a julgar nada

const umaLinha = (s, n) => { const l = String(s ?? '').replace(/\s+/g, ' ').trim(); return l.length > n ? `${l.slice(0, n - 1)}…` : l; };
/** A última linha é do harness: o que um programa imprime não engana. */
const codigoDe = (s) => { const c = s.match(/\[(?:c\d+: )?exit code (-?\d+)\]$/)?.[1]; return c === undefined ? undefined : Number(c); };
/** Um comando do agente, qualquer que seja a ferramenta que o rodou. */
const RODAM = { shell: '', run_before: '(on the code before this request) ', debug: '(under the debugger) ', terminal: '(in a terminal) ' };

/**
 * Anota uma chamada concluída, negada ou que falhou. `r` é o que #faz devolveu: sem `avisos`, ela não chegou a rodar.
 * Cada entrada: { quem, nome, alvo, codigo, estado: 'ok' | 'erro' | 'negado' | 'parado', olhou, fim }.
 */
export function anota(ata, chamada, { a, saida, falhou, avisos }, quem) {
  const nome = [chamada.namespace?.startsWith('mcp_') && chamada.namespace, chamada.name].filter(Boolean).join('.');
  if (nome === 'update_plan' || nome === 'present_plan') return;
  const t = avisos === undefined ? cofre.esconde(textoDe(saida)) : textoDe(saida); // o que rodou já veio sem segredos
  const comando = Object.hasOwn(RODAM, nome) && typeof a?.args?.command === 'string' ? RODAM[nome] + a.args.command : undefined;
  const alvo = comando ?? (a?.caminhos?.length ? cofre.esconde(a.caminhos.join(', ')) : cofre.esconde(String(chamada.arguments ?? chamada.input ?? '')));
  ata.push({
    ...(quem && { quem }), nome, alvo: umaLinha(alvo, LINHA), ...(comando !== undefined && { comando: true }), codigo: comando === undefined ? undefined : codigoDe(t.trimEnd()),
    estado: avisos === undefined ? (t.startsWith('Interrupted') ? 'parado' : 'negado') : falhou ? 'erro' : 'ok',
    olhou: Boolean(a?.f?.le || a?.f?.interna),
    fim: nome === 'read_file' && !falhou ? '' : t.trim().slice(-FIM),
    ...(nome === 'ask_user' && { respostas: t.split('\n').filter((l) => l.startsWith('-> ')).flatMap((l) => l.slice(3).split('; ')) }),
  });
  if (ata.length > ENTRADAS) { ata.shift(); ata.perdeu = true; }
}

/** Um comando que rodava em segundo plano acabou. */
export function anotaFim(ata, p, quem) {
  ata.push({ ...(quem && { quem }), nome: 'shell', alvo: umaLinha(`(background command ${p.id} ended) ${cofre.esconde(p.command)}`, LINHA), comando: true, codigo: codigoDe(`[${p.fim}]`), estado: 'ok', olhou: false, fim: cofre.esconde(p.texto()).trim().slice(-FIM) });
}

// ---------- o que mudou no disco, com as linhas numeradas ----------

/** O diff de vários arquivos -> por arquivo, as linhas [{ s: ' ' | '+' | '-', n, t }], com o número que cada uma tem agora. */
export function numera(diff) {
  const arquivos = [];
  let n = 0; // 0: fora de um trecho, onde "--- a" é cabeçalho
  for (const crua of diff.split('\n')) {
    if (crua.startsWith('diff --git ')) { n = 0; arquivos.push({ linhas: [] }); continue; }
    const m = crua.match(/^@@ -\d+(?:,\d+)? \+(\d+)/);
    if (m) { n = Number(m[1]) || 1; if (arquivos.at(-1).linhas.length) arquivos.at(-1).linhas.push({ s: '@' }); continue; }
    if (!n || !crua || crua[0] === '\\') continue;
    const [s, t] = [crua[0], crua.slice(1).replace(/\r$/, '')];
    arquivos.at(-1).linhas.push(s === '-' ? { s, t } : { s, n: n++, t });
  }
  return arquivos;
}

/**
 * O que mudou entre duas fotos: [{ path, tipo, mais, menos, linhas }], com o caminho a partir da pasta de trabalho. null: não deu para medir.
 * `absoluto` e `nome` traduzem o caminho da foto. Os segredos saem aqui, antes de qualquer corte.
 */
export async function medeMudancas(fotos, antes, depois, { nome = (p) => p, absoluto = (p) => p } = {}) {
  const resumo = await fotos.resumo(antes, depois);
  cofre.perto(resumo.map((m) => absoluto(m.path)).filter(ehEnv)); // um .env fundo demais para já ser conhecido
  let letras = 0;
  // T (virou ligação, ou deixou de ser) sai em dois pedaços no diff e desencontraria a ordem.
  let ve = resumo.filter((m) => m.tipo !== 'T' && m.mais !== null).slice(0, ARQUIVOS).filter((m) => (letras += m.path.length) <= CAMINHOS);
  if (ve.length) {
    const pesos = await Promise.all([antes, depois].map((f) => fotos.tamanhos(f, ve.map((m) => m.path))));
    ve = ve.filter((m) => pesos.every((p) => (p.get(m.path) ?? 0) <= GRANDE));
  }
  const partes = ve.length ? numera(cofre.esconde(await fotos.inteiros(antes, depois, ve.map((m) => m.path), 3))) : [];
  const corpo = new Map(partes.length === ve.length ? ve.map((m, i) => [m.path, partes[i].linhas]) : []);
  return resumo.map((m) => ({ ...m, path: nome(m.path), linhas: corpo.get(m.path) ?? null }));
}

const TIPO = { A: 'created', D: 'deleted', M: 'edited', T: 'changed type' };
const contagem = (m) => (m.mais === null ? 'binary' : `+${m.mais} -${m.menos}`);

/** O diff para um modelo ler. Os menores primeiro: assim cabe a maioria inteira, e quem sobra é o arquivo gerado. `titulo(m)` dá nome a cada um. */
export function mostraDiff(mudou, titulo = (m) => m.path) {
  let resta = DIFF;
  const tamanho = (m) => (m.mais ?? 0) + (m.menos ?? 0);
  return [...mudou].sort((a, b) => tamanho(a) - tamanho(b)).map((m) => {
    const cabeca = `## ${titulo(m)}: ${TIPO[m.tipo] ?? 'changed'} (${contagem(m)})`;
    if (!m.linhas) return `${cabeca}\n(content not shown: binary or too large)`;
    let teto = Math.min(DO_ARQUIVO, resta);
    const saida = [];
    for (const l of m.linhas) {
      const x = l.s === '@' ? '...' : `${l.n ?? ''}|${l.s}${l.t.length > LINHA ? `${l.t.slice(0, LINHA)}…` : l.t}`;
      if ((teto -= x.length + 1) < 0) break;
      saida.push(x);
    }
    resta -= saida.reduce((n, l) => n + l.length + 1, 0);
    const faltam = m.linhas.length - saida.length;
    return [cabeca, ...saida, ...(faltam ? [`[${faltam} more lines not shown]`] : [])].join('\n');
  }).join('\n\n');
}

// ---------- a ata numerada ----------

const comandoLido = (x) => `${x.alvo} -> ${x.codigo === undefined ? 'no exit code: still running, stopped, or answered by hand' : `exit code ${x.codigo}`}`;
/** Uma entrada, para o modelo. */
function escrita(x) {
  const quem = x.quem ? `[agent ${x.quem}] ` : '';
  if (x.estado === 'negado') return `${quem}DENIED by the user, not done: ${x.nome} ${x.alvo}`;
  if (x.estado === 'parado') return `${quem}INTERRUPTED: ${x.nome} ${x.alvo}`;
  if (x.estado === 'erro') return `${quem}FAILED: ${x.nome} ${x.alvo}`;
  return `${quem}${x.comando ? `command: ${comandoLido(x)}` : `${x.nome}: ${x.alvo}`}`;
}

/** A mesma entrada, para a pessoa: um fato, escrito por nós, sem palavra do modelo que julgou. */
export function fato(x) {
  if (x.tipo === 'disco') return x.mudou ? tr`${x.mudou.path}: ${{ A: tr`criado`, D: tr`apagado` }[x.mudou.tipo] ?? tr`mudou`} (${x.mudou.mais === null ? tr`binário` : `+${x.mudou.mais} -${x.mudou.menos}`})` : tr`nenhum arquivo mudou no disco`;
  if (x.tipo === 'medido') return x.texto;
  const alvo = umaLinha(limpa(x.alvo), 90);
  if (x.estado === 'negado') return tr`você negou: ${alvo}`;
  if (x.estado === 'parado') return tr`interrompido: ${alvo}`;
  if (x.estado === 'erro') return tr`${x.nome} falhou: ${umaLinha(limpa(x.fim.replace(/^Error: /, '')), 120)}`;
  if (x.comando) return x.codigo === undefined ? tr`${alvo} não deu código de saída` : tr`${alvo} saiu com código ${x.codigo}`;
  return `${x.nome}: ${alvo}`;
}

/**
 * Junta a ata, o que mudou no disco e o que já foi medido, e numera tudo: R1, R2... Devolve { itens: Map id -> entrada, texto, inteira }.
 * O que não cabe perde primeiro a saída, da mais antiga para a mais nova; `inteira` é false quando alguma linha ficou de fora, e aí a falta
 * de um registro não prova nada.
 */
export function registro({ ata, mudou, prova = [] }) {
  const itens = new Map();
  const poe = (x) => { itens.set(`R${itens.size + 1}`, x); };
  ata.forEach(poe);
  if (mudou?.length) for (const m of mudou) poe({ tipo: 'disco', mudou: m }); else if (mudou) poe({ tipo: 'disco' });
  for (const { texto } of prova) poe({ tipo: 'medido', texto });
  let [resta, cabe] = [LINHAS, !ata.perdeu && Boolean(mudou)];
  const linhas = new Map();
  // Do fim para o começo: o que ficou valendo é o que aconteceu por último.
  for (const [id, x] of [...itens].reverse()) {
    const l = `${id} ${x.tipo === 'disco' ? x.mudou ? `on disk: ${x.mudou.path} ${TIPO[x.mudou.tipo] ?? 'changed'} (${contagem(x.mudou)})` : 'on disk: no file changed in this request' : x.tipo === 'medido' ? `measured and shown to the user: ${x.texto}` : escrita(x)}`;
    if ((resta -= l.length + 1) < 0) { cabe = false; itens.delete(id); continue; }
    linhas.set(id, l);
  }
  let saidas = SAIDAS;
  for (const [id, x] of [...itens].reverse()) {
    if (!x.fim || saidas < 200) continue;
    // De um comando ou de uma falha, o fim da saída; do resto, só o começo de uma linha.
    const s = x.comando || x.estado === 'erro' ? x.fim.slice(-Math.min(FIM, saidas)) : umaLinha(x.fim, 200);
    saidas -= s.length;
    linhas.set(id, `${linhas.get(id)}\n${s.replace(/^/gm, '    ')}`);
  }
  return { itens, inteira: cabe, texto: [...(cabe ? [] : ['[part of the record is missing here]']), ...[...itens.keys()].map((id) => linhas.get(id)), ...(mudou ? [] : ['(the changes on disk could not be measured)'])].join('\n') };
}

/** A lista JSON de uma resposta. Lança se não há uma: "não respondeu" não é o mesmo que "nada a dizer". */
export function leLista(texto) {
  let l;
  try { l = JSON.parse(texto.slice(texto.indexOf('['), texto.lastIndexOf(']') + 1)); } catch { /* cai no erro de baixo */ }
  if (!Array.isArray(l)) throw new Error(tr`a resposta não veio no formato combinado`);
  return l.filter((x) => x && typeof x === 'object');
}

/** O texto com os espaços juntados: a cópia de uma frase não precisa quebrar a linha no mesmo lugar. */
export const junto = (s) => String(s ?? '').replace(/\s+/g, ' ').trim();
