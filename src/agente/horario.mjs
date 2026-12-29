// O horário do /schedule: um valor que a pessoa digita no lugar combinado (as primeiras palavras), nunca algo procurado dentro do pedido.
import { idioma, local, tr } from '../idioma.mjs';

export const MINIMO = 5 * 60_000; // entre uma repetição e outra
const MAXIMO = 30 * 864e5;

/** A primeira palavra e o resto, que fica como foi escrito, com as quebras de linha dele. */
export function primeira(texto) {
  const t = texto.trimStart();
  const fim = t.search(/\s/);
  return fim < 0 ? [t, ''] : [t.slice(0, fim), t.slice(fim).trimStart()];
}

/** "30m", "45min", "2h", "1h30", "2d" -> milissegundos; o que não for assim, null. */
export function leDuracao(t) {
  const m = /^(?:(\d{1,3})d|(\d{1,3})h(?:(\d{1,2})(?:m|min)?)?|(\d{1,4})(?:m|min))$/i.exec(t);
  return m ? (Number(m[1] ?? 0) * 1440 + Number(m[2] ?? 0) * 60 + Number(m[3] ?? m[4] ?? 0)) * 60_000 : null;
}

/** "18:30", "18h30", "18h", "6:30pm", "6pm" -> { h, m }, ou null. */
export function leHora(t) {
  const x = /^(\d{1,2})(?::(\d{2})|h(\d{2})?)?(am|pm)?$/i.exec(t);
  if (!x || x[0] === x[1]) return null; // "18" sozinho pode ser parte do pedido
  const m = Number(x[2] ?? x[3] ?? 0);
  let h = Number(x[1]);
  if (x[4]) {
    if (h < 1 || h > 12) return null;
    h = (h % 12) + (x[4].toLowerCase() === 'pm' ? 12 : 0);
  }
  return h < 24 && m < 60 ? { h, m } : null;
}

const AMANHA = ['tomorrow', 'amanhã', 'amanha', 'mañana', 'manana'];
/** "2026-12-29", "29/12", "29/12/2026" (em inglês, "12/29") ou "amanhã" -> { a?, m, d }, ou null. */
export function leData(t, agora, id = idioma()) {
  if (AMANHA.includes(t.toLowerCase())) {
    const d = new Date(agora);
    d.setDate(d.getDate() + 1);
    return { a: d.getFullYear(), m: d.getMonth(), d: d.getDate() };
  }
  const iso = /^(\d{4})-(\d{1,2})-(\d{1,2})$/.exec(t);
  if (iso) return { a: Number(iso[1]), m: Number(iso[2]) - 1, d: Number(iso[3]) };
  const x = /^(\d{1,2})\/(\d{1,2})(?:\/(\d{4}))?$/.exec(t);
  if (!x) return null;
  const [d, m] = id === 'en' ? [x[2], x[1]] : [x[1], x[2]];
  return { ...(x[3] && { a: Number(x[3]) }), m: Number(m) - 1, d: Number(d) };
}

/** O próximo dia, depois de `agora`, em que o relógio marca esta hora. Pelo calendário: num dia de mudança de horário, continua a mesma hora. */
export function proximaHora({ h, m }, agora) {
  const d = new Date(agora);
  d.setHours(h, m, 0, 0);
  if (d.getTime() <= agora) { d.setDate(d.getDate() + 1); d.setHours(h, m, 0, 0); }
  return d.getTime();
}

function noDia({ a, m, d }, hora, agora) {
  const dia = (ano) => { const x = new Date(ano, m, d, hora.h, hora.m); return x.getMonth() === m && x.getDate() === d ? x.getTime() : NaN; };
  if (a !== undefined) return dia(a);
  const ano = new Date(agora).getFullYear();
  // Sem o ano, é o próximo que existir: 29/2 pode estar a alguns anos.
  for (let i = 0; i < 9; i++) { const x = dia(ano + i); if (x > agora) return x; }
  return NaN;
}

const EXEMPLOS = () => tr`Use /schedule in 30m <pedido>, /schedule 18:30 <pedido>, /schedule ${idioma() === 'en' ? '12/29' : '29/12'} 18:30 <pedido>, /schedule every 1h <pedido> ou /schedule every day 18:30 <pedido>.`;
const naoLi = (t) => { throw new Error(`${t ? tr`Não entendi quando: "${t}".` : tr`Faltou dizer quando.`} ${EXEMPLOS()}`); };

/**
 * O começo de /schedule -> { quando, tipo, ms?, hora?, resto }. `tipo`: 'em' (daqui a um tempo), 'uma' (hora marcada),
 * 'cada' (de tempos em tempos) ou 'dia' (todo dia). O que não estiver no lugar combinado lança, e nada é agendado.
 */
export function leQuando(texto, agora = Date.now(), id = idioma()) {
  const [a, resto] = primeira(texto);
  const p = a.toLowerCase();
  if (['in', 'em', 'en'].includes(p)) {
    const [t, r] = primeira(resto);
    const ms = leDuracao(t);
    if (!ms) naoLi(`${a} ${t}`.trim());
    if (ms > MAXIMO) throw new Error(tr`O máximo é 30 dias.`);
    return { tipo: 'em', ms, quando: agora + ms, resto: r };
  }
  if (['every', 'cada'].includes(p)) {
    const [t, r] = primeira(resto);
    if (['day', 'dia', 'día'].includes(t.toLowerCase())) {
      const [t2, r2] = primeira(r);
      const hora = leHora(t2);
      if (!hora) naoLi(`${a} ${t} ${t2}`.trim());
      return { tipo: 'dia', hora, quando: proximaHora(hora, agora), resto: r2 };
    }
    const ms = leDuracao(t);
    if (!ms) naoLi(`${a} ${t}`.trim());
    if (ms < MINIMO) throw new Error(tr`O intervalo mínimo é de ${MINIMO / 60_000} minutos: cada repetição é um pedido inteiro, e gasta como um.`);
    if (ms > MAXIMO) throw new Error(tr`O máximo é 30 dias.`);
    return { tipo: 'cada', ms, quando: agora + ms, resto: r };
  }
  const data = leData(a, agora, id);
  if (data) {
    const [t, r] = primeira(resto);
    const hora = leHora(t);
    if (!hora) naoLi(`${a} ${t}`.trim());
    const quando = noDia(data, hora, agora);
    if (!quando) throw new Error(tr`Esta data não existe: ${a}`);
    if (quando <= agora) throw new Error(tr`Esta hora já passou: ${mostraHora(quando)}`);
    return { tipo: 'uma', quando, resto: r };
  }
  const hora = leHora(a);
  if (!hora) naoLi(a);
  return { tipo: 'uma', quando: proximaHora(hora, agora), resto };
}

/** Sempre com o dia da semana e o mês por extenso: é onde se vê que 05/06 foi lido como a pessoa queria. */
export const mostraHora = (ms) => new Date(ms).toLocaleString(local(), { weekday: 'short', day: 'numeric', month: 'short', ...(new Date(ms).getFullYear() !== new Date().getFullYear() && { year: 'numeric' }), hour: '2-digit', minute: '2-digit' });
const dois = (n) => String(n).padStart(2, '0');
export function mostraDuracao(ms) {
  const m = Math.max(1, Math.round(ms / 60_000));
  if (m % 1440 === 0) return m === 1440 ? tr`1 dia` : tr`${m / 1440} dias`;
  return m < 60 ? `${m} min` : `${Math.floor(m / 60)}h${m % 60 ? dois(m % 60) : ''}`;
}
export const mostraRegra = (x) => (x.tipo === 'cada' ? tr`a cada ${mostraDuracao(x.ms)}` : x.tipo === 'dia' ? tr`todo dia às ${`${dois(x.hora.h)}:${dois(x.hora.m)}`}` : mostraHora(x.quando));
