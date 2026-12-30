// Um programa num terminal de verdade, sem módulo nativo: no Windows pelo ConPTY (pty.cs, compilado pelo PowerShell que já vem nele); no
// Linux e no macOS pelo python3 (pty.py) ou pelo `script`. Sem nada disso, vai por pipes, e quem abriu fica sabendo.
import { spawn, spawnSync } from 'node:child_process';
import { StringDecoder } from 'node:string_decoder';
import path from 'node:path';
import { SHELL, mata } from './ferramentas.mjs';

const WINDOWS = process.platform === 'win32';
const em64 = (s) => Buffer.from(s).toString('base64');
const de64 = (s) => Buffer.from(s, 'base64');
/** Como o programa lê o teclado, medido no próprio terminal. OCULTO: espera uma linha sem mostrar o que se digita, como fazem os pedidos de senha. */
export const [LINHA, OCULTO, TECLA] = [0, 1, 2];

const responde = (cmd, args) => spawnSync(cmd, args, { stdio: 'ignore', timeout: 10_000, windowsHide: true }).status === 0;
let [achado, porque] = [];
/** 'conpty', 'python', 'script' ou 'pipe'. Olha uma vez só, na primeira vez que alguém precisa. */
export function meio() {
  // No macOS sem as ferramentas de desenvolvimento, /usr/bin/python3 só abre uma janela que pede para instalá-las.
  const python = () => (process.platform !== 'darwin' || responde('xcode-select', ['-p'])) && responde('python3', ['-I', '-c', 'import fcntl, pty, termios']);
  achado ??= WINDOWS ? 'conpty' : python() ? 'python' : responde('script', ['-q', ...(process.platform === 'darwin' ? ['/dev/null', 'true'] : ['-c', 'true', '/dev/null'])]) ? 'script' : 'pipe';
  return achado;
}

/** Como o `shell`, mas com alguém no teclado: sem -NonInteractive. */
const noPowerShell = (comando) => `${SHELL}.exe -NoLogo -NoProfile -EncodedCommand ${Buffer.from(`$ProgressPreference='SilentlyContinue'\n${comando}\nif (-not $?) { if ($LASTEXITCODE) { exit $LASTEXITCODE }; exit 1 }`, 'utf16le').toString('base64')}`;

function ajudante(qual, env) {
  if (qual === 'python') return spawn('python3', ['-I', path.join(import.meta.dirname, 'pty.py')], { env, stdio: 'pipe', detached: true });
  const dele = { ...env, NEWCODEX_PTY: path.join(import.meta.dirname, 'pty.cs'), NEWCODEX_PSMODULEPATH: env.PSModulePath ?? '' };
  delete dele.PSModulePath; // aberto de dentro do pwsh 7, o 5.1 acharia os módulos do outro
  return spawn('powershell.exe', ['-NoProfile', '-NonInteractive', '-Command', '$ErrorActionPreference="Stop"; Add-Type -Path $env:NEWCODEX_PTY; [Pty]::Laco()'], { env: dele, windowsHide: true, stdio: 'pipe' });
}

/** Pelo pty.py ou pty.cs. Rejeita se o terminal não abriu. */
function porAjudante(qual, { comando, pasta, colunas, linhas, env, aoDado, aoModo, aoRecusar, aoSair }) {
  const { promise, resolve, reject } = Promise.withResolvers();
  const p = ajudante(qual, env);
  const texto = new StringDecoder('utf8');
  let [resto, pronto, saiu, erro] = ['', false, false, ''];
  const manda = (l) => { if (!saiu) p.stdin.write(`${l}\n`); };
  const relogio = setTimeout(() => { if (!pronto) { mata(p); fim(); } }, 30_000);
  const fim = (codigo) => {
    if (saiu) return;
    saiu = true;
    clearTimeout(relogio);
    p.stdin.end();
    if (pronto) aoSair(codigo); else reject(new Error(erro.trim().split('\n')[0].trim().slice(0, 200) || 'no answer'));
  };
  p.stdin.on('error', () => {});
  p.stderr.setEncoding('utf8').on('data', (d) => { erro = (erro + d).slice(0, 2000); });
  p.on('error', (e) => { erro ||= e.message; fim(); }).on('close', () => fim());
  p.stdout.setEncoding('latin1').on('data', (d) => {
    const ls = (resto + d).split('\n');
    resto = ls.pop();
    for (const l of ls) {
      const dados = l.slice(2).trimEnd();
      switch (l[0]) {
        case 'i': pronto = true; resolve({ tipo: qual, manda: (t) => manda(`t ${em64(t)}`), tecla: (t) => manda(`k ${em64(t)}`), tamanho: (colunas, linhas) => manda(`s ${colunas} ${linhas}`), mata: () => { manda('m'); setTimeout(() => { if (!saiu) { mata(p); fim(); } }, 4000).unref(); } }); break;
        case 'd': aoDado(texto.write(de64(dados))); break;
        case 'e': aoModo(Number(dados)); break;
        case 'r': aoRecusar(); break;
        case 'f': fim(Number(dados)); break;
        case 'x': erro = de64(dados).toString(); fim(); break;
        default: // nada nosso
      }
    }
  });
  manda(`i ${colunas} ${linhas} ${em64(pasta)} ${em64(WINDOWS ? noPowerShell(comando) : comando)}`);
  return promise;
}

/** Sem ajudante: o `script` dá um terminal, mas não diz como o programa lê; um pipe nem terminal é. */
function direto(qual, { comando, pasta, colunas, linhas, env, aoDado, aoSair }) {
  const comTamanho = `stty cols ${colunas} rows ${linhas} 2>/dev/null; ${comando}`;
  const [cmd, args] = WINDOWS ? [SHELL, ['-NoProfile', '-OutputFormat', 'Text', '-EncodedCommand', Buffer.from(comando, 'utf16le').toString('base64')]] : qual === 'pipe' ? ['bash', ['-c', comando]]
    : ['script', process.platform === 'darwin' ? ['-q', '/dev/null', 'bash', '-c', comTamanho] : ['-qfe', '-c', comTamanho, '/dev/null']];
  const { promise, resolve, reject } = Promise.withResolvers();
  const p = spawn(cmd, args, { cwd: pasta, env, windowsHide: true, detached: !WINDOWS, stdio: 'pipe' });
  let saiu = false;
  const manda = (t) => { if (!saiu) p.stdin.write(qual === 'pipe' ? t.replaceAll('\r', '\n') : t); };
  const fim = (codigo) => { if (saiu) return; saiu = true; aoSair(codigo); };
  p.stdin.on('error', () => {});
  p.on('error', (e) => { saiu = true; reject(e); }).on('spawn', () => resolve({ tipo: qual, porque, manda, tecla: manda, tamanho() {}, mata: () => mata(p) }));
  for (const s of [p.stdout, p.stderr]) s.setEncoding('utf8').on('data', (d) => aoDado(qual === 'pipe' ? d.replaceAll('\n', '\r\n') : d));
  p.on('close', (c, s) => fim(c ?? (s ? 137 : undefined))).on('exit', (c) => setTimeout(fim, 500, c ?? 137)); // um filho dele pode segurar o pipe para sempre
  return promise;
}

/**
 * Abre `comando`. Devolve { tipo, manda, tecla, tamanho, mata }: `manda` é recusado se o programa está lendo sem mostrar; `tecla` vai sempre;
 * `tamanho(colunas, linhas)` redimensiona (só com conpty e python).
 * `como` força um meio, para os testes.
 */
export async function abre(opcoes, como = meio()) {
  const o = { ...opcoes, env: { ...process.env, TERM: 'xterm-256color', ...opcoes.env } };
  for (const n of ['COLUMNS', 'LINES']) delete o.env[n]; // do terminal em que o NewCodex está, não deste
  if (como === 'conpty' || como === 'python') try { return await porAjudante(como, o); } catch (e) { porque = e.message; achado = como = 'pipe'; } // Windows antigo, ou Add-Type proibido
  return direto(como, o);
}
