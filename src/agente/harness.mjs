// O que cerca o modelo: contexto inicial, regras de subpasta, detector de laço e cobrança antes de encerrar.
// Nada aqui chama a API; por isso dá para testar cada regra sozinha.
import { execFileSync } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { FERRAMENTAS, SHELL, dentro, lista } from '../ferramentas/ferramentas.mjs';
import { emSegundoPlano } from '../ferramentas/processos.mjs';
import { PASTA } from '../provedores/auth.mjs';
import { confere, contaAoModelo, mascarado } from './prova.mjs';
import { soFaltaEste } from './tarefas.mjs';
import { tr } from '../idioma.mjs';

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

// Regra do projeto: o harness não adivinha, por palavras, o que a pessoa quis dizer. Quem lê o que ela escreve é o modelo.
const SO_TEXTO =/\.(md|txt|rst|adoc|png|jpe?g|webp|gif|svg)$/i; // não há teste a rodar

/** Acompanha um turno: o que foi feito, o que se repete e se dá para encerrar. */
export class Vigia {
  #vezes = new Map();
  #cobrou = new Set();
  #deMcp = new Map(); // ferramenta de MCP -> quantas vezes o modelo a chamou direto
  #soltos = new Map(); // comando em segundo plano -> o que ele roda
  ultima = null; // a última conferência (teste, build, tipos): { comando, codigo, velha }
  noAntigo = new Map(); // comando -> como ele se saiu no código de antes do pedido
  achados = []; // testes que ficaram mais fracos, medidos por agente.mjs
  semTeste = new Set();
  negou = false;
  travado = false;
  falou = false; // você mandou um recado com ele trabalhando
  motivos = []; // o que a última cobrança pediu, para a tela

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
    const aviso = this.#conferencia(nome, bruto, saida);
    if (aviso) avisos.push(aviso);
    if (f?.edita && !falhou) {
      if (this.ultima && caminhos.some((c) => !SO_TEXTO.test(c))) this.ultima.velha = true;
      this.#vezes.clear(); // depois de uma edição, repetir o mesmo teste é o certo
      for (const c of caminhos) if (!SO_TEXTO.test(c)) this.semTeste.add(c);
    }
    return avisos.map((a) => `\n[harness] ${a}`).join('');
  }

  /** Guarda o resultado de um teste ou build. O código de saída é a última linha, escrita pelo harness: um programa que imprima isto não engana. */
  #conferencia(nome, bruto, saida) {
    if (!['shell', 'run_before', 'background_command'].includes(nome) || typeof saida !== 'string') return null;
    let a;
    try { a = JSON.parse(bruto || '{}'); } catch { return null; }
    const solto = nome === 'shell' && emSegundoPlano(saida) && saida.match(/ in the background as (c\d+)\. [^\n]*$/)?.[1];
    if (solto) { this.#soltos.set(solto, a.command); return null; }
    const comando = nome === 'background_command' ? this.#soltos.get(a.id) : a.command;
    const codigo = saida.match(/\[(?:c\d+: )?exit code (-?\d+)\]$/)?.[1];
    if (codigo === undefined || !comando || !confere(comando)) return null;
    if (nome === 'run_before') { this.noAntigo.set(comando, { codigo: Number(codigo), com: a.with ?? [] }); return null; }
    this.ultima = { comando, codigo: Number(codigo), velha: false };
    return this.ultima.codigo === 0 && mascarado(comando) ? this.#umaVez('cano', 'This exit code is not the check\'s own: the pipe or what follows it hides a failure, so it is no proof that the check passed. Run it alone; long output is cut and saved for you.') : null;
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
    this.motivos = [];
    if (!texto || mensagens.every((m) => m.phase === 'commentary')) {
      this.motivos.push(tr`faltou a resposta final`);
      return this.#umaVez('vazio', 'You ended the turn without a final answer. If work remains, continue it now. If it is complete, write the final answer.');
    }
    // Negativa do usuário e pergunta para ele são motivos legítimos para parar. E se ele falou com o agente no meio do trabalho, o que
    // vale é o que ele disse: já aconteceu de pedir "me entregue como está" e esta cobrança mandar o agente continuar.
    if (this.negou || this.falou || /\?\s*$/.test(texto)) return null;
    const abertos = soFaltaEste(plano) ? [] : (plano ?? []).filter((p) => p.status !== 'completed');
    const pedidos = [];
    if (abertos.length && !this.#cobrou.has('plano')) {
      this.#cobrou.add('plano');
      this.motivos.push(tr`${abertos.length} ${abertos.length === 1 ? tr`passo aberto` : tr`passos abertos`} no plano`);
      pedidos.push(`Your plan still has open steps: ${abertos.map((p) => p.step).join('; ')}. Do the ones that are not blocked. Update the plan, and in the final answer name what blocks any that remain.`);
    }
    if (this.semTeste.size && !this.#cobrou.has('teste')) {
      this.#cobrou.add('teste');
      this.motivos.push(tr`código mudado sem nenhum comando depois`);
      pedidos.push(`You changed ${[...this.semTeste].slice(0, 10).join(', ')} and ran nothing afterwards. Run the narrowest check that could prove the change wrong, compare the result with the original request, and fix what fails. If no meaningful check exists, say that in the final answer.`);
    }
    // Já falhava antes, e isso foi medido: não é dele.
    if (this.ultima?.codigo && !this.ultima.velha && !this.noAntigo.get(this.ultima.comando)?.codigo && !this.#cobrou.has('vermelho')) {
      this.#cobrou.add('vermelho');
      this.motivos.push(tr`o último teste ou build falhou`);
      pedidos.push(`The last check you ran failed (exit ${this.ultima.codigo}): ${this.ultima.comando.replace(/\s+/g, ' ').slice(0, 300)}. Fix it if your change caused it. To find out whether it already failed, load the tool run_before and give it the same command: do not call it pre-existing without that. If it has to stay red, say so plainly in the final answer.`);
    }
    if (this.achados.length && !this.#cobrou.has('afrouxou')) {
      this.#cobrou.add('afrouxou');
      this.motivos.push(tr`testes mais fracos que antes`);
      pedidos.push(`Compared with the code before this request, the tests are weaker: ${contaAoModelo(this.achados)}. If the request did not call for it, restore them and fix the code instead. If it did, keep it and say in the final answer what was removed and why.`);
    }
    return pedidos.length ? `${pedidos.join('\n')}\nThen write the complete final answer again; it replaces the previous one.` : null;
  }
}
