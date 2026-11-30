/*
  Configuracoes do assistente de suporte, editaveis no painel mestre.

  Por que no banco, se ja ha variaveis de ambiente: trocar de modelo, cortar
  o assistente ou ajustar o teto de espera por variavel exige publicar uma
  alteracao e esperar o deploy. Quando o assistente esta respondendo errado
  ou caro, isso e tempo demais.

  O QUE NAO ENTRA AQUI, e nao por esquecimento: a CHAVE DA API. Ela continua
  exclusivamente em variavel de ambiente. Uma chave no banco seria lida por
  qualquer consulta, apareceria num backup, num dump de depuracao e numa
  tela de administracao -- e trocar o segredo de lugar nao e conveniencia,
  e aumento de superficie.

  Linha unica. `id` fixo em 1 com a restricao garantindo isso: duas linhas de
  configuracao global significariam duas verdades, e alguem escolheria a
  errada.
*/

CREATE TABLE IF NOT EXISTS "support_settings" (
  "id" integer PRIMARY KEY DEFAULT 1 NOT NULL,
  /*
    Desliga o assistente.

    Combina com `SUPORTE_IA_ATIVO` por E, e nao por substituicao: a variavel
    de ambiente continua podendo desligar sozinha. Quem opera o servidor
    precisa conseguir cortar o assistente sem depender de uma tela e de um
    banco que podem estar justamente no meio do problema.
  */
  "ia_ativa" boolean DEFAULT true NOT NULL,
  /** Vazio: usa `GEMINI_MODEL`. Preenchido: manda neste. */
  "modelo" text DEFAULT '' NOT NULL,
  /** Zero: usa `SUPORTE_IA_TIMEOUT_MS`. */
  "timeout_ms" integer DEFAULT 0 NOT NULL,
  /*
    Quantos trechos da base vao em cada resposta.

    Mais trechos custam mais e nao melhoram sempre: passado certo ponto, o
    material relevante fica diluido no irrelevante. Zero usa o padrao da
    busca.
  */
  "trechos_por_resposta" integer DEFAULT 0 NOT NULL,
  "atualizado_por" uuid REFERENCES "users"("id") ON DELETE SET NULL,
  "created_at" timestamp with time zone DEFAULT now() NOT NULL,
  "updated_at" timestamp with time zone DEFAULT now() NOT NULL,
  CONSTRAINT "support_settings_linha_unica" CHECK ("id" = 1)
);
