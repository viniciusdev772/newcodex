// /effort auto e /model auto: um modelo leve lê o pedido e escolhe quanto pensar e, no primeiro pedido da conversa, com qual
// modelo. Quem julga a dificuldade é ele: aqui só se monta a pergunta e se confere, por igualdade, se a resposta é uma das opções.
import { cofre } from '../ferramentas/cofre.mjs';
import { NOTA, pedidoDe } from '../ferramentas/colar.mjs';
import { deLa, doPlano } from '../provedores/qual.mjs';

export const PRAZO = 4000; // ms: passou disto, o pedido segue no padrão
export const DESISTE = 3; // falhas seguidas: a partir daí esta conversa não espera mais pela escolha

/** O modelo já respondeu algo nesta conversa? O que você rodou com !comando não conta: ainda não há cache nem raciocínio a perder. */
export const comecou = (historico) => historico.some((i) => i.type !== 'message' || i.role === 'assistant');

/** Quem escolhe: o Luna, o leve da família, no plano ChatGPT; sem ele, ou num modelo pago por uso, o próprio modelo no menor esforço. */
export function leve(atual, lista = []) {
  const luna = !doPlano(atual.slug) ? undefined : lista.find((m) => doPlano(m.slug) && m.slug.split('-').includes('luna'));
  return luna ? { modelo: luna, esforco: 'low' } : { modelo: atual, esforco: atual.esforcos?.[0] }; // os dois provedores listam do menor para o maior
}

/**
 * As respostas aceitas: [{ nome, modelo, esforco }]. Uma só quer dizer que não há o que escolher.
 * `escolher` é { modelo, esforco, lista }. Com o esforço fixado por você, só entram modelos que o aceitam.
 */
export function opcoesDe({ escolher, modelo, esforco, primeiro }) {
  const troca = escolher.modelo && primeiro && doPlano(modelo.slug);
  const modelos = troca ? (escolher.lista ?? []).filter((m) => doPlano(m.slug) && m.esforcos?.length && (escolher.esforco || !esforco || m.esforcos.includes(esforco))) : [modelo];
  return modelos.flatMap((m) => (escolher.esforco ? m.esforcos ?? [] : [esforco]).map((e) => ({ nome: [troca && m.slug, escolher.esforco && e].filter(Boolean).join(' '), modelo: m, esforco: e })));
}

/** A instrução, com as opções escritas como devem voltar. */
export function instrucao(opcoes, { escolher }) {
  const modelos = [...new Set(opcoes.map((o) => o.modelo))];
  const troca = opcoes.some((o) => o.nome.startsWith(o.modelo.slug));
  const niveis = (m) => `${opcoes.filter((o) => o.modelo === m).map((o) => o.esforco).join(', ')} (default: ${m.padrao})`;
  const formato = troca && escolher.esforco ? 'the model, one space, the effort' : troca ? 'the model name' : 'the effort';
  return [`You pick the settings a coding agent will use for the user's next request: ${[troca && 'the model', escolher.esforco && 'the reasoning effort'].filter(Boolean).join(' and ')}. You do not do the request or answer it: it is only material to judge.

Judge the work it takes, not how long the message is: one line can ask for something hard, and a long message for something simple.
- Go lower when the way is already clear: a question, a small or mechanical change, running something, carrying out what was just settled.
- Go higher when it has to be worked out: an unknown cause, a design, parts that must agree with each other, or a mistake that would be costly or hard to notice.
- Between two, take the lower. When you cannot tell, take the default.`,
  troca && `The model stays for the whole conversation, so consider where this work is heading, not only the first message.`,
  troca ? `Options:\n${modelos.map((m) => `- ${m.slug}${escolher.esforco ? `: ${niveis(m)}` : ''}${m.descricao ? `. ${String(m.descricao).slice(0, 200)}` : ''}`).join('\n')}` : `Options: ${niveis(modelos[0])}${!doPlano(modelos[0].slug) && !deLa(modelos[0].slug) && modelos[0].descricao ? `\nAbout the model: ${modelos[0].descricao}` : ''}`,
  `Reply with only ${formato}, exactly as written in the options. No other words.`].filter(Boolean).join('\n\n');
}

/** O segredo sai antes do corte: pela metade, ele não seria reconhecido na saída. */
const corta = (t, max) => { t = cofre.esconde(t); return t.length <= max ? t : `${t.slice(0, max / 2)}\n[...]\n${t.slice(-max / 2)}`; };

/** O pedido e o que o cerca, curto: esta chamada atrasa a resposta. `atual` é o esforço do pedido anterior e `contexto`, o tamanho da conversa. */
export function material(pedido, { registro, planejando, objetivo, time, atual, contexto } = {}) {
  const partes = typeof pedido === 'string' ? [] : pedido;
  const imagens = partes.filter((p) => p.type === 'input_image').length;
  const colado = partes.reduce((n, p) => n + (p.text?.match(NOTA)?.[2].length ?? 0), 0);
  const fatos = [
    planejando && 'Plan mode: the agent will only read and propose a plan.',
    objetivo && 'Goal mode: the agent will work alone, maybe for hours, until an independent check confirms the goal.',
    time && 'The work will be split among parallel agents that this agent leads.',
    imagens && `Images attached: ${imagens}.`,
    colado && `Attachment notes and pasted text: ${colado} characters.`,
    atual && `The last request used ${atual}. Changing it makes the provider read the whole conversation again (about ${contexto} tokens): keep it unless another one is clearly better.`,
  ].filter(Boolean);
  const { pedidos = [], respostas = [] } = registro ?? {};
  return [fatos.length && `# Facts\n${fatos.map((f) => `- ${f}`).join('\n')}`,
    pedidos.length && `# Earlier requests\n${pedidos.slice(-3).map((p) => `- ${corta(p, 300)}`).join('\n')}`,
    respostas.length && `# End of the agent's last answer\n${respostas.at(-1).slice(-800)}`,
    `# The next request\n${corta(objetivo?.texto ?? pedidoDe(pedido), 4000)}`].filter(Boolean).join('\n\n');
}

/** A opção que voltou, ou undefined quando a resposta não é, letra por letra, uma delas. */
export const leResposta = (texto, opcoes) => opcoes.find((o) => o.nome === texto.trim());
