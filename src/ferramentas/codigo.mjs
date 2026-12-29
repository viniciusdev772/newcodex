// O que o modelo pergunta ao servidor de linguagem: onde um símbolo é definido e usado, o tipo dele, os erros de um arquivo, e renomear.
// Ele diz arquivo, linha e nome; a coluna quem acha é o harness. A resposta sai como a de uma busca: caminho:linha e o texto da linha.
import fs from 'node:fs';
import path from 'node:path';
import { tr } from '../idioma.mjs';
import { ehErro, mostraErro, relativo, umaLinha } from '../lsp/lsp.mjs';
import { aplicaEdicoes, caminhoDe, chaveDe, colunasDe, linhaEm, linhasDe } from '../lsp/protocolo.mjs';
import { leArquivo } from '../lsp/servidor.mjs';
import { cofre } from './cofre.mjs';
import { dentro, ignoradas, limpa } from './ferramentas.mjs';
import { raizDoCaminho } from './pastas.mjs';

const LINHAS = 100; // lugares que o modelo vê
const TEXTO = 160; // caracteres de cada linha
const DETALHE = 3000; // de um tipo com a documentação
const NOMES = ['', 'file', 'module', 'namespace', 'package', 'class', 'method', 'property', 'field', 'constructor', 'enum', 'interface', 'function', 'variable', 'constant', 'string', 'number', 'boolean', 'array', 'object', 'key', 'null', 'enum member', 'struct', 'event', 'operator', 'type parameter'];
const POR_DENTRO = [6, 9, 12]; // método, construtor e função: o que há dentro deles são variáveis locais
const ACOES = {
  definition: ['textDocument/definition', 'definitionProvider'],
  references: ['textDocument/references', 'referencesProvider'],
  implementations: ['textDocument/implementation', 'implementationProvider'],
  hover: ['textDocument/hover', 'hoverProvider'],
};

/** Acha o símbolo pelo texto exato. Devolve { line, character } e uma nota quando havia mais de um lugar. */
export function acha(texto, { path: arquivo, line, symbol, occurrence }, exigeUm = false) {
  const inicios = linhasDe(texto);
  if (line === undefined) {
    for (let n = 0; n < inicios.length; n++) if (colunasDe(linhaEm(texto, inicios, n), symbol).length) { line = n + 1; break; }
    if (line === undefined) throw new Error(`"${symbol}" does not appear in ${arquivo}`);
  }
  const colunas = colunasDe(linhaEm(texto, inicios, line - 1), symbol);
  if (!colunas.length) {
    const onde = [];
    for (let n = 0; n < inicios.length && onde.length < 10; n++) if (colunasDe(linhaEm(texto, inicios, n), symbol).length) onde.push(n + 1);
    throw new Error(`"${symbol}" is not on line ${line} of ${arquivo}${onde.length ? `. It is on ${onde.length === 1 ? 'line' : 'lines'} ${onde.join(', ')}${onde.length === 10 ? '...' : ''}` : ', nor anywhere in the file'}`);
  }
  if (occurrence === undefined && colunas.length > 1 && exigeUm) throw new Error(`"${symbol}" appears ${colunas.length} times on line ${line}; say which one with occurrence (1 to ${colunas.length})`);
  const qual = occurrence ?? 1;
  if (qual < 1 || qual > colunas.length) throw new Error(`"${symbol}" appears ${colunas.length} time(s) on line ${line}`);
  return { line: line - 1, character: colunas[qual - 1], nota: occurrence === undefined && colunas.length > 1 ? `[${symbol} appears ${colunas.length} times on line ${line}; this is about the first. Use occurrence for another]` : '' };
}

/** Lê cada arquivo uma vez. Fora do projeto, só o lugar aparece: ler o conteúdo exige a permissão de sempre, com read_file. */
function leitorDeLinhas() {
  const lidos = new Map();
  return (caminho, n) => {
    if (!dentro(caminho)) return '';
    if (!lidos.has(caminho)) { let t = null; try { t = leArquivo(caminho); } catch { /* binário ou enorme */ } lidos.set(caminho, t === null ? null : { t, i: linhasDe(t) }); }
    const f = lidos.get(caminho);
    return f ? umaLinha(linhaEm(f.t, f.i, n), TEXTO) : '';
  };
}

/** Lugares em ordem de arquivo e linha, um por linha do código. */
export function mostraLugares(bruto) {
  const linhaDe = leitorDeLinhas();
  const lugares = new Map();
  let fora = 0;
  for (const l of [bruto ?? []].flat()) {
    const caminho = caminhoDe(l.targetUri ?? l.uri);
    const alcance = l.targetSelectionRange ?? l.targetRange ?? l.range;
    if (!caminho || !alcance) { fora++; continue; }
    const n = alcance.start.line;
    lugares.set(`${chaveDe(caminho)}\0${n}`, { caminho, n, ate: l.targetRange?.end.line ?? n });
  }
  const lista = [...lugares.values()].sort((a, b) => (a.caminho < b.caminho ? -1 : a.caminho > b.caminho ? 1 : a.n - b.n));
  const saida = lista.slice(0, LINHAS).map(({ caminho, n, ate }) => { const t = linhaDe(caminho, n); return `${relativo(caminho)}:${n + 1}${ate > n ? `-${ate + 1}` : ''}${t && `: ${t}`}`; });
  if (lista.length > LINHAS) {
    const resto = Object.entries(Object.groupBy(lista.slice(LINHAS), (x) => relativo(x.caminho)));
    saida.push(`[${lista.length - LINHAS} more lines: ${resto.slice(0, 20).map(([p, v]) => `${p} (${v.length})`).join(', ')}${resto.length > 20 ? `, and ${resto.length - 20} more files` : ''}]`);
  }
  if (fora) saida.push(`[${fora} in places that are not files, such as compiled libraries]`);
  return { texto: saida.join('\n'), linhas: lista.length, arquivos: new Set(lista.map((l) => l.caminho)).size };
}

function mostraTipo(r) {
  const partes = [r?.contents ?? []].flat().map((c) => (typeof c === 'string' ? c : c.value ?? '')).filter((t) => t.trim());
  const t = limpa(cofre.esconde(partes.join('\n\n'))).trim();
  return t.length > DETALHE ? `${t.slice(0, DETALHE)}\n[cut]` : t;
}

/** O esqueleto de um arquivo: classes, funções e o que há nelas, sem as variáveis locais. */
export function esqueleto(simbolos) {
  const saida = [];
  const anda = (lista, nivel) => {
    for (const s of [...lista].sort((a, b) => (a.range ?? a.location.range).start.line - (b.range ?? b.location.range).start.line)) {
      const { start, end } = s.range ?? s.location.range;
      saida.push(`${'  '.repeat(nivel)}${start.line + 1}${end.line > start.line ? `-${end.line + 1}` : ''} ${NOMES[s.kind] ?? 'symbol'} ${umaLinha(s.name, 100)}`);
      if (nivel < 3 && !POR_DENTRO.includes(s.kind)) anda(s.children ?? [], nivel + 1);
    }
  };
  anda(simbolos, 0);
  return saida.slice(0, 2 * LINHAS).join('\n') + (saida.length > 2 * LINHAS ? `\n[${saida.length - 2 * LINHAS} more]` : '');
}

function mostraAchados(simbolos, nome) {
  const lista = simbolos.map((s) => ({ s, caminho: caminhoDe(s.location?.uri) })).filter((x) => x.caminho)
    .sort((a, b) => (b.s.name === nome) - (a.s.name === nome) || dentro(b.caminho) - dentro(a.caminho) || (a.caminho < b.caminho ? -1 : a.caminho > b.caminho ? 1 : (a.s.location.range?.start.line ?? 0) - (b.s.location.range?.start.line ?? 0)));
  const maximo = LINHAS / 2;
  return lista.slice(0, maximo).map(({ s, caminho }) => `${relativo(caminho)}${s.location.range ? `:${s.location.range.start.line + 1}` : ''} ${NOMES[s.kind] ?? 'symbol'} ${umaLinha(s.name, 100)}${s.containerName ? ` (in ${umaLinha(s.containerName, 60)})` : ''}`).join('\n')
    + (lista.length > maximo ? `\n[${lista.length - maximo} more; use a more specific name]` : '');
}

const exige = (a, ...campos) => { for (const c of campos) if (a[c] === undefined || a[c] === '') throw new Error(`action "${a.action}" needs ${c}`); };
const PARCIAL = '\n[the language server was still reading the project: this can be incomplete]';

async function pergunta(a, { sessao, sinal, ui, chamada }) {
  const { lsp } = sessao;
  if (![...Object.keys(ACOES), 'symbols', 'diagnostics'].includes(a.action)) throw new Error(`unknown action "${a.action}"`);
  if (a.action === 'diagnostics') return erros(a, { sessao, sinal });
  if (a.action === 'symbols' && !a.path) {
    exige(a, 'symbol');
    const s = lsp.vivos.filter((v) => v.ligado && v.tem('workspaceSymbolProvider'));
    if (!s.length) throw new Error('no language server is running yet: give path, any file of the language, to say which one to use');
    await lsp.acompanha();
    const todos = await Promise.all(s.map((v) => v.pede('workspace/symbol', { query: a.symbol }, { sinal }).catch((e) => { sinal.throwIfAborted(); if (s.length === 1) throw e; return []; })));
    return mostraAchados(todos.flatMap((x) => x ?? []), a.symbol) || `No symbol matches "${a.symbol}".`;
  }
  exige(a, 'path');
  if (a.action !== 'symbols') exige(a, 'symbol');
  const andamento = setTimeout(() => ui?.andamento?.(chamada, tr`o servidor de linguagem está lendo o projeto`), 2000);
  try {
    const { s, doc, calmo } = await abre(lsp, a.path, sinal);
    const fim = calmo ? '' : PARCIAL;
    const naoFaz = () => new Error(`this language server (${path.basename(s.achado.programa)}) does not support ${a.action}`);
    if (a.action === 'symbols') {
      if (a.symbol) {
        if (!s.tem('workspaceSymbolProvider')) throw naoFaz();
        return (mostraAchados(await s.pede('workspace/symbol', { query: a.symbol }, { sinal }) ?? [], a.symbol) || `No symbol matches "${a.symbol}".`) + fim;
      }
      if (!s.tem('documentSymbolProvider')) throw naoFaz();
      return (esqueleto(await s.pede('textDocument/documentSymbol', { textDocument: { uri: doc.uri } }, { sinal }) ?? []) || 'No symbols.') + fim;
    }
    const [metodo, capacidade] = ACOES[a.action];
    if (!s.tem(capacidade)) throw naoFaz();
    const { nota, ...position } = acha(doc.texto, a);
    const r = await s.pede(metodo, { textDocument: { uri: doc.uri }, position, ...(a.action === 'references' && { context: { includeDeclaration: true } }) }, { sinal, prazo: 60_000 });
    const pe = `${nota && `\n${nota}`}${fim}`;
    const nada = `The language server returned no ${a.action} for ${a.symbol} at ${a.path}:${position.line + 1}. That alone does not prove there are none.`;
    if (a.action === 'hover') return (mostraTipo(r) || nada) + pe;
    const { texto, linhas, arquivos } = mostraLugares(r);
    return (texto ? `${a.action === 'references' ? `${linhas} ${linhas === 1 ? 'line' : 'lines'} in ${arquivos} ${arquivos === 1 ? 'file' : 'files'}, the declaration included:\n` : ''}${texto}` : nada) + pe;
  } finally { clearTimeout(andamento); }
}

/** O servidor do arquivo, ligado, com o disco de agora e o arquivo aberto. */
async function abre(lsp, arquivo, sinal) {
  if (!fs.existsSync(arquivo)) throw new Error(`${arquivo} does not exist`);
  const ligando = lsp.pega(arquivo);
  const s = await Promise.race([ligando, new Promise((_, nao) => { if (sinal?.aborted) nao(sinal.reason); sinal?.addEventListener('abort', () => nao(sinal.reason), { once: true }); })]);
  await lsp.acompanha();
  const doc = s.poeEmDia(arquivo);
  if (!doc) throw new Error(`${arquivo} is not a file`);
  return { s, doc, calmo: await s.calmo(sinal) };
}

const ORDEM = ['error', 'warning'];
/** Erros e avisos de um arquivo, ou, sem dizer qual, dos que esta conversa editou. */
async function erros({ path: arquivo }, { sessao, sinal }) {
  const { lsp } = sessao;
  const alvos = arquivo ? [arquivo] : lsp.editadosDe(sessao).filter((p) => fs.existsSync(p) && lsp.rodando(p)).slice(-30);
  if (!alvos.length) throw new Error('you have not edited a file since a language server started: give path');
  const [achados, mudos] = [[], []];
  for (const p of alvos) {
    const { s, doc } = await abre(lsp, p, sinal);
    const lista = await s.consulta(doc);
    sinal?.throwIfAborted();
    if (!lista) { mudos.push(relativo(path.resolve(p))); continue; }
    for (const d of lista) if ((d.severity ?? 1) <= 2) achados.push({ p: doc.caminho, d });
  }
  const n = achados.filter(({ d }) => ehErro(d)).length;
  achados.sort((a, b) => (a.d.severity ?? 1) - (b.d.severity ?? 1));
  const linhas = achados.slice(0, LINHAS / 2).map(({ p, d }) => `${ORDEM[(d.severity ?? 1) - 1]} ${mostraErro(p, d)}`);
  if (achados.length > linhas.length) linhas.push(`[${achados.length - linhas.length} more]`);
  if (mudos.length) linhas.push(`[the server said nothing about ${mudos.join(', ')}; it may still be busy, or have nothing to report]`);
  const onde = arquivo ? relativo(path.resolve(arquivo)) : `the ${alvos.length} ${alvos.length === 1 ? 'file' : 'files'} you edited`;
  return mudos.length === alvos.length ? linhas.join('\n') : `${n} ${n === 1 ? 'error' : 'errors'} and ${achados.length - n} ${achados.length - n === 1 ? 'warning' : 'warnings'} in ${onde}.${linhas.length ? `\n${linhas.join('\n')}` : ''}`;
}

// ---------- renomear ----------

/**
 * Pergunta ao servidor o que mudaria, antes de a permissão ser pedida: a pessoa aprova a edição inteira, e a conferência de quem pode mexer
 * em cada arquivo vê todos. Não grava nada.
 */
async function calcula(a, { sessao, sinal }) {
  if (!a.new_name.trim()) throw new Error('new_name is empty');
  if (!dentro(a.path)) throw new Error(`${a.path} is outside the project`); // antes de tocar nele: a permissão ainda não foi pedida
  const { s, doc, calmo } = await abre(sessao.lsp, a.path, sinal);
  if (!s.tem('renameProvider')) throw new Error(`this language server (${path.basename(s.achado.programa)}) does not support rename`);
  if (!calmo) throw new Error('the language server is still reading the project, so a rename could miss places. Try again later.');
  const { nota, ...position } = acha(doc.texto, a, true);
  const r = await s.pede('textDocument/rename', { textDocument: { uri: doc.uri }, position, newName: a.new_name }, { sinal, prazo: 60_000 });
  const porArquivo = new Map();
  for (const m of r?.documentChanges ?? Object.entries(r?.changes ?? {}).map(([uri, edits]) => ({ textDocument: { uri }, edits }))) {
    if (m.kind) throw new Error('the server also wants to create, move or delete files, which is not supported. Nothing was changed.');
    const caminho = caminhoDe(m.textDocument.uri);
    if (!caminho) throw new Error(`the server wants to change ${m.textDocument.uri}, which is not a file. Nothing was changed.`);
    const chave = chaveDe(caminho);
    porArquivo.set(chave, { caminho, edits: [...porArquivo.get(chave)?.edits ?? [], ...m.edits] });
  }
  const geradas = new Set(ignoradas());
  const mudancas = [];
  for (const { caminho, edits } of porArquivo.values()) {
    if (!edits.length) continue;
    if (dentro(caminho) && path.relative(raizDoCaminho(caminho), caminho).split(path.sep).slice(0, -1).some((p) => geradas.has(p))) throw new Error(`this rename would change ${relativo(caminho)}, a dependency or generated file. Nothing was changed.`);
    const texto = leArquivo(caminho); // o servidor conta as posições sem a marca BOM, e ela volta na hora de gravar
    if (texto === null) throw new Error(`${relativo(caminho)} does not exist any more`);
    const depois = aplicaEdicoes(texto, edits);
    const [i, j] = [texto, depois].map(linhasDe);
    const linhas = [...new Set(edits.map((e) => e.range.start.line))].sort((x, y) => x - y);
    // `trechos` é o que a pessoa e os hooks veem; os textos inteiros não vão junto quando isto vira JSON.
    const trechos = i.length === j.length ? linhas.map((k) => ({ linha: k + 1, antes: cofre.esconde(linhaEm(texto, i, k)), depois: cofre.esconde(linhaEm(depois, j, k)) })) : [{ linha: linhas[0] + 1, antes: cofre.esconde(texto), depois: cofre.esconde(depois) }];
    mudancas.push(Object.defineProperty({ path: relativo(caminho), lugares: edits.length, trechos }, 'textos', { value: { antes: texto, depois } }));
  }
  if (!mudancas.length) throw new Error(`the language server found nothing to rename for ${a.symbol} at ${a.path}:${position.line + 1}`);
  return { ...a, mudancas: mudancas.sort((x, y) => (x.path < y.path ? -1 : 1)) };
}

/** Grava tudo ou nada: se um arquivo mudou enquanto a permissão era pedida, ou não deu para gravar, os outros ficam como estavam. */
function renomeia({ symbol, new_name, mudancas }, { sessao }) {
  const { vistos } = sessao;
  for (const m of mudancas) if (leArquivo(m.path) !== m.textos.antes) throw new Error(`${m.path} changed while the rename was being decided. Nothing was changed; try again.`);
  const feitos = [];
  try {
    for (const m of mudancas) {
      const bruto = fs.readFileSync(m.path);
      const emDia = vistos.tem(m.path) && !vistos.mudou(m.path); // o que o modelo nunca leu continua não lido
      const texto = bruto.subarray(0, 3).equals(Buffer.from([0xef, 0xbb, 0xbf])) ? `\uFEFF${m.textos.depois}` : m.textos.depois;
      feitos.push({ m, bruto });
      fs.writeFileSync(m.path, texto);
      if (emDia) vistos.viu(m.path, texto);
    }
  } catch (e) {
    for (const { m, bruto } of feitos) try { fs.writeFileSync(m.path, bruto); } catch { /* o mesmo defeito */ }
    throw new Error(`${e.message}. The files were put back as they were.`);
  }
  const n = mudancas.reduce((s, m) => s + m.lugares, 0);
  return `Renamed ${symbol} to ${new_name}: ${n} ${n === 1 ? 'place' : 'places'} in ${mudancas.length} ${mudancas.length === 1 ? 'file' : 'files'}.\n${mudancas.map((m) => `M ${m.path} (${m.lugares})`).join('\n')}`;
}

/** A edição como um patch, que a tela já sabe colorir. */
const comLetra = (letra, texto) => texto.split(/\r?\n/).map((l) => `${letra}${l}`).join('\n');
const comoPatch = (mudancas) => mudancas.map((m) => `*** Update File: ${m.path}\n${m.trechos.map((t) => `@@ ${t.linha}\n${comLetra('-', t.antes)}\n${comLetra('+', t.depois)}`).join('\n')}`).join('\n');

const VERBOS = () => ({ definition: tr`definição de`, references: tr`usos de`, implementations: tr`implementações de`, hover: tr`tipo de`, symbols: tr`símbolos de`, diagnostics: tr`erros de` });
const LOCAL = {
  line: { type: 'integer', description: 'Line where the symbol is written, 1-based' },
  symbol: { type: 'string', description: 'The name exactly as written there' },
  occurrence: { type: 'integer', description: 'Which one, when the name appears more than once on that line' },
};

export const FERRAMENTAS_CODIGO = {
  code: {
    executa: pergunta, le: true, caminhos: (a) => (a.path ? [a.path] : []),
    liga: (a, { lsp }) => (a.path ? lsp.liga(a.path) : null),
    mostra: (a) => tr`consultar ${VERBOS()[a.action] ?? a.action} ${[a.symbol, a.path && `${a.path}${a.line ? `:${a.line}` : ''}`].filter(Boolean).join(' · ') || tr`arquivos editados`}`,
    descricao: 'Ask the language server, which understands the code instead of matching text. definition, references, implementations and hover (type and docs) need path and symbol, plus line when the first mention in the file is not the one you mean. symbols: with path, the outline of that file; with symbol, finds it by name in the project (path = any file of the language). diagnostics: errors and warnings of path, or of the files you edited when there is no path. The first use starts the server and can be slow.',
    parametros: { action: { type: 'string', enum: [...Object.keys(ACOES), 'symbols', 'diagnostics'] }, path: { type: 'string' }, ...LOCAL },
    obrigatorios: ['action'],
  },
  rename_symbol: {
    executa: renomeia, edita: true, prepara: calcula, caminhos: (a) => a.mudancas?.map((m) => m.path) ?? [a.path],
    liga: (a, { lsp }) => lsp.liga(a.path),
    mostra: (a) => tr`renomear ${a.symbol} para ${a.new_name}${a.mudancas ? tr` (${a.mudancas.reduce((s, m) => s + m.lugares, 0)} lugares em ${a.mudancas.length} arquivos)` : ''}\n${a.mudancas ? comoPatch(a.mudancas) : ''}`,
    descricao: 'Rename a symbol everywhere it is used, through the language server. Mentions in strings, comments and other languages stay as they are.',
    parametros: { path: { type: 'string' }, ...LOCAL, new_name: { type: 'string' } },
    obrigatorios: ['path', 'line', 'symbol', 'new_name'],
  },
};
