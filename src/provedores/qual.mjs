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
