-- Base de conhecimento do suporte.
--
-- O assistente so pode responder a partir DAQUI. Sem base, ele inventaria
-- funcionalidade, preco e procedimento -- que e justamente o que nao pode
-- fazer. Por isso a base vem antes do assistente, e nao depois.
--
-- A BUSCA E TEXTUAL, nao vetorial, e a escolha tem motivo tecnico:
--
--   1. A Google nao vende embedding junto com o modelo de chat que vamos
--      usar; um segundo fornecedor significaria outra chave, outra conta e
--      outro custo por artigo e por pergunta.
--   2. O `pgvector` existe no Neon mas NAO no Postgres em processo que a
--      suite usa (PGlite 0.5): uma migracao com `CREATE EXTENSION vector`
--      derrubaria os 122 arquivos de teste na primeira linha.
--
-- Entao a recuperacao usa o que o Postgres ja faz bem em portugues:
-- `to_tsvector('portuguese', ...)` com `unaccent`, medido antes de escolher
-- -- o artigo certo pontuou 0,05 e o irrelevante 0,0000 na mesma consulta.
-- A coluna `embedding` fica aqui, nula, reservada para o dia em que um
-- adaptador vetorial entrar: a interface de busca ja preve.
--
-- Aditivo: nenhuma tabela existente e tocada.

CREATE EXTENSION IF NOT EXISTS "unaccent";
--> statement-breakpoint
-- Semelhanca por trigrama: e ela que salva a busca de quem digita "dominio
-- propio". Sem trigrama, erro de digitacao nao casa radical nenhum e a
-- consulta devolve lista vazia.
CREATE EXTENSION IF NOT EXISTS "pg_trgm";
--> statement-breakpoint

-- `unaccent()` NAO e imutavel para o Postgres -- ele depende de um dicionario
-- que pode mudar --, e coluna gerada exige funcao imutavel. Este involucro
-- promete a imutabilidade que o indice precisa. E o jeito documentado.
-- O argumento e NOMEADO, e nao $1, de proposito: o driver le $1 dentro do
-- corpo como marcador de parametro e a migracao falha antes de chegar ao
-- Postgres. Com nome, nao ha $ nenhum para ele interpretar.
CREATE OR REPLACE FUNCTION "f_unaccent"(entrada text)
  RETURNS text
  LANGUAGE sql
  IMMUTABLE
  PARALLEL SAFE
  STRICT
AS $func$ SELECT public.unaccent('public.unaccent', entrada) $func$;
--> statement-breakpoint

CREATE TABLE IF NOT EXISTS "kb_artigos" (
  "id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
  -- Endereco estavel do artigo, para citar numa resposta sem depender do id.
  "slug" text NOT NULL,
  "titulo" text NOT NULL,
  -- Markdown. O mesmo texto serve a tela de revisao e ao recorte em trechos.
  "conteudo" text NOT NULL,
  "categoria" text NOT NULL,
  /*
    Rascunho ate alguem publicar, SEMPRE.

    Os primeiros artigos nascem de uma conversao automatica da documentacao
    do projeto, e documentacao interna nao e resposta para cliente: ela
    cita arquivo, decisao de arquitetura e caminho de codigo. Publicar
    sozinho colocaria isso na boca do assistente.
  */
  "publicado" boolean DEFAULT false NOT NULL,
  -- De onde o rascunho veio: `docs/geo.md`, um chamado, ou vazio se foi
  -- escrito a mao. Serve para reimportar sem duplicar.
  "origem" text DEFAULT '' NOT NULL,
  -- Chamado que virou artigo, quando foi esse o caminho.
  "origem_ticket_id" uuid REFERENCES "tickets"("id") ON DELETE SET NULL,
  "atualizado_por" uuid REFERENCES "users"("id") ON DELETE SET NULL,
  "created_at" timestamp with time zone DEFAULT now() NOT NULL,
  "updated_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
CREATE UNIQUE INDEX IF NOT EXISTS "kb_artigos_slug_key" ON "kb_artigos" ("slug");
--> statement-breakpoint
CREATE INDEX IF NOT EXISTS "kb_artigos_publicado_idx" ON "kb_artigos" ("publicado", "categoria");
--> statement-breakpoint

/*
  O artigo inteiro nao cabe num prompt, e nao deveria caber: mandar oito mil
  palavras para responder "como mudo meu horario" gasta contexto e dilui a
  resposta. O recorte em TRECHOS e o que a busca devolve.
*/
CREATE TABLE IF NOT EXISTS "kb_trechos" (
  "id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
  "artigo_id" uuid NOT NULL REFERENCES "kb_artigos"("id") ON DELETE CASCADE,
  "ordem" integer NOT NULL,
  /*
    O titulo do ARTIGO, repetido em cada trecho.

    Nao e descuido de normalizacao: e o que permite pesar o titulo no indice.
    Uma coluna gerada so enxerga a propria linha, entao sem esta copia o
    assunto do artigo ficaria de fora da busca -- e foi o que aconteceu:
    "onde edito o texto sobre a empresa" caia no artigo de primeiros passos,
    que repete "empresa" muitas vezes, em vez do artigo de conteudo, cujo
    TITULO e exatamente sobre isso.
  */
  "artigo_titulo" text DEFAULT '' NOT NULL,
  -- O titulo da secao de onde o trecho saiu: entra na resposta como fonte.
  "titulo_secao" text DEFAULT '' NOT NULL,
  "texto" text NOT NULL,
  /*
    O indice de busca, calculado pelo BANCO e nao pela aplicacao, com PESO
    por campo.

    Coluna gerada significa que nao existe estado para sincronizar: editar o
    texto reescreve o indice na mesma transacao. Um gatilho ou uma escrita
    em duas etapas deixaria trecho com indice velho em alguma falha.

    Os pesos sao `A` para o titulo do artigo, `B` para o da secao e `C` para
    o corpo, e o `ts_rank_cd` os usa na ordenacao: um trecho cujo ARTIGO e
    sobre o assunto perguntado ganha de um trecho que so menciona a palavra
    de passagem. Sem peso, os tres campos valiam o mesmo e o artigo mais
    tagarela vencia -- medido.
  */
  "busca" tsvector GENERATED ALWAYS AS (
    setweight(to_tsvector('portuguese', f_unaccent(coalesce("artigo_titulo", ''))), 'A')
    || setweight(to_tsvector('portuguese', f_unaccent(coalesce("titulo_secao", ''))), 'B')
    || setweight(to_tsvector('portuguese', f_unaccent("texto")), 'C')
  ) STORED,
  -- Reservada para um adaptador vetorial futuro. Nula hoje, de proposito:
  -- ver o comentario do topo.
  "embedding" jsonb,
  "created_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
CREATE INDEX IF NOT EXISTS "kb_trechos_busca_idx" ON "kb_trechos" USING GIN ("busca");
--> statement-breakpoint
CREATE INDEX IF NOT EXISTS "kb_trechos_artigo_idx" ON "kb_trechos" ("artigo_id", "ordem");
