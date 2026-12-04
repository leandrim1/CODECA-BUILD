import { and, asc, count, desc, eq, inArray, schema, type Database } from '@codeca/database';
import {
  AppError,
  FORA_DO_INSTANTANEO,
  VERSOES_POR_REGISTRO,
  type EntidadeVersionada,
  type OrigemDaAlteracao,
} from '@codeca/shared';

/**
 * O historico de conteudo: registrar, listar e restaurar.
 *
 * ## A regra que vale para todo este arquivo
 *
 * O instantaneo e o estado **ANTERIOR** a gravacao. Quem chama `registrar`
 * chama ANTES de escrever, com a linha como ela esta. O estado atual nunca
 * entra aqui -- ele esta na propria tabela de conteudo.
 *
 * Isso faz "ver a versao de ontem" ser uma leitura e "restaurar" ser uma
 * escrita, as duas sem replay de diferencas. Replay exigiria reconstruir o
 * registro desde a criacao e erraria em silencio se uma unica versao
 * faltasse -- o pior defeito possivel num historico, porque quem confia nele
 * so descobre na hora em que precisa.
 *
 * ## Por que o registro e de aplicacao, e nao gatilho no banco
 *
 * Um gatilho seria completo por construcao. Mas o banco nao sabe QUEM editou
 * nem de que origem, e levar isso para dentro dele exigiria um parametro de
 * sessao -- o mesmo mecanismo que, medido nesta base, vaza entre requisicoes
 * pelo pool de conexoes, e que por isso fez o RLS ser descartado (ver
 * `SECURITY_REPORT.md`). Atribuir uma edicao a pessoa errada num historico e
 * pior que nao ter o historico.
 *
 * A completude, que o gatilho daria de graca, vem de uma varredura em teste:
 * `tests/unit/cobertura-do-historico.test.ts` reprova uma escrita de conteudo
 * que nao registre versao. E o mesmo padrao que guarda o isolamento entre
 * empresas nesta base, e que cresceu de 18 para 20 rotas sem ninguem editar
 * uma lista.
 */

export interface Ator {
  userId: string | null;
  email: string;
}

export interface PedidoDeVersao {
  db: Database;
  tenantId: string;
  siteId: string;
  entityType: EntidadeVersionada;
  entityId: string;
  /** A linha como ela esta AGORA, antes da gravacao. */
  anterior: Record<string, unknown>;
  /** O que vai ser gravado. Serve para saber quais campos mudaram. */
  proximo?: Record<string, unknown>;
  ator: Ator;
  origem: OrigemDaAlteracao;
}

/**
 * Guarda o estado anterior de um registro, e poda o que passa do teto.
 *
 * Chamada ANTES da gravacao. Nao lanca em caso de falha de poda: perder a
 * poda custa espaco, perder a versao custa o historico -- e a inclusao vem
 * primeiro.
 */
export async function registrarVersao(pedido: PedidoDeVersao): Promise<{ versaoId: string }> {
  const instantaneo = semCamposDeIdentidade(pedido.anterior);
  const camposAlterados = pedido.proximo
    ? camposQueMudaram(instantaneo, semCamposDeIdentidade(pedido.proximo))
    : [];

  const [linha] = await pedido.db
    .insert(schema.contentVersions)
    .values({
      tenantId: pedido.tenantId,
      siteId: pedido.siteId,
      entityType: pedido.entityType,
      entityId: pedido.entityId,
      actorUserId: pedido.ator.userId,
      actorEmail: pedido.ator.email,
      origin: pedido.origem,
      camposAlterados,
      instantaneo,
    })
    .returning({ id: schema.contentVersions.id });

  if (!linha) throw AppError.internal('Não foi possível registrar a versão do conteúdo.');

  await podar(pedido.db, pedido.siteId, pedido.entityType, pedido.entityId).catch(() => undefined);

  return { versaoId: linha.id };
}

/**
 * O historico de um registro, do mais novo para o mais velho.
 *
 * Filtra por site E por empresa. O segundo filtro parece redundante, porque o
 * site pertence a uma empresa so -- e e proposital: um identificador trocado
 * na requisicao nao traz historico de outra empresa nem por acidente de
 * programacao.
 */
export async function listarVersoes(input: {
  db: Database;
  tenantId: string;
  siteId: string;
  entityType: EntidadeVersionada;
  entityId: string;
  page: number;
  pageSize: number;
}): Promise<{
  items: Array<{
    id: string;
    criadaEm: Date;
    autor: string;
    origem: string;
    camposAlterados: string[];
  }>;
  total: number;
}> {
  const filtro = and(
    eq(schema.contentVersions.tenantId, input.tenantId),
    eq(schema.contentVersions.siteId, input.siteId),
    eq(schema.contentVersions.entityType, input.entityType),
    eq(schema.contentVersions.entityId, input.entityId),
  );

  const [linhas, [total]] = await Promise.all([
    input.db
      .select({
        id: schema.contentVersions.id,
        criadaEm: schema.contentVersions.createdAt,
        autor: schema.contentVersions.actorEmail,
        origem: schema.contentVersions.origin,
        camposAlterados: schema.contentVersions.camposAlterados,
      })
      .from(schema.contentVersions)
      .where(filtro)
      .orderBy(desc(schema.contentVersions.createdAt))
      .limit(input.pageSize)
      .offset((input.page - 1) * input.pageSize),
    input.db.select({ value: count() }).from(schema.contentVersions).where(filtro),
  ]);

  return { items: linhas, total: total?.value ?? 0 };
}

/** Uma versao, com o instantaneo. Para a tela mostrar o valor de antes. */
export async function lerVersao(input: {
  db: Database;
  tenantId: string;
  siteId: string;
  versaoId: string;
}): Promise<{
  id: string;
  entityType: EntidadeVersionada;
  entityId: string;
  criadaEm: Date;
  autor: string;
  origem: string;
  camposAlterados: string[];
  instantaneo: Record<string, unknown>;
}> {
  const [linha] = await input.db
    .select()
    .from(schema.contentVersions)
    .where(
      and(
        eq(schema.contentVersions.id, input.versaoId),
        // As duas colunas: ver o comentario de `listarVersoes`.
        eq(schema.contentVersions.tenantId, input.tenantId),
        eq(schema.contentVersions.siteId, input.siteId),
      ),
    );
  if (!linha) throw AppError.notFound('Versão não encontrada.');

  return {
    id: linha.id,
    entityType: linha.entityType as EntidadeVersionada,
    entityId: linha.entityId,
    criadaEm: linha.createdAt,
    autor: linha.actorEmail,
    origem: linha.origin,
    camposAlterados: linha.camposAlterados,
    instantaneo: linha.instantaneo,
  };
}

/**
 * Tira do instantaneo o que nao pode ser restaurado.
 *
 * Identidade e carimbos: restaurar nao deve devolver o `id` de outro registro
 * nem reescrever quando ele foi criado. `tenantId` e `siteId` saem pelo mesmo
 * motivo e por um mais grave -- restaurar atravessando empresa seria o pior
 * defeito possivel aqui, e a forma de garantir que nao acontece e o valor nao
 * existir no instantaneo.
 */
function semCamposDeIdentidade(linha: Record<string, unknown>): Record<string, unknown> {
  const fora = new Set<string>(FORA_DO_INSTANTANEO);
  return Object.fromEntries(Object.entries(linha).filter(([chave]) => !fora.has(chave)));
}

/**
 * Quais campos mudaram entre dois estados.
 *
 * Comparacao por JSON, e nao por identidade: os valores vem do banco e do
 * corpo da requisicao, entao um objeto igual pode ser outra instancia. Datas
 * entram como string pelo mesmo caminho.
 *
 * So considera as chaves PRESENTES no proximo estado: uma gravacao parcial
 * (PATCH) nao menciona o que nao muda, e tratar ausencia como alteracao
 * marcaria o registro inteiro a cada edicao de um campo.
 */
function camposQueMudaram(
  anterior: Record<string, unknown>,
  proximo: Record<string, unknown>,
): string[] {
  const mudaram: string[] = [];
  for (const [chave, valor] of Object.entries(proximo)) {
    if (JSON.stringify(valor) !== JSON.stringify(anterior[chave])) mudaram.push(chave);
  }
  return mudaram;
}

/**
 * Apaga o que passa do teto por registro.
 *
 * Guarda as `VERSOES_POR_REGISTRO` mais novas. Apagar pelas mais velhas, e
 * nao por prazo: o cliente que diz "volta como estava" quer as ultimas
 * alteracoes, e um prazo apagaria o historico de um registro que ninguem toca
 * ha meses -- justamente aquele em que a edicao de hoje foi acidente.
 */
async function podar(
  db: Database,
  siteId: string,
  entityType: string,
  entityId: string,
): Promise<void> {
  const excedentes = await db
    .select({ id: schema.contentVersions.id })
    .from(schema.contentVersions)
    .where(
      and(
        eq(schema.contentVersions.siteId, siteId),
        eq(schema.contentVersions.entityType, entityType),
        eq(schema.contentVersions.entityId, entityId),
      ),
    )
    .orderBy(asc(schema.contentVersions.createdAt))
    .offset(0);

  if (excedentes.length <= VERSOES_POR_REGISTRO) return;

  const aApagar = excedentes.slice(0, excedentes.length - VERSOES_POR_REGISTRO).map((l) => l.id);
  if (aApagar.length > 0) {
    await db.delete(schema.contentVersions).where(inArray(schema.contentVersions.id, aApagar));
  }
}

/**
 * Registra versao usando o que ja esta no contexto da requisicao.
 *
 * Empresa resolvida, usuario autenticado e origem padrao vem daqui, como em
 * `auditFromContext`. Existe para que o registro numa rota custe seis linhas
 * em vez de quinze -- e, sobretudo, para que as 25 rotas de conteudo fiquem
 * IGUAIS entre si. Variacao em codigo repetido e onde nasce a lacuna.
 */
export async function versionarDoContexto(
  c: ContextoDaRequisicao,
  input: {
    entityType: EntidadeVersionada;
    entityId: string;
    anterior: Record<string, unknown>;
    proximo?: Record<string, unknown>;
    /** Padrao `painel`: quem chama de outro caminho declara o seu. */
    origem?: OrigemDaAlteracao;
  },
): Promise<void> {
  const ctx = c.get('ctx');
  const tenant = c.get('tenant');
  const session = c.get('session');

  await registrarVersao({
    db: ctx.db,
    tenantId: tenant.tenantId,
    siteId: tenant.siteId,
    entityType: input.entityType,
    entityId: input.entityId,
    anterior: input.anterior,
    ...(input.proximo ? { proximo: input.proximo } : {}),
    ator: { userId: session?.user.id ?? null, email: session?.user.email ?? '' },
    origem: input.origem ?? 'painel',
  });
}

/** O minimo do contexto Hono que este auxiliar usa. */
interface ContextoDaRequisicao {
  get(chave: 'ctx'): { db: Database };
  get(chave: 'tenant'): { tenantId: string; siteId: string };
  get(chave: 'session'): { user: { id: string; email: string } } | undefined;
}

/**
 * Declara, no proprio codigo, uma escrita que NAO gera versao -- com o motivo.
 *
 * Nao faz nada em tempo de execucao. Existe para a varredura de cobertura
 * (`tests/unit/cobertura-do-historico.test.ts`) aceitar a excecao e, mais
 * importante, para que a excecao tenha de ser JUSTIFICADA por escrito no
 * lugar onde ela acontece.
 *
 * A alternativa seria uma lista de linhas isentas no teste. Uma lista assim
 * envelhece longe do codigo: a linha muda de numero, o motivo se perde, e um
 * ano depois ninguem sabe se aquilo era deliberado ou esquecimento.
 */
export function semVersao(motivo: string): void {
  void motivo;
}

/**
 * Apaga um registro e guarda a versao na MESMA transacao.
 *
 * ## Por que a exclusao precisa de transacao e a atualizacao nao
 *
 * Os dois modos de falhar sao diferentes em gravidade, e o remedio segue a
 * gravidade:
 *
 * - **Exclusao sem versao**: a linha ja nao existe e a versao era a unica
 *   copia. O conteudo do cliente se perde, e nada o traz de volta. Entao as
 *   duas escritas acontecem juntas ou nenhuma acontece.
 * - **Versao sem atualizacao**: o historico ganha uma entrada cujo
 *   instantaneo e igual ao estado atual -- uma linha a mais na tela, sem
 *   perda de nada. Envolver cada atualizacao numa transacao para evitar isso
 *   prenderia a conexao durante as chamadas externas que algumas rotas fazem,
 *   trocando um incomodo por um risco de disponibilidade.
 *
 * `apagar` recebe a transacao e deve devolver a linha INTEIRA
 * (`.returning()` sem recorte): e dela que sai o instantaneo, e um recorte
 * seria historico que nao restaura.
 */
export async function apagarComVersao<T extends Record<string, unknown>>(
  c: ContextoDaRequisicao,
  input: {
    entityType: EntidadeVersionada;
    entityId: string;
    apagar: (tx: Database) => Promise<T[]>;
    origem?: OrigemDaAlteracao;
  },
): Promise<T | undefined> {
  const ctx = c.get('ctx');
  const tenant = c.get('tenant');
  const session = c.get('session');

  return ctx.db.transaction(async (tx) => {
    const [linha] = await input.apagar(tx);
    if (!linha) return undefined;

    await registrarVersao({
      db: tx,
      tenantId: tenant.tenantId,
      siteId: tenant.siteId,
      entityType: input.entityType,
      entityId: input.entityId,
      anterior: linha,
      ator: { userId: session?.user.id ?? null, email: session?.user.email ?? '' },
      origem: input.origem ?? 'painel',
    });

    return linha;
  });
}
