// O que mudou para quem usa o projeto: opções e subcomandos da linha de comando, variáveis de ambiente, rotas, o package.json e as funções que
// outros importam. Só o que está declarado por extenso, em bibliotecas conhecidas pelo import: o que é montado em tempo de execução fica de fora.
import { ehTeste } from '../agente/prova.mjs';
import { ignoradas } from '../ferramentas/ferramentas.mjs';
import { tr } from '../idioma.mjs';
import { familia, le } from './estrutura.mjs';
import { folego } from './indice.mjs';
import { NOME, TEXTO, cod } from './tokens.mjs';

const [PA, CA, DP, IG, PT, ARR, AA] = ['(', '{', ':', '=', '.', '@', '['].map(cod);
const ARQUIVOS = 200;
const TEMPO = 1000; // ms no fim de um pedido; passou disso, fica para o /api
const METODOS = new Set(['get', 'post', 'put', 'patch', 'delete', 'head', 'options', 'all']);

/** Uma chave { nome: { default: x } } de um objeto literal: [[nome, a, b)], com a e b do valor. */
function campos(x, abre) {
  return x.partes(abre + 1, x.par[abre]).flatMap(([a, b]) => (x.eh(a + 1, DP) && (x.tipo[a] === NOME || x.tipo[a] === TEXTO) ? [[x.valor(a) ?? x.tx(a), a + 2, b]] : []));
}
const INCERTO = Symbol('incerto');
const padraoDe = (x, a) => { if (!x.eh(a, CA)) return INCERTO; const d = campos(x, a).find(([n]) => ['default', 'defaultValue'].includes(n)); return d ? x.trecho(d[1], d[2]) : undefined; };
/** "-a, --all <x>" -> "--all": o formato do commander, do click e do argparse. */
const opcaoLonga = (textos) => { const t = textos.flatMap((s) => s.split(/[\s,|/]+/)).filter((s) => s[0] === '-' && s.length > 1); return t.find((s) => s.startsWith('--')) ?? t[0]; };

/** { opcoes, comandos, rotas, env }: nome -> { linha, padrao }. `incerto`: o padrão não está escrito ali, ou o nome aparece duas vezes. */
export function contrato(e) {
  const x = e.leitor;
  const c = { opcoes: new Map(), comandos: new Map(), rotas: new Map(), env: new Map() };
  const poe = (mapa, nome, k, padrao) => { if (nome) mapa.set(nome, mapa.has(nome) ? { linha: mapa.get(nome).linha, incerto: true } : { linha: x.linha(k), ...(padrao === INCERTO ? { incerto: true } : padrao !== undefined && { padrao }) }); };
  const usa = (...nomes) => e.importa.some((i) => { const n = typeof i === 'string' ? i : i.base ?? ''; return nomes.some((m) => n === m || n.startsWith(`${m}/`) || n.startsWith(`${m}.`)); });
  const args = (k) => (x.eh(k, PA) ? x.partes(k + 1, x.par[k]) : []);
  const env = (nome, k) => { if (nome && !c.env.has(nome)) c.env.set(nome, { linha: x.linha(k) }); };
  ({ js, py, go, php: outras, rb: outras, java: outras, cs: outras, rs: outras })[e.l]?.();
  return c;

  function js() {
    const [doNode, commander, yargs] = [usa('util', 'node:util'), usa('commander', 'cac', 'sade'), usa('yargs')];
    const servidor = usa('express', 'fastify', 'hono', 'koa-router', '@koa/router', 'polka', 'restify', 'find-my-way');
    const apps = new Set(); // const app = express(), new Hono(), express.Router()
    const FABRICAS = ['express', 'fastify', 'Fastify', 'Hono', 'Router', 'polka', 'KoaRouter'];
    for (let k = 0; k < x.n; k++) {
      const p = x.nome(k);
      if (!p) continue;
      const ponto = x.eh(k - 1, PT);
      if (p === 'env' && ponto && (x.nome(k - 2) === 'process' || x.nome(k - 2) === 'meta')) {
        if (x.eh(k + 1, PT)) env(x.nome(k + 2), k); else if (x.eh(k + 1, AA) && x.par[k + 1] === k + 3) env(x.valor(k + 2), k);
        else { // const { A } = process.env, ou = import.meta.env
          const igual = x.nome(k - 2) === 'meta' ? k - 5 : k - 3;
          if (x.eh(igual, IG) && x.cod[igual - 1] === cod('}') && x.par[igual - 1] >= 0) for (const [a] of x.partes(x.par[igual - 1] + 1, igual - 1)) env(x.nome(a), a);
        }
        continue;
      }
      if (servidor && x.eh(k + 1, IG) && !ponto) {
        let j = k + 2;
        if (x.nome(j) === 'await' || x.nome(j) === 'new') j++;
        if (x.eh(j + 1, PT) && x.tipo[j + 2] === NOME) j += 2;
        if (FABRICAS.includes(x.nome(j)) && x.eh(j + 1, PA)) apps.add(p);
      }
      if (servidor && ponto && METODOS.has(p) && apps.has(x.nome(k - 2)) && x.eh(k + 1, PA)) {
        const [a, resto] = args(k + 1);
        const rota = a && a[1] - a[0] === 1 ? x.valor(a[0]) : undefined;
        if (rota?.[0] === '/' && resto) poe(c.rotas, `${p === 'all' ? 'ALL' : p.toUpperCase()} ${rota}`, k); // app.get('x') sozinho lê uma configuração
        continue;
      }
      if (doNode && p === 'parseArgs' && x.eh(k + 1, PA) && x.eh(k + 2, CA)) {
        let abre = -1;
        for (const [a, b] of x.partes(k + 3, x.par[k + 2])) {
          if (x.nome(a) !== 'options') continue;
          if (x.eh(a + 1, DP) && x.eh(a + 2, CA)) abre = a + 2;
          else { const nome = b - a === 1 ? 'options' : b - a === 3 ? x.nome(a + 2) : ''; for (let j = 0; nome && j < x.n; j++) if (['const', 'let'].includes(x.nome(j)) && x.nome(j + 1) === nome && x.eh(j + 2, IG) && x.eh(j + 3, CA)) abre = j + 3; }
        }
        if (abre >= 0) for (const [nome, a] of campos(x, abre)) poe(c.opcoes, `--${nome}`, a, padraoDe(x, a));
        continue;
      }
      if (!ponto || !x.eh(k + 1, PA)) continue;
      const partes = args(k + 1);
      const primeiro = partes[0] && partes[0][1] - partes[0][0] === 1 ? x.valor(partes[0][0]) : undefined;
      if (commander && ['option', 'requiredOption'].includes(p) && primeiro !== undefined) {
        const d = partes[partes.length > 3 ? 3 : 2]; // o terceiro pode ser a função que converte
        poe(c.opcoes, opcaoLonga([primeiro]), k, d && (partes.length > 3 || x.tipo[d[0]] !== NOME || ['true', 'false', 'null', 'undefined'].includes(x.tx(d[0]))) && !x.eh(d[0], PA) ? x.eh(d[0], CA) ? padraoDe(x, d[0]) : x.trecho(...d) : undefined);
      } else if (yargs && p === 'option' && primeiro !== undefined) poe(c.opcoes, `--${primeiro}`, k, partes[1] && padraoDe(x, partes[1][0]));
      else if (yargs && ['options', 'option'].includes(p) && partes.length === 1 && x.eh(k + 2, CA)) for (const [nome, a] of campos(x, k + 2)) poe(c.opcoes, `--${nome}`, a, padraoDe(x, a));
      else if ((commander || yargs) && p === 'command' && primeiro) { const nome = primeiro.split(/\s/)[0]; if (/^[\w$]/.test(nome) && nome !== '$0') poe(c.comandos, nome, k); }
    }
  }

  function py() {
    const [argparse, click, web] = [usa('argparse'), usa('click', 'typer'), usa('flask', 'fastapi', 'starlette', 'quart')];
    const doSistema = e.importa.some((i) => i.base === 'os' && i.nomes.includes('environ'));
    const literais = (k) => args(k).filter(([a, b]) => b - a === 1).map(([a]) => x.valor(a)).filter((v) => v !== undefined);
    const nomeado = (k, nome) => { const a = args(k).find(([p]) => x.nome(p) === nome && x.eh(p + 1, IG)); return a && [a[0] + 2, a[1]]; };
    const valorDe = (k, nome) => { const a = nomeado(k, nome); return a ? x.trecho(...a) : undefined; };
    for (let k = 0; k < x.n; k++) {
      const p = x.nome(k);
      const ambiente = (i) => x.nome(i) === 'environ' && (x.nome(i - 2) === 'os' || (!x.eh(i - 1, PT) && doSistema)); // o environ do WSGI é outra coisa
      if (ambiente(k) && x.eh(k + 1, AA) && x.par[k + 1] === k + 3) env(x.valor(k + 2), k);
      if ((p === 'getenv' && x.eh(k + 1, PA)) || (['get', 'setdefault', 'pop'].includes(p) && x.eh(k - 1, PT) && ambiente(k - 2))) env(x.valor(k + 2), k);
      if (argparse && x.eh(k - 1, PT) && p === 'add_argument' && x.eh(k + 1, PA)) { const n = literais(k + 1); poe(c.opcoes, n[0]?.[0] === '-' ? opcaoLonga(n) : n[0] && `<${n[0]}>`, k, valorDe(k + 1, 'default')); }
      if (argparse && x.eh(k - 1, PT) && p === 'add_parser' && x.eh(k + 1, PA)) poe(c.comandos, literais(k + 1)[0], k);
      if (!x.eh(k, ARR) || !x.nova[k]) continue; // @cli.command("nome")
      let j = k + 1;
      while (x.eh(j + 1, PT)) j += 2;
      const feito = x.nome(j);
      if (!x.eh(j + 1, PA)) continue;
      const funcao = () => { let i = x.par[j + 1] + 1; while (i < x.n && x.nome(i) !== 'def') i++; return x.nome(i + 1); };
      if (click && feito === 'option') { const n = literais(j + 1); poe(c.opcoes, opcaoLonga(n), k, valorDe(j + 1, 'default')); }
      if (click && feito === 'argument') poe(c.opcoes, literais(j + 1)[0] && `<${literais(j + 1)[0]}>`, k, valorDe(j + 1, 'default'));
      if (click && j > k + 1 && ['command', 'group'].includes(feito)) poe(c.comandos, literais(j + 1)[0] ?? funcao().replaceAll('_', '-'), k);
      if (web && j > k + 1) {
        const rota = literais(j + 1)[0];
        if (rota?.[0] !== '/') continue;
        if (feito === 'route') { const m = nomeado(j + 1, 'methods'); const metodos = m && [AA, PA].includes(x.cod[m[0]]) ? x.partes(m[0] + 1, x.par[m[0]]).map(([a]) => x.valor(a)) : m ? [] : ['GET']; for (const v of metodos) if (v) poe(c.rotas, `${v.toUpperCase()} ${rota}`, k); }
        else if (METODOS.has(feito) || feito === 'websocket') poe(c.rotas, `${feito.toUpperCase()} ${rota}`, k);
      }
    }
  }

  function go() {
    const [cobra, flag, http] = [usa('github.com/spf13/cobra'), usa('flag', 'github.com/spf13/pflag'), usa('net/http')];
    const tipo = /^(String|Bool|Int|Int32|Int64|Uint|Uint64|Float64|Duration|Count|StringSlice|StringArray|IntSlice|StringToString)(Var)?(P)?$/;
    for (let k = 0; k < x.n; k++) {
      const p = x.nome(k);
      if (!p) continue;
      if (['Getenv', 'LookupEnv'].includes(p) && x.nome(k - 2) === 'os') env(x.valor(k + 2), k);
      if (cobra && p === 'Use' && x.eh(k + 1, DP)) poe(c.comandos, x.valor(k + 2)?.split(' ')[0], k);
      if (http && p === 'HandleFunc' && x.nome(k - 2) === 'http') { const r = x.valor(k + 2); if (r !== undefined) poe(c.rotas, r, k); }
      const m = (cobra || flag) && x.eh(k - 1, PT) && x.eh(k + 1, PA) ? tipo.exec(p) : null;
      if (!m || !(['flag', 'pflag'].includes(x.nome(k - 2)) || (x.cod[k - 2] === cod(')') && ['Flags', 'PersistentFlags'].includes(x.nome(k - 4))))) continue;
      const a = args(k + 1);
      const i = m[2] ? 1 : 0;
      const [nome, d] = [a[i] && x.valor(a[i][0]), m[1] === 'Count' ? undefined : a[i + (m[3] ? 2 : 1)]];
      if (nome) poe(c.opcoes, `--${nome}`, k, d && x.trecho(...d));
    }
  }

  function outras() {
    for (let k = 0; k < x.n; k++) {
      const p = x.nome(k);
      if (e.l === 'rb' && p === 'ENV') { if (x.eh(k + 1, AA) && x.par[k + 1] === k + 3) env(x.valor(k + 2), k); else if (x.nome(k + 2) === 'fetch') env(x.valor(k + 4), k); }
      if ((e.l === 'php' && p === 'getenv') || (e.l === 'java' && p === 'getenv' && x.nome(k - 2) === 'System') || (e.l === 'cs' && p === 'GetEnvironmentVariable') || (e.l === 'rs' && ['var', 'var_os'].includes(p) && x.nome(k - 2) === 'env')) env(x.valor(k + 2), k);
    }
  }
}

// ---------- comparar ----------

/** O que mudou nos parâmetros de uma função, em palavras, ou null. */
export function parametros(a, b) {
  const chave = (p) => p.nome || p.texto;
  [a, b] = [a, b].map((l) => l.filter((p) => !['*', '/'].includes(p.texto))); // do Python: separam, e não são parâmetros
  const [va, vb] = [new Map(a.map((p) => [chave(p), p])), new Map(b.map((p) => [chave(p), p]))];
  const [mais, menos] = [b.filter((p) => !va.has(chave(p))), a.filter((p) => !vb.has(chave(p)))];
  const ditos = [];
  const nomes = (l) => l.map(chave).join(', ');
  if (mais.length && mais.length === menos.length && a.length === b.length && mais.every((p) => a[b.indexOf(p)] === menos[mais.indexOf(p)])) ditos.push(...mais.map((p, i) => tr`${chave(menos[i])} virou ${chave(p)}`));
  else {
    if (mais.length) ditos.push(mais.length === 1 ? tr`novo parâmetro ${nomes(mais)}` : tr`novos parâmetros ${nomes(mais)}`);
    if (menos.length) ditos.push(menos.length === 1 ? tr`sem o parâmetro ${nomes(menos)}` : tr`sem os parâmetros ${nomes(menos)}`);
  }
  const comuns = [...vb].filter(([n]) => va.has(n));
  if (comuns.map(([n]) => n).join() !== [...va.keys()].filter((n) => vb.has(n)).join()) ditos.push(tr`parâmetros em outra ordem`);
  for (const [n, p] of comuns) if (p.padrao !== va.get(n).padrao) ditos.push(padrao(n, va.get(n).padrao, p.padrao));
  return ditos.length ? ditos.join('; ') : null;
}
const curto = (t) => (t.length > 40 ? `${t.slice(0, 39)}…` : t);
const padrao = (n, a, b) => (a === undefined ? tr`${n} agora tem padrão ${curto(b)}` : b === undefined ? tr`${n} perdeu o padrão ${curto(a)}` : tr`padrão de ${n}: ${curto(a)} → ${curto(b)}`);

const VAZIO = () => ({ opcoes: new Map(), comandos: new Map(), rotas: new Map(), env: new Map() });

/** Os arquivos de onde quem está fora importa, com o que cada um exporta: segue os `export … from` a partir da entrada do pacote. */
async function vitrine(pasta, pacote, arvore, textos) {
  const base = pasta ? `${pasta}/` : '';
  const alvos = [];
  const junta = (v) => { if (typeof v === 'string') alvos.push(v); else if (v && typeof v === 'object') Object.values(v).forEach(junta); };
  for (const c of ['main', 'module', 'exports', 'types']) junta(pacote[c]);
  if (pacote.private || !alvos.length) return null; // um programa: ninguém importa as funções dele
  let fila = alvos.map((a) => `${base}${a.replace(/^\.\//, '')}`).filter((p) => arvore.has(p) && familia(p));
  // A entrada é código compilado, que não está no projeto: o índice das fontes, se houver.
  if (!fila.length) fila = ['src/index.ts', 'src/index.tsx', 'src/index.mts', 'src/index.js', 'src/index.mjs', 'index.ts', 'index.js'].map((p) => base + p).filter((p) => arvore.has(p)).slice(0, 1);
  const publicos = new Map(); // arquivo -> os nomes que saem dele, ou true para todos
  const visto = new Set();
  const pendentes = fila.map((p) => [p, true]);
  while (pendentes.length && visto.size < 80) {
    const [p, nomes] = pendentes.shift();
    const ja = publicos.get(p);
    publicos.set(p, nomes === true || ja === true ? true : new Set([...(ja ?? []), ...nomes]));
    if (visto.has(p)) continue;
    visto.add(p);
    const e = le(p, (await textos([[p, arvore.get(p)]]))[0]);
    if (!e) continue;
    for (const [, x] of e.exporta) {
      if (!x.de?.startsWith('.')) continue;
      const alvo = resolveJs(p, x.de, arvore);
      if (alvo) pendentes.push([alvo, x.tudo ? true : new Set([x.local])]);
    }
    for (const [fora, x] of e.exporta) if (!x.de && x.local && !e.funcoes.some((f) => f.nome === x.local)) publicos.set(`${p}\0${x.local}`, fora); // import e depois export: só o nome
  }
  return publicos;
}

const FINAIS = ['', '.ts', '.tsx', '.mts', '.js', '.mjs', '.cjs', '.jsx', '.cts', '.d.ts', '/index.ts', '/index.tsx', '/index.js', '/index.mjs', '/index.jsx', '/index.cjs'];
/** De um import relativo ao arquivo, como o Node e o TypeScript procuram. */
export function resolveJs(de, spec, arvore) {
  const partes = de.split('/').slice(0, -1);
  for (const s of spec.split('?')[0].split('/')) { if (s === '..') { if (!partes.length || partes.at(-1) === '..') partes.push('..'); else partes.pop(); } else if (s !== '.' && s) partes.push(s); }
  const alvo = partes.join('/');
  for (const f of FINAIS) if (arvore.has(alvo + f)) return alvo + f;
  const ts = alvo.replace(/\.([mc]?)jsx?$/, '.$1ts'); // "./a.js" escrito num .ts
  return ts !== alvo && arvore.has(ts) ? ts : arvore.has(`${ts}x`) ? `${ts}x` : null;
}

/**
 * [{ tipo, acao: '+' | '-' | '~', nome, detalhe, path, linha, dentro }]. `dentro`: quem usa o projeto de fora não alcança. null: não coube em `prazo` ms.
 */
export async function mudancas(fotos, antes, depois, { mudou, resumido, prazo = Infinity, sinal } = {}) {
  const segue = folego(performance.now() + prazo, sinal);
  const fora = new Set(ignoradas(fotos.git.cwd));
  const interessa = (p) => !ehTeste(p) && !p.split('/').slice(0, -1).some((d) => fora.has(d) || d === 'vendor');
  mudou = (mudou ?? await fotos.mudancas(antes, depois)).filter((m) => interessa(m.path));
  const pacotes = mudou.filter((m) => m.path.split('/').pop() === 'package.json');
  const codigo = mudou.filter((m) => familia(m.path));
  if (codigo.length > ARQUIVOS || !(codigo.length + pacotes.length)) return [];
  const caminhos = [...codigo, ...pacotes].map((m) => m.path);
  const [va, vb] = await Promise.all([fotos.blobs(antes, caminhos), fotos.blobs(depois, caminhos)]);
  const texto = (m, p) => m.get(p)?.conteudo.toString('utf8');
  const saida = [];
  const lados = [];
  for (const { path: p, tipo } of codigo) {
    if (!await segue()) return null;
    const [a, b] = [va, vb].map((m) => (m.has(p) ? le(p, texto(m, p)) : null));
    if ((tipo !== 'A' && !a) || (tipo !== 'D' && !b)) continue; // um dos lados não dá para ler: comparar inventaria mudança
    lados.push({ p, tipo, a, b, ca: a ? contrato(a) : VAZIO(), cb: b ? contrato(b) : VAZIO() });
  }
  // Opções, comandos, rotas e variáveis: o que saiu de um arquivo e entrou em outro só mudou de lugar.
  for (const [tipo, campo] of [['opcao', 'opcoes'], ['comando', 'comandos'], ['rota', 'rotas'], ['env', 'env']]) {
    const [tinha, tem] = ['ca', 'cb'].map((c) => new Map(lados.flatMap((l) => [...l[c][campo]].map(([n, d]) => [n, { ...d, path: l.p }]))));
    for (const [nome, d] of tem) {
      const era = tinha.get(nome);
      if (!era) saida.push({ tipo, acao: '+', nome, path: d.path, linha: d.linha });
      else if (era.path === d.path && !era.incerto && !d.incerto && era.padrao !== d.padrao) saida.push({ tipo, acao: '~', nome, detalhe: padrao(nome, era.padrao, d.padrao), path: d.path, linha: d.linha });
    }
    for (const [nome, d] of tinha) if (!tem.has(nome)) saida.push({ tipo, acao: '-', nome, path: d.path, linha: d.linha });
  }
  // Uma variável que outro arquivo lê não é nova, nem deixou de ser lida; e uma rota escrita em outro lugar pode continuar lá.
  for (const s of saida.filter((x) => (x.tipo === 'env' && !(resumido && x.acao === '+')) || (x.tipo === 'rota' && x.acao === '-')).slice(0, 20)) { // a linha do fim não fala de variável nova
    if (!await segue()) return null;
    const outros = (await fotos.comPalavra(s.acao === '+' ? antes : depois, s.tipo === 'rota' ? s.nome.slice(s.nome.indexOf('/')) : s.nome)).filter((p) => familia(p) && interessa(p) && (s.tipo === 'env' || p !== s.path));
    if (outros.length) s.some = true;
  }
  for (const { path: p } of pacotes) saida.push(...doPacote(p, texto(va, p), texto(vb, p)));
  const funcoes = await dasFuncoes(fotos, depois, lados, antes, resumido, segue);
  if (!funcoes) return null;
  saida.push(...funcoes);
  return saida.filter((s) => !s.some);
}

function doPacote(p, a, b) {
  let x, y;
  try { [x, y] = [a, b].map((t) => (t ? JSON.parse(t) : {})); } catch { return []; }
  const saida = [];
  const plano = (v, nome) => (v && typeof v === 'object' && !Array.isArray(v) ? v : v === undefined ? {} : { [nome]: v });
  const linha = (nome, t) => { const i = (t ?? '').indexOf(`"${nome}"`); return i < 0 ? 1 : t.slice(0, i).split('\n').length; };
  for (const [campo, tipo] of [['bin', 'comando'], ['exports', 'entrada'], ['scripts', 'script'], ['engines', 'motor']]) {
    const [m, n] = [plano(x[campo], campo === 'bin' ? x.name ?? 'bin' : '.'), plano(y[campo], campo === 'bin' ? y.name ?? 'bin' : '.')];
    for (const k of new Set([...Object.keys(m), ...Object.keys(n)])) {
      const [i, j] = [m[k], n[k]].map((v) => (typeof v === 'string' ? v : v === undefined ? undefined : JSON.stringify(v)));
      if (i === j) continue;
      saida.push({ tipo, acao: i === undefined ? '+' : j === undefined ? '-' : '~', nome: k, detalhe: i !== undefined && j !== undefined ? tr`${k}: ${curto(i)} → ${curto(j)}` : undefined, path: p, linha: linha(k, b ?? a), ...(tipo === 'script' && { dentro: true }) });
    }
  }
  for (const c of ['main', 'module', 'type']) if (x[c] !== y[c] && a && b) saida.push({ tipo: 'entrada', acao: x[c] === undefined ? '+' : y[c] === undefined ? '-' : '~', nome: c, detalhe: tr`${c}: ${curto(String(x[c] ?? '—'))} → ${curto(String(y[c] ?? '—'))}`, path: p, linha: linha(c, b) });
  return saida;
}

/** As funções exportadas que entraram, saíram ou mudaram de parâmetros. */
async function dasFuncoes(fotos, depois, lados, antes, resumido, segue) {
  let achados = [];
  const entrou = new Set(lados.flatMap(({ a, b }) => (b ? [...b.exporta.keys()].filter((n) => !a?.exporta.has(n)) : [])));
  for (const { p, a, b } of lados) {
    const [xa, xb] = [a, b].map((e) => new Map([...(e?.exporta ?? [])].filter(([, x]) => !x.de && !['interface', 'type', 'namespace'].includes(x.tipo))));
    const acha = (e, x) => e?.funcoes.find((f) => f.nome === x.local && !f.dono);
    for (const [nome, x] of xb) {
      const f = acha(b, x);
      const quem = nome === 'default' ? x.local : nome;
      if (!xa.has(nome)) { achados.push({ tipo: 'funcao', acao: '+', nome: f ? `${quem}()` : quem, fora: nome, path: p, linha: f?.linha ?? 1 }); continue; }
      const era = acha(a, xa.get(nome));
      const dito = f && era && parametros(era.params, f.params);
      if (dito) achados.push({ tipo: 'funcao', acao: '~', nome: `${quem}()`, fora: nome, detalhe: `${quem}(): ${dito}`, path: p, linha: f.linha });
    }
    for (const [nome, x] of xa) {
      if (xb.has(nome) || (b?.exporta.has(nome))) continue;
      const f = acha(a, x);
      const quem = nome === 'default' ? x.local : nome;
      achados.push({ tipo: 'funcao', acao: '-', nome: f ? `${quem}()` : quem, fora: nome, path: p, linha: f?.linha ?? 1, ...(entrou.has(nome) && nome !== 'default' && { mudouDeLugar: true }) });
    }
  }
  if (resumido) achados = achados.filter((s) => s.acao !== '+'); // função nova não entra na linha do fim: nem se pergunta quem a alcança
  if (!achados.length) return [];
  // Quem alcança cada uma, pela foto em que ela existe.
  const arvores = new Map();
  const vitrines = new Map();
  const quem = async (s) => {
    const foto = s.acao === '-' ? antes : depois;
    if (!arvores.has(foto)) arvores.set(foto, await fotos.arvore(foto));
    const arvore = arvores.get(foto);
    const l = familia(s.path);
    if (l === 'go') return !s.path.split('/').includes('internal');
    if (l === 'py') { // o que o __init__.py do pacote mostra
      const init = `${s.path.split('/').slice(0, -1).join('/')}/__init__.py`;
      if (s.path === init || !arvore.has(init)) return s.path === init;
      const e = le(init, (await fotos.textos([[init, arvore.get(init)]]))[0]);
      const modulo = s.path.split('/').pop().slice(0, -3);
      return Boolean(e?.importa.some((i) => i.base === `.${modulo}` && (i.nomes.includes(s.fora) || i.nomes[0] === '')));
    }
    if (l !== 'js') return false;
    const partes = s.path.split('/').slice(0, -1);
    while (partes.length && !arvore.has(`${partes.join('/')}/package.json`)) partes.pop();
    const pasta = partes.join('/');
    const chave = `${foto}\0${pasta}`;
    if (!vitrines.has(chave)) {
      const arq = pasta ? `${pasta}/package.json` : 'package.json';
      let v = null;
      try { if (arvore.has(arq)) v = await vitrine(pasta, JSON.parse((await fotos.textos([[arq, arvore.get(arq)]]))[0]), arvore, (i) => fotos.textos(i)); } catch { /* package.json com defeito */ }
      vitrines.set(chave, v);
    }
    const nomes = vitrines.get(chave)?.get(s.path);
    return nomes === true || Boolean(nomes?.has?.(s.fora));
  };
  for (const s of achados) { if (!await segue()) return null; s.dentro = s.mudouDeLugar || !(await quem(s)); delete s.fora; }
  return achados;
}

const TIPOS = () => ({ opcao: tr`opção`, comando: tr`comando`, rota: tr`rota`, env: tr`variável de ambiente`, entrada: tr`entrada do pacote`, script: tr`script`, motor: tr`versão exigida`, funcao: '' });
export const frase = (s) => `${s.acao === '~' ? '' : s.acao === '-' ? '−' : '+'}${s.detalhe ?? [TIPOS()[s.tipo], s.nome].filter(Boolean).join(' ')}`;

/** A linha do fim do pedido: só se algo que existia saiu ou mudou, ou se há uma opção ou um comando novo. */
export async function linha(fotos, antes, depois, mudou) {
  const lista = (await mudancas(fotos, antes, depois, { mudou, resumido: true, prazo: TEMPO }) ?? []).filter((s) => !s.dentro);
  const conta = lista.filter((s) => s.acao !== '+' || ['opcao', 'comando'].includes(s.tipo)).sort((a, b) => (a.acao === '+') - (b.acao === '+'));
  if (!conta.length) return null;
  return `${tr`muda para quem usa: ${conta.slice(0, 3).map(frase).join(' · ')}`}${conta.length > 3 ? tr` (e mais ${conta.length - 3})` : ''} · ${tr`/api mostra tudo`}`;
}
