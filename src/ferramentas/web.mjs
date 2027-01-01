// A web para o agente: ler uma página pública em texto (web_fetch) e abrir a página que ele fez num navegador de verdade (check_page).
import dns from 'node:dns';
import http from 'node:http';
import https from 'node:https';
import { BlockList, isIP } from 'node:net';
import zlib from 'node:zlib';
import { tr } from '../idioma.mjs';
import { VERSAO } from '../versao.mjs';
import { limpa } from './ferramentas.mjs';
import { joga } from './joga.mjs';

const MAXIMO = 5_000_000; // bytes de uma página
const PEDACO = 30_000; // caracteres por leitura
const SALTOS = 5;

// ---------- só endereço público ----------

const PRIVADOS = new BlockList();
for (const [rede, n] of [['0.0.0.0', 8], ['10.0.0.0', 8], ['100.64.0.0', 10], ['127.0.0.0', 8], ['169.254.0.0', 16], ['172.16.0.0', 12], ['192.0.0.0', 24], ['192.168.0.0', 16], ['198.18.0.0', 15], ['224.0.0.0', 4], ['240.0.0.0', 4]]) PRIVADOS.addSubnet(rede, n, 'ipv4');
for (const [rede, n] of [['::', 127], ['64:ff9b::', 96], ['fc00::', 7], ['fe80::', 10], ['ff00::', 8]]) PRIVADOS.addSubnet(rede, n, 'ipv6');
export const publico = (ip) => !PRIVADOS.check(ip, isIP(ip) === 6 ? 'ipv6' : 'ipv4');

/** Conferido na hora de conectar, e de novo em cada redirecionamento: um nome público pode apontar para a sua rede. */
const soPublicos = (nome, opcoes, pronto) => dns.lookup(nome, { ...opcoes, all: true }, (e, todos) => {
  const bons = (todos ?? []).filter((x) => publico(x.address));
  if (e || !bons.length) return pronto(e ?? new Error(`${nome} is not a public address`));
  return opcoes.all ? pronto(null, bons) : pronto(null, bons[0].address, bons[0].family);
});

async function busca(endereco, { sinal, local }, saltos = 0) {
  const u = URL.canParse(endereco) ? new URL(endereco) : null;
  if (!u || !['http:', 'https:'].includes(u.protocol) || u.username || u.password) throw new Error('invalid address; it needs http:// or https://, without a user name');
  const nome = u.hostname.replace(/^\[|\]$/g, '');
  if (!local && isIP(nome) && !publico(nome)) throw new Error(`${nome} is not a public address`); // um IP escrito não passa pelo lookup
  const r = await new Promise((ok, nao) => {
    (u.protocol === 'https:' ? https : http).get(u, { signal: sinal, ...(!local && { lookup: soPublicos }), headers: {
      'user-agent': `Mozilla/5.0 (compatible; newcodex/${VERSAO})`, accept: 'text/html,text/plain,application/json;q=0.9,*/*;q=0.5', 'accept-encoding': 'gzip, deflate, br' } }, ok).on('error', nao);
  });
  if (r.statusCode >= 300 && r.statusCode < 400 && r.headers.location) {
    r.destroy();
    if (saltos >= SALTOS) throw new Error(`more than ${SALTOS} redirects`);
    return busca(new URL(r.headers.location, u).href, { sinal, local }, saltos + 1);
  }
  return { r, url: u.href };
}

async function corpo(r) {
  const abre = { gzip: zlib.createGunzip, 'x-gzip': zlib.createGunzip, deflate: zlib.createInflate, br: zlib.createBrotliDecompress }[r.headers['content-encoding']?.toLowerCase()];
  const fonte = abre ? r.pipe(abre()) : r;
  r.on('error', (e) => fonte.destroy(e));
  const partes = [];
  let n = 0;
  for await (const p of fonte) { partes.push(p); n += p.length; if (n >= MAXIMO) break; }
  r.destroy();
  return Buffer.concat(partes).subarray(0, MAXIMO);
}

// ---------- HTML em texto ----------

const FORA = ['script', 'style', 'noscript', 'svg', 'template', 'head'];
const QUEBRA = new Set(['p', 'div', 'br', 'li', 'tr', 'h1', 'h2', 'h3', 'h4', 'h5', 'h6', 'section', 'article', 'header', 'footer', 'ul', 'ol', 'table', 'pre', 'blockquote', 'dt', 'dd', 'main', 'nav']);
const NOMES = { amp: '&', lt: '<', gt: '>', quot: '"', apos: "'", nbsp: ' ', mdash: '—', ndash: '–', hellip: '…', copy: '©', laquo: '«', raquo: '»' };
const simbolo = (e) => {
  const n = e[0] === '#' ? (/^#x/i.test(e) ? parseInt(e.slice(2), 16) : parseInt(e.slice(1), 10)) : NaN;
  return n > 0 && n <= 0x10ffff ? String.fromCodePoint(n) : Object.hasOwn(NOMES, e) ? NOMES[e] : null;
};

/** O texto de um HTML, numa passada só: títulos com #, itens com -, links com o endereço. O mesmo de Web.kt, no app. */
export function emTexto(html) {
  const minusculo = html.toLowerCase();
  let s = '';
  let link = null;
  for (let i = 0; i < html.length;) {
    const c = html[i];
    if (c === '<') {
      if (html.startsWith('<!--', i)) { const f = html.indexOf('-->', i + 4); i = f < 0 ? html.length : f + 3; continue; }
      const fim = html.indexOf('>', i);
      if (fim < 0) break;
      const fecha = html[i + 1] === '/';
      const nome = /^[a-z0-9]*/.exec(minusculo.slice(fecha ? i + 2 : i + 1, fim))[0];
      if (!fecha && FORA.includes(nome)) { const f = minusculo.indexOf(`</${nome}`, fim); const g = f < 0 ? -1 : html.indexOf('>', f); i = g < 0 ? html.length : g + 1; continue; }
      if (QUEBRA.has(nome)) s += '\n';
      if (!fecha && /^h[1-6]$/.test(nome)) s += `${'#'.repeat(Number(nome[1]))} `;
      if (!fecha && nome === 'li') s += '- ';
      if (fecha && (nome === 'td' || nome === 'th')) s += ' | ';
      if (nome === 'a') { if (fecha) { if (link) s += ` (${link})`; link = null; } else link = /\shref\s*=\s*["'](https?:[^"']*)/i.exec(html.slice(i, fim))?.[1] ?? null; }
      i = fim + 1;
    } else if (c === '&') {
      const e = /^&(#?\w{2,9});/.exec(html.slice(i, i + 12))?.[1];
      const v = e && simbolo(e);
      if (v) { s += v; i += e.length + 2; } else { s += c; i++; }
    } else { s += /\s/.test(c) ? ' ' : c; i++; }
  }
  return s.split('\n').map((l) => l.replace(/\s+/g, ' ').trim()).filter((l) => l && l !== '-').join('\n');
}

/** `local`: aceita endereço desta máquina. Só os testes usam. */
export async function le({ url, offset = 0 }, { sinal, local = false } = {}) {
  const limite = AbortSignal.any([sinal, AbortSignal.timeout(60_000)].filter(Boolean));
  const { r, url: final } = await busca(url, { sinal: limite, local });
  const tipo = (r.headers['content-type'] ?? '').toLowerCase();
  if (tipo && !/text\/|json|xml|javascript/.test(tipo)) { r.destroy(); throw new Error(`not text: ${tipo}`); }
  const bytes = await corpo(r);
  let leitor;
  try { leitor = new TextDecoder(/charset="?([\w-]+)/.exec(tipo)?.[1] ?? 'utf-8'); } catch { leitor = new TextDecoder(); }
  const bruto = leitor.decode(bytes);
  const texto = limpa(tipo.includes('html') ? emTexto(bruto) : bruto);
  const de = Math.min(Math.max(0, Math.trunc(offset)), texto.length);
  const fim = Math.min(texto.length, de + PEDACO);
  return `[HTTP ${r.statusCode} ${final}]\n${texto.slice(de, fim)}${fim < texto.length ? `\n[characters ${de}-${fim} of ${texto.length}; continue with offset ${fim}]` : ''}`;
}

// ---------- a página que ele fez ----------

const daqui = (caminho) => /^https?:/i.test(caminho ?? '');
/** É uma partida do play_game de três passos: esperar, rodar o script, fotografar. */
function verifica({ path: caminho, script, wait_ms: espera = 1000, mobile }, contexto) {
  const [width, height] = mobile ? [412, 892] : [1280, 800];
  return joga({ ...(daqui(caminho) ? { url: caminho } : { path: caminho }), width, height, steps: [
    ...(mobile ? [{ do: 'viewport', width, height, mobile: true }] : []), { do: 'wait', ms: Math.min(20_000, Math.max(1, espera)) },
    ...(script?.trim() ? [{ do: 'eval', code: `(async () => {\n${script}\n})()` }] : []), { do: 'shot' }] }, contexto, { verbo: 'Opened', rede: true });
}

const P = { type: 'string' };
const siteDe = (url) => { try { return new URL(url).host; } catch { return ''; } };
export const FERRAMENTAS_WEB = {
  web_fetch: {
    // Nada muda aqui, mas o endereço sai para fora e pode levar dados nele: pergunta, e o "sempre" vale para aquele site.
    executa: le, soRoda: true, caminhos: () => [], chave: (a) => `web_fetch ${siteDe(a.url)}`, mostra: (a) => tr`ler a página ${a.url}`,
    descricao: 'Read a public web page or text file by its address. HTML comes back as plain text.',
    parametros: { url: P, offset: { type: 'integer', description: 'Character to start from, for a long page' } }, obrigatorios: ['url'],
  },
  check_page: {
    executa: verifica, soRoda: true, caminhos: (a) => (daqui(a.path) ? [] : [a.path.split(/[?#]/)[0]]), mostra: (a) => limpa(`${tr`abrir ${a.path} no navegador`}${a.script ? `\n${a.script}` : ''}`),
    descricao: 'Open an HTML page of the project in a real browser, without showing it, and get a screenshot, the console errors and the result of script. Use it to see and test what you made: script runs in the page after wait_ms and can click, call functions and return a value (await is allowed).',
    parametros: { path: { ...P, description: 'e.g. index.html, or http://localhost:5173 for a server you left running' }, script: { ...P, description: 'JavaScript function body; what it returns comes back' }, wait_ms: { type: 'integer', description: 'Default 1000, max 20000' }, mobile: { type: 'boolean', description: 'Phone size with touch instead of 1280x800' } },
    obrigatorios: ['path'],
  },
};
