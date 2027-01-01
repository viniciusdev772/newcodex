// A oficina: as ferramentas do NewCodex que precisam de um processo vivo ou de um servidor de linguagem, rodando no Node do Linux do celular
// com o mesmo código do computador. Quem manda é o laço em Kotlin (Oficina.kt): daqui nada roda sem ele pedir, e tudo o que precisa de
// aprovação volta para lá. Uma mensagem JSON por linha, nos dois sentidos.
import { createInterface } from 'node:readline';
import { FERRAMENTAS } from '../src/ferramentas/ferramentas.mjs';
import { Processos } from '../src/ferramentas/processos.mjs';

const diz = (m) => process.stdout.write(`${JSON.stringify(m)}\n`);
console.log = console.info = console.warn = (...a) => process.stderr.write(`${a.join(' ')}\n`); // a saída é só do protocolo
let ultimo = 0;
const esperas = new Map(); // o que pedimos ao laço
const abertas = new Map(); // chamadas em andamento: id -> AbortController
const pede = (o) => new Promise((ok, nao) => { const pede = ++ultimo; esperas.set(pede, { ok, nao }); diz({ pede, ...o }); });

const sessoes = new Map(); // cada conversa, e cada agente, tem os seus terminais e a sua depuração
let lsp;
/** Os servidores de linguagem do projeto, com o que a pessoa guardou em /lsp. Nenhum liga até o agente pedir. */
async function servidores() {
  if (!lsp) { const [{ Lsp }, { PASTA, leJson }] = await Promise.all([import('../src/lsp/lsp.mjs'), import('../src/provedores/auth.mjs')]); lsp ??= new Lsp(leJson(`${PASTA}/app.json`).lsp); }
  return lsp;
}
const sessao = (nome) => { if (!sessoes.has(nome)) sessoes.set(nome, { processos: new Processos(), vistos: { tem: () => false, mudou: () => false, viu() {} }, extras: {}, preparadas: new Map(), get lsp() { return lsp; } }); return sessoes.get(nome); };

const DE = {
  terminal: async () => (await import('../src/ferramentas/terminal.mjs')).FERRAMENTAS_TERMINAL,
  code: async () => { await servidores(); return (await import('../src/ferramentas/codigo.mjs')).FERRAMENTAS_CODIGO; },
  debug: async () => (await import('../src/depura/depurador.mjs')).FERRAMENTAS_DEPURA,
  generate_image: async () => (await import('../src/ferramentas/imagem.mjs')).FERRAMENTAS_IMAGEM,
};
DE.rename_symbol = DE.code;
DE.debug_control = DE.debug;

/** run_program: o programa roda isolado, e cada chamada dele é feita pelo laço, com as permissões de sempre. `leem`: as que podem ir juntas. */
async function programa({ code, leem, podem }, { id, sinal }) {
  const { roda, rodape } = await import('../src/ferramentas/programa.mjs');
  if (!code?.trim()) throw new Error('the program is empty. Write JavaScript that calls tools and prints the result with text().');
  const chamadas = new Map();
  const mudados = {};
  let [falhas, negado] = [0, undefined];
  const r = await roda(code, { sinal, prepara: ({ ns, nome, args }) => {
    if (!ns && nome.startsWith('mcp_')) { const i = nome.indexOf('__'); if (i > 0) [ns, nome] = [nome.slice(0, i), nome.slice(i + 2)]; }
    const inteiro = ns && ns !== 'workspace' ? `${ns}.${nome}` : nome;
    const vale = ns?.startsWith('mcp_') || podem.includes(nome);
    return { livre: !ns?.startsWith('mcp_') && leem.includes(nome), faz: async () => {
      chamadas.set(vale ? inteiro : 'refused', (chamadas.get(vale ? inteiro : 'refused') ?? 0) + 1);
      try {
        if (!vale) throw new Error(`${inteiro} cannot be called from a program, or does not exist; call it directly`);
        const { texto, erro, negou, muda } = await pede({ de: id, chama: { ns, nome, args } });
        if (negou) negado ??= negou;
        if (erro) throw new Error(texto);
        for (const p of muda ?? []) mudados[p] = 'changed';
        return texto;
      } catch (e) { falhas++; throw e; }
    } };
  } });
  const fim = rodape({ chamadas, falhas, naoFeitas: r.naoFeitas, negado, mudados });
  const erro = r.motivo ? `program stopped: ${r.motivo}` : r.erro?.replace(/^Error: /, '');
  if (erro !== undefined) throw new Error(`${erro}${r.linha ? `\nat line ${r.linha} of the program` : ''}${r.impresso && `\nIt had printed:\n${r.impresso}`}${fim}`);
  return `${r.impresso || '(the program printed nothing; use text(value) to return something)'}${fim}`;
}

async function faz({ id, nome, args, sessao: qual, prepara }) {
  const ctl = new AbortController();
  abertas.set(id, ctl);
  const s = sessao(qual);
  // O estado dos terminais vai junto: com a linha que está escrita neles, o laço sabe o que um Enter faria.
  const linhas = () => Object.fromEntries(s.processos.rodando.filter((p) => p.terminal).map((p) => [p.id, { escrita: p.terminal.linhaEscrita, atual: p.terminal.linhaAtual, comando: p.command }]));
  try {
    const ui = { andamento: (_, t) => diz({ id, andamento: String(t) }), terminal: (_, t) => diz({ id, andamento: t.texto() }), resultado() {}, aviso: (t) => diz({ id, andamento: String(t) }),
      pedeSenha: (_, { comando, linha }) => pede({ de: id, senha: { comando, linha } }).then((r) => r.senha ?? null) };
    const ctx = { sinal: ctl.signal, ui, chamada: { call_id: id }, sessao: s, processos: s.processos, turno: {}, opcoes: {} };
    let saida;
    if (nome === 'run_program') saida = await programa(args, { id, sinal: ctl.signal });
    else {
      const t = (await DE[nome]())[nome];
      if (nome === 'terminal') Object.assign(FERRAMENTAS, { terminal: t });
      let a = args;
      if (nome === 'code' && a.path) lsp.liga(a.path);
      if (nome === 'rename_symbol') {
        if (prepara) {
          lsp.liga(a.path);
          a = await t.prepara(a, ctx);
          s.preparadas.set(args.symbol, a);
          return diz({ id, ok: true, saida: '', caminhos: a.mudancas.map((m) => m.path), mostra: t.mostra(a) });
        }
        a = s.preparadas.get(args.symbol);
        s.preparadas.delete(args.symbol);
      }
      saida = await t.executa(a, ctx);
    }
    diz({ id, ok: true, saida, terminais: linhas() });
  } catch (e) { diz({ id, ok: false, saida: String(e?.message ?? e), terminais: linhas() }); } finally { abertas.delete(id); }
}

/**
 * Um comando da CLI (comandos.mjs). O que ele pergunta volta para a pessoa: { escolhidos } são os índices, `texto` o que ela escreveu, e sem nenhum dos dois
 * ela desistiu. `le` pede ao laço a leitura de um modelo, fora da conversa.
 */
async function roda({ id, comando: c }) {
  const ctl = new AbortController();
  abertas.set(id, ctl);
  try {
    const { comando } = await import('./comandos.mjs');
    const fim = await comando(c, { sinal: ctl.signal, lsp: c.nome === 'lsp' ? await servidores() : undefined, diz: (x) => diz({ id, ...x }), 
      pergunta: (escolhe) => pede({ de: id, escolhe }).then((r) => ({ escolhidos: r.escolhidos ?? [], texto: r.texto })),
      le: (instrucoes, conteudo) => pede({ de: id, modelo: { instrucoes, conteudo } }).then((r) => { if (r.erro) throw new Error(r.texto); return { texto: r.texto ?? '', tokens: r.tokens ?? 0 }; }) });
    diz({ id, ok: true, saida: '', fim });
  } catch (e) { diz({ id, ok: false, saida: String(e?.message ?? e) }); } finally { abertas.delete(id); }
}

/** O que o app olha antes de um comando ou depois de uma leitura (olha.mjs). */
async function ve({ id, olha: o }) {
  const ctl = new AbortController();
  abertas.set(id, ctl);
  try {
    const { olha } = await import('./olha.mjs');
    diz({ id, ok: true, visto: await olha(o, { sinal: ctl.signal, lsp, diz: (x) => diz({ id, ...x }) }) });
  } catch (e) { diz({ id, ok: false, saida: String(e?.message ?? e) }); } finally { abertas.delete(id); }
}

function fecha(qual) {
  const s = sessoes.get(qual);
  sessoes.delete(qual);
  s?.processos.para();
  s?.depuracao?.para();
}

createInterface({ input: process.stdin }).on('line', (l) => {
  const m = JSON.parse(l);
  if (m.responde) { const p = esperas.get(m.responde); esperas.delete(m.responde); p?.ok(m); }
  else if (m.para) abertas.get(m.para)?.abort(new Error('interrupted'));
  else if (m.fechaSessao) fecha(m.fechaSessao);
  else if (m.comando) roda(m);
  else if (m.olha) ve(m);
  else if (m.nome) faz(m);
}).on('close', () => { for (const q of [...sessoes.keys()]) fecha(q); lsp?.fecha?.(); setTimeout(() => process.exit(0), 200); });
process.on('uncaughtException', (e) => process.stderr.write(`${e.stack}\n`)); // uma ferramenta com defeito não derruba as outras
diz({ pronta: process.version });
