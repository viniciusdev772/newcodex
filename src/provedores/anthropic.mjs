// Anthropic: a API de mensagens, com a chave da pessoa. Só os dois modelos abaixo, e só por chave: os termos da Anthropic não deixam
// outro programa usar o login da assinatura (https://code.claude.com/docs/en/legal-and-compliance). Com ela, quem fala é o Claude Code: claudecode.mjs.
// Docs: https://platform.claude.com/docs/en/api/messages. O que cada escolha segue, com link: docs/prompting-claude.md.
import { textoDe } from '../agente/compacta.mjs';
import { COMANDO_LENTO, ehOpus } from '../agente/prompts.mjs';
import { cofre } from '../ferramentas/cofre.mjs';
import { limpa } from '../ferramentas/ferramentas.mjs';
import { tr } from '../idioma.mjs';
import { VERSAO } from '../versao.mjs';
import { arquivoDe, contaEmUso, gravaJson, leJson } from './auth.mjs';
import { achata, campoLivre, comResta, nomePlano } from './openrouter.mjs';
import { eventos } from './rede.mjs';

const API = 'https://api.anthropic.com/v1';
export const CONSOLE = 'https://platform.claude.com';
export const CHAVES = `${CONSOLE}/settings/keys`;
export const VERSAO_DA_API = '2026-10-21'; // estas constantes vão também para o app Android (android/exporta.mjs)
export const BUSCA_DA_WEB = 'web_search_20260318';
export const BETAS = 'thinking-binding-controls-2026-08-01'; // sem ele, mudar as ferramentas no meio da conversa daria erro 400
const ESFORCOS = ['low', 'medium', 'high', 'xhigh', 'max'];
const SAIDA = 128_000; // o pensamento conta aqui: menos que isto corta um passo longo de código (guia do Opus 5.6)
const PAUSAS = 10; // vezes que a busca na web pode pausar a resposta
// Limites de imagem (guia de visão). Uma fora deles seria recusada em toda chamada seguinte, e a conversa não sairia mais do lugar.
const PESO = 10 * 1024 * 1024; // em base64
const LADO = 8000; // pixels
const LADO_COM_MUITAS = 3000; // com mais de 20 imagens no pedido

// Preços por milhão de tokens, lidos em 30/12/2026. O cache guardado por 1 hora custa o dobro da entrada; por 5 minutos, 1,25.
export const MODELOS = {
  'claude-opus-5-6': { entrada: 4, saida: 20, lido: 0.2 },
  'claude-sonnet-5-6': { entrada: 2, saida: 10, lido: 0.1 },
};
/** O que um modelo lê para escolher entre eles e o esforço: o FrontierCode 2.0, medido pela Cognition (docs/prompting-claude.md). */
export const SOBRE = {
  'claude-opus-5-6': 'The stronger one for code. More effort barely changes ordinary coding results (56 to 58% on FrontierCode from low to max, at 10 times the cost): save xhigh and max for the hardest problems.',
  'claude-sonnet-5-6': 'Half the price per token. Effort matters: 42% on FrontierCode at low, 52% at xhigh, no gain at max. For code, claude-opus-5-6 at low scored higher than this one at any effort and cost less than this one at xhigh.',
};
const BUSCA = 0.01; // dólares por busca na web

// ---------- chave ----------

const arquivo = (conta = contaEmUso()) => arquivoDe(conta.id, 'anthropic');
/** A guardada aqui vale mais que a do ambiente: foi escolhida para o NewCodex. */
export const chave = (conta) => leJson(arquivo(conta)).key || process.env.ANTHROPIC_API_KEY?.trim() || undefined;
export const doAmbiente = (conta) => !leJson(arquivo(conta)).key && Boolean(chave(conta));

/** Confere a chave com uma chamada que não custa nada, e só então a guarda. Devolve os modelos que ela pode usar. */
export async function conecta(key, { sinal } = {}) {
  key = String(key ?? '').trim();
  if (key.startsWith('sk-ant-oat')) throw new Error(tr`Isto é o acesso da assinatura do Claude, e a Anthropic não permite usá-lo em outros programas. Crie uma chave de API em ${CHAVES}`);
  if (!/^[\x21-\x7e]+$/.test(key)) throw new Error(tr`Isto não parece uma chave. Crie uma em ${CHAVES}`);
  const { data = [] } = await (await chama('/models?limit=1000', { key, sinal: AbortSignal.any([sinal, AbortSignal.timeout(20_000)].filter(Boolean)) })).json();
  const pode = Object.keys(MODELOS).filter((m) => data.some((x) => x.id === m));
  if (!pode.length) throw new Error(tr`A chave funciona, mas não dá acesso a estes modelos: ${Object.keys(MODELOS).join(', ')}.`);
  gravaJson(arquivo(), { key, modelos: pode });
  return pode;
}

/** Esquece a chave aqui. Para apagá-la de vez, só no site. */
export function sai() { gravaJson(arquivo(), {}); }

export const precoDe = ({ entrada, saida }) => tr`US$ ${entrada} / ${saida} por milhão`;
/** Os modelos que a chave pode usar. Sem chave, nenhum. */
export function modelosDaAnthropic(conta) {
  if (!chave(conta)) return [];
  const pode = (!doAmbiente(conta) && leJson(arquivo(conta)).modelos) || Object.keys(MODELOS);
  return Object.keys(MODELOS).filter((m) => pode.includes(m)).map((slug) => ({ slug, contexto: 1_000_000, esforcos: ESFORCOS, padrao: 'medium', imagens: true, descricao: SOBRE[slug], preco: precoDe(MODELOS[slug]) }));
}

// ---------- chamadas e erros ----------

export function erroDe({ error = {}, request_id: pedido } = {}, status, cabecalhos = new Headers(), key = '') {
  const texto = limpa(String(error.message ?? tr`erro desconhecido`)).replaceAll(key || '\0', '***').slice(0, 600);
  const erro = (msg, extra) => Object.assign(new Error(msg), { status, code: error.type, ...extra });
  const tipo = error.type;
  const espera = Number(cabecalhos.get('retry-after')) * 1000 || 0;
  if (status === 401 || tipo === 'authentication_error') return erro(tr`A Anthropic recusou a sua chave: ela foi revogada ou está errada. Conecte de novo com /anthropic ou "newcodex anthropic login".`);
  if (status === 402 || tipo === 'billing_error') return erro(tr`Anthropic: ${texto}. Créditos e cobrança: ${CONSOLE}/settings/billing`);
  if (status === 429 && espera > 600_000) return erro(tr`Limite de uso da API da Anthropic atingido: ${texto}`, { limite: true, volta: Date.now() + espera });
  // 413: o pedido passou do tamanho em bytes, com muitas imagens ou PDFs. Compactar também resolve.
  if (status === 413 || tipo === 'request_too_large' || (/prompt is too long|context window|too many (input )?tokens/i.test(texto) && (status === 400 || !status))) return erro(`Anthropic: ${texto}`, { code: 'context_length_exceeded' });
  const temporario = cabecalhos.get('x-should-retry') !== 'false' && (status === 408 || status === 409 || status === 429 || status >= 500 || ['rate_limit_error', 'overloaded_error', 'api_error', 'timeout_error'].includes(tipo));
  if (status === 429 && temporario) return erro(tr`a Anthropic está limitando pedidos agora`, { temporario, espera });
  if (tipo === 'overloaded_error') return erro(tr`a Anthropic está sobrecarregada agora`, { temporario, espera });
  return erro(`Anthropic: ${[status && `HTTP ${status}`, texto, pedido && `(${limpa(String(pedido))})`].filter(Boolean).join(' ')}`, { temporario, espera });
}

export async function chama(caminho, { corpo, sinal, conta, key = chave(conta) } = {}) {
  if (!key) throw new Error(tr`A Anthropic não está conectada. Use /anthropic ou rode "newcodex anthropic login".`);
  const r = await fetch(API + caminho, {
    method: corpo ? 'POST' : 'GET', signal: sinal, redirect: 'error', // redirecionamento levaria a chave junto
    headers: { 'x-api-key': key, 'anthropic-version': VERSAO_DA_API, 'content-type': 'application/json', 'user-agent': `newcodex/${VERSAO}`, ...(corpo && { 'anthropic-beta': BETAS }) },
    ...(corpo && { body: JSON.stringify(cofre.paraFora(corpo)) }),
  });
  if (r.ok) return r;
  throw erroDe(await r.json().catch(() => ({})), r.status, r.headers, key);
}

// ---------- tradução: a conversa em disco é a mesma para os três provedores ----------

// O raciocínio de um passo só vale se tudo o que veio antes dele continuar igual (preserved thinking). Por isso esta tradução é uma função só
// da conversa: o que já saiu numa chamada sai igual em todas as seguintes.

const idDe = (id) => String(id).replace(/[^\w-]/g, '_');
const objeto = (t) => { try { const o = JSON.parse(t || '{}'); return o && typeof o === 'object' && !Array.isArray(o) ? o : { invalid_json: t }; } catch { return { invalid_json: t }; } };

/** O maior lado de um PNG, GIF, WebP ou JPEG, pelo cabeçalho. 0 se não der para saber. */
function tamanho(dados) {
  const b = Buffer.from(dados.slice(0, 48), 'base64'); // 36 bytes: basta para todos, menos o JPEG
  if (b.length < 30) return 0;
  const nome = (i, n) => b.toString('latin1', i, i + n);
  if (nome(12, 4) === 'IHDR') return Math.max(b.readUInt32BE(16), b.readUInt32BE(20));
  if (nome(0, 4) === 'GIF8') return Math.max(b.readUInt16LE(6), b.readUInt16LE(8));
  if (nome(8, 8) === 'WEBPVP8X') return Math.max(b.readUIntLE(24, 3), b.readUIntLE(27, 3)) + 1;
  if (nome(8, 8) === 'WEBPVP8L') return Math.max(b.readUInt32LE(21) & 0x3fff, (b.readUInt32LE(21) >>> 14) & 0x3fff) + 1;
  if (nome(8, 8) === 'WEBPVP8 ') return Math.max(b.readUInt16LE(26) & 0x3fff, b.readUInt16LE(28) & 0x3fff);
  return b.readUInt16BE(0) === 0xffd8 ? ladoDoJpeg(Buffer.from(dados, 'base64')) : 0;
}
/** No JPEG o tamanho vem depois dos metadados, que podem ser grandes: anda de segmento em segmento até ele. */
function ladoDoJpeg(b) {
  for (let i = 2; i + 9 <= b.length && b[i] === 0xff;) {
    const m = b[i + 1];
    if (m === 0xff) i++; // enchimento
    else if (m >= 0xc0 && m <= 0xcf && ![0xc4, 0xc8, 0xcc].includes(m)) return Math.max(b.readUInt16BE(i + 5), b.readUInt16BE(i + 7));
    else i += 2 + b.readUInt16BE(i + 2);
  }
  return 0;
}
const semImagem = (porque) => ({ type: 'text', text: `[image omitted: ${porque}]` });
function imagem(url) {
  const [, media_type, data] = /^data:([^;,]+);base64,(.*)$/s.exec(url ?? '') ?? [];
  if (data?.length > PESO) return semImagem('over 10 MB, which is not accepted. Make a smaller copy to see it');
  if (data && tamanho(data) > LADO) return semImagem(`over ${LADO} pixels, which is not accepted. Make a smaller copy to see it`);
  return { type: 'image', source: data ? { type: 'base64', media_type, data } : { type: 'url', url } };
}
function documento({ filename, file_data }) {
  const [, media_type, data] = /^data:([^;,]+);base64,(.*)$/s.exec(file_data ?? '') ?? [];
  return data ? [{ type: 'document', source: { type: 'base64', media_type, data }, ...(filename && { title: filename }) }] : texto(`[file ${filename ?? ''} omitted: it could not be sent]`);
}
/** Texto em branco é recusado pela API. */
const texto = (text) => (text?.trim() ? [{ type: 'text', text }] : []);
export const partes = (c) => (typeof c === 'string' ? texto(c) : (c ?? []).flatMap((p) => (p.type === 'input_image' ? [imagem(p.image_url)] : p.type === 'input_file' ? documento(p) : texto(p.text ?? p.refusal))));

const CHEGOU = 'This app received the following while you were working.'; // sem uma frase que o apresente, o Opus 5.6 pode ignorar o aviso
const SEGUE = 'Continue.';
/** Buscas na web que ficaram sem resultado: até ele chegar, a API só aceita resultados de ferramenta. */
const pendente = (blocos) => blocos.some((b) => b.type === 'server_tool_use' && !blocos.some((x) => x.tool_use_id === b.id));

/**
 * { system, messages, segurou }. O que é instrução do começo vai em `system`; o que o harness diz depois vai como mensagem de sistema, no lugar
 * dela. `segurou`: um recado ou aviso ficou de fora desta chamada, à espera de uma busca na web.
 */
export function paraLa(itens) {
  const voltas = []; // alterna: { blocos } do modelo e { resultados, dito, sistema } nosso
  const nossa = () => { if (!voltas.at(-1)?.resultados) voltas.push({ resultados: [], dito: [], sistema: [] }); return voltas.at(-1); };
  const dele = () => { if (!voltas.at(-1)?.blocos) voltas.push({ blocos: [] }); return voltas.at(-1).blocos; };
  for (const i of itens) {
    if (i.de) { if (i.bloco && i.de.startsWith('claude-')) dele().push(i.bloco); continue; } // de outro Claude também: quem não o lê, a API descarta
    if (i.type === 'message') {
      if (i.role === 'assistant') { const blocos = texto(textoDe(i.content)); if (blocos.length) dele().push({ ...blocos[0], ...i.claude }); }
      else if (i.role === 'user') nossa().dito.push(...partes(i.content));
      else nossa().sistema.push(...texto(textoDe(i.content)));
    } else if (i.type === 'function_call') dele().push({ type: 'tool_use', id: idDe(i.call_id), name: nomePlano(i.namespace, i.name), input: objeto(i.arguments), ...i.claude });
    else if (i.type === 'custom_tool_call') dele().push({ type: 'tool_use', id: idDe(i.call_id), name: i.name, input: { [campoLivre(i.name)]: i.input }, ...i.claude });
    else if (i.type?.endsWith('_call_output')) nossa().resultados.push({ type: 'tool_result', tool_use_id: idDe(i.call_id), content: partes(comResta(i)) });
  }
  const system = [];
  const messages = [];
  let guardado = { dito: [], sistema: [] }; // o que não pôde ir junto de uma busca pendente vai na volta seguinte
  if (voltas[0]?.resultados) { system.push(...voltas[0].sistema); voltas[0].sistema = []; } else voltas.unshift({ resultados: [], dito: [], sistema: [] });
  voltas.forEach((v, n) => {
    if (v.blocos) { messages.push({ role: 'assistant', content: v.blocos }); return; }
    const antes = voltas[n - 1]?.blocos ?? [];
    const chamadas = antes.filter((b) => b.type === 'tool_use').map((b) => b.id);
    // Toda chamada precisa de um resultado, e só dela.
    const resultados = [...chamadas.filter((id) => !v.resultados.some((r) => r.tool_use_id === id)).map((id) => ({ type: 'tool_result', tool_use_id: id, content: 'No result was recorded.', is_error: true })),
      ...v.resultados.filter((r) => chamadas.includes(r.tool_use_id))];
    const dito = [...guardado.dito, ...v.dito];
    const sistema = [...guardado.sistema, ...v.sistema];
    guardado = { dito: [], sistema: [] };
    if (resultados.length && pendente(antes)) { guardado = { dito, sistema }; messages.push({ role: 'user', content: resultados }); return; }
    const content = [...resultados, ...dito];
    messages.push({ role: 'user', content: content.length ? content : texto(SEGUE) });
    if (sistema.length) messages.push({ role: 'system', content: [...(resultados.length && sistema.some((b) => b.text !== COMANDO_LENTO) ? texto(CHEGOU) : []), ...sistema] });
  });
  return { system, messages: semGigantes(messages), segurou: guardado.dito.length > 0 || guardado.sistema.some((b) => b.text !== COMANDO_LENTO) };
}

/** Com mais de 20 imagens no pedido, o limite de pixels de cada uma é menor. */
function semGigantes(messages) {
  const imagens = messages.flatMap((m) => m.content.flatMap((b) => (b.type === 'tool_result' && Array.isArray(b.content) ? b.content : [b]))).filter((b) => b.type === 'image');
  if (imagens.length <= 20) return messages;
  const troca = (b) => (b.type === 'image' && b.source.data && tamanho(b.source.data) > LADO_COM_MUITAS ? semImagem(`over ${LADO_COM_MUITAS} pixels, which is not accepted in a conversation with more than 20 images`) : b);
  return messages.map((m) => ({ ...m, content: m.content.map((b) => troca(b.type === 'tool_result' && Array.isArray(b.content) ? { ...b, content: b.content.map(troca) } : b)) }));
}

/** Onde o cache termina: as instruções (1 hora, porque quase nunca mudam) e o fim da volta anterior; o fim desta é o automático. `extra` é a duração dos dois últimos. */
function comCache({ system, messages }, extra) {
  const marca = (blocos, extra) => blocos.map((b, i) => (i === blocos.length - 1 ? { ...b, cache_control: { type: 'ephemeral', ...extra } } : b));
  const nossas = messages.flatMap((m, i) => (m.role === 'user' ? [i] : []));
  const anterior = nossas.at(-2);
  return { ...(system.length && { system: marca(system, { ttl: '1h' }) }), messages: messages.map((m, i) => (i === anterior ? { ...m, content: marca(m.content, extra) } : m)) };
}

/** A API recusa um esquema que não seja de objeto ou tenha oneOf, anyOf ou allOf no topo, e um servidor MCP pode mandar um assim: as opções viram campos. */
export function esquema(s = {}) {
  const { oneOf, anyOf, allOf, ...resto } = s;
  const opcoes = [oneOf, anyOf, allOf].flat().filter(Boolean);
  return s.type === 'object' && !opcoes.length ? s : { ...resto, type: 'object', properties: Object.assign({}, ...opcoes.map((o) => o.properties), s.properties) };
}

function ferramentas(tools) {
  const { planas, volta } = achata(tools);
  return { volta, tools: planas.map((t) => (t.name
    ? { name: t.name, description: t.description, input_schema: esquema(t.parameters), eager_input_streaming: true } // o que ele escreve aparece aos poucos; quem confere os argumentos é o harness
    : { type: BUSCA_DA_WEB, name: 'web_search', allowed_callers: ['direct'] })) }; // direto: sem o contêiner de código que a filtragem abriria
}

// ---------- resposta ----------

function usoDe(u, slug) {
  const p = MODELOS[slug] ?? { entrada: 0, saida: 0, lido: 0 };
  const [novo, lido, guardado, saida] = [u.input_tokens ?? 0, u.cache_read_input_tokens ?? 0, u.cache_creation_input_tokens ?? 0, u.output_tokens ?? 0];
  const hora = u.cache_creation?.ephemeral_1h_input_tokens ?? 0;
  const entrada = novo + lido + guardado;
  // Com busca na web, os números de cima somam todas as passadas: servem para a conta, e não para o tamanho da conversa, que é o da última.
  const ultima = u.iterations?.findLast?.((x) => x.type === 'message');
  const total = ultima ? (ultima.input_tokens ?? 0) + (ultima.cache_read_input_tokens ?? 0) + (ultima.cache_creation_input_tokens ?? 0) + (ultima.output_tokens ?? 0) : entrada + saida;
  return { input_tokens: entrada, input_tokens_details: { cached_tokens: lido }, output_tokens: saida, total_tokens: total,
    cost: (novo * p.entrada + lido * p.lido + hora * p.entrada * 2 + (guardado - hora) * p.entrada * 1.25 + saida * p.saida) / 1e6 + (u.server_tool_use?.web_search_requests ?? 0) * BUSCA };
}

/** Um bloco terminado vira o item do histórico. `de` marca o que só os modelos da Anthropic leem, e volta como veio. */
function paraCa(b, json, volta, slug) {
  if (b.type === 'text') return { type: 'message', role: 'assistant', status: 'completed', content: [{ type: 'output_text', text: b.text, annotations: [] }], ...(b.citations?.length && { claude: { citations: b.citations } }) };
  if (b.type === 'tool_use') {
    const { livre, ...nomes } = volta.get(b.name) ?? { name: b.name };
    const extra = { call_id: b.id, ...nomes, ...(b.caller && { claude: { caller: b.caller } }) };
    if (!livre) return { type: 'function_call', arguments: json, ...extra };
    let input = json;
    try { input = String(JSON.parse(json)[livre] ?? ''); } catch { /* o erro da ferramenta explica ao modelo */ }
    return { type: 'custom_tool_call', input, ...extra };
  }
  if (b.type === 'server_tool_use') { const input = objeto(json); return { type: 'web_search_call', action: { type: 'search', query: input.query }, bloco: { ...b, input }, de: slug }; }
  return { type: b.type.endsWith('thinking') ? 'reasoning' : b.type, bloco: b, de: slug };
}

/**
 * Uma resposta, com os mesmos eventos da OpenAI. `itens` é a conversa inteira: esta API não guarda nada. `demorou`: um passo desta conversa levou
 * quase 5 minutos. No Opus, o cache dela passa a durar 1 hora: guardar custa mais, mas a Anthropic mediu de 20 a 25% a menos no total.
 */
export async function* pede({ tools, tool_choice, parallel_tool_calls, reasoning }, itens, sinal, modelo, conta, demorou = false) {
  const slug = modelo.slug;
  const dura = demorou && ehOpus(slug) ? { ttl: '1h' } : {};
  const { tools: planas, volta } = ferramentas(tools);
  const meus = []; // o que esta resposta já trouxe, se a busca na web a pausar
  let pensou = 0;
  for (let pausas = 0; ; pausas++) {
    const { segurou, ...traduzida } = paraLa([...itens, ...meus]);
    const r = await chama('/messages', { sinal, conta, corpo: {
      model: slug, max_tokens: SAIDA, stream: true, ...comCache(traduzida, dura),
      thinking: { type: 'adaptive', display: 'summarized', block_binding: { prefix_mismatch_behavior: 'drop_block' } },
      output_config: { effort: reasoning?.effort ?? modelo.padrao },
      ...(planas.length && { tools: planas }),
      ...(planas.length && (tool_choice === 'none' ? { tool_choice: { type: 'none' } } : parallel_tool_calls === false && { tool_choice: { type: 'auto', disable_parallel_tool_use: true } })),
      cache_control: { type: 'ephemeral', ...dura },
    } });
    const abertos = new Map(); // índice -> { b, json }
    let [recebido, uso, parou, detalhe] = [slug, {}, null, null];
    let acabou = false;
    try { for await (const e of eventos(r.body)) {
      if (e.type === 'error') throw erroDe(e);
      if (e.type === 'message_start') { recebido = e.message.model; uso = { ...e.message.usage }; }
      else if (e.type === 'content_block_start') {
        const b = { ...e.content_block };
        const id = b.id ?? `${e.index}`;
        abertos.set(e.index, { b, json: '', id });
        if (b.type === 'text') yield { type: 'response.output_item.added', item: { type: 'message', role: 'assistant', id } };
        else if (b.type === 'tool_use' || b.type === 'server_tool_use') yield { type: 'response.output_item.added', item: { ...paraCa(b, '', volta, slug), id } };
      } else if (e.type === 'content_block_delta') {
        const x = abertos.get(e.index);
        const { delta: d } = e;
        if (!x) continue;
        if (d.type === 'text_delta') { x.b.text += d.text; yield { type: 'response.output_text.delta', item_id: x.id, delta: d.text }; }
        else if (d.type === 'input_json_delta') { x.json += d.partial_json; if (x.b.type === 'tool_use' && d.partial_json) yield { type: 'response.function_call_arguments.delta', item_id: x.id, delta: d.partial_json }; }
        else if (d.type === 'signature_delta') x.b.signature = (x.b.signature ?? '') + d.signature;
        else if (d.type === 'citations_delta') (x.b.citations ??= []).push(d.citation);
        else if (d.type === 'thinking_delta' && d.thinking) { // o vazio só mantém a conexão aberta
          if (!x.b.thinking && pensou++) yield { type: 'response.reasoning_summary_part.added', summary_index: 1 };
          x.b.thinking += d.thinking;
          yield { type: 'response.reasoning_summary_text.delta', delta: d.thinking };
        }
      } else if (e.type === 'content_block_stop') {
        const x = abertos.get(e.index);
        if (!x) continue;
        abertos.delete(e.index);
        const item = paraCa(x.b, x.json || JSON.stringify(x.b.input ?? {}), volta, slug);
        meus.push(item);
        yield { type: 'response.output_item.done', item };
      } else if (e.type === 'message_delta') {
        parou = e.delta?.stop_reason ?? parou;
        detalhe = e.delta?.stop_details ?? detalhe;
        for (const [k, v] of Object.entries(e.usage ?? {})) if (v !== null) uso[k] = v; // os números são o total até aqui
      } else if (e.type === 'message_stop') acabou = true;
    } } catch (e) { if (uso.input_tokens !== undefined) yield { type: 'response.cut', response: { usage: usoDe(uso, slug) } }; throw e; } // parou no meio, mas a entrada foi cobrada
    const usage = usoDe(uso, slug);
    if (!acabou) { yield { type: 'response.cut', response: { usage } }; return; } // a conexão caiu: quem chama tenta de novo
    if (parou === 'pause_turn' && pausas < PAUSAS) { yield { type: 'response.paused', response: { usage } }; continue; }
    if (parou === 'refusal') {
      yield { type: 'response.refused', response: { usage } };
      throw Object.assign(new Error(tr`Um filtro de segurança da Anthropic parou esta resposta${detalhe?.category ? tr` (categoria: ${limpa(String(detalhe.category))})` : ''}. Se o pedido era legítimo, escreva-o de outro jeito, comece uma conversa nova com /new ou troque de modelo com /model.`), { code: 'refusal' });
    }
    if (parou === 'model_context_window_exceeded') { yield { type: 'response.full', response: { usage } }; throw Object.assign(new Error(tr`a conversa não coube no modelo`), { code: 'context_length_exceeded' }); }
    if (!['end_turn', 'tool_use', 'stop_sequence'].includes(parou)) { yield { type: 'response.incomplete', response: { usage, incomplete_details: { reason: limpa(String(parou)) } } }; return; }
    yield { type: 'response.completed', response: { model: recebido, usage, segurou } };
    return;
  }
}

