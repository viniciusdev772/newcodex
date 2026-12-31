# NewCodex para Android

App próprio, em Kotlin, feito a partir do que existe em `src/`. **Em construção:** o núcleo está pronto e testado; as telas ainda não existem, então não há APK para instalar.

- `nucleo/`: o laço do agente em Kotlin puro, sem nada do Android, testado sem emulador.
- `exporta.mjs`: a cada build, tira de `src/` os prompts, as ferramentas e a lista de comandos perigosos. Mudou lá, muda aqui. Se um texto de que ele depende sumir, o build falha em vez de levar o errado.
- `IgualdadeTest`: as mesmas entradas no JavaScript e no Kotlin têm de dar a mesma resposta.

```
npm ci --ignore-scripts          # na raiz do repositório; precisa do Node 24
cd android && ./gradlew :nucleo:test     # JDK 17 ou mais novo
```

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
