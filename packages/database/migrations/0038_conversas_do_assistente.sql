/*
  A conversa com o assistente de suporte.

  Por que tabelas novas, e nao `tickets`/`ticket_messages`: um chamado e um
  PEDIDO DE ATENDIMENTO -- tem numero que o cliente cita, situacao, prioridade
  e alguem do outro lado. Uma conversa com o assistente nao e nada disso: a
  maioria termina sem virar chamado nenhum. Reaproveitar a tabela de chamados
  encheria a fila de atendimento de perguntas ja respondidas, e a contagem que
  mede quanto alguem esperou perderia o sentido.

  O gancho entre os dois ja existe desde a migracao 0036: `tickets.conversa_id`.
  A ligacao mora LA, e nao aqui, para nao haver dois lugares dizendo a mesma
  coisa e podendo discordar.

  Nada aqui depende do provedor de IA: uma conversa e um registro de mensagens.
  Se a IA estiver fora, a conversa existe com a mensagem de sistema dizendo
  isso, e o cliente escala para chamado.
*/

CREATE TABLE IF NOT EXISTS "support_conversations" (
  "id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
  "tenant_id" uuid NOT NULL REFERENCES "tenants"("id") ON DELETE CASCADE,
  "site_id" uuid REFERENCES "sites"("id") ON DELETE SET NULL,
  /** Quem conversou. A conversa e da empresa e sobrevive a exclusao da pessoa. */
  "aberta_por" uuid REFERENCES "users"("id") ON DELETE SET NULL,
  /** Derivado da primeira pergunta: e o que a lista mostra. */
  "titulo" text DEFAULT '' NOT NULL,
  /* aberta | encerrada | escalada */
  "status" text DEFAULT 'aberta' NOT NULL,
  /*
    O identificador da ultima interacao no provedor.

    Serve de ATALHO, nunca de fonte: o historico de verdade esta em
    `support_messages`, nesta base. Um provedor que perca, expire ou mude o
    identificador nao pode levar junto a conversa do cliente. Guardar so o
    identificador tambem significaria depender de um terceiro para mostrar ao
    cliente o que ele mesmo escreveu.
  */
  "interacao_id" text DEFAULT '' NOT NULL,
  /** Qual implementacao respondeu. Util quando o provedor muda. */
  "provedor" text DEFAULT '' NOT NULL,
  "origem_url" text DEFAULT '' NOT NULL,
  "created_at" timestamp with time zone DEFAULT now() NOT NULL,
  "updated_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
CREATE INDEX IF NOT EXISTS "support_conversations_tenant_idx"
  ON "support_conversations" ("tenant_id", "created_at" DESC);
--> statement-breakpoint

CREATE TABLE IF NOT EXISTS "support_messages" (
  "id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
  "conversa_id" uuid NOT NULL REFERENCES "support_conversations"("id") ON DELETE CASCADE,
  /*
    Repetido da conversa, pelo mesmo motivo de `ticket_messages.tenant_id`:
    toda consulta filtra por empresa, e sem esta coluna isso exigiria uma
    juncao em todas elas -- uma chance a mais de alguem esquece-la. Ha um
    teste que reprova consulta de inquilino sem filtro.
  */
  "tenant_id" uuid NOT NULL REFERENCES "tenants"("id") ON DELETE CASCADE,
  /* cliente | assistente | sistema */
  "autor" text NOT NULL,
  "corpo" text NOT NULL,
  /*
    Os trechos da base que o assistente recebeu para responder ESTA mensagem.

    Guardados porque sem eles nao da para auditar uma resposta errada: a base
    muda, e sem o registro ninguem sabe se o assistente inventou ou se o
    artigo dizia aquilo na epoca. Tambem e o que alimenta "de onde veio esta
    resposta" na tela.
  */
  "trechos" jsonb DEFAULT '[]'::jsonb NOT NULL,
  "created_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
CREATE INDEX IF NOT EXISTS "support_messages_conversa_idx"
  ON "support_messages" ("conversa_id", "created_at");
--> statement-breakpoint
CREATE INDEX IF NOT EXISTS "support_messages_tenant_idx"
  ON "support_messages" ("tenant_id", "created_at" DESC);
