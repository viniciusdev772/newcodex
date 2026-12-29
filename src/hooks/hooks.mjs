// Roda os hooks: comandos que a própria pessoa escreveu para pontos fixos do trabalho. Aqui está o processo, a leitura do que ele
// respondeu e a soma de vários; quem decide o que fazer com isso é hooks-sessao.mjs.
import { spawn } from 'node:child_process';
import { StringDecoder } from 'node:string_decoder';
import { stripVTControlCharacters } from 'node:util';
import fs from 'node:fs';
import path from 'node:path';
import { cofre } from '../ferramentas/cofre.mjs';
import { SHELL, mata } from '../ferramentas/ferramentas.mjs';
import { tr } from '../idioma.mjs';
import { lanca } from '../mcp/mcp.mjs';
import { comandoDe, configHooks, decideHooks, scriptsDaCopia } from './hooks-config.mjs';
import { casa, vistasDo } from './nomes.mjs';

const WINDOWS = process.platform === 'win32';
const GUARDADO = 1e6; // caracteres de cada saída
const JUNTOS = 8;
const CORRIDAS = 100; // as que o /hooks lembra

/** O bash do Git for Windows. O do sistema (System32\bash.exe) é o do WSL: outro computador, com outros caminhos. */
export function gitBash(env = process.env) {
  const doGit = String(env.PATH ?? env.Path ?? '').split(';').filter((p) => fs.existsSync(path.join(p, 'git.exe'))).map((p) => path.resolve(p, '..'));
  const raizes = [...doGit, ...doGit.map((p) => path.dirname(p)), ...['ProgramFiles', 'ProgramFiles(x86)', 'LOCALAPPDATA'].filter((v) => env[v]).map((v) => path.join(env[v], ...(v === 'LOCALAPPDATA' ? ['Programs'] : []), 'Git'))];
  return [env.CLAUDE_CODE_GIT_BASH_PATH, ...raizes.map((r) => path.join(r, 'bin', 'bash.exe'))].find((p) => p && fs.existsSync(p));
}

const PASTAS = /\$\{(?:CLAUDE|NEWCODEX)_PROJECT_DIR\}/g;

/** Programa e argumentos de um hook, ou lança se não há como rodá-lo. */
export function linhaDe(h, { windows = WINDOWS, bash = gitBash } = {}) {
  const troca = (s) => s.replace(PASTAS, () => h.dir);
  if (h.args) return { programa: troca(h.command), args: h.args.map(troca), direto: true };
  if (!windows) return { programa: SHELL, args: ['-c', h.command] };
  // Sem dizer qual: no Codex é o cmd; no Claude Code, o Git Bash se houver; num hook nosso, o mesmo PowerShell da ferramenta shell.
  const qual = h.shell ?? (h.origem === 'codex' ? 'cmd' : h.origem === 'claude' && bash() ? 'bash' : 'powershell');
  if (qual === 'cmd') return { programa: process.env.ComSpec || 'cmd.exe', args: ['/d', '/s', '/c', `"chcp 65001>nul & ${troca(h.command)}"`], cru: true };
  if (qual === 'bash') {
    const programa = bash();
    if (!programa) throw new Error('Git Bash not found');
    return { programa, args: ['-c', h.command] };
  }
  // Uma linha que começa por aspas é, para o PowerShell, um texto a imprimir: o programa não rodaria e o hook "passaria". Um JSON é mesmo para imprimir.
  const comando = h.command.replace(PASTAS, '${env:CLAUDE_PROJECT_DIR}').replace(/^\s*(?=["'][^{])/, '& ');
  const inteiro = `$ProgressPreference='SilentlyContinue'\n[Console]::OutputEncoding=[Text.UTF8Encoding]::new($false)\n${comando}\nif (-not $?) { if ($LASTEXITCODE) { exit $LASTEXITCODE }; exit 1 }`;
  return { programa: SHELL, args: ['-NoProfile', '-NonInteractive', '-OutputFormat', 'Text', '-EncodedCommand', Buffer.from(inteiro, 'utf16le').toString('base64')] };
}

/** JSON só com ASCII: a página de código do terminal do Windows não tem como estragar um acento na entrada. */
export const emAscii = (v) => JSON.stringify(v).replace(/[\u007f-\uffff]/g, (c) => `\\u${c.charCodeAt(0).toString(16).padStart(4, '0')}`);

/** Um processo. Nunca lança: { codigo, stdout, stderr, erro, ms }, com `erro` se não começou, passou do prazo ou foi interrompido. */
export function processo(h, entrada, { sinal } = {}) {
  const inicio = Date.now();
  return new Promise((ok) => {
    const saidas = { stdout: '', stderr: '' };
    let erro, prazo, resto;
    const fim = (codigo = null) => {
      clearTimeout(prazo);
      clearTimeout(resto);
      sinal?.removeEventListener('abort', aborta);
      filho?.stdout?.destroy();
      filho?.stderr?.destroy();
      ok({ codigo, erro, ms: Date.now() - inicio, stdout: stripVTControlCharacters(saidas.stdout).trim(), stderr: stripVTControlCharacters(saidas.stderr).trim() });
    };
    const para = (motivo) => { erro ??= motivo; if (filho?.pid) mata(filho); resto = setTimeout(fim, 3000); }; // se nem morto ele fechar, não fico preso
    const aborta = () => para('interrupted');
    let filho;
    if (sinal?.aborted) { erro = 'interrupted'; return fim(); }
    try {
      const { programa, args, direto, cru } = linhaDe(h);
      const opcoes = { cwd: process.cwd(), windowsHide: true, stdio: ['pipe', 'pipe', 'pipe'], env: { ...process.env, CLAUDE_PROJECT_DIR: h.dir, NEWCODEX_PROJECT_DIR: h.dir, NEWCODEX_HOOK: h.evento } };
      filho = direto ? lanca(programa, args, opcoes) : spawn(programa, args, { ...opcoes, detached: !WINDOWS, windowsVerbatimArguments: Boolean(cru) });
    } catch (e) { erro = `could not start ${h.command.slice(0, 200)}${h.args ? '' : `: ${e.message}`}`; return fim(); }
    prazo = setTimeout(() => para(`timed out after ${h.timeout}s`), h.timeout * 1000);
    sinal?.addEventListener('abort', aborta, { once: true });
    for (const qual of ['stdout', 'stderr']) {
      const d = new StringDecoder('utf8');
      filho[qual].on('data', (b) => { if (saidas[qual].length < GUARDADO) saidas[qual] += d.write(b); });
    }
    filho.stdin.on('error', () => {}); // o hook não é obrigado a ler a entrada
    filho.stdin.end(`${emAscii(entrada)}\n`);
    filho.on('error', (e) => { erro ??= `could not start: ${e.message}`; fim(); });
    filho.on('close', fim);
    filho.on('exit', (codigo) => { clearTimeout(prazo); clearTimeout(resto); resto = setTimeout(fim, 500, codigo); }); // algo que ele deixou rodando segura a saída aberta
  });
}

const texto = (v) => (typeof v === 'string' && v.trim() ? v : undefined);
const COM_TEXTO = ['SessionStart', 'UserPromptSubmit', 'PreCompact']; // nestes, o que sai em texto simples vai para o modelo
const DECISOES = { allow: 'permite', approve: 'permite', deny: 'nega', block: 'nega', ask: 'pergunta' };

/**
 * O que um hook quis dizer, no formato do Claude Code e do Codex: código 0 segue, 2 barra com o stderr de motivo, e um JSON na saída
 * detalha. Devolve { estado: 'ok' | 'barrou' | 'falhou', motivo, permite, pergunta, contexto, novo, para, recado }.
 */
export function interpreta(h, { codigo, erro, stdout, stderr }) {
  const falhou = (motivo) => ({ estado: 'falhou', motivo });
  if (erro) return falhou(erro);
  let dito;
  const ehJson = stdout.startsWith('{') && stdout.endsWith('}');
  if (ehJson) try { dito = JSON.parse(stdout); } catch { if (codigo !== 2) return falhou('it printed invalid JSON'); }
  // Lá, um JSON válido vale com qualquer código de saída. Num hook nosso, ou num que precisa barrar ao falhar, código de erro é erro.
  if (codigo !== 0 && codigo !== 2 && !(dito && h.origem === 'claude' && h.falha !== 'block')) return falhou(`exit code ${codigo}${stderr || stdout ? `: ${cofre.esconde(stderr || stdout).slice(-1000)}` : ''}`);
  const dele = dito?.hookSpecificOutput ?? {};
  const pedido = dele.permissionDecision ?? dito?.decision;
  const decisao = pedido === undefined || pedido === null ? undefined : DECISOES[pedido];
  if (pedido && !decisao && codigo !== 2) return falhou(`"${String(pedido).slice(0, 50)}" is not a decision this event accepts`);
  const motivo = texto(dele.permissionDecisionReason) ?? texto(dito?.reason);
  const r = {
    estado: 'ok', contexto: texto(dele.additionalContext) ?? (!dito && COM_TEXTO.includes(h.evento) ? texto(stdout) : undefined),
    ...(dele.updatedInput && typeof dele.updatedInput === 'object' && { novo: dele.updatedInput }),
    ...(texto(dito?.systemMessage) && { recado: dito.systemMessage }),
    ...(dito?.continue === false && { para: texto(dito.stopReason) ?? motivo ?? (codigo === 2 ? texto(stderr) : undefined) ?? 'no reason given' }),
  };
  if (codigo === 2 || decisao === 'nega') return { ...r, estado: 'barrou', motivo: motivo ?? texto(stderr) ?? (dito ? undefined : texto(stdout)) ?? 'no reason given' };
  if (h.evento === 'PreToolUse' && decisao) return { ...r, [decisao]: true, motivo };
  return r;
}

/** Os hooks deste programa aberto. Sem nenhum ligado, `tem` responde não e nada mais acontece. */
export class Hooks {
  corridas = [];
  #vivos = new Set();

  /** `lista` vem pronta de quem já conferiu a aprovação (tentativa.mjs): aí nenhum arquivo é lido, nem agora nem depois. */
  constructor({ pasta, casa: pessoal, lista } = {}) { this.onde = { pasta, casa: pessoal }; this.fixa = lista; this.recarrega(); this.scripts = lista && scriptsDaCopia(lista); }

  /** Numa cópia ninguém confere o que o agente edita: se ele mudou um script de que os hooks dependem, eles já não valem como regra. */
  adulterado() { return [...this.scripts ?? []].find(([p, era]) => { try { return !fs.readFileSync(p).equals(era); } catch { return true; } })?.[0]; }

  /** Só ao abrir o programa e no /hooks: um arquivo mudado no meio do trabalho não passa a rodar sozinho. */
  recarrega() { Object.assign(this, this.fixa ? { lista: this.fixa, avisos: [] } : configHooks(this.onde)); }
  decide(hooks, sim) { decideHooks(hooks, sim, { lista: this.lista, casa: this.onde.casa }); this.recarrega(); }

  get pendentes() { return this.lista.filter((h) => h.estado === 'pendente'); }

  /** Há hook ligado para isto? `valores` é o que o filtro dele compara, nos eventos que têm filtro e não são de ferramenta. */
  tem(evento, valores) { return this.lista.some((h) => h.evento === evento && h.estado === 'ligado' && (!valores || casa(h.matcher, valores) !== undefined)); }

  /** Os processos que esta chamada vai abrir: um hook por vista que casou. O mesmo comando, definido em dois arquivos, roda uma vez. */
  escolhe(evento, { vistas, valores, serve = () => true } = {}) {
    const ja = new Set();
    return this.lista.filter((h) => h.evento === evento && h.estado === 'ligado').flatMap((h) => {
      const suas = vistas ? vistasDo(h, vistas).filter((v) => serve(v)) : !valores || casa(h.matcher, valores) !== undefined ? [{ nome: valores?.[0] }] : [];
      return suas.map((v) => ({ h, v }));
    }).filter(({ h, v }) => {
      const k = JSON.stringify([h.command, h.args, h.shell, h.dir, v.nome, v.input]);
      return !ja.has(k) && ja.add(k);
    });
  }

  async roda(h, entrada, { sinal, alvo } = {}) {
    const ctl = new AbortController();
    if (h.evento !== 'SessionEnd') this.#vivos.add(ctl);
    try {
      const p = await processo(h, entrada, { sinal: sinal ? AbortSignal.any([sinal, ctl.signal]) : ctl.signal });
      const r = interpreta(h, p);
      this.corridas.push({ quando: Date.now(), h, alvo, ms: p.ms, codigo: p.codigo, estado: r.estado, motivo: r.motivo, saida: [p.stdout, p.stderr].filter(Boolean).join('\n').slice(0, 4000) });
      if (this.corridas.length > CORRIDAS) this.corridas.shift();
      return r;
    } finally { this.#vivos.delete(ctl); }
  }

  /**
   * Roda os escolhidos, em paralelo, e soma: barrar vale mais que perguntar, que vale mais que permitir. `dados(v)` monta a entrada.
   * O que é da pessoa (falha, systemMessage) sai em `ui.aviso`; o que é do modelo volta em `ditos` e `barrou`.
   */
  async dispara(escolhidos, { dados, sinal, ui, alvo } = {}) {
    const soma = { barrou: [], ditos: [], novos: [], permite: false, pergunta: undefined, para: undefined, quem: undefined };
    const esperados = escolhidos.filter(({ h, v }) => {
      if (h.solto) this.roda(h, dados(v), { alvo }).then((r) => this.#conta(h, r, ui)); // não pode decidir nada: ninguém espera por ele
      return !h.solto;
    });
    if (!esperados.length) return soma;
    ui?.hook?.(esperados.find(({ h }) => h.statusMessage)?.h.statusMessage ?? tr`Rodando ${esperados.length === 1 ? tr`um hook` : tr`${esperados.length} hooks`} de ${esperados[0].h.evento}`);
    const saidas = [];
    let i = 0;
    const anda = async () => { while (i < esperados.length) { const n = i++; const { h, v } = esperados[n]; saidas[n] = await this.roda(h, dados(v), { sinal, alvo }); } };
    try { await Promise.all(Array.from({ length: Math.min(JUNTOS, esperados.length) }, anda)); } finally { ui?.hook?.(''); }
    if (sinal?.aborted) return soma;
    esperados.forEach(({ h, v }, n) => {
      const r = saidas[n];
      this.#conta(h, r, ui);
      if (r.estado === 'barrou') soma.barrou.push({ h, v, texto: r.motivo });
      if (r.estado === 'falhou' && h.falha === 'block') soma.barrou.push({ h, v, texto: `the hook itself failed, so the action was blocked: ${r.motivo}` });
      if (r.contexto) soma.ditos.push({ h, texto: r.contexto });
      if (r.novo) soma.novos.push({ h, v, novo: r.novo });
      if (r.para && soma.para === undefined) Object.assign(soma, { para: r.para, quem: h });
      if (r.pergunta) soma.pergunta ??= r.motivo ?? comandoDe(h);
      soma.permite ||= Boolean(r.permite);
    });
    return soma;
  }

  #conta(h, r, ui) {
    if (r.recado) ui?.aviso?.(tr`hook ${h.evento}: ${r.recado}`);
    if (r.estado === 'falhou' && r.motivo !== 'interrupted') {
      ui?.aviso?.(tr`o hook ${h.evento} "${comandoDe(h).slice(0, 120)}" falhou (${r.motivo.slice(0, 400)})${h.falha === 'block' ? tr`; por segurança, a ação foi barrada. Corrija o hook, ou ponha "onFailure": "allow" nele para a ação seguir quando ele falhar` : tr`; o trabalho segue`}`);
    }
  }

  /** Mata o que ainda roda, com os filhos. O hook de fim de conversa não: ele existe para rodar agora. */
  para() { for (const c of this.#vivos) c.abort(); }
}
