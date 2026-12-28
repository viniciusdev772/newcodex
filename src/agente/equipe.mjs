// Times de subagentes: quem roda, quem espera, quem pergunta. A conversa de cada um é do integrador (`roda`).
import fs from 'node:fs';
import path from 'node:path';
import { dentro, limpa } from '../ferramentas/ferramentas.mjs';

const TOTAL = 12; // agentes por conversa
const CORTE = 6000;
const PAPEIS = ['explore', 'implement'];
const NOME = /^[\w-]{1,32}$/;
const SEM_RESPOSTA = 'The lead will not answer. Proceed with your best assumption and state it in your final report.';

const corta = (t) => {
  const s = limpa(t);
  return s.length <= CORTE ? s : `${s.slice(0, CORTE / 2)}\n[... ${s.length - CORTE} characters omitted ...]\n${s.slice(-CORTE / 2)}`;
};

// ---------- arquivos de cada agente ----------

const CURINGA = /[*?[\]{}()]/;
const partes = (spec) => (spec === '.' ? [] : spec.split('/'));

/** Caminho ou glob relativo ao projeto, com `/`; '.' é o projeto inteiro. */
function normaliza(arquivo) {
  const s = typeof arquivo === 'string' ? arquivo.trim().replaceAll('\\', '/') : '';
  const p = s.split('/').filter((x) => x && x !== '.');
  // Ponto ou espaço no fim o Windows ignora: seriam dois nomes para o mesmo arquivo.
  if (!s || /^(\/|[a-z]:)/i.test(s) || p.some((x) => /[. ]$/.test(x))) throw new Error(`invalid path in files: "${arquivo}" (use paths or globs relative to the project, without "..")`);
  if (p.some((x) => x.split('{').length !== x.split('}').length)) throw new Error(`braces containing "/" are not supported, list each path: "${arquivo}"`);
  while (p.at(-1) === '**') p.pop();
  return p.join('/') || '.';
}

/** Dois trechos de caminho podem dar o mesmo nome? Na dúvida, sim. */
function mesmoNome(x, y) {
  if (x === y) return true;
  const cx = CURINGA.test(x);
  const cy = CURINGA.test(y);
  if (!cx) return cy && path.matchesGlob(x, y);
  if (!cy) return path.matchesGlob(y, x);
  if (/[[\]{}()]/.test(x + y)) return true;
  const ini = (s) => s.split(/[*?]/)[0];
  const fim = (s) => s.split(/[*?]/).at(-1);
  return (ini(x).startsWith(ini(y)) || ini(y).startsWith(ini(x))) && (fim(x).endsWith(fim(y)) || fim(y).endsWith(fim(x)));
}

// ponytail: `**` no meio conta como "cruza com tudo dali para baixo"; recusa a mais, nunca a menos.
function cruzam(a, b) {
  // Sempre sem diferença de maiúsculas: fora do Windows só recusa a mais.
  const x = partes(a.toLowerCase());
  const y = partes(b.toLowerCase());
  for (let i = 0; i < Math.min(x.length, y.length); i++) {
    if (x[i] === '**' || y[i] === '**') return true;
    if (!mesmoNome(x[i], y[i])) return false;
  }
  return true; // um acabou antes: é pasta que contém o outro
}

/** O agente só mexe nos arquivos que recebeu. Vale o caminho real: link não leva para fora da parte dele. */
export function podeEditar(agente, caminho, pasta = process.cwd()) {
  if (agente?.papel !== 'implement' || typeof caminho !== 'string' || !caminho || !dentro(caminho, pasta)) return false;
  let existe = path.resolve(pasta, caminho);
  const resto = [];
  while (!fs.lstatSync(existe, { throwIfNoEntry: false })) {
    resto.unshift(path.basename(existe));
    existe = path.dirname(existe);
  }
  let rel = path.relative(fs.realpathSync.native(pasta), path.join(fs.realpathSync.native(existe), ...resto)).replaceAll('\\', '/');
  const win = process.platform === 'win32';
  if (win && (rel.includes(':') || rel.split('/').some((x) => /[. ]$/.test(x)))) return false;
  if (win) rel = rel.toLowerCase();
  const p = rel.split('/');
  return agente.arquivos.some((original) => {
    const spec = win ? original.toLowerCase() : original;
    const s = partes(spec);
    // Primeiro ao pé da letra: `app/[id]` é pasta de verdade, não classe de caracteres.
    return s.every((x, i) => x === p[i]) || p.some((_, i) => path.matchesGlob(p.slice(0, i + 1).join('/'), spec));
  });
}

// ---------- equipe ----------

const ativo = (a) => a.estado === 'na fila' || a.estado === 'trabalhando';

export class Equipe {
  agentes = [];
  #de = new Map(); // agente -> o que não é da tela
  #novas = []; // o que o líder ainda não recebeu: cada item sai uma vez
  #acorda = new Set();
  #encerrado = false;

  constructor({ roda, aoMudar = () => {}, maximo = 4 }) {
    this.roda = roda;
    this.aoMudar = aoMudar;
    this.maximo = maximo;
  }

  #acha(nome) {
    const a = this.agentes.find((x) => x.nome.toLowerCase() === String(nome).toLowerCase());
    if (!a) throw new Error(`no agent named "${nome}". Agents: ${this.agentes.map((x) => x.nome).join(', ') || 'none'}`);
    return a;
  }

  #muda() {
    for (const f of this.#acorda) f();
    try { this.aoMudar(); } catch { /* erro de tela não derruba agente */ }
  }

  #avisa(a, tipo, texto) {
    this.#novas.push({ a, tipo, texto: `## ${a.nome}: ${texto}` });
  }

  /** Recusa arquivos que cruzam com os de quem ainda pode escrever (inclui o parado que não terminou de sair). */
  #confereArquivos(nome, arquivos, outros) {
    for (const o of outros) {
      if (o.papel !== 'implement' || !(ativo(o) || o.estado === 'perguntou' || this.#de.get(o)?.vivo)) continue;
      for (const f of arquivos) {
        const g = o.arquivos.find((x) => cruzam(f, x));
        if (g !== undefined) throw new Error(`files of "${nome}" overlap "${o.nome}": "${f}" and "${g}" can match the same file. Give implement agents separate files, or wait for "${o.nome}" to finish.`);
      }
    }
  }

  /** Cria todos ou nenhum. */
  cria(lista) {
    if (!Array.isArray(lista) || !lista.length) throw new Error('agents must be a non-empty list');
    if (this.agentes.length + lista.length > TOTAL) throw new Error(`limit of ${TOTAL} agents per conversation (${this.agentes.length} already created); reuse one with message_agent`);
    const novos = [];
    for (const item of lista) {
      const { name, role, task, files = [], effort, model } = item ?? {};
      if (typeof name !== 'string' || !NOME.test(name)) throw new Error('each agent needs a "name" (letters, digits, _ or -, up to 32)');
      if ([...this.agentes, ...novos].some((a) => a.nome.toLowerCase() === name.toLowerCase())) throw new Error(`agent "${name}" already exists; use message_agent or another name`);
      if (!PAPEIS.includes(role)) throw new Error(`${name}: role must be ${PAPEIS.join(' or ')}`);
      if (typeof task !== 'string' || !task.trim()) throw new Error(`${name}: "task" is empty`);
      if (!Array.isArray(files)) throw new Error(`${name}: files must be a list`);
      if (effort !== undefined && effort !== null && typeof effort !== 'string') throw new Error(`${name}: effort must be a string`);
      const arquivos = files.map(normaliza);
      if (role === 'implement') {
        if (!arquivos.length) throw new Error(`${name}: implement needs "files"`);
        this.#confereArquivos(name, arquivos, [...this.agentes, ...novos]);
      }
      novos.push({ nome: name, papel: role, tarefa: limpa(task), arquivos, modelo: model, esforco: effort ?? undefined,
        estado: 'na fila', fazendo: '', inicio: 0, ms: 0, gasto: 0, resultado: null, erro: null,
        conversa: [{ de: 'líder', texto: limpa(task), quando: Date.now() }] });
    }
    this.#encerrado = false;
    for (const a of novos) {
      this.agentes.push(a);
      this.#de.set(a, { pedido: a.tarefa, caixa: [], antes: [], vivo: false, comecou: false, ctl: null, responde: null });
    }
    this.#anda();
    this.#muda();
    return novos;
  }

  #anda() {
    for (const a of this.agentes) {
      const i = this.#de.get(a);
      if (a.estado === 'na fila' && !i.vivo && [...this.#de.values()].filter((x) => x.vivo).length < this.maximo) this.#corre(a, i);
    }
  }

  /** Uma chamada de `roda`. Nunca rejeita. */
  async #corre(a, i) {
    const ctl = new AbortController();
    const vale = () => !ctl.signal.aborted && i.ctl === ctl;
    Object.assign(i, { ctl, vivo: true });
    Object.assign(a, { estado: 'trabalhando', inicio: Date.now() });
    let texto, erro;
    try {
      await null; // `roda` não entra no meio de cria/anda
      ctl.signal.throwIfAborted();
      i.comecou = true;
      texto = await this.roda(a, i.pedido, {
        sinal: ctl.signal,
        recados: () => (vale() ? i.caixa.splice(0) : []),
        avisa: ({ fazendo, gasto } = {}) => {
          if (!vale()) return;
          if (fazendo !== undefined) a.fazendo = limpa(fazendo);
          if (gasto !== undefined) a.gasto = gasto;
          this.#muda();
        },
      });
    } catch (e) {
      erro = corta(e?.message ?? e) || 'unknown error';
    }
    i.vivo = false;
    if (vale()) { // parado: o que ele devolveu depois não interessa
      i.responde?.(SEM_RESPOSTA);
      a.ms += Date.now() - a.inicio;
      a.fazendo = '';
      if (erro !== undefined) {
        Object.assign(a, { estado: 'falhou', erro });
        this.#avisa(a, 'falhou', `failed\n${[...i.antes, erro].join('\n')}${i.caixa.length ? '\n(your last message was not read; message_agent resumes it)' : ''}`);
      } else {
        const saida = corta(texto ?? '') || '(no text)';
        a.conversa.push({ de: a.nome, texto: saida, quando: Date.now() });
        i.antes.push(saida);
        if (i.caixa.length) { // chegou mensagem depois do último passo: retoma a mesma conversa
          i.pedido = i.caixa.splice(0).join('\n\n');
          a.estado = 'na fila';
        } else {
          Object.assign(a, { estado: 'pronto', resultado: corta(i.antes.join('\n\n[after your message]\n')) });
          this.#avisa(a, 'pronto', `finished\n${a.resultado}`);
        }
      }
    }
    this.#anda();
    this.#muda();
  }

  /** Mensagem do líder (ou de você): resposta, recado para o próximo passo, ou novo pedido na mesma conversa. */
  manda(nome, texto) {
    const a = this.#acha(nome);
    const i = this.#de.get(a);
    if (typeof texto !== 'string' || !texto.trim()) throw new Error('empty message');
    const msg = limpa(texto);
    let feito;
    if (a.estado === 'perguntou') {
      i.responde(msg);
      feito = `Answer delivered to ${a.nome}.`;
    } else if (ativo(a)) {
      i.caixa.push(msg);
      feito = `${a.nome} will get it at its next step.`;
    } else {
      if (a.papel === 'implement') this.#confereArquivos(a.nome, a.arquivos, this.agentes.filter((x) => x !== a));
      // Parado antes de começar não tem conversa: a tarefa vai junto.
      i.pedido = [...(i.comecou ? [] : [a.tarefa]), ...i.caixa.splice(0), msg].join('\n\n');
      i.antes = [];
      this.#novas = this.#novas.filter((n) => !(n.a === a && n.tipo === 'parado')); // já não vale
      Object.assign(a, { estado: 'na fila', resultado: null, erro: null });
      feito = `${a.nome} resumed.`;
    }
    this.#encerrado = false;
    a.conversa.push({ de: 'líder', texto: msg, quando: Date.now() });
    this.#anda();
    this.#muda();
    return feito;
  }

  /** ask_lead: fica parado até `manda`, `encerra` ou `para`. */
  async pergunta(nome, texto, sinal) {
    const a = this.#acha(nome);
    const i = this.#de.get(a);
    sinal?.throwIfAborted();
    if (i.responde) throw new Error('you already have a question waiting; ask one at a time');
    if (a.estado !== 'trabalhando') throw new Error('this agent is not running');
    if (this.#encerrado) return SEM_RESPOSTA;
    const duvida = corta(texto);
    return new Promise((ok, falha) => {
      const fecha = () => {
        i.responde = null;
        sinal?.removeEventListener('abort', aborta);
        this.#novas = this.#novas.filter((n) => !(n.a === a && n.tipo === 'perguntou'));
        if (a.estado === 'perguntou') a.estado = 'trabalhando';
      };
      const aborta = () => { fecha(); falha(sinal.reason); this.#muda(); };
      i.responde = (resposta) => { fecha(); ok(resposta); };
      sinal?.addEventListener('abort', aborta, { once: true });
      a.estado = 'perguntou';
      a.conversa.push({ de: a.nome, texto: duvida, quando: Date.now() });
      this.#avisa(a, 'perguntou', `asks (reply with message_agent)\n${duvida}`);
      this.#muda();
    });
  }

  /** Espera a próxima novidade. `prazo` em milissegundos. Interromper para todos. */
  async espera({ nomes, sinal, prazo } = {}) {
    const alvos = nomes?.length ? nomes.map((n) => this.#acha(n)) : this.agentes;
    const interrompe = () => this.para();
    if (sinal?.aborted) interrompe();
    sinal?.throwIfAborted();
    this.#encerrado = false;
    let acabou = false;
    let acorda = () => {};
    const relogio = prazo > 0 ? setTimeout(() => { acabou = true; acorda(); }, Math.min(prazo, 1.8e6)) : null;
    relogio?.unref?.();
    sinal?.addEventListener('abort', interrompe, { once: true });
    let cutucado = false;
    const chama = (motivo) => { cutucado ||= motivo === 'usuario'; acorda(); };
    this.#acorda.add(chama);
    try {
      for (;;) {
        sinal?.throwIfAborted(); // antes de entregar: interrompido não consome nada
        // Pergunta vale mesmo de quem não foi citado: o agente está travado esperando.
        const agora = this.#novas.filter((n) => n.tipo === 'perguntou' || alvos.includes(n.a));
        if (agora.length) {
          this.#novas = this.#novas.filter((n) => !agora.includes(n));
          return [...agora.map((n) => n.texto), this.#situacao()].join('\n\n');
        }
        // Sem ninguém que possa andar (todos prontos ou esperando resposta), esperar seria para sempre.
        const anda = this.agentes.some((a) => this.#de.get(a).vivo && a.estado !== 'perguntou');
        if (!anda || !alvos.some(ativo)) return `No news to deliver.\n${this.#situacao()}`;
        if (cutucado) return `The user wrote to you; their message comes next. Deal with it, then wait again.\n${this.#situacao()}`;
        if (acabou) return `Timed out with no news.\n${this.#situacao()}`;
        await new Promise((ok) => { acorda = ok; });
      }
    } finally {
      clearTimeout(relogio);
      sinal?.removeEventListener('abort', interrompe);
      this.#acorda.delete(chama);
    }
  }

  /** Você escreveu para o líder enquanto ele esperava o time: a espera acaba já, e o time segue. */
  cutuca() { for (const f of this.#acorda) f('usuario'); }

  #situacao() {
    const nomes = (f) => this.agentes.filter(f).map((a) => a.nome).join(', ');
    const trabalhando = nomes(ativo);
    const perguntando = nomes((a) => a.estado === 'perguntou');
    return [trabalhando && `Still working: ${trabalhando}.`, perguntando && `Waiting for your answer (message_agent): ${perguntando}.`]
      .filter(Boolean).join(' ') || 'No agent is still working.';
  }

  /** Para um agente, ou todos sem argumento. Devolve se parou alguém. */
  para(nome) {
    const alvos = nome === undefined ? this.agentes : [this.#acha(nome)];
    let parou = false;
    for (const a of alvos) {
      if (!ativo(a) && a.estado !== 'perguntou') continue;
      const i = this.#de.get(a);
      if (i.vivo) a.ms += Date.now() - a.inicio;
      Object.assign(a, { estado: 'parado', fazendo: '' });
      i.caixa.length = 0;
      this.#avisa(a, 'parado', 'stopped');
      i.ctl?.abort();
      i.responde?.('Stopped by the lead.');
      parou = true;
    }
    if (parou) { this.#anda(); this.#muda(); }
    return parou;
  }

  /** O líder encerrou sem responder: quem perguntou, ou perguntar depois, segue sozinho. Para parar: `para()`. */
  encerra() {
    this.#encerrado = true;
    for (const i of this.#de.values()) i.responde?.(SEM_RESPOSTA);
    this.#muda();
  }

  /** `stop_agent`: o líder já sabe que parou, não precisa ouvir de novo no próximo wait. */
  dispensa(nome) {
    const parou = this.para(nome);
    const a = this.#acha(nome);
    this.#novas = this.#novas.filter((n) => !(n.a === a && n.tipo === 'parado'));
    return parou ? `${a.nome} stopped.` : `${a.nome} was not running (${a.estado}).`;
  }

  resumo() {
    const EN = { 'na fila': 'queued', trabalhando: 'working', perguntou: 'waiting for your answer', pronto: 'finished', falhou: 'failed', parado: 'stopped' };
    return this.agentes.map((a) => {
      const extra = a.estado === 'perguntou' ? ` | question: ${a.conversa.findLast((m) => m.de === a.nome)?.texto.slice(0, 500)}` : a.fazendo ? ` | now: ${a.fazendo.slice(0, 100)}` : '';
      return `${a.nome} (${a.papel}, ${EN[a.estado]}): ${a.tarefa.replace(/\s+/g, ' ').slice(0, 100)}${a.arquivos.length ? ` [${a.arquivos.join(', ')}]` : ''}${extra}`;
    }).join('\n') || 'No agents.';
  }
}

// ---------- ferramentas ----------

const P = { type: 'string' };
const LISTA = { type: 'array', items: P };

export const FERRAMENTAS_LIDER = {
  spawn_agents: {
    executa: ({ agents }, ctx) => {
      const novos = ctx.equipe.cria(agents.map((x) => x && { ...x, model: undefined })); // o modelo não escolhe o modelo do agente
      return `Started: ${novos.map((a) => `${a.nome} (${a.estado === 'na fila' ? 'queued' : 'working'})`).join(', ')}. Use wait_agents to get results.`;
    },
    caminhos: () => [],
    mostra: (a) => limpa(`delegar ${a.agents.length} agente(s)\n${a.agents.map((x) => `· ${x?.name} (${x?.role}${x?.files?.length ? `: ${[x.files].flat().join(', ')}` : ''}) ${x?.task}`).join('\n')}`),
    descricao: 'Start subagents that work in parallel, each in its own conversation. Returns at once.',
    parametros: { agents: { type: 'array', items: { type: 'object', properties: {
      name: P,
      role: { type: 'string', enum: PAPEIS, description: 'explore only reads' },
      task: { type: 'string', description: 'Self-contained brief' },
      files: { ...LISTA, description: 'Paths, folders or globs it may edit; required for implement' },
      effort: { type: 'string', enum: ['low', 'medium', 'high', 'xhigh'] },
    }, required: ['name', 'role', 'task'], additionalProperties: false } } },
    obrigatorios: ['agents'],
  },
  message_agent: {
    executa: ({ name, message }, ctx) => ctx.equipe.manda(name, message), le: true, caminhos: () => [],
    mostra: (a) => limpa(`mensagem para ${a.name}: ${a.message}`),
    descricao: 'Send a message to an agent: read at its next step, answers its question, or resumes a finished one with a new request.',
    parametros: { name: P, message: P }, obrigatorios: ['name', 'message'],
  },
  wait_agents: {
    executa: ({ names, timeout_s }, ctx) => ctx.equipe.espera({ nomes: names, sinal: ctx.sinal, prazo: timeout_s * 1000 }), le: true, caminhos: () => [],
    mostra: (a) => limpa(`esperar ${a.names?.join(', ') || 'os agentes'}`),
    descricao: 'Block until any agent finishes, fails or asks something. Each result is delivered once.',
    parametros: { names: LISTA, timeout_s: { type: 'integer' } }, obrigatorios: [],
  },
  stop_agent: {
    executa: ({ name }, ctx) => ctx.equipe.dispensa(name), le: true, caminhos: () => [],
    mostra: (a) => limpa(`parar ${a.name}`),
    descricao: 'Stop an agent.',
    parametros: { name: P }, obrigatorios: ['name'],
  },
};

export const FERRAMENTAS_AGENTE = {
  ask_lead: {
    executa: ({ question }, ctx) => ctx.equipe.pergunta(ctx.agente.nome, question, ctx.sinal), le: true, caminhos: () => [],
    mostra: (a) => limpa(`perguntar ao líder: ${a.question}`),
    descricao: 'Ask the lead a question and wait for the answer.',
    parametros: { question: P }, obrigatorios: ['question'],
  },
};

export const LIDER = `# Subagents
- Delegate only independent parts big enough to pay off: each agent spends the user's plan quota. Do small, sequential or same-file work yourself.
- Agents see neither this conversation nor each other. Each task states the goal, the files, what is already known, the limits, the user's preferences that apply, and how to verify. Write it in the user's language: they can read each agent's conversation.
- Implement agents running together need separate files.
- After spawning, do not repeat their work: wait_agents, and answer questions with message_agent. An agent that asks is blocked until you do.
- Check what they changed and run the verification yourself before reporting it done.`;

export const AGENTE = `You are a subagent. A lead agent gave you one task; you see only that, and your final message is all the lead gets back.
- Do the task and nothing else. An explore agent only reads; an implement agent edits only its assigned files, by any tool, shell included. If another file must change, say so in the report.
- Others may be editing the project: do not revert changes you did not make.
- Use ask_lead only when a wrong guess would waste the work.
- Finish with a short report: what you found or changed (path:line), what you verified and what is left.`;
