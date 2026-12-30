// Monta o dist/newcodex.exe: o node.exe que roda este script, o pacote e as dependências de produção num zip embutido no lançador (portatil.cs).
import { execFileSync } from 'node:child_process';
import { createHash } from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';

const RAIZ = path.dirname(import.meta.dirname);
const WINDOWS = process.env.SystemRoot ?? 'C:\\Windows';
export const CSC = path.join(WINDOWS, 'Microsoft.NET', 'Framework64', 'v4.0.30319', 'csc.exe');
export const TAR = path.join(WINDOWS, 'System32', 'tar.exe'); // o bsdtar do Windows faz zip; o do Git Bash, não

/** O que entra no pacote: o campo files, package.json, LICENSE e as pastas das dependências de produção, pelo lock. */
export function itensDoPacote(pacote, lock, existe = fs.existsSync) {
  const deps = Object.entries(lock.packages).filter(([pasta, p]) => {
    if (!pasta || p.dev) return false;
    if (existe(path.join(RAIZ, pasta))) return true;
    if (p.optional || p.devOptional) return false; // opcional de outro sistema
    throw new Error(`Falta ${pasta}: rode "npm ci --ignore-scripts" antes.`);
  }).map(([pasta]) => pasta);
  // Uma dependência dentro de outra já vai com ela.
  return [...pacote.files, 'package.json', 'LICENSE', ...deps.filter((d) => !deps.some((mae) => d.startsWith(`${mae}/`)))];
}

/** Compila o lançador com o zip e o nome da pasta de extração. */
export function compila(zip, id, saida) {
  const nome = `${saida}.id`;
  fs.writeFileSync(nome, id);
  try {
    execFileSync(CSC, ['/nologo', '/optimize+', '/codepage:65001', '/r:System.IO.Compression.dll', '/r:System.IO.Compression.FileSystem.dll',
      `/resource:${zip},pacote`, `/resource:${nome},id`, `/out:${saida}`, path.join(import.meta.dirname, 'portatil.cs')], { stdio: 'inherit' });
  } finally { fs.rmSync(nome, { force: true }); }
}

/** A licença do Node vai junto com o node.exe. O instalador .msi não a põe na pasta: aí ela vem da tag desta versão. */
async function licencaDoNode() {
  const aoLado = path.join(path.dirname(process.execPath), 'LICENSE');
  if (fs.existsSync(aoLado)) return fs.readFileSync(aoLado);
  const r = await fetch(`https://raw.githubusercontent.com/nodejs/node/${process.version}/LICENSE`);
  if (!r.ok) throw new Error(`Não consegui baixar a licença do Node (${r.status}).`);
  return Buffer.from(await r.arrayBuffer());
}

async function monta() {
  if (process.platform !== 'win32') throw new Error('O .exe portátil só se monta no Windows.');
  if (Number(process.versions.node.split('.')[0]) < 24) throw new Error(`Precisa do Node 24 ou mais novo (este é o ${process.version}).`);
  const le = (nome) => JSON.parse(fs.readFileSync(path.join(RAIZ, nome), 'utf8'));
  const pacote = le('package.json');
  const itens = itensDoPacote(pacote, le('package-lock.json'));
  const dist = path.join(RAIZ, 'dist');
  const tmp = path.join(dist, '.monta');
  const exe = path.join(dist, 'newcodex.exe');
  fs.rmSync(tmp, { recursive: true, force: true });
  fs.mkdirSync(tmp, { recursive: true });
  try {
    fs.writeFileSync(path.join(tmp, 'LICENSE-node'), await licencaDoNode());
    const zip = path.join(tmp, 'pacote.zip');
    execFileSync(TAR, ['-a', '-cf', zip, '-C', RAIZ, ...itens, '-C', tmp, 'LICENSE-node', '-C', path.dirname(process.execPath), path.basename(process.execPath)], { stdio: 'inherit' });
    const resumo = (arquivo) => createHash('sha256').update(fs.readFileSync(arquivo)).digest('hex');
    compila(zip, `${pacote.version}-${resumo(zip).slice(0, 12)}`, exe);
    fs.writeFileSync(`${exe}.sha256`, `${resumo(exe)}  newcodex.exe\n`);
    console.log(`${exe} (${(fs.statSync(exe).size / 2 ** 20).toFixed(1)} MB, Node ${process.version})`);
  } finally { fs.rmSync(tmp, { recursive: true, force: true, maxRetries: 10, retryDelay: 300 }); }
}

if (process.argv[1] && path.resolve(process.argv[1]) === import.meta.filename) {
  await monta().catch((e) => { console.error(e.message); process.exitCode = 1; });
}
