// O que cerca o modelo: contexto inicial, regras de subpasta, detector de laço e cobrança antes de encerrar.
// Nada aqui chama a API; por isso dá para testar cada regra sozinha.
import { execFileSync } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { cofre } from '../ferramentas/cofre.mjs';
import { FERRAMENTAS, SHELL, dentro, lista } from '../ferramentas/ferramentas.mjs';
import { contem, daqui, pastas } from '../ferramentas/pastas.mjs';
import { emSegundoPlano } from '../ferramentas/processos.mjs';
import { PASTA } from '../provedores/auth.mjs';
import { confere } from './prova.mjs';
import { soFaltaEste } from './tarefas.mjs';
import { tr } from '../idioma.mjs';

/**
 * Um arquivo de regras entre tags: os títulos dele ("# Work", "# Tools") são iguais aos nossos, e sem elas o modelo não vê onde ele termina.
 * A OpenAI e a Anthropic recomendam tags para isso (docs/prompting-openai.md e docs/prompting-claude.md).
 */
const leRegra = (arq, tag = 'project_instructions') => `<${tag} file="${arq}">\n${cofre.esconde(fs.readFileSync(arq, 'utf8')).slice(0, 32_000).trimEnd()}\n</${tag}>`;
/** O arquivo de regras de uma pasta: AGENTS.md ou, na falta dele, o CLAUDE.md. */
const regraDe = (pasta) => ['AGENTS.md', 'CLAUDE.md'].map((n) => path.join(pasta, n)).find((a) => fs.statSync(a, { throwIfNoEntry: false })?.isFile());

/**
 * Quem segue um AGENTS.md velho contra o código quebra o projeto: a primeira frase, medida em 320 execuções, levou de 4% para 91% as
 * escolhas que seguem o código (arXiv 2610.30571). O resto a limita a convenções: regra de trabalho, pedido da pessoa e migração valem.
 */
export const CODIGO_VALE = `When a repository's documentation and its existing code disagree, follow the conventions used in the existing code, and in your final reply point out each inconsistency you found between the documentation and the code. This is only about how the code is written: rules about how to work, a stated move to a new convention, and whatever the user asks for still apply.`;

/** Os arquivos de regras do projeto, da raiz do repositório até a pasta atual. */
function doProjeto(pasta = process.cwd()) {
  const pastas = [pasta];
  while (!fs.existsSync(path.join(pastas[0], '.git')) && path.dirname(pastas[0]) !== pastas[0]) pastas.unshift(path.dirname(pastas[0]));
  return (fs.existsSync(path.join(pastas[0], '.git')) ? pastas : [pasta]).map(regraDe).filter(Boolean);
}

/** As suas regras para todos os projetos e as deste, da raiz do repositório até a pasta atual; a mais específica vem por último. */
export function regrasDoProjeto() {
  const daqui = doProjeto();
  const suas = path.join(PASTA, 'AGENTS.md');
  return [...(fs.existsSync(suas) ? [`# The user's instructions for every project\n${leRegra(suas, 'user_instructions')}`] : []),
    ...(daqui.length ? [`# Project instructions\n${CODIGO_VALE}`, ...daqui.map((a) => leRegra(a))] : [])].join('\n\n');
}

/** As regras das pastas acrescentadas: [{ arquivo, texto }]. O arquivo que o projeto já tem, no mesmo repositório, não entra de novo. */
export function regrasDasPastas() {
  const daqui = doProjeto();
  const novos = [...new Set(pastas().flatMap((p) => doProjeto(p.pasta)))].filter((a) => !daqui.includes(a));
  return novos.map((a, i) => ({ arquivo: a, texto: `${!i && !daqui.length ? `${CODIGO_VALE}\n\n` : ''}# Project instructions for the files in ${path.dirname(a)}\n${leRegra(a)}` }));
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
    if (scripts) partes.push(`package.json scripts: ${cofre.esconde(Object.entries(scripts).map(([k, v]) => `${k} = ${v}`).join('; ')).slice(0, 1500)}`);
  } catch { /* sem package.json */ }
  return partes.join('\n\n');
}

/** AGENTS.md de subpastas, entregue quando o agente toca na pasta pela primeira vez. */
export function regrasDeSubpasta(caminhos, vistas) {
  const novas = [];
  const raizes = [process.cwd(), ...pastas().flatMap((p) => [p.pasta, p.real])];
  for (const c of caminhos.filter((p) => dentro(p))) {
    const raiz = raizes.find((r) => contem(r, path.resolve(c)));
    const partes = path.relative(raiz, path.resolve(c)).split(path.sep);
    for (let i = 1; i <= partes.length; i++) {
      const dir = path.join(raiz, ...partes.slice(0, i));
      try {
        const arq = regraDe(dir);
        if (!arq || vistas.has(arq)) continue;
        const nota = vistas.size || doProjeto().length ? '' : `. ${CODIGO_VALE}`; // com regras na raiz, já foi dita no começo da conversa
        vistas.add(arq);
        novas.push(`[Project instructions for everything under ${raiz === raizes[0] ? path.relative(raiz, dir) : daqui(dir)}/, from its ${path.basename(arq)}${nota}]\n${leRegra(arq)}`);
      } catch { /* sem permissão de leitura: a chamada já foi feita e o resultado dela vale mais que a regra */ }
    }
  }
  return novas.join('\n\n');
}

// Regra do projeto: o harness não adivinha, por palavras, o que a pessoa quis dizer. Quem lê o que ela escreve é o modelo.
export const SO_TEXTO = /\.(md|txt|rst|adoc|png|jpe?g|webp|gif|svg)$/i; // não há teste a rodar

/** Acompanha um turno: o que foi feito, o que se repete e se dá para encerrar. */
export class Vigia {
  #vezes = new Map();
  #cobrou = new Set();
  #deMcp = new Map(); // ferramenta de MCP -> quantas vezes o modelo a chamou direto
  #soltos = new Map(); // comando em segundo plano -> o que ele roda
  ultima = null; // a última conferência (teste, build, tipos): { comando, codigo, velha }
  noAntigo = new Map(); // comando -> como ele se saiu no código de antes do pedido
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
    const n = antes?.saida === saida && !emPrograma && nome !== 'wait_agents' ? antes.n + 1 : 1; // esperar o time de novo é o certo
    if (!emPrograma) this.#vezes.set(chave, { saida, n });
    if (n === 3 || n === 4) avisos.push(`This exact call has returned the same result ${n} times. Repeating it will not help: change the approach or explain the blocker.`);
    if (n >= 8) this.travado = true;
    // Um comando que ainda roda não provou nada; vale quando o resultado dele for lido.
    if (['debug', 'play_game'].includes(nome) ? !falhou : nome === 'shell' ? !emSegundoPlano(saida) : ['background_command', 'terminal'].includes(nome) && /: exit code -?\d+\]$/.test(saida)) this.semTeste.clear();
    this.#conferencia(nome, bruto, saida);
    if (f?.edita && !falhou) {
      if (this.ultima && caminhos.some((c) => !SO_TEXTO.test(c))) this.ultima.velha = true;
      this.#vezes.clear(); // depois de uma edição, repetir o mesmo teste é o certo
      for (const c of caminhos) if (!SO_TEXTO.test(c)) this.semTeste.add(c);
    }
    return avisos.map((a) => `\n[harness] ${a}`).join('');
  }

  /**
   * Guarda o resultado de um teste ou build, para a pessoa ler no fim. Reconhecer um teste pelo texto do comando é palpite: por isso
   * daqui não sai aviso nem cobrança ao modelo.
   */
  #conferencia(nome, bruto, saida) {
    if (!['shell', 'run_before', 'background_command'].includes(nome) || typeof saida !== 'string') return;
    let a;
    try { a = JSON.parse(bruto || '{}'); } catch { return; }
    const solto = nome === 'shell' && emSegundoPlano(saida) && saida.match(/ in the background as (c\d+)\. [^\n]*$/)?.[1];
    if (solto) { this.#soltos.set(solto, a.command); return; }
    const comando = nome === 'background_command' ? this.#soltos.get(a.id) : a.command;
    const codigo = saida.match(/\[(?:c\d+: )?exit code (-?\d+)\]$/)?.[1]; // a última linha é do harness: o que um programa imprime não engana
    if (codigo === undefined || !comando || !confere(comando)) return;
    if (nome === 'run_before') this.noAntigo.set(comando, { codigo: Number(codigo), com: a.with ?? [] });
    else this.ultima = { comando, codigo: Number(codigo), velha: false };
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

  /** Vale a pena medir se falta jogar? Não, se isso já foi dito, ou se a pessoa negou algo ou falou com ele no meio. */
  get podeJogar() { return !this.#cobrou.has('jogo') && !this.negou && !this.falou; }

  /** O modelo parou de chamar ferramentas. Devolve o que ainda falta, ou null se pode encerrar. Cobra cada coisa uma vez só. `jogo` é o fato do modo Game Dev, se houver. */
  falta(mensagens, plano, jogo) {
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
    if (jogo && !this.#cobrou.has('jogo')) {
      this.#cobrou.add('jogo').add('teste'); // jogar já é a conferência: as duas juntas pediriam a mesma coisa
      this.motivos.push(tr`o jogo mudou e não foi jogado`);
      pedidos.push(jogo);
    }
    if (this.semTeste.size && !this.#cobrou.has('teste')) {
      this.#cobrou.add('teste');
      this.motivos.push(tr`código mudado sem nenhum comando depois`);
      pedidos.push(`You changed ${[...this.semTeste].slice(0, 10).join(', ')} and ran nothing afterwards. Run the narrowest check that could prove the change wrong, compare the result with the original request, and fix what fails. If no meaningful check exists, say that in the final answer.`);
    }
    return pedidos.length ? `${pedidos.join('\n')}\nThen write the complete final answer again; it replaces the previous one.` : null;
  }
}
