// Os Claude da assinatura como um modelo a mais: o Claude Code (de mentira, um processo de verdade) é só o motor, e quem executa é o laço de sempre.
import assert from 'node:assert/strict';
import { after, beforeEach, test } from 'node:test';
import { spawnSync } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';

const raiz = fs.realpathSync.native(fs.mkdtempSync(path.join(os.tmpdir(), 'newcodex-m-')));
process.env.USERPROFILE = process.env.HOME = path.join(raiz, 'casa');
for (const p of ['Local', 'Roaming']) fs.mkdirSync(path.join(raiz, 'casa/AppData', p), { recursive: true });
const WINDOWS = process.platform === 'win32';
const motor = path.join(import.meta.dirname, 'acp/motor-falso.mjs');
const programa = path.join(raiz, WINDOWS ? 'claude.cmd' : 'claude'); // no Windows o npm instala assim, e é pelo cmd.exe que ele abre
fs.writeFileSync(programa, WINDOWS ? `@"${process.execPath}" "${motor}" %*\r\n` : `#!/bin/sh\nexec "${process.execPath}" "${motor}" "$@"\n`, { mode: 0o755 });
Object.assign(process.env, { NEWCODEX_CLAUDE: programa, ANTHROPIC_API_KEY: 'sk-nao-pode-ir', MOTOR_REGISTRO: path.join(raiz, 'aberturas') });
globalThis.WebSocket = undefined;
const rede = globalThis.fetch;
globalThis.fetch = (url, o) => { if (String(url).startsWith('http://127.0.0.1')) return rede(url, o); throw new Error(`saiu para a rede: ${url}`); };
const daqui = process.cwd();
const abertas = [];
after(() => { for (const s of abertas) s.fecha(); process.chdir(daqui); fs.rmSync(raiz, { recursive: true, force: true, maxRetries: 10, retryDelay: 300 }); });
const { PASTA } = await import('../src/provedores/auth.mjs');
const { TODOS, confere, doComeco, modelosDaAssinatura } = await import('../src/provedores/claudecode.mjs');
const { daAnthropic, daAssinatura, doPlano, porUso } = await import('../src/provedores/qual.mjs');
const { destinoDe } = await import('../src/agente/conselheiro.mjs');
const { Sessao } = await import('../src/agente/agente.mjs');
assert.ok(PASTA.startsWith(raiz), 'o teste não pode tocar no login real');

let n = 0;
beforeEach(() => {
  const p = path.join(raiz, `p${n++}`);
  fs.mkdirSync(p);
  process.chdir(p);
  spawnSync('git', ['init', '-q']);
  fs.writeFileSync('a.txt', 'conteúdo A\n');
  fs.writeFileSync('b.txt', 'conteúdo B\n');
  fs.rmSync(process.env.MOTOR_REGISTRO, { force: true });
});
const [opus, sonnet] = TODOS;
const aberturas = () => fs.readFileSync(process.env.MOTOR_REGISTRO, 'utf8').trim().split('\n').map((l) => JSON.parse(l));
const vistos = () => { const v = { texto: '', avisos: [], acoes: [], uso: [] }; v.ui = { mensagem() {}, texto: (t) => { v.texto += t; }, raciocinio() {}, aviso: (t) => v.avisos.push(t), ferramenta: (t, p, c) => v.acoes.push([c.name, p]), resultado() {}, saida() {}, uso: (u) => v.uso.push(u), aprova: async () => 'sim' }; v.ui.agente = () => ({ ...v.ui, texto() {}, aviso() {}, ferramenta: (t, p, c) => v.acoes.push([`filho:${c.name}`, p]) }); return v; };
const opcoes = (v, extra) => ({ modelo: opus, ui: v.ui, auto: () => true, sinal: new AbortController().signal, ...extra });
const nova = () => { const s = new Sessao(); abertas.push(s); return s; };
const faz = (...rodadas) => `FAZ ${JSON.stringify(rodadas)}`;
const c = (nome, args) => ({ nome, args });

test('de quem é: nem do plano ChatGPT, nem por uso, nem pela chave; e o destino é a Anthropic', () => {
  assert.deepEqual([daAssinatura, doPlano, daAnthropic, porUso].map((f) => f(opus.slug)), [true, false, false, false]);
  assert.deepEqual([doPlano('gpt-x'), daAnthropic('claude-opus-5-6'), porUso('claude-opus-5-6'), porUso('a/b')], [true, true, true, true]);
  assert.equal(destinoDe(opus), 'anthropic');
  assert.equal(modelosDaAssinatura().length, 2);
});

test('um pedido inteiro: ler em paralelo, escrever, responder, num processo só e sem a chave de API', async () => {
  const v = vistos();
  const s = nova();
  await s.turno(faz([c('read_file', { path: 'a.txt' }), c('read_file', { path: 'b.txt' })], [c('write_file', { path: 'c.txt', content: 'novo\n' }), c('shell', { command: 'git status --short' })]), opcoes(v));
  assert.match(v.texto, /fim: .*conteúdo A[\s\S]*conteúdo B[\s\S]*c\.txt/);
  assert.equal(fs.readFileSync('c.txt', 'utf8'), 'novo\n');
  assert.deepEqual(v.acoes.map(([nome]) => nome), ['read_file', 'read_file', 'write_file', 'shell']);
  const calls = s.historico.filter((i) => i.type === 'function_call');
  assert.ok(calls.every((i) => i.call_id.startsWith('tu_')), 'o bloco escrito aos poucos é o mesmo que roda');
  assert.equal(s.historico.filter((i) => i.type === 'function_call_output').length, 4);
  assert.deepEqual((await s.edicoes()).map((e) => e.path), ['c.txt']);
  await s.turno('e agora?', opcoes(v));
  assert.match(v.texto, /ouvi: e agora\?$/);
  const [um, ...mais] = aberturas();
  assert.deepEqual([mais.length, um.chave], [0, null]);
  assert.equal(um.args[um.args.indexOf('--tools') + 1], 'WebSearch,ToolSearch', 'das ferramentas dele, só as de busca');
  assert.equal(um.args[um.args.indexOf('--model') + 1], 'claude-opus-5-6');
  assert.ok(!um.args.some((a) => /skip-permissions|bypassPermissions|127\.0\.0\.1/.test(a)));
  assert.deepEqual(um.ajustes, { disableAllHooks: true }, 'os hooks e plugins do Claude Code da pessoa não entram na conversa');
  assert.ok(s.contexto > 100);
});

test('servidor MCP grande não vai inteiro: só o nome, até o modelo precisar', async () => {
  const v = vistos();
  const s = nova();
  const mcp = { esquema: [{ type: 'namespace', name: 'mcp_loja', description: 'd', tools: Array.from({ length: 40 }, (_, i) => ({ type: 'function', name: `t${i}`, description: 'x'.repeat(500), parameters: { type: 'object', properties: {} } })) }], tem: () => false };
  await s.turno('tudo', opcoes(v, { mcp }));
  const { ferramentas, inteiras } = JSON.parse(v.texto);
  assert.ok(ferramentas.includes('mcp_loja__t39') && !inteiras.some((n) => n.startsWith('mcp_loja')));
  assert.ok(inteiras.includes('shell') && inteiras.includes('read_file') && !inteiras.includes('debug'));
  v.texto = '';
  await s.turno('procura', opcoes(v, { mcp }));
  assert.equal(v.texto, 'ouvi: procura');
  assert.ok(!s.historico.some((i) => i.type === 'web_search_call'));
});

test('contexto: 1 milhão, ou a janela que o Claude Code informar', async () => {
  assert.equal(opus.contexto, 1_000_000);
  const modelo = { ...opus };
  await nova().turno('janela', opcoes(vistos(), { modelo }));
  assert.equal(modelo.contexto, 200_000);
  assert.equal(opus.contexto, 200_000, 'vale para as outras conversas');
  const outroPrograma = spawnSync(process.execPath, ['--input-type=module', '-e', `const { TODOS } = await import(${JSON.stringify(new URL('../src/provedores/claudecode.mjs', import.meta.url).href)}); console.log(TODOS.map((m) => m.contexto).join());`], { encoding: 'utf8' });
  assert.equal(outroPrograma.stdout.trim(), '200000,1000000', outroPrograma.stderr);
  await nova().turno('oi', opcoes(vistos()));
  assert.equal(opus.contexto, 1_000_000, 'se ele informar outro, vale o novo');
});

test('ele recusa por tamanho: aprende a janela, compacta e segue sozinho', async () => {
  process.env.MOTOR_CHEIO = path.join(raiz, 'cheio');
  try {
    const s = nova();
    await s.turno('um', opcoes(vistos()));
    fs.writeFileSync(process.env.MOTOR_CHEIO, '');
    const v = vistos();
    await s.turno('dois', opcoes(v));
    assert.match(v.texto, /ouvi: dois/);
    assert.equal(s.registro.vezes, 1);
    await s.turno('janela', opcoes(vistos()));
    assert.equal(opus.contexto, 200_000);
  } finally { delete process.env.MOTOR_CHEIO; opus.contexto = 1_000_000; }
});

test('o time: o Claude lidera subagentes que também são Claude', async () => {
  const v = vistos();
  await nova().turno(faz([c('spawn_agents', { agents: [
    { name: 'um', role: 'explore', task: faz([c('read_file', { path: 'a.txt' })]), plan: ['ler'], check: 'lido', files: [] },
    { name: 'dois', role: 'implement', task: faz([c('write_file', { path: 'd.txt', content: 'do time\n' })]), plan: ['escrever'], check: 'escrito', files: ['d.txt'] }] })], [c('wait_agents', {})], [c('wait_agents', {})]), opcoes(v, { time: true }));
  assert.equal(fs.readFileSync('d.txt', 'utf8'), 'do time\n');
  assert.ok(v.acoes.some(([nome]) => nome === 'filho:read_file') && v.acoes.some(([nome]) => nome === 'filho:write_file'));
  assert.match(v.texto, /conteúdo A/);
  assert.equal(aberturas().length, 3);
});

test('cada agente com o seu modelo: o líder vê o que há, o que não existe é recusado, e o pago por uso pergunta uma vez', async () => {
  const pago = { slug: 'lab/pago', esforcos: [], preco: 'US$ 1 / 2', contexto: 1e5 };
  const lista = [...TODOS, { slug: 'gpt-6-luna', esforcos: ['low', 'high'], padrao: 'low', contexto: 4e5, descricao: 'Fast and light' }, pago];
  const agente = (name, model, effort = null) => ({ name, role: 'explore', task: 'oi', known: null, plan: ['ler'], limits: null, check: 'lido', files: [], context: 'brief', effort, model, step: null });
  const v = vistos();
  const s = nova();
  await s.turno(faz([c('list_models', {})], [c('list_models', { query: 'PAGO openrouter' })], [c('spawn_agents', { agents: [agente('leve', sonnet.slug, 'low'), agente('igual', null)] })], [c('wait_agents', {})], [c('wait_agents', {})],
    [c('spawn_agents', { agents: [agente('x', 'nao-existe')] })], [c('spawn_agents', { agents: [agente('y', 'gpt-6-luna', 'max')] })]), opcoes(v, { lista, esforco: 'high' }));
  assert.match(v.texto, /claude-opus-5-6@plan \(yours\): Claude subscription; included in the plan[\s\S]*gpt-6-luna: ChatGPT plan[\s\S]*Fast and light[\s\S]*OpenRouter has 1 more/);
  assert.match(v.texto, /- lab\/pago: OpenRouter; pay per use/);
  assert.deepEqual(s.equipe.agentes.map((a) => [a.nome, a.quem]), [['leve', 'claude-sonnet-5-6@plan low'], ['igual', 'claude-opus-5-6@plan high']]);
  assert.match(v.texto, /"nao-existe" is not available/);
  assert.match(v.texto, /gpt-6-luna accepts effort low, high/);
  const usados = aberturas().map(({ args }) => args[args.indexOf('--model') + 1]);
  assert.ok(usados.includes('claude-sonnet-5-6'));
  const { perigo } = (await import('../src/agente/equipe.mjs')).FERRAMENTAS_LIDER.spawn_agents;
  const pede = { agents: [agente('z', pago.slug)] };
  const lider = { opcoes: { modelo: opus } };
  assert.equal(perigo(pede, lider), true);
  assert.equal(perigo(pede, { ...lider, pagosAceitos: new Set([pago.slug]) }), false);
  assert.equal(perigo(pede, { opcoes: { modelo: pago } }), false, 'quem já trabalha com ele já escolheu pagar');
  assert.equal(perigo({ agents: [agente('w', sonnet.slug)] }, lider), false);
});

test('um agente tem o time dele, que aparece junto; no modo plano, nenhum muda nada', async () => {
  const agente = (name, task) => ({ name, role: 'explore', task, known: null, plan: ['p'], limits: null, check: 'c', files: [], context: 'brief', effort: null, model: null, step: null });
  const v = vistos();
  const s = nova();
  const neto = agente('neto', 'oi');
  await s.turno(faz([c('spawn_agents', { agents: [agente('filho', faz([c('spawn_agents', { agents: [neto] })], [c('wait_agents', {})], [c('write_file', { path: 'f.txt', content: 'x' })]))] })], [c('wait_agents', {})]), opcoes(v));
  assert.equal(fs.readFileSync('f.txt', 'utf8'), 'x');
  assert.deepEqual(s.equipe.todos.map((a) => [a.nome, a.chefe, a.estado]), [['filho', undefined, 'pronto'], ['neto', 'filho', 'pronto']]);
  assert.match(v.texto, /fim: .*filho: finished/s);
  const p = nova();
  await p.turno(faz([c('spawn_agents', { agents: [agente('leitor', faz([c('write_file', { path: 'g.txt', content: 'x' })]))] })], [c('wait_agents', {})]), opcoes(vistos(), { planejando: true }));
  assert.equal(p.equipe.agentes[0].estado, 'pronto');
  assert.ok(!fs.existsSync('g.txt'));
});

test('na tela, a conversa de um subagente diz o modelo e o esforço dele', async () => {
  const { Tui } = await import('../src/tela/tui.mjs');
  const { Tela } = await import('../src/tela/tela.mjs');
  const { conteudo } = await import('../src/tela/abas.mjs');
  const t = new Tui({ lista: TODOS, modelo: opus, auto: true, salva() {} });
  t.terminal = Object.assign(new (await import('node:events')).EventEmitter(), { columns: 110, rows: 30, write() { return true; } });
  t.tela = new Tela(t.terminal);
  let quadro = [];
  t.tela.desenha = (l) => { quadro = l.map((x) => x.replace(/\x1b\[[\d;]*m/g, '')); };
  t.sessao = nova();
  t.propoe = t.aprende = t.listaArquivos = () => {};
  await t.envia(faz([c('spawn_agents', { agents: [{ name: 'leitor', role: 'explore', task: 'oi', known: null, plan: ['ler'], limits: null, check: 'lido', files: [], context: 'brief', effort: 'high', step: null }] })], [c('wait_agents', {})]));
  assert.match(JSON.stringify(conteudo(t, 'time', 100)), /claude-opus-5-6@plan high/, 'na aba Time');
  t.vendo = t.conversas.get('leitor');
  assert.equal(t.vendo.agente.quem, 'claude-opus-5-6@plan high', 'o modelo do líder, com o esforço que ele pediu');
  t.desenha();
  assert.match(quadro[0], /leitor.*claude-opus-5-6@plan high/);
  assert.match(quadro.at(-1), /claude-opus-5-6@plan high · modelo de leitor/);
});

test('mudar de modelo ou de esforço continua a conversa; compactar começa outra com a ficha', async () => {
  const v = vistos();
  const s = nova();
  await s.turno('primeiro', opcoes(v));
  await s.turno('segundo', opcoes(v, { modelo: sonnet, esforco: 'high' }));
  const [um, dois] = aberturas();
  assert.ok(!um.args.includes('--resume') && dois.args.includes('--resume'));
  assert.deepEqual([dois.args[dois.args.indexOf('--model') + 1], dois.args[dois.args.indexOf('--effort') + 1]], ['claude-sonnet-5-6', 'high']);
  await s.compacta({ ...s.opcoes, sinal: new AbortController().signal });
  v.texto = '';
  await s.turno('tudo', opcoes(v, { modelo: sonnet, esforco: 'high' }));
  const { pedido, sistema, ferramentas } = JSON.parse(v.texto);
  assert.ok(!aberturas().at(-1).args.includes('--resume'));
  assert.match(sistema, /^You are NewCodex[\s\S]*prefix mcp__newcodex__/);
  assert.match(pedido + sistema, /primeiro[\s\S]*tudo|summary/);
  for (const f of ['shell', 'apply_patch', 'spawn_agents', 'run_program']) assert.ok(ferramentas.includes(f), f);
});

test('Esc para o motor e a conversa continua de onde estava; outro provedor no meio vira transcrição', async () => {
  const v = vistos();
  const s = nova();
  await s.turno('primeiro', opcoes(v));
  const para = new AbortController();
  const t = s.turno('trava', opcoes(v, { sinal: para.signal }));
  while (!v.texto.includes('comecei')) await new Promise((ok) => { setTimeout(ok, 10); });
  para.abort();
  await assert.rejects(t);
  await s.turno('voltei', opcoes(v));
  assert.match(v.texto, /ouvi: voltei$/);
  assert.ok(aberturas().at(-1).args.includes('--resume'));
  const { sistema, blocos } = doComeco([{ type: 'message', role: 'developer', content: 'regras' }, { type: 'message', role: 'user', content: 'faça' }, { type: 'function_call', call_id: 'x', name: 'shell', arguments: '{"command":"ls"}' }, { type: 'function_call_output', call_id: 'x', output: 'a.txt' }, { type: 'message', role: 'assistant', content: [{ type: 'output_text', text: 'feito' }] }, { type: 'message', role: 'developer', content: 'mudou' }, { type: 'message', role: 'user', content: 'siga' }]);
  assert.match(sistema, /^regras/);
  assert.match(blocos[0].text, /conversation_so_far[\s\S]*CALL shell x[\s\S]*OUTPUT x\na\.txt[\s\S]*feito/);
  assert.deepEqual(blocos.slice(1).map((b) => b.text), ['<newcodex_harness>\nmudou\n</newcodex_harness>', 'siga']);
});

test('recado no meio do trabalho, limite com a hora de voltar e conta desconectada', async () => {
  const v = vistos();
  const fila = [];
  v.ui.ferramenta = () => { if (!v.ja) fila.push('use inglês'); v.ja = true; };
  await nova().turno(faz([c('read_file', { path: 'a.txt' })], [c('read_file', { path: 'b.txt' })]), opcoes(v, { recados: () => fila.splice(0) }));
  assert.match(v.texto, /recado: .*use inglês/s);
  await assert.rejects(nova().turno('limite', opcoes(vistos())), (e) => e.limite === true && e.volta === 1798700000000);
  await assert.rejects(nova().turno('sem conta', opcoes(vistos())), /rode "claude" num terminal/);
  await confere();
  process.env.MOTOR_SEM_CONTA = '1';
  await assert.rejects(confere(), /não está conectado/);
  delete process.env.MOTOR_SEM_CONTA;
});

test('um filtro passou o pedido a outro Claude: você fica sabendo, e o pedido seguinte reabre com o modelo que você escolheu', async () => {
  const v = vistos();
  const s = nova();
  await s.turno('oi', opcoes(v));
  await s.turno('filtro', opcoes(v));
  assert.equal(v.avisos.filter((a) => a.includes('claude-opus-4-8')).length, 1, v.avisos.join('\n'));
  assert.equal(aberturas().length, 1);
  await s.turno('de novo', opcoes(v));
  assert.equal(aberturas().length, 2);
  assert.ok(aberturas()[1].args.includes('--resume'));
  assert.equal(aberturas()[1].args[aberturas()[1].args.indexOf('--model') + 1], 'claude-opus-5-6');
});

test('o contexto que resta chega ao Claude em cada passo, e fica fora do que o harness lê', async () => {
  const v = vistos();
  const s = nova();
  await s.turno(faz([c('read_file', { path: 'a.txt' }), c('read_file', { path: 'b.txt' })]), opcoes(v));
  assert.equal(v.texto.match(/\[context: about 9\d\dk tokens left|\[context: about 8\d\dk tokens left/g)?.length, 1, v.texto);
  const saidas = s.historico.filter((i) => i.type === 'function_call_output');
  assert.deepEqual(saidas.map((i) => typeof i.resta), ['undefined', 'number']);
  assert.doesNotMatch(JSON.stringify(saidas), /tokens left/);
});

test('na tela: /model lista os dois, troca como qualquer outro, e sem o Claude Code diz o que instalar', async () => {
  const { Tui } = await import('../src/tela/tui.mjs');
  const { Tela } = await import('../src/tela/tela.mjs');
  const gpt = { slug: 'gpt-x', esforcos: ['low'], padrao: 'low', contexto: 1e5 };
  const salvos = [];
  const abre = (lista) => {
    const t = new Tui({ lista, modelo: gpt, auto: false, salva: (x) => salvos.push(x) });
    t.terminal = Object.assign(new (await_.EventEmitter)(), { columns: 110, rows: 30, write() { return true; } });
    t.tela = new Tela(t.terminal);
    t.sessao = nova();
    return t;
  };
  const await_ = await import('node:events');
  const t = abre([gpt, ...TODOS]);
  await t.comando('/model');
  assert.deepEqual(t.menu.itens.map((i) => i.rotulo), ['gpt-x', opus.slug, sonnet.slug, 'auto']);
  t.menu = null;
  await t.comando(`/model ${opus.slug}`);
  assert.equal(salvos.at(-1).modelo, opus.slug);
  await t.comando('/effort max');
  assert.equal(salvos.at(-1).esforco, 'max');
  const sem = abre([gpt]);
  await sem.comando(`/model ${opus.slug}`);
  assert.equal(sem.modelo, gpt);
  assert.match(sem.blocos.at(-1).texto, /claude-code/);
});
