// Modos especializados: um conjunto de orientação, esforço e ferramentas para um tipo de trabalho, que a pessoa liga em /model.
// Desligado, nada daqui vai ao modelo nem custa nada. O primeiro é o Game Dev, afinado para o gpt-6.3-astra (docs/game-dev.md).
import path from 'node:path';
import { guiaDoModo } from '../ferramentas/skills.mjs';
import { motores } from './jogo.mjs';

export const ESPECIAIS = {
  game: {
    nome: 'Game Dev',
    feitoPara: 'gpt-6.3-astra',
    // A OpenAI indica "Extra high" como a escolha de qualidade para experiências 3D interativas; "High" é a equilibrada.
    esforcos: ['xhigh', 'high'],
    guia: 'game-dev',
  },
};

/** O id de um modo que existe, ou null. Vem da configuração, que a pessoa edita. */
export const especialDe = (id) => (typeof id === 'string' && Object.hasOwn(ESPECIAIS, id) ? id : null);

/** O esforço que vale: o que a pessoa fixou; senão, o do modo, se o modelo o tiver; senão, undefined, que é o padrão do modelo. */
export function esforcoDe(especial, modelo, esforco) {
  if (esforco || !especialDe(especial)) return esforco;
  return ESPECIAIS[especial].esforcos.find((e) => modelo.esforcos?.includes(e));
}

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

/** O texto do modo para esta conversa: o líder, quem constrói (que não tem como chamar outro agente) ou quem só lê. */
export const textoDo = (agente) => (!agente ? JOGO : agente.papel === 'explore' ? JOGADOR : JOGO.replace(CRITICO, ''));

/** Com que o projeto é feito, lido dos arquivos dele, e onde está o que ler. Dito uma vez, junto do texto do modo. */
export function fatoDoProjeto(pasta = process.cwd()) {
  const guia = guiaDe('game').pasta;
  const { achados, inteiro } = motores(pasta);
  const capitulos = [...new Set(achados.map((m) => m.capitulo))];
  const tem = achados.length ? `Found in the project files: ${achados.map((m) => `${m.nome}${m.versao ? ` ${m.versao}` : ''} (${m.onde})`).join('; ')}. Read ${capitulos.join(' and ')} before using its API.`
    : `No known engine found in the project files${inteiro ? '' : ', in the part that was searched'}. For a new game, choosing.md helps to pick one.`;
  return `# Project\n${tem}\nGuide, read only what the next step needs: ${guia}${path.sep} has choosing.md, web.md, godot.md, unity.md, unreal.md, other.md, blender.md, verify.md (how to play and test without a person), craft.md (criteria you can check), assets.md (art and sound).`;
}
