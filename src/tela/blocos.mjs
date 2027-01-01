// Como cada bloco da conversa vira linhas. Regra geral: uma linha de resumo, conteúdo só ao clicar.
import { frase } from '../agente/comentarios.mjs';
import { ondeParou } from '../depura/depurador.mjs';
import { FERRAMENTAS, limpa, semCitacao } from '../ferramentas/ferramentas.mjs';
import { leRodape } from '../ferramentas/programa.mjs';
import { decimal, porIdioma, tr } from '../idioma.mjs';
import { linguaDe, realca, realcaDiff } from './cores.mjs';
import { COR, encurta, encurtaCaminho, fatia, fatiaLinha, larguraLinha, markdown, quebra } from './texto.mjs';

export const GIRO = '⠋⠙⠹⠸⠼⠴⠦⠧⠇⠏';
const EDITAR = () => [tr`Editando`, tr`Editou`];
const VERBO = porIdioma(() => ({
  read_file: [tr`Lendo`, tr`Leu`], list_dir: [tr`Listando`, tr`Listou`], find_files: [tr`Procurando`, tr`Procurou`], search: [tr`Buscando`, tr`Buscou`],
  apply_patch: EDITAR(), edit_file: EDITAR(), write_file: [tr`Escrevendo`, tr`Reescreveu`],
  move_file: [tr`Movendo`, tr`Moveu`], copy_file: [tr`Copiando`, tr`Copiou`], delete_file: [tr`Apagando`, tr`Apagou`],
  generate_image: [tr`Gerando`, tr`Gerou`], render_image: [tr`Renderizando`, tr`Renderizou`], web_fetch: [tr`Lendo`, tr`Leu`], check_page: [tr`Abrindo`, tr`Abriu`],
  code: [tr`Consultando`, tr`Consultou`], debug: [tr`Depurando`, tr`Depurou`], rename_symbol: [tr`Renomeando`, tr`Renomeou`],
  ask_advisor: [tr`Consultando`, tr`Consultou`], report_findings: [tr`Entregando`, tr`Entregou`],
  use_skill: [tr`Abrindo`, tr`Usou`], remember: [tr`Guardando na memória`, tr`Guardou na memória`], recall: [tr`Consultando`, tr`Consultou`], forget: [tr`Esquecendo`, tr`Esqueceu`],
  list_models: [tr`Vendo os modelos`, tr`Viu os modelos`], spawn_agents: [tr`Delegando a`, tr`Delegou a`], wait_agents: [tr`Esperando`, tr`Esperou`], message_agent: [tr`Escrevendo`, tr`Mandou mensagem`], stop_agent: [tr`Parando`, tr`Parou`],
  ask_lead: [tr`Perguntando`, tr`Perguntou`], ask_user: [tr`Perguntando`, tr`Perguntou`], list_mcp_resources: [tr`Listando`, tr`Listou`], read_mcp_resource: [tr`Lendo`, tr`Leu`],
}));
const LEITURAS = ['read_file', 'list_dir', 'find_files', 'search'];
const linha = (spans, marcas) => Object.assign(spans, marcas);
const plural = (n, um, varios) => `${n} ${n === 1 ? um : varios}`;
const soTexto = (t) => t.replaceAll('\t', '    ');
export const tempo = (ms) => (ms < 10_000 ? `${decimal(ms / 1000)}s` : ms < 60_000 ? `${Math.floor(ms / 1000)}s` : `${Math.floor(ms / 60_000)}m${String(Math.floor(ms / 1000) % 60).padStart(2, '0')}s`);
const tamanho = (n) => (n < 1000 ? `${n} bytes` : n < 1e6 ? `${decimal(n / 1000)} KB` : `${decimal(n / 1e6)} MB`);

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
  const falhou = conta('failed', tr`falhou`, tr`falharam`);
  return { saida: r.saida.trimEnd(), n, falhou, frase: [n ? tr`Chamadas: ${feitas}` : tr`Nenhuma chamada`, conta('not run', tr`não foi feita`, tr`não foram feitas`), conta('denied', tr`negada`, tr`negadas`), falhou].filter(Boolean).join(' · ') };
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
    if (arquivo) { if (varios || arquivo[1] !== 'Update') saida.push(`▸ ${{ Add: tr`cria`, Update: tr`altera`, Delete: tr`apaga` }[arquivo[1]]} ${arquivo[2]}`); }
    else if (destino) saida.push(tr`▸ move para ${destino[1]}`);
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
  if (b.nome === 'run_program') return b.rascunho !== undefined ? tr`Escrevendo um programa` : { rodando: tr`Rodando um programa`, ok: tr`Rodou um programa`, erro: tr`Programa com erro` }[b.estado] ?? tr`Programa`;
  const v = VERBO()[b.nome];
  if (b.rascunho !== undefined) {
    const p = parcial(b.nome, b.rascunho);
    if (b.nome === 'shell') return p.alvo ? `$ ${p.alvo.split('\n')[0]}` : tr`Preparando um comando`;
    return v ? `${v[0]} ${p.alvo || '…'}` : tr`Preparando ${b.nome}`;
  }
  if (!v || !['rodando', 'ok'].includes(b.estado)) return b.texto; // perguntando, negado ou com erro: "Editar x"
  if (b.estado === 'ok' && b.saida.endsWith(' created.')) return tr`Criou ${alvo(b)}`;
  return `${v[b.estado === 'ok' ? 1 : 0]} ${alvo(b)}`;
}

function resumoDaAcao(b, corpo, le, max) {
  if (b.rascunho !== undefined) {
    const { conteudo } = parcial(b.nome, b.rascunho);
    return conteudo ? [[plural(conteudo.split('\n').length, tr`linha`, tr`linhas`), COR.acento]] : [];
  }
  if (b.edita && (!b.imagem || b.nome === 'write_file') && corpo.length) {
    const n = (s) => corpo.filter((l) => l[0] === s).length;
    return [[`+${n('+')}`, COR.ok], [' ', ''], [`−${n('-')}`, COR.erro]];
  }
  if ((['shell', 'debug'].includes(b.nome) || b.terminal) && b.estado === 'rodando') return [[[b.solto && tr`em segundo plano`, tempo(Math.floor((Date.now() - b.inicio) / 1000) * 1000).replace(/[.,]0/, ''), b.saida && plural(b.saida.split('\n').length, tr`linha`, tr`linhas`)].filter(Boolean).join(' · '), COR.fraco]];
  if (b.estado === 'rodando' || b.estado === 'pergunta') return b.andamento ? [[encurta(b.andamento, Math.min(40, max - 15)), COR.fraco]] : []; // 15: o começo do título e a seta
  if (b.nome === 'ask_user' && b.estado === 'ok') return [[encurta(b.saida.split('\n').filter((l) => l.startsWith('-> ')).map((l) => l.slice(3).replace('You decide.', tr`o agente decide`)).join(' · '), 60), COR.ok]];
  const parou = b.estado === 'ok' && ['debug', 'debug_control'].includes(b.nome) && ondeParou(b.saida);
  if (parou) return [[tr`parou em ${parou}`, COR.aviso]];
  const linhas = b.chamadas ? plural(b.chamadas.n, tr`chamada`, tr`chamadas`) : b.imagem ? tr`imagem` : b.saida ? plural(b.saida.split('\n').length, tr`linha`, tr`linhas`) : '';
  const partes = [!le && b.ms !== undefined && tempo(b.ms), linhas].filter(Boolean).join(' · ');
  const ruim = b.codigo ? tr`código ${b.codigo}` : b.chamadas?.falhou;
  return [...(ruim ? [[ruim, COR.erro], [' · ', COR.borda]] : []), [partes, COR.borda]];
}

/** A imagem aberta: o atalho para o app do sistema e as linhas dela, que a tela preenche com os blocos ou cobre com o Sixel. */
function figura(b, max) {
  const f = b.figura;
  if (!f || f.erro) return [linha([['    ', ''], [f ? encurta(f.erro, max - 4) : tr`Carregando a imagem…`, COR.fraco]], { pre: 4 })];
  const dados = [f.largura && `${f.largura}×${f.altura}`, tamanho(f.bytes)].filter(Boolean).join(' · ');
  return [linha([['    ', ''], [`${dados}  `, COR.fraco], [tr`↗ abrir no app`, COR.acento], [f.linhas ? '' : tr`  (sem prévia deste formato neste sistema)`, COR.borda]], { pre: 4, app: b.imagem }),
    ...Array.from({ length: f.linhas }, (_, k) => linha([], { figura: f, k }))];
}

function acao(b, max, aberto, quadro) {
  const [icone, cor] = {
    rodando: [GIRO[quadro], COR.acento], ok: ['✓', COR.ok], erro: ['✗', COR.erro], negado: ['⊘', COR.fraco], pergunta: ['?', COR.aviso], parado: ['■', COR.fraco],
  }[b.codigo ? 'erro' : b.estado];
  const le = Boolean(FERRAMENTAS[b.nome]?.le);
  const patch = ['apply_patch', 'rename_symbol'].includes(b.nome);
  const vivo = b.rascunho !== undefined;
  const corpo = vivo ? [] : patch ? corpoDoPatch(b.corpo) : b.corpo;
  // Quem vai aprovar precisa ver tudo, sem corte e sem clicar.
  const inteiro = aberto || b.estado === 'pergunta';
  const temMais = vivo || corpo.length || b.saida || b.imagem;
  const resumo = [['  ', ''], ...(b.decisao?.aprova ? [[tr`${b.decisao.nome} aprovou `, COR.fraco]] : []), ...resumoDaAcao(b, corpo, le, max),...(temMais && b.estado !== 'pergunta' ? [[aberto ? '  ▾' : '  ▸', COR.borda]] : [])];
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
    if (de) solta(tr`… ${de} linhas antes`, COR.borda);
    // Lê um pouco antes do que mostra, para acertar comentário e texto abertos sem reler o arquivo inteiro a cada pedaço.
    const antes = Math.max(0, de - 100);
    colorido(ls.slice(antes), linguaDe(arq)).slice(de - antes).forEach((l, i) => numerada(l, de + i + 1, String(ls.length).length, ' │ '));
    return linhas;
  }
  if (b.nome === 'write_file') {
    const ls = corpo.map((l) => l.slice(2));
    const novo = b.saida.endsWith(' created.');
    if (b.imagem && b.estado === 'ok') linhas.push(...figura(b, max)); // SVG: o desenho primeiro, o código embaixo
    solta(`${b.estado === 'ok' ? (novo ? tr`Arquivo novo` : tr`Conteúdo trocado por inteiro`) : tr`Conteúdo`} · ${plural(ls.length, tr`linha`, tr`linhas`)} · ${tamanho(Buffer.byteLength(ls.join('\n')))}`, COR.fraco);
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
  const lido = b.nome === 'read_file' && b.estado === 'ok' && b.saida && realca(soTexto(b.saida), linguaDe(alvo(b).replace(/ \(\p{L}+ \d+\)$/u, '')));
  if (lido) for (const l of lido) solta(l);
  else if (b.saida && (!b.edita || b.estado === 'erro')) for (const l of b.saida.split('\n')) solta(l, b.estado === 'erro' ? COR.erro : COR.fraco);
  if (linhas.length > 12 && b.estado !== 'pergunta') linhas.push(linha([[tr`    ▴ recolher`, COR.acento]], { titulo: true }));
  return linhas;
}

/** Várias leituras seguidas numa linha só, sempre dizendo quais arquivos. */
function grupo(g, max) {
  const conta = (nome) => g.itens.filter((b) => b.nome === nome).length;
  const partes = [
    [conta('read_file'), tr`leu 1 arquivo`, (n) => tr`leu ${n} arquivos`], [conta('search'), tr`fez 1 busca`, (n) => tr`fez ${n} buscas`],
    [conta('find_files') + conta('list_dir'), tr`listou 1 pasta`, (n) => tr`listou ${n} pastas`],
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

export const contagem = (e) => (e.mais === null ? [[tr`binário`, COR.fraco]] : [[`+${e.mais}`, COR.ok], [' ', ''], [`−${e.menos}`, COR.erro]]);
export const marca = (tipo) => ({ A: ['+', COR.ok], D: ['−', COR.erro] }[tipo] ?? ['~', COR.aviso]);

/** O que o pedido mudou, no fim dele. Clicar num arquivo abre o diff. */
function resumo(b, max) {
  const soma = (c) => b.arquivos.reduce((s, e) => s + (e[c] ?? 0), 0);
  const cabeca = [['● ', COR.acento], [tr`${plural(b.arquivos.length, tr`arquivo mudou`, tr`arquivos mudaram`)} em ${tempo(b.ms)}`, COR.forte], ['  ', ''], ...contagem({ mais: soma('mais'), menos: soma('menos') })];
  const custo = [['  ', ''], [b.gasto ?? '', COR.fraco]];
  const saida = [linha([...cabeca, ...(b.gasto && larguraLinha([...cabeca, ...custo]) <= max ? custo : [])], { pre: 2 })];
  for (const e of b.arquivos.slice(0, 8)) {
    const [s, cor] = marca(e.tipo);
    saida.push(linha([[`  ${s} `, cor], [encurtaCaminho(e.path, max - 8 - larguraLinha(contagem(e))), ''], ['  ', ''], ...contagem(e), ['  ▸', COR.borda]], { pre: 4, arquivo: e.path }));
  }
  if (b.arquivos.length > 8) saida.push(linha([[tr`    … mais ${b.arquivos.length - 8}`, COR.borda]], { arquivo: b.arquivos[8].path }));
  for (const { tom, texto } of b.prova ?? []) saida.push(...quebra([[texto, tom === 'ok' ? COR.fraco : COR[tom]]], max - 4).map((l, i) => linha([[i ? '    ' : `  ${{ ok: '✓', erro: '✗' }[tom] ?? '!'} `, COR[tom]], ...l], { pre: 4, junta: l.junta })));
  if (b.comentarios) saida.push(...quebra([[`${frase(b.comentarios)}${tr` · /trim tira os desnecessários`}`, COR.fraco]], max - 4).map((l, i) => linha([[i ? '    ' : '  · ', COR.fraco], ...l], { pre: 4, junta: l.junta })));
  return saida;
}

// ---------- a hora ----------

export const CABE_HORA = 50; // colunas: mais estreito que isso, a hora tiraria lugar do texto

/** A hora à direita: na primeira linha de um pedido, na última de uma resposta. `ate` diz onde o texto acaba: ela não entra no que você copia. */
export function comHora(monta, b, max, hora) {
  const w = larguraLinha([[hora, '']]);
  const poe = (l) => {
    const n = larguraLinha(l);
    return Object.assign([...l, [' '.repeat(max - n - w), ''], [hora, COR.borda]], { ...marcasDe(l), ate: n });
  };
  const sobra = (l) => !l.figura && !l.fundo && larguraLinha(l) + 2 + w <= max;
  let linhas = monta(b, max);
  if (b.tipo === 'usuario') {
    if (!sobra(linhas[0])) linhas = monta(b, max - w - 2); // o pedido inteiro quebra antes, e a hora cabe
    return sobra(linhas[0]) ? [poe(linhas[0]), ...linhas.slice(1)] : linhas;
  }
  if (!linhas.length) return linhas;
  return sobra(linhas.at(-1)) ? [...linhas.slice(0, -1), poe(linhas.at(-1))] : [...linhas, poe([])];
}
const marcasDe = (l) => Object.fromEntries(Object.entries(l).filter(([k]) => !/^\d+$/.test(k)));

/** A data, onde o dia muda. */
export const separador = (dia, max) => linha([[`── ${dia} `, COR.borda], ['─'.repeat(Math.max(0, Math.min(max, 60) - 4 - larguraLinha([[dia, '']]))), COR.borda]], { ate: 0 });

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
    case 'desenho': return b.desenha(max); // /map e /api
    default: return acao(b, max, aberto, quadro);
  }
}
