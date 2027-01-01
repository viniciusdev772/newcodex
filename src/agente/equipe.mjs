// Times de subagentes: quem roda, quem espera, quem pergunta. A conversa de cada um é do integrador (`roda`).
import { daAnthropic, daAssinatura, deLa, doOpenCode, porUso } from '../provedores/qual.mjs';
import fs from 'node:fs';
import path from 'node:path';
import { dentro, limpa } from '../ferramentas/ferramentas.mjs';
import { contem, pastaDe, pastas } from '../ferramentas/pastas.mjs';
import { tr } from '../idioma.mjs';

const TOTAL = 40; // agentes por conversa, contando os que outros agentes criaram: um erro não pode abrir agentes sem fim
const CORTE = 6000;
const PAPEIS = ['explore', 'implement'];
const NOME = /^[\w-]{1,32}$/;
export const texto = (v) =>typeof v === 'string' && v.trim().length > 0;
const SEM_RESPOSTA = 'The lead will not answer. Proceed with your best assumption and state it in your final report.';

const corta = (t) => {
  const s = limpa(t);
  return s.length <= CORTE ? s : `${s.slice(0, CORTE / 2)}\n[... ${s.length - CORTE} characters omitted ...]\n${s.slice(-CORTE / 2)}`;
};

// ---------- arquivos de cada agente ----------

const CURINGA = /[*?[\]{}()]/;
const partes = (spec) => (spec === '.' ? [] : spec.split('/'));

const barra = (p) => p.replaceAll('\\', '/').replace(/\/$/, '');
const inteiro = (spec) => /^(\/|[a-z]:)/i.test(spec);

/** Caminho ou glob relativo ao projeto, com `/`; '.' é o projeto inteiro. O de uma pasta acrescentada fica inteiro, a partir do disco. */
function normaliza(arquivo) {
  let s = typeof arquivo === 'string' ? arquivo.trim().replaceAll('\\', '/') : '';
  const fora = (inteiro(s) || s.startsWith('../')) && pastaDe(s);
  if (fora) {
    const alvo = path.resolve(s);
    const raiz = contem(fora.pasta, alvo) ? fora.pasta : fora.real;
    s = normaliza(barra(path.relative(raiz, alvo)) || '.');
    return s === '.' ? barra(fora.real) : `${barra(fora.real)}/${s}`;
  }
  const p = s.split('/').filter((x) => x && x !== '.');
  // Ponto ou espaço no fim o Windows ignora: seriam dois nomes para o mesmo arquivo.
  if (!s || /^(\/|[a-z]:)/i.test(s) || p.some((x) => /[. ]$/.test(x))) throw new Error(`invalid path in files: "${arquivo}" (use paths or globs relative to the project, without ".."${pastas().length ? ', or a path inside one of the added folders' : ''})`);
  if (p.some((x) => x.split('{').length !== x.split('}').length)) throw new Error(`braces containing "/" are not supported, list each path: "${arquivo}"`);
  // Comparar um glob desses pode não terminar nunca, e isto roda a cada edição do agente.
  if (p.some((x) => x.length > 200 || (x.match(/\*/g)?.length ?? 0) > 4 || (x.match(/[{(]/g)?.length ?? 0) > 3)) throw new Error(`glob too complex: "${arquivo.slice(0, 100)}"; use a simpler one or list the paths`);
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
  if (inteiro(a) !== inteiro(b)) return false; // um é do projeto e o outro de uma pasta acrescentada, que nunca está dentro dele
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
  const fora = typeof caminho === 'string' && agente?.papel === 'implement' && !dentro(caminho, pasta) && pastaDe(path.resolve(pasta, caminho));
  if (fora && fora.real !== pasta) { // numa pasta acrescentada: vale o que ele recebeu dela, a partir da raiz dela
    const [raiz, win] = [barra(fora.real), process.platform === 'win32'];
    const igual = (x) => (win ? x.toLowerCase() : x);
    const dela = agente.arquivos.filter((a) => igual(a) === igual(raiz) || igual(a).startsWith(`${igual(raiz)}/`)).map((a) => a.slice(raiz.length + 1) || '.');
    return podeEditar({ ...agente, arquivos: dela }, path.join(fora.real, path.relative(contem(fora.pasta, path.resolve(pasta, caminho)) ? fora.pasta : fora.real, path.resolve(pasta, caminho))), fora.real);
  }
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

  /** `basta()` diz que o líder precisa voltar já ao laço dele, com ou sem novidade: uma espera não o segura. */
  constructor({ roda, aoMudar = () => {}, maximo = 4, basta = () => false, todos = [], de }) {
    this.todos = todos; // os de toda a árvore: um agente também pode ter o time dele
    this.de = de; // o agente que manda neste time; undefined se é o principal
    this.roda = roda;
    this.basta = basta;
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
    if (this.todos.length + lista.length > TOTAL) throw new Error(`limit of ${TOTAL} agents per conversation (${this.todos.length} already created); reuse one with message_agent`);
    const novos = [];
    for (const item of lista) {
      const { name, role, task, known, plan, limits, check, context, effort, model } = item ?? {};
      const files = item?.files ?? [];
      if (typeof name !== 'string' || !NOME.test(name)) throw new Error('each agent needs a "name" (letters, digits, _ or -, up to 32)');
      if ([...this.todos, ...novos].some((a) => a.nome.toLowerCase() === name.toLowerCase())) throw new Error(`agent "${name}" already exists; use message_agent or another name`);
      if (!PAPEIS.includes(role)) throw new Error(`${name}: role must be ${PAPEIS.join(' or ')}`);
      if (!texto(task)) throw new Error(`${name}: "task" is empty`);
      if (!Array.isArray(plan) || !plan.length || !plan.every(texto)) throw new Error(`${name}: "plan" must be a non-empty list of this agent's own steps`);
      if (!texto(check)) throw new Error(`${name}: "check" is empty (how the agent proves its result)`);
      for (const [campo, v] of [['known', known], ['limits', limits]]) if (typeof (v ?? '') !== 'string') throw new Error(`${name}: ${campo} must be a string`);
      if (![undefined, null, 'brief', 'full'].includes(context)) throw new Error(`${name}: context must be brief or full`);
      if (!Array.isArray(files)) throw new Error(`${name}: files must be a list`);
      if (effort !== undefined && effort !== null && typeof effort !== 'string') throw new Error(`${name}: effort must be a string`);
      const arquivos = files.map(normaliza);
      if (role === 'implement') {
        this.#confereArquivos(name, arquivos, [...this.todos.filter((a) => a.nome !== this.de), ...novos]);
      }
      const plano = plan.map((p) => limpa(p).trim());
      const secao = (titulo, v) => texto(v) && `## ${titulo}\n${limpa(v).trim()}`;
      const pedido = [limpa(task), secao('Already known', known), secao('Your plan', plano.map((p, i) => `${i + 1}. ${p}`).join('\n')),
        secao('Limits', limits), secao('How to check it', check)].filter(Boolean).join('\n\n');
      novos.push({ nome: name, papel: role, tarefa: limpa(task), plano, copia: context === 'full', arquivos, chefe: this.de, modelo: model, esforco: effort ?? undefined, item: item.item,
        estado: 'na fila', fazendo: '', inicio: 0, ms: 0, gasto: 0, resultado: null, erro: null,
        conversa: [{ de: 'líder', texto: pedido, quando: Date.now() }] });
    }
    this.#encerrado = false;
    for (const a of novos) {
      this.agentes.push(a);
      this.todos.push(a);
      Object.defineProperty(a, 'time', { value: this }); // fora do que se copia ou grava
      this.#de.set(a, { pedido: a.conversa[0].texto, caixa: [], antes: [], vivo: false, comecou: false, ctl: null, responde: null });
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
      if (a.papel === 'implement') this.#confereArquivos(a.nome, a.arquivos, this.todos.filter((x) => x !== a && x.nome !== this.de));
      // Parado antes de começar não tem conversa: o pedido inteiro vai junto.
      i.pedido = [...(i.comecou ? [] : [a.conversa[0].texto]), ...i.caixa.splice(0), msg].join('\n\n');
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
        if (this.basta()) return `The wait ended early.\n${this.#situacao()}`;
        if (acabou) return `Timed out with no news.\n${this.#situacao()}`;
        await new Promise((ok) => { acorda = ok; });
      }
    } finally {
      clearTimeout(relogio);
      sinal?.removeEventListener('abort', interrompe);
      this.#acorda.delete(chama);
    }
  }

  /** Você escreveu para o líder enquanto ele esperava o time: a espera acaba já, e o time segue. Com outro motivo, só o faz olhar de novo. */
  cutuca(motivo = 'usuario') { for (const f of this.#acorda) f(motivo); }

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

  /** `fora` fica de fora: é a lista dos colegas que um agente recebe, vazia se ele está sozinho. */
  resumo(fora) {
    const EN = { 'na fila': 'queued', trabalhando: 'working', perguntou: 'waiting for your answer', pronto: 'finished', falhou: 'failed', parado: 'stopped' };
    return this.agentes.filter((a) => a !== fora).map((a) => {
      const extra = a.estado === 'perguntou' ? ` | question: ${a.conversa.findLast((m) => m.de === a.nome)?.texto.replace(/\s+/g, ' ').slice(0, 500)}` : a.fazendo ? ` | now: ${a.fazendo.slice(0, 100)}` : '';
      return `${a.nome} (${a.papel}, ${EN[a.estado]}): ${a.tarefa.replace(/\s+/g, ' ').slice(0, 100)}${a.arquivos.length ? ` [${a.arquivos.join(', ')}]` : ''}${extra}`;
    }).join('\n') || (fora ? '' : 'No agents.');
  }
}

// ---------- ferramentas ----------

const P = { type: 'string' };
const LISTA = { type: 'array', items: P };

// ---------- com que modelo cada agente trabalha ----------

const provedorDe = (slug) => (doOpenCode(slug) ? 'OpenCode account' : deLa(slug) ? 'OpenRouter' : daAnthropic(slug) ? 'Anthropic API' : daAssinatura(slug) ? 'Claude subscription' : 'ChatGPT plan');
const disponiveis = (sessao) => sessao?.opcoes?.lista ?? sessao?.opcoes?.escolher?.lista ?? [];
const MOSTRA = 40; // modelos por consulta: só o OpenRouter tem uns 300

/** O que o modelo lê para escolher: os que as contas da pessoa alcançam agora, com o que se sabe de cada um. */
export function listaModelos(lista, busca = '', meu) {
  const palavras = busca.toLowerCase().split(/\s+/).filter(Boolean);
  const texto = (m) => `${m.slug} ${provedorDe(m.slug)} ${m.descricao ?? ''}`.toLowerCase();
  const achados = palavras.length ? lista.filter((m) => palavras.every((p) => texto(m).includes(p))) : lista.filter((m) => !deLa(m.slug) && !doOpenCode(m.slug));
  const linhas = achados.slice(0, MOSTRA).map((m) => `- ${m.slug}${m.slug === meu ? ' (yours)' : ''}: ${[provedorDe(m.slug), m.preco ? `pay per use, ${m.preco}` : 'included in the plan', m.contexto && `${Math.round(m.contexto / 1000)}k context`, m.esforcos?.length && `effort ${m.esforcos.join('/')}`, m.descricao].filter(Boolean).join('; ')}`);
  const fora = lista.filter((m) => deLa(m.slug)).length;
  const doDele = lista.filter((m) => doOpenCode(m.slug)).length;
  return [linhas.join('\n') || 'No model matches.', achados.length > MOSTRA && `${achados.length - MOSTRA} more: search with more words.`,
    !palavras.length && fora && `OpenRouter has ${fora} more, all pay per use or free with daily limits: search by name, such as "gemini" or "qwen coder".`,
    !palavras.length && doDele && `The user's OpenCode accounts have ${doDele} more: search by name or with "opencode".`].filter(Boolean).join('\n');
}

/** Os modelos por uso que este pedido traria e a pessoa ainda não aceitou. Quem já trabalha com um escolheu pagar por ele. */
export const pagosNovos = (agents, sessao) => [...new Set(agents.map((x) => x?.model).filter((s) => typeof s === 'string' && porUso(s) && s !== sessao?.opcoes?.modelo?.slug && !(sessao?.dono ?? sessao)?.pagosAceitos?.has(s)))];

/** O modelo que o líder pediu para um agente. undefined: o mesmo do líder. */
export function modeloDe({ name, model, effort }, sessao) {
  if (!model || model === sessao?.opcoes?.modelo?.slug) return undefined;
  const m = disponiveis(sessao).find((x) => x.slug === model);
  if (!m) throw new Error(`${name}: model "${model}" is not available. Call list_models and use an exact name, or null for yours.`);
  if (effort && !m.esforcos?.includes(effort)) throw new Error(`${name}: ${model} accepts effort ${m.esforcos?.join(', ') || 'null only'}`);
  return model;
}

export const FERRAMENTAS_LIDER = {
  list_models: {
    executa: ({ query }, { sessao }) => listaModelos(disponiveis(sessao), query ?? '', sessao.opcoes.modelo.slug),
    le: true, caminhos: () => [],
    mostra: (a) => limpa(a.query ? tr`ver modelos disponíveis: ${a.query}` : tr`ver modelos disponíveis`),
    descricao: 'The models the user can reach now, through every provider they connected, with price, context and efforts. Call it before giving a sub-agent a model other than yours.',
    parametros: { query: { type: 'string', description: 'Words of the name, provider or description. Leave out for the main ones; OpenRouter models only come up in a search' } },
    obrigatorios: [],
  },
  spawn_agents: {
    executa: ({ agents }, ctx) => {
      const lista = ctx.turno?.plano ?? [];
      const novos = ctx.equipe.cria(agents.map((x) => x && { ...x, model: modeloDe(x, ctx.sessao), item: lista[x.step - 1]?.step }));
      if (ctx.sessao) for (const m of pagosNovos(agents, ctx.sessao)) (ctx.sessao.dono.pagosAceitos ??= new Set()).add(m); // passou pela sua aprovação: não pergunta de novo nesta conversa
      return `Started: ${novos.map((a) => `${a.nome} (${a.estado === 'na fila' ? 'queued' : 'working'})`).join(', ')}. Use wait_agents to get results.`;
    },
    caminhos: () => [],
    perigo: ({ agents }, sessao) => Array.isArray(agents) && pagosNovos(agents, sessao).length > 0, // gasta em dólares: pergunta uma vez por modelo, também no automático
    mostra: (a) => limpa(tr`delegar ${a.agents.length} agente(s)\n${a.agents.map((x) => [
      `· ${x?.name}${x?.model ? ` [${[x.model, x.effort].filter(Boolean).join(' ')}]` : ''} (${x?.role}${x?.files?.length ? `: ${[x.files].flat().join(', ')}` : ''})${x?.context === 'full' ? tr` com cópia da conversa` : ''} ${x?.task}`,
      ...[x?.plan ?? []].flat().map((p, i) => `    ${i + 1}. ${p}`)].join('\n')).join('\n')}`),
    descricao: "Start subagents that work in parallel, each in its own conversation. Returns at once. Unless the user asked for a team, do the work yourself and delegate only a large independent part, or heavy reading where only the conclusion matters. Use as few agents as possible, or as many as the user said. Each one already gets the user's requests, the approved plan, your notes and a transcript it can search: do not repeat them. Write its fields in the user's language.",
    estrita: true, // a API garante o formato; em troca, todo campo é obrigatório e o opcional aceita null
    parametros: { agents: { type: 'array', items: { type: 'object', properties: {
      name: P,
      role: { type: 'string', enum: PAPEIS, description: 'explore: research and answer; implement: change files. Both have all your tools, and can start their own agents' },
      task: { type: 'string', description: 'The goal and what done looks like' },
      known: { type: ['string', 'null'], description: 'What you already found: path:line, names, causes, exact values' },
      plan: { ...LISTA, description: "This agent's own ordered steps, not the plan of the whole job" },
      limits: { type: ['string', 'null'], description: 'What it must not do or change' },
      check: { type: 'string', description: 'How it proves the result: command and expected outcome; for explore, what the report must answer' },
      files: { ...LISTA, description: 'Paths, folders or globs that are its part: while it works, no other agent edits them. It may also edit others. [] if none' },
      context: { type: 'string', enum: ['brief', 'full'], description: 'brief (default), or full: also copy this conversation, paid again for each agent; only when the task depends on many details that would not fit in "known"' },
      effort: { type: ['string', 'null'], enum: ['low', 'medium', 'high', 'xhigh', 'max', null], description: 'null: same as yours, or the default of the model you chose' },
      model: { type: ['string', 'null'], description: 'Exact name from list_models; null: same as yours. What the user said about models comes first, for all agents or for one. Otherwise choose another only when it fits the task better: a lighter one for simple reading or repetitive edits, a stronger one for the hard part. Prefer models included in a plan over pay per use' },
      step: { type: ['integer', 'null'], description: 'Number of the task list step this agent does, from 1; null if none. It is marked for the user when the agent starts and finishes' },
    }, required: ['name', 'role', 'task', 'known', 'plan', 'limits', 'check', 'files', 'context', 'effort', 'model', 'step'], additionalProperties: false } } },
    obrigatorios: ['agents'],
  },
  message_agent: {
    executa: ({ name, message }, ctx) => ctx.equipe.manda(name, message), le: true, caminhos: () => [],
    mostra: (a) => limpa(tr`mensagem para ${a.name}: ${a.message}`),
    descricao: 'Send a message to an agent: read at its next step, answers its question, or resumes a finished one with a new request.',
    parametros: { name: P, message: P }, obrigatorios: ['name', 'message'],
  },
  wait_agents: {
    executa: ({ names, timeout_s }, ctx) => ctx.equipe.espera({ nomes: names, sinal: ctx.sinal, prazo: timeout_s * 1000 }), le: true, caminhos: () => [],
    mostra: (a) => limpa(tr`esperar ${a.names?.join(', ') || tr`os agentes`}`),
    descricao: 'Block until any agent finishes, fails or asks something. Each result is delivered once.',
    parametros: { names: LISTA, timeout_s: { type: 'integer' } }, obrigatorios: [],
  },
  stop_agent: {
    executa: ({ name }, ctx) => ctx.equipe.dispensa(name), le: true, caminhos: () => [],
    mostra: (a) => limpa(tr`parar ${a.name}`),
    descricao: 'Stop an agent.',
    parametros: { name: P }, obrigatorios: ['name'],
  },
};

export const FERRAMENTAS_AGENTE = {
  ask_lead: {
    executa: ({ question }, ctx) => ctx.equipe.pergunta(ctx.agente.nome, question, ctx.sinal), le: true, caminhos: () => [],
    mostra: (a) => limpa(tr`perguntar ao líder: ${a.question}`),
    descricao: 'Ask the lead a question and wait for the answer.',
    parametros: { question: P }, obrigatorios: ['question'],
  },
};

export const LIDER = `# Subagents
- The user asked for a team. Delegate the large, independent parts (to implement: in separate files) and heavy reading where only the conclusion matters, with as few agents as that takes; if they said how many or which, follow that. Keep small or sequential work to yourself. If nothing can be split, do it alone and say why in one line.
- Each agent already gets the user's requests, the approved plan, your notes, what the others do and a transcript it can search. Do not repeat them: give what you already found, its own plan, the limits and the check, in the user's language (they can read each conversation).
- Each agent can run on another model from any provider the user connected: list_models shows them. If the user said which models to use, follow that exactly.
- After spawning, do not repeat their work: wait_agents, and answer questions with message_agent. An agent that asks is blocked until you do.
- An agent's objection is something to weigh, not a vote against the user: what the user asked still gets done. Tell them about failures and doubts the agents reported.
- Check what they changed and run the verification yourself before reporting it done.`;

export const AGENTE = `You are a subagent. A lead agent gave you one task, and your final message is all the lead gets back. Background from the lead's conversation is context only: the task is your only job.
- Follow the task's plan, but deviate where the code shows it is wrong and say so in the report. Before reporting, meet its check: run it if you implement; if you only read, answer it from the code.
- Do the task and nothing else. You have the tools listed for you, no fewer: use what the task needs. If your role is explore, the job is to find out and answer; change files only if the task asks. If it is implement, your files come first; when another one must change, change it and say so in the report. In plan mode, or as a reviewer, you only read.
- Start agents of your own only for large independent parts: each one spends the user's quota.
- Others may be editing the project: do not revert changes you did not make.
- Use ask_lead only when a wrong guess would waste the work.
- Finish with a short report: what you found or changed (path:line), what you verified and what is left. If you did less than the task or something else in its place, say that first.`;
