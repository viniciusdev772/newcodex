// /advisor e /review with: o pacote do conselheiro, os limites, os dois provedores, e os achados de vários revisores. APIs falsas, pastas temporárias.
import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { after, beforeEach, test } from 'node:test';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';

const raiz = fs.realpathSync.native(fs.mkdtempSync(path.join(os.tmpdir(), 'newcodex-c-')));
process.env.USERPROFILE = process.env.HOME = path.join(raiz, 'casa');
const daqui = process.cwd();
after(() => { process.chdir(daqui); fs.rmSync(raiz, { recursive: true, force: true, maxRetries: 10, retryDelay: 300 }); });
globalThis.WebSocket = undefined;
const { PASTA, gravaJson } = await import('../src/provedores/auth.mjs');
const { Sessao } = await import('../src/agente/agente.mjs');
const { textoDe } = await import('../src/agente/compacta.mjs');
const { ACONSELHAR, Destinos, destinoDe, pacote } = await import('../src/agente/conselheiro.mjs');
const { leOrcamento } = await import('../src/agente/orcamento.mjs');
const { REVISAR } = await import('../src/agente/prompts.mjs');
const { COBRAR, CONFERIR, CONSERTAR, REVISOR, cabe, confereAchados, junta, leConserto, lePedido, mudancaDe } = await import('../src/agente/revisores.mjs');
const { cofre } = await import('../src/ferramentas/cofre.mjs');
const { Tui } = await import('../src/tela/tui.mjs');
assert.ok(PASTA.startsWith(raiz), 'o teste não pode tocar no login real');

let n = 0;
beforeEach(() => {
  process.chdir(raiz);
  const p = path.join(raiz, `p${n++}`);
  fs.mkdirSync(p);
  process.chdir(p);
  gravaJson(path.join(PASTA, 'auth.json'), { client_id: 'c', access_token: 'a', refresh_token: 'r', expira: Date.now() + 9e9 });
  gravaJson(path.join(PASTA, 'openrouter.json'), { key: 'sk-or-teste' });
  cofre.atualiza({ anda: true });
});
const git = (...a) => execFileSync('git', ['-c', 'user.name=t', '-c', 'user.email=t@t', '-c', 'core.autocrlf=false', '-c', 'commit.gpgsign=false', ...a], { encoding: 'utf8', stdio: ['ignore', 'pipe', 'ignore'] }).trim();
const repo = (arquivos) => { git('init', '-q', '-b', 'main'); for (const [p, t] of Object.entries(arquivos)) { fs.mkdirSync(path.dirname(p), { recursive: true }); fs.writeFileSync(p, t); } git('add', '-A'); git('commit', '-qm', 'um'); };

const feito = (item) => ({ type: 'response.output_item.done', item });
const fala = (text) => feito({ type: 'message', role: 'assistant', content: [{ type: 'output_text', text }] });
const usa = (name, args) => feito({ type: 'function_call', call_id: `${Math.random()}`, name, arguments: JSON.stringify(args) });
/** `responde(corpo, vez, papel)`: papel é 'conselheiro', 'revisor' ou 'principal', e a vez é contada por modelo e papel. */
function api(responde) {
  const pedidos = [];
  globalThis.fetch = async (url, o) => {
    const corpo = JSON.parse(o.body);
    const inicio = textoDe(corpo.input[0].content);
    const papel = inicio.startsWith(ACONSELHAR.slice(0, 40)) ? 'conselheiro' : corpo.input.some((i) => i.role === 'user' && textoDe(i.content).startsWith(REVISOR)) ? 'revisor' : 'principal';
    const p = { corpo, papel, modelo: corpo.model, host: new URL(url).host, texto: textoDe(corpo.input.at(-1).content ?? corpo.input.at(-1).output) };
    pedidos.push(p);
    const r = await responde(corpo, pedidos.filter((x) => x.papel === papel && x.modelo === p.modelo).length, papel);
    const evs = typeof r === 'string' ? [{ type: 'response.output_text.delta', delta: r }] : r;
    const uso = { input_tokens: 2000, output_tokens: 1000, ...(p.host === 'openrouter.ai' && { cost: 0.01 }) };
    return new Response([...evs, { type: 'response.completed', response: { model: corpo.model, usage: uso } }].map((e) => `data: ${JSON.stringify(e)}\n\n`).join(''));
  };
  return pedidos;
}
const avisos = [];
const mudo = { mensagem() {}, texto() {}, raciocinio() {}, aviso: (t) => avisos.push(t), ferramenta() {}, resultado() {}, uso() {}, aprova: async () => 'sim' };
const daqui1 = { slug: 'gpt-x', esforcos: ['low', 'high'], padrao: 'low' };
const deFora = { slug: 'anthropic/opus', esforcos: ['low', 'high'], padrao: 'low' };
const opcoes = (extra) => { avisos.length = 0; return { modelo: daqui1, ui: mudo, auto: () => true, sinal: new AbortController().signal, destinos: new Destinos(), ...extra }; };
const ferramentas = (p) => JSON.stringify(p.corpo.tools ?? []);

// ---------- /advisor ----------

test('conselheiro desligado não custa nada; ligado, a ferramenta aparece e a conversa principal segue só dela', async () => {
  let pedidos = api(() => [fala('ok')]);
  await new Sessao().turno('x', opcoes());
  assert.doesNotMatch(ferramentas(pedidos[0]), /ask_advisor/);
  fs.writeFileSync('a.js', 'const um = 1;\n');
  pedidos = api((_, vez, papel) => (papel === 'conselheiro' ? 'use a fila' : [
    [usa('read_file', { path: 'a.js' })], [usa('edit_file', { path: 'a.js', old_text: 'um = 1', new_text: 'um = 2' })], [usa('ask_advisor', { question: 'fila ou trava?', files: ['a.js', 'nada.js'] })], [fala('pronto')], [fala('pronto')]][vez - 1]));
  const s = new Sessao();
  await s.turno('troque o número', opcoes({ conselheiro: { modelo: deFora, esforco: 'high' } }));
  const doConselho = pedidos.filter((p) => p.papel === 'conselheiro');
  assert.equal(doConselho.length, 1);
  assert.deepEqual([doConselho[0].host, doConselho[0].modelo, doConselho[0].corpo.reasoning.effort, doConselho[0].corpo.tools], ['openrouter.ai', 'anthropic/opus', 'high', undefined]);
  // O pacote: pedido, registro, diff medido, arquivos e a pergunta. Sem o convite a ler a transcrição, que ele não tem como abrir.
  assert.match(doConselho[0].texto, /1\. troque o número[\s\S]*- a\.js: edited[\s\S]*-const um = 1;[\s\S]*\+const um = 2;[\s\S]*## a\.js\nconst um = 2;[\s\S]*## nada\.js\n\[could not be read: ENOENT\][\s\S]*question\nfila ou trava\?$/);
  assert.doesNotMatch(doConselho[0].texto, /Full transcript/);
  const principal = pedidos.filter((p) => p.papel === 'principal');
  assert.ok(principal.every((p) => p.host === 'api.openai.com' && p.modelo === 'gpt-x' && /ask_advisor/.test(ferramentas(p))));
  assert.equal(new Set(principal.map(ferramentas)).size, 1); // o começo da conversa não muda: é o que o cache exige
  assert.match(principal[3].texto, /^Opinion of another model \(anthropic\/opus high; .*US\$ 0,01\)[\s\S]*use a fila/);
  assert.equal(avisos.filter((t) => /também vai para anthropic, pelo OpenRouter/.test(t)).length, 1);
  assert.equal(s.gasto.dolares, 0.01);
  assert.equal(s.turnos[0].conta.total.saida, pedidos.length * 1000); // a consulta conta no /budget
  s.fecha();
});

test('conselheiro ao contrário: o principal no OpenRouter e ele no plano; três por pedido, e o erro não derruba o trabalho', async () => {
  const pedidos = api((_, vez, papel) => { if (papel === 'conselheiro') { if (vez === 2) throw Object.assign(new Error('caiu'), { code: 'x' }); return 'sim'; } return vez <= 5 ? [usa('ask_advisor', { question: `p${vez}` })] : [fala('fim')]; });
  await new Sessao().turno('x', opcoes({ modelo: deFora, conselheiro: { modelo: daqui1 } }));
  const saidas = pedidos.filter((p) => p.papel === 'principal').slice(1).map((p) => p.texto);
  assert.equal(pedidos.filter((p) => p.papel === 'conselheiro' && p.host === 'api.openai.com').length, 3);
  assert.match(saidas[0], /^Opinion/);
  assert.match(saidas[1], /^Error: the advisor did not answer \(caiu\)\. Go on without it/);
  assert.match(saidas[3], /limit of 3 consultations/);
  assert.match(saidas[4], /limit of 3 consultations/);
});

test('empresa nova: sem o automático, a pessoa confirma antes; negado, nada sai; aceito, não pergunta de novo', async () => {
  const vistos = [];
  const pergunta = (resposta) => ({ ...mudo, ferramenta: (t, p) => p && vistos.push(t), aprova: async () => resposta });
  let pedidos = api((_, vez, papel) => (papel === 'conselheiro' ? 'sim' : vez === 1 ? [usa('ask_advisor', { question: 'q' })] : [fala('fim')]));
  let guardado;
  const destinos = new Destinos([], (d) => { guardado = d; });
  const o = (ui) => opcoes({ auto: () => false, destinos, conselheiro: { modelo: deFora }, ui });
  await new Sessao().turno('x', o(pergunta('')));
  assert.equal(pedidos.filter((p) => p.papel === 'conselheiro').length, 0);
  assert.match(vistos[0], /Consultar o conselheiro: q[\s\S]*outra empresa: anthropic, pelo OpenRouter/i);
  const refaz = () => { pedidos = api((_, vez, papel) => (papel === 'conselheiro' ? 'sim' : vez === 1 ? [usa('ask_advisor', { question: 'q' })] : [fala('fim')])); };
  refaz(); await new Sessao().turno('x', o(pergunta('sim')));
  refaz(); await new Sessao().turno('x', o(pergunta('')));
  assert.equal(vistos.length, 2);
  assert.equal(pedidos.filter((p) => p.papel === 'conselheiro').length, 1);
  assert.deepEqual(guardado, ['openrouter/anthropic']);
  assert.deepEqual([destinoDe(daqui1), destinoDe({ slug: '~openai/x' }), destinos.novos([daqui1, deFora], daqui1)], ['openai', 'openrouter/openai', []]);
});

test('segredo do .env não chega ao conselheiro, nem cortado no meio', () => {
  fs.writeFileSync('.env', 'CHAVE=valorMuitoSecreto123456\n');
  cofre.atualiza({ anda: true });
  fs.writeFileSync('a.js', `${'x'.repeat(29_990)}valorMuitoSecreto123456`);
  const t = pacote({ pergunta: 'q', ficha: 'f', diff: `+k = "valorMuitoSecreto123456"`, arquivos: ['a.js', '.env'] });
  assert.doesNotMatch(t, /valorMuito/);
  assert.match(t, /<SECRET:CHAVE>/);
});

test('/advisor plan: o conselheiro lê o plano antes da pessoa, uma vez, e só depois ela o vê', async () => {
  const planos = [];
  const ui = { ...mudo, aprovaPlano: async (_, p) => { planos.push(p); return { acao: 'aqui' }; } };
  const pedidos = api((_, vez, papel) => (papel === 'conselheiro' ? 'falta o teste' : vez <= 2 ? [usa('present_plan', { plan: `plano ${vez}` })] : [fala('feito')]));
  await new Sessao().turno('x', opcoes({ ui, planejando: true, conselheiro: { modelo: daqui1, plano: true } }));
  assert.deepEqual(planos, ['plano 2']);
  const c = pedidos.filter((p) => p.papel === 'conselheiro');
  assert.equal(c.length, 1);
  assert.match(c[0].texto, /show the user\nplano 1/);
  assert.match(pedidos.filter((p) => p.papel === 'principal')[1].texto, /has not seen this plan yet[\s\S]*falta o teste[\s\S]*call present_plan again/);
  // Sem ligar, ou com o conselheiro fora do ar, o plano segue direto.
  planos.length = 0;
  api((_, vez, papel) => { if (papel === 'conselheiro') throw new Error('fora'); return vez === 1 ? [usa('present_plan', { plan: 'p' })] : [fala('feito')]; });
  await new Sessao().turno('x', opcoes({ ui, planejando: true, conselheiro: { modelo: daqui1, plano: true } }));
  api((_, vez, papel) => { assert.equal(papel, 'principal'); return vez === 1 ? [usa('present_plan', { plan: 'q' })] : [fala('feito')]; });
  await new Sessao().turno('x', opcoes({ ui, planejando: true, conselheiro: { modelo: daqui1 } }));
  assert.deepEqual(planos, ['p', 'q']);
});

// ---------- /review with ----------

test('o que a pessoa digita: modelos, alvo, foco e fix', () => {
  assert.deepEqual(lePedido('a:high'), { modelos: 'a:high', alvo: undefined, foco: '' });
  assert.deepEqual(lePedido('a:high, x/b:low on main..HEAD  o login'), { modelos: 'a:high,x/b:low', alvo: 'main..HEAD', foco: 'o login' });
  assert.deepEqual(lePedido('a ,b o cache'), { modelos: 'a,b', alvo: undefined, foco: 'o cache' });
  assert.throws(() => lePedido('a on'), /Falta dizer o ramo/);
  assert.deepEqual([leConserto('fix'), leConserto('fix 1, 3'), leConserto('fix the login'), leConserto('o login'), leConserto('')], [[], [1, 3], null, null, null]);
});

test('mudança: sem commit, com arquivos novos e numa subpasta; a partir de um ramo; intervalo; e o que não existe', async () => {
  repo({ 'src/a.js': 'um\n', 'b.js': 'b\n' });
  await assert.rejects(mudancaDe('nao-existe'), /Não conheço "nao-existe"/);
  await assert.rejects(mudancaDe('--output=x'), /Não conheço/);
  assert.deepEqual((await mudancaDe()).partes, []);
  git('checkout', '-qb', 'meu');
  fs.writeFileSync('b.js', 'b2\n'); git('commit', '-qam', 'dois');
  fs.writeFileSync('src/a.js', 'um\r\ndois\r\n'); git('add', '-A'); // no índice também conta
  fs.writeFileSync('src/novo ção.js', 'x\r\ny'); fs.writeFileSync('img.bin', Buffer.from([0, 1]));
  const caminhos = async (alvo) => (await mudancaDe(alvo)).partes.map((p) => p.path).sort();
  assert.deepEqual(await caminhos(), ['img.bin', 'src/a.js', 'src/novo ção.js']);
  assert.deepEqual(await caminhos('main'), ['b.js', 'img.bin', 'src/a.js', 'src/novo ção.js']);
  assert.deepEqual(await caminhos('main..meu'), ['b.js']);
  const m = await mudancaDe();
  assert.match(m.partes.find((p) => p.path === 'src/novo ção.js').texto, /@@ -0,0 \+1,2 @@\n\+x\n\+y\n$/);
  assert.match(m.partes.find((p) => p.path === 'src/a.js').texto, /^diff --git a\/src\/a\.js[\s\S]*\+dois/);
  assert.deepEqual([m.noDisco, (await mudancaDe('main..meu')).noDisco], [true, false]); // com a pasta suja, o disco é outro
  process.chdir('src');
  assert.deepEqual(await caminhos(), ['a.js', 'novo ção.js']);
  const { diff, fora } = cabe([{ path: 'g', texto: 'x'.repeat(70_000) }, { path: 'p', texto: 'pouco' }]);
  assert.deepEqual([diff, fora], ['pouco', ['g']]);
});

test('sem Git e sem nenhum commit', async () => {
  await assert.rejects(mudancaDe(), /não está num repositório Git/);
  git('init', '-q'); fs.writeFileSync('a.js', '1\n'); git('add', '-A');
  assert.deepEqual((await mudancaDe()).partes.map((p) => p.path), ['a.js']);
});

const achado = (extra) => ({ file: 'a.js', line: 2, end_line: null, severity: 'high', problem: 'soma errada', scenario: 'x=1 dá 3', fix: null, ...extra });
test('achados: conferidos pelos campos e pelo disco, não pelo texto', () => {
  fs.writeFileSync('a.js', '1\n2\n3\n');
  assert.deepEqual(confereAchados([achado({ file: '.\\a.js' })].map((a) => (path.sep === '/' ? { ...a, file: './a.js' } : a))), [{ file: 'a.js', line: 2, end: 2, severity: 'high', problem: 'soma errada', scenario: 'x=1 dá 3' }]);
  assert.equal(confereAchados([achado({ file: path.resolve('a.js') })])[0].file, 'a.js');
  for (const [x, erro] of [[{ line: 0 }, /"line"/], [{ line: 99 }, /has 4 lines/], [{ end_line: 1 }, /"end_line"/], [{ severity: 'alta' }, /"severity"/], [{ scenario: ' ' }, /"scenario"/], [{ file: 'z.js' }, /no file "z\.js"/], [{ file: '../fora' }, /no file/]]) assert.throws(() => confereAchados([achado(), achado(x)]), (e) => /^finding 2: /.test(e.message) && erro.test(e.message));
  assert.equal(confereAchados([achado({ file: 'apagado.js', line: 50 })], { arquivos: ['apagado.js'] })[0].line, 50);
});

test('junta só o que modelos diferentes disseram das mesmas linhas, sem perder nada; o mais grave primeiro', () => {
  const a = (line, end, severity, problem, file = 'a.js') => ({ file, line, end, severity, problem, scenario: 's' });
  const g = junta([{ modelo: 'A', achados: [a(10, 12, 'low', 'a1'), a(11, 11, 'medium', 'a2'), a(50, 50, 'medium', 'a3')] }, { modelo: 'B', achados: [a(13, 13, 'critical', 'b1'), a(80, 80, 'medium', 'b2'), a(50, 50, 'medium', 'b3', 'b.js'), a(51, 51, 'low', 'b4')] }]);
  assert.deepEqual(g.map((x) => [x.n, x.file, x.line, x.end, x.ditos.map((d) => d.problem).join('+')]), [[1, 'a.js', 11, 13, 'a2+b1'], [2, 'a.js', 50, 51, 'a3+b4'], [3, 'a.js', 80, 80, 'b2'], [4, 'b.js', 50, 50, 'b3'], [5, 'a.js', 10, 12, 'a1']]);
});

const doPrincipal = (pedidos) => pedidos.filter((p) => p.papel === 'principal');
test('/review with: revisores em paralelo só leem, entregam achados, e o principal confere um pedido só', async () => {
  repo({ 'a.js': 'um\n' });
  fs.writeFileSync('a.js', 'um\ndois\n');
  let juntos = 0; let maximo = 0;
  const pedidos = api(async (corpo, vez, papel) => {
    if (papel === 'principal') return [fala('1 confirmado')];
    maximo = Math.max(maximo, ++juntos); await new Promise((r) => { setTimeout(r, 30); }); juntos--;
    if (corpo.model === 'gpt-x') return [[usa('write_file', { path: 'z.js', content: '' }), usa('shell', { command: 'echo oi' })], [usa('report_findings', { findings: [achado({ line: 77 })] })], [usa('report_findings', { findings: [achado()] })], [fala('fim')]][vez - 1];
    return [[usa('read_file', { path: 'a.js' })], [fala('achei um, mas não entreguei')], [usa('report_findings', { findings: [achado({ line: 1, end_line: 2, severity: 'critical', problem: 'outro $ajuda' })] })], [fala('fim')]][vez - 1];
  });
  const [times, telas] = [[], []];
  const s = new Sessao();
  s.registro.pedidos.push('some dois números');
  await s.turno('/review with gpt-x:high,anthropic/opus', opcoes({ ui: { ...mudo, time: (e) => times.push(e.agentes.map((a) => a.estado).join()), agente: (a) => { telas.push(a.nome); return mudo; } }, revisao: { revisores: [{ modelo: daqui1, esforco: 'high' }, { modelo: deFora }], foco: 'a soma' } }));
  assert.equal(maximo, 2);
  assert.ok(!fs.existsSync('z.js'));
  const de = (m) => pedidos.filter((p) => p.papel === 'revisor' && p.modelo === m);
  assert.deepEqual([de('gpt-x')[0].host, de('anthropic/opus')[0].host, de('gpt-x')[0].corpo.reasoning.effort], ['api.openai.com', 'openrouter.ai', 'high']);
  const primeiro = textoDe(de('gpt-x')[0].corpo.input.find((i) => i.role === 'user').content);
  assert.match(primeiro, /focus on: a soma[\s\S]*- some dois números[\s\S]*\+dois/);
  assert.match(ferramentas(de('gpt-x')[0]), /report_findings/);
  assert.doesNotMatch(ferramentas(de('gpt-x')[0]), /"name":"(shell|write_file|ask_lead|ask_advisor|spawn_agents)"|web_search/);
  assert.match(JSON.stringify(de('gpt-x')[1].corpo.input), /unknown tool: (write_file|shell)/);
  assert.match(de('gpt-x')[2].texto, /finding 1: a\.js has 3 lines, not 77/);
  assert.equal(de('anthropic/opus')[2].texto, COBRAR);
  // O principal recebe um grupo só, com o que cada modelo disse, e uma única mensagem da pessoa.
  const [p] = doPrincipal(pedidos);
  assert.ok(p.texto.startsWith(CONFERIR));
  const grupos = JSON.parse(p.texto.slice(p.texto.indexOf('Findings (JSON):') + 16));
  assert.deepEqual(grupos.map((g) => [g.n, g.file, g.lines, g.claims.map((c) => `${c.model}: ${c.problem}`)]), [[1, 'a.js', '1-2', ['anthropic/opus low: outro $ajuda', 'gpt-x high: soma errada']]]);
  assert.equal(doPrincipal(pedidos).length, 1);
  assert.equal(new Set(telas).size, 2);
  assert.equal(times.at(-1), 'pronto,pronto');
  assert.equal(s.turnos[0].conta.total.saida, pedidos.length * 1000);
  assert.match(avisos.join('\n'), /também vai para anthropic, pelo OpenRouter[\s\S]*revisando 1 arquivo\(s\)[\s\S]*gpt-x high: 1 achado\(s\) · anthropic\/opus low: 1 achado\(s\)/);
  assert.equal(s.opcoes.revisao, undefined); // um subagente pedido depois não revisaria de novo
  assert.equal(Sessao.lista().length, 1); // a conversa dos revisores não aparece no /resume
  s.fecha();
});

test('/review with: ninguém acha nada, um falha, todos falham, nada mudou, e o limite de gasto', async () => {
  repo({ 'a.js': 'um\n' });
  const revisao = (...m) => ({ revisao: { revisores: m.map((modelo) => ({ modelo })) } });
  const outro = { ...daqui1, slug: 'gpt-y' };
  await assert.rejects(new Sessao().turno('r', opcoes(revisao(daqui1))), /Não há mudanças para revisar/);
  fs.writeFileSync('a.js', 'dois\n');
  let pedidos = api((_, vez) => (vez === 1 ? [usa('report_findings', { findings: [] })] : [fala('fim')]));
  const s = new Sessao();
  await s.turno('r', opcoes(revisao(daqui1)));
  assert.deepEqual([doPrincipal(pedidos).length, s.turnos.length, avisos.at(-1)], [0, 1, 'Nenhum revisor achou problema.']);
  pedidos = api((c, vez, papel) => (papel === 'principal' ? [fala('ok')] : c.model === 'gpt-y' ? [fala('nunca entrego')] : vez === 1 ? [usa('report_findings', { findings: [achado({ line: 1 })] })] : [fala('fim')]));
  await s.turno('r', opcoes(revisao(daqui1, outro)));
  assert.match(avisos.join('\n'), /gpt-y low não entregou a revisão: terminou sem entregar os achados/);
  assert.match(doPrincipal(pedidos)[0].texto, /Reviewers: gpt-x low\. Did not finish: gpt-y low\./);
  await assert.rejects(s.turno('r', opcoes(revisao(outro))), /Nenhum revisor terminou/);
  // Chegou ao limite e ninguém quer seguir: os revisores param e o pedido termina.
  const l = leOrcamento('1k');
  pedidos = api(() => [usa('read_file', { path: 'a.js' })]);
  const perguntas = [];
  await assert.rejects(s.turno('r', opcoes({ ...revisao(daqui1), orcamento: () => l, ui: { ...mudo, passouDoTeto: async (_, x) => { perguntas.push(x.usado); return 'para'; } } })), /O limite de gasto acabou antes/);
  assert.deepEqual([perguntas.length, pedidos.length], [1, 1]);
  // Esc
  const c = new AbortController();
  api(() => { c.abort(); return [usa('read_file', { path: 'a.js' })]; });
  await assert.rejects(s.turno('r', opcoes({ ...revisao(daqui1), sinal: c.signal })));
  assert.equal(s.revisores, null);
  s.fecha();
});

// ---------- a tela ----------

function monta() {
  const salvos = {};
  const t = new Tui({ lista: [daqui1, deFora], modelo: daqui1, auto: false, salva: (c) => Object.assign(salvos, c) });
  t.tela = { limpa() {}, desenha() {}, saida: { columns: 100, rows: 30 } };
  t.pede = () => {};
  const enviados = [];
  t.envia = async (p, o) => { enviados.push([p, o]); };
  t.sessao = { historico: [], turnos: [], registro: { pedidos: [] } };
  return { t, salvos, enviados, escolhe: (i) => t.menu.escolhe(t.menu.itens[i]) };
}

test('/advisor na tela: liga, confirma a empresa uma vez, plan, off; e o que está errado é dito', async () => {
  const { t, salvos, escolhe } = monta();
  await t.comando('/advisor gpt-x:high');
  assert.deepEqual([t.menu, t.conselheiro.modelo.slug, salvos.conselheiro], [null, 'gpt-x', { modelo: 'gpt-x', esforco: 'high', plano: false }]);
  await t.comando('/advisor plan');
  assert.equal(t.conselheiro.plano, true);
  await t.comando('/advisor anthropic/opus:low');
  assert.match(t.menu.titulo, /também vai para anthropic, pelo OpenRouter/);
  await escolhe(0); // o Enter distraído não envia
  assert.equal(t.conselheiro.modelo.slug, 'gpt-x');
  await t.comando('/advisor anthropic/opus:low'); await escolhe(1);
  assert.deepEqual([t.conselheiro.modelo.slug, t.conselheiro.plano, salvos.destinos], ['anthropic/opus', true, ['openrouter/anthropic']]);
  t.controle = new AbortController();
  assert.equal(t.opcoes().conselheiro, t.conselheiro);
  t.controle = null;
  await t.comando('/advisor'); // menu: desligado, plano, modelos
  assert.deepEqual(t.menu.itens.map((i) => i.rotulo), ['desligado', 'não ler mais os planos', 'gpt-x', 'anthropic/opus']);
  await escolhe(0);
  assert.deepEqual([t.conselheiro, salvos.conselheiro], [null, undefined]);
  await assert.rejects(t.comando('/advisor nada'), /Modelo desconhecido/);
  await assert.rejects(t.comando('/advisor gpt-x,anthropic/opus'), /um modelo só/);
});

test('/review na tela: with, fix e o de sempre', async () => {
  const { t, enviados, escolhe } = monta();
  await t.comando('/review'); await t.comando('/review o login'); await t.comando('/review fix the login');
  assert.deepEqual(enviados.map(([p]) => p), [REVISAR, `${REVISAR}\n\nFocus on: o login`, `${REVISAR}\n\nFocus on: fix the login`]);
  await t.comando('/review fix');
  assert.equal(enviados.length, 3);
  assert.match(t.blocos.at(-1).texto, /Ainda não há revisão/);
  t.sessao.registro.pedidos.push(`${CONFERIR}\n\nx`);
  await t.comando('/review fix'); await t.comando('/review fix 2');
  assert.deepEqual(enviados.slice(3).map(([p]) => p), [CONSERTAR, `${CONSERTAR}\n\nOnly these numbers: 2.`]);
  await t.comando('/review with gpt-x:high,anthropic/opus,gpt-x:high on main o cache');
  await escolhe(1);
  const [p, { revisao }] = enviados.at(-1);
  assert.equal(p, '/review with gpt-x:high,anthropic/opus,gpt-x:high on main o cache');
  assert.deepEqual([revisao.revisores.map((r) => r.modelo.slug), revisao.alvo, revisao.foco], [['gpt-x', 'anthropic/opus'], 'main', 'o cache']);
  await assert.rejects(t.comando('/review with'), /Diga com quem/);
});
