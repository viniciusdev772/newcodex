// Um pedido inteiro num processo só dele, com a pasta atual numa cópia do projeto. O resto do NewCodex usa process.cwd(): num processo só, duas
// cópias não rodariam ao mesmo tempo. Fala com quem o abriu (tentativa.mjs) por mensagens, e não com a pessoa.
import { usaIdioma } from '../idioma.mjs';
import { usaConta } from '../provedores/auth.mjs';
import { cofre } from '../ferramentas/cofre.mjs';
import { descobre } from '../ferramentas/skills.mjs';
import { Hooks } from '../hooks/hooks.mjs';
import { comandoDe } from '../hooks/hooks-config.mjs';
import { Sessao } from './agente.mjs';
import { textoDe } from './compacta.mjs';

const controle = new AbortController();
const diz = (m) => new Promise((ok) => { if (process.connected) process.send(m, () => ok()); else ok(); });
process.on('SIGINT', () => {}); // no Windows o Ctrl+C chega a todos do terminal: quem decide é o pai
process.on('disconnect', () => { controle.abort(); setTimeout(() => process.exit(1), 5000).unref(); });

/** O que a pessoa precisa saber dos hooks dela: quais barraram algo e quais falharam, com o último motivo de cada um. */
function resumoDasCorridas(corridas) {
  const por = new Map();
  for (const { h, estado, motivo } of corridas) {
    if (estado === 'ok' || motivo === 'interrupted') continue;
    por.set(`${estado}\0${comandoDe(h)}`, { evento: h.evento, comando: comandoDe(h), motivo, barrou: estado === 'barrou' || h.falha === 'block' });
  }
  return [...por.values()];
}

async function roda({ id, pedido, fundo, isolada, nota, web, idioma, desativadas, orcamento, segredos, cofre: herdados, conta: dona, hooks, travas, ...opcoes }) {
  if (dona) usaConta(dona); // a de quem pediu: a cópia fica em outra pasta
  usaIdioma(idioma);
  cofre.herda(herdados);
  cofre.configura(segredos); // o que a pessoa decidiu em /secrets vale para os .env da cópia
  const { skills } = descobre({ desativadas }); // as suas valem; o que o agente aprendeu, a memória e o MCP ficam de fora
  // Os hooks vêm de quem abriu este processo: um arquivo de hooks da cópia, que o agente pode mudar, nunca é lido.
  const sessao = new Sessao({ id, extras: { skills, travas, ...(hooks?.length && { hooks: new Hooks({ lista: hooks }) }) }, isolada });
  sessao.web = web;
  sessao.fundo = fundo;
  let passos = 0;
  const conta = () => diz({ gasto: sessao.gasto, passos });
  const nega = async () => 'not allowed in this unattended run: destructive actions are blocked. Use a safer way or report it.';
  const ui = {
    mensagem() {}, texto() {}, raciocinio() {}, resultado() {}, aviso() {},
    uso: () => { passos++; conta(); },
    ferramenta: (t) => { diz({ fazendo: t.split('\n')[0] }); },
    aprova: nega,
    agente: () => ({ mensagem() {}, texto() {}, raciocinio() {}, resultado() {}, aviso() {}, ferramenta() {}, uso: conta, aprova: nega }),
  };
  const fim = {};
  try {
    sessao.prepara(opcoes.modelo);
    sessao.guarda({ type: 'message', role: 'developer', content: nota });
    await sessao.turno(pedido, { ...opcoes, ui, auto: () => true, orcamento: () => orcamento, sinal: controle.signal });
  } catch (e) {
    // `doAgente`: ele se perdeu, e isso conta contra o modelo. O resto é rede, cota ou conta, e não diz nada sobre ele.
    Object.assign(fim, { erro: e.message, deFora: !e.doAgente, limite: Boolean(e.limite) });
  }
  const daqui = sessao.historico.slice(sessao.historico.findLastIndex((i) => i.role === 'user') + 1);
  Object.assign(fim, { texto: textoDe(daqui.findLast((i) => i.type === 'message' && i.role === 'assistant')?.content), encerrou: Boolean(sessao.turnos.at(-1)?.conta.encerrou), gasto: sessao.gasto, passos });
  sessao.apaga();
  if (hooks?.length) fim.hooks = resumoDasCorridas(sessao.extras.hooks.corridas);
  await diz({ fim });
  process.exit(0);
}

process.on('message', (m) => {
  if (m.para) controle.abort();
  else roda(m.comeca).catch(async (e) => { await diz({ fim: { erro: e.message, deFora: true } }); process.exit(1); });
});
