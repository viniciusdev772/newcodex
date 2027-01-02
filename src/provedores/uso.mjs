// Quanto de cada assinatura já foi (/usage). Quem pergunta é o programa de cada uma, com o login dele: o Claude Code (get_usage) e o Codex
// (app-server). Nenhum dos dois chama o modelo para responder. As contas do OpenCode e a chave do OpenRouter: limites.mjs.
// O que este NewCodex gastou fica anotado aqui, porque nem todo provedor conta.
import fs from 'node:fs';
import path from 'node:path';
import { Conexao, leitor } from '../acp/linhas.mjs';
import { abre, acha } from '../acp/processo.mjs';
import { limpa } from '../ferramentas/ferramentas.mjs';
import { local, mil, tr } from '../idioma.mjs';
import { VERSAO } from '../versao.mjs';
import { PASTA, contaEmUso } from './auth.mjs';
import { doOpenCode, um } from './limites.mjs';
import * as openrouter from './openrouter.mjs';
import { limitesDoGo, modelosDoOpenCode } from './opencode.mjs';
import { daAnthropic, daAssinatura, deLa, doOpenCode as ehDoOpenCode } from './qual.mjs';

const PRAZO = 60_000;
const num = (x) => (typeof x === 'number' && Number.isFinite(x) ? x : undefined);
const janela = (id, usado, volta) => (num(usado) === undefined ? [] : [{ id, usado: Math.min(100, Math.max(0, usado)), volta: volta || undefined }]);

/** A resposta do get_usage. null: esta conta não tem limites de plano. */
export function doClaude(r) {
  const l = r?.rate_limits_available && r.rate_limits;
  if (!l) return null;
  const uma = (x, id) => (x && id ? janela(id, num(x.utilization_precise) ?? x.utilization, Date.parse(x.resets_at)) : []);
  const porModelo = (l.limits ?? []).filter((x) => x.kind === 'weekly_scoped' && x.scope?.model).flatMap((x) => janela(tr`semana do ${limpa(x.scope.model.display_name ?? '')}`, num(x.percent_precise) ?? x.percent, Date.parse(x.resets_at)));
  return { plano: r.subscription_type, janelas: [...uma(l.five_hour, 'five_hour'), ...uma(l.seven_day, 'seven_day'), ...porModelo], saldos: [] };
}

/** A resposta do account/rateLimits/read: uma reserva por limite, e em cada uma até duas janelas. */
export function doCodex(r) {
  const reservas = Object.values(r?.rateLimitsByLimitId ?? {});
  const todas = reservas.length ? reservas : [r?.rateLimits].filter(Boolean);
  const nomeDe = (minutos) => ({ 300: 'five_hour', 1440: 'day', 10080: 'seven_day', 43200: 'month', 43800: 'month' })[minutos];
  const janelas = todas.flatMap((l) => [l.primary, l.secondary].filter(Boolean).flatMap((w) => {
    const id = nomeDe(w.windowDurationMins) ?? tr`${Math.round((w.windowDurationMins ?? 0) / 60)} horas`;
    return janela(l.limitId === 'codex' || !l.limitName ? id : `${limpa(l.limitName)} · ${nomeDaJanela(id)}`, w.usedPercent, w.resetsAt * 1000);
  }));
  const c = r?.rateLimits?.credits;
  const saldo = c?.hasCredits && !c.unlimited && Number(c.balance);
  return janelas.length || saldo ? { plano: r.rateLimits?.planType, janelas, saldos: saldo ? [{ tipo: 'creditos', valor: saldo, moeda: '' }] : [] } : null;
}

async function comPrograma(nome, args, env, faz) {
  const p = abre(nome, args, { env });
  let relogio;
  try {
    return await Promise.race([faz(p), p.saiu.then((m) => { throw new Error(`${nome}: ${m} ${p.erros().slice(-300)}`.trim()); }),
      new Promise((_, nao) => { relogio = setTimeout(() => nao(new Error(tr`${nome} não respondeu em ${PRAZO / 1000}s`)), PRAZO); })]);
  } finally { clearTimeout(relogio); p.fecha(); }
}

const perguntaAoClaude = () => {
  const { CLAUDECODE, ANTHROPIC_API_KEY, ...env } = process.env;
  const args = ['-p', '--input-format', 'stream-json', '--output-format', 'stream-json', '--verbose', '--tools', '', '--setting-sources', 'user', '--strict-mcp-config', '--no-session-persistence'];
  return comPrograma(process.env.NEWCODEX_CLAUDE || 'claude', args, env, (p) => new Promise((ok, nao) => {
    p.filho.stdout.on('data', leitor((m) => {
      if (m.type !== 'control_response' || m.response?.request_id !== 'uso') return;
      if (m.response.subtype === 'success') ok(doClaude(m.response.response)); else nao(new Error(limpa(String(m.response.error ?? '')).slice(0, 300)));
    }));
    p.filho.stdin.write(`${JSON.stringify({ type: 'control_request', request_id: 'uso', request: { subtype: 'get_usage', skip_behaviors: true } })}\n`);
  }));
};

const perguntaAoCodex = () => comPrograma('codex', ['app-server'], process.env, async (p) => {
  const c = new Conexao({ manda: (t) => p.filho.stdin.write(t) });
  p.filho.stdout.on('data', c.recebe);
  await c.pede('initialize', { clientInfo: { name: 'newcodex', title: 'NewCodex', version: VERSAO } });
  c.avisa('initialized');
  return doCodex(await c.pede('account/rateLimits/read'));
});

// ---------- o que este NewCodex gastou ----------

const ARQUIVO = path.join(PASTA, 'uso.jsonl');
const GUARDA = 31 * 24 * 3.6e6;
export const contaDe = (slug) => (ehDoOpenCode(slug) ? slug.split('/').slice(0, 2).join('/') : daAssinatura(slug) ? 'claude' : daAnthropic(slug) ? 'anthropic' : deLa(slug) ? 'openrouter' : `chatgpt:${contaEmUso().id}`);

/** Uma linha por resposta, sempre acrescentada: vários NewCodex abertos escrevem no mesmo arquivo sem se atrapalhar. */
export function anota(slug, uso, agora = Date.now()) {
  const tokens = Math.max(0, (uso.input_tokens ?? 0) - (uso.input_tokens_details?.cached_tokens ?? 0)) + (uso.output_tokens ?? 0); // o que pesa na cota, como no /budget
  try { fs.mkdirSync(PASTA, { recursive: true, mode: 0o700 }); fs.appendFileSync(ARQUIVO, `${JSON.stringify([agora, contaDe(slug), tokens, uso.cost ?? 0])}\n`, { mode: 0o600 }); } catch { /* a conta não pode derrubar o pedido */ }
}

const linhas = () => {
  let t;
  try { t = fs.readFileSync(ARQUIVO, 'utf8'); } catch { return []; }
  return t.split('\n').flatMap((l) => { try { const x = JSON.parse(l); return Array.isArray(x) ? [x] : []; } catch { return []; } });
};

/** { pedidos, tokens, dolares } de uma conta nas últimas horas. */
export function gastou(conta, horas, agora = Date.now(), todas = linhas()) {
  const suas = todas.filter(([t, c]) => c === conta && t > agora - horas * 3.6e6);
  return { pedidos: suas.length, tokens: suas.reduce((s, [, , n]) => s + n, 0), dolares: suas.reduce((s, [, , , d]) => s + d, 0) };
}

/** Joga fora o que passou de um mês, quando o arquivo cresce. ponytail: uma linha escrita neste instante por outro NewCodex se perde. */
export function enxuga(agora = Date.now(), teto = 2e6) {
  try {
    if (fs.statSync(ARQUIVO).size < teto) return;
    const novo = `${ARQUIVO}.${process.pid}`;
    fs.writeFileSync(novo, linhas().filter(([t]) => t > agora - GUARDA).map((x) => `${JSON.stringify(x)}\n`).join(''), { mode: 0o600 });
    fs.renameSync(novo, ARQUIVO);
  } catch { /* fica para a próxima */ }
}

// ---------- em palavras ----------

const nomeDaJanela = (id) => ({ five_hour: tr`5 horas`, seven_day: tr`semana`, month: tr`mês`, day: tr`dia`, sessao: tr`sessão`, review: tr`revisão de código`, month_code: tr`mês, para código`, plano: tr`plano`, extra: tr`extra`, chave: tr`limite da chave` })[id] ?? limpa(id);
const porque = (erro) => ({
  login: tr`o login foi recusado: entre de novo`, expirou: tr`o login venceu; ele se renova no próximo pedido`, sem_api: tr`este provedor não informa o uso`, sem_plano: tr`esta conta não tem um plano com limite`,
  sem_acesso: tr`sem acesso ao uso desta conta`, cheio: tr`pedidos demais agora; tente daqui a pouco`, rede: tr`sem resposta pela rede`, formato: tr`respondeu num formato que eu não conheço`,
})[erro] ?? limpa(String(erro)).slice(0, 300);
const nomeDoSaldo = (tipo) => ({ saldo: tr`saldo`, gasto_dia: tr`gasto hoje`, gasto_semana: tr`gasto na semana`, gasto_mes: tr`gasto no mês`, creditos: tr`créditos`, creditos_usados: tr`créditos usados`, pontos: tr`pontos`, reinicios: tr`reinícios do limite`, plano: tr`saldo do plano` })[tipo] ?? tipo;
const quando = (t) => new Date(t).toLocaleString(local(), { weekday: 'short', day: 'numeric', month: 'short', hour: '2-digit', minute: '2-digit' });
const barra = (p) => '█'.repeat(Math.round(p / 10)).padEnd(10, '░');

const HORA = 3.6e6;
const DURA = { five_hour: 5 * HORA, day: 24 * HORA, seven_day: 7 * 24 * HORA };
/**
 * Aonde se chega gastando no mesmo passo: { acaba } é a hora, { chega } é quanto terá ido quando voltar. undefined: não se sabe quanto dura a janela, ou
 * ela mal começou e qualquer conta seria chute. O mesmo de `Janela.ritmo`, em `Cota.kt`.
 */
export function ritmo({ id, usado, volta }, agora = Date.now()) {
  const dura = DURA[id];
  const foi = agora - (volta - dura);
  if (!dura || !volta || usado <= 0 || usado >= 100 || foi < dura / 10 || volta <= agora) return undefined;
  const acaba = volta - dura + Math.trunc((foi * 100) / usado);
  return acaba < volta ? { acaba } : { chega: (usado * dura) / foi };
}
const noRitmo = (r) => (!r ? '' : r.acaba ? tr`; neste ritmo, acaba em ${quando(r.acaba)}` : tr`; neste ritmo, chega a ${Math.round(r.chega)}%`);

/** O que se sabe de uma conta, em Markdown. */
export function mostra({ nome, plano, janelas = [], saldos = [], erro }) {
  return [`**${nome}**${plano ? ` (${limpa(String(plano))})` : ''}`,
    ...(erro ? [`- ${porque(erro)}`] : []),
    ...janelas.map((j) => `- \`${barra(j.usado)}\` ${Math.round(j.usado)}% · ${nomeDaJanela(j.id)}${j.detalhe ? ` (${limpa(j.detalhe)})` : ''}${j.volta ? tr`, volta em ${quando(j.volta)}` : ''}${noRitmo(ritmo(j))}`),
    ...saldos.map((s) => `- ${nomeDoSaldo(s.tipo)}: ${s.moeda === 'USD' ? openrouter.dolar(s.valor) : `${s.valor.toLocaleString(local())} ${limpa(s.moeda)}`.trim()}`)].join('\n');
}

const PROVEDORES = { openai: 'ChatGPT', 'github-copilot': 'GitHub Copilot', xai: 'SuperGrok', 'opencode-go': 'OpenCode Go', openrouter: 'OpenRouter' };

const avisadas = new Set(); // janela e faixa de que a pessoa já foi avisada
const olhadas = new Map(); // conta -> quando foi perguntada
/**
 * Depois de um pedido num modelo das contas do OpenCode: o que passou de 80% e, de novo, de 95% do limite, uma vez por janela. Pergunta no máximo a cada
 * 5 minutos, e nunca lança. `pergunta(id)` é trocável nos testes.
 */
export async function pertoDoLimite(slug, { agora = Date.now(), pergunta = async (id) => (id === 'opencode-go' ? limitesDoGo() : (await doOpenCode([id]))[0]) } = {}) {
  if (!ehDoOpenCode(slug)) return [];
  const id = slug.split('/')[1];
  if (agora - (olhadas.get(id) ?? -Infinity) < 300_000) return [];
  olhadas.set(id, agora);
  const r = await Promise.resolve(pergunta(id)).catch(() => null);
  return (r?.janelas ?? []).filter((j) => j.usado >= 80).flatMap((j) => {
    const chave = [id, j.id, j.volta, j.usado >= 95].join('\0');
    if (avisadas.has(chave)) return [];
    avisadas.add(chave);
    return [`${tr`${nomeDaJanela(j.id)}: você já usou ${Math.round(j.usado)}% do limite do ${PROVEDORES[id] ?? id}`}${j.volta ? tr`, volta em ${quando(j.volta)}` : ''}.`];
  });
}

/** Pergunta a todas as contas ao mesmo tempo. Uma que falha diz por quê, e as outras aparecem. */
export async function usoDeTudo() {
  enxuga();
  const de = async (nome, pergunta) => { try { const r = await pergunta(); return r ? [{ nome, ...r }] : []; } catch (e) { return [{ nome, erro: e.message }]; } };
  const chave = openrouter.chave();
  const partes = (await Promise.all([
    acha(process.env.NEWCODEX_CLAUDE || 'claude') ? de('Claude', perguntaAoClaude) : [],
    acha('codex') ? de(tr`ChatGPT, na conta do Codex instalado`, perguntaAoCodex) : [],
    chave ? de('OpenRouter', () => um('openrouter', { type: 'api', key: chave })) : [],
    modelosDoOpenCode().length ? de('OpenCode Go', limitesDoGo) : [], // a versão 2 guarda os logins no banco dela: só ela sabe
    doOpenCode().then((l) => l.map((x) => ({ ...x, nome: tr`${PROVEDORES[x.id] ?? x.id}, no OpenCode` }))),
  ])).flat();
  const todas = linhas();
  const gastos = [['ChatGPT', `chatgpt:${contaEmUso().id}`], ['Claude', 'claude'], ['Anthropic', 'anthropic'], ['OpenRouter', 'openrouter'],
    ...[...new Set(todas.map(([, c]) => c).filter((c) => ehDoOpenCode(`${c}/`)))].map((c) => [tr`${PROVEDORES[c.split('/')[1]] ?? c.split('/')[1]}, no OpenCode`, c])].flatMap(([nome, conta]) => {
    const [agora, semana] = [5, 7 * 24].map((h) => gastou(conta, h, Date.now(), todas));
    const diz = (g) => tr`${mil(g.tokens)} tokens em ${g.pedidos} resposta(s)${g.dolares ? `, ${openrouter.dolar(g.dolares)}` : ''}`;
    return semana.pedidos ? [tr`- ${nome}: em 5 horas, ${diz(agora)}; em 7 dias, ${diz(semana)}`] : [];
  });
  return [...partes.map(mostra), ...(gastos.length ? [`${tr`**O que este NewCodex usou** (fora do cache)`}\n${gastos.join('\n')}`] : [])].join('\n\n')
    || tr`Nenhuma conta para perguntar. O uso do plano do ChatGPT também está em https://chatgpt.com/settings/usage.`;
}
