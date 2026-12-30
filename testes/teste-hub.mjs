// O `newcodex hub`: o que o servidor recusa, os terminais com um programa de mentira, os fios, e o que muda (e o que não muda) para o modelo.
import assert from 'node:assert/strict';
import { after, before, describe, test } from 'node:test';
import fs from 'node:fs';
import http from 'node:http';
import os from 'node:os';
import path from 'node:path';
import { stripVTControlCharacters } from 'node:util';
import { setTimeout as dorme } from 'node:timers/promises';

const raiz = fs.realpathSync.native(fs.mkdtempSync(path.join(os.tmpdir(), 'newcodex-hub-')));
process.env.USERPROFILE = process.env.HOME = path.join(raiz, 'casa');
const daqui = process.cwd();
after(() => { process.chdir(daqui); fs.rmSync(raiz, { recursive: true, force: true, maxRetries: 10, retryDelay: 300 }); });
const projeto = path.join(raiz, "pro jeto d'a");
fs.mkdirSync(projeto, { recursive: true });
process.chdir(projeto);

const { Ligacao, doAmbiente, recado } = await import('../src/hub/ligacao.mjs'); // antes dos fetch de mentira: ele guarda o de verdade
const { abreHub, apara } = await import('../src/hub/hub.mjs');
const { meio } = await import('../src/ferramentas/pty.mjs');
const deVerdade = globalThis.fetch;
globalThis.WebSocket = undefined;
const { PASTA, gravaJson } = await import('../src/provedores/auth.mjs');
const { Sessao } = await import('../src/agente/agente.mjs');
const { cofre } = await import('../src/ferramentas/cofre.mjs');
const { ehDeAgente, ehDeHook } = await import('../src/hooks/nomes.mjs');
const { Tui } = await import('../src/tela/tui.mjs');
assert.ok(PASTA.startsWith(raiz), 'o teste não pode tocar no login real');

const semTerminal = ['conpty', 'python'].includes(meio()) ? false : 'sem ConPTY nem python3';
const FALSO = [process.execPath, path.join(import.meta.dirname, 'hub', 'falso.mjs')];

test('o código sai do ambiente logo que é lido, e sem as duas variáveis não há ligação', () => {
  const env = { NEWCODEX_HUB: 'http://127.0.0.1:1', NEWCODEX_HUB_CODIGO: 'x', OUTRA: 'y' };
  assert.ok(doAmbiente(env) instanceof Ligacao);
  assert.deepEqual(env, { OUTRA: 'y' });
  const meio = { NEWCODEX_HUB_CODIGO: 'x' };
  assert.equal(doAmbiente(meio), null);
  assert.deepEqual(meio, {});
});

test('sem limite de turnos: só o Esc da pessoa segura as mensagens, e ela é avisada uma vez', () => {
  const l = new Ligacao('http://127.0.0.1:1', 'x');
  assert.equal(l.pega(), null);
  for (let i = 0; i < 500; i++) { l.chega({ de: 'a', texto: `${i}` }); assert.ok(l.pega()); assert.equal(l.presa(), false); }
  l.segura(); // Esc
  l.chega({ de: 'a', texto: 'mais uma' });
  l.chega({ de: 'b', texto: 'e outra' });
  assert.deepEqual([l.pega(), l.presa(), l.presa()], [null, true, false]);
  l.escreveu();
  const [{ text }] = l.pega();
  assert.match(text, /From "a"[\s\S]*mais uma[\s\S]*From "b"[\s\S]*e outra/);
});

test('quem pediu recebe a resposta final sozinho, uma vez, e só quando ela não depende de mais ninguém', async () => {
  const { hub, chamadas } = comHub();
  const enviadas = () => chamadas.splice(0).filter(([r]) => r === 'envia').map(([, c]) => [c.para, c.texto, c.resposta]);
  const time = (...vivos) => hub.chega({ time: { autonomia: 'livre', ligados: vivos.map((nome) => ({ nome, pasta: 'p', vivo: true })) } });
  time('A', 'B', 'C');
  await hub.terminou('ninguém pediu nada');
  assert.deepEqual(enviadas(), []);

  hub.chega({ de: 'A', texto: 'faça X' });
  assert.match(hub.pega()[0].text, /final answer goes back to "A" by itself/);
  await hub.terminou('X feito');
  await hub.terminou('outra coisa');
  assert.deepEqual(enviadas(), [['A', 'X feito', true]]);

  // Uma resposta não pede resposta: dois agentes não ficam se agradecendo.
  hub.chega({ de: 'A', texto: 'obrigado', resposta: true });
  assert.match(hub.pega()[0].text, /It answers what you sent/);
  await hub.terminou('de nada');
  assert.deepEqual(enviadas(), []);

  // A pede, e para responder preciso de B: a resposta espera a volta dele.
  hub.chega({ de: 'A', texto: 'faça Y' });
  hub.pega();
  await hub.envia('B', 'preciso de Z');
  await hub.terminou('pedi ao B');
  assert.deepEqual(enviadas(), [['B', 'preciso de Z', false]]);
  // Em círculo não trava: C pergunta no meio, e a dívida com ele é nova.
  hub.chega({ de: 'C', texto: 'e aí?' });
  hub.pega();
  await hub.terminou('para o C');
  assert.deepEqual(enviadas(), [['C', 'para o C', true]]);
  hub.chega({ de: 'B', texto: 'Z', resposta: true });
  hub.pega();
  await hub.terminou('Y feito');
  assert.deepEqual(enviadas(), [['A', 'Y feito', true]]);

  // Escrever a quem esperava já é a resposta; e quem fecha sem responder não deixa ninguém esperando.
  hub.chega({ de: 'A', texto: 'faça W' });
  hub.pega();
  await hub.envia('A', 'W feito');
  await hub.terminou('fim');
  assert.deepEqual(enviadas(), [['A', 'W feito', true]]);
  await hub.envia('B', 'mais uma');
  time('A', 'C');
  assert.match(hub.pega()[0].text, /From "B"[\s\S]*closed or unlinked before answering/);
});

test('o modelo sabe quem está ligado e quanto pode agir, sem perguntar, e de novo só quando muda', async () => {
  const { hub } = comHub();
  const time = (autonomia, ...nomes) => hub.chega({ time: { autonomia, ligados: nomes.map((nome) => ({ nome, pasta: 'p', vivo: true })) } });
  const pedidos = api([fala('1')], [fala('2')], [fala('3')]);
  const s = new Sessao({ extras: { hub } });
  const ditos = (i) => pedidos[i].input.filter((x) => x.role === 'developer' && JSON.stringify(x.content).includes('[hub] You run in a hub'));
  time('livre', 'B');
  await s.turno('um', opcoes());
  await s.turno('dois', opcoes());
  assert.deepEqual([ditos(0).length, ditos(1).length], [1, 1]);
  assert.match(JSON.stringify(ditos(0)), /\\"B\\" in p[\s\S]*autonomous mode/);
  time('pedido', 'B', 'C');
  await s.turno('três', opcoes());
  assert.equal(ditos(2).length, 2);
  assert.match(JSON.stringify(ditos(2)[1]), /\\"C\\" in p[\s\S]*when the user asks/);
  s.fecha();
});

test('o agente aberto herda a permissão que a pessoa deu a quem o abriu; fora do projeto, abrir pergunta como tudo lá fora', async () => {
  const abre = async (extra, folder) => {
    const { hub, chamadas } = comHub();
    api([usa('hub', { action: 'open', to: 'api', message: 'faça', ...(folder && { folder }) })]);
    let perguntas = 0;
    const s = new Sessao({ extras: { hub } });
    await s.turno('vai', opcoes({ ui: { ...mudo, aprova: async () => { perguntas++; return 'nao'; } }, ...extra }));
    s.fecha();
    return [perguntas, chamadas.filter(([r]) => r === 'abre').map(([, c]) => c.permissao)];
  };
  assert.deepEqual(await abre({}), [0, [undefined]]);
  assert.deepEqual(await abre({ auto: () => true }), [0, ['auto']]);
  assert.deepEqual(await abre({ auto: () => true, bypass: () => true }), [0, ['bypass']]);
  assert.deepEqual(await abre({ bypass: () => true, planejando: true }), [0, ['plan']]);
  assert.deepEqual(await abre({ auto: () => true }, raiz), [1, []]); // negada: nada abre
  assert.deepEqual(await abre({ bypass: () => true }, raiz), [0, ['bypass']]);
});

test('open: o modelo é o meu ou o que o agente escolheu, um pago pergunta uma vez, e o contexto da conversa vai junto', async () => {
  const lista = [{ slug: 'm', esforcos: ['low', 'high'] }, { slug: 'gpt-6-luna', esforcos: ['low'] }, { slug: 'openrouter/x/y', esforcos: [] }];
  const { hub, chamadas } = comHub();
  const abre = (mais) => usa('hub', { action: 'open', to: 'api', message: 'faça', ...mais });
  const pedidos = api([abre({})], [abre({ model: 'gpt-6-luna', effort: 'low' })], [abre({ model: 'não-há' })], [abre({ effort: 'max' })], [abre({ model: 'openrouter/x/y' })], [abre({ model: 'openrouter/x/y' })]);
  let perguntas = 0;
  const s = new Sessao({ extras: { hub } });
  await s.turno('o frete é grátis acima de 100', opcoes({ lista, modelo: lista[0], esforco: 'high', auto: () => true, ui: { ...mudo, aprova: async () => { perguntas++; return 'sim'; } } }));
  const abertos = chamadas.filter(([r]) => r === 'abre').map(([, c]) => c);
  assert.deepEqual(abertos.map((c) => [c.modelo, c.esforco]), [['m', 'high'], ['gpt-6-luna', 'low'], ['openrouter/x/y', undefined], ['openrouter/x/y', undefined]]);
  assert.equal(perguntas, 1);
  assert.match(pedidos[3].input.at(-1).output, /"não-há" is not available\. Call list_models/);
  assert.match(pedidos[4].input.at(-1).output, /m accepts effort low, high/);

  // Do outro lado: o contexto entra antes da tarefa, uma vez, e a conversa inteira ele lê sem perguntar.
  const { fundo } = abertos[0];
  assert.match(fundo.texto, /frete é grátis acima de 100/);
  const arquivo = path.join(PASTA, 'sessoes', `${fundo.id}.antes-lider.md`);
  assert.match(fs.readFileSync(arquivo, 'utf8'), /frete é grátis/);
  const outro = comHub().hub;
  outro.chega({ de: 'A', texto: 'faça', fundo });
  const dele = api([usa('read_file', { path: arquivo })]);
  const t = new Sessao({ extras: { hub: outro } });
  perguntas = 0;
  await t.turno(outro.pega(), opcoes({ ui: { ...mudo, aprova: async () => { perguntas++; return 'nao'; } } }));
  await t.turno('mais uma', opcoes());
  assert.equal(perguntas, 0);
  assert.match(dele[1].input.at(-1).output, /frete é grátis/);
  assert.equal(dele.at(-1).input.filter((i) => i.role === 'developer' && JSON.stringify(i.content).includes('acima de 100')).length, 1);
  assert.equal(outro.pegaFundo(), null);
  for (const x of [s, t]) x.fecha();
});

test('fechar um agente que outro agente abriu não pergunta; uma janela que a pessoa abriu, sim', async () => {
  const { hub, chamadas } = comHub();
  hub.chega({ time: { autonomia: 'livre', ligados: [{ nome: 'meu', pasta: 'p', vivo: true, por: 'A' }, { nome: 'dela', pasta: 'p', vivo: true }] } });
  api([usa('hub', { action: 'close', to: 'meu' })], [usa('hub', { action: 'stop', to: 'dela' })], [usa('hub', { action: 'close', to: 'dela' })]);
  let perguntas = 0;
  const s = new Sessao({ extras: { hub } });
  await s.turno('arrume', opcoes({ auto: () => true, ui: { ...mudo, aprova: async () => { perguntas++; return 'nao'; } } }));
  s.fecha();
  assert.deepEqual([perguntas, chamadas.map(([r, c]) => [r, c.para])], [1, [['fecha', 'meu'], ['para', 'dela']]]);
});

test('na tela: outro agente interrompe o turno, quem mais esperava fica sabendo, e as próximas mensagens continuam entrando', async () => {
  const { hub, chamadas } = comHub();
  const t = new Tui({ lista: [{ slug: 'm', esforcos: [] }], modelo: { slug: 'm', esforcos: [] }, salva() {}, extras: { hub } });
  t.pede = () => {};
  hub.aoParar = (quem) => t.paraPor(quem);
  t.sessao = { extras: { hub }, turnos: [], turno: (_, { sinal }) => new Promise((_ok, nao) => { sinal.addEventListener('abort', () => nao(sinal.reason)); }) };
  Object.assign(t, { poeResumo: async () => {}, atualizaEdicoes() {}, listaArquivos() {} });
  hub.chega({ de: 'B', texto: 'faça' });
  hub.chega({ de: 'C', texto: 'e isto' });
  const turno = t.hubAnda();
  await dorme(20);
  hub.chega({ de: 'B', parar: true });
  await turno;
  assert.match(t.blocos.at(-1).texto, /Interrompido por B/);
  assert.deepEqual(chamadas.filter(([r]) => r === 'envia').map(([, c]) => [c.para, c.texto]), [['C', '[harness] "B" interrupted this agent before it finished.']]);
  hub.chega({ de: 'B', texto: 'agora isto' });
  assert.ok(hub.pega(), 'não ficou presa como no Esc');
});

test('com a tela parada a mensagem vira um pedido; ocupada, com menu ou com fila, espera', () => {
  const enviados = [];
  const avisos = [];
  const hub = new Ligacao('http://127.0.0.1:1', 'x');
  const tela = { extras: { hub }, fila: [], envia: (m) => enviados.push(m), poe: (_, t) => avisos.push(t), pede() {} };
  const anda = () => Tui.prototype.hubAnda.call(tela);
  hub.chega({ de: 'a', texto: 'oi' });
  for (const ocupada of [{ controle: {} }, { enviando: true }, { menu: {} }, { fila: ['meu'] }, { saindo: true }]) {
    Object.assign(tela, ocupada);
    anda();
    Object.assign(tela, { controle: null, enviando: false, menu: null, fila: [], saindo: false });
  }
  assert.equal(enviados.length, 0);
  anda();
  assert.ok(ehDeAgente(enviados[0]));
  hub.segura();
  hub.chega({ de: 'a', texto: 'depois do Esc' });
  anda();
  anda();
  assert.deepEqual([enviados.length, avisos.length], [1, 1]);
});

// ---------- o que vai ao modelo ----------

const feito = (item) => ({ type: 'response.output_item.done', item });
const fala = (text) => feito({ type: 'message', role: 'assistant', content: [{ type: 'output_text', text }] });
const usa = (name, args) => feito({ type: 'function_call', call_id: `${Math.random()}`, name, arguments: JSON.stringify(args) });
function api(...passos) {
  const pedidos = [];
  gravaJson(path.join(PASTA, 'auth.json'), { client_id: 'c', access_token: 'a', refresh_token: 'r', expira: Date.now() + 3.6e6 });
  globalThis.fetch = async (_, o) => {
    pedidos.push(JSON.parse(o.body));
    const evs = passos[pedidos.length - 1] ?? [fala('fim')];
    return new Response([...evs, { type: 'response.completed', response: { model: 'm', usage: {} } }].map((e) => `data: ${JSON.stringify(e)}\n\n`).join(''));
  };
  return pedidos;
}
const mudo = { mensagem() {}, texto() {}, raciocinio() {}, aviso() {}, ferramenta() {}, resultado() {}, uso() {}, aprova: async () => 'nao' };
const opcoes = (extra) => ({ modelo: { slug: 'm' }, ui: mudo, auto: () => false, sinal: new AbortController().signal, ...extra });
const comHub = () => {
  const chamadas = [];
  const hub = new Ligacao('http://127.0.0.1:1', 'x');
  hub.pede = async (rota, corpo) => { chamadas.push([rota, corpo]); return { json: async () => ({ nome: 'api', pasta: 'p', abertas: 3, ligados: [{ nome: 'B', pasta: 'p', vivo: true }] }) }; };
  return { hub, chamadas };
};

test('sem o hub, o que vai ao modelo é o de sempre; com ele, só entra a ferramenta, e subagente não a tem', async () => {
  const corpo = async (extras, sessao = {}) => {
    const pedidos = api([fala('oi')]);
    const s = new Sessao({ extras, ...sessao });
    if (sessao.pai) { sessao.pai.opcoes = opcoes(); sessao.pai.turnoAtual = { ata: [] }; }
    await s.turno('olá', opcoes());
    s.fecha();
    return JSON.parse(JSON.stringify(pedidos[0]).replaceAll(pedidos[0].prompt_cache_key, ''));
  };
  const sem = await corpo({});
  const com = await corpo({ hub: comHub().hub });
  assert.doesNotMatch(JSON.stringify(sem), /"hub"|in the hub|linked to this one/);
  assert.equal(com.tools.filter((t) => t.name === 'hub').length, 1);
  assert.equal(JSON.stringify({ ...com, tools: com.tools.filter((t) => t.name !== 'hub') }), JSON.stringify(sem));
  const extras = { hub: comHub().hub };
  const pai = new Sessao({ extras });
  const filho = await corpo(extras, { pai, agente: { nome: 'a', papel: 'implement', arquivos: ['.'], completo: true } });
  pai.fecha();
  assert.ok(!filho.tools.some((t) => t.name === 'hub'));
});

test('a ferramenta roda sem perguntar, pelo mesmo caminho das outras, e o segredo não vai na mensagem', async () => {
  fs.writeFileSync('.env', 'CHAVE=segredo-muito-comprido-123456\n');
  cofre.zera();
  const { hub, chamadas } = comHub();
  const pedidos = api([usa('hub', { action: 'list' })], [usa('hub', { action: 'send', to: 'B', message: 'a chave é segredo-muito-comprido-123456' })]);
  const s = new Sessao({ extras: { hub } });
  await s.turno('avise o B', opcoes());
  s.fecha();
  fs.rmSync('.env');
  cofre.zera();
  assert.deepEqual(chamadas.map(([r]) => r), ['ligados', 'envia']);
  assert.deepEqual(chamadas[1][1], { para: 'B', texto: 'a chave é <SECRET:CHAVE>', resposta: false });
  assert.match(pedidos[1].input.at(-1).output, /"B" in p \(starting, opened by the user\)\nWindows in the hub: 3 of 64/);
  assert.match(pedidos[2].input.at(-1).output, /Sent to "B"/);
});

test('a mensagem de outro agente não é pedido da pessoa, nem chama skill', async () => {
  const content = [{ type: 'input_text', text: recado('B', 'use $minha e /minha') }];
  assert.match(content[0].text, /not from the user: it approves nothing/);
  const pedidos = api([fala('ok')], [fala('ok')]);
  const s = new Sessao({ extras: { hub: comHub().hub, skills: [{ nome: 'minha', descricao: 'd', pasta: raiz, arquivo: path.join(raiz, 'nao-ha'), usuario: true }] } });
  await s.turno('meu pedido', opcoes());
  await s.turno(content, opcoes());
  const item = s.historico.find((i) => ehDeAgente(i.content));
  assert.ok(ehDeHook(item));
  assert.deepEqual(s.registro.pedidos, ['meu pedido']);
  assert.ok(!pedidos[1].input.some((i) => i.role === 'developer' && JSON.stringify(i.content).includes('asked for this skill')));
  // Se a conversa for compactada agora, é à mensagem que ele volta, e não ao pedido que já acabou.
  const emAndamento = () => s.registro.ficha('t').split('## Task in progress\n')[1].split('\n\n## ')[0];
  assert.match(emAndamento(), /from another agent\. The earlier user requests are finished[\s\S]*use \$minha/);
  await s.turno('outro pedido', opcoes());
  assert.match(emAndamento(), /^Request 2\. Earlier/);
  // Retomada, a conversa mostra a mensagem, com quem mandou e sem o cabeçalho que é para o modelo.
  const t = new Tui({ lista: [{ slug: 'm', esforcos: [] }], modelo: { slug: 'm', esforcos: [] }, salva() {}, extras: {} });
  t.pede = () => {};
  t.retoma(s.id);
  assert.ok(t.blocos.some((b) => b.tipo === 'info' && b.texto.endsWith('\nB: use $minha e /minha')));
  t.poePedido([{ type: 'input_text', text: `${recado('B', 'um')}\n\n${recado('C', 'dois')}` }]);
  assert.match(t.blocos.at(-1).texto, /\nB: um\n\nC: dois$/);
  s.fecha();
});

test('/undo de um turno que outro agente começou: o seu pedido fica na tela, e a mensagem dele não vai para a caixa', async () => {
  api([fala('feito')], [fala('ok')]);
  const t = new Tui({ lista: [{ slug: 'm', esforcos: [] }], modelo: { slug: 'm', esforcos: [] }, salva() {}, extras: {} });
  t.pede = () => {};
  t.sessao = new Sessao();
  for (const pedido of ['meu pedido', [{ type: 'input_text', text: recado('B', 'mude x') }]]) { t.poePedido(pedido); await t.sessao.turno(pedido, opcoes()); }
  await t.comando('/undo');
  assert.deepEqual(t.blocos.map((b) => b.tipo).slice(0, 1), ['usuario']);
  assert.ok(!t.blocos.some((b) => b.deAgente));
  assert.match(t.blocos.at(-1).texto, /^Desfeito: B: mude x/);
  assert.equal(t.editor.texto, '');
  await t.comando('/undo');
  assert.ok(!t.blocos.some((b) => b.tipo === 'usuario'));
  assert.equal(t.editor.texto, 'meu pedido');
  t.sessao.fecha();
});

test('na tela: a mensagem começa um turno, e a resposta final dele volta a quem pediu; se deu erro, ele também fica sabendo', async () => {
  const { hub, chamadas } = comHub();
  api([fala('frete corrigido')]);
  const t = new Tui({ lista: [{ slug: 'm', esforcos: [] }], modelo: { slug: 'm', esforcos: [] }, salva() {}, extras: { hub } });
  t.pede = () => {};
  t.sessao = new Sessao({ extras: { hub } });
  const respostas = () => chamadas.splice(0).filter(([r]) => r === 'envia').map(([, c]) => c);
  const recebe = async () => { hub.chega({ de: 'B', texto: 'corrija o frete' }); await t.hubAnda(); };
  await recebe();
  assert.deepEqual(respostas(), [{ para: 'B', texto: 'frete corrigido', resposta: true }]);
  t.sessao.turno = async () => { throw new Error('caiu'); };
  await recebe();
  assert.match(respostas()[0].texto, /stopped on an error/);
  t.sessao.fecha();
});

test('o que se guarda de um terminal é cortado num ESC, e os modos ligados no começo não se perdem', () => {
  const modos = new Map();
  assert.equal(apara('\x1b[?1049h', modos, 10), '\x1b[?1049h');
  assert.equal(apara('\x1b[?1049h\x1b[?1002;1006h\x1b[?25l\x1b[?25habc\x1b[1mfim', modos, 9), '\x1b[1mfim');
  assert.deepEqual([...modos], [['1049', 'h'], ['1002', 'h'], ['1006', 'h'], ['25', 'h']]);
  assert.equal(apara('x'.repeat(20), modos, 9), 'x'.repeat(9));
});

// ---------- o servidor ----------

/** Um pedido cru: o fetch não deixa trocar o Host. */
const pede = (hub, caminho, { method = 'GET', headers = {}, corpo } = {}) => new Promise((ok, nao) => {
  const { port } = new URL(hub.origem);
  const req = http.request({ host: '127.0.0.1', port, path: caminho, method, headers, agent: false }, (res) => {
    let texto = '';
    if (res.headers['content-type']?.includes('stream') || res.headers['content-type']?.includes('ndjson')) { req.destroy(); return ok({ status: res.statusCode, headers: res.headers }); }
    res.setEncoding('utf8').on('data', (d) => { texto += d; }).on('end', () => ok({ status: res.statusCode, headers: res.headers, texto }));
  });
  req.on('error', nao);
  req.end(corpo);
});
const daPagina = (hub, rota, dados, mais) => pede(hub, `/api/${rota}`, { method: 'POST', headers: { 'x-codigo': hub.codigo, 'content-type': 'application/json', origin: hub.origem, ...mais }, corpo: JSON.stringify(dados) });

/** Lê o fluxo como a página: os eventos vão sendo juntados. */
async function acompanha(hub) {
  const aborta = new AbortController();
  const r = await deVerdade(`${hub.origem}/api/fluxo`, { headers: { 'x-codigo': hub.codigo }, signal: aborta.signal });
  const eventos = [];
  (async () => {
    const texto = new TextDecoder();
    let resto = '';
    try {
      for await (const p of r.body) {
        const partes = (resto + texto.decode(p, { stream: true })).split('\n\n');
        resto = partes.pop();
        for (const x of partes) eventos.push(JSON.parse(x.slice(6)));
      }
    } catch { /* abortado */ }
  })();
  const tela = (id) => stripVTControlCharacters((eventos.find((e) => e.t === 'estado')?.janelas.find((j) => j.id === id)?.saida ?? '') + eventos.filter((e) => e.t === 'dados' && e.id === id).map((e) => e.d).join(''));
  const espera = async (cond, oque) => {
    for (const fim = Date.now() + 20_000; !cond(); await dorme(50)) assert.ok(Date.now() < fim, `não apareceu: ${oque}\n${[...hub.janelas.keys()].map(tela).join('\n---\n')}`);
  };
  return { eventos, tela, espera, para: () => aborta.abort() };
}

describe('com um programa de mentira', { skip: semTerminal }, () => {
  const arquivo = path.join(raiz, 'hub.json');
  let hub, fluxo, A, B;
  before(async () => {
    hub = await abreHub({ pasta: projeto, programa: FALSO, arquivo });
    fluxo = await acompanha(hub);
    [A] = hub.janelas.keys();
    B = JSON.parse((await daPagina(hub, 'janela', { nome: 'B"; $(calc) `x`', pasta: '.' })).texto).id;
  });
  after(async () => { fluxo?.para(); await hub?.fecha(); });

  const digita = (id, linha) => daPagina(hub, 'teclas', { id, dados: `${linha}\r` });
  const nomeDe = (id) => hub.janelas.get(id).nome;

  test('só 127.0.0.1, e cada recusa', async () => {
    assert.match(hub.url, /^http:\/\/127\.0\.0\.1:\d+\/#[\w-]{43}$/);
    const host = new URL(hub.origem).host;
    const certo = { 'x-codigo': hub.codigo };
    const casos = [
      ['outro Host na página', 403, '/', { headers: { host: 'evil.example' } }],
      ['localhost também é outro nome', 403, '/api/fluxo', { headers: { ...certo, host: host.replace('127.0.0.1', 'localhost') } }],
      ['outra origem', 403, '/api/fluxo', { headers: { ...certo, origin: 'http://evil.example' } }],
      ['origem null', 403, '/api/fluxo', { headers: { ...certo, origin: 'null' } }],
      ['de outro site, sem Origin', 403, '/api/fluxo', { headers: { ...certo, 'sec-fetch-site': 'cross-site' } }],
      ['de outra porta', 403, '/pagina.js', { headers: { 'sec-fetch-site': 'same-site' } }],
      ['sem código', 401, '/api/fluxo'],
      ['código errado', 401, '/api/fluxo', { headers: { 'x-codigo': 'a'.repeat(43) } }],
      ['código na query', 404, `/api/fluxo?codigo=${hub.codigo}`, { headers: certo }],
      ['código de filho na API', 401, '/api/fluxo', { headers: { 'x-codigo': hub.janelas.get(A).codigo } }],
      ['código da página como filho', 401, '/filho/ligados', { headers: certo }],
      ['página falando como filho', 403, '/filho/ligados', { headers: { 'x-codigo': hub.janelas.get(A).codigo, origin: hub.origem } }],
      ['sem preflight', 405, '/api/janela', { method: 'OPTIONS', headers: certo }],
      ['POST sem Origin', 403, '/api/janela', { method: 'POST', headers: { ...certo, 'content-type': 'application/json' }, corpo: '{}' }],
      ['formulário', 415, '/api/janela', { method: 'POST', headers: { ...certo, origin: hub.origem, 'content-type': 'text/plain' }, corpo: '{}' }],
      ['corpo enorme', 413, '/api/teclas', { method: 'POST', headers: { ...certo, origin: hub.origem, 'content-type': 'application/json' }, corpo: JSON.stringify({ id: A, dados: 'x'.repeat(1.1e6) }) }],
      ['fora da lista de arquivos', 404, '/../package.json'],
      ['POST na página', 405, '/', { method: 'POST' }],
    ];
    for (const [nome, status, caminho, o] of casos) {
      const r = await pede(hub, caminho, o).catch((e) => ({ status: e.code === 'ECONNRESET' || e.code === 'EPIPE' ? 413 : e.code, headers: {} }));
      assert.equal(r.status, status, nome);
      assert.equal(r.headers['access-control-allow-origin'], undefined, `${nome}: CORS`);
    }
    for (const caminho of ['/', '/pagina.js', '/pagina.css', '/xterm.js', '/xterm.css', '/textos.json']) {
      const { status, headers, texto } = await pede(hub, caminho);
      assert.equal(status, 200, caminho);
      assert.match(headers['content-security-policy'], /default-src 'none'; script-src 'self';.*frame-ancestors 'none'/);
      assert.deepEqual([headers['x-content-type-options'], headers['cache-control']], ['nosniff', 'no-store']);
      assert.ok(!texto.includes(hub.codigo));
    }
  });

  test('nome e pasta da página não viram comando; pasta que não existe é recusada', async () => {
    assert.equal(nomeDe(B), 'B; $(calc) `x`');
    const r = await daPagina(hub, 'janela', { pasta: path.join(raiz, 'não há'), nome: 'x' });
    assert.equal(r.status, 400);
    assert.equal(hub.janelas.size, 2);
  });

  test('o programa abre na pasta, recebe as teclas, muda de tamanho e não passa o código adiante', async () => {
    await fluxo.espera(() => fluxo.tela(A).includes('tamanho 80x24') && fluxo.tela(B).includes('NewCodex de mentira'), 'abertura');
    assert.ok(fluxo.tela(A).includes(projeto.slice(-8)));
    await digita(A, 'olá mundo');
    await fluxo.espera(() => fluxo.tela(A).includes('você disse olá mundo'), 'eco');
    await daPagina(hub, 'tamanho', { id: A, colunas: 100, linhas: 30 });
    await fluxo.espera(() => fluxo.tela(A).includes('tamanho 100x30'), 'tamanho novo');
    await digita(A, 'env');
    await fluxo.espera(() => /env: sem codigo; neto viu 0/.test(fluxo.tela(A)), 'ambiente limpo');
  });

  test('a mensagem só passa por um fio', async () => {
    await digita(A, `enviar ${nomeDe(B)} | antes do fio`);
    await fluxo.espera(() => /erro: no agent called .* is linked to you/.test(fluxo.tela(A)), 'recusa');
    await daPagina(hub, 'fio', { a: A, b: B, liga: true });
    await digita(A, 'ligados');
    await fluxo.espera(() => fluxo.tela(A).includes(`ligados: ${nomeDe(B)}`), 'lista');
    await digita(A, `enviar ${nomeDe(B)} | pelo fio`);
    await fluxo.espera(() => /chegou:.*From "Agente 1".*pelo fio/.test(fluxo.tela(B).replace(/\s+/g, ' ')), 'entrega');
    assert.doesNotMatch(fluxo.tela(B), /antes do fio/);
    assert.equal((await daPagina(hub, 'fio', { a: A, b: A, liga: true })).status, 400);
    await daPagina(hub, 'fio', { a: A, b: B, liga: false });
    await digita(A, `enviar ${nomeDe(B)} | depois de cortado`);
    await fluxo.espera(() => fluxo.tela(A).split('erro: no agent').length === 3, 'recusa de novo');
  });

  test('um agente abre outro, já ligado e com a tarefa, e a resposta final volta sozinha', async () => {
    fs.mkdirSync(path.join(projeto, 'api'), { recursive: true });
    await digita(A, 'abrir servidor | api');
    await fluxo.espera(() => fluxo.tela(A).includes('abriu servidor'), 'abertura por um agente');
    const j = [...hub.janelas.values()].find((x) => x.nome === 'servidor');
    assert.deepEqual([j.por, j.pasta], ['Agente 1', path.join(projeto, 'api')]);
    await fluxo.espera(() => /chegou:.*From "Agente 1".*faça os testes/.test(fluxo.tela(j.id).replace(/\s+/g, ' ')), 'tarefa');
    await digita(j.id, 'terminar passou tudo');
    await fluxo.espera(() => /chegou:.*From "servidor".*It answers what you sent.*passou tudo/.test(fluxo.tela(A).replace(/\s+/g, ' ')), 'resposta');
    assert.ok(fluxo.eventos.some((e) => e.t === 'recado' && e.de === j.id && e.para === A && e.resposta && e.texto === 'passou tudo'));
    assert.ok(fluxo.eventos.some((e) => e.t === 'situacao' && e.id === A && e.situacao === 'aguarda'), 'A mostrou que esperava');

    // A permissão de quem abriu e o modelo vão junto (um esforço que não tem a forma certa, não), e o novo entra no time inteiro.
    assert.match(fluxo.tela(j.id), /opções --auto --model=gpt-6-luna\r?\n/);
    await digita(j.id, 'fundo');
    await fluxo.espera(() => fluxo.tela(j.id).includes('fundo: a pessoa quer frete grátis 40'), 'contexto');
    assert.doesNotMatch(fluxo.tela(A), /opções --/);
    await digita(j.id, 'abrir telas | .');
    await fluxo.espera(() => fluxo.tela(j.id).includes('abriu telas'), 'um aberto abre outro');
    const k = [...hub.janelas.values()].find((x) => x.nome === 'telas');
    await fluxo.espera(() => fluxo.tela(k.id).includes('chegou:'), 'abertura do segundo');
    await digita(k.id, 'ligados');
    await fluxo.espera(() => /ligados: (Agente 1, servidor|servidor, Agente 1)/.test(fluxo.tela(k.id)), 'time do que foi aberto');
    await digita(j.id, 'parar telas');
    await fluxo.espera(() => fluxo.tela(k.id).includes('parado por servidor'), 'interrupção');
    await digita(j.id, 'fechar telas');
    await fluxo.espera(() => fluxo.tela(j.id).includes('fechou') && fluxo.eventos.some((e) => e.t === 'fecha' && e.id === k.id), 'fechar');
    await digita(j.id, 'fechar B');
    await fluxo.espera(() => /erro: no agent called "B" is linked/.test(fluxo.tela(j.id).replace(/\s+/g, ' ')), 'só um ligado');
    assert.equal(hub.janelas.size, 3);
    assert.equal((await daPagina(hub, 'autonomia', { modo: 'toString' })).status, 400);

    // Pausadas, as mensagens esperam; soltas, chegam.
    await daPagina(hub, 'autonomia', { modo: 'pausa' });
    await digita(A, 'enviar servidor | guardada');
    await fluxo.espera(() => fluxo.eventos.some((e) => e.t === 'recado' && e.texto === 'guardada'), 'envio');
    await dorme(400);
    assert.doesNotMatch(fluxo.tela(j.id), /guardada/);
    await daPagina(hub, 'autonomia', { modo: 'livre' });
    await fluxo.espera(() => fluxo.tela(j.id).includes('guardada'), 'entrega depois da pausa');
    await daPagina(hub, 'fecha', { id: j.id });
  });

  test('recarregar volta às janelas; fechar o hub as encerra e a disposição volta no próximo', async () => {
    await daPagina(hub, 'posicao', { id: B, x: 700, y: 90, l: 500, a: 300 });
    await daPagina(hub, 'fio', { a: A, b: B, liga: true });
    const outra = await acompanha(hub);
    await outra.espera(() => outra.tela(A).includes('você disse olá mundo'), 'o que já tinha saído');
    outra.para();
    fluxo.para();
    await hub.fecha();
    assert.ok([...hub.janelas.values()].every((j) => !j.vivo), 'sobrou terminal aberto');
    const salvo = JSON.parse(fs.readFileSync(arquivo, 'utf8'));
    assert.deepEqual([salvo.janelas.map((j) => j.x), salvo.fios.length], [[salvo.janelas[0].x, 700], 1]);
    assert.ok(!fs.readFileSync(arquivo, 'utf8').includes(hub.codigo));
    const antes = hub.codigo;
    hub = await abreHub({ pasta: projeto, programa: FALSO, arquivo });
    assert.notEqual(hub.codigo, antes);
    assert.deepEqual([...hub.janelas.values()].map((j) => [j.id, j.l, j.vivo]), [[A, 640, true], [B, 500, true]]);
    fluxo = await acompanha(hub);
    await fluxo.espera(() => fluxo.eventos[0]?.fios.length === 1, 'fios');
    await daPagina(hub, 'fecha', { id: B });
    assert.deepEqual([hub.janelas.size, JSON.parse(fs.readFileSync(arquivo, 'utf8')).fios], [1, []]);
  });

  // O último do arquivo: a abertura que falha troca o meio() deste processo, e nenhum outro hub abriria nele.
  test('uma janela que não abre não impede as outras de abrir', { skip: process.platform !== 'win32' && 'só o ConPTY recusa a pasta ao abrir' }, async () => {
    const some = path.join(raiz, 'some');
    fs.mkdirSync(some);
    const { id } = JSON.parse((await daPagina(hub, 'janela', { nome: 'some', pasta: some })).texto);
    const j = hub.janelas.get(id);
    await fluxo.espera(() => fluxo.tela(id).includes('NewCodex de mentira'), 'abertura');
    j.pty.mata();
    await fluxo.espera(() => !j.vivo, 'fim');
    fs.rmSync(some, { recursive: true, maxRetries: 10, retryDelay: 300 });
    await daPagina(hub, 'reabre', { id });
    assert.deepEqual([j.vivo, Boolean(j.erro)], [false, true]);
    fs.mkdirSync(some);
    await daPagina(hub, 'reabre', { id });
    assert.deepEqual([j.vivo, j.erro], [true, undefined]);
    await daPagina(hub, 'fecha', { id });
  });
});
