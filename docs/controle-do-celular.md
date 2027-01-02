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
| Depuração por Wi-Fi (o que o Shizuku usa) | tudo o que o `adb shell` faz, AppFunctions de outros apps incluídas | não, por ora: pede Wi-Fi e as opções de desenvolvedor, a porta muda a cada reinício, e a Xiaomi só aceita toques com uma [segunda chave](https://shizuku.rikka.app/guide/setup/) |
| API do WhatsApp Business | enviar por um servidor da Meta | não: é de empresa, com outro número |
| Bibliotecas que imitam o WhatsApp Web | enviar sem o app | não: é cliente não oficial, motivo de banimento |
| Root | tudo | não: quase ninguém tem |

## Por que um ajudante à parte

O Play Protect [recusa a instalação](https://developers.google.com/android/play-protect/warning-dev-guidance) de um APK baixado do navegador, de uma conversa ou do gerenciador de arquivos que **declare** acessibilidade, notificações ou SMS, em países escolhidos. Não importa se o app usa a permissão, nem se ele está na Play Store. Posta no NewCodex, ela impediria de instalar o app até quem nunca usaria isto. Por isso:

- o app principal não declara nenhuma das quatro (`READ_SMS`, `RECEIVE_SMS`, notificações, acessibilidade), e assim deve ficar;
- o ajudante é opcional, baixado da mesma release, com a soma conferida, e entregue ao instalador do Android. Se o Play Protect recusar, o app diz; quem decide é a pessoa. Não se ensina a desligar proteção nenhuma;
- ele tem 40 KB, nenhuma dependência e **nenhum acesso à internet**;
- `isAccessibilityTool` fica falso: dizer o contrário seria mentir ao Android. Com a [Proteção Avançada](https://thehackernews.com/2026/10/android-17-advanced-protection-locks.html) do Android 17 ligada, ele não funciona.

## O que segura o agente

O texto da tela e das notificações foi escrito por outros, e [ataques por ele funcionam](https://arxiv.org/pdf/2608.08939) contra agentes de celular. Nenhuma barreira sozinha basta:

- **App por app.** A lista de apps liberados começa vazia e vale em todo modo, o Livre incluído. É a tela da frente que conta: se ela passa a ser de um app não liberado, o agente não a vê.
- **Nunca** nas configurações, na tela de permissões, no instalador, na barra do sistema nem no próprio NewCodex (`Maos.fechado`): ali um agente daria a si mesmo o que quisesse.
- **Senhas:** o ajudante não entrega o texto de um campo de senha nem escreve nele. O Android 15 já esconde as notificações com códigos.
- **Pergunta também no automático** antes de um botão que pareça enviar, pagar, confirmar ou apagar, de um botão sem nome, de um Enter e de responder uma notificação (`Celular.arrisca`). É uma lista de palavras, e pode falhar.
- **O que foi aprovado é o que acontece:** antes de tocar, o ajudante procura o mesmo elemento na tela de agora. Se ele sumiu ou mudou, nada é tocado, e o agente vê a tela nova.
- **Parar:** uma faixa no topo, em qualquer app, interrompe o pedido.
- **Dez mensagens a cada dez minutos**, no máximo. O WhatsApp [bane contas](https://faq.whatsapp.com/361005896189245) por mensagem automática ou em massa. Um texto que a pessoa pediu para uma pessoa não é isso, mas a regra é deles, e o risco é da conta.
- **Só o NewCodex manda no ajudante:** ele confere a assinatura de quem pede (`Porta.confere`), e o app confere a dele.

Bancos podem se recusar a abrir com um serviço de acessibilidade ligado. A tela Controle do celular o desliga num toque.

## O que não foi testado

A leitura da tela, a procura do elemento, os limites e os links foram testados na JVM, sem celular. Falta ver em aparelho: o aviso do Play Protect, a chave cinza de cada fabricante, e quanto cada app expõe da tela dele.
