// Modo plano: o agente só lê, apresenta um plano e espera você decidir como implementar.
import { LIDER } from './equipe.mjs';

export const MODO = 'Plan mode is';
export const PLANEJAR = `${MODO} ON. Investigate and design; do not change files or anything else until the user approves a plan.
- Read the code the change touches, its callers and its tests. Settle by reading what reading can settle; ask the user only about choices that are theirs.
- When you know what to do, call present_plan once. Write the plan in the user's language: the goal in one line, the approach and why, the changes file by file, the risks, and how the result will be checked. Say which parts are independent of each other and which files each one needs, since the user may hand them to a team. Keep it as short as the task allows.
- For a question that needs no change, just answer it.`;
export const IMPLEMENTAR = `${MODO} OFF. You can change files again.`;

const CONTROLE = /[;&|<>`$(){}\n]/;
const LEITURA = /^\s*(git\s+(status|log|diff|show|blame|ls-files)|ls|dir|cat|type|pwd|get-childitem|get-content|rg|grep|findstr|tree)(\s|$)/i;
/** Comando que claramente só lê: no modo plano, com o automático ligado, dispensa pergunta. Na dúvida, pergunta. */
export const soLe = (comando) => LEITURA.test(comando) && !CONTROLE.test(comando) && !/\s(--output|--ext-diff|--textconv|--pre|-o)\b/i.test(comando);

export const FERRAMENTAS_PLANO = {
  present_plan: {
    interna: true, caminhos: () => [],
    mostra: (a) => `apresentar o plano\n${a.plan}`,
    descricao: 'Plan mode only: show the finished plan to the user, who approves it, asks for changes, or hands it to a team of sub-agents.',
    parametros: { plan: { type: 'string', description: 'Markdown' } },
    obrigatorios: ['plan'],
    async executa({ plan }, { sessao, opcoes, vigia, sinal }) {
      if (!opcoes.planejando) return 'Plan mode is off. Carry out the request directly.';
      if (!opcoes.ui.aprovaPlano) { vigia.negou = true; return 'Nobody can approve it in this non-interactive session. Write the plan as your final answer and stop.'; }
      const { acao, texto } = await opcoes.ui.aprovaPlano(sinal, plan);
      if (acao === 'nao') {
        vigia.negou = true; // parar para conversar sobre o plano é legítimo
        return `The user did not approve this plan. ${texto ? `They said: ${texto}\nRevise it and call present_plan again.` : 'Ask what they want different, and stay in plan mode.'}`;
      }
      Object.assign(opcoes, opcoes.normal, { planejando: false });
      sessao.registro.aprovado = plan;
      const extra = texto ? `\nThey added: ${texto}` : '';
      if (acao !== 'time') return `The user approved the plan. Implement all of it now, then check the result.${extra}`;
      sessao.liberadas.add('spawn_agents'); // já escolheu o time; perguntar de novo seria repetir a pergunta
      return `The user approved the plan and wants a team of sub-agents to implement it, led by you. Use the tools of the "team" namespace.${extra}\n\n${LIDER}`;
    },
  },
};
