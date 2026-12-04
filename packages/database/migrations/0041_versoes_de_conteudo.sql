/*
  Historico de conteudo: quem mudou o que, quando, de que valor para qual.

  ## O que esta tabela NAO e

  Nao e backup do banco. Backup e do servidor e serve a desastre; isto serve a
  arrependimento -- o cliente editou, publicou, e quer o texto de ontem de
  volta, sozinho, sem abrir chamado.

  Tambem nao e a trilha de auditoria. `audit_logs` responde "quem fez o que",
  e ja existia; o que faltava era o VALOR. Medido antes de criar: a auditoria
  de um imovel alterado guarda titulo, slug e situacao -- nada que permita
  restaurar. As duas convivem: a trilha para conferencia, esta para desfazer.

  ## O instantaneo e do estado ANTERIOR

  Cada linha guarda como o registro ESTAVA antes daquela gravacao. O estado
  atual nao entra aqui: ele esta na propria tabela de conteudo.

  Assim "ver a versao de ontem" e ler um instantaneo, e "restaurar" e
  escrever o instantaneo de volta -- sem replay de diferencas, que exigiria
  reconstruir o registro a partir de uma base e erraria em silencio se uma
  unica linha faltasse.

  Guardar o instantaneo inteiro, e nao so os campos que mudaram, custa espaco
  e paga em certeza: a restauracao nao depende de o historico estar completo
  desde a criacao do registro.

  ## `campos_alterados` existe para a TELA

  A lista de campos que aquela gravacao tocou. O instantaneo tem o registro
  todo; sem esta lista, a tela mostraria quarenta campos iguais e um
  diferente, e quem le teria de procurar. E derivavel comparando com o
  instantaneo seguinte, mas derivar na leitura seria caro e fragil.

  ## Retencao

  O teto por registro e imposto na aplicacao, na mesma transacao da inclusao
  (ver `lib/versoes-de-conteudo.ts`). Nao ha gatilho: a poda precisa saber o
  teto do plano, que e decisao de produto e vive no banco de planos, nao numa
  constante de SQL.

  ## Por que nao gatilho no Postgres

  Um gatilho seria completo por construcao -- nenhum caminho de escrita o
  contornaria. Mas o banco nao sabe QUEM editou nem de que origem, e passar
  isso exigiria um parametro de sessao: o mesmo mecanismo que, medido nesta
  base, vaza entre requisicoes pelo pool de conexoes e por isso fez o RLS ser
  descartado (ver `SECURITY_REPORT.md`).

  Atribuir uma edicao a pessoa errada num historico e pior que nao ter o
  historico. Entao o registro e de aplicacao, e a completude e garantida por
  varredura em teste -- o mesmo padrao que ja guarda o isolamento entre
  empresas e que cresceu de 18 para 20 rotas sem ninguem editar uma lista.
*/

CREATE TABLE IF NOT EXISTS "content_versions" (
  "id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
  "tenant_id" uuid NOT NULL REFERENCES "tenants"("id") ON DELETE CASCADE,
  "site_id" uuid NOT NULL,

  /* Que tipo de conteudo (`property`, `service`, `custom_record`...). */
  "entity_type" text NOT NULL,
  /* O registro. Texto, e nao uuid: `custom_record` usa uuid, mas um documento
     de instancia unica e identificado pela chave do modulo. */
  "entity_id" text NOT NULL,

  /* Quem. O e-mail e copia do momento, para o historico sobreviver a exclusao
     do usuario -- mesma escolha de `audit_logs`. */
  "actor_user_id" uuid REFERENCES "users"("id") ON DELETE SET NULL,
  "actor_email" text DEFAULT '' NOT NULL,

  /* De onde veio a alteracao. Ver `ORIGENS_DE_ALTERACAO` no codigo. */
  "origin" text DEFAULT 'painel' NOT NULL,

  /* Os campos que aquela gravacao tocou. Para a tela, nao para restaurar. */
  "campos_alterados" jsonb DEFAULT '[]'::jsonb NOT NULL,

  /* Como o registro ESTAVA antes. E isto que a restauracao escreve de volta. */
  "instantaneo" jsonb NOT NULL,

  "created_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint

/*
  O indice que a tela usa: o historico de UM registro, do mais novo para o
  mais velho. E o mesmo que a poda usa para achar o que passa do teto.
*/
CREATE INDEX IF NOT EXISTS "content_versions_entidade_idx"
  ON "content_versions" ("site_id", "entity_type", "entity_id", "created_at" DESC);
--> statement-breakpoint

/* Para a visao por empresa, e para a conta de espaco por inquilino. */
CREATE INDEX IF NOT EXISTS "content_versions_tenant_idx"
  ON "content_versions" ("tenant_id", "created_at" DESC);
