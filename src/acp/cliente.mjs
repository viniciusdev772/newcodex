// Um agente que fala ACP, aberto por nós: Gemini, Codex, OpenCode, Copilot e outros. Versão 1 do protocolo: a 2 ainda é prévia, e todo agente fala a 1.
// Docs: https://agentclientprotocol.com/protocol/v1/overview
import { limpa } from '../ferramentas/ferramentas.mjs';
import { tr } from '../idioma.mjs';
import { VERSAO } from '../versao.mjs';
import { Conexao, ErroRpc } from './linhas.mjs';
import { abrePorta } from './ponte.mjs';
import { abre } from './processo.mjs';

const ABRIR = 60_000; // ms: um npx pode ter de baixar o programa
const DESISTIR = 5000; // ms entre pedir para parar e encerrar o programa
const textoDoBloco = (c) => (c?.type === 'text' ? c.text : c?.type === 'resource' ? c.resource?.text ?? '' : '');
/** O texto do resultado de uma ação: a saída, ou o nome dos arquivos que mudaram. */
const saidaDe = (conteudo) => (conteudo ?? []).map((c) => (c.type === 'content' ? textoDoBloco(c.content) : c.type === 'diff' ? `${c.path}` : '')).filter(Boolean).join('\n');

export class Acp {
  #proc = null;
  #con = null;
  #porta = null;
  #vez = null;
  #ligando = null;
  #acoes = new Map(); // id -> o que já se sabe da ação: as atualizações trazem só o que mudou
  conversa = null;

  /** `quem` é { comando, args, env }. */
  constructor(quem, { ferramentas = [], chama = async () => '' } = {}) { Object.assign(this, { quem, ferramentas, chama }); }

  liga() { return this.#ligando ??= this.#abre().catch((e) => { this.desliga(); throw e; }); }

  async #abre() {
    const proc = this.#proc = abre(this.quem.comando, this.quem.args ?? [], { env: { ...process.env, ...this.quem.env } });
    const con = this.#con = new Conexao({ manda: (t) => proc.filho.stdin.write(t), atende: (m, p) => this.#atende(m, p), ouve: (m, p) => this.#ouve(m, p) });
    proc.filho.stdout.on('data', (d) => { try { con.recebe(d); } catch (e) { con.fecha(e); proc.fecha(); } });
    proc.saiu.then((motivo) => {
      con.fecha(new Error(tr`O programa fechou (${motivo})${proc.erros() ? `: ${proc.erros().split('\n').slice(-3).join(' ')}` : ''}`));
      if (this.#proc === proc) this.#proc = this.#con = this.#ligando = null;
    });
    const { protocolVersion, agentCapabilities: pode = {}, authMethods = [], agentInfo } = await con.pede('initialize', {
      protocolVersion: 1, clientInfo: { name: 'newcodex', title: 'NewCodex', version: VERSAO }, clientCapabilities: { fs: { readTextFile: false, writeTextFile: false }, terminal: false },
    }, { prazo: ABRIR });
    if (protocolVersion !== 1) throw new Error(tr`Ele fala a versão ${protocolVersion} do ACP, e o NewCodex fala a 1.`);
    this.modelo = agentInfo?.title ?? agentInfo?.name;
    const mcpServers = [];
    if (this.ferramentas.length && pode.mcpCapabilities?.http) {
      this.#porta ??= await abrePorta({ ferramentas: this.ferramentas, chama: this.chama });
      mcpServers.push({ type: 'http', name: 'newcodex', url: this.#porta.url, headers: [] });
    }
    const pasta = { cwd: process.cwd(), mcpServers };
    if (this.conversa && pode.sessionCapabilities?.resume) { // aberto de novo depois de um Esc: continua de onde parou
      try { await con.pede('session/resume', { sessionId: this.conversa, ...pasta }, { prazo: ABRIR }); return; } catch { /* não guardou: começa outra */ }
    }
    try { this.conversa = (await con.pede('session/new', pasta, { prazo: ABRIR })).sessionId; } catch (e) {
      if (e instanceof ErroRpc && e.code === -32000) throw new Error(tr`Ele pede login. Abra-o uma vez fora do NewCodex e entre na sua conta${authMethods.length ? ` (${authMethods.map((m) => limpa(String(m.name))).join(', ')})` : ''}.`);
      throw e;
    }
  }

  async #atende(metodo, p) {
    if (metodo !== 'session/request_permission') throw new ErroRpc('Method not found', -32601);
    const vez = this.#vez;
    const cancelado = { outcome: { outcome: 'cancelled' } };
    if (!vez || vez.parou || p.sessionId !== this.conversa) return cancelado;
    const acao = this.#junta(p.toolCall ?? {});
    const { ok, sempre } = await vez.ev.permissao({ ...acao, id: acao.toolCallId }).catch(() => ({ ok: false })); // Esc com a pergunta aberta
    if (vez.parou) return cancelado;
    const tipos = ok ? (sempre ? ['allow_always', 'allow_once'] : ['allow_once', 'allow_always']) : ['reject_once', 'reject_always'];
    // "Permitir sempre" valeria para o que a pessoa não viu: só vai se ela escolheu isso, ou se não houver outra opção.
    const escolha = tipos.map((k) => p.options?.find((o) => o.kind === k)).find(Boolean);
    return escolha ? { outcome: { outcome: 'selected', optionId: escolha.optionId } } : cancelado;
  }

  #junta({ sessionUpdate, ...novo }) {
    const antes = sessionUpdate === 'tool_call' ? {} : this.#acoes.get(novo.toolCallId) ?? {}; // uma ação nova não herda nada de outra com o mesmo id
    const acao = { ...antes, ...Object.fromEntries(Object.entries(novo).filter(([, v]) => v !== undefined && v !== null)) };
    this.#acoes.set(novo.toolCallId, acao);
    return acao;
  }

  #ouve(metodo, { sessionId, update: u } = {}) {
    const vez = this.#vez;
    if (metodo !== 'session/update' || !vez || sessionId !== this.conversa || !u) return;
    switch (u.sessionUpdate) {
      case 'agent_message_chunk': {
        const t = textoDoBloco(u.content);
        const outra = u.messageId && vez.mensagem && vez.mensagem !== u.messageId && vez.texto ? '\n\n' : '';
        vez.mensagem = u.messageId ?? vez.mensagem;
        if (t) { vez.texto += outra + t; vez.ev.texto(outra + t); }
        break;
      }
      case 'agent_thought_chunk': vez.ev.raciocinio(textoDoBloco(u.content)); break;
      case 'tool_call': case 'tool_call_update': {
        const acao = this.#junta(u);
        if (u.sessionUpdate === 'tool_call') vez.ev.acao({ ...acao, id: acao.toolCallId });
        if (['completed', 'failed'].includes(u.status)) {
          this.#acoes.delete(acao.toolCallId);
          vez.ev.fimDaAcao({ id: acao.toolCallId, ok: u.status === 'completed', saida: saidaDe(acao.content) || (typeof acao.rawOutput === 'string' ? acao.rawOutput : '') });
        }
        break;
      }
      case 'plan': vez.ev.plano?.((u.entries ?? []).map((e) => ({ step: String(e.content), status: e.status }))); break;
      case 'usage_update': if (u.cost?.currency === 'USD') vez.uso = { dolares: u.cost.amount }; break;
      default:
    }
  }

  async fala(texto, { ev, sinal }) {
    if (this.#vez) throw new Error(tr`Ele ainda está respondendo a mensagem anterior.`);
    sinal?.throwIfAborted();
    const vez = this.#vez = { ev, texto: '', parou: false };
    let relogio;
    const cortou = Promise.withResolvers();
    cortou.promise.catch(() => {});
    const para = () => {
      vez.parou = true;
      if (!this.#con || !this.conversa) { this.desliga(); return cortou.reject(sinal.reason); }
      this.#con.avisa('session/cancel', { sessionId: this.conversa });
      relogio = setTimeout(() => { this.desliga(); cortou.reject(sinal.reason); }, DESISTIR); // não parou por bem
    };
    sinal?.addEventListener('abort', para, { once: true });
    try {
      await Promise.race([this.liga(), cortou.promise]);
      sinal?.throwIfAborted(); // Esc enquanto abria: a mensagem não sai
      const { stopReason } = await Promise.race([this.#con.pede('session/prompt', { sessionId: this.conversa, prompt: [{ type: 'text', text: texto }] }), cortou.promise]);
      sinal?.throwIfAborted();
      if (stopReason === 'refusal') throw new Error(tr`Ele se recusou a responder.`);
      if (stopReason === 'max_tokens' || stopReason === 'max_turn_requests') ev.aviso(tr`ele parou antes do fim: chegou ao limite dele`);
      return { texto: vez.texto, uso: vez.uso };
    } finally {
      clearTimeout(relogio);
      sinal?.removeEventListener('abort', para);
      this.#vez = null;
      this.#acoes.clear();
    }
  }

  desliga() { const p = this.#proc; this.#con?.fecha(); this.#proc = this.#con = this.#ligando = null; p?.fecha(); }
  fecha() { this.desliga(); this.#porta?.fecha(); this.#porta = null; }
}
