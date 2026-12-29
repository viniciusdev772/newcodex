// Os servidores de linguagem de uma conversa: qual usar em cada arquivo, ligar só quando pedirem, dividir com o time, acompanhar o disco,
// dizer os erros novos de uma edição e parar todos no fim. Quem decide se um deles pode ligar é #faz, em agente.mjs, como num comando.
import { execFile } from 'node:child_process';
import fs from 'node:fs';
import path from 'node:path';
import { cofre } from '../ferramentas/cofre.mjs';
import { contemPastaPessoal } from '../ferramentas/fotos.mjs';
import { limpa, listaArquivos } from '../ferramentas/ferramentas.mjs';
import { pastas } from '../ferramentas/pastas.mjs';
import { tr } from '../idioma.mjs';
import { chaveDe, linhaEm, linhasDe } from './protocolo.mjs';
import { linguagemDe, linguagensDoProjeto, procuraServidor, raizDe, tabela } from './servidores.mjs';
import { Servidor } from './servidor.mjs';

const WINDOWS = process.platform === 'win32';
const OCIOSO = 10 * 60_000;
const JUNTOS = 4; // servidores ligados ao mesmo tempo
const QUEDAS = 3; // vezes que ele pode cair numa conversa
const MEMORIA = 4096; // MB de um servidor com os processos dele
const ESPERA = 1500; // ms que uma edição espera pelos erros
const PRESSA = 100; // idem, com um servidor que já não respondeu a tempo duas vezes seguidas
const CONFERE = 20; // arquivos por edição
const OUTROS = 10; // arquivos já editados que são olhados de novo
const MOSTRA = 5; // erros novos que o modelo lê de uma vez

const resta = (ate) => Math.max(0, ate - Date.now());
const doErro = (d) => `${d.code ?? ''}\0${d.message}`;
export const ehErro = (d) => (d.severity ?? 1) === 1;
export const relativo = (p, base = process.cwd()) => { const r = path.relative(base, p); return (r === '..' || r.startsWith(`..${path.sep}`) || path.isAbsolute(r) ? p : r).replaceAll('\\', '/'); };
/** O segredo sai antes do corte: pela metade, ele não seria reconhecido depois. */
export const umaLinha = (s, n) => { const t = limpa(cofre.esconde(String(s ?? ''))).replace(/\s+/g, ' ').trim(); return t.length > n ? `${t.slice(0, n)}…` : t; };
export const mostraErro = (caminho, d) => `${relativo(caminho)}:${d.range.start.line + 1}:${d.range.start.character + 1} ${umaLinha(d.message, 220)}${d.code !== undefined ? ` (${umaLinha(d.code, 40)})` : ''}`;

/**
 * O que há em `agora` e não havia em `antes`. Compara a mensagem, não a linha: uma edição empurra as linhas de todo erro que vem depois.
 * Se há mais iguais do que antes, os novos são os que estão num texto de linha que ainda não tinha aquele erro.
 */
export function errosNovos(antes, agora) {
  const novos = [];
  for (const [chave, lista] of Object.entries(Object.groupBy(agora, (d) => d.chave))) {
    const velhos = antes.filter((d) => d.chave === chave);
    const sobra = lista.length - velhos.length;
    if (sobra <= 0) continue;
    const conhecidas = velhos.map((d) => d.linha);
    const ordem = [[], []];
    for (const d of lista) { const i = conhecidas.indexOf(d.linha); if (i >= 0) { conhecidas.splice(i, 1); ordem[1].push(d); } else ordem[0].push(d); }
    novos.push(...ordem.flat().slice(0, sobra));
  }
  return novos;
}

/** Memória, em MB, de um processo com os filhos. null se não der para saber. */
export function memoriaDe(pid) {
  const comando = WINDOWS ? ['powershell', ['-NoProfile', '-NonInteractive', '-Command', 'Get-CimInstance Win32_Process | ForEach-Object { "$($_.ProcessId) $($_.ParentProcessId) $([math]::Round($_.WorkingSetSize / 1KB))" }']] : ['ps', ['-eo', 'pid=,ppid=,rss=']];
  return new Promise((ok) => execFile(...comando, { windowsHide: true, timeout: 20_000, maxBuffer: 10e6 }, (e, saida) => {
    if (e) return ok(null);
    const todos = saida.trim().split('\n').map((l) => l.trim().split(/\s+/).map(Number));
    const dele = new Set([pid]);
    for (let tinha = 0; tinha !== dele.size;) { tinha = dele.size; for (const [p, pai] of todos) if (dele.has(pai)) dele.add(p); }
    return ok(todos.reduce((s, [p, , kb]) => (dele.has(p) ? s + kb : s), 0) / 1024);
  }));
}

export class Lsp {
  #achados = new Map(); // linguagem e raiz -> onde está o servidor; só o que foi achado, porque a pessoa pode instalar um no meio
  #foto = null; // arquivo -> "tamanho:hora", para dizer aos servidores o que mudou no disco
  #deQuem = new WeakMap(); // conversa -> { pendentes, editados }

  /** `config` é o "lsp" da configuração, o mesmo objeto que a tela muda. */
  constructor(config = {}, { ocioso = OCIOSO, aviso = () => {} } = {}) {
    Object.assign(this, { config, ocioso, aviso });
    this.servidores = new Map(); // linguagem e raiz -> Servidor
    this.quedas = new Map(); // idem -> { n, motivo }
    this.aprovados = new Set(); // idem: a pessoa já deixou ligar nesta conversa
  }

  get tabela() { return tabela(this.config, (this.defeitos = [])); }
  get vivos() { return [...this.servidores.values()].filter((s) => s.vivo); }
  get avisaErros() { return this.config.errors !== false; }

  /** Vale oferecer a ferramenta aqui? Só se há servidor para uma linguagem do projeto. Olha pastas e o PATH; não liga nada. */
  serve() {
    if (this.config.enabled === false || contemPastaPessoal(process.cwd())) return false;
    return linguagensDoProjeto(this.tabela).some(({ linguagem: l }) => !l.desligado && this.#emAlguma(l));
  }
  #emAlguma(linguagem) { for (const r of [process.cwd(), ...pastas().map((p) => p.pasta)]) { const achado = this.#procura(linguagem, r); if (achado) return achado; } return null; }

  #procura(linguagem, raiz) {
    const chave = `${linguagem.id}\0${raiz}`;
    const tinha = this.#achados.get(chave);
    if (tinha && fs.existsSync(tinha.programa)) return tinha;
    const achado = procuraServidor(linguagem, raiz);
    if (achado) this.#achados.set(chave, achado);
    return achado;
  }

  /** { linguagem, raiz, chave, achado } para um arquivo, ou null se a linguagem dele não está na tabela. */
  #para(caminho) {
    const linguagem = linguagemDe(this.tabela, caminho);
    if (!linguagem) return null;
    const raiz = raizDe(caminho, linguagem.marcas);
    return { linguagem, raiz, chave: `${linguagem.id}\0${raiz}`, achado: this.#procura(linguagem, raiz) };
  }

  /** O servidor já ligado deste arquivo, sem ligar nenhum. */
  rodando(caminho) {
    if (!this.servidores.size) return null;
    const linguagem = linguagemDe(this.tabela, caminho);
    const s = linguagem && this.servidores.get(`${linguagem.id}\0${raizDe(caminho, linguagem.marcas)}`);
    return s?.vivo && s.ligado ? s : null;
  }

  /** O que a pessoa lê antes de um servidor ligar pela primeira vez na conversa. null: não há o que perguntar. */
  liga(caminho) {
    const x = this.#para(caminho);
    if (!x?.achado || this.aprovados.has(x.chave)) return null;
    const { programa, args, doProjeto } = x.achado;
    return [tr`Liga o servidor de linguagem de ${x.linguagem.nome}, que pode rodar código deste projeto, como um comando:`, `$ ${[programa, ...args].map((a) => (a.includes(' ') ? `"${a}"` : a)).join(' ')}`,
      ...(doProjeto ? [tr`O programa veio com o projeto, não com a sua máquina.`] : [])].join('\n');
  }

  /** O servidor de um arquivo, ligando se preciso. Só chame com a permissão já dada. */
  async pega(caminho) {
    const x = this.#para(caminho);
    if (!x) throw new Error(`no language server is known for ${path.extname(caminho) || path.basename(caminho)} files. Use search instead.`);
    if (!x.achado) throw new Error(`no language server for ${x.linguagem.nome} is installed on this machine. Use search instead; do not install one unless the user asks (they can see how with /lsp).`);
    this.aprovados.add(x.chave);
    let s = this.servidores.get(x.chave);
    if (!s || (s.conexao?.morta ?? s.falhou)) {
      const q = this.quedas.get(x.chave);
      if (q?.n >= QUEDAS || q?.fica) throw new Error(`the ${x.linguagem.nome} language server is off in this conversation: ${q.motivo}. Use search instead.`);
      const ligados = [...this.servidores.entries()].filter(([, v]) => v.vivo).sort((a, b) => a[1].uso - b[1].uso);
      if (ligados.length >= JUNTOS) { const velho = ligados.find(([, v]) => !v.esperando) ?? ligados[0]; velho[1].para('stopped to make room for another'); this.servidores.delete(velho[0]); }
      s = new Servidor({ ...x, aoCair: (motivo) => this.#caiu(x, motivo) });
      this.servidores.set(x.chave, s);
      s.liga().catch((e) => { s.falhou = e; if (!s.mandado) { if (!s.motivo) this.#caiu(x, e.message); s.para(); } });
      this.#vigia();
    }
    try { await s.liga(); } catch (e) { throw new Error(`the ${x.linguagem.nome} language server did not start: ${e.message}. Use search instead.`); }
    s.uso = Date.now();
    this.#foto ??= await this.#fotografa();
    return s;
  }

  #caiu({ chave, linguagem }, motivo) {
    const q = this.quedas.get(chave) ?? { n: 0 };
    this.quedas.set(chave, { ...q, n: q.n + 1, motivo: umaLinha(motivo, 300) });
    if (q.n + 1 === QUEDAS) this.aviso(tr`o servidor de linguagem de ${linguagem.nome} caiu ${QUEDAS} vezes e não ligo mais nesta conversa. /lsp mostra e religa`);
  }

  // ---------- tempo e memória ----------

  /** Só existe enquanto há servidor ligado: para o que ninguém usa e o que passou da memória. */
  #vigia() {
    if (this.relogio) return;
    this.relogio = setInterval(() => this.confereUso(), Math.min(60_000, this.ocioso));
    this.relogio.unref();
  }

  async confereUso(memoria = memoriaDe) {
    if (!this.vivos.length) { clearInterval(this.relogio); this.relogio = undefined; return; }
    const maximo = this.config.memory > 0 ? this.config.memory : MEMORIA;
    for (const [chave, s] of [...this.servidores]) {
      if (!s.vivo) continue;
      if (!s.esperando && Date.now() - s.uso >= this.ocioso) { this.servidores.delete(chave); await s.para('idle', true); continue; } // volta sozinho no próximo uso
      const mb = await memoria(s.processo.pid);
      s.memoria = mb;
      if (mb === null || mb <= maximo || !s.vivo) continue;
      this.quedas.set(chave, { n: QUEDAS, fica: true, motivo: `it used ${Math.round(mb)} MB of memory, over the limit of ${maximo} MB` });
      s.para('over the memory limit');
      this.aviso(tr`parei o servidor de linguagem de ${s.linguagem.nome}: passou de ${maximo} MB de memória. /lsp religa; "memory" em "lsp" na configuração muda o limite`);
    }
  }

  /** Só na mão da pessoa, em /lsp: para, esquece as quedas e deixa ligar de novo no próximo uso. */
  async religa(chave) {
    for (const [k, s] of [...this.servidores]) if (!chave || k === chave) { this.servidores.delete(k); await s.para('restarted by the user', true); }
    if (chave) this.quedas.delete(chave); else this.quedas.clear();
    this.#achados.clear();
  }

  /** Na saída do programa não dá para esperar: morrem já. */
  fecha() {
    clearInterval(this.relogio);
    this.relogio = undefined;
    for (const s of this.servidores.values()) s.para('the conversation ended');
    this.servidores.clear();
    this.aprovados.clear();
  }

  // ---------- disco ----------

  /** Algo que não é uma edição nossa pode ter mexido nos arquivos: um comando, um MCP. */
  mexeram() { this.sujo = true; }

  /** Um /undo ou outra volta no tempo: os documentos são abertos de novo, com os erros que têm agora. */
  esquece() { for (const s of this.vivos) s.esquece(); this.sujo = true; this.#deQuem = new WeakMap(); }

  async #fotografa() {
    const foto = new Map();
    if (contemPastaPessoal(process.cwd())) return foto;
    const lista = this.tabela;
    const marcas = new Set(lista.flatMap((l) => l.marcas));
    const todos = (await listaArquivos().catch(() => [])).filter((f) => marcas.has(path.basename(f)) || linguagemDe(lista, f));
    for (let i = 0; i < todos.length; i += 256) {
      await Promise.all(todos.slice(i, i + 256).map(async (f) => {
        const st = await fs.promises.stat(f).catch(() => null);
        if (st) foto.set(chaveDe(f), { caminho: path.resolve(f), vale: `${st.size}:${st.mtimeMs}` });
      }));
    }
    return foto;
  }

  /** Conta aos servidores o que mudou no disco desde a última vez. ponytail: o que o .gitignore esconde (um npm install) não aparece; /lsp religa. */
  async acompanha() {
    if (!this.vivos.length) return;
    this.sujo = false;
    this.olhando ??= this.#fotografa().finally(() => { this.olhando = undefined; });
    const [antes, agora] = [this.#foto ?? new Map(), await this.olhando];
    this.#foto = agora;
    const mudancas = [];
    if (antes !== agora) {
      for (const [k, f] of agora) if (antes.get(k)?.vale !== f.vale) mudancas.push({ caminho: f.caminho, tipo: antes.has(k) ? 2 : 1 });
      for (const [k, f] of antes) if (!agora.has(k)) mudancas.push({ caminho: f.caminho, tipo: 3 });
    }
    for (const s of this.vivos) if (s.ligado) { s.avisaDisco(mudancas); s.emDia(); }
  }

  // ---------- erros novos de uma edição ----------

  #de(quem) { let x = this.#deQuem.get(quem); if (!x) this.#deQuem.set(quem, x = { pendentes: new Map(), editados: new Map() }); return x; }

  /**
   * Antes de uma edição: abre cada arquivo como ele está, para saber que erros já eram dele. Não espera pela resposta e não liga nenhum
   * servidor; sem servidor ligado, não faz nada.
   */
  antes(quem, caminhos) {
    if (!this.servidores.size || !this.avisaErros) return;
    for (const caminho of caminhos.slice(0, CONFERE)) {
      try {
        const s = this.rodando(caminho);
        const { pendentes } = this.#de(quem);
        if (!s || pendentes.has(chaveDe(caminho))) continue; // já tem uma edição sem conferir: a comparação é com o que havia antes dela
        const doc = s.poeEmDia(caminho);
        if (!doc) { pendentes.set(chaveDe(caminho), { caminho, novo: true }); continue; }
        const { versao } = doc;
        if (doc.conhecidos && doc.medido === versao) continue;
        doc.conhecidos = undefined; // ninguém mediu, ou outra coisa que não uma edição mudou o arquivo
        doc.base = s.mede(doc, 20_000).then((lista) => {
          if (lista && doc.versao === versao) Object.assign(doc, { conhecidos: this.#marca(doc, lista), medido: versao });
          doc.base = undefined;
        });
      } catch { /* ilegível para um servidor: esta edição fica sem conferência */ }
    }
  }

  /** Depois de uma edição que deu certo. O resultado sai em novos(), uma vez por passo do modelo. */
  mudou(quem, caminhos) {
    if (!this.servidores.size) return;
    const { pendentes } = this.#de(quem);
    const sumiu = caminhos.some((p) => !fs.existsSync(p)); // foi movido: o que há no nome novo não nasceu agora
    for (const caminho of caminhos) {
      const s = this.rodando(caminho);
      if (!s) continue;
      const chave = chaveDe(caminho);
      const st = fs.statSync(caminho, { throwIfNoEntry: false });
      if (st?.isDirectory()) { this.sujo = true; continue; }
      const tipo = !st ? 3 : this.#foto?.has(chave) ? 2 : 1;
      s.avisaDisco([{ caminho: path.resolve(caminho), tipo }]);
      if (st) this.#foto?.set(chave, { caminho: path.resolve(caminho), vale: `${st.size}:${st.mtimeMs}` }); else this.#foto?.delete(chave);
      if (this.avisaErros && st && (pendentes.has(chave) || pendentes.size < CONFERE)) pendentes.set(chave, { caminho, novo: Boolean(pendentes.get(chave)?.novo) && !sumiu, nasceu: tipo === 1 || Boolean(pendentes.get(chave)?.nasceu) });
      if (!st) pendentes.delete(chave);
    }
  }

  #marca(doc, lista) {
    const inicios = linhasDe(doc.texto);
    return lista.filter(ehErro).map((d) => ({ ...d, chave: doErro(d), linha: linhaEm(doc.texto, inicios, d.range.start.line).trim() }));
  }

  /**
   * Os erros que apareceram com as edições deste passo, para ir junto do resultado da última. Uma vez por passo, e não por edição: quando o
   * modelo muda três arquivos de uma vez, o estado no meio não interessa. Cada erro é dito uma vez. Servidor lento: silêncio, e o que ficou
   * sem conferir é olhado de novo no próximo passo.
   */
  async novos(quem, sinal) {
    const { pendentes, editados } = this.#deQuem.get(quem) ?? {};
    if (!pendentes?.size || !this.avisaErros) { pendentes?.clear(); return ''; }
    const lento = (this.demoras ?? 0) >= 2;
    const ate = Date.now() + (lento ? PRESSA : ESPERA);
    const fim = new AbortController();
    const desiste = new Promise((ok) => { if (sinal?.aborted) ok(''); sinal?.addEventListener('abort', () => ok(''), { signal: fim.signal }); });
    try { return await Promise.race([this.#confere({ pendentes, editados, ate }), desiste]); } catch { return ''; } finally { fim.abort(); }
  }

  async #confere({ pendentes, editados, ate }) {
    if (this.sujo) await Promise.race([this.acompanha(), new Promise((ok) => { setTimeout(ok, resta(ate)); })]);
    const olhar = [];
    let demorou = false;
    await Promise.all([...pendentes].map(async ([chave, { caminho, novo, nasceu }]) => {
      const s = this.rodando(caminho);
      if (!s) return void pendentes.delete(chave);
      const antigo = s.docs.get(chave);
      if (antigo?.base) await Promise.race([antigo.base, new Promise((ok) => { setTimeout(ok, resta(ate)); })]);
      if (antigo?.base) { demorou = true; return; } // ainda conta os erros de antes: mandar o texto novo agora perderia a comparação
      let doc;
      try { doc = s.poeEmDia(caminho); } catch { /* deixou de ser texto */ }
      if (!doc) return void pendentes.delete(chave);
      if (novo) doc.conhecidos ??= [];
      olhar.push({ s, doc, chave, pendente: true, nasceu });
    }));
    for (const s of new Set(olhar.map((x) => x.s))) s.emDia(); // um documento velho aberto nele inventaria erros
    const achados = [];
    const olha = async ({ s, doc, chave, pendente, nasceu }) => {
      const lista = await s.mede(doc, resta(ate));
      if (!lista) { demorou ||= Boolean(pendente); return; }
      const agora = this.#marca(doc, lista);
      if (doc.conhecidos && (pendente || doc.medido === doc.versao)) achados.push(...errosNovos(doc.conhecidos, agora).map((d) => ({ doc, d })));
      Object.assign(doc, { conhecidos: agora, medido: doc.versao });
      if (pendente) { pendentes.delete(chave); editados.delete(chave); editados.set(chave, doc.caminho); }
      if (nasceu && s.doTs) s.solta(doc); // enquanto um arquivo novo está aberto, o tsserver não o liga a quem já o importava, e o erro de lá ficaria para sempre
    };
    await Promise.all(olhar.map(olha));
    const outros = [];
    for (const [chave, caminho] of [...editados].slice(-OUTROS)) { // a edição de um arquivo pode quebrar outro que ele já tinha mexido
      const s = !olhar.some((x) => x.chave === chave) && this.rodando(caminho);
      const doc = s && s.docs.get(chave);
      if (doc?.conhecidos) outros.push({ s, doc, chave });
    }
    await Promise.all(outros.map(olha));
    this.demoras = demorou ? (this.demoras ?? 0) + 1 : 0;
    if (!achados.length) return '';
    achados.sort((a, b) => (a.doc.caminho < b.doc.caminho ? -1 : a.doc.caminho > b.doc.caminho ? 1 : a.d.range.start.line - b.d.range.start.line));
    return `[language server] ${achados.length === 1 ? '1 new error' : `${achados.length} new errors`} in the files you edited, compared with before. This is the state right now; a change that is not finished yet can cause it:\n${achados.slice(0, MOSTRA).map(({ doc, d }) => mostraErro(doc.caminho, d)).join('\n')}${achados.length > MOSTRA ? `\n[${achados.length - MOSTRA} more]` : ''}`;
  }

  editadosDe(quem) { const x = this.#deQuem.get(quem); return x ? [...new Set([...x.editados.values(), ...[...x.pendentes.values()].map((p) => p.caminho)])] : []; }

  // ---------- /lsp ----------

  /** Uma linha por linguagem do projeto: { nome, chave, estado, detalhe, instala, arquivos, comando }. */
  lista() {
    const raizDaqui = process.cwd();
    return linguagensDoProjeto(this.tabela).map(({ linguagem, arquivos }) => {
      const suas = [...this.servidores].filter(([k]) => k.startsWith(`${linguagem.id}\0`));
      const [chave, s] = suas.find(([, v]) => v.vivo) ?? [`${linguagem.id}\0${raizDaqui}`];
      const queda = [...this.quedas].find(([k]) => k.startsWith(`${linguagem.id}\0`));
      const achado = s?.achado ?? (linguagem.desligado ? null : this.#emAlguma(linguagem));
      const estado = linguagem.desligado ? 'desligado' : s?.vivo ? (s.ligado ? 'rodando' : 'ligando') : queda && (queda[1].n >= QUEDAS || queda[1].fica) ? 'caiu' : achado ? 'pronto' : 'falta';
      return { nome: linguagem.nome, id: linguagem.id, chave: s ? chave : queda?.[0] ?? chave, estado, motivo: queda?.[1].motivo, memoria: s?.memoria, instala: linguagem.instala, arquivos, comando: achado && [achado.programa, ...achado.args].join(' ') };
    });
  }
}
