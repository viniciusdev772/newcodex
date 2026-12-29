// O que a estrutura do código diz à pessoa no fim de um pedido: uma função repetida e o que mudou para quem usa. Uma linha de cada, só quando há
// o que dizer, e nada disto pode atrasar nem derrubar o pedido.
import { familia } from './estrutura.mjs';
import * as interfaces from './interface.mjs';
import * as repetido from './repetido.mjs';

const ARQUIVOS = 200; // mudados: acima disto é uma migração, e uma linha não diria nada

/** [{ tom, texto }], como o laudo de prova.mjs. `mudou` é o que fotos.mudancas() já disse. */
export async function doFim(fotos, antes, depois, mudou) {
  const olha = mudou.filter((m) => familia(m.path) || m.path.endsWith('package.json')).map((m) => m.path);
  if (!olha.length || olha.length > ARQUIVOS) return [];
  // As duas perguntas leem os mesmos arquivos, e cada ida ao Git custa um processo: busca uma vez.
  const lidos = new Map();
  const umaVez = {
    git: fotos.git, arvore: (f) => fotos.arvore(f), textos: (i) => fotos.textos(i), comPalavra: (f, p) => fotos.comPalavra(f, p),
    blobs: (f) => lidos.get(f) ?? lidos.set(f, fotos.blobs(f, olha)).get(f),
  };
  const linhas = await Promise.all([interfaces, repetido].map(({ linha }) => linha(umaVez, antes, depois, mudou).catch(() => null))); // código estranho, ou sem foto: fica sem a linha
  return linhas.filter(Boolean).map((texto) => ({ tom: 'aviso', texto }));
}
