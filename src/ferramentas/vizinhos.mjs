// Quem mais mexe nestes arquivos: outro agente, outro NewCodex aberto ou o seu editor. Só fatos: o conteúdo que o modelo viu por
// último, comparado com o do disco, e o registro que cada NewCodex aberto deixa em ~/.newcodex/abertos.
import { hash } from 'node:crypto';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { tr } from '../idioma.mjs';
import { PASTA, gravaJson } from '../provedores/auth.mjs';

export const ABERTOS = path.join(PASTA, 'abertos');
const JANELA = 10 * 60_000; // edição do vizinho que ainda vale avisar
const ANOTADOS = 200; // arquivos no registro
const ACOMPANHA = 2000; // ponytail: com mais arquivos vistos que isto, mudança de comando próprio nos mais antigos pede uma releitura
const MAIOR = 50e6; // o read_file também não lê maior que isto

/** O mesmo arquivo dá a mesma chave por um link, com outra caixa no Windows, ou antes de existir. */
function chave(p) {
  p = path.resolve(p);
  try { return fs.realpathSync.native(p); } catch { /* ainda não existe */ }
  try { return path.join(fs.realpathSync.native(path.dirname(p)), path.basename(p)); } catch { return p; }
}
const olha = (p) => fs.statSync(p, { throwIfNoEntry: false });
const versao = (st) => `${st.mtimeMs}:${st.size}`;
const resumo = (conteudo) => hash('sha1', conteudo);

// ---------- o que esta conversa viu ----------

/** O conteúdo de cada arquivo quando o modelo o leu ou escreveu pela última vez. Um por conversa: o que um subagente leu, o líder não viu. */
export class Vistos {
  constructor(dono, de) { this.dono = dono; this.mapa = new Map(de?.mapa); }

  /** Na leitura, `st` é de antes dela: o que mudar no meio aparece como mudança. */
  viu(p, conteudo, st = fs.statSync(p)) {
    const k = chave(p);
    this.mapa.delete(k); // o mais recente vai para o fim
    this.mapa.set(k, { versao: versao(st), tamanho: st.size, resumo: resumo(conteudo) });
  }

  tem(p) { return this.mapa.has(chave(p)); }
  esquece(p) { this.mapa.delete(chave(p)); }

  /** O disco tem outra coisa que não o que o modelo viu? Compara o conteúdo: salvar sem mudar nada, ou voltar atrás, não conta. */
  mudou(p) {
    const v = this.mapa.get(chave(p));
    const st = v && olha(p);
    return Boolean(st?.isFile()) && (st.size !== v.tamanho || resumo(fs.readFileSync(p)) !== v.resumo);
  }

  /** Movido ou copiado, o arquivo (ou o que há na pasta) continua conhecido, e o que estava desatualizado continua desatualizado. */
  leva(de, para) {
    [de, para] = [chave(de), chave(para)];
    for (const [k, v] of [...this.mapa]) if (k === de || k.startsWith(de + path.sep)) this.mapa.set(para + k.slice(de.length), v);
  }

  /** Antes de um comando: quais dos vistos estão em dia. Um stat por arquivo visto, nunca pelo projeto. */
  antes() {
    const emDia = new Map();
    for (const [k, v] of [...this.mapa].slice(-ACOMPANHA)) {
      try {
        const st = olha(k);
        if (!st?.isFile()) continue;
        const agora = versao(st);
        if (agora !== v.versao) {
          if (this.mudou(k)) continue;
          this.mapa.set(k, { ...v, versao: agora });
        }
        emDia.set(k, agora);
      } catch { /* sem acesso agora: fica como está */ }
    }
    return { emDia, desde: Date.now() };
  }

  /**
   * Depois dele: o que ele mudou (formatador, gerador, git checkout) conta como visto, salvo o que outro agente ou outro NewCodex editou enquanto ele rodava.
   * ponytail: o que você salvar no editor durante um comando passa por mudança dele; e o que um comando em segundo plano mudar depois de solto pede uma releitura.
   */
  depois({ emDia, desde }) {
    let outros;
    for (const [k, antes] of emDia) {
      try {
        const st = olha(k);
        if (!st?.isFile() || versao(st) === antes || st.size > MAIOR) continue;
        const daqui = editados.get(k);
        if (daqui && daqui.dono !== this.dono && daqui.quando >= desde) continue;
        outros ??= vizinhos();
        if (!outros.some((o) => o.arquivos[k] >= desde)) this.viu(k, fs.readFileSync(k), st);
      } catch { /* sumiu no meio */ }
    }
  }
}

// ---------- os outros NewCodex abertos ----------

const editados = new Map(); // o que este processo editou: arquivo -> { quando, dono }, `dono` é a conversa
const avisados = new Set();
let eu; // o registro deste processo, enquanto há uma conversa aberta
let relogio, sujo;

/** Um pid pode ser reaproveitado. No Linux a hora de nascimento desempata; nos outros, só o que é de antes de a máquina ligar. */
function nascimento(pid) {
  try { return fs.readFileSync(`/proc/${pid}/stat`, 'utf8').split(')').at(-1).trim().split(' ')[19]; } catch { return undefined; }
}
function vivo(r) {
  try { process.kill(r.pid, 0); } catch (e) { if (e.code !== 'EPERM') return false; }
  const nasceu = nascimento(r.pid);
  return !(r.nasceu && nasceu && r.nasceu !== nasceu) && r.desde > Date.now() - os.uptime() * 1000 - 60_000;
}

/** Os registros de quem está aberto agora. O de um processo que morreu é apagado. */
export function vizinhos() {
  let nomes;
  try { nomes = fs.readdirSync(ABERTOS); } catch { return []; }
  return nomes.filter((n) => n.endsWith('.json') && n !== `${process.pid}.json`).flatMap((n) => {
    const arquivo = path.join(ABERTOS, n);
    try {
      const r = JSON.parse(fs.readFileSync(arquivo, 'utf8'));
      if (r.maquina !== os.hostname() || !(r.pid > 0) || typeof r.pasta !== 'string' || !r.arquivos) return []; // de outro contêiner com a mesma pasta pessoal: não dá para saber
      if (vivo(r)) return [r];
      fs.rmSync(arquivo, { force: true });
    } catch { /* sendo escrito ou apagado agora; o que sobrar, limpaVelhos apaga */ }
    return [];
  });
}

function grava() {
  sujo = false;
  try { gravaJson(path.join(ABERTOS, `${process.pid}.json`), { ...eu, arquivos: Object.fromEntries([...editados].slice(-ANOTADOS).map(([k, v]) => [k, v.quando])) }); } catch { /* disco cheio, ou o Windows com ele aberto: o aviso é um extra */ }
}

const contem = (a, b) => a === b || b.startsWith(a.endsWith(path.sep) ? a : a + path.sep);

/** Marca esta pasta como aberta por este processo, e devolve o que dizer à pessoa sobre quem já está nela, acima ou abaixo. */
export function abre(pasta = process.cwd()) {
  pasta = chave(pasta);
  if (!eu) process.once('exit', fecha);
  eu = { pid: process.pid, maquina: os.hostname(), nasceu: nascimento(process.pid), desde: Date.now(), pasta };
  grava();
  const pastas = new Set(vizinhos().map((r) => r.pasta).filter((p) => contem(p, pasta) || contem(pasta, p)));
  return [...pastas].map((p) => (p === pasta ? tr`Outro NewCodex está aberto nesta pasta. Se os dois mexerem no mesmo arquivo, eu aviso.`
    : tr`Outro NewCodex está aberto em ${p}. Se os dois mexerem no mesmo arquivo, eu aviso.`));
}

export function fecha() {
  if (!eu) return;
  eu = undefined;
  clearTimeout(relogio);
  relogio = undefined;
  try { fs.rmSync(path.join(ABERTOS, `${process.pid}.json`), { force: true }); } catch { /* o próximo a abrir apaga */ }
}

/** A conversa `dono` editou estes arquivos. Um programa edita cem num segundo: o registro é gravado no primeiro e de novo meio segundo depois. */
export function editou(caminhos, dono) {
  for (const k of caminhos.map(chave)) { editados.delete(k); editados.set(k, { quando: Date.now(), dono }); }
  if (!eu) return;
  if (relogio) { sujo = true; return; }
  grava();
  relogio = setTimeout(() => { relogio = undefined; if (sujo) grava(); }, 500);
  relogio.unref();
}

/** Antes de editar: o que dizer à pessoa se outro NewCodex aberto acabou de editar um destes. Uma vez por arquivo. */
export function avisosDe(caminhos) {
  const novos = caminhos.map((p) => [p, chave(p)]).filter(([, k]) => !avisados.has(k));
  const outros = novos.length ? vizinhos() : [];
  return novos.filter(([, k]) => outros.some((r) => Date.now() - r.arquivos[k] < JANELA) && avisados.add(k))
    .map(([p]) => tr`Outro NewCodex aberto editou ${p} há poucos minutos. Confira se os dois não estão fazendo a mesma coisa.`);
}
