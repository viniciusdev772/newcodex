// A sintaxe do código, lida pelo highlight.js (BSD-3-Clause): 190 linguagens. Não sabe de cores nem de terminal.
import { createRequire } from 'node:module';

export const MAXIMO = 300_000; // caracteres; acima disto o resultado não vale a espera

let hljs;
/** Carrega na primeira vez (~0,1 s). Sem o pacote instalado, o código só aparece sem cor. */
export function prepara() {
  if (hljs === undefined) try { hljs = createRequire(import.meta.url)('highlight.js'); } catch { hljs = null; }
  return hljs;
}

// Extensões que ele não conhece, com a linguagem mais parecida.
const PARECIDAS = {
  vue: 'xml', svelte: 'xml', astro: 'xml', xaml: 'xml', csproj: 'xml', uxml: 'xml', hlsl: 'cpp', cginc: 'cpp', compute: 'cpp', usf: 'cpp', ush: 'cpp', shader: 'cpp', wgsl: 'rust', zig: 'rust', gd: 'python',
  mdx: 'markdown', jsonl: 'json', uproject: 'json', uplugin: 'json', asmdef: 'json', webmanifest: 'json', unity: 'yaml', prefab: 'yaml', asset: 'yaml', meta: 'yaml', uss: 'css', env: 'ini', editorconfig: 'ini', tf: 'ini', prisma: 'graphql',
  jl: 'julia', sol: 'javascript', pyi: 'python', mts: 'typescript', cts: 'typescript', gitignore: 'bash',
};
const PELO_NOME = { dockerfile: 'dockerfile', makefile: 'makefile', 'cmakelists.txt': 'cmake', gemfile: 'ruby', rakefile: 'ruby', jenkinsfile: 'groovy' };

/** Linguagem de um caminho ("src/a.tsx") ou de uma cerca de Markdown ("tsx"), ou null. */
export function linguaDe(nome) {
  const base = String(nome ?? '').trim().split(/[\\/]/).pop().toLowerCase();
  const l = Object.hasOwn(PELO_NOME, base) ? PELO_NOME[base] : base.split('.').pop();
  if (!l || !prepara()) return null;
  return Object.hasOwn(PARECIDAS, l) ? PARECIDAS[l] : hljs.getLanguage(l) && !/^(te?xt|plaintext|log)$/.test(l) ? l : null;
}

const ENTIDADE = { '&amp;': '&', '&lt;': '<', '&gt;': '>', '&quot;': '"', '&#x27;': "'" };

/**
 * Código -> uma lista de trechos [texto, estado] por linha, ou null se não há como ler. `desce(estado, classes)` diz o estado
 * dentro de um trecho marcado ("hljs-title class_"), a partir do estado de quem está em volta; o de fora de todos é `inicial`.
 */
export function trechos(codigo, lingua, inicial, desce) {
  if (!lingua || !codigo || codigo.length > MAXIMO || !prepara()) return null;
  let html;
  try { html = hljs.highlight(codigo, { language: lingua, ignoreIllegals: true }).value; } catch { return null; }
  const linhas = [[]];
  const pilha = [inicial];
  for (const [parte, classes] of html.matchAll(/<span class="([^"]*)">|<\/span>|[^<]+/g)) {
    if (classes !== undefined) pilha.push(desce(pilha.at(-1), classes));
    else if (parte === '</span>') pilha.pop();
    else {
      parte.replace(/&(?:amp|lt|gt|quot|#x27);/g, (e) => ENTIDADE[e]).split('\n').forEach((t, i) => {
        if (i) linhas.push([]);
        if (t) linhas.at(-1).push([t, pilha.at(-1)]);
      });
    }
  }
  return linhas;
}
