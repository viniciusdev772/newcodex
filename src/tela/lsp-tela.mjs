// /lsp: o que há para cada linguagem do projeto. Só mostra e para: quem liga é a primeira pergunta do agente, com a permissão da pessoa.
// `t` é a tela: a da CLI (tui.mjs), ou a do app Android (android/comandos.mjs), que roda esta mesma função.
import { limpa } from '../ferramentas/ferramentas.mjs';
import { tr } from '../idioma.mjs';

export async function menuLsp(t, arg, escolhe) {
  const { lsp } = t.sessao;
  const { config } = lsp;
  const guarda = (campos) => { Object.assign(config, campos); t.extras.lsp = config; t.salva({ lsp: config }); };
  const [acao, ...resto] = arg.split(/\s+/).filter(Boolean);
  if (acao === 'on' || acao === 'off') {
    guarda({ enabled: acao === 'on' });
    if (acao === 'off') await lsp.religa();
    return t.poe('info', tr`Servidores de linguagem ${acao === 'on' ? tr`ligados` : tr`desligados`}. Vale a partir da próxima conversa.`);
  }
  if (acao === 'errors') {
    if (!['on', 'off'].includes(resto[0])) return t.poe('info', tr`/lsp errors on ou off: contar ao agente os erros que uma edição dele criou, quando o servidor de linguagem já está ligado. Agora: ${lsp.avisaErros ? 'on' : 'off'}.`);
    guarda({ errors: resto[0] === 'on' });
    return t.poe('info', lsp.avisaErros ? tr`O agente recebe os erros novos depois de editar.` : tr`O agente não recebe mais os erros depois de editar; ele ainda pode perguntar.`);
  }
  if (acao === 'restart') { await lsp.religa(); return t.poe('info', tr`Servidores de linguagem parados. Cada um liga de novo quando o agente precisar.`); }
  if (acao === 'add') {
    const de = resto.findIndex((p) => !p.startsWith('.'));
    if (de < 1) return t.poe('erro', tr`Uso: /lsp add .zig zls. Primeiro as extensões, depois o comando que liga o servidor.`);
    const extensions = resto.slice(0, de);
    guarda({ servers: { ...config.servers, [extensions[0].slice(1).toLowerCase()]: { extensions, command: resto.slice(de) } } });
    return t.poe('info', tr`Guardado: ${extensions.join(' ')} com ${resto.slice(de).join(' ')}. Vale a partir da próxima conversa.`);
  }
  if (acao) return t.poe('erro', tr`Não conheço "/lsp ${arg}". Use /lsp, ou /lsp errors off, restart, add, on e off.`);
  if (config.enabled === false) return t.poe('info', tr`Os servidores de linguagem estão desligados. /lsp on volta com eles.`);
  const estado = { rodando: tr`ligado`, ligando: tr`ligando`, pronto: tr`instalado; liga quando o agente precisar`, falta: tr`não instalado`, caiu: tr`parou`, desligado: tr`desligado` };
  const linhas = lsp.lista();
  for (const d of lsp.defeitos) t.poe('aviso', d);
  if (!linhas.length) return t.poe('info', tr`Nenhum arquivo de uma linguagem conhecida por aqui. /lsp add .zig zls acrescenta uma.`);
  return escolhe(tr`Servidores de linguagem`, linhas.map((l) => ({ rotulo: l.nome, detalhe: [estado[l.estado], l.memoria && `${Math.round(l.memoria)} MB`, l.estado === 'caiu' && l.motivo, l.estado === 'falta' ? l.instala && tr`para instalar: ${l.instala}` : l.comando].filter(Boolean).map(limpa).join(' · '), valor: l })), 0, (l) => {
    const usa = (sim) => { const { enabled: _, ...c } = config.servers?.[l.id] ?? {}; guarda({ servers: { ...config.servers, [l.id]: sim ? (c.command ? c : undefined) : { ...c, enabled: false } } }); };
    if (l.estado === 'falta') return t.poe('info', l.instala ? tr`${l.nome}: nada instalado. Para instalar: ${l.instala}. Eu não instalo nada sozinho.` : tr`${l.nome}: não achei o programa.`);
    return escolhe(l.nome, [
      ...(['rodando', 'ligando'].includes(l.estado) ? [{ rotulo: tr`Parar`, detalhe: tr`liga de novo quando o agente precisar`, valor: () => lsp.religa(l.chave) }] : []),
      ...(l.estado === 'caiu' ? [{ rotulo: tr`Deixar ligar de novo`, valor: () => lsp.religa(l.chave) }] : []),
      ...(l.estado === 'desligado' ? [{ rotulo: tr`Voltar a usar`, detalhe: tr`fica guardado`, valor: () => usa(true) }] : [{ rotulo: tr`Não usar`, detalhe: tr`fica guardado`, valor: async () => { usa(false); await lsp.religa(l.chave); } }]),
      { rotulo: tr`Fechar`, valor: () => {} },
    ], 0, (f) => f());
  });
}
