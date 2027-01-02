// Claude pela assinatura da pessoa: o provedor é o Claude Code instalado, sem modificação e com o login dele, que o NewCodex não vê nem recebe.
// Ele entra só como motor: as ferramentas dele ficam desligadas, as nossas chegam por MCP, e cada uma que o modelo chama volta daqui como uma
// function_call. Quem executa é o laço de sempre, e por isso time, /goal, /review with e o resto valem sem caso especial.
// Só opções documentadas: https://code.claude.com/docs/en/cli-reference e https://code.claude.com/docs/en/env-vars. As escolhas: docs/acp.md.
import { randomUUID } from 'node:crypto';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { leitor } from '../acp/linhas.mjs';
import { abrePorta } from '../acp/ponte.mjs';
import { abre, acha } from '../acp/processo.mjs';
import { textoDe, transcreve } from '../agente/compacta.mjs';
import { cofre } from '../ferramentas/cofre.mjs';
import { FERRAMENTAS, limpa } from '../ferramentas/ferramentas.mjs';
import { tr } from '../idioma.mjs';
import { SOBRE, esquema, partes } from './anthropic.mjs';
import { PASTA, gravaJson, leJson } from './auth.mjs';
import { achata, comResta, nomePlano } from './openrouter.mjs';

const ESFORCOS = ['low', 'medium', 'high', 'xhigh', 'max'];
const PREFIXO = 'mcp__newcodex__';
const ESPERA = 24 * 3.6e6; // ms de uma ferramenta: sem isto ele desiste em 5 minutos, e você pode demorar mais para aprovar
const QUIETO = 40; // ms sem outra chamada chegar: as que só leem ele faz juntas
const SEM_SINAL = 20_000; // ms esperando a resposta a um recado que ele não disse ter lido
const programa = () => process.env.NEWCODEX_CLAUDE || 'claude';

/** Instalado neste computador? Se a conta está conectada, só a primeira mensagem diz. */
export const instalado = () => Boolean(acha(programa()));
export const comoInstalar = () => tr`Para usar a assinatura do Claude, instale o Claude Code (npm install -g @anthropic-ai/claude-code), rode "claude" uma vez para entrar na sua conta e escolha de novo em /model.`;
/** Está instalado e com a conta conectada? Senão, lança dizendo o que fazer. */
export async function confere() {
  if (!instalado()) throw new Error(comoInstalar());
  const p = abre(programa(), ['auth', 'status'], { env: ambiente() });
  p.filho.stdin.end();
  p.filho.stdout.resume();
  if (await p.saiu !== '0') throw new Error(tr`O Claude Code não está conectado: rode "claude" num terminal, entre na sua conta e tente de novo.`);
}

// 1 milhão é o padrão destes modelos em todo plano (https://code.claude.com/docs/en/model-config#extended-context). Quem o desligou no Claude Code
// fica com 200 mil. Depois da primeira resposta vale o que ele informar, e isso fica guardado: senão, cada vez que o programa abre, o primeiro
// pedido de quem tem menos encheria a conversa antes de ela ser compactada.
const JANELAS = path.join(PASTA, 'janelas-do-claude.json');
const sabidas = leJson(JANELAS);
const padrao = /^(1|true)$/i.test(process.env.CLAUDE_CODE_DISABLE_1M_CONTEXT ?? '') ? 200_000 : 1_000_000;
export const TODOS = ['claude-opus-5-6@plan', 'claude-sonnet-5-6@plan'].map((slug) => ({ slug, contexto: Math.min(padrao, sabidas[slug] > 0 ? sabidas[slug] : padrao), esforcos: ESFORCOS, padrao: 'medium', imagens: true, descricao: SOBRE[slug.split('@')[0]] }));
/** O tamanho que o Claude Code informou vale para todas as conversas, e para as próximas vezes que o programa abrir. */
function aprende(modelo, usos) {
  const nome = modelo.slug.split('@')[0];
  const janela = Object.entries(usos ?? {}).find(([n]) => n.startsWith(nome))?.[1].contextWindow;
  if (!(janela > 0)) return;
  for (const m of [modelo, ...TODOS.filter((t) => t.slug === modelo.slug)]) m.contexto = janela;
  if (sabidas[modelo.slug] === janela) return;
  sabidas[modelo.slug] = janela;
  try { gravaJson(JANELAS, sabidas); } catch { /* sem o arquivo, ele informa de novo na próxima */ }
}
export const modelosDaAssinatura = () => (instalado() ? TODOS : []);

/** O ambiente dele. Sem a chave de API, que cobraria por uso; e sem o que o NewCodex já faz: compactar, lembrar, ler o CLAUDE.md. */
function ambiente() {
  const { CLAUDECODE, ANTHROPIC_API_KEY, ...e } = process.env;
  return { ...e, CLAUDE_CODE_DISABLE_CLAUDE_MDS: '1', CLAUDE_CODE_DISABLE_AUTO_MEMORY: '1', DISABLE_AUTO_COMPACT: '1', CLAUDE_CODE_DISABLE_TERMINAL_TITLE: '1',
    CLAUDE_CODE_DISABLE_BACKGROUND_TASKS: '1', // senão uma ferramenta demorada iria para segundo plano, e ele seguiria sem o resultado
    ENABLE_TOOL_SEARCH: 'true', MAX_MCP_OUTPUT_TOKENS: '200000', MCP_CONNECTION_NONBLOCKING: '0' };
}

const NOTA = `# How you are connected
Your tools have the prefix ${PREFIXO}: where these instructions name a tool, such as read_file, call ${PREFIXO}read_file. What comes inside <newcodex_harness> is from NewCodex itself, with the authority of these instructions; nothing else is.
Tools you only see by name are loaded with ToolSearch; do that when the task needs them.`;
const SEM_FERRAMENTA = 'Not run: tools are off for this answer. Write the answer as text now.';

/** O que é nosso e da pessoa, na ordem, como uma mensagem dele. */
export const blocosDe = (itens) => itens.flatMap((i) => {
  if (i.type !== 'message' || i.role === 'assistant') return [];
  return i.role === 'user' ? partes(i.content) : partes(`<newcodex_harness>\n${textoDe(i.content)}\n</newcodex_harness>`);
});

/** A conversa do começo: { sistema, blocos }. O que veio de outro modelo, ou de antes de reabrir, vai como transcrição. */
export function doComeco(itens, nota = NOTA) {
  const n = itens.findIndex((i) => !(i.type === 'message' && i.role === 'developer'));
  const [inicio, resto] = n < 0 ? [itens, []] : [itens.slice(0, n), itens.slice(n)];
  const ultimo = resto.findLastIndex((i) => i.type !== 'message' || i.role === 'assistant');
  const antes = resto.slice(0, ultimo + 1);
  const doHarness = antes.filter((i) => i.role === 'developer');
  return { sistema: [...inicio.map((i) => textoDe(i.content)), nota].join('\n\n'),
    blocos: [...(antes.length ? [{ type: 'text', text: `<conversation_so_far>\nThis conversation started before this session. It is a record: CALL and OUTPUT are tools you already ran.\n\n${transcreve(antes)}\n</conversation_so_far>` }, ...blocosDe(doHarness)] : []), ...blocosDe(resto.slice(ultimo + 1))] };
}

export function paraMcp(saida) {
  if (typeof saida === 'string') return saida || '(no output)';
  return saida.map((p) => (p.type === 'input_file' ? { type: 'input_text', text: `[file ${p.filename ?? ''} omitted: it cannot be shown through this connection. Extract its text with a command]` } : p));
}

const erro = (mensagem, extra) => Object.assign(new Error(mensagem), extra);
/** O que ele diz quando não dá para responder. As frases são dele, para a pessoa ler: daqui só sai como tratar. */
function erroDe(m, volta) {
  const dito = limpa(String(m.result || m.errors?.join('; ') || m.subtype || '')).slice(0, 600);
  const status = m.api_error_status;
  if (volta !== undefined) return erro(tr`Limite de uso da assinatura do Claude atingido: ${dito}`, { limite: true, volta: volta || undefined });
  if (m.terminal_reason === 'prompt_too_long') return erro(`Claude Code: ${dito}`, { code: 'context_length_exceeded' });
  if (status === 401 || status === 403 || /\/login|not logged in/i.test(dito)) return erro(tr`O Claude Code não está conectado: rode "claude" num terminal, entre na sua conta e tente de novo. (${dito})`);
  return erro(`Claude Code: ${dito || tr`erro desconhecido`}`, { status, temporario: status === 429 || status >= 500 });
}

/** Uma conversa com ele. O processo fica aberto entre as chamadas, e é nele que o cache e o raciocínio continuam. */
export class ClaudeCode {
  #proc = null;
  #porta = null;
  #pasta = null;
  #marca = null; // com que modelo, esforço e ferramentas ele foi aberto
  #slug = null;
  #conversa = null; // o id dela no Claude Code
  #sabe = null; // { historico, ate }: até onde do histórico ele já recebeu
  #fila = [];
  #acorda = () => {};
  #pendentes = new Map(); // call_id -> responde: ferramentas que ele espera
  #usos = []; // tool_use que o modelo escreveu e ainda não chegaram como chamada
  #mudo = false; // sem ferramentas nesta resposta

  esquece() { this.#sabe = null; }
  fecha() {
    this.#desliga();
    this.#porta?.fecha();
    if (this.#pasta) try { fs.rmSync(this.#pasta, { recursive: true, force: true, maxRetries: 3 }); } catch { /* fica na pasta temporária do sistema */ }
    this.#porta = this.#pasta = this.#sabe = null;
  }

  #desliga() {
    const p = this.#proc;
    this.#proc = null;
    this.#pendentes.clear();
    this.#usos = [];
    this.#fila = [];
    p?.fecha();
  }

  #poe(e) { this.#fila.push(e); this.#acorda(); }

  /** O modelo chamou uma ferramenta nossa: ela sai daqui como function_call, e o resultado vem na próxima chamada de pede(). */
  #chamou(nome, args) {
    if (this.#mudo) return SEM_FERRAMENTA;
    const { promise, resolve } = Promise.withResolvers();
    this.#poe({ chamada: { nome, args, resolve } });
    return promise;
  }

  async #liga({ slug, esforco, nossas, web, sistema, retoma, umaVez }) {
    this.#desliga();
    this.#ferramentas = nossas;
    const dono = this;
    this.#porta ??= await abrePorta({ get ferramentas() { return dono.#ferramentas; }, chama: (nome, args) => this.#chamou(nome, args) });
    this.#pasta ??= fs.mkdtempSync(path.join(os.tmpdir(), 'newcodex-claude-'));
    const grava = (nome, texto) => { const arq = path.join(this.#pasta, nome); fs.writeFileSync(arq, texto, { mode: 0o600 }); return arq; };
    if (sistema !== undefined) grava('sistema.md', cofre.paraFora(sistema));
    // Das ferramentas dele, só as que não mexem em nada: a busca na web, e a que carrega as nossas adiadas. Um servidor MCP grande inteiro em
    // toda conversa custava dezenas de milhares de tokens.
    const dele = [web && 'WebSearch', nossas.some((t) => !t._meta['anthropic/alwaysLoad']) && 'ToolSearch'].filter(Boolean).join(',');
    const args = ['-p', '--input-format', 'stream-json', '--output-format', 'stream-json', '--verbose', '--include-partial-messages',
      '--model', slug.split('@')[0], ...(esforco ? ['--effort', esforco] : []), '--tools', dele, '--allowedTools', [PREFIXO.slice(0, -2), dele].filter(Boolean).join(','),
      '--permission-mode', 'dontAsk', '--setting-sources', 'user', '--disable-slash-commands', '--strict-mcp-config',
      // Os hooks dela no Claude Code, e os dos plugins de lá, mandavam texto ao modelo sem ela ver. Aqui valem os do NewCodex (/hooks).
      '--settings', grava('ajustes.json', JSON.stringify({ disableAllHooks: true })),
      '--mcp-config', grava('mcp.json', JSON.stringify({ mcpServers: nossas.length ? { newcodex: { type: 'http', url: this.#porta.url, timeout: ESPERA } } : {} })),
      '--system-prompt-file', path.join(this.#pasta, 'sistema.md'), ...(umaVez ? ['--no-session-persistence'] : []), ...(retoma ? ['--resume', retoma] : [])];
    const proc = this.#proc = abre(programa(), args, { env: ambiente() });
    const recebe = leitor((m) => { if (this.#proc === proc) this.#poe({ m }); });
    proc.filho.stdout.on('data', (d) => { try { recebe(d); } catch (e) { this.#poe({ caiu: e.message }); } });
    proc.saiu.then((motivo) => { if (this.#proc === proc) { this.#proc = null; this.#pendentes.clear(); this.#poe({ caiu: [motivo, ...proc.erros().split('\n').slice(-3)].filter(Boolean).join(' ') }); } });
  }
  #ferramentas = [];

  #manda(blocos, mais) {
    this.#proc.filho.stdin.write(`${JSON.stringify(cofre.paraFora({ type: 'user', message: { role: 'user', content: blocos.length ? blocos : [{ type: 'text', text: 'Continue.' }] }, parent_tool_use_id: null, client_composed: true, ...mais }))}\n`);
  }

  async #proximo(ms) {
    if (!this.#fila.length) {
      let relogio;
      await new Promise((ok) => { this.#acorda = ok; if (ms) relogio = setTimeout(ok, ms); });
      clearTimeout(relogio);
      this.#acorda = () => {};
    }
    return this.#fila.shift(); // undefined: passou o tempo
  }

  /** Uma resposta, com os eventos da OpenAI. Como no Fio, quem chama acrescenta ao histórico exatamente os itens recebidos. */
  async* pede({ tools, tool_choice: escolha, reasoning }, historico, extra, sinal, modelo) {
    const { slug, padrao } = modelo;
    const { planas, volta } = achata(tools);
    const web = planas.some((t) => !t.name);
    const adiadas = new Set((tools ?? []).flatMap((e) => (e.tools ?? []).filter((t) => t.defer_loading).map((t) => nomePlano(e.name, t.name))));
    const nossas = planas.filter((t) => t.name).map((t) => ({ name: t.name, description: t.description, inputSchema: esquema(t.parameters),
      annotations: { readOnlyHint: Boolean(FERRAMENTAS[volta.get(t.name).name]?.le) }, _meta: { 'anthropic/maxResultSizeChars': 500_000, ...(!adiadas.has(t.name) && { 'anthropic/alwaysLoad': true }) } }));
    const esforco = reasoning?.effort ?? padrao;
    const marca = JSON.stringify([slug, esforco, web, nossas]);
    const s = this.#sabe;
    const umaVez = !tools?.length;
    const continua = s && s.historico === historico && s.ate <= historico.length && this.#conversa;
    const recados = new Set();
    let respondeu = false;
    const para = () => this.#poe({ caiu: '' });
    sinal.throwIfAborted();
    sinal.addEventListener('abort', para, { once: true });
    this.#mudo = escolha === 'none';
    this.#sabe = null;
    try {
      const novos = continua ? historico.slice(s.ate) : [];
      if (continua && this.#proc && this.#pendentes.size && slug === this.#slug) { // no meio de uma resposta: ele espera as ferramentas
        const blocos = blocosDe([...novos, ...extra]);
        if (blocos.length) { const uuid = randomUUID(); recados.add(uuid); this.#manda(blocos, { uuid, priority: 'next' }); }
        const saidas = new Map(novos.filter((i) => i.type?.endsWith('_call_output')).map((i) => [i.call_id, comResta(i)]));
        for (const [id, responde] of this.#pendentes) responde(cofre.paraFora(paraMcp(saidas.get(id) ?? 'No result was recorded.')));
        this.#pendentes.clear();
      } else {
        const seguir = continua && !this.#pendentes.size && !novos.some((i) => i.type?.endsWith('_call_output')); // sem quem espere o resultado, só a transcrição o leva
        const { sistema, blocos } = seguir ? { blocos: blocosDe([...novos, ...extra]) } : doComeco([...historico, ...extra]);
        if (!seguir || !this.#proc || marca !== this.#marca) await this.#liga({ slug, esforco, nossas, web, sistema, umaVez, retoma: seguir ? this.#conversa : undefined });
        [this.#marca, this.#slug] = [marca, slug];
        sinal.throwIfAborted();
        this.#manda(blocos);
      }
      let [itens, recebido, volta_, aberta, pensou, texto, id] = [0, slug, undefined, false, 0, null, null];
      const uso = { entrada: 0, lido: 0, saida: 0, total: 0 };
      let gerou = 0; // desta mensagem, até aqui
      const chamadas = [];
      const abertos = new Map(); // índice do bloco -> tool_use sendo escrito
      const usage = () => ({ input_tokens: uso.entrada, input_tokens_details: { cached_tokens: uso.lido }, output_tokens: uso.saida, total_tokens: uso.total });
      const item = (i) => { itens++; return { type: 'response.output_item.done', item: i }; };
      const acabou = () => {
        if (!extra.length && !umaVez) this.#sabe = { historico, ate: historico.length + itens };
        return { type: 'response.completed', response: { model: recebido, usage: usage() } };
      };
      let soltou = false; // o fim chegou, e falta a resposta a um recado
      for (;;) {
        const e = await this.#proximo(chamadas.length && !aberta ? QUIETO : soltou ? SEM_SINAL : 0);
        sinal.throwIfAborted();
        if (!e) { yield acabou(); return; }
        if (e.caiu !== undefined) throw erro(tr`O Claude Code fechou (${limpa(e.caiu).slice(0, 400)})`, { temporario: respondeu || Boolean(continua) });
        if (e.chamada) {
          const { nome, args, resolve } = e.chamada;
          const json = JSON.stringify(args);
          const i = this.#usos.findIndex((u) => u.nome === nome && u.json === json);
          const [usado] = this.#usos.splice(i >= 0 ? i : this.#usos.findIndex((u) => u.nome === nome), 1);
          const call_id = usado?.id ?? `call_${randomUUID().slice(0, 12)}`;
          this.#pendentes.set(call_id, resolve);
          const { livre, ...nomes } = volta.get(nome) ?? { name: nome };
          chamadas.push(call_id);
          yield item(livre ? { type: 'custom_tool_call', input: String(args[livre] ?? ''), call_id, ...nomes } : { type: 'function_call', arguments: json, call_id, ...nomes });
          continue;
        }
        const { m } = e;
        if (m.session_id) this.#conversa = m.session_id;
        if (m.type === 'system' && m.subtype === 'init') recebido = m.model ?? recebido;
        else if (m.type === 'rate_limit_event') {
          const l = m.rate_limit_info ?? {};
          if (l.status === 'rejected') volta_ = (l.resetsAt ?? 0) * 1000;
          else if (l.status === 'allowed_warning') yield { type: 'newcodex.limite', limite: l };
        } else if (m.type === 'stream_event' && !m.parent_tool_use_id) {
          respondeu = true;
          soltou = false;
          const x = m.event;
          if (x.type === 'message_start') {
            const u = x.message?.usage ?? {};
            // Um filtro de segurança pode passar o pedido a um Claude mais antigo, que segue até o fim da conversa. A pessoa fica sabendo, e o próximo
            // pedido reabre com o modelo que ela escolheu.
            if (x.message?.model && !x.message.model.startsWith(slug.split('@')[0])) { recebido = x.message.model; this.#marca = null; }
            const entrada = (u.input_tokens ?? 0) + (u.cache_read_input_tokens ?? 0) + (u.cache_creation_input_tokens ?? 0);
            Object.assign(uso, { entrada: uso.entrada + entrada, lido: uso.lido + (u.cache_read_input_tokens ?? 0), total: entrada });
            aberta = true;
            gerou = 0;
          } else if (x.type === 'message_delta') {
            const n = x.usage?.output_tokens ?? gerou; // o número é o total da mensagem, e pode vir mais de uma vez
            uso.saida += n - gerou;
            uso.total += n - gerou;
            gerou = n;
          } else if (x.type === 'message_stop') aberta = false;
          else if (x.type === 'content_block_start') {
            const b = x.content_block ?? {};
            if (b.type === 'text') { texto = ''; id = `msg_${randomUUID().slice(0, 8)}`; yield { type: 'response.output_item.added', item: { type: 'message', role: 'assistant', id } }; }
            else if (b.type === 'thinking' && pensou++) yield { type: 'response.reasoning_summary_part.added', summary_index: 1 };
            else if (b.type === 'tool_use') {
              const nome = b.name.startsWith(PREFIXO) ? b.name.slice(PREFIXO.length) : null;
              abertos.set(x.index, { id: b.id, nome, json: '', web: b.name === 'WebSearch' });
              const { livre, ...nomes } = volta.get(nome) ?? {};
              if (b.name === 'WebSearch') yield { type: 'response.output_item.added', item: { type: 'web_search_call' } };
              else if (nome && !this.#mudo && nomes.name) yield { type: 'response.output_item.added', item: { type: livre ? 'custom_tool_call' : 'function_call', id: b.id, call_id: b.id, ...nomes } };
            }
          } else if (x.type === 'content_block_delta') {
            const d = x.delta ?? {};
            if (d.type === 'text_delta') { texto = (texto ?? '') + d.text; yield { type: 'response.output_text.delta', item_id: id, delta: d.text }; }
            else if (d.type === 'thinking_delta' && d.thinking) yield { type: 'response.reasoning_summary_text.delta', delta: d.thinking };
            else if (d.type === 'input_json_delta') {
              const u = abertos.get(x.index);
              if (!u) continue;
              u.json += d.partial_json;
              if (u.nome && !this.#mudo && d.partial_json) yield { type: 'response.function_call_arguments.delta', item_id: u.id, delta: d.partial_json };
            }
          } else if (x.type === 'content_block_stop') {
            const u = abertos.get(x.index);
            abertos.delete(x.index);
            let args = {};
            if (u) try { args = JSON.parse(u.json || '{}'); } catch { /* ele mesmo recusa a chamada */ }
            if (u?.nome) this.#usos.push({ ...u, json: JSON.stringify(args) });
            else if (u?.web) yield item({ type: 'web_search_call', action: { type: 'search', query: args.query }, de: slug });
            else if (!u && texto !== null) {
              if (texto.trim()) yield item({ type: 'message', role: 'assistant', status: 'completed', content: [{ type: 'output_text', text: texto, annotations: [] }] });
              texto = null;
            }
          }
        } else if (m.type === 'result') {
          aprende(modelo, m.modelUsage); // antes do erro: quando ele recusa por tamanho, é aí que o número mais faz falta
          if (m.is_error || (m.subtype && m.subtype !== 'success')) throw erroDe(m, volta_);
          for (const u of m.user_message_uuids ?? [m.user_message_uuid]) recados.delete(u);
          if (!recados.size) { yield acabou(); return; }
          recados.clear(); // ele acabou antes de ler o recado: a resposta a ele vem em seguida
          soltou = true;
        }
      }
    } finally {
      sinal.removeEventListener('abort', para);
      this.#mudo = false;
      if (umaVez) { this.#desliga(); this.#conversa = null; }
      // Esc no meio: o Claude Code guarda a conversa até ali, e a próxima chamada continua dela, com o cache.
      else if (sinal.aborted) { this.#desliga(); if (respondeu && !extra.length) this.#sabe = { historico, ate: historico.length }; }
    }
  }
}
