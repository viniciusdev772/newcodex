# ACP e outros agentes

Lido em 30/12/2026: o [Agent Client Protocol][acp] versões 1 e 2, o [registro de agentes][reg], e do Claude Code o [modo sem tela][hl], as [opções][cli], as [permissões][perm] e as [regras de uso][legal].

**Nada aqui foi medido com o Claude Code, o Gemini ou o Zed reais, salvo onde está dito.** Os testes usam programas de mentira que seguem o formato documentado (`testes/acp/`).

## Escolhas

| Escolha | Por quê |
| --- | --- |
| ACP versão 1 | A 2 é prévia e ainda muda. A 1 é a estável |
| O Claude Code por `claude -p` com entrada e saída em `stream-json`, e não por ACP | Ele não fala ACP. O adaptador do registro usa o Agent SDK, e para produto de terceiros a regra da assinatura ali é menos clara. O `claude` original, sem mudança e com o login da própria pessoa, é o caso que as [regras][legal] descrevem |
| Um processo aberto entre as mensagens | Abrir de novo a cada mensagem custaria a partida do programa e a leitura da conversa |
| `--permission-prompt-tool` | É o jeito documentado de outro programa responder às permissões dele |
| `--setting-sources user --strict-mcp-config` | Sem tela, os hooks e servidores MCP de um repositório rodariam sem perguntar se a pasta é de confiança |
| `ANTHROPIC_API_KEY` sai do ambiente dele | Com ela, ele cobraria por uso em vez de usar a assinatura. `"usaChave": true` na configuração do convidado a mantém |

O NewCodex não lê, não pede e não guarda o login de nenhum convidado. **Quem publica o NewCodex deve ler as [regras][legal]**, que podem mudar: elas também pedem para não usar o nome do Claude Code no nome de um produto ou recurso, e por isso o comando é `/agent`.

## O caminho de uma ação

O convidado pede → `traduz` (`src/acp/convidados.mjs`) acha a chamada nossa igual → `Sessao#faz` decide com `soConfere`: regras da pessoa, modo plano, hooks `PreToolUse`, aprovação → foto → a resposta volta → **quem executa é o convidado**.

- O título que um agente ACP dá à ação é texto dele: a pessoa vê o caminho, o diff ou o comando, e por eles se decide.
- Ação sem equivalente sempre pergunta à pessoa, menos no `/bypass` e, no automático, a busca e a leitura na web do Claude Code.
- "Permitir sempre" nunca é respondido a um convidado se houver "permitir uma vez".

## O Claude da assinatura como modelo (`src/provedores/claudecode.mjs`)

É outra coisa: aqui o Claude Code não é um convidado que trabalha sozinho, e sim o motor de um modelo do NewCodex. Tudo por opções documentadas ([linha de comando][cli], [variáveis](https://code.claude.com/docs/en/env-vars)):

| Escolha | Por quê |
| --- | --- |
| `--tools` só com `WebSearch` e `ToolSearch`, e as nossas por MCP | Quem executa é o laço do NewCodex: por isso time, `/goal` e o resto valem |
| Uma chamada MCP fica esperando enquanto o NewCodex a executa | A resposta do modelo continua de onde estava, com o raciocínio e o cache |
| `--system-prompt-file` | Os prompts são os mesmos do Claude por chave |
| `DISABLE_AUTO_COMPACT`, `CLAUDE_CODE_DISABLE_CLAUDE_MDS`, `CLAUDE_CODE_DISABLE_AUTO_MEMORY` | O NewCodex já faz isso |
| `CLAUDE_CODE_DISABLE_BACKGROUND_TASKS` | Uma ferramenta demorada iria para segundo plano, e ele seguiria sem o resultado |
| `--permission-mode dontAsk` com só as nossas liberadas | A aprovação é a do NewCodex |
| `disableAllHooks` em `--settings` | `--setting-sources user` também liga os plugins da pessoa, e os hooks deles punham texto na conversa e rodavam a cada pedido. Medido em 30/12/2026 com o Claude Code 2.1.358, com um prompt curto e vários plugins: 3.540 tokens de entrada com os hooks, 908 sem. Os hooks do NewCodex continuam valendo |
| `--resume` depois de Esc ou de trocar modelo, esforço ou ferramentas | Continua a conversa; o histórico reescrito (compactar, `/undo`) começa outra, com a transcrição |

**Os termos.** O binário não é modificado, o login é da pessoa e não passa pelo NewCodex. A Anthropic também diz que terceiros não podem rotear pedidos pelas credenciais de planos em nome dos usuários: usar o programa da própria pessoa como motor é uma leitura nossa do que ela permite. Quem publica deve ler as [regras][legal].

As ferramentas raras e os servidores MCP grandes ficam adiados, com a busca do Claude Code ([documentação](https://code.claude.com/docs/en/mcp#scale-with-mcp-tool-search)): as de sempre levam `anthropic/alwaysLoad`.

## As nossas ferramentas no convidado

A mesma ponte MCP que leva o `ask_model` leva as ferramentas do NewCodex (`#ofertas`): só as que ele não tem. Cada chamada entra por `usa` e `#faz`, como as do modelo. Numa mensagem só de leitura vale o que vale no modo plano. Ele lê a lista ao abrir: quando ela muda, o programa é aberto de novo na mesma conversa. O T3 Code faz igual, com um servidor MCP HTTP local ([documento dele](https://github.com/pingdotgg/t3code/blob/80871270f9a13955a25ac5513aab8ac255065878/docs/orchestration-v2/orchestrator-mcp-server.md)); nada dele é usado aqui. O time (`spawn_agents`) fica de fora: o Claude Code tem os subagentes dele.

## O que o Claude Code recebe de nós

| O quê | Por onde |
| --- | --- |
| Quem somos, as ferramentas e o Game Dev | `--append-system-prompt-file`, no fim do prompt dele, que fica inteiro. Vale desde a primeira mensagem e volta depois que ele compacta. Numa conversa já aberta o prompt gravado não muda, e por isso ligar o Game Dev no meio também vai na mensagem |
| O mesmo, para os subagentes dele | hook `SubagentStart` por HTTP, na ponte, passado em `--settings` |
| Recado no meio do trabalho | mensagem com `priority: "next"`. O `result` diz em `user_message_uuids` quais ele leu; se falta algum, vem outra resposta |
| Lista de tarefas | `CLAUDE_CODE_ENABLE_TODO_TOOLS=1` e `CLAUDE_CODE_ENABLE_TASKS=0`: o `TodoWrite` traz a lista inteira |
| Limite da assinatura | evento `rate_limit_event` |

## Limites conhecidos

- **O que o convidado não pergunta, não vemos antes.** Leituras, e o que a pessoa já liberou nas configurações dele, acontecem sem passar por aqui. As mudanças em arquivos ainda aparecem no `/diff` e voltam com o `/undo`, porque a foto é tirada antes da mensagem.
- **Ele lê os arquivos por conta própria.** O cofre de segredos esconde o que nós mandamos a ele e o que mostramos dele, e não o que ele lê.
- `/budget` não conta o que um convidado gasta: a cota é da conta dele.
- Hooks `PostToolUse` e os pacotes conferidos não valem para o que ele executa.
- `newcodex acp` trabalha numa pasta por processo e não usa os servidores MCP que o editor oferece, só os do NewCodex.

[acp]: https://agentclientprotocol.com/protocol/v1/overview
[reg]: https://agentclientprotocol.com/get-started/registry
[hl]: https://code.claude.com/docs/en/headless
[cli]: https://code.claude.com/docs/en/cli-reference
[perm]: https://code.claude.com/docs/en/permissions
[legal]: https://code.claude.com/docs/en/legal-and-compliance
