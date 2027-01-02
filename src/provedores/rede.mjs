// Conversa com a Responses API: WebSocket quando dá, HTTP quando não.
// Medido nesta rota (dez/2026): por WebSocket ~97% do histórico sai do cache; por HTTP, quase só as ferramentas.
import { setTimeout as espera } from 'node:timers/promises';
import { VERSAO } from '../versao.mjs';
import { cofre } from '../ferramentas/cofre.mjs';
import { contaEmUso, token } from './auth.mjs';
import { tr } from '../idioma.mjs';

const API = 'https://api.openai.com/v1';
const AGENTE = `newcodex/${VERSAO}`;
const USO = 'https://chatgpt.com/settings/usage';
const SILENCIO = 300_000; // sem nenhum evento por este tempo, a conexão é dada como morta
const VALE_GUARDAR = 20_000; // tokens: conversa menor que isto custa menos reenviar do que esperar
const ABANDONADA = 30_000; // quanto uma resposta interrompida ainda pode gerar em segundo plano
const VIDA = 55 * 60_000; // o servidor fecha a conexão aos 60 minutos
const ESPERA_ABANDONADA = 5000; // e quanto o próximo pedido espera por ela
const TEMPORARIOS = ['subscription_sharing_usage_unavailable', 'subscription_sharing_user_unavailable', 'server_error', 'server_is_overloaded',
  'slow_down', 'rate_limit_exceeded', 'websocket_connection_limit_reached', 'previous_response_not_found'];
// Esforço sugerido na página "Model selection" da OpenAI para programar. Luna é barato e rende mais pensando mais.
const ESFORCO = { luna: 'high' };

const erroApi = (msg, extra) => Object.assign(new Error(msg), extra);
/** `de`: item que só um modelo do OpenRouter entende. `em`: a hora da mensagem, que é só para a pessoa. `resta`: só para os Claude. */
const nossos = (itens) => itens.flatMap(({ de, em, claude, resta, soma, visto, ...i }) => (de ? [] : [comNomeDeLa(i)]));

/**
 * Nomes de grupo que a OpenAI guarda para as ferramentas dela: com um deles, ela recusa o pedido inteiro. `web` passou a ser em janeiro de 2027.
 * A troca é só na ida e na volta: o histórico e os hooks seguem com o nosso nome, e as conversas antigas continuam abrindo.
 */
const RESERVADOS = new Set(['web']);
const NOSSO = 'newcodex_';
const nomeDeLa = (n) => (RESERVADOS.has(n) ? NOSSO + n : n);
function comNomeDeLa(x) {
  if (x.type === 'namespace') return { ...x, name: nomeDeLa(x.name) };
  if (x.type === 'tool_search_output' && Array.isArray(x.tools)) return { ...x, tools: x.tools.map(comNomeDeLa) };
  return x.namespace ? { ...x, namespace: nomeDeLa(x.namespace) } : x;
}
function comNomeDaqui(e) {
  const n = e.item?.namespace;
  return n?.startsWith(NOSSO) && RESERVADOS.has(n.slice(NOSSO.length)) ? { ...e, item: { ...e.item, namespace: n.slice(NOSSO.length) } } : e;
}

/** Quando a cota volta, se o servidor disser. O formato não está documentado para esta rota: aceita os dois do Codex. */
function quandoVolta({ resets_at: em, resets_in_seconds: daqui } = {}) {
  if (Number(em) > 0) return Number(em) * (em < 1e12 ? 1000 : 1);
  return Number(daqui) > 0 ? Date.now() + daqui * 1000 : undefined;
}

export function erroDaResposta(erro, status, requisicao) {
  const { code, message, param } = erro ?? {};
  if (code === 'subscription_sharing_usage_limit_exceeded') return erroApi(tr`Limite de uso do seu plano (ou deste app) atingido. Veja em ${USO}`, { code, limite: true, volta: quandoVolta(erro) });
  if (code === 'subscription_sharing_user_not_eligible') return erroApi(tr`Seu plano ou workspace do ChatGPT não permite uso em outros apps.`, { code });
  // https://developers.openai.com/api/docs/guides/safety-checks/misalignment-monitoring: não repetir, e a pessoa confere o que foi feito.
  if (code === 'misalignment_policy_violation') return erroApi([tr`A OpenAI parou esta conversa: o monitor dela achou que o agente pode ter saído do que você pediu. Isso não prova um erro, e o que ele já fez continua feito: /diff mostra, /undo volta. Esta conversa não pode seguir; para continuar o trabalho, revise o que mudou e use /new.`, message && `(${message})`, requisicao && `[${requisicao}]`].filter(Boolean).join(' '), { code, status });
  const temporario = TEMPORARIOS.includes(code) || status >= 500 || (status === 429 && !code);
  return erroApi([status && `HTTP ${status}`, code, message, param && `(${param})`, requisicao && `[${requisicao}]`].filter(Boolean).join(' ')
    || tr`erro desconhecido da API`, { code, param, status, temporario });
}

async function chama(caminho, { sinal, conta = contaEmUso(), ...opcoes } = {}) {
  let recusado;
  for (;;) {
    const acesso = await token(recusado, conta);
    const r = await fetch(API + caminho, {
      ...opcoes,
      signal: sinal,
      headers: { authorization: `Bearer ${acesso}`, 'content-type': 'application/json', 'user-agent': AGENTE },
    });
    if (r.ok) return r;
    if (r.status === 401 && !recusado) { recusado = acesso; await r.body?.cancel(); continue; } // renova uma vez só
    const texto = await r.text();
    let corpo = {};
    try { corpo = JSON.parse(texto); } catch { /* proxy pode responder HTML */ }
    throw erroDaResposta(corpo.error ?? { message: corpo.detail ? String(corpo.detail) : texto.slice(0, 300) }, r.status, r.headers.get('x-request-id'));
  }
}

/** Modelos que a conta pode usar, na ordem da OpenAI. */
export async function modelos(conta) {
  const { models } = await (await chama('/models', { conta, sinal: AbortSignal.timeout(30_000) })).json();
  return models.filter((m) => m.visibility === 'list').map((m) => ({
    slug: m.slug, descricao: m.description, // a descrição só ajuda o /model auto a escolher
    // context_window é o padrão do Codex; max_context_window é o que o modelo aguenta.
    contexto: m.max_context_window ?? m.context_window,
    esforcos: (m.supported_reasoning_levels ?? []).map((e) => e.effort).filter((e) => e !== 'persistent' && e !== 'ultra'), // só existem dentro do Codex
    padrao: ESFORCO[m.slug.match(/luna/)?.[0]] ?? 'medium',
    verbosidade: m.support_verbosity ? m.default_verbosity : undefined,
    rapido: (m.service_tiers ?? []).some((t) => t.id === 'priority'),
  }));
}

export async function* eventos(corpo) {
  let resto = '';
  for await (const pedaco of corpo.pipeThrough(new TextDecoderStream())) {
    const blocos = (resto + pedaco).split(/\r?\n\r?\n/);
    resto = blocos.pop();
    for (const bloco of blocos) {
      const dados = bloco.split(/\r?\n/).filter((l) => l.startsWith('data:')).map((l) => l.slice(5).trimStart()).join('\n');
      if (dados && dados !== '[DONE]') yield JSON.parse(dados);
    }
  }
}

/** Uma conexão por conversa. Sabe o que o servidor já tem, para mandar só o que é novo. */
export class Fio {
  #ws = null;
  #falhas = 0;
  #sabe = null; // { id, modelo, historico, ate }: até onde do histórico vai a última resposta
  #tokens = 0; // tamanho da conversa na última resposta
  #desde = 0; // quando a conexão abriu
  #abrindo = null; // promessa de adianta()
  #sobra = null; // promessa: a resposta interrompida que ainda ocupa a conexão terminou?

  /** A conta da conversa: uma chamada atrasada, depois de trocar de conta, não pode levar esta conversa para a outra. */
  constructor(conta = contaEmUso()) { this.conta = conta; }

  /** O histórico foi reescrito: a próxima chamada manda tudo de novo. */
  esquece() { this.#sabe = null; this.claude?.esquece(); this.opencode?.esquece(); }
  fecha() { this.#ws?.close(); this.#ws = null; this.#sabe = null; for (const m of ['claude', 'opencode']) { this[m]?.fecha(); this[m] = null; } }

  /**
   * Medido na rota do ChatGPT (dez/2026): o cache fica preso à conexão. Fechá-la a cada Esc fazia o pedido seguinte pagar
   * a conversa inteira de novo, e cancelar a resposta por aqui o servidor não aceita. Então ela termina sozinha, ignorada.
   */
  #abandona(ws) {
    const relogio = setTimeout(() => ws.close(), ABANDONADA);
    relogio.unref?.();
    this.#sobra = new Promise((ok) => {
      const fim = (livre) => { clearTimeout(relogio); ws.removeEventListener('message', ouve); ok(livre); };
      const ouve = (m) => { if (/^(error|response\.(completed|failed|incomplete))$/.test(JSON.parse(m.data).type)) fim(true); };
      ws.addEventListener('message', ouve);
      ws.addEventListener('close', () => fim(false), { once: true });
    });
  }

  /** Abre a conexão antes de precisar dela: a primeira resposta não espera por isso. Se falhar, quem for usar tenta de novo. */
  adianta() {
    if (globalThis.WebSocket) this.#abrindo ??= this.#liga(AbortSignal.timeout(10_000), true).catch(() => {}).finally(() => { this.#abrindo = null; });
  }

  async #liga(sinal, adiantado) {
    if (!adiantado) await this.#abrindo;
    // O servidor encerra em 60 minutos, e no meio de uma resposta ela se perderia: troca entre uma e outra.
    if (this.#ws && !this.#sobra && Date.now() - this.#desde > VIDA) this.fecha();
    if (this.#sobra) {
      const livre = await Promise.race([this.#sobra, espera(ESPERA_ABANDONADA, false, { signal: sinal, ref: false })]);
      this.#sobra = null;
      if (!livre) this.fecha();
    }
    if (this.#ws?.readyState === WebSocket.OPEN) return this.#ws;
    this.#sabe = null;
    const ws = new WebSocket(`${API.replace('https', 'wss')}/responses`, { headers: { authorization: `Bearer ${await token(undefined, this.conta)}`, 'user-agent': AGENTE } });
    await new Promise((ok, erro) => {
      const prazo = AbortSignal.any([sinal, AbortSignal.timeout(10_000)]);
      const desiste = () => { ws.close(); erro(new Error(tr`WebSocket não abriu`)); };
      prazo.addEventListener('abort', desiste, { once: true });
      ws.addEventListener('open', () => { prazo.removeEventListener('abort', desiste); ok(); }, { once: true });
      ws.addEventListener('error', desiste, { once: true });
    });
    this.#desde = Date.now();
    return (this.#ws = ws);
  }

  /**
   * Envia e devolve os eventos. `historico` é o array da conversa; `extra` são itens só desta chamada.
   * Depois do fim, quem chama acrescenta ao histórico exatamente os itens recebidos.
   */
  async* pede(corpo, historico, extra, sinal) {
    for (;;) {
      try {
        const daqui = corpo.tools ? { ...corpo, tools: corpo.tools.map(comNomeDeLa) } : corpo;
        for await (const e of this.#manda(daqui, historico, extra, sinal)) yield comNomeDaqui(e);
        return;
      } catch (e) { // ela reservou mais um nome: o pedido foi recusado antes de começar, e vai de novo com o nome trocado
        const n = /reserved namespace '([^']+)'/.exec(e.message)?.[1];
        if (!n || n.startsWith(NOSSO) || RESERVADOS.has(n) || !corpo.tools?.some((t) => t.type === 'namespace' && t.name === n)) throw e;
        RESERVADOS.add(n);
      }
    }
  }

  async* #manda(corpo, historico, extra, sinal) {
    if (globalThis.WebSocket && this.#falhas < 2) {
      let ws;
      try {
        ws = await this.#liga(sinal);
        this.#falhas = 0;
      } catch {
        sinal.throwIfAborted();
        this.#falhas++; // rede que bloqueia WebSocket: segue por HTTP, com cache pior
      }
      if (ws) return yield* this.#porWs(ws, corpo, historico, extra, sinal);
    }
    const r = await chama('/responses', { conta: this.conta, method: 'POST', body: JSON.stringify(cofre.paraFora({ ...corpo, input: [...nossos(historico), ...extra], stream: true })), sinal });
    yield* eventos(r.body);
  }

  async* #porWs(ws, corpo, historico, extra, sinal) {
    const fila = [];
    let acorda = () => {};
    const poe = (e) => { fila.push(e); acorda(); };
    const chegou = (m) => poe(JSON.parse(m.data));
    const caiu = () => poe({ caiu: true });
    ws.addEventListener('message', chegou);
    ws.addEventListener('close', caiu);
    sinal.addEventListener('abort', caiu, { once: true });
    const s = this.#sabe;
    const continua = s && s.modelo === corpo.model && s.historico === historico && s.ate <= historico.length;
    let terminou = false;
    try {
      ws.send(JSON.stringify(cofre.paraFora({ type: 'response.create', ...corpo, ...(continua ? { previous_response_id: s.id, input: [...nossos(historico.slice(s.ate)), ...extra] } : { input: [...nossos(historico), ...extra] }) })));
      this.#sabe = null;
      let itens = 0;
      for (;;) {
        if (!fila.length) {
          const mudo = new AbortController();
          await Promise.race([new Promise((ok) => { acorda = ok; }), espera(SILENCIO, undefined, { signal: mudo.signal }).then(() => poe({ caiu: true }), () => {})]);
          mudo.abort();
        }
        const e = fila.shift();
        sinal.throwIfAborted();
        if (e.caiu) throw erroApi(tr`a conexão caiu`, { temporario: true });
        if (e.type === 'response.output_item.done') itens++;
        if (e.type === 'error') throw erroDaResposta(e.error ?? e, e.status);
        if (/^response\.(completed|failed|incomplete)$/.test(e.type)) {
          terminou = true;
          this.#tokens = e.response.usage?.total_tokens ?? this.#tokens;
          if (e.type === 'response.completed' && !extra.length) this.#sabe = { id: e.response.id, modelo: corpo.model, historico, ate: historico.length + itens };
        }
        yield e;
        if (terminou) return;
      }
    } finally {
      ws.removeEventListener('message', chegou);
      ws.removeEventListener('close', caiu);
      sinal.removeEventListener('abort', caiu);
      // Resposta pela metade ainda chegaria e se misturaria com a próxima.
      if (!terminou && sinal.aborted && this.#tokens >= VALE_GUARDAR && ws.readyState === WebSocket.OPEN) this.#abandona(ws);
      else if (!terminou) this.fecha();
    }
  }
}
