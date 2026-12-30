// /account: as contas da pessoa na tela. As regras ficam em provedores/contas.mjs.
import { limpa } from '../ferramentas/ferramentas.mjs';
import { tr } from '../idioma.mjs';
import { Sessao } from '../agente/agente.mjs';
import { PRINCIPAL, contaEmUso, usaConta } from '../provedores/auth.mjs';
import { acha, apaga, contas, entra, fazPadrao, ligaPasta, qual, renomeia } from '../provedores/contas.mjs';
import { CHAVES, modelosDaAnthropic } from '../provedores/anthropic.mjs';
import * as openrouter from '../provedores/openrouter.mjs';
import { modelos } from '../provedores/rede.mjs';

const detalhe = (c) => [c.email && limpa(c.email), !c.conectada && !c.openrouter && !c.anthropic && tr`desconectada`, c.openrouter && tr`com OpenRouter`, c.anthropic && tr`com Anthropic`, c.id === contaEmUso().id && tr`em uso`, c.padrao && tr`padrão`, ...c.pastas].filter(Boolean).join(' · ');

export class ContasNaTela {
  /** `t` é a Tui; `lista` busca os modelos de uma conta, trocável nos testes. */
  constructor(t, { lista = async (c, conectada) => (await Promise.all([conectada ? modelos(c) : [], modelosDaAnthropic(c), openrouter.modelosDeLa(c)])).flat() } = {}) { Object.assign(this, { t, lista }); }

  /**
   * Passa a usar a conta. O raciocínio cifrado, o resumo da compactação e o cache só abrem na conta em que nasceram, e o que foi dito numa
   * não deve ir para a outra: por isso começa uma conversa nova, ou abre `retoma`, que já era dela. Se a conta não responder, nada muda.
   */
  async usa(x, { retoma } = {}) {
    const { t } = this;
    if (!x.conectada && !x.openrouter && !x.anthropic) throw new Error(tr`A conta "${x.nome}" está desconectada. Entre com /account add ${x.nome}`);
    await t.trabalha(async (sinal) => {
      t.fase = tr`Trocando para a conta ${x.nome}`;
      const nova = qual({ pedida: x.nome });
      const lista = await this.lista(nova, x.conectada);
      if (!lista.length) throw new Error(tr`Nenhum modelo disponível para esta conta.`);
      sinal.throwIfAborted();
      const tinha = t.sessao.historico.length > 0;
      usaConta(nova);
      const daqui = (m) => m && lista.find((y) => y.slug === m.slug);
      const antes = t.modelo;
      const base = daqui(t.base) ?? lista[0];
      const modelo = daqui(t.modelo) ?? base;
      const planejar = daqui(t.planejar?.modelo);
      Object.assign(t, { lista, base, modelo, planejar: planejar && { ...t.planejar, modelo: planejar }, ...(modelo.slug !== antes.slug && { esforco: undefined }) });
      if (retoma) t.retoma(retoma);
      else t.troca(new Sessao({ extras: t.extras, pastas: t.pastas }), 'clear');
      t.poe('info', [tr`Agora com a conta ${x.nome}${x.email ? ` (${limpa(x.email)})` : ''}, só nesta janela.`,
        !retoma && tinha && tr`Comecei uma conversa nova: a de antes é da outra conta, e /resume volta para ela.`,
        t.modelo.slug !== antes.slug && tr`Modelo: ${t.modelo.slug}`].filter(Boolean).join('\n'));
    });
  }

  /** Uma conversa escolhida no /resume. De outra conta, abre com ela. */
  async retoma({ id, conta }) {
    if (conta === contaEmUso().id) return this.t.retoma(id);
    const x = contas().find((c) => c.id === conta);
    if (!x) throw new Error(tr`Esta conversa é de uma conta que não está mais aqui, e o raciocínio cifrado dela só abre lá.`);
    return this.usa(x, { retoma: id });
  }

  /** O nome da conta de uma conversa, para a lista do /resume. Vazio quando é a em uso. */
  de(conta = PRINCIPAL) {
    if (conta === contaEmUso().id) return '';
    return tr`conta ${contas().find((c) => c.id === conta)?.nome ?? '?'}`;
  }

  async acrescenta(nome) {
    const { t } = this;
    await t.trabalha(async (sinal) => {
      t.fase = tr`Esperando você autorizar no navegador`;
      const antes = contas();
      const { email, nova, repetida } = await entra(nome, { sinal, avisa: (texto) => t.poe('info', texto) });
      if (repetida) t.poe('aviso', tr`É o mesmo e-mail da conta "${repetida}". Se queria outra, saia do ChatGPT no navegador, apague esta com /account remove ${nome} e acrescente de novo.`);
      const daUnica = nova && antes.length === 1 && antes[0].nome === PRINCIPAL && antes[0].email;
      t.poe('info', [tr`Conta "${nome}" conectada como ${limpa(email)}.`, tr`/account use ${nome} troca nesta janela; /account use ${nome} here faz esta pasta abrir sempre com ela.`,
        daUnica && tr`A de antes se chama "main". Para dar outro nome: /account rename main personal`].filter(Boolean).join('\n'));
    });
  }

  async apaga(nome) {
    const r = await apaga(nome);
    this.t.poe(r.revogado ? 'info' : 'aviso', [tr`Conta "${nome}" apagada deste computador.`,
      !r.revogado && tr`A OpenAI não confirmou a revogação. Desconecte o app nas configurações do ChatGPT.`,
      r.tinhaChave && tr`A chave do OpenRouter dela também saiu daqui; para revogar de vez, apague-a em https://openrouter.ai/keys`,
      r.tinhaClaude && tr`A chave da Anthropic dela também saiu daqui; para revogar de vez, apague-a em ${CHAVES}`,
      r.pastas.length && tr`Estas pastas voltam a abrir com a conta padrão: ${r.pastas.join(', ')}`].filter(Boolean).join('\n'));
  }

  confirmaApagar(nome, escolhe) {
    const x = acha(nome);
    escolhe(tr`Apagar a conta "${x.nome}" deste computador?`, [{ rotulo: tr`Não`, valor: false }, { rotulo: tr`Sim, apagar`, detalhe: tr`sai dela e apaga o login; as conversas ficam no disco, mas não abrem mais`, valor: true }], 0, (sim) => (sim ? this.apaga(x.nome) : undefined));
  }

  async daPasta(nome, parado) {
    const { pasta } = await ligaPasta(nome);
    this.t.poe('info', tr`${pasta} e o que está dentro dela abrem sempre com a conta ${acha(nome).nome}. /account here off desfaz.`);
    const x = acha(nome);
    if (x.id !== contaEmUso().id && parado()) return this.usa(x);
  }

  async comando(arg, escolhe, parado) {
    const { t } = this;
    const [verbo = '', a, b, sobra] = arg.split(/\s+/).filter(Boolean);
    const uso = () => { throw new Error(tr`Use /account, /account use work, /account use work here, /account use work default, /account here off, /account add work, /account rename work empresa ou /account remove work.`); };
    if (sobra) return uso();
    if (!verbo) return this.menu(escolhe, parado);
    if (verbo === 'list' && !a) return t.poe('texto', contas().map((c) => `- **${c.nome}** ${detalhe(c)}`).join('\n'));
    if (verbo === 'use' && a) {
      if (b === 'here') return this.daPasta(a, parado);
      if (b === 'default') { await fazPadrao(a); return t.poe('info', tr`A conta ${acha(a).nome} é a padrão: vale ao abrir em qualquer pasta que não tenha a sua.`); }
      if (b) return uso();
      const x = acha(a);
      if (x.id === contaEmUso().id) return t.poe('info', tr`Você já está na conta ${x.nome}.`);
      return parado() && this.usa(x);
    }
    if (verbo === 'here' && a === 'off' && !b) {
      const { havia, pasta } = await ligaPasta();
      return t.poe('info', havia ? tr`${pasta} não tem mais uma conta só dela.` : tr`${pasta} não tinha uma conta só dela.`);
    }
    if (verbo === 'add' && a && !b) return parado() && this.acrescenta(a);
    if (verbo === 'rename' && b) { await renomeia(a, b); return t.poe('info', tr`A conta "${a}" agora se chama "${b}".`); }
    if (verbo === 'remove' && a && !b) return this.confirmaApagar(a, escolhe);
    return uso();
  }

  menu(escolhe, parado) {
    const { t } = this;
    const lista = contas();
    const daConta = (c) => escolhe(c.nome, [
      ...(c.id !== contaEmUso().id && (c.conectada || c.openrouter || c.anthropic) ? [{ rotulo: tr`Usar nesta janela`, detalhe: tr`começa uma conversa nova`, valor: () => this.comando(`use ${c.nome}`, escolhe, parado) }] : []),
      { rotulo: tr`Usar sempre nesta pasta`, valor: () => this.daPasta(c.nome, parado) },
      ...(c.padrao ? [] : [{ rotulo: tr`Fazer a padrão`, detalhe: tr`para as pastas sem uma conta só delas`, valor: () => this.comando(`use ${c.nome} default`, escolhe, parado) }]),
      ...(c.conectada ? [] : [{ rotulo: tr`Entrar`, valor: () => this.comando(`add ${c.nome}`, escolhe, parado) }]),
      { rotulo: tr`Trocar o nome`, valor: () => t.editor.define(`/account rename ${c.nome} `) },
      ...(c.id === contaEmUso().id ? [] : [{ rotulo: tr`Apagar`, detalhe: tr`deste computador`, valor: () => this.confirmaApagar(c.nome, escolhe) }]),
    ], 0, (f) => f());
    escolhe(tr`Suas contas`, [...lista.map((c) => ({ rotulo: c.nome, detalhe: detalhe(c), valor: () => daConta(c) })),
      { rotulo: tr`Acrescentar uma conta`, detalhe: tr`outra que seja sua, como a do trabalho; escreva um nome para ela`, valor: () => t.editor.define('/account add ') },
    ], lista.findIndex((c) => c.id === contaEmUso().id), (f) => f());
  }
}
