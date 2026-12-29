// Os depuradores das linguagens que não são Node nem Python: só os que já estão na máquina. Quem escolhe é a extensão do arquivo dos pontos.
import path from 'node:path';
import { acha, doSistema } from '../lsp/servidores.mjs';

const semPonto = (args) => (args[0] === '--' ? args.slice(1) : args);

/** O `go run` e o `go test` viram o modo do delve; o resto é um binário pronto. */
function deGo([programa, ...args], cwd) {
  const base = { request: 'launch', cwd, stopOnEntry: false };
  if (path.basename(programa).replace(/\.exe$/i, '') !== 'go' || !['run', 'test'].includes(args[0])) return { ...base, mode: 'exec', program: path.resolve(cwd, programa), args };
  const [modo, ...resto] = args;
  const i = resto.findIndex((a) => !a.startsWith('-'));
  if (i > 0 && modo === 'run') throw new Error('put no flags between "go run" and the package');
  // As opções do teste valem com e sem o "test.": o binário só conhece a forma comprida.
  const [pacote, opcoes] = modo === 'run' ? [resto[0] ?? '.', resto.slice(1)] : deTeste(resto);
  return { ...base, mode: modo === 'run' ? 'debug' : 'test', program: path.resolve(cwd, pacote), args: modo === 'run' ? semPonto(opcoes) : opcoes };
}
const COM_VALOR = new Set(['run', 'skip', 'count', 'timeout', 'bench', 'benchtime', 'cpu', 'parallel']);
function deTeste(args) {
  let pacote = '.';
  const opcoes = [];
  for (let i = 0; i < args.length; i++) {
    if (!args[i].startsWith('-')) { pacote = args[i]; continue; }
    const nome = args[i].replace(/^--?/, '').replace(/^test\./, '');
    opcoes.push(`-test.${nome}`);
    if (COM_VALOR.has(nome)) opcoes.push(args[++i] ?? '');
  }
  if (pacote.includes('...')) throw new Error('delve debugs one package at a time: name it, e.g. go test ./cart -run TestTotal');
  return [pacote, opcoes];
}
const binario = ([program, ...args], cwd) => ({ program: path.isAbsolute(program) || /[\\/]/.test(program) ? path.resolve(cwd, program) : program, args, cwd, stopOnEntry: false });

export const ADAPTADORES = [
  { id: 'go', nome: 'Go', extensoes: ['.go'], comandos: [['dlv', 'dap', '--listen=127.0.0.1:0']], porta: true, launch: deGo, instala: 'go install github.com/go-delve/delve/cmd/dlv@latest', exemplo: 'go test ./cart -run TestTotal' },
  { id: 'lldb', nome: 'C, C++, Rust, Swift, Zig', extensoes: ['.c', '.cc', '.cpp', '.cxx', '.h', '.hpp', '.m', '.rs', '.swift', '.zig'], comandos: [['lldb-dap'], ['lldb-dap-20'], ['lldb-dap-19'], ['lldb-dap-18'], ['lldb-vscode'], ['codelldb']], launch: binario, instala: 'lldb-dap (LLVM)', exemplo: './build/app arg' },
  { id: 'dotnet', nome: 'C#', extensoes: ['.cs', '.fs', '.vb'], comandos: [['netcoredbg', '--interpreter=vscode']], launch: (argv, cwd) => ({ ...binario(argv, cwd), justMyCode: true }), instala: 'netcoredbg: https://github.com/Samsung/netcoredbg', exemplo: 'dotnet bin/Debug/net9.0/App.dll' },
];

const textos = (v) => Array.isArray(v) && v.length > 0 && v.every((x) => typeof x === 'string' && x);

/** Os da pessoa, em "debug.adapters" da configuração, na frente dos nossos: { nome: { command: [], extensions: [], launch: {}, port: bool } }. */
export function tabela(config = {}) {
  const suas = Object.entries(config?.adapters ?? {}).flatMap(([id, c]) => {
    const base = ADAPTADORES.find((a) => a.id === id);
    if (!textos(c?.command) || !(textos(c.extensions) || base)) return [];
    const extensoes = c.extensions?.map((e) => (e.startsWith('.') ? e : `.${e}`).toLowerCase()) ?? base.extensoes;
    const extra = c.launch && typeof c.launch === 'object' ? c.launch : {};
    return [{ id, nome: base?.nome ?? id, extensoes, comandos: [c.command], porta: Boolean(c.port ?? base?.porta), launch: (argv, cwd) => ({ ...(base?.launch ?? binario)(argv, cwd), ...extra }), exemplo: base?.exemplo }];
  });
  return [...suas, ...ADAPTADORES];
}

/** O adaptador para estes arquivos, ou null quando são de Node ou Python (ou não há pontos). Lança se falta instalar. */
export function escolhe(arquivos, config, env = process.env) {
  const lista = tabela(config);
  const de = arquivos.map((a) => lista.find((x) => x.extensoes.includes(path.extname(a).toLowerCase())));
  const ad = de.find(Boolean);
  if (!ad) return null;
  if (de.some((x) => x !== ad)) throw new Error('all the breakpoints of one run must be of the same language');
  for (const [nome, ...args] of ad.comandos) {
    const programa = acha(nome, doSistema(env));
    if (programa) return { ...ad, programa, args };
  }
  throw new Error(`no debugger for ${ad.nome} is installed on this machine (${ad.comandos.map((c) => c[0]).join(', ')}). Do not install one unless the user asks${ad.instala ? `; they would need: ${ad.instala}` : ''}.`);
}

/** O comando em palavras. Aqui não há shell no meio: quem abre o programa é o depurador. */
export function palavras(comando, exemplo) {
  const saida = [];
  let [atual, aspas] = [null, ''];
  for (const c of comando.trim()) {
    if (aspas) { if (c === aspas) aspas = ''; else atual += c; continue; }
    if (c === '"' || c === "'") { aspas = c; atual ??= ''; continue; }
    if (/\s/.test(c)) { if (atual !== null) saida.push(atual); atual = null; continue; }
    if ('|&;<>`$'.includes(c)) throw new Error(`for this language the debugger starts the program itself, without a shell: give only the program and its arguments${exemplo ? `, e.g. ${exemplo}` : ''}`);
    atual = (atual ?? '') + c;
  }
  if (aspas) throw new Error('unclosed quote in the command');
  return atual === null ? saida : [...saida, atual];
}
