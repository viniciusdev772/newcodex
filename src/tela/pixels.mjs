// Desenho de pixels no terminal: cada letra vira dois quadrados, o de cima e o de baixo (▀ com cor e fundo). Só funções puras.
// O movimento menor que um quadrado sai na cor: um desenho que cobre metade dele o tinge pela metade, e nada anda aos saltos.

const FAIXAS = 5; // níveis de mistura: mais que isso não se vê, e cada cor nova são bytes na linha

/** Uma tela de L x H quadrados, já com o céu: `ceu(y)` dá a cor de cada linha. `duro` não mistura (terminal de 256 cores). */
export function lona(L, H, ceu, duro = false) {
  const px = new Float64Array(L * H * 3);
  for (let y = 0; y < H; y++) { const c = ceu(y); for (let x = 0; x < L; x++) px.set(c, (y * L + x) * 3); }
  return { L, H, px, duro };
}

/** Tinge um quadrado. `a` é o quanto a cor cobre, de 0 a 1. */
export function tinge(t, x, y, cor, a = 1) {
  if (x < 0 || y < 0 || x >= t.L || y >= t.H) return;
  a = t.duro ? Number(a >= 0.5) : Math.round(a * FAIXAS) / FAIXAS;
  if (a <= 0) return;
  const i = (y * t.L + x) * 3;
  for (let k = 0; k < 3; k++) t.px[i + k] += (cor[k] - t.px[i + k]) * Math.min(1, a);
}

/** Um ponto de tamanho `s` em posição quebrada: divide-se entre os quadrados que toca. */
export function ponto(t, x, y, cor, a = 1, s = 1) {
  if (t.duro) return tinge(t, Math.round(x), Math.round(y), cor, a);
  for (let Y = Math.floor(y); Y < y + s; Y++) for (let X = Math.floor(x); X < x + s; X++) {
    tinge(t, X, Y, cor, a * (Math.min(X + 1, x + s) - Math.max(X, x)) * (Math.min(Y + 1, y + s) - Math.max(Y, y)));
  }
}

/**
 * Um desenho: linhas de letras, cada letra uma cor de `cores`; espaço e ponto são vazios. (x, y) é o meio da base, que fica
 * parada quando `sx` e `sy` esticam ou achatam. Cada quadrado soma o que o cobre antes de misturar: sem frestas entre as partes.
 */
export function desenho(t, x, y, mapa, cores, { a = 1, sx = 1, sy = 1 } = {}) {
  const w = mapa[0].length;
  if (t.duro) { x = Math.round(x - w / 2) + w / 2; y = Math.round(y); }
  const [e, c] = [x - (w * sx) / 2, y - mapa.length * sy];
  for (let Y = Math.floor(c); Y < y; Y++) for (let X = Math.floor(e); X < e + w * sx; X++) {
    let soma = 0;
    const cor = [0, 0, 0];
    for (let j = Math.max(0, Math.floor((Y - c) / sy)); j < mapa.length && c + j * sy < Y + 1; j++) for (let i = Math.max(0, Math.floor((X - e) / sx)); i < w && e + i * sx < X + 1; i++) {
      const q = cores[mapa[j][i]];
      if (!q) continue;
      const p = Math.max(0, Math.min(X + 1, e + (i + 1) * sx) - Math.max(X, e + i * sx)) * Math.max(0, Math.min(Y + 1, c + (j + 1) * sy) - Math.max(Y, c + j * sy));
      soma += p;
      for (let k = 0; k < 3; k++) cor[k] += q[k] * p;
    }
    if (soma > 0) tinge(t, X, Y, cor.map((v) => v / soma), a * Math.min(1, soma));
  }
}

/** A cor mais perto na paleta de 256: o cubo de 6x6x6 ou a escala de cinza. */
export function de256([r, g, b]) {
  const passo = (v) => (v < 48 ? 0 : v < 115 ? 1 : Math.min(5, Math.floor((v - 35) / 40)));
  const valor = (n) => (n ? n * 40 + 55 : 0);
  const [R, G, B] = [r, g, b].map(passo);
  const cinza = Math.max(0, Math.min(23, Math.round(((r + g + b) / 3 - 8) / 10)));
  const longe = (x, y, z) => (r - x) ** 2 + (g - y) ** 2 + (b - z) ** 2;
  const c = cinza * 10 + 8;
  return longe(c, c, c) < longe(valor(R), valor(G), valor(B)) ? 232 + cinza : 16 + 36 * R + 6 * G + B;
}
const cor = (c, em256) => (em256 ? `5;${de256(c)}` : `2;${c.map(Math.round).join(';')}`);
export const frente = (c, em256) => `38;${cor(c, em256)}`;
export const fundo = (c, em256) => `48;${cor(c, em256)}`;

const estilos = new Map(); // duas cores num número só -> o estilo pronto: montar o texto de cada quadrado era o grosso do tempo
function estiloDe(cima, baixo, em256) {
  const chave = (cima * 0x1000000 + baixo) * 2 + Number(em256);
  let e = estilos.get(chave);
  if (e) return e;
  const [c, b] = [cima, baixo].map((n) => [n >> 16, (n >> 8) & 255, n & 255]);
  const [x, y] = [cor(c, em256), cor(b, em256)];
  e = x === y ? { q: ' ', e: `48;${x}` } : { q: '▀', e: `38;${x};48;${y}` };
  if (estilos.size > 5000) estilos.clear();
  estilos.set(chave, e);
  return e;
}

/** A tela pronta: linhas de trechos [texto, estilo]. `letras` são { x, y (linha), texto, cor } por cima do desenho; cada uma ocupa uma coluna. */
export function linhas({ px, L, H }, letras = [], em256 = false) {
  const inteira = (x, y) => { const i = (y * L + x) * 3; return (Math.round(px[i]) << 16) | (Math.round(px[i + 1]) << 8) | Math.round(px[i + 2]); };
  return Array.from({ length: H >> 1 }, (_, r) => {
    const celas = Array.from({ length: L }, (_, x) => estiloDe(inteira(x, r * 2), inteira(x, r * 2 + 1), em256));
    for (const l of letras) if (l.y === r) [...l.texto].forEach((q, k) => {
      const x = l.x + k;
      if (x < 0 || x >= L) return;
      const i = (r * 2 * L + x) * 3;
      const atras = [0, 1, 2].map((v) => (px[i + v] + px[i + L * 3 + v]) / 2);
      // `escreve` não volta ao normal entre um trecho e outro: o texto fraco apaga o negrito do vizinho.
      celas[x] = { q, e: `${l.forte ? 1 : 22};${frente(l.cor, em256)};${fundo(atras, em256)}` };
    });
    return Object.assign(junta(celas), { celas });
  });
}

const junta = (celas) => { const s = []; for (const { q, e } of celas) if (s.at(-1)?.[1] === e) s.at(-1)[0] += q; else s.push([q, e]); return s; };

/** Trechos -> texto do terminal. Como o `pinta` de texto.mjs, sem medir: daqui já sai com a largura certa. */
export const escreve = (trechos) => trechos.map(([q, e]) => `\x1b[${e}m${q}`).join('') + '\x1b[0m';

/** O que mudou entre duas versões de uma linha feita por `linhas`: [[coluna, trechos]]. */
export function mudou({ celas: antes }, { celas }) {
  const pedacos = [];
  celas.forEach((c, x) => {
    if (antes[x] && antes[x].q === c.q && antes[x].e === c.e) return;
    const p = pedacos.at(-1);
    if (p && x - p[1] < 3) p[1] = x; else pedacos.push([x, x]); // voltar o cursor custa uns 8 bytes: um vão curto sai mais barato reescrito
  });
  return pedacos.map(([de, ate]) => [de, junta(celas.slice(de, ate + 1))]);
}
