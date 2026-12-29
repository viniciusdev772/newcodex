// Pastas acrescentadas à conversa (/add-dir, --add-dir): contam como parte do projeto. Como a pasta atual, valem para o processo inteiro:
// é uma conversa por vez, e os subagentes dela trabalham nas mesmas. A pasta atual continua sendo a principal, e nada aqui a muda.
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { tr } from '../idioma.mjs';
import { PASTA } from '../provedores/auth.mjs';
import { contemPastaPessoal } from './fotos.mjs';

let lista = [];

/** [{ pasta, real }]: como a pessoa escreveu e o lugar de verdade, sem ligações. */
export const pastas = () => lista;
export const usaPastas = (novas = []) => { lista = [...novas]; };

export function contem(raiz, alvo) {
  const rel = path.relative(raiz, alvo);
  return rel !== '..' && !rel.startsWith(`..${path.sep}`) && !path.isAbsolute(rel);
}

/** A pasta acrescentada de que este caminho faz parte, só pelo texto; undefined se for da pasta atual, ou de nenhuma. */
export function pastaDe(caminho) {
  const alvo = path.resolve(caminho);
  return contem(process.cwd(), alvo) ? undefined : lista.find((p) => contem(p.pasta, alvo) || contem(p.real, alvo));
}

/** A raiz deste caminho entre as do projeto. O que está fora de todas fica com a pasta atual. */
export function raizDoCaminho(caminho) {
  const p = pastaDe(caminho);
  return !p ? process.cwd() : contem(p.pasta, path.resolve(caminho)) ? p.pasta : p.real;
}

/** Como se escreve daqui, com "/". Em outro disco do Windows não há caminho relativo: fica o inteiro. */
export const daqui = (p) => path.relative(process.cwd(), p).replaceAll('\\', '/');

/** Confere uma pasta que a pessoa quer acrescentar e devolve { pasta, real }, ou lança dizendo por que não. `base` é onde ela escreveu. */
export function examina(texto, { base = process.cwd(), tem = lista } = {}) {
  const limpo = texto.trim().replace(/^(["'])(.*)\1$/, '$2');
  if (!limpo) throw new Error(tr`Diga qual pasta: /add-dir ../outro-projeto`);
  const pasta = path.resolve(base, limpo.replace(/^~(?=$|[\\/])/, () => os.homedir()));
  let real;
  try {
    real = fs.realpathSync.native(pasta);
    if (!fs.statSync(real).isDirectory()) real = null;
  } catch { real = undefined; }
  if (real === undefined) throw new Error(tr`Não achei a pasta ${pasta}.`);
  if (real === null) throw new Error(tr`${pasta} é um arquivo, e não uma pasta.`);
  const atual = fs.realpathSync.native(process.cwd());
  if (path.dirname(real) === real) throw new Error(tr`${pasta} é a raiz do disco: tudo nele passaria a contar como projeto. Escolha a pasta do outro projeto.`);
  if (contemPastaPessoal(real) || contem(real, casa())) throw new Error(tr`${pasta} é a sua pasta pessoal, ou está acima dela: seus outros arquivos passariam a contar como projeto. Escolha a pasta do outro projeto.`);
  if (contem(real, nossa()) || contem(nossa(), real)) throw new Error(tr`${pasta} guarda o login e as conversas do NewCodex, e não pode fazer parte de um projeto.`);
  if (real === atual || contem(atual, real)) throw new Error(tr`${pasta} já faz parte do projeto.`);
  if (contem(real, atual)) throw new Error(tr`${pasta} está acima da pasta do projeto, que ficaria dentro dela. Para trabalhar em tudo, abra o NewCodex lá: newcodex -C "${pasta}"`);
  const dona = tem.find((p) => contem(p.real, real));
  if (dona) throw new Error(tr`${pasta} já está na conversa, por ${dona.pasta}.`);
  const dentro = tem.find((p) => contem(real, p.real));
  if (dentro) throw new Error(tr`${pasta} contém ${dentro.pasta}, que já está na conversa. Tire aquela antes: /add-dir`);
  return { pasta, real };
}
const casa = () => { try { return fs.realpathSync.native(os.homedir()); } catch { return os.homedir(); } };
const nossa = () => { try { return fs.realpathSync.native(PASTA); } catch { return PASTA; } };

/**
 * As pastas guardadas com uma conversa, conferidas antes de valerem de novo. `valem` são as que levam ao mesmo lugar de quando você as aprovou;
 * `mudaram`, [{ pasta, motivo, nova }]: `nova` é o que ela é hoje, se ainda serve, e só entra se você disser que sim.
 */
export function confereSalvas(salvas) {
  const [valem, mudaram] = [[], []];
  for (const s of Array.isArray(salvas) ? salvas : []) {
    if (typeof s?.pasta !== 'string' || typeof s.real !== 'string') continue;
    try {
      const nova = examina(s.pasta, { tem: valem });
      if (nova.real === s.real) valem.push(nova); else mudaram.push({ pasta: s.pasta, nova, motivo: tr`${s.pasta} agora leva a ${nova.real}` });
    } catch (e) { mudaram.push({ pasta: s.pasta, motivo: e.message }); }
  }
  return { valem, mudaram };
}

// ---------- o que o modelo fica sabendo ----------

export const TITULO = '# Folders of this project';
/** Só o fato, para uma mensagem nossa. Vazio se nunca houve nenhuma. */
export function relato(jaDisse) {
  if (!lista.length) return jaDisse ? `${TITULO}\nThe user removed the added folders. Only the current directory is part of the project now.` : '';
  return `${TITULO}
Besides the current directory, the user added these folders to the project. The same rules apply there for reading and editing, and find_files and search without a path cover them too:
${lista.map((p) => `- ${p.pasta}${daqui(p.pasta) === p.pasta.replaceAll('\\', '/') ? '' : ` (from here: ${daqui(p.pasta)})`}`).join('\n')}
The shell still starts in the current directory. run_before copies only the current project, without these folders.`;
}
