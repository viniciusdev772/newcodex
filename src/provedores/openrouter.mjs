// OpenRouter: login por OAuth PKCE, catálogo de modelos e Responses API.
// Docs: https://openrouter.ai/docs/guides/overview/auth/oauth.md e https://openrouter.ai/docs/api_reference/responses/overview.md
import { createHash, randomBytes } from 'node:crypto';
import path from 'node:path';
import { ESCOLHIDAS, textoDe } from '../agente/compacta.mjs';
import { cofre } from '../ferramentas/cofre.mjs';
import { FERRAMENTAS, limpa } from '../ferramentas/ferramentas.mjs';
import { abreNavegador, escuta, retorno } from '../mcp/mcp-login.mjs';
import { VERSAO } from '../versao.mjs';
import { arquivoDe, contaEmUso, gravaJson, leJson } from './auth.mjs';
import { eventos } from './rede.mjs';
import { local, tr } from '../idioma.mjs';

/** O resultado de uma ferramenta, com o contexto que restava ali, em milhares de tokens, se foi anotado (só para os Claude). */
export function comResta({ output, resta }) {
  if (resta === undefined) return output;
  const nota = `[context: about ${resta}k tokens left before this conversation is summarized]`;
  return Array.isArray(output) ? [...output, { type: 'input_text', text: nota }] : `${output}\n${nota}`;
}

const SITE = 'https://openrouter.ai';
const API = `${SITE}/api/v1`;
// ponytail: arquivo só do usuário, como o login do ChatGPT; cofre do sistema (DPAPI, Keychain) se os dois mudarem juntos.
// Cada conta da pessoa tem a sua chave: a do trabalho não paga o que é pessoal.
const arquivo = (conta = contaEmUso()) => arquivoDe(conta.id, 'openrouter');
const CREDITOS = `${SITE}/settings/credits`;
const PASSAGEIROS = ['rate_limit_exceeded', 'provider_overloaded', 'provider_unavailable', 'timeout', 'server'];

export { deLa } from './qual.mjs';
export const chave = (conta) => leJson(arquivo(conta)).key;
const sha = (t) => createHash('sha256').update(t).digest('hex');
/** Páginas da sua chave no site. O endereço leva o hash dela, nunca a chave. */
export const paginas = () => ({ ajustes: `${SITE}/keys/${sha(chave())}`, registros: `${SITE}/logs?api_key_hash=${sha(chave())}` });

// ---------- chamadas e erros ----------

export function erroDeLa({ error, error_type } = {}, status = Number(error?.code) || undefined, cabecalhos = new Headers(), key = chave()) {
  const meta = error?.metadata ?? {};
  const tipo = error_type ?? meta.error_type;
  const bruto = [error?.message ?? tr`erro desconhecido`, meta.provider_name && `[${meta.provider_name}]`, typeof meta.raw === 'string' && meta.raw.slice(0, 300)].filter(Boolean).join(' ');
  const texto = limpa(bruto).replaceAll(key || '\0', '***').slice(0, 600);
  const erro = (msg, extra) => Object.assign(new Error(msg), { status, code: tipo, ...extra });
  const falta = Number(cabecalhos.get('retry-after')) * 1000 || Math.max(0, Number(cabecalhos.get('x-ratelimit-reset')) - Date.now()) || 0;
  if (status === 401 || tipo === 'authentication') return erro(tr`O OpenRouter recusou a sua chave: ela foi revogada ou venceu. Conecte de novo com /openrouter ou "newcodex openrouter login".`);
  if (status === 402 || tipo === 'payment_required') {
    if (meta.limit_source === 'openrouter_in_flight_budget') return erro(`OpenRouter: ${texto}`, { temporario: true, espera: falta });
    return erro(meta.limit_source === 'openrouter_key_limit' ? tr`A chave do OpenRouter chegou ao limite de gasto dela. Mude em ${SITE}/keys` : tr`Créditos do OpenRouter insuficientes. Adicione em ${CREDITOS} (${texto})`);
  }
  if (status === 403 && meta.limit_usd !== undefined) {
    const volta = Date.parse(meta.resets_at ?? '');
    return erro(tr`Limite de gasto do OpenRouter atingido: ${texto}`, volta ? { limite: true, volta } : {});
  }
  if (status === 429 && cabecalhos.get('x-should-retry') !== 'false' && falta > 600_000) return erro(tr`Limite de pedidos do OpenRouter atingido: ${texto}`, { limite: true, volta: Date.now() + falta });
  if (tipo === 'context_length_exceeded' || /context.{0,12}(length|window)|prompt is too long|too many (input )?tokens/i.test(texto)) return erro(`OpenRouter: ${texto}`, { code: 'context_length_exceeded' });
  const temporario = cabecalhos.get('x-should-retry') !== 'false' && (PASSAGEIROS.includes(tipo) || status === 408 || status === 429 || status >= 500 || (!status && !tipo && error?.code === 'server_error'));
  if (status === 429 && temporario) return erro(tr`${meta.provider_name ? tr`o provedor ${limpa(meta.provider_name)}` : tr`o OpenRouter`} está limitando pedidos agora`, { temporario, espera: falta });
  return erro(`OpenRouter: ${[status && `HTTP ${status}`, texto].filter(Boolean).join(' ')}`, { temporario, espera: falta });
}

export async function chama(caminho, { corpo, sinal, conta } = {}) {
  const key = chave(conta);
  if (!key) throw new Error(tr`O OpenRouter não está conectado. Use /openrouter ou rode "newcodex openrouter login".`);
  const r = await fetch(API + caminho, {
    method: corpo ? 'POST' : 'GET', signal: sinal, redirect: 'error', // redirecionamento levaria a chave junto
    headers: { authorization: `Bearer ${key}`, 'content-type': 'application/json', 'user-agent': `newcodex/${VERSAO}` },
    ...(corpo && { body: JSON.stringify(cofre.paraFora(corpo)) }),
  });
  if (r.ok) return r;
  throw erroDeLa(await r.json().catch(() => ({})), r.status, r.headers, key);
}

// ---------- login ----------

/**
 * Abre a página de autorização e troca o código por uma chave da conta da pessoa.
 * `pedeCodigo` é o modo sem retorno ao navegador (SSH, contêiner): a página mostra o código, e ele é digitado no terminal.
 */
export async function entra({ sinal, avisa = () => {}, abre = abreNavegador, pedeCodigo } = {}) {
  const [verificador, state] = [randomBytes(32).toString('base64url'), randomBytes(32).toString('base64url')];
  const campos = { code_challenge: createHash('sha256').update(verificador).digest('base64url'), code_challenge_method: 'S256', key_label: 'NewCodex' };
  const pagina = (extra) => `${SITE}/auth?${new URLSearchParams({ ...campos, ...extra })}`;
  let code;
  if (pedeCodigo) code = (await pedeCodigo(pagina())).trim();
  else {
    const srv = await escuta(0);
    try {
      const url = pagina({ callback_url: `http://localhost:${srv.address().port}/callback`, state });
      const volta = retorno(srv, state, {}, AbortSignal.any([sinal, AbortSignal.timeout(600_000)].filter(Boolean)));
      avisa(tr`Abrindo o OpenRouter no navegador. Ali você pode dar um limite de gasto à chave. Se não abrir, use este endereço:\n${url}`, url);
      abre(url);
      code = await volta;
    } finally {
      srv.close();
      srv.closeAllConnections();
    }
  }
  if (!code) throw new Error(tr`Login interrompido: faltou o código.`);
  const r = await fetch(`${API}/auth/keys`, {
    method: 'POST', headers: { 'content-type': 'application/json' }, redirect: 'error', signal: AbortSignal.any([sinal, AbortSignal.timeout(20_000)].filter(Boolean)),
    body: JSON.stringify({ code, code_verifier: verificador, code_challenge_method: 'S256' }),
  });
  const dados = await r.json().catch(() => ({}));
  if (!r.ok) throw new Error(tr`O OpenRouter não aceitou o código (${limpa(dados.error?.message ?? r.status).slice(0, 200)}). Ele vale 10 minutos e uma vez só; tente de novo.`);
  if (!/^[\x21-\x7e]+$/.test(dados.key ?? '')) throw new Error(tr`O OpenRouter respondeu sem uma chave válida.`);
  gravaJson(arquivo(), { key: dados.key });
}

/** Esquece a chave aqui. Revogar de verdade só no site: a API não deixa a chave apagar a si mesma. */
export function sai() {
  const { ajustes } = paginas();
  gravaJson(arquivo(), {});
  return ajustes;
}

/** Gasto e limite da chave, em dólares. */
export const situacao = async () => (await (await chama('/key', { sinal: AbortSignal.timeout(15_000) })).json()).data;

export const dolar = (n) => `US$ ${n.toLocaleString(local(), n >= 1 || !n ? { minimumFractionDigits: 2, maximumFractionDigits: 2 } : { maximumSignificantDigits: 2 })}`;
export const resumoDoGasto = (k) => [tr`Esta chave gastou ${dolar(k.usage_daily ?? 0)} hoje, ${dolar(k.usage_monthly ?? 0)} no mês e ${dolar(k.usage ?? 0)} ao todo.`,
  k.limit === null || k.limit === undefined ? tr`Sem limite de gasto.` : tr`Limite de ${dolar(k.limit)}; restam ${dolar(k.limit_remaining ?? 0)}.`,
  k.expires_at && tr`Vence em ${new Date(k.expires_at).toLocaleDateString(local())}.`, tr`Mudar o limite ou revogar: ${paginas().ajustes}`].filter(Boolean).join('\n');

// ---------- catálogo ----------

const lista = async (filtro, conta) => (await (await chama(`/models?${filtro}`, { conta, sinal: AbortSignal.timeout(20_000) })).json()).data;
const milhao = (p) => (Number(p) * 1e6).toLocaleString(local(), { maximumFractionDigits: 3 });

export function precoDe({ prompt, completion, request } = {}) {
  if (Number(prompt) < 0) return tr`preço do modelo que ele escolher`;
  if (!Number(prompt) && !Number(completion)) return Number(request) ? tr`${dolar(Number(request))} por chamada` : tr`grátis, com limite diário`;
  return tr`US$ ${milhao(prompt)}${Number(completion) ? ` / ${milhao(completion)}` : ''} por milhão`;
}

/** Modelos que aceitam ferramentas, do mais usado para o menos. Vazio sem login. */
export async function modelosDeLa(conta) {
  if (!chave(conta)) return [];
  return (await lista('supported_parameters=tools&sort=most-popular', conta)).filter((m) => !m.id.endsWith(':batch') && m.context_length >= 32_000).map((m) => {
    const niveis = m.reasoning?.supported_efforts;
    const esforcos = niveis === null ? ['low', 'medium', 'high'] : [...(niveis ?? [])].reverse(); // null: aceita qualquer um; ausente: não dá para escolher
    return {
      slug: m.id, contexto: m.top_provider?.context_length ?? m.context_length, esforcos,
      padrao: m.reasoning?.default_effort ?? (esforcos.includes('medium') ? 'medium' : esforcos[0]),
      imagens: Boolean(m.architecture?.input_modalities?.includes('image')), preco: precoDe(m.pricing),
    };
  });
}

export const modelosDeDecisao = async () => (await lista('output_modalities=decisions')).map((m) => ({ slug: m.id, preco: precoDe(m.pricing) }));

// ---------- tradução: a conversa em disco é a mesma para os dois provedores ----------

// Nem todo provedor atrás do OpenRouter entende namespace e ferramenta de texto livre: aqui tudo vira função comum.
export const nomePlano = (ns, nome) => {
  if (!ns?.startsWith('mcp_') || ns === 'mcp_resources') return nome;
  const t = `${ns}__${nome}`;
  return t.length <= 64 ? t : `${t.slice(0, 55)}_${sha(t).slice(0, 8)}`;
};

/** Numa função comum, o parâmetro que leva o texto livre: `patch` ou `code`. */
export const campoLivre = (nome) => (Object.hasOwn(FERRAMENTAS, nome) && FERRAMENTAS[nome].livre) || 'patch';

// ponytail: tudo vai inteiro em cada chamada, sem busca de ferramentas; `openrouter:tool_search` (beta) se um MCP enorme pesar.
export function achata(tools = []) {
  const volta = new Map();
  const planas = tools.flatMap((e) => {
    if (e.type === 'web_search') return [{ type: 'openrouter:web_search' }];
    return (e.tools ?? []).map(({ defer_loading, ...t }) => {
      const name = nomePlano(e.name, t.name);
      const livre = t.type === 'custom' && campoLivre(t.name);
      volta.set(name, { name: t.name, namespace: e.name, livre });
      if (!livre) return { ...t, name, strict: false }; // nem todo provedor aceita o modo estrito
      const description = t.description.replace(/Input is (?:the )?raw ([^\n:.]+?), no JSON\b/, (_, oque) => `Put the raw ${oque === 'patch' ? 'patch text' : oque} in \`${livre}\``);
      return { type: 'function', name, description, strict: false,
        parameters: { type: 'object', properties: { [livre]: { type: 'string', ...(livre === 'code' && { description: 'The raw JavaScript program' }) } }, required: [livre], additionalProperties: false } };
    });
  });
  return { planas, volta };
}

const jsonValido = (t) => { try { JSON.parse(t); return t; } catch { return JSON.stringify({ invalid_json: t }); } };

/** Do histórico para lá. O que só um provedor ou modelo entende (raciocínio cifrado, compactação) não atravessa. */
export function paraLa(itens, modelo) {
  const openai = /^~?openai\//.test(modelo.slug);
  const semImagem = (c) => (Array.isArray(c) && modelo.imagens === false ? c.map((p) => (p.type === 'input_image' ? { type: 'input_text', text: '[image omitted: this model cannot see images]' } : p)) : c);
  // Só conta o pedido que vem depois das instruções: a cópia da conversa de um subagente começa por mensagens do usuário.
  let [instruido, comecou] = [false, false];
  return itens.flatMap(({ de, em, claude, soma, visto, ...i }) => { // `em`: a hora, só para a pessoa
    if (de) return de === modelo.slug ? [i] : [];
    if (i.type === 'message') {
      if (i.role === 'assistant') { const content = textoDe(i.content); return content ? [{ type: 'message', role: 'assistant', content }] : []; }
      if (i.role === 'user') { comecou ||= instruido; return [{ type: 'message', role: 'user', content: semImagem(i.content) }]; }
      instruido = true;
      comecou ||= textoDe(i.content).startsWith(ESCOLHIDAS); // o que vem depois já é conversa: o rótulo fica junto dela
      // No meio da conversa, vários provedores juntariam esta mensagem às instruções do começo: perderia o lugar e o cache.
      return [comecou && !openai ? { type: 'message', role: 'user', content: `<harness>\n${textoDe(i.content)}\n</harness>` } : { type: 'message', role: 'developer', content: i.content }];
    }
    if (i.type === 'function_call') return [{ type: i.type, call_id: i.call_id, name: nomePlano(i.namespace, i.name), arguments: jsonValido(i.arguments || '{}') }];
    if (i.type === 'custom_tool_call') return [{ type: 'function_call', call_id: i.call_id, name: i.name, arguments: JSON.stringify({ [campoLivre(i.name)]: i.input }) }];
    if (i.type?.endsWith('tool_call_output') || i.type === 'function_call_output') return [{ type: 'function_call_output', call_id: i.call_id, output: semImagem(comResta(i)) }];
    return [];
  });
}

/** De lá para o histórico. `de` marca o que só volta para o mesmo modelo. */
function paraCa(i, volta, slug) {
  if (i.type === 'message') return { type: 'message', role: 'assistant', status: 'completed', content: (i.content ?? []).map((c) => (c.type === 'output_text' ? { type: c.type, text: c.text, annotations: [] } : c)) };
  if (i.type !== 'function_call') return { ...i, de: slug };
  const { livre, ...nomes } = volta.get(i.name) ?? { name: i.name };
  if (!livre) return { type: i.type, call_id: i.call_id, arguments: i.arguments, ...nomes };
  let input = i.arguments;
  try { input = String(JSON.parse(i.arguments)[livre] ?? ''); } catch { /* o erro da ferramenta explica ao modelo */ } // sem o campo, "undefined" rodaria como um programa que dá certo
  return { type: 'custom_tool_call', call_id: i.call_id, input, ...nomes };
}

/** Uma resposta, com os mesmos eventos da OpenAI. `itens` é a conversa inteira: esta API não guarda nada. */
export async function* pede({ prompt_cache_key, tools, ...corpo }, itens, sinal, modelo, conta) {
  const { planas, volta } = achata(tools);
  const r = await chama('/responses', { sinal, conta, corpo: {
    ...corpo, stream: true, input: paraLa(itens, modelo),
    ...(tools && { tools: planas }),
    ...(prompt_cache_key && { session_id: prompt_cache_key }), // mantém a conversa no mesmo provedor, onde está o cache
    ...(/^~?anthropic\//.test(modelo.slug) && { cache_control: { type: 'ephemeral' } }), // nos outros o cache é automático
  } });
  let raciocinio; // resumo ou texto cru: mostra só o que vier primeiro
  for await (const e of eventos(r.body)) {
    if (e.type === 'response.failed') throw erroDeLa(e.response);
    if (e.type === 'error') throw erroDeLa({ error: e.error ?? e });
    if (/^response\.reasoning(_summary)?_text\.delta$/.test(e.type)) {
      raciocinio ??= e.type;
      if (raciocinio === e.type) yield { ...e, type: 'response.reasoning_summary_text.delta' };
    } else if (e.type === 'response.output_item.added') yield { ...e, item: { ...paraCa(e.item, volta, modelo.slug), id: e.item.id } };
    else if (e.type === 'response.output_item.done') yield { ...e, item: paraCa(e.item, volta, modelo.slug) };
    else yield e;
  }
}
