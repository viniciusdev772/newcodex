// A guarda dos pacotes: antes de instalar um pacote novo, pergunta ao registro público se ele existe, desde quando, e se alguém o usa.
// Quem ataca registra nomes que os modelos inventam. Sai daqui só o nome do pacote; registro fora do ar ou sem rede não segura nada.
import path from 'node:path';
import { tr } from '../idioma.mjs';
import { PASTA, gravaJson, leJson } from '../provedores/auth.mjs';
import { SHELL } from './ferramentas.mjs';
import { pacotesDe } from './pacotes.mjs';

const ARQUIVO = path.join(PASTA, 'pacotes.json');
const DIA = 864e5;
export const NOVO = 14; // dias
const PRAZO = 2000;
const VALE = { bom: 7 * DIA, estranho: DIA / 4, ausente: DIA / 144 }; // o que existe e é usado muda pouco; o que não existe pode ser criado a qualquer hora
const GUARDA = 500;
/** Abaixo disto o uso é quase nenhum: o registro conta também robôs, então um pacote usado por alguém passa com folga. */
const POUCO = { semana: 100, total: 1000, mes: 20 };
export const ONDE = { npm: 'npm', pypi: 'PyPI', crates: 'crates.io', gems: 'RubyGems', go: 'proxy.golang.org', nuget: 'NuGet', composer: 'Packagist' };

/** Resposta em JSON; null se o registro diz que não existe. Outro erro lança: não sabemos. */
async function pega(url, sinal, tipo = 'json') {
  const r = await fetch(url, { signal: sinal, redirect: 'follow', headers: { 'user-agent': 'newcodex', accept: 'application/json' } });
  if (r.status === 404 || r.status === 410) { await r.body?.cancel(); return null; }
  if (!r.ok) { await r.body?.cancel(); throw new Error(String(r.status)); }
  return r[tipo]();
}
const talvez = (p) => p.catch(() => undefined);
const dia = (ms) => new Date(ms).toISOString().slice(0, 10);
const menor = (datas) => datas.filter((t) => t > Date.UTC(1990)).sort((a, b) => a - b)[0];
const maior = (datas) => datas.filter((t) => t > 0).sort((a, b) => b - a)[0];
const texto = (v) => (typeof v === 'string' && v.trim() ? v.trim().replace(/\s+/g, ' ').slice(0, 200) : undefined);

/**
 * Cada um devolve null (não existe) ou { criado, atual, uso: { n, por }, parado, scripts, fonte }. Falta o que o registro não diz.
 * O do npm é o único com documento grande (dezenas de MB nos famosos): pede a versão atual e os downloads, e só busca a data de quem não tem história.
 */
const CONSULTAS = {
  async npm({ nome, versao }, sinal) {
    const base = `https://registry.npmjs.org/${nome.replace('/', '%2f')}`;
    const agora = Date.now();
    const [v, uso] = await Promise.all([pega(`${base}/${encodeURIComponent(versao || 'latest')}`, sinal).then((r) => (r || !versao ? r : pega(`${base}/latest`, sinal))),
      talvez(pega(`https://api.npmjs.org/downloads/range/${dia(agora - 30 * DIA)}:${dia(agora - DIA)}/${nome}`, sinal))]);
    if (!v) { // sem a etiqueta latest ainda pode existir
      const doc = await pega(base, sinal);
      if (!doc?.time?.created) return null;
      return { criado: Date.parse(doc.time.created), atual: Date.parse(doc.time.modified), removido: Boolean(doc.time.unpublished) };
    }
    const dias = Array.isArray(uso?.downloads) ? uso.downloads : [];
    const velho = dias.find((d) => d.downloads > 0 && Date.parse(d.day) < agora - (NOVO + 1) * DIA);
    const doc = velho ? null : await pega(base, sinal); // sem a data de um que pode ser novo, não sabemos: não vira "bom"
    const s = v.scripts ?? {};
    return {
      criado: Date.parse(doc?.time?.created) || (velho ? Date.parse(velho.day) : undefined), aoMenos: Boolean(velho), atual: Date.parse(doc?.time?.modified) || undefined,
      uso: dias.length ? { n: dias.slice(-7).reduce((t, d) => t + d.downloads, 0), por: 'semana' } : undefined,
      parado: texto(v.deprecated), removido: String(v.version).endsWith('-security'),
      scripts: ['preinstall', 'install', 'postinstall'].filter((k) => s[k]), fonte: texto(v.repository?.url ?? v.repository) ?? null,
    };
  },
  async pypi({ nome }, sinal) {
    const [r, uso] = await Promise.all([pega(`https://pypi.org/pypi/${nome}/json`, sinal), talvez(pega(`https://pypistats.org/api/packages/${nome}/recent`, sinal))]);
    if (!r) return null;
    const datas = Object.values(r.releases ?? {}).flat().map((f) => Date.parse(f.upload_time_iso_8601));
    return { criado: menor(datas), atual: maior(datas), uso: uso?.data ? { n: uso.data.last_week, por: 'semana' } : undefined,
      parado: r.info?.yanked ? texto(r.info.yanked_reason) ?? 'yanked' : r.info?.classifiers?.find((c) => c.endsWith('7 - Inactive')), fonte: texto(Object.values(r.info?.project_urls ?? {})[0] ?? r.info?.home_page) ?? null };
  },
  async crates({ nome }, sinal) {
    const c = (await pega(`https://crates.io/api/v1/crates/${nome}?include=`, sinal))?.crate;
    return c ? { criado: Date.parse(c.created_at), atual: Date.parse(c.updated_at), uso: { n: c.downloads, por: 'total' }, parado: c.yanked ? 'yanked' : undefined, fonte: texto(c.repository) ?? null } : null;
  },
  async gems({ nome }, sinal) {
    const [g, vs] = await Promise.all([pega(`https://rubygems.org/api/v1/gems/${nome}.json`, sinal), talvez(pega(`https://rubygems.org/api/v1/versions/${nome}.json`, sinal))]);
    if (!g) return null;
    return { criado: menor((vs ?? []).map((v) => Date.parse(v.created_at))), atual: Date.parse(g.version_created_at), uso: { n: g.downloads, por: 'total' }, fonte: texto(g.source_code_uri ?? g.homepage_uri) ?? null };
  },
  async go({ nome }, sinal) {
    const fuga = (m) => [...m].map((c) => (c >= 'A' && c <= 'Z' ? `!${c.toLowerCase()}` : c)).join('');
    const partes = nome.split('/');
    // O que se pede pode ser uma pasta do módulo: golang.org/x/tools/cmd/goimports vive em golang.org/x/tools.
    const nomes = partes.map((_, i) => partes.slice(0, partes.length - i).join('/')).filter((m) => m.includes('/')).slice(0, 5);
    const rs = await Promise.all(nomes.map((m) => pega(`https://proxy.golang.org/${fuga(m)}/@latest`, sinal)));
    const i = rs.findIndex(Boolean);
    if (i < 0) return null;
    const atual = Date.parse(rs[i].Time);
    if (atual < Date.now() - NOVO * DIA) return { criado: atual, aoMenos: true, atual };
    const versoes = (await talvez(pega(`https://proxy.golang.org/${fuga(nomes[i])}/@v/list`, sinal, 'text')) ?? '').split('\n').filter(Boolean).sort((a, b) => a.localeCompare(b, 'en', { numeric: true }));
    const primeira = versoes.length > 1 ? await talvez(pega(`https://proxy.golang.org/${fuga(nomes[i])}/@v/${versoes[0]}.info`, sinal)) : null;
    // Sem versões marcadas, a data é a do último commit, e não a de nascimento.
    return { criado: primeira ? Date.parse(primeira.Time) : versoes.length ? atual : undefined, atual };
  },
  async nuget({ nome }, sinal) {
    const id = nome.toLowerCase();
    const [r, uso] = await Promise.all([pega(`https://api.nuget.org/v3/registration5-gz-semver2/${id}/index.json`, sinal), talvez(pega(`https://azuresearch-usnc.nuget.org/query?q=packageid:${id}&prerelease=true&semVerLevel=2.0.0`, sinal))]);
    if (!r?.items?.length) return null;
    const folha = async (p) => (p.items ?? (await talvez(pega(p['@id'], sinal)))?.items ?? []).map((x) => x.catalogEntry);
    const [a, b] = await Promise.all([folha(r.items[0]), r.items.length > 1 ? folha(r.items.at(-1)) : []]);
    const todas = [...a, ...b];
    const datas = todas.map((x) => Date.parse(x.published));
    const total = uso?.data?.find((x) => x.id.toLowerCase() === id)?.totalDownloads;
    const d = todas.at(-1)?.deprecation;
    return { criado: menor(datas), atual: maior(datas), uso: total === undefined ? undefined : { n: total, por: 'total' }, parado: d ? texto(d.message) ?? 'deprecated' : undefined, fonte: texto(todas.at(-1)?.projectUrl) ?? null };
  },
  async composer({ nome }, sinal) {
    const p = (await pega(`https://packagist.org/packages/${nome}.json`, sinal))?.package;
    return p ? { criado: Date.parse(p.time), atual: maior(Object.values(p.versions ?? {}).map((v) => Date.parse(v.time))), uso: p.downloads && { n: p.downloads.monthly, por: 'mes' }, parado: p.abandoned ? typeof p.abandoned === 'string' ? `abandoned, use ${p.abandoned}` : 'abandoned' : undefined, fonte: texto(p.repository) ?? null } : null;
  },
};

/** 'ausente', 'estranho' ou 'bom'. Só com o que se sabe: o que o registro não disse não conta contra o pacote. */
export function julga(f) {
  if (!f) return 'ausente';
  const novo = f.criado !== undefined && !f.aoMenos && Date.now() - f.criado < NOVO * DIA;
  return novo || f.parado || f.removido || (f.uso && f.uso.n < POUCO[f.uso.por]) ? 'estranho' : 'bom';
}

const idade = (ms) => Math.max(0, Math.floor((Date.now() - ms) / DIA));
/** Os fatos em uma linha: em inglês para o modelo, e no idioma da pessoa. */
export function fatosPara({ eco, nome }, f, modelo = false) {
  const quem = `${nome} (${ONDE[eco]})`;
  const n = f.uso?.n;
  const p = modelo ? [
    f.criado !== undefined && (f.aoMenos ? '' : `first published ${idade(f.criado)} days ago`), f.uso && `${n} downloads ${{ semana: 'in the last week', mes: 'in the last month', total: 'in total' }[f.uso.por]}`,
    f.removido && 'taken down by the registry', f.parado && `deprecated by its author: ${f.parado}`,
  ] : [
    f.criado !== undefined && !f.aoMenos && tr`publicado pela primeira vez há ${idade(f.criado)} dias`, f.atual && !f.aoMenos && tr`última versão há ${idade(f.atual)} dias`,
    f.uso && { semana: tr`${n} downloads na última semana`, mes: tr`${n} downloads no último mês`, total: tr`${n} downloads ao todo` }[f.uso.por],
    f.removido && tr`retirado do ar pelo registro`, f.parado && tr`abandonado pelo autor: ${f.parado}`,
    f.scripts?.length && tr`roda código ao instalar (${f.scripts.join(', ')})`, f.fonte === null && tr`não diz onde está o código-fonte`, f.fonte && f.fonte,
  ];
  return `${quem}: ${p.filter(Boolean).join(' · ')}`;
}

export class Guarda {
  constructor({ arquivo = ARQUIVO, prazo = PRAZO } = {}) { Object.assign(this, { arquivo, prazo, ligada: true, aceitos: new Set(), avisou: false }); }

  #lembrados() { try { return leJson(this.arquivo); } catch { return {}; } } // estragado: consulta de novo
  #guarda(novos) {
    try { // relê antes de gravar: outro terminal pode ter guardado os dele
      const tudo = Object.entries({ ...this.#lembrados(), ...novos }).sort((a, b) => b[1].em - a[1].em).slice(0, GUARDA);
      gravaJson(this.arquivo, Object.fromEntries(tudo));
    } catch { /* sem disco, a próxima vez pergunta de novo */ }
  }

  /**
   * Confere o que o comando instalaria. null quando não há o que dizer: é o caso de sempre.
   * Senão { ausentes: [{ eco, nome }], duvidas: [{ p, fatos }], mudos: n }. Nunca lança por causa da rede.
   */
  async confere(comando, { sinal, pasta, sh = SHELL } = {}) {
    if (!this.ligada) return null;
    let pacotes;
    try { pacotes = pacotesDe(comando, sh, pasta); } catch { return null; } // um engano nosso ao ler o comando não pode parar o trabalho
    pacotes = pacotes.filter((p) => !this.aceitos.has(`${p.eco}:${p.nome}`));
    if (!pacotes.length) return null;
    const lembrados = this.#lembrados();
    const novos = {};
    const limite = AbortSignal.any([sinal, AbortSignal.timeout(this.prazo)].filter(Boolean));
    const r = { ausentes: [], duvidas: [], mudos: 0 };
    await Promise.all(pacotes.map(async (p) => {
      const chave = `${p.eco}:${p.nome}${p.versao ? `@${p.versao}` : ''}`;
      const l = Object.hasOwn(lembrados, chave) ? lembrados[chave] : null;
      let fatos;
      if (l && Date.now() - l.em < VALE[julga(l.fatos)]) fatos = l.fatos;
      else {
        try { fatos = await CONSULTAS[p.eco](p, limite) ?? null; } catch { r.mudos++; return; }
        novos[chave] = { em: Date.now(), fatos };
      }
      const nota = julga(fatos);
      if (nota === 'ausente') { if (!p.talvezPrivado) r.ausentes.push(p); } else if (nota === 'estranho') r.duvidas.push({ p, fatos });
    }));
    sinal?.throwIfAborted();
    if (Object.keys(novos).length) this.#guarda(novos);
    return r.ausentes.length || r.duvidas.length || r.mudos ? r : null;
  }

  /** Você disse sim a estes: não pergunta de novo até fechar. */
  aceita(duvidas) { for (const { p } of duvidas) this.aceitos.add(`${p.eco}:${p.nome}`); }

  /** Uma vez só: sem rede, todo comando repetiria o mesmo aviso. */
  primeiroMudo() { const era = this.avisou; this.avisou = true; return !era; }
}

/** O que o modelo lê quando um nome não existe. São fatos: ele decide o que fazer. */
export const frasesDosAusentes = (ausentes) => `not run: ${ausentes.map((p) => `there is no package named "${p.nome}" in the public ${ONDE[p.eco]} registry`).join('; ')}. Nothing was installed.`;

/** A deste programa. */
export const guarda = new Guarda();
