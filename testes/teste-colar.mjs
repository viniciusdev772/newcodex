// Colar e arrastar: etiquetas na caixa, imagem conferida antes de ir, e nada se perde. A área de transferência é sempre falsa:
// um teste que use a de verdade apaga o que a pessoa copiou.
import assert from 'node:assert/strict';
import { after, test } from 'node:test';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { pathToFileURL } from 'node:url';
import { deflateSync } from 'node:zlib';

const raiz = fs.realpathSync(fs.mkdtempSync(path.join(os.tmpdir(), 'newcodex-colar-')));
process.env.USERPROFILE = process.env.HOME = path.join(raiz, 'casa');
after(() => fs.rmSync(raiz, { recursive: true, force: true, maxRetries: 10, retryDelay: 300 }));
const { areaDeTransferencia, imagensNo, parte, pedidoDe, prepara } = await import('../src/ferramentas/colar.mjs');
const { SAIDAS } = await import('../src/ferramentas/ferramentas.mjs');
const { Decodificador, Editor } = await import('../src/tela/entrada.mjs');
const { Tui } = await import('../src/tela/tui.mjs');
assert.ok(SAIDAS.startsWith(raiz), 'o teste não pode escrever na pasta real');

/** PNG de verdade, cinza, do tamanho pedido. */
function png(w, h) {
  const bloco = (nome, dados) => { const b = Buffer.alloc(12 + dados.length); b.writeUInt32BE(dados.length); b.write(nome, 4, 'latin1'); dados.copy(b, 8); b.writeUInt32BE(crc(b.subarray(4, 8 + dados.length)), 8 + dados.length); return b; };
  const crc = (b) => { let c = -1; for (const x of b) { c ^= x; for (let k = 0; k < 8; k++) c = (c >>> 1) ^ (c & 1 ? 0xedb88320 : 0); } return (c ^ -1) >>> 0; };
  const cab = Buffer.alloc(13); cab.writeUInt32BE(w); cab.writeUInt32BE(h, 4); cab[8] = 8;
  return Buffer.concat([Buffer.from('89504e470d0a1a0a', 'hex'), bloco('IHDR', cab), bloco('IDAT', deflateSync(Buffer.alloc((w + 1) * h))), bloco('IEND', Buffer.alloc(0))]);
}
const arq = (nome, dados = png(40, 20)) => { const p = path.join(raiz, nome); fs.writeFileSync(p, dados); return p; };
const [um, dois] = [arq('um dois.png'), arq('tres.png')];
const dorme = (ms) => new Promise((r) => { setTimeout(r, ms); });

function monta(le = async () => ({ arquivos: [], texto: '' })) {
  const t = new Tui({ lista: [], modelo: { slug: 'm', esforcos: [] }, auto: false, salva() {}, sugerir: false });
  t.pede = () => {};
  t.atualizaEdicoes = t.listaArquivos = async () => {};
  t.recebidos = [];
  t.sessao = { id: 's', turnos: [], historico: [], fecha() {}, registro: {}, turno: async (p) => { t.recebidos.push(p); } };
  t.le = le;
  t.digita = (s) => { for (const e of new Decodificador().le(s)) t.evento(e); };
  t.pronto = async () => { while (t.colando.size) await Promise.all(t.colando); await dorme(1); };
  return t;
}
const VAZIA = '\x1b[200~\x1b[201~'; // o que o Windows Terminal manda no Ctrl+V com uma imagem copiada
const colado = (s) => `\x1b[200~${s}\x1b[201~`;

test('caminhos: só vira imagem quando o texto inteiro é caminho de imagem que existe', () => {
  assert.deepEqual(imagensNo(um), [um]); // com espaço e sem aspas
  assert.deepEqual(imagensNo(`"${um}" ${dois}`), [um, dois]);
  assert.deepEqual(imagensNo(`'${um}'\n${dois}\n`), [um, dois]);
  assert.deepEqual(imagensNo(pathToFileURL(um).href), [um]);
  for (const t of ['', 'tres.png', `veja ${dois}`, `${dois} ficou ruim`, path.join(raiz, 'nao.png'), raiz, '\\\\servidor\\x\\a.png', 'https://x.y/a.png']) assert.deepEqual(imagensNo(t), [], t);
});

test('Ctrl+V com imagem copiada: etiqueta no cursor na hora, e a imagem vai com o pedido', async () => {
  let solta;
  const t = monta(() => new Promise((ok) => { solta = ok; }));
  t.digita('deixe igual à');
  t.digita(VAZIA);
  assert.equal(t.editor.texto, 'deixe igual à [Imagem 1] '); // antes de ler
  t.digita('e só');
  t.digita('\r'); // apressado: não pode sair sem a imagem nem sumir
  await dorme(5);
  assert.deepEqual(t.recebidos, []);
  solta({ arquivos: [dois], texto: '' });
  await t.pronto(); await dorme(5);
  const [p] = t.recebidos;
  assert.deepEqual(p.map((x) => x.type), ['input_text', 'input_text', 'input_image']);
  assert.equal(p[0].text, 'deixe igual à [Imagem 1] e só');
  assert.equal(p[1].text, `Attachment [Imagem 1]: 40x20 pixels, saved at ${dois}`);
  assert.match(p[2].image_url, /^data:image\/png;base64,/);
  assert.equal(pedidoDe(p), 'deixe igual à [Imagem 1] e só');
  assert.deepEqual(t.blocos.map((b) => [b.tipo, b.texto]), [['usuario', 'deixe igual à [Imagem 1] e só'], ['acao', 'Imagem 1 · 40×20']]);
  assert.equal(t.blocos[1].imagem, dois);
  assert.equal(t.editor.texto, '');

  // A seta para cima traz o pedido com a imagem ainda valendo.
  t.digita('\x1b[A\r'); await dorme(5);
  assert.equal(t.recebidos[1].at(-1).type, 'input_image');
});

test('arrastar, várias de uma vez, e arquivo ruim que não derruba os bons', async () => {
  const ruim = arq('ruim.png', Buffer.from('isto não é uma imagem, só tem o nome'));
  const t = monta();
  t.digita(colado(`"${um}" "${ruim}" ${dois}`));
  await t.pronto();
  assert.match(t.editor.texto, /^\[Imagem 1\] \[Imagem \d\] $/);
  assert.equal(t.colados.size, 2);
  assert.match(t.blocos.at(-1).texto, /ruim\.png não é uma imagem/);
  // Três arquivos copiados no Explorer: o terminal cola só o primeiro caminho.
  const e = monta(async () => ({ arquivos: [um, dois], texto: '' }));
  e.digita(colado(um)); await e.pronto();
  assert.equal(e.editor.texto, '[Imagem 1] [Imagem 2] ');
  // Terminal que não marca a colagem.
  const s = monta();
  s.digita(dois); await s.pronto();
  assert.equal(s.editor.texto, '[Imagem 1] ');
  // Num !comando, quem cola um caminho quer o caminho.
  const c = monta();
  c.digita('!type '); c.digita(colado(dois));
  assert.equal(c.editor.texto, `!type ${dois}`);
});

test('nada copiado, texto no Alt+V, planilha, documento e falha: sempre diz o que houve e limpa a etiqueta', async () => {
  const casos = [
    [VAZIA, { arquivos: [], texto: '' }, 'a', /Não há imagem copiada/],
    ['\x1bv', { arquivos: [], texto: 'oi' }, 'a', /é texto, não imagem/],
    ['\x16', { arquivos: [dois], texto: 'x\ty' }, 'ax\ty', null], // Ctrl+V que chega como tecla: vale o texto
    ['\x1bv', { arquivos: [dois], texto: 'x\ty' }, 'a [Imagem 1] ', null], // Alt+V: vale a imagem
    ['\x1bv', { arquivos: ['C:\\x\\nota.pdf'], texto: '' }, 'a"C:\\x\\nota.pdf"', null],
  ];
  for (const [tecla, copiado, fica, aviso] of casos) {
    const t = monta(async () => copiado);
    t.digita('a'); t.digita(tecla); await t.pronto();
    assert.equal(t.editor.texto.replace('a ', copiado.arquivos[0] === dois && fica.includes('[') ? 'a ' : 'a'), fica, JSON.stringify([tecla, copiado]));
    if (aviso) assert.match(t.blocos.at(-1).texto, aviso); else assert.equal(t.blocos.length, 0);
  }
  const t = monta(async () => { throw new Error('caiu'); });
  t.digita(VAZIA); await t.pronto();
  assert.deepEqual([t.editor.texto, t.blocos.at(-1).texto], ['', 'caiu']);
  // Modelo que não vê imagens: avisa já, e o caminho vai mesmo assim.
  const cego = monta(async () => ({ arquivos: [dois], texto: '' }));
  cego.modelo = { slug: 'a/cego', esforcos: [], imagens: false };
  cego.digita(VAZIA); await cego.pronto();
  assert.match(cego.blocos.at(-1).texto, /não vê imagens/);
});

test('texto comprido vira etiqueta e vai inteiro; em comando, entra no lugar', async () => {
  const log = Array.from({ length: 30 }, (_, i) => `linha ${i} $nome`).join('\n');
  const t = monta();
  t.digita(colado('curto\ncom duas')); assert.equal(t.editor.texto, 'curto\ncom duas');
  t.editor.define('');
  t.digita('veja '); t.digita(colado(log)); t.digita('e conserte\r'); await dorme(5);
  const [p] = t.recebidos;
  assert.equal(p[0].text, 'veja [Texto 1 · 30 linhas] e conserte');
  assert.equal(p[1].text, `Attachment [Texto 1 · 30 linhas]: ${log}`);
  assert.equal(pedidoDe(p), p[0].text);
  assert.equal(t.blocos[1].saida, log); // o conteúdo, só ao clicar
  assert.equal(t.expande('faça [Texto 1 · 30 linhas] já'), `faça ${log} já`);
  assert.equal(t.expande('[Imagem 9] à mão'), '[Imagem 9] à mão');
  assert.equal(t.comColados('[Imagem 9] à mão'), '[Imagem 9] à mão');
  // Pergunta aberta: o que se cola é a resposta, não uma etiqueta.
  t.menu = { itens: [], responde() {} };
  t.digita(colado(log)); assert.equal(t.editor.texto, log);
});

test('editor: a etiqueta é uma letra só para o cursor, apagar e palavra', () => {
  const e = new Editor();
  e.insere('a[Imagem 1]'); e.tecla('volta'); assert.equal(e.texto, 'a');
  e.insere(' [Imagem 12] fim'); e.tecla('ctrl+w'); assert.equal(e.texto, 'a [Imagem 12] ');
  e.tecla('ctrl+w'); assert.equal(e.texto, 'a ');
  e.insere('[Texto 3 · 40 linhas]'); e.tecla('esquerda'); assert.deepEqual([e.antes, e.depois], ['a ', '[Texto 3 · 40 linhas]']);
  e.tecla('direita'); assert.equal(e.depois, '');
  e.tecla('ctrl+esquerda'); assert.equal(e.antes, 'a ');
  e.tecla('apaga'); assert.equal(e.texto, 'a ');
  e.define('[Imagem 1'); e.tecla('volta'); assert.equal(e.texto, '[Imagem '); // escrito pela metade é texto
  e.define('x [Imagem 1] y'); e.troca('[Imagem 1]', ''); assert.equal(e.texto, 'x y');
});

test('conversa retomada: a etiqueta antiga continua valendo e a contagem segue', () => {
  const t = monta();
  const imagem = { type: 'input_image', image_url: 'data:image/png;base64,AA' };
  t.poePedido([{ type: 'input_text', text: 'compare [Imagem 3] e [Texto 4 · 9 linhas]' }, { type: 'input_text', text: 'Attachment [Imagem 3]: 40x20 pixels, saved at C:\\sumiu\\x.png' }, imagem, { type: 'input_text', text: 'Attachment [Texto 4 · 9 linhas]: a\nb' }]);
  assert.equal(t.nColados, 4);
  assert.deepEqual(t.comColados('de novo a [Imagem 3]').at(-1), imagem); // o arquivo pode ter sumido; a conversa guardou
  assert.match(t.comColados('e [Texto 4 · 9 linhas]').at(-1).text, /a\nb$/);
  assert.deepEqual(t.blocos.map((b) => b.texto), ['compare [Imagem 3] e [Texto 4 · 9 linhas]', 'Imagem 3 · 40×20', 'Texto 4']);
});

test('preparo: grande é reduzida e diz o tamanho original; o formato vem dos bytes, não do nome', async () => {
  assert.equal((await prepara(dois)).envia, dois);
  const nome = arq('na-verdade-png.jpg');
  assert.match(parte(await prepara(nome)).image_url, /^data:image\/png/);
  for (const [n, d] of [['vazia.png', Buffer.alloc(0)], ['texto.png', Buffer.from('a'.repeat(99))]]) await assert.rejects(prepara(arq(n, d)), /não é uma imagem/);
  if (process.platform !== 'win32') return;
  const g = await prepara(arq('grande.png', png(4096, 1024)));
  assert.match(g.nota, /^4096x1024 pixels, shown to you at 2048x512, saved at .*grande\.png$/);
  assert.deepEqual([fs.readFileSync(g.envia).readUInt32BE(16), fs.readFileSync(g.envia).readUInt32BE(20)], [2048, 512]);
  const cortada = await prepara(arq('cortada.png', png(40, 20).subarray(0, 50)));
  assert.ok(fs.readFileSync(cortada.envia).includes('IEND'), 'a API recebe um arquivo inteiro');
  await assert.rejects(prepara(arq('lixo.png', Buffer.concat([png(4, 4).subarray(0, 8), Buffer.alloc(80, 7)]))), /pode estar corrompido/);
});

test('leitura por sistema: Windows, WSL, macOS e Linux, com os comandos falsos', async () => {
  const b64 = (t, d) => `${t}${Buffer.from(d).toString('base64')}\r\n`;
  const figura = png(3, 3);
  const le = (sistema, respostas, extra) => areaDeTransferencia({ sistema, remoto: false, roda: async (cmd, args) => {
    const r = respostas[`${cmd} ${args.includes('image/png') ? 'foto' : args.some((a) => /furl/.test(a)) ? 'arquivo' : ''}`.trim()];
    if (r === undefined) throw Object.assign(new Error('x'), { code: 'ENOENT' });
    if (r instanceof Error) throw r;
    return Buffer.from(typeof r === 'function' ? r(args) : r);
  }, ...extra });
  const igual = (r) => assert.ok(fs.readFileSync(r.arquivos[0]).equals(figura));
  const windows = async (saida) => areaDeTransferencia({ sistema: 'win32', remoto: false, roda: async () => Buffer.from(saida) });
  let r = await windows(b64('I', figura) + b64('T', 'olá\tç'));
  igual(r); assert.equal(r.texto, 'olá\tç');
  assert.deepEqual(await windows(b64('F', 'C:\\ação\\a.png') + b64('F', 'C:\\b.txt')), { arquivos: ['C:\\ação\\a.png', 'C:\\b.txt'], texto: '' });
  assert.deepEqual(await windows(''), { arquivos: [], texto: '' });
  r = await le('wsl', { 'powershell.exe': b64('F', 'C:\\a.png'), wslpath: ([, p]) => `/mnt/c/${p.slice(3)}\n` });
  assert.deepEqual(r.arquivos, ['/mnt/c/a.png']);
  igual(await le('darwin', { osascript: `«data PNGf${figura.toString('hex').toUpperCase()}»\n`, pbpaste: '' }));
  assert.deepEqual((await le('darwin', { osascript: new Error('sem'), 'osascript arquivo': '/u/a.png\n', pbpaste: '' })).arquivos, ['/u/a.png']);
  igual(await le('linux', { 'wl-paste foto': figura }));
  igual(await le('linux', { 'xclip foto': figura }));
  igual(await le('linux', { 'wl-paste foto': new Error('sem Wayland'), 'wl-paste': new Error('x'), 'xclip foto': figura }));
  assert.equal((await le('linux', { 'wl-paste foto': '', 'wl-paste': 'oi' })).texto, 'oi');
  await assert.rejects(le('linux', {}), /wl-clipboard/);
  await assert.rejects(areaDeTransferencia({ remoto: true }), /SSH/);
  await assert.rejects(areaDeTransferencia({ sistema: 'win32', remoto: false, roda: async () => { throw Object.assign(new Error(), { killed: true }); } }), /demorou/);
});
