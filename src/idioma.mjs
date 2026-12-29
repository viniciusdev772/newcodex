// O idioma da tela. O código é escrito em português: tr`Copiado: ${n} linhas` procura "Copiado: {0} linhas" no dicionário do idioma em uso.
// Só um dicionário é lido, uma vez, e cada texto é procurado uma vez só. O que o modelo lê não passa por aqui: é sempre em inglês.
import fs from 'node:fs';

/** Para acrescentar um idioma: uma linha aqui e um src/idiomas/<id>.json com as mesmas chaves dos outros. */
export const IDIOMAS = { en: 'English', pt: 'Português', es: 'Español' };
const LOCAIS = { en: 'en-US', pt: 'pt-BR', es: 'es' };

let atual = 'pt';
let textos = null; // null: português, o do próprio código
let achados = new WeakMap(); // cada tr do código -> os pedaços já traduzidos

export const idioma = () => atual;
export const local = () => LOCAIS[atual];

export function usaIdioma(id) {
  if (!Object.hasOwn(IDIOMAS, id) || id === atual) return atual;
  textos = id === 'pt' ? null : JSON.parse(fs.readFileSync(new URL(`./idiomas/${id}.json`, import.meta.url), 'utf8'));
  atual = id;
  achados = new WeakMap();
  return atual;
}

/** "pt_BR.UTF-8", "es-MX"... vira um idioma nosso; o que não temos vira inglês. */
export const idiomaDe = (nome) => { const id = String(nome).slice(0, 2).toLowerCase(); return Object.hasOwn(IDIOMAS, id) ? id : 'en'; };

/** O do sistema. As variáveis valem no Mac e no Linux; no Windows elas não existem, e quem sabe é o Intl. */
export function detecta(env = process.env, sistema = Intl.DateTimeFormat().resolvedOptions().locale) {
  const dito = [env.LC_ALL, env.LC_MESSAGES, env.LANG].find((v) => v && !/^(C|POSIX)\b/i.test(v));
  return idiomaDe(dito ?? sistema);
}

export const chaveDe = (partes) => partes.reduce((s, p, i) => `${s}{${i - 1}}${p}`);

/** Marca um texto que a pessoa lê. Os valores podem mudar de ordem na tradução. */
export function tr(partes, ...valores) {
  let pedacos = achados.get(partes);
  if (!pedacos) {
    // split com grupo: texto, número, texto, número... Sem tradução, fica o português.
    pedacos = textos ? (textos[chaveDe(partes)] ?? chaveDe(partes)).split(/\{(\d+)\}/) : partes.flatMap((p, i) => (i ? [i - 1, p] : [p]));
    achados.set(partes, pedacos);
  }
  let s = pedacos[0];
  for (let i = 1; i < pedacos.length; i += 2) s += `${valores[pedacos[i]]}${pedacos[i + 1]}`;
  return s;
}

/** Uma tabela de textos que só é montada de novo quando o idioma muda. */
export function porIdioma(monta) {
  let de;
  let valor;
  return () => { if (de !== atual) { de = atual; valor = monta(); } return valor; };
}

/** 2.5 -> "2,5" em português e espanhol, "2.5" em inglês. */
export const decimal = (n, casas = 1) => { const s = n.toFixed(casas); return atual === 'en' ? s : s.replace('.', ','); };
/** 872000 -> "872 mil" ou "872k". */
export const mil = (n) => (n >= 1e6 ? tr`${decimal(n / 1e6)} mi` : n >= 1000 ? tr`${Math.round(n / 1000)} mil` : String(n));
