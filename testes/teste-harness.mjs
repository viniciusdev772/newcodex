// Regras do harness: patch, freio, cobrança, laço, desfazer e prompts. OpenAI falsa e pastas temporárias.
import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { after, beforeEach, test } from 'node:test';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';

const raiz = fs.realpathSync(fs.mkdtempSync(path.join(os.tmpdir(), 'newcodex-h-')));
process.env.USERPROFILE = process.env.HOME = path.join(raiz, 'casa');
const antes = process.cwd();
after(() => { process.chdir(antes); fs.rmSync(raiz, { recursive: true, force: true, maxRetries: 10, retryDelay: 300 }); });

globalThis.WebSocket = undefined; // caminho HTTP, com fetch falso; nada sai para a rede
const { PASTA, gravaJson } = await import('../src/provedores/auth.mjs');
const { Sessao } = await import('../src/agente/agente.mjs');
const { aplicaPatch, catastrofe, escreve, espaco, perigoso } = await import('../src/ferramentas/ferramentas.mjs');
const { Fotos } = await import('../src/ferramentas/fotos.mjs');
const { Vigia, regrasDeSubpasta, regrasDoProjeto } = await import('../src/agente/harness.mjs');
const { aplica, le } = await import('../src/ferramentas/patch.mjs');
const { NUCLEO, perfil, perfilDe } = await import('../src/agente/prompts.mjs');
assert.ok(PASTA.startsWith(raiz), 'o teste não pode tocar no login real');

let n = 0;
beforeEach(() => {
  const p = path.join(raiz, `p${n++}`);
  fs.mkdirSync(p);
  process.chdir(p);
  gravaJson(path.join(PASTA, 'auth.json'), { client_id: 'c', access_token: 'a', refresh_token: 'r', expira: Date.now() + 3.6e6 });
});

const sse = (...evs) => new Response(evs.map((e) => `data: ${JSON.stringify(e)}\n\n`).join(''));
const feito = (item) => ({ type: 'response.output_item.done', item });
const fim = (model = 'm') => ({ type: 'response.completed', response: { model, usage: {} } });
const fala = (text, phase) => feito({ type: 'message', role: 'assistant', phase, content: [{ type: 'output_text', text }] });
const usa = (name, args, id = `${Math.random()}`) => feito({ type: 'function_call', call_id: id, name, arguments: JSON.stringify(args) });
function api(...respostas) {
  const pedidos = [];
  globalThis.fetch = async (_, o) => {
    pedidos.push(JSON.parse(o.body));
    assert.ok(respostas.length, 'chamada inesperada à API');
    return sse(...respostas.shift());
  };
  return pedidos;
}
const avisos = [];
const ui = (extra) => ({ mensagem() {}, texto() {}, raciocinio() {}, aviso: (t) => avisos.push(t), ferramenta() {}, resultado() {}, uso() {}, aprova: async () => 'sim', ...extra });
const opcoes = (extra) => ({ modelo: { slug: 'm' }, ui: ui(), auto: () => true, sinal: new AbortController().signal, ...extra });
const ultimo = (p) => p.input.at(-1);

test('patch: aplica por contexto, preserva CRLF e a indentação original', () => {
  const p = (corpo) => le(`*** Begin Patch\n*** Update File: x\n${corpo}\n*** End Patch`)[0].partes;
  assert.equal(aplica('a\r\nb\r\nc\r\n', p('@@\n a\n-b\n+B\n c')), 'a\r\nB\r\nc\r\n');
  assert.equal(aplica('\tif x:\n\t\ty\n', p('@@\n if x:\n+\t\tz')), '\tif x:\n\t\tz\n\t\ty\n');
  assert.equal(aplica('f1\n x\nf2\n x\n', p('@@ f2\n- x\n+ z')), 'f1\n x\nf2\n z\n');
  assert.equal(aplica('a\n', p('@@\n+fim')), 'a\nfim\n');
  assert.equal(aplica('a\nb\nc\nd\n', p('@@\n-a\n+A\n@@\n-d\n+D')), 'A\nb\nc\nD\n');
  assert.throws(() => aplica('x\ny\nx\n', p('@@\n-x\n+z')), /2 vezes/);
  assert.throws(() => aplica('function soma() {}\n', p('@@\n-function soma() { }\n+x')), /não existe/);
  assert.throws(() => le('*** Update File: x'), /Begin Patch/);
});

test('patch em vários arquivos é tudo ou nada', () => {
  fs.writeFileSync('a', '1\n');
  fs.writeFileSync('b', '2\n');
  const p = (b) => ({ patch: `*** Begin Patch\n*** Update File: a\n@@\n-1\n+um\n*** Add File: sub/novo\n+oi\n*** Update File: b\n*** Move to: c\n@@\n-${b}\n+dois\n*** End Patch` });
  assert.throws(() => aplicaPatch(p('errado')), /Nothing was changed/);
  assert.equal(fs.readFileSync('a', 'utf8'), '1\n');
  assert.ok(!fs.existsSync('sub'));
  aplicaPatch(p('2'));
  assert.deepEqual([fs.readFileSync('a', 'utf8'), fs.readFileSync('sub/novo', 'utf8'), fs.readFileSync('c', 'utf8'), fs.existsSync('b')], ['um\n', 'oi\n', 'dois\n', false]);
});

test('write_file não apaga arquivo que o modelo não leu', () => {
  fs.writeFileSync('x', 'do usuário');
  assert.throws(() => escreve({ path: 'x', content: '' }), /not read/);
  escreve({ path: 'y', content: '1' });
  escreve({ path: 'y', content: '2' }); // acabou de escrever, então conhece
  fs.writeFileSync('y', 'usuário mexeu');
  assert.throws(() => escreve({ path: 'y', content: '3' }), /changed on disk/);
});

test('sem permissões, ainda pergunta: a pasta pessoal ou uma acima dela, e desligar ou formatar', { skip: process.platform !== 'win32' }, () => {
  const lar = os.homedir();
  for (const c of ['rm -rf ~', 'rm -rf ~/', 'rm -rf ~/*', 'rm -rf $HOME', 'rm -rf "$HOME"', 'rm -rf /', 'rm -rf /*', 'Remove-Item -Recurse -Force C:\\', 'rd /s /q C:', `Remove-Item '${lar}' -Recurse -Force`, `rm -rf ${lar}\\*`,
    'Remove-Item $env:USERPROFILE -Recurse', `cd x; rm -rf ${path.dirname(lar)}`, 'npm test && rm -rf ~', 'shutdown /s', 'Format-Volume D']) assert.ok(catastrofe(c), c);
  for (const c of ['rm -rf node_modules', 'rm -rf ./dist', 'Remove-Item build -Recurse -Force', 'rm -rf ~/projeto/dist', `rd /s /q ${lar}\\projeto`, 'git reset --hard', 'npm publish', 'rm -rf *.log', 'ls ~', 'taskkill /IM x.exe']) assert.ok(!catastrofe(c), c);
  const aqui = process.cwd();
  try { process.chdir(lar); for (const c of ['rm -rf .', 'rm -rf *', 'rm -rf ..']) assert.ok(catastrofe(c), c); } finally { process.chdir(aqui); }
});

test('freio: pega o destrutivo, deixa passar o comum', () => {
  for (const c of ['rm -rf x', 'rm -f a', 'Remove-Item x -Recurse -Force', 'ri x -r', 'rd /s /q x', 'git reset --hard', 'git -C x clean -fd', 'git checkout -- .',
    'git checkout .', 'git push --force', 'git push origin +main', 'git stash drop', 'shutdown /r', 'Restart-Computer', 'taskkill /IM UnrealEditor.exe', 'psql -c "DROP TABLE a"', 'npm publish',
    'git checkout -f main', 'git switch --discard-changes main', 'kill 1234', 'kill -9 $PID', 'npm test; kill %1']) {
    assert.ok(perigoso(c), c);
  }
  for (const c of ['npm test', 'git status', 'git checkout main', 'git push', 'git commit -m "remove x"', 'rm arquivo.txt', 'Get-ChildItem -Recurse', 'git stash', 'npm run format', 'git reset HEAD~1', 'cargo build --release', 'git checkout feat-f', 'git commit -m "kill old code"', 'kill -0 12', 'npm run kill-port']) {
    assert.ok(!perigoso(c), c);
  }
});

test('ação perigosa pergunta mesmo no automático e mesmo depois de "sempre"', async () => {
  const perguntas = [];
  const u = ui({ aprova: async (_, perigo) => { perguntas.push(perigo); return ''; } });
  const s = new Sessao();
  s.liberadas.add('shell');
  api([usa('shell', { command: 'git reset --hard' }), usa('write_file', { path: '../fora.txt', content: 'x' }), fim()], [fala('ok'), fim()]);
  await s.turno('x', opcoes({ ui: u }));
  assert.deepEqual(perguntas, [true, true]);
  assert.ok(!fs.existsSync('../fora.txt'));
});

test('cobra teste depois de editar, uma vez só', async () => {
  const pedidos = api([usa('write_file', { path: 'a.js', content: '1' }), fim()], [fala('pronto'), fim()], [fala('sem teste possível'), fim()]);
  await new Sessao().turno('x', opcoes());
  assert.equal(pedidos.length, 3);
  assert.match(ultimo(pedidos[2]).content, /a\.js and ran nothing/);
  assert.equal(ultimo(pedidos[2]).role, 'developer');
});

test('encerra sem cobrança quando testou, só mexeu em texto, perguntou ou foi negado', () => {
  const m = (text, phase) => [{ phase, content: [{ text }] }];
  const v = (...reg) => { const x = new Vigia(); for (const r of reg) x.registra(...r); return x; };
  assert.equal(v(['edit_file', '1', ['a.js'], 'ok'], ['shell', '2', [], 'ok']).falta(m('pronto')), null);
  const solto = ['shell', '2', [], 'x\n[running in the background as c1. Do not start it again. You are told when it ends.]'];
  assert.match(v(['edit_file', '1', ['a.js'], 'ok'], solto).falta(m('pronto')), /ran nothing/); // começar um comando não é ver o resultado dele
  assert.equal(v(['edit_file', '1', ['a.js'], 'ok'], solto, ['background_command', '3', [], 'ok\n[c1: exit code 0]']).falta(m('pronto')), null);
  assert.equal(v(['edit_file', '1', ['README.md'], 'ok']).falta(m('pronto')), null);
  assert.equal(v(['edit_file', '1', ['a.js'], 'ok']).falta(m('Qual das duas opções?')), null);
  assert.equal(v(['edit_file', '1', ['a.js'], 'Error', true]).falta(m('não deu')), null);
  assert.equal(Object.assign(v(['edit_file', '1', ['a.js'], 'ok']), { negou: true }).falta(m('certo')), null);
  assert.match(v().falta(m('pronto'), [{ step: 'migrar', status: 'pending' }]), /migrar/);
  // Editar muito o mesmo arquivo é trabalho normal: nenhum palpite nosso vai junto do resultado.
  const muito = new Vigia();
  for (let i = 0; i < 20; i++) assert.equal(muito.registra('edit_file', `${i}`, ['a.js'], 'ok', false), '');
  // Você falou com ele no meio do trabalho: vale o que você disse, e não o plano. Só a resposta vazia ainda é cobrada.
  const falou = Object.assign(v(['edit_file', '1', ['a.js'], 'ok']), { falou: true });
  assert.equal(falou.falta(m('entregue como está'), [{ step: 'polir', status: 'pending' }]), null);
  assert.match(falou.falta([]), /final answer/);
  const cobra = v(['edit_file', '1', ['a.js'], 'ok']);
  cobra.falta(m('pronto'), [{ step: 'a', status: 'pending' }, { step: 'b', status: 'pending' }]);
  assert.deepEqual(cobra.motivos, ['2 passos abertos no plano', 'código mudado sem nenhum comando depois']);
  assert.match(v().falta(m('vou olhar agora', 'commentary')), /final answer/);
  assert.match(v().falta([]), /final answer/);
});

test('repetição: avisa na 3ª, para na 8ª, e uma edição zera a conta', async () => {
  const v = new Vigia();
  const r = () => v.registra('shell', 'x', [], 'igual');
  assert.deepEqual([r(), r()], ['', '']);
  assert.match(r(), /3 times/);
  v.registra('edit_file', 'e', ['a.js'], 'ok');
  assert.equal(r(), '');
  const s = new Sessao();
  api(...Array.from({ length: 8 }, () => [usa('find_files', { glob: '*.nada' }), fim()]));
  await assert.rejects(s.turno('x', opcoes()), /repetiu a mesma ação/);
  assert.equal(s.historico.filter((i) => i.type === 'function_call_output').length, 8);
});

test('leituras vizinhas rodam juntas e voltam na ordem; patch usa a saída do tipo certo', async () => {
  fs.writeFileSync('a', 'A');
  fs.writeFileSync('b', 'B');
  const corpo = '*** Begin Patch\n*** Update File: a\n@@\n-A\n+Z\n*** End Patch';
  const pedidos = api([usa('read_file', { path: 'a' }), usa('read_file', { path: 'b' }), feito({ type: 'custom_tool_call', call_id: 'p', name: 'apply_patch', input: corpo }), usa('read_file', { path: 'a' }), fim()],
    [fala('?'), fim()]);
  await new Sessao().turno('x', opcoes());
  const saidas = pedidos[1].input.slice(-4);
  assert.deepEqual([saidas[0].output, saidas[1].output, saidas[2].type, saidas[3].output], ['A', 'B', 'custom_tool_call_output', 'Z']);
});

test('AGENTS.md de subpasta chega uma vez, ao tocar na pasta', async () => {
  fs.mkdirSync('api/v1', { recursive: true });
  fs.writeFileSync('api/AGENTS.md', 'REGRA-API');
  fs.writeFileSync('api/v1/x', 'X');
  const pedidos = api([usa('read_file', { path: 'api/v1/x' }), fim()], [usa('read_file', { path: 'api/v1/x' }), fim()], [fala('ok'), fim()]);
  await new Sessao().turno('x', opcoes());
  assert.match(ultimo(pedidos[1]).output, /REGRA-API/);
  assert.equal(ultimo(pedidos[2]).output, 'X');
});

test('saída longa fica em arquivo que o modelo lê sem aprovação', async () => {
  fs.writeFileSync('g', `${'linha de log\n'.repeat(5000)}`);
  const pedidos = api([usa('search', { pattern: 'log', context: 10 }), fim()], [fala('ok'), fim()]);
  fs.writeFileSync('g', Array.from({ length: 3000 }, (_, i) => `log ${i} ${'x'.repeat(200)}`).join('\n'));
  await new Sessao().turno('x', opcoes());
  const arq = ultimo(pedidos[1]).output.match(/Full output: (.+?) \(use/)[1];
  assert.ok(fs.statSync(arq).size > 20_000);
  let perguntou = false;
  api([usa('read_file', { path: arq }), fim()], [fala('ok'), fim()]);
  await new Sessao().turno('x', opcoes({ auto: () => false, ui: ui({ aprova: async () => { perguntou = true; return ''; } }) }));
  assert.ok(!perguntou);
});

test('avisa quando o servidor responde com outro modelo', async () => {
  avisos.length = 0;
  const s = new Sessao();
  api([fala('ok'), fim('gpt-6.3-astra-2026-12-11')], [fala('ok'), fim('gpt-5.6-luna')]);
  await s.turno('x', opcoes({ modelo: { slug: 'gpt-6.3-astra' } }));
  assert.equal(avisos.length, 0);
  await s.turno('x', opcoes({ modelo: { slug: 'gpt-6.3-astra' } }));
  assert.match(avisos[0], /gpt-5\.6-luna/);
});

for (const comGit of [true, false]) {
  test(`desfazer ${comGit ? 'com' : 'sem'} Git: volta o que o shell apagou e respeita o que você mudou depois`, async () => {
    const git = (...a) => execFileSync('git', ['-c', 'user.name=t', '-c', 'user.email=t@t', ...a], { encoding: 'utf8', stdio: ['ignore', 'pipe', 'ignore'] });
    fs.writeFileSync('versionado.txt', 'original\r\nlinha\r\n');
    if (comGit) { git('init', '-q'); git('add', '-A'); git('commit', '-qm', 'i'); }
    fs.writeFileSync('versionado.txt', 'original\r\nmudança sua\r\n'); // não commitado
    fs.writeFileSync('solto.txt', 'nunca foi para o Git');
    fs.writeFileSync('outro.txt', 'antes');
    fs.writeFileSync('lf.txt', 'só\nLF\n'); // o autocrlf do Windows devolveria CRLF
    fs.mkdirSync('muitos');
    for (let i = 0; i < 250; i++) fs.writeFileSync(`muitos/${i}.txt`, `arquivo ${i}\n`); // passa pelo pacote
    if (comGit) git('add', 'outro.txt');
    const estado = comGit && git('status', '--porcelain');
    api([usa('shell', { command: process.platform === 'win32' ? 'Remove-Item solto.txt, lf.txt, muitos/7.txt; Set-Content versionado.txt x; Set-Content novo.txt x; Set-Content outro.txt agente' : 'rm solto.txt lf.txt muitos/7.txt;echo x > versionado.txt; echo x > novo.txt; echo agente > outro.txt' }), fim()], [fala('ok'), fim()]);
    const s = new Sessao();
    await s.turno('estrague', opcoes());
    assert.ok(!fs.existsSync('solto.txt') && fs.existsSync('novo.txt'));
    const edicoes = await s.edicoes();
    assert.deepEqual(edicoes.find((e) => e.path === 'solto.txt'), { path: 'solto.txt', tipo: 'D', mais: 0, menos: 1 });
    assert.equal(edicoes.length, 6);
    assert.match(await s.diff('solto.txt'), /-nunca foi para o Git/);
    fs.writeFileSync('outro.txt', 'mexi depois');
    const r = await s.desfaz();
    assert.equal(fs.readFileSync('versionado.txt', 'utf8'), 'original\r\nmudança sua\r\n');
    assert.equal(fs.readFileSync('solto.txt', 'utf8'), 'nunca foi para o Git');
    assert.equal(fs.readFileSync('lf.txt', 'utf8'), 'só\nLF\n');
    assert.equal(fs.readFileSync('muitos/7.txt', 'utf8'), 'arquivo 7\n');
    assert.ok(!fs.existsSync('novo.txt'));
    assert.equal(fs.readFileSync('outro.txt', 'utf8'), 'mexi depois');
    assert.deepEqual(r.pulados, ['outro.txt']);
    assert.deepEqual(s.historico, []);
    assert.equal(Sessao.abre(s.id).historico.length, 0);
    assert.equal(await s.desfaz(), null);
    s.fotos.apaga();
    assert.ok(!fs.existsSync(s.fotos.pasta));
    if (comGit) assert.equal(git('status', '--porcelain').replace(/^AM/m, 'A '), estado, 'o índice do usuário não pode mudar');
  });
}

test('pasta pessoal: não varre, mas edições e desfazer valem para o que o agente editou', async () => {
  process.chdir(os.homedir());
  fs.mkdirSync('Desktop', { recursive: true });
  fs.writeFileSync('Desktop/existia.txt', 'original\r\n');
  fs.writeFileSync('particular.txt', 'não olhe');
  const s = new Sessao();
  api([usa('edit_file', { path: 'Desktop/existia.txt', old_text: 'original', new_text: 'mudado' }), usa('write_file', { path: 'Desktop/novo/a.txt', content: 'x' }), fim()], [fala('ok?'), fim()]);
  await s.turno('x', opcoes());
  api([usa('write_file', { path: 'Desktop/novo/b.txt', content: 'y' }), fim()], [fala('ok?'), fim()]);
  await s.turno('y', opcoes());
  assert.deepEqual((await s.edicoes()).map((e) => [e.path, e.tipo]), [['Desktop/existia.txt', 'M'], ['Desktop/novo/a.txt', 'A'], ['Desktop/novo/b.txt', 'A']]);
  assert.match(await s.diff('Desktop/existia.txt'), /-original[\s\S]*\+mudado/);
  await s.desfaz();
  assert.ok(!fs.existsSync('Desktop/novo/b.txt') && fs.existsSync('Desktop/novo/a.txt'));
  await s.desfaz();
  assert.equal(fs.readFileSync('Desktop/existia.txt', 'utf8'), 'original\r\n');
  assert.ok(!fs.existsSync('Desktop/novo/a.txt') && fs.existsSync('particular.txt'));
  s.fecha();
});

test('desfazer nunca apaga arquivo seu que era grande demais para a foto', async () => {
  fs.writeFileSync('grande.bin', Buffer.alloc(11e6));
  const f = new Fotos(path.join(raiz, 'foto-grande'));
  const antes1 = await f.tira();
  fs.writeFileSync('grande.bin', 'encolheu');
  fs.writeFileSync('novo.txt', 'do agente');
  const r = await f.desfaz(antes1, await f.tira());
  assert.deepEqual(r.feitos, ['novo.txt']);
  assert.ok(fs.existsSync('grande.bin') && !fs.existsSync('novo.txt'));
});

test('foto: arquivo que virou pasta do mesmo nome volta no /undo', async () => {
  fs.mkdirSync('virou'); process.chdir('virou');
  try {
    fs.writeFileSync('a.js', 'um');
    const f = new Fotos(path.join(raiz, 'foto-virou'));
    const antes = await f.tira();
    fs.rmSync('a.js'); fs.mkdirSync('a.js'); fs.writeFileSync('a.js/b.js', 'dois');
    await f.desfaz(antes, await f.tira());
    assert.equal(fs.readFileSync('a.js', 'utf8'), 'um');
  } finally { process.chdir('..'); }
});

test('AGENTS.md velho: o código vale mais nas convenções, dito uma vez e só onde há regras do projeto', () => {
  const frase = "When a repository's documentation and its existing code disagree, follow the conventions used in the existing code, and in your final reply point out each inconsistency you found between the documentation and the code."; // a frase medida: não reescreva
  const vezes = (t) => t.split(frase).length - 1;
  const daqui = process.cwd();
  const suas = path.join(PASTA, 'AGENTS.md');
  const projeto = fs.mkdtempSync(path.join(raiz, 'velho-'));
  fs.mkdirSync(path.join(projeto, '.git'));
  fs.mkdirSync(path.join(projeto, 'api', 'v1'), { recursive: true });
  process.chdir(projeto);
  try {
    fs.mkdirSync(PASTA, { recursive: true });
    fs.writeFileSync(suas, 'REGRA-SUA');
    assert.equal(vezes(regrasDoProjeto()), 0); // as suas regras não descrevem o código de ninguém
    fs.writeFileSync('api/AGENTS.md', 'REGRA-API');
    fs.writeFileSync('api/v1/AGENTS.md', 'REGRA-V1');
    const vistas = new Set();
    const sub = regrasDeSubpasta([path.resolve('api/v1/a.js')], vistas);
    assert.equal(vezes(sub), 1); // sem regras na raiz, vem com as primeiras de subpasta
    assert.ok(sub.indexOf(frase) < sub.indexOf('REGRA-API'));
    assert.match(sub, /REGRA-V1/);
    fs.writeFileSync('AGENTS.md', 'REGRA-RAIZ');
    const tudo = regrasDoProjeto();
    assert.equal(vezes(tudo), 1);
    assert.ok(tudo.indexOf('REGRA-SUA') < tudo.indexOf(frase) && tudo.indexOf(frase) < tudo.indexOf('REGRA-RAIZ'));
    // Só convenção de código: "rode os testes", uma migração anunciada e o que a pessoa pede continuam valendo.
    assert.match(tudo, /rules about how to work, a stated move to a new convention, and whatever the user asks for still apply/);
    assert.equal(vezes(regrasDeSubpasta([path.resolve('api/a.js')], new Set())), 0); // já foi dita no começo
    // Cada arquivo entre as suas tags: os títulos dele não se misturam com os nossos.
    assert.ok(tudo.includes(`<user_instructions file="${suas}">\nREGRA-SUA\n</user_instructions>`), tudo);
    assert.match(tudo, /<project_instructions file="[^\n]*AGENTS\.md">\nREGRA-RAIZ\n<\/project_instructions>$/);
    assert.equal(sub.match(/<project_instructions file="[^\n]*">\nREGRA-(API|V1)\n<\/project_instructions>/g).length, 2);
  } finally { process.chdir(daqui); fs.rmSync(suas, { force: true }); }
});

test('prompt por modelo: o que os guias recomendam para um não vai para os outros', () => {
  const com = (trecho) => ['gpt-6.3-astra', 'gpt-6.2-astra', 'gpt-6.2-sol', 'gpt-6.1-sol', 'gpt-6-astra', 'gpt-6.1-terra', 'gpt-6-luna', 'gpt-5.6'].filter((m) => perfil(m).includes(trecho));
  assert.deepEqual(com('Ask first when a missing decision'), ['gpt-6.3-astra']); // o 6 astra já pergunta demais
  assert.deepEqual(com('or a warning that says to stop is not'), ['gpt-6.3-astra']); // o que insiste demais
  for (const so of ['An interface is complete when', 'In text for other people', 'outline the plan first']) assert.deepEqual(com(so), ['gpt-6.3-astra']);
  assert.deepEqual(com('Add a test when the user asks'), ['gpt-6.2-astra', 'gpt-6.2-sol']);
  assert.deepEqual(com('short, plain paragraphs'), ['gpt-6-astra']);
  assert.deepEqual(com('"help me"'), ['gpt-6.1-sol', 'gpt-6-astra', 'gpt-6.1-terra']);
  assert.equal(perfil('gpt-6.4-astra'), perfil('gpt-6.3-astra')); // o novo herda
  assert.equal(perfil('openai/gpt-6.2-sol'), perfil('gpt-6.2-sol'));
});

test('cada modelo tem prompt; modelo novo herda o da família', () => {
  assert.equal(perfilDe('gpt-6.4-sol'), 'gpt-6.2-sol');
  assert.equal(perfilDe('gpt-7-luna'), 'gpt-6-luna');
  assert.equal(perfilDe('gpt-5.6-terra'), 'gpt-5.6');
  assert.equal(perfilDe('desconhecido'), 'gpt-6.3-astra');
  const todos = ['gpt-6.3-astra', 'gpt-6.2-astra', 'gpt-6.2-sol', 'gpt-6.1-sol', 'gpt-6-astra', 'gpt-6.1-terra', 'gpt-6-luna', 'gpt-5.6-luna'].map((m) => NUCLEO + perfil(m));
  assert.equal(new Set(todos).size, todos.length);
  for (const p of todos) assert.ok(p.length < 5000, 'prompt inchado');
  assert.ok(NUCLEO.includes("check whether the user's latest message is consistent with what you explained and with the repository")); // medida assim, palavra por palavra
  assert.ok(NUCLEO.length <= 2875, 'o núcleo vai para todos os modelos: para acrescentar, corte');
  const { nomes } = new Sessao({ extras: { skills: [{}], memoria: { indice: () => '' } } });
  assert.ok(JSON.stringify(espaco('w', '', nomes)).length < 9700, 'ferramentas inchadas: isso vai em toda requisição');
});

test('no Windows, abrir pelo nome curto da pasta passa a usar o longo, que é o que o Git responde', { skip: process.platform !== 'win32' }, async () => {
  const { execFileSync, spawnSync } = await import('node:child_process');
  const pasta = path.join(fs.realpathSync.native(raiz), 'uma pasta de nome comprido');
  fs.mkdirSync(pasta);
  const curto = execFileSync('cmd', ['/d', '/c', `for %I in ("${pasta}") do @echo %~sI`], { encoding: 'utf8', windowsVerbatimArguments: true }).trim();
  if (!curto.includes('~')) return; // o disco pode estar sem nomes curtos
  const cli = path.join(import.meta.dirname, '../cli.mjs');
  const r = spawnSync(process.execPath, ['--input-type=module', '-e', `process.argv = [process.argv[0], ${JSON.stringify(cli)}, 'logout', '--dir', ${JSON.stringify(curto)}]; process.on('exit', () => console.log('PASTA=' + process.cwd())); await import(${JSON.stringify(new URL('../cli.mjs', import.meta.url).href)});`],
    { encoding: 'utf8', env: { ...process.env, USERPROFILE: path.join(pasta, 'casa'), HOME: path.join(pasta, 'casa') }, windowsHide: true });
  assert.match(r.stdout, /PASTA=.*uma pasta de nome comprido/, r.stderr);
});
