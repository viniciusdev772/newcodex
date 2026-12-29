// Mapas de código (source maps): de onde veio cada pedaço de um arquivo gerado, nos dois sentidos.
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const LETRAS = Object.fromEntries([...'ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789+/'].map((c, i) => [c, i]));

/** O caminho de uma fonte. `webpack://nome/./src/a.ts` é relativo ao projeto. */
function caminhoDaFonte(fonte, raiz, base) {
  const f = raiz && !path.isAbsolute(fonte) && !fonte.includes('://') ? `${raiz.replace(/\/?$/, '/')}${fonte}` : fonte;
  if (f.startsWith('file://')) return fileURLToPath(f);
  if (f.includes('://')) return path.resolve(f.slice(f.indexOf('/', f.indexOf('://') + 3) + 1));
  return path.resolve(base, f);
}

// ponytail: mapa em seções ("sections", de alguns empacotadores) não é lido.
export class Mapa {
  constructor({ sources = [], sourceRoot = '', mappings = '' }, base) {
    this.fontes = sources.map((s) => { try { return caminhoDaFonte(String(s), sourceRoot, base); } catch { return ''; } });
    this.linhas = []; // linha gerada -> [coluna, fonte, linha, coluna]
    let [fonte, linha, coluna] = [0, 0, 0];
    for (const l of mappings.split(';')) {
      let gerada = 0;
      const trechos = [];
      for (const t of l ? l.split(',') : []) {
        const v = [];
        let [soma, desloca] = [0, 0];
        for (const c of t) {
          const d = LETRAS[c];
          soma += (d & 31) * 2 ** desloca;
          if (d & 32) { desloca += 5; continue; }
          v.push(soma % 2 ? -(soma - 1) / 2 : soma / 2);
          [soma, desloca] = [0, 0];
        }
        gerada += v[0] ?? 0;
        if (v.length < 4) continue;
        fonte += v[1]; linha += v[2]; coluna += v[3];
        trechos.push([gerada, fonte, linha, coluna]);
      }
      this.linhas.push(trechos.sort((a, b) => a[0] - b[0]));
    }
  }

  /** De onde veio uma posição gerada (de 0): { arquivo, linha }, ou null. */
  origem(linha, coluna) {
    const t = this.linhas[linha]?.findLast((x) => x[0] <= coluna) ?? this.linhas[linha]?.[0];
    return t ? { arquivo: this.fontes[t[1]], linha: t[2] } : null;
  }

  /** Onde fica, no gerado, a linha (de 0) de uma fonte; se ela não gerou nada, a próxima que gerou. */
  destino(fonte, linha) {
    let melhor = null;
    this.linhas.forEach((ts, g) => { for (const t of ts) if (t[1] === fonte && t[2] >= linha && (!melhor || t[2] < melhor.origem)) melhor = { linha: g, coluna: t[0], origem: t[2] }; });
    return melhor;
  }
}

/** O mapa que um `sourceMappingURL` aponta, ou null se não dá para ler. `arquivo` é o gerado. */
export function leMapa(url, arquivo) {
  try {
    if (url.startsWith('data:')) {
      const i = url.indexOf(',');
      const corpo = decodeURIComponent(url.slice(i + 1));
      return new Mapa(JSON.parse(url.slice(0, i).endsWith(';base64') ? Buffer.from(corpo, 'base64').toString() : corpo), path.dirname(arquivo));
    }
    const alvo = url.startsWith('file://') ? fileURLToPath(url) : path.resolve(path.dirname(arquivo), decodeURIComponent(url));
    return new Mapa(JSON.parse(fs.readFileSync(alvo, 'utf8')), path.dirname(alvo));
  } catch { return null; }
}
