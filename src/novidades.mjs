// O que mudou em cada versão, nas três línguas: aparece depois de atualizar e em /news. Versão nova leva a entrada dela em novidades.json.
import fs from 'node:fs';
import { maisNova } from './atualiza.mjs';
import { idioma } from './idioma.mjs';

const todas = () => { try { return JSON.parse(fs.readFileSync(new URL('./novidades.json', import.meta.url), 'utf8')); } catch { return {}; } };

/** Em Markdown, da mais nova para a mais velha. `desde`: só as que saíram depois dela ("0.33.0", ou com o commit junto). */
export function novidades(desde) {
  const de = /\d+\.\d+\.\d+/.exec(desde ?? '')?.[0];
  return Object.entries(todas()).filter(([v]) => !de || maisNova(v, de)).sort(([a], [b]) => (maisNova(a, b) ? -1 : 1)).map(([v, t]) => `**${v}**\n${t[idioma()] ?? t.en}`).join('\n\n');
}
