// Quanto de cada conta ligada no OpenCode já foi. Lê os logins que ele guarda, sem mudar nada, pergunta só a quem emitiu cada um e devolve
// apenas porcentagens, datas e saldos. Nenhuma chave sai daqui. De onde veio cada formato: android/README.md.
// Serve aos dois: a CLI importa (uso.mjs), e o app Android o roda sozinho no Node do Linux dele. Por isso não importa nada de src/.
// Rodado sozinho, os argumentos são os provedores a perguntar; nenhum: todos.
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const PRAZO = 12_000;
const obj = (x) => (x && typeof x === 'object' && !Array.isArray(x) ? x : {});
const lista = (x) => (Array.isArray(x) ? x : []);
const num = (x) => { const n = typeof x === 'string' && x.trim() ? Number(x) : x; return typeof n === 'number' && Number.isFinite(n) ? n : undefined; };
/** Uma data em ISO, segundos ou milissegundos. */
const quando = (x) => { const n = num(x); const t = n === undefined ? (typeof x === 'string' ? Date.parse(x) : NaN) : n > 1e11 ? n : n * 1000; return Number.isFinite(t) && t > 0 ? Math.round(t) : undefined; };
const curto = (n) => (n >= 1e6 ? `${+(n / 1e6).toFixed(1)}M` : n >= 1e4 ? `${Math.round(n / 1e3)}k` : `${+n.toFixed(2)}`);
/** `usado`: de 0 a 100. undefined quando não dá para saber: melhor nada que um número inventado. */
const janela = (id, usado, volta, detalhe) => (num(usado) === undefined ? undefined : { id, usado: Math.min(100, Math.max(0, num(usado))), volta: quando(volta), detalhe });
const de = (id, usado, total, volta) => (num(usado) !== undefined && num(total) > 0 ? janela(id, (num(usado) / num(total)) * 100, volta, `${curto(num(usado))} / ${curto(num(total))}`) : undefined);
const saldo = (tipo, valor, moeda = 'USD') => (num(valor) === undefined ? undefined : { tipo, valor: num(valor), moeda });
const porDuracao = (s) => ({ 18000: 'five_hour', 86400: 'day', 604800: 'seven_day', 2592000: 'month', 2628000: 'month' })[s];

class Falha extends Error { constructor(tipo) { super(tipo); this.tipo = tipo; } }
async function pede(url, chave, mais = {}) {
  let r;
  try { r = await fetch(url, { headers: { authorization: `Bearer ${chave}`, accept: 'application/json', 'user-agent': 'newcodex', ...mais }, redirect: 'error', signal: AbortSignal.timeout(PRAZO) }); } catch { throw new Falha('rede'); }
  let corpo; try { corpo = JSON.parse(await r.text()); } catch { corpo = undefined; }
  if (!r.ok) { const f = new Falha(r.status === 401 ? 'login' : r.status === 403 ? 'sem_acesso' : r.status === 429 ? 'cheio' : `http ${r.status}`); f.corpo = corpo; f.status = r.status; throw f; }
  if (corpo === undefined) throw new Falha('formato');
  return obj(corpo);
}

// ---------- cada um ----------

async function chatGpt(c) {
  if (c.type !== 'oauth') throw new Falha('sem_api'); // uma chave da API não conta o uso dela
  const r = await pede('https://chatgpt.com/backend-api/wham/usage', c.access, c.accountId ? { 'chatgpt-account-id': c.accountId } : {});
  const uma = (w, id) => { w = obj(w); return janela(porDuracao(w.limit_window_seconds) ?? id, w.used_percent, w.reset_at ?? (num(w.reset_after_seconds) === undefined ? undefined : Date.now() + w.reset_after_seconds * 1000)); };
  const l = obj(r.rate_limit); const mais = lista(r.additional_rate_limits).flatMap((x) => { const d = obj(x.rate_limit); const nome = x.limit_name ?? x.label ?? x.metered_feature; return nome ? [['primary_window', '5h'], ['secondary_window', '7d']].map(([k, quanto]) => d[k] && { ...uma(d[k], quanto), id: `${nome} · ${({ five_hour: '5h', seven_day: '7d', month: '30d', day: '24h' })[porDuracao(d[k].limit_window_seconds)] ?? quanto}` }).concat(d.primary_window ? [] : [janela(nome, x.used_percent, x.reset_at)]) : []; });
  const gasto = obj(obj(r.spend_control).individual_limit); const cr = obj(r.credits);
  return { plano: r.plan_type, janelas: [uma(l.primary_window, 'five_hour'), uma(l.secondary_window, 'seven_day'), uma(l.monthly_window, 'month'), num(gasto.remaining_percent) !== undefined && janela('month', 100 - num(gasto.remaining_percent), gasto.reset_at), r.code_review_rate_limit && uma({ ...obj(obj(r.code_review_rate_limit).primary_window), limit_window_seconds: undefined }, 'review'), ...mais],
    saldos: [cr.has_credits && !cr.unlimited && saldo('creditos', cr.balance, ''), saldo('reinicios', obj(r.rate_limit_reset_credits).available_count, '')] };
}

async function openCodeGo(c) {
  let r; try { r = await pede('https://opencode.ai/zen/go/v1/usage', c.key); } catch (e) { if (e.tipo === 'sem_acesso') throw new Falha('sem_plano'); if (e.status !== 404) throw e; r = await pede('https://opencode.ai/inference/go/v1/usage', c.key); }
  const uma = (w, id) => { w = obj(w); return janela(id, w.status === 'rate-limited' ? 100 : w.percent, w.resetsAt); }; const u = obj(r.usage);
  return { janelas: [uma(u.rolling, 'five_hour'), uma(u.weekly, 'seven_day'), uma(u.monthly, 'month')] };
}

async function copilot(c) {
  if (c.enterpriseUrl) throw new Falha('sem_api');
  const r = await pede('https://api.github.com/copilot_internal/user', c.refresh || c.access || c.key); const s = obj(r.quota_snapshots); const volta = r.quota_reset_date_utc ?? r.quota_reset_date;
  const uma = (k, id) => { const x = obj(s[k]); if (x.unlimited || !s[k]) return undefined; const total = num(x.entitlement); const resta = num(x.remaining ?? x.quota_remaining); return num(x.percent_remaining) === undefined || (x.has_quota === false && !total) ? de(id, total - resta, total, volta) : janela(id, 100 - x.percent_remaining, volta, total > 0 && resta !== undefined ? `${curto(total - resta)} / ${curto(total)}` : undefined); };
  const gratis = obj(r.limited_user_quotas); const cheias = obj(r.monthly_quotas);
  return { plano: r.access_type_sku ?? r.copilot_plan, janelas: [uma('premium_interactions', 'month'), uma('chat', 'chat'), uma('completions', 'completions'), ...['chat', 'completions'].map((k) => num(gratis[k]) !== undefined && de(k, cheias[k] - gratis[k], cheias[k], r.limited_user_reset_date ?? volta))], saldos: [saldo('creditos_usados', obj(s.premium_interactions).credits_used, '')] };
}

async function xai(c) {
  if (c.type !== 'oauth') throw new Falha('sem_api');
  const r = obj((await pede('https://cli-chat-proxy.grok.com/v1/billing?format=credits', c.access)).config); const p = obj(r.currentPeriod); const t = String(p.type ?? '').toUpperCase();
  return { janelas: [(p.type || r.creditUsagePercent !== undefined) && janela(t.includes('WEEK') ? 'seven_day' : t.includes('DAY') || t.includes('DAILY') ? 'day' : 'month', r.creditUsagePercent ?? 0, p.end ?? r.billingPeriodEnd)] };
}

const zai = (base) => async (c) => {
  const r = await pede(`${base}/api/monitor/usage/quota/limit`, c.key, { authorization: c.key });
  if (r.success === false || num(r.code) >= 400) throw new Falha(num(r.code) === 401 ? 'login' : 'sem_plano');
  const d = obj(r.data); const l = lista(d.limits ?? r.limits); if (!l.length) throw new Falha('sem_plano');
  return { plano: d.level, janelas: l.map((x) => { const id = x.type === 'TIME_LIMIT' ? 'mcp' : x.unit === 3 ? 'five_hour' : x.unit === 6 ? 'seven_day' : x.unit === 5 ? 'month' : undefined; return id && janela(id, num(x.percentage) ?? (x.currentValue / x.usage) * 100, x.nextResetTime, num(x.usage) > 0 && num(x.currentValue) !== undefined ? `${curto(x.currentValue)} / ${curto(x.usage)}` : undefined); }) };
};

const kimi = (base) => async (c) => {
  const r = await pede(`${base}/coding/v1/usages`, c.key); const d = r.data ? obj(r.data) : r; const achadas = new Map();
  const uma = (id, x) => { const v = x.reset_time ?? x.resetTime ?? x.reset_at ?? x.resetAt; const f = num(x.used_ratio ?? x.usedRatio); const total = num(x.limit); const j = f !== undefined ? janela(id, f * 100, v) : de(id, num(x.used) ?? total - num(x.remaining), total, v); if (j && !achadas.has(id)) achadas.set(id, j); };
  for (const x of lista(d.limits)) { const w = obj(x.window); const n = num(w.duration ?? x.duration); const u = String(w.timeUnit ?? x.timeUnit ?? ''); const id = porDuracao(n * (u.includes('MINUTE') ? 60 : u.includes('HOUR') ? 3600 : u.includes('DAY') ? 86400 : 1)); if (id) uma(id, obj(x.detail ?? x)); }
  for (const [k, x] of Object.entries(obj(d.usages))) uma({ limit_5h: 'five_hour', limit_7d: 'seven_day', limit_month_total: 'month', limit_month_code: 'month_code' }[k] ?? k.replace(/^limit_/, ''), obj(x));
  if (!Array.isArray(d.usages) && num(obj(d.usage).limit)) uma('seven_day', obj(d.usage));
  return { janelas: [...achadas.values()] };
};

const minimax = (base) => async (c) => {
  const r = await pede(`${base}/v1/token_plan/remains`, c.key); const s = obj(r.base_resp).status_code; if (s) throw new Falha(s === 1004 ? 'login' : 'sem_plano');
  const m = lista(r.model_remains).find((x) => num(x.current_interval_remaining_percent) !== undefined || num(x.current_interval_total_count) > 0); if (!m) throw new Falha('sem_plano');
  // `usage_count` tem o nome de uso e o valor do que resta. A porcentagem, quando vem, não deixa dúvida.
  const uma = (id, k, fim, falta) => { const t = num(m[`current_${k}_total_count`]); const resta = num(m[`current_${k}_usage_count`]); const p = num(m[`current_${k}_remaining_percent`]); return janela(id, p !== undefined ? 100 - p : t > 0 && resta !== undefined ? 100 - (resta / t) * 100 : undefined, fim ?? (num(falta) === undefined ? undefined : Date.now() + num(falta))); };
  return { janelas: [uma('five_hour', 'interval', m.end_time, m.remains_time), uma('seven_day', 'weekly', m.weekly_end_time, m.weekly_remains_time)] };
};

const moonshot = (base, moeda) => async (c) => { const d = obj((await pede(`${base}/v1/users/me/balance`, c.key)).data); return { saldos: [saldo('saldo', d.available_balance, moeda)] }; };
const deepseek = async (c) => ({ saldos: lista((await pede('https://api.deepseek.com/user/balance', c.key)).balance_infos).map((x) => saldo('saldo', x.total_balance, x.currency)) });
async function openRouter(c) {
  const k = obj((await pede('https://openrouter.ai/api/v1/key', c.key)).data); const cr = await pede('https://openrouter.ai/api/v1/credits', c.key).then((x) => obj(x.data), () => ({}));
  const id = { daily: 'day', weekly: 'seven_day', monthly: 'month' }[k.limit_reset] ?? 'chave';
  return { janelas: [num(k.limit) > 0 && num(k.limit_remaining) !== undefined && janela(id, 100 - (k.limit_remaining / k.limit) * 100, undefined, `$${(k.limit - k.limit_remaining).toFixed(2)} / $${num(k.limit).toFixed(2)}`)], saldos: [num(cr.total_credits) !== undefined && saldo('saldo', cr.total_credits - (num(cr.total_usage) ?? 0)), saldo('gasto_dia', k.usage_daily), saldo('gasto_semana', k.usage_weekly), saldo('gasto_mes', k.usage_monthly)] };
}
async function ollama(c) {
  const r = await pede('https://ollama.com/api/balance', c.key); const i = obj(r.included); const uma = (w, id) => w && janela(id, num(w.remaining_percent) === undefined ? undefined : 100 - w.remaining_percent, w.resets_at);
  return { janelas: [uma(i.session, 'sessao'), uma(i.weekly, 'seven_day'), num(i.allowance_usd) > 0 && num(i.balance_usd) !== undefined && janela('month', 100 - (i.balance_usd / i.allowance_usd) * 100, obj(i.period).until, `$${Math.max(0, i.allowance_usd - i.balance_usd).toFixed(2)} / $${num(i.allowance_usd).toFixed(2)}`)], saldos: [saldo('saldo', obj(r.purchased).balance_usd)] };
}
const chutes = async (c) => { const r = await pede('https://api.chutes.ai/users/me/quota_usage/me', c.key); const h = new Date(); return { janelas: [de('day', r.used, r.quota, Date.UTC(h.getUTCFullYear(), h.getUTCMonth(), h.getUTCDate() + 1))] }; };
const synthetic = async (c) => { const s = obj((await pede('https://api.synthetic.new/v2/quotas', c.key)).subscription); return { janelas: [de('five_hour', s.requests, s.limit, s.renewsAt)] }; };
async function nanoGpt(c) {
  const r = await pede('https://nano-gpt.com/api/subscription/v1/usage', c.key); const l = obj(r.limits); if (r.active === false) throw new Falha('sem_plano');
  const uma = (w, t, id, v) => { w = obj(w); return num(w.percentUsed) !== undefined ? janela(id, w.percentUsed * 100, w.resetAt ?? v, num(t) > 0 ? `${curto(num(w.used) ?? 0)} / ${curto(num(t))}` : undefined) : de(id, w.used, t ?? num(w.used) + num(w.remaining), w.resetAt ?? v); };
  return { plano: r.state, janelas: [uma(r.daily, l.daily, 'day'), uma(r.monthly, l.monthly, 'month', obj(r.period).currentPeriodEnd)] };
}
const vercel = async (c) => { const r = await pede('https://ai-gateway.vercel.sh/v1/credits', c.key); return { saldos: [saldo('saldo', r.balance), saldo('plano', obj(r.token_pass).remaining)] }; };
const poe = async (c) => ({ saldos: [saldo('pontos', (await pede('https://api.poe.com/usage/current_balance', c.key)).current_point_balance, '')] });
const venice = async (c) => { const d = obj((await pede('https://api.venice.ai/api/v1/api_keys/rate_limits', c.key)).data); return { saldos: Object.entries(obj(d.balances)).map(([k, v]) => saldo('saldo', v, k)) }; };
const novita = async (c) => ({ saldos: [saldo('saldo', num((await pede('https://api.novita.ai/openapi/v1/billing/balance/detail', c.key)).availableBalance) / 10_000)] });
const mimo = async (c) => ({ saldos: lista((await pede('https://api.xiaomimimo.com/v1/platform/balance', c.key)).balance_infos).map((x) => saldo('saldo', x.total_available ?? x.cash_balance, x.currency)) });
const mimoPlano = (onde) => async (c) => { const r = await pede(`https://token-plan-${onde}.xiaomimimo.com/v1/platform/token_plan`, c.key); const q = obj(r.quota); return { plano: r.plan_code, janelas: [de('plano', q.used_credits, q.total_credits)] }; };
const stepfun = (base) => async (c) => { const r = await pede(`${base}/step_plan/v1/usage`, c.key); const q = obj(r.quota); return { plano: obj(r.plan).name, janelas: [...lista(q.windows).map((x) => { const id = { five_hour: 'five_hour', weekly: 'seven_day' }[x.id]; return id && janela(id, x.used_percent, x.resets_at_ms); }), ...lista(q.credit_buckets).map((x) => { const id = { subscription: 'month', topup: 'extra' }[x.type]; return id && janela(id, x.used_percent, x.resets_at_ms ?? x.expires_at_ms); })] }; };
async function commandCode(c) {
  const base = 'https://api.commandcode.ai/alpha'; const org = obj((await pede(`${base}/whoami?limits=1`, c.key)).org).id; const w = obj((await pede(`${base}/billing/credits${org ? `?orgId=${encodeURIComponent(org)}` : ''}`, c.key)).windowLimits);
  return { janelas: [['fiveHour', 'five_hour'], ['weekly', 'seven_day']].map(([k, id]) => de(id, obj(w[k]).used, obj(w[k]).cap, obj(w[k]).resetAt)) };
}

const QUEM = {
  openai: chatGpt, 'opencode-go': openCodeGo, 'github-copilot': copilot, xai, 'zai-coding-plan': zai('https://api.z.ai'), 'zhipuai-coding-plan': zai('https://open.bigmodel.cn'),
  'kimi-code-plan-cn': kimi('https://api.kimi.com'), 'kimi-code-plan-global': kimi('https://api.kimi.ai'), 'minimax-coding-plan': minimax('https://api.minimax.io'), 'minimax-cn-coding-plan': minimax('https://api.minimax.cn'),
  moonshotai: moonshot('https://api.moonshot.ai', 'USD'), 'moonshotai-cn': moonshot('https://api.moonshot.cn', 'CNY'), deepseek, openrouter: openRouter, 'ollama-cloud': ollama, chutes, synthetic, 'nano-gpt': nanoGpt, vercel, poe, venice, 'novita-ai': novita,
  xiaomi: mimo, 'xiaomi-token-plan-cn': mimoPlano('cn'), 'xiaomi-token-plan-ams': mimoPlano('ams'), 'xiaomi-token-plan-sgp': mimoPlano('sgp'), 'stepfun-ai-step-plan': stepfun('https://api.stepfun.ai'), 'stepfun-step-plan': stepfun('https://api.stepfun.com'), commandcode: commandCode,
};

/** O uso de uma conta: { id, plano, janelas, saldos } ou { id, erro }. */
export async function um(id, c) {
  try {
    if (!Object.hasOwn(QUEM, id)) throw new Falha('sem_api');
    // Renovar o login aqui invalidaria o que o OpenCode guarda: quem renova é ele, no próximo pedido.
    if (c.type === 'oauth' && id !== 'github-copilot' && num(c.expires) > 0 && c.expires < Date.now()) throw new Falha('expirou');
    const r = await QUEM[id](c); const janelas = lista(r.janelas).filter((j) => j && j.usado !== undefined); const saldos = lista(r.saldos).filter(Boolean);
    if (!janelas.length && !saldos.length) throw new Falha('formato');
    return { id, plano: typeof r.plano === 'string' ? r.plano.slice(0, 40) : undefined, janelas, saldos };
  } catch (e) { return { id, erro: e instanceof Falha ? e.tipo : 'formato' }; }
}

/** O uso de todas as contas do OpenCode, ou só das pedidas. */
export async function doOpenCode(so = []) {
  const casa = path.join(process.env.XDG_DATA_HOME || path.join(os.homedir(), '.local/share'), 'opencode/auth.json');
  let contas = {}; try { contas = obj(JSON.parse(fs.readFileSync(casa, 'utf8'))); } catch { /* ninguém entrou ainda */ }
  return Promise.all(Object.entries(contas).filter(([id, c]) => (!so.length || so.includes(id)) && ['api', 'oauth'].includes(c?.type)).map(([id, c]) => um(id, c)));
}

if (process.argv[1] && fs.realpathSync(process.argv[1]) === fs.realpathSync(fileURLToPath(import.meta.url))) {
  const provedores = await doOpenCode(process.argv.slice(2));
  process.stdout.write(`LIMITES ${JSON.stringify({ quando: Date.now(), provedores })}\n`);
}
