// A CLI e o app Android têm sempre os mesmos recursos. Comando ou ferramenta que entra num lado e não no outro falha aqui, a não ser que a plataforma
// impeça: aí ele entra na lista abaixo com o motivo, e no android/README.md.
import assert from 'node:assert/strict';
import { test } from 'node:test';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';

process.env.USERPROFILE = process.env.HOME = fs.mkdtempSync(path.join(os.tmpdir(), 'newcodex-par-'));
await import('../src/agente/agente.mjs'); // junta as ferramentas
const { FERRAMENTAS } = await import('../src/ferramentas/ferramentas.mjs');
const { COMANDOS } = await import('../src/tela/comandos.mjs');

const SO_NA_CLI = {
  exit: 'quem fecha o app é o Android', images: 'desenhar imagens no terminal', panel: 'o painel ao lado, que é do terminal', window: 'um app não controla a janela de outro',
};
const SO_NO_APP = {
  agents: 'na CLI é /agent', background: 'as licenças do Android para trabalhar com a tela apagada', files: 'o explorador de arquivos do app', linux: 'o Linux dentro do app', phone: 'usar os outros apps do celular (no Windows, é /window)',
  'review with': 'na CLI é /review with', setup: 'na CLI é newcodex setup', terminal: 'na CLI, o terminal é onde ela está',
};
const FERRAMENTAS_SO_DA_CLI = { use_window: 'um app não controla a janela de outro', screen: 'a janela do /window', hub: 'o hub é do computador' };

const tela = fs.readFileSync(path.join(import.meta.dirname, '../android/app/src/main/kotlin/dev/newcodex/app/TelaConversa.kt'), 'utf8');
const lista = tela.slice(tela.indexOf('private val COMANDOS = listOf('));
const doApp = [...lista.slice(0, lista.indexOf('\n@Composable')).matchAll(/"([a-z][a-z -]*)" to R\.string/g)].map((m) => m[1]);
const daCli = COMANDOS().map(([c]) => c.slice(1));

test('todo comando da CLI existe no app, e o contrário', () => {
  assert.ok(doApp.length > 50 && daCli.length > 50);
  assert.deepEqual(daCli.filter((c) => !doApp.includes(c)).sort(), Object.keys(SO_NA_CLI).sort());
  assert.deepEqual(doApp.filter((c) => !daCli.includes(c)).sort(), Object.keys(SO_NO_APP).sort());
});

test('toda ferramenta do agente na CLI existe no app', () => {
  const exporta = fs.readFileSync(path.join(import.meta.dirname, '../android/exporta.mjs'), 'utf8');
  const leva = new Set([...exporta.slice(exporta.indexOf('const NOMES'), exporta.indexOf('const RARAS')).matchAll(/'(\w+)'/g), ...exporta.matchAll(/^ {2}(\w+): \{.*descricao:/gm)].map((m) => m[1]));
  assert.deepEqual(Object.keys(FERRAMENTAS).filter((n) => !leva.has(n)).sort(), Object.keys(FERRAMENTAS_SO_DA_CLI).sort());
});
