import { asc, count, desc, eq, inArray, schema, type Database } from '@codeca/database';
import {
  AppError,
  TICKET_STATUSES,
  TICKET_STATUSES_ABERTOS,
  TICKET_STATUSES_COM_SUPORTE,
  atualizarTicketSchema,
  paginate,
  responderTicketSchema,
  ticketQuerySchema,
  uuidSchema,
  type TicketStatus,
} from '@codeca/shared';
import { Hono } from 'hono';
import { z } from 'zod';
import { noContent, ok, parseJsonBody, parseParams, parseQuery } from '../lib/http.js';
import { requirePlatform, sessionOf } from '../middleware/auth.js';
import type { AppBindings } from '../types.js';

/**
 * Atendimento dos chamados, no painel mestre.
 *
 * Aqui o filtro por empresa NAO existe -- e esse o ponto da tela: quem atende
 * precisa ver a fila inteira. O que protege e a capacidade
 * `platform:support:tickets`, exigida em toda rota, e o fato de a area
 * inteira viver atras do papel de administrador da plataforma.
 *
 * O contexto do chamado so aparece AQUI. Ele carrega plano, uso e o endereco
 * de quem abriu: util para atender, desnecessario de volta para o cliente,
 * que ja sabe quem e.
 */

const ticketParams = z.object({ ticketId: uuidSchema });

export function platformChamadosRoutes() {
  const app = new Hono<AppBindings>();

  app.get('/chamados', requirePlatform('platform:support:tickets'), async (c) => {
    const ctx = c.get('ctx');
    const consulta = parseQuery(c, ticketQuerySchema);

    /*
      `esperando_suporte` nao e uma situacao: e a fila de quem atende, as
      duas em que a bola esta deste lado. Existe porque o contador e a lista
      precisam concordar -- na primeira versao o numero dizia 3 e a lista
      trazia 4, incluindo um chamado que esperava o CLIENTE. Numero e lista
      discordando e o que faz alguem parar de confiar na fila.
    */
    const filtro =
      consulta.situacao === 'todos'
        ? undefined
        : consulta.situacao === 'abertos'
          ? inArray(schema.tickets.status, [...TICKET_STATUSES_ABERTOS])
          : consulta.situacao === 'esperando_suporte'
            ? inArray(schema.tickets.status, [...TICKET_STATUSES_COM_SUPORTE])
            : eq(schema.tickets.status, consulta.situacao);

    const [linhas, [total]] = await Promise.all([
      ctx.db
        .select({
          id: schema.tickets.id,
          numero: schema.tickets.numero,
          assunto: schema.tickets.assunto,
          categoria: schema.tickets.categoria,
          status: schema.tickets.status,
          prioridade: schema.tickets.prioridade,
          createdAt: schema.tickets.createdAt,
          updatedAt: schema.tickets.updatedAt,
          tenantId: schema.tickets.tenantId,
          empresa: schema.tenants.displayName,
        })
        .from(schema.tickets)
        .innerJoin(schema.tenants, eq(schema.tenants.id, schema.tickets.tenantId))
        .where(filtro)
        // Prioridade alta primeiro, depois o mais antigo: quem espera ha mais
        // tempo nao pode ficar no fim da fila por ter chegado antes.
        .orderBy(desc(schema.tickets.prioridade), asc(schema.tickets.createdAt))
        .limit(consulta.pageSize)
        .offset((consulta.page - 1) * consulta.pageSize),
      ctx.db.select({ value: count() }).from(schema.tickets).where(filtro),
    ]);

    return ok(c, {
      ...paginate(linhas, total?.value ?? 0, { page: consulta.page, pageSize: consulta.pageSize }),
      contagens: await contagensDaFila(ctx.db),
    });
  });

  /**
   * So os numeros, para o sinal na barra do painel mestre.
   *
   * Rota propria, e leve, porque ela e pedida em TODA tela da plataforma --
   * carregar a fila inteira para desenhar um numero seria pagar a lista a
   * cada navegacao.
   *
   * Declarada ANTES de `/chamados/:ticketId`: o Hono casa na ordem, e
   * "pendencias" cairia no parametro de identificador.
   */
  app.get('/chamados/pendencias', requirePlatform('platform:support:tickets'), async (c) => {
    const ctx = c.get('ctx');
    return ok(c, await contagensDaFila(ctx.db));
  });

  app.get('/chamados/:ticketId', requirePlatform('platform:support:tickets'), async (c) => {
    const ctx = c.get('ctx');
    const { ticketId } = parseParams(c, ticketParams);

    const [chamado] = await ctx.db
      .select({
        id: schema.tickets.id,
        numero: schema.tickets.numero,
        assunto: schema.tickets.assunto,
        categoria: schema.tickets.categoria,
        status: schema.tickets.status,
        prioridade: schema.tickets.prioridade,
        resumo: schema.tickets.resumo,
        contexto: schema.tickets.contexto,
        origemUrl: schema.tickets.origemUrl,
        createdAt: schema.tickets.createdAt,
        updatedAt: schema.tickets.updatedAt,
        resolvidoEm: schema.tickets.resolvidoEm,
        tenantId: schema.tickets.tenantId,
        empresa: schema.tenants.displayName,
      })
      .from(schema.tickets)
      .innerJoin(schema.tenants, eq(schema.tenants.id, schema.tickets.tenantId))
      .where(eq(schema.tickets.id, ticketId))
      .limit(1);
    if (!chamado) throw AppError.notFound('Chamado não encontrado.');

    const mensagens = await ctx.db
      .select({
        id: schema.ticketMessages.id,
        author: schema.ticketMessages.author,
        body: schema.ticketMessages.body,
        createdAt: schema.ticketMessages.createdAt,
      })
      .from(schema.ticketMessages)
      .where(eq(schema.ticketMessages.ticketId, ticketId))
      .orderBy(asc(schema.ticketMessages.createdAt));

    return ok(c, { ...chamado, mensagens });
  });

  app.post('/chamados/:ticketId/mensagens', requirePlatform('platform:support:tickets'), async (c) => {
    const ctx = c.get('ctx');
    const sessao = sessionOf(c);
    const { ticketId } = parseParams(c, ticketParams);
    const entrada = await parseJsonBody(c, responderTicketSchema);

    const [chamado] = await ctx.db
      .select({
        id: schema.tickets.id,
        tenantId: schema.tickets.tenantId,
        status: schema.tickets.status,
        primeira: schema.tickets.primeiraRespostaEm,
        conversaId: schema.tickets.conversaId,
      })
      .from(schema.tickets)
      .where(eq(schema.tickets.id, ticketId))
      .limit(1);
    if (!chamado) throw AppError.notFound('Chamado não encontrado.');

    await ctx.db.insert(schema.ticketMessages).values({
      ticketId,
      tenantId: chamado.tenantId,
      author: 'suporte',
      authorUserId: sessao.user.id,
      body: entrada.corpo,
      createdAt: ctx.now(),
    });

    /*
      A resposta volta para a CONVERSA do cliente, quando ela existe.

      E o ponto do atendimento em dois modos: quem pediu ajuda continua
      olhando o mesmo lugar onde perguntou, e nao precisa descobrir que a
      resposta foi parar noutra tela. A mensagem entra com autor `suporte`,
      que a tela identifica como gente -- nunca como o assistente.

      Falhar aqui nao pode derrubar a resposta: ela ja esta gravada no
      chamado, que e o registro oficial do atendimento.
    */
    if (chamado.conversaId) {
      await ctx.db
        .insert(schema.supportMessages)
        .values({
          conversaId: chamado.conversaId,
          tenantId: chamado.tenantId,
          autor: 'suporte',
          corpo: entrada.corpo,
          createdAt: ctx.now(),
        })
        .then(() =>
          ctx.db
            .update(schema.supportConversations)
            .set({ status: 'respondida', updatedAt: ctx.now() })
            .where(eq(schema.supportConversations.id, chamado.conversaId!)),
        )
        .catch((erro: unknown) => {
          console.error('[suporte] resposta não chegou à conversa:', erro);
        });
    }

    /*
      Responder passa a vez ao cliente -- e, na primeira vez, marca quando o
      atendimento comecou. `primeiraRespostaEm` so e escrito uma vez: e a
      medida de quanto alguem esperou pela PRIMEIRA resposta, nao pela ultima.
    */
    await ctx.db
      .update(schema.tickets)
      .set({
        status: 'aguardando_cliente',
        ...(chamado.primeira ? {} : { primeiraRespostaEm: ctx.now() }),
        updatedAt: ctx.now(),
      })
      .where(eq(schema.tickets.id, ticketId));

    return noContent(c);
  });

  app.patch('/chamados/:ticketId', requirePlatform('platform:support:tickets'), async (c) => {
    const ctx = c.get('ctx');
    const { ticketId } = parseParams(c, ticketParams);
    const entrada = await parseJsonBody(c, atualizarTicketSchema);

    const [chamado] = await ctx.db
      .select({ id: schema.tickets.id, status: schema.tickets.status, tenantId: schema.tickets.tenantId })
      .from(schema.tickets)
      .where(eq(schema.tickets.id, ticketId))
      .limit(1);
    if (!chamado) throw AppError.notFound('Chamado não encontrado.');

    const encerra = entrada.status === 'resolvido' || entrada.status === 'fechado';
    await ctx.db
      .update(schema.tickets)
      .set({
        ...(entrada.status ? { status: entrada.status } : {}),
        ...(entrada.prioridade ? { prioridade: entrada.prioridade } : {}),
        ...(entrada.categoria ? { categoria: entrada.categoria } : {}),
        ...(encerra ? { resolvidoEm: ctx.now() } : {}),
        updatedAt: ctx.now(),
      })
      .where(eq(schema.tickets.id, ticketId));

    // A mudanca de situacao entra na conversa: o cliente ve o que aconteceu
    // com o chamado dele sem precisar de outra tela.
    if (entrada.status && entrada.status !== chamado.status) {
      await ctx.db.insert(schema.ticketMessages).values({
        ticketId,
        tenantId: chamado.tenantId,
        author: 'sistema',
        body: `Situação alterada para "${entrada.status}" pelo suporte.`,
        createdAt: ctx.now(),
      });
    }

    return noContent(c);
  });

  return app;
}

/**
 * Quantos chamados ha em cada situacao.
 *
 * Vem com a lista, e nao numa rota propria, porque quem atende decide para
 * onde olhar JUNTO de olhar: numeros que chegam depois fazem a tela pular e
 * valem uma viagem a mais ao banco por nada.
 *
 * `esperandoSuporte` e a unica que nao e uma situacao: e a soma das duas em
 * que a bola esta deste lado. Um chamado `aguardando_cliente` nao entra, e e
 * esse o ponto -- a fila que importa para quem atende nao e "tudo que esta
 * aberto", e sim "o que esta parado comigo".
 */
export async function contagensDaFila(db: Database) {
  const linhas = await db
    .select({ status: schema.tickets.status, total: count() })
    .from(schema.tickets)
    .groupBy(schema.tickets.status);

  const porSituacao = Object.fromEntries(TICKET_STATUSES.map((s) => [s, 0])) as Record<
    TicketStatus,
    number
  >;
  let todos = 0;
  for (const linha of linhas) {
    porSituacao[linha.status] = linha.total;
    todos += linha.total;
  }

  return {
    ...porSituacao,
    todos,
    abertos: TICKET_STATUSES_ABERTOS.reduce((soma, s) => soma + porSituacao[s], 0),
    esperandoSuporte: TICKET_STATUSES_COM_SUPORTE.reduce((soma, s) => soma + porSituacao[s], 0),
  };
}

/** Quantos chamados esperam atendimento. Usado pelo resumo do painel mestre. */
export async function contarChamadosAbertos(db: Database): Promise<number> {
  const [linha] = await db
    .select({ value: count() })
    .from(schema.tickets)
    .where(inArray(schema.tickets.status, [...TICKET_STATUSES_ABERTOS]));
  return linha?.value ?? 0;
}
