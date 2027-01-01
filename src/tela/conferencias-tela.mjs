// /check, /mutate e /trim: o que confere o projeto, quanto os testes percebem e os comentários que sobram. `t` é a tela: a da CLI (tui.mjs), ou a
// do app Android (android/comandos.mjs), que roda estas mesmas funções.
import { listaDe } from '../agente/comentarios.mjs';
import * as mutantes from '../agente/mutantes.mjs';
import { semPerguntas } from '../agente/permissao.mjs';
import { ENXUGAR } from '../agente/prompts.mjs';
import { mascarado } from '../agente/prova.mjs';
import * as regressao from '../agente/regressao.mjs';
import { cofre } from '../ferramentas/cofre.mjs';
import { limpa, perigoso } from '../ferramentas/ferramentas.mjs';
import { local, tr } from '../idioma.mjs';
import { depoisDoCheck, testesDeAntes } from './copias-tela.mjs';
import { COR, encurta } from './texto.mjs';

const linhaDe = (x) => limpa(x.slice(0, 400)).replace(/\s+/g, ' ').trim();
const dia = (ms) => new Date(ms).toLocaleString(local(), { dateStyle: 'short', timeStyle: 'short' });
const mudou = (x) => x.antes && x.depois && x.antes !== x.depois;

/** /check: roda o que você guardou; tests roda os testes de antes; add, pick, remove, list e auto cuidam da lista. */
export function menuConferencias(t, arg, escolhe, parado) {
  const [, acao, resto] = arg.match(/^(\S*)\s*([\s\S]*)$/);
  const c = regressao.conhecidas();
  const linha = (x, i) => `${i + 1}. ${limpa(x.comando)} · ${x.passou ? tr`passou em ${dia(x.passou)}` : tr`ainda não vi passar`}`;
  switch (acao) {
    case '': return c.comandos.length ? parado() && confereAgora(t, c.comandos, escolhe) : marcaConferencias(t, c);
    case 'tests': return parado() && testesDeAntes(t, resto);
    case 'pick': return marcaConferencias(t, c);
    case 'add':
      if (!resto) return marcaConferencias(t, c);
      regressao.marca([resto.trim()]);
      t.poe('info', tr`Guardado neste projeto: ${cofre.esconde(resto.trim())}. /check roda; /check auto roda sozinho no fim de cada pedido que mudar código.`);
      if (mascarado(resto)) t.poe('aviso', tr`Este comando esconde o próprio código de saída (um cano ou o que vem depois dele): pode passar sem ter passado.`);
      return undefined;
    case 'remove': {
      const saiu = regressao.desmarca(resto.trim());
      return t.poe(saiu ? 'info' : 'erro', saiu ? tr`Tirei da lista: ${saiu}` : tr`Diga o número ou o comando como está em /check list.`);
    }
    case 'list': return t.poe('info', c.comandos.length ? [...c.comandos.map(linha), c.auto ? tr`Automático ligado.` : tr`Automático desligado.`].join('\n') : tr`Nada guardado neste projeto. /check add npm test guarda um comando.`);
    case 'auto': {
      if (resto && !['on', 'off'].includes(resto)) break;
      const liga = resto ? resto === 'on' : !c.auto;
      regressao.ligaAuto(liga);
      t.poe('info', liga ? tr`Conferência automática ligada neste projeto: no fim de um pedido que mudar código, rodo de novo o que já passou. Só conto ao agente, uma vez, o que falhar agora e passar no código de antes do pedido.` : tr`Conferência automática desligada neste projeto.`);
      if (liga && !c.comandos.length) return marcaConferencias(t, c);
      return undefined;
    }
  }
  return t.poe('erro', tr`Use /check, ou /check tests [comando], add <comando>, pick, list, remove <número>, auto [on|off].`);
}

/** Os comandos que saíram com código 0 aqui, para você dizer quais são conferência. */
function marcaConferencias(t, c) {
  const itens = regressao.candidatos(c.vistos).map((v) => ({ rotulo: linhaDe(v.comando), detalhe: tr`passou em ${dia(v.quando)}`, valor: v.comando }));
  if (!itens.length) return t.poe('info', tr`Nenhum comando novo passou neste projeto ainda. /check add npm test guarda um que você conhece.`);
  const marcados = new Set();
  t.menu = {
    titulo: tr`Quais destes conferem o projeto? Só os marcados rodam de novo`, cor: COR.acento,
    rodape: tr`Espaço ou número marca · ↑ ↓ rola · Enter guarda · Esc desiste`,
    itens, i: 0, marcados, desde: Date.now(), fecha: true,
    escolhe: () => {
      t.menu = null;
      t.pede();
      if (!marcados.size) return t.avisa(tr`Nada marcado`);
      regressao.marca([...marcados]);
      return t.poe('info', tr`Guardado neste projeto: ${[...marcados].join(' · ')}. /check roda; /check auto roda sozinho no fim de cada pedido que mudar código.`);
    },
  };
  return t.pede();
}

async function confereAgora(t, comandos, escolhe) {
  const { sessao } = t;
  const turno = sessao.turnos.findLast(mudou);
  const ultimo = sessao.turnos.at(-1); // o que você escreveu enquanto isto rodava já pode ter virado outro pedido
  let r = [];
  let seguiu = false;
  await t.trabalha(async (sinal) => {
    const roda = async (comando, o) => {
      t.fase = tr`Conferindo: ${linhaDe(comando)}`;
      const chamada = { name: 'shell', call_id: `check-${Date.now()}-${Math.random()}` };
      const b = t.novaAcao(`$ ${comando}`, chamada);
      const x = await regressao.mede(comando, { ...o, ui: t.ui, chamada });
      t.fecha(b, x.saida, 'ok');
      return x;
    };
    r = await regressao.conferir(comandos, { fotos: sessao.fotos, antes: turno?.antes, sinal, ui: t.ui, roda, aoComparar: () => { t.fase = tr`Comparando com o código de antes do pedido`; } });
    for (const { tom, texto } of regressao.linhas(r)) t.poe({ ok: 'info', erro: 'erro' }[tom] ?? 'aviso', texto);
    await depoisDoCheck(t, r, sinal);
    seguiu = true;
  });
  t.atualizaEdicoes();
  const quebrou = seguiu && !t.controle && sessao === t.sessao && sessao.turnos.at(-1) === ultimo && regressao.fatos(r, 'the last request that changed files');
  if (quebrou && semPerguntas(t.permissao)) return t.envia(quebrou);
  if (quebrou) return escolhe(tr`O último pedido quebrou o que passava. Mandar ao agente?`, [{ rotulo: tr`Sim, para ele consertar`, valor: true }, { rotulo: tr`Não`, valor: false }], 0, (sim) => { if (sim) return t.envia(quebrou); });
  return undefined;
}

/** /trim: tira os comentários desnecessários que o último pedido acrescentou. */
export async function enxugaComentarios(t, arg) {
  const { turnos } = t.sessao;
  if (!turnos.some(mudou)) return t.poe('info', turnos.some((x) => x.antes === false) ? tr`Não dá para saber quais comentários são novos: esta pasta ficou sem foto.` : tr`Nenhum pedido mudou arquivos desde que você abriu esta conversa.`);
  const m = await t.sessao.comentarios();
  if (!m) return t.poe('info', tr`O último pedido mudou arquivos demais para separar os comentários novos.`);
  if (!m.comentarios) return t.poe('info', tr`Nada para enxugar: o último pedido que mudou arquivos não acrescentou linhas de comentário.`);
  return t.envia(`${ENXUGAR}${arg ? `\n\nFocus on: ${arg}` : ''}\n\n${listaDe(m)}`);
}

/** /mutate: quantas mudanças no código do último pedido os testes percebem. */
export async function testaTestes(t, arg, escolhe) {
  const { sessao } = t;
  const { comandos } = regressao.conhecidas();
  const comando = arg.trim() || (comandos.length === 1 ? comandos[0].comando : '');
  if (!comando) {
    if (!comandos.length) return t.poe('info', tr`Diga que comando roda os testes: /mutate npm test. Ou guarde um com /check add npm test.`);
    return escolhe(tr`Testar os testes com qual comando?`, comandos.map((c) => ({ rotulo: linhaDe(c.comando), valor: c.comando })), 0, (c) => testaTestes(t, c, escolhe));
  }
  if (perigoso(cofre.revela(comando))) return t.poe('erro', tr`Não rodo comando destrutivo dezenas de vezes: ${comando}`);
  if (!sessao.turnos.some(mudou)) return t.poe('info', tr`Nenhum pedido mudou arquivos desde que você abriu esta conversa.`);
  if (sessao.fotos.pontual) return t.poe('aviso', tr`Na pasta pessoal não dá: a cópia só teria os arquivos editados.`);
  const ultimo = sessao.turnos.at(-1);
  const r = {};
  await t.trabalha(async (sinal) => {
    t.fase = tr`Procurando o que mudar no código do último pedido`;
    const fora = [];
    const alvo = await mutantes.alvos(sessao, (p) => fora.push(p));
    if (fora.length) t.poe('aviso', tr`O /mutate só mexe no projeto: estes arquivos das pastas acrescentadas ficaram de fora: ${fora.slice(0, 10).join(', ')}${fora.length > 10 ? '…' : ''}`);
    if (!alvo?.todos.length) return void t.poe('info', tr`Nada para mudar: o último pedido não deixou código com condição, conta, retorno ou comando que eu saiba trocar.`);
    const lista = mutantes.amostra(alvo.todos, mutantes.QUANTOS);
    t.poe('info', tr`Testando os testes do pedido "${encurta(linhaDe(alvo.turno.pedido), 60)}": ${lista.length} mudanças, uma por vez, em cópias temporárias. O seu código não é tocado. Esc para e mostra o que já saiu.`);
    t.fase = tr`Conferindo se os testes passam na cópia`;
    try {
      await mutantes.testa(comando, lista, { fotos: sessao.fotos, foto: alvo.agora, sinal, ui: t.ui, r, aoAndar: (n, total) => { t.fase = tr`Testando os testes: ${n} de ${total}`; } });
    } finally {
      if (r.feitos) t.poe(r.vivos.length ? 'aviso' : 'info', mutantes.relatorio(comando, r, { achados: alvo.todos.length, usados: lista.length }));
    }
  });
  if (!r.vivos?.length || t.controle || sessao !== t.sessao || sessao.turnos.at(-1) !== ultimo) return undefined;
  if (semPerguntas(t.permissao)) return t.envia(mutantes.pedidoDe(comando, r.vivos));
  return escolhe(tr`Mandar as que passaram despercebidas ao agente?`, [{ rotulo: tr`Sim, para ele escrever os testes que faltam`, valor: true }, { rotulo: tr`Não`, valor: false }], 0, (sim) => { if (sim) return t.envia(mutantes.pedidoDe(comando, r.vivos)); });
}
