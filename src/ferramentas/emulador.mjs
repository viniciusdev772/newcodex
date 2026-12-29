// Um terminal de mentira: recebe o que um programa imprime e diz o que estaria na tela. Só texto e vídeo invertido; cor não interessa aqui.
// Puro: não abre nada, para ser testado sozinho. Quem fala com o programa é pty.mjs.
import { largura } from '../tela/texto.mjs';

const GUARDA = 2000; // linhas que rolaram para fora da tela
const TEXTO_MAX = 4096; // de um título ou de outra sequência que ninguém mostra
/** O conjunto de desenho do VT100, que o ncurses ainda usa para as molduras. */
const MOLDURA = Object.fromEntries([...'`afgjklmnopqrstuvwxyz{|}~'].map((c, i) => [c, '◆▒°±┘┐┌└┼⎺⎻─⎼⎽├┤┴┬│≤≥π≠£·'[i]]));
const DE_TEXTO = /[\x20-\x7e\xa0-\u{10ffff}]+/uy;

const vazias = (n) => Array(n).fill(' ');

export class Emulador {
  constructor(colunas = 80, linhas = 24) {
    Object.assign(this, { colunas, linhas });
    this.#zera();
  }

  #zera() {
    this.principal = this.#tela();
    this.outra = null; // a tela alternativa, quando em uso (vim, less, htop)
    this.passadas = []; // linhas que saíram por cima
    this.saiu = 0; // quantas saíram ao todo: a posição absoluta da primeira linha da tela
    Object.assign(this, { x: 0, y: 0, vira: false, cima: 0, baixo: this.linhas - 1, inverso: false, salvo: null, salvoFora: null });
    this.modos = { aplicacao: false, origem: false, vira: true, cursor: true, cola: false, insere: false };
    this.conjuntos = ['B', 'B'];
    this.conjunto = 0;
    this.tabs = new Set(Array.from({ length: Math.ceil(this.colunas / 8) }, (_, i) => i * 8));
    this.estado = 'texto';
    this.seq = '';
    this.ultimo = ' ';
    this.titulo = '';
    this.resposta = ''; // o que um terminal responderia ao programa; quem escreve de volta é o dono
  }

  #linha() { return { c: vazias(this.colunas), inv: null, junta: false }; } // junta: continua a de cima, que encheu
  #tela() { return Array.from({ length: this.linhas }, () => this.#linha()); }
  get alternativa() { return this.outra !== null; }
  get tela() { return this.outra ?? this.principal; }

  // ---------- leitura ----------

  /** Uma linha da tela, sem os espaços do fim. */
  static texto(l) { return l.c.join('').trimEnd(); }

  /**
   * Linhas a partir da posição absoluta `de` (padrão: só a tela): [{ n, texto, y }]. A que encheu e continuou na de baixo vem inteira,
   * numa só, e por isso `de` pode andar para trás até o começo dela.
   */
  le(de = this.alternativa ? 0 : this.saiu) {
    const base = this.alternativa ? 0 : this.saiu - this.passadas.length;
    const todas = this.alternativa ? this.outra : [...this.passadas, ...this.principal];
    let i = Math.max(0, Math.min(de - base, todas.length));
    while (i > 0 && todas[i]?.junta) i--;
    const saida = [];
    for (; i < todas.length; i++) {
      const l = todas[i];
      const inteira = todas[i + 1]?.junta; // os espaços do fim são do texto, que segue
      const t = inteira ? l.c.join('') : Emulador.texto(l);
      if (l.junta && saida.length) saida.at(-1).texto += t;
      else saida.push({ n: base + i, y: base + i - (this.alternativa ? 0 : this.saiu), texto: t });
    }
    return saida;
  }

  /** A linha em que o cursor está, inteira, com o que há antes e depois dele. */
  get linhaDoCursor() {
    const t = this.tela;
    let y = this.y;
    while (y > 0 && t[y].junta) y--;
    let s = t[y].c.join('');
    while (t[++y]?.junta) s += t[y].c.join('');
    return s.trimEnd();
  }

  /** Os trechos em vídeo invertido: num menu, é só assim que o programa mostra qual está escolhido. */
  get realcados() {
    return this.tela.flatMap((l, y) => {
      if (!l.inv) return [];
      const saida = [];
      for (let x = 0; x < this.colunas; x++) if (l.inv[x]) { if (l.inv[x - 1] && saida.length) saida.at(-1).texto += l.c[x]; else saida.push({ y, texto: l.c[x] }); }
      return saida.map((s) => ({ ...s, texto: s.texto.trim() })).filter((s) => s.texto);
    });
  }

  // ---------- escrita ----------

  escreve(dados) {
    for (let i = 0; i < dados.length;) {
      if (this.estado === 'texto') {
        DE_TEXTO.lastIndex = i;
        const m = DE_TEXTO.exec(dados);
        if (m) { this.#texto(m[0]); i += m[0].length; continue; }
      }
      this.#byte(dados[i++]);
    }
  }

  #texto(s) {
    const troca = this.conjuntos[this.conjunto] === '0';
    for (const c of s) this.#poe(troca ? MOLDURA[c] ?? c : c, c < '\x7f' ? 1 : largura(c));
  }

  #poe(c, w) {
    const { tela } = this;
    if (!w) { // acento solto, seletor de emoji: fica na célula de antes
      let x = this.vira ? this.x : this.x - 1;
      if (x > 0 && tela[this.y].c[x] === '') x--;
      if (x >= 0 && tela[this.y].c[x].length < 32) tela[this.y].c[x] += c;
      return;
    }
    if (this.vira || (w === 2 && this.x === this.colunas - 1)) {
      if (this.modos.vira) { this.x = 0; this.#desce(); this.tela[this.y].junta = true; }
      else this.x = this.colunas - w;
      this.vira = false;
    }
    const l = tela[this.y];
    if (this.modos.insere) { this.#abreVao(l, w); }
    this.#solta(l, this.x);
    if (w === 2) this.#solta(l, this.x + 1);
    l.c[this.x] = c;
    if (w === 2) l.c[this.x + 1] = '';
    if (this.inverso || l.inv) { l.inv ??= new Uint8Array(this.colunas); l.inv.fill(this.inverso ? 1 : 0, this.x, this.x + w); }
    this.ultimo = c;
    this.x += w;
    if (this.x >= this.colunas) { this.x = this.colunas - 1; this.vira = true; }
  }

  /** Escrever por cima de meia letra larga apaga a outra metade. */
  #solta(l, x) {
    if (l.c[x] === '' && x > 0) l.c[x - 1] = ' ';
    if (l.c[x + 1] === '') l.c[x + 1] = ' ';
  }

  #desce() {
    if (this.y === this.baixo) this.#rola(1);
    else if (this.y < this.linhas - 1) this.y++;
  }

  /** Rola a região: n > 0 sobe o texto. Só o que sai do alto da tela principal inteira fica guardado. */
  #rola(n, de = this.cima) {
    const { tela } = this;
    const guarda = n > 0 && !this.alternativa && de === 0;
    for (let k = Math.min(Math.abs(n), this.baixo - de + 1); k > 0; k--) {
      if (n > 0) {
        const [l] = tela.splice(de, 1);
        if (guarda) { this.passadas.push(l); this.saiu++; }
        tela.splice(this.baixo, 0, this.#linha());
        if (de) tela[de].junta = false; // a de cima dela saiu
      } else {
        tela[de].junta = false;
        tela.splice(this.baixo, 1);
        tela.splice(de, 0, this.#linha());
      }
    }
    if (this.passadas.length > GUARDA * 1.2) this.passadas.splice(0, this.passadas.length - GUARDA);
  }

  #vai(x, y) {
    this.vira = false;
    this.x = Math.max(0, Math.min(this.colunas - 1, x));
    this.y = Math.max(0, Math.min(this.linhas - 1, y));
  }

  #apaga(l, de, ate) {
    if (de > 0 && l.c[de] === '') l.c[de - 1] = ' ';
    if (l.c[ate] === '') l.c[ate] = ' ';
    l.c.fill(' ', de, ate);
    if (l.inv) l.inv.fill(0, de, ate);
    if (de === 0) l.junta = false;
  }
  #apagaLinhas(de, ate) { for (let y = de; y < ate; y++) this.#apaga(this.tela[y], 0, this.colunas); }

  #abreVao(l, n) {
    n = Math.min(n, this.colunas - this.x);
    l.c.splice(this.x, 0, ...vazias(n));
    l.c.length = this.colunas;
    if (l.inv) { l.inv.copyWithin(this.x + n, this.x); l.inv.fill(0, this.x, this.x + n); }
  }
  #fechaVao(l, n) {
    n = Math.min(n, this.colunas - this.x);
    l.c.splice(this.x, n);
    l.c.push(...vazias(n));
    if (l.inv) { l.inv.copyWithin(this.x, this.x + n); l.inv.fill(0, this.colunas - n); }
  }

  #byte(c) {
    if (this.estado === 'cadeia') { // título, cor de fundo, imagem: vai até BEL ou ESC \
      if (c === '\x07' || c === '\x9c' || (c === '\\' && this.seq.endsWith('\x1b'))) return this.#cadeia();
      if (c === '\x18' || c === '\x1a') { this.estado = 'texto'; return undefined; }
      if (this.seq.endsWith('\x1b')) { this.estado = 'esc'; this.seq = ''; return this.#byte(c); } // não era o fim: é outra sequência
      if (this.seq.length < TEXTO_MAX || c === '\x1b') this.seq = this.seq.slice(0, TEXTO_MAX) + c;
      return undefined;
    }
    if (c < ' ' || (c >= '\x7f' && c <= '\x9f')) return this.#controle(c);
    if (this.estado === 'esc') return this.#esc(c);
    if (this.estado === 'csi') {
      if (c >= '@' && c <= '~') { this.estado = 'texto'; return this.#csi(c, this.seq); }
      if (this.seq.length < 256) this.seq += c;
      return undefined;
    }
    if (this.estado === 'texto') this.#texto(c); // meio par de UTF-16
    return undefined;
  }

  #controle(c) {
    switch (c) {
      case '\x1b': this.estado = 'esc'; this.seq = ''; break;
      case '\x18': case '\x1a': this.estado = 'texto'; break;
      case '\b': this.vira = false; if (this.x > 0) this.x--; break;
      case '\t': { let x = this.x + 1; while (x < this.colunas - 1 && !this.tabs.has(x)) x++; this.#vai(x, this.y); break; }
      case '\n': case '\v': case '\f': this.vira = false; this.#desce(); break;
      case '\r': this.vira = false; this.x = 0; break;
      case '\x0e': this.conjunto = 1; break;
      case '\x0f': this.conjunto = 0; break;
      default: // o resto não aparece
    }
  }

  #cadeia() {
    this.estado = 'texto';
    const m = /^\](?:0|2);([^\x1b]*)/.exec(this.seq);
    if (m) this.titulo = m[1];
  }

  #guarda() { return { x: this.x, y: this.y, inverso: this.inverso, conjuntos: [...this.conjuntos], conjunto: this.conjunto }; }
  #volta(s) { if (s) { Object.assign(this, { inverso: s.inverso, conjuntos: [...s.conjuntos], conjunto: s.conjunto }); this.#vai(s.x, s.y); } else this.#vai(0, 0); }

  #esc(c) {
    if (this.seq) { // ESC ( 0 e parecidas
      const n = '()'.indexOf(this.seq);
      if (n >= 0) this.conjuntos[n] = c;
      this.estado = 'texto';
      return;
    }
    if ('()*+-./#% '.includes(c)) { this.seq = c; return; }
    this.estado = 'texto';
    switch (c) {
      case '[': this.estado = 'csi'; this.seq = ''; break;
      case ']': case 'P': case '_': case '^': case 'X': this.estado = 'cadeia'; this.seq = c; break;
      case '7': this.salvo = this.#guarda(); break;
      case '8': this.#volta(this.salvo); break;
      case 'D': this.vira = false; this.#desce(); break;
      case 'E': this.vira = false; this.x = 0; this.#desce(); break;
      case 'M': this.vira = false; if (this.y === this.cima) this.#rola(-1); else if (this.y > 0) this.y--; break;
      case 'H': this.tabs.add(this.x); break;
      case 'c': { const { resposta, passadas, saiu } = this; this.#zera(); Object.assign(this, { resposta, passadas, saiu }); break; }
      default: // teclado numérico e outros que não mudam a tela
    }
  }

  #csi(c, seq) {
    const m = /^([?>=<]?)([\d;:]*)([ -/]*)$/.exec(seq);
    if (!m) return;
    const [, marca, numeros, meio] = m;
    const ns = numeros.split(';').map((n) => Math.min(Number.parseInt(n, 10) || 0, 9999));
    const n = Math.max(1, ns[0]);
    if (meio) { if (meio === '!' && c === 'p') { Object.assign(this, { cima: 0, baixo: this.linhas - 1, inverso: false }); Object.assign(this.modos, { origem: false, vira: true, insere: false, aplicacao: false, cursor: true }); } return; }
    if (marca) {
      if (marca === '?' && (c === 'h' || c === 'l')) for (const x of ns) this.#modo(x, c === 'h');
      if (marca === '>' && c === 'c') this.resposta += '\x1b[>0;0;0c';
      return;
    }
    const { tela, x, y } = this;
    const l = tela[y];
    const topo = this.modos.origem ? this.cima : 0;
    // Quem está dentro da região não passa da borda dela.
    const alto = y >= this.cima ? this.cima : 0;
    const chao = y <= this.baixo ? this.baixo : this.linhas - 1;
    const naRegiao = y >= this.cima && y <= this.baixo;
    switch (c) {
      case '@': this.vira = false; this.#abreVao(l, n); break;
      case 'A': this.#vai(x, Math.max(alto, y - n)); break;
      case 'B': case 'e': this.#vai(x, Math.min(chao, y + n)); break;
      case 'C': case 'a': this.#vai(x + n, y); break;
      case 'D': this.#vai(x - n, y); break;
      case 'E': this.#vai(0, Math.min(chao, y + n)); break;
      case 'F': this.#vai(0, Math.max(alto, y - n)); break;
      case 'G': case '`': this.#vai(n - 1, y); break;
      case 'H': case 'f': this.#vai((ns[1] || 1) - 1, Math.min(topo + n - 1, this.modos.origem ? this.baixo : this.linhas - 1)); break;
      case 'd': this.#vai(x, topo + n - 1); break;
      case 'I': for (let i = 0; i < Math.min(n, this.colunas); i++) this.#controle('\t'); break;
      case 'Z': { let t = x; for (let i = 0; i < n && t > 0; i++) do t--; while (t > 0 && !this.tabs.has(t)); this.#vai(t, y); break; }
      case 'J':
        this.vira = false;
        if (ns[0] === 0) { this.#apaga(l, x, this.colunas); this.#apagaLinhas(y + 1, this.linhas); }
        else if (ns[0] === 1) { this.#apagaLinhas(0, y); this.#apaga(l, 0, x + 1); }
        else if (ns[0] === 2) this.#apagaLinhas(0, this.linhas);
        else if (ns[0] === 3) this.passadas = [];
        break;
      case 'K': this.vira = false; this.#apaga(l, ns[0] ? 0 : x, ns[0] === 1 ? x + 1 : this.colunas); break;
      case 'X': this.vira = false; this.#apaga(l, x, Math.min(this.colunas, x + n)); break;
      case 'P': this.vira = false; this.#fechaVao(l, n); break;
      case 'L': if (naRegiao) { this.#rola(-n, y); this.#vai(0, y); } break;
      case 'M': if (naRegiao) { this.#tira(n, y); this.#vai(0, y); } break;
      case 'S': this.#rola(n); break;
      case 'T': if (ns.length < 2) this.#rola(-n); break;
      case 'b': this.#texto(this.ultimo.repeat(Math.min(n, this.colunas * this.linhas))); break;
      case 'g': if (ns[0] === 3) this.tabs.clear(); else this.tabs.delete(x); break;
      case 'h': case 'l': if (ns.includes(4)) this.modos.insere = c === 'h'; break;
      case 'm': this.#estilo(numeros); break;
      case 'n': if (ns[0] === 5) this.resposta += '\x1b[0n'; else if (ns[0] === 6) this.resposta += `\x1b[${y - topo + 1};${x + 1}R`; break;
      case 'c': if (!ns[0]) this.resposta += '\x1b[?1;2c'; break;
      case 'r': {
        const [de, ate] = [n - 1, Math.min(ns[1] || this.linhas, this.linhas) - 1];
        if (de < ate) { Object.assign(this, { cima: de, baixo: ate }); this.#vai(0, this.modos.origem ? de : 0); }
        break;
      }
      case 's': this.salvo = this.#guarda(); break;
      case 'u': this.#volta(this.salvo); break;
      default: // relatórios e pedidos de janela
    }
  }

  /** Apagar linhas no meio da tela não é rolar: o que sai dali não vai para as guardadas. */
  #tira(n, de) {
    for (let k = Math.min(n, this.baixo - de + 1); k > 0; k--) { this.tela.splice(de, 1); this.tela.splice(this.baixo, 0, this.#linha()); }
    this.tela[de].junta = false;
  }

  #estilo(numeros) {
    const partes = numeros.split(';');
    for (let i = 0; i < partes.length; i++) {
      const v = Number.parseInt(partes[i], 10) || 0;
      if ((v === 38 || v === 48 || v === 58) && !partes[i].includes(':')) i += partes[i + 1] === '5' ? 2 : partes[i + 1] === '2' ? 4 : 0; // os números de uma cor não são estilos
      else if (v === 7) this.inverso = true;
      else if (v === 0 || v === 27) this.inverso = false;
    }
  }

  #modo(n, liga) {
    switch (n) {
      case 1: this.modos.aplicacao = liga; break;
      case 6: this.modos.origem = liga; this.#vai(0, liga ? this.cima : 0); break;
      case 7: this.modos.vira = liga; this.vira = false; break;
      case 25: this.modos.cursor = liga; break;
      case 2004: this.modos.cola = liga; break;
      case 1048: if (liga) this.salvo = this.#guarda(); else this.#volta(this.salvo); break;
      case 47: case 1047: case 1049:
        if (liga === this.alternativa) break;
        if (liga) { if (n === 1049) this.salvoFora = this.#guarda(); this.outra = this.#tela(); }
        else { this.outra = null; if (n === 1049) this.#volta(this.salvoFora); }
        Object.assign(this, { cima: 0, baixo: this.linhas - 1, vira: false });
        break;
      default: // mouse, foco e os que só interessam a um terminal de verdade
    }
  }
}
