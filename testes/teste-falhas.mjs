// /errors e /news: o que fica guardado de um erro, sem segredo, e o que mudou em cada versão.
import assert from 'node:assert/strict';
import { after, test } from 'node:test';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';

const raiz = fs.realpathSync.native(fs.mkdtempSync(path.join(os.tmpdir(), 'newcodex-falhas-')));
process.env.USERPROFILE = process.env.HOME = raiz;
after(() => fs.rmSync(raiz, { recursive: true, force: true, maxRetries: 10, retryDelay: 300 }));
await import('../src/agente/agente.mjs');
const { anota, apagaFalhas, falhas, relatorio } = await import('../src/falhas.mjs');
const { novidades } = await import('../src/novidades.mjs');
const { IDIOMAS, usaIdioma } = await import('../src/idioma.mjs');
const { VERSAO } = await import('../src/versao.mjs');

test('o mesmo erro no mesmo lugar é um registro só; defeito nosso vem antes do que já se explica', () => {
  const quebra = () => { try { null.x; } catch (e) { return e; } };
  for (let i = 0; i < 3; i++) anota(quebra());
  const rede = new Error('sem resposta da rede');
  anota(rede); anota(rede); // passou por dois catch
  anota(new Error('caiu de vez'), 'fechou');
  anota(new DOMException('parou', 'AbortError'));
  anota('texto');
  assert.deepEqual(falhas().map((f) => [f.tipo, f.erro, f.vezes]), [['fechou', 'Error', 1], ['inesperado', 'TypeError', 3], ['previsto', 'Error', 1]]);
  assert.ok(falhas().every((f) => f.versao === VERSAO && f.primeira <= f.ultima));
});

test('o relatório não leva chave, e a cerca aguenta crase na mensagem', () => {
  apagaFalhas();
  anota(new Error('chave sk-abcdefghijklmnop e ghp_abcdefghijklmnopqrst em ```js'));
  const r = relatorio();
  assert.ok(!/abcdefghijkl/.test(r) && r.includes('<SECRET>'), r);
  assert.match(r, /^# NewCodex: 1 recorded errors/);
  assert.match(r, /\n````\nchave/);
  apagaFalhas();
  assert.deepEqual(falhas(), []);
});

test('arquivo estragado não impede de anotar o próximo', () => {
  fs.writeFileSync(path.join(raiz, '.newcodex/falhas.json'), '{"x":');
  anota(new Error('depois do estrago'));
  assert.ok(falhas().length <= 1); // e não lançou
});

test('novidades: a versão do pacote tem a dela, nas três línguas, e só vêm as de depois', () => {
  const todas = JSON.parse(fs.readFileSync(new URL('../src/novidades.json', import.meta.url), 'utf8'));
  assert.ok(todas[VERSAO], `falta ${VERSAO} em src/novidades.json`);
  for (const [v, t] of Object.entries(todas)) for (const l of Object.keys(IDIOMAS)) assert.ok(t[l]?.trim() && t[l].length < 3000, `${v} em ${l}`);
  assert.ok(novidades('0.33.0 (abc1234)').includes('**0.34.0**'));
  assert.ok(!novidades('0.34.0').includes('**0.34.0**\n'));
  assert.equal(novidades(VERSAO), '');
  const ordem = [...novidades().matchAll(/^\*\*(\d+\.\d+\.\d+)\*\*$/gm)].map(([, v]) => v);
  assert.deepEqual(ordem, Object.keys(todas).sort((a, b) => b.localeCompare(a, 'en', { numeric: true })));
  try { usaIdioma('es'); assert.match(novidades(), /Nuevo/); } finally { usaIdioma('pt'); }
});
