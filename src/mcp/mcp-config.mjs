// Configuração de servidores MCP: config.json, .mcp.json do projeto (com aprovação), importação e `newcodex mcp`.
import { createHash } from 'node:crypto';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { limpa } from '../ferramentas/ferramentas.mjs';
import { PASTA, gravaJson, leJson } from '../provedores/auth.mjs';
import { tr } from '../idioma.mjs';

const APROVADOS = 'mcp-aprovados.json';
const NOME = /^(?!(__proto__|constructor|prototype)$)[\w.-]{1,64}$/;
const VARIAVEL = /\$\{([A-Za-z_]\w*)(?::-([^}]*))?\}/g;
// Variáveis que mudam QUE código o processo carrega: o valor fica oculto, então o nome precisa de alerta.
const PERIGOSAS = /^(PATH|PATHEXT|COMSPEC|NODE_OPTIONS|NODE_PATH|LD_.*|DYLD_.*|PYTHON.*|PERL5.*|RUBYOPT|JAVA_TOOL_OPTIONS|NPM_CONFIG_.*|PIP_.*|UV_.*|BASH_ENV|GIT_.*)$/i;
const SEGREDO = /(token|secret|passw(or)?d|senha|api[-_]?key|apikey|auth|credential|^--?key$)/i;

export const expande = (s, env = process.env) => String(s).replace(VARIAVEL, (_, v, padrao) => env[v] || (padrao ?? ''));

const ehObjeto = (v) => v !== null && typeof v === 'object' && !Array.isArray(v);
const textos = (v) => Array.isArray(v) && v.every((x) => typeof x === 'string');
const mapa = (v) => ehObjeto(v) && Object.values(v).every((x) => typeof x === 'string');

/** Só os campos conhecidos passam: nada que o usuário não veja no resumo muda o comportamento. */
export function valida(c) {
  if (!ehObjeto(c)) throw new Error(tr`não é um objeto`);
  const r = {};
  const copia = (chave, serve) => {
    if (c[chave] === undefined) return;
    if (!serve(c[chave])) throw new Error(tr`campo "${chave}" inválido`);
    r[chave] = c[chave];
  };
  const texto = (v) => typeof v === 'string' && v !== '';
  for (const k of ['command', 'cwd', 'url', 'bearer_token_env_var', 'oauth_client_id']) copia(k, texto);
  copia('type', (v) => ['stdio', 'http', 'streamable-http', 'sse'].includes(v));
  copia('args', textos);
  copia('env', mapa);
  copia('headers', mapa);
  copia('enabled', (v) => typeof v === 'boolean');
  for (const k of ['enabled_tools', 'disabled_tools', 'scopes']) copia(k, textos);
  for (const k of ['startup_timeout_sec', 'tool_timeout_sec', 'oauth_callback_port']) copia(k, (v) => typeof v === 'number' && v > 0 && v <= 86_400);
  if (ehObjeto(c.oauth)) {
    const id = c.oauth.client_id ?? c.oauth.clientId;
    const porta = c.oauth.callback_port ?? c.oauth.callbackPort;
    if (texto(id)) r.oauth_client_id = id;
    if (Number.isInteger(porta) && porta > 0 && porta < 65536) r.oauth_callback_port = porta;
  }
  if (!r.command === !r.url) throw new Error(tr`precisa de "command" ou de "url" (um só)`);
  // "\", espaço e controle são reescritos ao interpretar a URL: o usuário veria um endereço e ligaria em outro.
  if (r.url && (/[\\\s\p{C}]/u.test(r.url) ||!/^(https?:\/\/|\$\{)/i.test(r.url))) throw new Error(tr`"url" inválida`);
  return r;
}

export const escapa = (s) => s.replace(/[\p{C}\p{Z}]/gu, (ch) => (ch === ' ' ? ch : [...Array(ch.length)].map((_, i) => `\\u${ch.charCodeAt(i).toString(16).padStart(4, '0')}`).join('')));
const aspas = (s) => (/^[\w@%+=:,./\\-]+$/.test(s) ? s : escapa(JSON.stringify(s)));
const nomes = (o) => Object.keys(o).map(aspas).join(', ');

/** URL sem usuário, senha nem valores da query. */
function mostraUrl(url) {
  let u = url;
  // Modelo com ${VAR} fica como foi escrito: interpretar esconderia o que as variáveis vão formar.
  if (!u.includes('${')) try { const n = new URL(u); n.hash = ''; u = n.href; } catch { /* mostra como está */ }
  return escapa(u.replace(/\/\/[^/?#]*@/, '//…@')
    .replace(/\?(.*)$/, (_, q) => `?${q.split('&').map((p) => (p.includes('=') ? `${p.split('=')[0]}=…` : '…')).join('&')}`));
}

/** Esconde o valor de `--token x`, `--api-key=x`, cabeçalho Authorization e query de URL. */
const mascara = (args) => args.map((a, i) => {
  if (/^https?:\/\//i.test(a)) return mostraUrl(a);
  if (/^[\w-]*(authorization|token|key|secret|cookie)[\w-]*\s*:/i.test(a)) return `${a.split(':')[0]}: …`;
  if(/^-/.test(args[i - 1] ?? '') && !args[i - 1].includes('=') && SEGREDO.test(args[i - 1]) && !a.startsWith('-')) return '…';
  const [chave, ...valor] = a.split('=');
  return valor.length && SEGREDO.test(chave) ? `${chave}=…` : a;
});

/** O que o usuário lê para decidir. Na aprovação (`oculta: false`) o comando aparece inteiro. */
export function resumo(config, { oculta = true } = {}) {
  const c = config ?? {};
  const args = Array.isArray(c.args) ? c.args.map(String) : [];
  const linhas = [c.url ? tr`acessa ${mostraUrl(String(c.url))}`
    : tr`executa: ${[String(c.command), ...(oculta ? mascara(args) : args)].map(aspas).join(' ').replaceAll('"…"', '…')}`];
  if (c.type === 'sse') linhas.push(tr`transporte: SSE antigo`);
  if (c.cwd) linhas.push(tr`na pasta: ${aspas(String(c.cwd))}`);
  if (c.env && Object.keys(c.env).length) {
    linhas.push(tr`define as variáveis: ${nomes(c.env)}`);
    const ruins = Object.keys(c.env).filter((k) => PERIGOSAS.test(k));
    if (ruins.length) linhas.push(tr`ATENÇÃO: ${ruins.map(aspas).join(', ')} pode trocar o código que é executado`);
  }
  if (c.headers && Object.keys(c.headers).length) linhas.push(tr`cabeçalhos: ${nomes(c.headers)}`);
  const usa = [...new Set([...JSON.stringify(c).matchAll(VARIAVEL)].map((m) => m[1]))];
  if (usa.length) linhas.push(tr`lê do seu ambiente: ${usa.join(', ')}`);
  if (c.bearer_token_env_var) linhas.push(tr`envia ao servidor o valor da variável ${aspas(String(c.bearer_token_env_var))}`);
  return limpa(linhas.join('\n'));
}

export const estavel = (v) => (Array.isArray(v) ? v.map(estavel) : ehObjeto(v) ? Object.fromEntries(Object.keys(v).sort().map((k) => [k, estavel(v[k])])) : v);

/** Pastas do projeto, da raiz do repositório até a atual; sem repositório, só a atual. */
export function pastasDoProjeto(pasta) {
  const lista = [];
  for (let p = path.resolve(pasta); ; p = path.dirname(p)) {
    lista.push(p);
    if (fs.existsSync(path.join(p, '.git'))) return lista.reverse();
    if (path.dirname(p) === p) return [lista[0]];
  }
}

export function configMcp({ pasta = process.cwd(), casa = os.homedir(), global } = {}) {
  const servidores = { ...global };
  const avisos = [];
  const projeto = new Map(); // o .mcp.json mais próximo vence
  let aprovados = {};
  try { aprovados = leJson(path.join(casa, '.newcodex', APROVADOS)); } catch (e) { avisos.push(e.message); }

  for (const dir of pastasDoProjeto(pasta)) {
    const arquivo = path.join(dir, '.mcp.json');
    let lidos;
    let real;
    try {
      real = fs.realpathSync(arquivo);
      lidos = JSON.parse(fs.readFileSync(real, 'utf8').replace(/^\uFEFF/, '')).mcpServers;
      if (!ehObjeto(lidos)) throw new Error(tr`falta o objeto "mcpServers"`);
    } catch (e) {
      // A mensagem do JSON.parse cita trechos do arquivo, que pode ter segredo.
      if (e.code !== 'ENOENT') avisos.push(tr`${limpa(arquivo)} ignorado: ${e instanceof SyntaxError ? tr`JSON inválido` : limpa(e.message)}`);
      continue;
    }
    for (const [nome, bruto] of Object.entries(lidos)) {
      try {
        if (!NOME.test(nome)) throw new Error(tr`nome inválido (use letras, números, ".", "_" e "-")`);
        const config = valida(bruto);
        const chave = createHash('sha256').update(JSON.stringify([real, nome, estavel(config)])).digest('hex');
        projeto.set(nome, { config, chave, dir, arquivo });
      } catch (e) {
        avisos.push(tr`Servidor MCP ${aspas(nome)} de ${limpa(arquivo)} ignorado: ${e.message}`);
      }
    }
  }

  const pendentes = [];
  for (const [nome, { config, chave, dir, arquivo }] of projeto) {
    if (aprovados[chave] === false) continue;
    const rodando = config.cwd ? { ...config, cwd: path.resolve(dir, config.cwd) } : config;
    if (aprovados[chave] === true) { servidores[nome] = rodando; continue; }
    const troca = global && Object.hasOwn(global, nome) ? tr`\nATENÇÃO: substitui o seu servidor de mesmo nome` : '';
    pendentes.push({ nome, config: rodando, chave, resumo: tr`${resumo(config, { oculta: false })}\ndefinido em ${escapa(arquivo)}${troca}` });
  }
  return { servidores, pendentes, avisos };
}

export function aprova(chave, sim, { arquivo = path.join(PASTA, APROVADOS) } = {}) {
  gravaJson(arquivo, { ...leJson(arquivo), [chave]: sim === true });
}

// ---- TOML: o bastante para [mcp_servers.*]; o resto do arquivo só precisa ser pulado sem se perder. ----

function leToml(fonte) {
  const s = fonte.replace(/^\uFEFF/, '').replace(/\r\n/g, '\n');
  const raiz = Object.create(null);
  const ruins = new Map(); // servidor -> linha do primeiro trecho não entendido
  let i = 0;
  const casa = (re) => { re.lastIndex = i; const m = re.exec(s); if (m) i = re.lastIndex; return m; };
  const vazio = (linhas) => casa(linhas ? /(?:\s|#[^\n]*)*/y : /[ \t]*(?:#[^\n]*)?/y);
  const exige = (c) => { if (s[i] !== c) throw new Error('sintaxe'); i++; };
  const ESCAPES = { b: '\b', t: '\t', n: '\n', f: '\f', r: '\r', '"': '"', '\\': '\\' };
  const desescapa = (t) => t.replace(/\\(?:u([\da-fA-F]{4})|U([\da-fA-F]{8})|\s*\n\s*|(.))/g, (_, a, b, c) => {
    if (a || b) return String.fromCodePoint(parseInt(a || b, 16));
    if (c === undefined) return '';
    if (!(c in ESCAPES)) throw new Error('escape');
    return ESCAPES[c];
  });
  const texto = () => {
    let m;
    if ((m = casa(/"""\n?((?:\\[\s\S]|(?!""")[^\\])*)"""/y))) return desescapa(m[1]);
    if ((m = casa(/'''\n?([\s\S]*?)'''/y))) return m[1];
    if ((m = casa(/"((?:\\.|[^"\\\n])*)"/y))) return desescapa(m[1]);
    if ((m = casa(/'([^'\n]*)'/y))) return m[1];
    return undefined;
  };
  const caminho = () => {
    const partes = [];
    do {
      vazio(false);
      const p = texto() ?? casa(/[A-Za-z0-9_-]+/y)?.[0];
      if (p === undefined) throw new Error('chave');
      partes.push(p);
      vazio(false);
    } while (casa(/\./y));
    return partes;
  };
  const desce = (obj, partes) => partes.reduce((o, p) => {
    o[p] ??= Object.create(null);
    if (!ehObjeto(o[p])) throw new Error(tr`chave repetida`);
    return o[p];
  }, obj);
  const par = (obj) => {
    const partes = caminho();
    exige('=');
    vazio(false);
    const chave = partes.pop();
    desce(obj, partes)[chave] = valor();
  };
  const valor = () => {
    const t = texto();
    if (t !== undefined) return t;
    if (casa(/\[/y)) {
      const lista = [];
      for (;;) {
        vazio(true);
        if (casa(/\]/y)) return lista;
        lista.push(valor());
        vazio(true);
        if (!casa(/,/y)) { exige(']'); return lista; }
      }
    }
    if (casa(/\{/y)) {
      const obj = Object.create(null);
      vazio(true);
      if (casa(/\}/y)) return obj;
      do { vazio(true); par(obj); vazio(true); } while (casa(/,/y));
      exige('}');
      return obj;
    }
    const m = casa(/(true|false|[+-]?\d[\d_]*(?:\.\d[\d_]*)?(?:[eE][+-]?\d+)?)(?=[ \t]*(?:[\n,\]}#]|$))/y);
    if (!m) throw new Error('valor');
    return m[1] === 'true' ? true : m[1] === 'false' ? false : Number(m[1].replaceAll('_', ''));
  };

  let tabela = raiz;
  let onde = [];
  while (vazio(true), i < s.length) {
    let chaves = onde;
    try {
      if (casa(/\[/y)) {
        const lista = casa(/\[/y);
        tabela = Object.create(null);
        onde = chaves = [];
        onde = chaves = caminho();
        exige(']');
        if (lista) exige(']');
        else tabela = desce(raiz, onde);
      } else {
        const antes = i;
        try { chaves = [...onde, ...caminho()]; } finally { i = antes; }
        par(tabela);
      }
      vazio(false);
      if (i < s.length) exige('\n');
    } catch {
      if (chaves[0] === 'mcp_servers' && chaves[1] !== undefined && !ruins.has(chaves[1])) ruins.set(chaves[1], s.slice(0, i).split('\n').length);
      casa(/[^\n]*/y);
    }
  }
  return { raiz, ruins };
}

function doCodex(t, avisa) {
  const c = {};
  const conhecidos = ['command', 'args', 'env', 'cwd', 'url', 'bearer_token_env_var', 'enabled', 'enabled_tools',
    'disabled_tools', 'startup_timeout_sec', 'tool_timeout_sec', 'scopes'];
  for (const [k, v] of Object.entries(t)) {
    if (conhecidos.includes(k)) c[k] = ehObjeto(v) ? { ...v } : v;
    else if (k === 'http_headers' && mapa(v)) c.headers = { ...c.headers, ...v };
    else if (k === 'env_http_headers' && mapa(v)) c.headers = { ...c.headers, ...Object.fromEntries(Object.entries(v).map(([h, x]) => [h, `\${${x}}`])) };
    else if (k === 'oauth' && ehObjeto(v)) {
      c.oauth = { client_id: v.client_id };
      for (const x of Object.keys(v)) if (x !== 'client_id') avisa(`oauth.${x}`);
    } else avisa(k); // inclui env_vars: o ambiente já é herdado
  }
  return valida(c);
}

/** Servidores que o usuário já tem no Codex e no Claude Code. `.avisos` na lista diz o que ficou de fora. */
export function importaveis({ casa = os.homedir() } = {}) {
  const lista = [];
  const avisos = lista.avisos = [];
  const poe = (origem, nome, monta) => {
    try {
      if (!NOME.test(nome)) throw new Error(tr`nome inválido`);
      const config = monta();
      lista.push({ nome, config, origem, resumo: resumo(config) });
    } catch (e) {
      avisos.push(tr`${origem}: servidor ${aspas(nome)} ignorado (${e.message})`);
    }
  };
  const tenta = (arquivo, fn) => {
    try {
      fn(fs.readFileSync(path.join(casa, ...arquivo), 'utf8'));
    } catch (e) {
      if (e.code !== 'ENOENT') avisos.push(tr`Não consegui ler ${arquivo.join('/')}${e.code ? ` (${e.code})` : ''}`);
    }
  };
  tenta(['.codex', 'config.toml'], (fonte) => {
    const { raiz, ruins } = leToml(fonte);
    for (const [nome, linha] of ruins) avisos.push(tr`Codex: servidor ${aspas(nome)} ignorado (não entendi a linha ${linha})`);
    for (const [nome, t] of Object.entries(raiz.mcp_servers ?? {})) {
      if (ruins.has(nome) || !ehObjeto(t)) continue;
      poe('Codex', nome, () => doCodex(t, (k) => avisos.push(tr`Codex: ${aspas(nome)}: chave ${aspas(k)} não importada`)));
    }
  });
  tenta(['.claude.json'], (fonte) => {
    for (const [nome, c] of Object.entries(JSON.parse(fonte.replace(/^\uFEFF/, '')).mcpServers ?? {})) poe('Claude Code', nome, () => valida(c));
  });
  return lista;
}

// ---- newcodex mcp ----

const USO = () => tr`Uso: newcodex mcp
  list
  add <nome> [--env K=V] -- <comando> [argumentos]
  add <nome> --url <https://...> [--header "K: v"] [--bearer-token-env-var X] [--oauth-client-id ID]
  remove <nome>
  login <nome> | logout <nome>
  import [<nome>... | --all]`;

function leAdd(args) {
  const [nome, ...resto] = args;
  const c = {};
  while (resto.length) {
    const opcao = resto.shift();
    if (opcao === '--') {
      [c.command, ...c.args] = resto.splice(0);
      break;
    }
    const v = resto.shift();
    if (v === undefined) throw new Error(tr`Falta o valor de ${limpa(opcao)}.\n${USO()}`);
    if (opcao === '--url') c.url = v;
    else if (opcao === '--bearer-token-env-var') c.bearer_token_env_var = v;
    else if (opcao === '--oauth-client-id') c.oauth_client_id = v;
    else if (opcao === '--env' && v.indexOf('=') > 0) (c.env ??= {})[v.slice(0, v.indexOf('='))] = v.slice(v.indexOf('=') + 1);
    else if (opcao === '--header' && v.indexOf(':') > 0) (c.headers ??= {})[v.slice(0, v.indexOf(':')).trim()] = v.slice(v.indexOf(':') + 1).trim();
    // Não repete o valor: pode ser um segredo digitado no formato errado.
    else throw new Error(tr`Opção inválida: ${limpa(opcao)}.\n${USO()}`);
  }
  if (!nome || !NOME.test(nome)) throw new Error(tr`Nome inválido (use letras, números, ".", "_" e "-").\n${USO()}`);
  try { return [nome, valida(c)]; } catch (e) { throw new Error(tr`Servidor inválido: ${e.message}.\n${USO()}`); }
}

/** `args` são os argumentos crus depois de `mcp`. `escreve` recebe uma linha por vez, como console.log. */
export async function comandoMcp(args, { le, grava, autoriza, escreve = console.log, pasta = process.cwd(), casa = os.homedir() }) {
  const [cmd = 'list', ...resto] = args;
  const global = { ...await le() };
  const recuo = (t) => t.replace(/^/gm, '    ');
  const [nome] = resto;
  const precisaNome = () => { if (!nome) throw new Error(USO()); };

  if (cmd === 'list') {
    const { servidores, pendentes, avisos } = configMcp({ pasta, casa, global });
    avisos.forEach((a) => escreve(limpa(a)));
    for (const [n, c] of Object.entries(servidores)) {
      const estado = autoriza.estado(n);
      escreve(`${aspas(n)}${c.enabled === false ? tr` (desligado)` : ''}${estado ? tr` (login: ${estado})` : ''}\n${recuo(resumo(c))}`);
    }
    for (const p of pendentes) escreve(tr`${aspas(p.nome)} (do projeto, aguardando sua aprovação)\n${recuo(p.resumo)}`);
    if (!pendentes.length && !Object.keys(servidores).length) escreve(tr`Nenhum servidor MCP. Use "newcodex mcp add" ou "newcodex mcp import".`);
  } else if (cmd === 'add') {
    const [n, c] = leAdd(resto);
    const tinha = Object.hasOwn(global, n);
    await grava({ ...global, [n]: c });
    escreve(`${tinha ? tr`Substituído` : tr`Adicionado`}: ${n}\n${recuo(resumo(c))}`);
  } else if (cmd === 'remove') {
    precisaNome();
    if (!Object.hasOwn(global, nome)) throw new Error(tr`Não há servidor "${limpa(nome)}" na sua configuração.`);
    delete global[nome];
    await grava(global);
    if (autoriza.estado(nome)) await autoriza.sai(nome);
    escreve(tr`Removido: ${limpa(nome)}`);
  } else if (cmd === 'login') {
    precisaNome();
    const { servidores, pendentes } = configMcp({ pasta, casa, global });
    if (pendentes.some((p) => p.nome === nome)) throw new Error(tr`"${limpa(nome)}" é do projeto e ainda não foi aprovado.`);
    if (!Object.hasOwn(servidores, nome)) throw new Error(tr`Não há servidor "${limpa(nome)}".`);
    if (!servidores[nome].url) throw new Error(tr`Login só existe para servidor com "url".`);
    await autoriza.entra(nome, servidores[nome]);
    escreve(tr`Conectado: ${limpa(nome)}`);
  } else if (cmd === 'logout') {
    precisaNome();
    if (!autoriza.estado(nome)) return escreve(tr`Não há login salvo de "${limpa(nome)}".`);
    escreve(await autoriza.sai(nome) ? tr`Saiu de ${limpa(nome)}.`
      : tr`Login de ${limpa(nome)} apagado deste computador, mas o servidor não confirmou a revogação.`);
  } else if (cmd === 'import') {
    const lista = importaveis({ casa });
    lista.avisos.forEach((a) => escreve(limpa(a)));
    const todos = resto.includes('--all') || resto.includes('--todos'); // --todos: como era antes
    if (!resto.length) {
      for (const s of lista) escreve(`${s.nome} (${s.origem})${Object.hasOwn(global, s.nome) ? tr` (já existe)` : ''}\n${recuo(s.resumo)}`);
      return escreve(lista.length ? tr`Importe com "newcodex mcp import <nome>..." ou "--all".` : tr`Nada para importar.`);
    }
    for (const n of resto) if (!/^--(all|todos)$/.test(n) && !lista.some((s) => s.nome === n)) throw new Error(tr`Não achei "${limpa(n)}" para importar.`);
    for (const s of lista) {
      if (!todos && !resto.includes(s.nome)) continue;
      if (Object.hasOwn(global, s.nome)) { escreve(tr`${s.nome} já existe; mantive o seu.`); continue; }
      global[s.nome] = s.config;
      escreve(tr`Importado: ${s.nome} (${s.origem})`);
    }
    await grava(global);
  } else {
    throw new Error(USO());
  }
}
