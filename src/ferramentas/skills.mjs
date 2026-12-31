// Skills no formato aberto (agentskills.io), com os campos a mais do Claude Code e do Codex.
// Só o nome e a descrição vão no começo da conversa; o SKILL.md inteiro entra quando é usado.
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { limpa } from './ferramentas.mjs';
import { tr } from '../idioma.mjs';

const ORIGENS = ['.agents', '.codex', '.claude'];
export const NOME = /^[\p{L}\p{N}_][\p{L}\p{N}_.:-]{0,99}$/u;
/** O guia do próprio NewCodex, para o agente: uma linha na lista de skills, e os capítulos só quando a pergunta pede. */
export const GUIA = fileURLToPath(new URL('../guia/', import.meta.url));
const NIVEIS = 3;
const CABECA = 8192; // o frontmatter quase sempre cabe; se não couber, lê o resto
const CORPO = 60_000; // caracteres do SKILL.md que vão ao modelo
const ARQUIVOS = 50;

/** Começo de um arquivo, sem carregar o resto. */
export function inicio(arquivo, bytes = CABECA) {
  const fd = fs.openSync(arquivo, 'r');
  try {
    const buf = Buffer.allocUnsafe(bytes);
    return buf.toString('utf8', 0, fs.readSync(fd, buf, 0, bytes, 0));
  } finally { fs.closeSync(fd); }
}

const semAspas = (v) => {
  const dupla = /^"((?:\\[\s\S]|[^"\\])*)"\s*(?:#.*)?$/.exec(v);
  if (dupla) return dupla[1].replace(/\\(u[0-9a-fA-F]{4}|[\s\S])/g, (_, c) => (c.length > 1 ? String.fromCharCode(parseInt(c.slice(1), 16)) : { n: '\n', t: '\t', r: '\r' }[c] ?? c));
  const simples = /^'((?:''|[^'])*)'\s*(?:#.*)?$/.exec(v);
  return simples ? simples[1].replaceAll("''", "'") : null;
};
const semComentario = (v) => v.replace(/(^|\s)#.*$/, '').trim();
const item = (v) => semAspas(v) ?? semComentario(v);

function valor(resto, filhas) {
  const bloco = /^([|>])[+-]?\d*[+-]?\s*(?:#.*)?$/.exec(resto);
  if (bloco) {
    const recuo = Math.min(...filhas.filter((l) => l.trim()).map((l) => l.search(/\S/)));
    const linhas = filhas.map((l) => l.slice(recuo));
    return (bloco[1] === '|' ? linhas.join('\n') : linhas.join('\n').replace(/([^\n])\n(\n*)(?=[^\n])/g, (_, c, vazias) => c + (vazias || ' '))).trim();
  }
  const uteis = filhas.map((l) => l.trim()).filter((l) => l && !l.startsWith('#'));
  if (!semComentario(resto)) {
    if (/^-(\s|$)/.test(uteis[0] ?? '')) return uteis.filter((l) => l.startsWith('-')).map((l) => item(l.slice(1).trim()));
    if (/^[\w.-]+:(\s|$)/.test(uteis[0] ?? '')) return undefined; // mapa (metadata, hooks): não usamos
    resto = uteis.shift() ?? '';
  }
  const inteiro = [resto, ...uteis].join(' '); // texto que continua nas linhas de baixo
  const citado = semAspas(inteiro);
  if (citado !== null) return citado;
  // Um só par de colchetes é lista; "[a] [b]" (argument-hint) é texto.
  if (/^\[[^[\]]*\]\s*(#.*)?$/.test(inteiro)) return semComentario(inteiro).slice(1, -1).split(',').map((s) => item(s.trim())).filter(Boolean);
  return [resto, ...uteis].map(semComentario).join(' ').trim();
}

/**
 * Subconjunto de YAML que o frontmatter usa: texto, blocos `>` e `|`, listas e comentários.
 * Devolve { campos, corpo }; campos é null se o arquivo não começa com `---`. Lança se o bloco não fecha.
 */
export function frontmatter(texto) {
  const t = texto.replace(/^\uFEFF/, '').replace(/\r\n?/g, '\n');
  if (!/^---[ \t]*\n/.test(t)) return { campos: null, corpo: t };
  const linhas = t.split('\n');
  const fim = linhas.findIndex((l, i) => i > 0 && /^(---|\.\.\.)[ \t]*$/.test(l));
  if (fim < 0) throw new Error(tr`o frontmatter não fecha com ---`);
  const campos = Object.create(null);
  for (let i = 1; i < fim;) {
    const m = /^([A-Za-z_][\w-]*):(?:[ \t]+(.*))?$/.exec(linhas[i++]);
    if (!m) continue;
    const filhas = [];
    while (i < fim && /^(\s|-(\s|$)|$)/.test(linhas[i])) filhas.push(linhas[i++]);
    campos[m[1]] = valor((m[2] ?? '').trim(), filhas);
  }
  return { campos, corpo: linhas.slice(fim + 1).join('\n') };
}

const booleano = (v) => ({ true: true, yes: true, on: true, 1: true, false: false, no: false, off: false, 0: false })[String(v).toLowerCase()];
const umaLinha = (v) => limpa([v].flat().filter((x) => typeof x === 'string').join(' ')).replace(/\s+/g, ' ').trim();
const paragrafo = (corpo) => corpo.replace(/<!--[\s\S]*?-->/g, '').split(/\n\s*\n/)
  .map((p) => p.split('\n').filter((l) => !/^\s*(#|```|---)/.test(l)).join(' ').trim()).find(Boolean) ?? '';

function leSkill(arquivo) {
  let texto = inicio(arquivo);
  try { return frontmatter(texto); } catch {
    if (fs.statSync(arquivo).size > 1e6) throw new Error(tr`frontmatter sem fim em arquivo grande`);
    return frontmatter(fs.readFileSync(arquivo, 'utf8'));
  }
}

/** Raízes de busca, da mais específica para a mais geral. */
function raizes(pasta, casa) {
  const acima = [path.resolve(pasta)];
  while (!fs.existsSync(path.join(acima.at(-1), '.git')) && path.dirname(acima.at(-1)) !== acima.at(-1)) acima.push(path.dirname(acima.at(-1)));
  const projeto = fs.existsSync(path.join(acima.at(-1), '.git')) ? acima : acima.slice(0, 1);
  const em = (base, origem, tipos) => tipos.map((t) => ({ dir: path.join(base, t, 'skills'), origem }));
  return [
    ...projeto.filter((p) => path.relative(p, path.resolve(casa))).flatMap((p) => em(p, 'projeto', ORIGENS)),
    ...em(path.resolve(casa), 'pessoal', [...ORIGENS, '.newcodex']),
  ];
}

/** `aprendidas` são as pastas do que o agente escreveu, e `embutidas` as que vêm com o NewCodex: ficam por último, então uma sua de mesmo nome ganha. */
export function descobre({ pasta = process.cwd(), casa = os.homedir(), desativadas = [], aprendidas = [], embutidas = [] } = {}) {
  const achadas = new Map();
  const avisos = [];
  const fora = new Set(desativadas);
  for (const { dir: raiz, origem } of [...raizes(pasta, casa), ...embutidas.map((dir) => ({ dir, origem: 'embutida' })), ...aprendidas.map((dir) => ({ dir, origem: 'aprendida' }))]) {
    const links = new Set(); // destinos de link já seguidos nesta raiz: sem isso um laço multiplicaria a varredura
    const anda = (dir, nivel) => {
      let itens;
      try { itens = fs.readdirSync(dir, { withFileTypes: true }); } catch (e) {
        if (e.code !== 'ENOENT' && e.code !== 'ENOTDIR') avisos.push(limpa(tr`Não consegui ler ${dir}: ${e.code}`));
        return;
      }
      if (nivel && itens.some((e) => e.name === 'SKILL.md' && !e.isDirectory())) return registra(dir, itens);
      if (nivel >= NIVEIS) return;
      for (const e of itens.sort((a, b) => (a.name < b.name ? -1 : 1))) {
        if (e.name.startsWith('.') || e.name === 'node_modules') continue;
        const filho = path.join(dir, e.name);
        if (e.isSymbolicLink()) { // no Windows, junção também chega aqui
          let real;
          try { real = fs.realpathSync(filho); if (!fs.statSync(real).isDirectory()) continue; } catch { continue; }
          if (links.has(real)) continue;
          links.add(real);
        } else if (!e.isDirectory()) continue;
        anda(filho, nivel + 1);
      }
    };
    const registra = (dir, itens) => {
      const arquivo = path.join(dir, 'SKILL.md');
      const aviso = (motivo) => avisos.push(limpa(tr`Skill ${arquivo}: ${motivo}`));
      let lido;
      try { lido = leSkill(arquivo); } catch (e) { return aviso(tr`ignorada, ${e.message}`); }
      const campos = lido.campos ?? {};
      if (origem === 'embutida' && campos.mode) return; // a de um modo especializado só existe com ele ligado: guiaDoModo
      let nome = umaLinha(campos.name ?? '') || path.basename(dir);
      const invalido = !NOME.test(nome);
      if (invalido) nome = path.basename(dir);
      if (!NOME.test(nome)) return aviso(tr`ignorada, nome inválido`);
      if (achadas.has(nome) || fora.has(nome)) return; // a repetida mais geral some em silêncio: são centenas
      if (invalido) aviso(tr`"name" inválido, usando o nome da pasta (${nome})`);
      const descricao = [umaLinha(campos.description ?? '') || umaLinha(paragrafo(lido.corpo)), umaLinha(campos.when_to_use ?? '')]
        .filter(Boolean).join(' ').slice(0, 1536);
      if (!descricao) return aviso(tr`ignorada, sem descrição`);
      let implicita = true;
      if (itens.some((e) => e.name === 'agents')) {
        try { implicita = !/^\s*allow_implicit_invocation\s*:\s*(false|no|off)\b/im.test(fs.readFileSync(path.join(dir, 'agents', 'openai.yaml'), 'utf8')); } catch { /* sem openai.yaml */ }
      }
      achadas.set(nome, {
        nome, descricao,
        dica: umaLinha(Array.isArray(campos['argument-hint']) ? `[${campos['argument-hint'].join(', ')}]` : campos['argument-hint'] ?? ''),
        arquivo, pasta: dir, origem,
        modelo: implicita && booleano(campos['disable-model-invocation']) !== true,
        usuario: booleano(campos['user-invocable']) !== false,
      });
    };
    anda(raiz, 0);
  }
  return { skills: [...achadas.values()], avisos };
}

/** A skill embutida de um modo especializado, no formato de descobre(). Não aparece em lista nenhuma: quem a cita é a mensagem do modo. */
export function guiaDoModo(nome) {
  if (deModos.has(nome)) return deModos.get(nome);
  const pasta = path.join(GUIA, nome);
  const arquivo = path.join(pasta, 'SKILL.md');
  const skill = { nome, descricao: umaLinha(leSkill(arquivo).campos.description), dica: '', arquivo, pasta, origem: 'embutida', modelo: true, usuario: true };
  deModos.set(nome, skill);
  return skill;
}
const deModos = new Map();

/** O que a pessoa lê na lista. A descrição da embutida é para o modelo, em inglês. */
export const descricaoDe = (s) => (s.origem === 'embutida' ? tr`como o NewCodex funciona: pergunte, ou peça para configurar` : s.descricao);

export const AJUDA = `# Skills
Instructions for specific kinds of task. When the request matches a skill's description, call use_skill with its name before doing the work, unless it is already loaded. Paths mentioned in a skill are relative to the skill's folder.
`;

export function catalogo(skills, maximo = 8000) { // ~2 mil tokens por conversa; o Codex, por padrão, já manda só os nomes
  const visiveis = skills.filter((s) => s.modelo);
  if (!visiveis.length) return { texto: '', fora: 0 };
  const monta = (n) => AJUDA + visiveis.map((s) => `\n- ${s.nome}${n ? `: ${s.descricao.length > n ? `${s.descricao.slice(0, n - 1)}…` : s.descricao}` : ''}`).join('');
  let texto = monta(Infinity);
  if (texto.length <= maximo) return { texto, fora: 0 };
  // Mesmo teto para todas: as curtas ficam inteiras e só as compridas encolhem.
  let de = 20;
  let ate = 1536;
  while (de <= ate) {
    const meio = (de + ate) >> 1;
    const t = monta(meio);
    if (t.length <= maximo) { texto = t; de = meio + 1; } else ate = meio - 1;
  }
  if (texto.length <= maximo) return { texto, fora: 0 };
  texto = monta(0);
  if (texto.length <= maximo) return { texto, fora: 0 };
  let cabem = 0;
  for (let tam = AJUDA.length + 40; cabem < visiveis.length && tam + visiveis[cabem].nome.length + 3 <= maximo; cabem++) tam += visiveis[cabem].nome.length + 3;
  const fora = visiveis.length - cabem;
  texto = cabem ? `${AJUDA}${visiveis.slice(0, cabem).map((s) => `\n- ${s.nome}`).join('')}\n(${fora} more not listed)` : '';
  return { texto, fora };
}

/** Argumentos no estilo do shell: aspas só valem no começo da palavra, para "don't" continuar inteiro. */
const separa = (s) => [...s.matchAll(/"((?:\\.|[^"\\])*)"(?=\s|$)|'([^']*)'(?=\s|$)|(\S+)/g)]
  .map((m) => (m[1] !== undefined ? m[1].replace(/\\(["\\])/g, '$1') : m[2] ?? m[3]));

function acompanhantes(pasta) {
  const lista = [];
  const anda = (dir, nivel) => {
    for (const e of fs.readdirSync(dir, { withFileTypes: true })) {
      if (lista.length > ARQUIVOS) return;
      if (e.name.startsWith('.') || e.name === 'node_modules') continue;
      const p = path.join(dir, e.name);
      if (e.isDirectory()) { if (nivel < 3) anda(p, nivel + 1); } else if (p !== path.join(pasta, 'SKILL.md')) lista.push(limpa(path.relative(pasta, p).replaceAll('\\', '/')));
    }
  };
  anda(pasta, 0);
  return lista;
}

/** Toda abertura passa por aqui, a do modelo e a sua ($nome, /nome): é onde o uso de uma aprendida conta, ou ela seria arquivada em uso. */
export function carrega(skill, argumentos = '', { aprendidas, agente } = {}) {
  const { campos, corpo } = frontmatter(fs.readFileSync(skill.arquivo, 'utf8'));
  if (skill.origem === 'aprendida') aprendidas?.usou(skill.nome);
  const inteiro = String(argumentos).trim();
  const partes = separa(inteiro);
  const declarados = campos?.arguments ?? [];
  const nomes = (Array.isArray(declarados) ? declarados : String(declarados).split(/[\s,]+/)).filter((n) => /^[A-Za-z_][\w-]*$/.test(n));
  const alternativas = ['ARGUMENTS(?:\\[(\\d+)\\])?', '(\\d+)', ...(nomes.length ? [`(${[...nomes].sort((a, b) => b.length - a.length).join('|')})`] : [])].join('|');
  let recebeu = false;
  // Uma passada só: um "$1" que venha dentro de um argumento não é expandido de novo.
  let texto = corpo.trim().replace(new RegExp(`(\\\\*)\\$(?:${alternativas})(?![A-Za-z0-9_])`, 'g'), (achado, barras, indice, curto, nome) => {
    if (barras.length === 1) return achado.slice(1); // \$1 é o texto "$1"
    const n = indice ?? curto;
    let v;
    if (nome) { v = partes[nomes.indexOf(nome)] ?? ''; recebeu = true; }
    else if (n !== undefined) { v = partes[n]; if (v === undefined) return achado; recebeu = true; }
    else { v = inteiro; recebeu ||= !!inteiro; }
    return barras + v;
  }).replace(/\$\{CLAUDE_(SKILL|PROJECT)_DIR\}/g, (_, q) => (q === 'SKILL' ? skill.pasta : process.cwd()));
  if (texto.length > CORPO) texto = `${texto.slice(0, CORPO)}\n[cut at ${CORPO} characters; read ${skill.arquivo} for the rest]`;
  if (inteiro && !recebeu) texto += `\n\nARGUMENTS: ${inteiro}`;
  const notas = [`Skill directory: ${skill.pasta}`, 'Relative paths in this skill are relative to that directory.'];
  // Rodar na hora de carregar pularia a aprovação do usuário.
  if (/(^|\s)!`[^`\n]+`|^\s*```!/m.test(texto)) notas.push('Commands written as !`command` or in ```! blocks were NOT run.' + (agente?.papel === 'explore' && !agente.completo ? '' : ' If you need their output, run them with the shell tool.')); // o explorador não tem shell
  const arquivos = acompanhantes(skill.pasta);
  if (arquivos.length) notas.push(`Files in it:\n${arquivos.slice(0, ARQUIVOS).map((a) => `- ${a}`).join('\n')}${arquivos.length > ARQUIVOS ? '\n(more files not listed)' : ''}`);
  return `<skill name="${skill.nome}">\n${texto}\n\n${notas.join('\n')}\n</skill>`;
}

/** Só nomes de skills que existem, com maiúsculas exatas: $HOME, $PATH e $1 passam batido. */
export function citadas(texto, skills) {
  const achadas = new Set();
  for (const [, nome] of String(texto).matchAll(/(?<![\p{L}\p{N}_$\\])\$([\p{L}\p{N}_][\p{L}\p{N}_.:-]*)/gu)) {
    if (/^\d+([.:-]|$)/.test(nome)) continue;
    const limpo = nome.replace(/[.:-]+$/, ''); // pontuação da frase
    const s = skills.find((x) => x.usuario && x.nome === limpo);
    if (s) achadas.add(s);
  }
  return [...achadas];
}

function usa({ name, arguments: argumentos }, ctx) {
  const pedido = name.replace(/^[$/]/, '');
  const s = ctx.skills.find((x) => x.nome === pedido);
  if (!s) throw new Error(`unknown skill: ${pedido}`);
  if (!s.modelo) throw new Error(`skill ${pedido} can only be started by the user (they write $${pedido})`);
  return carrega(s, argumentos, ctx);
}

export const FERRAMENTAS_SKILLS = {
  use_skill: {
    executa: usa, le: true, caminhos: () => [],
    mostra: (a) => limpa(tr`usar skill ${a.name}`),
    descricao: 'Load the instructions of a skill from the Skills list.',
    parametros: { name: { type: 'string' }, arguments: { type: 'string', description: 'Arguments for the skill, if any' } },
    obrigatorios: ['name'],
  },
};
