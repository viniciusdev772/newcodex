// play_game: abre um jogo de navegador, joga com teclado e mouse de verdade (eventos do próprio navegador, e não do script) e conta o que viu:
// imagens, estado, erros e tempo de quadro. Só fatos: se o jogo está bom, quem julga é o modelo, e a graça dele, a pessoa.
import fs from 'node:fs';
import path from 'node:path';
import { setTimeout as espera } from 'node:timers/promises';
import { tr } from '../idioma.mjs';
import { cofre } from './cofre.mjs';
import { SAIDAS, dentro, limpa } from './ferramentas.mjs';
import { abre } from './navegador.mjs';
import { raizDoCaminho } from './pastas.mjs';
import { serve } from './servidor-local.mjs';

const PASSOS = 80;
const TEMPO = 180_000; // ms de jogo numa chamada
const IMAGENS = 8; // por chamada, contando cada folha de quadros como uma
const QUADROS = 16; // por folha
const TEXTO = 4000; // caracteres de cada resposta da página
const TUDO = 24_000; // e de todas juntas
const LOCAIS = ['localhost', '127.0.0.1', '[::1]'];

// ---------- teclas ----------

const TECLAS = new Map();
const tecla = (code, key, vk, nomes = [], mais = {}) => { const t = { code, key, windowsVirtualKeyCode: vk, ...mais }; for (const n of [code, key, ...nomes]) if (!TECLAS.has(n.toLowerCase())) TECLAS.set(n.toLowerCase(), t); };
for (const [i, d] of ['Left', 'Up', 'Right', 'Down'].entries()) tecla(`Arrow${d}`, `Arrow${d}`, 37 + i, [d]);
for (const l of 'abcdefghijklmnopqrstuvwxyz') tecla(`Key${l.toUpperCase()}`, l, l.toUpperCase().charCodeAt(0), [], { text: l });
for (const n of '0123456789') tecla(`Digit${n}`, n, 48 + Number(n), [], { text: n });
for (let n = 1; n <= 12; n++) tecla(`F${n}`, `F${n}`, 111 + n);
tecla('Space', ' ', 32, ['spacebar'], { text: ' ' });
tecla('Enter', 'Enter', 13, ['return'], { text: '\r' });
tecla('Escape', 'Escape', 27, ['esc']);
tecla('Tab', 'Tab', 9);
tecla('Backspace', 'Backspace', 8);
tecla('Delete', 'Delete', 46);
for (const [n, vk, bit] of [['Shift', 16, 8], ['Control', 17, 2], ['Alt', 18, 1]]) for (const [lado, location] of [['Left', 1], ['Right', 2]]) tecla(n + lado, n, vk, n === 'Control' ? ['ctrl'] : [], { location, bit });
for (const [code, key, vk] of [['Comma', ',', 188], ['Period', '.', 190], ['Slash', '/', 191], ['Semicolon', ';', 186], ['Quote', "'", 222], ['BracketLeft', '[', 219], ['BracketRight', ']', 221], ['Minus', '-', 189], ['Equal', '=', 187], ['Backquote', '`', 192]]) tecla(code, key, vk, [], { text: key });

export function teclaDe(nome) {
  const t = typeof nome === 'string' && TECLAS.get(nome.toLowerCase());
  if (!t) throw new Error(`unknown key ${JSON.stringify(nome)}: use names such as "KeyW", "ArrowLeft", "Space", "Enter", "Escape", "ShiftLeft", "Digit1"`);
  return t;
}

// ---------- passos ----------

const COM_TECLAS = ['press', 'down', 'up'];
const COM_CODIGO = ['eval', 'until', 'bot'];
const COM_PONTO = ['move', 'click', 'drag', 'mouse_down', 'mouse_up', 'wheel', 'tap'];
const FAZEM = ['wait', ...COM_TECLAS, ...COM_PONTO, 'advance', 'state', ...COM_CODIGO, 'shot', 'frames', 'measure', 'viewport', 'reload'];
const PADRAO = { wait: 500, press: 100, click: 60, drag: 300, tap: 60, until: 10_000, bot: 20_000, measure: 2000, advance: 1000 };
const DURA = ['wait', 'press', 'move', 'click', 'drag', 'tap', 'until', 'bot', 'measure'];

/** Confere tudo antes de abrir o navegador: um passo errado no meio custaria a partida. Devolve os passos com os valores que faltavam. */
export function confere(passos = [{ do: 'wait', ms: 1000 }, { do: 'shot' }]) {
  if (!passos.length || passos.length > PASSOS) throw new Error(`steps takes 1 to ${PASSOS} items`);
  let [tempo, imagens] = [0, 0];
  const prontos = passos.map((p, i) => {
    const onde = `step ${i + 1}`;
    if (!FAZEM.includes(p?.do)) throw new Error(`${onde}: "do" must be one of ${FAZEM.join(', ')}`);
    const numero = (k, min, max, padrao) => {
      const v = p[k] ?? padrao;
      if (v === undefined) return undefined;
      if (typeof v !== 'number' || !(v >= min && v <= max)) throw new Error(`${onde}: ${k} must be a number from ${min} to ${max}`);
      return v;
    };
    const r = { ...p, ms: numero('ms', 0, p.do === 'advance' ? 600_000 : 60_000, PADRAO[p.do]) };
    if (COM_TECLAS.includes(p.do)) {
      if (!Array.isArray(p.keys) || !p.keys.length || p.keys.length > 6) throw new Error(`${onde}: ${p.do} needs "keys", a list of 1 to 6`);
      p.keys.forEach(teclaDe);
    }
    if (COM_CODIGO.includes(p.do) && (typeof p.code !== 'string' || !p.code.trim())) throw new Error(`${onde}: ${p.do} needs "code"`);
    if (COM_PONTO.includes(p.do) && typeof p.selector !== 'string' && !(p.do === 'mouse_up' && p.x === undefined) && [p.x, p.y].some((v) => typeof v !== 'number')) throw new Error(`${onde}: ${p.do} needs "x" and "y", in page pixels, or "selector"`);
    if (p.do === 'drag' && [p.to_x, p.to_y].some((v) => typeof v !== 'number')) throw new Error(`${onde}: drag needs "to_x" and "to_y"`);
    if (p.do === 'viewport') { r.width = numero('width', 200, 3840); r.height = numero('height', 200, 2160); if (!r.width || !r.height) throw new Error(`${onde}: viewport needs "width" and "height"`); }
    if (p.do === 'frames') { r.count = Math.round(numero('count', 2, QUADROS, 8)); r.every_ms = numero('every_ms', 0, 5000, 100); tempo += r.count * r.every_ms; }
    if (p.do === 'shot' || p.do === 'frames') imagens++;
    if (DURA.includes(p.do)) tempo += r.ms ?? 0;
    return r;
  });
  if (imagens > IMAGENS) throw new Error(`at most ${IMAGENS} images per call (each "shot" or "frames" is one); this asks for ${imagens}`);
  if (tempo > TEMPO) throw new Error(`the steps add up to ${Math.round(tempo / 1000)}s; the limit is ${TEMPO / 1000}s. Use "advance" to pass game time quickly`);
  return prontos;
}

/** O que abrir: { url } de um servidor desta máquina, ou { raiz, pagina } de um arquivo ou pasta do projeto. */
export function alvoDe({ path: caminho, url }) {
  if (Boolean(caminho) === Boolean(url)) throw new Error('give either "path" (an .html file or a folder with index.html) or "url" (a dev server on localhost)');
  if (url) {
    const u = URL.canParse(url) ? new URL(url) : null;
    if (!u || !['http:', 'https:'].includes(u.protocol) || !LOCAIS.includes(u.hostname) || u.username || u.password) throw new Error('url must be http(s)://localhost or 127.0.0.1, with the port of a dev server you started');
    return { url: u.href };
  }
  const [arquivo, busca = ''] = fs.existsSync(caminho) ? [caminho] : caminho.split(/(?=[?#])/, 2); // ?seed=1 junto do caminho
  if (!dentro(arquivo)) throw new Error(`${arquivo} is outside the project`);
  const inteiro = path.resolve(arquivo);
  const st = fs.statSync(inteiro, { throwIfNoEntry: false });
  if (!st) throw new Error(`${arquivo} does not exist`);
  if (st.isDirectory()) {
    if (!fs.existsSync(path.join(inteiro, 'index.html'))) throw new Error(`${arquivo} has no index.html. Build the web version first, or give the .html file`);
    return { raiz: inteiro, pagina: `/${busca}` };
  }
  if (!/\.html?$/i.test(inteiro)) throw new Error('path must be an .html file or a folder with index.html');
  const raiz = path.resolve(raizDoCaminho(inteiro));
  return { raiz, pagina: `/${path.relative(raiz, inteiro).split(path.sep).map(encodeURIComponent).join('/')}${busca}` };
}

// ---------- o que roda na página ----------

// Antes de qualquer script do jogo: anota que tipo de desenho cada canvas pediu. Perguntar depois criaria um contexto no canvas errado.
const ANOTA = `(() => { const vistos = [], g = HTMLCanvasElement.prototype.getContext;
Object.defineProperty(window, '__newcodexPlay', { value: vistos });
HTMLCanvasElement.prototype.getContext = function getContext(tipo, ...r) { const c = g.call(this, tipo, ...r); if (!vistos.some((v) => v.canvas === this)) vistos.push({ canvas: this, tipo, ok: Boolean(c) }); return c; }; })()`;
// Num mundo à parte, que o jogo não vê nem troca: o intervalo entre quadros.
const MEDE = `(() => { const s = globalThis.quadros = { t: [], pausa: false }; let antes;
const f = (t) => { if (antes !== undefined && !s.pausa && s.t.length < 20000) s.t.push(t - antes); antes = s.pausa ? undefined : t; requestAnimationFrame(f); }; requestAnimationFrame(f); })()`;
const DESENHO = `(() => { const v = (window.__newcodexPlay ?? []).filter((x) => x.canvas.isConnected).map((x) => ({ tipo: x.tipo, ok: x.ok, w: x.canvas.width, h: x.canvas.height, r: x.canvas.getBoundingClientRect() }))
  .sort((a, b) => b.r.width * b.r.height - a.r.width * a.r.height)[0]; return v ? { ...v, r: [v.r.x, v.r.y, v.r.width, v.r.height] } : null; })()`;

/** Numa página em branco do mesmo navegador: junta os quadros numa folha, mede a cor que domina o canvas e quanto muda de um quadro para o outro. */
const MONTA = `async ({ quadros, rotulos, area, colunas, lado }) => {
  const abre = async (b) => createImageBitmap(new Blob([Uint8Array.from(atob(b), (c) => c.charCodeAt(0))], { type: 'image/png' }));
  const fotos = await Promise.all(quadros.map(abre));
  const pinta = (f) => { const c = new OffscreenCanvas(f.width, f.height), x = c.getContext('2d', { willReadFrequently: true }); x.drawImage(f, 0, 0); return x; };
  const [x, y] = [Math.max(0, Math.round(area?.[0] ?? 0)), Math.max(0, Math.round(area?.[1] ?? 0))];
  const ate = (v, n) => Math.max(1, Math.min(n, Math.round(v)));
  const pontos = fotos.map((f) => { const p = pinta(f); const [w, h] = area ? [ate(area[2], f.width - x), ate(area[3], f.height - y)] : [f.width, f.height]; return new Uint32Array(p.getImageData(x, y, w, h).data.buffer); });
  const domina = pontos.map((p) => { let cor = 0, n = 0; for (const v of p) { if (!n) cor = v; n += v === cor ? 1 : -1; } n = 0; for (const v of p) if (v === cor) n++; return { cor: '#' + [cor & 255, (cor >> 8) & 255, (cor >> 16) & 255].map((v) => v.toString(16).padStart(2, '0')).join(''), parte: n / p.length }; });
  let mudou = 0;
  for (let i = 1; i < pontos.length; i++) { const [a, b] = [pontos[i - 1], pontos[i]]; let n = 0; if (a.length === b.length) { for (let k = 0; k < a.length; k++) if (a[k] !== b[k]) n++; } else n = b.length; mudou = Math.max(mudou, n / b.length); }
  const [fw, fh] = [fotos[0].width, fotos[0].height];
  const linhas = Math.ceil(fotos.length / colunas);
  const [folga, faixa] = fotos.length > 1 ? [4, 18] : [0, 0]; // o rótulo fica acima do quadro: por cima, taparia o placar
  const e = Math.min(1, (lado - folga * (colunas - 1)) / (fw * colunas), (lado - (folga + faixa) * linhas) / (fh * linhas));
  const [w, h] = [Math.round(fw * e), Math.round(fh * e)];
  const c = new OffscreenCanvas(w * colunas + folga * (colunas - 1), (h + faixa) * linhas + folga * (linhas - 1));
  const d = c.getContext('2d');
  d.fillStyle = '#777'; if (folga) d.fillRect(0, 0, c.width, c.height);
  d.imageSmoothingQuality = 'high';
  fotos.forEach((f, i) => { const [px, py] = [(i % colunas) * (w + folga), Math.floor(i / colunas) * (h + faixa + folga)]; d.drawImage(f, px, py + faixa, w, h); if (rotulos) { d.font = '13px sans-serif'; d.fillStyle = '#000'; d.fillRect(px, py, w, faixa); d.fillStyle = '#fff'; d.fillText(rotulos[i], px + 4, py + 13); } });
  let b = await c.convertToBlob({ type: 'image/png' });
  if (b.size > 600000) b = await c.convertToBlob({ type: 'image/jpeg', quality: 0.9 });
  const u = new Uint8Array(await b.arrayBuffer()); let s = '';
  for (let i = 0; i < u.length; i += 32768) s += String.fromCharCode(...u.subarray(i, i + 32768));
  return { dados: btoa(s), tipo: b.type, w: c.width, h: c.height, domina, mudou };
}`;

// ---------- a partida ----------

/** Junta os repetidos, na ordem em que apareceram. O segredo sai antes do corte. */
export class Lista {
  #m = new Map();
  total = 0;
  poe(t) { t = limpa(cofre.esconde(String(t))).replace(/\s+/g, ' ').trim().slice(0, 400); this.total++; this.#m.set(t, (this.#m.get(t) ?? 0) + 1); }
  mostra(titulo, n = 8) {
    if (!this.#m.size) return '';
    const todos = [...this.#m];
    return `${titulo} (${this.total}):\n${todos.slice(0, n).map(([t, v]) => `- ${t}${v > 1 ? ` [x${v}]` : ''}`).join('\n')}${todos.length > n ? `\n[${todos.length - n} more kinds]` : ''}`;
  }
}

class Partida {
  erros = new Lista();
  excecoes = new Lista();
  avisos = new Lista();
  pedidos = new Lista();
  fechados = new Lista();
  bloqueados = new Map();
  intervalos = [];
  segura = new Map(); // code -> tecla apertada
  mouse = { x: 0, y: 0, buttons: 0 };
  rede = { n: 0, bytes: 0 };
  #url = new Map();

  constructor(cdp, sinal) { Object.assign(this, { cdp, sinal }); }

  page(method, params, prazo) { return this.cdp.manda(method, params, this.sessao, prazo); }

  async comeca({ largura, altura }) {
    const { targetInfos } = await this.cdp.manda('Target.getTargets');
    const { targetId } = targetInfos.find((t) => t.type === 'page') ?? await this.cdp.manda('Target.createTarget', { url: 'about:blank' });
    this.alvo = targetId;
    ({ sessionId: this.sessao } = await this.cdp.manda('Target.attachToTarget', { targetId, flatten: true }));
    this.cdp.ouve((m, p, s) => { if (!s || s === this.sessao) this.#evento(m, p); });
    this.principal = (await this.page('Page.getFrameTree')).frameTree.frame.id;
    await Promise.all([
      this.cdp.manda('Target.setDiscoverTargets', { discover: true }),
      this.cdp.manda('Browser.setDownloadBehavior', { behavior: 'deny', eventsEnabled: true }),
      ...['Page.enable', 'Runtime.enable', 'Network.enable', 'Log.enable', 'Inspector.enable'].map((x) => this.page(x)),
      this.page('Page.addScriptToEvaluateOnNewDocument', { source: ANOTA }),
      this.page('Page.addScriptToEvaluateOnNewDocument', { source: MEDE, worldName: 'newcodex' }),
      this.page('Emulation.setFocusEmulationEnabled', { enabled: true }),
      this.tela({ width: largura, height: altura }),
    ]);
  }

  #evento(m, p) {
    if (m === 'Runtime.exceptionThrown') { const d = p.exceptionDetails; this.excecoes.poe(d.exception?.description?.split('\n').slice(0, 3).join(' ') ?? `${d.text} ${d.exception?.value ?? ''}`); }
    else if (m === 'Runtime.consoleAPICalled' && ['error', 'assert', 'warning'].includes(p.type)) (p.type === 'warning' ? this.avisos : this.erros).poe(p.args.map((a) => a.value ?? a.description ?? a.type).join(' '));
    else if (m === 'Log.entryAdded') { if (p.entry.level === 'error' && p.entry.source !== 'network') this.erros.poe(p.entry.text); } // o de rede já sai em failed requests
    else if (m === 'Runtime.executionContextCreated') { const c = p.context; if (c.auxData?.frameId === this.principal && c.name === 'newcodex') this.mundo = c.id; }
    else if (m === 'Runtime.executionContextsCleared') this.mundo = undefined;
    else if (m === 'Network.requestWillBeSent') { this.#url.set(p.requestId, p.request.url); if (!p.request.url.startsWith('data:')) this.rede.n++; }
    else if (m === 'Network.loadingFinished') this.rede.bytes += p.encodedDataLength;
    else if (m === 'Network.responseReceived') { if (p.response.status >= 400 && !p.response.url.endsWith('/favicon.ico')) this.pedidos.poe(`${p.response.status} ${this.#curta(p.response.url)}`); }
    else if (m === 'Network.loadingFailed') this.#falhou(p);
    else if (m === 'Page.loadEventFired') this.carregou?.();
    else if (m === 'Page.javascriptDialogOpening') { if (p.type !== 'beforeunload') this.fechados.poe(`${p.type}: ${p.message}`); this.page('Page.handleJavaScriptDialog', { accept: p.type === 'beforeunload' }).catch(() => {}); }
    else if (m === 'Target.targetCreated') { if (p.targetInfo.openerId === this.alvo) { this.fechados.poe(`popup: ${p.targetInfo.url || '(no address yet)'}`); this.cdp.manda('Target.closeTarget', { targetId: p.targetInfo.targetId }).catch(() => {}); } }
    else if (m === 'Browser.downloadWillBegin') this.fechados.poe(`download: ${p.suggestedFilename}`);
    else if (m === 'Inspector.targetCrashed') { this.quebrou = true; this.cdp.desiste('the page crashed'); }
  }

  #curta(url) { return this.origem && url.startsWith(this.origem) ? url.slice(this.origem.length) : url.slice(0, 200); }

  #falhou({ requestId, errorText, canceled }) {
    const url = this.#url.get(requestId) ?? '';
    if (canceled || url.endsWith('/favicon.ico')) return;
    const host = URL.canParse(url) ? new URL(url).hostname : '';
    if (host && !this.aberta && !LOCAIS.includes(host) && !this.hosts.includes(host)) this.bloqueados.set(host, (this.bloqueados.get(host) ?? 0) + 1);
    else this.pedidos.poe(`${errorText} ${this.#curta(url)}`);
  }

  async tela({ width, height, mobile = false }) {
    this.tamanho = { width, height };
    await this.page('Emulation.setDeviceMetricsOverride', { width, height, deviceScaleFactor: 1, mobile });
    await this.page('Emulation.setTouchEmulationEnabled', { enabled: mobile, ...(mobile && { maxTouchPoints: 5 }) });
  }

  /** Abre ou recarrega, e espera o jogo se dizer pronto, se ele usar `window.__ready`. */
  async abre(url, primeira) {
    const carrega = new Promise((ok) => { this.carregou = ok; });
    const inicio = Date.now();
    const { errorText, loaderId } = await this.page('Page.navigate', { url }, 30_000);
    if (errorText) { if (primeira) throw new Error(`could not open ${url}: ${errorText}${errorText.includes('REFUSED') ? '. Is the dev server running?' : ''}`); throw new Error(errorText); }
    if (!loaderId) await this.page('Page.reload'); // com um #trecho, ir ao mesmo endereço não sai da página nem avisa que carregou
    await Promise.race([carrega, espera(20_000, undefined, { signal: this.sinal, ref: false })]);
    this.carga = Date.now() - inicio;
    if (await this.#pagina("'__ready' in window")) {
      const ate = Date.now() + 15_000;
      while (!(this.pronto = await this.#pagina('Promise.race([Promise.resolve(window.__ready), new Promise((r) => setTimeout(r, 100, false))]).then(Boolean)')) && Date.now() < ate) await this.dorme(50);
    }
    await this.dorme(50); // o primeiro quadro
  }

  async dorme(ms) { await espera(ms, undefined, { signal: this.sinal }); if (this.quebrou) throw Object.assign(new Error('the page crashed'), { acabou: true }); }

  /** Avalia na página. O erro do código dela vira o nosso, com a mensagem. */
  async #pagina(expression, { repl = false, prazo } = {}) {
    let r = await this.page('Runtime.evaluate', { expression, awaitPromise: true, returnByValue: !repl, replMode: repl }, prazo);
    // Com `await` solto (repl), o navegador não espera uma promessa que seja o último valor: aqui ela é esperada, e o valor, copiado.
    if (repl && !r.exceptionDetails && r.result.objectId) r = await this.page('Runtime.callFunctionOn', { objectId: r.result.objectId, functionDeclaration: 'async function () { return await this; }', awaitPromise: true, returnByValue: true }, prazo);
    if (r.exceptionDetails) throw new Error(r.exceptionDetails.exception?.description?.split('\n')[0] ?? r.exceptionDetails.exception?.value ?? r.exceptionDetails.text);
    return r.result.value ?? (r.result.type === 'undefined' ? undefined : r.result.unserializableValue ?? null);
  }

  /** O que nós fazemos na página não conta como quadro lento do jogo. */
  async #parado(faz) {
    await this.colhe(true);
    try { return await faz(); } finally { await this.colhe(false).catch(() => {}); }
  }

  async colhe(pausa) {
    if (!this.mundo) return;
    const r = await this.page('Runtime.evaluate', { contextId: this.mundo, expression: `quadros.pausa = ${pausa}; quadros.t.splice(0)`, returnByValue: true }).catch((e) => { if (e.travou) throw e; return null; });
    this.intervalos.push(...r?.result?.value ?? []);
  }

  // ---------- entrada de verdade ----------

  get modificadores() { return [...this.segura.values()].reduce((s, t) => s | (t.bit ?? 0), 0); }

  async baixa(nome) {
    const t = teclaDe(nome);
    if (this.segura.has(t.code)) return;
    this.segura.set(t.code, t);
    const { bit, text, ...resto } = t;
    const envia = (autoRepeat) => { const maiuscula = this.modificadores & 8 && /^[a-z]$/.test(t.key) ? t.key.toUpperCase() : t.key; const escreve = text && !(this.modificadores & 3) && { text: maiuscula === ' ' || text === '\r' ? text : maiuscula }; return this.page('Input.dispatchKeyEvent', { type: text ? 'keyDown' : 'rawKeyDown', ...resto, key: maiuscula, ...escreve, modifiers: this.modificadores, autoRepeat }); };
    await envia(false);
    // Segurada, a última tecla se repete, como num teclado: um jogo que conta cada keydown mostra aqui o defeito que a pessoa veria.
    clearTimeout(this.repete);
    const repete = () => { if (this.segura.has(t.code)) { envia(true).catch(() => {}); this.repete = setTimeout(repete, 33); } };
    this.repete = setTimeout(repete, 500);
  }

  async solta(nome) {
    const { bit, text, ...t } = teclaDe(nome);
    if (!this.segura.delete(t.code)) return;
    await this.page('Input.dispatchKeyEvent', { type: 'keyUp', ...t, modifiers: this.modificadores });
  }

  #mouse(type, mais = {}) { return this.page('Input.dispatchMouseEvent', { type, x: this.mouse.x, y: this.mouse.y, buttons: this.mouse.buttons, modifiers: this.modificadores, ...mais }); }

  async #vai(x, y, ms = 0) {
    const de = { ...this.mouse };
    const n = Math.max(1, Math.round(ms / 16));
    for (let i = 1; i <= n; i++) {
      Object.assign(this.mouse, { x: de.x + ((x - de.x) * i) / n, y: de.y + ((y - de.y) * i) / n });
      await this.#mouse('mouseMoved', { button: this.mouse.buttons & 1 ? 'left' : this.mouse.buttons & 2 ? 'right' : 'none' });
      if (n > 1) await this.dorme(16);
    }
  }

  async #botao(baixa, button = 'left') {
    const bit = { left: 1, right: 2, middle: 4 }[button];
    this.mouse.buttons = baixa ? this.mouse.buttons | bit : this.mouse.buttons & ~bit;
    await this.#mouse(baixa ? 'mousePressed' : 'mouseReleased', { button, clickCount: 1 });
  }

  async #ponto(p) {
    if (typeof p.selector !== 'string') return [p.x ?? this.mouse.x, p.y ?? this.mouse.y];
    const r = await this.#pagina(`(() => { const e = document.querySelector(${JSON.stringify(p.selector)}); if (!e) return null; const r = e.getBoundingClientRect(); return [r.x + r.width / 2, r.y + r.height / 2, r.width * r.height]; })()`);
    if (!r) throw new Error(`nothing matches ${p.selector}`);
    if (!r[2]) throw new Error(`${p.selector} is not visible`);
    return r;
  }

  /** Um programa curto do modelo diz, a cada olhada, que teclas segurar; quem as aperta é o navegador. */
  async #bot({ code, ms }) {
    const ate = Date.now() + ms;
    const inicio = Date.now();
    let [olhadas, apertos, dele] = [0, 0, []];
    try {
      for (; Date.now() < ate; olhadas++) {
        const quer = await this.#pagina(`(${code}\n)`);
        if (quer === 'stop' || quer === false) return `stopped by its own code after ${((Date.now() - inicio) / 1000).toFixed(1)}s, ${apertos} key presses`;
        if (!Array.isArray(quer ?? [])) throw new Error('the bot code must return a list of keys to hold now, or "stop"');
        const agora = (quer ?? []).slice(0, 6);
        for (const k of dele.filter((x) => !agora.includes(x))) await this.solta(k);
        for (const k of agora.filter((x) => !dele.includes(x))) { await this.baixa(k); apertos++; }
        dele = agora;
        await this.dorme(30);
      }
      return `time is up after ${(ms / 1000).toFixed(1)}s, ${apertos} key presses; it never returned "stop"`;
    } finally { for (const k of dele) await this.solta(k).catch(() => {}); }
  }

  // ---------- olhar ----------

  async #foto() { return (await this.page('Page.captureScreenshot', { format: 'png', optimizeForSpeed: true }, 20_000)).data; }

  async #fotografa(p) {
    return this.#parado(async () => {
      const desenho = await this.#pagina(DESENHO).catch((e) => { if (e.travou) throw e; return null; });
      if (p.do === 'shot') { const quadros = [await this.#foto()]; return { quadros, desenho, nome: p.name }; }
      const [quadros, rotulos] = [[], []];
      const inicio = Date.now();
      for (let i = 0; i < p.count; i++) {
        if (i && p.advance) await this.#pagina(`window.advanceTime(${p.every_ms})`);
        else if (i) await this.dorme(Math.max(0, inicio + i * p.every_ms - Date.now()));
        rotulos.push(`${i + 1}: +${p.advance ? Math.round(i * p.every_ms) : Date.now() - inicio} ms`);
        quadros.push(await this.#foto());
      }
      return { quadros, rotulos, desenho, nome: p.name };
    });
  }

  /** Faz um passo. Devolve o texto que ele tem a dizer, ou nada. */
  async faz(p) {
    switch (p.do) {
      case 'wait': case 'measure': await this.dorme(p.ms); return;
      case 'press': for (const k of p.keys) await this.baixa(k); try { await this.dorme(p.ms); } finally { for (const k of [...p.keys].reverse()) await this.solta(k); } return;
      case 'down': for (const k of p.keys) await this.baixa(k); return;
      case 'up': for (const k of p.keys) await this.solta(k); return;
      case 'move': { const [x, y] = await this.#ponto(p); return void await this.#vai(x, y, p.ms); }
      case 'click': { const [x, y] = await this.#ponto(p); await this.#vai(x, y); await this.#botao(true, p.button); await this.dorme(p.ms); return void await this.#botao(false, p.button); }
      case 'mouse_down': { const [x, y] = await this.#ponto(p); await this.#vai(x, y); return void await this.#botao(true, p.button); }
      case 'mouse_up': { const [x, y] = await this.#ponto(p); await this.#vai(x, y); return void await this.#botao(false, p.button); }
      case 'drag': { const [x, y] = await this.#ponto(p); await this.#vai(x, y); await this.#botao(true, p.button); await this.#vai(p.to_x, p.to_y, p.ms); return void await this.#botao(false, p.button); }
      case 'wheel': { const [x, y] = await this.#ponto(p); Object.assign(this.mouse, { x, y }); return void await this.#mouse('mouseWheel', { deltaX: 0, deltaY: p.amount ?? 100 }); }
      case 'tap': { const [x, y] = await this.#ponto(p); await this.page('Input.dispatchTouchEvent', { type: 'touchStart', touchPoints: [{ x, y }] }); await this.dorme(p.ms); return void await this.page('Input.dispatchTouchEvent', { type: 'touchEnd', touchPoints: [] }); }
      case 'advance': await this.#parado(() => this.#pagina(`window.advanceTime(${p.ms})`, { prazo: 60_000 })); return;
      case 'state': return this.#parado(() => this.#pagina('window.render_game_to_text()').then(emTexto));
      case 'eval': return this.#parado(() => this.#pagina(p.code, { repl: true, prazo: 30_000 }).then(emTexto));
      case 'until': {
        const inicio = Date.now();
        for (;;) {
          if (await this.#pagina(`(async () => Boolean(await (${p.code}\n)))()`)) return `true after ${((Date.now() - inicio) / 1000).toFixed(1)}s`;
          if (Date.now() - inicio >= p.ms) return `still false after ${(p.ms / 1000).toFixed(1)}s`;
          await this.dorme(50);
        }
      }
      case 'bot': return this.#bot(p);
      case 'viewport': await this.tela(p); return void await this.dorme(200);
      case 'reload': {
        await this.colhe(false);
        const u = new URL(this.url);
        if (typeof p.query === 'string') u.search = p.query;
        await this.abre(u.href);
        return;
      }
      default: this.fotos.push({ n: this.fotos.length + 1, ...await this.#fotografa(p) }); return `image ${this.fotos.length}${p.name ? ` (${limpa(p.name).slice(0, 60)})` : ''}`;
    }
  }
}

const emTexto = (v) => (typeof v === 'string' ? v : v === undefined ? 'undefined' : JSON.stringify(v));
const corta = (t, n) => { t = limpa(cofre.esconde(t)); return t.length > n ? `${t.slice(0, n)} [... ${t.length - n} more characters]` : t; };
/** Média e percentis, em ms, com o mínimo de quadros para dizer algo. */
export function tempos(intervalos) {
  if (intervalos.length < 20) return null;
  const o = intervalos.toSorted((a, b) => a - b);
  const p = (q) => o[Math.min(o.length - 1, Math.floor(o.length * q))];
  return { n: o.length, media: o.reduce((s, v) => s + v, 0) / o.length, p95: p(0.95), p99: p(0.99), max: o.at(-1) };
}
const descreve = ({ do: d, ...p }) => `${d}${Object.entries(p).filter(([, v]) => v !== undefined).map(([k, v]) => ` ${k}=${Array.isArray(v) ? v.join('+') : v}`).join('')}`;

async function monta(cdp, fotos) {
  if (!fotos.length) return [];
  const { targetId } = await cdp.manda('Target.createTarget', { url: 'about:blank', background: true });
  const { sessionId } = await cdp.manda('Target.attachToTarget', { targetId, flatten: true });
  const prontas = [];
  for (const { quadros, rotulos, desenho } of fotos) {
    const colunas = quadros.length > 1 ? Math.min(4, Math.ceil(Math.sqrt(quadros.length))) : 1;
    const r = await cdp.manda('Runtime.evaluate', { expression: `(${MONTA})(${JSON.stringify({ quadros, rotulos, area: desenho?.r, colunas, lado: 1600 })})`, awaitPromise: true, returnByValue: true }, sessionId, 60_000);
    if (r.exceptionDetails) throw new Error(`could not compose an image: ${r.exceptionDetails.exception?.description ?? r.exceptionDetails.text}`);
    prontas.push(r.result.value);
  }
  return prontas;
}

/** O que as imagens provam sozinhas, sem ninguém interpretar. */
function fatosDaImagem({ quadros, desenho }, { domina, mudou }, { janela }) {
  const fatos = [];
  const cheia = domina.findIndex((d) => d.parte >= 0.985);
  if (cheia >= 0) {
    const { cor, parte } = domina[cheia];
    fatos.push(`${quadros.length > 1 ? `in frame ${cheia + 1}, ` : ''}${parte === 1 ? 'every pixel' : `${(parte * 100).toFixed(1)}%`} of the ${desenho ? 'canvas area' : 'page'} is the single colour ${cor}`);
    if (desenho?.tipo === 'webgpu' && !janela && cor === '#000000') fatos.push('the canvas uses WebGPU, and headless Chrome is known to capture WebGPU as black, on Windows above all, with no error: play it again with window: true before calling it a bug');
  }
  if (quadros.length > 1) fatos.push(mudou ? `at most ${(mudou * 100).toFixed(mudou < 0.01 ? 2 : 0)}% of the pixels change from one frame to the next` : 'all the frames are identical: nothing moved');
  return fatos;
}

/** `verbo` e `rede` são do check_page (web.mjs): uma página comum pode buscar o que precisa fora, e vê-la não conta como jogar. */
export async function joga(args, { sinal, ui, chamada, sessao }, { verbo = 'Played', rede: aberta = false } = {}) {
  const passos = confere(args.steps);
  const alvo = alvoDe(args);
  const hosts = args.hosts ?? [];
  if (hosts.length > 10 || hosts.some((h) => typeof h !== 'string' || !/^[a-z0-9-]+(\.[a-z0-9-]+)+$/i.test(h))) throw new Error('hosts takes up to 10 plain host names, such as "cdn.jsdelivr.net"');
  const [largura, altura] = [args.width ?? 1280, args.height ?? 720];
  if (!(largura >= 200 && largura <= 3840 && altura >= 200 && altura <= 2160)) throw new Error('width must be 200 to 3840 and height 200 to 2160');
  // O projeto como está agora é o que vai ser jogado: o fim do pedido compara com isto.
  const dono = sessao?.dono;
  const foto = aberta ? null : await dono?.fotos.tira().catch(() => null);
  const janela = Boolean(args.window);
  let servidor, navegador, partida;
  const texto = [];
  try {
    if (alvo.raiz) servidor = await serve(alvo.raiz, { isola: args.isolate, ligacoes: sessao?.isolada?.ligacoes, nega: sessao?.travas?.naoLe });
    navegador = await abre({ janela, hosts, largura, altura, sinal, rede: aberta });
    partida = new Partida(navegador.cdp, sinal);
    Object.assign(partida, { hosts, aberta, fotos: [], origem: servidor?.origem ?? new URL(alvo.url).origin, url: alvo.url ?? servidor.origem + alvo.pagina });
    await partida.comeca({ largura, altura });
    await partida.abre(partida.url, true);
    const ate = Date.now() + TEMPO;
    const inicio = Date.now();
    let [feitos, resta, parou] = [0, TUDO, ''];
    for (const [i, p] of passos.entries()) {
      ui?.andamento?.(chamada, tr`passo ${i + 1} de ${passos.length}: ${descreve(p).slice(0, 80)}`);
      if (Date.now() > ate) { parou = `stopped before step ${i + 1}: the time limit of ${TEMPO / 1000}s is over`; break; }
      try {
        const dito = await partida.faz(p);
        if (dito !== undefined) { const t = corta(dito, Math.min(TEXTO, resta)); resta = Math.max(200, resta - t.length); texto.push(`${i + 1} ${p.do}: ${t}`); }
      } catch (e) {
        sinal?.throwIfAborted();
        if (e.travou || e.acabou) { parou = `stopped at step ${i + 1} (${p.do}): ${e.message}`; break; }
        texto.push(`${i + 1} ${p.do}: failed: ${corta(e.message, 600)}`);
      }
      feitos++;
    }
    clearTimeout(partida.repete);
    const duracao = Date.now() - inicio;
    if (!parou) await partida.colhe(false).catch(() => {});
    const desenho = parou ? undefined : await partida.page('Runtime.evaluate', { expression: DESENHO, returnByValue: true }, 3000).then((r) => r.result.value ?? null, () => undefined);
    const placa = await navegador.cdp.manda('SystemInfo.getInfo', {}, undefined, 5000).then((r) => r.gpu.auxAttributes?.glRenderer, () => '');
    const prontas = navegador.cdp.fechado ? [] : await monta(navegador.cdp, partida.fotos);
    const [{ excecoes, erros, avisos, pedidos, fechados, bloqueados, rede }, t] = [partida, tempos(partida.intervalos)];
    const deMemoria = /SwiftShader|llvmpipe|Basic Render/i.test(placa); // nomes que o próprio desenhista por software dá a si
    const imagens = prontas.map((f, i) => {
      const { nome, quadros, desenho: d } = partida.fotos[i];
      const arq = path.join((fs.mkdirSync(SAIDAS, { recursive: true, mode: 0o700 }), SAIDAS), `play-${Date.now()}-${process.hrtime.bigint() % 100000n}${f.tipo === 'image/png' ? '.png' : '.jpg'}`);
      fs.writeFileSync(arq, Buffer.from(f.dados, 'base64'), { mode: 0o600 });
      const fatos = fatosDaImagem({ quadros, desenho: d }, f, { janela });
      return [`Image ${i + 1}${nome ? ` (${corta(String(nome), 60)})` : ''}, ${quadros.length > 1 ? `${quadros.length} frames, ` : ''}${f.w}x${f.h}, saved in ${arq}${fatos.map((x) => `\n- ${x}`).join('')}`, { type: 'input_image', image_url: `data:${f.tipo};base64,${f.dados}` }];
    });
    // Um script que não carregou deixa a página vazia sem exceção nenhuma: também é erro, tenha faltado o arquivo ou a rede.
    if (dono?.turnoAtual && !aberta) dono.turnoAtual.jogada = { foto, erros: [excecoes.total, erros.total, pedidos.total, ...bloqueados.values()].reduce((s, v) => s + v, 0), parou: Boolean(parou) };
    const cabeca = [
      `${verbo} ${args.path ?? alvo.url} at ${largura}x${altura}${janela ? ' in a window' : ', headless'}. Loaded in ${partida.carga} ms: ${rede.n} requests, ${Math.round(rede.bytes / 1000)} KB.${partida.pronto === false ? ' window.__ready never became true in 15s.' : ''}`,
      `Steps done: ${feitos} of ${passos.length}, in ${(duracao / 1000).toFixed(1)}s.${parou ? ` Not finished: ${parou}.` : ''}`,
      texto.join('\n'),
      excecoes.total + erros.total ? '' : 'No uncaught exceptions and no console errors.',
      excecoes.mostra('Uncaught exceptions'), erros.mostra('Console errors'), avisos.mostra('Console warnings', 3), pedidos.mostra('Failed requests'), fechados.mostra('Dismissed by the tool'),
      bloqueados.size && `Not loaded, because other hosts are off: ${[...bloqueados].map(([h, n]) => `${h} [x${n}]`).join(', ')}. If the game needs one, pass it in hosts.`,
      t ? `Frame times over ${t.n} frames, outside screenshots and evals: mean ${t.media.toFixed(1)} ms, p95 ${t.p95.toFixed(1)}, p99 ${t.p99.toFixed(1)}, max ${t.max.toFixed(1)}. ${deMemoria ? `Drawn by software (${placa}): this says nothing about speed on the user's GPU.` : placa ? `Drawn by ${placa}.` : ''}` : 'Too few frames to give frame times.',
      desenho ? `Largest canvas: ${desenho.tipo}${desenho.ok ? '' : ', which the browser refused to create'}, ${desenho.w}x${desenho.h}, shown at ${desenho.r.slice(2).map(Math.round).join('x')} in a ${partida.tamanho.width}x${partida.tamanho.height} page.` : desenho === null && 'No canvas asked for a drawing context.',
    ].filter(Boolean).join('\n');
    return imagens.length ? [{ type: 'input_text', text: cabeca }, ...imagens.flatMap(([t2, img]) => [{ type: 'input_text', text: t2 }, img])] : cabeca;
  } finally {
    clearTimeout(partida?.repete);
    servidor?.fecha();
    await navegador?.fecha();
  }
}

const P = { type: 'string' };
const N = { type: 'number' };
export const FERRAMENTAS_JOGO = {
  play_game: {
    // Nada no projeto muda: o servidor só lê e o perfil é temporário. Mas roda o código dele, e por isso pergunta como um comando.
    // Um "sempre" vale para os mesmos endereços de fora: o dado a um jogo sem rede não abre a rede depois.
    executa: (a, contexto) => joga(a, contexto), soRoda: true, chave: (a) => ['play_game', ...(a.hosts ?? []).map(String).toSorted()].join(' '), caminhos: (a) => (a.path ? [a.path.split(/[?#]/)[0]] : []),
    mostra: (a) => limpa(`${tr`jogar ${a.path ?? a.url ?? ''}`}${a.window ? tr` numa janela` : ''}${a.hosts?.length ? tr` com acesso a ${a.hosts.join(', ')}` : ''}\n${(a.steps ?? []).map((p) => descreve(p ?? {})).join('\n')}`),
    descricao: `Open a browser game in Chrome or Edge and play it with real keyboard and mouse events, then read what happened: the images you asked for, game state, console errors, uncaught exceptions, failed requests and frame times. Each call starts from a fresh page. Steps run in order:
- wait, press (hold "keys" together for ms), down and up (keys stay held across steps), move, click, drag, mouse_down, mouse_up, wheel, tap: input. Points are x and y in page pixels, or a CSS selector.
- until: wait until "code" is true. bot: every ~30 ms "code" returns the list of keys to hold now, or "stop"; it plays in reaction to the state, with real key events, so it is how to win or lose a level.
- state: window.render_game_to_text(). advance: window.advanceTime(ms). eval: any expression. These need the game's own hooks. A win reached by eval or by setting state proves nothing about playing.
- shot: one image. frames: "count" images every_ms apart on one sheet, to judge motion; with advance: true each step is exact game time.
- measure: let it run for frame times. viewport: another size, mobile: true for touch. reload: with "query", such as "?seed=1&scene=boss".
Up to ${PASSOS} steps, ${TEMPO / 1000}s and ${IMAGENS} images.`,
    parametros: {
      path: { ...P, description: 'An .html file of the project, served from the project folder, or a folder with index.html, served as the site root (a web build). May end in ?query' },
      url: { ...P, description: 'Instead of path: the page of a dev server on localhost' },
      steps: { type: 'array', description: 'Omit for: wait 1 s, shot', items: { type: 'object', properties: {
        do: { type: 'string', enum: FAZEM }, ms: { ...N, description: 'how long, or how much game time for advance' }, keys: { type: 'array', items: P, description: 'e.g. KeyW, ArrowLeft, Space, Enter, ShiftLeft' }, code: P,
        x: N, y: N, to_x: N, to_y: N, selector: P, button: { type: 'string', enum: ['left', 'right', 'middle'] }, amount: { ...N, description: 'wheel pixels, positive is down' },
        name: { ...P, description: 'label of the image' }, count: N, every_ms: N, advance: { type: 'boolean' }, width: N, height: N, mobile: { type: 'boolean' }, query: P,
      }, required: ['do'] } },
      width: { type: 'integer', description: '1280 if omitted' }, height: { type: 'integer', description: '720 if omitted' },
      window: { type: 'boolean', description: 'Open a visible window on the user\'s screen. Needed for WebGPU on Windows, which headless captures as black' },
      hosts: { type: 'array', items: P, description: 'Other hosts the page may reach, such as a CDN. None by default' },
      isolate: { type: 'boolean', description: 'Serve path with the headers that threads need (SharedArrayBuffer)' },
    },
    obrigatorios: [],
  },
};
