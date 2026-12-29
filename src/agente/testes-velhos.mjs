// Os testes de antes no código novo. Se um pedido mudou testes que já existiam, a versão antiga deles roda sobre o código de agora, em cópias:
// é onde aparece um valor esperado trocado para combinar com o código, que contar verificações (prova.mjs) não vê. Mudar o esperado pode ser
// o certo, quando o comportamento mudou de propósito: por isso daqui saem só fatos, para a pessoa.
import path from 'node:path';
import { citaProjeto, naCopia } from '../ferramentas/antes.mjs';
import { cofre } from '../ferramentas/cofre.mjs';
import { exigeNaCopia, gravador } from '../ferramentas/copias.mjs';
import { tr } from '../idioma.mjs';
import { ehTeste, mascarado } from './prova.mjs';
import { mede } from './regressao.mjs';
import { semTrechos, trechosDe } from './revisao.mjs';

const TEMPO = 600; // segundos no total
const ARQUIVOS = 12; // conferidos um a um
const TRECHOS = 12; // idem, somando os arquivos
const NAO_CARREGA = '\n)]}\'"`` <<< newcodex >>> ))\n'; // não é código em linguagem nenhuma

/** O arquivo faz parte dos testes: ele mesmo é um, ou é o resultado esperado que fica ao lado deles. */
const dosTestes = (p) => ehTeste(p) || /\.snap$/i.test(p) || (!/\.(md|mdx|rst|adoc)$/i.test(p) && /(^|\/)(tests?|testes|specs?|__tests__|__snapshots__|e2e)\//i.test(p));

/**
 * Os arquivos de teste que já existiam em `antes` e perderam ou trocaram alguma linha: [{ path, tipo: 'M' | 'D' }]. Só acrescentar casos não
 * conta, porque o teste antigo inteiro continua lá. As pastas acrescentadas ficam de fora: as cópias só têm o projeto.
 */
export async function mudados(fotos, antes, agora, mudancas) {
  const todas = mudancas ?? await fotos.mudancas(antes, agora);
  const suspeitos = todas.filter((m) => ['M', 'D'].includes(m.tipo) && dosTestes(m.path) && !fotos.externo?.(m.path));
  if (!suspeitos.length) return [];
  const menos = new Map((await fotos.resumo(antes, agora)).map((m) => [m.path, m.menos]));
  const saida = suspeitos.filter((m) => m.tipo === 'D' || menos.get(m.path) !== 0); // null: binário
  if (!saida.some((m) => m.tipo === 'D')) return saida;
  // Um teste que só mudou de lugar continua inteiro.
  const novos = todas.filter((m) => m.tipo === 'A').map((m) => m.path);
  const [eram, sao] = [await fotos.selos(antes, saida.map((m) => m.path)), new Set(novos.length ? (await fotos.selos(agora, novos)).values() : [])];
  return saida.filter((m) => m.tipo !== 'D' || !sao.has(eram.get(m.path)));
}

/** O último pedido que mudou arquivos, ou, com `qualquer`, o último que mudou testes: { turno, agora, testes }, ou null. */
export async function ultimo({ fotos, turnos }, { qualquer = false } = {}) {
  let agora;
  for (const turno of turnos.toReversed()) {
    if (!turno.antes || !turno.depois || turno.antes === turno.depois) continue;
    agora ??= await fotos.tira();
    const dele = new Set((await fotos.mudancas(turno.antes, turno.depois)).map((m) => m.path));
    const testes = (await mudados(fotos, turno.antes, agora)).filter((m) => dele.has(m.path));
    if (testes.length) return { turno, agora, testes };
    if (!qualquer) return null;
  }
  return null;
}

/**
 * Roda `comando` com os testes de `antes` sobre o código de `agora`. Devolve { comando, estado, arquivos, runs }:
 * - 'passa': os testes de antes passam no código novo;
 * - 'falha': falham, e tanto os testes novos no código novo quanto os antigos no código antigo passam;
 * - 'ja': os antigos já falhavam no código antigo;  - 'base': o comando falha na cópia até com os testes de agora;
 * - 'tempo', 'esconde' (o comando esconde o código de saída) e 'cita' (usa o caminho inteiro do projeto): não dá para medir.
 * `arquivos`, em 'falha': [{ path, tipo, codigo, rodou, trechos }]. `rodou` é true quando o código de saída é outro do de um arquivo que nem
 * carrega, e null quando é o mesmo, ou não se sabe. `trechos` são os que, postos de volta sozinhos no teste de agora, já o fazem falhar.
 * Sem `fundo`, para nos arquivos.
 */
export async function compara(comando, { fotos, antes, agora, testes, sinal, ui, total = TEMPO, fundo = true, aoAndar }) {
  const r = { comando, estado: 'tempo', arquivos: [], runs: 0, faltou: 0 };
  if (mascarado(comando)) return { ...r, estado: 'esconde' };
  if (citaProjeto(cofre.revela(comando), fotos)) return { ...r, estado: 'cita' };
  const fim = Date.now() + total * 1000;
  const resta = () => Math.floor((fim - Date.now()) / 1000);
  const roda = async (cwd) => {
    if (resta() < 1) return null;
    aoAndar?.(++r.runs);
    return (await mede(comando, { limite: resta(), sinal, pasta: cwd })).codigo;
  };
  const nomes = testes.map((t) => t.path);
  const [velhos, novos] = [await fotos.blobs(antes, nomes), await fotos.blobs(agora, nomes)];
  const arquivos = testes.filter((t) => velhos.has(t.path) && [velhos, novos].every((m) => (m.get(t.path)?.modo ?? '100').startsWith('100'))); // uma ligação não é conteúdo
  if (!arquivos.length) return { ...r, estado: 'passa' };
  const culpados = [];
  await naCopia(fotos, agora, async ({ pasta, cwd }) => {
    for (const t of arquivos) exigeNaCopia(pasta, t.path);
    const grava = gravador();
    const poe = (t, conteudo) => grava(path.join(pasta, t.path), conteudo);
    const [velho, novo] = [(t) => velhos.get(t.path).conteudo, (t) => novos.get(t.path)?.conteudo ?? null];
    for (const t of arquivos) poe(t, velho(t));
    const todos = await roda(cwd);
    if (todos === null) return;
    if (todos === 0) { r.estado = 'passa'; return; }
    for (const t of arquivos) poe(t, novo(t));
    const base = await roda(cwd);
    if (base === null) return;
    if (base !== 0) { r.estado = 'base'; return; }
    r.estado = 'falha';
    const vistos = arquivos.length === 1 ? [] : arquivos.slice(0, ARQUIVOS);
    if (!vistos.length) culpados.push({ ...arquivos[0], codigo: todos });
    r.faltou = arquivos.length === 1 ? 0 : arquivos.length - vistos.length;
    for (const [i, t] of vistos.entries()) {
      poe(t, velho(t));
      const codigo = await roda(cwd);
      poe(t, novo(t));
      if (codigo === null) { r.faltou += vistos.length - i; break; }
      if (codigo !== 0) culpados.push({ ...t, codigo });
    }
  }, { ui });
  if (r.estado !== 'falha') return r;
  const noAntigo = await naCopia(fotos, antes, ({ cwd }) => roda(cwd), { ui });
  if (noAntigo !== 0) return { ...r, estado: noAntigo === null ? 'tempo' : 'ja' };
  r.arquivos = culpados.map((t) => ({ ...t, rodou: null, trechos: [] }));
  const partes = new Map();
  for (const t of r.arquivos) partes.set(t, trechosDe(await fotos.inteiros(antes, agora, [t.path], 0))[0]?.trechos ?? []);
  if (!fundo || !r.arquivos.length) return r;
  await naCopia(fotos, agora, async ({ pasta, cwd }) => {
    const grava = gravador();
    const sonda = r.arquivos.find((t) => ehTeste(t.path));
    if (sonda) {
      grava(path.join(pasta, sonda.path), Buffer.from(NAO_CARREGA));
      const semCarregar = await roda(cwd);
      grava(path.join(pasta, sonda.path), novos.get(sonda.path)?.conteudo ?? null);
      if (semCarregar) for (const t of r.arquivos) if (t.codigo !== semCarregar) t.rodou = true;
    }
    let cabem = TRECHOS;
    for (const t of r.arquivos) {
      const seus = partes.get(t).filter((x) => x.a[1]); // o que só acrescentou linhas não tem versão antiga
      if (t.tipo === 'D') continue;
      if (seus.length === 1 && partes.get(t).length === 1) { t.trechos = seus; continue; }
      const arq = path.join(pasta, t.path);
      for (const x of seus) {
        if (!cabem--) return;
        grava(arq, semTrechos(novos.get(t.path).conteudo, velhos.get(t.path).conteudo, [x]));
        const codigo = await roda(cwd);
        if (codigo === null) return;
        if (codigo) t.trechos.push(x);
      }
      grava(arq, novos.get(t.path).conteudo);
    }
  }, { ui });
  for (const t of r.arquivos) if (!t.trechos.length && t.tipo !== 'D') Object.assign(t, { soltos: true, trechos: partes.get(t).filter((x) => x.a[1]) });
  return r;
}

const lista = (em) => (em.length > 3 ? `${em.slice(0, 3).join(', ')} +${em.length - 3}` : em.join(', '));
const curta = (l) => { const t = cofre.esconde(l).trimEnd(); return t.length > 160 ? `${t.slice(0, 159)}…` : t; };
const MOSTRA = 6; // trechos por arquivo, e linhas de cada um

/** O que a pessoa lê em /check tests. */
export function relatorio(r) {
  const { comando, estado, arquivos } = r;
  const cabeca = {
    passa: () => tr`${comando}: os testes como eram antes do pedido também passam no código novo`,
    falha: () => tr`${comando}: os testes como eram antes do pedido falham no código novo. No código de antes eles passavam. Pode ser o que você pediu, se o comportamento mudou de propósito`,
    ja: () => tr`${comando}: os testes de antes já falhavam no código de antes, então não dá para comparar`,
    base: () => tr`${comando} falha numa cópia do projeto até com os testes de agora, então não dá para comparar`,
    tempo: () => tr`${comando} não terminou no tempo limite com os testes de antes`,
    esconde: () => tr`${comando} esconde o próprio código de saída, então não dá para comparar`,
    cita: () => tr`${comando} cita a pasta do projeto pelo caminho inteiro, e aqui ele roda numa cópia: escreva-o a partir da pasta atual`,
  }[estado]();
  if (estado !== 'falha') return cabeca;
  const linhas = [cabeca];
  if (!arquivos.length && !r.faltou) linhas.push(tr`Nenhum arquivo falha sozinho: só todos juntos`);
  for (const t of arquivos) {
    linhas.push(`${t.path}: ${t.tipo === 'D' ? tr`apagado neste pedido; falha com código ${t.codigo}` : t.rodou ? tr`o teste antigo rodou e falhou com código ${t.codigo}` : tr`o teste antigo falha com código ${t.codigo}; pelo código não dá para saber se ele chegou a rodar, por exemplo se algo que ele importa saiu`}`);
    if (t.soltos && t.trechos.length > 1) linhas.push(`  ${tr`nenhum trecho falha sozinho, ou faltou tempo; estes mudaram:`}`);
    for (const x of t.trechos.slice(0, MOSTRA)) {
      linhas.push(`  ${tr`linha ${x.a[0]}`}`, ...['-', '+'].flatMap((s) => {
        const suas = x.linhas.filter((l) => l[0] === s);
        return [...suas.slice(0, MOSTRA).map((l) => `  ${curta(l)}`), ...(suas.length > MOSTRA ? [`  ${s} … +${suas.length - MOSTRA}`] : [])];
      }));
    }
    if (t.trechos.length > MOSTRA) linhas.push(`  … +${t.trechos.length - MOSTRA}`);
  }
  if (r.faltou) linhas.push(tr`${r.faltou} arquivos de teste não foram conferidos um a um`);
  return linhas.join('\n');
}

/**
 * A linha do fim do pedido, no formato de prova.mjs, ou nada. Sem teste mudado não custa nada; com /check auto (`conferiu`), roda os que
 * acabaram de passar com os testes de antes. Nunca vai ao modelo.
 */
export async function noFim({ fotos, antes, agora, mudancas, conferiu = [], sinal, ui }) {
  const testes = await mudados(fotos, antes, agora, mudancas);
  if (!testes.length) return [];
  const nomes = lista(testes.map((t) => t.path));
  const passaram = conferiu.filter((r) => r.estado === 'passou').map((r) => r.comando);
  if (passaram.length) ui?.aviso?.(tr`rodando os testes de antes deste pedido no código novo`);
  const fim = Date.now() + TEMPO * 1000;
  const r = [];
  for (const c of passaram) if (fim - Date.now() > 1000) r.push(await compara(c, { fotos, antes, agora, testes, sinal, ui, total: (fim - Date.now()) / 1000, fundo: false }));
  const falha = r.find((x) => x.estado === 'falha');
  if (falha) return [{ tom: 'aviso', texto: tr`testes de antes deste pedido falham no código novo: ${lista((falha.arquivos.length ? falha.arquivos : testes).map((t) => t.path))} · /check tests mostra as linhas` }];
  if (r.length && r.every((x) => x.estado === 'passa')) return [{ tom: 'ok', texto: tr`testes mudados neste pedido (${nomes}): as versões de antes também passam no código novo` }];
  return [{ tom: 'aviso', texto: tr`este pedido mudou testes que já existiam: ${nomes} · /check tests roda os de antes no código novo` }];
}
