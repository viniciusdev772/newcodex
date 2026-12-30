// As contas da pessoa: a dela, a do trabalho. Quem troca é sempre ela, com /account ou --account, ou pela pasta que ela mesma ligou a uma conta.
// Nada aqui escolhe conta sozinho, e nenhum limite de uso faz trocar: seria contornar o limite, o que os termos da OpenAI proíbem.
// A OpenAI pede para guardar cada registro à parte: https://developers.openai.com/siwc/token-sharing-open-source/profiles-and-sessions
import { randomUUID } from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import { tr } from '../idioma.mjs';
import { PASTA, PRINCIPAL, arquivoDe, comTrava, conta, contaEmUso, gravaJson, leJson, login, logout, usaConta } from './auth.mjs';

const NOME = /^[\p{L}\p{N}][\p{L}\p{N}._-]{0,23}$/u;
// { nomes: { id: nome }, padrao: id, pastas: { pasta: id } }. Só nomes e pastas: login nenhum. A conta de auth.json existe mesmo sem estar aqui.
const INDICE = path.join(PASTA, 'contas.json');
const indice = () => { const { nomes = {}, pastas = {}, padrao } = leJson(INDICE); return { nomes, pastas, padrao }; };
/** Duas janelas podem mexer ao mesmo tempo: cada mudança parte do que está no disco, com trava. */
const muda = (fn) => comTrava('indice', () => { const i = indice(); const r = fn(i); gravaJson(INDICE, i); return r; });

const real = (p) => { try { return fs.realpathSync.native(p); } catch { return path.resolve(p); } };
const igual = (a, b) => (process.platform === 'win32' ? a.toLowerCase() === b.toLowerCase() : a === b);
const chaveDe = (id, tipo = 'openrouter') => leJson(arquivoDe(id, tipo)).key;

/** { id, nome, email, conectada, openrouter, anthropic, padrao, pastas }, a de auth.json primeiro. */
export function contas() {
  const { nomes, pastas, padrao } = indice();
  const outras = Object.keys(nomes).filter((id) => id !== PRINCIPAL);
  const c = conta(PRINCIPAL);
  const temPrincipal = !outras.length || Boolean(c.client_id || chaveDe(PRINCIPAL) || chaveDe(PRINCIPAL, 'anthropic'));
  const ids = [...(temPrincipal ? [PRINCIPAL] : []), ...outras];
  const vale = ids.includes(padrao) ? padrao : ids[0];
  return ids.map((id) => {
    const { email, refresh_token } = conta(id);
    return { id, nome: nomes[id] ?? PRINCIPAL, email, conectada: Boolean(refresh_token), openrouter: Boolean(chaveDe(id)), anthropic: Boolean(chaveDe(id, 'anthropic')), padrao: id === vale, pastas: Object.keys(pastas).filter((p) => pastas[p] === id) };
  });
}

/** Com uma conta só, o nome fica vazio, e nada na tela fala de contas. */
const emUsoDe = (x, lista = contas()) => ({ id: x.id, nome: lista.length > 1 ? x.nome : '' });
const mesmoNome = (a, b) => a.toLowerCase() === b.toLowerCase();
export function acha(nome, lista = contas()) {
  const x = lista.find((c) => mesmoNome(c.nome, nome));
  if (!x) throw new Error(tr`Não há conta com o nome "${nome}". Você tem: ${lista.map((c) => c.nome).join(', ')}. Para acrescentar: newcodex login --account ${nome}`);
  return x;
}

/** A conta desta pasta: a pedida, a da pasta (ou da mais próxima acima dela), ou a padrão. */
export function qual({ pedida, pasta = process.cwd() } = {}) {
  const lista = contas();
  if (pedida !== undefined) return emUsoDe(acha(pedida, lista), lista);
  for (let p = real(pasta); lista.length > 1; p = path.dirname(p)) {
    const x = lista.find((c) => c.pastas.some((q) => igual(q, p)));
    if (x) return emUsoDe(x, lista);
    if (p === path.dirname(p)) break;
  }
  return emUsoDe(lista.find((c) => c.padrao), lista);
}

/** Depois de acrescentar, renomear ou apagar: o nome da conta em uso pode ter mudado, aparecido ou sumido. */
export function atualizaNome() {
  const lista = contas();
  const x = lista.find((c) => c.id === contaEmUso().id);
  if (x) usaConta(emUsoDe(x, lista));
}

function valida(nome, lista, menos) {
  if (!NOME.test(nome)) throw new Error(tr`Nome de conta: até 24 letras, números, ponto, hífen ou sublinhado, sem espaço. Ex.: work`);
  if (lista.some((c) => c.id !== menos && mesmoNome(c.nome, nome))) throw new Error(tr`Já existe uma conta com o nome "${nome}".`);
}

/** Entra na conta `nome`, ou acrescenta uma com esse nome. A conta em uso continua a mesma. Devolve { email, nova, repetida }. */
export async function entra(nome, { nova: registroNovo, ...opcoes } = {}) {
  const lista = contas();
  let x = lista.find((c) => mesmoNome(c.nome, nome));
  const nova = !x;
  if (nova) {
    valida(nome, lista);
    // O primeiro login de todos já ganha o nome pedido: um arquivo à parte deixaria a conta principal vazia.
    x = { id: lista.length === 1 && !lista[0].email && !lista[0].openrouter && !lista[0].anthropic ? PRINCIPAL : randomUUID().slice(0, 8) };
  }
  let email;
  try {
    email = await login({ ...opcoes, id: x.id, nova: registroNovo });
  } finally {
    // Sem permissão para o plano o login lança, mas o registro vale: o próximo parte dele.
    if (nova && conta(x.id).client_id) await muda((i) => { i.nomes[x.id] = nome; });
    atualizaNome();
  }
  return { email, nova, repetida: nova ? lista.find((c) => c.email && c.email === email)?.nome : undefined };
}

export async function renomeia(de, para) {
  const lista = contas();
  const x = acha(de, lista);
  valida(para, lista, x.id);
  await muda((i) => { i.nomes[x.id] = para; });
  atualizaNome();
}

/** Liga a pasta a uma conta. Sem `nome`, desliga, e devolve se havia ligação. */
export async function ligaPasta(nome, pasta = process.cwd()) {
  const x = nome && acha(nome);
  const p = real(pasta);
  const havia = await muda((i) => {
    const antes = Object.keys(i.pastas).filter((q) => igual(q, p));
    for (const q of antes) delete i.pastas[q];
    if (x) i.pastas[p] = x.id;
    return antes.length > 0;
  });
  return { pasta: p, havia };
}

export async function fazPadrao(nome) {
  const { id } = acha(nome);
  await muda((i) => { i.padrao = id; });
}

/** Sai e apaga os dados da conta deste computador. A que está em uso não: a conversa aberta é dela. Devolve { revogado, pastas, tinhaChave, tinhaClaude }. */
export async function apaga(nome) {
  const x = acha(nome);
  if (x.id === contaEmUso().id) throw new Error(tr`Você está usando a conta "${x.nome}". Troque antes com /account use, ou saia dela com "newcodex logout".`);
  const revogado = await logout(x.id);
  await comTrava(x.id, () => {
    if (x.id === PRINCIPAL) { gravaJson(arquivoDe(x.id), { host_id: conta(x.id).host_id }); for (const t of ['openrouter', 'anthropic']) fs.rmSync(arquivoDe(x.id, t), { force: true }); return; } // o host_id é da máquina, e vale para as outras
    for (const f of [arquivoDe(x.id), arquivoDe(x.id, 'openrouter'), arquivoDe(x.id, 'anthropic')]) fs.rmSync(f, { force: true });
  });
  await muda((i) => {
    delete i.nomes[x.id];
    if (i.padrao === x.id) delete i.padrao;
    for (const p of x.pastas) delete i.pastas[p];
  });
  atualizaNome();
  return { revogado, pastas: x.pastas, tinhaChave: x.openrouter, tinhaClaude: x.anthropic };
}
