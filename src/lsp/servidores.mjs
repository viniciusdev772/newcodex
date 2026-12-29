// Quais servidores de linguagem servem a cada arquivo e onde estão na máquina. Só procura os que já existem: nada aqui instala nem liga um.
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { dentro, ignoradas } from '../ferramentas/ferramentas.mjs';
import { pastas, raizDoCaminho } from '../ferramentas/pastas.mjs';
import { tr } from '../idioma.mjs';

const WINDOWS = process.platform === 'win32';
const JVM = { JAVA_TOOL_OPTIONS: '-Xmx2g' }; // sem isto, um servidor em Java chega a dezenas de GB num projeto grande

const existe = (p) => Boolean(fs.statSync(p, { throwIfNoEntry: false })?.isFile());
const versaoDoTs = (pasta) => { try { return parseInt(JSON.parse(fs.readFileSync(path.join(pasta, 'node_modules/typescript/package.json'), 'utf8')).version, 10); } catch { return undefined; } };
const python = (raiz) => ['.venv', 'venv'].map((v) => path.join(raiz, v, ...(WINDOWS ? ['Scripts', 'python.exe'] : ['bin', 'python']))).find(existe);

/**
 * linguagens: extensão -> como o protocolo a chama. marcas: arquivos que dizem onde o projeto começa.
 * servidores: na ordem de preferência; `serve(raiz)` tira o que não funcionaria neste projeto, e `soDoProjeto` só vale para o que veio com ele.
 * settings e options vão para o servidor; errosDoTs: ele embrulha o tsserver, e os erros são pedidos direto a este. instala: o que a pessoa lê em /lsp quando não há nenhum.
 */
export const LINGUAGENS = [
  {
    id: 'typescript', nome: 'TypeScript / JavaScript', marcas: ['tsconfig.json', 'jsconfig.json', 'package.json'], instala: 'npm install -g typescript typescript-language-server',
    linguagens: { '.ts': 'typescript', '.mts': 'typescript', '.cts': 'typescript', '.tsx': 'typescriptreact', '.js': 'javascript', '.mjs': 'javascript', '.cjs': 'javascript', '.jsx': 'javascriptreact' },
    servidores: [
      { comando: ['tsc', '--lsp', '--stdio'], soDoProjeto: true, serve: (raiz) => versaoDoTs(raiz) >= 7 }, // o TypeScript 7 traz o próprio servidor, e os de baixo não funcionam com ele
      { comando: ['typescript-language-server', '--stdio'], serve: (raiz) => !(versaoDoTs(raiz) >= 7) },
      { comando: ['tsgo', '--lsp', '--stdio'] },
      { comando: ['vtsls', '--stdio'], serve: (raiz) => !(versaoDoTs(raiz) >= 7) },
    ],
    errosDoTs: true,
    // Sem a primeira opção, ele baixaria pacotes @types com o npm por conta própria.
    options: { disableAutomaticTypingAcquisition: true, maxTsServerMemory: 3072, tsserver: { useSyntaxServer: 'never' } }, // o de sintaxe responde antes de o projeto carregar, e responde pela metade
    settings: () => Object.fromEntries(['typescript', 'javascript', 'js/ts'].map((k) => [k, { disableAutomaticTypeAcquisition: true, tsserver: { maxTsServerMemory: 3072, useSyntaxServer: 'never', automaticTypeAcquisition: { enabled: false } } }])),
  },
  {
    id: 'python', nome: 'Python', marcas: ['pyproject.toml', 'pyrightconfig.json', 'setup.py', 'requirements.txt'], instala: 'npm install -g pyright', linguagens: { '.py': 'python', '.pyi': 'python' },
    servidores: [{ comando: ['pyright-langserver', '--stdio'] }, { comando: ['basedpyright-langserver', '--stdio'] }, { comando: ['ty', 'server'] }, { comando: ['pylsp'] }, { comando: ['jedi-language-server'] }],
    settings: (raiz) => ({ python: { ...(python(raiz) && { pythonPath: python(raiz) }), analysis: { diagnosticMode: 'openFilesOnly' } } }), // sem o Python do projeto, todo import instalado pareceria errado
  },
  { id: 'go', nome: 'Go', marcas: ['go.work', 'go.mod'], instala: 'go install golang.org/x/tools/gopls@latest', linguagens: { '.go': 'go' }, servidores: [{ comando: ['gopls'] }] },
  {
    id: 'rust', nome: 'Rust', marcas: ['Cargo.toml'], instala: 'rustup component add rust-analyzer', linguagens: { '.rs': 'rust' }, servidores: [{ comando: ['rust-analyzer'] }],
    options: { checkOnSave: false, cachePriming: { enable: false } }, // o cargo check dele disputaria a trava do target/ com os comandos do agente
  },
  { id: 'c', nome: 'C / C++', marcas: ['compile_commands.json', 'compile_flags.txt', 'CMakeLists.txt', '.clangd'], instala: 'clangd (LLVM): https://clangd.llvm.org/installation', linguagens: { '.c': 'c', '.h': 'cpp', '.cc': 'cpp', '.cpp': 'cpp', '.cxx': 'cpp', '.hpp': 'cpp', '.hh': 'cpp', '.m': 'objective-c' }, servidores: [{ comando: ['clangd'] }] },
  { id: 'csharp', nome: 'C#', marcas: ['*.sln', '*.slnx', '*.csproj'], instala: 'dotnet tool install --global csharp-ls', linguagens: { '.cs': 'csharp' }, servidores: [{ comando: ['csharp-ls'] }, { comando: ['OmniSharp', '-lsp'] }, { comando: ['omnisharp', '-lsp'] }] },
  { id: 'java', nome: 'Java', marcas: ['pom.xml', 'build.gradle', 'build.gradle.kts', 'settings.gradle', 'settings.gradle.kts'], instala: 'jdtls: https://github.com/eclipse-jdtls/eclipse.jdt.ls', linguagens: { '.java': 'java' }, servidores: [{ comando: ['jdtls'] }], env: JVM },
  { id: 'kotlin', nome: 'Kotlin', marcas: ['settings.gradle', 'settings.gradle.kts', 'build.gradle', 'build.gradle.kts', 'pom.xml'], instala: 'kotlin-lsp: https://github.com/Kotlin/kotlin-lsp', linguagens: { '.kt': 'kotlin', '.kts': 'kotlin' }, servidores: [{ comando: ['kotlin-lsp', '--stdio'] }, { comando: ['kotlin-language-server'] }], env: JVM },
  { id: 'php', nome: 'PHP', marcas: ['composer.json'], instala: 'npm install -g intelephense', linguagens: { '.php': 'php' }, servidores: [{ comando: ['intelephense', '--stdio'] }, { comando: ['phpactor', 'language-server'] }] },
  { id: 'ruby', nome: 'Ruby', marcas: ['Gemfile'], instala: 'gem install ruby-lsp', linguagens: { '.rb': 'ruby' }, servidores: [{ comando: ['ruby-lsp'] }, { comando: ['solargraph', 'stdio'] }] },
  { id: 'lua', nome: 'Lua', marcas: ['.luarc.json', '.luarc.jsonc'], instala: 'lua-language-server: https://luals.github.io', linguagens: { '.lua': 'lua' }, servidores: [{ comando: ['lua-language-server'] }] },
  { id: 'swift', nome: 'Swift', marcas: ['Package.swift'], instala: 'sourcekit-lsp (Swift toolchain)', linguagens: { '.swift': 'swift' }, servidores: [{ comando: ['sourcekit-lsp'] }] },
  { id: 'dart', nome: 'Dart', marcas: ['pubspec.yaml'], instala: 'Dart SDK: https://dart.dev/get-dart', linguagens: { '.dart': 'dart' }, servidores: [{ comando: ['dart', 'language-server', '--protocol=lsp'] }] },
  { id: 'zig', nome: 'Zig', marcas: ['build.zig'], instala: 'zls: https://github.com/zigtools/zls', linguagens: { '.zig': 'zig' }, servidores: [{ comando: ['zls'] }] },
  { id: 'elixir', nome: 'Elixir', marcas: ['mix.exs'], instala: 'elixir-ls: https://github.com/elixir-lsp/elixir-ls', linguagens: { '.ex': 'elixir', '.exs': 'elixir' }, servidores: [{ comando: ['expert', '--stdio'] }, { comando: ['elixir-ls'] }] },
  { id: 'svelte', nome: 'Svelte', marcas: ['svelte.config.js', 'package.json'], instala: 'npm install -g svelte-language-server', linguagens: { '.svelte': 'svelte' }, servidores: [{ comando: ['svelteserver', '--stdio'] }] },
  { id: 'shell', nome: 'Shell', marcas: [], instala: 'npm install -g bash-language-server', linguagens: { '.sh': 'shellscript', '.bash': 'shellscript' }, servidores: [{ comando: ['bash-language-server', 'start'] }] },
];

const textos = (v) => Array.isArray(v) && v.length > 0 && v.every((x) => typeof x === 'string' && x);
const objeto = (v) => (v && typeof v === 'object' && !Array.isArray(v) ? v : undefined);

/** O que a pessoa pôs em "lsp.servers" da configuração, no formato da tabela. Lança com o motivo, para ela corrigir. */
export function lePessoal(id, bruto) {
  const c = objeto(bruto) ?? {};
  const comando = textos(c.command) ? c.command : typeof c.command === 'string' && c.command ? [c.command, ...(textos(c.args) ? c.args : [])] : null;
  const base = LINGUAGENS.find((l) => l.id === id);
  if (!comando && !(base && c.enabled === false)) throw new Error(tr`servidor de linguagem "${id}": falta "command"`);
  const extensoes = textos(c.extensions) ? c.extensions.map((e) => (e.startsWith('.') ? e : `.${e}`).toLowerCase()) : Object.keys(base?.linguagens ?? {});
  if (!extensoes.length) throw new Error(tr`servidor de linguagem "${id}": falta "extensions", como [".zig"]`);
  return {
    id, nome: base?.nome ?? id, marcas: textos(c.root) ? c.root : base?.marcas ?? [], instala: base?.instala, desligado: c.enabled === false, errosDoTs: base?.errosDoTs,
    linguagens: Object.fromEntries(extensoes.map((e) => [e, c.language ?? LINGUAGENS.find((l) => l.linguagens[e])?.linguagens[e] ?? id])),
    servidores: comando ? [{ comando }] : [], env: { ...base?.env, ...objeto(c.env) }, options: objeto(c.options) ?? base?.options, settings: objeto(c.settings) ? () => c.settings : base?.settings,
  };
}

/** A tabela com o que a pessoa acrescentou na frente. O que está errado na configuração vai para `erros` e não derruba o resto. */
export function tabela(config = {}, erros = []) {
  const suas = [];
  for (const [id, c] of Object.entries(objeto(config?.servers) ?? {})) if (c) try { suas.push(lePessoal(id, c)); } catch (e) { erros.push(e.message); }
  return [...suas, ...LINGUAGENS.filter((l) => !suas.some((s) => s.id === l.id))];
}

const porExtensao = (lista, arquivo) => { const e = path.extname(arquivo).toLowerCase(); return lista.find((l) => Object.hasOwn(l.linguagens, e)); };
export const linguagemDe = (lista, arquivo) => { const l = porExtensao(lista, arquivo); return l?.desligado ? undefined : l; };

const temMarca = (pasta, marcas) => marcas.some((m) => {
  if (!m.startsWith('*')) return fs.existsSync(path.join(pasta, m));
  try { return fs.readdirSync(pasta).some((f) => f.endsWith(m.slice(1))); } catch { return false; }
});

/** A pasta de cima do projeto daquela linguagem, entre a atual e a do arquivo: um servidor só por projeto, e não um por pacote. */
export function raizDe(arquivo, marcas, base = raizDoCaminho(arquivo)) {
  if (!dentro(arquivo, base)) return base;
  const partes = path.relative(base, path.dirname(path.resolve(base, arquivo))).split(path.sep).filter(Boolean);
  for (let i = 0; i <= partes.length; i++) {
    const pasta = path.join(base, ...partes.slice(0, i));
    if (temMarca(pasta, marcas)) return pasta;
  }
  return base;
}

/** Onde os instaladores deixam as coisas, mesmo fora do PATH. */
const deCostume = (casa = os.homedir()) => ['go/bin', '.cargo/bin', '.dotnet/tools', '.local/bin'].map((p) => path.join(casa, p));
/** O PATH, sem as entradas relativas: elas mudam de sentido com a pasta. */
export const doSistema = (env) => [...String(env[Object.keys(env).findLast((k) => k.toUpperCase() === 'PATH')] ?? '').split(path.delimiter).map((p) => p.replaceAll('"', '')).filter((p) => path.isAbsolute(p)), ...deCostume()];
const doProjeto = (raiz, base) => [...new Set([raiz, base])].flatMap((p) => ['node_modules/.bin', ...['.venv', 'venv'].map((v) => `${v}/${WINDOWS ? 'Scripts' : 'bin'}`), 'vendor/bin'].map((d) => path.join(p, d)));

export function acha(nome, pastas) {
  // No Windows, o arquivo sem extensão ao lado do .cmd é para o sh e não roda.
  const exts = !WINDOWS || /\.(exe|com|bat|cmd)$/i.test(nome) ? [''] : ['.exe', '.com', '.cmd', '.bat'];
  for (const p of path.isAbsolute(nome) ? [''] : pastas) {
    for (const e of exts) {
      const alvo = p ? path.join(p, nome + e) : nome + e;
      if (!existe(alvo)) continue;
      if (!WINDOWS) try { fs.accessSync(alvo, fs.constants.X_OK); } catch { continue; }
      return alvo;
    }
  }
  return null;
}

/** O servidor a usar: o instalado na máquina e, na falta dele, o que veio com o projeto. { programa, args, doProjeto } ou null. */
export function procuraServidor(linguagem, raiz, { env = process.env, base = raizDoCaminho(raiz) } = {}) {
  const servem = linguagem.servidores.filter((s) => !s.serve || s.serve(raiz) || (raiz !== base && s.serve(base)));
  const [maquina, projeto] = [doSistema(env), doProjeto(raiz, base)];
  for (const pastas of [null, maquina, projeto]) {
    for (const s of servem) {
      if (Boolean(s.soDoProjeto) !== (pastas === null)) continue;
      const [nome, ...args] = s.comando;
      const programa = acha(nome, pastas ?? projeto);
      if (programa) return { programa, args, doProjeto: dentro(programa, base) || projeto.some((p) => programa.startsWith(p + path.sep)) };
    }
  }
  return null;
}

/** Quantos arquivos de cada extensão há por perto. Para em `maximo` entradas: basta para saber em que linguagens é o projeto. */
export function extensoesDoProjeto(base = process.cwd(), maximo = 3000) {
  const conta = new Map();
  const pula = new Set(ignoradas());
  let vistas = 0;
  for (const fila = [base]; fila.length && vistas < maximo;) {
    const pasta = fila.shift();
    let itens;
    try { itens = fs.readdirSync(pasta, { withFileTypes: true }); } catch { continue; }
    for (const e of itens) {
      if (++vistas > maximo) break;
      if (e.isDirectory()) { if (!pula.has(e.name) && !e.name.startsWith('.')) fila.push(path.join(pasta, e.name)); }
      else { const x = path.extname(e.name).toLowerCase(); conta.set(x, (conta.get(x) ?? 0) + 1); }
    }
  }
  return conta;
}

/** As linguagens deste projeto que a tabela conhece, da mais usada para a menos. Sem `base`, contam também as pastas acrescentadas. */
export function linguagensDoProjeto(lista, base) {
  const conta = new Map();
  for (const b of base ? [base] : [process.cwd(), ...pastas().map((p) => p.pasta)]) for (const [e, n] of extensoesDoProjeto(b)) { const l = porExtensao(lista, `x${e}`); if (l && e) conta.set(l, (conta.get(l) ?? 0) + n); }
  return [...conta].sort((a, b) => b[1] - a[1]).map(([l, arquivos]) => ({ linguagem: l, arquivos }));
}
