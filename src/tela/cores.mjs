// Cores de sintaxe: traduz para o terminal o que src/sintaxe.mjs leu.
import { MAXIMO, linguaDe, prepara, trechos } from '../sintaxe.mjs';
import { COR } from './texto.mjs';

export { linguaDe, prepara };

const GUARDADOS = 200;

const GRUPO = {
  palavra: ['keyword', 'literal', 'selector-tag', 'template-tag', 'operator', 'selector-pseudo'],
  texto: ['string', 'regexp', 'char', 'quote', 'addition', 'link', 'code'],
  numero: ['number', 'symbol', 'bullet', 'selector-attr'],
  comentario: ['comment', 'doctag'],
  funcao: ['title', 'section', 'name', 'selector-id'],
  tipo: ['type', 'built_in', 'class', 'selector-class'],
  campo: ['attr', 'attribute', 'property', 'variable', 'template-variable', 'params'],
  anotacao: ['meta'],
  erro: ['deletion'],
};
const DE = Object.fromEntries(Object.entries(GRUPO).flatMap(([cor, nomes]) => nomes.map((n) => [n, cor])));

/** `hljs-title class_ inherited__` -> cor. null: herda de quem está em volta. */
function corDe(classes) {
  const [nome, sub] = classes.split(' ');
  const n = nome.replace('hljs-', '');
  if (n === 'title' && sub === 'class_') return COR.tipo;
  if (n === 'params') return ''; // o conteúdo dele já vem marcado; colorir tudo cansa a vista
  if (n === 'subst') return '';
  if (n === 'strong') return COR.forte;
  return DE[n] ? COR[DE[n]] : null;
}

const cache = new Map();

/** Código -> uma lista de trechos [texto, estilo] por linha, ou null se não há o que colorir. */
export function realca(codigo, lingua) {
  if (!lingua || !codigo || codigo.length > MAXIMO) return null;
  const chave = `${COR.palavra}\0${lingua}\0${codigo}`; // o tema faz parte: a cor já vai no resultado
  const pronto = cache.get(chave);
  if (pronto) { cache.delete(chave); cache.set(chave, pronto); return pronto; } // o mais usado fica por último
  const linhas = trechos(codigo, lingua, '', (cor, classes) => corDe(classes) ?? cor);
  if (!linhas) return null;
  cache.set(chave, linhas);
  if (cache.size > GUARDADOS) cache.delete(cache.keys().next().value);
  return linhas;
}

/**
 * Cores de um diff. `linhas` são { tipo: '+' | '-' | ' ' | outro, texto }. Cada lado é lido inteiro, trecho por trecho:
 * linha solta não diria se está dentro de um comentário ou de um texto. Devolve os trechos de cada linha, ou null.
 */
export function realcaDiff(linhas, lingua) {
  const saida = Array(linhas.length).fill(null);
  if (!lingua || linhas.reduce((s, l) => s + l.texto.length, 0) > MAXIMO) return saida;
  const lado = (indices) => {
    const r = indices.length && realca(indices.map((i) => linhas[i].texto).join('\n'), lingua);
    if (r) indices.forEach((i, k) => { saida[i] = r[k]; });
  };
  let [velho, novo] = [[], []];
  const fecha = () => { lado(velho); lado(novo); [velho, novo] = [[], []]; }; // o novo por último: nas linhas iguais, vale ele
  linhas.forEach(({ tipo }, i) => {
    if (tipo === '-' || tipo === ' ') velho.push(i);
    if (tipo === '+' || tipo === ' ') novo.push(i);
    if (!'+- '.includes(tipo)) fecha();
  });
  fecha();
  return saida;
}
