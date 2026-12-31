// Modo plano: o agente só lê, apresenta um plano e espera você decidir como implementar. E as perguntas com opções, em qualquer modo.
import { LIDER, texto } from './equipe.mjs';
import { AUSENTE } from './objetivo.mjs';
import { tr } from '../idioma.mjs';

export const MODO = 'Plan mode is';
export const PLANEJAR = `${MODO} ON. Investigate and design; do not change files or anything else until the user approves a plan.
- Read the code the change touches, its callers and its tests. Settle by reading what reading can settle; ask the user, with ask_user, only about choices that are theirs.
- When you know what to do, call present_plan once. Write the plan in the user's language: the goal in one line, the approach and why, the changes file by file, the risks, and how the result will be checked. Say which parts are independent of each other and which files each one needs, since the user may hand them to a team. Keep it as short as the task allows.
- For a question that needs no change, just answer it.`;
export const IMPLEMENTAR = `${MODO} OFF. You can change files again.`;

const CONTROLE = /[;&|<>`$(){}\n]/;
const LEITURA = /^\s*(git\s+(status|log|diff|show|blame|ls-files)|ls|dir|cat|type|pwd|get-childitem|get-content|rg|grep|findstr|tree)(\s|$)/i;
/** Comando que claramente só lê: no modo plano, com o automático ligado, dispensa pergunta. Na dúvida, pergunta. */
export const soLe = (comando) => LEITURA.test(comando) && !CONTROLE.test(comando) && !/\s(--output|--ext-diff|--textconv|--pre|-o)\b/i.test(comando);

const SOZINHO = 'Take the safest reversible option, go on with the work, and say in the final answer what you chose.';
function confereQuestoes(questoes) {
  if (questoes.length < 1 || questoes.length > 4) throw new Error('send 1 to 4 questions');
  for (const q of questoes) {
    if (!texto(q?.question)) throw new Error('each question needs "question"');
    if (!Array.isArray(q.options) || q.options.length < 2 || q.options.length > 6 || !q.options.every((o) => texto(o?.label))) throw new Error('each question needs 2 to 6 "options", each with a "label"');
    if (new Set(q.options.map((o) => o.label)).size < q.options.length) throw new Error('the labels of a question must be different from each other');
    if ([q.header, ...q.options.flatMap((o) => [o.detail, o.preview])].some((t) => (t ?? '') !== '' && typeof t !== 'string')) throw new Error('"header", "detail" and "preview" must be text');
  }
}
const recuada = (t) => t.replace(/\s+$/, '').split('\n').map((l) => `      ${l}`).join('\n');
const questaoPorExtenso = (q) => `${q?.question}\n${(q?.options ?? []).map((o) => `  - ${o?.label}${o?.detail ? `: ${o.detail}` : ''}${typeof o?.preview === 'string' && o.preview.trim() ? `\n${recuada(o.preview)}` : ''}`).join('\n')}`;
/** As linhas "-> " são lidas em outros lugares (ata.mjs, blocos.mjs). `r` é { escolhas, texto, nota }; sem nada, a pessoa deixou com o agente. */
const respondida = (q, r) => `${q.question}\n-> ${[...r.escolhas ?? [], ...(r.texto ? [r.texto] : [])].join('; ') || 'You decide.'}${r.nota ? `\n   Their note: ${r.nota}` : ''}`;

export const FERRAMENTAS_PLANO = {
  ask_user: {
    interna: true, caminhos: () => [],
    mostra: ({ questions: qs }) => tr`perguntar ${qs.map((q) => q?.question).join(' · ')}\n${qs.map(questaoPorExtenso).join('\n')}`,
    descricao: `Ask the user 1 to 4 questions with options, in one dialog, and wait for the answers. When they did not ask you to, use it for a choice that is theirs and that the request, the project or an obvious default does not settle, rather than to confirm what they already asked. Send related questions together. The dialog may be all they read: say in each question what you found and what it is about. Put the option you would pick first. They can also write their own answer, add a note or leave it to you, so those need no option.`,
    parametros: { questions: { type: 'array', items: { type: 'object', properties: {
      header: { type: 'string', description: 'its tab, up to 12 characters' },
      question: { type: 'string' },
      multiple: { type: 'boolean', description: 'more than one option can be chosen' },
      options: { type: 'array', items: { type: 'object', properties: {
        label: { type: 'string', description: '1 to 5 words' }, detail: { type: 'string', description: 'one line: what it implies' }, recommended: { type: 'boolean' },
        preview: { type: 'string', description: 'for options to compare by eye: ASCII layout, code or diagram, up to 12 lines' },
      }, required: ['label'], additionalProperties: false } },
    }, required: ['question', 'options'], additionalProperties: false } } },
    obrigatorios: ['questions'],
    async executa({ questions }, { opcoes, sinal, chamada }) {
      confereQuestoes(questions);
      if (!opcoes.ui.perguntaUsuario) return `Nobody can answer in this session. ${SOZINHO}`;
      const respostas = questions.map(() => undefined); // a tela preenche à medida que a pessoa responde
      const ditas = () => questions.flatMap((q, i) => (respostas[i] ? [respondida(q, respostas[i])] : []));
      const longe = opcoes.paciente ? AbortSignal.timeout((opcoes.ausente ?? AUSENTE) * questions.length) : null; // num objetivo, quem não responde está longe
      try {
        await opcoes.ui.perguntaUsuario(longe ? AbortSignal.any([sinal, longe]) : sinal, questions, respostas, chamada);
      } catch (e) {
        if (sinal.aborted || !longe?.aborted) throw e;
        opcoes.ui.aviso(tr`ninguém respondeu à pergunta; o agente decide pelo mais seguro e conta no fim`);
        return [...ditas(), `The user is away and did not answer the rest. ${SOZINHO}`].join('\n');
      }
      return questions.map((q, i) => respondida(q, respostas[i] ?? {})).join('\n');
    },
  },
  present_plan: {
    interna: true, caminhos: () => [],
    mostra: (a) => tr`apresentar o plano\n${a.plan}`,
    descricao: 'Plan mode only: show the finished plan to the user, who approves it, asks for changes, or hands it to a team of sub-agents.',
    parametros: { plan: { type: 'string', description: 'Markdown' } },
    obrigatorios: ['plan'],
    async executa({ plan }, { sessao, opcoes, vigia, sinal }) {
      if (!opcoes.planejando) return 'Plan mode is off. Carry out the request directly.';
      if (!opcoes.ui.aprovaPlano) { vigia.negou = true; return 'Nobody can approve it in this non-interactive session. Write the plan as your final answer and stop.'; }
      const conselho = await sessao.conselhoDoPlano?.(plan, sinal); // /advisor plan: antes de você ver, e uma vez por pedido
      if (conselho) return conselho;
      const { acao, texto } = await opcoes.ui.aprovaPlano(sinal, plan);
      if (acao === 'nao') {
        vigia.negou = true; // parar para conversar sobre o plano é legítimo
        return `The user did not approve this plan. ${texto ? `They said: ${texto}\nRevise it and call present_plan again.` : 'Ask what they want different, and stay in plan mode.'}`;
      }
      Object.assign(opcoes, opcoes.normal, { planejando: false });
      sessao.registro.aprovado = plan;
      const extra = texto ? `\nThey added: ${texto}` : '';
      if (acao === 'compacta') opcoes.compactaAntes = true;
      if (acao !== 'time') return `The user approved the plan. Implement all of it now, then check the result.${extra}`;
      sessao.liberadas.add('spawn_agents'); // já escolheu o time; perguntar de novo seria repetir a pergunta
      return `The user approved the plan and wants a team of sub-agents to implement it, led by you. Use the tools of the "team" namespace.${extra}\n\n${LIDER}`;
    },
  },
};
