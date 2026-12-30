// Ferramentas que o modelo pode chamar. Cada uma diz em que caminhos mexe e se só lê.
import { execFile, spawn, spawnSync } from 'node:child_process';
import { isUtf8 } from 'node:buffer';
import { promisify, stripVTControlCharacters } from 'node:util';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { comSeus, semAtraso, soFaltaEste } from '../agente/tarefas.mjs';
import { PASTA } from '../provedores/auth.mjs';
import { procura } from './busca.mjs';
import { cofre, ehEnv } from './cofre.mjs';
import { contemPastaPessoal } from './fotos.mjs';
import { contem, pastas } from './pastas.mjs';
import * as patch from './patch.mjs';
import { Vistos } from './vizinhos.mjs';
import { tr } from '../idioma.mjs';

const WINDOWS = process.platform === 'win32';
const VISIVEL = 20_000; // caracteres de comando ou busca que o modelo vê; o resto fica em arquivo
const LEITURA = 40_000; // idem para read_file
const GUARDADO = 10e6;
const MUITOS = 50_000; // itens de uma lista ou busca pedida por um programa
export const SAIDAS = path.join(PASTA, 'saidas');
/** Pastas geradas, puladas quando não há .gitignore para dizer isso. */
export const ignoradas = (pasta = '.') => ['node_modules', '.git', 'Binaries', 'Intermediate', 'DerivedDataCache', 'Saved', 'dist', 'build', 'target', '.venv', '__pycache__',
  ...(fs.existsSync(path.join(pasta, 'ProjectSettings')) ? ['Library', 'Temp', 'Logs', 'obj', 'Builds', '.plastic'] : [])]; // projeto Unity
const IMAGENS = { '.png': 'png', '.jpg': 'jpeg', '.jpeg': 'jpeg', '.webp': 'webp', '.gif': 'gif' };

export const SHELL = !WINDOWS ? 'bash' : spawnSync('where', ['pwsh'], { windowsHide: true }).status === 0 ? 'pwsh' : 'powershell';

/** Tira escapes de terminal: um arquivo ou comando não pode redesenhar a tela nem esconder o que será aprovado. */
export const limpa = (s) => stripVTControlCharacters(String(s)).replace(/\r\n/g, '\n')
  .replace(/[\x00-\x08\x0b-\x1f\x7f-\x9f\u202a-\u202e\u2066-\u2069]/g, '�');

/** Tira as marcas internas de citação do modelo, inclusive a que ainda está chegando. */
export const semCitacao = (t) => t.replace(/ ?\ue200[^\ue201]*(\ue201|$)/g, '');

/** Mostra começo e fim; se cortar, deixa o texto inteiro em arquivo e diz ao modelo onde está. */
export function resume(texto, limite = VISIVEL) {
  texto = cofre.esconde(texto); // antes do corte: meio segredo já não seria reconhecido
  if (texto.length <= limite) return texto;
  fs.mkdirSync(SAIDAS, { recursive: true, mode: 0o700 });
  const arq = path.join(SAIDAS, `${Date.now()}-${process.hrtime.bigint() % 100000n}.txt`);
  fs.writeFileSync(arq, texto, { mode: 0o600 });
  return `${texto.slice(0, limite / 2)}\n[... ${texto.length - limite} characters omitted. Full output: ${arq} (use read_file with offset, or search it) ...]\n${texto.slice(-limite / 2)}`;
}

/** `inteiro` é a chamada feita de dentro de um programa: o corte só existe para poupar o contexto do modelo, e ali não há o que poupar. */
export const visivel = (inteiro) => (inteiro ? Infinity : VISIVEL);

/** Sem `raiz`, vale o projeto inteiro: a pasta atual e as que você acrescentou com /add-dir. */
export function dentro(alvo, raiz) {
  const outras = raiz === undefined ? pastas() : [];
  raiz ??= process.cwd();
  alvo = path.resolve(raiz, alvo);
  // Primeiro só pelo texto: tocar num caminho de rede (\\servidor) já enviaria credenciais do Windows.
  if (![path.resolve(raiz), ...outras.flatMap((p) => [p.pasta, p.real])].some((r) => contem(r, alvo))) return false;
  // Depois pelo disco: um link dentro do projeto pode apontar para fora.
  let existe = alvo;
  while (!fs.lstatSync(existe, { throwIfNoEntry: false })) {
    if (path.dirname(existe) === existe) return false;
    existe = path.dirname(existe);
  }
  // Das acrescentadas vale o lugar que você aprovou: trocar a pasta por uma ligação não leva a permissão junto.
  try { const real = fs.realpathSync.native(existe); return contem(fs.realpathSync.native(raiz), real) || outras.some((p) => contem(p.real, real)); } catch { return false; }
}

// ponytail: cinto de segurança por texto, não uma barreira; um comando disfarçado passa. Barreira de verdade é sandbox.
const PERIGOS = [
  /\brm\s+(-\S+\s+)*(-\w*[rf]|--recursive|--force)/i,
  /\b(remove-item|ri|rm|del|erase|rd|rmdir)\b[^|;\n]*\s(-r\w*|\/s)\b/i,
  /\bgit\b[^|;\n]*\s(reset\s[^|;\n]*--hard|clean\s[^|;\n]*-\w*f|checkout\s[^|;\n]*(--\s|\.(\s|$))|restore\s|(checkout|switch)\b[^|;\n]*(\s-f\b|--force\b|--discard-changes)|branch\s[^|;\n]*-D\b|stash\s+(drop|clear))/,
  /\bgit\b[^|;\n]*\spush\b[^|;\n]*(--force|\s-f\b|--delete|--mirror|\s\+)/,
  /\b(shutdown|reboot|poweroff|restart-computer|stop-computer|format-volume|clear-disk|diskpart|mkfs\S*|dd\s+if=)/i,
  /\b(taskkill|stop-process|spps|pkill|killall)\b|(^|[;&|(]\s*)kill\s+(?!-[l0]\b)\S/im,
  /\b(drop\s+(table|database|schema)|truncate\s+table)\b/i,
  /\b(reg\s+delete|terraform\s+destroy|kubectl\s+delete|docker\s+(system|volume|image)\s+(prune|rm)|(npm|pnpm|yarn|cargo)\s+publish)\b/i,
];
export const perigoso = (comando) => PERIGOS.some((re) => re.test(comando));

/**
 * O que pergunta até sem permissões ligadas: desligar a máquina, formatar disco, ou apagar com tudo dentro a pasta pessoal ou uma acima dela.
 * ponytail: olha os caminhos escritos no comando; um "cd .." antes, ou uma variável montada, passa.
 */
export function catastrofe(comando) {
  if (PERIGOS[4].test(comando)) return true;
  if (!PERIGOS[0].test(comando) && !PERIGOS[1].test(comando)) return false;
  const casa = os.homedir();
  return comando.split(/[\s;|&(){}]+/).some((bruto) => {
    const t = bruto.replace(/["'`]/g, '');
    if (!t || t.startsWith('-')) return false;
    const p = t.replace(/^(~|\$HOME|\$env:USERPROFILE|%USERPROFILE%|\$\{HOME\})(?=$|[\\/])/i, () => casa).replace(/(^|[\\/])\*(\.\*)?$/, '$1').replace(/^([a-z]:)$/i, '$1\\') || '.';
    return /^([\\/.]|[a-z]:)/i.test(p) && contemPastaPessoal(path.resolve(p));
  });
}

/** O stat de um arquivo, ou undefined se não há ou não dá para ver. Para procurar no PATH: no Android ele tem pastas proibidas, que o shell só pula. */
export const arquivoEm = (p) => { try { const st = fs.statSync(p); return st.isFile() ? st : undefined; } catch { return undefined; } };

export function mata(filho) {
  if (WINDOWS) spawn('taskkill', ['/pid', String(filho.pid), '/T', '/F'], { stdio: 'ignore', windowsHide: true }).on('error', () => {});
  else try { process.kill(-filho.pid, 'SIGKILL'); } catch { /* já saiu */ }
}

/**
 * Sem este fim, toda falha chegaria ao modelo como código 1. E no PowerShell 5.1 o contrário também acontecia: com `2>&1`, qualquer linha que um
 * programa escreva em stderr vira um erro (NativeCommandError) e derruba o `$?`, mesmo que ele saia com 0. Ali vale o código dele.
 */
export const FIM_DO_POWERSHELL = "if (-not $?) { if ($LASTEXITCODE) { exit $LASTEXITCODE }; if ($LASTEXITCODE -eq 0 -and $Error.Count -and $Error[0].FullyQualifiedErrorId -like 'NativeCommandError*') { exit 0 }; exit 1 }";

/** `ambiente` soma variáveis, e `aoLigar({ texto, para })` deixa quem chamou acompanhar e parar o comando. Com `processos`, o que passa do prazo continua em segundo plano em vez de morrer: matar um build de minutos é jogar o trabalho fora. */
export function shell({ command, timeout_s = 120, background = false }, { sinal, ui, chamada, processos, turno, inteiro, pasta, ambiente, aoLigar, instante = 1500 } = {}) {
  const segue = Boolean(processos) && !processos.cheio;
  if (background && !segue) throw new Error('too many background commands; stop one with background_command');
  const { comando, env } = cofre.noShell(command, SHELL);
  const args = !WINDOWS ? ['-c', comando] : ['-NoProfile', '-NonInteractive', '-OutputFormat', 'Text', '-EncodedCommand',
    Buffer.from(`$ProgressPreference='SilentlyContinue'\n[Console]::OutputEncoding=[Text.UTF8Encoding]::new($false)\n${comando}\n${FIM_DO_POWERSHELL}`, 'utf16le').toString('base64')]; // sem o fim, toda falha chegaria ao modelo como código 1
  return new Promise((ok) => {
    const pedacos = [];
    let total = 0;
    const segundos = Math.min(Math.max(timeout_s, 1), 28_800);
    let motivo = '';
    let ultima = Date.now(); // quando saiu algo pela última vez
    let solto; // o registro dele em segundo plano
    const filho = spawn(SHELL, args, { stdio: ['ignore', 'pipe', 'pipe'], windowsHide: true, detached: !WINDOWS, cwd: pasta, env: { ...process.env, ...ambiente, ...env } });
    const para = (m) => { motivo ||= m; mata(filho); };
    const aborta = () => para('interrupted by the user');
    const texto = () => cofre.esconde(stripVTControlCharacters(pedacos.join('')));
    aoLigar?.({ texto, para });
    // Só o que foi medido. Um programa que espera alguém digitar fica assim, e aqui ninguém digita: quem decide o que é isso é o modelo.
    const silencio = () => { const s = Math.round((Date.now() - ultima) / 1000); return s < 10 ? '' : `, ${total ? 'last output' : 'no output yet, started'} ${s}s ago`; };
    const solta = () => {
      sinal?.removeEventListener('abort', aborta); // daqui em diante quem o para é a conversa
      const { p, nota } = processos.poe({ command, texto, para, turno, silencio }, background ? 'running' : `still running after ${segundos}s${silencio()}, so it goes on`);
      solto = p;
      ui?.segundoPlano?.(chamada);
      const calado = !background && silencio() ? '\n[Commands here have no keyboard: one that asks a question cannot be answered. If this one does, stop it and run it with the tool terminal, or pass the answer as an option.]' : '';
      ok(`${resume(texto(), visivel(inteiro))}${calado}\n${nota}`);
    };
    // Em segundo plano, um instante antes de soltar: porta ocupada e comando errado aparecem já na resposta.
    const prazo = setTimeout(segue ? solta : () => para(`timed out after ${segundos}s${silencio()}, process killed`), background ? instante : segundos * 1000);
    sinal?.addEventListener('abort', aborta, { once: true });
    for (const s of [filho.stdout, filho.stderr]) {
      s.setEncoding('utf8').on('data', (d) => {
        pedacos.push(d);
        ultima = Date.now();
        ui?.saida?.(chamada, cofre.esconde(d)); // para acompanhar enquanto roda
        total += d.length;
        while (total > GUARDADO && pedacos.length > 1) total -= pedacos.shift().length; // guarda o fim
      });
    }
    const fim = (codigo) => {
      clearTimeout(prazo);
      sinal?.removeEventListener('abort', aborta);
      filho.stdout?.destroy();
      filho.stderr?.destroy();
      const dito = motivo || `exit code ${codigo}`;
      if (solto?.fim !== undefined) return;
      const saida = `${resume(texto(), visivel(inteiro))}\n[${dito}]`;
      if (!solto) return ok(saida);
      processos.acabou(solto, dito);
      ui?.resultado?.('shell', saida, chamada);
    };
    filho.on('error', (e) => { motivo = `could not run: ${e.message}`; fim(); });
    filho.on('close', fim);
    // Um servidor deixado em segundo plano segura o pipe para sempre; não dá para esperar só o "close".
    filho.on('exit', (codigo) => setTimeout(fim, 500, codigo));
  });
}

function leTexto(arquivo) {
  const buf = fs.readFileSync(arquivo);
  if (!isUtf8(buf) || buf.includes(0)) throw new Error(`${arquivo} is not UTF-8 text`);
  return buf.toString('utf8');
}
/** O que o modelo leu ou escreveu, para não apagar conteúdo que ele nunca viu. Cada conversa tem o seu; este é o de quem chama sem uma. */
const avulsos = new Vistos();
const vistosDe = (ctx) => ctx?.sessao?.vistos ?? avulsos;
/** Substituir ou apagar o arquivo inteiro exige a versão de agora. Uma edição não: ela encaixa pelo contexto. */
const exigeEmDia = (p, vistos, o) => { if (vistos.mudou(p)) throw new Error(`${p} changed on disk after you last read it, so it was not ${o}. Read it again first.`); };

function grava(p, texto, vistos) {
  const velha = vistos.mudou(p); // o trecho encaixou, mas o resto do arquivo o modelo ainda não viu
  fs.mkdirSync(path.dirname(path.resolve(p)), { recursive: true });
  fs.writeFileSync(p, texto);
  if (!velha) vistos.viu(p, texto);
}
const exigeLivre = (p) => { if (fs.existsSync(p)) throw new Error(`${p} already exists`); };

function le({ path: p, offset = 1, limit }, ctx) {
  const { inteiro } = ctx ?? {};
  limit ??= inteiro ? Infinity : 1000;
  const st = fs.statSync(p);
  if (st.isDirectory()) throw new Error(`${p} is a directory; use list_dir`);
  const vistos = vistosDe(ctx);
  vistos.esquece(p); // se virou imagem ou binário, não há versão de texto para cobrar
  const tipo = IMAGENS[path.extname(p).toLowerCase()];
  if (tipo) {
    if (st.size > 15e6) throw new Error('image larger than 15 MB');
    return [{ type: 'input_image', image_url: `data:image/${tipo};base64,${fs.readFileSync(p, 'base64')}` }];
  }
  if (/\.pdf$/i.test(p)) {
    if (st.size > 30e6) throw new Error('PDF larger than 30 MB');
    return [{ type: 'input_file', filename: path.basename(p), file_data: `data:application/pdf;base64,${fs.readFileSync(p, 'base64')}` }];
  }
  if (st.size > 50e6) throw new Error('file larger than 50 MB; read a part with shell');
  const texto = leTexto(p);
  const linhas = texto.split(/\r?\n/);
  const ini = Math.max(offset, 1) - 1;
  let trecho = cofre.esconde(linhas.slice(ini, ini + limit).join('\n'));
  const cortado = !inteiro && trecho.length > LEITURA;
  if (cortado) trecho = trecho.slice(0, LEITURA);
  const ate = cortado ? ini + trecho.split('\n').length : Math.min(ini + limit, linhas.length);
  vistos.viu(p, texto, st);
  return trecho + (ini > 0 || ate < linhas.length || cortado ? `\n[lines ${ini + 1}-${ate} of ${linhas.length}${cortado ? '; cut by size, continue with offset' : ''}]` : '');
}

export function lista({ path: raiz, depth = 2 }, ctx, maximo = ctx?.inteiro ? MUITOS : 300) {
  raiz ||= '.'; // o modelo às vezes manda ""
  const saida = [];
  const ignora = ignoradas();
  const anda = (dir, nivel) => {
    const itens = fs.readdirSync(dir, { withFileTypes: true }).sort((a, b) => b.isDirectory() - a.isDirectory() || a.name.localeCompare(b.name));
    for (const e of itens) {
      if (saida.length >= maximo) return;
      const pula = e.isDirectory() && ignora.includes(e.name);
      saida.push(`${'  '.repeat(nivel)}${e.name}${e.isDirectory() ? '/' : ''}${pula ? ' (skipped)' : ''}`);
      if (e.isDirectory() && !pula && nivel + 1 < depth) anda(path.join(dir, e.name), nivel + 1);
    }
  };
  anda(raiz, 0);
  return saida.join('\n') + (saida.length >= maximo ? `\n[stopped at ${maximo} entries; list a subdirectory]` : '') || (ctx?.inteiro ? '' : '(empty)');
}

/** Os arquivos do projeto e, depois, os de cada pasta acrescentada, com o caminho a partir da atual ("../outro/src/a.js"). */
export async function listaArquivos(sinal) {
  let daqui = await arquivosDe('.', sinal);
  // Com a pasta pessoal como projeto (e mais ainda se ela é um repositório), a nossa cairia na lista, com o login e as conversas.
  const nossa = path.relative(process.cwd(), PASTA).replaceAll('\\', '/');
  if (nossa && !nossa.startsWith('..') && !path.isAbsolute(nossa)) daqui = daqui.filter((f) => !f.replaceAll('\\', '/').startsWith(`${nossa}/`));
  for (const { pasta } of pastas()) {
    let dela = [];
    try { dela = await arquivosDe(pasta, sinal); } catch { sinal?.throwIfAborted(); } // a pasta sumiu: as outras continuam valendo
    for (const f of dela) daqui.push(path.relative('.', path.join(pasta, f)).replaceAll('\\', '/'));
  }
  return daqui;
}

/** O começo do nome dos arquivos de cada pasta acrescentada: um glob vale a partir da raiz dela. */
const prefixos = () => pastas().map(({ pasta }) => `${path.relative('.', pasta).replaceAll('\\', '/')}/`);

async function arquivosDe(pasta, sinal) {
  try { // dentro de um repositório, o próprio Git aplica o .gitignore
    const { stdout } = await promisify(execFile)('git', ['-c', 'core.fsmonitor=false', 'ls-files', '-coz', '--exclude-standard'],
      { cwd: pasta, maxBuffer: 100e6, windowsHide: true, signal: sinal });
    return [...new Set(stdout.split('\0').filter(Boolean))];
  } catch { sinal?.throwIfAborted(); }
  const achados = [];
  const ignora = ignoradas(pasta);
  for await (const e of fs.promises.glob('**/*', { cwd: pasta, withFileTypes: true, exclude: (d) => ignora.includes(d.name) })) {
    sinal?.throwIfAborted();
    if (e.isFile()) achados.push(path.relative(pasta, path.join(e.parentPath, e.name)));
    if (achados.length >= MUITOS) break;
  }
  return achados;
}

async function achaArquivos({ glob }, { sinal, inteiro } = {}) {
  const { arquivos } = await procura({ arquivos: await listaArquivos(sinal), glob, prefixos: prefixos() }, { sinal });
  const maximo = inteiro ? Infinity : 500;
  return arquivos.slice(0, maximo).join('\n') + (arquivos.length > maximo ? `\n[${arquivos.length - maximo} more; narrow the glob]` : '') || (inteiro ? '' : 'No files.'); // num programa, a frase contaria como um arquivo
}

// ponytail: varre arquivo por arquivo em JS; troque por ripgrep se ficar lento em projeto gigante.
async function busca({ pattern, path: onde, glob, context, ignore_case }, { sinal, inteiro, sessao } = {}) {
  const maximo = inteiro ? MUITOS : 200;
  const umArquivo = Boolean(onde) && fs.statSync(onde).isFile();
  let arquivos = umArquivo ? [onde] : (await listaArquivos(sinal)).filter((a) => !onde || dentro(path.resolve(a), path.resolve(onde)));
  const naoLe = umArquivo ? null : sessao?.travas?.naoLe; // uma regra da pessoa (/rules) proíbe ler estes
  const todos = arquivos.length;
  if (naoLe) arquivos = arquivos.filter((a) => !naoLe(a));
  const nota = arquivos.length < todos ? `\n[${todos - arquivos.length} files not searched: a rule the user set does not allow reading them]` : '';
  cofre.perto(arquivos.filter(ehEnv)); // um .env fundo demais para já ser conhecido
  const { texto, parou } = await procura({ arquivos, glob, pattern, context, ignore_case, maximo, inteiro, umArquivo, prefixos: prefixos(), segredos: cofre.paraBusca }, { sinal });
  return (resume(parou ? `${texto}\n[stopped at ${maximo} matches; narrow the search]` : texto, visivel(inteiro)) || (inteiro ? '' : 'No matches.')) + (inteiro ? '' : nota);
}

export function edita({ path: p, old_text, new_text, replace_all = false }, ctx) {
  if (!old_text) throw new Error('old_text is empty; use write_file to create a file');
  const texto = leTexto(p);
  // O modelo só vê \n; preserva o CRLF dos arquivos do Windows.
  const nl = (s) => s.replace(/\r?\n/g, texto.includes('\r\n') ? '\r\n' : '\n');
  const partes = texto.split(nl(old_text));
  const n = partes.length - 1;
  if (!n) throw new Error(`old_text not found; ${patch.dica(texto, old_text)}`);
  if (n > 1 && !replace_all) throw new Error(`old_text appears ${n} times; include more context or use replace_all`);
  grava(p, partes.join(nl(new_text)), vistosDe(ctx));
  return `${p}: ${n} replacement(s).`;
}

export function escreve({ path: p, content }, ctx) {
  const vistos = vistosDe(ctx);
  const atual = fs.existsSync(p);
  if (atual) exigeEmDia(p, vistos, 'overwritten');
  if (atual && !vistos.tem(p)) throw new Error(`${p} already exists and you have not read its current version; read it first, or use edit_file`);
  const velho = atual && fs.readFileSync(p); // como em edit_file: o modelo só vê \n, e o arquivo continua com o CRLF dele
  if (velho && isUtf8(velho) && !velho.includes(0) && velho.includes('\r\n')) content = content.replace(/\r?\n/g, '\r\n');
  grava(p, content, vistos);
  return atual ? `${p} overwritten.` : `${p} created.`;
}

/** Os valores no lugar das marcas, linha a linha e só depois de o patch ser lido: um valor de várias linhas não vira instrução dele. */
function comValores(op) {
  const linhas = (l) => cofre.revela(l).split(/\r?\n/);
  return { ...op, path: cofre.revela(op.path), ...(op.destino && { destino: cofre.revela(op.destino) }), conteudo: op.conteudo.flatMap(linhas),
    partes: op.partes.map((p) => ({ ...p, titulos: p.titulos.map((t) => cofre.revela(t)), linhas: p.linhas.flatMap(([s, l]) => linhas(l).map((x) => [s, x])) })) };
}

export function aplicaPatch({ patch: texto }, ctx) {
  const vistos = vistosDe(ctx);
  // Primeiro calcula tudo; só então grava. Um trecho que não encaixa não deixa o patch pela metade.
  const novo = new Map(); // caminho -> texto final, ou null para apagado
  const agora = (p) => { const c = path.resolve(p); return novo.has(c) ? novo.get(c) : fs.existsSync(p) ? leTexto(p) : null; };
  const feitos = [];
  const levados = [];
  for (const op of patch.le(texto).map(comValores)) {
    const antes = agora(op.path);
    if (op.acao === 'Add') {
      if (antes !== null) throw new Error(`${op.path} already exists; use Update File`);
      novo.set(path.resolve(op.path), op.conteudo.join('\n') + (op.conteudo.length ? '\n' : ''));
      feitos.push(`A ${op.path}`);
      continue;
    }
    if (op.acao === 'Delete') {
      if (!fs.statSync(op.path, { throwIfNoEntry: false })?.isFile()) throw new Error(`${op.path} is not a file`);
      exigeEmDia(op.path, vistos, 'deleted, and nothing in this patch was applied'); // apagar não tem contexto para conferir
      novo.set(path.resolve(op.path), null);
      feitos.push(`D ${op.path}`);
      continue;
    }
    if (antes === null) throw new Error(`${op.path} does not exist`);
    let depois;
    try { depois = patch.aplica(antes, op.partes); } catch (e) { throw new Error(`${op.path}: ${e.message}. Nothing was changed.`); }
    if (op.destino) {
      if (agora(op.destino) !== null) throw new Error(`${op.destino} already exists`);
      if (vistos.mudou(op.path)) levados.push([op.path, op.destino]);
      novo.set(path.resolve(op.path), null);
    }
    novo.set(path.resolve(op.destino ?? op.path), depois);
    feitos.push(`M ${op.path}${op.destino ? ` -> ${op.destino}` : ''}`);
  }
  for (const [p, t] of novo) if (t !== null) grava(p, t, vistos);
  for (const [p, t] of novo) if (t === null) fs.rmSync(p);
  for (const [de, para] of levados) vistos.leva(de, para); // continua desatualizado no nome novo
  return `Applied:\n${feitos.join('\n')}`;
}

function move({ from, to }, ctx) {
  exigeLivre(to);
  fs.mkdirSync(path.dirname(path.resolve(to)), { recursive: true });
  fs.renameSync(from, to);
  vistosDe(ctx).leva(from, to);
  return `${from} -> ${to}`;
}

function copia({ from, to }, ctx) {
  exigeLivre(to);
  fs.cpSync(from, to, { recursive: true, errorOnExist: true, force: false });
  vistosDe(ctx).leva(from, to);
  return `${from} copied to ${to}`;
}

function apaga({ path: p }, ctx) {
  const st = fs.lstatSync(p);
  if (st.isFile()) exigeEmDia(p, vistosDe(ctx), 'deleted');
  if (st.isDirectory()) fs.rmdirSync(p); // só pasta vazia; o resto passa pelo shell, com o freio
  else fs.rmSync(p);
  return `${p} deleted.`;
}

const ESTADOS = ['pending', 'in_progress', 'completed'];
function planeja({ steps }, ctx) {
  if (!steps.length || !steps.every((s) => typeof s?.step === 'string' && ESTADOS.includes(s.status))) {
    throw new Error(`each step needs "step" and "status" (${ESTADOS.join(', ')})`);
  }
  const plano = ctx.turno.plano = semAtraso(comSeus(steps, ctx.sessao?.registro.seus), ctx.sessao?.equipe?.agentes);
  const voltou = plano.slice(steps.length).map((p) => p.step);
  const adiantados = plano.filter((p, i) => steps[i] && p.status !== steps[i].status);
  const prontos = adiantados.filter((p) => p.status === 'completed').map((p) => p.step);
  if (adiantados.length) ctx.ui?.plano?.(plano);
  return `Plan updated.${prontos.length ? ` Already marked completed, since their agents finished: ${prontos.join('; ')}.` : ''}${soFaltaEste(plano) ? ' Only the step in progress is left: when it is done, write the final answer, which completes it. Do not call update_plan again for that.' : ''}${voltou.length ? ` You left out items the user added; they are back on the list: ${voltou.join('; ')}` : ''}`;
}

const diffDe = (a, b) => [[a, '-'], [b, '+']].flatMap(([t, s]) => (t ? t.replace(/\r?\n$/, '').split(/\r?\n/).map((l) => `${s} ${l}`) : [])).join('\n');
const txt = (description) => ({ type: 'string', description });
const P = { type: 'string' };

// le: não muda nada, então pode rodar em paralelo e sem aprovação dentro do projeto.
// interna: só mexe em coisa do próprio NewCodex (memória, plano); não pergunta e não precisa de foto.
// caminhos(args): onde mexe. mostra(args): o que o usuário vê antes de decidir.
// Skills, memória, plano e times acrescentam as deles aqui, em agente.mjs.
export const FERRAMENTAS = {
  read_file: {
    executa: le, le: true, caminhos: (a) => [a.path],
    mostra: (a) => tr`ler ${a.path}${a.offset > 1 ? tr` (linha ${a.offset})` : ''}`,
    descricao: 'Read a UTF-8 text file (first 1000 lines by default), or view an image or PDF.',
    parametros: { path: P, offset: { type: 'integer', description: 'First line, 1-based' }, limit: { type: 'integer' } },
    obrigatorios: ['path'],
  },
  list_dir: {
    executa: lista, le: true, caminhos: (a) => [a.path || '.'],
    mostra: (a) => tr`listar ${a.path || '.'}`,
    descricao: 'Show a directory as a tree.',
    parametros: { path: P, depth: { type: 'integer', description: 'Default 2' } },
    obrigatorios: [],
  },
  find_files: {
    executa: achaArquivos, le: true, caminhos: () => [],
    mostra: (a) => tr`achar ${a.glob}`,
    descricao: 'Find project files by path or name. Respects .gitignore.',
    parametros: { glob: txt('e.g. src/**/*.ts or *.md') },
    obrigatorios: ['glob'],
  },
  search: {
    executa: busca, le: true, caminhos: (a) => (a.path ? [a.path] : []),
    mostra: (a) => tr`buscar ${a.pattern}${a.path || a.glob ? tr` em ${[a.path, a.glob].filter(Boolean).join(' ')}` : ''}`,
    descricao: 'Search project file contents, line by line, with a JavaScript regex. Respects .gitignore.',
    parametros: { pattern: P, path: txt('Search only this file or directory'), glob: txt('Limit to matching files'), context: { type: 'integer', description: 'Lines around each match, max 10' }, ignore_case: { type: 'boolean' } },
    obrigatorios: ['pattern'],
  },
  apply_patch: {
    executa: aplicaPatch, edita: true, livre: 'patch',
    caminhos: (a) => patch.le(a.patch).flatMap((o) => [o.path, o.destino].filter(Boolean)),
    mostra: (a) => tr`editar ${[...new Set(patch.le(a.patch).map((o) => o.path))].join(', ')}\n${a.patch}`,
    descricao: `Edit one or more files atomically. Input is the raw patch, no JSON:
*** Begin Patch
*** Update File: path
@@ optional enclosing function or class
 unchanged context line
-removed line
+added line
*** Add File: path
+every line of the new file
*** Delete File: path
*** End Patch
Give about 3 context lines around each change. "*** Move to: path" after an Update File line renames it.`,
  },
  edit_file: {
    executa: edita, edita: true, caminhos: (a) => [a.path],
    mostra: (a) => tr`editar ${a.path}\n${diffDe(a.old_text, a.new_text)}`,
    descricao: 'Replace old_text with new_text in a file. old_text must match exactly and be unique unless replace_all.',
    parametros: { path: P, old_text: P, new_text: P, replace_all: { type: 'boolean' } },
    obrigatorios: ['path', 'old_text', 'new_text'],
  },
  write_file: {
    executa: escreve, edita: true, caminhos: (a) => [a.path],
    mostra: (a) => tr`escrever ${a.path}\n${diffDe('', a.content)}`,
    descricao: 'Create a file, or replace the whole content of a file you have already read.',
    parametros: { path: P, content: P },
    obrigatorios: ['path', 'content'],
  },
  move_file: {
    executa: move, edita: true, caminhos: (a) => [a.from, a.to],
    mostra: (a) => tr`mover ${a.from} para ${a.to}`,
    descricao: 'Move or rename a file or directory, binary files included. Never overwrites.',
    parametros: { from: P, to: P }, obrigatorios: ['from', 'to'],
  },
  copy_file: {
    executa: copia, edita: true, caminhos: (a) => [a.from, a.to],
    mostra: (a) => tr`copiar ${a.from} para ${a.to}`,
    descricao: 'Copy a file or directory. Never overwrites.',
    parametros: { from: P, to: P }, obrigatorios: ['from', 'to'],
  },
  delete_file: {
    executa: apaga, edita: true, caminhos: (a) => [a.path],
    mostra: (a) => tr`apagar ${a.path}`,
    descricao: 'Delete one file or one empty directory.',
    parametros: { path: P }, obrigatorios: ['path'],
  },
  shell: {
    executa: shell, caminhos: () => [], perigo: (a) => perigoso(a.command),
    // Um vão enorme no meio empurraria para fora da tela a parte que você precisa ver antes de aprovar.
    mostra: (a) => `$ ${a.command.replace(/\s{60,}/g, (v) => tr`\n… ${v.length} espaços e linhas em branco …\n`)}`,
    descricao: `Run a ${SHELL} command in the project directory, e.g. tests, builds, git. No stdin. After timeout_s (default 120, max 28800) it goes on in the background. Waiting costs nothing: for a job whose result you need next, set it high.`,
    parametros: { command: P, timeout_s: { type: 'integer' }, background: { type: 'boolean', description: 'Return at once and keep it running: a watcher, a long job while you do other work, and always for a server (not Start-Process or &, whose children survive the stop)' } },
    obrigatorios: ['command'],
  },
  background_command: {
    executa: async (a, ctx) => { const { novo, estado } = await ctx.processos.le(a, ctx); return `${resume(novo.trimEnd(), visivel(ctx.inteiro)) || '(no new output)'}\n${estado}`; },
    interna: true, caminhos: () => [],
    mostra: (a) => tr`${a.stop ? tr`parar` : a.wait_s ? tr`esperar` : tr`ler`} comando ${a.id}`,
    descricao: 'Wait for, read or stop a command that shell left running in the background: returns its new output and state. Before the final answer, stop what the user did not ask to keep running.',
    parametros: { id: txt('e.g. c1'), wait_s: { type: 'integer', description: 'Wait up to this long for it to end' }, stop: { type: 'boolean' } },
    obrigatorios: ['id'],
  },
  // O programa em si não muda nada, por isso `interna`: cada chamada que ele faz passa pelas próprias conferências, em agente.mjs.
  // sozinha: não pergunta, mas também não roda junto das vizinhas, porque pode mudar o que elas leem.
  run_program: {
    executa: ({ code }, ctx) => ctx.programa(code), interna: true, sozinha: true, livre: 'code', caminhos: () => [],
    mostra: (a) => tr`programa\n${a.code}`,
    descricao: `Run a program that calls other tools; only what it prints comes back. Input is raw JavaScript, no JSON, with top-level await. It has only tools.<name>(args) for the tools here, tools.<namespace>.<name>(args) for MCP tools, text(value) to print and sleep(ms).
const files = (await tools.find_files({ glob: 'src/**/*.js' })).split('\\n').filter(Boolean);
for (const path of files) if ((await tools.read_file({ path })).includes('TODO')) text(path);
Use it when a loop, filter or join over several calls gives a smaller result, or for a long series of similar calls. Call tools directly when one or two calls are enough or each result needs judgement. Load MCP tools found through tool search first. Results are whole strings, but the JSON of an MCP tool comes already parsed; a search that finds nothing returns ''. A failed call throws, but shell does not throw for a failing command: check the [exit code N] at the end. When changing many things, check each result and stop at the first unexpected one.`,
  },
  update_plan: {
    executa: planeja, le: true, caminhos: () => [],
    mostra: (a) => tr`plano\n${a.steps.map((s) => `${{ completed: '✔', in_progress: '▸' }[s?.status] ?? '·'} ${s?.step}`).join('\n')}`,
    // Medido em 161 conversas: 41 de 52 vinham sozinhas, e 17 só para riscar o último item. O harness risca esse.
    descricao: 'Record the task list of long work with several deliverables. Call it in the same step as your next tool calls, never alone. When you give the final answer, the step in progress is marked completed for you: do not call it just for that. Send every step each time; at most one in_progress.',
    parametros: { note: txt('On long work: one decision, constraint or rejected approach to keep, with why'), steps: { type: 'array', items: { type: 'object', properties: { step: P, status: { type: 'string', enum: ESTADOS } }, required: ['step', 'status'], additionalProperties: false } } },
    obrigatorios: ['steps'],
  },
};

/** Confere os argumentos do modelo contra o esquema declarado antes de usar qualquer um deles. */
export function validaArgs(nome, bruto) {
  const f = Object.hasOwn(FERRAMENTAS, nome) ? FERRAMENTAS[nome] : null;
  if (!f) throw new Error(`unknown tool: ${nome}`);
  if (f.livre) return { [f.livre]: String(bruto) };
  const dados = JSON.parse(bruto || '{}');
  const args = {};
  for (const [k, { type }] of Object.entries(f.parametros)) {
    const v = dados?.[k];
    if (v === undefined || v === null) {
      if (f.obrigatorios.includes(k)) throw new Error(`missing argument ${k}${nome === 'shell' && dados?.id ? '; to follow a background command, call the tool background_command' : ''}`);
    } else if (type === 'integer' ? !Number.isInteger(v) : type === 'array' ? !Array.isArray(v) : typeof v !== type) {
      throw new Error(`argument ${k} must be ${type}`);
    } else args[k] = v;
  }
  return args;
}

/** Neste fluxo a API exige as ferramentas agrupadas em um namespace. */
export const espaco = (name, description, nomes) => ({
  type: 'namespace',
  name,
  description,
  tools: nomes.map((n) => [n, FERRAMENTAS[n]]).map(([nome, f]) => (f.livre ? { type: 'custom', name: nome, description: f.descricao } : {
    type: 'function',
    name: nome,
    description: f.descricao,
    strict: Boolean(f.estrita), // medido em 923 chamadas reais: só a de criar agentes vinha com campo faltando ou trocado
    parameters: { type: 'object', properties: f.parametros, required: f.obrigatorios, additionalProperties: false },
  })),
});
