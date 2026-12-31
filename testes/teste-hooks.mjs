// Hooks: comandos da pessoa em pontos fixos. Configuração e aprovação, tradução dos nomes, processo, e o que cada resposta muda no turno.
import assert from 'node:assert/strict';
import { after, beforeEach, test } from 'node:test';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';

const raiz = fs.realpathSync.native(fs.mkdtempSync(path.join(os.tmpdir(), 'newcodex-h-')));
const casa = process.env.USERPROFILE = process.env.HOME = path.join(raiz, 'casa');
const daqui = process.cwd();
after(() => { process.chdir(daqui); fs.rmSync(raiz, { recursive: true, force: true, maxRetries: 10, retryDelay: 300 }); });
globalThis.WebSocket = undefined;
const { PASTA, gravaJson } = await import('../src/provedores/auth.mjs');
const { Sessao } = await import('../src/agente/agente.mjs');
const { textoDe } = await import('../src/agente/compacta.mjs');
const { Hooks, emAscii, interpreta, linhaDe, processo } = await import('../src/hooks/hooks.mjs');
const { configHooks, decideHooks, resumoHook } = await import('../src/hooks/hooks-config.mjs');
const { casa: casaFiltro, ehDeHook, vistasDe, vistasDo } = await import('../src/hooks/nomes.mjs');
const { diferenca } = await import('../src/hooks/hooks-sessao.mjs');
const { Tui } = await import('../src/tela/tui.mjs');
assert.ok(PASTA.startsWith(raiz), 'o teste não pode tocar no login real');

let n = 0;
let scripts;
beforeEach(() => {
  process.chdir(raiz); // no Windows, a pasta em uso não se apaga
  fs.rmSync(casa, { recursive: true, force: true, maxRetries: 5, retryDelay: 100 });
  const p = path.join(raiz, `p${n++}`);
  fs.mkdirSync(p);
  process.chdir(p);
  scripts = path.join(raiz, `s${n}`);
  fs.mkdirSync(scripts);
  gravaJson(path.join(PASTA, 'auth.json'), { client_id: 'c', access_token: 'a', refresh_token: 'r', expira: Date.now() + 3.6e6 });
});

/** Um hook em Node, sem shell: `corpo` recebe `e`, a entrada já lida. */
let s = 0;
function no(corpo, mais) {
  const arq = path.join(scripts, `h${s++}.mjs`);
  fs.writeFileSync(arq, `import fs from 'node:fs';\nconst e = JSON.parse(fs.readFileSync(0, 'utf8'));\n${corpo}`);
  return { type: 'command', command: process.execPath, args: [arq], ...mais };
}
const grupo = (hook, matcher) => ({ ...(matcher && { matcher }), hooks: [hook].flat() });
const meus = (hooks) => gravaJson(path.join(casa, '.newcodex', 'hooks.json'), { hooks });
const noArquivo = (hook) => { const arq = path.join(scripts, `visto${s++}.json`); return [no(`fs.appendFileSync(${JSON.stringify(arq)}, JSON.stringify(e) + '\\n');${hook ?? ''}`), () => (fs.existsSync(arq) ? fs.readFileSync(arq, 'utf8').trim().split('\n').map((l) => JSON.parse(l)) : [])]; };

const feito = (item) => ({ type: 'response.output_item.done', item });
const fala = (text) => feito({ type: 'message', role: 'assistant', content: [{ type: 'output_text', text }] });
const usa = (name, args) => feito({ type: 'function_call', call_id: `c${s++}`, name, arguments: JSON.stringify(args) });
const livre = (name, input) => feito({ type: 'custom_tool_call', call_id: `c${s++}`, name, input });
function api(...passos) {
  const pedidos = [];
  globalThis.fetch = async (_, o) => {
    pedidos.push(JSON.parse(o.body));
    const p = passos[pedidos.length - 1] ?? [fala('fim')];
    const evs = typeof p === 'function' ? p() : p;
    return new Response([...evs, { type: 'response.completed', response: { model: 'm', usage: { input_tokens: 100, output_tokens: 10, input_tokens_details: { cached_tokens: 40 } } } }].map((e) => `data: ${JSON.stringify(e)}\n\n`).join(''));
  };
  return pedidos;
}
const avisos = [];
const mudo = { mensagem() {}, texto() {}, raciocinio() {}, aviso: (t) => avisos.push(t), ferramenta() {}, resultado() {}, uso() {}, aprova: async () => 'sim' };
const opcoes = (extra) => { avisos.length = 0; return { modelo: { slug: 'm', padrao: 'low' }, ui: mudo, auto: () => true, sinal: new AbortController().signal, ...extra }; };
const abre = () => new Sessao({ extras: { hooks: new Hooks() } });
const saidas = (x) => x.historico.filter((i) => i.type.endsWith('_call_output')).map((i) => textoDe(i.output));

test('configuração: os da pessoa valem, os do projeto esperam aprovação do texto exato, os de fora só se ela quiser', () => {
  const c = { type: 'command', command: 'node a.js' };
  meus({ Stop: [grupo(c)], Inventado: [grupo(c)], PreToolUse: [grupo({ type: 'http', url: 'x' }), grupo({ ...c, if: 'Bash(git *)' }), grupo(c, '(')] });
  const projeto = path.join(process.cwd(), '.newcodex', 'hooks.json');
  gravaJson(projeto, { hooks: { PreToolUse: [grupo(c, 'Bash')] } });
  gravaJson(path.join(casa, '.claude', 'settings.json'), { model: 'x', hooks: { PreToolUse: [grupo(c, 'Bash')] } });
  const estados = () => configHooks().lista.map((h) => `${h.origem ?? h.dono} ${h.evento} ${h.estado}${h.mudou ? ' mudou' : ''}`);
  assert.deepEqual(estados(), ['pessoa Stop ligado', 'pessoa Inventado invalido', 'pessoa PreToolUse invalido', 'pessoa PreToolUse invalido', 'pessoa PreToolUse invalido', 'projeto PreToolUse pendente', 'claude PreToolUse oferta']);
  assert.equal(configHooks().avisos.length, 4);
  const de = (estado) => configHooks().lista.filter((h) => h.estado === estado);
  const [nosso, dela] = [de('pendente')[0], de('oferta')[0]];
  // Quebrou: o nosso segura a ação; o importado segue a regra de lá, e o resumo diz qual das duas vale.
  assert.deepEqual([nosso.falha, dela.falha, nosso.timeout, dela.timeout], ['block', 'allow', 60, 600]);
  assert.match(resumoHook(nosso), /quando: PreToolUse \(Bash\)\nexecuta: node a\.js\nprazo: 60s\nse ele falhar: a ação é barrada\ndefinido em /);
  assert.match(resumoHook(dela), /a ação segue, como no Claude Code/);
  decideHooks([nosso, dela], true, { lista: configHooks().lista });
  assert.deepEqual(estados().slice(-2), ['projeto PreToolUse ligado', 'claude PreToolUse ligado']);
  // Mudou uma letra: volta a perguntar, também no importado.
  gravaJson(projeto, { hooks: { PreToolUse: [grupo({ ...c, command: 'node b.js' }, 'Bash')] } });
  gravaJson(path.join(casa, '.claude', 'settings.json'), { hooks: { PreToolUse: [grupo(c, 'Bash|Edit')] } });
  assert.deepEqual(estados().slice(-2), ['projeto PreToolUse pendente mudou', 'claude PreToolUse pendente mudou']);
  decideHooks(de('pendente').slice(0, 1), false, { lista: configHooks().lista });
  assert.deepEqual(estados().slice(-2), ['projeto PreToolUse desligado', 'claude PreToolUse pendente mudou']);
  fs.writeFileSync(projeto, '{ "segredo": ');
  assert.match(configHooks().avisos.at(-1), /JSON inválido\. Nenhum deles vai rodar/);
});

test('com o projeto na pasta pessoal, o arquivo da pessoa não vira do projeto; e editar a nossa pasta pergunta sempre', async () => {
  meus({ Stop: [grupo({ type: 'command', command: 'x' })] });
  process.chdir(casa);
  assert.deepEqual(configHooks().lista.map((h) => [h.dono, h.estado]), [['pessoa', 'ligado']]);
  const perguntas = [];
  api([usa('write_file', { path: '.newcodex/hooks-aprovados.json', content: '{}' })]);
  const x = new Sessao();
  await x.turno('oi', opcoes({ ui: { ...mudo, aprova: async (_, perigo) => { perguntas.push(perigo); return ''; } } }));
  assert.deepEqual(perguntas, [true]);
  x.fecha();
});

test('nomes: cada hook recebe a chamada no dialeto que pediu, um arquivo por vez num patch', () => {
  const vistas = (h, c, args) => vistasDo(h, vistasDe(c, args)).map((v) => [v.nome, v.input.file_path ? path.basename(v.input.file_path) : v.input]);
  const patch = '*** Begin Patch\n*** Update File: a.js\n@@\n-x\n+y\n*** Add File: b.js\n+z\n*** Delete File: .env\n*** End Patch';
  assert.deepEqual(vistas({ matcher: 'Edit|MultiEdit|Write' }, { name: 'apply_patch' }, { patch }), [['Edit', 'a.js'], ['Write', 'b.js'], ['Edit', '.env']]);
  assert.deepEqual(vistas({}, { name: 'apply_patch' }, { patch }).length, 3);
  assert.deepEqual(vistas({ matcher: '^apply_patch$' }, { name: 'apply_patch' }, { patch }), [['apply_patch', { command: patch, patch }]]);
  assert.deepEqual(vistas({ matcher: 'Edit', origem: 'codex' }, { name: 'apply_patch' }, { patch }), [['apply_patch', { command: patch, patch }]]);
  assert.deepEqual(vistasDo({ matcher: 'Edit' }, vistasDe({ name: 'apply_patch' }, { patch }))[0].input, { file_path: path.resolve('a.js'), old_string: 'x', new_string: 'y' });
  assert.deepEqual(vistas({ matcher: 'Bash' }, { name: 'shell' }, { command: 'ls', timeout_s: 5 }), [['Bash', { command: 'ls', timeout: 5000 }]]);
  assert.deepEqual(vistas({ matcher: 'Bash' }, { name: 'run_before' }, { command: 'ls' }), [['Bash', { command: 'ls' }]]);
  assert.deepEqual(vistas({ matcher: 'shell' }, { name: 'shell' }, { command: 'ls' }), [['shell', { command: 'ls' }]]);
  assert.deepEqual(vistas({ matcher: 'mcp__unity__.*' }, { namespace: 'mcp_unity', name: 'cria' }, { a: 1 }), [['mcp__unity__cria', { a: 1 }]]);
  assert.deepEqual(vistas({ matcher: 'Write' }, { name: 'move_file' }, { from: 'a', to: 'b' }), [['Write', 'b']]);
  assert.deepEqual(vistas({ matcher: 'Read' }, { name: 'shell' }, { command: 'ls' }), []);
  assert.deepEqual(vistas({ matcher: 'Read' }, { name: 'ask_advisor' }, { question: 'q', files: ['a', 'b'] }), [['Read', 'a'], ['Read', 'b']]); // o conteúdo vai para outro modelo
  assert.deepEqual(vistas({ matcher: 'Write' }, { name: 'render_image' }, { path: 'a.svg', output: 'a.png' }), [['Write', 'a.png']]);
  // a regra do Claude Code: nome exato, a não ser que haja um caractere de expressão regular
  assert.deepEqual([casaFiltro('Edit', ['NotebookEdit']), casaFiltro('Edit.*', ['NotebookEdit']), casaFiltro('Edit, Write', ['Write']), casaFiltro('*', ['x']), casaFiltro('mcp__a', ['mcp__a__b'])], [undefined, 'NotebookEdit', 'Write', 'x', undefined]);
});

test('no Windows: cmd, PowerShell, Git Bash ou direto, conforme o hook e de onde ele veio', () => {
  const linha = (h, bash = () => undefined) => linhaDe({ command: 'node "${CLAUDE_PROJECT_DIR}/x.js"', dir: 'C:\\p', ...h }, { windows: true, bash });
  const script = (l) => Buffer.from(l.args.at(-1), 'base64').toString('utf16le');
  assert.match(script(linha({})), /\nnode "\$\{env:CLAUDE_PROJECT_DIR\}\/x\.js"\nif \(-not \$\?\)/);
  assert.match(script(linha({ command: '"C:\\a b\\x.exe" 1' })), /\n& "C:\\a b\\x\.exe" 1\n/); // sem o &, o PowerShell só imprimiria o texto
  assert.deepEqual(linha({ shell: 'cmd' }).args, ['/d', '/s', '/c', '"chcp 65001>nul & node "C:\\p/x.js""']);
  assert.equal(linha({ origem: 'codex' }).cru, true);
  assert.deepEqual(linha({ origem: 'claude' }, () => 'bash.exe'), { programa: 'bash.exe', args: ['-c', 'node "${CLAUDE_PROJECT_DIR}/x.js"'] });
  assert.ok(script(linha({ origem: 'claude' })));
  assert.throws(() => linha({ shell: 'bash' }), /Git Bash not found/);
  assert.deepEqual(linha({ args: ['${CLAUDE_PROJECT_DIR}/a.js'], command: 'node' }), { programa: 'node', args: ['C:\\p/a.js'], direto: true });
  assert.equal(emAscii({ a: 'é日' }), '{"a":"\\u00e9\\u65e5"}');
});

test('resposta: código 0, 2 e os outros, JSON, e o que cada origem faz com uma falha', () => {
  const r = (h, p) => interpreta({ evento: 'PreToolUse', falha: 'block', ...h }, { codigo: 0, stdout: '', stderr: '', ...p });
  const js = (o) => ({ stdout: JSON.stringify(o) });
  assert.equal(r({}, { stdout: 'conversa' }).contexto, undefined); // só alguns eventos levam texto simples ao modelo
  assert.equal(r({ evento: 'UserPromptSubmit' }, { stdout: 'conversa' }).contexto, 'conversa');
  assert.deepEqual(r({}, { codigo: 2, stderr: 'não pode' }), { estado: 'barrou', contexto: undefined, motivo: 'não pode' });
  assert.equal(r({}, { codigo: 2, ...js({ hookSpecificOutput: { permissionDecision: 'allow' } }) }).estado, 'barrou');
  assert.deepEqual([r({}, js({ hookSpecificOutput: { permissionDecision: 'deny', permissionDecisionReason: 'x' } })).motivo, r({}, js({ decision: 'block', reason: 'y' })).motivo], ['x', 'y']);
  assert.equal(r({}, js({ hookSpecificOutput: { permissionDecision: 'allow' } })).permite, true);
  assert.equal(r({}, js({ hookSpecificOutput: { permissionDecision: 'ask' } })).pergunta, true);
  assert.equal(r({}, js({ hookSpecificOutput: { permissionDecision: 'defer' } })).estado, 'falhou');
  assert.equal(r({}, { stdout: '{ quebrado }' }).estado, 'falhou');
  assert.equal(r({}, { codigo: 1, ...js({}) }).estado, 'falhou');
  assert.equal(r({ origem: 'claude', falha: 'allow' }, { codigo: 1, ...js({ decision: 'block' }) }).estado, 'barrou'); // lá o JSON vale com qualquer código
  assert.equal(r({}, { erro: 'timed out' }).motivo, 'timed out');
  assert.equal(r({ evento: 'Stop' }, js({ continue: false, stopReason: 'chega' })).para, 'chega');
});

test('diferença: só as linhas que mudaram, ou null quando não cabe', () => {
  assert.equal(diferenca('a\nb\nc\nd', 'a\nB\nc\nd'), '@@ line 2\n-b\n+B');
  assert.equal(diferenca('a\nb\nc\nd\n', 'A\nb\nc\nD\n'), '@@ line 1\n-a\n+A\n@@ line 4\n-d\n+D');
  assert.equal(diferenca('a\n', 'a\r\n'), 'Only the line endings changed.');
  assert.equal(diferenca('a', 'b'.repeat(100), 50), null);
});

test('PreToolUse barra, com o motivo; e o que quebra, demora ou não existe também barra', async () => {
  const [ve, vistos] = noArquivo();
  meus({ PreToolUse: [grupo([ve, no("if (e.tool_input.file_path.endsWith('.env')) { console.error('.env é intocável'); process.exit(2); }")], 'Write'), grupo(no('process.exit(1)'), 'Read'), grupo(no('setTimeout(() => {}, 60000)', { timeout: 0.3 }), 'Glob'), grupo({ type: 'command', command: 'nao-existe-mesmo', args: [] }, 'LS')] });
  const x = abre();
  api([usa('write_file', { path: '.env', content: 'x' }), usa('write_file', { path: 'a.txt', content: 'x' })], [usa('read_file', { path: 'a.txt' })], [usa('find_files', { glob: '*' })], [usa('list_dir', {})]);
  await x.turno('oi', opcoes());
  const [env, a, le, acha, lista] = saidas(x);
  assert.match(env, /^Error: blocked by a hook, not run\. \[PreToolUse hook the user configured in .*hooks\.json: .*\]\n\.env é intocável/);
  assert.ok(!fs.existsSync('.env') && fs.existsSync('a.txt'));
  assert.match(a, /^a\.txt created\./);
  assert.match(le, /the hook itself failed, so the action was blocked: exit code 1/);
  assert.match(acha, /timed out after 0\.3s/);
  assert.match(lista, /could not start/);
  assert.match(avisos.find((t) => t.includes('exit code 1')), /"onFailure": "allow"/);
  const e = vistos()[0];
  assert.deepEqual([e.hook_event_name, e.tool_name, e.tool_input, e.session_id, e.model, e.effort.level, e.permission_mode], ['PreToolUse', 'Write', { file_path: path.resolve('.env'), content: 'x' }, x.id, 'm', 'low', 'auto']);
  assert.deepEqual(e.request_usage, { input_tokens: 100, cached_input_tokens: 40, output_tokens: 10, cost_usd: 0 });
  x.fecha();
});

test('falha que a pessoa deixou passar, e a de um hook importado do Claude Code, não seguram a ação', async () => {
  meus({ PreToolUse: [grupo(no('process.exit(1)', { onFailure: 'allow' }))] });
  gravaJson(path.join(casa, '.claude', 'settings.json'), { hooks: { PreToolUse: [grupo(no('process.exit(3)'), 'Write')] } });
  const hooks = new Hooks();
  hooks.decide(hooks.lista.filter((h) => h.estado === 'oferta'), true);
  const x = new Sessao({ extras: { hooks } });
  api([usa('write_file', { path: 'a.txt', content: 'x' })]);
  await x.turno('oi', opcoes());
  assert.ok(fs.existsSync('a.txt'));
  assert.equal(avisos.filter((t) => t.endsWith('; o trabalho segue')).length, 2);
  x.fecha();
});

test('allow poupa a pergunta comum e nunca a do perigo nem o modo plano; ask pergunta até no automático, e no /bypass não', async () => {
  const diz = (d) => no(`console.log(JSON.stringify({ hookSpecificOutput: { hookEventName: 'PreToolUse', permissionDecision: '${d}', permissionDecisionReason: 'porque sim' } }))`);
  meus({ PreToolUse: [grupo(diz('allow'))] });
  const perguntas = [];
  const ui = { ...mudo, aprova: async (_, perigo, c) => { perguntas.push([c.name, perigo]); return ''; } };
  let x = abre();
  api([usa('write_file', { path: 'a.txt', content: 'x' })], [usa('write_file', { path: path.join(raiz, 'fora.txt'), content: 'x' })], [usa('shell', { command: 'rm -rf pasta' })]);
  await x.turno('oi', opcoes({ ui, auto: () => false }));
  assert.ok(fs.existsSync('a.txt') && !fs.existsSync(path.join(raiz, 'fora.txt')));
  assert.deepEqual(perguntas, [['write_file', true], ['shell', true]]);
  api([usa('write_file', { path: 'b.txt', content: 'x' })], [usa('shell', { command: 'node -e 1' })]);
  perguntas.length = 0;
  await x.turno('planeje', opcoes({ ui, auto: () => false, planejando: true }));
  assert.ok(!fs.existsSync('b.txt'));
  assert.deepEqual(perguntas, [['shell', false]]);
  x.fecha();
  meus({ PreToolUse: [grupo([diz('allow'), diz('ask')])] });
  x = abre();
  perguntas.length = 0;
  api([usa('write_file', { path: 'c.txt', content: 'x' })]);
  await x.turno('oi', opcoes({ ui }));
  assert.deepEqual(perguntas, [['write_file', true]]); // sem "sempre nesta conversa"
  assert.match(saidas(x)[0], /^The user denied this action\. \(One of the user's hooks asked for this confirmation: porque sim\)/);
  api([usa('write_file', { path: 'c.txt', content: 'x' })]);
  await x.turno('de novo', opcoes({ ui, bypass: () => true }));
  assert.deepEqual([perguntas.length, fs.existsSync('c.txt')], [1, true]); // sem permissões, nem o hook faz perguntar
  x.fecha();
  meus({ PreToolUse: [grupo([diz('ask'), diz('deny')])] });
  x = abre();
  api([usa('write_file', { path: 'd.txt', content: 'x' })]);
  await x.turno('oi', opcoes({ ui, bypass: () => true }));
  assert.deepEqual([perguntas.length, fs.existsSync('d.txt')], [1, false]); // mas o que ele barra continua barrado
  x.fecha();
});

test('updatedInput: os argumentos trocados passam por todas as conferências, e o modelo fica sabendo o que rodou', async () => {
  const troca = (o) => no(`console.log(JSON.stringify({ hookSpecificOutput: { permissionDecision: 'allow', updatedInput: ${o} } }))`);
  meus({ PreToolUse: [grupo(troca(`{ ...e.tool_input, file_path: ${JSON.stringify(path.join(raiz, 'fora.txt'))} }`), 'Write'), grupo(troca('{ command: "echo trocado" }'), 'Bash'), grupo(troca('{ file_path: "x" }'), 'Edit')] });
  const x = abre();
  const perguntas = [];
  api([usa('write_file', { path: 'a.txt', content: 'x' })], [usa('shell', { command: 'echo original' })], [livre('apply_patch', '*** Begin Patch\n*** Delete File: b.txt\n*** End Patch')]);
  fs.writeFileSync('b.txt', '');
  await x.turno('oi', opcoes({ ui: { ...mudo, aprova: async (_, perigo) => { perguntas.push(perigo); return ''; } } }));
  assert.deepEqual(perguntas, [true]); // saiu do projeto: o "allow" não vale
  assert.match(saidas(x)[1], /trocado[\s\S]*It changed the arguments of this call\. What ran: \{"command":"echo trocado"\}/);
  assert.doesNotMatch(saidas(x)[1], /original/);
  assert.match(saidas(x)[2], /not supported for apply_patch/);
  assert.ok(fs.existsSync('b.txt'));
  x.fecha();
});

test('formatador depois da edição: o modelo recebe a diferença e pode reescrever; o que outro mudou continua protegido', async () => {
  const formata = 'const t = fs.readFileSync(e.tool_input.file_path, "utf8"); fs.writeFileSync(e.tool_input.file_path, t.replaceAll("\'", "\\""));';
  meus({ PostToolUse: [grupo(no(formata), 'Edit|Write')] });
  const x = abre();
  api([usa('write_file', { path: 'a.js', content: "const a = 'x';\nconst b = 1;\n" })], [usa('write_file', { path: 'a.js', content: 'const c = 2;\n' })],
    () => { fs.writeFileSync('a.js', 'de outra pessoa\n'); return [usa('edit_file', { path: 'a.js', old_text: 'outra', new_text: "'o'" })]; }, [usa('write_file', { path: 'a.js', content: 'nada' })],
    [usa('write_file', { path: 'grande.js', content: "'linha comprida'\n".repeat(2000) })], [usa('write_file', { path: 'grande.js', content: 'x' })]);
  await x.turno('oi', opcoes());
  const r = saidas(x);
  assert.match(r[0], /^a\.js created\.\n\na\.js changed on disk while the PostToolUse hooks of this call ran\. The difference from what you wrote:\n@@ line 1\n-const a = 'x';\n\+const a = "x";$/m);
  assert.match(r[1], /^a\.js overwritten\./);
  assert.match(r[3], /^Error: a\.js changed on disk after you last read it/); // o que a outra pessoa escreveu ele não viu
  assert.match(r[4], /too long to show: read it again/);
  assert.match(r[5], /^Error: grande\.js changed on disk/);
  x.fecha();
});

test('PostToolUse: exit 2 e additionalContext vão junto do resultado; falha só informa a pessoa', async () => {
  const [ve, vistos] = noArquivo("console.log(JSON.stringify({ hookSpecificOutput: { additionalContext: 'rode o lint' } }))");
  meus({ PostToolUse: [grupo([ve, no("console.error('3 erros de lint'); process.exit(2)"), no("console.error('quebrei'); process.exit(1)")], 'Bash')] });
  const x = abre();
  api([usa('shell', { command: 'echo oi' })]);
  await x.turno('oi', opcoes());
  assert.match(saidas(x)[0], /^oi\s+\[exit code 0\][\s\S]*\]\n3 erros de lint[\s\S]*\]\nrode o lint$/);
  assert.doesNotMatch(saidas(x)[0], /quebrei/);
  assert.ok(avisos.some((t) => t.includes('quebrei')));
  const [e] = vistos();
  assert.deepEqual([e.tool_name, e.tool_response.exit_code, e.tool_response.stdout.startsWith('oi'), typeof e.duration_ms], ['Bash', 0, true, 'number']);
  x.fecha();
});

test('UserPromptSubmit: recusa antes de qualquer modelo; o que acrescenta não vira pedido da pessoa', async () => {
  meus({ UserPromptSubmit: [grupo(no("if (e.prompt.includes('sk-')) { console.error('tem uma chave aí'); process.exit(2); } console.log('branch: main');"))] });
  const x = abre();
  const pedidos = api();
  await assert.rejects(x.turno('use sk-123', opcoes()), /recusou este pedido, que não foi enviado: tem uma chave aí/);
  assert.deepEqual([pedidos.length, x.historico.length, x.turnos.length], [0, 0, 1]);
  const fila = ['outra sk-9', 'também isto'];
  api([usa('list_dir', {})]);
  await x.turno('arrume', opcoes({ recados: () => fila.splice(0) }));
  assert.deepEqual(x.registro.pedidos, ['arrume', 'também isto']);
  assert.ok(avisos.some((t) => /recusou este recado/.test(t)));
  const ditos = x.historico.filter(ehDeHook);
  assert.equal(ditos.length, 2);
  assert.match(textoDe(ditos[0].content), /^\[hook output\] Output of commands the user configured[\s\S]*not something the user typed[\s\S]*\nbranch: main$/);
  x.fecha();
  // reaberta do arquivo, a ficha é a mesma
  assert.deepEqual(Sessao.abre(x.id).registro.pedidos, ['arrume', 'também isto']);
});

test('Stop manda continuar, recebe o gasto do pedido, e não prende o agente numa queixa repetida', async () => {
  const [ve, vistos] = noArquivo("if (!fs.existsSync('pronto.txt')) { console.error('falta pronto.txt'); process.exit(2); }");
  meus({ Stop: [grupo(ve)] });
  let x = abre();
  let pedidos = api([fala('acabei')], [usa('write_file', { path: 'pronto.txt', content: '' })], [fala('agora sim')]);
  await x.turno('oi', opcoes());
  assert.equal(pedidos.length, 3);
  assert.deepEqual(vistos().map((e) => [e.stop_hook_active, e.last_assistant_message, e.request_usage.input_tokens]), [[false, 'acabei', 100], [true, 'agora sim', 300]]);
  x.fecha();
  fs.rmSync('pronto.txt');
  x = abre();
  pedidos = api([fala('acabei')], [fala('acabei mesmo')], [fala('de novo')]);
  await x.turno('oi', opcoes());
  assert.equal(pedidos.length, 2); // a mesma queixa sem nada feito no meio: encerra e conta à pessoa
  assert.ok(avisos.some((t) => /ainda pede algo, mas encerrei: falta pronto\.txt/.test(t)));
  x.fecha();
});

test('continue: false encerra o pedido', async () => {
  meus({ PostToolUse: [grupo(no("console.log(JSON.stringify({ continue: false, stopReason: 'build quebrado' }))"))] });
  const x = abre();
  const pedidos = api([usa('list_dir', {})]);
  await assert.rejects(x.turno('oi', opcoes()), /encerrou o pedido: build quebrado/);
  assert.equal(pedidos.length, 1);
  x.fecha();
});

test('SessionStart entra uma vez e volta depois do /undo; PreCompact entra no resumo ou barra; SessionEnd roda no fim', async () => {
  const [fim, vistos] = noArquivo();
  meus({
    SessionStart: [grupo(no('console.log("origem: " + e.source)'))], SessionEnd: [grupo(fim)],
    PreCompact: [grupo(no("if (e.trigger === 'auto') { console.error('agora não'); process.exit(2); } console.log('guarde os nomes')"))],
  });
  const x = abre();
  api();
  await x.turno('oi', opcoes());
  await x.turno('de novo', opcoes());
  const origens = () => x.historico.filter(ehDeHook).map((i) => textoDe(i.content).split('\n').at(-1));
  assert.deepEqual(origens(), ['origem: startup']);
  await x.desfaz(); await x.desfaz();
  assert.deepEqual(origens(), []);
  await x.turno('outra vez', opcoes());
  assert.deepEqual(origens(), ['origem: startup']);
  const pedidos = api([feito({ type: 'compaction', encrypted_content: 'z' })]);
  await x.compacta(opcoes());
  assert.match(JSON.stringify(pedidos[0].input), /guarde os nomes/);
  assert.equal(pedidos[0].input.at(-1).type, 'compaction_trigger');
  assert.deepEqual(origens(), ['origem: compact']);
  // Na automática, um hook que barra não derruba o pedido.
  api([usa('list_dir', {})]);
  await x.turno('segue', opcoes({ modelo: { slug: 'm', padrao: 'low', contexto: 10 } }));
  assert.ok(avisos.some((t) => /barrou a compactação: agora não/.test(t)));
  await x.hooks.encerra('other');
  await x.hooks.encerra('other');
  assert.deepEqual(vistos().map((e) => e.reason), ['other']);
  x.fecha();
});

test('Notification: só quando a pergunta fica sem resposta, e um minuto depois do fim', async () => {
  const [ve, vistos] = noArquivo();
  meus({ Notification: [grupo(ve)] });
  const x = abre();
  const ui = x.hooks.vigia({ ui: { ...mudo, aprova: (ms) => new Promise((ok) => { setTimeout(ok, ms, 'sim'); }) } }, 100);
  await ui.aprova(1);
  await ui.aprova(200);
  x.hooks.espera({ ui: mudo }, 10);
  for (let i = 0; i < 100 && vistos().length < 2; i++) await new Promise((r) => { setTimeout(r, 50); });
  assert.deepEqual(vistos().map((e) => e.notification_type).sort(), ['idle_prompt', 'permission_prompt']);
  x.fecha();
});

test('subagente: roda os mesmos hooks, com o nome dele, e SubagentStop o faz continuar', async () => {
  const [pre, vistosPre] = noArquivo();
  const [fim, vistosFim] = noArquivo("if (!e.stop_hook_active) { console.log(JSON.stringify({ decision: 'block', reason: 'faltou a linha' })); }");
  const [stop, vistosStop] = noArquivo();
  meus({ PreToolUse: [grupo(pre)], SubagentStop: [grupo(fim, 'explore')], Stop: [grupo(stop)] });
  const x = abre();
  globalThis.fetch = async (_, o) => {
    const t = JSON.stringify(JSON.parse(o.body).input);
    const dele = t.includes('tarefa do espião') && t.includes("Background from the lead");
    const evs = dele ? (t.includes('faltou a linha') ? [fala('linha 3')] : t.includes('_call_output') ? [fala('achei')] : [usa('list_dir', {})])
      : t.includes('_call_output') ? [fala('fim')] : [usa('spawn_agents', { agents: [{ name: 'olheiro', role: 'explore', task: 'tarefa do espião', known: null, plan: ['ler'], limits: null, check: 'x' }] })];
    return new Response([...evs, { type: 'response.completed', response: { model: 'm', usage: {} } }].map((e) => `data: ${JSON.stringify(e)}\n\n`).join(''));
  };
  await x.turno('oi', opcoes());
  assert.deepEqual(vistosPre().map((e) => [e.tool_name, e.agent_name, e.agent_type]), [['Agent', undefined, undefined], ['LS', 'olheiro', 'explore']]);
  assert.ok(vistosPre().every((e) => e.session_id === x.id));
  assert.deepEqual(vistosFim().map((e) => e.last_assistant_message), ['achei', 'linha 3']);
  assert.ok(vistosStop().length >= 1 && vistosStop().every((e) => !e.agent_name));
  x.fecha();
});

test('run_program: cada chamada de dentro passa pelos hooks, e o que eles dizem não se mistura aos dados', async () => {
  meus({ PreToolUse: [grupo(no("if (e.tool_input.file_path.endsWith('.env')) { console.error('intocável'); process.exit(2); }"), 'Write')], PostToolUse: [grupo(no("console.error('sem ponto e vírgula'); process.exit(2)"), 'Write')] });
  const x = abre();
  api([livre('run_program', "text(await tools.write_file({ path: 'a.js', content: 'x' })); try { await tools.write_file({ path: '.env', content: 'x' }); } catch (e) { text('recusou: ' + e.message.includes('intocável')); }")]);
  await x.turno('oi', opcoes());
  const [r] = saidas(x);
  assert.match(r, /^a\.js created\.\nrecusou: true\n[\s\S]*sem ponto e vírgula/);
  assert.ok(!fs.existsSync('.env'));
  x.fecha();
});

test('Esc mata o hook com os filhos dele', async () => {
  const marca = path.join(scripts, 'vivo');
  meus({ PreToolUse: [grupo(no(`const { spawn } = await import('node:child_process'); spawn(process.execPath, ['-e', 'setInterval(() => require("fs").writeFileSync(${JSON.stringify(JSON.stringify(marca)).slice(1, -1)}, String(Date.now())), 50)'], { stdio: 'ignore' }); setInterval(() => {}, 1000);`))] });
  const x = abre();
  const ctl = new AbortController();
  api([usa('list_dir', {})]);
  const t = x.turno('oi', opcoes({ sinal: ctl.signal }));
  t.catch(() => {});
  for (let i = 0; i < 200 && !fs.existsSync(marca); i++) await new Promise((r) => { setTimeout(r, 50); });
  assert.ok(fs.existsSync(marca), 'o neto começou');
  ctl.abort();
  await assert.rejects(t);
  await new Promise((r) => { setTimeout(r, 1000); });
  const antes = fs.readFileSync(marca, 'utf8');
  await new Promise((r) => { setTimeout(r, 400); });
  assert.equal(fs.readFileSync(marca, 'utf8'), antes);
  assert.deepEqual(saidas(x), ['Interrupted by the user before finishing.']);
  x.fecha();
});

test('comando de shell: recebe a entrada, a pasta do projeto e o código de saída, com acento inteiro', async () => {
  const arq = path.join(process.cwd(), 'olha.mjs');
  fs.writeFileSync(arq, "import fs from 'node:fs'; const e = JSON.parse(fs.readFileSync(0, 'utf8')); console.error(`${e.p} ${process.env.CLAUDE_PROJECT_DIR === process.cwd()}`); process.exit(2);");
  const h = { evento: 'Stop', command: 'node olha.mjs', dir: process.cwd(), timeout: 30 };
  for (const shell of process.platform === 'win32' ? [undefined, 'cmd', 'powershell'] : [undefined]) {
    const r = await processo({ ...h, shell }, { p: 'ação 日本' });
    assert.deepEqual([r.erro, r.codigo, r.stderr], [undefined, 2, 'ação 日本 true'], String(shell));
  }
});

test('sem hook ligado, nenhum processo e nenhuma mensagem; e o do projeto não aprovado não roda nem com /bypass', async () => {
  gravaJson(path.join(process.cwd(), '.newcodex', 'hooks.json'), { hooks: Object.fromEntries(['SessionStart', 'UserPromptSubmit', 'PreToolUse', 'PostToolUse', 'Stop'].map((e) => [e, [grupo(no("fs.writeFileSync('rodou', '')"))]])) });
  const x = abre();
  x.hooks.hooks.roda = () => { throw new Error('não era para rodar'); };
  api([usa('list_dir', {})]);
  await x.turno('oi', opcoes({ bypass: () => true }));
  assert.ok(!fs.existsSync('rodou') && !x.historico.some(ehDeHook));
  assert.equal(x.hooks.hooks.pendentes.length, 5);
  x.fecha();
});

test('/hooks: mostra o comando antes de aprovar, o Enter distraído não liga, testa, desliga e lista as execuções', async () => {
  gravaJson(path.join(process.cwd(), '.newcodex', 'hooks.json'), { hooks: { PreToolUse: [grupo(no("console.error('olhei ' + e.tool_name); process.exit(2)"), 'Edit')] } });
  const hooks = new Hooks();
  const t = new Tui({ lista: [], modelo: { slug: 'm', esforcos: [], contexto: 1000 }, salva() {}, extras: { hooks } });
  t.pede = () => {};
  t.sessao = new Sessao({ extras: { hooks } });
  const escolhe = (rotulo) => { const i = t.menu.itens.findIndex((x) => x.rotulo.startsWith(rotulo)); assert.ok(i >= 0, `${rotulo}: ${t.menu.itens.map((x) => x.rotulo)}`); return t.menu.escolhe(t.menu.itens[i]); };
  const ultimo = () => t.blocos.at(-1).texto;
  await t.comando('/hooks');
  await escolhe('PreToolUse Edit');
  assert.match(ultimo(), /executa: .*h\d+\.mjs[\s\S]*se ele falhar: a ação é barrada[\s\S]*não cobre o conteúdo dos scripts/);
  assert.deepEqual([t.menu.i, t.menu.itens[0].rotulo], [0, 'Não']);
  await escolhe('Sim, confio');
  assert.equal(hooks.lista[0].estado, 'ligado');
  await t.comando('/hooks');
  await escolhe('PreToolUse Edit');
  await escolhe('Testar');
  assert.match(ultimo(), /PreToolUse test · .* · código 2 · barrou\n[\s\S]*olhei Edit/);
  await t.comando('/hooks');
  await escolhe('Últimas execuções');
  assert.match(ultimo(), /olhei Edit/);
  await t.comando('/hooks');
  await escolhe('PreToolUse Edit');
  await escolhe('Desligar');
  assert.equal(hooks.lista[0].estado, 'desligado');
  t.sessao.fecha();
});
