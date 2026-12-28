// O que cerca o modelo: contexto inicial, regras de subpasta, detector de laço e cobrança antes de encerrar.
// Nada aqui chama a API; por isso dá para testar cada regra sozinha.
import { execFileSync } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { FERRAMENTAS, SHELL, dentro, lista } from '../ferramentas/ferramentas.mjs';
import { emSegundoPlano } from '../ferramentas/processos.mjs';
import { PASTA } from '../provedores/auth.mjs';
import { soFaltaEste } from './tarefas.mjs';

const leRegra = (arq) => fs.readFileSync(arq, 'utf8').slice(0, 32_000);
/** O arquivo de regras de uma pasta: AGENTS.md ou, na falta dele, o CLAUDE.md. */
const regraDe = (pasta) => ['AGENTS.md', 'CLAUDE.md'].map((n) => path.join(pasta, n)).find((a) => fs.statSync(a, { throwIfNoEntry: false })?.isFile());

/** As suas regras para todos os projetos e as deste, da raiz do repositório até a pasta atual; a mais específica vem por último. */
export function regrasDoProjeto() {
  const pastas = [process.cwd()];
  while (!fs.existsSync(path.join(pastas[0], '.git')) && path.dirname(pastas[0]) !== pastas[0]) pastas.unshift(path.dirname(pastas[0]));
  const usar = fs.existsSync(path.join(pastas[0], '.git')) ? pastas : [process.cwd()];
  const suas = path.join(PASTA, 'AGENTS.md');
  return [...(fs.existsSync(suas) ? [`# The user's instructions for every project (${suas})\n${leRegra(suas)}`] : []),
    ...usar.map(regraDe).filter(Boolean).map((a) => `# Project instructions (${a})\n${leRegra(a)}`)].join('\n\n');
}

/** Retrato do ambiente, dado uma vez: poupa ao modelo as primeiras chamadas de reconhecimento. */
export function ambiente() {
  const git = (...a) => {
    try {
      return execFileSync('git', ['-c', 'core.fsmonitor=false', ...a], { encoding: 'utf8', windowsHide: true, timeout: 5000, stdio: ['ignore', 'pipe', 'ignore'] }).trimEnd();
    } catch { return ''; }
  };
  const corta = (s, n) => { const l = s.split('\n'); return l.length > n ? `${l.slice(0, n).join('\n')}\n[${l.length - n} more]` : s; };
  const partes = [`OS: ${os.type()} ${os.release()}. Shell: ${SHELL}. Directory: ${process.cwd()}. Date: ${new Date().toLocaleDateString('sv')}.`];
  const estado = git('status', '--short', '--branch');
  if (estado) partes.push(`Git status when the session started (changes here belong to the user):\n${corta(estado, 30)}`);
  try { partes.push(`Files:\n${lista({ path: '.', depth: 2 }, null, 80)}`); } catch { /* pasta sem permissão de leitura */ }
  try {
    const { scripts } = JSON.parse(fs.readFileSync('package.json', 'utf8'));
    if (scripts) partes.push(`package.json scripts: ${Object.entries(scripts).map(([k, v]) => `${k} = ${v}`).join('; ').slice(0, 1500)}`);
  } catch { /* sem package.json */ }
  return partes.join('\n\n');
}

/** AGENTS.md de subpastas, entregue quando o agente toca na pasta pela primeira vez. */
export function regrasDeSubpasta(caminhos, vistas) {
  const raiz = process.cwd();
  const novas = [];
  for (const c of caminhos.filter((p) => dentro(p))) {
    const partes = path.relative(raiz, path.resolve(c)).split(path.sep);
    for (let i = 1; i <= partes.length; i++) {
      const dir = path.join(raiz, ...partes.slice(0, i));
      try {
        const arq = regraDe(dir);
        if (!arq || vistas.has(arq)) continue;
        vistas.add(arq);
        novas.push(`[Project instructions for everything under ${path.relative(raiz, dir)}/, from its ${path.basename(arq)}]\n${leRegra(arq)}`);
      } catch { /* sem permissão de leitura: a chamada já foi feita e o resultado dela vale mais que a regra */ }
    }
  }
  return novas.join('\n\n');
}

const DURADOURO = /(?<!\p{L})(lembr[ea]|memoriz\p{L}+|nunca|jamais|sempre|prefiro|(de|a partir de) agora( em diante)?|daqui (pra|para|em) \p{L}+|(não|nao|pare de|para de)\s[^.!?\n]{0,80}(mais|de novo|outra vez)|remember|never|always|from now on|i prefer|(don't|do not|stop)\s[^.!?\n]{0,80}(again|anymore|any more))(?!\p{L})/iu;
/** Modelo pequeno obedece à preferência e esquece de gravar. O harness reconhece a frase e lembra; quem decide é o modelo. */
export const pedeMemoria = (texto) => (DURADOURO.test(texto)
  ? 'The user\'s message seems to state a lasting preference or a correction of how you work. If it does, call remember for it together with your next tool calls (type feedback; scope general when it is not specific to this project), then do the task. If it is only about this task, ignore this note.' : null);

const SO_TEXTO = /\.(md|txt|rst|adoc|png|jpe?g|webp|gif|svg)$/i; // não há teste a rodar

/** Acompanha um turno: o que foi feito, o que se repete e se dá para encerrar. */
export class Vigia {
  #vezes = new Map();
  #edicoes = new Map();
  #cobrou = new Set();
  #deMcp = new Map(); // ferramenta de MCP -> quantas vezes o modelo a chamou direto
  semTeste = new Set();
  negou = false;
  travado = false;

  /** Registra uma chamada concluída e devolve um aviso para o modelo, se for o caso. Dentro de um programa, repetir é o normal. */
  registra(nome, bruto, caminhos, saida, falhou, emPrograma = false) {
    const f = FERRAMENTAS[nome];
    const avisos = [];
    const chave = `${nome}\0${bruto}`;
    const antes = this.#vezes.get(chave);
    const n = antes?.saida === saida && !emPrograma ? antes.n + 1 : 1;
    if (!emPrograma) this.#vezes.set(chave, { saida, n });
    if (n === 3 || n === 4) avisos.push(`This exact call has returned the same result ${n} times. Repeating it will not help: change the approach or explain the blocker.`);
    if (n >= 8) this.travado = true;
    // Um comando que ainda roda não provou nada; vale quando o resultado dele for lido.
    if (nome === 'shell' ? !emSegundoPlano(saida) : nome === 'background_command' && /: exit code -?\d+\]$/.test(saida)) this.semTeste.clear();
    if (f?.edita && !falhou) {
      this.#vezes.clear(); // depois de uma edição, repetir o mesmo teste é o certo
      for (const c of caminhos) {
        if (!SO_TEXTO.test(c)) this.semTeste.add(c);
        if (emPrograma) continue;
        const e = (this.#edicoes.get(c) ?? 0) + 1;
        this.#edicoes.set(c, e);
        if (e % 8 === 0) avisos.push(`You have edited ${c} ${e} times this turn. If these are variations of one failing idea, step back and question the assumption behind it.`);
      }
    }
    return avisos.map((a) => `\n[harness] ${a}`).join('');
  }

  destrava() { this.#vezes.clear(); this.travado = false; }

  #umaVez(tipo, texto) {
    if (this.#cobrou.has(tipo)) return null;
    this.#cobrou.add(tipo);
    return texto;
  }

  /**
   * Muitas chamadas de MCP iguais: o modelo está fazendo à mão o que um programa faz sem errar a conta. Medido com 40 objetos: à
   * mão, o gpt-6-luna errou 3 de 8 vezes, e só avisar não bastou sempre. Então, da primeira leva grande, só roda a primeira, que
   * mostra o formato do resultado: devolve { grupo, texto }, as chamadas a recusar e o que responder. É uma vez por pedido; se ele
   * mandar de novo, é porque precisa ler cada resultado.
   */
  aMao(chamadas) {
    if (this.#cobrou.has('programa')) return null;
    for (const [chave, grupo] of Object.entries(Object.groupBy(chamadas.filter((c) => c.namespace?.startsWith('mcp_')), (c) => `${c.namespace}.${c.name}`))) {
      const n = (this.#deMcp.get(chave) ?? 0) + grupo.length;
      this.#deMcp.set(chave, n);
      if (n < 8 || grupo.length < 2) continue;
      const nome = chave.replace(/[^\w.-]/g, '_').slice(0, 120); // o modelo pode inventar um nome
      return { grupo: grupo.slice(1), texto: this.#umaVez('programa', `Not run: with this step you would have called ${nome} ${n} times by hand. Only the first call of this step ran, so that you can see the shape of its result. Write one run_program that makes these calls with tools.${nome}(args), does the sorting, joining, counting and any further call per item in code, checks the result, and prints only what you need. Code does not miscount or skip an item, and the results stay out of your context. Only if you must read each result yourself to judge it, send the same calls again and they will run.`) };
    }
    return null;
  }

  /** O modelo parou de chamar ferramentas. Devolve o que ainda falta, ou null se pode encerrar. Cobra cada coisa uma vez só. */
  falta(mensagens, plano) {
    const texto = mensagens.flatMap((m) => m.content ?? []).map((c) => c.text ?? c.refusal ?? '').join('').trim();
    if (!texto || mensagens.every((m) => m.phase === 'commentary')) {
      return this.#umaVez('vazio', 'You ended the turn without a final answer. If work remains, continue it now. If it is complete, write the final answer.');
    }
    // Negativa do usuário e pergunta para ele são motivos legítimos para parar.
    if (this.negou || /\?\s*$/.test(texto)) return null;
    const abertos = soFaltaEste(plano) ? [] : (plano ?? []).filter((p) => p.status !== 'completed');
    const pedidos = [];
    if (abertos.length && !this.#cobrou.has('plano')) {
      this.#cobrou.add('plano');
      pedidos.push(`Your plan still has open steps: ${abertos.map((p) => p.step).join('; ')}. Do the ones that are not blocked. Update the plan, and in the final answer name what blocks any that remain.`);
    }
    if (this.semTeste.size && !this.#cobrou.has('teste')) {
      this.#cobrou.add('teste');
      pedidos.push(`You changed ${[...this.semTeste].slice(0, 10).join(', ')} and ran nothing afterwards. Run the narrowest check that could prove the change wrong, compare the result with the original request, and fix what fails. If no meaningful check exists, say that in the final answer.`);
    }
    return pedidos.length ? `${pedidos.join('\n')}\nThen write the complete final answer again; it replaces the previous one.` : null;
  }
}
