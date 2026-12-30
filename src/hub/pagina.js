// A página do `newcodex hub`: janelas de terminal (xterm.js) num quadro, ligadas por fios. Sem build e sem nada de fora.
// O código vem no fragmento do endereço, que o navegador não manda a ninguém, e segue em cabeçalho.
'use strict';

const codigo = location.hash.slice(1);
const $ = (s) => document.querySelector(s);
const quadro = $('#quadro');
const svg = $('#fios');
const janelas = new Map(); // id -> { ...dados, el, term, ... }
const MATIZES = [285, 200, 40, 150, 345, 95, 245, 15];
const LETRA = 13;
let T = {};
let vista = { x: 0, y: 0, zoom: 1 };
let fios = [];
let pasta = '';
let ligando = null; // a janela que espera a outra ponta
let cheia = null; // a janela ampliada
let irPara = null; // a que a pessoa acabou de criar, e que ainda não chegou
let topo = 1;

const novo = (marca, attrs = {}, ...filhos) => {
  const e = document.createElement(marca);
  for (const [k, v] of Object.entries(attrs)) e.setAttribute(k, v);
  e.append(...filhos);
  return e;
};
const NS = 'http://www.w3.org/2000/svg';
const emSvg = (marca, attrs, ...filhos) => {
  const e = document.createElementNS(NS, marca);
  for (const [k, v] of Object.entries(attrs)) e.setAttribute(k, v);
  e.append(...filhos);
  return e;
};
const icone = (nome) => emSvg('svg', { 'aria-hidden': 'true' }, emSvg('use', { href: `#i-${nome}` }));
const rotula = (e, texto) => { e.title = texto; e.setAttribute('aria-label', texto); };
const matiz = (j) => MATIZES[(j?.cor ?? 0) % MATIZES.length];
const pinta = (e, j) => { e.style.setProperty('--matiz', matiz(j)); return e; };
/** "Agente 2" vira A2; "servidor", S. */
const sigla = (nome) => (nome.trim()[0] ?? '?').toUpperCase() + (nome.match(/\d{1,2}$/)?.[0] ?? '');
const avatar = (j) => pinta(novo('span', { class: 'avatar', 'aria-hidden': 'true' }, sigla(j.nome)), j);

let apaga;
function aviso(texto, fica) {
  const a = $('#aviso');
  [a.textContent, a.hidden] = [texto, !texto];
  clearTimeout(apaga);
  if (texto && !fica) apaga = setTimeout(() => { a.hidden = true; }, 5000);
}

async function pede(rota, corpo) {
  try {
    const r = await fetch(`/api/${rota}`, { method: 'POST', headers: { 'x-codigo': codigo, 'content-type': 'application/json' }, body: JSON.stringify(corpo) });
    const dados = await r.json().catch(() => ({}));
    if (r.ok) return dados;
    aviso(dados.erro ?? `HTTP ${r.status}`);
  } catch { aviso(T.caiu, true); }
  return null;
}

// ---------- o quadro ----------

function poe(j) {
  const { x, y, zoom } = vista;
  const alto = $('#flutua').hidden ? 8 : 60; // sem o painel, os botões dele ficam no canto de cima
  Object.assign(j.el.style, j === cheia ? { left: '8px', top: `${alto}px`, width: `${quadro.clientWidth - 16}px`, height: `${quadro.clientHeight - alto - 8}px` }
    : { left: `${(j.x + x) * zoom}px`, top: `${(j.y + y) * zoom}px`, width: `${j.l * zoom}px`, height: `${j.a * zoom}px` });
  j.el.style.setProperty('--z', j === cheia ? 1 : zoom);
  j.el.classList.toggle('estreita', j !== cheia && j.l < 480); // pelo tamanho dela, e não pelo zoom: a barra encolhe junto
}

/** A letra acompanha o zoom, em vez de a janela ser escalada: assim o mouse não erra a posição no terminal. */
function letra(j) {
  const tamanho = LETRA * (j === cheia ? 1 : vista.zoom);
  if (j.term.options.fontSize !== tamanho) j.term.options.fontSize = tamanho;
  ajustaDepois(j);
}

function redesenha() {
  for (const j of janelas.values()) poe(j);
  const passo = 24 * vista.zoom;
  quadro.style.backgroundSize = `${passo}px ${passo}px`;
  quadro.style.backgroundPosition = `${vista.x * vista.zoom}px ${vista.y * vista.zoom}px`;
  $('#centraliza').textContent = `${Math.round(vista.zoom * 100)}%`;
  $('#vazio').hidden = janelas.size > 0;
  desenhaFios();
}

let grava;
const gravaVista = () => { clearTimeout(grava); grava = setTimeout(() => pede('quadro', vista), 400); };
const noQuadro = (e) => { const r = quadro.getBoundingClientRect(); return [e.clientX - r.left, e.clientY - r.top]; };
const entre = (v, de, ate) => Math.min(ate, Math.max(de, v));

function usaVista(nova) {
  const mudou = nova.zoom !== vista.zoom;
  vista = nova;
  if (mudou) for (const j of janelas.values()) letra(j);
  redesenha();
  gravaVista();
}

function zoomEm(zoom, [px, py] = [quadro.clientWidth / 2, quadro.clientHeight / 2]) {
  const z = entre(Math.round(zoom * 20) / 20, 0.4, 2);
  usaVista({ x: px / z - (px / vista.zoom - vista.x), y: py / z - (py / vista.zoom - vista.y), zoom: z });
}

/** Enquadra todas as janelas, sem passar de 100%. */
function verTudo() {
  amplia(null);
  const todas = [...janelas.values()];
  if (!todas.length) return;
  const [x0, y0] = [Math.min(...todas.map((j) => j.x)), Math.min(...todas.map((j) => j.y))];
  const [x1, y1] = [Math.max(...todas.map((j) => j.x + j.l)), Math.max(...todas.map((j) => j.y + j.a))];
  const [L, A] = [quadro.clientWidth, quadro.clientHeight];
  const zoom = entre(Math.floor(20 * Math.min((L - 48) / (x1 - x0), (A - 116) / (y1 - y0))) / 20, 0.4, 1);
  usaVista({ zoom, x: (L / zoom - (x1 - x0)) / 2 - x0, y: Math.max(24 / zoom, ((A - 68) / zoom - (y1 - y0)) / 2) - y0 });
}

function organiza() {
  const todas = [...janelas.values()];
  if (!todas.length) return;
  const [l, a, vao] = [660, 440, 56];
  const colunas = entre(Math.round(Math.sqrt(todas.length * (quadro.clientWidth / quadro.clientHeight) / (l / a))), 1, todas.length);
  todas.forEach((j, i) => { Object.assign(j, { x: (i % colunas) * (l + vao), y: Math.floor(i / colunas) * (a + vao), l, a }); guardaPosicao(j); ajustaDepois(j); });
  verTudo();
}

/** Leva a pessoa a uma janela: à vista, na frente e com o teclado nela. */
function vaiPara(j) {
  if (cheia && cheia !== j) amplia(j);
  else if (!cheia) {
    const [L, A] = [quadro.clientWidth / vista.zoom, quadro.clientHeight / vista.zoom];
    const cabe = j.x + vista.x >= 0 && j.y + vista.y >= 0 && j.x + vista.x + j.l <= L && j.y + vista.y + j.a <= A;
    if (!cabe) usaVista({ ...vista, x: Math.max(16 / vista.zoom, (L - j.l) / 2) - j.x, y: Math.max(16 / vista.zoom, (A - j.a) / 2) - j.y });
  }
  j.term.focus();
}

function amplia(j) {
  const mexeu = [cheia, j].filter(Boolean);
  if (cheia === j) return;
  cheia = j;
  $('#vista').hidden = Boolean(j); // cobriria o terminal
  for (const o of mexeu) {
    o.el.classList.toggle('cheia', o === cheia);
    o.botaoAmplia.replaceChildren(icone(o === cheia ? 'reduz' : 'amplia'));
    rotula(o.botaoAmplia, o === cheia ? T.restaurar : T.ampliar);
    poe(o);
    letra(o);
  }
  if (j) frente(j);
  desenhaFios();
}

function painel(aberto) {
  document.body.classList.toggle('sem-painel', !aberto);
  $('#flutua').hidden = aberto;
  $(aberto ? '#esconde' : '#mostra').focus();
  redesenha();
  if (cheia) ajustaDepois(cheia);
}

/** Arrastar: `mexe(dx, dy)` enquanto o botão está apertado, `fim(andou, evento)` ao soltar. */
function arrasta(ev, mexe, fim) {
  if (ev.button !== 0) return;
  const alvo = ev.currentTarget;
  const [x0, y0] = [ev.clientX, ev.clientY];
  let andou = false;
  alvo.setPointerCapture(ev.pointerId);
  const move = (e) => {
    andou ||= Math.hypot(e.clientX - x0, e.clientY - y0) > 4;
    if (andou) mexe(e.clientX - x0, e.clientY - y0, e);
  };
  const solta = (e) => {
    for (const [n, f] of [['pointermove', move], ['pointerup', solta], ['pointercancel', solta]]) alvo.removeEventListener(n, f);
    fim?.(andou, e);
  };
  for (const [n, f] of [['pointermove', move], ['pointerup', solta], ['pointercancel', solta]]) alvo.addEventListener(n, f);
}

// ---------- fios ----------

const ligados = (a, b) => fios.some(([x, y]) => (x === a && y === b) || (x === b && y === a));
const liga = (a, b, sim = !ligados(a, b)) => pede('fio', { a, b, liga: sim });

const curva = ([x1, y1], [x2, y2], empe = false) => {
  const d = empe ? (y2 - y1) / 2 : Math.max(40, Math.abs(x2 - x1) / 2) * (x2 >= x1 ? 1 : -1);
  return empe ? `M ${x1} ${y1} C ${x1} ${y1 + d}, ${x2} ${y2 - d}, ${x2} ${y2}` : `M ${x1} ${y1} C ${x1 + d} ${y1}, ${x2 - d} ${y2}, ${x2} ${y2}`;
};
const lado = (j, direita) => [j.el.offsetLeft + (direita ? j.el.offsetWidth : 0), j.el.offsetTop + 19 * vista.zoom];
/** De onde a onde vai o fio: pelos lados, ou de baixo para cima quando uma janela está sobre a outra e o lado passaria por trás delas. */
function trajeto(ja, jb) {
  const [e, d] = ja.el.offsetLeft <= jb.el.offsetLeft ? [ja, jb] : [jb, ja];
  const [c, b] = ja.el.offsetTop <= jb.el.offsetTop ? [ja, jb] : [jb, ja];
  if (e.el.offsetLeft + e.el.offsetWidth <= d.el.offsetLeft || c.el.offsetTop + c.el.offsetHeight > b.el.offsetTop) return { de: e, para: d, p: lado(e, true), q: lado(d, false) };
  const x = (Math.max(ja.el.offsetLeft, jb.el.offsetLeft) + Math.min(ja.el.offsetLeft + ja.el.offsetWidth, jb.el.offsetLeft + jb.el.offsetWidth)) / 2;
  return { de: c, para: b, p: [x, c.el.offsetTop + c.el.offsetHeight], q: [x, b.el.offsetTop], empe: true };
}
const corDe = (j) => `oklch(${matchMedia('(prefers-color-scheme: dark)').matches ? '0.78 0.13' : '0.55 0.16'} ${matiz(j)})`;

function desenhaFios() {
  const foco = document.activeElement?.dataset?.fio;
  const degrades = emSvg('defs', {});
  svg.replaceChildren(degrades);
  if (!cheia) fios.forEach(([a, b], i) => {
    const [ja, jb] = [janelas.get(a), janelas.get(b)];
    if (!ja || !jb) return;
    const { de: e, para: d, p, q, empe } = trajeto(ja, jb);
    const caminho = curva(p, q, empe);
    degrades.append(emSvg('linearGradient', { id: `d${i}`, gradientUnits: 'userSpaceOnUse', x1: p[0], y1: p[1], x2: q[0], y2: q[1] },
      emSvg('stop', { offset: '0', 'stop-color': corDe(e) }), emSvg('stop', { offset: '1', 'stop-color': corDe(d) })));
    const rotulo = `${T.desligar} ${ja.nome} · ${jb.nome}`;
    const pega = emSvg('path', { d: caminho, class: 'pega', 'data-fio': `${a} ${b}`, tabindex: '0', role: 'button', 'aria-label': rotulo }, emSvg('title', {}, rotulo));
    pega.addEventListener('click', () => liga(a, b, false));
    pega.addEventListener('keydown', (ev) => { if (['Enter', ' ', 'Delete'].includes(ev.key)) { ev.preventDefault(); liga(a, b, false); } });
    svg.append(pega, emSvg('path', { d: caminho, class: 'fio', stroke: `url(#d${i})`, 'data-de': e.id, 'data-para': d.id }));
    if (foco === pega.dataset.fio) pega.focus();
  });
}

/** Os agentes ligados, em cada barra de título: clicar desliga. */
function desenhaLigados() {
  for (const j of janelas.values()) {
    j.chips.replaceChildren(...[...janelas.values()].filter((o) => o !== j && ligados(j.id, o.id)).map((o) => {
      const c = novo('button', { type: 'button' }, avatar(o));
      rotula(c, `${T.desligar} ${o.nome}`);
      c.addEventListener('click', () => liga(j.id, o.id, false));
      return c;
    }));
  }
}

/** A mensagem corre pelo fio, de quem mandou para quem recebe. */
function corre(de, para) {
  const fio = [...svg.querySelectorAll('.fio')].find((f) => [f.dataset.de, f.dataset.para].sort().join() === [de, para].sort().join());
  if (!fio) return;
  if (matchMedia('(prefers-reduced-motion: reduce)').matches) { // quem pede menos movimento vê o fio engrossar, parado
    fio.classList.add('passou');
    return void setTimeout(() => fio.classList.remove('passou'), 1500);
  }
  const bola = pinta(novo('span', { class: 'recado' }), janelas.get(de));
  bola.style.offsetPath = `path("${fio.getAttribute('d')}")`;
  svg.after(bola);
  const ida = [{ offsetDistance: '0%' }, { offsetDistance: '100%' }];
  bola.animate(fio.dataset.de === de ? ida : ida.reverse(), { duration: 1100, easing: 'cubic-bezier(0.3, 0, 0.1, 1)' }).finished.finally(() => bola.remove());
}

function esperaOutra(j) {
  ligando = j;
  for (const o of janelas.values()) o.botaoLiga.setAttribute('aria-pressed', String(o === j));
  aviso(j ? T.escolha : '', true);
}

// ---------- janelas ----------

const ajustaDepois = (j) => { clearTimeout(j.ajuste); j.ajuste = setTimeout(() => ajusta(j), 120); };

/** Quantas colunas e linhas cabem agora, medidas no que o xterm desenhou. */
function ajusta(j) {
  const desenho = j.tela.querySelector('.xterm-screen');
  if (!desenho?.offsetWidth) return;
  const colunas = Math.max(10, Math.floor((j.tela.clientWidth - 22) / (desenho.offsetWidth / j.term.cols)));
  const linhas = Math.max(3, Math.floor((j.tela.clientHeight - 8) / (desenho.offsetHeight / j.term.rows)));
  if (colunas === j.term.cols && linhas === j.term.rows && colunas === j.colunas && linhas === j.linhas) return;
  j.term.resize(colunas, linhas);
  Object.assign(j, { colunas, linhas });
  pede('tamanho', { id: j.id, colunas, linhas });
}

/** As teclas vão em ordem: uma remessa por vez, com o que se juntou enquanto a anterior ia. */
async function digita(j, dados) {
  j.porMandar += dados;
  if (j.mandando) return;
  j.mandando = true;
  while (j.porMandar) {
    const d = j.porMandar;
    j.porMandar = '';
    await pede('teclas', { id: j.id, dados: d });
  }
  j.mandando = false;
}

function frente(j) {
  j.el.style.zIndex = ++topo;
  for (const o of janelas.values()) o.linha.setAttribute('aria-current', String(o === j));
}
const guardaPosicao = (j) => pede('posicao', { id: j.id, x: j.x, y: j.y, l: j.l, a: j.a });

function move(j, dx, dy) {
  Object.assign(j, { x: j.x + dx, y: j.y + dy });
  poe(j);
  desenhaFios();
  guardaPosicao(j);
}

function redimensiona(j, dl, da) {
  Object.assign(j, { l: entre(j.l + dl, 320, 3000), a: entre(j.a + da, 200, 2000) });
  poe(j);
  desenhaFios();
  ajustaDepois(j);
  guardaPosicao(j);
}

const SETAS = { ArrowLeft: [-20, 0], ArrowRight: [20, 0], ArrowUp: [0, -20], ArrowDown: [0, 20] };

function monta(dados) {
  const j = { ...dados, porMandar: '' };
  const botao = (classe, nome, rotulo) => { const b = novo('button', { type: 'button', class: classe }, ...(nome ? [icone(nome)] : [])); rotula(b, rotulo); return b; };
  j.botaoNome = novo('strong');
  j.onde = novo('span', { class: 'onde' });
  j.pilula = novo('span');
  j.chips = novo('span', { class: 'ligados' });
  j.botaoLiga = botao('icone liga', 'fio', T.ligar);
  j.botaoLiga.setAttribute('aria-pressed', 'false');
  j.botaoAmplia = botao('icone', 'amplia', T.ampliar);
  j.reabre = botao('icone', 'reabre', T.reabrir);
  const fecha = botao('icone fechar', 'fecha', T.fechar);
  j.titulo = novo('header', { class: 'titulo', tabindex: '0' }, avatar(j), j.botaoNome, j.onde, novo('span', { class: 'situacao' }, j.pilula), j.chips, j.botaoLiga, j.reabre, j.botaoAmplia, fecha);
  j.tela = novo('div', { class: 'tela' });
  j.fim = novo('div', { class: 'fim', hidden: '' });
  const canto = botao('canto', '', T.tamanho);
  j.el = pinta(novo('section', { class: 'janela' }, j.titulo, j.tela, j.fim, canto), j);
  j.el.dataset.id = j.id;
  // A linha dele no painel.
  [j.linhaNome, j.linhaSobre] = [novo('strong'), novo('small')];
  j.linha = novo('button', { type: 'button', class: 'agente' }, avatar(j), novo('span', {}, j.linhaNome, j.linhaSobre));
  j.linha.addEventListener('click', () => vaiPara(j));
  $('#agentes').append(novo('li', {}, j.linha));
  janelas.set(j.id, j);
  quadro.append(j.el);
  poe(j);

  j.el.addEventListener('pointerdown', () => frente(j));
  j.el.addEventListener('focusin', () => frente(j));
  j.titulo.addEventListener('pointerdown', (ev) => {
    if (ev.target.closest('button')) return;
    const [x, y] = [j.x, j.y];
    j.titulo.focus();
    if (j === cheia) return;
    arrasta(ev, (dx, dy) => { Object.assign(j, { x: x + dx / vista.zoom, y: y + dy / vista.zoom }); poe(j); desenhaFios(); }, (andou) => { if (andou) guardaPosicao(j); });
  });
  const alterna = () => { amplia(j === cheia ? null : j); j.term.focus(); };
  j.titulo.addEventListener('dblclick', (ev) => { if (!ev.target.closest('button')) alterna(); });
  j.botaoAmplia.addEventListener('click', alterna);
  canto.addEventListener('pointerdown', (ev) => {
    const [l, a] = [j.l, j.a];
    arrasta(ev, (dx, dy) => { Object.assign(j, { l: Math.max(320, l + dx / vista.zoom), a: Math.max(200, a + dy / vista.zoom) }); poe(j); desenhaFios(); ajustaDepois(j); }, (andou) => { if (andou) guardaPosicao(j); });
  });
  canto.addEventListener('keydown', (ev) => { if (SETAS[ev.key]) { ev.preventDefault(); redimensiona(j, ...SETAS[ev.key]); } });
  j.titulo.addEventListener('keydown', (ev) => {
    if (ev.target !== j.titulo) return;
    if (SETAS[ev.key]) { if (j !== cheia) (ev.shiftKey ? redimensiona : move)(j, ...SETAS[ev.key]); }
    else if (ev.key === 'Enter') j.term.focus();
    else if (ev.key === 'Delete') fecha.click();
    else return;
    ev.preventDefault();
  });

  let arrastou = false;
  j.botaoLiga.addEventListener('pointerdown', (ev) => {
    let fio, alvo;
    arrastou = false;
    arrasta(ev, (_, __, e) => {
      arrastou = true;
      const sobre = document.elementFromPoint(e.clientX, e.clientY)?.closest('.janela');
      alvo?.classList.remove('alvo');
      alvo = sobre && sobre !== j.el ? sobre : null;
      alvo?.classList.add('alvo');
      fio?.remove();
      const ponta = noQuadro(e);
      fio = pinta(emSvg('path', { d: curva(lado(j, ponta[0] > j.el.offsetLeft + j.el.offsetWidth / 2), ponta), class: 'fio novo' }), j);
      svg.append(fio);
    }, () => {
      fio?.remove();
      alvo?.classList.remove('alvo');
      if (alvo) liga(j.id, alvo.dataset.id, true);
    });
  });
  j.botaoLiga.addEventListener('click', () => {
    if (arrastou) { arrastou = false; return; }
    if (!ligando || ligando === j) return esperaOutra(ligando ? null : j);
    liga(ligando.id, j.id);
    esperaOutra(null);
  });
  j.reabre.addEventListener('click', () => { j.term.reset(); pede('reabre', { id: j.id }); });
  fecha.addEventListener('click', () => { if (!j.vivo || confirm(T.confirma)) pede('fecha', { id: j.id }); });

  j.term = new Terminal({
    cols: j.colunas ?? 80, rows: j.linhas ?? 24, fontSize: LETRA * vista.zoom, fontFamily: '"Cascadia Mono", Consolas, "DejaVu Sans Mono", monospace', scrollback: 5000,
    theme: { background: '#101216', foreground: '#dfe2ea', cursor: '#a899ff', selectionBackground: '#4a4470' },
  });
  j.term.open(j.tela);
  j.term.textarea.setAttribute('aria-label', `terminal ${j.nome}`);
  j.term.attachCustomKeyEventHandler((ev) => {
    if (ev.ctrlKey && ev.shiftKey && ev.code === 'Space') { if (ev.type === 'keydown') j.titulo.focus(); ev.preventDefault(); return false; }
    // Colar e copiar são do navegador.
    return !(ev.ctrlKey && (ev.code === 'KeyV' || (ev.code === 'KeyC' && j.term.hasSelection())));
  });
  // O que foi guardado traz perguntas do programa ao terminal: respondê-las de novo digitaria lixo nele.
  let repondo = Boolean(dados.saida);
  if (repondo) j.term.write(dados.saida, () => { repondo = false; });
  j.term.onData((d) => { if (!repondo && j.vivo) digita(j, d); });
  atualiza(j, dados);
  ajustaDepois(j);
  $('#vazio').hidden = true;
  return j;
}

function atualiza(j, { nome, pasta: onde, vivo, erro, situacao, por }) {
  Object.assign(j, { nome, pasta: onde, vivo, erro, por });
  j.botaoNome.textContent = j.linhaNome.textContent = nome;
  j.curta = onde.split(/[\\/]/).filter(Boolean).at(-1) ?? onde;
  j.onde.textContent = [j.curta, por && `${T.abertaPor} ${por}`].filter(Boolean).join(' · ');
  j.onde.title = j.linha.title = onde;
  j.el.setAttribute('aria-label', nome);
  j.titulo.setAttribute('aria-label', `${nome}, ${onde}`);
  j.reabre.hidden = vivo;
  j.fim.hidden = vivo;
  j.fim.textContent = vivo ? '' : [T.situacoes.encerrado, erro].filter(Boolean).join(': ');
  mostraSituacao(j, situacao);
}

function mostraSituacao(j, situacao) {
  const s = j.vivo ? situacao ?? 'abrindo' : 'encerrado';
  j.situacao = situacao;
  j.el.dataset.situacao = s;
  j.pilula.textContent = T.situacoes[s];
  j.linhaSobre.textContent = `${T.situacoes[s]} · ${j.curta}`;
  for (const e of [j.el, j.linha]) { e.classList.toggle('espera', s === 'espera'); e.classList.toggle('morta', !j.vivo); }
  const n = [...janelas.values()].filter((o) => o.vivo && o.situacao === 'espera').length;
  document.title = `${n ? `(${n}) ` : ''}NewCodex hub`; // a aba do navegador também chama
}

function tira(id) {
  const j = janelas.get(id);
  if (!j) return;
  if (ligando === j) esperaOutra(null);
  if (cheia === j) amplia(null);
  j.term.dispose();
  j.el.remove();
  j.linha.parentElement.remove();
  janelas.delete(id);
  $('#vazio').hidden = janelas.size > 0;
  quadro.focus();
}

// ---------- as conversas entre eles ----------

function mostraConversa({ de, para, deNome, paraNome, texto, resposta, em }) {
  const lista = $('#conversas');
  const noFim = lista.scrollHeight - lista.scrollTop - lista.clientHeight < 40;
  const quem = (id, nome) => pinta(novo('b', {}, nome), janelas.get(id));
  const b = novo('button', { type: 'button', class: 'conversa', 'aria-expanded': 'false' },
    novo('header', {}, quem(de, deNome), '→', quem(para, paraNome), novo('time', {}, [resposta && T.respondeu, new Date(em).toLocaleTimeString(T.idioma, { hour: '2-digit', minute: '2-digit' })].filter(Boolean).join(' · '))),
    novo('p', {}, texto));
  b.addEventListener('click', () => b.setAttribute('aria-expanded', String(b.getAttribute('aria-expanded') !== 'true')));
  lista.append(novo('li', {}, b));
  while (lista.children.length > 100) lista.firstChild.remove();
  $('#sem-conversas').hidden = true;
  if (noFim) lista.scrollTop = lista.scrollHeight;
}

function mostraAutonomia(modo) {
  $(`#autonomia [value="${modo}"]`).checked = true;
  $('#porque').textContent = T.modos[modo][1];
}

// ---------- o que chega do hub ----------

const CHEGOU = {
  estado(ev) {
    for (const id of [...janelas.keys()]) tira(id);
    $('#conversas').replaceChildren();
    $('#sem-conversas').hidden = false;
    [pasta, vista, fios] = [ev.pasta, { ...ev.quadro }, ev.fios];
    for (const d of ev.janelas) monta(d);
    for (const c of ev.conversas) mostraConversa(c);
    mostraAutonomia(ev.autonomia);
    redesenha();
    desenhaLigados();
    aviso('');
    [...janelas.values()][0]?.term.focus();
  },
  janela({ j: d }) {
    let j = janelas.get(d.id);
    if (j) { const voltou = d.vivo && !j.vivo; atualiza(j, d); if (voltou) { Object.assign(j, { colunas: 0, linhas: 0 }); ajustaDepois(j); } }
    else { j = monta(d); if (!cheia) frente(j); desenhaFios(); }
    if (irPara === d.id) { irPara = null; vaiPara(j); } // a que um agente abriu não rouba o teclado de ninguém
  },
  dados: ({ id, d }) => janelas.get(id)?.term.write(d),
  situacao({ id, situacao }) { const j = janelas.get(id); if (j) mostraSituacao(j, situacao); },
  fecha({ id }) { tira(id); desenhaFios(); },
  fios(ev) { fios = ev.fios; desenhaFios(); desenhaLigados(); },
  recado(ev) { corre(ev.de, ev.para); mostraConversa(ev); },
  autonomia: ({ modo }) => mostraAutonomia(modo),
};

async function escuta() {
  for (;;) {
    try {
      const r = await fetch('/api/fluxo', { headers: { 'x-codigo': codigo } });
      if (r.status === 401) return aviso(T.semCodigo, true);
      const leitor = r.body.pipeThrough(new TextDecoderStream()).getReader();
      let resto = '';
      for (;;) {
        const { value, done } = await leitor.read();
        if (done) break;
        const partes = (resto + value).split('\n\n');
        resto = partes.pop();
        for (const p of partes) { const ev = JSON.parse(p.slice('data: '.length)); CHEGOU[ev.t]?.(ev); }
      }
    } catch (e) { console.error(e); } // o hub fechou
    aviso(T.caiu, true);
    await new Promise((ok) => setTimeout(ok, 2000));
  }
}

// ---------- a página ----------

function novaJanela() {
  $('#campo-nome').value = '';
  $('#campo-pasta').value = pasta;
  $('#campo-ligar').checked = true;
  $('.marca').hidden = !janelas.size;
  $('#dialogo').returnValue = '';
  $('#dialogo').showModal();
}

async function criaJanela() {
  const r = await pede('janela', { nome: $('#campo-nome').value, pasta: $('#campo-pasta').value, ligar: $('#campo-ligar').checked });
  if (!r) return;
  if (janelas.has(r.id)) vaiPara(janelas.get(r.id)); else irPara = r.id;
}

async function comeca() {
  T = await (await fetch('/textos.json')).json();
  document.documentElement.lang = T.idioma;
  for (const [alvo, texto] of [['#nova span', T.novaJanela], ['#titulo-dialogo', T.novaJanela], ['#rotulo-nome', T.nome], ['#rotulo-pasta', T.pasta], ['#rotulo-ligar', T.ligarTodos], ['#porque-ligar', T.ligarTodosPorque],
    ['#cria', T.criar], ['#cancela', T.cancelar], ['#rotulo-agentes', T.agentes], ['#rotulo-conversas', T.conversas], ['#sem-conversas', T.semConversas], ['#vazio', T.vazio], ['#autonomia legend', T.autonomia], ['#atalhos h2', T.atalhos]]) $(alvo).textContent = texto;
  for (const [alvo, rotulo] of [['#aproxima', T.aproxima], ['#afasta', T.afasta], ['#centraliza', T.centraliza], ['#esconde', T.painel], ['#mostra', T.painel], ['#nova-2', T.novaJanela], ['#organiza', T.organizar], ['#tudo', T.verTudo], ['#ajuda', T.atalhos]]) rotula($(alvo), rotulo);
  quadro.setAttribute('aria-label', T.quadro);
  $('#atalhos dl').append(...T.teclas.flatMap(([tecla, faz]) => [novo('dt', {}, tecla), novo('dd', {}, faz)]));
  $('#autonomia .opcoes').append(...Object.entries(T.modos).map(([modo, [nome]]) => {
    const campo = novo('input', { type: 'radio', name: 'autonomia', value: modo });
    campo.addEventListener('change', () => pede('autonomia', { modo }));
    return novo('label', {}, campo, nome);
  }));
  if (!codigo) return aviso(T.semCodigo, true);
  if (innerWidth <= 760) painel(false);
  for (const [alvo, faz] of [['#nova', novaJanela], ['#nova-2', novaJanela], ['#esconde', () => painel(false)], ['#mostra', () => painel(true)], ['#organiza', organiza], ['#tudo', verTudo],
    ['#aproxima', () => zoomEm(vista.zoom + 0.15)], ['#afasta', () => zoomEm(vista.zoom - 0.15)], ['#centraliza', () => zoomEm(1)]]) $(alvo).addEventListener('click', faz);
  $('#dialogo').addEventListener('close', () => { if ($('#dialogo').returnValue === 'sim') criaJanela(); });
  // Enter num campo cria: sem isto, o primeiro botão do formulário, Cancelar, é o que vale.
  for (const c of ['#campo-nome', '#campo-pasta']) $(c).addEventListener('keydown', (ev) => { if (ev.key === 'Enter') { ev.preventDefault(); $('#dialogo').close('sim'); } });
  quadro.addEventListener('pointerdown', (ev) => {
    if (ev.target !== quadro && ev.target !== svg) return;
    const { x, y } = vista;
    quadro.focus();
    arrasta(ev, (dx, dy) => { vista = { ...vista, x: x + dx / vista.zoom, y: y + dy / vista.zoom }; redesenha(); }, (andou) => { if (andou) gravaVista(); });
  });
  quadro.addEventListener('keydown', (ev) => {
    if (ev.target !== quadro || !SETAS[ev.key]) return;
    ev.preventDefault();
    usaVista({ ...vista, x: vista.x - SETAS[ev.key][0] * 2, y: vista.y - SETAS[ev.key][1] * 2 });
  });
  // Ctrl+roda é o zoom do quadro, em qualquer lugar dele; a roda no fundo anda; no terminal, é dele.
  addEventListener('wheel', (ev) => {
    if (ev.ctrlKey) { ev.preventDefault(); zoomEm(vista.zoom * (ev.deltaY < 0 ? 1.1 : 0.9), noQuadro(ev)); }
    else if (ev.target === quadro || ev.target === svg) usaVista({ ...vista, x: vista.x - ev.deltaX / vista.zoom, y: vista.y - ev.deltaY / vista.zoom });
  }, { passive: false, capture: true });
  addEventListener('resize', () => { if (cheia) { poe(cheia); ajustaDepois(cheia); } });
  matchMedia('(prefers-color-scheme: dark)').addEventListener('change', desenhaFios);
  addEventListener('keydown', (ev) => {
    if (ev.target.closest?.('.tela') || $('#dialogo').open) return;
    if (ev.altKey && ev.code === 'KeyN') { ev.preventDefault(); novaJanela(); }
    else if (ev.key === 'Escape' && ligando) esperaOutra(null);
  });
  escuta();
}

comeca();
