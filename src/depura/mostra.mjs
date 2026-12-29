// Os valores que o programa mandou, em texto curto para o modelo. O segredo sai de cada texto antes de ele ser cortado: pela metade, já não seria reconhecido.
import { limpa } from '../ferramentas/ferramentas.mjs';
import { cofre } from '../ferramentas/cofre.mjs';

const corta = (s, n) => (s.length > n ? `${s.slice(0, n)}…` : s);

/** Uma árvore de liga.cjs ou de _newcodex_depura.py numa linha só. `texto` é o corte de cada texto; `total`, o do conjunto. */
export function mostra(arvore, { total = 600, texto = 200 } = {}) {
  let resta = total;
  const usa = (s) => { resta -= s.length; return s; };
  const no = (v) => {
    if (v.e !== undefined) return usa(`<${corta(limpa(cofre.esconde(String(v.e))).replace(/\s+/g, ' ').trim(), 300)}>`);
    if (v.s !== undefined) { const s = cofre.esconde(v.s); return usa(JSON.stringify(corta(s, texto)) + (s.length > texto || v.n > v.s.length ? ` (${v.n} chars)` : '')); }
    if (v.t !== undefined) return usa(corta(limpa(cofre.esconde(String(v.t))).replace(/\s+/g, ' '), Math.max(texto, 200)));
    const partes = [];
    let faltam = v.m ?? 0;
    for (const [i, [chave, x]] of v.k.entries()) {
      if (resta <= 0) { faltam += v.k.length - i; break; }
      const nome = chave === null ? '' : typeof chave === 'string' ? usa(`${corta(cofre.esconde(chave), 100)}: `) : `${no(chave)} => `;
      partes.push(nome + no(x));
    }
    if (faltam > 0) partes.push(v.k.length ? `… ${faltam} more` : `… ${faltam}`);
    resta -= 4;
    return partes.length ? `${v.o}${v.o.endsWith('[') || v.o.endsWith('(') ? '' : ' '}${partes.join(', ')}${v.o.endsWith('[') || v.o.endsWith('(') ? '' : ' '}${v.c}` : `${v.o}${v.c}`;
  };
  return no(arvore);
}
