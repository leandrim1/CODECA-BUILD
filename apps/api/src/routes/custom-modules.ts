import { and, asc, desc, eq, ilike, schema, sql } from '@codeca/database';
import { comVagaDeConteudo } from '../lib/content-slot.js';
import {
  AppError,
  MAX_CUSTOM_FIELDS_PER_MODULE,
  MAX_CUSTOM_MODULES_PER_SITE,
  contentQuerySchema,
  customDocumentInputSchema,
  customFieldDefinitionSchema,
  customModuleInputSchema,
  customModuleUpdateSchema,
  customRecordInputSchema,
  customRecordUpdateSchema,
  paginate,
  uuidSchema,
} from '@codeca/shared';
import { Hono, type Context } from 'hono';
import { z } from 'zod';
import { AUDIT_ACTIONS } from '../lib/audit.js';
import { auditFromContext } from '../lib/audit-context.js';
import {
  created,
  noContent,
  ok,
  parseJsonBody,
  parseJsonBodyWithRaw,
  parseJsonPatch,
  parseJsonPatchWithRaw,
  parseParams,
  parseQuery,
} from '../lib/http.js';
import { toPublicCustomRecord } from '../lib/integration/public-view.js';
import { apagarComVersao, versionarDoContexto } from '../lib/versoes-de-conteudo.js';
import {
  alterarTipoDeConteudo,
  criarTipoDeConteudo,
  definirCamposDoModulo,
  removerTipoDeConteudo,
} from '../lib/tipos-de-conteudo.js';
import {
  assertCustomModule,
  loadCustomModules,
  toCustomModuleView,
  mergeRecordData,
  parseRecordData,
  uniqueRecordSlug,
} from '../lib/custom-modules.js';
import { queueContentPublished, visibilityChanged } from '../lib/integration/outbound.js';
import { requireCapability } from '../middleware/auth.js';
import type { AppBindings } from '../types.js';

/**
 * Conteudo dos modulos criados para o site.
 *
 * Uma rota generica para todos eles, em vez de uma por modulo: a existencia do
 * modulo e dado, entao nao ha como escrever a rota antes de o modulo existir.
 * O que seria tipado em cada CRUD -- quais campos, de que tipo, obrigatorios
 * ou nao -- vem das definicoes e e conferido em tempo de execucao por
 * `parseRecordData`.
 *
 * As garantias que isso **nao** abre mao de:
 *
 * - **Isolamento**: a chave estrangeira composta `(site_id, tenant_id)` e a
 *   mesma de todo conteudo. Nao e a aplicacao que garante, e o banco.
 * - **Politica de campos**: vale igual, porque as definicoes sao as mesmas da
 *   etapa F e `policyKey` nao distingue a origem do modulo.
 * - **Plano e suspensao**: a rota entra em `tenantScoped`, entao herda
 *   `requirePanelPlan` e `enforceSuspension` sem nada a mais.
 * - **Chave desconhecida**: recusada pelo nome, nao aceita em silencio.
 */

const paramsModulo = z.object({ tenantId: uuidSchema, moduleKey: z.string().trim().min(1) });
const paramsRegistro = paramsModulo.extend({ recordId: uuidSchema });

/** O registro como o painel o recebe. Sem colunas internas. */
function paraPainel(row: typeof schema.customRecords.$inferSelect) {
  return {
    id: row.id,
    moduleKey: row.moduleKey,
    title: row.title,
    slug: row.slug,
    data: row.data,
    publicationStatus: row.publicationStatus,
    featured: row.featured,
    sortOrder: row.sortOrder,
    publishedAt: row.publishedAt,
    createdAt: row.createdAt,
    updatedAt: row.updatedAt,
  };
}

export function customModuleRoutes() {
  const app = new Hono<AppBindings>();

  /**
   * Os modulos deste site, para o painel montar o menu.
   *
   * Duplica o que `GET /modules` ja devolve, de proposito: o menu vem de la,
   * mas uma tela aberta por URL direta precisa descobrir o modulo sem carregar
   * a moldura inteira.
   */
  app.get('/:tenantId/custom-modules', requireCapability('content:read'), async (c) => {
    const ctx = c.get('ctx');
    const tenant = c.get('tenant');
    const state = await loadCustomModules(ctx.db, tenant.siteId);
    return ok(c, {
      items: state.modules
        .filter((modulo) => modulo.enabled)
        .map((modulo) => ({
          key: modulo.key,
          name: modulo.name,
          description: modulo.description,
          kind: modulo.kind,
          icon: modulo.icon,
        })),
    });
  });

  /**
   * A previa de um registro: EXATAMENTE o que a API publica vai servir.
   *
   * ## Por que ela devolve isto, e nao uma renderizacao do site
   *
   * A CODECA Build nao renderiza o site do cliente -- o site e codigo dele,
   * hospedado fora. Uma janela mostrando "o site com a alteracao" nao e algo
   * que esta plataforma possa produzir sozinha: dependeria de o site aderir a
   * um modo de previa. O que ela PODE responder, e com certeza, e a pergunta
   * que de fato importa antes de publicar: **o que o meu site vai receber?**
   *
   * ## Por que usa `toPublicCustomRecord`, a mesma funcao da rota publica
   *
   * E a parte que faz a previa valer algo. Se ela montasse o objeto por conta
   * propria, seria uma segunda implementacao da forma -- e divergiria da
   * primeira correcao em diante, mostrando ao cliente algo que o site nao
   * recebe. Chamando a MESMA funcao, previa e realidade nao tem como separar.
   *
   * ## O que a resposta diz, alem do objeto
   *
   * `visivelNoSite` responde se o site recebe isto HOJE: so `published` sai.
   * Rascunho aparece aqui para ser conferido antes, e `archived` nunca sai nem
   * em previa. E `camposSemValor` lista os campos definidos que estao vazios
   * -- o site vai receber ausencia neles, e e melhor descobrir agora.
   */
  app.get(
    '/:tenantId/custom/:moduleKey/:recordId/previa',
    requireCapability('content:read'),
    async (c) => {
      const ctx = c.get('ctx');
      const tenant = c.get('tenant');
      const { moduleKey, recordId } = parseParams(
        c,
        paramsModulo.extend({ recordId: uuidSchema }),
      );

      const modulo = await assertCustomModule(ctx.db, tenant.siteId, moduleKey);

      const [row] = await ctx.db
        .select()
        .from(schema.customRecords)
        .where(
          and(
            eq(schema.customRecords.id, recordId),
            eq(schema.customRecords.siteId, tenant.siteId),
            // Por empresa tambem: um identificador trocado na requisicao nao
            // traz registro de outra empresa nem por acidente de programacao.
            eq(schema.customRecords.tenantId, tenant.tenantId),
            eq(schema.customRecords.moduleKey, moduleKey),
          ),
        );
      if (!row) throw AppError.notFound('Registro não encontrado.');

      const definidos = modulo.fields.map((campo) => ({
        fieldKey: campo.fieldKey,
        label: campo.label,
      }));
      const valores = (row.data ?? {}) as Record<string, unknown>;
      const camposSemValor = definidos
        .filter((campo) => {
          const v = valores[campo.fieldKey];
          return v === undefined || v === null || v === '';
        })
        .map((campo) => campo.label);

      return ok(c, {
        moduleKey,
        moduleName: modulo.name,
        kind: modulo.kind,
        situacao: row.publicationStatus,
        /** `true` somente em `published`: e o que a rota publica deixa passar. */
        visivelNoSite: row.publicationStatus === 'published',
        /** A MESMA funcao que serve o site. Ver o comentario acima. */
        servido: toPublicCustomRecord(row),
        camposSemValor,
      });
    },
  );

  // ------------------------------------------- tipos de conteudo do cliente

  /*
    O CLIENTE DEFINE OS PROPRIOS TIPOS DE CONTEUDO.

    Ate a etapa 3 isto era so do painel mestre: o cliente escrevia REGISTROS
    num modulo proprio, mas nao podia criar o modulo. Uma escola que quisesse
    "Turmas" e uma oficina que quisesse "Orcamentos" dependiam da CODECA IA
    para a primeira configuracao -- e e justamente disso que a plataforma
    deixou de depender na etapa 2.

    As regras sao as MESMAS do painel mestre, porque sao a mesma funcao:
    `lib/tipos-de-conteudo.ts`. Duas copias divergiriam na primeira correcao
    feita so em um dos lados.

    ## Por que `integration:manage`, e nao `content:write`

    Criar um tipo de conteudo nao e escrever conteudo: e criar uma rota nova
    na API publica (`/api/v1/custom/<chave>`) que o codigo do site passa a
    consumir. Quem edita texto e imagem nao deveria poder mudar o contrato que
    o site le -- isso e decisao de quem administra a integracao, que e a mesma
    capacidade que liga e desliga modulo e cuida das chaves.

    ## Por que uma superficie separada da listagem do menu

    `GET /custom-modules` devolve so os HABILITADOS, porque e o que monta o
    menu. Para gerenciar e preciso ver o desabilitado tambem -- senao desligar
    um tipo o faria desaparecer da propria tela que o desligou, sem caminho de
    volta.
  */
  app.get('/:tenantId/tipos-de-conteudo', requireCapability('integration:read'), async (c) => {
    const ctx = c.get('ctx');
    const tenant = c.get('tenant');
    const state = await loadCustomModules(ctx.db, tenant.siteId);

    const contagens = await ctx.db
      .select({
        moduleKey: schema.customRecords.moduleKey,
        total: sql<number>`cast(count(*) as int)`,
      })
      .from(schema.customRecords)
      .where(eq(schema.customRecords.siteId, tenant.siteId))
      .groupBy(schema.customRecords.moduleKey);
    const porModulo = new Map(contagens.map((l) => [l.moduleKey, l.total]));

    return ok(c, {
      // Habilitados E desabilitados: ver o comentario acima.
      items: state.modules.map((modulo) => ({
        ...toCustomModuleView(modulo, state.overrides),
        /** Quantos registros existem. Zero e a condicao para poder apagar. */
        records: porModulo.get(modulo.key) ?? 0,
      })),
      maxModules: MAX_CUSTOM_MODULES_PER_SITE,
      maxFieldsPerModule: MAX_CUSTOM_FIELDS_PER_MODULE,
    });
  });

  app.post('/:tenantId/tipos-de-conteudo', requireCapability('integration:manage'), async (c) => {
    const ctx = c.get('ctx');
    const tenant = c.get('tenant');
    const entrada = await parseJsonBody(c, customModuleInputSchema);

    const { moduleId, view } = await criarTipoDeConteudo(
      // Do contexto ja verificado, nunca do corpo da requisicao.
      { db: ctx.db, tenantId: tenant.tenantId, siteId: tenant.siteId },
      entrada,
    );

    await auditFromContext(c, {
      action: AUDIT_ACTIONS.siteCustomModuleCreated,
      entityType: 'site_custom_module',
      entityId: moduleId,
      tenantId: tenant.tenantId,
      metadata: { key: entrada.key, name: entrada.name, kind: entrada.kind, origem: 'autoatendimento' },
    });

    return created(c, { module: view });
  });

  app.patch(
    '/:tenantId/tipos-de-conteudo/:moduleKey',
    requireCapability('integration:manage'),
    async (c) => {
      const ctx = c.get('ctx');
      const tenant = c.get('tenant');
      const { moduleKey } = parseParams(c, paramsModulo);
      const entrada = await parseJsonPatch(c, customModuleUpdateSchema);

      const { moduleId, view, antes } = await alterarTipoDeConteudo(
        { db: ctx.db, tenantId: tenant.tenantId, siteId: tenant.siteId },
        moduleKey,
        entrada,
      );

      await auditFromContext(c, {
        action: AUDIT_ACTIONS.siteCustomModuleUpdated,
        entityType: 'site_custom_module',
        entityId: moduleId,
        tenantId: tenant.tenantId,
        metadata: {
          key: moduleKey,
          enabled: view.enabled,
          wasEnabled: antes.enabled,
          origem: 'autoatendimento',
        },
      });

      return ok(c, { module: view });
    },
  );

  app.delete(
    '/:tenantId/tipos-de-conteudo/:moduleKey',
    requireCapability('integration:manage'),
    async (c) => {
      const ctx = c.get('ctx');
      const tenant = c.get('tenant');
      const { moduleKey } = parseParams(c, paramsModulo);

      const { moduleId, name } = await removerTipoDeConteudo(
        { db: ctx.db, tenantId: tenant.tenantId, siteId: tenant.siteId },
        moduleKey,
      );

      await auditFromContext(c, {
        action: AUDIT_ACTIONS.siteCustomModuleDeleted,
        entityType: 'site_custom_module',
        entityId: moduleId,
        tenantId: tenant.tenantId,
        // A trilha diz explicitamente que nao havia conteudo a perder.
        metadata: { key: moduleKey, name, recordsDeleted: 0, origem: 'autoatendimento' },
      });

      return noContent(c);
    },
  );

  /**
   * Os campos de um tipo de conteudo deste site.
   *
   * Substitui o conjunto inteiro. Campo removido aqui sai do painel e da API
   * publica, mas o VALOR ja escrito continua no registro: redefinir a mesma
   * chave traz de volta. Nenhum caminho desta plataforma apaga conteudo de
   * cliente por efeito colateral.
   */
  app.put(
    '/:tenantId/tipos-de-conteudo/:moduleKey/campos',
    requireCapability('integration:manage'),
    async (c) => {
      const ctx = c.get('ctx');
      const tenant = c.get('tenant');
      const { moduleKey } = parseParams(c, paramsModulo);
      const entrada = await parseJsonBody(
        c,
        z.object({
          fields: z.array(customFieldDefinitionSchema).max(MAX_CUSTOM_FIELDS_PER_MODULE),
        }),
      );

      await definirCamposDoModulo(
        { db: ctx.db, tenantId: tenant.tenantId, siteId: tenant.siteId },
        moduleKey,
        entrada.fields,
      );

      await auditFromContext(c, {
        action: AUDIT_ACTIONS.siteCustomFieldsConfigured,
        entityType: 'site_custom_fields',
        entityId: tenant.siteId,
        tenantId: tenant.tenantId,
        metadata: {
          moduleKey,
          fields: entrada.fields.map((campo) => campo.fieldKey),
          valuesDeleted: false,
          origem: 'autoatendimento',
        },
      });

      const state = await loadCustomModules(ctx.db, tenant.siteId);
      const modulo = state.modules.find((m) => m.key === moduleKey);
      return ok(c, { module: modulo ? toCustomModuleView(modulo, state.overrides) : null });
    },
  );

  // ------------------------------------------------------------- listagem

  app.get('/:tenantId/custom/:moduleKey', requireCapability('content:read'), async (c) => {
    const ctx = c.get('ctx');
    const tenant = c.get('tenant');
    const { moduleKey } = parseParams(c, paramsModulo);
    const query = parseQuery(c, contentQuerySchema);

    const modulo = await assertCustomModule(ctx.db, tenant.siteId, moduleKey);

    const filtros = [
      eq(schema.customRecords.siteId, tenant.siteId),
      eq(schema.customRecords.moduleKey, moduleKey),
    ];
    if (query.publicationStatus) {
      filtros.push(eq(schema.customRecords.publicationStatus, query.publicationStatus));
    }
    // A busca cobre o titulo, que e a coluna que a plataforma conhece. Buscar
    // dentro de `data` exigiria indice por campo que esta tabela nao tem -- e
    // prometer busca que varre JSONB seria lento no momento em que importasse.
    if (query.search) filtros.push(ilike(schema.customRecords.title, `%${query.search}%`));

    const where = and(...filtros);

    const rows = await ctx.db
      .select()
      .from(schema.customRecords)
      .where(where)
      .orderBy(
        desc(schema.customRecords.featured),
        asc(schema.customRecords.sortOrder),
        desc(schema.customRecords.createdAt),
      )
      .limit(query.pageSize)
      .offset((query.page - 1) * query.pageSize);

    const [totais] = await ctx.db
      .select({ total: sql<number>`cast(count(*) as int)` })
      .from(schema.customRecords)
      .where(where);

    return ok(c, {
      ...paginate(rows.map(paraPainel), totais?.total ?? 0, query),
      module: { key: modulo.key, name: modulo.name, kind: modulo.kind },
    });
  });

  // ----------------------------------------------- documento de um modulo

  /**
   * O registro unico de um modulo `document`.
   *
   * Vem antes da rota de `:recordId` porque `document` seria lido como id --
   * e um id nao e UUID falharia na validacao em vez de chegar aqui.
   */
  app.get('/:tenantId/custom/:moduleKey/document', requireCapability('content:read'), async (c) => {
    const ctx = c.get('ctx');
    const tenant = c.get('tenant');
    const { moduleKey } = parseParams(c, paramsModulo);
    const modulo = await assertCustomModule(ctx.db, tenant.siteId, moduleKey);
    assertDocumento(modulo.kind, modulo.name);

    const [row] = await ctx.db
      .select()
      .from(schema.customRecords)
      .where(
        and(
          eq(schema.customRecords.siteId, tenant.siteId),
          eq(schema.customRecords.moduleKey, moduleKey),
        ),
      );

    return ok(c, {
      module: { key: modulo.key, name: modulo.name, kind: modulo.kind },
      // Documento ausente nao e erro: o modulo pode ter sido criado agora. A
      // forma vazia valida e o que deixa o formulario abrir preenchivel.
      record: row ? paraPainel(row) : null,
      fields: modulo.fields,
    });
  });

  app.put('/:tenantId/custom/:moduleKey/document', requireCapability('content:write'), async (c) => {
    const ctx = c.get('ctx');
    const tenant = c.get('tenant');
    const { moduleKey } = parseParams(c, paramsModulo);
    const { data: input, raw } = await parseJsonBodyWithRaw(c, customDocumentInputSchema);

    const state = await loadCustomModules(ctx.db, tenant.siteId);
    const modulo = state.modules.find((m) => m.key === moduleKey && m.enabled);
    if (!modulo) throw AppError.notFound('Módulo não encontrado.');
    assertDocumento(modulo.kind, modulo.name);

    const [atual] = await ctx.db
      .select()
      .from(schema.customRecords)
      .where(
        and(
          eq(schema.customRecords.siteId, tenant.siteId),
          eq(schema.customRecords.moduleKey, moduleKey),
        ),
      );

    // Documento nao tem rascunho de campo: o formulario mostra todos e envia
    // todos. Vale a validacao completa.
    const valores = parseRecordData({
      modulo,
      overrides: state.overrides,
      raw,
      partial: atual !== undefined,
    });

    const publicando = input.publicationStatus === 'published';

    /*
      VERSAO ANTES DA GRAVACAO, E SO QUANDO JA HAVIA DOCUMENTO.

      Esta e uma gravacao por `upsert`: a primeira chamada cria o documento, as
      seguintes o sobrescrevem. Sem `atual` nao existe estado anterior para
      guardar -- e e a mesma regra do resto do historico: criar nao gera versao.

      Com `atual`, gera. Era aqui uma lacuna: a varredura de cobertura so olhava
      `.update()` e `.delete()`, e um `upsert` passava por ela sem registrar
      nada. O documento de um modulo proprio pode ser a pagina inteira de um
      servico, e sobrescreve-la sem historico e o caso exato que a etapa 8
      existe para impedir.
    */
    if (atual) {
      await versionarDoContexto(c, {
        entityType: 'custom_record',
        entityId: atual.id,
        anterior: atual as unknown as Record<string, unknown>,
        proximo: { title: input.title, data: valores, publicationStatus: input.publicationStatus },
      });
    }

    const [row] = await ctx.db
      .insert(schema.customRecords)
      .values({
        tenantId: tenant.tenantId,
        siteId: tenant.siteId,
        moduleKey,
        title: input.title,
        // Slug vazio: e o que mantem o documento unico, pelo indice de slug.
        slug: '',
        data: mergeRecordData(atual?.data, valores),
        publicationStatus: input.publicationStatus,
        publishedAt: publicando ? ctx.now() : null,
      })
      .onConflictDoUpdate({
        target: [
          schema.customRecords.siteId,
          schema.customRecords.moduleKey,
          schema.customRecords.slug,
        ],
        set: {
          title: input.title,
          data: mergeRecordData(atual?.data, valores),
          publicationStatus: input.publicationStatus,
          publishedAt: publicando ? (atual?.publishedAt ?? ctx.now()) : null,
          updatedAt: ctx.now(),
        },
      })
      .returning();
    if (!row) throw AppError.internal('Não foi possível gravar o documento.');

    await auditFromContext(c, {
      action: AUDIT_ACTIONS.contentUpdated,
      entityType: 'custom_record',
      entityId: row.id,
      metadata: { moduleKey, kind: 'document', status: row.publicationStatus },
    });

    if (visibilityChanged(atual?.publicationStatus ?? null, row.publicationStatus)) {
      await queueContentPublished(ctx, {
        tenantId: tenant.tenantId,
        siteId: tenant.siteId,
        moduleKey,
        action: atual ? 'updated' : 'created',
        entityId: row.id,
      });
    }

    return ok(c, { record: paraPainel(row) });
  });

  // -------------------------------------------------------------- detalhe

  app.get('/:tenantId/custom/:moduleKey/:recordId', requireCapability('content:read'), async (c) => {
    const ctx = c.get('ctx');
    const tenant = c.get('tenant');
    const { moduleKey, recordId } = parseParams(c, paramsRegistro);
    const modulo = await assertCustomModule(ctx.db, tenant.siteId, moduleKey);

    const row = await carregar(c, moduleKey, recordId);
    return ok(c, {
      record: paraPainel(row),
      module: { key: modulo.key, name: modulo.name, kind: modulo.kind },
      fields: modulo.fields,
    });
  });

  // --------------------------------------------------------------- escrita

  app.post('/:tenantId/custom/:moduleKey', requireCapability('content:write'), async (c) => {
    const ctx = c.get('ctx');
    const tenant = c.get('tenant');
    const { moduleKey } = parseParams(c, paramsModulo);
    const { data: input, raw } = await parseJsonBodyWithRaw(c, customRecordInputSchema);

    const state = await loadCustomModules(ctx.db, tenant.siteId);
    const modulo = state.modules.find((m) => m.key === moduleKey && m.enabled);
    if (!modulo) throw AppError.notFound('Módulo não encontrado.');
    if (modulo.kind === 'document') {
      throw AppError.badRequest(
        `O módulo ${modulo.name} guarda um documento único. Use a rota de documento.`,
      );
    }

    const valores = parseRecordData({ modulo, overrides: state.overrides, raw, partial: false });

    const slug = await uniqueRecordSlug(ctx.db, {
      siteId: tenant.siteId,
      moduleKey,
      desired: input.slug ?? input.title,
    });

    const publicando = input.publicationStatus === 'published';
    const row = await comVagaDeConteudo(ctx.db, tenant.tenantId, async (tx) => {
      const [criado] = await tx
        .insert(schema.customRecords)
        .values({
          tenantId: tenant.tenantId,
          siteId: tenant.siteId,
          moduleKey,
          title: input.title,
          slug,
          data: valores ?? {},
          publicationStatus: input.publicationStatus,
          featured: input.featured,
          sortOrder: input.sortOrder,
          publishedAt: publicando ? ctx.now() : null,
        })
        .returning();
      if (!criado) throw AppError.internal('Não foi possível cadastrar o registro.');
      return criado;
    });

    await auditFromContext(c, {
      action: AUDIT_ACTIONS.contentCreated,
      entityType: 'custom_record',
      entityId: row.id,
      metadata: { moduleKey, title: row.title, slug: row.slug, status: row.publicationStatus },
    });

    if (visibilityChanged(null, row.publicationStatus)) {
      await queueContentPublished(ctx, {
        tenantId: tenant.tenantId,
        siteId: tenant.siteId,
        moduleKey,
        action: 'created',
        entityId: row.id,
        slug: row.slug,
      });
    }

    return created(c, { record: paraPainel(row) });
  });

  app.patch(
    '/:tenantId/custom/:moduleKey/:recordId',
    requireCapability('content:write'),
    async (c) => {
      const ctx = c.get('ctx');
      const tenant = c.get('tenant');
      const { moduleKey, recordId } = parseParams(c, paramsRegistro);
      const { data: input, raw } = await parseJsonPatchWithRaw(c, customRecordUpdateSchema);

      const state = await loadCustomModules(ctx.db, tenant.siteId);
      const modulo = state.modules.find((m) => m.key === moduleKey && m.enabled);
      if (!modulo) throw AppError.notFound('Módulo não encontrado.');

      const atual = await carregar(c, moduleKey, recordId);
      const valores = parseRecordData({
        modulo,
        overrides: state.overrides,
        raw,
        partial: true,
      });

      const updates: Record<string, unknown> = { updatedAt: ctx.now() };
      // Mescla, nao substitui: edicao que nao mostrou um campo nao o apaga.
      if (valores !== undefined) updates.data = mergeRecordData(atual.data, valores);
      if (input.title !== undefined) updates.title = input.title;
      if (input.featured !== undefined) updates.featured = input.featured;
      if (input.sortOrder !== undefined) updates.sortOrder = input.sortOrder;

      if (input.slug !== undefined && input.slug !== atual.slug) {
        if (modulo.kind === 'document') {
          throw AppError.badRequest('O documento de um módulo não tem endereço próprio.');
        }
        updates.slug = await uniqueRecordSlug(ctx.db, {
          siteId: tenant.siteId,
          moduleKey,
          desired: input.slug || atual.title,
          exceptId: recordId,
        });
      }

      if (input.publicationStatus !== undefined) {
        updates.publicationStatus = input.publicationStatus;
        // A data de publicacao e do primeiro "publicado": republicar nao a
        // move, e despublicar a limpa.
        if (input.publicationStatus === 'published') {
          updates.publishedAt = atual.publishedAt ?? ctx.now();
        } else {
          updates.publishedAt = null;
        }
      }

      // O historico guarda o estado ANTERIOR; `atual` foi lido acima.
      await versionarDoContexto(c, {
        entityType: 'custom_record',
        entityId: recordId,
        anterior: atual as unknown as Record<string, unknown>,
        proximo: input as Record<string, unknown>,
      });

      const [row] = await ctx.db
        .update(schema.customRecords)
        .set(updates)
        .where(
          and(
            eq(schema.customRecords.id, recordId),
            eq(schema.customRecords.siteId, tenant.siteId),
          ),
        )
        .returning();
      if (!row) throw AppError.notFound('Registro não encontrado.');

      await auditFromContext(c, {
        action: AUDIT_ACTIONS.contentUpdated,
        entityType: 'custom_record',
        entityId: row.id,
        metadata: { moduleKey, changed: Object.keys(updates).filter((k) => k !== 'updatedAt') },
      });

      if (visibilityChanged(atual.publicationStatus, row.publicationStatus)) {
        await queueContentPublished(ctx, {
          tenantId: tenant.tenantId,
          siteId: tenant.siteId,
          moduleKey,
          action: 'updated',
          entityId: row.id,
          slug: row.slug,
        });
      }

      return ok(c, { record: paraPainel(row) });
    },
  );

  app.delete(
    '/:tenantId/custom/:moduleKey/:recordId',
    requireCapability('content:delete'),
    async (c) => {
      const ctx = c.get('ctx');
      const tenant = c.get('tenant');
      const { moduleKey, recordId } = parseParams(c, paramsRegistro);
      await assertCustomModule(ctx.db, tenant.siteId, moduleKey);

      const atual = await carregar(c, moduleKey, recordId);

      // `.returning()` inteiro: na exclusao a versao e a unica copia que resta.
      await apagarComVersao(c, {
        entityType: 'custom_record',
        entityId: recordId,
        apagar: (tx) =>
          tx
            .delete(schema.customRecords)
            .where(
              and(
                eq(schema.customRecords.id, recordId),
                eq(schema.customRecords.siteId, tenant.siteId),
              ),
            )
            .returning(),
      });

      await auditFromContext(c, {
        action: AUDIT_ACTIONS.contentDeleted,
        entityType: 'custom_record',
        entityId: recordId,
        metadata: { moduleKey, title: atual.title, slug: atual.slug },
      });

      if (atual.publicationStatus === 'published') {
        await queueContentPublished(ctx, {
          tenantId: tenant.tenantId,
          siteId: tenant.siteId,
          moduleKey,
          action: 'removed',
          entityId: recordId,
          slug: atual.slug,
        });
      }

      return noContent(c);
    },
  );

  return app;
}

function assertDocumento(kind: string, nome: string) {
  if (kind !== 'document') {
    throw AppError.badRequest(`O módulo ${nome} guarda uma lista de registros, não um documento.`);
  }
}

/**
 * Carrega o registro dentro do site **e** do modulo.
 *
 * As duas condicoes importam: sem o site, um id de outra empresa seria lido;
 * sem o modulo, um id valido de outro modulo do mesmo site seria editado pela
 * tela errada, com as definicoes erradas.
 */
async function carregar(c: Context<AppBindings>, moduleKey: string, recordId: string) {
  const ctx = c.get('ctx');
  const tenant = c.get('tenant');
  const [row] = await ctx.db
    .select()
    .from(schema.customRecords)
    .where(
      and(
        eq(schema.customRecords.id, recordId),
        eq(schema.customRecords.siteId, tenant.siteId),
        eq(schema.customRecords.moduleKey, moduleKey),
      ),
    );
  if (!row) throw AppError.notFound('Registro não encontrado.');
  return row;
}
