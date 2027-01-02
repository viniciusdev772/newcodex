# NewCodex

[<kbd>🇺🇸 Read in English</kbd>](https://github.com/viniciusdev772/newcodex/blob/main/README.md)

Agente de código no terminal que usa a sua assinatura do ChatGPT e, se você quiser, os modelos do OpenRouter.

![A tela do NewCodex na aba Terminais: dois comandos rodando com a saída ao vivo, um deles de um subagente, e os contadores das outras abas](https://raw.githubusercontent.com/viniciusdev772/newcodex/main/docs/tela.png)

> Projeto independente, sem vínculo com a OpenAI. Usa o fluxo público de login para apps de código aberto, que está em preview e pode mudar. **A tela fala português, inglês e espanhol**; o agente responde no idioma em que você escreve. Feito e testado no Windows 11 com o Windows Terminal; no macOS e no Linux, ainda não foi testado.

```
npm install -g newcodex
```

Ao abrir a conversa, ele vê se há versão nova no npm e nas tags do GitHub, instala e reabre já nela. Se o npm ainda não a entrega, o código vem do GitHub. Sem internet, abre direto. `exec` nunca se atualiza, para um script não mudar de versão no meio, e um clone ligado por `npm link` também não. Para desligar, ponha `"atualizar": false` em `~/.newcodex/config.json`. Com `"atualizar": "main"`, ele segue o código do GitHub: cada commit da `main` que passou nos testes, antes de virar versão. Mais novo, e menos provado.

**.exe portátil (Windows, sem precisar de Node).** Baixe `newcodex.exe` e `newcodex.exe.sha256` na [última release](https://github.com/viniciusdev772/newcodex/releases/latest) e rode de qualquer pasta, ou monte com `npm run portatil` (Windows, Node 24+; sai em `dist/`). Ele não é assinado, então o SmartScreen avisa: confira se `(Get-FileHash .\newcodex.exe).Hash` bate com o arquivo `.sha256` e escolha **Mais informações → Executar assim mesmo**. Na primeira vez ele extrai para `%LOCALAPPDATA%\newcodex-portatil\`, uma pasta por versão. Ele não se atualiza sozinho; avisa quando há um novo. O Node de dentro é só do NewCodex: Git, `npx` para servidores MCP e outras ferramentas que você use continuam precisando estar instalados. Para remover, apague o .exe e essa pasta (configurações e conversas ficam em `~/.newcodex`).

Precisa do Node 24 ou mais novo e de dois pacotes: o [highlight.js](https://github.com/highlightjs/highlight.js) (BSD-3-Clause), que colore o código, e o [xterm.js](https://github.com/xtermjs/xterm.js) (MIT), o terminal da página do [hub](#hub). O `/undo` precisa do Git instalado, mesmo que o projeto não use Git.
```
newcodex                       # conversa (no primeiro uso, dá as boas-vindas: idioma e conta)
newcodex resume                # continua a última conversa desta pasta
newcodex exec "pedido"         # faz um pedido e sai; aceita texto por pipe
newcodex hub [pasta]           # vários NewCodex lado a lado no navegador, ligados entre eles
newcodex --auto                # só pergunta em ação destrutiva ou fora do projeto
newcodex openrouter login      # conecta o OpenRouter
newcodex bench                 # compara modelos em tarefas do seu próprio projeto
newcodex setup                 # as boas-vindas de novo: idioma e conta
newcodex --help                # todas as opções
```

Para mexer no código: clone, `npm install`, `npm link` e `npm test`.

Para lançar uma versão: `npm version patch` (ou `minor`), com tudo já em commit. Todo envio à `main` com uma versão que ainda não está no npm é um lançamento: o GitHub Actions testa no Windows, publica no npm e cria a tag, sem token e com a [procedência](https://docs.npmjs.com/generating-provenance-statements) registrada.

## A tela

| Tecla | O que faz |
| --- | --- |
| Roda do mouse, PgUp, PgDn | rola a conversa; Ctrl+Home e Ctrl+End vão ao começo e ao fim |
| Clique numa ação | mostra o conteúdo dela; clique no título recolhe. Ctrl+O abre ou recolhe tudo |
| Arrastar o mouse | copia o texto ao soltar, sem recuo, sem enfeite e sem as quebras que são só da tela |
| Arrastar o mouse no que você escreve, Shift com as setas, ou Ctrl+A | seleciona. Ctrl+C copia, Ctrl+X recorta, e digitar ou colar troca o selecionado; um clique põe o cursor ali |
| Ctrl+E, ou clique no arquivo | abre as edições: lista de arquivos e diff numerado (← → troca, Esc volta) |
| Enter / Shift+Enter, Alt+Enter ou Ctrl+J | envia / quebra a linha (Shift+Enter depende do terminal) |
| Tab, com uma sugestão na caixa | aceita o próximo pedido sugerido, sem enviar; ↓ mostra outra, Esc dispensa |
| ↑ com a caixa vazia | tira da fila o recado ainda não lido, para corrigir; sem fila, traz pedidos anteriores |
| Clique numa aba, Alt+1 a Alt+5, ou F3 | troca de aba; F3 vai para a próxima (no VS Code, o Alt+número costuma ser do editor) e Esc volta para a conversa |
| Shift+Tab | troca a permissão: pergunta → plano → automático → [sem permissões](#segurança) |
| Esc ou Ctrl+C | interrompe o agente |
| `/` | lista os comandos; F1 mostra todas as teclas |
| `@nome` | completa o caminho de um arquivo do projeto |
| `!comando` | você roda o comando, e o agente vê o resultado |
| Ctrl+V | cola texto ou imagem; Alt+V se o seu terminal não deixar a imagem passar |

Dá para escrever enquanto o agente trabalha: ele lê o recado no próximo passo.

As abas no topo dão a tela inteira a cada assunto, com os contadores sempre à vista:

- **Conversa**.
- **Terminais**: cada comando, do agente, do time e seu, com a saída ao vivo. Os que ainda rodam vêm primeiro; o clique abre ou recolhe.
- **Time**: o que cada subagente faz ou entregou, o tempo e os tokens. Clique num deles para ver a conversa e escrever para ele.
- **Tarefas**: a lista, em que o clique risca um item, e o plano que você aprovou.
- **Edições**: os arquivos mudados, com o diff.

Quando o agente precisa de uma aprovação ou resposta, a tela volta sozinha para a conversa e, depois, para a aba em que você estava. `/panel` mostra um resumo disso tudo ao lado da conversa, a partir de 100 colunas.

Cada ação ocupa uma linha de resumo, sempre com o nome do arquivo ou o comando. Enquanto o modelo escreve um arquivo, a linha mostra quantas linhas já chegaram, e clicar nela mostra o texto chegando. Leituras seguidas viram uma linha só. O raciocínio aparece na linha de atividade; Ctrl+O mostra o texto dele na conversa.

Código aparece colorido nas respostas, nos arquivos escritos e lidos, enquanto o modelo escreve, e nos diffs: 190 linguagens, mais as parecidas (`.shader`, `.usf`, `.vue`, `.gd`, `.unity`...). Acima de 300 mil caracteres, sem cor.

Quando o agente termina, a caixa sugere até três próximos pedidos. O modelo da conversa lê seus pedidos, o código escrito, as saídas dos comandos, o que você negou e a última resposta, e escreve do seu jeito. É uma chamada à parte, de 2 a 6 mil tokens, que não entra na conversa. Digitar o começo de uma sugestão também a completa. `/suggestions` desliga.

As cores seguem o fundo do terminal, se ele souber responder; `/theme` escolhe na mão.

As edições mostram tudo que mudou nos arquivos desde a primeira ação da conversa, inclusive o que você mesmo alterou.

## Comandos

Digite `/` para ver a lista. Os nomes são em inglês em qualquer idioma.

| Comando | O que faz |
| --- | --- |
| `/undo` | volta arquivos e conversa para antes do último pedido |
| `/diff` | o que mudou nos arquivos (Ctrl+E); [recuse um trecho](#revisar-e-entender), ou `/diff guide` para uma ordem de leitura |
| `/explain`, `/why` | [explica as mudanças](#revisar-e-entender); que pedido escreveu uma linha |
| `/review`, `/advisor` | revisa suas mudanças ainda sem commit, também [com outros modelos](#revisar-e-entender); um segundo modelo para consultar |
| `/rules`, `/hidden` | [suas regras viram travas](#regras-que-seguram), e o [texto que você não vê](#texto-escondido) |
| `/game` | [modo Game Dev](#modo-game-dev): liga e desliga |
| `/choices`, `/verify` | [o que ele decidiu sozinho](#conferir-o-agente), e se a resposta bate com o que foi feito |
| `/dedupe`, `/api`, `/map` | [código repetido, o que mudou para quem usa](#o-que-a-mudança-fez), e um mapa dela |
| `/prune`, `/merge` | [o que os testes não precisam](#quebrou-alguma-coisa), e um ensaio de merge |
| `/check`, `/mutate` | [o que funcionava ainda funciona?](#quebrou-alguma-coisa) e seus testes notariam um defeito |
| `/best` | [várias tentativas](#comparar-modelos-e-tentativas) do mesmo pedido, e fica uma |
| `/lsp` | [servidores de linguagem](#entender-o-código) |
| `/queue`, `/schedule` | [pedidos um depois do outro, ou na hora marcada](#fila-e-agenda) |
| `/add-dir` | [outra pasta](#várias-pastas) na conversa |
| `/secrets`, `/hooks`, `/packages` | [segredos escondidos](#segredos), [seus próprios comandos](#hooks) em pontos fixos, [pacotes novos](#pacotes-e-ensaio) |
| `/model`, `/effort`, `/fast` | modelo, esforço de raciocínio e modo rápido |
| `/plan`, `/dual` | [modo plano](#planejar-com-um-modelo-implementar-com-outro), e um modelo para planejar com outro para implementar |
| `/goal` | [trabalha por horas](#trabalho-de-horas) até cumprir |
| `/team` | [divide o trabalho](#time-de-subagentes) entre subagentes |
| `/todo` | a [lista de tarefas](#perguntas-e-tarefas) |
| `/budget` | [limite de gasto](#gasto) por pedido |
| `/compact`, `/context` | libera contexto, ou limita quanto usar; `/compact pick` deixa você [escolher o que fica](#contexto-e-compactação) |
| `/init` | cria o `AGENTS.md`, ou confere com o código o que você já tem |
| `/trim` | tira os [comentários desnecessários](#comentário-desnecessário) do último pedido |
| `/new`, `/resume` | começa uma conversa, ou abre uma anterior: `/resume all` lista as de todas as pastas, e com um texto procura no que foi dito |
| `/github` | issues, pull requests e CI do repositório, pelo seu [`gh`](https://cli.github.com): entrega um deles ao agente para resolver, revisar ou consertar |
| `/music` | músicas inteiras e livres (Audius), shows (Internet Archive), rádios do mundo todo e os seus arquivos: `/music lofi`, `/music radio jazz`. `/music working` toca só enquanto o agente trabalha. O Windows toca sozinho; no macOS e no Linux precisa do mpv, do ffmpeg ou do VLC |
| `/news`, `/errors` | o que mudou em cada versão, que também aparece depois de atualizar; os erros do NewCodex, guardados só no seu computador, com um relatório para copiar |
| `/rename`, `/pin`, `/delete` | dá um nome a esta conversa, deixa no começo do `/resume` ou apaga do disco |
| `/skills`, `/memory`, `/learned`, `/learn` | [skills](#skills), [memória](#memória) e [o que ele aprendeu](#aprende-com-o-que-deu-certo) |
| `/agent`, `/discuss` | [conversa com o Claude Code e outros agentes](#outros-agentes), e põe modelos para discutir um assunto |
| `/anthropic` | [Claude](#anthropic) com a sua chave de API |
| `/mcp`, `/openrouter`, `/decisions` | servidores [MCP](#mcp), [OpenRouter](#openrouter) e quem aprova os comandos |
| `/opencode` | os modelos das contas do seu [OpenCode](https://opencode.ai) em `/model`: Copilot, SuperGrok, OpenCode Go e outras. Precisa do OpenCode 2, com login por `opencode auth login`; ele é só o motor, com as ferramentas, as permissões e o `/undo` daqui, e o NewCodex nunca vê os logins dele |
| `/window` | deixa o agente [usar uma janela](#ver-e-usar-uma-janela) |
| `/paste`, `/view`, `/images` | [imagens](#imagens): colar, mostrar e como desenhar |
| `/auto`, `/bypass` | pergunta menos, ou [não pergunta nada](#segurança) |
| `/copy`, `/export` | copia a última resposta; salva a conversa em Markdown |
| `/status` | contexto, cache, consumo e servidores |
| `/usage` | quanto de cada assinatura já foi, quando volta, se acaba antes disso no ritmo de agora e os saldos: Claude, ChatGPT (pelo Codex instalado), OpenRouter e as contas do OpenCode. Pergunta a cada programa, com o login dele, e não gasta cota |
| `/account` | [várias contas](#várias-contas), como pessoal e trabalho |
| `/language`, `/theme`, `/panel`, `/suggestions`, `/timestamps`, `/buddy` | a tela; o `/buddy` é um companheiro opcional ao lado da caixa, que reage a testes e perguntas, sem modelo no meio |
| `/help`, `/exit` | todas as teclas; fecha |

Uma skill se chama com `/nome` ou `$nome`. Se o nome dela também for de um comando, como `review` ou `plan`, use `$nome`.

## Idiomas

![A tela de boas-vindas: o logo do NewCodex, os três passos e a escolha do idioma](https://raw.githubusercontent.com/viniciusdev772/newcodex/main/docs/boas-vindas.png)

A tela segue o idioma do sistema: inglês, português ou espanhol, e inglês para os demais. `/language` troca, `newcodex --lang en` troca só naquela execução. A escolha feita nas boas-vindas ou com `/language` fica guardada.

Os nomes antigos dos comandos, em português (`/desfazer`, `/compactar`, `--plano`...) continuam funcionando, mas não aparecem mais na lista.

Na primeira vez, uma tela de boas-vindas pergunta o idioma e a conta, em três passos. Ela copia ou reabre o endereço do login, pode ser cancelada em qualquer ponto e, por SSH, mostra o túnel a abrir ou pede o código. A animação para sozinha; `NO_MOTION=1` a desliga.

Para acrescentar um idioma: uma linha em `src/idioma.mjs` e um arquivo em `src/idiomas/`. Os testes apontam o que falta traduzir.

## O harness

Cada regra responde a uma reclamação recorrente nas issues do openai/codex.

| Reclamação | O que o NewCodex faz |
| --- | --- |
| Para no meio ou diz "pronto" sem testar | Antes de encerrar, cobra uma vez cada: passo aberto no plano, código alterado sem nenhum comando depois, resposta vazia ou só de progresso. Se você falou com ele durante o trabalho, vale o que você disse: só a resposta vazia é cobrada |
| Fica preso enquanto um build ou servidor roda | Põe o comando em segundo plano, segue com o resto e é avisado quando ele acaba. Se algum ainda roda no fim, tem de esperar, parar ou contar a você. Esc para os do pedido atual; fechar a conversa para todos |
| Falta de `/undo` e `/rewind` | `/undo` volta arquivos e conversa, inclusive o que o shell apagou, e preserva o que você mudou depois |
| Ação destrutiva não pedida | `rm -rf`, `git reset --hard`, `taskkill` e parecidos perguntam mesmo no modo automático; só o [`/bypass`](#segurança) os libera |
| Troca silenciosa de modelo | Avisa quando o servidor informa um modelo diferente do escolhido |
| `AGENTS.md` de subpasta ignorado | Entregue ao modelo quando ele toca na pasta |
| Apaga o que outro mudou | Um arquivo que mudou no disco depois que o agente o leu, por você, outro agente ou outro NewCodex, não pode ser sobrescrito nem apagado antes de ser lido de novo. Edição pontual passa |
| Dois agentes na mesma pasta | Avisa você quando outro NewCodex está aberto na pasta, e uma vez por arquivo que os dois editarem em 10 minutos. Nada é bloqueado |
| Insiste na mesma tentativa | Avisa o modelo na 3ª repetição idêntica e para na 8ª |
| Gasto de cota | Prompt e ferramentas curtos, leituras em paralelo, saída longa em arquivo em vez de no contexto, e [um programa](#programas-que-chamam-ferramentas) no lugar de muitas chamadas |

### Prova, e não promessa

O agente diz "todos os testes passam" depois de pular um, ou "isso já falhava" sem ter olhado. O NewCodex mede, sem modelo no meio, pelos códigos de saída e pela foto que ele já guarda para o `/undo`:

- **Teste afrouxado.** No fim do pedido, compara os testes com o que eles eram: caso ou verificação que sumiu, foi comentado, pulado, isolado com `.only` ou que nunca falha. Você vê no fim do pedido.
- **O código antigo como testemunha.** `run_before` roda um comando numa cópia temporária do código de antes do pedido. Separa a falha antiga da nova e mostra se um teste novo falha mesmo sem a correção. O seu projeto não é tocado; as dependências são ligadas, não copiadas.
- **O último teste ou build.** Se passou, falhou, falha também no código antigo, ou rodou antes da última mudança.
- **Cano não é aprovação.** `npm test | tail` esconde a falha, então não conta como aprovado.

O resumo de cada pedido termina com o que foi medido, por exemplo:

```
✓ npm test passou, e o mesmo teste falha no código de antes deste pedido
! testes pulados: 1 em cart.test.js
```

Isto só informa você: reconhecer um teste pelo texto é palpite, então nunca cobra nem interrompe o modelo. Os limites: ele reconhece as ferramentas e os nomes de arquivo de teste mais comuns, um valor esperado trocado por outro errado só aparece com [`/check tests`](#quebrou-alguma-coisa), e o teste rodado por um subagente não conta como do principal.

### Comentário desnecessário

Quando pelo menos 8 das linhas novas, e um quarto do código novo, são só comentário, o resumo do pedido diz. A conta usa a gramática de cada linguagem: um `#` dentro de um texto ou um `//` num endereço não contam, nem o comentário que só mudou de lugar.

`/trim` pede ao agente para tirar os que repetem o código e manter os que explicam um porquê, licenças, documentação e diretivas de ferramentas, sem mudar código. `/undo` desfaz. Até você usar o comando, o modelo não fica sabendo de nada.

## Revisar e entender

No `/diff`, N e P andam entre os trechos da mudança. Espaço marca um como visto, **X recusa**, Shift+X recusa o arquivo, Shift+A recusa tudo o que não foi marcado, U traz de volta a última recusa e C manda um comentário ao agente. A recusa só mexe num arquivo que ainda é o que você estava vendo, e o restaura byte por byte. O agente fica sabendo o que você recusou, para não refazer.

- `/diff guide` sugere uma ordem de leitura, por que cada trecho importa e onde está o risco. É uma chamada a um modelo leve.
- `/explain` diz o que mudou no comportamento, por quê e o que pode quebrar. `/explain quiz` também confere se você entendeu.
- `/why src/a.js:42` mostra que pedido escreveu aquela linha, nesta conversa ou numa anterior, sem modelo no meio.
- `/review with a:high,b on main` manda a mudança a até quatro modelos em paralelo, que só podem ler. O principal confere cada achado no código e conta só os confirmados, e quem achou. `/review fix` corrige. Modelos diferentes acham defeitos diferentes; nenhum é garantia.
- `/advisor <modelo:esforço>` dá uma segunda opinião nas decisões que importam, até 3 por pedido. O modelo principal continua com a conversa e o cache. `/advisor plan` o faz ler cada plano antes de você.

Você confirma uma vez antes de o seu código ir para uma empresa que não é a do modelo principal.

## Quebrou alguma coisa?

`/check add npm test` guarda uma conferência do projeto, e `/check` roda todas de novo. Quando uma falha, ela roda também no código de antes do pedido, numa cópia, e você fica sabendo se **este pedido quebrou**, se já falhava ou se é instável. `/check auto` faz isso depois de cada pedido que muda código; o agente só é avisado de uma quebra medida.

`/mutate` muda uma coisa por vez no código que o agente acabou de escrever, numa cópia temporária, e lista o que nenhum teste percebeu. O código alterado roda com as suas permissões: se os seus testes mexem num banco de dados ou em arquivos fora do projeto, isso é de verdade.

`/check tests` roda os testes **como eram antes do pedido** no código novo, quando ele mudou testes que já existiam. Onde um teste antigo falha, você vê as linhas: o valor esperado foi trocado para combinar com o código, ou o comportamento mudou de propósito. Quem julga é você.

`/prune` desfaz um trecho da mudança por vez, em cópias, e mostra os que nenhum teste percebeu. Você tira com X no `/diff`. "Nenhum teste percebeu" não é "inútil": num [estudo](https://arxiv.org/abs/2611.34875), só 46% do código que um método assim tirou era mesmo desnecessário.

`/merge main` ensaia um merge com as suas mudanças ainda sem commit e não toca em nada do repositório. Lista os conflitos e, se não houver, roda a sua conferência no resultado: dois lados podem passar sozinhos e falhar juntos.

## Regras que seguram

`/rules não mexa em migrations/` transforma a sua frase numa trava. Antes de ligar, você vê o que ela pega e o que não pega. Daí em diante quem segura é o NewCodex, não o modelo, em todos os modos, inclusive no `/bypass`, nos subagentes e no `/best`. Uma trava pode valer para edição, leitura, uma ferramenta, um comando, pacotes novos, ou um comando que precisa passar antes de o pedido terminar. Em [20.574 sessões reais](https://aclanthology.org/2026.emnlp-main.1011.pdf), desrespeitar uma instrução explícita foi a falha mais comum.

- Funciona também sem modelo: `/rules add edit migrations/`, `/rules add command git push`, `/rules add check npm test`.
- "Escreva código limpo" não pode ser trava. Ele diz isso, e oferece pôr a linha no seu arquivo de instruções.
- O que um comando muda só se sabe depois: o disco é medido, você é avisado, e `/rules restore` traz os arquivos de volta. Não é sandbox, e não vê o que um script roda por dentro.

## Conferir o agente

Os dois vêm desligados. Cada um é uma chamada a um modelo leve, de uns 5 mil tokens num pedido comum (estimativa), e pode errar.

- `/choices` lista o que o agente decidiu sem te perguntar, cada item ligado a uma linha da mudança ou a uma frase da resposta. Escolher outra opção manda a correção.
- `/verify` compara a resposta final com o registro de comandos, códigos de saída e mudanças, e mostra o que não bate, como `diz "todos os testes passam"; npm test saiu com código 1`. Num [estudo](https://arxiv.org/abs/2611.25760), 37% dos relatos dos agentes tinham ao menos uma afirmação falsa ou sem apoio.

`/choices on` e `/verify on` fazem isso no fim de cada pedido.

## O que a mudança fez

Medido no código, sem modelo, em JavaScript, TypeScript, Python, Go, Java, C#, PHP, Ruby, Rust e C/C++.

- **Código repetido.** O resumo avisa quando uma função nova repete uma que o projeto já tinha, mesmo com outros nomes. `/dedupe` pede ao agente que reaproveite.
- **O que mudou para quem usa.** `/api` lista opções, comandos, rotas, variáveis de ambiente e funções exportadas que entraram, saíram ou mudaram.
- **Mapa.** `/map` desenha quais dos arquivos mudados usam quais, marca as ligações novas e aponta pastas que nunca tinham dependido uma da outra. Clique num arquivo para ver o que mudou nele.

## Comparar modelos e tentativas

`newcodex bench add <commit>` transforma uma correção passada em tarefa: parte de antes do commit, esconde os testes dele do agente e prova, sem modelo, que a conferência separa o certo do errado. `newcodex bench --models a:low,b:high` roda as tarefas e compara acerto, tempo e gasto. Quem decide é o código de saída da conferência, nunca o que o modelo diz, e ele avisa quando a amostra é pequena. As tarefas ficam em `.newcodex/bench.json`, e ele mostra os comandos delas e pergunta antes de rodar qualquer coisa.

`/best 3 <pedido>` faz de 2 a 4 tentativas, cada uma na sua cópia, e só a escolhida entra no projeto. Custa mais ou menos o mesmo que fazer o pedido esse número de vezes.

As cópias não têm remoto nem histórico do Git, MCP ou memória. Não são sandbox: um script que monte o caminho verdadeiro por conta própria ainda alcança o projeto.

## Entender o código

Com um servidor de linguagem no computador ou no projeto, o agente vai direto a uma definição, acha todos os usos, vê tipos e erros, e renomeia um símbolo no projeto inteiro, mostrando antes o diff todo. `/lsp` lista o que foi achado. O NewCodex não instala nada, e a primeira partida pergunta a você, porque um servidor pode rodar código do projeto. Depois de uma edição, o agente fica sabendo só dos erros que ela criou; `/lsp errors off` desliga.

O agente tem também um depurador de verdade: no comando que você já usa (scripts do npm, jest, vitest, pytest, TypeScript por source map), ele anota expressões cada vez que uma linha roda, para onde uma exceção foi lançada, com as variáveis, e mostra onde um programa ficou preso. Node e Python não precisam instalar nada; Go usa o `dlv`, C, C++ e Rust usam o `lldb-dap`, e C# usa o `netcoredbg`, se você os tiver.

O agente também usa programas que precisam de um terminal: `npm init`, `git rebase -i`, vim, um console de Python. Sem módulo nativo: ConPTY no Windows, `python3` ou `script` nos outros. Quando o programa esconde o que se digita, **você** digita a senha direto nele, e o modelo nunca a vê. Na aba Terminais você acompanha ao vivo; clique para digitar, Ctrl+] para sair.

## Fila e agenda

`/queue <pedido>` roda pedidos inteiros, um depois do outro. Se o limite do plano acabar e o servidor disser quando volta, ela espera e continua. Para quando algo falha ou precisa de você, e sobrevive a fechar o programa. `/queue new` usa uma conversa nova.

`/schedule in 30m`, `18:30`, `every 1h` ou `every day 9:00`, seguido do pedido, roda com o NewCodex aberto. `/schedule --os` roda com ele fechado, pelo Agendador de Tarefas do Windows, launchd ou cron, depois de mostrar exatamente o que será registrado. As repetições param depois de 20 vezes, se você não renovar.

## Várias pastas

`/add-dir ../api`, ou `--add-dir ../api`, põe outra pasta ou repositório na conversa: mesmas permissões, busca, `@`, `AGENTS.md`, `/diff` e `/undo`. Os comandos continuam começando na pasta do projeto, e as skills, hooks e servidores MCP da outra pasta não são carregados. `/timestamps on` mostra a hora de cada mensagem.

## Várias contas

`newcodex login --account work` acrescenta uma conta, e `/account` lista e troca. `/account use work here` faz uma pasta abrir sempre com aquela, e `--account work` vale para uma execução. Cada conta tem o próprio login, as próprias conversas e a própria chave do OpenRouter; memória, skills aprendidas e logins de MCP são de todas.

Trocar começa uma conversa nova, porque o raciocínio guardado do modelo é da outra conta, e `/resume` reabre a antiga com a conta dela. Remover uma conta fecha o acesso às conversas dela. O NewCodex nunca troca sozinho: os termos da OpenAI proíbem contornar limites de uso.

## Gasto

A linha de atividade e o resumo mostram quanto cada pedido usou: tokens enviados fora do cache mais os gerados, que é o que pesa na cota, com o time incluído.

`/budget 200k` limita cada pedido, e `/budget $2` faz isso em dólares, só para modelos do OpenRouter. No limite, o agente para entre um passo e outro, nunca no meio de uma ação, e pergunta: mais um tanto igual, sem limite neste pedido, ou arrematar. Sem ninguém para responder, no `exec` ou num objetivo com você longe, ele deixa o projeto funcionando e diz o que falta. O `exec` então sai com o código 2, e `/goal continue` retoma um objetivo. Para uma execução: `--budget 200k` ou `--budget 2usd`.

`/effort auto` deixa um modelo leve, o Luna no plano ChatGPT, escolher o esforço antes de cada pedido. `/model auto` escolhe também o modelo, no primeiro pedido, e fica com ele a conversa inteira; só vale para os modelos do plano ChatGPT. Os dois vêm desligados. Cada escolha custa cerca de 250 a 1.900 tokens e no máximo 4 segundos; se falhar, o pedido segue como estava. Trocar de esforço no meio da conversa faz o servidor lê-la de novo, então quem escolhe é instruído a só trocar quando valer mesmo a pena. O `/dual` manda no modo plano, e escolher à mão desliga o automático.

## Contexto e compactação

Usa o máximo do modelo, 872 mil tokens (o Codex usa 272 ou 500 mil por padrão), e compacta ao chegar em 90%. Acima de 272 mil a API cobra o dobro, e o plano pode gastar mais cota: `/context` baixa o limite e `/compact` libera espaço na hora.

A compactação deixa três coisas no lugar da conversa:

1. **O resumo nativo da OpenAI**, que guarda o raciocínio, mas perde valores exatos.
2. **Uma ficha escrita pelo harness**, sem modelo no meio: seus pedidos palavra por palavra, arquivos mudados e lidos, comandos e seus códigos de saída, o que você negou, o plano e as últimas respostas.
3. **O caminho da transcrição completa**, onde o agente procura o que faltar.

`/compact pick` mostra o que mais pesa na conversa (arquivos lidos, saídas de comandos, resultados de MCP, respostas) e você marca o que volta palavra por palavra, até um tamanho que ainda deixe espaço para trabalhar. Volta como saída de ferramenta, e não como instrução. A compactação seguinte tira, se você não marcar de novo.

A conversa vai por WebSocket, com HTTP de reserva. Medido em dezembro de 2026 nesta rota, ~97% do histórico sai do cache por WebSocket; por HTTP, quase só as ferramentas. Pelo mesmo motivo, o histórico nunca é reescrito: trocar de modelo só acrescenta uma mensagem.

O cache pertence à conexão. Por isso, numa conversa grande, o Esc não a fecha: a resposta interrompida termina em segundo plano, ignorada, por até 30 segundos, e o pedido seguinte reaproveita a conexão. Numa conversa de 32 mil tokens, o pedido depois de um Esc foi de 28.231 tokens fora do cache para 18.

## Programas que chamam ferramentas

Em vez de chamar as ferramentas uma a uma, o modelo pode escrever um programa em JavaScript que chama muitas delas. Só o que o programa imprime volta para o contexto; o resultado de cada chamada fica fora dele.

Quem decide quando usar é o modelo: a mesma ação em muitos itens (renomear 150 objetos por MCP), ou muitos resultados dos quais só uma parte pequena interessa. Para uma ou duas chamadas, ele chama as ferramentas direto. Se pedir muitas chamadas de MCP iguais à mão, só a primeira roda, e ele é avisado para escrever um programa para as outras. Isso acontece uma vez por pedido: se precisar mesmo ler cada resultado, ele manda de novo e elas rodam.

Medido renomeando e conferindo 40 objetos por MCP: o GPT-6.3 Astra foi de 68 para 22 segundos, com um terço dos tokens fora do cache. O GPT-6 Luna foi de 63 para 34 segundos, também com um terço dos tokens, e acertou 5 de 5 vezes; antes, 4 de 5. São poucas execuções.

- Cada chamada passa pelas mesmas aprovações de uma direta. Se você negar uma, dali em diante aquele programa só pode ler o projeto: não edita, não roda comando nem chama MCP, nem no modo automático. As que pedem aprovação, rodam um comando ou editam arquivos aparecem como ações próprias.
- O programa em si não tem acesso a arquivos, rede nem processos. Ele só alcança as ferramentas.
- Esc para o programa.
- Na tela ele ocupa uma linha, com as chamadas já feitas e, no fim, o tempo e quantas falharam. O clique mostra o código e o que ele imprimiu.

## Ver e usar uma janela

`/window` (só no Windows) deixa o agente ver e usar **uma** janela que você escolhe, com mouse e teclado: jogar o jogo que ele acabou de fazer, conferir um visual, usar um programa sem linha de comando. `/window` de novo desliga. Para o que tem MCP, arquivo ou comando, esses caminhos continuam mais rápidos e certos.

Quem age é um piloto: o GPT-6.1 Terra no modo rápido (que gasta mais cota), numa conexão WebSocket só dele, já aberta e com contexto curto. O modelo da conversa diz o objetivo e julga o resultado, com quadros de como foi. O piloto começa a agir antes de a resposta terminar e segura a tecla entre uma olhada e outra. Pelo OpenRouter, age o próprio modelo da conversa.

Medido num jogo de navegador, só o piloto, poucas execuções: três moedas paradas em 12 segundos; três em movimento em 29 a 42; escrever um nome e enviar em 4. São cerca de 1,5 segundo por volta: serve para andar, perseguir e preencher, não para jogo de reflexo.

Uma barra em cima da tela mostra o que ele faz, recebe pedidos e tem os botões Permitir, Não e Parar. "Ditar" abre o ditado do Windows (Win+H), que manda a sua voz à Microsoft. A barra não aparece nas fotos, e o modelo não consegue clicar nela. Ele também pode desenhar na sua tela um círculo com uma frase, para mostrar onde clicar.

- **Só aquela janela.** As fotos mostram ela e os menus dela; o que for de outro programa por cima sai coberto de preto. Clique e tecla só saem se ela estiver na frente. Terminais, editores com terminal e gerenciadores de senha não podem ser escolhidos.
- **Você para quando quiser.** Mexer no mouse interrompe na hora. Em "Agir sem perguntar", ele espera você largar o mouse e continua; em "Perguntar antes de cada objetivo", a próxima ação pergunta. Esc e o botão Parar encerram o pedido, também com a janela na frente.
- **Pergunta antes do que não tem volta**, mesmo se você liberou o resto ou está no automático: botão com nome como Enviar, Excluir ou Comprar, Enter num campo de texto, Delete, e o que o modelo disser que é delicado. Em campo de senha ele não digita.
- **O limite disso:** a trava lê o nome do botão pela acessibilidade do Windows. Um botão desenhado dentro de um jogo, ou só com um ícone sem nome, passa sem ela reconhecer; ali sobra o aviso do modelo. Não use numa janela em que um clique errado custe caro.
- **As fotos vão para o provedor do modelo** e ficam gravadas na conversa, no seu computador. Não deixe dados pessoais naquela janela.

## Planejar com um modelo, implementar com outro

Shift+Tab (ou `/plan`, ou `newcodex --plan`) liga o modo plano: o agente lê o código, não muda nada e apresenta um plano. Aí você escolhe implementar, compactar e implementar, implementar com um time, implementar sem perguntas, ou escreve o que mudar. Compactar serve para quando a investigação já encheu o contexto: ela sai, e o plano aprovado fica por inteiro.

`/dual high low` usa esforço alto para planejar e baixo para implementar. Também aceita modelos: `/dual gpt-6.3-astra:high gpt-6-luna:low`. `/dual off` volta a um só.

No modo plano, edição é recusada pelo harness, não só pelo prompt. Comando que não seja claramente de leitura pergunta, mesmo com o automático ligado.

## Perguntas e tarefas

**Perguntas.** Quando a escolha é sua e o projeto não responde, o agente pergunta com opções: Enter ou o número escolhe, espaço marca várias, e dá para escrever outra resposta ou deixar com ele ("Decida por mim"). Várias perguntas vêm num diálogo só, uma aba para cada: ← e → andam entre elas, e você revisa as respostas antes de enviar. Escreva algo e tecle Tab para juntar como nota à opção em destaque. A opção que o agente recomenda vem marcada, e uma que se compara no olho (um layout, um trecho de código) mostra uma prévia. Vale em todo modo, inclusive no `/bypass`. No `exec`, ou num objetivo sem resposta em 3 minutos por pergunta, ele decide pelo mais seguro e conta no fim.

**Tarefas.** A lista da aba Tarefas é dos dois. Em trabalho longo o agente põe os passos dele e marca à medida que faz; com um time, o item de cada agente fica em andamento quando ele começa e feito quando ele termina, sozinho. Embaixo de cada item a aba mostra quantos agentes trabalham nele e os nomes, e quem espera, perguntou ou terminou; clicar nesse trecho abre a aba Time. Se a lista ficar parada, o agente é avisado de como ela está. Clicar para riscar é opcional. Com `/todo corrigir o login` você põe os seus, um por linha, inclusive com ele trabalhando: ele vê no próximo passo. `/todo` sozinho mostra a lista, risca, tira e manda fazer. O que você pôs continua nela até estar feito, mesmo que o modelo esqueça, e ele é cobrado antes de encerrar. A lista volta com `newcodex resume`.

## Anthropic

`/anthropic` (ou `newcodex anthropic login`) conecta o **Claude Opus 5.6** e o **Claude Sonnet 5.6** com a sua própria chave de API, criada no [Claude Console](https://platform.claude.com/settings/keys). A chave é digitada escondida, conferida com uma chamada que não custa nada e fica só neste computador. Uma variável `ANTHROPIC_API_KEY` também serve. Os dois aparecem em `/model`, com todas as ferramentas do NewCodex, e se misturam com os outros no `/dual`, `/advisor`, `/review with` e `/best`.

- **É cobrado por uso**, na sua conta do Console. O rodapé mostra uma estimativa em dólares, pelos preços de 30/12/2026, e `/budget $2` põe um limite por pedido. A sugestão do próximo pedido também custa um pouco; `/suggestions` desliga.
- **A assinatura do Claude não funciona como chave**, mas funciona [pelo Claude Code](#claude-com-a-sua-assinatura). A Anthropic [não permite](https://code.claude.com/docs/en/legal-and-compliance) que outros programas a usem. Os planos Max, Ultra e Team incluem [créditos mensais de API](https://support.claude.com/en/articles/17154008), que valem com uma chave.
- **Cada modelo tem o seu prompt**, com os textos que a Anthropic publicou para ele e linhas para os defeitos que o system card dele mediu. O que entrou, o que não entrou e por quê: [docs/prompting-claude.md](https://github.com/viniciusdev772/newcodex/blob/main/docs/prompting-claude.md).
- **Esforço.** No [FrontierCode 2.0](https://github.com/viniciusdev772/newcodex/blob/main/docs/prompting-claude.md), o Opus foi de 56% a 58% entre `low` e `max`, com 10 vezes o custo; o Sonnet, de 42% em `low` a 52% em `xhigh`. O Opus em `low` passou o Sonnet em `xhigh` e custou menos por tarefa.

## Claude com a sua assinatura

`claude-opus-5-6@plan` e `claude-sonnet-5-6@plan` em `/model` usam a sua assinatura do Claude. São modelos como os outros daqui: todas as ferramentas do NewCodex, `/team` e subagentes, `/goal`, `/review with`, `/best`, `/dual`, `/advisor`, Game Dev, `/compact`, `/undo`.

1. Instale o Claude Code e entre na sua conta uma vez: `npm install -g @anthropic-ai/claude-code` e depois `claude`.
2. Escolha o modelo em `/model`, ou Claude em `newcodex setup`. Não precisa de conta do ChatGPT.

- **Como funciona.** O NewCodex abre o Claude Code do seu computador, sem modificação, só como motor: as ferramentas dele ficam desligadas, as do NewCodex entram por um servidor MCP local, e quem as roda é o NewCodex, com as suas regras e aprovações. O login fica no Claude Code; o NewCodex nunca o vê. A `ANTHROPIC_API_KEY` fica de fora, e por isso ele não cobra por uso.
- **Usa os limites do seu plano.** Cada subagente é outra conversa no mesmo plano. Um aviso aparece perto do limite, e o `/goal` espera ele voltar.
- **Se um filtro de segurança passa o pedido a um Claude mais antigo**, o que o Claude Code faz sozinho, um aviso conta, e o seu próximo pedido volta ao modelo que você escolheu.
- **Limites.** Contexto de 1 milhão de tokens; `/context max` usa tudo, e um número menor compacta antes. PDF vai como texto. Depois de compactar, ou vindo de outro provedor, ele parte do registro escrito. Leia os [termos](https://code.claude.com/docs/en/legal-and-compliance) da Anthropic, que podem mudar. `NEWCODEX_CLAUDE` aponta para outro programa `claude`.

## Outros agentes

O NewCodex conversa com outros agentes instalados no seu computador, cada um com a conta dele, e eles conversam entre si.

- **Ligar um.** `/agent add claude` usa o Claude Code que você já tem, com a sua assinatura do Claude, pelo login dele: o NewCodex nunca o vê. `/agent add gemini gemini --acp` liga qualquer agente que fale [ACP](https://agentclientprotocol.com), como Gemini, Copilot, OpenCode ou Codex: diga o comando que o abre. `/agent` sozinho lista e tira.
- **Falar com ele.** `@claude por que este teste falha?` vai direto a ele, sem chamar o modelo principal, que ainda lê a resposta no seu próximo pedido. Vale também em `newcodex exec "@claude ..."`.
- **Ele ganha as ferramentas do NewCodex.** Por um servidor MCP local, o agente também tem o que as dele não fazem: rodar uma conferência no código de antes do pedido, o depurador, um terminal de verdade, imagens, o servidor de linguagem, a memória, perguntas com opções, os seus servidores MCP e, no Game Dev, o guia e o `play_game`. Cada chamada segue as suas regras e aprovações. Um agente ACP precisa aceitar MCP por HTTP.
- **O modelo também fala com ele.** Um modelo da OpenAI ou do OpenRouter pode pedir uma segunda opinião ao Claude ou passar uma parte a ele, até 12 mensagens por pedido, e o Claude pode perguntar de volta a esse modelo, até 5 por mensagem.
- **`/discuss claude,gpt-6.3-astra como dividir este módulo`** põe de dois a quatro deles, agentes ligados ou modelos da sua lista, para discutir só lendo o projeto. Falam um de cada vez até concordarem, ou por 4 rodadas, e o modelo principal conclui. Sem nomes, o modelo atual conversa com os agentes que você ligou.

O que um agente pede para fazer passa pelo mesmo caminho de tudo: suas `/rules`, modo plano, hooks, aprovações e `/undo`. Os limites: o que ele faz sem pedir, como ler arquivos ou o que você já liberou nas configurações dele, não é conferido antes, e os segredos que ele lê por conta própria não ficam escondidos dele. Cada agente gasta a cota dele. Fontes e escolhas: [docs/acp.md](https://github.com/viniciusdev772/newcodex/blob/main/docs/acp.md).

**Dentro de um editor.** `newcodex acp` roda o NewCodex em qualquer editor que fale ACP. No Zed, em `settings.json`:

```json
{ "agent_servers": { "NewCodex": { "type": "custom", "command": "newcodex", "args": ["acp"] } } }
```

## OpenRouter

`/openrouter` (ou `newcodex openrouter login`) abre o [login oficial](https://openrouter.ai/docs/guides/overview/auth/oauth) no navegador. Você autoriza, e o NewCodex recebe uma chave da sua conta, sem ver a sua senha. Na página dá para pôr um limite de gasto e uma validade. Por SSH, `newcodex openrouter login --code` mostra o endereço e pede o código que a página der.

Os cerca de 300 modelos de lá que aceitam ferramentas entram em `/model`, com o preço; digite para filtrar (`claude 5`, `grátis`). Dá para usar só o OpenRouter, sem ChatGPT, trocar de um para o outro no meio da conversa e misturar os dois no `/dual`. O rodapé e o `/status` mostram quanto já custou. Ali cada chamada gasta os seus créditos, inclusive a sugestão do próximo pedido (`/suggestions` desliga; em modelo grátis ela já não roda) e a busca na web.

Fora da OpenAI não há resumo nativo na compactação: o próprio modelo escreve o dele, junto da ficha exata. O raciocínio cifrado de um modelo não passa para outro; o resto da conversa passa.

### Quem aprova os comandos

Com o OpenRouter conectado, um [modelo de decisão](https://openrouter.ai/docs/guides/features/decisions) julga os comandos de shell. Não é um modelo que conversa: ele responde só com probabilidades, em cerca de 0,3 segundo e por uma fração de centavo. São duas perguntas, da [receita oficial](https://openrouter.ai/docs/cookbook/coding-agents/auto-approve-permission-prompts-with-jev): dá para desfazer? Faz parte do que você pediu?

| Situação | O que acontece |
| --- | --- |
| Comando que pediria aprovação | Com 90% ou mais na primeira e 80% na segunda, roda sem perguntar. Senão, pergunta a você, com as notas à vista |
| Modo automático | Ele não aprova nada. Só chama você quando o comando não tem volta **e** foge do pedido |
| `rm`, `git push`, publicação, deploy, rede, credencial, caminho fora do projeto, código embutido (`node -e`, `$(...)`) | Nunca é aprovado por modelo, seja qual for a nota. Essa lista fixa é a barreira; a nota não é |
| Modo plano, ou modelo de decisão fora do ar | Tudo como antes: você decide |

Script do `package.json` é lido antes: `npm run envia` conta como o que ele de fato roda. `make` e `.sh` são julgados pelo nome. A aprovação vale para aquela vez; nada vira regra.

O padrão é o Jev, na versão mais nova. `/decisions` troca por outro (há gratuitos) ou desliga. Para julgar, o comando e os seus três últimos pedidos vão para o OpenRouter, mesmo quando o modelo da conversa é o do ChatGPT. O que parece senha ou chave não é enviado.

## Trabalho de horas

`/goal 3h <o que precisa estar pronto>`, ou `newcodex exec --auto --goal "3h ..."`. O prazo é opcional. Cada regra responde a uma reclamação recorrente no Reddit e no GitHub sobre o Codex e o Claude Code.

| Reclamação | O que acontece aqui |
| --- | --- |
| Para no meio e diz que terminou | Uma conferência à parte compara o objetivo, item por item, com os arquivos mudados e os comandos rodados, e devolve o que falta. Até 12 vezes; para antes se não houver avanço |
| Bate no limite de uso e fica parado | Espera a cota voltar e retoma sozinho |
| Cai a internet | Tenta de novo por até 12 horas (vale também fora do objetivo) |
| Faz uma pergunta e espera até de manhã | O modelo decide pelo mais seguro e anota. Aprovação sem resposta em 3 minutos é **negada**, e o trabalho segue sem ela |
| O computador dorme | O Windows não suspende por inatividade enquanto ele trabalha. Fechar a tampa ainda suspende |
| Esquece a tarefa ao compactar e responde mensagem velha | O pedido em andamento volta inteiro e marcado como tal, com as notas do agente e os últimos passos palavra por palavra |
| Compacta em círculo e gasta a cota | Depois de compactar, há sempre 30 mil tokens de trabalho antes da próxima |
| Deriva do pedido depois de horas | O pedido, os passos abertos e as notas voltam a cada 40 passos (vale também fora do objetivo) |
| Mata comando demorado | Um comando pode levar até 8 horas, e esperar não gasta cota. O que passa do prazo continua em segundo plano em vez de morrer |

Esc interrompe. `/goal continue` retoma, mesmo depois de fechar o programa (`newcodex resume`). No `exec`, a saída tem código 2 quando a conferência não confirma.

Trabalho longo gasta cota longa. Comece com um prazo, use Git e, se puder, uma pasta ou máquina sem nada que você não aceite perder: não há sandbox.

## Time de subagentes

Por padrão, o agente principal faz o trabalho sozinho e só delega partes grandes e independentes; se você disser quantos agentes quer, ele segue. `/team <trabalho>`, ou a opção no fim do plano, pede um time. Os subagentes rodam em paralelo (4 por vez; `"agentes": 6` no `config.json` muda), e o principal responde às perguntas deles, confere o resultado e testa. Eles abrem as suas skills, inclusive as aprendidas, e leem as memórias; guardar e apagar memória fica com o principal.

Cada agente recebe do principal um plano próprio: o objetivo, o que já se sabe, os passos em ordem, os limites e como conferir o resultado. O harness acrescenta, sem modelo no meio, os seus pedidos (os muito longos cortados), o plano aprovado, as notas e decisões do principal, as ações que você negou, os arquivos já alterados, o que os outros agentes estão fazendo e o caminho da transcrição principal, para procurar quando faltar um detalhe.

O principal também pode copiar a conversa para um agente (mensagens inteiras, saídas longas de ferramentas cortadas). Isso custa a conversa de novo para cada agente que a recebe: na rota do ChatGPT, uma conexão nova quase não reaproveita o cache do prompt.

- **Todo agente tem as mesmas ferramentas do principal**: edita, roda comandos, pergunta a você, consulta o conselheiro, usa os seus servidores MCP e o `/window`, e pode criar os próprios agentes (até 40 numa conversa, todos juntos na aba Time).
- Enquanto um agente trabalha nos arquivos dele, nenhum outro os muda com as ferramentas de edição; um comando de shell passa por fora disso. No modo plano os agentes só leem, e as suas `/rules`, hooks e aprovações valem para todos.
- **Cada um pode trabalhar com um modelo**, de qualquer provedor que você conectou: ChatGPT, OpenRouter, Anthropic ou a sua assinatura do Claude. Diga no pedido (`/team refazer o login, Luna para ler e Opus para a parte difícil`) e o agente principal segue; se você não disser nada, ele usa o próprio modelo ou escolhe outro que sirva melhor à tarefa, vendo o que está disponível com `list_models`. Um modelo pago por uso pergunta a você uma vez por conversa, até no automático. A aba Time, o painel lateral e a conversa do agente mostram o modelo e o esforço.
- A aba Time mostra o que cada um faz, quanto gastou, quantos passos tem o plano dele e se recebeu uma cópia da conversa. Clique num agente para ver a conversa dele, que começa com o pedido e o plano que ele recebeu; o que você escrever ali vai para ele, e Esc volta.
- `/undo` reverte também o que o time fez. Esc na conversa principal para todos.

Cada agente gasta a sua cota. Para tarefa pequena ou no mesmo arquivo, um agente só sai mais barato.

## Hub

`newcodex hub [pasta]` abre uma página no navegador: um quadro com janelas de terminal, cada uma com o seu NewCodex. O painel ao lado diz o que cada agente está fazendo, destaca quem precisa de você e mostra o que eles conversam; clicar num agente leva à janela dele. Mova pela barra de título, redimensione pelo canto, amplie com um duplo clique na barra, crie outras (nome e pasta) e use zoom, "ver tudo" e "organizar lado a lado" no quadro. Uma janela nova já vem ligada às outras, se você não desmarcar; arraste do botão de fio de uma até outra para ligar, e clique no fio para desligar. Ctrl+C no terminal fecha o hub e os NewCodex dele. A disposição e os fios ficam em `~/.newcodex/hub.json`, e recarregar a página volta às janelas abertas.

- **Agentes ligados trabalham juntos.** Cada um sabe quem está ligado a ele e pode mandar uma mensagem, que chega no meio do trabalho ou, se o outro está parado, começa um turno. Quando o outro termina, a resposta final volta sozinha a quem pediu. Ela vai marcada como de outro agente, e não sua: não aprova nada, e cada NewCodex segue com o próprio modo de permissão. Só passa entre janelas ligadas por um fio.
- **Autonomia**, no pé do painel. **Autônomos** (o padrão): eles se chamam por conta própria quando o trabalho se divide, e abrem outros agentes, ligados ao mesmo time, no modelo deles ou em outro que escolham; o novo já recebe o contexto da conversa. Também interrompem e fecham agentes. Não há limite de turnos; o hub aceita até 64 janelas. **Sob pedido:** só quando você pede, ou para responder. **Pausados:** as mensagens ficam guardadas até você soltar. Esc numa janela segura as que chegam a ela até você escrever. Cada turno gasta cota.
- **Permissões.** Uma aprovação pendente para o agente, e o painel mostra que ele precisa de você. Para eles seguirem sozinhos, `newcodex hub --auto` (pergunta só ação destrutiva ou fora do projeto) ou `--bypass` (não pergunta nada). O agente que outro abre herda a permissão dele, também o modo plano; abrir um fora da pasta do projeto pergunta como qualquer ação de fora, assim como usar pela primeira vez um modelo pago por uso e fechar uma janela que você abriu.
- **Teclado:** Alt+N cria uma janela; Ctrl+Shift+Espaço sai do terminal para a barra de título; lá, as setas movem, Shift+setas redimensionam, Enter volta e Delete fecha. Enter no botão de fio de duas janelas as liga.
- **Segurança.** O servidor abre terminais, por isso só escuta em `127.0.0.1`, confere Host e Origin e pede um código aleatório em todo pedido. O código vai no endereço depois do `#`: quem tem o endereço inteiro controla os terminais. Em máquina dividida com outros usuários, saiba que no Linux e no macOS o comando que abre o navegador mostra esse endereço na lista de processos.
- Precisa de um terminal de verdade: o ConPTY do Windows, ou o `python3` no Linux e no macOS.

## Modo Game Dev

Para fazer jogos. Em `/model` (ou `/models`), escolha o modelo e aperte **Tab** para virar a chave **Game Dev**; Enter aplica os dois. `/game` liga e desliga direto, e `--game` vale para uma execução. Funciona com qualquer modelo e é afinado para o `gpt-6.3-astra`, o `claude-opus-5-6` e o `claude-sonnet-5-6`.

O que muda com ele ligado:

- **O que o agente busca.** Um jogo que dá para ganhar, perder e recomeçar com controles de verdade; jogável do começo ao fim com formas simples antes da arte; julgado pelo estado e por imagens, e não pela opinião do agente. Um ajuste num jogo que já existe continua sendo só um ajuste.
- **Ele joga o que fez.** `play_game` abre um jogo de navegador no seu Chrome ou Edge, sem janela, e joga com eventos reais de teclado e mouse. Volta com imagens, o estado do jogo, erros da página e tempo de quadro. Se o jogo mudou depois da última partida, o agente é avisado uma vez, e você vê isso no fim.
- **Um crítico de fora.** Em jogo novo, ele é orientado a pôr um subagente que não o fez para jogar como um jogador exigente.
- **Guias por engine**, lidos só quando precisar: Unreal 5.9, Godot 4.8, Unity 6.7, three.js, Phaser, Bevy, pygame-ce e Blender 5.3 por código, sem janela. A engine e a versão saem dos arquivos do projeto.
- **Esforço `xhigh`** no Astra e no Opus, `high` no Sonnet. O esforço que você fixou continua valendo. Gasta mais cota, ou mais dólares no Claude: `/budget` põe um limite.
- **Um corredor enquanto ele trabalha.** Só reage a fatos: arquivo editado, comando que passou ou falhou, subagentes trabalhando. Parado, nada se mexe, e `NO_MOTION=1` desliga as animações.

A página aberta por `play_game` não alcança outros sites, a menos que o agente os peça pelo nome, o que você vê ao aprovar. Isso não é um isolamento de verdade. `newcodex bench --game` compara resultados com e sem o modo.

Limites: `play_game` é para jogos de navegador; em Unreal, Unity e Godot o agente usa os comandos da própria engine. Se o jogo é gostoso de jogar, quem julga é uma pessoa. Não foi medido se o modo faz jogos melhores: a pesquisa por trás dele, com links, está em [docs/game-dev.md](https://github.com/viniciusdev772/newcodex/blob/main/docs/game-dev.md).

## Imagens

**Colar.** Ctrl+V com um recorte de tela (Win+Shift+S) copiado põe `[Imagem 1]` no lugar do cursor: "deixe o botão igual ao da [Imagem 1]". Arrastar arquivos para a janela, copiá-los no Explorer ou colar o caminho faz o mesmo, com várias de uma vez.

- A etiqueta se comporta como uma letra: Backspace tira a imagem, e a seta para cima ou o `/undo` trazem o pedido com ela.
- O modelo recebe também o caminho do arquivo, então dá para pedir "use a [Imagem 1] como logo".
- Acima de 2048 pixels ela é reduzida, com o tamanho original informado. Foto de celular é endireitada e BMP vira PNG (os três, só no Windows). Arquivo que não é imagem de verdade é recusado antes de entrar na conversa.
- No Windows Terminal, o Ctrl+V com imagem precisa da versão 1.25 ou mais nova. Nas anteriores e em outros terminais, use Alt+V. O Linux precisa do `wl-clipboard` ou do `xclip`. WSL, macOS e Linux ainda não foram testados de verdade.

Texto colado com mais de 8 linhas ou mil caracteres vira `[Texto 1 · 80 linhas]` na caixa e vai inteiro para o agente.

**Ver.** Imagem lida, gerada ou renderizada ocupa uma linha de resumo; o clique mostra a figura dentro da conversa e o atalho "abrir no app". `/view logo.png` mostra na hora. Aparece em qualquer terminal com 24 bits de cor, inclusive o do VS Code: o NewCodex desenha a imagem com blocos de texto coloridos. Quanto maior a janela, mais nítida. Onde o Sixel funciona de fato, como no Windows Terminal 1.22 ou mais novo, ela sai em pixels. `/images` escolhe na mão. PNG e SVG funcionam em qualquer sistema; JPEG, WebP, GIF e BMP, só no Windows.

Na resposta, `![descrição](arquivo)` sozinho numa linha vira a própria figura, e links abrem com um clique: endereço da web no navegador, imagem e documento no app, e o resto (código, programa) só aparece selecionado na pasta, sem executar. SVG recém-criado abre como desenho, com o código embaixo. Desenho transparente que sumiria no fundo do terminal ganha um fundo só na prévia.

**Gerar.** Peça normalmente: "gere uma textura de madeira em assets/madeira.png". A assinatura não libera geração de imagem para outros apps, então o NewCodex pede ao Codex oficial, que precisa estar instalado e conectado (`npm i -g @openai/codex`, `codex login`). Leva uns 20 segundos, gasta a cota de imagens do seu plano e aceita imagens de referência para editar. O Codex roda numa pasta vazia, só lendo e sem a sua configuração.

Sem o Codex, e com o [OpenRouter](#openrouter) conectado, a imagem vem de lá, paga por imagem: o pedido de aprovação diz isso, com o modelo. `/images by codex`, `/images by openrouter [modelo]` e `/images by auto` escolhem.

**Páginas.** Com `check_page`, o agente abre uma página do projeto no Chrome ou no Edge, sem janela, e recebe a imagem, os erros do console e o que um script devolveu. Com `web_fetch`, lê uma página pública em texto; um endereço da sua rede é recusado. As duas perguntam antes.

**Desenhar por código.** Para ícone, logo e diagrama, o modelo pode escrever SVG ou HTML, renderizar pelo Chrome ou Edge, olhar o resultado e corrigir. Não gasta cota de imagem.

## Skills

Pastas com um `SKILL.md`, no [formato aberto](https://agentskills.io) que o Codex e o Claude Code usam. São lidas de `.agents/skills`, `.codex/skills` e `.claude/skills`, no projeto e na sua pasta pessoal, e de `~/.newcodex/skills`. Nome repetido aparece uma vez; a do projeto vence.

O modelo recebe a lista e abre a que servir. Você chama com `/nome argumentos` ou citando `$nome` no pedido. `/skills` lista, `/skills texto` filtra e `/skills off nome` tira da lista. Comandos embutidos no `SKILL.md` (`` !`comando` ``) não rodam sozinhos: passam pela aprovação.

**Achar mais na internet.** `/skills find formulários pdf` procura no [skills.sh](https://skills.sh); sem palavras, sugere pela pilha do projeto, lida dos nomes de dependências e das extensões de arquivo, e pergunta antes de enviar esses nomes de tecnologia (nome do projeto, de pastas e de pacotes privados nunca saem). Escolher uma só baixa para mostrar: de onde vem, os arquivos e tamanhos, os scripts, o texto que não aparece na tela e o `SKILL.md` inteiro. Nada é gravado sem o seu sim, neste projeto (`.agents/skills`) ou para todas as pastas (`~/.agents/skills`), e o que se grava é exatamente o que foi mostrado, de um commit fixo, anotado em `.origem.json`. Nada roda na instalação, e o agente não procura nem instala sozinho. São instruções de estranhos: leia antes de dizer sim. Sem chave, o GitHub aceita 60 pedidos por hora.

**Ele conhece a si mesmo.** O NewCodex traz um guia dos próprios comandos, configurações, hooks e MCP, que o agente abre quando você pergunta "como adiciono este servidor MCP?" ou pede "escreva um hook que barre `git push`". Custa uma linha por conversa; os capítulos só são lidos quando precisa. `/skills off newcodex` tira.

## Memória

O agente guarda o que você corrige ou pede para lembrar, e recebe a lista no começo de cada conversa. São arquivos `.md` em `~/.newcodex/memoria`, um conjunto por projeto e um geral, que você pode editar. `/memory` mostra, `/memory forget nome` tira (o arquivo vai para `_esquecidas`) e `/memory off` para de usar. O que parece senha ou chave é recusado.

Regras suas que valem sempre também podem ir em `~/.newcodex/AGENTS.md`. Nos projetos, `AGENTS.md` é lido sozinho; sem ele, vale o `CLAUDE.md`.

## Aprende com o que deu certo

Quando um pedido ensina algo, uma leitura à parte, em segundo plano, guarda como fazer: uma skill com os passos, os comandos exatos e as armadilhas. Na próxima conversa neste projeto, ela já aparece na lista do agente. A ideia é do [Hermes Agent](https://github.com/NousResearch/hermes-agent), da Nous Research; as travas abaixo são nossas.

**Só olha quando há sinal.** Um comando falhou e depois passou *sem ninguém mexer no código* (faltava saber como fazer); você falou com o agente durante o trabalho ou explicou por que negou algo; o pedido levou 25 ações ou mais; ou uma skill aprendida estava em uso e algo falhou. Trabalho normal não gasta nada.

**Só guarda com prova, conferida por programa.** Um comando que terminou bem na conversa, uma ferramenta de MCP que respondeu, ou uma frase sua, literal. Preferência sua só entra com as suas palavras. Um bloco de comando na skill só pode usar programas que rodaram e deram certo ali. O que tem cara de credencial é recusado.

**Você manda.** Cada coisa aprendida é avisada em uma linha. `/learned` mostra a skill e a prova, desfaz a última mudança, apaga ou desliga tudo (`/learned off`). `/learn como rodar os testes` pede para guardar agora. As suas skills nunca são alteradas, e ganham de uma aprendida de mesmo nome. Sem uso por 45 dias, a aprendida vai para o arquivo; nada é apagado.

Medido num projeto em que `npm test` exigia dois preparos que o erro não explicava. O GPT-6.3 Astra descobriu, e a revisão leu 1.265 tokens. Em conversas novas, três de cada:

| | Sem | Com o que o Astra aprendeu |
|---|---|---|
| GPT-6 Luna | 0 de 3 conseguiram | 3 de 3 |
| GPT-6.3 Astra | 3 de 3, em 16 s e 7 ferramentas | 3 de 3, em 10 s e 2 ferramentas |

É um projeto só, feito para isso. A prova garante que o comando funcionou, não que a explicação em volta está certa: vale olhar `/learned` de vez em quando.

**Conversas anteriores.** O agente também procura no que vocês já fizeram neste projeto ("como naquele erro da semana passada") em vez de perguntar a você. De uma conversa compactada, ele vê o que veio depois da última compactação.

## MCP

```
newcodex mcp import                              # mostra o que você já tem no Codex e no Claude Code
newcodex mcp add unity --url http://localhost:8080/mcp
newcodex mcp add outro --env CHAVE=valor -- npx -y pacote
newcodex mcp login nome                          # servidor que pede login
```

`/mcp find` lista os mais usados, e `/mcp find postgres` procura no [catálogo oficial](https://registry.modelcontextprotocol.io). `/mcp add` aceita o que você colar: o JSON do Claude, Cursor, VS Code, Codex, Gemini, Zed ou OpenCode, um endereço, um link de instalar ou uma linha `claude mcp add …`. Você vê o que vai rodar e diz sim antes de algo ser guardado; a chave que ele pedir fica no seu ambiente, nunca na configuração.

Na tela, `/mcp` mostra o estado de cada servidor, entra, religa, importa e aprova. Fica em `mcp`, no `~/.newcodex/config.json`, com as mesmas chaves do Codex (`enabled_tools`, `tool_timeout_sec`...).

- Fala o protocolo 2026-07-28 e os anteriores, por processo, HTTP e SSE antigo: ferramentas, recursos, prompts (viram `/servidor:prompt`), pedidos de dado ao usuário e login OAuth.
- **O `.mcp.json` de um projeto não liga nada sozinho.** Você vê o comando inteiro e aprova em `/mcp`; se ele mudar, pergunta de novo.
- Toda chamada pede aprovação, até você escolher "Sempre nesta conversa" para aquela ferramenta.
- Servidor com muitas ferramentas não pesa no contexto: elas são carregadas quando o modelo procura. Num teste com 60 ferramentas, a chamada caiu de 3.609 para 646 tokens.

## Prompts por modelo

`src/agente/prompts.mjs` tem um núcleo comum e um trecho para cada modelo. Modelo novo herda o da família: `gpt-6.4-sol` usa o de `gpt-6.2-sol`. O guia da OpenAI para o GPT-6.3 recomenda tirar instruções amplas, então prefira cortar a acrescentar.

[`docs/prompting-openai.md`](docs/prompting-openai.md) lista o que a OpenAI recomenda para cada modelo, com links, e o que o NewCodex deixa de seguir de propósito. Duas frases vêm de estudos:

- **O código vale mais que um `AGENTS.md` velho**: as escolhas que seguem o código foram [de 4% para 91%](https://arxiv.org/abs/2610.30571) num estudo, com Claude Code e Codex. [Outro](https://arxiv.org/abs/2612.33355), menor e só com modelos Claude, não viu ganho com uma frase parecida.
- **O que você afirma sobre o código é conferido antes de agir**: sem a frase, os GPT testados seguiram uma afirmação falsa em [96% ou mais](https://arxiv.org/abs/2612.01056) das vezes; com ela, avisaram em 96% ou mais. O custo são algumas perguntas a mais quando você estava certo.

## Segurança

- Comandos e edições pedem aprovação, assim como leitura fora da pasta do projeto.
- `/auto` (ou `--auto`) roda sem perguntar, menos em ação destrutiva ou fora do projeto. `/bypass` (ou `--bypass`) não pergunta **nada**: apagar, mexer fora do projeto, publicar e MCP passam direto, também para o time. No fim de um plano, "Implementar com um time, sem permissões" liga os dois de uma vez. Vale até você fechar o programa ou digitar `/bypass` de novo, e a caixa fica vermelha enquanto isso.
- Shift+Tab troca entre os modos a qualquer momento, também com o agente trabalhando ou com uma pergunta aberta, e vale para tudo, inclusive o time. As aprovações que o modo novo dispensa seguem sozinhas. Ele só vale depois de 0,8 segundo parado, para você poder passar pelo "sem permissões" sem liberar nada.
- O `/bypass` não tem exceção: apagar a sua pasta pessoal, desligar o computador, formatar disco e enviar ou comprar no `/window` também passam direto, e o modelo é avisado para não pedir licença por escrito. Uma regra ou um hook que só pede confirmação deixa passar; o que barra continua barrando. O limite do `/budget` encerra o pedido, um programa que pede senha fica sem ela, e um servidor MCP que pede um dado seu recebe não. O modo plano continua sem mudar nada, e o agente ainda pode perguntar sobre o trabalho. Use com Git, e de preferência numa pasta ou máquina sem nada que você não aceite perder.
- **Não há sandbox.** O freio reconhece comandos destrutivos pelo texto, e um comando disfarçado passa. O que roda usa as suas permissões.
- Na pasta pessoal, `/undo` e as edições cobrem só o que o agente editar pelas ferramentas, não o que um comando mudar.
- `/undo` vale enquanto o programa está aberto. Não cobre arquivos fora do projeto, ignorados pelo `.gitignore` ou grandes (acima de 10 MB; em projeto pesado o limite desce até 200 KB, com aviso).
- Login, configuração e conversas ficam em `~/.newcodex`. As conversas guardam trechos dos arquivos lidos.

### Segredos

O provedor do modelo nunca recebe os valores que o cofre esconde dos seus arquivos `.env`: ele vê `<SECRET:NOME>`, no ChatGPT, no OpenRouter, nos subagentes e nas chamadas à parte. O valor de verdade só volta no seu computador, quando uma ferramenta roda, e a aprovação diz que segredo é usado. A comparação é exata, sem palpite sobre o que parece segredo, e se a conferência falhar nada é enviado. `/secrets` mostra os nomes, nunca os valores, e esconde ou mostra cada um.

Não cobre: valores com menos de 12 caracteres, até você usar `/secrets hide NOME`; valores que um comando transforma; imagens e PDFs.

### Texto escondido

Arquivos, páginas e saídas de comandos podem trazer caracteres que ninguém vê, e o modelo lê. Quando aparece uma sequência capaz de esconder texto, você é avisado, o modelo só fica sabendo que ela existe, e `/hidden` mostra o que há ali. Em 109 mil arquivos comuns, nenhum alarme falso. Comentário HTML é comum demais para avisar: só aparece no `/hidden`.

### Hooks

Comandos seus em pontos fixos: antes e depois de cada ferramenta, quando chega um pedido, no fim, antes de compactar. O formato é o do Claude Code e do Codex, em `~/.newcodex/hooks.json` ou no `.newcodex/hooks.json` do projeto, e o `/hooks` aproveita os que você já tem. Ele também aprova, testa e desliga, e mostra as últimas vezes em que rodaram.

- Hooks de um projeto nunca rodam antes de você aprovar aquele texto exato, nem com `/bypass`.
- Um guarda que quebra ou demora demais **barra** a ação, se você não disser o contrário.
- Eles recebem também os tokens e dólares do pedido, o modelo, o esforço e o nome do subagente.
- Rodam em cada tentativa do `/best`, e conferem de novo cada arquivo antes de a escolhida entrar no projeto. O `newcodex bench` roda sem eles.

### Pacotes e ensaio

Antes de instalar um pacote novo, o NewCodex o procura no registro público (npm, PyPI, crates.io, RubyGems, Go, NuGet, Packagist). Um nome que não existe nunca roda: golpistas registram os nomes que a IA inventa. Um com menos de 14 dias, quase sem uso ou abandonado pergunta a você, mesmo no automático. Só o nome sai do seu computador, e nunca os dos seus registros privados. `/packages off` desliga.

Quando um comando apagaria ou sobrescreveria arquivos, a aprovação oferece **ensaiar antes** numa cópia descartável, e mostra o que ele apagaria, mudaria ou criaria.

## Arquivos

O `cli.mjs` da raiz é só a entrada e não pode sair dali: a atualização automática reabre por ele. O código fica em `src/` e os testes, em `testes/`.

| Em `src/` | Papel |
| --- | --- |
| `cli.mjs` | argumentos, login e modo `exec` |
| `atualiza.mjs`, `versao.mjs`, `novidades.mjs` | atualização automática pelo npm e pelo GitHub; o que mudou em cada versão (`novidades.json`) |
| `falhas.mjs` | `/errors`: os erros do próprio NewCodex |
| `idioma.mjs`, `idiomas/` | idioma da tela: detecção, busca e um dicionário por idioma |
| [`android/`](https://github.com/viniciusdev772/newcodex/tree/main/android) (fora de `src/`) | o app para Android: laço próprio e telas em Kotlin, mais o Claude Code e agentes ACP no próprio celular e parte de `src/` rodando no Linux dele, com os prompts e as ferramentas tirados de `src/` a cada build |
| `hub/` | `newcodex hub`: `hub.mjs` (o servidor local e os terminais), `ligacao.mjs` (o lado de cada NewCodex e a ferramenta `hub`), `pagina.html`, `.css` e `.js` (o quadro) |
| `sintaxe.mjs` | lê a sintaxe do código, sobre o highlight.js |
| **`acp/`** | **outros agentes**: `convidados.mjs` (quem são e o que pedem para fazer), `claude.mjs`, `cliente.mjs` (ACP), `ponte.mjs` (como perguntam de volta), `debate.mjs` (`/discuss`), `servidor.mjs` (`newcodex acp`), `linhas.mjs`, `processo.mjs` |
| **`agente/`** | **o que pensa e decide** |
| `agente.mjs` | laço do agente, novas tentativas e conversa em disco |
| `compacta.mjs`, `pecas.mjs` | ficha exata e transcrição; as peças que você mantém no `/compact pick` |
| `estima.mjs` | tokens do que o servidor ainda não contou: texto, imagens, raciocínio e ferramentas (as medidas estão em `docs/contexto.md`) |
| `orcamento.mjs`, `escolha.mjs` | limite de gasto por pedido; esforço e modelo automáticos |
| `comentarios.mjs` | quantas das linhas novas são só comentário |
| `revisao.mjs`, `origem.mjs` | os trechos do `/diff`, recusas e guia de leitura; `/why` |
| `conselheiro.mjs`, `revisores.mjs` | `/advisor`; `/review with` |
| `regressao.mjs`, `mutantes.mjs` | `/check` e `/mutate` |
| `bench.mjs`, `bench-cli.mjs`, `melhor.mjs`, `tentativa.mjs`, `tentativa-filho.mjs` | `newcodex bench` e `/best`; uma tentativa, no próprio processo |
| `estante.mjs` | as conversas guardadas: nomes, fixas e busca |
| `agenda.mjs`, `horario.mjs`, `sistema.mjs` | fila e agenda; leitura da hora; os agendadores do sistema |
| `horas.mjs` | hora de cada mensagem |
| `travas.mjs` | `/rules`: as travas e o que elas comparam |
| `ata.mjs`, `escolhas.mjs`, `relato.mjs` | o registro de cada pedido; `/choices` e `/verify` |
| `testes-velhos.mjs`, `poda.mjs`, `juncao.mjs` | `/check tests`, `/prune` e `/merge` |
| `decide.mjs` | modelo de decisão nos comandos de shell, e a lista do que ele não pode aprovar |
| `harness.mjs`, `prova.mjs` | contexto inicial, `AGENTS.md`, repetição e cobrança antes de encerrar; teste afrouxado e o que foi conferido de fato |
| `objetivo.mjs` | trabalho de horas: conferência, lembretes, prazo e sono do computador |
| `plano.mjs`, `permissao.mjs`, `tarefas.mjs`, `equipe.mjs` | modo plano e perguntas, `/bypass`, lista de tarefas, time de subagentes |
| `especial.mjs`, `jogo.mjs` | modos especializados e o texto do Game Dev; que engine o projeto usa, e se o jogo foi jogado |
| `prompts.mjs`, `sugere.mjs` | system prompt por modelo e sugestão do próximo pedido |
| **`provedores/`** | **de onde vêm os modelos** |
| `contas.mjs` | as contas guardadas e qual delas uma pasta usa |
| `auth.mjs`, `rede.mjs` | ChatGPT: login e token; Responses API por WebSocket ou HTTP, e catálogo |
| `claudecode.mjs` | o Claude na assinatura da pessoa, com o Claude Code instalado por motor |
| `anthropic.mjs`, `qual.mjs` | Anthropic: chave, chamadas, preço e a tradução da conversa; de que provedor é um modelo |
| `openrouter.mjs` | OpenRouter: login, catálogo, chamadas e a tradução da conversa entre os dois |
| `opencode.mjs` | as contas do OpenCode, com o servidor dele por motor |
| `uso.mjs`, `limites.mjs` | `/usage`: o que o Claude Code e o Codex informam, e o que este NewCodex gastou; as contas do OpenCode, num arquivo que o app Android também roda |
| **`ferramentas/`** | **o que o modelo pode usar** |
| `ferramentas.mjs`, `patch.mjs` | ferramentas de arquivo, shell, lista de passos e freio |
| `programa.mjs` | programas que chamam muitas ferramentas |
| `aprendidas.mjs`, `conversas.mjs` | o que o agente aprendeu, com a conferência das provas; busca nas conversas anteriores |
| `janela.mjs`, `janela.cs` | `/window`: as regras, e o ajudante do Windows que fotografa, clica e digita |
| `processos.mjs` | comandos em segundo plano |
| `busca.mjs` | busca de arquivos e de texto, numa thread que o Esc mata até no meio de uma expressão sem fim |
| `fotos.mjs`, `varias-fotos.mjs` | estado dos arquivos para `/undo` e as edições, também com vários repositórios |
| `antes.mjs`, `copias.mjs`, `ensaio.mjs` | o código de antes, cópias isoladas, e ensaiar um comando destrutivo |
| `pastas.mjs` | as pastas acrescentadas com `/add-dir` |
| `cofre.mjs`, `mascara.mjs` | o cofre de segredos |
| `escondido.mjs` | texto que ninguém vê |
| `lexico.mjs`, `pacotes.mjs`, `registros.mjs` | leitura de um comando de Bash ou PowerShell; a guarda de pacotes |
| `codigo.mjs` | as ferramentas que usam servidores de linguagem |
| `terminal.mjs`, `emulador.mjs`, `pty.mjs`, `pty.cs`, `pty.py` | programas interativos: a ferramenta, a tela e abrir um terminal de verdade |
| `vizinhos.mjs` | o que cada conversa viu de cada arquivo, e os outros NewCodex abertos |
| `joga.mjs`, `navegador.mjs`, `servidor-local.mjs` | `play_game`: os passos de uma partida, o navegador pelo DevTools e o servidor local de arquivos |
| `web.mjs` | `web_fetch` e `check_page` |
| `musica.mjs` | `/music`: as fontes, a fila e quem toca |
| `imagem.mjs`, `mosaico.mjs` | gerar, renderizar e desenhar imagens no terminal, em Sixel ou em blocos de texto |
| `colar.mjs` | área de transferência, arquivo arrastado e texto comprido viram etiquetas |
| `skills.mjs`, `memoria.mjs` | skills e memória entre conversas |
| `acha-skills.mjs` | `/skills find`: procurar, baixar de um commit fixo e instalar skills da internet |
| **`guia/`** | **o guia do próprio NewCodex, para o agente** |
| **`hooks/`** | **seus comandos em pontos fixos** |
| `hooks.mjs`, `hooks-config.mjs`, `hooks-sessao.mjs`, `nomes.mjs` | rodar; onde estão e confiança; o que cada evento faz; nomes das ferramentas |
| **`lsp/`** | **servidores de linguagem** |
| `lsp.mjs`, `servidor.mjs`, `servidores.mjs`, `protocolo.mjs` | vida dos servidores, um servidor, a tabela de linguagens, mensagens |
| **`estrutura/`** | **a estrutura do código** |
| `tokens.mjs`, `estrutura.mjs`, `indice.mjs` | leitura de funções, imports e exports; o cache |
| `repetido.mjs`, `interface.mjs`, `mapa.mjs`, `fim.mjs` | código repetido, o que mudou para quem usa, o mapa, as linhas do resumo |
| **`depura/`** | **o depurador** |
| `depurador.mjs`, `mostra.mjs`, `mapa.mjs` | a ferramenta, o que o modelo lê, source maps |
| `no.mjs`, `fio.mjs`, `liga.cjs`, `dap.mjs`, `adaptadores.mjs`, `py/` | Node pelo inspetor dele; Python e as outras linguagens por DAP |
| **`mcp/`** | **servidores MCP** |
| `mcp.mjs`, `mcp-login.mjs`, `mcp-config.mjs`, `mcp-loja.mjs` | cliente, login OAuth, configuração e aprovação; o catálogo oficial e o que você cola em `/mcp add` |
| **`tela/`** | **o terminal** |
| `tui.mjs`, `abas.mjs`, `agenda-tela.mjs`, `questionario.mjs` | conversa, visualizador, menus, mouse; o conteúdo de cada aba; os menus da fila e da agenda; o diálogo das perguntas do agente |
| `boasvindas.mjs`, `comandos.mjs` | a primeira tela; os comandos `/` e a ajuda |
| `jogo-tela.mjs`, `pixels.mjs` | a chave e as animações do Game Dev, desenhadas em meios blocos |
| `contas-tela.mjs`, `bichinho.mjs`, `estante-tela.mjs` | os menus do `/account`; o `/buddy`; `/resume`, `/rename`, `/pin` e `/delete` |
| `musica-tela.mjs`, `github-tela.mjs` | `/music`; `/github` |
| `regras-tela.mjs`, `conferencias-tela.mjs`, `copias-tela.mjs`, `estrutura-tela.mjs`, `leituras-tela.mjs`, `lsp-tela.mjs`, `mapa-tela.mjs`, `skills-tela.mjs` | os menus dos comandos acima, e o desenho do mapa; o app Android roda os mesmos `conferencias`, `copias`, `estrutura`, `leituras` e `lsp` |
| `blocos.mjs`, `cores.mjs` | como cada ação e resposta vira linhas; cores de sintaxe |
| `tela.mjs`, `texto.mjs`, `entrada.mjs` | desenho sem piscar, quebra e cores, teclado e mouse |

O login segue o fluxo oficial [Sign in with ChatGPT](https://developers.openai.com/siwc/token-sharing-open-source) para apps locais e open source, que ainda está em preview.
