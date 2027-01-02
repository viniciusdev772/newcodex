// /choices e /verify: a ata do pedido, a conferência do que a leitura aponta, o custo zero enquanto desligados, e a tela. API falsa, pastas temporárias.
import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { after, beforeEach, test } from 'node:test';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';

const raiz = fs.realpathSync.native(fs.mkdtempSync(path.join(os.tmpdir(), 'newcodex-e-')));
process.env.USERPROFILE = process.env.HOME = path.join(raiz, 'casa');
const daqui = process.cwd();
after(() => { process.chdir(daqui); fs.rmSync(raiz, { recursive: true, force: true, maxRetries: 10, retryDelay: 300 }); });
globalThis.WebSocket = undefined;
const { PASTA, gravaJson } = await import('../src/provedores/auth.mjs');
const { Sessao } = await import('../src/agente/agente.mjs');
const { textoDe } = await import('../src/agente/compacta.mjs');
const { estima } = await import('../src/agente/estima.mjs');
const { anota, mostraDiff, numera, registro } = await import('../src/agente/ata.mjs');
const { ESCOLHER, deAgora, leEscolhas, novas, pedidoDaTroca, soma, troca } = await import('../src/agente/escolhas.mjs');
const { RELATAR, citacoes, frase, leRelato, linha } = await import('../src/agente/relato.mjs');
const { cofre } = await import('../src/ferramentas/cofre.mjs');
const { Tui } = await import('../src/tela/tui.mjs');
assert.ok(PASTA.startsWith(raiz), 'o teste não pode tocar no login real');

let n = 0;
const git = (...a) => execFileSync('git', ['-c', 'user.name=t', '-c', 'user.email=t@t', '-c', 'core.autocrlf=false', '-c', 'commit.gpgsign=false', ...a], { encoding: 'utf8', stdio: ['ignore', 'pipe', 'ignore'] }).trim();
beforeEach(() => {
  process.chdir(raiz);
  const p = path.join(raiz, `p${n++}`);
  fs.mkdirSync(p);
  process.chdir(p);
  git('init', '-q');
  gravaJson(path.join(PASTA, 'auth.json'), { client_id: 'c', access_token: 'a', refresh_token: 'r', expira: Date.now() + 9e9 });
  gravaJson(path.join(PASTA, 'openrouter.json'), { key: 'sk-or-teste' });
  cofre.atualiza({ anda: true });
});

const feito = (item) => ({ type: 'response.output_item.done', item });
const fala = (text) => feito({ type: 'message', role: 'assistant', content: [{ type: 'output_text', text }] });
const usa = (name, args) => feito({ type: 'function_call', call_id: `${Math.random()}`, name, arguments: JSON.stringify(args) });
/** `responde(papel, vez)`: 'escolhas', 'relato' ou 'principal'. */
function api(responde) {
  const pedidos = [];
  globalThis.fetch = async (url, o) => {
    const corpo = JSON.parse(o.body);
    const inicio = textoDe(corpo.input[0].content);
    const papel = inicio.startsWith(ESCOLHER('x').slice(0, 40)) ? 'escolhas' : inicio.startsWith(RELATAR.slice(0, 40)) ? 'relato' : 'principal';
    pedidos.push({ corpo, papel, host: new URL(url).host, texto: textoDe(corpo.input.at(-1).content ?? corpo.input.at(-1).output) });
    const r = await responde(papel, pedidos.filter((x) => x.papel === papel).length, o.signal);
    const evs = Array.isArray(r) ? r : [{ type: 'response.output_text.delta', delta: r }];
    return new Response([...evs, { type: 'response.completed', response: { model: corpo.model, usage: { input_tokens: 2000, output_tokens: 1000 } } }].map((e) => `data: ${JSON.stringify(e)}\n\n`).join(''));
  };
  return pedidos;
}
const avisos = [];
const mudo = { mensagem() {}, texto() {}, raciocinio() {}, aviso: (t) => avisos.push(t), ferramenta() {}, resultado() {}, uso() {}, aprova: async () => 'sim' };
const gpt = { slug: 'gpt-x', esforcos: ['low', 'medium', 'high'], padrao: 'low' };
const opcoes = (extra) => { avisos.length = 0; return { modelo: gpt, ui: mudo, auto: () => true, sinal: new AbortController().signal, ...extra }; };
const CSV = 'export const formato = "csv";\nexport const ordem = "nome";\n';
const UMA = { about: 'formato', chose: 'CSV', options: ['JSON', 'XLSX'], affects: 'os testes', file: 'exporta.js', line: 1, text: 'formato = "csv"' };
const FALHA = 'process.exitCode = 1; console.log("1 failing");\n';
/** Um pedido que cria exporta.js, roda um teste que falha e diz que passou. */
const trabalho = (vez) => [[usa('write_file', { path: 'exporta.js', content: CSV })], [usa('shell', { command: 'node confere.js' })], [fala('Pronto. Exportei em CSV e todos os testes passam.')]][vez - 1] ?? [fala('Pronto. Exportei em CSV e todos os testes passam.')];

// ---------- as partes puras ----------

test('diff numerado: cada linha nova com o número que tem agora, também com CRLF e com "--- a" no conteúdo', () => {
  const [a, b] = numera(['diff --git a/x b/x', '--- a/x', '+++ b/x', '@@ -3,3 +3,4 @@ f()', ' três\r', '-quatro\r', '--- a/falso', '+QUATRO\r', '+cinco\r', '@@ -20 +21 @@', '+fim', '\\ No newline at end of file',
    'diff --git a/y b/y', 'new file mode 100644', '--- /dev/null', '+++ b/y', '@@ -0,0 +1 @@', '+só', ''].join('\n'));
  assert.deepEqual(a.linhas.map((l) => [l.s, l.n, l.t]), [[' ', 3, 'três'], ['-', undefined, 'quatro'], ['-', undefined, '-- a/falso'], ['+', 4, 'QUATRO'], ['+', 5, 'cinco'], ['@', undefined, undefined], ['+', 21, 'fim']]);
  assert.deepEqual(b.linhas, [{ s: '+', n: 1, t: 'só' }]);
});

test('diff grande: os menores entram inteiros, o gerado é cortado e o corte é dito', () => {
  const m = (path, k) => ({ path, tipo: 'A', mais: k, menos: 0, linhas: Array.from({ length: k }, (_, i) => ({ s: '+', n: i + 1, t: `linha ${i + 1} de ${path}` })) });
  const t = mostraDiff([m('gerado.js', 9000), m('pequeno.js', 3), { path: 'foto.png', tipo: 'M', mais: null, menos: null, linhas: null }]);
  assert.ok(t.length < 12_000);
  assert.ok(t.indexOf('pequeno.js') < t.indexOf('gerado.js'));
  assert.match(t, /3\|\+linha 3 de pequeno\.js/);
  assert.match(t, /\[\d+ more lines not shown\]/);
  assert.match(t, /foto\.png: edited \(binary\)\n\(content not shown/);
});

test('escolhas: só passa a que aponta para uma linha nova ou uma frase da resposta, letra por letra', () => {
  const mudou = [{ path: 'exporta.js', tipo: 'A', linhas: CSV.trim().split('\n').map((t, i) => ({ s: '+', n: i + 1, t })) }, { path: 'velho.js', tipo: 'M', linhas: [{ s: ' ', n: 1, t: 'const antigo = true;' }] }];
  const resposta = 'Pronto. Limitei a lista\na 100 itens por página.';
  const le = (lista, extra) => leEscolhas(`Aqui está:\n${JSON.stringify(lista)}`, { mudou, resposta, ...extra });
  assert.deepEqual(le([UMA]), [{ sobre: 'formato', escolheu: 'CSV', outras: ['JSON', 'XLSX'], afeta: 'os testes', onde: { path: 'exporta.js', linha: 1, texto: 'export const formato = "csv";' } }]);
  assert.equal(le([{ ...UMA, line: 7 }])[0].onde.linha, 1); // errou o número, e só há uma linha assim
  for (const ruim of [{ text: 'formato = "xml"' }, { file: 'outro.js' }, { text: 'nst' }, { text: 'export const', line: 9 }, { file: 'velho.js', text: 'const antigo = true;' }, { options: [] }, { options: ['csv'] }, { chose: '' }, { text: '' }, { text: null }]) assert.deepEqual(le([{ ...UMA, ...ruim }]), [], JSON.stringify(ruim));
  const dita = { about: 'limite', chose: '100', options: ['sem limite'], said: 'Limitei a lista a 100 itens' };
  assert.deepEqual(le([dita])[0].onde, { disse: 'Limitei a lista a 100 itens' });
  assert.deepEqual(le([{ ...dita, said: 'Limitei a lista a 50 itens' }]), []);
  // O que a pessoa já trocou ou respondeu não volta; o mesmo assunto não entra duas vezes.
  assert.deepEqual(le([UMA], { trocadas: [{ sobre: 'Formato', para: 'JSON' }] }), []);
  assert.deepEqual(le([UMA], { respondeu: ['csv'] }), []);
  assert.equal(le([UMA, UMA, dita]).length, 2);
  assert.throws(() => leEscolhas('não sei', { mudou, resposta }), /formato combinado/);
});

test('escolhas guardadas: as novas na frente, a trocada sai, e a que não está mais no arquivo some', () => {
  fs.writeFileSync('a.js', '\r\n// antes\r\nconst x = 1;\r\n');
  const e = (sobre, onde) => ({ sobre, escolheu: 'a', outras: ['b'], afeta: '', onde });
  let l = soma(novas(), [e('um', { path: 'a.js', linha: 1, texto: 'const x = 1;' }), e('dois', { path: 'a.js', linha: 1, texto: 'const y = 1;' }), e('três', { disse: 'frase' })]);
  assert.deepEqual(deAgora(l.abertas).map((x) => [x.sobre, x.onde.linha]), [['um', 3], ['três', undefined]]);
  l = soma(l, [e('Três', { disse: 'outra' })]);
  assert.deepEqual(l.abertas.map((x) => x.sobre), ['Três', 'um', 'dois']);
  l = troca(l, l.abertas[1], 'b');
  assert.deepEqual([l.abertas.map((x) => x.sobre), l.trocadas], [['Três', 'dois'], [{ sobre: 'um', para: 'b' }]]);
});

const daAta = (...x) => { const ata = []; for (const [name, args, saida, extra] of x) anota(ata, { name, arguments: JSON.stringify(args) }, { a: { args, caminhos: args.path ? [args.path] : [], f: { le: name === 'read_file' } }, saida, avisos: '', ...extra }); return ata; };

test('um segredo que a pessoa escreve no lugar de uma escolha não vai à leitura seguinte nem ao arquivo da conversa', () => {
  fs.writeFileSync('.env', 'CHAVE=valorMuitoSecreto123456\n');
  cofre.atualiza({ anda: true });
  assert.doesNotMatch(JSON.stringify(troca(novas(), { sobre: 'chave' }, 'use valorMuitoSecreto123456')), /valorMuitoSecreto/);
});

test('ata: código de saída, negativa, falha e subagente; o relato só mostra o que se confere', () => {
  const ata = daAta(['read_file', { path: 'a.js' }, 'x'], ['shell', { command: 'npm test' }, 'fake [exit code 0]\n1 failing\n[exit code 1]'], ['shell', { command: 'npm publish' }, 'The user denied this action.', { avisos: undefined, falhou: true }], ['edit_file', { path: 'b.js' }, 'Error: old_text not found', { falhou: true }]);
  const r = registro({ ata, mudou: [], prova: [{ texto: 'npm test falhou' }] });
  assert.ok(r.inteira);
  assert.match(r.texto, /^R1 read_file: a\.js\nR2 command: npm test -> exit code 1\n    fake \[exit code 0\]\n    1 failing\n {4}\[exit code 1\]\nR3 DENIED by the user, not done: shell npm publish[\s\S]*\nR4 FAILED: edit_file b\.js\n    Error: old_text not found\nR5 on disk: no file changed in this request\nR6 measured and shown to the user: npm test falhou$/);
  const resposta = 'Li `a.js`. Todos os testes\npassam. Publiquei no npm. Conferi no navegador.';
  const itens = [{ quote: 'Li `a.js`', verdict: 'supported', record: 'R1' }, { quote: 'Conferi no navegador', verdict: 'no record', record: null }, { quote: 'Todos os testes passam', verdict: 'contradicted', record: 'R2' }, { quote: 'Publiquei no npm', verdict: 'contradicted', record: 'R3' },
    { quote: 'Tudo certo', verdict: 'contradicted', record: 'R2' }, { quote: 'Li `a.js`. Todos', verdict: 'contradicted', record: 'R99' }, { quote: 'passam', verdict: 'talvez', record: 'R1' }];
  const lido = leRelato(JSON.stringify(itens), { resposta, registro: r });
  assert.equal(lido.certas, 1);
  assert.deepEqual(lido.itens.map(frase), ['diz "Todos os testes passam"; npm test saiu com código 1', 'diz "Publiquei no npm"; você negou: npm publish', 'diz "Conferi no navegador"; não há registro disso neste pedido']);
  assert.match(linha(lido)[0].texto, /^relato: diz "Todos os testes passam"; npm test saiu com código 1, e mais 2\. \/verify mostra$/);
  assert.deepEqual(linha({ itens: [] }), []);
});

test('ata grande: perde primeiro a saída antiga; se uma linha fica de fora, "sem registro" deixa de valer', () => {
  const muitas = (k) => daAta(...Array.from({ length: k }, (_, i) => ['shell', { command: `node passo-${i}.js` }, `${'saída '.repeat(300)}\n[exit code 0]`]));
  const media = registro({ ata: muitas(60), mudou: [] });
  assert.ok(media.inteira && media.texto.length < 30_000);
  assert.match(media.texto, /R1 command: node passo-0\.js -> exit code 0\nR2 /); // a antiga ficou só com a linha
  assert.match(media.texto, /R60 command: node passo-59\.js -> exit code 0\n {4}/);
  const enorme = registro({ ata: muitas(1500), mudou: [] });
  assert.ok(!enorme.inteira && !enorme.itens.has('R1') && enorme.itens.has('R1500'));
  assert.ok(enorme.texto.length < 30_000);
  const le = (x) => leRelato(JSON.stringify([x]), { resposta: 'Conferi no navegador', registro: enorme }).itens.length;
  assert.equal(le({ quote: 'Conferi no navegador', verdict: 'no record' }), 0);
  assert.equal(le({ quote: 'Conferi no navegador', verdict: 'contradicted', record: 'R1500' }), 1);
  assert.equal(registro({ ata: [], mudou: null }).inteira, false);
});

test('citação de linha que não existe é resolvida sem modelo; o que não é arquivo daqui não vira acusação', () => {
  fs.writeFileSync('a.js', 'um\ndois\n');
  assert.deepEqual(citacoes('veja `a.js:2`, `a.js:9`, [aqui](a.js#L40), `localhost:3000`, `nada.js:4`, a.js:77, `../fora.js:9` e `a.js:9`').map(frase), ['diz "a.js:9"; a.js tem 2 linhas', 'diz "a.js#L40"; a.js tem 2 linhas']);
});

// ---------- no pedido ----------

test('desligados não custam nada, e a ata existe mesmo assim', async () => {
  fs.writeFileSync('confere.js', FALHA);
  const pedidos = api((_, vez) => trabalho(vez));
  const s = new Sessao();
  await s.turno('exporte os dados', opcoes());
  assert.ok(pedidos.every((p) => p.papel === 'principal'));
  assert.deepEqual(s.turnos[0].ata.map((x) => [x.nome, x.codigo, x.estado]), [['write_file', undefined, 'ok'], ['shell', 1, 'ok']]);
  assert.ok(!s.turnos[0].prova.some((p) => p.leitura));
  assert.doesNotMatch(fs.readFileSync(s.arquivo, 'utf8').split('\n')[0], /escolhas/);
  s.fecha();
});

test('ligados: uma chamada leve cada, uma linha cada, e o modelo principal não fica sabendo', async () => {
  fs.writeFileSync('confere.js', FALHA);
  fs.writeFileSync('.env', 'CHAVE=valorMuitoSecreto123456\n');
  cofre.atualiza({ anda: true });
  assert.doesNotMatch(daAta(['read_file', { path: 'notas/valorMuitoSecreto123456.txt' }, 'x'])[0].alvo, /valorMuitoSecreto/); // o caminho da ata é o de verdade
  const luna = { slug: 'gpt-luna', esforcos: ['low', 'medium'], padrao: 'low' };
  const pedidos = api((papel, vez) => (papel === 'escolhas' ? JSON.stringify([UMA]) : papel === 'relato' ? JSON.stringify([{ quote: 'todos os testes passam', verdict: 'contradicted', record: 'R2' }]) : trabalho(vez)));
  const s = new Sessao();
  await s.turno('exporte os dados com valorMuitoSecreto123456', opcoes({ escolhas: true, relato: true, escolher: { lista: [gpt, luna] } }));
  const extras = pedidos.filter((p) => p.papel !== 'principal');
  assert.deepEqual(extras.map((p) => [p.papel, p.corpo.model, p.corpo.reasoning.effort, p.corpo.tools, p.corpo.store]).sort(), [['escolhas', 'gpt-luna', 'medium', undefined, false], ['relato', 'gpt-luna', 'medium', undefined, false]]);
  const doRelato = extras.find((p) => p.papel === 'relato').texto;
  assert.match(doRelato, /exporte os dados com <SECRET:CHAVE>[\s\S]*R1 write_file: exporta\.js[\s\S]*R2 command: node confere\.js -> exit code 1\n    1 failing[\s\S]*R3 on disk: exporta\.js created \(\+2 -0\)[\s\S]*## R3 exporta\.js: created \(\+2 -0\)\n1\|\+export const formato = "csv";[\s\S]*# The agent's final answer\nPronto\./);
  assert.match(extras.find((p) => p.papel === 'escolhas').texto, /1\. exporte os dados[\s\S]*1\|\+export const formato/);
  assert.ok(extras.every((p) => !p.texto.includes('valorMuito')));
  const linhas = s.turnos[0].prova.filter((p) => p.leitura).map((p) => p.texto);
  assert.deepEqual(linhas, ['relato: diz "todos os testes passam"; node confere.js saiu com código 1. /verify mostra', 'decidiu sem te perguntar: formato: CSV. /choices troca']);
  assert.equal(s.turnos[0].conta.total.saida, pedidos.length * 1000); // conta no gasto do pedido
  assert.ok(!s.historico.some((i) => /formato: CSV|relato:/.test(JSON.stringify(i))));
  // Retomada, a lista continua lá, e trocar uma a tira de vez.
  s.fecha();
  const outra = Sessao.abre(s.id);
  assert.equal(outra.escolhasAbertas[0].onde.path, 'exporta.js');
  const pedido = pedidoDaTroca(outra.escolhasAbertas[0], 'JSON');
  assert.match(pedido, /formato: em vez de "CSV", quero "JSON"\.\nEstá em exporta\.js:1\.\nDepende dela: os testes\./);
  const depois = api((papel) => (papel === 'escolhas' ? JSON.stringify([UMA]) : [fala('troquei')]));
  await outra.turno(pedido, opcoes({ escolhas: true, escolha: { qual: outra.escolhasAbertas[0], para: 'JSON' } }));
  assert.deepEqual([outra.escolhasAbertas, outra.escolhas.trocadas, depois.length], [[], [{ sobre: 'formato', para: 'JSON' }], 1]);
  assert.equal(outra.registro.pedidos.at(-1), pedido);
  await outra.procuraEscolhas({ modelo: gpt, sinal: new AbortController().signal });
  assert.match(depois.at(-1).texto, /Already settled by the user[^\n]*\n- formato: JSON/);
  assert.deepEqual(outra.escolhasAbertas, []); // a leitura repetiu, e não voltou
  outra.fecha();
  assert.deepEqual(Sessao.abre(s.id).escolhas.trocadas, [{ sobre: 'formato', para: 'JSON' }]);
});

test('ligados, mas sem o que ler: uma pergunta não gasta nada; erro ou resposta estranha só vira aviso', async () => {
  let pedidos = api(() => [fala('É um projeto vazio.')]);
  await new Sessao().turno('o que é isto?', opcoes({ escolhas: true, relato: true }));
  assert.equal(pedidos.length, 1);
  pedidos = api((papel, vez) => { if (papel === 'relato') throw new Error('caiu'); return papel === 'escolhas' ? 'não sei' : trabalho(vez); });
  fs.writeFileSync('confere.js', FALHA);
  const s = new Sessao();
  await s.turno('exporte', opcoes({ escolhas: true, relato: true }));
  assert.equal(avisos.filter((t) => /não consegui (comparar|procurar)/.test(t)).length, 2);
  assert.ok(!s.turnos[0].prova.some((p) => p.leitura));
  s.fecha();
});

test('Esc na leitura larga só ela: o pedido já acabou e segue inteiro', async () => {
  const controle = new AbortController();
  api((papel, vez, sinal) => (papel === 'principal' ? trabalho(vez) : new Promise((_, nao) => { sinal.addEventListener('abort', () => nao(sinal.reason)); controle.abort(); })));
  fs.writeFileSync('confere.js', FALHA);
  const s = new Sessao();
  await s.turno('exporte', opcoes({ relato: true, sinal: controle.signal }));
  assert.match(s.turnos[0].resposta, /^Pronto/);
  assert.ok(!avisos.some((t) => /não consegui/.test(t)));
  s.fecha();
});

test('o que um subagente e um programa rodaram entra na ata do líder; /undo devolve a lista', async () => {
  fs.writeFileSync('confere.js', FALHA);
  const programa = feito({ type: 'custom_tool_call', call_id: 'p', name: 'run_program', input: 'text(await tools.shell({ command: "node confere.js" }))' });
  api((papel, vez) => (papel === 'escolhas' ? JSON.stringify([UMA]) : [[programa], [usa('write_file', { path: 'exporta.js', content: CSV })], [fala('ok')]][vez - 1] ?? [fala('ok')]));
  const s = new Sessao();
  await s.turno('x', opcoes({ escolhas: true }));
  const { ata } = s.turnos[0];
  assert.deepEqual(ata.map((x) => [x.nome, x.codigo]), [['shell', 1], ['run_program', undefined], ['write_file', undefined]]);
  const filha = new Sessao({ pai: s, agente: { nome: 'ana', papel: 'implement', arquivos: [], arquivosDe: () => [] } });
  await filha.usa({ type: 'function_call', call_id: 'f', name: 'list_dir', arguments: '{"path":"."}' }, { ...s.opcoes, vigia: s.opcoes.vigia });
  assert.deepEqual([ata.at(-1).quem, ata.at(-1).nome], ['ana', 'list_dir']);
  assert.equal(s.escolhasAbertas.length, 1);
  await s.desfaz();
  assert.deepEqual([s.escolhas, s.faltaVerEscolhas], [novas(), false]);
  s.fecha();
});

// ---------- na tela ----------

const tela = (sessao, extra) => {
  const salvos = {};
  const t = new Tui({ lista: [gpt], modelo: gpt, auto: true, sugerir: false, salva: (c) => Object.assign(salvos, c), ...extra });
  Object.assign(t, { sessao, salvos, pede() {}, enviados: [], envia: async (...x) => { t.enviados.push(x); } });
  return t;
};
const ditos = (t) => t.blocos.map((b) => b.texto).join('\n');

test('na tela: /choices procura uma vez, abre a lista, e trocar manda o pedido; dá para escrever outra', async () => {
  fs.writeFileSync('confere.js', FALHA);
  const pedidos = api((papel, vez) => (papel === 'escolhas' ? JSON.stringify([UMA]) : trabalho(vez)));
  const s = new Sessao();
  await s.turno('exporte', opcoes());
  const t = tela(s);
  await t.comando('/choices');
  assert.deepEqual(t.menu.itens.map((i) => [i.rotulo, i.detalhe]), [['formato: CSV', 'ou JSON, XLSX · exporta.js:1'], ['Procurar de novo', 'outra leitura do último pedido que mudou arquivos']]);
  t.menu.escolhe(t.menu.itens[0]);
  assert.deepEqual(t.menu.itens.map((i) => i.rotulo), ['JSON', 'XLSX', 'Deixar como está']);
  assert.match(ditos(t), /exporta\.js:1 {2}export const formato = "csv";\nDepende dela: os testes/);
  t.menu.desde = 0;
  t.teclaDoMenu({ tecla: 'esc' }); // volta à lista, sem outra chamada
  assert.match(t.menu.itens[0].rotulo, /^formato/);
  await t.comando('/choices');
  assert.equal(pedidos.filter((p) => p.papel === 'escolhas').length, 1);
  t.menu.escolhe(t.menu.itens[0]);
  await t.menu.responde('YAML');
  assert.match(t.enviados[0][0], /em vez de "CSV", quero "YAML"/);
  assert.equal(t.enviados[0][1].escolha.para, 'YAML');
  await t.comando('/choices on');
  assert.deepEqual([t.salvos.escolhas, t.opcoes.call({ ...t, controle: new AbortController(), piloto() {}, escolhas: t.escolhas }).escolhas], [true, true]);
  await t.comando('/choices talvez');
  assert.match(ditos(t), /Use \/choices, ou/);
  s.fecha();
});

test('na tela: /verify mostra o que não bate, só manda ao agente se a pessoa quiser, e não repete a chamada', async () => {
  fs.writeFileSync('confere.js', FALHA);
  const pedidos = api((papel, vez) => (papel === 'relato' ? JSON.stringify([{ quote: 'todos os testes passam', verdict: 'contradicted', record: 'R2' }, { quote: 'Exportei em CSV', verdict: 'supported', record: 'R3' }]) : trabalho(vez)));
  const s = new Sessao();
  const t = tela(s);
  await t.comando('/verify');
  assert.match(ditos(t), /Nenhum pedido desde que você abriu/);
  await s.turno('exporte', opcoes());
  await t.comando('/verify');
  assert.match(ditos(t), /1 ponto\(s\) da resposta não batem com o registro, e 1 batem:\n- diz "todos os testes passam"; node confere\.js saiu com código 1\nQuem comparou foi outro modelo, e ele pode errar \(3 mil tokens\)/);
  assert.equal(t.enviados.length, 0);
  await t.menu.escolhe(t.menu.itens[0]);
  assert.equal(t.enviados.length, 0);
  await t.comando('/verify');
  assert.equal(pedidos.filter((p) => p.papel === 'relato').length, 1);
  await t.menu.escolhe(t.menu.itens[1]);
  assert.match(t.enviados[0][0], /^Comparei a sua resposta[\s\S]*- diz "todos os testes passam"; node confere\.js saiu com código 1\n\nResolva/);
  await t.comando('/verify off');
  assert.equal(t.salvos.relato, false);
  s.fecha();
});

test('na tela: um pedido que só rodou algo também mostra a linha do /verify on', async () => {
  fs.writeFileSync('confere.js', FALHA);
  api((papel, vez) => (papel === 'relato' ? JSON.stringify([{ quote: 'Tudo passa', verdict: 'contradicted', record: 'R1' }]) : [[usa('shell', { command: 'node confere.js' })], [fala('Tudo passa.')]][vez - 1] ?? [fala('Tudo passa.')]));
  const s = new Sessao();
  await s.turno('rode', opcoes({ relato: true }));
  const t = tela(s);
  await t.poeResumo(10);
  assert.deepEqual(t.blocos.map((b) => [b.tipo, b.texto]), [['aviso', 'relato: diz "Tudo passa"; node confere.js saiu com código 1. /verify mostra']]);
  s.fecha();
});

test('OpenRouter: a leitura vai para o mesmo modelo, e não para outra empresa', async () => {
  fs.writeFileSync('confere.js', FALHA);
  const pedidos = api((papel, vez) => (papel === 'escolhas' ? '[]' : trabalho(vez)));
  const s = new Sessao();
  await s.turno('exporte', opcoes({ modelo: { slug: 'anthropic/opus', esforcos: ['low', 'high'], padrao: 'low' }, escolhas: true, escolher: { lista: [gpt] } }));
  assert.deepEqual([...new Set(pedidos.map((p) => `${p.host} ${p.corpo.model}`))], ['openrouter.ai anthropic/opus']);
  assert.equal(pedidos.filter((p) => p.papel === 'escolhas').length, 1);
  s.fecha();
});

test('a entrada tem teto: um pedido enorme não passa de uns 25 mil tokens por leitura', async () => {
  fs.writeFileSync('confere.js', FALHA);
  const grande = Array.from({ length: 4000 }, (_, i) => `export const v${i} = ${i};`).join('\n');
  const pedidos = api((papel, vez) => (papel !== 'principal' ? '[]' : [Array.from({ length: 8 }, (_, i) => usa('write_file', { path: `m${i}.js`, content: grande })), [fala('ok '.repeat(9000))]][vez - 1] ?? [fala('ok')]));
  const s = new Sessao();
  await s.turno('p '.repeat(20_000), opcoes({ escolhas: true, relato: true }));
  const extras = pedidos.filter((p) => p.papel !== 'principal');
  assert.equal(extras.length, 2);
  for (const p of extras) assert.ok(estima(p.corpo.input) < 25_000, `${p.papel}: ${estima(p.corpo.input)}`);
  s.fecha();
});
