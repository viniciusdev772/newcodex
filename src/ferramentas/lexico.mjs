// Separa um comando de shell em programas e palavras, seguindo as regras de aspas, escape e emenda do Bash e do PowerShell.
// Serve só à segurança (pacotes novos e ensaio): em vez de procurar texto solto, diz o que cada palavra é.
// O que só o shell sabe resolver (variável, subcomando) fica marcado em `certa: false`: quem usa decide o que fazer com a dúvida.
//
// Palavra: { t, certa, til, chaves, globs }. `t` é o texto sem as aspas; `til`: começa com ~ solto; `chaves`: {a,b} do Bash; `globs`: onde há * ? [ soltos.
// Comando: { palavras, redir: [{ op, alvo }], env: { NOME: palavra }, fim }. `fim` é o que vem depois dele: ; && || | &.
import path from 'node:path';

const RESERVADAS = new Set(['if', 'then', 'elif', 'else', 'fi', 'while', 'until', 'do', 'done', 'esac', '!', 'time']);
const LITERAIS = ['$true', '$false', '$null'];
const ehEspaco = (c) => c === ' ' || c === '\t' || c === '\r';
const ehDigito = (c) => c >= '0' && c <= '9';
const ehNome = (c) => c !== undefined && (ehDigito(c) || c === '_' || (c >= 'a' && c <= 'z') || (c >= 'A' && c <= 'Z'));

/** `simples` é falso quando há algo além de comandos em sequência: grupo, subcomando, laço, texto embutido, aspas abertas. Os comandos de dentro também saem na lista. */
export function separa(texto, sh) {
  const ps = sh === 'powershell' || sh === 'pwsh';
  const s = String(texto);
  const comandos = [];
  let simples = true;
  let i = 0;

  function bloco(ate) {
    let cmd, w;
    let espera = null; // redirecionamento à espera do alvo
    let embutidos = []; // <<FIM: as linhas seguintes são texto
    const novo = () => { cmd = { palavras: [], redir: [], env: {}, fim: '' }; };
    novo();
    const palavra = () => (w ??= { t: '', certa: true, til: false, chaves: false, globs: [], nua: true });
    const poe = (c) => { palavra().t += c; };
    const cita = () => { const p = palavra(); if (p.nua) { p.nua = false; p.nuas = p.t.length; } }; // daqui em diante há aspas ou escape
    const fechaPalavra = () => {
      if (!w) return;
      const { nua, nuas = w.t.length, ...p } = w;
      w = undefined;
      if (espera) {
        if (espera === '<<' || espera === '<<-') embutidos.push({ fim: p.t, tabs: espera === '<<-' }); else cmd.redir.push({ op: espera, alvo: p });
        espera = null;
        return;
      }
      if (!cmd.palavras.length && nua) {
        if (!ps && (RESERVADAS.has(p.t) || p.t === '{' || p.t === '}')) { simples = false; return; }
      }
      const igual = p.t.indexOf('=');
      if (!ps && !cmd.palavras.length && igual > 0 && igual < nuas && !ehDigito(p.t[0]) && [...p.t.slice(0, igual)].every(ehNome)) { cmd.env[p.t.slice(0, igual)] = { ...p, t: p.t.slice(igual + 1) }; return; }
      if (ps && !cmd.palavras.length && nua && p.t.startsWith('$') && p.t.includes('=')) { // $x=npm install
        simples = false;
        p.t = p.t.slice(p.t.indexOf('=') + 1);
        p.certa = !p.t.includes('$');
        if (!p.t) return;
      }
      cmd.palavras.push(p);
      // $x = comando: o que roda é o que vem depois do sinal.
      if (ps && cmd.palavras.length === 2 && cmd.palavras[1].t === '=' && cmd.palavras[0].t.startsWith('$')) { cmd.palavras = []; simples = false; }
    };
    const fechaComando = (fim) => {
      fechaPalavra();
      if (espera) { simples = false; espera = null; }
      cmd.fim = fim;
      if (cmd.palavras.length || cmd.redir.length || Object.keys(cmd.env).length) comandos.push(cmd);
      novo();
    };
    const dentroDe = (fim) => { const ini = i; simples = false; bloco(fim); palavra().t += s.slice(ini, i); w.certa = false; };
    /** Em $: devolve true se era uma expansão. `i` está no $. */
    const expande = () => {
      const n = s[i + 1];
      if (n === '(') {
        if (!ps && s[i + 2] === '(') { // conta: $((1+2))
          const f = s.indexOf('))', i);
          palavra().t += s.slice(i, f < 0 ? s.length : f + 2); i = f < 0 ? s.length : f + 2; w.certa = false; simples = false;
          return true;
        }
        i += 2; dentroDe(')');
        return true;
      }
      if (n === '{') {
        const f = s.indexOf('}', i);
        palavra().t += s.slice(i, f < 0 ? s.length : f + 1); i = f < 0 ? s.length : f + 1; w.certa = false;
        return true;
      }
      if (!ehNome(n) && !(n && (ps ? '$?^' : '$?!#@*-').includes(n))) return false;
      let f = i + 2;
      if (ehNome(n)) while (ehNome(s[f]) || (ps && s[f] === ':' && ehNome(s[f + 1]))) f++;
      const nome = s.slice(i, f);
      palavra().t += nome;
      if (!(ps && LITERAIS.includes(nome.toLowerCase()))) w.certa = false;
      i = f;
      return true;
    };
    const aspasDuplas = () => {
      cita();
      for (i++; i < s.length && s[i] !== undefined;) {
        const c = s[i];
        if (c === '"') { if (ps && s[i + 1] === '"') { poe('"'); i += 2; continue; } i++; return; }
        if (ps ? c === '`' : c === '\\' && '$`"\\\n'.includes(s[i + 1])) { if (s[i + 1] !== '\n') poe(s[i + 1] ?? ''); i += 2; continue; }
        if (!ps && c === '`') { i++; dentroDe('`'); continue; }
        if (c === '$' && expande()) continue;
        poe(c); i++;
      }
      simples = false;
    };

    while (i < s.length) {
      const c = s[i];
      if (ate && c === ate) { fechaComando(''); i++; return; }
      if (c === '\n') {
        fechaComando(';');
        i++;
        for (const { fim, tabs } of embutidos) {
          simples = false;
          for (;;) {
            if (i >= s.length) break;
            const f = s.indexOf('\n', i);
            const l = s.slice(i, f < 0 ? s.length : f).replace(/\r$/, '');
            i = f < 0 ? s.length : f + 1;
            if ((tabs ? l.replace(/^\t+/, '') : l) === fim) break;
          }
        }
        embutidos = [];
        continue;
      }
      if (ehEspaco(c)) { fechaPalavra(); i++; continue; }
      if (c === '#' && !w) { const f = s.indexOf('\n', i); i = f < 0 ? s.length : f; continue; }
      if (ps && c === '<' && s[i + 1] === '#') { const f = s.indexOf('#>', i); i = f < 0 ? s.length : f + 2; continue; }
      if (c === (ps ? '`' : '\\')) {
        if (s[i + 1] === '\n') i += 2;
        else if (s[i + 1] === '\r' && s[i + 2] === '\n') i += 3;
        else { cita(); poe(s[i + 1] ?? ''); i += 2; }
        continue;
      }
      if (ps && c === '@' && !w && (s[i + 1] === "'" || s[i + 1] === '"') && ['\n', '\r'].includes(s[i + 2])) { // @' … '@
        const q = s[i + 1];
        const f = s.indexOf(`\n${q}@`, i);
        const corpo = s.slice(s.indexOf('\n', i) + 1, f < 0 ? s.length : Math.max(f, s.indexOf('\n', i) + 1));
        cita(); w.t = corpo; w.certa = q === "'" || !corpo.includes('$');
        if (f < 0) simples = false;
        i = f < 0 ? s.length : f + 3;
        continue;
      }
      if (c === "'") {
        cita();
        let f = i + 1;
        for (; f < s.length; f++) { if (s[f] !== "'") w.t += s[f]; else if (ps && s[f + 1] === "'") { w.t += "'"; f++; } else break; }
        if (f >= s.length) simples = false;
        i = f + 1;
        continue;
      }
      if (c === '"') { aspasDuplas(); continue; }
      if (!ps && c === '`') { i++; dentroDe('`'); continue; }
      if (c === '$') {
        if (!ps && (s[i + 1] === "'" || s[i + 1] === '"')) { i++; palavra().certa = false; continue; } // $'a\tb' e $"a": o cifrão não faz parte do texto, e os escapes ficam por conta do shell
        if (expande()) continue;
        poe(c); i++;
        continue;
      }
      if (c === '>' || c === '<' || (c === '&' && s[i + 1] === '>') || (ps && c === '*' && !w && s[i + 1] === '>')) {
        if (!ps && (c === '<' || c === '>') && s[i + 1] === '(') { fechaPalavra(); i += 2; dentroDe(')'); continue; }
        if (w?.nua && w.t.length && [...w.t].every(ehDigito)) w = undefined; else fechaPalavra(); // 2>
        if (c === '&' || c === '*') i++;
        let op = s[i++];
        while ((s[i] === op || (op.length === 1 && !ps && s[i] === '|')) && op.length < 3) op += s[i++];
        if (op === '<<' && s[i] === '-') op += s[i++];
        if (s[i] === '&') { // 2>&1 não é arquivo; no Bash, >&arquivo é
          i++;
          if (ehDigito(s[i]) || s[i] === '-') { while (ehDigito(s[i]) || s[i] === '-') i++; continue; }
        }
        espera = op;
        continue;
      }
      if (c === ';' || c === '|' || c === '&') {
        if (ps && c === '&' && !cmd.palavras.length && !w && s[i + 1] !== '&') { i++; continue; } // & "programa"
        const op = s[i + 1] === c && c !== ';' ? c + c : c;
        i += op.length;
        if (op === '|' && !ps && s[i] === '&') i++;
        fechaComando(op);
        continue;
      }
      if (ps && c === ',') { fechaPalavra(); i++; continue; }
      if (ps && !w && c === '@' && (s[i + 1] === '(' || s[i + 1] === '{')) { i++; continue; }
      if (c === '(' || c === ')' || (ps && (c === '{' || c === '}'))) { simples = false; fechaComando(';'); i++; continue; }
      const p = palavra();
      if (c === '*' || c === '?' || c === '[') p.globs.push(p.t.length);
      if (c === '~' && !p.t && p.nua) p.til = true;
      if (!ps && (c === '{' || c === '}')) p.chaves = true;
      p.t += c;
      i++;
    }
    if (ate) simples = false;
    fechaComando('');
  }

  bloco(null);
  return { comandos, simples };
}

/** "C:\\nodejs\\npm.cmd" -> "npm". */
export const nomeDe = (t) => { const n = t.split(/[\\/]/).pop().toLowerCase(); return ['.exe', '.cmd', '.bat', '.ps1', '.com'].includes(path.extname(n)) ? n.slice(0, -4) : n; };

const INVOLUCROS = { sudo: ['-u', '-g', '-h', '-p', '-C'], doas: ['-u', '-C'], env: ['-u', '-C', '-S'], nohup: [], command: [], builtin: [], exec: ['-a'], nice: ['-n'], timeout: ['-s', '-k'], corepack: [], winpty: [] };
const SHELLS = { bash: 'bash', sh: 'bash', zsh: 'bash', dash: 'bash', powershell: 'powershell', pwsh: 'pwsh', cmd: 'cmd' };

/** Os programas que rodam de verdade: tira sudo, env e parecidos, e abre bash -c "…", powershell -Command "…" e cmd /c. */
export function programas(texto, sh, fundo = 0) {
  const { comandos } = separa(texto, sh);
  return comandos.flatMap((c) => {
    let ps = c.palavras;
    const env = { ...c.env };
    let nome = '';
    for (;;) {
      if (!ps.length) return Object.keys(env).length ? [{ nome: '', args: [], env, fim: c.fim }] : [];
      nome = ps[0].certa ? nomeDe(ps[0].t) : '';
      if (!Object.hasOwn(INVOLUCROS, nome)) break;
      const comValor = INVOLUCROS[nome];
      ps = ps.slice(1);
      while (ps.length) {
        const { t } = ps[0];
        const igual = t.indexOf('=');
        if (t.startsWith('-')) ps = ps.slice(comValor.includes(t) ? 2 : 1);
        else if (nome === 'env' && igual > 0) { env[t.slice(0, igual)] = { ...ps[0], t: t.slice(igual + 1) }; ps = ps.slice(1); } else break;
      }
      if (nome === 'timeout') ps = ps.slice(1); // a duração
    }
    const args = ps.slice(1);
    if (Object.hasOwn(SHELLS, nome) && fundo < 3) {
      const i = args.findIndex(({ t }) => { const o = t.toLowerCase(); return nome === 'cmd' ? o === '/c' || o === '/k' : SHELLS[nome] === 'bash' ? o.startsWith('-') && !o.startsWith('--') && o.endsWith('c') : ['-c', '-command', '/c', '/command'].includes(o); });
      const resto = args.slice(i + 1);
      if (i >= 0 && resto.length && resto[0].certa) {
        const dele = SHELLS[nome] === 'cmd' ? 'bash' : SHELLS[nome];
        const codigo = resto.length === 1 || dele === 'bash' && nome !== 'cmd' ? resto[0].t : resto.map((p) => p.t).join(' ');
        return programas(nome === 'cmd' ? codigo.replaceAll('\\', '/') : codigo, dele, fundo + 1).map((p) => ({ ...p, env: { ...env, ...p.env } }));
      }
    }
    return [{ nome, args, env, fim: c.fim }];
  });
}
