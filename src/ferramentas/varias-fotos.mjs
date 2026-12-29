// As fotos de um projeto com várias pastas. Cada repositório tem o próprio depósito (fotos.mjs); aqui uma foto é a soma das deles, e quem usa
// não percebe a diferença: "a1b2" com uma pasta só, "a1b2|1:c3d4" com outra. O nome de um arquivo de fora é o caminho a partir do topo do
// projeto ("../outro/src/a.js"), ou o inteiro se estiver em outro disco.
import fs from 'node:fs';
import path from 'node:path';
import { tr } from '../idioma.mjs';
import { contem } from './pastas.mjs';

const FALHOU = '!'; // no lugar do identificador: a pasta fazia parte, mas não deu para fotografar
const mesmo = (a, b) => path.relative(a, b) === '';
const real = (p) => { try { return fs.realpathSync.native(p); } catch { return p; } };

export class VariasFotos {
  #lojas = []; // depósitos, também os de pastas já tiradas: o /undo de um pedido anterior precisa deles
  #dePasta = new Map(); // pasta -> promessa do depósito dela; null quando é o mesmo repositório do projeto
  #ativas = [];
  falhas = new Map(); // pasta -> por que ficou sem foto da última vez

  /** `principal` é a Fotos do projeto; `cria(n, pasta)` faz a de uma pasta acrescentada. */
  constructor(principal, cria) { Object.assign(this, { principal, cria }); }

  get git() { return this.principal.git; }
  get pasta() { return this.principal.pasta; }
  get pontual() { return this.principal.pontual; }
  get algumaPontual() { return Boolean(this.principal.pontual) || this.#lojas.some((l) => l.fotos.pontual); }
  get reduzida() { return this.principal.reduzida; }
  get limite() { return this.principal.limite; }

  usa(pastas) { this.#ativas = pastas.map((p) => p.real); this.falhas.clear(); }
  get temOutras() { return this.#ativas.length > 0; }

  /** O depósito de uma pasta. Duas no mesmo repositório dividem um: a foto é sempre do repositório inteiro. */
  #loja(pasta) {
    if (!this.#dePasta.has(pasta)) {
      const vez = Promise.resolve(this.abrindo).catch(() => {}).then(async () => {
        await this.principal.prepara();
        const n = this.#lojas.length + 1;
        const fotos = this.cria(n, pasta);
        await fotos.prepara();
        const topo = fotos.git.cwd;
        if (mesmo(real(topo), real(this.git.cwd))) { fotos.apaga(); return null; }
        const igual = this.#lojas.find((l) => mesmo(l.topo, topo));
        if (igual) { fotos.apaga(); return igual; }
        const loja = { n: String(n), fotos, topo, nome: path.relative(this.git.cwd, topo).replaceAll('\\', '/') };
        this.#lojas.push(loja);
        return loja;
      });
      this.abrindo = vez;
      this.#dePasta.set(pasta, vez);
      vez.catch(() => this.#dePasta.delete(pasta)); // a pasta pode voltar: tenta de novo na próxima foto
    }
    return this.#dePasta.get(pasta);
  }

  // ---------- identificadores e nomes ----------

  #le(foto) {
    const [principal, ...outras] = foto.split('|');
    return { principal, outras: new Map(outras.map((o) => o.split(':'))) };
  }
  #escreve({ principal, outras }) { return [principal, ...[...outras].map(([n, id]) => `${n}:${id}`)].join('|'); }
  /** Os depósitos que as duas fotos têm: [loja, idEmA, idEmB]. */
  #comuns(a, b) {
    const [x, y] = [this.#le(a), this.#le(b)];
    return this.#lojas.flatMap((l) => { const [i, j] = [x.outras.get(l.n), y.outras.get(l.n)]; return i && j && i !== FALHOU && j !== FALHOU ? [[l, i, j]] : []; });
  }
  /** [loja, nome lá dentro]; loja null: é do projeto. */
  #separa(p) {
    const l = this.#lojas.filter((x) => p.startsWith(`${x.nome}/`)).sort((a, b) => b.nome.length - a.nome.length)[0];
    return l ? [l, p.slice(l.nome.length + 1)] : [null, p];
  }
  #porLoja(arquivos) {
    const m = new Map();
    for (const p of arquivos) { const [l, f] = this.#separa(p); if (m.has(l)) m.get(l).push(f); else m.set(l, [f]); }
    return m;
  }
  /** O identificador de um depósito numa foto, ou undefined. */
  #idEm(foto, loja) { const f = this.#le(foto); const id = loja ? f.outras.get(loja.n) : f.principal; return id === FALHOU ? undefined : id; }

  /** Este nome é de uma pasta acrescentada? */
  externo(p) { return this.#separa(p)[0] !== null; }
  absoluto(p) { return path.resolve(this.git.cwd, p); }
  /** O nome de um arquivo do disco nas fotos. */
  nomeDe(arquivo) {
    const r = real(arquivo);
    const l = contem(real(this.git.cwd), r) ? null : this.#lojas.find((x) => contem(real(x.topo), r));
    return (l ? `${l.nome}/${path.relative(real(l.topo), r)}` : path.relative(real(this.git.cwd), r)).replaceAll('\\', '/');
  }
  /** A pasta deste arquivo estava nesta foto? */
  cobre(foto, p) { return this.#idEm(foto, this.#separa(p)[0]) !== undefined; }

  // ---------- tirar ----------

  async tira() {
    if (!this.#ativas.length) return this.principal.tira();
    const [principal, ...lojas] = await Promise.all([this.principal.tira(), ...this.#ativas.map(async (pasta) => {
      let l;
      try {
        l = await this.#loja(pasta);
        if (!l) return null;
        const id = await l.fotos.tira();
        this.falhas.delete(pasta);
        return [l, id];
      } catch (e) { this.falhas.set(pasta, e.message); return l ? [l, FALHOU] : null; }
    })]);
    return this.#escreve({ principal, outras: new Map(lojas.filter(Boolean).sort(([a], [b]) => a.n - b.n).map(([l, id]) => [l.n, id])) });
  }

  /** `foto` com as pastas que só `nova` tem: a lista de edições de uma pasta começa quando ela entra. */
  completa(foto, nova) {
    const [f, n] = [this.#le(foto), this.#le(nova)];
    for (const [k, id] of n.outras) if (!f.outras.has(k) || f.outras.get(k) === FALHOU) f.outras.set(k, id);
    return this.#escreve(f);
  }

  async toca(caminhos, fotos) {
    // Cada arquivo só no depósito dele: o da pasta pessoal contém os outros, e um /undo o acharia mudado duas vezes.
    const topos = [this.git.cwd, ...this.#lojas.map((l) => l.topo)];
    const dono = (c) => topos.filter((t) => contem(t, path.resolve(c))).sort((a, b) => b.length - a.length)[0];
    let saida = fotos;
    for (const l of [null, ...this.#lojas]) {
      const loja = l?.fotos ?? this.principal;
      const seus = loja.pontual ? caminhos.filter((c) => dono(c) === (l?.topo ?? this.git.cwd)) : [];
      if (!seus.length) continue;
      const com = saida.map((f, i) => [i, f && this.#idEm(f, l)]).filter(([, id]) => id);
      const novos = await loja.toca(seus, com.map(([, id]) => id));
      saida = [...saida];
      com.forEach(([i], k) => { saida[i] = this.#troca(saida[i], l, novos[k]); });
    }
    return saida;
  }
  #troca(foto, loja, id) { const f = this.#le(foto); if (loja) f.outras.set(loja.n, id); else f.principal = id; return this.#escreve(f); }

  // ---------- comparar ----------

  /** O que `fn` devolve do projeto e, depois, de cada pasta em que algo mudou: [[loja, resultado]]. */
  async #cada(a, b, fn) {
    const partes = [[null, fn(this.principal, this.#le(a).principal, this.#le(b).principal)], ...this.#comuns(a, b).filter(([, i, j]) => i !== j).map(([l, i, j]) => [l, fn(l.fotos, i, j)])];
    return Promise.all(partes.map(async ([l, r]) => [l, await r]));
  }
  #nome(l, f) { return l ? `${l.nome}/${f}` : f; }

  async mudancas(a, b) { return (await this.#cada(a, b, (f, x, y) => f.mudancas(x, y))).flatMap(([l, r]) => r.map((m) => ({ ...m, path: this.#nome(l, m.path) }))); }
  async resumo(a, b) { return (await this.#cada(a, b, (f, x, y) => f.resumo(x, y))).flatMap(([l, r]) => r.map((m) => ({ ...m, path: this.#nome(l, m.path) }))); }
  async renomes(a, b) { return new Map((await this.#cada(a, b, (f, x, y) => f.renomes(x, y))).flatMap(([l, r]) => [...r].map(([novo, velho]) => [this.#nome(l, novo), this.#nome(l, velho)]))); }

  async diff(a, b, arquivo) {
    if (!arquivo) return (await this.#cada(a, b, (f, x, y) => f.diff(x, y))).map(([, r]) => r).join('');
    const [l, f] = this.#separa(arquivo);
    const [i, j] = [this.#idEm(a, l), this.#idEm(b, l)];
    return i && j ? (l?.fotos ?? this.principal).diff(i, j, f) : '';
  }

  async diffDeRenome(a, b, velho, novo) {
    const [l, f] = this.#separa(velho);
    return (l?.fotos ?? this.principal).diffDeRenome(this.#idEm(a, l), this.#idEm(b, l), f, this.#separa(novo)[1]);
  }

  /** Na ordem de mudancas(): o projeto e depois cada pasta. */
  async inteiros(a, b, arquivos, contexto) {
    if (!arquivos.length) return (await this.#cada(a, b, (f, x, y) => f.inteiros(x, y, [], contexto))).map(([, r]) => r).join('');
    const seus = this.#porLoja(arquivos);
    const partes = [];
    for (const l of [null, ...this.#lojas]) {
      const [i, j] = [this.#idEm(a, l), this.#idEm(b, l)];
      if (seus.has(l) && i && j) partes.push(await (l?.fotos ?? this.principal).inteiros(i, j, seus.get(l), contexto));
    }
    return partes.join('');
  }

  async #deArquivos(foto, arquivos, metodo) {
    const saida = new Map();
    for (const [l, seus] of arquivos.length ? this.#porLoja(arquivos) : [[null, []]]) {
      const id = this.#idEm(foto, l);
      if (id) for (const [f, x] of await (l?.fotos ?? this.principal)[metodo](id, seus)) saida.set(this.#nome(l, f), x);
    }
    return saida;
  }
  tamanhos(foto, arquivos) { return this.#deArquivos(foto, arquivos, 'tamanhos'); }
  selos(foto, arquivos) { return this.#deArquivos(foto, arquivos, 'selos'); }
  blobs(foto, arquivos) { return this.#deArquivos(foto, arquivos, 'blobs'); }

  /** Caminho -> sha, do projeto e das pastas acrescentadas. */
  async arvore(foto) {
    if (!this.#lojas.length) return this.principal.arvore(foto);
    const saida = new Map();
    for (const l of [null, ...this.#lojas]) {
      const id = this.#idEm(foto, l);
      if (id) for (const [f, sha] of await (l?.fotos ?? this.principal).arvore(id)) saida.set(this.#nome(l, f), sha);
    }
    return saida;
  }
  /** O texto de cada um destes [caminho, sha], na mesma ordem. */
  async textos(itens) {
    const saida = new Array(itens.length);
    const porLoja = new Map();
    itens.forEach(([p, sha], i) => { const [l] = this.#separa(p); if (!porLoja.has(l)) porLoja.set(l, []); porLoja.get(l).push([sha, i]); });
    for (const [l, seus] of porLoja) (await (l?.fotos ?? this.principal).textos(seus.map(([sha]) => sha))).forEach((t, k) => { saida[seus[k][1]] = t; });
    return saida;
  }
  async comPalavra(foto, palavra) {
    return (await Promise.all([null, ...this.#lojas].map(async (l) => { const id = this.#idEm(foto, l); return id ? (await (l?.fotos ?? this.principal).comPalavra(id, palavra)).map((f) => this.#nome(l, f)) : []; }))).flat();
  }

  // ---------- escrever ----------

  async repoe(foto, arquivos) {
    for (const [l, seus] of this.#porLoja(arquivos)) {
      const id = this.#idEm(foto, l);
      if (!id) throw new Error(tr`não há foto de ${this.#nome(l, seus[0])}`);
      await (l?.fotos ?? this.principal).repoe(id, seus);
    }
  }

  async encaixa(foto, arquivos) {
    for (const [l, seus] of this.#porLoja(arquivos)) {
      const id = this.#idEm(foto, l);
      if (id) foto = this.#troca(foto, l, await (l?.fotos ?? this.principal).encaixa(id, seus));
    }
    return foto;
  }

  async monta(foto, itens) {
    for (const [l, seus] of this.#porLoja(itens.keys())) {
      const id = this.#idEm(foto, l);
      if (id) foto = this.#troca(foto, l, await (l?.fotos ?? this.principal).monta(id, new Map(seus.map((f) => [f, itens.get(this.#nome(l, f))]))));
    }
    return foto;
  }

  /** Só o projeto: uma cópia para rodar testes não leva as pastas acrescentadas. */
  copia(foto, pasta) { return this.principal.copia(this.#le(foto).principal, pasta); }
  ignorados() { return this.principal.ignorados(); }

  /**
   * Volta todas as pastas. Uma que o pedido mudou e que não está mais no lugar para tudo antes de tocar em qualquer arquivo: metade desfeita,
   * com a conversa já de volta, não teria conserto. `semFoto`: as que ficaram sem foto e não voltaram.
   */
  async desfaz(antes, depois) {
    const mudaram = this.#comuns(antes, depois).filter(([, i, j]) => i !== j);
    for (const [l] of mudaram) if (!fs.statSync(l.topo, { throwIfNoEntry: false })?.isDirectory()) throw new Error(tr`Nada foi desfeito: a pasta ${l.topo}, que esse pedido mudou, não está acessível.`);
    const [a, d] = [this.#le(antes), this.#le(depois)];
    const r = await this.principal.desfaz(a.principal, d.principal);
    for (const [l, i, j] of mudaram) {
      const dela = await l.fotos.desfaz(i, j);
      r.feitos.push(...dela.feitos.map((f) => this.#nome(l, f)));
      r.pulados.push(...dela.pulados.map((f) => this.#nome(l, f)));
    }
    const semFoto = this.#lojas.filter((l) => [a, d].some((f) => f.outras.has(l.n)) && [a, d].some((f) => [undefined, FALHOU].includes(f.outras.get(l.n)))).map((l) => l.topo);
    return semFoto.length ? { ...r, pastasSemFoto: semFoto } : r;
  }

  apaga() {
    this.principal.apaga();
    for (const l of this.#lojas) l.fotos.apaga();
  }
}
