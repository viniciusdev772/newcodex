// O que cada arquivo do projeto define e importa, guardado pelo conteúdo: um arquivo que não mudou nunca é lido de novo, nem depois de fechar o
// programa. Fica em ~/.newcodex/estrutura, um arquivo por projeto, e só existe depois da primeira pergunta que precisa dele.
import { createHash } from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import { setImmediate as respira } from 'node:timers/promises';
import { ehTeste } from '../agente/prova.mjs';
import { ignoradas } from '../ferramentas/ferramentas.mjs';
import { PASTA } from '../provedores/auth.mjs';
import { digere, familia, le, marcas } from './estrutura.mjs';

/**
 * Milissegundos das perguntas do fim do pedido (fim.mjs). Elas correm juntas, então é também a espera máxima. No Windows cada ida ao Git pode
 * passar de 100 ms: com 300 ms, a da função repetida às vezes ficava sem resposta até num projeto minúsculo. Os testes mudam `fim` para não medir a máquina.
 */
export const prazos = { fim: 1000 };

export const ESTRUTURA = path.join(PASTA, 'estrutura');
const VERSAO = 2; // muda quando a leitura muda: o que foi guardado antes não serve
const LOTE = 100; // arquivos lidos por vez
const FATIA = 12; // ms seguidos antes de deixar a tela respirar
/** Para chamar entre um arquivo e outro num trabalho comprido: deixa a tela respirar e diz se ainda há tempo. */
export function folego(ate, sinal) {
  let desde = performance.now();
  return async () => {
    sinal?.throwIfAborted();
    if (performance.now() - desde > FATIA) { await respira(); desde = performance.now(); }
    return performance.now() <= ate;
  };
}
export const MINIMO = 25; // palavras de um corpo: abaixo disto são atalhos de uma linha, que se repetem à toa

const DE_FORA = new Set(['vendor', 'third_party', 'thirdparty', 'bower_components']);
/** Diz se um caminho é código do projeto: nem dependência, nem gerado, nem teste. */
export function filtro(pasta) {
  if (filtros.has(pasta)) return filtros.get(pasta);
  const fora = new Set([...ignoradas(pasta), ...DE_FORA]);
  const julgados = new Map(); // só depende do caminho: num projeto grande, julgar todos de novo a cada pedido custaria mais que o resto
  const serve = (p) => {
    if (familia(p) === null) return false;
    let r = julgados.get(p);
    if (r === undefined) julgados.set(p, r = !ehTeste(p) && !p.split('/').slice(0, -1).some((x) => fora.has(x)));
    return r;
  };
  filtros.set(pasta, serve);
  return serve;
}
const filtros = new Map();
const CONSTRUTOR = new Set(['constructor', '__init__', '__construct', 'initialize']);
/** As funções que dá para reaproveitar: com nome, com corpo, e as de fora de outra função. */
export function reaproveitaveis(e) {
  let fim = -1;
  return [...e.funcoes].sort((a, b) => a.de - b.de || b.fecha - a.fecha).filter((f) => {
    if (f.fecha <= fim) return false;
    fim = f.fecha;
    return f.b - f.a + 1 >= MINIMO && !CONSTRUTOR.has(f.nome) && f.nome !== f.dono;
  });
}

/** { f: [[nome, dono, linha, tamanho, hash, marcas]], i: [importados] }, ou null se não dá para ler. */
export function resume(caminho, texto) {
  const e = le(caminho, texto);
  if (!e) return null;
  const f = reaproveitaveis(e).flatMap((g) => { const d = digere(e.leitor, g); return d.n < MINIMO ? [] : [[g.nome, g.dono, g.linha, d.n, d.hash, marcas(d.pedacos)]]; });
  return { f, i: e.importa };
}

const abertos = new Map();
/** Um por projeto. `topo` é a pasta que as fotos usam como raiz. */
export function indiceDe(topo) {
  if (!abertos.has(topo)) abertos.set(topo, new Indice(topo));
  return abertos.get(topo);
}

export class Indice {
  #lidos = null; // sha -> resumo ou null
  constructor(topo) { this.arquivo = path.join(ESTRUTURA, `${createHash('sha256').update(topo).digest('hex').slice(0, 16)}.jsonl`); }

  #abre() {
    if (this.#lidos) return this.#lidos;
    this.#lidos = new Map();
    let texto = '';
    try { texto = fs.readFileSync(this.arquivo, 'utf8'); } catch { return this.#lidos; }
    const linhas = texto.split('\n');
    if (linhas[0] !== `newcodex ${VERSAO}`) { fs.rmSync(this.arquivo, { force: true }); return this.#lidos; }
    for (const l of linhas.slice(1)) { const t = l.indexOf(' '); if (t > 0) try { this.#lidos.set(l.slice(0, t), JSON.parse(l.slice(t + 1))); } catch { /* cortada por queda de energia, ou dois terminais gravando */ } }
    return this.#lidos;
  }

  /** undefined: ainda não foi lido. null: não dá para ler. */
  de(sha) { return this.#abre().get(sha); }

  /**
   * Lê o que falta destes [caminho, sha]. Para no prazo `ate` (performance.now) e devolve se ficou completo; o que leu fica guardado, e a próxima
   * vez continua dali. `textos` busca os conteúdos na foto; `ordem(itens)` diz quais ler primeiro.
   */
  async completa(itens, textos, { ate = Infinity, sinal, andamento, ordem } = {}) {
    const lidos = this.#abre();
    if (itens.every(([, sha]) => lidos.has(sha))) return true;
    itens = ordem ? ordem(itens) : itens;
    const falta = [...new Map(itens.filter(([, sha]) => !lidos.has(sha)).map((x) => [x[1], x])).values()];
    const novas = [];
    let feitos = 0;
    try {
      for (let i = 0; i < falta.length; i += LOTE) {
        if (performance.now() > ate) return false;
        const lote = falta.slice(i, i + LOTE);
        const conteudos = await textos(lote);
        let desde = performance.now();
        for (let k = 0; k < lote.length; k++) {
          sinal?.throwIfAborted();
          const agora = performance.now();
          if (agora > ate) return false;
          if (agora - desde > FATIA) { await respira(); desde = performance.now(); }
          let r = null;
          try { r = resume(lote[k][0], conteudos[k]); } catch { /* um arquivo estranho não derruba os outros */ }
          lidos.set(lote[k][1], r);
          novas.push(`${lote[k][1]} ${JSON.stringify(r)}\n`);
          feitos++;
        }
        andamento?.(feitos, falta.length);
      }
      return true;
    } finally { this.#grava(novas, itens); }
  }

  #grava(novas, itens) {
    if (!novas.length) return;
    try {
      fs.mkdirSync(ESTRUTURA, { recursive: true, mode: 0o700 });
      // Versões que não estão mais no projeto saem quando passam da metade.
      if (!fs.existsSync(this.arquivo) || this.#lidos.size > 2 * itens.length + 1000) {
        const agora = new Set(itens.map(([, sha]) => sha));
        for (const sha of [...this.#lidos.keys()]) if (!agora.has(sha)) this.#lidos.delete(sha);
        const tmp = `${this.arquivo}.${process.pid}.tmp`;
        fs.writeFileSync(tmp, `newcodex ${VERSAO}\n${[...this.#lidos].map(([sha, r]) => `${sha} ${JSON.stringify(r)}\n`).join('')}`, { mode: 0o600 });
        fs.renameSync(tmp, this.arquivo);
      } else fs.appendFileSync(this.arquivo, novas.join(''));
    } catch { /* disco cheio, ou o Windows com ele aberto: fica só na memória */ }
  }
}
