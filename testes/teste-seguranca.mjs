// Guarda dos pacotes (nomes que não existem, novos ou abandonados) e ensaio dos comandos que apagam. Nada aqui sai para a rede.
import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { after, beforeEach, test } from 'node:test';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';

const raiz = fs.realpathSync(fs.mkdtempSync(path.join(os.tmpdir(), 'newcodex-s-')));
process.env.USERPROFILE = process.env.HOME = path.join(raiz, 'casa');
process.env.APPDATA = path.join(raiz, 'casa', 'appdata');
for (const k of Object.keys(process.env)) if (/registry|index_url|goproxy|goprivate|virtual_env/i.test(k)) delete process.env[k];
const daqui = process.cwd();
after(() => { process.chdir(daqui); fs.rmSync(raiz, { recursive: true, force: true, maxRetries: 10, retryDelay: 300 }); });
globalThis.WebSocket = undefined;
const { PASTA, gravaJson } = await import('../src/provedores/auth.mjs');
const { Sessao } = await import('../src/agente/agente.mjs');
const { SHELL, shell } = await import('../src/ferramentas/ferramentas.mjs');
const { separa, programas } = await import('../src/ferramentas/lexico.mjs');
const { pacotesDe } = await import('../src/ferramentas/pacotes.mjs');
const { Guarda, guarda, julga } = await import('../src/ferramentas/registros.mjs');
const { ensaia, ensaiavel, relatorio } = await import('../src/ferramentas/ensaio.mjs');
assert.ok(PASTA.startsWith(raiz), 'o teste não pode tocar no login real');
const WINDOWS = process.platform === 'win32';

let n = 0;
beforeEach(() => {
  const p = path.join(raiz, `p${n++}`);
  fs.mkdirSync(p);
  process.chdir(p);
  fs.rmSync(path.join(PASTA, 'pacotes.json'), { force: true });
  Object.assign(guarda, { ligada: true, avisou: false }); guarda.aceitos.clear();
  gravaJson(path.join(PASTA, 'auth.json'), { client_id: 'c', access_token: 'a', refresh_token: 'r', expira: Date.now() + 3.6e6 });
});
const poe = (p, t = '') => { fs.mkdirSync(path.dirname(p), { recursive: true }); fs.writeFileSync(p, t); };

// ---------- o leitor de comandos ----------

const palavras = (t, sh = 'bash') => separa(t, sh).comandos.map((c) => c.palavras.map((p) => p.t));

test('leitor: aspas, escapes, emendas e redirecionamentos do Bash', () => {
  assert.deepEqual(palavras(`npm i "a b" 'c d' e\\ f # g\nls; pwd && x | y`), [['npm', 'i', 'a b', 'c d', 'e f'], ['ls'], ['pwd'], ['x'], ['y']]);
  assert.deepEqual(palavras('echo "npm install x; rm -rf y"'), [['echo', 'npm install x; rm -rf y']]);
  assert.deepEqual(palavras('pip install foo>=2 2>&1 >out.txt &>/dev/null'), [['pip', 'install', 'foo']]);
  assert.deepEqual(separa('a 2>e.log >>b', 'bash').comandos[0].redir.map((r) => [r.op, r.alvo.t]), [['>', 'e.log'], ['>>', 'b']]);
  assert.deepEqual(palavras('cat <<EOF > x\nnpm install y\nEOF\nls'), [['cat'], ['ls']]);
  assert.deepEqual(palavras('npm \\\n  install x'), [['npm', 'install', 'x']]);
  const v = separa('rm -rf "$X/a" $(npm i z) `ls`', 'bash');
  assert.equal(v.simples, false);
  assert.deepEqual(v.comandos.map((c) => c.palavras[0].t), ['npm', 'ls', 'rm']);
  assert.deepEqual(v.comandos[2].palavras.map((p) => p.certa), [true, true, false, false, false]);
  assert.equal(separa('for f in *; do rm $f; done', 'bash').simples, false);
  assert.equal(separa("echo 'aberta", 'bash').simples, false);
  assert.deepEqual(Object.keys(separa('A=1 B="2" npm i', 'bash').comandos[0].env), ['A', 'B']);
});

test('leitor: PowerShell', () => {
  assert.deepEqual(palavras("npm i 'it''s' \"a`\"b\" .\\x\\y a,b <# c #> # d", 'pwsh'), [['npm', 'i', "it's", 'a"b', '.\\x\\y', 'a', 'b']]);
  assert.deepEqual(palavras("& 'C:\\nodejs\\npm.cmd' install x `\n -D", 'powershell'), [['C:\\nodejs\\npm.cmd', 'install', 'x', '-D']]);
  assert.deepEqual(palavras('$r = npm install x 2>$null; if ($?) { npm i y }', 'pwsh').filter((p) => p[0] === 'npm'), [['npm', 'install', 'x'], ['npm', 'i', 'y']]);
  assert.deepEqual(palavras("@'\nnpm install z\n'@ | Set-Content a.txt", 'pwsh').at(-1), ['Set-Content', 'a.txt']);
  assert.equal(separa('Remove-Item a -Confirm:$false', 'pwsh').comandos[0].palavras.at(-1).certa, true);
  assert.equal(separa('Remove-Item $x', 'pwsh').comandos[0].palavras.at(-1).certa, false);
});

test('leitor: nunca trava nem lança, com qualquer texto', () => {
  const cs = `"'\`$(){}[]<>|&;#@\\ \n=~*?a1`;
  let x = 7;
  for (let i = 0; i < 4000; i++) {
    let t = '';
    for (let k = 0; k < 14; k++) { x = (x * 1103515245 + 12345) % 2147483648; t += cs[x % cs.length]; }
    for (const sh of ['bash', 'pwsh']) { programas(t, sh); pacotesDe(`npm i ${t}`, sh); ensaiavel(`rm ${t}`, { sh }); }
  }
});

test('leitor: abre sudo, env, bash -c, cmd /c e powershell -Command', () => {
  const nomes = (t, sh = 'bash') => programas(t, sh).map((p) => [p.nome, ...p.args.map((a) => a.t)].join(' '));
  assert.deepEqual(nomes('sudo -u x env A=1 /usr/bin/npm i y'), ['npm i y']);
  assert.deepEqual(nomes('bash -lc "cd a && npm i y"'), ['cd a', 'npm i y']);
  assert.deepEqual(nomes('cmd /c npm install x', 'powershell'), ['npm install x']);
  assert.deepEqual(nomes('powershell -NoProfile -Command "npm install x"', 'pwsh'), ['npm install x']);
});

// ---------- que pacotes um comando instala ----------

const quais = (t, sh = 'bash') => pacotesDe(t, sh).map((p) => `${p.eco}:${p.nome}${p.versao && `@${p.versao}`}`);

test('pacotes: cada gerenciador', () => {
  for (const [c, e] of [
    ['npm install left-pad @types/node@20.1.0 -D', ['npm:left-pad', 'npm:@types/node@20.1.0']],
    ['npm i --registry https://registry.npmjs.org x@latest', ['npm:x']],
    ['npm i meu@npm:outro@^2', ['npm:outro']],
    ['pnpm add -Dw a b && yarn workspace web add c && bun add d', ['npm:a', 'npm:b', 'npm:c', 'npm:d']],
    ['pnpm --filter web add a', ['npm:a']],
    ['npx -y criador --template react', ['npm:criador']],
    ['npx -p a -p b cmd arg', ['npm:a', 'npm:b']],
    ['npm exec --yes -- a b', ['npm:a']],
    ['pnpm dlx a b; yarn dlx c d; bunx e f', ['npm:a', 'npm:c', 'npm:e']],
    ['npm create vite@latest app -- --template vue', ['npm:create-vite']],
    ['npm init @escopo/app', ['npm:@escopo/create-app']],
    ['npm create @escopo', ['npm:@escopo/create']],
    ["pip install 'Requests[socks]>=2' flask==3 -U", ['pypi:requests', 'pypi:flask']],
    ['python3 -m pip install -r r.txt foo', ['pypi:foo']],
    ['uv add httpx --dev; uv pip install a; uvx ruff check .; poetry add b@^1; uv run --with c x.py', ['pypi:httpx', 'pypi:a', 'pypi:ruff', 'pypi:b', 'pypi:c']],
    ['cargo add serde --features derive && cargo install ripgrep@14.0.0', ['crates:serde', 'crates:ripgrep@14.0.0']],
    ['gem install rake -v 13; bundle add rails', ['gems:rake', 'gems:rails']],
    ['go get github.com/a/b@latest && go install golang.org/x/tools/cmd/goimports@v0.1.0', ['go:github.com/a/b@latest', 'go:golang.org/x/tools/cmd/goimports@v0.1.0']],
    ['dotnet add src/a.csproj package Serilog --version 3; dotnet tool install -g csharpier', ['nuget:Serilog', 'nuget:csharpier']],
    ['composer require monolog/monolog:^3 --dev', ['composer:monolog/monolog@^3']],
  ]) assert.deepEqual(quais(c), e, c);
  assert.deepEqual(quais("npm install '@types/node' x", 'powershell'), ['npm:@types/node', 'npm:x']);
});

test('pacotes: o que não instala nada novo, ou que não é do registro, fica de fora', () => {
  poe('package.json', JSON.stringify({ name: 'raiz', workspaces: ['pacotes/*'], devDependencies: { typescript: '1' } }));
  poe('pacotes/interno/package.json', '{"name":"interno"}');
  poe('node_modules/.bin/eslint'); poe('node_modules/.bin/eslint.cmd'); poe('node_modules/lodash/package.json', '{}');
  for (const c of ['npm ci', 'npm install', 'npm i -D', 'npm test', 'npm run install x', 'yarn', 'pnpm install --frozen-lockfile', 'npm i ./local ../x file:../y /abs', 'npm i dono/repo github:a/b git+https://x/y.git https://a/b.tgz',
    'npm i $PACOTE', 'npm i --opcao-que-nao-existe valor', 'npm uninstall x', 'npm i typescript lodash interno', 'npx eslint .', 'npx --no-install x', 'echo npm install x', 'git commit -m "npm install x"', 'grep "npm install x" README.md',
    'pip install -r requirements.txt', 'pip install -e . ./x a.whl', 'pip install git+https://x/y', 'pip uninstall x', 'python x.py install y', 'cargo add --path ../x', 'cargo install --path .', 'cargo build', 'go get ./... && go install .', 'go get fmt', 'dotnet add reference ../x.csproj', 'composer require php ext-json', 'gem list x',
    'npm --registry https://npm.empresa.com i segredo', 'pip install --index-url https://pypi.empresa.com/simple segredo', 'npm_config_registry=https://e.com npm i segredo']) assert.deepEqual(quais(c), [], c);
});

test('pacotes: o irmão do workspace do Cargo e do uv, e o que o projeto diz de onde vem, não são do registro público', () => {
  poe('Cargo.toml', '[workspace]\r\nmembers = [\r\n  "crates/*", # todos\r\n]\r\n\r\n[workspace.dependencies]\r\nda_empresa = { path = "../x" }\r\n');
  poe('crates/nucleo/Cargo.toml', '[package]\nname = "loja-nucleo"\n[dependencies.outra]\npath = "../y"\n'); poe('crates/app/Cargo.toml', '[package]\nname = "loja-app"\n');
  poe('pyproject.toml', '[project]\nname = "loja"\n[tool.uv.workspace]\nmembers = ["libs/*"]\n[tool.uv.sources]\nparticular = { path = "../p" }\n'); poe('libs/a/pyproject.toml', "[project]\nname = 'Loja_Lib'\n");
  for (const c of ['cd crates/app && cargo add loja-nucleo', 'cargo add -p loja-app loja_nucleo da-empresa', 'cd crates/nucleo; cargo add outra', 'uv add loja-lib particular', 'cd libs/a && uv add loja']) assert.deepEqual(quais(c), [], c);
  assert.deepEqual(quais('cargo add serde; uv add httpx'), ['crates:serde', 'pypi:httpx']);
});

test('pacotes: nome de registro particular não sai daqui', () => {
  poe('.npmrc', '@empresa:registry=https://npm.empresa.com/\n//npm.empresa.com/:_authToken=x\n');
  assert.deepEqual(quais('npm i @empresa/x react'), ['npm:react']);
  assert.equal(pacotesDe('npm i @outra/x', 'bash')[0].talvezPrivado, true);
  poe('.npmrc', 'registry=https://npm.empresa.com/\r\n');
  assert.deepEqual(quais('npm i react'), []);
  poe('sub/.npmrc', '');
  assert.deepEqual(quais('cd sub && npm i react'), []);
  assert.deepEqual(quais('cd $X && npm i react; pip install a'), []);
  poe('pyproject.toml', '[[tool.uv.index]]\nurl = "https://pypi.empresa.com"\n');
  assert.deepEqual(quais('uv add x'), []);
  poe('go.mod', 'module empresa.com/a\n');
  process.env.GOPRIVATE = 'github.com/empresa/*';
  try { assert.deepEqual(quais('go get github.com/empresa/x/y github.com/b/c empresa.com/a/z'), ['go:github.com/b/c']); } finally { delete process.env.GOPRIVATE; }
  poe('nuget.config', '<add key="e" value="https://nuget.empresa.com/v3/index.json" />');
  assert.deepEqual(quais('dotnet add package X'), []);
});

// ---------- o registro ----------

const ha = (dias) => new Date(Date.now() - dias * 864e5).toISOString();
const J = (o, status = 200) => new Response(JSON.stringify(o), { status });
/** Um npm de mentira: { nome: { dias, uso, scripts, deprecated } }. Guarda os endereços pedidos. */
function npm(pacotes, outro) {
  const vistos = [];
  const f = async (url, o) => {
    url = String(url);
    if (outro && !url.includes('npmjs.org')) return outro(url, o);
    vistos.push(url);
    const nome = url.includes('/downloads/') ? url.split('/').slice(6).join('/') : decodeURIComponent(url.split('/')[3]);
    const p = pacotes[nome];
    if (!p) return J({ error: 'not found' }, 404);
    if (url.includes('/downloads/')) return J({ downloads: Array.from({ length: 30 }, (_, i) => ({ day: ha(30 - i).slice(0, 10), downloads: 30 - i <= p.dias ? p.uso : 0 })) });
    if (url.split('/').length > 4) return J({ version: '1.0.0', scripts: p.scripts, deprecated: p.deprecated, repository: p.fonte && { url: p.fonte } });
    return J({ time: { created: ha(p.dias), modified: ha(1) } });
  };
  globalThis.fetch = f;
  return vistos;
}
const nova = (o) => new Guarda({ arquivo: path.join(PASTA, 'pacotes.json'), ...o });

test('guarda: bom fica calado e em cache; inexistente, novo, abandonado e sem uso aparecem', async () => {
  const vistos = npm({ bom: { dias: 900, uso: 5000 }, recente: { dias: 3, uso: 40, scripts: { postinstall: 'x' } }, velho: { dias: 900, uso: 9000, deprecated: 'use outro' }, ermo: { dias: 900, uso: 1 } });
  assert.equal(await nova().confere('npm i bom', { sh: 'bash' }), null);
  assert.equal(vistos.length, 2); // a versão atual e os downloads: o documento inteiro só para quem não tem história
  assert.equal(await nova().confere('npm i bom', { sh: 'bash' }), null);
  assert.equal(vistos.length, 2);
  const r = await nova().confere('npm i bom inventado recente velho ermo', { sh: 'bash' });
  assert.deepEqual(r.ausentes.map((p) => p.nome), ['inventado']);
  assert.deepEqual(r.duvidas.map((d) => d.p.nome).sort(), ['ermo', 'recente', 'velho']);
  assert.deepEqual(r.duvidas.find((d) => d.p.nome === 'recente').fatos.scripts, ['postinstall']);
  assert.ok(vistos.every((u) => !u.includes(encodeURIComponent(process.cwd())) && !u.includes('p' + (n - 1))));
  vistos.length = 0;
  assert.equal(await nova().confere('npm ci && npm test', { sh: 'bash' }), null);
  assert.deepEqual(vistos, []);
  const desligada = nova(); desligada.ligada = false;
  assert.equal(await desligada.confere('npm i inventado', { sh: 'bash' }), null);
});

test('guarda: sem rede, lento ou com erro não segura, e não fica em cache', async () => {
  globalThis.fetch = async () => { throw new TypeError('fetch failed'); };
  assert.deepEqual(await nova().confere('npm i a', { sh: 'bash' }), { ausentes: [], duvidas: [], mudos: 1 });
  globalThis.fetch = async () => J({}, 503);
  assert.equal((await nova().confere('pip install a', { sh: 'bash' })).mudos, 1);
  globalThis.fetch = (_, { signal }) => new Promise((ok, erro) => { signal.addEventListener('abort', () => erro(signal.reason)); });
  const t = Date.now();
  const vivo = setTimeout(() => {}, 5000); // o AbortSignal.timeout não segura o processo
  assert.equal((await nova({ prazo: 100 }).confere('npm i a b c', { sh: 'bash' })).mudos, 3);
  clearTimeout(vivo);
  assert.ok(Date.now() - t < 1500);
  assert.ok(!fs.existsSync(path.join(PASTA, 'pacotes.json')));
});

test('guarda: os outros registros, com o formato de verdade de cada um', async () => {
  const respostas = {
    'https://pypi.org/pypi/novinho/json': { info: { classifiers: [], home_page: '' }, releases: { 1: [{ upload_time_iso_8601: ha(2) }] } },
    'https://crates.io/api/v1/crates/serde?include=': { crate: { created_at: ha(900), updated_at: ha(3), downloads: 9e6, yanked: false, repository: 'https://x' } },
    'https://rubygems.org/api/v1/gems/rake.json': { downloads: 9e6, version_created_at: ha(5) }, 'https://rubygems.org/api/v1/versions/rake.json': [{ created_at: ha(5) }, { created_at: ha(900) }],
    'https://proxy.golang.org/golang.org/x/tools/@latest': { Version: 'v1', Time: ha(40) },
    'https://api.nuget.org/v3/registration5-gz-semver2/serilog/index.json': { items: [{ items: [{ catalogEntry: { published: ha(900) } }, { catalogEntry: { published: ha(1), deprecation: { message: 'velho' } } }] }] },
    'https://packagist.org/packages/a/b.json': { package: { time: ha(900), versions: {}, downloads: { monthly: 9e5 }, abandoned: 'c/d' } },
  };
  globalThis.fetch = async (u) => (respostas[u] ? J(respostas[u]) : J({}, 404));
  const r = await nova().confere('pip install novinho; cargo add serde inventei; gem install rake; go install golang.org/x/tools/cmd/goimports@latest; dotnet add package Serilog; composer require a/b', { sh: 'bash' });
  assert.deepEqual([r.ausentes.map((p) => p.nome), r.duvidas.map((d) => d.p.nome).sort(), r.mudos], [['inventei'], ['Serilog', 'a/b', 'novinho'], 0]);
  assert.equal(julga(null), 'ausente');
  assert.equal(julga({}), 'bom'); // o que não se sabe não conta contra
});

// ---------- no agente ----------

const feito = (item) => ({ type: 'response.output_item.done', item });
const fala = (text) => feito({ type: 'message', role: 'assistant', content: [{ type: 'output_text', text }] });
const usa = (name, args) => feito({ type: 'function_call', call_id: `${Math.random()}`, name, arguments: JSON.stringify(args) });
function api(pacotes, ...passos) {
  const pedidos = [];
  pedidos.vistos = npm(pacotes, async (_, o) => {
    pedidos.push(JSON.parse(o.body));
    const evs = passos[pedidos.length - 1] ?? [fala('fim')];
    return new Response([...evs, { type: 'response.completed', response: { model: 'm', usage: {} } }].map((e) => `data: ${JSON.stringify(e)}\n\n`).join(''));
  });
  return pedidos;
}
const mudo = { mensagem() {}, texto() {}, raciocinio() {}, aviso() {}, ferramenta() {}, resultado() {}, uso() {}, aprova: async () => 'sim' };
const opcoes = (extra) => ({ modelo: { slug: 'm' }, ui: mudo, auto: () => true, sinal: new AbortController().signal, ...extra });
const saida = (corpo) => corpo.input.at(-1).output;
// "npm" de mentira: o comando de verdade não pode rodar no teste.
const falso = () => { poe('npm.cmd', '@echo INSTALOU %*\r\n'); poe('npm', '#!/bin/sh\necho INSTALOU "$@"\n'); fs.chmodSync('npm', 0o755); return (c) => c.replace(/^npm/, WINDOWS ? '.\\npm.cmd' : './npm'); };

test('no agente: nome que não existe não roda; suspeito pergunta até no automático; bom passa direto', async () => {
  const c = falso();
  const perguntas = [];
  const telas = [];
  const ui = { ...mudo, ferramenta: (t, p) => { if (p) telas.push(t); }, situa: (_, x) => telas.push(x), aprova: async (_, perigo) => { perguntas.push(perigo); return perguntas.length === 1 ? '' : 'sim'; } };
  const pedidos = api({ bom: { dias: 900, uso: 900 }, recente: { dias: 2, uso: 500 } },
    [usa('shell', { command: c('npm install inventado') })], [usa('shell', { command: c('npm install bom') })],
    [usa('shell', { command: c('npm install recente') })], [usa('shell', { command: c('npm install recente') })], [usa('shell', { command: c('npm install recente') })]);
  const s = new Sessao();
  await s.turno('x', opcoes({ ui }));
  assert.match(saida(pedidos[1]), /^Error: not run: there is no package named "inventado" in the public npm registry\. Nothing was installed\./);
  assert.match(saida(pedidos[2]), /INSTALOU install bom/);
  assert.match(saida(pedidos[3]), /denied[\s\S]*recente \(npm\): first published 2 days ago/);
  assert.match(saida(pedidos[4]), /INSTALOU install recente/);
  assert.match(saida(pedidos[5]), /INSTALOU/); // o sim vale até fechar
  assert.deepEqual(perguntas, [true, true]);
  assert.match(telas[0], /recente \(npm\): publicado pela primeira vez há 2 dias/);
  assert.equal(telas[1].pacote, true);
  s.fecha();
});

test('no agente: com /bypass o pacote suspeito só é contado; registro fora do ar avisa uma vez', async () => {
  const c = falso();
  const avisos = [];
  const ui = { ...mudo, aviso: (t) => avisos.push(t), aprova: async () => assert.fail('não devia perguntar') };
  let pedidos = api({ recente: { dias: 2, uso: 500 } }, [usa('shell', { command: c('npm install recente') })]);
  let s = new Sessao();
  await s.turno('x', opcoes({ ui, bypass: () => true }));
  assert.match(saida(pedidos[1]), /INSTALOU/);
  assert.equal(avisos.filter((t) => t.includes('recente (npm)')).length, 1);
  s.fecha();
  pedidos = api({}, [usa('shell', { command: c('npm install a') })], [usa('shell', { command: c('npm install b') })]);
  const deles = globalThis.fetch;
  globalThis.fetch = async (u, o) => { if (String(u).includes('npmjs')) throw new TypeError('fetch failed'); return deles(u, o); };
  s = new Sessao();
  await s.turno('x', opcoes({ ui }));
  assert.match(saida(pedidos[2]), /INSTALOU/);
  assert.equal(avisos.filter((t) => t.includes('não respondeu')).length, 1);
  s.fecha();
});

// ---------- o ensaio ----------

const pode = (t, sh = 'bash') => { const r = ensaiavel(t, { sh }); return r === null ? null : r.plano ? true : r.motivo; };

test('ensaio: só o que conhecemos inteiro e fica no projeto', () => {
  poe('a.txt', '1'); poe('src/b.txt', '1'); poe('fora/x', '1');
  fs.symlinkSync(path.resolve('fora'), path.resolve('ligada'), 'junction');
  for (const c of ['rm -rf src', 'rm -rf node_modules dist && mkdir dist', 'rm *.log', 'cd src && rm b.txt', 'mv a.txt b.txt', 'find . -name "*.log" -delete', "find src -type f -exec rm {} \\;", 'git reset --hard', 'git reset --hard HEAD~1', 'git clean -fdx', 'git checkout -- .', 'git checkout .', 'git restore src', 'echo x > a.txt', 'rm -rf .git', 'rm -rf src 2>/dev/null || true']) assert.equal(pode(c), true, c);
  for (const c of ['rm -rf /tmp/x', 'rm -rf ~', 'rm -rf ~/x', 'rm -rf ../x', 'rm -rf src/../../x', 'rm -rf $X', 'rm -rf "$X"', 'rm -rf $(ls)', 'rm -rf {a,/etc}', 'rm -rf .*', 'rm -rf */../../x', 'rm -rf ligada/', 'rm -rf ligada/x', 'rm .git/index.lock', 'rm -rf a & ', 'npm run x && rm -rf dist', 'sudo rm x; rm y', 'for f in *; do rm $f; done', 'rm -rf a; curl http://x', 'git clean -fd && git push', 'X=1 rm a', 'X="1" rm a', './rm x; rm y', 'cd /tmp && rm x', 'cd .. && rm x', 'find / -delete', 'find . -exec sh -c "x" \\; -delete', 'find -L . -delete', 'cp --target-directory=/etc a.txt', 'cp -t/etc a.txt', 'rm a > /etc/x', 'rm -rf "ab']) assert.equal(typeof pode(c), 'string', c);
  for (const c of ['npm test', 'ls', 'echo x > novo.txt', 'taskkill /IM x', 'npm test > saida.txt', 'git push --force', 'git stash drop']) assert.equal(pode(c), null, c);
  for (const c of ['Remove-Item src -Recurse -Force', 'ri -r -fo src', 'Remove-Item -Path src,a.txt -Confirm:$false', 'Get-ChildItem -Recurse -Filter *.log | Remove-Item', 'Copy-Item a.txt b.txt -Force', "Set-Content a.txt 'C:\\x: y'", 'rd src -Recurse -ErrorAction SilentlyContinue', 'git clean -fd']) assert.equal(pode(c, 'powershell'), true, c);
  for (const c of ['Remove-Item C:\\x -Recurse', 'Remove-Item \\\\srv\\x', 'Remove-Item Env:X', 'Remove-Item HKCU:\\x', 'Remove-Item $x', 'Remove-Item ..\\x', 'gci | % { Remove-Item $_ }', 'Get-ChildItem | Where-Object { $_.Length } | Remove-Item', 'Remove-Item ligada\\x', 'cmd /c rd x; ri y']) assert.equal(typeof pode(c, 'powershell'), 'string', c);
});

const apaga = (p) => (WINDOWS ? `Remove-Item ${p} -Recurse -Force` : `rm -rf ${p}`);
const roda = async (c, pasta) => { const r = ensaiavel(c, { pasta }); assert.ok(r?.plano, `${c}: ${r?.motivo}`); return ensaia(c, r.plano, { pasta }); };
const nomes = (l) => l.map((x) => x.path);
/** Tudo o que há no projeto, com o conteúdo: tem de ser igual antes e depois do ensaio. */
const tudo = (p = '.') => fs.readdirSync(p, { withFileTypes: true }).flatMap((e) => { const q = path.join(p, e.name); return e.isSymbolicLink() ? [`${q} -> ${fs.readlinkSync(q)}`] : e.isDirectory() ? [q, ...tudo(q)] : [`${q} ${fs.statSync(q).mtimeMs} ${fs.readFileSync(q, 'latin1')}`]; });
const semSobra = () => assert.deepEqual(fs.readdirSync(path.join(PASTA, 'antes')), []);

test('ensaio: node_modules sai na cópia, e o de verdade (com ligações para fora) fica inteiro', async () => {
  poe('node_modules/dep/index.js', '1'); poe('src/a.js', '1'); poe('src/b.js', '1');
  const vizinho = path.join(raiz, `vizinho${n}`);
  poe(path.join(vizinho, 'precioso.txt'), 'x');
  fs.symlinkSync(vizinho, path.resolve('node_modules/ligada'), 'junction'); // como o npm faz com um workspace
  fs.symlinkSync(vizinho, path.resolve('atalho'), 'junction');
  fs.symlinkSync(path.resolve('src'), path.resolve('atalho2'), 'junction'); // absoluta, para dentro do projeto de verdade
  const antes = tudo();
  const intacto = () => { assert.deepEqual(tudo(), antes); assert.equal(fs.readFileSync(path.join(vizinho, 'precioso.txt'), 'utf8'), 'x'); semSobra(); };
  let r = await roda(apaga('node_modules'));
  assert.deepEqual([nomes(r.apagados), r.apagados[0].n, r.criados, r.mudados, r.fim], [['node_modules/'], null, [], [], 'exit code 0']);
  intacto();
  r = await roda(apaga('*'));
  assert.deepEqual(nomes(r.apagados), ['atalho', 'atalho2', 'node_modules/', 'src/']);
  intacto();
  r = await roda(WINDOWS ? 'Remove-Item node_modules\\* -Recurse -Force' : 'rm -rf node_modules/*');
  assert.deepEqual(nomes(r.apagados), ['node_modules/dep/', 'node_modules/ligada']);
  intacto();
  r = await roda(WINDOWS ? 'Get-ChildItem -Recurse -Filter *.js | Remove-Item' : 'find . -name "*.js" -delete');
  assert.deepEqual(nomes(r.apagados), ['node_modules/dep/index.js', 'src/a.js', 'src/b.js']);
  intacto();
  if (!WINDOWS) { // barra no fim e */ passam pela ligação, se houver uma
    r = await roda('rm -rf */ ; rm -rf */*');
    intacto();
  }
});

test('ensaio: um cd que falha, ou que vai para outro lugar, não leva o resto do comando para fora da cópia', async () => {
  poe('sub/a.txt', '1'); poe('sub/x/b.txt', '1'); poe('c.txt', '1');
  for (const c of ['cd nada/x; rm -rf ../../*', 'cd nada/x || true; rm ../../c.txt', 'true || cd sub/x && rm ../../c.txt', 'cd sub/x | true; rm ../../c.txt', 'rm -rf sub; cd sub/x; rm ../../c.txt', 'cd nada/x && ls; rm ../../c.txt', `rm -rf ../${path.basename(process.cwd())}/c.txt`, 'rm -rf $"../c.txt"']) assert.equal(typeof pode(c), 'string', c);
  for (const c of ['cd sub/x; rm ../../c.txt', 'cd nada/x && rm -rf ../../c.txt', 'mkdir -p n/x && cd n/x && rm ../../c.txt']) assert.equal(pode(c), true, c);
  assert.equal(typeof pode('Set-Location nada\\x; Remove-Item ..\\..\\* -Recurse', 'powershell'), 'string');
  assert.equal(pode('Set-Location sub; Remove-Item ..\\c.txt', 'powershell'), true);
  if (WINDOWS) return;
  const fora = path.join(raiz, `cdpath${n}`);
  poe(path.join(fora, 'sub/precioso'), 'x');
  process.env.CDPATH = fora;
  try { assert.deepEqual(nomes((await roda('cd sub && rm -rf *')).apagados), ['sub/a.txt', 'sub/x/']); } finally { delete process.env.CDPATH; }
  assert.ok(fs.existsSync(path.join(fora, 'sub/precioso')));
  // uma ligação que só existe no commit volta com o reset: na cópia, ela não pode levar a lugar nenhum
  const git = (...a) => execFileSync('git', ['-c', 'user.name=x', '-c', 'user.email=x@x', ...a], { stdio: 'ignore' });
  fs.symlinkSync(path.join(fora, 'sub'), 'ligada');
  git('init', '-q'); git('add', '.'); git('commit', '-qm', 'um');
  fs.unlinkSync('ligada');
  await roda('git reset --hard; rm -rf ligada/*');
  assert.ok(fs.existsSync(path.join(fora, 'sub/precioso')));
  semSobra();
});

test('ensaio: diz o que muda, cria e some, e a falha do comando', async () => {
  poe('a.txt', 'a'); poe('b.txt', 'b'); poe('c.txt', 'a'); poe('p/1', ''); poe('p/2', '');
  const antes = tudo();
  let r = await roda(WINDOWS ? 'Move-Item a.txt b.txt -Force; Copy-Item b.txt novo.txt' : 'mv a.txt b.txt; cp b.txt novo.txt');
  assert.deepEqual([nomes(r.apagados), nomes(r.mudados), nomes(r.criados)], [['a.txt'], ['b.txt'], ['novo.txt']]);
  r = await roda(WINDOWS ? 'Copy-Item a.txt c.txt -Force' : 'cp a.txt c.txt');
  assert.match(relatorio(r), /Nenhum arquivo mudaria/); // o conteúdo é o mesmo
  r = await roda(apaga('p'));
  assert.match(relatorio(r), /não foi tocado:\nApagaria:\n- p\/ \(2 arquivos\)$/);
  r = await roda(WINDOWS ? 'Remove-Item naoha' : 'rm naoha');
  assert.match(relatorio(r), /Nenhum arquivo mudaria\.\nNa cópia o comando não terminou bem \(exit code 1\)/);
  assert.deepEqual(tudo(), antes);
  semSobra();
});

test('ensaio: Git numa cópia do repositório, que só é lido; subpasta e ignorados contam', async () => {
  const git = (...a) => execFileSync('git', ['-c', 'user.name=x', '-c', 'user.email=x@x', ...a], { encoding: 'utf8', stdio: ['ignore', 'pipe', 'ignore'] });
  git('init', '-q'); git('config', 'core.autocrlf', 'false');
  poe('a.txt', '1\n'); poe('sub/b.txt', '1\n'); poe('.gitignore', 'dist/\nnode_modules/\n');
  git('add', '.'); git('commit', '-qm', 'um');
  poe('a.txt', '2\n'); poe('solto.txt', 'x'); poe('dist/x.js', 'x'); poe('node_modules/d/i.js', 'x');
  poe('.git/hooks/post-checkout', `#!/bin/sh\necho x > "${path.resolve('hook-rodou').replaceAll('\\', '/')}"\n`); fs.chmodSync('.git/hooks/post-checkout', 0o755);
  const antes = tudo();
  process.env.GIT_DIR = path.resolve('.git'); // nem o ambiente leva o ensaio ao repositório de verdade
  let r;
  try { r = await roda('git reset --hard'); } finally { delete process.env.GIT_DIR; }
  assert.deepEqual([nomes(r.mudados), r.apagados, r.criados, r.fim], [['a.txt'], [], [], 'exit code 0']);
  assert.match(relatorio(r), /não o histórico/);
  assert.deepEqual(nomes((await roda('git clean -fd')).apagados), ['solto.txt']);
  assert.deepEqual(nomes((await roda('git clean -fdx')).apagados), ['dist/', 'node_modules/', 'solto.txt']);
  assert.deepEqual(nomes((await roda('git checkout -- .')).mudados), ['a.txt']);
  assert.deepEqual(nomes((await roda('git reset --hard', path.resolve('sub'))).mudados), ['a.txt']); // vale para o repositório todo
  assert.deepEqual(nomes((await roda(apaga('.git'))).apagados), ['.git/']);
  assert.deepEqual(tudo(), antes);
  semSobra();
});

test('no agente: ensaiar mostra o efeito, pergunta de novo, e o projeto só muda depois do sim', async () => {
  poe('lixo/a', '1'); poe('lixo/b', '1');
  const telas = [];
  const respostas = ['ensaia', 'ensaia', 'sim'];
  const ui = { ...mudo, ferramenta: (t, p) => { if (p) telas.push(t); }, situa: (_, x) => assert.equal(x.ensaio, true), aprova: async () => { assert.ok(fs.existsSync('lixo/a')); return respostas.shift(); } };
  const pedidos = api({}, [usa('shell', { command: apaga('lixo') })]);
  const s = new Sessao();
  await s.turno('x', opcoes({ ui }));
  assert.equal(telas.length, 3);
  assert.match(telas[1], /Ensaio numa cópia[\s\S]*- lixo\/ \(2 arquivos\)/);
  assert.match(saida(pedidos[1]), /exit code 0/);
  assert.ok(!fs.existsSync('lixo'));
  assert.doesNotMatch(JSON.stringify(pedidos), /Ensaio/); // é só para a pessoa
  s.fecha();
  // Quem não oferece o ensaio (exec) segue como antes, e o que não dá para ensaiar diz por quê.
  poe('y', '1');
  const vistos = [];
  api({}, [usa('shell', { command: `${apaga('y')}; node -v` })]);
  const s2 = new Sessao();
  await s2.turno('x', opcoes({ ui: { ...mudo, ferramenta: (t) => vistos.push(t), situa() {}, aprova: async () => 'ensaia' } }));
  assert.match(vistos[0], /Não dá para ensaiar antes: chama outro programa: node/);
  assert.ok(fs.existsSync('y'));
  s2.fecha();
});

test('o shell daqui aceita o que o leitor leu', async () => {
  const r = await shell({ command: WINDOWS ? "Write-Output 'a;b'" : "echo 'a;b'" });
  assert.match(r, /a;b/);
  assert.ok(['bash', 'pwsh', 'powershell'].includes(SHELL));
});

test('ensaio: o comando roda pelo menos doze pastas abaixo da nossa, e só há pastas vazias no caminho', async () => {
  poe('a.txt', '1');
  const r = await ensaia(`node -e "console.log(process.cwd())"`, { git: false, fundo: false }); // só pergunta onde está
  const onde = path.relative(fs.realpathSync.native(PASTA), r.saida.trim()).split(path.sep);
  assert.notEqual(onde[0], '..', r.saida);
  assert.ok(onde.length >= 13, r.saida);
  assert.deepEqual(fs.readdirSync(path.join(PASTA, 'antes')), []); // e não sobra nada
});
