// /dedupe, /api e /map: o que a estrutura do código diz sobre o último pedido. Os fatos vêm de src/estrutura; aqui eles viram blocos da conversa.
import { mapa } from '../estrutura/mapa.mjs';
import { frase, mudancas } from '../estrutura/interface.mjs';
import { conta, pedido, repetidas } from '../estrutura/repetido.mjs';
import { tr } from '../idioma.mjs';
import { desenhaMapa } from './mapa-tela.mjs';
import { COR, quebra } from './texto.mjs';

const LINHAS = 40; // de cada parte do /api
const linha = (spans, marcas) => Object.assign(spans, marcas);

/** As fotos do último pedido que mudou arquivos, ou null depois de dizer por que não há. */
function ultimo(t) {
  const { turnos } = t.sessao;
  const x = turnos.findLast((y) => y.antes && y.depois && y.antes !== y.depois);
  if (!x) t.poe('info', turnos.some((y) => y.antes === false) ? tr`Não dá para comparar: esta pasta ficou sem foto.` : tr`Nenhum pedido mudou arquivos desde que você abriu esta conversa.`);
  return x;
}

/** Roda `fn(sinal, andamento)` com a tela viva e o Esc valendo. Ler o projeto pela primeira vez pode levar segundos. */
async function mede(t, fase, fn) {
  const { sessao } = t;
  let r;
  await t.trabalha(async (sinal) => {
    t.fase = fase;
    r = await fn(sinal, (n, total) => { t.fase = tr`Lendo o projeto: ${n} de ${total} arquivos`; });
  });
  return sessao === t.sessao ? r : undefined;
}

export async function dedupe(t, foco) {
  const x = ultimo(t);
  if (!x) return;
  const lista = await mede(t, tr`Procurando código repetido`, (sinal, andamento) => repetidas(t.sessao.fotos, x.antes, x.depois, { sinal, andamento }));
  if (!lista) return; // Esc
  if (!lista.length) return t.poe('info', tr`Nenhuma função nova do último pedido repete uma que o projeto já tinha.`);
  t.poe('info', lista.map(conta).join('\n'));
  if (!t.controle) return t.envia(pedido(lista, foco));
}

/** As linhas do /api: primeiro o que chega a quem usa, depois o que só o projeto vê. Clicar abre a edição. */
export function desenhaApi(lista, max) {
  const saida = [];
  for (const [titulo, itens] of [[tr`O que mudou para quem usa`, lista.filter((s) => !s.dentro)], [tr`Só dentro do projeto`, lista.filter((s) => s.dentro)]]) {
    if (!itens.length) continue;
    if (saida.length) saida.push(linha([]));
    saida.push(linha([['● ', COR.acento], [titulo, COR.forte]], { pre: 2 }));
    const ordem = { '-': 0, '~': 1, '+': 2 };
    for (const s of [...itens].sort((a, b) => ordem[a.acao] - ordem[b.acao]).slice(0, LINHAS)) {
      const cor = { '-': COR.erro, '~': COR.aviso, '+': COR.ok }[s.acao];
      saida.push(...quebra([[frase(s).replace(/^[+−]/, ''), ''], [`  ${s.path}:${s.linha}`, COR.fraco], [s.mudouDeLugar ? tr`  (mudou de arquivo)` : '', COR.fraco]], max - 4).map((l, i) => linha([[i ? '    ' : `  ${{ '-': '−', '~': '~', '+': '+' }[s.acao]} `, cor], ...l], { pre: 4, arquivo: s.path, junta: l.junta })));
    }
    if (itens.length > LINHAS) saida.push(linha([[tr`    … mais ${itens.length - LINHAS}`, COR.borda]]));
  }
  return saida;
}

export async function api(t) {
  const x = ultimo(t);
  if (!x) return;
  const lista = await mede(t, tr`Comparando o que se usa de fora`, (sinal) => mudancas(t.sessao.fotos, x.antes, x.depois, { sinal }));
  if (!lista) return;
  if (!lista.length) return t.poe('info', tr`O último pedido não mudou opções, comandos, rotas, variáveis de ambiente, o package.json nem funções exportadas. Só vejo o que está declarado por extenso no código.`);
  t.poe('desenho', '', { desenha: (max) => desenhaApi(lista, max) });
}

export async function mostraMapa(t, arg) {
  const tudo = arg === 'all';
  if (arg && !tudo) throw new Error(tr`Use /map para o último pedido, ou /map all para a conversa inteira.`);
  const { sessao } = t;
  if (tudo) await sessao.edicoes();
  const x = tudo && sessao.base ? { antes: sessao.base, depois: sessao.agora } : ultimo(t);
  if (!x) return;
  const m = await mede(t, tr`Desenhando o mapa`, (sinal, andamento) => mapa(sessao.fotos, x.antes, x.depois, { sinal, andamento }));
  if (!m) return;
  if (!m.nos.length) return t.poe('info', tr`Nenhum arquivo de código que eu saiba ler mudou, fora os de teste: não há o que desenhar.`);
  if (tudo) m.titulo = tr`Mapa desta conversa`;
  t.poe('desenho', '', { desenha: (max) => desenhaMapa(m, max) });
}
