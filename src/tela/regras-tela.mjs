// /rules na tela: escrever uma regra, ver a trava que ela vira, ligar, desligar, apagar e voltar arquivos. O que uma trava é e faz está em agente/travas.mjs.
import { leve } from '../agente/escolha.mjs';
import * as travas from '../agente/travas.mjs';
import { limpa } from '../ferramentas/ferramentas.mjs';
import { local, tr } from '../idioma.mjs';
import { COR, encurta } from './texto.mjs';

const uma = (t, max = 70) => encurta(limpa(t).replace(/\s+/g, ' ').trim(), max);
/** As que valem aqui: as deste projeto e as de todos. */
const daqui = () => { const raiz = travas.raizDoProjeto(); return travas.guardadas().filter((r) => travas.valeEm(r, raiz)); };
const estado = (r) => [r.on ? '' : tr`desligada`, r.scope === 'all' ? tr`todos os projetos` : '', r.effect === 'ask' ? tr`pergunta antes` : '', r.held ? tr`segurou ${r.held} vez(es)` : tr`ainda não segurou nada`].filter(Boolean).join(' · ');

export async function comandoRegras(t, arg, escolhe, parado) {
  arg = arg.trim();
  const [, acao, resto] = arg.match(/^(\S*)\s*([\s\S]*)$/);
  const mudou = () => t.sessao.travas.recarrega();
  if (!arg) return menu(t, escolhe, mudou);
  if (arg === 'restore') return volta(t);
  if (['on', 'off', 'remove'].includes(acao) && /^\d+$/.test(resto)) {
    const r = daqui()[Number(resto) - 1];
    if (!r) return t.poe('erro', tr`Não há regra ${resto}. /rules mostra a lista.`);
    if (acao === 'remove') travas.apaga(r.id); else travas.liga(r.id, acao === 'on');
    mudou();
    return t.poe('info', `${{ on: tr`Regra ligada`, off: tr`Regra desligada`, remove: tr`Regra apagada` }[acao]}: ${uma(r.text, 200)}`);
  }
  const digitada = acao === 'add' ? travas.leDigitada(resto) : null;
  if (digitada) {
    const { effect, locks, todos } = digitada;
    travas.guarda({ text: resto.replace(/^(?:--(?:ask|all)\s+)+/, ''), scope: todos ? 'all' : travas.raizDoProjeto(), effect, locks });
    mudou();
    return t.poe('info', [tr`Regra ligada${todos ? tr` em todos os projetos` : tr` neste projeto`}${effect === 'ask' ? tr`, perguntando antes` : ''}. /rules desliga ou apaga.`, ...locks.map((x) => explica(t, x))].join('\n'));
  }
  if (!parado()) return undefined;
  const regra = t.expande(acao === 'add' && resto ? resto : arg);
  let p;
  await t.trabalha(async (sinal) => {
    t.fase = tr`Vendo que trava faz valer a sua regra`;
    try { p = await t.sessao.propoeRegra(regra, leve(t.modelo, t.lista), { sinal, servidores: servidores(t) }); } catch (e) { sinal.throwIfAborted(); throw new Error(tr`Não consegui a proposta: ${e.message}. Nada foi ligado. Dá para escrever a trava direto: /rules add edit migrations/, /rules add command git push`); }
  });
  if (!p || t.controle) return undefined;
  return p.locks.length ? propoe(t, regra, p, escolhe, mudou) : semTrava(t, regra, p, escolhe);
}

const servidores = (t) => (t.ligados?.esquema ?? []).map((e) => e.name).filter((n) => n.startsWith('mcp_')).map((n) => n.slice(4));
const explica = (t, trava) => limpa(travas.explica(trava, { servidores: servidores(t) }));

function propoe(t, regra, { locks, effect, fora }, escolhe, mudou) {
  t.poe('texto', [tr`**A sua regra:** ${uma(regra, 400)}`, tr`**A trava que a faz valer:**`, locks.map((x) => explica(t, x)).join('\n'), fora && tr`**Fica de fora, segundo o modelo:** ${uma(fora, 500)}`,
    tr`Depois de ligada, quem a faz valer é o NewCodex, e não o modelo: em todo modo, também no automático, no /bypass, nos subagentes e no exec. Ela não é um sandbox.`,
    effect === 'ask' && tr`No /bypass nada pergunta: lá, uma regra que só pede confirmação deixa passar. Para segurar também lá, ela precisa barrar.`].filter(Boolean).join('\n\n'));
  const raiz = travas.raizDoProjeto();
  const pergunta = locks.some((x) => x.type !== 'check');
  const todas = [{ scope: raiz, effect: 'block', rotulo: pergunta ? tr`Ligar neste projeto, barrando` : tr`Ligar neste projeto` }, ...(pergunta ? [{ scope: raiz, effect: 'ask', rotulo: tr`Ligar neste projeto, perguntando a mim` }] : []),
    { scope: 'all', effect: 'block', rotulo: pergunta ? tr`Ligar em todos os projetos, barrando` : tr`Ligar em todos os projetos` }, ...(pergunta ? [{ scope: 'all', effect: 'ask', rotulo: tr`Ligar em todos os projetos, perguntando a mim` }] : [])];
  escolhe(tr`É isto que você quis dizer?`, [...todas.map((o) => ({ rotulo: o.rotulo, valor: o })), { rotulo: tr`Não ligar`, detalhe: tr`escreva a regra de outro jeito, ou a trava direto com /rules add`, valor: null }],
    todas.findIndex((o) => o.scope === raiz && o.effect === effect), (o) => {
      if (!o) return;
      travas.guarda({ text: regra, scope: o.scope, effect: o.effect, locks });
      mudou();
      t.poe('info', tr`Regra ligada. /rules mostra quantas vezes ela segurou algo, desliga e apaga.`);
    });
}

function semTrava(t, regra, { fora }, escolhe) {
  t.poe('info', [tr`Esta regra não vira trava: fazê-la valer dependeria de julgar o resultado, e uma trava só olha fatos (caminhos, comandos, ferramentas, código de saída).`, fora && tr`Segundo o modelo: ${uma(fora, 500)}`].filter(Boolean).join('\n'));
  escolhe(tr`Pôr nas instruções do projeto?`, [{ rotulo: tr`Sim`, detalhe: tr`o agente lê no começo de cada conversa; ninguém o obriga a seguir`, valor: true }, { rotulo: tr`Não`, valor: false }], 0, (sim) => {
    if (sim) t.poe('info', tr`Escrita no ${travas.poeNasInstrucoes(regra)}. Vale a partir da próxima conversa.`);
  });
}

function menu(t, escolhe, mudou) {
  const regras = daqui();
  const pendentes = t.sessao.travas.mudados.size;
  if (!regras.length && !pendentes) return t.poe('info', tr`Nenhuma regra. Escreva uma do seu jeito, como /rules não mexa em migrations/: um modelo propõe a trava, você confere o que ela pega, e daí em diante ela vale em todo modo. Sem modelo: /rules add edit migrations/, read, tool, command git push, check npm test ou packages.`);
  return escolhe(tr`Regras`, [
    ...(pendentes ? [{ rotulo: tr`Voltar os arquivos que um comando mudou`, detalhe: tr`${pendentes} arquivo(s) protegido(s)`, valor: () => volta(t) }] : []),
    ...regras.map((r, i) => ({ rotulo: `${i + 1}. ${uma(r.text)}`, detalhe: estado(r), valor: () => daRegra(t, r, escolhe, mudou) })),
  ], 0, (f) => f());
}

function daRegra(t, r, escolhe, mudou) {
  t.poe('info', [`${uma(r.text, 400)} · ${estado(r)}${r.last ? ` · ${tr`a última em ${new Date(r.last).toLocaleString(local())}`}` : ''}`, ...r.locks.map((x) => explica(t, x))].join('\n'));
  escolhe(uma(r.text), [
    { rotulo: tr`Está bom`, valor: () => {} },
    { rotulo: r.on ? tr`Desligar` : tr`Ligar`, detalhe: tr`fica guardado`, valor: () => { travas.liga(r.id, !r.on); mudou(); t.poe('info', r.on ? tr`Regra desligada` : tr`Regra ligada`); } },
    { rotulo: tr`Apagar`, valor: () => { travas.apaga(r.id); mudou(); t.poe('info', tr`Regra apagada`); } },
  ], 0, (f) => f());
}

function volta(t) {
  const { feitos, pulados } = t.sessao.travas.restaura();
  if (!feitos.length && !pulados.length) return t.poe('info', tr`Nenhum comando mudou o que as suas regras protegem.`);
  if (feitos.length) t.poe('info', tr`Voltaram como estavam: ${feitos.map(limpa).join(', ')}`);
  if (pulados.length) t.poe('aviso', tr`Não mexi nestes, porque mudaram de novo depois ou eram grandes demais para guardar: ${pulados.map(limpa).join(', ')}`);
  t.atualizaEdicoes();
  return undefined;
}

/** Depois do pedido: um comando mudou o que uma regra protege. A pessoa decide ali mesmo. */
export function ofereceVolta(t) {
  const turno = t.sessao.turnos.at(-1);
  const deles = [...t.sessao.travas?.mudados.values() ?? []].filter((m) => m.turno === turno);
  if (!deles.length || t.controle || t.menu || t.visor) return;
  t.menu = { titulo: tr`Um comando mudou ${deles.length} arquivo(s) que a sua regra "${uma(deles[0].regra.text, 40)}" protege. Voltar como estavam?`, cor: COR.aviso, rodape: tr`Enter escolhe · ${''}Esc fecha`, i: 0, fecha: true, desde: Date.now(),
    itens: [{ rotulo: tr`Sim, voltar`, valor: true }, { rotulo: tr`Deixar assim`, detalhe: tr`/rules restore volta depois`, valor: false }], escolhe: (x) => { t.menu = null; if (x.valor) volta(t); t.pede(); } };
  t.pede();
}
