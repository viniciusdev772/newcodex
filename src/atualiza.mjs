// Atualização automática: ao abrir, vê se há versão nova no npm ou no GitHub, instala e reabre já nela.
import { spawn } from 'node:child_process';
import fs from 'node:fs';
import path from 'node:path';
import { limpa, mata } from './ferramentas/ferramentas.mjs';
import { lanca } from './mcp/mcp.mjs';
import { PASTA, gravaJson, leJson } from './provedores/auth.mjs';
import { VERSAO } from './versao.mjs';
import { tr } from './idioma.mjs';

const REGISTRO = 'https://registry.npmjs.org/';
const REPO = 'viniciusdev772/newcodex';
const FALHOU = path.join(PASTA, 'atualizacao.json');
const AQUI = path.dirname(import.meta.dirname); // a raiz do pacote, onde está o cli.mjs

/** `a` é mais nova que `b`? Só versões estáveis (1.2.3): prévia e o marcador "0.0.0-stage" do npm nunca são. */
export function maisNova(a, b) {
  const [x, y] = [a, b].map((v) => /^(\d+)\.(\d+)\.(\d+)$/.exec(v)?.slice(1).map(Number));
  if (!x || !y) return false;
  const i = x.findIndex((n, k) => n !== y[k]);
  return i >= 0 && x[i] > y[i];
}

const le = async (url, como = 'json') => { const r = await fetch(url, { signal: AbortSignal.timeout(1500) }); return r.ok ? r[como]() : null; };
const doNpm = async () => (await le(`${REGISTRO}newcodex/latest`))?.version;
/** A maior versão com tag. A tag só nasce depois de os testes passarem e de o npm aceitar a versão (publica.yml). Lê a lista que o
 * `git ls-remote` leria: a API do GitHub só aceita 60 consultas por hora de cada endereço. */
export const maiorTag = (refs) => [...refs.matchAll(/ refs\/tags\/v(\d+\.\d+\.\d+)$/gm)].map((m) => m[1]).reduce((a, b) => (maisNova(b, a) ? b : a), '0.0.0');
const daTag = async () => maiorTag(await le(`https://github.com/${REPO}.git/info/refs?service=git-upload-pack`, 'text') ?? '');
const RELEASES = `https://github.com/${REPO}/releases`;
/** A versão da última release, onde está o .exe. Vem do redirecionamento, que não conta no limite da API. */
const daRelease = async () => /\/tag\/v(\d+\.\d+\.\d+)$/.exec((await fetch(`${RELEASES}/latest`, { redirect: 'manual', signal: AbortSignal.timeout(1500) })).headers.get('location'))?.[1];
/** O commit mais novo da main que passou em tudo no publica.yml. Só a API diz; sem resposta dela, valem as versões. */
const daMain = async () => (await le(`https://api.github.com/repos/${REPO}/actions/workflows/publica.yml/runs?branch=main&event=push&status=success&per_page=1`))?.workflow_runs[0]?.head_sha;
/** O código direto do GitHub, sem precisar do git instalado. */
const pacote = (ref) => `https://codeload.github.com/${REPO}/tar.gz/${ref}`;

/** De que commit da main é esta cópia, se foi de lá que veio. Fica dentro do pacote: instalar outra versão leva a marca junto. */
export function commitDe(aqui = AQUI) { try { return fs.readFileSync(path.join(aqui, '.commit'), 'utf8').trim(); } catch { return ''; } }
const nomeDe = (versao, commit) => (commit ? `${versao} (${commit.slice(0, 7)})` : versao);
export const versaoDaqui = () => nomeDe(VERSAO, commitDe());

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
 * Vale a maior versão entre o npm e as tags do GitHub; se o npm ainda não a entrega, ela vem do GitHub. Com `main`, segue os commits testados da main.
 */
export async function atualiza(args, { liga = true, main = false, avisa = () => {}, aqui = AQUI, versao = VERSAO, busca = doNpm, tag = daTag, ponta = daMain, roda = npm, abre = reabre, arquivo = FALHOU, portatil = false, release = daRelease } = {}) {
  if (!liga || process.env.NEWCODEX_ATUALIZADO) return;
  // O .exe portátil não se troca sozinho: só conta que saiu outro.
  if (portatil) {
    const saiu = await release().catch(() => null);
    if (maisNova(saiu, versao)) avisa(tr`Há a versão ${saiu}. Baixe o newcodex.exe novo em ${`${RELEASES}/latest`}`);
    return;
  }
  // Fora de node_modules é o código-fonte (clone ou `npm link`): instalar por cima apagaria a ligação.
  if (path.basename(path.dirname(real(aqui) ?? aqui)) !== 'node_modules') return;
  const [npmTem, tagTem, commit] = await Promise.all([busca, tag, main && ponta].map(async (f) => { try { return f && await f(); } catch { return null; } }));
  const atual = commitDe(aqui);
  const segue = /^[0-9a-f]{40}$/.test(commit ?? '');
  if (segue && commit === atual) return;
  const maior = maisNova(tagTem, versao) && !maisNova(npmTem, tagTem) ? tagTem : npmTem;
  if (!segue && !maisNova(maior, versao)) return;
  const nova = segue ? `main (${commit.slice(0, 7)})` : maior;
  const fontes = segue ? [pacote(commit)] : [npmTem === maior && `newcodex@${maior}`, tagTem === maior && pacote(`refs/tags/v${maior}`)].filter(Boolean);
  const comando = `npm install -g ${segue ? fontes[0] : 'newcodex@latest'}`;
  try {
    const falha = leJson(arquivo);
    if (falha.versao === nova && Date.now() - falha.quando < 864e5) return void avisa(tr`Há a versão ${nova}, mas a instalação automática falhou hoje (${falha.motivo}). Tente à mão: ${comando}`);
    avisa(tr`Atualizando o NewCodex: ${versao} → ${nova}…`, true);
    // Instalação local de um projeto, npx, pnpm ou bun: só avisa, porque o npm global instalaria em outro lugar.
    const global = await roda(['root', '-g']);
    if (real(path.join(global, 'newcodex')) !== real(aqui)) return void avisa(tr`Há a versão ${nova}. Esta cópia não veio do npm global; atualize por onde a instalou.`);
    for (const [i, fonte] of fontes.entries()) {
      try {
        await roda(['install', '-g', fonte, '--ignore-scripts', '--no-audit', '--no-fund', '--prefer-online']);
        break;
      } catch (e) { if (i === fontes.length - 1) throw e; }
    }
    if (segue) fs.writeFileSync(path.join(aqui, '.commit'), commit);
  } catch (e) {
    const motivo = limpa(e.message).slice(0, 200);
    // Recém-publicada: por alguns minutos parte dos servidores do npm ainda não a tem. Não é falha; a próxima abertura tenta.
    if (/ETARGET|E404|No matching version/.test(motivo)) return void avisa(tr`A versão ${nova} acabou de sair e ainda está chegando ao npm. Ela entra na próxima vez que você abrir.`);
    try { gravaJson(arquivo, { versao: nova, quando: Date.now(), motivo }); } catch { /* só perde a memória da falha */ }
    return void avisa(tr`Não consegui instalar a versão ${nova} (${motivo}). Seguindo com a ${versao}. À mão: ${comando}`);
  }
  return (await abre(args, nomeDe(versao, atual))) ?? undefined;
}
