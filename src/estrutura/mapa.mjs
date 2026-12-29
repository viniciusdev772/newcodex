// O mapa de uma mudança: os arquivos que ela tocou, quem usa quem entre eles, e as ligações entre pastas que o projeto não tinha antes.
// Sai dos imports escritos no código, comparando as duas fotos. O que um import dinâmico monta em tempo de execução não aparece.
import { isBuiltin } from 'node:module';
import path from 'node:path';
import { ehTeste } from '../agente/prova.mjs';
import { familia, le } from './estrutura.mjs';
import { filtro, indiceDe } from './indice.mjs';
import { resolveJs } from './interface.mjs';
import { separa } from './tokens.mjs';

const CABEM = 16; // arquivos num desenho; acima disto, um item por pasta
const PASTAS = 18; // e acima disto, as pastas de fora juntam as de dentro
const pastaDe = (p) => (p.includes('/') ? p.slice(0, p.lastIndexOf('/')) : '.');

/** O tsconfig.json aceita comentário e vírgula sobrando; o JSON.parse, não. As palavras já vêm sem os comentários. */
function leJson(texto) {
  const t = separa(texto, 'js');
  let s = '';
  for (let k = 0; k < t.n; k++) { const p = t.s.slice(t.ini[k], t.fim[k]); if (p !== ',' || !'}]'.includes(t.s[t.ini[k + 1]])) s += p; }
  return JSON.parse(s);
}

/** Acha o arquivo de um import numa foto. Fora do projeto, diz o pacote. */
export class Resolve {
  #textos; #tsconfigs = new Map(); #finais;
  constructor(arvore, textos) { this.arvore = arvore; this.#textos = textos; }

  /** O que as linguagens guardam num arquivo de projeto: go.mod, tsconfig.json e composer.json. */
  async prepara() {
    const nomes = [...this.arvore.keys()].filter((p) => ['go.mod', 'tsconfig.json', 'jsconfig.json', 'composer.json'].includes(p.slice(p.lastIndexOf('/') + 1)) && !p.includes('node_modules/')).slice(0, 200);
    const textos = await this.#textos(nomes.map((p) => [p, this.arvore.get(p)]));
    this.gomod = []; this.psr4 = [];
    nomes.forEach((p, i) => {
      const pasta = pastaDe(p) === '.' ? '' : `${pastaDe(p)}/`;
      if (p.endsWith('go.mod')) { const m = textos[i].split('\n').find((l) => l.startsWith('module ')); if (m) this.gomod.push([m.slice(7).trim().replace(/^"|"$/g, ''), pasta]); return; }
      let j;
      try { j = leJson(textos[i]); } catch { return; }
      if (p.endsWith('composer.json')) { for (const [ns, d] of Object.entries({ ...j.autoload?.['psr-4'], ...j['autoload-dev']?.['psr-4'] })) for (const x of [d].flat()) this.psr4.push([ns, path.posix.join(pasta, x)]); return; }
      const o = j.compilerOptions;
      if (o?.paths || o?.baseUrl) this.#tsconfigs.set(pasta, { base: path.posix.join(pasta, o.baseUrl ?? '.'), temBase: Boolean(o.baseUrl), paths: Object.entries(o.paths ?? {}) });
    });
    this.gomod.sort((a, b) => b[0].length - a[0].length);
    return this;
  }

  /** Arquivos pelo final do caminho ("a/b/C.java"), só quando há um só. */
  #peloFinal(final) {
    if (!this.#finais) { this.#finais = new Map(); for (const p of this.arvore.keys()) if (familia(p)) { const n = p.slice(p.lastIndexOf('/') + 1); if (this.#finais.has(n)) this.#finais.get(n).push(p); else this.#finais.set(n, [p]); } }
    const v = (this.#finais.get(final.slice(final.lastIndexOf('/') + 1)) ?? []).filter((p) => p === final || p.endsWith(`/${final}`));
    return v.length === 1 ? v[0] : null;
  }

  /** [{ alvo } | { pacote }] de um import. Vazio: não dá para saber. */
  de(p, i) {
    const l = familia(p);
    const tem = (x) => (this.arvore.has(x) ? x : null);
    const junta = (...x) => { const r = path.posix.normalize(x.filter(Boolean).join('/')); return r === '.' ? '' : r.replace(/^\.\//, ''); };
    const pasta = pastaDe(p) === '.' ? '' : pastaDe(p);
    const um = (alvo, pacote) => (alvo ? [{ alvo }] : pacote ? [{ pacote }] : []);
    if (l === 'js') {
      if (/^\.\.?(\/|$)/.test(i)) return um(resolveJs(p, i, this.arvore));
      for (let d = pasta; ; d = pastaDe(d) === '.' ? '' : pastaDe(d)) {
        const t = this.#tsconfigs.get(d ? `${d}/` : '');
        if (t) {
          for (const [padrao, alvos] of t.paths) {
            const [a, z] = padrao.split('*');
            if (z === undefined ? i !== padrao : !(i.startsWith(a) && i.endsWith(z) && i.length >= padrao.length - 1)) continue;
            for (const alvo of alvos) { const r = resolveJs('x', junta(t.base, alvo.replace('*', i.slice(a.length, z ? -z.length : undefined))), this.arvore); if (r) return um(r); }
          }
          if (t.temBase) { const r = resolveJs('x', junta(t.base, i), this.arvore); if (r) return um(r); }
          break;
        }
        if (!d) break;
      }
      if (isBuiltin(i) || i.startsWith('#') || i.includes(':')) return [];
      return um(null, i.split('/').slice(0, i[0] === '@' ? 2 : 1).join('/'));
    }
    if (l === 'py') {
      const modulo = (base, partes) => { const x = junta(base, ...partes); return tem(`${x}.py`) ?? tem(`${x}/__init__.py`); };
      const { base, nomes } = typeof i === 'string' ? { base: i, nomes: [] } : i;
      const pontos = base.match(/^\.*/)[0].length;
      const partes = base.slice(pontos).split('.').filter(Boolean);
      let raizes = ['', 'src'];
      if (pontos) { let d = pasta; for (let k = 1; k < pontos; k++) d = pastaDe(d) === '.' ? '' : pastaDe(d); raizes = [d]; }
      for (const r of raizes) {
        const deles = nomes.map((n) => modulo(r, [...partes, n])).filter(Boolean); // from . import modulo
        const dele = partes.length || pontos ? modulo(r, partes) : null;
        if (deles.length) return [...new Set(deles)].map((alvo) => ({ alvo }));
        if (dele) return um(dele);
      }
      return []; // do Python não dá para separar um pacote da biblioteca padrão
    }
    if (l === 'go') { const m = this.gomod.find(([n]) => i === n || i.startsWith(`${n}/`)); return m ? [{ pasta: junta(m[1], i.slice(m[0].length + 1)) || '.' }] : i.split('/')[0].includes('.') ? um(null, i) : []; }
    if (l === 'java') { const n = i.estatico ? i.classe.split('.').slice(0, -1) : i.classe.split('.'); return um(this.#peloFinal(`${n.join('/')}.java`)); }
    if (l === 'php') {
      if (typeof i === 'string') return um(tem(junta(pasta, i)));
      const m = this.psr4.filter(([ns]) => i.usa.startsWith(ns)).sort((a, b) => b[0].length - a[0].length)[0];
      return um(m ? tem(junta(m[1], `${i.usa.slice(m[0].length).replaceAll('\\', '/')}.php`)) : null);
    }
    if (l === 'rb') return typeof i === 'string' ? um(tem(`${junta(pasta, i)}.rb`)) : um(tem(`lib/${i.gem}.rb`), null);
    if (l === 'rs') {
      const nome = p.slice(p.lastIndexOf('/') + 1);
      if (i.mod) { const base = ['mod.rs', 'lib.rs', 'main.rs'].includes(nome) ? pasta : p.slice(0, -3); return um(tem(junta(base, `${i.mod}.rs`)) ?? tem(junta(base, i.mod, 'mod.rs'))); }
      if (!i.use.startsWith('crate::')) return [];
      const src = p.includes('/src/') ? `${p.slice(0, p.lastIndexOf('/src/'))}/src` : p.startsWith('src/') ? 'src' : null;
      const partes = i.use.slice(7).split('{')[0].split('::').filter(Boolean);
      for (let k = partes.length; src && k > 0; k--) { const x = junta(src, ...partes.slice(0, k)); const r = tem(`${x}.rs`) ?? tem(`${x}/mod.rs`); if (r) return um(r); }
      return [];
    }
    return l === 'c' ? um(tem(junta(pasta, i)) ?? this.#peloFinal(junta(i))) : [];
  }

  /** De um arquivo para fora: { alvos, pacotes }. Em Go, o alvo é a pasta: lá o pacote é ela. */
  saidas(p, importa) {
    const [alvos, pacotes] = [new Set(), new Set()];
    for (const i of importa) for (const r of this.de(p, i)) { if (r.alvo && r.alvo !== p) alvos.add(r.alvo); else if (r.pasta && r.pasta !== pastaDe(p)) alvos.add(`${r.pasta}/`); else if (r.pacote) pacotes.add(r.pacote); }
    return { alvos, pacotes };
  }
}

/**
 * { nos: [{ id, tipo, mais, menos, arquivos }], ligacoes: [{ de, para, tipo: 'nova' | 'saiu' | 'igual', inedita }], ineditas, pacotes, testes, outros, comuns, porPasta }.
 * `inedita`: a pasta de `de` nunca tinha usado a de `para`. `comuns`: o que os arquivos novos usam e ninguém tocou.
 */
export async function mapa(fotos, antes, depois, { sinal, andamento, cabem = CABEM } = {}) {
  const serve = filtro(fotos.git.cwd);
  const resumo = await fotos.resumo(antes, depois);
  const mudou = resumo.filter((m) => serve(m.path));
  const testes = resumo.filter((m) => ehTeste(m.path)).map((m) => m.path);
  const outros = resumo.filter((m) => !serve(m.path) && !ehTeste(m.path)).map((m) => m.path);
  if (!mudou.length) return { nos: [], ligacoes: [], ineditas: [], pacotes: [], testes, outros };
  const textos = (i) => fotos.textos(i);
  const [ta, tb] = await Promise.all([fotos.arvore(antes), fotos.arvore(depois)]);
  const [ra, rb] = await Promise.all([ta, tb].map((t) => new Resolve(t, textos).prepara()));
  const caminhos = mudou.map((m) => m.path);
  const [ba, bb] = await Promise.all([fotos.blobs(antes, caminhos), fotos.blobs(depois, caminhos)]);
  const saidas = (r, b, p) => { const e = b.has(p) ? le(p, b.get(p).conteudo.toString('utf8')) : undefined; return e ? r.saidas(p, e.importa) : e === undefined ? { alvos: new Set(), pacotes: new Set() } : null; };
  let ligacoes = [];
  const [entraram, sairam] = [new Set(), new Set()];
  for (const p of caminhos) {
    const [x, y] = [saidas(ra, ba, p), saidas(rb, bb, p)];
    if (!x || !y) continue; // um dos lados não deu para ler
    for (const alvo of y.alvos) if (serve(alvo) || alvo.endsWith('/')) ligacoes.push({ de: p, para: alvo, tipo: x.alvos.has(alvo) ? 'igual' : 'nova' });
    for (const alvo of x.alvos) if (!y.alvos.has(alvo)) ligacoes.push({ de: p, para: alvo, tipo: 'saiu' });
    for (const n of y.pacotes) if (!x.pacotes.has(n)) entraram.add(n);
    for (const n of x.pacotes) if (!y.pacotes.has(n)) sairam.add(n);
  }
  const pastaDoAlvo = (a) => (a.endsWith('/') ? a.slice(0, -1) : pastaDe(a));
  // Que pastas já se usavam? Só o projeto inteiro responde, e só se há uma ligação nova para conferir.
  let duvida = ligacoes.filter((x) => x.tipo === 'nova' && pastaDe(x.de) !== pastaDoAlvo(x.para));
  let pacotes = [...entraram].map((nome) => ({ nome, acao: '+' }));
  // Em Go quem importa é o pacote, que é a pasta.
  const porPasta = mudou.length > cabem || ligacoes.some((x) => x.para.endsWith('/'));
  const deIntocados = []; // [pasta, pasta] que arquivos fora do pedido já ligavam, e continuam ligando
  if (duvida.length || pacotes.length || (porPasta && ligacoes.length)) {
    const itens = [...ta].filter(([p]) => serve(p));
    const indice = indiceDe(fotos.git.cwd);
    await indice.completa(itens, textos, { sinal, andamento });
    const [sabidas, mudados] = [new Set(), new Set(caminhos)];
    const usados = new Set();
    for (const [p, sha] of itens) { const r = indice.de(sha); if (!r) continue; const s = ra.saidas(p, r.i); for (const a of s.alvos) { sabidas.add(`${pastaDe(p)}\0${pastaDoAlvo(a)}`); if (porPasta && !mudados.has(p)) deIntocados.push([`${pastaDe(p)}/`, `${pastaDoAlvo(a)}/`]); } for (const n of s.pacotes) usados.add(n); }
    const existia = new Set(itens.map(([p]) => pastaDe(p)));
    // Uma pasta nova ainda não usava ninguém: isso não surpreende, e o mapa já diz que ela é nova.
    duvida = duvida.filter((x) => existia.has(pastaDe(x.de)) && existia.has(pastaDoAlvo(x.para)) && !sabidas.has(`${pastaDe(x.de)}\0${pastaDoAlvo(x.para)}`));
    for (const x of duvida) x.inedita = true;
    pacotes = pacotes.filter((x) => !usados.has(x.nome));
  } else duvida = [];
  for (const nome of sairam) if (!entraram.has(nome)) pacotes.push({ nome, acao: '-' });

  const tocados = new Map(mudou.map((m) => [m.path, m]));
  const tinha = new Set([...ta.keys()].map(pastaDe));
  const novaPasta = new Set([...tb.keys()].map(pastaDe).filter((d) => !tinha.has(d)));
  let fundo = 99;
  const pastaEm = (p) => pastaDoAlvo(p).split('/').slice(0, fundo).join('/');
  if (porPasta) while (fundo > 1 && new Set(caminhos.map(pastaEm)).size > PASTAS) fundo = Math.min(fundo - 1, Math.max(...caminhos.map((p) => pastaEm(p).split('/').length)) - 1);
  const id = porPasta ? pastaEm : (p) => p;
  const nos = new Map();
  for (const m of mudou) {
    const k = id(m.path);
    const n = nos.get(k) ?? { id: k, tipo: porPasta ? (novaPasta.has(k) ? 'A' : 'M') : m.tipo, mais: 0, menos: 0, arquivos: [] };
    n.mais += m.mais ?? 0; n.menos += m.menos ?? 0; n.arquivos.push(m.path);
    nos.set(k, n);
  }
  const unidas = new Map();
  const seguem = new Set(deIntocados.map(([de, para]) => `${id(de)}\0${id(para)}`));
  const PESO = { nova: 2, saiu: 1, igual: 0 };
  for (const x of ligacoes) {
    const [de, para] = [id(x.de), id(x.para)];
    if (de === para || (x.tipo === 'igual' && !nos.has(para))) continue; // o que já usava e não foi tocado não é notícia
    const k = `${de}\0${para}`;
    const u = unidas.get(k);
    // Entre pastas: se outro arquivo dela já usava a outra, a ligação não é nova; se ainda usa, não saiu.
    const tipo = seguem.has(k) ? 'igual' : !u ? x.tipo : porPasta && (u.tipo === 'igual' || x.tipo === 'igual') ? 'igual' : PESO[x.tipo] > PESO[u.tipo] ? x.tipo : u.tipo;
    unidas.set(k, { de, para, tipo, inedita: Boolean(u?.inedita || x.inedita) });
  }
  // Um arquivo novo usa o que o projeto já oferece: ir a um lugar que ninguém tocou só é notícia se as pastas não se usavam.
  const comuns = new Set();
  ligacoes = [...unidas.values()].filter((x) => nos.has(x.para) || (x.tipo !== 'igual' && (x.inedita || nos.get(x.de).tipo !== 'A' || !comuns.add(x.para))));
  for (const x of ligacoes) if (!nos.has(x.para)) nos.set(x.para, { id: x.para, tipo: tocados.has(x.para) ? 'M' : '', mais: 0, menos: 0, arquivos: [] });
  const ineditas = [...new Map(duvida.map((x) => [`${pastaDe(x.de)}\0${pastaDoAlvo(x.para)}`, { de: pastaDe(x.de), para: pastaDoAlvo(x.para) }])).values()];
  return { nos: ordena([...nos.values()], ligacoes, porPasta), ligacoes, ineditas, pacotes, testes, outros, porPasta, comuns: [...comuns].filter((p) => !nos.has(p)), arquivos: mudou.length };
}

/** Quem usa vem antes de quem é usado, com os arquivos da mesma pasta juntos: as setas descem. */
function ordena(nos, ligacoes, porPasta) {
  const grupo = porPasta ? (n) => n : pastaDe;
  const peso = new Map(); // grupo -> quantos usa menos quantos o usam
  for (const n of nos) peso.set(grupo(n.id), 0);
  for (const { de, para } of ligacoes) if (grupo(de) !== grupo(para)) { peso.set(grupo(de), peso.get(grupo(de)) + 1); peso.set(grupo(para), peso.get(grupo(para)) - 1); }
  const seu = new Map(nos.map((n) => [n.id, 0]));
  for (const { de, para } of ligacoes) { seu.set(de, seu.get(de) + 1); seu.set(para, seu.get(para) - 1); }
  return nos.sort((a, b) => peso.get(grupo(b.id)) - peso.get(grupo(a.id)) || (grupo(a.id) < grupo(b.id) ? -1 : grupo(a.id) > grupo(b.id) ? 1 : 0) || seu.get(b.id) - seu.get(a.id) || (a.id < b.id ? -1 : 1));
}
