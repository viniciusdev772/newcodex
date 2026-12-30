// Um servidor de arquivos só desta máquina, para abrir um jogo como ele será servido: tipos certos, pedidos por faixa e nada de fora da pasta.
import fs from 'node:fs';
import http from 'node:http';
import path from 'node:path';
import { dentro } from './ferramentas.mjs';
import { contem } from './pastas.mjs';

const TIPOS = {
  html: 'text/html; charset=utf-8', htm: 'text/html; charset=utf-8', js: 'text/javascript; charset=utf-8', mjs: 'text/javascript; charset=utf-8', css: 'text/css; charset=utf-8',
  json: 'application/json', map: 'application/json', webmanifest: 'application/manifest+json', txt: 'text/plain; charset=utf-8', xml: 'application/xml', wasm: 'application/wasm',
  glb: 'model/gltf-binary', gltf: 'model/gltf+json', png: 'image/png', jpg: 'image/jpeg', jpeg: 'image/jpeg', webp: 'image/webp', gif: 'image/gif', svg: 'image/svg+xml', avif: 'image/avif', ico: 'image/x-icon',
  mp3: 'audio/mpeg', ogg: 'audio/ogg', wav: 'audio/wav', m4a: 'audio/mp4', flac: 'audio/flac', mp4: 'video/mp4', webm: 'video/webm', woff: 'font/woff', woff2: 'font/woff2', ttf: 'font/ttf', otf: 'font/otf',
};
const COMPRIMIDO = { br: 'br', gz: 'gzip' };

/** O arquivo que um endereço pede, ou null. Nada fora da raiz, nem por "..", nem por ligação, salvo as `ligacoes` que nós pusemos numa cópia (copias.mjs); nada escondido (.env, .git). */
export function arquivoDe(raiz, url, ligacoes = []) {
  let nome;
  try { nome = decodeURIComponent(url.split(/[?#]/)[0]); } catch { return null; }
  const partes = nome.split('/').filter(Boolean);
  if (partes.some((p) => p.startsWith('.') || p.includes('\\') || p.includes('\0') || p.includes(':') || p.toLowerCase().endsWith('.env'))) return null;
  const alvo = path.join(raiz, ...partes);
  if (!dentro(alvo, raiz) && !ligacoes.some((l) => contem(l, alvo) && dentro(alvo, l))) return null;
  const st = fs.statSync(alvo, { throwIfNoEntry: false });
  if (st?.isDirectory()) return arquivoDe(raiz, `${partes.map(encodeURIComponent).join('/')}/index.html`, ligacoes);
  return st?.isFile() ? { arquivo: alvo, tamanho: st.size } : null;
}

const tipoDe = (arquivo) => {
  const [ext, antes] = path.basename(arquivo).toLowerCase().split('.').reverse();
  return COMPRIMIDO[ext] && antes ? { 'Content-Type': TIPOS[antes] ?? 'application/octet-stream', 'Content-Encoding': COMPRIMIDO[ext] } : { 'Content-Type': TIPOS[ext] ?? 'application/octet-stream' };
};

/** `nega(arquivo)`: o que uma regra da pessoa (/rules) proíbe ler. `isola`: os cabeçalhos que uma página precisa para usar threads (SharedArrayBuffer). Devolve { origem, fecha }. */
export async function serve(raiz, { isola = false, ligacoes, nega } = {}) {
  let porta;
  const s = http.createServer((req, res) => {
    const fim = (codigo, cabecas = {}) => res.writeHead(codigo, cabecas).end();
    if (req.headers.host !== `127.0.0.1:${porta}`) return fim(403); // outro nome apontado para cá
    if (!['GET', 'HEAD'].includes(req.method)) return fim(405);
    let achado;
    try { achado = arquivoDe(raiz, req.url, ligacoes); } catch { /* sem permissão de leitura */ }
    if (!achado) return fim(req.url === '/favicon.ico' ? 204 : 404); // o navegador pede o ícone sozinho
    const { arquivo, tamanho } = achado;
    if (nega?.(arquivo)) return fim(403);
    const cabecas = { ...tipoDe(arquivo), 'Accept-Ranges': 'bytes', 'Cache-Control': 'no-store', ...(isola && { 'Cross-Origin-Opener-Policy': 'same-origin', 'Cross-Origin-Embedder-Policy': 'require-corp' }) };
    const faixa = /^bytes=(\d*)-(\d*)$/.exec(req.headers.range ?? '');
    let [de, ate] = [0, tamanho - 1];
    if (faixa && (faixa[1] || faixa[2])) {
      if (faixa[1]) { de = Number(faixa[1]); if (faixa[2]) ate = Math.min(ate, Number(faixa[2])); } else de = Math.max(0, tamanho - Number(faixa[2]));
      if (de > ate) return fim(416, { 'Content-Range': `bytes */${tamanho}` });
      cabecas['Content-Range'] = `bytes ${de}-${ate}/${tamanho}`;
    }
    res.writeHead(cabecas['Content-Range'] ? 206 : 200, { ...cabecas, 'Content-Length': tamanho ? ate - de + 1 : 0 });
    if (req.method === 'HEAD' || !tamanho) return res.end();
    fs.createReadStream(arquivo, { start: de, end: ate }).on('error', () => res.destroy()).pipe(res);
  });
  await new Promise((ok, nao) => { s.once('error', nao); s.listen(0, '127.0.0.1', ok); });
  porta = s.address().port;
  return { origem: `http://127.0.0.1:${porta}`, fecha: () => { s.closeAllConnections(); s.close(); } };
}
