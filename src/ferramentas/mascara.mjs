// A troca em si: texto exato -> marca, numa passada só. À parte de cofre.mjs para a thread da busca usar sem carregar o resto.
const MARCA = '<SECRET:[^<>\\n]{1,400}>';

/** `pares` é [texto, marca][]; `ligadas`, as marcas que são nossas. A expressão só junta textos exatos: o mais comprido ganha. */
export function fazTroca(pares, ligadas) {
  if (!pares.length) return (t) => t;
  const por = new Map(pares);
  const nossas = new Set(ligadas);
  // Uma marca nossa passa inteira: o nome do arquivo dentro dela pode conter um valor. As outras são texto como qualquer um.
  const re = new RegExp([MARCA, ...[...por.keys()].sort((a, b) => b.length - a.length || (a < b ? -1 : 1)).map(RegExp.escape)].join('|'), 'g');
  const troca = (t) => t.replace(re, (m) => por.get(m) ?? (nossas.has(m) ? m : `<SECRET:${troca(m.slice(8))}`));
  return troca;
}

/** As marcas escritas em `t`, nossas ou não. */
export const marcasEm = (t) => (t.includes('<SECRET:') ? t.match(new RegExp(MARCA, 'g')) ?? [] : []);
export const trocaMarcas = (t, f) => (t.includes('<SECRET:') ? t.replace(new RegExp(MARCA, 'g'), f) : t);
