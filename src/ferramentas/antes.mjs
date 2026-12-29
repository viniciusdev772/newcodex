// run_before: roda um comando no código como ele era antes do pedido, numa cópia à parte. É o que separa "isto já falhava" de um palpite,
// e o que mostra que um teste novo falha sem a correção. O projeto não é tocado: a cópia sai da foto que o /undo já guarda.
import { randomUUID } from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import { tr } from '../idioma.mjs';
import { PASTA } from '../provedores/auth.mjs';
import { dentro, perigoso, shell } from './ferramentas.mjs';

export const COPIAS = path.join(PASTA, 'antes');
/** Dependências: caras de instalar, e ninguém as gera a partir do código. O que um build escreve não entra: a versão antiga escreveria por cima da sua. */
export const DEPENDENCIAS = /(^|\/)(node_modules|\.venv|venv|vendor|bower_components|Pods)\/$/;

/** Apaga a cópia. As ligações saem antes, uma a uma: seguir uma delas apagaria as dependências de verdade. */
export function apagaCopia(pasta, ligacoes) {
  for (const l of ligacoes) { try { fs.unlinkSync(l); } catch { try { fs.rmdirSync(l); } catch { /* confere abaixo */ } } }
  if (ligacoes.some((l) => fs.lstatSync(l, { throwIfNoEntry: false }))) return false;
  fs.rmSync(pasta, { recursive: true, force: true, maxRetries: 5, retryDelay: 200 });
  return true;
}

/** Monta uma cópia do projeto como estava na foto, com as dependências ligadas, chama `fn({ pasta, cwd, ligacoes })` e apaga a cópia. `com`: arquivos a levar como estão agora. */
export async function naCopia(fotos, foto, fn, { com = [], ui } = {}) {
  const topo = fotos.git.cwd;
  const pasta = path.join(COPIAS, randomUUID().slice(0, 8));
  const ligacoes = [];
  let sobrou = false;
  try {
    fs.mkdirSync(pasta, { recursive: true, mode: 0o700 });
    await fotos.copia(foto, pasta);
    for (const f of await fotos.ignorados()) {
      const [de, para] = [path.join(topo, f), path.join(pasta, f)];
      if (DEPENDENCIAS.test(f)) {
        fs.mkdirSync(path.dirname(para), { recursive: true });
        const l = para.replace(/[\\/]$/, '');
        fs.symlinkSync(de.replace(/[\\/]$/, ''), l, 'junction'); // junção: no Windows não pede administrador
        ligacoes.push(l);
      } else if (/(^|\/)\.env[^/]*$/.test(f)) { fs.mkdirSync(path.dirname(para), { recursive: true }); fs.copyFileSync(de, para); }
    }
    for (const c of com) {
      const para = path.join(pasta, path.relative(topo, path.resolve(c)));
      fs.mkdirSync(path.dirname(para), { recursive: true });
      fs.copyFileSync(c, para);
    }
    return await fn({ pasta, cwd: path.join(pasta, path.relative(topo, process.cwd())), ligacoes });
  } finally {
    try { sobrou = !apagaCopia(pasta, ligacoes); } catch { sobrou = true; }
    if (sobrou) ui?.aviso?.(tr`não consegui apagar a cópia temporária em ${pasta}`);
  }
}

async function executa({ command, with: com = [], timeout_s }, { sessao, turno, sinal, ui, chamada, inteiro }) {
  const dono = sessao.pai ?? sessao;
  const { antes } = dono.turnoAtual ?? turno ?? {};
  if (!antes) throw new Error('there is no snapshot of the code before this request, so there is nothing to compare with');
  const { fotos } = dono;
  if (fotos.pontual) throw new Error('not available in the home folder: only the files you edited are in the snapshot');
  for (const c of com) if (typeof c !== 'string' || !dentro(c) || !fs.statSync(c, { throwIfNoEntry: false })?.isFile()) throw new Error(`"with" takes existing files of the project: ${c}`);
  return naCopia(fotos, antes, async ({ cwd, ligacoes }) => {
    const saida = await shell({ command, timeout_s }, { sinal, ui, chamada, inteiro, pasta: cwd });
    return `[This ran on a temporary copy of the code as it was before the current request${com.length ? `, with your current ${com.join(', ')}` : ''}.${ligacoes.length ? ' Installed dependencies are shared with the project; a workspace package linked inside them is the current one.' : ''} Build output and other ignored files are not in it. Compare which checks fail, not only the exit code.]\n${saida}`;
  }, { com, ui });
}

export const FERRAMENTAS_ANTES = {
  run_before: {
    executa, caminhos: () => [], perigo: (a) => perigoso(a.command),
    mostra: (a) => tr`rodar no código de antes: ${a.command}${a.with?.length ? tr` (com ${a.with.join(', ')} de agora)` : ''}`,
    descricao: 'Run a command on a temporary copy of the code as it was before the current request. Use it before saying that a failure already existed, and to prove a new test: with "with" set to the test files, it should fail on the old code. The project is not touched. Use relative paths.',
    parametros: { command: { type: 'string' }, with: { type: 'array', items: { type: 'string' }, description: 'Files to take as they are now, e.g. the test you wrote' }, timeout_s: { type: 'integer' } },
    obrigatorios: ['command'],
  },
};
