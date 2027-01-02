# CLAUDE.md do app Android

App próprio em Kotlin. O laço do agente é daqui; os textos que o modelo lê vêm de `../src/`. O que o app faz e no que difere do computador está em `README.md`: atualize-o junto com o código. As regras do `CLAUDE.md` da raiz também valem.

## Regras

- **Nada de emulador**: quem testa em aparelho é o dono do projeto. Teste o núcleo na JVM, gere o APK e entregue. Não diga que algo funciona no celular sem ele ter confirmado.
- A chave de assinatura fica nos segredos `ANDROID_CHAVE` (o `.jks` em base64) e `ANDROID_SENHA` do GitHub, e a cópia é do dono. Não a troque nem apague: quem usa o app teria de desinstalá-lo. Nenhum segredo entra no repositório: confira antes do commit com `git diff --cached --name-only | grep -E 'senha|local.prop|\.apk|\.jks'`.
- A versão do app (`versionCode` e `versionName`, em `app/build.gradle.kts`) não tem relação com a do `package.json`, que publica no npm. O CI dá o `versionCode` pelo número de commits; o do arquivo vale para um APK feito à mão. Suba o `versionName` a cada mudança que a pessoa nota.
- **Mesclar na `main` é publicar**: o CI publica o APK e quem usa o app o recebe (`README.md`, em Atualização). A release e a tag `android` são fixas: não as renomeie, os apps instalados leem de lá.
- **Todo `versionName` novo leva `resumos/<versionName>.json`**, que o app mostra antes de instalar: uma linha por mudança que a pessoa nota, com o nome da tela ou do comando, em pt, en e es. Completo e curto (até 12 itens de 20 palavras), sob **Novo**, **Mudou** e **Corrigido**. `teste-novidades.mjs` cobra.
- O app nunca lê, pede ou guarda o login do Claude Code nem o dos outros agentes: a pessoa entra no programa deles, pelo terminal.

## O que vem de `src/`

A cada build, o Gradle roda `exporta.mjs`, que grava `dados.json` (prompts, ferramentas, `PERIGOS`) e `igualdade.json` (respostas do JavaScript para os testes). `Dados.kt` lê o primeiro. Nada é copiado à mão, e **quem já instalou só recebe a mudança com um APK novo**.

| Mudou em `src/` | No app |
| --- | --- |
| `prompts.mjs`: `NUCLEO`, `PERFIS`, `REVISAR`, `EXPLICAR`, `INICIAR`, `COMANDO_LENTO` | muda no próximo build |
| `prompts.mjs`: `PAROU_NO_FILTRO`, `PERGUNTAR` | não é usado |
| `tela/conferencias-tela`, `copias-tela`, `estrutura-tela`, `leituras-tela` e o que eles usam (`regressao`, `mutantes`, `estrutura/`, `ENXUGAR`…) | muda no próximo build: são os comandos de `comandos.mjs` |
| `PLANEJAR`, `IMPLEMENTAR`, `AGENTE`, `LIDER`, `CONFERIR`, `abreObjetivo`, `RESUMIR`, regras de memória e de skills | muda no próximo build |
| `programa`, `terminal`, `pty`, `emulador`, `codigo`, `lsp/`, `depura/`, `imagem` | muda no próximo build, código e tudo: é o da oficina |
| descrição ou parâmetros de uma ferramenta de `NOMES` | muda no próximo build; a execução é em `Ferramentas.kt` |
| `PERIGOS` | muda no próximo build |
| `harness.mjs`, `claudecode.mjs`, `equipe.mjs`, `patch.mjs`, `openrouter.mjs`, `compacta.mjs`, `estima.mjs`, `acp/`: a lógica | **não muda**: porte à mão |

- `troca()` adapta frases ao celular e **derruba o build** se a frase original sumir. Mudou a frase em `src/`? Mude a mesma em `exporta.mjs`.
- Textos escritos direto em Kotlin: as cobranças (`Vigia.kt`), o lembrete do objetivo (`Objetivo`, no mesmo arquivo), a nota de conexão do Claude (`ClaudeDoPlano.kt`), a do Linux (`Linux.kt`), a dos agentes ACP (`apresenta`, em `Convidado.kt`) e o fundo de um subagente (`Registro.paraAgente`).

## Onde fica cada coisa

`nucleo/` não conhece o Android e é testado na JVM. `app/` são as telas em Compose.

| Arquivo do núcleo | Papel | Origem |
| --- | --- | --- |
| `Sessao.kt` | o laço, as permissões, a compactação e o time | `agente.mjs` |
| `Vigia.kt` | cobranças antes de encerrar; `Objetivo` é o `/goal` | `harness.mjs`, `objetivo.mjs` |
| `Equipe.kt` | subagentes: quem roda, espera e pergunta | `equipe.mjs` |
| `Caixa.kt` | as ferramentas da sessão no formato de cada provedor, MCP incluído | `openrouter.mjs` |
| `Rede.kt` | ChatGPT (WebSocket e HTTP) e OpenRouter | `rede.mjs`, `openrouter.mjs` |
| `Anthropic.kt` | Claude pela API, com a chave da pessoa; a tradução é comparada com o JavaScript em `IgualdadeTest` | `anthropic.mjs` |
| `ClaudeDoPlano.kt` | Claude pela assinatura, com o Claude Code só de motor | `claudecode.mjs` |
| `DoOpenCode.kt` | os modelos das contas do OpenCode: ele só como motor, com as nossas ferramentas (um servidor para todas as conversas) | (só no app) |
| `Convidado.kt` | Codex e Gemini por ACP, com as ferramentas deles e as nossas por MCP | `acp/` |
| `Limites.kt` | os limites das contas do OpenCode, perguntados de dentro do Linux; e as imagens pelo OpenRouter | `limites.mjs` (o mesmo arquivo, levado por `exporta.mjs`), `imagem.mjs` |
| `ContasDoOpenCode.kt` | entrar nos planos e provedores do OpenCode | (só no app) |
| `Oficina.kt`, `oficina.mjs` | as ferramentas que rodam o próprio código de `src/` no Node do Linux; `empacota-oficina.mjs` junta os módulos a cada build | `programa`, `terminal`, `codigo`, `lsp/`, `depura/`, `imagem` |
| `Conversas.kt`, `Revisao.kt`, `Jogo.kt` | busca em conversas antigas, achados do `/review with`, passos do `play_game` | `conversas.mjs`, `revisores.mjs`, `joga.mjs` |
| `Ponte.kt` | servidor MCP local por onde o Claude chama as nossas ferramentas; `Falante` é um programa que conversa por linhas | `acp/ponte.mjs` |
| `Mcp.kt` | cliente dos servidores MCP da pessoa | `mcp/mcp.mjs` |
| `LoginMcp.kt` | o login deles pelo navegador | `mcp/mcp-login.mjs` |
| `ConfigMcp.kt` | lê as configurações de qualquer programa e mostra o que vai rodar | `mcp/mcp-config.mjs` |
| `Musica.kt` | onde o app acha música e rádio; quem toca é `Tocador.kt`, no app | - |
| `LojaMcp.kt` | a lista dos mais usados e o catálogo oficial | - |
| `Linux.kt`, `Shell.kt` | o Alpine pelo proot, e rodar comandos nele ou no shell do Android; `noTerminal` é o que abre numa aba do terminal (`Terminal.kt`, em `app/`, com o emulador do Termux) | só daqui |
| `Historico.kt`, `Registro.kt` | a conversa em `.jsonl` e os fatos exatos para compactar | `compacta.mjs` |
| `Ferramentas.kt`, `Projeto.kt` | execução das ferramentas, segredos dos `.env`, fotos do desfazer | `ferramentas/` |
| `Estante.kt` | a lista de conversas: títulos, nomes dados pela pessoa, fixas, sem projeto (`soltas`) e busca | só daqui |
| `Locais.kt` | como um projeto sobe o servidor dele, e que endereços locais respondem; quem liga é `Servidor.kt` e quem mostra é `Ver.kt`, em `app/` | só daqui |
| `Erros.kt` | erros que a pessoa também lê: mensagem em inglês e a chave da tradução | (só no app) |
| `Falhas.kt` | os erros do app guardados para corrigir depois; quem os anota é `App.anota`, `conhecido` e `vigiaQuedas`, em `app/` | (só no app) |
| `Atualizador.kt` | procura, baixa e confere a versão nova; quem instala é `Atualiza.kt`, em `app/`, e quem publica, `novidades.mjs` no CI | (só no app) |
| `Cota.kt` | quanto das assinaturas já foi | (só no app) |
| `Hooks.kt` | hooks da pessoa, do projeto, do Claude Code e do Codex | `src/hooks/` |
| `Regras.kt`, `Lexico.kt` | regras da pessoa e as palavras de um comando | `travas.mjs`, `lexico.mjs` |
| `Aprendidas.kt` | o que o agente aprende, com prova, e a sugestão do próximo pedido | `aprende.mjs`, `aprendidas.mjs`, `sugere.mjs` |
| `GameDev.kt`, `Tarefas.kt` | o modo Game Dev e a lista de tarefas da pessoa; os textos e o guia vêm de `exporta.mjs` | `especial.mjs`, `jogo.mjs`, `tarefas.mjs` |
| `Conferente.kt`, `olha.mjs` | antes de um comando: pacotes novos, modelo de decisão e ensaio; depois de uma leitura: o que não aparece na tela | `registros.mjs`, `decide.mjs`, `ensaio.mjs`, `escondido.mjs` (os mesmos módulos, na oficina) |
| `Escolha.kt` | `/effort auto` e `/model auto`; a instrução vem de `exporta.mjs` | `escolha.mjs` |
| `Melhor.kt` | as tentativas do `/best` e a comparação delas; quem as roda é `Sessao.tentativas` | `melhor.mjs`, `tentativa.mjs` |
| `Agenda.kt` | os pedidos do `/schedule`; quem acorda o app é `Despertador.kt`, em `app/` | `horario.mjs`, `agenda.mjs` |
| `Estima.kt` | tokens do que o servidor ainda não contou; `IgualdadeTest` exige o mesmo número do JavaScript (`../docs/contexto.md`) | `estima.mjs` |
| `Pecas.kt` | o que fica por inteiro ao compactar, os pesos do contexto e o limite de gasto | `pecas.mjs`, `orcamento.mjs` |
| `Celular.kt` | usar a tela e as notificações de outros apps: o que o modelo vê, o que pergunta e o que nunca é feito (`../docs/controle-do-celular.md`). Quem toca é `maos/`; quem abre apps é `Telefone.kt`, em `app/` | só daqui |
| `LeituraDeTela.kt` | juntar uma lista lida em várias telas, e o texto de uma foto com o ponto de cada frase | só daqui |
| `TelaEscondida.kt` | a tela em segundo plano: o `adb` do Linux do app, pareado com o próprio celular, roda a `SegundaTela` do ajudante. Só isso passa por essa conexão | só daqui |
| `Explorador.kt` | operações do explorador de arquivos e o tipo (mimetype) de cada um; as telas são `TelaArquivos.kt` e `Visor.kt`, em `app/` | só daqui |
| `Marcacao.kt` | leitor de Markdown; quem desenha é `Markdown.kt`, em `app/` | só daqui |
| `Realce.kt` | cores do código, com a biblioteca SyntaxMP: linguagem nova entra em `IRMAS` ou numa versão nova dela, nunca com leitor próprio | só daqui |
| `Mola.kt` | a física do motor de animação: molas, projeção e resistência de um gesto; quem a liga à tela é `Movimento.kt`, em `app/` | só daqui |
| `Atividade.kt` | ações seguidas num bloco só, e a busca da lista de comandos | só daqui |
| `Git.kt`, `Antigo.kt` | JGit, e o que ele chama e o Android 8 não tem | só daqui |

Desenho das telas: o tema é o do sistema, e nenhuma tela força claro ou escuro. Só aparece o que serve agora. A conversa em branco (`Inicio.kt`) sugere pelos fatos do projeto; a `Bandeja` (`Escrita.kt`) mostra revisar, ver a página e o que está rodando só quando há; o que decide o envio (modelo, permissão) fica no cartão de escrever. Tela de dentro é uma `Pagina` (`Moldes.kt`): em cima um `Resumo` do estado, no meio cartões de `Linha` com `Placa`, e em `pe` a ação principal; sem nada para mostrar, um `Vazio` que diz como começar; aviso sério é `Alerta`, estado curto é `Selo`, escolha em fileira é `Ficha`, e campo de texto é `Campo`. Listas usam `Secao`, `Cartao`, `LinhaDoCartao` e `Pastilha`; buscar, `Procura`; esperar, `Gira`; uma parte de um todo, `Aro` ou `Medida`: não crie outra peça para o mesmo papel. Ferramenta do projeto entra no painel dele (`Painel.kt`); ajuste do app, num `Grupo` de `TelaConfig.kt`, que já o põe na busca; comando, também em `ASSUNTOS`, em `TelaConversa.kt`.

**Movimento** (`Movimento.kt`, `Janelas.kt`): só pelo nosso motor. Folha é `FolhaViva` e caixa é `Caixinha`, nunca `ModalBottomSheet` nem `AlertDialog`; tela inteira é uma `Rota`, aberta com `pilha.abre`. Leia `Vivo.valor` dentro de `graphicsLayer`, `drawBehind` ou `layout`, nunca solto na composição, que a refaria a cada quadro. Numa tela do `Palco`, `BackHandler` só enquanto há algo dela para fechar: um sempre ligado esconde a prévia do gesto de voltar. Mola passa do alvo quando é jogada com força, mesmo a que não balança: o que não pode ficar negativo (canto, sombra, tamanho) recebe `piso` no `Vivo` ou é limitado onde se usa. O que entra numa lista se anuncia (`chega`) só quando acabou de nascer.

Nas telas, `Motor.kt` é uma conversa como a tela a vê (várias abertas por projeto; terminal e MCP são do projeto, em `App.Lugar`), `App.kt` guarda contas, projetos e Linux, `Trabalho.kt` é o serviço que mantém tudo vivo em segundo plano, `Fundo.kt` diz o que falta liberar para isso em cada celular, `Principal.kt` cuida da navegação e da gaveta, `Conversa.kt` desenha a conversa, `TelaConversa.kt` a junta com os comandos e as perguntas, `Quadro.kt` é o widget da tela inicial e lê o que outro app compartilha, `Modelos.kt` escolhe modelo e permissão e `Frases.kt` põe cada ação em palavras.

## Invariantes

- **Um caminho só para permissões**: toda ferramenta passa por `Sessao.usa` → `analisa` → regras → hooks → `recusa`. O que um agente ACP pede também passa por elas. Um hook nunca afrouxa as regras, e regra vale até em "sem perguntas". Não crie atalho.
- **O histórico só cresce.** Só a compactação o troca (`geracao` muda). As ferramentas também fazem parte do cache: mantenha a ordem delas.
- Toda chamada de ferramenta guardada precisa de resposta, mesmo interrompida, ou o servidor recusa a conversa.
- **Sem palpite por regex**: ao modelo só vão fatos. A exceção é `PERIGOS`.
- **Nada pesado na thread da tela**: disco, processo, cifra, imagem e JSON grande vão para `Dispatchers.IO` ou `Default`. O APK de debug escreve no log o que escapar (StrictMode), e `FolgaTest` mede o núcleo. Para apagar pastas, `apagaTudo()`, nunca `deleteRecursively()`, que segue ligações.
- **Nada de laço com `delay` que continue com a tela fechada**: use `repeatOnLifecycle`, ou `Comando.aguarda`. Uma espera longa usa `esperaAte`, porque `delay` para de contar com o celular dormindo.
- `Tela` pode ser chamada de qualquer thread; em `Motor`, todo estado muda na principal. Encerrar um programa (`fecha`, `dorme`) nunca na principal.
- Mais de uns 32 processos juntos, e o Android mata os comandos do app; memória também é curta. Por isso o time tem 3 agentes ao mesmo tempo e o Claude fecha após 3 minutos parado.

- **O app principal não declara acessibilidade, notificações nem SMS**: o Play Protect recusaria a instalação dele. Ficam no ajudante (`maos/`), que não tem internet nem dependências. Mudou o ajudante? Suba o `versionCode` dele, ou ele não é publicado; se o app passou a pedir algo novo a ele, suba também `PRECISA`, em `Telefone.kt`.

## Receitas

- **Erro mostrado à pessoa**: passe por `diz` ou `conhecido`, que o traduzem e o anotam. Não crie a exceção dentro de um `@Composable` sem `remember`: cada redesenho contaria como um erro novo.
- **Texto que a pessoa lê**: em `app/src/main/res/values/`, `values-en/` e `values-es/textos.xml`, nas três línguas. Depois rode `python3 confere-textos.py`: chaves, argumentos e plurais de todos os `.xml` dessas pastas (o CI roda antes de compilar).
- **Ferramenta que já existe em `src/`**: nome em `NOMES` (`exporta.mjs`), frases em `Frases.kt` e execução num destes: `Ferramentas.faz`, se só mexe em arquivos; a oficina, se o módulo de `src/` funciona sozinho no Node (ponha-a em `DE`, em `oficina.mjs`, e em `Oficina.FERRAMENTAS`); `Sessao.dasNovas`, se precisa do laço. Se ela muda algo ou roda comandos, veja `analisa` e `comandoDe`. Se depende de algo estar ligado, `Sessao.quais`.
- **Ferramenta só do celular**: descrição em inglês no `Object.assign(F, …)` de `exporta.mjs`, e o resto igual.
- **Comando que a CLI já tem**: se a função dele em `../src/tela/` recebe a tela por parâmetro (`t`), não o porte: ponha-o em `COMANDOS` de `comandos.mjs` e em `DA_CLI`, em `TelaConversa.kt`. `../testes/teste-app-comandos.mjs` o roda pelo pacote que vai no APK.
- **Comando `/`**: em `COMANDOS` e no `when` de `TelaConversa.kt`, em inglês; os que levam texto são lidos em `manda`.
- **Provedor novo**: implemente `Provedor`, com os eventos da Responses API, e ligue-o em `Motor.novo`, `Modelo` e `App.catalogo`.
- **Biblioteca nova ou de versão nova**: rode `confere-api.py` no APK. A JVM dos testes tem métodos que o Android 8 não tem. O JGit fica na 6.4.
- **Atualizar o proot**: `traz-proot.py`, e confira `LICENCAS-proot.md`. O emulador de terminal é o `traz-terminal.py`, que precisa do NDK, e a fonte dele, o `traz-fonte.py`: símbolo que aparece como quadradinho entra lá.

## Testar e gerar o APK

Precisa de Node 24, JDK 17 ou mais novo, `npm ci --ignore-scripts` na raiz e, para o APK, o SDK do Android.

```
cd android
./gradlew :nucleo:test                               # o de todo dia
./gradlew :nucleo:test --tests '*ConvidadoTest*'     # um arquivo
./gradlew :app:assembleRelease
python3 confere-api.py app/build/outputs/apk/release/app-release.apk "$ANDROID_HOME"/platforms/android-37*/data/api-versions.xml 26
```

O APK sai em `app/build/outputs/apk/release/app-release.apk`.

- Nomes de teste com acento quebram a compilação se o locale for POSIX: use `LC_ALL=C.UTF-8`, ou escreva o nome sem acento.
- Avisos do compilador são erros no núcleo.
- `NEWCODEX_LINUX=1` instala um Alpine de verdade (rede e proot). `NEWCODEX_CLAUDE=<pasta>` testa o Claude Code publicado contra uma API de mentira: só no Linux x86_64, e com um proot que conheça `statx` em `NEWCODEX_PROOT` (o 5.1 do Debian não conhece).
- Os agentes de mentira são os do computador, em `../testes/acp/`.
- O CI (`.github/workflows/android.yml`) roda a cada mudança em `android/` ou `src/`: testes e lint num job, APK e `confere-api.py` em outro, ao mesmo tempo. Na `main`, o job `distribui` publica depois dos dois. O cache (`.github/actions/prepara-android`) guarda dependências, compilação e testes que passaram com as mesmas entradas: teste que lê um arquivo novo de fora do núcleo exige declará-lo em `tasks.test`, ou o CI o dá por passado sem rodar. O `novidades.mjs` é testado em `../testes/teste-novidades.mjs`.
