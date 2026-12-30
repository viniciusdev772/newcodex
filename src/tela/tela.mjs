// Tela cheia sem piscar: guarda o quadro anterior e reescreve só as linhas que mudaram, numa atualização única.

// Tela alternativa, sem quebra automática, mouse com arrasto, colagem marcada, teclado estendido e, por fim, três
// perguntas: a cor de fundo, o que o terminal sabe fazer (Sixel é o 4) e o tamanho da célula. Quem não conhece ignora.
const ENTRA = '\x1b[?1049h\x1b[?7l\x1b[?1002h\x1b[?1006h\x1b[?2004h\x1b[>1u\x1b]11;?\x07\x1b[c\x1b[16t';
const SAI = '\x1b[<u\x1b[?2004l\x1b[?1006l\x1b[?1002l\x1b[?7h\x1b[?25h\x1b[0m\x1b[?1049l';

export class Tela {
  #quadro = [];
  #figuras = [];
  #ativa = false;
  #cursor = null;

  constructor(saida = process.stdout) { this.saida = saida; }
  get colunas() { return this.saida.columns || 80; }
  get linhas() { return this.saida.rows || 24; }

  entra() { this.#ativa = true; this.saida.write(ENTRA); }
  sai() { if (this.#ativa) this.saida.write(SAI); this.#ativa = false; }
  /** Esquece o quadro anterior: o próximo desenho reescreve tudo. */
  limpa() { this.#quadro = []; if (this.#ativa) this.saida.write('\x1b[2J'); }

  /** `figuras` são { x, y, linhas, chave, sixel() }, por cima do texto. Reescrever uma linha apaga o pedaço de figura que estava nela. */
  desenha(linhas, cursor, figuras = []) {
    if (!this.#ativa) return;
    let s = '';
    const reescritas = new Set();
    // Cada linha já vem com a largura inteira; apagar até o fim comeria a última coluna.
    linhas.forEach((l, i) => { if (l !== this.#quadro[i]) { s += `\x1b[${i + 1};1H${l}\x1b[0m`; reescritas.add(i); } });
    for (const f of figuras) {
      const nova = !this.#figuras.includes(f.chave) || Array.from({ length: f.linhas }, (_, i) => f.y + i).some((y) => reescritas.has(y));
      if (nova) s += `\x1b[${f.y + 1};${f.x + 1}H${f.sixel()}`;
    }
    this.#figuras = figuras.map((f) => f.chave);
    this.#quadro = linhas;
    this.#cursor = cursor;
    this.#escreve(s);
  }

  #escreve(s) {
    const c = this.#cursor;
    this.saida.write(`\x1b[?2026h\x1b[?25l${s}${c ? `\x1b[${c.y + 1};${c.x + 1}H\x1b[?25h` : '\x1b[?25l'}\x1b[?2026l`);
  }

  /**
   * Entre dois quadros, muda só pedaços de linhas: [{ y, linha, pedacos: [[coluna, texto]] }], em que `linha` é ela inteira, como fica.
   * false: não escreveu, porque a tela vai ser refeita ou porque o terminal ainda não engoliu o que já foi (SSH lento).
   */
  remenda(mudancas) {
    if (!this.#ativa || this.saida.writableNeedDrain || mudancas.some(({ y }) => this.#quadro[y] === undefined)) return false;
    let s = '';
    for (const { y, linha, pedacos } of mudancas) {
      for (const [x, texto] of pedacos) s += `\x1b[${y + 1};${x + 1}H${texto}`;
      this.#quadro = this.#quadro.with(y, linha);
    }
    if (s) this.#escreve(s);
    return true;
  }
}
