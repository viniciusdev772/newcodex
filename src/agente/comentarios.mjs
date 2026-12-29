// Quantas das linhas novas de um pedido são só comentário. Só conta e informa a pessoa: se um comentário é necessário, quem julga é o
// modelo, no /trim. O que é comentário quem diz é a gramática de cada linguagem, sobre o arquivo inteiro.
import { tr } from '../idioma.mjs';
import { MAXIMO, linguaDe, trechos } from '../sintaxe.mjs';
import { ehCodigo } from './prova.mjs';

const ARQUIVOS = 200;
const CAMINHOS = 20_000; // caracteres; a linha de comando do Windows vai até 32 mil
const TOTAL = 2_000_000; // caracteres lidos por pedido: ~1,5 s
// Texto e configuração, onde comentar muito é normal. Inclui os outros nomes que o highlight.js dá a cada uma.
const NAO_CONTA = new Set(['markdown', 'md', 'mkdown', 'mkd', 'asciidoc', 'adoc', 'latex', 'tex', 'diff', 'patch', 'json', 'jsonc', 'json5', 'yaml', 'yml', 'ini', 'toml', 'properties', 'xml', 'rss', 'atom', 'xsd', 'xsl', 'plist', 'svg', 'wsf', 'xjb', 'http', 'nginx', 'nginxconf', 'apache', 'apacheconf']);

const linguaQueConta = (p) => {
  const l = linguaDe(p);
  return l && (ehCodigo(p) || (!NAO_CONTA.has(l) && !p.endsWith('.gitignore'))) ? l : null; // .vue e .svelte são lidos como xml, mas são código
};

/** Para cada linha do código, se ela é só comentário. null: não dá para ler. */
export function soComentario(codigo, lingua) {
  // ponytail: no JSX, `{/* x */}` tem as chaves fora do comentário e conta como código.
  return trechos(codigo, lingua, false, (dentro, classes) => dentro || classes === 'hljs-comment' || classes === 'hljs-doctag')
    ?.map((linha) => { const cheios = linha.filter(([t]) => t.trim()); return cheios.length > 0 && cheios.every(([, dentro]) => dentro); }) ?? null;
}

/** A saída de Fotos.inteiros() -> um item por arquivo: as linhas de agora, as que são novas (pelo índice) e as que saíram. */
export function separa(diff) {
  const arquivos = [];
  let corpo = false; // dentro de um trecho, "--- a" é uma linha tirada, e não cabeçalho
  const linhas = diff.split('\n');
  linhas.pop();
  for (const crua of linhas) {
    if (crua.startsWith('diff --git ')) { corpo = false; arquivos.push({ linhas: [], novas: [], tiradas: [] }); continue; }
    if (crua.startsWith('@@ ')) { corpo = true; continue; }
    if (!corpo || crua[0] === '\\') continue; // "\ No newline at end of file"
    const a = arquivos.at(-1);
    const l = crua.slice(1).replace(/\r$/, '');
    if (crua[0] === '-') { a.tiradas.push(l); continue; }
    if (crua[0] === '+') a.novas.push(a.linhas.length);
    a.linhas.push(l);
  }
  return arquivos;
}

/** [3, 4, 5, 9] -> "3-5, 9" */
const faixas = (ns) => ns.reduce((f, n) => { if (f.at(-1)?.[1] === n - 1) f.at(-1)[1] = n; else f.push([n, n]); return f; }, []).map(([a, b]) => (a === b ? `${a}` : `${a}-${b}`)).join(', ');

/**
 * Conta as linhas novas e as que são só comentário. `arquivos` são os de separa(), com `path`. Linha em branco não conta, nem a que só mudou
 * de lugar ou de recuo: a que também saiu, daqui ou de outro arquivo, já estava escrita.
 */
export async function contaEm(arquivos) {
  const saiu = new Map();
  for (const a of arquivos) for (const l of a.tiradas) saiu.set(l.trim(), (saiu.get(l.trim()) ?? 0) + 1);
  const total = { comentarios: 0, linhas: 0, arquivos: [] };
  let lidos = 0;
  for (const a of arquivos) {
    const novas = a.novas.filter((i) => {
      const l = a.linhas[i].trim();
      const n = saiu.get(l) ?? 0;
      if (n) saiu.set(l, n - 1);
      return l && !n;
    });
    if (!novas.length) continue;
    const codigo = a.linhas.join('\n');
    if (codigo.length > MAXIMO) continue; // gerado ou empacotado
    if ((lidos += codigo.length) > TOTAL) return null;
    const so = soComentario(codigo, linguaQueConta(a.path));
    if (!so) continue;
    const comentadas = novas.filter((i) => so[i]);
    total.linhas += novas.length;
    total.comentarios += comentadas.length;
    if (comentadas.length) total.arquivos.push({ path: a.path, comentarios: comentadas.length, onde: faixas(comentadas.map((i) => i + 1)) });
    await new Promise((r) => { setImmediate(r); }); // a tela continua respondendo entre um arquivo e outro
  }
  return total;
}

/** O que mudou entre duas fotos: { comentarios, linhas, arquivos: [{ path, comentarios, onde }] }, ou null se é coisa demais para um agente ter escrito. */
export async function mede(fotos, antes, depois) {
  // T (virou ligação, ou deixou de ser) sai em dois pedaços no diff e desencontraria a ordem.
  let mudou = (await fotos.mudancas(antes, depois)).filter((m) => m.tipo !== 'T' && linguaQueConta(m.path));
  if (mudou.length > ARQUIVOS || mudou.reduce((s, m) => s + m.path.length, 0) > CAMINHOS) return null;
  // O tamanho vem antes do conteúdo: um pacote gerado de 8 MB nem chega a ser lido.
  const pesos = mudou.length ? await Promise.all([antes, depois].map((f) => fotos.tamanhos(f, mudou.map((m) => m.path)))) : [];
  const peso = (m) => Math.max(...pesos.map((p) => p.get(m.path) ?? 0));
  mudou = mudou.filter((m) => peso(m) <= MAXIMO);
  if (!mudou.length) return { comentarios: 0, linhas: 0, arquivos: [] };
  if (mudou.reduce((s, m) => s + peso(m), 0) > 2 * TOTAL) return null;
  const partes = separa(await fotos.inteiros(antes, depois, mudou.map((m) => m.path)));
  return partes.length === mudou.length ? contaEm(partes.map((a, i) => ({ ...a, path: mudou[i].path }))) : null;
}

/**
 * Vale uma linha no resumo? Uma em cada quatro linhas já é bem mais do que código comentado com cuidado costuma ter, e com menos de 8
 * a proporção não diz nada: um cabeçalho e dois avisos num arquivo pequeno passariam de 25%.
 */
export const notavel = (m) => Boolean(m) && m.comentarios >= 8 && m.comentarios * 4 >= m.linhas;

/** O que a pessoa lê. */
export const frase = (m) => tr`${m.comentarios} de ${m.linhas} linhas novas são comentário`;

/** O que o modelo recebe no /trim: só fatos. */
export const listaDe = (m) => `Lines that are only comment, by file, with their line numbers when that request ended (a comment on the same line as code is not counted):\n${m.arquivos.map((a) => `- ${a.path}: ${a.comentarios} (${a.onde.length > 400 ? `${a.onde.slice(0, a.onde.lastIndexOf(',', 400))}, ...` : a.onde})`).join('\n')}`;
