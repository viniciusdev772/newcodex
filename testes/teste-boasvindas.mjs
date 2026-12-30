// Boas-vindas: idioma, conta e pronto. Sem terminal, navegador nem rede: a tela é falsa e o relógio é nosso.
import assert from 'node:assert/strict';
import { afterEach, test } from 'node:test';
import { idioma, usaIdioma } from '../src/idioma.mjs';
import { BoasVindas, logo } from '../src/tela/boasvindas.mjs';
import { larguraLinha } from '../src/tela/texto.mjs';

afterEach(() => usaIdioma('pt'));
const dorme = (ms = 1) => new Promise((r) => { setTimeout(r, ms); });
function monta(extra = {}, [colunas, linhas] = [100, 30]) {
  const feito = { salvos: [], abertos: [], copiados: [], prontos: 0 };
  let quem = null;
  let hora = 0;
  const b = new BoasVindas({
    salva: (c) => feito.salvos.push(c), prepara: async () => { feito.prontos++; }, tela: { colunas, linhas, desenha() {}, limpa() {} }, agora: () => hora, env: { NO_MOTION: '1' },
    entraChatGPT: async ({ avisa, abre }) => { const u = 'https://x/authorize?redirect_uri=http%3A%2F%2F127.0.0.1%3A1455%2Fcb'; avisa('frase', u); abre(u); await dorme(); quem = 'eu@x.com'; },
    entraOpenRouter: async () => { quem = 'OpenRouter'; }, quem: () => quem, abre: (u) => feito.abertos.push(u), copia: async (t) => { feito.copiados.push(t); }, ...extra,
  });
  return { b, feito, passa: (ms) => { hora += ms; }, ve: () => b.quadro(colunas, linhas).linhas.map((l) => l.map(([t]) => t).join('')).join('\n'), tecla: (...ts) => ts.forEach((t) => b.evento(t.length > 1 ? { tecla: t } : { texto: t })) };
}

test('do idioma à conversa: a tela troca de idioma na hora, conecta, prepara os modelos e segue', async () => {
  const { b, feito, ve, tecla } = monta();
  assert.match(ve(), /Boas-vindas ao NewCodex[\s\S]*▸ Português/);
  tecla('cima');
  assert.match(ve(), /Welcome to NewCodex[\s\S]*▸ English/);
  assert.deepEqual(feito.salvos, []); // só olhar não guarda
  tecla('enter');
  assert.deepEqual([feito.salvos, idioma()], [[{ idioma: 'en' }], 'en']);
  assert.match(ve(), /✓ Language[\s\S]*● Account[\s\S]*▸ ChatGPT/);
  tecla('enter');
  assert.match(ve(), /Waiting for you to authorize[\s\S]*https:\/\/x\/authorize/);
  tecla('a', 'c'); await dorme(10);
  assert.deepEqual([feito.abertos.length, feito.copiados.length], [2, 1]);
  assert.match(ve(), /All set\. Connected: eu@x\.com/);
  assert.equal(feito.prontos, 1); // a lista já vem vindo antes do Enter
  tecla('enter');
  assert.equal(await b.fim.promise, true);
  assert.equal(b.espera(), null); // nada fica se mexendo sem animação
});

test('falha, cancelamento e volta: nada trava, e a escolha continua onde estava', async () => {
  let vezes = 0;
  const { b, ve, tecla } = monta({
    entraChatGPT: ({ sinal }) => new Promise((_, erro) => { sinal.addEventListener('abort', () => erro(new Error('parou'))); }),
    entraOpenRouter: async () => { throw new Error('o servidor \x1b[31mcaiu'); },
    prepara: async () => { if (!vezes++) throw new Error('sem internet'); },
  });
  tecla('enter', 'enter'); await dorme();
  tecla('esc'); await dorme();
  assert.match(ve(), /▸ ChatGPT/);
  assert.doesNotMatch(ve(), /parou/); // foi você que cancelou: não é erro
  tecla('baixo', 'enter'); await dorme();
  assert.match(ve(), /▸ OpenRouter[\s\S]*|o servidor/);
  assert.match(ve(), /o servidor .*caiu/);
  assert.ok(!ve().includes('\x1b'));
  tecla('esc'); assert.match(ve(), /Em que idioma/);
  b.termina(); tecla('enter'); await dorme();
  assert.match(ve(), /sem internet/);
  tecla('enter');
  assert.equal(await b.fim.promise, true);
});

test('por SSH: não abre navegador na máquina errada; o OpenRouter pede o código e o ChatGPT explica o túnel', async () => {
  const env = { NO_MOTION: '1', SSH_CONNECTION: 'x' };
  let codigo;
  const a = monta({ env, entraOpenRouter: async ({ pedeCodigo }) => { codigo = await pedeCodigo('https://openrouter.ai/auth?x'); } });
  a.tecla('enter', 'baixo', 'enter'); await dorme();
  assert.match(a.ve(), /cole aqui o\s+código/);
  a.b.evento({ cola: ' abc\n1x ' }); a.tecla('volta', 'enter'); await dorme();
  assert.equal(codigo, 'abc1');
  const c = monta({ env, entraChatGPT: ({ avisa, abre, sinal }) => { const u = 'https://x/?redirect_uri=http%3A%2F%2F127.0.0.1%3A1455%2Fcb'; avisa('', u); abre(u); return new Promise((_, erro) => { sinal.addEventListener('abort', () => erro(sinal.reason)); }); } });
  c.tecla('enter', 'enter'); await dorme();
  assert.match(c.ve(), /ssh -L 1455:127\.0\.0\.1:1455/);
  assert.deepEqual(c.feito.abertos, []);
  c.tecla('ctrl+c');
  assert.equal(await c.b.fim.promise, false);
});

test('quem já tem conta passa direto do idioma para o fim; configuração que não grava avisa e não perde o passo', () => {
  const { ve, tecla } = monta({ quem: () => 'eu@x.com' });
  tecla('enter');
  assert.match(ve(), /Conectado: eu@x\.com/);
  const d = monta({ salva: () => { throw new Error('disco cheio'); } });
  d.tecla('enter');
  assert.match(d.ve(), /Em que idioma[\s\S]*disco cheio/);
});

test('cabe em qualquer janela, e as opções nunca somem', () => {
  for (const id of ['en', 'pt', 'es']) for (const [L, A] of [[24, 8], [40, 12], [60, 16], [80, 24], [200, 60]]) {
    usaIdioma(id);
    const { b } = monta({}, [L, A]);
    for (const etapa of ['idioma', 'conta']) {
      b.vai(etapa);
      const { linhas } = b.quadro(L, A);
      assert.ok(linhas.length <= A, `${id} ${etapa} ${L}x${A}: ${linhas.length}`);
      assert.equal(linhas.filter((l) => l.opcao !== undefined).length, etapa === 'conta' ? 4 : 3);
    }
  }
});

test('animação: o logo aparece, a saudação se escreve, e entre uma luz e outra a tela descansa', () => {
  const { b, passa, ve } = monta({ env: {} });
  assert.doesNotMatch(ve(), /Boas-vindas ao NewCodex/);
  assert.equal(b.espera(), 40);
  passa(1300);
  assert.match(ve(), /█▄ █[\s\S]*Boas-vindas ao NewCodex/);
  assert.ok(b.espera() > 3000); // parada: um quadro só, na próxima passada de luz
  assert.equal(logo(0).length, 2);
  assert.ok(logo(5, 5).every((l) => larguraLinha(l) === larguraLinha(logo(0)[0])));
});

test('Anthropic: a chave não aparece na tela; errada, a pessoa tenta de novo', async () => {
  const recebidas = [];
  let boa = null;
  const { b, feito, ve, tecla } = monta({ quem: () => boa, entraAnthropic: async (k) => { recebidas.push(k); if (k !== 'boa') throw new Error('recusou'); boa = 'Anthropic'; } });
  const escreve = async (k) => { b.evento({ cola: ` ${k}\n` }); assert.match(ve(), /›\s•+/); assert.ok(!ve().includes(k)); tecla('enter'); await dorme(5); };
  tecla('enter', 'cima', 'enter'); await dorme();
  assert.match(ve(), /Crie uma chave de API[\s\S]*platform\.claude\.com\/settings\/keys/);
  tecla('tab');
  assert.deepEqual(feito.abertos, ['https://platform.claude.com/settings/keys']);
  await escreve('chave-ruim');
  assert.match(ve(), /recusou[\s\S]*▸ Anthropic/);
  tecla('enter'); await dorme();
  await escreve('boa');
  assert.match(ve(), /Conectado: Anthropic/);
  assert.deepEqual(recebidas, ['chave-ruim', 'boa']);
  b.sai(false);
});

test('Claude: sem o Claude Code diz o que fazer; com ele, o modelo da assinatura fica escolhido', async () => {
  let erro = 'instale';
  let quem = null;
  const { feito, ve, tecla } = monta({ quem: () => quem, entraClaude: async () => { if (erro) throw new Error(erro); quem = 'Claude'; } });
  tecla('enter', 'baixo', 'baixo', 'enter'); await dorme();
  assert.match(ve(), /instale[\s\S]*▸ Claude/);
  erro = null;
  tecla('enter'); await dorme();
  assert.match(ve(), /Conectado: Claude/);
  assert.equal(feito.salvos.at(-1).modelo, 'claude-opus-5-6@plan');
});

test('mouse: clicar numa opção escolhe e confirma', () => {
  const { b, feito } = monta();
  b.desenha();
  const [y] = [...b.cliques].find(([, i]) => i === 2);
  b.evento({ mouse: 'aperta', x: 40, y });
  assert.deepEqual([feito.salvos, b.etapa], [[{ idioma: 'es' }], 'conta']);
  b.sai(false);
});
