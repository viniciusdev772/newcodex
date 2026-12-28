import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { test } from 'node:test';
import { FERRAMENTAS_SKILLS, carrega, catalogo, citadas, descobre, frontmatter } from '../src/ferramentas/skills.mjs';

const tmp = (t) => {
  const d = fs.mkdtempSync(path.join(os.tmpdir(), 'nc-skills-'));
  t.after(() => fs.rmSync(d, { recursive: true, force: true }));
  return d;
};
const poe = (base, rel, texto) => {
  const p = path.join(base, rel);
  fs.mkdirSync(path.dirname(p), { recursive: true });
  fs.writeFileSync(p, texto);
  return p;
};
const skill = (base, rel, extra = '', corpo = 'Faça.') => poe(base, `${rel}/SKILL.md`, `---\ndescription: desc de ${path.basename(rel)}\n${extra}---\n${corpo}\n`);

test('frontmatter: aspas, blocos, listas, comentários, CRLF, BOM e dois-pontos', () => {
  const { campos, corpo } = frontmatter('\uFEFF---\r\n# comentário\r\nname: a-b # nome\r\ndescription: Use when: x #1\r\nq: "diz \\"oi\\": # não é comentário"\r\ns: \'é d\'\'água\'\r\ndobrado: >-\r\n  um\r\n  dois\r\n\r\n  três\r\nliteral: |\r\n  um\r\n    dois\r\nlista:\r\n  - x\r\n  - "y z"\r\nfluxo: [a, \'b\']\r\nlonga: começa\r\n  e continua\r\nmetadata:\r\n  author: eu\r\nflag: true\r\n---\r\ncorpo\r\n');
  assert.equal(campos.name, 'a-b');
  assert.equal(campos.description, 'Use when: x');
  assert.equal(campos.q, 'diz "oi": # não é comentário');
  assert.equal(campos.s, "é d'água");
  assert.equal(campos.dobrado, 'um dois\ntrês');
  assert.equal(campos.literal, 'um\n  dois');
  assert.deepEqual(campos.lista, ['x', 'y z']);
  assert.deepEqual(campos.fluxo, ['a', 'b']);
  assert.equal(campos.longa, 'começa e continua');
  assert.equal(campos.metadata, undefined);
  assert.equal(campos.flag, 'true');
  assert.equal(corpo.trim(), 'corpo');
  assert.equal(frontmatter('---\nargument-hint: [arquivo] [formato]\n---\n').campos['argument-hint'], '[arquivo] [formato]');
  assert.throws(() => frontmatter('---\nname: x\n'), /não fecha/);
});

test('descoberta: precedência, raiz do repositório, pastas ignoradas, profundidade e marcas', (t) => {
  const base = tmp(t);
  const casa = path.join(base, 'casa');
  const repo = path.join(base, 'repo');
  const pasta = path.join(repo, 'sub');
  fs.mkdirSync(path.join(repo, '.git'), { recursive: true });
  fs.mkdirSync(pasta);
  skill(pasta, '.claude/skills/igual', '', 'da pasta atual');
  skill(repo, '.agents/skills/igual', '', 'da raiz');
  skill(repo, '.agents/skills/da-raiz');
  skill(base, '.agents/skills/acima-do-repo');
  skill(casa, '.agents/skills/igual');
  skill(casa, '.codex/skills/.system/interna');
  skill(casa, '.claude/skills/.trash/velha');
  skill(casa, '.newcodex/skills/a/b/funda');
  skill(casa, '.newcodex/skills/a/b/c/funda-demais');
  skill(casa, '.agents/skills/manual', 'disable-model-invocation: true\nargument-hint: [alvo]\n');
  skill(casa, '.agents/skills/so-modelo', 'user-invocable: false\n');
  skill(casa, '.agents/skills/codex-explicita');
  poe(casa, '.agents/skills/codex-explicita/agents/openai.yaml', 'policy:\n  allow_implicit_invocation: false\n');
  skill(casa, '.agents/skills/fora');
  poe(casa, '.agents/skills/sem-bloco/SKILL.md', '# Título\n\nPrimeiro parágrafo\nem duas linhas.\n\nSegundo.\n');
  poe(casa, '.agents/skills/quebrada/SKILL.md', '---\nname: quebrada\n');
  poe(casa, '.agents/skills/vazia/SKILL.md', '---\nname: vazia\n---\n');
  skill(casa, '.agents/skills/nome-ruim', 'name: Com Espaço\u001b[2J\n');
  skill(casa, '.agents/skills/grande', `metadata:\n  x: ${'y'.repeat(20_000)}\n`);

  const { skills, avisos } = descobre({ pasta, casa, desativadas: ['fora'] });
  const por = Object.fromEntries(skills.map((s) => [s.nome, s]));
  assert.deepEqual(Object.keys(por).sort(), ['codex-explicita', 'da-raiz', 'funda', 'grande', 'igual', 'manual', 'nome-ruim', 'sem-bloco', 'so-modelo']);
  assert.equal(por.igual.origem, 'projeto');
  assert.equal(por.igual.pasta, path.join(pasta, '.claude', 'skills', 'igual'));
  assert.equal(por.manual.modelo, false);
  assert.equal(por.manual.usuario, true);
  assert.equal(por.manual.dica, '[alvo]');
  assert.equal(por['so-modelo'].usuario, false);
  assert.equal(por['codex-explicita'].modelo, false);
  assert.equal(por['sem-bloco'].descricao, 'Primeiro parágrafo em duas linhas.');
  assert.equal(avisos.length, 3, avisos.join('\n'));
  assert.ok(avisos.every((a) => !a.includes('\u001b')));
});

test('junção é seguida e laço não trava', (t) => {
  const casa = tmp(t);
  const fora = tmp(t);
  skill(fora, 'ligada');
  const skills = path.join(casa, '.agents', 'skills');
  fs.mkdirSync(skills, { recursive: true });
  fs.symlinkSync(path.join(fora, 'ligada'), path.join(skills, 'ligada'), 'junction');
  fs.mkdirSync(path.join(skills, 'grupo'));
  for (const n of ['l1', 'l2', 'l3']) fs.symlinkSync(skills, path.join(skills, 'grupo', n), 'junction');
  fs.symlinkSync(path.join(fora, 'sumiu'), path.join(skills, 'morta'), 'junction');
  assert.deepEqual(descobre({ pasta: casa, casa }).skills.map((s) => s.nome), ['ligada']);
});

test('400 pastas descobertas rápido', (t) => {
  const casa = tmp(t);
  for (let i = 0; i < 400; i++) skill(casa, `.${['agents', 'codex', 'claude'][i % 3]}/skills/s${i}`, '', 'x\n'.repeat(3000));
  const tempos = [0, 1, 2].map(() => {
    const t0 = performance.now();
    assert.equal(descobre({ pasta: casa, casa }).skills.length, 400);
    return performance.now() - t0;
  });
  t.diagnostic(`ms: ${tempos.map(Math.round).join(', ')}`);
  assert.ok(Math.min(...tempos) < 300); // folga para máquina ocupada; a meta é 150
});

test('catálogo encurta por igual, depois só nomes, e conta o que ficou fora', () => {
  const s = Array.from({ length: 50 }, (_, i) => ({ nome: `skill-${i}`, descricao: i ? 'd'.repeat(500) : 'curta', modelo: true }));
  s.push({ nome: 'manual', descricao: 'x', modelo: false });
  const cheio = catalogo(s, 1e6);
  assert.equal(cheio.fora, 0);
  assert.ok(cheio.texto.includes('use_skill') && !cheio.texto.includes('manual'));
  const curto = catalogo(s, 8000);
  assert.ok(curto.texto.length <= 8000 && curto.fora === 0);
  assert.ok(curto.texto.includes('- skill-0: curta\n') && curto.texto.includes('- skill-49: ddd') && curto.texto.includes('…'));
  const nomes = catalogo(s, 1000);
  assert.ok(nomes.texto.length <= 1000 && nomes.fora === 0 && !nomes.texto.includes('ddd') && nomes.texto.includes('- skill-49'));
  const pouco = catalogo(s, 500);
  assert.ok(pouco.texto.length <= 500);
  assert.equal(pouco.fora, 50 - pouco.texto.match(/^- skill-/gm).length);
  assert.deepEqual(catalogo(s, 10), { texto: '', fora: 50 });
  assert.deepEqual(catalogo([]), { texto: '', fora: 0 });
});

test('carrega: argumentos, pasta, arquivos e comando não executado', (t) => {
  const casa = tmp(t);
  skill(casa, '.agents/skills/args', 'arguments: [issue, ramo]\n',
    'all=$ARGUMENTS um=$ARGUMENTS[1] zero=$0 nono=$9 i=$issue r=$ramo esc=\\$1.00 dir=${CLAUDE_SKILL_DIR} !`rm -rf x`');
  skill(casa, '.agents/skills/simples', '', 'sem marcador');
  skill(casa, '.agents/skills/nomeada', 'arguments: a b\n', '[$b]');
  for (let i = 0; i < 60; i++) poe(casa, `.agents/skills/simples/scripts/f${String(i).padStart(2, '0')}.py`, '');
  const { skills } = descobre({ pasta: casa, casa });
  const por = Object.fromEntries(skills.map((s) => [s.nome, s]));

  const r = carrega(por.args, '"a b" \'$0\'');
  assert.ok(r.includes(`all="a b" '$0' um=$0 zero=a b nono=$9 i=a b r=$0 esc=$1.00 dir=${por.args.pasta} !\`rm -rf x\``), r);
  assert.ok(r.includes('NOT run') && !r.includes('ARGUMENTS:') && !r.includes('description:'));
  assert.ok(r.includes(`Skill directory: ${por.args.pasta}`));
  const s = carrega(por.simples, "don't stop");
  assert.ok(s.includes('sem marcador\n\nARGUMENTS: don\'t stop'));
  assert.equal(s.match(/^- scripts\/f/gm).length, 50);
  assert.ok(s.includes('more files not listed') && !s.includes('- SKILL.md'));
  assert.ok(!carrega(por.simples).includes('ARGUMENTS'));
  assert.ok(carrega(por.nomeada, 'só-um').includes('[]\n'));
});

test('citadas e use_skill', (t) => {
  const casa = tmp(t);
  skill(casa, '.agents/skills/deploy', 'disable-model-invocation: true\n');
  skill(casa, '.agents/skills/revisa');
  skill(casa, '.agents/skills/oculta', 'user-invocable: false\n');
  const { skills } = descobre({ pasta: casa, casa });
  assert.deepEqual(citadas('use $revisa, depois $deploy. $revisa $HOME $PATH $1 $oculta $Revisa \\$deploy a$deploy', skills).map((s) => s.nome), ['revisa', 'deploy']);
  const { executa, mostra } = FERRAMENTAS_SKILLS.use_skill;
  assert.ok(executa({ name: '$revisa' }, { skills }).startsWith('<skill name="revisa">'));
  assert.throws(() => executa({ name: 'deploy' }, { skills }), /only be started by the user/);
  assert.throws(() => executa({ name: 'nada' }, { skills }), /unknown skill/);
  assert.equal(mostra({ name: 'revisa' }), 'usar skill revisa');
});
