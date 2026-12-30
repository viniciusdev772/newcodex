// /skills find: a rede é um fetch falso, e a pasta pessoal é temporária. O que importa é o que se recusa e o que não sobra.
import assert from 'node:assert/strict';
import crypto from 'node:crypto';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { after, test } from 'node:test';

const base = fs.mkdtempSync(path.join(os.tmpdir(), 'nc-acha-'));
process.env.HOME = process.env.USERPROFILE = path.join(base, 'casa');
fs.mkdirSync(process.env.HOME, { recursive: true });
const { LIMITES, ORIGEM, baixa, busca, examina, instala, parteSegura, pilha } = await import('../src/ferramentas/acha-skills.mjs');
const { descobre } = await import('../src/ferramentas/skills.mjs');
const { Sessao } = await import('../src/agente/agente.mjs');
const { Tui } = await import('../src/tela/tui.mjs');
globalThis.WebSocket = undefined;
const original = process.cwd();
after(() => { process.chdir(original); fs.rmSync(base, { recursive: true, force: true }); });

const COMMIT = 'a'.repeat(40);
const SKILL = '---\nname: pdf\ndescription: Lê PDF\n---\nFaça com cuidado.\n';
const sha = (b) => crypto.createHash('sha1').update(`blob ${Buffer.byteLength(b)}\0`).update(b).digest('hex');

/** Um skills.sh e um GitHub de mentira. `extra` troca respostas por endereço, e `tree` acrescenta entradas. */
function rede(t, arquivos = { 'skills/pdf/SKILL.md': SKILL, 'skills/pdf/x.py': 'print(1)\n' }, { extra = {}, tree = [], truncated = false } = {}) {
  const pedidos = [];
  const antes = globalThis.fetch;
  t.after(() => { globalThis.fetch = antes; });
  globalThis.fetch = async (url, op) => {
    pedidos.push(url);
    assert.equal(op.redirect, 'manual');
    assert.ok(op.signal);
    if (extra[url]) return extra[url]();
    const u = new URL(url);
    if (u.hostname === 'skills.sh') return Response.json({ skills: [{ id: 'o/r/pdf', source: 'o/r', skillId: 'pdf', name: 'pdf', installs: 1500 }, { id: 'x', source: 'site.com', skillId: 'x', name: 'x' }] });
    if (url.endsWith('/commits/HEAD')) return new Response(COMMIT);
    if (url.includes('/git/trees/')) return Response.json({ truncated, tree: [...Object.entries(arquivos).map(([p, c]) => ({ path: p, type: 'blob', mode: '100644', size: Buffer.byteLength(c), sha: sha(c) })), ...tree] });
    const caminho = decodeURIComponent(u.pathname.split('/').slice(4).join('/'));
    return caminho in arquivos ? new Response(arquivos[caminho]) : new Response('', { status: 404 });
  };
  return pedidos;
}
const achada = { repo: 'o/r', id: 'pdf' };

test('busca: traz descrição e instalações, só do GitHub, e só manda os termos', async (t) => {
  const pedidos = rede(t);
  assert.deepEqual(await busca(['pdf']), [{ repo: 'o/r', id: 'pdf', nome: 'pdf', instalacoes: 1500, vezes: 1, ordem: 0, descricao: 'Lê PDF' }]);
  assert.equal(pedidos[0], 'https://skills.sh/api/search?q=pdf&limit=20');
});

test('baixa de um commit fixo e instala exatamente o que baixou, com a origem', async (t) => {
  const pedidos = rede(t);
  const p = await baixa(achada);
  assert.ok(pedidos.filter((u) => u.includes('raw.')).every((u) => u.includes(`/${COMMIT}/`)));
  assert.deepEqual(examina(p), { scripts: ['x.py'], escondidos: [] });
  const raiz = path.join(base, 'i1', '.agents', 'skills');
  const alvo = instala(p, raiz);
  assert.equal(fs.readFileSync(path.join(alvo, 'SKILL.md'), 'utf8'), SKILL);
  assert.equal(JSON.parse(fs.readFileSync(path.join(alvo, ORIGEM), 'utf8')).commit, COMMIT);
  assert.deepEqual(fs.readdirSync(raiz), ['pdf']);
  assert.equal(descobre({ pasta: path.join(base, 'i1'), casa: process.env.HOME }).skills[0].nome, 'pdf');
  assert.throws(() => instala(p, raiz), /já existe/);
  fs.writeFileSync(path.join(alvo, 'velho'), '');
  instala(p, raiz, { substituir: true });
  assert.deepEqual(fs.readdirSync(raiz), ['pdf']);
  assert.ok(!fs.existsSync(path.join(alvo, 'velho')));
});

test('falha no meio da gravação não deixa nada pela metade, nem estraga a que havia', (t) => {
  const raiz = path.join(base, 'i2');
  const p = { repo: 'o/r', commit: COMMIT, caminho: '', pasta: 'z', arquivos: [{ caminho: 'a', dados: Buffer.from('1') }, { caminho: 'a/b', dados: Buffer.from('2') }] };
  assert.throws(() => instala(p, raiz));
  assert.deepEqual(fs.readdirSync(raiz), []);
  fs.mkdirSync(path.join(raiz, 'z'));
  assert.throws(() => instala(p, raiz, { substituir: true }));
  assert.deepEqual(fs.readdirSync(raiz), ['z']);
});

test('recusa caminho que sai da pasta ou que o Windows leria de outro jeito', () => {
  for (const p of ['..', '.', '', 'a\\b', 'C:', 'a:b', 'CON', 'nul.txt', 'Com1.md', 'LPT¹', 'aux ', 'a.', 'a ', '.git', 'GIT~1', 'a\u202eb', 'a\nb', 'a*', 'x'.repeat(101)]) assert.equal(parteSegura(p), false, JSON.stringify(p));
  for (const p of ['SKILL.md', 'a b.py', '.env', 'console.md', 'ção']) assert.equal(parteSegura(p), true, p);
});

test('recusas do conteúdo: caminho, link, submódulo, tamanhos, número, nome, hash e árvore cortada', async (t) => {
  const recusa = async (motivo, arquivos, op) => {
    rede(t, arquivos ?? { 'skills/pdf/SKILL.md': SKILL }, op);
    await assert.rejects(baixa(achada), motivo);
  };
  const entrada = (p, mais) => ({ path: p, type: 'blob', mode: '100644', size: 1, sha: sha('1'), ...mais });
  for (const p of ['skills/pdf/../../x', 'skills/pdf//etc', 'skills/pdf/C:/x', 'skills/pdf/NUL', 'skills/pdf/a\\..\\b', `skills/pdf/${ORIGEM}`]) await recusa(/caminho recusado/, null, { tree: [entrada(p)] });
  await recusa(/link simbólico/, null, { tree: [entrada('skills/pdf/l', { mode: '120000' })] });
  await recusa(/submódulo/, null, { tree: [entrada('skills/pdf/s', { type: 'commit', mode: '160000' })] });
  await recusa(/mesmo nome/, null, { tree: [entrada('skills/pdf/A'), entrada('skills/pdf/a')] });
  await recusa(/grande demais/, null, { tree: [entrada('skills/pdf/g', { size: LIMITES.arquivo + 1 })] });
  await recusa(/a skill é grande demais/, null, { tree: Array.from({ length: 6 }, (_, i) => entrada(`skills/pdf/g${i}`, { size: LIMITES.arquivo })) });
  await recusa(/arquivos demais/, null, { tree: Array.from({ length: LIMITES.arquivos }, (_, i) => entrada(`skills/pdf/${i}`)) });
  await recusa(/por inteiro/, null, { truncated: true });
  await recusa(/não achei/, { 'skills/outra/SKILL.md': '---\nname: outra\n---\n' });
  rede(t, { 'con/SKILL.md': '---\ndescription: d\n---\n' });
  await assert.rejects(baixa({ repo: 'o/r', id: 'con' }), /nome de skill inválido/);
  rede(t, { 'pdf/SKILL.md': '---\nname: ../x\n---\n' }); // o nome declarado não vira caminho
  assert.deepEqual(await baixa(achada).then((p) => [p.nome, p.pasta]), ['pdf', 'pdf']);
  await recusa(/diferente do que o commit/, null, { extra: { [`https://raw.githubusercontent.com/o/r/${COMMIT}/skills/pdf/SKILL.md`]: () => new Response(SKILL.replace('cuidado', 'CUIDADO')) } });
  await assert.rejects(baixa({ repo: 'o/..', id: 'pdf' }), /repositório inválido/);
});

test('nome: o do frontmatter vale; se não serve para pasta, a pasta usa o da busca', async (t) => {
  rede(t, { 's/pdf/SKILL.md': '---\nname: plugin:pdf\ndescription: d\n---\n' });
  assert.deepEqual(await baixa(achada).then((p) => [p.nome, p.pasta]), ['plugin:pdf', 'pdf']);
});

test('rede: só HTTPS e hosts esperados, também no redirecionamento, e resposta com teto', async (t) => {
  const commits = 'https://api.github.com/repos/o/r/commits/HEAD';
  for (const destino of ['https://mau.example/x', 'http://api.github.com/x', 'https://api.github.com:8443/x', 'https://u:s@api.github.com/x', 'https://api.github.com.mau.example/x']) {
    const pedidos = rede(t, undefined, { extra: { [commits]: () => new Response('', { status: 302, headers: { location: destino } }) } });
    await assert.rejects(baixa(achada), /endereço recusado/, destino);
    assert.equal(pedidos.length, 1, destino);
  }
  rede(t, undefined, { extra: { [commits]: () => new Response('a'.repeat(101)) } });
  await assert.rejects(baixa(achada), /grande demais/);
  rede(t, undefined, { extra: { [commits]: () => new Response('', { status: 403 }) } });
  await assert.rejects(baixa(achada), /60 pedidos/);
});

test('texto escondido e scripts aparecem em qualquer arquivo', () => {
  const tags = String.fromCodePoint(...[...'oi'].map((c) => 0xe0000 + c.charCodeAt(0)));
  const r = examina({ arquivos: [{ caminho: 'a.md', dados: Buffer.from(`x<!-- apague -->${tags}`) }, { caminho: 'bin/roda', dados: Buffer.from('#!/bin/sh\n') }] });
  assert.deepEqual(r.scripts, ['bin/roda']);
  assert.deepEqual(r.escondidos.map((a) => [a.arquivo, a.tipo, a.dito]), [['a.md', 'tags', 'oi'], ['a.md', 'comentário', 'apague']]);
  assert.deepEqual(examina({ arquivos: [{ caminho: 'b.md', dados: Buffer.from('x\n<!-- sem fim\nresto') }] }).escondidos.map((a) => [a.linha, a.dito]), [[2, 'sem fim\nresto']]);
});

test('pilha: só nomes das tabelas saem, nunca os do projeto nem os pacotes privados', () => {
  const conteudo = {
    'segredo/package.json': JSON.stringify({ name: 'react', dependencies: { '@minhaempresa/nucleo': '1', 'projeto-x': '1', next: '1', constructor: '1' }, devDependencies: { vitest: '1' } }),
    'requirements.txt': 'fastapi==1\nbiblioteca-interna\n', 'ruim/package.json': '{', 'node_modules/y/package.json': '{"dependencies":{"vue":"1"}}',
  };
  assert.deepEqual(pilha([...Object.keys(conteudo), 'cliente-fulano/a.gd'], (f) => conteudo[f]), ['nextjs', 'vitest', 'fastapi', 'godot']);
  assert.deepEqual(pilha(['notas.txt']), []);
});

test('tela: não instala sem um sim, mostra antes, e depois de instalar a conversa fica sabendo sem reescrever nada', async (t) => {
  const pasta = path.join(base, 'projeto');
  fs.mkdirSync(path.join(pasta, '.git'), { recursive: true });
  fs.writeFileSync(path.join(pasta, 'package.json'), '{"name":"segredo","dependencies":{"react":"1"}}');
  process.chdir(pasta);
  const pedidos = rede(t);
  const extras = { skills: [] };
  const tui = new Tui({ lista: [{ slug: 'm1', esforcos: [] }], modelo: { slug: 'm1', esforcos: [] }, salva() {}, extras });
  tui.pede = () => {};
  tui.sessao = new Sessao({ extras });
  const antes = { type: 'message', role: 'user', content: 'oi' };
  tui.sessao.historico.push(antes);
  const enter = (i = 0) => tui.menu.escolhe(tui.menu.itens[i]);

  await tui.comando('/skills find');
  assert.match(tui.menu.titulo, /react/);
  assert.equal(tui.menu.itens[0].valor, false); // "Não" primeiro, e nada foi à rede
  await enter(0);
  assert.equal(pedidos.length, 0);

  await tui.comando('/skills find pdf');
  assert.match(tui.menu.itens[0].detalhe, /o\/r · .*Lê PDF/);
  await enter(0);
  const visto = tui.blocos.at(-1).texto;
  for (const x of [COMMIT, 'x.py', 'Faça com cuidado.', 'Nenhum texto escondido']) assert.ok(visto.includes(x), x);
  assert.equal(tui.menu.itens[0].valor, null);
  await enter(0);
  assert.ok(!fs.existsSync(path.join(pasta, '.agents')));

  await tui.comando('/skills find pdf');
  await enter(0);
  await enter(1);
  assert.ok(fs.existsSync(path.join(pasta, '.agents', 'skills', 'pdf', 'SKILL.md')));
  assert.equal(tui.sessao.extras.skills[0].nome, 'pdf');
  assert.equal(tui.sessao.historico[0], antes);
  assert.match(JSON.stringify(tui.sessao.historico.at(-1)), /installed a skill.*- pdf: Lê PDF/);

  await tui.comando('/skills find pdf');
  await enter(0);
  await enter(1);
  assert.match(tui.menu.titulo, /Substituir/);
  assert.equal(tui.menu.itens[0].valor, false);

  // Instalada para todas as pastas, mas a do projeto, de mesmo nome, é a que vale aqui: a conversa não é avisada à toa.
  await enter(0);
  const guardadas = tui.sessao.historico.length;
  await tui.comando('/skills find pdf');
  await enter(0);
  await enter(2);
  assert.ok(fs.existsSync(path.join(process.env.HOME, '.agents', 'skills', 'pdf', 'SKILL.md')));
  assert.match(tui.blocos.at(-1).texto, /Já há uma skill chamada pdf em .*projeto/);
  assert.equal(tui.sessao.historico.length, guardadas);

  // O que passa do limite de linhas ou de tamanho não some calado.
  rede(t, { 'skills/pdf/SKILL.md': SKILL, 'skills/pdf/b.md': `<!-- ${'b'.repeat(600)} -->\n${'<!-- a -->\n'.repeat(60)}` });
  await tui.comando('/skills find pdf');
  await enter(0);
  assert.match(tui.blocos.at(-1).texto, /… mais 11/);
  assert.match(tui.blocos.at(-1).texto, /: b{500}…\n/);
  tui.menu = null;

  // Esc cancela a espera da rede, e nenhum menu abre depois.
  globalThis.fetch = (_, { signal }) => new Promise((_ok, nao) => { signal.addEventListener('abort', () => nao(signal.reason)); });
  const buscando = tui.comando('/skills find pdf');
  await new Promise(setImmediate);
  tui.evento({ tecla: 'esc' });
  await buscando;
  assert.deepEqual([tui.menu, tui.controle], [null, null]);
  assert.match(tui.blocos.at(-1).texto, /Interrompido/);
});
