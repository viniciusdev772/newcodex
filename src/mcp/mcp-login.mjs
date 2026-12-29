// Login OAuth 2.1 de servidores MCP por HTTP (especificação MCP de autorização, 2026-07-28).
import { createHash, randomBytes } from 'node:crypto';
import { spawn } from 'node:child_process';
import { lookup } from 'node:dns/promises';
import { createServer } from 'node:http';
import { BlockList, isIP } from 'node:net';
import { setTimeout as espera } from 'node:timers/promises';
import fs from 'node:fs';
import path from 'node:path';
import { limpa } from '../ferramentas/ferramentas.mjs';
import { PASTA, gravaJson, leJson } from '../provedores/auth.mjs';
import { expande } from './mcp-config.mjs';
import { tr } from '../idioma.mjs';

const PRAZO = 15_000;
const FOLGA = 60_000; // renova um pouco antes de vencer
const aleatorio = () => randomBytes(32).toString('base64url');

const INTERNAS = new BlockList();
for (const [rede, bits] of [['0.0.0.0', 8], ['10.0.0.0', 8], ['100.64.0.0', 10], ['127.0.0.0', 8], ['169.254.0.0', 16],
  ['172.16.0.0', 12], ['192.0.0.0', 24], ['192.168.0.0', 16], ['198.18.0.0', 15], ['224.0.0.0', 3]]) INTERNAS.addSubnet(rede, bits);
for (const [rede, bits] of [['::', 127], ['fc00::', 7], ['fe80::', 10], ['ff00::', 8]]) INTERNAS.addSubnet(rede, bits, 'ipv6');

const semColchetes = (h) => h.replace(/^\[|\]$/g, '').replace(/\.$/, '');
const local = (h) => h === 'localhost' || h.endsWith('.localhost') || h === '::1' || (isIP(h) === 4 && h.startsWith('127.'));
const privado = (ip) => INTERNAS.check(ip, isIP(ip) === 6 ? 'ipv6' : 'ipv4');

/** `todos`: só é interno se todos os endereços forem; senão basta um. */
// ponytail: confere o DNS antes do fetch, não o endereço usado por ele; contra "rebinding" seria preciso um dispatcher próprio.
async function interno(hostname, todos = false) {
  const h = semColchetes(hostname);
  if (local(h)) return true;
  if (isIP(h)) return privado(h);
  const ips = await lookup(h, { all: true }).catch(() => []);
  return ips.length > 0 && ips[todos ? 'every' : 'some']((a) => privado(a.address));
}

const enderecoSeguro = (u) => u.protocol === 'https:' || (u.protocol === 'http:' && local(semColchetes(u.hostname)));

/** Valida um endereço vindo de fora antes de buscar nele ou abri-lo no navegador. */
async function confere(endereco, publico) {
  let u;
  try { u = new URL(endereco); } catch { throw new Error(tr`O servidor informou um endereço inválido.`); }
  if (!enderecoSeguro(u) || u.username || u.password) throw new Error(tr`Endereço recusado (exige HTTPS): ${u.protocol}//${u.host}`);
  if (publico && await interno(u.hostname)) throw new Error(tr`Endereço recusado: servidor público apontando para a rede interna (${u.host}).`);
  return u;
}

// Redirecionamento nunca é seguido: levaria código e tokens, ou a busca, para onde não foi conferido.
const busca = (url, opcoes = {}, sinal) => fetch(url, {
  ...opcoes, redirect: 'manual', signal: AbortSignal.any([sinal, AbortSignal.timeout(PRAZO)].filter(Boolean)),
}).catch(() => { throw new Error(sinal?.aborted ? tr`Login interrompido.` : tr`Não consegui falar com ${new URL(url).host}.`); });

async function buscaJson(url, sinal) {
  const r = await busca(url, { headers: { accept: 'application/json' } }, sinal);
  const corpo = await r.json().catch(() => null);
  return r.ok && corpo && typeof corpo === 'object' ? corpo : null;
}

/** POST ao servidor de autorização. Cliente confidencial vai no corpo ou no Basic, como o registro disser. */
async function post(url, campos, cliente, sinal) {
  const headers = { accept: 'application/json' };
  const corpo = new URLSearchParams({ ...campos, client_id: cliente.client_id });
  if (cliente.client_secret) {
    if (cliente.metodo === 'client_secret_post') corpo.set('client_secret', cliente.client_secret);
    else headers.authorization = `Basic ${Buffer.from(`${encodeURIComponent(cliente.client_id)}:${encodeURIComponent(cliente.client_secret)}`).toString('base64')}`;
  }
  const r = await busca(url, { method: 'POST', headers, body: corpo }, sinal);
  const dados = await r.json().catch(() => ({}));
  if (!r.ok) {
    const codigo = limpa(dados.error ?? r.status).slice(0, 60);
    throw Object.assign(new Error(`O servidor de autorização recusou (${codigo}) ${limpa(dados.error_description ?? '').slice(0, 200)}`.trim()), { codigo });
  }
  return dados;
}

function camposDoToken(t) {
  // Token com quebra de linha faria o fetch recusar o cabeçalho citando o valor na mensagem.
  if (!/^[\x21-\x7e]+$/.test(t.access_token ?? '') || !/^bearer$/i.test(t.token_type ?? 'bearer')) {
    throw new Error(tr`O servidor de autorização devolveu um token inválido.`);
  }
  return {
    access_token: t.access_token,
    ...(typeof t.refresh_token === 'string' && { refresh_token: t.refresh_token }),
    expira: Number(t.expires_in) > 0 ? Date.now() + t.expires_in * 1000 : null,
  };
}

/** Parâmetros do desafio Bearer de um WWW-Authenticate. */
function desafioDe(resposta) {
  const h = resposta?.headers;
  const texto = (typeof h?.get === 'function' ? h.get('www-authenticate') : h?.['www-authenticate']) ?? '';
  const inicio = texto.search(/\bbearer\b/i);
  if (inicio < 0) return {};
  return Object.fromEntries([...texto.slice(inicio).matchAll(/([a-z_]+)=(?:"((?:\\.|[^"\\])*)"|([^\s,]+))/gi)]
    .map((m) => [m[1].toLowerCase(), m[2]?.replace(/\\(.)/g, '$1') ?? m[3]]));
}

const escopos = (...fontes) => [...new Set(fontes.flatMap((f) => (Array.isArray(f) ? f : String(f ?? '').split(' '))))].filter(Boolean).join(' ');

const urlDoServidor = (config) => {
  const u = new URL(expande(config.url));
  u.hash = '';
  return u;
};
// A chave junta nome e URL: a credencial nunca vai para outro endereço, e dois projetos não se sobrescrevem.
const chaveDe = (nome, config) => JSON.stringify([nome, urlDoServidor(config).href]);
const cabecalhosDaConfig = (config) => Object.fromEntries(Object.entries(config.headers ?? {}).map(([k, v]) => [k, expande(v)]));
/** Credencial escrita na configuração vale mais que o OAuth. */
const temCredencial = (config) => !config?.url || !!config.bearer_token_env_var
  || Object.keys(config.headers ?? {}).some((k) => k.toLowerCase() === 'authorization');

export function abreNavegador(url) {
  // Igual ao de auth.mjs (não exportado): rundll32 recebe a URL como argumento puro, sem cmd.exe.
  const [cmd, args] = process.platform === 'win32' ? ['rundll32', ['url.dll,FileProtocolHandler', url]]
    : process.platform === 'darwin' ? ['open', [url]] : ['xdg-open', [url]];
  spawn(cmd, args, { stdio: 'ignore', detached: true }).on('error', () => {}).unref();
}

async function descobre(url, desafio, publico, config, sinal) {
  const raiz = `${url.origin}/.well-known/oauth-protected-resource`;
  const caminho = url.pathname.replace(/\/$/, '');
  const candidatos = desafio.resource_metadata ? [desafio.resource_metadata] : [...(caminho ? [raiz + caminho] : []), raiz];
  let recurso;
  for (const c of candidatos) if ((recurso = await buscaJson(await confere(c, publico), sinal))) break;
  if (!recurso?.authorization_servers?.length) throw new Error(tr`O servidor não publica os metadados de autorização (RFC 9728).`);

  let alvo;
  try { alvo = new URL(recurso.resource); } catch { /* cai na recusa abaixo */ }
  if (alvo?.origin !== url.origin || !`${url.pathname}/`.startsWith(`${alvo.pathname.replace(/\/$/, '')}/`)) {
    throw new Error(tr`Os metadados de autorização são de outro recurso.`);
  }

  for (const emissor of [recurso.authorization_servers].flat()) {
    const i = await confere(emissor, publico);
    const p = i.pathname.replace(/\/$/, '');
    const enderecos = p
      ? [`/.well-known/oauth-authorization-server${p}`, `/.well-known/openid-configuration${p}`, `${p}/.well-known/openid-configuration`]
      : ['/.well-known/oauth-authorization-server', '/.well-known/openid-configuration'];
    for (const e of enderecos) {
      const meta = await buscaJson(i.origin + e, sinal);
      if (meta?.issuer !== emissor) continue;
      if (!meta.code_challenge_methods_supported?.includes('S256')) throw new Error(tr`O servidor de autorização não oferece PKCE S256.`);
      for (const k of ['authorization_endpoint', 'token_endpoint']) await confere(meta[k], publico);
      for (const k of ['registration_endpoint', 'revocation_endpoint']) if (meta[k]) await confere(meta[k], publico);
      return { meta, recurso };
    }
  }
  throw new Error(tr`Não achei metadados válidos do servidor de autorização (o "issuer" precisa conferir).`);
}

/** Ouve em 127.0.0.1 a volta do navegador. */
export async function escuta(porta) {
  const srv = createServer();
  await new Promise((ok, erro) => srv.once('error', erro).listen(porta, '127.0.0.1', ok));
  return srv;
}

export function retorno(srv, state, meta, sinal) {
  return new Promise((ok, erro) => {
    const desiste = () => erro(new Error(sinal.reason?.name === 'TimeoutError' ? tr`O login expirou.` : tr`Login interrompido.`));
    if (sinal.aborted) return desiste();
    sinal.addEventListener('abort', desiste, { once: true });
    srv.on('request', (req, res) => {
      const url = new URL(req.url, 'http://127.0.0.1');
      const p = url.searchParams;
      // Sem o nosso state não encerra o login: qualquer página pode bater nesta porta.
      if (url.pathname !== '/callback' || p.get('state') !== state) return res.writeHead(404).end();
      sinal.removeEventListener('abort', desiste);
      const iss = p.get('iss');
      // RFC 9207: confere antes de usar o código ou mostrar o erro, que podem ser de outro emissor.
      const falha = (iss === null ? meta.authorization_response_iss_parameter_supported === true : iss !== meta.issuer)
        ? tr`A resposta não veio do servidor de autorização esperado ("iss" não confere).`
        : p.has('code') ? null : tr`Login não concluído: ${limpa(p.get('error') ?? tr`resposta sem código`).slice(0, 100)}`;
      res.writeHead(200, { 'content-type': 'text/plain; charset=utf-8', connection: 'close' })
        .end(falha ? tr`Login não concluído. Volte ao terminal.` : tr`Pronto! Pode fechar esta aba e voltar ao terminal.`);
      if (falha) erro(new Error(falha));
      else ok(p.get('code'));
    });
  });
}

export function autorizador({ arquivo = path.join(PASTA, 'mcp-auth.json'), abre = abreNavegador, avisa = () => {} } = {}) {
  const enviados = new Map(); // chave -> último token entregue, para saber qual o servidor recusou
  const desafios = new Map();
  const le = () => leJson(arquivo);

  // O refresh token muda a cada uso: ler, renovar e gravar precisam ser exclusivos entre terminais.
  async function comTrava(fn) {
    const trava = `${arquivo}.lock`;
    fs.mkdirSync(path.dirname(arquivo), { recursive: true, mode: 0o700 });
    for (;;) {
      try {
        fs.closeSync(fs.openSync(trava, 'wx'));
        break;
      } catch (e) {
        if (e.code !== 'EEXIST' && e.code !== 'EPERM') throw e;
        const idade = Date.now() - (fs.statSync(trava, { throwIfNoEntry: false })?.mtimeMs ?? Date.now());
        if (idade > 60_000) fs.rmSync(trava, { force: true }); // dono morreu; nada leva tanto com a trava
        await espera(50);
      }
    }
    try {
      return await fn();
    } finally {
      fs.rmSync(trava, { force: true });
    }
  }

  const muda = (chave, fn) => comTrava(() => {
    const tudo = le();
    const nova = fn(tudo[chave]);
    if (nova) tudo[chave] = nova;
    else delete tudo[chave];
    gravaJson(arquivo, tudo);
  });

  const serve = (c, recusado) => c?.access_token && c.access_token !== recusado && (c.expira == null || c.expira - Date.now() > FOLGA);

  /** Devolve um token novo, o que outro terminal já renovou, ou null se não dá mais sem o navegador. */
  const renova = (chave, recusado) => comTrava(async () => {
    const tudo = le();
    const c = tudo[chave];
    if (serve(c, recusado)) return c.access_token;
    if (!c?.refresh_token) return null;
    try {
      const t = await post(c.token_endpoint, { grant_type: 'refresh_token', refresh_token: c.refresh_token, resource: c.resource }, c);
      tudo[chave] = { ...c, ...camposDoToken(t) };
      gravaJson(arquivo, tudo);
      return t.access_token;
    } catch (e) {
      if (!['invalid_grant', 'invalid_client', 'unauthorized_client'].includes(e.codigo)) throw e;
      const { access_token, refresh_token, expira, ...resto } = c;
      tudo[chave] = resto;
      gravaJson(arquivo, tudo);
      return null;
    }
  });

  return {
    async cabecalhos(nome, config) {
      if (temCredencial(config)) return {};
      let token;
      try {
        const chave = chaveDe(nome, config);
        const c = le()[chave];
        if (!c?.access_token) return {};
        token = serve(c) ? c.access_token : null;
        if (!token) {
          token = await renova(chave).catch((e) => {
            avisa(tr`${limpa(nome)}: não consegui renovar o login (${limpa(e.message)})`);
            return c.expira > Date.now() ? c.access_token : null;
          }) ?? (c.expira > Date.now() ? le()[chave]?.access_token : null);
        }
        if (token) enviados.set(chave, token);
      } catch (e) {
        avisa(`${limpa(nome)}: ${limpa(e.message)}`);
      }
      return token ? { authorization: `Bearer ${token}` } : {};
    },

    async falhou(nome, config, resposta) {
      if (temCredencial(config)) return false;
      try {
        const chave = chaveDe(nome, config);
        const desafio = desafioDe(resposta);
        desafios.set(chave, desafio);
        if (resposta.status === 403) {
          // Falta permissão: só um novo consentimento resolve; guarda o pedido para o próximo `entra`.
          if (desafio.error === 'insufficient_scope' && le()[chave]) await muda(chave, (c) => c && { ...c, pedir: escopos(c.pedir, desafio.scope) });
          return false;
        }
        return resposta.status === 401 && !!await renova(chave, enviados.get(chave));
      } catch (e) {
        avisa(`${limpa(nome)}: ${limpa(e.message)}`);
        return false;
      }
    },

    async entra(nome, config, sinal) {
      const url = urlDoServidor(config);
      if (!enderecoSeguro(url)) throw new Error(tr`Login exige HTTPS (HTTP só em localhost).`);
      const publico = !await interno(url.hostname, true);
      const chave = chaveDe(nome, config);

      // Pergunta ao próprio servidor onde e com que escopo autenticar.
      const sonda = await busca(url, {
        method: 'POST', body: JSON.stringify({ jsonrpc: '2.0', id: 1, method: 'ping' }),
        headers: { 'content-type': 'application/json', accept: 'application/json, text/event-stream', ...cabecalhosDaConfig(config) },
      }, sinal).catch(() => null);
      await sonda?.body?.cancel().catch(() => {});
      const visto = desafios.get(chave) ?? {};
      const desafio = { ...visto, ...desafioDe(sonda) };

      const { meta, recurso } = await descobre(url, desafio, publico, config, sinal);
      const antigo = le()[chave];
      const fixo = config.oauth_client_id ?? config.oauth?.client_id ?? config.oauth?.clientId;
      if (fixo && antigo?.configurado && antigo.client_id === fixo && antigo.emissor !== meta.issuer) {
        throw new Error(tr`O servidor de autorização mudou. Confira o oauth_client_id e rode "newcodex mcp logout ${limpa(nome)}".`);
      }
      const mesmo = antigo?.emissor === meta.issuer ? antigo : undefined;
      const pedido = desafio.scope ?? visto.scope ?? recurso.scopes_supported;
      let scope = escopos(mesmo?.escopo, mesmo?.pedir, visto.scope, pedido, config.scopes);
      if (meta.scopes_supported?.includes('offline_access')) scope = escopos(scope, 'offline_access');

      const porta = config.oauth_callback_port ?? config.oauth?.callback_port ?? config.oauth?.callbackPort ?? 0;
      const srv = await escuta(porta);
      try {
        const redirect_uri = `http://127.0.0.1:${srv.address().port}/callback`;
        // ponytail: registra um cliente a cada login (a porta muda); guardar o registro por emissor se algum limitar.
        let cliente = { client_id: fixo };
        if (!fixo) {
          if (!meta.registration_endpoint) throw new Error(tr`Este servidor não aceita registro automático. Configure "oauth_client_id".`);
          const r = await busca(meta.registration_endpoint, {
            method: 'POST', headers: { 'content-type': 'application/json' },
            body: JSON.stringify({
              client_name: 'NewCodex', application_type: 'native', redirect_uris: [redirect_uri], token_endpoint_auth_method: 'none',
              grant_types: ['authorization_code', 'refresh_token'], response_types: ['code'], ...(scope && { scope }),
            }),
          }, sinal);
          const d = await r.json().catch(() => ({}));
          if (!r.ok || typeof d.client_id !== 'string') {
            throw new Error(tr`O registro do cliente foi recusado: ${limpa(d.error_description ?? d.error ?? r.status).slice(0, 200)}`);
          }
          cliente = { client_id: d.client_id, ...(d.client_secret && { client_secret: d.client_secret, metodo: d.token_endpoint_auth_method }) };
        }

        const [state, verificador] = [aleatorio(), aleatorio()];
        const pagina = new URL(meta.authorization_endpoint);
        for (const [k, v] of Object.entries({
          response_type: 'code', client_id: cliente.client_id, redirect_uri, state, resource: recurso.resource,
          code_challenge_method: 'S256', code_challenge: createHash('sha256').update(verificador).digest('base64url'),
          ...(scope && { scope }),
        })) pagina.searchParams.set(k, v);

        const volta = retorno(srv, state, meta, AbortSignal.any([sinal, AbortSignal.timeout(600_000)].filter(Boolean)));
        avisa(tr`Abrindo o navegador para o login de "${limpa(nome)}". Se não abrir, use este endereço:\n${pagina.href}`);
        Promise.resolve().then(() => abre(pagina.href)).catch(() => {});
        const code = await volta;

        const t = await post(meta.token_endpoint, {
          grant_type: 'authorization_code', code, code_verifier: verificador, redirect_uri, resource: recurso.resource,
        }, cliente, sinal);
        const registro = {
          nome, emissor: meta.issuer, ...cliente, ...(fixo && { configurado: true }), resource: recurso.resource,
          token_endpoint: meta.token_endpoint, revocation_endpoint: meta.revocation_endpoint,
          escopo: escopos(scope, t.scope), ...camposDoToken(t),
        };
        await muda(chave, () => registro);
        enviados.set(chave, registro.access_token);
        desafios.delete(chave);
      } finally {
        srv.close();
        srv.closeAllConnections();
      }
    },

    async sai(nome) {
      return comTrava(async () => {
        const tudo = le();
        let revogado = true;
        for (const [chave, c] of Object.entries(tudo)) {
          if (c.nome !== nome) continue;
          const token = c.refresh_token ?? c.access_token;
          if (token) {
            revogado = !!c.revocation_endpoint && await post(c.revocation_endpoint, {
              token, token_type_hint: c.refresh_token ? 'refresh_token' : 'access_token',
            }, c).then(() => true, () => false) && revogado;
          }
          delete tudo[chave];
        }
        gravaJson(arquivo, tudo);
        return revogado;
      });
    },

    estado(nome) {
      let meus;
      try { meus = Object.values(le()).filter((c) => c.nome === nome); } catch { return null; }
      if (!meus.length) return null;
      return meus.some((c) => c.refresh_token || (c.access_token && (c.expira == null || c.expira > Date.now()))) ? 'conectado' : 'expirado';
    },
  };
}
