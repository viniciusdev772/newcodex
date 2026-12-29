// run_before: roda um comando no código como ele era antes do pedido, numa cópia à parte. É o que separa "isto já falhava" de um palpite,
// e o que mostra que um teste novo falha sem a correção. O projeto não é tocado: a cópia sai da foto que o /undo já guarda.
import { randomUUID } from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import { tr } from '../idioma.mjs';
import { PASTA } from '../provedores/auth.mjs';
import { apagaCopia, citaPasta, ligaDependencias } from './copias.mjs';
import { dentro, perigoso, shell } from './ferramentas.mjs';
import { pastas } from './pastas.mjs';

export { apagaCopia };

export const COPIAS = path.join(PASTA, 'antes');

/** O projeto de que as cópias saem, como um comando o citaria. */
export const citaProjeto = (comando, fotos) => citaPasta(comando, [fotos.git.cwd, process.cwd()].flatMap((p) => [p, fs.realpathSync.native(p)]));

/** Cópias de um NewCodex que morreu no meio, com o .env junto. As ligações saem antes, como em apagaCopia. */
export function varreAntigas(idade = 7 * 864e5) {
  if (!fs.existsSync(COPIAS)) return;
  const ligacoes = (dir) => fs.readdirSync(dir, { withFileTypes: true }).flatMap((e) => (e.isSymbolicLink() ? [path.join(dir, e.name)] : e.isDirectory() ? ligacoes(path.join(dir, e.name)) : []));
  for (const n of fs.readdirSync(COPIAS)) {
    const p = path.join(COPIAS, n);
    try { if (Date.now() - fs.statSync(p).mtimeMs > idade) apagaCopia(p, ligacoes(p)); } catch { /* em uso por outro terminal */ }
  }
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
    ligaDependencias({ topo, pasta, ignorados: await fotos.ignorados(), ligacoes });
    for (const c of com) {
      const para = path.join(pasta, path.relative(fs.realpathSync.native(topo), path.join(fs.realpathSync.native(path.dirname(path.resolve(c))), path.basename(c))));
      if (!para.startsWith(pasta + path.sep)) throw new Error(`${c} is outside the project`); // nunca escrever fora da cópia
      fs.mkdirSync(path.dirname(para), { recursive: true });
      fs.rmSync(para, { force: true }); // se antes era uma ligação, a cópia escreveria no lugar para onde ela aponta
      fs.copyFileSync(c, para);
    }
    return await fn({ pasta, cwd: path.join(pasta, path.relative(fs.realpathSync.native(topo), fs.realpathSync.native(process.cwd()))), ligacoes });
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
  const longe = com.find((c) => !dentro(c, fotos.git.cwd));
  if (citaProjeto(command, fotos)) throw new Error('not run: the command names the folder of the project itself, where the code is the current one. Use paths relative to the current directory.');
  if (longe) throw new Error(`${longe} is in an added folder. The copy has only the current project, so "with" cannot take it`);
  return naCopia(fotos, antes, async ({ cwd, ligacoes }) => {
    const saida = await shell({ command, timeout_s }, { sinal, ui, chamada, inteiro, pasta: cwd });
    return `[This ran on a temporary copy of the code as it was before the current request${com.length ? `, with your current ${com.join(', ')}` : ''}.${ligacoes.length ? ' Installed dependencies are shared with the project; a workspace package of this repository is the old one, like the rest of the copy.' : ''} Build output and other ignored files are not in it.${pastas().length ? ' Neither are the folders the user added: a relative path to one of them does not exist here, and an absolute one is the current version.' : ''} Compare which checks fail, not only the exit code.]\n${saida}`;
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
