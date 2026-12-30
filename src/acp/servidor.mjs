// `newcodex acp`: o NewCodex dentro de um editor que fala ACP (Zed, JetBrains, Neovim). O editor mostra e pergunta; o agente é o mesmo do terminal.
// Docs: https://agentclientprotocol.com/protocol/v1/overview
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { textoDe } from '../agente/compacta.mjs';
import { Sessao } from '../agente/agente.mjs';
import { FERRAMENTAS, limpa } from '../ferramentas/ferramentas.mjs';
import { VERSAO } from '../versao.mjs';
import { tr } from '../idioma.mjs';
import { Conexao, ErroRpc } from './linhas.mjs';

const MODOS = () => [{ id: 'ask', name: tr`Perguntar`, description: tr`pergunta antes de mudar algo` }, { id: 'auto', name: tr`Automático`, description: tr`só pergunta no que é destrutivo ou fora do projeto` }, { id: 'plan', name: tr`Plano`, description: tr`só lê e propõe` }];
const TIPOS = { read_file: 'read', list_dir: 'read', search: 'search', find_files: 'search', code: 'search', shell: 'execute', run_program: 'execute', run_before: 'execute', terminal: 'execute', debug: 'execute', play_game: 'execute', delete_file: 'delete', move_file: 'move', copy_file: 'edit' };
const tipoDe = (nome) => TIPOS[nome] ?? (FERRAMENTAS[nome]?.edita ? 'edit' : 'other');
const texto = (t) => ({ type: 'text', text: t });
const conteudo = (t) => [{ type: 'content', content: texto(t) }];
const cheio = (p) => path.resolve(p);

/** O que a pessoa escreveu no editor: texto, imagem, arquivo citado e trecho colado. */
export function pedidoDe(blocos) {
  const partes = blocos.map((b) => {
    if (b.type === 'text') return { type: 'input_text', text: b.text };
    if (b.type === 'image') return { type: 'input_image', image_url: `data:${b.mimeType};base64,${b.data}` };
    if (b.type === 'resource_link') return { type: 'input_text', text: `@${b.uri.startsWith('file:') ? fileURLToPath(b.uri) : b.uri}` };
    if (b.type === 'resource' && typeof b.resource?.text === 'string') return { type: 'input_text', text: `<file uri="${b.resource.uri}">\n${b.resource.text}\n</file>` };
    throw new ErroRpc(`content type not supported: ${b.type}`, -32602);
  });
  return partes.some((p) => p.type === 'input_image') ? partes : partes.map((p) => p.text).join('\n');
}

/** O diff de uma edição, para o editor desenhar. Só do que dá para saber antes de fazer. */
function diffDe(nome, args) {
  if (nome === 'edit_file') return [{ type: 'diff', path: cheio(args.path), oldText: args.old_text, newText: args.new_text }];
  if (nome === 'write_file') { let oldText = null; try { oldText = fs.readFileSync(cheio(args.path), 'utf8'); } catch { /* novo */ } return [{ type: 'diff', path: cheio(args.path), oldText, newText: args.content }]; }
  return null;
}

export class Servidor {
  #sessoes = new Map(); // id -> { sessao, modo, modelo, esforco, controle }
  #vez = Promise.resolve(); // a pasta é do processo: um pedido de cada vez
  pasta = null;

  /** `prepara()` devolve o que cli.mjs monta para uma conversa: { lista, modelo, esforco, extras, ... }. `manda` escreve no editor. */
  constructor({ manda, prepara, liga = async () => null }) {
    Object.assign(this, { prepara, liga });
    this.con = new Conexao({ manda, atende: (m, p) => this.#atende(m, p), ouve: (m, p) => { if (m === 'session/cancel') this.#sessoes.get(p.sessionId)?.controle?.abort(); } });
  }

  recebe(d) { this.con.recebe(d); }

  #diz(id, update) { this.con.avisa('session/update', { sessionId: id, update }); }

  async #atende(metodo, p) {
    switch (metodo) {
      case 'initialize': return { protocolVersion: 1, agentInfo: { name: 'newcodex', title: 'NewCodex', version: VERSAO }, authMethods: [],
        agentCapabilities: { loadSession: true, promptCapabilities: { image: true, embeddedContext: true }, sessionCapabilities: { list: {}, close: {} } } };
      case 'authenticate': return {};
      case 'session/new': return this.#abre(p);
      case 'session/load': return this.#abre(p, p.sessionId);
      case 'session/list': {
        if (p.cwd && !this.pasta) this.#entra(p.cwd);
        if (p.cwd && fs.realpathSync.native(p.cwd) !== this.pasta) return { sessions: [] };
        return { sessions: Sessao.lista().map((s) => ({ sessionId: s.id, cwd: process.cwd(), ...(s.titulo && { title: limpa(String(s.titulo)) }) })) };
      }
      case 'session/close': { const x = this.#sessoes.get(p.sessionId); x?.controle?.abort(); x?.sessao.fecha(); this.#sessoes.delete(p.sessionId); return {}; }
      case 'session/set_mode': { const x = this.#acha(p); if (!MODOS().some((m) => m.id === p.modeId)) throw new ErroRpc('unknown mode', -32602); x.modo = p.modeId; return {}; }
      case 'session/set_config_option': return this.#configura(p);
      case 'session/prompt': return this.#pede(p);
      default: throw new ErroRpc('Method not found', -32601);
    }
  }

  #acha({ sessionId }) {
    const x = this.#sessoes.get(sessionId);
    if (!x) throw new ErroRpc('unknown session', -32002);
    return x;
  }

  #entra(cwd) {
    if (typeof cwd !== 'string' || !path.isAbsolute(cwd)) throw new ErroRpc('"cwd" must be an absolute path', -32602);
    const real = fs.realpathSync.native(cwd);
    // As regras, as fotos e os caminhos são da pasta do processo: outra pasta precisa de outro.
    if (this.pasta && this.pasta !== real) throw new ErroRpc(`this process already works in ${this.pasta}; start another one for ${real}`, -32602);
    if (!this.pasta) { process.chdir(real); this.pasta = real; }
  }

  async #abre({ cwd }, id) {
    this.#entra(cwd);
    let base;
    try { base = this.base ??= await this.prepara(); } catch (e) { throw new ErroRpc(e.message, -32000); } // auth_required: é quase sempre falta de login
    this.mcp ??= this.liga(base);
    if (id !== undefined && !Sessao.lista().some((s) => s.id === id)) throw new ErroRpc('unknown session', -32002);
    if (id) { const antes = this.#sessoes.get(id); if (antes?.controle) throw new ErroRpc('this session is already answering', -32600); antes?.sessao.fecha(); }
    const sessao = id ? Sessao.abre(id, base.extras) : new Sessao({ extras: base.extras, pastas: [] });
    const x = { sessao, modo: 'ask', modelo: base.modelo, esforco: base.esforco };
    this.#sessoes.set(sessao.id, x);
    if (id) this.#repete(sessao);
    return { ...(!id && { sessionId: sessao.id }), modes: { currentModeId: x.modo, availableModes: MODOS() }, configOptions: this.#opcoes(x) };
  }

  /** O que já foi dito, para o editor desenhar a conversa reaberta. */
  #repete({ id, historico }) {
    for (const i of historico) {
      if (i.type === 'message' && i.role !== 'developer') { const t = textoDe(i.content); if (t) this.#diz(id, { sessionUpdate: i.role === 'user' ? 'user_message_chunk' : 'agent_message_chunk', content: texto(t) }); }
      if (i.type === 'function_call' || i.type === 'custom_tool_call') this.#diz(id, { sessionUpdate: 'tool_call', toolCallId: i.call_id, title: i.name, name: i.name, kind: tipoDe(i.name), status: 'completed' });
    }
  }

  #opcoes(x) {
    const niveis = x.modelo.esforcos ?? [];
    return [
      { id: 'mode', name: tr`Modo`, category: 'mode', type: 'select', currentValue: x.modo, options: MODOS().map(({ id, ...m }) => ({ value: id, ...m })) }, // os editores novos leem daqui, e os antigos de `modes`
      { id: 'model', name: tr`Modelo`, category: 'model', type: 'select', currentValue: x.modelo.slug, options: this.base.lista.map((m) => ({ value: m.slug, name: m.slug })) },
      ...(niveis.length ? [{ id: 'effort', name: tr`Esforço`, category: 'thought_level', type: 'select', currentValue: x.esforco ?? x.modelo.padrao ?? niveis[0], options: niveis.map((n) => ({ value: n, name: n })) }] : []),
    ];
  }

  #configura({ configId, value, ...p }) {
    const x = this.#acha(p);
    if (configId === 'mode' && MODOS().some((m) => m.id === value)) x.modo = value;
    else if (configId === 'model') {
      const m = this.base.lista.find((y) => y.slug === value);
      if (!m) throw new ErroRpc('unknown model', -32602);
      Object.assign(x, { modelo: m, esforco: m.esforcos?.includes(x.esforco) ? x.esforco : undefined });
    } else if (configId === 'effort' && x.modelo.esforcos?.includes(value)) x.esforco = value;
    else throw new ErroRpc('unknown option or value', -32602);
    return { configOptions: this.#opcoes(x) };
  }

  /** A `ui` que o agente chama, falando com o editor. */
  #ui(id, x) {
    const vistas = new Set();
    const acao = (t, chamada, args, status) => {
      const [titulo] = limpa(t).split('\n');
      const caminhos = (() => { try { return FERRAMENTAS[chamada.name].caminhos(args).map((p) => ({ path: cheio(p) })); } catch { return []; } })();
      const nova = !vistas.has(chamada.call_id);
      vistas.add(chamada.call_id);
      const dados = { toolCallId: chamada.call_id, title: titulo, name: chamada.name, kind: tipoDe(chamada.name), status, locations: caminhos, rawInput: args, content: diffDe(chamada.name, args ?? {}) ?? conteudo(limpa(t)) };
      this.#diz(id, { sessionUpdate: nova ? 'tool_call' : 'tool_call_update', ...dados });
      return dados;
    };
    const ultimas = new Map();
    const fala = (t) => this.#diz(id, { sessionUpdate: 'agent_message_chunk', content: texto(t) });
    let falou = false;
    return {
      mensagem: () => { if (falou) fala('\n\n'); falou = false; },
      texto: (t) => { falou = true; fala(limpa(t)); },
      raciocinio: (t) => this.#diz(id, { sessionUpdate: 'agent_thought_chunk', content: texto(limpa(t)) }),
      aviso: (t) => this.#diz(id, { sessionUpdate: 'agent_thought_chunk', content: texto(`\n${limpa(t)}\n`) }),
      ferramenta: (t, perguntar, chamada, args) => { ultimas.set(chamada.call_id, acao(t, chamada, args, perguntar ? 'pending' : 'in_progress')); },
      saida: () => {}, uso: () => {},
      resultado: (nome, r, chamada) => {
        if (!vistas.has(chamada.call_id)) return;
        const dito = limpa(typeof r === 'string' ? r : textoDe(r.filter((p) => p.text))).slice(-20_000);
        const erro = nome === 'erro';
        this.#diz(id, { sessionUpdate: 'tool_call_update', toolCallId: chamada.call_id, status: erro ? 'failed' : 'completed', ...((erro || !FERRAMENTAS[chamada.name]?.edita) && dito && { content: conteudo(dito) }) });
      },
      plano: (passos) => this.#diz(id, { sessionUpdate: 'plan', entries: passos.map((s) => ({ content: limpa(s.step), priority: 'medium', status: s.status })) }),
      aprova: async (sinal, perigo, chamada) => {
        const { outcome: r } = await this.con.pede('session/request_permission', { sessionId: id, toolCall: ultimas.get(chamada.call_id) ?? { toolCallId: chamada.call_id }, options: [
          { optionId: 'sim', name: tr`Permitir`, kind: 'allow_once' }, ...(perigo ? [] : [{ optionId: 'sempre', name: tr`Permitir ${chamada.name} até o fim da conversa`, kind: 'allow_always' }]), { optionId: 'nao', name: tr`Negar`, kind: 'reject_once' }] }, { sinal });
        sinal?.throwIfAborted();
        return r?.outcome === 'selected' && ['sim', 'sempre'].includes(r.optionId) ? r.optionId : '';
      },
      aprovaPlano: async (sinal, plano) => {
        const toolCallId = `plano-${Date.now()}`;
        const { outcome: r } = await this.con.pede('session/request_permission', { sessionId: id, toolCall: { toolCallId, title: tr`Implementar este plano?`, kind: 'switch_mode', status: 'pending', content: conteudo(limpa(plano)) }, options: [{ optionId: 'sim', name: tr`Implementar`, kind: 'allow_once' }, { optionId: 'nao', name: tr`Continuar planejando`, kind: 'reject_once' }] }, { sinal });
        sinal?.throwIfAborted();
        if (r?.outcome !== 'selected' || r.optionId !== 'sim') return { acao: 'nao' };
        x.modo = 'ask';
        this.#diz(id, { sessionUpdate: 'current_mode_update', currentModeId: 'ask' });
        this.#diz(id, { sessionUpdate: 'config_option_update', configOptions: this.#opcoes(x) });
        return { acao: 'aqui' };
      },
    };
  }

  async #pede({ prompt, ...p }) {
    const x = this.#acha(p);
    if (x.controle) throw new ErroRpc('this session is already answering', -32600);
    const pedido = pedidoDe(prompt ?? []);
    const controle = x.controle = new AbortController();
    const antes = this.#vez;
    const { promise, resolve } = Promise.withResolvers();
    this.#vez = promise;
    try {
      await antes;
      controle.signal.throwIfAborted();
      const { base } = this;
      await x.sessao.turno(pedido, { ...base, modelo: x.modelo, esforco: x.esforco, escolher: undefined, planejando: x.modo === 'plan', mcp: await this.mcp, ui: this.#ui(p.sessionId, x), sinal: controle.signal,
        orcamento: () => base.orcamento, auto: () => x.modo === 'auto', bypass: () => false });
      for (const f of x.sessao.turnos.at(-1)?.prova ?? []) this.#diz(p.sessionId, { sessionUpdate: 'agent_thought_chunk', content: texto(`\n${{ ok: '✓', erro: '✗' }[f.tom] ?? '!'} ${limpa(f.texto)}`) });
      return { stopReason: 'end_turn' };
    } catch (e) {
      if (controle.signal.aborted) return { stopReason: 'cancelled' };
      if (e.code === 'refusal') return { stopReason: 'refusal' };
      throw new ErroRpc(e.message);
    } finally { x.controle = null; resolve(); }
  }

  fecha() { for (const x of this.#sessoes.values()) { x.controle?.abort(); x.sessao.fecha(); } this.#sessoes.clear(); this.con.fecha(); }
}
