# Usar os outros apps do celular

Como o app Android manda uma mensagem no WhatsApp, lê uma notificação ou toca num botão de outro app; os caminhos que existem, e por que estes. Pesquisado em janeiro de 2027.

## Como o Gemini faz

O Gemini é o assistente do sistema, e usa três caminhos:

- **WhatsApp:** envia mensagem e liga por uma integração própria. Ele [não lê o histórico](https://support.google.com/gemini/answer/15574928); para ler e responder, usa as notificações.
- **AppFunctions**, o "MCP do Android" (Android 16): um app publica funções, e um agente as chama. Chamar as de outro app exige `EXECUTE_APP_FUNCTIONS`, que o Android [só dá a assistentes autorizados do sistema](https://developer.android.com/ai/appfunctions#faqs). Nenhum app comum recebe.
- **Automação de tela**, numa janela virtual, para os apps sem integração. Também é privilégio do sistema.

## Os caminhos ao alcance de um app comum

| Caminho | O que dá | Aqui |
| --- | --- | --- |
| Intents e links (`wa.me`, `smsto:`, `mailto:`, agenda, alarme) | abrir outro app já preenchido; o último toque é da pessoa | **sim**, no app (`Telefone.kt`) |
| Acessibilidade | ler a tela, tocar, escrever, rolar | **sim**, no ajudante (`maos/`) |
| Notificações (`NotificationListenerService`) | ler e responder pelo botão da própria notificação | **sim**, no ajudante |
| Depuração por Wi-Fi (o que o Shizuku usa) | tudo o que o `adb shell` faz | **só** para abrir uma tela em segundo plano, com o `adb` do Linux do app (`TelaEscondida.kt`); nenhum outro comando sai por ali |
| API do WhatsApp Business | enviar por um servidor da Meta | não: é de empresa, com outro número |
| Bibliotecas que imitam o WhatsApp Web | enviar sem o app | não: é cliente não oficial, motivo de banimento |
| Root | tudo | não: quase ninguém tem |

## Onde o agente usa o app

Um app parado em segundo plano **não tem árvore**: o Android só monta janelas para o que está em alguma tela. Para ler e tocar sem ocupar a tela da pessoa, o app precisa estar noutra tela. `use_app open` tem três lugares (`where`):

| | Como | Exige |
| --- | --- | --- |
| `here` | a tela inteira, com a faixa Parar por cima | o ajudante |
| `side` | a tela dividida: a conversa de um lado, o app do outro. `FLAG_ACTIVITY_LAUNCH_ADJACENT`; onde o celular não divide, abre inteiro | o ajudante |
| `background` | uma tela escondida, com uma miniatura na conversa | Android 11, o Linux do app, Depuração por Wi-Fi ligada e pareada |

A tela escondida é a técnica do [`--new-display`](https://github.com/Genymobile/scrcpy/blob/master/doc/virtual-display.md) do scrcpy. Um app comum [não pode abrir outro numa tela virtual dele](https://source.android.com/docs/core/display/multi_display/activity-launch); o usuário do `adb shell` pode. Por isso o `adb` do Linux do app se conecta ao próprio celular e roda, com `app_process`, a classe `SegundaTela` do ajudante. Ler e tocar continua com a acessibilidade, que enxerga telas públicas (`getWindowsOnAllDisplays`). Outros mediram esse conjunto [no Android 12](https://github.com/yuga-hashimoto/and-code/issues/584) e [no 16](https://github.com/DIYgod/pinky/blob/main/docs/notes/android-wadb.md); aqui ele não foi testado em aparelho.

- **O voltar do Android vai para a tela em foco**, que pode ser a da pessoa. Na escondida, quem volta é `input -d`. O HyperOS da Xiaomi pode ignorá-lo sem a chave "Depuração USB (Configurações de segurança)"; então o agente vê que nada mudou e procura o botão de voltar do app.
- **Um app, uma tela.** Se a pessoa abrir o mesmo app, ele vai para a tela dela; o agente percebe e para.
- **O celular precisa ficar ligado e desbloqueado**: não pedimos uma tela que funcione por trás do bloqueio.
- **O poder da conexão é grande**, e o uso é um só. A chave do pareamento mora fora do que os comandos do agente enxergam, a conexão abre no primeiro uso e fecha no fim do pedido, e quem liga a Depuração por Wi-Fi é sempre a pessoa. O app não se dá `WRITE_SECURE_SETTINGS` para religá-la.
- **O código do pareamento se digita na notificação**, como no Shizuku: a janela do Android fecha se a pessoa sair dela. O app procura a janela na rede por até cinco minutos e avisa ao achá-la. Na Xiaomi, responder ali pode exigir o estilo de notificação "Android".
- **A porta** da Depuração por Wi-Fi muda a cada vez que ela liga, e o anúncio dela na rede falha em alguns fabricantes. O app tenta a última, depois o anúncio, e por fim procura dentro do próprio celular a que responde como o `adb` (`PortaDoAdb`).
- **Testar**, na tela Controle do celular, faz o caminho inteiro com um app liberado e diz onde parou.
- Ficou de fora a tela "simulada" das opções do desenvolvedor: a acessibilidade [só a lê do Android 16 em diante](https://github.com/DIYgod/pinky/blob/main/docs/notes/android-overlay-display.md), e exigiria mexer nas configurações do sistema.

## Como ele lê e toca

- **Todas as janelas do app**, a de cima primeiro: um menu ou uma caixa de diálogo é outra janela. Cada pedido diz o app e a tela, e nada é lido nem tocado fora deles.
- **Lista numerada** (`screen`), com papel, texto, estado, erro de campo, valor de controle deslizante e ações extras; **árvore crua** (`tree`), com classe, id, posição e sinais; **foto** (`screenshot`), com os números desenhados se ele pedir.
- **Pelo nome** (`target`) ou pelo número. Com dois iguais, diz quais são e não toca em nenhum.
- **Toque em cadeia:** a ação do elemento, a do que o contém, e por fim o dedo no meio dele. Para jogos, mapas e desenhos, `tap_point` e `swipe`, de 0 a 1000 na janela do app, e só se ele for mesmo o que está por cima naquele ponto.
- **Espera por eventos:** depois de agir, aguarda o app parar de mudar. Se nada mudou, diz isso ao modelo, em vez de deixá-lo repetir às cegas.
- **Sequências** (`steps`): até 20 passos numa chamada, sempre pelo nome, e param no primeiro que falha. Se algum pode enviar ou apagar, a pessoa vê a sequência inteira antes. Um passo cujo elemento se revela um "Enviar" que ela não viu não é tocado.
- **Procura** (`find`): rola até o texto aparecer, ou até o fim da lista.

## Por que um ajudante à parte

O Play Protect [recusa a instalação](https://developers.google.com/android/play-protect/warning-dev-guidance) de um APK baixado do navegador, de uma conversa ou do gerenciador de arquivos que **declare** acessibilidade, notificações ou SMS, em países escolhidos. Não importa se o app usa a permissão, nem se ele está na Play Store. Posta no NewCodex, ela impediria de instalar o app até quem nunca usaria isto. Por isso:

- o app principal não declara nenhuma das quatro (`READ_SMS`, `RECEIVE_SMS`, notificações, acessibilidade), e assim deve ficar;
- o ajudante é opcional, baixado da mesma release, com a soma conferida, e entregue ao instalador do Android. Se o Play Protect recusar, o app diz; quem decide é a pessoa. Não se ensina a desligar proteção nenhuma;
- ele tem menos de 60 KB, nenhuma dependência e **nenhum acesso à internet**;
- `isAccessibilityTool` fica falso: dizer o contrário seria mentir ao Android. Com a [Proteção Avançada](https://thehackernews.com/2026/10/android-17-advanced-protection-locks.html) do Android 17 ligada, ele não funciona.

## O que segura o agente

O texto da tela e das notificações foi escrito por outros, e [ataques por ele funcionam](https://arxiv.org/pdf/2608.08939) contra agentes de celular. Nenhuma barreira sozinha basta:

- **App por app.** A lista de apps liberados começa vazia e vale em todo modo, o Livre incluído. Se um app liberado abre outro que não é, o agente não vê a tela nova.
- **Nunca** nas configurações, na tela de permissões, no instalador, na barra do sistema nem no próprio NewCodex (`Maos.fechado`): ali um agente daria a si mesmo o que quisesse.
- **Senhas:** o ajudante não entrega o texto de um campo de senha nem escreve nele. O Android 15 já esconde as notificações com códigos.
- **Pergunta também no automático** antes de um botão que pareça enviar, pagar, confirmar ou apagar, de um botão sem nome, de um Enter e de responder uma notificação (`Celular.arrisca`). É uma lista de palavras, e pode falhar.
- **O que foi aprovado é o que acontece:** antes de tocar, o ajudante procura o mesmo elemento na tela de agora. Se ele sumiu ou mudou, nada é tocado, e o agente vê a tela nova.
- **Parar:** uma faixa no topo, em qualquer app, interrompe o pedido. Na tela escondida, a miniatura na conversa mostra o que ele faz, com Parar e "Trazer para a minha tela".
- **Aprovar sem sair do app:** a pergunta aparece por cima do app em uso. O agente não a enxerga, não toca nela (`PorCima.tapa`) e não faz nada enquanto ela espera; o "Permitir" só vale depois de meio segundo, para não pegar um toque que já vinha.
- **Dez mensagens a cada dez minutos**, no máximo. O WhatsApp [bane contas](https://faq.whatsapp.com/361005896189245) por mensagem automática ou em massa. Um texto que a pessoa pediu para uma pessoa não é isso, mas a regra é deles, e o risco é da conta.
- **Só o NewCodex manda no ajudante:** ele confere a assinatura de quem pede (`Porta.confere`), e o app confere a dele.

Bancos podem se recusar a abrir com um serviço de acessibilidade ligado. A tela Controle do celular o desliga num toque.

## O que não foi testado

A leitura, a procura do elemento, os limites, as perguntas, os links e a conversa com o `adb` foram testados na JVM, sem celular. Falta ver em aparelho: o aviso do Play Protect, a chave cinza de cada fabricante, quanto cada app expõe da tela dele, a tela dividida e **toda a tela escondida** (o `adb` dentro do proot, o pareamento, a classe no `app_process` e a foto dela).
