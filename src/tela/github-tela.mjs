// /github: issues, pull requests e CI deste repositório, e o agente para trabalhar neles. Quem fala com o GitHub é o `gh` da pessoa, com o login dele.
import { execFile } from 'node:child_process';
import { promisify } from 'node:util';
import { limpa } from '../ferramentas/ferramentas.mjs';
import { tr } from '../idioma.mjs';

const roda = promisify(execFile);
const ABERTOS = 30;

async function gh(...args) {
  try { return (await roda('gh', args, { timeout: 30_000, windowsHide: true, maxBuffer: 10e6, env: { ...process.env, GH_PROMPT_DISABLED: '1', NO_COLOR: '1' } })).stdout; } catch (e) {
    if (e.code === 'ENOENT') throw new Error(tr`Falta o GitHub CLI. Instale em https://cli.github.com e entre com "gh auth login".`);
    const dito = limpa(String(e.stderr || e.message)).trim();
    throw new Error(/auth login|authentication/i.test(dito) ? tr`O GitHub CLI não está conectado: rode "gh auth login" e tente de novo.` : `gh: ${dito.slice(0, 400)}`);
  }
}
const json = async (...args) => JSON.parse(await gh(...args));
/** O pior de uma lista de conferências: quem olha quer saber se algo quebrou. */
export const resumoDoCi = (l = []) => (!l.length ? '' : l.some((x) => ['FAILURE', 'ERROR', 'TIMED_OUT', 'failure', 'timed_out'].includes(x.conclusion ?? x.state)) ? tr`CI falhou` : l.some((x) => !(x.conclusion || x.state === 'SUCCESS')) ? tr`CI rodando` : tr`CI passou`);

/** `pergunta`: o gh, que os testes trocam. */
export async function menuGitHub(t, escolhe, parado, pergunta = json) {
  t.avisa(tr`Perguntando ao GitHub`);
  const { nameWithOwner: repo, url } = await pergunta('repo', 'view', '--json', 'nameWithOwner,url');
  const ramo = (await roda('git', ['branch', '--show-current'], { windowsHide: true }).catch(() => ({ stdout: '' }))).stdout.trim();
  const [issues, prs, corridas] = await Promise.all([
    pergunta('issue', 'list', '--limit', String(ABERTOS), '--json', 'number,title,author').catch(() => []), // issues desligadas no repositório
    pergunta('pr', 'list', '--limit', String(ABERTOS), '--json', 'number,title,author,headRefName,isDraft,statusCheckRollup'),
    ramo ? pergunta('run', 'list', '--branch', ramo, '--limit', '8', '--json', 'databaseId,name,status,conclusion,displayTitle,url') : [],
  ]);
  const pede = (texto) => (parado() ? t.envia(texto) : undefined);
  const abre = (u) => t.central?.abre(u) ?? t.poe('info', u);
  const quem = (x) => limpa(x.author?.login ?? '');
  const doPr = (p) => escolhe(`#${p.number} ${limpa(p.title)}`, [
    { rotulo: tr`Pedir ao agente para revisar`, valor: () => pede(tr`Revise o pull request #${p.number} de ${repo} com o gh. Leia a descrição e o diff, confira o código em volta e aponte só problemas de verdade. Não mude nem comente nada.`) },
    { rotulo: tr`Abrir no navegador`, valor: () => abre(`${url}/pull/${p.number}`) },
  ], 0, (f) => f());
  const daIssue = (i) => escolhe(`#${i.number} ${limpa(i.title)}`, [
    { rotulo: tr`Pedir ao agente para resolver`, valor: () => pede(tr`Trabalhe na issue #${i.number} de ${repo}. Leia-a com o gh, com os comentários, resolva neste ramo e confira. Não envie nada ainda: me conte o que mudou.`) },
    { rotulo: tr`Abrir no navegador`, valor: () => abre(`${url}/issues/${i.number}`) },
  ], 0, (f) => f());
  const daCorrida = (r) => escolhe(`${limpa(r.name)}: ${limpa(r.displayTitle)}`, [
    ...(r.conclusion === 'failure' ? [{ rotulo: tr`Pedir ao agente para consertar`, valor: () => pede(tr`O CI "${limpa(r.name)}" falhou no ramo ${ramo} (execução ${r.databaseId}). Leia o log com o gh, ache a causa, conserte e confira. Não envie nada ainda: me conte o que mudou.`) }] : []),
    { rotulo: tr`Abrir no navegador`, valor: () => abre(r.url) },
  ], 0, (f) => f());
  const estado = (r) => (r.status !== 'completed' ? tr`rodando` : r.conclusion === 'success' ? tr`passou` : r.conclusion === 'failure' ? tr`falhou` : limpa(r.conclusion));
  return escolhe(`${repo}${ramo ? ` · ${ramo}` : ''}`, [
    { rotulo: tr`Fazer o commit do que mudou`, detalhe: tr`o agente escreve a mensagem`, valor: () => pede(tr`Faça o commit do que mudou neste ramo, com uma mensagem no estilo dos commits anteriores. Não envie.`) },
    { rotulo: tr`Enviar e abrir um pull request`, valor: () => pede(tr`Envie este ramo e abra um pull request com o gh, com um título e uma descrição curtos do que muda e por quê. Se o ramo for o principal, crie outro antes. Me dê o endereço no fim.`) },
    ...corridas.map((r) => ({ rotulo: `CI · ${limpa(r.name)}`, detalhe: `${estado(r)} · ${limpa(r.displayTitle)}`, valor: () => daCorrida(r) })),
    ...prs.map((p) => ({ rotulo: `PR #${p.number} ${limpa(p.title)}`, detalhe: [quem(p), limpa(p.headRefName), p.isDraft && tr`rascunho`, resumoDoCi(p.statusCheckRollup)].filter(Boolean).join(' · '), valor: () => doPr(p) })),
    ...issues.map((i) => ({ rotulo: `Issue #${i.number} ${limpa(i.title)}`, detalhe: quem(i), valor: () => daIssue(i) })),
    { rotulo: tr`Abrir no navegador`, detalhe: url, valor: () => abre(url) },
  ], 0, (f) => f());
}
