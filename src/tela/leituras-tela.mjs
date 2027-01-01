// /why, /choices e /verify: que pedido escreveu uma linha, o que o agente decidiu sem perguntar e o que a resposta diz contra o que foi feito.
// `t` é a tela: a da CLI (tui.mjs), ou a do app Android (android/comandos.mjs), que roda estas mesmas funções.
import * as escolhas from '../agente/escolhas.mjs';
import { escreve as escreveOrigem, leAlvo, origem } from '../agente/origem.mjs';
import { semPerguntas } from '../agente/permissao.mjs';
import { frase, pedidoDeCorrigir } from '../agente/relato.mjs';
import { mil, tr } from '../idioma.mjs';
import { COR } from './texto.mjs';

/** /why: `continua(id)` abre a conversa em que o pedido foi feito, se não é esta. */
export async function porque(t, arg, escolhe, continua) {
  const alvo = leAlvo(arg);
  if (!alvo) return t.poe('info', tr`Diga o arquivo e a linha: /why src/a.js:42. O @ completa o caminho.`);
  const { sessao } = t;
  const r = await origem(alvo, sessao, { trabalhando: Boolean(t.controle) });
  if (sessao !== t.sessao) return undefined;
  t.poe('info', escreveOrigem(r, sessao.id));
  const outra = r.edicao && r.edicao.id !== sessao.id && r.edicao.id;
  if (!outra || t.controle || t.menu) return undefined;
  return escolhe(tr`Continuar aquela conversa?`, [{ rotulo: tr`Não`, valor: false }, { rotulo: tr`Abrir`, detalhe: tr`esta fica guardada em /resume`, valor: true }], 0, (sim) => (sim ? continua(outra) : undefined));
}

/** /choices: abre a lista; procura antes se o último pedido ainda não foi olhado. */
export async function menuEscolhas(t, arg, parado) {
  if (arg === 'on' || arg === 'off') {
    t.escolhas = arg === 'on';
    t.salva({ escolhas: t.escolhas });
    return t.poe('info', t.escolhas ? tr`Ligado: no fim de cada pedido que mudar arquivos, outra leitura procura o que foi decidido sem te perguntar. Ela gasta cota, mais num diff grande. /choices abre a lista.` : tr`Desligado: /choices sozinho procura quando você quiser.`);
  }
  if (arg) return t.poe('erro', tr`Use /choices, ou /choices on|off.`);
  if (!parado()) return undefined;
  if (t.sessao.faltaVerEscolhas) return procuraEscolhas(t);
  if (!t.sessao.escolhasAbertas.length) return t.poe('info', t.sessao.turnos.length ? tr`Nada na lista: a leitura não achou escolha que valesse te perguntar.` : tr`Ainda não há pedido nesta conversa para olhar.`);
  return abreEscolhas(t);
}

async function procuraEscolhas(t) {
  const { sessao } = t;
  let r;
  await t.trabalha(async (sinal) => {
    t.fase = tr`Procurando o que foi decidido sem te perguntar`;
    r = await sessao.procuraEscolhas({ ...t.paraLer, sinal });
  });
  if (!r || t.controle || sessao !== t.sessao) return;
  if (!r.achadas.length) t.poe('info', tr`Nenhuma escolha que valesse te perguntar (${mil(r.tokens)} tokens).`);
  if (sessao.escolhasAbertas.length) abreEscolhas(t);
}

function abreEscolhas(t) {
  const abertas = t.sessao.escolhasAbertas;
  t.menu = {
    titulo: tr`O que ele decidiu sem te perguntar`, cor: COR.acento, rodape: tr`Enter ou número abre · Esc deixa como está`, i: 0, desde: Date.now(), fecha: true,
    itens: [...abertas.map((x) => ({ rotulo: `${x.sobre}: ${x.escolheu}`, detalhe: tr`ou ${x.outras.join(', ')} · ${escolhas.lugar(x)}`, valor: x })),
      ...(t.sessao.turnos.length ? [{ rotulo: tr`Procurar de novo`, detalhe: tr`outra leitura do último pedido que mudou arquivos`, valor: null }] : [])],
    escolhe: ({ valor }) => { t.menu = null; t.pede(); return valor ? abreEscolha(t, valor) : procuraEscolhas(t); },
  };
  t.pede();
}

/** Uma delas: outra opção, ou a que você escrever, vira um pedido seu. */
function abreEscolha(t, x) {
  const usa = (para) => {
    t.menu = null;
    t.editor.define('');
    return t.envia(escolhas.pedidoDaTroca(x, para), { escolha: { qual: x, para } });
  };
  t.poe('info', [`${x.sobre}: ${x.escolheu}`, x.onde.path ? `${escolhas.lugar(x)}  ${x.onde.texto}` : `"${x.onde.disse}"`, x.afeta && tr`Depende dela: ${x.afeta}`].filter(Boolean).join('\n'));
  t.menu = {
    titulo: tr`${x.sobre}: trocar ${x.escolheu} por`, cor: COR.acento, rodape: tr`Enter ou número troca · ou escreva outra · Esc volta à lista`, i: 0, desde: Date.now(), fecha: true,
    itens: [...x.outras.map((o) => ({ rotulo: o, valor: o })), { rotulo: tr`Deixar como está`, valor: null }],
    responde: usa,
    desistiu: () => { t.editor.define(''); abreEscolhas(t); },
    escolhe: ({ valor }) => (valor === null ? (t.menu = null, abreEscolhas(t)) : usa(valor)),
  };
  t.pede();
}

/** /verify: o que a resposta diz contra o que o harness anotou. */
export async function menuRelato(t, arg, escolhe, parado) {
  if (arg === 'on' || arg === 'off') {
    t.relato = arg === 'on';
    t.salva({ relato: t.relato });
    return t.poe('info', t.relato ? tr`Ligado: no fim de cada pedido que mudar ou rodar algo, outra leitura compara a resposta com o registro. Ela gasta cota e pode errar; nada volta ao agente sem você mandar.` : tr`Desligado: /verify sozinho compara quando você quiser.`);
  }
  if (arg) return t.poe('erro', tr`Use /verify, ou /verify on|off.`);
  if (!parado()) return undefined;
  const { sessao } = t;
  let r = sessao.relato;
  if (!r) {
    let seguiu = false;
    await t.trabalha(async (sinal) => {
      t.fase = tr`Comparando a resposta com o que foi feito`;
      r = await sessao.confereRelato({ ...t.paraLer, sinal });
      seguiu = true;
    });
    if (!seguiu || sessao !== t.sessao) return undefined;
  }
  if (!r) return t.poe('info', tr`Nenhum pedido desde que você abriu esta conversa fez algo que dê para comparar.`);
  const { itens, certas, tokens, inteira } = r;
  t.poe(itens.length ? 'aviso' : 'info', [
    itens.length ? tr`${itens.length} ponto(s) da resposta não batem com o registro, e ${certas} batem:` : certas ? tr`Nada na resposta contradiz o registro: ${certas} ponto(s) conferido(s).` : tr`A resposta não afirma nada que o registro possa confirmar ou negar.`,
    ...itens.map((x) => `- ${frase(x)}`),
    !inteira && tr`O registro não coube inteiro, então não aponto o que ficou sem registro.`,
    tr`Quem comparou foi outro modelo, e ele pode errar (${mil(tokens)} tokens).`].filter(Boolean).join('\n'));
  if (!itens.length || t.controle || t.menu || semPerguntas(t.permissao)) return undefined;
  return escolhe(tr`Pedir ao agente para resolver?`, [{ rotulo: tr`Não`, valor: false }, { rotulo: tr`Sim, mandar estes pontos`, valor: true }], 0, (sim) => { if (sim) return t.envia(pedidoDeCorrigir(itens)); });
}
