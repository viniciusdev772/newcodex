// Imagens: Sixel ida e volta, desenho por cima do texto, e geração com um Codex falso. Nada sai para a rede.
import assert from 'node:assert/strict';
import { after, test } from 'node:test';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { deflateSync } from 'node:zlib';

const raiz = fs.realpathSync(fs.mkdtempSync(path.join(os.tmpdir(), 'newcodex-img-')));
process.env.USERPROFILE = process.env.HOME = path.join(raiz, 'casa');
process.env.CODEX_HOME = path.join(raiz, 'codex');
const antes = process.cwd();
after(() => { process.chdir(antes); fs.rmSync(raiz, { recursive: true, force: true, maxRetries: 10, retryDelay: 300 }); });
process.chdir(raiz);
const { markdown } = await import('../src/tela/texto.mjs');
const { FERRAMENTAS_IMAGEM, abre, contrasta, destino, encolhe, figura, imagemDa, lePng, quantiza, sixel, tamanhoDoSvg } = await import('../src/ferramentas/imagem.mjs');
const { mosaico, sixelDeVerdade, tamanhoEmCelulas } = await import('../src/ferramentas/mosaico.mjs');
const { Decodificador } = await import('../src/tela/entrada.mjs');
const { Tela } = await import('../src/tela/tela.mjs');

/** Lê o Sixel de volta: matriz de [r,g,b] em porcentagem, ou null onde não pintou. */
function leSixel(s) {
  const [, w, h, corpo] = s.match(/^\x1bP0;1;0q"1;1;(\d+);(\d+)([\s\S]*)\x1b\\$/);
  const paleta = {};
  const px = Array(w * h).fill(null);
  let [x, y, cor] = [0, 0, 0];
  for (const m of corpo.matchAll(/#(\d+);2;(\d+);(\d+);(\d+)|#(\d+)|!(\d+)([?-~])|([?-~])|(\$)|(-)/g)) {
    if (m[1]) paleta[m[1]] = [m[2], m[3], m[4]].map(Number);
    else if (m[5]) cor = m[5];
    else if (m[9]) x = 0;
    else if (m[10]) { x = 0; y += 6; } else {
      const bits = (m[7] ?? m[8]).charCodeAt(0) - 63;
      for (let n = Number(m[6] ?? 1); n--; x++) for (let b = 0; b < 6; b++) if (bits & (1 << b)) { assert.ok(x < w && y + b < h, 'pintou fora'); px[(y + b) * w + x] = paleta[cor]; }
    }
  }
  return { w: Number(w), h: Number(h), px };
}
const pixels = (w, h, cor) => { const b = Buffer.alloc(w * h * 4); for (let i = 0; i < w * h; i++) { const [r, g, bl, a = 255] = cor(i % w, Math.floor(i / w)); b.set([bl, g, r, a], i * 4); } return b; };

test('sixel: cores, transparência e recorte voltam iguais', () => {
  const cor = (x, y) => (x === 0 ? [0, 0, 0, 0] : y < 7 ? [255, 0, 0] : x > 9 ? [0, 0, 255] : [255, 255, 255]);
  const f = { w: 17, h: 20, ...quantiza(pixels(17, 20, cor)) };
  for (const [de, ate] of [[0, 20], [5, 13]]) {
    const r = leSixel(sixel(f, de, ate));
    assert.deepEqual([r.w, r.h], [17, ate - de]);
    r.px.forEach((p, i) => { const [a, b, c, alfa = 255] = cor(i % 17, de + Math.floor(i / 17)); assert.deepEqual(p, alfa ? [a, b, c].map((v) => Math.round(v / 2.55)) : null); });
  }
  const degrade = quantiza(pixels(200, 200, (x, y) => [x, y, 255 - x]));
  assert.ok(degrade.paleta.length > 200 && degrade.paleta.length <= 255);
  degrade.indices.forEach((k, i) => { const [x, y] = [i % 200, Math.floor(i / 200)]; assert.ok(Math.hypot(degrade.paleta[k][0] - x, degrade.paleta[k][1] - y) < 24); });
  assert.deepEqual(quantiza(pixels(2, 2, () => [0, 0, 0, 0])).paleta, []);
});

/** Lê as linhas de volta: a cor de cada ponto de 8x16 por célula, ou null onde fica a cor do terminal. */
function leMosaico(linhas, colunas) {
  const dentro = { ' ': () => false, '▘': (x, y) => x < 4 && y < 8, '▝': (x, y) => x >= 4 && y < 8, '▖': (x, y) => x < 4 && y >= 8, '▗': (x, y) => x >= 4 && y >= 8, '▚': (x, y) => (x < 4) === (y < 8) };
  [...'▁▂▃▄▅▆▇'].forEach((g, i) => { dentro[g] = (x, y) => y >= 14 - i * 2; });
  [...'▏▎▍▌▋▊▉'].forEach((g, i) => { dentro[g] = (x) => x <= i; });
  return linhas.map((l) => {
    let [frente, atras] = [null, null];
    const celulas = [];
    for (const [t, sgr] of l.matchAll(/\x1b\[([\d;]*)m|[^\x1b]/g)) {
      if (sgr === undefined) { assert.ok(dentro[t], `bloco fora da faixa: ${t}`); celulas.push({ d: dentro[t], frente, atras }); continue; }
      assert.match(sgr, /^0(;|$)/); // todo estilo começa do zero: nada vaza de uma célula para outra
      const le = (n) => sgr.match(new RegExp(`${n};2;(\\d+);(\\d+);(\\d+)`))?.slice(1).map(Number) ?? null;
      [frente, atras] = /^0;7/.test(sgr) ? [le(48), le(38)] : [le(38), le(48)];
    }
    assert.equal(celulas.length, colunas);
    return celulas;
  });
}

test('mosaico: cada tipo de borda volta igual, e o transparente fica com a cor do terminal', () => {
  const [A, B, V] = [[200, 30, 10], [20, 60, 220], [0, 0, 0, 0]];
  const formas = [() => A, (x, y) => (y >= 14 ? A : B), (x, y) => (y >= 6 ? A : B), (x) => (x < 1 ? A : B), (x) => (x < 5 ? A : B), (x, y) => (x < 4 && y < 8 ? A : B), (x, y) => (x < 4 && y < 8 ? B : A), (x, y) => ((x < 4) === (y < 8) ? A : B),
    () => V, (x, y) => (y >= 8 ? A : V), (x, y) => (y < 8 ? A : V), (x, y) => (x < 4 && y < 8 ? V : A), (x) => (x >= 6 ? A : V)];
  const n = formas.length;
  const cor = (x, y) => formas[Math.floor(x / 8)](x % 8, y);
  const [linha] = leMosaico(mosaico({ w: n * 8, h: 16, bgra: pixels(n * 8, 16, cor) }, n, 1), n);
  linha.forEach((c, i) => { for (let y = 0; y < 16; y++) for (let x = 0; x < 8; x++) { const quer = cor(i * 8 + x, y); assert.deepEqual(c.d(x, y) ? c.frente : c.atras, quer === V ? null : quer, `forma ${i} em ${x},${y}`); } });
  // Foto: o erro médio tem de ser pequeno, senão o que aparece não é a imagem.
  const suave = (x, y) => [x % 256, (y * 2) % 256, 128];
  let erro = 0;
  leMosaico(mosaico({ w: 240, h: 160, bgra: pixels(240, 160, suave) }, 30, 10), 30).forEach((l, cy) => l.forEach((c, cx) => { for (let y = 0; y < 16; y += 3) for (let x = 0; x < 8; x += 3) { const p = c.d(x, y) ? c.frente : c.atras; const q = suave(cx * 8 + x, cy * 16 + y); erro += Math.hypot(p[0] - q[0], p[1] - q[1], p[2] - q[2]) / (30 * 10 * 18); } }));
  assert.ok(erro < 9, `erro médio ${erro}`);
});

test('mosaico: tamanho sem distorcer, ícone que cresce, e em que terminal o Sixel é de verdade', () => {
  assert.deepEqual(tamanhoEmCelulas({ w: 1024, h: 1024 }, 120, 40, 0.5), [80, 40]);
  assert.deepEqual(tamanhoEmCelulas({ w: 3000, h: 1000 }, 120, 40, 0.5), [120, 20]);
  assert.deepEqual(tamanhoEmCelulas({ w: 32, h: 32 }, 120, 40, 0.5), [16, 8]);
  assert.deepEqual(tamanhoEmCelulas({ w: 1, h: 5000 }, 120, 40, 0.5), [1, 40]);
  assert.deepEqual(tamanhoEmCelulas({ w: 5000, h: 1 }, 120, 40, 0.5), [120, 1]);
  const w = (env) => sixelDeVerdade(env, 'win32');
  assert.deepEqual([w({ WT_SESSION: 'x' }), w({ TERM_PROGRAM: 'WezTerm' }), w({ WT_SESSION: 'x', TERM_PROGRAM: 'vscode' }), w({ WT_SESSION: 'x', TERMINAL_EMULATOR: 'JetBrains-JediTerm' }), w({})], [true, true, false, false, false]);
  assert.equal(sixelDeVerdade({ TERM_PROGRAM: 'vscode' }, 'linux'), true); // lá quem responde é o próprio VS Code
});

test('png: todos os filtros e tipos de cor voltam iguais, e a redução respeita a transparência', () => {
  const [w, h] = [13, 10];
  const crc = Buffer.alloc(4);
  const bloco = (nome, d) => { const n = Buffer.alloc(4); n.writeUInt32BE(d.length); return Buffer.concat([n, Buffer.from(nome), d, crc]); };
  for (const [tipo, canais] of [[0, 1], [2, 3], [3, 1], [4, 2], [6, 4]]) {
    const v = (x, y, c) => (tipo === 3 ? (x + y) % 5 : (x * 37 + y * 91 + c * 53) % 256);
    const cru = Buffer.alloc((w * canais + 1) * h);
    for (let y = 0; y < h; y++) {
      const filtro = cru[y * (w * canais + 1)] = y % 5;
      for (let i = 0; i < w * canais; i++) {
        const em = (dx, dy) => { const j = i - dx * canais; return j < 0 || y < dy ? 0 : v(Math.floor(j / canais), y - dy, j % canais); };
        const [a, b, c] = [em(1, 0), em(0, 1), em(1, 1)];
        const p = [Math.abs(b - c), Math.abs(a - c), Math.abs(a + b - 2 * c)];
        cru[y * (w * canais + 1) + 1 + i] = em(0, 0) - [0, a, b, (a + b) >> 1, p[0] <= p[1] && p[0] <= p[2] ? a : p[1] <= p[2] ? b : c][filtro];
      }
    }
    const ihdr = Buffer.alloc(13); ihdr.writeUInt32BE(w, 0); ihdr.writeUInt32BE(h, 4); ihdr[8] = 8; ihdr[9] = tipo;
    const paleta = Buffer.from(Array.from({ length: 15 }, (_, i) => i * 16));
    const png = lePng(Buffer.concat([Buffer.from('89504e470d0a1a0a', 'hex'), bloco('IHDR', ihdr), ...(tipo === 3 ? [bloco('PLTE', paleta), bloco('tRNS', Buffer.from([0]))] : []), bloco('IDAT', deflateSync(cru)), bloco('IEND', Buffer.alloc(0))]));
    assert.deepEqual(png.bgra, pixels(w, h, (x, y) => {
      const c = (i) => v(x, y, i);
      return { 0: [c(0), c(0), c(0)], 2: [c(0), c(1), c(2)], 3: [...paleta.subarray(c(0) * 3, c(0) * 3 + 3), c(0) ? 255 : 0], 4: [c(0), c(0), c(0), c(1)], 6: [c(0), c(1), c(2), c(3)] }[tipo];
    }), `tipo ${tipo}`);
  }
  assert.equal(lePng(Buffer.from('nada')), null);
  const metade = encolhe({ w: 4, h: 2, bgra: pixels(4, 2, (x) => (x % 2 ? [0, 0, 0, 0] : [200, 100, 50])) }, 2, 9);
  assert.deepEqual([metade.w, metade.h, ...metade.bgra.subarray(0, 4)], [2, 1, 50, 100, 200, 127]);
});

test('desenho transparente da cor do terminal ganha fundo; o que já contrasta fica como é', () => {
  const casa = (cor) => pixels(10, 10, (x) => (x < 3 ? cor : [0, 0, 0, 0]));
  const [azul, branca] = [casa([30, 40, 60]), casa([240, 240, 240])];
  assert.deepEqual([...contrasta(azul, false).subarray(0, 4), ...contrasta(azul, false).subarray(12, 16)], [60, 40, 30, 255, 232, 232, 232, 255]);
  assert.equal(contrasta(azul, true), azul);
  assert.equal(contrasta(branca, false), branca);
  assert.equal(contrasta(branca, true)[12], 48);
  const cheia = pixels(4, 4, () => [0, 0, 0]);
  assert.equal(contrasta(cheia, false), cheia); // foto escura não é problema de transparência
});

test('tela: só repinta a figura quando ela muda ou o texto passa por cima', () => {
  let saida = '';
  const t = new Tela({ columns: 10, rows: 4, write: (s) => { saida += s; } });
  t.entra();
  const desenha = (linhas, y) => { saida = ''; t.desenha(linhas, null, y === null ? [] : [{ x: 1, y, linhas: 2, chave: `f${y}`, sixel: () => '<S>' }]); return saida.split('<S>').length - 1; };
  assert.equal(desenha(['a', 'm0', 'm1', 'b'], 1), 1);
  assert.equal(desenha(['mudou', 'm0', 'm1', 'b'], 1), 0);
  assert.equal(desenha(['mudou', 'm0', 'm1 selecionado', 'b'], 1), 1);
  assert.equal(desenha(['m0', 'm1', 'x', 'b'], 0), 1); // rolou
  assert.equal(desenha(['p', 'q', 'x', 'b'], null), 0);
  assert.match(saida, /\x1b\[1;1Hp/); // o texto novo apaga a figura
});

test('terminal conta se desenha imagem e o tamanho da célula, mesmo em pedaços', () => {
  const d = new Decodificador();
  assert.deepEqual(d.le('\x1b[?61;4;6;'), []);
  assert.deepEqual(d.le('22c\x1b[6;20;10tx'), [{ sabe: [61, 4, 6, 22] }, { celula: { h: 20, w: 10 } }, { texto: 'x' }]);
});

test('links: só o que existe ou é da web; programa nunca executa, só aparece na pasta', () => {
  fs.mkdirSync('com espaço', { recursive: true });
  for (const f of ['casa.svg', 'com espaço/ação.png', 'instala.exe', 'a.js', 'x.png.bat']) fs.writeFileSync(f, 'x');
  const p = (f) => ({ arquivo: path.join(raiz, f) });
  assert.deepEqual(['./casa.svg', 'com%20espa%C3%A7o/a%C3%A7%C3%A3o.png', `file:///${raiz.replaceAll('\\', '/')}/casa.svg`, path.join(raiz, 'casa.svg'), 'a.js:42', 'a.js#L10'].map(destino),
    [p('casa.svg'), p('com espaço/ação.png'), p('casa.svg'), p('casa.svg'), p('a.js'), p('a.js')]);
  assert.deepEqual(['nao-existe.png', '\\\\servidor\\x.png', '//servidor/x', 'javascript:alert(1)', 'ms-settings:x', 'https://', ''].map(destino), Array(7).fill(null));
  assert.deepEqual(destino('https://a.com/x?y=1'), { url: 'https://a.com/x?y=1' });
  const feitos = [];
  const com = { abreUrl: (x) => feitos.push(['app', path.basename(x)]), mostraNaPasta: (x) => feitos.push(['pasta', path.basename(x)]) };
  assert.deepEqual(['casa.svg', 'instala.exe', 'x.png.bat', 'a.js', 'sumiu.png'].map((l) => abre(l, com)), [true, true, true, true, false]);
  if (process.platform === 'win32') assert.deepEqual(feitos, [['app', 'casa.svg'], ['pasta', 'instala.exe'], ['pasta', 'x.png.bat'], ['pasta', 'a.js']]);
});

test('markdown: link vira texto clicável, endereço da web fica à vista, e o que não é link não muda', () => {
  const l = markdown('Criei [casa.svg](./casa.svg), veja [aqui](https://mau.com/x) ou https://b.com/y.\n![Ícone](./casa.svg)\n`[a](b)` e v[0](1) | [x](a(1).md)', 90);
  assert.deepEqual(l.map((x) => x.map(([t]) => t).join('')), ['Criei casa.svg, veja aqui (https://mau.com/x) ou https://b.com/y.', 'Ícone', '[a](b) e v0 | x']);
  assert.deepEqual(l.flat().filter((s) => s[2]).map((s) => s[2]), ['./casa.svg', 'https://mau.com/x', 'https://b.com/y', './casa.svg', '1', 'a(1).md']);
  assert.equal(l[1].imagem, './casa.svg');
  assert.ok(markdown('[um texto bem comprido que quebra](x.md)', 14).every((x) => x.filter(([t]) => t.trim()).every((s) => s[2] === 'x.md')));
});

test('tamanho do SVG e quais chamadas mostram imagem', () => {
  assert.deepEqual(tamanhoDoSvg('<svg width="32" height="16px" viewBox="0 0 9 9">'), [32, 16]);
  assert.deepEqual(tamanhoDoSvg('<svg viewBox="0 0 400 300">'), [400, 300]);
  assert.deepEqual(tamanhoDoSvg('<svg viewBox="0,0,8000,4000" stroke-width="3">'), [4000, 2000]);
  assert.deepEqual(tamanhoDoSvg('<svg width="100%">'), [1024, 1024]);
  assert.equal(imagemDa('read_file', { path: 'a.PNG' }), 'a.PNG');
  assert.equal(imagemDa('read_file', { path: 'a.svg' }), undefined); // aí ele leu o código
  assert.equal(imagemDa('render_image', { path: 'p.html' }), undefined);
  assert.equal(imagemDa('render_image', { path: 'p.html', output: 'o.png' }), 'o.png');
});

test('gerar: pede ao Codex pela entrada padrão, copia sem sobrescrever e explica as falhas', { skip: process.platform !== 'win32' }, async () => {
  const png = Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mP8z8Dwn4EIAAAWAAH/2wAAAABJRU5ErkJggg==', 'base64');
  fs.writeFileSync('base.png', png);
  fs.writeFileSync('falso.mjs', `import fs from 'node:fs'; import path from 'node:path';
    let s = ''; for await (const d of process.stdin) s += d;
    fs.writeFileSync(${JSON.stringify(path.join(raiz, 'visto.json'))}, JSON.stringify({ args: process.argv.slice(2), s, cwd: process.cwd() }));
    const id = 'abc-' + process.pid;
    console.log(JSON.stringify({ type: 'thread.started', thread_id: id }));
    if (s.includes('FALHA')) console.log(JSON.stringify({ type: 'item.completed', item: { type: 'agent_message', text: 'quota reached' } }));
    else { const p = path.join(process.env.CODEX_HOME, 'generated_images', id); fs.mkdirSync(p, { recursive: true }); fs.copyFileSync(${JSON.stringify(path.join(raiz, 'base.png'))}, path.join(p, 'x.png')); }`);
  fs.mkdirSync('bin');
  fs.writeFileSync('bin/codex.cmd', `@"${process.execPath}" "${path.join(raiz, 'falso.mjs')}" %*\r\n`);
  const chave = Object.keys(process.env).find((k) => k.toUpperCase() === 'PATH');
  const caminho = process.env[chave];
  const gera = (a) => FERRAMENTAS_IMAGEM.generate_image.executa(a, {});
  try {
    process.env[chave] = path.join(raiz, 'bin');
    const r = await gera({ prompt: 'gato "azul" & %PATH%', path: 'img/gato.png', references: ['base.png'] });
    assert.deepEqual(r.map((p) => p.type), ['input_text', 'input_image']);
    assert.deepEqual(fs.readFileSync('img/gato.png'), png);
    const visto = JSON.parse(fs.readFileSync('visto.json'));
    assert.match(visto.s, /gato "azul" & %PATH%$/);
    assert.ok(visto.args.includes('--ignore-user-config') && visto.args.includes('read-only') && visto.args.includes(path.join(raiz, 'base.png')));
    assert.ok(!visto.args.some((a) => /gato/.test(a)));
    assert.deepEqual(fs.readdirSync(visto.cwd), []);
    await assert.rejects(gera({ prompt: 'x', path: 'img/gato.png' }), /already exists/);
    await assert.rejects(gera({ prompt: 'FALHA', path: 'img/b.png' }), /did not produce an image: quota reached/);
    process.env[chave] = raiz;
    await assert.rejects(gera({ prompt: 'x', path: 'c.png' }), /official Codex CLI[\s\S]*render_image/);
  } finally { process.env[chave] = caminho; }
  assert.ok(FERRAMENTAS_IMAGEM.generate_image.perigo({ references: ['C:/fora/x.png'] }));
});

test('figura: o Windows decodifica e reduz sem distorcer; arquivo inválido vira mensagem', { skip: process.platform !== 'win32' }, async () => {
  const f = await figura('base.png', { colunas: 10, linhas: 5, celula: { w: 10, h: 20 } });
  assert.deepEqual([f.largura, f.altura, f.w, f.h, f.colunas, f.linhas], [1, 1, 1, 1, 1, 1]);
  const bmp = Buffer.alloc(54 + 400 * 300 * 3, 200); // 400x300 num arquivo escrito à mão
  bmp.fill(0, 0, 54); bmp.write('BM'); bmp.writeUInt32LE(bmp.length, 2); bmp.writeUInt32LE(54, 10); bmp.writeUInt32LE(40, 14);
  bmp.writeInt32LE(400, 18); bmp.writeInt32LE(300, 22); bmp.writeUInt16LE(1, 26); bmp.writeUInt16LE(24, 28);
  fs.writeFileSync('g.bmp', bmp);
  const g = await figura('g.bmp', { colunas: 20, linhas: 24, celula: { w: 10, h: 20 } });
  assert.deepEqual([g.largura, g.w, g.h, g.colunas, g.linhas], [400, 200, 150, 20, 8]);
  fs.writeFileSync('ruim.png', 'nada');
  await assert.rejects(figura('ruim.png', { colunas: 10, linhas: 5, celula: { w: 10, h: 20 } }), /não consegui abrir/);
  const b = await figura('g.bmp', { colunas: 60, linhas: 40 }); // sem Sixel: em blocos
  assert.deepEqual([b.largura, b.colunas, b.linhas, b.celulas.length], [400, 60, 23, 23]);
  assert.match(b.celulas[0], /48;2;200;200;200m {60}$/);
});
