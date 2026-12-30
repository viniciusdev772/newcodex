// Os Claude em /model pela assinatura: quem responde é o Claude Code instalado, com o login dele. O modelo do NewCodex continua escolhido por
// baixo, para o que é do harness (/goal, /team, compactar).
import { tr } from '../idioma.mjs';
import { acha } from './processo.mjs';

const ESFORCOS = ['low', 'medium', 'high', 'xhigh', 'max'];
export const DO_CLAUDE_CODE = ['claude-opus-5-6', 'claude-sonnet-5-6'].map((slug) => ({ slug, esforcos: ESFORCOS, padrao: 'medium', peloClaudeCode: true }));

/** O escolhido, da configuração: { modelo, esforco } ou null. */
export function falanteDe(config) {
  const modelo = DO_CLAUDE_CODE.find((m) => m.slug === config?.modelo);
  return modelo ? { modelo, esforco: modelo.esforcos.includes(config.esforco) ? config.esforco : undefined } : null;
}
export const temClaudeCode = (quem) => Boolean(acha(quem?.comando ?? 'claude'));
export const semClaudeCode = () => tr`Para usar a assinatura do Claude, instale o Claude Code (npm install -g @anthropic-ai/claude-code), rode "claude" uma vez para entrar na sua conta e escolha de novo em /model.`;

/** Os convidados, com o Claude no modelo escolhido. */
export const comFalante = (convidados, f) => (f ? { ...convidados, claude: { tipo: 'claude', ...(convidados.claude?.tipo === 'claude' && convidados.claude), modelo: f.modelo.slug, esforco: f.esforco ?? f.modelo.padrao } } : convidados);

/** Um pedido da pessoa vira a mensagem dele: o texto todo, com o que foi colado, e as imagens. */
export function mensagemPara(nome, pedido) {
  if (typeof pedido === 'string') return { nome, texto: pedido };
  return { nome, texto: pedido.filter((p) => p.text).map((p) => p.text).join('\n\n'), imagens: pedido.filter((p) => p.type === 'input_image').map((p) => p.image_url) };
}
