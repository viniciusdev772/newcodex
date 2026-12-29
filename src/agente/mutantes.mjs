// O teste dos testes: muda uma coisa por vez no código que o último pedido escreveu, sempre em cópias temporárias, e vê se a conferência da
// pessoa percebe. A mudança que passa despercebida é um fato: nenhum teste depende daquela linha estar certa.
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { citaProjeto, naCopia } from '../ferramentas/antes.mjs';
import { tr } from '../idioma.mjs';
import { MAXIMO, linguaDe, prepara, trechos } from '../sintaxe.mjs';
import { separa } from './comentarios.mjs';
import { ehCodigo, ehTeste } from './prova.mjs';
import { mede } from './regressao.mjs';

export const QUANTOS = 40;
const TEMPO = 600; // segundos no total
const ARQUIVOS = 60;

const TROCA = { '===': '!==', '!==': '===', '==': '!=', '!=': '==', '~=': '==', '<=': '<', '>=': '>', '<': '<=', '>': '>=', '&&': '||', '||': '&&', '+': '-', '-': '+', '*': '/', '/': '*', '%': '*', '+=': '-=', '-=': '+=' };
const PALAVRA = { and: 'or', or: 'and', true: 'false', false: 'true', True: 'False', False: 'True' };
const NADA = { JavaScript: 'undefined', TypeScript: 'undefined', Python: 'None', Java: 'null', 'C#': 'null', PHP: 'null' }; // o que um return passa a devolver
const PONTEIRO = new Set(['C', 'C++', 'C#', 'Go']); // nelas, "a * b" pode ser uma declaração
const FORA = new Set(['Bash', 'PowerShell', 'DOS .bat']); // um script com a condição trocada apaga ou envia de verdade

const desce = (estado, classes) => {
  if (classes === 'hljs-subst' || /^language-(javascript|typescript)$/.test(classes)) return 'codigo';
  if (/^hljs-(comment|doctag)/.test(classes)) return 'comentario';
  if (/^(hljs-(string|regexp|meta|char|tag)|language-)/.test(classes)) return 'texto';
  if (estado !== 'codigo') return estado;
  return { 'hljs-keyword': 'palavra', 'hljs-literal': 'literal' }[classes] ?? 'codigo';
};
/** Abre menos fecha, com os índices do código de verdade. null: fechou o que não abriu. */
const saldo = (codigo, estados, pares = '()[]') => {
  let n = 0;
  for (let i = 0; i < codigo.length; i++) {
    const k = estados[i] === 'codigo' ? pares.indexOf(codigo[i]) : -1;
    if (k >= 0) n += k % 2 ? -1 : 1;
    if (n < 0) return null;
  }
  return n;
};

/**
 * As mudanças possíveis nas linhas pedidas (Set de índices): [{ linha, ini, fim, de, para }], com `linha` a partir de 1. Cada linguagem é lida
 * pela gramática dela: nada dentro de texto, comentário ou expressão regular é tocado.
 */
// ponytail: `a<b` sem espaço em volta fica de fora, porque se confunde com um tipo genérico; e apagar um comando só vale onde ele termina
// em ";" na mesma linha, ou em Python. Em linguagem compilada, mudança que não compila conta como percebida.
export function mutacoes(codigo, lingua, linhas) {
  const nome = lingua && prepara()?.getLanguage(lingua)?.name;
  if (!nome || FORA.has(nome)) return [];
  const marcada = nome === 'HTML, XML'; // .vue, .svelte: só o que está em <script>
  const partes = trechos(codigo, lingua, marcada ? 'texto' : 'codigo', desce);
  if (partes?.map((l) => l.map(([t]) => t).join('')).join('\n') !== codigo) return [];
  const saida = [];
  let [fundo, anterior] = [0, ''];
  partes.forEach((trecho, n) => {
    const linha = trecho.map(([t]) => t).join('');
    const estados = trecho.flatMap(([t, e]) => Array(t.length).fill(e));
    const semNota = [...Array(linha.length).keys()].map((i) => (estados[i] === 'comentario' ? ' ' : linha[i])).join('');
    const limpa = semNota.trim();
    const dentro = fundo;
    for (let i = 0; i < linha.length; i++) if (estados[i] === 'codigo') fundo += '(['.includes(linha[i]) ? 1 : ')]'.includes(linha[i]) ? -1 : 0;
    const antes = anterior;
    if (limpa) anterior = limpa;
    if (!limpa || !linhas.has(n)) return;
    const poe = (ini, fim, para) => saida.push({ linha: n + 1, ini, fim, de: linha.slice(ini, fim), para });

    for (const m of linha.matchAll(/[<>=!&|+\-*/%^~?:]+/g)) {
      const [op, i, f] = [m[0], m.index, m.index + m[0].length];
      if (!Object.hasOwn(TROCA, op) || estados[i] !== 'codigo' || (op === '*' && (PONTEIRO.has(nome) || /\b(import|export)\s*$/.test(linha.slice(0, i))))) continue;
      if (op.length === 1 && !(/\s/.test(linha[i - 1] ?? ' ') && /\s/.test(linha[f] ?? ' ') && linha.slice(0, i).trim())) continue;
      poe(i, f, TROCA[op]);
    }
    for (const m of linha.matchAll(/\w+/g)) {
      const e = estados[m.index];
      if (Object.hasOwn(PALAVRA, m[0]) && e === (/^(and|or)$/.test(m[0]) ? 'palavra' : 'literal')) poe(m.index, m.index + m[0].length, PALAVRA[m[0]]);
      if (m[0] !== 'return' || e !== 'palavra') continue;
      const nada = marcada ? 'undefined' : NADA[nome];
      const ini = m.index + 6;
      let fim = -1;
      if (nome === 'Python') fim = semNota.trimEnd().length;
      else for (let i = ini, f = 0; i < linha.length && fim < 0; i++) if (estados[i] === 'codigo') { if ('([{'.includes(linha[i])) f++; else if (')]}'.includes(linha[i])) f--; else if (linha[i] === ';' && !f) fim = i; }
      const valor = fim > ini ? semNota.slice(ini, fim).trim() : '';
      if (!nada || !valor || valor.endsWith('\\') || saldo(linha.slice(ini, fim), estados.slice(ini, fim), '()[]{}') !== 0 || /^(true|false|null|undefined|none)$/i.test(valor)) continue;
      const de = semNota.indexOf(valor, ini);
      poe(de, de + valor.length, nada);
    }

    // Apagar um comando inteiro.
    const ini = semNota.length - semNota.trimStart().length;
    const [primeira] = limpa.match(/^[A-Za-z_$][\w$]*/) ?? [''];
    const acao = ['throw', 'raise', 'await', 'delete', 'del'].includes(primeira);
    if (!primeira || primeira === 'super' || !['codigo', ...(acao ? ['palavra'] : [])].includes(estados[ini]) || dentro || saldo(linha, estados, '()[]{}') !== 0) return;
    if (nome === 'Python') {
      if (/[:,\\]$/.test(limpa) || antes.endsWith('\\') || /^\w+\s*(:|(,\s*\w+\s*)*=(?!=))/.test(limpa)) return;
      poe(ini, ini + limpa.length, 'pass');
    } else if (limpa.endsWith(';') && (!antes || /([;{}):]|\belse)$/.test(antes)) && (acao || !/^[\w$.:<>[\],?]+[\s*&]+[A-Za-z_$]/.test(limpa))) poe(ini, ini + limpa.length, ';');
  });
  return saida;
}

export const aplica = (codigo, { linha, ini, fim, para }) => {
  const linhas = codigo.split('\n');
  linhas[linha - 1] = linhas[linha - 1].slice(0, ini) + para + linhas[linha - 1].slice(fim);
  return linhas.join('\n');
};

/** No máximo `n`, espalhados: primeiro um de cada linha, e nunca só os do primeiro arquivo. */
export function amostra(todos, n) {
  const vez = new Map();
  const ordem = todos.map((m, i) => { const k = `${m.path}\0${m.linha}`; const v = vez.get(k) ?? 0; vez.set(k, v + 1); return { m, i, v }; }).sort((a, b) => a.v - b.v || a.i - b.i);
  if (ordem.length <= n) return ordem.map((x) => x.m);
  const primeiras = ordem.filter((x) => !x.v);
  if (primeiras.length < n) return ordem.slice(0, n).map((x) => x.m);
  return Array.from({ length: n }, (_, i) => primeiras[Math.floor((i * primeiras.length) / n)].m);
}

/** O último pedido que mudou código que não é teste: { turno, agora, todos } com as mudanças possíveis nele, ou null. `aoPular(path)`: um que seria, mas é de uma pasta acrescentada. */
export async function alvos({ fotos, turnos }, aoPular = () => {}) {
  const agora = await fotos.tira();
  const pulados = new Set();
  for (const turno of turnos.toReversed()) {
    if (!turno.antes || !turno.depois || turno.antes === turno.depois) continue;
    const dele = new Set((await fotos.mudancas(turno.antes, turno.depois)).map((m) => m.path));
    // Comparado com o de agora, que é o que os testes de agora conferem. Uma linha que você mudou depois no mesmo arquivo entra junto. As pastas acrescentadas ficam de fora: a cópia só tem o projeto.
    const codigo = (await fotos.mudancas(turno.antes, agora)).filter((m) => !['D', 'T'].includes(m.tipo) && dele.has(m.path) && ehCodigo(m.path) && !ehTeste(m.path));
    const mudou = codigo.filter((m) => !fotos.externo?.(m.path));
    for (const m of codigo) if (!mudou.includes(m) && !pulados.has(m.path)) { pulados.add(m.path); aoPular(m.path); }
    if (!mudou.length) continue;
    const pesos = await fotos.tamanhos(agora, mudou.slice(0, ARQUIVOS).map((m) => m.path));
    const lidos = mudou.slice(0, ARQUIVOS).filter((m) => (pesos.get(m.path) ?? Infinity) <= MAXIMO).map((m) => m.path);
    if (!lidos.length) return { turno, agora, todos: [] };
    const partes = separa(await fotos.inteiros(turno.antes, agora, lidos));
    const todos = [];
    for (const [i, p] of (partes.length === lidos.length ? lidos : []).entries()) {
      todos.push(...mutacoes(partes[i].linhas.join('\n'), linguaDe(p), new Set(partes[i].novas)).map((m) => ({ path: p, ...m })));
      await new Promise((r) => { setImmediate(r); }); // a tela continua respondendo
    }
    return { turno, agora, todos };
  }
  return null;
}

/**
 * Aplica as mudanças uma a uma em cópias e roda `comando` em cada. `r` vai sendo preenchido, para quem interromper ver o que já saiu:
 * { feitos, pegos, tempo, vivos }. Várias cópias ao mesmo tempo só se o comando passar em todas elas juntas, sem mudança nenhuma: é assim que
 * se sabe que uma não atrapalha a outra. Lança se ele não passa na cópia sem mudança.
 */
export async function testa(comando, lista, { fotos, foto, sinal, ui, total = TEMPO, copias = Math.max(1, Math.min(4, Math.floor(os.availableParallelism() / 2))), aoAndar, r = {} }) {
  if (citaProjeto(comando, fotos)) throw new Error(tr`${comando} cita a pasta do projeto pelo caminho inteiro, e aqui ele roda numa cópia: escreva-o a partir da pasta atual`);
  Object.assign(r, { feitos: 0, pegos: 0, tempo: 0, vivos: [], copias: 0 });
  const fim = Date.now() + total * 1000;
  const resta = () => Math.floor((fim - Date.now()) / 1000);
  copias = Math.max(1, Math.min(copias, lista.length));
  const pastas = [];
  const comCopias = (n, fn) => (n ? naCopia(fotos, foto, async (c) => { pastas.push(c); return comCopias(n - 1, fn); }, { ui }) : fn());
  await comCopias(copias, async () => {
    const limpo = (p) => mede(comando, { limite: Math.max(1, resta()), sinal, pasta: p.cwd });
    let base = await Promise.all(pastas.map(limpo));
    if (copias > 1 && base.some((b) => b.codigo !== 0)) base = [await limpo(pastas[0])];
    if (base[0].codigo !== 0) throw new Error(base[0].codigo === null ? tr`${comando} não terminou no tempo limite, mesmo sem mudança nenhuma` : tr`${comando} já falha numa cópia do código sem mudança nenhuma (código ${base[0].codigo}); sem ele passar, não há o que medir`);
    r.copias = base.length;
    const limite = Math.ceil((Math.max(...base.map((b) => b.ms)) * 3) / 1000) + 10; // um laço que não acaba também é percebido
    const fila = [...lista];
    let relogio = Math.floor(Date.now() / 1000);
    // Make, Python e outros decidem o que refazer pela data em segundos: cada gravação tem a sua, senão um teste rodaria o código da mudança anterior.
    const grava = (arq, texto) => { fs.writeFileSync(arq, texto); relogio = Math.max(relogio + 1, Math.floor(Date.now() / 1000)); fs.utimesSync(arq, relogio, relogio); };
    // Parar uma apaga as pastas: antes, todas têm de ter terminado.
    const turmas = await Promise.allSettled(pastas.slice(0, base.length).map(async ({ pasta }, i) => {
      for (let m; resta() >= 1 && !sinal?.aborted && (m = fila.shift());) {
        const arq = path.join(pasta, m.path);
        const original = fs.readFileSync(arq);
        let x;
        try {
          grava(arq, aplica(original.toString('utf8'), m));
          x = await mede(comando, { limite: Math.min(limite, resta()), sinal, pasta: pastas[i].cwd });
        } finally { grava(arq, original); }
        if (x.codigo === null && resta() < 1) break; // foi o nosso tempo que acabou, e não o dele
        r.feitos++;
        if (x.codigo === 0) r.vivos.push(m);
        else if (x.codigo === null) r.tempo++;
        else r.pegos++;
        aoAndar?.(r.feitos, lista.length);
      }
    }));
    r.vivos.sort((a, b) => lista.indexOf(a) - lista.indexOf(b));
    sinal?.throwIfAborted();
    const erro = turmas.find((t) => t.status === 'rejected');
    if (erro) throw erro.reason;
  });
  return r;
}

const curto = (t) => { const l = t.replace(/\s+/g, ' ').trim(); return l.length > 80 ? `${l.slice(0, 79)}…` : l; };
const onde = (m) => `${m.path}:${m.linha}`;
const semNada = (m) => m.para === ';' || m.para === 'pass';

/** O que a pessoa lê. */
export function relatorio(comando, r, { achados, usados }) {
  const pegos = r.pegos + r.tempo;
  return [tr`${comando}: ${pegos} de ${r.feitos} mudanças percebidas, ${r.vivos.length} passaram despercebidas`,
    ...(r.tempo ? [tr`${r.tempo} das percebidas foram por não terminar no tempo`] : []),
    ...(r.feitos < achados ? [tr`${achados - r.feitos} de ${achados} mudanças possíveis não foram testadas${r.feitos < usados ? tr`: acabou o tempo ou você interrompeu` : tr`: testei uma amostra`}`] : []),
    ...r.vivos.map((m) => (semNada(m) ? tr`${onde(m)}  sem \`${curto(m.de)}\`` : tr`${onde(m)}  \`${curto(m.de)}\` virou \`${curto(m.para)}\``))].join('\n');
}

/** O pedido ao agente, com fatos: onde, o que mudou e que o comando passou assim mesmo. */
export const pedidoDe = (comando, vivos) => `Each change below was made alone, in a temporary copy of the project, and ${JSON.stringify(comando)} still exited with code 0. So no test noticed it. Line numbers are from the current code, which was not changed.
${vivos.map((m) => `- ${onde(m)}, column ${m.ini + 1}: ${semNada(m) ? `${JSON.stringify(m.de.trim())} was removed` : `${JSON.stringify(m.de)} became ${JSON.stringify(m.para)}`}`).join('\n')}

Add the tests that would catch these, in the style of the project's tests, asserting the behavior that is right. Several may need only one test. Do not change the code under test to make this easier. If a change cannot alter any behavior someone could observe, no test can catch it: leave it and say so. If a line turns out to be wrong as it is, tell me instead of writing a test that locks the mistake in. Run the tests at the end.`;
