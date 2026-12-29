// Atualização automática: ao abrir, vê se há versão nova no npm, instala e reabre já nela.
import { spawn } from 'node:child_process';
import fs from 'node:fs';
import path from 'node:path';
import { limpa, mata } from './ferramentas/ferramentas.mjs';
import { lanca } from './mcp/mcp.mjs';
import { PASTA, gravaJson, leJson } from './provedores/auth.mjs';
import { VERSAO } from './versao.mjs';
import { tr } from './idioma.mjs';

const REGISTRO = 'https://registry.npmjs.org/';
const FALHOU = path.join(PASTA, 'atualizacao.json');
const AQUI = path.dirname(import.meta.dirname); // a raiz do pacote, onde está o cli.mjs

/** `a` é mais nova que `b`? Só versões estáveis (1.2.3): prévia e o marcador "0.0.0-stage" do npm nunca são. */
export function maisNova(a, b) {
  const [x, y] = [a, b].map((v) => /^(\d+)\.(\d+)\.(\d+)$/.exec(v)?.slice(1).map(Number));
  if (!x || !y) return false;
  const i = x.findIndex((n, k) => n !== y[k]);
  return i >= 0 && x[i] > y[i];
}

async function ultima() {
  const r = await fetch(`${REGISTRO}newcodex/latest`, { signal: AbortSignal.timeout(1500) });
  return r.ok ? (await r.json()).version : null;
}

/**
 * Roda o npm fora da pasta do projeto e no registro oficial: um .npmrc de projeto baixado não pode trocar a origem.
 * Sem scripts de instalação, que este pacote não usa.
 */
function npm(args) {
  return new Promise((ok, erro) => {
    fs.mkdirSync(PASTA, { recursive: true, mode: 0o700 });
    const p = lanca('npm', [...args, `--registry=${REGISTRO}`], { cwd: PASTA, env: process.env, stdio: ['ignore', 'pipe', 'pipe'], windowsHide: true });
    const saida = ['', ''];
    [p.stdout, p.stderr].forEach((s, i) => s.setEncoding('utf8').on('data', (d) => { saida[i] = (saida[i] + d).slice(-20_000); }));
    const prazo = setTimeout(() => mata(p), 120_000);
    p.on('error', erro).on('close', (codigo) => {
      clearTimeout(prazo);
      if (codigo === 0) ok(saida[0].trim());
      else erro(new Error(saida[1].split('\n').find((l) => /npm error (?!A complete)/.test(l))?.replace(/^.*npm error\s*(code\s*)?/, '').trim() || tr`npm saiu com ${codigo}`));
    });
  });
}

const real = (p) => { try { return fs.realpathSync.native(p); } catch { return null; } };

/** Passa o terminal para a versão recém-instalada e devolve o código de saída dela. */
function reabre(args, de) {
  return new Promise((ok) => {
    process.on('SIGINT', () => {}); // Ctrl+C é da tela que abriu, não desta casca
    spawn(process.execPath, [path.join(AQUI, 'cli.mjs'), ...args], { stdio: 'inherit', env: { ...process.env, NEWCODEX_ATUALIZADO: de } })
      .on('error', () => ok(null)).on('exit', (codigo) => ok(codigo ?? 1));
  });
}

/**
 * Devolve o código de saída se atualizou e reabriu; undefined para seguir com esta versão. Nunca lança: sem internet,
 * sem permissão ou com o npm fora do ar, o programa abre do mesmo jeito.
 */
export async function atualiza(args, { liga = true, avisa = () => {}, aqui = AQUI, versao = VERSAO, busca = ultima, roda = npm, abre = reabre, arquivo = FALHOU } = {}) {
  // Fora de node_modules é o código-fonte (clone ou `npm link`): instalar por cima apagaria a ligação.
  if (!liga || process.env.NEWCODEX_ATUALIZADO || path.basename(path.dirname(real(aqui) ?? aqui)) !== 'node_modules') return;
  let nova;
  try { nova = await busca(); } catch { return; }
  if (!maisNova(nova, versao)) return;
  const comando = 'npm install -g newcodex@latest';
  try {
    const falha = leJson(arquivo);
    if (falha.versao === nova && Date.now() - falha.quando < 864e5) return void avisa(tr`Há a versão ${nova}, mas a instalação automática falhou hoje (${falha.motivo}). Tente à mão: ${comando}`);
    avisa(tr`Atualizando o NewCodex: ${versao} → ${nova}…`, true);
    // Instalação local de um projeto, npx, pnpm ou bun: só avisa, porque o npm global instalaria em outro lugar.
    const global = await roda(['root', '-g']);
    if (real(path.join(global, 'newcodex')) !== real(aqui)) return void avisa(tr`Há a versão ${nova}. Esta cópia não veio do npm global; atualize por onde a instalou.`);
    await roda(['install', '-g', `newcodex@${nova}`, '--ignore-scripts', '--no-audit', '--no-fund', '--prefer-online']);
  } catch (e) {
    const motivo = limpa(e.message).slice(0, 200);
    // Recém-publicada: por alguns minutos parte dos servidores do npm ainda não a tem. Não é falha; a próxima abertura tenta.
    if (/ETARGET|E404|No matching version/.test(motivo)) return void avisa(tr`A versão ${nova} acabou de sair e ainda está chegando ao npm. Ela entra na próxima vez que você abrir.`);
    try { gravaJson(arquivo, { versao: nova, quando: Date.now(), motivo }); } catch { /* só perde a memória da falha */ }
    return void avisa(tr`Não consegui instalar a versão ${nova} (${motivo}). Seguindo com a ${versao}. À mão: ${comando}`);
  }
  return (await abre(args, versao)) ?? undefined;
}
