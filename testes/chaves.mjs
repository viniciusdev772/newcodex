// Acha no código cada tr`...` e devolve a chave dele. Usado por teste-idioma.mjs; rodado sozinho, não faz nada.
import fs from 'node:fs';

/** O fim de um template que começa em `i` (na crase), pulando o que há dentro de ${}, e a chave dele. */
function template(s, i) {
  let bruto = '';
  let n = 0;
  for (i++; s[i] !== '`'; i++) {
    if (i >= s.length) throw new Error('template sem fim');
    if (s[i] === '\\') { bruto += s[i] + s[++i]; continue; }
    if (s[i] === '$' && s[i + 1] === '{') { i = expressao(s, i + 2); bruto += `{${n++}}`; continue; }
    bruto += s[i];
  }
  return { fim: i, chave: Function(`return \`${bruto}\``)() };
}

/** De dentro de um ${ até a chave que o fecha. */
function expressao(s, i) {
  for (let fundo = 0; ; i++) {
    const c = s[i];
    if (c === '`') i = template(s, i).fim;
    else if (c === "'" || c === '"') { for (i++; s[i] !== c; i++) if (s[i] === '\\') i++; }
    else if (c === '/' && /[(,=:[!&|?{;]\s*$/.test(s.slice(Math.max(0, i - 3), i))) { for (let classe = false, k = i + 1; ; k++) { if (s[k] === '\\') k++; else if (s[k] === '[') classe = true; else if (s[k] === ']') classe = false; else if (s[k] === '/' && !classe) { i = k; break; } } }
    else if (c === '{') fundo++;
    else if (c === '}' && !fundo--) return i;
  }
}

export function chaves(raiz) {
  const saida = new Map();
  for (const f of fs.globSync('src/**/*.mjs', { cwd: raiz })) {
    const s = fs.readFileSync(`${raiz}/${f}`, 'utf8').replace(/^\s*(\/\/|\*|\/\*\*).*$/gm, '');
    for (const m of s.matchAll(/\btr`/g)) { const { chave } = template(s, m.index + 2); saida.set(chave, [...saida.get(chave) ?? [], f]); }
  }
  return saida;
}
