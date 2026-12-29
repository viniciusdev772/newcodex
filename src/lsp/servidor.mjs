// Um servidor de linguagem ligado: o processo, os documentos que ele acompanha e os erros que ele aponta.
import fs from 'node:fs';
import { isUtf8 } from 'node:buffer';
import { setTimeout as espera } from 'node:timers/promises';
import { pathToFileURL } from 'node:url';
import path from 'node:path';
import { cofre } from '../ferramentas/cofre.mjs';
import { mata } from '../ferramentas/ferramentas.mjs';
import { lanca } from '../mcp/mcp.mjs';
import { VERSAO } from '../versao.mjs';
import { Conexao, caminhoDe, chaveDe, diferenca, uriDe } from './protocolo.mjs';

const LIGAR = 60_000; // até responder ao initialize
const INDEXAR = 60_000; // até acabar de ler o projeto; depois disso, responde com o que tem
const ABERTOS = 40; // documentos que ele acompanha ao mesmo tempo
const GRANDE = 5e6; // bytes de um arquivo
const ASSENTA = 250; // ms sem outra lista de erros: vários servidores mandam primeiro os de sintaxe e depois os de tipo
const TSSERVER = 'typescript.tsserverRequest';
const GRAVIDADE = { error: 1, warning: 2 };
const MUDOU_DE_IDEIA = [-32801, -32802]; // "o conteúdo mudou enquanto eu respondia": pedir de novo resolve

const parado = (ms, sinal) => espera(ms, undefined, { signal: sinal });
const acaba = (promessa, ms) => { let t; return Promise.race([promessa, new Promise((ok) => { t = setTimeout(ok, ms); })]).finally(() => clearTimeout(t)); };

/** O texto de um arquivo como o servidor o recebe: sem a marca BOM. */
export function leArquivo(caminho) {
  const st = fs.statSync(caminho, { throwIfNoEntry: false });
  if (!st?.isFile()) return null;
  if (st.size > GRANDE) throw new Error(`${caminho} is too large for a language server`);
  const buf = fs.readFileSync(caminho);
  if (!isUtf8(buf)) throw new Error(`${caminho} is not UTF-8 text`);
  return buf.toString('utf8').replace(/^\uFEFF/, '');
}

export class Servidor {
  /** `achado` é { programa, args }; `aoCair(motivo)` avisa que ele parou sem ninguém mandar. */
  constructor({ linguagem, raiz, achado, aoCair = () => {} }) {
    Object.assign(this, { linguagem, raiz, achado, aoCair });
    this.docs = new Map(); // chave -> { caminho, uri, versao, texto, atuais, conhecidos, medindo }
    this.capacidades = {};
    this.dinamicas = new Map(); // o que ele passou a oferecer depois de ligar
    this.progresso = new Set();
    this.quieto = undefined; // alguns dizem quando acabaram de carregar; nos outros, vale o progresso
    this.uso = Date.now();
    this.esperando = 0;
    this.erros = '';
    this.settings = linguagem.settings?.(raiz) ?? {};
  }

  get vivo() { return Boolean(this.processo) && !this.conexao.morta; }

  /** Liga uma vez só; quem chega depois espera a mesma ligação. */
  liga() { return (this.pronto ??= this.#liga()); }

  async #liga() {
    const { programa, args } = this.achado;
    const p = this.processo = lanca(programa, args, { cwd: this.raiz, env: { ...process.env, ...this.linguagem.env }, stdio: ['pipe', 'pipe', 'pipe'], windowsHide: true });
    this.conexao = new Conexao({ manda: (b) => { if (p.stdin.writable) p.stdin.write(b); }, atende: (m, q) => this.#atende(m, q), ouve: (m, q) => this.#ouve(m, q) });
    p.stdin.on('error', () => {}); // ele fechou: quem conta é o "exit"
    p.stdout.on('data', (d) => { if (!this.conexao.morta) try { this.conexao.recebe(d); } catch (e) { this.#caiu(e.message); } });
    p.stderr.setEncoding('utf8').on('data', (d) => { this.erros = (this.erros + d).slice(-2000); });
    p.on('error', (e) => this.#caiu(`could not run: ${e.message}`));
    p.on('exit', (codigo, sinal) => setTimeout(() => this.#caiu(`it exited with ${codigo === null ? sinal : `code ${codigo}`}`), 50)); // o fim do stderr ainda está chegando
    const uri = pathToFileURL(this.raiz).href;
    const { capabilities } = await this.conexao.pede('initialize', {
      processId: process.pid, clientInfo: { name: 'NewCodex', version: VERSAO }, rootUri: uri, rootPath: this.raiz, workspaceFolders: [{ uri, name: path.basename(this.raiz) }],
      initializationOptions: this.linguagem.options,
      capabilities: {
        general: { positionEncodings: ['utf-16'] },
        window: { workDoneProgress: true },
        workspace: { workspaceFolders: true, configuration: true, didChangeConfiguration: {}, didChangeWatchedFiles: { dynamicRegistration: true }, symbol: {}, workspaceEdit: { documentChanges: true } },
        textDocument: {
          synchronization: { didSave: true }, hover: { contentFormat: ['plaintext', 'markdown'] }, definition: { linkSupport: true }, implementation: { linkSupport: true }, references: {},
          documentSymbol: { hierarchicalDocumentSymbolSupport: true }, rename: {}, publishDiagnostics: { versionSupport: true }, diagnostic: { dynamicRegistration: true },
        },
        experimental: { serverStatusNotification: true }, // o rust-analyzer diz quando terminou de carregar
      },
    }, { prazo: LIGAR });
    this.capacidades = capabilities ?? {};
    const colunas = this.capacidades.positionEncoding ?? 'utf-16';
    if (colunas !== 'utf-16') throw new Error(`it counts columns in ${colunas}`);
    this.conexao.avisa('initialized', {});
    if (Object.keys(this.settings).length) this.conexao.avisa('workspace/didChangeConfiguration', { settings: this.settings });
    this.ligado = Date.now();
    return this;
  }

  #caiu(motivo) {
    if (this.conexao.morta) return;
    const fim = cofre.esconde(this.erros).trim().split('\n').slice(-5).join('\n').slice(-600);
    this.conexao.morre(new Error(`the language server stopped: ${motivo}${fim && `\n${fim}`}`));
    this.motivo = motivo;
    mata(this.processo); // o que sobrou da árvore dele
    if (!this.mandado) this.aoCair(motivo);
  }

  /** `calma` dá um instante para ele gravar o que precisa; sem ela, morre já. */
  async para(motivo = 'stopped', calma = false) {
    this.mandado = true;
    if (!this.vivo) return;
    if (calma && this.ligado) {
      await this.conexao.pede('shutdown', undefined, { prazo: 2000 }).catch(() => {});
      this.conexao.avisa('exit');
      for (let i = 0; i < 20 && this.processo.exitCode === null && this.vivo; i++) await parado(50);
    }
    this.#caiu(motivo);
  }

  tem(o) { return Boolean(this.capacidades[o]); }
  /** Os que embrulham o tsserver se calam sobre um arquivo que continua sem erros; perguntando direto a ele, a resposta sempre vem. */
  get doTs() { return Boolean(this.linguagem.errosDoTs && !this.tem('diagnosticProvider') && this.capacidades.executeCommandProvider?.commands?.includes(TSSERVER)); }
  get puxa() { return this.doTs || this.tem('diagnosticProvider') || [...this.dinamicas.values()].includes('textDocument/diagnostic'); }

  // ---------- o que ele pede e avisa ----------

  #atende(metodo, p) {
    if (metodo === 'workspace/configuration') return (p?.items ?? []).map(({ section }) => (section ? section.split('.').reduce((v, k) => v?.[k], this.settings) ?? this.settings[section] ?? null : this.settings));
    if (metodo === 'workspace/workspaceFolders') return [{ uri: pathToFileURL(this.raiz).href, name: path.basename(this.raiz) }];
    if (metodo === 'client/registerCapability') { for (const r of p?.registrations ?? []) this.dinamicas.set(r.id, r.method); return null; }
    if (metodo === 'client/unregisterCapability') { for (const r of p?.unregisterations ?? []) this.dinamicas.delete(r.id); return null; }
    if (metodo === 'workspace/applyEdit') return { applied: false, failureReason: 'edits need the approval of the user' }; // ele não escreve por conta própria
    if (metodo === 'window/showDocument') return { success: false };
    if (['window/workDoneProgress/create', 'window/showMessageRequest'].includes(metodo) || metodo.endsWith('/refresh')) return null;
    throw new Error(`not supported: ${metodo}`);
  }

  #ouve(metodo, p) {
    if (metodo === 'textDocument/publishDiagnostics') return this.#publicou(p);
    if (metodo === '$/progress') return void (p.value?.kind === 'begin' ? this.progresso.add(p.token) : p.value?.kind === 'end' && this.progresso.delete(p.token));
    if (metodo === 'experimental/serverStatus') this.quieto = Boolean(p.quiescent); // rust-analyzer
    if (metodo === 'language/status') this.quieto = this.quieto || p.type === 'ServiceReady' || p.type === 'Started'; // jdtls
  }

  get ocupado() { return this.quieto === false || (this.quieto === undefined && this.progresso.size > 0); }

  /** Espera ele acabar de ler o projeto. Devolve false se o prazo passou antes. */
  async calmo(sinal, prazo = INDEXAR) {
    const ate = Date.now() + prazo;
    if (Date.now() - this.ligado < 1000) await parado(200, sinal); // o progresso começa um instante depois de ligar
    let ocupou = false;
    for (let folga = 0; folga < 3; folga++) { // três olhadas livres: entre uma fase e outra ele parece ter acabado
      if (this.conexao.morta) throw this.conexao.morta;
      if (this.ocupado) [ocupou, folga] = [true, -1];
      else if (!ocupou || this.quieto) return true;
      if (Date.now() > ate) return false;
      await parado(50, sinal);
    }
    return true;
  }

  /** Um pedido, com outra tentativa quando o servidor responde que o conteúdo mudou no meio. */
  async pede(metodo, params, { sinal, prazo } = {}) {
    this.uso = Date.now();
    this.esperando++;
    try {
      for (let n = 1; ; n++) {
        try { return await this.conexao.pede(metodo, params, { sinal, prazo }); } catch (e) {
          if (!MUDOU_DE_IDEIA.includes(e.code) || n === 5) throw e;
          await parado(100 * n, sinal);
        }
      }
    } finally { this.esperando--; this.uso = Date.now(); }
  }

  // ---------- documentos ----------

  /** Deixa o documento igual ao disco, abrindo se preciso. Devolve null se o arquivo não existe mais. */
  poeEmDia(caminho) {
    const chave = chaveDe(caminho);
    let doc = this.docs.get(chave);
    const texto = leArquivo(caminho);
    if (texto === null) { if (doc) this.#fechaDoc(chave, doc); return null; }
    if (!doc) {
      doc = { caminho: path.resolve(caminho), uri: uriDe(path.resolve(caminho)), versao: 1, texto };
      this.docs.set(chave, doc);
      const linguagem = this.linguagem.linguagens[path.extname(caminho).toLowerCase()] ?? this.linguagem.id;
      this.conexao.avisa('textDocument/didOpen', { textDocument: { uri: doc.uri, languageId: linguagem, version: 1, text: texto } });
      for (const [c, d] of this.docs) { if (this.docs.size <= ABERTOS) break; if (d !== doc && !d.medindo) this.#fechaDoc(c, d); }
      return doc;
    }
    this.docs.delete(chave); // o usado agora é o último a ser fechado
    this.docs.set(chave, doc);
    if (doc.texto === texto) return doc;
    this.#manda(doc, texto);
    this.conexao.avisa('textDocument/didSave', { textDocument: { uri: doc.uri }, text: texto }); // já está no disco
    return doc;
  }

  #manda(doc, texto = doc.texto) {
    const sinc = this.capacidades.textDocumentSync;
    const mudanca = (sinc?.change ?? sinc) === 2 ? diferenca(doc.texto, texto) : { text: texto };
    clearTimeout(doc.assenta); // a lista que estava chegando era do texto de antes
    Object.assign(doc, { texto, versao: doc.versao + 1, atuais: undefined, medindo: undefined });
    this.conexao.avisa('textDocument/didChange', { textDocument: { uri: doc.uri, version: doc.versao }, contentChanges: [mudanca] });
  }

  #fechaDoc(chave, doc) {
    this.docs.delete(chave);
    doc.chegou?.();
    this.conexao.avisa('textDocument/didClose', { textDocument: { uri: doc.uri } });
  }

  /** O disco pode ter mudado por um comando, outro agente ou o seu editor: o que está aberto acompanha. Menos o que ainda conta os erros de antes. */
  emDia() { for (const d of [...this.docs.values()].filter((x) => !x.base)) try { this.poeEmDia(d.caminho); } catch { this.#fechaDoc(chaveDe(d.caminho), d); } }

  solta(doc) { this.#fechaDoc(chaveDe(doc.caminho), doc); }

  /** Depois de um /undo, os erros conhecidos falam de um código que não existe mais. */
  esquece() { for (const [c, d] of [...this.docs]) this.#fechaDoc(c, d); }

  /** `mudancas` é [{ caminho, tipo }], com tipo 1 criado, 2 mudado e 3 apagado. */
  avisaDisco(mudancas) {
    if (!mudancas.length) return;
    this.conexao.avisa('workspace/didChangeWatchedFiles', { changes: mudancas.map((m) => ({ uri: uriDe(m.caminho), type: m.tipo })) });
  }

  // ---------- erros ----------

  #publicou({ uri, version, diagnostics }) {
    const caminho = caminhoDe(uri);
    const doc = caminho && this.docs.get(chaveDe(caminho));
    if (!doc || (version !== undefined && version !== null && version !== doc.versao)) return; // de um texto que já mudou
    doc.atuais = diagnostics ?? [];
    clearTimeout(doc.assenta);
    doc.assenta = setTimeout(() => doc.chegou?.(), ASSENTA);
    doc.assenta.unref();
  }

  /**
   * O que o servidor aponta no texto de agora, ou undefined se ele não responder no prazo. A conta segue depois do prazo, e quem perguntar
   * de novo pelo mesmo texto a encontra pronta.
   */
  mede(doc, prazo) { return acaba(doc.medindo ??= this.#mede(doc), prazo); }

  /**
   * A lista de agora, para quem perguntou por ela. O servidor que publica sozinho nem sempre refaz a conta quando outro arquivo muda:
   * mandar o mesmo texto de novo o obriga. Se ele se cala, é porque nada mudou, e vale a que havia.
   */
  async consulta(doc) {
    const antiga = doc.atuais;
    if (this.puxa || !antiga) return this.mede(doc, this.puxa ? 30_000 : 8000);
    const medido = doc.medido === doc.versao;
    this.#manda(doc);
    if (medido) doc.medido = doc.versao;
    const { versao } = doc;
    const nova = await this.mede(doc, 2000);
    if (!nova && doc.versao === versao) Object.assign(doc, { atuais: antiga, medindo: undefined });
    return nova ?? antiga;
  }

  async #mede(doc) {
    const { versao } = doc;
    try {
      if (this.doTs) {
        const lista = (await Promise.all(['syntacticDiagnosticsSync', 'semanticDiagnosticsSync'].map((c) => this.pede('workspace/executeCommand', { command: TSSERVER, arguments: [c, { file: doc.caminho, includeLinePosition: true }] })))).flatMap((r) => { if (!Array.isArray(r?.body)) throw new Error('no answer'); return r.body; });
        const onde = (l) => ({ line: (l?.line ?? 1) - 1, character: (l?.offset ?? 1) - 1 });
        if (doc.versao !== versao) return undefined;
        return (doc.atuais = lista.map((d) => ({ message: d.message ?? d.text, code: d.code, severity: GRAVIDADE[d.category] ?? 3, range: { start: onde(d.startLocation), end: onde(d.endLocation) } })));
      }
      if (this.puxa) {
        const r = await this.pede('textDocument/diagnostic', { textDocument: { uri: doc.uri } });
        if (doc.versao !== versao) return undefined;
        return (doc.atuais = r?.items ?? []);
      }
      if (!doc.atuais) {
        // Um por documento: quem espera a versão antiga desiste quando ela muda, porque a lista dela não vem mais.
        doc.chegou?.();
        await new Promise((ok) => { doc.chegou = ok; const t = setTimeout(ok, 30_000); t.unref(); });
      }
      return doc.versao === versao ? doc.atuais : undefined;
    } catch { return undefined; } finally { if (doc.versao === versao) doc.medindo = undefined; }
  }
}
