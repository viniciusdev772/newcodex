// /schedule --os: a tarefa que o agendador do sistema (Windows, macOS, cron) roda com o NewCodex fechado.
// O que se registra é só `node cli.mjs exec --task <id>`: o pedido, a pasta e as permissões ficam num arquivo da pessoa.
// Assim nada do que ela escreveu passa pelas aspas de um shell nem aparece na lista de processos.
import { execFile } from 'node:child_process';
import { randomUUID } from 'node:crypto';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { stripVTControlCharacters } from 'node:util';
import { limpa } from '../ferramentas/ferramentas.mjs';
import { confereSalvas } from '../ferramentas/pastas.mjs';
import { tr } from '../idioma.mjs';
import { PASTA, gravaJson } from '../provedores/auth.mjs';
import { VEZES, dono, vivo } from './agenda.mjs';
import { mostraDuracao, mostraHora, mostraRegra, proximaHora } from './horario.mjs';

const TAREFAS = path.join(PASTA, 'tarefas');
const CLI = path.join(path.dirname(path.dirname(import.meta.dirname)), 'cli.mjs');
export const MINIMO_FORA = 15 * 60_000; // sem ninguém olhando, e abrindo uma conversa do zero a cada vez
const SO_ID = /^[0-9a-f]{8}$/;
const arquivoDe = (id) => path.join(TAREFAS, `${id}.json`);
const dois = (n) => String(n).padStart(2, '0');

// ---------- as tarefas ----------

export const grava = (t) => gravaJson(arquivoDe(t.id), t);
export function le(id) {
  if (!SO_ID.test(id)) return null; // vira nome de arquivo
  try { return JSON.parse(fs.readFileSync(arquivoDe(id), 'utf8')); } catch { return null; }
}
export function lista() {
  try { return fs.readdirSync(TAREFAS).filter((f) => f.endsWith('.json')).map((f) => le(f.slice(0, -5))).filter(Boolean).sort((a, b) => a.criada - b.criada); } catch { return []; }
}

/** Ainda não registra nem grava nada. */
export function nova({ tipo, ms, hora, quando }, { texto, objetivo }, { auto, orcamento, pastas = [], cwd = process.cwd(), plataforma = process.platform }) {
  const repete = tipo === 'cada' || tipo === 'dia';
  if (tipo === 'cada' && ms < MINIMO_FORA) throw new Error(tr`Com o programa fechado, o intervalo mínimo é de ${mostraDuracao(MINIMO_FORA)}.`);
  if (tipo === 'em') quando = Math.ceil(quando / 60_000) * 60_000; // os agendadores só contam minutos inteiros
  const id = randomUUID().slice(0, 8);
  const t = { id, texto, ...(objetivo && { objetivo }), pasta: cwd, ...(pastas.length && { pastas: pastas.map(({ pasta, real }) => ({ pasta, real })) }), auto, orcamento: orcamento ?? null, tipo, ...(ms && { ms }), ...(hora && { hora }), quando, feitas: 0, limite: repete ? VEZES : 1,
    // O cron e o launchd dão um PATH mínimo, em que o agente não acharia git nem npm.
    ...(plataforma !== 'win32' && { path: process.env.PATH }), saidas: path.join(TAREFAS, id), criada: Date.now() };
  registro(t, { plataforma }); // o que o agendador daqui não sabe repetir já para aqui
  return t;
}

// ---------- o texto de cada agendador ----------

const xml = (s) => String(s).replaceAll('&', '&amp;').replaceAll('<', '&lt;').replaceAll('>', '&gt;').replaceAll('"', '&quot;');
const noSh = (s) => `'${s.replaceAll("'", "'\\''")}'`;
const isoLocal = (ms) => { const d = new Date(ms); return `${d.getFullYear()}-${dois(d.getMonth() + 1)}-${dois(d.getDate())}T${dois(d.getHours())}:${dois(d.getMinutes())}:00`; };

function doWindows(t, { node, cli }) {
  const nome = `NewCodex\\${t.id}`;
  const inicio = `<StartBoundary>${isoLocal(t.quando)}</StartBoundary>`;
  const gatilho = t.tipo === 'dia' ? `<CalendarTrigger>${inicio}<ScheduleByDay><DaysInterval>1</DaysInterval></ScheduleByDay></CalendarTrigger>`
    : t.tipo === 'cada' ? `<TimeTrigger>${inicio}<Repetition><Interval>PT${t.ms / 60_000}M</Interval><StopAtDurationEnd>false</StopAtDurationEnd></Repetition></TimeTrigger>`
      : `<TimeTrigger>${inicio}</TimeTrigger>`;
  // Em XML, e não com /tr e /st: lá a data depende do idioma do Windows, e o comando tem 261 letras e aspas dentro de aspas.
  const texto = `<?xml version="1.0" encoding="UTF-16"?>
<Task version="1.2" xmlns="http://schemas.microsoft.com/windows/2004/02/mit/task">
  <RegistrationInfo><Description>${xml(`NewCodex /schedule --os: ${arquivoDe(t.id)}`)}</Description></RegistrationInfo>
  <Triggers>${gatilho}</Triggers>
  <Principals><Principal id="Author"><LogonType>InteractiveToken</LogonType><RunLevel>LeastPrivilege</RunLevel></Principal></Principals>
  <Settings>
    <MultipleInstancesPolicy>IgnoreNew</MultipleInstancesPolicy>
    <DisallowStartIfOnBatteries>false</DisallowStartIfOnBatteries>
    <StopIfGoingOnBatteries>false</StopIfGoingOnBatteries>
    <StartWhenAvailable>true</StartWhenAvailable>
    <ExecutionTimeLimit>PT12H</ExecutionTimeLimit>
  </Settings>
  <Actions Context="Author"><Exec><Command>${xml(node)}</Command><Arguments>${xml(`"${cli}" exec --task ${t.id}`)}</Arguments></Exec></Actions>
</Task>
`;
  const arquivo = path.join(TAREFAS, `${t.id}.xml`);
  return {
    onde: tr`Agendador de Tarefas do Windows, como ${nome}`, texto,
    async poe(roda) {
      fs.mkdirSync(TAREFAS, { recursive: true, mode: 0o700 });
      fs.writeFileSync(arquivo, Buffer.from(`\ufeff${texto}`, 'utf16le'));
      try { await roda('schtasks', ['/create', '/tn', nome, '/xml', arquivo, '/f']); } finally { fs.rmSync(arquivo, { force: true }); }
    },
    async tira(roda) {
      try { await roda('schtasks', ['/query', '/tn', nome]); } catch { return; } // já não está lá
      await roda('schtasks', ['/delete', '/tn', nome, '/f']);
    },
  };
}

function doMac(t, { node, cli }) {
  const nome = `com.newcodex.${t.id}`;
  const d = new Date(t.quando);
  const num = (o) => Object.entries(o).map(([k, v]) => `<key>${k}</key><integer>${v}</integer>`).join('');
  const quando = t.tipo === 'cada' ? `<key>StartInterval</key><integer>${t.ms / 1000}</integer>`
    : `<key>StartCalendarInterval</key><dict>${num({ ...(t.tipo !== 'dia' && { Month: d.getMonth() + 1, Day: d.getDate() }), Hour: d.getHours(), Minute: d.getMinutes() })}</dict>`;
  const texto = `<?xml version="1.0" encoding="UTF-8"?>
<!DOCTYPE plist PUBLIC "-//Apple//DTD PLIST 1.0//EN" "http://www.apple.com/DTDs/PropertyList-1.0.dtd">
<plist version="1.0"><dict>
  <key>Label</key><string>${nome}</string>
  <key>ProgramArguments</key><array>${[node, cli, 'exec', '--task', t.id].map((a) => `<string>${xml(a)}</string>`).join('')}</array>
  ${quando}
</dict></plist>
`;
  const arquivo = path.join(os.homedir(), 'Library', 'LaunchAgents', `${nome}.plist`);
  const dominio = `gui/${process.getuid?.() ?? 0}`;
  return {
    onde: tr`launchd do macOS, em ${arquivo}`, texto,
    async poe(roda) {
      fs.mkdirSync(path.dirname(arquivo), { recursive: true });
      fs.writeFileSync(arquivo, texto, { mode: 0o644 });
      try { await roda('launchctl', ['bootstrap', dominio, arquivo]); } catch (e) { fs.rmSync(arquivo, { force: true }); throw e; }
    },
    // De dentro da própria tarefa, só sai o arquivo: descarregar mataria quem está rodando, e sem a ficha ela não faz mais nada.
    async tira(roda, deDentro) {
      fs.rmSync(arquivo, { force: true });
      if (!deDentro) await roda('launchctl', ['bootout', `${dominio}/${nome}`]).catch(() => {}); // já pode ter saído
    },
  };
}

const noCron = (id) => `# newcodex:${id}`;
/** Os cinco campos do cron. Só repete em partes exatas da hora ou do dia. */
function campos(t) {
  const d = new Date(t.quando);
  const [m, h] = [d.getMinutes(), d.getHours()];
  const cada = (i, n, total) => (n === total ? `${i % n}` : `${i % n}-${total - 1}/${n}`);
  if (t.tipo === 'dia') return `${m} ${h} * * *`;
  if (t.tipo !== 'cada') return `${m} ${h} ${d.getDate()} ${d.getMonth() + 1} *`; // voltaria daqui a um ano; ela se apaga depois de rodar
  const min = t.ms / 60_000;
  if (min < 60 && 60 % min === 0) return `${cada(m, min, 60)} * * * *`;
  if (min === 60) return `${m} * * * *`;
  if (min % 60 === 0 && 1440 % min === 0) return `${m} ${cada(h, min / 60, 24)} * * *`;
  throw new Error(tr`O cron não repete a cada ${mostraDuracao(t.ms)}. Use uma parte exata da hora ou do dia: 15m, 20m, 30m, 1h, 2h, 3h, 4h, 6h, 8h, 12h ou 1d.`);
}

function doCron(t, { node, cli }) {
  const semPorcento = (s) => s.replaceAll('%', '\\%'); // no crontab, % é quebra de linha
  const texto = `${campos(t)} ${semPorcento(`${noSh(node)} ${noSh(cli)} exec --task ${t.id}`)} >/dev/null 2>&1 ${noCron(t.id)}\n`;
  const le = async (roda) => {
    try { return await roda('crontab', ['-l']); } catch (e) {
      if (String(e.stderr ?? '').includes('no crontab')) return '';
      throw e; // sem saber o que há lá, gravar por cima apagaria as tarefas da pessoa
    }
  };
  const sem = (tudo) => tudo.split('\n').filter((l) => !l.endsWith(noCron(t.id))).join('\n');
  return {
    onde: tr`seu crontab (a linha entra no fim; as outras ficam como estão)`, texto,
    async poe(roda) {
      const antes = sem(await le(roda));
      await roda('crontab', ['-'], `${antes}${antes && !antes.endsWith('\n') ? '\n' : ''}${texto}`);
    },
    async tira(roda) {
      const antes = await le(roda);
      if (sem(antes) !== antes) await roda('crontab', ['-'], sem(antes));
    },
  };
}

/** Como esta tarefa entra no agendador daqui: { onde, texto, poe(roda), tira(roda, deDentro) }. `texto` é tudo o que se registra. */
export function registro(t, { plataforma = process.platform, node = process.execPath, cli = CLI } = {}) {
  return (plataforma === 'win32' ? doWindows : plataforma === 'darwin' ? doMac : doCron)(t, { node, cli });
}

function comando(programa, args, entrada) {
  return new Promise((ok, erro) => {
    const p = execFile(programa, args, { windowsHide: true, timeout: 30_000, env: { ...process.env, LC_ALL: 'C' } }, (e, saida, stderr) => {
      if (!e) return ok(saida);
      return erro(Object.assign(new Error(e.code === 'ENOENT' ? tr`Não achei o programa ${programa} neste computador.` : `${programa}: ${limpa(stderr || e.message).trim()}`), { stderr }));
    });
    p.stdin?.on('error', () => {});
    p.stdin?.end(entrada ?? '');
  });
}

/** O que a pessoa lê antes de dizer sim: a tarefa e, letra por letra, o que vai para o agendador. */
export function descreve(t, mostraLimite, reg = registro(t)) {
  return [tr`**Tarefa do sistema** · ${mostraRegra(t)}`, `> ${limpa(t.texto).replaceAll('\n', '\n> ')}`, '',
    tr`- Pasta: \`${t.pasta}\``,
    ...(t.pastas?.length ? [tr`- Pastas acrescentadas, que contam como projeto: ${t.pastas.map((p) => `\`${p.pasta}\``).join(', ')}`] : []),
    t.auto ? tr`- Permissões: automático (--auto). Edita arquivos e roda comandos sem perguntar; ação destrutiva ou fora do projeto é negada`
      : tr`- Permissões: só lê e responde. Tudo o que pediria a sua aprovação é negado`,
    tr`- Limite de gasto: ${mostraLimite ?? tr`nenhum (/budget define um antes de agendar)`}`,
    tr`- Modelo: o da sua configuração na hora em que rodar`,
    t.limite > 1 ? tr`- Para sozinha depois de ${t.limite} vezes; /schedule --os renova` : tr`- Roda uma vez e sai do agendador`,
    tr`- Saída: um arquivo por vez em \`${t.saidas}\``,
    tr`- O pedido fica em \`${arquivoDe(t.id)}\`; no agendador vai só o número dele`, '',
    tr`**Onde:** ${reg.onde}. Exatamente isto:`, '```', reg.texto.trimEnd(), '```'].join('\n');
}

export async function registra(t, { roda = comando, ...alvo } = {}) {
  // Entre digitar a hora e dizer sim ela pode ter passado: o cron e o launchd só a veriam de novo daqui a um ano, e o Windows nunca.
  if (t.limite === 1 && new Date(t.quando).setSeconds(0, 0) <= Date.now()) throw new Error(tr`Esta hora já passou: ${mostraHora(t.quando)}`);
  grava(t);
  try { await registro(t, alvo).poe(roda); } catch (e) { fs.rmSync(arquivoDe(t.id), { force: true }); throw e; }
}

/** Tira do agendador e apaga a ficha. As saídas ficam. */
export async function desregistra(t, { roda = comando, deDentro = false, ...alvo } = {}) {
  await registro(t, alvo).tira(roda, deDentro);
  fs.rmSync(arquivoDe(t.id), { force: true });
}

/** Mais uma rodada de vezes. A que já tinha acabado saiu do agendador, e volta para lá. */
export async function renova(t, { roda = comando, ...alvo } = {}) {
  Object.assign(t, { limite: t.feitas + VEZES });
  grava(t);
  if (!t.acabou) return;
  delete t.acabou;
  t.quando = t.tipo === 'dia' ? proximaHora(t.hora, Date.now()) : Date.now() + t.ms;
  const reg = registro(t, alvo);
  await reg.tira(roda); // no macOS a tarefa que se apagou sozinha continua carregada
  await reg.poe(roda);
  grava(t);
}

// ---------- quando o sistema chama ----------

/**
 * `newcodex exec --task <id>`. `faz(tarefa)` roda o pedido, com as pastas acrescentadas que ainda valem; o que ele escreve no terminal vai também para o arquivo de saída.
 * Conta a vez antes de rodar: uma tarefa que derruba o programa também chega ao fim das vezes dela.
 */
export async function executa(id, faz, { roda = comando, saidas = [process.stderr, process.stdout], ...alvo } = {}) {
  let t = le(id);
  if (!t) throw new Error(tr`A tarefa ${limpa(String(id))} não existe mais.`);
  if (vivo(t.rodando)) return; // o cron não vê que a vez anterior ainda não acabou
  if (t.feitas >= t.limite) return desregistraNoFim(t, { roda, ...alvo });
  const agora = new Date();
  fs.mkdirSync(t.saidas, { recursive: true, mode: 0o700 });
  const arquivo = path.join(t.saidas, `${isoLocal(agora).slice(0, 16).replace('T', ' ').replace(':', '-')}-${dois(agora.getSeconds())}.txt`);
  t = { ...t, feitas: t.feitas + 1, rodando: dono() };
  grava(t);
  const anota = (s) => fs.appendFileSync(arquivo, stripVTControlCharacters(s), { mode: 0o600 });
  anota(`${tr`Pedido: ${t.texto}`}\n${tr`Pasta: ${t.pasta}`}\n\n`);
  const antes = saidas.map((s) => s.write);
  saidas.forEach((s, i) => { s.write = function escreve(texto, ...resto) { anota(typeof texto === 'string' ? texto : Buffer.from(texto).toString('utf8')); return antes[i].call(this, texto, ...resto); }; });
  let ok = false;
  try {
    if (t.path) process.env.PATH = t.path;
    process.chdir(t.pasta);
    // Quem está por trás do nome é conferido como ao retomar uma conversa: uma pasta que hoje leva a outro lugar não entra.
    const { valem, mudaram } = confereSalvas(t.pastas);
    for (const m of mudaram) saidas[0]?.write(`${tr`! Uma pasta acrescentada ficou de fora desta vez: ${limpa(m.motivo)}`}\n`);
    await faz({ ...t, pastas: valem });
    ok = !process.exitCode;
  } catch (e) {
    anota(`\n${tr`Erro: ${limpa(e.message)}`}\n`);
    throw e;
  } finally {
    saidas.forEach((s, i) => { s.write = antes[i]; });
    const atual = le(id); // pode ter sido renovada, ou tirada, enquanto rodava
    if (atual) {
      delete atual.rodando;
      atual.ultima = { quando: agora.getTime(), ok, arquivo };
      grava(atual);
      if (atual.feitas >= atual.limite) await desregistraNoFim(atual, { roda, ...alvo });
    }
  }
}

/** Acabaram as vezes: sai do agendador, mas a ficha fica, para a pessoa ver o resultado e poder renovar. */
async function desregistraNoFim(t, { roda, ...alvo }) {
  try { await registro(t, alvo).tira(roda, true); } catch { /* na próxima vez ela tenta de novo, sem rodar o pedido */ return; }
  grava({ ...t, acabou: true });
}

/** Resultados desta pasta que a pessoa ainda não viu. */
export const novidades = (cwd = process.cwd()) => lista().filter((t) => t.pasta === cwd && t.ultima && !t.ultima.vista);
export function vista(t) { const a = le(t.id); if (a?.ultima) { a.ultima.vista = true; grava(a); } }
