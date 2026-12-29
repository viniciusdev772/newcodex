// /queue e /schedule: o horário digitado, a fila que para e sobrevive, o relógio que pula, e o texto que iria para o agendador do sistema.
// Nada aqui registra tarefa: quem chamaria schtasks, launchctl ou crontab é sempre uma função falsa.
import assert from 'node:assert/strict';
import { execFileSync, spawnSync } from 'node:child_process';
import { after, afterEach, beforeEach, test } from 'node:test';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { stripVTControlCharacters } from 'node:util';

const raiz = fs.realpathSync(fs.mkdtempSync(path.join(os.tmpdir(), 'newcodex-a-')));
process.env.USERPROFILE = process.env.HOME = path.join(raiz, 'casa');
const daqui = process.cwd();
after(() => { process.chdir(daqui); fs.rmSync(raiz, { recursive: true, force: true, maxRetries: 10, retryDelay: 300 }); });
globalThis.WebSocket = undefined;
const { PASTA, gravaJson } = await import('../src/provedores/auth.mjs');
const { Sessao } = await import('../src/agente/agente.mjs');
const { Agenda, VEZES, vivo } = await import('../src/agente/agenda.mjs');
const { leData, leDuracao, leHora, leQuando, primeira } = await import('../src/agente/horario.mjs');
const sistema = await import('../src/agente/sistema.mjs');
const { usaIdioma } = await import('../src/idioma.mjs');
const { lePedido } = await import('../src/tela/agenda-tela.mjs');
const { Tela } = await import('../src/tela/tela.mjs');
const { largura } = await import('../src/tela/texto.mjs');
const { Tui } = await import('../src/tela/tui.mjs');
assert.ok(PASTA.startsWith(raiz), 'o teste não pode tocar no login real');

const MIN = 60_000;
let n = 0;
beforeEach(() => {
  const p = path.join(raiz, `projeto ação ${n++}`);
  fs.mkdirSync(p);
  process.chdir(p);
  gravaJson(path.join(PASTA, 'auth.json'), { client_id: 'c', access_token: 'a', refresh_token: 'r', expira: Date.now() + 9e9 });
});
afterEach(() => usaIdioma('pt'));
const ate = async (f, oQue = f) => { for (let i = 0; i < 300; i++) { if (f()) return; await new Promise((r) => { setTimeout(r, 10); }); } assert.fail(`não aconteceu: ${oQue}`); };

// ---------- o horário ----------

test('valores: duração, hora e data nos formatos dos três idiomas; o que não é fica de fora', () => {
  for (const [t, v] of [['30m', 30], ['45min', 45], ['2h', 120], ['1h30', 90], ['1h30m', 90], ['2d', 2880], ['30', null], ['h', null], ['1.5h', null], ['30mx', null]]) assert.equal(leDuracao(t), v && v * MIN, t);
  for (const [t, v] of [['18:30', [18, 30]], ['18h30', [18, 30]], ['9h', [9, 0]], ['6:30pm', [18, 30]], ['12am', [0, 0]], ['12pm', [12, 0]], ['18', null], ['24:00', null], ['9:60', null], ['13pm', null]]) assert.deepEqual(leHora(t), v && { h: v[0], m: v[1] }, t);
  assert.deepEqual(leData('29/12', 0, 'pt'), { m: 11, d: 29 });
  assert.deepEqual(leData('12/29', 0, 'en'), { m: 11, d: 29 });
  assert.deepEqual(leData('5/6/2027', 0, 'es'), { a: 2027, m: 5, d: 5 });
  assert.deepEqual(leData('5/6/2027', 0, 'en'), { a: 2027, m: 4, d: 6 });
  assert.deepEqual(leData('2027-01-02', 0, 'en'), { a: 2027, m: 0, d: 2 });
  assert.deepEqual(primeira('  um dois\n  tres'), ['um', 'dois\n  tres']);
});

test('o começo de /schedule: só no lugar combinado, e o pedido fica como foi escrito', () => {
  const agora = new Date(2026, 11, 29, 17, 0).getTime();
  const q = (t, id = 'pt') => leQuando(t, agora, id);
  const em = (...d) => new Date(...d).getTime();
  assert.deepEqual(q('in 30m arrume às 9:00\n  isto'), { tipo: 'em', ms: 30 * MIN, quando: agora + 30 * MIN, resto: 'arrume às 9:00\n  isto' });
  assert.equal(q('18:30 x').quando, em(2026, 11, 29, 18, 30));
  assert.equal(q('16:30 x').quando, em(2026, 11, 30, 16, 30)); // já passou hoje
  assert.equal(q('31/12 9h x').quando, em(2026, 11, 31, 9, 0));
  assert.equal(q('12/31 9am x', 'en').quando, em(2026, 11, 31, 9, 0));
  assert.equal(q('1/3 9h x').quando, em(2027, 2, 1, 9, 0)); // o próximo que existir
  assert.equal(q('29/2 9h x').quando, em(2028, 1, 29, 9, 0));
  assert.equal(q('amanhã 8:00 x').quando, em(2026, 11, 30, 8, 0));
  assert.deepEqual([q('every 1h x').tipo, q('cada 1h x').ms], ['cada', 60 * MIN]);
  assert.deepEqual(q('every day 9:00 x').hora, { h: 9, m: 0 });
  for (const t of ['', 'rodar os testes às 18:30', 'in 30 minutos x', 'in x', 'every x', 'every day x', '31/12 x', '18 x']) assert.throws(() => q(t), /(Não entendi|Faltou dizer) quando/, t);
  assert.throws(() => q('every 1m x'), /mínimo é de 5 minutos/);
  assert.throws(() => q('31/2 9h x'), /não existe/);
  assert.throws(() => q('2020-01-01 9h x'), /já passou/);
  assert.throws(() => q('in 40d x'), /máximo/);
});

test('o pedido: "new" e /goal na frente; outros comandos de barra são recusados, caminhos e skills não', () => {
  assert.deepEqual(lePedido('new corrija o new', ''), { texto: 'corrija o new', nova: true });
  assert.deepEqual(lePedido('/goal 2h migrar', ''), { texto: 'migrar', objetivo: { ms: 120 * MIN } });
  assert.deepEqual(lePedido('/goal migrar', ''), { texto: 'migrar', objetivo: {} });
  assert.deepEqual(lePedido('/minha-skill x', ''), { texto: '/minha-skill x' });
  assert.deepEqual(lePedido('/home/a.js quebrou', ''), { texto: '/home/a.js quebrou' });
  assert.throws(() => lePedido('/compact', ''), /você usa direto/);
  for (const t of ['new', 'new ', '/goal 2h', '/goal continue']) assert.throws(() => lePedido(t, 'uso'), /^Error: uso$/, t);
});

// ---------- as regras ----------

test('agendado: o computador que dormiu acorda com um só; o relógio que volta não empurra; para no limite e renova', () => {
  const a = new Agenda();
  const t0 = Date.now();
  const x = a.marca({ tipo: 'cada', ms: 60 * MIN, quando: t0 + 60 * MIN }, { texto: 'x' });
  assert.equal(a.proximo(t0 + 59 * MIN), null);
  const acordou = t0 + 10 * 60 * MIN; // dez intervalos depois
  let vez = a.proximo(acordou);
  assert.deepEqual([vez.x, vez.atraso], [x, 9 * 60 * MIN]);
  assert.equal(a.proximo(acordou, true), null); // você está digitando
  a.comeca(vez);
  assert.equal(a.proximo(acordou), null); // um por vez
  a.termina(vez, 'feito', acordou + 5 * MIN);
  assert.deepEqual([x.quando, a.proximo(acordou + 5 * MIN)], [acordou + 65 * MIN, null]);
  a.proximo(t0 - 50 * 60 * MIN); // o relógio voltou dois dias
  assert.equal(x.quando, t0 - 49 * 60 * MIN);
  x.feitas = VEZES - 1; x.quando = 0;
  vez = a.proximo(t0); a.comeca(vez); a.termina(vez, 'feito', t0);
  assert.deepEqual([x.estado, a.temAlgo, a.proximo(t0 + 9e9)], ['limite', false, null]);
  a.renova(x.id);
  assert.deepEqual([x.estado, x.limite], [undefined, 2 * VEZES]);
  x.quando = 0; vez = a.proximo(t0); a.comeca(vez); a.termina(vez, 'parado', t0); // interrompido: não insiste daqui a uma hora
  assert.equal(x.estado, 'parado');
  const u = a.marca({ tipo: 'uma', quando: t0 }, { texto: 'u' });
  vez = a.proximo(t0); assert.equal(vez.x, u); a.comeca(vez); a.termina(vez, 'feito', t0);
  assert.deepEqual(a.agendados, [x]);
  a.desmarca(x.id);
  assert.equal(fs.existsSync(a.arquivo), false); // vazia, não deixa arquivo
});

test('fila: reordena sem mexer no que roda, para no que falhou, refaz ou pula', () => {
  const a = new Agenda();
  const [x, y, z] = ['x', 'y', 'z'].map((texto) => a.poe({ texto }));
  const vez = a.proximo(); a.comeca(vez);
  a.move(z.id, -Infinity); a.move(x.id, 5); a.tira(x.id);
  assert.deepEqual(a.itens, [x, z, y]);
  a.termina(vez, 'falhou');
  assert.deepEqual([a.parada, a.itens[0].estado, a.proximo()], ['falhou', 'falhou', null]);
  a.segue(); assert.equal(a.proximo().x, x);
  a.para('voce'); x.estado = 'falhou'; a.segue(true); assert.equal(a.proximo().x, z);
  const ultimo = a.proximo(); a.comeca(ultimo); a.esvazia(); a.para(); a.termina(ultimo, 'feito'); // parada, mas não sobrou nada
  assert.deepEqual([a.itens.length, a.parada, fs.existsSync(a.arquivo)], [0, null, false]);
});

test('guardada em disco: outro programa aberto não pega; depois de fechado, volta parada, uma vez só', () => {
  const velho = new Agenda();
  velho.poe({ texto: 'meio' }); velho.poe({ texto: 'depois' });
  velho.marca({ tipo: 'em', ms: MIN, quando: Date.now() + MIN }, { texto: 'hora' });
  velho.comeca(velho.proximo());
  const d = JSON.parse(fs.readFileSync(velho.arquivo, 'utf8'));
  const outro = velho.arquivo.replace(`-${process.pid}.json`, '-1.json');
  fs.renameSync(velho.arquivo, outro);
  const novo = new Agenda();
  assert.equal(novo.recupera(), 0); // o dono (este processo) está vivo
  gravaJson(outro, { ...d, dono: { ...d.dono, ligou: d.dono.ligou - 9e6 } }); // mesmo número de processo, de antes de reiniciar
  assert.equal(vivo({ ...d.dono, ligou: 0 }), false);
  assert.equal(novo.recupera(), 3);
  assert.deepEqual([novo.itens.map((i) => [i.texto, i.estado]), novo.parada, novo.agendados[0].estado, novo.temAlgo], [[['meio', 'fechou'], ['depois', undefined]], 'fechou', 'fechou', false]);
  assert.equal(fs.existsSync(outro), false);
  assert.equal(JSON.parse(fs.readFileSync(novo.arquivo, 'utf8')).itens.length, 2);
  const mesmo = new Agenda(); // o sistema deu a este programa o número de um que fechou: sem recuperar, o próximo /queue gravaria por cima
  assert.equal(mesmo.recupera(), 3);
  assert.equal(JSON.parse(fs.readFileSync(mesmo.arquivo, 'utf8')).itens.length, 2);
  process.chdir(raiz);
  assert.equal(new Agenda().recupera(), 0); // outra pasta
});

// ---------- a cota do plano ----------

test('limite do plano: na fila, espera a hora que o servidor disser; sem a hora, ou fora dela, o pedido falha', async () => {
  const cota = (volta) => new Response(JSON.stringify({ error: { code: 'subscription_sharing_usage_limit_exceeded', message: 'x', ...(volta && { resets_at: volta }) } }), { status: 429 });
  const pronto = () => new Response([{ type: 'response.output_item.done', item: { type: 'message', role: 'assistant', content: [{ type: 'output_text', text: 'ok' }] } }, { type: 'response.completed', response: { usage: { input_tokens: 1, output_tokens: 1 } } }].map((e) => `data: ${JSON.stringify(e)}\n\n`).join(''));
  const avisos = [];
  const ui = { mensagem() {}, texto() {}, raciocinio() {}, aviso: (t) => avisos.push(t), ferramenta() {}, resultado() {}, uso() {}, aprova: async () => 'sim' };
  const roda = (volta, extra) => {
    let vez = 0;
    let dormiu = 0;
    globalThis.fetch = async () => (vez++ ? pronto() : cota(volta));
    const real = Date.now;
    let pulo = 0;
    Date.now = () => real() + pulo;
    return new Sessao().turno('x', { modelo: { slug: 'm', esforcos: [] }, ui, auto: () => true, sinal: new AbortController().signal, dorme: async (ms) => { dormiu += ms; pulo += ms; }, ...extra }).then(() => dormiu).finally(() => { Date.now = real; });
  };
  const volta = Math.floor(Date.now() / 1000) + 7200;
  const dormiu = await roda(volta, { daAgenda: true });
  assert.ok(dormiu > 7000_000 && dormiu < 7300_000, String(dormiu));
  assert.match(avisos.join('\n'), /limite de uso atingido: espero e retomo sozinho às/);
  await assert.rejects(roda(undefined, { daAgenda: true }), /Limite de uso/);
  await assert.rejects(roda(volta, {}), /Limite de uso/);
});

// ---------- a tela ----------

/** `turno(texto, opcoes)` faz as vezes do agente. */
function monta(turno, extra = {}) {
  const t = new Tui({ lista: [], modelo: { slug: 'm1', esforcos: [], contexto: 1000 }, auto: false, sugerir: false, salva() {}, ...extra });
  t.tela = new Tela({ columns: 110, rows: 30, write() { return true; } });
  t.tela.desenha = (l) => { t.quadro = l.map(stripVTControlCharacters); t.quadro.forEach((x) => assert.equal(largura(x), 110, x)); };
  t.ve = () => { t.desenha(); return t.quadro.join('\n'); };
  t.pedidos = [];
  t.trocas = 0;
  const sessao = () => ({ id: 's', turnos: [], historico: [], edicoes: async () => [], async turno(texto, o) { t.pedidos.push(texto); this.historico.push({}); const x = { conta: { texto: () => '' } }; this.turnos.push(x); await turno?.(texto, o, x); } });
  t.sessao = sessao();
  t.troca = () => { t.trocas++; t.sessao = sessao(); };
  t.listaArquivos = async () => {};
  t.ditos = () => t.blocos.map((b) => b.texto).join('\n');
  return t;
}
const parado = (t) => ate(() => !t.controle && !t.enviando && !t.agendaNaTela.agenda.temAlgo, 'a fila acabar ou parar');
const escolhe = (t, texto) => { const i = t.menu.itens.find((x) => x.rotulo.includes(texto)); assert.ok(i, `não há "${texto}" em: ${t.menu.itens.map((x) => x.rotulo).join(' | ')}`); return t.menu.escolhe(i); };

test('/queue: um depois do outro, cada um um pedido; o recado escrito no meio continua sendo recado', async () => {
  let solta;
  const t = monta((texto, o) => (texto === 'um' ? new Promise((r) => { solta = () => { t.recebidos = o.recados(); r(); }; }) : null));
  const p = t.envia('um');
  await ate(() => solta);
  await t.comando('/queue dois'); await t.comando('/queue new três'); await t.comando('/queue /goal 1h quatro');
  t.envia('recado');
  assert.deepEqual([t.pedidos, t.fila], [['um'], ['recado']]);
  assert.match(t.ve(), /fila: 3/);
  t.aba = 'tarefas';
  assert.match(t.ve(), /Fila +\/queue muda[\s\S]*· dois[\s\S]*· três {2}conversa nova[\s\S]*· quatro {2}objetivo, até 1h/);
  solta(); await p; await parado(t);
  assert.deepEqual([t.recebidos, t.pedidos, t.trocas], [['recado'], ['um', 'dois', 'três', 'quatro'], 1]);
  assert.match(t.ditos(), /Da fila · faltam mais 2 depois deste[\s\S]*Da fila · é o último · objetivo, até 1h[\s\S]*Fila concluída: 3 pedidos/);
});

test('/queue: para no que falha, no Esc, no limite de gasto e no objetivo que não fecha, e diz por quê', async () => {
  const casos = {
    falha: [() => { throw new Error('quebrou'); }, /quebrou[\s\S]*A fila parou: falhou\. 2 pedidos esperando/],
    esc: [(_, o) => { t.controle.abort(); o.sinal.throwIfAborted(); }, /A fila parou: foi interrompido/],
    gasto: [(_, o, x) => { x.conta.encerrou = true; }, /A fila parou: chegou ao limite de gasto/],
    objetivo: [(_, o, x) => { x.veredito = { estado: 'blocked', itens: '- senha' }; }, /A fila parou: o objetivo não fechou/],
  };
  let t;
  for (const [nome, [faz, diz]] of Object.entries(casos)) {
    let vez = 0;
    t = monta((...a) => (vez++ ? null : faz(...a)));
    t.comando(`/queue ${nome}`); await t.comando('/queue depois');
    await parado(t);
    assert.deepEqual(t.pedidos, [nome]);
    assert.match(t.ditos(), diz);
    assert.match(t.ve(), /fila parada: 2/);
    await t.comando('/queue');
    assert.match(t.ve(), /Refazer o que parou e seguir[\s\S]*Pular o que parou e seguir[\s\S]*1\. /);
    await escolhe(t, nome === 'falha' ? 'Refazer' : 'Pular');
    await parado(t);
    assert.deepEqual(t.pedidos, nome === 'falha' ? ['falha', 'falha', 'depois'] : [nome, 'depois']);
  }
});

test('/queue: Esc num pedido seu também segura a fila; pause, continue, corrigir e a pergunta que espera você', async () => {
  let t = monta((texto, o) => { if (texto === 'meu') { t.comando('/queue a'); t.controle.abort(); o.sinal.throwIfAborted(); } });
  await t.envia('meu'); await parado(t);
  assert.deepEqual([t.pedidos, t.agendaNaTela.agenda.parada], [['meu'], 'parado']);
  await t.comando('/queue pause'); await t.comando('/queue pause o vídeo no clique'); // só a palavra sozinha é comando
  assert.deepEqual(t.agendaNaTela.agenda.itens.map((i) => i.texto), ['a', 'pause o vídeo no clique']);
  await t.comando('/queue'); await escolhe(t, '2. '); await escolhe(t, 'Corrigir');
  assert.equal(t.editor.texto, '/queue pause o vídeo no clique');
  await t.comando('/queue continue'); await parado(t);
  assert.deepEqual(t.pedidos, ['meu', 'a']);
  t = monta(async (texto, o) => { await new Promise(setImmediate); t.aprovou = await o.ui.passouDoTeto(o.sinal, { usado: 'x', limite: { tipo: 'tokens', valor: 1000 } }); });
  t.comando('/queue a'); t.comando('/queue b');
  await ate(() => t.menu);
  assert.match(t.ditos(), /A fila espera a sua resposta/);
  assert.equal(t.pedidos.length, 1);
  t.menu.escolhe({ valor: 'livre' }); await ate(() => t.pedidos.length === 2 && t.menu); t.menu.escolhe({ valor: 'livre' });
  await parado(t);
  await assert.rejects(t.comando('/queue /compact'), /você usa direto/);
});

test('/queue: um arquivo protegido que um comando mudou não abre um menu que pararia a fila; sem fila, abre', async () => {
  const t = monta((_, o, x) => { t.sessao.travas = { mudados: new Map([['a.sql', { turno: x, regra: { text: 'não mexa' } }]]) }; });
  t.comando('/queue a'); await t.comando('/queue b');
  await parado(t);
  assert.deepEqual([t.pedidos, t.menu ?? null], [['a', 'b'], null]);
  await t.envia('meu');
  assert.match(t.menu.titulo, /não mexa/);
});

test('/schedule: na hora, espera se ocupado ou digitando, avisa o atraso, e renova', async () => {
  const t = monta();
  const { agenda } = t.agendaNaTela;
  await t.comando('/schedule every 1h new olhe o CI');
  assert.match(t.ditos(), /Agendado: a cada 1h · primeira vez .* · para depois de 20 vezes, e \/schedule renova · conversa nova · sem limite de gasto \(\/budget\)[\s\S]*com o NewCodex aberto/);
  assert.match(t.ve(), /agendado \d\d:\d\d/);
  for (let c = 20; c < 60; c++) { // apertado, o rótulo sai em vez de quebrar a borda
    t.tela = new Tela({ columns: c, rows: 30, write() { return true; } });
    t.tela.desenha = (l) => l.forEach((x) => assert.equal(largura(stripVTControlCharacters(x)), c));
    t.desenha();
  }
  t.tela = monta().tela;
  t.tela.desenha = (l) => { t.quadro = l.map(stripVTControlCharacters); };
  t.sessao.historico.push({});
  const depois = Date.now() + 3 * 60 * MIN;
  t.controle = new AbortController(); t.agendaNaTela.pulsa(depois); t.controle = null;
  t.editor.define('metade'); t.ultimaTecla = depois; t.agendaNaTela.pulsa(depois);
  t.editor.define(''); t.visor = { path: 'a.js' }; t.agendaNaTela.pulsa(depois); // lendo o /diff, ou comentando um trecho: "new" levaria tudo embora
  assert.deepEqual(t.pedidos, []);
  t.visor = null;
  await t.agendaNaTela.pulsa(depois);
  assert.deepEqual([t.pedidos, t.trocas, agenda.agendados[0].feitas], [['olhe o CI'], 1, 1]);
  assert.match(t.ditos(), /Agendado a cada 1h · 1 de 20 vezes · atrasado 2h: era para .*, e roda uma vez só/);
  await t.comando('/schedule');
  assert.match(t.ve(), /olhe o CI +a cada 1h · próxima .* · 1 de 20 vezes/);
  await escolhe(t, 'olhe'); await escolhe(t, 'Apagar');
  assert.deepEqual(agenda.agendados, []);
  await assert.rejects(t.comando('/schedule 18:30'), /Faltou o pedido/);
  assert.deepEqual(agenda.agendados, []);
  clearInterval(t.agendaNaTela.relogio);
});

test('ao abrir: o que ficou volta parado e pergunta; escrever outro pedido não responde a pergunta', async () => {
  const guarda = () => { const a = new Agenda(); a.poe({ texto: 'da outra vez' }); const d = JSON.parse(fs.readFileSync(a.arquivo, 'utf8')); fs.rmSync(a.arquivo); gravaJson(a.arquivo.replace(/-\d+\.json$/, '-1.json'), { ...d, dono: {} }); };
  guarda();
  const t = monta();
  t.agendaNaTela.abre();
  assert.match(t.ve(), /Ficou da última vez: 1 pedido na fila[\s\S]*Seguir com o que ficou\?[\s\S]*▸ 1\. Deixar parado/);
  t.menu.desde = 1;
  for (const c of 'oi 2') t.evento({ texto: c });
  t.evento({ tecla: 'enter' });
  await ate(() => t.pedidos.length === 1 && !t.enviando);
  assert.deepEqual([t.pedidos, t.menu, t.agendaNaTela.agenda.itens.length], [['oi 2'], null, 1]);
  await t.comando('/queue'); await escolhe(t, 'Seguir'); await parado(t);
  assert.deepEqual(t.pedidos, ['oi 2', 'da outra vez']);
  guarda();
  const o = monta(); o.agendaNaTela.abre(true); assert.equal(o.menu, null); // `newcodex "pedido"`: só avisa
});

// ---------- o agendador do sistema ----------

const alvo = (plataforma) => ({ plataforma, node: plataforma === 'win32' ? 'C:\\Program Files\\nodejs\\node.exe' : "/opt/nó d'água/100%/node", cli: plataforma === 'win32' ? 'C:\\Usuários\\João & Zé\\newcodex\\cli.mjs' : '/home/joão silva/cli.mjs' });
const cria = (quando, extra = {}, plataforma = process.platform) => sistema.nova(leQuando(quando, Date.now(), 'pt'), { texto: 'segredo "do" pedido' }, { auto: false, orcamento: '200000', plataforma, ...extra });

test('Windows: o XML tem os caminhos escapados, a hora local, e nada do pedido; registra em UTF-16 e tira só o que existe', async () => {
  const t = cria('2099-03-05 9h x', {}, 'win32');
  const reg = sistema.registro(t, alvo('win32'));
  assert.ok(reg.texto.includes('<StartBoundary>2099-03-05T09:00:00</StartBoundary>'));
  assert.ok(reg.texto.includes('<Command>C:\\Program Files\\nodejs\\node.exe</Command>'));
  assert.ok(reg.texto.includes(`<Arguments>&quot;C:\\Usuários\\João &amp; Zé\\newcodex\\cli.mjs&quot; exec --task ${t.id}</Arguments>`));
  assert.ok(!reg.texto.includes('segredo') && !reg.texto.includes('200000'));
  assert.match(sistema.registro(cria('every 90m x', {}, 'win32'), alvo('win32')).texto, /<Interval>PT90M<\/Interval>/);
  assert.match(sistema.registro(cria('every day 9h x', {}, 'win32'), alvo('win32')).texto, /<CalendarTrigger>.*<DaysInterval>1</);
  const feitos = [];
  let bytes;
  await sistema.registra(t, { ...alvo('win32'), roda: async (p, a) => { feitos.push([p, ...a.slice(0, 3)]); bytes = fs.readFileSync(a[4]); } });
  assert.deepEqual(feitos, [['schtasks', '/create', '/tn', `NewCodex\\${t.id}`]]);
  assert.deepEqual([...bytes.subarray(0, 2)], [0xff, 0xfe]);
  assert.equal(bytes.toString('utf16le').slice(1), reg.texto);
  assert.ok(sistema.le(t.id));
  const tira = [];
  await sistema.desregistra(t, { ...alvo('win32'), roda: async (p, a) => { tira.push(a[0]); } });
  assert.deepEqual([tira, sistema.le(t.id)], [['/query', '/delete'], null]);
  // a hora passou entre digitar e dizer sim: registrada, ela só valeria daqui a um ano, ou nunca
  const velha = { ...cria('in 5m x', {}, 'win32'), quando: Date.now() - 1000 };
  await assert.rejects(sistema.registra(velha, { ...alvo('win32'), roda: async () => assert.fail('não devia registrar') }), /já passou/);
  assert.equal(sistema.le(velha.id), null);
  assert.equal(cria('in 1m x', {}, 'win32').quando % 60_000, 0); // minuto inteiro, para cima
  const f = cria('18:30 x', {}, 'win32'); // recusado pelo Windows: não fica ficha de uma tarefa que não existe
  await assert.rejects(sistema.registra(f, { ...alvo('win32'), roda: async () => { throw new Error('acesso negado'); } }), /acesso negado/);
  assert.equal(sistema.le(f.id), null);
});

test('cron: os campos, as aspas que o sh desfaz, e as linhas dos outros intactas', async (ctx) => {
  const campos = (q) => { const t = cria(q, {}, 'linux'); return [t, sistema.registro(t, alvo('linux')).texto]; };
  const [t, linha] = campos('every day 7:05 x');
  assert.ok(linha.startsWith('5 7 * * * ') && linha.endsWith(`# newcodex:${t.id}\n`));
  assert.ok(!linha.includes('segredo'));
  assert.ok(campos('2099-03-05 9h x')[1].startsWith('0 9 5 3 * '));
  const [hora, umaHora] = campos('every 1h x');
  assert.ok(umaHora.startsWith(`${new Date(hora.quando).getMinutes()} * * * * `));
  assert.match(campos('every 15m x')[1], /^\d+-59\/15 \* \* \* \* /);
  assert.match(campos('every 6h x')[1], /^\d+ [0-5]-23\/6 \* \* \* /);
  assert.throws(() => campos('every 90m x'), /cron não repete a cada 1h30/);
  assert.throws(() => campos('every 10m x'), /mínimo é de 15 min/);

  let tab = '0 1 * * * backup';
  const roda = async (p, a, entrada) => { if (a[0] === '-l') return tab; tab = entrada; return ''; };
  await sistema.registra(t, { ...alvo('linux'), roda });
  assert.equal(tab, `0 1 * * * backup\n${linha}`);
  await sistema.registra(t, { ...alvo('linux'), roda }); // de novo não duplica
  assert.equal(tab.split('\n').filter(Boolean).length, 2);
  await sistema.desregistra(t, { ...alvo('linux'), roda });
  assert.equal(tab, '0 1 * * * backup\n');
  // Sem conseguir ler o crontab, não escreve por cima; "no crontab" é só vazio.
  const falha = (stderr) => async (p, a) => { if (a[0] === '-l') throw Object.assign(new Error('x'), { stderr }); tab = 'escreveu'; };
  await assert.rejects(sistema.registra(t, { ...alvo('linux'), roda: falha('permission denied') }));
  assert.notEqual(tab, 'escreveu');
  await sistema.registra(t, { ...alvo('linux'), roda: falha('no crontab for eu') });
  assert.equal(tab, 'escreveu');
  await sistema.desregistra(t, { ...alvo('linux'), roda: async () => '' });

  if (process.platform === 'win32') return ctx.diagnostic('sh: só fora do Windows');
  const pasta = path.join(raiz, "nó d'água 100%");
  fs.mkdirSync(pasta);
  const node = path.join(pasta, 'node');
  fs.writeFileSync(node, `#!/bin/sh\nprintf '%s\\n' "$0" "$@" > "${pasta}/saiu"\n`, { mode: 0o755 });
  const { texto } = sistema.registro(t, { plataforma: 'linux', node, cli: '/a b/`$(x)`/cli.mjs' });
  execFileSync('sh', ['-c', texto.trim().split(' ').slice(5).join(' ').replaceAll('\\%', '%')]); // o que o cron entrega ao sh
  assert.deepEqual(fs.readFileSync(path.join(pasta, 'saiu'), 'utf8').trim().split('\n'), [node, '/a b/`$(x)`/cli.mjs', 'exec', '--task', t.id]);
});

test('macOS: o plist passa os argumentos separados; de dentro da tarefa, só o arquivo sai', async () => {
  const t = cria('every 2h x', {}, 'darwin');
  const { texto } = sistema.registro(t, alvo('darwin'));
  assert.ok(texto.includes('<string>/home/joão silva/cli.mjs</string><string>exec</string><string>--task</string>'));
  assert.ok(texto.includes('<key>StartInterval</key><integer>7200</integer>') && !texto.includes('segredo'));
  assert.match(sistema.registro(cria('2099-03-05 9h x', {}, 'darwin'), alvo('darwin')).texto, /<key>Month<\/key><integer>3<\/integer><key>Day<\/key><integer>5<\/integer><key>Hour<\/key><integer>9</);
  const chamou = [];
  const roda = async (p, a) => { chamou.push(a[0]); };
  await sistema.registra(t, { ...alvo('darwin'), roda });
  const plist = path.join(os.homedir(), 'Library', 'LaunchAgents', `com.newcodex.${t.id}.plist`);
  assert.equal(fs.readFileSync(plist, 'utf8'), texto);
  await sistema.registro(t, alvo('darwin')).tira(roda, true);
  assert.deepEqual([chamou, fs.existsSync(plist)], [['bootstrap'], false]);
  await sistema.desregistra(t, { ...alvo('darwin'), roda });
  assert.deepEqual(chamou, ['bootstrap', 'bootout']);
});

test('quando o sistema chama: na pasta certa, com a saída guardada; conta as vezes, sai do agendador no fim e pode voltar', async () => {
  const casa = process.cwd();
  const a = { ...alvo('win32'), saidas: [] };
  const chamou = [];
  const roda = async (p, x) => { chamou.push(x[0]); };
  const t = cria('every 1h x', { auto: true }, 'win32');
  await sistema.registra(t, { ...a, roda });
  process.chdir(raiz);
  const tela = { write(s) { this.viu = (this.viu ?? '') + s; } };
  await sistema.executa(t.id, async (x) => { assert.deepEqual([x.auto, x.orcamento, process.cwd()], [true, '200000', casa]); tela.write('\x1b[31mresposta\x1b[0m'); }, { ...a, roda, saidas: [tela] });
  let d = sistema.le(t.id);
  assert.deepEqual([d.feitas, d.ultima.ok, d.rodando, tela.viu], [1, true, undefined, '\x1b[31mresposta\x1b[0m']);
  assert.match(fs.readFileSync(d.ultima.arquivo, 'utf8'), /Pedido: segredo "do" pedido\nPasta: .*\n\nresposta$/);
  assert.deepEqual(sistema.novidades(casa).map((x) => x.id), [t.id]);
  sistema.vista(d); assert.deepEqual(sistema.novidades(casa), []);
  // A anterior ainda roda: esta não começa.
  sistema.grava({ ...sistema.le(t.id), rodando: { pid: process.pid, ligou: Date.now() - os.uptime() * 1000 } });
  await sistema.executa(t.id, () => assert.fail('duas ao mesmo tempo'), { ...a, roda });
  sistema.grava({ ...sistema.le(t.id), rodando: undefined, feitas: VEZES - 1 });
  chamou.length = 0;
  await assert.rejects(sistema.executa(t.id, async () => { throw new Error('sem rede'); }, { ...a, roda }), /sem rede/);
  d = sistema.le(t.id);
  assert.deepEqual([d.feitas, d.ultima.ok, d.acabou, chamou], [VEZES, false, true, ['/query', '/delete']]);
  assert.match(fs.readFileSync(d.ultima.arquivo, 'utf8'), /Erro: sem rede/);
  await sistema.executa(t.id, () => assert.fail('passou do limite'), { ...a, roda });
  chamou.length = 0;
  await sistema.renova(d, { ...a, roda });
  d = sistema.le(t.id);
  assert.deepEqual([d.limite, d.acabou, chamou.at(-1)], [2 * VEZES, undefined, '/create']);
  assert.ok(d.quando > Date.now());
  await assert.rejects(sistema.executa('../../auth', () => {}, a), /não existe mais/);
  await sistema.desregistra(d, { ...a, roda });
});

test('newcodex exec --task: sem conta, falha e a saída diz por quê', () => {
  const t = cria('every day 9h x');
  sistema.grava(t);
  fs.rmSync(path.join(PASTA, 'auth.json'));
  const r = spawnSync(process.execPath, [path.join(import.meta.dirname, '..', 'cli.mjs'), 'exec', '--task', t.id, '--lang', 'pt'], { encoding: 'utf8', cwd: raiz });
  assert.equal(r.status, 1, r.stderr);
  const { ultima } = sistema.le(t.id);
  assert.equal(ultima.ok, false);
  assert.match(fs.readFileSync(ultima.arquivo, 'utf8'), /Você não está conectado/);
  fs.rmSync(path.join(PASTA, 'tarefas', `${t.id}.json`));
});

test('/schedule --os: pergunta o que pode, mostra tudo, e só registra depois do sim; depois mostra o resultado e tira', async () => {
  const t = monta();
  const feitos = [];
  t.agendaNaTela.sistema = { ...sistema, nova: (q, p, o) => sistema.nova(q, p, { ...o, plataforma: 'win32' }), registra: async (x) => { feitos.push(x); sistema.grava(x); }, desregistra: (x) => sistema.desregistra(x, { plataforma: 'win32', roda: async () => {} }) };
  const vai = async () => { await t.comando('/schedule --os every day 9:00 resuma o que mudou'); assert.match(t.ve(), /Só ler e responder[\s\S]*Editar e rodar comandos/); await escolhe(t, 'Só ler'); };
  await vai();
  assert.match(t.ditos(), /> resuma o que mudou[\s\S]*Pasta: [\s\S]*só lê e responde[\s\S]*Limite de gasto: nenhum[\s\S]*Para sozinha depois de 20 vezes[\s\S]*Exatamente isto:\n```[\s\S]*exec --task/);
  assert.match(t.ve(), /▸ Não/);
  await t.menu.escolhe(t.menu.itens[0]);
  assert.deepEqual([feitos, sistema.lista()], [[], []]);
  await vai(); await escolhe(t, 'Sim');
  assert.equal(feitos.length, 1);
  const x = sistema.le(feitos[0].id);
  const arquivo = path.join(raiz, 'saida.txt');
  fs.writeFileSync(arquivo, 'três commits');
  sistema.grava({ ...x, ultima: { quando: Date.now(), ok: true, arquivo } });
  t.agendaNaTela.abre();
  assert.match(t.ditos(), /A tarefa do sistema "resuma o que mudou" rodou/);
  await t.comando('/schedule --os'); await escolhe(t, 'resuma'); await escolhe(t, 'Ver o último');
  assert.match(t.ditos(), /três commits/);
  assert.ok(sistema.le(x.id).ultima.vista);
  await t.comando('/schedule --os'); await escolhe(t, 'resuma'); await escolhe(t, 'Tirar');
  assert.deepEqual(sistema.lista(), []);
});

// Só na máquina descartável do GitHub: no computador de alguém, um teste não mexe no agendador.
test('Agendador de Tarefas de verdade: aceita o XML, mostra a tarefa e a apaga', { skip: process.platform !== 'win32' || process.env.GITHUB_ACTIONS !== 'true' }, async () => {
  const { execFileSync } = await import('node:child_process');
  const { desregistra, nova, registra } = await import('../src/agente/sistema.mjs');
  const existe = (id) => { try { execFileSync('schtasks', ['/query', '/tn', `NewCodex\\${id}`], { stdio: 'pipe' }); return true; } catch { return false; } };
  const dia = 24 * 3600_000;
  for (const regra of [{ tipo: 'em' }, { tipo: 'cada', ms: 3600_000 }, { tipo: 'dia', hora: { h: 9, m: 0 } }]) {
    const t = nova({ ...regra, quando: Date.now() + 30 * dia }, { texto: 'relatório de ação' }, { auto: false });
    try { await registra(t); assert.equal(existe(t.id), true, regra.tipo); } finally { await desregistra(t); }
    assert.equal(existe(t.id), false, regra.tipo);
  }
});
