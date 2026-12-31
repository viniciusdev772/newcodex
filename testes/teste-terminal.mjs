// O terminal interativo: o emulador sozinho, programas de mentira num terminal de verdade, permissões, senha e a aba Terminais.
import assert from 'node:assert/strict';
import { after, afterEach, beforeEach, test } from 'node:test';
import { spawnSync } from 'node:child_process';
import { stripVTControlCharacters } from 'node:util';
import { setTimeout as dorme } from 'node:timers/promises';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';

const raiz = fs.realpathSync(fs.mkdtempSync(path.join(os.tmpdir(), 'newcodex-t-')));
process.env.USERPROFILE = process.env.HOME = path.join(raiz, 'casa');
const daqui = process.cwd();
after(() => { process.chdir(daqui); fs.rmSync(raiz, { recursive: true, force: true, maxRetries: 10, retryDelay: 300 }); });
globalThis.WebSocket = undefined;
const { PASTA, gravaJson } = await import('../src/provedores/auth.mjs');
const { Sessao } = await import('../src/agente/agente.mjs');
const { textoDe } = await import('../src/agente/compacta.mjs');
const { cofre } = await import('../src/ferramentas/cofre.mjs');
const { Emulador } = await import('../src/ferramentas/emulador.mjs');
const { FERRAMENTAS, shell } = await import('../src/ferramentas/ferramentas.mjs');
const { Processos } = await import('../src/ferramentas/processos.mjs');
const { abre, meio } = await import('../src/ferramentas/pty.mjs');
const { Terminal, doEvento, tecla } = await import('../src/ferramentas/terminal.mjs');
const { vistasDe } = await import('../src/hooks/nomes.mjs');
const { Tui } = await import('../src/tela/tui.mjs');
assert.ok(PASTA.startsWith(raiz), 'o teste não pode tocar no login real');

const WINDOWS = process.platform === 'win32';
const TTY = ['conpty', 'python'].includes(meio()); // sem um dos dois não dá para saber quando o programa esconde o que se digita
const node = WINDOWS ? `& "${process.execPath}"` : `"${process.execPath}"`;

let n = 0;
const abertas = [];
beforeEach(() => {
  const p = path.join(raiz, `p${n++}`);
  fs.mkdirSync(p);
  process.chdir(p);
  cofre.zera();
  gravaJson(path.join(PASTA, 'auth.json'), { client_id: 'c', access_token: 'a', refresh_token: 'r', expira: Date.now() + 3.6e6 });
});
afterEach(async () => {
  const todas = abertas.splice(0);
  const vivos = todas.flatMap((s) => s.processos.rodando.map((p) => p.acaba));
  for (const s of todas) s.fecha();
  await Promise.race([Promise.all(vivos), dorme(8000, undefined, { ref: false })]);
});

// ---------- o emulador ----------

const tela = (e) => e.le().map((l) => l.texto).join('\n').trimEnd();
const com = (dados, c = 20, l = 5) => { const e = new Emulador(c, l); e.escreve(dados); return e; };

test('emulador: cursor, apagar, inserir e tirar', () => {
  assert.equal(tela(com('abc\r\ndef\x1b[1;2HX\x1b[2;1H\x1b[K!')), 'aXc\n!');
  assert.equal(tela(com('um\r\ndois\r\ntres\x1b[2J\x1b[Hnovo')), 'novo');
  assert.equal(tela(com('abcdef\x1b[3G\x1b[2P')), 'abef');
  assert.equal(tela(com('abcdef\x1b[3G\x1b[2@')), 'ab  cdef');
  assert.equal(tela(com('abcdef\x1b[3G\x1b[2X')), 'ab  ef');
  assert.equal(tela(com('1\r\n2\r\n3\x1b[2H\x1b[Lx')), '1\nx\n2\n3');
  assert.equal(tela(com('1\r\n2\r\n3\x1b[2H\x1b[M')), '1\n3');
  assert.equal(tela(com('10%\r20%\r100%')), '100%');
  assert.equal(tela(com('a\tb\x1b7\x1b[5;5Hz\x1b8c')), 'a       bc\n\n\n\n    z');
  assert.equal(tela(com('ab\b\bX\x1b[?25l\x1b[31;1mY\x1b[0m')), 'XY');
  assert.equal(tela(com('-\x1b[3b')), '----');
});

test('emulador: região de rolagem, tela alternativa e linhas que já rolaram', () => {
  const e = com('topo\r\n1\r\n2\r\n3\r\nfim\x1b[2;4r\x1b[4;1H\n4');
  assert.equal(tela(e), 'topo\n2\n3\n4\nfim');
  assert.equal(e.passadas.length, 0); // o que sai do meio da tela não é histórico
  const r = com(Array.from({ length: 9 }, (_, i) => `l${i}`).join('\r\n'));
  assert.deepEqual([tela(r), r.saiu, r.le(2).map((l) => l.texto).slice(0, 3)], ['l4\nl5\nl6\nl7\nl8', 4, ['l2', 'l3', 'l4']]);
  const a = com('antes\r\n$ ');
  a.escreve('\x1b[?1049h\x1b[H~ vim');
  assert.deepEqual([tela(a), a.alternativa], ['~ vim', true]);
  a.escreve('\x1b[?1049l');
  assert.deepEqual([tela(a), a.x, a.y], ['antes\n$', 2, 1]);
  assert.equal(tela(com('a\r\nb\x1b[H\x1bMc')), 'c\na\nb');
});

test('emulador: letras largas, acentos soltos e linha que encheu volta inteira', () => {
  const e = com('日本x\x1b[1;2Hy');
  assert.equal(tela(e), ' y本x'); // meia letra não sobra
  assert.equal(tela(com('e\u0301a')), 'e\u0301a');
  assert.equal(com('日本').x, 4);
  const l = com('0123456789abcdefghijKLM\r\nfim');
  assert.deepEqual(l.le().map((x) => [x.y, x.texto]), [[0, '0123456789abcdefghijKLM'], [2, 'fim'], [3, ''], [4, '']]);
  assert.equal(tela(com('0123456789abcdefghi日')), '0123456789abcdefghi 日'); // não cabe na última coluna: desce inteira
  assert.equal(tela(com('0123456789abcdefghijK\x1b[?7l\x1b[1;19HXYZ')).split('\n')[0].slice(0, 20), '0123456789abcdefghXZ');
});

test('emulador: sequência cortada em qualquer ponto dá a mesma tela, e as respostas são só posições', () => {
  const s = 'oi \x1b[1;31mvermelho\x1b[0m\x1b]0;título\x07\x1b[3;4H日本\x1b(0lqk\x1b(B\x1b[7msel\x1b[27m\x1bP1$r\x1b\\\x1b[6n\x1b[c\x1b]8;;http://x\x1b\\link\x1b]8;;\x1b\\';
  const certo = com(s, 40);
  assert.match(tela(certo), /^oi vermelho\n\n   日本┌─┐sellink$/);
  assert.deepEqual([certo.titulo, certo.resposta, certo.realcados], ['título', '\x1b[3;14R\x1b[?1;2c', [{ y: 2, texto: 'sel' }]]);
  for (let i = 1; i < s.length; i++) {
    const e = com(s.slice(0, i), 40);
    e.escreve(s.slice(i));
    assert.deepEqual([tela(e), e.resposta], [tela(certo), certo.resposta], `corte em ${i}`);
  }
});

test('emulador: lixo não derruba nem cresce', () => {
  let semente = 7;
  const acaso = (k) => { semente = (semente * 1103515245 + 12345) % 2147483648; return semente % k; };
  const e = new Emulador(20, 5);
  const pecas = ['\x1b[', '\x1b]', '\x1bP', '\x1b', ';', '9999', '?', 'h', 'l', 'r', 'L', 'M', 'S', 'T', 'P', '@', 'H', 'J', 'X', 'b', 'm', '\x07', '\n', '\r', '日', 'a', '\x1b[?1049h', '\x1b[?1049l', '\x1bc', '\x1bM', '\u0301', '1', '48;5;7'];
  for (let i = 0; i < 20_000; i++) e.escreve(pecas[acaso(pecas.length)]);
  assert.equal(e.tela.length, 5);
  for (const l of e.tela) assert.equal(l.c.length, 20);
  assert.ok(e.x >= 0 && e.x < 20 && e.y >= 0 && e.y < 5);
  assert.ok(e.passadas.length <= 2400);
});

test('teclas: as do modelo e as da pessoa viram o que o programa espera', () => {
  assert.deepEqual(['enter', 'ctrl+c', 'up', 'shift+tab', 'alt+x', 'ctrl+right', 'esc', 'space', 'f5', 'ctrl+space', 'Escape'].map((t) => tecla(t)), ['\r', '\x03', '\x1b[A', '\x1b[Z', '\x1bx', '\x1b[1;5C', '\x1b', ' ', '\x1b[15~', '\0', '\x1b']);
  assert.equal(tecla('up', true), '\x1bOA');
  assert.deepEqual(['a', 'enterr', 'hyper+x', ''].map((t) => tecla(t)), [null, null, null, null]);
  assert.deepEqual([doEvento({ tecla: 'cima' }), doEvento({ texto: 'é' }), doEvento({ tecla: 'volta' }), doEvento({ tecla: 'ctrl+d' }), doEvento({ cola: 'a\nb' }), doEvento({ cola: 'a' }, { cola: true })], ['\x1b[A', 'é', '\x7f', '\x04', 'a\rb', '\x1b[200~a\x1b[201~']);
});

// ---------- a ferramenta, com programas de verdade ----------

const PROGRAMAS = {
  // Pergunta duas coisas, como um instalador.
  'pergunta.mjs': `import { createInterface } from 'node:readline/promises';
const rl = createInterface({ input: process.stdin, output: process.stdout });
const nome = await rl.question('Nome do pacote: ');
const ok = await rl.question('Certo (s/n)? ');
console.log('criado ' + nome + ' ' + ok + ' tty=' + Boolean(process.stdin.isTTY) + ' ' + process.stdout.columns + 'x' + process.stdout.rows);
rl.close();
process.exit(3);`,
  // Um menu de tela cheia, escolhido com as setas.
  'menu.mjs': `process.stdin.setRawMode(true); process.stdin.resume();
const itens = ['vermelho', 'verde', 'azul']; let i = 0;
const pinta = () => process.stdout.write('\\x1b[H' + itens.map((t, k) => (k === i ? '\\x1b[7m' + t + '\\x1b[27m' : t) + '\\x1b[K').join('\\r\\n') + '\\r\\nMENU PRONTO ' + i + '\\r\\n' + 'texto parado que enche a tela\\r\\n'.repeat(5));
process.stdout.write('\\x1b[?1049h'); pinta();
process.stdin.on('data', (d) => { d = String(d); if (/[AB]$/.test(d)) i = (i + (d.endsWith('B') ? 1 : 2)) % 3; if (d.includes('\\r')) { process.stdout.write('\\x1b[?1049lescolheu ' + itens[i] + '\\r\\n'); process.exit(0); } pinta(); });`,
  'conversa.mjs': `process.stdout.write('eu> '); process.stdin.setEncoding('utf8').on('data', (d) => { d = d.trim(); if (d === 'sair') process.exit(0); console.log('disse: ' + d); process.stdout.write('eu> '); });`,
};
const poeProgramas = () => { for (const [f, t] of Object.entries(PROGRAMAS)) fs.writeFileSync(f, t); };
const uiMuda = (extra) => ({ mensagem() {}, texto() {}, raciocinio() {}, aviso() {}, ferramenta() {}, resultado() {}, uso() {}, aprova: async () => 'sim', ...extra });

/** Chama a ferramenta direto, sem modelo: { usa, processos }. */
function solta(ui = {}) {
  const processos = new Processos();
  const ctx = { processos, ui, sinal: new AbortController().signal, turno: {}, chamada: { name: 'terminal', call_id: 'x' }, sessao: { processos } };
  abertas.push({ processos, fecha: () => processos.para() });
  return { processos, ctx, usa: (action, a = {}) => FERRAMENTAS.terminal.executa({ action, ...a }, ctx) };
}

test('responde às perguntas de um programa, vê só o que mudou e o código de saída', { skip: !TTY }, async () => {
  poeProgramas();
  const { usa, processos } = solta();
  const um = await usa('start', { command: `${node} pergunta.mjs`, cols: 90, rows: 20, wait_for: 'pacote:', timeout_s: 40 });
  assert.match(um, /Nome do pacote:[\s\S]*\n\[c1: still running, \d+s so far\. 90x20 screen, cursor at line \d+, column \d+/);
  const dois = await usa('send', { id: 'c1', text: 'meu-pacote\n', wait_for: '(s/n)?', timeout_s: 20 });
  assert.match(dois, /Certo \(s\/n\)\?/);
  const tres = await usa('send', { id: 'c1', text: 's', keys: ['enter'], wait_for: 'criado', timeout_s: 20 });
  await processos.ateAcabar(processos.acha('c1'), 10_000);
  const fim = `${tres}\n${await usa('read', { id: 'c1' })}`;
  assert.match(fim, /criado meu-pacote s tty=true 90x20/);
  assert.match(fim, /\[c1: exit code 3\]$/);
  await assert.rejects(usa('send', { id: 'c1', text: 'x' }), /the program has ended[\s\S]*exit code 3/);
  await assert.rejects(usa('send', { id: 'c7', text: 'x' }), /no terminal "c7"/);
  assert.equal(processos.novidades(), ''); // o modelo já viu que acabou
});

test('programa de tela cheia: setas, item escolhido em destaque e só as linhas que mudaram', { skip: !TTY }, async () => {
  poeProgramas();
  const { usa } = solta();
  const um = await usa('start', { command: `${node} menu.mjs`, wait_for: 'MENU PRONTO 0', timeout_s: 40 });
  assert.match(um, /vermelho\nverde\nazul/);
  assert.match(um, /reverse video[^\n]*\nline 1: vermelho/);
  const dois = await usa('send', { id: 'c1', keys: ['down', 'down'], wait_for: 'MENU PRONTO 2', timeout_s: 20 });
  assert.match(dois, /only the lines that changed/);
  assert.doesNotMatch(dois, /texto parado/);
  assert.match(dois, /line 3: azul/);
  assert.match(await usa('send', { id: 'c1', keys: ['enter'], wait_for: 'escolheu', timeout_s: 20 }), /escolheu azul/);
  await assert.rejects(solta().usa('send', { id: 'c1', keys: ['enter'] }), /no terminal/);
});

test('tecla que não existe não digita nada, texto que não veio é dito, e fechar encerra', { skip: !TTY }, async () => {
  poeProgramas();
  const { usa, processos } = solta();
  await usa('start', { command: `${node} conversa.mjs`, wait_for: 'eu>', timeout_s: 40 });
  await assert.rejects(usa('send', { id: 'c1', text: 'nunca\n', keys: ['entrar'] }), /unknown key "entrar"/);
  const r = await usa('send', { id: 'c1', text: 'olá é 日本\n', wait_for: 'nunca vem', timeout_s: 2 });
  assert.match(r, /disse: olá é 日本/);
  assert.match(r, /\["nunca vem" did not appear\.\]/);
  assert.doesNotMatch(r, /disse: nunca/);
  assert.match(await usa('read', { id: 'c1' }), /^\(nothing new on the screen\)/);
  assert.match(await usa('close', { id: 'c1' }), /\[c1: closed by you\]$/);
  assert.equal(processos.rodando.length, 0);
});

test('Windows: o mesmo caminho com o PowerShell perguntando', { skip: !WINDOWS }, async () => {
  assert.equal(meio(), 'conpty');
  const { usa, processos } = solta({ pedeSenha: async () => 'seGredo99' });
  await usa('start', { command: '$n = Read-Host "Quem"; Write-Host "oi $n"; $s = Read-Host "Chave" -AsSecureString; Write-Host "li $($s.Length)"; exit 5', wait_for: 'Quem', timeout_s: 40 });
  assert.equal(processos.acha('c1').terminal.pty.tipo, 'conpty', `o ajudante em C# não abriu: ${processos.acha('c1').terminal.pty.porque}`);
  assert.match(await usa('send', { id: 'c1', text: 'ana\n', wait_for: 'Chave', timeout_s: 20 }), /oi ana/);
  const r = await usa('secret', { id: 'c1', wait_for: 'li ', timeout_s: 20 });
  assert.match(r, /li 9/);
  assert.doesNotMatch(r, /seGredo99/);
  await processos.ateAcabar(processos.acha('c1'), 10_000);
  assert.equal(processos.acha('c1').fim, 'exit code 5');
});

test('Windows: console sem eco e com linha é senha, e Ctrl+C chega ao programa', { skip: !WINDOWS }, async () => {
  const { usa, processos } = solta({ pedeSenha: async () => 'seGredo99' });
  const senha = `Add-Type -Namespace N -Name C -MemberDefinition '[DllImport("kernel32.dll")] public static extern IntPtr GetStdHandle(int n); [DllImport("kernel32.dll")] public static extern bool GetConsoleMode(IntPtr h, out uint m); [DllImport("kernel32.dll")] public static extern bool SetConsoleMode(IntPtr h, uint m);'
$h = [N.C]::GetStdHandle(-10); $m = 0; [void][N.C]::GetConsoleMode($h, [ref]$m)
[void][N.C]::SetConsoleMode($h, $m -bxor 4); [Console]::Write('Senha: ')
$l = [Console]::In.ReadLine(); [void][N.C]::SetConsoleMode($h, $m); [Console]::WriteLine("li $($l.Length)")`;
  const r = await usa('start', { command: senha, wait_for: 'li ', timeout_s: 60 });
  assert.match(r, /The user typed what it asked for/);
  assert.match(r, /li 9/);
  assert.doesNotMatch(r, /seGredo99/);
  await usa('start', { command: `${node} -e "console.log('pronto'); setInterval(() => {}, 1000)"`, wait_for: 'pronto', timeout_s: 40 });
  await usa('send', { id: 'c2', keys: ['ctrl+c'] });
  await processos.ateAcabar(processos.acha('c2'), 10_000);
  assert.notEqual(processos.acha('c2').fim, undefined);
});

test('senha: o modelo não digita nem vê; a pessoa digita direto no programa', { skip: !TTY || WINDOWS }, async () => {
  const pedidos = [];
  const { usa, processos } = solta({ pedeSenha: async (_, onde) => { pedidos.push(onde); return 'hunter-42'; } });
  // O programa ainda repete a senha, de propósito: também assim ela não chega ao modelo.
  const r = await usa('start', { command: 'read -rs -p "Password: " s; echo; echo "recebi $s"; read -p "mais? " x', wait_for: 'mais?', timeout_s: 20 });
  assert.deepEqual(pedidos.map((p) => p.linha), ['Password:']);
  assert.match(r, /recebi <hidden: typed by the user>/);
  assert.match(r, /\[The user typed what it asked for straight into the program; you do not see it\.\]/);
  assert.doesNotMatch(r + JSON.stringify(processos.acha('c1').texto()), /hunter/);
});

test('senha: recusada ou sem ninguém, o texto do modelo não entra, mas Ctrl+C sim', { skip: !TTY || WINDOWS }, async () => {
  let vezes = 0;
  const { usa, processos } = solta({ pedeSenha: async () => { vezes++; return null; } });
  const comando = 'read -rs -p "Password: " s; echo "[$s]"; sleep 30';
  assert.match(await usa('start', { command: comando }), /The user chose not to type it[\s\S]*reading a line with echo off/);
  const r = await usa('send', { id: 'c1', text: 'inventada\n', timeout_s: 2 });
  assert.match(r, /Your text was not typed: the program was reading with echo off/);
  assert.equal(vezes, 1); // recusou uma vez: não pergunta de novo pela mesma
  assert.doesNotMatch(processos.acha('c1').texto(), /inventada/);
  await usa('send', { id: 'c1', keys: ['ctrl+c'], timeout_s: 5 });
  await processos.ateAcabar(processos.acha('c1'), 5000);
  assert.equal(processos.acha('c1').fim, 'exit code 130');
  const sem = solta();
  assert.match(await sem.usa('start', { command: comando }), /Nobody can type a password in this session/);
  // O texto que chega ao ajudante quando a senha acabou de ser pedida é recusado lá, e não aqui.
  const t = processos.acha('c1') && sem.processos.acha('c1').terminal;
  t.modo = 0;
  t.pty.manda('escapou\r');
  await dorme(400);
  assert.equal(t.recusado, true);
  assert.doesNotMatch(t.texto(), /escapou/);
});

test('Ctrl+C, filhos em segundo plano e programa parado somem ao fechar', { skip: !TTY || WINDOWS }, async () => {
  const { usa, processos } = solta();
  await usa('start', { command: `bash --norc -i`, timeout_s: 5 });
  await usa('send', { id: 'c1', text: 'sleep 4321 & echo pid=$!; trap "" HUP\n', wait_for: 'pid=', timeout_s: 10 });
  const pid = Number(processos.acha('c1').terminal.texto().match(/pid=(\d+)/)[1]);
  assert.match(processos.resumo(), /c1 \(running\)/);
  processos.para();
  await processos.ateAcabar(processos.acha('c1'), 8000);
  assert.throws(() => process.kill(pid, 0));
});

test('sem ajudante: por `script` ou por pipes, funciona e avisa', { skip: WINDOWS }, async () => {
  poeProgramas();
  for (const [como, dito] of [['pipe', /plain pipes/], ...(spawnSync('script', ['-qc', 'true', '/dev/null']).status === 0 && process.platform === 'linux' ? [['script', /cannot tell whether the program hides/]] : [])]) {
    const { usa, ctx, processos } = solta();
    ctx.sessao.meioDeTerminal = como;
    const um = await usa('start', { command: `${node} conversa.mjs`, wait_for: 'eu>', timeout_s: 20 });
    assert.match(um, dito);
    assert.match(await usa('send', { id: 'c1', text: 'oi\n', wait_for: 'disse', timeout_s: 10 }), /disse: oi/, como);
    await usa('send', { id: 'c1', text: 'sair\n' });
    await processos.ateAcabar(processos.acha('c1'), 5000);
    assert.equal(processos.acha('c1').fim, 'exit code 0', como);
  }
});

test('saída enorme: a memória tem teto e a leitura também', { skip: WINDOWS }, async () => {
  const { usa, processos } = solta();
  const r = await usa('start', { command: 'seq 1 60000', wait_for: '60000', timeout_s: 30 });
  assert.match(r, /60000/);
  assert.ok(r.length < 21_000);
  assert.ok(processos.acha('c1').terminal.emulador.passadas.length <= 2400);
});

test('comandos normais: o que passou do prazo diz há quanto tempo está calado', async () => {
  const processos = new Processos();
  abertas.push({ processos, fecha: () => processos.para() });
  const parado = await shell({ command: `${node} -e "setTimeout(() => {}, 60000)"`, timeout_s: 11 }, { processos });
  assert.match(parado, /no keyboard[\s\S]*still running after 11s, no output yet, started 1\ds ago/);
  assert.match((await processos.le({ id: 'c1' })).estado, /still running, \d+s so far, no output yet, started 1\ds ago/);
  const fala = await shell({ command: `${node} -e "setInterval(() => console.log(1), 200)"`, timeout_s: 3 }, { processos });
  assert.doesNotMatch(fala, /keyboard|ago/);
});

// ---------- dentro da conversa: permissões, modo plano, hooks, histórico ----------

const feito = (item) => ({ type: 'response.output_item.done', item });
const fala = (text) => feito({ type: 'message', role: 'assistant', content: [{ type: 'output_text', text }] });
const chama = (args) => feito({ type: 'function_call', call_id: `${Math.random()}`, namespace: 'interactive', name: 'terminal', arguments: JSON.stringify(args) });
function api(...passos) {
  const pedidos = [];
  globalThis.fetch = async (_, o) => {
    const corpo = JSON.parse(o.body);
    pedidos.push(corpo);
    const evs = passos.shift() ?? [fala('pronto')];
    return new Response([...evs, { type: 'response.completed', response: { model: corpo.model, usage: { input_tokens: 10, output_tokens: 1 } } }].map((e) => `data: ${JSON.stringify(e)}\n\n`).join(''));
  };
  return pedidos;
}
const opcoes = (extra) => ({ modelo: { slug: 'gpt-6.3-astra', esforcos: ['low'] }, esforco: 'low', ui: uiMuda(), auto: () => true, sinal: new AbortController().signal, ...extra });
const nova = (o) => { const s = new Sessao(o); abertas.push(s); return s; };
const saidas = (corpo) => corpo.input.filter((i) => i.type === 'function_call_output').map((i) => textoDe(i.output));
const CONVERSA = () => `${node} conversa.mjs`;

test('a ferramenta vem sob demanda, e um explorador não a tem', async () => {
  const pedidos = api();
  await nova().turno('oi', opcoes());
  const ns = pedidos[0].tools.find((t) => t.name === 'interactive');
  assert.ok(ns.tools.every((t) => t.defer_loading));
  api([chama({ action: 'start', command: 'x' })]);
  const s = nova({ agente: { nome: 'a', papel: 'explore', arquivos: [] }, pai: undefined });
  s.registro ??= {};
  await s.turno('oi', opcoes());
  assert.match(saidas({ input: s.historico })[0], /unknown tool: terminal/);
});

test('o que se digita passa pela conferência de perigo, mesmo em pedaços ou já escrito na tela', { skip: !TTY }, async () => {
  poeProgramas();
  const perguntas = [];
  const ui = uiMuda({ aprova: async (_, perigo, c) => { perguntas.push([perigo, JSON.parse(c.arguments).text ?? JSON.parse(c.arguments).keys.join()]); return ''; } });
  const pedidos = api(
    [chama({ action: 'start', command: CONVERSA(), wait_for: 'eu>', timeout_s: 40 })],
    [chama({ action: 'send', id: 'c1', text: 'npm test\n', wait_for: 'disse', timeout_s: 10 })],
    [chama({ action: 'send', id: 'c1', text: 'rm -rf dist\n' })], // perigo
    [chama({ action: 'send', id: 'c1', text: 'rm ' })],
    [chama({ action: 'send', id: 'c1', text: '-rf dist' })], // perigo em dois pedaços
    [chama({ action: 'send', id: 'c1', text: 'X' })],
    [chama({ action: 'close', id: 'c1' })],
  );
  await nova().turno('usa', opcoes({ ui }));
  assert.deepEqual(perguntas, [[true, 'rm -rf dist\n'], [true, '-rf dist']]);
  const s = saidas(pedidos.at(-1));
  assert.match(s[1], /disse: npm test/);
  assert.match(s[2], /^The user denied this action/);
  assert.match(s[4], /^The user denied this action/);
  assert.match(s[6], /\[c1: closed by you\]/);
  // O Enter sobre uma linha que já está na tela vale pela linha.
  const t = new Terminal({ command: 'bash', colunas: 80, linhas: 5 });
  t.emulador.escreve('$ rm -rf dist');
  const falsa = { processos: { acha: () => ({ terminal: t }) } };
  const f = FERRAMENTAS.terminal;
  assert.equal(f.perigo({ action: 'send', id: 'c1', keys: ['enter'] }, falsa), true);
  assert.equal(f.perigo({ action: 'send', id: 'c1', keys: ['up'] }, falsa), false);
  assert.equal(f.perigo({ action: 'send', id: 'c1', keys: [...'del/s'].toSpliced(3, 0, 'space') }, falsa), false);
  assert.equal(f.perigo({ action: 'send', id: 'c1', text: 'rd ', keys: ['/', 's'] }, falsa), true); // letra mandada como tecla é texto
  assert.match(f.mostra({ action: 'send', id: 'c1', keys: ['enter'] }, falsa), /na linha: \$ rm -rf dist/);
});

test('começar é como o shell: pergunta, "sempre" vale para os dois, perigo e pasta de fora perguntam até no automático', async () => {
  const perguntas = [];
  const roda = async (args, extra) => {
    api([chama(args)]);
    await nova().turno('usa', opcoes({ ui: uiMuda({ aprova: async (_, perigo) => { perguntas.push(perigo); return ''; } }), ...extra }));
  };
  await roda({ action: 'start', command: 'echo 1' }, { auto: () => false });
  await roda({ action: 'start', command: 'rm -rf dist' });
  await roda({ action: 'start', command: 'echo 1', cwd: raiz });
  await roda({ action: 'start', command: 'echo 1 > a' }, { planejando: true });
  await roda({ action: 'start', command: 'echo shutdown' }, { bypass: () => true }); // para o freio é desligar o computador; aqui roda de verdade, então só imprime
  assert.deepEqual(perguntas, [false, true, true, false]);
  const s = nova();
  s.liberadas.add('shell');
  api([chama({ action: 'start', command: `${node} -e "console.log(7)"`, timeout_s: 40, wait_for: '7' }), chama({ action: 'read', id: 'c1' })]);
  await s.turno('usa', opcoes({ auto: () => false, ui: uiMuda({ aprova: async () => assert.fail('não era para perguntar') }) }));
  assert.match(saidas({ input: s.historico })[0], /7/);
  api([chama({ action: 'start' })]);
  await s.turno('usa', opcoes());
  assert.match(saidas({ input: s.historico }).at(-1), /start needs "command"/);
});

test('o terminal acaba com o pedido interrompido; a senha não fica no arquivo da conversa', { skip: !TTY || WINDOWS }, async () => {
  const controle = new AbortController();
  const s = nova();
  api([chama({ action: 'start', command: 'read -rs -p "Senha: " s; echo "veio $s"; sleep 99', wait_for: 'nunca', timeout_s: 60 })]);
  const ui = uiMuda({ pedeSenha: async () => { setTimeout(() => controle.abort(), 1200); return 'hunter-42'; } });
  await assert.rejects(s.turno('usa', opcoes({ sinal: controle.signal, ui })));
  const p = s.processos.acha('c1');
  await s.processos.ateAcabar(p, 8000);
  assert.notEqual(p.fim, undefined);
  assert.doesNotMatch(fs.readFileSync(s.arquivo, 'utf8'), /hunter/);
});

test('segredo do cofre: o programa recebe o valor, o modelo só vê o nome', { skip: !TTY }, async () => {
  poeProgramas();
  fs.writeFileSync('.env', 'API_KEY=zx91-valor-muito-secreto-77\n');
  const pedidos = api([chama({ action: 'start', command: CONVERSA(), wait_for: 'eu>', timeout_s: 40 })],
    [chama({ action: 'send', id: 'c1', text: '<SECRET:API_KEY>\n', wait_for: 'disse', timeout_s: 10 })], [chama({ action: 'close', id: 'c1' })]);
  const vistos = [];
  cofre.atualiza({ anda: true });
  await nova().turno('usa', opcoes({ ui: uiMuda({ terminal: (_, t) => vistos.push(t.texto()) }) }));
  assert.match(saidas(pedidos.at(-1))[1], /disse: <SECRET:API_KEY>/);
  assert.doesNotMatch(JSON.stringify(pedidos) + vistos.join(), /valor-muito-secreto/);
});

test('hooks veem o comando e o que se digita como Bash', () => {
  const { outras } = vistasDe({ name: 'terminal' }, { action: 'send', id: 'c1', text: 'ls\n' });
  assert.equal(outras[0].nomes[0], 'Bash');
  assert.equal(outras[0].input.command, 'ls\n');
  assert.deepEqual(outras[0].volta({ command: 'dir\n' }), { action: 'send', id: 'c1', text: 'dir\n' });
  assert.deepEqual(vistasDe({ name: 'terminal' }, { action: 'read', id: 'c1' }).outras, []);
  assert.equal(vistasDe({ name: 'terminal' }, { action: 'send', id: 'c1', text: 'l', keys: ['s', 'space', '.', 'enter'] }).outras[0].input.command, 'ls .');
  assert.deepEqual(vistasDe({ name: 'terminal' }, { action: 'send', id: 'c1', keys: ['down', 'enter'] }).outras, []);
});

// ---------- a tela da pessoa ----------

function monta(largo = 90, alto = 30) {
  const t = new Tui({ lista: [], modelo: { slug: 'm', esforcos: [] }, auto: false, salva() {} });
  t.tela = { colunas: largo, linhas: alto, desenha(q) { this.quadro = q; }, limpa() {}, sai() {} };
  t.sessao = { historico: [], turnos: [], fotos: {}, processos: new Processos(), edicoes: async () => [], guarda() {}, prepara() {} };
  t.ve = () => { t.desenha(); return t.tela.quadro.map((l) => stripVTControlCharacters(l)).join('\n'); };
  return t;
}

test('aba Terminais: a tela ao vivo, digitar nele com o teclado todo, e sair', () => {
  const t = monta();
  const chamada = { name: 'terminal', call_id: 'k' };
  const term = new Terminal({ command: 'python3', colunas: 80, linhas: 10, avisa() {} });
  const mandou = [];
  term.pty = { tipo: 'python', tecla: (b) => mandou.push(b), mata() {} };
  term.emulador.escreve('Python 3\r\n>>> ');
  t.ui.ferramenta('$ python3\nnum terminal', false, chamada, { action: 'start', command: 'python3' });
  t.ui.terminal(chamada, term);
  t.abreAba('terminais');
  assert.match(t.ve(), /\$ python3[\s\S]*clique para digitar[\s\S]*Python 3 [\s\S]*>>>/);
  const y = t.ve().split('\n').findIndex((l) => l.includes('clique para digitar'));
  t.evento({ mouse: 'aperta', x: 8, y }); t.evento({ mouse: 'solta', x: 8, y });
  assert.equal(t.digitando, term);
  assert.match(t.ve(), /Digitando neste terminal/);
  t.recebe('1+1\r\x1b[A\x03\x1b');
  assert.deepEqual(mandou, ['1+1', '\r', '\x1b[A', '\x03', '\x1b']); // nem o Esc nem o Ctrl+C são da tela
  assert.match(term.estado('c1'), /The user typed into it since your last look/);
  t.recebe('\x1d');
  assert.equal(t.digitando, null);
  t.recebe('oi');
  assert.equal(t.editor.texto, 'oi');
  t.digita(term);
  term.fim = 'exit code 0';
  t.recebe('!');
  assert.equal(t.editor.texto, 'oi!'); // acabou: o teclado volta para a caixa
  t.ui.resultado('terminal', 'Python 3\n[exit code 2]', chamada);
  assert.equal(t.blocos.at(-1).codigo, 2);
  clearTimeout(term.relogio);
});

test('senha na tela: aparece coberta, não fica na caixa nem no histórico dela, e dá para recusar', async () => {
  const t = monta();
  t.editor.define('rascunho');
  const onde = { comando: 'sudo ls', linha: '[sudo] password for ana:' };
  const p = t.ui.pedeSenha(new AbortController().signal, onde, {});
  await dorme(450); // um Enter que já vinha a caminho não responde
  t.recebe(' 1segredo ');
  const visto = t.ve();
  assert.match(visto, /sudo ls · \[sudo\] password for ana:/);
  assert.match(visto, /•{10}/);
  assert.doesNotMatch(visto, /segredo/);
  t.evento({ tecla: 'enter' });
  assert.equal(await p, ' 1segredo '); // espaço também é senha
  assert.equal(t.editor.texto, 'rascunho');
  t.editor.define('');
  t.editor.tecla('cima');
  assert.equal(t.editor.texto, '');
  const nao = t.ui.pedeSenha(new AbortController().signal, onde, {});
  await dorme(450);
  t.evento({ tecla: 'enter' });
  assert.equal(await nao, null);
});

test('abrir direto: cada meio devolve o tipo que usou', { skip: WINDOWS }, async () => {
  const dados = [];
  const { promise, resolve } = Promise.withResolvers();
  const p = await abre({ comando: 'printf ok; exit 4', pasta: '.', colunas: 80, linhas: 24, env: {}, aoDado: (d) => dados.push(d), aoModo() {}, aoRecusar() {}, aoSair: resolve }, 'pipe');
  assert.deepEqual([p.tipo, await promise, dados.join('')], ['pipe', 4, 'ok']);
});
