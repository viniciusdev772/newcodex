// O Claude Code da pessoa, como foi publicado pela Anthropic, aberto uma vez e mantido entre as mensagens. O login é dele, e o NewCodex não o vê
// nem o recebe: é o que os termos deixam (https://code.claude.com/docs/en/legal-and-compliance). Só opções documentadas:
// https://code.claude.com/docs/en/headless e https://code.claude.com/docs/en/cli-reference
import { randomUUID } from 'node:crypto';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { textoDe } from '../agente/compacta.mjs';
import { limpa } from '../ferramentas/ferramentas.mjs';
import { tr } from '../idioma.mjs';
import { leitor } from './linhas.mjs';
import { abrePorta } from './ponte.mjs';
import { abre } from './processo.mjs';

// Sem isto ele desiste de uma chamada depois de 5 minutos sem resposta, e você pode demorar mais que isso para aprovar.
// https://code.claude.com/docs/en/mcp#time-limits-on-mcp-tool-calls
const ESPERA = 24 * 3.6e6;

const SEM_SINAL = 20_000; // ms esperando a resposta a um recado que ele ainda não disse ter lido

const APROVA = { name: 'approve', description: 'Ask the user of NewCodex for permission.', inputSchema: { type: 'object', properties: { tool_name: { type: 'string' }, input: { type: 'object' }, tool_use_id: { type: 'string' } }, required: ['tool_name', 'input'] } };

/** O que ele herda do ambiente. A chave de API sai: com ela, ele cobraria por uso em vez de usar a assinatura. `CLAUDECODE` o impediria de abrir. */
export function ambienteDe(env = process.env, { usaChave = false } = {}) {
  const e = { ...env };
  delete e.CLAUDECODE;
  if (!usaChave) delete e.ANTHROPIC_API_KEY;
  // A lista de tarefas, que os modelos novos não têm por padrão, na forma que traz a lista inteira a cada vez: é a que a aba Tarefas mostra.
  e.CLAUDE_CODE_ENABLE_TODO_TOOLS ??= '1';
  e.CLAUDE_CODE_ENABLE_TASKS ??= '0';
  return e;
}

/** As opções da linha de comando. As configurações do projeto ficam de fora: em `-p`, os hooks e servidores de um repositório rodariam sem perguntar. */
export function argumentos({ config, ajustes, regras, modelo, esforco, retoma }) {
  return ['-p', '--input-format', 'stream-json', '--output-format', 'stream-json', '--verbose', '--include-partial-messages',
    '--permission-mode', 'manual', '--setting-sources', 'user', '--strict-mcp-config', '--mcp-config', config, '--settings', ajustes, '--append-system-prompt-file', regras,
    '--permission-prompt-tool', 'mcp__newcodex__approve', ...(modelo ? ['--model', modelo] : []), ...(esforco ? ['--effort', esforco] : []), ...(retoma ? ['--resume', retoma] : [])];
}

export class Claude {
  #proc = null;
  #porta = null;
  #pasta = null;
  #vez = null; // { ev, ok, nao, texto, acoes }: a mensagem que está sendo respondida
  conversa = null; // o id dela no Claude Code: aberto de novo, ele continua de onde parou
  modelo = null;

  /** `quem` é { comando, modelo, esforco, usaChave }. `ferramentas` e `chama` são o que ele pode pedir a nós (ponte.mjs). */
  constructor(quem, { ferramentas = [], chama = async () => '', instrucoes = () => '', paraSubagentes = () => '' } = {}) { Object.assign(this, { quem, ferramentas, chama, instrucoes, paraSubagentes }); }

  /** Abre antes de precisar: a primeira mensagem não espera por isso. */
  async liga() {
    if (this.#proc) return;
    this.#porta ??= await abrePorta({ ferramentas: [APROVA, ...this.ferramentas], chama: (nome, a) => (nome === 'approve' ? this.#permite(a) : this.chama(nome, a)),
      evento: (m) => (m.hook_event_name === 'SubagentStart' ? { hookSpecificOutput: { hookEventName: 'SubagentStart', additionalContext: this.paraSubagentes() } } : {}) });
    if (this.#proc) return;
    // Por arquivo, e não na linha de comando: o endereço é secreto, e a lista de processos qualquer um lê.
    this.#pasta ??= fs.mkdtempSync(path.join(os.tmpdir(), 'newcodex-convidado-'));
    const grava = (nome, texto) => { const arq = path.join(this.#pasta, nome); fs.writeFileSync(arq, texto, { mode: 0o600 }); return arq; };
    const { url } = this.#porta;
    const config = grava('mcp.json', JSON.stringify({ mcpServers: { newcodex: { type: 'http', url, timeout: ESPERA } } }));
    const ajustes = grava('ajustes.json', JSON.stringify({ hooks: { SubagentStart: [{ hooks: [{ type: 'http', url, timeout: 10 }] }] } })); // os subagentes dele não recebem o system prompt
    const regras = grava('regras.md', this.instrucoes());
    const proc = this.#proc = abre(this.quem.comando ?? 'claude', [...(this.quem.args ?? []), ...argumentos({ ...this.quem, config, ajustes, regras, retoma: this.conversa })], { env: ambienteDe(process.env, this.quem) });
    const recebe = leitor((m) => { if (this.#proc === proc) this.#chegou(m); });
    proc.filho.stdout.on('data', (d) => { try { recebe(d); } catch (e) { if (this.#proc === proc) this.desliga(); else proc.fecha(); this.#acaba(e); } }); // um erro aqui derrubaria o NewCodex inteiro
    proc.saiu.then((motivo) => {
      if (this.#proc !== proc) return;
      this.#proc = null;
      this.#acaba(new Error(tr`O Claude Code fechou (${motivo})${proc.erros() ? `: ${proc.erros().split('\n').slice(-3).join(' ')}` : ''}`));
    });
  }

  async #permite({ tool_name: nome, input, tool_use_id: id }) {
    const vez = this.#vez;
    if (!vez) return JSON.stringify({ behavior: 'deny', message: 'There is no message being answered.' });
    if (this.ferramentas.some((f) => nome === `mcp__newcodex__${f.name}`)) return JSON.stringify({ behavior: 'allow' }); // é a nossa ponte: perguntar ao modelo não muda nada
    const { ok, motivo, args } = await vez.ev.permissao({ nome, args: input ?? {}, id: id ?? randomUUID() });
    return JSON.stringify(ok ? { behavior: 'allow', ...(args && { updatedInput: args }) } : { behavior: 'deny', message: motivo || 'The user denied this action.' });
  }

  #acaba(erro) {
    const vez = this.#vez;
    this.#vez = null;
    if (!vez) return;
    clearTimeout(vez.relogio);
    if (erro) vez.nao(erro); else vez.ok(vez);
  }

  #chegou(m) {
    if (m.session_id) this.conversa = m.session_id;
    if (m.type === 'system' && m.subtype === 'init') { this.modelo = m.model; this.chave = m.apiKeySource; }
    const vez = this.#vez;
    if (!vez) return;
    clearTimeout(vez.relogio);
    const { ev } = vez;
    if (m.type === 'rate_limit_event') return ev.limite?.(m.rate_limit_info ?? {});
    if (m.type === 'system' && m.subtype === 'compact_boundary') { vez.compactou = m.compact_metadata ?? {}; return ev.compactou?.(vez.compactou); }
    if (m.type === 'stream_event' && !m.parent_tool_use_id) {
      const d = m.event?.type === 'content_block_delta' && m.event.delta;
      if (m.event?.type === 'content_block_start' && m.event.content_block?.type === 'text' && vez.texto) { vez.texto += '\n\n'; ev.texto('\n\n'); }
      if (d?.type === 'text_delta') { vez.texto += d.text; ev.texto(d.text); } else if (d?.type === 'thinking_delta' && d.thinking) ev.raciocinio(d.thinking);
    } else if (m.type === 'assistant') {
      for (const b of m.message?.content ?? []) if (b.type === 'tool_use' && !b.name.startsWith('mcp__newcodex__')) { vez.acoes.add(b.id); ev.acao({ id: b.id, nome: b.name, args: b.input ?? {} }); }
    } else if (m.type === 'user' && Array.isArray(m.message?.content)) {
      for (const b of m.message.content) if (b.type === 'tool_result' && vez.acoes.delete(b.tool_use_id)) ev.fimDaAcao({ id: b.tool_use_id, ok: !b.is_error, saida: typeof b.content === 'string' ? b.content : textoDe((b.content ?? []).filter((c) => c.text)) });
    } else if (m.type === 'result') {
      vez.uso = { dolares: m.total_cost_usd, entrada: m.usage?.input_tokens, saida: m.usage?.output_tokens };
      if (m.is_error || (m.subtype && m.subtype !== 'success')) return this.#acaba(new Error(limpa(String(m.result || m.errors?.join('; ') || m.subtype)).slice(0, 600)));
      if (!vez.texto.trim() && m.result) { vez.texto = m.result; ev.texto(m.result); }
      // Um recado que ele só viu depois do fim começa outra resposta: ela ainda é desta mensagem. Quem barrou o recado foi um hook, se nada vier.
      for (const id of m.user_message_uuids ?? [m.user_message_uuid]) vez.recados.delete(id);
      if (!vez.recados.size) return this.#acaba();
      vez.recados.clear();
      vez.relogio = setTimeout(() => this.#acaba(), SEM_SINAL);
    }
  }

  #escreve(texto, imagens = [], mais = {}) {
    const blocos = imagens.map((u) => /^data:([^;]+);base64,(.+)$/s.exec(u)).filter(Boolean).map(([, media_type, data]) => ({ type: 'image', source: { type: 'base64', media_type, data } }));
    const content = blocos.length ? [{ type: 'text', text: texto }, ...blocos] : texto;
    this.#proc.filho.stdin.write(`${JSON.stringify({ type: 'user', message: { role: 'user', content }, parent_tool_use_id: null, ...mais })}\n`);
  }

  /** Um recado com ele trabalhando: ele o lê assim que a ferramenta que está rodando terminar. false se não há nada em andamento. */
  recado(texto, imagens) {
    if (!this.#vez || !this.#proc) return false;
    const uuid = randomUUID();
    this.#vez.recados.add(uuid);
    this.#escreve(texto, imagens, { uuid, priority: 'next' });
    return true;
  }

  /** Manda uma mensagem e espera a resposta inteira: { texto, uso }. Esc encerra o programa; a conversa continua na próxima. */
  async fala(texto, { ev, sinal, imagens = [] }) {
    if (this.#vez) throw new Error(tr`Ele ainda está respondendo a mensagem anterior.`);
    sinal?.throwIfAborted();
    const vez = Promise.withResolvers();
    vez.promise.catch(() => {}); // Esc enquanto ele abre: ninguém está esperando por ela ainda
    this.#vez = { ev, ok: vez.resolve, nao: vez.reject, texto: '', acoes: new Set(), recados: new Set() };
    const para = () => { this.desliga(); this.#acaba(sinal.reason); };
    sinal?.addEventListener('abort', para, { once: true });
    try {
      await this.liga();
      sinal?.throwIfAborted();
      this.#escreve(texto, imagens);
      const { texto: dito, uso, compactou } = await vez.promise;
      return { texto: dito, uso, compactou };
    } catch (e) { this.#vez = null; throw e; } finally { sinal?.removeEventListener('abort', para); }
  }

  desliga() { const p = this.#proc; this.#proc = null; p?.fecha(); }
  fecha() {
    this.desliga();
    this.#porta?.fecha();
    if (this.#pasta) fs.rmSync(this.#pasta, { recursive: true, force: true, maxRetries: 3 });
    this.#porta = this.#pasta = null;
  }
}
