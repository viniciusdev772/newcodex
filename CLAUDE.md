# CLAUDE.md

This file provides guidance to Claude Code (claude.ai/code) when working with code in this repository.

NewCodex é um agente de código para o terminal que roda na assinatura do ChatGPT, em modelos do OpenRouter ou nos Claude 5.6, pela API da Anthropic ou pela assinatura (com o Claude Code instalado). É JavaScript puro (ESM, `.mjs`), sem etapa de build nem linter, com duas dependências (`highlight.js` e, só na página do `newcodex hub`, `@xterm/xterm`).

## Comandos

Exige **Node 24 ou mais novo**. No Node 22 parte dos testes é cancelada ("Promise resolution is still pending").

```
npm install
npm link                                                      # deixa o comando `newcodex` apontando para o clone
npm test                                                      # node --test "testes/*.mjs"
node --test testes/teste-mcp.mjs                              # um arquivo
node --test --test-name-pattern="limite do plano" testes/teste.mjs   # um teste, pelo nome
npm run portatil                                              # dist/newcodex.exe, com o Node embutido (só no Windows)
```

O CI (`.github/workflows/publica.yml`) testa no **Windows**, onde o projeto é feito e usado, e **só depois que o commit chega à `main`**: num pull request rodam apenas os testes do Android. Prefira a nuvem: não rode a suíte inteira nem o Gradle no computador do dono; envie, acompanhe com `gh run` e corrija o que falhar. No Linux, os testes só de Windows são pulados e dois falham sem que haja defeito no código, porque dependem de PowerShell ou de caminhos do Windows:
- `lista fixa: o que nenhum modelo aprova` (`teste-openrouter.mjs`)
- `sem permissões: ninguém pergunta, nem para apagar nem o time…` (`teste-integra.mjs`)

No Windows, rode os testes pelo **PowerShell**: pelo Git Bash do Claude Code, `Windows: console sem eco e com linha é senha, e Ctrl+C chega ao programa` (`teste-terminal.mjs`) falha sempre no Ctrl+C.

Lançar versão: escreva a entrada dela em `src/novidades.json`, nas três línguas (`teste-falhas.mjs` cobra), e mude a versão com `npm version minor --no-git-tag-version --ignore-scripts` (ou `patch`; sem o `--ignore-scripts`, o `postversion` faz `git push`) e envie à `main`. Se ela ainda não está no npm, o CI testa, publica, cria a tag e põe o `.exe` portátil na release. **Mudar a versão na `main` é publicar**: faça isso sempre que terminar uma mudança que entra no pacote (`cli.mjs`, `src/` ou dependências), sem esperar pedirem. Trabalhe sempre na `main`, com commit e push direto, sem branch nem pull request; se houver um pull request aberto, faça o merge sem perguntar. Mudança só de documentação, testes ou `android/` vai sem versão nova. Mesmo sem versão nova, quem usa `"atualizar": "main"` recebe cada commit da `main` que passou no CI (`src/atualiza.mjs`).

## Convenções

- Nomes, comentários, testes e commits em português. O que o **modelo** lê (prompts, descrições e erros de ferramenta, avisos `[harness]`) é em inglês.
- O que a **pessoa** lê é escrito em português dentro de tr`...` (`src/idioma.mjs`) e traduzido em `src/idiomas/en.json` e `es.json`: a chave é o próprio texto, com `{0}`, `{1}` no lugar dos valores. Texto novo ou mudado exige as duas traduções; `testes/teste-idioma.mjs` diz o que falta. Nunca use tr em estado interno (`'rodando'`, `'na fila'`) nem em constante de módulo: para tabelas há `porIdioma(() => ...)`.
- Comandos `/` e opções da linha de comando são sempre em inglês (`src/tela/comandos.mjs`). Os nomes antigos em português são apelidos que continuam funcionando.
- `// ponytail:` marca uma simplificação deliberada, com o limite conhecido dela.
- `README.md` (inglês) e `README.pt-BR.md` dizem a mesma coisa: mude os dois juntos. A seção "Files" descreve cada arquivo de `src/`.
- `src/guia/newcodex/` é o guia do NewCodex que o próprio agente lê (skill embutida, em inglês). Comando, opção, configuração ou evento de hook novo entra lá; `testes/teste-guia.mjs` diz o que falta.
- Não mova `cli.mjs` da raiz (a atualização automática das versões já instaladas reabre por ele) nem renomeie `publica.yml` (o Trusted Publishing do npm confia nesse nome).
- Em `src/agente/prompts.mjs`, prefira cortar a acrescentar: instrução ampla atrapalha os modelos bons e custa cota. Modelo novo herda o perfil da família.

## Arquitetura

**O laço.** `Sessao.turno()` em `src/agente/agente.mjs` é o centro: chama o modelo, executa as ferramentas, entrega os recados escritos no meio do trabalho, compacta quando enche e só encerra depois das cobranças do `Vigia` (`harness.mjs`). Com `/goal`, também depois de uma conferência independente. As regras ficam em módulos vizinhos que não chamam a API (`harness`, `objetivo`, `tarefas`, `plano`, `equipe`), para serem testadas sozinhas.

**O agente não conhece o terminal.** Tudo sai pelo objeto `ui` (`aprova`, `ferramenta`, `resultado`, `aviso`…). Há duas implementações: a do modo `exec`, em `src/cli.mjs`, e a de tela cheia, em `src/tela/tui.mjs`. Método novo precisa valer nas duas ou ser chamado com `?.`.

**O histórico só cresce.** Nunca reescreva mensagens anteriores: o cache do servidor depende disso. Trocar de modelo, de modo ou de regras acrescenta uma mensagem `developer` (`prepara`, `#situa`). A lista de ferramentas também é parte do cache: o que depende do ambiente é decidido uma vez por conversa (como `comLsp`). Só a compactação substitui o histórico. Cada conversa é um `.jsonl` em `~/.newcodex/sessoes`. Ao lado dele, o `Registro` (`compacta.mjs`) guarda os fatos exatos (pedidos, arquivos, comandos, negativas) sem modelo no meio, e deles dependem a compactação e as sugestões do próximo pedido.

**A conta do contexto.** Um número só (`contexto`) decide a compactação, aparece na tela e vira o aviso de quanto resta: o que o servidor contou na última resposta mais a estimativa do que veio depois. Não faça outra soma em outro lugar. `estima.mjs` e `Estima.kt` têm de dar o mesmo número, e errar para menos é o erro grave. Campo nosso num item (`soma`, `resta`, `visto`, `em`) sai antes de ir ao modelo. O porquê de cada regra e as medidas estão em `docs/contexto.md`.

**Ferramentas.** Todas acabam no objeto `FERRAMENTAS` (`src/ferramentas/ferramentas.mjs`); os outros módulos exportam `FERRAMENTAS_*`, juntadas em `agente.mjs`. Os campos de cada uma decidem como é tratada:
- `le`: não muda nada, roda em paralelo e sem aprovação dentro do projeto.
- `edita`: muda arquivos; é recusada no modo plano e pergunta sempre se for fora do projeto.
- `interna`: só mexe em coisa do NewCodex; não pergunta nem tira foto.
- `caminhos(args)`: onde mexe. `mostra(args)`: o que a pessoa vê antes de aprovar. `perigo(args)`: pergunta até no automático.

**Um caminho só para permissões.** Chamada direta, de subagente ou de dentro de um `run_program` passa por `#faz()`: `#analisa` (validação, caminhos, perigo), `#barra` (modo plano, papel do subagente), modelo de decisão (`decide.mjs`), aprovação, foto para o `/undo` (`fotos.mjs`) e execução. Não crie atalho por fora. Não há sandbox: `PERIGOS` e a lista fixa de `decide.mjs` reconhecem comandos pelo texto, e nota de modelo nunca passa por cima deles. O `/bypass` não pede licença para nada, sem exceção (`permissao.mjs`): pergunta nova passa por `pergunta()` ou confere `semPerguntas()`. O `ask_user` vale em todo modo. As regras da pessoa (`/rules`, `travas.mjs`) também valem dentro de `#faz()`, em todos os modos, `/bypass` incluído: só fatos exatos (caminho, comando, código de saída), nunca interpretação.

**Sem palpite por regex.** O harness não cobra, avisa nem trava o modelo com base em regex que adivinha a intenção de um texto ou comando. Ao modelo vão só fatos (código de saída, arquivo que mudou, tokens gastos); o que for palpite informa a pessoa. A exceção é a segurança (`PERIGOS`, lista fixa de `decide.mjs`).

**A prova.** O que a pessoa lê no fim do pedido sobre testes (`prova.mjs`) é medido por código de saída e pela diferença entre fotos, nunca pelo que o modelo diz. `antes.mjs` roda um comando numa cópia do código de antes do pedido; as dependências entram por ligação, que sai antes de a cópia ser apagada.

**Subagentes** são outras `Sessao`, com `pai` e `agente`, que dividem com a do líder as fotos, o gasto e as permissões. `equipe.mjs` cuida de quem roda, espera e pergunta, e de não dar o mesmo arquivo a dois. `pai` é sempre a conversa principal; `chefe`, quem o criou. Com `agente.completo` ele tem todas as ferramentas do principal, e o próprio time; revisores, `/discuss` e o modo plano ficam sem isso e só leem.

**Provedores.** O formato interno é o da Responses API. `rede.mjs` fala com o ChatGPT por WebSocket (o `Fio`, que mantém o cache) e cai para HTTP; `openrouter.mjs` e `anthropic.mjs` traduzem a conversa para lá. A escolha é pelo slug do modelo (`qual.mjs`). A Anthropic recusa ou descarta o raciocínio se algo já enviado mudar: `paraLa` precisa dar sempre o mesmo resultado para o mesmo começo de conversa. Os prompts dos Claude misturam textos publicados por ela, palavra por palavra, e linhas nossas tiradas do system card; `docs/prompting-claude.md` diz qual é qual e o motivo de cada um (os do GPT, `docs/prompting-openai.md`). Não reescreva os dela sem motivo, e atualize o documento junto com o prompt.

**Claude pela assinatura.** Os modelos `@plan` (`claudecode.mjs`) são um provedor como os outros: o Claude Code instalado é só o motor, sem as ferramentas dele, e cada ferramenta nossa que ele chama por MCP sai de `pede()` como `function_call`. O resultado volta na chamada seguinte, enquanto o processo espera. `doPlano` é só o plano ChatGPT; use `daAssinatura` para este. Os `@opencode/…` (`opencode.mjs`) são o mesmo com o servidor do OpenCode 2, que fica com os logins; o app Android fala com a API da versão 1, que é outra.

**Segredos e hooks.** Tudo o que vai a um modelo passa por `cofre.esconde` (`src/ferramentas/cofre.mjs`) **antes** de ser cortado, e a ferramenta executa com `a.valores` (reais) enquanto a tela e os hooks veem `a.args` (marcas). Os hooks da pessoa (`src/hooks/`) rodam dentro de `#faz()`: ferramenta nova não pode escapar deles, e um hook nunca afrouxa as regras.

**Cópias do projeto.** `run_before`, `/check`, `/mutate`, `bench`, `/best` e o ensaio trabalham em cópias (`copias.mjs`), nunca no projeto. As dependências são ligações, que saem antes de a cópia ser apagada.

**Caminhos no Windows.** A mesma pasta tem um nome curto (`RUNNER~1`) e um longo; o Git responde com o longo. Antes de comparar caminhos de origens diferentes, passe os dois por `fs.realpathSync.native` (o `realpathSync` comum não desfaz o nome curto).

**Estrutura do código.** `src/estrutura/` lê funções, imports e exports com um leitor próprio (o highlight.js é lento e não marca nomes) e guarda um índice em `~/.newcodex/estrutura`. Arquivo que não dá para ler com segurança é ignorado, nunca adivinhado. O que roda no fim de todo pedido tem orçamento de tempo e não pode derrubar o pedido.

**Servidores de linguagem e depurador.** `src/lsp/` só liga um servidor quando alguém pede, divide-o com o time e diz ao modelo os erros novos de cada edição; quem decide se ele pode ligar é `#faz()`, como num comando. `src/depura/` é uma ferramenta só, sobre o mesmo comando que o agente usaria no shell: entra nos processos de Node e Python por variável de ambiente (`NODE_OPTIONS`, `PYTHONPATH`) e nas outras linguagens por DAP.

**Hub.** `newcodex hub` (`src/hub/`) é um servidor local que abre vários NewCodex em terminais, num quadro no navegador. Cada um é um processo à parte e recebe endereço e código pelo ambiente, que `doAmbiente` (`ligacao.mjs`) lê e apaga antes de qualquer comando rodar. O recado de outro agente não é da pessoa: não aprova nada nem muda permissão. Fora do hub, nada dele vai ao modelo.

**Fila e agendados.** `agenda.mjs` guarda `/queue` e `/schedule`, e quem roda é a tela. Com `/schedule --os` (`sistema.mjs`), o agendador do sistema recebe só `exec --task <id>`; o pedido, a pasta e as permissões ficam num arquivo em `~/.newcodex/tarefas`.

**Modos especializados.** `src/agente/especial.mjs` tem a tabela `ESPECIAIS`; o primeiro é o Game Dev (`especial: 'game'`). O texto do modo entra como mensagem `developer` própria, a ferramenta `play_game` e o guia `src/guia/game-dev/` só existem com ele ligado e, desligado, o que vai ao modelo é idêntico ao de sempre (há teste). As versões das engines no guia envelhecem: a fonte de cada afirmação está em `docs/game-dev.md`.

**Convidados e ACP.** `src/acp/` abre outros agentes (o Claude Code por `stream-json`, os demais por ACP v1) e é o agente de um editor (`newcodex acp`). O que um convidado pede para fazer vira uma chamada nossa (`traduz`) e é decidido em `#faz()` com `soConfere`, mas quem executa é ele. As nossas ferramentas chegam a ele por MCP local (`ponte.mjs`) e rodam por `usa`, como as do modelo. O que não tem equivalente pergunta à pessoa; o título que ele dá não decide nada. O Claude Code roda sem modificação e com o login dele: o NewCodex nunca lê, pede ou guarda esse login (`docs/acp.md`).

**Android.** `android/` é um app em Kotlin com laço próprio; o guia dele é `android/CLAUDE.md`, leia antes de mexer lá. **A CLI e o app têm sempre os mesmos recursos**: o que entra num lado entra no outro no mesmo trabalho, e o que a plataforma impede fica dito no `android/README.md`, com o motivo. `testes/teste-paridade.mjs` compara os comandos e as ferramentas dos dois e falha se sobrar algum. Para um comando da CLI servir ao app sem ser reescrito, a função dele recebe a tela por parâmetro (`src/tela/*-tela.mjs`), e `android/comandos.mjs` a roda no Linux do celular. Para quem mexe em `src/`:
- Prompts, descrições das ferramentas e `PERIGOS` vão para o app a cada build dele (`android/exporta.mjs`). Quem já instalou só recebe com um APK novo, e mesclar na `main` uma mudança em `src/` que altere o APK já o publica (`android.yml`).
- O `exporta.mjs` adapta algumas frases ao celular, e o build do app falha se a frase original sumir: mude as duas juntas. `cd android && ./gradlew :nucleo:test` mostra.
- A lógica não vai junto. Patch, ficha da compactação e tradução do OpenRouter são comparados com o JavaScript em `IgualdadeTest`; o resto (`harness`, `equipe`, `claudecode`, `acp/`) precisa ser portado à mão se a mudança valer para o celular.

**Primeira vez.** `src/tela/boasvindas.mjs` cuida de idioma e conta antes da conversa (`newcodex setup` abre de novo). O idioma vem de `--lang`, da configuração ou do sistema, nessa ordem.

**Tela.** Uma linha é uma lista de trechos `[texto, estilo SGR]`. `texto.mjs` tem as funções puras, `blocos.mjs` e `abas.mjs` transformam conteúdo em linhas, `tela.mjs` redesenha só o que mudou e `tui.mjs` junta tudo com teclado e mouse.

## Testes

Nada sai para a rede nem toca no login real. Os testes que usam `~/.newcodex` trocam `HOME` e `USERPROFILE` por uma pasta temporária **antes** de importar `src/` com `await import(...)`, porque `PASTA` (`auth.mjs`) é calculada ao carregar o módulo. Os que chamam o modelo põem `globalThis.WebSocket = undefined` e trocam `fetch` por respostas SSE falsas. Os programas externos também têm versão falsa: `testes/acp/` (Claude Code e agentes ACP), `testes/hub/` e `testes/lsp-falso.mjs`. Siga esse começo ao criar um arquivo de teste. O idioma nos testes é o português, salvo quando o teste chama `usaIdioma`.
