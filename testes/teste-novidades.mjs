// O que o app Android lê para se atualizar (android/novidades.mjs).
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { test } from 'node:test';
import { dispensa, monta, notas, resume, texto, titulos } from '../android/novidades.mjs';

const textos = { pt: '- novo', en: '- new', es: '- nuevo' };
const responde = (conteudo, ok = true) => { const f = async (url, o) => { f.pedido = { url, ...o, corpo: JSON.parse(o.body) }; return { ok, status: ok ? 200 : 402, json: async () => ({ choices: [{ message: { content: conteudo } }] }) }; }; return f; };

test('resumo: nas três línguas, e o diff grande é cortado com aviso', async () => {
  const pede = responde(JSON.stringify({ ...textos, pt: ' - novo\n' }));
  assert.deepEqual(await resume({ commits: 'Android: tela nova', diff: 'x'.repeat(300_000) }, { chave: 'k', pede }), textos);
  const { corpo, headers } = pede.pedido;
  assert.equal(headers.authorization, 'Bearer k');
  assert.match(corpo.messages[1].content, /Android: tela nova[\s\S]*The diff was cut here/);
  assert.ok(corpo.messages[1].content.length < 201_000);
  assert.deepEqual(corpo.response_format.json_schema.schema.required, ['pt', 'en', 'es']);
});
test('resumo que falta uma língua, não é JSON ou foi recusado é erro, e nunca vai pela metade', async () => {
  for (const pede of [responde('{"pt":"a","en":"b"}'), responde('oi'), responde('', false)]) await assert.rejects(resume({ commits: '', diff: '' }, { chave: 'k', pede }));
});
test('as novidades se acumulam, e publicar de novo a mesma versão não a repete', () => {
  const a = monta({ versionCode: 10, versionName: '1.0.0', apk: 'a.apk', sha256: 's' }, { data: 'd', ia: true, textos }, null);
  const b = monta({ versionCode: 12, versionName: '1.1.0', apk: 'b.apk', sha256: 't' }, { data: 'e', ia: false, textos: titulos(['um', 'dois']) }, a);
  assert.deepEqual(b.novidades.map((n) => n.versionCode), [12, 10]);
  assert.equal(b.novidades[0].textos.es, '- um\n- dois');
  assert.deepEqual(monta({ versionCode: 12, versionName: '1.1.0' }, { textos }, b).novidades.map((n) => n.versionCode), [12, 10]);
  assert.match(notas(a), /Resumo feito por IA/); assert.match(notas(b), /sem resumo por IA/);
});
test('não publica por cima do mais novo, nem um APK igual', () => {
  const a = { versionCode: 10, conteudo: 'x' };
  assert.equal(dispensa({ versionCode: 11, conteudo: 'y' }, a), null);
  assert.equal(dispensa({ versionCode: 11, conteudo: 'y' }, null), null);
  assert.equal(dispensa(a, a), null); // tentar de novo a mesma
  assert.ok(dispensa({ versionCode: 9, conteudo: 'y' }, a));
  assert.ok(dispensa({ versionCode: 11, conteudo: 'x' }, a));
});
test('todo resumo escrito à mão tem as três línguas, e a versão do app tem o dela', () => {
  const pasta = new URL('../android/resumos/', import.meta.url); const l = fs.readdirSync(pasta);
  for (const n of l) assert.ok(texto(fs.readFileSync(new URL(n, pasta), 'utf8')).pt, n);
  const versao = fs.readFileSync(new URL('../android/app/build.gradle.kts', import.meta.url), 'utf8').match(/versionName = "([^"]+)"/)[1];
  assert.ok(l.includes(`${versao}.json`), `falta android/resumos/${versao}.json`);
});

test('o ajudante do app só é publicado de novo quando a versão dele sobe', async () => {
  const { monta: montaMaos } = await import('../android/maos/publica.mjs');
  const gradle = fs.readFileSync(path.join(import.meta.dirname, '../android/maos/build.gradle.kts'), 'utf8');
  const v = montaMaos(gradle, Buffer.from('apk'), null);
  assert.ok(v.versionCode >= 1 && v.sha256.length === 64 && v.tamanho === 3 && v.apk === `newcodex-maos-${v.versionName}-${v.versionCode}.apk`);
  assert.equal(montaMaos(gradle, Buffer.from('outro'), v), null);
  assert.ok(montaMaos(gradle, Buffer.from('apk'), { versionCode: v.versionCode - 1 }));
});
