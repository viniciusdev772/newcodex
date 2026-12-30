// Limite de gasto por pedido (/budget). Só a conta e o valor que a pessoa digita: quem pergunta é a tela, e quem encerra é o turno.
import { mil, tr } from '../idioma.mjs';
import { dolar } from '../provedores/openrouter.mjs';

const MOEDA = ['us$', 'usd', '$'];
const VEZES = [['mil', 1e3], ['mi', 1e6], ['k', 1e3], ['m', 1e6]]; // "200 mil" e "1,5 mi" são como a própria tela escreve
const MINIMO = 1000; // abaixo disto nem uma chamada cabe: "200" quase sempre quis dizer 200k

/** "200k", "1.5m", "$2", "2usd" -> { tipo: 'tokens' | 'dolares', valor }; "off" -> null. O que não dá para ler lança. */
export function leOrcamento(texto) {
  let t = String(texto).toLowerCase().replaceAll(' ', '').replaceAll(',', '.');
  if (t === 'off') return null;
  const moeda = MOEDA.find((m) => t.startsWith(m) || t.endsWith(m));
  let vezes = 1;
  if (moeda) t = t.replace(moeda, '');
  else {
    if (t.endsWith('tokens')) t = t.slice(0, -6);
    const [fim, n] = VEZES.find(([f]) => t.endsWith(f)) ?? ['', 1];
    t = t.slice(0, t.length - fim.length);
    vezes = n;
  }
  const milhar = (moeda || vezes > 1) && t.split('.')[1]?.length === 3; // "$1,000" é mil ou é um? Pergunto de novo em vez de errar por mil
  const valor = t && !milhar && [...t].every((c) => '0123456789.'.includes(c)) ? Number(t) * vezes : NaN;
  if (!(moeda ? valor > 0 : valor >= MINIMO)) throw new Error(tr`Não entendi o limite "${texto}". Use 200k (tokens), 2usd (dólares, só em modelo pago por uso) ou off.`);
  return { tipo: moeda ? 'dolares' : 'tokens', valor: moeda ? valor : Math.round(valor) };
}

/** Como vai para a configuração: o mesmo texto que `leOrcamento` lê. */
export const escreveOrcamento = (l) => (l ? `${l.valor}${l.tipo === 'dolares' ? 'usd' : ''}` : undefined);
export const mostraOrcamento = ({ tipo, valor }) => (tipo === 'dolares' ? dolar(valor) : `${mil(valor)} tokens`);

/** Limite em dólares num modelo do plano nunca dispararia: a pessoa precisa saber. */
export const semDolar = (l) => tr`O plano ChatGPT não conta em dólares, então o limite de ${mostraOrcamento(l)} só vale com modelos pagos por uso, do OpenRouter ou da Anthropic. No plano, use um limite em tokens, como 200k.`;

const menos = (a, b) => ({ entrada: a.entrada - b.entrada, cache: a.cache - b.cache, saida: a.saida - b.saida, dolares: a.dolares - b.dolares });
/**
 * Tokens que pesam na cota: o que foi enviado fora do cache, mais o que foi gerado. A conversa inteira é reenviada a cada passo
 * e quase toda vem do cache, que custa uma fração; somada, ela esconderia o gasto de verdade e um pedido longo pararia à toa.
 */
const tokens = (g) => g.entrada - g.cache + g.saida;
const usado = (g, tipo) => (tipo === 'dolares' ? g.dolares : tokens(g));

/** A conta de um pedido. O time divide `gasto` e esta conta com o líder, então entra nela. */
// ponytail: o que ainda roda do pedido anterior (/learn em segundo plano) cai na conta deste.
export class Conta {
  encerrou = false; // o pedido está sendo arrematado: o limite não é mais assunto
  #livre; // o limite que a pessoa dispensou; um /budget novo é outro objeto, e volta a valer
  #fim;

  /** `limite()` devolve o de agora: /budget no meio do trabalho vale no próximo passo. */
  constructor(gasto, limite = () => null) {
    Object.assign(this, { gasto, limite, inicio: { ...gasto }, desde: { ...gasto } });
  }

  get #vale() { const l = this.limite(); return l && l !== this.#livre ? l : null; }
  get total() { return this.#fim ?? menos(this.gasto, this.inicio); }
  get fechada() { return Boolean(this.#fim); }
  get passou() {
    const l = this.encerrou ? null : this.#vale;
    return Boolean(l) && usado(menos(this.gasto, this.desde), l.tipo) >= l.valor;
  }

  /** Falta pouco para o limite: já foi 85% dele. */
  get perto() {
    const l = this.encerrou ? null : this.#vale;
    return Boolean(l) && usado(menos(this.gasto, this.desde), l.tipo) >= l.valor * 0.85;
  }

  /** Mais um tanto igual, contado de agora: o que passou do limite não come o próximo. */
  renova() { this.desde = { ...this.gasto }; }
  libera() { this.#livre = this.limite(); }
  fecha() { this.#fim ??= this.total; }

  /** "45 mil tokens", ou "45 mil de 200 mil tokens" com limite. Vazio enquanto não há o que dizer. `porUso`: o modelo cobra em dólares. */
  texto(porUso) {
    const t = this.total;
    const l = this.#vale;
    const teto = l && usado(menos(this.desde, this.inicio), l.tipo) + l.valor;
    if (l?.tipo === 'tokens') return tr`${mil(tokens(t))} de ${mil(teto)} tokens`;
    if (l && (porUso || t.dolares)) return tr`${dolar(t.dolares)} de ${dolar(teto)}`;
    if (porUso && t.dolares) return dolar(t.dolares);
    return tokens(t) > 0 ? `${mil(tokens(t))} tokens` : '';
  }
}
