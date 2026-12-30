// /why arquivo:linha — que pedido escreveu esta linha. Sem modelo: sai das fotos desta conversa, das edições gravadas nas conversas deste
// projeto e do git blame. Só igualdade de texto; quando os fatos não bastam, diz que não bastam.
import { execFile } from 'node:child_process';
import { isUtf8 } from 'node:buffer';
import fs from 'node:fs';
import path from 'node:path';
import { setImmediate as respira } from 'node:timers/promises';
import { cofre } from '../ferramentas/cofre.mjs';
import { pedidoDe } from '../ferramentas/colar.mjs';
import { limpa } from '../ferramentas/ferramentas.mjs';
import * as patch from '../ferramentas/patch.mjs';
import { leRodape } from '../ferramentas/programa.mjs';
import { ehDeAgente, ehDeHook, semCabecalho } from '../hooks/nomes.mjs';
import { local, tr } from '../idioma.mjs';
import { PASTA } from '../provedores/auth.mjs';
import { textoDe } from './compacta.mjs';
import { trechosDe } from './revisao.mjs';

const SESSOES = path.join(PASTA, 'sessoes');
const MAXIMO = 5e6; // bytes do arquivo perguntado
const CELULAS = 4e6; // linhas x linhas ao alinhar um arquivo escrito inteiro com o de agora
const SEU_COMANDO = 'I ran this command myself, for your information:'; // o que o !comando põe na conversa
const NAO_VALEU = ['Error:', 'Interrupted', 'The user denied', 'Not run'];

/** "src/a.js:42" -> { arquivo, linha }, ou null. O último ":" é o que separa: no Windows o caminho também tem um. */
export function leAlvo(texto) {
  const t = texto.trim().replace(/^@/, '').replace(/^(["'])(.*)\1/, '$2');
  const i = t.lastIndexOf(':');
  const linha = Number(t.slice(i + 1).trim() || NaN);
  const arquivo = t.slice(0, Math.max(0, i)).trim().replace(/^(["'])(.*)\1$/, '$2');
  return arquivo && Number.isSafeInteger(linha) && linha > 0 ? { arquivo, linha } : null;
}

const linhas = (t) => t.split(/\r?\n/);
const chave = (p) => (process.platform === 'win32' ? path.resolve(p).toLowerCase() : path.resolve(p));

// ---------- o que cada conversa gravou ----------

/** A transcrição que transcreve() deixou antes de uma compactação, de volta em itens. */
function itensDaTranscricao(texto) {
  const itens = [];
  const marcas = [...texto.matchAll(/(?:^|\n\n)## (?:(USER|OTHER AGENT)|ASSISTANT|HOOK|CALL (\S+) (\S+)|OUTPUT (\S+))\n/g)];
  marcas.forEach((m, i) => {
    const corpo = texto.slice(m.index + m[0].length, marcas[i + 1]?.index);
    if (m[1]) itens.push({ type: 'message', role: 'user', content: m[1] === 'USER' ? corpo : [{ type: 'input_text', text: corpo }] });
    else if (m[2]) itens.push({ type: 'custom_tool_call', name: m[2], call_id: m[3], input: corpo });
    else if (m[4]) itens.push({ type: 'custom_tool_call_output', call_id: m[4], output: corpo });
  });
  return itens;
}

/** Sem ler o resto: as conversas dos outros projetos são a maioria. A ficha mora nela, e pode ser comprida. */
function primeiraLinha(p) {
  const fd = fs.openSync(p);
  try {
    const partes = [];
    for (;;) {
      const b = Buffer.alloc(65_536);
      const n = fs.readSync(fd, b);
      const fim = b.subarray(0, n).indexOf(10);
      partes.push(b.subarray(0, fim < 0 ? n : fim));
      if (!n || fim >= 0) return Buffer.concat(partes).toString('utf8');
    }
  } finally { fs.closeSync(fd); }
}

const leTexto = (p) => { try { return fs.readFileSync(p, 'utf8'); } catch { return ''; } };

/** Os itens de uma conversa, com o que as compactações tiraram do arquivo dela. `ate`: { itens, vezes } de um ponto da conversa aberta agora. */
function conversa(id, ate) {
  const texto = leTexto(path.join(SESSOES, `${id}.jsonl`));
  const [cabeca = {}, ...resto] = texto.split('\n').flatMap((l) => { try { return l ? [JSON.parse(l)] : []; } catch { return []; } });
  const vezes = ate?.vezes ?? cabeca.registro?.vezes ?? 0;
  const antes = Array.from({ length: vezes }, (_, i) => itensDaTranscricao(leTexto(path.join(SESSOES, `${id}.antes-${i + 1}.md`)))).flat();
  return { cwd: cabeca.cwd, pedido: antes.length ? null : cabeca.registro?.pedidos?.at(-1) ?? null, titulo: cabeca.registro?.pedidos?.[0], itens: [...antes, ...(ate?.itens ?? resto)] };
}

/** O que uma chamada escreveu: { tipo, arquivo, ... }. `blocos` são pedaços que ela pôs no arquivo, com o que neles é novo. */
function escreveu(nome, bruto, saida) {
  if (NAO_VALEU.some((t) => saida.startsWith(t))) return [];
  if (nome === 'run_program') return (leRodape(saida)?.mudados ?? []).map(([p]) => ({ tipo: 'opaco', arquivo: p }));
  if (nome === 'apply_patch') {
    let texto = bruto; // livre: o patch é a própria entrada; pelo OpenRouter, um campo
    if (bruto.trimStart().startsWith('{')) try { texto = JSON.parse(bruto).patch; } catch { return []; }
    let ops;
    try { ops = patch.le(String(texto)); } catch { return []; }
    return ops.flatMap((o) => {
      if (o.acao === 'Add') return [{ tipo: 'inteiro', arquivo: o.path, texto: o.conteudo.join('\n'), criou: true }];
      if (o.acao === 'Delete') return [{ tipo: 'apaga', arquivo: o.path }];
      const lado = (ls, fora) => ls.filter(([s]) => s !== fora).map(([, l]) => l);
      const blocos = o.partes.flatMap(({ linhas: ls }) => blocosDe(lado(ls, '+'), lado(ls, '-'), { exato: true }));
      return [...(o.destino ? [{ tipo: 'move', arquivo: o.destino, de: o.path }] : []), { tipo: 'edita', arquivo: o.destino ?? o.path, blocos }];
    });
  }
  let a;
  try { a = Object(JSON.parse(bruto || '{}')); } catch { return []; }
  if (nome === 'edit_file' && typeof a.new_text === 'string') return [{ tipo: 'edita', arquivo: a.path, blocos: blocosDe(linhas(String(a.old_text ?? '')), linhas(a.new_text), { todas: Boolean(a.replace_all) }) }];
  if (nome === 'write_file' && typeof a.content === 'string') return [{ tipo: 'inteiro', arquivo: a.path, texto: a.content, criou: saida.startsWith(`${a.path} created.`) }];
  if (nome === 'move_file' || nome === 'copy_file') return [{ tipo: 'move', arquivo: a.to, de: a.from }];
  if (nome === 'delete_file') return [{ tipo: 'apaga', arquivo: a.path }];
  return [];
}

/** O pedaço inteiro e, sem o que havia em volta, cada sequência de linhas novas: a vizinhança pode ter mudado depois, e elas não. */
function blocosDe(antes, depois, jeito) {
  const casa = alinha(antes, depois) ?? [];
  const grupos = [];
  depois.forEach((l, i) => { if (casa[i]) return; if (i && !casa[i - 1] && grupos.length) grupos.at(-1).push(l); else grupos.push([l]); });
  return [{ texto: depois.join('\n'), novas: novas(depois, antes), ...jeito }, ...grupos.map((g) => ({ texto: g.join('\n'), novas: g, ...jeito, exato: true }))];
}

/** As linhas que entraram de fato: a que também saiu já estava lá. */
function novas(entraram, sairam) {
  const saiu = new Map();
  for (const l of sairam) saiu.set(l, (saiu.get(l) ?? 0) + 1);
  return entraram.map((l) => { const n = saiu.get(l) ?? 0; if (n) saiu.set(l, n - 1); return n ? null : l; }).filter((l) => l !== null);
}

/** As edições de uma conversa e dos agentes dela, na ordem, cada uma com o pedido da pessoa que a causou. */
function edicoesDe(id, ate) {
  const { cwd, pedido: primeiro, titulo, itens } = conversa(id, ate);
  const base = cwd ?? process.cwd();
  const dela = [];
  const tarefas = []; // o que o líder mandou a cada agente: { texto, pedido, ordem }
  const vistas = new Set();
  const percorre = (lista, conta) => {
    const abertas = new Map();
    lista.forEach((i, ordem) => {
      if (i.type === 'message') { if (i.role === 'user' && (!ehDeHook(i) || ehDeAgente(i.content))) conta.pedido(pedidoDe(i.content ?? ''), ordem); return; }
      if (i.type === 'function_call' || i.type === 'custom_tool_call') { if (!i.namespace?.startsWith('mcp_') && !conta.pula?.has(i.call_id)) abertas.set(i.call_id, i); return; }
      const c = i.type?.endsWith('_call_output') && abertas.get(i.call_id);
      if (!c) return;
      vistas.add(i.call_id);
      const bruto = String(c.input ?? c.arguments ?? '');
      conta.chamada?.(c.name, bruto, ordem);
      for (const e of escreveu(c.name, bruto, textoDe(i.output))) if (typeof e.arquivo === 'string') dela.push({ ...e, arquivo: path.resolve(base, e.arquivo), ...(e.de && { de: path.resolve(base, String(e.de)) }), id, ...conta.quem(ordem) });
    });
  };
  let pedido = primeiro;
  const doTitulo = { titulo };
  percorre(itens, {
    pedido: (t) => { if (t.trim() && !t.startsWith(SEU_COMANDO)) { pedido = t; doTitulo.titulo ??= t; } },
    chamada: (nome, bruto, ordem) => {
      if (nome !== 'spawn_agents' && nome !== 'message_agent') return;
      try { const a = JSON.parse(bruto); for (const x of a.agents ?? [{ name: a.name, task: a.message }]) tarefas.push({ texto: String(x.task), nome: x.name, pedido, ordem }); } catch { /* chamada inválida */ }
    },
    quem: (ordem) => ({ pedido, ordem }),
  });
  const doLider = new Set(vistas); // um agente com cópia da conversa traz no arquivo as chamadas do líder
  for (let n = 1; fs.existsSync(path.join(SESSOES, `${id}.agente-${n}.jsonl`)); n++) {
    let tarefa = null;
    percorre(conversa(`${id}.agente-${n}`).itens, {
      pula: doLider,
      pedido: (t) => { tarefa = tarefas.find((x) => t === x.texto || t.startsWith(`${x.texto}\n`)) ?? tarefa; },
      quem: () => ({ pedido: tarefa?.pedido ?? null, agente: tarefa?.nome ?? String(n), ordem: (tarefa?.ordem ?? -1) + 0.5, solto: !tarefa }),
    });
  }
  // Da conversa aberta agora, o que não casa com uma tarefa é de um pedido que as fotos já responderam.
  return { cwd: base, titulo: doTitulo.titulo ?? '', edicoes: dela.filter((e) => !(ate && e.solto)).sort((a, b) => a.ordem - b.ordem) };
}

// ---------- a linha dentro do que foi escrito ----------

/** Quais linhas de `depois` já estavam em `antes`, na mesma ordem (a maior sequência comum). null: grande demais. */
export function alinha(antes, depois) {
  const casa = new Array(depois.length).fill(false);
  let [i, fa, fd] = [0, antes.length, depois.length];
  while (i < fa && i < fd && antes[i] === depois[i]) casa[i++] = true;
  while (fa > i && fd > i && antes[fa - 1] === depois[fd - 1]) { fa--; casa[--fd] = true; }
  const [m, n] = [fa - i, fd - i];
  if (m * n > CELULAS) return null;
  const t = Array.from({ length: m + 1 }, () => new Uint32Array(n + 1));
  for (let x = m - 1; x >= 0; x--) for (let y = n - 1; y >= 0; y--) t[x][y] = antes[i + x] === depois[i + y] ? t[x + 1][y + 1] + 1 : Math.max(t[x + 1][y], t[x][y + 1]);
  for (let x = 0, y = 0; x < m && y < n;) {
    if (antes[i + x] === depois[i + y]) { casa[i + y] = true; x++; y++; } else if (t[x + 1][y] >= t[x][y + 1]) x++; else y++;
  }
  return casa;
}

/** edit_file troca texto, não linhas: o começo e o fim do que ele escreveu podem ser só um pedaço da linha. */
const ehPonta = ({ texto, exato }, l, alvo) => { const ls = texto.split('\n'); return !exato && Boolean(l.trim()) && (l === ls[0] || l === ls.at(-1)) && alvo.includes(l); };

/** Este pedaço está no arquivo, num lugar só, por cima da linha `n` (a partir de 0)? */
function cobre(texto, n, { texto: bloco, todas, exato }) {
  if (!bloco.trim()) return false;
  let achou = false;
  for (let i = texto.indexOf(bloco), vezes = 0; i >= 0; i = texto.indexOf(bloco, i + 1)) {
    if (exato && ((i && texto[i - 1] !== '\n') || (i + bloco.length < texto.length && texto[i + bloco.length] !== '\n'))) continue; // um patch troca linhas inteiras
    if (++vezes > 1 && !todas) return false;
    let de = 0;
    for (let k = texto.indexOf('\n'); k >= 0 && k < i; k = texto.indexOf('\n', k + 1)) de++;
    achou ||= n >= de && n <= de + bloco.split('\n').length - 1;
  }
  return achou;
}

/**
 * Do mais novo para o mais velho, a primeira edição que explica a linha. `edicoes` vem nessa ordem. Devolve { como, edicao, candidatas }:
 * 'lugar' (o que ela escreveu está ali), 'texto' (escreveu esta linha, que só aparece uma vez), 'inteiro' (reescreveu o arquivo todo, e a
 * linha pode ser mais velha), 'duvida' (a linha se repete e não dá para dizer qual é a dona) ou 'nada'.
 */
export function procura(edicoes, arquivo, conteudo, n) {
  const todas = linhas(conteudo);
  const texto = todas.join('\n');
  const alvo = todas[n];
  const unica = alvo.trim() && todas.filter((l) => l === alvo).length === 1;
  let atual = chave(arquivo);
  const candidatas = [];
  const opacas = [];
  let reescreveu;
  for (const e of edicoes) {
    const daqui = chave(e.arquivo) === atual;
    if (e.tipo === 'move') {
      if (daqui) atual = chave(e.de);
      else if (atual.startsWith(chave(e.arquivo) + path.sep)) atual = chave(e.de) + atual.slice(chave(e.arquivo).length); // a pasta é que mudou de nome
      continue;
    }
    if (!daqui) continue;
    if (e.tipo === 'opaco') { opacas.push(e); continue; }
    if (e.tipo === 'apaga') break;
    if (e.tipo === 'edita') {
      const dona = e.blocos.find((b) => b.novas.some((l) => l === alvo || ehPonta(b, l, alvo)) && cobre(texto, n, b));
      if (dona) return { como: 'lugar', edicao: e, candidatas, opacas };
      if (!e.blocos.some((b) => b.novas.includes(alvo))) continue;
      if (unica) return { como: 'texto', edicao: e, candidatas, opacas };
      candidatas.push(e);
      continue;
    }
    const escritas = linhas(e.texto);
    if (!(alinha(escritas, todas)?.[n] ?? (unica && escritas.includes(alvo)))) { if (e.criou) break; continue; }
    if (candidatas.length) return { como: 'duvida', candidatas: [...candidatas, e], opacas };
    if (e.criou) return { como: 'lugar', edicao: e, candidatas, opacas };
    reescreveu ??= e;
  }
  if (reescreveu) return { como: 'inteiro', edicao: reescreveu, candidatas, opacas };
  return { como: candidatas.length ? 'duvida' : 'nada', candidatas, opacas };
}

/** A linha `n` (a partir de 1) de depois de um diff, na numeração de antes; null se ela entrou nele. */
export function linhaAntes(diff, n) {
  let salto = 0;
  for (const t of trechosDe(diff).flatMap((a) => a.trechos)) {
    let [a, b] = [t.a, t.b].map(([ini, quantas]) => (quantas ? ini : ini + 1)); // com zero linhas, o Git diz a de cima
    if (n < b) break;
    if (n >= b + t.b[1]) { salto = a + t.a[1] - b - t.b[1]; continue; }
    for (const l of t.linhas) {
      if (l[0] === '-') a++;
      else if (l[0] === '+') { if (b++ === n) return null; } else if (l[0] === ' ') { if (b++ === n) return a; a++; }
    }
  }
  return n + salto;
}

/** Nas fotos desta conversa, que valem também para o que um comando ou programa mudou. null: o arquivo não está nelas. */
async function nasFotos(sessao, arquivo, linha, trabalhando) {
  const { fotos } = sessao;
  if (sessao.turnos.some((t) => t.antes === false)) return null; // um pedido sem foto passaria por mudança de fora
  const agora = await fotos.tira();
  let p = fotos.nomeDe(arquivo);
  if (!(await fotos.selos(agora, [p])).has(p)) return null;
  const turnos = [...sessao.turnos, ...(trabalhando && sessao.turnoAtual?.antes ? [{ ...sessao.turnoAtual, depois: agora }] : [])].filter((t) => t.antes && t.depois);
  let [n, foto] = [linha, agora];
  const recua = async (antes) => {
    if (antes === foto) return true;
    const velho = (await fotos.selos(antes, [p])).has(p) ? p : (await fotos.renomes(antes, foto)).get(p);
    if (!velho) return false;
    const l = linhaAntes(velho === p ? await fotos.diff(antes, foto, p) : await fotos.diffDeRenome(antes, foto, velho, p), n);
    if (l === null) return false;
    [n, foto, p] = [l, antes, velho];
    return true;
  };
  for (const t of turnos.reverse()) {
    if (![t.antes, t.depois].every((f) => fotos.cobre(f, p))) break; // a pasta dele entrou depois: daí para trás, só o que as conversas gravaram
    if (!(await recua(t.depois))) return { fora: t };
    if (!(await recua(t.antes))) return { turno: t };
  }
  return { linha: n, arquivo: path.resolve(sessao.revisao.daqui(p)), conteudo: (await fotos.blobs(foto, [p])).get(p).conteudo.toString('utf8') };
}

function blame(arquivo, linha) {
  return new Promise((ok) => {
    execFile('git', ['-c', 'core.fsmonitor=false', 'blame', '--porcelain', '-L', `${linha},${linha}`, '--', path.basename(arquivo)], { cwd: path.dirname(arquivo), windowsHide: true, timeout: 20_000, maxBuffer: 20e6 }, (e, saida) => {
      if (e) return ok(null); // sem Git, ou arquivo que ele não acompanha
      const campo = (nome) => saida.split('\n').find((l) => l.startsWith(`${nome} `))?.slice(nome.length + 1) ?? '';
      const commit = saida.slice(0, saida.indexOf(' '));
      ok(/^0+$/.test(commit) ? { solta: true } : { commit: commit.slice(0, 10), autor: campo('author'), quando: Number(campo('author-time')) * 1000, resumo: campo('summary') });
    }).stdin?.end();
  });
}

/** Tudo que dá para saber de uma linha. Lança se não há arquivo ou linha assim. */
export async function origem({ arquivo, linha }, sessao, { trabalhando = false, sinal } = {}) {
  const alvo = path.resolve(arquivo);
  const st = fs.statSync(alvo, { throwIfNoEntry: false });
  if (!st?.isFile()) throw new Error(tr`Não achei o arquivo ${arquivo}.`);
  const bruto = st.size <= MAXIMO && fs.readFileSync(alvo);
  if (!bruto || !isUtf8(bruto) || bruto.includes(0)) throw new Error(tr`${arquivo} não é texto, ou é grande demais.`);
  const suas = linhas(bruto.toString('utf8'));
  const total = suas.length - (suas.at(-1) === '' ? 1 : 0);
  if (linha > total) throw new Error(tr`${arquivo} tem só ${total} linhas.`);
  const git = blame(alvo, linha);
  const r = { arquivo, linha, texto: suas[linha - 1] };
  const daqui = (t) => ({ como: 'medido', edicao: { pedido: t.pedido, id: sessao.id }, titulo: '' });
  let foto = null;
  try { foto = await nasFotos(sessao, alvo, linha, trabalhando); } catch { /* sem Git na máquina, ou projeto grande demais: sobra o que as conversas gravaram */ }
  if (foto?.turno) return { ...r, ...daqui(foto.turno), git: await git };
  if (foto?.fora) return { ...r, como: 'fora', depois: foto.fora.pedido, git: await git };
  // Daqui para trás, o que as conversas gravaram. As marcas do cofre estão lá no lugar dos valores: o arquivo é comparado do mesmo jeito.
  const conteudo = foto?.conteudo ?? bruto.toString('utf8');
  const escondido = cofre.esconde(conteudo);
  const comparavel = linhas(escondido).length === linhas(conteudo).length ? escondido : conteudo;
  const primeiro = foto && sessao.turnos[0];
  const edicoes = [];
  const titulos = new Map();
  const junta = (id, ate) => {
    const c = edicoesDe(id, ate);
    titulos.set(id, c.titulo);
    for (const e of c.edicoes.reverse()) edicoes.push(e); // da mais nova para a mais velha
  };
  junta(sessao.id, primeiro ? { itens: primeiro.historico.slice(0, primeiro.tamanho), vezes: primeiro.registro?.vezes ?? 0 } : { itens: sessao.historico, vezes: sessao.registro?.vezes ?? 0 });
  let nomes = [];
  try { nomes = fs.readdirSync(SESSOES).filter((f) => f.endsWith('.jsonl') && !f.includes('.agente-') && f !== `${sessao.id}.jsonl`); } catch { /* nenhuma ainda */ }
  // ponytail: a ordem entre conversas é a de quando cada uma foi usada por último; duas abertas ao mesmo tempo se misturam.
  const idade = (f) => fs.statSync(path.join(SESSOES, f), { throwIfNoEntry: false })?.mtimeMs ?? 0;
  for (const [f] of nomes.map((x) => [x, idade(x)]).sort((a, b) => b[1] - a[1])) {
    await respira();
    sinal?.throwIfAborted();
    try { if (JSON.parse(primeiraLinha(path.join(SESSOES, f))).cwd === process.cwd()) junta(f.slice(0, -6)); } catch { /* conversa estragada: as outras ainda servem */ }
  }
  const achado = procura(edicoes, foto?.arquivo ?? alvo, comparavel, (foto?.linha ?? linha) - 1);
  return { ...r, ...achado, titulo: titulos.get(achado.edicao?.id), titulos, conversas: titulos.size, git: await git };
}

// ---------- o que a pessoa lê ----------

const curto = (t, max = 400) => { const s = limpa(semCabecalho(t ?? '')).replace(/\s+/g, ' ').trim(); return s.length > max ? `${s.slice(0, max)}…` : s; };
export const quando = (id) => id.slice(0, 16).replace(/T(\d\d)-(\d\d)/, ' $1:$2');

/** A resposta em linhas. `atual` é a conversa aberta. */
export function escreve(r, atual) {
  const ondeFoi = (e) => (e.id === atual ? tr`nesta conversa` : tr`na conversa de ${quando(e.id)} (UTC), id ${e.id}`);
  const quem = (e) => (e.agente ? tr`, pelo agente ${curto(e.agente, 40)}` : '');
  const pedido = (e) => (e.pedido ? `«${curto(e.pedido)}»` : tr`(o pedido exato não ficou gravado)`);
  const partes = [`${r.arquivo}:${r.linha}  ${curto(r.texto, 160)}`, ''];
  if (r.edicao) partes.push(`${tr`Escrita ou mudada pela última vez ${ondeFoi(r.edicao)}${quem(r.edicao)}, no pedido:`}\n${pedido(r.edicao)}`);
  if (r.como === 'medido') partes.push(tr`Medido no disco, antes e depois do pedido.`);
  if (r.como === 'lugar') partes.push(tr`O que a edição escreveu está no arquivo, neste lugar.`);
  if (r.como === 'texto') partes.push(tr`A edição escreveu uma linha igual a esta, que só aparece uma vez no arquivo. O que está em volta mudou depois.`);
  if (r.como === 'inteiro') partes.push(tr`Esse pedido escreveu o arquivo inteiro por cima do que havia: a linha pode ser mais antiga.`);
  if (r.como === 'fora') partes.push(`${tr`Mudou fora dos pedidos: foi você, um programa seu ou outro agente, depois do pedido:`}\n«${curto(r.depois)}»`);
  if (r.como === 'duvida') partes.push(`${tr`Não dá para ter certeza: esta linha se repete no arquivo. Quem escreveu uma igual:`}\n${r.candidatas.slice(0, 5).map((e) => `- ${ondeFoi(e)}${quem(e)}: ${pedido(e)}`).join('\n')}`);
  if (r.como === 'nada') partes.push(tr`Não dá para saber por aqui: nenhuma edição gravada nas ${r.conversas} conversas deste projeto escreveu esta linha. Ela pode ser anterior ao NewCodex, sua, ou de um comando de uma conversa já fechada.`);
  const opacas = r.como === 'medido' ? [] : [...new Map((r.opacas ?? []).map((e) => [`${e.id}\0${e.pedido}`, e])).values()].slice(0, 3);
  if (opacas.length) partes.push(`${tr`Um programa do agente também mexeu neste arquivo, e as linhas não ficaram gravadas:`}\n${opacas.map((e) => `- ${ondeFoi(e)}: ${pedido(e)}`).join('\n')}`);
  if (r.edicao && r.edicao.id !== atual) partes.push(tr`Para continuar aquela conversa: /resume, e escolha ${quando(r.edicao.id)} ${curto(r.titulo, 60)}`);
  if (r.git?.solta) partes.push(tr`Git: a linha ainda não está em nenhum commit.`);
  else if (r.git) partes.push(tr`Git: commit ${r.git.commit}, de ${curto(r.git.autor, 60)} em ${new Date(r.git.quando).toLocaleDateString(local())}: ${curto(r.git.resumo, 120)}`);
  return partes.join('\n');
}
