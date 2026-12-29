// O que dá para tirar: desfaz, em cópias, um pedaço por vez do que o último pedido mudou e vê se a conferência da pessoa percebe. Os pedaços
// são os do /diff, onde ela tira com X o que quiser. Daqui só sai sugestão: "nenhum teste percebeu" não é "inútil".
import path from 'node:path';
import { naCopia } from '../ferramentas/antes.mjs';
import { exigeNaCopia, gravador } from '../ferramentas/copias.mjs';
import { tr } from '../idioma.mjs';
import { linguaDe } from '../sintaxe.mjs';
import { soComentario } from './comentarios.mjs';
import { ehCodigo, ehTeste } from './prova.mjs';
import { mede } from './regressao.mjs';
import { faixa, onde, semTrechos, trechosDe } from './revisao.mjs';

/** As linhas que o trecho põe e tira são só comentário ou vazias? `velho` e `novo` dizem, por linha do arquivo, se ela é só comentário. */
function soNota(t, velho, novo) {
  let [a, b] = [t.a[1] ? t.a[0] - 1 : t.a[0], t.b[1] ? t.b[0] - 1 : t.b[0]];
  return t.linhas.every((l) => {
    if (l[0] === '\\') return true;
    const vazia = !l.slice(1).trim();
    if (l[0] === ' ') { a++; b++; return true; }
    return l[0] === '-' ? Boolean(velho?.[a++]) || vazia : Boolean(novo?.[b++]) || vazia;
  });
}

/**
 * Os pedaços do último pedido que mudou código que não é teste, ou null: { turno, foto, todos, criados, sem }. Cada um é um trecho do /diff com
 * `linha` e `novo`, o arquivo sem ele (null: ele é o arquivo todo). `criados`: arquivos que nasceram num pedido anterior desta conversa; no
 * /diff cada um é uma coisa só, e desfazer levaria também o que é do outro pedido. `sem(trechos)`: os arquivos deles sem todos eles.
 */
// ponytail: um arquivo novo é um pedaço só, e duas partes que só servem uma à outra nunca aparecem, porque tirar uma quebra a outra.
export async function pedacos(sessao) {
  const { fotos, revisao, turnos } = sessao;
  await sessao.edicoes(); // atualiza a foto de agora
  const { base, agora } = sessao;
  for (const turno of turnos.toReversed()) {
    if (!turno.antes || !turno.depois || turno.antes === turno.depois) continue;
    const dele = new Map((await fotos.mudancas(turno.antes, turno.depois)).filter((m) => m.tipo !== 'D' && ehCodigo(m.path) && !ehTeste(m.path) && !fotos.externo?.(m.path)).map((m) => [m.path, m.tipo]));
    const trechos = dele.size ? (await revisao.todos({ base, agora })).filter((t) => dele.has(t.path) && ['A', 'M'].includes(t.tipo) && t.linhas.length) : [];
    if (!trechos.length) continue;
    const nomes = [...new Set(trechos.map((t) => t.path))];
    const [antes, tela] = [await fotos.blobs(base, nomes), await fotos.blobs(agora, nomes)];
    const comum = (p) => [antes, tela].every((m) => (m.get(p)?.modo ?? '100').startsWith('100'));
    const notas = (m, p) => (m.has(p) ? soComentario(m.get(p).conteudo.toString('utf8'), linguaDe(p)) : null);
    const criados = new Set();
    const todos = [];
    for (const p of nomes.filter(comum)) {
      const seus = trechos.filter((t) => t.path === p);
      if (seus[0].tipo === 'A' && dele.get(p) !== 'A') { criados.add(p); continue; }
      const [velho, novo] = [notas(antes, p), notas(tela, p)];
      // Com pedidos anteriores no mesmo arquivo, só os trechos em que este mexeu.
      const mexeu = base === turno.antes ? null : (trechosDe(await fotos.inteiros(turno.antes, agora, [p], 0))[0]?.trechos ?? []).map((x) => [x.b[0], x.b[0] + Math.max(x.b[1], 1) - 1]);
      for (const t of seus) {
        const { de, ate } = onde(t);
        if (soNota(t, velho, novo) || (mexeu && !mexeu.some(([i, f]) => i <= ate && de <= f))) continue;
        todos.push({ ...t, linha: de, novo: t.tipo === 'A' ? null : semTrechos(tela.get(p).conteudo, antes.get(p).conteudo, [t]) });
      }
    }
    if (!todos.length && !criados.size) continue;
    const sem = (lista) => new Map([...new Set(lista.map((t) => t.path))].map((p) => {
      const seus = lista.filter((t) => t.path === p);
      return [p, seus[0].tipo === 'A' ? null : semTrechos(tela.get(p).conteudo, antes.get(p).conteudo, seus)];
    }));
    return { turno, foto: agora, todos, criados: [...criados], sem, tela };
  }
  return null;
}

/** Dos que podem sair sozinhos, quais podem sair todos juntos: { juntos, conferido }. Se todos de uma vez não dá, acrescenta um por vez. */
export async function saemJuntos(comando, vivos, { alvo, fotos, sinal, ui, total }) {
  if (vivos.length < 2) return { juntos: vivos, conferido: true };
  const fim = Date.now() + total * 1000;
  return naCopia(fotos, alvo.foto, async ({ pasta, cwd }) => {
    for (const t of vivos) exigeNaCopia(pasta, t.path);
    const grava = gravador();
    let sairam = [];
    /** true, false, ou null se o tempo acabou. */
    const passa = async (lista) => {
      const limite = Math.floor((fim - Date.now()) / 1000);
      if (limite < 1) return null;
      const novos = alvo.sem(lista);
      for (const p of sairam) if (!novos.has(p)) grava(path.join(pasta, p), alvo.tela.get(p).conteudo);
      for (const [p, conteudo] of novos) grava(path.join(pasta, p), conteudo);
      sairam = [...novos.keys()];
      const { codigo } = await mede(comando, { limite, sinal, pasta: cwd });
      return codigo === null && Date.now() >= fim - 1000 ? null : codigo === 0;
    };
    const todos = await passa(vivos);
    if (todos) return { juntos: vivos, conferido: true };
    let juntos = vivos.slice(0, 1);
    if (todos === null) return { juntos, conferido: false };
    for (const v of vivos.slice(1)) {
      const deu = await passa([...juntos, v]);
      if (deu === null) return { juntos, conferido: false };
      if (deu) juntos = [...juntos, v];
    }
    return { juntos, conferido: true };
  }, { ui });
}

const nome = (t) => { const { mais, menos } = onde(t); return t.tipo === 'A' ? tr`${t.path} (arquivo novo, +${mais})` : `${t.path}:${faixa(t)} (+${mais} −${menos})`; };

/** O que a pessoa lê. */
export function relatorio(comando, r, { achados, juntos, conferido }) {
  const linhas = [tr`${comando}: ${r.feitos} pedaços desfeitos, um por vez; em ${r.vivos.length} ele continuou passando`];
  if (r.feitos < achados) linhas.push(tr`${achados - r.feitos} de ${achados} pedaços não foram testados`);
  if (!r.vivos.length) return linhas.join('\n');
  const so = r.vivos.filter((t) => !juntos.includes(t));
  linhas.push(...juntos.map((t) => `- ${nome(t)}`));
  if (juntos.length > 1) linhas.push(tr`Sem todos estes ${juntos.length} juntos, também passa.`);
  if (so.length) linhas.push(conferido ? tr`Estes só podem sair sozinhos; junto com os de cima, falha:` : tr`Estes passaram sozinhos; juntos, faltou tempo para conferir:`, ...so.map((t) => `- ${nome(t)}`));
  linhas.push(tr`Nenhum teste perceber não é o mesmo que ser inútil: pode ser um caso que ninguém testa. Num estudo, só 46% do código que este método tirava era mesmo desnecessário. Leia antes de tirar.`);
  return linhas.join('\n');
}

/** O roteiro para o /diff: só estes pedaços, na ordem, cada um com o que foi medido. */
export const guia = (comando, vivos, juntos) => ({ passos: vivos.map((t) => ({
  path: t.path, chave: t.chave, porque: tr`Sem este pedaço, ${comando} continua passando. X tira.`,
  risco: juntos.includes(t) ? tr`nenhum teste percebeu, o que não quer dizer que é inútil` : tr`não foi visto passar sem os outros pedaços também`,
})), i: 0, d: 1 });
