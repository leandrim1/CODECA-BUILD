/*
  A conversa deixa de terminar quando uma pessoa entra.

  Antes: `escalada` queria dizer "acabou aqui, continue no chamado". A
  resposta de quem atendeu aparecia em outra tela, e o cliente precisava
  trocar de aba para ler o que pediu. Agora a conversa MUDA DE MODO -- do
  assistente para uma pessoa -- e segue no mesmo lugar.

  O que esta migracao faz, e so isso:

  1. Converte `escalada` em `aguardando_humano`, que e o que aquele estado
     sempre significou de verdade: o cliente pediu gente e ninguem respondeu
     ainda. Nenhuma linha e apagada, nenhuma conversa muda de dono.
  2. Acrescenta `motivo_da_escalada`, para o chamado dizer POR QUE a conversa
     saiu do assistente. Vazio nas conversas que ja existem -- inventar um
     motivo retroativo seria escrever no lugar do cliente.

  `aberta` e `encerrada` continuam como estao. O autor `suporte` das
  mensagens nao precisa de migracao: a coluna e texto, e o valor novo passa a
  existir a partir da primeira resposta humana.
*/

ALTER TABLE "support_conversations"
  ADD COLUMN IF NOT EXISTS "motivo_da_escalada" text DEFAULT '' NOT NULL;
--> statement-breakpoint

UPDATE "support_conversations" SET "status" = 'aguardando_humano' WHERE "status" = 'escalada';
