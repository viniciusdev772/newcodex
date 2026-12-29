// A hora de cada mensagem: o campo `em` do item, gravado no .jsonl. É da pessoa e nunca vai para o modelo: os provedores o tiram.
import { local } from '../idioma.mjs';
import { transcreve } from './compacta.mjs';

/** Marca as mensagens da pessoa e do agente. O próprio item, e não uma cópia: há quem o procure no histórico por identidade. */
export function carimba(itens, agora = Date.now()) {
  for (const i of itens) if (i.type === 'message' && (i.role === 'user' || i.role === 'assistant')) i.em ??= agora;
  return itens;
}

export const hora = (em) => new Date(em).toLocaleTimeString(local(), { hour: '2-digit', minute: '2-digit' });
export const dia = (em) => new Date(em).toLocaleDateString(local(), { weekday: 'short', day: '2-digit', month: '2-digit', year: 'numeric' });
const inteira = (em) => new Date(em).toLocaleString(local(), { dateStyle: 'short', timeStyle: 'short' });
export const mesmoDia = (a, b) => new Date(a).toDateString() === new Date(b).toDateString();

/**
 * Onde cada mensagem com hora começa no texto de transcreve(historico): [[posição, em]]. Vai ao lado da transcrição de uma compactação, e não
 * dentro dela, porque aquele arquivo o modelo lê.
 */
export function lugares(historico) {
  const saida = [];
  let pos = 0;
  for (const i of historico) {
    const t = transcreve([i]);
    if (!t) continue;
    if (Number.isFinite(i.em)) saida.push([pos, i.em]);
    pos += t.length + 2; // a linha em branco entre um e outro
  }
  return saida;
}

/** A transcrição com a hora no título de cada mensagem, para o /export. */
export function comHoras(texto, onde) {
  let saida = '';
  let ate = 0;
  for (const [pos, em] of Array.isArray(onde) ? onde : []) {
    const fim = texto.indexOf('\n', pos);
    if (!texto.startsWith('## ', pos) || fim < 0) continue;
    saida += `${texto.slice(ate, fim)} · ${inteira(em)}`;
    ate = fim;
  }
  return saida + texto.slice(ate);
}
