// Sem permissões (/bypass): nada pede licença à pessoa. O que abriria uma pergunta passa por aqui, e o modelo fica sabendo que não deve pedir licença por
// escrito. O ask_user fica de fora: ele é para escolhas sobre o trabalho, e vale em qualquer modo.

export const PERMISSAO = 'Permission mode:';
/** Só vale se o modelo souber: os prompts mandam confirmar o que é difícil de desfazer, e ele pediria licença no texto. Tira a licença, não o escopo. */
export const SEM_PERGUNTAS = `${PERMISSAO} no approvals. The user turned every approval off. This replaces every instruction to ask for permission, confirm or wait for approval before an action.
- Do all of what they asked, including the steps that delete, overwrite, publish or work outside the project, without stopping to ask whether you may.
- ask_user still works, for a choice about the work that is theirs. Permission to do what they already asked is not such a choice.
- Only the approvals are gone. Do what was asked and nothing beyond it, look at what a destructive command will reach before running it, and leave alone what one of their rules or hooks blocks.`;
export const COM_PERGUNTAS = `${PERMISSAO} normal again. Approvals work as usual.`;

/** O modo plano fica de fora: nele nada muda até a pessoa aprovar o plano. */
export const semPerguntas = (opcoes) => !opcoes?.planejando && Boolean(opcoes?.bypass?.());

/** Abre uma pergunta com `abre(sinal)`. Devolve undefined se ela não deve ser feita, também quando a pessoa liga o /bypass com ela aberta. */
export async function pergunta(opcoes, sinal, abre) {
  if (semPerguntas(opcoes)) return undefined;
  const dispensa = new AbortController();
  const esquece = opcoes?.aoMudarPermissao?.(() => { if (semPerguntas(opcoes)) dispensa.abort(); });
  try {
    return await abre(sinal ? AbortSignal.any([sinal, dispensa.signal]) : dispensa.signal);
  } catch (e) {
    if (sinal?.aborted || !dispensa.signal.aborted) throw e;
    return undefined;
  } finally { esquece?.(); }
}
