// /queue e /schedule na tela: os menus, a vez de cada um e o que se conta à pessoa. As regras estão em agente/agenda.mjs e agente/sistema.mjs.
import fs from 'node:fs';
import { Sessao } from '../agente/agente.mjs';
import { Agenda } from '../agente/agenda.mjs';
import { leQuando, mostraDuracao, mostraHora, mostraRegra, primeira } from '../agente/horario.mjs';
import { comPrazo } from '../agente/objetivo.mjs';
import { escreveOrcamento, mostraOrcamento } from '../agente/orcamento.mjs';
import * as sistema from '../agente/sistema.mjs';
import { cofre } from '../ferramentas/cofre.mjs';
import { limpa } from '../ferramentas/ferramentas.mjs';
import { local, porIdioma, tr } from '../idioma.mjs';
import { COMANDOS, canonico, palavra } from './comandos.mjs';
import { COR, encurta } from './texto.mjs';

const DIGITANDO = 30_000; // um agendado não começa com você no meio de uma frase, nem de uma revisão no /diff
const PORQUE = porIdioma(() => ({ voce: tr`você parou`, parado: tr`foi interrompido`, falhou: tr`falhou`, gasto: tr`chegou ao limite de gasto`, objetivo: tr`o objetivo não fechou e depende de você`, fechou: tr`o programa foi fechado`, limite: tr`chegou ao limite de repetições` }));
const uma = (t, max = 70) => encurta(limpa(t).replace(/\s+/g, ' ').trim(), max);

/** `[new] [/goal [prazo]] <pedido>` -> { texto, nova?, objetivo? }. Só as primeiras palavras contam; o resto é o pedido como foi escrito. */
export function lePedido(arg, uso) {
  let texto = arg.trim();
  let nova = false;
  if (primeira(texto)[0] === 'new') { nova = true; texto = primeira(texto)[1]; }
  const [p, resto] = primeira(texto);
  const comando = canonico(p);
  let objetivo;
  if (comando === '/goal') {
    const { ms, texto: oQue } = comPrazo(resto);
    [texto, objetivo] = [palavra(oQue) === 'continue' ? '' : oQue, ms ? { ms } : {}];
  } else if (COMANDOS().some(([c]) => c === comando)) throw new Error(tr`Aqui entram pedidos, skills e /goal. ${comando} você usa direto.`);
  if (!texto.trim()) throw new Error(uso);
  return { texto, ...(nova && { nova }), ...(objetivo && { objetivo }) };
}
const marcas = (x) => [x.objetivo && (x.objetivo.ms ? tr`objetivo, até ${mostraDuracao(x.objetivo.ms)}` : tr`objetivo`), x.nova && tr`conversa nova`].filter(Boolean).join(' · ');

export class AgendaNaTela {
  constructor(t) { Object.assign(this, { t, agenda: new Agenda(), sistema }); }

  #pedido(arg, uso) { const p = lePedido(arg, uso); return { ...p, texto: cofre.esconde(this.t.expande(p.texto)) }; }

  // ---------- a vez ----------

  /** Olha se há o que fazer agora. O relógio só existe enquanto há algo esperando. */
  pulsa(agora = Date.now()) {
    const { t, agenda } = this;
    if (!agenda.temAlgo) { clearInterval(this.relogio); this.relogio = null; return undefined; }
    if (!this.relogio) { this.relogio = setInterval(() => this.pulsa(), 1000); this.relogio.unref(); }
    if (t.controle || t.enviando || t.menu || t.saindo || t.fila.length || t.colando.size) return undefined;
    const vez = agenda.proximo(agora, agora - (t.ultimaTecla ?? 0) < DIGITANDO && Boolean(t.editor.texto || t.visor));
    return vez ? this.#roda(vez, agora) : undefined;
  }

  async #roda(vez, agora) {
    const { t, agenda } = this;
    const { x, agendado, atraso } = vez;
    agenda.comeca(vez);
    try {
      if (x.nova && t.sessao.historico.length) t.troca(new Sessao({ extras: t.extras, pastas: t.pastas }), 'clear');
      const faltam = agenda.esperando.length;
      const dito = agendado ? [tr`Agendado ${mostraRegra(x)}`, x.limite && tr`${x.feitas} de ${x.limite} vezes`, atraso > 120_000 && tr`atrasado ${mostraDuracao(atraso)}: era para ${mostraHora(agora - atraso)}, e roda uma vez só`]
        : [tr`Da fila`, faltam ? (faltam === 1 ? tr`falta mais 1 depois deste` : tr`faltam mais ${faltam} depois deste`) : tr`é o último`];
      t.poe('info', [...dito, marcas(x)].filter(Boolean).join(' · '));
      if (x.objetivo && t.planejando) t.alternaPlano(false);
      await t.envia(x.texto, { daAgenda: vez, ...(x.objetivo && { objetivo: { texto: x.texto, ms: x.objetivo.ms } }) });
    } catch (e) {
      t.enviando = false;
      t.poe('erro', e.message);
      if (x.estado === 'rodando') this.terminou(vez, 'falhou');
    }
  }

  /** Todo pedido que acaba passa por aqui, da agenda ou não (`vez` vazio). */
  terminou(vez, fim) {
    const { t, agenda } = this;
    // Fora desta volta: o pedido que acabou ainda está fechando as contas dele.
    setTimeout(() => this.pulsa(), 0).unref();
    if (vez) agenda.termina(vez, fim);
    // Você interrompeu um pedido seu: começar o próximo da fila na sua cara não é o que o Esc quis dizer.
    else if (fim !== 'feito' && agenda.itens.length && !agenda.parada) agenda.para(fim);
    else return;
    const n = agenda.itens.length;
    if (vez?.agendado) {
      const { x } = vez;
      if (x.estado) t.poe('aviso', tr`O agendado "${uma(x.texto)}" parou: ${PORQUE()[x.estado]}. /schedule renova ou apaga.`);
      else if (x.limite) t.avisa(tr`Próxima vez: ${mostraHora(x.quando)}`);
    } else if (agenda.parada) t.poe('aviso', tr`A fila parou: ${PORQUE()[agenda.parada]}. ${n === 1 ? tr`1 pedido esperando` : tr`${n} pedidos esperando`}. /queue segue, refaz ou pula.`);
    else if (!n) { t.poe('info', agenda.feitos === 1 ? tr`Fila concluída: 1 pedido.` : tr`Fila concluída: ${agenda.feitos} pedidos.`); agenda.feitos = 0; }
  }

  /** Uma pergunta aberta segura tudo o que vem depois: diz uma vez por pedido. */
  esperaVoce(vez) {
    if (!vez || vez.disse) return;
    vez.disse = true;
    if (vez.agendado || this.agenda.esperando.length) this.t.poe('aviso', vez.agendado ? tr`O agendado espera a sua resposta.` : tr`A fila espera a sua resposta para seguir.`);
  }

  // ---------- ao abrir ----------

  /** O que ficou da última vez. Nada anda antes de você dizer. `ocupado`: já há um pedido a caminho, então só avisa. */
  abre(ocupado) {
    const { t, agenda } = this;
    for (const x of this.sistema.novidades()) t.poe(x.ultima.ok ? 'info' : 'aviso', x.ultima.ok ? tr`A tarefa do sistema "${uma(x.texto)}" rodou ${mostraHora(x.ultima.quando)}. /schedule --os mostra o resultado.` : tr`A tarefa do sistema "${uma(x.texto)}" falhou ${mostraHora(x.ultima.quando)}. /schedule --os mostra o que houve.`);
    if (!agenda.recupera()) return;
    const [f, a] = [agenda.itens.length, agenda.agendados.length];
    const quais = [f && (f === 1 ? tr`1 pedido na fila` : tr`${f} pedidos na fila`), a && (a === 1 ? tr`1 agendado` : tr`${a} agendados`)].filter(Boolean).join(' · ');
    t.poe('aviso', tr`Ficou da última vez: ${quais}. Está parado até você mandar seguir, em ${[f && '/queue', a && '/schedule'].filter(Boolean).join(' · ')}.`);
    if (ocupado) return;
    t.menu = {
      titulo: tr`Seguir com o que ficou? ${quais}`, cor: COR.acento, rodape: tr`Enter escolhe · ou escreva outro pedido · Esc fecha`, dica: tr`Escolha acima, ou escreva outro pedido`, i: 0, desde: Date.now(), fecha: true,
      itens: [
        { rotulo: tr`Deixar parado`, detalhe: tr`fica guardado`, valor: () => {} },
        { rotulo: tr`Seguir agora`, detalhe: [...agenda.itens, ...agenda.agendados].slice(0, 3).map((x) => uma(x.texto, 40)).join(' · '), valor: () => { agenda.segue(); for (const x of agenda.agendados) if (x.estado === 'fechou') agenda.renova(x.id); return this.pulsa(); } },
        { rotulo: tr`Apagar tudo isso`, valor: () => { agenda.esvazia(); for (const x of [...agenda.agendados]) agenda.desmarca(x.id); } },
      ],
      escolhe: (item) => { t.menu = null; t.pede(); return item.valor(); },
      responde: (texto) => { t.menu = null; t.editor.define(texto); t.evento({ tecla: 'enter' }); }, // o que você digitou é o seu pedido, e não uma resposta
    };
  }

  // ---------- /queue ----------

  fila(arg, escolhe) {
    const { t, agenda } = this;
    const so = palavra(arg.trim());
    if (so === 'pause') { if (agenda.itens.length) agenda.para(); return t.poe('info', agenda.itens.length ? tr`Fila parada. O que já está rodando termina. /queue continue segue.` : tr`A fila está vazia.`); }
    if (so === 'continue') return this.#segue(false);
    if (so === 'clear') { agenda.esvazia(); return t.poe('info', tr`Fila esvaziada.`); }
    if (so) {
      const x = agenda.poe(this.#pedido(arg, tr`Escreva o pedido: /queue corrigir os testes. Com "new" antes dele, roda numa conversa nova.`));
      t.avisa(agenda.parada ? tr`Na fila, que está parada: /queue segue` : [tr`Na fila: ${agenda.esperando.length}`, marcas(x)].filter(Boolean).join(' · '));
      return this.pulsa();
    }
    const espera = agenda.esperando;
    if (!espera.length) return t.poe('info', tr`A fila está vazia. /queue <pedido> acrescenta: cada um é um pedido inteiro, um depois do outro. /queue new <pedido> usa uma conversa nova, e /queue /goal 2h <pedido> confere antes de passar ao próximo. O que você escreve sem /queue continua indo como recado no meio do trabalho.`);
    const refaz = espera[0].estado;
    return escolhe(agenda.parada ? tr`Fila parada: ${PORQUE()[agenda.parada]}` : tr`Fila`, [
      ...(agenda.parada ? [{ rotulo: refaz ? tr`Refazer o que parou e seguir` : tr`Seguir`, valor: () => this.#segue(false) }] : [{ rotulo: tr`Parar depois deste`, valor: () => this.fila('pause') }]),
      ...(agenda.parada && refaz ? [{ rotulo: tr`Pular o que parou e seguir`, valor: () => this.#segue(true) }] : []),
      ...espera.map((x, i) => ({ rotulo: `${i + 1}. ${uma(x.texto, 44)}`, detalhe: [x.estado && PORQUE()[x.estado], marcas(x)].filter(Boolean).join(' · '), valor: () => this.#item(x, i, escolhe) })),
      { rotulo: tr`Esvaziar a fila`, valor: () => this.fila('clear') },
    ], 0, (f) => f());
  }

  #segue(pula) {
    if (!this.agenda.itens.length) return this.t.poe('info', tr`A fila está vazia.`);
    this.agenda.segue(pula);
    return this.pulsa();
  }

  #item(x, i, escolhe) {
    const { t, agenda } = this;
    const n = agenda.esperando.length;
    const volta = (d) => { agenda.move(x.id, d); return this.fila('', escolhe); };
    return escolhe(uma(x.texto, 60), [
      ...(i > 0 ? [{ rotulo: tr`Fazer antes de todos`, valor: () => volta(-Infinity) }, { rotulo: tr`Subir`, valor: () => volta(-1) }] : []),
      ...(i < n - 1 ? [{ rotulo: tr`Descer`, valor: () => volta(1) }] : []),
      { rotulo: tr`Corrigir`, detalhe: tr`sai da fila e volta para a caixa`, valor: () => { agenda.tira(x.id); t.editor.define(`/queue ${this.#escrito(x)}`); } },
      { rotulo: tr`Tirar da fila`, valor: () => { agenda.tira(x.id); if (agenda.esperando.length) return this.fila('', escolhe); } },
    ], 0, (f) => f());
  }

  #escrito(x) { return [x.nova && 'new', x.objetivo && `/goal${x.objetivo.ms ? ` ${x.objetivo.ms / 60_000}min` : ''}`, x.texto].filter(Boolean).join(' '); }

  // ---------- /schedule ----------

  agendar(arg, escolhe) {
    const { t, agenda } = this;
    const [p, resto] = primeira(arg);
    if (p === '--os') return this.#sistema(resto, escolhe);
    if (p) {
      const quando = leQuando(arg);
      const x = agenda.marca(quando, this.#pedido(quando.resto, tr`Faltou o pedido, depois do horário: /schedule 18:30 rodar os testes.`));
      t.poe('info', [tr`Agendado: ${mostraRegra(x)}`, x.tipo === 'cada' && tr`primeira vez ${mostraHora(x.quando)}`, x.limite && tr`para depois de ${x.limite} vezes, e /schedule renova`, marcas(x), t.orcamento ? tr`até ${mostraOrcamento(t.orcamento)} por vez` : x.limite && tr`sem limite de gasto (/budget)`].filter(Boolean).join(' · ')
        + tr`\nVale com o NewCodex aberto nesta pasta e o computador ligado; se eu estiver ocupado na hora, espera. /schedule --os roda com ele fechado.`);
      return this.pulsa();
    }
    if (!agenda.agendados.length) return t.poe('info', tr`Nada agendado. /schedule in 30m <pedido>, /schedule 18:30 <pedido>, /schedule every 1h <pedido> ou /schedule every day 9:00 <pedido>. "new" antes do pedido usa uma conversa nova. /schedule --os 18:30 <pedido> registra no sistema, para rodar com o NewCodex fechado.`);
    return escolhe(tr`Agendados`, agenda.agendados.map((x) => ({
      rotulo: uma(x.texto, 44), valor: x,
      detalhe: [mostraRegra(x), x.estado === 'rodando' ? tr`rodando agora` : x.estado ? tr`parado: ${PORQUE()[x.estado]}` : x.tipo === 'cada' && tr`próxima ${mostraHora(x.quando)}`, x.limite && tr`${x.feitas} de ${x.limite} vezes`, marcas(x)].filter(Boolean).join(' · '),
    })), 0, (x) => escolhe(uma(x.texto, 60), [
      ...(x.estado && x.estado !== 'rodando' ? [{ rotulo: x.limite ? tr`Renovar` : tr`Valer de novo`, detalhe: x.quando <= Date.now() ? tr`a hora já passou: roda agora` : '', valor: () => { agenda.renova(x.id); return this.pulsa(); } }] : []),
      ...(x.limite && !x.estado ? [{ rotulo: tr`Renovar`, detalhe: tr`conta as vezes de novo a partir de agora`, valor: () => agenda.renova(x.id) }] : []),
      { rotulo: tr`Apagar`, valor: () => { agenda.desmarca(x.id); t.avisa(tr`Apagado`); } },
    ], 0, (f) => f()));
  }

  // ---------- /schedule --os ----------

  #sistema(arg, escolhe) {
    const { t, sistema: s } = this;
    if (!arg.trim()) return this.#tarefas(escolhe);
    const quando = leQuando(arg);
    const pedido = this.#pedido(quando.resto, tr`Faltou o pedido, depois do horário: /schedule --os 18:30 rodar os testes.`);
    const orcamento = escreveOrcamento(t.orcamento);
    s.nova(quando, pedido, { auto: false, orcamento }); // o que não dá para repetir aqui reclama antes da pergunta
    return escolhe(tr`Sem você por perto, o que esta tarefa pode fazer?`, [
      { rotulo: tr`Só ler e responder`, detalhe: tr`o que pediria a sua aprovação é negado`, valor: false },
      { rotulo: tr`Editar e rodar comandos sem perguntar`, detalhe: tr`como o /auto; ação destrutiva ou fora do projeto é negada`, valor: true },
    ], 0, (auto) => {
      const tarefa = s.nova(quando, pedido, { auto, orcamento, pastas: t.sessao.pastas });
      t.poe('texto', s.descreve(tarefa, t.orcamento && mostraOrcamento(t.orcamento)));
      escolhe(tr`Registrar no sistema exatamente o que está acima?`, [{ rotulo: tr`Não`, valor: false }, { rotulo: tr`Sim, registrar`, valor: true }], 0, async (sim) => {
        if (!sim) return t.avisa(tr`Nada foi registrado`);
        await s.registra(tarefa);
        return t.poe('info', tr`Registrado: ${mostraRegra(tarefa)}. /schedule --os mostra o resultado e tira do sistema.`);
      });
    });
  }

  #tarefas(escolhe) {
    const { t, sistema: s } = this;
    const lista = s.lista();
    if (!lista.length) return t.poe('info', tr`Nenhuma tarefa no sistema. /schedule --os 18:30 <pedido> registra uma, depois de mostrar tudo o que vai ser registrado e perguntar.`);
    return escolhe(tr`Tarefas do sistema`, lista.map((x) => ({
      rotulo: uma(x.texto, 44), valor: x,
      detalhe: [x.acabou ? tr`acabou` : mostraRegra(x), x.limite > 1 && tr`${x.feitas} de ${x.limite} vezes`, x.ultima && (x.ultima.ok ? tr`rodou ${mostraHora(x.ultima.quando)}` : tr`falhou ${mostraHora(x.ultima.quando)}`), limpa(x.pasta)].filter(Boolean).join(' · '),
    })), 0, (x) => escolhe(uma(x.texto, 60), [
      ...(x.ultima ? [{ rotulo: tr`Ver o último resultado`, detalhe: limpa(x.ultima.arquivo), valor: () => {
        let saida;
        try { saida = fs.readFileSync(x.ultima.arquivo, 'utf8'); } catch (e) { throw new Error(tr`Não consegui ler ${x.ultima.arquivo}: ${e.message}`); }
        s.vista(x);
        t.poe('texto', `\`${x.ultima.arquivo}\`\n\n${saida.length > 20_000 ? `…\n${saida.slice(-20_000)}` : saida}`);
      } }] : []),
      ...(x.limite > 1 ? [{ rotulo: tr`Renovar`, detalhe: tr`conta as vezes de novo a partir de agora`, valor: async () => { await s.renova(x); t.avisa(tr`Renovado`); } }] : []),
      { rotulo: tr`Tirar do sistema`, detalhe: tr`as saídas ficam em ${limpa(x.saidas)}`, valor: async () => { await s.desregistra(x); t.poe('info', tr`Tirado do sistema: ${uma(x.texto)}`); } },
    ], 0, (f) => f()));
  }

  // ---------- desenho ----------

  /** Na borda da caixa de texto: quantos esperam, ou que está parado. */
  rotulo() {
    const { agenda } = this;
    const n = agenda.esperando.length;
    const a = agenda.agendados.filter((x) => !x.estado).sort((x, y) => x.quando - y.quando)[0];
    return [n && (agenda.parada ? tr`fila parada: ${n}` : tr`fila: ${n}`), a && tr`agendado ${a.quando - Date.now() < 864e5 ? new Date(a.quando).toLocaleTimeString(local(), { hour: '2-digit', minute: '2-digit' }) : mostraHora(a.quando)}`].filter(Boolean);
  }

  /** Para a aba Tarefas: [{ titulo, comando, itens: [[sinal, texto, detalhe]] }] */
  secoes() {
    const { agenda } = this;
    return [
      agenda.itens.length && { titulo: agenda.parada ? tr`Fila parada: ${PORQUE()[agenda.parada]}` : tr`Fila`, comando: '/queue', itens: agenda.itens.map((x) => [x.estado === 'rodando' ? '▸' : x.estado ? '■' : '·', uma(x.texto, 400), marcas(x)]) },
      agenda.agendados.length && { titulo: tr`Agendados`, comando: '/schedule', itens: agenda.agendados.map((x) => [x.estado === 'rodando' ? '▸' : x.estado ? '■' : '·', uma(x.texto, 400), [mostraRegra(x), marcas(x)].filter(Boolean).join(' · ')]) },
    ].filter(Boolean);
  }
}
