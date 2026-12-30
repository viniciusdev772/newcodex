# O que a Anthropic recomenda, e o que o NewCodex faz

Lido em 30/12/2026: os guias de prompt do [Opus 5.6][po] e do [Sonnet 5.6][ps] por inteiro, e as partes ligadas a isto de [esforço][ef], [mensagens de sistema no meio da conversa][ms], [preserved thinking][pt], [verificação do prefixo][px], [visão][vi] e [busca na web][ws]. Só estes dois modelos têm conexão direta. Os textos estão em `src/agente/prompts.mjs`, a tradução da conversa em `src/provedores/anthropic.mjs` e o Game Dev em `src/agente/especial.mjs`.

**Nada aqui foi medido com o modelo real:** não havia chave. Os números são da Anthropic, nos testes dela.

## Prompts

A Anthropic pede para pôr cada texto só onde o comportamento aparece. Entraram os que ela descreve em agente de código, **palavra por palavra**.

| Modelo | Texto | O que ela mediu |
| --- | --- | --- |
| Os dois | Dizer o plano em uma ou duas frases antes de começar, e avisar quando muda de parte | O plano passou a vir sempre; 10% mais tokens no Opus e 8% no Sonnet |
| Opus 5.6 | Avisos de outros agentes e planos antigos são coisas a conferir, e não regras; terminar o pedido; perguntar só no que pode causar dano sério | Menos paradas, quase o mesmo custo. Também seguiu um pouco menos algumas instruções |
| Opus 5.6 | Lembrete depois de um comando de mais de 15 s: dividir o que é lento, sem deixar de testar | Cerca de 15% menos tempo, com qualidade parecida e custo um pouco maior |
| Sonnet 5.6 | Terminar a tarefa antes de responder; escolher o mais sensato quando falta um detalhe | Para muito menos em pedidos vagos. Também adivinha mais |
| Sonnet 5.6 | A menor mudança que cumpre o pedido; sugerir o resto em vez de fazer | Ajudou muito em tarefa de escritório e menos em código |
| Sonnet 5.6 | No relato, tudo o que mudou, falhou, foi suposto ou não foi testado | Menos omissões; relatos 20 a 25% maiores |
| Sonnet 5.6 | Não chamar ferramenta que saiu | Sem número |

O lembrete vai como mensagem à parte, no máximo uma por minuto e 30 por pedido, e nunca junto de um recado ou de uma negativa da pessoa, como ela recomenda. O tempo é o do comando, medido pelo harness.

## O que ficou de fora

- **"Keep each tool output small"** (Opus): corta custo em pesquisa, mas ela não recomenda para código.
- **Pedir mais detalhe no texto** (Opus): 25 a 35% mais longo. Só para trabalho escrito.
- **Reduzir o pensamento** (Sonnet): troca qualidade por velocidade.
- **Resumo da compactação dela** (Sonnet): existe para não perder caminhos de arquivo, e esses a ficha do harness já guarda exatos.
- **Trocar o esforço por mensagem**, que manteria o cache: beta, e pede guardar a troca no histórico. Hoje, `/effort` e `/effort auto` relêem a conversa quando mudam o nível.
- **Outro modelo quando um filtro recusa** (`fallbacks`): responderia um Claude que a pessoa não escolheu. O NewCodex para e diz a categoria.

## A chamada

| Assunto | Fonte | No NewCodex |
| --- | --- | --- |
| Esforço: começar em `medium` | [esforço][ef] | É o padrão dos dois |
| `max_tokens` de 128 mil em código, porque o pensamento conta nele | [Opus][po] | Sempre |
| O raciocínio de um passo só vale se tudo antes dele continuar igual | [preserved thinking][pt] | O histórico já só cresce, e a tradução dá sempre o mesmo resultado (há teste). Se as ferramentas mudarem, a API descarta o raciocínio em vez de recusar (`drop_block`) |
| Instrução no meio da conversa: mensagem de sistema depois da pessoa, com uma frase que a apresente | [mensagens de sistema][ms] | Assim, também depois de resultados de ferramenta |
| Cache | [preços][pr] | Instruções por 1 hora; conversa por 5 minutos |
| Imagem de até 10 MB e 8000 pixels; com mais de 20 no pedido, até 3000 | [visão][vi] | A que passa vira um aviso |

## Só com chave de API

A Anthropic [não permite][lg] que outro programa ofereça o login do Claude nem use a assinatura. O NewCodex recusa esse tipo de acesso e só aceita chave do Claude Console. Os planos Max, Ultra e Team incluem [créditos mensais de API][cr] que valem com essa chave.

O Opus 5.6 [exige guardar os dados por 30 dias][rt]: uma organização com retenção zero recebe um erro.

## Game Dev

`xhigh` no Opus, que é o nível indicado para trabalho longo de código, e `high` no Sonnet, que às vezes esgota a resposta em tarefas longas nesse nível ou acima. **Ninguém publicou uma comparação de esforço em jogos com eles**: é um julgamento.

O texto muda em três pontos em relação ao do GPT-6.3 Astra:

- **"Make visuals look better."**, da Anthropic. Em cenas 3D e páginas, o Opus faz o simples se ninguém pede mais; a frase melhorou a maioria dos visuais, com 15 a 40% mais tokens. Ela a testou na mensagem da pessoa; aqui vai no texto do modo.
- **Dimensões reais em cada objeto.** Num [teste com 20 modelos 3D][wm], um pedido com altura, limite de triângulos e eixo foi cumprido em todas as vezes, a `medium`. É um objeto só, de um blog que vende ferramenta.
- **O crítico não basta.** Num [relato][yr], o segundo agente deixou passar o pior defeito: o barco atravessava o monstro. Por isso o agente confere o que o crítico diz e mostra o número que prova o conserto.

Saíram a frase sobre ImageGen e a de que o modelo superestima os próprios jogos, que são achados do Astra.

[po]: https://platform.claude.com/docs/en/build-with-claude/prompt-engineering/prompting-claude-opus-5-6
[ps]: https://platform.claude.com/docs/en/build-with-claude/prompt-engineering/prompting-claude-sonnet-5-6
[ef]: https://platform.claude.com/docs/en/build-with-claude/effort
[ms]: https://platform.claude.com/docs/en/build-with-claude/mid-conversation-system-messages
[pt]: https://platform.claude.com/docs/en/build-with-claude/preserved-thinking
[px]: https://platform.claude.com/docs/en/build-with-claude/preserved-thinking/prefix-checks
[vi]: https://platform.claude.com/docs/en/build-with-claude/vision
[ws]: https://platform.claude.com/docs/en/agents-and-tools/tool-use/web-search-tool
[pr]: https://platform.claude.com/docs/en/build-with-claude/prompt-caching
[lg]: https://code.claude.com/docs/en/legal-and-compliance
[cr]: https://support.claude.com/en/articles/17154008
[rt]: https://platform.claude.com/docs/en/manage-claude/api-and-data-retention
[wm]: https://ai-game.dev/blog/claude-opus-5-6-sonnet-5-6-game-development
[yr]: https://yrevash.com/blog/how-to-make-a-game-with-claude
