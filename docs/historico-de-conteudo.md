# Histórico de conteúdo

Toda alteração de conteúdo guarda **como o registro estava antes**. O cliente vê
quem mudou, quando, o que mudou e de onde veio a alteração — e pode voltar.

Isto não é backup do banco e não substitui a auditoria. As três coisas respondem
perguntas diferentes:

| Pergunta | Onde se responde |
| --- | --- |
| "Editei e quero de volta como estava" | **este histórico** |
| "Quem fez o quê na plataforma, e quando" | `audit_logs` ([seguranca.md](seguranca.md)) |
| "O banco se perdeu" | histórico do Neon + `pg_dump` ([neon.md](neon.md)) |

## O que tem histórico

Doze entidades, declaradas em `ENTIDADES_VERSIONADAS`
(`packages/shared/src/versoes.ts`): imóvel, obra, serviço, depoimento, pessoa da
equipe, pergunta frequente, produto, categoria, galeria, banner, registro de
módulo próprio (`custom_record`) e documento do site (`content_document`).

`custom_record` cobre **todos** os módulos próprios de uma vez: o tipo do
conteúdo está no próprio registro (`module_key`), não no tipo da entidade. Um
módulo que o cliente criar hoje já nasce com histórico.

## O que o histórico guarda, e o que não guarda

- **O estado anterior**, não o novo. Quem quer o estado atual lê o registro; o
  histórico existe para o que já não está lá.
- **Criar não gera versão.** Não havia estado anterior. A lista explica isso em
  vez de aparecer vazia sem motivo.
- **Excluir guarda a linha inteira**, porque ali a versão é a única cópia.
- **Reordenar não gera versão.** Arrastar vinte itens criaria vinte versões e
  expulsaria as edições de texto da janela — justamente o que o cliente quer
  desfazer.
- **`id`, `tenantId`, `siteId`, `createdAt` e `updatedAt` ficam fora do
  instantâneo** (`FORA_DO_INSTANTANEO`). Restaurar não deve reescrever
  identidade, e `updatedAt` apareceria como "campo alterado" em toda edição.
- **Vinte versões por registro** (`VERSOES_POR_REGISTRO`), descartando as mais
  velhas. É um teto, não um prazo: quem diz "volta como estava" quer as últimas
  alterações, e um prazo apagaria o histórico do registro que ninguém toca há
  meses — exatamente aquele em que a edição de hoje foi acidente. **A tela diz o
  número ao cliente.**

## De onde a alteração veio

`ORIGENS_DE_ALTERACAO`: `painel`, `sincronizacao`, `importacao`, `assistente`,
`plataforma`, `restauracao`.

Existe porque "quem" não responde sozinho. Uma gravação da sincronização tem um
usuário que a aprovou, mas o valor veio do site de origem; guardar só o usuário
atribuiria a ele uma escolha que não foi dele.

`assistente` já existe antes de a IA escrever qualquer coisa: a etapa 4 prevê
alterações feitas pela IA com aprovação, e o histórico tem de poder dizer "isto
foi a IA" desde a primeira. Acrescentar o valor depois deixaria as primeiras
alterações dela indistinguíveis das do cliente.

## Restaurar

`POST /api/tenants/:tenantId/historico/versao/:versaoId/restaurar`, com
`{ "confirmado": true }` no corpo. Sem isso a rota responde **422** — quem
recusa é o schema, não um `if` que alguém pode remover sem perceber.

Três propriedades valem a pena saber:

1. **É desfazível.** O estado atual é guardado como versão (origem
   `restauracao`) antes de ser sobrescrito. A tela que existe para consertar
   erro não pode criar um erro sem volta.
2. **Campo que não existe mais é ignorado, e isso é dito.** A resposta traz
   `camposRestaurados` e `camposIgnorados`, e a tela mostra a ressalva. Anunciar
   sucesso total depois de uma restauração parcial seria a tela mentindo.
3. **Registro excluído não volta por aqui.** Recriar consumiria vaga de conteúdo
   e, ignorando o teto do plano, seria defeito de cobrança. É capacidade
   própria, não efeito colateral desta rota — e a resposta diz isso.

Ler o histórico é `content:read`; restaurar é `content:write`. Quem pode ver o
conteúdo pode ver como ele estava; voltar o texto de ontem muda o que o site
serve, e isso é escrita.

## Onde o cliente usa

Um componente, `BotaoDeHistorico`
(`apps/web/src/components/HistoricoDoConteudo.tsx`), acoplado nas telas de
conteúdo — nas ações da linha, ao lado de editar e excluir; nas telas de
documento (`/painel/institucional`, `/painel/contato` e os módulos próprios do
tipo documento), no cabeçalho, porque ali a página inteira é um registro só.

Não há uma tela de histórico por módulo. Seriam doze cópias da mesma lista, que
divergem na primeira correção feita só em uma.

## Por que não um gatilho no banco

Um gatilho em `UPDATE`/`DELETE` seria completo por construção: nenhum caminho de
escrita o contornaria, nem os que ainda não existem. Foi a primeira ideia, e foi
descartada por uma razão medida nesta base.

O gatilho não sabe **quem** editou nem de que origem. Levar isso para dentro do
banco exigiria um parâmetro de sessão — e o experimento registrado em
`SECURITY_REPORT.md` mostrou que esse parâmetro **vaza entre requisições pelo
pool de conexões**. Foi o que fez o RLS ser descartado aqui.

Num histórico, atribuir uma edição à pessoa errada é pior que não ter o
histórico: quem lê passa a desconfiar de tudo. Então o registro é de aplicação.

## O que garante que nenhuma escrita esqueça a versão

`tests/unit/cobertura-do-historico.test.ts` varre `routes/`, `lib/sync/` e
`lib/import/` e reprova qualquer escrita em tabela de conteúdo cujo bloco não
registre versão. É leitura de texto, não análise semântica, e erra para o lado
de **acusar**: um falso positivo custa um comentário, um falso negativo custa
uma versão que ninguém tem.

Uma escrita deliberadamente sem versão declara o motivo no próprio lugar, com
`semVersao('motivo')`. A alternativa — uma lista de linhas isentas no teste —
envelhece longe do código.

**A varredura olha `insert` com `onConflictDoUpdate`, e não só `update` e
`delete`.** A primeira versão olhava apenas os dois últimos, e duas gravações
passaram por ela sem registrar nada: os documentos de
`routes/modules.ts` e `routes/custom-modules.ts`, que sobrescrevem por `upsert`.
Em SQL é um `insert`; para o cliente é "editei o telefone da empresa". Foi
encontrado ao fiar a tela, não por revisão.

## O que ainda não está fiado

| Caminho | Estado | Por quê |
| --- | --- | --- |
| `lib/sync/applier.ts` | sem versão | O aplicador já guarda `revert_value` e sabe desfazer o que aplicou (`sync_changes`, ver [sincronizacao-de-sites.md](sincronizacao-de-sites.md)). O histórico ali acrescenta leitura, não capacidade. |
| `lib/import/apply.ts` | sem versão | Importação cria conteúdo; versão de estado anterior de um registro que não existia não tem sentido. Falta a parte que **sobrescreve** numa reimportação. |

Os dois estão declarados em `PENDENTES` no teste de cobertura, e um segundo teste
exige que todo arquivo listado ali de fato ainda tenha achados — fiar um arquivo
e esquecer de tirá-lo da lista reprova. Então a lista só encolhe.
