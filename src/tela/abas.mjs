// Abas: cada assunto com a tela inteira, em vez de tudo espremido num painel. Aqui só se monta o conteúdo; quem desenha é a Tui.
// Uma linha é uma lista de trechos, como em blocos.mjs; `faz` é o que o clique nela executa.
import { agentesPorItem } from '../agente/tarefas.mjs';
import { limpa } from '../ferramentas/ferramentas.mjs';
import { mil, porIdioma, tr } from '../idioma.mjs';
import { GIRO, monta, tempo } from './blocos.mjs';
import { COR, colunas, encurta, fatia, fatiaLinha, largura, markdown, quebra } from './texto.mjs';

export const ABAS = [['conversa', () => tr`Conversa`], ['terminais', () => tr`Terminais`], ['time', () => tr`Time`], ['tarefas', () => tr`Tarefas`], ['edicoes', () => tr`Edições`]];
const AO_VIVO = 12; // linhas do fim de um comando que ainda roda

const linha = (spans, faz) => Object.assign(spans, { faz });
const giro = () => GIRO[Math.floor(Date.now() / 100) % GIRO.length];
const inteiro = (ms) => tempo(Math.floor(ms / 1000) * 1000).replace(/[.,]0/, '');
const vazia = (texto, max) => quebra([[texto, COR.fraco]], max).map((l) => linha(l));

/** Comandos de todas as conversas, inclusive os dos subagentes e os seus: os que rodam primeiro, depois do mais novo para o mais velho. */
export function terminais(t) {
  const todos = [t, ...t.conversas.values()].flatMap((c) => c.blocos.filter((b) => (['shell', 'debug'].includes(b.nome) || b.terminal) && b.rascunho === undefined && b.estado !== 'negado').map((b) => ({ b, de: c.agente?.nome ?? '' })));
  const roda = ({ b }) => b.estado === 'rodando' || b.estado === 'pergunta';
  return todos.reverse().sort((x, y) => roda(y) - roda(x) || y.b.inicio - x.b.inicio);
}

/** O número ao lado do nome da aba: [texto, cor], ou null. */
export function contador(t, aba) {
  if (aba === 'terminais') {
    const todos = terminais(t);
    const rodando = todos.filter(({ b }) => b.estado === 'rodando').length;
    return rodando ? [`●${rodando}`, COR.acento] : todos.length ? [`${todos.length}`, COR.borda] : null;
  }
  if (aba === 'time' && t.equipe?.agentes.length) {
    const agentes = t.equipe.todos ?? t.equipe.agentes;
    const espera = agentes.some((a) => a.estado === 'perguntou');
    return [`${agentes.filter((a) => a.estado === 'pronto').length}/${agentes.length}`, espera ? COR.aviso : agentes.some((a) => a.estado === 'trabalhando') ? COR.acento : COR.borda];
  }
  if (aba === 'tarefas' && t.plano) return [`${t.plano.filter((p) => p.status === 'completed').length}/${t.plano.length}`, t.plano.every((p) => p.status === 'completed') ? COR.ok : COR.acento];
  if (aba === 'edicoes' && t.edicoes.length) return [`${t.edicoes.length}`, COR.borda];
  return null;
}

/** A tela de um terminal aberto, com o cursor, e o atalho para digitar nele. */
function telaViva(t, b, max) {
  const { terminal } = b;
  const { x, y, modos } = terminal.emulador;
  const digita = t.digitando === terminal;
  const linhas = terminal.visiveis();
  while (linhas.length > 1 && !linhas.at(-1).texto && linhas.at(-1).y > y) linhas.pop();
  const corpo = linhas.flatMap((l, i) => {
    const s = limpa(l.texto);
    // Numa linha que continua na de baixo, o cursor pode estar em qualquer das partes dela.
    const coluna = digita && modos.cursor && l.y <= y && (linhas[i + 1]?.y ?? Infinity) > y ? (y - l.y) * terminal.colunas + x : -1;
    if (coluna < 0) return fatia(s, max - 4).map((p) => linha([['    ', ''], [p, COR.fraco]]));
    const antes = colunas(s, 0, coluna);
    const [c = ' ', ...resto] = [...colunas(s, coluna)];
    return fatiaLinha([[antes.padEnd(antes.length + Math.max(0, coluna - largura(antes))), ''], [c, '7'], [resto.join(''), '']], max - 4).map((p) => linha([['    ', ''], ...p]));
  });
  const dica = digita ? [tr`Digitando neste terminal · Ctrl+] ou um clique sai`, COR.acento] : [tr`▸ clique para digitar neste terminal`, COR.acento];
  return [linha([['    ', ''], dica], digita ? undefined : () => t.digita(terminal)), ...corpo];
}

function abaTerminais(t, max) {
  const lista = terminais(t);
  if (!lista.length) return vazia(tr`Nenhum comando ainda. Os que o agente, o time ou você (!comando) rodarem aparecem aqui, com a saída ao vivo.`, max);
  return lista.flatMap(({ b, de }) => {
    const vivo = b.estado === 'rodando';
    const aberto = b.naAba ?? vivo;
    const dono = de ? `  ${encurta(de, 24)}` : '';
    const [cab] = monta(b, max - largura(dono), false, Math.floor(Date.now() / 100) % GIRO.length);
    const troca = () => t.muda(b, { naAba: !aberto });
    const saida = aberto ? b.saida.split('\n').flatMap((l) => fatia(l.replaceAll('\t', '    '), max - 4)) : [];
    const mostra = vivo && b.naAba === undefined ? saida.slice(-AO_VIVO) : saida;
    if (vivo && b.terminal && aberto) return [linha([...cab.map(([s, e]) => [s.replace(/^ {2}▸$/, '  ▾'), e]), [dono, COR.acento]], troca), ...telaViva(t, b, max), linha([])];
    return [linha([...cab.map(([s, e]) => [aberto ? s.replace(/^ {2}▸$/, '  ▾') : s, e]), [dono, COR.acento]], troca),
      ...(aberto && vivo && !b.saida ? [linha([['    ', ''], [tr`sem saída até agora`, COR.borda]])] : []),
      ...(aberto && b.saida ? mostra.map((l) => linha([['    ', ''], [l, COR.fraco]])) : []),
      ...(aberto ? [linha([])] : [])];
  });
}

const ESTADO = porIdioma(() => ({ trabalhando: [tr`trabalhando`, COR.acento], pronto: [tr`pronto`, COR.ok], falhou: [tr`falhou`, COR.erro], perguntou: [tr`perguntou ao líder`, COR.aviso], parado: [tr`parado`, COR.fraco], 'na fila': [tr`na fila`, COR.fraco] }));
export const nomeDoEstado = (estado) => ESTADO()[estado]?.[0] ?? estado;
const SINAL = { pronto: '✓', falhou: '✗', perguntou: '?', parado: '■' };

function abaTime(t, max) {
  const agentes = t.equipe?.todos ?? t.equipe?.agentes ?? [];
  if (!agentes.length) return vazia(tr`Nenhum subagente nesta conversa. /team e o trabalho divide entre eles; no fim de um plano, há a opção de implementar com um time.`, max);
  return [linha([[tr`Clique num agente para ver a conversa dele e escrever para ele`, COR.borda]]), linha([]), ...agentes.flatMap((a) => {
    const [estado, cor] = ESTADO()[a.estado] ?? [a.estado, COR.fraco];
    const abre = () => { const c = t.conversas.get(a.nome); if (c) t.abreAgente(c); };
    const ms = a.ms + (a.estado === 'trabalhando' ? Date.now() - a.inicio : 0);
    const dados = [estado, a.quem, ms > 0 && inteiro(ms), a.gasto && `${mil(a.gasto)} tokens`, a.papel === 'explore' && !a.completo ? tr`só lê` : a.arquivos?.length && `${a.arquivos.length} ${a.arquivos.length === 1 ? tr`arquivo ou pasta` : tr`arquivos ou pastas`}`, a.plano?.length && `${a.plano.length} ${a.plano.length === 1 ? tr`passo` : tr`passos`}`, a.copia && tr`com cópia da conversa`].filter(Boolean).join(' · ');
    const uma = (texto, estilo) => linha([['  ', ''], [encurta(limpa(texto).replace(/\s+/g, ' ').trim(), max - 2), estilo]], abre);
    const agora = a.estado === 'trabalhando' && a.fazendo ? [uma(a.fazendo, '')] : a.estado === 'falhou' ? [uma(a.erro ?? '', COR.erro)] : a.resultado ? [uma(a.resultado, '')] : [];
    return [linha([[`${SINAL[a.estado] ?? (a.estado === 'trabalhando' ? giro() : '·')} `, cor], [encurta(limpa(a.chefe ? `${a.chefe} › ${a.nome}` : a.nome), 40), COR.forte], [`  ${dados}`, cor]], abre), uma(a.tarefa, COR.fraco), ...agora, linha([])];
  })];
}

const NOMES = 3; // por estado, em cada tarefa; o resto vira +N, e a aba Time tem todos

/** O trecho de um item: quantos trabalham agora e quem são; os outros estados, apagados. */
function doItem(agentes) {
  const grupos = [['trabalhando', COR.acento], ['perguntou', COR.aviso], ['na fila', COR.fraco], ['pronto', COR.borda], ['falhou', COR.erro], ['parado', COR.borda]].flatMap(([estado, cor]) => {
    const nomes = agentes.filter((a) => a.estado === estado).map((a) => encurta(limpa(a.nome), 24));
    if (!nomes.length) return [];
    const mais = nomes.length > NOMES ? ` +${nomes.length - NOMES}` : '';
    return [[[`${estado === 'trabalhando' ? `${nomes.length} ` : ''}${nomeDoEstado(estado)}: ${nomes.slice(0, NOMES).join(', ')}${mais}`, cor]]];
  });
  return grupos.flatMap((g, i) => (i ? [[' · ', COR.borda], ...g] : g));
}

function abaTarefas(t, max) {
  const aprovado = t.sessao.registro?.aprovado;
  const agenda = t.agendaNaTela?.secoes().flatMap((s) => [linha([]), linha([[s.titulo, COR.forte], [tr`  ${s.comando} muda`, COR.borda]], () => t.comando(s.comando)), linha([]), ...s.itens.flatMap(([sinal, texto, detalhe]) =>
    quebra([[texto, ''], [detalhe ? `  ${detalhe}` : '', COR.fraco]], max - 2).map((l, i) => linha([[i ? '  ' : `${sinal} `, COR.fraco], ...l], () => t.comando(s.comando))))]) ?? [];
  if (!t.plano && !aprovado) return agenda.length ? agenda.slice(1) : vazia(tr`Nenhuma tarefa. /todo e o que falta fazer, uma por linha: o agente vê, faz e marca. Em trabalho longo ele também põe as dele.`, max);
  const { por, fora } = agentesPorItem(t.plano ?? [], t.equipe?.todos ?? t.equipe?.agentes, limpa);
  const noTime = () => t.abreAba('time');
  const solta = fora.filter((a) => a.estado === 'trabalhando').length;
  const itens = (t.plano ?? []).flatMap((p, n) => {
    const [s, cor, estilo] = { completed: ['✓', COR.ok, COR.fraco], in_progress: ['▸', COR.acento, COR.forte] }[p.status] ?? ['·', COR.fraco, ''];
    return [...quebra([[p.step, estilo]], max - 2).map((l, i) => linha([[i ? '  ' : `${s} `, cor], ...l], () => t.mudaTarefas([p.status === 'completed' ? 'poe' : 'feito', p.step]))),
      ...(por[n].length ? quebra(doItem(por[n]), max - 4).map((l) => linha([['    ', ''], ...l], noTime)) : [])];
  });
  if (itens.length && solta) itens.push(linha([]), linha([[encurta(tr`Trabalhando fora da lista: ${solta}`, max), COR.fraco]], noTime));
  return [...(itens.length ? [linha([[tr`Clique risca ou reabre · /todo corrigir o login acrescenta · /todo tira e manda fazer`, COR.borda]]), linha([]), ...itens] : []), ...agenda,
    ...(aprovado ? [linha([]), linha([[tr`Plano aprovado`, COR.forte]]), linha([]), ...markdown(limpa(aprovado), max).map((l) => linha(l))] : [])];
}

export const conteudo = (t, aba, max) => ({ terminais: abaTerminais, time: abaTime, tarefas: abaTarefas })[aba](t, max);
