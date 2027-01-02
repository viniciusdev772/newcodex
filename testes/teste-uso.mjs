// /usage: o que cada programa responde, o que este NewCodex anotou e como isso vira texto. Nada sai para a rede nem abre programa.
import assert from 'node:assert/strict';
import { after, test } from 'node:test';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';

const raiz = fs.realpathSync.native(fs.mkdtempSync(path.join(os.tmpdir(), 'newcodex-uso-')));
process.env.USERPROFILE = process.env.HOME = raiz;
process.env.XDG_DATA_HOME = path.join(raiz, 'dados');
after(() => fs.rmSync(raiz, { recursive: true, force: true, maxRetries: 10, retryDelay: 300 }));
await import('../src/agente/agente.mjs');
const { anota, doClaude, doCodex, enxuga, gastou, mostra, pertoDoLimite, ritmo, usoDeTudo } = await import('../src/provedores/uso.mjs');
const { doOpenCode } = await import('../src/provedores/limites.mjs');

test('Claude: 5 horas, semana e a semana de um modelo; sem plano, nada', () => {
  const r = doClaude({ subscription_type: 'max', rate_limits_available: true, rate_limits: { five_hour: { utilization: 12, utilization_precise: 12.4, resets_at: '2030-01-01T00:00:00Z' }, seven_day: { utilization: 130 }, seven_day_opus: null,
    limits: [{ kind: 'session', percent: 12 }, { kind: 'weekly_scoped', percent: 30, resets_at: '2030-01-02T00:00:00Z', scope: { model: { display_name: 'Opus' } } }] } });
  assert.deepEqual(r.janelas, [{ id: 'five_hour', usado: 12.4, volta: Date.UTC(2030, 0, 1) }, { id: 'seven_day', usado: 100, volta: undefined }, { id: 'semana do Opus', usado: 30, volta: Date.UTC(2030, 0, 2) }]);
  assert.equal(doClaude({ rate_limits_available: false }), null);
  assert.equal(doClaude(undefined), null);
});

test('Codex: cada reserva com as suas janelas, e os créditos', () => {
  const principal = { limitId: 'codex', limitName: null, planType: 'plus', primary: { usedPercent: 20, windowDurationMins: 300, resetsAt: 1893456000 }, secondary: { usedPercent: 40, windowDurationMins: 10080, resetsAt: null }, credits: { hasCredits: true, unlimited: false, balance: '7.5' } };
  const r = doCodex({ rateLimits: principal, rateLimitsByLimitId: { codex: principal, outro: { limitId: 'outro', limitName: 'Astra', primary: { usedPercent: 5, windowDurationMins: 300 }, secondary: null } } });
  assert.deepEqual(r.janelas.map((j) => [j.id, j.usado, j.volta]), [['five_hour', 20, 1893456000000], ['seven_day', 40, undefined], ['Astra · 5 horas', 5, undefined]]);
  assert.deepEqual([r.plano, r.saldos], ['plus', [{ tipo: 'creditos', valor: 7.5, moeda: '' }]]);
  assert.deepEqual(doCodex({ rateLimits: principal }).janelas.length, 2);
  assert.equal(doCodex({}), null);
});

test('o que se gastou: por conta, no prazo, sem o que veio do cache, e o velho sai', () => {
  const agora = Date.now();
  anota('claude-opus-5-6@plan', { input_tokens: 1000, input_tokens_details: { cached_tokens: 900 }, output_tokens: 50 }, agora);
  anota('claude-opus-5-6@plan', { input_tokens: 10, output_tokens: 0 }, agora - 6 * 3.6e6);
  anota('a/b', { input_tokens: 5, output_tokens: 5, cost: 0.25 }, agora);
  anota('a/b', { output_tokens: 9 }, agora - 40 * 24 * 3.6e6);
  const arquivo = path.join(raiz, '.newcodex/uso.jsonl');
  fs.appendFileSync(arquivo, 'linha cortada\n');
  assert.deepEqual(gastou('claude', 5), { pedidos: 1, tokens: 150, dolares: 0 });
  assert.deepEqual(gastou('claude', 24), { pedidos: 2, tokens: 160, dolares: 0 });
  assert.deepEqual(gastou('openrouter', 5), { pedidos: 1, tokens: 10, dolares: 0.25 });
  enxuga(agora);
  assert.equal(fs.readFileSync(arquivo, 'utf8').trim().split('\n').length, 5); // pequeno: não mexe
  enxuga(agora, 0);
  assert.equal(fs.readFileSync(arquivo, 'utf8').trim().split('\n').length, 3);
});

test('em palavras: barra, volta, saldo, e a falha dita', () => {
  const t = mostra({ nome: 'Claude', plano: 'max', janelas: [{ id: 'five_hour', usado: 45, volta: Date.UTC(2030, 0, 1, 12) }, { id: 'month', usado: 20, detalhe: '60 / 300' }], saldos: [{ tipo: 'saldo', valor: 3, moeda: 'USD' }] });
  assert.match(t, /^\*\*Claude\*\* \(max\)\n- `█████░░░░░` 45% · 5 horas, volta em .*\n- `██░░░░░░░░` 20% · mês \(60 \/ 300\)\n- saldo: US\$ 3,00$/);
  assert.equal(mostra({ nome: 'X', erro: 'sem_api' }), '**X**\n- este provedor não informa o uso');
});

test('o aviso de limite das contas do OpenCode: em 80% e em 95%, uma vez por janela', async () => {
  let usado = 50;
  let perguntas = 0;
  const pergunta = async () => { perguntas++; return { janelas: [{ id: 'five_hour', usado, volta: 1_900_000_000_000 }] }; };
  const ve = (min, slug = '@opencode/opencode-go/kimi') => pertoDoLimite(slug, { agora: min * 60_000, pergunta });
  assert.deepEqual(await ve(0), []);
  usado = 83;
  assert.deepEqual(await ve(1), []); // perguntou há um minuto
  assert.match((await ve(6))[0], /^5 horas: você já usou 83% do limite do OpenCode Go, volta em /);
  assert.deepEqual(await ve(12), []);
  usado = 96;
  assert.equal((await ve(18)).length, 1);
  assert.equal(perguntas, 4);
  assert.deepEqual(await ve(30, 'gpt-6.3-astra'), []);
  assert.deepEqual(await pertoDoLimite('@opencode/xai/grok', { pergunta: async () => { throw new Error('sem rede'); } }), []);
});

test('as contas do OpenCode: pergunta só a quem emitiu o login, e a chave nunca volta', async () => {
  fs.mkdirSync(path.join(raiz, 'dados/opencode'), { recursive: true });
  fs.writeFileSync(path.join(raiz, 'dados/opencode/auth.json'), JSON.stringify({ deepseek: { type: 'api', key: 'SEGREDO' }, groq: { type: 'api', key: 'SEGREDO' }, xai: { type: 'oauth', access: 'SEGREDO', expires: 1 } }));
  const { fetch } = globalThis;
  const foi = [];
  const caminho = Object.keys(process.env).find((k) => k.toUpperCase() === 'PATH');
  const antes = process.env[caminho];
  try {
    process.env[caminho] = raiz; // nem o Claude Code nem o Codex desta máquina
    globalThis.fetch = async (u) => { foi.push(u); return Response.json({ balance_infos: [{ currency: 'USD', total_balance: '110.00' }] }); };
    const l = await doOpenCode();
    assert.deepEqual(l.map((x) => [x.id, x.erro ?? x.saldos[0].valor]), [['deepseek', 110], ['groq', 'sem_api'], ['xai', 'expirou']]);
    assert.deepEqual(foi, ['https://api.deepseek.com/user/balance']);
    assert.ok(!JSON.stringify(l).includes('SEGREDO'));
    const t = await usoDeTudo();
    assert.match(t, /\*\*deepseek, no OpenCode\*\*\n- saldo: US\$ 110,00/);
    assert.match(t, /O que este NewCodex usou[\s\S]*- Claude: em 5 horas, 150 tokens em 1 resposta\(s\); em 7 dias, 160 tokens em 2 resposta\(s\)/);
  } finally { globalThis.fetch = fetch; process.env[caminho] = antes; }
});

// Os mesmos casos de CotaTest.kt.
test('o ritmo diz quando acaba ou a quanto chega, e cala quando seria chute', () => {
  const h = 3.6e6; const agora = 1000 * h;
  const r = (id, usado, falta) => ritmo({ id, usado, volta: agora + falta }, agora);
  assert.deepEqual(r('five_hour', 80, 3 * h), { acaba: agora + h / 2 });
  assert.deepEqual([r('five_hour', 20, 3 * h), r('seven_day', 10, 6 * 24 * h)], [{ chega: 50 }, { chega: 70 }]);
  for (const x of [r('five_hour', 5, 5 * h - 60_000), r('five_hour', 0, 2 * h), r('five_hour', 100, 2 * h), r('month', 50, 9 * h), r('five_hour', 50, -1), ritmo({ id: 'five_hour', usado: 50 }, agora)]) assert.equal(x, undefined);
  const volta = Date.now() + 3 * h;
  assert.match(mostra({ nome: 'Claude', janelas: [{ id: 'five_hour', usado: 80, volta }] }), /volta em .+; neste ritmo, acaba em /);
  assert.match(mostra({ nome: 'Claude', janelas: [{ id: 'five_hour', usado: 20, volta }] }), /; neste ritmo, chega a 50%/);
});
