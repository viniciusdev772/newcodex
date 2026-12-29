// Skills que o agente escreve sozinho, a partir do que deu certo. O modelo propõe; quem aceita é este arquivo, e só com prova:
// um comando que terminou bem nesta conversa, uma ferramenta de MCP que respondeu, ou uma frase que você escreveu, literal.
// Sem isso, ele guardaria palpite como regra: é a queixa mais comum de quem usa agentes que "aprendem".
import fs from 'node:fs';
import path from 'node:path';
import { textoDe } from '../agente/compacta.mjs';
import { ehDeHook } from '../hooks/nomes.mjs';
import { PASTA, gravaJson, leJson } from '../provedores/auth.mjs';
import { limpa } from './ferramentas.mjs';
import { chaveDe, temCredencial } from './memoria.mjs';
import { tr } from '../idioma.mjs';

const NOME = /^[a-z0-9][a-z0-9-]{2,49}$/;
const CORPO = 6000; // caracteres: ela entra inteira no contexto quando é usada
const PARADA = 45 * 864e5; // sem uso por este tempo, vai para o arquivo
const MAXIMO = 40; // por escopo
const ESCOPOS = ['project', 'general'];

const igual = (s) => String(s).normalize('NFC').replace(/\s+/g, ' ').trim().toLowerCase();
/** Programa e subcomando de cada pedaço de um comando: "cd x && npm run build -- --fast" dá "cd x" e "npm run". */
export const partes = (comando) => comando.split(/&&|\|\||[;|\n(){}]/).map((p) => igual(p).replace(/^(\$ |> )/, '').split(' ').slice(0, 2).join(' ').replace(/\.(exe|cmd|ps1)\b/, '')).filter(Boolean);

/** O que esta conversa prova: comandos cujo último resultado foi bom, chamadas de MCP que responderam e o que você escreveu. */
export function provasDe(historico) {
  const comandos = new Map();
  const mcp = new Set();
  const suas = [];
  const abertas = new Map();
  for (const i of historico) {
    if (i.type === 'message' && i.role === 'user' && !ehDeHook(i)) suas.push(igual(textoDe(i.content)));
    else if (i.type === 'function_call') abertas.set(i.call_id, i);
    else if (i.type === 'function_call_output') {
      const c = abertas.get(i.call_id);
      const saida = textoDe(i.output);
      if (c?.namespace?.startsWith('mcp_')) { if (!/^(Error|Interrupted|The user denied)/.test(saida)) mcp.add(igual(`${c.namespace}.${c.name}`)); continue; }
      if (c?.name !== 'shell') continue;
      const fim = [...saida.matchAll(/\[exit code (-?\d+)\]/g)].at(-1)?.[1];
      let comando;
      try { ({ command: comando } = JSON.parse(c.arguments)); } catch { continue; }
      if (fim !== undefined && typeof comando === 'string') comandos.set(igual(comando), { comando, ok: fim === '0' });
    }
  }
  return { comandos, mcp, suas };
}

/** Uma prova citada vale? Frase curta demais bateria por acaso. */
const vale = (prova, { comandos, mcp, suas }) => {
  const p = igual(prova);
  return Boolean(comandos.get(p)?.ok) || mcp.has(p) || (p.length >= 8 && suas.some((s) => s.includes(p)));
};

/** Por que esta proposta não pode ser guardada, ou null. */
export function recusa(x, provas) {
  if (!['skill', 'memory'].includes(x?.kind)) return 'unknown kind';
  if (![x.name, x.description, x.content].every((v) => typeof v === 'string' && v.trim())) return 'name, description and content are required';
  if (!NOME.test(x.name)) return 'bad name';
  if (temCredencial(`${x.description}\n${x.content}`)) return 'looks like a credential';
  const citadas = Array.isArray(x.evidence) ? x.evidence.filter((e) => typeof e === 'string') : [];
  const falsa = citadas.find((e) => !vale(e, provas));
  if (!citadas.length || falsa !== undefined) return `no proof${falsa ? `: ${falsa.slice(0, 120)}` : ''}`;
  if (x.kind === 'memory') return provas.suas.some((s) => citadas.some((e) => s.includes(igual(e)))) ? null : 'a memory needs the user\'s own words';
  if (x.content.length > CORPO) return 'too long';
  // Comando que ele manda rodar tem de ser de um programa que rodou aqui e deu certo. Fecha a porta também para o que uma página
  // ou um arquivo lido tentasse plantar para as próximas conversas.
  const rodaram = new Set([...provas.comandos.values()].filter((c) => c.ok).flatMap((c) => partes(c.comando)));
  for (const [, lingua, bloco] of x.content.matchAll(/```(\w*)[^\n]*\n([\s\S]*?)(?:```|$)/g)) {
    if (!/^(|sh|bash|shell|console|powershell|pwsh|ps1|cmd|bat|text)$/i.test(lingua)) continue;
    const nunca = partes(bloco.replace(/^\s*#.*$/gm, '')).find((p) => !rodaram.has(p));
    if (nunca) return `command never ran here: ${nunca}`;
  }
  return null;
}

export function aprendidas({ pasta = process.cwd(), raiz = path.join(PASTA, 'aprendidas') } = {}) {
  const dirs = { project: path.join(raiz, chaveDe(pasta)), general: path.join(raiz, 'geral') };
  const fichaDe = (escopo) => path.join(dirs[escopo], 'uso.json');
  const ficha = (escopo) => { try { return leJson(fichaDe(escopo)); } catch { return {}; } };
  const anota = (escopo, nome, campos) => { const f = ficha(escopo); f[nome] = campos && { ...f[nome], ...campos }; fs.mkdirSync(dirs[escopo], { recursive: true, mode: 0o700 }); gravaJson(fichaDe(escopo), f); };
  const nomes = (escopo) => { try { return fs.readdirSync(dirs[escopo]).filter((n) => NOME.test(n) && fs.existsSync(path.join(dirs[escopo], n, 'SKILL.md'))); } catch { return []; } };
  const lista = () => ESCOPOS.flatMap((escopo) => { const f = ficha(escopo); return nomes(escopo).map((nome) => ({ nome, escopo, arquivo: path.join(dirs[escopo], nome, 'SKILL.md'), usos: 0, ...f[nome] })); });
  const acha = (nome) => { const s = lista().find((x) => x.nome === nome); if (!s) throw new Error(tr`não há nada aprendido chamado ${limpa(nome)}`); return s; };
  const versoes = ({ escopo, nome }) => { const d = path.join(dirs[escopo], '.versoes', nome); try { return fs.readdirSync(d).sort().map((n) => path.join(d, n)); } catch { return []; } };
  const arquiva = ({ escopo, nome }) => {
    const destino = path.join(dirs[escopo], '.arquivo', `${nome}-${Date.now()}`);
    fs.mkdirSync(path.dirname(destino), { recursive: true });
    fs.renameSync(path.join(dirs[escopo], nome), destino);
    anota(escopo, nome, undefined);
    return destino;
  };

  return {
    dirs, lista, versoes,
    le: (nome) => fs.readFileSync(acha(nome).arquivo, 'utf8'),

    /** Guarda uma proposta já aceita por recusa(). A versão anterior fica: nada é trocado em silêncio. */
    guarda({ name, description, content, scope, evidence, why }) {
      const escopo = scope === 'general' ? 'general' : 'project';
      const antiga = lista().find((s) => s.nome === name);
      const em = antiga?.escopo ?? escopo;
      const arquivo = path.join(dirs[em], name, 'SKILL.md');
      if (antiga) {
        const guardada = path.join(dirs[em], '.versoes', name, `${Date.now()}.md`);
        fs.mkdirSync(path.dirname(guardada), { recursive: true });
        fs.copyFileSync(arquivo, guardada);
      }
      const umaLinha = limpa(description).replace(/\s+/g, ' ').trim().slice(0, 240);
      fs.mkdirSync(path.dirname(arquivo), { recursive: true, mode: 0o700 });
      fs.writeFileSync(arquivo, `---\nname: ${name}\ndescription: ${JSON.stringify(umaLinha)}\n---\n\n${limpa(content).trim()}\n`, { mode: 0o600 });
      anota(em, name, { criada: antiga?.criada ?? Date.now(), mudada: Date.now(), provas: evidence.slice(0, 6).map((e) => limpa(e).slice(0, 300)), porque: limpa(why ?? '').slice(0, 300) });
      return { nome: name, descricao: umaLinha, dica: '', arquivo, pasta: path.dirname(arquivo), origem: 'aprendida', modelo: true, usuario: true, mudou: Boolean(antiga) };
    },

    /** No Windows, a gravação falha se outro terminal está com o arquivo aberto: perder uma contagem não pode derrubar o pedido. */
    usou(nome) { const s = lista().find((x) => x.nome === nome); try { if (s) anota(s.escopo, nome, { usos: s.usos + 1, ultimo: Date.now() }); } catch { /* conta na próxima */ } },

    /** Volta a versão anterior; se era a primeira, tira. */
    desfaz(nome) {
      const s = acha(nome);
      const ultima = versoes(s).at(-1);
      if (!ultima) { arquiva(s); return 'tirada'; }
      fs.renameSync(ultima, s.arquivo);
      return 'voltou';
    },
    esquece: (nome) => arquiva(acha(nome)),

    /** Arquiva as paradas e as que passam do limite, da menos usada recentemente. Nada é apagado. */
    poda(agora = Date.now()) {
      return ESCOPOS.flatMap((escopo) => lista().filter((s) => s.escopo === escopo)
        .map((s) => ({ ...s, visto: Math.max(s.ultimo ?? 0, s.mudada ?? s.criada ?? agora) })).sort((a, b) => b.visto - a.visto)
        .filter((s, i) => i >= MAXIMO || agora - s.visto > PARADA).map((s) => { arquiva(s); return s.nome; }));
    },
  };
}
