// O que se sabe de um jogo sem perguntar a ninguém: com que ele é feito, lido dos arquivos, e se foi jogado depois da última mudança.
import fs from 'node:fs';
import path from 'node:path';
import { ignoradas } from '../ferramentas/ferramentas.mjs';
import { tr } from '../idioma.mjs';

const PASTAS = 300; // quantas olhar: num projeto enorme, o motor está perto do topo
const NIVEIS = 3;
const TEMPO = 150; // ms
const LETRAS = 200_000; // de um arquivo

const DA_WEB = { three: 'three.js', phaser: 'Phaser', '@babylonjs/core': 'Babylon.js', babylonjs: 'Babylon.js', 'pixi.js': 'PixiJS', playcanvas: 'PlayCanvas', kaplay: 'KAPLAY', excalibur: 'Excalibur' };
const le = (p) => { const st = fs.statSync(p, { throwIfNoEntry: false }); return st?.isFile() && st.size < 5e6 ? fs.readFileSync(p, 'utf8').slice(0, LETRAS) : ''; };
const json = (p) => { try { return Object(JSON.parse(le(p).replace(/^\uFEFF/, ''))); } catch { return {}; } };
const versao = (v) => (typeof v === 'string' ? v.replace(/[^\w.^~<>=*+ -]/g, '').slice(0, 40) : '');

/** Por nome de arquivo: o que ele diz do motor. A versão é a do projeto ou a instalada, como está escrita. */
const LEITORES = {
  'project.godot': (p) => [{ nome: 'Godot', versao: versao(le(p).match(/^config\/features=PackedStringArray\("(\d[\d.]*)"/m)?.[1]), capitulo: 'godot.md' }],
  'ProjectVersion.txt': (p) => (path.basename(path.dirname(p)) === 'ProjectSettings' ? [{ nome: 'Unity', versao: versao(le(p).match(/^m_EditorVersion: *(\S+)/m)?.[1]), capitulo: 'unity.md' }] : []),
  'package.json': (p) => {
    const { dependencies, devDependencies } = json(p);
    const tem = { ...devDependencies, ...dependencies };
    return Object.keys(DA_WEB).filter((n) => Object.hasOwn(tem, n)).map((n) => ({ nome: DA_WEB[n], versao: versao(json(path.join(path.dirname(p), 'node_modules', n, 'package.json')).version) || versao(tem[n]), capitulo: 'web.md', web: true }));
  },
  'Cargo.toml': (p) => {
    const linha = le(p).match(/^\s*bevy\s*=\s*(.+)$/m)?.[1] ?? (/^\s*\[(?:workspace\.)?dependencies\.bevy\]/m.test(le(p)) ? '' : undefined);
    if (linha === undefined) return [];
    const trava = le(path.join(path.dirname(p), 'Cargo.lock')).match(/name = "bevy"\r?\nversion = "([^"]+)"/)?.[1];
    return [{ nome: 'Bevy', versao: versao(trava ?? linha.match(/^"([^"]+)"/)?.[1] ?? linha.match(/version\s*=\s*"([^"]+)"/)?.[1]), capitulo: 'other.md' }];
  },
};
const dePython = (p) => { const m = le(p).replace(/^\s*#.*$/gm, '').match(/(?:^|["'\s])(pygame(?:-ce)?)(?![\w-])\s*[=~<>!^]*\s*["']?[~^=<>]*(\d[\w.]*)?/); return m ? [{ nome: m[1], versao: versao(m[2]), capitulo: 'other.md' }] : []; };
LEITORES['requirements.txt'] = LEITORES['pyproject.toml'] = dePython;

/** Uma página com `<script type="importmap">`: a biblioteca vem de uma CDN ou de uma pasta, sem package.json. */
function daPagina(p) {
  const mapa = le(p).match(/<script[^>]*type=["']importmap["'][^>]*>([\s\S]*?)<\/script>/i)?.[1];
  if (!mapa) return [];
  let imports;
  try { ({ imports } = Object(JSON.parse(mapa))); } catch { return []; }
  return Object.keys(DA_WEB).filter((n) => typeof imports?.[n] === 'string').map((n) => ({ nome: DA_WEB[n], versao: versao(imports[n].match(new RegExp(`${n.replace(/[.]/g, '\\.')}@([^/]+)`))?.[1]), capitulo: 'web.md', web: true }));
}

/**
 * Os motores do projeto, do mais perto do topo ao mais fundo: { achados: [{ nome, versao, onde, capitulo, web? }], paginas, inteiro }.
 * `paginas` são os .html vistos, e `inteiro` é false se o limite de pastas ou de tempo cortou a busca.
 */
export function motores(raiz = process.cwd()) {
  const fim = performance.now() + TEMPO;
  const [achados, paginas] = [[], []];
  const fila = [[raiz, 0]];
  let [i, inteiro] = [0, true];
  for (; i < fila.length; i++) {
    if (i >= PASTAS || performance.now() > fim) { inteiro = false; break; }
    const [pasta, nivel] = fila[i];
    let itens;
    try { itens = fs.readdirSync(pasta, { withFileTypes: true }); } catch { continue; }
    const pula = new Set(ignoradas(pasta));
    for (const e of itens) {
      if (e.isDirectory()) { if (nivel < NIVEIS && !e.name.startsWith('.') && !pula.has(e.name)) fila.push([path.join(pasta, e.name), nivel + 1]); continue; }
      const p = path.join(pasta, e.name);
      const pagina = e.name.endsWith('.html');
      if (pagina) paginas.push(p);
      try {
        const deles = Object.hasOwn(LEITORES, e.name) ? LEITORES[e.name](p) : e.name.endsWith('.uproject') ? [{ nome: 'Unreal Engine', versao: versao(json(p).EngineAssociation), capitulo: 'unreal.md' }] : pagina && paginas.length <= 20 ? daPagina(p) : [];
        for (const m of deles) if (!achados.some((x) => x.nome === m.nome)) achados.push({ ...m, onde: path.relative(raiz, p).replaceAll('\\', '/') });
      } catch { /* sem permissão de leitura */ }
    }
  }
  return { achados: achados.slice(0, 5), paginas, inteiro };
}

/** Abre num navegador: tem biblioteca da web ou página, e nenhum motor que exporta de outro jeito. */
export function deNavegador(raiz) {
  const { achados, paginas } = motores(raiz);
  return achados.length ? achados.every((m) => m.web) : paginas.length > 0;
}

const DOCUMENTO = ['.md', '.txt', '.rst', '.adoc'];
/** Do que mudou entre duas fotos, o que pode mudar o jogo: tudo, menos documentos. */
export const doJogo = (mudancas) => mudancas.map((m) => m.path).filter((p) => !DOCUMENTO.includes(path.extname(p).toLowerCase()));

/** O fato, para o modelo, no fim do pedido. `jogada` é a última vez que play_game abriu o jogo, ou undefined. */
export const pedeJogar = (arquivos, jogada) => `${jogada ? 'These files changed after the last time the game was played in this request' : 'These files changed in this request, and the game was not played'}: ${arquivos.slice(0, 10).join(', ')}${arquivos.length > 10 ? ` and ${arquivos.length - 10} more` : ''}. Play the part they affect with play_game and fix what is wrong, or say in the final answer why that is not needed.`;

/** A linha da pessoa no fim do pedido. `mudou` são os arquivos do jogo mudados depois de jogar ou, se ninguém jogou, no pedido. */
export function linhaDoJogo(jogada, mudou) {
  if (!jogada) return { tom: 'aviso', texto: tr`o agente não jogou o jogo neste pedido` };
  if (mudou.length) return { tom: 'aviso', texto: tr`o jogo mudou depois da última vez que o agente jogou` };
  if (jogada.parou) return { tom: 'aviso', texto: tr`o agente jogou depois da última mudança, mas a partida não foi até o fim` };
  if (jogada.erros) return { tom: 'aviso', texto: tr`o agente jogou depois da última mudança; erros na página: ${jogada.erros}` };
  return { tom: 'ok', texto: tr`o agente jogou depois da última mudança, sem erros na página` };
}
