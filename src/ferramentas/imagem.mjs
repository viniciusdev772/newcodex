// Imagens: gerar (pelo Codex oficial ou pelo OpenRouter), renderizar SVG e HTML (pelo Chrome) e desenhar no terminal (Sixel).
// A assinatura não libera a ferramenta image_generation para outros apps (medido em dez/2026); o Codex CLI, sim.
import { execFile } from 'node:child_process';
import { createInterface } from 'node:readline';
import { promisify } from 'node:util';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { pathToFileURL } from 'node:url';
import { inflateSync } from 'node:zlib';
import { acha } from '../acp/processo.mjs';
import { podeEditar } from '../agente/equipe.mjs';
import { lanca } from '../mcp/mcp.mjs';
import { chama, chave } from '../provedores/openrouter.mjs';
import { cofre } from './cofre.mjs';
import { SAIDAS, dentro, limpa, mata } from './ferramentas.mjs';
import { mosaico, redimensiona, tamanhoEmCelulas } from './mosaico.mjs';
import { tr } from '../idioma.mjs';

const roda = promisify(execFile);
export const FOTO = /\.(png|jpe?g|webp|gif|bmp)$/i;
const DESENHO = /\.(svg|html?)$/i;
const temporario = (ext) => { fs.mkdirSync(SAIDAS, { recursive: true, mode: 0o700 }); return path.join(SAIDAS, `img-${Date.now()}-${process.hrtime.bigint() % 100000n}${ext}`); };

export const ehImagem = (arquivo) => FOTO.test(arquivo) || /\.svg$/i.test(arquivo);

/** Destino de um link do modelo: { url }, { arquivo } que existe, ou null. Caminho de rede não: só tocar nele já envia credenciais do Windows. */
export function destino(link) {
  if (/^https?:\/\//i.test(link)) return URL.canParse(link) ? { url: new URL(link).href } : null;
  let p = link.replace(/^file:\/\/\/?(?=[a-z]:|\/)/i, '');
  for (const t of [p, p.replace(/(%[0-9a-f]{2})+/gi, (x) => { try { return decodeURIComponent(x); } catch { return x; } })]) {
    p = t.replace(/(?<=\.\w{1,8})(:\d+(:\d+)?|#L\d+.*)$/, ''); // src/a.js:42
    if (!/^[\\/]{2}/.test(p) && !/^[a-z][a-z+.-]+:/i.test(p) && fs.existsSync(p)) return { arquivo: path.resolve(p) };
  }
  return null;
}

const ABRE_NO_APP = /\.(png|jpe?g|webp|gif|bmp|svg|pdf|html?|txt|md|csv|json|mp4|webm|mp3|wav)$/i;
/** Abre um link em que você clicou. O que poderia executar algo não abre: aparece selecionado na pasta. */
export function abre(link, { abreUrl, mostraNaPasta = (arq) => execFile('explorer.exe', [`/select,${arq}`], () => {}) }) {
  const d = destino(link);
  if (!d) return false;
  if (d.url) abreUrl(d.url);
  else if (ABRE_NO_APP.test(d.arquivo) || process.platform !== 'win32') abreUrl(d.arquivo);
  else mostraNaPasta(d.arquivo);
  return true;
}

/** A imagem que esta chamada mostra, ou undefined. */
export function imagemDa(nome, args = {}) {
  if (nome === 'write_file' && /\.svg$/i.test(args.path ?? '')) return args.path;
  if (nome === 'generate_image') return args.path;
  if (nome === 'render_image') return args.output ?? (ehImagem(args.path) ? args.path : undefined);
  if (nome === 'read_file' && FOTO.test(args.path ?? '')) return args.path;
}

// ---------- gerar ----------

/** Quem gera (/images by): 'codex', 'openrouter' ou nada, que é automático. Vem da configuração, uma vez, ao abrir. */
export const gerador = { quem: undefined, modelo: undefined };
export const MODELO_DE_IMAGEM = 'openai/gpt-image-2.6-flare';
/** No automático, o Codex se estiver instalado; senão, a chave do OpenRouter. Nunca passa de um para o outro sozinho: o segundo cobra por imagem. */
const peloOpenRouter = () => gerador.quem === 'openrouter' || (!gerador.quem && !acha('codex') && Boolean(chave()));

async function gera(args, contexto) {
  const { path: destino, references = [] } = args;
  if (!/\.png$/i.test(destino)) throw new Error('path must end in .png');
  if (fs.existsSync(destino)) throw new Error(`${destino} already exists; choose another name`);
  for (const r of references) if (typeof r !== 'string' || !FOTO.test(r) || !fs.existsSync(r)) throw new Error(`reference is not an existing image: ${r}`);
  const inicio = Date.now();
  const relogio = setInterval(() => contexto.ui?.andamento?.(contexto.chamada, tr`gerando há ${Math.round((Date.now() - inicio) / 1000)}s`), 1000);
  let bytes;
  try { bytes = await (peloOpenRouter() ? noOpenRouter : noCodex)({ ...args, references }, contexto); } finally { clearInterval(relogio); }
  fs.mkdirSync(path.dirname(path.resolve(destino)), { recursive: true });
  fs.writeFileSync(destino, bytes, { flag: 'wx' });
  return [{ type: 'input_text', text: `${destino} created. Check it against the request:` }, paraModelo(destino)];
}

/** Pago por imagem, com a chave da pessoa: https://openrouter.ai/docs/guides/overview/multimodal/image-generation */
async function noOpenRouter({ prompt, references }, { sinal, sessao }) {
  const model = gerador.modelo ?? MODELO_DE_IMAGEM;
  const tipo = (r) => path.extname(r).slice(1).toLowerCase().replace('jpg', 'jpeg');
  const r = await chama('/images', { conta: sessao?.conta, sinal: AbortSignal.any([sinal, AbortSignal.timeout(600_000)].filter(Boolean)), corpo: { model, prompt, n: 1, ...(model.startsWith('openai/') && { output_format: 'png' }),
    ...(references.length && { input_references: references.map((f) => ({ type: 'image_url', image_url: { url: `data:image/${tipo(f)};base64,${fs.readFileSync(f, 'base64')}` } })) }) } });
  const { data, usage } = await r.json();
  if (sessao?.gasto) sessao.gasto.dolares += usage?.cost ?? 0;
  if (!data?.[0]?.b64_json) throw new Error(`OpenRouter (${model}) answered without an image`);
  return emPng(Buffer.from(data[0].b64_json, 'base64'), sinal);
}

/** Há modelo que só devolve JPEG ou WebP: quem converte é o navegador, que lê todos. */
async function emPng(bytes, sinal) {
  if (bytes.length > 8 && bytes.readUInt32BE(0) === 0x89504e47) return bytes;
  const { cdp, fecha } = await (await import('./navegador.mjs')).abre({ sinal });
  try {
    const { targetId } = await cdp.manda('Target.createTarget', { url: 'about:blank' });
    const { sessionId } = await cdp.manda('Target.attachToTarget', { targetId, flatten: true });
    const r = await cdp.manda('Runtime.evaluate', { awaitPromise: true, returnByValue: true, expression: `(async () => { const i = new Image(); i.src = 'data:image/jpeg;base64,${bytes.toString('base64')}'; await i.decode(); const c = document.createElement('canvas'); c.width = i.naturalWidth; c.height = i.naturalHeight; c.getContext('2d').drawImage(i, 0, 0); return c.toDataURL('image/png').split(',')[1]; })()` }, sessionId, 60_000);
    if (!r.result?.value) throw new Error('the image came in a format that could not be read');
    return Buffer.from(r.result.value, 'base64');
  } finally { await fecha(); }
}

/** O Codex roda numa pasta vazia, só lendo, sem a sua configuração (nem os seus servidores MCP). */
async function noCodex({ prompt, references }, { sinal }) {
  const vazia = path.join(SAIDAS, 'vazia');
  fs.mkdirSync(vazia, { recursive: true, mode: 0o700 });
  let p;
  try {
    p = lanca('codex', ['exec', '--ignore-user-config', '--ephemeral', '--skip-git-repo-check', '-s', 'read-only', '-m', 'gpt-6-luna', '-c', 'model_reasoning_effort=low', '--json',
      ...references.flatMap((r) => ['-i', path.resolve(r)]), '-'], { cwd: vazia, env: process.env, stdio: ['pipe', 'pipe', 'ignore'], windowsHide: true });
  } catch { throw new Error('image generation needs the official Codex CLI installed and signed in (npm i -g @openai/codex), or an OpenRouter key (/openrouter), paid per image. Without them, draw the image as SVG and use render_image.'); }
  let conversa;
  let fala = '';
  const para = () => mata(p);
  const limite = AbortSignal.any([sinal, AbortSignal.timeout(600_000)].filter(Boolean));
  limite.addEventListener('abort', para, { once: true });
  try {
    // O pedido vai pela entrada padrão: não passa por linha de comando nenhuma.
    p.stdin.on('error', () => {}).end(`Use the built-in image generation tool exactly once${references.length ? ', using the attached images as references or as the image to edit' : ''}. Do not run commands and do not write files. Then reply only: done.\n\nImage request:\n${cofre.esconde(prompt)}`);
    createInterface({ input: p.stdout }).on('line', (l) => {
      let e;
      try { e = JSON.parse(l); } catch { return; }
      if (e.type === 'thread.started') conversa = e.thread_id;
      if (e.item?.type === 'agent_message') fala = e.item.text;
      if (e.type === 'error' || e.type === 'turn.failed') fala = e.message ?? e.error?.message ?? fala;
    });
    await new Promise((ok, erro) => p.on('error', erro).on('close', ok));
  } finally { limite.removeEventListener('abort', para); }
  sinal?.throwIfAborted();
  const pasta = /^[\w-]+$/.test(conversa ?? '') && path.join(process.env.CODEX_HOME || path.join(os.homedir(), '.codex'), 'generated_images', conversa);
  const feita = pasta && fs.existsSync(pasta) && fs.readdirSync(pasta).filter((f) => /\.png$/i.test(f)).sort().at(-1);
  if (!feita) throw new Error(`the Codex CLI did not produce an image${limite.aborted ? ' within 10 minutes' : ''}: ${limpa(fala).slice(0, 500) || 'no explanation. Is it signed in? (codex login)'}`);
  return fs.readFileSync(path.join(pasta, feita));
}

const paraModelo = (arquivo) => ({ type: 'input_image', image_url: `data:image/png;base64,${fs.readFileSync(arquivo, 'base64')}` });

// ---------- renderizar ----------

/** O Chrome ou o Edge instalado; lança se não houver. */
export function navegador() {
  const { ProgramFiles: a = '', LOCALAPPDATA: b = '' } = process.env;
  const c = process.env['ProgramFiles(x86)'] ?? '';
  const lugares = process.platform === 'win32'
    ? [a, c, b].flatMap((p) => [path.join(p, 'Google/Chrome/Application/chrome.exe'), path.join(p, 'Microsoft/Edge/Application/msedge.exe')])
    : ['/Applications/Google Chrome.app/Contents/MacOS/Google Chrome', '/usr/bin/google-chrome', '/usr/bin/chromium', '/usr/bin/chromium-browser'];
  const achado = lugares.find((p) => path.isAbsolute(p) && fs.existsSync(p));
  if (!achado) throw new Error('rendering needs Chrome or Edge installed');
  return achado;
}

/** Tamanho natural de um SVG, para a janela do navegador ter exatamente o dele. */
export function tamanhoDoSvg(texto) {
  const tag = texto.match(/<svg\b[^>]*>/i)?.[0] ?? '';
  const n = (re) => Number(tag.match(re)?.[1]);
  const [, , vw, vh] = (tag.match(/\bviewBox\s*=\s*["']([^"']+)/)?.[1] ?? '').trim().split(/[\s,]+/).map(Number);
  let [w, h] = [n(/\swidth\s*=\s*["']([\d.]+)(?:px)?["']/) || vw || 1024, n(/\sheight\s*=\s*["']([\d.]+)(?:px)?["']/) || vh || 1024];
  const e = Math.min(1, 4000 / Math.max(w, h));
  return [w, h].map((x) => Math.max(1, Math.round(x * e)));
}

async function fotografa(arquivo, saida, { width, height } = {}, sinal) {
  const svg = /\.svg$/i.test(arquivo);
  const [w, h] = svg ? tamanhoDoSvg(fs.readFileSync(arquivo, 'utf8')) : [1280, 800];
  const lado = (v, padrao) => Math.min(4000, Math.max(16, v ?? padrao));
  const perfil = fs.mkdtempSync(path.join(os.tmpdir(), 'newcodex-chrome-'));
  let pagina = path.resolve(arquivo);
  try {
    if (svg) { // como <img>: tamanho exato, mesmo menor que a janela mínima do Chrome, e sem rodar script de dentro do SVG
      pagina = path.join(perfil, 'svg.html');
      fs.writeFileSync(pagina, `<body style="margin:0"><img src="${pathToFileURL(path.resolve(arquivo)).href.replaceAll('"', '%22')}" style="display:block;width:${lado(width, w)}px;height:${lado(height, h)}px">`);
    }
    await roda(navegador(), ['--headless', '--disable-gpu', '--hide-scrollbars', '--no-first-run', '--default-background-color=00000000', `--user-data-dir=${perfil}`,
      `--window-size=${lado(width, w)},${lado(height, h)}`, '--virtual-time-budget=3000', `--screenshot=${path.resolve(saida)}`, pathToFileURL(pagina).href], { windowsHide: true, timeout: 40_000, signal: sinal });
  } catch (e) { if (sinal?.aborted || !fs.existsSync(saida)) throw new Error(`could not render ${arquivo}: ${e.message.split('\n')[0].slice(0, 200)}`); }
  finally { fs.rm(perfil, { recursive: true, force: true, maxRetries: 5, retryDelay: 200 }, () => {}); }
  if (!fs.existsSync(saida)) throw new Error(`could not render ${arquivo}`);
}

async function renderiza({ path: arquivo, output, width, height }, { sinal, agente }) {
  if (!DESENHO.test(arquivo)) throw new Error('path must be an .svg or .html file; use read_file for other images');
  fs.accessSync(arquivo);
  if (output) {
    if (!/\.png$/i.test(output)) throw new Error('output must end in .png');
    if (fs.existsSync(output)) throw new Error(`${output} already exists; choose another name`);
    if (agente && !podeEditar(agente, output)) throw new Error(`${output} is not in the files you were given`);
    fs.mkdirSync(path.dirname(path.resolve(output)), { recursive: true });
  }
  const saida = output ?? temporario('.png');
  await fotografa(arquivo, saida, { width, height }, sinal);
  return [{ type: 'input_text', text: output ? `${output} created.` : `Rendered ${arquivo} to a temporary file: ${saida}` }, paraModelo(saida)];
}

const P = { type: 'string' };
export const FERRAMENTAS_IMAGEM = {
  generate_image: {
    executa: gera, edita: true, caminhos: (a) => [a.path], perigo: (a) => (a.references ?? []).some((r) => !dentro(String(r))),
    mostra: (a) => `${tr`gerar ${a.path}`}${peloOpenRouter() ? tr` pelo OpenRouter (${gerador.modelo ?? MODELO_DE_IMAGEM}), pago por imagem` : ''}\n${a.prompt}`,
    descricao: 'Create or edit a bitmap image with AI (photo, illustration, texture, sprite). Takes about 20 seconds and uses the user\'s image quota: one call per image wanted. For icons, logos and diagrams, prefer writing SVG.',
    parametros: { prompt: { ...P, description: 'What to draw: subject, style, composition, colors, background (say "transparent background" if wanted), exact text if any' }, path: { ...P, description: 'New .png file' }, references: { type: 'array', items: P, description: 'Existing images to edit or follow' } },
    obrigatorios: ['prompt', 'path'],
  },
  render_image: {
    executa: renderiza, caminhos: (a) => [a.path], perigo: (a) => Boolean(a.output && !dentro(a.output)) || !dentro(a.path),
    mostra: (a) => tr`renderizar ${a.path}${a.output ? tr` em ${a.output}` : ''}`,
    descricao: 'Render an SVG or HTML file to PNG and look at the result, to check what you drew or to preview an HTML page for the user.',
    parametros: { path: P, output: { ...P, description: 'New .png file, only when the user wants a PNG. Omit it to look or preview' }, width: { type: 'integer' }, height: { type: 'integer' } },
    obrigatorios: ['path'],
  },
};

// ---------- desenhar no terminal ----------

/** PNG comum (8 bits, sem entrelaçar) em BGRA, ou null para os outros. O Windows também leria, mas leva 2 s para acordar. */
export function lePng(buf) {
  if (buf.length < 33 || buf.readUInt32BE(0) !== 0x89504e47) return null;
  const [w, h, bits, tipo, entrelacado] = [buf.readUInt32BE(16), buf.readUInt32BE(20), buf[24], buf[25], buf[28]];
  const canais = { 0: 1, 2: 3, 3: 1, 4: 2, 6: 4 }[tipo];
  if (bits !== 8 || entrelacado || !canais || !w || !h || w * h > 50e6) return null;
  const partes = [];
  let paleta, alfa;
  for (let i = 8; i + 8 <= buf.length;) {
    const n = buf.readUInt32BE(i);
    const nome = buf.toString('latin1', i + 4, i + 8);
    const dados = buf.subarray(i + 8, i + 8 + n);
    if (nome === 'IDAT') partes.push(dados); else if (nome === 'PLTE') paleta = dados; else if (nome === 'tRNS') alfa = dados; else if (nome === 'IEND') break;
    i += n + 12;
  }
  const passo = w * canais;
  let cru;
  try { cru = inflateSync(Buffer.concat(partes), { maxOutputLength: (passo + 1) * h }); } catch { return null; }
  if (cru.length < (passo + 1) * h || (tipo === 3 && !paleta) || (alfa && tipo !== 3)) return null;
  const bgra = Buffer.alloc(w * h * 4);
  let cima = new Uint8Array(passo);
  for (let y = 0; y < h; y++) {
    const filtro = cru[y * (passo + 1)];
    const l = cru.subarray(y * (passo + 1) + 1, (y + 1) * (passo + 1));
    for (let x = 0; x < passo && filtro; x++) {
      const a = x >= canais ? l[x - canais] : 0;
      const b = cima[x];
      if (filtro === 1) l[x] += a;
      else if (filtro === 2) l[x] += b;
      else if (filtro === 3) l[x] += (a + b) >> 1;
      else {
        const c = x >= canais ? cima[x - canais] : 0;
        const [pa, pb, pc] = [Math.abs(b - c), Math.abs(a - c), Math.abs(a + b - 2 * c)];
        l[x] += pa <= pb && pa <= pc ? a : pb <= pc ? b : c;
      }
    }
    cima = l;
    for (let x = 0, o = y * w * 4; x < w; x++, o += 4) {
      const p = x * canais;
      if (tipo === 3) { const c = l[p] * 3; bgra[o] = paleta[c + 2]; bgra[o + 1] = paleta[c + 1]; bgra[o + 2] = paleta[c]; bgra[o + 3] = alfa?.[l[p]] ?? 255; }
      else if (tipo === 0 || tipo === 4) { bgra[o] = bgra[o + 1] = bgra[o + 2] = l[p]; bgra[o + 3] = tipo === 4 ? l[p + 1] : 255; }
      else { bgra[o] = l[p + 2]; bgra[o + 1] = l[p + 1]; bgra[o + 2] = l[p]; bgra[o + 3] = tipo === 6 ? l[p + 3] : 255; }
    }
  }
  return { w, h, bgra };
}

/** Reduz sem distorcer até caber. Nunca aumenta. */
export function encolhe(foto, maxW, maxH) {
  const e = Math.min(1, maxW / foto.w, maxH / foto.h);
  return e === 1 ? foto : redimensiona(foto, Math.max(1, Math.round(foto.w * e)), Math.max(1, Math.round(foto.h * e)));
}

// ponytail: JPEG, WebP, GIF e BMP quem decodifica é o Windows (WIC). No Mac e no Linux, esses só abrem no app.
const REDUZ = `$ErrorActionPreference='Stop'
Add-Type -AssemblyName PresentationCore,WindowsBase
$s=[IO.File]::OpenRead($env:NEWCODEX_ENTRA)
$f=[Windows.Media.Imaging.BitmapDecoder]::Create($s,'PreservePixelFormat','OnLoad').Frames[0]; $s.Close()
$e=[Math]::Min([double]1,[Math]::Min([double]$env:NEWCODEX_W/$f.PixelWidth,[double]$env:NEWCODEX_H/$f.PixelHeight))
$t=New-Object Windows.Media.Imaging.TransformedBitmap($f,(New-Object Windows.Media.ScaleTransform($e,$e)))
$c=New-Object Windows.Media.Imaging.FormatConvertedBitmap($t,[Windows.Media.PixelFormats]::Bgra32,$null,0)
$b=New-Object byte[] ($c.PixelWidth*$c.PixelHeight*4); $c.CopyPixels($b,$c.PixelWidth*4,0)
$o=[IO.File]::Create($env:NEWCODEX_SAI)
foreach($n in $f.PixelWidth,$f.PixelHeight,$c.PixelWidth,$c.PixelHeight){$x=[BitConverter]::GetBytes([int]$n);$o.Write($x,0,4)}
$o.Write($b,0,$b.Length); $o.Close()`;

const VAZIO = 255; // índice de pixel transparente

/** Até 255 cores por corte mediano, sobre um histograma de 5 bits por canal. */
export function quantiza(bgra) {
  const n = new Uint32Array(32768);
  const somas = new Float64Array(32768 * 3);
  const chaveDe = (i) => ((bgra[i + 2] >> 3) << 10) | ((bgra[i + 1] >> 3) << 5) | (bgra[i] >> 3);
  for (let i = 0; i < bgra.length; i += 4) {
    if (bgra[i + 3] < 128) continue;
    const k = chaveDe(i);
    n[k]++;
    somas[k * 3] += bgra[i + 2]; somas[k * 3 + 1] += bgra[i + 1]; somas[k * 3 + 2] += bgra[i];
  }
  const canal = (k, c) => (k >> (10 - 5 * c)) & 31;
  const caixa = (chaves) => {
    let melhor = { amplitude: 0, c: 0 };
    for (let c = 0; c < 3; c++) {
      let [min, max] = [31, 0];
      for (const k of chaves) { const v = canal(k, c); if (v < min) min = v; if (v > max) max = v; }
      if (max - min > melhor.amplitude) melhor = { amplitude: max - min, c };
    }
    const total = chaves.reduce((s, k) => s + n[k], 0);
    return { chaves, total, ...melhor, peso: melhor.amplitude * Math.sqrt(total) }; // raiz: detalhe pequeno também ganha cor
  };
  const caixas = [caixa([...n.keys()].filter((k) => n[k]))];
  while (caixas.length < VAZIO) {
    const i = caixas.reduce((m, x, j) => (x.peso > caixas[m].peso ? j : m), 0);
    const { chaves, c, total, amplitude } = caixas[i];
    if (!amplitude) break;
    chaves.sort((a, b) => canal(a, c) - canal(b, c));
    let corte = 0;
    for (let soma = 0; corte < chaves.length - 1 && soma < total / 2; corte++) soma += n[chaves[corte]];
    caixas.splice(i, 1, caixa(chaves.slice(0, corte)), caixa(chaves.slice(corte)));
  }
  const mapa = new Uint8Array(32768);
  const paleta = caixas[0].chaves.length ? caixas.map(({ chaves, total }, i) => {
    for (const k of chaves) mapa[k] = i;
    return [0, 1, 2].map((c) => chaves.reduce((s, k) => s + somas[k * 3 + c], 0) / total);
  }) : [];
  const indices = new Uint8Array(bgra.length / 4);
  for (let i = 0; i < indices.length; i++) indices[i] = bgra[i * 4 + 3] < 128 ? VAZIO : mapa[chaveDe(i * 4)];
  return { indices, paleta };
}

/** Linhas de pixel `de` a `ate` (exclusivo) em Sixel: faixas de 6 linhas, uma passada por cor. */
export function sixel({ indices, paleta, w }, de, ate) {
  let s = `\x1bP0;1;0q"1;1;${w};${ate - de}${paleta.map((c, i) => `#${i};2;${c.map((v) => Math.round(v / 2.55)).join(';')}`).join('')}`;
  const repete = (bits, vezes) => { const c = String.fromCharCode(63 + bits); return vezes > 3 ? `!${vezes}${c}` : c.repeat(vezes); };
  for (let y = de; y < ate; y += 6) {
    const cores = new Map();
    for (let b = 0; b < 6 && y + b < ate; b++) {
      for (let x = 0, p = (y + b) * w; x < w; x++, p++) {
        const c = indices[p];
        if (c === VAZIO) continue;
        let faixa = cores.get(c);
        if (!faixa) cores.set(c, faixa = new Uint8Array(w));
        faixa[x] |= 1 << b;
      }
    }
    for (const [c, faixa] of cores) {
      s += `#${c}`;
      for (let x = 0; x < w;) {
        let fim = x + 1;
        while (fim < w && faixa[fim] === faixa[x]) fim++;
        if (fim < w || faixa[x]) s += repete(faixa[x], fim - x);
        x = fim;
      }
      s += '$';
    }
    s += '-';
  }
  return `${s}\x1b\\`;
}

/** Desenho transparente da mesma cor do terminal sumiria: aí, e só aí, a prévia ganha um fundo que contrasta. */
export function contrasta(bgra, claro) {
  let [luz, peso] = [0, 0];
  for (let i = 0; i < bgra.length; i += 4) { const a = bgra[i + 3] / 255; luz += a * (0.114 * bgra[i] + 0.587 * bgra[i + 1] + 0.299 * bgra[i + 2]); peso += a; }
  const total = bgra.length / 4;
  if (!peso || peso > total * 0.98 || (claro ? luz / peso < 170 : luz / peso > 85)) return bgra;
  const fundo = claro ? 48 : 232;
  const saida = Buffer.alloc(bgra.length, 255);
  for (let i = 0; i < bgra.length; i += 4) { const a = bgra[i + 3] / 255; for (let c = 0; c < 3; c++) saida[i + c] = bgra[i + c] * a + fundo * (1 - a); }
  return saida;
}

let proxima = 0;
/**
 * Prepara um arquivo para caber em `colunas` x `linhas` células do terminal. Com `celula` (o tamanho dela em pixels), para Sixel;
 * sem, em blocos de texto, com a `proporcao` da célula. `claro` é o fundo do terminal.
 */
export async function figura(arquivo, { colunas, linhas, celula, proporcao = 0.5, claro = false }) {
  const { size } = fs.statSync(arquivo);
  const [maxW, maxH] = celula ? [colunas * celula.w, linhas * celula.h] : [colunas * 16, linhas * 32]; // blocos: o dobro do que se mede
  if (size > 50e6) throw new Error(tr`imagem maior que 50 MB`);
  let foto = arquivo;
  if (/\.svg$/i.test(arquivo)) await fotografa(arquivo, foto = temporario('.png'));
  const monta = (original, reduzida) => {
    const { w, h, bgra } = reduzida;
    if (celula) return emSixel(original, reduzida);
    const [c, l] = tamanhoEmCelulas(original, colunas, linhas, proporcao);
    return { bytes: size, largura: original.w, altura: original.h, colunas: c, linhas: l, celulas: mosaico({ w, h, bgra: contrasta(bgra, claro) }, c, l) };
  };
  const emSixel = (original, { w, h, bgra }) => ({ id: proxima++ % 256, bytes: size, largura: original.w, altura: original.h, w, h, celula, colunas: Math.ceil(w / celula.w), linhas: Math.ceil(h / celula.h), ...quantiza(contrasta(bgra, claro)) });
  const png = lePng(fs.readFileSync(foto));
  if (png) return monta(png, encolhe(png, maxW, maxH));
  if (process.platform !== 'win32') return { bytes: size, linhas: 0, colunas: 0 };
  const saida = temporario('.bgra');
  try {
    await roda('powershell', ['-NoProfile', '-NonInteractive', '-Command', REDUZ], { windowsHide: true, timeout: 20_000,
      env: { ...process.env, NEWCODEX_ENTRA: path.resolve(foto), NEWCODEX_SAI: saida, NEWCODEX_W: String(maxW), NEWCODEX_H: String(maxH) } });
    const dados = fs.readFileSync(saida);
    const [ow, oh, w, h] = [0, 4, 8, 12].map((i) => dados.readInt32LE(i));
    return monta({ w: ow, h: oh }, { w, h, bgra: dados.subarray(16) });
  } catch { throw new Error(tr`não consegui abrir esta imagem`); } finally { fs.rmSync(saida, { force: true }); }
}
