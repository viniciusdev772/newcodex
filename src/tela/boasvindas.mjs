// A primeira tela: boas-vindas no idioma da pessoa, o idioma, a conta e pronto. Só aparece sem conta conectada, ou com `newcodex setup`.
// As animações são leves: um relógio só, que para quando nada se mexe, e a Tela reescreve apenas as linhas que mudaram.
import path from 'node:path';
import { copiaTexto } from '../ferramentas/colar.mjs';
import { limpa } from '../ferramentas/ferramentas.mjs';
import { IDIOMAS, idioma, tr, usaIdioma } from '../idioma.mjs';
import { PASTA, abreNavegador, arquivoDe, conta, contaEmUso, leJson, login } from '../provedores/auth.mjs';
import * as anthropic from '../provedores/anthropic.mjs';
import * as claudecode from '../provedores/claudecode.mjs';
import * as opencode from '../provedores/opencode.mjs';
import { daAssinatura, doOpenCode } from '../provedores/qual.mjs';
import * as openrouter from '../provedores/openrouter.mjs';
import { GIRO } from './blocos.mjs';
import { Decodificador } from './entrada.mjs';
import { Tela } from './tela.mjs';
import { COR, ehClaro, pinta, quebra, tema } from './texto.mjs';

const LOGO = ['█▄ █ █▀▀ █ █ █ █▀▀ █▀█ █▀▄ █▀▀ ▀▄▀', '█ ▀█ ██▄ ▀▄▀▄▀ █▄▄ █▄█ █▄▀ ██▄ █ █'];
const W = LOGO[0].length;
const ONDA = 900; // ms que a luz leva para atravessar o logo
const PAUSA = 4500; // entre uma passada de luz e outra
const LETRA = 22; // ms por letra da saudação
const CORES = { escuro: [[122, 162, 247], [187, 154, 247], [255, 255, 255]], claro: [[36, 84, 200], [130, 60, 190], [20, 20, 30]] };

// A chave da Anthropic que está no ambiente não conta: pode ser de outro programa, e gastaria sem a pessoa escolher.
const conectado = () => (conta().refresh_token ? conta().email ?? 'ChatGPT' : leJson(arquivoDe(contaEmUso().id, 'anthropic')).key ? 'Anthropic' : openrouter.chave() ? 'OpenRouter' : daAssinatura(leJson(path.join(PASTA, 'config.json')).modelo) && claudecode.instalado() ? 'Claude' : doOpenCode(leJson(path.join(PASTA, 'config.json')).modelo) && opencode.instalado() ? 'OpenCode' : null);
export const precisaDeBoasVindas = () => !conectado();

/** Duas linhas do logo, com a luz na coluna `luz`. `aberto` é até onde ele já apareceu. */
export function logo(luz, aberto = Infinity, claro = false) {
  const [a, b, brilho] = CORES[claro ? 'claro' : 'escuro'];
  return LOGO.map((linha) => [...linha].map((c, x) => {
    if (c === ' ' || x > aberto + 2) return [' ', ''];
    const perto = Math.max(0, 1 - Math.abs(x - luz) / 5);
    const cor = a.map((v, i) => { const base = v + (b[i] - v) * (x / W); return Math.round(base + (brilho[i] - base) * perto); });
    return [x > aberto ? '░' : c, `38;2;${cor.join(';')}`];
  }));
}

export class BoasVindas {
  etapa = 'idioma';
  i = Object.keys(IDIOMAS).indexOf(idioma());
  erro = '';
  recado = '';
  url = '';
  codigo = '';
  cliques = new Map(); // linha da tela -> opção

  constructor({ salva, prepara, tela = new Tela(), agora = Date.now, env = process.env, entraChatGPT = login, entraOpenRouter = openrouter.entra, entraAnthropic = anthropic.conecta, entraClaude = claudecode.confere, quem = conectado, abre = abreNavegador, copia = copiaTexto }) {
    Object.assign(this, { salva, prepara, tela, agora, entraChatGPT, entraOpenRouter, entraAnthropic, entraClaude, quem, abre, copia });
    this.parada = Boolean(env.NO_MOTION) || env.TERM === 'dumb'; // sem animação: tudo aparece pronto
    this.ssh = Boolean(env.SSH_CONNECTION || env.SSH_TTY); // o navegador está em outra máquina
    this.inicio = this.saudou = this.agora();
    this.fim = Promise.withResolvers();
  }

  // ---------- o que está na tela ----------

  opcoes() {
    if (this.etapa === 'idioma') return Object.entries(IDIOMAS).map(([id, nome]) => ({ nome, id }));
    if (this.etapa === 'conta') return [
      { nome: 'ChatGPT', dica: tr`usa a assinatura que você já tem`, faz: () => this.entra('chatgpt') },
      { nome: 'OpenRouter', dica: tr`modelos de várias empresas, pagos por uso`, faz: () => this.entra('openrouter') },
      { nome: 'Claude', dica: tr`usa a assinatura que você já tem, pelo Claude Code instalado`, faz: () => this.entra('claude') },
      { nome: 'Anthropic', dica: tr`Claude, com uma chave de API, pago por uso`, faz: () => this.entra('anthropic') },
    ];
    return [];
  }

  corpo() {
    const giro = [`${GIRO[Math.floor(this.agora() / 100) % GIRO.length]} `, COR.acento];
    const url = () => [[], [[this.url, COR.fraco]], ...(this.ssh && this.porta ? [[], [[tr`Você está por SSH. No seu computador, rode o comando abaixo com o nome do servidor no fim e, depois, abra o endereço acima no navegador:`, COR.aviso]], [[`ssh -L ${this.porta}:127.0.0.1:${this.porta}`, COR.forte]]] : [])];
    const texto = {
      idioma: () => [[[tr`Em que idioma você quer usar o NewCodex?`, '']]],
      conta: () => [[[tr`Como você quer se conectar?`, '']]],
      entrando: () => [[giro, [this.url ? tr`Esperando você autorizar no navegador…` : tr`Conectando…`, '']], ...(this.url ? url() : [])],
      chave: () => [[[tr`Crie uma chave de API neste endereço e cole aqui. Ela fica só neste computador:`, '']], ...url(), [], [['› ', COR.acento], ['•'.repeat(Math.min(40, this.codigo.length)), COR.forte], ['▏', COR.acento]]],
      codigo: () => [[[tr`Abra o endereço em qualquer navegador, autorize e cole aqui o código:`, '']], ...url(), [], [['› ', COR.acento], [this.codigo, COR.forte], ['▏', COR.acento]]],
      pronto: () => [[['✓ ', COR.ok], [tr`Tudo certo. Conectado: ${this.quem() ?? ''}`, COR.forte]], [],
        ...[['/', tr`abre a lista de comandos`], [tr`@arquivo`, tr`cita um arquivo do projeto`], ['!', tr`roda um comando seu`], ['Shift+Tab', tr`troca o quanto ele pergunta antes de agir`]].map(([t, d]) => [[t.padEnd(12), COR.acento], [d, COR.fraco]]),
        ...(this.preparando ? [[], [giro, [tr`Preparando os modelos…`, '']]] : [])],
    }[this.etapa]();
    return [...texto, ...(this.erro ? [[], [[this.erro, COR.erro]]] : [])];
  }

  rodape() {
    return {
      idioma: tr`↑ ↓ escolhe · Enter confirma · Ctrl+C sai`, conta: tr`↑ ↓ escolhe · Enter confirma · Esc volta · Ctrl+C sai`,
      entrando: this.url ? tr`A abre de novo · C copia o endereço · Esc cancela` : tr`Esc cancela`, codigo: tr`Enter confirma · Tab copia o endereço · Esc cancela`, chave: tr`Enter confirma · Tab abre o endereço · Esc cancela`,
      pronto: tr`Enter começa`,
    }[this.etapa];
  }

  /** O quadro inteiro, como linhas de trechos. Em janela baixa somem, nesta ordem, os respiros, os passos e o logo. */
  quadro(L, A) {
    const w = Math.min(68, L - 4);
    const t = this.agora() - this.inicio;
    const saudacao = tr`Boas-vindas ao NewCodex`;
    const letras = this.parada ? Infinity : Math.floor((this.agora() - this.saudou) / LETRA);
    const volta = t % (ONDA + PAUSA);
    const luz = this.parada ? -99 : (volta / ONDA) * (W + 10) - 5;
    const grande = [...logo(luz, this.parada || t > ONDA ? Infinity : luz, this.claro), []];
    const passos = [['idioma', tr`Idioma`], ['conta', tr`Conta`], ['pronto', tr`Pronto`]];
    const atual = { idioma: 0, conta: 1, entrando: 1, codigo: 1, chave: 1, pronto: 2 }[this.etapa];
    const trilha = passos.flatMap(([, nome], i) => [...(i ? [[' ── ', COR.borda]] : []), [`${i < atual ? '✓' : i === atual ? '●' : '○'} ${nome}`, i < atual ? COR.ok : i === atual ? COR.acento : COR.borda]]);
    const opcoes = this.opcoes();
    const lista = opcoes.map(({ nome, dica }, i) => {
      const spans = [[i === this.i ? ' ▸ ' : '   ', COR.acento], [nome.padEnd(14), i === this.i ? COR.forte : ''], [dica ?? '', COR.fraco]];
      return Object.assign(spans, { opcao: i });
    });
    const miolo = [...this.corpo().flatMap((l) => (l.length ? quebra(l, w) : [l])), ...(lista.length ? [[], ...lista] : [])];
    const pe = [[], [[this.recado || this.rodape(), this.recado ? COR.ok : COR.fraco]]];
    const ola = [[[saudacao.slice(0, letras), COR.forte]], [[tr`O agente de código que mora no seu terminal`, COR.fraco]], []];
    const jeitos = [[...grande, ...ola, trilha, [], ...miolo, ...pe], [...ola, trilha, [], ...miolo, ...pe], [...ola, ...miolo, ...pe], [...miolo, ...pe]];
    const linhas = (w < W ? jeitos.slice(1) : jeitos).find((x) => x.length <= A) ?? [...miolo, ...pe].slice(-A);
    return { linhas, w, cima: Math.max(0, Math.floor((A - linhas.length) / 2)), lado: Math.max(0, Math.floor((L - w) / 2)) };
  }

  desenha() {
    const [L, A] = [Math.max(24, this.tela.colunas), Math.max(6, this.tela.linhas)];
    const { linhas, cima, lado } = this.quadro(L, A);
    this.cliques.clear();
    this.tela.desenha(Array.from({ length: A }, (_, y) => {
      const l = linhas[y - cima];
      if (l?.opcao !== undefined) this.cliques.set(y, l.opcao);
      return pinta([[' '.repeat(lado), ''], ...(l ?? [])], L);
    }), null);
    this.agenda();
  }

  /** Quanto falta para algo se mexer, ou null com a tela parada. */
  espera() {
    if (['entrando'].includes(this.etapa) || this.preparando) return 100;
    if (this.parada) return null;
    const volta = (this.agora() - this.inicio) % (ONDA + PAUSA);
    if (volta < ONDA + 200 || this.agora() - this.saudou < 1000) return 40;
    return ONDA + PAUSA - volta;
  }

  agenda() {
    clearTimeout(this.relogio);
    const ms = this.acabou ? null : this.espera();
    if (ms !== null) this.relogio = setTimeout(() => this.desenha(), ms).unref(); // quem segura o programa aberto é o teclado
  }

  // ---------- passos ----------

  vai(etapa) { Object.assign(this, { etapa, i: 0, url: '', porta: undefined, codigo: '' }); }

  escolheIdioma(i) {
    this.i = i;
    if (usaIdioma(Object.keys(IDIOMAS)[i])) this.saudou = this.agora(); // a tela troca na hora, para a pessoa ver antes de confirmar
  }

  confirma() {
    this.erro = '';
    if (this.etapa === 'idioma') {
      try { this.salva({ idioma: idioma() }); } catch (e) { this.erro = limpa(e.message); return; }
      if (this.quem()) this.termina(); else this.vai('conta');
    } else if (this.etapa === 'conta') this.opcoes()[this.i].faz();
    else if (this.etapa === 'codigo' || this.etapa === 'chave') { if (this.codigo.trim()) this.recebeCodigo.resolve(this.codigo.trim()); } else if (this.etapa === 'pronto') this.comeca();
  }

  async entra(servico) {
    const qual = this.i;
    this.vai('entrando');
    this.controle = new AbortController();
    const sinal = this.controle.signal;
    const avisa = (_, url) => { this.url = url; this.porta = servico === 'chatgpt' ? new URL(new URL(url).searchParams.get('redirect_uri')).port : undefined; this.desenha(); };
    const pedeChave = () => { const espera = pedeCodigo(anthropic.CHAVES); this.etapa = 'chave'; this.desenha(); return espera; };
    const abre = this.ssh ? () => {} : this.abre;
    const pedeCodigo = (url) => {
      this.vai('codigo');
      this.url = url;
      this.recebeCodigo = Promise.withResolvers();
      sinal.addEventListener('abort', () => this.recebeCodigo.reject(sinal.reason), { once: true });
      this.desenha();
      return this.recebeCodigo.promise;
    };
    try {
      if (servico === 'chatgpt') await this.entraChatGPT({ avisa, abre, sinal });
      else if (servico === 'claude') { await this.entraClaude(); this.salva({ modelo: claudecode.TODOS[0].slug }); }
      else if (servico === 'anthropic') { const key = await pedeChave(); this.vai('entrando'); this.desenha(); await this.entraAnthropic(key, { sinal }); }
      else await this.entraOpenRouter({ avisa, abre, sinal, ...(this.ssh && { pedeCodigo }) });
      if (!sinal.aborted) this.termina();
    } catch (e) {
      this.vai('conta');
      this.i = qual;
      if (!sinal.aborted) this.erro = limpa(e.message);
    }
    if (!this.acabou) this.desenha();
  }

  /** Conectou: a lista de modelos já vem vindo enquanto a pessoa lê. */
  termina() {
    this.vai('pronto');
    this.carrega();
  }

  carrega() {
    this.pronto = Promise.resolve().then(this.prepara).then(() => true, (e) => { this.falha = limpa(e.message); return false; });
  }

  async comeca() {
    if (this.preparando) return;
    this.preparando = true;
    this.desenha();
    const deu = await this.pronto;
    this.preparando = false;
    if (deu) return this.sai(true);
    this.erro = this.falha;
    this.carrega(); // o próximo Enter tenta de novo
    if (!this.acabou) this.desenha();
  }

  sai(seguiu) {
    if (this.acabou) return;
    this.acabou = true;
    clearTimeout(this.relogio);
    this.controle?.abort();
    this.fim.resolve(seguiu);
  }

  // ---------- teclado e mouse ----------

  avisa(texto) { this.recado = texto; setTimeout(() => { this.recado = ''; if (!this.acabou) this.desenha(); }, 2000).unref(); }

  evento(e) {
    if (e.fundo) { this.claro = ehClaro(e.fundo); tema(this.claro); return; }
    const t = e.tecla;
    const n = this.opcoes().length;
    if (t === 'ctrl+c') return this.sai(false);
    if (e.mouse === 'aperta' && this.cliques.has(e.y)) {
      if (this.etapa === 'idioma') this.escolheIdioma(this.cliques.get(e.y)); else this.i = this.cliques.get(e.y);
      return this.confirma();
    }
    if (n && ['cima', 'baixo', 'tab', 'shift+tab'].includes(t)) {
      const i = (this.i + (t === 'cima' || t === 'shift+tab' ? n - 1 : 1)) % n;
      if (this.etapa === 'idioma') this.escolheIdioma(i); else this.i = i;
      return;
    }
    if (t === 'esc') {
      if (['entrando', 'codigo', 'chave'].includes(this.etapa)) this.controle.abort();
      else if (this.etapa === 'conta') { this.vai('idioma'); this.erro = ''; this.i = Object.keys(IDIOMAS).indexOf(idioma()); }
      return;
    }
    if (t === 'enter') return this.confirma();
    const copia = () => Promise.resolve(this.copia(this.url)).then(() => this.avisa(tr`Endereço copiado`), () => this.avisa(tr`Não consegui copiar.`)).then(() => this.desenha());
    if (this.etapa === 'codigo' || this.etapa === 'chave') {
      if (t === 'tab') return void (this.etapa === 'chave' && !this.ssh ? this.abre(this.url) : copia());
      if (t === 'volta') this.codigo = this.codigo.slice(0, -1);
      else this.codigo = (this.codigo + (e.texto ?? e.cola ?? '').replace(/\s+/g, '')).slice(0, 500);
      return;
    }
    if (this.etapa === 'entrando' && this.url) {
      if (/^a$/i.test(e.texto ?? '')) this.abre(this.url);
      if (/^c$/i.test(e.texto ?? '')) return void copia();
    }
  }
}

/** Mostra as boas-vindas e espera. true: pode abrir a conversa; false: a pessoa saiu. */
export async function recebe(opcoes, entrada = process.stdin) {
  const b = new BoasVindas(opcoes);
  const decodificador = new Decodificador();
  const le = (d) => { for (const e of decodificador.le(d)) if (!b.acabou) b.evento(e); if (!b.acabou) b.desenha(); };
  const refaz = () => { b.tela.limpa(); b.desenha(); };
  const devolve = () => { b.tela.sai(); if (entrada.isTTY) entrada.setRawMode(false); };
  const desiste = () => b.sai(false);
  process.on('exit', devolve); // erro inesperado: o terminal volta como estava
  process.stdout.on('resize', refaz);
  b.tela.entra();
  entrada.setRawMode?.(true);
  entrada.setEncoding('utf8').on('data', le).on('end', desiste);
  b.desenha();
  try { return await b.fim.promise; } finally {
    entrada.off('data', le).off('end', desiste);
    process.stdout.off('resize', refaz);
    process.off('exit', devolve);
    devolve();
  }
}
