// Login oficial "Sign in with ChatGPT" para apps locais e open source.
// Protocolo: https://developers.openai.com/siwc/token-sharing-open-source/sign-in
import { createHash, createPublicKey, randomBytes, randomUUID, verify } from 'node:crypto';
import { spawn } from 'node:child_process';
import { createServer } from 'node:http';
import { setTimeout as espera } from 'node:timers/promises';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { tr } from '../idioma.mjs';

const EMISSOR = 'https://auth.openai.com';
const TOKEN_URL = `${EMISSOR}/api/accounts/oauth/token`;
const RECURSO = 'https://api.openai.com/v1';
const ESCOPO_PLANO = 'chatgpt.tokens.use.direct';
const ESCOPOS = `openid profile email offline_access resource.invoke ${ESCOPO_PLANO}`;
// Só estes códigos significam que a sessão acabou; o resto é falha temporária e preserva o login.
const SESSAO_MORTA = ['invalid_grant', 'invalid_refresh_token', 'token_expired', 'refresh_token_expired',
  'refresh_token_invalidated', 'refresh_token_reused'];

export const PASTA = path.join(os.homedir(), '.newcodex');
/**
 * A primeira conta fica em auth.json, como sempre foi: uma versão antiga do NewCodex abre com ela e nem vê as outras. Cada conta a mais
 * tem um arquivo e uma trava só dela, então renovar uma nunca escreve por cima de outra.
 */
export const PRINCIPAL = 'main';
export const arquivoDe = (id, tipo = 'auth') => (id === PRINCIPAL ? path.join(PASTA, `${tipo}.json`) : path.join(PASTA, 'contas', `${id}${tipo === 'auth' ? '' : `.${tipo}`}.json`));
const travaDe = (id) => arquivoDe(id).replace(/\.json$/, '.lock');

// { id, nome }: a conta deste processo. O nome só existe quando há mais de uma. Quem escolhe é contas.mjs, a pedido da pessoa.
let emUso = { id: PRINCIPAL, nome: '' };
export const contaEmUso = () => emUso;
export const usaConta = ({ id, nome }) => { emUso = { id, nome }; };
const comandoLogin = ({ nome }) => `newcodex login${nome ? ` --account ${nome}` : ''}`;

const aleatorio = () => randomBytes(32).toString('base64url');

export function leJson(arquivo, padrao = {}) {
  try {
    return JSON.parse(fs.readFileSync(arquivo, 'utf8'));
  } catch (e) {
    if (e.code === 'ENOENT') return padrao;
    throw new Error(tr`Não consegui ler ${arquivo}: ${e.message}`);
  }
}

export function gravaJson(arquivo, dados) {
  fs.mkdirSync(path.dirname(arquivo), { recursive: true, mode: 0o700 });
  const tmp = `${arquivo}.${process.pid}.tmp`;
  fs.writeFileSync(tmp, JSON.stringify(dados, null, 2), { mode: 0o600 });
  fs.renameSync(tmp, arquivo);
}

export const conta = (id = emUso.id) => leJson(arquivoDe(id));

async function postForm(url, campos) {
  const r = await fetch(url, { method: 'POST', body: new URLSearchParams(campos), signal: AbortSignal.timeout(20_000) });
  const texto = await r.text();
  let corpo = {};
  try { corpo = JSON.parse(texto); } catch { /* a revogação responde vazio */ }
  if (!r.ok) {
    const codigo = corpo.error?.code ?? corpo.error ?? r.status;
    const msg = corpo.error_description ?? corpo.error?.message ?? '';
    throw Object.assign(new Error(`OpenAI recusou (${codigo}) ${msg}`.trim()), { codigo });
  }
  return corpo;
}

const camposDoToken = (t) => ({
  access_token: t.access_token,
  refresh_token: t.refresh_token,
  expira: Date.now() + t.expires_in * 1000,
});

export async function validaIdToken(jwt, { clientId, nonce, chaves }) {
  const [cab, corpo, assinatura] = jwt.split('.');
  const { alg, kid } = JSON.parse(Buffer.from(cab, 'base64url'));
  const jwk = chaves.find((k) => k.kid === kid);
  const ok = alg === 'RS256' && jwk && verify('RSA-SHA256', Buffer.from(`${cab}.${corpo}`),
    createPublicKey({ key: jwk, format: 'jwk' }), Buffer.from(assinatura, 'base64url'));
  if (!ok) throw new Error(tr`Assinatura do ID token inválida.`);
  const c = JSON.parse(Buffer.from(corpo, 'base64url'));
  if (c.iss !== EMISSOR || ![c.aud].flat().includes(clientId) || c.nonce !== nonce || !(c.exp * 1000 > Date.now())) {
    throw new Error(tr`ID token não corresponde a este login.`);
  }
  return c;
}

export function abreNavegador(url) {
  // rundll32 recebe a URL como argumento puro: sem cmd.exe no meio, o "&" não quebra nada.
  const [cmd, args] = process.platform === 'win32' ? ['rundll32', ['url.dll,FileProtocolHandler', url]]
    : process.platform === 'darwin' ? ['open', [url]] : ['xdg-open', [url]];
  spawn(cmd, args, { stdio: 'ignore', detached: true }).on('error', () => {}).unref();
}

async function abreEscuta() {
  const srv = createServer();
  const tenta = (porta) => new Promise((ok, erro) => {
    srv.once('error', erro).listen(porta, '127.0.0.1', () => { srv.off('error', erro); ok(); });
  });
  await tenta(1455).catch(() => tenta(0)); // 1455 pode estar com o Codex; só a porta pode variar
  return srv;
}

function esperaRetorno(srv, state, sinal) {
  return new Promise((ok, erro) => {
    sinal?.addEventListener('abort', () => { clearTimeout(prazo); erro(new Error(tr`Login interrompido.`)); }, { once: true });
    const prazo = setTimeout(() => erro(new Error(tr`O login expirou (10 min). Rode "newcodex login" de novo.`)), 600_000);
    srv.on('request', (req, res) => {
      const url = new URL(req.url, 'http://127.0.0.1');
      const p = url.searchParams;
      // Requisição sem o nosso state não encerra o login: qualquer página pode bater nesta porta.
      if (url.pathname !== '/auth/callback' || p.get('state') !== state) return res.writeHead(404).end();
      clearTimeout(prazo);
      res.writeHead(200, { 'content-type': 'text/html; charset=utf-8', connection: 'close' })
        .end(p.has('code') ? tr`Pronto! Pode fechar esta aba e voltar ao terminal.` : tr`Login não concluído. Volte ao terminal.`);
      if (p.has('code')) ok(p);
      else erro(new Error(p.get('error') === 'access_denied' ? tr`Você recusou a autorização no navegador.` : tr`Login falhou: ${p.get('error')}`));
    });
  });
}

/** `avisa` recebe a frase e, à parte, o endereço. */
export async function login({ id = emUso.id, nova = false, avisa = console.log, abre = abreNavegador, sinal } = {}) {
  // O host_id identifica esta máquina, é um só para todas as contas e precisa existir antes do primeiro login.
  if (!conta(PRINCIPAL).host_id) await comTrava(PRINCIPAL, () => { const c = conta(PRINCIPAL); if (!c.host_id) gravaJson(arquivoDe(PRINCIPAL), { ...c, host_id: `urn:uuid:${randomUUID()}` }); });
  const { host_id } = conta(PRINCIPAL);
  const registro = nova ? {} : conta(id);
  const grava = (dados) => comTrava(id, () => gravaJson(arquivoDe(id), dados));
  const [state, nonce, verificador] = [aleatorio(), aleatorio(), aleatorio()];
  const srv = await abreEscuta();
  try {
    const redirect_uri = `http://127.0.0.1:${srv.address().port}/auth/callback`;
    const url = `${EMISSOR}/api/accounts/authorize?` + new URLSearchParams({
      ...(registro.client_id
        ? { client_id: registro.client_id, login_hint: registro.email ?? '', ...(registro.sem_plano && { prompt: 'consent' }) }
        : { client_id: 'dynamic_agent_client', agent_name_hint: 'NewCodex' }),
      ext_agent_host_id: host_id,
      response_type: 'code',
      redirect_uri,
      scope: ESCOPOS,
      resource: RECURSO,
      state,
      nonce,
      code_challenge_method: 'S256',
      code_challenge: createHash('sha256').update(verificador).digest('base64url'),
    });
    const retorno = esperaRetorno(srv, state, sinal);
    avisa(tr`Abrindo o navegador para "Continue with ChatGPT". Se não abrir, use este endereço:\n${url}\n`, url);
    abre(url);
    const p = await retorno;

    const client_id = registro.client_id ?? p.get('client_id');
    if (!client_id || (p.has('client_id') && p.get('client_id') !== client_id)) {
      throw new Error(tr`A OpenAI devolveu um registro inesperado. Tente "newcodex login --new".`);
    }
    const t = await postForm(TOKEN_URL, {
      grant_type: 'authorization_code', client_id, code: p.get('code'), code_verifier: verificador, redirect_uri, resource: RECURSO,
    });
    const { keys } = await (await fetch(`${EMISSOR}/.well-known/jwks.json`, { signal: AbortSignal.timeout(20_000) })).json();
    const quem = await validaIdToken(t.id_token, { clientId: client_id, nonce, chaves: keys });
    if (registro.sub && registro.sub !== quem.sub) {
      throw new Error(tr`Você entrou com outra conta. Para trocar esta conta use "newcodex login --new"; para guardar as duas, "newcodex login --account <nome>".`);
    }
    const base = { host_id, client_id, sub: quem.sub, email: quem.email };
    if (!(t.scope ?? '').split(' ').includes(ESCOPO_PLANO)) {
      await grava({ ...base, sem_plano: true });
      throw new Error(tr`Login feito, mas sem permissão para usar o seu plano. Rode "newcodex login" de novo e autorize o uso do plano.`);
    }
    await grava({ ...base, ...camposDoToken(t) });
    return quem.email;
  } finally {
    srv.close();
    srv.closeAllConnections();
  }
}

// O refresh token muda a cada uso. Sem trava, dois terminais renovando juntos derrubariam o login.
export async function comTrava(id, fn) {
  const trava = travaDe(id);
  fs.mkdirSync(path.dirname(trava), { recursive: true, mode: 0o700 });
  for (;;) {
    try {
      fs.closeSync(fs.openSync(trava, 'wx'));
      break;
    } catch (e) {
      // No Windows, EPERM aparece quando o outro processo está apagando a trava neste instante.
      if (e.code !== 'EEXIST' && e.code !== 'EPERM') throw e;
      const idade = Date.now() - (fs.statSync(trava, { throwIfNoEntry: false })?.mtimeMs ?? Date.now());
      if (idade > 60_000) fs.rmSync(trava, { force: true }); // dono morreu; renovar leva no máximo 20 s
      await espera(100);
    }
  }
  try {
    return await fn();
  } finally {
    fs.rmSync(trava, { force: true });
  }
}

/** Devolve um access token válido da conta `dona`. `recusado` é o token que a API acabou de rejeitar com 401. */
export async function token(recusado, dona = emUso) {
  const { id } = dona;
  const desconectada = () => new Error(tr`Você não está conectado. Rode "${comandoLogin(dona)}".`);
  const serve = (c) => c.access_token && c.access_token !== recusado && c.expira - Date.now() > 300_000;
  let c = conta(id);
  if (serve(c)) return c.access_token;
  if (!c.refresh_token) throw desconectada();
  return comTrava(id, async () => {
    c = conta(id); // outro terminal pode ter renovado enquanto esperávamos
    if (serve(c)) return c.access_token;
    if (!c.refresh_token) throw desconectada();
    try {
      const t = await postForm(TOKEN_URL, {
        grant_type: 'refresh_token', client_id: c.client_id, refresh_token: c.refresh_token, resource: RECURSO,
      });
      gravaJson(arquivoDe(id), { ...c, ...camposDoToken(t) });
      return t.access_token;
    } catch (e) {
      if (!SESSAO_MORTA.includes(e.codigo)) throw e;
      const { access_token, refresh_token, expira, ...resto } = c;
      gravaJson(arquivoDe(id), resto);
      throw new Error(tr`Sua sessão do ChatGPT terminou. Rode "${comandoLogin(dona)}".`);
    }
  });
}

/** Sai da conta. Devolve false se a OpenAI não confirmou a revogação. Com a trava: uma renovação em andamento não traz o login de volta. */
export const logout = (id = emUso.id) => comTrava(id, async () => {
  const { access_token, refresh_token, expira, ...resto } = conta(id);
  let revogado = true;
  if (refresh_token) {
    revogado = await postForm(`${EMISSOR}/api/accounts/oauth/revoke`, {
      token: refresh_token, token_type_hint: 'refresh_token', client_id: resto.client_id,
    }).then(() => true, () => false);
  }
  gravaJson(arquivoDe(id), resto);
  return revogado;
});
