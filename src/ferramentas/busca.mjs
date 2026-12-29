// find_files e search. O padrão vem do modelo, e uma expressão ou um glob maldoso pode levar anos para terminar. Em JavaScript não
// dá para interromper isso por dentro; por isso roda em outra thread, que se pode matar. De quebra, projeto grande não trava a tela.
import fs from 'node:fs';
import path from 'node:path';
import { Worker, parentPort, workerData } from 'node:worker_threads';
import { fazTroca } from './mascara.mjs';

const MARCA = 'newcodex-busca';
const PRAZO = 60_000;

/** `prefixos`: o começo do caminho das pastas acrescentadas. "src/**" vale também dentro de cada uma. */
const casa = (f, glob, prefixos = []) => {
  if (!glob || path.matchesGlob(f, glob) || path.matchesGlob(path.basename(f), glob)) return true;
  const p = prefixos.find((x) => f.startsWith(x));
  return p !== undefined && path.matchesGlob(f.slice(p.length), glob);
};

const comeco = Buffer.alloc(8000);
/** O texto do arquivo, ou null se for binário ou não abrir. Como o Git, decide pelo começo: ler cada textura inteira custava quase todo o tempo. */
function leTexto(f) {
  let fd;
  try {
    fd = fs.openSync(f);
    const n = fs.readSync(fd, comeco, 0, comeco.length, 0);
    if (comeco.subarray(0, n).includes(0)) return null;
    const texto = n < comeco.length ? comeco.toString('utf8', 0, n) : fs.readFileSync(fd, 'utf8');
    return texto.includes('\0') ? null : texto;
  } catch { return null; } finally { if (fd !== undefined) fs.closeSync(fd); }
}

let segredo = { versao: null }; // a última troca montada: a thread serve a várias buscas
/** A troca de valores secretos por marcas (cofre.mjs), ou null. Aqui, porque a linha é cortada aqui: meio segredo já não seria reconhecido. */
function trocaDe(s) {
  if (!s) return null;
  if (segredo.versao !== s.versao) segredo = { versao: s.versao, troca: fazTroca(s.pares, s.ligadas) };
  return segredo.troca;
}

/** Roda na outra thread. Sem `pattern`, só filtra os nomes; com ele, devolve as linhas achadas. */
function trabalha({ arquivos, glob, pattern, ignore_case, context = 0, maximo, inteiro, umArquivo, prefixos, segredos }) {
  const candidatos = umArquivo ? arquivos : arquivos.filter((f) => casa(f, glob, prefixos));
  if (pattern === undefined) return { arquivos: candidatos };
  const re = new RegExp(pattern, ignore_case ? 'i' : '');
  const troca = trocaDe(segredos);
  const procuraMarca = Boolean(troca) && pattern.includes('SECRET:');
  const saida = [];
  let achados = 0;
  for (const f of candidatos) {
    const st = fs.lstatSync(f, { throwIfNoEntry: false });
    if (!st?.isFile() || (st.size > 2e6 && !umArquivo)) continue;
    let texto = leTexto(f);
    if (texto === null) continue;
    if (procuraMarca) texto = troca(texto);
    const linhas = texto.split(/\r?\n/);
    let ate = -1; // última linha já mostrada, para trechos vizinhos não se repetirem
    for (const [i, linha] of linhas.entries()) {
      if (!re.test(linha)) continue;
      const de = Math.max(ate + 1, i - Math.min(context, 10));
      if (context && ate >= 0 && de > ate + 1) saida.push('--');
      ate = Math.max(ate, Math.min(linhas.length - 1, i + Math.min(context, 10)));
      for (let k = de; k <= ate; k++) {
        const casou = re.exec(linhas[k]);
        const linha = troca ? troca(linhas[k]) : linhas[k];
        const m = linha === linhas[k] ? casou : re.exec(linha);
        const ini = m && m.index > 200 && !inteiro ? m.index - 100 : 0; // linha comprida: mostra em volta do achado
        saida.push(`${f}:${k + 1}${casou ? ':' : '-'} ${ini ? '…' : ''}${inteiro ? linha : linha.slice(ini, ini + 300)}`);
      }
      if (++achados >= maximo) return { texto: saida.join('\n'), parou: true };
    }
  }
  return { texto: saida.join('\n') };
}

if (workerData === MARCA) {
  parentPort.on('message', (pedido) => {
    let r;
    try { r = trabalha(pedido); } catch (e) { r = { erro: e.message }; }
    parentPort.postMessage(r);
  });
}

const livres = []; // abrir uma thread custa uns 60 ms: a que terminou bem fica para a próxima busca

/** Faz a busca e devolve { arquivos } ou { texto, parou }. Esc e prazo matam a thread, mesmo no meio de uma expressão sem fim. */
export async function procura(pedido, { sinal, prazo = PRAZO } = {}) {
  sinal?.throwIfAborted();
  const t = livres.pop() ?? new Worker(new URL(import.meta.url), { workerData: MARCA, execArgv: [] });
  t.ref();
  let relogio;
  let aborta;
  try {
    const r = await new Promise((ok, erro) => {
      relogio = setTimeout(() => erro(new Error(`the search took more than ${prazo / 1000}s and was stopped. The pattern may backtrack without end, or the area is too large: use a simpler pattern, or limit it with path or glob`)), prazo);
      aborta = () => erro(sinal.reason);
      sinal?.addEventListener('abort', aborta, { once: true });
      t.once('message', ok).once('error', erro).once('exit', () => erro(new Error('the search stopped unexpectedly')));
      t.postMessage(pedido);
    });
    t.unref(); // parada, não segura o programa aberto
    livres.push(t);
    if (r.erro !== undefined) throw new Error(r.erro);
    return r;
  } finally {
    clearTimeout(relogio);
    sinal?.removeEventListener('abort', aborta);
    t.removeAllListeners('message').removeAllListeners('error').removeAllListeners('exit');
    if (!livres.includes(t)) { t.on('error', () => {}); t.terminate(); }
  }
}
