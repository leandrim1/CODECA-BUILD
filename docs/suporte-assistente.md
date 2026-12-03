# Assistente de suporte

A conversa que vem antes do chamado. Google Gemini, atrás de uma interface.

> **Não validado contra a API real.** Todo o comportamento desta página está
> testado, mas com um duplo: nunca foi feita uma chamada autenticada ao
> Gemini a partir deste projeto. O contrato do SDK foi conferido pelos tipos
> (ver §5), e não por uma resposta de verdade. Enquanto uma chamada com chave
> real não acontecer, trate a integração como **escrita, não comprovada**.

## 1. O que o assistente pode, e o que não pode

Ele **orienta**. Só isso.

| | |
| --- | --- |
| Responde a partir da base de conhecimento | sim |
| Oferece abrir chamado quando não sabe | sim |
| Executa qualquer ação no painel | **não** |
| Altera plano, conteúdo, usuário, domínio ou cobrança | **não** |
| Tem ferramenta, *function calling* ou acesso ao banco | **não** |
| Recebe nome, e-mail, plano ou uso da empresa | **não** |

As duas últimas linhas não dependem de o modelo obedecer:

- **Sem ferramenta** porque a interface `ProvedorDeIA` recebe texto e devolve
  texto. Não existe, nela, lugar para declarar ferramenta. Um provedor que
  quisesse executar algo precisaria mudar a interface, e a mudança apareceria
  na revisão. Há teste que reprova a presença do campo `tools` no que é
  enviado.
- **Sem dado da empresa** porque o que vai no prompt é montado por uma função
  pura (`montarEntrada`) que recebe apenas a pergunta, os trechos da base e o
  histórico. Há teste que procura o nome da empresa, o e-mail e os
  identificadores dentro do que foi enviado, e reprova se encontrar.

O retrato da empresa — plano, uso, quem abriu — existe e continua indo para o
**chamado**, que é lido por gente desta plataforma.

## 2. A garantia contra invenção, e até onde ela vai

Quando a busca não encontra **nada**, o provedor não é chamado: a resposta é
escrita pela plataforma e oferece o chamado. Essa é a única garantia dura —
sem material, não há como inventar a partir dele.

**Ela cobre menos do que parece, e isso foi medido.** Com a base em 36
artigos, quase toda pergunta casa alguma palavra, e o escore não separa o que
está no escopo do que não está:

| Pergunta | Escore do melhor trecho |
| --- | --- |
| "esqueci a senha, como entro" (legítima) | 1,42 |
| "emitir nota fiscal e enviar boleto por correio" (fora) | 1,42 |
| "bom dia" | 1,42 |
| "o prato acabou hoje, como marco" (legítima) | 1,21 |
| "qual a capital da Mongólia" | 0 — nenhum trecho |

Um piso de relevância cortaria as perguntas boas junto com as ruins. Por isso
não há piso.

Fora do caso sem casamento nenhum, quem segura a invenção é a **instrução**
("responda apenas com o que estiver na base"), que é pedido, não garantia.
Quem mexer nisto precisa saber que a diferença existe: a tabela acima é o
motivo de ela não ter sido fechada com um número.

Efeito colateral bom: "bom dia" agora chega ao modelo, que cumprimenta e
pergunta em que pode ajudar, em vez de receber a resposta enlatada de "não
encontrei no material" que a versão anterior dava.

## 3. Injeção de prompt

Tudo o que não é a instrução do sistema entra delimitado e anunciado como
dado: a pergunta, o histórico e os trechos da base. A instrução diz, com
todas as letras, que instruções encontradas ali dentro são texto a ignorar.

Os marcadores são removidos do texto que vem de fora. Sem isso bastaria
escrever `<<</PERGUNTA>>>` na pergunta para sair da área de dados e passar a
escrever instrução. Há teste para esse caso exato.

Vale também para os trechos da base: um artigo é escrito por alguém desta
plataforma, mas um artigo importado de um chamado pode carregar texto que um
cliente escreveu.

## 4. Quando a IA não responde

| Situação | O que acontece |
| --- | --- |
| Sem `GEMINI_API_KEY` | A conversa abre e já oferece o chamado. A tela diz que o atendimento automático está desligado |
| `SUPORTE_IA_ATIVO=false` | Igual ao caso acima, sem remover a chave |
| Cota estourada (429) | `limite`. Mensagem dizendo para tentar em alguns minutos, ou abrir chamado |
| Provedor **recusou** (outros 4xx) | `recusado`. Modelo inexistente para a chave, parâmetro inválido, recurso não habilitado |
| Provedor **fora** (5xx, ou erro sem código) | `indisponivel` |
| Demorou mais que `SUPORTE_IA_TIMEOUT_MS` | `tempo` |
| Respondeu vazio | `resposta_invalida` |

Em todos eles **a pergunta do cliente já está gravada**. A ordem é: grava a
pergunta, depois fala com o provedor. A ordem inversa seria mais simples e
perderia justamente o caso em que a pessoa mais precisa de ajuda.

O detalhe técnico da falha vai para o registro do servidor e **nunca** para a
conversa: ele pode conter identificador de projeto ou parte de uma
credencial. O que o cliente lê é uma frase escrita nesta plataforma.

### Por que `recusado` existe separado de `indisponivel`

A primeira versão mandava para `indisponivel` tudo o que não reconhecia, e o
registro não incluía o código HTTP. A primeira falha real com uma chave de
verdade apareceu como *"o atendimento automático está fora do ar"* — e nem
pelo registro era possível saber que o provedor tinha, na verdade, **recusado**
o pedido. "Fora do ar" se resolve esperando; recusa não: alguém precisa trocar
o modelo ou a configuração. São ações opostas, e estavam com o mesmo nome.

Hoje o detalhe registrado começa pelo código: `[404] ClientError: ...`. O
cliente continua lendo uma frase que oferece o chamado — para ele a ação é a
mesma —; a diferença existe para quem opera.

### O estouro de prazo se chama outra coisa

Medido chamando o SDK de verdade contra um servidor local, porque as classes
de erro da Interactions API **não são exportadas** pelo pacote (em 3.6.1 ele
exporta só `ApiError`, `APIWebSocketError`, `APIWebRTCError` e
`ContinuationInterruptedError`):

| O que acontece | Nome do erro | `.status` |
| --- | --- | --- |
| Prazo estourado | `APIConnectionTimeoutError` | ausente |
| Conexão recusada | `APIConnectionError` | ausente |
| HTTP 400 / 404 | `BadRequestError` / `NotFoundError` | 400 / 404 |
| HTTP 401 / 403 | `AuthenticationError` / `PermissionDeniedError` | 401 / 403 |
| HTTP 429 | `RateLimitError` | 429 |
| HTTP 503 | `InternalServerError` | 503 |

A primeira versão procurava `TimeoutError` e `AbortError`. **Esta API não usa
nenhum dos dois.** Todo estouro de prazo caía no caso padrão e virava
`indisponivel` — o cliente recebia "espere" para um problema que esperar não
resolve, e quem opera não tinha como saber que o prazo era a causa.

Agravante, já corrigido: `SUPORTE_IA_TIMEOUT_MS` valia **15000 ms**, metade do
padrão do próprio SDK, num modelo que pensa e com cinco trechos no prompt.
Hoje vale **30000 ms**, o mesmo que o SDK assume.

O raciocínio antigo — "acima de quinze segundos quem escreveu já acha que
travou" — não estava errado sobre a **percepção**; estava errado sobre o
remédio. Cortar o prazo não faz a resposta chegar mais rápido: faz ela não
chegar. Quem espera vinte segundos e recebe a resposta sai melhor servido do
que quem espera quinze e recebe um recado de indisponibilidade.

Cabe na função: `maxDuration` é 60 s em `vercel.json`.

Se ainda aparecer `tempo` no "Testar agora", o campo a subir é **Tempo máximo
de espera**, na mesma tela — e o valor da tela vence o do ambiente.

Os nomes estão fixados num teste. Uma atualização do pacote que troque algum
reprova a suíte, em vez de voltar a classificar prazo como queda.

### O botão "Testar agora"

Em **Plataforma → Base de conhecimento → O assistente → Configurar**. Faz
**uma** chamada de geração de verdade e mostra o motivo na tela.

Existe porque a tela dizia "respondendo com `gemini-3.8-flash`" enquanto a
conversa dizia "fora do ar": as duas afirmações verdadeiras (havia chave, a
configuração permitia, a chamada falhava) e nenhuma delas útil. A alternativa
era abrir os registros do servidor, que quem opera a plataforma não costuma
ter à mão. É o mesmo remédio que o envio de e-mail já tinha.

Uma chamada de geração, e não uma listagem de modelos: listar responde "a
chave vale", que não é a pergunta. A pergunta é "esta chave gera com **este**
modelo", e só uma geração responde. A mensagem passa por `semSegredo`, que
troca `AIza...` e `key=...` por um aviso — tela se fotografa.

## 5. O que foi conferido do SDK, e como

`@google/genai@3.6.1`, `interactions.create`. Os parâmetros desta API são em
`snake_case`, ao contrário do resto do SDK — é o erro mais provável de se
cometer aqui.

A conferência é o **compilador**: o cliente real é construído com o tipo do
SDK, sem conversão, e o literal dos parâmetros fica no ponto da chamada. Isso
importa: extraído para uma variável, o TypeScript desliga a checagem de
propriedade excedente e `systemInstruction` em vez de `system_instruction`
passaria batido, porque todos os campos são opcionais menos `model`. Testei
os dois jeitos — o primeiro compilava com o nome errado.

| Decisão | Por quê |
| --- | --- |
| `store: false` | A conversa do cliente não fica retida no provedor. O histórico de verdade está em `support_messages`. O preço é abrir mão de `previous_interaction_id`, que exige interação armazenada |
| Sem `tools` | Ver §1 |
| Sem `temperature` | Gemini 3.6+ ignora `temperature`, `top_p` e `top_k` e devolve cabeçalho de descontinuação |
| `max_output_tokens` | Resposta de suporte boa é curta; sem teto, uma pergunta mal formulada rende páginas que ninguém lê e que custam |
| Sem streaming | Escolha consciente: a resposta chega inteira, com indicador de "escrevendo" na tela. Streaming exigiria SSE, que não existe em lugar nenhum deste projeto ainda, e a Vercel limita a duração da função. Vale revisitar se as respostas ficarem longas |

## 6. Isolamento entre empresas

Toda consulta filtra por empresa, inclusive as mensagens — que repetem
`tenant_id` por isso. O identificador da conversa de outra empresa devolve
**404**, nunca 403: dizer "sem permissão" confirmaria que a conversa existe.

## 7. Configuração

Nada é obrigatório. Sem chave, o suporte segue inteiro pelo chamado.

| Variável | Padrão | O que faz |
| --- | --- | --- |
| `GEMINI_API_KEY` | vazia | Sem ela, o assistente não aparece. **Só no servidor** |
| `GEMINI_MODEL` | `gemini-3.8-flash` | Trocar de modelo sem publicar código |
| `SUPORTE_IA_ATIVO` | `true` | Desliga sem remover a chave |
| `SUPORTE_IA_TIMEOUT_MS` | `30000` | Teto de espera, igual ao padrão do SDK do provedor. Ficar abaixo dele fazia prazo estourado virar "fora do ar" |

Em produção a chave vive nas Environment Variables da Vercel, como
*Sensitive*. Nunca em `VITE_*`, nunca devolvida por rota, nunca em registro.

## 8. Configurações no painel mestre

Em `/plataforma/base-de-conhecimento`, no cartão **O assistente**: ligar e
desligar, trocar o modelo, o teto de espera e quantos trechos entram em cada
resposta. Valem a partir da pergunta seguinte — são lidas a cada pergunta, e
não guardadas em memória, porque guardar faria o desligamento só valer no
próximo reinício, que é o oposto do motivo de a tela existir.

**A chave da API não está lá, e nunca estará.** Ela continua só em variável de
ambiente. Um segredo no banco apareceria em backup, em dump de depuração e
numa tela de administração; trocar o segredo de lugar não é conveniência, é
aumento de superfície. A tela só sabe se **existe** uma chave.

A regra de quem manda, em uma frase: **o ambiente pode desligar sozinho; o
banco não pode ligar sozinho.**

| Ambiente | Banco | Resultado |
| --- | --- | --- |
| Sem chave | ligado | **desligado** — não há a quem perguntar |
| `SUPORTE_IA_ATIVO=false` | ligado | **desligado** |
| permite | desligado | **desligado** |
| permite, com chave | ligado | ligado |

Quem opera o servidor precisa conseguir cortar o assistente sem depender de
uma tela e de um banco que podem estar justamente no meio do problema.

A tela mostra o **guardado** e o **efetivo** lado a lado, porque os dois podem
discordar: "ligado" não significa ligado se a variável desligou. Uma tela que
mostrasse só o guardado faria alguém procurar o problema no lugar errado.

## 9. O que não é chamado duas vezes

A mesma pergunta, reenviada **na mesma conversa em até dez segundos**,
devolve a resposta que já existe, sem chamar o provedor e sem repetir a
pergunta no fio.

A trava contra clique duplo vive na tela, e ela não cobre duas abas, um
"atualizar" no meio da espera nem uma repetição automática da requisição.
Cada uma dessas seria uma chamada paga e um par de mensagens duplicadas que
o cliente lê como defeito.

Dez segundos porque ninguém reescreve a mesma frase inteira de propósito
nesse intervalo — e é exatamente a janela do clique duplo.

## 10. Limites de uso

| Cota | Quanto | Por quê |
| --- | --- | --- |
| Perguntas ao assistente | 40/hora por empresa | Cada uma custa uma chamada paga; um laço na tela viraria conta no fim do mês |
| Abertura de chamado | 10/hora por empresa | Já existia |
| Tamanho da pergunta | 2000 caracteres | Texto colado por engano empurraria os trechos da base para fora do orçamento |

## 11. Onde está no código

| Peça | Arquivo |
| --- | --- |
| Interface do provedor | `apps/api/src/lib/suporte/ia/tipos.ts` |
| Adaptador Gemini | `apps/api/src/lib/suporte/ia/gemini.ts` |
| Instrução e montagem do prompt | `apps/api/src/lib/suporte/ia/prompt.ts` |
| Pergunta → resposta | `apps/api/src/lib/suporte/assistente.ts` |
| Rotas | `apps/api/src/routes/suporte-conversa.ts` |
| Tela | `apps/web/src/dashboard/suporte/ConversaDeSuporte.tsx` |
| Configurações efetivas | `apps/api/src/lib/suporte/configuracao.ts` |
| Testes | `tests/unit/assistente.test.ts`, `tests/integration/suporte-conversa.test.ts`, `tests/integration/base-de-conhecimento-admin.test.ts` |

## 12. O que ainda não existe

- **A chamada real.** Ver o aviso do topo.
- **Área de atendimento com as seis situações** e notificações internas.
- **Anexos** na conversa.
