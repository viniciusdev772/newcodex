// Um servidor de linguagem de mentira, para teste-lsp.mjs. Rodado sozinho (pelo node --test), não faz nada.
// A linguagem: "def nome" define, qualquer nome usa, e uma linha com "ERRO x" ou "AVISO x" tem esse problema. `node lsp-falso.mjs serve [opções]`:
// push (publica os erros em vez de responder), lento=ms (nos erros), recusa (initialize com erro), carrega=ms (diz que está lendo o projeto), filho (abre outro processo).
import { spawn } from 'node:child_process';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';

if (process.argv[2] === 'serve') serve(process.argv.slice(3));

function serve(opcoes) {
  const tem = (o) => opcoes.includes(o);
  const valor = (o) => Number(opcoes.find((x) => x.startsWith(`${o}=`))?.split('=')[1] ?? 0);
  const docs = new Map();
  let raiz;
  let resto = Buffer.alloc(0);
  const anota = (m) => fs.appendFileSync(process.env.LSP_FALSO_LOG, `${JSON.stringify(m)}\n`);
  const manda = (m) => { const b = Buffer.from(JSON.stringify({ jsonrpc: '2.0', ...m })); process.stdout.write(`Content-Length: ${b.length}\r\nContent-Type: application/vscode-jsonrpc; charset=utf-8\r\n\r\n`); process.stdout.write(b.subarray(0, 7)); process.stdout.write(b.subarray(7)); };
  const erros = (texto) => texto.split(/\r?\n/).flatMap((l, line) => [['ERRO', 1], ['AVISO', 2]].flatMap(([p, severity]) => { const i = l.indexOf(p); return i < 0 ? [] : [{ range: { start: { line, character: i }, end: { line, character: l.length } }, severity, code: 7, message: l.slice(i + p.length).trim() }]; }));
  const publica = (uri) => { const { version, text } = docs.get(uri) ?? {}; if (tem('push') && text !== undefined) setTimeout(() => manda({ method: 'textDocument/publishDiagnostics', params: { uri, version, diagnostics: erros(text) } }), valor('lento')); };
  const arquivos = (dir = raiz) => fs.readdirSync(dir, { withFileTypes: true }).flatMap((e) => (e.isDirectory() ? arquivos(path.join(dir, e.name)) : e.name.endsWith('.fk') ? [path.join(dir, e.name)] : []));
  const textoDe = (uri) => docs.get(uri)?.text ?? fs.readFileSync(fileURLToPath(uri), 'utf8');
  const NOME = /[\p{L}\d_]+/gu;
  const usos = (nome) => arquivos().map((f) => pathToFileURL(f).href).flatMap((uri) => textoDe(uri).split(/\r?\n/).flatMap((l, line) => [...l.matchAll(NOME)].filter((m) => m[0] === nome).map((m) => ({ uri, def: l.slice(0, m.index).endsWith('def '), range: { start: { line, character: m.index }, end: { line, character: m.index + nome.length } } }))));
  const nomeEm = ({ textDocument, position: p }) => [...textoDe(textDocument.uri).split(/\r?\n/)[p.line].matchAll(NOME)].find((m) => m.index <= p.character && p.character < m.index + m[0].length)?.[0];
  const lugar = ({ uri, range }) => ({ uri, range });
  const defs = (uri) => textoDe(uri).split(/\r?\n/).flatMap((l, line) => { const m = l.match(/def ([\p{L}\d_]+)/u); return m ? [{ name: m[1], kind: 12, range: { start: { line, character: m.index }, end: { line, character: l.length } }, selectionRange: { start: { line, character: m.index + 4 }, end: { line, character: m.index + 4 + m[1].length } } }] : []; });
  const responde = {
    initialize: (p) => {
      raiz = fileURLToPath(p.rootUri);
      if (tem('recusa')) throw new Error('falta o SDK');
      if (tem('filho')) fs.writeFileSync(`${process.env.LSP_FALSO_LOG}.filho`, String(spawn(process.execPath, ['-e', 'setInterval(() => {}, 1000)'], { stdio: 'ignore' }).pid));
      return { capabilities: { textDocumentSync: { openClose: true, change: 2, save: true }, definitionProvider: true, referencesProvider: true, hoverProvider: true, documentSymbolProvider: true, workspaceSymbolProvider: true, renameProvider: true, ...(!tem('push') && { diagnosticProvider: { interFileDependencies: true, workspaceDiagnostics: false } }) } };
    },
    shutdown: () => null,
    'textDocument/definition': (p) => usos(nomeEm(p)).filter((u) => u.def).map(lugar),
    'textDocument/references': (p) => { const n = nomeEm(p); if (n === 'morre') { fs.writeSync(2, 'acabou a memória\n'); process.exit(3); } return usos(n).map(lugar); },
    'textDocument/hover': (p) => ({ contents: { kind: 'plaintext', value: `def ${nomeEm(p)}` } }),
    'textDocument/documentSymbol': (p) => defs(p.textDocument.uri),
    'workspace/symbol': (p) => arquivos().map((f) => pathToFileURL(f).href).flatMap((uri) => defs(uri).filter((s) => s.name.includes(p.query)).map((s) => ({ name: s.name, kind: 12, location: { uri, range: s.range } }))),
    'textDocument/diagnostic': (p) => ({ kind: 'full', items: erros(textoDe(p.textDocument.uri)) }),
    'textDocument/rename': (p) => { const por = Object.groupBy(usos(nomeEm(p)), (u) => u.uri); return { changes: Object.fromEntries(Object.entries(por).map(([uri, us]) => [uri, us.map((u) => ({ range: u.range, newText: p.newName }))])) }; },
  };
  const avisa = {
    initialized: () => {
      manda({ id: 'c', method: 'workspace/configuration', params: { items: [{ section: 'falso.nivel' }, { section: 'nada' }] } });
      manda({ id: 'e', method: 'workspace/applyEdit', params: { edit: {} } });
      if (valor('carrega')) { manda({ method: '$/progress', params: { token: 1, value: { kind: 'begin', title: 'lendo' } } }); setTimeout(() => manda({ method: '$/progress', params: { token: 1, value: { kind: 'end' } } }), valor('carrega')); }
    },
    exit: () => process.exit(0),
    'textDocument/didOpen': ({ textDocument: d }) => { docs.set(d.uri, { version: d.version, text: d.text }); publica(d.uri); },
    'textDocument/didChange': ({ textDocument: { uri, version }, contentChanges }) => {
      const d = docs.get(uri);
      for (const { range, text } of contentChanges) {
        if (!range) { process.stderr.write('mudança sem trecho\n'); process.exit(4); }
        const inicio = (p) => { let i = 0; for (let n = 0; n < p.line; n++) i = d.text.indexOf('\n', i) + 1; return i + p.character; };
        d.text = d.text.slice(0, inicio(range.start)) + text + d.text.slice(inicio(range.end));
      }
      d.version = version;
      publica(uri);
    },
    'textDocument/didClose': ({ textDocument: { uri } }) => docs.delete(uri),
  };
  process.stdin.on('end', () => process.exit(0));
  process.stdin.on('data', (pedaco) => {
    resto = Buffer.concat([resto, pedaco]);
    for (;;) {
      const fim = resto.indexOf('\r\n\r\n');
      if (fim < 0) return;
      const n = Number(resto.toString('latin1', 0, fim).match(/Content-Length: (\d+)/)[1]);
      if (resto.length < fim + 4 + n) return;
      const m = JSON.parse(resto.toString('utf8', fim + 4, fim + 4 + n));
      resto = resto.subarray(fim + 4 + n);
      anota(m);
      if (m.method === undefined) continue;
      if (m.id === undefined) { avisa[m.method]?.(m.params); continue; }
      const vai = () => { try { manda({ id: m.id, result: responde[m.method](m.params) }); } catch (e) { manda({ id: m.id, error: { code: -32603, message: e.message } }); } };
      if (m.method === 'textDocument/diagnostic' && valor('lento')) setTimeout(vai, valor('lento')); else vai();
    }
  });
}
