// /resume, /rename, /pin e /delete: as conversas guardadas, na tela.
import path from 'node:path';
import { Sessao } from '../agente/agente.mjs';
import { conversas, esquece, fixa, nomeDe, procura, renomeia } from '../agente/estante.mjs';
import { limpa } from '../ferramentas/ferramentas.mjs';
import { tr } from '../idioma.mjs';

const TETO = 200; // conversas na lista; digitar filtra

/** /resume [all] [texto] */
export async function retomaUma(t, arg, escolhe) {
  const [, tudo, texto] = /^(all(?=\s|$))?\s*([\s\S]*)$/.exec(arg.trim());
  const outras = conversas({ todas: Boolean(tudo) }).filter((x) => x.id !== t.sessao.id);
  if (!outras.length) return t.poe('info', tudo ? tr`Nenhuma outra conversa guardada.` : tr`Nenhuma outra conversa nesta pasta. /resume all mostra as de todas.`);
  const achadas = texto ? await procura(texto, outras) : outras;
  if (!achadas.length) return t.poe('info', tr`Nenhuma conversa com "${limpa(texto)}".${tudo ? '' : tr` /resume all procura em todas as pastas.`}`);
  const itens = achadas.toSorted((a, b) => b.fixa - a.fixa).slice(0, TETO).map((x) => ({
    rotulo: `${x.fixa ? '★ ' : ''}${limpa(x.titulo) || tr`(vazia)`}`,
    detalhe: [x.trecho && limpa(x.trecho), x.id.slice(0, 16).replace('T', ' '), tudo && limpa(path.basename(x.pasta)), t.contasNaTela.de(x.conta)].filter(Boolean).join(' · '), valor: x }));
  return escolhe(tudo ? tr`Retomar conversa, de todas as pastas` : tr`Retomar conversa`, itens, 0, (x) => abre(t, x));
}

/**
 * A de outra pasta não abre aqui: hooks, memórias e skills já são os desta. O comando, copiado, abre lá.
 * ponytail: abrir no lugar desta pediria montar tudo de novo no meio do programa.
 */
function abre(t, x) {
  if (x.pasta === process.cwd()) return t.contasNaTela.retoma(x);
  const comando = `newcodex resume --conversation ${x.id}`;
  t.copia(comando);
  return t.poe('info', tr`Esta conversa é de ${limpa(x.pasta)}. Para abrir, rode em outro terminal (já copiei): ${comando}`);
}

export function renomeiaEsta(t, nome) {
  if (!t.sessao.historico.length) return t.poe('aviso', tr`Esta conversa ainda está vazia.`);
  if (!nome.trim()) return t.poe('info', nomeDe(t.sessao.id) ? tr`Esta conversa se chama "${limpa(nomeDe(t.sessao.id))}". /rename <nome> troca; /rename off volta ao começo do pedido.` : tr`Dê um nome: /rename login com Google`);
  renomeia(t.sessao.id, nome.trim() === 'off' ? '' : limpa(nome));
  return t.poe('info', nome.trim() === 'off' ? tr`Esta conversa voltou a ser mostrada pelo começo do pedido.` : tr`Esta conversa agora se chama "${limpa(nomeDe(t.sessao.id))}".`);
}

export function fixaEsta(t) {
  if (!t.sessao.historico.length) return t.poe('aviso', tr`Esta conversa ainda está vazia.`);
  return t.poe('info', fixa(t.sessao.id) ? tr`Conversa fixada: fica no começo do /resume.` : tr`A conversa não está mais fixada.`);
}

export function apagaEsta(t, escolhe) {
  if (!t.sessao.historico.length) return t.poe('aviso', tr`Esta conversa ainda está vazia.`);
  return escolhe(tr`Apagar esta conversa do disco? Não dá para desfazer. Os arquivos do projeto ficam como estão.`, [{ rotulo: tr`Não`, valor: false }, { rotulo: tr`Apagar`, valor: true }], 0, (sim) => {
    if (!sim) return;
    const velha = t.sessao;
    t.troca(new Sessao({ extras: t.extras, pastas: t.pastas }), 'clear');
    velha.apaga();
    esquece(velha.id);
    t.poe('info', tr`Conversa apagada.`);
  });
}
