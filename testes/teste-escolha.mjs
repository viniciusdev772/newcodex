// /effort auto e /model auto: a pergunta, a resposta aceita letra por letra, e o pedido que segue mesmo quando a escolha falha.
import assert from 'node:assert/strict';
import { after, beforeEach, test } from 'node:test';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';

const raiz = fs.realpathSync(fs.mkdtempSync(path.join(os.tmpdir(), 'newcodex-e-')));
process.env.USERPROFILE = process.env.HOME = path.join(raiz, 'casa');
process.env.LANG = process.env.LC_ALL = 'pt_BR.UTF-8';
const daqui = process.cwd();
after(() => { process.chdir(daqui); fs.rmSync(raiz, { recursive: true, force: true, maxRetries: 10, retryDelay: 300 }); });
globalThis.WebSocket = undefined;
const { PASTA, gravaJson } = await import('../src/provedores/auth.mjs');
const { Sessao } = await import('../src/agente/agente.mjs');
const { comecou, instrucao, leResposta, leve, material, opcoesDe } = await import('../src/agente/escolha.mjs');
const { Tui } = await import('../src/tela/tui.mjs');
const { Tela } = await import('../src/tela/tela.mjs');
const { stripVTControlCharacters } = await import('node:util');
assert.ok(PASTA.startsWith(raiz), 'o teste não pode tocar no login real');

let n = 0;
beforeEach(() => {
  process.chdir(fs.mkdirSync(path.join(raiz, `p${n++}`, 'x'), { recursive: true }) && path.join(raiz, `p${n - 1}`));
  gravaJson(path.join(PASTA, 'auth.json'), { client_id: 'c', access_token: 'a', refresh_token: 'r', expira: Date.now() + 3.6e6 });
});

const astra = { slug: 'gpt-6.3-astra', esforcos: ['low', 'medium', 'high'], padrao: 'medium', contexto: 200_000, descricao: 'For complex work.' };
const luna = { slug: 'gpt-6-luna', esforcos: ['low', 'medium', 'high', 'xhigh'], padrao: 'high', contexto: 200_000 };
const fora = { slug: 'a/b', esforcos: ['low', 'high'], padrao: 'high' };
const lista = [astra, luna, fora];

const feito = (item) => ({ type: 'response.output_item.done', item });
const usa = (name, args) => feito({ type: 'function_call', call_id: `${Math.random()}`, name, arguments: JSON.stringify(args) });
const fala = (text) => feito({ type: 'message', role: 'assistant', content: [{ type: 'output_text', text }] });
/** Servidor falso. A escolha é a chamada sem ferramentas: `escolhas` são as respostas dela, em ordem; uma função decide o que acontece. */
function api({ escolhas = [], passos = [] } = {}) {
  const [aParte, conversa] = [[], []];
  globalThis.fetch = async (url, o) => {
    if (String(url).endsWith('/models')) return Response.json({ models: lista.slice(0, 2).map((m) => ({ slug: m.slug, visibility: 'list', max_context_window: 200_000, supported_reasoning_levels: m.esforcos.map((effort) => ({ effort })) })) });
    const corpo = JSON.parse(o.body);
    const escolha = !corpo.tools;
    const evs = escolha ? escolhas[aParte.push(corpo) - 1] : passos[conversa.push(corpo) - 1] ?? [fala('fim')];
    if (typeof evs === 'function') return evs(o.signal);
    const corpoSse = escolha ? [{ type: 'response.output_text.delta', delta: evs }] : evs;
    return new Response([...corpoSse, { type: 'response.completed', response: { model: corpo.model, usage: { input_tokens: 10, output_tokens: 1 } } }].map((e) => `data: ${JSON.stringify(e)}\n\n`).join(''));
  };
  return { aParte, conversa, usados: () => conversa.map((c) => `${c.model} ${c.reasoning.effort}`) };
}
const mudo = { mensagem() {}, texto() {}, raciocinio() {}, aviso() {}, ferramenta() {}, resultado() {}, uso() {}, aprova: async () => 'sim' };
const opcoes = (escolher, extra) => ({ modelo: astra, ui: mudo, auto: () => true, sinal: new AbortController().signal, escolher: { lista, ...escolher }, ...extra });

test('as opções: esforços do modelo, modelos do plano só no primeiro pedido, e nunca os do OpenRouter', () => {
  const nomes = (o) => opcoesDe({ modelo: astra, primeiro: true, ...o, escolher: { lista, ...o.escolher } }).map((x) => x.nome);
  assert.deepEqual(nomes({ escolher: { esforco: true } }), ['low', 'medium', 'high']);
  assert.deepEqual(nomes({ escolher: { modelo: true } }), ['gpt-6.3-astra', 'gpt-6-luna']);
  assert.deepEqual(nomes({ escolher: { modelo: true }, esforco: 'xhigh' }), ['gpt-6-luna']); // o esforço que você fixou manda
  assert.equal(nomes({ escolher: { modelo: true, esforco: true } }).length, 7);
  assert.deepEqual(nomes({ escolher: { modelo: true, esforco: true }, primeiro: false }), ['low', 'medium', 'high']);
  assert.equal(nomes({ escolher: { modelo: true }, modelo: fora }).length, 1);
  assert.deepEqual(nomes({ escolher: { esforco: true }, modelo: { slug: 'x', esforcos: [] } }), []);
});

test('quem escolhe é o leve do mesmo provedor; a resposta vale só se for uma opção, sem adivinhar', () => {
  assert.deepEqual(leve(astra, lista), { modelo: luna, esforco: 'low' });
  assert.deepEqual(leve(fora, lista), { modelo: fora, esforco: 'low' });
  assert.deepEqual(leve({ slug: 'x', esforcos: ['minimal', 'low'] }, []), { modelo: { slug: 'x', esforcos: ['minimal', 'low'] }, esforco: 'minimal' });
  const o = opcoesDe({ escolher: { esforco: true }, modelo: astra });
  assert.equal(leResposta(' high\n', o).esforco, 'high');
  for (const t of ['', 'High', 'high.', 'xhigh', 'I would use high', 'low high']) assert.equal(leResposta(t, o), undefined, t);
});

test('a pergunta: opções como devem voltar, e só fatos curtos sobre o pedido', () => {
  const dois = { modelo: true, esforco: true, lista };
  const i = instrucao(opcoesDe({ escolher: dois, modelo: astra, primeiro: true }), { escolher: dois });
  assert.match(i, /- gpt-6\.3-astra: low, medium, high \(default: medium\)\. For complex work\.\n- gpt-6-luna: /);
  assert.match(i, /the model, one space, the effort/);
  const so = instrucao(opcoesDe({ escolher: { esforco: true }, modelo: astra }), { escolher: { esforco: true } });
  assert.match(so, /Options: low, medium, high \(default: medium\)[\s\S]*only the effort/);
  assert.doesNotMatch(so, /whole conversation/);
  const pedido = [{ type: 'input_text', text: 'veja [Imagem 1]' }, { type: 'input_text', text: 'Attachment [Imagem 1]: 10x10, saved at /x.png' }, { type: 'input_image', image_url: 'data:SEGREDO' }];
  const m = material(pedido, { registro: { pedidos: ['um', 'dois', 'três', 'quatro'], respostas: ['posso fazer?'] }, planejando: true, atual: 'high', contexto: 9000 });
  assert.match(m, /Plan mode[\s\S]*Images attached: 1\.[\s\S]*last request used high[\s\S]*9000 tokens[\s\S]*- dois\n- três\n- quatro\n\n# End of the agent's last answer\nposso fazer\?\n\n# The next request\nveja \[Imagem 1\]$/);
  assert.doesNotMatch(m, /SEGREDO|- um/);
  assert.match(material('Continue', { objetivo: { texto: 'migrar tudo' } }), /Goal mode[\s\S]*# The next request\nmigrar tudo$/);
  assert.ok(material('x'.repeat(100_000), { registro: { pedidos: ['y'.repeat(9000)], respostas: ['z'.repeat(9000)] } }).length < 5500);
  assert.equal(comecou([{ type: 'message', role: 'developer' }, { type: 'message', role: 'user' }]), false);
  assert.equal(comecou([{ type: 'message', role: 'user' }, { type: 'reasoning' }]), true);
});

test('/effort auto: decide a cada pedido, à parte, e o modelo da conversa não fica sabendo', async () => {
  const s = api({ escolhas: ['high', 'low'] });
  const vistos = [];
  const o = opcoes({ esforco: true }, { ui: { ...mudo, escolheu: (x) => vistos.push(x.esforco) } });
  const sessao = new Sessao();
  await sessao.turno('ache o vazamento', o);
  await sessao.turno('agora o README', o);
  assert.deepEqual(s.usados(), ['gpt-6.3-astra high', 'gpt-6.3-astra low']);
  assert.deepEqual(vistos, ['high', 'low']);
  assert.deepEqual(s.aParte.map((c) => [c.model, c.reasoning.effort]), [['gpt-6-luna', 'low'], ['gpt-6-luna', 'low']]);
  assert.match(s.aParte[1].input[1].content, /last request used high/);
  assert.doesNotMatch(s.aParte[0].input[1].content, /last request used/);
  assert.doesNotMatch(JSON.stringify(s.conversa[1].input), /You pick the settings/);
  assert.deepEqual([sessao.gasto.pedidos, sessao.gasto.entrada], [4, 40]); // a escolha entra no consumo
  sessao.fecha();
});

test('resposta sem sentido, erro ou demora: segue no padrão, ou no esforço de antes, e depois de três desiste de esperar', async () => {
  const nunca = () => new Promise(() => {}); // nem escuta o sinal, como uma conexão que não abre
  const s = api({ escolhas: ['muito difícil', () => Response.json({ error: { message: 'x' } }, { status: 500 }), 'low', nunca, nunca, nunca, 'high'] });
  const avisos = [];
  const o = opcoes({ esforco: true, prazo: 30 }, { esforco: 'high', ui: { ...mudo, aviso: (t) => avisos.push(t) } });
  const sessao = new Sessao();
  const inicio = Date.now();
  for (let i = 0; i < 7; i++) await sessao.turno(`pedido ${i}`, o);
  assert.ok(Date.now() - inicio < 3500);
  assert.deepEqual(s.usados().map((x) => x.split(' ')[1]), ['medium', 'medium', 'low', 'low', 'low', 'low', 'low']); // trocar de esforço no meio perderia o cache
  assert.equal(s.aParte.length, 6);
  assert.deepEqual(avisos, ['a escolha automática falhou 3 vezes seguidas: esta conversa segue sem ela']);
  sessao.fecha();
});

test('Esc durante a escolha para na hora, sem chamar o modelo, e o pedido fica na conversa', async () => {
  const c = new AbortController();
  const s = api({ escolhas: [() => { setTimeout(() => c.abort(), 10); return new Promise(() => {}); }, 'gpt-6-luna low'] });
  const sessao = new Sessao();
  const dois = { modelo: true, esforco: true };
  await assert.rejects(sessao.turno('oi', opcoes(dois, { sinal: c.signal })), { name: 'AbortError' });
  assert.equal(s.conversa.length, 0);
  assert.deepEqual(sessao.registro.pedidos, ['oi']);
  await sessao.turno('de novo', opcoes(dois)); // ninguém respondeu ainda: este é que escolhe o modelo
  assert.deepEqual(s.usados(), ['gpt-6-luna low']);
  assert.equal(Sessao.abre(sessao.id).modeloAuto, 'gpt-6-luna');
  sessao.fecha();
});

test('/model auto: numa chamada só com o esforço, no primeiro pedido, e a conversa retomada lembra', async () => {
  const s = api({ escolhas: ['gpt-6-luna xhigh', 'medium'] });
  const sessao = new Sessao();
  sessao.prepara(astra);
  sessao.guarda({ type: 'message', role: 'user', content: 'I ran this command myself' }); // !comando antes do primeiro pedido
  const o = opcoes({ modelo: true, esforco: true });
  await sessao.turno('a', o);
  await sessao.turno('b', { ...o, modelo: luna }); // quem chama passa o escolhido, como faz a tela
  assert.deepEqual(s.usados(), ['gpt-6-luna xhigh', 'gpt-6-luna medium']);
  assert.equal(s.aParte.length, 2);
  assert.match(s.aParte[1].input[0].content, /Options: low, medium, high, xhigh/);
  assert.equal(Sessao.abre(sessao.id).modeloAuto, 'gpt-6-luna');
  sessao.fecha();
  // só o modelo: o segundo pedido não pergunta nada
  const t = api({ escolhas: ['gpt-6-luna'] });
  const outra = new Sessao();
  await outra.turno('a', opcoes({ modelo: true }, { esforco: 'low' }));
  await outra.turno('b', opcoes({ modelo: true }, { esforco: 'low', modelo: luna }));
  assert.deepEqual([t.aParte.length, ...t.usados()], [1, 'gpt-6-luna low', 'gpt-6-luna low']);
  outra.fecha();
});

test('/dual manda no modo plano; no objetivo decide uma vez, pelo texto dele; desligado e grátis não perguntam', async () => {
  const s = api({ escolhas: ['low', 'high', 'low'], passos: [[fala('plano')], [fala('fim')], [fala('fim')], [fala('fim')]] });
  const sessao = new Sessao();
  await sessao.turno('planeje', opcoes({ esforco: true }, { planejando: true, planejar: { modelo: luna, esforco: 'xhigh' } }));
  assert.deepEqual([s.aParte.length, ...s.usados()], [0, 'gpt-6-luna xhigh']);
  await sessao.turno('planeje', opcoes({ esforco: true }, { planejando: true }));
  assert.match(s.aParte[0].input[1].content, /Plan mode/);
  assert.equal(s.usados()[1], 'gpt-6.3-astra low');
  await sessao.turno('oi', opcoes({}, { esforco: 'high' }));
  await sessao.turno('oi', opcoes({ esforco: true }, { modelo: { ...astra, slug: 'gpt:free' } }));
  assert.equal(s.aParte.length, 1);
  assert.deepEqual(s.usados().slice(2), ['gpt-6.3-astra high', 'gpt:free medium']);
  sessao.fecha();

  const g = api({ escolhas: ['high', 'DONE'] }); // a segunda chamada à parte é a conferência
  const objetivo = new Sessao();
  await objetivo.turno('Continue de onde parou', opcoes({ esforco: true }, { objetivo: { texto: 'migrar os testes' } }));
  assert.match(g.aParte[0].input[1].content, /Goal mode[\s\S]*migrar os testes$/);
  assert.deepEqual([g.aParte.length, ...g.usados()], [2, 'gpt-6.3-astra high']);
  assert.equal(objetivo.turnos[0].veredito.estado, 'done');
  objetivo.fecha();
});

test('recado escrito durante o trabalho não decide de novo, e o plano ligado no meio da escolha vale', async () => {
  fs.writeFileSync('a.txt', 'x');
  const s = api({ escolhas: ['high', () => { Object.assign(sessao.opcoes, sessao.opcoes.planejar, { planejando: true }); return Response.json({}, { status: 500 }); }], passos: [[usa('read_file', { path: 'a.txt' })]] });
  const recados = [['mais isto'], []];
  const sessao = new Sessao();
  await sessao.turno('a', opcoes({ esforco: true }, { recados: () => recados.shift() ?? [] }));
  assert.deepEqual([s.aParte.length, ...s.usados()], [1, 'gpt-6.3-astra high', 'gpt-6.3-astra high']);
  await sessao.turno('b', opcoes({ esforco: true }, { planejar: { modelo: luna, esforco: 'xhigh' } }));
  assert.equal(s.usados()[2], 'gpt-6-luna xhigh');
  sessao.fecha();
});

function monta(extra) {
  const salvo = {};
  const tui = new Tui({ lista, modelo: astra, auto: true, sugerir: false, salva: (c) => Object.assign(salvo, c), ...extra });
  tui.tela = new Tela({ columns: 160, rows: 30, write() { return true; } });
  tui.troca(new Sessao());
  const desenha = tui.tela.desenha.bind(tui.tela);
  tui.tela.desenha = (l, c) => { tui.quadro = l.map(stripVTControlCharacters); desenha(l, c); };
  const pe = () => { tui.desenha(); return tui.quadro.findLast((l) => l.includes('plano ChatGPT') || l.includes('OpenRouter US')).split(' · ')[0].trim(); };
  return { tui, salvo, pe, infos: () => tui.blocos.filter((b) => b.tipo === 'info').map((b) => b.texto) };
}

test('na tela: o rodapé diz o escolhido, a linha só aparece quando muda, e escolher à mão desliga', async () => {
  const s = api({ escolhas: ['gpt-6-luna high', 'high', 'medium', 'gpt-6.3-astra medium'] });
  const { tui, salvo, pe, infos } = monta();
  assert.equal(pe(), 'gpt-6.3-astra medium');
  await tui.comando('/effort auto');
  await tui.comando('/model auto');
  assert.deepEqual([salvo.escolher, salvo.modelo, salvo.esforco], [{ modelo: true, esforco: true }, 'gpt-6.3-astra', undefined]);
  assert.equal(pe(), 'gpt-6.3-astra medium (auto)');
  await tui.envia('a');
  assert.equal(pe(), 'gpt-6-luna high (auto)');
  await tui.envia('b');
  await tui.envia('c');
  assert.deepEqual(infos().filter((t) => t.startsWith('Automático:')), ['Automático: gpt-6-luna high', 'Automático: gpt-6-luna medium']);
  assert.deepEqual(s.usados(), ['gpt-6-luna high', 'gpt-6-luna high', 'gpt-6-luna medium']);
  tui.guardaConfig();
  assert.equal(salvo.modelo, 'gpt-6.3-astra'); // o escolhido é da conversa, não da configuração
  const { id } = tui.sessao;
  await tui.comando('/new');
  assert.equal(pe(), 'gpt-6.3-astra medium (auto)');
  tui.retoma(id);
  assert.equal(pe(), 'gpt-6-luna high (auto)'); // o modelo dela, no padrão dele até o próximo pedido

  await tui.comando('/effort high');
  assert.deepEqual([salvo.escolher, salvo.esforco], [{ modelo: true, esforco: false }, 'high']);
  await tui.comando('/model gpt-6-luna');
  assert.deepEqual([salvo.escolher, salvo.modelo, pe()], [{ modelo: false, esforco: false }, 'gpt-6-luna', 'gpt-6-luna high']);
  await tui.envia('d');
  assert.equal(s.aParte.length, 3);
  await tui.comando('/model auto'); // com a conversa andando, só na próxima
  assert.match(infos().at(-1), /a partir da próxima conversa. Esta continua com gpt-6-luna/);

  await tui.comando('/dual gpt-6-luna:xhigh gpt-6.3-astra:low');
  assert.deepEqual([salvo.escolher, pe()], [{}, 'gpt-6.3-astra low']);
  await tui.comando('/effort auto');
  tui.alternaPlano(true);
  assert.equal(pe(), 'gpt-6-luna xhigh'); // no plano, o do /dual, sem "auto"
  tui.alternaPlano(false);
  assert.equal(pe(), 'gpt-6.3-astra medium (auto)');
  await tui.comando('/effort');
  assert.deepEqual([tui.menu.itens.at(-1).valor, tui.menu.i], ['auto', 4]);
  tui.menu = null;
  tui.sessao.fecha();
});

test('no OpenRouter o modelo não é automático, e o esforço quem escolhe é o próprio modelo', async () => {
  const { tui, salvo } = monta({ modelo: fora });
  await tui.comando('/model auto');
  assert.match(tui.blocos.at(-1).texto, /só para os do plano ChatGPT/);
  assert.equal(salvo.escolher, undefined);
  await tui.comando('/effort auto');
  assert.match(tui.blocos.at(-1).texto, /o a\/b escolhe/);
  tui.sessao.fecha();
});

test('exec --model auto --effort auto: escolhe, diz o que escolheu e responde', async () => {
  const s = api({ escolhas: ['gpt-6-luna xhigh'] });
  gravaJson(path.join(PASTA, 'config.json'), { modelo: 'gpt-6.3-astra', esforco: 'high' });
  const [argv, escreve, sai, codigo] = [process.argv, process.stderr.write, process.stdout.write, process.exitCode];
  let erro = '';
  process.argv = [...argv.slice(0, 2), 'exec', '-m', 'auto', '-e', 'auto', 'oi'];
  process.stderr.write = (t) => { erro += t; return true; };
  process.stdout.write = (t, ...r) => (t === 'fim\n' ? true : sai.call(process.stdout, t, ...r));
  try {
    await import('../src/cli.mjs');
    for (let i = 0; i < 200 && !/tokens enviados|Erro:/.test(erro); i++) await new Promise((ok) => { setTimeout(ok, 20); });
  } finally { process.argv = argv; process.stderr.write = escreve; process.stdout.write = sai; process.exitCode = codigo; }
  assert.match(stripVTControlCharacters(erro), /· automático: gpt-6-luna xhigh\n[\s\S]*2 chamadas/);
  assert.deepEqual(s.usados(), ['gpt-6-luna xhigh']);
});

test('/model auto com esforço fixado: quando só um modelo o aceita, ou a escolha falha, vai um que aceita', async () => {
  const s = api();
  const sessao = new Sessao();
  await sessao.turno('oi', opcoes({ modelo: true }, { esforco: 'xhigh' })); // o astra, de partida, não aceita xhigh
  assert.deepEqual([s.aParte.length, ...s.usados()], [0, 'gpt-6-luna xhigh']);
  sessao.fecha();
});

test('--effort de uma execução não vira o de sempre ao mudar outra coisa', () => {
  const salvos = [];
  const t = new Tui({ lista, modelo: astra, escolher: { esforco: true }, mcp: Promise.resolve(null), salva: (c) => salvos.push(c) });
  t.guardaConfig();
  assert.ok(!('esforco' in salvos[0]) && !('escolher' in salvos[0]) && !('modelo' in salvos[0]));
  t.mexeuNoModelo = true;
  t.guardaConfig();
  assert.deepEqual([salvos[1].modelo, salvos[1].escolher], ['gpt-6.3-astra', { esforco: true }]);
});

test('Game Dev com /model auto: o esforço do modo não limita os modelos, e é o do modelo escolhido', async () => {
  const jogo = { especial: 'game', escolher: { lista, modelo: true } };
  const { aParte, usados } = api({ escolhas: ['gpt-6.3-astra', 'gpt-6.3-astra'] });
  for (const extra of [{}, { esforcoFixo: 'low', esforco: 'low' }]) {
    const s = new Sessao();
    await s.turno('um jogo', { ...opcoes({}, { modelo: luna, esforco: 'xhigh', ...jogo }), ...extra });
    s.fecha();
  }
  assert.match(JSON.stringify(aParte[0]), /gpt-6\.3-astra/); // ele não tem xhigh, e mesmo assim concorre
  assert.deepEqual(usados(), ['gpt-6.3-astra high', 'gpt-6.3-astra low']);
});
