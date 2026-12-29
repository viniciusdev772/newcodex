// Linha de comando: argumentos, login e o modo exec. A conversa em tela cheia fica em tela/tui.mjs.
import { createInterface } from 'node:readline/promises';
import { text as leTudo } from 'node:stream/consumers';
import { parseArgs, styleText } from 'node:util';
import path from 'node:path';
import { Sessao, limpaVelhos } from './agente/agente.mjs';
import { JUIZ, juizDe } from './agente/decide.mjs';
import { comPrazo } from './agente/objetivo.mjs';
import { atualiza } from './atualiza.mjs';
import { limpa, semCitacao } from './ferramentas/ferramentas.mjs';
import { aprendidas } from './ferramentas/aprendidas.mjs';
import { memoria } from './ferramentas/memoria.mjs';
import { descobre } from './ferramentas/skills.mjs';
import { aprova, comandoMcp, configMcp, importaveis } from './mcp/mcp-config.mjs';
import { abreNavegador, autorizador } from './mcp/mcp-login.mjs';
import { conecta } from './mcp/mcp.mjs';
import { PASTA, conta, gravaJson, leJson, login, logout } from './provedores/auth.mjs';
import * as openrouter from './provedores/openrouter.mjs';
import { modelos } from './provedores/rede.mjs';
import { rodape } from './tela/blocos.mjs';
import { Tui } from './tela/tui.mjs';
import { VERSAO } from './versao.mjs';

const CONFIG = path.join(PASTA, 'config.json');
const AJUDA = `Uso:
  newcodex ["pedido"]          conversa em tela cheia
  newcodex exec "pedido"       faz um pedido e sai (aceita texto por pipe)
  newcodex resume              continua a última conversa desta pasta
  newcodex mcp                 servidores MCP: list, add, remove, login, logout, import
  newcodex login [--nova]      entra com o ChatGPT (--nova: outra conta)
  newcodex logout              sai da conta
  newcodex openrouter          gasto da chave; login [--codigo] conecta (--codigo: sem navegador aqui), logout sai

Opções:
  -a, --auto            não pergunta, salvo ação destrutiva ou fora do projeto
      --bypass          sem permissões: não pergunta nada, nem ação destrutiva ou fora do projeto
  -p, --plano           só lê e propõe; nada muda antes de você aprovar
  -o, --objetivo        no exec: trabalha até uma conferência confirmar; "3h <pedido>" dá um prazo
  -m, --modelo <nome>   modelo desta execução
  -e, --esforco <nível> esforço de raciocínio desta execução
  -r, --rapido          respostas ~2x mais velozes, com mais gasto de cota
  -C, --pasta <pasta>   pasta do projeto
  -v, --versao          mostra a versão`;

const cru = process.argv.slice(2); // `mcp` tem opções próprias e um "--" que o parseArgs comeria
const { values: op, positionals } = parseArgs({
  args: cru[0] === 'mcp' ? ['mcp'] : cru,
  allowPositionals: true,
  options: {
    auto: { type: 'boolean', short: 'a', default: false },
    bypass: { type: 'boolean', default: false },
    plano: { type: 'boolean', short: 'p', default: false },
    objetivo: { type: 'boolean', short: 'o', default: false },
    modelo: { type: 'string', short: 'm' },
    esforco: { type: 'string', short: 'e' },
    rapido: { type: 'boolean', short: 'r' },
    pasta: { type: 'string', short: 'C' },
    nova: { type: 'boolean', default: false },
    codigo: { type: 'boolean', default: false },
    ajuda: { type: 'boolean', short: 'h' },
    help: { type: 'boolean' },
    versao: { type: 'boolean', short: 'v' },
    version: { type: 'boolean' },
  },
});

// No exec, a resposta final vai sozinha para o stdout; o andamento vai para o stderr.
let noInicio = true;
function escreve(texto, estilo) {
  if (!texto) return;
  process.stderr.write(estilo ? styleText(estilo, texto, { stream: process.stderr }) : texto);
  noInicio = texto.endsWith('\n');
}
const linha = (texto, estilo) => escreve(`${noInicio ? '' : '\n'}${texto}\n`, estilo);

let pensando = false;
let final = '';
const ui = {
  mensagem() { final = ''; if (!noInicio) escreve('\n'); },
  texto(t) {
    if (pensando) { escreve('\n\n'); pensando = false; }
    final += limpa(t);
    escreve(limpa(t));
  },
  raciocinio(t) {
    if (!pensando && !noInicio) escreve('\n');
    pensando = true;
    escreve(limpa(t), 'dim');
  },
  aviso(t) { pensando = false; linha(`· ${limpa(t)}`, 'yellow'); },
  ferramenta(t, _, chamada) {
    pensando = false;
    const [titulo, ...resto] = limpa(t).split('\n');
    const diff = chamada?.name !== 'run_program'; // num programa, "+" no começo da linha é só uma soma
    linha(`\n● ${titulo}`, 'cyan');
    for (const l of resto.slice(0, 20)) linha(`  ${l}`, diff && l[0] === '+' ? 'green' : diff && l[0] === '-' ? 'red' : 'cyan');
    if (resto.length > 20) linha(`  … mais ${resto.length - 20} linhas`, 'dim');
  },
  resultado(nome, r, chamada) {
    if (nome === 'read_file' || nome === 'update_plan') return;
    const texto = limpa(typeof r === 'string' ? r : '(imagem)').trimEnd();
    const fim = chamada?.name === 'run_program' ? rodape(texto) : null;
    const linhas = fim?.saida === '' ? [] : (fim?.saida ?? texto).split('\n');
    if (fim && nome === 'erro' && linhas.length > 8) linha(`  ${linhas.shift().slice(0, 200)}`, 'red'); // o motivo vem antes do que ele imprimiu
    if (linhas.length > 8) linha(`  … ${linhas.length - 8} linhas acima`, 'dim');
    for (const l of linhas.slice(-8)) linha(`  ${l.slice(0, 200)}`, nome === 'erro' ? 'red' : 'dim');
    if (fim) linha(`  ${fim.frase}`, 'dim');
  },
  uso() {},
  decidiu(_, d) { linha(`  ${d.frase}${d.aprova ? ' · aprovado' : d.barra ? ' · barrado' : ''}`, 'dim'); },
  aprova: async (_, perigo) => (perigo ? 'non-interactive session: destructive or out-of-project actions are blocked. Use a safer way or report it.'
    : 'non-interactive session; this needs the --auto flag.'),
  // Do time sai uma linha por ação; o texto de cada agente vai para o líder, que responde no fim.
  agente: ({ nome }) => ({
    mensagem() {}, texto() {}, raciocinio() {}, resultado() {}, uso() {}, aprova: ui.aprova,
    aviso: (t) => linha(`· ${nome}: ${limpa(t)}`, 'yellow'),
    ferramenta: (t) => linha(`  ${nome}: ${limpa(t).split('\n')[0]}`, 'cyan'),
  }),
};

/** Tudo de MCP que a tela precisa: ligar, aprovar o que veio com o projeto, importar e entrar. */
function centralMcp(gancho, avisa) {
  const autoriza = autorizador({ avisa });
  const daqui = () => configMcp({ global: leJson(CONFIG).mcp });
  const guarda = (mcp) => gravaJson(CONFIG, { ...leJson(CONFIG), mcp: { ...leJson(CONFIG).mcp, ...mcp } });
  return {
    abre: abreNavegador,
    async liga() {
      const { servidores, avisos } = daqui();
      const m = await conecta(servidores, { autoriza, avisa: gancho.andamento, pergunta: gancho.pergunta });
      m.avisos.unshift(...avisos);
      return m;
    },
    pendentes: () => daqui().pendentes,
    aprova,
    importaveis: () => { const tem = daqui().servidores; return importaveis().filter((i) => !Object.hasOwn(tem, i.nome)); },
    importa: (i) => guarda({ [i.nome]: i.config }),
    entra: (nome, sinal) => autoriza.entra(nome, daqui().servidores[nome], sinal),
    alterna: (nome, enabled) => guarda({ [nome]: { ...daqui().servidores[nome], enabled } }),
  };
}

async function escolheModelo(avisa) {
  const config = leJson(CONFIG);
  const falhou = (e) => { avisa(`não consegui listar os modelos: ${e.message}`); return []; };
  const lista = (await Promise.all([conta().refresh_token ? modelos().catch(falhou) : [], openrouter.modelosDeLa().catch(falhou)])).flat();
  const slug = op.modelo ?? config.modelo;
  if (openrouter.deLa(op.modelo) && !openrouter.chave()) throw new Error(`${op.modelo} é do OpenRouter. Conecte com "newcodex openrouter login".`);
  const modelo = lista.find((m) => m.slug === slug) ?? (op.modelo || !lista.length ? slug && { slug, esforcos: [] } : lista[0]);
  if (!modelo) throw new Error('Nenhum modelo disponível para esta conta.');
  const esforco = op.esforco ?? config.esforco;
  const mp = lista.find((m) => m.slug === config.planejar?.modelo);
  const aprendido = config.aprender === false ? null : aprendidas();
  const paradas = aprendido?.poda() ?? [];
  if (paradas.length) avisa(`arquivei o que aprendi e não usei mais: ${paradas.join(', ')}`);
  const { skills, avisos } = descobre({ desativadas: config.skillsDesligadas, aprendidas: aprendido ? Object.values(aprendido.dirs) : [] });
  avisos.forEach(avisa);
  return {
    lista, modelo, esforco: op.esforco || modelo.esforcos.includes(esforco) ? esforco : undefined,
    planejar: mp && { modelo: mp, esforco: mp.esforcos.includes(config.planejar.esforco) ? config.planejar.esforco : undefined },
    decidir: config.decidir, planejando: op.plano, agentes: config.agentes, desativadas: config.skillsDesligadas,
    extras: { skills, aprendidas: aprendido, memoria: config.memoria === false ? null : memoria() },
    rapido: op.rapido ?? config.rapido, limite: config.limite, compactar: config.compactar, tema: config.tema, imagens: config.imagens, painel: config.painel, detalhes: config.detalhes, sugerir: config.sugerir,
  };
}

async function exec(pedido) {
  if (!pedido || pedido === '-') pedido = await leTudo(process.stdin);
  if (!pedido.trim()) throw new Error('Faltou o pedido. Ex.: newcodex exec "explique este projeto"');
  if (!conta().refresh_token && !openrouter.chave()) throw new Error('Você não está conectado. Rode "newcodex login" (ChatGPT) ou "newcodex openrouter login".');
  const controle = new AbortController();
  process.on('SIGINT', () => controle.abort());
  const escolha = await escolheModelo(ui.aviso);
  const central = centralMcp({}, ui.aviso);
  const mcp = await central.liga();
  mcp.avisos.forEach(ui.aviso);
  for (const p of central.pendentes()) ui.aviso(`o servidor MCP "${p.nome}" deste projeto não foi aprovado e ficou de fora; abra "newcodex" e use /mcp`);
  const sessao = new Sessao({ extras: escolha.extras });
  const objetivo = op.objetivo ? comPrazo(pedido.trim()) : undefined;
  if (objetivo) pedido = objetivo.texto;
  try {
    await sessao.turno(pedido, { ...escolha, decidir: juizDe(escolha.decidir), objetivo, mcp, ui, auto: () => op.auto, bypass: () => op.bypass, sinal: controle.signal });
  } finally {
    sessao.fecha(); // conexão ou servidor MCP aberto não deixaria o programa terminar
    mcp.fecha();
  }
  const v = sessao.turnos.at(-1)?.veredito;
  if (v) linha(`\n· conferência: ${{ done: 'objetivo cumprido', blocked: 'depende de você', prazo: 'o prazo acabou', missing: 'ficou faltando' }[v.estado]}${v.itens && v.estado !== 'done' ? `\n${limpa(v.itens)}` : ''}`, v.estado === 'done' ? 'green' : 'yellow');
  if (v && v.estado !== 'done') process.exitCode = 2; // para um script saber que não terminou
  const g = sessao.gasto;
  linha(`\n· ${g.pedidos} chamadas, ${g.entrada} tokens enviados (${g.entrada - g.cache} fora do cache), ${g.saida} gerados${g.dolares ? `, ${openrouter.dolar(g.dolares)} no OpenRouter` : ''}`, 'dim');
  process.stdout.write(`${semCitacao(final).trim()}\n`);
}

/** newcodex openrouter [login|logout] */
async function comandoOpenRouter(acao) {
  if (acao === 'login') {
    const pedeCodigo = async (url) => {
      const rl = createInterface({ input: process.stdin, output: process.stdout });
      try { return await rl.question(`Abra este endereço em qualquer navegador e autorize:\n${url}\n\nCódigo que a página mostrar: `); } finally { rl.close(); }
    };
    await openrouter.entra({ avisa: console.log, ...(op.codigo && { pedeCodigo }) });
    return console.log(`OpenRouter conectado. Os modelos de lá estão em /modelo, e o ${JUIZ} passa a julgar os comandos de shell (/decisoes muda).\nLimite e revogação: ${openrouter.paginas().ajustes}`);
  }
  if (!openrouter.chave()) return console.log('OpenRouter não conectado. Rode "newcodex openrouter login".');
  if (acao === 'logout') return console.log(`Chave apagada deste computador. Para revogar de vez, apague-a também em ${openrouter.sai()}`);
  if (acao) throw new Error(`Não conheço "openrouter ${acao}". Use login, logout ou nada, para ver o gasto.`);
  console.log(openrouter.resumoDoGasto(await openrouter.situacao()));
}

async function conversa(primeiro, retomar, avisos) {
  if (!conta().refresh_token && !openrouter.chave()) {
    const email = await login({ nova: op.nova });
    console.log(`Conectado como ${email}. Você está usando o seu plano do ChatGPT.\nGerencie o uso em https://chatgpt.com/settings/usage`);
  }
  const de = process.env.NEWCODEX_ATUALIZADO;
  delete process.env.NEWCODEX_ATUALIZADO; // não passa para os comandos que o agente rodar
  const escolha = await escolheModelo((t) => avisos.push(t));
  let tui; // a central só o usa depois de aberto
  const central = centralMcp({ pergunta: (...a) => tui.perguntaMcp(...a), andamento: (nome, t) => tui.avisa(`${nome}: ${limpa(t)}`) }, (t) => tui.poe('aviso', t));
  tui = new Tui({ ...escolha, central, mcp: central.liga(), auto: op.auto, bypass: op.bypass, salva: (campos) => gravaJson(CONFIG, { ...leJson(CONFIG), ...campos }) });
  tui.abre({ primeiro, retomar });
  if (de) tui.poe('info', `NewCodex atualizado: ${limpa(de)} → ${VERSAO}. O que mudou: https://github.com/viniciusdev772/newcodex/commits/main`);
  for (const t of avisos) tui.poe('aviso', t);
}

async function principal() {
  if (op.ajuda || op.help) return console.log(AJUDA);
  if (op.versao || op.version) return console.log(VERSAO);
  const [cmd, ...resto] = positionals;
  const avisos = [];
  // Só ao abrir a conversa: um script com `exec` não pode mudar de versão no meio. E antes do chdir, que a versão nova refaz.
  if (process.stdin.isTTY && process.stdout.isTTY && !['login', 'logout', 'openrouter', 'mcp', 'exec'].includes(cmd)) {
    const codigo = await atualiza(cru, { liga: leJson(CONFIG).atualizar !== false, avisa: (t, agora) => (agora ? console.log(t) : avisos.push(t)) });
    if (codigo !== undefined) process.exit(codigo);
  }
  if (op.pasta) process.chdir(op.pasta);
  limpaVelhos();
  if (cmd === 'login') return console.log(`Conectado como ${await login({ nova: op.nova })}. Uso do plano: https://chatgpt.com/settings/usage`);
  if (cmd === 'logout') {
    return console.log(await logout() ? 'Você saiu da conta.'
      : 'Você saiu neste computador, mas a OpenAI não confirmou a revogação. Desconecte o app nas configurações do ChatGPT.');
  }
  if (cmd === 'openrouter') return comandoOpenRouter(resto[0]);
  if (cmd === 'mcp') {
    return comandoMcp(cru.slice(1), {
      le: () => leJson(CONFIG).mcp, grava: (mcp) => gravaJson(CONFIG, { ...leJson(CONFIG), mcp }), autoriza: autorizador({ avisa: console.log }), escreve: console.log,
    });
  }
  if (cmd === 'exec') return exec(resto.join(' '));
  if (!process.stdin.isTTY || !process.stdout.isTTY) return exec(positionals.join(' '));
  if (cmd === 'resume') return conversa(resto.join(' '), true, avisos);
  return conversa(positionals.join(' '), false, avisos);
}

principal().catch((e) => {
  console.error(styleText('red', `Erro: ${limpa(e.message)}`, { stream: process.stderr }));
  process.exit(1);
});
