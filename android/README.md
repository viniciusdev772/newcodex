# NewCodex para Android

App próprio, em Kotlin, feito a partir do que existe em `src/`. **Versão 0.5.0:** o núcleo é testado; as telas são testadas por uma pessoa, no aparelho.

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

Sem `NEWCODEX_CHAVE` (o arquivo `.jks`) e `NEWCODEX_SENHA`, o APK sai com a assinatura de teste, e não instala por cima do oficial. A chave nunca entra no repositório.

## Desempenho

- Cada item da conversa vira texto uma vez, e a tradução para o OpenRouter é incremental: o passo 500 custa o mesmo que o 5.
- O corpo da requisição sai em pedaços para a rede, sem montar a conversa inteira na memória.
- ChatGPT por WebSocket, mandando só o que é novo; uma conexão HTTP é reaproveitada entre os passos.
- Leituras vizinhas rodam juntas. A busca usa todos os núcleos e RE2, que não trava com nenhum padrão.

- Repositório grande: clone raso, cache pequeno do Git e arquivos grandes lidos aos pedaços. As listas do GitHub que não mudaram voltam como 304.
- Esperando a pessoa responder, o app solta o processador; resposta comprida é redesenhada menos vezes.

## Android antigo

O app aceita do Android 8 em diante, e os testes rodam numa JVM que tem tudo. `confere-api.py` lê o `.dex` final e diz o que ele chama e o Android 8 não tem; o CI roda isto. Foi assim que se viu que o JGit grava cada arquivo do clone com um método do Android 13: o build o troca pelo de `Antigo.kt`.

Nem tudo é método que falta. Fechar um `InflaterInputStream` no Android destrói até o `Inflater` que veio de fora, e o JGit reaproveita os dele: baixar um repositório com arquivo grande dava "Inflater has been closed". `ComoAndroidTest` roda o JGit com esse comportamento, para o defeito aparecer sem aparelho.

## Agentes de fora

Claude Code, Codex, Gemini CLI e OpenCode rodam no Linux do celular e aparecem na lista de modelos. O caminho é o de `docs/acp.md`, portado: `Convidado.kt` abre o Claude Code por `stream-json` e os outros por ACP 1, `Ponte.kt` recebe os pedidos de licença e `Sessao.recusa` decide pelas mesmas regras das nossas ferramentas. Quem executa é o agente.

- O login é feito pela pessoa, no programa dele, pelo terminal do app. O app nunca lê, pede ou guarda esse login, e o Claude Code vem do pacote oficial, sem modificação.
- Antes de um arquivo mudar com licença, ele é fotografado: a revisão e o desfazer valem. O que um comando do agente mudar fica de fora, como no nosso shell.
- O OpenCode edita sem perguntar por padrão: o app o abre com a configuração que pede. O Codex decide sozinho quando perguntar.
- Os `.env` são escondidos do que você escreve e do que fica no histórico, mas o agente lê o projeto com as ferramentas dele, e ali nada é escondido.
- Trocar de modelo no meio da conversa leva o registro do que aconteceu. O programa fecha depois de 3 minutos parado e retoma a mesma conversa.
- Medido em x86_64, em 31/12/2026: Claude Code 2.1.352, Codex 0.180.0 (codex-acp 2.18.0), Gemini CLI 0.74.1 e OpenCode 1.19.6 instalam e respondem ao protocolo; Claude Code e OpenCode, do pedido à resposta. Em aparelho, nada disso foi medido ainda.

## O que muda em relação ao computador

- Provedores: assinatura do ChatGPT e OpenRouter, mais os agentes acima.
- O shell é o do Android (`sh` e toybox) até a pessoa ligar o **Linux**: um Alpine baixado de dl-cdn.alpinelinux.org (com a soma conferida) e aberto pelo proot, sem root. Aí o agente e o terminal têm Node, Python, Git, compiladores e servidores. O projeto fica no mesmo caminho lá dentro, e o resto do app não aparece.
- O proot vem do Termux por `traz-proot.py` e as licenças estão em `LICENCAS-proot.md`. O Android só executa o que veio no APK: por isso ele vai em `jniLibs`, e o carregador dele abre os programas do Alpine.
- Comandos em segundo plano como no computador; o botão Ver e `check_page` abrem um servidor em `localhost`.
- Skills públicas de skills.sh, com as conferências de `acha-skills.mjs`: commit fixo, soma de cada arquivo, e a pessoa lê antes.
- Ferramentas que só existem aqui, descritas em `exporta.mjs`: `git_read` e `git_write` (JGit), `github_api`, `web_fetch` e `check_page`, com que o agente abre a página que fez numa tela virtual e recebe imagem, erros e o resultado de um script.
- Também têm: modo plano, perguntas com opções, `/review`, `/explain`, `/init` e `/compact`, com os textos de `src/`, e as suas instruções para todos os projetos.
- GitHub: o clone é raso (30 commits; `full_history` traz o resto) e continua com a tela fechada. A tela Git e GitHub troca de ramo, faz commit, envia, abre pull request, mostra o CI e põe o agente para trabalhar numa issue ou revisar um PR.
- Memória no formato do computador, skills do projeto e as instaladas de um repositório, e `explore`: até 4 agentes que só leem, ao mesmo tempo.
- Não há ainda subagentes que editam, MCP, hooks, `/rules`, `run_program` nem as cobranças antes de encerrar.
- `git_write` nunca força um envio, não põe um `.env` novo num commit e não roda os hooks do repositório. O token do GitHub só vai a github.com e api.github.com.
- Os `.env` não abrem para o modelo, e os valores deles (8 caracteres ou mais, na raiz do projeto) viram `<SECRET:NOME>` em todo resultado.
- "Desfazer" cobre o que as ferramentas de arquivo mudaram, não o que um comando de shell mudou.
