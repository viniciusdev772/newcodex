// `newcodex hub`: um quadro no navegador com vários NewCodex, cada um no seu terminal, e fios que os deixam trocar mensagens.
// Este servidor abre terminais, então só atende esta máquina e confere tudo: Host, Origin e um código em cabeçalho (nunca no endereço,
// salvo no fragmento, que o navegador não manda). A página tem o código que manda em tudo; cada NewCodex, um só dele, que só lista
// quem está ligado a ele, manda mensagem e, se a pessoa deixou os agentes autônomos, abre outro NewCodex.
import { randomBytes, timingSafeEqual } from 'node:crypto';
import fs from 'node:fs';
import http from 'node:http';
import path from 'node:path';
import { setTimeout as dorme } from 'node:timers/promises';
import { idioma, tr } from '../idioma.mjs';
import { abre, meio } from '../ferramentas/pty.mjs';
import { abreNavegador } from '../mcp/mcp-login.mjs';
import { PASTA, gravaJson, leJson } from '../provedores/auth.mjs';
import { MAXIMO, MODOS, TEXTO } from './ligacao.mjs';

const CABECAS = {
  // 'unsafe-inline' só no estilo: o xterm monta o dele na hora. Script, só os arquivos daqui.
  'Content-Security-Policy': "default-src 'none'; script-src 'self'; style-src 'self' 'unsafe-inline'; connect-src 'self'; img-src 'self' data:; frame-ancestors 'none'; base-uri 'none'; form-action 'none'",
  'X-Content-Type-Options': 'nosniff', 'Cache-Control': 'no-store', 'Referrer-Policy': 'no-referrer', 'Cross-Origin-Resource-Policy': 'same-origin',
};
const daqui = (nome) => path.join(import.meta.dirname, nome);
const xterm = (nome) => () => new URL(import.meta.resolve(`@xterm/xterm/${nome}`));
/** O que se pode pedir sem código: nada aqui é segredo. */
const ARQUIVOS = {
  '/': ['text/html', () => daqui('pagina.html')], '/pagina.css': ['text/css', () => daqui('pagina.css')], '/pagina.js': ['text/javascript', () => daqui('pagina.js')],
  '/xterm.js': ['text/javascript', xterm('lib/xterm.js')], '/xterm.css': ['text/css', xterm('css/xterm.css')],
};
const CORPO = 1e6; // bytes de um pedido
const GUARDADO = 200_000; // caracteres de cada terminal que voltam ao recarregar a página
/** As opções da janela que um agente abre: a permissão dele, e o modelo e o esforço que escolheu. Só o que tem a forma certa chega à linha de comando. */
const opcoesDe = ({ permissao, modelo, esforco }) => [
  ...(['plan', 'auto', 'bypass'].includes(permissao) ? [`--${permissao}`] : []),
  ...(/^[\w~][\w.:/@~-]{0,150}$/.test(modelo ?? '') ? [`--model=${modelo}`] : []),
  ...(/^[a-z]{1,20}$/.test(esforco ?? '') ? [`--effort=${esforco}`] : []),
];
const CONVERSAS = 100; // mensagens entre agentes que a página ainda mostra ao recarregar
const SITUACOES = ['trabalhando', 'espera', 'aguarda', 'parado'];

const textos = () => ({
  novaJanela: tr`Nova janela`, nome: tr`Nome`, pasta: tr`Pasta`, criar: tr`Criar`, cancelar: tr`Cancelar`, fechar: tr`Fechar a janela`, reabrir: tr`Abrir de novo`,
  confirma: tr`Fechar esta janela? O NewCodex dela é encerrado.`, ligar: tr`Ligar a outra janela (arraste, ou Enter nas duas)`, desligar: tr`Desligar de`,
  escolha: tr`Escolha a outra janela: clique ou Enter no botão de ligar. Esc cancela.`, caiu: tr`O hub fechou. Rode "newcodex hub" de novo e abra o endereço que ele mostrar.`,
  semCodigo: tr`Abra o endereço inteiro que o "newcodex hub" mostrou no terminal.`, aproxima: tr`Aproximar`, afasta: tr`Afastar`, centraliza: tr`Voltar a 100%`,
  tamanho: tr`Redimensionar (arraste, ou use as setas)`, quadro: tr`Quadro de terminais`,
  agentes: tr`Agentes`, conversas: tr`Conversas`, painel: tr`Mostrar ou esconder o painel`, verTudo: tr`Ver tudo`, organizar: tr`Organizar lado a lado`, atalhos: tr`Atalhos`,
  ampliar: tr`Ampliar`, restaurar: tr`Voltar ao tamanho`, ligarTodos: tr`Ligar aos outros agentes`, ligarTodosPorque: tr`Eles podem se chamar sem você pedir.`, abertaPor: tr`aberto por`,
  vazio: tr`Nenhum agente aberto. Crie uma janela para começar.`, semConversas: tr`Quando um agente chamar outro, a mensagem aparece aqui.`, respondeu: tr`resposta`, autonomia: tr`Autonomia`,
  modos: {
    livre: [tr`Autônomos`, tr`Os agentes ligados se chamam e abrem outros por conta própria, sem limite de turnos.`],
    pedido: [tr`Sob pedido`, tr`Só se chamam quando você pede, ou para responder.`],
    pausa: [tr`Pausados`, tr`As mensagens entre eles ficam guardadas até você soltar.`],
  },
  situacoes: { abrindo: tr`abrindo`, trabalhando: tr`trabalhando`, espera: tr`precisa de você`, aguarda: tr`esperando outro agente`, parado: tr`livre`, encerrado: tr`encerrado` },
  teclas: [
    ['Alt+N', tr`nova janela`], [tr`Ctrl+Shift+Espaço`, tr`sair do terminal para a barra da janela`], [tr`Setas`, tr`mover a janela, ou o quadro`], [tr`Shift+setas`, tr`redimensionar a janela`],
    ['Enter', tr`voltar ao terminal`], ['Delete', tr`fechar a janela`], [tr`Ctrl+roda`, tr`zoom`], [tr`Duplo clique na barra`, tr`ampliar a janela`],
  ],
});

const igual = (dado, certo) => { const a = Buffer.from(String(dado ?? '')); const b = Buffer.from(certo); return a.length === b.length && timingSafeEqual(a, b); };
const novoCodigo = () => randomBytes(32).toString('base64url');
const numero = (v, de, ate, padrao) => (Number.isFinite(v) ? Math.min(ate, Math.max(de, Math.round(v))) : padrao);
const limpaNome = (n) => String(n ?? '').replace(/[\x00-\x1f\x7f"\u202a-\u202e\u2066-\u2069]/g, '').trim().slice(0, 40);
const falha = (codigo, erro) => Object.assign(new Error(erro), { codigo });

/**
 * Corta o começo do que passou do teto, sempre num ESC, e anota em `modos` o que o pedaço jogado fora ligou ou desligou no terminal (tela
 * alternativa, mouse, colagem): o programa só diz isso ao abrir.
 */
export function apara(saida, modos, teto = GUARDADO) {
  if (saida.length <= teto) return saida;
  const esc = saida.indexOf('\x1b', saida.length - teto);
  const corte = esc < 0 ? saida.length - teto : esc;
  for (const [, quais, como] of saida.slice(0, corte).matchAll(/\x1b\[\?([\d;]+)([hl])/g)) for (const m of quais.split(';')) modos.set(m, como);
  return saida.slice(corte);
}

/** Este NewCodex, nesta máquina: o comando é nosso, e nada que venha da página entra nele. */
function linhaDeComando([programa, ...args]) {
  if (process.platform === 'win32') return `& ${[programa, ...args].map((a) => `'${a.replace(/['‘’‚‛]/g, '$&$&')}'`).join(' ')}`;
  return `exec ${[programa, ...args].map((a) => `'${a.replaceAll("'", "'\\''")}'`).join(' ')}`;
}

/**
 * Sobe o hub. `programa` é [executável, ...argumentos] do que cada janela roda; `pasta`, a das janelas novas.
 * Devolve { url, origem, codigo, janelas, fecha }.
 */
export async function abreHub({ pasta = process.cwd(), mais = [], programa = [process.execPath, path.join(import.meta.dirname, '../../cli.mjs'), '--lang', idioma(), ...mais], arquivo = path.join(PASTA, 'hub.json') } = {}) {
  const como = meio(); // guardado: uma abertura que falha troca o meio() do processo por pipes, e nenhuma outra janela abriria
  if (!['conpty', 'python'].includes(como)) throw new Error(tr`O hub precisa de um terminal de verdade: o ConPTY do Windows, ou o python3 no Linux e no macOS. Aqui não há nenhum dos dois.`);
  const pastaDoHub = conferePasta(process.cwd(), pasta);
  const salvo = leJson(arquivo);
  const codigo = novoCodigo();
  const janelas = new Map();
  const fios = new Set(); // "a b", com a < b
  const quadro = { x: 0, y: 0, zoom: 1, ...salvo.quadro };
  const paginas = new Set();
  const conversas = [];
  let autonomia = MODOS.includes(salvo.autonomia) ? salvo.autonomia : 'livre';
  let [origem, fechando] = ['', false];

  const par = (a, b) => [a, b].sort().join(' ');
  const listaDeFios = () => [...fios].map((f) => f.split(' '));
  const ligadas = (j) => [...janelas.values()].filter((o) => o !== j && fios.has(par(j.id, o.id)));
  const publica = ({ id, nome, pasta, x, y, l, a, colunas, linhas, vivo, erro, situacao, por, cor }) => ({ id, nome, pasta, x, y, l, a, colunas, linhas, vivo, erro, situacao, por, cor });
  const avisa = (ev) => { for (const r of paginas) r.write(`data: ${JSON.stringify(ev)}\n\n`); };
  /** Cada NewCodex fica sabendo quem está ligado a ele e quanto pode agir: o modelo não precisa perguntar. */
  const doTime = (j) => ({ time: { autonomia, ligados: ligadas(j).map((o) => ({ nome: o.nome, pasta: o.pasta, vivo: o.vivo, por: o.por })) } });
  const contaTime = () => { for (const j of janelas.values()) j.ouvinte?.write(`${JSON.stringify(doTime(j))}\n`); };
  // ponytail: dois hubs ao mesmo tempo gravam um por cima do outro; um arquivo por pasta, se isso incomodar.
  const guarda = () => gravaJson(arquivo, { quadro, autonomia, janelas: [...janelas.values()].map(({ id, nome, pasta, x, y, l, a }) => ({ id, nome, pasta, x, y, l, a })), fios: listaDeFios() });

  function conferePasta(base, dada) {
    const alvo = path.resolve(base, String(dada || '.'));
    if (!fs.statSync(alvo, { throwIfNoEntry: false })?.isDirectory()) throw falha(400, tr`Não é uma pasta: ${alvo}`);
    return fs.realpathSync.native(alvo);
  }

  const nomeLivre = (quer) => {
    const usados = new Set([...janelas.values()].map((j) => j.nome.toLowerCase()));
    const base = limpaNome(quer) || tr`Agente ${janelas.size + 1}`;
    let nome = base;
    for (let n = 2; usados.has(nome.toLowerCase()); n++) nome = `${base} ${n}`;
    return nome;
  };

  async function liga(j) {
    Object.assign(j, { vivo: true, erro: undefined, situacao: undefined, saida: '', modos: new Map(), codigo: novoCodigo(), ouvinte: null, fila: [], pty: null });
    contaTime();
    const meu = j.codigo; // de uma vida anterior da janela, nada mais entra
    const saiu = () => {
      if (j.codigo !== meu) return;
      j.vivo = false;
      j.ouvinte?.end();
      if (fechando || !janelas.has(j.id)) return;
      avisa({ t: 'janela', j: publica(j) });
      contaTime();
    };
    try {
      const pty = await abre({
        comando: linhaDeComando([...programa, ...(j.opcoes ?? [])]), pasta: j.pasta, colunas: j.colunas ?? 80, linhas: j.linhas ?? 24,
        env: { NEWCODEX_HUB: origem, NEWCODEX_HUB_CODIGO: meu, COLORTERM: 'truecolor' },
        aoDado: (d) => { if (j.codigo !== meu) return; j.saida = apara(j.saida + d, j.modos); avisa({ t: 'dados', id: j.id, d }); },
        aoModo() {}, aoRecusar() {}, aoSair: saiu,
      }, como);
      if (!['conpty', 'python'].includes(pty.tipo)) { pty.mata(); throw new Error(tr`o terminal não abriu: ${pty.porque ?? pty.tipo}`); }
      if (fechando || !janelas.has(j.id) || j.codigo !== meu) return pty.mata(); // fecharam enquanto abria
      j.pty = pty;
    } catch (e) { j.erro = e.message; saiu(); }
    avisa({ t: 'janela', j: publica(j) });
  }

  function cria({ id = randomBytes(6).toString('hex'), nome, pasta: onde, x, y, l, a }) {
    if (janelas.size >= MAXIMO) throw falha(409, tr`São no máximo ${MAXIMO} janelas.`);
    const n = janelas.size;
    const j = { id, nome: nomeLivre(nome), pasta: conferePasta(pastaDoHub, onde || pastaDoHub), x: numero(x, -1e5, 1e5, 40 + (n % 4) * 60), y: numero(y, -1e5, 1e5, 70 + (n % 4) * 50), l: numero(l, 320, 3000, 640), a: numero(a, 200, 2000, 420), vivo: true };
    const usadas = new Set([...janelas.values()].map((o) => o.cor));
    for (j.cor = 0; usadas.has(j.cor);) j.cor++; // a página tem 8 cores e recomeça
    janelas.set(id, j);
    return j;
  }

  const janela = (id) => { const j = janelas.get(id); if (!j) throw falha(404, 'no such window'); return j; };

  /** Abre uma janela já ligada a `outras`. Ela aparece logo na página: o terminal leva um ou dois segundos para abrir. */
  function nova(dados, outras, por, opcoes) {
    const j = Object.assign(cria(dados), { por, opcoes });
    for (const o of outras) fios.add(par(j.id, o.id));
    guarda();
    liga(j);
    avisa({ t: 'janela', j: publica(j) });
    avisa({ t: 'fios', fios: listaDeFios() });
    return j;
  }

  /** O primeiro lugar vago à direita de `j`, ou nas linhas de baixo. */
  function vagoPerto(j) {
    const [l, a] = [640, 420];
    const cabe = (x, y) => [...janelas.values()].every((o) => x + l + 40 <= o.x || o.x + o.l + 40 <= x || y + a + 40 <= o.y || o.y + o.a + 40 <= y);
    for (let linha = 0; ; linha++) for (let coluna = linha ? 0 : 1; coluna < 4; coluna++) {
      const [x, y] = [j.x + coluna * (l + 60), j.y + linha * (a + 60)];
      if (cabe(x, y)) return { x, y, l, a };
    }
  }

  /** Entrega já, ou guarda: ele ainda está abrindo, ou a pessoa pausou as conversas. */
  function entrega(j, m) {
    if (j.ouvinte && autonomia !== 'pausa') j.ouvinte.write(`${JSON.stringify(m)}\n`);
    else j.fila.push(m);
  }
  const solta = (j) => { if (j.ouvinte && autonomia !== 'pausa') for (const m of j.fila.splice(0)) j.ouvinte.write(`${JSON.stringify(m)}\n`); };

  function conversa(de, para, texto, resposta) {
    const c = { de: de.id, para: para.id, deNome: de.nome, paraNome: para.nome, texto, resposta, em: Date.now() };
    conversas.push(c);
    conversas.splice(0, conversas.length - CONVERSAS);
    avisa({ t: 'recado', ...c });
  }

  const textoDe = (t) => { if (typeof t !== 'string' || !t.trim() || t.length > TEXTO) throw falha(400, `the message must have from 1 to ${TEXTO} characters`); return t; };

  // O que a página pede.
  const API = {
    janela(c) {
      const outras = [...janelas.values()];
      return publica(nova({ ...(outras.length && vagoPerto(outras.at(-1))), ...c, id: undefined }, c.ligar ? outras : []));
    },
    autonomia(c) {
      if (!MODOS.includes(c.modo)) throw falha(400, 'no such mode');
      autonomia = c.modo;
      guarda();
      contaTime();
      for (const j of janelas.values()) solta(j);
      avisa({ t: 'autonomia', modo: autonomia });
    },
    teclas(c) { const j = janela(c.id); if (j.vivo && typeof c.dados === 'string' && c.dados) j.pty?.tecla(c.dados); },
    tamanho(c) {
      const j = janela(c.id);
      [j.colunas, j.linhas] = [numero(c.colunas, 10, 500, 80), numero(c.linhas, 3, 300, 24)];
      j.pty?.tamanho(j.colunas, j.linhas);
    },
    posicao(c) {
      const j = janela(c.id);
      [j.x, j.y, j.l, j.a] = [numero(c.x, -1e5, 1e5, j.x), numero(c.y, -1e5, 1e5, j.y), numero(c.l, 320, 3000, j.l), numero(c.a, 200, 2000, j.a)];
      guarda();
    },
    quadro(c) {
      Object.assign(quadro, { x: numero(c.x, -1e5, 1e5, quadro.x), y: numero(c.y, -1e5, 1e5, quadro.y), zoom: Number.isFinite(c.zoom) ? Math.min(2, Math.max(0.4, c.zoom)) : quadro.zoom });
      guarda();
    },
    fio(c) {
      const [a, b] = [janela(c.a), janela(c.b)];
      if (a === b) throw falha(400, 'a window cannot be linked to itself');
      if (c.liga) fios.add(par(a.id, b.id)); else fios.delete(par(a.id, b.id));
      guarda();
      avisa({ t: 'fios', fios: listaDeFios() });
      contaTime();
    },
    fecha(c) {
      const j = janela(c.id);
      janelas.delete(j.id);
      for (const f of fios) if (f.split(' ').includes(j.id)) fios.delete(f);
      j.ouvinte?.end();
      j.pty?.mata();
      guarda();
      avisa({ t: 'fecha', id: j.id });
      avisa({ t: 'fios', fios: listaDeFios() });
      contaTime();
    },
    async reabre(c) { const j = janela(c.id); if (!j.vivo) await liga(j); return publica(j); },
  };

  function fluxo(res) {
    res.writeHead(200, { ...CABECAS, 'Content-Type': 'text/event-stream; charset=utf-8' });
    res.write(`data: ${JSON.stringify({ t: 'estado', pasta: pastaDoHub, quadro, autonomia, conversas, fios: listaDeFios(), janelas: [...janelas.values()].map((j) => ({ ...publica(j), saida: [...j.modos].map(([m, c]) => `\x1b[?${m}${c}`).join('') + j.saida })) })}\n\n`);
    paginas.add(res);
    res.on('close', () => paginas.delete(res));
    // O que foi guardado é um pedaço: a tela cheia do NewCodex só se redesenha inteira quando o tamanho muda.
    for (const j of janelas.values()) {
      if (!j.pty || !j.vivo) continue;
      const { pty, colunas = 80, linhas = 24 } = j;
      pty.tamanho(colunas, linhas - 1);
      setTimeout(() => pty.tamanho(j.colunas ?? colunas, j.linhas ?? linhas), 200).unref();
    }
  }

  // O que um NewCodex pede: só quem está ligado a ele.
  function filho(j, rota, corpo, res, responde) {
    if (rota === 'recados') {
      j.ouvinte?.end();
      j.ouvinte = res;
      res.writeHead(200, { ...CABECAS, 'Content-Type': 'application/x-ndjson; charset=utf-8' });
      res.flushHeaders();
      res.write(`${JSON.stringify(doTime(j))}\n`);
      solta(j);
      return res.on('close', () => { if (j.ouvinte === res) j.ouvinte = null; });
    }
    if (rota === 'ligados') return responde(200, { abertas: janelas.size, ligados: ligadas(j).map((o) => ({ nome: o.nome, pasta: o.pasta, vivo: o.vivo, situacao: o.situacao, por: o.por })) });
    if (rota === 'situacao') {
      if (!SITUACOES.includes(corpo.situacao)) throw falha(400, 'no such state');
      j.situacao = corpo.situacao;
      avisa({ t: 'situacao', id: j.id, situacao: j.situacao });
      return responde(200, {});
    }
    if (rota === 'abre') {
      const tarefa = textoDe(corpo.tarefa);
      const pasta = conferePasta(j.pasta, corpo.pasta); // fora do projeto dele, a pessoa já aprovou lá (`perigo`, em ligacao.mjs)
      const { texto: contexto, id } = Object(corpo.fundo);
      const fundo = typeof contexto === 'string' && /^hub-[0-9a-f-]{36}$/.test(id) ? { texto: contexto, id } : undefined;
      const o = nova({ nome: corpo.nome, pasta, ...vagoPerto(j) }, [j, ...ligadas(j)], j.nome, opcoesDe(corpo));
      entrega(o, { de: j.nome, texto: tarefa, resposta: false, fundo });
      conversa(j, o, tarefa, false);
      return responde(200, { nome: o.nome, pasta: o.pasta });
    }
    if (!['envia', 'para', 'fecha'].includes(rota)) throw falha(404, 'no such route');
    const alvo = ligadas(j).find((o) => o.nome === corpo.para);
    if (!alvo) throw falha(403, `no agent called "${String(corpo.para).slice(0, 40)}" is linked to you; use action "list"`);
    if (rota === 'fecha') { // janela aberta pela pessoa, ela já aprovou fechar (`perigo`, em ligacao.mjs)
      conversa(j, alvo, tr`fechou este agente`, false);
      API.fecha({ id: alvo.id });
      return responde(200, {});
    }
    if (!alvo.vivo) throw falha(409, `"${alvo.nome}" is closed`);
    if (rota === 'para') { // vale na hora, também com as conversas pausadas
      alvo.fila = alvo.fila.filter((m) => m.de !== j.nome);
      alvo.ouvinte?.write(`${JSON.stringify({ de: j.nome, parar: true })}\n`);
      conversa(j, alvo, tr`interrompeu este agente`, false);
      return responde(200, {});
    }
    const [texto, resposta] = [textoDe(corpo.texto), corpo.resposta === true];
    entrega(alvo, { de: j.nome, texto, resposta });
    conversa(j, alvo, texto, resposta);
    return responde(200, {});
  }

  async function corpoDe(req) {
    if (!/^application\/json\b/.test(req.headers['content-type'] ?? '')) throw falha(415, 'send JSON');
    const pedacos = [];
    let n = 0;
    for await (const p of req) {
      if ((n += p.length) > CORPO) throw falha(413, 'too large');
      pedacos.push(p);
    }
    try { return Object(JSON.parse(Buffer.concat(pedacos).toString() || '{}')); } catch { throw falha(400, 'bad JSON'); }
  }

  async function atende(req, res) {
    const responde = (status, dados) => res.writeHead(status, { ...CABECAS, ...(dados !== undefined && { 'Content-Type': 'application/json' }) }).end(dados === undefined ? undefined : JSON.stringify(dados));
    if (req.headers.host !== origem.slice('http://'.length)) return responde(403); // outro nome apontado para cá
    const { origin } = req.headers;
    if ((origin !== undefined && origin !== origem) || !['same-origin', 'none', undefined].includes(req.headers['sec-fetch-site'])) return responde(403);
    const [, area, rota] = req.url.match(/^\/(api|filho)\/([a-z]+)$/) ?? []; // com "?" ou o que for, não é rota nenhuma
    const metodo = ['fluxo', 'recados', 'ligados'].includes(rota) ? 'GET' : 'POST';
    if (!area) {
      if (req.method !== 'GET') return responde(405);
      if (req.url === '/textos.json') return responde(200, { ...textos(), idioma: idioma() }); // os da tela: nada secreto
      if (!Object.hasOwn(ARQUIVOS, req.url)) return responde(req.url === '/favicon.ico' ? 204 : 404);
      const [tipo, onde] = ARQUIVOS[req.url];
      return res.writeHead(200, { ...CABECAS, 'Content-Type': `${tipo}; charset=utf-8` }).end(fs.readFileSync(onde()));
    }
    let j;
    if (area === 'filho') {
      if (origin !== undefined) return responde(403); // nenhuma página fala por um NewCodex
      for (const o of janelas.values()) if (o.vivo && o.codigo && igual(req.headers['x-codigo'], o.codigo)) j = o;
      if (!j) return responde(401);
    } else if (!igual(req.headers['x-codigo'], codigo)) return responde(401);
    if (req.method !== metodo) return responde(405); // e sem OPTIONS: não há CORS
    if (area === 'api' && metodo === 'POST' && origin !== origem) return responde(403);
    const corpo = metodo === 'POST' ? await corpoDe(req) : undefined;
    if (area === 'filho') return filho(j, rota, corpo, res, responde);
    if (rota === 'fluxo') return fluxo(res);
    if (!Object.hasOwn(API, rota)) return responde(404);
    return responde(200, (await API[rota](corpo)) ?? {});
  }

  const servidor = http.createServer((req, res) => atende(req, res).catch((e) => {
    if (res.headersSent) return res.destroy();
    res.writeHead(e.codigo ?? 500, { ...CABECAS, 'Content-Type': 'application/json', Connection: 'close' }).end(JSON.stringify({ erro: e.message }));
  }));
  await new Promise((ok, nao) => { servidor.once('error', nao); servidor.listen(0, '127.0.0.1', ok); });
  origem = `http://127.0.0.1:${servidor.address().port}`;

  // Uma linha vazia de tempos em tempos: sem nada chegando por 5 minutos, o fetch do NewCodex desistiria da escuta.
  const pulso = setInterval(() => { for (const j of janelas.values()) j.ouvinte?.write('\n'); }, 60_000).unref();

  // Volta ao que estava. Janela de pasta que sumiu não volta.
  for (const s of salvo.janelas ?? []) try { if (/^[a-f0-9]{12}$/.test(s.id)) cria(s); } catch { /* a pasta não existe mais */ }
  for (const [a, b] of salvo.fios ?? []) if (janelas.has(a) && janelas.has(b) && a !== b) fios.add(par(a, b));
  if (!janelas.size) cria({});
  await Promise.all([...janelas.values()].map(liga));
  guarda();

  return {
    url: `${origem}/#${codigo}`, origem, codigo, janelas,
    async fecha() {
      fechando = true;
      const vivas = [...janelas.values()].filter((j) => j.vivo && j.pty);
      for (const j of vivas) j.pty.mata();
      for (let i = 0; i < 100 && vivas.some((j) => j.vivo); i++) await dorme(50);
      clearInterval(pulso);
      servidor.closeAllConnections();
      servidor.close();
    },
  };
}

/** `newcodex hub [pasta]`. `mais` são as opções dadas aqui que valem em cada janela. */
export async function comandoHub(pasta, mais) {
  const hub = await abreHub({ pasta, mais });
  console.log(tr`Hub aberto em ${hub.url}\nQuem tem este endereço controla os terminais: não o mostre a ninguém. Ctrl+C fecha o hub e os NewCodex dele.`);
  abreNavegador(hub.url);
  let saindo;
  for (const s of ['SIGINT', 'SIGTERM', 'SIGHUP', 'SIGBREAK']) process.on(s, () => { saindo ??= hub.fecha().then(() => process.exit(0)); });
}
