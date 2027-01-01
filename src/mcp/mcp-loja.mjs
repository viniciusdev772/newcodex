// Achar e acrescentar um servidor MCP: os mais usados, o catálogo oficial e o que você colar, no formato de qualquer programa.
// Nada liga daqui: o resultado é uma configuração, que a pessoa lê (resumo) antes de aceitar. O mesmo de LojaMcp.kt e ConfigMcp.kt, no app.
import { palavras } from '../depura/adaptadores.mjs';
import { limpa } from '../ferramentas/ferramentas.mjs';
import { tr } from '../idioma.mjs';
import { VERSAO } from '../versao.mjs';
import { valida } from './mcp-config.mjs';

/** Os mais usados, com o endereço oficial de cada um, conferidos em 1/1/2027. O último campo: pede login pelo navegador. */
export const FAMOSOS = [
  ['github', 'GitHub', 'https://api.githubcopilot.com/mcp/', true], ['context7', 'Context7', 'https://mcp.context7.com/mcp', false], ['deepwiki', 'DeepWiki', 'https://mcp.deepwiki.com/mcp', false],
  ['grep', 'Grep.app', 'https://mcp.grep.app', false], ['sentry', 'Sentry', 'https://mcp.sentry.dev/mcp', true], ['vercel', 'Vercel', 'https://mcp.vercel.com', true], ['netlify', 'Netlify', 'https://netlify-mcp.netlify.app/mcp', true],
  ['railway', 'Railway', 'https://mcp.railway.com', true], ['cloudflare', 'Cloudflare', 'https://mcp.cloudflare.com/mcp', true], ['huggingface', 'Hugging Face', 'https://huggingface.co/mcp', false], ['mslearn', 'Microsoft Learn', 'https://learn.microsoft.com/api/mcp', false],
  ['supabase', 'Supabase', 'https://mcp.supabase.com/mcp', true], ['neon', 'Neon', 'https://mcp.neon.tech/mcp', true], ['airtable', 'Airtable', 'https://mcp.airtable.com/mcp', true], ['posthog', 'PostHog', 'https://mcp.posthog.com/mcp', true],
  ['exa', 'Exa', 'https://mcp.exa.ai/mcp', false], ['firecrawl', 'Firecrawl', 'https://mcp.firecrawl.dev/v2/mcp', false], ['tavily', 'Tavily', 'https://mcp.tavily.com/mcp', true],
  ['notion', 'Notion', 'https://mcp.notion.com/mcp', true], ['linear', 'Linear', 'https://mcp.linear.app/mcp', true], ['atlassian', 'Atlassian', 'https://mcp.atlassian.com/v1/mcp', true], ['todoist', 'Todoist', 'https://ai.todoist.net/mcp', true],
  ['clickup', 'ClickUp', 'https://mcp.clickup.com/mcp', true], ['monday', 'monday.com', 'https://mcp.monday.com/mcp', true], ['intercom', 'Intercom', 'https://mcp.intercom.com/mcp', true],
  ['figma', 'Figma', 'https://mcp.figma.com/mcp', true], ['canva', 'Canva', 'https://mcp.canva.com/mcp', true], ['webflow', 'Webflow', 'https://mcp.webflow.com/mcp', true], ['wix', 'Wix', 'https://mcp.wix.com/mcp', true],
  ['mercadopago', 'Mercado Pago', 'https://mcp.mercadopago.com/mcp', true], ['stripe', 'Stripe', 'https://mcp.stripe.com', true], ['paypal', 'PayPal', 'https://mcp.paypal.com/mcp', true],
].map(([nome, titulo, url, entra]) => ({ nome, titulo, entra, config: { url } }));

const ehObjeto = (v) => v !== null && typeof v === 'object' && !Array.isArray(v);
const lista = (v) => (Array.isArray(v) ? v : []).filter(ehObjeto);
export const nomeBom = (n) => String(n).replace(/[^\w.-]+/g, '-').replace(/^-+|-+$/g, '').slice(0, 50) || 'mcp';
const doEndereco = (url) => { const h = new URL(url).hostname; return h.split('.').filter((p) => !['mcp', 'www', 'api', 'com', 'dev', 'ai', 'io', 'app', 'net', 'org', 'co', 'server'].includes(p)).at(-1) ?? h; };
/** O nome do pacote, sem o escopo nem o "mcp". */
const doComando = (c) => {
  const p = c.slice(1).find((x) => !x.startsWith('-') && !['run', 'exec', 'dlx', 'tool', 'x'].includes(x)) ?? c[0] ?? '';
  const so = p.split(/[\\/]/).at(-1).split(/@|==/)[0];
  return so.split(/[-_]/).filter((x) => x && !['mcp', 'server'].includes(x.toLowerCase())).join('-') || so;
};

// ---------- catálogo oficial ----------

/** Um valor que a pessoa precisa dar vira `${NOME}`, lido do ambiente dela: nenhum segredo é digitado aqui nem vai para a configuração. */
function valor(nome, o, faltam) {
  const citado = (k, x) => {
    if (x.default !== undefined) return String(x.default);
    if (!x.isRequired) return '';
    const v = String(k).replace(/^-+/, '').toUpperCase().replace(/\W+/g, '_').replace(/^(?=\d)/, '_');
    faltam.set(v, limpa(String(x.description ?? '')).replace(/\s+/g, ' ').slice(0, 200));
    return `\${${v}}`;
  };
  if (o.value === undefined) return citado(nome, o);
  return Object.entries(o.variables ?? {}).reduce((t, [k, x]) => t.replaceAll(`{${k}}`, () => citado(k, { isRequired: true, ...x })), String(o.value));
}

/** npm e PyPI, que o npx e o uvx rodam. Docker e os outros ficam de fora. */
function dePacote(p) {
  const comeco = { npm: ['npx', '-y'], pypi: ['uvx'] }[p.registryType];
  if (!comeco || !p.identifier || (p.transport?.type ?? 'stdio') !== 'stdio') return null;
  const faltam = new Map();
  const args = (l) => lista(l).flatMap((a) => {
    const soNome = a.name && ['value', 'default', 'valueHint', 'format'].every((k) => a[k] === undefined) && !a.isRequired;
    if (soNome) return [a.name];
    const v = valor(a.name ?? a.valueHint ?? 'argument', a, faltam);
    return v ? [a.name, v].filter(Boolean) : [];
  });
  const env = Object.fromEntries(lista(p.environmentVariables).filter((e) => e.name).map((e) => [e.name, valor(e.name, e, faltam)]).filter(([, v]) => v));
  const alvo = p.version && p.version !== 'latest' ? `${p.identifier}@${p.version}` : p.identifier;
  return { config: { command: comeco[0], args: [...comeco.slice(1), ...args(p.runtimeArguments).filter((x) => x !== '-y'), alvo, ...args(p.packageArguments)], ...(Object.keys(env).length && { env }) }, faltam };
}

function deLonge(r) {
  if (!r.url) return null;
  const faltam = new Map();
  const headers = Object.fromEntries(lista(r.headers).filter((h) => h.name).map((h) => [h.name, valor(h.name, h, faltam)]).filter(([, v]) => v));
  return { config: { url: valor('url', { value: r.url, variables: r.variables }, faltam), ...(r.type === 'sse' && { type: 'sse' }), ...(Object.keys(headers).length && { headers }) }, faltam };
}

/** { nome, titulo, descricao, config, faltam } de um anúncio, ou null se nada dele roda aqui. Por endereço antes de por pacote. */
export function anuncio(s) {
  for (const j of [...lista(s?.remotes).map(deLonge), ...lista(s?.packages).map(dePacote)]) {
    if (!j) continue;
    let config;
    try { config = valida(j.config); } catch { continue; }
    return { nome: nomeBom(s.name.split('/').at(-1)), id: limpa(s.name), titulo: limpa(String(s.title ?? s.name)).slice(0, 120), descricao: limpa(String(s.description ?? '')).slice(0, 400), config, faltam: [...j.faltam].map(([variavel, diz]) => ({ variavel, diz })) };
  }
  return null;
}

/** Procura no catálogo oficial (https://modelcontextprotocol.io/registry). Ele diz que o servidor existe e de quem é o nome; não garante que seja bom ou seguro. */
export async function busca(texto, { sinal } = {}) {
  const url = new URL('https://registry.modelcontextprotocol.io/v0.1/servers');
  url.search = new URLSearchParams({ search: texto.trim(), version: 'latest', limit: '60' });
  const r = await fetch(url, { headers: { 'user-agent': `newcodex/${VERSAO}` }, signal: AbortSignal.any([sinal, AbortSignal.timeout(20_000)].filter(Boolean)) });
  if (!r.ok) throw new Error(tr`O catálogo de MCP respondeu HTTP ${r.status}`);
  const { servers } = await r.json();
  return lista(servers).filter((x) => (x._meta?.['io.modelcontextprotocol.registry/official']?.status ?? 'active') === 'active').flatMap((x) => anuncio(x.server) ?? []);
}

// ---------- o que você colou ----------

/** Um servidor no formato do Claude, Cursor, VS Code, Codex, Gemini, Windsurf, Zed ou OpenCode. */
function normaliza(o) {
  const dentro = ehObjeto(o.command) ? o.command : null; // Zed
  const comando = Array.isArray(o.command) ? o.command : dentro ? [dentro.path, ...(dentro.args ?? [])] : o.command ? [o.command, ...(o.args ?? [])] : null;
  const url = o.url ?? o.serverUrl ?? o.httpUrl;
  const env = o.env ?? o.environment ?? dentro?.env;
  const tirado = Object.fromEntries(Object.entries({
    ...(comando && { command: comando[0], args: comando.slice(1).map(String) }), url, type: url && o.type === 'sse' ? 'sse' : undefined, headers: url ? o.headers ?? o.http_headers : undefined, cwd: o.cwd,
    env: env && Object.keys(env).length ? Object.fromEntries(Object.entries(env).map(([k, v]) => [k, String(v)])) : undefined,
    enabled_tools: o.enabled_tools ?? o.includeTools, disabled_tools: o.disabled_tools ?? o.excludeTools, scopes: o.scopes, startup_timeout_sec: o.startup_timeout_sec, tool_timeout_sec: o.tool_timeout_sec,
    bearer_token_env_var: o.bearer_token_env_var, oauth_client_id: o.oauth_client_id, oauth: o.oauth, enabled: o.disabled === true || o.enabled === false ? false : undefined,
  }).filter(([, v]) => v !== undefined));
  return valida(JSON.parse(JSON.stringify(tirado).replace(/\$\{(?:env|input):([A-Za-z_]\w*)\}/g, (_, v) => `\${${v}}`))); // ${env:X} é do VS Code e do Cursor
}

function deJson(t, nome) {
  let o;
  try { o = JSON.parse(t.startsWith('"') ? `{${t.replace(/,\s*$/, '')}}` : t); } catch { throw new Error(tr`isto não é um JSON válido`); }
  const dentro = o.mcpServers ?? o.servers ?? o.mcp_servers ?? o.context_servers ?? o.mcp?.servers ?? o.mcp;
  if (!dentro && ['command', 'url', 'serverUrl', 'httpUrl'].some((k) => k in o)) {
    const config = normaliza(o);
    return [{ nome: nomeBom(nome || o.name || (config.url ? doEndereco(config.url) : doComando([config.command, ...(config.args ?? [])]))), config }];
  }
  const todos = Object.entries(dentro ?? o).filter(([, v]) => ehObjeto(v)).map(([n, v]) => ({ nome: nomeBom(n), config: normaliza(v) }));
  if (!todos.length) throw new Error(tr`não há nenhum servidor neste JSON`);
  return todos;
}

/** `claude mcp add …`, `codex mcp add …`, `gemini mcp add …`, `code --add-mcp …`, ou só o comando que abre o servidor. */
function deLinha(t, nome) {
  const uma = t.split('\n').map((l) => l.trim().replace(/^\$ /, '')).filter((l) => l && !l.startsWith('#')).map((l) => l.replace(/\\$/, '')).join(' ');
  let p;
  try { p = palavras(uma.replaceAll('${', '\u0001')).map((x) => x.replaceAll('\u0001', '${')); } catch { throw new Error(tr`cole só o comando do servidor, sem |, && ou >`); }
  const json = p.indexOf('--add-mcp');
  if (json >= 0) return deJson(p[json + 1] ?? '', nome);
  const m = p.indexOf('mcp');
  if (!(m >= 1 && m <= 3 && ['add', 'add-json'].includes(p[m + 1]))) {
    const env = {};
    while (/^\w+=/.test(p[0] ?? '')) { const [k, ...v] = p.shift().split('='); env[k] = v.join('='); }
    if (!p.length) throw new Error(tr`o comando está vazio`);
    return [{ nome: nomeBom(nome || doComando(p)), config: normaliza({ command: p[0], args: p.slice(1), env }) }];
  }
  const r = p.slice(m + 2);
  const soltas = [];
  const o = { env: {}, headers: {} };
  let comando;
  while (r.length) {
    const a = r.shift();
    const igual = a.startsWith('--') && a.includes('=') ? a.indexOf('=') : -1;
    const k = igual > 0 ? a.slice(0, igual) : a;
    const v = () => (igual > 0 ? a.slice(igual + 1) : r.shift() ?? '');
    const par = (x, sep) => { const i = x.indexOf(sep); return i < 0 ? [x, ''] : [x.slice(0, i).trim(), x.slice(i + 1).trim()]; };
    if (k === '--') comando = r.splice(0);
    else if (['-e', '--env'].includes(k)) {
      const [n, x] = par(v(), '='); o.env[n] = x;
      while (soltas.length && /^[A-Z_][A-Z0-9_]*=/.test(r[0] ?? '')) { const [n2, x2] = par(r.shift(), '='); o.env[n2] = x2; } // claude mcp add nome -e A=1 B=2
    } else if (['-H', '--header'].includes(k)) { const [n, x] = par(v(), ':'); o.headers[n] = x; }
    else if (k === '--url') o.url = v();
    else if (['-t', '--transport'].includes(k)) o.type = v();
    else if (['--oauth-client-id', '--client-id'].includes(k)) o.oauth_client_id = v();
    else if (k === '--bearer-token-env-var') o.bearer_token_env_var = v();
    else if (['-s', '--scope', '--callback-port', '--timeout', '--description'].includes(k)) v();
    else if (!a.startsWith('-') || soltas.length > 1) { soltas.push(a); if (soltas.length === 2 && !/^https?:/.test(a)) soltas.push(...r.splice(0)); }
  }
  const n = nomeBom(nome || soltas[0] || 'mcp');
  if (p[m + 1] === 'add-json') return deJson(soltas.slice(1).join(' '), n);
  if (/^https?:/.test(soltas[1] ?? '')) o.url ??= soltas[1];
  if (!Object.keys(o.headers).length) delete o.headers;
  return [{ nome: n, config: normaliza(o.url ? { ...o, env: undefined } : { command: (comando ?? soltas.slice(1))[0], args: (comando ?? soltas.slice(1)).slice(1), env: o.env }) }];
}

/** Um JSON, um endereço, um link de instalar (Cursor, VS Code) ou a linha de um terminal. Devolve [{ nome, config }]. */
export function entende(texto, nome = '') {
  const t = texto.trim().replace(/^```\w*\n?|```$/g, '').replace(/^`|`$/g, '').trim();
  if (!t) throw new Error(tr`o comando está vazio`);
  if (/^["{]/.test(t)) return deJson(t, nome);
  if (/^vscode(-insiders)?:mcp\/install\?/.test(t)) return deJson(decodeURIComponent(t.slice(t.indexOf('?') + 1)), nome);
  if (/^(https?|cursor):\/\/\S+$/i.test(t)) {
    const u = new URL(t);
    const c = u.searchParams.get('config');
    if (c && u.searchParams.get('name')) return deJson(c.trim().startsWith('{') ? c : Buffer.from(c.replaceAll(' ', '+'), 'base64').toString('utf8'), nome || u.searchParams.get('name'));
    if (u.protocol !== 'cursor:') return [{ nome: nomeBom(nome || doEndereco(t)), config: normaliza({ url: t }) }];
    throw new Error(tr`este link não traz a configuração do servidor`);
  }
  return deLinha(t, nome);
}
