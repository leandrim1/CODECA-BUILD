import { z } from 'zod';

/**
 * Historico de conteudo: o contrato.
 *
 * O que esta camada decide, e que nao pertence nem ao banco nem a rota: quais
 * entidades tem historico, de que origens uma alteracao pode vir, e quantas
 * versoes se guardam.
 */

/**
 * As entidades que tem historico.
 *
 * Lista fechada, e nao texto livre, por duas razoes. A restauracao precisa
 * saber em QUAL tabela escrever de volta, e um valor fora da lista nao teria
 * destino -- gravaria historico que nunca restaura, que e pior do que nao
 * gravar. E a tela precisa de um nome para mostrar.
 *
 * `custom_record` cobre todos os modulos proprios do site: o tipo do conteudo
 * esta no proprio registro (`module_key`), e nao no tipo da entidade.
 */
export const ENTIDADES_VERSIONADAS = [
  'property',
  'project',
  'service',
  'testimonial',
  'team_member',
  'faq',
  'product',
  'category',
  'gallery',
  'banner',
  'custom_record',
  'content_document',
] as const;
export type EntidadeVersionada = (typeof ENTIDADES_VERSIONADAS)[number];

export const NOME_DA_ENTIDADE: Record<EntidadeVersionada, string> = {
  property: 'Imóvel',
  project: 'Obra',
  service: 'Serviço',
  testimonial: 'Depoimento',
  team_member: 'Pessoa da equipe',
  faq: 'Pergunta frequente',
  product: 'Produto',
  category: 'Categoria',
  gallery: 'Galeria',
  banner: 'Banner',
  custom_record: 'Registro de módulo próprio',
  content_document: 'Documento do site',
};

/**
 * De onde a alteracao veio.
 *
 * Existe porque "quem" nao responde sozinho. Uma gravacao feita pela
 * sincronizacao tem um usuario que a aprovou, mas o VALOR veio do site de
 * origem; uma feita pela importacao veio de um site antigo. Guardar so o
 * usuario atribuiria a ele uma escolha que nao foi dele.
 *
 * `assistente` existe desde agora, antes de a IA escrever qualquer coisa: a
 * etapa 4 pede uma IA que executa alteracoes com aprovacao, e o historico tem
 * de poder dizer "isto foi a IA" desde a primeira. Acrescentar o valor depois
 * deixaria as primeiras alteracoes dela indistinguiveis das do cliente.
 */
export const ORIGENS_DE_ALTERACAO = [
  'painel',
  'sincronizacao',
  'importacao',
  'assistente',
  'plataforma',
  'restauracao',
] as const;
export type OrigemDaAlteracao = (typeof ORIGENS_DE_ALTERACAO)[number];

export const NOME_DA_ORIGEM: Record<OrigemDaAlteracao, string> = {
  painel: 'Painel',
  sincronizacao: 'Sincronização com o site de origem',
  importacao: 'Importação de site',
  assistente: 'Assistente de IA',
  plataforma: 'Equipe CODECA',
  restauracao: 'Restauração de versão',
};

/**
 * Quantas versoes se guardam por registro.
 *
 * Um teto, e nao retencao por tempo. O motivo e a pergunta que o cliente faz:
 * "volta como estava antes" quer as ULTIMAS alteracoes, nao as de marco. Um
 * prazo apagaria o historico de um registro que ninguem toca ha meses --
 * justamente aquele em que a edicao de hoje foi acidente.
 *
 * Vinte cobre com folga o uso real (editar, reler, corrigir) e limita o
 * espaco: o instantaneo de um registro de conteudo fica na casa de 1 a 2 KB,
 * entao vinte versoes sao algumas dezenas de KB por registro.
 */
export const VERSOES_POR_REGISTRO = 20;

/**
 * Campos que NUNCA entram no instantaneo.
 *
 * Identidade e carimbos de tempo: restaurar um registro nao deve devolver o
 * `id` de outro nem reescrever quando ele foi criado. `tenant_id` e `site_id`
 * ficam de fora pelo mesmo motivo, e porque restaurar atravessando empresa
 * seria o pior defeito possivel aqui.
 */
export const FORA_DO_INSTANTANEO = [
  'id',
  'tenantId',
  'siteId',
  'createdAt',
  'updatedAt',
] as const;

export const versaoQuerySchema = z.object({
  page: z.coerce.number().int().min(1).max(1000).default(1),
  pageSize: z.coerce.number().int().min(1).max(50).default(20),
});

export const restaurarVersaoSchema = z.object({
  /**
   * Confirmacao explicita, exigida pela especificacao da etapa 8.
   *
   * Nao e decoracao da tela: a rota recusa sem ela. Uma restauracao sobrescreve
   * o que esta publicado, e um clique acidental num historico nao deveria
   * poder fazer isso.
   */
  confirmado: z.literal(true),
});
