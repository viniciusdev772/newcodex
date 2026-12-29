// O que a tela faz com /check tests, /prune e /merge: escolhe o comando, roda em cópias, escreve o que foi medido e só então pergunta.
import fs from 'node:fs';
import path from 'node:path';
import * as juncao from '../agente/juncao.mjs';
import * as poda from '../agente/poda.mjs';
import { QUANTOS, amostra, testa } from '../agente/mutantes.mjs';
import * as regressao from '../agente/regressao.mjs';
import * as velhos from '../agente/testes-velhos.mjs';
import { cofre } from '../ferramentas/cofre.mjs';
import { SAIDAS, limpa, perigoso } from '../ferramentas/ferramentas.mjs';
import { tr } from '../idioma.mjs';

const TEMPO = 600; // segundos
const linha = (t) => limpa(t.slice(0, 400)).replace(/\s+/g, ' ').trim();
const mudou = (t) => t.antes && t.depois && t.antes !== t.depois;

/** Dá para trabalhar em cópias do que os pedidos desta conversa mudaram? Se não, diz por quê. */
function podeCopiar(t) {
  const { sessao } = t;
  if (!sessao.turnos.some(mudou)) t.poe('info', tr`Nenhum pedido mudou arquivos desde que você abriu esta conversa.`);
  else if (sessao.fotos.pontual) t.poe('aviso', tr`Na pasta pessoal não dá: a cópia só teria os arquivos editados.`);
  else return true;
  return false;
}
const avisaPastas = (t) => { if (t.sessao.pastas?.length) t.poe('aviso', tr`Só o projeto entra nas cópias: as pastas acrescentadas ficam de fora.`); };

// ---------- /check tests ----------

async function comparaTestes(t, comandos, alvo, sinal) {
  for (const comando of comandos) {
    const r = await velhos.compara(comando, { fotos: t.sessao.fotos, antes: alvo.turno.antes, agora: alvo.agora, testes: alvo.testes, sinal, ui: t.ui, aoAndar: (n) => { t.fase = tr`Testes de antes no código novo: ${linha(comando)} (${n})`; } });
    t.poe(r.estado === 'passa' ? 'info' : 'aviso', velhos.relatorio(r));
  }
}

/** /check tests [comando]: os testes de antes do pedido, no código de agora. */
export async function testesDeAntes(t, arg) {
  if (!podeCopiar(t)) return;
  const { sessao } = t;
  const guardados = regressao.conhecidas().comandos.map((c) => c.comando);
  await t.trabalha(async (sinal) => {
    t.fase = tr`Procurando testes mudados`;
    const alvo = await velhos.ultimo(sessao, { qualquer: true });
    if (!alvo) return void t.poe('info', tr`Nenhum pedido desta conversa mudou ou apagou linhas de testes que já existiam.`);
    const comandos = arg.trim() ? [arg.trim()] : guardados.length ? guardados : [alvo.turno.testou].filter(Boolean);
    if (!comandos.length) return void t.poe('info', tr`Diga que comando roda os testes: /check tests npm test. Ou guarde um com /check add npm test.`);
    const ruim = comandos.find((c) => perigoso(cofre.revela(c)));
    if (ruim) return void t.poe('erro', tr`Não rodo comando destrutivo como teste: ${ruim}`);
    t.poe('info', tr`Pedido "${linha(alvo.turno.pedido).slice(0, 60)}": testes mudados em ${alvo.testes.map((x) => x.path).join(', ')}. Rodo as versões de antes no código novo, em cópias.`);
    avisaPastas(t);
    await comparaTestes(t, comandos, alvo, sinal);
  });
}

/** Depois do /check: os que passaram, com os testes de antes, se o último pedido mudou algum. */
export async function depoisDoCheck(t, resultados, sinal) {
  const comandos = resultados.filter((r) => r.estado === 'passou').map((r) => r.comando);
  if (!comandos.length || t.sessao.fotos.pontual) return;
  try {
    const alvo = await velhos.ultimo(t.sessao);
    if (alvo) await comparaTestes(t, comandos, alvo, sinal);
  } catch (e) { sinal.throwIfAborted(); t.poe('aviso', tr`não consegui rodar os testes de antes: ${e.message}`); } // o que o /check mediu continua valendo
}

// ---------- /prune ----------

export async function podaPedido(t, arg, escolhe) {
  const { comandos } = regressao.conhecidas();
  const comando = arg.trim() || (comandos.length === 1 ? comandos[0].comando : '');
  if (!comando) {
    if (!comandos.length) return t.poe('info', tr`Diga que comando roda os testes: /prune npm test. Ou guarde um com /check add npm test.`);
    return escolhe(tr`Conferir cada pedaço com qual comando?`, comandos.map((c) => ({ rotulo: linha(c.comando), valor: c.comando })), 0, (c) => podaPedido(t, c, escolhe));
  }
  if (perigoso(cofre.revela(comando))) return t.poe('erro', tr`Não rodo comando destrutivo dezenas de vezes: ${comando}`);
  if (!podeCopiar(t)) return undefined;
  const { sessao } = t;
  const ultimo = sessao.turnos.at(-1);
  const r = {};
  let juntos = [];
  await t.trabalha(async (sinal) => {
    t.fase = tr`Separando o que o último pedido mudou`;
    const alvo = await poda.pedacos(sessao);
    if (alvo?.criados.length) t.poe('aviso', tr`Ficaram de fora, porque nasceram num pedido anterior desta conversa e o /diff os trata como uma coisa só: ${alvo.criados.slice(0, 10).join(', ')}${alvo.criados.length > 10 ? '…' : ''}`);
    if (!alvo?.todos.length) return void t.poe('info', tr`Nada para conferir: o último pedido não deixou código além de testes e comentários.`);
    const pedacos = amostra(alvo.todos, QUANTOS);
    t.poe('info', tr`Pedido "${linha(alvo.turno.pedido).slice(0, 60)}": desfaço ${pedacos.length} pedaços, um por vez, em cópias temporárias, e vejo se ${linha(comando)} percebe. O seu código não é tocado. Esc para.`);
    avisaPastas(t);
    const fim = Date.now() + TEMPO * 1000;
    let conferido = false;
    try {
      t.fase = tr`Conferindo se os testes passam na cópia`;
      await testa(comando, pedacos, { fotos: sessao.fotos, foto: alvo.foto, sinal, ui: t.ui, r, total: TEMPO, aoAndar: (n, total) => { t.fase = tr`Desfazendo um pedaço por vez: ${n} de ${total}`; } });
      juntos = r.vivos.slice(0, 1);
      t.fase = tr`Conferindo sem todos eles juntos`;
      ({ juntos, conferido } = await poda.saemJuntos(comando, r.vivos, { alvo, fotos: sessao.fotos, sinal, ui: t.ui, total: Math.max(0, (fim - Date.now()) / 1000) }));
    } finally {
      if (r.feitos) t.poe(r.vivos.length ? 'aviso' : 'info', poda.relatorio(comando, r, { achados: alvo.todos.length, juntos: juntos.length ? juntos : r.vivos.slice(0, 1), conferido }));
    }
  });
  if (!r.vivos?.length || t.controle || sessao !== t.sessao || sessao.turnos.at(-1) !== ultimo) return undefined;
  return escolhe(tr`Ver estes pedaços no /diff? Lá, X tira o que você quiser`, [{ rotulo: tr`Ver`, valor: true }, { rotulo: tr`Não`, valor: false }], 0, async (sim) => {
    if (!sim) return;
    await t.atualizaEdicoes();
    t.guia = poda.guia(linha(comando), r.vivos, juntos);
    await t.abreEdicoes(t.guia.passos[0].path, t.guia.passos[0].chave);
  });
}

// ---------- /merge ----------

function salva(texto) {
  fs.mkdirSync(SAIDAS, { recursive: true, mode: 0o700 });
  const arq = path.join(SAIDAS, `merge-${Date.now()}-${process.pid}.txt`);
  fs.writeFileSync(arq, texto ?? '', { mode: 0o600 });
  return arq;
}

/** /merge <ramo> [comando]: ensaia o merge numa cópia. O nome de um ramo não tem espaço: o que vem depois é o comando. */
export async function ensaiaMerge(t, arg, escolhe) {
  const [, ramo, resto] = arg.trim().match(/^(\S*)\s*([\s\S]*)$/);
  if (!ramo) return t.poe('info', tr`Diga o ramo: /merge main. É um ensaio numa cópia, e nada muda no projeto. /merge main npm test diz também o que rodar no resultado.`);
  const comandos = resto ? [resto] : regressao.conhecidas().comandos.map((c) => c.comando);
  const ruim = comandos.find((c) => perigoso(cofre.revela(c)));
  if (ruim) return t.poe('erro', tr`Não rodo comando destrutivo como teste: ${ruim}`);
  const { sessao } = t;
  const ultimo = sessao.turnos.at(-1);
  let x = null;
  await t.trabalha(async (sinal) => {
    t.fase = tr`Ensaiando o merge de ${ramo}`;
    avisaPastas(t);
    const lado = { soma: () => tr`Conferindo o resultado do merge`, meu: () => tr`Conferindo só o seu lado`, dele: () => tr`Conferindo só ${ramo}` };
    x = await juncao.ensaia(ramo, comandos, { fotos: sessao.fotos, sinal, ui: t.ui, aoAndar: (l) => { t.fase = lado[l](); } });
    for (const { tom, texto } of juncao.linhas(x)) t.poe({ ok: 'info', erro: 'erro', info: 'info' }[tom] ?? 'aviso', texto);
    t.poe('info', tr`Foi só um ensaio: nada mudou no projeto.`);
  });
  if (!x || t.controle || sessao !== t.sessao || sessao.turnos.at(-1) !== ultimo) return undefined;
  const pedido = juncao.pedidoDe(x, salva);
  return pedido && escolhe(tr`Pedir ao agente que faça o merge e resolva isto?`, [{ rotulo: tr`Não`, valor: false }, { rotulo: tr`Sim`, detalhe: tr`sem commit no fim, para você revisar`, valor: true }], 0, (sim) => { if (sim) return t.envia(pedido); });
}
