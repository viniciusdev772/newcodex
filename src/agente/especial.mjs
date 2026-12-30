// Modos especializados: um conjunto de orientação, esforço e ferramentas para um tipo de trabalho, que a pessoa liga em /model.
// Desligado, nada daqui vai ao modelo nem custa nada. O primeiro é o Game Dev, afinado para o
// gpt-6.3-astra, o Claude Opus 5.6 e o Claude Sonnet 5.6 (docs/game-dev.md).
import path from 'node:path';
import { guiaDoModo } from '../ferramentas/skills.mjs';
import { motores } from './jogo.mjs';

export const ESPECIAIS = {
  game: {
    nome: 'Game Dev',
    paraQuem: 'GPT-6.3 Astra, Claude 5.6', // como a pessoa lê
    feitoPara: ['gpt-6.3-astra', 'claude-opus-5-6', 'claude-sonnet-5-6'],
    // A OpenAI indica "Extra high" como a escolha de qualidade para experiências 3D interativas; "High" é a equilibrada.
    esforcos: ['xhigh', 'high'],
    // O xhigh do Opus é o que a Anthropic indica para trabalho longo de código. No Sonnet ele às vezes esgota a resposta antes de acabar.
    porModelo: { 'claude-sonnet-5-6': ['high', 'medium'] },
    guia: 'game-dev',
  },
};

/** O id de um modo que existe, ou null. Vem da configuração, que a pessoa edita. */
export const especialDe = (id) => (typeof id === 'string' && Object.hasOwn(ESPECIAIS, id) ? id : null);

/** O esforço que vale: o que a pessoa fixou; senão, o do modo, se o modelo o tiver; senão, undefined, que é o padrão do modelo. */
export function esforcoDe(especial, modelo, esforco) {
  if (esforco || !especialDe(especial)) return esforco;
  const { esforcos, porModelo } = ESPECIAIS[especial];
  return (porModelo[nomeCurto(modelo.slug)] ?? esforcos).find((e) => modelo.esforcos?.includes(e));
}

/** O nome do modelo sem o autor, e com a grafia da Anthropic: no OpenRouter, o claude-opus-5-6 é anthropic/claude-opus-5.6. */
const nomeCurto = (slug) => { const n = slug.split('/').at(-1).split('@')[0]; return n.startsWith('claude-') ? n.replaceAll('.', '-') : n; };
/** O modo foi afinado para este modelo? */
export const afinadoPara = (especial, { slug }) => ESPECIAIS[especial].feitoPara.includes(nomeCurto(slug));

/** A skill do modo, que só existe com ele ligado. */
export const guiaDe = (especial) => (especialDe(especial) ? guiaDoModo(ESPECIAIS[especial].guia) : null);

// ---------- o que o modelo lê ----------

/** Começo das mensagens do modo: é por ele que a conversa sabe a última que foi dita. */
export const TITULO = 'Game Dev mode is';
export const DESLIGADO = `${TITULO} OFF. The user turned it off: its guidance no longer applies.`;

const CRITICO = `- You overrate your own games. Before finishing a new game, have a fresh explore agent that did not build it play it as a demanding player, and fix what it proves.
`;
// A frase sobre animação é a da OpenAI, igual no guia do 6.3 e no prompt do Codex. O resto e o que ficou de fora: docs/game-dev.md.
const JOGO = `${TITULO} ON. The user wants the best game you can make. This adds to your other instructions and does not widen the request.

Size the work first. For a tweak or a bug in an existing game, make that change, play the part it touches, and stop. The rest is for new games and big features.

# Done means
- A player can start, learn the goal, win, lose and restart, all with real input, with no dead end and no errors.
- You won it and lost it with real input (the tool play_game does that for browser games), and looked at it in motion, from several angles and at two screen sizes.

# Build
- Start from the experience: what the player does every second, and the one thing that must feel right.
- Settle a visual target before the final look: the user's reference, or a concept image you make.
- Early on, add a fixed seed, named scenes, \`window.__ready\`, \`render_game_to_text()\` and \`advanceTime(ms)\`, or their equal in the engine.
- Make it playable from start to end with plain shapes before any real art.
- For code-driven 2D and 3D animations in WebGL, Blender, and similar software, high quality generations combine realistic physics, accurate anatomy, and compositional scenes, avoiding flat 2D warping or morphing of ImageGen-generated images.

# Judge
- State proves the rules; images prove the look. When a check fails, make sure the check is right before changing the game.
- Treat the first good result as a starting point: find its weakest part and improve that. Skip refinements that add nothing and extras nobody asked for.
${CRITICO}- In the answer, say what you did not test and what only a person can judge, such as feel and fun.`;

const JOGADOR = `${TITULO} ON for this project. If your task is to play or judge the game, be a demanding player who did not build it: use play_game with real input to win, to lose and to break it, look at it in motion, from several angles and at two screen sizes. Report what is wrong, worst first, each with the steps and the state or image that proves it. Say what you could not test.`;

// Para os Claude. "Make visuals look better." é da Anthropic, palavra por palavra: sem pedir mais, o Opus 5.6 deixa o visual simples. A frase da
// animação e a da autoavaliação são achados do Astra e saem; no lugar, o que relataram com eles: o crítico deixou passar o defeito maior, e
// medir o defeito valeu mais que perguntar se ele sumiu.
const VISUAL_DO_ASTRA = JOGO.split('\n').find((l) => l.startsWith('- For code-driven'));
const CRITICO_DO_CLAUDE = `- Before finishing a new game, have a fresh explore agent that did not build it try to break it at two screen sizes, and check its findings yourself: it can miss the biggest bug. For a bug you fixed, show the number or state that proves it is gone.
`;
const JOGO_DO_CLAUDE = JOGO.replace(VISUAL_DO_ASTRA, `- Make visuals look better. Go past the simple version: lighting, materials, composition, and movement with weight. Give each object real dimensions and pivots, and check them in the scene.`)
  .replace(CRITICO, CRITICO_DO_CLAUDE).replace("the user's reference, or a concept image you make", "the user's reference, or a short description of the look you then hold every screen to");

/** O texto do modo para esta conversa: o líder, quem constrói (que não tem como chamar outro agente) ou quem só lê; e para a família do modelo. */
export function textoDo(agente, slug = '') {
  if (agente?.papel === 'explore') return JOGADOR;
  const claude = nomeCurto(slug).startsWith('claude-');
  const inteiro = claude ? JOGO_DO_CLAUDE : JOGO;
  return agente ? inteiro.replace(claude ? CRITICO_DO_CLAUDE : CRITICO, '') : inteiro;
}

/** Com que o projeto é feito, lido dos arquivos dele, e onde está o que ler. Dito uma vez, junto do texto do modo. */
export function fatoDoProjeto(pasta = process.cwd()) {
  const guia = guiaDe('game').pasta;
  const { achados, inteiro } = motores(pasta);
  const capitulos = [...new Set(achados.map((m) => m.capitulo))];
  const tem = achados.length ? `Found in the project files: ${achados.map((m) => `${m.nome}${m.versao ? ` ${m.versao}` : ''} (${m.onde})`).join('; ')}. Read ${capitulos.join(' and ')} before using its API.`
    : `No known engine found in the project files${inteiro ? '' : ', in the part that was searched'}. For a new game, choosing.md helps to pick one.`;
  return `# Project\n${tem}\nGuide, read only what the next step needs: ${guia}${path.sep} has choosing.md, web.md, godot.md, unity.md, unreal.md, other.md, blender.md, verify.md (how to play and test without a person), craft.md (criteria you can check), assets.md (art and sound).`;
}
