# NewCodex para Android

App próprio, em Kotlin, feito a partir do que existe em `src/`. **Versão 0.21.1:** o núcleo é testado; as telas são testadas por uma pessoa, no aparelho.

- `nucleo/`: o laço do agente em Kotlin puro, sem nada do Android, testado sem emulador.
- `app/`: as telas (Compose, no desenho "Folha"), o serviço que mantém o trabalho vivo fora da tela, os logins cifrados pelo Keystore e a tela Ver, que roda a página do projeto.
- `exporta.mjs`: a cada build, tira de `src/` os prompts, as ferramentas e a lista de comandos perigosos. Mudou lá, muda aqui. Se um texto de que ele depende sumir, o build falha em vez de levar o errado.
- `IgualdadeTest`: as mesmas entradas no JavaScript e no Kotlin têm de dar a mesma resposta.

```
npm ci --ignore-scripts          # na raiz do repositório; precisa do Node 24
cd android && ./gradlew :nucleo:test     # JDK 17 ou mais novo
NEWCODEX_LINUX=1 ./gradlew :nucleo:test       # também instala um Alpine de verdade; precisa de rede e do proot (apt install proot)
./gradlew :app:assembleRelease                # precisa do SDK do Android; sai em app/build/outputs/apk/release
```

`NEWCODEX_CLAUDE=<pasta>` acrescenta os agentes de verdade: instala o Claude Code no Alpine e o faz trabalhar contra uma API de mentira. O proot 5.1 do Debian não conhece `statx`, e o Claude Code e o npm não acham arquivos com ele: aponte `NEWCODEX_PROOT` para outro.

O APK feito à mão sai com a chave de debug da máquina, e não instala por cima do publicado. Para assinar com outra, aponte `NEWCODEX_CHAVE` para o `.jks` (apelido `newcodex`) e ponha a senha em `NEWCODEX_SENHA`.

## Atualização

A cada mudança na `main` que chega ao app, o GitHub Actions (`android.yml`) testa, compila e publica o APK na release [`android`](https://github.com/viniciusdev772/newcodex/releases/tag/android), sempre a mesma. O `versionCode` é o número de commits da `main`. Se o APK sai igual ao publicado, nada é publicado.

- **No app** (`Atualiza.kt`, `Atualizador.kt`): ao abrir, no máximo a cada 6 horas, ele lê o `atualizacao.json` da release, baixa o APK, confere a soma e mostra o que mudou desde a versão instalada, mesmo pulando versões. Instalar espera o toque da pessoa, porque fecha o app e o que estiver rodando. Do Android 12 em diante não há outra pergunta; antes, o sistema mostra a dele. Desliga-se em Ajustes, Aplicativo, Atualizações.
- **Resumo** (`novidades.mjs`): feito por IA. Quem muda o app escreve `resumos/<versionName>.json`, nas três línguas, no mesmo pull request. Sem ele, e com o segredo `OPENROUTER_API_KEY` no repositório, um modelo o faz pelo diff (a variável `MODELO_DO_RESUMO` troca qual). Sem nenhum dos dois, vão os títulos dos commits, e o app diz que não é resumo.
- **Assinatura:** a chave fica nos segredos `ANDROID_CHAVE` e `ANDROID_SENHA` do repositório, e só o CI da `main` assina com ela. O certificado tem SHA-256 `bd1ac531eddb47c7ef6010bbaa022326f3b18487804b20ca688112a1eb08b323`. Até a 0.21.1 a chave era outra, que ficou pública no histórico do Git: quem tem uma dessas versões precisa desinstalar o app, o que apaga os dados dele, e instalar a nova.

## Erros do app

Ajustes, Aplicativo, Erros do app (`Falhas.kt`, `TelaErros.kt`) guarda o que deu errado durante o uso, com a pilha, a versão e quantas vezes aconteceu:

- o que fechou o app, anotado antes de ele cair;
- o que só o Android vê, lido na abertura seguinte: app travado (ANR) e queda em código nativo. Do Android 11 em diante;
- todo erro que o app mostra (`conhecido`, em `Erros.kt`), separado entre o inesperado e o previsto (rede, limites, login).

O que o código trata de propósito sem dizer a ninguém não entra. Fica só no aparelho, com os logins guardados no app escondidos, até a pessoa compartilhar o relatório. Ela também pode copiá-lo ou levá-lo para a conversa aberta. O R8 não troca os nomes nem junta as nossas classes (`regras.pro`), e a pilha diz em que função foi. Os números de linha só valem com o mapa daquele APK, que fica 90 dias nos artefatos do CI: o `r8-map-id` da pilha é o `pg_map_id` dele.

## O texto da conversa

`Marcacao.kt` é o leitor de Markdown do app, sem biblioteca: o do GitHub (tabelas, listas aninhadas, tarefas, citações e alertas, notas, `<details>`, links soltos) com a tolerância que o texto de um modelo pede. Enquanto a resposta chega, só o último bloco é relido e redesenhado, e uma marca que ainda não fechou não aparece crua. As cores do código vêm da [SyntaxMP](https://github.com/GallatinApps/SyntaxMP) (Apache 2.0, 39 linguagens, Kotlin puro); `Realce.kt` só escolhe a linguagem e lê os dois lados de um diff. Valem na conversa, nas ações, no visualizador, na revisão e no editor até 60 mil letras. `Markdown.kt`, em `app/`, desenha: a tabela se ajusta à tela e só rola se nem a maior palavra de cada coluna couber, um caminho do projeto abre o arquivo, e imagem da internet é só um link.

Ações seguidas do agente viram um bloco só (`Atividade.kt`): o resumo, o que ele faz agora e, tocando, cada uma. Enquanto o texto chega, a tela anda até o fim em vez de saltar; quem subiu para ler fica onde está e tem um botão para voltar.

## Movimento

O motor de animação é nosso: a física em `Mola.kt` (núcleo, testada na JVM) e a tela em `Movimento.kt`. Tudo o que se move é uma mola, sem duração fixa: mudar o destino no meio continua da posição e da velocidade de agora, e um quadro atrasado chega ao mesmo lugar. Um relógio só anda tudo e dorme quando nada se move.

- **`Janelas.kt`**: folhas e caixas (`FolhaViva`, `Caixinha`), a pilha de telas (`Palco`) e a gaveta (`GavetaViva`). O dedo leva, e soltar decide por onde a coisa *chegaria* com aquela velocidade, não por onde estava.
- **Voltar**: o gesto encolhe a tela de cima até 90%, a 8 dp da borda, e mostra a de baixo. Desistir devolve.
- **Animações desligadas no celular**: tudo vai direto ao fim.
- **De onde vêm os números**: as molas, dos tokens do [Material 3 Expressive](https://m3.material.io/styles/motion/overview/specs); o voltar, do [guia do Android](https://developer.android.com/design/ui/mobile/guides/patterns/predictive-back); a projeção e a resistência, de [Designing Fluid Interfaces](https://developer.apple.com/videos/play/wwdc2018/803) (WWDC 2018). Ler os valores só no desenho é a recomendação de [desempenho do Compose](https://developer.android.com/develop/ui/compose/performance/phases).
- **Por que o pé da gaveta fica à vista**: esconder a navegação faz as pessoas a usarem menos ([NN/g](https://www.nngroup.com/articles/find-navigation-mobile-even-hamburger/)).

**Telas de dentro** (`Moldes.kt`): todas começam pelo estado (quanto do plano já foi, o que falta ajustar, quantos servidores ligados) e deixam a ação principal embaixo, perto do polegar. A tela do GitHub faz commit e envia num toque, mostra o que nasceu, mudou ou sumiu, e os últimos commits.

## Projetos e conversas

Escrever vem antes de escolher um projeto. Uma conversa sem projeto ganha uma pasta com o nome do pedido; se o agente criar arquivos ali, ela já é um projeto, e se foi só uma pergunta, continua como conversa. A pasta nunca muda de nome: renomear um projeto muda só o nome mostrado.

Um projeto é uma pasta, e cada pedido diferente é uma conversa dele. Várias trabalham ao mesmo tempo, no mesmo projeto ou em outros. A gaveta mostra só conversas, agrupadas por projeto; no topo ficam as que esperam você, as que trabalham e as que terminaram sem você ver. Dá para buscar, renomear, fixar e apagar (`Estante.kt`). As ferramentas do projeto ficam no painel dele (`Painel.kt`), que abre ao tocar no nome da conversa; o que é do app fica no pé da gaveta e em Ajustes. Se outra conversa espera uma resposta, um aviso no topo leva a ela.

Duas conversas no mesmo projeto mexem nos mesmos arquivos. O agente é avisado quando um arquivo mudou desde que ele o leu, e desfazer numa conversa não toca no que outra escreveu depois. Não há uma cópia do projeto por conversa: para separar de verdade, use um ramo e outro projeto.

## Fora do app

- **Compartilhar** (`Recebido`, em `Quadro.kt`): um texto, até 8 imagens ou um `.zip` de outro app. Texto e imagens caem no que está sendo escrito, e só a pessoa envia; o `.zip` vira um projeto. Só se aceita endereço `content:` de outro app: um `file:` ou um do próprio NewCodex faria o app entregar os arquivos dele.
- **Quadro na tela inicial** (`Quadro.kt`): quantas conversas trabalham, qual espera você e os dois limites mais perto do fim. Só mostra o que o app já sabe, sem perguntar a ninguém. Muda quando o trabalho muda, e a cada 30 minutos.
- **Atalhos do ícone** (`res/xml/atalhos.xml`): nova conversa, terminal, uso e música, com um toque longo.

## Controle do celular

O agente usa os outros apps (`use_phone` e `use_app`, só do líder). O porquê de cada caminho e as barreiras estão em [`docs/controle-do-celular.md`](../docs/controle-do-celular.md).

- **Sem instalar nada** (`Telefone.kt`): abre um app ou link, e começa mensagem (WhatsApp, Telegram, SMS), ligação, e-mail, alarme, timer, evento ou mapa. O último toque é da pessoa. Um nome vira número pelos contatos, se ela deixar.
- **Com o NewCodex Mãos** (`maos/`): lê a tela, toca, escreve e rola, e lê e responde notificações, só nos apps liberados um por um. A pergunta de aprovação aparece por cima do app em uso.
- **Onde:** na tela inteira, ao lado da conversa (tela dividida) ou numa **tela escondida**, com uma miniatura na conversa (`AoVivo.kt`). A escondida pede Android 11, o Linux do app e a Depuração por Wi-Fi pareada uma vez (`TelaEscondida.kt`, `SegundoPlanoDoApp.kt`). Confirmada num Xiaomi com Android 15.
- **Texto antes de imagem:** cada elemento vem com nome, estado e id do widget; `read` lê uma lista inteira rolando sozinho, e `read_image` lê o texto de jogos e fotos com o Tesseract, no Linux do app, instalado no primeiro uso.

## Hooks, regras e aprendizado

- **Hooks** (`Hooks.kt`): comandos da pessoa em pontos fixos do trabalho, no formato do Claude Code e do Codex. Os que já existem no projeto (`.newcodex/hooks.json`, `.claude/settings.json`, `.codex/hooks.json`) aparecem na tela e só rodam depois do sim, dado àquele texto exato. Rodam no Linux do app, ou no shell do Android sem ele.
- **Regras** (`Regras.kt`, `Lexico.kt`): a pessoa escreve em palavras, o modelo propõe a trava, ela lê e liga. Valem em todo modo, só por fatos: caminho, ferramenta, programa do comando, o que mudou no disco e código de saída. Um comando que muda um arquivo protegido tem a mudança desfeita. A trava de pacotes novos do CLI não existe aqui.
- **Aprendizado** (`Aprendidas.kt`): quando um pedido deu trabalho, uma leitura à parte propõe o que guardar. Só entra o que tem prova na conversa: um comando que terminou bem ou uma frase da pessoa.
- **Sugestões** do próximo pedido, com a conversa à vista e fora dos modelos grátis.
- **Contexto** (`Pecas.kt`): `@` cita um arquivo; a tela Contexto mostra o que pesa, quando resumir e o que fica por inteiro. `Teto` é o limite de gasto por pedido.

## Servidor local e navegador

`Ver.kt` é o navegador do app. Sem servidor, a página é lida direto dos arquivos, sem porta aberta, e recarrega quando um arquivo que ela usou muda. Com servidor, `Locais.kt` (núcleo) descobre como o projeto sobe (`package.json`, Django, Laravel, Rails, MkDocs, PHP), lê os endereços que qualquer comando anunciou e só mostra os que respondem.

`ServidorLocal` é o servidor que a pessoa liga: um por projeto, continua com a tela fechada, e o agente é avisado para usá-lo em vez de subir outro. A saída fica em `saidas/<projeto>/dev-server.log`, que ele pode ler. O navegador tem console, tamanhos de tela e envia o que está à vista para a conversa. Só abre endereços do aparelho; um site de fora vai para o navegador da pessoa, e é nele que login com Google, câmera e localização funcionam.

## Arquivos

O explorador (`TelaArquivos.kt`) mostra os arquivos do projeto e os do Linux do app: lista ou grade com miniaturas, ordem, ocultos, busca por nome ou conteúdo, vários de uma vez, copiar e mover entre projetos, zip, trazer do celular, salvar nele, compartilhar e citar na conversa. As operações ficam no núcleo (`Explorador.kt`) e seguem três regras: nada é escrito por cima, nenhuma ligação é seguida, e apagar passa por uma lixeira, esvaziada depois de 24 horas.

`Tipo` diz o mimetype pela extensão e, quando ela falta ou mente, pelos primeiros bytes. `Visor.kt` escolhe o visualizador: código, Markdown, HTML, SVG, CSV, imagem, PDF, vídeo, áudio, zip, fonte e SQLite (só leitura). O resto aparece em hexadecimal, com "Abrir com…" para outro app.

## Segundo plano e bateria

`Trabalho.kt` é um serviço em primeiro plano do tipo `specialUse`: o `dataSync` para depois de 6 horas por dia desde o Android 15. O que ele faz para gastar pouco:

- O processador só fica acordado enquanto há o que calcular. Esperando a pessoa, ou o limite do plano voltar (`/goal`), ele é solto, e um alarme acorda o app na hora certa.
- Um comando deixado rodando segura o processador enquanto imprime e por mais dez minutos. Um servidor quieto não segura.
- Ninguém olha de tempos em tempos: quem espera um comando dorme até sair algo (`Comando.aguarda`), as telas param de consultar quando saem da vista, e o texto que chega vai para a tela uma vez por segundo.

`Fundo.kt` mostra o que falta liberar no Android e abre a tela do fabricante (Xiaomi, Samsung, Oppo, vivo, Huawei e outros). Os nomes dessas telas vêm de [android-oem-settings](https://github.com/farisbasha/react-native-push-doctor/tree/main/packages/android-oem-settings) (CC BY 4.0) e de [dontkillmyapp.com](https://dontkillmyapp.com); a maioria não foi testada em aparelho, e a que não abrir passa a vez para a próxima, até a página do app. Se o celular encerrar o app no meio de um pedido, a conversa diz isso e oferece continuar.

## Desempenho

- Na thread da tela não há disco pesado, processo, cifra nem cópia da conversa. Apagar um projeto o tira da frente na hora e apaga depois (`App.joga`).

- Cada item da conversa vira texto uma vez, e a tradução para o OpenRouter é incremental: o passo 500 custa o mesmo que o 5.
- O corpo da requisição sai em pedaços para a rede, sem montar a conversa inteira na memória.
- ChatGPT por WebSocket, mandando só o que é novo; uma conexão HTTP é reaproveitada entre os passos.
- Leituras vizinhas rodam juntas. A busca usa todos os núcleos e RE2, que não trava com nenhum padrão.

- Repositório grande: clone raso, cache pequeno do Git e arquivos grandes lidos aos pedaços. As listas do GitHub que não mudaram voltam como 304.
- Esperando a pessoa responder, o app solta o processador; resposta comprida é redesenhada menos vezes.

## Android antigo

O app aceita do Android 8 em diante, e os testes rodam numa JVM que tem tudo. `confere-api.py` lê o `.dex` final e diz o que ele chama e o Android 8 não tem; o CI roda isto. Foi assim que se viu que o JGit grava cada arquivo do clone com um método do Android 13: o build o troca pelo de `Antigo.kt`.

Nem tudo é método que falta. Fechar um `InflaterInputStream` no Android destrói até o `Inflater` que veio de fora, e o JGit reaproveita os dele: baixar um repositório com arquivo grande dava "Inflater has been closed". `ComoAndroidTest` roda o JGit com esse comportamento, para o defeito aparecer sem aparelho.

## Claude pela assinatura

`ClaudeDoPlano.kt` é o `src/provedores/claudecode.mjs`: o Claude Code instalado no Linux entra só como motor. As ferramentas dele ficam desligadas (sobra a busca na web), as nossas chegam por MCP (`Ponte.kt`) e quem executa é o laço de sempre, com as mesmas aprovações, fotos e segredos. As opções e o motivo de cada uma estão em `docs/acp.md`.

- O login é feito pela pessoa, no programa dele, pelo terminal do app. O app nunca lê, pede ou guarda esse login, e o Claude Code vem do pacote oficial, sem modificação.
- O programa fecha depois de 3 minutos parado e retoma a mesma conversa.

## Primeira vez e idioma

- `Apresentacao.kt` mostra o que o app faz e cuida do que ele precisa: conta, quanto o agente faz sozinho, notificações, bateria e Linux. Só aparece para quem ainda não tem conta; dá para rever em Ajustes ou com `/setup`.
- `Idioma.kt`: português, inglês e espanhol. Vale o do celular ou o que a pessoa escolher, na apresentação ou em Ajustes. Num celular em outra língua, começa em inglês. Do Android 13 em diante, a escolha também aparece nas configurações do sistema.
- `Erros.kt`: o núcleo lança erros em inglês, porque o modelo os lê; os que a pessoa vê têm uma chave (`ErroDito`), e o app os diz na língua dela.

## Uso das assinaturas

- **Claude** (`Cota.kt`): 5 horas, semana e semana por modelo, com a hora em que cada um volta. A tela pergunta ao Claude Code (`get_usage`), que não chama o modelo nem gasta cota; o login continua só dele. Esse pedido ainda é experimental no Claude Code. A cada resposta ele também conta sozinho (`rate_limit_event`), mas desde dezembro de 2026 as 5 horas às vezes não vêm ali. Aos 80% e aos 95%, a conversa avisa.
- **Ritmo** (`Janela.ritmo`): gastando no mesmo passo, a hora em que acaba ou quanto terá ido quando voltar. Só nas janelas cuja duração se sabe (5 horas, dia e semana) e depois do primeiro décimo delas: antes disso seria chute. É a mesma conta do `/usage` do computador.
- **ChatGPT** (`Medidor`): a OpenAI não informa a um app quanto do plano já foi ([openai/codex#54219](https://github.com/openai/codex/issues/54219)). A tela mostra o que este app usou nas últimas 5 horas e em 7 dias, diz quando o limite volta se a OpenAI disser, e abre o total no site.

## OpenCode

Os modelos das contas do OpenCode são modelos do app, como os da assinatura do Claude: ele entra só como motor (`DoOpenCode.kt`), sem as ferramentas dele. O laço, as ferramentas, as permissões, o desfazer, `/goal`, `/team`, os hooks e a compactação são os nossos.

- **Como:** um `opencode serve` só, dividido entre conversas e subagentes, neste aparelho e com senha. Cada conversa é uma sessão dele em que tudo é negado, menos as nossas ferramentas, que chegam por MCP com um nome só dela. A chamada volta como `function_call`, e o resultado vai na chamada seguinte, enquanto ele espera.
- **Contas** (`TelaAgentes.kt`, `ContasDoOpenCode.kt`): planos do ChatGPT, OpenCode Go, Copilot, SuperGrok e mais de 300 provedores. Os logins ficam com ele. O slug é `@opencode/provedor/modelo`, e a lista vista por último fica em `agentes.json`.
- **`npm_config_offline`:** sem isso a 1.19.6 tenta instalar pacotes ao abrir uma pasta, gasta um núcleo inteiro parada e congela quando um pedido é interrompido. O preço: sete provedores raros, que dependem do npm (Salad, watsonx, Merge, QVAC, Cloudflare AI Gateway, AIHubMix e SAP), não funcionam.
- O `opencode.json` de um projeto é ignorado: quem clona um repositório não ganha a configuração dele.
- Não há busca na web com esses modelos: ela era uma ferramenta dele.
- O gasto de um passo só chega depois das ferramentas daquele passo; até lá, o tamanho da conversa é estimado.

### Limites de cada conta

O OpenCode não informa os limites das contas dele. Quem pergunta é `limites.mjs` (em `../src/provedores/`, o mesmo do `/usage` no computador), um programa que roda no Node do Linux, ao lado dele: lê o `auth.json` que o OpenCode guarda, sem mudar nada, pergunta **só a quem emitiu cada login** e devolve porcentagens, datas e saldos. As chaves não chegam ao app, nem a um arquivo ou registro. É a única coisa do app que lê esse arquivo; o login do Claude Code e o do Codex continuam sem ser lidos.

| O que mostra | De quem |
|---|---|
| 5 horas, semana e mês | ChatGPT, OpenCode Go, Kimi, StepFun Step Plan |
| 5 horas e semana | Z.AI e Zhipu (também o MCP do mês), MiniMax, Command Code |
| outros períodos | GitHub Copilot (mês), SuperGrok (semana ou mês), Ollama Cloud, Chutes (dia), Synthetic, NanoGPT (dia e mês), Xiaomi Token Plan |
| saldo e gasto | DeepSeek, OpenRouter, Moonshot, Vercel, Poe, Venice, Novita, Xiaomi, créditos do ChatGPT |

- Os formatos vêm de projetos públicos (`opencode-quota`, `opencode-usage-report`, `dsh-llm-quota`) e da documentação de cada um. Vários endereços não são oficiais e podem mudar: quem responde algo estranho aparece com esse aviso, e nunca com um número inventado. Os 25 endereços foram chamados em 31/12/2026 com uma chave inválida, e todos a recusaram como se espera; só o do Copilot não pôde ser chamado daqui.
- Um login vencido não é renovado: renovar por fora invalidaria o que o OpenCode guarda. Ele mesmo renova no próximo pedido.
- Sem consulta possível (Anthropic, Google, Groq e chaves comuns da OpenAI, entre outros), a tela diz isso e mostra o que o próprio app gastou daquela conta (`Medidor`).
- A tela pergunta ao abrir; na conversa, depois de um pedido, no máximo a cada 5 minutos, ou na hora em que um limite barra. Perto do fim (80% e 95%) a conversa avisa.

## Imagens

`generate_image` é nossa e vale para todo modelo que usa as nossas ferramentas, os do OpenCode incluídos. Quem gera se escolhe em Ajustes:

- **Codex**, com o plano do ChatGPT: `codex exec`, com a ferramenta `image_gen` dele (`../src/ferramentas/imagem.mjs`). Medido com o 0.180.0 real no Linux do app, contra um servidor de mentira: ele pede a imagem a `codex/images/generations` e a guarda em `~/.codex/generated_images`, de onde a nossa ferramenta a copia.
- **OpenRouter**, com a chave da pessoa, pago por imagem (`Desenhista`, em `Limites.kt`). Funciona sem o Linux.
- No automático, o Codex se houver alguém conectado; senão, o OpenRouter. O pedido de licença diz quem vai gerar.

O login do ChatGPT feito no OpenCode ou no próprio app **não** gera imagens: a OpenAI só libera isso ao Codex. Quando o agente da conversa é o Codex, ele usa a ferramenta dele, e a imagem aparece na conversa. Um modelo que não vê imagens recebe um aviso no lugar delas.

## Agentes de fora

Codex e Gemini CLI rodam no Linux por ACP 1 (`Convidado.kt`), com as ferramentas **deles** para ler, editar e rodar, e com as **nossas** por MCP para o resto: perguntar à pessoa, memória, skills, GitHub, navegador, depurador e os servidores MCP dela (`OFERTAS`, em `Sessao.kt`). O que pedem para fazer passa por `Sessao.recusa`, a mesma regra das nossas; quem executa é o agente. `/goal` e `/team` não valem com eles.

- **Conta do Codex** (`TelaAgentes.kt`): entra com o ChatGPT por código, pelo `authenticate` do ACP. O login fica com ele; o app não o guarda.
- **Modelo e esforço** trocam no meio da conversa (`session/set_config_option`). O slug é `@agente/modelo`.
- **Codex:** abre no modo `external-sandbox`. No modo normal, todo comando dele falha aqui, porque a caixa de proteção dele (bubblewrap) não monta no celular, e quem aprova as mudanças é um modelo, e não a pessoa. Neste, ele pede licença para cada edição e para cada comando. Se não aceitar o modo, o pedido não começa. Um recado escrito no meio entra no trabalho (`_session/steering`).
- **Uso do plano do ChatGPT:** o Codex informa 5 horas e semana (`quota/status`), e a tela de uso mostra.
- Perguntas deles viram as perguntas do app (`elicitation`), e os comandos deles aparecem no `/`.

Limites: os `.env` são escondidos do que você escreve e do que fica no histórico, mas o agente lê o projeto com as ferramentas dele, e ali nada é escondido. O adaptador do Codex confia na pasta do projeto: um `.codex/config.toml` que venha num repositório vale para ele.

`AgentesReaisTest` abre o Codex 0.180.0 e o OpenCode 1.19.6 publicados, em x86_64, contra uma API de mentira. O login em cada plano só foi provado até a página de entrar.

## Trabalho longo

- `Vigia.kt`: as cobranças antes de encerrar (resposta vazia, plano aberto, código mudado sem nada rodar depois, comando ainda ligado) e a parada na repetição. Só fatos, uma vez cada.
- `/goal` (`Objetivo`): só encerra quando outra leitura, sem o raciocínio do agente, confirma, ou no prazo. Aprovação sem resposta em 3 minutos vira recusa, e o limite do plano é esperado.
- `Equipe.kt`: subagentes que editam, 3 ao mesmo tempo, com as aprovações na conversa principal. Um arquivo em uso por um agente é recusado aos outros. Um agente não cria o próprio time, para caber na memória.
- **Música** (`Musica.kt`, `Tocador.kt`, `TelaMusica.kt`): o ícone de nota na gaveta, `/music`, `/music lofi` ou pedir ao agente (ferramenta `music`, só do líder). Toca com o app fechado e com a tela bloqueada, pelo Media3.
  - *Fontes, todas grátis, sem conta e sem chave:* [Audius](https://docs.audius.co/api) (músicas inteiras e listas), [Internet Archive](https://archive.org) (shows autorizados, netlabels e licença livre), [Radio Browser](https://api.radio-browser.info) (rádios do mundo; só as de https e sem HLS) e as músicas do próprio celular, se a pessoa permitir.
  - *Artistas de gravadora não tocam aqui.* Nenhum serviço deixa outro app tocar o catálogo deles: o Spotify, por exemplo, exige Premium e limita um app pequeno a 5 pessoas. O app abre a busca no Spotify, YouTube Music ou Deezer.
  - *Tocar só enquanto o agente trabalha:* a música para quando ele termina. Opcional.
- **MCP** (`Mcp.kt`, `LoginMcp.kt`, `ConfigMcp.kt`, `LojaMcp.kt`, `TelaMcp.kt`): servidores por endereço ou por um programa no Linux.
  - *Protocolo:* fala 2026-07-28 e volta para os antigos, até o SSE de 2024. Perguntas do servidor à pessoa (formulário ou endereço), progresso, recursos, imagens e prompts, que viram `/servidor:prompt`. Ficam de fora: telas `ui://` (MCP Apps), tarefas longas (tasks) e o aviso de listas mudadas por HTTP, que pediria uma conexão sempre aberta.
  - *Login:* pelo navegador (OAuth 2.1 com PKCE, emissor conferido e registro automático), com renovação e revogação; ou um token. O GitHub usa o que já está conectado no app. Os valores citados como `${NOME}` ficam cifrados.
  - *Acrescentar:* lista dos mais usados, busca no [catálogo oficial](https://registry.modelcontextprotocol.io), colar qualquer formato (Claude, Cursor, VS Code, Codex, Gemini, OpenCode, `claude mcp add …`, links de instalar) ou importar do Linux. Docker não roda no celular.
  - *Projeto:* os servidores de `.mcp.json` e parecidos só ligam depois de aprovados, e a aprovação cai se a configuração mudar.
  - *Permissão:* toda chamada pergunta. A pessoa libera uma ferramenta, todas as que só leem, ou a desliga.
  - *Bateria:* a lista de ferramentas de um programa fica guardada por 7 dias, e ele só abre quando uma é usada.

## As ferramentas do computador

Todas as do CLI existem aqui, menos `hub`, `use_window` e `screen`. Um modelo as vê conforme o que há: sem o Linux, somem as da oficina; sem conselheiro escolhido, some `ask_advisor`.

- **Na oficina** (`oficina.mjs`, `Oficina.kt`): `run_program`, `terminal`, `code`, `rename_symbol`, `debug`, `debug_control` e `generate_image` rodam o código de `src/`, levado dentro do APK, no Node do Linux. O Node e o Python são instalados no primeiro uso. Tudo o que elas pedem no meio (outra ferramenta, uma senha) volta ao laço, com as permissões de sempre.
- `code` precisa de um servidor de linguagem instalado no Linux; `generate_image`, do Codex com login.
- `run_before` copia o projeto e desfaz nele o que as ferramentas de arquivo mudaram. O que um comando de shell mudou não tem foto e fica como está agora.
- `play_game` e `render_image` usam o navegador do Android, numa tela virtual. Teclas e toques são eventos do sistema; o Android não deixa um app imitar o mouse por inteiro, então ele é feito por script (`isTrusted` falso).
- `ask_advisor` (`/advisor`), `/review with` e `talk_to_agent` (Codex e Gemini instalados) são portados em Kotlin.
- As menos usadas ficam atrás da busca de ferramentas do ChatGPT e do Claude; pelo OpenRouter vão inteiras em toda chamada.

## O que muda em relação ao computador

- Provedores: assinatura do ChatGPT (uma ou mais contas), OpenRouter, Anthropic por chave de API (`Anthropic.kt`), a assinatura do Claude, mais os agentes acima. Cada conversa fica na conta do ChatGPT em que nasceu: o raciocínio cifrado só abre lá.
- O que o Android impede: `newcodex hub` e a janela do `/window` (aqui o que há é o Controle do celular), e tudo o que é do terminal (`/panel`, `/images` em Sixel, `/exit`, atalhos de teclado).
- O shell é o do Android (`sh` e toybox) até a pessoa ligar o **Linux**: um Alpine baixado de dl-cdn.alpinelinux.org (com a soma conferida) e aberto pelo proot, sem root. Aí o agente e o terminal têm Node, Python, Git, compiladores e servidores. O projeto fica no mesmo caminho lá dentro, e o resto do app não aparece.
- O proot vem do Termux por `traz-proot.py` e as licenças estão em `LICENCAS-proot.md`. O Android só executa o que veio no APK: por isso ele vai em `jniLibs`, e o carregador dele abre os programas do Alpine.
- O **Terminal** é um terminal de verdade, com o emulador do Termux (`Terminal.kt`, `traz-terminal.py`): abas, cores, mouse, histórico, seleção, letra que muda com dois dedos e uma barra com as teclas que o celular não tem. As cores seguem o tema do celular, claro ou escuro. A fonte vem no app (`traz-fonte.py`), porque a de muitos celulares não tem os símbolos dos agentes. Sem aba aberta, e no **+**, estão os agentes instalados (Claude Code, Codex, Gemini CLI, OpenCode) e o NewCodex do computador, cada um com a tela dele. O login que um deles abre vai para o navegador do celular (`xdg-open`), e um toque num endereço também o abre. Dá para anexar um arquivo, escrever num campo com corretor e ditado, e ser avisado quando o programa toca o sino, ou um agente para de trabalhar, com o app fechado. Subir para ler não é desfeito pela saída nova. As abas seguem rodando fora da tela; se o Android encerrar o app, elas se perdem.
- No terminal, o que um agente faz é entre ele e a pessoa: as permissões, as regras e o desfazer do NewCodex não valem. O Codex roda ali sem a caixa de proteção dele, que o celular não permite, e decide sozinho quando perguntar.
- Comandos em segundo plano como no computador; o botão Ver e `check_page` abrem um servidor em `localhost`.
- Skills públicas de skills.sh, com as conferências de `acha-skills.mjs`: commit fixo, soma de cada arquivo, e a pessoa lê antes.
- Ferramentas que só existem aqui, descritas em `exporta.mjs`: `git_read` e `git_write` (JGit), `github_api`, `web_fetch` e `check_page`, com que o agente abre a página que fez numa tela virtual e recebe imagem, erros e o resultado de um script.
- Também têm: modo plano, perguntas com opções, `/review`, `/explain`, `/init` e `/compact`, com os textos de `src/`, e as suas instruções para todos os projetos.
- GitHub: o clone é raso (30 commits; `full_history` traz o resto) e continua com a tela fechada. A tela Git e GitHub troca de ramo, faz commit, envia, abre pull request, mostra o CI e põe o agente para trabalhar numa issue ou revisar um PR.
- Memória no formato do computador, skills do projeto e as instaladas de um repositório.
- `/check`, `/mutate`, `/prune`, `/merge`, `/map`, `/api`, `/dedupe`, `/trim`, `/why`, `/choices` e `/verify` são os da CLI, com o código dela (`comandos.mjs`, na oficina): precisam do Linux, e o Git entra nele no primeiro uso. Valem para o último pedido, pelas fotos do app, que só têm o que as ferramentas de arquivo mudaram. Com `/check auto`, o que já passava roda no fim de cada pedido que mudou código, e o que quebrou volta ao agente uma vez, antes de ele encerrar. Para o `/why`, as outras conversas do projeto que citam o arquivo vão ao Linux só enquanto ele procura.
- Os outros comandos da CLI que aqui são uma tela ou um botão (`/diff`, `/resume`, `/account`, `/theme`, `/errors`…) abrem essa tela.
- `/game`, `/dual`, `/discuss`, `/todo`, `/secrets` e `/fast` são feitos aqui (`GameDev.kt`, `Sessao.kt`, `Tarefas.kt`, `Projeto.kt`), com os textos e o guia de `src/`. No `/discuss` conversam modelos, e não agentes de fora.
- `/schedule` (`Agenda.kt`, `Despertador.kt`): o Android acorda o app na hora com um alarme exato, mesmo fechado, e o pedido roda na conversa em que foi marcado, com a permissão que estiver valendo. Reiniciar o celular não perde nada. Não existe `--os`: aqui é sempre assim.
- Com o Linux ligado, `olha.mjs` confere com o código da CLI os pacotes novos (`/packages`), o texto que não aparece na tela (`/hidden`) e o ensaio de um comando perigoso numa cópia, e prepara a pergunta ao modelo de decisão (`/decisions`). A chave do OpenRouter não entra no Linux: quem consulta é o Kotlin (`Conferente.kt`).
- `/add-dir` junta outro projeto do app, e não uma pasta qualquer: o Android não deixa o app ver as outras. As ferramentas da oficina (`terminal`, `run_program`, `debug`) continuam vendo só o projeto.
- No fim de um pedido que mudou arquivos, com o Linux e o Git já lá, o app mostra a prova da CLI (`prova.mjs`): a última conferência, testes enfraquecidos, os testes de antes no código novo, função repetida e o que mudou para quem usa. Sem o Git, só rodam as leituras que a pessoa ligou.
- `/timestamps`: a hora fica no `.jsonl`, no campo `em` da CLI, e nunca vai ao modelo.
- `/best` (`Melhor.kt`): cada tentativa é uma conversa na própria cópia do projeto, até três ao mesmo tempo, sem as ferramentas da oficina. Ninguém responde por ela: o que precisaria de aprovação é negado. As regras e os hooks valem lá e, de novo, quando a escolhida entra no projeto.
- `git_write` nunca força um envio, não põe um `.env` novo num commit e não roda os hooks do repositório. O token do GitHub só vai a github.com e api.github.com.
- Os `.env` não abrem para o modelo, e os valores deles (8 caracteres ou mais, na raiz do projeto) viram `<SECRET:NOME>` em todo resultado.
- "Desfazer" cobre o que as ferramentas de arquivo mudaram, não o que um comando de shell mudou.
