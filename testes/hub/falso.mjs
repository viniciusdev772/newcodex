// Um NewCodex de mentira para o hub: mostra onde abriu e o tamanho, repete o que se digita e usa a ligação de verdade.
// Linhas: "enviar <nome> | <texto>", "abrir <nome> | <pasta>" (a tarefa é sempre a mesma), "terminar <resposta>", "parar <nome>", "fechar <nome>", "fundo", "ligados", "env".
import { spawnSync } from 'node:child_process';
import { randomUUID } from 'node:crypto';
import { doAmbiente } from '../../src/hub/ligacao.mjs';

const hub = doAmbiente();
const diz = (t) => process.stdout.write(`${t}\r\n`);
const tamanho = () => diz(`tamanho ${process.stdout.columns}x${process.stdout.rows}`);
diz(`\x1b[1;35mNewCodex de mentira\x1b[0m em ${process.cwd()}`);
if (process.argv[2]) diz(`opções ${process.argv.slice(2).join(' ')}`);
tamanho();
process.stdout.on('resize', tamanho);
hub.aoParar = (quem) => diz(`parado por ${quem}`);
hub.escuta();
setInterval(() => { hub.conta({ trabalhando: false }); const m = hub.pega(); if (m) diz(`\x1b[32mchegou:\x1b[0m ${m[0].text.replaceAll('\n', ' ')}`); }, 100);

let linha = '';
process.stdin.setRawMode(true);
process.stdin.setEncoding('utf8').on('data', async (d) => {
  for (const c of d) {
    if (c !== '\r') { linha += c; process.stdout.write(c); continue; }
    const [, verbo, para, texto] = linha.match(/^(enviar|abrir) (.+?) \| (.+)$/) ?? [];
    const era = linha;
    linha = '';
    diz('');
    try {
      if (verbo === 'abrir') diz(`abriu ${(await hub.abre({ nome: para, pasta: texto, tarefa: 'faça os testes', permissao: 'auto', modelo: 'gpt-6-luna', esforco: "low'; calc", fundo: { id: `hub-${randomUUID()}`, texto: 'a pessoa quer frete grátis' } })).nome}`);
      else if (era.startsWith('parar ')) { await hub.para(era.slice(6)); diz('parou'); }
      else if (era.startsWith('fechar ')) { await hub.fecha(era.slice(7)); diz('fechou'); }
      else if (era === 'fundo') diz(`fundo: ${hub.pegaFundo()} ${hub.idDoFundo?.length}`);
      else if (para) { await hub.envia(para, texto); diz('enviada'); }
      else if (era.startsWith('terminar ')) { await hub.terminou(era.slice(9)); diz('terminou'); }
      else if (era === 'ligados') diz(`ligados: ${(await (await hub.pede('ligados')).json()).ligados.map((l) => l.nome).join(', ') || 'ninguém'}`);
      else if (era === 'env') {
        const neto = spawnSync(process.execPath, ['-p', 'Object.keys(process.env).filter((k) => k.startsWith("NEWCODEX_HUB")).length'], { encoding: 'utf8' }).stdout.trim();
        diz(`env: ${process.env.NEWCODEX_HUB_CODIGO ?? 'sem codigo'}; neto viu ${neto}`);
      } else diz(`você disse ${era}`);
    } catch (e) { diz(`erro: ${e.message}`); }
  }
});
