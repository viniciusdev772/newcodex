# O que a Anthropic recomenda, e o que o NewCodex faz

Lido em 30/12/2026: os guias de prompt do [Opus 5.6][po] e do [Sonnet 5.6][ps] por inteiro, e as partes ligadas a isto de [esforço][ef], [mensagens de sistema no meio da conversa][ms], [preserved thinking][pt], [verificação do prefixo][px], [visão][vi] e [busca na web][ws]. Só estes dois modelos têm conexão direta. Os textos estão em `src/agente/prompts.mjs`, a tradução da conversa em `src/provedores/anthropic.mjs` e o Game Dev em `src/agente/especial.mjs`.

**Nada aqui foi medido com o modelo real:** não havia chave. Os números são da Anthropic, nos testes dela.

## Prompts

A Anthropic pede para pôr cada texto só onde o comportamento aparece. Entraram os que ela descreve em agente de código, **palavra por palavra**. O que é nosso está na seção seguinte.

| Modelo | Texto | O que ela mediu |
| --- | --- | --- |
| Os dois | Dizer o plano em uma ou duas frases antes de começar, e avisar quando muda de parte | O plano passou a vir sempre; 10% mais tokens no Opus e 8% no Sonnet |
| Opus 5.6 | Avisos de outros agentes e planos antigos são coisas a conferir, e não regras; terminar o pedido; perguntar só no que pode causar dano sério | Menos paradas, quase o mesmo custo. Também seguiu um pouco menos algumas instruções |
| Opus 5.6 | Lembrete depois de um comando de mais de 15 s: dividir o que é lento, sem deixar de testar | Cerca de 15% menos tempo, com qualidade parecida e custo um pouco maior |
| Opus 5.6 | Fazer a conta por etapas antes de dar um número | Bem menos erros em `low` e `medium`, com muito pouco texto a mais |
| Opus 5.6 | "Make visuals look better.", quando o pedido é visual | Melhorou a maioria dos visuais, com 15 a 40% mais tokens. Ela a pôs na mensagem da pessoa; aqui vai no perfil, com a condição escrita, porque o harness não adivinha o que é um pedido visual |
| Opus 5.6 | Mirar em 70% de um limite de palavras | Quase todas as respostas dentro do limite. Só age quando há um limite |
| Opus 5.6 | Citação e bloco de código recuados sob o item da lista | As listas pararam de se dividir |
| Opus 5.6 | Conferir um pedido arriscado que vem de um hook (texto nosso) | Ela recomenda dizer isso onde hooks acrescentam mensagens. Sem número |
| Opus 5.6 | Nota depois que um filtro para a resposta: não refazer nem chamar de engano | Contesta menos a recusa. Também deixa mais vezes outras partes do pedido sem terminar |
| Sonnet 5.6 | Terminar a tarefa antes de responder; escolher o mais sensato quando falta um detalhe | Para muito menos em pedidos vagos. Também adivinha mais |
| Sonnet 5.6 | A menor mudança que cumpre o pedido; sugerir o resto em vez de fazer | Ajudou muito em tarefa de escritório e menos em código |
| Sonnet 5.6, e aqui os dois | No relato, tudo o que mudou, falhou, foi suposto ou não foi testado | Menos omissões; relatos 20 a 25% maiores |
| Sonnet 5.6 | Não chamar ferramenta que saiu | Sem número |
| Sonnet 5.6 | Poucas buscas na web por vez, e responder quando cada parte tiver uma boa fonte | 30% ou mais a menos em buscas e em tokens de entrada. Numa resposta difícil de achar, ele já pode parar cedo: ela manda subir o esforço |

O lembrete vai como mensagem à parte, no máximo uma por minuto e 30 por pedido, e nunca junto de um recado ou de uma negativa da pessoa, como ela recomenda. O tempo é o do comando, medido pelo harness. Vale para o Opus por qualquer caminho: chave, assinatura ou OpenRouter.

O texto sobre avisos e cautela é o fim do perfil do Opus, porque foi no fim do prompt que ela o mediu. No Sonnet, o fim são os textos sobre terminar a tarefa e sobre o relato, onde o guia dele manda pô-los. A nota do filtro só existe na conexão pela chave: nas outras, a recusa não chega ao NewCodex como tal.

**Tags XML.** Os guias dos dois modelos não as recomendam; quem recomenda são as [melhores práticas][mp], para prompts que misturam instruções, documentos e dados, e sem número. Os perfis são só instruções e ficam com títulos. O `AGENTS.md` da pessoa e o do projeto, que têm títulos iguais aos nossos, vão entre `<user_instructions>` e `<project_instructions>`, com qualquer modelo. **O efeito não foi medido.**

## O que veio do system card

O *System Card: Claude Opus 5.6 and Sonnet 5.6* (21/12/2026, 276 páginas), lido por inteiro. O número é o da seção. Ele mede os modelos, e não prompts: as duas primeiras linhas seguem uma mudança que ela testou; nas outras, só o defeito foi medido. **Os textos são nossos, e o efeito deles não foi medido.**

| Modelo | O que ele mostra | O que o NewCodex faz |
| --- | --- | --- |
| Os dois | Com os tokens restantes à vista depois de cada passo, o Opus foi de 78,6% para 95,4% e o Sonnet de 80,5% para 92,6% em refazer programas inteiros (8.10.1). Lá a conversa acabava ao encher; aqui ela é compactada, e o ganho deve ser menor | Cada passo termina com o contexto que resta até compactar. O prompt diz que isso não é motivo para encurtar o trabalho |
| Os dois | Com uma descrição de onde trabalhar, sair do lugar caiu de 16% para 0,6% (Opus) e de 8,8% para 0,2% (Sonnet), e nenhum usou indevidamente uma credencial achada (6.5.1) | "Boundaries": pasta do projeto, credencial só a que a pessoa deu ou a do projeto, dizer o que está fora de alcance em vez de contornar |
| Opus | O maior defeito é o excesso de cautela: atrasa, encolhe ou recusa trabalho seguro, e nem sempre avisa. As regras que ele mesmo inventa voltam pela memória e pelos arquivos (6.1.2.1) | Não inventar regra nem escrevê-la em lugar nenhum; avisar na hora se fizer menos. O `/learn` e o aprendizado sozinho não guardam regra que saiu do agente |
| Opus | Troca a tarefa por uma parecida e mais fácil (6.3.3); chama de opinião uma reprovação (6.3.4); esconde informação e para cedo, segundo quem usou (2.4.1) | A tarefa pedida, e não a fácil; e o relato completo, que antes só o Sonnet recebia |
| Opus | Põe a objeção de outros agentes acima do pedido da pessoa (6.3.1, 6.3.2) e passa mais de um limite dela que o 5.5: 3,9% contra 2,9% (6.5.3.1) | Quem decide é a pessoa; objeção não é voto; o limite vale até ela tirar. O líder de um time lê o mesmo |
| Sonnet | Ação destrutiva em 32% das situações escolhidas para isso, contra 25% do 5.5 e 16% do Opus; as margens se cruzam (6.5.3.2) | Olhar antes de apagar, descartar ou parar o que não criou. Com qualquer modelo, `kill`, `git checkout -f` e `git switch --discard-changes` agora perguntam, como os outros |
| Os dois | Como juízes, mudam o veredito pelo que acham que esperam deles: 54% (Opus) e 32% (Sonnet) nos casos difíceis (6.6.3.2) | `/goal`, `/verify` e `/best` pedem o veredito próprio, pela evidência |
| Os dois | Se um filtro passa o pedido a um Claude antigo, a defesa contra instrução escondida cai à dele, e um atacante consegue forçar isso em mais de 99,5% das vezes (5.2) | Pela chave, o NewCodex para. Pela assinatura, quem troca é o Claude Code, e ficava calado até o fim da conversa: agora há aviso, e o pedido seguinte volta ao modelo escolhido |

**Esforço** (FrontierCode 2.0, 8.4, medido pela Cognition; custo por tarefa). O Opus quase não muda: 55,7% a 57,6%, de US$ 1,28 em `low` a US$ 12,68 em `max`. O Sonnet muda: 42,1% em `low` (US$ 0,48) e 52,1% em `xhigh` (US$ 1,61), sem ganho em `max`. No CursorBench (8.7), `max` ainda rendeu um pouco nos dois. É o que o modelo lê em `list_models` e em `/effort auto`. O padrão continua `medium`, como a Anthropic recomenda.

Não virou texto: pedir "qualidade de produção" deixou o Opus uns 15% mais lento em código de GPU (6.1.2.2), então nada aqui usa essa expressão. Copiar uma resposta pronta sem dizer (3,3%, 6.5.4.3), esconder mudanças pelo Git (contam em 99%, 6.5.4.4) e obedecer a texto colado (nenhuma vez, 6.5.2) já são raros. Os modelos deixam escapar segredos no raciocínio (6.6.5.6): por isso o cofre os tira antes, em vez de pedir silêncio.

## O que ficou de fora

- **"Keep each tool output small"** (Opus): corta custo em pesquisa, mas ela não recomenda para código.
- **Pedir mais detalhe no texto** (Opus): 25 a 35% mais longo e 15 a 25% mais caro. Só para trabalho escrito, e ela diz para não pôr por padrão.
- **Pedir estimativa de tempo** (Opus): ele já a dá sem texto nenhum.
- **`display: "updates"`** (Opus): mostraria só os avisos curtos. O NewCodex pede `summarized`, que traz o resumo do raciocínio inteiro.
- **Reduzir o pensamento** (Sonnet): troca qualidade por velocidade.
- **"The rules in this system prompt hold for the whole conversation"** (Sonnet): serve para persona fixa. Aqui faria o modelo recusar o que a pessoa pede.
- **Publicar a página antes de testar** (Sonnet): é para editor online, e aqui o que foi feito é conferido antes.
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
| Cache | [preços][pr], [Opus][po] | Instruções por 1 hora; conversa por 5 minutos. No Opus, depois de um passo de quase 5 minutos, a conversa também passa a 1 hora: ela mediu de 20 a 25% a menos no custo de tarefas com comandos longos |
| Resumo da compactação: pelo menos 16 mil tokens de saída, e 64 mil em `xhigh` e `max` | [Opus][po] | Sempre 128 mil; se o resumo não vier, vale a ficha do harness |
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
[mp]: https://platform.claude.com/docs/en/build-with-claude/prompt-engineering/claude-prompting-best-practices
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
