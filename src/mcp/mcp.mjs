// Cliente MCP: liga os servidores do config, lista ferramentas, recursos e prompts, e os chama.
// Fala 2026-07-28 (sem handshake) e cai para o `initialize` de 2025-11-25 e anteriores, por stdio, Streamable HTTP ou HTTP+SSE.
// "mcp": { "nome": { "command": "npx", "args": [...], "env": {...}, "cwd": "..." }  ou  { "url": "https://...", "headers": {...} } }
import { spawn } from 'node:child_process';
import fs from 'node:fs';
import path from 'node:path';
import { createInterface } from 'node:readline';
import { setTimeout as espera } from 'node:timers/promises';
import { pathToFileURL } from 'node:url';
import { limpa, mata } from '../ferramentas/ferramentas.mjs';
import { VERSAO } from '../versao.mjs';
import { tr } from '../idioma.mjs';

const NOVA = '2026-07-28';
const ANTIGAS = ['2025-11-25', '2025-06-18', '2025-03-26', '2024-11-05'];
const CLIENTE = { name: 'newcodex', version: VERSAO };
const SONDA = 2000; // servidor antigo por stdio pode ignorar `server/discover`: depois disto tenta também o `initialize`
const TETO = 50e6; // um evento SSE maior que isto é defeito ou ataque
const RODADAS = 10; // voltas de `input_required` por pedido
const PAGINAS = 100;
const WINDOWS = process.platform === 'win32';

export const limpaNome = (s) => String(s).replace(/[^a-zA-Z0-9_-]/g, '_').slice(0, 50) || '_';
const texto = (s, max = 2000) => (typeof s === 'string' ? limpa(s).slice(0, max) : '');
const porTexto = (a, b) => (a < b ? -1 : a > b ? 1 : 0); // localeCompare muda com o idioma da máquina

/** Nomes limpos e sem colisão, na mesma ordem a cada execução: o esquema faz parte do cache do prompt. */
function nomeia(itens, nome) {
  const mapa = new Map();
  for (const item of [...itens].sort((a, b) => porTexto(nome(a), nome(b)))) {
    const base = limpaNome(nome(item));
    let n = base;
    for (let i = 2; mapa.has(n); i++) n = `${base.slice(0, 49 - String(i).length)}_${i}`;
    mapa.set(n, item);
  }
  return mapa;
}

/** Expande ${VAR} e ${VAR:-padrão}; o que veio do ambiente é tratado como segredo. */
function expande(valor, segredos) {
  return String(valor).replace(/\$\{([A-Za-z_]\w*)(?::-([^}]*))?\}/g, (_, v, padrao) => {
    const x = process.env[v] || padrao;
    if (x === undefined) throw new Error(tr`a variável de ambiente ${v} não está definida`);
    if (process.env[v]) segredos.add(x);
    return x;
  });
}

// ---------- processo ----------

function resolve(comando, env, cwd) {
  const chave = Object.keys(env).findLast((k) => k.toUpperCase() === 'PATH');
  const exts = /\.(com|exe|bat|cmd)$/i.test(comando) ? [''] : ['.com', '.exe', '.bat', '.cmd', ...(path.extname(comando) ? [''] : [])];
  // Sem barra, só o PATH: a pasta atual não entra, para um `npx.cmd` plantado no projeto não ser executado.
  const pastas = /[\\/]/.test(comando) ? [cwd] : String(env[chave] ?? '').split(';').filter(Boolean);
  for (const p of pastas) {
    for (const e of exts) {
      const alvo = path.resolve(cwd, p.replaceAll('"', ''), comando + e);
      if (fs.statSync(alvo, { throwIfNoEntry: false })?.isFile()) return alvo;
    }
  }
  throw new Error(tr`comando não encontrado: ${comando}`);
}

/** `npx`, `uvx` e afins são .cmd, que só o cmd.exe executa, e ele interpreta & | < > ^ % nos argumentos. */
export function lanca(comando, args, opcoes) {
  if (!WINDOWS) return spawn(comando, args, { ...opcoes, detached: true });
  const alvo = resolve(comando, opcoes.env, opcoes.cwd);
  if (/\.(exe|com)$/i.test(alvo)) return spawn(alvo, args, opcoes);
  if (args.some((a) => /[\r\n\0]/.test(a))) throw new Error(tr`argumento com quebra de linha não passa por um .cmd`);
  // Aspas dobradas (e não \") mantêm os pares que o cmd conta quando o .cmd repassa %*;
  // o ^ protege a primeira leitura da linha.
  const cita = (a) => `"${a.replace(/(\\*)"/g, '$1$1""').replace(/(\\+)$/, '$1$1')}"`.replace(/[()%!^"<>&|]/g, '^$&');
  const linha = [`"${alvo}"`, ...args.map(cita)].join(' ');
  return spawn(process.env.ComSpec || 'cmd.exe', ['/d', '/s', '/c', `"${linha}"`], { ...opcoes, windowsVerbatimArguments: true });
}

// ---------- HTTP ----------

async function* sse(corpo) {
  let resto = '';
  for await (const pedaco of corpo.pipeThrough(new TextDecoderStream())) {
    const blocos = (resto + pedaco).split(/\r?\n\r?\n/);
    resto = blocos.pop();
    if (resto.length > TETO) throw new Error(tr`evento SSE grande demais`);
    for (const bloco of blocos) {
      let evento = 'message';
      const dados = [];
      for (const l of bloco.split(/\r?\n/)) {
        if (l.startsWith('event:')) evento = l.slice(6).trim();
        else if (l.startsWith('data:')) dados.push(l.slice(5).replace(/^ /, ''));
      }
      if (dados.join('')) yield { evento, dados: dados.join('\n') };
    }
  }
}

const le = (s) => { try { return JSON.parse(s); } catch { return undefined; } };
const solta = (r) => r.body?.cancel().catch(() => {});

/** Valor de cabeçalho; o que não couber em ASCII vai em base64, como manda a especificação. */
const cabe = (v) => (/^[\x20-\x7e\t]*$/.test(v) && v.trim() === v && !/^=\?base64\?.*\?=$/.test(v) ? v : `=?base64?${Buffer.from(v).toString('base64')}?=`);

/** Anotações `x-mcp-header` do esquema. Lança se alguma for inválida: a ferramenta fica de fora. */
function cabecalhosDoEsquema(esquema) {
  const achados = [];
  const anda = (no, caminho, alcancavel, fundo) => {
    if (!no || typeof no !== 'object' || fundo > 32) return;
    const h = no['x-mcp-header'];
    if (h !== undefined) {
      if (!alcancavel || !caminho.length || typeof h !== 'string' || !/^[!#$%&'*+.^_`|~0-9A-Za-z-]+$/.test(h)
        || !['integer', 'string', 'boolean'].includes(no.type) || achados.some((a) => a.nome.toLowerCase() === h.toLowerCase())) throw new Error(tr`x-mcp-header inválido`);
      achados.push({ nome: h, caminho });
    }
    for (const [k, v] of Object.entries(no)) {
      if (k === 'properties' && alcancavel && v && typeof v === 'object') for (const [p, filho] of Object.entries(v)) anda(filho, [...caminho, p], true, fundo + 1);
      else anda(v, caminho, false, fundo + 1);
    }
  };
  anda(esquema, [], true, 0);
  return achados;
}

// ---------- conteúdo ----------

const entrada = (t) => ({ type: 'input_text', text: t });
const imagem = (mime, dados) => (/^image\/(png|jpe?g|gif|webp)$/.test(mime) && typeof dados === 'string'
  ? { type: 'input_image', image_url: `data:${mime};base64,${dados}` } : entrada(`[image omitted: unsupported type ${texto(mime, 80)}]`));

function recurso(r) {
  r ??= {};
  if (typeof r.text === 'string') return entrada(`Resource ${r.uri}:\n${r.text}`);
  if (/^image\//.test(r.mimeType) && r.blob) return imagem(r.mimeType, r.blob);
  return entrada(`[binary resource ${r.uri} (${r.mimeType ?? 'unknown type'}) omitted]`);
}

function parte(c) {
  if (c?.type === 'text') return entrada(String(c.text ?? ''));
  if (c?.type === 'image') return imagem(c.mimeType, c.data);
  if (c?.type === 'audio') return entrada(`[audio (${texto(c.mimeType, 80)}) omitted: this client cannot play audio]`);
  if (c?.type === 'resource') return recurso(c.resource);
  if (c?.type === 'resource_link') return entrada(`Resource link: ${c.name ?? ''} <${c.uri}>${c.mimeType ? ` (${c.mimeType})` : ''}${c.description ? `: ${c.description}` : ''}`);
  return entrada(JSON.stringify(c) ?? '');
}

const junta = (partes) => (partes.some((p) => p.image_url) ? partes : partes.map((p) => p.text).join('\n') || '(no output)');

// ---------- um servidor ----------

class Servidor {
  estado = 'desligado';
  erro = '';
  morto = false;
  ferramentas = new Map();
  recursos = [];
  modelos = [];
  prompts = [];
  instrucoes = '';
  versao = '';
  transporte = '';
  #id = 0;
  #pendentes = new Map();
  #pedidosDoServidor = new Map();
  #chamadas = new Set();
  #segredos = new Set();
  #ligando;
  #renovando;
  #fila = Promise.resolve();
  #sujos = new Set();
  #vida = new AbortController();
  #erros = [];

  constructor(nome, config, ctx) { Object.assign(this, { nome, original: config, ctx }); }

  // ----- configuração e segredos -----

  #prepara() {
    const c = this.original;
    if (!c || typeof c !== 'object' || (typeof c.command !== 'string' && typeof c.url !== 'string')) throw new Error(tr`configuração sem "command" nem "url"`);
    const x = (v) => expande(v, this.#segredos);
    const mapa = (o) => Object.fromEntries(Object.entries(o ?? {}).map(([k, v]) => [k, x(v)]));
    const config = { ...c };
    if (c.command !== undefined) Object.assign(config, { command: x(c.command), args: (c.args ?? []).map(x), env: mapa(c.env) });
    else {
      Object.assign(config, { url: x(c.url), headers: mapa(c.headers) });
      const u = new URL(config.url);
      if (!/^https?:$/.test(u.protocol)) throw new Error(tr`a url precisa ser http ou https`);
      for (const v of [u.password, u.search.slice(1), ...u.searchParams.values()]) this.#segredos.add(v);
    }
    for (const v of Object.values({ ...config.env, ...config.headers })) { this.#segredos.add(v); this.#segredos.add(v.replace(/^\w+ +/, '')); }
    if (c.bearer_token_env_var) this.#segredos.add(process.env[c.bearer_token_env_var] ?? '');
    this.config = config;
    this.prazoPartida = (Number(c.startup_timeout_sec) || 15) * 1000;
    this.prazoChamada = (Number(c.tool_timeout_sec) || 600) * 1000;
  }

  /** Texto que vai à tela ou ao modelo como erro: sem segredo e sem escape de terminal. */
  esconde(s) {
    let t = String(s);
    for (const v of [...this.#segredos].sort((a, b) => b.length - a.length)) if (v.length >= 4) t = t.replaceAll(v, '***');
    return limpa(t.replace(/(https?:\/\/[^\s?"']+)\?[^\s"']+/g, '$1?***'));
  }

  #falha(mensagem, extra) { return Object.assign(new Error(this.esconde(`MCP ${this.nome}: ${mensagem}`)), extra); }

  #avisa(t) { try { this.ctx.avisa?.(this.nome, this.esconde(t).slice(0, 2000)); } catch { /* aviso não derruba a conexão */ } }

  // ----- ligar e desligar -----

  /** Nunca rejeita: o resultado fica em `estado` e `erro`. Chamadas simultâneas esperam a mesma ligação. */
  liga() { return this.#ligando ??= this.#liga().finally(() => { this.#ligando = undefined; }); }

  async #liga() {
    this.fecha();
    if (this.original?.enabled === false || this.ctx.fechado()) return;
    this.#vida = new AbortController();
    Object.assign(this, { erro: '', morto: false, era: 'nova', versao: NOVA, capacidades: undefined, instrucoes: '' });
    this.#erros = [];
    try {
      this.#prepara();
      this.ate = Date.now() + this.prazoPartida;
      if (this.config.command !== undefined) await this.#ligaProcesso();
      else if (this.config.type === 'sse') { await this.#abreSse(); await this.#inicializa(); } else await this.#ligaHttp();
      for (const tipo of ['tools', 'resources', 'prompts']) await this.lista(tipo);
      this.estado = 'ligado';
      this.#escuta();
    } catch (e) {
      const fim = this.#erros.join('\n');
      this.fecha();
      this.estado = e.login ? 'login' : 'falhou';
      this.erro = this.esconde(`${e.message.replace(`MCP ${this.nome}: `, '')}${fim ? `\n${fim}` : ''}`);
    }
  }

  fecha() {
    if (this.sessao) { // encerra a sessão no servidor, sem esperar
      this.#fetch(this.config.url, { method: 'DELETE', headers: { 'mcp-session-id': this.sessao }, signal: AbortSignal.timeout(2000) }, true).then(solta, () => {});
    }
    this.#vida.abort();
    const p = this.processo;
    this.processo = this.sessao = this.endpoint = undefined;
    if (p) {
      p.stdin.end();
      if (p.exitCode === null && p.pid) mata(p);
    }
    this.#cai(tr`a conexão foi fechada`);
    this.morto = false;
    this.estado = 'desligado';
  }

  #cai(motivo) {
    for (const { erro } of [...this.#pendentes.values()]) erro(this.#falha(motivo));
  }

  /** A conexão morreu sozinha: a próxima chamada religa. */
  #morreu(motivo) {
    this.morto = true;
    const ligado = this.estado === 'ligado';
    if (ligado) { this.estado = 'falhou'; this.erro = this.esconde(motivo); }
    this.#cai(motivo);
    if (ligado) this.ctx.mudou();
  }

  #abreProcesso() {
    const { command, args, env, cwd } = this.config;
    const p = this.processo = lanca(command, args, { cwd: path.resolve(this.ctx.pasta, cwd ?? '.'), env: { ...process.env, ...env }, stdio: ['pipe', 'pipe', 'pipe'], windowsHide: true });
    const meu = () => this.processo === p;
    p.on('error', (e) => { if (meu()) this.#morreu(e.message); });
    p.on('exit', (codigo) => {
      if (!meu()) return;
      this.morto = true;
      // O fim do stderr chega depois do `exit`; ele entra na mensagem de partida.
      setTimeout(() => { if (meu()) this.#morreu(tr`o processo terminou (código ${codigo})`); }, 100);
    });
    p.stdin.on('error', () => {});
    createInterface({ input: p.stderr }).on('line', (l) => { this.#erros.push(l.slice(0, 500)); if (this.#erros.length > 20) this.#erros.shift(); });
    createInterface({ input: p.stdout }).on('line', (l) => { const m = le(l); if (m && meu()) this.#recebe(m); }); // o resto é log solto no stdout
  }

  // ----- negociação da versão -----

  async #ligaProcesso() {
    this.transporte = 'stdio';
    this.#abreProcesso();
    const resposta = (p) => p.then((r) => ({ r }), (e) => ({ e }));
    const sonda = resposta(this.pede('server/discover', {}, { prazo: this.prazoPartida }));
    const pausa = new AbortController();
    let primeiro = await Promise.race([sonda, espera(Math.min(SONDA, this.prazoPartida / 2), {}, { signal: pausa.signal }).catch(() => ({}))]);
    pausa.abort();
    if (primeiro.e?.codigo === -32022 || primeiro.r?.supportedVersions) return this.#adota(primeiro);
    if (this.morto) throw primeiro.e ?? this.#falha(tr`o processo terminou`);
    // Sem resposta, erro comum ou resposta sem versões: servidor antigo. Se a sonda ainda está pendente (npx baixando,
    // por exemplo), quem responder primeiro decide: um servidor novo lento não vira antigo.
    const desiste = new AbortController();
    const antigo = this.#inicializa(desiste.signal);
    antigo.catch(() => {});
    if (!primeiro.e && !primeiro.r) {
      primeiro = await Promise.race([sonda, antigo.then(() => ({}), () => sonda)]);
      if (primeiro.e?.codigo === -32022 || primeiro.r?.supportedVersions) {
        desiste.abort(); // o `initialize` atrasado não pode sobrescrever o que foi negociado
        await antigo.catch(() => {});
        return this.#adota(primeiro);
      }
    }
    await antigo;
  }

  /** O servidor respondeu como um de 2026-07-28: `server/discover` ou erro de versão. */
  async #adota({ r, e }) {
    const versoes = r?.supportedVersions ?? e?.dados?.supported ?? [];
    if (r && versoes.includes(NOVA)) {
      this.era = 'nova';
      this.versao = NOVA;
      this.capacidades = r.capabilities ?? {};
      this.instrucoes = texto(r.instructions);
    } else if (versoes.some((v) => ANTIGAS.includes(v))) await this.#inicializa();
    else throw this.#falha(tr`o servidor não fala nenhuma versão conhecida (${texto(versoes.join(', '), 100)})`);
  }

  async #ligaHttp() {
    this.transporte = 'http';
    try {
      const r = await this.pede('server/discover', {}, { prazo: this.ate - Date.now() });
      if (r.supportedVersions) return await this.#adota({ r });
    } catch (e) {
      if (e.codigo === -32022) return this.#adota({ e });
      if (e.login || e.codigo === -32020 || e.codigo === -32021 || (!e.codigo && !(e.status >= 400 && e.status < 500))) throw e;
    }
    try {
      await this.#inicializa();
    } catch (e) {
      if (![400, 404, 405].includes(e.status)) throw e;
      try { await this.#abreSse(); } catch { throw e; }
      await this.#inicializa();
    }
  }

  async #inicializa(sinal) {
    this.era = 'antiga';
    this.versao = '';
    this.sessao = undefined;
    const r = await this.pede('initialize', { protocolVersion: ANTIGAS[0], capabilities: { roots: {}, ...this.#elicitacao() }, clientInfo: CLIENTE }, { sinal, prazo: this.ate - Date.now() });
    const versao = r.protocolVersion ?? ANTIGAS[0];
    if (!ANTIGAS.includes(versao)) throw this.#falha(tr`versão do protocolo não suportada: ${texto(versao, 40)}`);
    this.versao = versao;
    this.capacidades = r.capabilities;
    this.instrucoes = texto(r.instructions);
    await this.#escreve({ jsonrpc: '2.0', method: 'notifications/initialized' }, AbortSignal.timeout(10_000));
  }

  async #abreSse() {
    this.transporte = 'sse';
    this.era = 'antiga';
    this.versao = '';
    const vida = this.#vida.signal;
    const demora = new AbortController();
    const relogio = setTimeout(() => demora.abort(), Math.max(1, this.ate - Date.now()));
    try {
      const r = await this.#fetch(this.config.url, { method: 'GET', headers: { accept: 'text/event-stream' }, signal: AbortSignal.any([vida, demora.signal]) });
      if (!r.ok || !r.headers.get('content-type')?.includes('event-stream')) { solta(r); throw this.#falha(tr`HTTP ${r.status} ao abrir o SSE`, { status: r.status }); }
      const fluxo = sse(r.body);
      const { value } = await fluxo.next();
      if (value?.evento !== 'endpoint') throw this.#falha(tr`o SSE não informou o endereço de envio`);
      const alvo = new URL(value.dados, this.config.url);
      // Os cabeçalhos de autorização vão junto: outra origem não os recebe.
      if (alvo.origin !== new URL(this.config.url).origin) throw this.#falha(tr`o SSE apontou para outra origem`);
      this.endpoint = alvo.href;
      (async () => {
        try { for await (const e of fluxo) { const m = le(e.dados); if (m) this.#recebe(m); } } catch { /* conexão caiu */ }
        if (!vida.aborted) this.#morreu(tr`o fluxo SSE terminou`);
      })();
    } finally { clearTimeout(relogio); }
  }

  // ----- transporte -----

  async #fetch(url, init, repetiu = false) {
    const { headers = {}, bearer_token_env_var: variavel } = this.config;
    const cab = {};
    const poe = (o) => { for (const [k, v] of Object.entries(o ?? {})) cab[k.toLowerCase()] = v; };
    poe(headers);
    if (variavel && process.env[variavel]) poe({ authorization: `Bearer ${process.env[variavel]}` });
    const login = await this.ctx.autoriza?.cabecalhos(this.nome, this.config);
    if (login?.authorization) { poe(login); this.#segredos.add(login.authorization.replace(/^\w+ +/, '')); }
    poe(init.headers);
    let r;
    try {
      r = await fetch(url, { ...init, headers: cab, redirect: 'manual' });
      // Só segue dentro da mesma origem: cabeçalho com segredo não pode ir para outro servidor.
      const destino = [307, 308].includes(r.status) && new URL(r.headers.get('location') ?? '', url);
      if (destino && destino.origin === new URL(url).origin) { solta(r); r = await fetch(destino, { ...init, headers: cab, redirect: 'error' }); }
    } catch (e) {
      throw this.#falha(tr`sem conexão (${e.cause?.code ?? e.cause?.message ?? e.message})`);
    }
    if (r.status !== 401 && r.status !== 403) return r;
    const renovou = !repetiu && await this.ctx.autoriza?.falhou(this.nome, this.config, r);
    solta(r);
    if (renovou) return this.#fetch(url, init, true);
    throw this.#falha(tr`HTTP ${r.status}: precisa de login (newcodex mcp login ${this.nome})`, { login: true, status: r.status });
  }

  /** Manda uma mensagem. Por Streamable HTTP, também lê a resposta que vem no mesmo pedido. */
  async #escreve(m, sinal, extras) {
    if (this.processo) return void this.processo.stdin.write(`${JSON.stringify(m)}\n`);
    if (!this.config.url) throw this.#falha(tr`sem conexão`);
    const cab = { 'content-type': 'application/json', accept: 'application/json, text/event-stream' };
    if (this.endpoint) { /* HTTP+SSE antigo: sem cabeçalhos de protocolo */ } else if (this.era === 'nova') {
      Object.assign(cab, { 'mcp-protocol-version': NOVA, 'mcp-method': m.method }, extras);
      const alvo = m.params?.name ?? m.params?.uri;
      if (alvo !== undefined) cab['mcp-name'] = cabe(String(alvo));
    } else {
      if (this.versao) cab['mcp-protocol-version'] = this.versao;
      if (this.sessao) cab['mcp-session-id'] = this.sessao;
    }
    const r = await this.#fetch(this.endpoint ?? this.config.url, { method: 'POST', headers: cab, body: JSON.stringify(m), signal: sinal });
    if (m.method === 'initialize' && r.ok) this.sessao = r.headers.get('mcp-session-id') ?? undefined;
    if (!r.ok) {
      const erro = le(await r.text().catch(() => ''))?.error;
      throw this.#falha(`HTTP ${r.status}${erro?.message ? `: ${texto(erro.message, 300)}` : ''}`, { status: r.status, codigo: erro?.code, dados: erro?.data });
    }
    if (this.endpoint || m.id === undefined || m.method === undefined) return void solta(r);
    if (r.headers.get('content-type')?.includes('event-stream')) {
      // ponytail: sem retomar por Last-Event-ID (2025-11-25); fluxo que cai perde a chamada. E o progresso não renova o prazo.
      for await (const e of sse(r.body)) {
        const resposta = le(e.dados);
        if (resposta) this.#recebe(resposta);
        if (resposta?.id === m.id && !resposta.method) return;
      }
    } else {
      const resposta = await r.json().catch(() => undefined);
      if (resposta) this.#recebe(resposta);
    }
    if (this.#pendentes.has(m.id)) throw this.#falha(tr`o servidor encerrou sem responder`);
  }

  #meta() {
    return { 'io.modelcontextprotocol/protocolVersion': NOVA, 'io.modelcontextprotocol/clientInfo': CLIENTE, 'io.modelcontextprotocol/clientCapabilities': this.#elicitacao() };
  }

  #elicitacao() { return this.ctx.pergunta ? { elicitation: { form: {}, url: {} } } : {}; }

  pede(method, params = {}, { sinal, prazo = this.prazoPartida, progresso, extras } = {}) {
    const id = ++this.#id;
    const nova = this.era === 'nova';
    const meta = { ...(nova && this.#meta()), ...(progresso && { progressToken: id }) };
    const corpo = { jsonrpc: '2.0', id, method, params: Object.keys(meta).length ? { ...params, _meta: meta } : params };
    prazo = Math.max(1, prazo);
    const relogio = AbortSignal.timeout(prazo);
    const limite = AbortSignal.any([sinal, this.#vida.signal, relogio].filter(Boolean));
    return new Promise((ok, erro) => {
      if (sinal?.aborted) return erro(new Error('interrompido'));
      const fim = (fn) => (x) => { limite.removeEventListener('abort', aborta); this.#pendentes.delete(id); fn(x); };
      const aborta = () => {
        fim(erro)(sinal?.aborted ? new Error('interrompido') : this.#falha(relogio.aborted ? tr`não respondeu em ${Math.round(prazo / 100) / 10}s` : tr`a conexão foi fechada`));
        // Por Streamable HTTP novo, fechar o fluxo já cancela; nos outros é preciso avisar.
        if (this.#vida.signal.aborted || method === 'initialize' || method === 'server/discover' || (this.transporte === 'http' && nova)) return;
        this.#escreve({ jsonrpc: '2.0', method: 'notifications/cancelled', params: { requestId: id, ...(nova && { _meta: this.#meta() }) } }, AbortSignal.timeout(5000)).catch(() => {});
      };
      if (limite.aborted) return aborta();
      limite.addEventListener('abort', aborta, { once: true });
      this.#pendentes.set(id, { ok: fim(ok), erro: fim(erro), progresso });
      this.#escreve(corpo, limite, extras).catch((e) => this.#pendentes.get(id)?.erro(e.message.startsWith('MCP ') ? e : this.#falha(e.message)));
    });
  }

  // ----- o que o servidor manda -----

  #recebe(m) {
    if (!m || typeof m !== 'object') return;
    if (typeof m.method !== 'string') {
      const p = this.#pendentes.get(m.id);
      if (!p) return;
      if (m.error) p.erro(this.#falha(texto(m.error.message, 1000) || tr`erro ${m.error.code}`, { codigo: m.error.code, dados: m.error.data }));
      else p.ok(m.result && typeof m.result === 'object' ? m.result : {});
    } else if (m.id !== undefined) this.#responde(m);
    else this.#notificacao(m.method, m.params ?? {});
  }

  async #responde({ id, method, params }) {
    if (this.era === 'nova') return; // 2026-07-28 não tem pedido do servidor, e por stdio nem podemos responder
    const meu = new AbortController();
    this.#pedidosDoServidor.set(id, meu);
    let resposta;
    try {
      const sinal = AbortSignal.any([this.#vida.signal, meu.signal, ...this.#chamadas]);
      resposta = { result: method === 'ping' ? {} : await this.#atende({ method, params }, sinal) };
    } catch (e) {
      resposta = { error: { code: e.codigo ?? -32603, message: e.codigo ? e.message : 'client error' } };
    }
    this.#pedidosDoServidor.delete(id);
    if (!meu.signal.aborted) this.#escreve({ jsonrpc: '2.0', id, ...resposta }, AbortSignal.timeout(10_000)).catch(() => {});
  }

  async #atende({ method, params = {} } = {}, sinal) {
    if (method === 'roots/list') return { roots: [{ uri: pathToFileURL(this.ctx.pasta).href, name: path.basename(this.ctx.pasta) }] };
    if (method !== 'elicitation/create') throw Object.assign(new Error('not supported'), { codigo: -32601 });
    const modo = params.mode ?? 'form';
    const url = modo === 'url' && URL.canParse(params.url) ? new URL(params.url) : undefined;
    if (!this.ctx.pergunta || (modo !== 'form' && !/^https?:$/.test(url?.protocol))) return { action: 'decline' };
    const pedido = { modo, mensagem: this.esconde(texto(params.message)), ...(url ? { url: url.href } : { esquema: params.requestedSchema ?? { type: 'object', properties: {} } }) };
    let r;
    try { r = await this.ctx.pergunta(this.nome, pedido, sinal); } catch { /* fechar a pergunta é cancelar */ }
    const action = ['accept', 'decline'].includes(r?.action) ? r.action : 'cancel';
    return { action, ...(action === 'accept' && modo === 'form' && { content: r.content ?? {} }) };
  }

  #notificacao(method, params) {
    const lista = method.match(/^notifications\/(tools|resources|prompts)\/list_changed$/)?.[1];
    if (lista) return this.#mudou(lista);
    if (method === 'notifications/cancelled') return this.#pedidosDoServidor.get(params.requestId)?.abort();
    if (method === 'notifications/progress') {
      const p = this.#pendentes.get(params.progressToken);
      if (!p?.progresso) return;
      const t = texto(params.message, 300) || [params.progress, params.total].filter((n) => typeof n === 'number').join('/');
      try { p.progresso(this.esconde(t)); } catch { /* tela não derruba a chamada */ }
    }
    if (method === 'notifications/message' && !['debug', 'info', 'notice'].includes(params.level)) {
      this.#avisa(typeof params.data === 'string' ? params.data : JSON.stringify(params.data ?? ''));
    }
  }

  #mudou(tipo) {
    if (this.#sujos.has(tipo)) return;
    this.#sujos.add(tipo);
    this.#fila = this.#fila.then(async () => {
      this.#sujos.delete(tipo);
      this.ate = Date.now() + this.prazoPartida;
      await this.lista(tipo);
      this.ctx.mudou();
    }).catch((e) => this.#avisa(e.message));
  }

  /** Fluxo longo de avisos de mudança: `subscriptions/listen` no novo, GET no antigo. */
  async #escuta() {
    const vida = this.#vida.signal;
    const nova = this.era === 'nova';
    const filtro = Object.fromEntries(['tools', 'prompts', 'resources'].filter((t) => this.capacidades?.[t]?.listChanged).map((t) => [`${t}ListChanged`, true]));
    if (this.endpoint || (nova && !Object.keys(filtro).length) || (!nova && this.processo)) return; // nesses casos já chegam sozinhos, ou não há o que ouvir
    const corpo = () => ({ jsonrpc: '2.0', id: ++this.#id, method: 'subscriptions/listen', params: { notifications: filtro, _meta: this.#meta() } });
    if (this.processo) return this.#escreve(corpo());
    for (let falhas = 0; falhas < 4 && !vida.aborted;) {
      const inicio = Date.now();
      try {
        const r = await this.#fetch(this.config.url, nova
          ? { method: 'POST', body: JSON.stringify(corpo()), signal: vida, headers: { 'content-type': 'application/json', accept: 'application/json, text/event-stream', 'mcp-protocol-version': NOVA, 'mcp-method': 'subscriptions/listen' } }
          : { method: 'GET', signal: vida, headers: { accept: 'text/event-stream', 'mcp-protocol-version': this.versao, ...(this.sessao && { 'mcp-session-id': this.sessao }) } });
        if (!r.ok || !r.headers.get('content-type')?.includes('event-stream')) return solta(r); // o servidor não oferece
        // Enquanto o fluxo esteve fora, uma mudança pode ter passado.
        if (falhas) for (const t of ['tools', 'resources', 'prompts']) if (this.capacidades?.[t]?.listChanged) this.#mudou(t);
        for await (const e of sse(r.body)) { const m = le(e.dados); if (m) this.#recebe(m); }
      } catch { /* caiu: tenta de novo */ }
      falhas = Date.now() - inicio > 30_000 ? 1 : falhas + 1;
      await espera(250 * 4 ** falhas, undefined, { signal: vida, ref: false }).catch(() => {});
    }
  }

  // ----- listas -----

  async #paginas(metodo, campo) {
    const itens = [];
    let cursor;
    for (let i = 0; i < PAGINAS; i++) {
      const r = await this.pede(metodo, typeof cursor === 'string' ? { cursor } : {}, { prazo: Math.max(1, this.ate - Date.now()) });
      if (Array.isArray(r[campo])) itens.push(...r[campo].filter((x) => x && typeof x === 'object'));
      cursor = r.nextCursor;
      if (typeof cursor !== 'string') break; // cursor vazio ainda é cursor
    }
    return itens;
  }

  async lista(tipo) {
    const declarado = Boolean(this.capacidades?.[tipo]);
    if (tipo === 'tools') {
      // Há servidor que não declara a capacidade e tem ferramentas: tenta sempre.
      const todas = await this.#paginas('tools/list', 'tools').catch((e) => { if (declarado || e.login) throw e; return []; });
      const { enabled_tools: so, disabled_tools: sem = [] } = this.config;
      const boas = [];
      for (const t of todas) {
        if (typeof t.name !== 'string' || (so && !so.includes(t.name)) || sem.includes(t.name)) continue;
        try {
          boas.push({ ...t, cabecalhos: this.transporte === 'http' && this.era === 'nova' ? cabecalhosDoEsquema(t.inputSchema) : [] });
        } catch (e) { this.#avisa(tr`ferramenta ${texto(t.name, 80)} ficou de fora: ${e.message}`); }
      }
      this.ferramentas = nomeia(boas, (t) => t.name);
      return;
    }
    if (!declarado) return;
    const tenta = (metodo, campo) => this.#paginas(metodo, campo).catch((e) => { if (e.codigo !== -32601) this.#avisa(e.message); return []; });
    const ordena = (l, chave) => l.filter((x) => typeof x[chave] === 'string').sort((a, b) => porTexto(a[chave], b[chave]));
    if (tipo === 'prompts') this.prompts = ordena(await tenta('prompts/list', 'prompts'), 'name');
    else {
      this.recursos = ordena(await tenta('resources/list', 'resources'), 'uri');
      this.modelos = ordena(await tenta('resources/templates/list', 'resourceTemplates'), 'uriTemplate');
    }
  }

  // ----- chamadas -----

  async garante() {
    if (this.morto || this.estado === 'desligado' || (this.estado === 'falhou' && !this.processo && !this.config?.url)) {
      await this.liga();
      this.ctx.mudou();
    }
    if (this.estado === 'falhou' || this.estado === 'desligado') throw this.#falha(this.erro || tr`desligado`);
  }

  /** Um pedido do usuário ou do modelo: atende `input_required`, sessão vencida e login. */
  async roda(metodo, params, { sinal, progresso, extras } = {}) {
    await this.garante();
    const controle = sinal ?? new AbortController().signal;
    this.#chamadas.add(controle);
    try {
      const opcoes = { sinal, progresso, extras, prazo: this.prazoChamada };
      let volta = {};
      let renovou = false;
      for (let i = 0; i < RODADAS; i++) {
        await this.#renovando;
        const sessao = this.sessao;
        let r;
        try {
          r = await this.pede(metodo, { ...params, ...volta }, opcoes);
        } catch (e) {
          if (e.status === 404 && sessao && !renovou) { // a sessão venceu no servidor
            renovou = true;
            // Chamadas em paralelo perdem a mesma sessão: só uma abre a nova.
            if (this.sessao === sessao) {
              this.ate = Date.now() + this.prazoPartida;
              this.#renovando ??= this.#inicializa().finally(() => { this.#renovando = undefined; });
            }
            continue;
          }
          if (e.codigo === -32042 && !renovou) { // URL elicitation de 2025-11-25
            renovou = true;
            const pedidos = Array.isArray(e.dados?.elicitations) ? e.dados.elicitations.slice(0, 5) : [];
            const respostas = [];
            for (const p of pedidos) respostas.push(await this.#atende({ method: 'elicitation/create', params: p }, sinal));
            if (respostas.length && respostas.every((x) => x.action === 'accept')) continue;
          }
          if (e.login) { this.estado = 'login'; this.erro = e.message; this.ctx.mudou(); }
          throw e;
        }
        if (this.estado === 'login') { this.estado = 'ligado'; this.erro = ''; this.ctx.mudou(); }
        if (r.resultType === undefined || r.resultType === 'complete') return r;
        if (r.resultType !== 'input_required') throw this.#falha(tr`resultado de tipo desconhecido: ${texto(r.resultType, 40)}`);
        volta = {};
        if (r.requestState !== undefined) volta.requestState = r.requestState;
        if (r.inputRequests) {
          volta.inputResponses = {};
          for (const [chave, pedido] of Object.entries(r.inputRequests)) volta.inputResponses[chave] = await this.#atende(pedido, sinal);
        } else await espera(100 * i, undefined, { signal: sinal });
        sinal?.throwIfAborted();
      }
      throw this.#falha(tr`o servidor pediu dados vezes demais`);
    } finally { this.#chamadas.delete(controle); }
  }

  async chama(nome, args, sinal, aoProgredir, repetiu = false) {
    await this.garante();
    const t = this.ferramentas.get(nome);
    if (!t) throw new Error(`unknown tool: mcp_${this.nome}.${nome}`);
    const extras = {};
    for (const { nome: h, caminho } of t.cabecalhos) {
      const v = caminho.reduce((o, k) => o?.[k], args);
      if (['string', 'boolean'].includes(typeof v) || Number.isSafeInteger(v)) extras[`mcp-param-${h.toLowerCase()}`] = cabe(String(v));
    }
    const progresso = aoProgredir ?? (this.ctx.avisa && ((x) => this.#avisa(x)));
    let r;
    try {
      r = await this.roda('tools/call', { name: t.name, arguments: args }, { sinal, progresso, extras });
    } catch (e) {
      if (e.codigo !== -32020 || repetiu) throw e;
      this.ate = Date.now() + this.prazoPartida;
      await this.lista('tools'); // o esquema mudou: os cabeçalhos pedidos são outros
      return this.chama(nome, args, sinal, aoProgredir, true);
    }
    const partes = (Array.isArray(r.content) ? r.content : []).map(parte);
    if (r.structuredContent !== undefined && !partes.some((p) => p.text)) partes.push(entrada(JSON.stringify(r.structuredContent)));
    if (r.isError) throw new Error(this.esconde(partes.map((p) => p.text).filter(Boolean).join('\n') || 'the tool failed'));
    return junta(partes);
  }
}

// ---------- todos ----------

/**
 * Liga todos em paralelo e nunca rejeita: servidor que falha vira aviso e não atrapalha os outros.
 * `autoriza` cuida do login HTTP; `pergunta` atende elicitation; `avisa` recebe log e progresso.
 */
export async function conecta(config = {}, { pasta = process.cwd(), autoriza, pergunta, avisa } = {}) {
  let porNamespace = new Map();
  let fechado = false;
  const obj = {
    avisos: [],
    aoMudar: undefined,
    tem: (namespace) => porNamespace.has(namespace),
    le: (namespace, nome) => porNamespace.get(namespace)?.ferramentas.get(nome)?.annotations?.readOnlyHint === true,
    /** Devolve texto, ou uma lista de partes quando vem imagem. */
    async chama(namespace, nome, args, sinal, aoProgredir) {
      const s = porNamespace.get(namespace);
      if (!s || fechado) throw new Error(`unknown tool: ${namespace}.${nome}`);
      return s.chama(nome, args, sinal, aoProgredir);
    },
    recursos: () => todos.flatMap((s) => s.recursos.map((r) => ({ servidor: s.nome, uri: r.uri, nome: texto(r.title ?? r.name, 200), descricao: texto(r.description), tipo: texto(r.mimeType, 100) }))),
    modelosDeRecurso: () => todos.flatMap((s) => s.modelos.map((r) => ({ servidor: s.nome, uriTemplate: r.uriTemplate, nome: texto(r.title ?? r.name, 200), descricao: texto(r.description) }))),
    prompts: () => todos.flatMap((s) => s.prompts.map((p) => ({
      servidor: s.nome, nome: p.name, descricao: texto(p.description),
      argumentos: (Array.isArray(p.arguments) ? p.arguments : []).filter((a) => typeof a?.name === 'string').map((a) => ({ name: a.name, description: texto(a.description), required: a.required === true })),
    }))),
    async leRecurso(servidor, uri, sinal) {
      const r = await acha(servidor).roda('resources/read', { uri }, { sinal });
      return junta((Array.isArray(r.contents) ? r.contents : []).map(recurso));
    },
    async prompt(servidor, nome, args = {}, sinal) {
      const r = await acha(servidor).roda('prompts/get', { name: nome, arguments: args }, { sinal });
      const mensagens = Array.isArray(r.messages) ? r.messages : [];
      return junta(mensagens.flatMap((m) => {
        const p = parte(m?.content);
        return mensagens.length > 1 && p.text !== undefined ? [entrada(`[${m.role === 'assistant' ? 'assistant' : 'user'}]\n${p.text}`)] : [p];
      }));
    },
    async religa(nome) {
      if (fechado) return;
      const s = acha(nome);
      await s.liga();
      monta();
      obj.aoMudar?.();
    },
    fecha() { fechado = true; for (const s of todos) s.fecha(); },
  };

  const ctx = {
    pasta: path.resolve(pasta), autoriza, pergunta, avisa,
    fechado: () => fechado,
    mudou() {
      if (fechado) return;
      monta();
      try { obj.aoMudar?.(); } catch { /* erro da tela não derruba o MCP */ }
    },
  };
  const todos = Object.entries(config ?? {}).sort(([a], [b]) => porTexto(a, b)).map(([nome, c]) => new Servidor(nome, c, ctx));
  const namespaces = nomeia(todos, (s) => s.nome);

  const acha = (nome) => {
    const s = todos.find((x) => x.nome === nome);
    if (!s) throw new Error(tr`servidor MCP desconhecido: ${limpa(nome)}`);
    return s;
  };

  function monta() {
    porNamespace = new Map();
    for (const [n, s] of namespaces) if (s.ferramentas.size && s.original?.enabled !== false) porNamespace.set(`mcp_${n}`, s);
    obj.servidores = todos.map((s) => ({
      nome: s.nome, estado: s.estado, erro: s.erro, instrucoes: s.instrucoes, versao: s.versao, transporte: s.transporte,
      ferramentas: [...s.ferramentas].map(([nome, t]) => ({ nome, descricao: texto(t.description), le: t.annotations?.readOnlyHint === true })),
      recursos: s.recursos.length, prompts: s.prompts.length,
    }));
    obj.resumo = todos.filter((s) => s.estado === 'ligado').map((s) => tr`${limpa(s.nome)}: ${s.ferramentas.size} ferramentas`);
    obj.instrucoes = todos.filter((s) => s.estado === 'ligado' && s.instrucoes).map((s) => `Instructions from the MCP server "${s.nome}":\n${s.instrucoes}`).join('\n\n');
    obj.esquema = [...porNamespace].map(([name, s]) => ({
      type: 'namespace', name, description: `Tools from the user's MCP server "${s.nome}".`,
      tools: [...s.ferramentas].map(([n, t]) => ({
        type: 'function', name: n, description: String(t.description ?? '').slice(0, 2000), strict: false,
        parameters: t.inputSchema && typeof t.inputSchema === 'object' ? t.inputSchema : { type: 'object', properties: {} },
      })),
    }));
  }

  await Promise.all(todos.map((s) => s.liga()));
  for (const s of todos) {
    if (s.estado === 'falhou') obj.avisos.push(limpa(tr`MCP ${s.nome} ficou de fora: ${s.erro}`));
    if (s.estado === 'login') obj.avisos.push(limpa(tr`MCP ${s.nome} pede login: rode "newcodex mcp login ${s.nome}"`));
  }
  monta();
  return obj;
}
