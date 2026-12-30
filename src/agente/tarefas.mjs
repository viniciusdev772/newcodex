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

/**
 * O item de cada agente anda sozinho: em andamento quando ele começa, feito quando todos os daquele item terminam. Só quando o estado do
 * agente muda, para não desfazer o que o líder marcar depois. Devolve se mudou algo.
 */
export function marcaPeloTime(planos, agentes) {
  let mudou = false;
  for (const a of agentes) {
    const agora = a.estado === 'pronto' ? 'completed' : ['trabalhando', 'perguntou'].includes(a.estado) ? 'in_progress' : null;
    if (!a.item || !agora || a.marcou === agora) continue;
    a.marcou = agora;
    if (agora === 'completed' && agentes.some((o) => o.item === a.item && o.estado !== 'pronto')) continue;
    for (const p of planos.flatMap((x) => x ?? [])) if (igual(p.step, a.item) && p.status !== agora) { p.status = agora; mudou = true; }
  }
  return mudou;
}

/**
 * Que agentes estão em cada item (`por`, na ordem de `passos`) e quais não estão em nenhum (`fora`): só pelo `item` de cada um, nunca por
 * palpite. `limpo` é o mesmo tratamento que o texto dos itens recebeu.
 */
export function agentesPorItem(passos, agentes = [], limpo = (s) => s) {
  const por = passos.map((p) => agentes.filter((a) => a.item && igual(limpo(a.item), p.step)));
  const postos = new Set(por.flat());
  return { por, fora: agentes.filter((a) => !postos.has(a)) };
}

/** O modelo manda a lista de memória: "pendente" no item de um agente que já começou ou terminou é só atraso dele. */
export const semAtraso = (passos, agentes = []) => passos.map((p) => {
  const dele = p.status === 'pending' ? agentes.filter((a) => a.item && igual(a.item, p.step) && a.marcou) : [];
  return dele.length ? { ...p, status: dele.every((a) => a.estado === 'pronto') ? 'completed' : 'in_progress' } : p;
});

const PARADA = 6; // passos sem atualizar a lista até contar ao modelo como ela está
/**
 * O modelo faz o trabalho e esquece a lista, que é por onde a pessoa acompanha: em conversas reais ela ficou até 94 ações parada, ou em
 * 0/3 com dois agentes já prontos. Diz como ela está junto do resultado de uma ferramenta, ou '' se não é hora.
 * `turno` guarda { passo, listaEm, lembreiEm, prontos }; `prontos` é quantos agentes do time terminaram.
 */
export function lembraLista(turno, prontos = 0) {
  const { plano, passo = 0, listaEm = 0, lembreiEm = 0 } = turno;
  const terminou = prontos > (turno.prontos ?? 0);
  turno.prontos = prontos;
  if (!plano?.some((p) => p.status !== 'completed') || soFaltaEste(plano) || passo === listaEm) return '';
  if (!terminou && passo - Math.max(listaEm, lembreiEm) < PARADA) return '';
  turno.lembreiEm = passo;
  return `\n\n[harness] ${terminou ? 'An agent finished. ' : ''}The user follows the work by the task list, last updated ${passo - listaEm} steps ago: ${plano.map((p) => `[${p.status}] ${p.step}`).join('; ').slice(0, 1500)}. If it is behind, send update_plan together with your next calls.`;
}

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
