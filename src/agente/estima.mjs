// Quantos tokens ocupa o que o servidor ainda não contou. Nenhum tokenizador cabe aqui: é aritmética sobre os caracteres, a mesma no app
// (Estima.kt), e o teste de igualdade compara os dois. Os pesos foram medidos contra o o200k_base em 30 tipos de texto e nos arquivos deste
// repositório: fica entre o valor certo e 1,8 vez ele, porque errar para menos enche a conversa sem aviso. docs/contexto.md tem as medidas.
import { daAnthropic, doPlano } from '../provedores/qual.mjs';

const PESOS = [15, 40, 75, 42, 46, 90, 22, 30, 77, 128]; // centésimos de token: a-z, A-Z, 0-9, espaço, quebra, símbolo, acentos e cirílico, outros alfabetos, ideogramas, emoji

/** Centésimos de token de um texto. Conta unidades UTF-16, como o Kotlin. */
export function centesimos(t) {
  let [n, antes, letra, ultimo] = [0, -1, false, -1];
  for (let j = 0; j < t.length; j++) {
    const c = t.charCodeAt(j);
    const k = c >= 97 && c <= 122 ? 0 : c >= 65 && c <= 90 ? 1 : c >= 48 && c <= 57 ? 2 : c === 32 ? 3 : c === 9 || c === 10 || c === 13 ? 4
      : c < 128 ? 5 : c < 0x590 ? 6 : c < 0x2e80 ? 7 : c >= 0xd800 && c < 0xe000 ? 9 : 8;
    n += c === ultimo ? (k === 3 || k === 4 ? 3 : 60) : PESOS[k]; // espaços seguidos viram um token só
    const ehLetra = k < 2;
    if (ehLetra && !letra && antes !== 6) n += 25; // começo de palavra
    if ((k === 1 && antes === 0) || (k === 2 && (antes === 0 || antes === 1)) || (ehLetra && antes === 2)) n += 100; // a troca no meio de um hash, de base64 ou de umNomeAssim
    [antes, letra, ultimo] = [k, ehLetra, c];
  }
  return n;
}

const cifrado = (n) => Math.max(0, Math.floor((n * 3) / 4) - 650) * 25; // raciocínio cifrado: a conta do Codex CLI

/** Largura e altura, pelo cabeçalho da imagem. null se não der para saber. */
function dimensoes(url) {
  const v = url.indexOf(',');
  if (!url.startsWith('data:') || v < 0) return null;
  const s = url.slice(v + 1, v + 1 + 349_524); // no JPEG, o tamanho vem depois dos metadados
  const b = Buffer.from(s.slice(0, s.length - (s.length % 4)), 'base64');
  const be = (i) => b[i] * 256 + b[i + 1];
  if (b.length >= 24 && b[0] === 0x89 && b[1] === 0x50) return [be(16) * 65536 + be(18), be(20) * 65536 + be(22)];
  if (b.length >= 10 && b[0] === 0x47 && b[1] === 0x49) return [b[6] + b[7] * 256, b[8] + b[9] * 256];
  if (b.length >= 4 && b[0] === 0xff && b[1] === 0xd8) {
    for (let i = 2; i + 9 <= b.length && b[i] === 0xff;) {
      const m = b[i + 1];
      if (m === 0xff) { i++; continue; }
      if (m >= 0xc0 && m <= 0xcf && m !== 0xc4 && m !== 0xc8 && m !== 0xcc) return [be(i + 7), be(i + 5)];
      i += 2 + be(i + 2);
    }
  }
  return null;
}

/** Tokens de uma imagem: quadros de 32 pixels no GPT, sem reduzir, e de 28 no Claude, reduzida a 2576 pixels. */
function imagem(url, claude) {
  let [l, a] = dimensoes(url ?? '') ?? [0, 0];
  if (!l || !a) return 5000;
  if (!claude) return Math.ceil((Math.min(30_000, Math.ceil(l / 32) * Math.ceil(a / 32)) * 6) / 5);
  const maior = Math.max(l, a);
  if (maior > 2576) [l, a] = [Math.floor((l * 2576) / maior), Math.floor((a * 2576) / maior)];
  return Math.min(4784, Math.ceil(l / 28) * Math.ceil(a / 28));
}

/** O raciocínio e a compactação de um provedor não vão para outro: lá, não ocupam nada. */
function vai(i, slug) {
  if (!slug) return true;
  if (i.de) return i.de === slug || (Boolean(i.bloco) && i.de.startsWith('claude-') && daAnthropic(slug));
  return (i.type !== 'reasoning' && i.type !== 'compaction') || doPlano(slug);
}

function conta(i, claude) {
  let [n, fixo] = [0, 800]; // `n` leva a correção do tokenizador; `fixo` já é token
  const b = i.bloco;
  if (b) fixo += b.type === 'thinking' || b.type === 'redacted_thinking' ? Math.max(Math.floor((centesimos(b.thinking ?? '') * 13) / 10), cifrado((b.signature ?? b.data ?? '').length)) : Math.floor((JSON.stringify(b).length * 75) / 4);
  else if (i.type === 'compaction') fixo += Math.floor(((i.encrypted_content ?? '').length * 25) / 3);
  else if (i.type === 'reasoning') fixo += cifrado((i.encrypted_content ?? '').length);
  else {
    n += centesimos(i.name ?? '');
    let c = i.content ?? i.output ?? i.arguments ?? i.input ?? i.tools ?? '';
    // A busca de ferramentas guarda objetos, não texto: ao retomar uma conversa, isto derrubava o programa.
    if (typeof c !== 'string' && (!Array.isArray(c) || c === i.tools)) c = JSON.stringify(c);
    if (typeof c === 'string') n += centesimos(c);
    else for (const p of c) {
      if (p?.type === 'input_image') fixo += 100 * imagem(p.image_url, claude);
      else if (p?.type === 'input_file') fixo += Math.min(15_000_000, Math.floor(((p.file_data?.length ?? 0) * 5) / 2));
      else n += centesimos(p?.text ?? p?.refusal ?? '');
    }
  }
  return Math.ceil(((claude ? Math.floor((n * 13) / 10) : n) + fixo) / 100); // o tokenizador novo dos Claude gera cerca de 30% a mais, segundo a Anthropic
}

const feitas = new WeakMap(); // um item não muda depois de guardado, e a tela pergunta a cada quadro

/** Tokens destes itens no modelo `slug`. Folgada de propósito. */
export function estima(itens, slug = '') {
  const claude = slug.includes('claude-');
  let n = 0;
  for (const i of itens) {
    if (!vai(i, slug)) continue;
    const ja = feitas.get(i) ?? {};
    if (ja[claude] === undefined) feitas.set(i, { ...ja, [claude]: conta(i, claude) });
    n += feitas.get(i)[claude];
  }
  return n;
}

/** As ferramentas, que vão em toda chamada e não estão no histórico. As que ficam atrás da busca só pesam quando são usadas. */
export function estimaFerramentas(tools, slug = '') {
  const claude = slug.includes('claude-');
  const vao = doPlano(slug) ? tools.map((e) => (e.tools ? { ...e, tools: e.tools.filter((t) => !t.defer_loading) } : e)) : tools;
  const n = centesimos(JSON.stringify(vao));
  return Math.ceil((claude ? Math.floor((n * 13) / 10) : n) / 100);
}
