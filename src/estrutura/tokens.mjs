// O código separado em palavras, sem comentários: é daqui que sai a estrutura de um arquivo (estrutura.mjs).
// O highlight.js (sintaxe.mjs) lê 1,4 MB por segundo e não diz o que é nome nem o que é sinal; para um projeto inteiro isto precisa ser
// dezenas de vezes mais rápido. O que não fecha (aspas, chaves, parênteses) devolve null: de um arquivo lido pela metade não se diz nada.
export const [NOME, NUMERO, TEXTO, SINAL] = [1, 2, 3, 4];

const EXTENSOES = {
  js: 'js', mjs: 'js', cjs: 'js', jsx: 'js', ts: 'js', mts: 'js', cts: 'js', tsx: 'js', py: 'py', go: 'go', java: 'java', cs: 'cs', php: 'php', rb: 'rb', rs: 'rs',
  c: 'c', h: 'c', cc: 'c', cpp: 'c', cxx: 'c', hh: 'c', hpp: 'c', hxx: 'c',
};
/** A família de um arquivo que sabemos ler, ou null. JavaScript e TypeScript são uma só; C e C++ também. */
export function familia(caminho) {
  const nome = caminho.slice(caminho.lastIndexOf('/') + 1);
  const ext = nome.slice(nome.lastIndexOf('.') + 1).toLowerCase();
  return !nome.includes('.') || nome.endsWith('.min.js') || !Object.hasOwn(EXTENSOES, ext) ? null : EXTENSOES[ext];
}

/** O número de um sinal ("{", "=>"), para comparar sem criar texto. */
export const cod = (t) => t.charCodeAt(0) + (t.length > 1 ? t.charCodeAt(1) * 256 : 0) + (t.length > 2 ? t.charCodeAt(2) * 65536 : 0);
const JUNTOS = ['=>', '==', '===', '!=', '!==', '<=', '>=', '::', '->', ':=', '...', '&&', '||', '??', '?.', '++', '--', '+=', '-=', '*=', '/=', '|=', '&=', '%=', '^=', '**', '||=', '&&=', '??=', '**='];
const DOIS = new Set(JUNTOS.filter((t) => t.length === 2).map(cod));
const TRES = new Set(JUNTOS.filter((t) => t.length === 3).map(cod));
const ABRE = { 40: 41, 91: 93, 123: 125 }; // ( [ {

const LETRA = new Uint8Array(128); // 1: começa um nome; 2: só continua (algarismo)
for (let c = 0; c < 128; c++) LETRA[c] = (c >= 97 && c <= 122) || (c >= 65 && c <= 90) || c === 95 || c === 36 ? 1 : c >= 48 && c <= 57 ? 2 : 0;
const deNome = (c) => (c < 128 ? LETRA[c] > 0 : c > 160);
const ANTES_DE_REGEX = new Set(['return', 'typeof', 'case', 'in', 'of', 'delete', 'void', 'throw', 'new', 'else', 'do', 'yield', 'await', 'instanceof', 'and', 'or', 'not', 'if', 'unless', 'when', 'while', 'until', 'puts']);

/** { s, n, tipo, ini, fim, cod, par, nova, includes }, um valor por palavra. `par`: a posição do par de uma chave; `nova`: é a primeira da linha. */
export function separa(texto, l) {
  const s = texto.includes('\r') ? texto.replaceAll('\r\n', '\n') : texto;
  const [N, tipo, ini, fim, cods, par, nova, pilha, includes] = [s.length, [], [], [], [], [], [], [], []];
  const [comBarra, comCerquilha] = [l !== 'py' && l !== 'rb', l === 'py' || l === 'rb' || l === 'php'];
  const diretiva = l === 'c' || l === 'cs';
  const condicoes = []; // #if abertos
  let [i, linhaNova, moldes, embutidos] = [s.charCodeAt(0) === 0xfeff ? 1 : 0, true, 0, []];
  const poe = (t, a, b, c = 0) => { tipo.push(t); ini.push(a); fim.push(b); cods.push(c); par.push(-1); nova.push(linhaNova); linhaNova = false; i = b; };
  const ate = (alvo, de) => { const f = s.indexOf(alvo, de); return f < 0 ? N : f; };

  /** O fim de um texto entre aspas que começa em `de` (depois da aspa). -1: não fecha. `buraco`: o sinal que abre código dentro dele. */
  const aspas = (de, q, { varias = false, buraco = 0, escapa = true } = {}) => {
    for (let k = de; k < N; k++) {
      const c = s.charCodeAt(k);
      if (c === 92 && escapa) k++;
      else if (c === q) return k + 1;
      else if (c === 10 && !varias) return -1;
      else if (buraco && c === buraco && s.charCodeAt(k + 1) === (buraco === 123 && l === 'php' ? 36 : 123) && l !== 'cs') { k = fechaBuraco(k + (l === 'php' ? 1 : 2)); if (k < 0) return -1; }
      else if (buraco && l === 'cs' && c === 123) { if (s.charCodeAt(k + 1) === 123) k++; else { k = fechaBuraco(k + 1); if (k < 0) return -1; } }
    }
    return -1;
  };
  const fechaBuraco = (k) => {
    for (let nivel = 1; k < N; k++) {
      const c = s.charCodeAt(k);
      if (c === 123) nivel++;
      else if (c === 125) { if (!--nivel) return k; }
      else if (c === 34 || c === 39) { const f = aspas(k + 1, c, { varias: true }); if (f < 0) return -1; k = f - 1; }
    }
    return -1;
  };
  /** Um pedaço de `molde` do JavaScript, até o fim ou até o próximo ${. */
  const molde = (de) => {
    for (let k = de; k < N; k++) {
      const c = s.charCodeAt(k);
      if (c === 92) k++;
      else if (c === 96) { poe(TEXTO, de - 1, k + 1); return true; }
      else if (c === 36 && s.charCodeAt(k + 1) === 123) { poe(TEXTO, de - 1, k); pilha.push(-tipo.length - 1); moldes++; poe(SINAL, k + 1, k + 2, 123); return true; }
    }
    return false;
  };
  const cabeRegex = () => {
    const u = tipo.length - 1;
    if (u < 0) return true;
    if (l === 'rb' && fim[u] === i && cods[u] === 58) return false; // :/
    if (tipo[u] === NOME) return ANTES_DE_REGEX.has(s.slice(ini[u], fim[u])) || (l === 'rb' && fim[u] < i && s[i + 1] !== ' ' && s[i + 1] !== '=' && s.slice(ini[u], fim[u]) !== 'def');
    return tipo[u] === SINAL && ![41, 93, 125, 60, 62].includes(cods[u]); // depois de < ou >, é a barra de uma marca do JSX
  };
  const regex = (de) => {
    for (let k = de, classe = false; k < N; k++) {
      const c = s.charCodeAt(k);
      if (c === 10 && l !== 'rb') return -1;
      if (c === 92) k++;
      else if (c === 91) classe = true;
      else if (c === 93) classe = false;
      else if (c === 47 && !classe) { k++; while (k < N && LETRA[s.charCodeAt(k)] === 1) k++; return k; }
    }
    return -1;
  };

  if (l === 'php') { const a = s.indexOf('<?'); if (a < 0) return null; i = a + (s.startsWith('<?php', a) ? 5 : s.startsWith('<?=', a) ? 3 : 2); }
  while (i < N) {
    const c = s.charCodeAt(i);
    if (c === 10) {
      linhaNova = true; i++;
      for (const { id, recua } of embutidos) { // o texto de um <<~FIM do Ruby começa na linha seguinte
        for (;;) {
          if (i >= N) return null;
          const f = ate('\n', i);
          const crua = s.slice(i, f);
          i = Math.min(N, f + 1);
          if ((recua ? crua.trim() : crua) === id) break;
        }
      }
      embutidos = [];
      continue;
    }
    if (c === 32 || c === 9 || c === 13 || c === 12 || c === 160) { i++; continue; }
    const d = s.charCodeAt(i + 1);
    // ---------- comentários ----------
    if (c === 47 && comBarra) {
      if (d === 47) { let f = ate('\n', i); if (l === 'php') { const g = s.indexOf('?>', i); if (g >= 0 && g < f) f = g; } i = f; continue; }
      if (d === 42) {
        let f = s.indexOf('*/', i + 2);
        if (l === 'rs') for (let abre = s.indexOf('/*', i + 2); abre >= 0 && abre < f; abre = s.indexOf('/*', abre + 2)) { f = s.indexOf('*/', f + 2); if (f < 0) break; }
        if (f < 0) return null;
        if (!linhaNova && s.slice(i, f).includes('\n')) linhaNova = true;
        i = f + 2;
        continue;
      }
    }
    if (c === 35) {
      if (comCerquilha && !(l === 'php' && d === 91)) { let f = ate('\n', i); if (l === 'php') { const g = s.indexOf('?>', i); if (g >= 0 && g < f) f = g; } i = f; continue; }
      if (l === 'js' && s.startsWith('#!', i) && !tipo.length) { i = ate('\n', i); continue; }
      if (diretiva && linhaNova) {
        let f = ate('\n', i);
        while (s.charCodeAt(f - 1) === 92 && f < N) f = ate('\n', f + 1);
        const [palavra] = s.slice(i + 1, f).trimStart().split(/[\s("<]/, 1);
        if (palavra === 'include') { const alvo = s.slice(i, f).split('"')[1]; if (alvo) includes.push(alvo); }
        i = f;
        if (palavra.startsWith('if')) condicoes.push(1);
        else if (palavra === 'endif') condicoes.pop();
        else if (palavra === 'else' || palavra === 'elif') { // só o primeiro lado de um #if: os dois juntos não fechariam as chaves
          for (let nivel = 1; nivel && i < N;) {
            const p = s.slice(i + 1, i = ate('\n', i + 1)).trimStart();
            if (p[0] !== '#') continue;
            const q = p.slice(1).trimStart();
            if (q.startsWith('if')) nivel++; else if (q.startsWith('endif')) nivel--;
          }
          condicoes.pop();
        }
        continue;
      }
    }
    if (l === 'rb' && linhaNova && s.startsWith('=begin', i) && s[i - 1] === '\n') { const f = s.indexOf('\n=end', i); if (f < 0) return null; i = ate('\n', f + 1); continue; }
    if (l === 'py' && c === 92 && d === 10) { i += 2; continue; }
    if (l === 'php' && c === 63 && d === 62) { const a = s.indexOf('<?', i + 2); poe(SINAL, i, i + 1, 59); if (a < 0) break; i = a + (s.startsWith('<?php', a) ? 5 : s.startsWith('<?=', a) ? 3 : 2); linhaNova = true; continue; }
    // ---------- textos ----------
    if (c === 34 || c === 39) {
      let f;
      if (l === 'rs' && c === 39) {
        if (d === 92) f = aspas(i + 1, 39);
        else { const largo = s.codePointAt(i + 1) > 0xffff ? 2 : 1; if (s.charCodeAt(i + 1 + largo) !== 39) { let k = i + 1; while (deNome(s.charCodeAt(k))) k++; poe(NOME, i, k); continue; } f = i + 2 + largo; }
      } else if ((l === 'py' || l === 'java' || l === 'cs') && s.charCodeAt(i + 1) === c && s.charCodeAt(i + 2) === c && (l === 'py' || c === 34)) {
        let q = 3;
        while (l === 'cs' && s.charCodeAt(i + q) === 34) q++;
        const alvo = s.slice(i, i + q);
        let k = i + q;
        for (;; k++) { k = s.indexOf(alvo, k); if (k < 0) return null; let b = k; while (l !== 'cs' && s.charCodeAt(b - 1) === 92) b--; if ((k - b) % 2 === 0) break; }
        f = k + q;
        while (l === 'cs' && s.charCodeAt(f) === 34) f++;
      } else f = aspas(i + 1, c, { varias: ['php', 'rb', 'rs'].includes(l), buraco: c === 34 ? { rb: 35, php: 123 }[l] : 0 });
      if (f < 0) { if (l !== 'js') return null; poe(SINAL, i, i + 1, c); continue; } // apóstrofo no texto de um JSX
      poe(TEXTO, i, f);
      continue;
    }
    if (c === 96) {
      if (l === 'js') { if (!molde(i + 1)) return null; continue; }
      if (l === 'go' || l === 'rb' || l === 'php') { const f = aspas(i + 1, 96, { varias: true, escapa: l !== 'go' }); if (f < 0) return null; poe(TEXTO, i, f); continue; }
    }
    if (l === 'cs' && (c === 36 || c === 64)) {
      let k = i;
      while (s[k] === '$' || s[k] === '@') k++;
      if (s[k] === '"') {
        const pre = s.slice(i, k);
        let f;
        if (s.startsWith('"""', k)) { let q = 3; while (s[k + q] === '"') q++; f = s.indexOf(s.slice(k, k + q), k + q); if (f < 0) return null; f += q; while (s[f] === '"') f++; }
        else for (f = k + 1; ; f++) { // "" é uma aspa dentro de um @"…"
          f = aspas(f, 34, { varias: pre.includes('@'), buraco: pre.includes('$') ? 123 : 0, escapa: !pre.includes('@') });
          if (f < 0) return null;
          if (!pre.includes('@') || s[f] !== '"') break;
        }
        poe(TEXTO, i, f);
        continue;
      }
      if (c === 64) { i++; continue; } // @class
    }
    if (l === 'php' && c === 60 && s.startsWith('<<<', i)) {
      const m = /^<<<[ \t]*(["']?)(\w+)\1\n/.exec(s.slice(i, i + 200));
      if (m) {
        const f = new RegExp(`\\n[ \\t]*${m[2]}\\b`, 'g');
        f.lastIndex = i + m[0].length - 1;
        if (!f.exec(s)) return null;
        poe(TEXTO, i, f.lastIndex);
        continue;
      }
    }
    if (l === 'rb') {
      if (c === 60 && d === 60) {
        const m = /^<<([~-]?)(["'`]?)([A-Za-z_]\w*)\2/.exec(s.slice(i, i + 100));
        if (m && (m[1] || m[2] || /^[A-Z]/.test(m[3])) && tipo.at(-1) !== NUMERO) { embutidos.push({ id: m[3], recua: Boolean(m[1]) }); poe(TEXTO, i, i + m[0].length); continue; }
      }
      const u = tipo.length - 1;
      const valor = u >= 0 && !linhaNova && (tipo[u] !== SINAL || [41, 93, 125].includes(cods[u]));
      if (c === 37 && (!valor || (tipo[u] === NOME && fim[u] < i && d !== 32 && d !== 61))) {
        const m = /^%[wWiIqQrsx]?([([{<|!/])/.exec(s.slice(i, i + 3));
        if (m) {
          const [a, z] = [m[1], { '(': ')', '[': ']', '{': '}', '<': '>' }[m[1]] ?? m[1]];
          let k = i + m[0].length;
          for (let nivel = 1; k < N; k++) { if (s[k] === '\\') k++; else if (s[k] === z) { if (!--nivel) break; } else if (s[k] === a) nivel++; }
          if (k >= N) return null;
          poe(TEXTO, i, k + 1);
          continue;
        }
      }
      if (c === 36 && !deNome(d)) { poe(NOME, i, i + 2); continue; } // $` e $'
      if (c === 63 && !valor && deNome(d) && !deNome(s.charCodeAt(i + 2))) { poe(TEXTO, i, i + 2); continue; }
    }
    if ((l === 'js' || l === 'rb') && c === 47 && cabeRegex()) { const f = regex(i + 1); if (f > 0) { poe(TEXTO, i, f); continue; } }
    // ---------- nomes e números ----------
    if (c < 128 ? LETRA[c] === 1 : c > 160) {
      let k = i + 1;
      while (k < N && deNome(s.charCodeAt(k))) k++;
      const q = s.charCodeAt(k);
      if ((q === 34 || q === 39) && k - i <= 3) { // r"…", f'…', b"…", R"(…)"
        const pre = s.slice(i, k).toLowerCase();
        if (l === 'py' && ['r', 'b', 'f', 'u', 'rb', 'br', 'fr', 'rf', 't', 'tr', 'rt'].includes(pre)) {
          let f;
          if (s.charCodeAt(k + 1) === q && s.charCodeAt(k + 2) === q) {
            const alvo = s.slice(k, k + 3);
            for (f = k + 3; ; f++) { f = s.indexOf(alvo, f); if (f < 0) return null; let b = f; while (s.charCodeAt(b - 1) === 92) b--; if ((f - b) % 2 === 0) break; }
            f += 3;
          } else f = aspas(k + 1, q);
          if (f < 0) return null;
          poe(TEXTO, i, f);
          continue;
        }
        if (l === 'c' && pre.endsWith('r') && q === 34) { const a = s.indexOf('(', k); const f = s.indexOf(`)${s.slice(k + 1, a)}"`, a); if (a < 0 || f < 0) return null; poe(TEXTO, i, f + a - k + 1); continue; }
        if (l === 'rs' && ['r', 'b', 'br', 'c', 'cr'].includes(pre)) { const f = aspas(k + 1, q, { varias: true, escapa: !pre.includes('r') }); if (f < 0) return null; poe(TEXTO, i, f); continue; }
      }
      if (l === 'rs' && q === 35 && ['r', 'br'].includes(s.slice(i, k))) {
        let a = k;
        while (s[a] === '#') a++;
        if (s[a] === '"') { const alvo = `"${s.slice(k, a)}`; const f = s.indexOf(alvo, a + 1); if (f < 0) return null; poe(TEXTO, i, f + alvo.length); continue; }
      }
      if (l === 'rb' && (q === 63 || q === 33) && s.charCodeAt(k + 1) !== 61) k++; // empty?
      poe(NOME, i, k);
      continue;
    }
    if (l === 'js' && c === 35 && deNome(d)) { let k = i + 2; while (k < N && deNome(s.charCodeAt(k))) k++; poe(NOME, i, k); continue; }
    if (LETRA[c] === 2 || (c === 46 && LETRA[d] === 2)) {
      let k = i + 1;
      for (; k < N; k++) {
        const x = s.charCodeAt(k);
        if (deNome(x) || (x === 46 && LETRA[s.charCodeAt(k + 1)] === 2) || ((x === 43 || x === 45) && (s[k - 1] === 'e' || s[k - 1] === 'E') && s[i + 1] !== 'x') || (x === 39 && l === 'c' && deNome(s.charCodeAt(k + 1)))) continue;
        break;
      }
      poe(NUMERO, i, k);
      continue;
    }
    // ---------- sinais ----------
    const dois = c + d * 256;
    if (DOIS.has(dois) || (c === 46 && d === 46)) {
      const tres = dois + s.charCodeAt(i + 2) * 65536;
      if (TRES.has(tres)) { poe(SINAL, i, i + 3, tres); continue; }
      if (DOIS.has(dois) && !(c === 63 && d === 46 && LETRA[s.charCodeAt(i + 2)] === 2)) { poe(SINAL, i, i + 2, dois); continue; }
    }
    if (c === 40 || c === 91 || c === 123) pilha.push(tipo.length);
    else if (c === 41 || c === 93 || c === 125) {
      let a = pilha.pop();
      if (a === undefined) return null;
      const doMolde = a < 0;
      if (doMolde) a = -a - 1;
      if (ABRE[cods[a]] !== c) return null;
      poe(SINAL, i, i + 1, c);
      [par[a], par[par.length - 1]] = [par.length - 1, a];
      if (doMolde) { moldes--; if (!molde(i)) return null; }
      continue;
    }
    poe(SINAL, i, i + 1, c);
  }
  if (pilha.length || moldes || embutidos.length) return null;
  return { s, l, n: tipo.length, tipo, ini, fim, cod: cods, par, nova, includes };
}
