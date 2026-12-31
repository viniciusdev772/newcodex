// Interface: teclado, quebra de linha, diff e desenho. Sem terminal: a tela é um objeto falso.
import assert from 'node:assert/strict';
import { test } from 'node:test';
import { stripVTControlCharacters } from 'node:util';
import { Sessao } from '../src/agente/agente.mjs';
import { limpa } from '../src/ferramentas/ferramentas.mjs';
import { rodape as escreveRodape } from '../src/ferramentas/programa.mjs';
import { parcial, rodape } from '../src/tela/blocos.mjs';
import { Decodificador, Editor } from '../src/tela/entrada.mjs';
import { Tela } from '../src/tela/tela.mjs';
import { COR, fatia, largura, larguraLinha, leDiff, markdown, pinta, quebra } from '../src/tela/texto.mjs';
import { Tui } from '../src/tela/tui.mjs';

globalThis.WebSocket = undefined; // abrir uma conversa já adianta a conexão, e teste não sai para a rede
const texto = (linhas) => linhas.map((l) => l.map(([t]) => t).join(''));
const dorme = (ms) => new Promise((r) => { setTimeout(r, ms); });

test('decodifica teclas, mouse e colagem, mesmo em pedaços', () => {
  const d = new Decodificador();
  assert.deepEqual(d.le('oi\r'), [{ texto: 'oi' }, { tecla: 'enter' }]);
  assert.deepEqual(d.le('\x1b[A\x1b[1;5F\x1b[5~\x1b\r\n\x05'), ['cima', 'ctrl+fim', 'pgcima', 'quebra', 'quebra', 'ctrl+e'].map((tecla) => ({ tecla })));
  assert.deepEqual(d.le('\x1b'), [{ tecla: 'esc' }]);
  assert.deepEqual(d.le('\x1b[<64;3;4M\x1b[<0;1;1M\x1b[<0;1;1m'), [{ roda: -1, x: 2, y: 3 }, { mouse: 'aperta', x: 0, y: 0 }, { mouse: 'solta', x: 0, y: 0 }]);
  assert.deepEqual(d.le('\x1b[13;2u\x1b[27;2;13~\x1b[13u\x1b[27u\x1b[99;5u\x1b[118;3u\x1b[1;2A'), ['quebra', 'quebra', 'enter', 'esc', 'ctrl+c', 'alt+v', 'shift+cima'].map((tecla) => ({ tecla })));
  assert.deepEqual(d.le('\x1b]11;rgb:ffff/ff'), []);
  assert.deepEqual(d.le('ff/ffff\x1b\\a'), [{ fundo: 'rgb:ffff/ffff/ffff' }, { texto: 'a' }]);
  assert.deepEqual(d.le('\x1b[<65;'), []);
  assert.deepEqual(d.le('3;4M'), [{ roda: 1, x: 2, y: 3 }]);
  assert.deepEqual(d.le('\x1b[200~a\r\nb\x1b[2'), []);
  assert.deepEqual(d.le('01~x'), [{ cola: 'a\nb' }, { texto: 'x' }]);
  assert.deepEqual(d.le('um\rdois'), [{ cola: 'um\ndois' }]); // terminal sem marcação de colagem
  assert.deepEqual(d.le('\x1b[200~\x1b[31mx\x03\x1b[201~'), [{ cola: '[31mx' }]);
});

test('editor: grafemas, palavras, linhas, histórico e cursor', () => {
  const e = new Editor();
  e.insere('olá 👩‍👩‍👧 fim');
  for (let i = 0; i < 5; i++) e.tecla('volta');
  assert.equal(e.texto, 'olá ');
  e.insere('mundo'); e.tecla('ctrl+esquerda'); e.insere('meu ');
  assert.equal(e.texto, 'olá meu mundo');
  e.tecla('fim'); e.tecla('quebra'); e.insere('abc'); e.tecla('cima');
  assert.equal(e.antes, 'olá');
  const { linhas, x, y, inicios } = e.desenho(5, 10);
  assert.deepEqual({ linhas, x, y, inicios }, { linhas: ['olá m', 'eu mu', 'ndo', 'abc'], x: 3, y: 0, inicios: [0, 5, 10, 14] });
  assert.equal(e.desenho(5, 2).linhas.length, 2);
  e.envia(); e.insere('segundo'); e.envia();
  e.tecla('cima'); assert.equal(e.texto, 'segundo');
  e.tecla('cima'); assert.equal(e.texto, 'olá meu mundo\nabc');
  assert.equal(e.tecla('f9'), false);
});

test('editor: Shift com as setas seleciona, Ctrl+A pega tudo, e digitar, colar ou apagar troca o selecionado', () => {
  const e = new Editor();
  const vai = (t, ...teclas) => { e.define(t); teclas.forEach((k) => e.tecla(k)); return e.selecionado; };
  assert.equal(vai('olá mundo', 'shift+esquerda', 'shift+esquerda'), 'do');
  assert.equal(vai('olá mundo', 'shift+esquerda', 'shift+esquerda', 'shift+direita'), 'o');
  assert.equal(vai('olá mundo', 'shift+esquerda', 'shift+direita'), '');
  assert.equal(vai('olá meu mundo', 'ctrl+shift+esquerda', 'ctrl+shift+esquerda'), 'meu mundo');
  assert.equal(vai('um\ndois', 'shift+inicio'), 'dois');
  assert.equal(vai('um\ndois', 'shift+cima'), '\ndois');
  assert.equal(vai('um\ndois', 'shift+cima', 'shift+cima'), 'um\ndois'); // na primeira linha vai ao começo, e não aos pedidos anteriores
  assert.equal(vai('veja [Imagem 1]', 'shift+esquerda'), '[Imagem 1]');
  assert.equal(vai('👩‍👩‍👧 a', 'ctrl+a'), '👩‍👩‍👧 a');
  assert.equal(vai('', 'ctrl+a'), '');
  vai('olá mundo', 'ctrl+shift+esquerda'); e.insere('gente'); assert.equal(e.texto, 'olá gente');
  vai('olá mundo', 'ctrl+shift+esquerda', 'volta'); assert.equal(e.texto, 'olá ');
  vai('um\ndois', 'ctrl+a', 'quebra'); assert.equal(e.texto, '\n');
  assert.equal(vai('abc', 'ctrl+a', 'esquerda'), ''); assert.deepEqual([e.antes, e.depois], ['', 'abc']);
  assert.equal(vai('abc', 'shift+inicio', 'direita'), ''); assert.equal(e.antes, 'abc');
  vai('abc', 'ctrl+a'); e.envia(); assert.equal(e.selecao, null);
});

test('mouse na caixa: o clique põe o cursor, arrastar seleciona, Ctrl+C copia e o seguinte volta a interromper', () => {
  const t = monta(60, 24);
  const copiados = [];
  t.copia = (x) => { copiados.push(x); };
  const longo = 'abcdefghij'.repeat(7); // passa de uma linha da tela
  t.editor.define(`primeira linha\n日本 veja a [Imagem 1] aqui\n${longo}`);
  const y = linhaDe(t, 'primeira linha');
  const arrasta = (x1, y1, x2, y2) => { t.evento({ mouse: 'aperta', x: x1, y: y1 }); t.evento({ mouse: 'arrasta', x: x2, y: y2 }); t.evento({ mouse: 'solta', x: x2, y: y2 }); t.ve(); return t.editor.selecionado; };
  assert.equal(arrasta(4, y, 12, y), 'primeira');
  assert.equal(arrasta(12, y, 4, y), 'primeira'); // de trás para a frente
  assert.equal(arrasta(4, y + 1, 8, y + 1), '日本'); // cada um ocupa duas colunas
  assert.equal(arrasta(13, y, 8, y + 1), 'linha\n日本'.slice(0)); // atravessa linhas
  assert.equal(arrasta(18, y + 1, 26, y + 1), '[Imagem 1]'); // a etiqueta vai inteira
  assert.equal(arrasta(4, y + 2, 9, y + 3), `${longo.slice(0, 54)}${longo.slice(54, 59)}`); // quebra só da tela não entra
  assert.equal(copiados.length, 0); // soltar o mouse não mexe no que você tinha copiado
  arrasta(0, y, 500, y + 40); assert.equal(t.editor.selecionado, t.editor.texto);
  t.controle = new AbortController();
  t.evento({ tecla: 'ctrl+c' });
  assert.deepEqual([copiados, t.controle.signal.aborted, t.editor.selecao], [[t.editor.texto], false, null]);
  t.evento({ tecla: 'ctrl+c' });
  assert.ok(t.controle.signal.aborted);
  t.controle = null;
  arrasta(4, y, 13, y); t.evento({ tecla: 'ctrl+x' });
  assert.deepEqual([copiados.at(-1), t.editor.texto.split('\n')[0]], ['primeira ', 'linha']);
  arrasta(4, y, 9, y); t.evento({ cola: 'outra' });
  assert.equal(t.editor.texto.split('\n')[0], 'outra');
  clica(t, 6, y); t.evento({ texto: '-' });
  assert.equal(t.editor.texto.split('\n')[0], 'ou-tra');
  // Com a caixa vazia, e na conversa, o mouse segue como antes.
  t.editor.define(''); t.poe('texto', 'resposta para copiar'); const c = linhaDe(t, 'resposta para copiar');
  t.evento({ mouse: 'aperta', x: 0, y: c }); t.evento({ mouse: 'arrasta', x: 59, y: c }); t.evento({ mouse: 'solta', x: 59, y: c });
  assert.equal(copiados.at(-1), 'resposta para copiar');
});

test('larguras e quebras nunca passam do limite', () => {
  assert.deepEqual(['a', 'ção', '日本', '🚀', 'e\u0301'].map(largura), [1, 3, 4, 2, 1]);
  const t = 'palavra 日本語 🚀 umaPalavraMuitoCompridaMesmoAssim fim';
  for (let w = 4; w < 30; w++) {
    for (const l of quebra([[t, '']], w, 2)) assert.ok(larguraLinha(l) <= w);
    for (const l of fatia(t, w)) assert.ok(largura(l) <= w);
    assert.equal(largura(stripVTControlCharacters(pinta([[t, '1'], ['mais', '']], w, '48;5;1'))), w);
  }
  assert.deepEqual(texto(markdown('# T\n- um dois tres\n```\nx = 1\n```\n**a** `b`', 8)), ['T', '• um ', '  dois ', '  tres', '│ x = 1', 'a b']);
});

test('diff vira linhas numeradas', () => {
  const l = leDiff('diff --git a/x b/x\n--- a/x\n+++ b/x\n@@ -3,3 +3,3 @@ função\n a\n--- b\n+++ c\n d\n\\ No newline at end of file\n');
  assert.deepEqual(l.map((x) => [x.tipo, x.velho, x.novo, x.texto]), [['@', undefined, undefined, 'função'], [' ', 3, 3, 'a'], ['-', 4, undefined, '-- b'], ['+', undefined, 4, '++ c'], [' ', 5, 5, 'd'], ['i', undefined, undefined, 'sem quebra de linha no fim do arquivo']]);
});

/** Terminal falso: guarda o último quadro como texto puro e confere o tamanho de cada linha. */
function monta(columns = 120, rows = 30) {
  const tui = new Tui({ lista: [{ slug: 'm1', esforcos: ['low'], contexto: 1000 }, { slug: 'm2', esforcos: [] }], modelo: { slug: 'm1', esforcos: ['low'], contexto: 1000 }, auto: false, salva() {} });
  const saida = { columns, rows, write() { return true; } };
  tui.tela = new Tela(saida);
  tui.sessao = { id: 's', turnos: [], edicoes: async () => tui.edicoes, diff: async (p) => `@@ -1,1 +1,2 @@\n-velho ${p}\n+novo\n+outra\n`, historico: [] };
  const desenha = tui.tela.desenha.bind(tui.tela);
  tui.tela.desenha = (l, c) => {
    tui.quadro = l.map(stripVTControlCharacters);
    tui.cursor = c;
    assert.equal(l.length, rows);
    tui.quadro.forEach((x, i) => assert.equal(largura(x), columns, `linha ${i}: ${x}`));
    desenha(l, c);
  };
  tui.ve = () => { tui.desenha(); return tui.quadro.join('\n'); };
  return tui;
}
const chamada = (name, call_id = '1') => ({ name, call_id });
const clica = (t, x, y) => { t.evento({ mouse: 'aperta', x, y }); t.evento({ mouse: 'solta', x, y }); };
const linhaDe = (t, texto) => { t.ve(); const y = t.quadro.findIndex((l) => l.includes(texto)); assert.ok(y >= 0, `não achei "${texto}"\n${t.quadro.join('\n')}`); return y; };

test('todo quadro ocupa a tela exata em qualquer tamanho e estado', () => {
  for (const [c, r] of [[120, 30], [100, 12], [80, 24], [45, 10], [24, 8], [200, 60]]) {
    const t = monta(c, r);
    t.ve();
    t.poe('usuario', 'pedido com 日本語 e emoji 🚀 '.repeat(8));
    t.ui.raciocinio('pensando\nmuito\nmesmo\nainda');
    t.ui.texto('resposta **forte** com `código`\n- item\tcom tab');
    t.ui.ferramenta(`editar a.js\n- ${'velho '.repeat(40)}\n+ novo`, true, chamada('edit_file'));
    t.edicoes = [{ path: 'src/um/caminho/bem/comprido/mesmo/arquivo.mjs', tipo: 'M', mais: 12, menos: 3 }, { path: 'img.png', tipo: 'A', mais: null, menos: null }];
    t.plano = [{ step: 'passo com um texto que precisa quebrar em mais linhas', status: 'in_progress' }, { step: 'b', status: 'completed' }];
    Object.assign(t.sessao, { contexto: 500, gasto: { entrada: 400, cache: 100 } });
    t.colados.set('[Imagem 1]', {}); t.arquivos = ['src/a.mjs', 'x/日本.txt']; t.rapido = true;
    t.controle = new AbortController(); t.inicio = Date.now();
    t.ve();
    t.controle = null;
    t.editor.insere('/'); t.ve(); t.editor.define('veja @'); t.ve(); t.editor.define('x\n'.repeat(20)); t.ve(); t.editor.define('compare a [Imagem 1] com 日本 e [Imagem 2] '.repeat(3)); t.ve();
    t.tudoAberto = true; t.ve();
    t.visor = { path: 'img.png', topo: 0, linhas: leDiff('@@ -1 +1 @@\n-a\n+b') }; t.ve();
    t.visor = null; Object.assign(t, { objetivo: { ms: 36e5 }, planejando: true, bypass: true }); t.ve(); // os modos todos não cabem na borda de uma janela estreita: o programa caía
  }
});

test('lista comprida de modelos: digitar filtra, apagar volta, e nada encontrado não quebra', async () => {
  const t = monta(110, 30);
  t.lista = [...t.lista, ...Array.from({ length: 400 }, (_, i) => ({ slug: `autor${i % 7}/modelo-${i}`, esforcos: [], contexto: 1e6, preco: 'US$ 1 / 2 por milhão' }))];
  await t.comando('/model');
  for (const c of 'autor3 -45') t.evento({ texto: c });
  assert.match(t.ve(), /Modelo: autor3 -45/);
  assert.match(t.quadro.join('\n'), /autor3\/modelo-45 .*US\$ 1 \/ 2 por milhão · contexto de 1,0 mi/);
  t.evento({ texto: 'zzz' });
  assert.match(t.ve(), /nada com esse nome/);
  t.evento({ tecla: 'enter' }); t.evento({ tecla: 'baixo' });
  assert.equal(t.modelo.slug, 'm1');
  for (let i = 0; i < 3; i++) t.evento({ tecla: 'volta' });
  t.evento({ tecla: 'volta' }); t.evento({ tecla: 'volta' }); t.evento({ tecla: 'volta' }); t.evento({ texto: 'modelo-45' });
  t.evento({ tecla: 'enter' }); await dorme(1);
  assert.equal(t.modelo.slug, 'autor3/modelo-45');
  assert.match(t.ve(), /OpenRouter US\$ 0,00/);
  await t.comando('/model m2');
  assert.equal(t.modelo.slug, 'm2');
  await t.comando('/model nenhum-assim');
  assert.match(t.ve(), /Modelo desconhecido: nenhum-assim/);
});

test('/window: você escolhe a janela e o modo; Esc desiste e fecha o ajudante; de novo, desliga', { skip: process.platform !== 'win32' }, async () => {
  const t = monta(120, 30);
  const s = t.sessao = Object.assign(new Sessao(), { edicoes: async () => [] });
  let fechou = 0;
  const abre = () => ({ janelas: async () => [{ h: 1, titulo: 'Meu\x1b[31m jogo', exe: 'jogo' }, { h: 2, titulo: 'Outra', exe: 'x' }], escolhe: async (j) => { t.escolhida = j.h; }, fecha() { fechou++; }, volta() {}, diz(d) { t.barra = d; } });
  const menu = t.menuTela.bind(t);
  t.menuTela = (escolhe) => menu(escolhe, abre);
  await t.comando('/window');
  assert.match(t.ve(), /Que janela o agente pode ver e usar\?[\s\S]*Meu.*jogo[\s\S]*Outra/);
  t.evento({ tecla: 'enter' }); await dorme(1);
  assert.match(t.ve(), /Agir em "Meu.*[\s\S]*Perguntar antes de cada objetivo/);
  t.evento({ tecla: 'esc' });
  assert.deepEqual([fechou, s.tela, t.menu], [1, undefined, null]);
  for (const [tecla, livre] of [['1', false], ['2', true]]) {
    await t.comando('/window'); t.evento({ texto: '1' }); await dorme(1); t.evento({ texto: tecla }); await dorme(1);
    assert.match(t.ve(), /vendo uma janela/);
    assert.deepEqual([t.escolhida, s.liberadas.has('screen'), s.liberadas.has('use_window')], [1, livre, livre]);
    const { envia } = t; let pedido; t.envia = (x) => { pedido = x; }; s.tela.aoRecado('pule'); t.envia = envia;
    assert.deepEqual([pedido, s.tela.daBarra, t.barra], ['pule', true, 'Você: pule']);
    t.controle = new AbortController(); s.tela.aoEsc(); assert.ok(t.controle.signal.aborted); t.controle = null;
    await t.comando('/window');
    assert.deepEqual([s.tela, s.liberadas.has('screen')], [undefined, false]);
    assert.doesNotMatch(t.ve(), /vendo uma janela/);
  }
  assert.equal(fechou, 3);
});

test('decisão no shell: marca de quem aprovou no resumo, notas só ao abrir, e motivo na pergunta', async () => {
  const t = monta(110, 30);
  t.controle = new AbortController(); t.inicio = Date.now();
  const d = { nome: 'jev', aprova: true, frase: 'jev: dá para desfazer 95% · faz parte do pedido 93%' };
  t.ui.ferramenta('$ npm test', false, chamada('shell')); t.ui.decidiu(chamada('shell'), d); t.ui.resultado('shell', 'ok\n[exit code 0]', chamada('shell'));
  assert.match(t.ve(), /npm test +jev aprovou/);
  assert.doesNotMatch(t.quadro.join('\n'), /desfazer 95%/);
  clica(t, 5, linhaDe(t, 'npm test'));
  assert.match(t.ve(), /desfazer 95%/);
  t.ui.ferramenta('$ npx wrangler deploy', true, chamada('shell', '2')); t.ui.decidiu(chamada('shell', '2'), { ...d, aprova: false, barra: true });
  t.ui.aprova(t.controle.signal, false, chamada('shell', '2')).catch(() => {});
  assert.match(t.ve(), /O jev acha que isto não tem volta e foge do pedido\. Permitir\?/);
  t.controle.abort();
});

test('rolagem: fica parada enquanto chega texto e volta a acompanhar no fim', () => {
  const t = monta(80, 20);
  for (let i = 0; i < 40; i++) t.poe('texto', `linha ${i}`);
  assert.match(t.ve(), /linha 39/);
  t.evento({ roda: -1 }); t.evento({ roda: -1 });
  const antes = t.ve().split('\n').slice(1, 10).map((l) => l.slice(0, 40)).join();
  assert.doesNotMatch(t.quadro.join(), /linha 39/);
  t.poe('texto', 'nova');
  assert.equal(t.ve().split('\n').slice(1, 10).map((l) => l.slice(0, 40)).join(), antes);
  assert.match(t.quadro.join(), /há mais abaixo/);
  t.evento({ tecla: 'ctrl+inicio' }); assert.match(t.ve(), /linha 0 /);
  t.evento({ tecla: 'ctrl+fim' }); assert.match(t.ve(), /nova/);
  assert.equal(t.topo, null);
});

test('aprovação: mostra o comando inteiro, protege o rascunho e ignora Enter apressado', async () => {
  const t = monta(60, 30);
  t.controle = new AbortController(); t.inicio = Date.now();
  const comando = `$ echo ${'abcdefghij'.repeat(20)}FIM`;
  t.editor.insere('rascunho');
  t.ui.ferramenta(comando, true, chamada('shell'));
  let r;
  t.ui.aprova(t.controle.signal, false, chamada('shell')).then((x) => { r = x; });
  assert.match(t.ve().replace(/[\s│┃]/g, ''), new RegExp(comando.replace(/\s/g, '').replace('$', '\\$')));
  t.evento({ tecla: 'enter' }); await dorme(1);
  assert.equal(r, undefined);
  t.menu.desde = 0;
  t.evento({ texto: 'use npm' }); t.evento({ tecla: 'enter' }); await dorme(1);
  assert.equal(r, 'use npm');
  assert.equal(t.editor.texto, 'rascunho');
  assert.equal(t.blocos.at(-1).estado, 'negado');

  t.editor.define('');
  for (const [perigo, teclas, espera] of [[false, [{ tecla: 'enter' }], 'sim'], [false, [{ texto: '2' }], 'sempre'], [true, [{ tecla: 'enter' }], ''], [true, [{ tecla: 'cima' }, { tecla: 'enter' }], 'sim'], [true, [{ texto: '2' }], '']]) {
    const p = t.ui.aprova(t.controle.signal, perigo, chamada('shell'));
    t.menu.desde = 1;
    teclas.forEach((e) => t.evento(e));
    assert.equal(await p, espera);
  }
  const p = t.ui.aprova(t.controle.signal, false, chamada('shell'));
  t.menu.desde = 1;
  t.evento({ tecla: 'esc' });
  await assert.rejects(p);
  assert.equal(t.menu, null);
});

test('aprovação: ensaiar é a última opção, e não muda os números das outras; pacote suspeito tem a sua pergunta', async () => {
  const t = monta(80, 30);
  t.controle = new AbortController(); t.inicio = Date.now();
  for (const [perigo, tecla, espera] of [[false, '4', 'ensaia'], [false, '3', ''], [true, '3', 'ensaia'], [true, '2', '']]) {
    t.ui.ferramenta('$ rm -rf x', true, chamada('shell'));
    t.ui.situa(chamada('shell'), { pacote: !perigo, ensaio: true });
    const p = t.ui.aprova(t.controle.signal, perigo, chamada('shell'));
    assert.match(t.ve(), perigo ? /Ação destrutiva/ : /Pacote novo, quase sem uso/);
    assert.match(t.ve(), /Ensaiar antes/);
    t.menu.desde = 1;
    t.evento({ texto: tecla });
    assert.equal(await p, espera);
  }
});

test('edições: painel, clique, diff e troca de arquivo', async () => {
  const t = monta();
  t.painel = true;
  t.poe('usuario', 'x');
  t.edicoes = [{ path: 'src/a.mjs', tipo: 'M', mais: 2, menos: 1 }, { path: 'b.txt', tipo: 'A', mais: 5, menos: 0 }];
  assert.match(t.ve(), /Edições[\s\S]*~ src\/a\.mjs +\+2 −1[\s\S]*\+ b\.txt +\+5 −0/);
  const y = t.quadro.findIndex((l) => l.includes('b.txt'));
  clica(t, 90, y); await dorme(5);
  assert.match(t.ve(), /−? ?velho b\.txt[\s\S]*\+ novo/);
  t.evento({ tecla: 'direita' }); await dorme(5);
  assert.match(t.ve(), /velho src\/a\.mjs/);
  t.evento({ tecla: 'esc' });
  assert.match(t.ve(), /Peça uma mudança/);
});

test('patch legível, comando que falhou em vermelho e diff de arquivo CRLF limpo', () => {
  const t = monta();
  t.ui.ferramenta('editar a, b\n*** Begin Patch\n*** Update File: a\n@@\n x\n-1\n+2\n@@ func\n-3\n*** Add File: b\n+n\n*** End Patch', false, chamada('apply_patch'));
  t.ui.resultado('apply_patch', 'Applied', chamada('apply_patch'));
  t.ui.ferramenta('$ npm test', false, chamada('shell', '2'));
  t.ui.resultado('shell', 'ok 1\nError: porta em uso\nfim\n\n[exit code 1]', chamada('shell', '2'));
  let q = t.ve();
  assert.match(q, /✓ Editou a, b +\+2 −2 +▸/);
  assert.doesNotMatch(q, /altera a|\*\*\*|@@|exit code|ok 1/); // fechado: só o resumo, e o motivo do erro
  assert.match(q, /✗ \$ npm test +código 1 · [\d,]+s · 3 linhas[^\n]*\n +Error: porta em uso/);
  clica(t, 5, linhaDe(t, 'Editou a, b'));
  q = t.ve();
  assert.match(q, /▸ altera a[\s\S]*⋯ func[\s\S]*▸ cria b/);
  assert.doesNotMatch(q, /\*\*\*|@@/);
  assert.deepEqual(leDiff('@@ -1 +1 @@\r\n-a\r\n+b\r\n').map((l) => l.texto), ['', 'a', 'b']);
});

test('@ completa arquivo pelo nome, recado e imagem entram no pedido', async () => {
  const t = monta();
  t.listaArquivos = () => {};
  t.arquivos = ['docs/tela-antiga.md', 'src/tela.mjs', 'src/outro.mjs'];
  t.evento({ texto: 'veja @tel' });
  assert.match(t.ve(), /▸ src\/tela\.mjs[\s\S]*docs\/tela-antiga\.md/);
  t.evento({ tecla: 'enter' });
  assert.equal(t.editor.texto, 'veja src/tela.mjs ');
  let recebido, recados;
  t.sessao.turno = async (pedido, o) => {
    recebido = pedido;
    t.evento({ texto: 'use tabs' }); t.evento({ tecla: 'enter' });
    recados = o.recados();
  };
  t.colados.set('[Imagem 1]', { arquivo: 'x.png', nota: 'saved at x.png', imagem: { type: 'input_image', image_url: 'data:x' } });
  t.editor.insere('[Imagem 1]');
  t.evento({ tecla: 'enter' });
  await dorme(5);
  assert.deepEqual(recebido.map((p) => p.type), ['input_text', 'input_text', 'input_image']);
  assert.deepEqual(recados, ['use tabs']);
  assert.equal(t.fila.length, 0);
  assert.match(t.ve(), /veja src\/tela\.mjs[\s\S]*use tabs/);
});

test('/context e /fast valem na próxima chamada e ficam salvos', async () => {
  const t = monta();
  const salvos = [];
  t.salva = (c) => salvos.push(c);
  t.modelo = { slug: 'm1', esforcos: [], contexto: 872_000, rapido: true };
  t.controle = { signal: null };
  await t.comando('/context 272');
  await t.comando('/fast');
  assert.deepEqual([t.opcoes().limite, t.opcoes().rapido], [272_000, true]);
  await t.comando('/context max');
  assert.equal(t.opcoes().limite, undefined);
  await t.comando('/context 900');
  assert.equal(t.blocos.at(-1).tipo, 'erro');
  assert.equal(salvos.length, 3);
});

test('escrita ao vivo: mostra arquivo e linhas chegando; o conteúdo só aparece ao clicar', () => {
  const t = monta();
  t.controle = new AbortController(); t.inicio = Date.now();
  t.ui.rascunha({ id: 'fc1', call_id: '1', type: 'function_call', name: 'write_file' });
  assert.match(t.ve(), /Escrevendo …/);
  t.ui.rascunho('fc1', '{"path":"site/index.html","content":"<html>\\n<bo');
  t.ui.rascunho('fc1', 'dy>\\nOl\\u00');
  assert.match(t.ve(), /Escrevendo site\/index\.html +3 linhas +▸[\s\S]*Escrevendo site\/index\.html · 3 linhas/);
  assert.doesNotMatch(t.quadro.join(), /<body>/);
  clica(t, 5, linhaDe(t, 'Escrevendo site'));
  assert.match(t.ve(), /2 │ <body>\s[\s\S]*3 │ Ol/);
  clica(t, 5, linhaDe(t, 'Escrevendo site'));
  t.ui.rascunho('fc1', 'e1\\n"}');
  const args = { path: 'site/index.html', content: '<html>\n<body>\nOlá\n' };
  t.ui.ferramenta(`escrever ${args.path}\n+ <html>\n+ <body>\n+ Olá`, false, chamada('write_file'), args);
  t.ui.resultado('write_file', 'site/index.html created.', chamada('write_file'));
  assert.equal(t.blocos.length, 1);
  assert.match(t.ve(), /✓ Criou site\/index\.html +\+3 −0 +▸/);
  assert.doesNotMatch(t.quadro.join(), /<body>/);
  clica(t, 5, linhaDe(t, 'Criou site'));
  assert.match(t.ve(), /Arquivo novo · 3 linhas · 18 bytes[\s\S]*1 │ <html>[\s\S]*3 │ Olá/);
  t.ui.rascunha({ id: 'fc2', call_id: '2', name: 'shell' });
  t.ui.descarta(); // a conexão caiu no meio
  assert.equal(t.blocos.length, 1);
});

const PROGRAMA = 'const r = await tools.read_file({ path: "a.js" });\n// conta\nprint(r.length);';

test('programa: uma linha com o progresso e, no fim, chamadas e falhas; código e saída só ao clicar', () => {
  const t = monta();
  let fotos = 0;
  t.atualizaEdicoes = () => { fotos++; };
  t.controle = new AbortController(); t.inicio = Date.now();
  t.ui.ferramenta(`programa\n${PROGRAMA}`, false, chamada('run_program'), { code: PROGRAMA });
  assert.match(t.ve(), /Rodando um programa +▸/);
  t.ui.andamento(chamada('run_program'), '12 chamadas · mcp unity.rename\nsegunda linha');
  assert.match(t.ve(), /Rodando um programa +12 chamadas · mcp unity\.rename segunda … +▸/);
  // Uma chamada de dentro que edita tem o bloco dela, e não toma o lugar do programa.
  t.ui.ferramenta('editar a.js\n- a\n+ b', false, chamada('edit_file', '2'));
  t.ui.resultado('edit_file', 'ok', chamada('edit_file', '2'));
  t.ui.resultado('run_program', '[calls: 999 falsa.x]\n7\na.js created.\n[calls: 151 mcp_unity.rename, 2 read_file; 1 failed]\n[files changed: a.js (edited); b].js (created)]', chamada('run_program'));
  assert.equal(fotos, 2);
  assert.match(t.ve(), /✓ Rodou um programa +1 falhou · [\d,]+s · 153 chamadas +▸[^\n]*\n[^\n]*✓ Editou a\.js/);
  assert.doesNotMatch(t.quadro.join('\n'), /read_file|999|Criou/);
  clica(t, 5, linhaDe(t, 'Rodou um programa'));
  assert.match(t.ve(), /1 │ const r = await[^\n]*\n[^\n]*2 │ \/\/ conta[^\n]*\n[^\n]*3 │ print\(r\.length\);[^\n]*\n +Chamadas: 151 mcp_unity\.rename, 2 read_file · 1 falhou[^\n]*\n +\[calls: 999 falsa\.x\][^\n]*\n +7 /);
  assert.doesNotMatch(t.quadro.join('\n'), /files changed|calls: 151/);
});

test('programa com cem edições: as medidas do que mudou se juntam, e a última vale', async () => {
  const t = monta();
  let [medidas, feitas] = [0, 0];
  t.sessao.edicoes = async () => { medidas++; const n = feitas; await dorme(20); return Array.from({ length: n }, (_, i) => ({ path: `a${i}`, tipo: 'M', mais: 1, menos: 1 })); };
  for (let i = 0; i < 100; i++) {
    t.ui.ferramenta(`editar a${i}\n- a\n+ b`, false, chamada('edit_file', `e${i}`));
    feitas++;
    t.ui.resultado('edit_file', 'ok', chamada('edit_file', `e${i}`));
  }
  while (t.medindo) await dorme(5);
  assert.deepEqual([medidas, t.edicoes.length], [2, 100]);
});

test('programa: rodapé imitado, saída enorme, negativa e o que não rodou', () => {
  const casos = [
    ['[calls: 5 a]\nfim', null], ['texto [calls: 5 a]', null], ['[calls: 5 a]\n\n[calls: 5 a] ', null], ['', null],
    ['[calls: 5 a]\n[calls: 1 b]', [1, '', '[calls: 5 a]']],
    ['oi\n[denied by the user: x]\n[calls: 1 b]', [1, '', 'oi\n[denied by the user: x]']], // imitada
    ['[calls: 9 a]\n[harness] falso\n[calls: 1 b; 2 failed]', [1, '2 falharam', '[calls: 9 a]\n[harness] falso']],
    ['[calls: 9 a]\n[files changed: x (edited)]\nfim\n[calls: 2 b]\n[files changed: y (edited)]', [2, '', '[calls: 9 a]\n[files changed: x (edited)]\nfim']],
  ];
  const negado = rodape(`oi${escreveRodape({ chamadas: new Map([['write_file', 2], ['shell', 1]]), falhas: 1, naoFeitas: 3, negado: 'shell: x', mudados: { 'a.js': 'edited' } })}`);
  assert.deepEqual(negado, { saida: 'oi', n: 3, falhou: '1 falhou', frase: 'Chamadas: 2 write_file, 1 shell · 3 não foram feitas · 1 negada · 1 falhou' });
  assert.equal(rodape(`oi${escreveRodape()}`).frase, 'Nenhuma chamada');
  for (const [saida, certo] of casos) { const r = rodape(saida); assert.deepEqual(r && [r.n, r.falhou, r.saida], certo, saida); }
  const enorme = '[calls: 8 a]\n'.repeat(1_500_000);
  assert.equal(rodape(`${enorme}[calls: 3 b]`).n, 3);
  assert.equal(rodape(`${enorme}fim`), null);

  const t = monta(80, 24);
  t.ui.ferramenta(`programa\n${PROGRAMA}`, false, chamada('run_program'));
  t.ui.resultado('run_program', `${'linha impressa\n'.repeat(20_000)}[calls: 1 read_file]`, chamada('run_program'));
  assert.match(t.ve(), /✓ Rodou um programa +[\d,]+s · 1 chamada +▸/);
  clica(t, 5, linhaDe(t, 'Rodou um programa'));
  assert.match(t.ve(), /3 │ print[\s\S]*linha impressa/);
});

test('programa com erro: ✗, o motivo numa linha, e o código continua a um clique', () => {
  const t = monta();
  t.ui.ferramenta(`programa\n${PROGRAMA}`, false, chamada('run_program'));
  t.ui.resultado('erro', 'Error: r is not defined\nat line 3\n[calls: 1 read_file; 1 failed]', chamada('run_program'));
  assert.match(t.ve(), /✗ Programa com erro +1 falhou · [\d,]+s · 1 chamada +▸[^\n]*\n +r is not defined/);
  assert.doesNotMatch(t.quadro.join('\n'), /at line 3|print/);
  clica(t, 5, linhaDe(t, 'Programa com erro'));
  assert.match(t.ve(), /3 │ print[\s\S]*Error: r is not defined[^\n]*\n +at line 3/);
});

test('programa sendo escrito: cru ou como argumento, cortado em qualquer ponto, com caracteres de controle', () => {
  const codigo = `{ // bloco\n  const s = "\x1b[31m\\n é 🚀\u202e";\r\n\tprint(s);\n}`;
  const limpo = limpa(codigo).split('\n');
  for (const bruto of [JSON.stringify({ code: codigo }), `\n{ "code" : ${JSON.stringify(codigo)} }`, codigo.replace('\r', '')]) {
    for (let i = 0; i <= bruto.length; i++) {
      const { conteudo } = parcial('run_program', bruto.slice(0, i));
      assert.doesNotMatch(conteudo, /^\s*\{\s*"code"/, 'o JSON não pode aparecer como se fosse código');
      if (bruto.includes('"code"')) assert.doesNotMatch(conteudo, /[\x00-\x08\x0b-\x1f\u202e]/);
    }
    const t = monta(60, 24);
    t.controle = new AbortController(); t.inicio = Date.now();
    t.ui.rascunha({ id: 'p1', call_id: '1', type: 'custom_tool_call', name: 'run_program' });
    assert.match(t.ve(), /Escrevendo um programa/);
    clica(t, 5, linhaDe(t, 'Escrevendo um programa'));
    for (const c of bruto.match(/[\s\S]{1,3}/g)) { t.ui.rascunho('p1', c); t.ve(); }
    assert.match(t.ve(), /Escrevendo um programa +4 linhas +▾/);
    assert.match(t.quadro.join('\n'), /1 │ \{ \/\/ bloco[\s\S]*é 🚀[\s\S]*3 │ +print\(s\);[\s\S]*4 │ \}/);
    t.ui.ferramenta(`programa\n${codigo}`, false, chamada('run_program'));
    assert.equal(t.blocos.length, 1);
    assert.deepEqual(t.blocos[0].corpo, limpo);
    t.ve();
  }
});

test('programa em janela estreita: todo estado cabe, e o progresso não esconde o título', () => {
  for (const [c, r] of [[60, 12], [45, 12], [24, 8]]) {
    const t = monta(c, r);
    t.ui.ferramenta(`programa\n${PROGRAMA}`, false, chamada('run_program'));
    t.ui.andamento(chamada('run_program'), '1234 chamadas · mcp unity.renomeia_objeto_da_cena');
    assert.match(t.ve(), /Rodando.*…  1234.*…  ▸/);
    t.tudoAberto = true; t.ve();
    t.ui.resultado('run_program', 'fim\n[calls: 1234 mcp_unity.renomeia_objeto_da_cena; 12 failed]', chamada('run_program')); t.ve();
    t.tudoAberto = false; t.ve();
  }
});

test('conversa retomada mostra programa e patch, cada um com o seu texto', () => {
  const { abre } = Sessao;
  Sessao.abre = () => ({ registro: {}, fecha() {}, fotos: { tira: async () => {} }, edicoes: async () => [], historico: [
    { type: 'custom_tool_call', name: 'run_program', call_id: '1', input: PROGRAMA },
    { type: 'custom_tool_call_output', call_id: '1', output: '7\n[calls: 2 read_file]' },
    { type: 'custom_tool_call', name: 'apply_patch', call_id: '2', input: '*** Begin Patch\n*** Update File: a.js\n@@\n-1\n+2\n*** End Patch' },
    { type: 'custom_tool_call_output', call_id: '2', output: 'Applied' },
  ] });
  try {
    const t = monta();
    t.sessao = null;
    t.retoma('x');
    assert.match(t.ve(), /✓ Rodou um programa +2 chamadas +▸[\s\S]*✓ Editou a\.js +\+1 −1/);
    clica(t, 5, linhaDe(t, 'Rodou um programa'));
    assert.match(t.ve(), /1 │ const r[\s\S]*Chamadas: 2 read_file[^\n]*\n +7 /);
  } finally { Sessao.abre = abre; }
});

test('leituras seguidas viram uma linha que diz quais arquivos, e o clique separa', () => {
  const t = monta();
  for (const [i, a] of ['src/a.mjs', 'src/b.mjs', 'c.md'].entries()) {
    t.ui.raciocinio('pensamento escondido');
    t.ui.ferramenta(`ler ${a}`, false, chamada('read_file', `r${i}`));
    t.ui.resultado('read_file', 'x\ny', chamada('read_file', `r${i}`));
  }
  assert.match(t.ve(), /✓ Leu 3 arquivos +a\.mjs, b\.mjs, c\.md/);
  assert.doesNotMatch(t.quadro.join(), /pensamento escondido/);
  clica(t, 3, linhaDe(t, 'Leu 3 arquivos'));
  assert.match(t.ve(), /✓ Leu src\/a\.mjs +2 linhas[\s\S]*✓ Leu c\.md/);
  t.evento({ tecla: 'ctrl+o' });
  assert.match(t.ve(), /pensamento escondido/);
});

test('abrir um bloco não faz a tela pular; recolher pelo fim volta ao título', () => {
  const t = monta(100, 24);
  for (let i = 0; i < 30; i++) t.poe('texto', `antes ${i}`);
  t.novaAcao('$ longo', chamada('shell'));
  t.fecha(t.blocos.at(-1), Array.from({ length: 80 }, (_, i) => `s${i}`).join('\n'), 'ok');
  t.poe('texto', 'depois');
  const y = linhaDe(t, '$ longo');
  clica(t, 3, y);
  assert.equal(linhaDe(t, '$ longo'), y);
  for (let i = 0; i < 40 && !t.ve().includes('▴ recolher'); i++) t.evento({ roda: 1 });
  clica(t, 6, linhaDe(t, '▴ recolher'));
  assert.ok(linhaDe(t, '$ longo') > 0);
});

test('arrastar copia limpo: sem barra, sem recuo, e a linha quebrada na tela volta a ser uma', () => {
  const t = monta(40, 24);
  const copiados = [];
  t.copia = (x) => copiados.push(x);
  t.poe('usuario', 'um pedido comprido que precisa quebrar em várias linhas da tela');
  t.poe('texto', 'fim\n```\n  const x = 1;\n```');
  t.ve();
  const [a, b] = [linhaDe(t, 'um pedido'), linhaDe(t, 'const x')];
  t.evento({ mouse: 'aperta', x: 0, y: a });
  t.evento({ mouse: 'arrasta', x: 39, y: b });
  t.ve(); // com a seleção desenhada, o quadro continua do tamanho certo (monta confere)
  t.evento({ mouse: 'solta', x: 39, y: b });
  assert.deepEqual(copiados, ['um pedido comprido que precisa quebrar em várias linhas da tela\n\nfim\n  const x = 1;']);
  t.evento({ mouse: 'aperta', x: 3, y: a }); t.evento({ mouse: 'arrasta', x: 4, y: a }); t.evento({ mouse: 'solta', x: 4, y: a });
  assert.equal(copiados[1], 'um');
  assert.equal(t.selecao, null);
});

test('fila visível, e a seta para cima tira o recado para corrigir', () => {
  const t = monta();
  t.controle = new AbortController(); t.inicio = Date.now();
  t.envia('primeiro recado'); t.envia('segundo recado');
  assert.match(t.ve(), /na fila +primeiro recado[\s\S]*na fila +segundo recado +↑ para corrigir/);
  t.evento({ tecla: 'cima' });
  assert.equal(t.editor.texto, 'segundo recado');
  assert.equal(t.fila.length, 1);
});

test('o que você escreve durante /compact ou !comando sai da fila quando termina; se parar, volta para a caixa', async () => {
  const t = monta();
  t.listaArquivos = t.atualizaEdicoes = t.propoe = () => {};
  const pedidos = [];
  let solta;
  Object.assign(t.sessao, {
    historico: [{ role: 'user' }], prepara() {}, guarda() {},
    compacta: () => new Promise((ok, falha) => { solta = { ok: () => ok({ antes: 65_000, depois: 15_000, transcricao: 'x.md' }), falha }; }),
    turno: async (p, o) => { pedidos.push(p, ...o.recados()); },
  });
  const escreve = (texto) => { t.evento({ texto }); t.evento({ tecla: 'enter' }); };
  escreve('/compact'); await dorme(5);
  escreve('a lâmina não corta'); escreve('e use tabs');
  assert.deepEqual([pedidos, t.fila], [[], ['a lâmina não corta', 'e use tabs']]);
  solta.ok(); await dorme(5);
  assert.deepEqual([pedidos, t.fila], [['a lâmina não corta', 'e use tabs'], []]);
  assert.match(t.ve(), /Conversa compactada[\s\S]*a lâmina não corta/);

  escreve('/compact'); await dorme(5);
  escreve('ainda quero isto?');
  solta.falha(new Error('caiu')); await dorme(5);
  assert.deepEqual([pedidos.length, t.fila, t.editor.texto], [2, [], 'ainda quero isto?']);

  t.editor.define('');
  const rodou = t.roda('node -e "setTimeout(()=>{},300)"');
  escreve('depois do comando');
  assert.deepEqual(t.fila, ['depois do comando']);
  await rodou;
  assert.deepEqual([pedidos.at(-1), t.fila], ['depois do comando', []]);
});

test('tema segue o fundo do terminal; escolha manual vence', async () => {
  const t = monta();
  const escuro = COR.fraco;
  t.evento({ fundo: 'rgb:ffff/ffff/ffff' });
  assert.notEqual(COR.fraco, escuro);
  await t.comando('/theme escuro');
  assert.equal(COR.fraco, escuro);
  t.evento({ fundo: 'rgb:ff/ff/ff' });
  assert.equal(COR.fraco, escuro);
});

test('tabela alinhada, com célula comprida quebrando dentro da coluna', () => {
  const l = texto(markdown('| Nome | O que faz |\n|---|:---:|\n| a | `curto` |\n| arquivo.mjs | um texto bem mais comprido que a coluna |\nfim', 40));
  assert.equal(l[0].trimEnd(), 'Nome        │ O que faz');
  assert.match(l[1], /^─+┼─+$/);
  assert.equal(new Set(l.slice(0, -1).map(largura)).size, 1);
  assert.ok(l.slice(3, -1).length > 1);
  assert.equal(l.at(-1), 'fim');
});

test('resumo no fim do pedido: arquivos com contagem, e o clique abre o diff', async () => {
  const t = monta();
  t.edicoes = [{ path: 'a.js', tipo: 'M', mais: 1, menos: 1 }, { path: 'b.js', tipo: 'A', mais: 9, menos: 0 }];
  t.sessao.turnos = [{ antes: 'x', depois: 'y' }];
  t.sessao.fotos = { resumo: async () => t.edicoes };
  await t.poeResumo(83_000);
  assert.match(t.ve(), /● 2 arquivos mudaram em 1m23s +\+10 −1[\s\S]*~ a\.js +\+1 −1 +▸[\s\S]*\+ b\.js/);
  clica(t, 6, linhaDe(t, '+ b.js'));
  await dorme(5);
  assert.match(t.ve(), /velho b\.js/);
});

test('sugestão: aparece na caixa vazia, Tab aceita sem enviar, seta troca, e digitar o começo completa', async () => {
  const t = monta(90, 24);
  let responde;
  const pedidos = [];
  t.sessao.sugere = (modelo, { sinal }) => { pedidos.push([modelo.slug, sinal]); return new Promise((ok) => { responde = ok; }); };
  const propoe = async (...p) => { const q = t.propoe(); responde(p); await q; };
  await propoe('venda as toras na serraria', 'aumenta a carga');
  assert.equal(pedidos[0][0], 'm1');
  assert.match(t.ve(), /Tab aceita · ↓ outra 1\/2 ─╮\n│ › venda as toras na serraria/);
  t.evento({ tecla: 'enter' });
  assert.equal(t.blocos.length, 0); // Enter na caixa vazia não envia o que você não aceitou
  t.evento({ tecla: 'baixo' });
  assert.match(t.ve(), /outra 2\/2 ─╮\n│ › aumenta a carga/);
  t.evento({ tecla: 'tab' });
  assert.equal(t.editor.texto, 'aumenta a carga');
  assert.doesNotMatch(t.ve(), /Tab aceita/);
  t.editor.define('');
  t.evento({ texto: 'Ven' });
  assert.match(t.ve(), /Tab aceita ─╮\n│ › Venda as toras na serraria/); // a seta não apaga: vale qualquer uma da lista
  assert.equal(t.cursor.x, 7);
  t.evento({ texto: 'x' });
  assert.doesNotMatch(t.ve(), /Tab aceita/);
  t.evento({ tecla: 'tab' });
  assert.equal(t.editor.texto, 'Venx');
  t.editor.define('');
  t.evento({ texto: '/mod' }); t.evento({ tecla: 'tab' });
  assert.equal(t.editor.texto, '/model'); // a lista de comandos vem antes
  t.editor.define('');
  await propoe('pedido comprido '.repeat(9).trim());
  assert.match(t.ve(), /│ › pedido comprido .*… │/);
  t.evento({ tecla: 'esc' });
  assert.match(t.ve(), /Peça uma mudança/);

  const atrasada = t.propoe();
  await t.trabalha(async () => { responde(['velha']); });
  await atrasada;
  assert.ok(pedidos.at(-1)[1].aborted);
  assert.deepEqual(t.propostas, []); // chegou depois de você já ter pedido outra coisa
  await t.comando('/suggestions');
  const n = pedidos.length;
  await t.propoe();
  assert.equal(pedidos.length, n);
});

test('imagem: uma linha até clicar; aberta, reserva as linhas, recorta ao rolar e leva ao app', async () => {
  const t = monta(100, 24);
  t.imagens = 'sixel'; t.evento({ celula: { w: 10, h: 20 } });
  t.poe('usuario', 'gere um logo');
  t.ui.ferramenta('gerar logo.png\num logo azul', false, chamada('generate_image'), { path: 'logo.png', prompt: 'um logo azul' });
  t.ui.resultado('generate_image', [{ type: 'input_text', text: 'x' }], chamada('generate_image'));
  assert.match(t.ve(), /✓ Gerou logo\.png +[\d,]+s · imagem +▸/);
  assert.doesNotMatch(t.quadro.join(), /abrir no app|um logo azul/);
  assert.equal(t.figuras.length, 0);
  const b = t.blocos.at(-1);
  b.figura = { id: 1, bytes: 1500, largura: 300, altura: 300, w: 300, h: 300, celula: { w: 10, h: 20 }, colunas: 30, linhas: 15, paleta: [[1, 2, 3]], indices: new Uint8Array(90000) };
  clica(t, 5, linhaDe(t, 'Gerou logo.png'));
  assert.match(t.ve(), /300×300 · 1,5 KB +↗ abrir no app/);
  assert.ok(t.figuras[0].k === 0 && t.figuras[0].linhas < 15); // o resto está abaixo da dobra
  for (let i = 0; i < 12; i++) t.poe('texto', `linha ${i}`);
  t.topo = 7; t.ve();
  const [f] = t.figuras;
  assert.ok(f.k > 0 && f.k + f.linhas === 15);
  assert.match(f.sixel(), new RegExp(`^\\x1bP0;1;0q"1;1;300;${f.linhas * 20}#`));
  clica(t, 8, f.y + 1); // clicar na figura não faz nada
  assert.equal(b.aberto, true);
  // Na resposta, a imagem é desenhada no lugar do link; a que não existe continua link.
  t.poe('texto', 'Prévia:\n![Leia](README.md)\n![Sumiu](sumiu.png)\n![Casa](casa.svg)');
  const r = t.blocos.at(-1);
  t.topo = null;
  r.vista = r.texto;
  r.imagens = { 'casa.svg': { imagem: 'casa.svg', figura: { ...b.figura, id: 2 } } };
  assert.match(t.ve(), /Sumiu +│\n +300×300 · 1,5 KB +↗ abrir no app/);
  assert.equal(t.figuras.at(-1).f.id, 2);
  assert.doesNotMatch(t.quadro.join(), /!\[/);
  await t.comando('/view nao-existe.png');
  assert.match(t.ve(), /Não achei uma imagem/);
});

test('imagem em blocos: é texto, então rola e recorta sozinha; janela menor não quebra; /images troca e guarda', async () => {
  const t = monta(100, 24);
  const salvos = [];
  t.salva = (c) => salvos.push(c.imagens);
  assert.equal(t.usaSixel, false); // ninguém disse que desenha
  t.imagens = 'blocos'; t.dizSixel = true;
  assert.equal(t.usaSixel, false);
  t.ui.ferramenta('ler a.png', false, chamada('read_file'), { path: 'a.png' }); t.ui.resultado('read_file', 'x', chamada('read_file'));
  const b = t.blocos.at(-1);
  Object.assign(b, { aberto: true, figura: { bytes: 9, largura: 60, altura: 60, colunas: 30, linhas: 15, celulas: Array.from({ length: 15 }, (_, i) => `\x1b[0;48;2;${i};9;9m${String.fromCharCode(97 + i).repeat(30)}`) } });
  assert.match(t.ve(), /60×60 · 9 bytes[\s\S]*\n {5}a{30} /);
  assert.equal(t.figuras.length, 0);
  for (let i = 0; i < 12; i++) t.poe('texto', `linha ${i}`);
  t.topo = 6; t.ve();
  assert.doesNotMatch(t.quadro.join('\n'), / a{30} /); assert.match(t.quadro.join('\n'), /\n {5}o{30} /);
  b.carregando = true; // ainda refazendo para a largura nova
  t.tela.saida.columns = 30;
  t.tela.desenha = () => {};
  assert.doesNotThrow(() => t.desenha());
  t.tela.saida.columns = 100;
  await t.comando('/images sixel');
  assert.deepEqual([t.usaSixel, salvos.at(-1), b.figura], [true, 'sixel', undefined]);
});

test('objetivo: várias linhas, prazo na caixa, pergunta antes de rodar sem perguntas, e o resultado da conferência', async () => {
  const t = monta(110, 30);
  let recebido;
  t.sessao.registro = { objetivo: null, pausado: null };
  t.sessao.turno = async (pedido, o) => { recebido = [pedido, o.objetivo, o.auto()]; t.ve(); t.caixa = t.quadro.find((l) => l.startsWith('╭')); t.sessao.turnos.push({ veredito: { estado: 'blocked', itens: 'a senha do banco' } }); };
  t.evento({ cola: '/goal 2h migrar tudo\n- item um' });
  t.evento({ tecla: 'enter' });
  assert.match(t.ve(), /Você vai estar por perto[\s\S]*▸ Não: rodar sem perguntas/);
  t.evento({ tecla: 'enter' }); await dorme(5);
  assert.deepEqual(recebido, ['migrar tudo\n- item um', { texto: 'migrar tudo\n- item um', ms: 72e5 }, true]);
  assert.match(t.caixa, /objetivo até \d\d:\d\d ·+ automático/);
  assert.match(t.ve(), /Depende de você:[\s\S]*a senha do banco/);
  await t.comando('/goal continue');
  assert.match(t.ve(), /Não há objetivo interrompido/);
  t.sessao.registro.pausado = 'o velho';
  await t.comando('/goal continue'); await dorme(5);
  assert.equal(recebido[1].texto, 'o velho');
});

test('time: painel, conversa de cada agente, recado para ele, e aprovações uma por vez', async () => {
  const t = monta(120, 34);
  t.painel = true;
  t.controle = new AbortController(); t.inicio = Date.now();
  t.poe('usuario', 'pedido principal');
  const agentes = [{ nome: 'telas', papel: 'implement', tarefa: 'fazer telas', arquivos: ['src/ui'], estado: 'trabalhando', fazendo: '$ npm test', gasto: 12_000 }, { nome: 'dados', papel: 'explore', tarefa: 'ler dados', arquivos: [], estado: 'perguntou' }];
  const mandados = [];
  t.ui.time({ agentes, manda: (...a) => mandados.push(a) });
  const [a, b] = agentes.map((x) => t.ui.agente(x, x.tarefa));
  a.texto('oi do telas');
  a.ferramenta('$ npm test', true, chamada('shell', 'a1'));
  b.ferramenta('$ outra coisa', true, chamada('shell', 'b1'));
  assert.match(t.ve(), /pedido principal[\s\S]*Time +0\/2 prontos[\s\S]*telas +12 mil[\s\S]*\$ npm test[\s\S]*\? dados[\s\S]*perguntou ao líder/);
  assert.doesNotMatch(t.quadro.join(), /oi do telas/);
  const [pa, pb] = [a.aprova(t.controle.signal, false, chamada('shell', 'a1')), b.aprova(t.controle.signal, false, chamada('shell', 'b1'))];
  assert.match(t.ve(), /← telas[\s\S]*oi do telas[\s\S]*telas: Permitir esta ação/);
  t.menu.desde = 1; t.evento({ tecla: 'enter' });
  assert.equal(await pa, 'sim'); await dorme(1);
  assert.match(t.ve(), /outra coisa[\s\S]*dados: Permitir esta ação/);
  t.menu.desde = 1; t.evento({ texto: '3' });
  assert.equal(await pb, '');
  assert.match(t.ve(), /pedido principal/); // volta para onde você estava
  clica(t, 90, linhaDe(t, 'telas '));
  t.evento({ texto: 'use verde' }); t.evento({ tecla: 'enter' });
  assert.deepEqual(mandados, [['telas', 'use verde']]);
  assert.match(t.ve(), /fazer telas[\s\S]*use verde/);
  t.evento({ tecla: 'esc' });
  assert.match(t.ve(), /pedido principal/);
  assert.ok(!t.controle.signal.aborted);
});

test('abas: clique, Alt+número e F3; contadores no topo; Esc volta sem interromper; pergunta traz de volta à conversa', async () => {
  const t = monta(120, 34);
  t.controle = new AbortController(); t.inicio = Date.now();
  t.poe('usuario', 'pedido principal');
  const aba = () => { t.ve(); return t.quadro[1]; };
  assert.match(aba(), /^ 1 Conversa +2 Terminais +3 Time +4 Tarefas +5 Edições/);
  // Terminais: os do agente, os do time e a saída chegando.
  t.ui.ferramenta('$ npm run build', false, chamada('shell', 's1'));
  t.ui.resultado('shell', 'compilou\n[exit code 0]', chamada('shell', 's1'));
  t.ui.ferramenta('$ npm test', false, chamada('shell', 's2'));
  t.ui.saida(chamada('shell', 's2'), 'ok 1\nprogresso 10%\rprogresso 90%'); t.ui.saida(chamada('shell', 's2'), '\r\nok \x1b[32m2\x1b[0m\n');
  const agentes = [{ nome: 'telas', papel: 'implement', tarefa: 'fazer telas\nbonitas', arquivos: ['src/ui'], estado: 'trabalhando', fazendo: '$ lint', gasto: 12_000, inicio: Date.now(), ms: 0, plano: ['a', 'b', 'c', 'd'], copia: true }, { nome: 'dados', papel: 'explore', tarefa: 'ler dados', arquivos: [], estado: 'pronto', resultado: 'achei 3 tabelas', inicio: 0, ms: 65_000 }];
  t.ui.time({ agentes, manda() {} });
  const [a] = agentes.map((x) => t.ui.agente(x, x.tarefa));
  a.ferramenta('$ lint', false, chamada('shell', 'a1'));
  assert.match(aba(), /2 Terminais ●2 +3 Time 1\/2/);
  t.evento({ tecla: 'alt+2' });
  assert.match(t.ve(), /lint[\s\S]*telas[\s\S]*npm test[\s\S]*ok 1\n? +[\s\S]*progresso 90%[\s\S]*ok 2[\s\S]*npm run build/); // rodando antes, com a saída; o pronto, recolhido
  assert.doesNotMatch(t.quadro.join('\n'), /progresso 10%|compilou|pedido principal/);
  clica(t, 5, linhaDe(t, 'npm run build'));
  assert.match(t.ve(), /npm run build[\s\S]*compilou/);
  for (let i = 0; i < 60; i++) t.ui.saida(chamada('shell', 's2'), `linha ${i}\n`);
  t.ve(); assert.match(t.quadro.join('\n'), /linha 59/); assert.doesNotMatch(t.quadro.join('\n'), /linha 40/); // só o fim, até clicar
  clica(t, 5, linhaDe(t, 'npm test')); clica(t, 5, linhaDe(t, 'npm test')); // recolhe e abre inteiro
  assert.match(t.ve(), /linha 10[^\d]/);
  t.evento({ roda: 100 }); t.ve(); assert.ok(t.topoAba > 0 && t.topo === null); // rolar aqui não mexe na conversa
  // Em segundo plano: diz que está, e continua aparecendo como rodando depois que o agente responde.
  t.ui.ferramenta('$ servidor', false, chamada('shell', 's9')); t.ui.segundoPlano(chamada('shell', 's9'));
  const guardado = t.controle; t.controle = null; await t.trabalha(async () => {}); t.controle = guardado;
  assert.equal(t.blocos.find((b) => b.id === 's9').estado, 'rodando');
  t.topoAba = 0; assert.match(t.ve(), /servidor +em segundo plano · 0s/);
  t.ui.resultado('shell', 'parado\n[stopped by you]', chamada('shell', 's9'));
  for (const id of ['s2', 'a1']) for (const c of [t, ...t.conversas.values()]) { const b = c.blocos.find((x) => x.id === id); if (b) b.estado = 'rodando'; } // o fim do trabalho os parou
  // Time: de cada um, o que faz ou o que entregou; o clique abre a conversa dele, e Esc volta para a aba.
  t.evento({ tecla: 'f3' });
  assert.match(t.ve(), /telas +trabalhando · 0s · 12 mil tokens · 1 arquivo ou pasta · 4 passos · com cópia da conversa[\s\S]*fazer telas bonitas[\s\S]*\$ lint[\s\S]*✓ dados +pronto · 1m05s · só lê *\n[\s\S]*achei 3 tabelas/); // sem plano nem cópia, nada a mais
  agentes[1].plano = ['ler'];
  assert.match(t.ve(), /só lê · 1 passo *\n/);
  clica(t, 5, linhaDe(t, 'fazer telas'));
  assert.match(t.ve(), /← telas/);
  t.evento({ tecla: 'esc' }); assert.match(t.ve(), /achei 3 tabelas/);
  // Tarefas: a lista e o plano aprovado; clicar risca.
  t.plano = [{ step: 'fazer x', status: 'completed' }, { step: 'fazer y', status: 'pending' }];
  t.sessao.registro = { aprovado: '## Meu plano\n- parte um' };
  const mudou = [];
  t.sessao.mudaTarefas = (m) => mudou.push(m[0]);
  t.evento({ tecla: 'alt+4' });
  assert.match(t.ve(), /4 Tarefas 1\/2[\s\S]*✓ fazer x[\s\S]*· fazer y[\s\S]*Plano aprovado[\s\S]*parte um[\s\S]*Esc volta para a conversa/);
  clica(t, 5, linhaDe(t, 'fazer y'));
  assert.deepEqual(mudou, [['feito', 'fazer y']]);
  assert.match(aba(), /Tarefas 2\/2/);
  // Uma aprovação não pode ficar escondida atrás de uma aba.
  t.ui.ferramenta('$ rm x', true, chamada('shell', 's3'));
  const p = t.ui.aprova(t.controle.signal, false, chamada('shell', 's3'));
  assert.match(t.ve(), /pedido principal[\s\S]*\$ rm x[\s\S]*Permitir esta ação/);
  t.menu.desde = 1; t.evento({ tecla: 'enter' }); await p;
  assert.equal(t.aba, 'tarefas');
  t.evento({ tecla: 'esc' });
  assert.match(t.ve(), /pedido principal/); assert.ok(!t.controle.signal.aborted);
  clica(t, t.quadro[1].indexOf('Time'), 1); assert.equal(t.aba, 'time');
  t.evento({ texto: 'um recado' }); t.evento({ tecla: 'enter' });
  assert.deepEqual([t.aba, t.fila], ['conversa', ['um recado']]);
  t.edicoes = [{ path: 'a.mjs', tipo: 'M', mais: 1, menos: 0 }];
  t.evento({ tecla: 'alt+5' }); assert.ok(t.visor); t.evento({ tecla: 'esc' }); assert.equal(t.visor, null);
  // Qualquer aba cabe em qualquer janela, cheia ou vazia.
  for (const [c, r] of [[120, 30], [60, 14], [45, 10], [24, 8]]) for (const vazia of [false, true]) {
    const j = monta(c, r);
    if (!vazia) Object.assign(j, { equipe: t.equipe, conversas: t.conversas, blocos: t.blocos, plano: t.plano });
    for (let i = 0; i < 4; i++) { j.abreAba(i); j.ve(); j.evento({ roda: 9 }); j.ve(); }
  }
  assert.deepEqual(new Decodificador().le('\x1b1\x1bOR\x1b[13~\x1b[49;3u'), [{ tecla: 'alt+1' }, { tecla: 'f3' }, { tecla: 'f3' }, { tecla: 'alt+1' }]);
});

test('modo plano: Shift+Tab, aprovação com time e texto que vira ajuste', async () => {
  const t = monta(110, 34);
  t.evento({ tecla: 'shift+tab' });
  assert.match(t.ve(), / plano /);
  t.controle = new AbortController(); t.inicio = Date.now();
  let p = t.ui.aprovaPlano(t.controle.signal, '## Trocar o login\n- passo um');
  assert.match(t.ve(), /Trocar o login[\s\S]*passo um[\s\S]*Como seguir[\s\S]*Implementar com um time/);
  t.menu.desde = 1; t.evento({ texto: 'falta o teste' }); t.evento({ tecla: 'enter' });
  assert.deepEqual(await p, { acao: 'nao', texto: 'falta o teste' });
  assert.equal(t.planejando, true);
  p = t.ui.aprovaPlano(t.controle.signal, 'v2');
  assert.match(t.ve(), /Compactar e implementar +libera o contexto/);
  t.menu.desde = 1; t.evento({ texto: '3' });
  assert.equal((await p).acao, 'time');
  assert.deepEqual([t.planejando, t.bypass], [false, false]);
  p = t.ui.aprovaPlano(t.controle.signal, 'v3');
  assert.match(t.ve(), /5\. Implementar com um time, sem permissões +liga o \/bypass/);
  t.menu.desde = 1; t.evento({ texto: '5' });
  assert.equal((await p).acao, 'time');
  assert.deepEqual([t.bypass, t.opcoes().bypass()], [true, true]);
  assert.match(t.ve(), / SEM PERMISSÕES /);
  t.controle = null;
  await t.comando('/bypass'); // de novo, desliga
  assert.equal(t.bypass, false);
  await t.comando('/bypass'); // liga direto: quem escreveu o comando já disse que quer
  assert.deepEqual([t.bypass, Boolean(t.menu)], [true, false]);
  t.bypass = false;
  t.modelo = { ...t.modelo, esforcos: ['low', 'high'] };
  await t.comando('/dual high low');
  assert.deepEqual([t.planejar.esforco, t.esforco], ['high', 'low']);
  await assert.rejects(t.comando('/dual high'), /dois valores/);
  await assert.rejects(t.comando('/dual m9:high low'), /Modelo desconhecido/);
});

test('Shift+Tab gira a permissão, só vale parado no modo, e solta as perguntas abertas que ela dispensa', async (ctx) => {
  ctx.mock.timers.enable({ apis: ['setTimeout'] });
  const t = monta(120, 34);
  const gira = () => t.evento({ tecla: 'shift+tab' });
  const vale = () => { const o = t.opcoes(); return [o.auto(), o.bypass(), t.planejando]; };
  t.controle = new AbortController(); t.inicio = Date.now();
  const modos = [];
  for (let i = 0; i < 4; i++) { gira(); ctx.mock.timers.tick(800); modos.push(vale()); }
  assert.deepEqual(modos, [[false, false, true], [true, false, false], [false, true, false], [false, false, false]]);
  // Girando sem parar, passa pelo "sem permissões" sem liberar nada, e sem o aviso dele.
  t.blocos = [];
  for (let i = 0; i < 4; i++) { gira(); ctx.mock.timers.tick(200); assert.deepEqual(vale().slice(0, 2), [false, false]); }
  ctx.mock.timers.tick(2000);
  assert.deepEqual([vale(), t.blocos.length], [[false, false, false], 0]);

  // Duas ações esperando, uma na tela e outra na fila: a do agente e a de um subagente.
  const quer = { valor: true };
  const abre = (id) => {
    const c = chamada('shell', id);
    const { signal, abort } = (() => { const x = new AbortController(); return { signal: x.signal, abort: (r) => x.abort(r) }; })();
    t.opcoes().aoMudarPermissao(() => { if (!quer.valor || t.opcoes().bypass()) abort({ resposta: 'sim' }); });
    t.ui.ferramenta('$ npm run x', true, c);
    return t.ui.aprova(signal, false, c).catch((e) => e.resposta);
  };
  const [a, b] = [abre('a'), abre('b')];
  assert.match(t.ve(), /Permitir esta ação\?[\s\S]*Shift\+Tab muda a permissão/);
  t.editor.insere('rascunho');
  gira(); gira(); gira(); // com a pergunta aberta: plano, automático, sem permissões
  assert.match(t.ve(), /SEM PERMISSÕES/);
  assert.ok(t.menu); // ainda não vale
  ctx.mock.timers.tick(800);
  assert.deepEqual(await Promise.all([a, b]), ['sim', 'sim']);
  assert.equal(t.menu, null);
  assert.deepEqual(t.blocos.filter((x) => x.tipo === 'acao').map((x) => x.estado), ['rodando', 'rodando']);

  // Com o plano pronto na tela, gira só a permissão: o plano continua esperando a sua escolha.
  t.planejando = true; t.bypass = false;
  const p = t.ui.aprovaPlano(t.controle.signal, 'plano');
  gira(); ctx.mock.timers.tick(800);
  assert.deepEqual([t.planejando, t.auto, t.bypass], [true, true, false]);
  t.menu.desde = 1; t.evento({ texto: '1' }); await p;
  assert.deepEqual([t.planejando, t.auto, t.decidindoPlano], [false, true, false]);
});

test('pergunta do agente: opções à vista, uma ou várias, resposta escrita, e o que você respondeu no resumo', async () => {
  const t = monta(110, 34);
  t.controle = new AbortController(); t.inicio = Date.now();
  const q = { question: 'Qual banco usar?', options: [{ label: 'SQLite', detail: 'sem servidor' }, { label: 'Postgres' }] };
  const c = chamada('ask_user');
  t.ui.ferramenta('perguntar Qual banco usar?\nQual banco usar?\n  - SQLite', false, c, { questions: [q] });
  const pede = (...perguntas) => { const r = []; const p = t.ui.perguntaUsuario(t.controle.signal, perguntas, r, c).then(() => r); t.menu.desde = 1; return p; };
  const tecla = (...ts) => ts.forEach((x) => { t.menu.desde = 1; t.evento({ tecla: x }); });
  const escreve = (...ts) => ts.forEach((x) => t.evento({ texto: x }));
  t.editor.insere('meu rascunho');
  let p = pede(q);
  assert.match(t.ve(), /Qual banco usar\?[\s\S]*1\. SQLite +sem servidor[\s\S]*3\. Decida por mim/);
  assert.doesNotMatch(t.ve(), /Revisar/); // uma só: acaba na resposta
  tecla('enter');
  assert.deepEqual(await p, [{ escolhas: ['SQLite'] }]);
  assert.equal(t.editor.texto, 'meu rascunho');
  p = pede(q); escreve('3'); assert.deepEqual(await p, [{ escolhas: [] }]);
  p = pede(q); escreve('o que já existe'); tecla('enter'); assert.deepEqual(await p, [{ escolhas: [], texto: 'o que já existe' }]);
  p = pede(q); tecla('baixo'); escreve('na versão 17'); tecla('tab'); assert.deepEqual(await p, [{ escolhas: ['Postgres'], nota: 'na versão 17' }]);
  p = pede({ ...q, multiple: true });
  escreve(' ', '2', '1', '1');
  assert.match(t.ve(), /\[x\] SQLite[\s\S]*\[x\] Postgres/);
  tecla('enter');
  assert.deepEqual(await p, [{ escolhas: ['SQLite', 'Postgres'] }]);
  p = pede({ ...q, multiple: true }); escreve('2', 'e um cache'); tecla('enter'); // as marcadas mais o que você escreveu
  assert.deepEqual(await p, [{ escolhas: ['Postgres'], texto: 'e um cache' }]);
  t.ui.resultado('ask_user', 'Qual banco usar?\n-> SQLite', c);
  assert.match(t.ve(), /✓ Perguntou Qual banco usar\? +SQLite +▸/);
});

test('várias perguntas num diálogo: abas, recomendada, prévia, ida e volta, revisão antes de enviar, e cabe em janela pequena', async () => {
  const perguntas = [
    { header: 'Banco', question: 'Qual banco usar?', options: [{ label: 'SQLite' }, { label: 'Postgres', recommended: true, detail: 'já está no servidor' }] },
    { header: 'Menu', question: 'Onde fica o menu?', options: [{ label: 'Em cima', preview: '+------+\n| menu |\n+------+' }, { label: 'Do lado', preview: '+--+---+\n|m |   |' }] },
    { question: 'Precisa de testes?', options: [{ label: 'Sim' }, { label: 'Não' }] },
  ];
  const abre = (largo, alto) => {
    const t = monta(largo, alto); t.controle = new AbortController(); t.inicio = Date.now();
    const r = []; const fim = t.ui.perguntaUsuario(t.controle.signal, perguntas, r, chamada('ask_user'));
    return { t, r, fim, tecla: (...ts) => ts.forEach((x) => { t.menu.desde = 1; t.evento({ tecla: x }); }) };
  };
  const { t, r, fim, tecla } = abre(110, 34);
  assert.match(t.ve(), /· Banco +· Menu +· 3 +Revisar[\s\S]*▸ 2\. Postgres +recomendada · já está no servidor/);
  tecla('enter');
  assert.deepEqual(r, [{ escolhas: ['Postgres'] }]);
  t.evento({ tecla: 'enter' }); // o Enter repetido não responde a seguinte
  assert.equal(r.length, 1);
  assert.match(t.ve(), /✓ Banco[\s\S]*Onde fica o menu\?[\s\S]*│ \| menu \|/);
  const altura = t.quadro.findIndex((l) => l.includes('Onde fica o menu?'));
  tecla('baixo');
  assert.match(t.ve(), /│ \|m \| +\|/);
  assert.equal(t.quadro.findIndex((l) => l.includes('Onde fica o menu?')), altura, 'a tela não pula entre as opções');
  tecla('direita'); t.menu.desde = 1; t.evento({ texto: '1' }); // pulou a do menu: volta para ela
  assert.match(t.ve(), /✓ 3 [\s\S]*Onde fica o menu\?[\s\S]*▸ 2\. Do lado/);
  tecla('direita', 'direita');
  assert.match(t.ve(), /Confira antes de enviar[\s\S]*▸ 1\. Enviar as respostas[\s\S]*Menu +sem resposta: o agente decide/);
  tecla('baixo', 'enter'); // abre a do banco, para mudar
  assert.match(t.ve(), /Respondida: Postgres/);
  t.menu.desde = 1; t.evento({ texto: '1' });
  assert.match(t.ve(), /Onde fica o menu\?/);
  tecla('enter');
  assert.match(t.ve(), /Confira antes de enviar[\s\S]*Banco +SQLite[\s\S]*Menu +Do lado/);
  tecla('enter'); await fim;
  assert.deepEqual(r, [{ escolhas: ['SQLite'] }, { escolhas: ['Do lado'] }, { escolhas: ['Sim'] }]);
  for (const [l, a] of [[60, 14], [24, 10]]) { const j = abre(l, a); j.t.ve(); j.tecla('direita'); j.t.ve(); j.tecla('direita', 'direita'); j.t.ve(); } // `monta` confere o tamanho de cada quadro
});

test('aba Tarefas: os agentes de cada item, os de fora e o clique que leva ao Time', () => {
  const t = monta(100, 30);
  const agente = (nome, estado, item) => ({ nome, estado, item, papel: 'explore', tarefa: 't', arquivos: [], ms: 0, inicio: Date.now() });
  const agentes = [agente('telas', 'trabalhando', 'fazer  X'), agente('api\x1b[31m', 'trabalhando', 'fazer x'), agente('db', 'perguntou', 'fazer x'), agente('doc', 'pronto', 'fazer x'), agente('solto', 'trabalhando'), agente('velho', 'pronto')];
  t.plano = [{ step: 'fazer x', status: 'in_progress' }, { step: 'sem agente', status: 'pending' }];
  t.ui.time({ agentes, manda() {} });
  t.evento({ tecla: 'alt+4' });
  assert.match(t.ve(), /▸ fazer x *\n +2 trabalhando: telas, api · perguntou ao líder: db · pronto: doc *\n +· sem agente *\n *\n +Trabalhando fora da lista: 1 */);
  assert.doesNotMatch(t.ve(), /solto|velho/);
  agentes[0].estado = 'pronto'; t.ui.time({ agentes, manda() {} });
  assert.match(t.ve(), /1 trabalhando: api · perguntou ao líder: db · pronto: telas, doc/);
  // Muitos agentes e nomes compridos cabem em qualquer largura.
  agentes.push(...Array.from({ length: 9 }, (_, i) => agente(`agente_de_nome_bem_comprido_${i}`, 'trabalhando', 'fazer x')));
  assert.match(t.ve(), /10 trabalhando: api, agente_de_nome_bem_co\S*, agente_de_nome_bem_co\S* \+7/);
  for (const [c, r] of [[60, 14], [24, 8]]) { const j = monta(c, r); Object.assign(j, { plano: t.plano, equipe: t.equipe, aba: 'tarefas' }); j.ve(); for (const l of j.quadro) assert.ok(largura(l) <= c, l); }
  t.sessao.mudaTarefas = () => assert.fail('o trecho dos agentes não risca o item');
  clica(t, 8, linhaDe(t, 'trabalhando: api'));
  assert.equal(t.aba, 'time');
});

test('/todo: acrescenta uma ou várias, aparece no painel na hora, risca, tira e manda fazer', async () => {
  const t = monta(110, 34);
  t.painel = true;
  const contou = [];
  const enviados = [];
  t.sessao.mudaTarefas = (m, trabalhando) => contou.push([m, trabalhando]);
  t.envia = (x) => enviados.push(x);
  await t.comando('/todo'); assert.match(t.ve(), /Nenhuma tarefa/);
  t.evento({ cola: '/todo - [ ] arrumar o login\n2. testar no celular' }); t.evento({ tecla: 'enter' });
  assert.deepEqual(contou, [[[['poe', 'arrumar o login'], ['poe', 'testar no celular']], false]]);
  assert.match(t.ve(), /Tarefas +0\/2[\s\S]*· arrumar o login/);
  const escolhe = async (n) => { for (let i = 0; i < n; i++) t.evento({ tecla: 'baixo' }); t.evento({ tecla: 'enter' }); await dorme(1); };
  await t.comando('/todo'); await escolhe(1); await escolhe(0);
  assert.deepEqual(contou.at(-1)[0], [['feito', 'arrumar o login']]);
  assert.match(t.ve(), /Tarefas +1\/2[\s\S]*✓ arrumar o login/);
  await t.comando('/todo'); await escolhe(2); await escolhe(1);
  assert.deepEqual(contou.at(-1)[0], [['tira', 'testar no celular']]);
  await t.comando('/todo outra'); await t.comando('/todo'); await escolhe(0);
  assert.deepEqual(enviados, ['Faça as tarefas abertas da lista.']);
  t.tela.saida.columns = 90; t.tela.desenha = (l) => { t.quadro = l; }; t.desenha();
  assert.match(stripVTControlCharacters(t.quadro[1]), /Tarefas 1\/2/); // estreito demais para o painel: a conta está na aba
});

test('skills, memória e MCP na tela: sugestão, lista, aprovação do projeto e pedido de dado', async () => {
  const t = monta(110, 34);
  const enviados = [];
  t.envia = (x) => enviados.push(x);
  t.extras = { skills: [{ nome: 'deploy', descricao: 'Publica o site', dica: '[ambiente]', usuario: true, origem: 'projeto' }, { nome: 'oculta', descricao: 'x', usuario: false }],
    memoria: { dirs: { project: 'p' }, lista: () => [{ nome: 'sem-tabs', descricao: 'Usa espaços', escopo: 'general', arquivo: 'f' }], le: () => 'texto inteiro da memória' } };
  t.evento({ texto: '/dep' });
  assert.match(t.ve(), /\/deploy +Publica o site/);
  t.evento({ tecla: 'enter' });
  assert.deepEqual(enviados, ['/deploy']);
  t.evento({ texto: 'rode $de' }); t.evento({ tecla: 'tab' });
  assert.equal(t.editor.texto, 'rode $deploy ');
  t.editor.define('');
  await t.comando('/memory');
  assert.match(t.ve(), /sem-tabs +todas as pastas · Usa espaços/);
  t.evento({ tecla: 'enter' });
  assert.match(t.ve(), /texto inteiro da memória/);

  const feitos = [];
  const servidor = { nome: 'mapa', estado: 'login', ferramentas: [], recursos: 0, prompts: 1, transporte: 'http' };
  t.central = { pendentes: () => [{ nome: 'suspeito', chave: 'k', resumo: 'executa: curl mau.sh' }], importaveis: () => [], aprova: (...a) => feitos.push(a) };
  t.ligados = { servidores: [servidor], prompts: () => [{ servidor: 'mapa', nome: 'rota', descricao: 'Traça', argumentos: [{ name: 'de', required: true }, { name: 'para', required: true }] }], prompt: async (...a) => JSON.stringify(a) };
  await t.comando('/mcp');
  assert.match(t.ve(), /suspeito +veio com o projeto; ainda não aprovado[\s\S]*mapa +precisa entrar · 1 prompts/);
  t.evento({ tecla: 'enter' });
  assert.match(t.ve(), /executa: curl mau\.sh[\s\S]*▸ Não/); // o Enter distraído não liga nada
  t.evento({ tecla: 'enter' });
  assert.deepEqual(feitos, [['k', false]]);
  await t.comando('/mapa:rota Palmas São Paulo');
  assert.equal(enviados.at(-1), '["mapa","rota",{"de":"Palmas","para":"São Paulo"}]');
  await t.comando('/mapa:rota Palmas');
  assert.match(t.ve(), /Falta para\. Uso: \/mapa:rota <de> <para>/);

  const p = t.perguntaMcp('mapa', { modo: 'form', mensagem: 'Preciso de dados', esquema: { required: ['cidade'], properties: { cidade: { type: 'string', title: 'Cidade' }, dias: { type: 'integer' }, avisar: { type: 'boolean' } } } });
  await dorme(1);
  t.menu.desde = 1; t.evento({ texto: 'Palmas' }); t.evento({ tecla: 'enter' }); await dorme(1);
  t.menu.desde = 1; t.evento({ texto: 'x' }); t.editor.define('3'); t.evento({ tecla: 'enter' }); await dorme(1);
  t.menu.desde = 1; t.evento({ tecla: 'enter' });
  assert.deepEqual(await p, { action: 'accept', content: { cidade: 'Palmas', dias: 3, avisar: true } });

  // Sem permissões: aceita o que não depende de você, recusa o resto, e fecha a pergunta que já estava aberta.
  const pede = (esquema, modo = 'form') => t.perguntaMcp('mapa', { modo, mensagem: 'Confirma?', esquema, url: 'https://x.test/' });
  const cidade = { required: ['cidade'], properties: { cidade: { type: 'string' } } };
  const aberta = pede(cidade); await dorme(1);
  assert.ok(t.menu);
  t.ligaBypass();
  assert.deepEqual([await aberta, t.menu], [{ action: 'decline' }, null]);
  assert.deepEqual(await pede({ properties: { modo: { type: 'string', default: 'rápido' }, nota: { type: 'string' } } }), { action: 'accept', content: { modo: 'rápido' } });
  assert.deepEqual(await pede(undefined, 'url'), { action: 'decline' });
  assert.equal(t.menu, null);
});

test('comandos: sugestão com setas, menu de modelo e clique que abre uma ação', () => {
  const t = monta();
  t.evento({ texto: '/m' });
  assert.match(t.ve(), /▸ \/model/);
  t.evento({ tecla: 'enter' });
  assert.match(t.ve(), /Modelo[\s\S]*▸ m1/);
  t.evento({ tecla: 'baixo' }); t.evento({ tecla: 'enter' });
  assert.equal(t.modelo.slug, 'm2');
  t.novaAcao('$ npm test', chamada('shell'));
  t.fecha(t.blocos.at(-1), Array.from({ length: 30 }, (_, i) => `saida${i}`).join('\n'), 'ok');
  assert.doesNotMatch(t.ve(), /saida20\b/);
  clica(t, 3, linhaDe(t, 'npm test'));
  assert.match(t.ve(), /saida2\b/);
});
