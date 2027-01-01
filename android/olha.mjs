// O que a CLI olha antes de um comando e depois de uma leitura, para o app (Conferente.kt): pacotes novos no registro público, a consulta ao modelo de
// decisão, o ensaio numa cópia e o texto que não aparece na tela. Aqui ninguém pergunta nada à pessoa nem fala com um modelo: quem faz isso é o Kotlin.
import { consultaSobre, leDecisao } from '../src/agente/decide.mjs';
import { soLe } from '../src/agente/plano.mjs';
import { ensaia, ensaiavel, relatorio } from '../src/ferramentas/ensaio.mjs';
import { Escondidos } from '../src/ferramentas/escondido.mjs';
import { fatosPara, frasesDosAusentes, guarda } from '../src/ferramentas/registros.mjs';
import { tr, usaIdioma } from '../src/idioma.mjs';

const duvidas = new Map(); // comando -> os pacotes que esperam o sim da pessoa
const vistos = new Map(); // conversa -> Escondidos
const quem = new Map(); // conversa -> o objeto pelo qual o Lsp sabe de quem é cada edição

const OLHAM = {
  /** { ausentes } é o que o modelo lê quando um nome não existe; { duvidas }, o que a pessoa lê antes de decidir, e { fatos }, o que o modelo lê se ela negar. */
  async pacotes({ comando }, { sinal }) {
    const r = await guarda.confere(comando, { sinal });
    if (!r) return {};
    duvidas.set(comando, r.duvidas);
    return {
      ...(r.ausentes.length && { ausentes: frasesDosAusentes(r.ausentes) }),
      ...(r.duvidas.length && { duvidas: r.duvidas.map(({ p, fatos }) => fatosPara(p, fatos)).join('\n'), fatos: r.duvidas.map(({ p, fatos }) => fatosPara(p, fatos, true)).join('; ') }),
      ...(r.mudos && guarda.primeiroMudo() && { aviso: tr`o registro de pacotes não respondeu; instalo sem conferir os nomes` }),
    };
  },
  aceita({ comando }) { guarda.aceita(duvidas.get(comando) ?? []); return {}; },
  /** O corpo da consulta, ou nada quando não cabe ao modelo de decisão. */
  consulta({ comando, tarefa, perguntaria, modelo }) { return { corpo: (!perguntaria && soLe(comando) ? null : consultaSobre({ comando, tarefa, perguntaria, modelo })) ?? undefined }; },
  decisao({ resposta, perguntaria, modelo }) { return leDecisao(resposta, { perguntaria, modelo }); },
  async ensaio({ comando }, { sinal, diz }) {
    const e = ensaiavel(comando);
    if (!e?.plano) return { texto: e?.motivo ? tr`Não dá para ensaiar antes: ${e.motivo}` : tr`Não deu para ensaiar: ${comando}` };
    return { texto: relatorio(await ensaia(comando, e.plano, { sinal, ui: { aviso: (andamento) => diz({ andamento }), andamento() {} } })) };
  },
  /** Os erros que apareceram com as edições deste passo, se um servidor de linguagem já está ligado. Não liga nenhum. */
  async erros({ caminhos, conversa }, { sinal, lsp }) {
    if (!lsp) return {};
    if (!quem.has(conversa)) quem.set(conversa, {});
    lsp.mudou(quem.get(conversa), caminhos);
    return { erros: await lsp.novos(quem.get(conversa), sinal) };
  },
  /** { fato } vai ao modelo, e { avisos }, à pessoa: uma vez por conteúdo. */
  escondido({ texto, onde, caminho, desde, conversa }) {
    if (!vistos.has(conversa)) vistos.set(conversa, new Escondidos());
    const avisos = [];
    return { fato: vistos.get(conversa).olha(texto, { onde, caminho, desde, avisa: (a) => avisos.push(a) }), avisos };
  },
};

export async function olha({ oque, lingua = 'pt', ...resto }, ctx) {
  if (!Object.hasOwn(OLHAM, oque)) throw new Error(`unknown check: ${oque}`);
  usaIdioma(lingua);
  return OLHAM[oque](resto, ctx);
}
