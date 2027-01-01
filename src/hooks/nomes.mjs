// A mesma chamada de ferramenta nos nomes que os hooks já conhecem (Claude Code e Codex) e nos nossos. Só tradução, sem executar nada.
import path from 'node:path';
import { PAROU_NO_FILTRO } from '../agente/prompts.mjs';
import * as patch from '../ferramentas/patch.mjs';

/** Começo do que um hook diz numa mensagem à parte. É por ele que a ficha, a busca e as memórias sabem que não foi a pessoa que escreveu. */
export const DE_HOOK = '[hook output]';
/** O mesmo para o que outro agente manda pelo hub (`newcodex hub`). */
export const DE_AGENTE = '[message from another agent]';
const comeca = (c, prefixo) => Array.isArray(c) && c.length === 1 && String(c[0]?.text).startsWith(prefixo);
export const ehDeAgente = (conteudo) => comeca(conteudo, DE_AGENTE);
/** O que a pessoa lê dela: de cada mensagem, só quem mandou. O resto do cabeçalho é para o modelo. */
export const semCabecalho = (texto) => texto.replace(/^\[message from another agent\] From "([^"\n]*)".*\n\n/gm, '$1: ');
/** Entrada com papel de usuário que não foi a pessoa que escreveu: de um hook, de outro agente, ou a nota de que um filtro parou a resposta. */
export const ehDeHook = (i) => i?.type === 'message' && i.role === 'user' && (comeca(i.content, DE_HOOK) || comeca(i.content, PAROU_NO_FILTRO) || ehDeAgente(i.content));

const cheio = (p) => path.resolve(p);
const semVazios = (o) => Object.fromEntries(Object.entries(o).filter(([, v]) => v !== undefined));

/** Um arquivo por vista: um hook do Claude Code só olha `file_path`, e um patch mexe em vários. */
function doPatch(texto) {
  return patch.le(texto).flatMap((o) => {
    const file_path = cheio(o.path);
    if (o.acao === 'Add') return [escreve({ file_path, content: o.conteudo.join('\n') + (o.conteudo.length ? '\n' : '') })];
    const edits = (o.partes ?? []).map((p) => ({ old_string: p.linhas.filter(([s]) => s !== '+').map(([, l]) => l).join('\n'), new_string: p.linhas.filter(([s]) => s !== '-').map(([, l]) => l).join('\n') }));
    const junto = (k) => edits.map((e) => e[k]).join('\n');
    return [edita({ file_path, old_string: junto('old_string'), new_string: junto('new_string'), ...(edits.length > 1 && { edits }) }),
      ...(o.destino ? [escreve({ file_path: cheio(o.destino) })] : [])];
  });
}
const edita = (input, volta) => ({ nomes: ['Edit', 'MultiEdit'], input, arquivo: input.file_path, volta });
const escreve = (input, volta) => ({ nomes: ['Write'], input, arquivo: input.file_path, volta });
const comando = (a) => ({
  nomes: ['Bash', ...(process.platform === 'win32' ? ['PowerShell'] : [])], // no Windows o comando é de PowerShell, e lá o Claude Code o chama assim
  input: semVazios({ command: a.command, timeout: a.timeout_s && a.timeout_s * 1000, run_in_background: a.background }),
  volta: (n) => ({ ...a, command: n.command, timeout_s: n.timeout === undefined ? undefined : Math.ceil(n.timeout / 1000), background: n.run_in_background }),
});

/** As expressões do depurador rodam dentro do programa, como um comando rodaria: numa vista à parte, e sem volta. */
const expressoes = (a) => {
  const todas = [...(a.evaluate ?? []), ...(a.breakpoints ?? []).flatMap((b) => [b?.condition, ...[b?.log ?? []].flat()])].filter((x) => typeof x === 'string' && x.trim());
  return todas.length ? [{ ...comando({ command: todas.join('\n') }), volta: undefined }] : [];
};
/** O que se digita num terminal também é comando, mesmo tecla por tecla: quem vigia o Bash precisa ver tudo. */
const digitado = (a) => {
  const teclas = (a.keys ?? []).map((k) => (k === 'space' ? ' ' : k)).filter((k) => typeof k === 'string' && [...k].length === 1).join('');
  const command = (a.text ?? '') + teclas;
  return command ? [{ ...comando({ command }), volta: teclas ? undefined : (n) => ({ ...a, text: n.command }) }] : [];
};

const COMO = {
  shell: (a) => [comando(a)],
  run_before: (a) => [comando(a)],
  debug: (a) => [comando(a), ...expressoes(a)],
  debug_control: expressoes,
  terminal: (a) => (a.action === 'start' && a.command ? [{ ...comando({ command: a.command }), volta: (n) => ({ ...a, command: n.command }) }] : a.action === 'send' ? digitado(a) : []),
  // Os arquivos que ela cita saem daqui, para o modelo do conselheiro: é uma leitura.
  ask_advisor: (a) => (a.files ?? []).map((p) => ({ nomes: ['Read'], input: { file_path: cheio(p) } })),
  generate_image: (a) => [escreve({ file_path: cheio(a.path) })],
  play_game: (a) => {
    const codigo = (a.steps ?? []).map((p) => p?.code).filter((c) => typeof c === 'string').join('\n'); // roda na página, como um comando rodaria
    return [...(a.path ? [{ nomes: ['Read'], input: { file_path: cheio(a.path.split(/[?#]/)[0]) } }] : []), ...(codigo ? [{ ...comando({ command: codigo }), volta: undefined }] : [])];
  },
  web_fetch: (a) => [{ nomes: ['WebFetch'], input: { url: a.url }, volta: (n) => ({ ...a, url: n.url }) }],
  check_page: (a) => [...(/^https?:/i.test(a.path) ? [] : [{ nomes: ['Read'], input: { file_path: cheio(a.path.split(/[?#]/)[0]) } }]), ...(a.script ? [{ ...comando({ command: a.script }), volta: undefined }] : [])],
  render_image: (a) => (a.output ? [escreve({ file_path: cheio(a.output) })] : []),
  read_file: (a) => [{ nomes: ['Read'], input: semVazios({ file_path: cheio(a.path), offset: a.offset, limit: a.limit }), volta: (n) => ({ path: n.file_path, offset: n.offset, limit: n.limit }) }],
  write_file: (a) => [escreve({ file_path: cheio(a.path), content: a.content }, (n) => ({ path: n.file_path, content: n.content }))],
  edit_file: (a) => [edita(semVazios({ file_path: cheio(a.path), old_string: a.old_text, new_string: a.new_text, replace_all: a.replace_all }),
    (n) => ({ path: n.file_path, old_text: n.old_string, new_text: n.new_string, replace_all: n.replace_all }))],
  apply_patch: (a) => doPatch(a.patch),
  // Uma vista por arquivo: quem protege um caminho precisa ver todos os que a renomeação alcança.
  rename_symbol: (a) => (a.mudancas ?? []).map((m) => edita({ file_path: cheio(m.path), old_string: m.trechos.map((t) => t.antes).join('\n'), new_string: m.trechos.map((t) => t.depois).join('\n') })),
  // No Claude Code isto seria um `rm` ou `mv`; aqui, quem protege um arquivo pelo caminho também precisa ficar sabendo.
  delete_file: (a) => [edita({ file_path: cheio(a.path) })],
  move_file: (a) => [edita({ file_path: cheio(a.from) }), escreve({ file_path: cheio(a.to) })],
  copy_file: (a) => [escreve({ file_path: cheio(a.to) })],
  find_files: (a) => [{ nomes: ['Glob'], input: { pattern: a.glob } }],
  search: (a) => [{ nomes: ['Grep'], input: semVazios({ pattern: a.pattern, path: a.path && cheio(a.path), glob: a.glob, '-i': a.ignore_case }) }],
  list_dir: (a) => [{ nomes: ['LS'], input: { path: cheio(a.path || '.') } }],
  spawn_agents: (a) => a.agents.map((x) => ({ nomes: ['Agent', 'Task'], input: { description: x?.name, prompt: x?.task, subagent_type: x?.role, ...(x?.model && { model: x.model }) } })),
  talk_to_agent: (a) => [{ nomes: ['Agent', 'Task'], input: { description: a.agent, prompt: a.message, subagent_type: a.agent } }],
  use_skill: (a) => [{ nomes: ['Skill'], input: { skill: a.name } }],
};

/** Vistas de uma chamada: `outras` nos nomes dos outros agentes e `nossa` com o nosso. `volta` desfaz a tradução dos argumentos. */
export function vistasDe({ name, namespace }, args) {
  const igual = (n) => n;
  if (namespace?.startsWith('mcp_')) {
    const v = { nomes: [`mcp__${namespace.slice(4)}__${name}`], input: args, volta: igual };
    return { outras: [v], nossa: v };
  }
  const nossa = { nomes: [name], input: name === 'apply_patch' ? { command: args.patch, ...args } : args, volta: name === 'apply_patch' ? (n) => ({ patch: n.command === args.patch ? n.patch ?? n.command : n.command }) : igual };
  return { outras: (Object.hasOwn(COMO, name) ? COMO[name](args) : []).filter((v) => v.nomes.length), nossa };
}

/**
 * Um arquivo inteiro que vai mudar, sem uma chamada por trás. O modificado atende por Edit e por Write: não se sabe com qual ele foi feito, e quem
 * vigia um dos dois precisa vê-lo. Leva só a parte que mudou, em linhas, e o conteúdo final.
 */
export function vistasDeArquivo({ tipo, arquivo, antes, depois }) {
  const file_path = cheio(arquivo);
  if (tipo === 'D') return { outras: [edita({ file_path })], nossa: { nomes: ['delete_file'], input: { path: file_path }, arquivo: file_path } };
  if (tipo === 'A') return { outras: [escreve({ file_path, content: depois })], nossa: { nomes: ['write_file'], input: { path: file_path, content: depois }, arquivo: file_path } };
  const [a, b] = [antes, depois].map((t) => t.split('\n'));
  let de = 0;
  while (de < a.length && de < b.length && a[de] === b[de]) de++;
  let fim = 0;
  while (fim < a.length - de && fim < b.length - de && a.at(-1 - fim) === b.at(-1 - fim)) fim++;
  const [velho, novo] = [a, b].map((l) => l.slice(de, l.length - fim).join('\n'));
  return {
    outras: [{ nomes: ['Edit', 'MultiEdit', 'Write'], input: { file_path, old_string: velho, new_string: novo, content: depois }, arquivo: file_path }],
    nossa: { nomes: ['edit_file', 'write_file'], input: { path: file_path, old_text: velho, new_text: novo, content: depois }, arquivo: file_path },
  };
}

/**
 * O filtro é de quem escreveu o hook, na regra do Claude Code: vazio ou "*" é tudo; só letras, "|" e "," são nomes exatos; o resto é
 * uma expressão regular. Devolve o nome que casou, ou undefined.
 */
export function casa(matcher, nomes) {
  if (matcher === undefined || matcher === '' || matcher === '*') return nomes[0] ?? '';
  if (/^[\w\s,|-]+$/.test(matcher)) { const lista = matcher.split(/[|,]/).map((x) => x.trim()); return nomes.find((n) => lista.includes(n)); }
  const re = new RegExp(matcher);
  return nomes.find((n) => re.test(n));
}

/** As vistas que um hook recebe, no dialeto que ele pediu: quem filtra por `Edit` recebe `file_path`; quem filtra por `edit_file`, os nossos argumentos. */
export function vistasDo(h, { outras, nossa }) {
  const usa = (lista) => lista.flatMap((v) => { const nome = casa(h.matcher, v.nomes); return nome === undefined ? [] : [{ ...v, nome }]; });
  const deLa = usa(outras);
  // No Codex, o patch inteiro vai em `command`, mesmo para quem filtra por Edit ou Write.
  if (h.origem === 'codex' && nossa.nomes[0] === 'apply_patch' && (deLa.length || casa(h.matcher, nossa.nomes) !== undefined)) return [{ ...nossa, nome: 'apply_patch' }];
  return deLa.length ? deLa : usa([nossa]);
}
