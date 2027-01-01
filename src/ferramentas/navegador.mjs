// Um Chrome ou Edge só nosso, pelo DevTools Protocol, sem dependência: perfil temporário, porta só desta máquina e sem rede para fora,
// salvo os endereços pedidos. Só o processo aberto aqui é encerrado, com tudo o que ele abriu.
import { spawn } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { setTimeout as espera } from 'node:timers/promises';
import { mata } from './ferramentas.mjs';
import { navegador } from './imagem.mjs';

const { WebSocket } = globalThis; // guardado ao carregar: os testes trocam o global para o modelo não abrir conexão
const RESPOSTA = 15_000; // ms que uma página pode levar para responder a um comando
const abertos = new Set();
process.on('exit', () => { for (const f of abertos) mata(f); });

export function temNavegador() { try { return Boolean(WebSocket && navegador()); } catch { return false; } }

/** Cliente mínimo do protocolo: um comando, uma resposta; os eventos vão para quem escuta. */
class Cdp {
  #n = 0;
  #espera = new Map();
  #ouvintes = [];
  constructor(ws) {
    this.ws = ws;
    ws.addEventListener('message', ({ data }) => {
      const m = JSON.parse(data);
      if (!m.id) { for (const f of this.#ouvintes) f(m.method, m.params, m.sessionId); return; }
      const p = this.#espera.get(m.id);
      this.#espera.delete(m.id);
      if (m.error) p?.nao(Object.assign(new Error(m.error.message), { doProtocolo: true })); else p?.ok(m.result);
    });
    const caiu = () => { this.fechado = true; this.desiste('the browser closed'); };
    ws.addEventListener('close', caiu);
    ws.addEventListener('error', caiu);
  }

  ouve(f) { this.#ouvintes.push(f); }

  /** O que ainda esperava resposta não vai recebê-la. */
  desiste(motivo) { for (const p of this.#espera.values()) p.nao(Object.assign(new Error(motivo), { acabou: true })); this.#espera.clear(); }

  manda(method, params = {}, sessionId, prazo = RESPOSTA) {
    if (this.fechado) return Promise.reject(Object.assign(new Error('the browser closed'), { acabou: true }));
    const id = ++this.#n;
    return new Promise((ok, nao) => {
      const t = setTimeout(() => { this.#espera.delete(id); nao(Object.assign(new Error(`the page did not answer in ${prazo / 1000}s (${method}): its main thread is blocked`), { travou: true })); }, prazo);
      const fim = (f) => (v) => { clearTimeout(t); f(v); };
      this.#espera.set(id, { ok: fim(ok), nao: fim(nao) });
      this.ws.send(JSON.stringify({ id, method, params, ...(sessionId && { sessionId }) }));
    });
  }
}

const saiu = (filho) => filho.exitCode !== null || filho.signalCode !== null;

/**
 * Abre o navegador e devolve { cdp, fecha }. `hosts` são os únicos nomes de fora desta máquina que ele consegue resolver.
 * ponytail: com `hosts` e um proxy no sistema, quem resolve é o proxy, e os outros nomes passam. Não é uma barreira de segurança.
 */
export async function abre({ janela = false, hosts = [], largura = 1280, altura = 720, sinal, rede = false } = {}) { // `rede`: sem limite de endereços
  const programa = navegador();
  if (janela && process.platform === 'linux' && !process.env.DISPLAY && !process.env.WAYLAND_DISPLAY) throw new Error('window: true needs a screen, and this machine has none (no DISPLAY)');
  const perfil = fs.mkdtempSync(path.join(os.tmpdir(), 'newcodex-jogo-'));
  const regras = ['MAP * ~NOTFOUND', ...['localhost', '127.0.0.1', '[::1]', ...hosts].map((h) => `EXCLUDE ${h}`)].join(' , ');
  const filho = spawn(programa, [
    ...(janela ? [] : ['--headless=new', '--hide-scrollbars']), '--remote-debugging-port=0', `--user-data-dir=${perfil}`, `--window-size=${largura},${altura}`,
    '--no-first-run', '--no-default-browser-check', '--disable-extensions', '--disable-sync', '--disable-background-networking', '--disable-component-update', '--disable-features=Translate,MediaRouter', '--mute-audio',
    '--disable-background-timer-throttling', '--disable-renderer-backgrounding', '--disable-backgrounding-occluded-windows', // sem foco, o jogo correria devagar
    '--enable-unsafe-swiftshader', // só o recurso quando não há placa: sem ele, o WebGL nem abriria
    ...(rede ? [] : [`--host-resolver-rules=${regras}`, ...(hosts.length ? [] : ['--no-proxy-server'])]),
    ...(process.getuid?.() === 0 ? ['--no-sandbox'] : []), // como root, o Chrome se recusa a abrir sem isto
    'about:blank'], { stdio: 'ignore', windowsHide: !janela, detached: process.platform !== 'win32' });
  abertos.add(filho);
  let falhou;
  filho.on('error', (e) => { falhou = e; });
  filho.on('exit', () => abertos.delete(filho));
  let cdp;
  const fecha = async () => {
    sinal?.removeEventListener('abort', aborta);
    if (cdp && !cdp.fechado && !sinal?.aborted) await cdp.manda('Browser.close', {}, undefined, 2000).catch(() => {});
    for (let i = 0; i < 20 && filho.pid && !saiu(filho) && !sinal?.aborted; i++) await espera(50);
    if (filho.pid && !saiu(filho)) mata(filho);
    for (let i = 0; i < 40 && filho.pid && !saiu(filho); i++) await espera(50);
    try { cdp?.ws.close(); } catch { /* já caiu */ }
    abertos.delete(filho);
    await fs.promises.rm(perfil, { recursive: true, force: true, maxRetries: 10, retryDelay: 100 }).catch(() => {}); // o antivírus do Windows pode segurar um arquivo
  };
  const aborta = () => { if (filho.pid && !saiu(filho)) mata(filho); };
  sinal?.addEventListener('abort', aborta, { once: true });
  try {
    let endereco;
    for (const ate = Date.now() + 30_000; !endereco; await espera(30)) {
      sinal?.throwIfAborted();
      if (falhou || saiu(filho)) throw new Error(`the browser did not start: ${falhou?.message ?? `it exited with ${filho.exitCode ?? filho.signalCode}`}`);
      if (Date.now() > ate) throw new Error('the browser did not start within 30s');
      try { // o arquivo é escrito aos poucos: vale quando tem as duas linhas
        const [porta, caminho] = fs.readFileSync(path.join(perfil, 'DevToolsActivePort'), 'utf8').split('\n');
        if (porta && caminho) endereco = `ws://127.0.0.1:${porta.trim()}${caminho.trim()}`;
      } catch { /* ainda não */ }
    }
    const ws = new WebSocket(endereco);
    await new Promise((ok, nao) => { ws.addEventListener('open', ok, { once: true }); ws.addEventListener('error', () => nao(new Error('could not connect to the browser')), { once: true }); });
    cdp = new Cdp(ws);
    return { cdp, fecha };
  } catch (e) { await fecha(); throw e; }
}
