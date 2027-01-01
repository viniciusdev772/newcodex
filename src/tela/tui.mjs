// Interface de tela cheia: conversa com rolagem, painel de edições, visualizador de diff e caixa de texto.
import { stripVTControlCharacters } from 'node:util';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { Sessao } from '../agente/agente.mjs';
import { textoDe, transcreve } from '../agente/compacta.mjs';
import { JUIZ, juizDe } from '../agente/decide.mjs';
import { comecou, leve } from '../agente/escolha.mjs';
import { leModelos } from '../agente/bench.mjs';
import * as melhor from '../agente/melhor.mjs';
import { Destinos, nomeDe as nomeDoModelo, nomeDoDestino } from '../agente/conselheiro.mjs';
import * as escolhas from '../agente/escolhas.mjs';
import { frase as fraseDoRelato, pedidoDeCorrigir } from '../agente/relato.mjs';
import { ESPECIAIS, afinadoPara, esforcoDe, especialDe } from '../agente/especial.mjs';
import { comPrazo } from '../agente/objetivo.mjs';
import { listaDe, notavel } from '../agente/comentarios.mjs';
import { Conta, escreveOrcamento, leOrcamento, mostraOrcamento, semDolar } from '../agente/orcamento.mjs';
import * as mutantes from '../agente/mutantes.mjs';
import { pecas } from '../agente/pecas.mjs';
import { pergunta, semPerguntas } from '../agente/permissao.mjs';
import { escreve as escreveOrigem, leAlvo, origem } from '../agente/origem.mjs';
import { ENXUGAR, EXPLICAR, INICIAR, PERGUNTAR, REVISAR } from '../agente/prompts.mjs';
import { comentario } from '../agente/revisao.mjs';
import { mascarado } from '../agente/prova.mjs';
import { CONSERTAR, REVISORES, leConserto, lePedido as leRevisao, revisou } from '../agente/revisores.mjs';
import * as regressao from '../agente/regressao.mjs';
import { comSeus, mudaTarefas } from '../agente/tarefas.mjs';
import { EH_IMAGEM, ETIQUETA, NOTA, areaDeTransferencia, copiaTexto, imagensNo, parte, pedidoDe, prepara as preparaImagem } from '../ferramentas/colar.mjs';
import { cofre } from '../ferramentas/cofre.mjs';
import { FERRAMENTAS, limpa, listaArquivos, perigoso, resume, semCitacao, shell } from '../ferramentas/ferramentas.mjs';
import { contemPastaPessoal } from '../ferramentas/fotos.mjs';
import { abreOutras } from '../ferramentas/vizinhos.mjs';
import { comHoras, dia, hora, lugares, mesmoDia } from '../agente/horas.mjs';
import { MODELO_DE_IMAGEM, abre, destino, ehImagem, figura, gerador, imagemDa, sixel } from '../ferramentas/imagem.mjs';
import { Tela as Janela } from '../ferramentas/janela.mjs';
import { descricaoDe } from '../ferramentas/skills.mjs';
import { doEvento } from '../ferramentas/terminal.mjs';
import { sixelDeVerdade } from '../ferramentas/mosaico.mjs';
import { guarda } from '../ferramentas/registros.mjs';
import { comandoDe, resumoHook, temDeChamada } from '../hooks/hooks-config.mjs';
import { anota as anotaFalha, apagaFalhas, falhas, relatorio } from '../falhas.mjs';
import { novidades } from '../novidades.mjs';
import { resumo as resumoMcp } from '../mcp/mcp-config.mjs';
import * as loja from '../mcp/mcp-loja.mjs';
import { ehDeHook } from '../hooks/nomes.mjs';
import { abreNavegador } from '../mcp/mcp-login.mjs';
import { IDIOMAS, idioma, local, mil, porIdioma, tr, usaIdioma } from '../idioma.mjs';
import { ehDeAgente, semCabecalho } from '../hooks/nomes.mjs';
import { contaEmUso } from '../provedores/auth.mjs';
import { descreve, leNovo, mensagemPara, paraQuem } from '../acp/convidados.mjs';
import * as claudecode from '../provedores/claudecode.mjs';
import { acha } from '../acp/processo.mjs';
import { RODADAS, lePedido as leDebate } from '../acp/debate.mjs';
import * as anthropic from '../provedores/anthropic.mjs';
import * as opencode from '../provedores/opencode.mjs';
import { daAnthropic, daAssinatura, doOpenCode, doPlano, porUso } from '../provedores/qual.mjs';
import * as openrouter from '../provedores/openrouter.mjs';
import { usoDeTudo } from '../provedores/uso.mjs';
import { AgendaNaTela } from './agenda-tela.mjs';
import { comandoRegras, ofereceVolta } from './regras-tela.mjs';
import { achaSkills } from './skills-tela.mjs';
import { ABAS, contador, conteudo, nomeDoEstado } from './abas.mjs';
import { CABE_HORA, GIRO, agrupa, comHora, contagem, marca, monta, parcial, rodape, separador, tempo, titulo } from './blocos.mjs';
import { linguaDe, prepara, realcaDiff } from './cores.mjs';
import { COMANDOS, TECLAS, canonico, palavra } from './comandos.mjs';
import { Bichinho, LARGO, cabe } from './bichinho.mjs';
import { questionario } from './questionario.mjs';
import { ContasNaTela } from './contas-tela.mjs';
import * as estante from './estante-tela.mjs';
import { menuGitHub } from './github-tela.mjs';
import { comandoMusica } from './musica-tela.mjs';
import { tocador } from '../ferramentas/musica.mjs';
import * as estruturaNaTela from './estrutura-tela.mjs';
import { depoisDoCheck, ensaiaMerge, podaPedido, testesDeAntes } from './copias-tela.mjs';
import { Decodificador, Editor } from './entrada.mjs';
import { ABERTURA, BRILHO, FECHAMENTO, Jogo, PLAQUINHA, VIRADA, abertura, cabeAbertura, chave, corDoModo, escreve, fechamento, mini, mudou, plaquinha } from './jogo-tela.mjs';
import { Tela } from './tela.mjs';
import { COR, colunas, ehClaro, encurta, encurtaCaminho, fatiaLinha, largura, larguraLinha, leDiff, markdown, pinta, quebra, tema } from './texto.mjs';

const PORQUE = porIdioma(() => ({ curto: tr`à vista: tem menos de 12 caracteres`, exemplo: tr`à vista: está também no .env.example`, codigo: tr`à vista: o mesmo texto está no código do projeto`,
  endereco: tr`à vista: endereço sem senha nem chave`, config: tr`à vista: número, caminho ou referência`, voce: tr`à vista: você liberou` }));
const ESTADO_MCP = porIdioma(() => ({ ligado: tr`ligado`, login: tr`precisa entrar`, falhou: tr`falhou`, desligado: tr`desligado` }));
const USO = 'https://chatgpt.com/settings/usage';
const SAI_DO_TERMINAL = ['ctrl+}', 'ctrl+]', 'f3']; // Ctrl+] chega com um nome ou outro, conforme o terminal; os programas quase nunca usam
const linhaDe = (t) => limpa(t.slice(0, 400)).replace(/\s+/g, ' ').trim();
const TODAS = new RegExp(ETIQUETA.source, 'g');
/** Os trechos com as letras de `de` a `ate` na cor da seleção. */
const destaca = (spans, de, ate) => {
  let p = 0;
  return spans.flatMap(([t, e]) => {
    const [a, b] = [de - p, ate - p].map((n) => Math.max(0, Math.min(t.length, n)));
    p += t.length;
    return a < b ? [[t.slice(0, a), e], [t.slice(a, b), COR.selecao], [t.slice(b), e]] : [[t, e]];
  });
};

export class Tui {
  blocos = [];
  edicoes = [];
  plano = null;
  fila = [];
  editor = new Editor();
  topo = null; // primeira linha visível, ou null para acompanhar o fim
  tudoAberto = false;
  controle = null;
  menu = null;
  visor = null;
  guia = null; // { passos, i } do /diff guide
  cliques = [];
  mapa = []; // por linha da tela: o texto que dá para selecionar
  selecao = null; // { de, ate } em coordenadas da tela, enquanto o botão está apertado
  recado = null; // aviso curto e passageiro na linha de atividade
  conversas = new Map(); // subagentes: nome -> { agente, blocos, fase }
  equipe = null;
  vendo = null; // conversa de agente aberta na tela, ou null para a principal
  aba = 'conversa';
  digitando = null; // o terminal que está recebendo o seu teclado, na aba Terminais
  topoAba = 0; // primeira linha visível de uma aba que não é a conversa
  planejando = false;
  decidindoPlano = false; // o plano está pronto, esperando você escolher como seguir
  ouvintes = new Set(); // perguntas abertas, que uma permissão nova pode dispensar
  assentando = null; // relógio: a permissão escolhida no atalho ainda não vale
  propostas = []; // o que você talvez peça agora
  iProp = 0;
  colados = new Map(); // etiqueta -> imagem ou { texto }. Vale a sessão toda: a etiqueta pode voltar pela seta para cima ou pelo /undo
  nColados = 0;
  colando = new Set(); // leituras em andamento
  arquivos = []; // para completar @nome
  agendaNaTela = new AgendaNaTela(this); // /queue e /schedule
  contasNaTela = new ContasNaTela(this); // /account
  enviando = false; // um pedido em andamento, até as contas dele fecharem
  daAgenda = null; // o pedido em andamento, se veio de lá

  /**
   * `limite` é o contexto escolhido em /context. `mcp` é uma promessa e `central` liga, aprova e importa servidores.
   * `planejar` é { modelo, esforco } do modo plano; `escolher`, { modelo, esforco }, o que está em automático; `extras` é { skills, memoria }.
   */
  constructor({ lista, modelo, esforco, compactar, limite, rapido, mcp, central, auto, bypass = false, salva, planejar, planejando = false, agentes, extras = {}, desativadas = [], sugerir = true, decidir, tema: cores = 'auto', imagens = 'auto', painel = false, detalhes = false, orcamento = null, escolher = {}, pastas = [], horas = false, conselheiro = null, destinos = [], bichinho, escolhas = false, relato = false, especial = null, convidados = {} }) {
    this.destinos = new Destinos(destinos, (aceitos) => this.salva({ destinos: aceitos }));
    this.bichinho = new Bichinho({ salvo: bichinho, mudou: () => this.pede() }); // /buddy
    Object.assign(this, { escolhas, relato, conselheiro, pastas, horas, orcamento, escolher, base: modelo, sugerir, decidir, imagens, painel, lista, modelo, esforco, compactar, limite, rapido, mcp, central, auto, bypass, salva, planejar, planejando, agentes, extras, desativadas, cores, tudoAberto: detalhes });
    this.convidados = convidados; // os do /agent
    this.especial = especialDe(especial); // o modo especializado: 'game' ou null
    this.jogo = new Jogo(); // o que se mexe na tela com ele
    this.jogo.ligado = this.especial === 'game';
    tema(cores === 'claro');
    this.tela = new Tela();
    this.decodificador = new Decodificador();
    this.pasta = process.cwd().replace(os.homedir(), '~');
  }

  // ---------- ciclo de vida ----------

  /** `retomar`: a última conversa da pasta, ou a do id dado. */
  abre({ primeiro, retomar } = {}) {
    const encerra = (e) => { this.tela.sai(); anotaFalha(e, 'fechou'); console.error(e); process.exit(1); };
    process.on('uncaughtException', encerra); // sem isto o erro sumiria junto com a tela alternativa
    process.on('exit', () => {
      this.tela.sai();
      if (process.stdin.isTTY) process.stdin.setRawMode(false);
      this.sessao?.fecha();
      this.ligados?.fecha();
      if (this.sessao?.historico.length) console.log(tr`Para continuar esta conversa: newcodex resume`);
    });
    for (const s of ['SIGTERM', 'SIGHUP']) process.on(s, () => this.sai()); // devolve o terminal como estava
    this.tela.entra();
    process.stdin.setRawMode(true);
    process.stdin.setEncoding('utf8').on('data', (d) => this.recebe(d)).on('end', () => this.sai());
    process.stdout.on('resize', () => { this.tela.limpa(); this.pede(); });
    const daPasta = retomar ? Sessao.lista() : [];
    const pedida = typeof retomar === 'string';
    const ultima = daPasta.find((s) => (pedida ? s.id === retomar : s.conta === contaEmUso().id));
    if (ultima) this.retoma(ultima.id);
    else {
      this.troca(new Sessao({ extras: this.extras, pastas: this.pastas }));
      if (retomar) this.poe('aviso', tr`Nenhuma conversa anterior nesta pasta; começando uma nova.`);
    }
    if (!pedida && daPasta.length && daPasta[0] !== ultima) this.poe('aviso', tr`A conversa mais nova desta pasta é de outra conta (${this.contasNaTela.de(daPasta[0].conta)}). /resume abre.`);
    if (contemPastaPessoal(process.cwd())) {
      this.poe('info', tr`Esta é a sua pasta pessoal: aqui o /undo cobre o que o agente editar, mas não o que um comando mudar. Na pasta do projeto (newcodex -C pasta) ele cobre tudo, e o agente acha o código sozinho.`);
    }
    this.usaMcp(this.mcp);
    if (this.extras.hub) {
      this.extras.hub.aoParar = (quem) => this.paraPor(quem);
      this.extras.hub.escuta();
      setInterval(() => this.hubAnda(), 300).unref();
    }
    setTimeout(prepara, 500).unref(); // cores de sintaxe: carrega enquanto você digita
    this.pede();
    this.agendaNaTela.abre(Boolean(primeiro));
    if (primeiro) this.envia(primeiro);
  }

  /** `newcodex hub`: com a tela parada, a mensagem de um agente ligado começa um pedido. No meio do trabalho, ela entra pelos recados. */
  hubAnda() {
    const { hub } = this.extras;
    hub.conta({ trabalhando: Boolean(this.controle), menu: Boolean(this.menu) });
    if (this.controle || this.enviando || this.saindo || this.menu || this.fila.length) return;
    const m = hub.pega();
    if (m) return this.envia(m);
    if (!hub.presa()) return;
    this.poe('aviso', tr`Mensagem de outro agente à espera, porque você interrompeu. Ela segue quando você escrever.`);
    this.pede();
  }

  /** Outro agente do hub interrompeu este. Não é o Esc da pessoa: as próximas mensagens continuam chegando. */
  paraPor(quem) {
    if (!this.controle) return;
    this.paradoPor = quem;
    this.controle.abort();
  }

  /** Passa a usar o conjunto de servidores que esta promessa trouxer. */
  async usaMcp(promessa) {
    if (!promessa) return;
    this.mcp = promessa;
    const m = await promessa;
    if (this.mcp !== promessa) return m.fecha(); // já pediram outra ligação no meio
    this.ligados?.fecha();
    this.ligados = m;
    m.aoMudar = () => this.pede();
    m.avisos.forEach((t) => this.poe('aviso', t));
    if (m.resumo.length) this.poe('info', tr`MCP ligado. ${m.resumo.join(' · ')}`);
    const n = this.central?.pendentes().length;
    if (n) this.poe('aviso', tr`Este projeto traz ${n === 1 ? tr`um servidor MCP` : tr`${n} servidores MCP`} que você ainda não aprovou. Nada dele rodou. /mcp mostra o que é e decide.`);
  }

  /** Fecha o programa, depois dos hooks de fim de conversa, que têm prazo curto. Pedir de novo não espera por eles. */
  async sai() {
    if (!this.saindo && this.sessao?.hooks?.tem('SessionEnd')) {
      this.saindo = true;
      this.avisa(tr`Fechando…`);
      await this.sessao.hooks.encerra('prompt_input_exit').catch(() => {});
    }
    process.exit(0);
  }

  /** `origem` diz aos hooks como esta conversa começou, e com isso por que a anterior acabou. */
  troca(sessao, origem = 'startup') {
    this.esqueceProposta();
    this.jogo.para();
    // No automático, cada conversa parte do modelo que você tinha, e a retomada segue com o que foi escolhido nela.
    if (this.escolher.modelo) this.modelo = this.lista.find((m) => m.slug === sessao.modeloAuto) ?? this.base;
    // Esforço que você fixou e a conversa retomada não aceita; numa nova, a escolha só considera modelos que o aceitam.
    if (this.escolher.esforco || (this.escolher.modelo && comecou(sessao.historico) && !this.modelo.esforcos?.includes(this.esforco))) this.esforco = undefined;
    this.sessao?.hooks?.encerra(origem === 'startup' ? 'other' : origem);
    this.sessao?.fecha();
    Object.assign(this, { sessao, blocos: [], edicoes: [], plano: null, topo: null, visor: null, guia: null, avisou272: false, avisouClaude: false, conversas: new Map(), equipe: null, vendo: null, aba: 'conversa', topoAba: 0 });
    sessao.fotos.tira().catch(() => {}); // a primeira foto é a demorada: adianta enquanto você digita
    if (doPlano(this.modelo.slug)) sessao.fio?.adianta(); // e a conexão também: a primeira resposta não espera por ela
    this.listaArquivos();
    this.contaPastas();
    sessao.hooks?.comeca(origem, { modelo: this.modelo, esforco: this.esforcoAgora, ui: this.ui, planejando: this.planejando, auto: () => this.auto, bypass: () => this.bypass });
  }

  /** Quem mais está aberto nas pastas acrescentadas a esta conversa, e o registro de que ela está nelas. */
  contaPastas() { for (const t of abreOutras((this.sessao.pastas ?? []).map((p) => p.real))) this.poe('aviso', t); }

  /** Pastas que a conversa retomada tinha e que já não são as que você aprovou: nada delas vale até você dizer que sim. */
  perguntaPastas([m, ...resto] = this.sessao.pastasMudadas ?? []) {
    if (!m) return;
    const segue = () => { this.menu = null; this.perguntaPastas(resto); this.pede(); };
    if (!m.nova) { this.poe('aviso', tr`Uma pasta desta conversa ficou de fora: ${m.motivo}`); return segue(); }
    const poe = () => this.poePasta(m.pasta).catch((e) => this.poe('erro', e.message));
    if (semPerguntas(this.permissao)) return void poe().then(segue);
    this.menu = {
      titulo: tr`${m.motivo}. Acrescentar assim mesmo?`, cor: COR.aviso, rodape: tr`Enter escolhe · Esc deixa de fora`, i: 0, desde: Date.now(), fecha: true, desistiu: segue,
      itens: [{ rotulo: tr`Não, deixar de fora`, valor: false }, { rotulo: tr`Sim, acrescentar`, detalhe: tr`ler e editar lá passa a ser como no projeto`, valor: true }],
      escolhe: async (x) => { if (x.valor) await poe(); segue(); },
    };
    this.pede();
  }

  async poePasta(texto) {
    const { pasta } = await this.sessao.poePasta(texto);
    this.poe('info', tr`${pasta} faz parte desta conversa: ler, editar, buscar, @ e /undo valem lá como no projeto. Comandos continuam começando em ${process.cwd()}. Skills, hooks e MCP daquela pasta não são carregados. /add-dir mostra e tira.`);
    this.contaPastas();
    this.listaArquivos();
  }

  /** /add-dir: com um caminho, acrescenta; sozinho, a lista, de onde se tira. */
  menuPastas(arg, escolhe) {
    if (arg) return this.poePasta(arg);
    const { pastas } = this.sessao;
    if (!pastas.length) return this.poe('info', tr`Nenhuma pasta além de ${process.cwd()}. /add-dir ../api acrescenta outra; --add-dir faz o mesmo ao abrir.`);
    return escolhe(tr`Pastas acrescentadas`, pastas.map((p) => ({ rotulo: p.pasta, detalhe: tr`Enter tira da conversa`, valor: p.pasta })), 0, async (pasta) => {
      await this.sessao.tiraPasta(pasta);
      this.contaPastas();
      this.listaArquivos();
      this.poe('info', tr`${pasta} saiu desta conversa. Nada nela foi apagado, e o /undo dos pedidos anteriores ainda a alcança.`);
    });
  }

  async listaArquivos() {
    if (!contemPastaPessoal(process.cwd())) this.arquivos = (await listaArquivos().catch(() => [])).map((f) => f.replaceAll('\\', '/'));
  }

  retoma(id) {
    this.troca(Sessao.abre(id, this.extras, this.pastas), 'resume');
    const abertas = new Map();
    let resposta = null; // a última mensagem do agente, se nada veio depois dela: é o fim de uma resposta
    const fecha = () => { if (resposta) resposta.b.em = resposta.em; resposta = null; };
    for (const i of this.sessao.historico) {
      if (ehDeHook(i) && !ehDeAgente(i.content)) continue;
      if (i.type === 'message' && i.role === 'user') { fecha(); this.poePedido(i.content, { em: i.em }); } else if (i.type === 'message' && i.role === 'assistant') resposta = { b: this.poe('texto', textoDe(i.content)), em: i.em };
      else if (i.type === 'function_call' || i.type === 'custom_tool_call') {
        resposta = null;
        let titulo = i.name;
        let args;
        try { args = i.input === undefined ? JSON.parse(i.arguments) : { [FERRAMENTAS[i.name].livre]: i.input }; titulo = FERRAMENTAS[i.name].mostra(args); } catch { /* chamada antiga ou inválida */ }
        if (i.name === 'present_plan') this.poe('texto', titulo.slice(titulo.indexOf('\n') + 1));
        else if (i.name !== 'update_plan') abertas.set(i.call_id, this.novaAcao(titulo, i, { imagem: imagemDa(i.name, args) }));
      } else if (i.type?.endsWith('_call_output')) {
        const b = abertas.get(i.call_id);
        if (b) { this.fecha(b, i.output, String(i.output).startsWith('Error:') ? 'erro' : 'ok'); b.ms = undefined; } // o tempo real não foi guardado
      } else if (i.type === 'compaction') this.poe('info', tr`O começo da conversa foi compactado.`);
    }
    fecha();
    const { plano } = this.sessao.registro;
    if (plano?.some((p) => p.status !== 'completed')) this.plano = plano;
    this.poe('info', tr`Conversa retomada.`);
    if (this.sessao.registro?.objetivo) this.poe('aviso', tr`Um objetivo ficou pela metade nesta conversa. /goal continue retoma dele.`);
    this.perguntaPastas();
    this.propoe();
  }

  /** Pensa no seu próximo pedido enquanto você lê a resposta. Qualquer pedido ou troca de conversa cancela. */
  async propoe() {
    this.esqueceProposta();
    if (!this.sugerir || this.controle || !this.sessao.sugere || this.modelo.slug.endsWith(':free')) return; // grátis tem limite por dia
    const { signal } = this.propondo = new AbortController();
    const propostas = await this.sessao.sugere(this.modelo, { sinal: signal, planejando: this.planejando });
    if (signal.aborted) return;
    Object.assign(this, { propostas, iProp: 0 });
    this.pede();
  }

  esqueceProposta() { this.propondo?.abort(); this.propostas = []; }

  /** A sugestão à mostra: com a caixa vazia, ou enquanto o que você digita for o começo dela. */
  get proposta() {
    if (this.menu || this.vendo || this.controle || this.editor.depois) return null;
    const { texto } = this.editor;
    const p = this.propostas[this.iProp];
    if (!texto) return p ?? null;
    return this.propostas.find((x) => x.length > texto.length && x.toLowerCase().startsWith(texto.toLowerCase())) ?? null;
  }

  // ---------- blocos da conversa ----------

  /** `c` é a conversa: a principal (esta tela) ou a de um agente. */
  poe(tipo, texto, extra, c = this) {
    const b = { tipo, texto: limpa(texto), versao: 0, ...extra };
    c.blocos.push(b);
    this.pede();
    return b;
  }

  /** Um erro que a pessoa lê, e que fica no /errors para alguém corrigir. */
  falhou(e) { anotaFalha(e); this.poe('erro', e.message); }

  /** /errors: o que deu errado, só neste computador até você copiar o relatório. */
  menuErros(escolhe) {
    const l = falhas();
    if (!l.length) return this.poe('info', tr`Nenhum erro guardado.`);
    const tipos = { fechou: tr`fechou o programa`, inesperado: tr`inesperado`, previsto: tr`explicado na hora` };
    const quando = (ms) => new Date(ms).toLocaleString(local(), { day: '2-digit', month: '2-digit', hour: '2-digit', minute: '2-digit' });
    return escolhe(tr`Erros do NewCodex`, [
      { rotulo: tr`Copiar o relatório`, detalhe: tr`${l.length} erros; leia antes de enviar a alguém`, valor: () => this.copia(relatorio(l)) },
      { rotulo: tr`Apagar todos`, valor: () => { apagaFalhas(); this.poe('info', tr`Erros apagados.`); } },
      ...l.map((f) => ({ rotulo: limpa(f.mensagem).split('\n')[0].slice(0, 80) || f.erro, detalhe: [tipos[f.tipo], tr`${f.vezes} vez(es)`, quando(f.ultima), f.versao].join(' · '), valor: () => this.poe('texto', relatorio([f])) })),
    ], 0, (f) => f());
  }

  muda(b, campos) { Object.assign(b, campos); b.versao++; this.pede(); }

  novaAcao(texto, chamada, extra, c = this) {
    const [primeira, ...corpo] = limpa(texto).split('\n');
    const campos = { texto: primeira[0].toUpperCase() + primeira.slice(1), corpo, inicio: Date.now(), rascunho: undefined, ...extra };
    // Se ele já aparecia sendo escrito, é o mesmo bloco que segue: nada pula de lugar.
    const b = c.blocos.findLast((x) => x.tipo === 'acao' && x.id === chamada.call_id);
    if (b) { this.muda(b, campos); return b; }
    return this.poe('acao', '', { nome: chamada.name, id: chamada.call_id, saida: '', estado: 'rodando', edita: Boolean(FERRAMENTAS[chamada.name]?.edita), ...campos }, c);
  }

  fecha(b, saida, estado) {
    let texto = limpa(typeof saida === 'string' ? saida : textoDe(saida.filter((p) => p.text))).trimEnd() || (typeof saida === 'string' ? '' : tr`(arquivo enviado ao modelo)`);
    const codigo = ['shell', 'terminal', 'debug', 'debug_control'].includes(b.nome) && texto.match(/(?:^|\n)\[(?:c\d+: )?exit code (-?\d+)\]$/);
    if (codigo) {
      texto = texto.slice(0, codigo.index).trim();
      b.codigo = Number(codigo[1]);
    }
    const chamadas = b.nome === 'run_program' ? rodape(texto) : null;
    this.muda(b, { estado, chamadas, saida: chamadas?.saida ?? texto, bruto: undefined, rascunho: undefined, ms: Date.now() - b.inicio });
  }

  /** O que o agente chama. `c` guarda { blocos, fase, aberto }: esta tela, ou a conversa de um subagente. */
  uiDe(c) {
    const semBloco = ['update_plan', 'present_plan']; // aparecem no painel e como texto
    return {
      mensagem: () => { c.fase = tr`Respondendo`; c.aberto = null; },
      // O modelo começou a escrever uma chamada (um arquivo, um comando): aparece já, linha a linha.
      rascunha: (item) => {
        c.aberto = null;
        if (item.name === 'present_plan') c.fase = tr`Escrevendo o plano`;
        if (!semBloco.includes(item.name)) this.novaAcao(item.name, item, { rascunho: '', item: item.id }, c);
      },
      rascunho: (id, delta) => {
        const b = c.blocos.findLast((x) => x.item === id && x.rascunho !== undefined);
        if (b) this.muda(b, { rascunho: b.rascunho + limpa(delta) });
      },
      descarta: () => { c.blocos = c.blocos.filter((b) => b.rascunho === undefined); },
      texto: (t) => {
        if (c.aberto?.tipo !== 'texto') c.aberto = this.poe('texto', '', undefined, c);
        this.muda(c.aberto, { texto: c.aberto.texto + limpa(t) });
      },
      raciocinio: (t) => {
        c.fase = tr`Pensando`;
        if (c.aberto?.tipo !== 'raciocinio') c.aberto = this.poe('raciocinio', '', undefined, c);
        this.muda(c.aberto, { texto: c.aberto.texto + limpa(t) });
        const ultima = c.aberto.texto.replaceAll('**', '').split('\n').findLast((l) => l.trim());
        if (ultima) c.fase = tr`Pensando: ${ultima.trim()}`;
      },
      aviso: (t) => { c.aberto = null; this.poe('aviso', t, undefined, c); },
      ferramenta: (t, perguntar, chamada, args) => {
        c.aberto = null;
        if (chamada.name === 'update_plan' && c === this) this.plano = comSeus(args.steps, this.sessao.registro?.seus).map((s) => ({ ...s, step: limpa(s.step) }));
        if (semBloco.includes(chamada.name)) return this.pede();
        const b = this.novaAcao(t, chamada, { imagem: imagemDa(chamada.name, args) }, c);
        if (perguntar) this.muda(b, { estado: 'pergunta' });
      },
      decidiu: (chamada, decisao) => { const b = c.blocos.findLast((x) => x.id === chamada.call_id); if (b) this.muda(b, { decisao }); },
      segundoPlano: (chamada) => { const b = c.blocos.findLast((x) => x.id === chamada.call_id); if (b) this.muda(b, { solto: true }); },
      relendo: (t) => { c.aberto = null; c.fase = t; this.pede(); },
      hook: (t) => { c.fase = limpa(t).split('\n')[0] || tr`Pensando`; this.pede(); },
      situa: (chamada, campos) => { const b = c.blocos.findLast((x) => x.id === chamada.call_id); if (b) this.muda(b, campos); },
      pedidoDeHook: (chamada) => { const b = c.blocos.findLast((x) => x.id === chamada.call_id); if (b) this.muda(b, { hook: true }); },
      // Um terminal aberto (terminal.mjs) mudou: o bloco de quem o começou mostra a tela dele ao vivo.
      terminal: (chamada, t) => {
        const b = c.blocos.findLast((x) => x.id === chamada.call_id);
        if (b?.estado === 'rodando') this.muda(b, { terminal: t, solto: true, saida: limpa(t.texto()) });
      },
      pedeSenha: (sinal, onde) => this.naVez(sinal, () => this.perguntaSenha(sinal, onde, c)),
      plano: (passos) => { if (c === this) this.plano = passos.map((s) => ({ ...s, step: limpa(s.step) })); this.pede(); },
      andamento: (chamada, t) => { const b = c.blocos.findLast((x) => x.id === chamada.call_id); if (b) this.muda(b, { andamento: limpa(t).replace(/\s+/g, ' ') }); },
      // Saída de um comando enquanto ele roda: só o fim dela; a inteira chega com o resultado.
      saida: (chamada, t) => {
        const b = c.blocos.findLast((x) => x.id === chamada.call_id);
        if (b?.estado !== 'rodando') return;
        b.bruto = ((b.bruto ?? '') + t).slice(-20_000);
        // Barra de progresso reescreve a linha com \r: vale o último pedaço.
        this.muda(b, { saida: limpa(b.bruto.split('\n').slice(-200).map((l) => l.replace(/\r+$/, '').split('\r').pop()).join('\n')).trimEnd() });
      },
      resultado: (nome, saida, chamada) => {
        c.fase = tr`Pensando`;
        if (semBloco.includes(chamada.name) && nome !== 'erro') return;
        const b = c.blocos.findLast((x) => x.id === chamada.call_id) ?? this.novaAcao(chamada.name, chamada, undefined, c);
        // Página renderizada sem pedir arquivo: a prévia é o arquivo temporário.
        if (chamada.name === 'render_image') b.imagem ??= saida?.[0]?.text?.match(/ to a temporary file: (.+)$/)?.[1];
        this.fecha(b, saida, nome === 'erro' ? 'erro' : 'ok');
        const f = FERRAMENTAS[chamada.name];
        if (b.codigo !== undefined) this.jogo.fato(b.codigo ? 'falhou' : 'passou');
        else if (f?.edita && nome !== 'erro') this.jogo.fato('edicao');
        if ((!f?.le && !f?.interna) || chamada.name === 'run_program') this.atualizaEdicoes();
      },
      uso: (u) => {
        this.acompanhado?.olha();
        c.fase = tr`Pensando`;
        if (u.input_tokens > 200_000 && !this.avisouClaude && daAnthropic(this.modelo.slug)) {
          this.avisouClaude = true;
          this.poe('aviso', tr`A conversa passou de 200 mil tokens. Se ficar parada mais de 5 minutos, a próxima resposta relê tudo pelo preço cheio. /compact diminui; /context põe um limite.`);
        }
        if (u.input_tokens > 272_000 && !this.avisou272 && doPlano(this.modelo.slug)) {
          this.avisou272 = true;
          this.poe('aviso', tr`Passou de 272 mil tokens. Na API essa faixa custa o dobro, e no plano pode gastar mais cota. /compact libera espaço; /context muda o limite.`);
        }
      },
      compactou: (r) => this.contaCompactacao(r, c),
      aprova: (sinal, perigo, chamada) => this.naVez(sinal, () => this.pergunta(sinal, perigo, chamada, c)).catch((e) => {
        const b = e?.resposta === 'sim' && c.blocos.findLast((x) => x.id === chamada.call_id); // dispensada ainda na fila
        if (b) this.muda(b, { estado: 'rodando', inicio: Date.now() });
        throw e;
      }),
      ...(c === this && {
        aprovaPlano: (sinal, plano) => this.naVez(sinal, () => this.perguntaPlano(sinal, plano)),
        perguntaUsuario: (sinal, perguntas, respostas, chamada) => this.naVez(sinal, () => this.perguntaUsuario(sinal, perguntas, respostas, chamada)),
        passouDoTeto: (sinal, onde) => this.naVez(sinal, () => this.perguntaTeto(sinal, onde)),
        escolheu: (x) => this.escolheu(x),
        time: (equipe) => { this.equipe = equipe; this.pede(); },
        agente: (agente, pedido) => {
          const dele = this.conversas.get(agente.nome) ?? { agente, blocos: [], fase: '' };
          this.conversas.set(agente.nome, dele);
          this.poe('usuario', pedido, undefined, dele);
          return this.uiDe(dele);
        },
      }),
    };
  }

  ui = this.uiDe(this);

  /** /effort auto e /model auto decidiram. O que você fixou enquanto isso continua como você quis, a partir do próximo pedido. */
  escolheu({ modelo, esforco }) {
    const nome = () => this.quemResponde;
    const antes = nome();
    Object.assign(this, this.escolher.modelo && { modelo }, this.escolher.esforco && { esforco });
    if (nome() !== antes) this.poe('info', tr`Automático: ${nome()}`);
    this.pede();
  }

  /** Uma pergunta por vez: vários agentes podem querer aprovação ao mesmo tempo. */
  async naVez(sinal, fn) {
    const anterior = this.vez;
    const { promise, resolve } = Promise.withResolvers();
    this.vez = promise;
    try {
      if (anterior) { await anterior; sinal?.throwIfAborted(); }
      return await fn();
    } finally {
      if (this.vez === promise) this.vez = null;
      resolve();
    }
  }

  /** Um programa edita cem arquivos num segundo, e cada medida olha o projeto todo: as que chegam durante uma viram uma só, depois dela. */
  async atualizaEdicoes() {
    if (this.medindo) { this.mudouDeNovo = true; return; }
    this.medindo = true;
    do { this.mudouDeNovo = false; await this.#medeEdicoes(); } while (this.mudouDeNovo);
    this.medindo = false;
  }

  async #medeEdicoes() {
    const sessao = this.sessao;
    try {
      const e = await sessao.edicoes();
      if (sessao !== this.sessao) return;
      this.edicoes = e;
      if (this.visor) this.abreEdicoes(this.visor.path);
      this.pede();
    } catch { /* sem foto não há lista; o aviso já apareceu */ }
  }

  // ---------- pedidos ----------

  /** O esforço que vai ser usado: o que você fixou ou, sem isso, o do modo especializado. undefined é o padrão do modelo; no automático, o último escolhido. */
  get esforcoAgora() { return this.escolher.esforco ? this.esforco : esforcoDe(this.especial, this.modelo, this.esforco); }
  get planoAgora() { return this.planejar && { ...this.planejar, esforco: esforcoDe(this.especial, this.planejar.modelo, this.planejar.esforco) }; }
  get paraConvidado() { return { convidados: this.convidados, especial: this.especial, conselheiro: this.conselheiro, mcp: this.mcp }; }

  /** Os da lista, e os Claude da assinatura mesmo sem o Claude Code: escolher um diz o que instalar. */
  get todosOsModelos() { return [...this.lista, ...(this.lista.some((m) => daAssinatura(m.slug)) ? [] : claudecode.TODOS.map((m) => ({ ...m, falta: true })))]; }

  get quemResponde() { return `${this.modelo.slug} ${this.esforcoAgora ?? this.modelo.padrao ?? ''}`.trim(); }

  /** O que decide se uma pergunta é feita (permissao.mjs). */
  get permissao() {
    return { planejando: this.planejando, bypass: () => this.bypass && !this.assentando, aoMudarPermissao: (f) => { this.ouvintes.add(f); return () => this.ouvintes.delete(f); } };
  }

  opcoes() {
    return {
      lista: this.lista, modelo: this.modelo, esforco: this.esforcoAgora, esforcoFixo: this.esforco, especial: this.especial, rapido: this.rapido, limite: this.limite, compactar: this.compactar, mcp: this.mcp, ui: this.ui,
      ...this.permissao, auto: () => this.auto && !this.assentando,
      planejar: this.planoAgora, agentes: this.agentes, escolher: { ...this.escolher, lista: this.lista }, decidir: juizDe(this.decidir), piloto: this.piloto(),
      conselheiro: this.conselheiro, convidados: this.convidados, destinos: this.destinos, escolhas: this.escolhas, relato: this.relato,
      orcamento: () => this.orcamento, daAgenda: Boolean(this.daAgenda), sinal: this.controle.signal,
      recados: ({ soDaPessoa } = {}) => [...this.fila.splice(0), ...[soDaPessoa ? null : this.extras.hub?.pega()].filter(Boolean)].map((r) => { this.aberto = null; this.poePedido(r); return r; }),
    };
  }

  contaCompactacao(r, c) { this.poe('info', tr`Conversa compactada: ${mil(r.antes)} → ${mil(r.depois)} tokens. Nada se perdeu: a transcrição completa está em ${r.transcricao}`, undefined, c); }

  /** Você escreveu com a conversa de um agente aberta: o recado vai para ele. */
  falaComAgente(texto) {
    const { agente } = this.vendo;
    if (!['trabalhando', 'na fila', 'perguntou'].includes(agente.estado)) return this.avisa(tr`${agente.nome} já terminou. Esc volta para a conversa principal.`);
    (agente.time ?? this.equipe).manda(agente.nome, this.expande(texto));
    this.poe('usuario', texto, undefined, this.vendo);
  }

  /** `pedido` é texto, ou partes quando leva imagem. `time` pede ao modelo que divida o trabalho com subagentes. `revisao` é a do /review with. */
  async envia(pedido, { time = false, objetivo, revisao, escolha, daAgenda = null, convidado, debate } = {}) {
    convidado ??= typeof pedido === 'string' && !this.controle && !objetivo && paraQuem(pedido, Object.keys(this.convidados));
    if (typeof pedido === 'string') pedido = this.comColados(pedido);
    if (convidado && Array.isArray(pedido)) { // o que foi colado vai por extenso
      const { texto, imagens } = mensagemPara(convidado.nome, pedido.slice(1));
      convidado = { ...convidado, texto: `${convidado.texto}\n\n${texto}`, imagens };
    }
    if (convidado?.imagens?.length && this.convidados[convidado.nome].tipo !== 'claude') this.poe('aviso', tr`${convidado.nome} não recebe imagens por aqui; a mensagem foi sem elas.`);
    if (this.controle && revisao) return this.poe('aviso', tr`Espere o agente terminar para usar ${'/review with'}, ou interrompa com Esc.`);
    if (this.controle) {
      if (this.sessao.turnoAtual?.direto && await this.sessao.recadoAoConvidado?.(mensagemPara('', pedido))) { this.aberto = null; this.poePedido(pedido); return this.pede(); } // ele lê no meio do trabalho
      this.fila.push(pedido);
      if (!this.controle) return this.#soltaFila(true); // ele acabou enquanto o recado ia
      this.sessao.equipe?.cutuca();
      return this.pede();
    }
    this.poePedido(pedido);
    Object.assign(this, { objetivo, daAgenda, enviando: true, acompanhado: this.bichinho.acompanha(() => Boolean(this.sessao.turnoAtual?.conta?.perto)) });
    this.jogo.comeca();
    let sinal;
    const seguiu = await this.#ocupa((s) => (sinal = s, this.sessao.turno(pedido, { ...this.opcoes(), time, objetivo, revisao, escolha, ...(convidado && { convidado: { ...convidado, podeEditar: true } }), debate })));
    this.objetivo = this.daAgenda = null;
    this.acompanhado.fim();
    if (seguiu) { const b = this.blocos.findLast((x) => x.tipo === 'texto' || x.tipo === 'usuario'); if (b?.tipo === 'texto') b.em = Date.now(); }
    const v = seguiu && this.sessao.turnos.at(-1)?.veredito;
    if (v) {
      const [tipo, frase] = { done: ['info', tr`Objetivo cumprido, segundo a conferência.`], blocked: ['aviso', tr`O que dava para fazer está feito. Depende de você:`], prazo: ['aviso', tr`O prazo acabou antes de a conferência confirmar tudo.`], orcamento: ['aviso', tr`O limite de gasto acabou antes de a conferência confirmar tudo. /goal continue retoma de onde parou.`], missing: ['aviso', tr`Parei sem conseguir avançar. Segundo a conferência, falta:`] }[v.estado];
      this.poe(tipo, [frase, v.estado === 'done' ? '' : v.itens].filter(Boolean).join('\n'));
    }
    await this.poeResumo(Date.now() - this.inicio);
    this.jogo.termina(seguiu, seguiu ? this.sessao.turnos.at(-1)?.prova : []);
    if (seguiu) this.bichinho.terminou(this.sessao.turnos.at(-1)?.prova);
    this.atualizaEdicoes();
    this.listaArquivos();
    this.enviando = false;
    if (this.paradoPor && sinal.aborted) this.extras.hub.terminou(`[harness] "${this.paradoPor}" interrupted this agent before it finished.`);
    else if (seguiu || !sinal.aborted) this.extras.hub?.terminou(seguiu ? this.sessao.turnos.at(-1)?.resposta : '[harness] The agent stopped on an error before finishing.');
    this.agendaNaTela.terminou(daAgenda, !seguiu ? (sinal.aborted ? 'parado' : 'falhou') : this.sessao.turnos.at(-1)?.conta?.encerrou ? 'gasto' : v && v.estado !== 'done' ? 'objetivo' : 'feito');
    if (seguiu && this.fila.length) return this.#soltaFila(true);
    if (seguiu && !daAgenda && !this.extras.hub && !this.agendaNaTela.agenda.temAlgo) ofereceVolta(this); // um menu aberto pararia a fila, os agendados e as mensagens do hub; o resumo já disse, e /rules restore continua valendo
    if (!seguiu) this.#soltaFila(false); else if (!this.controle && !convidado && !ehDeAgente(pedido) && !this.agendaNaTela.agenda.proximo()) this.propoe(); // com outro a caminho, a sugestão seria jogada fora
    if (seguiu && !convidado) this.aprende(); // o modelo principal não viu este pedido: não há o que ele aprender
    this.pede();
  }

  /** O que você escreveu enquanto a tela estava ocupada: vai como o próximo pedido. Depois de parar ou falhar, volta para a caixa e você decide se ainda quer. */
  #soltaFila(seguiu) {
    if (!this.fila.length) return;
    if (seguiu) return this.envia(this.fila.shift());
    const resto = this.fila.splice(0);
    this.editor.define([...resto.map(pedidoDe), this.editor.texto].filter(Boolean).join('\n\n'));
    this.pede();
  }

  /** Em segundo plano: guarda o que o pedido ensinou e conta em uma linha. Só fala quando guardou, ou quando foi você que pediu. */
  async aprende(foco) {
    const { sessao } = this;
    if (!sessao.aprende || !this.extras.aprendidas || (foco === undefined && this.modelo.slug.endsWith(':free'))) return;
    let r;
    try { r = await sessao.aprende(this.modelo, { foco }); } catch (e) { if (foco !== undefined) this.poe('erro', tr`Não consegui aprender agora: ${e.message}`); return; }
    if (sessao !== this.sessao) return;
    for (const x of r?.feitas ?? []) this.poe('info', `${x.mudou ? tr`Corrigi o que sabia` : tr`Aprendi`}: ${x.nome} · ${limpa(x.descricao)}\n${x.tipo === 'skill' ? tr`/learned mostra, desfaz ou apaga` : tr`/memory mostra; /memory forget ${x.nome} apaga`}`);
    if (foco === undefined || r?.feitas.length) return;
    this.poe('info', !r ? tr`Ainda não há trabalho nesta conversa para aprender.` : r.recusadas.length ? tr`Não guardei nada: ${r.recusadas.map((x) => `${limpa(x.nome)} (${limpa(x.motivo)})`).join('; ')}. Só guardo o que tem prova nesta conversa: um comando que passou ou uma frase sua.` : tr`Não achei nada nesta conversa que valha guardar para as próximas.`);
  }

  gastoDo(turno) { return turno?.conta?.texto(porUso(this.modelo.slug)) ?? ''; }

  /** Fim do pedido: o que mudou, arquivo por arquivo. */
  async poeResumo(ms) {
    const t = this.sessao.turnos.at(-1);
    const arquivos = t?.antes && t.depois ? await this.sessao.fotos.resumo(t.antes, t.depois).catch(() => []) : [];
    if (!arquivos.length) { for (const p of t?.prova ?? []) if (p.leitura) this.poe(p.tom, p.texto); return; } // sem o quadro das mudanças, o /verify on fala aqui
    // Depois de um /trim, o que sobrou foi escolhido: sugerir outro seria insistir.
    const m = !t.pedido?.startsWith(ENXUGAR) ? await this.sessao.comentarios?.(t) : null;
    this.poe('resumo', '', { ms, gasto: this.gastoDo(t), comentarios: notavel(m) ? m : null, prova: (t.prova ?? []).map((p) => ({ ...p, texto: limpa(p.texto) })), arquivos: arquivos.map((e) => ({ ...e, path: limpa(e.path) })) });
  }

  // ---------- cópia e seleção ----------

  avisa(texto) { this.recado = { texto, ate: Date.now() + 2500 }; this.pede(); setTimeout(() => this.pede(), 2600).unref(); }

  async copia(texto) {
    if (!texto) return;
    try { await copiaTexto(texto); } catch { return this.avisa(tr`Não consegui copiar.`); }
    const n = texto.split('\n').length;
    this.avisa(n > 1 ? tr`Copiado: ${n} linhas` : tr`Copiado: ${encurta(texto, 40)}`);
  }

  /** Pontas da seleção em ordem de leitura. */
  #pontas() {
    const { de, ate } = this.selecao;
    return de.y < ate.y || (de.y === ate.y && de.x <= ate.x) ? [de, ate] : [ate, de];
  }

  /** Colunas selecionadas na linha `y` da tela, ou null. */
  #trecho(y) {
    const r = this.mapa[y];
    if (!r || !this.selecao?.ate) return null;
    const [a, b] = this.#pontas();
    if (y < a.y || y > b.y) return null;
    const de = Math.max(r.pre, y === a.y ? a.x : 0);
    const ate = Math.min(r.fim, y === b.y ? b.x + 1 : Infinity);
    return de < ate ? [de, ate] : null;
  }

  textoSelecionado() {
    const [a, b] = this.#pontas();
    let saida = null;
    for (let y = a.y; y <= b.y; y++) {
      const r = this.mapa[y];
      if (!r) continue;
      const t = this.#trecho(y);
      const parte = t ? colunas(r.texto, ...t).trimEnd() : '';
      saida = saida === null ? parte : `${saida}${r.junta ?? '\n'}${parte}`; // linha quebrada só na tela volta a ser uma
    }
    return (saida ?? '').replace(/^\n+|\n+$/g, '');
  }

  /** Clique e arrasto no que você está escrevendo: põe o cursor e seleciona. Diz se era com a caixa. */
  #mouseNaCaixa(e) {
    const c = this.ondeEscreve;
    if (e.mouse === 'aperta') this.naCaixa = Boolean(c && !this.visor && this.editor.texto && e.y >= c.y && e.y < c.y + c.d.linhas.length);
    if (!this.naCaixa) return false;
    if (e.mouse === 'solta') { this.naCaixa = false; return true; } // não copia sozinho: você pode querer colar por cima
    this.editor.vaiPara(this.editor.posicao(c.d, e.x - 4, e.y - c.y));
    if (e.mouse === 'aperta') this.editor.marca = this.editor.antes.length;
    return true;
  }

  #mouse(e) {
    if (this.#mouseNaCaixa(e)) return;
    if (e.mouse === 'aperta') { this.selecao = { de: { x: e.x, y: e.y }, ate: null }; return; }
    if (!this.selecao) return;
    if (e.mouse === 'arrasta') {
      if (!this.selecao.ate && this.topo === null && !this.visor) { // congela: texto novo não pode andar embaixo do mouse
        this.selecao.solta = true;
        this.topo = Math.max(0, (this.total ?? 0) - this.altura);
        this.parada = true;
      }
      this.selecao.ate = { x: e.x, y: e.y };
      return;
    }
    const { ate, solta } = this.selecao;
    const texto = ate && this.textoSelecionado();
    this.selecao = null;
    this.parada = false;
    if (solta) this.topo = null;
    if (ate) this.copia(texto);
    else this.#clica(e.x, e.y);
  }

  #clica(x, y) { this.cliques.findLast((c) => y === c.y && x >= c.de && x < c.ate)?.faz(); }

  /** Abre ou fecha um bloco sem a tela pular: o título fica onde estava. */
  alterna(b, de) {
    const topo = this.topo ?? Math.max(0, this.total - this.altura);
    if (b.tipo === 'grupo') b.itens.forEach((i) => this.muda(i, { solto: true }));
    else this.muda(b, { aberto: !(b.aberto ?? this.tudoAberto) });
    this.topo = Math.min(topo, de);
  }

  // ---------- cores ----------

  usaTema(claro) {
    tema(claro);
    for (const c of [this, ...this.conversas.values()]) for (const b of c.blocos) b.chave = null;
    this.tela.limpa();
    this.pede();
  }

  /** O que ocupa a tela sem ser um pedido: compactar, !comando, login. No fim, solta o que você escreveu enquanto isso. */
  async trabalha(fn) { await this.#soltaFila(await this.#ocupa(fn)); }

  /** Tudo que demora e pode ser interrompido com Esc passa por aqui. Devolve false se falhou ou parou. */
  async #ocupa(fn) {
    this.esqueceProposta();
    if (this.jogo.estado?.fim) this.jogo.para(); // o final do pedido anterior
    this.topo = this.paradoPor = null;
    this.controle = new AbortController();
    this.inicio = Date.now();
    this.fase = tr`Pensando`;
    tocador.trabalhando(true);
    const giro = setInterval(() => this.pede(), 100);
    let seguiu = false;
    try {
      await fn(this.controle.signal);
      seguiu = true;
    } catch (e) {
      if (this.controle.signal.aborted && this.paradoPor) this.poe('aviso', tr`Interrompido por ${this.paradoPor}.`);
      else if (this.controle.signal.aborted) { this.extras.hub?.segura(); this.poe('aviso', tr`Interrompido. Diga como continuar.`); }
      else this.falhou(e);
    }
    clearInterval(giro);
    tocador.trabalhando(false);
    if (Date.now() - this.inicio > 15_000) process.stdout.write('\x07'); // avisa que terminou
    this.controle = null;
    for (const c of [this, ...this.conversas.values()]) {
      c.aberto = null;
      c.blocos = c.blocos.filter((b) => b.rascunho === undefined);
      for (const b of c.blocos) if ((b.estado === 'rodando' && !b.solto) || b.estado === 'pergunta') this.muda(b, { estado: 'parado' });
    }
    this.pede();
    return seguiu;
  }

  /** !comando: você roda, o agente fica sabendo. */
  async roda(comando) {
    if (this.controle) return this.poe('aviso', tr`Espere o agente terminar para rodar um comando, ou interrompa com Esc.`);
    await this.trabalha(async (sinal) => {
      this.sessao.prepara(this.modelo);
      const chamada = { name: 'shell', call_id: `seu-${Date.now()}` };
      const b = this.novaAcao(`$ ${comando}`, chamada, { aberto: true }); // foi você que quis ver
      const saida = await shell({ command: comando, timeout_s: 28_800 }, { sinal, ui: this.ui, chamada });
      this.fecha(b, saida, 'ok');
      if (saida.endsWith('\n[exit code 0]')) regressao.passou(comando);
      this.sessao.guarda({ type: 'message', role: 'user', content: `I ran this command myself, for your information:\n$ ${comando}\n\n${saida}` });
    });
    this.atualizaEdicoes();
  }

  // ---------- colar ----------

  le = areaDeTransferencia; // trocável nos testes

  /** O que o terminal colou. Vazio quer dizer que ele não tinha texto para colar: é a imagem copiada (Windows Terminal 1.25+, GNOME). */
  cola(texto) {
    if (this.visor) { this.visor.comenta?.editor.insere(texto.replace(/\s+/g, ' ')); return; }
    if (this.menu) return this.menu.todos ? this.filtra(this.menu.filtro + texto.trim()) : this.menu.responde && this.editor.insere(texto);
    if (!texto) return this.colaImagem();
    const fotos = this.editor.texto.startsWith('!') ? [] : imagensNo(texto); // num !comando, o caminho é o que se quer
    // Vários arquivos copiados no Explorer chegam só com o caminho do primeiro; os outros estão na área de transferência.
    if (fotos.length) return this.#anexa(async () => ({ arquivos: fotos.length > 1 || /^\s*["']/.test(texto) ? fotos : await this.le().then(({ arquivos }) => (arquivos.includes(fotos[0]) ? arquivos : fotos), () => fotos) }));
    const linhas = texto.split('\n').length;
    if (linhas <= 8 && texto.length <= 1000) return this.editor.insere(texto);
    const etiqueta = tr`[Texto ${++this.nColados} · ${linhas} linhas]`;
    this.colados.set(etiqueta, { texto });
    this.editor.insere(this.#solta(etiqueta));
  }

  /** Alt+V quer a imagem. Ctrl+V que chega como tecla (`textoAntes`) quer o que for: numa planilha copiada há os dois, e vale o texto. */
  colaImagem(textoAntes = false) {
    return this.#anexa(async () => {
      const { arquivos, texto } = await this.le();
      if (textoAntes && texto) return { arquivos: [], texto };
      if (!arquivos.length) throw new Error(texto && !textoAntes ? tr`O que está copiado é texto, não imagem. Use Ctrl+V.` : tr`Não há imagem copiada. Copie uma (Win+Shift+S tira um recorte da tela) e cole de novo.`);
      const fotos = arquivos.filter(ehImagem);
      return { arquivos: fotos, texto: arquivos.filter((a) => !fotos.includes(a)).map((a) => `"${a}"`).join(' ') }; // documento: entra o caminho
    });
  }

  #solta(etiqueta) { return `${/\S$/.test(this.editor.antes) ? ' ' : ''}${etiqueta} `; }

  /** Põe a etiqueta já, no cursor, e lê a imagem sem travar a tela: o que você digitar enquanto isso fica depois dela. */
  async #anexa(busca) {
    const etiqueta = tr`[Imagem ${++this.nColados}]`;
    this.editor.insere(this.#solta(etiqueta));
    const leitura = (async () => {
      const erros = [];
      const novas = [];
      let solto = '';
      try {
        const { arquivos, texto = '' } = await busca();
        solto = texto;
        for (const a of arquivos) {
          try {
            const nova = novas.length ? tr`[Imagem ${++this.nColados}]` : etiqueta;
            this.colados.set(nova, await preparaImagem(a));
            novas.push(nova);
          } catch (e) { erros.push(e.message); }
        }
      } catch (e) { erros.push(e.message); }
      this.editor.troca(etiqueta, novas.join(' '));
      if (solto) this.cola(solto);
      if (erros.length) this.poe('aviso', erros.join('\n'));
      if (!novas.length) return;
      this.avisa(novas.map((n) => `${n.slice(1, -1)} ${this.colados.get(n).tamanho}`.trim()).join(' · '));
      if (this.modelo.imagens === false) this.poe('aviso', tr`O ${this.modelo.slug} não vê imagens: ele vai receber só o caminho do arquivo. /model troca.`);
    })();
    this.colando.add(leitura);
    this.pede();
    await leitura;
    this.colando.delete(leitura);
    this.pede();
  }

  /** O pedido como vai para o modelo: o texto com as etiquetas no lugar e, depois, o que cada uma é. */
  comColados(texto) {
    const partes = [];
    for (const etiqueta of new Set(texto.match(TODAS))) {
      const x = this.colados.get(etiqueta);
      if (!x) continue;
      const nota = (t) => ({ type: 'input_text', text: `Attachment ${etiqueta}: ${t}` });
      if (x.texto !== undefined) partes.push(nota(x.texto));
      else try { partes.push(nota(x.nota), parte(x)); } catch { this.poe('aviso', tr`${etiqueta} não existe mais em ${x.arquivo}; o pedido foi sem ela.`); }
    }
    return partes.length ? [{ type: 'input_text', text: texto }, ...partes] : texto;
  }

  /** Só texto: o conteúdo no lugar da etiqueta e, da imagem, o caminho. Para !comando, objetivo e recado a um agente. */
  expande(texto) { return texto.replace(TODAS, (e) => { const x = this.colados.get(e); return x ? x.texto ?? `"${x.arquivo}"` : e; }); }

  /** Seu pedido na conversa, com uma linha clicável para cada coisa colada. */
  poePedido(content, { em } = { em: Date.now() }) {
    if (ehDeAgente(content)) return void this.poe('info', `${tr`Mensagem de outro agente`}\n${semCabecalho(content[0].text)}`, { em, deAgente: true });
    this.poe('usuario', pedidoDe(content), { em });
    if (typeof content === 'string') return;
    content.forEach((p, i) => {
      const [, etiqueta, dito] = p.text?.match(NOTA) ?? [];
      if (!etiqueta) return;
      const arquivo = EH_IMAGEM.test(etiqueta) && dito.match(/saved at (.+)$/)?.[1];
      const imagem = content[i + 1];
      // Conversa retomada: a etiqueta volta a valer, e a contagem segue de onde parou.
      if (!this.colados.has(etiqueta)) this.colados.set(etiqueta, arquivo ? { arquivo, nota: dito, imagem } : { texto: dito });
      this.nColados = Math.max(this.nColados, Number(etiqueta.match(/\d+/)[0]));
      const [w, h] = arquivo ? dito.match(/^(\d+)x(\d+)/)?.slice(1) ?? [] : [];
      const b = this.novaAcao(`${etiqueta.slice(1, -1).split(' · ')[0]}${w ? ` · ${w}×${h}` : ''}`, { name: 'colado', call_id: `colado-${this.blocos.length}` }, arquivo ? { imagem: arquivo } : undefined);
      this.fecha(b, arquivo ? '' : dito, 'ok');
      b.ms = undefined;
    });
  }

  /**
   * Abre um menu e espera você decidir. O que você escrevia fica guardado: não pode virar resposta. `le` traduz um texto livre. Um menu que decide sozinho
   * quando acabou é uma função, que recebe `fim`.
   */
  #espera(sinal, menu, le = (t) => t) {
    this.agendaNaTela.esperaVoce(this.daAgenda);
    const rascunho = this.editor.texto;
    const fase = this.fase;
    const { aba } = this;
    this.aba = 'conversa'; // é onde está o que você vai decidir; depois, volta para onde você estava
    this.editor.define('');
    this.topo = null;
    this.fase = tr`Esperando você`;
    process.stdout.write('\x07');
    this.bichinho.reage('espera');
    return new Promise((ok, erro) => {
      const fim = (r) => {
        this.bichinho.acalma();
        sinal?.removeEventListener('abort', aborta);
        this.menu = null;
        this.aba = aba;
        this.editor.define(rascunho);
        this.fase = fase;
        ok(r);
      };
      const aborta = () => { this.bichinho.acalma(); this.menu = null; this.aba = aba; this.editor.define(rascunho); erro(sinal.reason); };
      sinal?.addEventListener('abort', aborta, { once: true });
      this.menu = typeof menu === 'function' ? Object.assign(menu(fim), { desde: Date.now(), espera: true })
        : { cor: COR.aviso, i: 0, desde: Date.now(), espera: true, responde: (t) => fim(le(t)), escolhe: (item) => fim(item.valor), ...menu };
      this.pede();
    });
  }

  async pergunta(sinal, perigo, chamada, c = this) {
    const b = c.blocos.findLast((x) => x.id === chamada.call_id);
    const vendo = this.vendo;
    this.vendo = c === this ? null : c; // mostra de quem é e o que vai rodar
    const de = c.agente ? `${c.agente.nome}: ` : '';
    const itens = [{ rotulo: tr`Sim`, valor: 'sim' }, { rotulo: tr`Sempre nesta conversa`, detalhe: tr`não pergunta mais por ${chamada.name}`, valor: 'sempre' }, { rotulo: tr`Não`, valor: '' }];
    // No fim da lista: os números que a mão já conhece não mudam.
    const ensaio = b?.ensaio ? [{ rotulo: tr`Ensaiar antes`, detalhe: tr`roda numa cópia, mostra o que faria e pergunta de novo`, valor: 'ensaia' }] : [];
    try {
      const r = await this.#espera(sinal, {
        titulo: de + (b?.regra ? tr`A sua regra "${encurta(linhaDe(b.regra), 60)}" pede a sua confirmação. Permitir?` : b?.hook ? tr`Um hook seu pede a sua confirmação. Permitir?` : b?.pacote ? tr`Pacote novo, quase sem uso ou abandonado. Instalar?` : perigo ? tr`Ação destrutiva ou fora do projeto. Permitir?` : b.decisao?.barra ? tr`O ${b.decisao.nome} acha que isto não tem volta e foge do pedido. Permitir?` : tr`Permitir esta ação?`),
        cor: perigo ? COR.erro : COR.aviso,
        rodape: tr`Enter confirma · número escolhe · ou escreva o que fazer diferente · Shift+Tab muda a permissão de tudo · Esc interrompe`,
        itens: [...(perigo ? [itens[0], itens[2]] : itens), ...ensaio],
        i: perigo ? 1 : 0, // no perigo o Enter distraído nega
      }, (t) => ({ s: 'sim', sim: 'sim', y: 'sim', yes: 'sim', si: 'sim', sí: 'sim', a: perigo ? '' : 'sempre', n: '', não: '', nao: '', no: '' }[t.toLowerCase()] ?? t));
      this.muda(b, { estado: r === 'sim' || r === 'sempre' ? 'rodando' : 'negado', inicio: Date.now() }); // o tempo que você pensou não conta
      return r;
    } catch (e) { // interrompido, ninguém respondeu, ou a resposta veio pela barra do /window
      this.muda(b, { estado: e?.resposta === 'sim' ? 'rodando' : 'negado', inicio: Date.now() });
      throw e;
    } finally { this.vendo = vendo; }
  }

  /** Um programa pede uma senha: o que você digita vai direto para ele, sem passar pelo modelo nem ficar guardado. null se você não quis. */
  perguntaSenha(sinal, { comando, linha }, c = this) {
    const pergunta = limpa(linha).trim();
    return this.#espera(sinal, {
      titulo: `${c.agente ? `${c.agente.nome}: ` : ''}${encurta(limpa(comando).split('\n')[0], 40)}${pergunta ? ` · ${encurta(pergunta, 60)}` : ''}`,
      rodape: tr`Digite direto para o programa; o agente não vê · Enter manda · Enter sem nada recusa · Esc interrompe`,
      dica: tr`Senha, ou o que o programa pediu`,
      oculto: true,
      itens: [{ rotulo: tr`Não digitar`, detalhe: tr`o agente fica sabendo que você não quis`, valor: null }],
    });
  }

  /** O agente pergunta o que é escolha sua (questionario.mjs). Preenche `respostas` à medida que você responde. */
  async perguntaUsuario(sinal, perguntas, respostas, chamada) {
    this.vendo = null;
    const b = this.blocos.findLast((x) => x.id === chamada.call_id);
    if (b) this.muda(b, { estado: 'pergunta' }); // aberto por inteiro: detalhes e prévias podem não caber no diálogo
    try {
      await this.#espera(sinal, (fim) => questionario(perguntas, respostas, { fim, limpaTexto: () => this.editor.define('') }));
    } finally { if (b) this.muda(b, { estado: 'rodando' }); }
  }

  /** Só nesta execução: não vai para a configuração, então abrir de novo volta a perguntar. */
  ligaBypass() {
    this.bypass = true;
    this.poe('aviso', tr`SEM PERMISSÕES: nenhuma ação pede mais licença, nem apagar a sua pasta pessoal ou desligar o computador, e o /undo não cobre o que está fora do projeto. Vale também para o time. O agente ainda pode perguntar sobre o trabalho. Shift+Tab ou /bypass desliga.`);
    this.avisaPermissao();
  }

  /** O pedido chegou ao limite do /budget. Texto escrito vai como recado, e não como resposta: adivinhar o que ele quis dizer custaria dinheiro. */
  async perguntaTeto(sinal, { usado, limite }) {
    this.vendo = null;
    return this.#espera(sinal, {
      titulo: tr`Limite de gasto do pedido: ${usado}. Como seguir?`,
      rodape: tr`Enter ou número escolhe · Esc interrompe`,
      dica: tr`Escolha acima; o que você escrever vai como recado ao agente`,
      responde: (t) => { this.fila.push(t); this.editor.define(''); this.pede(); },
      itens: [
        { rotulo: tr`Continuar com mais ${mostraOrcamento(limite)}`, valor: 'mais' },
        { rotulo: tr`Continuar sem limite`, detalhe: tr`só neste pedido`, valor: 'livre' },
        { rotulo: tr`Parar e arrematar`, detalhe: tr`o agente deixa o projeto funcionando e diz o que falta`, valor: 'para' },
      ],
    }).finally(() => { this.fase = tr`Pensando`; });
  }

  // ---------- /best ----------

  /** Pergunta sem resposta livre: o que você escrever vai como o próximo pedido. `sozinho` é a resposta sem permissões. */
  async #escolha(sinal, titulo, itens, i = 0, sozinho = itens[i].valor) {
    const r = await pergunta(this.permissao, sinal, (s) => this.#espera(s, {
      titulo, itens, i, cor: COR.acento, rodape: tr`Enter ou número escolhe · Esc interrompe`, dica: tr`Escolha acima; o que você escrever vai como o próximo pedido`,
      responde: (t) => { this.fila.push(t); this.editor.define(''); this.pede(); },
    }));
    return r === undefined ? sozinho : r;
  }

  /** O comando que decide quais tentativas deram certo. Perguntado uma vez: vale até fechar o programa. */
  async #conferenciaDoBest(sinal) {
    if (this.conferenciaDoBest !== undefined) return this.conferenciaDoBest;
    let teste;
    const marcados = regressao.conhecidas().comandos.map((c) => c.comando);
    try { teste = JSON.parse(fs.readFileSync('package.json', 'utf8')).scripts?.test; } catch { /* sem package.json legível */ }
    const itens = [...marcados.map((c) => ({ rotulo: c, detalhe: tr`do seu /check`, valor: cofre.revela(c) })), ...(teste && !marcados.includes('npm test') ? [{ rotulo: 'npm test', detalhe: tr`o do package.json`, valor: 'npm test' }] : []), { rotulo: tr`Nenhum`, detalhe: tr`eu escolho olhando o diff de cada uma`, valor: '' }];
    return this.conferenciaDoBest = await pergunta(this.permissao, sinal, (s) => this.#espera(s, {
      titulo: tr`Que comando mostra que o pedido deu certo?`, cor: COR.acento, rodape: tr`Enter escolhe · ou escreva o comando · Esc interrompe`, dica: tr`Escreva o comando, como npm test`, itens,
    })) ?? itens[0].valor;
  }

  /** /best N: tentativas independentes do mesmo pedido, em cópias; só a escolhida entra no projeto. */
  async melhor(arg) {
    const { n, models, check, pedido: texto } = melhor.lePedido(arg);
    if (this.planejando) return this.poe('aviso', tr`No modo plano nada muda: saia dele (Shift+Tab) para usar /best.`);
    if (this.sessao.pastas?.length) this.poe('aviso', tr`O /best trabalha em cópias só do projeto: as pastas acrescentadas ficam de fora das tentativas.`);
    const hooks = this.sessao.hooks?.hooks.lista ?? [];
    if (temDeChamada(hooks)) this.poe('info', tr`Os seus hooks de PreToolUse e PostToolUse rodam em cada cópia, com a pasta dela, e os de PreToolUse conferem cada arquivo de novo, com o caminho de verdade, antes de a escolhida entrar no projeto. Um que decide pelo caminho inteiro do projeto só vale nessa segunda vez.`);
    const candidatos = melhor.candidatosDe(n, models && leModelos(models, this.lista).map((c) => ({ ...c, esforco: esforcoDe(this.especial, c.modelo, c.esforco) })), { modelo: this.modelo, esforco: this.esforcoAgora });
    const pedido = this.comColados(texto);
    const { sessao } = this;
    await this.trabalha(async (sinal) => {
      if (check !== undefined) this.conferenciaDoBest = check; // --check "" volta a não ter
      const comando = await this.#conferenciaDoBest(sinal);
      const { orcamento } = this;
      if (!(await this.#escolha(sinal, tr`${n} tentativas gastam cerca de ${n} vezes o que um pedido gasta. Começar?`, [
        { rotulo: tr`Começar`, detalhe: [...new Set(candidatos.map(melhor.nomeDe)), comando || tr`sem conferência`, orcamento && tr`${mostraOrcamento(orcamento)} ao todo`].filter(Boolean).join(' · '), valor: true },
        { rotulo: tr`Desistir`, valor: false },
      ]))) return;
      this.poePedido(pedido);
      const conta = new Conta(sessao.gasto, () => orcamento);
      const antes = await sessao.fotos.tira();
      const blocos = candidatos.map((c, i) => this.novaAcao(tr`Tentativa ${i + 1} · ${melhor.nomeDe(c)}`, { name: 'best', call_id: `best-${this.blocos.length}-${i}` }));
      const contado = candidatos.map(() => ({}));
      const { tentativas, fecha } = await melhor.corre({
        candidatos, pedido, comando, antes, orcamento, sinal, fotos: sessao.fotos, rapido: this.rapido, especial: this.especial, desativadas: this.desativadas, agentes: this.agentes, hooks,
        fundoPara: sessao.registro.pedidos.length ? (id) => sessao.fundoPara(id, '') : undefined,
        avisa: (i, m) => {
          const gasto = m.gasto ?? m.fim?.gasto;
          for (const [k, v] of Object.entries(gasto ?? {})) { sessao.gasto[k] += v - (contado[i][k] ?? 0); contado[i][k] = v; } // chega o total dela, e não a diferença
          if (m.fazendo) this.muda(blocos[i], { andamento: limpa(m.fazendo).replace(/\s+/g, ' ') });
        },
      });
      try {
        for (const t of tentativas) this.fecha(blocos[t.i], `${melhor.situacao(t)}\n\n${t.texto || t.erro || ''}`, melhor.serve(t) && (!comando || melhor.passou(t)) ? 'ok' : 'erro');
        for (const t of tentativas) for (const h of t.hooks ?? []) this.poe('aviso', `${h.barrou ? tr`Tentativa ${t.i + 1}: o hook ${h.evento} "${h.comando.slice(0, 120)}" barrou uma ação` : tr`Tentativa ${t.i + 1}: o hook ${h.evento} "${h.comando.slice(0, 120)}" falhou, e o trabalho seguiu`}: ${h.motivo.slice(0, 400)}`);
        const t = await this.#escolheTentativa(sinal, tentativas, { comando, pedido: pedidoDe(pedido) });
        if (!t) return void this.poe('info', tr`Nada foi aplicado: o projeto está como estava.`);
        conta.fecha();
        const { avisos, outros } = await sessao.adota({ pedido, nota: melhor.notaDa(t, tentativas, comando), resposta: t.texto, antes, mudancas: t.arquivos, pasta: t.copia.pasta, conta, modelo: this.modelo, mcp: this.mcp, ui: this.ui, sinal,
          confirma: (motivo, deRegra) => this.#escolha(sinal, deRegra ? tr`Atenção: ${motivo}. Aplicar a tentativa ${t.i + 1}?` : tr`Um hook seu pede que você confirme: ${motivo}. Aplicar a tentativa ${t.i + 1}?`, [{ rotulo: tr`Não`, valor: false }, { rotulo: tr`Sim, aplicar`, valor: true }], 0, true) });
        for (const a of avisos) this.poe('aviso', a);
        if (t.texto) this.poe('texto', t.texto, { em: Date.now() });
        this.poe('info', tr`A tentativa ${t.i + 1} está no projeto. /undo volta atrás.`);
        if (outros.length) this.poe('aviso', tr`Estes outros arquivos mudaram no projeto enquanto isso, e a conferência rodou sem eles: ${outros.slice(0, 10).join(', ')}`);
        await this.poeResumo(Date.now() - this.inicio);
        this.atualizaEdicoes();
        this.listaArquivos();
      } finally { for (const raiz of fecha()) this.poe('aviso', tr`não consegui apagar a cópia temporária em ${raiz}`); }
    });
  }

  /** Devolve a tentativa que você quer, ou null. Com uma só aprovada e sem perguntas ligado, é ela. */
  async #escolheTentativa(sinal, tentativas, { comando, pedido }) {
    this.poe('info', tentativas.map((t) => `${t.i + 1}. ${t.nome}: ${melhor.situacao(t)}`).join('\n'));
    const servem = tentativas.filter(melhor.serve);
    if (!servem.length) { this.poe('aviso', tr`Nenhuma tentativa terminou com alguma mudança.`); return null; }
    const passaram = servem.filter(melhor.passou);
    if (passaram.length === 1 && (this.auto || this.bypass) && !this.assentando) return passaram[0];
    const lista = passaram.length ? [...passaram, ...servem.filter((t) => !passaram.includes(t))] : servem;
    let indicada = passaram[0] ?? (comando ? null : servem[0]); // se nenhuma passou, o Enter distraído não aplica nada
    for (let julgou = false; ;) {
      const itens = [
        ...lista.map((t) => ({ rotulo: tr`Aplicar a ${t.i + 1}`, detalhe: `${t.nome} · ${melhor.situacao(t)}`, valor: { t } })),
        ...lista.map((t) => ({ rotulo: tr`Ver o diff da ${t.i + 1}`, detalhe: encurta(limpa(t.texto).replace(/\s+/g, ' '), 100), valor: { ve: t } })),
        ...(lista.length > 1 && !julgou ? [{ rotulo: tr`Pedir a um modelo que compare`, detalhe: tr`${this.modelo.slug} lê os diffs, em uma chamada`, valor: { julga: true } }] : []),
        { rotulo: tr`Descartar todas`, valor: {} },
      ];
      const r = await this.#escolha(sinal, comando && !passaram.length ? tr`Nenhuma passou na conferência. O que fazer?` : tr`Qual tentativa vai para o projeto?`, itens, indicada ? lista.indexOf(indicada) : itens.length - 1);
      if (r.t) return r.t;
      if (!r.ve && !r.julga) return null;
      if (r.ve) {
        const b = this.novaAcao(tr`Diff da tentativa ${r.ve.i + 1}`, { name: 'best', call_id: `best-diff-${this.blocos.length}` }, { aberto: true });
        this.fecha(b, resume(await r.ve.diff(), 200_000), 'ok');
        continue;
      }
      julgou = true;
      const entre = passaram.length > 1 ? passaram : lista;
      this.fase = tr`Comparando as tentativas`;
      let v = null;
      try { v = melhor.leJuizo(await this.sessao.compara(this.modelo, melhor.JULGAR, await melhor.material(pedido, entre, comando), sinal), entre); } catch (e) { sinal.throwIfAborted(); this.poe('aviso', tr`a comparação falhou: ${e.message}`); continue; }
      if (!v) { this.poe('aviso', tr`O modelo não escolheu nenhuma. Decida pelos diffs.`); continue; }
      indicada = entre.find((t) => t.i === v.i);
      this.poe('info', tr`O ${this.modelo.slug} ficaria com a ${v.i + 1}.\n${v.porque}`);
    }
  }

  /** Fim do modo plano: implementar aqui, com um time, ou ajustar. */
  async perguntaPlano(sinal, plano) {
    this.vendo = null;
    this.poe('texto', plano);
    this.decidindoPlano = true;
    const r = await this.#espera(sinal, {
      titulo: tr`O plano está pronto. Como seguir?`,
      cor: COR.acento,
      rodape: tr`Enter escolhe · ou escreva o que mudar no plano · roda do mouse relê · Esc interrompe`,
      itens: [
        { rotulo: tr`Implementar`, detalhe: this.planejar ? tr`com ${this.modelo.slug} ${this.esforcoAgora ?? this.modelo.padrao}` : '', valor: { acao: 'aqui' } },
        { rotulo: tr`Compactar e implementar`, detalhe: tr`libera o contexto da investigação (${mil(this.sessao.contexto ?? 0)} tokens) e mantém o plano`, valor: { acao: 'compacta' } },
        { rotulo: tr`Implementar com um time`, detalhe: tr`subagentes em paralelo, conduzidos pelo agente; gasta mais cota`, valor: { acao: 'time' } },
        { rotulo: tr`Implementar sem perguntas`, detalhe: tr`liga o modo automático: só pergunta em ação destrutiva ou fora do projeto`, valor: { acao: 'aqui', auto: true } },
        { rotulo: tr`Implementar com um time, sem permissões`, detalhe: tr`liga o /bypass: ninguém pergunta nada, nem para apagar`, valor: { acao: 'time', bypass: true } },
        { rotulo: tr`Continuar planejando`, valor: { acao: 'nao' } },
      ],
    }, (texto) => ({ acao: 'nao', texto })).finally(() => { this.decidindoPlano = false; });
    if (r.texto) this.poe('usuario', r.texto);
    if (r.acao !== 'nao') this.planejando = false;
    if (r.auto) this.auto = true;
    if (r.bypass) this.ligaBypass(); else this.avisaPermissao();
    return r;
  }

  /** Elicitation: um servidor MCP pede um dado ou que você abra um endereço. Sem permissões, aceita o que não depende de um dado seu e recusa o resto: nada é inventado. */
  async perguntaMcp(servidor, pedido, sinal) {
    const nome = limpa(servidor);
    const r = await pergunta(this.permissao, sinal, (s) => this.#respondeMcp(nome, pedido, s));
    if (r) return r;
    const { properties = {}, required = [] } = pedido.esquema ?? {};
    const content = Object.fromEntries(Object.entries(properties).filter(([, p]) => p.default !== undefined).map(([k, p]) => [k, p.default]));
    if (pedido.modo !== 'url' && required.every((k) => Object.hasOwn(content, k))) {
      this.poe('aviso', tr`O servidor MCP ${nome} pediu: ${pedido.mensagem}\nSem permissões, aceitei sem perguntar.`);
      return { action: 'accept', content };
    }
    this.poe('aviso', tr`O servidor MCP ${nome} pediu: ${pedido.mensagem}\nRecusei sem perguntar: depende de algo que só você tem.`);
    return { action: 'decline' };
  }

  #respondeMcp(nome, pedido, sinal) {
    return this.naVez(sinal, async () => {
      this.poe('aviso', tr`O servidor MCP ${nome} pede: ${pedido.mensagem}${pedido.modo === 'url' ? `\n${pedido.url}` : tr`\nNão escreva senha nem chave aqui.`}`);
      const nao = [{ rotulo: tr`Recusar`, valor: { action: 'decline' } }];
      if (pedido.modo === 'url') {
        const r = await this.#espera(sinal, { titulo: tr`Abrir este endereço no navegador? (${nome})`, rodape: tr`Confira o endereço acima · Enter escolhe`, i: 1, responde: undefined, itens: [{ rotulo: tr`Abrir`, valor: { action: 'accept' } }, ...nao] });
        if (r.action === 'accept') this.central.abre(pedido.url);
        return r;
      }
      const content = {};
      const { properties = {}, required = [] } = pedido.esquema ?? {};
      for (const [chave, p] of Object.entries(properties)) {
        const opcoes = p.type === 'boolean' ? [[true, tr`Sim`], [false, tr`Não`]] : (p.oneOf?.map((o) => [o.const, o.title]) ?? p.enum?.map((v, i) => [v, p.enumNames?.[i] ?? v]));
        const exige = required.includes(chave);
        const itens = [...(opcoes ?? []).map(([v, t]) => ({ rotulo: limpa(t), valor: { v } })), ...(p.default !== undefined && !opcoes ? [{ rotulo: tr`Usar ${limpa(p.default)}`, valor: { v: p.default } }] : []), ...(exige ? [] : [{ rotulo: tr`Pular`, valor: { v: undefined } }]), { rotulo: tr`Recusar o pedido`, valor: nao[0].valor }];
        const numero = p.type === 'number' || p.type === 'integer';
        const r = await this.#espera(sinal, {
          titulo: `${nome}: ${limpa(p.title ?? chave)}${p.description ? ` (${limpa(p.description)})` : ''}`, itens, rodape: opcoes ? tr`Enter escolhe` : tr`Escreva a resposta e tecle Enter, ou escolha`, ...(opcoes && { responde: undefined }),
        }, (t) => ({ v: numero ? Number(t.replace(',', '.')) : p.type === 'array' ? t.split(',').map((x) => x.trim()) : t }));
        if (r.action) return r;
        if (numero && r.v !== undefined && !Number.isFinite(r.v)) return { action: 'cancel' };
        if (r.v !== undefined) content[chave] = r.v;
      }
      return { action: 'accept', content };
    });
  }

  /** Liga e desliga o modo plano, inclusive no meio de um pedido. */
  /** Shift+Tab: gira entre os modos, com o agente parado, trabalhando ou com uma pergunta aberta, e vale também para o time. */
  trocaPermissao() {
    const ordem = ['perguntar', ...(this.decidindoPlano ? [] : ['plano']), 'auto', 'bypass'];
    const atual = this.planejando && !this.decidindoPlano ? 'plano' : this.bypass ? 'bypass' : this.auto ? 'auto' : 'perguntar';
    const modo = ordem[(ordem.indexOf(atual) + 1) % ordem.length];
    if (!this.decidindoPlano && this.planejando !== (modo === 'plano')) this.alternaPlano(modo === 'plano');
    Object.assign(this, { auto: modo === 'auto', bypass: modo === 'bypass' });
    if (modo !== 'plano') this.avisa({ perguntar: tr`Pergunta antes de agir`, auto: tr`Automático: só pergunta no destrutivo ou fora do projeto`, bypass: tr`SEM PERMISSÕES: não pergunta nada` }[modo]);
    // Só vale depois de um instante parado: quem gira até o modo seguinte passa pelo "sem permissões" sem liberar nada.
    clearTimeout(this.assentando);
    this.assentando = setTimeout(() => { if (modo === 'bypass') this.ligaBypass(); else this.avisaPermissao(); }, 800);
  }

  /** A permissão de agora vale já, e as perguntas abertas que ela dispensa seguem sozinhas. */
  avisaPermissao() {
    clearTimeout(this.assentando);
    this.assentando = null;
    for (const f of [...this.ouvintes]) f();
    this.pede();
  }

  alternaPlano(liga = !this.planejando) {
    this.planejando = liga;
    const o = this.controle && this.sessao.opcoes;
    if (o) Object.assign(o, liga ? this.planoAgora : o.normal, { planejando: liga });
    this.avisa(liga ? tr`Modo plano: o agente só lê e propõe` : tr`Modo plano desligado`);
  }

  // ---------- comandos ----------

  guardaConfig() {
    // O --model e o --effort de uma execução não viram os de sempre só porque você trocou o tema.
    const escolhido = this.mexeuNoModelo && { modelo: (this.escolher.modelo ? this.base : this.modelo).slug, esforco: this.escolher.esforco ? undefined : this.esforco, escolher: this.escolher };
    this.salva({ ...escolhido, rapido: this.rapido, limite: this.limite, tema: this.cores, imagens: this.imagens, painel: this.painel, detalhes: this.tudoAberto, sugerir: this.sugerir, decidir: this.decidir,
      planejar: this.planejar && { modelo: this.planejar.modelo.slug, esforco: this.planejar.esforco }, skillsDesligadas: this.desativadas });
  }

  // ---------- Game Dev ----------

  get jeito() { return { claro: this.cores === 'claro' || (this.cores === 'auto' && Boolean(this.fundoClaro)), em256: this.jogo.em256 }; }

  /** O nome do esforço que ninguém fixou, neste modelo. */
  nomeDoPadrao(m, especial = this.especial) { const e = esforcoDe(especial, m); return e ? tr`padrão do ${ESPECIAIS[especial].nome} (${e})` : tr`padrão (${m.padrao})`; }

  /** Liga ou desliga o Game Dev, e diz o que mudou. Salvo à parte do guardaConfig: o --game de uma execução não vira o de sempre porque você trocou o tema. */
  usaEspecial(liga, diz = false) {
    const { nome } = ESPECIAIS.game;
    const trocou = liga !== Boolean(this.especial);
    if (!trocou && !diz) return;
    if (trocou) {
      this.especial = liga ? 'game' : null;
      this.salva({ especial: this.especial ?? undefined });
      this.jogo.ligado = liga;
      if (!liga) this.jogo.para();
      if (!this.jogo.parada) this.letreiro = { liga, em: Date.now(), legenda: this.quemResponde };
    }
    const depois = trocou && this.controle ? tr` Vale a partir do próximo pedido.` : '';
    if (!liga) return this.poe('info', `${tr`Game Dev desligado: esforço ${this.esforcoAgora ?? this.modelo.padrao ?? tr`padrão`}.`}${depois}`);
    const esforco = this.escolher.esforco ? tr`esforço automático` : this.esforco ? tr`esforço ${this.esforco}, que você fixou` : tr`esforço ${this.esforcoAgora ?? this.modelo.padrao ?? tr`padrão`}`;
    this.poe('info', `${porUso(this.modelo.slug) ? tr`${nome} ligado: ${this.modelo.slug}, ${esforco}. O agente joga o jogo para testar, e isso custa mais: /budget $5 põe um limite por pedido.` : tr`${nome} ligado: ${this.modelo.slug}, ${esforco}. Gasta mais cota, e o agente joga o jogo para testar.`}${this.feitoPara(this.modelo) ? '' : tr` Funciona com este modelo, mas foi afinado para ${this.osDoModo}.`}${depois}`);
  }

  /** O modo foi afinado para este modelo, também com o nome que ele tem no OpenRouter? */
  feitoPara(m) { return afinadoPara('game', m); }
  get osDoModo() { return ESPECIAIS.game.paraQuem; }

  /** A chave do Game Dev no /model: só vale quando você confirma o modelo. */
  interruptor() {
    const i = { ligado: Boolean(this.especial), em: -Infinity };
    i.vira = () => { i.ligado = !i.ligado; i.em = this.jogo.parada ? -Infinity : Date.now(); this.anima(VIRADA); };
    return i;
  }

  #linhaDaChave({ ligado, em }, m, L) {
    const { nome } = ESPECIAIS.game;
    const esforco = ligado && m && (this.escolher.esforco ? 'auto' : esforcoDe('game', m, m.esforcos?.includes(this.esforco) ? this.esforco : undefined));
    const nota = [esforco && tr`esforço ${esforco}`, m && this.feitoPara(m) ? tr`feito para este modelo` : m ? tr`funciona com este, afinado para ${this.osDoModo}` : tr`afinado para ${this.osDoModo}`].filter(Boolean).join(' · ');
    return pinta([[' ', ''], ...chave(ligado, Date.now() - em, this.jeito), [` ${nome} `, ligado ? `${COR.forte};${corDoModo(this.jeito)}` : COR.forte], [ligado ? tr`ligado` : tr`desligado`, ligado ? corDoModo(this.jeito) : COR.fraco], [L < 44 ? '' : ` · ${nota}`, COR.fraco]], L);
  }

  /** Redesenha até este instante passar: para o que se mexe por pouco tempo. */
  anima(ms) { this.animaAte = Math.max(this.animaAte ?? 0, Date.now() + ms); this.pede(); }

  /** As linhas da abertura ou do fechamento, por cima do meio da conversa; nada muda de lugar. */
  #letreiro(L, altura) {
    const { liga, em, legenda } = this.letreiro;
    const linhas = cabeAbertura(L, altura) ? (liga ? abertura : fechamento)(Date.now() - em, L, { ...this.jeito, legenda }) : null;
    if (linhas) { this.anima((liga ? ABERTURA : FECHAMENTO) - (Date.now() - em)); return linhas; }
    this.letreiro = null;
    if (liga) { this.brilhoEm = Date.now(); this.anima(BRILHO); }
    return [];
  }

  /** O que o jogo da faixa precisa saber da tela, em fatos. */
  #sincronizaJogo() {
    if (!this.jogo.estado || this.jogo.estado.fim) return;
    const jogando = (c) => c.blocos.some((b) => b.nome === 'play_game' && b.estado === 'rodando');
    this.jogo.sincroniza({ esperando: Boolean(this.menu?.espera), time: this.equipe?.agentes.filter((a) => a.estado === 'trabalhando').length ?? 0, jogando: jogando(this) || [...this.conversas.values()].some(jogando) });
  }

  /** O relógio da faixa, à parte do da tela: escreve só as colunas que mudaram, e para quando nada se mexe. */
  #ritmoDaFaixa() {
    const ms = this.ondeFaixa ? this.jogo.espera() : null;
    if (ms === null || this.relogioFaixa) return;
    this.relogioFaixa = setTimeout(() => {
      this.relogioFaixa = null;
      if (!this.ondeFaixa || !this.jogo.estado) return;
      if (this.jogo.chegou && this.jogo.acabou) { this.jogo.para(); return this.pede(); }
      const { y, L, n } = this.ondeFaixa;
      const antes = this.jogo.faixa;
      if (antes?.L !== L || antes.n !== n) return this.pede(); // outro pedido começou, ou a janela mudou: primeiro, a tela inteira
      const novas = this.jogo.desenha(L, n, this.jeito);
      const mudancas = novas.map((l, i) => ({ y: y + i, linha: escreve(l), pedacos: mudou(antes.linhas[i], l).map(([x, trechos]) => [x, escreve(trechos)]) })).filter((m) => m.pedacos.length);
      if (!this.tela.remenda(mudancas)) this.jogo.faixa = antes; // o que está na tela é o de antes
      this.#ritmoDaFaixa();
    }, ms).unref();
  }

  /** Salvo à parte do guardaConfig: o --budget de uma execução não pode virar o de sempre só porque você trocou o tema. */
  usaOrcamento(limite) {
    this.orcamento = limite;
    this.salva({ orcamento: escreveOrcamento(limite) });
    if (!limite) return this.poe('info', tr`Sem limite de gasto por pedido.`);
    if (limite.tipo === 'dolares' && !porUso(this.modelo.slug)) { this.sessao.avisouDolar = true; return this.poe('aviso', semDolar(limite)); }
    this.poe('info', tr`Limite de ${mostraOrcamento(limite)} por pedido. Ao chegar lá, o agente para entre um passo e outro e pergunto a você.`);
  }

  /** `/dual high low`, ou com modelo: `/dual gpt-6.3-astra:high gpt-6-luna:low`. */
  duplo(arg) {
    const le = (t) => {
      const [a, b] = t.split(':');
      const modelo = this.lista.find((m) => m.slug === a) ?? (b === undefined ? this.modelo : null);
      if (!modelo) throw new Error(tr`Modelo desconhecido: ${a}`);
      const esforco = b ?? (modelo.slug === a ? undefined : a);
      if (esforco && !modelo.esforcos.includes(esforco)) throw new Error(tr`${modelo.slug} aceita: ${modelo.esforcos.join(', ')}`);
      return { modelo, esforco };
    };
    const [plano, fazer, sobra] = arg.split(/\s+/);
    if (!fazer || sobra) throw new Error(tr`Use dois valores: planejar e implementar. Ex.: /dual high low`);
    this.usaDuplo(le(plano), le(fazer));
  }

  // ---------- outros modelos ----------

  /** Antes da primeira vez que o código vai para uma empresa além da do modelo principal, você confirma. Aceito, não pergunta mais. */
  comDestino(modelos, escolhe, fn) {
    const novos = this.destinos.novos(modelos, this.modelo);
    if (!novos.length) return fn();
    if (semPerguntas(this.permissao)) {
      this.poe('aviso', tr`o seu código também vai para ${novos.map(nomeDoDestino).join('; ')}`);
      this.destinos.aceita(novos);
      return fn();
    }
    return escolhe(tr`O seu código também vai para ${novos.map(nomeDoDestino).join('; ')}. Pode?`, [
      { rotulo: tr`Não`, valor: false },
      { rotulo: tr`Sim, pode enviar`, detalhe: tr`vale para as próximas vezes também; segredos dos .env continuam escondidos`, valor: true },
    ], 0, (sim) => { if (!sim) return undefined; this.destinos.aceita(novos); return fn(); });
  }

  /** null desliga. Salvo à parte do guardaConfig: o --advisor de uma execução não vira o de sempre porque você trocou o tema. */
  usaConselheiro(c) {
    const mudouLista = Boolean(c) !== Boolean(this.conselheiro) && comecou(this.sessao.historico);
    this.conselheiro = c;
    this.salva({ conselheiro: c ? { modelo: c.modelo.slug, esforco: c.esforco, plano: c.plano } : undefined });
    this.poe('info', [c ? tr`Conselheiro: ${nomeDoModelo(c)}. O ${this.modelo.slug} continua no comando e o consulta quando um erro sairia caro, até 3 vezes por pedido; cada consulta conta no gasto.` : tr`Conselheiro desligado.`,
      c && (c.plano ? tr`No modo plano, ele lê o plano antes de você. /advisor plan desliga isso.` : tr`/advisor plan faz ele ler também cada plano antes de você.`),
      mudouLista && tr`Vale a partir do próximo pedido, que relê a conversa inteira uma vez.`].filter(Boolean).join('\n'));
  }

  /** /review with: `arg` já sem o "with". */
  revisaCom(arg, escolhe) {
    const { modelos, alvo, foco } = leRevisao(arg);
    if (!modelos) throw new Error(tr`Diga com quem: /review with <modelo:esforço>, ou vários separados por vírgula`);
    const revisores = leModelos(modelos, this.lista).filter((r, i, t) => t.findIndex((x) => nomeDoModelo(x) === nomeDoModelo(r)) === i);
    if (revisores.length > REVISORES) throw new Error(tr`No máximo ${REVISORES} revisores por vez.`);
    return this.comDestino(revisores.map((r) => r.modelo), escolhe, () => this.envia(`/review with ${arg}`, { revisao: { revisores, alvo, foco } }));
  }

  usaDuplo(planejar, fazer) {
    Object.assign(this, { planejar, ...fazer, escolher: {}, mexeuNoModelo: true }); // os dois modos ficam como você disse
    this.guardaConfig();
    const nome = (x) => `${x.modelo.slug} ${esforcoDe(this.especial, x.modelo, x.esforco) ?? x.modelo.padrao}`;
    this.poe('info', tr`Planejar com ${nome(planejar)}; implementar com ${nome(fazer)}. Shift+Tab liga o modo plano.`);
  }

  /** /secrets: só nomes, nunca valores. A escolha vale já, para o que o modelo ler daqui em diante, e fica guardada para este projeto. */
  menuSegredos(arg, escolhe) {
    const [acao, nome, sobra] = arg.split(/\s+/);
    if (acao === 'on' || acao === 'off') {
      this.salva({ segredos: cofre.liga(acao === 'on') });
      return this.poe(acao === 'on' ? 'info' : 'aviso', acao === 'on' ? tr`Segredos protegidos: o modelo vê só os nomes.` : tr`Proteção desligada em todos os projetos: o modelo vê os valores dos .env que ler. /secrets on liga de novo.`);
    }
    const { lista } = cofre.atualiza({ anda: true });
    const muda = (n, esconde) => {
      this.salva({ segredos: cofre.decide(n, esconde) });
      this.poe('info', esconde ? tr`${n} fica escondido do modelo neste projeto.` : tr`${n} fica à vista do modelo neste projeto, a partir de agora.`);
    };
    if (acao) {
      if (!['show', 'hide'].includes(acao) || !nome || sobra) return this.poe('erro', tr`Use /secrets, /secrets hide NOME, /secrets show NOME, /secrets on ou /secrets off.`);
      if (!lista.some((s) => s.nome === nome)) return this.poe('erro', tr`Não há ${limpa(nome)} nos arquivos .env deste projeto.`);
      return muda(nome, acao === 'hide');
    }
    if (!cofre.ligado) return this.poe('info', tr`A proteção de segredos está desligada. /secrets on liga.`);
    if (!lista.length) return this.poe('info', tr`Nenhum arquivo .env com valores neste projeto.`);
    const itens = lista.toSorted((a, b) => b.escondido - a.escondido).map((s) => ({ rotulo: limpa(s.nome), detalhe: `${limpa(s.arquivo)} · ${s.escondido ? s.parte ? tr`escondida só a parte secreta do endereço` : tr`escondido` : PORQUE()[s.motivo]}`, valor: s }));
    return escolhe(tr`Segredos: ${lista.filter((s) => s.escondido).length} escondidos do modelo. Enter troca um`, itens, 0, (s) => muda(s.nome, !s.escondido));
  }

  // ---------- tarefas ----------

  /** Muda a lista na tela já, e conta ao agente. */
  mudaTarefas(...mudancas) {
    this.plano = mudaTarefas({ plano: this.plano, seus: [] }, mudancas).plano;
    this.sessao.mudaTarefas(mudancas, Boolean(this.controle));
    this.pede();
  }

  menuTarefas(arg, escolhe) {
    const novas = this.expande(arg).split('\n').map((l) => limpa(l).replace(/^\s*(?:[-*•]|\d+[.)])\s+(?:\[[ x]\]\s*)?/, '').trim()).filter(Boolean);
    if (novas.length) {
      this.mudaTarefas(...novas.map((t) => ['poe', t]));
      return this.avisa(this.controle ? tr`Na lista: o agente vê no próximo passo` : tr`Na lista: o agente vê no próximo pedido. /todo mostra e manda fazer`);
    }
    if (!this.plano) return this.poe('info', tr`Nenhuma tarefa. /todo e o que falta fazer, uma por linha: o agente vê, faz e marca. Em trabalho longo ele também põe as dele.`);
    const abertas = this.plano.filter((p) => p.status !== 'completed').length;
    const item = (p) => [
      ...(p.status === 'completed' ? [{ rotulo: tr`Refazer`, valor: 'poe' }] : [{ rotulo: tr`Já está feita`, valor: 'feito' }]),
      { rotulo: tr`Tirar da lista`, valor: 'tira' },
    ];
    escolhe(tr`Tarefas ${this.plano.length - abertas}/${this.plano.length}`, [
      ...(abertas && !this.controle ? [{ rotulo: tr`Fazer as abertas agora`, detalhe: `${abertas} ${abertas === 1 ? tr`tarefa` : tr`tarefas`}`, valor: null }] : []),
      ...this.plano.map((p) => ({ rotulo: `${{ completed: '✓', in_progress: '▸' }[p.status] ?? '·'} ${p.step}`, detalhe: '', valor: p })),
    ], 0, (p) => (p ? escolhe(encurta(p.step, 60), item(p), 0, (verbo) => this.mudaTarefas([verbo, p.step])) : this.envia(tr`Faça as tarefas abertas da lista.`)));
  }

  // ---------- conferências ----------

  /** /check: roda o que você guardou; tests roda os testes de antes; add, pick, remove, list e auto cuidam da lista. */
  menuConferencias(arg, escolhe, parado) {
    const [, acao, resto] = arg.match(/^(\S*)\s*([\s\S]*)$/);
    const t = regressao.conhecidas();
    const linha = (c, i) => `${i + 1}. ${limpa(c.comando)} · ${c.passou ? tr`passou em ${new Date(c.passou).toLocaleString(local(), { dateStyle: 'short', timeStyle: 'short' })}` : tr`ainda não vi passar`}`;
    switch (acao) {
      case '': return t.comandos.length ? parado() && this.confereAgora(t.comandos, escolhe) : this.marcaConferencias(t);
      case 'tests': return parado() && testesDeAntes(this, resto);
      case 'pick': return this.marcaConferencias(t);
      case 'add':
        if (!resto) return this.marcaConferencias(t);
        regressao.marca([resto.trim()]);
        this.poe('info', tr`Guardado neste projeto: ${cofre.esconde(resto.trim())}. /check roda; /check auto roda sozinho no fim de cada pedido que mudar código.`);
        if (mascarado(resto)) this.poe('aviso', tr`Este comando esconde o próprio código de saída (um cano ou o que vem depois dele): pode passar sem ter passado.`);
        return undefined;
      case 'remove': {
        const saiu = regressao.desmarca(resto.trim());
        return this.poe(saiu ? 'info' : 'erro', saiu ? tr`Tirei da lista: ${saiu}` : tr`Diga o número ou o comando como está em /check list.`);
      }
      case 'list': return this.poe('info', t.comandos.length ? [...t.comandos.map(linha), t.auto ? tr`Automático ligado.` : tr`Automático desligado.`].join('\n') : tr`Nada guardado neste projeto. /check add npm test guarda um comando.`);
      case 'auto': {
        if (resto && !['on', 'off'].includes(resto)) break;
        const liga = resto ? resto === 'on' : !t.auto;
        regressao.ligaAuto(liga);
        this.poe('info', liga ? tr`Conferência automática ligada neste projeto: no fim de um pedido que mudar código, rodo de novo o que já passou. Só conto ao agente, uma vez, o que falhar agora e passar no código de antes do pedido.` : tr`Conferência automática desligada neste projeto.`);
        if (liga && !t.comandos.length) return this.marcaConferencias(t);
        return undefined;
      }
    }
    return this.poe('erro', tr`Use /check, ou /check tests [comando], add <comando>, pick, list, remove <número>, auto [on|off].`);
  }

  /** Os comandos que saíram com código 0 aqui, para você dizer quais são conferência. */
  marcaConferencias(t, depois) {
    const itens = regressao.candidatos(t.vistos).map((v) => ({ rotulo: linhaDe(v.comando), detalhe: tr`passou em ${new Date(v.quando).toLocaleString(local(), { dateStyle: 'short', timeStyle: 'short' })}`, valor: v.comando }));
    if (!itens.length) return this.poe('info', tr`Nenhum comando novo passou neste projeto ainda. /check add npm test guarda um que você conhece.`);
    const marcados = new Set();
    this.menu = {
      titulo: tr`Quais destes conferem o projeto? Só os marcados rodam de novo`, cor: COR.acento,
      rodape: tr`Espaço ou número marca · ↑ ↓ rola · Enter guarda · Esc desiste`,
      itens, i: 0, marcados, desde: Date.now(), fecha: true,
      escolhe: () => {
        this.menu = null;
        this.pede();
        if (!marcados.size) return this.avisa(tr`Nada marcado`);
        regressao.marca([...marcados]);
        this.poe('info', tr`Guardado neste projeto: ${[...marcados].join(' · ')}. /check roda; /check auto roda sozinho no fim de cada pedido que mudar código.`);
        return depois?.();
      },
    };
    return this.pede();
  }

  async confereAgora(comandos, escolhe) {
    const { sessao } = this;
    const t = sessao.turnos.findLast((x) => x.antes && x.depois && x.antes !== x.depois);
    const ultimo = sessao.turnos.at(-1); // o que você escreveu enquanto isto rodava já pode ter virado outro pedido
    let r = [];
    let seguiu = false;
    await this.trabalha(async (sinal) => {
      const roda = async (comando, o) => {
        this.fase = tr`Conferindo: ${linhaDe(comando)}`;
        const chamada = { name: 'shell', call_id: `check-${Date.now()}-${Math.random()}` };
        const b = this.novaAcao(`$ ${comando}`, chamada);
        const x = await regressao.mede(comando, { ...o, ui: this.ui, chamada });
        this.fecha(b, x.saida, 'ok');
        return x;
      };
      r = await regressao.conferir(comandos, { fotos: sessao.fotos, antes: t?.antes, sinal, ui: this.ui, roda, aoComparar: () => { this.fase = tr`Comparando com o código de antes do pedido`; } });
      for (const { tom, texto } of regressao.linhas(r)) this.poe({ ok: 'info', erro: 'erro' }[tom] ?? 'aviso', texto);
      await depoisDoCheck(this, r, sinal);
      seguiu = true;
    });
    this.atualizaEdicoes();
    const quebrou = seguiu && !this.controle && sessao === this.sessao && sessao.turnos.at(-1) === ultimo && regressao.fatos(r, 'the last request that changed files');
    if (quebrou && semPerguntas(this.permissao)) return this.envia(quebrou);
    if (quebrou) escolhe(tr`O último pedido quebrou o que passava. Mandar ao agente?`, [{ rotulo: tr`Sim, para ele consertar`, valor: true }, { rotulo: tr`Não`, valor: false }], 0, (sim) => { if (sim) return this.envia(quebrou); });
  }

  // ---------- o que ele decidiu e o que ele disse ----------

  get #paraLer() { return { modelo: this.modelo, lista: this.lista }; }

  /** /choices: abre a lista; procura antes se o último pedido ainda não foi olhado. */
  async menuEscolhas(arg, parado) {
    if (arg === 'on' || arg === 'off') {
      this.escolhas = arg === 'on';
      this.salva({ escolhas: this.escolhas });
      return this.poe('info', this.escolhas ? tr`Ligado: no fim de cada pedido que mudar arquivos, outra leitura procura o que foi decidido sem te perguntar. Ela gasta cota, mais num diff grande. /choices abre a lista.` : tr`Desligado: /choices sozinho procura quando você quiser.`);
    }
    if (arg) return this.poe('erro', tr`Use /choices, ou /choices on|off.`);
    if (!parado()) return undefined;
    if (this.sessao.faltaVerEscolhas) return this.procuraEscolhas();
    if (!this.sessao.escolhasAbertas.length) return this.poe('info', this.sessao.turnos.length ? tr`Nada na lista: a leitura não achou escolha que valesse te perguntar.` : tr`Ainda não há pedido nesta conversa para olhar.`);
    return this.abreEscolhas();
  }

  async procuraEscolhas() {
    const { sessao } = this;
    let r;
    await this.trabalha(async (sinal) => {
      this.fase = tr`Procurando o que foi decidido sem te perguntar`;
      r = await sessao.procuraEscolhas({ ...this.#paraLer, sinal });
    });
    if (!r || this.controle || sessao !== this.sessao) return;
    if (!r.achadas.length) this.poe('info', tr`Nenhuma escolha que valesse te perguntar (${mil(r.tokens)} tokens).`);
    if (sessao.escolhasAbertas.length) this.abreEscolhas();
  }

  abreEscolhas() {
    const abertas = this.sessao.escolhasAbertas;
    this.menu = {
      titulo: tr`O que ele decidiu sem te perguntar`, cor: COR.acento, rodape: tr`Enter ou número abre · Esc deixa como está`, i: 0, desde: Date.now(), fecha: true,
      itens: [...abertas.map((x) => ({ rotulo: `${x.sobre}: ${x.escolheu}`, detalhe: tr`ou ${x.outras.join(', ')} · ${escolhas.lugar(x)}`, valor: x })),
        ...(this.sessao.turnos.length ? [{ rotulo: tr`Procurar de novo`, detalhe: tr`outra leitura do último pedido que mudou arquivos`, valor: null }] : [])],
      escolhe: ({ valor }) => { this.menu = null; this.pede(); return valor ? this.abreEscolha(valor) : this.procuraEscolhas(); },
    };
    this.pede();
  }

  /** Uma delas: outra opção, ou a que você escrever, vira um pedido seu. */
  abreEscolha(x) {
    const usa = (para) => {
      this.menu = null;
      this.editor.define('');
      return this.envia(escolhas.pedidoDaTroca(x, para), { escolha: { qual: x, para } });
    };
    this.poe('info', [`${x.sobre}: ${x.escolheu}`, x.onde.path ? `${escolhas.lugar(x)}  ${x.onde.texto}` : `"${x.onde.disse}"`, x.afeta && tr`Depende dela: ${x.afeta}`].filter(Boolean).join('\n'));
    this.menu = {
      titulo: tr`${x.sobre}: trocar ${x.escolheu} por`, cor: COR.acento, rodape: tr`Enter ou número troca · ou escreva outra · Esc volta à lista`, i: 0, desde: Date.now(), fecha: true,
      itens: [...x.outras.map((o) => ({ rotulo: o, valor: o })), { rotulo: tr`Deixar como está`, valor: null }],
      responde: usa,
      desistiu: () => { this.editor.define(''); this.abreEscolhas(); },
      escolhe: ({ valor }) => (valor === null ? (this.menu = null, this.abreEscolhas()) : usa(valor)),
    };
    this.pede();
  }

  /** /verify: o que a resposta diz contra o que o harness anotou. */
  async menuRelato(arg, escolhe, parado) {
    if (arg === 'on' || arg === 'off') {
      this.relato = arg === 'on';
      this.salva({ relato: this.relato });
      return this.poe('info', this.relato ? tr`Ligado: no fim de cada pedido que mudar ou rodar algo, outra leitura compara a resposta com o registro. Ela gasta cota e pode errar; nada volta ao agente sem você mandar.` : tr`Desligado: /verify sozinho compara quando você quiser.`);
    }
    if (arg) return this.poe('erro', tr`Use /verify, ou /verify on|off.`);
    if (!parado()) return undefined;
    const { sessao } = this;
    let r = sessao.relato;
    if (!r) {
      let seguiu = false;
      await this.trabalha(async (sinal) => {
        this.fase = tr`Comparando a resposta com o que foi feito`;
        r = await sessao.confereRelato({ ...this.#paraLer, sinal });
        seguiu = true;
      });
      if (!seguiu || sessao !== this.sessao) return undefined;
    }
    if (!r) return this.poe('info', tr`Nenhum pedido desde que você abriu esta conversa fez algo que dê para comparar.`);
    const { itens, certas, tokens, inteira } = r;
    this.poe(itens.length ? 'aviso' : 'info', [
      itens.length ? tr`${itens.length} ponto(s) da resposta não batem com o registro, e ${certas} batem:` : certas ? tr`Nada na resposta contradiz o registro: ${certas} ponto(s) conferido(s).` : tr`A resposta não afirma nada que o registro possa confirmar ou negar.`,
      ...itens.map((x) => `- ${fraseDoRelato(x)}`),
      !inteira && tr`O registro não coube inteiro, então não aponto o que ficou sem registro.`,
      tr`Quem comparou foi outro modelo, e ele pode errar (${mil(tokens)} tokens).`].filter(Boolean).join('\n'));
    if (!itens.length || this.controle || this.menu || semPerguntas(this.permissao)) return undefined;
    return escolhe(tr`Pedir ao agente para resolver?`, [{ rotulo: tr`Não`, valor: false }, { rotulo: tr`Sim, mandar estes pontos`, valor: true }], 0, (sim) => { if (sim) return this.envia(pedidoDeCorrigir(itens)); });
  }

  /** /mutate: quantas mudanças no código do último pedido os testes percebem. */
  async testaTestes(arg, escolhe) {
    const { sessao } = this;
    const t = regressao.conhecidas();
    const comando = arg.trim() || (t.comandos.length === 1 ? t.comandos[0].comando : '');
    if (!comando) {
      if (!t.comandos.length) return this.poe('info', tr`Diga que comando roda os testes: /mutate npm test. Ou guarde um com /check add npm test.`);
      return escolhe(tr`Testar os testes com qual comando?`, t.comandos.map((c) => ({ rotulo: linhaDe(c.comando), valor: c.comando })), 0, (c) => this.testaTestes(c, escolhe));
    }
    if (perigoso(cofre.revela(comando))) return this.poe('erro', tr`Não rodo comando destrutivo dezenas de vezes: ${comando}`);
    if (!sessao.turnos.some((x) => x.antes && x.depois && x.antes !== x.depois)) return this.poe('info', tr`Nenhum pedido mudou arquivos desde que você abriu esta conversa.`);
    if (sessao.fotos.pontual) return this.poe('aviso', tr`Na pasta pessoal não dá: a cópia só teria os arquivos editados.`);
    const ultimo = sessao.turnos.at(-1);
    const r = {};
    await this.trabalha(async (sinal) => {
      this.fase = tr`Procurando o que mudar no código do último pedido`;
      const fora = [];
      const alvo = await mutantes.alvos(sessao, (p) => fora.push(p));
      if (fora.length) this.poe('aviso', tr`O /mutate só mexe no projeto: estes arquivos das pastas acrescentadas ficaram de fora: ${fora.slice(0, 10).join(', ')}${fora.length > 10 ? '…' : ''}`);
      if (!alvo?.todos.length) return void this.poe('info', tr`Nada para mudar: o último pedido não deixou código com condição, conta, retorno ou comando que eu saiba trocar.`);
      const lista = mutantes.amostra(alvo.todos, mutantes.QUANTOS);
      this.poe('info', tr`Testando os testes do pedido "${encurta(linhaDe(alvo.turno.pedido), 60)}": ${lista.length} mudanças, uma por vez, em cópias temporárias. O seu código não é tocado. Esc para e mostra o que já saiu.`);
      this.fase = tr`Conferindo se os testes passam na cópia`;
      try {
        await mutantes.testa(comando, lista, { fotos: sessao.fotos, foto: alvo.agora, sinal, ui: this.ui, r, aoAndar: (n, total) => { this.fase = tr`Testando os testes: ${n} de ${total}`; } });
      } finally {
        if (r.feitos) this.poe(r.vivos.length ? 'aviso' : 'info', mutantes.relatorio(comando, r, { achados: alvo.todos.length, usados: lista.length }));
      }
    });
    if (r.vivos?.length && !this.controle && sessao === this.sessao && sessao.turnos.at(-1) === ultimo) {
      if (semPerguntas(this.permissao)) return this.envia(mutantes.pedidoDe(comando, r.vivos));
      escolhe(tr`Mandar as que passaram despercebidas ao agente?`, [{ rotulo: tr`Sim, para ele escrever os testes que faltam`, valor: true }, { rotulo: tr`Não`, valor: false }], 0, (sim) => { if (sim) return this.envia(mutantes.pedidoDe(comando, r.vivos)); });
    }
  }

  // ---------- bichinho ----------

  menuBichinho(arg) {
    const b = this.bichinho;
    const [verbo, ...resto] = arg.split(' ');
    const guarda = () => { this.salva({ bichinho: b.salvo }); this.pede(); };
    if (arg === 'off') { b.liga(false); guarda(); return this.avisa(tr`${b.nome} foi dormir. /buddy chama de volta`); }
    if (verbo === 'name') { b.batiza(limpa(resto.join(' ')).trim()); guarda(); return this.avisa(tr`Agora se chama ${b.nome}`); }
    if (arg && arg !== 'on') throw new Error(tr`Use /buddy, /buddy name Pipo ou /buddy off.`);
    const nasceu = !b.ligado;
    if (nasceu) { b.liga(true); guarda(); }
    const { colunas, linhas } = this.tela;
    this.poe('info', [nasceu ? tr`Este é ${b.nome}: ${b.especieDita}. Reage ao que acontece aqui, sem gastar cota e sem entrar na conversa.` : `${b.nome}: ${b.especieDita}.`, tr`/buddy name troca o nome; /buddy off esconde.`,
      !cabe(colunas, linhas) && tr`Esta janela é pequena para ele: aparece a partir de 90 colunas e 20 linhas.`].filter(Boolean).join(' '));
  }

  // ---------- convidados ----------

  guardaConvidados(convidados) { this.convidados = convidados; this.salva({ convidados }); }

  async menuAgentes(arg, escolhe, parado) {
    const [verbo, ...resto] = arg.trim().split(/\s+/);
    const nomes = Object.keys(this.convidados);
    if (verbo === 'add' && resto.length) {
      const [nome, quem] = leNovo(arg.trim().slice(3).trim());
      const programa = quem.comando ?? 'claude';
      if (!acha(programa)) throw new Error(tr`Não achei o programa "${programa}" neste computador. Instale-o, entre na sua conta por ele e tente de novo.`);
      this.guardaConvidados({ ...this.convidados, [nome]: quem });
      if (!this.controle) this.sessao.adiantaConvidado?.(nome, this.paraConvidado);
      return this.poe('info', tr`${nome} entrou: ${descreve(quem)}. Escreva @${nome} e a mensagem; o modelo também pode falar com ele. Ele usa a conta dele, lê o projeto por conta própria, e o que quiser mudar pergunta a você aqui.`);
    }
    if (verbo === 'remove') {
      if (!nomes.includes(resto[0])) throw new Error(tr`Não há convidado com o nome "${resto[0] ?? ''}".`);
      const { [resto[0]]: _fora, ...ficam } = this.convidados;
      this.guardaConvidados(ficam);
      return this.poe('info', tr`${resto[0]} saiu.`);
    }
    if (nomes.includes(verbo) && resto.length) return parado() && this.envia(arg.trim(), { convidado: { nome: verbo, texto: arg.trim().slice(verbo.length).trim() } });
    if (verbo && !nomes.includes(verbo)) throw new Error(tr`Use /agent, /agent add <nome>, /agent remove <nome> ou /agent <nome> <mensagem>.`);
    const claude = !this.convidados.claude && acha('claude');
    return escolhe(tr`Outros agentes`, [
      ...nomes.map((n) => ({ rotulo: n, detalhe: descreve(this.convidados[n]), valor: () => { this.editor.define(`@${n} `); this.pede(); } })),
      ...(claude ? [{ rotulo: tr`Ligar o Claude Code`, detalhe: tr`achei neste computador; usa a sua assinatura do Claude, pelo login dele`, valor: () => this.menuAgentes('add claude', escolhe, parado) }] : []),
      { rotulo: tr`Ligar outro, por ACP`, detalhe: tr`Gemini, Codex, Copilot, OpenCode…: diga o comando que o abre`, valor: () => { this.editor.define('/agent add gemini gemini --acp'); this.pede(); } },
      ...nomes.map((n) => ({ rotulo: tr`Tirar ${n}`, valor: () => this.menuAgentes(`remove ${n}`, escolhe, parado) })),
    ], 0, (f) => f());
  }

  /** /discuss: quem não for dito é o modelo de agora com os convidados. */
  discute(arg) {
    const convidado = (n) => Object.hasOwn(this.convidados, n);
    const { quem, assunto } = leDebate(arg, (n) => { try { return convidado(n) || Boolean(leModelos(n, this.lista).length); } catch { return false; } });
    const nomes = quem.length ? quem : [[this.modelo.slug, this.esforcoAgora ?? this.modelo.padrao].filter(Boolean).join(':'), ...Object.keys(this.convidados).slice(0, 3)];
    if (!assunto) throw new Error(tr`Diga o assunto. Ex.: /discuss claude,gpt-6.3-astra como dividir este módulo`);
    const participantes = nomes.map((n) => {
      if (convidado(n)) return { nome: n, convidado: true };
      const [{ modelo, esforco }] = leModelos(n, this.lista);
      return { nome: modelo.slug, modelo, esforco };
    });
    if (new Set(participantes.map((p) => p.nome)).size < participantes.length) throw new Error(tr`Há um nome repetido.`);
    if (participantes.length < 2) throw new Error(tr`Faltam dois para conversar. Ligue outro agente com /agent add claude, ou diga dois modelos: /discuss gpt-6.3-astra,gpt-6-luna <assunto>`);
    if (participantes.length > 4) throw new Error(tr`No máximo 4 na mesma conversa.`);
    return this.envia(assunto, { debate: { participantes, assunto, rodadas: RODADAS }, convidado: false });
  }

  // ---------- Anthropic ----------

  /** A chave é digitada como uma senha: não aparece, nem entra na conversa. */
  conectaAnthropic() {
    return this.trabalha(async (sinal) => {
      const key = await this.#espera(sinal, {
        titulo: tr`Chave de API da Anthropic`, cor: COR.acento, oculto: true, dica: tr`Cole a chave aqui`,
        rodape: tr`Crie em ${anthropic.CHAVES} · Enter conecta · Enter sem nada desiste · a chave não aparece`,
        itens: [{ rotulo: tr`Desistir`, valor: '' }],
      });
      if (!key?.trim()) return;
      this.fase = tr`Conferindo a chave`;
      const pode = await anthropic.conecta(key, { sinal });
      this.atualizaAnthropic(); // a chave nova pode não dar acesso ao modelo em uso
      this.poe('info', tr`Anthropic conectada. Em /model: ${pode.join(', ')}. O uso é cobrado na sua conta do Claude Console; /budget $2 põe um limite por pedido.`);
    });
  }

  menuAnthropic(escolhe) {
    if (!anthropic.chave()) return this.conectaAnthropic();
    escolhe('Anthropic', [
      { rotulo: tr`Escolher um modelo`, valor: () => this.comando('/model claude') },
      { rotulo: tr`Trocar a chave`, detalhe: anthropic.doAmbiente() ? tr`a de agora vem da variável ANTHROPIC_API_KEY` : '', valor: () => this.conectaAnthropic() },
      { rotulo: tr`Gasto e créditos no site`, valor: () => abreNavegador(`${anthropic.CONSOLE}/usage`) },
      ...(anthropic.doAmbiente() ? [] : [{ rotulo: tr`Sair`, detalhe: tr`apaga a chave deste computador`, valor: () => {
        anthropic.sai();
        this.atualizaAnthropic(); // a do ambiente pode continuar valendo
        this.poe('info', tr`Chave apagada deste computador. Para revogar de vez, apague-a também em ${anthropic.CHAVES}`);
      } }]),
    ], 0, (f) => f());
  }

  /** A chave mudou: a lista fica com o que ela alcança, e o que saiu deixa de estar escolhido. */
  atualizaAnthropic() {
    this.lista = [...this.lista.filter((m) => !daAnthropic(m.slug)), ...anthropic.modelosDaAnthropic()];
    this.largaModelos((m) => daAnthropic(m.slug) && !this.lista.some((x) => x.slug === m.slug));
  }

  /** Os modelos de um provedor saíram: o que estava escolhido neles volta ao primeiro da lista. */
  largaModelos(saiu) {
    if (this.planejar && saiu(this.planejar.modelo)) this.planejar = undefined;
    if (this.conselheiro && saiu(this.conselheiro.modelo)) this.conselheiro = null;
    if (saiu(this.modelo) && this.lista.length) Object.assign(this, { modelo: this.lista[0], base: this.lista[0], esforco: undefined, mexeuNoModelo: true });
    this.guardaConfig();
  }

  // ---------- OpenRouter ----------

  async conectaOpenRouter() {
    await this.trabalha(async (sinal) => {
      this.fase = tr`Esperando você autorizar no navegador`;
      await openrouter.entra({ sinal, avisa: (t) => this.poe('info', t) });
      const novos = await openrouter.modelosDeLa();
      this.lista = [...this.lista.filter((m) => !openrouter.deLa(m.slug)), ...novos];
      this.poe('info', tr`OpenRouter conectado: ${novos.length} modelos a mais em /model, pagos com os seus créditos de lá.${juizDe(this.decidir) ? tr`\nO ${JUIZ} passa a julgar os comandos de shell: o comando e os seus últimos pedidos vão para o OpenRouter, por uma fração de centavo cada. Rotina ele aprova; na dúvida, pergunto a você. /decisions muda ou desliga.` : ''}`);
    });
  }

  /** /opencode: pergunta ao OpenCode que modelos as contas dele alcançam. O login é feito nele, e fica com ele. */
  async conectaOpenCode() {
    if (!opencode.instalado()) return this.poe('info', opencode.comoInstalar());
    await this.trabalha(async (sinal) => {
      this.fase = tr`Perguntando ao OpenCode que modelos ele tem`;
      const { modelos, contas } = await opencode.atualizaModelos(sinal);
      this.lista = [...this.lista.filter((m) => !doOpenCode(m.slug)), ...modelos];
      this.largaModelos((m) => doOpenCode(m.slug) && !modelos.some((x) => x.slug === m.slug));
      if (!modelos.length) return this.poe('aviso', tr`O OpenCode não tem nenhum modelo para usar. Entre numa conta com "opencode auth login" e use /opencode de novo.`);
      this.poe('info', tr`OpenCode: ${modelos.length} modelos em /model${contas.length ? tr`, das contas ${contas.map(limpa).join(', ')}` : ''}. Digite "opencode" para filtrar. Ele entra só como motor: as ferramentas, as permissões e o /undo são os daqui. Depois de entrar em outra conta com "opencode auth login", use /opencode de novo.`);
    });
  }

  menuOpenRouter(escolhe) {
    if (!openrouter.chave()) return this.conectaOpenRouter();
    escolhe('OpenRouter', [
      { rotulo: tr`Escolher um modelo`, valor: () => this.comando('/model') },
      { rotulo: tr`Decisões no shell`, detalhe: juizDe(this.decidir) ?? tr`desligadas`, valor: () => this.comando('/decisions') },
      { rotulo: tr`Gasto e limite`, valor: async () => this.poe('info', openrouter.resumoDoGasto(await openrouter.situacao())) },
      { rotulo: tr`Ver as chamadas no site`, valor: () => abreNavegador(openrouter.paginas().registros) },
      { rotulo: tr`Sair`, detalhe: tr`apaga a chave deste computador`, valor: () => {
        const revoga = openrouter.sai();
        this.lista = this.lista.filter((m) => !openrouter.deLa(m.slug));
        if (openrouter.deLa(this.planejar?.modelo.slug)) this.planejar = undefined;
        if (openrouter.deLa(this.modelo.slug) && this.lista.length) Object.assign(this, { modelo: this.lista[0], esforco: undefined, mexeuNoModelo: true });
        this.guardaConfig();
        this.poe('info', tr`Chave apagada deste computador. Para revogar de vez, apague-a também em ${revoga}`);
      } },
    ], 0, (f) => f());
  }

  async menuDecisoes(arg, escolhe, troca) {
    if (!openrouter.chave()) return this.poe('info', tr`Os modelos de decisão são do OpenRouter. Conecte com /openrouter.`);
    const usa = (decidir) => { troca({ decidir }); this.sessao.juiz.falhas = 0; this.poe('info', decidir === false ? tr`Decisões desligadas: todo comando volta a pedir a sua aprovação.` : tr`${juizDe(decidir)} julga os comandos de shell. O que é destrutivo, sai do projeto, usa a rede ou mexe em credencial continua com você.`); };
    if (arg === 'off') return usa(false);
    if (arg === 'on') return usa(undefined);
    const modelos = await openrouter.modelosDeDecisao();
    const atual = juizDe(this.decidir);
    const itens = [{ rotulo: tr`Desligar`, detalhe: tr`você aprova cada comando`, valor: false }, { rotulo: tr`Padrão`, detalhe: tr`${JUIZ}, o da receita oficial, sempre na versão mais nova`, valor: undefined }, ...modelos.map((m) => ({ rotulo: m.slug, detalhe: m.preco, valor: m.slug }))];
    escolhe(tr`Quem julga os comandos de shell?`, itens, this.decidir === undefined ? 1 : itens.findIndex((x) => x.valor === (atual ?? false)), usa);
  }

  // ---------- MCP ----------

  async menuMcp(escolhe, arg = '') {
    const m = this.ligados;
    if (!m) return this.poe('info', tr`Os servidores MCP ainda estão ligando.`);
    const c = this.central;
    const [acao, resto] = [/^\S*/.exec(arg)[0], arg.replace(/^\S*\s*/, '')];
    if (acao === 'find') {
      const tem = new Set(m.servidores.map((s) => s.nome));
      if (resto) this.avisa(tr`Procurando no catálogo oficial`);
      const achados = resto ? (await loja.busca(resto)).map((a) => ({ rotulo: a.id, detalhe: a.descricao, valor: a })) : loja.FAMOSOS.filter((f) => !tem.has(f.nome)).map((f) => ({ rotulo: f.titulo, detalhe: `${f.config.url}${f.entra ? tr` · pede login` : ''}`, valor: f }));
      if (!achados.length) return this.poe('info', tr`Nenhum servidor com "${limpa(resto)}" no catálogo oficial que rode aqui.`);
      return escolhe(resto ? tr`Catálogo oficial de MCP` : tr`Servidores MCP mais usados`, achados, 0, (a) => this.acrescentaMcp([a], escolhe));
    }
    if (acao === 'add') return this.acrescentaMcp(loja.entende(resto), escolhe);
    if (acao) return this.poe('aviso', tr`Use /mcp, /mcp find [texto] para procurar, ou /mcp add e cole a configuração, o endereço ou o comando do servidor.`);
    const itens = [
      ...c.pendentes().map((p) => ({ rotulo: p.nome, detalhe: tr`veio com o projeto; ainda não aprovado`, valor: () => this.aprovaMcp(p, escolhe) })),
      ...m.servidores.map((s) => ({ rotulo: s.nome, valor: () => this.menuServidor(s, escolhe),
        detalhe: [ESTADO_MCP()[s.estado], s.estado === 'ligado' && tr`${s.ferramentas.length} ferramentas`, s.recursos && tr`${s.recursos} recursos`, s.prompts && `${s.prompts} prompts`, s.erro].filter(Boolean).join(' · ') })),
      ...c.importaveis().map((i) => ({ rotulo: tr`Importar ${i.nome}`, detalhe: tr`do ${i.origem}: ${i.resumo.replace(/\s+/g, ' ')}`, valor: () => { c.importa(i); return this.religaMcp(); } })),
      { rotulo: tr`Acrescentar um dos mais usados`, detalhe: tr`/mcp find <texto> procura no catálogo oficial; /mcp add aceita o que você colar`, valor: () => this.menuMcp(escolhe, 'find') },
    ];
    escolhe(tr`Servidores MCP`, itens, 0, (f) => f());
  }

  /** /lsp: o que há para cada linguagem do projeto. Só mostra e para: quem liga é a primeira pergunta do agente, com a sua permissão. */
  async menuLsp(arg, escolhe) {
    const { lsp } = this.sessao;
    const { config } = lsp;
    const guarda = (campos) => { Object.assign(config, campos); this.extras.lsp = config; this.salva({ lsp: config }); };
    const [acao, ...resto] = arg.split(/\s+/).filter(Boolean);
    if (acao === 'on' || acao === 'off') {
      guarda({ enabled: acao === 'on' });
      if (acao === 'off') await lsp.religa();
      return this.poe('info', tr`Servidores de linguagem ${acao === 'on' ? tr`ligados` : tr`desligados`}. Vale a partir da próxima conversa.`);
    }
    if (acao === 'errors') {
      if (!['on', 'off'].includes(resto[0])) return this.poe('info', tr`/lsp errors on ou off: contar ao agente os erros que uma edição dele criou, quando o servidor de linguagem já está ligado. Agora: ${lsp.avisaErros ? 'on' : 'off'}.`);
      guarda({ errors: resto[0] === 'on' });
      return this.poe('info', lsp.avisaErros ? tr`O agente recebe os erros novos depois de editar.` : tr`O agente não recebe mais os erros depois de editar; ele ainda pode perguntar.`);
    }
    if (acao === 'restart') { await lsp.religa(); return this.poe('info', tr`Servidores de linguagem parados. Cada um liga de novo quando o agente precisar.`); }
    if (acao === 'add') {
      const de = resto.findIndex((p) => !p.startsWith('.'));
      if (de < 1) return this.poe('erro', tr`Uso: /lsp add .zig zls. Primeiro as extensões, depois o comando que liga o servidor.`);
      const extensions = resto.slice(0, de);
      guarda({ servers: { ...config.servers, [extensions[0].slice(1).toLowerCase()]: { extensions, command: resto.slice(de) } } });
      return this.poe('info', tr`Guardado: ${extensions.join(' ')} com ${resto.slice(de).join(' ')}. Vale a partir da próxima conversa.`);
    }
    if (acao) return this.poe('erro', tr`Não conheço "/lsp ${arg}". Use /lsp, ou /lsp errors off, restart, add, on e off.`);
    if (config.enabled === false) return this.poe('info', tr`Os servidores de linguagem estão desligados. /lsp on volta com eles.`);
    const estado = { rodando: tr`ligado`, ligando: tr`ligando`, pronto: tr`instalado; liga quando o agente precisar`, falta: tr`não instalado`, caiu: tr`parou`, desligado: tr`desligado` };
    const linhas = lsp.lista();
    for (const d of lsp.defeitos) this.poe('aviso', d);
    if (!linhas.length) return this.poe('info', tr`Nenhum arquivo de uma linguagem conhecida por aqui. /lsp add .zig zls acrescenta uma.`);
    return escolhe(tr`Servidores de linguagem`, linhas.map((l) => ({ rotulo: l.nome, detalhe: [estado[l.estado], l.memoria && `${Math.round(l.memoria)} MB`, l.estado === 'caiu' && l.motivo, l.estado === 'falta' ? l.instala && tr`para instalar: ${l.instala}` : l.comando].filter(Boolean).map(limpa).join(' · '), valor: l })), 0, (l) => {
      const usa = (sim) => { const { enabled: _, ...c } = config.servers?.[l.id] ?? {}; guarda({ servers: { ...config.servers, [l.id]: sim ? (c.command ? c : undefined) : { ...c, enabled: false } } }); };
      if (l.estado === 'falta') return this.poe('info', l.instala ? tr`${l.nome}: nada instalado. Para instalar: ${l.instala}. Eu não instalo nada sozinho.` : tr`${l.nome}: não achei o programa.`);
      return escolhe(l.nome, [
        ...(['rodando', 'ligando'].includes(l.estado) ? [{ rotulo: tr`Parar`, detalhe: tr`liga de novo quando o agente precisar`, valor: () => lsp.religa(l.chave) }] : []),
        ...(l.estado === 'caiu' ? [{ rotulo: tr`Deixar ligar de novo`, valor: () => lsp.religa(l.chave) }] : []),
        ...(l.estado === 'desligado' ? [{ rotulo: tr`Voltar a usar`, detalhe: tr`fica guardado`, valor: () => usa(true) }] : [{ rotulo: tr`Não usar`, detalhe: tr`fica guardado`, valor: async () => { usa(false); await lsp.religa(l.chave); } }]),
        { rotulo: tr`Fechar`, valor: () => {} },
      ], 0, (f) => f());
    });
  }

  /** Mostra o que vai rodar ou ser acessado, e só guarda depois do sim. Um nome que já existe não é trocado. */
  acrescentaMcp(novos, escolhe) {
    const tem = new Set(this.ligados.servidores.map((s) => s.nome));
    const repetido = novos.find((x) => tem.has(x.nome));
    if (repetido) return this.poe('aviso', tr`Já há um servidor "${repetido.nome}". Tire-o antes: newcodex mcp remove ${repetido.nome}`);
    const faltam = novos.flatMap((x) => x.faltam ?? []);
    this.poe('aviso', [...novos.map((x) => `**${x.nome}**\n${resumoMcp(x.config, { oculta: false })}`), ...(faltam.length ? [tr`Antes de ligar, defina no seu ambiente e reabra o NewCodex:\n${faltam.map((f) => `- ${f.variavel}${f.diz ? `: ${f.diz}` : ''}`).join('\n')}`] : []),
      tr`Um servidor MCP roda ou é acessado com as suas permissões, e estar no catálogo não garante que seja seguro. Acrescente só se confia nele.`].join('\n'));
    return escolhe(novos.length > 1 ? tr`Acrescentar ${novos.length} servidores?` : tr`Acrescentar ${novos[0].nome}?`, [{ rotulo: tr`Não`, valor: false }, { rotulo: tr`Sim, confio`, valor: true }], 0, (sim) => {
      if (!sim) return;
      for (const x of novos) this.central.importa(x);
      return this.religaMcp();
    });
  }

  religaMcp() { this.avisa(tr`Ligando os servidores MCP…`); return this.usaMcp(this.central.liga()); }

  aprovaMcp(p, escolhe) {
    this.poe('aviso', tr`O projeto quer ligar o servidor "${p.nome}":\n${p.resumo}\nEle roda no seu computador com as suas permissões. Aprove só se confia neste projeto.`);
    escolhe(tr`Ligar ${p.nome}?`, [{ rotulo: tr`Não`, valor: false }, { rotulo: tr`Sim, confio`, valor: true }], 0, (sim) => { this.central.aprova(p.chave, sim); if (sim) return this.religaMcp(); });
  }

  menuServidor(s, escolhe) {
    const c = this.central;
    const nome = s.nome;
    escolhe(nome, [
      ...(s.transporte !== 'stdio' ? [{ rotulo: tr`Entrar`, detalhe: tr`abre o login do servidor no navegador`, valor: () => this.trabalha(async (sinal) => { this.fase = tr`Esperando o login de ${nome} no navegador`; await c.entra(nome, sinal); await this.ligados.religa(nome); this.poe('info', tr`Conectado a ${nome}.`); }) }] : []),
      { rotulo: tr`Ver ferramentas`, valor: () => this.poe('texto', `**${nome}**\n${s.ferramentas.map((f) => `- \`${f.nome}\` ${limpa(f.descricao ?? '').split('\n')[0].slice(0, 160)}`).join('\n') || tr`Nenhuma ferramenta.`}`) },
      { rotulo: tr`Religar`, valor: async () => { this.avisa(tr`Religando ${nome}…`); await this.ligados.religa(nome); this.poe('info', `${nome}: ${ESTADO_MCP()[this.ligados.servidores.find((x) => x.nome === nome)?.estado] ?? ''}`); } },
      { rotulo: s.estado === 'desligado' ? tr`Ligar sempre` : tr`Desligar`, detalhe: tr`fica guardado`, valor: () => { c.alterna(nome, s.estado === 'desligado'); return this.religaMcp(); } },
    ], 0, (f) => f());
  }

  // ---------- hooks ----------

  menuHooks(escolhe) {
    const { hooks } = this.extras;
    if (!hooks) return undefined;
    hooks.recarrega();
    const curto = (p) => p.replace(os.homedir(), '~');
    const de = (estado) => hooks.lista.filter((h) => h.estado === estado);
    const porArquivo = (lista) => Object.values(Object.groupBy(lista, (h) => h.arquivo));
    const ESTADO = { ligado: tr`ligado`, desligado: tr`desligado`, pendente: tr`esperando a sua aprovação`, invalido: tr`não roda aqui` };
    const item = (h) => ({ rotulo: linhaDe(`${h.evento} ${h.matcher ?? ''}`), detalhe: [h.mudou ? tr`mudou depois que você aprovou` : ESTADO[h.estado], linhaDe(comandoDe(h)), curto(h.arquivo)].join(' · '), valor: () => this.menuHook(h, escolhe) });
    const itens = [
      ...porArquivo(de('pendente')).filter((g) => g.length > 1).map((g) => ({ rotulo: tr`Ver e aprovar ${g.length} de uma vez`, detalhe: curto(g[0].arquivo), valor: () => this.aprovaHooks(g, escolhe) })),
      ...['pendente', 'ligado', 'desligado', 'invalido'].flatMap((e) => de(e).filter((h) => e !== 'invalido' || h.dono !== 'importado').map(item)),
      ...porArquivo(de('oferta')).map((g) => ({ rotulo: tr`Usar os do ${g[0].origem === 'codex' ? 'Codex' : 'Claude Code'}`, detalhe: tr`${g.length} em ${curto(g[0].arquivo)}; mostro cada um antes`, valor: () => this.aprovaHooks(g, escolhe) })),
      ...(hooks.corridas.length ? [{ rotulo: tr`Últimas execuções`, detalhe: String(hooks.corridas.length), valor: () => this.poe('texto', hooks.corridas.slice(-20).reverse().map((c) => this.#corrida(c, 3)).join('\n\n')) }] : []),
    ];
    hooks.avisos.forEach((t) => this.poe('aviso', t));
    if (!itens.length) return this.poe('info', tr`Nenhum hook. São comandos seus que rodam sozinhos em pontos fixos (antes de uma ferramenta, no fim do pedido…), no formato do Claude Code: escreva em ${'~/.newcodex/hooks.json'}, ou em ${'.newcodex/hooks.json'} para este projeto.`);
    return escolhe(tr`Hooks`, itens, 0, (f) => f());
  }

  aprovaHooks(lista, escolhe) {
    const { hooks } = this.extras;
    this.poe('aviso', tr`Estes comandos vão rodar sozinhos no seu computador, com as suas permissões:\n\n${lista.map(resumoHook).join('\n\n')}\n\nA aprovação vale para estes textos exatos: se um mudar, pergunto de novo. Ela não cobre o conteúdo dos scripts que eles chamam. Aprove só se confia em quem os escreveu.`);
    escolhe(lista.length === 1 ? tr`Ligar este hook?` : tr`Ligar estes ${lista.length} hooks?`, [{ rotulo: tr`Não`, valor: false }, { rotulo: tr`Sim, confio`, valor: true }], 0, (sim) => {
      if (!sim && lista[0].estado === 'oferta') return; // só não quis trazer: continua na lista
      hooks.decide(lista, sim);
      this.poe('info', sim ? tr`Hooks ligados: ${lista.length}. Os de início de conversa valem na próxima.` : tr`Ficaram desligados. /hooks liga.`);
    });
  }

  menuHook(h, escolhe) {
    if (h.estado === 'pendente') return this.aprovaHooks([h], escolhe);
    const { hooks } = this.extras;
    const suas = hooks.corridas.filter((c) => c.h.chave === h.chave).slice(-5).reverse();
    this.poe('info', [resumoHook(h), ...suas.map((c) => this.#corrida(c, 10))].join('\n\n'));
    if (h.estado === 'invalido') return undefined;
    return escolhe(h.evento, [
      { rotulo: tr`Está bom`, valor: () => {} },
      ...(h.estado === 'ligado' ? [{ rotulo: tr`Testar`, detalhe: tr`roda agora, com uma entrada de exemplo`, valor: () => this.trabalha(async (sinal) => {
        this.fase = tr`Testando o hook`;
        const c = await this.sessao.hooks.testa(h, { modelo: this.modelo, esforco: this.esforcoAgora, sinal });
        sinal.throwIfAborted();
        this.poe(c.estado === 'falhou' ? 'aviso' : 'info', this.#corrida(c, 40));
      }) }] : []),
      { rotulo: h.estado === 'ligado' ? tr`Desligar` : tr`Ligar`, detalhe: tr`fica guardado`, valor: () => { hooks.decide([h], h.estado !== 'ligado'); this.poe('info', h.estado === 'ligado' ? tr`Hook desligado.` : tr`Hook ligado.`); } },
    ], 0, (f) => f());
  }

  #corrida(c, linhas) {
    const fim = { ok: tr`seguiu`, barrou: tr`barrou`, falhou: tr`falhou` }[c.estado];
    const saida = limpa(c.saida).split('\n');
    return [`${new Date(c.quando).toLocaleTimeString(local())} ${c.h.evento}${c.alvo ? ` ${limpa(c.alvo)}` : ''} · ${tempo(c.ms)} · ${c.codigo === null ? limpa(c.motivo ?? '') : tr`código ${c.codigo}`} · ${fim}`,
      linhaDe(comandoDe(c.h)), ...saida.slice(0, linhas).filter(Boolean).map((l) => `  ${l.slice(0, 300)}`), ...(saida.length > linhas ? [tr`  … mais ${saida.length - linhas} linhas`] : [])].join('\n');
  }

  /** /window: você escolhe a janela e se ele pergunta antes de agir. Ligado, desliga. */
  /** Quem age no /window: o Terra, o da família feito para telas. No OpenRouter, ou sem ele, age o próprio modelo da conversa. */
  piloto() { return !doPlano(this.modelo.slug) ? undefined : this.lista.find((m) => /^gpt-[\d.]+-terra$/.test(m.slug)); }

  async menuTela(escolhe, abre = () => new Janela()) {
    const { sessao } = this;
    if (sessao.tela) {
      sessao.usaTela();
      return this.poe('info', tr`O agente não vê mais a janela.`);
    }
    if (process.platform !== 'win32') return this.poe('aviso', tr`Por enquanto o /window só funciona no Windows.`);
    if (this.modelo.imagens === false) return this.poe('aviso', tr`O ${this.modelo.slug} não vê imagens. /model troca.`);
    this.avisa(tr`Procurando as janelas abertas…`);
    const tela = abre();
    try {
      const janelas = await tela.janelas();
      if (!janelas.length) throw new Error(tr`Não achei nenhuma janela que eu possa usar. Abra o programa e tente de novo. Terminais, editores com terminal e gerenciadores de senha ficam de fora.`);
      const desistiu = () => tela.fecha();
      escolhe(tr`Que janela o agente pode ver e usar?`, janelas.map((j) => ({ rotulo: encurta(limpa(j.titulo), 60), detalhe: limpa(j.exe), valor: j })), 0, async (janela) => {
        const nome = encurta(limpa(janela.titulo), 60);
        escolhe(tr`Agir em "${nome}"`, [
          { rotulo: tr`Perguntar antes de cada objetivo`, detalhe: tr`mexer no mouse para; enviar, apagar e comprar perguntam à parte`, valor: false },
          { rotulo: tr`Agir sem perguntar`, detalhe: tr`mexer no mouse faz esperar; enviar, apagar e comprar ainda perguntam, quando dá para reconhecer`, valor: true },
        ], 0, async (livre) => {
          try { await tela.escolhe(janela); } catch (e) { tela.fecha(); throw e; }
          tela.aoEsc = () => this.controle?.abort();
          tela.aoRecado = (t) => { tela.daBarra = true; tela.diz(tr`Você: ${t}`); this.envia(t); };
          tela.solta = livre;
          sessao.usaTela(tela);
          tela.diz(tr`Pronto. Escreva aqui o que quer, ou aperte Ditar e fale.`);
          this.poe('info', tr`O agente vê e usa só a janela "${nome}". As fotos dela vão para ${openrouter.deLa(this.modelo.slug) ? tr`o OpenRouter` : daAnthropic(this.modelo.slug) || daAssinatura(this.modelo.slug) ? tr`a Anthropic` : doOpenCode(this.modelo.slug) ? opencode.nomeDele(this.modelo.slug) : tr`a OpenAI`} e ficam nesta conversa: não deixe dados pessoais nela.\nA barra em cima da tela recebe pedidos, escritos ou ditados, e para o agente. Esc também para. /window de novo desliga.${this.piloto() ? tr`\nQuem age é o ${this.piloto().slug} no modo rápido, que gasta mais cota.` : ''}`);
        });
        this.menu.desistiu = desistiu;
      });
      this.menu.desistiu = desistiu;
    } catch (e) { tela.fecha(); throw e; }
  }

  compacta(foco, ficam) {
    return this.trabalha(async () => {
      this.fase = tr`Compactando a conversa`;
      this.contaCompactacao(await this.sessao.compacta({ ...this.opcoes(), mcp: await this.mcp }, foco, ficam));
      if (ficam?.length) this.poe('info', tr`Ficaram por inteiro: ${ficam.length}`);
    });
  }

  /** /compact pick: as peças da conversa, para marcar as que ficam palavra por palavra. */
  escolhePecas(usa) {
    const itens = pecas(this.sessao.historico).map((p) => ({ rotulo: this.#nomeDaPeca(p), detalhe: `${tr`${mil(p.tokens)} tokens`}${p.nome ? ` · ${linhaDe(p.texto)}` : ''}`, valor: p }));
    if (!itens.length) return this.poe('info', tr`Nada aqui para manter por inteiro. /compact sozinho compacta.`);
    const maximo = this.sessao.tetoDasPecas({ modelo: this.modelo, limite: this.limite, compactar: this.compactar });
    const marcados = new Set();
    const soma = () => [...marcados].reduce((s, p) => s + p.tokens, 0);
    const passou = () => soma() > maximo;
    this.menu = {
      get titulo() { return `${passou() ? tr`Não cabe, desmarque algo · ` : ''}${tr`Manter por inteiro: ${mil(soma())} de ${mil(maximo)} tokens`}`; },
      get cor() { return passou() ? COR.erro : COR.acento; },
      rodape: tr`Espaço ou número marca · ↑ ↓ rola · Enter compacta · Esc desiste`,
      itens, i: 0, marcados, desde: Date.now(), fecha: true,
      escolhe: () => { if (passou()) return; this.menu = null; return usa([...marcados]); },
    };
    this.pede();
  }

  #nomeDaPeca({ nome, mcp, args, texto }) {
    if (!nome) return tr`resposta: ${linhaDe(texto)}`;
    if (mcp) return `mcp ${linhaDe(`${nome} ${JSON.stringify(args)}`)}`;
    try {
      const f = FERRAMENTAS[nome];
      return linhaDe(f.livre ? `${f.mostra({ [f.livre]: '' }).trim()}: ${args[f.livre].trim()}` : f.mostra(nome === 'read_file' ? { ...args, path: encurtaCaminho(args.path, 28) } : args));
    } catch { return nome; } // argumentos que o modelo mandou errado
  }

  async comando(texto) {
    const [, digitado, resto] = texto.match(/^(\/\S+)\s*([\s\S]*)$/);
    const nome = canonico(digitado, (n) => this.extras.skills?.some((s) => s.usuario && s.nome === n));
    const arg = ['/skills', '/learned', '/memory', '/decisions', '/theme', '/images', '/budget', '/timestamps', '/secrets', '/choices', '/verify', '/game'].includes(nome) ? palavra(resto) : resto;
    const parado = () => { if (this.controle) this.poe('aviso', tr`Espere o agente terminar para usar ${nome}, ou interrompa com Esc.`); return !this.controle; };
    const escolhe = (titulo, itens, i, fn, filtro = '') => {
      const usa = async (x) => { this.menu = null; this.pede(); try { await fn(x.valor); } catch (e) { this.falhou(e); } };
      const longa = itens.length > 12; // lista comprida: digitar filtra
      this.menu = { titulo, cor: COR.acento, rodape: tr`Enter escolhe · ${longa ? tr`digite para filtrar · ` : ''}Esc fecha`, itens, i: Math.max(0, i), escolhe: usa, fecha: true, ...(longa && { todos: itens, filtro: '' }) };
      if (longa && filtro) this.filtra(filtro);
      this.pede();
    };
    const troca = (campos) => { Object.assign(this, campos, campos.escolher && { mexeuNoModelo: true }); this.guardaConfig(); };
    const maximo = this.modelo.contexto;
    const niveisDe = (m, especial = this.especial) => [{ rotulo: this.nomeDoPadrao(m, especial), valor: undefined }, ...(m.esforcos ?? []).map((n) => ({ rotulo: n, valor: n }))];
    const detalheDe = (m) => [m.falta ? tr`assinatura do Claude: precisa do Claude Code instalado` : daAssinatura(m.slug) ? tr`assinatura do Claude` : doOpenCode(m.slug) ? (m.gratis ? tr`grátis, pelo OpenCode` : tr`conta do OpenCode`) : porUso(m.slug) ? m.preco : this.lista.some((x) => !doPlano(x.slug)) && tr`plano ChatGPT`, m.contexto && tr`contexto de ${mil(m.contexto)}`].filter(Boolean).join(' · ');
    const modelosDe = () => this.lista.map((m) => ({ rotulo: m.slug, detalhe: detalheDe(m), valor: m }));
    switch (nome) {
      case '/plan':
        if (!arg || !this.planejando) this.alternaPlano();
        return arg ? this.envia(arg) : undefined;
      case '/dual': {
        if (arg === 'off') { troca({ planejar: undefined }); return this.poe('info', tr`Um modelo só para planejar e implementar.`); }
        if (arg) return this.duplo(arg);
        const daqui = this.lista.findIndex((m) => m.slug === this.modelo.slug);
        return escolhe(tr`Planejar com qual modelo?`, modelosDe(), daqui, (mp) => escolhe(tr`Esforço de ${mp.slug} para planejar`, niveisDe(mp), mp.esforcos.indexOf('high') + 1, (ep) =>
          escolhe(tr`Implementar com qual modelo?`, modelosDe(), daqui, (mi) => escolhe(tr`Esforço de ${mi.slug} para implementar`, niveisDe(mi), mi.esforcos.indexOf('low') + 1, (ei) =>
            this.usaDuplo({ modelo: mp, esforco: ep }, { modelo: mi, esforco: ei })))));
      }
      case '/goal': {
        if (!parado()) return;
        const { ms, texto: oQue } = comPrazo(arg);
        const { objetivo, pausado } = this.sessao.registro;
        const continua = /^continu(ar|e|a)$/i.test(oQue);
        const texto = continua ? objetivo ?? pausado : oQue;
        if (!texto) return this.poe(continua ? 'aviso' : 'info', continua ? tr`Não há objetivo interrompido nesta conversa.` : tr`Diga o que precisa estar pronto e, se quiser, o prazo: /goal 3h migrar os testes de src/ para node:test, todos passando.`);
        const vai = () => {
          if (this.planejando) this.alternaPlano(false);
          return this.envia(continua ? tr`Continue o objetivo de onde parou. Confira antes o estado atual dos arquivos.` : texto, { objetivo: { texto: this.expande(texto), ms } });
        };
        if (this.auto || this.bypass) return vai();
        return escolhe(tr`Você vai estar por perto para aprovar cada ação?`, [
          { rotulo: tr`Não: rodar sem perguntas`, detalhe: tr`liga o automático; ação destrutiva ou fora do projeto ainda pergunta e, sem resposta em 3 min, é negada`, valor: true },
          { rotulo: tr`Sim, eu aprovo`, detalhe: tr`sem resposta em 3 min, a ação é negada e ele segue sem ela`, valor: false },
        ], 0, (auto) => { this.auto = auto; return vai(); });
      }
      case '/team': {
        if (arg) return parado() && this.envia(arg, { time: true });
        if (!this.conversas.size) return this.poe('info', tr`Nenhum agente nesta conversa. Escreva /team e o trabalho a dividir.`);
        return escolhe(tr`Time`, [...this.conversas.values()].map((c) => ({ rotulo: c.agente.nome, detalhe: `${nomeDoEstado(c.agente.estado)} · ${c.agente.quem ? `${c.agente.quem} · ` : ''}${encurta(limpa(c.agente.tarefa).replace(/\s+/g, ' '), 80)}`, valor: c })), 0, (c) => this.abreAgente(c));
      }
      case '/best': return parado() && this.melhor(arg);
      case '/skills': {
        const acha = arg.match(/^find(?:\s+([\s\S]*))?$/);
        if (acha) return achaSkills(this, acha[1]?.trim(), escolhe, parado);
        const skills = this.extras.skills ?? [];
        const [, acao, qual] = arg.match(/^(on|off)\s+\$?(\S+)$/) ?? [];
        if (acao) {
          if (acao === 'off' && !skills.some((s) => s.nome === qual)) return this.poe('erro', tr`Não há skill chamada ${qual}.`);
          troca({ desativadas: acao === 'on' ? this.desativadas.filter((n) => n !== qual) : [...new Set([...this.desativadas, qual])] });
          return this.poe('info', tr`Skill ${qual} ${acao === 'on' ? tr`ligada` : tr`desligada`}. Vale quando você abrir o NewCodex de novo.`);
        }
        if (!skills.length) return this.poe('info', tr`Nenhuma skill. Ponha pastas com SKILL.md em .agents/skills (projeto) ou ~/.agents/skills (todas as pastas).`);
        const filtro = arg.toLowerCase();
        const itens = skills.filter((s) => s.usuario && `${s.nome} ${descricaoDe(s)}`.toLowerCase().includes(filtro)).map((s) => ({ rotulo: s.nome, detalhe: `${s.origem === 'projeto' ? tr`projeto · ` : ''}${descricaoDe(s)}`, valor: s }));
        if (!itens.length) return this.poe('info', tr`Nenhuma skill com "${arg}".`);
        return escolhe(tr`Skills${this.desativadas.length ? tr` (${this.desativadas.length} desligadas)` : ''}`, itens, 0, (s) => { this.editor.define(`/${s.nome} `); if (s.dica) this.avisa(tr`Argumentos: ${s.dica}`); });
      }
      case '/learn':
        if (!this.extras.aprendidas) return this.poe('info', tr`O aprendizado está desligado. /learned on volta com ele.`);
        if (!parado()) return undefined;
        this.avisa(tr`Vendo o que esta conversa ensinou…`);
        return this.aprende(arg || 'whatever in this conversation is worth keeping');
      case '/learned': {
        const { aprendidas } = this.extras;
        if (arg === 'on' || arg === 'off') { this.salva({ aprender: arg === 'on' }); return this.poe('info', tr`Aprendizado ${arg === 'on' ? tr`ligado` : tr`desligado`}. Vale quando você abrir o NewCodex de novo.`); }
        if (!aprendidas) return this.poe('info', tr`O aprendizado está desligado. /learned on volta com ele.`);
        const itens = aprendidas.lista().map((s) => ({ rotulo: s.nome, detalhe: `${s.escopo === 'general' ? tr`todas as pastas` : tr`este projeto`} · ${s.usos ? tr`usada ${s.usos}x` : tr`ainda não usada`}${s.porque ? ` · ${s.porque}` : ''}`, valor: s }));
        if (!itens.length) return this.poe('info', tr`Nada aprendido ainda. Depois de um pedido difícil que deu certo, guardo como fazer. /learn força agora, com o que esta conversa tem.`);
        const tira = (nome) => { this.extras.skills = this.sessao.extras.skills = (this.extras.skills ?? []).filter((k) => k.nome !== nome); };
        return escolhe(tr`O que aprendi`, itens, 0, (s) => {
          this.poe('texto', tr`${aprendidas.le(s.nome).replace(/^---[\s\S]*?\n---\n+/, `**${s.nome}**\n\n`)}\n\n**Prova:** ${(s.provas ?? []).map((p) => `\`${p}\``).join(', ')}\nArquivo: \`${s.arquivo}\``);
          const voltas = aprendidas.versoes(s).length;
          escolhe(s.nome, [
            { rotulo: tr`Está bom`, valor: () => {} },
            ...(voltas ? [{ rotulo: tr`Desfazer a última mudança`, detalhe: `${voltas} ${voltas === 1 ? tr`versão anterior` : tr`versões anteriores`}`, valor: () => { aprendidas.desfaz(s.nome); this.poe('info', tr`${s.nome} voltou à versão anterior.`); } }] : []),
            { rotulo: tr`Apagar`, detalhe: tr`fica no arquivo, para recuperar`, valor: () => { const onde = aprendidas.esquece(s.nome); tira(s.nome); this.poe('info', tr`Esqueci ${s.nome}. Ficou em ${onde}`); } },
          ], 0, (f) => f());
        });
      }
      case '/memory': {
        const { memoria } = this.extras;
        if (arg === 'on' || arg === 'off') { this.salva({ memoria: arg === 'on' }); return this.poe('info', tr`Memória ${arg === 'on' ? tr`ligada` : tr`desligada`}. Vale quando você abrir o NewCodex de novo.`); }
        if (!memoria) return this.poe('info', tr`A memória está desligada. /memory on volta com ela.`);
        if (arg.startsWith('forget ')) { const r = memoria.esquece(arg.slice(7).trim()); return this.poe('info', tr`Esquecido: ${r.nome}. O arquivo ficou em ${r.arquivo}`); }
        const itens = memoria.lista().map((x) => ({ rotulo: x.nome, detalhe: `${x.escopo === 'general' ? tr`todas as pastas` : tr`este projeto`} · ${x.descricao}`, valor: x }));
        if (!itens.length) return this.poe('info', tr`Nada guardado ainda. Diga "lembre que…" ou corrija o agente, e ele anota. As memórias ficam em ${memoria.dirs.project}`);
        return escolhe(tr`Memória`, itens, 0, (x) => this.poe('texto', tr`${memoria.le(x.nome)}\n\nArquivo: \`${x.arquivo}\`. Para apagar: \`/memory forget ${x.nome}\``));
      }
      case '/secrets': return this.menuSegredos(arg, escolhe);
      case '/mcp': return this.central ? this.menuMcp(escolhe, arg) : this.poe('info', tr`Nenhum servidor MCP.`);
      case '/lsp': return this.menuLsp(arg, escolhe);
      case '/hooks': return this.menuHooks(escolhe);
      case '/rules': return comandoRegras(this, arg, escolhe, parado);
      case '/hidden': return this.poe('info', this.sessao.escondidos.mostra() || tr`Nada escondido no que o agente leu nesta conversa desde que você a abriu: nem caracteres invisíveis, nem comentários HTML.`);
      case '/packages': {
        guarda.ligada = arg === 'on' || arg === 'off' ? arg === 'on' : !guarda.ligada;
        this.salva({ pacotes: guarda.ligada });
        return this.poe('info', guarda.ligada ? tr`Conferência de pacotes ligada: antes de instalar um pacote novo, pergunto ao registro público se ele existe, desde quando e se é usado. Só o nome sai daqui; o que é de um registro seu não é perguntado.` : tr`Conferência de pacotes desligada: instalo sem conferir os nomes.`);
      }
      case '/fast':
        if (!this.modelo.rapido) return this.poe('aviso', tr`Este modelo não tem modo rápido.`);
        troca({ rapido: !this.rapido });
        return this.poe('info', this.rapido ? tr`Modo rápido ligado: respostas ~2x mais velozes, com mais gasto de cota.` : tr`Modo rápido desligado.`);
      case '/compact':
        if (!parado()) return;
        if (!this.sessao.historico.some((i) => i.role === 'user')) return this.poe('info', tr`Não há conversa para compactar.`);
        return arg.toLowerCase() === 'pick' ? this.escolhePecas((ficam) => this.compacta('', ficam)) : this.compacta(arg);
      case '/context': {
        if (arg) {
          const n = arg === 'max' ? undefined : Number(arg.replace(/\D/g, '')) * (/\d{4}/.test(arg) ? 1 : 1000);
          if (n !== undefined && !(n >= 50_000 && n <= maximo)) return this.poe('erro', tr`Use um valor entre 50 e ${Math.floor(maximo / 1000)} (em mil tokens), ou max.`);
          return troca({ limite: n });
        }
        const opcoes = [[undefined, tr`máximo do modelo`], [500_000, tr`equilibrado`], [272_000, tr`sem a faixa mais cara da API`]].filter(([n]) => !n || n < maximo);
        return escolhe(tr`Contexto antes de compactar`, opcoes.map(([n, detalhe]) => ({ rotulo: `${mil(n ?? maximo)} tokens`, detalhe, valor: n })), opcoes.findIndex(([n]) => n === this.limite), (limite) => troca({ limite }));
      }
      case '/status': {
        const g = this.sessao.gasto;
        const m = await this.mcp;
        return this.poe('texto', [tr`**Modelo** ${this.modelo.slug}, esforço ${this.esforcoAgora ?? this.modelo.padrao}${this.rapido && this.modelo.rapido ? tr`, modo rápido` : ''}`,
          ...(this.especial ? [tr`**Modo** ${ESPECIAIS[this.especial].nome}, afinado para ${this.osDoModo}`] : []),
          ...(this.conselheiro ? [tr`**Conselheiro** ${nomeDoModelo(this.conselheiro)}`] : []),
          tr`**Contexto** ${mil(this.sessao.contexto)} de ${mil(this.limite ?? maximo)} tokens. O modelo aguenta ${mil(maximo)}. Compactada ${this.sessao.registro.vezes} vez(es)`,
          tr`**Consumo desde que abriu** ${g.pedidos} chamadas, ${mil(g.entrada)} tokens enviados (${g.entrada ? Math.round((g.cache / g.entrada) * 100) : 0}% do cache), ${mil(g.saida)} gerados`,
          ...(anthropic.chave() ? [tr`**Anthropic** ${anthropic.modelosDaAnthropic().map((m) => m.slug).join(', ')}, com a sua chave. Gasto em modelos pagos por uso desde que abriu: ${openrouter.dolar(g.dolares)}`] : []),
          ...(openrouter.chave() ? [tr`**OpenRouter** ${openrouter.dolar(g.dolares)} desde que abriu, com ${g.decisoes} decisões de shell. Julga os comandos: ${juizDe(this.decidir) ?? tr`ninguém`}`] : []),
          ...(this.sessao.pastas?.length ? [tr`**Pastas acrescentadas** ${this.sessao.pastas.map((p) => p.pasta).join(' · ')}`] : []), tr`**MCP** ${m?.resumo.join(' · ') || tr`nenhum servidor`}`, tr`**Conversa** ${this.sessao.arquivo}`, tr`**Cota do plano** ${USO}`].join('\n'));
      }
      case '/github': return menuGitHub(this, escolhe, parado);
      case '/music': return comandoMusica(this, arg, escolhe);
      case '/errors': return this.menuErros(escolhe);
      case '/news': return this.poe('texto', novidades() || tr`Nada guardado sobre as versões.`);
      case '/usage': {
        this.avisa(tr`Perguntando a cada conta quanto já foi`);
        return this.poe('texto', await usoDeTudo());
      }
      case '/review': {
        if (arg.split(/\s/)[0] === 'with') return parado() && this.revisaCom(arg.slice(4).trim(), escolhe);
        const quais = leConserto(arg);
        if (quais) {
          if (!parado()) return;
          if (!revisou(this.sessao.registro.pedidos, REVISAR)) return this.poe('info', tr`Ainda não há revisão nesta conversa. /review procura problemas, e /review with <modelo> pede a outro modelo.`);
          if (this.planejando) this.alternaPlano(false);
          return this.envia(quais.length ? `${CONSERTAR}\n\nOnly these numbers: ${quais.join(', ')}.` : CONSERTAR);
        }
        return this.envia(arg ? `${REVISAR}\n\nFocus on: ${arg}` : REVISAR);
      }
      case '/advisor': {
        const atual = this.conselheiro;
        if (arg === 'off') return this.usaConselheiro(null);
        if (arg === 'plan') return atual ? this.usaConselheiro({ ...atual, plano: !atual.plano }) : this.poe('info', tr`Escolha antes o conselheiro: /advisor <modelo:esforço>`);
        const usa = (c) => this.comDestino([c.modelo], escolhe, () => this.usaConselheiro({ ...c, plano: Boolean(atual?.plano) }));
        if (arg) {
          const [c, outro] = leModelos(arg, this.lista);
          if (!c || outro) throw new Error(tr`Diga um modelo só: /advisor <modelo:esforço>`);
          return usa(c);
        }
        return escolhe(tr`Conselheiro${atual ? `: ${nomeDoModelo(atual)}` : ''}`, [
          { rotulo: tr`desligado`, valor: null },
          ...(atual ? [{ rotulo: atual.plano ? tr`não ler mais os planos` : tr`ler também cada plano antes de mim`, valor: 'plano' }] : []),
          ...modelosDe(),
        ], 0, (m) => {
          if (m === null) return this.usaConselheiro(null);
          if (m === 'plano') return this.usaConselheiro({ ...atual, plano: !atual.plano });
          if (!m.esforcos?.length) return usa({ modelo: m });
          return escolhe(tr`Esforço de ${m.slug} para aconselhar`, niveisDe(m, null), m.esforcos.indexOf('high') + 1, (esforco) => usa({ modelo: m, esforco }));
        });
      }
      case '/check': return this.menuConferencias(arg, escolhe, parado);
      case '/dedupe': return parado() && estruturaNaTela.dedupe(this, arg);
      case '/api': return parado() && estruturaNaTela.api(this);
      case '/map': return parado() && estruturaNaTela.mostraMapa(this, arg.trim().toLowerCase());
      case '/choices': return this.menuEscolhas(arg, parado);
      case '/verify': return this.menuRelato(arg, escolhe, parado);
      case '/mutate': return parado() && this.testaTestes(arg, escolhe);
      case '/prune': return parado() && podaPedido(this, arg, escolhe);
      case '/merge': return parado() && ensaiaMerge(this, arg, escolhe);
      case '/trim': {
        if (!parado()) return;
        const { turnos } = this.sessao;
        const mudou = turnos.some((t) => t.antes && t.depois && t.antes !== t.depois);
        if (!mudou) return this.poe('info', turnos.some((t) => t.antes === false) ? tr`Não dá para saber quais comentários são novos: esta pasta ficou sem foto.` : tr`Nenhum pedido mudou arquivos desde que você abriu esta conversa.`);
        const m = await this.sessao.comentarios();
        if (!m) return this.poe('info', tr`O último pedido mudou arquivos demais para separar os comentários novos.`);
        if (!m.comentarios) return this.poe('info', tr`Nada para enxugar: o último pedido que mudou arquivos não acrescentou linhas de comentário.`);
        return this.envia(`${ENXUGAR}${arg ? `\n\nFocus on: ${arg}` : ''}\n\n${listaDe(m)}`);
      }
      case '/init': return this.envia(INICIAR);
      case '/paste': return this.colaImagem();
      case '/view': {
        const arq = this.expande(arg).trim().replace(/^@?["']?|["']$/g, '');
        this.topo = null;
        if (!ehImagem(arq) || !fs.existsSync(arq)) return this.poe('erro', arq ? tr`Não achei uma imagem em ${arq}.` : tr`Diga qual: /view logo.png. O @ completa o caminho.`);
        const b = this.novaAcao(tr`ler ${arq}`, { name: 'read_file', call_id: `ver-${Date.now()}` }, { imagem: arq, aberto: true }); // foi você que quis ver
        return this.fecha(b, '', 'ok');
      }
      case '/window': return parado() && this.menuTela(escolhe);
      case '/diff':
        if (arg.toLowerCase() === 'guide') return parado() && this.guiaDoDiff();
        this.guia = null;
        return this.abreEdicoes();
      case '/explain': {
        const quiz = /^quiz(?=\s|$)/i.test(arg);
        const foco = quiz ? arg.slice(4).trim() : arg;
        const t = this.sessao.turnos.findLast((x) => x.antes && x.depois && x.antes !== x.depois);
        const mudou = t ? await this.sessao.fotos.resumo(t.antes, t.depois).catch(() => []) : [];
        return this.envia([EXPLICAR, quiz && PERGUNTAR, foco && `Focus on: ${foco}`, mudou.length ? `Files that request changed, measured on disk:\n${mudou.slice(0, 100).map((m) => `- ${m.path}${m.mais === null ? '' : ` +${m.mais} -${m.menos}`}`).join('\n')}${mudou.length > 100 ? `\n(and ${mudou.length - 100} more)` : ''}` : 'There is no measured list of changed files. If this conversation does not show which ones, use git diff or the last commit, and say which you explained.'].filter(Boolean).join('\n\n'));
      }
      case '/why': {
        const alvo = leAlvo(this.expande(arg));
        if (!alvo) return this.poe('info', tr`Diga o arquivo e a linha: /why src/a.js:42. O @ completa o caminho.`);
        const { sessao } = this;
        const r = await origem(alvo, sessao, { trabalhando: Boolean(this.controle) });
        if (sessao !== this.sessao) return;
        this.poe('info', escreveOrigem(r, sessao.id));
        const outra = r.edicao && r.edicao.id !== sessao.id && r.edicao.id;
        if (!outra || this.controle || this.menu) return;
        return escolhe(tr`Continuar aquela conversa?`, [{ rotulo: tr`Não`, valor: false }, { rotulo: tr`Abrir`, detalhe: tr`esta fica guardada em /resume`, valor: true }], 0, (sim) => (sim ? this.contasNaTela.retoma(Sessao.lista().find((s) => s.id === outra) ?? { id: outra }) : undefined)); // pode ser de outra conta
      }
      case '/help': return this.poe('texto', `${COMANDOS().map(([c, d]) => `- \`${c}\` ${d}`).join('\n')}\n\n${TECLAS()}`);
      case '/exit': return this.sai();
      case '/language': {
        const usa = (id) => { usaIdioma(id); this.salva({ idioma: id }); this.usaTema(this.cores === 'claro' || (this.cores === 'auto' && Boolean(this.fundoClaro))); this.poe('info', tr`Idioma: ${IDIOMAS[id]}`); };
        if (Object.hasOwn(IDIOMAS, arg)) return usa(arg);
        return escolhe(tr`Idioma`, Object.entries(IDIOMAS).map(([valor, rotulo]) => ({ rotulo, detalhe: valor, valor })), Object.keys(IDIOMAS).indexOf(idioma()), usa);
      }
      case '/bypass':
        if (this.bypass) { this.bypass = false; this.avisaPermissao(); return this.poe('info', tr`Permissões de volta: pergunto antes de agir.`); }
        return this.ligaBypass();
      case '/auto':
        this.auto = !this.auto;
        this.avisaPermissao();
        return this.poe('info', this.auto ? tr`Modo automático ligado: só pergunto em ação destrutiva ou fora do projeto.` : tr`Modo automático desligado.`);
      case '/copy': {
        const b = this.blocos.findLast((x) => x.tipo === 'texto');
        if (!b) return this.poe('aviso', tr`Ainda não há resposta para copiar.`);
        return this.copia(semCitacao(b.texto).trim());
      }
      case '/export': {
        const s = this.sessao;
        const anteriores = Array.from({ length: s.registro.vezes }, (_, i) => {
          const le = (fim) => fs.readFileSync(s.arquivo.replace(/\.jsonl$/, `.antes-${i + 1}.${fim}`), 'utf8');
          try {
            const inteira = le('md');
            try { return comHoras(inteira, JSON.parse(le('horas.json'))); } catch { return inteira; } // de antes de existirem as horas
          } catch { return ''; }
        });
        const texto = cofre.esconde([...anteriores, comHoras(transcreve(s.historico), lugares(s.historico))].filter(Boolean).join('\n\n'));
        if (!texto) return this.poe('info', tr`Não há conversa para exportar.`);
        const arq = tr`conversa-${new Date().toLocaleString('sv').replace(/[: ]/g, '-')}.md`;
        fs.writeFileSync(arq, texto, { flag: 'wx' });
        return this.poe('info', tr`Conversa salva em ${path.resolve(arq)}`);
      }
      case '/suggestions':
        troca({ sugerir: !this.sugerir });
        this.propoe();
        return this.poe('info', this.sugerir ? tr`Sugestões ligadas: quando o agente terminar, Tab aceita o próximo pedido sugerido.` : tr`Sugestões desligadas.`);
      case '/theme': {
        const usa = (cores) => { troca({ cores }); this.usaTema(cores === 'claro' || (cores === 'auto' && Boolean(this.fundoClaro))); };
        const cor = { auto: 'auto', light: 'claro', dark: 'escuro' }[arg];
        if (cor) return usa(cor);
        return escolhe(tr`Tema`, [['auto', tr`automático`, tr`segue a cor de fundo do terminal`], ['escuro', tr`escuro`, ''], ['claro', tr`claro`, '']].map(([valor, rotulo, detalhe]) => ({ rotulo, detalhe, valor })), ['auto', 'escuro', 'claro'].indexOf(this.cores), usa);
      }
      case '/add-dir': return parado() && this.menuPastas(this.expande(arg), escolhe);
      case '/timestamps':
        this.horas = arg === 'on' ? true : arg === 'off' ? false : !this.horas;
        this.salva({ horas: this.horas });
        return this.avisa(this.horas ? tr`Horas ligadas (em janela de ${CABE_HORA + 4} colunas ou mais)` : tr`Horas desligadas`);
      case '/queue': return this.agendaNaTela.fila(arg, escolhe);
      case '/schedule': return this.agendaNaTela.agendar(arg, escolhe);
      case '/todo': return this.menuTarefas(arg, escolhe);
      case '/account': return this.contasNaTela.comando(arg, escolhe, parado);
      case '/buddy': return this.menuBichinho(arg);
      case '/agent': return this.menuAgentes(arg, escolhe, parado);
      case '/discuss': return parado() && this.discute(arg);
      case '/anthropic': return parado() && this.menuAnthropic(escolhe);
      case '/openrouter': return parado() && this.menuOpenRouter(escolhe);
      case '/opencode': return parado() && this.conectaOpenCode();
      case '/decisions': return this.menuDecisoes(arg, escolhe, troca);
      case '/panel':
        troca({ painel: !this.painel });
        return this.avisa(this.painel ? tr`Painel ligado (a partir de 100 colunas)` : tr`Painel desligado; as abas mostram o mesmo`);
      case '/images': {
        const usa = (imagens) => {
          troca({ imagens });
          for (const c of [this, ...this.conversas.values()]) for (const b of c.blocos) for (const i of [b, ...Object.values(b.imagens ?? {})]) if (i.figura) { i.figura = undefined; b.versao++; } // redesenha as abertas
          this.tela.limpa();
          this.poe('info', tr`Imagens ${this.usaSixel ? tr`em Sixel` : tr`em blocos de texto`}. Se não aparecerem, /images blocks.`);
        };
        const [por, quem, qual] = arg.split(/\s+/);
        if (por === 'by') {
          if (!['auto', 'codex', 'openrouter'].includes(quem)) return this.poe('aviso', tr`Diga quem gera as imagens: /images by codex (plano do ChatGPT), /images by openrouter [modelo] (pago por imagem) ou /images by auto.`);
          Object.assign(gerador, { quem: quem === 'auto' ? undefined : quem, modelo: quem === 'openrouter' ? qual : undefined });
          this.salva({ gerador: gerador.quem && { ...gerador } });
          if (quem === 'openrouter' && !openrouter.chave()) return this.poe('aviso', tr`As imagens vão sair pelo OpenRouter, mas falta conectar: /openrouter.`);
          return this.poe('info', { auto: tr`Imagens geradas pelo Codex, se estiver instalado; senão, pelo OpenRouter.`, codex: tr`Imagens geradas pelo Codex, com o plano do ChatGPT.`, openrouter: tr`Imagens geradas pelo OpenRouter (${qual ?? MODELO_DE_IMAGEM}), pagas por imagem.` }[quem]);
        }
        const jeito = { auto: 'auto', blocks: 'blocos', sixel: 'sixel' }[arg];
        if (jeito) return usa(jeito);
        return escolhe(tr`Imagens`, [['auto', tr`automático`, tr`Sixel onde funciona de fato; blocos no resto`], ['blocos', tr`blocos`, tr`texto colorido: aparece em qualquer terminal`], ['sixel', 'Sixel', tr`pixels de verdade; no VS Code precisa ligar terminal.integrated.enableImages`]].map(([valor, rotulo, detalhe]) => ({ rotulo, detalhe, valor })), ['auto', 'blocos', 'sixel'].indexOf(this.imagens), usa);
      }
      case '/model': {
        const auto = () => {
          if (!doPlano(this.modelo.slug)) return this.poe('aviso', tr`O modelo automático é só para os do plano ChatGPT.`);
          if (!this.escolher.modelo) this.base = this.modelo;
          troca({ escolher: { ...this.escolher, modelo: true } });
          return this.poe('info', comecou(this.sessao.historico) ? tr`Modelo automático a partir da próxima conversa. Esta continua com ${this.modelo.slug}: trocar no meio perderia o cache e o raciocínio.` : tr`Modelo automático: escolhido pelo primeiro pedido, vale até o fim da conversa. /model com um nome volta a fixar.`);
        };
        if (arg.toLowerCase() === 'auto') return auto();
        const usa = (modelo) => (modelo?.falta ? this.poe('aviso', claudecode.comoInstalar()) : modelo ? troca({ modelo, escolher: { ...this.escolher, modelo: false }, esforco: modelo.esforcos.includes(this.esforco) ? this.esforco : undefined }) : auto());
        const exato = this.todosOsModelos.find((m) => m.slug === arg);
        if (exato) return usa(exato);
        if (arg && !this.todosOsModelos.some((m) => m.slug.includes(arg.toLowerCase()))) return this.poe('erro', tr`Modelo desconhecido: ${arg}`);
        const interruptor = this.interruptor();
        escolhe(tr`Modelo`, [...this.todosOsModelos.map((m) => ({ rotulo: m.slug, detalhe: detalheDe(m), valor: m })), ...(doPlano(this.modelo.slug) ? [{ rotulo: 'auto', detalhe: tr`escolhido pelo primeiro pedido de cada conversa`, valor: null }] : [])], this.escolher.modelo ? this.todosOsModelos.length : this.lista.findIndex((m) => m.slug === this.modelo.slug), async (m) => { const { ligado } = interruptor; await usa(m); this.usaEspecial(ligado); }, arg);
        Object.assign(this.menu, { interruptor, rodape: tr`Enter aplica · Tab liga e desliga o Game Dev · Esc não muda nada${this.menu.todos ? tr` · digite para filtrar` : ''}` });
        return;
      }
      case '/game': {
        if (!['', 'on', 'off'].includes(arg)) return this.poe('erro', tr`Use /game, /game on ou /game off.`);
        return this.usaEspecial(arg ? arg === 'on' : !this.especial, true);
      }
      case '/effort': {
        const niveis = this.modelo.esforcos ?? [];
        const daAuto = niveis.length > 1 && !this.modelo.slug.endsWith(':free');
        const usa = (esforco) => {
          if (esforco !== 'auto') return troca({ esforco, escolher: { ...this.escolher, esforco: false } });
          if (!daAuto) return this.poe('aviso', tr`O esforço automático não vale para o ${this.modelo.slug}: ele não tem níveis de esforço, ou tem limite de chamadas por dia.`);
          troca({ esforco: undefined, escolher: { ...this.escolher, esforco: true } });
          this.sessao.falhasDaEscolha = 0;
          return this.poe('info', tr`Esforço automático: antes de cada pedido, o ${leve(this.modelo, this.lista).modelo.slug} escolhe quanto pensar. /effort com um nível volta a fixar.`);
        };
        if (arg) return arg.toLowerCase() === 'auto' ? usa('auto') : niveis.includes(arg) ? usa(arg) : this.poe('erro', tr`Este modelo aceita: ${niveis.join(', ')}`);
        return escolhe(tr`Esforço de raciocínio`, [{ rotulo: this.nomeDoPadrao(this.modelo), detalhe: esforcoDe(this.especial, this.modelo) ? tr`o que o modo usa para jogos` : tr`sugerido para programar com este modelo`, valor: undefined }, ...niveis.map((n) => ({ rotulo: n, valor: n })), ...(daAuto ? [{ rotulo: 'auto', detalhe: tr`escolhido a cada pedido, conforme a dificuldade`, valor: 'auto' }] : [])], this.escolher.esforco ? niveis.length + 1 : niveis.indexOf(this.esforco) + 1, usa);
      }
      case '/budget': {
        if (arg) return this.usaOrcamento(leOrcamento(arg));
        const prontos = ['100k', '300k', '1m', ...(openrouter.chave() || anthropic.chave() ? ['1usd', '5usd'] : [])].map(leOrcamento);
        const ehAtual = (l) => escreveOrcamento(l) === escreveOrcamento(this.orcamento);
        const limites = [null, ...(this.orcamento && !prontos.some(ehAtual) ? [this.orcamento] : []), ...prontos];
        return escolhe(tr`Limite de gasto por pedido`, limites.map((l) => ({ rotulo: l ? mostraOrcamento(l) : tr`sem limite`, detalhe: [ehAtual(l) && tr`o de agora`, l?.tipo === 'tokens' && tr`fora do cache, mais o gerado`, l?.tipo === 'dolares' && tr`só em modelo pago por uso`].filter(Boolean).join(' · '), valor: l })), limites.findIndex(ehAtual), (l) => this.usaOrcamento(l));
      }
      case '/new': return parado() && this.troca(new Sessao({ extras: this.extras, pastas: this.pastas }), 'clear');
      case '/resume': return parado() && estante.retomaUma(this, arg, escolhe);
      case '/rename': return estante.renomeiaEsta(this, arg);
      case '/pin': return estante.fixaEsta(this);
      case '/delete': return parado() && estante.apagaEsta(this, escolhe);
      case '/undo': {
        if (!parado()) return;
        const r = await this.sessao.desfaz();
        if (!r) return this.poe('info', tr`Nada para desfazer desde que o programa abriu.`);
        const deAgente = ehDeAgente([{ text: r.pedido }]); // começou pela mensagem de outro agente: o seu último pedido fica
        const i = this.blocos.findLastIndex((b) => (deAgente ? b.deAgente : b.tipo === 'usuario'));
        if (i >= 0) this.blocos.splice(i);
        this.plano = this.sessao.registro?.plano ?? null;
        this.esqueceProposta(); // ela falava do que acabou de ser desfeito
        const partes = [tr`Desfeito: ${semCabecalho(r.pedido).replace(/\s+/g, ' ').slice(0, 80)}`, ...r.feitos.map((f) => `${fs.existsSync(path.resolve(this.sessao.fotos.git.cwd, f)) ? tr`voltou` : tr`removido`} ${f}`), ...r.pulados.map((f) => tr`mantido ${f}: mudou depois do pedido`)];
        for (const p of r.pastasSemFoto ?? []) partes.push(tr`os arquivos de ${p} não voltaram: a pasta ficou sem foto neste pedido`);
        for (const f of r.recusasDeVolta ?? []) partes.push(tr`voltou junto, ao menos em parte, o que você tinha recusado no /diff: ${f}`);
        if (r.semFoto) partes.push(tr`os arquivos não voltaram: este pedido ficou sem foto`);
        this.poe(r.semFoto || r.pastasSemFoto || r.recusasDeVolta?.length || r.pulados.length ? 'aviso' : 'info', partes.join('\n'));
        if (!this.editor.texto && !deAgente) this.editor.define(r.pedido); // para corrigir e mandar de novo; o de outro agente iria como se fosse seu
        return this.atualizaEdicoes();
      }
      default: {
        if (this.extras.skills?.some((s) => s.usuario && `/${s.nome}` === nome)) return this.envia(texto);
        const p = this.ligados?.prompts().find((x) => `/${x.servidor}:${x.nome}` === nome);
        if (!p) return this.poe('erro', tr`Comando desconhecido: ${nome}. Digite / para ver a lista.`);
        // Um valor por argumento, na ordem; o último leva o que sobrar.
        const palavras = arg.split(/\s+/).filter(Boolean);
        const args = Object.fromEntries(p.argumentos.map((a, i, t) => [a.name, i === t.length - 1 ? palavras.slice(i).join(' ') : palavras[i]]).filter(([, v]) => v));
        const falta = p.argumentos.find((a) => a.required && !args[a.name]);
        if (falta) return this.poe('erro', tr`Falta ${falta.name}. Uso: ${nome} ${p.argumentos.map((a) => (a.required ? `<${a.name}>` : `[${a.name}]`)).join(' ')}`);
        const r = await this.ligados.prompt(p.servidor, p.nome, args);
        return this.envia(r);
      }
    }
  }

  /** Daqui em diante o seu teclado vai para este terminal, até Ctrl+] ou um clique. */
  digita(terminal) { this.digitando = terminal; this.pede(); }

  abreAgente(c) { Object.assign(this, { vendo: c, topo: null }); this.pede(); }

  /** `qual` é o nome ou a posição da aba. As edições abrem o visualizador, que já é uma tela inteira. */
  abreAba(qual) {
    const aba = typeof qual === 'number' ? ABAS[qual]?.[0] : qual;
    if (!aba) return;
    this.visor = null;
    if (aba === 'edicoes') return this.abreEdicoes();
    Object.assign(this, { aba, topoAba: 0, vendo: null });
    this.pede();
  }

  /** Uma aba que não é a conversa está à mostra? A conversa de um agente fica por cima dela. */
  get naAba() { return this.aba !== 'conversa' && !this.vendo; }

  // ---------- visualizador de edições ----------

  /** `vai` é o trecho a mostrar: a posição, ou a chave dele no guia. */
  async abreEdicoes(arquivo, vai) {
    if (!this.edicoes.length) {
      this.visor = null;
      return this.poe('info', this.sessao.turnos.some((t) => t.antes === false) ? tr`Sem lista de edições: esta pasta ficou sem foto.` : tr`Nenhum arquivo mudou nesta conversa.`);
    }
    const era = this.visor;
    // O arquivo recusado por inteiro sai da lista: fica o que tomou o lugar dele.
    const i = Math.max(this.edicoes.findIndex((x) => x.path === arquivo), arquivo === undefined ? 0 : -1);
    const e = this.edicoes[i] ?? this.edicoes[Math.min(era?.i ?? 0, this.edicoes.length - 1)];
    const mesmo = era?.path === e.path;
    const v = this.visor = { i: this.edicoes.indexOf(e), k: 0, topo: 0, linhas: null, trechos: [], ...(mesmo && era), path: e.path, vai: vai ?? (mesmo ? era.vai : undefined), confirma: era?.confirma, comenta: era?.comenta };
    this.pede();
    const { base, agora } = this.sessao;
    const patch = await this.sessao.diff(e.path).catch((erro) => `Binary files\n${erro.message}`);
    if (this.visor !== v) return;
    v.linhas = leDiff(patch).map((l) => ({ ...l, texto: limpa(l.texto).replaceAll('\t', '    ') }));
    v.mostrado = { base, agora };
    v.trechos = (this.sessao.revisao?.le(e.path, e.tipo, patch) ?? []).slice(0, Math.max(1, v.linhas.filter((l) => l.tipo === '@').length)); // num diff cortado, só os que aparecem
    this.pede();
    if (typeof v.vai !== 'string') { v.k = Math.max(0, Math.min(v.vai ?? v.k, v.trechos.length - 1)); v.rola = v.vai !== undefined; v.vai = undefined; return; }
    const k = v.trechos.findIndex((t) => t.chave === v.vai);
    v.vai = undefined;
    if (k < 0) return this.passaGuia(this.guia?.d ?? 1); // já foi recusado, ou o código mudou: segue para o próximo
    Object.assign(v, { k, rola: true });
  }

  passaArquivo(d, vai) {
    const i = this.edicoes.findIndex((e) => e.path === this.visor.path);
    this.abreEdicoes(this.edicoes[(i + d + this.edicoes.length) % this.edicoes.length].path, vai);
  }

  // ---------- revisão dos trechos ----------

  /** O trecho seguinte, ou o anterior, passando de um arquivo para o outro. Com um guia, na ordem dele. */
  passaTrecho(d) {
    const v = this.visor;
    if (this.guia) return this.passaGuia(d);
    if (v.trechos[v.k + d]) { Object.assign(v, { k: v.k + d, rola: true }); return; }
    if (this.edicoes.length > 1) this.passaArquivo(d, d > 0 ? 0 : Infinity);
  }

  passaGuia(d) {
    const { guia } = this;
    if (!guia) return;
    const passo = guia.passos[guia.i + d];
    if (!passo) return this.avisa(d > 0 ? tr`Fim do guia. /diff volta à ordem de sempre` : tr`É o começo do guia`);
    Object.assign(guia, { i: guia.i + d, d: Math.sign(d) || 1 });
    return this.abreEdicoes(passo.path, passo.chave);
  }

  async guiaDoDiff() {
    if (!this.edicoes.length) return this.abreEdicoes();
    const { sessao } = this;
    const { gasto } = sessao;
    const antes = gasto.entrada + gasto.saida;
    let r = null;
    await this.trabalha(async (sinal) => {
      this.fase = tr`Escolhendo a ordem de leitura`;
      try { r = await sessao.guiaDoDiff(leve(this.modelo, this.lista), { sinal }); } catch (e) { sinal.throwIfAborted(); r = { passos: null, erro: e.message, trechos: [] }; }
    });
    if (!r || sessao !== this.sessao || this.controle) return; // Esc, ou você já pediu outra coisa
    const custo = gasto.entrada + gasto.saida - antes;
    this.guia = r.passos && { passos: r.passos, i: 0, d: 1 };
    if (r.passos) this.poe('info', tr`Guia de leitura: ${r.passos.length} trechos, ${mil(custo)} tokens. N vai para o próximo.`);
    else if (r.erro || r.trechos.length > 1) this.poe('aviso', tr`Sem guia desta vez${r.erro ? `: ${r.erro}` : tr`: a resposta não servia`}. Vale a ordem de sempre.`);
    return r.passos ? this.abreEdicoes(r.passos[0].path, r.passos[0].chave) : this.abreEdicoes();
  }

  marcaVisto(k = this.visor.k) {
    const t = this.visor.trechos[k];
    if (t && this.sessao.revisao.marca(t.chave) && k === this.visor.k) this.passaTrecho(1);
  }

  /** O agente mexe nos mesmos arquivos: recusar no meio do trabalho dele misturaria os dois. */
  #podeRecusar() {
    if (this.controle) this.avisa(tr`Espere o agente terminar para recusar, ou interrompa com Esc na conversa`);
    return !this.controle && !this.recusando && Boolean(this.sessao.revisao && this.visor?.mostrado);
  }

  /** `alvos` são trechos, ou { path } para o arquivo todo; sem eles, a última recusa é desfeita. */
  async recusa(alvos, mostrado = this.visor?.mostrado) {
    if (!this.#podeRecusar()) return;
    this.recusando = true;
    const { sessao } = this;
    const { path: arquivo, k } = this.visor;
    try {
      const r = alvos ? await sessao.revisao.recusa(mostrado, alvos) : await sessao.revisao.volta();
      if (sessao !== this.sessao) return;
      const [n, m] = [r?.feitos.length, r?.mudaram.length];
      this.avisa(!r ? tr`Nenhuma recusa para desfazer` : r.falhas.length ? tr`Não consegui gravar ${limpa(r.falhas[0].path)}: ${r.falhas[0].erro}` : m ? tr`${limpa(r.mudaram[0])} mudou enquanto você lia: não toquei nele, e o que está na tela agora é o de agora`
        : !alvos ? tr`A recusa foi desfeita` : n > 1 ? tr`Recusado em ${n} arquivos · U desfaz` : tr`Recusado · U desfaz`);
      await this.atualizaEdicoes();
      if (this.visor) await this.abreEdicoes(arquivo, this.visor.path === arquivo ? k : 0);
    } catch (e) { this.avisa(e.message); } finally { this.recusando = false; }
  }

  /** Pergunta no pé da tela antes de voltar mais de um trecho. */
  recusaVarios(alvos, texto) {
    if (!this.#podeRecusar() || !alvos.length) return;
    const { mostrado } = this.visor;
    this.visor.confirma = { texto, faz: () => this.recusa(alvos, mostrado) };
  }

  recusaArquivo() {
    const { path: arquivo, trechos } = this.visor;
    this.recusaVarios([{ path: arquivo }], tr`Recusar ${limpa(arquivo)} inteiro? ${trechos.length === 1 ? tr`1 trecho volta` : tr`${trechos.length} trechos voltam`} ao que era.`);
  }

  async recusaNaoVistos() {
    if (!this.#podeRecusar()) return;
    const { revisao } = this.sessao;
    const v = this.visor;
    const alvos = (await revisao.todos(v.mostrado).catch(() => [])).filter((t) => !revisao.vistos.has(t.chave));
    if (this.visor !== v) return;
    if (!alvos.length) return this.avisa(tr`Você marcou tudo como visto`);
    const n = new Set(alvos.map((t) => t.path)).size;
    this.recusaVarios(alvos, tr`Recusar tudo o que você não marcou como visto: ${alvos.length === 1 ? tr`1 trecho` : tr`${alvos.length} trechos`} em ${n === 1 ? tr`1 arquivo` : tr`${n} arquivos`}?`);
    this.pede();
  }

  comenta(k = this.visor.k) {
    const t = this.visor.trechos[k];
    if (t) this.visor.comenta = { t, editor: new Editor() };
  }

  #teclaDoVisor(e) {
    const v = this.visor;
    const t = e.tecla;
    const letra = e.texto === 'X' || e.texto === 'A' ? e.texto : e.texto?.toLowerCase(); // com o Caps Lock ligado, o X ainda pergunta antes
    if (v.comenta) {
      const { editor, t: trecho } = v.comenta;
      if (t === 'esc') v.comenta = undefined;
      else if (t === 'enter') {
        const texto = editor.texto.trim();
        v.comenta = undefined;
        if (!texto) return;
        this.visor = null;
        this.aba = 'conversa';
        return void this.envia(comentario(texto, trecho, this.sessao.revisao.daqui(trecho.path)));
      } else if (e.texto) editor.insere(e.texto);
      else if (t !== 'cima' && t !== 'baixo') editor.tecla(t);
      return;
    }
    if (v.confirma) {
      const { faz } = v.confirma;
      if (t === 'enter') { v.confirma = undefined; return faz(); }
      if (t === 'esc') v.confirma = undefined;
      return;
    }
    if (t === 'esc' || letra === 'q') this.visor = null;
    else if (t === 'cima') this.rola(-1);
    else if (t === 'baixo') this.rola(1);
    else if (t === 'direita' || t === 'tab') this.passaArquivo(1);
    else if (t === 'esquerda' || t === 'shift+tab') this.passaArquivo(-1);
    else if (!this.sessao.revisao) return;
    else if (letra === 'n') this.passaTrecho(1);
    else if (letra === 'p') this.passaTrecho(-1);
    else if (letra === ' ') this.marcaVisto();
    else if (letra === 'x') { if (v.trechos[v.k]) this.recusa([v.trechos[v.k]]); } else if (letra === 'X') this.recusaArquivo();
    else if (letra === 'A') this.recusaNaoVistos();
    else if (letra === 'u') this.recusa();
    else if (letra === 'c') this.comenta();
  }

  // ---------- entrada ----------

  recebe(dados) {
    for (const e of this.decodificador.le(dados)) this.evento(e);
    this.pede();
  }

  rola(d) {
    if (this.visor) { this.visor.topo += d; return; } // o desenho limita
    if (this.naAba) { this.topoAba += d; return; }
    const fim = Math.max(0, (this.total ?? 0) - this.altura);
    const novo = Math.max(0, (this.topo ?? fim) + d);
    this.topo = novo >= fim ? null : novo;
  }

  evento(e) {
    if (e.texto || e.tecla || e.cola) this.ultimaTecla = Date.now();
    if (e.texto || e.tecla || e.cola !== undefined || e.roda || e.mouse === 'aperta') this.letreiro = null; // qualquer tecla pula a abertura, e continua valendo
    if (e.texto || e.tecla || e.cola !== undefined) this.jogo.tecla();
    if (e.roda) return this.rola(e.roda * 3);
    if (e.mouse) { if (e.mouse === 'aperta') this.digitando = null; return this.#mouse(e); }
    if (e.sabe) { this.dizSixel = e.sabe.includes(4); return; }
    if (e.celula) { if (e.celula.w && e.celula.h) this.celula = e.celula; return; }
    if (e.fundo) {
      this.fundoClaro = ehClaro(e.fundo);
      if (this.cores === 'auto') this.usaTema(this.fundoClaro);
      return;
    }
    if (this.digitando?.fim !== undefined || this.menu || this.visor || !this.naAba) this.digitando = null;
    if (this.digitando) {
      if (SAI_DO_TERMINAL.includes(e.tecla)) this.digitando = null;
      else this.digitando.daPessoa(doEvento(e, this.digitando.emulador.modos));
      return;
    }
    if (e.cola !== undefined) return this.cola(e.cola);
    if (e.texto?.length > 4 && imagensNo(e.texto).length) return this.cola(e.texto); // arquivo arrastado num terminal que não marca colagem
    const t = e.tecla;
    if ((t === 'ctrl+c' || t === 'ctrl+x') && !this.visor && !this.menu?.oculto && this.editor.selecao) { // copiada, a seleção sai: o Ctrl+C seguinte volta a interromper
      this.copia(this.editor.selecionado);
      if (t === 'ctrl+x') this.editor.tiraSelecao(); else this.editor.marca = null;
      return;
    }
    if (t === 'ctrl+c') {
      if (this.controle) return this.controle.abort();
      if (this.visor || this.menu) { this.visor = this.menu = null; return; }
      if (this.editor.texto) return this.editor.define('');
      return this.sai();
    }
    if (t === 'ctrl+l') return this.tela.limpa();
    const pagina = Math.max(1, this.altura - 2);
    if (t === 'pgcima') return this.rola(-pagina);
    if (t === 'pgbaixo') return this.rola(pagina);
    if (t === 'ctrl+inicio') return this.rola(-Infinity);
    if (t === 'ctrl+fim') return this.rola(Infinity);
    if (t === 'ctrl+o') {
      this.tudoAberto = !this.tudoAberto;
      for (const b of this.blocos) b.aberto = undefined;
      this.topo = null;
      return this.guardaConfig();
    }
    if (t === 'ctrl+e' || t === 'f2') { if (this.visor) this.visor = null; else this.abreEdicoes(); return; }
    if (/^alt\+[1-5]$/.test(t)) return this.abreAba(Number(t[4]) - 1);
    if (t === 'f3') return this.abreAba((ABAS.findIndex(([id]) => id === this.aba) + 1) % (ABAS.length - 1)); // as edições têm o Ctrl+E
    if (t === 'f1') { this.abreAba('conversa'); return this.comando('/help'); }
    if ((t === 'alt+v' || t === 'ctrl+v') && !this.visor && !this.menu) return void this.colaImagem(t === 'ctrl+v');
    if (this.visor) return void this.#teclaDoVisor(e);
    if (t === 'shift+tab') return this.trocaPermissao(); // antes do menu: vale com uma pergunta aberta
    if (this.menu) return this.teclaDoMenu(e);
    const sugestoes = this.sugestoes();
    if (sugestoes.length) {
      this.iSug = Math.min(this.iSug ?? 0, sugestoes.length - 1);
      if (t === 'cima' || t === 'baixo') { this.iSug = (this.iSug + (t === 'cima' ? -1 : 1) + sugestoes.length) % sugestoes.length; return; }
      const escolhida = sugestoes[this.iSug];
      if (t === 'tab' || (t === 'enter' && escolhida.arquivo)) { escolhida.usa(); this.iSug = 0; return; }
      if (t === 'esc') { this.semSugestao = this.editor.antes; return; }
      if (t === 'enter') escolhida.usa();
    }
    if (t === 'tab') { if (this.proposta) this.editor.define(this.proposta); return; }
    if (t === 'baixo' && !this.editor.texto && this.proposta) { this.iProp = (this.iProp + 1) % this.propostas.length; return; }
    if (t === 'esc') { if (this.vendo) return Object.assign(this, { vendo: null, topo: null }); if (this.naAba) return this.abreAba('conversa'); if (this.controle) this.controle.abort(); else this.esqueceProposta(); return; }
    if (t === 'enter') {
      if (this.colando.size) return void Promise.all(this.colando).then(() => { this.evento(e); this.pede(); }); // a imagem ainda está chegando: envia quando chegar
      const texto = this.editor.envia();
      this.iSug = 0;
      if (texto) this.extras.hub?.escreveu();
      const comBarra = texto.replace(/^\/\w+/, (n) => canonico(n));
      if (this.vendo && texto && !texto.startsWith('/')) return this.falaComAgente(texto);
      if (texto && !(this.naAba && /^(\/(todo|panel)\b|!)/.test(comBarra))) this.aba = 'conversa'; // a resposta aparece lá
      if (/^\/[\w:.-]+(\s|$)/.test(texto) && (!texto.includes('\n') || /^\/(goal|team|plan|todo|best|queue|schedule)\s/.test(comBarra))) return this.comando(texto).catch((erro) => this.falhou(erro));
      if (/^!\s*\S/.test(texto)) return this.roda(this.expande(texto.slice(1).trim()));
      return texto ? this.envia(texto) : undefined;
    }
    if (t === 'cima' && !this.editor.texto && this.fila.length) { // tira da fila para corrigir
      return this.editor.define(pedidoDe(this.fila.pop()));
    }
    if (e.texto) { this.editor.insere(e.texto); this.iSug = 0; } else this.editor.tecla(t);
  }

  /** Deixa no menu só o que tem todas as palavras digitadas. */
  filtra(filtro) {
    const palavras = filtro.toLowerCase().split(/\s+/);
    const itens = this.menu.todos.filter((x) => palavras.every((p) => `${x.rotulo} ${x.detalhe ?? ''}`.toLowerCase().includes(p)));
    Object.assign(this.menu, { filtro, itens, i: 0 });
  }

  teclaDoMenu(e) {
    const m = this.menu;
    const n = m.itens.length;
    if (m.interruptor && e.tecla === 'tab') return m.interruptor.vira();
    if (m.todos && e.texto) return this.filtra(m.filtro + e.texto);
    if (m.todos && e.tecla === 'volta') return this.filtra(m.filtro.slice(0, -1));
    if (!n && e.tecla !== 'esc') return;
    if (e.tecla === 'esc') { if (m.fecha) { this.menu = null; m.desistiu?.(); } else this.controle?.abort(); return; }
    // Um Enter que já vinha a caminho quando a pergunta apareceu não pode aprovar nada.
    if (m.desde && Date.now() - m.desde < 400) return;
    if (e.tecla === 'enter') return m.responde && (m.oculto ? this.editor.texto : this.editor.texto.trim()) ? m.responde(m.oculto ? this.editor.texto : this.editor.texto.trim()) : m.escolhe(m.itens[m.i]);
    if (m.nota && e.tecla === 'tab') return m.nota(this.editor.texto.trim());
    if (m.anda && !this.editor.texto && (e.tecla === 'esquerda' || e.tecla === 'direita')) return m.anda(e.tecla === 'esquerda' ? -1 : 1);
    if (!this.editor.texto && (e.tecla === 'cima' || e.tecla === 'baixo')) { m.i = (m.i + (e.tecla === 'cima' ? -1 : 1) + n) % n; return; }
    if (m.marcados && !this.editor.texto && /^[1-9 ]$/.test(e.texto ?? '')) { // várias respostas: marca e desmarca
      const { valor } = m.itens[e.texto === ' ' ? m.i : Number(e.texto) - 1] ?? {};
      if (valor && !m.marcados.delete(valor)) m.marcados.add(valor);
      return;
    }
    if (!m.oculto && !this.editor.texto && /^[1-9]$/.test(e.texto ?? '') && Number(e.texto) <= n) return m.escolhe(m.itens[Number(e.texto) - 1]);
    if (!m.responde) return;
    if (e.texto) this.editor.insere(e.texto);
    else this.editor.tecla(e.tecla);
  }

  sugestoes() {
    const { antes, texto } = this.editor;
    if (this.menu || this.semSugestao === antes) return [];
    const skills = (this.extras.skills ?? []).filter((s) => s.usuario);
    if (/^\/[\w:.-]*$/.test(texto)) {
      const prompts = this.ligados?.prompts?.().map((p) => [`/${p.servidor}:${p.nome}`, limpa(p.descricao ?? '')]) ?? [];
      return [...COMANDOS(), ...prompts, ...skills.map((s) => [`/${s.nome}`, descricaoDe(s)])].filter(([c]) => c.startsWith(texto)).map(([rotulo, detalhe]) => ({ rotulo, detalhe, usa: () => this.editor.define(rotulo) }));
    }
    const s = antes.match(/(?:^|\s)\$([\w:.-]*)$/)?.[1];
    if (s !== undefined) {
      return skills.filter((x) => x.nome.startsWith(s) && x.nome !== s).slice(0, 30)
        .map((x) => ({ rotulo: `$${x.nome}`, detalhe: x.descricao, arquivo: true, usa: () => { this.editor.antes = `${antes.slice(0, antes.length - s.length)}${x.nome} `; } }));
    }
    const q = antes.match(/(?:^|\s)@([^\s@]*)$/)?.[1].toLowerCase();
    if (q === undefined) return [];
    const nota = (f) => { const n = f.toLowerCase(), b = n.slice(n.lastIndexOf('/') + 1); return b.startsWith(q) ? 0 : b.includes(q) ? 1 : n.includes(q) ? 2 : 9; };
    return this.arquivos.map((f) => [nota(f), f]).filter(([n]) => n < 9).sort((a, b) => a[0] - b[0] || a[1].length - b[1].length).slice(0, 30)
      .map(([, f]) => ({ rotulo: f, arquivo: true, usa: () => { this.editor.antes = `${antes.slice(0, antes.length - q.length - 1)}${f} `; } }));
  }

  // ---------- desenho ----------

  /** Junta pedidos de desenho: no máximo uns 30 quadros por segundo. */
  pede() {
    this.agendado ??= setTimeout(() => { this.agendado = null; this.desenha(); }, 30);
  }

  get usaSixel() { return this.imagens === 'sixel' || (this.imagens === 'auto' && Boolean(this.dizSixel) && sixelDeVerdade()); }

  /** Prepara a imagem de um bloco aberto; de novo se o terminal encolheu e ela não cabe mais. */
  async #carrega(b, max, dono = b) {
    if (b.carregando || (b.figura && (b.figura.colunas ?? 0) + 4 <= max)) return;
    b.carregando = true;
    let f;
    const celula = this.usaSixel ? this.celula ?? { w: 10, h: 20 } : undefined;
    // Em blocos, tamanho é nitidez: usa mais da tela. A célula do VS Code é mais estreita, e o console do Windows informa uma medida inventada.
    const [colunas, linhas] = celula ? [80, 24] : [120, 40];
    const proporcao = process.platform !== 'win32' && this.celula ? this.celula.w / this.celula.h : process.env.TERM_PROGRAM === 'vscode' ? 0.42 : 0.5;
    try { f = await figura(b.imagem, { colunas: Math.min(colunas, max - 4), linhas: Math.max(6, Math.min(linhas, this.altura - 4)), celula, proporcao, claro: this.fundoClaro ?? this.cores === 'claro' }); } catch (e) { f = { erro: limpa(e.code === 'ENOENT' ? tr`a imagem não existe mais` : e.message) }; }
    Object.assign(b, { figura: f, carregando: false });
    this.muda(dono, {});
  }

  /** Linhas de um bloco, guardadas até algo nele mudar. */
  linhasDo(b, max) {
    const aberto = b.aberto ?? this.tudoAberto;
    if (aberto && b.imagem && b.estado === 'ok') this.#carrega(b, max);
    if (b.tipo === 'texto' && b.texto.includes('![')) {
      if (b.vista !== b.texto) { // resposta com imagem: `![descrição](caminho)` sozinho numa linha
        b.vista = b.texto;
        for (const { imagem } of markdown(b.texto, 200)) {
          const arquivo = imagem && !b.imagens?.[imagem] && destino(imagem)?.arquivo;
          if (arquivo && ehImagem(arquivo)) (b.imagens ??= Object.create(null))[imagem] = { imagem: arquivo };
        }
      }
      for (const i of Object.values(b.imagens ?? {})) this.#carrega(i, max, b);
    }
    if (b.tipo === 'grupo') return monta(b, max, false, 0);
    const quadro = b.estado === 'rodando' ? Math.floor(Date.now() / 100) % GIRO.length : 0;
    const horario = this.horas && b.em && max >= CABE_HORA ? hora(b.em) : '';
    const chave = `${max}|${aberto}|${b.versao}|${quadro}|${horario}`;
    if (b.chave === chave) return b.linhas;
    b.chave = chave;
    return (b.linhas = horario ? comHora(monta, b, max, horario) : monta(b, max, aberto, quadro));
  }

  /** Entrega o quadro à tela, com a seleção do mouse em destaque. */
  #mostra(quadro, cursor) {
    if (this.selecao?.ate) {
      quadro = quadro.map((l, y) => {
        const t = this.#trecho(y);
        if (!t) return l;
        const puro = stripVTControlCharacters(l);
        return `${colunas(puro, 0, t[0])}\x1b[7m${colunas(puro, ...t)}\x1b[27m${colunas(puro, t[1])}`;
      });
    }
    this.tela.desenha(quadro, cursor, this.figuras);
  }

  desenha() {
    const L = Math.max(20, this.tela.colunas);
    const A = Math.max(8, this.tela.linhas);
    this.cliques = [];
    this.mapa = [];
    this.figuras = [];
    if (this.visor) { this.ondeFaixa = null; return this.#desenhaVisor(L, A); }
    const comBichinho = this.bichinho.ligado && cabe(L, A);
    const caixa = this.#caixa(L - (comBichinho ? LARGO : 0), Math.max(1, Math.min(8, Math.floor(A / 3))));
    if (comBichinho) { // ao lado da caixa, que tem pelo menos as mesmas três linhas: não tira espaço da conversa
      const desenho = this.bichinho.linhas();
      caixa.linhas = caixa.linhas.map((l, i, t) => l + pinta([[` ${desenho[i - t.length + desenho.length] ?? ''}`, `38;5;${this.bichinho.cor}`]], LARGO));
    }
    const fila = this.#desenhaFila(L);
    const menu = [...fila, ...this.#desenhaMenu(L, Math.max(3, A - caixa.linhas.length - 6))];
    if (this.menu?.interruptor) menu.chave = { y: fila.length + 1, vira: this.menu.interruptor.vira }; // embaixo do título
    this.y0 = A >= 30 ? 3 : A >= 14 ? 2 : 1; // cabeçalho, abas e um respiro; em janela muito baixa, as abas ficam só no teclado
    const livres = Math.max(1, A - 2 - this.y0 - menu.length - caixa.linhas.length);
    this.#sincronizaJogo();
    // A faixa do Game Dev, entre a conversa e a linha de atividade. Com o botão do mouse apertado o tamanho dela não muda: a seleção sairia do lugar.
    const nFaixa = this.naAba || this.vendo ? 0 : this.selecao ? Math.min(this.ondeFaixa?.n ?? 0, livres - 1) : this.jogo.altura(L, A, livres);
    const { faixa, estado } = this.jogo;
    const pronta = faixa?.L === L && faixa.n === nFaixa && faixa.claro === this.jeito.claro; // a que o relógio dela já pôs na tela
    const linhasDaFaixa = !nFaixa ? [] : estado ? pronta ? faixa.linhas : this.jogo.desenha(L, nFaixa, this.jeito) : Array(nFaixa).fill([]);
    const altura = this.altura = livres - nFaixa;
    this.ondeFaixa = nFaixa ? { y: this.y0 + altura, L, n: nFaixa } : null;
    const painel = this.painel && !this.naAba && L >= 100 && (this.edicoes.length || this.plano || this.equipe) ? 38 : 0;
    const corpo = this.naAba ? this.#corpoDaAba(L, altura) : this.#corpo(L - painel, altura);
    const lado = painel ? this.#painel(painel, altura, L - painel) : [];
    const quadro = [this.#cabecalho(L), ...(this.y0 > 1 ? [this.#abas(L)] : []), ...(this.y0 > 2 ? [' '.repeat(L)] : []), ...corpo.map((l, i) => l + (lado[i] ?? '')), ...linhasDaFaixa.map((l) => (l.length ? escreve(l) : ' '.repeat(L))), this.#atividade(L), ...menu, ...caixa.linhas, this.#rodape(L)];
    if (this.letreiro) { const l = this.#letreiro(L, altura); quadro.splice(this.y0 + ((altura - l.length) >> 1), l.length, ...l.map((x) => pinta(x, L))); }
    if (menu.chave) this.cliques.push({ y: this.y0 + livres + 1 + menu.chave.y, de: 0, ate: L, faz: menu.chave.vira });
    this.ondeEscreve = { d: caixa.d, y: this.y0 + livres + 2 + menu.length }; // para o mouse achar o texto da caixa
    this.#mostra(quadro.slice(0, A), { x: caixa.x, y: this.y0 + livres + 1 + menu.length + caixa.y });
    if (Date.now() < this.animaAte) this.pede();
    this.#ritmoDaFaixa();
  }

  #cabecalho(L) {
    const n = this.edicoes.length;
    const soma = (c) => this.edicoes.reduce((s, e) => s + (e[c] ?? 0), 0);
    const direita = n ? [[`${n} ${n === 1 ? tr`arquivo` : tr`arquivos`} `, COR.fraco], [`+${soma('mais')} `, COR.ok], [`−${soma('menos')} `, COR.erro]] : [];
    const mais = this.sessao.pastas?.length ? ` +${this.sessao.pastas.length}` : ''; // pastas acrescentadas
    const esquerda = this.vendo ? [[' ← ', COR.acento], [encurta(this.vendo.agente.nome, 32), COR.forte], [encurta(`  ${this.vendo.agente.quem ? `${this.vendo.agente.quem} · ` : ''}${tr`${nomeDoEstado(this.vendo.agente.estado)} · Esc volta`}`, Math.max(0, L - 36 - larguraLinha(direita))), COR.fraco]] : [[' ◆ NewCodex ', `${COR.forte};${COR.acento}`], [encurtaCaminho(this.pasta, Math.max(0, L - 14 - larguraLinha(direita) - largura(mais))), COR.fraco], [mais, COR.fraco]];
    if (n) this.cliques.push({ y: 0, de: L - larguraLinha(direita), ate: L, faz: () => this.abreEdicoes() });
    return pinta(esquerda, L - larguraLinha(direita)) + pinta(direita);
  }

  #abas(L) {
    const atual = this.vendo ? 'time' : this.aba;
    const curto = L < 76; // sem os números do atalho
    const spans = [];
    let x = 0;
    ABAS.forEach(([id, nomeDaAba], i) => {
      const nome = nomeDaAba();
      const n = contador(this, id);
      const partes = [[curto ? ' ' : ` ${i + 1} `, COR.borda], [nome, id === atual ? `4;${COR.forte};${COR.acento}` : n ? '' : COR.fraco], ...(n ? [[` ${n[0]}`, n[1]]] : []), ['  ', '']];
      const w = larguraLinha(partes);
      if (x + w - 2 > L) return; // a que não cabe inteira fica de fora; o atalho dela continua valendo
      this.cliques.push({ y: 1, de: x, ate: x + w - 1, faz: () => this.abreAba(id) });
      spans.push(...partes);
      x += w;
    });
    return pinta(spans, L);
  }

  #corpoDaAba(L, altura) {
    const linhas = conteudo(this, this.aba, Math.max(10, L - 4));
    this.topoAba = Math.max(0, Math.min(this.topoAba, linhas.length - altura));
    const barra = this.#barra(altura, linhas.length, this.topoAba);
    return barra.map((b, i) => {
      const l = linhas[this.topoAba + i] ?? [];
      const y = i + this.y0;
      if (l.faz) this.cliques.push({ y, de: 0, ate: L - 1, faz: l.faz });
      this.mapa[y] = { texto: ` ${l.map(([t]) => t).join('')}`, pre: 1, fim: L - 1, junta: l.junta };
      return ` ${pinta(l, L - 2)}${b}`;
    });
  }

  #corpo(L, altura) {
    const max = Math.max(10, L - 4);
    const trechos = []; // cada bloco com a posição da primeira linha dele
    let total = 0;
    let anterior = null;
    const { blocos } = this.vendo ?? this;
    let ultimo = Date.now(); // sem mudança de dia não há separador; a conversa de outro dia começa por um
    for (const b of agrupa(blocos, this.tudoAberto)) {
      const linhas = this.linhasDo(b, max);
      if (!linhas.length) continue;
      if (this.horas && b.em && max >= CABE_HORA) {
        if (!mesmoDia(ultimo, b.em)) { if (anterior) total++; trechos.push(anterior = { b: { tipo: 'dia' }, linhas: [separador(dia(b.em), max)], de: total++ }); }
        ultimo = b.em;
      }
      const curta = (x) => (x.b.tipo === 'acao' || x.b.tipo === 'grupo') && x.linhas.length <= 2;
      const colado = anterior && curta(anterior) && curta({ b, linhas });
      if (anterior && !colado) total++;
      trechos.push(anterior = { b, linhas, de: total });
      total += linhas.length;
    }
    this.total = total;
    if (!blocos.length) return this.#boasVindas(L, altura);
    const fim = Math.max(0, total - altura);
    if (this.topo !== null && this.topo >= fim && !this.parada) this.topo = null;
    const topo = this.topo ?? fim;
    const saida = Array(altura).fill(null);
    for (const { b, linhas, de } of trechos) {
      if (de + linhas.length <= topo || de >= topo + altura) continue;
      linhas.forEach((l, k) => {
        const y = de + k - topo;
        if (y < 0 || y >= altura) return;
        saida[y] = l;
        const clique = (faz) => this.cliques.push({ y: y + this.y0, de: 0, ate: L - 1, faz });
        if (l.figura && !l.figura.celulas) { // Sixel: só o pedaço que está à vista
          const f = this.figuras.at(-1)?.f === l.figura && this.figuras.at(-1).b === b ? this.figuras.at(-1) : null;
          if (f) f.linhas++;
          else this.figuras.push({ f: l.figura, b, x: 5, y: y + this.y0, k: l.k, linhas: 1 });
        }
        let x = 1;
        for (const [t, , link] of l) {
          const de = x;
          x += largura(t);
          if (link) this.cliques.push({ y: y + this.y0, de, ate: Math.min(x, L - 1), faz: () => { if (!abre(link, { abreUrl: abreNavegador })) this.avisa(tr`Não achei ${limpa(link)}`); } });
        }
        if (l.app) clique(() => abreNavegador(path.resolve(l.app)));
        else if (l.arquivo) clique(() => this.abreEdicoes(l.arquivo));
        else if (l.titulo) clique(() => this.alterna(b, de));
      });
    }
    for (const v of this.figuras) {
      const { f, k, linhas } = v;
      v.chave = `${f.id}|${v.y}|${k}|${linhas}`;
      v.sixel = () => (f.pedaco?.chave === `${k}|${linhas}` ? f.pedaco : (f.pedaco = { chave: `${k}|${linhas}`, s: sixel(f, k * f.celula.h, Math.min(f.h, (k + linhas) * f.celula.h)) })).s;
    }
    const barra = this.#barra(altura, total, Math.min(topo, fim));
    return saida.map((l, i) => {
      if (l?.figura?.celulas) { // enquanto refaz para uma janela menor, a que não cabe fica em branco
        const sobra = L - 6 - l.figura.colunas;
        return (sobra < 0 ? ' '.repeat(L - 1) : `     ${l.figura.celulas[l.k]}\x1b[0m${' '.repeat(sobra)}`) + barra[i];
      }
      // A cor não aparece; só torna cada linha da figura única, para ela ser apagada quando rolar.
      if (l?.figura) return `\x1b[38;2;1;${l.figura.id};${l.k}m${' '.repeat(L - 1)}\x1b[0m${barra[i]}`;
      if (l) this.mapa[i + this.y0] = { texto: ' '.repeat(1 + (l.recuo ?? 0)) + l.map(([t]) => t).join(''), pre: 1 + (l.pre ?? 0), fim: l.ate === undefined ? L - 1 : 1 + l.ate, junta: l.junta };
      else this.mapa[i + this.y0] = { texto: '', pre: 0, fim: L - 1 };
      const linha = !l ? ' '.repeat(L - 1) : l.fundo ? ' '.repeat(1 + l.recuo) + pinta(l, L - 3 - l.recuo, l.fundo) + ' ' : ` ${pinta(l, L - 2)}`;
      return linha + barra[i];
    });
  }

  #barra(altura, total, topo) {
    if (total <= altura) return Array(altura).fill(' ');
    const tam = Math.max(1, Math.round((altura * altura) / total));
    const de = Math.round((topo / (total - altura)) * (altura - tam));
    return Array.from({ length: altura }, (_, i) => (i >= de && i < de + tam ? pinta([['┃', COR.fraco]]) : pinta([['│', COR.borda]])));
  }

  #boasVindas(L, altura) {
    const linhas = [
      [['◆ NewCodex', `${COR.forte};${COR.acento}`]], [],
      [[tr`Diga o que você quer fazer neste projeto.`, '']], [],
      ...[['/', tr`comandos`], ['F3', tr`abas: terminais, time, tarefas`], ['Ctrl+E', tr`edições de arquivos`], [tr`Clique`, tr`ver o conteúdo de uma ação`], [tr`Arraste`, tr`copiar o texto`], ['Ctrl+V', tr`colar texto ou imagem`],['F1', tr`todas as teclas`]].map(([t, d]) => [[t.padEnd(14), COR.acento], [d, COR.fraco]]),
    ];
    const cima = Math.max(0, Math.floor((altura - linhas.length) / 2));
    const lado = ' '.repeat(Math.max(1, Math.floor((L - 42) / 2)));
    return Array.from({ length: altura }, (_, i) => pinta([[lado, ''], ...(linhas[i - cima] ?? [])], L));
  }

  #painel(largo, altura, x) {
    const w = largo - 3;
    const linhas = [];
    if (this.equipe?.agentes.length) {
      const agentes = this.equipe.todos ?? this.equipe.agentes;
      linhas.push({ l: [[tr`Time`, COR.forte], [tr`  ${agentes.filter((a) => a.estado === 'pronto').length}/${agentes.length} prontos`, COR.borda]] });
      for (const a of agentes) {
        const [s, cor] = { trabalhando: [GIRO[Math.floor(Date.now() / 100) % GIRO.length], COR.acento], pronto: ['✓', COR.ok], falhou: ['✗', COR.erro], perguntou: ['?', COR.aviso], parado: ['■', COR.fraco] }[a.estado] ?? ['·', COR.fraco];
        const custo = a.gasto ? mil(a.gasto) : '';
        const faz = () => { const c = this.conversas.get(a.nome); if (c) this.abreAgente(c); };
        const nome = encurta(limpa(a.chefe ? `${a.chefe} › ${a.nome}` : a.nome), w - 4 - largura(custo));
        linhas.push({ l: [[`${s} `, cor], [nome, this.vendo?.agente === a ? COR.forte : ''], [' '.repeat(Math.max(1, w - 2 - largura(nome) - largura(custo))), ''], [custo, COR.borda]], faz });
        if (a.quem) linhas.push({ l: [['  ', ''], [encurta(a.quem, w - 2), COR.borda]], faz });
        const fazendo = a.estado === 'trabalhando' ? a.fazendo : { perguntou: tr`perguntou ao líder`, falhou: a.erro, 'na fila': tr`na fila` }[a.estado];
        if (fazendo) linhas.push({ l: [['  ', ''], [encurta(limpa(fazendo).replace(/\s+/g, ' '), w - 2), COR.fraco]], faz });
      }
      linhas.push({ l: [] });
    }
    if (this.edicoes.length) {
      linhas.push({ l: [[tr`Edições`, COR.forte], [tr`  Ctrl+E abre`, COR.borda]] });
      const cabem = Math.max(3, Math.floor(altura * (this.plano ? 0.5 : 0.9)) - 2);
      for (const e of this.edicoes.slice(0, cabem)) {
        const n = contagem(e);
        const [s, cor] = marca(e.tipo);
        const nome = encurtaCaminho(limpa(e.path), w - 3 - larguraLinha(n));
        linhas.push({ l: [[`${s} `, cor], [nome, ''], [' '.repeat(Math.max(1, w - 2 - largura(nome) - larguraLinha(n))), ''], ...n], faz: () => this.abreEdicoes(e.path) });
      }
      if (this.edicoes.length > cabem) linhas.push({ l: [[tr`… mais ${this.edicoes.length - cabem}`, COR.fraco]], faz: () => this.abreEdicoes() });
      linhas.push({ l: [] });
    }
    if (this.plano) {
      linhas.push({ l: [[tr`Tarefas`, COR.forte], [`  ${this.plano.filter((p) => p.status === 'completed').length}/${this.plano.length}`, COR.borda]] });
      for (const p of this.plano) {
        const [s, cor, estilo] = { completed: ['✓', COR.ok, COR.fraco], in_progress: ['▸', COR.acento, COR.forte] }[p.status] ?? ['·', COR.fraco, ''];
        quebra([[p.step, estilo]], w - 2).forEach((l, i) => linhas.push({ l: [[i ? '  ' : `${s} `, cor], ...l] }));
      }
    }
    return Array.from({ length: altura }, (_, i) => {
      if (linhas[i]?.faz) this.cliques.push({ y: i + this.y0, de: x, ate: x + largo, faz: linhas[i].faz });
      return `  ${pinta(linhas[i]?.l ?? [], w)} `;
    });
  }

  /** O que está acontecendo agora, em palavras: nunca só um "pensando" enquanto ele escreve um arquivo. */
  #agora() {
    const c = this.vendo ?? this;
    const b = c.blocos.findLast((x) => x.estado === 'rodando' && !x.solto);
    if (!b) return c.fase ?? '';
    if (b.nome === 'wait_agents') return tr`Esperando o time · ${this.equipe?.agentes.filter((a) => a.estado === 'trabalhando').length ?? 0} trabalhando`;
    const n = b.rascunho === undefined ? 0 : parcial(b.nome, b.rascunho).conteudo.split('\n').length;
    return `${titulo(b)}${n > 1 ? tr` · ${n} linhas` : ''}`;
  }

  #atividade(L) {
    const mais = this.topo === null || this.parada || this.naAba ? [] : [[tr`↓ há mais abaixo `, COR.acento]];
    const fala = cabe(L, this.tela.linhas) && this.bichinho.fala ? [[encurta(` ${this.bichinho.nome}: ${this.bichinho.fala} `, Math.floor(L / 2)), `38;5;${this.bichinho.cor}`]] : [];
    const direita = [...fala, ...mais];
    const w = L - larguraLinha(direita);
    if (mais.length) this.cliques.push({ y: this.y0 + this.altura + (this.ondeFaixa?.n ?? 0), de: L - larguraLinha(mais), ate: L, faz: () => { this.topo = null; } });
    let esquerda = [];
    if (this.colando.size) esquerda = [[tr` Lendo a imagem…`, COR.fraco]];
    else if (this.recado?.ate > Date.now()) esquerda = [[` ${this.recado.texto}`, COR.ok]];
    else if (this.controle) {
      const passou = tempo(Math.floor((Date.now() - this.inicio) / 1000) * 1000).replace(/[.,]0/, '');
      const comEsc = (dados) => tr` ${dados} · Esc ${this.vendo ? tr`volta` : this.naAba ? tr`volta para a conversa` : tr`interrompe`}`;
      const { turnoAtual } = this.sessao;
      const gasto = turnoAtual?.conta?.fechada ? '' : this.gastoDo(turnoAtual); // fechada: a tela está ocupada com outra coisa, como o /compact
      const completo = gasto && comEsc(`${passou} · ${gasto}`);
      // Sem lugar para a faixa, o corredor vem para cá, no lugar do girador.
      const giro = this.jogo.estado && !this.jogo.estado.fim && !this.ondeFaixa && w >= 60 ? [[' ', ''], ...mini(Date.now(), this.jogo.estado, this.jeito), [' ', '']] : [[` ${GIRO[Math.floor(Date.now() / 100) % GIRO.length]} `, this.especial ? corDoModo(this.jeito) : COR.acento]];
      const largo = larguraLinha(giro);
      const resto = completo && w - 2 - largo - largura(completo) >= 16 ? completo : comEsc(passou); // apertado, o gasto sai antes do que o agente está fazendo
      esquerda = [...giro, [encurta(this.#agora(), Math.max(8, w - 2 - largo - largura(resto))), ''], [resto, COR.fraco]];
    }
    return pinta(esquerda, w) + pinta(direita);
  }

  /** Recados que o agente ainda não leu. */
  #desenhaFila(L) {
    const dica = tr`  ↑ para corrigir `;
    return this.fila.slice(-3).map((r, i, t) => {
      const ultima = i === t.length - 1;
      const texto = encurta(pedidoDe(r).replace(/\s+/g, ' '), L - 14 - largura(dica));
      return pinta([[tr`  na fila  `, COR.aviso], [texto, COR.fraco], [ultima ? dica : '', COR.borda]], L);
    });
  }

  #desenhaMenu(L, cabem) {
    const sug = this.sugestoes();
    const m = this.menu ?? (sug.length ? { itens: sug, i: Math.min(this.iSug ?? 0, sug.length - 1), cor: COR.acento } : null);
    if (!m) return [];
    const topo = m.topo?.(L).slice(0, Math.max(1, cabem - 2)) ?? [];
    const n = Math.max(1, Math.min(m.itens.length, 10, cabem - (m.interruptor ? 1 : 0) - topo.length));
    const de = Math.max(0, Math.min(m.i - Math.floor(n / 2), m.itens.length - n));
    const nomeDe = (x) => `${m.marcados && x.valor ? `[${m.marcados.has(x.valor) ? 'x' : ' '}] ` : ''}${x.rotulo}`;
    const rotulo = Math.min(48, Math.max(0, ...m.itens.map((x) => largura(nomeDe(x)))));
    const linhas = m.titulo ? [pinta([[` ${m.titulo}`, `${COR.forte};${m.cor}`], [m.filtro ? `: ${m.filtro}` : '', ''], [m.itens.length ? '' : tr`  nada com esse nome`, COR.aviso], [m.itens.length > n ? `  ${m.i + 1}/${m.itens.length}` : '', COR.borda]], L)] : [];
    linhas.push(...topo.map((l) => pinta(l, L)));
    if (m.interruptor) linhas.push(this.#linhaDaChave(m.interruptor, m.itens[m.i]?.valor, L));
    m.itens.slice(de, de + n).forEach((x, k) => {
      const atual = de + k === m.i;
      const nome = encurta(nomeDe(x), rotulo);
      const numero = m.desde ? `${de + k + 1}. ` : '';
      linhas.push(pinta([[atual ? ' ▸ ' : '   ', atual ? '' : m.cor], [`${numero}${nome}${' '.repeat(rotulo - largura(nome) + 2)}`, atual ? COR.forte : ''], [x.detalhe ?? '', atual ? '' : COR.fraco]], L, atual ? COR.selecao : ''));
    });
    if (m.previa) linhas.push(...m.previa(cabem - topo.length - n).map((l) => pinta(l, L)));
    if (m.rodape) linhas.push(pinta([[` ${m.rodape}`, COR.fraco]], L));
    return linhas;
  }

  #caixa(L, altura) {
    const cor = this.menu?.responde ? this.menu.cor : this.planejando ? COR.ok : this.bypass ? COR.erro : this.auto ? COR.aviso : this.controle ? COR.borda : this.especial ? corDoModo(this.jeito) : COR.acento;
    let editor = this.editor;
    if (this.menu?.oculto) { // nem o tamanho de cada letra aparece
      editor = new Editor();
      editor.define('•'.repeat([...this.editor.antes].length));
      editor.depois = '•'.repeat([...this.editor.depois].length);
    }
    const d = editor.desenho(L - 6, altura);
    const dica = this.menu?.responde || this.menu?.dica ? this.menu.dica ?? tr`Escolha acima, ou escreva sua resposta` : this.vendo ? tr`Escreva para ${this.vendo.agente.nome}` : this.controle ? tr`Escreva um recado; o agente lê no próximo passo` : tr`Peça uma mudança, @arquivo, !comando ou / para comandos`;
    const prazo = this.objetivo?.ms ? tr` até ${new Date(this.inicio + this.objetivo.ms).toLocaleTimeString(local(), { hour: '2-digit', minute: '2-digit' })}` : '';
    const modos = [this.objetivo && tr`objetivo${prazo}`, this.planejando && tr`plano`, this.bypass ? tr`SEM PERMISSÕES` : this.auto && tr`automático`, this.sessao.tela && tr`vendo uma janela`].filter(Boolean).map((t) => ` ${t} `).join('·');
    const placa = this.especial && largura(modos) + PLAQUINHA.length <= L - 6 ? plaquinha(Date.now() - (this.brilhoEm ?? -Infinity), this.jeito) : [];
    const cabeNaBorda = L - 6 - larguraLinha(placa);
    const rotulo = this.agendaNaTela.rotulo().reduce((s, t) => { const x = `${s}${s && '·'} ${t} `; return largura(x) <= cabeNaBorda ? x : s; }, encurta(modos, cabeNaBorda)); // o que não couber está na aba Tarefas
    const p = this.proposta;
    const total = this.propostas.length;
    let tab = p ? tr` Tab aceita${!this.editor.texto && total > 1 ? tr` · ↓ outra ${this.iProp + 1}/${total}` : ''} ` : '';
    if (largura(rotulo) + largura(tab) > cabeNaBorda) tab = '';
    const linhas = [pinta([['╭─', cor], ...placa, [rotulo, `${COR.forte};${cor}`], ['─'.repeat(cabeNaBorda + 2 - largura(rotulo) - largura(tab)), cor], [tab, COR.fraco], ['─╮', cor]], L)];
    const sel = editor.selecao;
    d.linhas.forEach((l, i) => {
      // Etiqueta que vale fica colorida; a que você escreveu à mão, sem nada por trás, não.
      let spans = this.editor.texto ? l.split(new RegExp(`(${ETIQUETA.source})`)).map((t) => [t, this.colados.has(t) || (this.colando.size && ETIQUETA.test(t)) ? COR.acento : '']) : [[encurta(dica, L - 6), COR.borda]];
      const cabe = L - 6 - (this.editor.texto ? largura(l) : 0);
      if (p && d.linhas.length === 1 && cabe > 1) spans = [[this.editor.texto, ''], [encurta(p.slice(this.editor.texto.length), cabe), `3;${COR.fraco}`]];
      if (sel) spans = destaca(spans, sel[0] - d.inicios[i], sel[1] - d.inicios[i]);
      linhas.push(pinta([['│ ', cor], [i ? '  ' : '› ', cor]]) + pinta(spans, L - 6) + pinta([[' │', cor]]));
    });
    linhas.push(pinta([[`╰${'─'.repeat(L - 2)}╯`, cor]], L));
    return { linhas, d, x: 4 + d.x, y: 1 + d.y };
  }

  #rodape(L) {
    if (this.vendo?.agente.quem) return pinta([[' ', ''], [this.vendo.agente.quem, ''], [' · ', COR.borda], [tr`modelo de ${this.vendo.agente.nome}`, COR.fraco]], L);
    const duplo = this.planejando && this.planejar;
    const { modelo } = duplo || this; // quem responde agora
    const esforco = duplo ? this.planoAgora.esforco : this.esforcoAgora;
    const auto = !duplo && (this.escolher.modelo || this.escolher.esforco) ? [[' (auto)', COR.fraco]] : [];
    const rapido = this.rapido && modelo.rapido ? [[tr` rápido`, COR.aviso]] : [];
    const partes = [[[`${modelo.slug} ${esforco ?? modelo.padrao ?? ''}`.trim(), ''], ...auto, ...rapido], [[porUso(modelo.slug) ? `${daAnthropic(modelo.slug) ? 'Anthropic' : 'OpenRouter'} ${openrouter.dolar(this.sessao.gasto?.dolares ?? 0)}` : daAssinatura(modelo.slug) ? tr`assinatura do Claude` : doOpenCode(modelo.slug) ? tr`conta do OpenCode` : tr`plano ChatGPT`, COR.fraco], ...(contaEmUso().nome ? [[tr` conta ${contaEmUso().nome}`, COR.acento]] : [])]];
    const limite = Math.min(this.limite ?? Infinity, this.modelo.contexto ?? Infinity);
    const { contexto = 0, gasto } = this.sessao;
    if (contexto && Number.isFinite(limite)) {
      const f = Math.min(1, contexto / limite);
      const cheios = Math.round(f * 8);
      partes.push([[tr`contexto `, COR.fraco], ['━'.repeat(cheios), f > 0.7 ? COR.aviso : COR.acento], ['━'.repeat(8 - cheios), COR.borda], [tr` ${mil(contexto)} de ${mil(limite)}`, COR.fraco]]);
      if (gasto?.cache) partes.push([[tr`cache ${Math.round((gasto.cache / gasto.entrada) * 100)}%`, COR.fraco]]);
    }
    if (tocador.atual) partes.push([[`${tocador.estado === 'pausado' ? '⏸' : '♪'} ${encurta(limpa(tocador.atual.titulo), 30)}`, COR.fraco]]);
    partes.push([[this.tudoAberto ? tr`Ctrl+O recolhe tudo` : tr`Ctrl+O abre tudo`, COR.borda]], [[tr`uso: ${daAssinatura(modelo.slug) ? 'claude.ai/settings/usage' : daAnthropic(modelo.slug) ? 'platform.claude.com/usage' : openrouter.deLa(modelo.slug) ? 'openrouter.ai/activity' : doOpenCode(modelo.slug) ? '/usage' : USO.slice(8)}`, COR.borda]]);
    const linha = [[' ', '']];
    for (const p of partes) { // o que não couber inteiro fica de fora
      const sep = linha.length > 1 ? [[' · ', COR.borda]] : [];
      if (larguraLinha([...linha, ...sep, ...p]) > L) break;
      linha.push(...sep, ...p);
    }
    return pinta(linha, L);
  }

  #desenhaVisor(L, A) {
    const v = this.visor;
    const esq = L >= 80 ? Math.min(40, Math.floor(L * 0.3)) : 0;
    const w = L - esq;
    const { revisao } = this.sessao;
    // Por que ler este trecho, quando há guia: uma ou duas linhas embaixo, sem empurrar o diff.
    const dito = this.guia?.passos.find((p) => p.chave === v.trechos?.[v.k]?.chave);
    const nota = dito && A >= 12 ? quebra([[tr` Guia ${this.guia.passos.indexOf(dito) + 1}/${this.guia.passos.length}  `, COR.acento], [dito.porque, ''], ...(dito.risco ? [[tr`  Risco: ${dito.risco}`, COR.aviso]] : [])], L - 1).slice(0, 2) : [];
    const altura = this.altura = A - 3 - nota.length;
    const e = this.edicoes.find((x) => x.path === v.path) ?? { path: v.path, mais: 0, menos: 0 };
    const n = contagem(e);
    const vistos = (v.trechos ?? []).filter((t) => revisao?.vistos.has(t.chave)).length;
    const quantos = v.trechos?.length ? [[tr`  trecho ${v.k + 1} de ${v.trechos.length}`, COR.fraco], [vistos ? tr` · ${vistos} vistos` : '', COR.ok]] : [];
    const cab = pinta([[tr` Edições `, `${COR.forte};${COR.acento}`], [encurtaCaminho(limpa(e.path), Math.max(5, L - 14 - larguraLinha(n) - larguraLinha(quantos))), COR.forte], ['  ', ''], ...n, ...quantos], L);

    const casas = String((v.linhas ?? []).reduce((m, l) => Math.max(m, l.novo ?? l.velho ?? 0), 1)).length;
    const calha = casas * 2 + 3; // números de linha, antes e depois
    if (v.quebradas?.origem !== v.linhas || v.quebradas.w !== w || v.quebradas.tema !== COR.palavra) { // linha comprida continua embaixo, em vez de sumir na borda
      const cores = realcaDiff(v.linhas ?? [], linguaDe(e.path));
      let trecho = -1;
      v.quebradas = Object.assign((v.linhas ?? []).flatMap((l, k) => (l.tipo === '@' ? [{ ...l, trecho: ++trecho }] : fatiaLinha(cores[k] ?? [[l.texto, '']], Math.max(4, w - calha - 4)).map((spans, i) => {
        const texto = spans.map(([t]) => t).join('');
        return i ? { tipo: l.tipo, texto, spans, resto: true } : { ...l, texto, spans };
      }))), { origem: v.linhas, w, tema: COR.palavra });
    }
    const linhas = v.quebradas;
    if (v.rola && v.linhas) { v.topo = Math.max(0, linhas.findIndex((l) => l.trecho === v.k)); v.rola = false; }
    v.topo = Math.max(0, Math.min(v.topo, linhas.length - altura));
    v.k = this.#trechoNaTela(v, altura);
    const barra = this.#barra(altura, linhas.length, v.topo);
    const num = (x) => String(x ?? '').padStart(casas);
    const direita = Array.from({ length: altura }, (_, i) => {
      const l = linhas[v.topo + i];
      let s;
      if (!l) s = pinta(i === 0 && !linhas.length ? [[v.linhas ? tr` Só mudou a existência do arquivo.` : tr` Carregando…`, COR.fraco]] : [], w - 1);
      else if (l.tipo === '@') s = this.#cabecaDoTrecho(l, { y: i + 1, x: esq, w: w - 1, calha });
      else if (l.tipo === 'i') s = pinta([[` ${l.texto}`, COR.fraco]], w - 1);
      else {
        const fundo = l.tipo === '+' ? COR.mais : l.tipo === '-' ? COR.menos : '';
        const sinal = l.resto ? ' ' : l.tipo === '-' ? '−' : l.tipo;
        s = pinta([[` ${num(l.velho)} ${num(l.novo)} `, COR.borda]]) + pinta([[`${sinal} `, ''], ...l.spans], w - 1 - calha, fundo);
        this.mapa[i + 1] = { texto: ' '.repeat(esq + calha + 2) + l.texto, pre: esq + calha + 2, fim: L - 1, junta: l.resto ? '' : undefined };
      }
      return s + barra[i];
    });

    const atual = this.edicoes.findIndex((x) => x.path === v.path);
    const de = Math.max(0, Math.min(atual - Math.floor(altura / 2), this.edicoes.length - altura));
    const lista = Array.from({ length: esq ? altura : 0 }, (_, i) => {
      const x = this.edicoes[de + i];
      if (!x) return `${' '.repeat(esq - 1)}${pinta([['│', COR.borda]])}`;
      const c = contagem(x);
      const [s, cor] = marca(x.tipo);
      const nome = encurtaCaminho(limpa(x.path), esq - 6 - larguraLinha(c));
      this.cliques.push({ y: i + 1, de: 0, ate: esq - 1, faz: () => this.abreEdicoes(x.path) });
      const spans = [[` ${s} `, cor], [nome, ''], [' '.repeat(Math.max(1, esq - 5 - largura(nome) - larguraLinha(c))), ''], ...c];
      return pinta(spans, esq - 1, de + i === atual ? COR.selecao : '') + pinta([['│', COR.borda]]);
    });

    const pos = linhas.length > altura ? `${Math.round((v.topo / (linhas.length - altura)) * 100)}%` : '';
    const recado = this.recado?.ate > Date.now() && this.recado.texto;
    let cursor = null;
    let pe;
    if (v.comenta) {
      const rotulo = tr` Comentar o trecho (Enter envia, Esc desiste): `;
      const { antes, texto } = v.comenta.editor;
      const cabe = Math.max(4, L - largura(rotulo) - 1);
      let de = 0;
      while (largura(antes.slice(de)) >= cabe) de++;
      pe = pinta([[rotulo, COR.acento], [texto.slice(de), '']], L);
      cursor = { x: Math.min(L - 1, largura(rotulo) + largura(antes.slice(de))), y: A - 1 };
    } else if (v.confirma) {
      const sim = tr` Enter recusa `;
      const nao = tr` Esc desiste `;
      const texto = encurta(` ${v.confirma.texto} `, Math.max(4, L - largura(sim) - largura(nao) - 1));
      const x = largura(texto);
      this.cliques.push({ y: A - 1, de: x, ate: x + largura(sim), faz: () => this.evento({ tecla: 'enter' }) }, { y: A - 1, de: x + largura(sim) + 1, ate: x + largura(sim) + 1 + largura(nao), faz: () => this.evento({ tecla: 'esc' }) });
      pe = pinta([[texto, `${COR.forte};${COR.erro}`], [sim, COR.selecao], [' ', ''], [nao, COR.selecao]], L);
    } else if (recado) pe = pinta([[` ${recado}`, COR.ok]], L);
    else pe = pinta([[revisao ? tr` N P trecho · Espaço visto · X recusa · U desfaz · C comenta · Shift+X arquivo · Shift+A não vistos · ← → arquivo · Esc volta ` : tr` ← → troca de arquivo · ↑ ↓ PgUp PgDn ou roda rola · arraste copia · Esc volta `, COR.fraco], [pos, COR.acento]], L);
    const quadro = [cab, ...direita.map((l, i) => (lista[i] ?? '') + l), pinta([['─'.repeat(L), COR.borda]], L), ...nota.map((l) => pinta(l, L)), pe];
    this.#mostra(quadro.slice(0, A), cursor);
  }

  /** O trecho de agora é o último escolhido, enquanto alguma linha dele estiver à vista; quem rolou para longe passa a estar no do topo. */
  #trechoNaTela(v, altura) {
    const cabecas = v.quebradas.flatMap((l, i) => (l.trecho === undefined ? [] : [i]));
    if (!cabecas.length || (cabecas[v.k] < v.topo + altura && (cabecas[v.k + 1] ?? Infinity) > v.topo)) return v.k;
    return Math.max(0, cabecas.findLastIndex((i) => i <= v.topo));
  }

  /** A linha que abre um trecho: qual é o de agora, se já foi visto, e os botões. */
  #cabecaDoTrecho(l, { y, x, w, calha }) {
    const v = this.visor;
    const t = v.trechos?.[l.trecho];
    if (!t || !this.sessao.revisao) return pinta([[` ${'┄'.repeat(calha)} ${l.texto}`, COR.acento]], w);
    const visto = this.sessao.revisao.vistos.has(t.chave);
    const largo = w >= 76;
    const botoes = [
      [largo ? visto ? tr` ✓ visto ` : tr` marcar visto ` : ' ✓ ', visto ? COR.ok : COR.fraco, () => this.marcaVisto(l.trecho)],
      [largo ? tr` recusar ` : ' ✗ ', COR.erro, () => this.recusa([t])],
      ...(largo ? [[tr` comentar `, COR.acento, () => this.comenta(l.trecho)]] : []),
    ];
    const total = botoes.reduce((s, [r]) => s + largura(r), 0);
    if (total > w - 6) return pinta([[` ${l.texto}`, COR.acento]], w);
    this.cliques.push({ y, de: x, ate: x + w - total, faz: () => { v.k = l.trecho; } });
    let de = x + w - total;
    for (const [rotulo, , faz] of botoes) { this.cliques.push({ y, de, ate: de + largura(rotulo), faz }); de += largura(rotulo); }
    const atual = l.trecho === v.k;
    return pinta([[atual ? '▸' : ' ', COR.acento], [`${'┄'.repeat(calha)} ${l.texto}`, visto ? COR.fraco : COR.acento]], w - total, atual ? COR.selecao : '') + pinta(botoes.map(([r, cor]) => [r, cor]), total);
  }
}
