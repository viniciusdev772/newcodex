// O modo Game Dev na tela: a faixa com o corredor enquanto o agente trabalha, a abertura, o fechamento e a chave do /model.
// Tudo é função do tempo, e não do número do quadro: perder quadros não muda a velocidade. O corredor só reage a fatos que a
// tela já tem (arquivo editado, código de saída, subagentes, a prova do fim), e o que se conta no canto é contagem deles.
// Os desenhos são nossos.
import { tr } from '../idioma.mjs';
import { desenho, escreve, frente, fundo, linhas, lona, mudou, ponto, tinge } from './pixels.mjs';

export { escreve, mudou };

const V = 17; // quadrados por segundo
const [FREIA, ARRANCA] = [500, 400]; // ms
const J = 7; // metade de um salto, em quadrados andados
const ENTRA = 750; // ms para um corredor chegar ao lugar dele
const SURGE = 260; // ms para um objeto brotar do chão
const PASSO = 46; // quadrados entre os obstáculos do cenário
export const FESTA = { ok: 2600, erro: 2600, nada: 1500, parou: 900 }; // ms do final, por jeito de terminar
export const [ABERTURA, FECHAMENTO, BRILHO, VIRADA] = [1500, 460, 700, 280]; // ms
const QUADRO = { local: 50, ssh: 100 }; // ms entre quadros da faixa

const limita = (x, a = 0, b = 1) => Math.max(a, Math.min(b, x));
const suave = (x) => { x = limita(x); return x * x * (3 - 2 * x); };
const chega = (x) => 1 - (1 - limita(x)) ** 3;
const passa = (x) => { x = limita(x) - 1; return 1 + 2.7 * x ** 3 + 1.7 * x ** 2; }; // passa um pouco do ponto e volta
const mistura = (a, b, k) => a.map((v, i) => v + (b[i] - v) * k);
const sorte = (n) => { let h = Math.imul(n + 11, 0x9e3779b1); h ^= h >>> 15; h = Math.imul(h, 0x85ebca6b); return (h ^ (h >>> 13)) >>> 0; };

/** O que o terminal aguenta. Sem saber, a paleta de 256, que aparece certa em todos. */
export function jeitoDe(env = process.env, plataforma = process.platform) {
  const cheia = plataforma === 'win32' || Boolean(env.WT_SESSION) || ['truecolor', '24bit'].includes(env.COLORTERM);
  return { parada: Boolean(env.NO_MOTION) || env.TERM === 'dumb', em256: !cheia, ms: env.SSH_CONNECTION || env.SSH_TTY ? QUADRO.ssh : QUADRO.local };
}

// ---------- cores ----------

const NOITE = {
  ceu: [[24, 22, 50], [92, 52, 104]], jogo: [[20, 12, 44], [24, 74, 92]], longe: [66, 48, 110], perto: [38, 44, 86], astro: [246, 226, 176], estrela: [150, 146, 190], nuvem: null,
  chao: [96, 190, 140], terra: [40, 58, 74], grade: [90, 220, 230], letra: [236, 232, 250], fraca: [168, 162, 200], ouro: [255, 206, 92], ok: [120, 224, 150], erro: [250, 116, 120],
};
const DIA = {
  ceu: [[178, 218, 248], [252, 236, 206]], jogo: [[206, 194, 246], [190, 240, 236]], longe: [176, 208, 212], perto: [150, 200, 170], astro: [255, 250, 226], estrela: null, nuvem: [252, 254, 255],
  chao: [92, 162, 92], terra: [178, 138, 100], grade: [40, 140, 170], letra: [44, 40, 80], fraca: [92, 92, 128], ouro: [206, 128, 0], ok: [16, 124, 66], erro: [196, 36, 56],
};
const paleta = (claro) => (claro ? DIA : NOITE);
// Capacete, visor, olho, corpo, pernas e cachecol. O primeiro é o herói; os outros, os subagentes.
const TRAJES = [
  [[255, 146, 74], [255, 244, 222], [44, 36, 66], [222, 78, 104], [240, 180, 134], [80, 206, 200]],
  [[96, 172, 255], [236, 246, 255], [30, 36, 70], [66, 104, 214], [190, 214, 250], [255, 206, 92]],
  [[134, 214, 116], [244, 255, 232], [30, 54, 40], [50, 142, 96], [214, 240, 180], [250, 128, 160]],
  [[208, 140, 250], [250, 240, 255], [52, 30, 76], [136, 78, 200], [232, 206, 250], [150, 240, 160]],
];
const trajo = ([O, W, E, B, L, S]) => ({ O, W, E, B, L, S });

// ---------- desenhos ----------

const [CABECA, ROSTO] = ['.OOOO.', '.OWEW.'];
const CORRE = ['L...L.', '.L.L..', '..LL..', '.L..L.'].map((p) => [CABECA, ROSTO, '.BBBB.', p]);
const VOA = [CABECA, ROSTO, '.BBBBL', '.L....'];
const DE_PE = [CABECA, ROSTO, '.BBBB.', '.L..L.'];
const VIVA = ['WOOOOW', 'BOWEWB', '.BBBB.', '.L..L.'];
const SENTA = [CABECA, ROSTO, '.BBBLL'];
const TONTO = [CABECA, '.OEWE.', '.BBBLL'];
const ROLA = ['OOOO', 'OWEW', 'BBBB', 'L..L']; // para as cambalhotas
const PRANCHA = { mapa: ['PCCCCP'], P: [70, 130, 220], C: [130, 236, 250] };
const CENARIO = [
  { mapa: ['.SS.', 'SSST'], S: [150, 146, 170], T: [112, 108, 138] }, // pedra
  { mapa: ['RWR', '.M.'], R: [236, 92, 98], W: [255, 236, 226], M: [240, 222, 196] }, // cogumelo
  { mapa: ['G.G', 'GGG'], G: [84, 176, 104] }, // moita
  { mapa: ['TTT', 'M.M'], T: [198, 140, 88], M: [146, 96, 62] }, // banco
];
const GEMA = { mapa: ['.C.', 'CWD', '.D.'], C: [255, 214, 100], W: [255, 250, 220], D: [240, 160, 60] };
const CAIXA = { mapa: ['XKX', 'KXK', 'XKX'], X: [232, 92, 92], K: [150, 48, 62] };
const giraMapa = (m, n) => { for (n = ((n % 4) + 4) % 4; n; n--) m = Array.from(m[0], (_, x) => m.map((l) => l[x]).reverse().join('')); return m; };

// ---------- o que aconteceu, em função do tempo ----------

const freando = (ms) => { const x = limita(ms / FREIA); return (V * FREIA / 1000) * (x - x ** 3 + x ** 4 / 2); };
const correndo = (ms, arranca) => (!arranca ? V * ms : ms < ARRANCA ? V * ARRANCA * ((ms / ARRANCA) ** 3 - (ms / ARRANCA) ** 4 / 2) : V * (ms - ARRANCA / 2)) / 1000;
const quieto = (e) => [...e.paradas, ...(e.fim ? [{ de: e.fim.em, ate: Infinity }] : [])];

/** Quantos quadrados o herói andou: corre, freia quando algo espera por você, arranca de novo e para no fim. */
export function andou(t, e) {
  let [d, de] = [0, e.inicio];
  let arranca = false;
  for (const p of quieto(e)) {
    if (t <= p.de) break;
    d += correndo(p.de - de, arranca) + freando(Math.min(t, p.ate) - p.de);
    if (t <= p.ate) return d;
    [de, arranca] = [p.ate, true];
  }
  return d + correndo(Math.max(0, t - de), arranca);
}

const doCenario = (k) => ({ p: 40 + k * PASSO + (sorte(k) % 18), que: CENARIO[sorte(k + 500) % CENARIO.length], tipo: 'cenario' });
const cenario = (de, ate) => { const s = []; for (let k = Math.max(0, Math.floor((de - 60) / PASSO)); 40 + k * PASSO <= ate; k++) s.push(doCenario(k)); return s.filter((o) => o.p >= de && o.p <= ate); };

/** Um lugar livre à frente do herói, para o fato que acabou de acontecer. */
function lugar(e, d) {
  let p = Math.ceil(d + 15);
  const cheio = () => cenario(p - 14, p + 14).length || e.fatos.some((f) => Math.abs(f.p - p) < 13);
  while (cheio()) p++;
  return p;
}

/** Como está quem passa pelo ponto `w` do mundo: altura, quanto achata, quanto gira. */
function corpo(w, objetos, alto) {
  let [h, sy, gira, tonto] = [0, 1, null, false];
  for (const { p, tipo } of objetos) {
    const d = w - p;
    if (tipo === 'passou') continue;
    if (tipo === 'falhou') { // tropeça nela: uma cambalhota por cima e um instante tonto
      if (d > -4 && d < 10) { h = Math.max(h, alto * (1 - ((d - 3) / 7) ** 2)); gira = Math.floor((d + 4) / 3.5); }
      if (d >= 10 && d < 20) tonto = true;
      if (d >= 10 && d < 13) sy = 0.65 + (d - 10) * 0.117;
      continue;
    }
    if (Math.abs(d) < J) h = Math.max(h, alto * (1 - (d / J) ** 2));
    if (d >= -J - 3 && d < -J) sy = 1 - 0.28 * Math.sin(((d + J + 3) / 3) * Math.PI / 1.4); // agacha antes de saltar
    if (d >= J && d < J + 4) sy = 0.7 + 0.3 * ((d - J) / 4); // e amortece a queda
  }
  if (h > 0.5) sy = 1;
  return { h, sy, gira, tonto };
}

const colunaDoHeroi = (L) => Math.round(limita(L * 0.28, 9, 36));

/** Um quadro da faixa: `linhasTela` linhas de trechos, de `L` colunas. Mesmo tempo e mesmo estado, mesmo desenho. */
export function quadro(t, e, L, linhasTela = 4, { claro = false, em256 = false } = {}) {
  const c = paleta(claro);
  const H = linhasTela * 2;
  const g = H - 1; // onde se pisa
  const alto = Math.min(g - 4 + 0.6, 4);
  const d = andou(t, e);
  const hx = colunaDoHeroi(L);
  const k = e.joga ? suave((t - e.joga.de) / 500) * (1 - suave((t - e.joga.ate) / 500)) : 0; // jogando o jogo: outro mundo
  const ceu = c.ceu.map((x, i) => mistura(x, c.jogo[i], k));
  const luz = chega((t - e.inicio) / 300); // a faixa acende
  const px = lona(L, H, (y) => mistura(claro ? [255, 255, 255] : [12, 12, 20], mistura(ceu[0], ceu[1], y / (H - 1)), luz), em256);

  // Ao fundo, do mais longe ao mais perto. O deslocamento anda em quartos de quadrado: é o que segura os bytes por segundo.
  const quarto = (v) => (em256 ? Math.round(v) : Math.round(v * 4) / 4);
  if (c.estrela) for (let i = 0; i < L / 9; i++) { const x = sorte(i) % L; if (Math.abs(x - hx) > 5) tinge(px, x, (x > L / 2 ? 2 : 0) + sorte(i + 90) % Math.max(1, H - 5), c.estrela, 0.3 + (sorte(i + 40) % 5) / 10); } // atrás do herói, uma estrela parada parece dele
  const ax = Math.round(L * 0.52);
  desenho(px, ax + 2, claro ? 3 : 4, claro ? ['AAA', 'AAA'] : ['.AA.', 'AA..', 'AA..', '.AA.'], { A: c.astro }, { a: (claro ? 1 : 0.9) * (1 - k) });
  if (c.nuvem) for (let i = 0; i * 34 < L + 34; i++) desenho(px, ((i * 34 + (sorte(i) % 14) - quarto(d * 0.08)) % (L + 34) + L + 34) % (L + 34) - 8, 2 + (sorte(i + 7) % 2), ['.NNN..', 'NNNNNN'], { N: c.nuvem }, { a: 0.8 * (1 - k) });
  const morro = (cor, fator, base, onda, semente) => {
    const des = Math.round(d * fator); // de um em um: na encosta suave o passo não se vê, e a linha inteira não muda a cada quadro
    for (let x = 0; x < L; x++) {
      const w = x + des;
      const h = base + onda * (Math.sin(w / 9 + semente) + 0.6 * Math.sin(w / 5.2 + semente * 2));
      const topo = g - Math.round(Math.max(0, h) * 2) / 2;
      for (let y = Math.max(0, Math.floor(topo)); y < g; y++) tinge(px, x, y, cor, limita(y + 1 - topo) * (1 - k * 0.7));
    }
  };
  morro(c.longe, 0.05, H * 0.3, H * 0.09, 1);
  morro(c.perto, 0.13, H * 0.13, H * 0.08, 4);
  for (let x = 0; x < L; x++) {
    const w = Math.floor(x + d);
    const marca = sorte(w >> 2) % 6 === 0;
    tinge(px, x, g, mistura(marca ? mistura(c.chao, c.terra, 0.55) : c.chao, w % 6 === 0 ? c.grade : c.terra, k));
  }

  // O que está no chão. No fim, o lugar da festa fica livre.
  const fim = e.fim && { ...e.fim, ms: t - e.fim.em, s: andou(Infinity, e) };
  const some = fim ? 1 - suave(fim.ms / 250) : 1;
  const aceso = (o) => (fim && o.p > fim.s - 14 ? some : 1);
  const objetos = [...cenario(d - hx - 6, d + L), ...e.fatos.filter((f) => f.p > d - hx - 6 && t >= f.em)];
  const visiveis = fim ? objetos.filter((o) => aceso(o) > 0) : objetos;
  const faisca = (x, y, cor, n, passado, raio = 5) => { for (let i = 0; i < n; i++) { const a = (i / n) * Math.PI * 2 + 0.4; const r = raio * chega(passado); ponto(px, x + Math.cos(a) * r, y + Math.sin(a) * r * 0.7, cor, 1 - passado); } };
  for (const o of visiveis) {
    const x = o.p - d + hx + 0.5;
    const a = aceso(o);
    const passou = d - o.p; // quantos quadrados o herói já passou dele
    const nasce = o.em === undefined ? 1 : passa((t - o.em) / SURGE);
    if (o.tipo === 'cenario') desenho(px, x, g, o.que.mapa, o.que, { a: a * (1 - k * 0.85) });
    else if (o.tipo === 'edicao') {
      if (passou < -1) desenho(px, x, g - Math.max(1.4, alto - 1) + Math.sin(t / 260 + o.p) * 0.35, GEMA.mapa, GEMA, { a, sx: nasce, sy: nasce });
      else if (passou < 9) faisca(x, g - alto - 0.5, c.ouro, 6, (passou + 1) / 10);
    } else if (o.tipo === 'passou') {
      const vira = passa((passou + 1) / 6);
      const alta = 4 * nasce;
      for (let y = 0; y < alta; y++) tinge(px, Math.round(x - 0.5), g - 1 - y, claro ? [120, 112, 130] : [206, 202, 224], a);
      if (alta > 3) desenho(px, x + 1.5, g - 2, ['FF', 'FF'], { F: passou < -1 ? c.fraca : c.ok }, { a, sx: passou < -1 ? 1 : 0.4 + 0.6 * vira });
      if (passou >= -1 && passou < 8) faisca(x + 1, g - 3.5, c.ok, 5, (passou + 1) / 9, 4);
    } else {
      const bate = limita((passou + 4) / 5);
      desenho(px, x + 0.6 * Math.sin(bate * Math.PI * 3) * (1 - bate), g, CAIXA.mapa, CAIXA, { a, sx: nasce, sy: nasce * (1 - 0.35 * Math.sin(bate * Math.PI)) });
      if (passou > -4 && passou < 5) faisca(x, g - 3, c.erro, 5, (passou + 4) / 9, 4);
    }
  }

  // Quem corre. Todos saltam os mesmos obstáculos, cada um na sua vez.
  const letras = [];
  const parada = quieto(e).find((p) => t >= p.de && t < p.ate);
  const freio = parada ? suave((t - parada.de) / 350) : 0;
  const quem = (i, x, traje) => {
    const w = d + x - hx;
    const solidos = visiveis.filter((o) => !fim || o.p <= fim.s - 14);
    const b = corpo(w, i ? solidos.filter((o) => o.tipo === 'cenario') : solidos, alto);
    const em = solidos.find((o) => o.tipo === 'cenario' && Math.abs(o.p - w) < 3.5); // parou bem em cima de uma pedra: senta nela
    let h = b.h * (1 - freio) + (em ? 2 * freio : 0);
    let { sy } = b;
    sy += (1 - sy) * freio;
    const voa = k * (1 - freio);
    if (voa > 0.5) sy = 1;
    if (voa > 0) h = Math.max(h * (1 - 0.6 * voa), voa * (1.5 + 0.45 * Math.sin(t / 190 + i)));
    const passo = Math.floor((w % 400 + 400) / 1.9) % 4;
    let mapa = h > 0.6 && !voa ? VOA : voa > 0.5 ? DE_PE : CORRE[passo];
    if (!i && b.gira !== null && !freio) mapa = giraMapa(ROLA, b.gira);
    if (freio > 0.6) mapa = DE_PE;
    let dx = 0;
    let vira = false;
    if (fim) ({ h, sy, mapa, dx, vira } = final(fim, i, { h, sy, mapa }, alto));
    const y = g - Math.round(h * 2) / 2; // de meio em meio quadrado: liso e ainda nítido
    const p = trajo(traje);
    if (voa > 0.3) { desenho(px, x + 1, y + 1, PRANCHA.mapa, PRANCHA, { a: voa }); for (let n = 0; n < 5; n++) ponto(px, x - 3.5 - n * 1.3, y + 0.1 + Math.sin(t / 90 + n) * 0.25, mistura(c.ouro, c.erro, n / 5), voa * (1 - n / 5)); }
    // O cachecol: três pontas que seguem com atraso o sobe e desce.
    if (!vira && (b.gira === null || freio)) {
      const vel = b.h > 0.3 ? (corpo(w + 1, solidos, alto).h - b.h) * 1.4 : 0;
      const pende = fim ? suave(fim.ms / 600) : freio;
      for (let n = 1; n <= 3; n++) {
        const solto = (Math.sin(t / 85 - n * 1.1) * 0.32 + vel * 0.35) * n * 0.6 * (1 - pende);
        ponto(px, x + dx - 1.4 - n * (1 - pende * 0.75), y - 2.1 * sy + solto + pende * (n - 1) * 0.8, p.S, 1 - n * 0.17);
      }
    }
    desenho(px, x + dx + 1, y, mapa, p, { sy, sx: 1 / Math.sqrt(sy) });
    if (b.tonto && !i && !freio) for (let n = 0; n < 2; n++) { const a = t / 150 + n * Math.PI; ponto(px, x + Math.cos(a) * 3, y - 5 + Math.sin(a) * 0.6, c.ouro, 0.9); }
    if (h < 0.4 && !freio && !voa) for (const o of solidos) { const q = w - o.p; if (o.tipo !== 'passou' && q >= J && q < J + 5) for (const s of [-1, 1]) ponto(px, x + s * (2 + (q - J) * 0.8), g - 1, mistura(c.chao, c.letra, 0.5), 0.7 * (1 - (q - J) / 5)); } // poeira
    return { y, dx };
  };
  e.time.forEach((r, i) => {
    const fora = chega((t - r.de) / ENTRA) - (r.ate === undefined ? 0 : suave((t - r.ate) / 900));
    const x = hx - 8 * (i + 1);
    if (fora > 0 && x > 1) quem(i + 1, -6 + (x + 6) * fora, TRAJES[1 + (i % 3)]);
  });
  const chegando = chega((t - e.inicio) / ENTRA);
  const { y, dx } = quem(0, -6 + (hx + 6) * chegando, TRAJES[0]);

  if (fim) festa(px, fim, { hx, g, c, y, x: hx + dx, alto });
  if (parada && !fim && freio > 0.5) letras.push({ x: hx + (linhasTela < 4 ? 4 : 1), y: Math.max(0, Math.floor((y - 6) / 2)), texto: '?', cor: c.ouro, forte: true });
  let ate = L - 1;
  for (const [texto, qual] of placar(e, t).reverse()) { if ((ate -= texto.length) < hx + 14) break; letras.push({ x: ate, y: 0, texto, cor: c[qual], forte: qual !== 'fraca' }); }
  return linhas(px, letras, em256);
}

/** O corpo do herói (i 0) e do time depois do fim, conforme a prova medida. */
function final({ como, ms }, i, corre, alto) {
  const fica = { h: 0, sy: 1, mapa: DE_PE, dx: 0, vira: false };
  const m = ms - i * 90; // o time faz igual, um pouco depois
  if (como === 'ok') {
    if (m < FREIA) return { ...corre, dx: 0, vira: false };
    const n = (m - FREIA) / 430;
    if (n >= 3) return { ...fica, mapa: VIVA };
    const x = n % 1;
    return { ...fica, mapa: VIVA, h: alto * 0.75 * 4 * x * (1 - x) * (1 - Math.floor(n) * 0.22), sy: x < 0.12 || x > 0.9 ? 0.78 : 1.08 };
  }
  if (como === 'erro' && !i) {
    if (m < 260) return { ...corre, dx: 0, vira: false };
    const x = (m - 260) / 620;
    if (x < 1) return { ...fica, vira: true, mapa: giraMapa(ROLA, 1 + Math.floor(x * 4)), h: alto * 0.9 * 4 * x * (1 - x), dx: Math.round(10 * x) };
    const q = (m - 880) / 260; // cai sentado, achata e volta
    return { ...fica, vira: true, mapa: TONTO, dx: 10, sy: q < 1 ? 0.6 + 0.4 * passa(q) : 1, h: q > 0 && q < 1 ? 0.7 * Math.sin(q * Math.PI) : 0 };
  }
  if (m < FREIA) return { ...corre, dx: 0, vira: false };
  if (como === 'nada' && m < 1150) return { ...fica, mapa: Math.floor(m / 220) % 2 ? VIVA : DE_PE }; // acena
  return { ...fica, mapa: como === 'erro' ? DE_PE : SENTA };
}

/** Bandeira e confete, ou a pedra e as estrelas: o que se vê em volta do herói no fim. */
function festa(px, { como, ms }, { hx, g, c, y, x }) {
  if (como === 'parou' && ms < FREIA) for (let n = 0; n < 4; n++) ponto(px, hx + 3 + n * 1.2, g - 1 - n * 0.3 * (ms / FREIA), c.letra, 0.5 * (1 - ms / FREIA) * (1 - n / 5));
  if (como === 'erro') {
    desenho(px, hx + 5.5, g, CENARIO[0].mapa, CENARIO[0], { sy: passa(ms / 200), a: chega(ms / 150) });
    if (ms > 900) for (let n = 0; n < 3; n++) { const a = Math.min(ms, 2500) / 210 + (n * Math.PI * 2) / 3; ponto(px, x + 0.5 + Math.cos(a) * 3.4, y - 4.6 + Math.sin(a) * 0.7, c.ouro, 0.55 + 0.45 * Math.sin(a)); }
  }
  if (como !== 'ok') return;
  const bx = hx + 8;
  const sobe = chega((ms - 60) / 300);
  const mastro = Math.min(g, 6);
  for (let n = 0; n < mastro * sobe; n++) tinge(px, bx, g - 1 - n, mistura(c.letra, c.fraca, 0.4));
  const iça = chega((ms - 300) / 600);
  if (ms > 300) for (let n = 0; n < 4; n++) { const onda = ms < 2300 ? Math.sin(ms / 130 - n) * 0.3 * (n / 3) : 0; desenho(px, bx + 1.5 + n, g - (mastro - 2) * iça + onda, ['F', 'F'], { F: n % 2 ? c.ok : mistura(c.ok, c.letra, 0.25) }); }
  const cores = [c.ouro, c.ok, [250, 128, 160], [110, 190, 255], [208, 140, 250]];
  for (let n = 0; n < 16; n++) { // cada papel sobe, cai devagar e fica no chão
    const s = Math.max(0, ms - 480 - (n % 4) * 60) / 1000;
    if (!s) continue;
    const vx = ((sorte(n) % 100) / 100 - 0.55) * 24;
    const desce = g - mastro - 1 - (7 + (sorte(n + 30) % 7)) * s + 11 * s * s;
    const chao = desce >= g - 1;
    const ar = chao ? Math.min(s, 1.6) : s;
    ponto(px, Math.round((bx + vx * chega(ar / 1.6)) * 4) / 4, Math.min(desce, g - 1), cores[n % 5], chao ? 0.75 : 1);
  }
}

/** Contagens de fatos deste pedido, da esquerda para a direita: [texto, cor]. Nada aqui é nota. */
export function placar({ conta, joga }, t = Infinity) {
  const s = [];
  if (joga && t < joga.ate) s.push([`${tr`jogando para testar`}  `, 'ouro']);
  if (conta.edicao) s.push([`◆ ${conta.edicao} `, 'ouro'], [`${conta.edicao === 1 ? tr`edição` : tr`edições`}  `, 'fraca']);
  if (conta.passou) s.push([`✓ ${conta.passou} `, 'ok']);
  if (conta.falhou) s.push([`✗ ${conta.falhou} `, 'erro']);
  if (conta.passou || conta.falhou) s.push([`${conta.passou + conta.falhou === 1 ? tr`comando` : tr`comandos`} `, 'fraca']);
  return s;
}

/** A versão de uma linha, para janela pequena ou com outra coisa na tela: 8 colunas, sem fundo. */
export function mini(t, e, { claro = false, em256 = false } = {}) {
  const c = paleta(claro);
  const d = Math.floor(andou(t, e) / 2);
  const pulo = [0, 1].includes(((d + 2) % 9 + 9) % 9); // o obstáculo está embaixo dele
  return Array.from({ length: 8 }, (_, x) => {
    if (x === 2) return [pulo ? '▀' : '▄', frente(TRAJES[0][0], em256)];
    if ((d + x) % 9 === 4 || ((d + x) % 9 + 9) % 9 === 4) return ['▄', frente(claro ? c.fraca : [110, 106, 140], em256)];
    return [' ', ''];
  }).reduce((s, [q, est]) => { if (s.at(-1)?.[1] === est) s.at(-1)[0] += q; else s.push([q, est]); return s; }, []);
}

// ---------- a abertura e o fechamento ----------

const FONTE = { G: ['####', '#...', '#.##', '#..#', '####'], A: ['####', '#..#', '####', '#..#', '#..#'], M: ['#...#', '##.##', '#.#.#', '#...#', '#...#'], E: ['####', '#...', '###.', '#...', '####'], D: ['###.', '#..#', '#..#', '#..#', '###.'], V: ['#...#', '#...#', '#...#', '.#.#.', '..#..'] };
const NOME = 'GAME DEV';
const LARGURA_NOME = [...NOME].reduce((s, l) => s + (FONTE[l]?.[0].length ?? 3) + 1, -1);
export const LINHAS_ABERTURA = 8;
export const cabeAbertura = (L, linhasLivres) => L >= LARGURA_NOME + 8 && linhasLivres >= LINHAS_ABERTURA + 1;
const DEGRADE = [[255, 122, 92], [250, 96, 160], [150, 110, 250], [74, 190, 250]];
const noDegrade = (x) => { const p = limita(x) * (DEGRADE.length - 1); const i = Math.min(DEGRADE.length - 2, Math.floor(p)); return mistura(DEGRADE[i], DEGRADE[i + 1], p - i); };

/** O letreiro inteiro. `passou` é a coluna até onde o herói já correu: as letras atrás dele ganham cor e dão um pulinho. */
function letreiro(px, ms, claro, cx, base) {
  let x = cx - Math.floor(LARGURA_NOME / 2);
  const heroi = cx - LARGURA_NOME / 2 - 12 + suave((ms - 480) / 720) * (LARGURA_NOME + 30);
  [...NOME].forEach((l, i) => {
    const m = FONTE[l];
    if (!m) { x += 4; return; }
    const w = m[0].length;
    const cai = (ms - 140 - i * 42) / 240;
    if (cai > 0) {
      const y = base - (1 - chega(cai) ** 1.5) * 14;
      const bate = limita((ms - 140 - i * 42 - 240) / 170); // chegou: achata e volta
      const perto = Math.max(0, 1 - Math.abs(heroi - 4 - (x + w / 2)) / 5);
      const cor = heroi > x + w / 2 ? noDegrade((x - cx) / LARGURA_NOME + 0.5) : claro ? [120, 116, 150] : [214, 210, 236];
      const sy = 1 - 0.32 * Math.sin(bate * Math.PI);
      desenho(px, x + w / 2 + 0.7, y - perto * 1.4 + 0.8, m, { '#': claro ? [214, 206, 232] : [30, 22, 54] }, { sy }); // sombra
      desenho(px, x + w / 2, y - perto * 1.4, m, { '#': cor }, { sy });
    }
    x += w + 1;
  });
  return heroi;
}

/** Um quadro da abertura: as linhas que aparecem agora, de 0 a LINHAS_ABERTURA, ou null quando acabou. `legenda` é o que ligou, em palavras. */
export function abertura(ms, L, { legenda = '', claro = false, em256 = false } = {}) {
  if (ms >= ABERTURA) return null;
  const n = Math.round(LINHAS_ABERTURA * Math.min(chega(ms / 200), 1 - suave((ms - ABERTURA + 170) / 170)));
  return banda(ms, n, L, { legenda, claro, em256, heroi: true });
}

/** O fechamento: o letreiro se junta numa linha, e a linha some no meio, como uma tela antiga desligando. */
export function fechamento(ms, L, { claro = false, em256 = false } = {}) {
  if (ms >= FECHAMENTO) return null;
  const x = ms / FECHAMENTO;
  const n = Math.round(LINHAS_ABERTURA * (1 - suave(x / 0.5)));
  if (n >= 1) return banda(ABERTURA, n, L, { claro, em256 });
  const c = paleta(claro);
  const meia = Math.round((L / 2) * (1 - chega((x - 0.5) / 0.5)));
  const meio = L >> 1;
  return [[[' '.repeat(meio - meia), ''], ['━'.repeat(meia * 2), frente(mistura(c.letra, c.fraca, x), em256)], [' '.repeat(L - meio - meia), '']].filter(([s]) => s)];
}

function banda(ms, n, L, { legenda = '', claro, em256, heroi }) {
  const c = paleta(claro);
  const H = LINHAS_ABERTURA * 2;
  const px = lona(L, H, (y) => mistura(c.ceu[0], c.ceu[1], y / H), em256);
  const cx = L >> 1;
  for (let i = 0; i < L / 5; i++) { // estrelas em duas velocidades
    const rapido = 1 + (i % 2);
    const x = (((sorte(i) % L) - (ms / 1000) * 14 * rapido) % L + L) % L;
    ponto(px, x, 1 + (sorte(i + 60) % (H - 4)), c.estrela ?? c.nuvem, 0.35 * rapido);
  }
  const base = 9;
  const hx = letreiro(px, ms, claro, cx, base);
  const chao = H - 3;
  if (heroi) {
    for (let x = 0; x < L; x++) if (Math.abs(x - cx) < LARGURA_NOME / 2 + 6) tinge(px, x, chao, c.chao, 0.9 * chega((ms - 60) / 200));
    if (hx > 0 && hx < L + 6 && ms > 480) {
      const salta = Math.max(0, 1 - Math.abs(hx - cx - LARGURA_NOME / 2) / 8);
      const h = 3 * (1 - (1 - salta) ** 2) * (salta > 0 ? 1 : 0);
      for (let k = 1; k < 9; k++) ponto(px, hx - 3 - k * 1.5, chao - 1.7 - h * (1 - k / 14), noDegrade(1 - k / 9), 0.8 * (1 - k / 9));
      desenho(px, Math.round(hx * 2) / 2, chao - Math.round(h * 2) / 2, h > 0.8 ? VOA : CORRE[Math.floor(hx / 2) % 4 < 0 ? 0 : Math.floor(hx / 2) % 4], trajo(TRAJES[0]));
    }
  }
  const texto = legenda.length <= L - 4 ? legenda : '';
  const mostra = Math.floor(texto.length * chega((ms - 380) / 500));
  const todas = linhas(px, texto ? [{ x: cx - (texto.length >> 1), y: LINHAS_ABERTURA - 1, texto: texto.slice(0, mostra), cor: c.letra, forte: true }] : [], em256);
  const corta = (LINHAS_ABERTURA - n) >> 1;
  return todas.slice(corta, corta + n);
}

// ---------- a chave e a plaquinha ----------

/** A chave do /model: 8 colunas. `ms` é há quanto tempo virou. */
export function chave(ligado, ms = Infinity, { claro = false, em256 = false } = {}) {
  const v = limita(ms / VIRADA);
  const k = ligado ? passa(v) : 1 - passa(v);
  const [fora, dentro] = [claro ? [196, 198, 212] : [70, 72, 96], noDegrade(0.45)];
  const botao = claro ? [255, 255, 255] : [240, 238, 250];
  const de = 1 + limita(k, -0.15, 1.15) * 4;
  const cor = mistura(fora, dentro, limita(k));
  return Array.from({ length: 8 }, (_, x) => {
    const cobre = limita(Math.min(x + 1, de + 2) - Math.max(x, de));
    return [' ', fundo(mistura(cor, botao, em256 ? Math.round(cobre) : cobre), em256)];
  }).reduce((s, [q, est]) => { if (s.at(-1)?.[1] === est) s.at(-1)[0] += q; else s.push([q, est]); return s; }, []);
}

export const PLAQUINHA = ' GAME DEV ';
/** A plaquinha da borda da caixa: parada, menos no instante em que o modo liga, quando uma luz a atravessa. */
export function plaquinha(ms = Infinity, { claro = false, em256 = false } = {}) {
  const luz = ms < BRILHO ? (ms / BRILHO) * (PLAQUINHA.length + 6) - 3 : -99;
  return Array.from(PLAQUINHA, (q, x) => [q, `1;${frente(mistura(mistura(noDegrade(x / PLAQUINHA.length), [40, 10, 60], claro ? 0.35 : 0), claro ? [30, 20, 60] : [255, 255, 255], Math.max(0, 1 - Math.abs(x - luz) / 3)), em256)}`]);
}
/** A cor do modo, para a borda da caixa e o girador. */
export const corDoModo = ({ claro = false, em256 = false } = {}) => frente(claro ? [176, 44, 130] : [232, 120, 190], em256);

// ---------- quem junta os fatos ----------

const PENDENTES = 3; // objetos à frente do herói: numa rajada, os fatos a mais só entram na conta
const TIME = 3;

export class Jogo {
  ligado = false;
  estado = null;
  faixa = null; // { L, n, linhas } já na tela
  chegou = false; // a pessoa mexeu no teclado durante o final: a faixa sai quando ele acabar

  constructor({ env = process.env, plataforma = process.platform, agora = Date.now } = {}) { Object.assign(this, { agora, ...jeitoDe(env, plataforma) }); }

  para() { this.estado = this.faixa = null; }

  /** Um pedido começou. */
  comeca() {
    this.faixa = null;
    this.chegou = false;
    this.estado = this.ligado && !this.parada ? { inicio: this.agora(), paradas: [], fim: null, fatos: [], time: [], joga: null, conta: { edicao: 0, passou: 0, falhou: 0 } } : null;
  }

  /** `tipo`: 'edicao', 'passou' ou 'falhou'. */
  fato(tipo) {
    const e = this.estado;
    if (!e || e.fim) return;
    e.conta[tipo]++;
    const em = this.agora();
    const d = andou(em, e);
    e.fatos = e.fatos.filter((f) => f.p > d - 60);
    if (e.fatos.filter((f) => f.p > d).length < PENDENTES) e.fatos.push({ tipo, em, p: lugar(e, d) });
  }

  /** O que a tela vê agora: se algo espera por você, quantos subagentes trabalham, se o jogo está sendo jogado. */
  sincroniza({ esperando, time, jogando }) {
    const e = this.estado;
    if (!e || e.fim) return;
    const t = this.agora();
    const p = e.paradas.at(-1);
    if (esperando && p?.ate !== Infinity) e.paradas.push({ de: t, ate: Infinity });
    if (!esperando && p?.ate === Infinity) p.ate = t;
    e.time = e.time.filter((r) => r.ate === undefined || t - r.ate < 900);
    const ativos = e.time.filter((r) => r.ate === undefined);
    for (let i = ativos.length; i < Math.min(TIME, time); i++) e.time.push({ de: t });
    for (const r of ativos.slice(time)) r.ate = t;
    if (jogando && e.joga?.ate !== Infinity) e.joga = { de: t, ate: Infinity };
    if (!jogando && e.joga?.ate === Infinity) e.joga.ate = t;
  }

  /** O pedido acabou. Quem diz como é a prova medida, e não o que o modelo escreveu. */
  termina(seguiu, prova = []) {
    const e = this.estado;
    if (!e || e.fim) return;
    this.sincroniza({ esperando: false, time: e.time.filter((r) => r.ate === undefined).length, jogando: false });
    e.fim = { em: this.agora(), como: !seguiu ? 'parou' : prova.some((p) => p.tom === 'erro') ? 'erro' : prova.some((p) => p.tom === 'ok') ? 'ok' : 'nada' };
  }

  get acabou() { const f = this.estado?.fim; return Boolean(f) && this.agora() - f.em >= FESTA[f.como]; }

  /** Uma tecla: depois do final, a faixa devolve o lugar dela à conversa. */
  tecla() {
    if (!this.estado?.fim) return;
    this.chegou = true;
    if (this.acabou) this.para();
  }

  /** Quantas linhas a faixa ocupa numa janela de `A`, com `livres` para a conversa. Ela é a primeira a sair. */
  altura(L, A, livres) {
    if (!this.estado || L < 44) return 0;
    const n = A >= 40 ? 5 : A >= 28 ? 4 : A >= 22 ? 3 : 0;
    return livres - n >= 8 ? n : 0;
  }

  desenha(L, n, jeito) {
    const t = this.agora();
    this.faixa = { L, n, claro: jeito.claro, linhas: quadro(this.estado.fim ? Math.min(t, this.estado.fim.em + FESTA[this.estado.fim.como]) : t, this.estado, L, n, { ...jeito, em256: this.em256 }) };
    return this.faixa.linhas;
  }

  /** ms até o próximo quadro, ou null quando nada se mexe: parado, nenhum relógio anda. */
  espera() {
    const e = this.estado;
    if (!e) return null;
    const t = this.agora();
    if (e.fim) return t - e.fim.em < FESTA[e.fim.como] + this.ms ? this.ms : null;
    const p = e.paradas.at(-1);
    const mexeu = Math.max(p?.ate === Infinity ? p.de : t, ...e.time.map((r) => r.ate ?? r.de), e.joga?.ate === Infinity ? e.joga.de : e.joga?.ate ?? 0);
    return t - mexeu < 1000 + this.ms ? this.ms : null;
  }
}
