// Os erros do NewCodex durante o uso, guardados neste computador para alguém corrigir depois (/errors). O mesmo erro no mesmo lugar é um registro
// só, com quantas vezes aconteceu. Nada sai daqui sozinho: quem envia é a pessoa. O mesmo de Falhas.kt, no app.
import { createHash } from 'node:crypto';
import path from 'node:path';
import { cofre } from './ferramentas/cofre.mjs';
import { limpa } from './ferramentas/ferramentas.mjs';
import { PASTA, gravaJson, leJson } from './provedores/auth.mjs';
import { VERSAO } from './versao.mjs';

const ARQUIVO = path.join(PASTA, 'falhas.json');
const MAXIMO = 200;
/** Um defeito nosso chega como um destes; rede, limite e login chegam como Error comum, com a frase que a pessoa já leu. */
const DEFEITOS = [TypeError, ReferenceError, RangeError, SyntaxError];
export const ORDEM = ['fechou', 'inesperado', 'previsto'];

const todas = () => { try { const l = leJson(ARQUIVO, []); return Array.isArray(l) ? l : []; } catch { return []; } };
const esconde = (t) => limpa(cofre.esconde(String(t ?? ''))).replace(/\b(sk|gh[pousr]|xox[abp]|eyJ)[-_\w.]{12,}/g, '<SECRET>');

const vistas = new WeakSet(); // o mesmo erro passa por mais de um catch
/** `tipo`: 'fechou' quando derrubou o programa; sem ele, decide pelo erro. Nunca lança: anotar não pode virar outro erro. */
export function anota(e, tipo) {
  try {
    if (!(e instanceof Error) || e.name === 'AbortError' || vistas.has(e)) return;
    vistas.add(e);
    const qual = tipo ?? (DEFEITOS.some((D) => e instanceof D) ? 'inesperado' : 'previsto');
    const lugar = String(e.stack ?? '').split('\n').filter((l) => /^\s+at /.test(l)).slice(0, 4).join('\n');
    const id = createHash('sha256').update([qual, VERSAO, e.name, lugar].join('\0')).digest('hex').slice(0, 10);
    const lista = todas();
    const velha = lista.find((f) => f.id === id);
    const agora = Date.now();
    const nova = { id, tipo: qual, erro: e.name, mensagem: esconde(e.message).slice(0, 2000), pilha: esconde(lugar ? e.stack : '').slice(0, 16_000), versao: VERSAO, primeira: velha?.primeira ?? agora, ultima: agora, vezes: (velha?.vezes ?? 0) + 1 };
    const resto = lista.filter((f) => f.id !== id);
    // Cheio, sai primeiro o que o programa já sabe explicar, e depois o mais antigo.
    while (resto.length >= MAXIMO) { const i = resto.findIndex((f) => f.tipo === 'previsto'); resto.splice(Math.max(0, i), 1); }
    gravaJson(ARQUIVO, [...resto, nova]);
  } catch { /* sem disco, sem registro */ }
}

/** O que pede conserto primeiro; em cada grupo, o mais recente. */
export const falhas = () => todas().toSorted((a, b) => ORDEM.indexOf(a.tipo) - ORDEM.indexOf(b.tipo) || b.ultima - a.ultima);
export const apagaFalhas = () => gravaJson(ARQUIVO, []);

const NOMES = { fechou: 'Crash', inesperado: 'Unexpected error', previsto: 'Expected error' };
/** O que se entrega a quem vai corrigir. Em inglês, como tudo o que um modelo pode ler. */
export const relatorio = (lista = falhas()) => [`# NewCodex: ${lista.length} recorded errors\n\n${process.platform} ${process.arch}, Node ${process.version}`, ...lista.map((f) => {
  const cerca = '`'.repeat(Math.max(3, ...[...`${f.mensagem}\n${f.pilha}`.matchAll(/`+/g)].map(([x]) => x.length + 1)));
  return `## ${NOMES[f.tipo]}: ${f.erro}\n\n- Version: ${f.versao}\n- Times: ${f.vezes}\n- First: ${new Date(f.primeira).toISOString()}\n- Last: ${new Date(f.ultima).toISOString()}\n\n${cerca}\n${[f.mensagem, f.pilha].filter(Boolean).join('\n\n')}\n${cerca}`;
})].join('\n\n');
