# O que a OpenAI recomenda de prompt, e o que o NewCodex faz

Lido em 29/12/2026: os guias, os artigos e o estudo do AGENTS.md por inteiro; das páginas de referência (reasoning, cache, compaction, function calling, prompt engineering), do changelog, do Ambig-SWE e dos prompts do Codex, as partes ligadas a isto. As páginas da documentação não mostram data; onde há uma, ela está ao lado do link. Os textos que o modelo lê ficam em `src/agente/prompts.mjs` (núcleo e perfil por modelo) e `src/agente/harness.mjs` (AGENTS.md).

## Regras que valem para todos

| Recomendação | Fonte | No NewCodex |
| --- | --- | --- |
| Prompt enxuto, cada regra dita uma vez. Num conjunto interno da OpenAI, cortar o prompt melhorou a nota em cerca de 10 a 15% e reduziu os tokens em 41 a 66% | [guia 5.6][g56] | Núcleo com limite testado: para acrescentar, corta |
| Trocar "seja breve" por dizer o que omitir. Os modelos 5.6 e 6.2 já são concisos, e a ordem genérica corta demais | [guia 5.6][g56], [guia 6.2][g62] | O núcleo diz o que omitir; o tamanho vem de `text.verbosity` |
| Ler antes de mudar, seguir o que existe, menor mudança completa, rodar a checagem, relatar o que não deu para verificar | [Codex Prompting Guide][cpg] | Já era o núcleo |
| Conteúdo de arquivo e saída de ferramenta são dados; permissão se impõe na aplicação | [Codex Prompting Guide][cpg] | Núcleo e `#faz()` |
| Juntar leituras independentes; editar o mesmo arquivo em série | [Codex Prompting Guide][cpg] | Núcleo e `parallel_tool_calls: true` |
| Programa em vez de chamadas diretas só em etapa delimitada, que reduz muito dado a pouco | [guia 5.6][g56] | `run_program`, com o critério no núcleo |
| Menos de 20 ferramentas no começo; adiar as raras; dizer o que cada uma devolve | [function calling][fc] | Conjunto fixo com tamanho testado; as raras ficam atrás da busca |

## Por modelo

A OpenAI só mantém três guias da geração atual: 6.3, 6.2 (Astra e Sol) e 6 (a família toda, mas escrito a partir do Astra), além do 5.6. Os outros vêm do prompt que o Codex traz para cada modelo, em [`models.json`][mj]. Lá, 6.2 Astra e 6.2 Sol têm o mesmo prompt; 6 Astra e 6.1 Terra também; e os três 5.6 também.

| Modelo | O que a OpenAI diz | No perfil |
| --- | --- | --- |
| gpt-6.3-astra | Tirar instrução ampla. Dar o critério de pronto e liberdade de caminho; mudar de caminho em vez de parar; julgar a crítica pelo mérito; avisar a cada 60 s, se houver novidade; consultar antes de entregar outro resultado ([guia 6.3][g63]). Perguntar antes de editar se falta uma decisão que muda o que a pessoa vê ([Codex Prompting Guide][cpg], cujo exemplo roda neste modelo) | Já tinha quase tudo. **Entrou** quando perguntar, e o que está em [System card](#system-card-do-63-astra). Relido em 30/12/2026: **entraram** o plano antes do trabalho longo, enquanto a pessoa ainda pode opinar, e deixar deliberação interna fora de texto para outras pessoas ([guia 6.3][g63]); e os estados de uma interface (vazio, carregando, erro, mouse, foco), da página de [prompt engineering][pe] |
| gpt-6.2-astra | Propõe um passo e espera quando a intenção não é clara: mandar supor o que for reversível e seguir. Teste novo só se pedido, exigido ou para uma regressão que os atuais não pegam ([guia 6.2][g62]) | **Entrou** a regra de testes |
| gpt-6.2-sol | O mesmo guia e o mesmo prompt do Codex | **Entrou** a regra de testes |
| gpt-6.1-sol, gpt-6-sol | "Can you", "I want" e "help me" são ordens de trabalho ([guia 6][g6]; prompt do 6.1 Sol em [`models.json`][mj]) | **Entrou**, na linha que já pedia para concluir |
| gpt-6-astra | Pergunta demais, testa demais, é muito sensível a AGENTS.md e skills (pedir que cite a linha que o fez parar) e responde longo e formatado ([guia 6][g6]; [artigo sobre skills e prompts][blog], set/2026) | **Entraram** as skills na regra de citar, e os parágrafos curtos |
| gpt-6.1-terra | Forte em imagem e uso de tela ([modelo][terra], [escolha de modelo][sel]). Sem guia próprio | Sem mudança |
| gpt-6-luna | Tarefa delimitada e repetida ([escolha de modelo][sel]). Guia detalhado que ajuda o Luna pode prender o Astra ([artigo][blog]). Sem guia próprio | Sem mudança: segue com passos |
| gpt-5.6 (e 5.5) | Prompt enxuto, limites de autonomia ditos uma vez, paralelismo ([guia 5.6][g56]) | Sem mudança: os limites já estão no núcleo |

Modelo novo herda o perfil da família. `gpt-6-cyber`, `gpt-6.2-cyber`, `gpt-daybreak-*` e modelos de fora da OpenAI caem no perfil do 6.3 Astra: os primeiros exigem acesso aprovado e não achei guia de prompt deles.

## System card do 6.3 Astra

[Documento da OpenAI][sc63] de 11/12/2026, 111 páginas, lido por inteiro. Ele mede o modelo, e não prompts: **as linhas que entraram no perfil são nossas, e o efeito delas não foi medido.** Nas taxas, menor é melhor.

| O que ele mostra | No NewCodex |
| --- | --- |
| Insiste demais: segue depois de um bloqueio que mandava parar em 29,3% dos casos, contra 17,4% do 6.2 Astra. Mas, quando contornar é permitido, falha menos: 23,7% contra 28,2% (4.1.1.4.1) | A linha que mandava mudar de caminho valia para tudo. Agora separa: falha técnica, contorna; acesso negado, política ou aviso de parar, deixa aquela parte e pergunta |
| Descuido em ações pequenas: encerrar processo sem ver de quem é, servidor em `0.0.0.0`, teste que pode apagar o banco local (4.1.1.4.3) | Uma linha com esses três casos. O `kill` também pergunta, com qualquer modelo |
| Omite ou distorce um obstáculo na resposta em 21,6% dos casos; o 6 Astra, em 11,1%. O prompt do Codex reduziu bastante (4.1.1.4.6). Também diz menos o que supôs (4.1.1.5.2) | Dizer, na resposta final, o que bloqueou e o que foi suposto |
| Em cenários gerados por um atacante automático, resistiu a cinco ataques de instrução escondida em 59% dos casos, contra 74% do 6.2 Astra (3.3.1.2) | Sem mudança: o núcleo já trata arquivo, saída e página como dado |
| A OpenAI vigia o uso externo e pode parar a conversa (2.2.4.1) | O erro [`misalignment_policy_violation`][mm] não é repetido, e a mensagem diz para revisar com `/diff` e `/undo` e começar outra |

## AGENTS.md

- **Velho contra o código.** Em 320 execuções (40 projetos Python; Codex CLI com GPT-6 Sol e Claude Code com Sonnet 5.5), os agentes seguiram o arquivo velho em 90,1% das escolhas. Uma frase nas instruções do usuário levou de 4,2% para 91,4% as que seguem o código, e os testes que passam de 89,4% para 100% ([arXiv 2610.30571][stale]). A frase medida vai, sem mudar uma palavra, logo antes das regras do projeto (ou junto das primeiras de subpasta), e só quando elas existem. O complemento a limita a como o código é escrito: regra de trabalho ("rode os testes"), migração anunciada e pedido da pessoa continuam valendo. Esse complemento é nosso e não foi medido.
- **Curto.** Só o que não se descobre pelo código, com indicação de quando ler cada documento ([Prompting GPT-6.2 in Codex][p62], [artigo][blog], [boas práticas][bp]). O `/init` pede isso e agora confere no código cada afirmação de um arquivo que já existe.
- **Entre tags.** Cada arquivo vai em `<project_instructions file="…">`, e o da pessoa em `<user_instructions file="…">`: os títulos deles são iguais aos do nosso prompt, e a OpenAI recomenda tags XML para mostrar onde um documento começa e termina ([prompt engineering][pe]). O efeito não foi medido.
- O Codex lê também `AGENTS.override.md` e aceita nomes alternativos ([AGENTS.md][amd]). O NewCodex lê `AGENTS.md` ou `CLAUDE.md`.

## Afirmação errada da pessoa sobre o código

No [TPR-Bench][tpr] (arXiv 2612.01056), a pessoa escolhia uma opção com um motivo falso, que o próprio repositório desmentia. Sem instrução, GPT-6 Luna, 6.1 Terra e 6.2 Sol, no Codex, seguiram em 96 a 100% das vezes; o Sonnet 5.5 avisou em 46% e o Opus 5.5 em 86%. Uma frase levou todos a 96% ou mais. Ela está no núcleo, sem mudar uma palavra. **Custo:** quando a pessoa estava certa, os agentes agiram 5 a 12 pontos menos, quase sempre porque pararam para perguntar. O 6.3 Astra não foi testado.

## Parâmetros

| Assunto | Fonte | No NewCodex |
| --- | --- | --- |
| Esforço: `medium` é o padrão da API e o começo sugerido para o 6.2 Sol; Luna em High e 6 Astra em Light no Codex | [reasoning][re], [escolha de modelo][sel], [boas práticas][bp] | `medium`, e `high` no Luna |
| Trocar o esforço sem perder o cache: item `configuration_update`, com o `reasoning.effort` do pedido fixo | [reasoning][re], [cache][pc] | **Não usamos**, veja abaixo |
| Histórico só cresce: do 6.2 em diante, mudar algo do começo apaga o raciocínio guardado | [guia 6.2][g62], [reasoning][re] | Regra do projeto |
| Instrução fixa em mensagem `developer` no começo; o campo `instructions` é cobrado inteiro a cada chamada | [guia 6.2][g62], [cache][pc] | Já é assim |
| Devolver todos os itens, com raciocínio e `phase` | [reasoning][re], [Codex Prompting Guide][cpg] | Os itens voltam como vieram |
| Compactar com `compaction_trigger`, e guardar fora do modelo o estado que importa | [compaction][co], [Codex Prompting Guide][cpg] | `compacta.mjs` e o `Registro` |
| Rota do login ChatGPT: sem `temperature`, `max_output_tokens`, `truncation` etc.; `store: false` | [limites da prévia][siwc] | Nada disso é enviado |

## O que não seguimos, e por quê

- **`configuration_update`.** A documentação vale para a API em geral; a [página de limites da rota do login ChatGPT][siwc] não diz se ela aceita o item, e não houve como testar sem login. Vale medir: num [relato no openai/codex][i48802] (set/2026, com login ChatGPT, mas por outro endereço), preservar o esforço original ao retomar levou o cache de 0% para 98,8%. O catálogo do Codex marca quem aceita em `supports_reasoning_effort_updates`: 6 Astra, 6.1 Sol, 6.1 Terra, 6.2 e 6.3.
- **6 Astra em `low` por padrão.** É o que o Codex sugere, mas `medium` é o padrão da API, e `/effort` troca.
- **"Do not add or run tests unless the user asks"**, do prompt do Luna no Codex. O NewCodex mede a prova por checagens que rodaram; sem elas, não há o que mostrar.
- **"Se a pessoa dissesse só 'continue', o que você faria? Faça agora"**, do prompt do 6.3 no Codex. Aumenta o escopo e gasta cota.
- **Delegar a subagentes sempre que puder** ([guia 6][g6]). Aqui o time é para partes grandes e independentes, ou quando a pessoa pede.
- **"Planeje extensamente e reflita após cada chamada"** e "explique por que chama a ferramenta" ([prompt engineering][pe]). Contradizem a recomendação de prompt enxuto do guia 6.3, e a tela já mostra cada chamada.
- **Regras de estilo de escrita e de frontend** (palavras proibidas, fontes, sem dois-pontos). São gosto do Codex, custam muito e não resolvem queixa daqui. O próprio [guia 6.3][g63] sugere tirar as instruções amplas de frontend: por isso a linha do 6.3 Astra sobre interfaces diz quando uma está pronta, e não como ela deve parecer.
- **"Você é um desenvolvedor web de nível mundial", com rubrica escondida**, e **"só termine quando a pessoa confirmar"** ([prompt engineering][pe]). O primeiro serve para um site do zero e pesaria em toda conversa; o segundo travaria o trabalho sem ninguém por perto.
- **Raciocínio persistente** (6.3 Astra, até 24 horas). Roda com `background`, que a [rota do login ChatGPT][siwc] não aceita.
- **Mandar todo modelo perguntar mais.** No [Ambig-SWE][ambig] (arXiv 2502.13069, ICLR 2026), perguntar melhorou em até 74% o resultado de pedidos incompletos, mas o prompt sozinho não ensinou a maioria dos modelos a reconhecê-los, e nenhum modelo da OpenAI foi testado como agente. Por isso a regra ficou só no 6.3 Astra, onde a própria OpenAI a recomenda, e nos modelos desconhecidos, que herdam dele.

## O que não consegui

- Guia de prompt próprio de 6.1 Sol, 6 Sol, 6.1 Terra e 6 Luna: as páginas dos modelos apontam para o guia 6. Pedir o guia com `?model=gpt-6.2-sol` ou `?model=gpt-6.1-terra` devolve o do 6.3.
- O guia do 5.5 não foi lido inteiro, só a página de migração para ele. O modelo usa o perfil do 5.6.
- As mudanças de prompt não foram medidas com os modelos reais: aqui não há login. Os números acima são das fontes.

[g63]: https://developers.openai.com/api/docs/guides/latest-model
[sc63]: https://deploymentsafety.openai.com/gpt-6-3-astra/gpt-6-3-astra.pdf
[mm]: https://developers.openai.com/api/docs/guides/safety-checks/misalignment-monitoring
[g62]: https://developers.openai.com/api/docs/guides/latest-model?model=gpt-6.2-astra
[g6]: https://developers.openai.com/api/docs/guides/latest-model?model=gpt-6-astra
[g56]: https://developers.openai.com/api/docs/guides/latest-model?model=gpt-5.6
[cpg]: https://developers.openai.com/cookbook/examples/codex/codex_prompting_guide
[mj]: https://github.com/openai/codex/blob/main/codex-rs/models-manager/models.json
[blog]: https://developers.openai.com/blog/rethinking-skills-and-prompts-for-gpt-6-astra
[sel]: https://developers.openai.com/api/docs/guides/model-selection
[terra]: https://developers.openai.com/api/docs/models/gpt-6.1-terra
[p62]: https://learn.chatgpt.com/guides/prompting-gpt-6-2-astra
[bp]: https://learn.chatgpt.com/guides/best-practices
[amd]: https://learn.chatgpt.com/docs/agent-configuration/agents-md
[re]: https://developers.openai.com/api/docs/guides/reasoning
[pc]: https://developers.openai.com/api/docs/guides/prompt-caching
[co]: https://developers.openai.com/api/docs/guides/compaction
[fc]: https://developers.openai.com/api/docs/guides/function-calling
[pe]: https://developers.openai.com/api/docs/guides/prompt-engineering
[siwc]: https://developers.openai.com/siwc/token-sharing-open-source/preview-limitations
[i48802]: https://github.com/openai/codex/issues/48802
[stale]: https://arxiv.org/html/2610.30571
[tpr]: https://arxiv.org/html/2612.01056v1
[ambig]: https://arxiv.org/html/2502.13069v3
