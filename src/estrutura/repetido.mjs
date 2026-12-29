// Código repetido: uma função que o pedido criou e que o projeto já tinha. Compara a estrutura (as palavras do corpo, com os nomes locais trocados
// pela ordem em que aparecem), então renomear variáveis não esconde a cópia, e textos, números e nomes de fora diferentes não casam.
import { cofre } from '../ferramentas/cofre.mjs';
import { tr } from '../idioma.mjs';
import { digere, familia, le, marcas, parecidos } from './estrutura.mjs';
import { MINIMO, filtro, folego, indiceDe, reaproveitaveis } from './indice.mjs';

// Medido em 17 mil funções de 14 projetos (este, o Go, o Python e pacotes do npm): com 0,90 e em arquivos diferentes, os 16 pares sorteados eram
// cópias com um remendo. No mesmo arquivo, metade era de irmãs de propósito (Uint64 de um lado e do outro), e por isso lá só vale a igual.
const QUASE = 0.9;
const MINIMO_QUASE = 40;
const TEMPO = 300; // ms no fim de um pedido; passou disso, fica para o /dedupe
const ARQUIVOS = 200; // mudados: acima disto é uma migração, e não funções novas

const chave = (f) => `${f.dono}.${f.nome}`;

/** As funções que só existem depois do pedido, e o que cada arquivo mudado tem agora. null: não coube no tempo. */
async function novas(fotos, antes, depois, mudou, segue) {
  const [velhos, atuais] = await Promise.all([[antes, 'A'], [depois, 'D']].map(async ([foto, sem]) => {
    const caminhos = mudou.filter((m) => m.tipo !== sem).map((m) => m.path);
    const blobs = await fotos.blobs(foto, caminhos);
    const lidos = new Map();
    for (const p of caminhos) { if (!await segue()) break; lidos.set(p, blobs.has(p) ? le(p, blobs.get(p).conteudo.toString('utf8')) : null); }
    return lidos;
  }));
  const candidatas = [];
  const agora = new Map(); // caminho -> as funções que ele tem agora, com o hash de cada uma
  for (const { path: p, tipo } of mudou) {
    if (!await segue()) return null;
    const e = atuais.get(p);
    const sabia = tipo === 'A' || velhos.get(p);
    const tem = new Map();
    agora.set(p, tem);
    if (!e || !sabia) continue; // sem ler a versão de antes, não dá para saber o que é novo
    const tinha = new Set(velhos.get(p)?.funcoes.map(chave));
    for (const f of reaproveitaveis(e)) {
      const d = digere(e.leitor, f);
      tem.set(chave(f), d.hash);
      if (d.n >= MINIMO && !tinha.has(chave(f))) candidatas.push({ nome: f.nome, path: p, linha: f.linha, familia: e.l, ...d, marcas: marcas(d.pedacos) });
    }
  }
  return { candidatas, agora };
}

/**
 * [{ nome, path, linha, de: { nome, path, linha }, igual }], a primeira de cada função nova. `igual` é true, ou o quanto se parecem (0,94).
 * null: nada a dizer ainda, porque o projeto não coube no tempo. Com `prazo` infinito (/dedupe), lê tudo.
 */
export async function repetidas(fotos, antes, depois, { mudou, prazo = Infinity, sinal, andamento } = {}) {
  const ate = performance.now() + prazo;
  const serve = filtro(fotos.git.cwd);
  mudou = (mudou ?? await fotos.mudancas(antes, depois)).filter((m) => serve(m.path));
  if (!mudou.some((m) => m.tipo !== 'D') || mudou.length > ARQUIVOS) return [];
  const segue = folego(ate, sinal);
  const feitas = await novas(fotos, antes, depois, mudou, segue);
  if (!feitas) return null;
  const { candidatas, agora } = feitas;
  if (!candidatas.length) return [];
  const familias = new Set(candidatas.map((c) => c.familia));
  const pastas = [...new Set(candidatas.map((c) => c.path.split('/').slice(0, -1)))];
  const perto = (p) => { const x = p.split('/'); return Math.max(...pastas.map((y) => { let i = 0; while (i < y.length && x[i] === y[i]) i++; return i; })); };
  // O mais perto do que mudou primeiro: se o tempo acabar, é onde a cópia mais provavelmente está.
  const ordem = (l) => l.map((x) => [x, perto(x[0])]).sort((a, b) => b[1] - a[1]).map(([x]) => x);
  const itens = [...await fotos.arvore(antes)].filter(([p]) => familias.has(familia(p)) && serve(p));
  const indice = indiceDe(fotos.git.cwd);
  const completo = await indice.completa(itens, (lote) => fotos.textos(lote), { ate, sinal, andamento, ordem });
  const achadas = candidatas.map(() => []);
  for (const [p, sha] of itens) {
    const r = indice.de(sha);
    if (!r?.f.length) continue;
    const vivo = agora.get(p);
    for (const [nome, dono, linha, n, hash, m] of r.f) {
      candidatas.forEach((c, i) => {
        if (c.familia !== familia(p)) return;
        const igual = c.hash === hash;
        if (!igual && (c.path === p || n < MINIMO_QUASE || c.n < MINIMO_QUASE || n > c.n * 1.25 || c.n > n * 1.25 || m.filter((x, k) => x === c.marcas[k]).length < 4)) return;
        if (vivo && vivo.get(`${dono}.${nome}`) !== hash) return; // o pedido a mudou de lugar, ou tirou o corpo dela para a nova: não sobraram duas
        achadas[i].push({ nome, dono, path: p, linha, sha, igual });
      });
    }
  }
  const saida = [];
  for (const [i, c] of candidatas.entries()) {
    const lista = achadas[i].sort((a, b) => b.igual - a.igual || (b.nome === c.nome) - (a.nome === c.nome)).slice(0, 5);
    let melhor = lista[0]?.igual ? { ...lista[0], quanto: true } : null;
    if (!melhor) for (const x of lista) { // as marcas só estimam: quem confirma é o corpo inteiro
      const [texto] = await fotos.textos([[x.path, x.sha]]);
      const e = le(x.path, texto);
      const f = e?.funcoes.find((g) => g.nome === x.nome && g.linha === x.linha);
      const quanto = f ? parecidos(c.pedacos, digere(e.leitor, f).pedacos) : 0;
      if (quanto >= QUASE && quanto > (melhor?.quanto ?? 0)) melhor = { ...x, quanto };
    }
    if (melhor) saida.push({ nome: c.nome, path: c.path, linha: c.linha, de: { nome: melhor.nome, path: melhor.path, linha: melhor.linha }, igual: melhor.quanto });
  }
  return !saida.length && !completo ? null : saida;
}

const por100 = (x) => Math.floor(x * 100);
export const conta = (r) => (r.igual === true ? tr`${r.nome}, em ${r.path}:${r.linha}, repete ${r.de.nome}, que já existia em ${r.de.path}:${r.de.linha}`
  : tr`${r.nome}, em ${r.path}:${r.linha}, é ${por100(r.igual)}% igual a ${r.de.nome}, que já existia em ${r.de.path}:${r.de.linha}`);

/** A linha do fim do pedido, ou null. */
export async function linha(fotos, antes, depois, mudou) {
  const lista = await repetidas(fotos, antes, depois, { mudou, prazo: TEMPO });
  if (!lista?.length) return null;
  return `${conta(lista[0])}${lista.length > 1 ? tr` (e mais ${lista.length - 1})` : ''} · ${tr`/dedupe pede para reaproveitar`}`;
}

/** O pedido que o /dedupe manda: os fatos, e a decisão fica com quem lê o código. */
export const pedido = (lista, foco = '') => cofre.esconde(`Some functions added by the last request repeat functions the project already had. Measured by comparing the code structure (same tokens once local names are ignored), not a guess:
${lista.map((r) => `- ${r.nome} (${r.path}:${r.linha}) ${r.igual === true ? 'has the same body as' : `is ${por100(r.igual)}% the same as`} ${r.de.nome} (${r.de.path}:${r.de.linha})`).join('\n')}

Read both versions of each. Where the existing one can serve, use it: export it or move it to a shared place if needed, and remove the new copy. Keep behavior the same. Where there is a good reason to keep both, leave them and say why in one line. Then run the relevant checks.${foco ? `\n\nFocus on: ${foco}` : ''}`);
