// As perguntas do ask_user num diálogo só: uma aba por pergunta, ida e volta, prévia da opção, nota junto da escolha e revisão antes de enviar.
// Aqui fica o que o menu mostra e faz; desenho e teclado são os da tela (tui.mjs).
import { limpa } from '../ferramentas/ferramentas.mjs';
import { tr } from '../idioma.mjs';
import { COR, encurta, quebra } from './texto.mjs';

const PREVIA = 12; // linhas da prévia no diálogo; inteira, ela está no bloco da conversa
const uma = (t) => limpa(t ?? '').replace(/\s+/g, ' ').trim();
const linhasDe = (t) => limpa(t ?? '').replace(/\t/g, '  ').replace(/\s+$/, '').split('\n');

/** O que você respondeu, numa linha. */
export const resumo = (r) => (!r ? tr`sem resposta: o agente decide` : [[...r.escolhas ?? [], ...(r.texto ? [r.texto] : [])].map(uma).join(' · ') || tr`o agente decide`, r.nota && tr`nota: ${uma(r.nota)}`].filter(Boolean).join(' · '));

/**
 * O menu das `perguntas`. Preenche `respostas[i]` com { escolhas, texto, nota } a cada resposta e chama `fim()` quando acabou. `limpaTexto()` esvazia a
 * caixa: o que estava nela já virou resposta. Uma pergunta só acaba na resposta; com mais de uma, a última aba é a revisão.
 */
export function questionario(perguntas, respostas, { fim, limpaTexto }) {
  const varias = perguntas.length > 1;
  const nomes = perguntas.map((q, i) => encurta(uma(q.header) || `${i + 1}`, 16));
  const estados = perguntas.map((q) => ({ i: Math.max(0, q.options.findIndex((o) => o.recommended)), marcados: q.multiple ? new Set() : undefined }));
  const menu = { cor: COR.acento };
  let atual = 0;

  const abas = () => [' ', ...[...nomes, tr`Revisar`].flatMap((nome, i) => {
    const revisar = i === perguntas.length;
    return [[` ${revisar ? '' : respostas[i] ? '✓ ' : '· '}${nome} `, i === atual ? `${COR.forte};${COR.selecao}` : respostas[i] ? COR.ok : COR.fraco], [' ', '']];
  })].map((x) => (typeof x === 'string' ? [x, ''] : x));

  const responde = (r) => {
    respostas[atual] = r;
    limpaTexto();
    if (!varias) return fim();
    const falta = perguntas.map((_, k) => (atual + 1 + k) % perguntas.length).find((k) => !respostas[k]);
    return vai(falta ?? perguntas.length, true);
  };
  /** As marcadas, na ordem da lista; numa pergunta de uma resposta, ou sem nenhuma marcada, a que está em destaque. */
  const escolhidas = (item) => {
    const { marcados } = estados[atual];
    return marcados?.size && item.valor !== null ? perguntas[atual].options.map((o) => o.label).filter((l) => marcados.has(l)) : item.valor === null ? [] : [item.valor];
  };

  function vai(para, sozinho = false) {
    if (atual < perguntas.length) estados[atual].i = menu.i ?? estados[atual].i;
    atual = Math.max(0, Math.min(varias ? perguntas.length : 0, para));
    const anda = varias ? (d) => vai(atual + d) : undefined;
    // Quando a tela muda de pergunta por conta própria, um Enter repetido não pode responder a seguinte.
    const base = { titulo: '', anda, ...(sozinho && { desde: Date.now() }) };
    if (atual === perguntas.length) {
      return void Object.assign(menu, base, {
        topo: () => [abas(), [[` ${tr`Confira antes de enviar`}`, `${COR.forte};${COR.acento}`]]], previa: undefined, marcados: undefined, responde: undefined, nota: undefined, dica: tr`Escolha acima`, i: 0,
        rodape: tr`Enter envia, ou abre a pergunta em destaque para mudar · ← volta · Esc interrompe`,
        itens: [{ rotulo: tr`Enviar as respostas`, valor: 'envia' }, ...nomes.map((nome, i) => ({ rotulo: nome, detalhe: resumo(respostas[i]), valor: i }))],
        escolhe: ({ valor }) => (valor === 'envia' ? fim() : vai(valor)),
      });
    }
    const q = perguntas[atual];
    const { i, marcados } = estados[atual];
    const previas = q.options.map((o) => (typeof o.preview === 'string' && o.preview.trim() ? linhasDe(o.preview) : []));
    const altura = Math.min(PREVIA, Math.max(...previas.map((p) => p.length))); // a mesma para todas: a tela não pula ao andar entre as opções
    const r = respostas[atual];
    Object.assign(menu, base, {
      i, marcados, nota: (texto) => (texto ? responde({ escolhas: escolhidas(menu.itens[menu.i]), nota: texto }) : anda?.(1)),
      topo: (L) => [...(varias ? [abas()] : []), ...quebra([[uma(q.question), `${COR.forte};${COR.acento}`]], Math.max(10, L - 2)).slice(0, 5).map((l) => [[' ', ''], ...l]),
        ...(r ? [[[` ${tr`Respondida: ${resumo(r)}`}`, COR.ok]]] : [])],
      previa: altura ? (cabem) => {
        const linhas = previas[menu.i] ?? [];
        const n = Math.min(altura, cabem);
        const corta = linhas.length > n;
        return Array.from({ length: Math.max(0, n) }, (_, k) => (corta && k === n - 1 ? [[`   ${tr`… mais ${linhas.length - k} linhas, na conversa acima`}`, COR.fraco]] : [['   │ ', COR.borda], [linhas[k] ?? '', '']]));
      } : undefined,
      rodape: [marcados ? tr`Espaço ou número marca · Enter confirma` : tr`Enter ou número escolhe`, varias && tr`← → muda de pergunta`, tr`Esc interrompe`].filter(Boolean).join(' · '),
      dica: tr`Enter manda o que você escrever como resposta; Tab junta à opção em destaque`,
      itens: [...q.options.map((o) => ({ rotulo: limpa(o.label), detalhe: [o.recommended && tr`recomendada`, uma(o.detail)].filter(Boolean).join(' · '), valor: o.label })), { rotulo: tr`Decida por mim`, detalhe: tr`o agente escolhe e diz o que escolheu`, valor: null }],
      escolhe: (item) => responde({ escolhas: escolhidas(item) }),
      responde: (texto) => responde({ escolhas: marcados?.size ? escolhidas(menu.itens[0]) : [], texto }),
    });
  }
  vai(0);
  return menu;
}
