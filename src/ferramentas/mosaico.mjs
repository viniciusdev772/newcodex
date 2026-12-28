// Imagem feita só de texto colorido: aparece em qualquer terminal, sem protocolo nenhum.
// Cada célula tem duas cores e um desenho; o motor escolhe o trio que menos erra em relação à imagem.
// Só usa U+2580–259F: o VS Code (e outros) desenha esses blocos sozinho, sem depender da fonte, sem emendas e sem mexer na cor.

/** Pontos medidos por célula: divisíveis por oitavos, que é a precisão dos blocos. */
const [CW, CH] = [8, 16];
const PONTOS = CW * CH;
const BAIXO = '▁▂▃▄▅▆▇'; // n oitavos de baixo para cima
const LADO = '▏▎▍▌▋▊▉'; // n oitavos da esquerda para a direita
const CANTOS = ['▘', '▝', '▖', '▗', '▚']; // os outros são estes com as cores trocadas

/** Muda o tamanho pela média da área, pesando a cor pela opacidade: borda transparente não puxa para o preto. */
export function redimensiona({ w, h, bgra }, nw, nh) {
  const saida = Buffer.alloc(nw * nh * 4);
  for (let y = 0; y < nh; y++) {
    const [y0, y1] = [Math.floor((y * h) / nh), Math.max(Math.floor(((y + 1) * h) / nh), Math.floor((y * h) / nh) + 1)];
    for (let x = 0; x < nw; x++) {
      const [x0, x1] = [Math.floor((x * w) / nw), Math.max(Math.floor(((x + 1) * w) / nw), Math.floor((x * w) / nw) + 1)];
      let [b, g, r, a] = [0, 0, 0, 0];
      for (let j = y0; j < y1; j++) for (let p = (j * w + x0) * 4, fim = (j * w + x1) * 4; p < fim; p += 4) { const o = bgra[p + 3]; b += bgra[p] * o; g += bgra[p + 1] * o; r += bgra[p + 2] * o; a += o; }
      const q = (y * nw + x) * 4;
      if (a) { saida[q] = b / a; saida[q + 1] = g / a; saida[q + 2] = r / a; saida[q + 3] = a / ((y1 - y0) * (x1 - x0)); }
    }
  }
  return { w: nw, h: nh, bgra: saida };
}

/** Quantas células a imagem ocupa sem distorcer. `proporcao` é largura/altura de uma célula. Imagem pequena cresce até dois pontos por célula. */
export function tamanhoEmCelulas({ w, h }, maxColunas, maxLinhas, proporcao) {
  const colunas = Math.min(maxColunas, Math.ceil(w / 2), (maxLinhas * w) / (h * proporcao));
  return [Math.max(1, Math.floor(colunas)), Math.min(maxLinhas, Math.max(1, Math.round((colunas * proporcao * h) / w)))];
}

/** As linhas de texto, já com as cores. O que é transparente fica com a cor padrão do terminal, seja qual for. */
// ponytail: exige 24 bits de cor, como o resto da tela; tabela de 256 se aparecer um terminal sem isso.
export function mosaico(foto, colunas, linhas) {
  const { w, bgra } = redimensiona(foto, colunas * CW, linhas * CH);
  const fileiras = new Float64Array(CH * 3); // soma das cores por fileira, coluna e canto da célula
  const pilhas = new Float64Array(CW * 3);
  const cantos = new Float64Array(4 * 3);
  const total = [0, 0, 0];
  const saida = [];
  for (let cy = 0; cy < linhas; cy++) {
    let texto = '';
    let antes = '';
    for (let cx = 0; cx < colunas; cx++) {
      fileiras.fill(0); pilhas.fill(0); cantos.fill(0); total.fill(0);
      const ponto = (x, y) => ((cy * CH + y) * w + cx * CW + x) * 4;
      let opaco = 0;
      for (let y = 0; y < CH; y++) for (let x = 0; x < CW; x++) opaco += bgra[ponto(x, y) + 3] / 255;
      if (opaco < PONTOS * 0.04) { texto += antes ? '\x1b[0m ' : ' '; antes = ''; continue; }
      // Na borda transparente o desenho segue a opacidade (no lugar do vermelho), com uma cor só: a do que é visível.
      const borda = opaco < PONTOS * 0.98;
      const visivel = [0, 0, 0];
      for (let y = 0; y < CH; y++) {
        for (let x = 0; x < CW; x++) {
          const p = ponto(x, y);
          const canto = (y >= CH / 2 ? 2 : 0) + (x >= CW / 2 ? 1 : 0);
          for (let c = 0; c < 3; c++) {
            const v = borda ? (c ? 0 : bgra[p + 3]) : bgra[p + 2 - c];
            fileiras[y * 3 + c] += v; pilhas[x * 3 + c] += v; cantos[canto * 3 + c] += v; total[c] += v;
            if (borda) visivel[c] += (bgra[p + 2 - c] * bgra[p + 3]) / 255;
          }
        }
      }
      // Menor erro quadrático com duas cores = maior soma de |cor|²/pontos nos dois lados.
      const ganho = (s, n) => (s[0] * s[0] + s[1] * s[1] + s[2] * s[2]) / n;
      let melhor = ganho(total, PONTOS) + PONTOS * 6; // diferença que não se vê fica numa cor só
      let desenho = ' ';
      let frente = null;
      let n = 0;
      const tenta = (s, pontos, d) => {
        const g = ganho(s, pontos) + ganho([total[0] - s[0], total[1] - s[1], total[2] - s[2]], PONTOS - pontos);
        if (g > melhor) { melhor = g; desenho = d; frente = [...s]; n = pontos; }
      };
      const soma = [0, 0, 0];
      for (let i = 0; i < 7; i++) { for (const y of [CH - 1 - i * 2, CH - 2 - i * 2]) for (let c = 0; c < 3; c++) soma[c] += fileiras[y * 3 + c]; tenta(soma, (i + 1) * 2 * CW, BAIXO[i]); }
      soma.fill(0);
      for (let i = 0; i < 7; i++) { for (let c = 0; c < 3; c++) soma[c] += pilhas[i * 3 + c]; tenta(soma, (i + 1) * CH, LADO[i]); }
      for (let i = 0; i < 4; i++) tenta([cantos[i * 3], cantos[i * 3 + 1], cantos[i * 3 + 2]], PONTOS / 4, CANTOS[i]);
      tenta([0, 1, 2].map((c) => cantos[c] + cantos[9 + c]), PONTOS / 2, CANTOS[4]);

      const cor = (s, pontos) => s.map((v) => Math.min(255, Math.max(0, Math.round(v / pontos)))).join(';');
      let estilo;
      if (borda && !frente) { // meio transparente por igual: arredonda
        if (opaco < PONTOS / 2) { texto += antes ? '\x1b[0m ' : ' '; antes = ''; continue; }
        estilo = `0;48;2;${cor(visivel, opaco)}`;
      } else if (borda) estilo = `0;${frente[0] / n < (total[0] - frente[0]) / (PONTOS - n) ? '7;' : ''}38;2;${cor(visivel, opaco)}`; // 7: o desenho é a parte vazia
      else estilo = `0;${frente ? `38;2;${cor(frente, n)};` : ''}48;2;${frente ? cor(total.map((v, c) => v - frente[c]), PONTOS - n) : cor(total, PONTOS)}`;
      if (estilo !== antes) texto += `\x1b[${estilo}m`;
      antes = estilo;
      texto += desenho;
    }
    saida.push(texto);
  }
  return saida;
}

/**
 * Dá para confiar no terminal que diz desenhar Sixel? No Windows, quem responde à pergunta costuma ser o console do sistema, e não
 * o programa que mostra a tela: o do VS Code diz que sim e não desenha nada. Só o Windows Terminal e o WezTerm desenham de fato.
 */
export function sixelDeVerdade(env = process.env, plataforma = process.platform) {
  if (plataforma !== 'win32') return true;
  return env.TERM_PROGRAM === 'WezTerm' || (Boolean(env.WT_SESSION) && !env.TERM_PROGRAM && !env.TERMINAL_EMULATOR);
}
