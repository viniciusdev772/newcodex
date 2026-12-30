// A linha de comando do `newcodex bench`: opções, pergunta antes de gastar e o que se lê no fim.
import { createInterface } from 'node:readline/promises';
import { limpa } from '../ferramentas/ferramentas.mjs';
import { temDeChamada } from '../hooks/hooks-config.mjs';
import { tr } from '../idioma.mjs';
import { conclusao, corre, guardaTarefa, leModelos, leTarefas, mostraTempo, provaTarefa, resume, tabela, tarefaDoCommit, TAREFAS } from './bench.mjs';
import { deLa } from '../provedores/openrouter.mjs';
import { esforcoDe } from './especial.mjs';
import { leOrcamento, semDolar } from './orcamento.mjs';
import { nomeDe } from './tentativa.mjs';

const t = { type: 'string' };
export const OPCOES_BENCH = { models: t, runs: t, tasks: t, parallel: t, timeout: t, yes: { type: 'boolean', short: 'y' }, out: t, check: t, name: t };
const MINUTOS = 20;
const GASTO = '500k';

export const AJUDA_BENCH = () => [
  tr`newcodex bench: compara modelos e esforços no seu projeto. Cada tarefa roda numa cópia separada, e quem decide se deu certo é o código de saída de um comando.`,
  '',
  tr`  newcodex bench add <commit> [--check "npm test"] [--name x]`,
  tr`                        cria uma tarefa em ${TAREFAS}: parte de antes do commit, usa a mensagem dele como pedido (edite) e esconde do agente os testes dele`,
  tr`  newcodex bench        mostra o plano e a estimativa, pergunta e roda`,
  '',
  tr`  --models a:low,b:high modelos e esforços (sem isto, o que você usa)`,
  tr`  --runs <n>            quantas vezes cada uma (3)`,
  tr`  --tasks x,y           só estas tarefas`,
  tr`  --parallel <n>        quantas ao mesmo tempo (1); o que usa a mesma porta ou banco não pode ir junto`,
  tr`  --timeout <min>       limite de tempo de cada execução (${MINUTOS})`,
  tr`  --budget <valor>      limite de gasto de cada execução (${GASTO}): 300k, 1usd ou off`,
  tr`  --out <arquivo>       onde salvar o JSON`,
  tr`  --game                com o modo Game Dev; rode sem ele para comparar`,
  tr`  -y, --yes             não pergunta antes de gastar`,
  '',
  tr`O agente não alcança o projeto de verdade pelos caminhos, não usa MCP, memória, hooks nem busca na web. Não é um sandbox: um programa que ele rode ainda tem a sua rede e o seu usuário.`,
].join('\n');

function inteiro(nome, valor, padrao, maximo) {
  if (valor === undefined) return padrao;
  const n = Number(valor);
  if (!Number.isInteger(n) || n < 1 || n > maximo) throw new Error(tr`--${nome} tem de ser um número de 1 a ${maximo}`);
  return n;
}

async function pergunta(texto) {
  const rl = createInterface({ input: process.stdin, output: process.stderr });
  try { return ['s', 'sim', 'y', 'yes', 'si', 'sí'].includes((await rl.question(texto)).trim().toLowerCase()); } catch { return false; } finally { rl.close(); }
}

async function acrescenta(ref, op, { escreve, sinal }) {
  if (!ref) throw new Error(tr`Diga de qual commit: newcodex bench add <commit>`);
  const tarefa = await tarefaDoCommit(ref, op);
  const ms = inteiro('timeout', op.timeout, MINUTOS, 1440) * 60_000;
  const provas = tarefa.check && await (escreve(tr`Conferindo a tarefa antes e depois do commit, sem modelo nenhum…`), provaTarefa(tarefa, { ms, sinal }));
  guardaTarefa(tarefa);
  escreve(tr`Tarefa "${tarefa.name}" criada em ${TAREFAS}.`);
  escreve(tarefa.hidden ? tr`Escondidos do agente até a conferência: ${tarefa.hidden.join(', ')}` : tr`Este commit não mudou testes: a conferência precisa saber sozinha se deu certo.`);
  if (!provas) escreve(tr`Falta o "check": escreva nele o comando que decide se deu certo.`);
  else if (provas.antes.passou) escreve(tr`Atenção: "${tarefa.check}" já passa antes do commit, então não prova nada. Troque o "check".`);
  else if (!provas.depois.passou) escreve(tr`Atenção: "${tarefa.check}" falha também com o commit aplicado (${provas.depois.fim}), então ninguém passaria. Fim da saída:\n${limpa(provas.depois.saida.slice(-1500))}`);
  else escreve(tr`"${tarefa.check}" falha antes do commit e passa com ele: a tarefa separa quem acerta de quem erra.`);
  escreve(tr`O pedido é a mensagem do commit. Edite "request" para dizer o que você pediria, sem entregar a solução.`);
}

/** `prepara()` devolve { lista, modelo, esforco, ... }, como na conversa; só é chamada para rodar, porque lista os modelos. */
export async function comandoBench([acao, ...resto], op, { prepara, escreve = console.log, mostra = (l) => process.stderr.write(`${l}\n`), confirma = pergunta }) {
  if (op.help) return escreve(AJUDA_BENCH());
  const controle = new AbortController();
  const para = () => { mostra(tr`Parando… o que já rodou fica salvo.`); controle.abort(); };
  process.once('SIGINT', para);
  const { signal: sinal } = controle;
  try {
    if (acao === 'add') return await acrescenta(resto[0], op, { escreve, sinal });
    if (acao !== undefined && acao !== 'run') throw new Error(tr`Não conheço "bench ${acao}". Use add, ou nada para rodar.`);
    let tarefas = leTarefas();
    if (op.tasks) {
      const quer = op.tasks.split(',').map((x) => x.trim()).filter(Boolean);
      const falta = quer.find((n) => !tarefas.some((x) => x.name === n));
      if (falta) throw new Error(tr`Não há tarefa chamada ${falta}. Há: ${tarefas.map((x) => x.name).join(', ')}`);
      tarefas = tarefas.filter((x) => quer.includes(x.name));
    }
    if (op['add-dir']?.length) mostra(tr`Atenção: o bench trabalha em cópias só do projeto. O --add-dir foi ignorado: ${limpa(op['add-dir'].join(', '))}`);
    const [vezes, paralelo, minutos] = [inteiro('runs', op.runs, 3, 100), inteiro('parallel', op.parallel, 1, 8), inteiro('timeout', op.timeout, MINUTOS, 1440)];
    const orcamento = leOrcamento(op.budget ?? GASTO);
    const escolha = await prepara();
    const candidatos = op.models ? leModelos(op.models, escolha.lista) : [{ modelo: escolha.modelo, esforco: escolha.esforco }];
    const especial = op.game ? 'game' : undefined; // só quando pedido: o ligado em /model não pode mudar uma comparação sem ela dizer
    for (const c of candidatos) c.esforco = esforcoDe(especial, c.modelo, c.esforco);
    if (new Set(candidatos.map(nomeDe)).size < candidatos.length) throw new Error(tr`Há um modelo repetido em --models.`);
    if (orcamento?.tipo === 'dolares' && candidatos.some((c) => !deLa(c.modelo.slug))) mostra(semDolar(orcamento));
    let ultimo = '';
    const r = await corre({
      tarefas, candidatos, vezes, paralelo, ms: minutos * 60_000, orcamento, rapido: escolha.rapido, especial, desativadas: escolha.desativadas, agentes: escolha.agentes, sinal, saida: op.out,
      confirma: async (plano) => {
        mostra(limpa(plano));
        if (temDeChamada(escolha.extras?.hooks?.lista ?? [])) mostra(tr`Os seus hooks não rodam nas cópias do bench, nem os que barram ações.`);
        if (op.yes) return true;
        if (!process.stdin.isTTY && confirma === pergunta) throw new Error(tr`Nada foi gasto. Num script, use --yes para rodar sem perguntar.`);
        return confirma(tr`Rodar? [s/N] `);
      },
      andamento: ({ feitas = 0, total, ultima, fazendo, aviso }) => {
        if (aviso) return mostra(limpa(aviso));
        if (ultima) return mostra(limpa(`[${feitas}/${total}] ${{ pass: '✓', fail: '✗', timeout: '✗' }[ultima.result] ?? '!'} ${ultima.task} · ${ultima.model} · ${mostraTempo(ultima.ms)}${ultima.error ? ` · ${ultima.error}` : ''}`));
        const linha = limpa(fazendo).slice(0, 160);
        if (process.stderr.isTTY && linha !== ultimo) mostra(`  ${ultimo = linha}`);
      },
    });
    if (!r) return escreve(tr`Nada foi gasto.`);
    const linhas = resume(r.runs);
    escreve(`\n${tabela(linhas)}\n\n${conclusao(linhas)}`);
    if (r.motivo) escreve(tr`Parei antes do fim: ${limpa(r.motivo)}`);
    if (r.mudou.length) escreve(tr`Atenção: o projeto de verdade mudou enquanto isto rodava (${r.mudou.slice(0, 5).join(', ')}${r.mudou.length > 5 ? '…' : ''}). Se não foi você, veja o que um dos comandos fez.`);
    escreve(tr`Tudo, com a resposta, o diff e a conferência de cada execução: ${r.arquivo}`);
    if (r.parou || r.motivo) process.exitCode = 2;
  } finally { process.off('SIGINT', para); }
}
