// Um depurador visto pelo protocolo DAP, o do VS Code: o Python (debugpy ou o nosso, em py/) e os adaptadores das outras linguagens.
// No Python, os pontos e os valores passam pelo nosso módulo lá dentro; nos outros, pelo que o adaptador oferece.
import { leitor } from '../lsp/protocolo.mjs';

const MOTIVOS = { exception: 'exception', step: 'step', pause: 'pause' };
const DELE = '__import__("_newcodex_depura")';
/** Um texto como o Python o escreve. */
const py = (v) => (v === null || v === undefined ? 'None' : v === true ? 'True' : v === false ? 'False' : Array.isArray(v) ? `[${v.map(py).join(', ')}]` : JSON.stringify(v));

export class AlvoDap {
  #seq = 0;
  #abertos = new Map();
  #inicio = Promise.withResolvers();
  #postos = new Set(); // arquivos com pontos no adaptador

  /** `manda(Buffer)` escreve no adaptador. `python` diz que o nosso módulo está do outro lado. */
  constructor(dono, manda, { nome, python = false, motor, prazo = 30_000 } = {}) {
    Object.assign(this, { dono, manda, nome, python, motor, prazo, linguagem: python ? 'py' : 'outra' });
    this.recebe = leitor((m) => this.#chegou(m));
    this.#inicio.promise.catch(() => {});
  }

  #escreve(m) {
    const corpo = Buffer.from(JSON.stringify({ seq: ++this.#seq, ...m }));
    this.manda(Buffer.concat([Buffer.from(`Content-Length: ${corpo.length}\r\n\r\n`), corpo]));
    return this.#seq;
  }

  pede(command, args = {}, prazo = this.prazo) {
    if (this.morto) return Promise.reject(new Error('the debugger ended'));
    return new Promise((sim, nao) => {
      const seq = this.#escreve({ type: 'request', command, arguments: args });
      const relogio = setTimeout(() => { this.#abertos.delete(seq); nao(new Error(`the debugger did not answer to ${command}`)); }, prazo);
      this.#abertos.set(seq, { sim: (r) => { clearTimeout(relogio); sim(r); }, nao: (e) => { clearTimeout(relogio); nao(e); } });
    });
  }

  #chegou(m) {
    if (m.type === 'response') {
      const p = this.#abertos.get(m.request_seq);
      this.#abertos.delete(m.request_seq);
      if (m.success) p?.sim(m.body ?? {}); else p?.nao(new Error(m.body?.error?.format ?? m.message ?? 'error'));
      return;
    }
    if (m.type === 'request') { this.#escreve({ type: 'response', request_seq: m.seq, command: m.command, success: false, message: 'not supported' }); return; } // runInTerminal: a saída tem de chegar aqui
    const b = m.body ?? {};
    if (m.event === 'initialized') this.#inicio.resolve();
    else if (m.event === 'stopped') this.#parou(b).catch(() => { if (!this.morto) this.anda('continue'); });
    else if (m.event === 'output' && !this.python && ['stdout', 'stderr', undefined].includes(b.category)) this.dono.disse?.(b.output ?? '');
    else if (m.event === 'output' && !this.python && b.category === 'console') this.recado = b.output;
    else if (m.event === 'exited') this.dono.saiu?.(b.exitCode);
    else if (m.event === 'terminated') { this.dono.saiu?.(); this.morre(); }
  }

  morre(e = new Error('the debugger ended')) {
    if (this.morto) return;
    this.morto = true;
    for (const p of this.#abertos.values()) p.nao(e);
    this.#abertos.clear();
    this.#inicio.reject(e);
    this.fio?.fecha();
    this.dono.acabou(this);
  }

  /** `como` é 'attach' ou 'launch'. A resposta dele só vem depois de configurationDone, em vários adaptadores. */
  async inicia(como, args) {
    const sabe = await this.pede('initialize', { clientID: 'newcodex', adapterID: this.nome, linesStartAt1: true, columnsStartAt1: true, pathFormat: 'path', supportsVariableType: true, supportsRunInTerminalRequest: false });
    this.sabe = sabe;
    const ligou = this.pede(como, args, 120_000); // o adaptador de Go compila antes
    ligou.catch((e) => this.#inicio.reject(e));
    await this.#inicio.promise;
    await this.poe();
    const filtros = this.#filtros();
    await this.pede('setExceptionBreakpoints', { filters: filtros }).catch(() => {});
    if (sabe.supportsConfigurationDoneRequest !== false) await this.pede('configurationDone').catch((e) => { if (sabe.supportsConfigurationDoneRequest) throw e; });
    await ligou;
  }

  /** 'raised' e 'uncaught' são do Python. Nos outros, um filtro que fala em tudo só entra com "all"; o que o adaptador liga sozinho, sempre. */
  #filtros() {
    const { modo } = this.dono;
    if (modo === 'none') return [];
    if (this.python) return modo === 'all' ? ['raised', 'uncaught'] : ['uncaught'];
    return (this.sabe.exceptionBreakpointFilters ?? []).filter((f) => modo === 'all' || f.default).map((f) => f.filter);
  }

  async poe() {
    const por = Object.groupBy(this.dono.pontos, (p) => p.arquivo);
    for (const a of this.#postos) por[a] ??= [];
    this.#postos = new Set(Object.keys(por).filter((a) => por[a].length));
    for (const [arquivo, pontos] of Object.entries(por)) {
      const breakpoints = pontos.map((p) => {
        const condition = this.python ? `${DELE}.bate(${p.id}, ${py(p.condicao)}, ${py(p.valores ?? [])}, ${py(p.para)}, globals(), locals())` : p.condicao;
        return { line: p.linha, ...(condition && { condition }) };
      });
      const r = await this.pede('setBreakpoints', { source: { path: arquivo }, breakpoints, lines: pontos.map((p) => p.linha) });
      pontos.forEach((p, i) => { const b = r.breakpoints?.[i]; if (b?.verified) p.achado = b.line ?? p.linha; else if (b?.message) p.recado = b.message; if (b?.id !== undefined) p.idDele = b.id; });
    }
  }

  // ---------- paradas ----------

  async #parou(b) {
    this.thread = b.threadId ?? (await this.pede('threads')).threads[0]?.id;
    const { stackFrames = [] } = await this.pede('stackTrace', { threadId: this.thread, startFrame: 0, levels: 60 });
    const quadros = stackFrames.map((f) => ({ nome: this.python ? f.name.replace(' (Current frame)', '') : f.name, arquivo: f.source?.path ?? '', linha: f.line, projeto: this.dono.projeto(f.source?.path ?? ''), cru: f }));
    const parada = { motivo: MOTIVOS[b.reason] ?? (b.reason?.includes('breakpoint') ? 'breakpoint' : b.reason ?? 'pause'), quadros };
    if (parada.motivo === 'exception') {
      const r = this.sabe.supportsExceptionInfoRequest && await this.pede('exceptionInfo', { threadId: this.thread }).catch(() => null);
      parada.excecao = { texto: r ? [(r.details?.typeName ?? r.exceptionId ?? '').split('(note:')[0].trim(), r.details?.message ?? r.description].filter(Boolean).join(': ') : b.text ?? b.description ?? 'exception', naoTratada: this.python && this.dono.modo === 'uncaught' };
    }
    if (parada.motivo === 'breakpoint') {
      const topo = quadros[0];
      parada.pontos = this.dono.pontos.filter((p) => (b.hitBreakpointIds?.length && p.idDele !== undefined ? b.hitBreakpointIds.includes(p.idDele) : topo && (p.achado ?? p.linha) === topo.linha && this.dono.mesmo(p.arquivo, topo.arquivo)));
      if (this.python) parada.pontos = parada.pontos.filter((p) => p.para);
      else {
        for (const p of parada.pontos) this.dono.anotou({ id: p.id, q: Date.now(), ...(p.valores?.length && { v: await this.ve(topo, p.valores, 2) }) });
        if (parada.pontos.length && parada.pontos.every((p) => !p.para)) return this.anda('continue');
      }
    }
    return this.dono.parou(this, parada);
  }

  async #pergunta(quadro, expression, context) { return (await this.pede('evaluate', { expression, frameId: quadro.cru.id, context })).result; }

  async ve(quadro, exps, fundo = 3) {
    if (!quadro?.cru) return exps.map(() => ({ e: 'not available: the program is no longer inside this function' }));
    if (this.python) return JSON.parse(await this.#pergunta(quadro, `${DELE}.ve(${py(exps)}, ${fundo}, globals(), locals())`, 'repl'));
    const saida = [];
    for (const expression of exps) {
      try { saida.push(await this.#valor(await this.pede('evaluate', { expression, frameId: quadro.cru.id, context: 'watch' }), 1)); } catch (e) { saida.push({ e: e.message }); }
    }
    return saida;
  }

  /** O texto que o adaptador escolheu; e, se ele abre, os primeiros campos. */
  async #valor(r, fundo) {
    const t = String(r.result ?? r.value ?? '');
    if (!r.variablesReference || !fundo || t.length > 120) return { t };
    const { variables = [] } = await this.pede('variables', { variablesReference: r.variablesReference, start: 0, count: 20 }).catch(() => ({}));
    return variables.length ? { o: `${t} {`, c: '}', k: variables.slice(0, 20).map((v) => [v.name, { t: String(v.value) }]), m: Math.max(0, variables.length - 20) } : { t };
  }

  async locais(quadro) {
    if (!quadro?.cru) return [];
    if (this.python && this.motor !== 'debugpy') return JSON.parse(await this.#pergunta(quadro, `${DELE}.locais(globals(), locals())`, 'repl'));
    const { scopes = [] } = await this.pede('scopes', { frameId: quadro.cru.id });
    if (this.python) { // o locals() dele traz os globais junto: os nomes vêm do protocolo
      const { variables = [] } = await this.pede('variables', { variablesReference: scopes[0].variablesReference });
      const nomes = variables.map((v) => v.name).filter((n) => /^[\p{ID_Start}_][\p{ID_Continue}]*$/u.test(n) && !n.startsWith('__')).slice(0, 40);
      const v = await this.ve(quadro, nomes, 2);
      return nomes.map((n, i) => [n, v[i]]);
    }
    const saida = [];
    for (const s of scopes.filter((x) => !x.expensive && !['Globals', 'Registers', 'Static'].some((n) => x.name.startsWith(n)))) {
      const { variables = [] } = await this.pede('variables', { variablesReference: s.variablesReference });
      for (const v of variables.slice(0, 40)) saida.push([v.name, await this.#valor(v, 1)]);
    }
    return saida;
  }

  anda(como) { this.pede({ continue: 'continue', next: 'next', into: 'stepIn', out: 'stepOut' }[como], { threadId: this.thread }).catch(() => {}); }

  async pausa() {
    const { threads = [] } = await this.pede('threads').catch(() => ({}));
    await this.pede('pause', { threadId: threads[0]?.id ?? 1 }).catch(() => {});
  }
}
