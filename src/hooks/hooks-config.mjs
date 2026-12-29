// Onde estão os hooks (os da pessoa, os do projeto e os que ela já tem no Claude Code e no Codex), quais podem rodar e o que ela lê para decidir.
import { createHash } from 'node:crypto';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { arquivosDosScripts } from '../ferramentas/copias.mjs';
import { limpa } from '../ferramentas/ferramentas.mjs';
import { tr } from '../idioma.mjs';
import { escapa, estavel, pastasDoProjeto } from '../mcp/mcp-config.mjs';
import { gravaJson, leJson } from '../provedores/auth.mjs';
import { casa as casaFiltro } from './nomes.mjs';

const APROVADOS = 'hooks-aprovados.json';
export const EVENTOS = ['SessionStart', 'UserPromptSubmit', 'PreToolUse', 'PostToolUse', 'PreCompact', 'Notification', 'SubagentStop', 'Stop', 'SessionEnd'];
/** Segundos. Os que costumam rodar testes têm mais; o de saída não pode prender quem está fechando. */
const prazoDe = (evento, origem) => (evento === 'SessionEnd' ? 5 : deFora(origem) || evento.endsWith('Stop') ? 600 : 60); // 600 é o de lá: um hook que já funciona não pode ser cortado aqui
const ehObjeto = (v) => v !== null && typeof v === 'object' && !Array.isArray(v);

/** Só os campos conhecidos passam: nada que a pessoa não veja no resumo muda o que o hook faz. */
function valida(evento, matcher, c, origem) {
  const problema = (texto) => { throw new Error(texto); };
  if (!EVENTOS.includes(evento)) problema(tr`o NewCodex não tem o evento ${limpa(evento)}`);
  if (!ehObjeto(c)) problema(tr`não é um objeto`);
  if (c.type !== 'command') problema(tr`só hooks do tipo "command" rodam aqui`);
  if (c.if !== undefined) problema(tr`o campo "if" não é entendido aqui; filtre dentro do comando`);
  if (matcher !== undefined && typeof matcher !== 'string') problema(tr`campo "${'matcher'}" inválido`);
  try { casaFiltro(matcher, ['']); } catch { problema(tr`campo "${'matcher'}" inválido`); }
  const campo = (k, serve) => { if (c[k] !== undefined && !serve(c[k])) problema(tr`campo "${k}" inválido`); return c[k]; };
  const texto = (v) => typeof v === 'string' && v.trim() !== '' && !v.includes('\0');
  if (!texto(c.command)) problema(tr`campo "${'command'}" inválido`);
  const falha = campo('onFailure', (v) => ['allow', 'continue', 'block'].includes(v));
  const h = {
    command: process.platform === 'win32' ? campo('commandWindows', texto) ?? c.command : c.command,
    args: campo('args', (v) => Array.isArray(v) && v.every((x) => typeof x === 'string' && !x.includes('\0'))),
    shell: campo('shell', (v) => ['bash', 'powershell', 'cmd'].includes(v)),
    timeout: campo('timeout', (v) => typeof v === 'number' && v > 0 && v <= 86_400) ?? prazoDe(evento, origem),
    solto: (campo('async', (v) => typeof v === 'boolean') || c.asyncRewake === true) && evento !== 'SessionEnd',
    // Um guarda que quebrou não guarda nada: o nosso padrão é segurar a ação. Lá é deixar passar, e quem escreveu contava com isso.
    falha: falha === undefined ? (evento === 'PreToolUse' && !deFora(origem) ? 'block' : 'allow') : falha === 'block' ? 'block' : 'allow',
    statusMessage: campo('statusMessage', (v) => typeof v === 'string'),
  };
  if (h.solto) h.falha = 'allow';
  return h;
}
const deFora = (origem) => origem === 'claude' || origem === 'codex';

/** De onde podem vir, na ordem em que valem. `dono` diz de quem é a palavra: da pessoa, do projeto, ou de outro agente que ela usa. */
function fontes(pasta, casa) {
  const projeto = pastasDoProjeto(pasta);
  return [
    { arquivo: path.join(casa, '.newcodex', 'hooks.json'), dono: 'pessoa', dir: projeto[0] },
    ...projeto.map((dir) => ({ arquivo: path.join(dir, '.newcodex', 'hooks.json'), dono: 'projeto', dir })),
    { arquivo: path.join(casa, '.claude', 'settings.json'), dono: 'importado', origem: 'claude', dir: projeto[0] },
    ...projeto.flatMap((dir) => ['settings.json', 'settings.local.json'].map((n) => ({ arquivo: path.join(dir, '.claude', n), dono: 'importado', origem: 'claude', dir }))),
    { arquivo: path.join(casa, '.codex', 'hooks.json'), dono: 'importado', origem: 'codex', dir: projeto[0] },
    ...projeto.map((dir) => ({ arquivo: path.join(dir, '.codex', 'hooks.json'), dono: 'importado', origem: 'codex', dir })),
  ];
}

/**
 * Lê tudo e diz o estado de cada hook: 'ligado', 'desligado', 'pendente' (do projeto, ou mudou depois de aprovado), 'oferta' (de outro
 * agente, ainda não escolhido) ou 'invalido'. Só os ligados rodam, e a aprovação é do texto exato, naquele arquivo.
 */
export function configHooks({ pasta = process.cwd(), casa = os.homedir() } = {}) {
  const lista = [];
  const avisos = [];
  const vistos = new Set();
  let decididos = {};
  let semRegistro = false;
  try { decididos = leJson(path.join(casa, '.newcodex', APROVADOS)); } catch (e) { avisos.push(e.message); semRegistro = true; }
  for (const { arquivo, dono, origem, dir } of fontes(pasta, casa)) {
    let real, lido;
    try {
      real = fs.realpathSync.native(arquivo);
      if (vistos.has(real)) continue; // com o projeto na pasta pessoal, os dois são o mesmo arquivo
      vistos.add(real);
      lido = JSON.parse(fs.readFileSync(real, 'utf8').replace(/^\uFEFF/, ''));
      if (origem && lido?.hooks === undefined) continue;
      if (!ehObjeto(lido?.hooks)) throw new Error(tr`falta o objeto "hooks"`);
    } catch (e) {
      // A mensagem do JSON.parse cita trechos do arquivo, que pode ter segredo.
      if (e.code !== 'ENOENT' && e.code !== 'ENOTDIR' && !origem) avisos.push(tr`Hooks de ${limpa(arquivo)} ignorados: ${e instanceof SyntaxError ? tr`JSON inválido` : limpa(e.message)}. Nenhum deles vai rodar.`);
      continue;
    }
    if (lido.disableAllHooks === true) continue;
    const daqui = [];
    for (const [evento, grupos] of Object.entries(lido.hooks)) {
      for (const g of Array.isArray(grupos) ? grupos : [grupos]) {
        for (const c of Array.isArray(g?.hooks) ? g.hooks : [null]) {
          const h = { evento, matcher: g?.matcher, origem, dono, arquivo, real, dir, command: String(c?.command ?? c?.type ?? '?') };
          try {
            Object.assign(h, valida(evento, g?.matcher, c, origem));
            h.chave = createHash('sha256').update(JSON.stringify([real, evento, g?.matcher ?? null, estavel(c)])).digest('hex');
          } catch (e) {
            Object.assign(h, { estado: 'invalido', problema: e.message });
            if (!origem) avisos.push(tr`Hook ${limpa(evento)} de ${limpa(arquivo)} ignorado: ${e.message}`);
          }
          daqui.push(h);
        }
      }
    }
    const vivas = new Set(daqui.map((h) => h.chave));
    const mudou = Object.entries(decididos).some(([k, v]) => v?.arquivo === real && v.sim === true && !vivas.has(k));
    for (const h of daqui) {
      if (h.estado) continue;
      const sim = Object.hasOwn(decididos, h.chave) ? decididos[h.chave]?.sim : undefined;
      // Sem conseguir ler o que ela decidiu, o que ela desligou poderia voltar: só o que é dela segue.
      h.estado = sim === true || (sim === undefined && dono === 'pessoa') ? 'ligado' : sim === false ? 'desligado' : dono === 'projeto' || mudou ? 'pendente' : 'oferta';
      if (semRegistro && dono !== 'pessoa') h.estado = 'pendente';
      h.mudou = h.estado === 'pendente' && mudou;
    }
    lista.push(...daqui);
  }
  return { lista, avisos };
}

/** Guarda o sim ou o não da pessoa para estes textos exatos. O que ela tinha aprovado num arquivo e não existe mais nele sai do registro. */
export function decideHooks(hooks, sim, { lista = hooks, casa = os.homedir() } = {}) {
  const arquivo = path.join(casa, '.newcodex', APROVADOS);
  const decididos = leJson(arquivo);
  const vivas = new Set(lista.map((h) => h.chave));
  const arquivos = new Set(hooks.map((h) => h.real));
  for (const [k, v] of Object.entries(decididos)) if (arquivos.has(v?.arquivo) && !vivas.has(k)) delete decididos[k];
  for (const h of hooks) decididos[h.chave] = { sim: sim === true, arquivo: h.real };
  gravaJson(arquivo, decididos);
}

const DE_CHAMADA = ['PreToolUse', 'PostToolUse'];
/**
 * Os hooks de ferramenta ligados no projeto de verdade, para rodarem numa cópia dele: a pasta passa a ser a da cópia, e a aprovação já está dada.
 * O caminho do arquivo que os define fica relativo: o que eles dizem chega ao modelo, que não deve saber onde está o projeto de verdade.
 */
// ponytail: o que o hook compara é o caminho dentro da cópia. Um que decide pelo caminho inteiro do projeto não o reconhece lá; as edições ainda
// passam por ele com o caminho de verdade antes de entrar no projeto (antesDeAplicar), mas uma leitura ou um comando dentro da cópia, não.
export function hooksParaCopia(lista, { topo, pasta }) {
  topo = fs.realpathSync.native(topo);
  const dela = (p) => { try { const r = path.relative(topo, fs.realpathSync.native(p)); return r === '..' || r.startsWith(`..${path.sep}`) || path.isAbsolute(r) ? null : r; } catch { return null; } };
  return lista.filter((h) => h.estado === 'ligado' && DE_CHAMADA.includes(h.evento)).map((h) => ({ ...h, dir: path.join(pasta, dela(h.dir) ?? ''), arquivo: dela(h.arquivo) ?? h.arquivo }));
}
/** Os arquivos da cópia de que estes hooks dependem, até onde dá para saber: os das pastas de scripts e os que o comando dos que barram cita. Caminho -> conteúdo. */
export function scriptsDaCopia(lista) {
  const achados = new Map();
  const le = (p) => { if (!achados.has(p) && fs.statSync(p, { throwIfNoEntry: false })?.isFile()) achados.set(p, fs.readFileSync(p)); };
  for (const dir of new Set(lista.map((h) => h.dir))) for (const p of arquivosDosScripts(dir)) le(path.join(dir, p));
  for (const h of lista.filter((x) => x.evento === 'PreToolUse')) {
    for (const parte of [h.command.replace(/["']/g, ''), ...(h.args ?? [])].flatMap((c, i) => (i ? [c] : c.split(/\s+/)))) {
      const rel = parte.replace(/^.*(?:CLAUDE|NEWCODEX)_PROJECT_DIR[}%]?[\\/]/, '');
      for (const base of [h.dir, process.cwd()]) { const p = path.resolve(base, rel); if (rel && p.startsWith(h.dir + path.sep)) le(p); }
    }
  }
  return achados;
}
export const temDeChamada = (lista) => lista.some((h) => h.estado === 'ligado' && DE_CHAMADA.includes(h.evento));

export const comandoDe = (h) => [h.command, ...(h.args ?? []).map((a) => (a === '' || /[\s"]/.test(a) ? JSON.stringify(a) : a))].join(' ');

/** O que a pessoa lê para decidir: o comando inteiro e tudo que muda o que ele faz. */
export function resumoHook(h) {
  const quem = h.origem === 'claude' ? 'Claude Code' : h.origem === 'codex' ? 'Codex' : '';
  return [
    tr`quando: ${`${escapa(String(h.evento))}${h.matcher ? ` (${escapa(String(h.matcher))})` : ''}`}`,
    tr`executa: ${escapa(comandoDe(h).replaceAll('\n', '⏎'))}`,
    ...(h.problema ? [tr`não roda: ${h.problema}`] : [
      ...(h.shell && !h.args ? [tr`em: ${h.shell}`] : []),
      tr`prazo: ${h.timeout}s${h.solto ? tr`, em segundo plano` : ''}`,
      ...(h.evento === 'PreToolUse' || h.falha === 'block' ? [h.falha === 'block' ? tr`se ele falhar: a ação é barrada` : quem && h.evento === 'PreToolUse' ? tr`se ele falhar: a ação segue, como no ${quem} ("onFailure": "block" barra)` : tr`se ele falhar: a ação segue`] : []),
    ]),
    tr`definido em ${escapa(h.arquivo)}`,
  ].join('\n');
}
