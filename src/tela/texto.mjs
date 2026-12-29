// Texto para a tela: largura, quebra de linha, markdown leve e diff. Só funções puras.
// Uma linha é uma lista de trechos [texto, estilo], em que estilo é um código SGR ("1;38;2;...") ou ''.

// Uma linha pode levar duas marcas para a cópia sair limpa: `pre` (colunas de enfeite no começo) e
// `junta` (é continuação da linha de cima, e o que vai entre as duas).

import { linguaDe, realca } from './cores.mjs';
import { tr } from '../idioma.mjs';

const rgb = (r, g, b) => `38;2;${r};${g};${b}`;
const ESCURO = {
  acento: rgb(122, 162, 247),
  ok: rgb(115, 200, 140),
  erro: rgb(240, 113, 120),
  aviso: rgb(224, 175, 104),
  fraco: rgb(128, 134, 152),
  borda: rgb(78, 84, 104),
  codigo: rgb(187, 154, 247),
  mais: `${rgb(178, 232, 190)};48;2;24;50;36`,
  menos: `${rgb(248, 186, 190)};48;2;60;28;36`,
  selecao: `${rgb(230, 234, 245)};48;2;48;56;84`,
  forte: '1',
  // sintaxe
  palavra: rgb(187, 154, 247),
  texto: rgb(158, 206, 106),
  numero: rgb(255, 158, 100),
  comentario: `3;${rgb(116, 126, 160)}`,
  funcao: rgb(122, 162, 247),
  tipo: rgb(86, 200, 216),
  campo: rgb(140, 200, 245),
  anotacao: rgb(224, 175, 104),
};
const CLARO = {
  acento: rgb(35, 90, 200),
  ok: rgb(20, 120, 60),
  erro: rgb(190, 30, 45),
  aviso: rgb(150, 90, 0),
  fraco: rgb(95, 100, 115),
  borda: rgb(150, 155, 170),
  codigo: rgb(120, 50, 170),
  mais: `${rgb(10, 70, 30)};48;2;215;243;222`,
  menos: `${rgb(110, 15, 25)};48;2;252;222;224`,
  selecao: `${rgb(15, 25, 60)};48;2;208;220;250`,
  forte: '1',
  palavra: rgb(130, 50, 180),
  texto: rgb(40, 115, 30),
  numero: rgb(175, 80, 0),
  comentario: `3;${rgb(105, 112, 128)}`,
  funcao: rgb(35, 90, 200),
  tipo: rgb(0, 115, 130),
  campo: rgb(20, 100, 150),
  anotacao: rgb(150, 90, 0),
};
/** Cores em uso. Muda no lugar, para quem já importou enxergar a troca. */
export const COR = { ...ESCURO };
/** A cor de fundo que o terminal informou ("rgb:ffff/ffff/ffff") é clara? */
export function ehClaro(fundo) {
  const cor = fundo.match(/rgba?:([0-9a-f]+)\/([0-9a-f]+)\/([0-9a-f]+)/i)?.slice(1).map((h) => parseInt(h, 16) / (16 ** h.length - 1));
  return Boolean(cor) && 0.2126 * cor[0] + 0.7152 * cor[1] + 0.0722 * cor[2] > 0.5;
}
export const tema = (claro) => { Object.assign(COR, claro ? CLARO : ESCURO); };

const segmentador = new Intl.Segmenter();
export const grafemas = (s) => (/^[\x20-\x7e]*$/.test(s) ? [...s] : Array.from(segmentador.segment(s), (x) => x.segment));
const LARGO = /\p{Emoji_Presentation}|\ufe0f|[\u1100-\u115f\u2e80-\ua4cf\uac00-\ud7a3\uf900-\ufaff\ufe30-\ufe6f\uff00-\uff60\uffe0-\uffe6]|[\u{20000}-\u{3fffd}]/u;
const larguraDe = (g) => (LARGO.test(g) ? 2 : /^[\p{Mn}\p{Me}\p{Cf}]+$/u.test(g) ? 0 : 1);
export const largura = (s) => (/^[\x20-\x7e\xa0-\xac\xae-\u02ff]*$/.test(s) ? s.length : grafemas(s).reduce((n, g) => n + larguraDe(g), 0));
export const larguraLinha = (linha) => linha.reduce((n, [t]) => n + largura(t), 0);

/** Corta em pedaços de até `max` colunas, sem olhar palavras. */
export function fatia(s, max) {
  if (largura(s) <= max) return [s];
  const saida = [''];
  let n = 0;
  for (const g of grafemas(s)) {
    const l = larguraDe(g);
    if (n + l > max && saida.at(-1)) { saida.push(''); n = 0; }
    saida[saida.length - 1] += g;
    n += l;
  }
  return saida;
}

/** Como `fatia`, para uma linha já colorida. */
export function fatiaLinha(linha, max) {
  const saida = [[]];
  let n = 0;
  for (let [t, e] of linha) {
    while (t) {
      const [cabe] = n < max ? fatia(t, max - n) : [''];
      if (!cabe || (n && n + largura(cabe) > max)) { saida.push([]); n = 0; continue; }
      saida.at(-1).push([cabe, e]);
      n += largura(cabe);
      t = t.slice(cabe.length);
    }
  }
  return saida;
}

/** Trecho de `s` entre duas colunas da tela. */
export function colunas(s, de, ate = Infinity) {
  let n = 0, saida = '';
  for (const g of grafemas(s)) {
    if (n >= ate) break;
    if (n >= de) saida += g;
    n += larguraDe(g);
  }
  return saida;
}

export function encurta(s, max) {
  if (largura(s) <= max) return s;
  if (max < 1) return '';
  const [inicio] = fatia(s, max - 1);
  return `${largura(inicio) < max ? inicio : ''}…`; // um caractere largo pode não caber nem sozinho
}
/** Como `encurta`, mas preserva o fim, que num caminho é o nome do arquivo. */
export function encurtaCaminho(s, max) {
  if (largura(s) <= max) return s;
  const g = grafemas(s);
  while (g.length && largura(g.join('')) > max - 1) g.shift();
  return `…${g.join('')}`;
}

/** Quebra por palavras. `recuo` é o espaço das linhas de continuação (itens de lista). */
export function quebra(linha, max, recuo = 0) {
  const saida = [[]];
  let n = 0;
  const nova = () => { saida.push(Object.assign(recuo ? [[' '.repeat(recuo), '']] : [], { junta: ' ', pre: recuo })); n = recuo; };
  for (const [texto, estilo, ...link] of linha) {
    for (const palavra of texto.split(/(\s+)/)) {
      if (!palavra) continue;
      const l = largura(palavra);
      if (n + l > max) {
        if (!palavra.trim()) { nova(); continue; } // espaço na virada some
        if (n > recuo) nova();
        const partes = fatia(palavra, Math.max(1, max - recuo));
        partes.forEach((p, i) => { if (i) { nova(); saida.at(-1).junta = ''; } saida.at(-1).push([p, estilo, ...link]); n += largura(p); });
        continue;
      }
      saida.at(-1).push([palavra, estilo, ...link]);
      n += l;
    }
  }
  return saida;
}

/** Trechos -> texto com cores. Com `max`, completa ou corta para ocupar exatamente essa largura. */
export function pinta(linha, max, fundo = '') {
  let saida = '';
  let n = 0;
  for (let [t, e] of linha) {
    if (max !== undefined && n + largura(t) > max) t = encurta(t, max - n);
    if (!t) continue;
    n += largura(t);
    const estilo = [fundo, e].filter(Boolean).join(';');
    saida += estilo ? `\x1b[${estilo}m${t}\x1b[0m` : t;
  }
  if (max !== undefined && n < max) saida += fundo ? `\x1b[${fundo}m${' '.repeat(max - n)}\x1b[0m` : ' '.repeat(max - n);
  return saida;
}

const LINK = /^!?\[([^\]]*)\]\((?:<([^>]+)>|((?:[^()\s]|\([^()\s]*\))+))(?:\s+"[^"]*")?\)$/;
/** Imagem sozinha numa linha: { texto, alvo }. */
const SO_IMAGEM = /^\s*!\[([^\]]*)\]\((?:<([^>]+)>|((?:[^()\s]|\([^()\s]*\))+))(?:\s+"[^"]*")?\)\s*$/;

/** Trechos [texto, estilo] de uma linha; os de link levam o destino em terceiro. */
function trechos(s) {
  return s.split(/(`[^`]+`|\*\*[^*]+\*\*|!?\[[^\]]*\]\((?:<[^>]+>|(?:[^()\s]|\([^()\s]*\))+)(?:\s+"[^"]*")?\)|https?:\/\/[^\s<>)\]"'`]*[^\s<>)\]"'`.,;:!?])/).filter(Boolean).flatMap((p) => {
    if (/^`[^`]+`$/.test(p)) return [[p.slice(1, -1), COR.codigo]];
    if (/^\*\*[^*]+\*\*$/.test(p)) return [[p.slice(2, -2), COR.forte]];
    const estilo = `4;${COR.acento}`;
    if (/^https?:\/\//.test(p)) return [[p, estilo, p]];
    const m = p.match(LINK);
    if (!m) return [[p, '']];
    const alvo = m[2] ?? m[3];
    const nome = m[1].replace(/[`*]/g, '') || alvo;
    // Endereço da web fica à vista: o texto do link não pode esconder para onde ele leva.
    return [[nome, estilo, alvo], ...(/^https?:/i.test(alvo) && nome !== alvo ? [[` (${encurta(alvo, 60)})`, COR.fraco]] : [])];
  });
}

const DIVISA = /^\s*\|?\s*:?-+:?\s*(\|\s*:?-+:?\s*)+\|?\s*$/;

/** Tabela com colunas alinhadas; célula comprida quebra dentro da coluna. Null se a tela é estreita demais. */
function tabela(linhas, max) {
  const celas = linhas.filter((_, i) => i !== 1).map((l) => l.trim().replace(/^\||\|$/g, '').split(/(?<!\\)\|/).map((c) => trechos(c.trim().replaceAll('\\|', '|'))));
  const n = celas[0].length;
  const larg = Array.from({ length: n }, (_, i) => Math.max(3, ...celas.map((c) => larguraLinha(c[i] ?? []))));
  const cabe = max - 3 * (n - 1);
  if (cabe < n * 6) return null;
  while (larg.reduce((a, b) => a + b, 0) > cabe) larg[larg.indexOf(Math.max(...larg))]--;
  return celas.flatMap((linha, y) => {
    const cols = larg.map((w, i) => quebra(linha[i] ?? [], w));
    const saida = Array.from({ length: Math.max(...cols.map((c) => c.length)) }, (_, k) => cols.flatMap((c, i) => {
      const l = c[k] ?? [];
      return [...(i ? [[' │ ', COR.borda]] : []), ...l.map(([t, e, ...link]) => [t, y ? e : COR.forte, ...link]), [' '.repeat(larg[i] - larguraLinha(l)), '']];
    }));
    return y ? saida : [...saida, [[larg.map((w) => '─'.repeat(w)).join('─┼─'), COR.borda]]];
  });
}

/** Markdown do que aparece em resposta de agente: título, lista, tabela, código e negrito. */
export function markdown(texto, max) {
  const saida = [];
  const linhas = texto.replaceAll('\t', '    ').split('\n');
  let fimDoCodigo = -1;
  for (let i = 0; i < linhas.length; i++) {
    const l = linhas[i];
    const cerca = l.match(/^\s*(`{3,}|~{3,})\s*([^\s`]*)/);
    if (cerca) {
      const fecha = new RegExp(`^\\s*${cerca[1][0]}{${cerca[1].length},}\\s*$`);
      let fim = i + 1;
      while (fim < linhas.length && !fecha.test(linhas[fim])) fim++;
      const bloco = linhas.slice(i + 1, fim);
      const codigo = bloco.join('\n');
      // Bloco comprido que ainda está chegando fica sem cor até fechar: colorir de novo a cada pedaço travaria a tela.
      const cores = fim < linhas.length || codigo.length < 12_000 ? realca(codigo, linguaDe(cerca[2])) : null;
      if (fimDoCodigo === saida.length && saida.length) saida.push([]); // dois blocos seguidos não se misturam
      bloco.forEach((b, n) => fatiaLinha(cores?.[n] ?? [[b, cerca[2] ? '' : COR.codigo]], max - 2)
        .forEach((f, k) => saida.push(Object.assign([['│ ', COR.borda], ...f], { pre: 2, ...(k && { junta: '' }) }))));
      fimDoCodigo = saida.length;
      i = fim;
      continue;
    }
    if (l.includes('|') && DIVISA.test(linhas[i + 1] ?? '')) {
      let fim = i + 2;
      while (linhas[fim]?.includes('|')) fim++;
      const t = tabela(linhas.slice(i, fim), max);
      if (t) { saida.push(...t); i = fim - 1; continue; }
    }
    const foto = l.match(SO_IMAGEM);
    if (foto) { saida.push(Object.assign(trechos(l.trim()), { imagem: foto[2] ?? foto[3] })); continue; } // quem desenha troca a linha pela figura
    const titulo = l.match(/^#{1,6}\s+(.*)/);
    if (titulo) { saida.push(...quebra([[titulo[1].replaceAll('**', ''), `${COR.forte};${COR.acento}`]], max)); continue; }
    const item = l.match(/^(\s*)([-*]|\d+[.)])\s+(.*)/);
    if (item) {
      const marca = /\d/.test(item[2]) ? `${item[2]} ` : '• ';
      saida.push(...quebra([[item[1] + marca, COR.acento], ...trechos(item[3])], max, item[1].length + marca.length));
      continue;
    }
    saida.push(...quebra(trechos(l), max));
  }
  return saida;
}

/** Diff unificado -> linhas numeradas para o visualizador. */
export function leDiff(diff, maximo = 20_000) {
  const saida = [];
  let a = 0, b = 0, dentro = false;
  for (const l of diff.split(/\r?\n/)) {
    const h = l.match(/^@@ -(\d+)(?:,\d+)? \+(\d+)(?:,\d+)? @@ ?(.*)/);
    if (h) {
      a = Number(h[1]);
      b = Number(h[2]);
      saida.push({ tipo: '@', texto: h[3] });
      dentro = true;
    } else if (!dentro) {
      if (l.startsWith('Binary files')) saida.push({ tipo: 'i', texto: tr`Arquivo binário: não há o que mostrar em texto.` });
    } else if (l[0] === '+') saida.push({ tipo: '+', novo: b++, texto: l.slice(1) });
    else if (l[0] === '-') saida.push({ tipo: '-', velho: a++, texto: l.slice(1) });
    else if (l[0] === ' ') saida.push({ tipo: ' ', velho: a++, novo: b++, texto: l.slice(1) });
    else if (l[0] === '\\') saida.push({ tipo: 'i', texto: tr`sem quebra de linha no fim do arquivo` });
    if (saida.length >= maximo) { saida.push({ tipo: 'i', texto: tr`Diff cortado em ${maximo} linhas.` }); break; }
  }
  return saida;
}
