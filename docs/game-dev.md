# O modo Game Dev: o que foi pesquisado, o que entrou e o que ficou de fora

> O que muda com o Claude Opus 5.6 e o Sonnet 5.6 está em [prompting-claude.md](prompting-claude.md#game-dev). O resto desta página é sobre o GPT-6.3 Astra.

Lido em 29/12/2026. Dois levantamentos: a orientação oficial e a de cada engine; e o que as pessoas fizeram com o GPT-6.3 Astra, com que esforço e que dicas deixaram. As páginas foram lidas, e os jogos delas não foram jogados. Tempo e custo de quem criou são o que a pessoa disse.

O texto que o modelo lê fica em `src/agente/especial.mjs`, o guia em `src/guia/game-dev/`, a ferramenta em `src/ferramentas/joga.mjs` e os fatos em `src/agente/jogo.mjs`. Com o modo desligado, nada disso vai ao modelo.

## Esforço

| O que se sabe | Fonte |
| --- | --- |
| Para experiências 3D interativas, a OpenAI indica High como equilibrado e Extra high como qualidade máxima. Para animar um modelo 3D, vai até Max | [escolha de modelo][sel] |
| Em votos às cegas sobre 16 cenas de three.js, High ficou à frente de Low em todas. São cenas, não jogos | [threejseval][tje] |
| Seis jogos em sete níveis: mais esforço em geral ficou mais bonito, mas 40 dos 42 ainda tinham defeito. Esforço não tirou erro de regra | [52in1][f52] |
| O mesmo jogo de corrida: medium US$ 2,51, high US$ 6,02, xhigh US$ 8,89, max US$ 23,04, uma rodada cada | [AI Automators][aia] |

**Adotado:** `xhigh`, ou `high` quando o modelo não tem o primeiro; o esforço que a pessoa fixar vale mais. Ninguém comparou high e xhigh com repetição, então isto segue a indicação da OpenAI e não uma medida. O que mais parece render é jogar e corrigir, e é nisso que o modo insiste.

**Ficou de fora:** o modo persistente. A API o documenta ([persistent reasoning][per]), mas não sabemos se o login do ChatGPT o aceita. O `/goal` faz esse papel.

## O texto do modo

| Recomendação ou achado | Fonte | No modo |
| --- | --- | --- |
| Instrução ampla e receita longa atrapalham este modelo; raiz mínima que aponta para documentos | [guia 6.3][g63], [skills e prompts][sk] | Texto com menos de 2.200 caracteres, limite testado, e guia por engine sob demanda |
| Começar pela experiência, com uma coisa que tem de ficar boa, e um jogável cedo | [jogos com o Astra][bg], [Afterlight][aft] | Entrou |
| Imagem conceito antes de construir muito. O gosto do modelo é mais fraco que a técnica: com referência forte, melhora | [jogos com o Astra][bg], [VibeGamer][vg] | Entrou como alvo visual |
| Caixa cinza jogável do começo ao fim antes da arte | [LANTERN][lan], [Playco][pl] | Entrou |
| Cenas com nome, estado e contadores cedo; `render_game_to_text` e `advanceTime` | [jogos com o Astra][bg], [develop-web-game][dwg] | Entrou |
| A frase sobre animação por código | [guia 6.3][g63] e prompt do Codex | Entrou palavra por palavra |
| "Treat your first satisfactory result as a starting point", sem refinamento que não acrescenta | prompt do modo persistente do Codex, em [`models.json`][mj] | Entrou resumido. No núcleo do NewCodex foi recusado por escopo e cota; aqui a pessoa ligou o modo atrás de qualidade |
| Jogar para ganhar achou um chefe curto demais; jogar para perder achou uma queda | [EvoLink][evo] | Entrou nas duas pontas |
| Checagem executável acerta 92,59% e juiz por vídeo, 78,41% | [SWE-Game][swe] | "State proves the rules; images prove the look" |
| Uma vista boa esconde defeito de outra | [Hy3DUniverse][hy] | Vários ângulos e dois tamanhos |
| O modelo dá ao próprio jogo 8,9, e outros dão 7,5 | [gameslop][gs], que vende o serviço | Um agente que não construiu joga antes do fim |
| Nas 7 falhas de um teste, o errado era o teste | [Kingy][kg] | Conferir a checagem antes de mudar o jogo |

**Ficou de fora do texto:** pedir muitas horas de trabalho (o modelo parou antes, e o gasto não virou qualidade medida), listas de estilo visual (a OpenAI manda tirar), número de quadros ou de polígonos, e o prompt vazado que circula como sendo do Codex: não é verificável e não foi usado.

São relatos. Nenhuma fonte isolou o efeito de uma frase, e nós também não medimos.

## A ferramenta `play_game`

Nos testes do VibeGamer, as quatro execuções não conseguiram abrir um navegador, e o jogo saiu sem ser visto. Por isso a ferramenta abre o Chrome ou o Edge que já está instalado, pelo DevTools Protocol, sem dependência nova.

- As teclas e o mouse são eventos do navegador (`isTrusted`), e não do script. O passo `bot` lê o estado e responde com teclas, então uma vitória é uma que alguém conseguiria.
- Tecla segurada se repete depois de meio segundo, como num teclado de verdade.
- O jogo é servido em `127.0.0.1`, porta aleatória, só leitura, só da pasta pedida. Arquivo escondido (`.env`, `.git`) não sai.
- A página não alcança outros endereços, salvo os de `hosts`, que aparecem na aprovação. É uma proteção contra acidente, e não uma barreira de segurança: o código do projeto roda na sua máquina.
- Pergunta como um comando. Um agente que só lê pode usá-la, porque ela não muda o projeto.
- WebGPU sem janela sai preto no Windows, sem erro ([agent-browser][ab]). Se o canvas é WebGPU e a imagem é toda preta, a resposta diz isso e sugere `window: true`. Isso não foi testado por nós no Windows.
- Tempo de quadro medido em software (SwiftShader) vem com o aviso de que não é a placa da pessoa.

## O fato no fim do pedido

Num jogo de navegador, se um arquivo mudou depois da última vez que o jogo foi jogado, o agente recebe esse fato uma vez. A medida é a diferença entre as fotos do projeto, a mesma do `/undo`: vale também para o que um comando mudou. Não há leitura do texto dele nem do pedido. Fica calado no modo plano, em subagentes, quando só mudaram documentos, quando a pessoa negou algo ou escreveu no meio, e quando não há navegador.

## O que não sabemos

- Se o modo melhora os jogos: não houve comparação com e sem ele. `newcodex bench` serve para isso, com um pedido e uma checagem seus.
- Milissegundos certos de tolerância de pulo, buffer e pausa no golpe: as fontes não dão número. Os do guia estão marcados como nossos.
- As versões e mudanças de API do guia são de 29/12/2026 e envelhecem. O guia manda conferir a versão instalada.

[sel]: https://developers.openai.com/api/docs/guides/model-selection
[tje]: https://threejseval.com/compare/gpt-6.3-astra-vs-gpt-6.3-astra-low
[f52]: https://52in1.com/benchmarks/gpt-6-3-astra
[aia]: https://theaiautomators.com/gpt-6-3-astra-effort-levels
[per]: https://developers.openai.com/api/docs/guides/persistent-reasoning
[g63]: https://developers.openai.com/api/docs/guides/latest-model
[sk]: https://developers.openai.com/blog/rethinking-skills-and-prompts-for-gpt-6-astra
[bg]: https://developers.openai.com/blog/how-to-build-games-with-astra
[aft]: https://developers.openai.com/blog/building-afterlight-with-astra
[vg]: https://vibegamer.io/blog/gpt-astra-6-3-3d-prompts
[lan]: https://github.com/RemakeBench/lantern-gpt-6.3-astra
[pl]: https://openai.com/index/playco-game-prototyping-with-astra/
[dwg]: https://cdn.jsdelivr.net/npm/claude-code-skills@0.5.0/data/skills/develop-web-game/SKILL.md
[mj]: https://github.com/openai/codex/blob/main/codex-rs/models-manager/models.json
[evo]: https://evolink.ai/blog/gpt-6-3-astra-game
[swe]: https://arxiv.org/abs/2609.33678
[hy]: https://arxiv.org/abs/2612.42043
[gs]: https://gameslop.live/astra-6-3-game-tutorial
[kg]: https://kingy.ai/blog/gpt-6-3-astra-game-development-test/
[ab]: https://github.com/vercel-labs/agent-browser/blob/dac13bb87468fe9d74a040d862720f6cc17a9565/skill-data/core/references/webgpu.md
