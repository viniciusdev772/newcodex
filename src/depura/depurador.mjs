// O depurador do agente: roda um comando, anota o que passa por linhas escolhidas ou para nelas, e conta ao modelo o que viu.
// Desenho a partir do Debug2Fix (Microsoft, arXiv 2602.18571): lá, dar ao agente as peças soltas de um depurador não ajudou (GPT-5 +1%, Sonnet
// -15%), e 36% das falhas foram a sessão que nem ligou. Por isso aqui há uma chamada que faz tudo, sobre o mesmo comando que o agente já
// usaria no shell: o depurador entra por variável de ambiente nos processos de Node e Python que esse comando abrir. Nada é cobrado do modelo.
import fs from 'node:fs';
import net from 'node:net';
import os from 'node:os';
import path from 'node:path';
import { cofre } from '../ferramentas/cofre.mjs';
import { dentro, limpa, mata, perigoso, resume, shell } from '../ferramentas/ferramentas.mjs';
import { tr } from '../idioma.mjs';
import { lanca } from '../mcp/mcp.mjs';
import { escolhe, palavras } from './adaptadores.mjs';
import { AlvoDap } from './dap.mjs';
import { mostra } from './mostra.mjs';
import { AlvoNode, chaveDe, real, sintaxe } from './no.mjs';

const AQUI = import.meta.dirname;
const [PRIMEIRAS, ULTIMAS] = [20, 5]; // passagens mostradas de cada ponto
const FALA = 4000; // da saída do programa, numa parada
const TETO = 12_000; // do resto do relatório
const DE_JS = new Set(['.js', '.mjs', '.cjs', '.jsx', '.ts', '.mts', '.cts', '.tsx', '.vue', '.svelte']);
const DE_FORA = new Set(['node_modules', 'site-packages', '.venv', 'venv', '.tox', '.nox']);
const SEM_ARQUIVO = new Set(['[eval]', '[eval1]', '<string>', '<stdin>']); // o código que veio na linha de comando
const DO_NODE = ['Debugger attached.', 'Waiting for the debugger to disconnect...']; // o Node escreve isto no stderr do programa
const semNode = (t) => (DO_NODE.some((l) => t.includes(l)) ? t.split('\n').filter((l) => !DO_NODE.includes(l.replace(/\r$/, ''))).join('\n') : t);

export class Depuracao {
  #vistos = new Set(); // anúncios de processos já atendidos
  #lidos = new Map(); // diário -> bytes lidos
  #projeto = new Map();
  #fila = []; // paradas esperando a vez: outro processo, outra thread
  #novo = Promise.withResolvers();
  #dito = 0; // da saída, o que o modelo já leu

  constructor({ command, modo = 'uncaught', cwd = process.cwd() }) {
    Object.assign(this, { command, modo, cwd, raiz: real(cwd), pontos: [], alvos: new Set(), ligados: 0, parada: null, fim: null, avisos: [], proximo: 1 });
    this.passagens = new Map();
    this.tela = {};
  }

  // ---------- o que os alvos usam ----------

  projeto(arquivo) {
    if (SEM_ARQUIVO.has(arquivo)) return true;
    let r = this.#projeto.get(arquivo);
    if (r === undefined) {
      const [alvo, rel] = path.isAbsolute(arquivo) ? [real(arquivo), path.relative(this.raiz, real(arquivo))] : ['', '..'];
      const daqui = rel !== '..' && !rel.startsWith(`..${path.sep}`) && !path.isAbsolute(rel);
      this.#projeto.set(arquivo, r = Boolean(alvo) && (daqui || dentro(alvo)) && !(daqui ? rel : alvo).split(path.sep).some((p) => DE_FORA.has(p)));
    }
    return r;
  }

  mesmo(a, b) { return chaveDe(real(a)) === chaveDe(real(b)); }
  ligou(alvo) {
    if (this.fim) alvo.morre(); // chegou depois do fim
    if (alvo.morto) return;
    this.alvos.add(alvo);
    this.ligados++;
  }
  parou(alvo, parada) { this.#fila.push({ alvo, ...parada }); this.#avanca(); }
  acabou(alvo) {
    if (this.fim) return;
    this.alvos.delete(alvo);
    this.#fila = this.#fila.filter((p) => p.alvo !== alvo);
    if (this.parada?.alvo === alvo) { this.parada = null; this.#avanca(); }
    if (this.adaptador) setTimeout(() => this.#termina(this.codigo === undefined ? 'ended' : `exit code ${this.codigo}`), 150); // o código de saída pode vir logo depois
  }
  disse(texto) { this.saida = ((this.saida ?? '') + texto).slice(-2e6); this.tela.ui?.saida?.(this.tela.chamada, cofre.esconde(texto)); }
  saiu(codigo) { if (codigo !== undefined) this.codigo = codigo; }

  #avanca() {
    if (!this.parada && this.#fila.length) this.parada = this.#fila.shift();
    this.#novo.resolve();
    this.#novo = Promise.withResolvers();
  }

  #termina(como) {
    if (this.fim) return;
    this.fim = como;
    clearInterval(this.relogio);
    this.#leDiarios();
    this.#fila = [];
    this.parada = null;
    this.#dispensa();
    for (const a of [...this.alvos]) a.morre();
    this.#limpa();
    this.#avanca();
  }

  #limpa() { if (this.pasta) try { fs.rmSync(this.pasta, { recursive: true, force: true, maxRetries: 3, retryDelay: 50 }); } catch { /* um processo ainda a segura: fica na pasta temporária do sistema */ } }

  /** Cada passagem por um ponto. `fonte` é o processo que contou; sem ela, conta aqui. */
  anotou({ id, n, q, v, falhou }, fonte) {
    let r = this.passagens.get(id);
    if (!r) this.passagens.set(id, r = { por: new Map(), falhas: new Set(), desde: 0, primeiras: [], ultimas: [] });
    if (falhou) { r.falhas.add(falhou); return; }
    r.por.set(fonte, n ?? (r.por.get(fonte) ?? 0) + 1);
    r.desde++;
    if (!v) return;
    if (r.primeiras.length < PRIMEIRAS) r.primeiras.push({ q, v, ordem: this.ordem = (this.ordem ?? 0) + 1 });
    else { r.ultimas.push({ q, v, ordem: this.ordem = (this.ordem ?? 0) + 1 }); if (r.ultimas.length > ULTIMAS) r.ultimas.shift(); }
  }

  #leDiarios() {
    if (!this.pasta) return;
    let nomes;
    try { nomes = fs.readdirSync(this.pasta).filter((f) => f.endsWith('.jsonl')); } catch { return; }
    for (const f of nomes) {
      const texto = fs.readFileSync(path.join(this.pasta, f)); // pequeno: cada ponto escreve no máximo 20 mil linhas
      const de = this.#lidos.get(f) ?? 0;
      const ate = texto.lastIndexOf(10) + 1;
      this.#lidos.set(f, Math.max(de, ate));
      for (const l of texto.toString('utf8', de, ate).split('\n')) if (l) try { this.anotou(JSON.parse(l), f); } catch { /* cortada por um kill */ }
    }
  }

  // ---------- pontos ----------

  /** Confere e guarda os pontos pedidos, no lugar dos que havia. */
  define(pedidos) {
    this.pontos = pedidos.map((b) => {
      const arquivo = path.resolve(this.cwd, b.file);
      if (!fs.statSync(arquivo, { throwIfNoEntry: false })?.isFile()) throw new Error(`breakpoint file not found: ${b.file}`);
      const total = fs.readFileSync(arquivo, 'utf8').split(/\r\n|[\r\n]/).length;
      if (b.line < 1 || b.line > total) throw new Error(`${b.file} has ${total} lines, not ${b.line}`);
      if (DE_JS.has(path.extname(arquivo).toLowerCase())) for (const e of [b.condition, ...(b.log ?? [])].filter(Boolean)) { const ruim = sintaxe(e); if (ruim) throw new Error(`${ruim} in the expression: ${e}`); }
      return { id: this.proximo++, arquivo, linha: b.line, condicao: b.condition || null, valores: b.log ?? null, para: !b.log };
    });
    if (this.pasta) fs.writeFileSync(path.join(this.pasta, 'pontos.json'), JSON.stringify(this.pontos.map((p) => path.basename(p.arquivo).toLowerCase())));
  }

  async troca(pedidos) {
    this.#leDiarios();
    this.define(pedidos);
    await Promise.all([...this.alvos].map((a) => a.poe()));
  }

  // ---------- começar ----------

  async comeca(pedidos, { config, adaptador } = {}) {
    this.define(pedidos);
    this.adaptador = adaptador ?? escolhe(this.pontos.map((p) => p.arquivo), config);
    if (this.adaptador) return this.#comAdaptador();
    this.pasta = fs.mkdtempSync(path.join(os.tmpdir(), 'newcodex-debug-'));
    for (const f of fs.readdirSync(path.join(AQUI, 'py')).filter((n) => n.endsWith('.py'))) fs.copyFileSync(path.join(AQUI, 'py', f), path.join(this.pasta, f));
    fs.writeFileSync(path.join(this.pasta, 'pontos.json'), JSON.stringify(this.pontos.map((p) => path.basename(p.arquivo).toLowerCase())));
    const env = {
      NEWCODEX_DEBUG_DIR: this.pasta,
      NODE_OPTIONS: [process.env.NODE_OPTIONS, `--require "${path.join(AQUI, 'liga.cjs').replaceAll('\\', '/')}"`, '--inspect-publish-uid=http'].filter(Boolean).join(' '),
      PYTHONPATH: [this.pasta, process.env.PYTHONPATH].filter(Boolean).join(path.delimiter),
      ...(config?.python && { NEWCODEX_DEBUG_PYTHON: config.python }), // "debugpy" usa o que você instalou; sem isso, o nosso
    };
    const ui = { saida: (_, d) => this.tela.ui?.saida?.(this.tela.chamada, semNode(d)) };
    shell({ command: this.command, timeout_s: 28_800 }, { ui, pasta: this.cwd, ambiente: env, inteiro: true, aoLigar: (c) => { this.comando = c; } })
      .then((s) => this.#termina(s.slice(s.lastIndexOf('\n[') + 2, -1)));
    this.relogio = setInterval(() => this.#procura(), 15);
    return undefined;
  }

  /** Os processos que se anunciaram na pasta da sessão e estão esperando. */
  #procura() {
    let nomes;
    try { nomes = fs.readdirSync(this.pasta); } catch { return; }
    for (const f of nomes) {
      if (!f.endsWith('.alvo') || this.#vistos.has(f)) continue;
      this.#vistos.add(f);
      const dados = JSON.parse(fs.readFileSync(path.join(this.pasta, f), 'utf8'));
      this.#liga(dados).catch((e) => { if (!this.fim) this.avisos.push(`could not attach to process ${dados.pid}: ${e.message}`); });
    }
  }

  async #liga(dados) {
    if (dados.tipo === 'node') return AlvoNode.liga(this, dados);
    const alvo = await this.#porPorta(dados.porta, { nome: `python ${dados.pid}`, python: true, motor: dados.motor });
    this.ligou(alvo);
    return alvo.inicia('attach', { ficha: dados.ficha, justMyCode: true, redirectOutput: false });
  }

  #porPorta(porta, opcoes) {
    return new Promise((ok, nao) => {
      const s = net.connect({ host: '127.0.0.1', port: porta, noDelay: true });
      const alvo = new AlvoDap(this, (b) => { if (!s.destroyed) s.write(b); }, opcoes);
      alvo.fio = { fecha: () => s.destroy() };
      s.on('connect', () => ok(alvo));
      s.on('data', (d) => { try { alvo.recebe(d); } catch (e) { s.destroy(e); } });
      s.on('error', (e) => { nao(e); alvo.morre(e); });
      s.on('close', () => alvo.morre());
    });
  }

  async #comAdaptador() {
    const { programa, args, porta, launch, id, exemplo } = this.adaptador;
    const argv = palavras(this.command, exemplo).map((a) => cofre.revela(a));
    if (!argv.length) throw new Error('the command is empty');
    const pedido = launch(argv, this.cwd);
    const filho = this.processo = lanca(programa, args, { cwd: this.cwd, stdio: ['pipe', 'pipe', 'pipe'], windowsHide: true, env: process.env });
    let erros = '';
    filho.stderr.setEncoding('utf8').on('data', (d) => { erros = (erros + d).slice(-20_000); if (porta) this.disse(d); });
    filho.stdin.on('error', () => {});
    const caiu = new Promise((_, nao) => { filho.on('error', nao); filho.on('close', () => nao(new Error(`the debugger closed${erros ? `: ${cofre.esconde(erros).trim().slice(-2000)}` : ''}`))); });
    caiu.catch(() => {});
    try {
      let alvo;
      if (porta) {
        const onde = await Promise.race([caiu, new Promise((ok) => {
          let texto = '';
          filho.stdout.setEncoding('utf8').on('data', (d) => {
            if (texto === null) return this.disse(d); // depois do endereço, é o programa que fala
            texto += d;
            const m = texto.match(/127\.0\.0\.1:(\d+)[^\n]*\n([\s\S]*)/); // "DAP server listening at: 127.0.0.1:1234"
            if (m) { texto = null; ok(Number(m[1])); if (m[2]) this.disse(m[2]); }
            return undefined;
          });
        })]);
        alvo = await this.#porPorta(onde, { nome: id });
      } else {
        alvo = new AlvoDap(this, (b) => { if (filho.stdin.writable) filho.stdin.write(b); }, { nome: id });
        filho.stdout.on('data', (d) => { try { alvo.recebe(d); } catch (e) { alvo.morre(e); } });
      }
      filho.on('close', () => alvo.morre());
      this.alvo = alvo;
      this.ligou(alvo);
      await Promise.race([caiu, alvo.inicia('launch', pedido)]);
    } catch (e) {
      const dito = [e.message, this.alvo?.recado, this.saida].filter(Boolean).join('\n');
      this.para();
      throw new Error(`the ${this.adaptador.nome} debugger did not start the program: ${resume(dito, 4000)}`);
    }
  }

  // ---------- andar ----------

  /** Até parar, acabar ou o tempo passar. No fim do tempo, tenta parar o programa onde ele estiver: é como se acha um laço sem fim. */
  async espera(segundos, sinal) {
    let ate = Date.now() + segundos * 1000;
    let pediu = false;
    for (;;) {
      if (sinal?.aborted) { this.para(); sinal.throwIfAborted(); }
      if (this.fim) return 'fim';
      if (this.parada) return 'parou';
      if (Date.now() >= ate) {
        if (pediu) return 'rodando';
        pediu = true;
        ate = Date.now() + 1500;
        for (const a of this.alvos) a.pausa();
      }
      const novo = this.#novo.promise;
      let relogio, aborta;
      await Promise.race([novo, new Promise((ok) => { relogio = setTimeout(ok, Math.max(1, ate - Date.now())); aborta = ok; sinal?.addEventListener('abort', ok, { once: true }); })]);
      clearTimeout(relogio);
      sinal?.removeEventListener('abort', aborta);
    }
  }

  anda(como) {
    const p = this.parada;
    if (!p) return;
    this.parada = this.#fila.shift() ?? null;
    p.alvo.anda(p.depois ? 'continue' : como);
  }

  /** O adaptador é um servidor: não sai sozinho quando o programa acaba. */
  #dispensa() {
    const { processo, alvo } = this;
    if (!processo || this.dispensado) return;
    this.dispensado = true;
    const morre = () => { process.off('exit', morre); mata(processo); alvo?.morre(); };
    process.once('exit', morre); // o NewCodex pode fechar agora
    this.alvos.delete(alvo);
    if (alvo && !alvo.morto) alvo.pede('disconnect', { terminateDebuggee: true }, 1000).catch(() => {}).finally(morre); else morre(); // primeiro ele encerra o programa
  }

  para() {
    if (this.fim) return;
    this.comando?.para('stopped');
    this.#termina('stopped');
  }

  // ---------- contar ----------

  #rel(arquivo) { return path.isAbsolute(arquivo) && (dentro(arquivo, this.cwd) || this.projeto(arquivo)) ? path.relative(this.raiz, real(arquivo)).replaceAll('\\', '/') : arquivo; }

  #fonte(arquivo, linha, volta = 2) {
    let linhas;
    try { linhas = cofre.esconde(fs.readFileSync(arquivo, 'utf8')).split(/\r\n|[\r\n]/); } catch { return []; }
    const saida = [];
    for (let i = Math.max(1, linha - volta); i <= Math.min(linhas.length, linha + volta); i++) saida.push(`${i === linha ? '>' : ' '} ${i} | ${limpa(linhas[i - 1]).slice(0, 160)}`);
    return saida;
  }

  #trilha() {
    const linhas = [];
    const pontos = new Map(this.pontos.map((p) => [p.id, p]));
    for (const [id, r] of this.passagens) {
      const p = pontos.get(id);
      if (!p || p.para) continue;
      const onde = `${this.#rel(p.arquivo)}:${p.achado ?? p.linha}`;
      const uma = (x) => ({ ...x, texto: `${onde}  ${x.v.map((v) => mostra(v, { total: 300 })).join(' | ')}` });
      if (r.primeiras.length) linhas.push({ q: 0, ordem: 0, texto: `${onde} records  ${p.valores.map((e) => e.replace(/\s+/g, ' ').slice(0, 120)).join(' | ')}` }); // uma vez só: repetir os nomes a cada passagem triplicava o texto
      linhas.push(...r.primeiras.map(uma), ...r.ultimas.map(uma));
      const faltam = r.desde - r.primeiras.length - r.ultimas.length;
      if (faltam > 0 && p.valores.length) linhas.push({ q: r.ultimas[0]?.q ?? 0, ordem: (r.ultimas[0]?.ordem ?? 0) - 0.5, texto: `… ${faltam} more passes at ${onde}, not shown` });
      Object.assign(r, { desde: 0, primeiras: [], ultimas: [] });
    }
    return linhas.sort((a, b) => a.q - b.q || a.ordem - b.ordem).map((l) => l.texto);
  }

  /** Os pontos em fatos: quantas vezes passou, onde foi posto de verdade, por que não valeu. */
  #contas(acabou) {
    return this.pontos.flatMap((p) => {
      const r = this.passagens.get(p.id);
      const n = [...(r?.por.values() ?? [])].reduce((a, b) => a + b, 0);
      const falhas = [...(r?.falhas ?? [])].slice(0, 2).map((f) => cofre.esconde(f).slice(0, 500));
      const movido = p.achado && p.achado !== p.linha ? `, placed at line ${p.achado}, the next one with code` : '';
      if (!acabou && !falhas.length && !movido && (n || p.para)) return [];
      const quanto = n ? `passed ${n} time${n > 1 ? 's' : ''}` : p.achado === undefined ? `never placed: its file was not loaded, or has no code from that line on${p.recado ? ` (${p.recado})` : ''}` : p.condicao ? 'never reached with the condition true' : 'never reached';
      return [`${this.#rel(p.arquivo)}:${p.linha}${movido}: ${quanto}${falhas.length ? `; the condition failed: ${falhas.join('; ')}` : ''}`];
    });
  }

  #fala(acabou) {
    const todo = semNode(this.adaptador ? cofre.esconde(this.saida ?? '') : this.comando?.texto() ?? '');
    const novo = todo.length >= this.#dito ? todo.slice(this.#dito) : todo;
    this.#dito = todo.length;
    if (!novo.trim()) return '';
    return acabou ? resume(novo.trimEnd()) : novo.length > FALA ? `[… ${novo.length - FALA} characters before]\n${novo.slice(-FALA).trimEnd()}` : novo.trimEnd();
  }

  async #valores(exps, quadro) {
    if (!exps.length) return [];
    let v;
    try { v = await this.parada.alvo.ve(quadro, exps); } catch (e) { v = exps.map(() => ({ e: e.message })); }
    return ['Evaluated:', ...exps.map((e, i) => `  ${e.replace(/\s+/g, ' ').slice(0, 200)} = ${mostra(v[i], { total: 2000, texto: 2000 })}`)];
  }

  /** O que há para o modelo ler agora. `inteiro` deixa de fora o que ele já sabe quando só pediu valores. */
  async relatorio(estado, { evaluate = [], frame = 0, soValores = false } = {}) {
    this.#leDiarios();
    const partes = [];
    const p = this.parada;
    if (estado === 'parou' && p) {
      const meus = p.quadros.filter((q) => q.projeto);
      const pilha = (meus.length ? meus : p.quadros).slice(0, 10);
      const quadro = pilha[frame] ?? pilha[0];
      if (frame && !pilha[frame]) partes.push(`There is no frame ${frame}; this is frame 0.`);
      const locais = p.locais && !quadro?.cru ? p.locais : await p.alvo.locais(quadro).catch((e) => [['(error)', { e: e.message }]]);
      const variaveis = locais.length ? ['Local variables:', ...locais.map(([n, v]) => `  ${n} = ${mostra(v)}`)] : [];
      if (soValores) partes.push(`At ${quadro ? `${this.#rel(quadro.arquivo)}:${quadro.linha} in ${quadro.nome}` : 'the stop'}`, ...(evaluate.length && !frame ? [] : variaveis));
      else {
        const topo = pilha[0];
        const fora = p.quadros.length - meus.length;
        const n = p.pontos?.length ? [...(this.passagens.get(p.pontos[0].id)?.por.values() ?? [])].reduce((a, b) => a + b, 0) : 0;
        const motivo = { breakpoint: `breakpoint${n > 1 ? `, pass ${n}` : ''}`, pause: 'still running when the time ended, so it was paused here' }[p.motivo] ?? (p.excecao?.naoTratada ? 'uncaught exception' : p.motivo);
        partes.push(`Stopped at ${topo ? `${this.#rel(topo.arquivo)}:${topo.linha}` : 'an unknown place'} (${motivo})`,
          ...(p.excecao ? [limpa(cofre.esconde(String(p.excecao.texto ?? ''))).split('\n').filter((l, i) => i < 12 && !/^\s+at /.test(l)).join('\n').slice(0, 2000)] : []),
          ...(p.depois ? [p.locais ? 'The program has already left this function: the variables are from when it was thrown, and expressions cannot be evaluated there.' : 'The program has already left the function that threw it.'] : []),
          ...(topo ? this.#fonte(topo.arquivo, topo.linha) : []),
          ...(pilha.length ? ['Stack:', ...pilha.map((q, i) => `  ${i} ${q.nome} ${this.#rel(q.arquivo)}:${q.linha}${q.assincrono ? ' (async caller)' : ''}`)] : []),
          ...(meus.length && fora > 0 ? [`  [${fora} frame${fora > 1 ? 's' : ''} outside the project]`] : []),
          ...variaveis);
      }
      partes.push(...await this.#valores(evaluate, quadro));
    } else if (estado === 'rodando') partes.push('Still running, and it is not inside code that can be paused (waiting for something, or not Node or Python). Continue to wait more, or stop it.');
    else partes.push('The program ended.');
    const acabou = estado === 'fim';
    if (acabou && !this.ligados) partes.push(this.adaptador ? '' : 'Nothing was debugged: this command started no Node or Python process that accepts a debugger, or replaced NODE_OPTIONS or PYTHONPATH.');
    else if (!soValores) {
      const trilha = this.#trilha();
      if (trilha.length) partes.push('Trace, in order:', ...trilha.map((l) => `  ${l}`));
      const contas = this.#contas(acabou);
      if (contas.length) partes.push('Breakpoints:', ...contas.map((l) => `  ${l}`));
    }
    partes.push(...this.avisos.splice(0));
    let texto = partes.filter(Boolean).join('\n');
    if (texto.length > TETO) texto = resume(texto, TETO);
    const fala = this.#fala(acabou);
    return `${texto}${fala && `\nProgram output:\n${fala}`}\n[${acabou ? this.fim : estado === 'parou' ? 'paused: go on, look or stop with debug_control' : 'running'}]`;
  }
}

/** Onde ela parou, do relatório que escrevemos, para a linha de resumo da tela. null se o programa seguiu ou acabou. */
export function ondeParou(relatorio) {
  const linha = relatorio.split('\n', 1)[0];
  return linha.startsWith('Stopped at ') ? linha.slice(11, linha.lastIndexOf(' (')) : null;
}

// ---------- ferramentas ----------

const COMO = ['continue', 'next', 'into', 'out', 'stop'];
const frase = (v) => typeof v === 'string' && v.trim() !== '';
function conferePontos(lista = []) {
  if (lista.length > 50) throw new Error('at most 50 breakpoints');
  for (const b of lista) {
    if (!frase(b?.file) || !Number.isInteger(b.line)) throw new Error('each breakpoint needs "file" and an integer "line"');
    if (b.condition !== undefined && b.condition !== null && typeof b.condition !== 'string') throw new Error('"condition" must be a string');
    if (b.log !== undefined && b.log !== null && !(Array.isArray(b.log) && b.log.length <= 20 && b.log.every(frase))) throw new Error('"log" must be an array of up to 20 expressions');
  }
  return lista.map((b) => ({ ...b, log: b.log ?? undefined }));
}
function confereExps(lista = []) { if (lista.length > 30 || !lista.every(frase)) throw new Error('"evaluate" must be an array of up to 30 expressions'); return lista; }
/** Tudo o que a chamada faz rodar: o comando e cada expressão, que é código como outro qualquer. */
const textos = (a) => [...(a.command === undefined ? [] : [a.command]), ...confereExps(a.evaluate), ...conferePontos(a.breakpoints).flatMap((b) => [b.condition, ...(b.log ?? [])].filter(Boolean))];
const mostraPontos = (a) => [
  ...conferePontos(a.breakpoints).map((b) => `${b.file}:${b.line}${b.condition ? tr` se ${b.condition}` : ''}${b.log ? (b.log.length ? tr` · anota ${b.log.join(' | ')}` : tr` · conta as passagens`) : tr` · para`}`),
  ...confereExps(a.evaluate).map((e) => tr`avalia ${e}`)].map((l) => `\n${l}`).join('');
const segundos = (s, padrao = 60) => Math.min(Math.max(s ?? padrao, 1), 3600);

const EXPRESSOES = { type: 'array', items: { type: 'string' } };
const PONTOS = {
  type: 'array', items: { type: 'object', properties: {
    file: { type: 'string' }, line: { type: 'integer', description: 'Stops before this line runs' }, condition: { type: 'string' },
    log: { ...EXPRESSOES, description: 'Do not stop: record these expressions on every pass. [] only counts the passes' },
  }, required: ['file', 'line'], additionalProperties: false },
};

export const FERRAMENTAS_DEPURA = {
  debug: {
    textos, comando: (a) => textos(a).join('\n'), perigo: (a) => textos(a).some(perigoso), caminhos: (a) => conferePontos(a.breakpoints).map((b) => b.file),
    mostra: (a) => tr`depurar ${a.command}${mostraPontos(a)}`,
    descricao: 'Run a command under the debugger and get real values instead of adding prints: a breakpoint with "log" records expressions each time the line is passed and goes on, so one call gives the whole trace; one without it stops there and returns the stack, the local variables and "evaluate". Also stops at an uncaught exception, and on timeout shows where the program is. The command is the one you would give to shell: Node and Python processes it starts are debugged, tests included. Narrow it to the failing case. With breakpoints in Go, C, C++, Rust or C# files it uses the installed debugger, and the command is only the program and its arguments (go run and go test work). Expressions are in the language of the program.',
    parametros: {
      command: { type: 'string' }, breakpoints: PONTOS,
      evaluate: { ...EXPRESSOES, description: 'Expressions to evaluate where it stops' },
      exceptions: { type: 'string', enum: ['uncaught', 'all', 'none'], description: 'Default uncaught. all: also those thrown in the project that code or a test runner catches, like a failed assertion' },
      timeout_s: { type: 'integer', description: 'Default 60' },
    },
    obrigatorios: ['command'],
    async executa(a, { sessao, sinal, ui, chamada }) {
      if (a.exceptions !== undefined && !['uncaught', 'all', 'none'].includes(a.exceptions)) throw new Error('"exceptions" must be uncaught, all or none');
      sessao.depuracao?.para();
      const d = sessao.depuracao = new Depuracao({ command: a.command, modo: a.exceptions });
      d.tela = { ui, chamada };
      try {
        await d.comeca(conferePontos(a.breakpoints), { config: sessao.extras?.debug });
        return await d.relatorio(await d.espera(segundos(a.timeout_s), sinal), a);
      } catch (e) { d.para(); throw e; } finally { d.tela = {}; if (d.fim) sessao.depuracao = undefined; }
    },
  },
  debug_control: {
    // Só andar ou parar é seguir o que já foi aprovado; uma expressão nova é código novo, e pergunta como um comando.
    textos, sozinha: true, olha: (a) => !textos(a).length, abre: (a) => textos(a).length > 0, comando: (a) => (textos(a).length ? textos(a).join('\n') : undefined), perigo: (a) => textos(a).some(perigoso), caminhos: (a) => conferePontos(a.breakpoints).map((b) => b.file),
    mostra: (a) => `${{ continue: tr`depuração: seguir`, next: tr`depuração: próxima linha`, into: tr`depuração: entrar na função`, out: tr`depuração: sair da função`, stop: tr`depuração: encerrar` }[a.action] ?? tr`depuração: olhar`}${mostraPontos(a)}`,
    descricao: 'Go on with the program that debug left paused: move with "action", or leave it out to look at another frame of the stack or evaluate more. After an action, "evaluate" is about the new stop. The program is stopped when you give the final answer.',
    parametros: {
      action: { type: 'string', enum: COMO, description: 'next: step over; into: step into; out: until the function returns; stop: end the program' },
      evaluate: EXPRESSOES, frame: { type: 'integer', description: 'Frame number of the stack, 0 is the top' },
      breakpoints: { ...PONTOS, description: 'Replaces all the breakpoints' }, timeout_s: { type: 'integer', description: 'Default 60' },
    },
    obrigatorios: [],
    async executa(a, { sessao, sinal, ui, chamada }) {
      const d = sessao.depuracao;
      if (!d) throw new Error('no program is being debugged. Start one with debug.');
      if (a.action !== undefined && !COMO.includes(a.action)) throw new Error(`"action" must be one of ${COMO.join(', ')}`);
      d.tela = { ui, chamada };
      try {
        if (a.breakpoints) await d.troca(conferePontos(a.breakpoints));
        if (a.action === 'stop') { d.para(); return await d.relatorio('fim'); }
        if (a.action) {
          if (!d.parada && a.action !== 'continue') throw new Error('the program is running, not paused; use "continue" to wait for it');
          d.anda(a.action);
          return await d.relatorio(await d.espera(segundos(a.timeout_s), sinal), a);
        }
        if (!d.parada) return await d.relatorio(d.fim ? 'fim' : 'rodando', a);
        return await d.relatorio('parou', { ...a, soValores: true });
      } finally { d.tela = {}; if (d.fim) sessao.depuracao = undefined; }
    },
  },
};
