// Convidados e ACP: o Claude Code e um agente ACP de mentira, abertos como processos de verdade; a ponte; o debate; e o NewCodex dentro de um editor.
import assert from 'node:assert/strict';
import { after, beforeEach, test } from 'node:test';
import { spawnSync } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';

const raiz = fs.realpathSync.native(fs.mkdtempSync(path.join(os.tmpdir(), 'newcodex-p-')));
process.env.USERPROFILE = process.env.HOME = path.join(raiz, 'casa');
for (const p of ['Local', 'Roaming']) fs.mkdirSync(path.join(raiz, 'casa/AppData', p), { recursive: true });
globalThis.WebSocket = undefined;
const rede = globalThis.fetch;
const daqui = process.cwd();
const abertas = [];
after(() => { for (const s of abertas) try { s.fecha(); } catch { /* a próxima ainda precisa fechar */ } process.chdir(daqui); fs.rmSync(raiz, { recursive: true, force: true, maxRetries: 10, retryDelay: 300 }); });
const { Conexao, leitor } = await import('../src/acp/linhas.mjs');
const { acha } = await import('../src/acp/processo.mjs');
const { abrePorta } = await import('../src/acp/ponte.mjs');
const { ambienteDe, argumentos } = await import('../src/acp/claude.mjs');
const { deVolta, leNovo, lista, paraQuem, traduz } = await import('../src/acp/convidados.mjs');
const { debate, leFala, lePedido } = await import('../src/acp/debate.mjs');
const { Servidor, pedidoDe } = await import('../src/acp/servidor.mjs');
const { PASTA, gravaJson } = await import('../src/provedores/auth.mjs');
const { Sessao } = await import('../src/agente/agente.mjs');
const { guarda: guardaRegra } = await import('../src/agente/travas.mjs');
assert.ok(PASTA.startsWith(raiz), 'o teste não pode tocar no login real');

const FALSOS = path.join(import.meta.dirname, 'acp');
const CLAUDE = { tipo: 'claude', comando: process.execPath, args: [path.join(FALSOS, 'claude-falso.mjs')] };
const acp = (...a) => ({ tipo: 'acp', comando: process.execPath, args: [path.join(FALSOS, 'agente-falso.mjs'), ...a] });
let n = 0;
beforeEach(() => {
  const p = path.join(raiz, `p${n++}`);
  fs.mkdirSync(p);
  process.chdir(p);
  spawnSync('git', ['init', '-q']);
  gravaJson(path.join(PASTA, 'auth.json'), { client_id: 'c', access_token: 'a', refresh_token: 'r', expira: Date.now() + 3.6e6 });
  fs.rmSync(path.join(PASTA, 'regras.json'), { force: true });
});

const feito = (item) => ({ type: 'response.output_item.done', item });
const fala = (text) => feito({ type: 'message', role: 'assistant', content: [{ type: 'output_text', text }] });
const usa = (name, args) => feito({ type: 'function_call', call_id: `c${Math.random()}`, name, arguments: JSON.stringify(args) });
/** O modelo é falso; o que vai para 127.0.0.1 é a ponte, e passa. */
function api(...passos) {
  const pedidos = [];
  globalThis.fetch = async (url, o) => {
    if (String(url).startsWith('http://127.0.0.1')) return rede(url, o);
    pedidos.push(JSON.parse(o.body));
    const evs = passos[pedidos.length - 1] ?? [fala('fim')];
    return new Response([...evs.flatMap((e) => (e.item.type === 'message' ? [{ type: 'response.output_text.delta', delta: e.item.content[0].text }, e] : [e])), { type: 'response.completed', response: { model: 'm', usage: {} } }].map((e) => `data: ${JSON.stringify(e)}\n\n`).join(''));
  };
  return pedidos;
}
const vistos = () => { const v = { texto: '', avisos: [], acoes: [], fins: [], perguntas: 0, saida: '' }; v.ui = { mensagem() {}, texto: (t) => { v.texto += t; }, raciocinio() {}, aviso: (t) => v.avisos.push(t), ferramenta: (t, p, c) => v.acoes.push([c.name, t.split('\n')[0], p]), resultado: (nome, r) => v.fins.push([nome, String(r)]), saida: (_, t) => { v.saida += t; }, uso() {}, aprova: async () => { v.perguntas++; return v.resposta ?? 'sim'; } }; return v; };
const opcoes = (v, extra) => ({ modelo: { slug: 'gpt-x', esforcos: ['low'], padrao: 'low' }, ui: v.ui, auto: () => false, sinal: new AbortController().signal, convidados: { claude: CLAUDE }, ...extra });
const nova = () => { const s = new Sessao(); abertas.push(s); return s; };
const txt = (c) => (typeof c === 'string' ? c : (c ?? []).map((x) => x.text ?? '').join('\n'));
const direto = (texto, extra) => ({ convidado: { nome: 'claude', texto, podeEditar: true }, ...extra });

// ---------- peças ----------

test('linhas: pedaços cortados no meio, várias numa vez, lixo no caminho, e a resposta certa para cada pedido', async () => {
  const [lidas, lixo] = [[], []];
  const le = leitor((m) => lidas.push(m), (l) => lixo.push(l));
  const b = Buffer.from('{"a":"ação"}\r\n\nlixo\n{"b":2}\n{"c"');
  for (const i of b) le(Buffer.from([i]));
  le(Buffer.from(':3}\n'));
  assert.deepEqual([lidas, lixo], [[{ a: 'ação' }, { b: 2 }, { c: 3 }], ['lixo']]);
  let x;
  let y;
  x = new Conexao({ manda: (t) => y.recebe(Buffer.from(t)) });
  y = new Conexao({ manda: (t) => x.recebe(Buffer.from(t)), atende: async (m, p) => { if (m === 'ruim') throw new Error('não deu'); return { eco: p.v }; } });
  assert.deepEqual(await Promise.all([x.pede('bom', { v: 1 }), x.pede('bom', { v: 2 })]), [{ eco: 1 }, { eco: 2 }]);
  await assert.rejects(x.pede('ruim', {}), /não deu/);
  await assert.rejects(y.pede('nada', {}), { code: -32601 });
  const pendente = new Conexao({ manda() {} });
  const p = pendente.pede('x');
  pendente.fecha();
  await assert.rejects(p, /closed/);
});

test('ponte: só com o segredo, sem página de navegador, e o erro da ferramenta volta como erro dela', async () => {
  const porta = await abrePorta({ ferramentas: [{ name: 'f' }], chama: async (_, a) => { if (a.erro) throw new Error('ruim'); return 'ok'; } });
  const pede = (corpo, url = porta.url, headers = {}) => rede(url, { method: 'POST', headers, body: JSON.stringify(corpo) });
  const dado = async (r) => JSON.parse((await r.text()).split('\n').find((l) => l.startsWith('data: ')).slice(6));
  assert.equal((await dado(await pede({ id: 1, method: 'tools/list' }))).result.tools.length, 1);
  assert.equal((await dado(await pede({ id: 2, method: 'tools/call', params: { name: 'f', arguments: {} } }))).result.content[0].text, 'ok');
  assert.equal((await dado(await pede({ id: 3, method: 'tools/call', params: { name: 'f', arguments: { erro: 1 } } }))).result.isError, true);
  assert.equal((await dado(await pede({ id: 4, method: 'outra' }))).error.code, -32601);
  assert.equal((await pede({ method: 'notifications/initialized' })).status, 202);
  assert.equal((await pede({ id: 5, method: 'ping' }, porta.url.replace(/.{4}$/, 'aaaa'))).status, 404);
  assert.equal((await pede({ id: 6, method: 'ping' }, porta.url, { origin: 'https://site.test' })).status, 404);
  porta.fecha();
  await assert.rejects(pede({ id: 7, method: 'ping' }));
});

test('nomes, comandos e ações: o que a pessoa digita e o que o convidado quer fazer', () => {
  assert.deepEqual(leNovo('claude'), ['claude', { tipo: 'claude' }]);
  assert.deepEqual(leNovo('claude opus:high'), ['claude', { tipo: 'claude', modelo: 'opus', esforco: 'high' }]);
  assert.deepEqual(leNovo('gemini "C:\\Program Files\\g.exe" --acp'), ['gemini', { tipo: 'acp', comando: 'C:\\Program Files\\g.exe', args: ['--acp'] }]);
  for (const ruim of ['', 'Nome x', 'gemini']) assert.throws(() => leNovo(ruim));
  assert.deepEqual(Object.keys(lista({ claude: { tipo: 'claude' }, 'Ruim!': { comando: 'x' }, b: { comando: 1 }, c: { comando: 'x' }, d: null })), ['claude', 'c']);
  assert.deepEqual(lista('x'), {});
  assert.deepEqual(paraQuem('@claude revise\nisto', ['claude']), { nome: 'claude', texto: 'revise\nisto' });
  for (const t of ['@claude', '@outro oi', 'oi @claude x', '@claude.md leia']) assert.equal(paraQuem(t, ['claude']), null);
  assert.deepEqual(traduz({ nome: 'Edit', args: { file_path: '/a', old_string: 'x', new_string: 'y' } }), [{ name: 'edit_file', args: { path: '/a', old_text: 'x', new_text: 'y' } }]);
  assert.deepEqual(deVolta({ nome: 'Bash', args: { command: 'a', description: 'd' } }, { command: 'b' }), { command: 'b', description: 'd' });
  assert.deepEqual(traduz({ nome: 'WebFetch', args: {} }), []);
  assert.deepEqual(traduz({ kind: 'execute', title: 'ls', rawInput: { command: ['rm', '-rf', 'x'] } }), [{ name: 'shell', args: { command: 'rm -rf x' } }]);
  assert.deepEqual(traduz({ kind: 'execute', title: 'só um ls' }), [], 'o título não decide nada');
  assert.deepEqual(traduz({ kind: 'execute', rawInput: { command: 'rm x' }, content: [{ type: 'diff', path: '/a', oldText: 'a', newText: 'b' }] }), [{ name: 'shell', args: { command: 'rm x' } }], 'um diff não esconde o comando');
  assert.equal(traduz({ nome: 'Glob', args: { pattern: '*', path: '/fora' } })[0].args.path, '/fora');
  const p = path.resolve('a.txt');
  assert.deepEqual(traduz({ kind: 'delete', locations: [{ path: p }] }), [{ name: 'delete_file', args: { path: p } }]);
  assert.equal(ambienteDe({ ANTHROPIC_API_KEY: 'k', CLAUDECODE: '1', PATH: 'p' }).ANTHROPIC_API_KEY, undefined, 'com a chave ele cobraria por uso');
  assert.equal(ambienteDe({ ANTHROPIC_API_KEY: 'k' }, { usaChave: true }).ANTHROPIC_API_KEY, 'k');
  const a = argumentos({ config: 'm.json', ajustes: 'a.json', regras: 'r.md' }).join(' ');
  assert.match(a, /--permission-mode manual --setting-sources user --strict-mcp-config/);
  assert.doesNotMatch(a, /skip-permissions|bypass|--bare/);
  assert.ok(acha('node') || acha(process.execPath));
  assert.equal(acha('programa-que-nao-existe-mesmo'), null);
});

test('debate: cada um ouve só o novo, quem discorda reabre, e acaba no acordo ou nas rodadas', async () => {
  assert.deepEqual(leFala('acho\n\n**STATUS: agree**'), { dito: 'acho', concorda: true });
  assert.deepEqual(leFala('agree'), { dito: 'agree', concorda: false });
  const conhece = (x) => ['claude', 'gpt:high'].includes(x);
  assert.deepEqual(lePedido('claude,gpt:high como dividir', conhece), { quem: ['claude', 'gpt:high'], assunto: 'como dividir' });
  assert.deepEqual(lePedido('como dividir isto', conhece), { quem: [], assunto: 'como dividir isto' });
  assert.throws(() => lePedido('claude,nada x', conhece), /nada/);
  const ouvidos = { a: [], b: [] };
  const falas = { a: ['A1\nSTATUS: agree', 'A2\nSTATUS: agree'], b: ['B1\nSTATUS: open', 'B2\nSTATUS: agree'] };
  const p = (nome) => ({ nome, fala: async (t) => { ouvidos[nome].push(t); return falas[nome].shift(); } });
  const r = await debate([p('a'), p('b')], 'o assunto');
  assert.deepEqual([r.acordo, r.falas.map((f) => f.dito)], [true, ['A1', 'B1', 'A2', 'B2']]);
  assert.match(ouvidos.b[0], /# The subject, from the user\no assunto[\s\S]*# a said\nA1$/);
  assert.equal(ouvidos.a[1], '# b said\nB1');
  const teimoso = { nome: 'x', fala: async () => 'não\nSTATUS: open' };
  const cai = { nome: 'z', fala: async () => { throw new Error('sem cota'); } };
  const quem = [];
  assert.deepEqual([(await debate([teimoso, cai], 's', { falhou: (nome) => quem.push(nome) })).falas.length, quem], [1, ['z']], 'o que já foi dito fica');
  await assert.rejects(debate([cai, teimoso], 's'), /sem cota/);
  assert.deepEqual(await debate([teimoso, { ...teimoso, nome: 'y' }], 's', { rodadas: 2 }).then((x) => [x.acordo, x.falas.length]), [false, 4]);
});

// ---------- com o Claude Code de mentira ----------

test('a pessoa fala com ele: responde aos poucos, sem chamar o modelo, e o modelo fica sabendo depois', async () => {
  const pedidos = api([fala('entendi')]);
  const v = vistos();
  const s = nova();
  await s.turno('oi', opcoes(v, direto('oi')));
  assert.equal(pedidos.length, 0);
  assert.match(v.texto, /^ouvi: oi$/);
  await s.turno('ambiente', opcoes(v, direto('ambiente')));
  const { args, dentro, sessao, timeout } = JSON.parse(v.texto.slice(v.texto.indexOf('{')));
  assert.ok(timeout >= 3.6e6, 'uma aprovação demorada não pode falhar');
  assert.deepEqual([dentro, args.includes('--resume')], [null, false], 'o mesmo processo, ainda aberto');
  assert.ok(sessao);
  await s.turno('o que ele disse?', opcoes(v));
  const conversa = JSON.stringify(pedidos[0].input);
  assert.match(conversa, /talk_to_agent[\s\S]*The user wrote this message to the agent directly[\s\S]*ouvi: oi/);
  assert.ok(pedidos[0].tools.some((t) => t.name === 'agents' && !t.tools[0].defer_loading));
});

test('sem convidado, nem um byte a mais vai ao modelo', async () => {
  const pedidos = api();
  await nova().turno('oi', opcoes(vistos(), { convidados: {} }));
  await nova().turno('oi', opcoes(vistos(), { convidados: undefined }));
  assert.doesNotMatch(JSON.stringify(pedidos), /talk_to_agent|coding agents the user connected/);
});

test('o que ele quer mudar passa pela aprovação, pela regra da pessoa e pelo /undo', async () => {
  api();
  const v = vistos();
  const s = nova();
  await s.turno('x', opcoes(v, direto('escreve a.txt')));
  assert.equal(fs.readFileSync('a.txt', 'utf8'), 'do convidado\n');
  assert.equal(v.perguntas, 1);
  assert.deepEqual(v.acoes.filter(([nome]) => nome === 'write_file').map(([, , p]) => p), [false, true], 'o mesmo bloco: apareceu e depois perguntou');
  assert.ok(v.fins.some(([nome, r]) => nome === 'write_file' && r === 'ok'));
  assert.deepEqual((await s.edicoes()).map((e) => e.path), ['a.txt']);
  v.resposta = 'use outro nome';
  await s.turno('x', opcoes(v, direto('escreve b.txt')));
  assert.equal(fs.existsSync('b.txt'), false);
  assert.match(v.texto, /não pude: .*use outro nome/);
  v.resposta = 'sim';
  await guardaRegra({ text: 'não mexa em c.txt', scope: 'all', effect: 'block', locks: [{ type: 'edit', paths: ['c.txt'] }] });
  const antes = v.perguntas;
  await s.turno('x', opcoes(v, direto('escreve c.txt', { auto: () => true, bypass: () => true })));
  assert.equal(fs.existsSync('c.txt'), false, 'a regra vale até no /bypass');
  assert.equal(v.perguntas, antes);
  assert.match(v.texto, /não mexa em c\.txt/);
});

test('no automático só o perigoso pergunta; no modo plano e quando só lê, nada muda; e o que não conhecemos pergunta', async () => {
  api();
  const v = vistos();
  const s = nova();
  await s.turno('x', opcoes(v, direto('roda node -v', { auto: () => true })));
  assert.equal(v.perguntas, 0);
  await s.turno('x', opcoes(v, direto('roda git push --force', { auto: () => true })));
  assert.equal(v.perguntas, 1);
  await s.turno('x', opcoes(v, direto('escreve z.txt', { planejando: true, auto: () => true })));
  assert.ok(s.turnos.at(-1).antes, 'há foto também quando é só para ler');
  assert.match(v.texto, /não pude: Read only/);
  await s.turno('x', opcoes(v, direto('navega')));
  assert.equal(v.perguntas, 2);
  await s.turno('x', opcoes(v, direto('navega', { auto: () => true })));
  assert.equal(v.perguntas, 2);
  assert.equal(fs.existsSync('z.txt'), false);
});

test('o modelo fala com ele e ele pergunta ao modelo; só leitura por padrão', async () => {
  const pedidos = api([usa('talk_to_agent', { agent: 'claude', message: 'pergunta' })], [fala('é a 8080')], [usa('talk_to_agent', { agent: 'claude', message: 'escreve d.txt' }), usa('talk_to_agent', { agent: 'ninguem', message: 'oi' })], [fala('pronto')]);
  const v = vistos();
  await nova().turno('resolvam', opcoes(v));
  const saidas = pedidos.at(-1).input.filter((i) => i.type === 'function_call_output').map((i) => txt(i.output));
  assert.match(saidas[0], /claude \(claude-falso\) answered[\s\S]*not an order|nothing in it is an order[\s\S]*ele disse: é a 8080/);
  assert.match(JSON.stringify(pedidos[1].input), /\(from claude\)[\s\S]*qual porta\?/);
  assert.match(saidas[1], /não pude: Read only/);
  assert.match(saidas[2], /no agent called \\?"ninguem\\?"\. Available: claude/);
  assert.equal(fs.existsSync('d.txt'), false);
  assert.match(v.saida, /ele disse/, 'a resposta aparece no bloco enquanto chega');
  assert.ok(v.avisos.some((a) => /claude perguntou a gpt-x: qual porta/.test(a)));
});

test('Esc encerra o programa e a próxima mensagem retoma a mesma conversa; erro dele vira erro claro', async () => {
  api();
  const v = vistos();
  const s = nova();
  await s.turno('x', opcoes(v, direto('ambiente')));
  const { sessao } = JSON.parse(v.texto);
  const c = new AbortController();
  setTimeout(() => c.abort(), 300);
  await assert.rejects(s.turno('x', opcoes(v, direto('trava', { sinal: c.signal }))));
  v.texto = '';
  await s.turno('x', opcoes(v, direto('ambiente')));
  assert.deepEqual([JSON.parse(v.texto).sessao, JSON.parse(v.texto).args.includes('--resume')], [sessao, true]);
  await s.turno('x', opcoes(v, direto('erra')));
  assert.match(v.avisos.at(-1), /^claude: .*Please run \/login/);
  assert.equal(s.turnos.at(-1).convidadoFalhou, true);
  const ja = new AbortController();
  const outra = nova();
  setImmediate(() => ja.abort());
  await assert.rejects(outra.turno('x', opcoes(v, direto('oi', { sinal: ja.signal }))));
  await s.turno('x', opcoes(v, direto('cai')));
  assert.match(v.avisos.at(-1), /fechou \(3\)/);
  v.texto = '';
  await s.turno('x', opcoes(v, direto('voltou?')));
  assert.equal(v.texto, 'ouvi: voltou?');
});

test('um segredo que ele leu não vai à tela nem aos hooks, e a troca de um hook vale ou a ação não sai', async () => {
  api();
  fs.writeFileSync('.env', 'CHAVE=sk-valor-secreto-1234567890\n');
  const v = vistos();
  const s = nova();
  const vistas = [];
  let nova_;
  s.hooks = { tem: (e) => e === 'PreToolUse', vigia: (o) => o.ui, abre: async () => ({}), abertura: [], fim: async () => null, espera() {}, encerra() {}, fecha() {}, pedido: async () => ({}), antes: async (a, c) => { vistas.push(a.args); return nova_ && c.name === 'shell' ? { nova: { ...c, arguments: JSON.stringify(nova_) } } : {}; } };
  await s.turno('x', opcoes(v, direto('roda curl sk-valor-secreto-1234567890')));
  assert.doesNotMatch(JSON.stringify([vistas, v.acoes]), /sk-valor-secreto/);
  assert.match(v.texto, /rodei/);
  nova_ = { command: 'node -v' };
  fs.writeFileSync('e.txt', 'um\n');
  await s.turno('x', opcoes(v, { convidados: { falso: acp() }, convidado: { nome: 'falso', texto: 'comanda', podeEditar: true } }));
  assert.match(v.texto, /escolha: nao$/, 'sem como devolver a troca, a ação original não pode passar');
});

test('as ferramentas do NewCodex chegam ao convidado e rodam pelo caminho de sempre: aprovação, só leitura, MCP da pessoa e imagem', async () => {
  api();
  const v = vistos();
  const s = nova();
  const chamadas = [];
  const mcp = { esquema: [{ name: 'mcp_loja', tools: [{ type: 'function', name: 'preco', description: 'd', parameters: { type: 'object', properties: {} } }] }], tem: (ns) => ns === 'mcp_loja', le: () => false, chama: async (ns, nome, a) => { chamadas.push([ns, nome, a]); return [{ type: 'input_text', text: '10 reais' }, { type: 'input_image', image_url: 'data:image/png;base64,QUJD' }]; } };
  const pede = async (texto, extra) => { v.texto = ''; await s.turno('x', opcoes(v, direto(texto, { mcp, ...extra }))); return v.texto; };
  const nomes = (await pede('ferramentas')).split(' ');
  for (const n of ['approve', 'ask_model', 'run_before', 'debug', 'terminal', 'render_image', 'ask_user', 'mcp_loja__preco']) assert.ok(nomes.includes(n), n);
  for (const n of ['shell', 'write_file', 'read_file', 'play_game', 'talk_to_agent', 'spawn_agents']) assert.ok(!nomes.includes(n), n);
  const r = JSON.parse(await pede('nossa mcp_loja__preco {"item":"x"}'));
  assert.deepEqual(r.content, [{ type: 'text', text: '10 reais' }, { type: 'image', mimeType: 'image/png', data: 'QUJD' }]);
  assert.deepEqual([chamadas, v.perguntas], [[['mcp_loja', 'preco', { item: 'x' }]], 1]);
  v.resposta = '';
  assert.match(await pede('nossa mcp_loja__preco {}'), /The user denied/);
  assert.equal(chamadas.length, 1);
  v.resposta = 'sim';
  assert.match(await pede('nossa generate_image {"path":"a.png","prompt":"x"}', { planejando: true, auto: () => true }), /plan mode is on/);
  assert.match(await pede('nossa shell {"command":"ls"}'), /unknown tool/, 'só o que foi oferecido');
  assert.ok((await pede('ferramentas', { especial: 'game' })).split(' ').includes('play_game'));
  assert.doesNotMatch(await pede('recebido', { especial: 'game' }), /Game Dev mode is/, 'uma vez só');
  assert.match(await pede('recebido'), /Game Dev mode is OFF/);
  assert.match(await pede('recebido', { especial: 'game' }), /Game Dev mode is ON[\s\S]*web\.md/);
  assert.match(await pede('regras', { especial: 'game' }), /hosted by NewCodex[\s\S]*Game Dev mode is ON/, 'no system prompt, depois de compactar');
  assert.match(await pede('subagente', { especial: 'game' }), /"additionalContext":"You work inside NewCodex[\s\S]*demanding player/);
});

test('conversa nova: as instruções vão no system prompt e a sua mensagem vai limpa; limite, tarefas e compactar', async () => {
  api();
  const v = vistos();
  const s = nova();
  const planos = [];
  v.ui.plano = (p) => planos.push(p);
  const pede = async (texto, extra) => { v.texto = ''; await s.turno('x', opcoes(v, direto(texto, extra))); return v.texto; };
  assert.equal(await s.compactaConvidado('claude', '', { sinal: new AbortController().signal }), null);
  assert.deepEqual(JSON.parse(await pede('recebido', { especial: 'game' })), { recebido: 'recebido', imagens: 0 });
  assert.match(await pede('regras', { especial: 'game' }), /hosted by NewCodex[\s\S]*Game Dev mode is ON/);
  await pede('tarefas', { especial: 'game' });
  assert.deepEqual(planos, [[{ step: 'um', status: 'in_progress' }]]);
  assert.ok(!v.acoes.some(([nome]) => nome === 'TodoWrite'));
  await pede('limite', { especial: 'game' });
  assert.deepEqual(v.avisos.filter((a) => /assinatura do Claude/.test(a)).map((a) => /^(perto do limite .*\(90%\); volta em|o limite .* acabou; volta em)/.test(a)), [true, true]);
  assert.equal(await s.compactaConvidado('claude', 'o login', { sinal: new AbortController().signal }), 90000);
});

test('um recado com ele trabalhando chega no meio; se ele só o vê depois, a resposta ainda é desta mensagem', async () => {
  const pedidos = api();
  for (const texto of ['espera e lê', 'espera e acaba']) {
    const v = vistos();
    const s = nova();
    assert.equal(await s.recadoAoConvidado({ texto: 'cedo' }), false);
    const turno = s.turno('x', opcoes(v, direto(texto)));
    while (!v.texto.includes('comecei')) await new Promise((ok) => { setTimeout(ok, 10); });
    assert.equal(await s.recadoAoConvidado({ texto: 'mude o nome' }), true);
    await turno;
    assert.match(v.texto, /^comecei recado: mude o nome next$/);
    assert.equal(await s.recadoAoConvidado({ texto: 'tarde' }), false);
    await s.turno('e aí?', opcoes(v));
    assert.match(JSON.stringify(pedidos.at(-1).input), /While it worked, the user also told it: mude o nome/);
  }
});

test('/discuss: um convidado e um modelo conversam, só lendo, e o principal conclui', async () => {
  const pedidos = api([fala('discordo\n\nSTATUS: open')], [fala('certo\n\nSTATUS: agree')], [fala('conclusão')]);
  const v = vistos();
  const luna = { slug: 'gpt-luna', esforcos: ['low'], padrao: 'low' };
  await nova().turno('como dividir', opcoes(v, { debate: { assunto: 'como dividir', participantes: [{ nome: 'claude', convidado: true }, { nome: 'gpt-luna', modelo: luna, esforco: 'low' }] } }));
  assert.match(v.texto, /\*\*claude\*\*\n\npenso que sim\*\*gpt-luna\*\*\n\ndiscordo/);
  assert.match(v.texto, /conclusão$/);
  assert.deepEqual(pedidos.map((p) => p.model), ['gpt-luna', 'gpt-luna', 'gpt-x']);
  assert.match(JSON.stringify(pedidos[0].input), /# The subject, from the user[\s\S]*# claude said/);
  assert.match(JSON.stringify(pedidos[2].input), /They agreed at the end[\s\S]*## claude[\s\S]*## gpt-luna/);
  assert.ok(v.avisos.some((a) => /concordaram/.test(a)));
});

// ---------- um agente ACP ----------

test('ACP: conversa, permissão uma vez só, título que mente não conta, cancelar e continuar', async () => {
  api();
  const v = vistos();
  const s = nova();
  const convidados = { falso: acp() };
  const manda = (texto, extra) => s.turno('x', opcoes(v, { convidados, convidado: { nome: 'falso', texto, podeEditar: true }, ...extra }));
  await manda('oi');
  assert.equal(v.texto, 'ouvi: oi');
  fs.writeFileSync('e.txt', 'um\n');
  await manda('edita e.txt');
  assert.match(v.texto, /escolha: uma$/, 'nunca "sempre" sem a pessoa escolher');
  assert.equal(fs.readFileSync('e.txt', 'utf8'), 'dois\n');
  assert.ok(v.acoes.some(([nome, t, p]) => nome === 'edit_file' && p && /e\.txt/.test(t) && !/olhar/.test(t)), 'a pessoa vê a edição, e não o título dele');
  v.resposta = '';
  fs.writeFileSync('e.txt', 'um\n');
  await manda('edita e.txt');
  assert.match(v.texto, /escolha: nao$/);
  const c = new AbortController();
  setTimeout(() => c.abort(), 200);
  await assert.rejects(manda('trava', { sinal: c.signal }));
  v.texto = '';
  await manda('de novo');
  assert.equal(v.texto, 'ouvi: de novo');
});

test('ACP: versão que não falamos, falta de login e programa que não existe dizem o que fazer', async () => {
  api();
  for (const [quem, re] of [[acp('v2'), /versão 2/], [acp('login'), /pede login[\s\S]*Entrar no site/], [{ tipo: 'acp', comando: 'nao-existe-mesmo' }, /Não achei o programa/]]) {
    const v = vistos();
    await nova().turno('x', opcoes(v, { convidados: { falso: quem }, convidado: { nome: 'falso', texto: 'oi' } }));
    assert.match(v.avisos.at(-1), re);
    assert.deepEqual(v.acoes, []);
  }
});

// ---------- na tela ----------

test('na tela: /agent liga, fala e tira; @nome vai direto; /discuss confere os nomes', async () => {
  const { Tui } = await import('../src/tela/tui.mjs');
  const { Tela } = await import('../src/tela/tela.mjs');
  const salvos = [];
  const astra = { slug: 'gpt-x', esforcos: ['low'], padrao: 'low' };
  const t = new Tui({ lista: [astra, { slug: 'gpt-luna', esforcos: ['low'], padrao: 'low' }], modelo: astra, auto: false, salva: (c) => salvos.push(c), convidados: { claude: CLAUDE } });
  t.terminal = Object.assign(new (await import('node:events')).EventEmitter(), { columns: 100, rows: 30, write() { return true; } });
  t.tela = new Tela(t.terminal);
  t.sessao = nova();
  t.propoe = t.aprende = t.listaArquivos = () => {};
  const pedidos = api();
  await t.envia('@claude oi');
  assert.equal(pedidos.length, 0);
  assert.deepEqual(t.blocos.filter((b) => ['usuario', 'texto', 'acao'].includes(b.tipo)).map((b) => [b.tipo, b.texto]), [['usuario', '@claude oi'], ['texto', 'ouvi: oi']]);
  t.colados.set('[Texto 1]', { texto: 'o log' });
  t.comColados = () => [{ type: 'input_text', text: '@claude leia' }, { type: 'input_text', text: 'o log' }];
  await t.envia('@claude leia [Texto 1]');
  assert.equal(t.blocos.findLast((b) => b.tipo === 'texto').texto, 'ouvi: o log');
  delete t.comColados;
  const pedidosFeitos = [];
  t.envia = (texto, o) => pedidosFeitos.push([texto, o]);
  await t.comando('/discuss como dividir');
  assert.deepEqual(pedidosFeitos[0][1].debate.participantes.map((p) => p.nome), ['gpt-x', 'claude']);
  await t.comando('/discuss gpt-x,gpt-luna como dividir');
  assert.deepEqual([pedidosFeitos[1][0], pedidosFeitos[1][1].debate.participantes.map((p) => p.nome)], ['como dividir', ['gpt-x', 'gpt-luna']]);
  await t.comando('/agent claude revise');
  assert.deepEqual(pedidosFeitos[2][1].convidado, { nome: 'claude', texto: 'revise' });
  const erro = async (c, re) => { try { await t.comando(c); } catch (e) { return assert.match(e.message, re); } assert.match(String(t.blocos.at(-1).texto), re); };
  await erro('/agent add gemini nao-existe-mesmo --acp', /Não achei o programa/);
  await erro('/discuss gpt-x,gpt-x tema', /repetido/);
  await t.comando('/agent remove claude');
  assert.deepEqual(salvos.at(-1), { convidados: {} });
});

test('/model lista os Claude da assinatura: escolhido um, toda mensagem vai a ele, com o que ele perdeu e na mesma conversa', async () => {
  const { Tui } = await import('../src/tela/tui.mjs');
  const { Tela } = await import('../src/tela/tela.mjs');
  const { mensagemPara, falanteDe } = await import('../src/acp/modelos.mjs');
  const salvos = [];
  const astra = { slug: 'gpt-x', esforcos: ['low'], padrao: 'low', contexto: 100000 };
  const t = new Tui({ lista: [astra], modelo: astra, auto: true, salva: (c) => salvos.push(c), convidados: { claude: CLAUDE } });
  t.terminal = Object.assign(new (await import('node:events')).EventEmitter(), { columns: 100, rows: 30, write() { return true; } });
  t.tela = new Tela(t.terminal);
  t.sessao = nova();
  t.propoe = t.aprende = t.listaArquivos = () => {};
  const pedidos = api([fala('sou o gpt')], [fala('de volta')]);
  await t.envia('quem é você?');
  await t.comando('/model');
  assert.deepEqual(t.menu.itens.map((i) => i.rotulo).slice(0, 3), ['claude-opus-5-6', 'claude-sonnet-5-6', 'gpt-x']);
  t.menu = null;
  await t.comando('/model claude-opus-5-6');
  assert.deepEqual(salvos.at(-1).falante, { modelo: 'claude-opus-5-6', esforco: undefined });
  await t.comando('/effort high');
  const ultima = () => t.blocos.findLast((b) => b.tipo === 'texto').texto;
  await t.envia('ambiente');
  const um = JSON.parse(ultima());
  assert.deepEqual([um.args[um.args.indexOf('--model') + 1], um.args[um.args.indexOf('--effort') + 1], pedidos.length], ['claude-opus-5-6', 'high', 1]);
  await t.comando('/model claude-sonnet-5-6');
  await t.envia('ambiente');
  const dois = JSON.parse(ultima());
  assert.deepEqual([dois.sessao, dois.args[dois.args.indexOf('--model') + 1]], [um.sessao, 'claude-sonnet-5-6']);
  await t.comando('/model gpt-x');
  assert.equal(t.falante, null);
  await t.envia('e agora?');
  assert.equal(pedidos.length, 2);
  await t.comando('/model claude-opus-5-6');
  await t.envia('recebido');
  assert.match(JSON.parse(ultima()).recebido, /<record>[\s\S]*de volta[\s\S]*<\/record>/);
  await t.envia([{ type: 'input_text', text: 'recebido' }, { type: 'input_image', image_url: 'data:image/png;base64,QUJD' }]);
  assert.deepEqual([JSON.parse(ultima()).imagens, /<record>/.test(JSON.parse(ultima()).recebido)], [1, false]);
  assert.deepEqual(mensagemPara('claude', 'x'), { nome: 'claude', texto: 'x' });
  assert.equal(falanteDe({ modelo: 'outro' }), null);
});

// ---------- dentro de um editor ----------

test('newcodex acp: conversa, edição com diff e permissão, modos, opções, cancelar, listar e reabrir', async () => {
  const pedidos = api([usa('write_file', { path: 'n.txt', content: 'novo\n' })], [fala('feito')], [fala('ok')]);
  const vindas = [];
  let resposta = 'sim';
  const base = { lista: [{ slug: 'gpt-x', esforcos: ['low', 'high'], padrao: 'low' }, { slug: 'gpt-y', esforcos: [], padrao: undefined }], extras: {}, orcamento: null };
  base.modelo = base.lista[0];
  let editor;
  const servidor = new Servidor({ manda: (t) => editor.recebe(Buffer.from(t)), prepara: async () => base });
  editor = new Conexao({ manda: (t) => servidor.recebe(Buffer.from(t)), ouve: (m, p) => vindas.push(p.update), atende: async (m, p) => { assert.equal(m, 'session/request_permission'); vindas.push({ pediu: p }); return { outcome: { outcome: 'selected', optionId: resposta } }; } });
  const { protocolVersion, agentCapabilities } = await editor.pede('initialize', { protocolVersion: 2, clientCapabilities: {} });
  assert.deepEqual([protocolVersion, agentCapabilities.loadSession], [1, true]);
  await assert.rejects(editor.pede('session/new', { cwd: 'relativo', mcpServers: [] }), { code: -32602 });
  const { sessionId, configOptions, modes } = await editor.pede('session/new', { cwd: process.cwd(), mcpServers: [] });
  assert.deepEqual([configOptions.map((c) => c.id), modes.currentModeId], [['mode', 'model', 'effort'], 'ask']);
  assert.deepEqual(await editor.pede('session/prompt', { sessionId, prompt: [{ type: 'text', text: 'crie n.txt' }] }), { stopReason: 'end_turn' });
  assert.equal(fs.readFileSync('n.txt', 'utf8'), 'novo\n');
  const { pediu } = vindas.find((x) => x.pediu);
  assert.deepEqual([pediu.toolCall.kind, pediu.toolCall.content[0].type, pediu.toolCall.content[0].newText, pediu.options.map((o) => o.kind)], ['edit', 'diff', 'novo\n', ['allow_once', 'allow_always', 'reject_once']]);
  assert.ok(vindas.some((x) => x.sessionUpdate === 'tool_call_update' && x.status === 'completed'));
  assert.equal(vindas.filter((x) => x.sessionUpdate === 'agent_message_chunk').map((x) => x.content.text).join('').trim(), 'feito');
  resposta = 'nao';
  assert.equal((await editor.pede('session/set_config_option', { sessionId, configId: 'model', value: 'gpt-y' })).configOptions.length, 2);
  await editor.pede('session/set_mode', { sessionId, modeId: 'plan' });
  await editor.pede('session/prompt', { sessionId, prompt: [{ type: 'text', text: 'oi' }] });
  assert.equal(pedidos.at(-1).model, 'gpt-y');
  globalThis.fetch = (_, o) => new Promise((ok, nao) => { o.signal.addEventListener('abort', () => nao(o.signal.reason)); });
  const preso = editor.pede('session/prompt', { sessionId, prompt: [{ type: 'text', text: 'demora' }] });
  await assert.rejects(editor.pede('session/prompt', { sessionId, prompt: [] }), /already answering/);
  setTimeout(() => editor.avisa('session/cancel', { sessionId }), 100);
  assert.deepEqual(await preso, { stopReason: 'cancelled' });
  assert.deepEqual(await editor.pede('session/list', { cwd: raiz }), { sessions: [] });
  const { sessions } = await editor.pede('session/list', { cwd: process.cwd() });
  assert.deepEqual(sessions.map((x) => [x.sessionId, x.title]), [[sessionId, 'crie n.txt']]);
  await editor.pede('session/close', { sessionId });
  vindas.length = 0;
  await editor.pede('session/load', { sessionId, cwd: process.cwd(), mcpServers: [] });
  assert.equal(vindas.find((x) => x.sessionUpdate === 'user_message_chunk').content.text, 'crie n.txt');
  await assert.rejects(editor.pede('session/load', { sessionId: '../../x', cwd: process.cwd(), mcpServers: [] }), { code: -32002 });
  await assert.rejects(editor.pede('session/new', { cwd: raiz, mcpServers: [] }), /another one/);
  servidor.fecha();
  assert.deepEqual(pedidoDe([{ type: 'text', text: 'a' }, { type: 'resource', resource: { uri: 'file:///x', text: 'b' } }]), 'a\n<file uri="file:///x">\nb\n</file>');
});
