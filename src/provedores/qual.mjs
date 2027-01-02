// De quem é um modelo, pelo nome dele. Sem importar nada: todo módulo pode perguntar.

/** De uma conta do OpenCode da pessoa, com ele por motor: "@opencode/provedor/modelo". */
export const doOpenCode = (slug) => Boolean(slug?.startsWith('@opencode/'));
/** OpenRouter: todo modelo de lá é "autor/modelo"; os do ChatGPT e os da Anthropic nunca têm barra. */
export const deLa = (slug) => !doOpenCode(slug) && Boolean(slug?.includes('/'));
/** Claude pela assinatura da pessoa, com o Claude Code instalado por motor. */
export const daAssinatura = (slug) => Boolean(slug?.endsWith('@plan'));
/** Direto na API da Anthropic, com a chave da pessoa. */
export const daAnthropic = (slug) => !deLa(slug) && !daAssinatura(slug) && Boolean(slug?.startsWith('claude-'));
/** Sai da assinatura do ChatGPT. */
export const doPlano = (slug) => !doOpenCode(slug) && !deLa(slug) && !daAnthropic(slug) && !daAssinatura(slug);
/** Cobra em dólares, por uso. */
export const porUso = (slug) => deLa(slug) || daAnthropic(slug);
/**
 * Quem conta os tokens de um modelo: por onde ele é chamado e o tokenizador dele. Dois com o mesmo contador dão o mesmo número à mesma
 * conversa; trocar de um para outro muda o número, as ferramentas que vão junto e o raciocínio que atravessa.
 */
export const contador = (slug = '') => `${doOpenCode(slug) ? 'opencode' : deLa(slug) ? 'openrouter' : daAssinatura(slug) ? 'plan' : daAnthropic(slug) ? 'anthropic' : 'chatgpt'} ${slug.includes('claude-') ? 'claude' : doPlano(slug) || slug.includes('openai/') ? 'gpt' : slug}`;
