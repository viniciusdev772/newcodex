// Trabalho de horas: cada teste é uma reclamação de r/codex ou r/ClaudeAI. OpenAI falsa, relógio falso, pastas temporárias.
import assert from 'node:assert/strict';
import { after, afterEach, beforeEach, test } from 'node:test';
import { once } from 'node:events';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';

const raiz = fs.realpathSync(fs.mkdtempSync(path.join(os.tmpdir(), 'newcodex-o-')));
process.env.USERPROFILE = process.env.HOME = path.join(raiz, 'casa');
const antes = process.cwd();
after(() => { process.chdir(antes); fs.rmSync(raiz, { recursive: true, force: true, maxRetries: 10, retryDelay: 300 }); });

globalThis.WebSocket = undefined;
const { PASTA, gravaJson } = await import('../src/provedores/auth.mjs');
const { Sessao } = await import('../src/agente/agente.mjs');
const { Registro, textoDe } = await import('../src/agente/compacta.mjs');
const { comPrazo, seguraSono, veredito } = await import('../src/agente/objetivo.mjs');
assert.ok(PASTA.startsWith(raiz), 'o teste não pode tocar no login real');

const relogio = Date.now;
let agora;
let n = 0;
beforeEach(() => {
  agora = null;
  const p = path.join(raiz, `p${n++}`);
  fs.mkdirSync(p);
  process.chdir(p);
  gravaJson(path.join(PASTA, 'auth.json'), { client_id: 'c', access_token: 'a', refresh_token: 'r', expira: relogio() + 9e9 });
});
afterEach(() => { Date.now = relogio; });
/** Daqui em diante o tempo só anda quando o agente espera. */
const congela = () => { agora = relogio(); Date.now = () => agora; return async (ms, _, { signal } = {}) => { signal?.throwIfAborted(); agora += ms; }; };

const feito = (item) => ({ type: 'response.output_item.done', item });
const fala = (text) => feito({ type: 'message', role: 'assistant', content: [{ type: 'output_text', text }] });
const usa = (name, args) => feito({ type: 'function_call', call_id: `${Math.random()}`, name, arguments: JSON.stringify(args) });
const resposta = (evs) => new Response([...evs, { type: 'response.completed', response: { model: 'm', usage: { input_tokens: 10, output_tokens: 1 } } }].map((e) => `data: ${JSON.stringify(e)}\n\n`).join(''));
const diz = (text) => resposta([{ type: 'response.output_text.delta', delta: text }]);
const semRede = () => { throw new TypeError('fetch failed', { cause: { code: 'ENOTFOUND' } }); };
const semCota = (extra) => Response.json({ error: { code: 'subscription_sharing_usage_limit_exceeded', ...extra } }, { status: 429 });
const ehConferencia = (c) => /^You check whether/.test(textoDe(c.input[0].content));
/** `agente(vez, corpo)` responde à conversa; `confere(vez, corpo)`, à conferência; o resumo é automático. */
function api(agente, confere = () => diz('DONE')) {
  const r = { agente: [], confere: [], compactou: 0 };
  globalThis.fetch = async (_, o) => {
    const c = JSON.parse(o.body);
    if (c.input.at(-1).type === 'compaction_trigger') { r.compactou++; return resposta([feito({ type: 'compaction', encrypted_content: 'x' })]); }
    const lista = ehConferencia(c) ? r.confere : r.agente;
    lista.push(c);
    const x = await (ehConferencia(c) ? confere : agente)(lista.length, c);
    return Array.isArray(x) ? resposta(x) : x;
  };
  return r;
}
const avisos = [];
const ui = (extra) => ({ mensagem() {}, texto() {}, raciocinio() {}, aviso: (t) => avisos.push(t), ferramenta() {}, resultado() {}, uso() {}, aprova: async () => 'sim', ...extra });
const opcoes = (extra) => { avisos.length = 0; return { modelo: { slug: 'm', esforcos: ['low', 'medium'] }, ui: ui(), auto: () => true, sinal: new AbortController().signal, ...extra }; };
const objetivo = (texto = 'faça os cinco', ms) => ({ objetivo: { texto, ms } });
const doHarness = (c) => c.input.filter((i) => i.role === 'developer').map((i) => textoDe(i.content));

test('uma noite sem internet não mata a tarefa nem enche a tela de avisos', async () => {
  const dorme = congela();
  const inicio = agora;
  let quedas = 0;
  api(() => (quedas++ < 300 ? semRede() : [fala('pronto')]));
  await new Sessao().turno('oi', opcoes({ dorme }));
  assert.ok(agora - inicio > 4 * 36e5, 'esperou mais de 4 horas');
  assert.ok(avisos.length < 20, `${avisos.length} avisos`);
  api(() => { throw new TypeError('x is not a function'); }); // defeito nosso não é queda de rede
  await assert.rejects(new Sessao().turno('oi', opcoes({ dorme })), /not a function/);
  let erros = 0;
  api(() => { erros++; return Response.json({ error: { code: 'server_error' } }, { status: 500 }); });
  await assert.rejects(new Sessao().turno('oi', opcoes({ dorme })), /server_error/);
  assert.equal(erros, 12); // servidor que responde com erro pode estar cobrando: aí há um teto
});

test('limite de uso: no objetivo espera e retoma sozinho, na hora que o servidor disser; fora dele, avisa e para', async () => {
  let dorme = congela();
  api(() => semCota());
  await assert.rejects(new Sessao().turno('oi', opcoes({ dorme })), /Limite de uso/);
  const inicio = agora;
  api((vez) => (vez === 1 ? semCota({ resets_in_seconds: 9000 }) : [fala('ok')]));
  const s = new Sessao();
  await s.turno('oi', opcoes({ dorme, ...objetivo() }));
  assert.equal(agora - inicio, 9000_000 + 30_000);
  assert.match(avisos.join('\n'), /retomo sozinho às \d\d:\d\d/);
  assert.equal(s.turnos[0].veredito.estado, 'done');
  dorme = congela();
  const r = api((vez) => (vez < 20 ? semCota() : [fala('ok')])); // sem hora: pergunta de 10 em 10 minutos, avisando uma vez
  await new Sessao().turno('oi', opcoes({ dorme, ...objetivo() }));
  assert.equal(r.agente.length, 20);
  assert.equal(avisos.filter((a) => /limite de uso/.test(a)).length, 1);
});

test('para em 2 de 5: a conferência devolve o que falta, até cumprir', async () => {
  const cria = (i) => usa('write_file', { path: `${i}.md`, content: `${i}` });
  const r = api((vez) => [[cria(1), cria(2)], [fala('Fiz 1 e 2. Quer que eu continue?')], [cria(3), cria(4), cria(5)], [fala('Os cinco estão prontos.')]][vez - 1],
    (vez) => diz(vez === 1 ? 'MISSING\n3.md, 4.md e 5.md: não estão entre os arquivos mudados' : 'DONE'));
  const s = new Sessao();
  await s.turno('faça os cinco', opcoes(objetivo()));
  assert.ok(fs.existsSync('5.md'));
  assert.equal(r.confere.length, 2);
  assert.match(textoDe(r.confere[0].input[1].content), /# The goal\nfaça os cinco[\s\S]*1\.md: created[\s\S]*Quer que eu continue/);
  assert.match(textoDe(r.confere[1].input[1].content), /differ on disk from when the goal started\n[^\n]*\nA 1\.md \+1 -0\nA 2\.md[\s\S]*A 5\.md \+1 -0\n\n/); // medido, não alegado
  assert.equal(r.confere[0].reasoning.effort, 'medium');
  assert.match(doHarness(r.agente[2]).at(-1), /independent check[\s\S]*3\.md, 4\.md e 5\.md/);
  assert.match(doHarness(r.agente[0]).join('\n'), /# Goal mode[\s\S]*# Goal\nfaça os cinco/);
  assert.equal(s.registro.objetivo, null);
  assert.ok(!s.historico.some((i) => /You check whether/.test(textoDe(i.content)))); // fica fora da conversa
});

test('conferente que nunca se satisfaz, agente parado e item que depende de você não viram laço', async () => {
  let s = new Sessao();
  let r = api(() => [fala('não consigo')], () => diz('MISSING\ntudo'));
  await s.turno('x', opcoes(objetivo()));
  assert.deepEqual([r.agente.length, s.turnos[0].veredito.estado], [2, 'missing']);
  s = new Sessao();
  r = api((vez) => (vez % 2 ? [usa('write_file', { path: `f${vez}.md`, content: 'x' })] : [fala('pronto')]), () => diz('MISSING\nmais polimento'));
  await s.turno('x', opcoes(objetivo()));
  assert.equal(r.confere.length, 12);
  s = new Sessao();
  api(() => [fala('falta a senha')], () => diz('BLOCKED\nsenha do banco: só o usuário tem'));
  await s.turno('x', opcoes(objetivo()));
  assert.deepEqual(s.turnos[0].veredito, { estado: 'blocked', itens: 'senha do banco: só o usuário tem' });
  assert.deepEqual(['**DONE**', 'done.', 'MISSING: o teste', 'acho que sim', ''].map((t) => veredito(t).estado), ['done', 'done', 'missing', 'missing', 'missing']);
});

test('pergunta às 2h da manhã: ninguém responde, a ação é negada (nunca aprovada) e o trabalho segue', async () => {
  fs.mkdirSync('dados'); fs.writeFileSync('dados/a', 'x');
  const r = api((vez) => [[usa('shell', { command: 'Remove-Item -Recurse -Force dados' })], [usa('write_file', { path: 'ok.md', content: 'x' })], [fala('fim')]][vez - 1]);
  const aprova = (sinal) => new Promise((_, erro) => sinal.addEventListener('abort', () => erro(sinal.reason), { once: true }));
  await new Sessao().turno('x', opcoes({ ...objetivo(), ausente: 40, ui: ui({ aprova }) }));
  assert.ok(fs.existsSync('dados/a') && fs.existsSync('ok.md'));
  assert.match(textoDe(r.agente[1].input.at(-1).output), /denied[\s\S]*they are away[\s\S]*go on with the rest/);
});

test('compactou no meio: volta ao pedido em andamento, não ao último recado, com notas e últimos passos inteiros', async () => {
  const pedido = `Migre os módulos. ${'Regra importante. '.repeat(500)}NUNCA toque em vendor/.`;
  const s = new Sessao();
  s.registro.anota({ type: 'message', role: 'user', content: 'pedido antigo já feito' });
  let recados = [];
  api((vez) => {
    if (vez === 1) recados = ['que horas são aí?', ...Array.from({ length: 30 }, (_, i) => `detalhe ${i} ${'y'.repeat(900)}`)];
    return [[usa('update_plan', { steps: [{ step: 'migrar a', status: 'in_progress' }], note: 'descartei codemod: quebra os decorators' })], [usa('shell', { command: 'echo exato-7731' })]][vez - 1] ?? [fala('ok')];
  });
  await s.turno(pedido, opcoes({ ...objetivo(pedido), recados: () => recados.splice(0) }));
  const f = s.registro.ficha('t.md', s.historico);
  assert.ok(f.includes(pedido), 'o pedido em andamento não encolhe');
  assert.match(f, /Request 2, as adjusted by the 31 sent while you worked on it[\s\S]*go back to request 2\. Earlier requests are finished/);
  assert.match(f, /what you ruled out\n- descartei codemod/);
  assert.match(f, /last steps before this point, verbatim[\s\S]*exato-7731/);
  assert.ok(f.length < 75_000, `${f.length}`);
});

test('não compacta em círculo quando a conversa já volta perto do limite', async () => {
  fs.writeFileSync('g.txt', 'palavra '.repeat(3000));
  const r = api((vez) => (vez <= 60 ? [usa('search', { pattern: `nada${vez}`, path: 'g.txt' }), usa('read_file', { path: 'g.txt', offset: 1, limit: 100 + vez })] : [fala('ok')]));
  await new Sessao().turno(`x ${'instrução '.repeat(1400)}`, opcoes({ modelo: { slug: 'm', contexto: 400_000 }, limite: 12_000 }));
  assert.ok(r.compactou > 2 && r.compactou < 32, `${r.compactou} compactações em 60 passos`);
});

test('interrompido: o objetivo sobrevive a fechar o programa, e outro pedido não o confunde', async () => {
  const controle = new AbortController();
  const s = new Sessao();
  api((vez) => { if (vez === 2) controle.abort(); return [usa('list_dir', {})]; });
  await assert.rejects(s.turno('faça os cinco', opcoes({ ...objetivo(), sinal: controle.signal })));
  let aberta = Sessao.abre(s.id);
  assert.equal(aberta.registro.objetivo, 'faça os cinco');
  const r = api(() => [fala('são 10h')]);
  await aberta.turno('que horas são?', opcoes());
  assert.match(doHarness(r.agente[0]).at(-1), /Goal mode is paused/);
  assert.doesNotMatch(aberta.registro.ficha('t'), /Goal mode is still on/);
  aberta = Sessao.abre(s.id);
  assert.deepEqual([aberta.registro.objetivo, aberta.registro.pausado], [null, 'faça os cinco']);
});

test('prazo: avisa o modelo para arrematar, não confere mais, e corta quem não encerra', async () => {
  const dorme = congela();
  const r = api((vez) => { agora += 40 * 60_000; return vez < 3 ? [usa('list_dir', { path: '.' })] : [fala('parcial')]; });
  const s = new Sessao();
  await s.turno('x', opcoes({ dorme, ...objetivo('x', 60 * 60_000) }));
  assert.match(doHarness(r.agente[2]).at(-1), /time the user gave for this goal is over/);
  assert.deepEqual([r.confere.length, s.turnos[0].veredito.estado], [0, 'prazo']);
  api((vez) => { agora += 60_000; return [usa('read_file', { path: 'x', offset: vez })]; });
  await assert.rejects(new Sessao().turno('x', opcoes({ dorme, ...objetivo('x', 60_000) })), /prazo acabou/);
  assert.deepEqual(['3h migrar', '1h30 x', '90min x', '45min'].map((t) => [comPrazo(t).ms, comPrazo(t).texto]), [[108e5, 'migrar'], [54e5, 'x'], [54e5, 'x'], [27e5, '']]);
  for (const t of ['migrar 3h', '3 horas de vídeo', '90 min de música', '2 h de aula', '10 testes']) assert.deepEqual(comPrazo(t), { texto: t }); // é o pedido, e vai inteiro
});

test('deriva: o pedido e as notas voltam a cada 40 passos; repetição tem uma segunda chance', async () => {
  const r = api((vez) => (vez === 1 ? [usa('update_plan', { steps: [{ step: 'passo aberto', status: 'pending' }], note: 'sem libs novas' })] : vez <= 85 ? [usa('find_files', { glob: `*.${vez}` })] : [fala('ok?')]));
  await new Sessao().turno('só o módulo de login', opcoes());
  const l = doHarness(r.agente.at(-1)).filter((t) => t.startsWith('[harness] Checkpoint'));
  assert.equal(l.length, 2);
  assert.match(l[0], /40 steps[\s\S]*só o módulo de login\nOpen steps: passo aberto\nYour notes:\n- sem libs novas/);
  const q = api((vez) => (vez <= 9 ? [usa('list_dir', {})] : [fala('desisti desse item')]));
  await new Sessao().turno('x', opcoes(objetivo()));
  assert.match(doHarness(q.agente[8]).at(-1), /repeated the same action 8 times/);
  api(() => [usa('list_dir', {})]);
  await assert.rejects(new Sessao().turno('x', opcoes(objetivo())), /repetiu a mesma ação/);
});

test('o Windows aceita o pedido de não dormir, e ele acaba quando o trabalho acaba', { skip: process.platform !== 'win32' }, async () => {
  const libera = seguraSono();
  const [linha] = await once(libera.processo.stdout, 'data');
  assert.match(String(linha), /acordado/);
  assert.equal(libera.processo.exitCode, null);
  libera();
  libera.processo.ref();
  assert.deepEqual(await once(libera.processo, 'exit'), [0, null]);
});

test('registro antigo, de antes deste recurso, continua abrindo', () => {
  const r = new Registro({ pedidos: ['a'], mudados: {}, lidos: [], comandos: [], negados: [], respostas: [], plano: null, vezes: 1, abertas: {} });
  assert.match(r.ficha('t'), /Request 1\. Earlier/);
  assert.doesNotThrow(() => new Registro().ficha('t'));
});
