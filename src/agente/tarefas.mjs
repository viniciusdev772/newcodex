// A lista de tarefas é dos dois: o agente a escreve com update_plan, e a pessoa acrescenta, risca e tira itens com /todo.
// O modelo manda a lista inteira a cada vez e pode esquecer um item dela; o que a pessoa pôs volta até estar feito.

const MARCA = '[task list]';
const VERBOS = { poe: 'added', feito: 'marked as done', tira: 'removed' };
const igual = (a, b) => a.trim().toLowerCase().replace(/\s+/g, ' ') === b.trim().toLowerCase().replace(/\s+/g, ' ');

/** A lista do modelo mais o que a pessoa pôs e ele deixou de fora. */
export const comSeus = (passos, seus = []) => [...passos, ...seus.filter((s) => !passos.some((p) => igual(p.step, s))).map((step) => ({ step, status: 'pending' }))];

/** Itens da pessoa que ainda não foram feitos. */
export const seusAbertos = (passos, seus) => seus.filter((s) => !passos.some((p) => igual(p.step, s) && p.status === 'completed'));

/** Só falta o item em andamento? Com a resposta final dada, ele está feito, e o modelo não precisa de uma chamada só para dizer isso. */
export const soFaltaEste = (plano) => { const abertos = (plano ?? []).filter((p) => p.status !== 'completed'); return abertos.length === 1 && abertos[0].status === 'in_progress'; };

/** Aplica mudanças da pessoa, [['poe' | 'feito' | 'tira', texto]], e devolve { plano, seus }. */
export function mudaTarefas({ plano, seus }, mudancas) {
  let passos = plano ?? [];
  for (const [verbo, texto] of mudancas) {
    seus = seus.filter((s) => !igual(s, texto));
    if (verbo === 'poe') { if (!passos.some((p) => igual(p.step, texto) && p.status !== 'completed')) passos = [...passos.filter((p) => !igual(p.step, texto)), { step: texto, status: 'pending' }]; seus = [...seus, texto]; }
    else if (verbo === 'feito') passos = passos.map((p) => (igual(p.step, texto) ? { ...p, status: 'completed' } : p));
    else passos = passos.filter((p) => !igual(p.step, texto));
  }
  return { plano: passos.length ? passos : null, seus };
}

/** O aviso que conta ao modelo. Fica no histórico, e é dele que o registro relê a lista ao retomar. */
export const avisaTarefas = (mudancas) => `${MARCA} The user changed the task list:
${mudancas.map(([v, t]) => `- ${VERBOS[v]}: ${t.replace(/\s+/g, ' ')}`).join('\n')}
Do what was added as part of the work, not when the current request is only a question. Do not do what was removed or is already done. Keep these items, with the same text, in the next update_plan, and mark each one completed when it is.`;

export function tarefasEm(t, registro) {
  if (!t.startsWith(MARCA)) return null;
  const mudancas = [...t.matchAll(/^- (added|marked as done|removed): (.+)$/gm)].map(([, v, texto]) => [Object.keys(VERBOS).find((k) => VERBOS[k] === v), texto]);
  return mudaTarefas(registro, mudancas);
}
