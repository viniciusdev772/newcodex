# NewCodex para Android

App próprio, em Kotlin, feito a partir do que existe em `src/`. **Versão 0.3.0:** o núcleo é testado; as telas são testadas por uma pessoa, no aparelho.

- `nucleo/`: o laço do agente em Kotlin puro, sem nada do Android, testado sem emulador.
- `app/`: as telas (Compose, no desenho "Folha"), o serviço que mantém o trabalho vivo fora da tela, os logins cifrados pelo Keystore e a tela Ver, que roda a página do projeto.
- `exporta.mjs`: a cada build, tira de `src/` os prompts, as ferramentas e a lista de comandos perigosos. Mudou lá, muda aqui. Se um texto de que ele depende sumir, o build falha em vez de levar o errado.
- `IgualdadeTest`: as mesmas entradas no JavaScript e no Kotlin têm de dar a mesma resposta.

```
npm ci --ignore-scripts          # na raiz do repositório; precisa do Node 24
cd android && ./gradlew :nucleo:test     # JDK 17 ou mais novo
./gradlew :app:assembleRelease                # precisa do SDK do Android; sai em app/build/outputs/apk/release
```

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

## O que muda em relação ao computador

- Provedores: assinatura do ChatGPT e OpenRouter.
- O shell é o do Android (`sh` e toybox): sem Node ou Python, por enquanto. O `.gitignore` é aplicado por nós.
- Ferramentas que só existem aqui, descritas em `exporta.mjs`: `git_read` e `git_write` (JGit), `github_api`, `web_fetch` e `check_page`, com que o agente abre a página que fez numa tela virtual e recebe imagem, erros e o resultado de um script.
- Também têm: modo plano, perguntas com opções, `/review`, `/explain`, `/init` e `/compact`, com os textos de `src/`, e as suas instruções para todos os projetos.
- GitHub: o clone é raso (30 commits; `full_history` traz o resto) e continua com a tela fechada. A tela Git e GitHub troca de ramo, faz commit, envia, abre pull request, mostra o CI e põe o agente para trabalhar numa issue ou revisar um PR.
- Memória no formato do computador, skills do projeto e as instaladas de um repositório, e `explore`: até 4 agentes que só leem, ao mesmo tempo.
- Não há ainda subagentes que editam, MCP, hooks, `/rules`, `run_program`, comandos em segundo plano nem as cobranças antes de encerrar.
- `git_write` nunca força um envio, não põe um `.env` novo num commit e não roda os hooks do repositório. O token do GitHub só vai a github.com e api.github.com.
- Os `.env` não abrem para o modelo, e os valores deles (8 caracteres ou mais, na raiz do projeto) viram `<SECRET:NOME>` em todo resultado.
- "Desfazer" cobre o que as ferramentas de arquivo mudaram, não o que um comando de shell mudou.
