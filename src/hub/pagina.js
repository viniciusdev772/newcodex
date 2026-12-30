// A página do `newcodex hub`: janelas de terminal (xterm.js) num quadro, ligadas por fios. Sem build e sem nada de fora.
// O código vem no fragmento do endereço, que o navegador não manda a ninguém, e segue em cabeçalho.
'use strict';

const codigo = location.hash.slice(1);
const $ = (s) => document.querySelector(s);
const quadro = $('#quadro');
const svg = $('#fios');
const janelas = new Map(); // id -> { ...dados, el, term, ... }
let T = {};
let vista = { x: 0, y: 0, zoom: 1 };
let fios = [];
let pasta = '';
let ligando = null; // a janela que espera a outra ponta
let topo = 1;

const novo = (marca, attrs = {}, ...filhos) => {
  const e = document.createElement(marca);
  for (const [k, v] of Object.entries(attrs)) e.setAttribute(k, v);
  e.append(...filhos);
  return e;
};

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
  Object.assign(j.el.style, { left: `${(j.x + x) * zoom}px`, top: `${(j.y + y) * zoom}px`, width: `${j.l * zoom}px`, height: `${j.a * zoom}px` });
  j.el.style.setProperty('--z', zoom);
}

function redesenha() {
  for (const j of janelas.values()) poe(j);
  const passo = 24 * vista.zoom;
  quadro.style.backgroundSize = `${passo}px ${passo}px`;
  quadro.style.backgroundPosition = `${vista.x * vista.zoom}px ${vista.y * vista.zoom}px`;
  $('#centraliza').textContent = `${Math.round(vista.zoom * 100)}%`;
  desenhaFios();
}

let grava;
const gravaVista = () => { clearTimeout(grava); grava = setTimeout(() => pede('quadro', vista), 400); };

function zoomEm(zoom, px = innerWidth / 2, py = innerHeight / 2) {
  const z = Math.min(2, Math.max(0.4, Math.round(zoom * 20) / 20));
  vista = { x: px / z - (px / vista.zoom - vista.x), y: py / z - (py / vista.zoom - vista.y), zoom: z };
  for (const j of janelas.values()) { j.term.options.fontSize = 13 * z; ajustaDepois(j); }
  redesenha();
  gravaVista();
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

const curva = ([x1, y1], [x2, y2]) => {
  const d = Math.max(40, Math.abs(x2 - x1) / 2);
  const s = x2 >= x1 ? 1 : -1;
  return `M ${x1} ${y1} C ${x1 + d * s} ${y1}, ${x2 - d * s} ${y2}, ${x2} ${y2}`;
};
const lado = (j, direita) => [j.el.offsetLeft + (direita ? j.el.offsetWidth : 0), j.el.offsetTop + 17 * vista.zoom];

function traco(d, classe) {
  const p = document.createElementNS('http://www.w3.org/2000/svg', 'path');
  p.setAttribute('d', d);
  p.setAttribute('class', classe);
  return p;
}

function desenhaFios() {
  const foco = document.activeElement?.dataset?.fio;
  svg.replaceChildren();
  for (const [a, b] of fios) {
    const [ja, jb] = [janelas.get(a), janelas.get(b)];
    if (!ja || !jb) continue;
    const [e, d] = ja.el.offsetLeft <= jb.el.offsetLeft ? [ja, jb] : [jb, ja];
    const caminho = curva(lado(e, true), lado(d, false));
    const pega = traco(caminho, 'pega');
    pega.dataset.fio = `${a} ${b}`;
    for (const [k, v] of [['tabindex', '0'], ['role', 'button'], ['aria-label', `${T.desligar} ${ja.nome} · ${jb.nome}`]]) pega.setAttribute(k, v);
    pega.addEventListener('click', () => liga(a, b, false));
    pega.addEventListener('keydown', (ev) => { if (['Enter', ' ', 'Delete'].includes(ev.key)) { ev.preventDefault(); liga(a, b, false); } });
    const visivel = traco(caminho, 'fio');
    visivel.dataset.par = `${a} ${b}`;
    svg.append(pega, visivel);
    if (foco === pega.dataset.fio) pega.focus();
  }
  for (const j of janelas.values()) {
    const outros = [...janelas.values()].filter((o) => o !== j && ligados(j.id, o.id));
    j.chips.replaceChildren(...outros.map((o) => {
      const c = novo('button', { type: 'button', title: `${T.desligar} ${o.nome}`, 'aria-label': `${T.desligar} ${o.nome}` }, `⇄ ${o.nome} ×`);
      c.addEventListener('click', () => liga(j.id, o.id, false));
      return c;
    }));
  }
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
  const colunas = Math.max(10, Math.floor((j.tela.clientWidth - 20) / (desenho.offsetWidth / j.term.cols)));
  const linhas = Math.max(3, Math.floor((j.tela.clientHeight - 6) / (desenho.offsetHeight / j.term.rows)));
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

const frente = (j) => { j.el.style.zIndex = ++topo; };
const guardaPosicao = (j) => pede('posicao', { id: j.id, x: j.x, y: j.y, l: j.l, a: j.a });

function move(j, dx, dy) {
  Object.assign(j, { x: j.x + dx, y: j.y + dy });
  poe(j);
  desenhaFios();
  guardaPosicao(j);
}

function redimensiona(j, dl, da) {
  Object.assign(j, { l: Math.min(3000, Math.max(320, j.l + dl)), a: Math.min(2000, Math.max(200, j.a + da)) });
  poe(j);
  desenhaFios();
  ajustaDepois(j);
  guardaPosicao(j);
}

const SETAS = { ArrowLeft: [-20, 0], ArrowRight: [20, 0], ArrowUp: [0, -20], ArrowDown: [0, 20] };

function monta(dados) {
  const j = { ...dados, porMandar: '' };
  const botao = (classe, nome, rotulo) => novo('button', { type: 'button', class: classe, title: rotulo, 'aria-label': rotulo }, nome);
  j.botaoNome = novo('strong');
  j.onde = novo('span', { class: 'onde' });
  j.chips = novo('span', { class: 'ligados' });
  j.botaoLiga = botao('liga', '⇄', T.ligar);
  j.botaoLiga.setAttribute('aria-pressed', 'false');
  j.reabre = botao('reabre', '⟳', T.reabrir);
  const fecha = botao('fecha', '×', T.fechar);
  j.titulo = novo('header', { class: 'titulo', tabindex: '0' }, novo('span', { class: 'ponto' }), j.botaoNome, j.onde, j.chips, j.botaoLiga, j.reabre, fecha);
  j.tela = novo('div', { class: 'tela' });
  j.estado = novo('div', { class: 'estado', hidden: '' });
  const canto = botao('canto', '', T.tamanho);
  j.el = novo('section', { class: 'janela' }, j.titulo, j.tela, j.estado, canto);
  j.el.dataset.id = j.id;
  janelas.set(j.id, j);
  quadro.append(j.el);
  poe(j);

  j.el.addEventListener('pointerdown', () => frente(j));
  j.el.addEventListener('focusin', () => frente(j));
  j.titulo.addEventListener('pointerdown', (ev) => {
    if (ev.target.closest('button')) return;
    const [x, y] = [j.x, j.y];
    j.titulo.focus();
    arrasta(ev, (dx, dy) => { Object.assign(j, { x: x + dx / vista.zoom, y: y + dy / vista.zoom }); poe(j); desenhaFios(); }, (andou) => { if (andou) guardaPosicao(j); });
  });
  canto.addEventListener('pointerdown', (ev) => {
    const [l, a] = [j.l, j.a];
    arrasta(ev, (dx, dy) => { Object.assign(j, { l: Math.max(320, l + dx / vista.zoom), a: Math.max(200, a + dy / vista.zoom) }); poe(j); desenhaFios(); ajustaDepois(j); }, (andou) => { if (andou) guardaPosicao(j); });
  });
  canto.addEventListener('keydown', (ev) => { if (SETAS[ev.key]) { ev.preventDefault(); redimensiona(j, ...SETAS[ev.key]); } });
  j.titulo.addEventListener('keydown', (ev) => {
    if (ev.target !== j.titulo) return;
    if (SETAS[ev.key]) (ev.shiftKey ? redimensiona : move)(j, ...SETAS[ev.key]);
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
      fio = traco(curva(lado(j, e.clientX > j.el.offsetLeft + j.el.offsetWidth / 2), [e.clientX, e.clientY]), 'fio novo');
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
    cols: j.colunas ?? 80, rows: j.linhas ?? 24, fontSize: 13 * vista.zoom, fontFamily: '"Cascadia Mono", Consolas, "DejaVu Sans Mono", monospace', scrollback: 5000,
    theme: { background: '#101216', foreground: '#dfe2ea', cursor: '#a594ff', selectionBackground: '#4a4470' },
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
  return j;
}

function atualiza(j, { nome, pasta: onde, vivo, erro }) {
  Object.assign(j, { nome, pasta: onde, vivo, erro });
  j.botaoNome.textContent = nome;
  [j.onde.textContent, j.onde.title] = [onde.split(/[\\/]/).filter(Boolean).at(-1) ?? onde, onde];
  j.el.setAttribute('aria-label', nome);
  j.titulo.setAttribute('aria-label', `${nome}, ${onde}`);
  j.el.classList.toggle('morta', !vivo);
  j.reabre.hidden = vivo;
  j.estado.hidden = vivo;
  j.estado.textContent = vivo ? '' : [T.encerrado, erro].filter(Boolean).join(': ');
}

function tira(id) {
  const j = janelas.get(id);
  if (!j) return;
  if (ligando === j) esperaOutra(null);
  j.term.dispose();
  j.el.remove();
  janelas.delete(id);
  quadro.focus();
}

// ---------- o que chega do hub ----------

const CHEGOU = {
  estado(ev) {
    for (const id of [...janelas.keys()]) tira(id);
    [pasta, vista, fios] = [ev.pasta, { ...ev.quadro }, ev.fios];
    for (const d of ev.janelas) monta(d);
    redesenha();
    aviso('');
    [...janelas.values()][0]?.term.focus();
  },
  janela({ j: d }) {
    const j = janelas.get(d.id);
    if (j) { atualiza(j, d); if (d.vivo) { Object.assign(j, { colunas: 0, linhas: 0 }); ajustaDepois(j); } }
    else { frente(monta(d)); desenhaFios(); janelas.get(d.id).term.focus(); }
  },
  dados: ({ id, d }) => janelas.get(id)?.term.write(d),
  fecha({ id }) { tira(id); desenhaFios(); },
  fios(ev) { fios = ev.fios; desenhaFios(); },
  recado({ de, para }) {
    const p = [...svg.querySelectorAll('.fio')].find((f) => f.dataset.par?.split(' ').includes(de) && f.dataset.par.split(' ').includes(para));
    p?.classList.remove('passou');
    p?.getBoundingClientRect();
    p?.classList.add('passou');
  },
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
    } catch { /* o hub fechou */ }
    aviso(T.caiu, true);
    await new Promise((ok) => setTimeout(ok, 2000));
  }
}

// ---------- a página ----------

function novaJanela() {
  $('#campo-nome').value = '';
  $('#campo-pasta').value = pasta;
  $('#dialogo').returnValue = '';
  $('#dialogo').showModal();
}

async function comeca() {
  T = await (await fetch('/textos.json')).json();
  document.documentElement.lang = T.idioma;
  for (const [alvo, texto] of [['#nova', T.novaJanela], ['#titulo-dialogo', T.novaJanela], ['#rotulo-nome', T.nome], ['#rotulo-pasta', T.pasta], ['#cria', T.criar], ['#cancela', T.cancelar], ['#dica', T.dica]]) $(alvo).textContent = texto;
  for (const [alvo, rotulo] of [['#aproxima', T.aproxima], ['#afasta', T.afasta], ['#centraliza', T.centraliza]]) { $(alvo).title = rotulo; $(alvo).setAttribute('aria-label', rotulo); }
  quadro.setAttribute('aria-label', T.quadro);
  if (!codigo) return aviso(T.semCodigo, true);
  $('#nova').addEventListener('click', novaJanela);
  $('#dialogo').addEventListener('close', () => {
    if ($('#dialogo').returnValue === 'sim') pede('janela', { nome: $('#campo-nome').value, pasta: $('#campo-pasta').value, x: 80 / vista.zoom - vista.x + (janelas.size % 4) * 40, y: 80 / vista.zoom - vista.y + (janelas.size % 4) * 40 });
  });
  // Enter num campo cria: sem isto, o primeiro botão do formulário, Cancelar, é o que vale.
  for (const c of ['#campo-nome', '#campo-pasta']) $(c).addEventListener('keydown', (ev) => { if (ev.key === 'Enter') { ev.preventDefault(); $('#dialogo').close('sim'); } });
  $('#aproxima').addEventListener('click', () => zoomEm(vista.zoom + 0.15));
  $('#afasta').addEventListener('click', () => zoomEm(vista.zoom - 0.15));
  $('#centraliza').addEventListener('click', () => {
    const todas = [...janelas.values()];
    if (todas.length) vista = { ...vista, x: 40 - Math.min(...todas.map((j) => j.x)), y: 70 - Math.min(...todas.map((j) => j.y)) };
    zoomEm(1, 0, 0);
  });
  quadro.addEventListener('pointerdown', (ev) => {
    if (ev.target !== quadro && ev.target !== svg) return;
    const { x, y } = vista;
    quadro.focus();
    arrasta(ev, (dx, dy) => { vista = { ...vista, x: x + dx / vista.zoom, y: y + dy / vista.zoom }; redesenha(); }, (andou) => { if (andou) gravaVista(); });
  });
  quadro.addEventListener('keydown', (ev) => {
    if (ev.target !== quadro || !SETAS[ev.key]) return;
    ev.preventDefault();
    vista = { ...vista, x: vista.x - SETAS[ev.key][0] * 2, y: vista.y - SETAS[ev.key][1] * 2 };
    redesenha();
    gravaVista();
  });
  // Ctrl+roda é o zoom do quadro, em qualquer lugar; a roda no fundo anda; no terminal, é dele.
  addEventListener('wheel', (ev) => {
    if (ev.ctrlKey) { ev.preventDefault(); zoomEm(vista.zoom * (ev.deltaY < 0 ? 1.1 : 0.9), ev.clientX, ev.clientY); }
    else if (ev.target === quadro || ev.target === svg) {
      vista = { ...vista, x: vista.x - ev.deltaX / vista.zoom, y: vista.y - ev.deltaY / vista.zoom };
      redesenha();
      gravaVista();
    }
  }, { passive: false, capture: true });
  addEventListener('keydown', (ev) => {
    if (ev.target.closest?.('.tela') || $('#dialogo').open) return;
    if (ev.altKey && ev.code === 'KeyN') { ev.preventDefault(); novaJanela(); }
    else if (ev.key === 'Escape' && ligando) esperaOutra(null);
  });
  escuta();
}

comeca();
