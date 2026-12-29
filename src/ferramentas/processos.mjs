// Comandos em segundo plano: servidor, build demorado, ou o que passou do prazo. São da conversa que os começou e morrem com ela.
import { setTimeout as espera } from 'node:timers/promises';

const MAXIMO = 8;
const FIM = 1500; // caracteres do fim da saída no aviso de que terminou
const NOTA = 'Do not start it again. You are told when it ends.]';
// A chamada vai escrita por extenso: com o nome antigo, shell_job, o modelo chamava `shell` com o id e se perdia.
const nota = (id, porque) => `[${porque} in the background as ${id}. To wait for it, call the tool background_command with {"id":"${id}","wait_s":600}; it also reads its output or stops it. ${NOTA}`;
/** O comando continua rodando? No fim da saída só o harness escreve: um programa que imprima isto não engana. */
export const emSegundoPlano = (saida) => typeof saida === 'string' && saida.endsWith(NOTA);

export class Processos {
  #todos = [];

  get rodando() { return this.#todos.filter((p) => p.fim === undefined); }
  get cheio() { return this.rodando.length >= MAXIMO; }

  /** `p` traz { command, texto(), para(motivo), turno } e, num terminal (terminal.mjs), { terminal, novo(), chamada }. Devolve o registro e o que dizer ao modelo. */
  poe(p, porque) {
    p = { ...p, id: `c${this.#todos.length + 1}`, inicio: Date.now(), lido: p.texto().length, fim: undefined };
    p.acaba = new Promise((ok) => { p.solta = ok; });
    this.#todos.push(p);
    return { p, nota: nota(p.id, porque) };
  }

  acha(id) { return this.#todos.find((x) => x.id === id); }
  /** A chamada que começou isto ainda tem o que mostrar? */
  segue(chamada) { return this.rodando.some((p) => p.terminal && p.chamada === chamada); }
  async ateAcabar(p, ms, sinal) {
    const relogio = new AbortController();
    await Promise.race([p.acaba, espera(ms, undefined, { signal: AbortSignal.any([relogio.signal, sinal].filter(Boolean)) }).catch(() => {})]);
    relogio.abort();
    sinal?.throwIfAborted();
  }

  acabou(p, fim) { p.fim = fim; p.solta(); this.aoAcabar?.(p); }

  /** `background_command`: o que saiu desde a última leitura, esperando ou parando antes, se pedido. */
  async le({ id, wait_s = 0, stop = false }, { sinal } = {}) {
    const p = this.acha(id);
    if (!p) throw new Error(`no background command "${id}". ${this.resumo() || 'None was started.'}`);
    if (p.fim === undefined && (stop || wait_s > 0)) {
      if (stop) p.para('stopped by you');
      await this.ateAcabar(p, stop ? 5000 : Math.min(wait_s, 28_800) * 1000, sinal);
    }
    if (p.fim !== undefined) p.contado = true;
    if (p.terminal) return { novo: p.novo(), estado: p.terminal.estado(p.id) };
    const t = p.texto();
    const novo = t.length >= p.lido ? t.slice(p.lido) : t; // saída enorme perde o começo: mostra o que há
    p.lido = t.length;
    return { novo, estado: `[${p.id}: ${p.fim ?? `still running, ${Math.round((Date.now() - p.inicio) / 1000)}s so far${p.silencio?.() ?? ''}`}]` };
  }

  /**
   * O que terminou e o modelo ainda não sabe. `comSaida` só dentro do resultado de uma ferramenta: ali o modelo a lê como
   * dado. Numa mensagem do harness, o que um programa imprime ganharia peso de instrução.
   */
  novidades(comSaida) {
    const novos = this.#todos.filter((p) => p.fim !== undefined && !p.contado);
    for (const p of novos) p.contado = true;
    return novos.map((p) => `Background command ${p.id} (${p.command.replace(/\s+/g, ' ').slice(0, 200)}) ended: ${p.fim}.${comSaida ? ` End of its output:\n${p.texto().trimEnd().slice(-FIM) || '(none)'}` : ' Read its output with background_command if you need it.'}`).join('\n\n');
  }

  resumo() { return this.rodando.map((p) => `${p.id} (running): ${p.command.replace(/\s+/g, ' ').slice(0, 200)}`).join('\n'); }

  para(quais = () => true) { for (const p of this.rodando.filter(quais)) { p.contado = true; p.para('stopped with the conversation'); } }
}
