// Um cliente mínimo de WebSocket para o inspector do Node, sempre em 127.0.0.1. O WebSocket do Node escreve cabeçalho e conteúdo em separado,
// e cada pausa custava 40 ms esperando o ACK do sistema; num laço de mil voltas isso são 40 s. Aqui cada mensagem é uma escrita só, sem Nagle.
import { randomBytes } from 'node:crypto';
import net from 'node:net';

const TETO = 256 * 1024 * 1024;

function quadro(texto, tipo = 1) {
  const corpo = Buffer.from(texto);
  const n = corpo.length;
  const cab = Buffer.alloc(n < 126 ? 6 : n < 65536 ? 8 : 14);
  cab[0] = 0x80 | tipo;
  if (n < 126) cab[1] = 0x80 | n;
  else if (n < 65536) { cab[1] = 0xfe; cab.writeUInt16BE(n, 2); } else { cab[1] = 0xff; cab.writeBigUInt64BE(BigInt(n), 2); }
  const mascara = randomBytes(4);
  mascara.copy(cab, cab.length - 4);
  for (let i = 0; i < n; i++) corpo[i] ^= mascara[i & 3];
  return Buffer.concat([cab, corpo]);
}

/** Liga em ws://127.0.0.1:porta/id. Devolve { manda(texto), fecha() }; `ouve(texto)` recebe cada mensagem e `caiu()` é chamado uma vez, no fim. */
export function ligaFio(url, { ouve, caiu = () => {}, prazo = 5000 }) {
  const { hostname, port, pathname } = new URL(url);
  return new Promise((ok, nao) => {
    const s = net.connect({ host: hostname, port: Number(port), noDelay: true });
    let aberto = false;
    let resto = Buffer.alloc(0);
    let falta = 0; // bytes até valer a pena juntar: a cada pedaço, uma mensagem grande custaria o quadrado dela
    let [pedacos, tem] = [[], 0];
    let partes = [];
    s.setTimeout(prazo, () => { if (!aberto) s.destroy(new Error('the inspector did not answer')); });
    s.on('connect', () => s.write(`GET ${pathname} HTTP/1.1\r\nHost: ${hostname}:${port}\r\nUpgrade: websocket\r\nConnection: Upgrade\r\nSec-WebSocket-Key: ${randomBytes(16).toString('base64')}\r\nSec-WebSocket-Version: 13\r\n\r\n`));
    s.on('error', (e) => { if (!aberto) nao(e); });
    s.on('close', () => { if (aberto) caiu(); else nao(new Error('the inspector closed the connection')); });
    s.on('data', (d) => {
      pedacos.push(d);
      tem += d.length;
      if (tem < falta) return;
      resto = Buffer.concat(pedacos);
      falta = 0;
      if (!aberto) {
        const fim = resto.indexOf('\r\n\r\n');
        if (fim >= 0) {
          if (!resto.toString('latin1', 0, fim).startsWith('HTTP/1.1 101')) return s.destroy(new Error('the inspector refused the connection'));
          aberto = true;
          s.setTimeout(0);
          resto = resto.subarray(fim + 4);
          ok({ manda: (t) => { if (!s.destroyed) s.write(quadro(t)); }, fecha: () => { if (!s.destroyed) { s.end(quadro('', 8)); s.unref(); } } });
        }
      }
      while (aberto && resto.length >= 2) {
        const [tipo, fimDeMensagem] = [resto[0] & 15, resto[0] & 0x80];
        let n = resto[1] & 0x7f;
        let ini = 2;
        if (n === 126) { if (resto.length < 4) break; n = resto.readUInt16BE(2); ini = 4; } else if (n === 127) { if (resto.length < 10) break; n = Number(resto.readBigUInt64BE(2)); ini = 10; }
        if (n > TETO) return s.destroy();
        if (resto.length < ini + n) { falta = ini + n; break; }
        const corpo = resto.subarray(ini, ini + n);
        resto = resto.subarray(ini + n);
        if (tipo === 8) { s.end(); return undefined; }
        if (tipo === 9) { s.write(quadro(corpo, 10)); continue; }
        if (tipo > 2) continue;
        partes.push(corpo);
        if (fimDeMensagem) { const inteiro = partes.length > 1 ? Buffer.concat(partes) : corpo; partes = []; ouve(inteiro.toString('utf8')); }
      }
      [pedacos, tem] = [[resto], resto.length];
      return undefined;
    });
  });
}
