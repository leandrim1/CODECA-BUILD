import { and, asc, eq, schema } from '@codeca/database';
import { comVagaDeConteudo } from '../lib/content-slot.js';
import { AppError, bannerInputSchema, uuidSchema } from '@codeca/shared';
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
  parseParams,
} from '../lib/http.js';
import { assertMediaBelongsToTenant, loadMediaByIds, type MediaRef } from '../lib/media-refs.js';
import {
  assertEditablePatch,
  assertEditableCreate,
  assertModuleEnabled,
  loadSiteModules,
} from '../lib/modules.js';
import { queueContentPublished } from '../lib/integration/outbound.js';
import { requireCapability } from '../middleware/auth.js';
import type { AppBindings } from '../types.js';

/**
 * Banners da abertura do site.
 *
 * Toda operacao confere que o modulo esta habilitado para este site: um site
 * cujo projeto nao tem banners nao ganha banners por alguem chamar a rota.
 */

const bannerParamSchema = z.object({ tenantId: uuidSchema, bannerId: uuidSchema });

type LinhaDeBanner = typeof schema.banners.$inferSelect;

/**
 * Anexa a imagem resolvida a cada banner.
 *
 * A linha guarda so `imageId`, e sem a URL a tela desenhava a moldura vazia
 * com o botao "Remover" ao lado -- porque o id esta la. O painel declarava
 * `image` no tipo e a rota nunca mandava: o TypeScript nao pega isso porque a
 * resposta e tipada a mao do lado do navegador.
 */
async function comImagem<T extends Pick<LinhaDeBanner, 'imageId'>>(
  db: Parameters<typeof loadMediaByIds>[0],
  tenantId: string,
  rows: T[],
): Promise<Array<T & { image: MediaRef | null }>> {
  const imagens = await loadMediaByIds(db, tenantId, rows.map((row) => row.imageId));
  return rows.map((row) => ({
    ...row,
    image: row.imageId ? imagens.get(row.imageId) ?? null : null,
  }));
}

export function bannerRoutes() {
  const app = new Hono<AppBindings>();

  app.get('/:tenantId/banners', requireCapability('content:read'), async (c) => {
    const ctx = c.get('ctx');
    const tenant = c.get('tenant');
    await assertModuleEnabled(ctx.db, tenant.siteId, 'banners');

    const rows = await ctx.db
      .select()
      .from(schema.banners)
      .where(eq(schema.banners.siteId, tenant.siteId))
      .orderBy(asc(schema.banners.sortOrder), asc(schema.banners.createdAt));

    return ok(c, { items: await comImagem(ctx.db, tenant.tenantId, rows) });
  });

  app.post('/:tenantId/banners', requireCapability('content:write'), async (c) => {
    const ctx = c.get('ctx');
    const tenant = c.get('tenant');
    await assertModuleEnabled(ctx.db, tenant.siteId, 'banners');

    const { data: input, raw } = await parseJsonBodyWithRaw(c, bannerInputSchema);
    await assertMediaBelongsToTenant(ctx.db, tenant.tenantId, [input.imageId]);

    const { overrides } = await loadSiteModules(ctx.db, tenant.siteId);
    assertEditableCreate('banners', raw, overrides);
    const row = await comVagaDeConteudo(ctx.db, tenant.tenantId, async (tx) => {
      const [criado] = await tx
        .insert(schema.banners)
        .values({ tenantId: tenant.tenantId, siteId: tenant.siteId, ...input })
        .returning();
      if (!criado) throw AppError.conflict('Não foi possível criar o banner.');
      return criado;
    });


    await auditFromContext(c, {
      action: AUDIT_ACTIONS.contentCreated,
      entityType: 'banner',
      entityId: row?.id ?? '',
      metadata: { title: input.title },
    });

    await queueContentPublished(ctx, {
      tenantId: tenant.tenantId,
      siteId: tenant.siteId,
      moduleKey: 'banners',
      action: 'created',
      entityId: row?.id ?? null,
    });

    return created(c, { banner: row ? (await comImagem(ctx.db, tenant.tenantId, [row]))[0]! : null });
  });

  app.patch('/:tenantId/banners/:bannerId', requireCapability('content:write'), async (c) => {
    const ctx = c.get('ctx');
    const tenant = c.get('tenant');
    const { bannerId } = parseParams(c, bannerParamSchema);
    await assertModuleEnabled(ctx.db, tenant.siteId, 'banners');

    const [atual] = await ctx.db
      .select()
      .from(schema.banners)
      .where(and(eq(schema.banners.id, bannerId), eq(schema.banners.siteId, tenant.siteId)));
    if (!atual) throw AppError.notFound('Banner não encontrado.');

    const input = await parseJsonBody(c, bannerInputSchema);
    await assertMediaBelongsToTenant(ctx.db, tenant.tenantId, [input.imageId]);

    /**
     * A mesma via das outras colecoes: `assertEditablePatch`.
     *
     * A versao anterior usava `assertEditableChanges`, que compara os dois
     * objetos **inteiros**. De um lado vinha a linha do banco, com `id`,
     * `tenantId`, `siteId`, `createdAt` e `updatedAt`; do outro, so os
     * campos de conteudo validados. Cada coluna de sistema aparecia como
     * alterada e era recusada -- o que quebrava **toda** edicao de banner.
     *
     * `assertEditablePatch` restringe a comparacao as chaves enviadas e
     * ainda normaliza `Date` contra texto, que e o caso de `startsAt` e
     * `endsAt`. Banners era a unica colecao fora desse caminho; agora nao e.
     */
    const { overrides } = await loadSiteModules(ctx.db, tenant.siteId);
    const alterados = assertEditablePatch(
      'banners',
      atual as unknown as Record<string, unknown>,
      input as unknown as Record<string, unknown>,
      overrides,
    );

    // O historico guarda o estado ANTERIOR; `atual` foi lido acima.
    await versionarDoContexto(c, {
      entityType: 'banner',
      entityId: bannerId,
      anterior: atual as unknown as Record<string, unknown>,
      proximo: input as Record<string, unknown>,
    });

    const [row] = await ctx.db
      .update(schema.banners)
      .set({ ...input, updatedAt: ctx.now() })
      .where(eq(schema.banners.id, bannerId))
      .returning();

    await auditFromContext(c, {
      action: AUDIT_ACTIONS.contentUpdated,
      entityType: 'banner',
      entityId: bannerId,
      metadata: { changed: alterados },
    });

    await queueContentPublished(ctx, {
      tenantId: tenant.tenantId,
      siteId: tenant.siteId,
      moduleKey: 'banners',
      action: 'updated',
      entityId: bannerId,
    });

    return ok(c, { banner: row ? (await comImagem(ctx.db, tenant.tenantId, [row]))[0]! : null });
  });

  app.delete('/:tenantId/banners/:bannerId', requireCapability('content:write'), async (c) => {
    const ctx = c.get('ctx');
    const tenant = c.get('tenant');
    const { bannerId } = parseParams(c, bannerParamSchema);
    await assertModuleEnabled(ctx.db, tenant.siteId, 'banners');

    // `.returning()` inteiro: na exclusao a versao e a unica copia que resta.
    const removido = await apagarComVersao(c, {
      entityType: 'banner',
      entityId: bannerId,
      apagar: (tx) =>
        tx
          .delete(schema.banners)
          .where(and(eq(schema.banners.id, bannerId), eq(schema.banners.siteId, tenant.siteId)))
          .returning(),
    });
    if (!removido) throw AppError.notFound('Banner não encontrado.');

    await queueContentPublished(ctx, {
      tenantId: tenant.tenantId,
      siteId: tenant.siteId,
      moduleKey: 'banners',
      action: 'removed',
      entityId: bannerId,
    });

    await auditFromContext(c, {
      action: AUDIT_ACTIONS.contentDeleted,
      entityType: 'banner',
      entityId: bannerId,
      metadata: {},
    });

    return noContent(c);
  });

  return app;
}
