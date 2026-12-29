// O desenho do mapa de uma mudança (estrutura/mapa.mjs): um item por linha, e as ligações como trilhos à direita. O ponto é quem usa, a seta é
// quem é usado. Só monta linhas de trechos, como blocos.mjs; quem põe na tela é a Tui.
import { tr } from '../idioma.mjs';
import { COR, encurta, encurtaCaminho, larguraLinha, quebra } from './texto.mjs';

const TRILHO = 3; // colunas de cada trilho
const LINHAS = 10; // arquivos em que os sem ligação nenhuma ainda têm uma linha cada um
const POUCAS = 4; // trilhos em que as ligações que já existiam ainda cabem sem esconder as novas
const linha = (spans, marcas) => Object.assign(spans, marcas);
const ordemDe = { nova: 0, saiu: 1, igual: 2 };

/** Põe cada trilho, um por item usado e tipo de ligação, na primeira coluna livre no trecho dele. Os curtos ficam perto dos nomes. */
export function trilhos(ligacoes, posicao, maximo) {
  const grupos = new Map();
  for (const l of ligacoes) {
    const k = `${l.para}\0${l.tipo}`;
    if (!grupos.has(k)) grupos.set(k, { para: posicao.get(l.para), tipo: l.tipo, de: [], inedita: false });
    const g = grupos.get(k);
    g.de.push(posicao.get(l.de));
    g.inedita ||= l.inedita;
  }
  const todos = [...grupos.values()].map((g) => ({ ...g, ini: Math.min(g.para, ...g.de), fim: Math.max(g.para, ...g.de) }));
  const colunas = [];
  const [cabe, sobra] = [[], []];
  // As novas escolhem primeiro; as que já existiam só entram onde sobrar lugar.
  for (const g of todos.sort((a, b) => ordemDe[a.tipo] - ordemDe[b.tipo] || (a.fim - a.ini) - (b.fim - b.ini) || a.ini - b.ini)) {
    let c = colunas.findIndex((v) => v.every((x) => g.fim < x.ini || g.ini > x.fim));
    if (c < 0) c = colunas.length;
    if (c >= maximo) { sobra.push(g); continue; }
    (colunas[c] ??= []).push(g);
    cabe.push(Object.assign(g, { coluna: c }));
  }
  return { cabe, sobra, colunas: colunas.length };
}

const JUNTA = { ' ': 0, '─': 0b0101, '│': 0b1010, '┐': 0b0011, '┘': 0b1001, '┤': 0b1011, '┴': 0b1101, '┬': 0b0111, '┼': 0b1111 }; // cima, direita, baixo, esquerda
const PELO = Object.fromEntries(Object.entries(JUNTA).map(([c, b]) => [b, c]));

export function desenhaMapa(m, max) {
  const saida = [];
  const solta = (spans, marcas) => saida.push(...quebra(spans, max - 4).map((l, i) => linha([[i ? '    ' : '  ', ''], ...l], { pre: 2, junta: l.junta, ...marcas })));
  const novas = m.ligacoes.filter((l) => l.tipo === 'nova').length;
  const sairam = m.ligacoes.filter((l) => l.tipo === 'saiu').length;
  const criados = m.nos.filter((n) => n.tipo === 'A').length;
  saida.push(...quebra([[m.titulo ?? tr`Mapa do último pedido`, COR.forte], ['  ', ''], [[m.porPasta ? tr`arquivos de código: ${m.arquivos}, por pasta` : tr`arquivos de código: ${m.arquivos ?? 0}`, criados && (m.porPasta ? tr`pastas novas: ${criados}` : tr`novos: ${criados}`), (novas || sairam) && tr`ligações: ${[novas && `+${novas}`, sairam && `−${sairam}`].filter(Boolean).join(' ')}`].filter(Boolean).join(' · '), COR.fraco]], max - 2).map((l, i) => linha([i ? ['  ', ''] : ['● ', COR.acento], ...l], { pre: 2, junta: l.junta })));
  for (const { de, para } of m.ineditas.slice(0, 4)) solta([['! ', COR.aviso], [de, COR.forte], [tr` passou a usar `, ''], [para, COR.forte], [tr`: antes, nenhum arquivo de lá usava`, COR.fraco]]);
  if (m.ineditas.length > 4) solta([[tr`! e mais ${m.ineditas.length - 4} pastas que não se usavam`, COR.aviso]]);
  const ligados = new Set(m.ligacoes.filter((l) => l.tipo !== 'igual').flatMap((l) => [l.de, l.para]));
  const soltos = m.nos.length > LINHAS && ligados.size ? m.nos.filter((n) => !ligados.has(n.id)) : [];
  const comum = prefixo(m.nos.map((n) => (m.porPasta ? n.id : n.id.slice(0, Math.max(0, n.id.lastIndexOf('/'))))));
  m = { ...m, comum };
  if (m.nos.length) saida.push(linha([]), ...(comum ? [linha([['  ', ''], [tr`em ${encurtaCaminho(comum, max - 6)}`, COR.fraco]], { pre: 2 })] : []), ...grade(soltos.length ? { ...m, nos: m.nos.filter((n) => ligados.has(n.id)), ligacoes: m.ligacoes.filter((l) => ligados.has(l.de) && ligados.has(l.para)) } : m, max));
  const pe = [];
  if (m.pacotes.length) pe.push([[tr`pacotes: `, COR.fraco], ...m.pacotes.slice(0, 8).map((p) => [`${p.acao === '+' ? '+' : '−'}${p.nome}  `, p.acao === '+' ? COR.ok : COR.erro]), [m.pacotes.length > 8 ? `+${m.pacotes.length - 8}` : '', COR.fraco]]);
  const nomes = (l) => `${l.slice(0, 3).map((p) => p.split('/').pop()).join(', ')}${l.length > 3 ? ` +${l.length - 3}` : ''}`;
  if (soltos.length) pe.push(Object.assign([[tr`mudaram sem ligação nova: ${nomes(soltos.map((n) => n.id))}`, COR.fraco]], { arquivo: soltos[0].arquivos[0] }));
  if (m.comuns?.length) pe.push([[tr`os novos também usam: ${nomes(m.comuns)}`, COR.fraco]]);
  if (m.testes.length) pe.push([[tr`testes: ${nomes(m.testes)}`, COR.fraco]]);
  if (m.outros.length) pe.push([[tr`outros: ${nomes(m.outros)}`, COR.fraco]]);
  if (pe.length) saida.push(linha([]));
  for (const p of pe) solta(p, p.arquivo && { arquivo: p.arquivo });
  return saida;
}

/** A pasta que contém todas: escrita uma vez em cima, ela não se repete em cada linha. Só quando são duas ou mais, e não é curta. */
function prefixo(pastas) {
  if (new Set(pastas).size < 2) return '';
  let p = pastas[0].split('/');
  for (const x of pastas) { const y = x.split('/'); let i = 0; while (i < p.length && p[i] === y[i]) i++; p = p.slice(0, i); }
  const r = p.length ? `${p.join('/')}/` : '';
  return r.length > 8 ? r : '';
}

function grade(m, max) {
  const sem = (p) => (`${p}/`.startsWith(m.comum) ? `${p}/`.slice(m.comum.length) || './' : `${p}/`);
  const linhas = []; // { rotulo, conta, no, arquivo }
  const posicao = new Map();
  let pasta = null;
  for (const n of m.nos) {
    const corte = n.id.lastIndexOf('/');
    const dela = corte < 0 ? '.' : n.id.slice(0, corte);
    if (!m.porPasta && dela !== pasta) linhas.push({ cabeca: sem(pasta = dela) });
    posicao.set(n.id, linhas.length);
    linhas.push({ no: n, nome: m.porPasta ? sem(n.id) : n.id.slice(corte + 1), arquivo: n.arquivos[0] });
  }
  const [marca, cor] = [{ A: '+', D: '−', M: '~', '': '·' }, { A: COR.ok, D: COR.erro, M: COR.aviso, '': COR.borda }];
  const contaDe = (n) => [...(m.porPasta && n.arquivos.length ? [[`${n.arquivos.length} `, COR.fraco]] : []), ...(n.arquivos.length ? [[`+${n.mais}`, COR.ok], ...(n.menos ? [[` −${n.menos}`, COR.erro]] : [])] : [])];
  const larg = Math.max(...linhas.filter((l) => l.no).map((l) => larguraLinha([[l.nome, '']]) + larguraLinha(contaDe(l.no)) + 2), 12);
  const recuo = 4;
  const nome = Math.min(larg, Math.max(16, max - recuo - 4 - TRILHO * Math.min(8, new Set(m.ligacoes.filter((l) => l.tipo !== 'igual').map((l) => `${l.para}\0${l.tipo}`)).size)));
  const base = recuo + nome + 1;
  // O mapa é para ver o que mudou: as ligações de antes só aparecem quando são poucas.
  const muitas = new Set(m.ligacoes.map((l) => `${l.para}\0${l.tipo}`)).size > POUCAS && m.ligacoes.some((l) => l.tipo !== 'igual');
  const { cabe, sobra, colunas } = trilhos(muitas ? m.ligacoes.filter((l) => l.tipo !== 'igual') : m.ligacoes, posicao, Math.max(1, Math.floor((max - base - 3) / TRILHO)));
  const largo = 2 + colunas * TRILHO;
  const [bits, estilo, sinais] = [0, 1, 2].map(() => linhas.map(() => new Array(largo).fill(0)));
  const CORES = { nova: COR.ok, saiu: COR.erro, igual: COR.borda };
  const forca = (g) => (g.inedita ? 4 : 3 - ordemDe[g.tipo]);
  const poe = (y, x, b, g) => { bits[y][x] |= b; if (!estilo[y][x] || forca(g) > forca(estilo[y][x])) estilo[y][x] = g; };
  for (const g of cabe.sort((a, b) => forca(a) - forca(b))) {
    const x = 1 + g.coluna * TRILHO + 2;
    for (let y = g.ini; y <= g.fim; y++) poe(y, x, (y > g.ini ? 0b1000 : 0) | (y < g.fim ? 0b0010 : 0), g);
    for (const y of [g.para, ...g.de]) { for (let k = 1; k < x; k++) poe(y, k, 0b0101, g); bits[y][x] |= 0b0001; }
    for (const y of g.de) sinais[y][x] = '●';
    sinais[g.para][0] = '◀';
    if (!estilo[g.para][0] || forca(g) > forca(estilo[g.para][0])) estilo[g.para][0] = g;
  }
  const corDe = (g) => (!g ? '' : g.inedita ? `${COR.forte};${COR.aviso}` : CORES[g.tipo]);
  const saida = linhas.map((l, y) => {
    const trilho = [];
    for (let x = 0; x < largo; x++) { const c = sinais[y][x] || PELO[bits[y][x]] || ' '; const e = c === ' ' ? '' : corDe(estilo[y][x]); if (trilho.at(-1)?.[1] === e) trilho.at(-1)[0] += c; else trilho.push([c, e]); }
    if (l.cabeca) return linha([['  ', ''], [encurtaCaminho(l.cabeca, base - 2).padEnd(base - 2), COR.fraco], ...trilho], { pre: 2 });
    const conta = contaDe(l.no);
    const texto = encurta(l.nome, Math.max(6, nome - larguraLinha(conta) - 1));
    const falta = ' '.repeat(Math.max(1, nome - larguraLinha([[texto, '']]) - larguraLinha(conta)));
    return linha([['  ', ''], [`${marca[l.no.tipo]} `, cor[l.no.tipo]], [texto, l.no.tipo === 'A' ? COR.forte : l.no.tipo ? '' : COR.fraco], [falta, ''], ...conta, [' ', ''], ...trilho], { pre: 4, ...(l.arquivo && { arquivo: l.arquivo }) });
  });
  if (m.ligacoes.length) {
    const solto = (spans) => quebra(spans, max - 2).map((l) => linha([['  ', ''], ...l], { pre: 2, junta: l.junta }));
    const tem = (t) => cabe.some((g) => g.tipo === t);
    saida.push(linha([]), ...solto([[tr`● usa  ◀ é usado`, COR.fraco], ...(tem('nova') ? [[tr`   ─ ligação nova`, COR.ok]] : []), ...(tem('saiu') ? [[tr`   ─ saiu`, COR.erro]] : []), ...(tem('igual') ? [[tr`   ─ já existia`, COR.borda]] : [])]));
    const conta = (l) => l.reduce((s, g) => s + g.de.length, 0);
    const faltam = conta(sobra.filter((g) => g.tipo !== 'igual'));
    const velhas = m.ligacoes.filter((l) => l.tipo === 'igual').length - conta(cabe.filter((g) => g.tipo === 'igual'));
    if (faltam) saida.push(...solto([[tr`ligações que mudaram e não couberam: ${faltam}; alargue a janela`, COR.aviso]]));
    if (velhas) saida.push(...solto([[tr`fora do desenho, ligações que já existiam: ${velhas}`, COR.fraco]]));
  }
  return saida;
}
