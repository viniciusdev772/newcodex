// O protocolo dos servidores de linguagem (LSP): mensagens JSON-RPC por stdio, endereços de arquivo e posições. Nada aqui abre processo.
import path from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';

const TETO = 128 * 1024 * 1024; // bytes de uma mensagem
const WINDOWS = process.platform === 'win32';

/** Junta os pedaços do stdout em mensagens. Lança se o que chega não é LSP. */
export function leitor(aoChegar) {
  let pedacos = [];
  let tem = 0;
  let falta = 0; // bytes até valer a pena olhar de novo: juntar a cada pedaço faria uma resposta grande custar o quadrado dela
  return (pedaco) => {
    pedacos.push(pedaco);
    tem += pedaco.length;
    if (tem < falta) return;
    let tudo = Buffer.concat(pedacos);
    for (;;) {
      const fim = tudo.indexOf('\r\n\r\n');
      if (fim < 0) {
        if (tudo.length > 64 * 1024) throw new Error('the output is not LSP');
        falta = 0;
        break;
      }
      const linha = tudo.toString('latin1', 0, fim).split('\r\n').find((l) => l.toLowerCase().startsWith('content-length:'));
      const n = linha ? Number(linha.slice(15)) : NaN;
      if (!Number.isInteger(n) || n < 0 || n > TETO) throw new Error('the output is not LSP');
      if (tudo.length < fim + 4 + n) { falta = fim + 4 + n; break; }
      const corpo = tudo.toString('utf8', fim + 4, fim + 4 + n);
      tudo = tudo.subarray(fim + 4 + n);
      aoChegar(JSON.parse(corpo));
    }
    pedacos = [tudo];
    tem = tudo.length;
  };
}

export function escreve(mensagem) {
  const corpo = Buffer.from(JSON.stringify({ jsonrpc: '2.0', ...mensagem }));
  return Buffer.concat([Buffer.from(`Content-Length: ${corpo.length}\r\n\r\n`), corpo]);
}

/** Pedidos, respostas e avisos nos dois sentidos. `manda` escreve no processo; `atende` responde ao que o servidor pede; `ouve` recebe os avisos dele. */
export class Conexao {
  #abertos = new Map();
  #n = 0;

  constructor({ manda, atende = () => null, ouve = () => {} }) {
    Object.assign(this, { manda, atende, ouve });
    this.recebe = leitor((m) => this.#chegou(m));
  }

  #chegou(m) {
    if (m.method !== undefined && m.id !== undefined) {
      let resposta;
      try { resposta = { result: this.atende(m.method, m.params) ?? null }; } catch (e) { resposta = { error: { code: -32601, message: e.message } }; }
      return this.manda(escreve({ id: m.id, ...resposta }));
    }
    if (m.method !== undefined) return this.ouve(m.method, m.params);
    const p = this.#abertos.get(m.id);
    this.#abertos.delete(m.id);
    if (m.error) p?.nao(Object.assign(new Error(m.error.message ?? 'error'), { code: m.error.code }));
    else p?.sim(m.result);
  }

  avisa(method, params) { this.manda(escreve({ method, ...(params !== undefined && { params }) })); }

  /** Quem desiste (sinal ou prazo) avisa o servidor, para ele não terminar uma conta que ninguém vai ler. */
  pede(method, params, { sinal, prazo = 30_000 } = {}) {
    if (this.morta) return Promise.reject(this.morta);
    const id = ++this.#n;
    return new Promise((sim, nao) => {
      const larga = (e) => { if (this.#abertos.delete(id)) { this.avisa('$/cancelRequest', { id }); solta(); nao(e); } };
      const aborta = () => larga(sinal.reason);
      const relogio = setTimeout(() => larga(Object.assign(new Error(`no answer to ${method} in ${Math.round(prazo / 1000)}s`), { demorou: true })), prazo);
      const solta = () => { clearTimeout(relogio); sinal?.removeEventListener('abort', aborta); };
      this.#abertos.set(id, { sim: (r) => { solta(); sim(r); }, nao: (e) => { solta(); nao(e); } });
      this.manda(escreve({ id, method, ...(params !== undefined && { params }) }));
      if (sinal?.aborted) aborta(); else sinal?.addEventListener('abort', aborta, { once: true });
    });
  }

  morre(e) {
    this.morta = e;
    const abertos = [...this.#abertos.values()];
    this.#abertos.clear();
    for (const p of abertos) p.nao(e);
  }
}

// ---------- endereços ----------

export const uriDe = (caminho, windows = WINDOWS) => pathToFileURL(caminho, { windows }).href;

/** null para o que não é um arquivo local (jdt://, untitled:, uma pasta de rede) ou está malformado. */
export function caminhoDe(uri, windows = WINDOWS) {
  try {
    const u = new URL(uri);
    if (u.protocol !== 'file:' || u.host) return null; // \\servidor: só olhar o arquivo já enviaria credenciais do Windows
    return fileURLToPath(u, { windows }); // aceita file:///c%3A/x, como o VS Code e muitos servidores escrevem
  } catch { return null; }
}

/** O mesmo arquivo dá a mesma chave, com a letra do disco em qualquer caixa. */
export const chaveDe = (caminho, windows = WINDOWS) => (windows ? path.win32.resolve(caminho).toLowerCase() : path.resolve(caminho));

// ---------- posições ----------

/** Onde começa cada linha. O LSP conta \r\n, \n e \r como fim de linha, e a coluna em unidades UTF-16, como o próprio JavaScript. */
export function linhasDe(texto) {
  const inicios = [0];
  for (let i = 0; i < texto.length; i++) {
    const c = texto.charCodeAt(i);
    if (c === 13 && texto.charCodeAt(i + 1) === 10) i++;
    if (c === 10 || c === 13) inicios.push(i + 1);
  }
  return inicios;
}

/** O texto da linha `n`, contada de 0, sem o fim dela. */
export function linhaEm(texto, inicios, n) {
  if (n < 0 || n >= inicios.length) return '';
  return texto.slice(inicios[n], inicios[n + 1] ?? texto.length).replace(/[\r\n]+$/, '');
}

/**
 * A mudança de um texto para outro, como { range, text }: do primeiro caractere diferente ao último. Alguns servidores que pedem mudanças
 * por trecho caem quando recebem o texto inteiro, embora o protocolo permita.
 */
export function diferenca(antes, depois) {
  const maximo = Math.min(antes.length, depois.length);
  let ini = 0;
  while (ini < maximo && antes.charCodeAt(ini) === depois.charCodeAt(ini)) ini++;
  let fim = 0;
  while (fim < maximo - ini && antes.charCodeAt(antes.length - 1 - fim) === depois.charCodeAt(depois.length - 1 - fim)) fim++;
  const parte = (c) => c === 13 || (c >= 0xd800 && c < 0xdc00); // a primeira metade de um \r\n ou de um emoji não fica separada da segunda
  if (ini && parte(antes.charCodeAt(ini - 1))) ini--;
  while (fim && [antes, depois].some((t) => t.length > fim && parte(t.charCodeAt(t.length - fim - 1)))) fim--;
  const inicios = linhasDe(antes);
  const onde = (i) => { const linha = inicios.findLastIndex((x) => x <= i); return { line: linha, character: i - inicios[linha] }; };
  return { range: { start: onde(ini), end: onde(antes.length - fim) }, text: depois.slice(ini, depois.length - fim) };
}

/** Aplica TextEdits. Lança se dois se cruzam ou caem fora do texto: aí o servidor falava de outra versão do arquivo. */
export function aplicaEdicoes(texto, edicoes) {
  const inicios = linhasDe(texto);
  const onde = ({ line, character }) => {
    if (!(line >= 0 && line < inicios.length)) throw new Error('an edit is outside the file');
    return Math.min(inicios[line] + character, inicios[line + 1] ?? texto.length);
  };
  const em = edicoes.map((e, i) => ({ de: onde(e.range.start), ate: onde(e.range.end), novo: e.newText, i })).sort((a, b) => a.de - b.de || a.i - b.i);
  let saida = '';
  let cursor = 0;
  for (const { de, ate, novo } of em) {
    if (de < cursor || ate < de) throw new Error('two edits overlap');
    saida += texto.slice(cursor, de) + novo;
    cursor = ate;
  }
  return saida + texto.slice(cursor);
}

const DE_NOME = /[\p{ID_Continue}$\u200c\u200d]/u;
const parteDeNome = (texto, i) => i >= 0 && i < texto.length && DE_NOME.test(texto[i]);

/**
 * Colunas em que o símbolo aparece na linha, como nome inteiro; se não houver nenhuma, como pedaço. "Loja.abre" e "abre()" apontam para o
 * último nome escrito: é sobre ele que se pergunta.
 */
export function colunasDe(linha, simbolo) {
  let fim = simbolo.length;
  while (fim > 0 && !parteDeNome(simbolo, fim - 1)) fim--;
  let ini = fim;
  while (ini > 0 && parteDeNome(simbolo, ini - 1)) ini--;
  if (ini === fim) [ini, fim] = [0, simbolo.length]; // um operador, por exemplo
  const [inteiras, pedacos] = [[], []];
  for (let i = linha.indexOf(simbolo); i >= 0; i = linha.indexOf(simbolo, i + 1)) {
    const colado = (parteDeNome(simbolo, 0) && parteDeNome(linha, i - 1)) || (parteDeNome(simbolo, simbolo.length - 1) && parteDeNome(linha, i + simbolo.length));
    (colado ? pedacos : inteiras).push(i + ini);
  }
  return inteiras.length ? inteiras : pedacos;
}
