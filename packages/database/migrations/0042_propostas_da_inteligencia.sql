/*
  CODECA Intelligence: a conversa com o cliente e as propostas de alteracao.

  ## Por que estas tabelas, e nao as do suporte

  Ja existe conversa com IA nesta base (`support_conversations`), e reaproveitar
  parecia economia. Nao e: as duas tem maquinas de estado diferentes e sem
  interseccao. A do suporte caminha para "escalada para uma pessoa" e vira
  chamado; esta caminha para "proposta aprovada" e vira alteracao de conteudo.
  Uma tabela servindo as duas precisaria de colunas que ficam nulas em metade
  das linhas, e de um `status` que significa coisas diferentes conforme a
  origem -- exatamente o tipo de ambiguidade que depois ninguem consegue
  consultar com seguranca.

  ## A PROPOSTA E O CENTRO

  A regra da plataforma e que a IA nao escreve: ela PROPOE. Esta tabela e a
  materializacao dessa regra. Nada chega ao conteudo do cliente sem passar por
  uma linha daqui com `status = 'aplicada'`, e a transicao para `aplicada` so
  acontece com a aprovacao explicita de uma pessoa.

  Por isso a tabela guarda tres coisas que, a primeira vista, parecem
  redundantes:

  1. `argumentos` -- o que o modelo pediu, ja validado contra os schemas do
     painel. E o que sera enviado na aplicacao.
  2. `previa` -- o que o cliente VIU: campo, rotulo, de, para. Guardada, e nao
     recalculada na tela, porque e o registro do que foi aprovado. Recalcular
     depois mostraria a previa de hoje sobre uma decisao de ontem.
  3. `resultado` -- o que de fato aconteceu, inclusive o identificador do
     registro criado. Sem isto, "a IA disse que criou" nao teria como ser
     conferido -- e a especificacao proibe a IA afirmar que alterou algo que
     nao foi concluido.

  ## Uso unico, com prazo

  `status` sai de `pendente` numa unica transicao. Dois cliques no botao
  "Aprovar", ou duas abas abertas, nao criam dois servicos: a segunda tentativa
  encontra a linha ja fora de `pendente`.

  O prazo (`expira_em`) nao e seguranca, e honestidade da previa: o "de" foi
  lido quando a proposta nasceu. Aplicada horas depois, sobrescreveria o que
  outra pessoa da empresa editou no meio, e o cliente teria aprovado uma
  mudanca que a tela descreveu errado.
*/

CREATE TABLE IF NOT EXISTS "ai_conversations" (
  "id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
  "tenant_id" uuid NOT NULL REFERENCES "tenants"("id") ON DELETE CASCADE,
  "site_id" uuid NOT NULL REFERENCES "sites"("id") ON DELETE CASCADE,
  /* Quem conversou. `set null` para a conversa sobreviver a saida da pessoa. */
  "aberta_por" uuid REFERENCES "users"("id") ON DELETE SET NULL,
  /* Derivado do primeiro pedido: e o que a lista mostra. */
  "titulo" text DEFAULT '' NOT NULL,
  /* Qual implementacao respondeu. Util quando o provedor muda. */
  "provedor" text DEFAULT '' NOT NULL,
  "created_at" timestamp with time zone DEFAULT now() NOT NULL,
  "updated_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint

CREATE INDEX IF NOT EXISTS "ai_conversations_tenant_idx"
  ON "ai_conversations" ("tenant_id", "created_at" DESC);
--> statement-breakpoint

CREATE TABLE IF NOT EXISTS "ai_messages" (
  "id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
  "conversa_id" uuid NOT NULL REFERENCES "ai_conversations"("id") ON DELETE CASCADE,
  /* Repetido da conversa, pelo mesmo motivo de `support_messages.tenant_id`:
     o isolamento por empresa nao deve depender de um `join`. */
  "tenant_id" uuid NOT NULL REFERENCES "tenants"("id") ON DELETE CASCADE,
  /* `cliente` | `assistente` | `sistema`. O texto do `sistema` e escrito pelo
     servidor -- e o que confirma uma aplicacao, justamente para a confirmacao
     nunca sair do modelo. */
  "autor" text NOT NULL,
  "corpo" text NOT NULL,
  "created_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint

CREATE INDEX IF NOT EXISTS "ai_messages_conversa_idx"
  ON "ai_messages" ("conversa_id", "created_at");
--> statement-breakpoint

CREATE TABLE IF NOT EXISTS "ai_proposals" (
  "id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
  "tenant_id" uuid NOT NULL REFERENCES "tenants"("id") ON DELETE CASCADE,
  "site_id" uuid NOT NULL REFERENCES "sites"("id") ON DELETE CASCADE,
  "conversa_id" uuid NOT NULL REFERENCES "ai_conversations"("id") ON DELETE CASCADE,

  /* Chave da lista fechada em `OPERACOES_DA_IA`. O modelo escolhe a chave; o
     mapeamento chave -> rota vive no servidor, e nunca vem do modelo. */
  "operacao" text NOT NULL,
  /* Os argumentos, ja validados pelo schema da operacao. */
  "argumentos" jsonb NOT NULL,
  /* Uma frase do SERVIDOR sobre o que vai acontecer. */
  "resumo" text DEFAULT '' NOT NULL,
  /* O que o cliente viu: [{campo, rotulo, de, para}]. */
  "previa" jsonb DEFAULT '[]'::jsonb NOT NULL,

  "status" text DEFAULT 'pendente' NOT NULL,
  /* Por que a proposta nasceu invalida, ou por que a aplicacao falhou. */
  "motivo" text DEFAULT '' NOT NULL,
  /* O que de fato aconteceu: identificador do registro, resposta da rota. */
  "resultado" jsonb,

  "criada_por" uuid REFERENCES "users"("id") ON DELETE SET NULL,
  "decidida_por" uuid REFERENCES "users"("id") ON DELETE SET NULL,
  "decidida_em" timestamp with time zone,
  "expira_em" timestamp with time zone NOT NULL,

  "created_at" timestamp with time zone DEFAULT now() NOT NULL,
  "updated_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint

/* A tela: as propostas de uma conversa, da mais nova para a mais velha. */
CREATE INDEX IF NOT EXISTS "ai_proposals_conversa_idx"
  ON "ai_proposals" ("conversa_id", "created_at" DESC);
--> statement-breakpoint

/* A conta de pendentes por empresa, e a varredura das que venceram. */
CREATE INDEX IF NOT EXISTS "ai_proposals_pendentes_idx"
  ON "ai_proposals" ("tenant_id", "status", "expira_em");
