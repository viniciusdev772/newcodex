// Os hooks dentro de uma conversa: o que cada um recebe, e o que a resposta dele muda no turno. O laço (agente.mjs) só chama daqui.
// Um hook nunca afrouxa as regras: "allow" vale o mesmo que o modo automático valeria para aquela ação, e nada além disso.
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { isDeepStrictEqual } from 'node:util';
import { cofre } from '../ferramentas/cofre.mjs';
import { tr } from '../idioma.mjs';
import { comandoDe } from './hooks-config.mjs';
import { DE_HOOK, vistasDe, vistasDeArquivo, vistasDo } from './nomes.mjs';

const POR_VEZ = 8000; // caracteres do que os hooks dizem ao modelo, por chamada
const TEIMOSIA = 8; // quantas vezes num pedido um hook de Stop pode mandar continuar
const LONGE = 6000; // uma pergunta respondida antes disto não precisa chamar ninguém
const PARADO = 60_000;
const LIDO = 1e6; // bytes de arquivo que vale comparar
const PAPEL = { explore: 'Explore', implement: 'general-purpose' }; // como o Claude Code chama os dele

/** O segredo sai antes do corte: cortado no meio, ele não seria mais reconhecido. */
const corta = (t, n) => { t = cofre.esconde(t); return t.length <= n ? t : `${t.slice(0, n)}\n[cut, ${t.length} characters in all]`; };
const quem = (h) => `${h.evento} hook the user configured in ${h.arquivo}: ${cofre.esconde(comandoDe(h)).replace(/\s+/g, ' ').slice(0, 200)}`;
const rotula = (ditos, n = POR_VEZ) => ditos.map(({ h, texto }) => `[${quem(h)}]\n${corta(texto, n)}`).join('\n\n');

/** Como mensagem, o que um hook imprimiu entra com o peso de um pedido, nunca de regra, e dizendo que não foi digitado. */
export const mensagemDe = (ditos, nota = 'Output of commands the user configured to run by themselves. It is not something the user typed now.') => (ditos.length
  ? { type: 'message', role: 'user', content: [{ type: 'input_text', text: `${DE_HOOK} ${nota}\n\n${rotula(ditos)}` }] } : null);

/** As linhas que mudaram entre dois textos, ou null se são tantas que não vale mostrar. */
export function diferenca(antes, depois, maximo = POR_VEZ) {
  const [a, b] = [antes, depois].map((t) => t.split(/\r?\n/));
  let de = 0;
  while (de < a.length && de < b.length && a[de] === b[de]) de++;
  let fim = 0;
  while (fim < a.length - de && fim < b.length - de && a.at(-1 - fim) === b.at(-1 - fim)) fim++;
  const [x, y] = [a.slice(de, a.length - fim), b.slice(de, b.length - fim)];
  if (!x.length && !y.length) return 'Only the line endings changed.';
  if (x.length * y.length > 4e6) return null;
  // Maior sequência comum, só no miolo que difere.
  const t = Array.from({ length: x.length + 1 }, () => new Uint32Array(y.length + 1));
  for (let i = x.length - 1; i >= 0; i--) for (let j = y.length - 1; j >= 0; j--) t[i][j] = x[i] === y[j] ? t[i + 1][j + 1] + 1 : Math.max(t[i + 1][j], t[i][j + 1]);
  const linhas = [];
  let [i, j, seguido] = [0, 0, false];
  while (i < x.length || j < y.length) {
    if (i < x.length && j < y.length && x[i] === y[j]) { i++; j++; seguido = false; continue; }
    if (!seguido) linhas.push(`@@ line ${de + j + 1}`);
    seguido = true;
    if (j >= y.length || (i < x.length && t[i + 1][j] >= t[i][j + 1])) linhas.push(`-${x[i++]}`); else linhas.push(`+${y[j++]}`);
  }
  const texto = linhas.join('\n');
  return texto.length <= maximo ? texto : null;
}

export class HooksDaSessao {
  #abertura; // promessa do SessionStart
  #contexto = null; // a mensagem que ele deixou
  #ocioso;
  parou; // um hook pediu para encerrar o pedido: o motivo

  constructor(sessao, hooks) { Object.assign(this, { sessao, hooks }); }

  tem(evento, valores) { return this.hooks.tem(evento, valores); }

  #base(evento, o = {}) {
    const { sessao: s } = this;
    const dono = s.pai ?? s;
    const conta = (s.turnoAtual ?? dono.turnoAtual)?.conta?.total;
    const soma = (g) => ({ input_tokens: g.entrada, cached_input_tokens: g.cache, output_tokens: g.saida, cost_usd: g.dolares });
    return {
      session_id: dono.id, transcript_path: dono.arquivo, cwd: process.cwd(), hook_event_name: evento,
      permission_mode: o.planejando ? 'plan' : o.bypass?.() ? 'bypassPermissions' : o.auto?.() ? 'auto' : 'default',
      ...(o.modelo && { model: o.modelo.slug, effort: { level: o.esforco ?? o.modelo.padrao ?? null }, context_window: { context_window_size: o.modelo.contexto ?? null, used_tokens: s.contexto } }),
      ...(s.agente && { agent_id: s.id, agent_type: s.agente.papel, agent_name: s.agente.nome }),
      ...(conta && { request_usage: soma(conta) }), session_usage: soma(s.gasto),
    };
  }

  async #dispara(evento, { valores, extra = {}, ...o }) {
    const escolhidos = this.hooks.escolhe(evento, { valores });
    const base = escolhidos.length ? { ...this.#base(evento, o), ...extra } : null;
    const r = await this.hooks.dispara(escolhidos, { dados: () => base, sinal: o.sinal, ui: o.ui, alvo: valores?.[0] });
    o.sinal?.throwIfAborted();
    return r;
  }

  // ---------- começo e fim da conversa ----------

  /** SessionStart, uma vez por conversa. A tela chama ao abrir, para o primeiro pedido não esperar; o turno chama de novo e só aguarda. */
  comeca(origem = 'startup', o = {}) {
    if (this.sessao.agente) return Promise.resolve();
    return this.#abertura ??= this.#dispara('SessionStart', { ...o, sinal: undefined, valores: [origem], extra: { source: origem } })
      .then((r) => this.#abriu(r, o));
  }

  #abriu(r, o) {
    for (const { texto } of r.barrou) o.ui?.aviso(tr`hook ${'SessionStart'}: ${texto.slice(0, 400)}`); // a conversa abre de qualquer jeito
    this.#contexto = mensagemDe(r.ditos);
  }

  /** O que o SessionStart disse, se ainda não está na conversa: depois de um /undo do primeiro pedido, volta. */
  get abertura() { return this.#contexto && !this.sessao.historico.includes(this.#contexto) ? [this.#contexto] : []; }

  async recomeca(o) {
    if (this.sessao.agente) return;
    this.#contexto = null;
    this.#abertura ??= Promise.resolve();
    try { this.#abriu(await this.#dispara('SessionStart', { ...o, valores: ['compact'], extra: { source: 'compact' } }), o); } catch (e) { if (!o.sinal?.aborted) throw e; } // Esc: quem chamou para em seguida
  }

  async encerra(motivo) {
    clearTimeout(this.#ocioso);
    if (this.sessao.agente || !this.#abertura || this.encerrou) return;
    this.encerrou = true;
    await this.#dispara('SessionEnd', { valores: [motivo], extra: { reason: motivo } });
  }

  // ---------- pedido ----------

  /** Antes de o pedido ir a qualquer modelo. `recusa` é o motivo; senão, `ditos` é a mensagem a pôr depois dele. */
  async pedido(prompt, o) {
    if (this.sessao.agente || !this.tem('UserPromptSubmit')) return {};
    const r = await this.#dispara('UserPromptSubmit', { ...o, extra: { prompt } });
    const recusa = r.barrou[0]?.texto ?? r.para;
    return recusa === undefined ? { ditos: mensagemDe(r.ditos) } : { recusa };
  }

  /** O começo de um turno: abre a conversa, confere o pedido. Lança se um hook o recusou: nada dele vai para o modelo nem para o histórico. */
  async abre(prompt, o) {
    clearTimeout(this.#ocioso);
    this.parou = undefined;
    Object.assign(this, { voltas: 0, ultima: undefined });
    if (this.sessao.agente) return {};
    const espera = this.comeca(this.sessao.historico.length ? 'resume' : 'startup', o);
    if (o.sinal) await Promise.race([espera, new Promise((_, nao) => { const f = () => { this.hooks.para(); nao(o.sinal.reason); }; if (o.sinal.aborted) f(); else o.sinal.addEventListener('abort', f, { once: true }); })]);
    const r = await this.pedido(prompt, o);
    if (r.recusa !== undefined) throw new Error(tr`Um hook seu recusou este pedido, que não foi enviado: ${r.recusa}`);
    return r;
  }

  /**
   * O modelo acabou. Devolve a mensagem que o manda continuar, ou null. Um hook que repete a mesma queixa sem que nada tenha sido
   * feito no meio não vai mudar de ideia, e cada volta custa uma chamada.
   */
  async fim(o, { passos, resposta, vencido }) {
    const { agente } = this.sessao;
    const [evento, valores] = agente ? ['SubagentStop', [agente.papel, agente.nome, PAPEL[agente.papel]]] : ['Stop'];
    if (!this.tem(evento, valores)) return null;
    const r = await this.#dispara(evento, { ...o, valores, extra: { stop_hook_active: this.voltas > 0, last_assistant_message: resposta, ...(agente && { agent_transcript_path: this.sessao.arquivo }) } });
    const ditos = [...r.barrou, ...r.ditos];
    if (r.para !== undefined || !ditos.length) return null;
    const agora = JSON.stringify([passos, ditos.map((d) => d.texto)]);
    if (vencido || agora === this.ultima || this.voltas >= TEIMOSIA) {
      o.ui.aviso(tr`um hook de ${evento} ainda pede algo, mas encerrei: ${ditos[0].texto.slice(0, 400)}`);
      return null;
    }
    this.voltas++;
    this.ultima = agora;
    o.ui.aviso(tr`um hook de ${evento} pediu ao agente para continuar: ${ditos[0].texto.slice(0, 400)}`);
    return mensagemDe(ditos, 'You were about to finish, and a check the user configured to run at this point answered with the text below. Deal with it, then write the complete final answer again; it replaces the previous one.');
  }

  /** Antes de compactar. Devolve o que os hooks querem que o resumo guarde. Lança, com `hook: true`, se um deles barrou. */
  async compacta(o, foco) {
    const gatilho = o.turno ? 'auto' : 'manual';
    if (!this.tem('PreCompact', [gatilho])) return null;
    const r = await this.#dispara('PreCompact', { ...o, valores: [gatilho], extra: { trigger: gatilho, custom_instructions: foco ?? '' } });
    const barrou = r.barrou[0]?.texto ?? r.para;
    if (barrou !== undefined) throw Object.assign(new Error(tr`um hook barrou a compactação: ${barrou}`), { hook: true });
    return mensagemDe(r.ditos, 'Output of commands the user configured to run before the conversation is summarized: take it into account in the summary.');
  }

  // ---------- ferramentas ----------

  #daChamada(evento, chamada, o, extra) {
    const base = { ...this.#base(evento, o), tool_use_id: chamada.call_id, ...extra };
    return (v) => ({ ...base, tool_name: v.nome, tool_input: v.input, newcodex_tool: [chamada.namespace, chamada.name].filter(Boolean).join('.') });
  }

  /** Antes de uma chamada. Devolve null se nada casou, ou { nega, pergunta, permite, nova, dito }: `nova` é a chamada com os argumentos trocados. */
  async antes(a, chamada, o) {
    const escolhidos = this.hooks.escolhe('PreToolUse', { vistas: vistasDe(chamada, a.args) });
    if (!escolhidos.length) return null;
    const mexido = this.hooks.adulterado();
    if (mexido) {
      const p = path.relative(process.cwd(), mexido);
      this.hooks.corridas.push({ quando: Date.now(), h: escolhidos[0].h, alvo: chamada.name, ms: 0, codigo: null, estado: 'barrou', motivo: tr`o agente mudou ${p}, de que os seus hooks dependem; dali em diante, o que eles conferem não rodou`, saida: '' });
      return { nega: `not run: ${p}, which the user's hooks depend on, changed in this copy, so they can no longer check your actions. Finish now with your report.` };
    }
    const r = await this.hooks.dispara(escolhidos, { dados: this.#daChamada('PreToolUse', chamada, o), sinal: o.sinal, ui: o.ui, alvo: chamada.name });
    o.sinal.throwIfAborted();
    if (r.para !== undefined) { this.parou ??= r.para; r.barrou.push({ h: r.quem, texto: r.para }); }
    const saida = { permite: r.permite, pergunta: r.pergunta, dito: r.ditos.length ? `\n\n${rotula(r.ditos)}` : '' };
    if (r.barrou.length) return { ...saida, nega: `blocked by a hook, not run. ${rotula(r.barrou)}` };
    if (r.novos.length) {
      const { h, v, novo } = r.novos[0];
      if (r.novos.some((x) => JSON.stringify(x.novo) !== JSON.stringify(novo))) return { ...saida, nega: 'blocked, not run: two hooks changed the arguments of this call in different ways.' };
      // Rodar o original seria ignorar o que o hook quis corrigir.
      if (!v.volta) return { ...saida, nega: `blocked, not run: a hook changed the arguments, which is not supported for ${chamada.name}. [${quem(h)}]` };
      const args = Object.fromEntries(Object.entries(v.volta(novo)).filter(([, x]) => x !== undefined));
      saida.nova = chamada.type === 'custom_tool_call' ? { ...chamada, input: String(Object.values(args)[0]) } : { ...chamada, arguments: JSON.stringify(args) };
      saida.dito = `\n\n[${quem(h)}]\nIt changed the arguments of this call. What ran: ${corta(JSON.stringify(novo), 2000)}${saida.dito}`;
    }
    return saida;
  }

  /**
   * Antes de o que foi feito numa cópia (/best) entrar no projeto: um PreToolUse por arquivo, com o caminho de verdade. `arquivos` é
   * [{ tipo: 'A' | 'M' | 'D', arquivo, antes, depois }]. Devolve null se pode seguir, ou { h, arquivo, motivo, pergunta } do primeiro que não deixou;
   * com `pergunta`, ele só quer que a pessoa confirme.
   */
  async antesDeAplicar(arquivos, o) {
    if (!this.tem('PreToolUse')) return null;
    const escolhidos = arquivos.flatMap((x) => this.hooks.escolhe('PreToolUse', { vistas: vistasDeArquivo(x) }));
    const r = await this.hooks.dispara(escolhidos, { dados: this.#daChamada('PreToolUse', { name: 'best', call_id: 'best' }, o), sinal: o.sinal, ui: o.ui, alvo: 'best' });
    o.sinal?.throwIfAborted();
    // Trocar o conteúdo aqui poria no projeto algo que a conferência não viu.
    const novo = r.novos.find(({ v, novo: x }) => !isDeepStrictEqual({ ...v.input, ...x }, v.input));
    const nao = r.barrou[0] ?? (r.para !== undefined && { h: r.quem, texto: r.para });
    if (nao) return { h: nao.h, arquivo: nao.v?.arquivo, motivo: nao.texto };
    if (novo) return { h: novo.h, arquivo: novo.v.arquivo, motivo: tr`ele quis trocar o conteúdo, e aqui só dá para aplicar ou não` };
    return r.pergunta === undefined ? null : { pergunta: true, motivo: r.pergunta };
  }

  /**
   * Depois de uma chamada que deu certo. Devolve o texto a juntar ao resultado. Nunca lança: a ação já aconteceu. O que um formatador
   * mudar nestes arquivos passa a ser conhecido do modelo, mas só porque ele recebe a diferença inteira: se outra pessoa salvou o
   * arquivo no mesmo instante, o que ela fez aparece ali.
   */
  async depois(a, chamada, saida, o, ms) {
    const existe = (v) => !v.arquivo || fs.existsSync(v.arquivo); // formatar um arquivo que acabou de ser apagado só daria erro
    const escolhidos = this.hooks.escolhe('PostToolUse', { vistas: vistasDe(chamada, a.args), serve: existe });
    if (!escolhidos.length) return '';
    const texto = typeof saida === 'string' ? saida : saida.map((p) => p.text ?? `[${p.type}]`).join('\n');
    const codigo = texto.match(/\[exit code (-?\d+)\]$/)?.[1]; // a última linha é nossa
    const resposta = (v) => (['Bash', 'PowerShell'].includes(v.nome) ? { stdout: texto, stderr: '', interrupted: false, ...(codigo !== undefined && { exit_code: Number(codigo) }) } : v.arquivo ? { filePath: v.arquivo, success: true, message: texto } : texto);
    const monta = this.#daChamada('PostToolUse', chamada, o, { duration_ms: ms });
    const { vistos } = this.sessao;
    const antes = new Map();
    for (const p of a.f.edita ? new Set(a.caminhos.map((c) => path.resolve(c))) : []) {
      const st = fs.statSync(p, { throwIfNoEntry: false });
      if (st?.isFile() && st.size <= LIDO && vistos.tem(p) && !vistos.mudou(p)) antes.set(p, fs.readFileSync(p));
    }
    const r = await this.hooks.dispara(escolhidos, { dados: (v) => ({ ...monta(v), tool_response: resposta(v) }), sinal: o.sinal, ui: o.ui, alvo: chamada.name });
    if (r.para !== undefined) this.parou ??= r.para;
    let resta = o.programa ? Math.max(0, POR_VEZ - (o.programa.ditos ?? '').length) : POR_VEZ;
    const partes = [];
    for (const [p, velho] of antes) {
      const st = fs.statSync(p, { throwIfNoEntry: false });
      const novo = st?.isFile() && fs.readFileSync(p);
      if (!novo || novo.equals(velho)) continue;
      const d = diferenca(velho.toString('utf8'), novo.toString('utf8'), resta);
      if (d) { vistos.viu(p, novo, st); resta -= d.length; }
      partes.push(`${path.relative(process.cwd(), p)} changed on disk while the PostToolUse hooks of this call ran. ${d ? `The difference from what you wrote:\n${d}` : 'The difference is too long to show: read it again if you need its current content.'}`);
    }
    const ditos = [...r.barrou, ...r.ditos];
    if (ditos.length) partes.push(rotula(ditos, resta));
    return partes.length ? `\n\n${partes.join('\n\n')}` : '';
  }

  // ---------- chamar a pessoa ----------

  #avisa(tipo, message, o) {
    if (this.tem('Notification', [tipo])) this.#dispara('Notification', { ...o, sinal: undefined, ui: { aviso: (t) => o.ui.aviso(t) }, valores: [tipo], extra: { notification_type: tipo, message, title: 'NewCodex' } }).catch(() => {});
  }

  /** A mesma tela, avisando os hooks quando uma pergunta fica sem resposta por alguns segundos. */
  vigia(o, espera = LONGE) {
    if (!this.tem('Notification')) return o.ui;
    const ui = { ...o.ui };
    for (const [nome, tipo, frase] of [['aprova', 'permission_prompt', tr`O NewCodex precisa da sua permissão`], ['perguntaUsuario', 'elicitation_dialog', tr`O NewCodex tem uma pergunta para você`],
      ['aprovaPlano', 'permission_prompt', tr`O plano está pronto para você ver`], ['passouDoTeto', 'permission_prompt', tr`O pedido chegou ao limite de gasto`]]) {
      if (!o.ui[nome]) continue;
      ui[nome] = async (...args) => {
        const t = setTimeout(() => this.#avisa(tipo, frase, o), espera);
        try { return await o.ui[nome](...args); } finally { clearTimeout(t); }
      };
    }
    return ui;
  }

  /** O pedido terminou: se um minuto depois ninguém pediu mais nada, avisa. */
  espera(o, ms = PARADO) {
    if (this.sessao.agente || !this.tem('Notification', ['idle_prompt'])) return;
    this.#ocioso = setTimeout(() => this.#avisa('idle_prompt', tr`O NewCodex terminou e espera o próximo pedido`, o), ms);
    this.#ocioso.unref();
  }

  // ---------- /hooks ----------

  /** Roda um hook já aprovado com uma entrada de exemplo. O arquivo citado é um temporário: um formatador não mexe no projeto. */
  async testa(h, o) {
    const pasta = fs.mkdtempSync(path.join(os.tmpdir(), 'newcodex-hook-'));
    try {
      const arquivo = path.join(pasta, 'example.js');
      fs.writeFileSync(arquivo, 'const a = 1;\n');
      const exemplos = [['shell', { command: 'echo test' }], ['write_file', { path: arquivo, content: 'const a = 1;\n' }], ['edit_file', { path: arquivo, old_text: 'const a = 0;', new_text: 'const a = 1;' }],
        ['read_file', { path: arquivo }], ['search', { pattern: 'test' }], ['find_files', { glob: '*.js' }], ['delete_file', { path: arquivo }]];
      const extra = {
        SessionStart: { source: 'startup' }, SessionEnd: { reason: 'other' }, UserPromptSubmit: { prompt: 'This is a test.' }, PreCompact: { trigger: 'manual', custom_instructions: '' },
        Notification: { notification_type: 'permission_prompt', message: 'This is a test.', title: 'NewCodex' }, Stop: { stop_hook_active: false, last_assistant_message: 'This is a test.' },
        SubagentStop: { stop_hook_active: false, last_assistant_message: 'This is a test.', agent_type: 'explore', agent_name: 'test' },
      }[h.evento];
      if (extra) await this.hooks.roda(h, { ...this.#base(h.evento, o), ...extra }, { ...o, alvo: 'test' });
      else {
        const vista = exemplos.map(([name, args]) => vistasDo(h, vistasDe({ name }, args))[0]).find(Boolean) ?? { nome: h.matcher, input: {} };
        await this.hooks.roda(h, { ...this.#daChamada(h.evento, { name: vista.nome, call_id: 'test' }, o)(vista), ...(h.evento === 'PostToolUse' && { tool_response: vista.arquivo ? { filePath: vista.arquivo, success: true } : 'test', duration_ms: 1 }) }, { ...o, alvo: 'test' });
      }
      return this.hooks.corridas.at(-1);
    } finally { fs.rmSync(pasta, { recursive: true, force: true, maxRetries: 3, retryDelay: 100 }); }
  }

  fecha() {
    clearTimeout(this.#ocioso);
    if (!this.sessao.pai) this.hooks.para();
  }
}
