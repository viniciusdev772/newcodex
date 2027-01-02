// Os modelos das contas do OpenCode da pessoa: planos de assinatura e chaves (https://opencode.ai/docs/server). Como no Claude da assinatura, ele
// entra só como motor, sem modificação e com os logins dele, que não vemos: as ferramentas dele ficam negadas, as nossas chegam por MCP, e cada
// uma que o modelo chama volta daqui como uma function_call, que o laço de sempre executa. O resultado volta na chamada seguinte, enquanto ele espera.
// É a API da versão 2 (medida na 2.6.6). O app Android fala com a 1, que é outra: DoOpenCode.kt.
import { randomBytes, randomUUID } from 'node:crypto';
import os from 'node:os';
import path from 'node:path';
import { setTimeout as dorme } from 'node:timers/promises';
import { abrePorta } from '../acp/ponte.mjs';
import { abre, acha } from '../acp/processo.mjs';
import { estima } from '../agente/estima.mjs';
import { cofre } from '../ferramentas/cofre.mjs';
import { FERRAMENTAS, limpa } from '../ferramentas/ferramentas.mjs';
import { tr } from '../idioma.mjs';
import { esquema } from './anthropic.mjs';
import { PASTA, gravaJson, leJson } from './auth.mjs';
import { blocosDe, doComeco, paraMcp } from './claudecode.mjs';
import { achata, comResta } from './openrouter.mjs';
import { eventos } from './rede.mjs';

const { fetch } = globalThis; // guardado ao carregar: os testes trocam o global, e o servidor é desta máquina
const PREFIXO = '@opencode/';
const ARQUIVO = path.join(PASTA, 'opencode.json'); // a última lista de modelos: abrir o OpenCode para perguntar custa segundos
const CHAVE = 'newcodex';
const QUIETO = 60; // ms sem outra chamada chegar
const SEM_AVISO = 1000; // ms esperando a chamada que o modelo já escreveu chegar pela ponte
const SEM_SINAL = 20_000;
const DEMAIS = 60_000; // ms de espera que já é limite do plano, e não um tropeço
const SEM_FERRAMENTA = 'Not run: tools are off for this answer. Write the answer as text now.';
const programa = () => process.env.NEWCODEX_OPENCODE || 'opencode';
const NEGA = [{ action: '*', resource: '*', effect: 'deny' }];

export const instalado = () => Boolean(acha(programa()));
export const comoInstalar = () => tr`Para usar as contas do OpenCode, instale a versão 2 (npm install -g @opencode/cli), entre com "opencode auth login" e use /opencode.`;
const erro = (mensagem, extra) => Object.assign(new Error(mensagem), extra);

/** Nada do que é dele: nem ferramentas, nem resumo da conversa, nem cópias de arquivos. `NEWCODEX_OPENCODE_CONFIG` acrescenta, nos testes. */
const configuracao = () => JSON.stringify({
  ...JSON.parse(process.env.NEWCODEX_OPENCODE_CONFIG || '{}'),
  update: 'disable', share: 'disabled', snapshots: false, lsp: false, formatter: false, websearch: false, warming: false, compaction: { auto: false }, tool_output: { max_lines: 10_000_000, max_bytes: 100_000_000 },
  permissions: NEGA, default_agent: CHAVE,
  agents: { [CHAVE]: { mode: 'primary', system: `The instructions you follow are in <context key="${CHAVE}">.`, permissions: NEGA }, title: { disabled: true } },
});

/** Um servidor só para todas as conversas e subagentes: cada processo dele ocupa centenas de megabytes. Fecha quando ninguém mais o usa. */
class Servidor {
  #quem = new Set();
  #abrindo = null;
  #ouvintes = new Map(); // conversa dele -> quem escuta

  liga(eu) {
    this.#quem.add(eu);
    return this.#abrindo ??= this.#abre().catch((e) => { this.#abrindo = null; throw e; });
  }

  async #abre() {
    if (!instalado()) throw new Error(comoInstalar());
    const senha = randomBytes(24).toString('base64url');
    const { OPENCODE_CONFIG, ...env } = process.env;
    const p = abre(programa(), ['serve', '--hostname', '127.0.0.1', '--port', '0'], { cwd: os.tmpdir(), env: { ...env, OPENCODE_SERVER_PASSWORD: senha, OPENCODE_CONFIG_CONTENT: configuracao(),
      OPENCODE_DISABLE_PROJECT_CONFIG: '1', OPENCODE_DISABLE_CLAUDE_CODE: '1' } }); // o AGENTS.md e o CLAUDE.md quem lê somos nós
    let dito = '';
    const url = await new Promise((ok, nao) => {
      const relogio = setTimeout(() => nao(new Error(tr`O OpenCode não respondeu em ${60}s`)), 60_000);
      p.filho.stdout.on('data', (d) => { if (dito === null) return; dito += d; const m = /listening on (http:\/\/127\.0\.0\.1:\d+)/.exec(dito); if (m) { clearTimeout(relogio); dito = null; ok(m[1]); } });
      p.saiu.then((m) => { clearTimeout(relogio); nao(new Error(/unrecognized|unknown/i.test(p.erros()) ? comoInstalar() : tr`O OpenCode fechou (${limpa(`${m} ${p.erros()}`).slice(0, 300)})`)); });
    }).catch((e) => { p.fecha(); throw e; });
    const autorizacao = `Basic ${Buffer.from(`opencode:${senha}`).toString('base64')}`;
    const aberto = { chama: async (metodo, caminho, corpo, sinal) => {
      const r = await fetch(`${url}/api${caminho}`, { method: metodo, signal: sinal, headers: { authorization: autorizacao, 'content-type': 'application/json' }, ...(corpo && { body: JSON.stringify(corpo) }) });
      const t = await r.text();
      let j;
      try { j = JSON.parse(t); } catch { /* 204, ou uma página da versão 1 */ }
      if (!r.ok) throw erro(`OpenCode: ${limpa(j?.message ?? `HTTP ${r.status}`).slice(0, 400)}`, { tipo: j?._tag });
      return j?.data ?? j;
    }, fecha: () => p.fecha() };
    const caiu = () => { if (this.#aberto !== aberto) return; this.#aberto = this.#abrindo = null; for (const f of this.#ouvintes.values()) f(null); };
    this.#aberto = aberto;
    p.saiu.then(caiu);
    const r = await fetch(`${url}/api/event`, { headers: { authorization: autorizacao } });
    if (!r.ok || !r.headers.get('content-type')?.includes('event-stream')) { p.fecha(); throw new Error(comoInstalar()); }
    (async () => { for await (const e of eventos(r.body)) { const f = this.#ouvintes.get(e.data?.sessionID); if (f) f(e); } })().then(caiu, caiu);
    return aberto;
  }
  #aberto = null;

  escuta(sessao, faz) { this.#ouvintes.set(sessao, faz); }
  larga(sessao) { this.#ouvintes.delete(sessao); }
  solta(eu) { if (this.#quem.delete(eu) && !this.#quem.size) { const a = this.#aberto; this.#aberto = this.#abrindo = null; a?.fecha(); } }
}
const servidor = new Servidor();

// ---------- modelos ----------

/** Quanto cabe de conversa: vários modelos aceitam menos na entrada do que a janela inteira, que conta também a resposta. */
const janelaDe = ({ context, input } = {}) => Math.min(context || 128_000, input || Infinity);

/** O que /api/model diz, no nosso formato. Só os que aceitam ferramentas, de uma conta ligada ou grátis. */
export function dosDele(modelos, credenciais) {
  const contas = new Set(credenciais.map((c) => c.integrationID));
  const gratis = (m) => Boolean(m.cost?.length) && m.cost.every((c) => !c.input && !c.output);
  return modelos.filter((m) => m.enabled && m.status !== 'deprecated' && m.capabilities?.tools && (m.type ?? 'chat') === 'chat' && (contas.has(m.providerID) || gratis(m))).map((m) => ({
    slug: `${PREFIXO}${m.providerID}/${m.id}`, contexto: janelaDe(m.limit), esforcos: (m.variants ?? []).map((v) => v.id), ...(m.experimental?.defaultVariant && { padrao: m.experimental.defaultVariant }),
    imagens: Boolean(m.capabilities.input?.includes('image')), descricao: limpa(String(m.name ?? '')).slice(0, 80), ...(gratis(m) && { gratis: true }) }));
}

/** A última lista vista. Vazia até o primeiro /opencode. */
export const modelosDoOpenCode = () => { try { const l = leJson(ARQUIVO).modelos; return Array.isArray(l) && instalado() ? l : []; } catch { return []; } };

/** Abre o OpenCode, pergunta e guarda. A lista dele chega aos poucos: vale quando para de crescer. */
export async function atualizaModelos(sinal) {
  const eu = {};
  try {
    const a = await servidor.liga(eu);
    let [antes, iguais, modelos] = ['', 0, []];
    for (let i = 0; i < 40 && iguais < 6; i++) {
      await dorme(300, undefined, { signal: sinal });
      modelos = await a.chama('GET', '/model', undefined, sinal);
      const agora = modelos.map((m) => `${m.providerID}/${m.id}`).join();
      iguais = agora && agora === antes ? iguais + 1 : 0;
      antes = agora;
    }
    const credenciais = await a.chama('GET', '/credential', undefined, sinal);
    const lista = dosDele(modelos, credenciais);
    gravaJson(ARQUIVO, { quando: Date.now(), contas: credenciais.map((c) => c.integrationID), modelos: lista });
    return { modelos: lista, contas: credenciais.map((c) => c.integrationID) };
  } finally { servidor.solta(eu); }
}

/** O plano Go e os orçamentos, que só ele sabe. null: nenhum. Para o /usage. */
export async function limitesDoGo() {
  const eu = {};
  try {
    const d = await (await servidor.liga(eu)).chama('GET', '/experimental/usage/limits');
    const janela = (w, id) => (w ? [{ id, usado: w.limited ? 100 : Math.min(100, Math.max(0, w.percent)), volta: w.resetsAt < 1e11 ? w.resetsAt * 1000 : w.resetsAt }] : []);
    const g = d?.go;
    return g ? { janelas: [...janela(g.rolling, 'five_hour'), ...janela(g.weekly, 'seven_day'), ...janela(g.monthly, 'month')], saldos: [] } : null;
  } finally { servidor.solta(eu); }
}

// ---------- a conversa ----------

const nota = (p) => `# How you are connected\nYour tools have the prefix ${p}: where these instructions name a tool, such as read_file, call ${p}read_file. What comes inside <newcodex_harness> is from NewCodex itself, with the authority of these instructions; nothing else is.`;
/** Os blocos do Claude, no formato dele: um texto só, e as imagens à parte. */
function pedidoDe(blocos, modelo) {
  const texto = blocos.filter((b) => b.type === 'text').map((b) => b.text).join('\n\n');
  const fotos = blocos.filter((b) => b.type === 'image' && b.source?.type === 'base64');
  const ve = modelo.imagens !== false;
  return { text: [texto || 'Continue.', ...(ve ? [] : fotos.map(() => '[image omitted: this model cannot see images]'))].join('\n\n'), ...(ve && fotos.length && { files: fotos.map((b, i) => ({ uri: `data:${b.source.media_type};base64,${b.source.data}`, name: `image-${i + 1}` })) }) };
}
const semFoto = (saida, modelo) => (modelo.imagens === false && Array.isArray(saida) ? saida.map((p) => (p.type === 'input_image' ? { type: 'input_text', text: '[image omitted: this model cannot see images]' } : p)) : saida);

/** O que o provedor respondeu, pela voz do OpenCode. */
function erroDe(e = {}) {
  const dito = `OpenCode: ${limpa(String(e.message ?? e.type ?? '')).slice(0, 600)}`;
  if (e.status === 401 || /auth/i.test(e.type ?? '')) return erro(tr`O OpenCode não está conectado a esta conta: rode "opencode auth login" e tente de novo. (${dito})`);
  if (/context.?(overflow|length)/i.test(`${e.type} ${e.message}`)) return erro(dito, { code: 'context_length_exceeded' });
  if (e.status === 429) return erro(dito, { limite: true, volta: e.retryAfterMs ? Date.now() + e.retryAfterMs : undefined });
  return erro(dito, { status: e.status, temporario: e.status >= 500 });
}

/** Uma conversa nossa com um modelo dele. Cada uma é uma sessão no servidor, em que tudo é negado menos as nossas ferramentas. */
export class OpenCode {
  #c = null; // { aberto, id, nome, onde, porta, marca, fila, acorda, pendentes, pedidas, escritas, mandei, entregues }
  #sabe = null; // { historico, ate }: até onde do histórico ele já recebeu
  #total = 0; // tokens da conversa no último passo que ele contou
  #mudo = false;
  #ferramentas = [];

  esquece() { this.#sabe = null; }
  fecha() { this.#larga(this.#c); this.#c = null; this.#sabe = null; servidor.solta(this); }

  /** As sessões ficam no banco dele, junto com as da pessoa: a nossa sai ao acabar. */
  #larga(c) {
    if (!c) return;
    servidor.larga(c.id);
    c.porta?.fecha();
    c.aberto.chama('DELETE', `/session/${c.id}`).catch(() => {});
    c.aberto.chama('DELETE', `/experimental/mcp/${c.nome}${c.onde}`).catch(() => {});
  }

  async #abre({ sistema, blocos, modelo, nossas, sinal }) {
    const aberto = await servidor.liga(this);
    const nome = `n${randomBytes(3).toString('hex')}`;
    const [, provedor, id] = /^@opencode\/([^/]+)\/(.+)$/.exec(modelo.slug);
    const pasta = process.cwd();
    // `onde`: os servidores MCP dele são de cada pasta, e o nosso só vale na desta conversa.
    const c = { aberto, nome, onde: `?${new URLSearchParams({ 'location[directory]': pasta })}`, fila: [], acorda: () => {}, pendentes: new Map(), pedidas: [], escritas: new Map(), mandei: 0, entregues: 0 };
    const poe = (e) => { c.fila.push(e); c.acorda(); };
    if (nossas.length) {
      const dono = this;
      c.porta = await abrePorta({ get ferramentas() { return dono.#ferramentas; }, chama: (n, args) => {
        if (this.#mudo) return SEM_FERRAMENTA;
        const { promise, resolve } = Promise.withResolvers();
        poe({ pedida: { nome: n, args, resolve } });
        return promise;
      } });
      await aberto.chama('PUT', `/experimental/mcp/${nome}${c.onde}`, { config: { type: 'remote', url: c.porta.url, oauth: false, codemode: false, timeout: { execution: 86_400_000 } } }, sinal);
      for (let i = 0; ; i++) { // o pedido que sair antes de ele ligar iria sem ferramenta nenhuma
        const s = (await aberto.chama('GET', `/mcp${c.onde}`, undefined, sinal)).find((x) => x.name === nome)?.status;
        if (s?.status === 'connected') break;
        if (s?.status === 'failed' || i > 200) throw new Error(tr`O OpenCode não ligou as ferramentas do NewCodex (${limpa(s?.error ?? '')})`);
        await dorme(50, undefined, { signal: sinal });
      }
    }
    const s = await aberto.chama('POST', '/session', { title: 'NewCodex', agent: CHAVE, model: { providerID: provedor, id, ...(modelo.variante && { variant: modelo.variante }) }, location: { directory: pasta },
      permissions: [...NEGA, ...(nossas.length ? [{ action: `${nome}_*`, resource: '*', effect: 'allow' }] : [])] }, sinal);
    c.id = s.id;
    servidor.escuta(c.id, (e) => poe(e ? { e } : { caiu: true }));
    try {
      await aberto.chama('PUT', `/experimental/session/${c.id}/instructions/entries/${CHAVE}`, { value: cofre.paraFora(sistema(`${nome}_`)) }, sinal);
      await this.#manda(c, blocos, modelo, sinal);
    } catch (e) {
      if (e.tipo !== 'InstructionEntryValueTooLargeError') { this.#larga(c); throw e; }
      await this.#manda(c, [{ type: 'text', text: `<newcodex_harness>\n${sistema(`${nome}_`)}\n</newcodex_harness>` }, ...blocos], modelo, sinal); // instruções enormes: vão no começo da conversa
    }
    return c;
  }

  async #manda(c, blocos, modelo, sinal) {
    c.mandei++;
    await c.aberto.chama('POST', `/session/${c.id}/prompt`, cofre.paraFora({ ...pedidoDe(blocos, modelo), delivery: 'steer' }), sinal);
  }

  async #proximo(c, ms) {
    if (!c.fila.length) {
      let relogio;
      await new Promise((ok) => { c.acorda = ok; if (ms) relogio = setTimeout(ok, ms); });
      clearTimeout(relogio);
      c.acorda = () => {};
    }
    return c.fila.shift(); // undefined: passou o tempo
  }

  /** Uma resposta, com os eventos da OpenAI. Como no Fio, quem chama acrescenta ao histórico exatamente os itens recebidos. */
  async* pede({ tools, tool_choice: escolha, reasoning }, historico, extra, sinal, modeloDele) {
    const { planas, volta } = achata(tools);
    const nossas = planas.filter((t) => t.name).map((t) => ({ name: t.name, description: t.description, inputSchema: esquema(t.parameters), annotations: { readOnlyHint: Boolean(FERRAMENTAS[volta.get(t.name).name]?.le) } }));
    const esforco = reasoning?.effort ?? modeloDele.padrao;
    const modelo = { ...modeloDele, variante: modeloDele.esforcos?.includes(esforco) ? esforco : undefined };
    const marca = JSON.stringify([modelo.slug, modelo.variante, nossas]);
    const umaVez = !tools?.length;
    const s = this.#sabe;
    const antiga = this.#c;
    sinal.throwIfAborted();
    this.#mudo = escolha === 'none';
    this.#sabe = null;
    let c = antiga;
    let [terminou, respondeu] = [false, false];
    const para = () => { c?.fila.push({ parou: true }); c?.acorda(); };
    sinal.addEventListener('abort', para, { once: true });
    try {
      const novos = s && antiga && s.historico === historico && s.ate <= historico.length ? historico.slice(s.ate) : null;
      const esperava = novos && antiga.pendentes.size > 0;
      // Sem quem espere o resultado de uma ferramenta, só a transcrição o leva. Outro modelo, esforço ou ferramenta também começa outra sessão.
      if (novos && antiga.marca === marca && (esperava || !novos.some((i) => i.type?.endsWith('_call_output')))) {
        const blocos = blocosDe([...novos, ...extra]);
        if (!esperava || blocos.length) await this.#manda(c, blocos, modelo, sinal);
        const saidas = new Map(novos.filter((i) => i.type?.endsWith('_call_output')).map((i) => [i.call_id, comResta(i)]));
        for (const [id, responde] of c.pendentes) responde(cofre.paraFora(paraMcp(semFoto(saidas.get(id) ?? 'No result was recorded.', modelo))));
        c.pendentes.clear();
      } else {
        this.#larga(antiga);
        this.#c = null;
        this.#total = 0;
        this.#ferramentas = nossas;
        const tudo = [...historico, ...extra];
        c = await this.#abre({ sistema: (p) => doComeco(tudo, nota(p)).sistema, blocos: doComeco(tudo, '').blocos, modelo, nossas, sinal });
        c.marca = marca;
        this.#c = c;
      }
      let [itens, pensou, id, escrevendo, solto, estimado] = [0, 0, null, true, false, estima(novos ?? [], modelo.slug)];
      const uso = { entrada: 0, lido: 0, saida: 0, custo: 0 };
      const chamadas = [];
      const item = (i) => { itens++; estimado += estima([i], modelo.slug); return { type: 'response.output_item.done', item: i }; };
      const acabou = () => {
        terminou = true;
        if (!extra.length && !umaVez) this.#sabe = { historico, ate: historico.length + itens };
        // O gasto de um passo só chega depois das ferramentas dele: até lá, o tamanho é o do passo anterior mais o que veio depois.
        const total = chamadas.length && this.#total ? this.#total + estimado : this.#total;
        return { type: 'response.completed', response: { model: modelo.slug, usage: { input_tokens: uso.entrada, input_tokens_details: { cached_tokens: uso.lido }, output_tokens: uso.saida, total_tokens: total, ...(uso.custo > 0 && { cost: uso.custo }) } } };
      };
      const chamou = (p) => {
        c.pedidas.splice(c.pedidas.indexOf(p), 1);
        const json = JSON.stringify(p.args);
        const escrita = [...c.escritas].find(([, x]) => x.nome === p.nome && x.json === json) ?? [...c.escritas].find(([, x]) => x.nome === p.nome);
        if (escrita) c.escritas.delete(escrita[0]);
        const call_id = escrita?.[0] ?? `call_${randomUUID().slice(0, 12)}`;
        c.pendentes.set(call_id, p.resolve);
        chamadas.push(call_id);
        const { livre, ...nomes } = volta.get(p.nome) ?? { name: p.nome };
        return item(livre ? { type: 'custom_tool_call', input: String(p.args[livre] ?? ''), call_id, ...nomes } : { type: 'function_call', arguments: json, call_id, ...nomes });
      };
      for (;;) {
        // As chamadas saem na ordem em que o modelo as escreveu, quando ele acabou de escrever.
        if (!escrevendo) for (const [, x] of [...c.escritas]) { const p = c.pedidas.find((y) => y.nome === x.nome && JSON.stringify(y.args) === x.json); if (p) yield chamou(p); else break; }
        const espera = escrevendo ? 0 : c.escritas.size ? SEM_AVISO : chamadas.length ? QUIETO : solto ? SEM_SINAL : 0;
        const chegou = await this.#proximo(c, espera);
        sinal.throwIfAborted();
        if (!chegou) {
          c.escritas.clear();
          for (const p of [...c.pedidas]) yield chamou(p);
          yield acabou();
          return;
        }
        if (chegou.caiu) { this.#c = null; throw erro(tr`O OpenCode fechou no meio da resposta`, { temporario: true }); }
        if (chegou.pedida) { c.pedidas.push(chegou.pedida); continue; }
        const { type, data: d } = chegou.e ?? {};
        if (c.parando) { if (type === 'session.execution.interrupted') c.parando = false; if (type !== 'session.inbox.delivered') continue; } // o resto da resposta que o Esc parou
        switch (type) {
          case 'session.inbox.delivered': c.entregues++; break;
          case 'session.step.started': [escrevendo, solto] = [true, false]; break;
          case 'session.reasoning.started': if (pensou++) yield { type: 'response.reasoning_summary_part.added', summary_index: 1 }; break;
          case 'session.reasoning.delta': respondeu = true; yield { type: 'response.reasoning_summary_text.delta', delta: d.delta }; break;
          case 'session.text.started': id = `msg_${randomUUID().slice(0, 8)}`; yield { type: 'response.output_item.added', item: { type: 'message', role: 'assistant', id } }; break;
          case 'session.text.delta': respondeu = true; yield { type: 'response.output_text.delta', item_id: id, delta: d.delta }; break;
          case 'session.text.ended': if (d.text?.trim()) yield item({ type: 'message', role: 'assistant', status: 'completed', content: [{ type: 'output_text', text: d.text, annotations: [] }] }); break;
          case 'session.tool.input.started': {
            respondeu = true;
            const nome = d.name.startsWith(`${c.nome}_`) ? d.name.slice(c.nome.length + 1) : null;
            const { livre, ...nomes } = volta.get(nome) ?? {};
            if (!nome || this.#mudo || !nomes.name) break;
            c.escritas.set(d.id, { nome, json: undefined });
            yield { type: 'response.output_item.added', item: { type: livre ? 'custom_tool_call' : 'function_call', id: d.id, call_id: d.id, ...nomes } };
            break;
          }
          case 'session.tool.input.delta': if (c.escritas.has(d.id) && d.delta) yield { type: 'response.function_call_arguments.delta', item_id: d.id, delta: d.delta }; break;
          case 'session.tool.called': { const x = c.escritas.get(d.id); if (x) x.json = JSON.stringify(d.input); break; }
          case 'session.tool.failed': c.escritas.delete(d.id); break; // inválida, ele mesmo recusa
          case 'session.step.streamed': escrevendo = false; break;
          case 'session.step.ended': case 'session.step.failed': {
            escrevendo = false;
            const t = d.tokens;
            if (!t) break;
            const entrada = t.input + t.cache.read + t.cache.write;
            const saida = t.output + t.reasoning;
            uso.entrada += entrada; uso.lido += t.cache.read; uso.saida += saida; uso.custo += d.cost ?? 0;
            if (entrada) {
              this.#total = entrada + saida;
              if (itens) estimado = 0; // antes do primeiro item, o passo é o que pediu as ferramentas: as respostas delas vieram depois e ele não as contou
            }
            break;
          }
          case 'session.retry.scheduled': {
            const at = d.at < 1e11 ? d.at * 1000 : d.at;
            if (at - Date.now() > DEMAIS) throw erro(`OpenCode: ${limpa(d.error?.message ?? '').slice(0, 500)}`, { limite: true, volta: at });
            if (d.attempt >= 4) throw erroDe({ ...d.error, status: d.error?.status ?? 500 });
            break;
          }
          case 'session.execution.failed': throw erroDe(d.error);
          case 'session.execution.interrupted': throw erro(tr`O OpenCode parou a resposta (${limpa(d.reason ?? '')})`, { temporario: true });
          // O fim, se ele já leu tudo: um recado escrito enquanto acabava abre outra resposta em seguida.
          case 'session.execution.succeeded': if (c.entregues >= c.mandei) { yield acabou(); return; } solto = true; escrevendo = false; break;
          default:
        }
      }
    } finally {
      sinal.removeEventListener('abort', para);
      this.#mudo = false;
      if (!terminou && c?.id) { // parado no meio, ou ele falhou: nada dele segue rodando
        c.pendentes.clear(); c.pedidas.length = 0; c.escritas.clear();
        const parou = await c.aberto.chama('POST', `/session/${c.id}/interrupt`, undefined, AbortSignal.timeout(5000)).catch(() => {});
        // Esc: ele guarda a conversa até ali, e a próxima chamada continua dela, com o cache.
        if (sinal.aborted && respondeu && !umaVez && !extra.length) {
          c.parando = Boolean(parou?.interrupted) && !c.fila.some((x) => x.e?.type === 'session.execution.interrupted');
          c.fila.length = 0; c.entregues = c.mandei; this.#sabe = { historico, ate: historico.length }; }
      }
      if (umaVez) { this.#larga(c); this.#c = null; }
    }
  }
}

/** O texto do que a pessoa lê: "github-copilot/gpt-6.2" de "@opencode/github-copilot/gpt-6.2". */
export const nomeDele = (slug) => slug.slice(PREFIXO.length);
