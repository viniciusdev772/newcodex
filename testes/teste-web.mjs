// web_fetch, check_page e as imagens pelo OpenRouter. O único servidor é um desta máquina: nada sai para a rede.
import assert from 'node:assert/strict';
import { after, test } from 'node:test';
import fs from 'node:fs';
import http from 'node:http';
import os from 'node:os';
import path from 'node:path';
import { gzipSync } from 'node:zlib';

const raiz = fs.realpathSync.native(fs.mkdtempSync(path.join(os.tmpdir(), 'newcodex-web-')));
const casaDeVerdade = process.env.USERPROFILE;
process.env.USERPROFILE = process.env.HOME = path.join(raiz, 'casa');
fs.mkdirSync(path.join(raiz, 'casa/.newcodex'), { recursive: true });
fs.writeFileSync(path.join(raiz, 'casa/.newcodex/openrouter.json'), '{"key":"chave-falsa"}');
const daqui = process.cwd();
after(() => { process.chdir(daqui); fs.rmSync(raiz, { recursive: true, force: true, maxRetries: 10, retryDelay: 300 }); });
process.chdir(raiz);
await import('../src/agente/agente.mjs');
const { FERRAMENTAS_WEB, emTexto, le, publico } = await import('../src/ferramentas/web.mjs');
const { FERRAMENTAS_IMAGEM, gerador } = await import('../src/ferramentas/imagem.mjs');
const { temNavegador } = await import('../src/ferramentas/navegador.mjs');

test('HTML vira texto: títulos, itens, links e símbolos; script e comentário ficam de fora', () => {
  const html = '<head><title>x</title></head><!-- some --><script>if (a < b) x()</script><h2>Oi &amp; tchau</h2><ul><li>um<li><a class="k" href="https://a.b/c">dois</a></ul><td>c1</td><td>c2</td> &#233; &#x41; &nada; 1 < 2';
  assert.equal(emTexto(html), '## Oi & tchau\n- um\n- dois (https://a.b/c)\nc1 | c2 | é A &nada; 1');
});

test('só endereço público, escrito de qualquer jeito', async () => {
  for (const ip of ['8.8.8.8', '2606:4700::1111']) assert.ok(publico(ip), ip);
  for (const ip of ['127.0.0.1', '10.1.2.3', '192.168.0.1', '172.20.0.1', '169.254.169.254', '100.64.0.1', '0.0.0.0', '::1', '::', 'fe80::1', 'fd00::1', '::ffff:10.0.0.1']) assert.ok(!publico(ip), ip);
  for (const url of ['http://127.0.0.1:1/', 'http://localhost:1/', 'http://[::1]:1/', 'http://2130706433:1/']) await assert.rejects(le({ url }), /is not a public address/, url);
  for (const url of ['file:///etc/passwd', 'nada', 'http://a:b@exemplo.com/']) await assert.rejects(le({ url }), /invalid address/, url);
});

test('segue redirecionamento, descompacta, lê aos pedaços e recusa o que não é texto', async () => {
  const s = http.createServer((q, r) => {
    if (q.url === '/vai') return r.writeHead(302, { location: '/pagina' }).end();
    if (q.url === '/volta') return r.writeHead(302, { location: '/volta' }).end();
    if (q.url === '/foto') return r.writeHead(200, { 'content-type': 'image/png' }).end('x');
    if (q.url === '/latin') return r.writeHead(200, { 'content-type': 'text/plain; charset=iso-8859-1' }).end(Buffer.from('ação', 'latin1'));
    return r.writeHead(200, { 'content-type': 'text/html', 'content-encoding': 'gzip' }).end(gzipSync(`<p>${'a'.repeat(40_000)}fim`));
  });
  await new Promise((ok) => s.listen(0, '127.0.0.1', ok));
  const base = `http://127.0.0.1:${s.address().port}`;
  const abre = (url, offset) => le({ url: base + url, offset }, { local: true });
  try {
    const um = await abre('/vai');
    assert.ok(um.startsWith(`[HTTP 200 ${base}/pagina]\naaa`));
    assert.match(um, /\[characters 0-30000 of 40003; continue with offset 30000\]$/);
    assert.match(await abre('/pagina', 30_000), /\na{10000}fim$/);
    assert.match(await abre('/latin'), /\nação$/);
    await assert.rejects(abre('/foto'), /not text: image\/png/);
    await assert.rejects(abre('/volta'), /more than 5 redirects/);
  } finally { s.close(); }
});

test('o "sempre" do web_fetch vale para um site só, e quem só lê arquivos não muda nada', () => {
  const { web_fetch: w, check_page: c } = FERRAMENTAS_WEB;
  assert.notEqual(w.chave({ url: 'https://a.com/x' }), w.chave({ url: 'https://b.com/x' }));
  assert.equal(w.chave({ url: 'https://a.com/x' }), w.chave({ url: 'https://a.com/y' }));
  assert.ok(w.soRoda && c.soRoda && !w.le && !c.le); // pergunta, sem contar como mudança
  assert.deepEqual([c.caminhos({ path: 'a.html?x=1' }), c.caminhos({ path: 'http://localhost:5173' })], [['a.html'], []]);
});

test('check_page: imagem, erro do console e o que o script devolveu', { skip: !temNavegador() }, async () => {
  fs.writeFileSync('index.html', '<!doctype html><meta name="viewport" content="width=device-width"><h1 id="a">oi</h1><script>console.error("ruim")</script>');
  // Com a rede liberada, o Chrome do Windows não abre numa pasta pessoal que não é a de um usuário. O perfil dele é temporário de todo jeito.
  const falsa = process.env.USERPROFILE;
  if (casaDeVerdade) process.env.USERPROFILE = casaDeVerdade;
  let r;
  try {
    r = await FERRAMENTAS_WEB.check_page.executa({ path: 'index.html', wait_ms: 100, mobile: true, script: 'document.querySelector("#a").textContent = "tchau"; return [innerWidth, await Promise.resolve(7), document.body.innerText.trim()]' }, {});
  } finally { process.env.USERPROFILE = falsa; }
  assert.match(r[0].text, /^Opened index\.html at 412x892/);
  assert.match(r[0].text, /\[412,7,"tchau"\]/);
  assert.match(r[0].text, /Console errors[\s\S]*ruim/);
  assert.equal(r.at(-1).type, 'input_image');
  await assert.rejects(FERRAMENTAS_WEB.check_page.executa({ path: 'https://example.com' }, {}), /localhost/);
});

test('imagem pelo OpenRouter: diz que é paga antes, grava o PNG e soma o custo', async () => {
  const png = Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNk+M9QDwADhgGAWjR9awAAAABJRU5ErkJggg==', 'base64');
  const { fetch } = globalThis;
  const pedidos = [];
  Object.assign(gerador, { quem: 'openrouter', modelo: undefined });
  const sessao = { gasto: { dolares: 1 } };
  try {
    globalThis.fetch = async (url, o) => { pedidos.push({ url, corpo: JSON.parse(o.body), chave: o.headers.authorization }); return Response.json({ data: [{ b64_json: png.toString('base64') }], usage: { cost: 0.04 } }); };
    assert.match(FERRAMENTAS_IMAGEM.generate_image.mostra({ path: 'a.png', prompt: 'um gato' }), /OpenRouter \(openai\/gpt-image-2\.6-flare\), pago por imagem\num gato$/);
    fs.writeFileSync('ref.png', png);
    await FERRAMENTAS_IMAGEM.generate_image.executa({ path: 'img/a.png', prompt: 'um gato', references: ['ref.png'] }, { sessao });
    assert.deepEqual(fs.readFileSync('img/a.png'), png);
    assert.equal(sessao.gasto.dolares, 1.04);
    const [{ url, corpo, chave }] = pedidos;
    assert.deepEqual([url, chave, corpo.model, corpo.output_format], ['https://openrouter.ai/api/v1/images', 'Bearer chave-falsa', 'openai/gpt-image-2.6-flare', 'png']);
    assert.match(corpo.input_references[0].image_url.url, /^data:image\/png;base64,/);
    await assert.rejects(FERRAMENTAS_IMAGEM.generate_image.executa({ path: 'img/a.png', prompt: 'x' }, {}), /already exists/);
    globalThis.fetch = async () => Response.json({ data: [] });
    await assert.rejects(FERRAMENTAS_IMAGEM.generate_image.executa({ path: 'b.png', prompt: 'x' }, {}), /without an image/);
    assert.ok(!fs.existsSync('b.png'));
  } finally { globalThis.fetch = fetch; gerador.quem = undefined; }
});
