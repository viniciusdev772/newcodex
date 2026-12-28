// Cores de sintaxe, com o highlight.js (BSD-3-Clause): 190 linguagens. Aqui só se traduz o resultado dele para o terminal.
import { createRequire } from 'node:module';
import { COR } from './texto.mjs';

const MAXIMO = 300_000; // caracteres; acima disto a cor não vale a espera
const GUARDADOS = 200;

let hljs;
/** Carrega na primeira vez (~0,1 s). Sem o pacote instalado, o código só aparece sem cor. */
export function prepara() {
  if (hljs === undefined) try { hljs = createRequire(import.meta.url)('highlight.js'); } catch { hljs = null; }
  return hljs;
}

// Extensões que ele não conhece, com a linguagem mais parecida.
const PARECIDAS = {
  vue: 'xml', svelte: 'xml', astro: 'xml', xaml: 'xml', csproj: 'xml', uxml: 'xml', hlsl: 'cpp', cginc: 'cpp', compute: 'cpp', usf: 'cpp', ush: 'cpp', shader: 'cpp', wgsl: 'rust', zig: 'rust', gd: 'python',
  mdx: 'markdown', jsonl: 'json', uproject: 'json', uplugin: 'json', asmdef: 'json', webmanifest: 'json', unity: 'yaml', prefab: 'yaml', asset: 'yaml', meta: 'yaml', uss: 'css', env: 'ini', editorconfig: 'ini', tf: 'ini', prisma: 'graphql',
  jl: 'julia', sol: 'javascript', pyi: 'python', mts: 'typescript', cts: 'typescript', gitignore: 'bash',
};
const PELO_NOME = { dockerfile: 'dockerfile', makefile: 'makefile', 'cmakelists.txt': 'cmake', gemfile: 'ruby', rakefile: 'ruby', jenkinsfile: 'groovy' };

/** Linguagem de um caminho ("src/a.tsx") ou de uma cerca de Markdown ("tsx"), ou null. */
export function linguaDe(nome) {
  const base = String(nome ?? '').trim().split(/[\\/]/).pop().toLowerCase();
  const l = Object.hasOwn(PELO_NOME, base) ? PELO_NOME[base] : base.split('.').pop();
  if (!l || !prepara()) return null;
  return Object.hasOwn(PARECIDAS, l) ? PARECIDAS[l] : hljs.getLanguage(l) && !/^(te?xt|plaintext|log)$/.test(l) ? l : null;
}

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

const ENTIDADE = { '&amp;': '&', '&lt;': '<', '&gt;': '>', '&quot;': '"', '&#x27;': "'" };
const cache = new Map();

/** Código -> uma lista de trechos [texto, estilo] por linha, ou null se não há o que colorir. */
export function realca(codigo, lingua) {
  if (!lingua || !codigo || codigo.length > MAXIMO || !prepara()) return null;
  const chave = `${COR.palavra}\0${lingua}\0${codigo}`; // o tema faz parte: a cor já vai no resultado
  const pronto = cache.get(chave);
  if (pronto) { cache.delete(chave); cache.set(chave, pronto); return pronto; } // o mais usado fica por último
  let html;
  try { html = hljs.highlight(codigo, { language: lingua, ignoreIllegals: true }).value; } catch { return null; }
  const linhas = [[]];
  const pilha = [''];
  for (const [parte, classes] of html.matchAll(/<span class="([^"]*)">|<\/span>|[^<]+/g)) {
    if (classes !== undefined) pilha.push(corDe(classes) ?? pilha.at(-1));
    else if (parte === '</span>') pilha.pop();
    else {
      parte.replace(/&(?:amp|lt|gt|quot|#x27);/g, (e) => ENTIDADE[e]).split('\n').forEach((t, i) => {
        if (i) linhas.push([]);
        if (t) linhas.at(-1).push([t, pilha.at(-1)]);
      });
    }
  }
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
