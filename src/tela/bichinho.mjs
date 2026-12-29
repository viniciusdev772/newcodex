// /buddy: um companheiro pequeno ao lado da caixa de texto. Reage só a fatos que a tela já sabe (um teste que passou, uma pergunta aberta),
// não chama modelo nenhum e nada dele entra na conversa. Os desenhos e os nomes são nossos.
import { createHash } from 'node:crypto';
import os from 'node:os';
import { limpa } from '../ferramentas/ferramentas.mjs';
import { porIdioma, tr } from '../idioma.mjs';
import { largura } from './texto.mjs';

export const LARGO = 12; // colunas que ele ocupa, com o respiro
export const cabe = (L, A) => L >= 90 && A >= 20;
const CALADO = 90_000; // ms entre uma fala e outra
const FALA = 7000; // ms que ela fica na tela
const HUMOR = 20_000; // ms até a cara voltar ao normal
const LONGO = 5 * 60_000; // trabalho longo
const PISCA = [5000, 180]; // olhos abertos, fechados

// Três linhas de até 9 colunas, só ASCII: aparece igual em qualquer terminal. `@` é um olho.
const ESPECIES = {
  bule: ['   _n_', ' c(@ @)>', '   ~~~'],
  nuvem: ['  .-~~-.', ' ( @  @ )', "  ' ' '"],
  broto: ['   \\|/', '  [@ @]', '   \\_/'],
  pedra: ['   ,;,.', '  /@ @ \\', ' (______)'],
  lampiao: ['   _^_', '  |@ @|', '  |_-_|'],
};
const NOME_DA_ESPECIE = porIdioma(() => ({ bule: tr`bule`, nuvem: tr`nuvem`, broto: tr`broto no vaso`, pedra: tr`pedra com musgo`, lampiao: tr`lampião` }));
const NOMES = ['Pipo', 'Fubá', 'Tuim', 'Nuri', 'Zeca', 'Bolota', 'Quim', 'Moti', 'Lume', 'Tico', 'Oto', 'Jujuba'];
const CORES = [180, 114, 110, 176, 209, 73, 139, 173]; // da paleta de 256: legíveis no claro e no escuro
const OLHOS = { normal: 'o', passou: '^', falhou: '.', espera: 'O', longo: '-', terminou: '^', limite: '*' };

const FALAS = porIdioma(() => ({
  nasceu: [tr`Oi! Fico aqui no canto.`],
  passou: [tr`Passou. Bom trabalho!`, tr`Tudo verde por aqui.`],
  falhou: [tr`Esse teste não gostou.`, tr`Falhou. A gente chega lá.`],
  espera: [tr`Ele está esperando você.`, tr`Tem uma pergunta ali em cima.`],
  longo: [tr`Este é dos compridos. Vá tomar uma água.`, tr`Ainda trabalhando. Eu fico de olho.`],
  terminou: [tr`Pronto!`, tr`Terminou. Quer dar uma olhada?`],
  limite: [tr`O limite que você pôs está perto.`],
}));

/** O mesmo computador e a mesma pessoa dão sempre o mesmo bichinho. */
export function nasce(semente = os.homedir()) {
  const h = createHash('sha256').update(`newcodex:${semente}`).digest();
  const especies = Object.keys(ESPECIES);
  return { especie: especies[h[0] % especies.length], cor: CORES[h[1] % CORES.length], nome: NOMES[h[2] % NOMES.length] };
}

export class Bichinho {
  /** `salvo` é { ligado, nome } da configuração. `mudou` pede um desenho novo. */
  constructor({ salvo, semente, mudou = () => {}, env = process.env, agora = Date.now } = {}) {
    Object.assign(this, nasce(semente), { mudou, agora, ligado: Boolean(salvo?.ligado), humor: 'normal', dito: null, calouEm: -Infinity, ditas: 0, vezes: {} });
    if (typeof salvo?.nome === 'string' && this.#serve(salvo.nome)) this.nome = salvo.nome;
    this.parado = Boolean(env.NO_MOTION) || env.TERM === 'dumb';
  }

  #serve(nome) { return nome.trim() === nome && nome && limpa(nome) === nome && !nome.includes('\n') && largura(nome) <= 16; }
  get salvo() { return { ligado: this.ligado, nome: this.nome }; }
  get especieDita() { return NOME_DA_ESPECIE()[this.especie]; }

  batiza(nome) {
    if (!this.#serve(nome)) throw new Error(tr`Um nome de até 16 letras. Ex.: /buddy name Pipo`);
    this.nome = nome;
  }

  liga(sim) {
    this.ligado = sim;
    if (sim) { this.calouEm = -Infinity; this.reage('nasceu'); } else { this.fecha(); this.dito = null; this.humor = 'normal'; }
  }

  /** Um fato aconteceu. A cara muda sempre; ele só fala se estava calado há um tempo. */
  reage(fato) {
    if (!this.ligado) return;
    const agora = this.agora();
    this.humor = OLHOS[fato] ? fato : 'normal';
    clearTimeout(this.volta);
    // Esperando você ou no meio de um trabalho longo, a cara fica até algo acontecer.
    if (!['espera', 'longo', 'normal'].includes(this.humor)) this.volta = this.#depois(HUMOR, () => { this.humor = 'normal'; });
    if (agora - this.calouEm >= CALADO) {
      const falas = FALAS()[fato] ?? [];
      const n = this.vezes[fato] = (this.vezes[fato] ?? -1) + 1;
      if (falas.length) {
        this.dito = { texto: falas[n % falas.length], ate: agora + FALA };
        this.calouEm = agora + FALA;
        clearTimeout(this.cala);
        this.cala = this.#depois(FALA + 50, () => { this.dito = null; });
      }
    }
    this.mudou();
  }

  /** A pergunta foi respondida, ou o pedido acabou. */
  acalma() { if (['espera', 'longo'].includes(this.humor)) { this.humor = 'normal'; this.mudou(); } }

  /** Um pedido começou: `perto()` diz se um limite que a pessoa pôs está no fim. Devolve { olha, fim }. */
  acompanha(perto) {
    let avisou = false;
    clearTimeout(this.longo);
    this.longo = this.#depois(LONGO, () => this.reage('longo'));
    return { olha: () => { if (!avisou && perto()) { avisou = true; this.reage('limite'); } }, fim: () => { clearTimeout(this.longo); this.acalma(); } };
  }

  /** Como o pedido terminou, pela prova medida, e não pelo que o modelo disse. */
  terminou(prova = []) { this.reage(prova.some((p) => p.tom === 'erro') ? 'falhou' : prova.some((p) => p.tom === 'ok') ? 'passou' : 'terminou'); }

  #depois(ms, fn) { const r = setTimeout(() => { fn(); this.mudou(); }, ms); r.unref?.(); return r; }

  get fala() { return this.ligado && this.dito && this.dito.ate > this.agora() ? this.dito.texto : ''; }

  /** As três linhas. Desenhar é o que mantém o piscar: fora da tela, nenhum relógio anda. */
  linhas() {
    if (!this.parado) this.pisca ??= this.#depois(PISCA[this.fechados ? 1 : 0], () => { this.fechados = !this.fechados; this.pisca = null; });
    const olho = this.fechados && this.humor === 'normal' ? '-' : OLHOS[this.humor];
    return ESPECIES[this.especie].map((l) => l.replaceAll('@', olho));
  }

  fecha() { for (const r of [this.pisca, this.volta, this.cala, this.longo]) clearTimeout(r); this.pisca = null; this.fechados = false; }
}
