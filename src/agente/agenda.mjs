// A fila de pedidos (/queue) e os agendados (/schedule) desta pasta: o que há, o que é a vez e por que parou. Quem roda é a tela.
import { createHash, randomUUID } from 'node:crypto';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { PASTA, gravaJson } from '../provedores/auth.mjs';
import { MINIMO, proximaHora } from './horario.mjs';

export const VEZES = 20; // repetições de um agendado antes de parar e esperar que você renove
const FILAS = path.join(PASTA, 'filas');

/** O instante em que o computador ligou: depois de reiniciar, o mesmo número de processo é de outro programa. */
const ligou = () => Date.now() - os.uptime() * 1000;
export const dono = () => ({ pid: process.pid, ligou: ligou() });
export function vivo({ pid, ligou: quando } = {}) {
  if (!pid || Math.abs(quando - ligou()) > 600_000) return false; // a folga é para acertos do relógio
  try { process.kill(pid, 0); return true; } catch (e) { return e.code === 'EPERM'; }
}

const chaveDe = (cwd) => createHash('sha1').update(process.platform === 'win32' ? cwd.toLowerCase() : cwd).digest('hex').slice(0, 16);

export class Agenda {
  itens = []; // { id, texto, nova?, objetivo?: { ms? }, estado? }. O primeiro pode estar 'rodando'; parado, `estado` diz por quê
  agendados = []; // { id, texto, nova?, objetivo?, tipo, ms?, hora?, quando, feitas, limite, estado? }
  parada = null; // por que a fila não anda: 'voce', 'parado', 'falhou', 'gasto', 'objetivo', 'fechou'
  feitos = 0; // desde que a fila começou a andar

  constructor(cwd = process.cwd()) {
    this.cwd = cwd;
    this.arquivo = path.join(FILAS, `${chaveDe(cwd)}-${process.pid}.json`);
  }

  // ---------- disco ----------

  /** Um arquivo por programa aberto: dois na mesma pasta não rodam a fila um do outro. */
  #grava() {
    if (!this.itens.length && !this.agendados.length) return fs.rmSync(this.arquivo, { force: true });
    return gravaJson(this.arquivo, { cwd: this.cwd, dono: dono(), itens: this.itens, agendados: this.agendados });
  }

  /** Pega o que ficou de um programa que já fechou. Tudo volta parado: quem manda seguir é a pessoa. Devolve quantos. */
  recupera() {
    let nomes = [];
    try { nomes = fs.readdirSync(FILAS).filter((f) => f.startsWith(chaveDe(this.cwd))).sort(); } catch { return 0; } // nunca houve fila
    const achados = nomes.flatMap((f) => {
      const de = path.join(FILAS, f);
      try {
        const d = JSON.parse(fs.readFileSync(de, 'utf8'));
        // Um arquivo com o nosso nome, sem termos gravado nada, é de um programa que já fechou e tinha o mesmo número de processo.
        if (vivo(d.dono) && (de !== this.arquivo || this.itens.length || this.agendados.length)) return [];
        const meu = `${this.arquivo}.${nomes.indexOf(f)}.lido`;
        fs.renameSync(de, meu); // só um consegue, se dois abrirem juntos
        return [{ ...d, meu }];
      } catch { return []; }
    });
    for (const d of achados) {
      this.itens.push(...(d.itens ?? []).map((x) => (x.estado === 'rodando' ? { ...x, estado: 'fechou' } : x)));
      this.agendados.push(...(d.agendados ?? []).map((x) => ({ ...x, estado: x.estado && x.estado !== 'rodando' ? x.estado : 'fechou' })));
    }
    if (this.itens.length) this.parada = 'fechou';
    if (achados.length) this.#grava();
    for (const d of achados) fs.rmSync(d.meu, { force: true });
    return this.itens.length + this.agendados.length;
  }

  // ---------- fila ----------

  get rodando() { return this.itens[0]?.estado === 'rodando' ? this.itens[0] : null; }
  get esperando() { return this.itens.filter((x) => x.estado !== 'rodando'); }

  poe(pedido) {
    const x = { id: randomUUID().slice(0, 8), ...pedido };
    this.itens.push(x);
    this.#grava();
    return x;
  }

  tira(id) {
    this.itens = this.itens.filter((x) => x.id !== id || x.estado === 'rodando');
    if (!this.itens.length) this.parada = null;
    this.#grava();
  }

  esvazia() { this.itens = this.itens.filter((x) => x.estado === 'rodando'); this.parada = null; this.#grava(); }

  /** Troca com o vizinho (`d` é -1 ou 1), ou vai para a frente de todos (-Infinity). O que está rodando não sai do lugar. */
  move(id, d) {
    const espera = this.esperando;
    const de = espera.findIndex((x) => x.id === id);
    if (de < 0) return;
    const [x] = espera.splice(de, 1);
    espera.splice(Math.max(0, Math.min(espera.length, de + d)), 0, x);
    this.itens = [...(this.rodando ? [this.rodando] : []), ...espera];
    this.#grava();
  }

  para(motivo = 'voce') { this.parada = motivo; this.#grava(); }

  /** Volta a andar. O que tinha parado no meio é refeito, ou sai se `pula`. */
  segue(pula = false) {
    if (pula && this.itens[0]?.estado && !this.rodando) this.itens.shift();
    for (const x of this.itens) if (x.estado !== 'rodando') delete x.estado;
    this.parada = null;
    this.#grava();
  }

  // ---------- agendados ----------

  /** `regra` é o que leQuando devolve. */
  marca({ tipo, ms, hora, quando }, pedido) {
    const x = { id: randomUUID().slice(0, 8), ...pedido, tipo, ...(ms && { ms }), ...(hora && { hora }), quando, feitas: 0, ...(tipo === 'cada' || tipo === 'dia' ? { limite: VEZES } : {}) };
    this.agendados.push(x);
    this.#grava();
    return x;
  }

  desmarca(id) { this.agendados = this.agendados.filter((x) => x.id !== id || x.estado === 'rodando'); this.#grava(); }

  /** Volta a valer e, se repete, ganha mais uma rodada de vezes. O que venceu enquanto estava parado roda uma vez, já. */
  renova(id) {
    const x = this.agendados.find((a) => a.id === id);
    if (!x) return;
    if (x.estado !== 'rodando') delete x.estado;
    if (x.limite) x.limite = x.feitas + VEZES;
    this.#grava();
  }

  // ---------- a vez ----------

  get temAlgo() { return this.agendados.some((x) => !x.estado) || Boolean(this.itens.length && !this.parada); }

  /** O que rodar agora: { x, agendado, atraso }, ou null. `soFila`: a pessoa está digitando, e um agendado pode esperar. */
  proximo(agora = Date.now(), soFila = false) {
    if (this.rodando || this.agendados.some((x) => x.estado === 'rodando')) return null;
    for (const x of this.agendados) { // o relógio voltou: o que era "daqui a 30 min" não vira daqui a um dia
      if (x.ms && x.quando - agora > x.ms) x.quando = agora + x.ms;
      if (x.hora && x.quando - agora > 25 * 36e5) x.quando = proximaHora(x.hora, agora);
    }
    // Só se olha a hora marcada: o computador que dormiu dez intervalos acorda com um vencido, e não com dez.
    const x = soFila ? null : this.agendados.filter((a) => !a.estado && a.quando <= agora).sort((a, b) => a.quando - b.quando)[0];
    if (x) return { x, agendado: true, atraso: agora - x.quando };
    return this.parada || !this.itens.length ? null : { x: this.itens[0], agendado: false, atraso: 0 };
  }

  comeca({ x, agendado }) {
    x.estado = 'rodando';
    if (agendado) x.feitas++;
    this.#grava();
  }

  /** `fim`: 'feito', 'parado' (Esc), 'falhou', 'gasto' (/budget) ou 'objetivo' (/goal que não fechou). */
  termina({ x, agendado }, fim, agora = Date.now()) {
    delete x.estado;
    if (!agendado) {
      if (fim === 'feito') { this.itens = this.itens.filter((i) => i !== x); this.feitos++; } else { x.estado = fim; this.parada = fim; }
      if (!this.itens.length) this.parada = null; // vazia não fica parada: o próximo /queue já anda
    } else if (fim !== 'feito') x.estado = fim;
    else if (!x.limite) this.agendados = this.agendados.filter((i) => i !== x);
    else {
      if (x.feitas >= x.limite) x.estado = 'limite';
      if (x.tipo === 'dia') x.quando = proximaHora(x.hora, agora);
      else {
        x.quando += x.ms;
        if (x.quando < agora + MINIMO) x.quando = agora + x.ms; // os que venceram enquanto este rodava, ou com o computador dormindo, não se acumulam
      }
    }
    this.#grava();
  }
}
