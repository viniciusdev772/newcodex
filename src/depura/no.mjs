// Um processo (ou thread) de Node visto pelo protocolo do inspector. Quem o abre já esperando é liga.cjs; quem decide o que fazer nas paradas é
// Depuracao (depurador.mjs), por `dono`: { modo, pontos, parou(alvo, parada), acabou(alvo), projeto(arquivo) }.
import fs from 'node:fs';
import { fileURLToPath, pathToFileURL } from 'node:url';
import vm from 'node:vm';
import { ligaFio } from './fio.mjs';
import { leMapa } from './mapa.mjs';

const WINDOWS = process.platform === 'win32';
const FOTOS = 30; // exceções tratadas que ainda são fotografadas: cada uma para o programa por dezenas de ms
const VOLTAS = 40; // saídas de função seguidas para voltar ao projeto depois de um passo
const N = 'globalThis[Symbol.for("newcodex.debug")]';

const naRegex = (s) => s.replace(/[\\^$.*+?()[\]{}|/]/g, '\\$&');
export const real = (p) => { try { return fs.realpathSync.native(p); } catch { return p; } };
/** Casa o arquivo como o Node o chama (file:///…) e como o jest e o vitest chamam (o caminho puro). */
export function padrao(arquivo) {
  const letra = (s) => (WINDOWS ? s.replace(/([A-Za-z])(\\?:)/, (_, l, r) => `[${l.toLowerCase()}${l.toUpperCase()}]${r}`) : s);
  const todos = [...new Set([arquivo, real(arquivo)])].flatMap((a) => {
    const url = pathToFileURL(a).href;
    return [`file:\\/\\/\\/${letra(naRegex(url.slice(8)))}`, letra(naRegex(a)), ...(WINDOWS ? [letra(naRegex(a.replaceAll('\\', '/')))] : [])];
  });
  return `^(?:${todos.join('|')})(?:\\?.*)?$`;
}
const arquivoDe = (url) => {
  const limpo = url.split('?')[0];
  try { return limpo.startsWith('file://') ? fileURLToPath(limpo) : limpo.startsWith('/') || /^[a-z]:[\\/]/i.test(limpo) ? limpo : null; } catch { return null; }
};
export const chaveDe = (p) => (WINDOWS ? p.toLowerCase() : p);
/** O erro de sintaxe de uma expressão, ou null: uma só errada calaria em silêncio a condição inteira do ponto. */
export function sintaxe(exp) { try { void new vm.Script(`(()=>(${exp}\n))`); return null; } catch (e) { return `${e.name}: ${e.message}`; } }
const lista = (exps) => `[${exps.map((e) => `()=>(${e}\n)`).join(',')}]`;

export class AlvoNode {
  #n = 0;
  #abertos = new Map();
  #scripts = new Map(); // id -> { arquivo, mapa }
  #postos = []; // ids dos pontos no V8
  #deQuem = new Map(); // id do V8 -> ponto
  #fotos = [];
  #tratadas = 0;
  #threads = new Map();
  #passo = null;

  constructor(dono, manda, nome) { Object.assign(this, { dono, manda, nome, linguagem: 'js' }); }

  /** Liga num processo pelo endereço que ele anunciou. */
  static async liga(dono, { url, pid, roda }) {
    let alvo;
    const cedo = [];
    const fio = await ligaFio(url, { ouve: (t) => (alvo ? alvo.chegou(JSON.parse(t)) : cedo.push(t)), caiu: () => alvo?.morre() });
    alvo = new AlvoNode(dono, fio.manda, `node ${pid}`);
    Object.assign(alvo, { fio, alheio: Boolean(roda) && !dono.projeto(roda) });
    dono.ligou(alvo);
    for (const t of cedo) alvo.chegou(JSON.parse(t));
    await alvo.inicia();
    return alvo;
  }

  pede(method, params) {
    if (this.morto) return Promise.reject(new Error('the process ended'));
    const id = ++this.#n;
    return new Promise((sim, nao) => { this.#abertos.set(id, { sim, nao }); this.manda(JSON.stringify({ id, method, params })); });
  }
  /** Sem interesse na resposta: se o processo acabou, não há o que fazer. */
  manda1(method, params) { this.pede(method, params).catch(() => {}); }

  async inicia() {
    const feito = this.pede('Debugger.enable');
    if (this.fio) this.manda1('NodeRuntime.notifyWhenWaitingForDisconnect', { enabled: true });
    this.manda1('Debugger.setAsyncCallStackDepth', { maxDepth: 4 });
    this.manda1('Debugger.setInstrumentationBreakpoint', { instrumentation: 'beforeScriptWithSourceMapExecution' });
    this.manda1('Debugger.setPauseOnExceptions', { state: this.dono.modo === 'none' ? 'none' : this.alheio && this.dono.modo !== 'all' ? 'uncaught' : 'all' });
    if (this.fio) this.manda1('NodeWorker.enable', { waitForDebuggerOnStart: true });
    const postos = this.poe();
    await feito;
    await postos;
    this.manda1('Runtime.runIfWaitingForDebugger');
  }

  /** Põe os pontos de agora no lugar dos de antes. */
  async poe() {
    for (const id of this.#postos) this.manda1('Debugger.removeBreakpoint', { breakpointId: id });
    this.#postos = [];
    this.#deQuem.clear();
    const pontos = [...this.dono.pontos];
    await Promise.all(pontos.map((p) => this.#umPonto(p, 'Debugger.setBreakpointByUrl', { urlRegex: padrao(p.arquivo), lineNumber: p.linha - 1 }, false)));
    for (const s of this.#scripts.values()) if (s.mapa) await this.#noMapa(s, pontos);
  }

  async #umPonto(p, metodo, onde, gerado) {
    const condition = `(()=>{const n=${N};return n?n.bate(${p.id},${JSON.stringify(chaveDe(p.arquivo))},${gerado},${p.condicao ? `()=>(${p.condicao}\n)` : 'null'},${p.valores ? lista(p.valores) : '[]'},${p.para}):true})()`;
    try {
      const r = await this.pede(metodo, { ...onde, condition });
      this.#postos.push(r.breakpointId);
      this.#deQuem.set(r.breakpointId, { p, gerado });
      for (const l of r.locations ?? (r.actualLocation ? [r.actualLocation] : [])) this.#resolveu(r.breakpointId, l);
    } catch { /* o processo acabou, ou não há código ali: no fim, o ponto aparece como não carregado */ }
  }

  #resolveu(id, { scriptId, lineNumber, columnNumber }) {
    const d = this.#deQuem.get(id);
    const s = this.#scripts.get(scriptId);
    if (!d || (s?.mapa && !d.gerado)) return;
    d.p.achado = s?.mapa ? (s.mapa.origem(lineNumber, columnNumber)?.linha ?? lineNumber) + 1 : lineNumber + 1;
  }

  /** Os pontos que caem num código gerado. `s.id` fixa o script; sem ele, vale pelo endereço, antes de o script existir. */
  async #noMapa(s, pontos = this.dono.pontos) {
    const fontes = s.mapa.fontes.map((f) => chaveDe(real(f)));
    await Promise.all(pontos.map((p) => {
      const daqui = chaveDe(real(p.arquivo));
      const ele = daqui === chaveDe(real(s.arquivo));
      const i = fontes.indexOf(daqui) >= 0 ? fontes.indexOf(daqui) : ele && fontes.length === 1 ? 0 : -1;
      if (i < 0) return null;
      const d = s.mapa.destino(i, p.linha - 1);
      if (!d) return null;
      return s.id ? this.#umPonto(p, 'Debugger.setBreakpoint', { location: { scriptId: s.id, lineNumber: d.linha, columnNumber: d.coluna } }, true)
        : this.#umPonto(p, 'Debugger.setBreakpointByUrl', { urlRegex: padrao(s.arquivo), lineNumber: d.linha, columnNumber: d.coluna }, true);
    }));
  }

  /** Um script com mapa vai rodar: os pontos entram antes. */
  async #mapeia(quadro, arquivo, url, id) {
    const mapa = url && leMapa(url, arquivo);
    if (!mapa) return;
    const s = this.#scripts.get(id) ?? { arquivo };
    Object.assign(s, { mapa, id });
    const meus = this.dono.pontos.filter((p) => chaveDe(real(p.arquivo)) === chaveDe(real(arquivo)));
    if (meus.length) await this.#naParada(quadro, `(${N}??{mapeados:{}}).mapeados[${JSON.stringify(chaveDe(meus[0].arquivo))}]=1`);
    await this.#noMapa(s);
  }

  #naParada(quadro, expression, resto = { returnByValue: true }) { return this.pede('Debugger.evaluateOnCallFrame', { callFrameId: quadro.callFrameId, expression, ...resto }); }

  chegou(m) {
    if (m.id !== undefined) {
      const p = this.#abertos.get(m.id);
      this.#abertos.delete(m.id);
      if (m.error) p?.nao(new Error(m.error.message)); else p?.sim(m.result);
      return;
    }
    const { method, params: p } = m;
    if (method === 'Debugger.scriptParsed') {
      const arquivo = arquivoDe(p.url);
      const s = { arquivo: arquivo ?? p.url };
      // Compilado de outro: em CommonJS o mapa já foi lido por liga.cjs, mas as linhas da pilha também precisam dele.
      if (arquivo && p.sourceMapURL && this.dono.projeto(arquivo)) s.mapa = leMapa(p.sourceMapURL, arquivo);
      this.#scripts.set(p.scriptId, s);
    } else if (method === 'Debugger.breakpointResolved') this.#resolveu(p.breakpointId, p.location);
    else if (method === 'Debugger.paused') this.#pausou(p).catch(() => this.manda1('Debugger.resume'));
    else if (method === 'NodeWorker.attachedToWorker') {
      const t = new AlvoNode(this.dono, (texto) => this.manda1('NodeWorker.sendMessageToWorker', { sessionId: p.sessionId, message: texto }), `${this.nome} worker ${p.workerInfo.workerId}`);
      this.#threads.set(p.sessionId, t);
      this.dono.ligou(t);
      t.inicia().catch(() => {});
    } else if (method === 'NodeWorker.receivedMessageFromWorker') this.#threads.get(p.sessionId)?.chegou(JSON.parse(p.message));
    else if (method === 'NodeWorker.detachedFromWorker') { this.#threads.get(p.sessionId)?.morre(); this.#threads.delete(p.sessionId); }
    else if (method === 'NodeRuntime.waitingForDisconnect') this.fio?.fecha(); // ele só acaba de sair quando soltamos
  }

  morre() {
    if (this.morto) return;
    this.morto = true;
    for (const p of this.#abertos.values()) p.nao(new Error('the process ended'));
    this.#abertos.clear();
    for (const t of this.#threads.values()) t.morre();
    this.fio?.fecha();
    this.dono.acabou(this);
  }

  // ---------- paradas ----------

  #quadros({ callFrames, asyncStackTrace }) {
    const um = (f, scriptId, linha, coluna, extra) => {
      const s = this.#scripts.get(scriptId) ?? { arquivo: f.url };
      const o = s.mapa?.origem(linha, coluna);
      const arquivo = o?.arquivo || s.arquivo || '';
      return { nome: f.functionName || '(anonymous)', arquivo, linha: (o ? o.linha : linha) + 1, projeto: this.dono.projeto(arquivo), ...extra };
    };
    const saida = callFrames.map((f) => um(f, f.location.scriptId, f.location.lineNumber, f.location.columnNumber, { cru: f }));
    for (let a = asyncStackTrace; a; a = a.parent) for (const f of a.callFrames) saida.push(um(f, f.scriptId, f.lineNumber, f.columnNumber, { assincrono: true }));
    return saida.filter((q) => !q.arquivo.endsWith('liga.cjs'));
  }

  async #pausou(p) {
    const topo = p.callFrames[0];
    const segue = () => this.manda1('Debugger.resume');
    if (p.reason === 'instrumentation') {
      const id = p.data?.scriptId ?? topo.location.scriptId;
      await this.#mapeia(topo, this.#scripts.get(id)?.arquivo ?? '', p.data?.sourceMapURL, id);
      return segue();
    }
    if (topo.functionName === 'newcodexParada') {
      const tipo = (await this.#naParada(topo, 'tipo')).result.value;
      if (tipo === 'mapa') { const { arquivo, url } = (await this.#naParada(topo, 'dado')).result.value; await this.#mapeia(topo, arquivo, url); return segue(); }
      return this.#ninguemPegou((await this.#naParada(topo, 'dado', {})).result, p);
    }
    const quadros = this.#quadros(p);
    if (['exception', 'promiseRejection'].includes(p.reason)) {
      const doProjeto = quadros.some((q) => q.projeto && !q.assincrono);
      if (!doProjeto && !p.data.uncaught) return segue();
      const repetida = this.#fotos.length > 0 && await this.#qual(p.data) >= 0; // relançada: já foi vista onde nasceu
      const parada = { motivo: 'exception', excecao: { texto: p.data.description, naoTratada: p.data.uncaught }, quadros };
      if (p.data.uncaught || this.dono.modo === 'all') {
        if (repetida) return segue();
        await this.#lembra(p.data, { vista: true });
        return this.dono.parou(this, parada);
      }
      if (!repetida) {
        // Tratada, ao que parece. Se no fim ninguém a pegar, é desta foto que saem as variáveis.
        await this.#lembra(p.data, { parada: { ...parada, quadros: quadros.map((q) => ({ ...q, cru: undefined })), locais: await this.locais(quadros.find((q) => q.projeto)) } });
        if (++this.#tratadas === FOTOS) this.manda1('Debugger.setPauseOnExceptions', { state: 'uncaught' });
      }
      return segue();
    }
    const ids = p.hitBreakpoints ?? [];
    if (ids.length) {
      const pontos = ids.map((id) => this.#deQuem.get(id)).filter((d) => d && (d.gerado || !this.#scripts.get(topo.location.scriptId)?.mapa)).map((d) => d.p);
      this.#passo = null;
      return pontos.length ? this.dono.parou(this, { motivo: 'breakpoint', pontos: [...new Set(pontos)], quadros }) : segue();
    }
    if (p.reason === 'Break on start') return segue();
    if (this.#passo) {
      if (!quadros.some((q) => q.projeto && !q.assincrono) || this.#passo.voltas > VOLTAS) { this.#passo = null; return segue(); }
      if (!quadros[0].projeto) { this.#passo.voltas++; return this.manda1('Debugger.stepOut'); } // entrou numa biblioteca
      this.#passo = null;
      return this.dono.parou(this, { motivo: 'step', quadros });
    }
    return this.dono.parou(this, { motivo: this.pausando ? 'pause' : 'debugger statement', quadros });
  }

  /** Em qual das exceções já vistas está este objeto, por identidade. Quem as guarda é o programa: o V8 solta as referências a cada parada. */
  async #qual({ objectId }) {
    if (!objectId) return -1;
    try { return (await this.pede('Runtime.callFunctionOn', { objectId, functionDeclaration: `function(){return ${N}.erros.indexOf(this)}`, returnByValue: true })).result.value; } catch { return -1; }
  }

  async #lembra(dado, foto) {
    if (!dado.objectId) return;
    const r = await this.pede('Runtime.callFunctionOn', { objectId: dado.objectId, functionDeclaration: `function(){return ${N}.erros.push(this)-1}`, returnByValue: true }).catch(() => null);
    if (Number.isInteger(r?.result.value)) this.#fotos[r.result.value] = foto;
  }

  async #ninguemPegou(dado, p) {
    const foto = this.#fotos[await this.#qual(dado)];
    if (foto?.vista || this.dono.modo === 'none') return this.manda1('Debugger.resume');
    const texto = dado.description ?? String(dado.value);
    return this.dono.parou(this, { motivo: 'exception', depois: true, quadros: this.#quadros(p).filter((q) => q.projeto), ...foto?.parada, excecao: { texto, naoTratada: true } });
  }

  // ---------- olhar ----------

  /** Valores de expressões num quadro da pilha, em árvore. */
  async ve(quadro, exps, fundo = 3) {
    if (!quadro?.cru) return exps.map(() => ({ e: 'not available: the program is no longer inside this function' }));
    const ruins = exps.map(sintaxe);
    if (ruins.some(Boolean)) { const boas = await this.ve(quadro, exps.filter((_, i) => !ruins[i]), fundo); return ruins.map((e) => (e ? { e } : boas.shift())); }
    if (!exps.length) return [];
    const r = await this.#naParada(quadro.cru, `(()=>{const n=${N};return n?n.ve(${lista(exps)},${fundo}):null})()`);
    if (typeof r.result.value === 'string') return JSON.parse(r.result.value);
    if (r.exceptionDetails) return exps.map(() => ({ e: r.exceptionDetails.exception?.description?.split('\n')[0] ?? r.exceptionDetails.text }));
    return Promise.all(exps.map(async (e) => { // um contexto que não é nosso
      const x = await this.#naParada(quadro.cru, `(${e}\n)`, { generatePreview: false });
      return x.exceptionDetails ? { e: x.result.description?.split('\n')[0] } : typeof x.result.value === 'string' ? { s: x.result.value, n: x.result.value.length } : { t: x.result.description ?? String(x.result.value) };
    }));
  }

  /** As variáveis de um quadro: [[nome, valor]]. As do módulo só quando a parada é nele, fora de função. */
  async locais(quadro) {
    if (!quadro?.cru) return [];
    const daqui = quadro.cru.scopeChain.filter((s) => ['local', 'block', 'catch', 'with'].includes(s.type) || (s.type === 'module' && !quadro.cru.functionName));
    const nomes = (await Promise.all(daqui.map((s) => this.pede('Runtime.getProperties', { objectId: s.object.objectId, ownProperties: true })))).flatMap((r) => r.result.map((v) => v.name));
    const fora = new Set(quadro.cru.functionName ? ['arguments'] : ['exports', 'require', 'module', '__filename', '__dirname', 'arguments']);
    const usa = [...new Set(nomes)].filter((n) => !fora.has(n) && /^[\p{ID_Start}$_][\p{ID_Continue}$]*$/u.test(n)).slice(0, 40);
    if (quadro.cru.this && quadro.cru.this.type === 'object' && quadro.cru.this.objectId && quadro.cru.functionName && quadro.cru.this.className !== 'global') usa.push('this');
    if (!usa.length) return [];
    const v = await this.ve(quadro, usa, 2);
    return usa.map((n, i) => [n, v[i].e?.startsWith('ReferenceError: Cannot access') ? { t: '<not set yet>' } : v[i]]);
  }

  /** 'continue', 'next', 'into' ou 'out'. */
  anda(como) {
    this.pausando = false;
    this.#passo = como === 'continue' ? null : { voltas: 0 };
    this.manda1({ continue: 'Debugger.resume', next: 'Debugger.stepOver', into: 'Debugger.stepInto', out: 'Debugger.stepOut' }[como]);
  }

  pausa() { this.pausando = true; this.manda1('Debugger.pause'); for (const t of this.#threads.values()) t.pausa(); }
}
