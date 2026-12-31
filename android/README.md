# NewCodex para Android

App próprio, em Kotlin, feito a partir do que existe em `src/`. **Primeira versão (0.1.0):** o núcleo é testado; as telas são testadas por uma pessoa, no aparelho.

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

## O que muda em relação ao computador

- Provedores: assinatura do ChatGPT e OpenRouter.
- O shell é o do Android (`sh` e toybox): sem Git, Node ou Python, por enquanto. O `.gitignore` é aplicado por nós.
- Não há ainda subagentes, MCP, hooks, skills, `/rules`, `run_program`, comandos em segundo plano nem as cobranças antes de encerrar.
- Os `.env` não abrem para o modelo, e os valores deles (8 caracteres ou mais, na raiz do projeto) viram `<SECRET:NOME>` em todo resultado.
- "Desfazer" cobre o que as ferramentas de arquivo mudaram, não o que um comando de shell mudou.
