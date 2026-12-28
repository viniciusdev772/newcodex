import fs from 'node:fs';

/** A versão do package.json, num lugar só. */
export const { version: VERSAO } = JSON.parse(fs.readFileSync(new URL('../package.json', import.meta.url), 'utf8'));
