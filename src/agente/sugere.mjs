// Sugestões do seu próximo pedido, aceitas com Tab. O modelo lê o registro exato da conversa, não o histórico
// inteiro: custa pouco e não mexe na conexão (nem no cache) da conversa principal.
import { limpa } from '../ferramentas/ferramentas.mjs';
import { ultimosPassos } from './compacta.mjs';

const MAXIMO = 3;

export const SUGERIR = `You predict the next message a user will type to their coding agent. You are not the agent and you do not talk to the user: you write as the user.

Read the whole record first: what the user is really after, how they corrected the agent, what the last answer delivered, and what it left open, failed, or asked.

Choose, in this order:
1. The last answer asks the user something or waits for a decision: write the likeliest reply, then the other real option.
2. Something they asked for is missing, failed or was not verified, or the last answer admits a limitation: ask for exactly that.
3. Otherwise, the step this user would naturally take next toward their goal, judging by how their requests have progressed: put what was just made to use, cover the real case it does not handle yet, or build the next piece of the same thing.

Every suggestion must:
- come from the record and name the concrete thing (file, feature, error, option). If it would fit any other project, it is useless.
- be new: not something already done, already asked, or denied by the user. Read the code shown: if it already handles the case, do not ask for it.
- obey the limits the user set. If they said no tests, no libraries or "for now", do not suggest that thing.
- not push, publish, deploy, delete or spend money, unless the user already asked for that in this conversation.
- sound like this user: their language, length, tone, casing and spelling habits. One line, under 100 characters, ready to send.

Output one message per line, likeliest first: ${MAXIMO} lines when the record supports ${MAXIMO} different directions, fewer when it does not. Do not pad with weak ones. No numbering, quotes or comments. When files were created or changed there is always a next step, even if this request is complete. Output only NONE when the user just asked a question that is fully answered, or said they are done.`;

const meio = (t, max) => (t.length <= max ? t : `${t.slice(0, max / 3)}\n[...]\n${t.slice((-max * 2) / 3)}`);

/** O que o modelo recebe: a ficha, o fim da conversa com o código e as saídas, as preferências e a resposta que você acabou de ler. */
export function contexto(registro, { historico = [], memorias = [], ultima = '', planejando = false } = {}) {
  const passos = ultimosPassos(historico, 24, 2400, 12_000);
  return [registro.ficha('(not needed here)'),
    passos && `# The latest steps, with the code written and what commands printed\n${passos}`,
    memorias.length && `# Lasting preferences of the user\n${memorias.map((m) => `- ${m.descricao}`).join('\n')}`,
    planejando && 'The agent is in plan mode: it only reads and proposes until the user approves a plan.',
    `# The agent's last answer, which the user is reading now\n${meio(ultima, 6000)}`,
    'Write the user\'s next message.'].filter(Boolean).join('\n\n');
}

const igual = (s) => s.toLowerCase().normalize('NFD').replace(/[^\p{L}\p{N}]+/gu, ' ').trim();
// Fala de assistente, ou recusa em forma de frase: não é algo que você digitaria.
const NAO_E_USUARIO = /^(none|nenhum[ao]?|nada|n\/a|user:|usuário:|(claro|certo|entendi|perfeito)[,!.] |(posso|quer que eu|gostaria que eu|se quiser|vou|i can|i'll|would you like|let me|sure[,!])(?!\p{L}))/iu;

/** Linhas prontas para oferecer. Descarta o que o modelo errou: repetido, comprido, numerado, em voz de assistente. */
export function aproveita(texto, pedidos = []) {
  const vistos = new Set(pedidos.map(igual));
  const saida = [];
  for (const crua of limpa(texto).split('\n')) {
    const l = crua.replace(/^\s*(?:[-*•]|\d+[.)])\s+/, '').trim().replace(/^(["“'`])(.*)["”'`]$/, '$2').replace(/\s+/g, ' ').trim();
    const chave = igual(l);
    if (!chave || l.length > 160 || /^[/!]/.test(l) || NAO_E_USUARIO.test(l) || vistos.has(chave)) continue; // "/" e "!" viram comando
    vistos.add(chave);
    saida.push(l);
    if (saida.length === MAXIMO) break;
  }
  return saida;
}
