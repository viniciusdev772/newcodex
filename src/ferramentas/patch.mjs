// Formato de patch em que os modelos GPT são treinados (V4A, o "apply_patch" do Codex).
// Calcula tudo em memória; quem chama só grava se o patch inteiro couber.
import { tr } from '../idioma.mjs';

const semCR = (l) => (l.endsWith('\r') ? l.slice(0, -1) : l);

/** Posições em que `bloco` aparece em `linhas`: exato; senão ignorando espaço no fim; senão ignorando a indentação. */
function posicoes(linhas, bloco, de) {
  for (const norma of [semCR, (l) => l.trimEnd(), (l) => l.trim()]) {
    const alvo = bloco.map(norma);
    const achados = [];
    for (let i = de; i + bloco.length <= linhas.length; i++) {
      if (alvo.every((l, k) => norma(linhas[i + k]) === l)) achados.push(i);
    }
    if (achados.length) return achados;
  }
  return [];
}

/** Mostra ao modelo o que existe de parecido, para ele corrigir sem reler o arquivo todo. */
export function dica(texto, procurado) {
  const linhas = texto.split('\n').map(semCR);
  const chave = procurado.split('\n').map((l) => l.trim()).filter(Boolean).sort((a, b) => b.length - a.length)[0];
  const i = chave ? linhas.findIndex((l) => l.includes(chave)) : -1;
  return i < 0 ? tr`nada parecido no arquivo; leia-o de novo`
    : tr`trecho parecido na linha ${i + 1}:\n${linhas.slice(Math.max(0, i - 3), i + 4).join('\n')}`;
}

export function le(patch) {
  const linhas = patch.trim().split('\n').map(semCR);
  if (linhas[0].trim() !== '*** Begin Patch' || linhas.at(-1).trim() !== '*** End Patch') {
    throw new Error(tr`o patch precisa começar com "*** Begin Patch" e terminar com "*** End Patch"`);
  }
  const ops = [];
  let op, parte;
  for (const l of linhas.slice(1, -1)) {
    const cab = l.match(/^\*\*\* (Add|Update|Delete) File: (.+)$/);
    if (cab) {
      ops.push(op = { acao: cab[1], path: cab[2].trim(), partes: [], conteudo: [] });
      parte = null;
    } else if (!op) {
      throw new Error(tr`linha fora de um arquivo: ${l}`);
    } else if (op.acao === 'Add') {
      if (l[0] !== '+') throw new Error(tr`em Add File toda linha começa com "+": ${l}`);
      op.conteudo.push(l.slice(1));
    } else if (op.acao === 'Delete') {
      if (l.trim()) throw new Error(tr`Delete File não leva conteúdo: ${l}`);
    } else if (l.startsWith('*** Move to: ')) {
      op.destino = l.slice(13).trim();
    } else if (l.trim() === '*** End of File') {
      if (parte) parte.noFim = true;
    } else if (l.startsWith('@@')) {
      const titulo = l.slice(2).trim();
      if (parte && !parte.linhas.length && titulo) parte.titulos.push(titulo); // @@ classe, depois @@ método
      else op.partes.push(parte = { titulos: titulo ? [titulo] : [], linhas: [] });
    } else {
      if (!parte) op.partes.push(parte = { titulos: [], linhas: [] });
      if (l && !' +-'.includes(l[0])) throw new Error(tr`linha de patch sem " ", "+" ou "-" no início: ${l}`);
      parte.linhas.push([l[0] ?? ' ', l.slice(1)]);
    }
  }
  if (!ops.length) throw new Error(tr`patch vazio`);
  return ops;
}

export function aplica(texto, partes) {
  const linhas = texto.split('\n');
  const cr = texto.includes('\r\n') ? '\r' : '';
  const saida = [];
  let cursor = 0;
  for (const { titulos, linhas: mudancas, noFim } of partes) {
    let de = cursor;
    for (const t of titulos) {
      const [i] = posicoes(linhas, [t], de);
      const j = i ?? linhas.findIndex((l, k) => k >= de && l.includes(t));
      if (j < 0) throw new Error(tr`não achei "@@ ${t}"; ${dica(texto, t)}`);
      de = j + 1;
    }
    const antigas = mudancas.filter(([s]) => s !== '+').map(([, l]) => l);
    let em = de;
    if (antigas.length) {
      let achados = posicoes(linhas, antigas, de);
      // O próprio "@@" pode repetir a primeira linha do trecho.
      if (!achados.length && titulos.length) achados = posicoes(linhas, antigas, de - 1);
      if (!achados.length) throw new Error(tr`o trecho não existe no arquivo; ${dica(texto, antigas.join('\n'))}`);
      if (achados.length > 1 && !titulos.length && !noFim) {
        throw new Error(tr`o trecho aparece ${achados.length} vezes (linhas ${achados.slice(0, 5).map((i) => i + 1).join(', ')}); inclua mais contexto ou um "@@ função"`);
      }
      em = noFim ? achados.at(-1) : achados[0];
    } else if (!titulos.length) {
      em = linhas.at(-1) === '' ? linhas.length - 1 : linhas.length; // só inserção: vai para o fim
    }
    saida.push(...linhas.slice(cursor, em));
    cursor = em;
    for (const [s, l] of mudancas) {
      if (s === '+') saida.push(l + cr);
      else if (s === ' ') saida.push(linhas[cursor++]); // mantém a linha original, com a indentação dela
      else cursor++;
    }
  }
  return [...saida, ...linhas.slice(cursor)].join('\n');
}
