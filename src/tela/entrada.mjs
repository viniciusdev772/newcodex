// Teclado e mouse: transforma o que o terminal manda em eventos, e guarda o texto que está sendo escrito.
import { ETIQUETA } from '../ferramentas/colar.mjs';
import { colunas, fatia, grafemas, largura } from './texto.mjs';

// Etiqueta de algo colado se comporta como uma letra só: o cursor não entra nela e apagar leva inteira.
const [ETIQUETA_FIM, ETIQUETA_COMECO] = [new RegExp(`${ETIQUETA.source}$`), new RegExp(`^${ETIQUETA.source}`)];
const [PALAVRA_ANTES, PALAVRA_DEPOIS] = [new RegExp(`(?:${ETIQUETA.source}|\\S*)\\s*$`), new RegExp(`^\\s*(?:${ETIQUETA.source}|\\S*)`)];
const TODAS = new RegExp(ETIQUETA.source, 'g');
const MOVE = new Set(['esquerda', 'direita', 'ctrl+esquerda', 'ctrl+direita', 'inicio', 'fim', 'cima', 'baixo']);

const LETRAS = { A: 'cima', B: 'baixo', C: 'direita', D: 'esquerda', H: 'inicio', F: 'fim', Z: 'shift+tab', P: 'f1', Q: 'f2', R: 'f3' };
const NUMEROS = { 1: 'inicio', 3: 'apaga', 4: 'fim', 5: 'pgcima', 6: 'pgbaixo', 7: 'inicio', 8: 'fim', 12: 'f2', 13: 'f3' };
const CONTROLES = { '\r': 'enter', '\n': 'quebra', '\t': 'tab', '\x7f': 'volta', '\b': 'volta', '\x1b': 'esc', '\0': 'ctrl+espaço' };

function teclaEstendida(codigo, mod) {
  const letra = String.fromCodePoint(codigo);
  if (codigo === 13) return { tecla: mod & 7 ? 'quebra' : 'enter' }; // Shift, Alt ou Ctrl com Enter: linha nova
  if (codigo === 9) return { tecla: mod & 1 ? 'shift+tab' : 'tab' };
  if (codigo === 127) return { tecla: mod & 6 ? 'ctrl+w' : 'volta' };
  if (CONTROLES[letra]) return { tecla: CONTROLES[letra] };
  if (mod & 4) return { tecla: letra === 'j' ? 'quebra' : `ctrl+${letra}` };
  if (mod & 2) return { tecla: `alt+${letra}` };
  return { texto: mod & 1 ? letra.toUpperCase() : letra };
}

/** Decodificador com memória: colagem e sequências podem chegar em pedaços. */
export class Decodificador {
  #resto = '';
  #colando = null;

  /** Devolve eventos { tecla }, { texto }, { cola }, { fundo }, { sabe }, { celula } ou { roda | mouse, x, y }. */
  le(pedaco) {
    let s = this.#resto + pedaco;
    this.#resto = '';
    const saida = [];
    // Terminal sem marcação de colagem: algo depois de um Enter no mesmo pacote só pode ter sido colado.
    if (this.#colando === null && !s.includes('\x1b') && /[^\r\n][\r\n]+[^\r\n]/.test(s)) return [{ cola: normaliza(s) }];
    while (s) {
      if (this.#colando !== null) {
        const fim = s.indexOf('\x1b[201~');
        if (fim < 0) {
          // O marcador de fim pode estar cortado ao meio: segura o começo dele.
          const corte = s.match(/\x1b(\[(2(0(1)?)?)?)?$/)?.index ?? s.length;
          this.#colando += s.slice(0, corte);
          this.#resto = s.slice(corte);
          return saida;
        }
        saida.push({ cola: normaliza(this.#colando + s.slice(0, fim)) });
        this.#colando = null;
        s = s.slice(fim + 6);
        continue;
      }
      let m;
      if (s.startsWith('\x1b[200~')) { this.#colando = ''; s = s.slice(6); continue; }
      if ((m = s.match(/^\x1b\[<(\d+);(\d+);(\d+)([Mm])/))) {
        const botao = Number(m[1]);
        const onde = { x: Number(m[2]) - 1, y: Number(m[3]) - 1 };
        if (botao === 64 || botao === 65) saida.push({ roda: botao === 64 ? -1 : 1, ...onde });
        else if (botao === 0) saida.push({ mouse: m[4] === 'M' ? 'aperta' : 'solta', ...onde });
        else if (botao === 32) saida.push({ mouse: 'arrasta', ...onde });
      } else if ((m = s.match(/^\x1b\](\d+);([^\x07\x1b]*)(?:\x07|\x1b\\)/))) {
        if (m[1] === '11') saida.push({ fundo: m[2] }); // resposta do terminal: a cor de fundo dele
      } else if (/^\x1b\](1(1(;[^\x07\x1b]{0,60}\x1b?)?)?)?$/.test(s)) {
        this.#resto = s;
        return saida;
      } else if ((m = s.match(/^\x1b\[\?([\d;]*)c/))) saida.push({ sabe: m[1].split(';').map(Number) }); // o que o terminal sabe fazer
      else if ((m = s.match(/^\x1b\[6;(\d+);(\d+)t/))) saida.push({ celula: { h: Number(m[1]), w: Number(m[2]) } });
      else if ((m = s.match(/^\x1b\[27;(\d+);(\d+)~/) ?? s.match(/^\x1b\[(\d+)(?::\d*)*(?:;(\d+)(?::\d+)?)?(?:;[\d:]*)?u/))) {
        // Teclado estendido (Shift+Enter e afins chegam assim nos terminais que sabem mandar).
        const [codigo, mods] = m[0].endsWith('~') ? [Number(m[2]), Number(m[1])] : [Number(m[1]), Number(m[2] ?? 1)];
        saida.push(teclaEstendida(codigo, mods - 1));
      } else if ((m = s.match(/^\x1b[[O](?:(\d+)(?:;(\d+))?)?([A-Za-z~])/))) {
        const nome = m[3] === '~' ? NUMEROS[m[1]] : LETRAS[m[3]];
        const mod = Number(m[2] ?? 1) - 1;
        if (nome) saida.push({ tecla: `${mod & 4 ? 'ctrl+' : ''}${mod & 2 ? 'alt+' : ''}${mod & 1 && !nome.startsWith('shift') ? 'shift+' : ''}${nome}` });
      } else if (/^\x1b(\[[<\d;?]*|O)$/.test(s)) {
        this.#resto = s; // sequência cortada: espera o próximo pacote
        return saida;
      } else if ((m = s.match(/^\x1b\[[\x20-\x3f]*[\x40-\x7e]/))) {
        // sequência que não usamos
      } else if ((m = s.match(/^\x1b([\r\n])/))) saida.push({ tecla: 'quebra' });
      else if ((m = s.match(/^\x1b([a-z\d\x7f])/))) saida.push({ tecla: m[1] === '\x7f' ? 'ctrl+w' : `alt+${m[1]}` });
      else if ((m = s.match(/^[^\x00-\x1f\x7f]+/))) saida.push({ texto: m[0] });
      else {
        m = [s[0]];
        saida.push({ tecla: CONTROLES[s[0]] ?? `ctrl+${String.fromCharCode(s.charCodeAt(0) + 96)}` });
      }
      s = s.slice(m[0].length);
    }
    return saida;
  }
}
const normaliza = (s) => s.replace(/\r\n?/g, '\n').replaceAll('\t', '    ').replace(/[\x00-\x09\x0b-\x1f\x7f]/g, '');

/** Caixa de texto com várias linhas. O cursor fica entre `antes` e `depois`. */
export class Editor {
  antes = '';
  depois = '';
  marca = null; // onde a seleção começou; ela vai daí até o cursor
  #historico = [];
  #i = 0;

  get texto() { return this.antes + this.depois; }
  define(t) { this.antes = t; this.depois = ''; this.marca = null; }
  insere(t) { this.tiraSelecao(); this.antes += t; }
  vaiPara(p) { const t = this.texto; this.antes = t.slice(0, p); this.depois = t.slice(p); }

  /** [de, até] do que está selecionado, ou null. */
  get selecao() {
    const c = this.antes.length;
    return this.marca === null || this.marca === c || this.marca > this.texto.length ? null : [Math.min(this.marca, c), Math.max(this.marca, c)];
  }
  get selecionado() { return this.texto.slice(...this.selecao ?? [0, 0]); }
  tiraSelecao() {
    const s = this.selecao;
    const t = this.texto;
    this.marca = null;
    if (s) { this.antes = t.slice(0, s[0]); this.depois = t.slice(s[1]); }
    return Boolean(s);
  }
  /** Troca um trecho onde ele estiver, sem mover o cursor; trocar por nada leva junto o espaço depois dele. */
  troca(de, para) {
    for (const lado of ['antes', 'depois']) {
      const i = this[lado].indexOf(de);
      if (i < 0) continue;
      const fim = i + de.length;
      this[lado] = this[lado].slice(0, i) + para + this[lado].slice(!para && this[lado][fim] === ' ' ? fim + 1 : fim);
      return;
    }
  }

  /** Esvazia e devolve o texto, guardando-o para a seta para cima. */
  envia() {
    const t = this.texto.trim();
    if (t && t !== this.#historico.at(-1)) this.#historico.push(t);
    this.#i = this.#historico.length;
    this.define('');
    return t;
  }

  #volta(re) { const m = this.antes.match(re)?.[0] ?? ''; this.antes = this.antes.slice(0, this.antes.length - m.length); return m; }
  #avanca(re) { const m = this.depois.match(re)?.[0] ?? ''; this.depois = this.depois.slice(m.length); return m; }

  #linha(d, selecionando) {
    const inicio = this.antes.lastIndexOf('\n') + 1;
    const coluna = this.antes.length - inicio;
    const texto = this.texto;
    let alvo;
    if (d < 0 && inicio > 0) alvo = [texto.lastIndexOf('\n', inicio - 2) + 1, inicio - 1];
    if (d > 0 && this.depois.includes('\n')) {
      const de = this.antes.length + this.depois.indexOf('\n') + 1;
      const ate = texto.indexOf('\n', de);
      alvo = [de, ate < 0 ? texto.length : ate];
    }
    if (alvo) {
      const p = Math.min(alvo[0] + coluna, alvo[1]);
      this.antes = texto.slice(0, p);
      this.depois = texto.slice(p);
    } else if (selecionando) this.vaiPara(d < 0 ? 0 : texto.length);
    else if (this.#historico[this.#i + d] !== undefined) this.define(this.#historico[this.#i += d]);
    else if (d > 0 && this.#i < this.#historico.length) { this.#i = this.#historico.length; this.define(''); }
  }

  /** Trata uma tecla de edição; devolve false se não é com ele. */
  tecla(t) {
    const grafemaFinal = () => this.antes.match(ETIQUETA_FIM)?.[0] ?? grafemas(this.antes).at(-1) ?? '';
    const grafemaInicial = () => this.depois.match(ETIQUETA_COMECO)?.[0] ?? grafemas(this.depois)[0] ?? '';
    const [palavraAntes, palavraDepois] = [PALAVRA_ANTES, PALAVRA_DEPOIS];
    const s = this.selecao;
    if (t === 'ctrl+a') { this.vaiPara(this.texto.length); this.marca = 0; return true; }
    if (t?.includes('shift+') && MOVE.has(t.replace('shift+', ''))) { // Shift leva a seleção junto com o cursor
      const de = s ? this.marca : this.antes.length;
      const move = t.replace('shift+', '');
      this.marca = null;
      if (move === 'cima' || move === 'baixo') this.#linha(move === 'cima' ? -1 : 1, true); else this.tecla(move);
      this.marca = de;
      return true;
    }
    if (s && (t === 'volta' || t === 'apaga')) return this.tiraSelecao();
    if (t !== 'quebra') this.marca = null;
    if (s && (t === 'esquerda' || t === 'direita')) { this.vaiPara(s[t === 'esquerda' ? 0 : 1]); return true; }
    switch (t) {
      case 'quebra': this.insere('\n'); break;
      case 'volta': this.antes = this.antes.slice(0, this.antes.length - grafemaFinal().length); break;
      case 'apaga': this.depois = this.depois.slice(grafemaInicial().length); break;
      case 'esquerda': { const g = grafemaFinal(); this.antes = this.antes.slice(0, this.antes.length - g.length); this.depois = g + this.depois; break; }
      case 'direita': { const g = grafemaInicial(); this.depois = this.depois.slice(g.length); this.antes += g; break; }
      case 'ctrl+esquerda': this.depois = this.#volta(palavraAntes) + this.depois; break;
      case 'ctrl+direita': this.antes += this.#avanca(palavraDepois); break;
      case 'inicio': this.depois = this.#volta(/[^\n]*$/) + this.depois; break;
      case 'fim': this.antes += this.#avanca(/^[^\n]*/); break;
      case 'ctrl+w': this.#volta(palavraAntes); break;
      case 'ctrl+u': this.#volta(/[^\n]*$/); break;
      case 'ctrl+k': this.#avanca(/^[^\n]*/); break;
      case 'cima': this.#linha(-1); break;
      case 'baixo': this.#linha(1); break;
      default: return false;
    }
    return true;
  }

  /** Linhas para desenhar em `max` colunas, no máximo `altura` delas, e onde fica o cursor. */
  desenho(max, altura) {
    const inicios = []; // posição no texto em que cada linha da tela começa
    let p = 0;
    const linhas = this.texto.split('\n').flatMap((l) => {
      const partes = fatia(l, max);
      for (const x of partes) { inicios.push(p); p += x.length; }
      p++; // a quebra de linha
      return partes;
    });
    const ate = this.antes.split('\n').flatMap((l) => fatia(l, max));
    let y = ate.length - 1;
    let x = largura(ate.at(-1));
    if (x >= max) { x = 0; y++; if (linhas.length <= y) { linhas.push(''); inicios.push(this.texto.length); } }
    const topo = Math.max(0, Math.min(y - altura + 1, linhas.length - altura));
    return { linhas: linhas.slice(topo, topo + altura), x, y: y - topo, inicios: inicios.slice(topo, topo + altura), todas: { linhas, inicios, topo } };
  }

  /** A posição no texto do ponto (x, y) de um desenho. Fora dele, vale o ponto mais perto; dentro de uma etiqueta, a ponta mais perto. */
  posicao({ todas: { linhas, inicios, topo } }, x, y) {
    const i = Math.max(0, Math.min(linhas.length - 1, topo + y));
    const p = inicios[i] + (x > 0 ? colunas(linhas[i], 0, x).length : 0);
    for (const m of this.texto.matchAll(TODAS)) if (p > m.index && p < m.index + m[0].length) return p - m.index < m[0].length / 2 ? m.index : m.index + m[0].length;
    return p;
  }
}
