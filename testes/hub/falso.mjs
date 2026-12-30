// Um NewCodex de mentira para o hub: mostra onde abriu e o tamanho, repete o que se digita e usa a ligação de verdade.
// Linhas: "enviar <nome> | <texto>", "ligados", "env".
import { spawnSync } from 'node:child_process';
import { doAmbiente } from '../../src/hub/ligacao.mjs';

const hub = doAmbiente();
const diz = (t) => process.stdout.write(`${t}\r\n`);
const tamanho = () => diz(`tamanho ${process.stdout.columns}x${process.stdout.rows}`);
diz(`\x1b[1;35mNewCodex de mentira\x1b[0m em ${process.cwd()}`);
tamanho();
process.stdout.on('resize', tamanho);
hub.escuta();
setInterval(() => { const m = hub.pega(); if (m) diz(`\x1b[32mchegou:\x1b[0m ${m[0].text.replaceAll('\n', ' ')}`); }, 100);

let linha = '';
process.stdin.setRawMode(true);
process.stdin.setEncoding('utf8').on('data', async (d) => {
  for (const c of d) {
    if (c !== '\r') { linha += c; process.stdout.write(c); continue; }
    const [, para, texto] = linha.match(/^enviar (.+?) \| (.+)$/) ?? [];
    const era = linha;
    linha = '';
    diz('');
    try {
      if (para) { await hub.pede('envia', { para, texto }); diz('enviada'); }
      else if (era === 'ligados') diz(`ligados: ${(await (await hub.pede('ligados')).json()).map((l) => l.nome).join(', ') || 'ninguém'}`);
      else if (era === 'env') {
        const neto = spawnSync(process.execPath, ['-p', 'Object.keys(process.env).filter((k) => k.startsWith("NEWCODEX_HUB")).length'], { encoding: 'utf8' }).stdout.trim();
        diz(`env: ${process.env.NEWCODEX_HUB_CODIGO ?? 'sem codigo'}; neto viu ${neto}`);
      } else diz(`você disse ${era}`);
    } catch (e) { diz(`erro: ${e.message}`); }
  }
});
