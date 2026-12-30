// Tarefas de horas: trabalhar até cumprir, com você longe do teclado. Cada regra responde a uma reclamação recorrente
// de r/codex e r/ClaudeAI: parar no meio, perguntar de madrugada, derivar do pedido e dormir junto com o computador.
import { spawn } from 'node:child_process';

export const AUSENTE = 180_000; // sem resposta a uma aprovação por este tempo, o objetivo segue sem ela
export const CHECAGENS = 12; // conferências por objetivo; sem teto, um conferente exigente demais nunca encerraria
const A_CADA = 40; // passos entre um lembrete do pedido e outro

const MARCA = '# Goal mode';
export const abreObjetivo = (texto) => `${MARCA}
The user set the goal below and is probably away. Work on it until all of it is done and verified.
- First list every deliverable as its own step with update_plan, and keep it current. Use its "note" for what must survive hours of work: decisions, constraints, approaches you ruled out and why.
- Do not stop to report progress or to ask. When a choice belongs to the user, take the safest reversible option, record it as a note, and tell them at the end.
- If one item is blocked, record what blocks it and go on with the others. Come back to it before finishing.
- Stay inside the goal. Extra investigation, refactors and features are not progress.
- Verify each piece when you finish it, not only at the end.
- An independent check compares the goal with what you did before the work is accepted.

# Goal
${texto}`;
export const FECHA_OBJETIVO = `${MARCA} is over.`;
export const PAUSA_OBJETIVO = `${MARCA} is paused. Do only what the user asks now; do not resume the goal unless they ask.`;
/** O que uma mensagem nossa muda no registro: { objetivo, pausado }, ou null se não fala disso. */
export function objetivoEm(t, { objetivo, pausado }) {
  if (t === FECHA_OBJETIVO) return { objetivo: null, pausado: null };
  if (t === PAUSA_OBJETIVO) return { objetivo: null, pausado: objetivo ?? pausado };
  return t.startsWith(`${MARCA}\n`) ? { objetivo: t.slice(t.indexOf('\n# Goal\n') + 8), pausado: null } : null;
}

export const CONFERIR = `You check whether a coding agent finished what it was asked to do. You did not do the work, and you cannot run anything: judge by the record. Give your own verdict from the evidence. Do not guess what someone else would conclude or how your verdict will be checked.

Compare the goal, item by item, with the files changed, the commands and their exit codes, and the last answer.
- A claim without evidence in the record is not done. A failing or missing check of something that can be checked is not done.
- Ask only for what the goal states or plainly requires. Never add requirements, polish or tests of your own.
- A later message from the user changes the goal. If they asked to stop or to take it as it is, that is what counts: DONE.
- Something only the user can provide or decide (access, credentials, an approval, a choice that cannot be undone) is blocked, not missing.

First line, one word: DONE, MISSING or BLOCKED. BLOCKED only when everything that is not blocked is done.
Then, for MISSING or BLOCKED, one line per item: what it is, and the evidence that it is missing or what blocks it.`;

/** Primeira linha da conferência. Resposta fora do formato conta como falta: encerrar errado é o defeito mais caro. */
export function veredito(texto) {
  const [primeira = '', ...resto] = texto.trim().split('\n');
  const estado = /^\W*(DONE|MISSING|BLOCKED)\b/i.exec(primeira)?.[1].toLowerCase() ?? 'missing';
  return { estado, itens: resto.join('\n').trim() || (estado === 'missing' ? primeira.replace(/^\W*MISSING\W*/i, '').trim() : '') };
}

const duracao = (ms) => { const m = Math.round(ms / 60_000); return m < 60 ? `${m} min` : `${Math.floor(m / 60)}h${String(m % 60).padStart(2, '0')}`; };

/** De tempos em tempos, o pedido volta para perto do fim da conversa: longe demais, o modelo deixa de segui-lo. */
export function lembrete(passos, { tarefa, plano, notas = [], ms }) {
  if (!passos || passos % A_CADA) return null;
  const abertos = (plano ?? []).filter((p) => p.status !== 'completed').map((p) => p.step);
  return [`[harness] Checkpoint: ${passos} steps, ${duracao(ms)} on this task. It is still:`,
    tarefa.length > 2000 ? `${tarefa.slice(0, 1500)}\n[...]\n${tarefa.slice(-500)}` : tarefa,
    abertos.length && `Open steps: ${abertos.join('; ').slice(0, 1500)}`,
    notas.length && `Your notes:\n${notas.slice(-12).map((n) => `- ${n}`).join('\n')}`,
    'Is what you are doing now required by it? If not, drop it and return to the task. The user\'s limits and the project instructions still apply.'].filter(Boolean).join('\n');
}

/**
 * O prazo é a primeira palavra do comando, colada: "2h", "1h30" ou "90min" -> { ms, texto }. Por extenso é parte do pedido:
 * "3 horas de vídeo" virava prazo, e o agente recebia só "de vídeo".
 */
export function comPrazo(texto) {
  const m = texto.match(/^(?:(\d+)h(\d+)?|(\d+)min)(?=\s|$)\s*/i);
  const ms = m ? (Number(m[1] ?? 0) * 60 + Number(m[2] ?? m[3] ?? 0)) * 60_000 : 0;
  return ms ? { ms, texto: texto.slice(m[0].length) } : { texto };
}

/**
 * Impede o Windows de suspender por inatividade; a tela ainda apaga. Devolve a função que libera.
 * O pedido vale enquanto o processo auxiliar vive, e ele morre junto com o NewCodex: a entrada dele fecha.
 */
// ponytail: só Windows. Fechar a tampa ou apertar o botão ainda suspende; isso é configuração de energia do usuário.
export function seguraSono() {
  if (process.platform !== 'win32') return () => {};
  const p = spawn('powershell', ['-NoProfile', '-NonInteractive', '-Command', `$t=Add-Type -PassThru -Name E -Namespace NewCodex -MemberDefinition '[DllImport("kernel32.dll")] public static extern uint SetThreadExecutionState(uint f);'
if ($t::SetThreadExecutionState([uint32]"0x80000001") -eq 0) { exit 1 }
[Console]::Out.WriteLine('acordado'); [Console]::In.ReadToEnd() | Out-Null`], { windowsHide: true, stdio: ['pipe', 'pipe', 'ignore'] });
  p.on('error', () => {});
  p.stdin.on('error', () => {});
  p.unref();
  p.stdin.unref?.();
  p.stdout.unref?.();
  const libera = () => p.stdin.end();
  libera.processo = p;
  return libera;
}
