// /skills find: procura skills na internet e instala a que a pessoa escolher. Nada sai daqui sem ela pedir, e nada do que chega é executado.
// É conteúdo de estranhos que vai virar instrução para o modelo: tudo é tratado como hostil.
//
// De onde vem cada afirmação (conferidas em 2026-12-30):
// - busca: GET https://skills.sh/api/search?q=&limit= → { skills: [{ id, source, skillId, name, installs }] }, sem chave e sem descrição.
//   É a que a CLI oficial usa: github.com/vercel-labs/skills, src/sources/search.ts. A /api/v1 documentada (skills.sh/docs/api) só aceita token OIDC da Vercel.
// - arquivos: API REST do GitHub (commits/HEAD com accept sha, git/trees?recursive=1) e raw.githubusercontent.com/<dono>/<repo>/<commit>/<caminho>.
//   Sem chave são 60 pedidos de API por hora; a busca de código do GitHub exige login, por isso não é a segunda fonte.
import crypto from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import { tr } from '../idioma.mjs';
import { comentarios, invisiveis } from './escondido.mjs';
import { NOME, frontmatter } from './skills.mjs';

const HOSTS = ['skills.sh', 'www.skills.sh', 'api.github.com', 'raw.githubusercontent.com'];
export const LIMITES = { arquivos: 100, arquivo: 1024 * 1024, total: 5 * 1024 * 1024, skillmd: 100_000, prazo: 15_000 };
const RESULTADOS = 15;
export const ORIGEM = '.origem.json';
const REPO = /^[A-Za-z0-9][A-Za-z0-9-]{0,38}\/(?!\.\.?$)[A-Za-z0-9._-]{1,100}$/;

/** GET só por HTTPS e só nos hosts esperados, a cada redirecionamento; com prazo e teto de tamanho. */
async function pega(url, { sinal, max = LIMITES.arquivo, accept = 'application/json' } = {}) {
  const limite = AbortSignal.any([sinal, AbortSignal.timeout(LIMITES.prazo)].filter(Boolean));
  for (let salto = 0; salto < 4; salto++) {
    const u = new URL(url);
    if (u.protocol !== 'https:' || !HOSTS.includes(u.hostname) || u.port || u.username || u.password) throw new Error(tr`endereço recusado: ${u.href}`);
    const r = await fetch(u.href, { redirect: 'manual', signal: limite, headers: { 'user-agent': 'newcodex', accept } });
    if (r.status >= 300 && r.status < 400 && r.headers.get('location')) {
      await r.body?.cancel();
      url = new URL(r.headers.get('location'), u).href;
      continue;
    }
    if (!r.ok) {
      await r.body?.cancel();
      if (u.hostname === 'api.github.com' && (r.status === 403 || r.status === 429)) throw new Error(tr`o GitHub sem chave aceita 60 pedidos por hora, e acabou; tente mais tarde`);
      throw Object.assign(new Error(tr`${u.hostname} respondeu ${r.status}`), { status: r.status });
    }
    const partes = [];
    let n = 0;
    for await (const p of r.body ?? []) { // sair do laço pelo throw cancela o resto
      n += p.length;
      if (n > max) throw new Error(tr`resposta grande demais de ${u.hostname} (mais de ${max} bytes)`);
      partes.push(p);
    }
    return Buffer.concat(partes);
  }
  throw new Error(tr`redirecionamentos demais`);
}
const json = async (url, op) => JSON.parse(await pega(url, op));
const cru = (repo, commit, caminho) => `https://raw.githubusercontent.com/${repo}/${commit}/${caminho.split('/').map(encodeURIComponent).join('/')}`;

const linha = (v) => (typeof v === 'string' ? v.replace(/[\p{C}\p{Zl}\p{Zp}\s]+/gu, ' ').trim() : '');
const campos = (bytes) => { try { return frontmatter(bytes.toString('utf8')).campos ?? {}; } catch { return {}; } };

/** Uma busca por termo; o que aparece em mais termos vem primeiro. Só o que está no GitHub. */
export async function busca(termos, { sinal } = {}) {
  const achadas = new Map();
  for (const q of termos) {
    const { skills } = await json(`https://skills.sh/api/search?${new URLSearchParams({ q, limit: '20' })}`, { sinal });
    for (const s of Array.isArray(skills) ? skills.slice(0, 20) : []) {
      const repo = linha(s?.source);
      const id = linha(s?.skillId);
      if (!REPO.test(repo) || !id || id.length > 100) continue;
      const chave = `${repo}/${id}`;
      const ja = achadas.get(chave);
      if (ja) ja.vezes++;
      else achadas.set(chave, { repo, id, nome: linha(s.name).slice(0, 100) || id, instalacoes: Number.isSafeInteger(s.installs) ? s.installs : undefined, vezes: 1, ordem: achadas.size });
    }
  }
  const lista = [...achadas.values()].sort((a, b) => b.vezes - a.vezes || (termos.length > 1 ? (b.instalacoes ?? 0) - (a.instalacoes ?? 0) : a.ordem - b.ordem)).slice(0, RESULTADOS);
  // ponytail: a busca não traz descrição; tenta os lugares de costume. Fora deles fica sem, e o texto inteiro aparece ao escolher.
  await Promise.all(lista.map(async (s) => {
    for (const dir of [`skills/${s.id}/`, `${s.id}/`, `skills/.curated/${s.id}/`, '']) {
      try {
        const c = campos(await pega(cru(s.repo, 'HEAD', `${dir}SKILL.md`), { sinal, max: LIMITES.skillmd, accept: 'text/plain' }));
        if (!dir && slug(c.name) !== slug(s.id)) continue; // o da raiz pode ser de outra
        s.descricao = linha(c.description).slice(0, 300);
        return;
      } catch { sinal?.throwIfAborted(); }
    }
  }));
  return lista;
}

const RESERVADO = /^(con|prn|aux|nul|conin\$|conout\$|(com|lpt)[0-9¹²³])(\..*)?$/i;
/** Um pedaço de caminho que grava o mesmo nome em qualquer sistema. Sem "..", barra invertida, ":" (letra de unidade, fluxo do NTFS) nem nome do Windows. */
export const parteSegura = (p) => p !== '' && p !== '.' && p !== '..' && p.length <= 100 && !/[\\/:<>"|?*\p{C}\p{Zl}\p{Zp}]/u.test(p)
  && !/[. ]$/.test(p) && !RESERVADO.test(p.trim()) && !/^(\.git|git~\d)$/i.test(p);

const hashDoGit = (b) => crypto.createHash('sha1').update(`blob ${b.length}\0`).update(b).digest('hex');
const slug = (s) => String(s).toLowerCase().replace(/[\s_]+/g, '-').replace(/[^a-z0-9-]/g, '').replace(/-+/g, '-').replace(/^-|-$/g, '');

/** Baixa uma skill inteira, de um commit fixo, para a memória. O que é mostrado são os mesmos bytes que instala() grava. */
export async function baixa({ repo, id }, { sinal } = {}) {
  if (!REPO.test(repo)) throw new Error(tr`repositório inválido: ${repo}`);
  const api = `https://api.github.com/repos/${repo}`;
  const commit = (await pega(`${api}/commits/HEAD`, { sinal, max: 100, accept: 'application/vnd.github.sha' })).toString().trim();
  if (!/^[0-9a-f]{40}$/.test(commit)) throw new Error(tr`o GitHub não devolveu um commit`);
  const { tree, truncated } = await json(`${api}/git/trees/${commit}?recursive=1`, { sinal, max: 10 * 1024 * 1024 });
  if (truncated || !Array.isArray(tree)) throw new Error(tr`o repositório é grande demais para listar por inteiro`);

  const pegaArquivo = (caminho, max) => pega(cru(repo, commit, caminho), { sinal, max, accept: '*/*' });
  const candidatas = tree.filter((e) => e.type === 'blob' && /(^|\/)SKILL\.md$/.test(e.path)).map((e) => e.path)
    .sort((a, b) => a.length - b.length || (a < b ? -1 : 1));
  const pai = (p) => p.slice(0, Math.max(0, p.lastIndexOf('/')));
  let skillMd = candidatas.find((p) => pai(p).split('/').at(-1) === id);
  for (const p of skillMd ? [] : candidatas.slice(0, 30)) { // a pasta pode ter outro nome que não o da skill
    if (slug(campos(await pegaArquivo(p, LIMITES.skillmd)).name) === slug(id)) { skillMd = p; break; }
  }
  if (!skillMd) throw new Error(tr`não achei o SKILL.md de ${id} em ${repo}`);

  const dir = pai(skillMd);
  const entradas = tree.filter((e) => e.type !== 'tree' && (!dir || e.path.startsWith(`${dir}/`)));
  if (entradas.length > LIMITES.arquivos) throw new Error(tr`arquivos demais: ${entradas.length} (o limite é ${LIMITES.arquivos})`);
  const vistos = new Set();
  let total = 0;
  // Tudo é conferido antes de baixar o primeiro.
  for (const e of entradas) {
    const rel = e.path.slice(dir ? dir.length + 1 : 0);
    if (e.type !== 'blob' || (e.mode !== '100644' && e.mode !== '100755')) throw new Error(tr`${rel} é um link simbólico ou submódulo: recusada`);
    if (!rel.split('/').every(parteSegura) || rel.toLowerCase() === ORIGEM) throw new Error(tr`caminho recusado: ${JSON.stringify(rel)}`);
    // No Windows, "a.md" e "A.md" são o mesmo arquivo: gravaria diferente do que foi mostrado.
    if (vistos.has(rel.toLowerCase())) throw new Error(tr`dois arquivos com o mesmo nome, mudando só maiúsculas: ${rel}`);
    vistos.add(rel.toLowerCase());
    const teto = rel === 'SKILL.md' ? LIMITES.skillmd : LIMITES.arquivo;
    if (!Number.isSafeInteger(e.size) || e.size > teto) throw new Error(tr`${rel} é grande demais (o limite é ${teto} bytes)`);
    total += e.size;
  }
  if (total > LIMITES.total) throw new Error(tr`a skill é grande demais: ${total} bytes (o limite é ${LIMITES.total})`);

  const arquivos = [];
  for (let i = 0; i < entradas.length; i += 8) {
    arquivos.push(...await Promise.all(entradas.slice(i, i + 8).map(async (e) => {
      const rel = e.path.slice(dir ? dir.length + 1 : 0);
      const dados = await pegaArquivo(e.path, e.size);
      if (hashDoGit(dados) !== e.sha) throw new Error(tr`${rel} chegou diferente do que o commit diz`);
      return { caminho: rel, dados, executavel: e.mode === '100755' };
    })));
  }

  const texto = arquivos.find((a) => a.caminho === 'SKILL.md').dados.toString('utf8');
  let lido;
  try { lido = frontmatter(texto); } catch (e) { throw new Error(tr`SKILL.md ilegível: ${e.message}`); }
  const declarado = linha(lido.campos?.name);
  const pasta = [declarado, id].find((n) => NOME.test(n) && parteSegura(n));
  if (!pasta) throw new Error(tr`nome de skill inválido: ${JSON.stringify(declarado || id)}`);
  return { repo, commit, caminho: dir, nome: NOME.test(declarado) ? declarado : pasta, pasta, texto, arquivos };
}

const SCRIPT = /\.(sh|bash|zsh|fish|ps1|psm1|bat|cmd|py|rb|pl|php|js|mjs|cjs|ts|mts|lua|r|exe|dll|so|dylib|jar|com|scr|vbs|wsf|msi)$/i;
/** O que há para conferir antes de instalar: os scripts e o texto que não se vê, em todos os arquivos. */
export function examina({ arquivos }) {
  const scripts = [];
  const escondidos = [];
  for (const { caminho, dados, executavel } of arquivos) {
    if (executavel || SCRIPT.test(caminho) || dados.subarray(0, 2).toString() === '#!') scripts.push(caminho);
    if (dados.includes(0)) continue; // binário
    const t = dados.toString('utf8');
    const achados = [...invisiveis(t, 1000), ...(/\.(md|markdown|html?|svg|xml)$/i.test(caminho) ? comentarios(`${t}\n-->`, 1000) : [])]; // a tela mostra 50 e conta o resto; o "-->" fecha o comentário sem fim, que esconderia o resto do arquivo
    escondidos.push(...achados.map((a) => ({ ...a, arquivo: caminho })));
  }
  return { scripts, escondidos };
}

/** Grava numa pasta temporária ao lado e só então troca de nome: ou fica inteira, ou não fica nada. */
export function instala({ repo, commit, caminho, pasta, arquivos }, raiz, { substituir = false } = {}) {
  const alvo = path.join(raiz, pasta);
  const existe = () => Boolean(fs.lstatSync(alvo, { throwIfNoEntry: false }));
  if (!substituir && existe()) throw new Error(tr`já existe ${alvo}`);
  fs.mkdirSync(raiz, { recursive: true });
  const nova = fs.mkdtempSync(path.join(raiz, '.novo-')); // descobre() pula o que começa com ponto
  const velha = `${nova}-antiga`;
  try {
    for (const a of arquivos) {
      const destino = path.join(nova, ...a.caminho.split('/'));
      fs.mkdirSync(path.dirname(destino), { recursive: true });
      fs.writeFileSync(destino, a.dados, { flag: 'wx', mode: a.executavel ? 0o755 : 0o644 });
    }
    fs.writeFileSync(path.join(nova, ORIGEM), `${JSON.stringify({ fonte: `https://github.com/${repo}`, commit, caminho, baixada: new Date().toISOString() }, null, 2)}\n`, { flag: 'wx' });
    if (substituir && existe()) fs.renameSync(alvo, velha);
    try { fs.renameSync(nova, alvo); } catch (e) { if (fs.existsSync(velha)) fs.renameSync(velha, alvo); throw e; }
  } finally {
    fs.rmSync(nova, { recursive: true, force: true });
  }
  fs.rmSync(velha, { recursive: true, force: true });
  return alvo;
}

// A pilha do projeto. Só o que está nestas tabelas é enviado: nome de projeto, de pasta ou de pacote privado nunca sai.
const DEPENDENCIAS = {
  react: 'react', next: 'nextjs', vue: 'vue', nuxt: 'nuxt', svelte: 'svelte', astro: 'astro', '@angular/core': 'angular', express: 'express', fastify: 'fastify',
  '@nestjs/core': 'nestjs', electron: 'electron', 'react-native': 'react native', expo: 'expo', three: 'threejs', phaser: 'phaser', tailwindcss: 'tailwind',
  prisma: 'prisma', 'drizzle-orm': 'drizzle', '@supabase/supabase-js': 'supabase', firebase: 'firebase', stripe: 'stripe', playwright: 'playwright',
  '@playwright/test': 'playwright', vitest: 'vitest', jest: 'jest', typescript: 'typescript', vite: 'vite', django: 'django', flask: 'flask', fastapi: 'fastapi',
  pandas: 'pandas', pytest: 'pytest', torch: 'pytorch', rails: 'rails', 'laravel/framework': 'laravel', flutter: 'flutter', 'github.com/gin-gonic/gin': 'golang gin',
  tokio: 'rust tokio', axum: 'axum', bevy: 'bevy',
};
const EXTENSOES = {
  '.unity': 'unity', '.uproject': 'unreal engine', '.gd': 'godot', '.tf': 'terraform', '.swift': 'swift', '.kt': 'kotlin', '.java': 'java', '.cs': 'csharp',
  '.rs': 'rust', '.go': 'golang', '.py': 'python', '.rb': 'ruby', '.php': 'php', '.ts': 'typescript', '.tsx': 'typescript', '.js': 'javascript', '.mjs': 'javascript',
  '.cpp': 'c++', '.dart': 'flutter', '.vue': 'vue', '.svelte': 'svelte', '.ipynb': 'jupyter', '.ps1': 'powershell', '.sql': 'sql',
};
const MANIFESTOS = ['package.json', 'composer.json', 'requirements.txt', 'pyproject.toml', 'go.mod', 'Cargo.toml', 'Gemfile', 'pubspec.yaml'];
const TERMOS = 4;

function dependencias(nome, texto) {
  if (nome.endsWith('.json')) {
    const j = JSON.parse(texto);
    return ['dependencies', 'devDependencies', 'require', 'require-dev'].flatMap((k) => Object.keys(j?.[k] ?? {}));
  }
  // Nos demais, o começo de cada linha (chave ou requisito) e o começo de cada texto entre aspas.
  return [...texto.matchAll(/^[ \t]*(?:require[ \t]+|gem[ \t]+)?["']?([A-Za-z][\w./-]*)|["']([A-Za-z][\w./-]*)/gm)].map((m) => (m[1] ?? m[2]).toLowerCase());
}

/** Até quatro termos de busca: primeiro os das dependências, depois os das extensões mais comuns. */
export function pilha(arquivos, le = (f) => fs.readFileSync(f, 'utf8')) {
  const termos = new Set();
  const conta = new Map();
  let lidos = 0;
  for (const f of arquivos) {
    const base = f.split(/[\\/]/).at(-1);
    if (/(^|[\\/])(node_modules|vendor)[\\/]/.test(f)) continue;
    const ext = base === 'Dockerfile' ? 'docker' : EXTENSOES[path.extname(base).toLowerCase()];
    if (ext) conta.set(ext, (conta.get(ext) ?? 0) + 1);
    if (!MANIFESTOS.includes(base) || lidos++ >= 20) continue;
    try { for (const d of dependencias(base, le(f).slice(0, 200_000))) if (Object.hasOwn(DEPENDENCIAS, d)) termos.add(DEPENDENCIAS[d]); } catch { /* manifesto quebrado não diz nada */ }
  }
  for (const [t] of [...conta].sort((a, b) => b[1] - a[1])) termos.add(t);
  return [...termos].slice(0, TERMOS);
}
