// Carregado por --require dentro de cada processo de Node que o comando depurado abre. Abre o inspector em 127.0.0.1, conta onde num arquivo
// da sessão e espera o NewCodex pôr os pontos de parada. O que passa por um ponto é anotado aqui mesmo, sem parar o programa: cada parada
// custa dezenas de milissegundos (o inspector do Node espera o ACK da rede), e um laço de mil voltas levaria um minuto.
// Roda na versão de Node do projeto, que pode ser antiga: só sintaxe de Node 14.
'use strict';

const fs = require('fs');
const path = require('path');
const util = require('util');
const vm = require('vm');
const { isMainThread, threadId } = require('worker_threads');

const PASTA = process.env.NEWCODEX_DEBUG_DIR;
const MARCA = Symbol.for('newcodex.debug');
const TEXTO = 4000; // de cada texto: o corte de verdade é feito do outro lado, depois de tirar os segredos
const ITENS = 20;
const DENTRO = 5; // idem, do que está dentro de outro valor
const NOS = 400;
const ANOTA = 20000; // passagens escritas por ponto; daí em diante, só a conta

/** Um valor em árvore, sem chamar getter nem toString dele: { t } texto pronto, { s, n } um texto do programa, { o, c, k, m } um conteúdo. */
function arvore(valor, fundo) {
  let restam = NOS;
  const pais = [];
  const texto = (s) => ({ s: s.slice(0, TEXTO), n: s.length });
  const nomeDe = (v) => {
    for (let p = v, i = 0; p && i < 5; p = Object.getPrototypeOf(p), i++) {
      const d = Object.getOwnPropertyDescriptor(p, 'constructor');
      if (d) return typeof d.value === 'function' && typeof d.value.name === 'string' ? d.value.name.slice(0, 80) : '';
    }
    return Object.getPrototypeOf(v) === null ? '[null prototype]' : '';
  };
  const no = (v, nivel) => {
    restam--;
    if (typeof v === 'string') return texto(v);
    if (typeof v === 'bigint') return { t: `${v}n` };
    if (typeof v === 'function') return { t: `[Function ${typeof v.name === 'string' ? v.name.slice(0, 80) : ''}]` };
    if (v === null || typeof v !== 'object') return { t: Object.is(v, -0) ? '-0' : String(v) };
    if (util.types.isProxy(v)) return { t: '[Proxy]' };
    if (util.types.isDate(v)) return { t: `Date ${isNaN(Date.prototype.getTime.call(v)) ? 'invalid' : Date.prototype.toISOString.call(v)}` };
    if (util.types.isRegExp(v)) return { t: RegExp.prototype.toString.call(v).slice(0, 300) };
    if (util.types.isPromise(v)) return { t: util.inspect(v, { depth: 0, customInspect: false, breakLength: Infinity, maxStringLength: TEXTO }).slice(0, TEXTO) };
    if (pais.includes(v)) return { t: '[Circular]' };
    const nome = nomeDe(v);
    const [mapa, conjunto, lista] = [util.types.isMap(v), util.types.isSet(v), Array.isArray(v) || util.types.isTypedArray(v)];
    const total = mapa || conjunto ? v.size : lista ? v.length : Object.keys(v).length;
    const o = lista ? (nome === 'Array' ? '[' : `${nome}(${total}) [`) : mapa || conjunto ? `${nome || 'Map'}(${total}) {` : nome && nome !== 'Object' ? `${nome} {` : '{';
    const c = lista ? ']' : '}';
    const erro = util.types.isNativeError(v);
    if (nivel <= 0 && !erro) return { o, c, k: [], m: total };
    pais.push(v);
    const k = [];
    const cabe = () => k.length < (nivel === fundo ? ITENS : DENTRO) && restam > 0;
    const le = (dono, chave) => {
      const d = Object.getOwnPropertyDescriptor(dono, chave);
      return !d ? { t: '<empty>' } : 'value' in d ? no(d.value, nivel - 1) : { t: '[Getter]' };
    };
    if (mapa) { for (const [a, b] of Map.prototype.entries.call(v)) { if (!cabe()) break; k.push([no(a, 0), no(b, nivel - 1)]); } }
    else if (conjunto) { for (const a of Set.prototype.values.call(v)) { if (!cabe()) break; k.push([null, no(a, nivel - 1)]); } }
    else if (lista) for (let i = 0; i < v.length && cabe(); i++) k.push([null, le(v, String(i))]);
    else {
      if (erro) for (const x of ['message', 'cause']) if (Object.getOwnPropertyDescriptor(v, x)) k.push([x, le(v, x)]);
      for (const x of Object.keys(v)) { if (!cabe() || nivel <= 0) break; if (!erro || !['message', 'cause', 'stack'].includes(x)) k.push([x, le(v, x)]); }
    }
    pais.pop();
    return { o, c, k, m: erro ? 0 : Math.max(0, total - k.length) };
  };
  return no(valor, fundo);
}

const seguro = (f, fundo) => { try { return arvore(f(), fundo); } catch (e) { try { return { e: `${e && e.name}: ${e && e.message}`.slice(0, TEXTO) }; } catch (_) { return { e: 'error' }; } } };

/** O programa para aqui quando há algo que só o NewCodex resolve. Ele reconhece a parada por este nome. */
function newcodexParada(tipo, dado) { debugger; return [tipo, dado]; } // eslint-disable-line no-debugger

if (PASTA && fs.existsSync(PASTA)) {
  const diario = path.join(PASTA, `${process.pid}-${threadId}.jsonl`);
  const escreve = (o) => { try { fs.appendFileSync(diario, `${JSON.stringify(o)}\n`); } catch (_) { /* a sessão acabou */ } };
  const passou = new Map();
  const N = {
    mapeados: Object.create(null), // arquivos cujo código foi gerado de outro: neles o ponto posto pela linha não vale
    erros: [], // exceções já vistas, para reconhecer a mesma quando ela volta
    ve: (fs_, fundo) => JSON.stringify(fs_.map((f) => seguro(f, fundo))),
    /** A condição de todo ponto de parada. Devolve se é para parar. */
    bate(id, arquivo, gerado, condicao, valores, para) {
      if (!gerado && N.mapeados[arquivo]) return false;
      const n = (passou.get(id) || 0) + 1;
      const base = { id, n, q: Date.now() };
      if (condicao) {
        let vale;
        try { vale = condicao(); } catch (e) { if (n <= 3) escreve(Object.assign(base, { n: undefined, falhou: `${e && e.name}: ${e && e.message}`.slice(0, TEXTO) })); return false; }
        if (!vale) return false;
      }
      passou.set(id, n);
      if (n <= ANOTA) escreve(valores.length ? Object.assign(base, { v: valores.map((f) => seguro(f, 2)) }) : base);
      else if (n % 1000 === 0) escreve(base);
      return para;
    },
  };
  Object.defineProperty(globalThis, MARCA, { value: N });
  process.on('exit', () => { for (const [id, n] of passou) if (n > ANOTA) escreve({ id, n, q: Date.now() }); });

  // Código gerado de outro (TypeScript compilado, ts-node, jest): o V8 só avisa antes de rodar em módulos ESM. Nos outros, avisamos nós.
  const confere = (codigo, arquivo) => {
    if (typeof codigo !== 'string' || typeof arquivo !== 'string' || arquivo.includes(`${path.sep}node_modules${path.sep}`)) return;
    const i = codigo.lastIndexOf('sourceMappingURL=');
    if (i < 0) return;
    const url = codigo.slice(i + 17).split(/[\s'"*]/, 1)[0];
    let quais;
    try { quais = JSON.parse(fs.readFileSync(path.join(PASTA, 'pontos.json'), 'utf8')); } catch (_) { return; }
    let fontes = [];
    try {
      const cru = url.startsWith('data:') ? Buffer.from(decodeURIComponent(url.slice(url.indexOf(',') + 1)), /;base64,/.test(url.slice(0, 100)) ? 'base64' : 'utf8').toString() : fs.readFileSync(path.resolve(path.dirname(arquivo), decodeURIComponent(url)), 'utf8');
      fontes = JSON.parse(cru).sources || [];
    } catch (_) { return; }
    const nome = (p) => String(p).split(/[\\/]/).pop().toLowerCase();
    if ([arquivo, ...fontes].some((f) => quais.includes(nome(f)))) newcodexParada('mapa', { arquivo, url });
  };
  const envolve = (dono, nome, antes) => {
    const velha = dono[nome];
    if (typeof velha !== 'function') return;
    dono[nome] = Object.assign(function (...a) { antes(...a); return Reflect.apply(velha, this, a); }, velha);
  };
  envolve(require('module').prototype, '_compile', confere);
  envolve(vm, 'compileFunction', (codigo, _, o) => confere(codigo, o && o.filename));
  // Cada teste do jest roda num contexto à parte: sem isto, as anotações não existiriam lá.
  const cria = vm.createContext;
  vm.createContext = function (...a) { const c = Reflect.apply(cria, this, a); try { Object.defineProperty(c, MARCA, { value: N, configurable: true }); } catch (_) { /* congelado */ } return c; };
  try { require('module').syncBuiltinESMExports(); } catch (_) { /* Node antigo */ }

  // Num módulo ESM, o Node pega a exceção antes de todos, e o V8 não a dá como não tratada: aqui ela é.
  process.on('uncaughtExceptionMonitor', (e) => { newcodexParada('erro', e); });

  if (isMainThread) {
    const inspector = require('inspector');
    if (!inspector.url()) { // o projeto já pode ter aberto o dele
      try { inspector.open(0, '127.0.0.1'); } catch (_) { /* sem inspector neste Node */ }
      if (inspector.url()) {
        const fim = path.join(PASTA, `${process.pid}.alvo`);
        fs.writeFileSync(`${fim}.tmp`, JSON.stringify({ tipo: 'node', url: inspector.url(), pid: process.pid, roda: process.argv[1] || '' }));
        fs.renameSync(`${fim}.tmp`, fim);
        inspector.waitForDebugger();
      }
    }
  }
}
