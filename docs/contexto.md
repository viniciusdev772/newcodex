# A conta do contexto

Um número só decide quando a conversa é compactada, aparece na tela e diz ao modelo quanto resta: `contexto`, em `agente.mjs` e em `Sessao.kt`. Ele é **o que o servidor contou na última resposta, mais a estimativa do que entrou depois**.

## O que vem do servidor

`total_tokens` da última resposta: entrada (com a parte do cache) mais o que foi gerado (com o raciocínio).

- Fica gravado no último item da resposta, no campo `soma`, com o modelo que contou. Reabrir a conversa ou desfazer recupera o número. `soma`, `resta`, `visto` e `em` são nossos e nunca vão ao modelo.
- Vale enquanto quem responde conta do mesmo jeito (`contador`, em `qual.mjs`: a rota e o tokenizador). Ao trocar, a conversa é estimada de novo até a primeira resposta.
- **Busca na web:** Anthropic, e pelo que se relata também OpenAI e OpenRouter, somam cada passada na entrada. A soma serve para o gasto, e não para o tamanho; vale o menor entre ela e a estimativa. Se a resposta traz `usage.iterations`, vale a última ([documentação](https://platform.claude.com/docs/en/api/beta/messages)).
- **OpenCode:** o gasto de um passo só chega no pedido seguinte, sem as respostas das ferramentas, que são somadas à parte. A janela é o menor entre `limit.context` e `limit.input`.
- **Claude pela assinatura:** o Claude Code diz a janela no fim de cada resposta, também quando recusa a conversa por tamanho. O número fica guardado (`janelas-do-claude.json`) e vale para todas as conversas; antes dele, vale o padrão de 1 milhão. Conferido com o 2.1.358 publicado contra uma API de mentira: a conta bate, e a recusa compacta e segue.
- Uma resposta que falhou, foi cortada ou recusada conta no gasto, e não no tamanho.

## O que se estima

`estima.mjs` e `Estima.kt` têm de dar o mesmo número: `IgualdadeTest` compara os dois. Não há tokenizador: cada caractere tem um peso em centésimos de token. Medido contra o `o200k_base` (GPT) em janeiro de 2027, estimativa dividida pelo valor real:

| Texto | Antes (letras ÷ 3,3) | Agora |
| --- | --- | --- |
| 467 arquivos deste repositório | 1,02 (de 0,61; 172 para menos) | 1,31 (de 1,08 a 1,57; nenhum para menos) |
| português | 1,48 | 1,27 |
| UUIDs | 0,47 | 1,50 |
| base64 | 0,45 | 1,20 |
| chinês | 0,42 | 1,05 |
| registros com hora | 0,59 | 1,27 |
| cores de terminal | 0,40 | 0,99 |
| espaços seguidos | 8,34 | 1,25 |

Ela sobra de propósito: errar para menos enche a conversa sem aviso. Só vale para o que chegou depois da última resposta, e a resposta seguinte a corrige.

- **Claude:** o tokenizador não é público. O texto leva 30% a mais, o que a Anthropic diz do [tokenizador novo](https://platform.claude.com/docs/en/models/haiku-5-5/whats-new-haiku-5-5) contra o anterior. Não foi medido.
- **Imagem:** pelo tamanho dela. [GPT](https://developers.openai.com/api/docs/guides/images-vision): quadros de 32 pixels, sem reduzir. [Claude](https://platform.claude.com/docs/en/build-with-claude/vision): de 28, até 4784 tokens. Sem conseguir ler o tamanho, 5000.
- **Raciocínio cifrado e resumo do servidor:** as contas do [Codex CLI](https://github.com/openai/codex/blob/main/codex-rs/core/src/context_manager/history.rs).
- **Ferramentas:** não estão no histórico. São somadas enquanto o servidor não contou; depois, estão no número dele.
- **PDF:** letras do base64 ÷ 40. É a conta mais fraca: pode faltar num PDF só de texto, muito comprimido.

## Quando compacta

Com 90% do limite escolhido pela pessoa (ou da janela), e nunca acima de 95% da janela. Se a última compactação já deixou a conversa perto disso, com 30 mil tokens a mais do que ela deixou. Esse piso começa estimado, e a resposta seguinte diz o certo: sem isso, um limite baixo compactava a cada passo.

- O que a pessoa disse e o modelo ainda não leu volta inteiro, com as imagens. Só se ele próprio passar de metade do limite vai cortado, com a transcrição para o resto.
- Trocou para um modelo menor do que a conversa? Quem a leu faz o resumo. Se o resumo também não couber, ele é pedido com as saídas longas cortadas.
- O servidor recusou por tamanho? Compacta e tenta de novo, quantas vezes encher, desde que tenha havido uma resposta no meio.
- Um agente de fora que perdeu algo na compactação recebe a ficha na próxima vez.

## O que não se sabe

- O gasto em dólares informado pelos agentes de fora (Claude Code, ACP) não entra no `/budget`: eles usam o próprio login, e numa assinatura esse valor não é cobrado.
- A janela do ChatGPT é a `max_context_window`. O Codex CLI usa por padrão uma menor, `context_window`. Se a rota da assinatura aceitar menos, a recusa compacta e segue.
