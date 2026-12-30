// O programa de um convidado: abrir sem janela, achar no Windows, guardar o fim dos erros e encerrar com os filhos.
import { spawn } from 'node:child_process';
import fs from 'node:fs';
import path from 'node:path';
import { limpa, mata } from '../ferramentas/ferramentas.mjs';
import { tr } from '../idioma.mjs';

const WINDOWS = process.platform === 'win32';
const vivos = new Set();
process.on('exit', () => { for (const f of vivos) mata(f); });

/** O arquivo de um comando, procurado no PATH como o shell faria. null se não há. */
export function acha(comando, env = process.env) {
  const nomes = WINDOWS && !path.extname(comando) ? (env.PATHEXT || '.COM;.EXE;.BAT;.CMD').split(';').map((e) => comando + e.toLowerCase()) : [comando];
  const pastas = /[\\/]/.test(comando) ? [''] : (env.PATH ?? env.Path ?? '').split(path.delimiter).filter(Boolean);
  for (const p of pastas) for (const n of nomes) {
    const alvo = p ? path.join(p, n) : path.resolve(n);
    const st = fs.statSync(alvo, { throwIfNoEntry: false });
    if (st?.isFile() && (WINDOWS || st.mode & 0o111)) return alvo;
  }
  return null;
}

/** No Windows, um .cmd só roda pelo cmd.exe, que releria os argumentos: vai entre aspas, e com aspas ou % dentro é recusado. */
function doCmd(alvo, args) {
  const ruim = args.find((a) => /["%\r\n]/.test(a));
  if (ruim !== undefined) throw new Error(tr`Não dá para passar este argumento a um .cmd: ${ruim.slice(0, 80)}`);
  return { programa: process.env.ComSpec || 'cmd.exe', args: ['/d', '/s', '/c', `"${[alvo, ...args].map((a) => `"${a}"`).join(' ')}"`], cru: true };
}

/** Abre e devolve { filho, erros(), saiu, fecha() }. `saiu` é uma promessa com o motivo. */
export function abre(comando, args, { env = process.env, cwd = process.cwd() } = {}) {
  const alvo = acha(comando, env);
  if (!alvo) throw new Error(tr`Não achei o programa "${comando}". Instale-o ou confira o PATH.`);
  const { programa, args: finais, cru } = WINDOWS && /\.(cmd|bat)$/i.test(alvo) ? doCmd(alvo, args) : { programa: alvo, args };
  const filho = spawn(programa, finais, { cwd, env, stdio: ['pipe', 'pipe', 'pipe'], windowsHide: true, detached: !WINDOWS, windowsVerbatimArguments: Boolean(cru) });
  vivos.add(filho);
  let erros = '';
  filho.stderr.on('data', (d) => { erros = (erros + d).slice(-4000); });
  filho.stdin.on('error', () => {}); // fechou no meio: quem conta é o `saiu`
  const saiu = new Promise((ok) => {
    filho.once('error', (e) => { vivos.delete(filho); ok(e.message); });
    filho.once('close', (codigo, por) => { vivos.delete(filho); ok(`${codigo ?? por}`); });
  });
  return { filho, saiu, erros: () => limpa(erros).trim(), fecha: () => { if (vivos.has(filho)) mata(filho); } };
}
