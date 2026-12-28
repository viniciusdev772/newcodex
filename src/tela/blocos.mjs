// Como cada bloco da conversa vira linhas. Regra geral: uma linha de resumo, conteúdo só ao clicar.
import { FERRAMENTAS, limpa, semCitacao } from '../ferramentas/ferramentas.mjs';
import { leRodape } from '../ferramentas/programa.mjs';
import { linguaDe, realca, realcaDiff } from './cores.mjs';
import { COR, encurta, encurtaCaminho, fatia, fatiaLinha, larguraLinha, markdown, quebra } from './texto.mjs';

export const GIRO = '⠋⠙⠹⠸⠼⠴⠦⠧⠇⠏';
const EDITAR = ['Editando', 'Editou'];
const VERBO = {
  read_file: ['Lendo', 'Leu'], list_dir: ['Listando', 'Listou'], find_files: ['Procurando', 'Procurou'], search: ['Buscando', 'Buscou'],
  apply_patch: EDITAR, edit_file: EDITAR, write_file: ['Escrevendo', 'Reescreveu'],
  move_file: ['Movendo', 'Moveu'], copy_file: ['Copiando', 'Copiou'], delete_file: ['Apagando', 'Apagou'],
  generate_image: ['Gerando', 'Gerou'], render_image: ['Renderizando', 'Renderizou'],
  use_skill: ['Abrindo', 'Usou'], remember: ['Guardando na memória', 'Guardou na memória'], recall: ['Consultando', 'Consultou'], forget: ['Esquecendo', 'Esqueceu'],
  spawn_agents: ['Delegando a', 'Delegou a'], wait_agents: ['Esperando', 'Esperou'], message_agent: ['Escrevendo', 'Mandou mensagem'], stop_agent: ['Parando', 'Parou'],
  ask_lead: ['Perguntando', 'Perguntou'], ask_user: ['Perguntando', 'Perguntou'], list_mcp_resources: ['Listando', 'Listou'], read_mcp_resource: ['Lendo', 'Leu'],
};
const LEITURAS = ['read_file', 'list_dir', 'find_files', 'search'];
const linha = (spans, marcas) => Object.assign(spans, marcas);
const plural = (n, um, varios) => `${n} ${n === 1 ? um : varios}`;
const soTexto = (t) => t.replaceAll('\t', '    ');
export const tempo = (ms) => (ms < 10_000 ? `${(ms / 1000).toFixed(1).replace('.', ',')}s` : ms < 60_000 ? `${Math.floor(ms / 1000)}s` : `${Math.floor(ms / 60_000)}m${String(Math.floor(ms / 1000) % 60).padStart(2, '0')}s`);
const tamanho = (n) => (n < 1000 ? `${n} bytes` : n < 1e6 ? `${(n / 1000).toFixed(1).replace('.', ',')} KB` : `${(n / 1e6).toFixed(1).replace('.', ',')} MB`);

// ---------- rascunho: argumentos que o modelo ainda está escrevendo ----------

/** Valor, talvez incompleto, de um campo de texto num JSON que ainda não terminou. */
function campo(bruto, nome) {
  const m = bruto.match(new RegExp(`"${nome}"\\s*:\\s*"([^"\\\\]*(?:\\\\.[^"\\\\]*)*)`, 's'));
  if (!m) return '';
  for (const t of [m[1], m[1].replace(/\\u[0-9a-f]{0,3}$/i, '')]) try { return limpa(JSON.parse(`"${t}"`)); } catch { /* escape cortado */ }
  return '';
}

/** O rodapé que o harness põe no fim de um programa, em português: o que rodou, o que não rodou e o que falhou. null se não houver. */
export function rodape(texto) {
  const r = leRodape(texto);
  if (!r) return null;
  const [feitas, ...resto] = r.chamadas.split('; ');
  const conta = (fim, um, varios) => { const v = parseInt(resto.find((x) => x.endsWith(fim)), 10); return v ? plural(v, um, varios) : ''; };
  const n = feitas.split(', ').reduce((s, p) => s + parseInt(p, 10), 0);
  const falhou = conta('failed', 'falhou', 'falharam');
  return { saida: r.saida.trimEnd(), n, falhou, frase: [n ? `Chamadas: ${feitas}` : 'Nenhuma chamada', conta('not run', 'não foi feita', 'não foram feitas'), conta('denied', 'negada', 'negadas'), falhou].filter(Boolean).join(' · ') };
}

/** { alvo, conteudo } do que já chegou. */
export function parcial(nome, bruto) {
  if (nome === 'apply_patch' && bruto.startsWith('{')) bruto = campo(bruto, 'patch'); // pelo OpenRouter ele chega como argumento
  if (nome === 'apply_patch') return { alvo: [...bruto.matchAll(/^\*\*\* (?:Add|Update|Delete) File: (.+)\n/gm)].map((m) => m[1]).join(', '), conteudo: bruto };
  if (nome === 'run_program') { // um programa também pode começar por "{": só é argumento se for {"code":
    const json = '{"code":'.startsWith(bruto.slice(0, 60).replace(/\s+/g, '').slice(0, 8));
    return { alvo: 'programa.js', conteudo: json ? campo(bruto, 'code') : bruto };
  }
  return {
    alvo: ['path', 'from', 'command', 'pattern', 'glob'].map((c) => campo(bruto, c)).find(Boolean) ?? '',
    conteudo: campo(bruto, 'content') || campo(bruto, 'new_text'),
  };
}

// ---------- ações ----------

/** Troca a sintaxe do patch por algo legível: um título por arquivo e "⋯" entre trechos. */
function corpoDoPatch(corpo) {
  const varios = corpo.filter((l) => /^\*\*\* (Add|Update|Delete) File: /.test(l)).length > 1;
  const saida = [];
  saida.arquivos = new Map(); // linha -> arquivo que começa nela, para saber a linguagem
  for (const l of corpo) {
    const arquivo = l.match(/^\*\*\* (Add|Update|Delete) File: (.+)/);
    const destino = l.match(/^\*\*\* Move to: (.+)/);
    if (arquivo) saida.arquivos.set(saida.length, arquivo[2]);
    if (arquivo) { if (varios || arquivo[1] !== 'Update') saida.push(`▸ ${{ Add: 'cria', Update: 'altera', Delete: 'apaga' }[arquivo[1]]} ${arquivo[2]}`); }
    else if (destino) saida.push(`▸ move para ${destino[1]}`);
    else if (l.startsWith('@@')) { if (l.slice(2).trim() || (saida.length && !saida.at(-1).startsWith('▸ '))) saida.push(` ⋯ ${l.slice(2).trim()}`); }
    else if (!/^\*\*\* /.test(l)) saida.push(l);
  }
  return saida;
}

/** Trechos coloridos de cada linha de uma edição, ou null onde não há cor. `pula` é o tamanho do sinal no começo. */
function coresDaEdicao(corpo, patch, caminho) {
  const pula = patch ? 1 : 2;
  const linhas = corpo.map((l) => (/^( ⋯ |▸ )/.test(l) ? { tipo: '@', texto: '' } : { tipo: '+- '.includes(l[0]) ? l[0] : '@', texto: soTexto(l.slice(pula)) }));
  const inicios = patch ? [...corpo.arquivos] : [[0, caminho]];
  return inicios.flatMap(([de, arq], i) => realcaDiff(linhas.slice(i ? de : 0, inicios[i + 1]?.[0] ?? linhas.length), linguaDe(arq)));
}

/** "Ler a.mjs" -> "a.mjs" */
export const alvo = (b) => b.texto.slice(b.texto.indexOf(' ') + 1);

export function titulo(b) {
  if (b.nome === 'run_program') return b.rascunho !== undefined ? 'Escrevendo um programa' : { rodando: 'Rodando um programa', ok: 'Rodou um programa', erro: 'Programa com erro' }[b.estado] ?? 'Programa';
  const v = VERBO[b.nome];
  if (b.rascunho !== undefined) {
    const p = parcial(b.nome, b.rascunho);
    if (b.nome === 'shell') return p.alvo ? `$ ${p.alvo.split('\n')[0]}` : 'Preparando um comando';
    return v ? `${v[0]} ${p.alvo || '…'}` : `Preparando ${b.nome}`;
  }
  if (!v || !['rodando', 'ok'].includes(b.estado)) return b.texto; // perguntando, negado ou com erro: "Editar x"
  if (b.estado === 'ok' && b.saida.endsWith(' created.')) return `Criou ${alvo(b)}`;
  return `${v[b.estado === 'ok' ? 1 : 0]} ${alvo(b)}`;
}

function resumoDaAcao(b, corpo, le, max) {
  if (b.rascunho !== undefined) {
    const { conteudo } = parcial(b.nome, b.rascunho);
    return conteudo ? [[plural(conteudo.split('\n').length, 'linha', 'linhas'), COR.acento]] : [];
  }
  if (b.edita && (!b.imagem || b.nome === 'write_file') && corpo.length) {
    const n = (s) => corpo.filter((l) => l[0] === s).length;
    return [[`+${n('+')}`, COR.ok], [' ', ''], [`−${n('-')}`, COR.erro]];
  }
  if (b.nome === 'shell' && b.estado === 'rodando') return [[[b.solto && 'em segundo plano', tempo(Math.floor((Date.now() - b.inicio) / 1000) * 1000).replace(',0', ''), b.saida && plural(b.saida.split('\n').length, 'linha', 'linhas')].filter(Boolean).join(' · '), COR.fraco]];
  if (b.estado === 'rodando' || b.estado === 'pergunta') return b.andamento ? [[encurta(b.andamento, Math.min(40, max - 15)), COR.fraco]] : []; // 15: o começo do título e a seta
  if (b.nome === 'ask_user' && b.estado === 'ok') return [[encurta(b.saida.split('\n').filter((l) => l.startsWith('-> ')).map((l) => l.slice(3).replace('You decide.', 'o agente decide')).join(' · '), 60), COR.ok]];
  const linhas = b.chamadas ? plural(b.chamadas.n, 'chamada', 'chamadas') : b.imagem ? 'imagem' : b.saida ? plural(b.saida.split('\n').length, 'linha', 'linhas') : '';
  const partes = [!le && b.ms !== undefined && tempo(b.ms), linhas].filter(Boolean).join(' · ');
  const ruim = b.codigo ? `código ${b.codigo}` : b.chamadas?.falhou;
  return [...(ruim ? [[ruim, COR.erro], [' · ', COR.borda]] : []), [partes, COR.borda]];
}

/** A imagem aberta: o atalho para o app do sistema e as linhas dela, que a tela preenche com os blocos ou cobre com o Sixel. */
function figura(b, max) {
  const f = b.figura;
  if (!f || f.erro) return [linha([['    ', ''], [f ? encurta(f.erro, max - 4) : 'Carregando a imagem…', COR.fraco]], { pre: 4 })];
  const dados = [f.largura && `${f.largura}×${f.altura}`, tamanho(f.bytes)].filter(Boolean).join(' · ');
  return [linha([['    ', ''], [`${dados}  `, COR.fraco], ['↗ abrir no app', COR.acento], [f.linhas ? '' : '  (sem prévia deste formato neste sistema)', COR.borda]], { pre: 4, app: b.imagem }),
    ...Array.from({ length: f.linhas }, (_, k) => linha([], { figura: f, k }))];
}

function acao(b, max, aberto, quadro) {
  const [icone, cor] = {
    rodando: [GIRO[quadro], COR.acento], ok: ['✓', COR.ok], erro: ['✗', COR.erro], negado: ['⊘', COR.fraco], pergunta: ['?', COR.aviso], parado: ['■', COR.fraco],
  }[b.codigo ? 'erro' : b.estado];
  const le = Boolean(FERRAMENTAS[b.nome]?.le);
  const patch = b.nome === 'apply_patch';
  const vivo = b.rascunho !== undefined;
  const corpo = vivo ? [] : patch ? corpoDoPatch(b.corpo) : b.corpo;
  // Quem vai aprovar precisa ver tudo, sem corte e sem clicar.
  const inteiro = aberto || b.estado === 'pergunta';
  const temMais = vivo || corpo.length || b.saida || b.imagem;
  const resumo = [['  ', ''], ...(b.decisao?.aprova ? [[`${b.decisao.nome} aprovou `, COR.fraco]] : []), ...resumoDaAcao(b, corpo, le, max),...(temMais && b.estado !== 'pergunta' ? [[aberto ? '  ▾' : '  ▸', COR.borda]] : [])];
  const cabe = Math.max(8, max - 2 - larguraLinha(resumo));
  const t = titulo(b);
  const linhas = (inteiro ? fatia(t, cabe) : [encurta(t, cabe)])
    .map((s, i) => linha([i ? ['  ', ''] : [`${icone} `, cor], [s, le ? COR.fraco : COR.forte], ...(i ? [] : resumo)], { pre: 2, titulo: true, ...(i && { junta: '' }) }));

  if (!inteiro) {
    // Deu errado: uma linha com o motivo, para você decidir se vale abrir.
    if ((b.estado === 'erro' || b.codigo) && b.saida) {
      const ls = b.saida.split('\n').filter((l) => l.trim());
      const motivo = b.estado === 'erro' ? ls[0]?.replace(/^Error: /, '') : ls.find((l) => /\b(error|erro|fail(ed|ure)?|falh\w+|exception|cannot|not found)\b/i.test(l)) ?? ls.at(-1);
      if (motivo) linhas.push(linha([['  ', ''], [encurta(soTexto(motivo).trim(), max - 2), COR.fraco]], { pre: 2, titulo: true }));
    }
    return linhas;
  }

  const w = max - 4;
  // `texto` pode vir como trechos já coloridos.
  const spans = (texto, estilo = '') => (Array.isArray(texto) ? texto : [[soTexto(texto), estilo]]);
  const solta = (texto, estilo, extra) => fatiaLinha(spans(texto, estilo), w).forEach((p, i) => linhas.push(linha([['    ', ''], ...p], { pre: 4, ...extra, ...(i && { junta: '' }) })));
  const numerada = (texto, n, casas, ultimaMarca) => fatiaLinha(spans(texto), w - casas - 3).forEach((p, i) => linhas.push(linha(
    [['    ', ''], [i ? ' '.repeat(casas) : String(n).padStart(casas), COR.borda], [i ? ' ┊ ' : ultimaMarca, COR.borda], ...p], { pre: 4 + casas + 3, ...(i && { junta: '' }) })));
  const colorido = (ls, lingua) => realca(ls.map(soTexto).join('\n'), lingua) ?? ls;

  if (b.decisao) solta(b.decisao.frase, b.decisao.aprova ? COR.fraco : COR.aviso);
  if (vivo) { // clicou enquanto ele escreve: mostra o fim do que já chegou
    const { alvo: arq, conteudo } = parcial(b.nome, b.rascunho);
    const ls = conteudo.split('\n');
    const de = Math.max(0, ls.length - 20);
    if (de) solta(`… ${de} linhas antes`, COR.borda);
    // Lê um pouco antes do que mostra, para acertar comentário e texto abertos sem reler o arquivo inteiro a cada pedaço.
    const antes = Math.max(0, de - 100);
    colorido(ls.slice(antes), linguaDe(arq)).slice(de - antes).forEach((l, i) => numerada(l, de + i + 1, String(ls.length).length, ' │ '));
    return linhas;
  }
  if (b.nome === 'write_file') {
    const ls = corpo.map((l) => l.slice(2));
    const novo = b.saida.endsWith(' created.');
    if (b.imagem && b.estado === 'ok') linhas.push(...figura(b, max)); // SVG: o desenho primeiro, o código embaixo
    solta(`${b.estado === 'ok' ? (novo ? 'Arquivo novo' : 'Conteúdo trocado por inteiro') : 'Conteúdo'} · ${plural(ls.length, 'linha', 'linhas')} · ${tamanho(Buffer.byteLength(ls.join('\n')))}`, COR.fraco);
    colorido(ls, linguaDe(alvo(b))).forEach((l, i) => numerada(l, i + 1, String(ls.length).length, ' │ '));
  } else if (b.nome === 'run_program') {
    colorido(corpo, linguaDe('js')).forEach((l, i) => numerada(l, i + 1, String(corpo.length).length, ' │ '));
    if (b.chamadas) solta(b.chamadas.frase, COR.borda);
  } else if (/^mcp /i.test(b.texto)) for (const l of colorido(corpo, linguaDe('json'))) solta(l, COR.forte);
  else {
    const cores = b.edita && !b.imagem ? coresDaEdicao(corpo, patch, alvo(b)) : [];
    for (const [k, l] of corpo.entries()) {
      const sinal = b.edita && '+-'.includes(l[0]) ? l[0] : '';
      if (sinal) {
        fatiaLinha(cores[k] ?? spans(l.slice(patch ? 1 : 2)), w - 2).forEach((p, i) => linhas.push(linha(
          [[`${i ? ' ' : sinal === '-' ? '−' : '+'} `, ''], ...p], { recuo: 4, fundo: sinal === '+' ? COR.mais : COR.menos, pre: 6, ...(i && { junta: '' }) })));
      } else if (cores[k]) solta([['   ', ''], ...cores[k]], '', { pre: 6 });
      else solta(`${b.edita ? '  ' : ''}${l}`, l.startsWith('▸ ') ? COR.acento : b.edita ? COR.fraco : COR.forte, b.edita ? { pre: 6 } : undefined);
    }
  }
  if (b.imagem && b.estado === 'ok' && b.nome !== 'write_file') return [...linhas, ...figura(b, max)];
  const lido = b.nome === 'read_file' && b.estado === 'ok' && b.saida && realca(soTexto(b.saida), linguaDe(alvo(b).replace(/ \(linha \d+\)$/, '')));
  if (lido) for (const l of lido) solta(l);
  else if (b.saida && (!b.edita || b.estado === 'erro')) for (const l of b.saida.split('\n')) solta(l, b.estado === 'erro' ? COR.erro : COR.fraco);
  if (linhas.length > 12 && b.estado !== 'pergunta') linhas.push(linha([['    ▴ recolher', COR.acento]], { titulo: true }));
  return linhas;
}

/** Várias leituras seguidas numa linha só, sempre dizendo quais arquivos. */
function grupo(g, max) {
  const conta = (nome) => g.itens.filter((b) => b.nome === nome).length;
  const partes = [
    [conta('read_file'), 'leu 1 arquivo', (n) => `leu ${n} arquivos`], [conta('search'), 'fez 1 busca', (n) => `fez ${n} buscas`],
    [conta('find_files') + conta('list_dir'), 'listou 1 pasta', (n) => `listou ${n} pastas`],
  ].filter(([n]) => n).map(([n, um, varios]) => (n === 1 ? um : varios(n)));
  const t = partes.join(', ').replace(/^./, (c) => c.toUpperCase());
  const nomes = [...new Set(g.itens.map((b) => (b.nome === 'search' ? `"${alvo(b)}"` : alvo(b).split(/[\\/]/).pop())))].join(', ');
  return [linha([['✓ ', COR.ok], [t, COR.fraco], ['  ', ''], [encurta(nomes, Math.max(8, max - 8 - larguraLinha([[t, '']]))), COR.borda], ['  ▸', COR.borda]], { pre: 2, titulo: true })];
}

/** Junta leituras vizinhas que deram certo. Raciocínio escondido no meio não separa. */
export function agrupa(blocos, tudoAberto) {
  if (tudoAberto) return blocos;
  const saida = [];
  let atual = null;
  for (const b of blocos) {
    if (b.tipo === 'raciocinio' && !b.aberto) continue;
    const junta = b.tipo === 'acao' && b.estado === 'ok' && !b.aberto && !b.solto && !b.imagem && LEITURAS.includes(b.nome);
    if (!junta) { atual = null; saida.push(b); continue; }
    if (atual) atual.itens.push(b);
    else saida.push(atual = { tipo: 'grupo', itens: [b] });
  }
  return saida.map((b) => (b.tipo === 'grupo' && b.itens.length === 1 ? b.itens[0] : b));
}

export const contagem = (e) => (e.mais === null ? [['binário', COR.fraco]] : [[`+${e.mais}`, COR.ok], [' ', ''], [`−${e.menos}`, COR.erro]]);
export const marca = (tipo) => ({ A: ['+', COR.ok], D: ['−', COR.erro] }[tipo] ?? ['~', COR.aviso]);

/** O que o pedido mudou, no fim dele. Clicar num arquivo abre o diff. */
function resumo(b, max) {
  const soma = (c) => b.arquivos.reduce((s, e) => s + (e[c] ?? 0), 0);
  const saida = [linha([['● ', COR.acento], [`${plural(b.arquivos.length, 'arquivo mudou', 'arquivos mudaram')} em ${tempo(b.ms)}`, COR.forte], ['  ', ''], ...contagem({ mais: soma('mais'), menos: soma('menos') })], { pre: 2 })];
  for (const e of b.arquivos.slice(0, 8)) {
    const [s, cor] = marca(e.tipo);
    saida.push(linha([[`  ${s} `, cor], [encurtaCaminho(e.path, max - 8 - larguraLinha(contagem(e))), ''], ['  ', ''], ...contagem(e), ['  ▸', COR.borda]], { pre: 4, arquivo: e.path }));
  }
  if (b.arquivos.length > 8) saida.push(linha([[`    … mais ${b.arquivos.length - 8}`, COR.borda]], { arquivo: b.arquivos[8].path }));
  return saida;
}

/** Linhas de um bloco. `quadro` é o passo da animação. */
export function monta(b, max, aberto, quadro) {
  const barra = (cor, texto, estilo) => soTexto(texto).split('\n').flatMap((l) => quebra([[l, estilo]], max - 2))
    .map((l) => linha([['▌ ', cor], ...l], { pre: 2 + (l.pre ?? 0), junta: l.junta }));
  switch (b.tipo) {
    case 'usuario': return barra(COR.acento, b.texto, COR.forte);
    // Imagem que existe é desenhada no lugar do link; `b.imagens` guarda as que a tela já preparou.
    case 'texto': return markdown(semCitacao(b.texto).trim(), max).flatMap((l) => (b.imagens?.[l.imagem] ? figura(b.imagens[l.imagem], max) : [l]));
    case 'aviso': return barra(COR.aviso, b.texto, COR.aviso);
    case 'erro': return barra(COR.erro, b.texto, COR.erro);
    case 'info': return barra(COR.borda, b.texto, COR.fraco);
    case 'raciocinio': return aberto ? markdown(b.texto.trim(), max - 2).map((l) => linha([['  ', ''], ...l.map(([t]) => [t, `3;${COR.fraco}`])], { pre: 2 + (l.pre ?? 0), junta: l.junta })) : [];
    case 'resumo': return resumo(b, max);
    case 'grupo': return grupo(b, max);
    default: return acao(b, max, aberto, quadro);
  }
}
