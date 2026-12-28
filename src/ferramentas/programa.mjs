// run_program: o modelo escreve um programa que chama muitas ferramentas, e só o que ele imprime volta à conversa.
// O programa é código em que não se confia. Ele roda em outro processo e só conversa por linhas de JSON; aqui, cada pedido
// dele vira uma chamada comum, com as mesmas conferências de uma direta (isso é do agente.mjs).
import { spawn } from 'node:child_process';
import path from 'node:path';

const MAXIMO = 2000; // chamadas por programa; as esperas têm uma conta à parte, do mesmo tamanho
const JUNTAS = 8;
const OCIOSO = 30_000; // sem nenhuma chamada em andamento: laço infinito, ou espera por algo que nunca vem
const PRAZO = 288e5; // 8 h
const IMPRESSO = 5e6; // caracteres
export const GRANDE = 50e6; // caracteres: um pedido ou uma resposta maior que isto é defeito ou ataque
const FILA = 50e6; // caracteres de pedidos esperando a vez: daí em diante, não lê mais até a fila andar
const CANO = 16e6; // respostas que o programa ainda não leu: daí em diante, nenhuma chamada nova começa
const MENSAGENS = 400_000; // linhas; cada mensagem leva duas
const MEMORIA = 512; // MB

// ---------- dentro do outro processo ----------

/**
 * Roda no contexto do programa, antes dele. É a única parte que toca em `envia`, a função do hospedeiro: ela nunca sai daqui,
 * e o que ela lançar (pilha estourada, por exemplo) é trocado por um erro deste lado.
 */
const PRELUDIO = `(envia) => {
  'use strict';
  const { parse, stringify } = JSON;
  const texto = String;
  const abertas = Object.create(null);
  let [ultimo, faltam, acabou, falhas] = [0, 0, false, []];
  // Sem buffers, o teto de memória do processo vale para tudo que o programa cria.
  for (const k of Object.getOwnPropertyNames(globalThis)) if (/^(console|WebAssembly|FinalizationRegistry|Atomics|DataView|(Shared)?ArrayBuffer|.+Array)$/.test(k)) delete globalThis[k];
  // O Node chama esta função com os quadros da pilha, inclusive os do hospedeiro; e a procura em globalThis.Error.
  Object.defineProperty(Error, 'prepareStackTrace', { value: undefined, writable: false, configurable: false });
  Object.defineProperty(globalThis, 'Error', { value: Error, writable: false, configurable: false });

  const manda = (m) => { try { envia(stringify(m)); } catch { throw new Error('the program could not send this'); } };
  // MCP que responde JSON chega como dado: medido, o modelo esquecia o JSON.parse em metade dos programas. Como texto ele continua
  // sendo o original, então quem lembrar do JSON.parse também acerta.
  const dado = (v) => {
    if (typeof v !== 'string' || !/^\\s*[[{]/.test(v)) return v;
    try {
      const o = parse(v);
      Object.defineProperty(o, 'toString', { value: () => v });
      return Object.defineProperty(o, Symbol.toPrimitive, { value: () => v });
    } catch { return v; }
  };
  const pede = (m) => {
    const aqui = new Error(); // guarda a linha do programa que chamou
    return new Promise((ok, erro) => {
      const id = ++ultimo;
      manda({ id, ...m });
      abertas[id] = [ok, erro, aqui, /^mcp_/.test(m.ns ?? m.nome)];
      faltam++;
    });
  };
  const ferramenta = (ns, nome) => new Proxy(() => {}, {
    get: (_, k) => (typeof k === 'symbol' || k === 'then' ? undefined : ferramenta(nome, k)),
    apply: (_, __, [args]) => pede({ ns, nome, args: stringify(args ?? {}) ?? 'null' }),
  });
  globalThis.tools = ferramenta();
  globalThis.text = (...vs) => { manda({ texto: vs.map((v) => (typeof v === 'string' ? v : v instanceof Error ? texto(v) : stringify(v) ?? texto(v))).join(' ') }); };
  globalThis.sleep = (ms) => pede({ espera: Number(ms) || 0 });

  const descreve = (e) => {
    try {
      const linha = /program\\.js:(\\d+)/.exec(texto(e?.stack))?.[1];
      return stringify({ erro: typeof e === 'object' && e && e.message === undefined ? stringify(e) : texto(e), ...(linha && { linha: Number(linha) }) });
    } catch { return '{"erro":"unknown error"}'; }
  };
  const fim = (erro) => manda({ fim: true, ...(erro && parse(erro)) });
  return {
    descreve,
    fim,
    roda(f) { f().then(() => { acabou = true; }, (e) => fim(descreve(e))); },
    entrega(linha) {
      const { id, ok, v } = parse(linha);
      const p = abertas[id];
      if (!p) return;
      delete abertas[id];
      faltam--;
      if (ok) return void p[0](p[3] ? dado(v) : v);
      const e = p[2];
      const pilha = texto(e.stack).slice(5);
      Object.defineProperty(e, 'message', { value: v, writable: true, configurable: true });
      e.stack = 'Error: ' + v + pilha;
      falhas = [...falhas, id];
      p[1](e);
    },
    // Como no Node, o programa só acaba quando não há mais chamada aberta: um \`await\` esquecido não deixa trabalho pela metade.
    confere(solto) {
      if (acabou && !faltam) return fim(solto);
      const vistas = falhas;
      falhas = [];
      if (vistas.length) manda({ vistas });
    },
  };
}`;

/** O processo em si. Vai por -e: com --permission, ele não poderia nem ler o próprio arquivo. */
const CAIXA = `
import vm from 'node:vm';
import { registerHooks } from 'node:module';
import { writeSync } from 'node:fs';
const { stdin } = process;
const bytes = Buffer.from;
const sai = process.reallyExit.bind(process);
const soltas = new Map(); // rejeições que ninguém tratou
let interno;
process.on('unhandledRejection', (e, p) => { soltas.set(p, interno.descreve(e)); });
process.on('rejectionHandled', (p) => { soltas.delete(p); });
process.on('uncaughtException', () => sai(1)); // sem isto, o Node inspecionaria o erro chamando código do programa
registerHooks({ resolve() { throw new Error('no modules'); } });
for (const k of ['getBuiltinModule', 'binding', '_linkedBinding', 'dlopen', 'kill', '_kill', 'env', 'mainModule', 'reallyExit']) { try { delete process[k]; Object.defineProperty(process, k, { value: undefined }); } catch {} }
const [depois, compila] = [setImmediate, (c, filename) => new vm.Script(c, { filename })];
for (const k of ['process', 'fetch', 'WebSocket', 'EventSource', 'XMLHttpRequest', 'Buffer', 'require', 'module', 'navigator']) delete globalThis[k];

// Direto no descritor, e não em process.stdout: o que saiu antes de um laço infinito não se perde, e uma pilha estourada no meio
// não trava o fluxo. A quebra de linha na frente isola uma mensagem que tenha ficado pela metade.
const envia = (s) => {
  if (typeof s !== 'string') return;
  for (let b = bytes('\\n' + s + '\\n'); b.length;) {
    let foi = 0;
    try { foi = writeSync(1, b); } catch (e) { if (e.code !== 'EAGAIN') throw e; }
    b = b.subarray(foi);
  }
};
Object.freeze(Object.setPrototypeOf(envia, null));
const contexto = vm.createContext(vm.constants.DONT_CONTEXTIFY, { codeGeneration: { strings: false, wasm: false } });
interno = compila(${JSON.stringify(PRELUDIO)}, 'newcodex').runInContext(contexto)(envia);
// Alguns objetos nascem deste lado e chegam ao programa: o erro de import(), o de pilha estourada dentro do Node, a lista de
// argumentos quando o Node converte em texto algo que é dele. Como não há quem os troque, ficam inertes: as peças do JavaScript
// já vêm congeladas (--frozen-intrinsics), e aqui congela o que elas esquecem.
const congelados = new Set();
const congela = (o) => {
  if (o === null || (typeof o !== 'object' && typeof o !== 'function') || congelados.has(o)) return;
  congelados.add(Object.freeze(o));
  congela(Object.getPrototypeOf(o));
  for (const d of Object.values(Object.getOwnPropertyDescriptors(o)).concat(Object.getOwnPropertySymbols(o).map((k) => Object.getOwnPropertyDescriptor(o, k)))) [d.value, d.get, d.set].forEach(congela);
};
await compila("import('x')", 'newcodex').runInContext(contexto).catch(congela);
congela(Object.getPrototypeOf(''.matchAll(/x/g)));
// Nada do que vem de lá é lido aqui: só passa de uma função interna para outra.
const confere = () => { try { interno.confere([...soltas.values()][0]); } catch {} };
function comeca(codigo) {
  let script;
  try { script = compila('(async () => {' + codigo + '\\n})', 'program.js'); } catch (e) {
    return interno.fim(JSON.stringify({ erro: String(e), linha: Number(/^program\\.js:(\\d+)/.exec(e.stack)?.[1]) || undefined }));
  }
  let f;
  try { f = script.runInContext(contexto); interno.roda(f); } catch (e) { interno.fim(interno.descreve(e)); }
}
let pedacos = [];
let comecou = false;
stdin.setEncoding('utf8').on('data', (d) => {
  pedacos.push(d);
  if (!d.includes('\\n')) return;
  const linhas = pedacos.join('').split('\\n');
  pedacos = [linhas.pop()];
  for (const l of linhas) {
    if (comecou) { try { interno.entrega(l); } catch {} } else { comecou = true; comeca(JSON.parse(l)); }
  }
  depois(confere); // depois das microtarefas: o programa pode ter pedido mais
});
`;

const OPCOES = ['--permission', '--frozen-intrinsics', '--disallow-code-generation-from-strings', `--max-old-space-size=${MEMORIA}`, '--no-warnings', '--input-type=module'];

// ---------- deste lado ----------

/**
 * Roda `codigo` e devolve { impresso, erro, linha, motivo, naoFeitas }. `prepara({ ns, nome, args })` diz o que fazer com um pedido:
 * { livre, faz(sinal, firme) }; as livres vão juntas, as outras uma por vez, na ordem em que foram pedidas. `args` é JSON em texto.
 * `sinal` dispara também quando o programa acaba; `firme`, só com o Esc ou o prazo.
 */
export async function roda(codigo, { prepara, sinal, ocioso = OCIOSO, maximo = MAXIMO, prazo = PRAZO }) {
  sinal.throwIfAborted();
  const limite = AbortSignal.timeout(prazo);
  const dele = AbortSignal.any([sinal, limite]);
  const largado = new AbortController();
  const delas = AbortSignal.any([dele, largado.signal]);
  const filho = spawn(process.execPath, [...OPCOES, '-e', CAIXA], {
    cwd: path.parse(process.execPath).root, stdio: ['pipe', 'pipe', 'ignore'], windowsHide: true,
    env: process.platform === 'win32' ? { SystemRoot: process.env.SystemRoot } : {},
  });
  const mata = () => filho.kill('SIGKILL');
  process.once('exit', mata);
  const impresso = [];
  const fila = [];
  const rodando = new Set();
  const esperas = new Set();
  const vistos = new Set();
  const segura = new Set(); // falhas que o programa ainda não viu: num Promise.all, ele pode querer parar antes da próxima
  let [letras, chamadas, sonos, recebidas, guardado, exclusiva, fechado, parado] = [0, 0, 0, 0, 0, false, false, false];
  let relogio;
  let solta;
  const acabou = new Promise((ok) => { solta = ok; });
  const encerra = (como) => { fechado = true; clearTimeout(relogio); solta(como); };
  const para = (motivo) => encerra({ motivo });

  const cheio = () => filho.stdin.writableLength > CANO;
  /** Sempre na volta seguinte do laço de eventos: um programa que imprime sem parar não deixaria passar nem o Esc. */
  const le = () => {
    parado = guardado > FILA && rodando.size > 0;
    if (!parado && !fechado) filho.stdout.resume();
  };
  const conta = () => {
    clearTimeout(relogio);
    if (!fechado && !rodando.size && (!fila.length || segura.size || cheio()) && !esperas.size) relogio = setTimeout(para, ocioso, `${ocioso / 1000}s without calling any tool (an endless loop, or waiting for something that never comes)`);
  };
  const responde = (id, ok, v) => {
    if (fechado) return;
    let linha;
    try { linha = JSON.stringify({ id, ok, v }); } catch (e) { segura.add(id); linha = JSON.stringify({ id, ok: false, v: `result too large: ${e.message}` }); }
    filho.stdin.write(`${linha}\n`);
  };
  let marcada = false;
  const agenda = () => { if (!marcada) { marcada = true; setImmediate(() => { marcada = false; anda(); }); } };
  /** Começa uma chamada por volta do laço de eventos: leitura é síncrona, e uma emendada na outra não deixaria passar nem o Esc. */
  const anda = () => {
    const ocupado = rodando.size && (!fila[0]?.livre || exclusiva || rodando.size >= JUNTAS);
    if (!fechado && fila.length && !segura.size && !cheio() && !ocupado) {
      const { id, livre, faz, peso } = fila.shift();
      guardado -= peso;
      exclusiva = !livre;
      const t = faz(delas, dele).then((v) => [true, v], (e) => { segura.add(id); return [false, e.message]; })
        .then(([ok, v]) => responde(id, ok, v)).finally(() => { rodando.delete(t); agenda(); }).catch((e) => para(`internal error: ${e.message}`));
      rodando.add(t);
      agenda();
    }
    if (parado) setImmediate(le);
    conta();
  };
  /** Tudo que chega daqui é suspeito: o que não tem a forma certa é ignorado. */
  const recebe = (linha) => {
    if (fechado) return;
    if (++recebidas > MENSAGENS) return para('it sent too many messages');
    let m;
    try { m = JSON.parse(linha); } catch { return; }
    if (!m || typeof m !== 'object') return;
    if (m.fim === true) return encerra({ erro: typeof m.erro === 'string' ? m.erro.slice(0, 4000) : undefined, linha: Number.isInteger(m.linha) ? m.linha : undefined });
    if (typeof m.texto === 'string') {
      impresso.push(m.texto.slice(0, IMPRESSO - letras));
      letras += m.texto.length;
      if (letras > IMPRESSO) para(`it printed more than ${IMPRESSO / 1e6} million characters`);
      return;
    }
    if (Array.isArray(m.vistas)) { for (const id of m.vistas) segura.delete(id); return anda(); }
    if (!Number.isSafeInteger(m.id) || vistos.has(m.id)) return;
    vistos.add(m.id);
    if (typeof m.espera === 'number') {
      if (++sonos > maximo) return para(`more than ${maximo} sleeps`);
      const t = setTimeout(() => { esperas.delete(t); responde(m.id, true); conta(); }, Math.min(Math.max(m.espera, 0), 36e5));
      esperas.add(t);
      return conta();
    }
    if (++chamadas > maximo) return para(`more than ${maximo} calls`);
    if (typeof m.nome !== 'string' || m.nome.length > 200 || typeof m.args !== 'string' || !['string', 'undefined'].includes(typeof m.ns) || m.ns?.length > 200) return responde(m.id, false, 'invalid call');
    if ((guardado += m.args.length) > 4 * FILA) return para('its waiting calls carry too much data');
    fila.push({ id: m.id, peso: m.args.length, ...prepara({ ns: m.ns, nome: m.nome, args: m.args }) });
    agenda();
  };

  let pedacos = [];
  let tamanho = 0;
  filho.stdout.setEncoding('utf8').on('data', (d) => {
    filho.stdout.pause();
    setImmediate(le);
    pedacos.push(d);
    tamanho += d.length;
    if (tamanho > GRANDE) return para('one call or text() was too large');
    if (!d.includes('\n')) return;
    const linhas = pedacos.join('').split('\n');
    pedacos = [linhas.pop()];
    tamanho = pedacos[0].length;
    for (const l of linhas) recebe(l);
  });
  filho.stdin.on('error', () => {}).on('drain', anda);
  filho.on('error', (e) => encerra({ falha: e }));
  filho.on('close', () => para(`its process died, probably out of memory (limit ${MEMORIA} MB)`));
  const aborta = () => para(sinal.aborted ? 'interrupted' : 'it ran for too long');
  dele.addEventListener('abort', aborta, { once: true });
  try {
    filho.stdin.write(`${JSON.stringify(codigo)}\n`);
    conta();
    const { falha, ...como } = await acabou;
    if (falha) throw new Error(`could not start the program: ${falha.message}`);
    mata();
    // Uma mudança que já começou termina, para não ficar pela metade; um comando para, porque ninguém mais lê o resultado; o que
    // esperava a vez não chega a começar.
    const naoFeitas = fila.splice(0).length;
    largado.abort();
    await Promise.all(rodando);
    return { impresso: impresso.join('\n'), naoFeitas, ...como };
  } finally {
    dele.removeEventListener('abort', aborta);
    process.removeListener('exit', mata);
    for (const t of esperas) clearTimeout(t);
    mata();
    filho.stdin?.destroy(); // sobra de um laço parado no meio não fica guardada
    filho.stdout?.destroy();
  }
}

// ---------- rodapé ----------

const NOMES = 20;
const ARQUIVOS = 200; // ponytail: numa mudança de milhares de arquivos a ficha guarda estes; o /desfazer cobre todos
const SO_DADOS = /\.(md|txt|rst|adoc|log|csv|tsv|jsonl|xml|meta|png|jpe?g|webp|gif|svg)$/i; // passando do limite, são os que ficam de fora; package.json e .yml mandam rodar coisas, então não entram
const cita = (s) => (/^[^"\\;()[\]\s]([^"\n;()[\]]*[^"\n;()[\]\s])?$/.test(s) ? s : JSON.stringify(s));
const descita = (s) => (s?.startsWith('"') ? JSON.parse(s) : s);

/**
 * O que o harness mediu, no fim da saída. `chamadas` é Map nome -> vezes; `mudados`, { arquivo: como }. A tela lê `[calls:` e o
 * que vem depois; a negativa vem antes, e só é de verdade quando `[calls:` a conta.
 */
export function rodape({ chamadas = new Map(), falhas = 0, naoFeitas = 0, negado, mudados = {} } = {}) {
  const nomes = [...chamadas].sort((a, b) => b[1] - a[1]);
  const outras = nomes.slice(NOMES).reduce((s, [, v]) => s + v, 0);
  const feitas = [...nomes.slice(0, NOMES).map(([n, v]) => `${v} ${n.replace(/[^\w.:-]/g, '_')}`), ...(outras ? [`${outras} others`] : [])];
  let arquivos = Object.entries(mudados);
  if (arquivos.length > ARQUIVOS) arquivos = arquivos.toSorted(([a], [b]) => SO_DADOS.test(a) - SO_DADOS.test(b));
  return `${negado ? `\n[denied by the user: ${cita(negado)}]` : ''}\n[calls: ${[feitas.join(', ') || '0', naoFeitas && `${naoFeitas} not run`, negado && '1 denied', falhas && `${falhas} failed`].filter(Boolean).join('; ')}]${
    arquivos.length ? `\n[files changed: ${arquivos.slice(0, ARQUIVOS).map(([p, como]) => `${cita(p)} (${cita(como)})`).join('; ')}${arquivos.length > ARQUIVOS ? `; and ${arquivos.length - ARQUIVOS} more` : ''}]` : ''}`;
}

/** Lê o rodapé de volta, e o que vem antes dele em `saida`. Só vale o fim da saída: um programa que imprima algo igual vem sempre antes do verdadeiro. */
export function leRodape(saida) {
  const m = saida.match(/(?:\n\[denied by the user: ([^\n]*)\])?\n\[calls: ([^\n]*)\](?:\n\[files changed: ([^\n]*)\])?$/);
  if (!m) return null;
  const itens = (m[3] ?? '').matchAll(/("(?:[^"\\]|\\.)*"|[^";()]+) \(("(?:[^"\\]|\\.)*"|[^";()]+)\)(?:; |$)/g);
  const negado = /; 1 denied(;|$)/.test(m[2]);
  const inicio = m.index + (m[1] !== undefined && !negado ? m[0].indexOf('\n[calls: ') : 0); // sem a conta, a linha da negativa foi o programa que imprimiu
  return { saida: saida.slice(0, inicio), chamadas: m[2], negado: negado ? descita(m[1]) : undefined, mudados: [...itens].map(([, p, como]) => [descita(p), descita(como)]) };
}
