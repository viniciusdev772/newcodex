// /github: o que o gh responde vira um menu, e cada escolha, um pedido ao agente ou um endereço. Nada sai para a rede.
import assert from 'node:assert/strict';
import { test } from 'node:test';
import '../src/agente/agente.mjs';
import { menuGitHub, resumoDoCi } from '../src/tela/github-tela.mjs';

test('o pior resultado do CI é o que aparece', () => {
  assert.equal(resumoDoCi([]), '');
  assert.equal(resumoDoCi([{ conclusion: 'SUCCESS' }, { state: 'SUCCESS' }]), 'CI passou');
  assert.equal(resumoDoCi([{ conclusion: 'SUCCESS' }, { conclusion: '', status: 'IN_PROGRESS' }]), 'CI rodando');
  assert.equal(resumoDoCi([{ conclusion: '' }, { conclusion: 'FAILURE' }]), 'CI falhou');
});

test('issue, PR e CI que falhou viram pedidos; com o agente ocupado, nada é enviado', async () => {
  const respostas = { repo: { nameWithOwner: 'eu/app', url: 'https://github.com/eu/app' }, issue: [{ number: 3, title: 'Quebra\x1b[31m ao abrir', author: { login: 'ana' } }], pr: [{ number: 7, title: 'Conserta', author: { login: 'bia' }, headRefName: 'x', isDraft: true, statusCheckRollup: [{ conclusion: 'FAILURE' }] }],
    run: [{ databaseId: 99, name: 'Testes', status: 'completed', conclusion: 'failure', displayTitle: 'c', url: 'https://github.com/eu/app/actions/runs/99' }] };
  const enviados = [];
  const abertos = [];
  let [menu, livre] = [null, true];
  const escolhe = (titulo, itens, i, fn) => { menu = { titulo, itens, fn }; };
  const t = { avisa() {}, poe() {}, envia: (x) => enviados.push(x), central: { abre: (u) => abertos.push(u) ?? true } };
  const abre = () => menuGitHub(t, escolhe, () => livre, async (o) => respostas[o]);
  const clica = (re) => menu.fn(menu.itens.find((x) => re.test(x.rotulo)).valor);
  await abre();
  assert.match(menu.titulo, /^eu\/app/);
  assert.ok(menu.itens.every((x) => !x.rotulo.includes('\x1b')));
  assert.match(menu.itens.find((x) => /PR #7/.test(x.rotulo)).detalhe, /bia · x · rascunho · CI falhou/);
  clica(/Issue #3/); clica(/resolver/);
  await abre(); clica(/PR #7/); clica(/revisar/);
  await abre(); clica(/CI · Testes/); clica(/consertar/);
  assert.deepEqual(enviados.map((x) => /#3 de eu\/app|#7 de eu\/app|execução 99/.test(x)), [true, true, true]);
  await abre(); clica(/PR #7/); clica(/navegador/);
  assert.deepEqual(abertos, ['https://github.com/eu/app/pull/7']);
  livre = false;
  await abre(); clica(/commit/);
  assert.equal(enviados.length, 3);
});

test('repositório com as issues desligadas ainda mostra o resto', async () => {
  let menu;
  await menuGitHub({ avisa() {}, poe() {} }, (titulo, itens) => { menu = itens; }, () => true, async (o) => { if (o === 'issue') throw new Error('disabled'); return o === 'repo' ? { nameWithOwner: 'a/b', url: 'u' } : []; });
  assert.equal(menu.length, 3);
});
