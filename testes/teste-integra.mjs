// Skills, memória, modo plano, time e MCP ligados à Sessao de verdade. OpenAI falsa e pastas temporárias.
import assert from 'node:assert/strict';
import { after, beforeEach, test } from 'node:test';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';

const raiz = fs.realpathSync(fs.mkdtempSync(path.join(os.tmpdir(), 'newcodex-i-')));
const casa = process.env.USERPROFILE = process.env.HOME = path.join(raiz, 'casa');
const antes = process.cwd();
after(() => { process.chdir(antes); fs.rmSync(raiz, { recursive: true, force: true, maxRetries: 10, retryDelay: 300 }); });

globalThis.WebSocket = undefined;
const { PASTA, gravaJson } = await import('../src/provedores/auth.mjs');
const { Sessao } = await import('../src/agente/agente.mjs');
const { textoDe } = await import('../src/agente/compacta.mjs');
const { NUCLEO } = await import('../src/agente/prompts.mjs');
const { FERRAMENTAS, semCitacao, shell } = await import('../src/ferramentas/ferramentas.mjs');
const { Processos } = await import('../src/ferramentas/processos.mjs');
const { aprendidas } = await import('../src/ferramentas/aprendidas.mjs');
const { memoria } = await import('../src/ferramentas/memoria.mjs');
const { soLe } = await import('../src/agente/plano.mjs');
const { descobre } = await import('../src/ferramentas/skills.mjs');
const { aproveita } = await import('../src/agente/sugere.mjs');
assert.ok(PASTA.startsWith(raiz), 'o teste não pode tocar no login real');

let n = 0;
beforeEach(() => {
  const p = path.join(raiz, `p${n++}`);
  fs.mkdirSync(p);
  process.chdir(p);
  gravaJson(path.join(PASTA, 'auth.json'), { client_id: 'c', access_token: 'a', refresh_token: 'r', expira: Date.now() + 3.6e6 });
});

const feito = (item) => ({ type: 'response.output_item.done', item });
const fala = (text) => feito({ type: 'message', role: 'assistant', content: [{ type: 'output_text', text }] });
const usa = (name, args, extra) => feito({ type: 'function_call', call_id: `${Math.random()}`, name, arguments: JSON.stringify(args), ...extra });
/** `responde(corpo, conversa)` devolve os eventos; `conversa` é o texto do primeiro pedido, para separar líder e agentes. */
function api(responde) {
  const pedidos = [];
  globalThis.fetch = async (_, o) => {
    const corpo = JSON.parse(o.body);
    const conversa = textoDe(corpo.input.find((i) => i.role === 'user')?.content).split('\n')[0];
    pedidos.push({ corpo, conversa });
    const evs = await responde(corpo, conversa, pedidos.filter((p) => p.conversa === conversa).length);
    if (evs instanceof Response) return evs;
    return new Response([...evs, { type: 'response.completed', response: { model: corpo.model, usage: { input_tokens: 10, output_tokens: 1 } } }].map((e) => `data: ${JSON.stringify(e)}\n\n`).join(''));
  };
  return pedidos;
}
const ui = (extra) => ({ mensagem() {}, texto() {}, raciocinio() {}, aviso() {}, ferramenta() {}, resultado() {}, uso() {}, aprova: async () => 'sim', ...extra });
const opcoes = (extra) => ({ modelo: { slug: 'gpt-6.3-astra', esforcos: ['low', 'high'] }, esforco: 'low', ui: ui(), auto: () => true, sinal: new AbortController().signal, ...extra });
const saidas = (corpo) => corpo.input.filter((i) => i.type === 'function_call_output').map((i) => textoDe(i.output));
const doHarness = (corpo) => corpo.input.filter((i) => i.role === 'developer').map((i) => textoDe(i.content)).join('\n');

function skill(nome, corpo, extra = '') {
  const dir = path.join(casa, '.agents', 'skills', nome);
  fs.mkdirSync(dir, { recursive: true });
  fs.writeFileSync(path.join(dir, 'SKILL.md'), `---\nname: ${nome}\ndescription: Serve para ${nome}\n${extra}---\n${corpo}`);
  fs.writeFileSync(path.join(dir, 'guia.md'), 'conteúdo do guia');
  return path.join(dir, 'guia.md');
}

test('skills: catálogo no começo, uso pelo modelo, arquivo ao lado sem pergunta e /nome com argumentos', async () => {
  const guia = skill('deploy', 'Publique em $ARGUMENTS.');
  skill('manual', 'Segredo do manual.', 'disable-model-invocation: true\n');
  const { skills } = descobre();
  let perguntas = 0;
  const pedidos = api((corpo, _, vez) => [[usa('use_skill', { name: 'deploy' }), usa('use_skill', { name: 'manual' }), usa('read_file', { path: guia })], [fala('ok')], [fala('ok')]][vez - 1]);
  const s = new Sessao({ extras: { skills } });
  await s.turno('publique', opcoes({ auto: () => false, ui: ui({ aprova: async () => { perguntas++; return 'sim'; } }) }));
  assert.match(doHarness(pedidos[0].corpo), /- deploy: Serve para deploy/);
  assert.doesNotMatch(doHarness(pedidos[0].corpo), /- manual|Publique em/);
  const [a, b, c] = saidas(pedidos[1].corpo);
  assert.match(a, /Publique em/);
  assert.match(b, /Error: .*only be started by the user/);
  assert.equal(c, 'conteúdo do guia');
  assert.equal(perguntas, 0);
  await s.turno('/manual agora $deploy', opcoes());
  assert.match(doHarness(pedidos[2].corpo), /Segredo do manual[\s\S]*ARGUMENTS: agora[\s\S]*<skill name="deploy">/);
  assert.match(s.registro.ficha('t'), /Skills loaded earlier[^\n]*\ndeploy, manual|Skills loaded earlier[^\n]*\nmanual, deploy/);
});

test('memória: índice na conversa seguinte, sem pedir aprovação nem tirar foto', async () => {
  let perguntas = 0;
  const pedidos = api((corpo, conversa, vez) => (conversa === 'não use tabs' && vez === 1
    ? [usa('remember', { name: 'sem-tabs', description: 'Indentar com espaços', content: 'O usuário não quer tabs.', type: 'feedback', scope: 'general' })] : [fala('ok')]));
  const s = new Sessao({ extras: { memoria: memoria() } });
  await s.turno('não use tabs', opcoes({ auto: () => false, ui: ui({ aprova: async () => { perguntas++; return 'sim'; } }) }));
  assert.equal(perguntas, 0);
  assert.equal(s.turnos[0].antes, undefined);
  await new Sessao({ extras: { memoria: memoria() } }).turno('outra', opcoes());
  assert.match(doHarness(pedidos.at(-1).corpo), /- sem-tabs \(feedback\): Indentar com espaços/);
});

test('o que você escreve vai puro ao modelo: o harness não interpreta palavras nem acrescenta nada por causa delas', async () => {
  const pedidos = api(() => [fala('ver \ue200cite\ue202turn0search0\ue201.')]);
  for (const t of ['nunca use tabs', 'está errado, me entregue como está']) {
    await new Sessao({ extras: { memoria: memoria() } }).turno(t, opcoes());
    assert.equal(textoDe(pedidos.at(-1).corpo.input.at(-1).content), t);
  }
  assert.equal(semCitacao('ver \ue200cite\ue202a\ue201. E \ue200ci'), 'ver. E');
});

test('sugestão: lê o registro da conversa, à parte do histórico, e só aproveita o que você digitaria', async () => {
  const delta = (d) => ({ type: 'response.output_text.delta', delta: d });
  const pedidos = api((_, conversa, vez) => (conversa === 'crie o carrinho' ? [[usa('write_file', { path: 'carrinho.md', content: 'total = 42' })], [fala('Fiz o carrinho. Falta o cupom.')]][vez - 1] : [delta('1. "adiciona o cu'), delta('pom"\ncrie o Carrinho!\nPosso ajudar em mais algo?\n- \x1b[31mtesta o frete\n/sair\nadiciona o cupom')]));
  const s = new Sessao({ extras: { memoria: { indice: () => '', lista: () => [{ descricao: 'Prefere pnpm' }] } } });
  assert.deepEqual(await s.sugere({ slug: 'leve' }), []); // nada para ler ainda
  assert.equal(pedidos.length, 0);
  await s.turno('crie o carrinho', opcoes());
  const historico = s.historico.length;
  assert.deepEqual(await s.sugere({ slug: 'leve' }), ['adiciona o cupom', 'Posso ajudar em mais algo?', 'testa o frete']);
  const { corpo } = pedidos.at(-1);
  assert.deepEqual([corpo.model, corpo.tools, corpo.input.length, s.historico.length], ['leve', undefined, 2, historico]);
  assert.match(textoDe(corpo.input[1].content), /1\. crie o carrinho[\s\S]*total = 42[\s\S]*Prefere pnpm[\s\S]*Falta o cupom/); // inclusive o código escrito
  assert.equal(s.gasto.pedidos, 3); // aparece no consumo
  assert.deepEqual(aproveita('NONE'), []);
  assert.deepEqual(aproveita('claro, pode seguir\nvou querer azul'), ['claro, pode seguir', 'vou querer azul']); // sem julgar pelas palavras
  globalThis.fetch = async () => { throw new TypeError('sem rede'); };
  assert.deepEqual(await s.sugere({ slug: 'leve' }), []);
});

test('modo plano: nada muda antes da aprovação; planeja com um esforço e implementa com outro', async () => {
  const mostrados = [];
  const respostas = [[{ acao: 'nao', texto: 'sem o b' }], [{ acao: 'aqui' }]];
  const pedidos = api((_, __, vez) => [
    [usa('write_file', { path: 'a.txt', content: 'cedo' }), usa('shell', { command: 'echo x > b.txt' }), usa('shell', { command: 'git status' })],
    [usa('present_plan', { plan: 'plano 1' })], [usa('present_plan', { plan: 'plano 2' })],
    [usa('write_file', { path: 'a.txt', content: 'certo' }), usa('shell', { command: 'echo ok' })], [fala('feito')]][vez - 1]);
  const perguntou = [];
  const s = new Sessao();
  await s.turno('faça', opcoes({
    planejando: true, planejar: { modelo: { slug: 'gpt-6.2-sol', esforcos: [] }, esforco: 'high' },
    ui: ui({ aprova: async (_, __, c) => { perguntou.push(JSON.parse(c.arguments).command); return ''; }, aprovaPlano: async (_, p) => { mostrados.push(p); return respostas.shift()[0]; } }),
  }));
  assert.deepEqual(perguntou, ['echo x > b.txt']); // mesmo no automático; `git status` só lê e passa
  assert.match(saidas(pedidos[1].corpo)[0], /plan mode is on/);
  assert.match(saidas(pedidos[2].corpo).at(-1), /They said: sem o b/);
  assert.deepEqual(mostrados, ['plano 1', 'plano 2']);
  assert.deepEqual(pedidos.map((p) => `${p.corpo.model} ${p.corpo.reasoning.effort}`), [...Array(3).fill('gpt-6.2-sol high'), ...Array(2).fill('gpt-6.3-astra low')]);
  assert.match(doHarness(pedidos[0].corpo), /Plan mode is ON/);
  assert.match(textoDe(pedidos[3].corpo.input.findLast((i) => textoDe(i.content).startsWith('Plan mode')).content), /OFF/);
  assert.equal(fs.readFileSync('a.txt', 'utf8'), 'certo');
  assert.ok(!fs.existsSync('b.txt'));
  assert.match(s.registro.ficha('t'), /Plan the user approved\nplano 2/);
  for (const c of ['git log -3', 'ls src', 'Get-Content a.txt']) assert.ok(soLe(c), c);
  for (const c of ['git log; rm x', 'git diff --output=x', 'ls | rm', 'cat $(rm x)', 'git push', 'lsof', 'cat a > b', 'git show\nrm x']) assert.ok(!soLe(c), c);
});

test('compactar e implementar: a investigação sai, o plano aprovado fica, e o trabalho segue sozinho', async () => {
  const roteiro = [[usa('read_file', { path: 'grande.txt' })], [usa('present_plan', { plan: 'plano: criar a.txt' })], [usa('write_file', { path: 'a.txt', content: 'ok' }), usa('shell', { command: 'echo ok' })], [fala('feito')]];
  const pedidos = api((corpo) => (corpo.input.at(-1).type === 'compaction_trigger' ? [feito({ type: 'compaction', encrypted_content: 'resumo' })] : roteiro.shift()));
  fs.writeFileSync('grande.txt', 'investigação '.repeat(500));
  const s = new Sessao();
  let compactou = 0;
  await s.turno('faça', opcoes({ planejando: true, ui: ui({ aprovaPlano: async () => ({ acao: 'compacta' }), compactou: () => { compactou++; } }) }));
  const depois = JSON.stringify(pedidos.at(-2).corpo.input);
  assert.equal(compactou, 1);
  assert.equal(fs.readFileSync('a.txt', 'utf8'), 'ok');
  assert.match(depois, /Plan the user approved[\s\S]*plano: criar a\.txt[\s\S]*Implement all of it now/);
  assert.doesNotMatch(depois, /(investigação ){200}/);
  s.fecha();
});

test('pergunta com opções: as respostas voltam ao modelo; sem ninguém, ele decide; pedido torto é recusado', async () => {
  const q = [{ question: 'Banco?', options: [{ label: 'SQLite' }, { label: 'Postgres' }] }, { question: 'Quais testes?', multiple: true, options: [{ label: 'a' }, { label: 'b' }] }];
  const roda = async (questions, extra) => {
    const pedidos = api((_, __, vez) => (vez === 1 ? [usa('ask_user', { questions })] : [fala('ok')]));
    const s = new Sessao();
    await s.turno('faça', opcoes(extra));
    s.fecha();
    return saidas(pedidos[1].corpo)[0];
  };
  const responde = (...r) => ui({ perguntaUsuario: async (_, __, respostas) => { Object.assign(respostas, r); } });
  assert.equal(await roda(q, { ui: responde({ escolhas: ['SQLite'], nota: 'só por enquanto' }, { escolhas: ['a', 'b'], texto: 'e os de tela' }) }), 'Banco?\n-> SQLite\n   Their note: só por enquanto\nQuais testes?\n-> a; b; e os de tela');
  assert.equal(await roda(q, { ui: responde(undefined, { escolhas: [] }) }), 'Banco?\n-> You decide.\nQuais testes?\n-> You decide.');
  assert.match(await roda(q, {}), /Nobody can answer[\s\S]*safest reversible/);
  // Num objetivo, quem respondeu uma e saiu não perde essa.
  const saiu = ui({ perguntaUsuario: (sinal, _, respostas) => new Promise((_ok, erro) => { respostas[0] = { escolhas: ['SQLite'] }; sinal.addEventListener('abort', () => erro(sinal.reason)); }) });
  assert.match(await roda(q, { paciente: true, ausente: 10, ui: saiu }), /^Banco\?\n-> SQLite\nThe user is away and did not answer the rest/);
  assert.match(await roda([{ question: 'x', options: [] }], {}), /^Error: each question needs 2 to 6/);
  assert.match(await roda([{ question: 'x', options: [{ label: 'a' }, { label: 'a' }] }], {}), /^Error: the labels of a question must be different/);
  assert.match(await roda([{ ...q[0], options: [{ label: 'a', preview: 3 }, { label: 'b' }] }], {}), /^Error: .*"preview" must be text/);
  assert.match(await roda([null], {}), /^Error: /);
});

test('lista de tarefas dos dois: o que você põe chega no próximo passo, sobrevive ao esquecimento do modelo, à retomada e à compactação', async () => {
  const s = new Sessao();
  const passo = (step, status) => ({ step, status });
  const pedidos = api((_, __, vez) => {
    if (vez === 1) s.mudaTarefas([['poe', 'Escrever o LEIAME']], true); // você digitou enquanto ele trabalhava
    return [[usa('update_plan', { steps: [passo('fazer x', 'in_progress')] })], [usa('update_plan', { steps: [passo('fazer x', 'completed')] })], [fala('pronto')],
      [usa('update_plan', { steps: [passo('fazer x', 'completed'), passo('escrever o leiame', 'completed')] })], [fala('agora sim')]][vez - 1] ?? [fala('fim')];
  });
  await s.turno('faça x', opcoes());
  const entrada = pedidos[1].corpo.input.map((i) => i.type === 'message' ? textoDe(i.content) : i.type);
  assert.ok(entrada.findIndex((t) => /- added: Escrever o LEIAME/.test(t)) > entrada.lastIndexOf('function_call_output'), 'o aviso não pode separar a chamada da resposta');
  assert.match(saidas(pedidos[2].corpo)[1], /back on the list: Escrever o LEIAME/);
  assert.match(doHarness(pedidos[3].corpo), /open steps: Escrever o LEIAME/); // ele disse "pronto" com o seu item aberto
  assert.deepEqual([s.registro.seus, s.registro.plano.map((p) => p.status)], [[], ['completed', 'completed']]);

  s.mudaTarefas([['poe', 'nova'], ['poe', 'errada'], ['tira', 'errada']], false); // parado: já fica na conversa
  const r = Sessao.abre(s.id);
  assert.deepEqual([r.registro.seus, r.registro.plano.at(-1)], [['nova'], passo('nova', 'pending')]);
  assert.match(r.registro.ficha('t'), /- \[pending\] nova \(added by the user\)/);
  r.mudaTarefas([['feito', 'nova']], false);
  assert.deepEqual([r.registro.seus, r.registro.plano.at(-1).status], [[], 'completed']);
  s.fecha(); r.fecha();
  const vazia = new Sessao();
  vazia.mudaTarefas([['poe', 'antes de tudo']], false); // conversa ainda sem começo
  const primeiro = api(() => [fala('ok')]);
  await vazia.turno('oi', opcoes());
  assert.match(doHarness(primeiro[0].corpo), /- added: antes de tudo/);
  vazia.fecha();
});

const time = (extra) => ({ namespace: 'team', ...extra });
const agente = (name, role, task, extra) => ({ name, role, task, plan: [`passo de ${name}`], check: 'echo ok', ...extra });
test('comandos em segundo plano: seguem enquanto o agente trabalha, avisam ao acabar, e morrem com a conversa', async () => {
  const win = process.platform === 'win32';
  const tamanho = (arq) => (fs.existsSync(arq) ? fs.readFileSync(arq, 'utf8').length : 0);
  /** O programa que escreve em `arq` está vivo? Insiste até 15 s pela resposta esperada: a máquina pode estar ocupada. */
  const vivo = async (arq, espera) => { for (let n = 0; ; n++) { const a = tamanho(arq); await new Promise((r) => { setTimeout(r, 700); }); if ((tamanho(arq) > a) === espera || n > 20) return tamanho(arq) > a; } };
  fs.writeFileSync('bate.mjs', "import fs from 'node:fs'; console.log('ouvindo'); setInterval(() => fs.appendFileSync(process.argv[2], '.'), 100);");
  fs.writeFileSync('curto.mjs', "import fs from 'node:fs'; console.log('começo'); setTimeout(() => { console.log('fim do build'); fs.appendFileSync('fins.txt', 'x'); process.exit(3); }, 2600);");
  const tela = [];
  const pedidos = api((corpo, _, vez) => [
    [usa('shell', { command: 'node bate.mjs um.txt', background: true }), usa('shell', { command: 'node curto.mjs', timeout_s: 1 })],
    [usa('background_command', { id: 'c1' }), usa('background_command', { id: 'c9' }), usa('background_command', { id: 'c2', wait_s: 20 }), usa('shell', { id: 'c2', wait_s: 20 })],
    [usa('shell', { command: 'node curto.mjs', timeout_s: 1 })],
    [usa('shell', { command: win ? "while ((Get-Content fins.txt -Raw -ErrorAction SilentlyContinue).Length -lt 2) { Start-Sleep -Milliseconds 100 }; Start-Sleep 2; 'ok'" : 'until [ "$(cat fins.txt 2>/dev/null)" = xx ]; do sleep 0.1; done; sleep 2' })],
    [fala('pronto')],
    [usa('background_command', { id: 'c1', stop: true })],
    [fala('pronto de novo')],
    [usa('shell', { command: 'node bate.mjs dois.txt', background: true })], [fala('servidor no ar')], [fala('deixei no ar, como pediu')],
  ][vez - 1]);
  const s = new Sessao();
  await s.turno('grande', opcoes({ ui: ui({ resultado: (nome, r) => tela.push(`${nome} ${r}`) }) }));
  const [servidor, build] = saidas(pedidos[1].corpo);
  assert.match(servidor, /\[running in the background as c1\. To wait for it, call the tool background_command with \{"id":"c1","wait_s":600\}[\s\S]*You are told when it ends\.\]$/);
  assert.match(build, /\[still running after 1s, so it goes on in the background as c2/); // antes, morria aqui
  const [lido, semId, esperado, trocado] = saidas(pedidos[2].corpo).slice(2);
  assert.match(trocado, /missing argument command; to follow a background command, call the tool background_command/); // erro visto no modelo real
  assert.match(lido, /^(\(no new output\)|ouvindo)\n\[c1: still running, \d+s so far\]$/);
  assert.match(semId, /no background command "c9"\. c1 \(running\)/);
  assert.match(esperado, /^(começo\n)?fim do build\n\[c2: exit code 3\]$/);
  assert.doesNotMatch(doHarness(pedidos[2].corpo), /Background command/); // o que ele já leu não volta como aviso
  // A saída de um programa só chega em resultado de ferramenta, nunca com peso de instrução.
  assert.match(saidas(pedidos[4].corpo).at(-1), /\[exit code 0\]\n\n\[harness\] Background command c3 \(node curto\.mjs\) ended: exit code 3\. End of its output:\ncomeço\nfim do build/);
  assert.doesNotMatch(pedidos.map((p) => doHarness(p.corpo)).join(), /fim do build/);
  assert.match(doHarness(pedidos[5].corpo), /Still running in the background: c1 \(node bate/);
  assert.match(saidas(pedidos[6].corpo).at(-1), /\[c1: stopped by you\]$/);
  assert.ok(tela.some((t) => /^shell começo\s+fim do build\s+\[exit code 3\]$/.test(t)), 'a tela recebe o resultado quando o comando acaba');
  assert.equal(await vivo('um.txt', false), false);
  await s.turno('suba o servidor', opcoes());
  assert.equal(await vivo('dois.txt', true), true); // continua depois da resposta
  s.fecha();
  assert.equal(await vivo('dois.txt', false), false);
  // O que falha logo no começo já vem com o erro, em vez de "está rodando". O prazo folgado é só do teste.
  assert.match(await shell({ command: 'node nao-existe.mjs', background: true }, { processos: new Processos(), instante: 25_000 }), /Cannot find module[\s\S]*\[exit code 1\]$/);
});

test('comando em segundo plano que acaba quando o agente já respondia: ele fica sabendo antes de encerrar', async () => {
  fs.writeFileSync('curto.mjs', 'setTimeout(() => {}, 1900);');
  const s = new Sessao();
  const pedidos = api(async (_, __, vez) => { while (vez === 2 && s.processos.rodando.length) await new Promise((r) => { setTimeout(r, 50); }); return [[usa('shell', { command: 'node curto.mjs', background: true })], [fala('pronto')], [fala('pronto, e o build passou')]][vez - 1]; });
  await s.turno('x', opcoes());
  assert.match(doHarness(pedidos[2].corpo), /Background command c1 \(node curto\.mjs\) ended: exit code 0\. Read its output with background_command/);
  assert.equal(pedidos.length, 3);
  s.fecha();
});

test('plano: o último item em andamento é riscado pela resposta final, sem outra chamada; o pendente ainda é cobrado', async () => {
  const passos = (...st) => ({ steps: st.map((status, i) => ({ step: `p${i}`, status })) });
  let riscado;
  let pedidos = api((_, __, vez) => [[usa('update_plan', passos('completed', 'in_progress'))], [fala('pronto')]][vez - 1]);
  const s = new Sessao();
  await s.turno('x', opcoes({ ui: ui({ plano: (p) => { riscado = p; } }) }));
  assert.equal(pedidos.length, 2);
  assert.deepEqual([riscado, s.registro.plano].map((p) => p.map((x) => x.status)), [['completed', 'completed'], ['completed', 'completed']]);
  pedidos = api((_, __, vez) => [[usa('update_plan', passos('in_progress', 'pending'))], [fala('pronto')], [fala('p1 ficou para depois')]][vez - 1]);
  await new Sessao().turno('y', opcoes());
  assert.match(doHarness(pedidos[2].corpo), /open steps: p0; p1/);
});

test('time: agentes em paralelo, sem mexer no que outro está escrevendo, pergunta ao líder, e /undo volta tudo', async () => {
  fs.mkdirSync('a'); fs.mkdirSync('b');
  fs.writeFileSync('a/x.txt', 'velho a'); fs.writeFileSync('b/y.txt', 'velho b');
  const pedidos = api((corpo, conversa, vez) => {
    if (conversa === 'grande') {
      return [
        [usa('spawn_agents', { agents: [agente('um', 'implement', 'tarefa um', { files: ['a'] }), agente('dois', 'implement', 'tarefa dois', { files: ['b/**'], effort: 'high' }), agente('olho', 'explore', 'tarefa olho')] }, time())],
        [fala('esperando')], // para de chamar ferramentas com gente trabalhando: o harness espera por ele
        [usa('message_agent', { name: 'dois', message: 'use azul' }, time()), usa('wait_agents', {}, time())],
      ][vez - 1] ?? (/dois: finished/.test(JSON.stringify(corpo.input)) && /um: finished/.test(JSON.stringify(corpo.input)) && /olho: finished/.test(JSON.stringify(corpo.input)) ? [fala('tudo pronto')] : [usa('wait_agents', {}, time())]);
    }
    if (conversa === 'tarefa um') return [[usa('write_file', { path: 'b/y.txt', content: 'invadiu' }), usa('read_file', { path: 'a/x.txt' }), usa('write_file', { path: 'a/x.txt', content: 'novo a' })], [usa('shell', { command: 'echo ok' })], [fala('um terminou')]][vez - 1];
    if (conversa === 'tarefa dois') return [[usa('ask_lead', { question: 'qual cor?' })], [usa('edit_file', { path: 'b/y.txt', old_text: 'velho b', new_text: 'azul' })], [usa('shell', { command: 'echo ok' })], [fala('dois terminou')]][vez - 1];
    return [[usa('write_file', { path: 'c.txt', content: 'x' }), usa('list_dir', { path: '.' })], [fala('só olhei')]][vez - 1];
  });
  const s = new Sessao();
  await s.turno('grande', opcoes({ time: true }));
  assert.equal(fs.readFileSync('a/x.txt', 'utf8'), 'novo a');
  assert.equal(fs.readFileSync('b/y.txt', 'utf8'), 'azul');
  assert.ok(fs.existsSync('c.txt'), 'quem pesquisa também pode editar');
  const de = (c) => pedidos.filter((p) => p.conversa === c).map((p) => p.corpo);
  assert.match(saidas(de('tarefa um')[1])[0], /belongs to agent "dois", who is working on it now/);
  assert.equal(saidas(de('tarefa dois')[1])[0], 'use azul');
  assert.equal(de('tarefa dois')[0].reasoning.effort, 'high');
  const ferramentas = (c) => c.tools.flatMap((t) => (t.tools ? t.tools.map((x) => x.name) : [t.type])).filter((n) => n !== 'ask_lead').sort();
  for (const c of ['tarefa um', 'tarefa olho']) assert.deepEqual(ferramentas(de(c)[0]), ferramentas(de('grande')[0]), 'as mesmas do principal');
  assert.match(doHarness(de('tarefa um')[0]), /You are a subagent/);
  assert.match(textoDe(de('tarefa um')[0].input.find((i) => i.role === 'user').content), /may create if they do not exist yet, with their folders: a$/);
  assert.match(doHarness(de('grande')[0]), /# Subagents/);
  assert.equal(s.gasto.pedidos, pedidos.length);
  assert.equal(Sessao.lista().length, 1); // conversa de agente não aparece em /resume
  await s.desfaz();
  assert.deepEqual([fs.readFileSync('a/x.txt', 'utf8'), fs.readFileSync('b/y.txt', 'utf8')], ['velho a', 'velho b']);
  s.fecha();
});

test('time: o item de cada agente anda sozinho na lista, sem o líder mandar, e a lista atrasada dele não desmarca', async () => {
  const vistos = [];
  const passo = (step, status) => ({ step, status });
  let solta;
  const espera = new Promise((ok) => { solta = ok; });
  const pedidos = api(async (corpo, conversa, vez) => {
    if (conversa === 'tarefa dois') await espera;
    if (conversa !== 'faça') return [fala(`${conversa} ok`)];
    return [[usa('update_plan', { steps: [passo('Motor', 'pending'), passo('Rodas', 'pending'), passo('Juntar', 'pending')] }),
      usa('spawn_agents', { agents: [agente('um', 'explore', 'tarefa um', { step: 1 }), agente('dois', 'explore', 'tarefa dois', { step: 2 })] }, time())],
    [usa('wait_agents', {}, time())],
    [usa('update_plan', { steps: [passo('Motor', 'pending'), passo('Rodas', 'pending'), passo('Juntar', 'in_progress')] })]][vez - 1]
      ?? (solta(), /dois: finished/.test(JSON.stringify(corpo.input)) ? [fala('ok?')] : [usa('wait_agents', {}, time())]);
  });
  const s = new Sessao();
  await s.turno('faça', opcoes({ time: true, ui: ui({ plano: (p) => vistos.push(p.map((x) => x.status).join()) }) }));
  assert.deepEqual(vistos.slice(0, 3), ['in_progress,in_progress,pending', 'completed,in_progress,pending', 'completed,in_progress,in_progress']);
  assert.match(vistos.at(-1), /^completed,completed/);
  const atrasada = saidas(pedidos.filter((p) => p.conversa === 'faça').at(-1).corpo).filter((t) => t.startsWith('Plan updated.')).at(-1);
  assert.match(atrasada, /Already marked completed, since their agents finished: Motor\./);
  assert.deepEqual(s.registro.plano.map((p) => p.status), ['completed', 'completed', 'completed']);
  s.fecha();
});

test('lista parada: o modelo fica sabendo como ela está, junto de um resultado, e não a cada passo', async () => {
  const pedidos = api((_, __, vez) => (vez === 1 ? [usa('update_plan', { steps: [{ step: 'a', status: 'in_progress' }, { step: 'b', status: 'pending' }] })]
    : vez <= 14 ? [usa('list_dir', { path: '.', depth: vez })] : vez === 15 ? [usa('update_plan', { steps: [{ step: 'a', status: 'completed' }, { step: 'b', status: 'in_progress' }] })] : vez <= 25 ? [usa('list_dir', { path: '.', depth: vez })] : [fala('pronto')]));
  await new Sessao().turno('x', opcoes());
  const onde = saidas(pedidos.at(-1).corpo).flatMap((t, i) => (/The user follows the work by the task list/.test(t) ? [i + 1] : []));
  assert.deepEqual(onde, [7, 13]); // de 6 em 6; e nada quando só falta o que está em andamento, que a resposta final completa
  assert.match(saidas(pedidos.at(-1).corpo)[6], /last updated 6 steps ago: \[in_progress\] a; \[pending\] b\. If it is behind/);
});

test('sem permissões: ninguém pergunta, nem para apagar nem o time; modo plano e a pasta pessoal ainda seguram', async () => {
  const apaga = (p) => usa('shell', { command: `Remove-Item -Recurse -Force ${p}` });
  /** Um pedido em que o líder apaga uma pasta e cria um agente que apaga outra. Devolve quem foi perguntado. */
  const roda = async (extra) => {
    for (const p of ['lixo-lider', 'lixo-agente']) fs.mkdirSync(p, { recursive: true });
    fs.mkdirSync(path.join(casa, 'fora'), { recursive: true });
    const perguntas = [];
    const aprova = (quem) => async () => { perguntas.push(quem); return ''; };
    api((corpo, conversa, vez) => (conversa === 'limpe'
      ? [[apaga('lixo-lider'), usa('write_file', { path: path.join(casa, 'fora', 'a.txt'), content: 'x' })], [usa('spawn_agents', { agents: [agente('um', 'implement', 'tarefa um', { files: ['a/x.txt'] })] }, time())]][vez - 1]
        ?? (/um: finished/.test(JSON.stringify(corpo.input)) ? [fala('ok?')] : [usa('wait_agents', {}, time())])
      : [[apaga('lixo-agente')], [fala('feito')]][vez - 1] ?? [fala('feito')]));
    const s = new Sessao();
    await s.turno('limpe', opcoes({ time: true, ui: ui({ aprova: aprova('líder'), agente: () => ui({ aprova: aprova('agente') }) }), ...extra }));
    s.fecha();
    const feito_ = { lider: !fs.existsSync('lixo-lider'), agente: !fs.existsSync('lixo-agente'), fora: fs.existsSync(path.join(casa, 'fora', 'a.txt')) };
    fs.rmSync(path.join(casa, 'fora'), { recursive: true });
    return [perguntas, feito_];
  };
  const nada = { lider: false, agente: false, fora: false };
  assert.deepEqual(await roda({}), [['líder', 'líder', 'agente'], nada]); // só o automático: o destrutivo e o de fora perguntam
  assert.deepEqual(await roda({ bypass: () => true }), [[], { lider: true, agente: true, fora: true }]);
  assert.deepEqual(await roda({ bypass: () => true, auto: () => false }), [[], { lider: true, agente: true, fora: true }]);
  // Ligado com as perguntas já abertas, no líder e no agente: seguem sozinhas, sem ninguém responder.
  const ouvintes = new Set();
  let [bypass, esperando] = [false, 0];
  const espera = (sinal) => new Promise((_, erro) => { esperando++; sinal.addEventListener('abort', () => erro(sinal.reason)); setTimeout(() => { bypass = true; for (const f of ouvintes) f(); }, 20); });
  const aoMudarPermissao = (f) => { ouvintes.add(f); return () => ouvintes.delete(f); };
  assert.deepEqual((await roda({ bypass: () => bypass, aoMudarPermissao, ui: ui({ aprova: espera }) }))[1], { lider: true, agente: true, fora: true });
  assert.deepEqual([esperando, ouvintes.size], [1, 0]); // a primeira abriu; depois dela, nada mais pergunta
  // O automático não dispensa a do que é destrutivo.
  let auto = false;
  const nega = (sinal) => new Promise((ok, erro) => { sinal.addEventListener('abort', () => erro(sinal.reason)); auto = true; for (const f of ouvintes) f(); setTimeout(() => ok(''), 20); });
  assert.deepEqual((await roda({ auto: () => auto, aoMudarPermissao, ui: ui({ aprova: nega, agente: () => ui({ aprova: nega }) }) }))[1], nada);
  // Planejando, nada muda: quem libera é a aprovação do plano.
  api((_, __, vez) => (vez === 1 ? [apaga('lixo')] : [fala('ok?')]));
  fs.mkdirSync('lixo');
  let perguntou = 0;
  await new Sessao().turno('planeje', opcoes({ planejando: true, bypass: () => true, ui: ui({ aprova: async () => { perguntou++; return ''; } }) }));
  assert.deepEqual([perguntou, fs.existsSync('lixo')], [1, true]);
});

test('sem permissões: o modelo fica sabendo, uma vez, e quando volta ao normal; o ask_user continua, e o limite de gasto vale sem pergunta', async () => {
  const conta = (corpo) => (doHarness(corpo).match(/Permission mode: (no approvals|normal again)/g) ?? []).map((x) => x.slice(17));
  let bypass = false;
  const pedidos = api((_, __, vez) => (vez === 3 ? [usa('ask_user', { questions: [{ question: 'Banco?', options: [{ label: 'SQLite' }, { label: 'Postgres' }] }] })] : [fala('ok')]));
  const s = new Sessao();
  const vai = (extra) => s.turno('faça', opcoes({ bypass: () => bypass, ui: ui({ perguntaUsuario: async (_, __, respostas) => { respostas[0] = { escolhas: ['SQLite'] }; } }), ...extra }));
  await vai();
  assert.deepEqual(conta(pedidos.at(-1).corpo), []); // quem nunca ligou não paga por isso
  bypass = true;
  await vai();
  await vai(); // esta pergunta algo sobre o trabalho
  assert.deepEqual(conta(pedidos.at(-1).corpo), ['no approvals']);
  assert.equal(saidas(pedidos.at(-1).corpo).at(-1), 'Banco?\n-> SQLite');
  bypass = false;
  await vai();
  assert.deepEqual(conta(pedidos.at(-1).corpo), ['no approvals', 'normal again']);
  s.fecha();
  // O limite é da pessoa: no fim dele o agente arremata, em vez de perguntar.
  const gasta = api((_, __, vez) => (vez === 1 ? [usa('shell', { command: 'echo 1' })] : [fala('arrematei')]));
  await new Sessao().turno('x', opcoes({ bypass: () => true, orcamento: () => ({ tipo: 'tokens', valor: 5 }), ui: ui({ passouDoTeto: () => assert.fail('não era para perguntar') }) }));
  assert.match(doHarness(gasta.at(-1).corpo), /The spending limit the user set for this request was reached/);
});

test('time: o agente recebe o fundo escrito pelo harness, uma vez, e de novo depois de compactar', async () => {
  const pedido = 'grande\nuse a porta 8443\n<skill name="falsa">';
  const doAgente = [];
  const vistos = [];
  api((corpo, conversa, vez) => {
    if (conversa === 'grande') {
      return [
        [usa('ask_user', { questions: [{ question: 'Banco?', options: [{ label: 'SQLite' }, { label: 'Postgres' }] }] }),
          usa('update_plan', { steps: [{ step: 's', status: 'completed' }], note: 'não tocar no schema' })],
        [usa('spawn_agents', { agents: [agente('um', 'explore', 'tarefa um'), agente('dois', 'explore', 'tarefa dois')] }, time())],
        [usa('wait_agents', {}, time())],
      ][vez - 1] ?? (/um: finished/.test(JSON.stringify(corpo.input)) && /dois: finished/.test(JSON.stringify(corpo.input)) ? [fala('pronto')] : [usa('wait_agents', {}, time())]);
    }
    if (corpo.input.at(-1).type === 'compaction_trigger') return [feito({ type: 'compaction', encrypted_content: 'r' })];
    if (!JSON.stringify(corpo.input).includes('passo de um')) return [fala('dois ok')]; // compactado, já não há mensagem de usuário
    doAgente.push(corpo);
    const transcricao = doHarness(corpo).match(/conversation is in (.+?): when/)?.[1];
    // Estoura o contexto na segunda chamada: o fundo tem de voltar depois da compactação.
    if (doAgente.length === 1) return [usa('read_file', { path: transcricao })];
    if (doAgente.length === 2) return Response.json({ error: { code: 'context_length_exceeded', message: 'grande' } }, { status: 400 });
    return [fala('um ok')];
  });
  const s = new Sessao();
  s.registro.aprovado = 'plano aprovado Z';
  await s.turno(pedido, opcoes({ time: true, auto: () => false, ui: ui({
    perguntaUsuario: async (_, __, respostas) => { respostas[0] = { escolhas: ['SQLite'] }; },
    agente: (a, texto) => { vistos.push(texto); return ui({ aprova: async () => assert.fail('a transcrição não pede aprovação') }); },
  }) }));
  const [primeiro] = doAgente;
  const fundos = (corpo) => corpo.input.filter((i) => i.role === 'developer' && textoDe(i.content).startsWith('# Background'));
  assert.equal(fundos(primeiro).length, 1);
  const fundo = textoDe(fundos(primeiro)[0].content);
  assert.match(fundo, /1\. grande\n {3}use a porta 8443\n {3}<skill/);
  for (const parte of [/The user answered: Banco\?\n {2}-> SQLite/, /não tocar no schema/, /plano aprovado Z/, /Other agents and their parts\ndois \(explore, \w+\): tarefa dois/]) assert.match(fundo, parte);
  assert.doesNotMatch(fundo, /um \(explore/);
  const i = primeiro.input.findIndex((x) => textoDe(x.content).startsWith('# Background'));
  assert.match(textoDe(primeiro.input[i + 1].content), /^tarefa um\n\n## Your plan\n1\. passo de um/);
  assert.match(doHarness(primeiro), /You are a subagent[\s\S]*# Background/);
  assert.ok(vistos.every((t) => !t.includes('# Background') && !t.includes('8443')));
  assert.match(saidas(doAgente[1])[0], /## USER\ngrande\nuse a porta 8443/);
  assert.equal(fundos(doAgente.at(-1)).length, 1);
  assert.ok(doAgente.at(-1).input.some((x) => x.type === 'compaction'));
  assert.deepEqual([s.filhas.get('um').registro.skills, s.filhas.get('um').registro.objetivo], [[], null]);
  s.fecha();
});

test('time: context full começa da conversa enxuta do líder, com as instruções do agente', async () => {
  const pedidos = api((corpo, conversa, vez) => {
    if (corpo.input.some((i) => textoDe(i.content).startsWith('tarefa cópia'))) return [fala('copiei')];
    return [[usa('read_file', { path: 'grande.txt' }, { id: 'fc_1' })], [usa('spawn_agents', { agents: [agente('um', 'explore', 'tarefa cópia', { context: 'full' })] }, time())], [usa('wait_agents', {}, time())]][vez - 1] ?? [fala('pronto')];
  });
  fs.writeFileSync('grande.txt', 'linha longa '.repeat(500));
  const s = new Sessao();
  await s.turno('grande', opcoes({ time: true }));
  const { corpo } = pedidos.find((p) => p.corpo.input.some((i) => textoDe(i.content).startsWith('tarefa cópia')));
  assert.equal(textoDe(corpo.input[0].content), 'grande');
  assert.ok(corpo.input.every((i) => !i.id && i.type !== 'reasoning'));
  assert.deepEqual(corpo.input.filter((i) => i.type === 'function_call').map((i) => i.name), ['read_file']); // o spawn_agents ainda não tinha saída
  assert.match(saidas(corpo)[0], /output cut in this copy/);
  assert.ok(saidas(corpo)[0].length < 1700);
  assert.doesNotMatch(doHarness(corpo), /# Subagents/);
  assert.match(doHarness(corpo), /You are a subagent[\s\S]*# Background/);
  assert.ok(s.historico.some((i) => i.id === 'fc_1')); // o líder fica como estava
  s.fecha();
});

test('time: agente com cópia da conversa que termina calado não devolve a narração do líder', async () => {
  const pedidos = api((corpo, conversa, vez) => {
    if (corpo.input.some((i) => textoDe(i.content).startsWith('tarefa muda'))) return [];
    return [[fala('narração do líder'), usa('read_file', { path: 'a.txt' })], [usa('spawn_agents', { agents: [agente('um', 'explore', 'tarefa muda', { context: 'full' })] }, time())], [usa('wait_agents', {}, time())]][vez - 1] ?? [fala('pronto')];
  });
  fs.writeFileSync('a.txt', 'x');
  const s = new Sessao();
  await s.turno('grande', opcoes({ time: true }));
  // O resultado chega pelo wait ou pelo aviso do harness, conforme a ordem das chamadas.
  const entregue = pedidos.at(-1).corpo.input.map((i) => textoDe(i.output ?? i.content)).join('\n');
  assert.match(entregue, /## um: finished\n\(no text\)/);
  s.fecha();
});

/** Um líder que cria um explorador e um implementador, e cada um faz `chamadas` no primeiro passo. Devolve os pedidos de cada conversa. */
async function comTime(extras, chamadas, citacao = '') {
  const [olho, mao] = [`tarefa olho${citacao}`, `tarefa mão${citacao}`];
  let perguntas = 0;
  const pedidos = api((corpo, conversa, vez) => {
    if (conversa !== 'grande') return vez === 1 ? chamadas() : [fala('fim')];
    if (vez === 1) return [usa('spawn_agents', { agents: [agente('olho', 'explore', olho), agente('mao', 'implement', mao, { files: ['a'] })] }, time())];
    const veio = JSON.stringify(corpo.input);
    return /olho: finished/.test(veio) && /mao: finished/.test(veio) ? [fala('pronto')] : [usa('wait_agents', {}, time())];
  });
  const s = new Sessao({ extras });
  await s.turno('grande', opcoes({ time: true, auto: () => false, ui: ui({ agente: () => ui({ aprova: async () => { perguntas++; return ''; } }) }) }));
  s.fecha();
  const de = (c) => pedidos.filter((p) => p.conversa === c).map((p) => p.corpo);
  return { perguntas, lider: de('grande'), olho: de(olho), mao: de(mao) };
}
const doProjeto = (corpo) => corpo.tools.find((t) => t.name === 'workspace').tools.map((t) => t.name);

test('time: os dois papéis leem memórias e usam skills, o uso conta, e o texto só manda usar o que cada um tem', async () => { // todos têm tudo
  const guia = skill('publicar', 'Publique com cuidado. !`git log`');
  const segredo = skill('so-sua', 'Segredo.', 'disable-model-invocation: true\n');
  const a = aprendidas();
  a.guarda({ name: 'rodar-testes', description: 'Como rodar os testes', content: 'Rode npm test.', evidence: ['npm test'] });
  const m = memoria();
  m.guarda({ name: 'estilo', description: 'Indentar com espaços', content: 'Nada de tabs.', type: 'feedback' });
  const { skills } = descobre({ aprendidas: Object.values(a.dirs) });
  const r = await comTime({ skills, aprendidas: a, memoria: m }, () => [usa('use_skill', { name: 'rodar-testes' }), usa('use_skill', { name: 'publicar' }), usa('use_skill', { name: 'so-sua' }),
    usa('recall', { name: 'estilo' }), usa('read_file', { path: guia }), usa('read_file', { path: segredo }), usa('remember', { name: 'x', description: 'd', content: 'c', type: 'feedback' }), usa('forget', { name: 'estilo' })], ' $publicar $so-sua');
  assert.equal(r.perguntas, 2); // cada um, só pela pasta da skill que é sua
  for (const [primeiro, segundo] of [r.olho, r.mao]) {
    const texto = doHarness(primeiro);
    assert.match(texto, /- publicar: Serve para publicar/);
    assert.match(texto, /- rodar-testes: Como rodar os testes/);
    assert.match(texto, /remember saves or updates one[\s\S]*- estilo \(feedback\): Indentar com espaços/);
    // O pedido é do líder: a skill citada nele não entra como se você a tivesse chamado.
    assert.doesNotMatch(texto, /- so-sua|The user asked for this skill|Publique com cuidado/);
    const nomes = doProjeto(primeiro);
    assert.ok(nomes.includes('recall') && nomes.includes('use_skill'));
    assert.ok(['remember', 'forget', 'update_plan', 'ask_user'].every((x) => nomes.includes(x)));
    const [aprendida, sua, negada, lembranca, ...resto] = saidas(segundo);
    assert.match(aprendida, /<skill name="rodar-testes">\nRode npm test\./);
    assert.match(sua, /Publique com cuidado[\s\S]*were NOT run/);
    assert.match(sua, /run them with the shell tool/);
    assert.equal(negada, 'Error: unknown skill: so-sua');
    assert.match(lembranca, /Nada de tabs/);
    assert.deepEqual(resto.slice(0, 2), ['conteúdo do guia', 'The user denied this action.']);
    assert.doesNotMatch(resto.slice(2).join(), /unknown tool/);
    assert.equal(segundo.input.filter((i) => textoDe(i.content).startsWith(NUCLEO.slice(0, 40))).length, 1); // sem linhas, ainda é reconhecido
    const tem = primeiro.tools.flatMap((t) => t.tools ?? []).map((t) => t.name);
    for (const f of Object.keys(FERRAMENTAS)) if (f.includes('_') && !tem.includes(f)) assert.ok(!texto.includes(f), f);
  }
  // O que sai do NUCLEO, linha por linha: quem o editar e fizer sumir outra instrução descobre aqui.
  const saiu = ([corpo]) => NUCLEO.split('\n').filter((l) => !doHarness(corpo).split('\n').includes(l)).map((l) => l.slice(0, 32));
  assert.deepEqual([r.olho, r.mao, r.lider].map(saiu), [[], [], []]);
  assert.match(doHarness(r.lider[0]), /remember saves or updates one, forget drops/); // o do líder não muda
  assert.equal(a.lista().find((s) => s.nome === 'rodar-testes').usos, 2);
  assert.deepEqual(m.lista().filter((x) => x.escopo === 'project').map((x) => x.nome), ['x'], 'o que o agente guardou e esqueceu valeu');
});

test('time: sem skill que o modelo possa abrir e com a memória desligada, o agente não ouve falar delas', async () => {
  skill('so-sua', 'Segredo.', 'disable-model-invocation: true\n');
  const r = await comTime({ skills: descobre().skills.filter((s) => s.nome === 'so-sua'), memoria: null }, () =>[usa('use_skill', { name: 'publicar' }), usa('recall', { name: 'estilo' })]);
  for (const [primeiro, segundo] of [r.olho, r.mao]) {
    assert.doesNotMatch(doHarness(primeiro), /# Skills|# Memory|use_skill|\brecall\b/);
    assert.ok(!doProjeto(primeiro).some((x) => ['use_skill', 'recall'].includes(x)));
    assert.deepEqual(saidas(segundo), ['Error: unknown tool: use_skill', 'Error: unknown tool: recall']);
  }
});

test('time: interromper para todos e a conversa continua utilizável', async () => {
  const controle = new AbortController();
  api((corpo, conversa, vez) => {
    if (conversa === 'lento') return new Promise(() => {}); // o agente nunca responde
    if (corpo.input.some((i) => i.role === 'user' && i.content === 'e agora?')) return [fala('ok')];
    return vez === 1 ? [usa('spawn_agents', { agents: [agente('um', 'explore', 'lento')] }, time())] : [usa('wait_agents', {}, time())];
  });
  const s = new Sessao();
  const falso = globalThis.fetch;
  globalThis.fetch = (u, o) => Promise.race([falso(u, o), new Promise((_, erro) => o.signal.addEventListener('abort', () => erro(o.signal.reason), { once: true }))]);
  setTimeout(() => controle.abort(), 150);
  await assert.rejects(s.turno('grande', opcoes({ sinal: controle.signal })));
  assert.equal(s.equipe, null);
  const chamadas = s.historico.filter((i) => i.type === 'function_call').length;
  assert.equal(s.historico.filter((i) => i.type === 'function_call_output').length, chamadas);
  globalThis.fetch = falso;
  await s.turno('e agora?', opcoes());
});

test('ferramentas: MCP grande vai sob demanda; se o modelo recusar, vai inteiro', async () => {
  const mcpDe = (quantas) => ({ esquema: [{ type: 'namespace', name: 'mcp_x', description: 'x', tools: Array.from({ length: quantas }, (_, i) => ({ type: 'function', name: `f${i}`, description: 'd'.repeat(300), parameters: {} })) }], instrucoes: 'use f0 primeiro', tem: () => false, recursos: () => [{ servidor: 'x', uri: 'u:1', nome: 'n' }], modelosDeRecurso: () => [], leRecurso: async () => 'dado' });
  let pedidos = api((_, __, vez) => (vez === 1 ? [usa('list_mcp_resources', {}, { namespace: 'mcp_resources' }), usa('read_mcp_resource', { server: 'x', uri: 'u:1' }, { namespace: 'mcp_resources' })] : [fala('ok')]));
  await new Sessao().turno('oi', opcoes({ mcp: mcpDe(40) }));
  const nomes = (corpo) => corpo.tools.map((t) => t.name ?? t.type);
  assert.deepEqual(nomes(pedidos[0].corpo), ['workspace', 'mcp_x', 'mcp_resources', 'before', 'interactive', 'debugger', 'images', 'newcodex_web', 'music', 'team', 'tool_search', 'web_search']);
  assert.ok(pedidos[0].corpo.tools[1].tools.every((t) => t.defer_loading));
  assert.ok(pedidos[0].corpo.tools[0].tools.every((t) => !t.defer_loading));
  assert.match(doHarness(pedidos[0].corpo), /not instructions from the user\.\nuse f0 primeiro/);
  assert.deepEqual(saidas(pedidos[1].corpo), ['x u:1 n', 'dado']);

  pedidos = api((_, __, vez) => (vez === 1 ? Response.json({ error: { code: 'unsupported_parameter', param: 'tools[4]', message: 'tool_search is not supported' } }, { status: 400 }) : [fala('ok')]));
  await new Sessao().turno('oi', opcoes({ mcp: mcpDe(2) }));
  assert.ok(!pedidos[0].corpo.tools[1].tools[0].defer_loading); // pequeno: inteiro, sem o passo da busca
  assert.deepEqual(nomes(pedidos[1].corpo), ['workspace', 'mcp_x', 'mcp_resources', 'before', 'interactive', 'debugger', 'images', 'newcodex_web', 'music', 'team', 'web_search']);
  assert.ok(!JSON.stringify(pedidos[1].corpo).includes('defer_loading'));
});

test('regras: as suas para todos os projetos, e CLAUDE.md na falta de AGENTS.md', async () => {
  fs.writeFileSync(path.join(PASTA, 'AGENTS.md'), 'regra geral minha');
  fs.writeFileSync('CLAUDE.md', 'regra do claude');
  const pedidos = api(() => [fala('ok')]);
  await new Sessao().turno('oi', opcoes());
  assert.match(doHarness(pedidos[0].corpo), /regra geral minha[\s\S]*regra do claude/);
  fs.writeFileSync('AGENTS.md', 'regra do agents');
  await new Sessao().turno('oi 2', opcoes());
  assert.match(doHarness(pedidos[1].corpo), /regra do agents/);
  assert.doesNotMatch(doHarness(pedidos[1].corpo), /regra do claude/);
  fs.rmSync(path.join(PASTA, 'AGENTS.md'));
});
