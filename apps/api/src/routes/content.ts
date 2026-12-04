import { and, asc, desc, eq, ilike, inArray, schema, sql, type Database } from '@codeca/database';
import { comVagaDeConteudo } from '../lib/content-slot.js';
import {
  AppError,
  contentQuerySchema,
  faqInputSchema,
  paginate,
  reorderSchema,
  serviceInputSchema,
  serviceUpdateSchema,
  slugify,
  teamMemberInputSchema,
  testimonialInputSchema,
  uuidSchema,
} from '@codeca/shared';
import { Hono } from 'hono';
import { z } from 'zod';
import { AUDIT_ACTIONS } from '../lib/audit.js';
import { auditFromContext } from '../lib/audit-context.js';
import { apagarComVersao, versionarDoContexto } from '../lib/versoes-de-conteudo.js';
import {
  created,
  noContent,
  ok,
  parseJsonBody,
  parseJsonBodyWithRaw,
  parseJsonPatchWithRaw,
  parseParams,
  parseQuery,
} from '../lib/http.js';
import { assertMediaBelongsToTenant, loadMediaByIds } from '../lib/media-refs.js';
import { buildUniqueSlug } from '../lib/slugs.js';
import { requireCapability } from '../middleware/auth.js';
import {
  loadSiteModules,
  assertEditablePatch, assertModuleEnabled, lerAlteracao, lerCriacao } from '../lib/modules.js';
import {
  queueContentPublished,
  visibilityChanged,
} from '../lib/integration/outbound.js';
import { mergeCustomFields } from '../lib/custom-fields.js';
import { requireModule } from '../middleware/modules.js';
import type { AppBindings } from '../types.js';

/**
 * Servicos, depoimentos, equipe e perguntas frequentes.
 *
 * Depoimento so pode ser publicado com a declaracao de autorizacao do autor --
 * regra garantida pelo schema de validacao e conferida outra vez aqui.
 */

export function contentRoutes() {
  const app = new Hono<AppBindings>();

  // Os quatro sao modulos do registro: o site do cliente so recebe o que foi
  // habilitado para aquele projeto. Depoimentos, equipe e perguntas eram a
  // excecao -- valiam para todo site, sem rota publica nem tipo no SDK, e o
  // cliente editava conteudo que nenhum site conseguia ler.
  app.use('/:tenantId/services', requireModule('servicos'));
  app.use('/:tenantId/services/*', requireModule('servicos'));
  app.use('/:tenantId/testimonials', requireModule('depoimentos'));
  app.use('/:tenantId/testimonials/*', requireModule('depoimentos'));
  app.use('/:tenantId/team', requireModule('equipe'));
  app.use('/:tenantId/team/*', requireModule('equipe'));
  app.use('/:tenantId/faqs', requireModule('faq'));
  app.use('/:tenantId/faqs/*', requireModule('faq'));

  // ----------------------------------------------------------- servicos
  app.get('/:tenantId/services', requireCapability('content:read'), async (c) => {
    const ctx = c.get('ctx');
    const tenant = c.get('tenant');
    const query = parseQuery(c, contentQuerySchema);

    const conditions = [eq(schema.services.tenantId, tenant.tenantId)];
    if (query.search) conditions.push(ilike(schema.services.title, `%${query.search}%`));
    if (query.publicationStatus) {
      conditions.push(eq(schema.services.publicationStatus, query.publicationStatus));
    }
    const where = and(...conditions);

    const rows = await ctx.db
      .select()
      .from(schema.services)
      .where(where)
      .orderBy(asc(schema.services.sortOrder), asc(schema.services.title))
      .limit(query.pageSize)
      .offset((query.page - 1) * query.pageSize);

    const [totals] = await ctx.db
      .select({ total: sql<number>`cast(count(*) as int)` })
      .from(schema.services)
      .where(where);

    const images = await loadMediaByIds(ctx.db, tenant.tenantId, rows.map((r) => r.imageId));

    return ok(
      c,
      paginate(
        rows.map((row) => ({ ...row, image: row.imageId ? images.get(row.imageId) ?? null : null })),
        totals?.total ?? 0,
        query,
      ),
    );
  });

  app.post('/:tenantId/services', requireCapability('content:write'), async (c) => {
    const ctx = c.get('ctx');
    const tenant = c.get('tenant');
    const { data: input, raw } = await parseJsonBodyWithRaw(c, serviceInputSchema);

    const personalizados = await lerCriacao(ctx.db, tenant.siteId, 'servicos', raw);
    await assertMediaBelongsToTenant(ctx.db, tenant.tenantId, [input.imageId]);

    const slug = await buildUniqueSlug(ctx.db, 'services', {
      tenantId: tenant.tenantId,
      desired: input.slug ?? input.title,
    });

    const row = await comVagaDeConteudo(ctx.db, tenant.tenantId, async (tx) => {
      const [criado] = await tx
        .insert(schema.services)
        .values({
          customFields: personalizados ?? {},
          tenantId: tenant.tenantId,
          siteId: tenant.siteId,
          slug,
          title: input.title,
          summary: input.summary,
          description: input.description,
          icon: input.icon,
          imageId: input.imageId,
          highlights: input.highlights,
          publicationStatus: input.publicationStatus,
          sortOrder: input.sortOrder,
          seoTitle: input.seoTitle,
          seoDescription: input.seoDescription,
        })
        .returning();
      if (!criado) throw AppError.conflict('Não foi possível criar o serviço.');
      return criado;
    });


    await auditFromContext(c, {
      action: AUDIT_ACTIONS.contentCreated,
      entityType: 'service',
      entityId: row?.id ?? '',
      metadata: { title: input.title },
    });

    if (row && visibilityChanged(null, row.publicationStatus)) {
      await queueContentPublished(ctx, {
        tenantId: tenant.tenantId,
        siteId: tenant.siteId,
        moduleKey: 'servicos',
        action: 'created',
        entityId: row.id,
        slug: row.slug,
      });
    }

    return created(c, { service: row ?? null });
  });

  app.patch('/:tenantId/services/:serviceId', requireCapability('content:write'), async (c) => {
    const ctx = c.get('ctx');
    const tenant = c.get('tenant');
    const { serviceId } = parseParams(c, z.object({ tenantId: uuidSchema, serviceId: uuidSchema }));
    const { data: input, raw } = await parseJsonPatchWithRaw(c, serviceUpdateSchema);

    const [atual] = await ctx.db
      .select()
      .from(schema.services)
      .where(and(eq(schema.services.id, serviceId), eq(schema.services.tenantId, tenant.tenantId)));
    if (!atual) throw AppError.notFound('Serviço não encontrado.');

    const personalizados = await lerAlteracao(
      ctx.db,
      tenant.siteId,
      'servicos',
      raw,
      input as Record<string, unknown>,
      atual,
    );

    await assertMediaBelongsToTenant(ctx.db, tenant.tenantId, [input.imageId ?? null]);

    const updates: Record<string, unknown> = { updatedAt: ctx.now() };
    if (personalizados !== undefined) {
      updates.customFields = mergeCustomFields(atual.customFields, personalizados);
    }
    for (const key of [
      'title','summary','description','icon','imageId','highlights','publicationStatus','sortOrder',
      'seoTitle','seoDescription',
    ] as const) {
      if (input[key] !== undefined) updates[key] = input[key];
    }
    if (input.slug !== undefined) {
      updates.slug = await buildUniqueSlug(ctx.db, 'services', {
        tenantId: tenant.tenantId,
        desired: slugify(input.slug),
        excludeId: serviceId,
      });
    }

    // O historico guarda o estado ANTERIOR; `atual` foi lido acima.
    await versionarDoContexto(c, {
      entityType: 'service',
      entityId: serviceId,
      anterior: atual as unknown as Record<string, unknown>,
      proximo: input as Record<string, unknown>,
    });

    const [row] = await ctx.db
      .update(schema.services)
      .set(updates)
      .where(and(eq(schema.services.id, serviceId), eq(schema.services.tenantId, tenant.tenantId)))
      .returning();
    if (!row) throw AppError.notFound('Serviço não encontrado.');

    await auditFromContext(c, {
      action: AUDIT_ACTIONS.contentUpdated,
      entityType: 'service',
      entityId: serviceId,
      metadata: {},
    });

    if (visibilityChanged(atual.publicationStatus, row.publicationStatus)) {
      await queueContentPublished(ctx, {
        tenantId: tenant.tenantId,
        siteId: tenant.siteId,
        moduleKey: 'servicos',
        action: 'updated',
        entityId: serviceId,
        slug: row.slug,
      });
    }

    return ok(c, { service: row });
  });

  app.delete('/:tenantId/services/:serviceId', requireCapability('content:delete'), async (c) => {
    const ctx = c.get('ctx');
    const tenant = c.get('tenant');
    const { serviceId } = parseParams(c, z.object({ tenantId: uuidSchema, serviceId: uuidSchema }));

    /*
      `.returning()` INTEIRO, e nao tres colunas.

      Na exclusao a versao e a unica copia que resta: um recorte seria
      historico que nao restaura. As duas escritas acontecem na mesma
      transacao -- se a versao falhasse depois de a linha sair, o conteudo se
      perderia sem registro.
    */
    const apagado = await apagarComVersao(c, {
      entityType: 'service',
      entityId: serviceId,
      apagar: (tx) =>
        tx
          .delete(schema.services)
          .where(and(eq(schema.services.id, serviceId), eq(schema.services.tenantId, tenant.tenantId)))
          .returning(),
    });
    if (!apagado) throw AppError.notFound('Serviço não encontrado.');

    if (visibilityChanged(apagado.publicationStatus, null)) {
      await queueContentPublished(ctx, {
        tenantId: tenant.tenantId,
        siteId: tenant.siteId,
        moduleKey: 'servicos',
        action: 'removed',
        entityId: serviceId,
        slug: apagado.slug,
      });
    }

    await auditFromContext(c, {
      action: AUDIT_ACTIONS.contentDeleted,
      entityType: 'service',
      entityId: serviceId,
      metadata: {},
    });

    return noContent(c);
  });

  // -------------------------------------------------------- depoimentos
  app.get('/:tenantId/testimonials', requireCapability('content:read'), async (c) => {
    const ctx = c.get('ctx');
    const tenant = c.get('tenant');
    const query = parseQuery(c, contentQuerySchema);

    const conditions = [eq(schema.testimonials.tenantId, tenant.tenantId)];
    if (query.publicationStatus) {
      conditions.push(eq(schema.testimonials.publicationStatus, query.publicationStatus));
    }
    if (query.search) conditions.push(ilike(schema.testimonials.authorName, `%${query.search}%`));
    const where = and(...conditions);

    const rows = await ctx.db
      .select()
      .from(schema.testimonials)
      .where(where)
      .orderBy(asc(schema.testimonials.sortOrder), desc(schema.testimonials.createdAt))
      .limit(query.pageSize)
      .offset((query.page - 1) * query.pageSize);

    const [totals] = await ctx.db
      .select({ total: sql<number>`cast(count(*) as int)` })
      .from(schema.testimonials)
      .where(where);

    const photos = await loadMediaByIds(ctx.db, tenant.tenantId, rows.map((r) => r.photoId));

    return ok(
      c,
      paginate(
        rows.map((row) => ({ ...row, photo: row.photoId ? photos.get(row.photoId) ?? null : null })),
        totals?.total ?? 0,
        query,
      ),
    );
  });

  app.post('/:tenantId/testimonials', requireCapability('content:write'), async (c) => {
    const ctx = c.get('ctx');
    const tenant = c.get('tenant');
    const { data: input, raw } = await parseJsonBodyWithRaw(c, testimonialInputSchema);
    const personalizados = await lerCriacao(ctx.db, tenant.siteId, 'depoimentos', raw);
    await assertMediaBelongsToTenant(ctx.db, tenant.tenantId, [input.photoId]);
    await assertProjectBelongsToTenant(ctx.db, tenant.tenantId, input.relatedProjectId);

    const row = await comVagaDeConteudo(ctx.db, tenant.tenantId, async (tx) => {
      const [criado] = await tx
        .insert(schema.testimonials)
        .values({
          tenantId: tenant.tenantId,
          siteId: tenant.siteId,
          customFields: personalizados ?? {},
          ...input,
        })
        .returning();
      if (!criado) throw AppError.conflict('Não foi possível criar o depoimento.');
      return criado;
    });


    await auditFromContext(c, {
      action: AUDIT_ACTIONS.contentCreated,
      entityType: 'testimonial',
      entityId: row?.id ?? '',
      metadata: { authorName: input.authorName, authorized: input.authorizationConfirmed },
    });

    return created(c, { testimonial: row ?? null });
  });

  app.patch('/:tenantId/testimonials/:testimonialId', requireCapability('content:write'), async (c) => {
    const ctx = c.get('ctx');
    const tenant = c.get('tenant');
    const { testimonialId } = parseParams(c, z.object({ tenantId: uuidSchema, testimonialId: uuidSchema }));
    const { data: input, raw } = await parseJsonBodyWithRaw(c, testimonialInputSchema);

    const [atual] = await ctx.db
      .select()
      .from(schema.testimonials)
      .where(
        and(eq(schema.testimonials.id, testimonialId), eq(schema.testimonials.tenantId, tenant.tenantId)),
      );
    if (!atual) throw AppError.notFound('Depoimento não encontrado.');

    const personalizados = await lerAlteracao(
      ctx.db,
      tenant.siteId,
      'depoimentos',
      raw,
      input as Record<string, unknown>,
      atual,
    );

    await assertMediaBelongsToTenant(ctx.db, tenant.tenantId, [input.photoId]);
    await assertProjectBelongsToTenant(ctx.db, tenant.tenantId, input.relatedProjectId);

    // O historico guarda o estado ANTERIOR; `atual` foi lido acima.
    await versionarDoContexto(c, {
      entityType: 'testimonial',
      entityId: testimonialId,
      anterior: atual as unknown as Record<string, unknown>,
      proximo: input as Record<string, unknown>,
    });

    const [row] = await ctx.db
      .update(schema.testimonials)
      .set({
        ...input,
        ...(personalizados !== undefined
          ? { customFields: mergeCustomFields(atual.customFields, personalizados) }
          : {}),
        updatedAt: ctx.now(),
      })
      .where(
        and(eq(schema.testimonials.id, testimonialId), eq(schema.testimonials.tenantId, tenant.tenantId)),
      )
      .returning();
    if (!row) throw AppError.notFound('Depoimento não encontrado.');

    await auditFromContext(c, {
      action: AUDIT_ACTIONS.contentUpdated,
      entityType: 'testimonial',
      entityId: testimonialId,
      metadata: { authorized: input.authorizationConfirmed },
    });

    return ok(c, { testimonial: row });
  });

  app.delete('/:tenantId/testimonials/:testimonialId', requireCapability('content:delete'), async (c) => {
    const ctx = c.get('ctx');
    const tenant = c.get('tenant');
    const { testimonialId } = parseParams(c, z.object({ tenantId: uuidSchema, testimonialId: uuidSchema }));

    const apagado = await apagarComVersao(c, {
      entityType: 'testimonial',
      entityId: testimonialId,
      apagar: (tx) =>
        tx
          .delete(schema.testimonials)
          .where(
            and(
              eq(schema.testimonials.id, testimonialId),
              eq(schema.testimonials.tenantId, tenant.tenantId),
            ),
          )
          .returning(),
    });
    if (!apagado) throw AppError.notFound('Depoimento não encontrado.');

    return noContent(c);
  });

  // ------------------------------------------------------------- equipe
  app.get('/:tenantId/team', requireCapability('content:read'), async (c) => {
    const ctx = c.get('ctx');
    const tenant = c.get('tenant');

    const rows = await ctx.db
      .select()
      .from(schema.teamMembers)
      .where(eq(schema.teamMembers.tenantId, tenant.tenantId))
      .orderBy(asc(schema.teamMembers.sortOrder), asc(schema.teamMembers.name));

    const photos = await loadMediaByIds(ctx.db, tenant.tenantId, rows.map((r) => r.photoId));

    return ok(c, {
      members: rows.map((row) => ({ ...row, photo: row.photoId ? photos.get(row.photoId) ?? null : null })),
    });
  });

  app.post('/:tenantId/team', requireCapability('content:write'), async (c) => {
    const ctx = c.get('ctx');
    const tenant = c.get('tenant');
    const { data: input, raw } = await parseJsonBodyWithRaw(c, teamMemberInputSchema);
    const personalizados = await lerCriacao(ctx.db, tenant.siteId, 'equipe', raw);
    await assertMediaBelongsToTenant(ctx.db, tenant.tenantId, [input.photoId]);

    const row = await comVagaDeConteudo(ctx.db, tenant.tenantId, async (tx) => {
      const [criado] = await tx
        .insert(schema.teamMembers)
        .values({
          tenantId: tenant.tenantId,
          siteId: tenant.siteId,
          customFields: personalizados ?? {},
          ...input,
        })
        .returning();
      if (!criado) throw AppError.conflict('Não foi possível criar o profissional.');
      return criado;
    });


    return created(c, { member: row ?? null });
  });

  app.patch('/:tenantId/team/:memberId', requireCapability('content:write'), async (c) => {
    const ctx = c.get('ctx');
    const tenant = c.get('tenant');
    const { memberId } = parseParams(c, z.object({ tenantId: uuidSchema, memberId: uuidSchema }));
    const { data: input, raw } = await parseJsonBodyWithRaw(c, teamMemberInputSchema);

    const [atual] = await ctx.db
      .select()
      .from(schema.teamMembers)
      .where(and(eq(schema.teamMembers.id, memberId), eq(schema.teamMembers.tenantId, tenant.tenantId)));
    if (!atual) throw AppError.notFound('Integrante não encontrado.');

    const personalizados = await lerAlteracao(
      ctx.db,
      tenant.siteId,
      'equipe',
      raw,
      input as Record<string, unknown>,
      atual,
    );

    await assertMediaBelongsToTenant(ctx.db, tenant.tenantId, [input.photoId]);

    // O historico guarda o estado ANTERIOR; `atual` foi lido acima.
    await versionarDoContexto(c, {
      entityType: 'team_member',
      entityId: memberId,
      anterior: atual as unknown as Record<string, unknown>,
      proximo: input as Record<string, unknown>,
    });

    const [row] = await ctx.db
      .update(schema.teamMembers)
      .set({
        ...input,
        ...(personalizados !== undefined
          ? { customFields: mergeCustomFields(atual.customFields, personalizados) }
          : {}),
        updatedAt: ctx.now(),
      })
      .where(and(eq(schema.teamMembers.id, memberId), eq(schema.teamMembers.tenantId, tenant.tenantId)))
      .returning();
    if (!row) throw AppError.notFound('Integrante não encontrado.');

    return ok(c, { member: row });
  });

  app.delete('/:tenantId/team/:memberId', requireCapability('content:delete'), async (c) => {
    const ctx = c.get('ctx');
    const tenant = c.get('tenant');
    const { memberId } = parseParams(c, z.object({ tenantId: uuidSchema, memberId: uuidSchema }));

    const apagado = await apagarComVersao(c, {
      entityType: 'team_member',
      entityId: memberId,
      apagar: (tx) =>
        tx
          .delete(schema.teamMembers)
          .where(
            and(eq(schema.teamMembers.id, memberId), eq(schema.teamMembers.tenantId, tenant.tenantId)),
          )
          .returning(),
    });
    if (!apagado) throw AppError.notFound('Integrante não encontrado.');

    return noContent(c);
  });

  // ------------------------------------------------ perguntas frequentes
  app.get('/:tenantId/faqs', requireCapability('content:read'), async (c) => {
    const ctx = c.get('ctx');
    const tenant = c.get('tenant');
    const rows = await ctx.db
      .select()
      .from(schema.faqs)
      .where(eq(schema.faqs.tenantId, tenant.tenantId))
      .orderBy(asc(schema.faqs.sortOrder), asc(schema.faqs.createdAt));
    return ok(c, { faqs: rows });
  });

  app.post('/:tenantId/faqs', requireCapability('content:write'), async (c) => {
    const ctx = c.get('ctx');
    const tenant = c.get('tenant');
    const input = await parseJsonBody(c, faqInputSchema);
    const row = await comVagaDeConteudo(ctx.db, tenant.tenantId, async (tx) => {
      const [criado] = await tx
        .insert(schema.faqs)
        .values({ tenantId: tenant.tenantId, siteId: tenant.siteId, ...input })
        .returning();
      if (!criado) throw AppError.conflict('Não foi possível criar a pergunta.');
      return criado;
    });

    return created(c, { faq: row ?? null });
  });

  app.patch('/:tenantId/faqs/:faqId', requireCapability('content:write'), async (c) => {
    const ctx = c.get('ctx');
    const tenant = c.get('tenant');
    const { faqId } = parseParams(c, z.object({ tenantId: uuidSchema, faqId: uuidSchema }));
    const input = await parseJsonBody(c, faqInputSchema);

    const [atual] = await ctx.db
      .select()
      .from(schema.faqs)
      .where(and(eq(schema.faqs.id, faqId), eq(schema.faqs.tenantId, tenant.tenantId)));
    if (!atual) throw AppError.notFound('Pergunta não encontrada.');

    /**
     * A unica colecao que escrevia sem passar pela politica de campos.
     *
     * Hoje o modulo `faq` nao tem campo travado, entao isto nao muda nada na
     * pratica -- e justamente por isso valia corrigir agora: no dia em que a
     * CODECA IA travar um campo de FAQ, a trava vai valer sozinha, em vez de
     * falhar em silencio porque esta rota foi a esquecida.
     */
    const { overrides } = await loadSiteModules(ctx.db, tenant.siteId);
    assertEditablePatch(
      'faq',
      atual as unknown as Record<string, unknown>,
      input as unknown as Record<string, unknown>,
      overrides,
    );

    // O historico guarda o estado ANTERIOR; `atual` foi lido acima.
    await versionarDoContexto(c, {
      entityType: 'faq',
      entityId: faqId,
      anterior: atual as unknown as Record<string, unknown>,
      proximo: input as Record<string, unknown>,
    });

    const [row] = await ctx.db
      .update(schema.faqs)
      .set({ ...input, updatedAt: ctx.now() })
      .where(and(eq(schema.faqs.id, faqId), eq(schema.faqs.tenantId, tenant.tenantId)))
      .returning();
    if (!row) throw AppError.notFound('Pergunta não encontrada.');

    return ok(c, { faq: row });
  });

  app.delete('/:tenantId/faqs/:faqId', requireCapability('content:delete'), async (c) => {
    const ctx = c.get('ctx');
    const tenant = c.get('tenant');
    const { faqId } = parseParams(c, z.object({ tenantId: uuidSchema, faqId: uuidSchema }));

    const apagado = await apagarComVersao(c, {
      entityType: 'faq',
      entityId: faqId,
      apagar: (tx) =>
        tx
          .delete(schema.faqs)
          .where(and(eq(schema.faqs.id, faqId), eq(schema.faqs.tenantId, tenant.tenantId)))
          .returning(),
    });
    if (!apagado) throw AppError.notFound('Pergunta não encontrada.');

    return noContent(c);
  });

  // ------------------------------------------------------- reordenacao
  app.post('/:tenantId/content/:entity/reorder', requireCapability('content:write'), async (c) => {
    const ctx = c.get('ctx');
    const tenant = c.get('tenant');
    const { entity } = parseParams(
      c,
      z.object({ tenantId: uuidSchema, entity: z.enum(['services', 'testimonials', 'team', 'faqs']) }),
    );
    const input = await parseJsonBody(c, reorderSchema);

    // Esta rota atende quatro entidades, entao a verificacao de modulo nao
    // cabe no middleware: so a de servicos tem modulo no registro.
    if (entity === 'services') {
      await assertModuleEnabled(ctx.db, tenant.siteId, 'servicos');
    }

    const table =
      entity === 'services'
        ? schema.services
        : entity === 'testimonials'
          ? schema.testimonials
          : entity === 'team'
            ? schema.teamMembers
            : schema.faqs;

    const rows = await ctx.db
      .select({ id: table.id })
      .from(table)
      .where(and(eq(table.tenantId, tenant.tenantId), inArray(table.id, input.ids)));
    if (rows.length !== input.ids.length) {
      throw AppError.notFound('Um ou mais registros informados não pertencem a esta empresa.');
    }

    await ctx.db.transaction(async (tx) => {
      for (const [index, id] of input.ids.entries()) {
        await tx
          .update(table)
          .set({ sortOrder: index, updatedAt: ctx.now() })
          .where(and(eq(table.id, id), eq(table.tenantId, tenant.tenantId)));
      }
    });

    return ok(c, { reordered: input.ids.length });
  });

  return app;
}

/** Garante que um projeto relacionado pertence a mesma empresa. */
async function assertProjectBelongsToTenant(
  db: Database,
  tenantId: string,
  projectId: string | null,
): Promise<void> {
  if (!projectId) return;
  const [row] = await db
    .select({ id: schema.projects.id })
    .from(schema.projects)
    .where(and(eq(schema.projects.id, projectId), eq(schema.projects.tenantId, tenantId)));
  if (!row) throw AppError.notFound('Obra relacionada não encontrada.');
}
