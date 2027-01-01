// As conversas guardadas, como você as procura: por pasta ou todas juntas, com o nome que você deu e as que fixou.
// O nome e o que é fixo ficam num arquivo à parte (estante.json), porque a conversa só cresce. O mesmo de Estante.kt, no app.
import fs from 'node:fs';
import path from 'node:path';
import { setImmediate as respira } from 'node:timers/promises';
import { mensagens, simples } from '../ferramentas/conversas.mjs';
import { ehDeHook } from '../hooks/nomes.mjs';
import { PASTA, PRINCIPAL, gravaJson, leJson } from '../provedores/auth.mjs';
import { textoDe } from './compacta.mjs';

const SESSOES = path.join(PASTA, 'sessoes');
const ARQUIVO = path.join(PASTA, 'estante.json');
const COMECO = 256 * 1024; // bytes que bastam para o cabeçalho e o primeiro pedido de quase toda conversa

const le = () => { let d = {}; try { d = leJson(ARQUIVO); } catch { /* com defeito: os nomes se perdem, as conversas não */ } return { nomes: d.nomes ?? {}, fixas: d.fixas ?? [] }; };
const muda = (fn) => { const d = le(); fn(d); gravaJson(ARQUIVO, d); };

/** Sem nome, volta a valer o começo do primeiro pedido. */
export const renomeia = (id, nome) => muda((d) => { const n = nome.replace(/\s+/g, ' ').trim().slice(0, 80); if (n) d.nomes[id] = n; else delete d.nomes[id]; });
/** Fixa ou solta. Devolve se ficou fixa. */
export function fixa(id) {
  let ficou;
  muda((d) => { ficou = !d.fixas.includes(id); d.fixas = ficou ? [...d.fixas, id] : d.fixas.filter((x) => x !== id); });
  return ficou;
}
export const esquece = (id) => muda((d) => { delete d.nomes[id]; d.fixas = d.fixas.filter((x) => x !== id); });
export const nomeDe = (id) => le().nomes[id];

/** O cabeçalho e o primeiro pedido, sem ler a conversa inteira. */
function comeco(arquivo) {
  const fd = fs.openSync(arquivo, 'r');
  let t;
  try {
    const b = Buffer.alloc(COMECO);
    const n = fs.readSync(fd, b, 0, COMECO, 0);
    t = b.toString('utf8', 0, n);
    if (n === COMECO && !t.includes('\n')) t = fs.readFileSync(arquivo, 'utf8'); // um cabeçalho maior que isso
  } finally { fs.closeSync(fd); }
  const itens = t.split('\n').flatMap((l) => { try { return l ? [JSON.parse(l)] : []; } catch { return []; } });
  return { cabeca: itens[0] ?? {}, pedido: itens[0]?.registro?.pedidos?.[0] ?? textoDe(itens.find((i) => i.role === 'user' && !ehDeHook(i))?.content) };
}

/** Da mais nova para a mais velha: { id, titulo, conta, pasta, fixa }. `todas`: as de qualquer pasta. */
export function conversas({ todas = false, cwd = process.cwd() } = {}) {
  if (!fs.existsSync(SESSOES)) return [];
  const { nomes, fixas } = le();
  return fs.readdirSync(SESSOES).filter((f) => f.endsWith('.jsonl') && !f.includes('.agente-')).sort().reverse().flatMap((f) => {
    const id = f.slice(0, -6);
    let c;
    try { c = comeco(path.join(SESSOES, f)); } catch { return []; } // apagada neste instante por outro NewCodex
    if (!c.cabeca.cwd || (!todas && c.cabeca.cwd !== cwd)) return [];
    return [{ id, titulo: nomes[id] ?? c.pedido.replace(/\s+/g, ' ').slice(0, 70), conta: c.cabeca.conta ?? PRINCIPAL, pasta: c.cabeca.cwd, fixa: fixas.includes(id) }];
  });
}

/** As que têm o texto no título, e depois as que o têm no que foi dito, com o pedaço em volta. */
export async function procura(texto, lista, maximo = 40) {
  const t = simples(texto.trim());
  const pelo = lista.filter((x) => simples(`${x.titulo} ${x.pasta}`).includes(t));
  const achadas = pelo.slice(0, maximo);
  for (const x of lista) {
    if (achadas.length >= maximo) break;
    if (pelo.includes(x)) continue;
    await respira();
    let bruto;
    try { bruto = fs.readFileSync(path.join(SESSOES, `${x.id}.jsonl`), 'utf8'); } catch { continue; }
    const m = mensagens(bruto).find((y) => ['USER', 'AGENT'].includes(y.quem) && simples(y.texto).includes(t));
    if (!m) continue;
    const onde = Math.max(0, simples(m.texto).indexOf(t) - 30);
    achadas.push({ ...x, trecho: `${onde ? '…' : ''}${m.texto.slice(onde, onde + 100).replace(/\s+/g, ' ').trim()}` });
  }
  return achadas;
}
