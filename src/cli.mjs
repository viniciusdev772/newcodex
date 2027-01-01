// Linha de comando: argumentos, login e o modo exec. A conversa em tela cheia fica em tela/tui.mjs.
import { createInterface } from 'node:readline/promises';
import { Writable } from 'node:stream';
import { text as leTudo } from 'node:stream/consumers';
import { parseArgs, styleText } from 'node:util';
import fs from 'node:fs';
import path from 'node:path';
import { Sessao, limpaVelhos } from './agente/agente.mjs';
import { leModelos } from './agente/bench.mjs';
import { OPCOES_BENCH, comandoBench } from './agente/bench-cli.mjs';
import { porExtenso } from './agente/escolhas.mjs';
import { conversas } from './agente/estante.mjs';
import { frase as fraseDoRelato } from './agente/relato.mjs';
import { frase, notavel } from './agente/comentarios.mjs';
import { Destinos, nomeDe, nomeDoDestino } from './agente/conselheiro.mjs';
import { JUIZ, juizDe } from './agente/decide.mjs';
import { comPrazo } from './agente/objetivo.mjs';
import { leOrcamento } from './agente/orcamento.mjs';
import { executa } from './agente/sistema.mjs';
import { atualiza, versaoDaqui } from './atualiza.mjs';
import { detecta, idioma, idiomaDe, tr, usaIdioma } from './idioma.mjs';
import { limpa, semCitacao } from './ferramentas/ferramentas.mjs';
import { aprendidas } from './ferramentas/aprendidas.mjs';
import { cofre } from './ferramentas/cofre.mjs';
import { gerador } from './ferramentas/imagem.mjs';
import { tocador } from './ferramentas/musica.mjs';
import { examina } from './ferramentas/pastas.mjs';
import { memoria } from './ferramentas/memoria.mjs';
import { guarda } from './ferramentas/registros.mjs';
import { lista as listaDeConvidados, paraQuem } from './acp/convidados.mjs';
import * as claudecode from './provedores/claudecode.mjs';
import { especialDe, esforcoDe } from './agente/especial.mjs';
import { GUIA, descobre } from './ferramentas/skills.mjs';
import * as vizinhos from './ferramentas/vizinhos.mjs';
import { Hooks } from './hooks/hooks.mjs';
import { doAmbiente } from './hub/ligacao.mjs';
import { aprova, comandoMcp, configMcp, importaveis } from './mcp/mcp-config.mjs';
import { abreNavegador, autorizador } from './mcp/mcp-login.mjs';
import { conecta } from './mcp/mcp.mjs';
import { PASTA, conta, gravaJson, leJson, login, logout, usaConta } from './provedores/auth.mjs';
import { contas, entra as entraNaConta, qual } from './provedores/contas.mjs';
import * as anthropic from './provedores/anthropic.mjs';
import * as openrouter from './provedores/openrouter.mjs';
import * as opencode from './provedores/opencode.mjs';
import { daAnthropic, daAssinatura, doOpenCode, doPlano } from './provedores/qual.mjs';
import { modelos } from './provedores/rede.mjs';
import { rodape } from './tela/blocos.mjs';
import { anota as anotaFalha } from './falhas.mjs';
import { novidades } from './novidades.mjs';
import { precisaDeBoasVindas, recebe } from './tela/boasvindas.mjs';
import { Tui } from './tela/tui.mjs';
import { VERSAO } from './versao.mjs';

const CONFIG = path.join(PASTA, 'config.json');
const AJUDA = () => [
  tr`Uso:`,
  tr`  newcodex ["pedido"]          conversa em tela cheia`,
  tr`  newcodex exec "pedido"       faz um pedido e sai (aceita texto por pipe)`,
  tr`  newcodex resume              continua a última conversa desta pasta`,
  tr`  newcodex setup               abre de novo as boas-vindas: idioma e conta`,
  tr`  newcodex mcp                 servidores MCP: list, add, remove, login, logout, import`,
  tr`  newcodex hub [pasta]         vários NewCodex lado a lado numa página, ligados entre eles`,
  tr`  newcodex bench               compara modelos e esforços no seu projeto; bench --help explica`,
  tr`  newcodex login [--new]       entra com o ChatGPT (--new: outra conta no lugar desta)`,
  tr`  newcodex login --account <nome>  guarda mais uma conta sua, como a do trabalho`,
  tr`  newcodex logout              sai da conta`,
  tr`  newcodex anthropic           modelos Claude com a sua chave de API; login conecta, logout sai`,
  tr`  newcodex acp                 para editores que falam ACP (Zed, JetBrains): eles abrem este comando`,
  tr`  newcodex openrouter          gasto da chave; login [--code] conecta (--code: sem navegador aqui), logout sai`,
  '',
  tr`Opções:`,
  tr`  -a, --auto            não pergunta, salvo ação destrutiva ou fora do projeto`,
  tr`      --bypass          sem permissões: não pergunta nada, nem ação destrutiva ou fora do projeto`,
  tr`  -p, --plan            só lê e propõe; nada muda antes de você aprovar`,
  tr`  -g, --goal            no exec: trabalha até uma conferência confirmar; "3h <pedido>" dá um prazo`,
  tr`  -m, --model <nome>    modelo desta execução, ou auto (pelo 1º pedido)`,
  tr`  -e, --effort <nível>  esforço desta execução, ou auto (a cada pedido)`,
  tr`  -f, --fast            respostas ~2x mais velozes, com mais gasto de cota`,
  tr`      --game            modo Game Dev nesta execução: para criar jogos, afinado para o GPT-6.3 Astra e os Claude 5.6`,
  tr`      --advisor <nome>  modelo que opina nas decisões que importam: modelo:esforço ou off`,
  tr`      --budget <valor>  limite por pedido: 200k (tokens), 2usd ou off`,
  tr`  -C, --dir <pasta>     pasta do projeto`,
  tr`      --add-dir <pasta> outra pasta ou repositório que faz parte da conversa; pode repetir`,
  tr`      --account <nome>  usa esta conta sua só nesta execução`,
  tr`      --conversation <id> com resume: abre esta conversa, na pasta e na conta dela`,
  tr`  -l, --lang <idioma>   idioma da tela nesta execução: en, pt ou es`,
  tr`  -v, --version         mostra a versão`,
].join('\n');

const cru = process.argv.slice(2); // `mcp` tem opções próprias e um "--" que o parseArgs comeria
const texto = (short) => ({ type: 'string', ...(short && { short }) });
const chave = (short) => ({ type: 'boolean', ...(short && { short }) });
const { values: op, positionals } = parseArgs({
  args: cru[0] === 'mcp' ? ['mcp'] : cru,
  allowPositionals: true,
  options: {
    auto: chave('a'), bypass: chave(), plan: chave('p'), goal: chave('g'), model: texto('m'), effort: texto('e'), fast: chave('f'), game: chave(), dir: texto('C'), lang: texto('l'), budget: texto(), advisor: texto(), account: texto(), conversation: texto(), 'add-dir': { type: 'string', multiple: true },
    ...(cru[0] === 'bench' && OPCOES_BENCH),
    task: texto(), // só para o /schedule --os: a tarefa que o agendador do sistema chamou
    new: chave(), code: chave(), help: chave('h'), version: chave('v'),
    // Como eram em português: continuam valendo, para não quebrar o script de ninguém.
    plano: chave(), objetivo: chave('o'), modelo: texto(), esforco: texto(), rapido: chave('r'), pasta: texto(), nova: chave(), codigo: chave(), ajuda: chave(), versao: chave(),
  },
});
for (const [velho, novo] of Object.entries({ plano: 'plan', objetivo: 'goal', modelo: 'model', esforco: 'effort', rapido: 'fast', pasta: 'dir', nova: 'new', codigo: 'code', ajuda: 'help', versao: 'version' })) op[novo] ??= op[velho];
for (const n of ['auto', 'bypass', 'plan', 'goal', 'new', 'code']) op[n] ??= false;

const hub = doAmbiente(); // aberto por `newcodex hub`: o código sai do ambiente antes de qualquer comando rodar

const configurado = () => { try { return leJson(CONFIG); } catch { return {}; } }; // com defeito, quem reclama é quem precisa dela
usaIdioma(op.lang ? idiomaDe(op.lang) : configurado().idioma ?? detecta());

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
    if (resto.length > 20) linha(tr`  … mais ${resto.length - 20} linhas`, 'dim');
  },
  resultado(nome, r, chamada) {
    if (nome === 'read_file' || nome === 'update_plan') return;
    const texto = limpa(typeof r === 'string' ? r : tr`(imagem)`).trimEnd();
    const fim = chamada?.name === 'run_program' ? rodape(texto) : null;
    const linhas = fim?.saida === '' ? [] : (fim?.saida ?? texto).split('\n');
    if (fim && nome === 'erro' && linhas.length > 8) linha(`  ${linhas.shift().slice(0, 200)}`, 'red'); // o motivo vem antes do que ele imprimiu
    if (linhas.length > 8) linha(tr`  … ${linhas.length - 8} linhas acima`, 'dim');
    for (const l of linhas.slice(-8)) linha(`  ${l.slice(0, 200)}`, nome === 'erro' ? 'red' : 'dim');
    if (fim) linha(`  ${fim.frase}`, 'dim');
  },
  uso() {},
  relendo(t) { linha(`· ${t}`, 'dim'); },
  escolheu({ modelo, esforco }) { linha(tr`· automático: ${`${modelo.slug} ${esforco ?? modelo.padrao ?? ''}`.trim()}`, 'dim'); },
  decidiu(_, d) { linha(`  ${d.frase}${d.aprova ? tr` · aprovado` : d.barra ? tr` · barrado` : ''}`, 'dim'); },
  aprova: async (_, perigo) => (perigo ? 'non-interactive session: destructive or out-of-project actions, and writing a secret into a file that is not an env file, are blocked. Use a safer way or report it.'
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

/** Ter o Claude Code instalado não é ter escolhido usá-lo: a assinatura do Claude só conta com o modelo dela escolhido. */
const semConta = () => !conta().refresh_token && !openrouter.chave() && !anthropic.chave() && !(daAssinatura(op.model ?? leJson(CONFIG).modelo) && claudecode.instalado()) && !(doOpenCode(op.model ?? leJson(CONFIG).modelo) && opencode.instalado());

async function escolheModelo(avisa) {
  const config = leJson(CONFIG);
  cofre.configura(config.segredos);
  let orcamento = op.budget === undefined ? null : leOrcamento(op.budget);
  if (op.budget === undefined && config.orcamento) try { orcamento = leOrcamento(config.orcamento); } catch (e) { avisa(e.message); }
  const falhou = (e) => { avisa(tr`não consegui listar os modelos: ${e.message}`); return []; };
  const lista = (await Promise.all([conta().refresh_token ? modelos().catch(falhou) : [], anthropic.modelosDaAnthropic(), openrouter.modelosDeLa().catch(falhou), claudecode.modelosDaAssinatura(), opencode.modelosDoOpenCode()])).flat();
  const ehAuto = (v) => v?.toLowerCase() === 'auto';
  const fixo = (v) => (ehAuto(v) ? undefined : v);
  const escolher = { modelo: op.model ? ehAuto(op.model) : Boolean(config.escolher?.modelo), esforco: op.effort ? ehAuto(op.effort) : Boolean(config.escolher?.esforco) };
  const [quer, nivel] = [fixo(op.model), fixo(op.effort)];
  const slug = quer ?? config.modelo;
  if (openrouter.deLa(op.model) && !openrouter.chave()) throw new Error(tr`${op.model} é do OpenRouter. Conecte com "newcodex openrouter login".`);
  if (daAnthropic(op.model) && !anthropic.chave()) throw new Error(tr`${op.model} é da Anthropic. Conecte com "newcodex anthropic login".`);
  if (daAnthropic(op.model) && !lista.some((m) => m.slug === op.model)) { // sem o preço dele, o gasto contaria zero e o /budget em dólares nunca pararia
    throw new Error(tr`Modelo desconhecido: ${op.model}. Disponíveis: ${lista.filter((m) => daAnthropic(m.slug)).map((m) => m.slug).join(', ')}${''}`);
  }
  // A lista do provedor do seu modelo falhou: segue nele. O primeiro da lista seria de outro provedor, e cobraria em dólares sem você escolher.
  const deQuem = [[daAssinatura, true], [doOpenCode, true], [doPlano, conta().refresh_token], [openrouter.deLa, openrouter.chave()]].find(([dele]) => slug && dele(slug));
  const listaCaiu = Boolean(deQuem?.[1]) && !lista.some((m) => deQuem[0](m.slug));
  const modelo = lista.find((m) => m.slug === slug) ?? (quer || !lista.length || listaCaiu ? slug && { slug, esforcos: [] } : lista.find((m) => !daAssinatura(m.slug) && !doOpenCode(m.slug)));
  if (!modelo) throw new Error(tr`Nenhum modelo disponível para esta conta.`);
  if (escolher.modelo && !doPlano(modelo.slug)) {
    escolher.modelo = false;
    avisa(tr`O modelo automático é só para os do plano ChatGPT; seguindo com ${modelo.slug}.`);
  }
  const esforco = nivel ?? config.esforco;
  const mp = lista.find((m) => m.slug === config.planejar?.modelo);
  let conselheiro = null;
  if (op.advisor !== undefined) {
    if (op.advisor !== 'off') {
      const [quem, outro] = leModelos(op.advisor, lista);
      if (!quem || outro) throw new Error(tr`Diga um modelo só em --advisor, como modelo:esforço`);
      conselheiro = { ...quem, plano: Boolean(config.conselheiro?.plano) };
    }
  } else if (config.conselheiro) {
    const m = lista.find((x) => x.slug === config.conselheiro.modelo);
    if (m) conselheiro = { modelo: m, esforco: m.esforcos.includes(config.conselheiro.esforco) ? config.conselheiro.esforco : undefined, plano: Boolean(config.conselheiro.plano) };
    else avisa(tr`o conselheiro ${config.conselheiro.modelo} não está disponível agora; seguindo sem ele`);
  }
  const aprendido = config.aprender === false ? null : aprendidas();
  const paradas = aprendido?.poda() ?? [];
  if (paradas.length) avisa(tr`arquivei o que aprendi e não usei mais: ${paradas.join(', ')}`);
  const { skills, avisos } = descobre({ desativadas: config.skillsDesligadas, aprendidas: aprendido ? Object.values(aprendido.dirs) : [], embutidas: [GUIA] });
  avisos.forEach(avisa);
  guarda.ligada = config.pacotes !== false;
  Object.assign(gerador, config.gerador);
  tocador.comAgente = Boolean(config.musicaComAgente);
  const hooks = new Hooks();
  hooks.avisos.forEach(avisa);
  const novos = hooks.pendentes.length;
  if (novos) avisa(tr`Há ${novos === 1 ? tr`um hook` : tr`${novos} hooks`} (comandos que rodam sozinhos) neste projeto esperando a sua aprovação. Nada disso roda até lá: abra "newcodex" e use /hooks para ver o que é e decidir.`);
  return {
    lista, modelo, esforco: !escolher.esforco && (nivel || modelo.esforcos.includes(esforco)) ? esforco : undefined, escolher,
    planejar: mp && { modelo: mp, esforco: mp.esforcos.includes(config.planejar.esforco) ? config.planejar.esforco : undefined },
    conselheiro, destinos: config.destinos, convidados: listaDeConvidados(config.convidados),
    especial: op.game ? 'game' : especialDe(config.especial),
    decidir: config.decidir, planejando: op.plan, agentes: config.agentes, desativadas: config.skillsDesligadas,
    extras: { ...(hub && { hub }), skills, aprendidas: aprendido, memoria: config.memoria === false ? null : memoria(), hooks, lsp: config.lsp === false ? { enabled: false } : config.lsp ?? {}, debug: config.debug ?? {} },
    orcamento, rapido: op.fast ?? config.rapido, limite: config.limite, compactar: config.compactar, tema: config.tema, imagens: config.imagens, painel: config.painel, detalhes: config.detalhes, horas: config.horas, escolhas: config.escolhas, relato: config.relato, bichinho: config.bichinho, sugerir: config.sugerir,
  };
}

const deOnde = process.cwd(); // o --add-dir é a partir de onde você escreveu, e não da pasta do -C
/** As pastas do --add-dir, conferidas. Uma que não serve para tudo: seguir sem ela faria o agente trabalhar pela metade. */
const pastasPedidas = () => (op['add-dir'] ?? []).reduce((tem, p) => [...tem, examina(p, { base: deOnde, tem })], []);

async function exec(pedido, pastas) {
  if (!pedido || pedido === '-') pedido = await leTudo(process.stdin);
  if (!pedido.trim()) throw new Error(tr`Faltou o pedido. Ex.: newcodex exec "explique este projeto"`);
  if (semConta()) throw new Error(tr`Você não está conectado. Rode "newcodex login" (ChatGPT), "newcodex anthropic login" ou "newcodex openrouter login".`);
  const controle = new AbortController();
  process.on('SIGINT', () => controle.abort());
  pastas ??= pastasPedidas();
  const escolha = await escolheModelo(ui.aviso);
  vizinhos.abre().forEach(ui.aviso);
  const central = centralMcp({}, ui.aviso);
  const mcp = await central.liga();
  mcp.avisos.forEach(ui.aviso);
  for (const p of central.pendentes()) ui.aviso(tr`o servidor MCP "${p.nome}" deste projeto não foi aprovado e ficou de fora; abra "newcodex" e use /mcp`);
  const sessao = new Sessao({ extras: escolha.extras, pastas });
  vizinhos.abreOutras(pastas.map((p) => p.real)).forEach(ui.aviso);
  const convidado = !op.goal && paraQuem(pedido.trim(), Object.keys(escolha.convidados)); // "@claude ...": fala com ele, sem chamar o modelo; um objetivo é com o modelo
  const objetivo = op.goal ? comPrazo(pedido.trim()) : undefined;
  if (objetivo) pedido = objetivo.texto;
  let comentarios;
  // Aqui não há a quem perguntar: escolher o conselheiro já foi dizer que sim. O aviso sai antes de qualquer envio, e não vai para a configuração.
  const destinos = new Destinos(escolha.destinos);
  const novos = escolha.conselheiro ? destinos.novos([escolha.conselheiro.modelo], escolha.modelo) : [];
  if (novos.length) ui.aviso(tr`com o conselheiro ${nomeDe(escolha.conselheiro)}, o seu código também vai para ${novos.map(nomeDoDestino).join('; ')}`);
  destinos.aceita(novos);
  try {
    await sessao.turno(pedido, { ...escolha, ...(convidado && { convidado: { ...convidado, podeEditar: !op.plan } }), esforco: escolha.escolher.esforco ? escolha.esforco : esforcoDe(escolha.especial, escolha.modelo, escolha.esforco), esforcoFixo: escolha.esforco,
      planejar: escolha.planejar && { ...escolha.planejar, esforco: esforcoDe(escolha.especial, escolha.planejar.modelo, escolha.planejar.esforco) }, destinos, escolher: { ...escolha.escolher, lista: escolha.lista }, decidir: juizDe(escolha.decidir), objetivo, mcp, ui, orcamento: () => escolha.orcamento, auto: () => op.auto, bypass: () => op.bypass, sinal: controle.signal });
    comentarios = await sessao.comentarios(sessao.turnos.at(-1)); // antes do fecha(), que apaga as fotos
  } finally {
    try { const originais = sessao.travas.guardaOriginais(); if (originais) ui.aviso(tr`os arquivos protegidos pelas suas regras, como estavam antes, ficaram em ${originais} por 7 dias`); } catch (e) { ui.aviso(e.message); }
    await sessao.hooks?.encerra('other');
    sessao.fecha(); // conexão ou servidor MCP aberto não deixaria o programa terminar
    mcp.fecha();
  }
  const v = sessao.turnos.at(-1)?.veredito;
  if (v) linha(tr`\n· conferência: ${{ done: tr`objetivo cumprido`, blocked: tr`depende de você`, prazo: tr`o prazo acabou`, orcamento: tr`o limite de gasto acabou`, missing: tr`ficou faltando` }[v.estado]}${v.itens && v.estado !== 'done' ? `\n${limpa(v.itens)}` : ''}`, v.estado === 'done' ? 'green' : 'yellow');
  if ((v && v.estado !== 'done') || sessao.turnos.at(-1)?.conta.encerrou) process.exitCode = 2; // para um script saber que não terminou
  if (sessao.turnos.at(-1)?.convidadoFalhou) process.exitCode = 1;
  for (const p of sessao.turnos.at(-1)?.prova ?? []) linha(`${{ ok: '✓', erro: '✗' }[p.tom] ?? '!'} ${limpa(p.texto)}`, { ok: 'green', erro: 'red', aviso: 'yellow' }[p.tom]);
  // Aqui não há /choices nem /verify para abrir: sai tudo.
  const { escolhas = [], relato } = sessao.turnos.at(-1) ?? {};
  for (const t of porExtenso(escolhas)) linha(`  · ${limpa(t)}`, 'dim');
  for (const x of relato?.itens.slice(1) ?? []) linha(`  · ${limpa(fraseDoRelato(x))}`, 'dim');
  if (notavel(comentarios)) linha(`· ${frase(comentarios)}`, 'dim');
  const g = sessao.gasto;
  linha(tr`\n· ${g.pedidos} chamadas, ${g.entrada} tokens enviados (${g.entrada - g.cache} fora do cache), ${g.saida} gerados${g.dolares ? tr`, ${openrouter.dolar(g.dolares)} em modelos pagos por uso` : ''}`, 'dim');
  process.stdout.write(`${semCitacao(final).trim()}\n`);
}

/** newcodex openrouter [login|logout] */
async function comandoOpenRouter(acao) {
  if (acao === 'login') {
    const pedeCodigo = async (url) => {
      const rl = createInterface({ input: process.stdin, output: process.stdout });
      try { return await rl.question(tr`Abra este endereço em qualquer navegador e autorize:\n${url}\n\nCódigo que a página mostrar: `); } finally { rl.close(); }
    };
    await openrouter.entra({ avisa: console.log, ...(op.code && { pedeCodigo }) });
    return console.log(tr`OpenRouter conectado. Os modelos de lá estão em /model, e o ${JUIZ} passa a julgar os comandos de shell (/decisions muda).\nLimite e revogação: ${openrouter.paginas().ajustes}`);
  }
  if (!openrouter.chave()) return console.log(tr`OpenRouter não conectado. Rode "newcodex openrouter login".`);
  if (acao === 'logout') return console.log(tr`Chave apagada deste computador. Para revogar de vez, apague-a também em ${openrouter.sai()}`);
  if (acao) throw new Error(tr`Não conheço "openrouter ${acao}". Use login, logout ou nada, para ver o gasto.`);
  console.log(openrouter.resumoDoGasto(await openrouter.situacao()));
}

/** Lê uma chave sem mostrá-la na tela. Por um pipe, lê o que vier. */
async function leChave(pergunta) {
  if (!process.stdin.isTTY) return leTudo(process.stdin);
  process.stderr.write(pergunta);
  const rl = createInterface({ input: process.stdin, output: new Writable({ write(_, __, ok) { ok(); } }), terminal: true });
  try { return await rl.question(''); } finally { rl.close(); process.stderr.write('\n'); }
}

/** newcodex acp: quem fala do outro lado é um editor. Na saída padrão só pode ir o protocolo. */
async function editor() {
  console.log = console.error;
  const { Servidor } = await import('./acp/servidor.mjs');
  const servidor = new Servidor({
    manda: (t) => process.stdout.write(t),
    prepara: async () => {
      if (semConta()) throw new Error(tr`Você não está conectado. Rode "newcodex login" (ChatGPT), "newcodex anthropic login" ou "newcodex openrouter login".`);
      const escolha = await escolheModelo((t) => console.error(limpa(t)));
      vizinhos.abre().forEach((t) => console.error(limpa(t)));
      return { ...escolha, esforco: escolha.escolher.esforco ? undefined : esforcoDe(escolha.especial, escolha.modelo, escolha.esforco), decidir: juizDe(escolha.decidir), destinos: new Destinos(escolha.destinos) };
    },
    liga: () => centralMcp({}, (t) => console.error(limpa(t))).liga(),
  });
  process.stdin.on('data', (d) => servidor.recebe(d)).on('end', () => { servidor.fecha(); process.exit(0); });
}

/** newcodex anthropic [login|logout] */
async function comandoAnthropic(acao) {
  if (acao === 'login') {
    const pode = await anthropic.conecta(await leChave(tr`Crie uma chave em ${anthropic.CHAVES}\nCole aqui (ela não aparece): `));
    return console.log(tr`Anthropic conectada. Em /model: ${pode.join(', ')}. O uso é cobrado na sua conta do Claude Console; /budget $2 põe um limite por pedido.`);
  }
  if (acao === 'logout') {
    anthropic.sai();
    return console.log([tr`Chave apagada deste computador. Para revogar de vez, apague-a também em ${anthropic.CHAVES}`, anthropic.chave() && tr`A variável ANTHROPIC_API_KEY continua definida, e o NewCodex vai usá-la.`].filter(Boolean).join('\n'));
  }
  if (acao) throw new Error(tr`Não conheço "anthropic ${acao}". Use login, logout ou nada, para ver se está conectada.`);
  if (!anthropic.chave()) return console.log(tr`Anthropic não conectada. Rode "newcodex anthropic login".`);
  console.log(tr`Anthropic conectada${anthropic.doAmbiente() ? tr` pela variável ANTHROPIC_API_KEY` : ''}: ${anthropic.modelosDaAnthropic().map((m) => `${m.slug} (${m.preco})`).join(', ')}. Gasto e créditos: ${anthropic.CONSOLE}/usage`);
}

async function conversa(primeiro, { retomar = false, refazer = false, avisos }) {
  const antes = configurado();
  const pastas = pastasPedidas();
  const salva = (campos) => gravaJson(CONFIG, { ...leJson(CONFIG), ...campos });
  let escolha;
  const prepara = async () => { avisos.length = quantos; escolha = await escolheModelo((t) => avisos.push(t)); };
  const quantos = avisos.length;
  if (refazer || precisaDeBoasVindas()) {
    if (!(await recebe({ salva, prepara }))) return process.exit(0); // desistiu no meio: a próxima vez começa daqui
  } else {
    await prepara();
    if (!antes.idioma && antes.modelo) { // já usava quando os comandos eram em português
      salva({ idioma: idioma() });
      avisos.push(tr`Os comandos agora são em inglês: /undo, /compact, /model… Digite / para ver a lista; os nomes antigos ainda funcionam. /language troca o idioma da tela.`);
    }
  }
  const de = process.env.NEWCODEX_ATUALIZADO;
  delete process.env.NEWCODEX_ATUALIZADO; // não passa para os comandos que o agente rodar
  let tui; // a central só o usa depois de aberto
  const central = centralMcp({ pergunta: (...a) => tui.perguntaMcp(...a), andamento: (nome, t) => tui.avisa(`${nome}: ${limpa(t)}`) }, (t) => tui.poe('aviso', t));
  tui = new Tui({ ...escolha, pastas, central, mcp: central.liga(), auto: op.auto, bypass: op.bypass, salva });
  avisos.push(...vizinhos.abre());
  tui.abre({ primeiro, retomar });
  if (de) {
    const mudou = novidades(de);
    tui.poe('info', mudou ? tr`NewCodex atualizado: ${limpa(de)} → ${versaoDaqui()}. O que mudou (também em /news):` : tr`NewCodex atualizado: ${limpa(de)} → ${versaoDaqui()}. O que mudou: https://github.com/viniciusdev772/newcodex/commits/main`);
    if (mudou) tui.poe('texto', mudou);
  }
  for (const t of avisos) tui.poe('aviso', t);
}

async function principal() {
  if (op.help && positionals[0] !== 'bench') return console.log(AJUDA());
  if (op.version) return console.log(VERSAO);
  const [cmd, ...resto] = positionals;
  const avisos = [];
  const portatil = Boolean(process.env.NEWCODEX_PORTATIL); // o lançador do newcodex.exe avisa por aqui
  delete process.env.NEWCODEX_PORTATIL; // não passa para os comandos que o agente rodar
  // Só ao abrir a conversa: um script com `exec` não pode mudar de versão no meio. E antes do chdir, que a versão nova refaz.
  if (!hub && process.stdin.isTTY && process.stdout.isTTY && !['login', 'logout', 'openrouter', 'anthropic', 'acp', 'mcp', 'exec', 'bench'].includes(cmd)) {
    const { atualizar } = leJson(CONFIG);
    const codigo = await atualiza(cru, { liga: atualizar !== false, main: atualizar === 'main', portatil, avisa: (t, agora) => (agora ? console.log(t) : avisos.push(t)) });
    if (codigo !== undefined) process.exit(codigo);
  }
  if (cmd === 'exec' && op.task) {
    limpaVelhos();
    return executa(op.task, (t) => {
      usaConta(qual({ pedida: op.account })); // a da pasta da tarefa, onde já estamos
      Object.assign(op, { auto: t.auto, bypass: false, budget: t.orcamento ?? 'off', goal: Boolean(t.objetivo) });
      return exec(`${t.objetivo?.ms ? `${t.objetivo.ms / 60_000}min ` : ''}${t.texto}`, t.pastas);
    });
  }
  if (op.conversation !== undefined) {
    if (cmd !== 'resume') throw new Error(tr`--conversation vai com resume: newcodex resume --conversation <id>`);
    const c = conversas({ todas: true }).find((x) => x.id === op.conversation);
    if (!c) throw new Error(tr`Não achei a conversa ${limpa(op.conversation)}. Dentro do NewCodex, /resume all mostra todas.`);
    if (!fs.existsSync(c.pasta)) throw new Error(tr`A pasta desta conversa não existe mais: ${limpa(c.pasta)}`);
    op.dir = c.pasta;
    op.account ??= contas().find((x) => x.id === c.conta)?.nome;
  }
  if (op.dir) process.chdir(op.dir);
  if (process.platform === 'win32' && process.cwd().includes('~')) {
    // A mesma pasta tem dois nomes no Windows (RUNNER~1 e runneradmin). O Git responde com o longo: com o curto aqui, os caminhos não se encontram.
    try { const longo = fs.realpathSync.native(process.cwd()); if (!longo.startsWith('\\\\')) process.chdir(longo); } catch { /* fica o nome que veio */ }
  }
  limpaVelhos();
  if (cmd === 'login' && op.account !== undefined) {
    const { email, nova, repetida } = await entraNaConta(op.account, { nova: op.new });
    console.log(tr`Conta "${op.account}" conectada como ${email}. Uso do plano: https://chatgpt.com/settings/usage`);
    if (repetida) console.log(tr`É o mesmo e-mail da conta "${repetida}". Se queria outra, saia do ChatGPT no navegador e rode "newcodex login --new --account ${op.account}".`);
    if (nova) console.log(tr`Para usar: "newcodex --account ${op.account}" uma vez, ou, dentro do NewCodex, /account use ${op.account} here para esta pasta abrir sempre com ela.`);
    return;
  }
  if (cmd === 'hub') for (const t of avisos) console.log(t); // o da versão nova: as janelas não procuram outra vez
  if (cmd === 'hub') return (await import('./hub/hub.mjs')).comandoHub(resto[0], [...['account', 'model', 'effort', 'budget', 'advisor'].filter((n) => op[n] !== undefined).map((n) => `--${n}=${op[n]}`), ...['auto', 'bypass', 'plan', 'fast', 'game'].filter((n) => op[n]).map((n) => `--${n}`)]); // o que você pediu aqui vale em cada janela
  usaConta(qual({ pedida: op.account }));
  if (cmd === 'login') return console.log(tr`Conectado como ${await login({ nova: op.new })}. Uso do plano: https://chatgpt.com/settings/usage`);
  if (cmd === 'logout') {
    return console.log(await logout() ? tr`Você saiu da conta.`
      : tr`Você saiu neste computador, mas a OpenAI não confirmou a revogação. Desconecte o app nas configurações do ChatGPT.`);
  }
  if (cmd === 'openrouter') return comandoOpenRouter(resto[0]);
  if (cmd === 'anthropic') return comandoAnthropic(resto[0]);
  if (cmd === 'bench') {
    return comandoBench(resto, op, { prepara: () => {
      if (semConta()) throw new Error(tr`Você não está conectado. Rode "newcodex login" (ChatGPT), "newcodex anthropic login" ou "newcodex openrouter login".`);
      return escolheModelo(ui.aviso);
    } });
  }
  if (cmd === 'mcp') {
    return comandoMcp(cru.slice(1), {
      le: () => leJson(CONFIG).mcp, grava: (mcp) => gravaJson(CONFIG, { ...leJson(CONFIG), mcp }), autoriza: autorizador({ avisa: console.log }), escreve: console.log,
    });
  }
  if (cmd === 'acp') return editor();
  if (cmd === 'exec') return exec(resto.join(' '));
  if (!process.stdin.isTTY || !process.stdout.isTTY) return exec(positionals.join(' '));
  if (cmd === 'resume') return conversa(resto.join(' '), { retomar: op.conversation ?? true, avisos });
  if (cmd === 'setup') return conversa(resto.join(' '), { refazer: true, avisos });
  return conversa(positionals.join(' '), { avisos });
}

principal().catch((e) => {
  anotaFalha(e);
  console.error(styleText('red', tr`Erro: ${limpa(e.message)}`, { stream: process.stderr }));
  process.exit(1);
});
