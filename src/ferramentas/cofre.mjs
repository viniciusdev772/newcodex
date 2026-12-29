// O cofre: o provedor do modelo nunca recebe os valores secretos dos arquivos .env. Ele vê <SECRET:NOME>, e o valor volta aqui,
// só na hora em que uma ferramenta roda. Tudo por igualdade exata com o que está nos arquivos: nada adivinha o que "parece" uma chave.
//
// O que é escondido, com 12 caracteres ou mais (menos que isso, trocar estragaria texto comum):
// - o valor inteiro, salvo número, caminho que existe, e o que também está num .env.example ao lado ou na raiz: isso é público;
// - de um endereço (URL), só a senha, o usuário sem senha e os pedaços compridos: o resto continua à vista;
// - de 12 a 23 caracteres, só se o Git não tiver o mesmo texto no código: "America/Sao_Paulo" e o nome do projeto ficam à vista.
// A pessoa muda qualquer um em /secrets. Limites conhecidos: valor curto, transformado (cortado, invertido, hex) ou dentro de imagem e PDF passa.
import { spawnSync } from 'node:child_process';
import fs from 'node:fs';
import path from 'node:path';
import { tr } from '../idioma.mjs';
import { ignoradas } from './ferramentas.mjs';
import { contemPastaPessoal } from './fotos.mjs';
import { pastas } from './pastas.mjs';
import { fazTroca, marcasEm, trocaMarcas } from './mascara.mjs';

const MINIMO = 12;
const LONGO = 24;
const RETIDO = '[withheld by the harness: this text could not be checked for secrets]';
const GRANDE = 1e6; // um .env maior que isto não é um .env
const RECENTE = 2000; // ms: arquivo mudado há menos que isto é lido de novo, a data pode não ter andado
/** O que não é texto de conversa: trocar algo aqui quebraria o pedido, e um segredo não chega a estes campos. */
const FIXOS = new Set(['model', 'type', 'role', 'status', 'id', 'call_id', 'name', 'namespace', 'encrypted_content', 'prompt_cache_key', 'session_id', 'previous_response_id', 'de']);

const EXEMPLOS = new Set(['example', 'sample', 'template', 'dist', 'defaults', 'schema']);
const ehExemplo = (nome) => nome.split('.').some((p) => EXEMPLOS.has(p));
/** .env, .env.local, .envrc, prod.env. */
export const ehEnv = (p) => { const n = path.basename(p).toLowerCase(); return (n === '.env' || n === '.envrc' || n.startsWith('.env.') || n.endsWith('.env')) && !ehExemplo(n); };
const ehModelo = (n) => { n = n.toLowerCase(); return (n.startsWith('.env') || n.endsWith('.env')) && ehExemplo(n); };

// ---------- leitura do .env ----------

const ESCAPES = { n: '\n', r: '\r', t: '\t' };
const CHAVE = /^\s*(?:export\s+)?([\w.-]+)(?:\s*=|:\s)[ \t]*/;

/** Linhas KEY=valor, com export, aspas (inclusive de várias linhas), comentários e CRLF. Devolve { nome, valor, cru } na ordem do arquivo; `cru` é como está escrito. */
export function leEnv(texto) {
  const t = texto.replace(/^\uFEFF/, '').replace(/\r\n?/g, '\n');
  const pares = [];
  for (let i = 0; i < t.length;) {
    let fim = t.indexOf('\n', i);
    if (fim < 0) fim = t.length;
    const m = CHAVE.exec(t.slice(i, fim));
    if (!m) { i = fim + 1; continue; }
    const ini = i + m[0].length;
    const aspas = t[ini];
    if (`"'\``.includes(aspas ?? ' ')) {
      let f = ini + 1;
      while (f < t.length && t[f] !== aspas) f += aspas === '"' && t[f] === '\\' ? 2 : 1;
      if (f < t.length) {
        const cru = t.slice(ini + 1, f);
        pares.push({ nome: m[1], cru, valor: aspas === '"' ? cru.replace(/\\([\s\S])/g, (e, c) => ESCAPES[c] ?? ('"\\$`'.includes(c) ? c : e)) : cru });
        // Uma aspa esquecida engoliria as linhas seguintes: se dentro há outra KEY=valor, elas também são lidas. Sobrar é seguro.
        if (!cru.split('\n').slice(1).some((l) => CHAVE.exec(l)?.[0].length < l.length)) fim = t.indexOf('\n', f);
        i = fim < 0 ? t.length : fim + 1;
        continue;
      }
    }
    // Sem aspas (ou com uma que não fecha): até o fim da linha ou um comentário.
    const cru = t.slice(ini, fim).replace(/(^|\s)#.*$/, '').trim();
    pares.push({ nome: m[1], cru, valor: cru });
    i = fim + 1;
  }
  return pares.filter((p) => p.cru);
}

/** O `echo` do PowerShell 5.1 grava em UTF-16. */
function textoDoArquivo(p) {
  const b = fs.readFileSync(p);
  if (b[0] === 0xff && b[1] === 0xfe) return b.toString('utf16le');
  return b.toString('utf8');
}

// ---------- o que esconder de um valor ----------

const ehNumero = (v) => v.length < LONGO && /^[+-]?[\d.,_]+$/.test(v);
const ehReferencia = (v) => /^\$(\w+|\{[^}]*\})$/.test(v);
const ehCaminho = (v) => (/^(\.{0,2}\/(?!\/)|\.{0,2}\\(?!\\)|~\/|[a-z]:[\\/])/i.test(v)) && !v.includes('\n') && fs.existsSync(v);
const decodifica = (s) => { try { return decodeURIComponent(s); } catch { return s; } };

/** Um valor em partes que podem ser segredo: { sufixo, valor, cru, em }. `em` é o lugar exato onde um valor curto demais ainda pode ser trocado. */
function partes({ valor, cru }) {
  if (ehNumero(valor) || ehReferencia(valor)) return { motivo: 'config', partes: [] };
  if (/^[a-z][\w+.-]*:\/\//i.test(valor) && !/\s/.test(valor) && URL.canParse(valor)) {
    const [, resto] = valor.split(/:\/\/([\s\S]*)/);
    const corte = resto.search(/[/?#]/);
    const [dono, cauda] = corte < 0 ? [resto, ''] : [resto.slice(0, corte), resto.slice(corte)];
    const arroba = dono.lastIndexOf('@');
    const saida = [];
    if (arroba >= 0) {
      const [usuario, ...s] = dono.slice(0, arroba).split(':');
      const senha = s.join(':');
      if (senha && !ehReferencia(senha)) saida.push({ sufixo: '.password', valor: decodifica(senha), cru: senha, em: [':', dono.slice(arroba)] });
      else if (usuario) saida.push({ sufixo: '.user', valor: decodifica(usuario), cru: usuario }); // Sentry: a chave vai no lugar do usuário
    }
    const [caminho, ...q] = cauda.split(/[?#&]/);
    caminho.split('/').forEach((s, i) => { if (s.length >= LONGO) saida.push({ sufixo: `.path${i}`, valor: decodifica(s), cru: s }); });
    q.forEach((s, i) => { const v = s.slice(s.indexOf('=') + 1); if (v.length >= MINIMO) saida.push({ sufixo: `.query${i + 1}`, valor: decodifica(v), cru: v }); });
    return { motivo: 'endereco', partes: saida };
  }
  if (ehCaminho(valor)) return { motivo: 'config', partes: [] };
  return { motivo: 'curto', partes: [{ sufixo: '', valor, cru },
    // Chave em várias linhas: uma busca ou um diff mostra uma linha por vez. As de BEGIN e END são iguais em toda chave.
    ...(valor.includes('\n') ? valor.split('\n').map((l, i) => ({ sufixo: `.line${i + 1}`, valor: l.trim(), cru: l.trim() })).filter((l) => !l.valor.startsWith('-----')) : [])] };
}

/** O valor e as codificações exatas em que ele costuma aparecer: { sufixo, texto }. */
function formas(valor, cru) {
  const todas = [['', valor], [':raw', cru], [':json', JSON.stringify(valor).slice(1, -1)]];
  if (valor.includes('\n')) todas.push([':crlf', valor.replaceAll('\n', '\r\n')]);
  try {
    const url = encodeURIComponent(valor);
    todas.push([':url', url], [':form', new URLSearchParams([['', valor]]).toString().slice(1)], [':urllow', url.replace(/%[0-9A-F]{2}/g, (x) => x.toLowerCase())]);
  } catch { /* meio par de UTF-16: não tem essa forma */ }
  // Sem o "=" do fim: assim serve com e sem ele. `echo $X | base64` leva junto a quebra de linha, e o comando dobra em 76 colunas.
  const b64 = [valor, `${valor}\n`].map((v) => Buffer.from(v).toString('base64').replace(/=+$/, ''));
  todas.push([':base64', b64[0]], [':base64nl', b64[1]], [':base64url', Buffer.from(valor).toString('base64url')]);
  if (b64[1].length > 76) b64.forEach((b, i) => todas.push([`:base64wrap${i || ''}`, b.replace(/.{76}(?=.)/g, '$&\n')]));
  return todas.map(([sufixo, texto]) => ({ sufixo, texto }));
}

// ---------- o cofre ----------

export class Cofre {
  constructor() { this.#zera(); }

  #zera() {
    this.raiz = undefined;
    this.config = {}; // { desligado, projetos: { pasta: { mostra: [nomes], protege: [nomes] } } }
    this.acrescentadas = new Set(); // pastas do /add-dir já olhadas
    this.pastas = new Map(); // pasta -> { em, envs, modelos }
    this.lidos = new Map(); // arquivo -> data e tamanho
    this.publicos = new Map(); // .env.example -> valores
    this.valores = new Map(); // id -> { nome, rel, atual: { valor, cru }, velhos: [] }
    this.noGit = new Map(); // valor -> está no código?
    this.escondidos = new Set(); // o que já foi escondido não volta a aparecer sozinho nesta sessão
    this.andou = 0;
    this.versao ??= 0; // nunca volta atrás: a thread da busca guarda a troca pela versão
    this.quebrado = null;
    this.herdados = null; // os de quem abriu este processo (/best, bench): nem todo .env vai para a cópia do projeto
    this.#monta();
  }

  // ---------- configuração ----------

  get ligado() { return !this.config.desligado; }
  get #daqui() { return this.config.projetos?.[process.cwd()] ?? {}; }

  configura(config) { this.config = config && typeof config === 'object' ? config : {}; this.#monta(); }

  /** Liga, desliga, ou decide um nome neste projeto. Devolve o que guardar na configuração. */
  liga(sim) { this.configura({ ...this.config, desligado: sim ? undefined : true }); return this.config; }
  decide(nome, esconde) {
    const { mostra = [], protege = [] } = this.#daqui;
    const sem = (l) => l.filter((n) => n !== nome);
    const novo = { mostra: esconde ? sem(mostra) : [...sem(mostra), nome], protege: esconde ? [...sem(protege), nome] : sem(protege) };
    this.configura({ ...this.config, projetos: { ...this.config.projetos, [process.cwd()]: novo } });
    return this.config;
  }

  // ---------- de onde vêm os valores ----------

  /** Barato, para cada passo: só olha as pastas já conhecidas. `anda` procura subpastas novas, no começo de um pedido. Nunca lança. */
  atualiza({ anda = false } = {}) {
    try {
      const raiz = process.cwd();
      if (this.raiz !== raiz) {
        const { config } = this;
        if (this.raiz) this.#zera();
        this.config = config;
        this.raiz = raiz;
        this.#poePasta(raiz);
        this.#acima(raiz);
        anda = true;
      }
      const outras = pastas().map((p) => p.pasta);
      const novas = outras.filter((p) => !this.acrescentadas.has(p));
      if (anda && Date.now() - this.andou > 60_000) {
        if (!contemPastaPessoal(raiz)) this.#anda(raiz);
        for (const p of outras) this.#anda(p);
      } else for (const p of novas) this.#anda(p);
      for (const p of novas) { this.acrescentadas.add(p); this.#poePasta(p); this.#acima(p); }
      for (const [p, s] of this.pastas) if (this.#olha(p, s)) this.falta = true;
      if (this.falta) this.#monta();
      this.quebrado = null;
    } catch (e) { this.quebrado = e; } // daqui em diante nada sai sem conferência: fica retido
    return this;
  }

  /** Um arquivo em que uma ferramenta vai mexer, ou que um comando cita: o .env ao lado dele também vale. */
  perto(caminhos) {
    let nova = false;
    for (const c of caminhos) {
      if (typeof c !== 'string' || /^[\\/]{2}/.test(c)) continue; // caminho de rede: só tocar nele já enviaria credenciais do Windows
      const p = path.resolve(c);
      try {
        for (let d = ehEnv(p) ? path.dirname(p) : p; ; d = path.dirname(d)) {
          if (this.pastas.size < 500 && fs.statSync(d, { throwIfNoEntry: false })?.isDirectory()) nova = this.#poePasta(d) || nova;
          if (path.dirname(d) === d || ![this.raiz, ...pastas().flatMap((x) => [x.pasta, x.real])].some((r) => d.startsWith(r + path.sep))) break;
        }
      } catch { /* caminho impossível: quem reclama é a ferramenta */ }
    }
    return nova ? this.atualiza() : this;
  }

  /** O .env que um comando cita pelo caminho, e o de cada pasta que ele cita (`cd x && cat .env`). Só acrescenta proteção: palavra que não é nem um nem outro não faz nada. */
  citados(comando) {
    const ehPasta = (t) => { try { return !/^[\\/]{2}/.test(t) && fs.statSync(t, { throwIfNoEntry: false })?.isDirectory(); } catch { return false; } };
    return this.perto([...new Set(comando.split(/[\s'"`;|&()<>=,]+/))].filter((t) => t && (ehEnv(t) || ehPasta(t))));
  }

  #poePasta(p) { if (this.pastas.has(p)) return false; this.pastas.set(p, { em: 0, envs: [], modelos: [] }); return true; }
  /** Aberto numa subpasta de um repositório: vale também o .env de cada pasta acima, até a raiz dele. */
  #acima(raiz) {
    const pastas = [];
    for (let p = raiz; ; p = path.dirname(p)) {
      if (fs.existsSync(path.join(p, '.git'))) return pastas.forEach((x) => this.#poePasta(x));
      if (path.dirname(p) === p) return undefined;
      pastas.push(path.dirname(p));
    }
  }

  /** ponytail: até 4 níveis, 2000 pastas ou 150 ms; de uma pasta escondida (.docker, .devcontainer), só o que está logo dentro. Mais fundo que isso, o .env entra quando uma ferramenta ou um comando chega perto dele. */
  #anda(raiz) {
    const pula = new Set(ignoradas(raiz));
    const ate = Date.now() + 150;
    const fila = [[raiz, 0]];
    for (let i = 0; i < fila.length && i < 2000 && Date.now() < ate; i++) {
      const [dir, nivel] = fila[i];
      let itens;
      try { itens = fs.readdirSync(dir, { withFileTypes: true }); } catch { continue; }
      for (const e of itens) {
        if (e.isDirectory()) { if (nivel < 4 && !pula.has(e.name)) fila.push([path.join(dir, e.name), e.name.startsWith('.') ? 4 : nivel + 1]); }
        else if (ehEnv(e.name)) this.#poePasta(dir);
      }
    }
    this.andou = Date.now();
  }

  #olha(dir, s) {
    let st;
    try { st = fs.statSync(dir, { throwIfNoEntry: false }); } catch { /* sem permissão, ou ligação em círculo: o agente também não lê, e um erro aqui seguraria todos os pedidos */ }
    if (!st) return false;
    if (st.mtimeMs !== s.em || Date.now() - st.mtimeMs < RECENTE) {
      let nomes = [];
      try { nomes = fs.readdirSync(dir).sort(); } catch { /* sem permissão: o agente também não lê */ }
      Object.assign(s, { em: st.mtimeMs, envs: nomes.filter(ehEnv), modelos: nomes.filter(ehModelo) });
    }
    let mudou = false;
    for (const n of [...s.modelos, ...s.envs]) {
      const p = path.join(dir, n);
      let texto;
      try {
        const a = fs.statSync(p);
        const chave = `${a.mtimeMs} ${a.size}`;
        if (!a.isFile() || a.size > GRANDE || (this.lidos.get(p) === chave && Date.now() - a.mtimeMs >= RECENTE)) continue;
        texto = textoDoArquivo(p);
        this.lidos.set(p, chave);
      } catch { continue; } // sendo gravado agora, ou sem permissão: vale o que já se sabia, e no próximo passo tenta de novo
      mudou = (s.modelos.includes(n) ? this.#aprendePublico(p, texto) : this.#aprende(p, texto)) || mudou;
    }
    return mudou;
  }

  #aprendePublico(arquivo, texto) {
    const novos = new Set(leEnv(texto).flatMap((p) => [p.valor, p.cru, ...partes(p).partes.map((x) => x.valor)]));
    const velho = this.publicos.get(arquivo);
    if (velho?.size === novos.size && [...novos].every((v) => velho.has(v))) return false;
    this.publicos.set(arquivo, novos);
    return true;
  }

  #aprende(arquivo, texto) {
    const rel = path.relative(this.raiz, arquivo).replaceAll('\\', '/').replace(/[<>\n]/g, '_');
    const pares = leEnv(texto);
    const total = Object.create(null);
    for (const p of pares) total[p.nome] = (total[p.nome] ?? 0) + 1;
    const vez = Object.create(null);
    let mudou = false;
    for (const p of pares) {
      vez[p.nome] = (vez[p.nome] ?? 0) + 1;
      const repetido = vez[p.nome] < total[p.nome] ? `#${vez[p.nome]}` : ''; // vale o último, como no dotenv; os de antes também estão escritos ali
      const id = `${p.nome}${repetido}${rel === '.env' ? '' : `@${rel}`}`;
      const v = this.valores.get(id) ?? { nome: p.nome, id, rel, arquivo, velhos: [] };
      if (v.atual?.valor === p.valor && v.atual.cru === p.cru) continue;
      if (v.atual && !v.velhos.some((x) => x.valor === v.atual.valor)) v.velhos.push(v.atual); // o antigo continua escondido nesta sessão
      v.atual = { valor: p.valor, cru: p.cru };
      this.valores.set(id, v);
      mudou = true;
    }
    return mudou; // o que saiu do arquivo continua valendo: a marca dele ainda está na conversa
  }

  /** Quais destes textos já estão no código que o Git acompanha. Na dúvida (sem Git, demorou), nenhum: fica escondido. */
  #pergunta(textos) {
    const novos = [...new Set(textos)].filter((t) => !this.noGit.has(t) && !t.includes('\n'));
    if (!novos.length) return;
    const r = spawnSync('git', ['-c', 'core.fsmonitor=false', 'grep', '-hoIF', '-f', '-', '--', ':(top)', ':(top,exclude,glob)**/.env*', ':(top,exclude,glob)**/*.env'],
      { cwd: this.raiz, input: `${novos.join('\n')}\n`, encoding: 'utf8', windowsHide: true, timeout: 3000, maxBuffer: 50e6 });
    const achados = new Set(r.status === 0 ? r.stdout.split('\n') : []);
    for (const t of novos) this.noGit.set(t, achados.has(t));
  }

  #monta() {
    this.falta = true; // até o fim: se algo falhar no meio, a próxima olhada monta de novo, em vez de seguir com a troca velha
    const { mostra = [], protege = [] } = this.#daqui;
    const ordem = [...this.valores.values()].sort((a, b) => (b.rel === '.env') - (a.rel === '.env') || (a.id < b.id ? -1 : 1));
    const pares = new Map();
    this.reais = new Map(); // marca -> valor, também do que está à vista ou desligado: a conversa pode ter a marca de antes
    this.lista = [];
    const itens = ordem.map((v) => ({ v, ...partes(v.atual) }));
    const publico = (v, x) => [...this.publicos].some(([a, s]) => [path.dirname(v.arquivo), this.raiz].includes(path.dirname(a)) && s.has(x));
    const falta = (v, x) => x.length >= MINIMO && x.length < LONGO && !publico(v, x) && !this.escondidos.has(`${v.id}\0${x}`);
    this.#pergunta(itens.flatMap(({ v, partes: ps }) => [...ps.map((p) => p.valor), ...v.velhos.flatMap((o) => partes(o).partes.map((p) => p.valor))].filter((x) => falta(v, x))));
    const motivo = (v, x) => {
      if (this.escondidos.has(`${v.id}\0${x}`)) return null;
      if (publico(v, x)) return 'exemplo';
      if (x.length < MINIMO) return 'curto';
      if (x.length < LONGO && (this.noGit.get(x) || this.raiz.includes(x))) return 'codigo';
      return null;
    };
    const poe = (texto, marca) => { if (texto && !pares.has(texto)) pares.set(texto, marca); };
    const guarda = (v, base, { valor, cru, partes: ps }) => {
      const forcado = protege.includes(v.nome);
      const livre = mostra.includes(v.nome);
      let [quantas, porque] = [0, null];
      const inteiro = { sufixo: '', valor, cru };
      for (const p of forcado && !ps.some((x) => !x.sufixo) ? [inteiro, ...ps] : ps) {
        const m = livre ? 'voce' : forcado && !p.sufixo ? null : motivo(v, p.valor);
        for (const f of formas(p.valor, p.cru)) {
          const marca = `<SECRET:${base}${p.sufixo}${f.sufixo}>`;
          this.reais.set(marca, f.texto);
          if (m === null && p.valor.length >= 6) poe(f.texto, marca);
        }
        if (m === null) { quantas++; this.escondidos.add(`${v.id}\0${p.valor}`); } else porque ??= m;
        const marca = `<SECRET:${base}${p.sufixo}${p.cru === p.valor ? '' : ':raw'}>`; // como está escrito no arquivo
        // Senha curta de um endereço: trocada só no lugar dela, ou a palavra "postgres" sumiria do projeto inteiro.
        if (p.em && !livre && !publico(v, p.valor)) { quantas += m === null ? 0 : 1; poe(p.em[0] + p.cru + p.em[1], p.em[0] + marca + p.em[1]); }
        // Curto demais, mas você pediu: só onde está escrito junto do nome.
        if (m === null && p.valor.length < 6 && !p.sufixo) for (const [a, b] of [[`${v.nome}=`, ''], [`${v.nome}="`, '"'], [`${v.nome}='`, "'"], [`"${v.nome}":"`, '"'], [`"${v.nome}": "`, '"']]) poe(a + p.cru + b, a + marca + b);
      }
      if (!this.reais.has(`<SECRET:${base}>`)) this.reais.set(`<SECRET:${base}>`, valor);
      return { quantas, porque };
    };
    const feitos = itens.map(({ v, motivo: como, partes: ps }) => ({ v, como, ...guarda(v, v.id, { ...v.atual, partes: ps }) }));
    for (const v of ordem) v.velhos.forEach((o, i) => { if (o.valor !== v.atual.valor) guarda(v, `${v.id}:old${i || ''}`, { ...o, partes: partes(o).partes }); });
    for (const [marca, texto] of this.herdados?.reais ?? []) if (!this.reais.has(marca)) this.reais.set(marca, texto);
    for (const [texto, marca] of this.herdados?.pares ?? []) poe(texto, marca);
    this.lista = feitos.map(({ v, como, quantas, porque }) => ({ nome: v.nome, arquivo: v.rel, escondido: quantas > 0, parte: quantas > 0 && como === 'endereco' && !protege.includes(v.nome), motivo: quantas ? null : porque ?? como }));
    this.pares = [...pares];
    this.troca = fazTroca(this.pares, this.reais.keys());
    this.versao++;
    this.falta = false;
  }

  // ---------- na saída: valor -> marca ----------

  get ativo() { return this.ligado && this.pares.length > 0; }
  /** O que outro processo nosso precisa para esconder e devolver os mesmos valores numa cópia do projeto. */
  get paraCopia() { return this.ativo ? { pares: this.pares, reais: [...this.reais] } : null; }
  herda(de) { this.herdados = de; this.#monta(); }

  /** O que a thread da busca precisa para fazer a mesma troca. */
  get paraBusca() { return this.ativo ? { versao: this.versao, pares: this.pares, ligadas: [...this.reais.keys()] } : null; }

  /** Aplica `troca` a cada texto. `fixos`: os campos do protocolo passam direto; nos argumentos de uma ferramenta, "name" é um campo qualquer. */
  #fundo(v, troca, fixos, chave) {
    if (typeof v === 'string') {
      if (fixos && (FIXOS.has(chave) || ((chave === 'image_url' || chave === 'file_data') && v.startsWith('data:')))) return v;
      return troca(v);
    }
    if (!v || typeof v !== 'object') return v;
    let novo = null; // o mesmo objeto quando nada muda: há quem o reconheça pela identidade
    for (const k of Object.keys(v)) {
      const x = this.#fundo(v[k], troca, fixos, Array.isArray(v) ? chave : k);
      if (x !== v[k]) (novo ??= Array.isArray(v) ? [...v] : { ...v })[k] = x;
    }
    return novo ?? v;
  }

  /** Texto, item ou lista, com as marcas no lugar dos valores. O que não der para conferir é retido, nunca devolvido cru. */
  esconde(v) {
    if (!this.ligado) return v;
    return this.#fundo(v, (t) => { if (this.quebrado) return RETIDO; try { return this.troca(t); } catch { return RETIDO; } }, true);
  }

  /** A última conferência, no que vai para o provedor. Se falhar, o pedido não sai. */
  paraFora(corpo) {
    if (!this.ligado) return corpo;
    this.atualiza();
    try {
      if (this.quebrado) throw this.quebrado;
      return this.#fundo(corpo, this.troca, true);
    } catch (e) { throw new Error(tr`não consegui conferir se havia segredos no pedido, e por isso ele não foi enviado: ${e.message}. /secrets off desliga essa proteção`); }
  }

  // ---------- na entrada: marca -> valor ----------

  revela(v) { return this.#fundo(v, (t) => trocaMarcas(t, (m) => this.reais.get(m) ?? m)); }
  /** Os nomes dos segredos que `v` cita. */
  citadosEm(v) {
    const achados = new Set();
    this.#fundo(v, (t) => { for (const m of marcasEm(t)) if (this.reais.has(m)) achados.add(m.slice(8, -1)); return t; });
    return [...achados];
  }

  /** De `textos` ({ path, texto }), o que poria um valor num arquivo que não é um .env e hoje não o tem: [{ nome, path }]. */
  novosEm(textos) {
    return textos.flatMap(({ path: p, texto }) => {
      const nomes = this.citadosEm(texto);
      if (!nomes.length || ehEnv(p)) return [];
      let atual = '';
      try { atual = fs.readFileSync(p, 'utf8'); } catch { /* arquivo novo */ }
      return nomes.filter((n) => !atual.includes(this.reais.get(`<SECRET:${n}>`))).map((nome) => ({ nome, path: p }));
    });
  }

  /**
   * Um comando com marcas: { comando, env }. O valor vai por variável de ambiente, e não no texto: um $( ) ou uma aspa dentro
   * dele não vira código, e ele não aparece na lista de processos.
   */
  noShell(comando, shell) {
    const env = {};
    const nomes = new Map();
    const variavel = (m) => {
      if (!nomes.has(m)) { nomes.set(m, `NEWCODEX_SECRET_${nomes.size + 1}`); env[nomes.get(m)] = this.reais.get(m); }
      return nomes.get(m);
    };
    if (!marcasEm(comando).some((m) => this.reais.has(m))) return { comando, env };
    return { comando: (shell === 'bash' ? noBash : noPowerShell)(comando, (m) => this.reais.has(m), variavel, (m) => this.reais.get(m)), env };
  }

  /** Para testes: como se o programa abrisse agora. */
  zera() { this.#zera(); return this; }
}

// ---------- marcas num comando ----------

/** A marca que começa em `i`, se for uma nossa. */
const marcaEm = (s, i, nossa) => { if (!s.startsWith('<SECRET:', i)) return null; const m = s.slice(i, s.indexOf('>', i) + 1); return nossa(m) ? m : null; };

/**
 * Troca cada marca pela forma certa de citar a variável no lugar em que ela está: solta, entre aspas duplas, simples ou num heredoc.
 * ponytail: acompanha aspas, $( ), comentário e heredoc, e não a gramática inteira; se errar o lugar, o comando recebe o nome da
 * variável escrito, e não o valor. Dentro de um `bash -c "…"`, o shell de dentro lê o valor como código, como em qualquer "$VAR".
 */
export function noBash(s, nossa, variavel, real) {
  let saida = '';
  const pilha = ['fora']; // fora, " (aspas duplas), ( e $( (abre um "fora" novo)
  const docs = []; // heredocs abertos nesta linha: { fim, tira, cru }
  for (let i = 0; i < s.length;) {
    const onde = pilha.at(-1);
    const m = marcaEm(s, i, nossa);
    if (m) { saida += onde === '"' ? `\${${variavel(m)}}` : `"\${${variavel(m)}}"`; i += m.length; continue; }
    const c = s[i];
    if (c === '\\') { saida += s.slice(i, i + 2); i += 2; continue; }
    if (s.startsWith('$(', i)) { pilha.push('('); saida += '$('; i += 2; continue; }
    if (onde === '"') { if (c === '"') pilha.pop(); saida += c; i++; continue; }
    if (c === '"') pilha.push('"');
    else if (c === '(') pilha.push('(');
    else if (c === ')' && pilha.length > 1) pilha.pop();
    else if (c === "'") { // até a próxima; em $'…' a barra escapa
      const cifrao = s[i - 1] === '$';
      let f = i + 1;
      let dentro = "'";
      while (f < s.length && s[f] !== "'") {
        const x = marcaEm(s, f, nossa);
        if (x) { dentro += `'"\${${variavel(x)}}"${cifrao ? '$' : ''}'`; f += x.length; } else { const n = cifrao && s[f] === '\\' ? 2 : 1; dentro += s.slice(f, f + n); f += n; }
      }
      saida += dentro + (s[f] ?? '');
      i = f + 1;
      continue;
    } else if (c === '#' && (!i || /[\s;|&()]/.test(s[i - 1]))) {
      const f = s.indexOf('\n', i);
      saida += s.slice(i, f < 0 ? s.length : f);
      i = f < 0 ? s.length : f;
      continue;
    } else if (s.startsWith('<<<', i)) { saida += '<<<'; i += 3; continue; } else if (s.startsWith('<<', i)) {
      const d = /^<<(-?)[ \t]*(?:'([^'\n]+)'|"([^"\n]+)"|(\\?)([\w.-]+))/.exec(s.slice(i, i + 200));
      if (d) { docs.push({ tira: d[1], fim: d[2] ?? d[3] ?? d[5], cru: d[2] !== undefined || d[3] !== undefined || Boolean(d[4]) }); saida += d[0]; i += d[0].length; continue; }
    } else if (c === '\n' && docs.length) {
      saida += c;
      i++;
      for (const doc of docs.splice(0)) {
        while (i < s.length) {
          const f = s.indexOf('\n', i) < 0 ? s.length : s.indexOf('\n', i);
          const linha = s.slice(i, f);
          const acabou = (doc.tira ? linha.replace(/^\t+/, '') : linha) === doc.fim;
          saida += acabou ? linha : trocaMarcas(linha, (x) => {
            if (!nossa(x)) return x;
            if (!doc.cru) return `\${${variavel(x)}}`;
            if (real(x).split('\n').some((l) => l.trim() === doc.fim)) throw new Error(`the value of ${x} contains the line that ends the heredoc; use another delimiter`);
            return real(x); // entre aspas simples nada é interpretado: só o texto serve
          });
          saida += s.slice(f, f + 1);
          i = f + 1;
          if (acabou) break;
        }
      }
      continue;
    }
    saida += c;
    i++;
  }
  return saida;
}

const ASPAS = "['\u2018\u2019\u201a\u201b]"; // para o PowerShell, as curvas também são aspas
export function noPowerShell(s, nossa, variavel, real) {
  let saida = '';
  const pilha = ['fora'];
  const simples = new RegExp(ASPAS);
  const duplas = /["\u201c\u201d\u201e]/;
  const anda = (n) => { const t = s.slice(i, i + n); i += n; saida += t; };
  let i = 0;
  while (i < s.length) {
    const onde = pilha.at(-1);
    const m = marcaEm(s, i, nossa);
    if (m) { saida += `\${env:${variavel(m)}}`; i += m.length; continue; }
    if (s[i] === '`') { anda(2); continue; }
    if (s.startsWith('$(', i)) { pilha.push('('); anda(2); continue; }
    if (onde === '"' || onde === '@"') {
      if (onde === '"' ? duplas.test(s[i]) : s[i] === '\n' && /^\n["\u201c\u201d\u201e]@/.test(s.slice(i, i + 3))) { pilha.pop(); anda(onde === '"' ? 1 : 3); } else anda(1);
      continue;
    }
    if (/^@["\u201c\u201d\u201e][ \t]*\r?\n/.test(s.slice(i, i + 80))) { pilha.push('@"'); anda(2); continue; }
    const aqui = new RegExp(`^@${ASPAS}[ \\t]*\\r?\\n`).exec(s.slice(i, i + 80));
    if (aqui) { // até uma linha que comece por '@
      anda(aqui[0].length - 1);
      const resto = s.slice(i);
      const f = resto.search(new RegExp(`\\n${ASPAS}@`));
      const corpo = f < 0 ? resto : resto.slice(0, f);
      saida += trocaMarcas(corpo, (x) => {
        if (!nossa(x)) return x;
        if (new RegExp(`(^|\\n)${ASPAS}@`).test(real(x))) throw new Error(`the value of ${x} cannot go inside a here-string`);
        return real(x);
      });
      i += corpo.length;
      if (f >= 0) anda(3);
      continue;
    }
    if (duplas.test(s[i])) pilha.push('"');
    else if (s[i] === '(') pilha.push('(');
    else if (s[i] === ')' && pilha.length > 1) pilha.pop();
    else if (simples.test(s[i])) { // só '' escapa: a segunda das duas abre de novo, e dá no mesmo
      anda(1);
      while (i < s.length && !simples.test(s[i])) {
        const x = marcaEm(s, i, nossa);
        if (x) { saida += real(x).replace(new RegExp(ASPAS, 'g'), '$&$&'); i += x.length; } else anda(1);
      }
    } else if (s.startsWith('<#', i)) { const f = s.indexOf('#>', i); anda(f < 0 ? s.length : f + 2 - i); continue; }
    else if (s[i] === '#' && (!i || /[\s;|&(){}]/.test(s[i - 1]))) { const f = s.indexOf('\n', i); anda(f < 0 ? s.length : f - i); continue; }
    if (i < s.length) anda(1);
  }
  return saida;
}

/** Um só por processo: a conversa, os subagentes, a busca e os provedores usam o mesmo. */
export const cofre = new Cofre();

/** O que o modelo lê, uma vez por conversa e só quando há algo escondido. */
export const SEGREDOS = '# Secrets';
export const AVISO = `${SEGREDOS}
In everything you receive, the harness replaces the secret values of this project's env files with placeholders such as <SECRET:API_KEY>. A suffix says which file, part or encoding it is. The file on disk has the real value.
Copy a placeholder exactly as it is into a tool argument (a shell command, an edit, an MCP call) and the real value is put in when the tool runs. In source code, read the variable from the environment instead. Your output shows placeholders too, so do not print or decode a value to check it.`;
