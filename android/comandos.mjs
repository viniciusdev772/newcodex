// Os comandos da CLI que o app roda com o mesmo código, no Node do Linux do celular: /check, /mutate, /prune, /merge, /map, /api, /dedupe e /trim.
// As funções de src/tela recebem a tela por parâmetro; a daqui fala com o Kotlin (Comandos.kt) pela oficina: o que ela mostra vira bloco da conversa,
// o que ela pergunta vira uma escolha, e o que ela mandaria ao agente volta como pedido.
import { execFile } from 'node:child_process';
import path from 'node:path';
import { promisify } from 'node:util';
import { mede } from '../src/agente/comentarios.mjs';
import { automatica, conhecidas, fatos, linhas, passou } from '../src/agente/regressao.mjs';
import { SO_TEXTO } from '../src/agente/harness.mjs';
import { ignoradas } from '../src/ferramentas/ferramentas.mjs';
import { Fotos } from '../src/ferramentas/fotos.mjs';
import { usaIdioma } from '../src/idioma.mjs';
import { PASTA } from '../src/provedores/auth.mjs';
import { enxugaComentarios, menuConferencias, testaTestes } from '../src/tela/conferencias-tela.mjs';
import { ensaiaMerge, podaPedido } from '../src/tela/copias-tela.mjs';
import { api, dedupe, mostraMapa } from '../src/tela/estrutura-tela.mjs';

const roda = promisify(execFile);
const COLUNAS = 60; // de um desenho, num celular

/** O Alpine do app vem sem Git: entra no primeiro uso. */
async function comGit(fase) {
  try { await roda('git', ['--version']); } catch (e) {
    if (e.code !== 'ENOENT' || process.platform !== 'linux') throw e;
    fase();
    await roda('apk', ['add', '--no-cache', 'git'], { timeout: 300_000 });
  }
}

/** As fotos de agora e de antes do último pedido. `mudados`: caminho -> o conteúdo de antes em base64, ou null se não existia. */
async function monta(mudados, pedido) {
  const fotos = new Fotos(path.join(PASTA, 'fotos', `app-${process.pid}-${Date.now()}`), ignoradas());
  const depois = await fotos.tira();
  const itens = Object.entries(mudados).map(([p, antes]) => [p.replaceAll('\\', '/'), antes === null ? null : { modo: '100644', conteudo: Buffer.from(antes, 'base64') }]);
  const antes = itens.length ? await fotos.monta(depois, itens) : depois;
  return { id: 'app', fotos, turnos: itens.length ? [{ antes, depois, pedido }] : [], pastas: [], base: antes, agora: depois, edicoes: async () => {}, comentarios: () => mede(fotos, antes, depois).catch(() => null) };
}

/** A tela, para as funções de src/tela. `diz` conta ao app; `pergunta({ titulo, itens, varios })` devolve os índices escolhidos. */
class Tela {
  controle = null;
  espera = [];
  pedido = undefined;
  constructor({ sessao, sinal, diz, pergunta, semPerguntas }) { Object.assign(this, { sessao, sinal, diz, pergunta, permissao: { bypass: () => semPerguntas } }); }

  ui = { aviso: (x) => this.poe('aviso', x), andamento: (_, x) => { this.fase = x; }, ferramenta() {}, resultado() {}, mensagem() {}, texto() {}, raciocinio() {} };
  set fase(x) { this.diz({ andamento: String(x) }); }
  poe(tom, texto, extra) {
    const t = tom === 'desenho' ? extra.desenha(COLUNAS).map((l) => l.map(([x]) => x).join('')).join('\n') : texto;
    this.diz({ mostra: { tom: tom === 'desenho' ? 'desenho' : tom, texto: t } });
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
  envia(texto) { this.pedido = texto; }

  escolhe = async (titulo, itens, _, fn) => {
    const [i] = await this.pergunta({ titulo, itens: itens.map(({ rotulo, detalhe }) => ({ rotulo, detalhe: detalhe || undefined })) });
    if (itens[i]) await fn(itens[i].valor);
  };
  /** O menu de marcar vários, do /check. */
  set menu(m) {
    if (!m?.marcados) return;
    this.espera.push(this.pergunta({ titulo: m.titulo, itens: m.itens.map(({ rotulo, detalhe }) => ({ rotulo, detalhe })), varios: true }).then((l) => { for (const i of l) m.marcados.add(m.itens[i].valor); return m.escolhe(); }));
  }
  get menu() { return null; }
}

/** O fim de um pedido com /check auto ligado: roda o que já passava, e só o que o pedido quebrou vai ao agente. */
async function confereSozinho(t) {
  const { antes, depois } = t.sessao.turnos[0] ?? {};
  const mudouCodigo = async () => Boolean(antes) && (await t.sessao.fotos.mudancas(antes, depois)).some((m) => !SO_TEXTO.test(m.path));
  const r = await automatica({ fotos: t.sessao.fotos, antes, feito: null, mudouCodigo, sinal: t.sinal, ui: t.ui });
  for (const { tom, texto } of linhas(r)) t.poe(tom === 'ok' ? 'info' : tom, texto);
  t.pedido = fatos(r) ?? undefined;
}

const livre = () => true;
const COMANDOS = {
  auto: confereSozinho,
  check: (t, arg) => menuConferencias(t, arg, t.escolhe, livre), mutate: (t, arg) => testaTestes(t, arg, t.escolhe), prune: (t, arg) => podaPedido(t, arg, t.escolhe),
  merge: (t, arg) => ensaiaMerge(t, arg, t.escolhe), map: (t, arg) => mostraMapa(t, arg.trim().toLowerCase()), api: (t) => api(t), dedupe: (t, arg) => dedupe(t, arg), trim: (t, arg) => enxugaComentarios(t, arg),
};

/** Roda um comando. Devolve { pedido, auto }: o que mandar ao agente, se houver, e se a conferência roda sozinha neste projeto. */
export async function comando({ nome, arg = '', mudados = {}, ultimo = '', passaram = [], lingua = 'pt', semPerguntas = false }, { sinal, diz, pergunta }) {
  if (!Object.hasOwn(COMANDOS, nome)) throw new Error(`unknown command: ${nome}`);
  usaIdioma(lingua);
  for (const c of passaram) passou(c);
  await comGit(() => diz({ andamento: 'git' })); // quem diz na língua da pessoa é o app
  const sessao = await monta(mudados, ultimo);
  const t = new Tela({ sessao, sinal, diz, pergunta, semPerguntas });
  try {
    await COMANDOS[nome](t, arg);
    for (const e of t.espera) await e;
    return { pedido: t.pedido, auto: conhecidas().auto };
  } finally { sessao.fotos.apaga(); }
}
