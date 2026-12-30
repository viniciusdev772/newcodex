// JSON-RPC 2.0 com uma mensagem por linha, como o ACP pede. Serve para os dois lados. Nada aqui abre processo.
// Docs: https://agentclientprotocol.com/protocol/v1/transports
import { StringDecoder } from 'node:string_decoder';

const TETO = 64 * 1024 * 1024; // letras de uma linha

/** Junta os pedaços e entrega cada linha em JSON. O que não for JSON vai para `estranha`: há programa que escreve aviso na saída. */
export function leitor(aoChegar, estranha = () => {}) {
  const texto = new StringDecoder('utf8');
  let partes = []; // uma linha grande chega em muitos pedaços: juntar a cada um custaria o quadrado dela
  let tem = 0;
  return (pedaco) => {
    let resto = texto.write(pedaco);
    for (let i; (i = resto.indexOf('\n')) >= 0;) {
      const linha = [...partes, resto.slice(0, i)].join('').trim();
      [partes, tem, resto] = [[], 0, resto.slice(i + 1)];
      if (!linha) continue;
      let m;
      try { m = JSON.parse(linha); } catch { estranha(linha); continue; }
      if (m && typeof m === 'object') aoChegar(m); else estranha(linha);
    }
    if (!resto) return;
    tem += resto.length;
    if (tem > TETO) throw new Error('a line of the protocol is too long');
    partes.push(resto);
  };
}

export class ErroRpc extends Error {
  constructor(message, code = -32603, data) { super(message); Object.assign(this, { code, data }); }
}

/** Pedidos e avisos nos dois sentidos. `atende(metodo, params)` responde (pode ser assíncrono) e `ouve(metodo, params)` recebe os avisos. */
export class Conexao {
  #abertos = new Map();
  #n = 0;
  fechada = null;

  constructor({ manda, atende = () => { throw new ErroRpc('Method not found', -32601); }, ouve = () => {}, estranha }) {
    Object.assign(this, { manda, atende, ouve });
    this.recebe = leitor((m) => this.#chegou(m), estranha);
  }

  #escreve(m) { if (!this.fechada) this.manda(`${JSON.stringify({ jsonrpc: '2.0', ...m })}\n`); }

  async #chegou(m) {
    if (typeof m.method === 'string') {
      if (m.id === undefined) { try { await this.ouve(m.method, m.params ?? {}); } catch { /* um aviso não tem resposta */ } return; }
      try { this.#escreve({ id: m.id, result: await this.atende(m.method, m.params ?? {}) ?? {} }); } catch (e) {
        this.#escreve({ id: m.id, error: { code: Number.isInteger(e.code) ? e.code : -32603, message: e.message, ...(e.data !== undefined && { data: e.data }) } });
      }
      return;
    }
    const p = this.#abertos.get(m.id);
    if (!p) return;
    this.#abertos.delete(m.id);
    if (m.error) p.nao(new ErroRpc(String(m.error.message ?? 'error'), m.error.code, m.error.data)); else p.ok(m.result ?? {});
  }

  avisa(method, params) { this.#escreve({ method, params }); }

  /** `prazo` em ms, quando a resposta não pode demorar. Com `sinal`, quem espera é solto; a resposta que vier depois é ignorada. */
  pede(method, params, { prazo, sinal } = {}) {
    if (this.fechada) return Promise.reject(this.fechada);
    const id = ++this.#n;
    const { promise, resolve: ok, reject: nao } = Promise.withResolvers();
    this.#abertos.set(id, { ok, nao });
    this.#escreve({ id, method, params });
    if (sinal) {
      const solta = () => { this.#abertos.delete(id); nao(sinal.reason); };
      if (sinal.aborted) solta(); else sinal.addEventListener('abort', solta, { once: true });
      return promise.finally(() => sinal.removeEventListener('abort', solta));
    }
    if (!prazo) return promise;
    const t = setTimeout(() => { this.#abertos.delete(id); nao(new Error(`${method}: no answer in ${prazo / 1000}s`)); }, prazo);
    return promise.finally(() => clearTimeout(t));
  }

  /** O outro lado sumiu: o que esperava resposta não vai recebê-la. */
  fecha(erro = new Error('the connection closed')) {
    if (this.fechada) return;
    this.fechada = erro;
    for (const p of this.#abertos.values()) p.nao(erro);
    this.#abertos.clear();
  }
}
