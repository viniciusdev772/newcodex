// Tira de src/ o que o app Android usa como dado: prompts, ferramentas e a lista de comandos perigosos. O Gradle roda isto a cada build,
// então mudar um prompt aqui já vale lá. Nada é copiado à mão.
// node exporta.mjs <dados.json> [igualdade.json]: o segundo tem respostas do JavaScript, para os testes conferirem o Kotlin contra elas.
import fs from 'node:fs';
import path from 'node:path';
import '../src/agente/agente.mjs'; // primeiro: é ele que junta as ferramentas, e os módulos se importam em círculo
import { CODIGO_VALE } from '../src/agente/harness.mjs';
import { RESUMIR, Registro, estima, transcreve } from '../src/agente/compacta.mjs';
import { NUCLEO, PERFIL, PERFIS, perfil } from '../src/agente/prompts.mjs';
import { FERRAMENTAS, PERIGOS, espaco, limpa, perigoso } from '../src/ferramentas/ferramentas.mjs';
import * as patch from '../src/ferramentas/patch.mjs';
import { achata, paraLa } from '../src/provedores/openrouter.mjs';
import { VERSAO } from '../src/versao.mjs';

const NOMES = ['read_file', 'list_dir', 'find_files', 'search', 'apply_patch', 'edit_file', 'write_file', 'move_file', 'copy_file', 'delete_file', 'shell', 'update_plan'];
/** Ferramentas que só existem no computador: a linha do prompt que manda usar uma delas sai, como já acontece com os subagentes. */
const FORA = ['run_program', 'background_command'];

/** Troca que falha alto: se o prompt de src/ mudar, o build para aqui em vez de levar o texto errado para o celular. */
function troca(texto, de, para) {
  if (!texto.includes(de)) throw new Error(`exporta.mjs: o texto de src/ mudou e não tem mais: ${de}`);
  return texto.replace(de, () => para);
}

let nucleo = NUCLEO.split('\n').filter((l) => !FORA.some((n) => l.includes(n))).join('\n');
nucleo = troca(nucleo, "working in the user's terminal, on their real files.", "working on the user's Android phone, on their real files.");
nucleo = troca(nucleo, '\n- Use update_plan only', '\n- Request independent reads and searches together in one step.\n- Use update_plan only');
nucleo = troca(nucleo, 'in plain text for a terminal.', 'in simple Markdown for a phone screen: short paragraphs, no wide tables.');
nucleo = nucleo.slice(0, nucleo.indexOf('\nFiles you create are already on'));

// O que muda no celular: a expressão roda em RE2 (tempo linear, nunca trava) e o shell é o do Android.
const F = structuredClone(Object.fromEntries(NOMES.map((n) => { const { descricao, parametros, obrigatorios, livre, le, edita } = FERRAMENTAS[n]; return [n, { descricao, parametros, obrigatorios, livre, le, edita }]; })));
F.search.descricao = troca(F.search.descricao, 'a JavaScript regex', 'an RE2 regex (no lookaround or backreferences)');
F.shell.descricao = "Run a command with Android's sh in the project directory. Only the system's own tools exist (toybox: ls, grep, sed, find, tar...): there is no git, node, python or package manager. No stdin. It is killed after timeout_s (default 120, max 3600).";
delete F.shell.parametros.background;

const doApp = Object.fromEntries(Object.entries(F).map(([n, f]) => [n, { ...FERRAMENTAS[n], ...f }]));
const original = { ...FERRAMENTAS };
Object.assign(FERRAMENTAS, doApp); // espaco() e achata() leem daqui
const conjunto = espaco('workspace', 'Read, search, edit and run things in the user project.', NOMES);
const { planas } = achata([conjunto]);
Object.assign(FERRAMENTAS, original);

const dados = {
  versao: VERSAO, nucleo, perfil: PERFIL, perfis: PERFIS, resumir: RESUMIR, codigoVale: CODIGO_VALE,
  perigos: PERIGOS.map((r) => ({ expressao: r.source, i: r.flags.includes('i'), m: r.flags.includes('m') })),
  ferramentas: Object.fromEntries(Object.entries(F).map(([n, f]) => [n, { le: Boolean(f.le), edita: Boolean(f.edita), livre: f.livre ?? null,
    obrigatorios: f.obrigatorios ?? [], tipos: Object.fromEntries(Object.entries(f.parametros ?? {}).map(([k, v]) => [k, v.type])) }])),
  chatgpt: conjunto, openrouter: planas,
};
const grava = (arquivo, o) => { fs.mkdirSync(path.dirname(arquivo), { recursive: true }); fs.writeFileSync(arquivo, JSON.stringify(o)); };
const [, , saida, provas] = process.argv;
grava(saida, dados);

if (provas) {
  const msg = (role, content) => ({ type: 'message', role, content });
  const chama = (id, name, args) => ({ type: 'function_call', call_id: id, name, namespace: 'workspace', arguments: typeof args === 'string' ? args : JSON.stringify(args) });
  const volta = (id, output) => ({ type: 'function_call_output', call_id: id, output });
  const conversa = [
    msg('developer', 'instruções'), msg('user', 'deixe o carrinho salvo\r\ncom acento: ação 🎮'),
    { type: 'reasoning', id: 'r1', summary: [], de: 'x/y' }, { type: 'reasoning', id: 'r2', summary: [], de: 'outro/z' },
    chama('1', 'read_file', { path: 'a.js' }), volta('1', 'const a = 1;'),
    msg('developer', '[harness] um aviso no meio'),
    { type: 'custom_tool_call', call_id: '2', name: 'apply_patch', namespace: 'workspace', input: '*** Begin Patch\n*** Add File: b.js\n+oi\n*** Update File: a.js\n*** Move to: c.js\n-const a = 1;\n+const a = 2;\n*** End Patch' }, { type: 'custom_tool_call_output', call_id: '2', output: 'Applied:\nA b.js' },
    chama('3', 'shell', { command: 'ls   -la\n| wc' }), volta('3', 'um\ndois\ntres\nquatro\ncinco\n[exit code 0]'),
    chama('4', 'shell', { command: 'rm -r x' }), volta('4', 'The user denied this action. They said: não apague'),
    chama('5', 'edit_file', '{quebrado'), volta('5', 'Error: JSON'),
    chama('6', 'write_file', { path: 'n.txt', content: 'x' }), volta('6', 'n.txt created.'),
    chama('7', 'edit_file', { path: 'n.txt', old_text: 'x', new_text: 'y' }), volta('7', 'n.txt: 1 replacement(s).'),
    chama('8', 'move_file', { from: 'n.txt', to: 'm.txt' }), volta('8', 'n.txt -> m.txt'),
    chama('9', 'update_plan', { note: 'decidi X', steps: [{ step: 'um', status: 'completed' }, { step: 'dois', status: 'in_progress' }] }), volta('9', 'Plan updated.'),
    msg('assistant', [{ type: 'output_text', text: 'Pronto. '.repeat(300), annotations: [] }]),
    msg('user', [{ type: 'input_text', text: 'veja' }, { type: 'input_image', image_url: 'data:image/png;base64,AA' }]),
  ];
  const registro = new Registro();
  for (const i of conversa) registro.anota(i);
  registro.tarefa = 0;
  const comandos = ['rm -rf /', 'rm -r x', 'rm x', 'ls -la', 'RM -F a', 'git push --force', 'git push', 'git reset --hard HEAD~1', 'git checkout -- .', 'git status', 'kill 123', 'kill -l', 'echo a\nkill 9', 'killall x',
    'reboot', 'dd if=/dev/zero of=a', 'find . -name a', 'sed -i s/a/b/ c', 'DROP TABLE x', 'npm publish', 'npm test', 'rmdir a', 'rm --recursive a', 'cat a; rm -fr b', 'git clean -fd', 'git stash drop', 'echo "rm -rf"'];
  const base = 'class A {\n  um() {\n    x = 1;\n  }\n  dois() {\n    x = 1;\n  }\n}\n';
  const p = (corpo) => `*** Begin Patch\n*** Update File: a\n${corpo}\n*** End Patch`;
  const remendos = [[base, p('@@ dois() {\n-    x = 1;\n+    x = 2;')], [base, p('-    x = 1;\n+    x = 2;')], [base, p(' um() {\n-x = 1;\n+    y = 3;')], [base.replaceAll('\n', '\r\n'), p('@@ um() {\n-    x = 1;\n+    x = 9;')],
    [base, p('+fim')], [base, p('-nada\n+a')], [base, p('-    x = 1;\n+    x = 5;\n*** End of File')], [base, p('@@ class A {\n@@   dois() {\n     x = 1;\n+    z = 0;')], ['', p('+so isto')], ['sem fim', p('-sem fim\n+com fim')]];
  const tenta = (f) => { try { return f(); } catch { return null; } };
  const globs = ['**/*.js', '*.js', 'src/**', 'src/**/*.{js,ts}', '**/a?.md', 'src/[ab]/*.js', 'docs/*', '**', 'src/**/teste/*.js'];
  const nomes = ['a.js', 'src/a.js', 'src/a/b.js', 'src/a/teste/c.js', 'src/c/d.ts', 'docs/ab.md', 'docs/x/y.md', 'ab.md', 'src/teste/z.js'];
  grava(provas, {
    conversa,
    openrouter: Object.fromEntries(['x/y', 'openai/gpt-6-sol'].flatMap((slug) => [[slug, paraLa(conversa, { slug, imagens: true })], [`${slug}#cega`, paraLa(conversa, { slug, imagens: false })]])),
    estima: conversa.map((i) => estima([i])), transcricao: transcreve(conversa), ficha: registro.ficha('/t.md', conversa),
    perigosos: comandos.map((c) => [c, perigoso(c)]), limpos: ['a\u001b[31mb\r\nc\u202ed\u0007', 'ok\tx'].map((t) => [t, limpa(t)]),
    remendos: remendos.map(([texto, r]) => [texto, r, tenta(() => patch.aplica(texto, patch.le(r)[0].partes))]),
    perfis: ['gpt-6.3-astra', 'gpt-6.4-sol', 'gpt-5.4', 'openai/gpt-6-luna', 'anthropic/claude-sonnet-5.6', 'anthropic/claude-opus-5.6', 'deepseek/x'].map((s) => [s, perfil(s)]),
    globs: globs.map((g) => [g, nomes.filter((n) => path.posix.matchesGlob(n, g) || path.posix.matchesGlob(path.posix.basename(n), g))]), nomes,
  });
}
