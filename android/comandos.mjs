// Os comandos da CLI que o app roda com o mesmo código, no Node do Linux do celular: /check, /mutate, /prune, /merge, /map, /api, /dedupe, /trim,
// /why, /choices e /verify. As funções de src/tela recebem a tela por parâmetro; a daqui fala com o Kotlin (Motor.naOficina) pela oficina: o que ela
// mostra vira bloco da conversa, o que ela pergunta vira uma escolha, a leitura de outro modelo é feita por ele, e o que ela mandaria ao agente volta como pedido.
import { execFile } from 'node:child_process';
import { createHash } from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import { promisify } from 'node:util';
import { anota, medeMudancas, registro as numeraAta } from '../src/agente/ata.mjs';
import { mede } from '../src/agente/comentarios.mjs';
import { textoDe } from '../src/agente/compacta.mjs';
import * as escolhas from '../src/agente/escolhas.mjs';
import { SO_TEXTO, regrasDoProjeto } from '../src/agente/harness.mjs';
import { automatica, conhecidas, fatos, linhas, passou } from '../src/agente/regressao.mjs';
import { afrouxou, confere, ehCodigo, ehTeste, laudo } from '../src/agente/prova.mjs';
import * as relatos from '../src/agente/relato.mjs';
import { noFim as testesVelhos } from '../src/agente/testes-velhos.mjs';
import { doFim } from '../src/estrutura/fim.mjs';
import { FERRAMENTAS, ignoradas } from '../src/ferramentas/ferramentas.mjs';
import { Fotos } from '../src/ferramentas/fotos.mjs';
import { VariasFotos } from '../src/ferramentas/varias-fotos.mjs';
import { ehDeHook } from '../src/hooks/nomes.mjs';
import { IDIOMAS, idioma, tr, usaIdioma } from '../src/idioma.mjs';
import { PASTA, gravaJson, leJson } from '../src/provedores/auth.mjs';
import { enxugaComentarios, menuConferencias, testaTestes } from '../src/tela/conferencias-tela.mjs';
import { ensaiaMerge, podaPedido } from '../src/tela/copias-tela.mjs';
import { api, dedupe, mostraMapa } from '../src/tela/estrutura-tela.mjs';
import { menuEscolhas, menuRelato, porque } from '../src/tela/leituras-tela.mjs';
import { menuLsp } from '../src/tela/lsp-tela.mjs';
import { Escondidos } from '../src/ferramentas/escondido.mjs';

const roda = promisify(execFile);
const COLUNAS = 60; // de um desenho, num celular
const AJUSTES = path.join(PASTA, 'app.json'); // { escolhas, relato }: as leituras do fim de todo pedido
const SESSOES = path.join(PASTA, 'sessoes'); // onde o /why procura as outras conversas

/** O Alpine do app vem sem Git: entra no primeiro uso. */
async function comGit(fase) {
  try { await roda('git', ['--version']); } catch (e) {
    if (e.code !== 'ENOENT' || process.platform !== 'linux') throw e;
    fase();
    await roda('apk', ['add', '--no-cache', 'git'], { timeout: 300_000 });
  }
}

/** O que o pedido fez, na ordem, tirado dos itens dele: na CLI quem anota é o laço (ata.mjs). `inteira`: nada dele foi compactado. */
function ataDe(itens, inteira) {
  const ata = [];
  if (!inteira) ata.perdeu = true;
  const abertas = new Map();
  for (const i of itens) {
    if (i.type === 'function_call' || i.type === 'custom_tool_call') abertas.set(i.call_id, i);
    const c = i.type?.endsWith('_call_output') && abertas.get(i.call_id);
    if (!c) continue;
    const saida = textoDe(i.output);
    let args = {};
    try { args = Object(JSON.parse(c.arguments || '{}')); } catch { /* entrada livre, como a do apply_patch */ }
    const naoRodou = saida.startsWith('The user denied') || saida.startsWith('Interrupted');
    anota(ata, c, { a: { args, caminhos: [args.path, args.from, args.to].filter((p) => typeof p === 'string'), f: FERRAMENTAS[c.name] }, saida, falhou: saida.startsWith('Error:'), avisos: naoRodou ? undefined : [] });
  }
  return ata;
}

/** A conversa do app como as funções da CLI a esperam: um pedido só, o último. */
class Sessao {
  pastas = [];
  constructor(campos) { Object.assign(this, campos); }

  static async monta({ conversa = 'app', mudados, ultimo, itens, antesDele, inteira, ficha }, le) {
    const fotos = new VariasFotos(new Fotos(path.join(PASTA, 'fotos', `app-${process.pid}-${Date.now()}`), ignoradas()));
    const depois = await fotos.tira();
    // `mudados`: caminho -> o conteúdo de antes em base64, ou null se não existia.
    const lista = Object.entries(mudados).map(([p, antes]) => [p.replaceAll('\\', '/'), antes === null ? null : { modo: '100644', conteudo: Buffer.from(antes, 'base64') }]);
    const antes = lista.length ? await fotos.monta(depois, new Map(lista)) : depois;
    const resposta = textoDe(itens.findLast((i) => i.type === 'message' && i.role === 'assistant')?.content);
    const turnos = lista.length || resposta ? [{ antes, depois, pedido: ultimo, resposta, ata: ataDe(itens, inteira), historico: antesDele, tamanho: antesDele.length, registro: { vezes: 0 } }] : [];
    const arquivo = path.join(PASTA, 'app', `${path.basename(conversa)}.json`);
    const qual = createHash('sha256').update(JSON.stringify([ultimo, resposta])).digest('hex');
    return new Sessao({ id: conversa, fotos, turnos, base: antes, agora: depois, historico: [...antesDele, ...itens], registro: { vezes: 0 }, itens, ficha, le, arquivo, qual, guardado: { escolhas: escolhas.novas(), ...leJson(arquivo) } });
  }

  revisao = { daqui: (p) => path.relative(fs.realpathSync.native(process.cwd()), path.join(fs.realpathSync.native(this.fotos.git.cwd), p)).replaceAll('\\', '/') };
  async edicoes() {}
  async comentarios() { const [t] = this.turnos; return t ? mede(this.fotos, t.antes, t.depois).catch(() => null) : null; }
  salva(campos) { Object.assign(this.guardado, campos); gravaJson(this.arquivo, this.guardado); }
  async mudou() {
    const [t] = this.turnos;
    try { return await medeMudancas(this.fotos, t.antes, t.depois, { nome: this.revisao.daqui, absoluto: (p) => path.resolve(this.fotos.git.cwd, p) }); } catch { return null; }
  }

  get faltaVerEscolhas() { const [t] = this.turnos; return Boolean(t?.resposta && this.guardado.olhou !== this.qual && this.guardado.deEscolha !== t.pedido); }
  get escolhasAbertas() { return escolhas.deAgora(this.guardado.escolhas.abertas); }
  async procuraEscolhas({ sinal }, mudou) {
    const [turno] = this.turnos;
    if (!turno?.resposta) return null;
    mudou ??= await this.mudou();
    const { trocadas } = this.guardado.escolhas;
    const { texto, tokens } = await this.le(escolhas.ESCOLHER(IDIOMAS[idioma()]), escolhas.material({ ficha: this.ficha, mudou, resposta: turno.resposta, regras: regrasDoProjeto(), trocadas }));
    sinal.throwIfAborted();
    const achadas = escolhas.leEscolhas(texto, { mudou, resposta: turno.resposta, trocadas, respondeu: turno.ata.flatMap((x) => x.respostas ?? []) });
    this.salva({ olhou: this.qual, escolhas: escolhas.soma(this.guardado.escolhas, achadas) });
    return { achadas, tokens };
  }
  /** A pessoa trocou uma: o pedido que isso vira não é olhado de novo, porque ela ainda pode querer as outras da lista. */
  trocou({ qual, para }, pedido) { this.salva({ deEscolha: pedido, escolhas: escolhas.troca(this.guardado.escolhas, qual, para) }); }

  get relato() { return this.guardado.relatoDe === this.qual ? this.guardado.relato : null; }
  async confereRelato({ sinal }, mudou) {
    const [turno] = this.turnos;
    if (!turno?.resposta || !turno.ata.length) return null;
    mudou ??= await this.mudou();
    // As fotos do app só têm o que as ferramentas de arquivo mudaram: com um comando no meio, "nenhum arquivo mudou" não foi medido.
    const registro = numeraAta({ ata: turno.ata, mudou: mudou?.length || !turno.ata.some((x) => x.comando) ? mudou : null });
    const pedidos = this.itens.filter((i) => i.type === 'message' && i.role === 'user' && !ehDeHook(i)).map((i) => textoDe(i.content));
    const { texto, tokens } = await this.le(relatos.RELATAR, relatos.material({ pedidos: pedidos.length ? pedidos : [turno.pedido], registro, mudou, resposta: turno.resposta }));
    sinal.throwIfAborted();
    const r = relatos.leRelato(texto, { resposta: turno.resposta, registro });
    const relato = { ...r, itens: [...relatos.citacoes(turno.resposta), ...r.itens], inteira: registro.inteira, tokens };
    this.salva({ relatoDe: this.qual, relato });
    return relato;
  }
}

/** A tela, para as funções de src/tela. `diz` conta ao app; `pergunta({ titulo, itens, varios, livre })` devolve { escolhidos, texto }. */
class Tela {
  controle = null;
  espera = [];
  pedido = undefined;
  abre = undefined;
  paraLer = {};
  extras = {};
  editor = { define() {} };
  constructor({ sessao, sinal, diz, pergunta, semPerguntas }) { Object.assign(this, { sessao, sinal, diz, pergunta, permissao: { bypass: () => semPerguntas } }); }

  ui = { aviso: (x) => this.poe('aviso', x), andamento: (_, x) => { this.fase = x; }, ferramenta() {}, resultado() {}, mensagem() {}, texto() {}, raciocinio() {} };
  set fase(x) { this.diz({ andamento: String(x) }); }
  poe(tom, texto, extra) {
    const t = tom === 'desenho' ? extra.desenha(COLUNAS).map((l) => l.map(([x]) => x).join('')).join('\n') : texto;
    this.diz({ mostra: { tom, texto: t } });
    return {};
  }
  novaAcao(texto) { this.fase = texto; return {}; }
  fecha() {}
  pede() {}
  avisa(x) { this.poe('info', x); }
  atualizaEdicoes() {}
  /** O /prune mostra os pedaços no /diff; no app, o botão Revisar já aparece depois de qualquer mudança. */
  async abreEdicoes() {}
  async trabalha(fn) { await fn(this.sinal); }
  salva(campos) { gravaJson(AJUSTES, { ...leJson(AJUSTES), ...campos }); }
  envia(texto, { escolha } = {}) { if (escolha) this.sessao.trocou(escolha, texto); this.pedido = texto; }

  escolhe = async (titulo, itens, _, fn) => {
    const { escolhidos: [i] } = await this.pergunta({ titulo, itens: itens.map(({ rotulo, detalhe }) => ({ rotulo, detalhe: detalhe || undefined })) });
    if (itens[i]) await fn(itens[i].valor);
  };
  /** Os menus próprios: o de marcar vários (/check) e o que também aceita uma resposta escrita (/choices). */
  set menu(m) {
    if (!m) return;
    const itens = m.itens.map(({ rotulo, detalhe }) => ({ rotulo, detalhe: detalhe || undefined }));
    this.espera.push(this.pergunta({ titulo: m.titulo, itens, varios: Boolean(m.marcados), livre: Boolean(m.responde) }).then(({ escolhidos, texto }) => {
      if (m.marcados) { for (const i of escolhidos) m.marcados.add(m.itens[i].valor); return m.escolhe(); }
      if (m.itens[escolhidos[0]]) return m.escolhe(m.itens[escolhidos[0]]);
      return texto && m.responde ? m.responde(texto) : m.desistiu?.();
    }));
  }
  get menu() { return null; }
}

/** /check auto, antes de o agente encerrar: roda o que já passava, e só o que o pedido quebrou vai a ele. */
async function confereSozinho(t) {
  const { sessao, sinal } = t;
  const [turno] = sessao.turnos;
  if (!turno) return;
  const mudouCodigo = async () => (await sessao.fotos.mudancas(turno.antes, turno.depois)).some((m) => !SO_TEXTO.test(m.path));
  const r = await automatica({ fotos: sessao.fotos, antes: turno.antes, feito: null, mudouCodigo, sinal, ui: t.ui });
  for (const { tom, texto } of linhas(r)) t.poe(tom === 'ok' ? 'info' : tom, texto);
  t.pedido = fatos(r) ?? undefined;
}

/** A última conferência da ata, como o Vigia da CLI a guarda: { comando, codigo, velha }. `velha`: o código mudou depois dela. */
function ultimaDe(ata) {
  let ultima = null;
  for (const x of ata) {
    if (x.comando && x.codigo !== undefined && confere(x.alvo)) ultima = { comando: x.alvo, codigo: x.codigo, velha: false };
    else if (ultima && x.estado === 'ok' && FERRAMENTAS[x.nome]?.edita) ultima.velha = true;
  }
  return ultima;
}

/** O que dá para provar do pedido que acabou, medido: a última conferência, os testes que ficaram mais fracos, os de antes no código novo, a função repetida e o que mudou para quem usa. */
async function prova({ sessao: { fotos, turnos: [turno] }, sinal, ui, poe }) {
  if (!turno || turno.antes === turno.depois) return;
  const { antes, depois } = turno;
  const mudou = await fotos.mudancas(antes, depois);
  const testes = mudou.some((m) => m.tipo !== 'A' && ehTeste(m.path)) ? mudou.filter((m) => ehTeste(m.path)).slice(0, 200) : [];
  const achados = afrouxou(await Promise.all(testes.map(async ({ path: p }) => ({ path: p, diff: await fotos.diff(antes, depois, p) }))));
  const velhos = await testesVelhos({ fotos, antes, agora: depois, mudancas: mudou, sinal, ui }).catch(() => []);
  sinal.throwIfAborted();
  for (const { tom, texto } of [...laudo({ codigo: mudou.filter((m) => ehCodigo(m.path)), ultima: ultimaDe(turno.ata), achados }), ...velhos, ...await doFim(fotos, antes, depois, mudou)]) poe(tom === 'ok' ? 'info' : tom, texto);
}

/** O fim do pedido: a prova e as leituras que a pessoa ligou, /verify on e /choices on. */
async function lePedido(t) {
  const { sessao, sinal } = t;
  const [turno] = sessao.turnos;
  await prova({ sessao, sinal, ui: t.ui, poe: (tom, texto) => t.poe(tom, texto) });
  const quer = leJson(AJUSTES);
  if (!turno?.resposta || !(quer.escolhas || quer.relato)) return;
  const mudou = await sessao.mudou();
  const le = async (falhou, faz) => { try { for (const l of await faz()) t.poe(l.tom, l.texto); } catch (e) { sinal.throwIfAborted(); t.poe('aviso', falhou(e.message)); } };
  t.fase = tr`Relendo o que foi feito`;
  await Promise.all([
    quer.relato && (mudou === null || mudou.length || turno.ata.some((x) => !x.olhou)) && le((m) => tr`não consegui comparar o relato com o registro: ${m}`, async () => relatos.linha(await sessao.confereRelato({ sinal }, mudou) ?? { itens: [] })),
    quer.escolhas && sessao.faltaVerEscolhas && mudou?.length && le((m) => tr`não consegui procurar o que foi decidido sem perguntar: ${m}`, async () => escolhas.linha((await sessao.procuraEscolhas({ sinal }, mudou)).achadas)),
  ]);
}

/** O /why lê as conversas do disco, no formato da CLI: as do app vão para lá só enquanto ele procura. `conversas`: [{ id, quando, texto }]. */
async function comConversas(conversas, fn) {
  const deles = new Map();
  fs.mkdirSync(SESSOES, { recursive: true, mode: 0o700 });
  try {
    for (const { id, quando, texto } of conversas) {
      const nosso = `${new Date(quando).toISOString().slice(0, 19).replaceAll(':', '-')}-${path.basename(id)}`;
      const arq = path.join(SESSOES, `${nosso}.jsonl`);
      const [primeira, ...resto] = texto.split('\n');
      let registro;
      try { ({ registro } = JSON.parse(primeira)); } catch { /* vazia, ou a linha está cortada */ }
      deles.set(nosso, { id, arq });
      fs.writeFileSync(arq, [JSON.stringify({ cwd: process.cwd(), ...(registro && { registro: { ...registro, vezes: 0 } }) }), ...(registro ? resto : [primeira, ...resto])].join('\n'), { mode: 0o600 });
      fs.utimesSync(arq, quando / 1000, quando / 1000);
    }
    return await fn((nosso) => deles.get(nosso)?.id);
  } finally { for (const { arq } of deles.values()) fs.rmSync(arq, { force: true }); }
}

/** /hidden: o que o agente leu nesta conversa e não aparece na tela. Na CLI quem guarda é o laço, na hora; aqui sai dos itens da conversa. */
function mostraEscondido(t) {
  const e = new Escondidos();
  const abertas = new Map();
  for (const i of t.sessao.historico) {
    if (i.type === 'function_call') abertas.set(i.call_id, i);
    const c = i.type === 'function_call_output' && abertas.get(i.call_id);
    if (!c) continue;
    let a = {};
    try { a = Object(JSON.parse(c.arguments || '{}')); } catch { /* argumentos quebrados */ }
    e.olha(textoDe(i.output), { onde: [c.name, a.path ?? a.command ?? a.url].filter(Boolean).join(' '), caminho: c.name === 'read_file' ? String(a.path ?? '') : undefined, desde: Math.max(Number(a.offset) || 1, 1) });
  }
  return t.poe('info', e.mostra() || tr`Nada escondido no que o agente leu nesta conversa desde que você a abriu: nem caracteres invisíveis, nem comentários HTML.`);
}

const livre = () => true;
const COMANDOS = {
  auto: confereSozinho, leituras: lePedido,
  check: (t, arg) => menuConferencias(t, arg, t.escolhe, livre), mutate: (t, arg) => testaTestes(t, arg, t.escolhe), prune: (t, arg) => podaPedido(t, arg, t.escolhe),
  merge: (t, arg) => ensaiaMerge(t, arg, t.escolhe), map: (t, arg) => mostraMapa(t, arg.trim().toLowerCase()), api: (t) => api(t), dedupe: (t, arg) => dedupe(t, arg), trim: (t, arg) => enxugaComentarios(t, arg),
  why: (t, arg, { conversas = [] }) => comConversas(conversas, (daqui) => porque(t, arg, t.escolhe, (id) => { t.abre = daqui(id); })),
  lsp: (t, arg) => menuLsp(t, arg, t.escolhe), hidden: (t) => mostraEscondido(t),
  choices: (t, arg) => menuEscolhas(t, arg, livre), verify: (t, arg) => menuRelato(t, arg, t.escolhe, livre),
};

/**
 * Roda um comando. `itens` são os do último pedido, e `antesDele` os que vieram antes (só o /why precisa deles). Devolve o que mandar
 * ao agente (`pedido`), a conversa a abrir (`abre`), e o que fica ligado para o fim dos pedidos: `auto` neste projeto, `leituras` em todos.
 */
export async function comando(pedido, { sinal, diz, pergunta, le, lsp }) {
  const { nome, arg = '', mudados = {}, ultimo = '', itens = [], antesDele = [], inteira = true, ficha = '', passaram = [], conversa, lingua = 'pt', semPerguntas = false } = pedido;
  if (!Object.hasOwn(COMANDOS, nome)) throw new Error(`unknown command: ${nome}`);
  usaIdioma(lingua);
  for (const c of passaram) passou(c);
  await comGit(() => diz({ andamento: 'git' })); // quem diz na língua da pessoa é o app
  const sessao = await Sessao.monta({ conversa, mudados, ultimo, itens, antesDele, inteira, ficha }, le);
  sessao.lsp = lsp;
  const t = new Tela({ sessao, sinal, diz, pergunta, semPerguntas });
  try {
    await COMANDOS[nome](t, arg, pedido);
    for (const e of t.espera) await e;
    const ligadas = leJson(AJUSTES);
    return { pedido: t.pedido, abre: t.abre, auto: Boolean(conhecidas().auto), leituras: Boolean(ligadas.escolhas || ligadas.relato) };
  } finally { sessao.fotos.apaga(); }
}
