// O cofre: o provedor não recebe os valores secretos dos .env, e eles voltam só na hora em que a ferramenta roda.
import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { after, beforeEach, test } from 'node:test';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';

const raiz = fs.realpathSync(fs.mkdtempSync(path.join(os.tmpdir(), 'newcodex-k-')));
process.env.USERPROFILE = process.env.HOME = path.join(raiz, 'casa');
const daqui = process.cwd();
after(() => { process.chdir(daqui); fs.rmSync(raiz, { recursive: true, force: true, maxRetries: 10, retryDelay: 300 }); });
globalThis.WebSocket = undefined;
const { PASTA, gravaJson } = await import('../src/provedores/auth.mjs');
const { Sessao } = await import('../src/agente/agente.mjs');
const { decide } = await import('../src/agente/decide.mjs');
const { textoDe } = await import('../src/agente/compacta.mjs');
const { SEGREDOS, cofre, ehEnv, leEnv, noBash, noPowerShell } = await import('../src/ferramentas/cofre.mjs');
const { procuraConversas } = await import('../src/ferramentas/conversas.mjs');
const { FERRAMENTAS } = await import('../src/ferramentas/ferramentas.mjs');
const { Tui } = await import('../src/tela/tui.mjs');
assert.ok(PASTA.startsWith(raiz), 'o teste não pode tocar no login real');

const CHAVE = 'sk_live_51HabcdefGHIJKLMN';
const M = '<SECRET:STRIPE_KEY>';
let n = 0;
beforeEach(() => {
  process.chdir(fs.mkdirSync(path.join(raiz, `p${n++}`, 'x'), { recursive: true }) && path.join(raiz, `p${n - 1}`));
  gravaJson(path.join(PASTA, 'auth.json'), { client_id: 'c', access_token: 'a', refresh_token: 'r', expira: Date.now() + 3.6e6 });
  gravaJson(path.join(PASTA, 'openrouter.json'), { key: 'sk-or' });
  cofre.zera();
});
const env = (texto, onde = '.env') => { fs.mkdirSync(path.dirname(path.resolve(onde)), { recursive: true }); fs.writeFileSync(onde, texto); return cofre.atualiza(); };

const feito = (item) => ({ type: 'response.output_item.done', item });
const fala = (text) => feito({ type: 'message', role: 'assistant', content: [{ type: 'output_text', text }] });
const usa = (name, args, extra) => feito({ type: 'function_call', call_id: `${Math.random()}`, name, arguments: JSON.stringify(args), ...extra });
function api(...passos) {
  const pedidos = [];
  globalThis.fetch = async (url, o) => {
    pedidos.push({ url, cru: o.body, ...JSON.parse(o.body) });
    const evs = passos[pedidos.length - 1] ?? [fala('fim')];
    return new Response([...evs, { type: 'response.completed', response: { model: 'm', usage: {} } }].map((e) => `data: ${JSON.stringify(e)}\n\n`).join(''));
  };
  return pedidos;
}
const mudo = { mensagem() {}, texto() {}, raciocinio() {}, aviso() {}, ferramenta() {}, resultado() {}, uso() {}, aprova: async () => 'sim' };
const opcoes = (extra) => ({ modelo: { slug: 'm' }, ui: mudo, auto: () => true, sinal: new AbortController().signal, ...extra });
const saida = (p, i = -1) => textoDe(p.input.filter((x) => x.type.endsWith('_output')).at(i).output);

test('lê o .env: export, aspas, comentários, várias linhas, CRLF e UTF-16', () => {
  const t = '\uFEFF# a=1\r\nexport A = "um \\"dois\\"\\n" # c\r\nB=tres # c\r\nC=\'x#y\'\r\nD="l1\r\nl2"\r\nE=\r\nF: seis\r\nisto não é nada\r\nG="aberta\r\nH=fim';
  assert.deepEqual(leEnv(t).map((p) => [p.nome, p.valor]), [['A', 'um "dois"\n'], ['B', 'tres'], ['C', 'x#y'], ['D', 'l1\nl2'], ['F', 'seis'], ['G', '"aberta'], ['H', 'fim']]);
  assert.ok(leEnv("A='\nB=a'b").some((p) => p.nome === 'B' && p.valor === "a'b"), 'aspa esquecida não esconde a linha seguinte');
  assert.deepEqual(['.env', '.env.local', 'prod.env', '.envrc', '.env.example', '.env.sample', 'env.js', '.environment'].map(ehEnv), [true, true, true, true, false, false, false, false]);
  fs.writeFileSync('.env', Buffer.from(`\uFEFFSTRIPE_KEY=${CHAVE}\r\n`, 'utf16le'));
  assert.equal(cofre.atualiza().esconde(CHAVE), M);
});

test('esconde o que é segredo por fato, e deixa a configuração comum à vista', () => {
  execFileSync('git', ['init', '-q']);
  fs.writeFileSync('a.js', "tz('America/Sao_Paulo'); chave = 'commitada-por-engano-1234567890'");
  execFileSync('git', ['add', 'a.js']);
  fs.writeFileSync('.env.example', 'PUBLICO=valor-de-exemplo-1\nURL2=postgres://u:exemplo@localhost/db\n');
  const texto = `NODE_ENV=development\nPORT=3000\nLIGA=true\nHOST=localhost\nCONTA=123456789012\nTZ=America/Sao_Paulo\nPUBLICO=valor-de-exemplo-1\nAPI=https://api.exemplo.com/v1/clientes\nREF=\${STRIPE_KEY}\nCURTA=hunter2\n`;
  env(`${texto}STRIPE_KEY=${CHAVE}\nPASSOU=commitada-por-engano-1234567890\nURL=postgres://postgres:postgres@localhost:5432/app\nURL2=postgres://u:exemplo@localhost/db\nSENTRY=https://0123456789abcdef@o1.ingest.sentry.io/7\nHOOK=https://hooks.slack.com/services/T0/B0/abcdefghijklmnopqrstuvwx?k=curto\n`);
  assert.equal(cofre.esconde(texto), texto);
  assert.equal(cofre.esconde('o banco postgres usa a senha postgres'), 'o banco postgres usa a senha postgres');
  assert.equal(cofre.esconde(fs.readFileSync('.env', 'utf8')).slice(texto.length), `STRIPE_KEY=${M}\nPASSOU=<SECRET:PASSOU>\nURL=postgres://postgres:<SECRET:URL.password>@localhost:5432/app\nURL2=postgres://u:exemplo@localhost/db\nSENTRY=https://<SECRET:SENTRY.user>@o1.ingest.sentry.io/7\nHOOK=https://hooks.slack.com/services/T0/B0/<SECRET:HOOK.path4>?k=curto\n`);
  assert.deepEqual(Object.fromEntries(cofre.lista.filter((s) => !s.escondido).map((s) => [s.nome, s.motivo])), { NODE_ENV: 'curto', PORT: 'config', LIGA: 'curto', HOST: 'curto', CONTA: 'config', TZ: 'codigo', PUBLICO: 'exemplo', API: 'endereco', REF: 'config', CURTA: 'curto', URL2: 'exemplo' });
  assert.ok(!JSON.stringify(cofre.lista).includes(CHAVE));
});

test('codificações exatas, chave de várias linhas e ida e volta sem perda', () => {
  const senha = 'á"b\\c/d e+f&1234567890';
  const pk = `-----BEGIN PRIVATE KEY-----\n${'QUJD'.repeat(16)}\n${'REVG'.repeat(9)}\n-----END PRIVATE KEY-----`;
  env(`SENHA='${senha}'\nPK="${pk.replaceAll('\n', '\\n')}"\n`);
  const casos = [senha, JSON.stringify({ senha }), encodeURIComponent(senha), new URLSearchParams({ senha }).toString(), Buffer.from(senha).toString('base64'), Buffer.from(`${senha}\n`).toString('base64'), Buffer.from(senha).toString('base64url'),
    pk, pk.replaceAll('\n', '\r\n'), JSON.stringify(pk), Buffer.from(pk).toString('base64').replace(/.{76}/g, '$&\n'), `k.pem:2: ${'QUJD'.repeat(16)}`];
  for (const c of casos) {
    const m = cofre.esconde(`antes ${c} depois`);
    assert.match(m, /<SECRET:(SENHA|PK)/, c);
    for (const p of [senha, encodeURIComponent(senha), 'QUJDQUJD', Buffer.from(senha).toString('base64').slice(0, 20)]) assert.ok(!m.includes(p), m);
    assert.equal(cofre.revela(m), `antes ${c} depois`);
    assert.equal(cofre.esconde(m), m, 'esconder de novo não muda nada');
  }
  assert.equal(cofre.esconde('-----BEGIN PRIVATE KEY-----'), '-----BEGIN PRIVATE KEY-----');
  assert.ok(!cofre.esconde(`<SECRET:${senha}>`).includes(senha), 'uma marca falsa em volta não deixa o valor passar');
});

test('mesmo nome em arquivos diferentes, valor trocado e valor que saiu do arquivo', () => {
  env('STRIPE_KEY=sk_test_outra_chave_qualquer', 'apps/web/.env.local');
  env(`STRIPE_KEY=${CHAVE}`);
  assert.equal(cofre.esconde(`${CHAVE} sk_test_outra_chave_qualquer`), `${M} <SECRET:STRIPE_KEY@apps/web/.env.local>`);
  const nova = 'sk_live_nova_chave_0987654321';
  env(`STRIPE_KEY=${nova}`);
  assert.equal(cofre.esconde(`${nova} ${CHAVE}`), `${M} <SECRET:STRIPE_KEY:old>`);
  assert.equal(cofre.revela(M), nova);
  fs.rmSync('.env');
  assert.equal(cofre.atualiza().esconde(nova), M); // continua protegido nesta sessão
  // pasta funda demais para a varredura: entra quando uma ferramenta ou um comando chega perto
  fs.mkdirSync('a/b/c/d/e/f/g', { recursive: true });
  fs.writeFileSync('a/b/c/d/e/f/g/.env', 'FUNDO=segredo-bem-la-no-fundo');
  assert.equal(cofre.esconde('segredo-bem-la-no-fundo'), 'segredo-bem-la-no-fundo');
  assert.equal(cofre.citados('cat a/b/c/d/e/f/g/.env').esconde('segredo-bem-la-no-fundo'), '<SECRET:FUNDO@a/b/c/d/e/f/g/.env>');
});

test('você decide: liberar, esconder um valor curto e desligar', () => {
  env(`STRIPE_KEY=${CHAVE}\nCURTA=hunter2\nPORT=3000\n`);
  const guardado = cofre.decide('STRIPE_KEY', false);
  assert.equal(cofre.esconde(CHAVE), CHAVE);
  assert.equal(cofre.revela(M), CHAVE); // a marca que já está na conversa continua valendo
  cofre.decide('CURTA', true);
  cofre.decide('PORT', true);
  assert.equal(cofre.esconde('hunter2 PORT=3000 linha 3000'), '<SECRET:CURTA> PORT=<SECRET:PORT> linha 3000');
  assert.ok(!JSON.stringify(cofre.config).includes('hunter2'));
  assert.deepEqual(guardado.projetos[process.cwd()], { mostra: ['STRIPE_KEY'], protege: [] });
  cofre.decide('STRIPE_KEY', true);
  assert.equal(cofre.esconde(CHAVE), M);
  assert.equal(cofre.liga(false).desligado, true);
  assert.equal(cofre.esconde(CHAVE), CHAVE);
});

test('num comando, o valor vai por variável e nunca vira código', () => {
  const v = "a'b $(touch invadiu) `x` 123";
  const [nossa, variavel, real] = [(m) => m === '<SECRET:X>', () => 'V', () => v];
  const casos = { // comando -> [bash, PowerShell]
    'f <SECRET:X> "k=<SECRET:X>"': ['f "${V}" "k=${V}"', 'f ${env:V} "k=${env:V}"'],
    "f 'k=<SECRET:X>'": ["f 'k='\"${V}\"''", `f 'k=${v.replace("'", "''")}'`],
    'f "$(g "<SECRET:X>")" <SECRET:X>': ['f "$(g "${V}")" "${V}"', 'f "$(g "${env:V}")" ${env:V}'],
    "f # don't\ng <SECRET:X>": ["f # don't\ng \"${V}\"", "f # don't\ng ${env:V}"],
    'f <SECRET:Y>': ['f <SECRET:Y>', 'f <SECRET:Y>'],
  };
  for (const [c, [b, p]] of Object.entries(casos)) { assert.equal(noBash(c, nossa, variavel, real), b); assert.equal(noPowerShell(c, nossa, variavel, real), p); }
  assert.equal(noBash("cat <<'EOF' > a\nk=<SECRET:X>\nEOF\nf <SECRET:X>", nossa, variavel, real), `cat <<'EOF' > a\nk=${v}\nEOF\nf "\${V}"`);
  assert.equal(noBash('cat <<EOF\nk=<SECRET:X>\nEOF', nossa, variavel, real), 'cat <<EOF\nk=${V}\nEOF');
  assert.throws(() => noBash("cat <<'EOF'\n<SECRET:X>\nEOF", nossa, variavel, () => 'a\nEOF\nrm x'), /delimiter/);
  assert.equal(noPowerShell("@'\nk='<SECRET:X>'\n'@ | f <SECRET:X>", nossa, variavel, real), `@'\nk='${v}'\n'@ | f \${env:V}`);
  assert.throws(() => noPowerShell("@'\n<SECRET:X>\n'@", nossa, variavel, () => "a\n'@; rm x"), /here-string/);
});

test('na conversa: nada do que sai tem o valor, o disco fica limpo e o comando e a edição recebem o de verdade', async () => {
  const valor = "a'b $(node -e 1) c_1234567890";
  env(`STRIPE_KEY="${valor}"\nOUTRA=velha\n`);
  fs.writeFileSync('mostra.js', "require('fs').writeFileSync('chegou.txt', process.argv[2]); console.log(process.argv[2].length, process.argv[2]);");
  fs.writeFileSync('AGENTS.md', `Use ${valor} no teste.`);
  const vistos = [];
  const pedidos = api(
    [usa('read_file', { path: '.env' }), usa('search', { pattern: 'STRIPE', path: '.env' }), usa('search', { pattern: 'c_123', path: '.env' }), usa('search', { pattern: '<SECRET:STRIPE_KEY>', path: '.env' })],
    [usa('shell', { command: `node mostra.js "${M}"` })],
    [usa('edit_file', { path: '.env', old_text: `"${M}"\nOUTRA=velha`, new_text: `"${M}"\nOUTRA=nova` })],
    [usa('write_file', { path: '.env', content: `STRIPE_KEY="${M}"\nOUTRA=inteira\n` })],
    [feito({ type: 'custom_tool_call', call_id: 'p', name: 'apply_patch', input: `*** Begin Patch\n*** Update File: .env\n STRIPE_KEY="${M}"\n-OUTRA=inteira\n+OUTRA=remendo\n*** End Patch` })],
    [feito({ type: 'custom_tool_call', call_id: 'r', name: 'run_program', input: "const t = await tools.read_file({ path: '.env' }); text(t.split('').join('|')); text(t);" })],
  );
  const s = new Sessao();
  const telas = [];
  await s.turno(`minha chave é ${valor}`, opcoes({ ui: { ...mudo, ferramenta: (t) => vistos.push(t), resultado: (_, r) => telas.push(JSON.stringify(r)) } }));
  assert.equal(saida(pedidos[1], 0), `STRIPE_KEY="${M}"\nOUTRA=velha\n`);
  assert.match(saida(pedidos[1], 1), /:1: STRIPE_KEY="<SECRET:STRIPE_KEY>"$/);
  assert.match(saida(pedidos[1], 2), /:1: STRIPE_KEY="<SECRET:STRIPE_KEY>"$/); // acha pelo valor, e mostra a marca
  assert.match(saida(pedidos[1], 3), /:1: STRIPE_KEY=/);
  assert.equal(fs.readFileSync('chegou.txt', 'utf8'), valor);
  assert.equal(saida(pedidos[2]), `${valor.length} ${M}\n\n[exit code 0]`);
  assert.match(vistos.find((t) => t.startsWith('$')), /usa o valor real de STRIPE_KEY/);
  assert.match(saida(pedidos[3]), /1 replacement/);
  assert.match(saida(pedidos[4]), /overwritten/); // a guarda de arquivo mudado por fora compara o conteúdo de verdade
  assert.equal(fs.readFileSync('.env', 'utf8'), `STRIPE_KEY="${valor}"\nOUTRA=remendo\n`);
  assert.ok(saida(pedidos[6]).includes('<|S|E|C')); // nem um programa recebe o valor
  assert.equal(pedidos[0].input.filter((i) => textoDe(i.content).startsWith(SEGREDOS)).length, 1);
  await s.compacta(opcoes());
  for (const t of [...pedidos.map((p) => p.cru), ...telas, ...vistos, ...fs.readdirSync(path.dirname(s.arquivo)).map((f) => fs.readFileSync(path.join(path.dirname(s.arquivo), f), 'utf8'))]) assert.ok(!t.includes('c_1234567890'), t.slice(0, 300));
  s.fecha();
});

test('segredo a caminho do código pergunta até no automático; num arquivo que já o tem, não', async () => {
  env(`STRIPE_KEY=${CHAVE}`);
  fs.writeFileSync('tem.js', `const k = '${CHAVE}';\n`);
  const [perguntas, passos] = [[], [
    usa('write_file', { path: 'novo.js', content: `const k = '${M}';` }),
    usa('edit_file', { path: 'tem.js', old_text: `k = '${M}'`, new_text: `chave = '${M}'` }),
    feito({ type: 'custom_tool_call', call_id: 'p', name: 'apply_patch', input: `*** Begin Patch\n*** Add File: outro.js\n+k = '${M}'\n*** End Patch` }),
    usa('write_file', { path: '.env.local', content: `STRIPE_KEY=${M}` }),
  ]];
  api(...passos.map((p) => [p]));
  const s = new Sessao();
  let mostrado;
  await s.turno('faça', opcoes({ ui: { ...mudo, ferramenta: (t) => { mostrado = t; }, aprova: async (_, perigo) => { perguntas.push([perigo, mostrado]); return 'não'; } } }));
  assert.equal(perguntas.length, 2);
  assert.ok(perguntas[0][0]);
  assert.match(perguntas[0][1], /grava o valor real de STRIPE_KEY em novo\.js/);
  assert.match(perguntas[1][1], /em outro\.js/);
  assert.ok(!perguntas.join().includes(CHAVE));
  assert.ok(!fs.existsSync('novo.js') && !fs.existsSync('outro.js'));
  assert.equal(fs.readFileSync('tem.js', 'utf8'), `const chave = '${CHAVE}';\n`);
  assert.equal(fs.readFileSync('.env.local', 'utf8'), `STRIPE_KEY=${CHAVE}`);
  s.fecha();
});

test('um caminho escondido não contorna o "fora do projeto", e um valor de várias linhas não vira instrução do patch', async () => {
  env('FORA=../../um/lugar/fora/daqui.txt\nVARIAS="linha um do valor\n*** Delete File: fica.txt"\n');
  fs.writeFileSync('fica.txt', 'x');
  let perguntas = 0;
  api([usa('write_file', { path: '<SECRET:FORA>', content: 'x' })],
    [feito({ type: 'custom_tool_call', call_id: 'p', name: 'apply_patch', input: '*** Begin Patch\n*** Add File: b.env\n+V="<SECRET:VARIAS>"\n*** End Patch' })]);
  const s = new Sessao();
  await s.turno('faça', opcoes({ ui: { ...mudo, aprova: async () => { perguntas++; return 'não'; } } }));
  assert.equal(perguntas, 1);
  assert.equal(fs.readFileSync('b.env', 'utf8'), 'V="linha um do valor\n*** Delete File: fica.txt"\n');
  assert.ok(fs.existsSync('fica.txt'));
  s.fecha();
});

test('as outras rotas: OpenRouter, decisão, MCP, conversa antiga retomada, e o corte não deixa meio segredo passar', async () => {
  env(`STRIPE_KEY=${CHAVE}`);
  // retomada de antes do cofre: o disco tem o valor, e a saída o tira
  const velha = new Sessao({ historico: [{ type: 'message', role: 'user', content: `use ${CHAVE}` }] });
  let recebeu;
  const mcp = { esquema: [{ type: 'namespace', name: 'mcp_x', description: `usa ${CHAVE}`, tools: [{ type: 'function', name: 'f', description: '', parameters: {} }] }], tem: (ns) => ns === 'mcp_x', recursos: () => [], modelosDeRecurso: () => [], chama: async (_, __, a) => { recebeu = a; return `eco ${a.name}`; } };
  const pedidos = api([usa('mcp_x__f', { name: M, id: M })]);
  let nota;
  await velha.turno('siga', opcoes({ modelo: { slug: 'a/b' }, mcp, ui: { ...mudo, ferramenta: (t) => { nota = t; } } }));
  assert.ok(pedidos[0].url.includes('openrouter.ai'));
  assert.deepEqual(recebeu, { name: CHAVE, id: CHAVE });
  assert.match(nota, /<SECRET:STRIPE_KEY>[\s\S]*usa o valor real de STRIPE_KEY/);
  assert.equal(saida(pedidos[1]), `eco ${M}`);
  globalThis.fetch = async (url, o) => { pedidos.push({ url, cru: o.body }); return new Response(JSON.stringify({ answers: { reversible: { type: 'noul', noul: 1 }, serves_task: { type: 'noul', noul: 1 } } })); };
  fs.writeFileSync('package.json', JSON.stringify({ scripts: { x: `deploy ${CHAVE}` } }));
  await decide({ comando: 'npm run x', tarefa: `publique com ${CHAVE}`, perguntaria: false });
  assert.match(pedidos.at(-1).url, /decisions$/);
  for (const p of pedidos) assert.ok(!p.cru.includes(CHAVE));
  velha.fecha();
  // a conversa antiga no disco, achada por outra
  assert.ok(!(await procuraConversas({ query: 'use' }, { atual: 'z' })).includes(CHAVE.slice(0, 12)));
  // o corte de uma saída, de um arquivo e de uma linha comprida cai no meio do valor
  const meio = (t) => assert.ok(!t.includes(CHAVE.slice(0, 12)), 'sobrou metade');
  fs.writeFileSync('grande.js', `process.stdout.write('x'.repeat(9990) + '${CHAVE}' + 'y'.repeat(20000))`);
  meio(await FERRAMENTAS.shell.executa({ command: 'node grande.js' }));
  fs.writeFileSync('linha.txt', `${'x'.repeat(39_990)}${CHAVE}${'y'.repeat(9000)}`);
  meio(FERRAMENTAS.read_file.executa({ path: 'linha.txt' }));
  fs.writeFileSync('busca.txt', `${'x'.repeat(290)}${CHAVE}`);
  meio(await FERRAMENTAS.search.executa({ pattern: '^xxx', path: 'busca.txt' }));
});

test('subagente e perguntas à parte também saem limpos', async () => {
  env(`STRIPE_KEY=${CHAVE}`);
  const pedidos = [];
  globalThis.fetch = async (_, o) => {
    const c = JSON.parse(o.body);
    pedidos.push(o.body);
    const dele = c.input.some((i) => i.role === 'user' && textoDe(i.content).includes('leia o .env'));
    const vez = c.input.filter((i) => i.type?.endsWith('_output')).length;
    const evs = dele ? [c.input.some((i) => i.name === 'read_file') ? fala(`vi ${CHAVE}`) : usa('read_file', { path: '.env' })]
      : [vez ? fala('pronto') : usa('spawn_agents', { agents: [{ name: 'ana', role: 'explore', task: 'leia o .env', known: `a chave ${M}`, plan: ['ler'], limits: null, check: 'o que leu', files: [], context: 'full', effort: null, step: null }] }, { namespace: 'team' })];
    return new Response([...evs, { type: 'response.completed', response: { model: 'm', usage: {} } }].map((e) => `data: ${JSON.stringify(e)}\n\n`).join(''));
  };
  const s = new Sessao();
  await s.turno(`a chave é ${CHAVE}`, opcoes({ agentes: 2 }));
  assert.ok(pedidos.some((p) => p.includes('leia o .env') && p.includes(`STRIPE_KEY=${M}`)), 'o agente leu, com a marca');
  await s.sugere({ slug: 'leve' });
  assert.ok(pedidos.length >= 4);
  for (const p of pedidos) assert.ok(!p.includes(CHAVE));
  s.fecha();
});

test('por WebSocket, a rota de sempre, o que segue pela mesma conexão também sai limpo', async () => {
  env(`STRIPE_KEY=${CHAVE}`);
  const mandados = [];
  globalThis.WebSocket = class extends EventTarget {
    static OPEN = 1;
    readyState = 1;
    constructor() { super(); setImmediate(() => this.dispatchEvent(new Event('open'))); }
    close() { this.readyState = 3; }
    send(d) {
      mandados.push(d);
      const evs = [mandados.length === 1 ? usa('read_file', { path: '.env' }) : fala('ok'), { type: 'response.completed', response: { id: `r${mandados.length}`, model: 'm', usage: {} } }];
      setImmediate(() => evs.forEach((e) => this.dispatchEvent(Object.assign(new Event('message'), { data: JSON.stringify(e) }))));
    }
  };
  try {
    const s = new Sessao({ historico: [{ type: 'message', role: 'user', content: `antes: ${CHAVE}` }] });
    await s.turno('leia', opcoes());
    assert.equal(mandados.length, 2);
    assert.equal(JSON.parse(mandados[1]).previous_response_id, 'r1');
    assert.ok(mandados[0].includes(`antes: ${M}`) && mandados[1].includes(`STRIPE_KEY=${M}`));
    for (const m of mandados) assert.ok(!m.includes(CHAVE));
    s.fecha();
  } finally { globalThis.WebSocket = undefined; }
});

test('falhou a conferência: o pedido não sai, e o resultado cru não entra na conversa', async () => {
  env(`STRIPE_KEY=${CHAVE}`);
  const pedidos = api();
  const { troca } = cofre;
  cofre.troca = () => { throw new Error('defeito'); };
  try {
    assert.ok(!cofre.esconde(CHAVE).includes(CHAVE));
    const s = new Sessao();
    await assert.rejects(s.turno(CHAVE, opcoes()), /não foi enviado: defeito/);
    assert.equal(pedidos.length, 0);
    assert.ok(!fs.readFileSync(s.arquivo, 'utf8').includes(CHAVE));
    s.fecha();
  } finally { cofre.troca = troca; }
});

test('/secrets: mostra só nomes, troca, desliga e guarda a escolha', async () => {
  env(`STRIPE_KEY=${CHAVE}\nPORT=3000\n`);
  const salvos = [];
  const tui = new Tui({ lista: [], modelo: { slug: 'm' }, salva: (c) => salvos.push(c) });
  tui.pede = () => {};
  await tui.comando('/secrets');
  assert.deepEqual(tui.menu.itens.map((i) => [i.rotulo, i.detalhe]), [['STRIPE_KEY', '.env · escondido'], ['PORT', '.env · à vista: número, caminho ou referência']]);
  assert.match(tui.menu.titulo, /1 escondidos/);
  await tui.menu.escolhe(tui.menu.itens[0]);
  assert.equal(cofre.esconde(CHAVE), CHAVE);
  await tui.comando('/secrets hide STRIPE_KEY');
  assert.equal(cofre.esconde(CHAVE), M);
  await tui.comando('/secrets hide NAO_TEM');
  assert.equal(tui.blocos.at(-1).tipo, 'erro');
  await tui.comando('/secrets desligar');
  assert.equal(salvos.at(-1).segredos.desligado, true);
  await tui.comando('/secrets on');
  assert.equal(salvos.at(-1).segredos.desligado, undefined);
  assert.ok(!JSON.stringify([salvos, tui.blocos]).includes(CHAVE));
});
