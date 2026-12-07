import { and, eq, schema, type Database } from '@codeca/database';
import {
  CAMPOS_POR_COLECAO,
  MODULE_REGISTRY,
  NOME_DA_COLECAO,
  type CampoDaPrevia,
  type ArgumentosDaOperacao,
  type ColecaoDaIa,
  type OperacaoDaIa,
} from '@codeca/shared';
import { comoTexto } from './contexto.js';

/**
 * A previa: o que o cliente le ANTES de aprovar.
 *
 * ## Quem escreve este texto
 *
 * O servidor. Nao o modelo.
 *
 * A previa diz o que vai acontecer, campo por campo, de que valor para qual.
 * Se o modelo escrevesse esse texto, o cliente estaria aprovando a DESCRICAO
 * de uma alteracao, e nao a alteracao -- e as duas podem nao combinar, de
 * propria confusao do modelo ou de instrucao injetada no conteudo do site.
 *
 * Aqui o texto e derivado dos argumentos ja validados e do estado atual lido
 * do banco. O que o cliente le e o que vai ser enviado.
 *
 * ## `valoresAtuais` e lido duas vezes, de proposito
 *
 * Uma vez ao montar a previa, outra na hora de aplicar. A comparacao entre as
 * duas e o que impede a Intelligence de sobrescrever, meia hora depois, uma
 * edicao que alguem fez pela tela no meio do caminho: o lado "de" da previa
 * teria deixado de ser verdade, e aprovar uma previa falsa nao vale.
 */

/** Rotulo de cada campo, como a empresa ve na tela. */
export type Rotulos = ReadonlyMap<string, string>;

export interface PreviaMontada {
  previa: CampoDaPrevia[];
  /** Uma frase do servidor sobre o que vai acontecer. No futuro. */
  resumo: string;
}

/**
 * Os valores que a proposta vai SUBSTITUIR, como texto.
 *
 * Chave do campo para valor atual. Em criacao volta vazio para cada campo:
 * nao ha o que substituir, e a previa mostra "(vazio)".
 */
export async function valoresAtuais(
  db: Database,
  siteId: string,
  tenantId: string,
  operacao: OperacaoDaIa,
  argumentos: ArgumentosDaOperacao[OperacaoDaIa],
): Promise<Record<string, string> | null> {
  if (operacao === 'documento.editar') {
    const args = argumentos as ArgumentosDaOperacao['documento.editar'];
    const [linha] = await db
      .select({ data: schema.contentDocuments.data })
      .from(schema.contentDocuments)
      .where(
        and(
          eq(schema.contentDocuments.siteId, siteId),
          eq(schema.contentDocuments.moduleKey, args.moduleKey),
        ),
      )
      .limit(1);
    const gravado = (linha?.data ?? {}) as Record<string, unknown>;
    const valores: Record<string, string> = {};
    for (const chave of Object.keys(args.campos)) valores[chave] = comoTexto(gravado[chave]);
    return valores;
  }

  if (operacao === 'colecao.criar') {
    const args = argumentos as ArgumentosDaOperacao['colecao.criar'];
    const valores: Record<string, string> = {};
    for (const chave of Object.keys(args.dados)) valores[chave] = '';
    return valores;
  }

  const args = argumentos as ArgumentosDaOperacao['colecao.editar'];
  const registro = await registroAtual(db, tenantId, siteId, args.moduleKey, args.registroId);
  /*
    `null` quando o registro nao existe mais -- apagado pela tela depois de a
    proposta nascer. Quem chama trata: nao ha previa, e nao ha aplicacao.
  */
  if (!registro) return null;
  const valores: Record<string, string> = {};
  for (const chave of Object.keys(args.dados)) valores[chave] = comoTexto(registro[chave]);
  return valores;
}

/** O registro de uma colecao, por identificador, dentro da empresa e do site. */
export async function registroAtual(
  db: Database,
  tenantId: string,
  siteId: string,
  chave: ColecaoDaIa,
  id: string,
): Promise<Record<string, unknown> | null> {
  /*
    `tenantId` E `siteId` na condicao, mesmo com o identificador em maos.

    O identificador vem de uma proposta, e proposta e dado guardado. Filtrar
    pelas duas colunas e a mesma regra do resto da plataforma: a consulta
    nunca depende de o identificador ter chegado de um lugar confiavel.
  */
  if (chave === 'servicos') {
    const [linha] = await db
      .select()
      .from(schema.services)
      .where(
        and(
          eq(schema.services.id, id),
          eq(schema.services.tenantId, tenantId),
          eq(schema.services.siteId, siteId),
        ),
      )
      .limit(1);
    return linha ? (linha as unknown as Record<string, unknown>) : null;
  }
  const [linha] = await db
    .select()
    .from(schema.faqs)
    .where(
      and(eq(schema.faqs.id, id), eq(schema.faqs.tenantId, tenantId), eq(schema.faqs.siteId, siteId)),
    )
    .limit(1);
  return linha ? (linha as unknown as Record<string, unknown>) : null;
}

export function montarPrevia(input: {
  operacao: OperacaoDaIa;
  argumentos: ArgumentosDaOperacao[OperacaoDaIa];
  atuais: Record<string, string>;
  rotulos: Rotulos;
  /** Titulo do registro editado, para a frase do resumo. */
  tituloDoRegistro?: string;
}): PreviaMontada {
  const { operacao, argumentos, atuais, rotulos } = input;
  const novos = camposPropostos(operacao, argumentos);

  const previa: CampoDaPrevia[] = [];
  for (const [campo, valor] of Object.entries(novos)) {
    const para = comoTexto(valor);
    const de = atuais[campo] ?? '';
    /*
      Campo que nao muda sai da previa.

      Em edicao de colecao o corpo enviado pode carregar o valor atual de um
      campo que o modelo repetiu; mostra-lo como "de X para X" faria o cliente
      conferir uma linha que nao e alteracao nenhuma.
    */
    if (de === para) continue;
    previa.push({ campo, rotulo: rotulos.get(campo) ?? campo, de, para });
  }

  return { previa, resumo: resumoDaProposta(operacao, argumentos, previa.length, input.tituloDoRegistro) };
}

/** Os campos que a operacao escreve, em forma de objeto. */
export function camposPropostos(
  operacao: OperacaoDaIa,
  argumentos: ArgumentosDaOperacao[OperacaoDaIa],
): Record<string, unknown> {
  if (operacao === 'documento.editar') {
    return (argumentos as ArgumentosDaOperacao['documento.editar']).campos;
  }
  if (operacao === 'colecao.criar') {
    return (argumentos as ArgumentosDaOperacao['colecao.criar']).dados as Record<string, unknown>;
  }
  return (argumentos as ArgumentosDaOperacao['colecao.editar']).dados as Record<string, unknown>;
}

/** A coleção ou o documento que a operação mexe, para texto. */
export function alvoDaOperacao(
  operacao: OperacaoDaIa,
  argumentos: ArgumentosDaOperacao[OperacaoDaIa],
): string {
  if (operacao === 'documento.editar') {
    const chave = (argumentos as ArgumentosDaOperacao['documento.editar']).moduleKey;
    return MODULE_REGISTRY[chave].name;
  }
  const chave = (argumentos as ArgumentosDaOperacao['colecao.criar']).moduleKey;
  return NOME_DA_COLECAO[chave];
}

function resumoDaProposta(
  operacao: OperacaoDaIa,
  argumentos: ArgumentosDaOperacao[OperacaoDaIa],
  quantidade: number,
  tituloDoRegistro?: string,
): string {
  const alvo = alvoDaOperacao(operacao, argumentos);
  const campos = quantidade === 1 ? '1 campo' : `${quantidade} campos`;

  if (operacao === 'documento.editar') {
    return `Atualizar ${campos} de ${alvo}.`;
  }
  if (operacao === 'colecao.criar') {
    const dados = (argumentos as ArgumentosDaOperacao['colecao.criar']).dados as Record<string, unknown>;
    const nome = comoTexto(dados['title'] ?? dados['question'] ?? '');
    /*
      Nasce rascunho, e o resumo DIZ isso.

      Sem essa frase o cliente aprovaria esperando ver o conteudo no site e
      nao veria -- e concluiria que a plataforma nao fez o que prometeu.
    */
    return `Criar ${alvo.toLowerCase()} “${nome}” como rascunho, para você publicar depois.`;
  }
  const quem = tituloDoRegistro ? `“${tituloDoRegistro}”` : alvo.toLowerCase();
  return `Atualizar ${campos} de ${quem}.`;
}

/**
 * A frase da conclusao, escrita DEPOIS de a escrita dar certo.
 *
 * No passado, e so aqui -- a unica fonte autorizada a dizer que algo mudou.
 * E gravada como mensagem do autor `sistema`, e nao `assistente`, porque quem
 * sabe que a operacao terminou e o servidor.
 */
export function confirmacaoDaAplicacao(
  operacao: OperacaoDaIa,
  argumentos: ArgumentosDaOperacao[OperacaoDaIa],
  previa: readonly CampoDaPrevia[],
): string {
  const alvo = alvoDaOperacao(operacao, argumentos);
  const campos = previa.length === 1 ? '1 campo' : `${previa.length} campos`;

  if (operacao === 'colecao.criar') {
    const dados = (argumentos as ArgumentosDaOperacao['colecao.criar']).dados as Record<string, unknown>;
    const nome = comoTexto(dados['title'] ?? dados['question'] ?? '');
    return `Pronto: ${alvo.toLowerCase()} “${nome}” criado como rascunho. Para aparecer no site, publique na tela do módulo.`;
  }
  const onde = operacao === 'documento.editar' ? alvo : alvo.toLowerCase();
  return `Pronto: ${campos} de ${onde} ${previa.length === 1 ? 'foi atualizado' : 'foram atualizados'}. O histórico guarda como estava antes.`;
}

/** Os campos que cada colecao aceita da IA, para montar os rotulos. */
export function camposDaColecao(chave: ColecaoDaIa): readonly string[] {
  return Object.keys((CAMPOS_POR_COLECAO[chave] as { shape: Record<string, unknown> }).shape);
}
