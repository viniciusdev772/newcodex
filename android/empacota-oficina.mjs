// Junta a oficina e os módulos de src/ de que ela depende num arquivo só, que vai dentro do APK. O Gradle roda isto a cada build.
// node empacota-oficina.mjs <oficina.json>
import { createHash } from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';

const raiz = path.resolve(import.meta.dirname, '..');
const arquivos = {};
function junta(f) {
  const nome = path.relative(raiz, f).replaceAll('\\', '/');
  if (nome in arquivos) return;
  const t = arquivos[nome] = fs.readFileSync(f, 'utf8');
  for (const [, a, b] of t.matchAll(/^\s*(?:import|export)\b[^;'"]*?(?:from\s+)?'(\.[^']+)'|\bimport\('(\.[^']+)'\)/gm)) {
    const p = path.resolve(path.dirname(f), a ?? b);
    if (p.endsWith('.mjs')) junta(p); // o que não existe para aqui, no build
  }
}
junta(path.join(import.meta.dirname, 'oficina.mjs'));
for (const extra of ['src/ferramentas/pty.py', ...fs.readdirSync(path.join(raiz, 'src/depura'), { recursive: true }).filter((f) => /\.(cjs|py)$/.test(f)).map((f) => `src/depura/${f}`), 'src/idiomas/en.json', 'src/idiomas/es.json', 'package.json']) arquivos[extra] = fs.readFileSync(path.join(raiz, extra), 'utf8');
// O leitor de sintaxe de src/sintaxe.mjs, que /mutate, /prune e /trim usam. Os `*.js.js` dele só repetem os outros.
const hljs = 'node_modules/highlight.js';
for (const f of ['package.json', 'LICENSE', 'lib/index.js', 'lib/core.js', ...fs.readdirSync(path.join(raiz, hljs, 'lib/languages')).filter((f) => f.endsWith('.js') && !f.endsWith('.js.js')).map((f) => `lib/languages/${f}`)]) arquivos[`${hljs}/${f}`] = fs.readFileSync(path.join(raiz, hljs, f), 'utf8');
const versao = createHash('sha256').update(JSON.stringify(arquivos)).digest('hex').slice(0, 16);
fs.mkdirSync(path.dirname(process.argv[2]), { recursive: true });
fs.writeFileSync(process.argv[2], JSON.stringify({ versao, arquivos }));
