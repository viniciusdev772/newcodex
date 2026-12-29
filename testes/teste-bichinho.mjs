// /buddy: sempre o mesmo para a mesma pessoa, só reage a fatos, fala pouco, e a tela continua exata com ele.
import assert from 'node:assert/strict';
import { afterEach, mock, test } from 'node:test';
import { stripVTControlCharacters } from 'node:util';
import { usaIdioma } from '../src/idioma.mjs';
import { Conta } from '../src/agente/orcamento.mjs';
import { Bichinho, LARGO, cabe, nasce } from '../src/tela/bichinho.mjs';
import { Tela } from '../src/tela/tela.mjs';
import { largura } from '../src/tela/texto.mjs';
import { Tui } from '../src/tela/tui.mjs';

globalThis.WebSocket = undefined;
afterEach(() => { mock.timers.reset(); usaIdioma('pt'); });
const novo = (mais = {}) => { let agora = 0; const b = new Bichinho({ semente: 'eu', salvo: { ligado: true }, env: {}, agora: () => agora, ...mais }); b.passa = (ms) => { agora += ms; }; return b; };

test('a mesma semente dá o mesmo bichinho; todos os desenhos cabem', () => {
  assert.deepEqual(nasce('eu'), nasce('eu'));
  const especies = new Set();
  for (let i = 0; i < 200; i++) {
    const b = novo({ semente: `p${i}` });
    especies.add(b.especie);
    const l = b.linhas();
    b.fecha();
    assert.equal(l.length, 3);
    for (const x of l) assert.ok(largura(x) < LARGO && !x.includes('@') && /^[ -~]*$/.test(x), x);
    assert.ok(b.especieDita);
  }
  assert.equal(especies.size, 5);
});

test('desligado não reage; ligado, a cara muda sempre e a fala respeita o silêncio', () => {
  const b = novo({ salvo: undefined });
  b.reage('passou');
  assert.deepEqual([b.fala, b.humor], ['', 'normal']);
  b.liga(true);
  assert.equal(b.fala, 'Oi! Fico aqui no canto.');
  b.terminou([{ tom: 'ok' }, { tom: 'erro' }]);
  assert.deepEqual([b.humor, b.fala], ['falhou', 'Oi! Fico aqui no canto.']);
  b.passa(8000); assert.equal(b.fala, '');
  b.terminou([{ tom: 'ok' }]); assert.deepEqual([b.humor, b.fala], ['passou', '']);
  b.passa(95_000); b.terminou([]); assert.deepEqual([b.humor, b.fala], ['terminou', 'Pronto!']);
  b.liga(false); assert.deepEqual([b.fala, b.humor], ['', 'normal']);
});

test('nome: guardado, até 16 colunas, sem nada que mexa no terminal', () => {
  const b = novo({ salvo: { ligado: true, nome: 'Zé Grão' } });
  assert.deepEqual(b.salvo, { ligado: true, nome: 'Zé Grão' });
  for (const ruim of ['', 'x'.repeat(17), 'a\nb', '\x1b[2J']) assert.throws(() => b.batiza(ruim), /16/);
  assert.equal(novo({ salvo: { nome: '\x1b[2J' } }).nome, nasce('eu').nome);
});

test('parado: pisca devagar, e com NO_MOTION nenhum relógio anda', () => {
  mock.timers.enable({ apis: ['setTimeout'] });
  let quadros = 0;
  const b = novo({ mudou: () => { quadros++; b.linhas(); } });
  b.linhas();
  for (let i = 0; i < 600; i++) mock.timers.tick(100);
  assert.ok(quadros > 10 && quadros <= 24, `${quadros} desenhos num minuto`);
  b.fecha();
  quadros = 0;
  const quieto = novo({ env: { NO_MOTION: '1' }, mudou: () => { quadros++; } });
  quieto.linhas(); mock.timers.tick(60_000);
  assert.equal(quadros, 0);
});

test('pedido longo e limite perto avisam uma vez cada', () => {
  mock.timers.enable({ apis: ['setTimeout'] });
  const b = novo();
  const ditos = [];
  const reage = b.reage.bind(b);
  b.reage = (f) => { ditos.push(f); reage(f); };
  const gasto = { entrada: 0, cache: 0, saida: 0, dolares: 0 };
  const conta = new Conta(gasto, () => ({ tipo: 'tokens', valor: 1000 }));
  const a = b.acompanha(() => conta.perto);
  gasto.saida = 800; a.olha();
  gasto.saida = 860; a.olha(); a.olha();
  mock.timers.tick(20 * 60_000);
  assert.deepEqual([ditos, b.humor], [['limite', 'longo'], 'longo']);
  a.fim(); assert.equal(b.humor, 'normal');
  b.acompanha(() => false).fim(); mock.timers.tick(20 * 60_000);
  assert.equal(ditos.length, 2);
});

test('na tela: todo quadro continua exato, some em janela pequena, e nada entra na conversa enviada', () => {
  const salvos = [];
  for (const [columns, rows] of [[120, 30], [90, 20], [89, 30], [100, 12], [24, 8]]) for (const idioma of ['pt', 'en', 'es']) {
    usaIdioma(idioma);
    const t = new Tui({ lista: [], modelo: { slug: 'm1', esforcos: [] }, auto: false, salva: (c) => salvos.push(c) });
    t.tela = new Tela({ columns, rows, write() { return true; } });
    t.sessao = { id: 's', turnos: [], historico: [] };
    let quadro;
    t.tela.desenha = (l) => { quadro = l.map(stripVTControlCharacters); assert.equal(l.length, rows); quadro.forEach((x, i) => assert.equal(largura(x), columns, `linha ${i}: ${x}`)); };
    const ve = () => { t.desenha(); return quadro.join('\n'); };
    const antes = ve();
    t.menuBichinho('');
    const pe = t.bichinho.linhas()[2].trim();
    assert.equal(ve().includes(`${t.bichinho.nome}: `) && quadro.slice(-3).some((l) => l.includes(pe)), cabe(columns, rows));
    t.editor.define('x\n'.repeat(20)); ve(); t.editor.define('/'); ve(); t.editor.define('');
    t.poe('texto', 'linha\n'.repeat(80)); t.topo = 0; ve(); t.topo = null; // com "há mais abaixo"
    t.controle = new AbortController(); t.inicio = Date.now(); ve(); t.controle = null;
    t.menuBichinho('name Fulano'); assert.equal(salvos.at(-1).bichinho.nome, 'Fulano');
    t.menuBichinho('off'); t.blocos = []; t.recado = null;
    assert.equal(ve(), antes);
    assert.deepEqual([salvos.at(-1).bichinho.ligado, t.sessao.historico.length], [false, 0]);
    clearTimeout(t.agendado);
  }
});
