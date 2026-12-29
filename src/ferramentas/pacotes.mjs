// Que pacotes novos um comando instalaria, e de quais o nome pode ser perguntado ao registro público.
// Na dúvida (opção desconhecida, variável, registro da empresa), o nome fica de fora: trabalho normal não pode parar, e nome interno não sai daqui.
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { programas } from './lexico.mjs';

const lista = (s) => s.split(' ');
// Por gerenciador: opções que levam um valor, e as que não levam. A que não está aqui torna duvidosa a palavra seguinte, que não é conferida.
const NODE = {
  valor: lista('--registry --prefix -C --dir --cwd -w --workspace --filter -F --tag --omit --include --loglevel --cache --userconfig --globalconfig --install-strategy --cpu --os --libc --otp --node-linker --network-concurrency --fetch-timeout --fetch-retries --store-dir --modules-folder --cache-folder --virtual-store-dir --reporter --save-prefix --backend --config -c --allow-build --before --script-shell --public-hoist-pattern'),
  sem: lista('-g --global -D --save-dev --dev -d --development -P --save-prod -O --save-optional --optional -E --save-exact --exact -T --tilde --caret --save-peer --save-bundle -B --peer -S --save --no-save --force -f --legacy-peer-deps --strict-peer-deps --no-audit --audit --no-fund --fund --silent -s --quiet -q --verbose --ignore-scripts --no-optional --no-package-lock --package-lock-only --prefer-offline --prefer-online --offline --frozen-lockfile --no-frozen-lockfile -W -w --workspace-root --ignore-workspace --ignore-workspace-root-check -y --yes --production --prod --no-progress --progress --no-bin-links --no-lockfile --pure-lockfile --non-interactive --ignore-engines --ignore-platform --workspaces -ws --dry-run --no-strict-peer-dependencies --shamefully-hoist --recursive -r --json --color --no-color --install-links --trust --cached -i --interactive --save-catalog --lockfile-only'),
};
const PNPM = { valor: NODE.valor.filter((x) => x !== '-w'), sem: NODE.sem }; // ali o -w é "na raiz", sem valor
const NPX = { valor: [...NODE.valor, '-p', '--package'], sem: [...NODE.sem.filter((x) => x !== '-p'), '--bun', '--no-install', '--no', '-n', '--shell-mode'] };
const PIP = {
  valor: lista('-r --requirement --requirements -c --constraint --constraints -e --editable -t --target --platform --python-version --implementation --abi --root --prefix --src --upgrade-strategy --no-binary --only-binary --progress-bar -C --config-settings --config-setting --global-option --hash --report --cache-dir --proxy --timeout --retries --trusted-host --cert --client-cert --log --exists-action --python -p --use-feature --use-deprecated --group --keyring-provider --root-user-action -i --index-url --extra-index-url --index --default-index -f --find-links --optional --extra --package --directory --project --from --with --with-requirements --with-editable --source -G -P --platforms --suffix --pip-args --spec --upgrade-package --refresh-package --no-binary-package --exclude-newer --link-mode --resolution --prerelease --index-strategy --color --config-file --allow-insecure-host --tag --branch --rev --marker -m --bounds --env-file --only-group --no-group'),
  sem: lista('-U --upgrade --user --force-reinstall --no-deps --no-cache-dir --no-cache -q --quiet -v --verbose --pre --break-system-packages --ignore-installed -I --no-build-isolation --use-pep517 --dry-run --no-warn-script-location --no-input --require-virtualenv --isolated --disable-pip-version-check --no-python-version-warning --require-hashes --no-index --compile --no-compile --no-clean --prefer-binary --system --active --no-sync --locked --frozen --dev -D --editable-mode --workspace --no-workspace --raw --lock --allow-prereleases -n --no-interaction --force -f --include-deps --system-site-packages --isolated --offline --native-tls --script -s --no-project --exact --reinstall --refresh --no-config --no-progress'),
};
const CARGO = {
  valor: lista('-F --features --rename --path --git --branch --tag --rev --registry --index -p --package --manifest-path --target --root --version --vers --bin --example --profile -j --jobs -Z --color --config --target-dir --base -C --message-format --lockfile-path'),
  sem: lista('--dev --build --optional --no-optional --default-features --no-default-features --dry-run --public --no-public -v --verbose -vv -q --quiet --locked --frozen --offline -f --force --debug --bins --examples --all-features --no-track --keep-going --list --ignore-rust-version'),
};
const GEM = {
  valor: lista('-v --version -i --install-dir -n --bindir -s --source --platform -P --trust-policy -g --file --build-root --without -p --http-proxy --config-file -r --require --group --git --path --branch --ref --github --glob'),
  sem: lista('--no-document --no-doc -N --user-install --no-user-install --force -f --no-force --pre --prerelease --conservative -q --quiet -V --verbose --no-verbose --silent --local -l --both -b --remote -r --clear-sources -u --update-sources -w --wrappers -E --env-shebang --no-ri --no-rdoc --development --lock --skip-install --optimistic --strict --quiet'),
};
const GO = { valor: lista('-modfile -mod -tags -ldflags -gcflags -p -C -o -pkgdir -asmflags -overlay -toolexec -buildmode -compiler'), sem: lista('-u -t -v -x -n -a -d -tool -race -trimpath -work -modcacherw -u=patch') };
const DOTNET = {
  valor: lista('-v --version -f --framework -s --source --add-source --package-directory --project --tool-path --configfile --tool-manifest --verbosity --arch -a --file'),
  sem: lista('-n --no-restore --interactive --prerelease -g --global --local --create-manifest-if-needed --allow-downgrade --ignore-failed-sources --no-cache --disable-parallel --no-http-cache --allow-roll-forward'),
};
const COMPOSER = {
  valor: lista('-d --working-dir --prefer-install --ignore-platform-req --apcu-autoloader-prefix --fixed-version'),
  sem: lista('--dev --dry-run --prefer-source --prefer-dist --fixed --no-suggest --no-progress --no-update --no-install --no-audit --update-no-dev -w --update-with-dependencies -W --update-with-all-dependencies --with-dependencies --with-all-dependencies --ignore-platform-reqs --prefer-stable --prefer-lowest -m --minimal-changes --sort-packages -o --optimize-autoloader -a --classmap-authoritative --apcu-autoloader -n --no-interaction -q --quiet -v -vv -vvv --verbose --no-plugins --no-scripts --no-cache --ansi --no-ansi --profile'),
};

/** Separa as palavras das opções. `para`: a primeira palavra solta encerra (npx: o resto é do programa). */
function abre(args, { valor, sem }, para = false) {
  const soltos = [];
  const opcoes = new Map();
  const guarda = (nome, v) => opcoes.set(nome, [...(opcoes.get(nome) ?? []), v]);
  for (let i = 0; i < args.length; i++) {
    const a = args[i];
    if (a.t === '--' && a.certa) { soltos.push(...args.slice(i + 1, para ? i + 2 : undefined)); break; }
    if (!a.t.startsWith('-') || a.t === '-') { soltos.push(a); if (para) break; continue; }
    const igual = a.t.indexOf('=');
    const nome = igual > 0 ? a.t.slice(0, igual) : a.t;
    if (igual > 0) { guarda(nome, { ...a, t: a.t.slice(igual + 1) }); continue; }
    const juntas = !nome.startsWith('--') && nome.length > 2 && [...nome.slice(1)].every((c) => sem.includes(`-${c}`)); // -Dg
    if (sem.includes(nome) && !valor.includes(nome)) { guarda(nome, null); continue; }
    if (juntas) { for (const c of nome.slice(1)) guarda(`-${c}`, null); continue; }
    const proxima = args[i + 1];
    if (valor.includes(nome)) { if (proxima) { guarda(nome, proxima); i++; } continue; }
    guarda(nome, null);
    if (proxima && !proxima.t.startsWith('-')) i++; // não sabemos se é o valor dela ou um pacote
  }
  return { soltos, opcoes, tem: (...ns) => ns.some((n) => opcoes.has(n)), todos: (...ns) => ns.flatMap((n) => opcoes.get(n) ?? []).filter(Boolean) };
}

const letra = (c) => (c >= 'a' && c <= 'z') || (c >= 'A' && c <= 'Z') || (c >= '0' && c <= '9');
/** Nome que um registro aceitaria: começa por letra ou número e só tem letras, números e `mais`. */
const nomeValido = (n, mais = '-_.') => n.length > 0 && n.length <= 214 && letra(n[0]) && [...n].every((c) => letra(c) || mais.includes(c));
const ehCaminho = (t) => t.startsWith('.') || t.startsWith('/') || t.startsWith('\\') || t.startsWith('~') || (t[1] === ':' && letra(t[0])) || t.includes('\\') || t.includes('://');

function doNpm(t) {
  if (ehCaminho(t)) return null;
  const escopo = t.startsWith('@');
  const arroba = t.indexOf('@', 1);
  let nome = arroba > 0 ? t.slice(0, arroba) : t;
  let versao = arroba > 0 ? t.slice(arroba + 1) : '';
  if (versao.startsWith('npm:')) return doNpm(versao.slice(4)); // apelido@npm:nome@versão
  if (nome.includes(':') || versao.includes(':') || versao.includes('/')) return null; // github:, file:, workspace:, git+ssh
  const partes = nome.split('/');
  if (partes.length !== (escopo ? 2 : 1) || !nomeValido(partes.at(-1), '-_.~') || (escopo && !nomeValido(partes[0].slice(1), '-_.~'))) return null; // dono/repo é do GitHub
  if (!escopo && (nome.endsWith('.tgz') || nome.endsWith('.tar.gz') || nome.endsWith('.tar'))) return null;
  if (!versao || versao === 'latest') versao = '';
  return { eco: 'npm', nome, versao: [...versao].every((c) => letra(c) || '.-+'.includes(c)) ? versao : '' };
}
/** npm create vite -> create-vite; @escopo/x -> @escopo/create-x. */
function criador(t) {
  const p = doNpm(t);
  if (!p) return t.startsWith('@') && nomeValido(t.slice(1).split('@')[0], '-_.~') ? { eco: 'npm', nome: `@${t.slice(1).split('@')[0]}/create`, versao: '' } : null;
  const [a, b] = p.nome.split('/');
  return { ...p, nome: b ? `${a}/create-${b}` : `create-${a}` };
}
function doPip(t) {
  if (t.includes(' @ ') || t.includes('/') || ehCaminho(t)) return null;
  let f = 0;
  while (f < t.length && (letra(t[f]) || '-_.'.includes(t[f]))) f++;
  const nome = t.slice(0, f);
  const resto = t.slice(f).trimStart();
  if (!nomeValido(nome) || (resto && !'[=<>!~;@^'.includes(resto[0])) || ['.whl', '.zip', '.gz', '.txt', '.toml'].some((x) => nome.endsWith(x))) return null;
  const canonico = nome.toLowerCase().replace(/[-_.]+/g, '-');
  return ['pip', 'setuptools', 'wheel'].includes(canonico) ? null : { eco: 'pypi', nome: canonico, versao: '' };
}
const doCargo = (t) => { const [nome, versao = ''] = t.split('@'); return !ehCaminho(t) && nomeValido(nome, '-_') ? { eco: 'crates', nome, versao } : null; };
const daGem = (t) => { const [nome, versao = ''] = t.split(':'); return !ehCaminho(t) && !nome.endsWith('.gem') && nomeValido(nome) ? { eco: 'gems', nome, versao } : null; };
const doGo = (t) => {
  const [nome, versao = ''] = t.split('@');
  const [casa] = nome.split('/');
  return !ehCaminho(t) && casa.includes('.') && nome.includes('/') && !nome.includes('...') && nomeValido(nome, '-_./~') ? { eco: 'go', nome, versao } : null; // sem ponto na primeira parte, é da biblioteca padrão
};
const doNuget = (t) => { const [nome, versao = ''] = t.split('@'); return !ehCaminho(t) && nomeValido(nome) ? { eco: 'nuget', nome, versao } : null; };
const doComposer = (t) => { const [nome, versao = ''] = t.split(/[:=\s]/); const ps = nome.split('/'); return !ehCaminho(t) && ps.length === 2 && ps.every((p) => nomeValido(p)) ? { eco: 'composer', nome: nome.toLowerCase(), versao } : null; };

const PYTHONS = new Set(['python', 'python3', 'py', 'pypy', 'pypy3']);
const ehPython = (n) => PYTHONS.has(n) || (n.startsWith('python3.') && !Number.isNaN(Number(n.slice(8))));
const ehPip = (n) => n === 'pip' || n === 'pip3' || (n.startsWith('pip3.') && !Number.isNaN(Number(n.slice(5))));

/** O que um programa instala: { itens, registro: [endereços dados no comando], pasta: a de -C ou --prefix, local: basta existir na máquina }. */
function lidos(nome, args) {
  const t0 = args.find((a) => !a.t.startsWith('-'))?.t;
  const sobra = (soltos, le, n = 1) => soltos.slice(n).filter((a) => a.certa && !a.globs?.length).map((a) => le(a.t)).filter(Boolean);
  const doNode = (o, itens, extra) => ({ itens, registro: o.todos('--registry'), pasta: o.todos('-C', '--dir', '--cwd', '--prefix')[0], ...extra });
  const executa = (resto) => { // npx [-p pacote] programa argumentos
    const o = abre(resto, NPX, true);
    if (o.tem('--no-install', '--no')) return null;
    const dito = o.todos('-p', '--package');
    if (dito.length) return doNode(o, dito.filter((a) => a.certa).map((a) => doNpm(a.t)).filter(Boolean));
    if (o.tem('-c', '--call', '--shell-mode', '-w', '--workspace', '--workspaces', '-ws')) return null; // o programa pode ser de um pacote do workspace
    return doNode(o, sobra(o.soltos, doNpm, 0), { local: true });
  };
  switch (nome) {
    case 'npx': case 'bunx': case 'pnpx': return executa(args);
    case 'npm': case 'pnpm': case 'yarn': case 'bun': {
      const o = abre(args, nome === 'npm' ? NODE : PNPM);
      let { soltos } = o;
      if (nome === 'yarn' && t0 === 'workspace') soltos = soltos.slice(2);
      if (nome === 'yarn' && soltos[0]?.t === 'global') soltos = soltos.slice(1);
      const acao = soltos[0]?.t;
      if (!acao) return null;
      if (['dlx', 'exec', 'x'].includes(acao) && !(acao === 'exec' && nome !== 'npm') && !(acao === 'x' && !['npm', 'bun'].includes(nome))) return executa(args.slice(args.findIndex((a) => a.t === acao) + 1));
      if (acao === 'create' || (nome === 'npm' && (acao === 'init' || acao === 'innit'))) {
        const quem = soltos[1];
        return quem?.certa ? doNode(o, [criador(quem.t)].filter(Boolean)) : null;
      }
      const instala = { npm: ['install', 'i', 'in', 'ins', 'inst', 'insta', 'instal', 'isnt', 'isnta', 'isntal', 'isntall', 'add'], pnpm: ['add', 'install', 'i'], yarn: ['add'], bun: ['add', 'a', 'install', 'i'] }[nome];
      return instala.includes(acao) ? doNode(o, sobra(soltos, doNpm)) : null;
    }
    case 'uvx': case 'pipx': case 'uv': case 'poetry': case 'pipenv': {
      const o = abre(args, PIP, false);
      const ps = o.soltos.map((a) => a.t);
      const registro = o.todos('-i', '--index-url', '--extra-index-url', '--index', '--default-index', '--source');
      const de = (itens) => ({ itens, registro, pasta: o.todos('--directory', '--project')[0] });
      const com = o.todos('--with', '--from', '--spec').flatMap((a) => a.t.split(',').map((x) => doPip(x.trim()))).filter(Boolean);
      const primeiro = (resto) => { const p = abre(resto, PIP, true); return p.tem('--from', '--spec') ? [] : sobra(p.soltos, doPip, 0); };
      const depoisDe = (palavra) => args.slice(args.findIndex((a) => a.t === palavra) + 1);
      if (nome === 'uvx') return de([...com, ...primeiro(args)]);
      if (nome === 'pipx') return ps[0] === 'install' ? de(sobra(o.soltos, doPip)) : ps[0] === 'run' ? de([...com, ...primeiro(depoisDe('run'))]) : null;
      if (nome === 'pipenv') return ps[0] === 'install' ? de(sobra(o.soltos, doPip)) : null;
      if (ps[0] === 'add') return o.tem('--git', '--editable', '-e') ? null : de(sobra(o.soltos, doPip));
      if (nome === 'poetry') return null;
      if (ps[0] === 'pip' && ps[1] === 'install') return de(sobra(o.soltos, doPip, 2));
      if (ps[0] === 'tool' && ps[1] === 'install') return de([...com, ...sobra(o.soltos, doPip, 2)]);
      if (ps[0] === 'tool' && ps[1] === 'run') return de([...com, ...primeiro(depoisDe('run'))]);
      return ps[0] === 'run' && com.length ? de(com) : null;
    }
    case 'cargo': {
      const o = abre(args.filter((a) => !a.t.startsWith('+')), CARGO);
      if (!['add', 'install'].includes(o.soltos[0]?.t) || o.tem('--path', '--git', '--registry', '--index', '--list')) return null;
      return { itens: sobra(o.soltos, doCargo), registro: [] };
    }
    case 'gem': case 'bundle': case 'bundler': {
      const o = abre(args, GEM);
      if (!(nome === 'gem' ? ['install', 'i'] : ['add']).includes(o.soltos[0]?.t) || o.tem('--local', '-l', '--git', '--path', '--github')) return null;
      return { itens: sobra(o.soltos, daGem), registro: o.todos('-s', '--source') };
    }
    case 'go': {
      const o = abre(args, GO);
      return ['get', 'install'].includes(o.soltos[0]?.t) ? { itens: sobra(o.soltos, doGo).filter((p) => p.versao !== 'none'), registro: [] } : null;
    }
    case 'dotnet': {
      const o = abre(args, DOTNET);
      const ps = o.soltos.map((a) => a.t);
      const i = ps[0] === 'add' ? ps.indexOf('package', 1) : (ps[0] === 'package' && ps[1] === 'add') || (ps[0] === 'tool' && ['install', 'exec'].includes(ps[1])) ? 1 : -1;
      return i > 0 ? { itens: sobra(o.soltos.slice(0, i + 2), doNuget, i + 1), registro: o.todos('-s', '--source', '--add-source', '--configfile') } : null;
    }
    case 'composer': {
      const o = abre(args, COMPOSER);
      const soltos = o.soltos[0]?.t === 'global' ? o.soltos.slice(1) : o.soltos;
      return ['require', 'req'].includes(soltos[0]?.t) ? { itens: sobra(soltos, doComposer), registro: [], pasta: o.todos('-d', '--working-dir')[0] } : null;
    }
    default: {
      const pip = ehPip(nome) ? args : ehPython(nome) ? (() => { const i = args.findIndex((a) => a.t === '-m'); return i >= 0 && args[i + 1]?.t === 'pip' ? args.slice(i + 2) : null; })() : null;
      if (!pip) return null;
      const o = abre(pip, PIP);
      return o.soltos[0]?.t === 'install' && !o.tem('--no-index') ? { itens: sobra(o.soltos, doPip), registro: o.todos('-i', '--index-url', '--extra-index-url') } : null;
    }
  }
}

// ---------- o que é da empresa ----------

const le = (p) => { try { return fs.statSync(p).size < 1e6 ? fs.readFileSync(p, 'utf8') : ''; } catch { return ''; } };
const json = (p) => { try { return JSON.parse(le(p)); } catch { return {}; } };
/** A pasta e as de cima, até a raiz do disco. */
function acima(pasta) { const ps = []; for (let p = path.resolve(pasta); ; p = path.dirname(p)) { ps.push(p); if (path.dirname(p) === p) return ps; } }
const casaDe = (u) => { try { return new URL(u).hostname.toLowerCase(); } catch { return '?'; } }; // o que não é endereço (variável, caminho) conta como particular
const PUBLICOS = { npm: ['registry.npmjs.org', 'registry.yarnpkg.com'], pypi: ['pypi.org', 'files.pythonhosted.org', 'pypi.python.org'], gems: ['rubygems.org', 'index.rubygems.org'], nuget: ['api.nuget.org', 'www.nuget.org', 'nuget.org'], crates: [], go: ['proxy.golang.org'], composer: ['repo.packagist.org', 'packagist.org'] };
const publico = (eco, u) => PUBLICOS[eco].includes(casaDe(String(u).trim().replace(/^["']|["']$/g, '').replace(/^sparse\+/, '')));
/** Linhas `chave = valor` de .npmrc, pip.conf, .gemrc e parecidos. */
const pares = (texto, sinal = '=') => texto.split('\n').map((l) => l.trim()).filter((l) => l && !l.startsWith('#') && !l.startsWith(';')).map((l) => { const i = l.indexOf(sinal); return i < 0 ? [l, ''] : [l.slice(0, i).trim(), l.slice(i + 1).trim()]; });

/** Nomes que o próprio projeto define: os pacotes do workspace nunca saem daqui. */
function doWorkspace(pastas) {
  const nomes = new Set();
  for (const p of pastas) {
    const pkg = json(path.join(p, 'package.json'));
    if (pkg.name) nomes.add(pkg.name);
    const deles = [Array.isArray(pkg.workspaces) ? pkg.workspaces : pkg.workspaces?.packages ?? [],
      pares(le(path.join(p, 'pnpm-workspace.yaml')), '\0').map(([l]) => l).filter((l) => l.startsWith('- ')).map((l) => l.slice(2).trim().replace(/^["']|["']$/g, ''))].flat().filter((g) => typeof g === 'string' && !g.startsWith('!'));
    if (!deles.length) continue;
    try { for (const f of fs.globSync(deles.map((g) => `${g}/package.json`), { cwd: p, exclude: (d) => (d.name ?? d) === 'node_modules' })) nomes.add(json(path.join(p, f)).name); } catch { /* padrão estranho */ }
  }
  return nomes;
}

const semTraco = (n) => n.toLowerCase().replaceAll('_', '-'); // no Cargo os dois são o mesmo nome
/** O mesmo para um arquivo TOML: as linhas com a seção em que estão, [seção, chave, valor], e as pastas de `members` de uma seção. */
function linhasDoToml(texto) {
  let secao = '';
  return pares(texto).flatMap(([k, v]) => { if (k.startsWith('[') && k.endsWith(']') && !v) { secao = k.replace(/^\[+|\]+$/g, ''); return [[secao, '', '']]; } return [[secao, k.replace(/["']/g, ''), v]]; });
}
const membros = (texto, secao) => {
  const i = texto.indexOf(`[${secao}]`);
  const lista = i < 0 ? null : /\n\s*members\s*=\s*\[([^\]]*)\]/.exec(texto.slice(i).split(/\n\s*\[(?=[\w"[])/)[0]);
  return lista ? [...lista[1].matchAll(/["']([^"'\n]+)["']/g)].map((m) => m[1]) : [];
};
/** O `cargo add` e o `uv add` acham sozinhos um pacote do mesmo workspace, ou que o projeto já diz de onde vem: esse nome não é do registro público. */
function doTomlDaqui(pastas, { arquivo, workspace, nome, conhece, canonico }) {
  const nomes = new Set();
  const poe = (n) => { if (n) nomes.add(canonico(n)); };
  const doPacote = (t) => poe(linhasDoToml(t).find(([s, k]) => s === nome && k === 'name')?.[2].replace(/["']/g, '').replace(/#.*$/, '').trim());
  for (const p of pastas) {
    const t = le(path.join(p, arquivo));
    if (!t) continue;
    doPacote(t);
    for (const [s, k] of linhasDoToml(t)) poe(conhece(s, k));
    const deles = membros(t, workspace);
    if (deles.length) try { for (const f of fs.globSync(deles.map((g) => `${g}/${arquivo}`), { cwd: p })) doPacote(le(path.join(p, f))); } catch { /* padrão estranho */ }
  }
  return nomes;
}
const DAQUI = {
  npm: { nomes: doWorkspace, canonico: (n) => n },
  crates: { canonico: semTraco, nomes: (pastas) => doTomlDaqui(pastas, { arquivo: 'Cargo.toml', workspace: 'workspace', nome: 'package', canonico: semTraco,
    conhece: (s, k) => (s.endsWith('dependencies') ? k.split('.')[0].trim() : s.includes('dependencies.') ? s.slice(s.lastIndexOf('dependencies.') + 13) : '') }) },
  pypi: { canonico: (n) => doPip(n)?.nome ?? n, nomes: (pastas) => doTomlDaqui(pastas, { arquivo: 'pyproject.toml', workspace: 'tool.uv.workspace', nome: 'project', canonico: (n) => doPip(n)?.nome ?? n,
    conhece: (s, k) => (s === 'tool.uv.sources' ? k : '') }) },
};

const AMBIENTE = {
  npm: ['npm_config_registry', 'yarn_npm_registry_server', 'yarn_registry', 'bun_config_registry'],
  pypi: ['pip_index_url', 'pip_extra_index_url', 'uv_index_url', 'uv_default_index', 'uv_index', 'uv_extra_index_url', 'pipenv_pypi_mirror'],
  crates: ['cargo_registry_default'], gems: [], nuget: [], composer: [], go: [],
};

/** Diz se o nome pode ser perguntado ao registro público. Falso se a configuração aponta para outro lugar. */
function podePerguntar(eco, pasta, env) {
  const lar = os.homedir();
  const dito = (n) => { const k = Object.keys(env).find((x) => x.toLowerCase() === n); return k === undefined ? '' : env[k]; };
  if (AMBIENTE[eco].some((n) => dito(n) && !String(dito(n)).split(' ').every((u) => publico(eco, u)))) return () => false;
  const pastas = acima(pasta);
  const tudo = (nomes, extras = []) => [...pastas.flatMap((p) => nomes.map((n) => path.join(p, n))), ...extras].map(le).filter(Boolean);
  if (eco === 'npm') {
    const linhas = tudo(['.npmrc'], [dito('npm_config_userconfig') || path.join(lar, '.npmrc'), path.join(process.env.APPDATA ?? path.join(lar, '.config'), 'pnpm', 'rc')]).flatMap((t) => pares(t));
    const outros = tudo(['.yarnrc.yml', '.yarnrc', 'bunfig.toml'], ['.yarnrc.yml', '.yarnrc', '.bunfig.toml'].map((n) => path.join(lar, n)));
    // ponytail: destes três só olhamos se citam um registro; quem usa um fica sem a conferência.
    if (outros.some((t) => t.split('\n').some((l) => { const x = l.trim(); return (x.startsWith('npmRegistryServer') || x.startsWith('registry') || x.startsWith('npmScopes')) && !PUBLICOS.npm.some((h) => x.includes(h)); }) || t.includes('[install.scopes]'))) return () => false;
    const geral = linhas.filter(([k]) => k === 'registry');
    const daqui = pastas.flatMap((p) => { const x = json(path.join(p, 'package.json')).publishConfig; return x?.registry ? [x.registry] : []; });
    const entrou = linhas.some(([k]) => k.includes(':_auth') || k === '_authToken');
    return (p) => {
      const escopo = p.nome.startsWith('@') ? p.nome.split('/')[0] : null;
      const dele = escopo ? linhas.filter(([k]) => k === `${escopo}:registry`) : [];
      p.talvezPrivado = Boolean(escopo && (entrou || daqui.length)); // no npm, pacote privado também responde 404
      return (dele.length ? dele : geral).every(([, u]) => publico('npm', u));
    };
  }
  if (eco === 'pypi') {
    const conf = tudo([], [path.join(lar, '.pip', 'pip.conf'), path.join(lar, 'pip', 'pip.ini'), path.join(lar, '.config', 'pip', 'pip.conf'), path.join(lar, 'Library', 'Application Support', 'pip', 'pip.conf'), '/etc/pip.conf', path.join(process.env.APPDATA ?? lar, 'pip', 'pip.ini'), path.join(process.env.PROGRAMDATA ?? lar, 'pip', 'pip.ini'), dito('pip_config_file'),
      ...[dito('virtual_env'), path.join(pasta, '.venv'), path.join(pasta, 'venv')].filter(Boolean).flatMap((v) => [path.join(v, 'pip.conf'), path.join(v, 'pip.ini')])].filter(Boolean));
    if (conf.flatMap((t) => pares(t)).some(([k, v]) => ['index-url', 'extra-index-url', 'index_url', 'extra_index_url', 'find-links'].includes(k) && !(v && v.split(' ').every((u) => publico('pypi', u))))) return () => false;
    const toml = tudo(['pyproject.toml', 'uv.toml', 'Pipfile'], [path.join(lar, '.config', 'uv', 'uv.toml'), path.join(process.env.APPDATA ?? lar, 'uv', 'uv.toml')]);
    if (toml.some((t) => ['tool.uv.index', 'tool.poetry.source', '[[index]]', 'index-url', '[[source]]'].some((x) => t.includes(x)) && !(t.includes('[[source]]') && t.split('\n').filter((l) => l.trim().startsWith('url')).every((l) => l.includes('pypi.org'))))) return () => false;
    const proprios = new Set(tudo(['pyproject.toml']).flatMap((t) => pares(t)).filter(([k]) => k === 'name').map(([, v]) => doPip(v.replace(/["']/g, ''))?.nome));
    return (p) => !proprios.has(p.nome);
  }
  if (eco === 'crates') {
    const conf = tudo([path.join('.cargo', 'config.toml'), path.join('.cargo', 'config')], [path.join(dito('cargo_home') || path.join(lar, '.cargo'), 'config.toml')]);
    if (conf.some((t) => t.includes('replace-with') || pares(t).some(([k], i, ls) => k === 'default' && ls.slice(0, i).findLast(([x]) => x.startsWith('['))?.[0] === '[registry]'))) return () => false;
    return () => true;
  }
  if (eco === 'gems') return tudo(['Gemfile'], [path.join(lar, '.gemrc')]).some((t) => t.split('\n').some((l) => { const x = l.trim(); return (x.startsWith('source') || x.startsWith('- http')) && x.includes('://') && !x.includes('://rubygems.org'); })) ? () => false : () => true;
  if (eco === 'nuget') { // os endereços dos <add key="..." value="..."/>
    const conf = tudo(['NuGet.Config', 'nuget.config', 'NuGet.config'], [path.join(process.env.APPDATA ?? path.join(lar, '.nuget'), 'NuGet', 'NuGet.Config')]);
    return conf.some((t) => t.split('"').some((x) => x.startsWith('http') && !publico('nuget', x) && !x.includes('schemas.microsoft.com'))) ? () => false : () => true;
  }
  if (eco === 'go') {
    const guardado = pares(le(path.join(process.env.APPDATA ?? path.join(lar, '.config'), 'go', 'env')));
    const v = (n) => dito(n.toLowerCase()) || (guardado.find(([k]) => k === n)?.[1] ?? '');
    const proxy = v('GOPROXY');
    if (proxy && proxy.split(/[,|]/)[0] !== 'https://proxy.golang.org') return () => false;
    const deles = [v('GOPRIVATE'), v('GONOPROXY')].join(',').split(',').map((x) => x.trim()).filter(Boolean);
    const meus = tudo(['go.mod']).flatMap((t) => t.split('\n').filter((l) => l.startsWith('module ')).map((l) => l.slice(7).trim()));
    // Os padrões do GOPRIVATE valem para o começo do caminho, com o mesmo número de partes.
    return (p) => !deles.some((g) => path.posix.matchesGlob(p.nome.split('/').slice(0, g.split('/').length).join('/'), g)) && !meus.some((m) => p.nome === m || p.nome.startsWith(`${m}/`));
  }
  return tudo(['composer.json'], [path.join(lar, '.composer', 'config.json'), path.join(lar, '.config', 'composer', 'config.json')]).some((t) => t.includes('"repositories"')) ? () => false : () => true;
}

/** [{ eco, nome }] do que o comando instala pelo nome, de qualquer registro (/rules). O npx e parecidos só rodam o pacote: não contam. O que o package.json já tem sai aqui; os outros manifestos, quem chama confere. */
export const instalados = (comando, sh, pasta = process.cwd()) => programas(comando, sh).flatMap((p) => { const r = p.nome && lidos(p.nome, p.args); return r && !r.local ? r.itens.filter((x) => !jaTem(x, pasta)).map(({ eco, nome }) => ({ eco, nome })) : []; });

/** Já faz parte do projeto, ou da máquina no caso do npx: não é novidade. */
function jaTem(p, pasta, local) {
  if (p.eco !== 'npm') return false;
  const curto = p.nome.split('/').pop();
  if (local) {
    const dirs = [...acima(pasta).map((d) => path.join(d, 'node_modules', '.bin')), path.dirname(process.execPath), ...(process.env.APPDATA ? [path.join(process.env.APPDATA, 'npm')] : [])];
    if (dirs.some((d) => ['', '.cmd'].some((x) => fs.existsSync(path.join(d, curto + x))))) return true;
  }
  return acima(pasta).some((d) => {
    const pkg = json(path.join(d, 'package.json'));
    return ['dependencies', 'devDependencies', 'optionalDependencies', 'peerDependencies'].some((k) => Object.hasOwn(pkg[k] ?? {}, p.nome)) || fs.existsSync(path.join(d, 'node_modules', p.nome, 'package.json'));
  });
}

/**
 * Os pacotes novos que o comando instala e que dá para conferir no registro público: [{ eco, nome, versao, talvezPrivado }].
 * Instalação pelo lockfile (npm ci, npm install) não tem nomes, e por isso nunca aparece aqui.
 */
export function pacotesDe(comando, sh, pasta = process.cwd(), env = process.env) {
  const achados = new Map();
  const minusculo = comando.toLowerCase();
  if (sh !== 'bash' && Object.values(AMBIENTE).flat().some((n) => minusculo.includes(`$env:${n}`))) return [];
  for (const p of programas(comando, sh)) {
    if (['cd', 'chdir', 'pushd', 'set-location', 'sl', 'push-location'].includes(p.nome)) {
      const para = p.args.filter((a) => !a.t.startsWith('-') && a.t.toLowerCase() !== '/d');
      pasta = pasta && para.length === 1 && para[0].certa && !para[0].globs?.length ? path.resolve(pasta, para[0].til ? path.join(os.homedir(), para[0].t.slice(1)) : para[0].t) : null;
      continue;
    }
    if (!pasta) return []; // não sabemos que configuração vale lá
    if (!p.nome) { if (Object.keys(p.env).length) env = { ...env, ...Object.fromEntries(Object.entries(p.env).map(([k, v]) => [k, v.t])) }; continue; }
    const r = lidos(p.nome, p.args);
    if (!r?.itens.length) continue;
    const { eco } = r.itens[0];
    if (r.registro?.some((u) => !u.certa || !publico(eco, u.t)) || (r.pasta && !r.pasta.certa)) continue;
    const onde = path.resolve(pasta, r.pasta?.t ?? '.');
    const pode = podePerguntar(eco, onde, { ...env, ...Object.fromEntries(Object.entries(p.env).map(([k, v]) => [k, v.t])) });
    const { nomes, canonico } = DAQUI[eco] ?? { nomes: () => new Set(), canonico: (n) => n };
    const nossos = nomes(acima(onde));
    for (const x of r.itens) if (!nossos.has(canonico(x.nome)) && !jaTem(x, onde, r.local && !x.versao) && pode(x)) achados.set(`${x.eco}:${x.nome}@${x.versao}`, x);
  }
  return [...achados.values()].slice(0, 40);
}
