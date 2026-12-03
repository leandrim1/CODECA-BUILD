import { and, eq, schema } from '@codeca/database';
import {
  API_KEY_KINDS,
  API_KEY_SCOPES,
  AppError,
  normalizeOrigin,
  MODULE_KEYS,
  MODULE_REGISTRY,
  planHasFeature,
  type ModuleKey,
} from '@codeca/shared';
import { Hono } from 'hono';
import { z } from 'zod';
import { AUDIT_ACTIONS } from '../lib/audit.js';
import { auditFromContext } from '../lib/audit-context.js';
import {
  listApiKeys,
  moduleToggleImpact,
  requireKeyOfSite,
  MODULE_DEPENDENCIES,
} from '../lib/autoatendimento.js';
import { issueApiKey, rotateApiKey, revokeApiKeyById } from '../lib/integration/keys.js';
import { created, ok, parseJsonBody, parseParams } from '../lib/http.js';
import { enabledModuleKeys, loadSiteModules } from '../lib/modules.js';
import { loadEffectivePlan } from '../lib/plan-limits.js';
import { requireCapability, sessionOf } from '../middleware/auth.js';
import type { AppBindings } from '../types.js';

/**
 * Autoatendimento: o cliente cuida das proprias chaves e modulos.
 *
 * Antes desta fase, as duas coisas so existiam no painel mestre: para revogar
 * uma chave vazada ou desligar um modulo que nao usa, o cliente tinha de
 * abrir chamado. Agora ele resolve sozinho -- com tres limites deliberados:
 *
 * 1. **O cliente emite as proprias chaves.** Esta regra ja foi o contrario:
 *    a emissao da primeira chave era da CODECA IA, porque conectar o site era
 *    um ato de quem desenvolve. Isso deixou de valer quando a plataforma
 *    passou a servir sites que a CODECA nao criou -- uma agencia que se
 *    cadastra precisa conectar o site dela sem esperar ninguem. Medido antes
 *    de mudar: uma conta nova tinha ZERO chaves, `canIssue` era sempre
 *    `false` e o POST respondia 404, ou seja, nao havia caminho nenhum.
 *    O teto de chaves ativas e o que substitui a revisao humana.
 * 2. **Modulo pago nao existe.** Ligar/desligar vale para o que o plano ja
 *    inclui. Cobrar por modulo seria produto novo, nao autoatendimento.
 * 3. **Toda regra vale no servidor.** A tela e conveniencia; quem recusa e
 *    esta rota.
 */

const keyParamSchema = z.object({ keyId: z.string().uuid('Chave inválida.') });

/**
 * Quantas chaves ATIVAS um site pode ter ao mesmo tempo.
 *
 * Existe porque a emissao deixou de passar por uma pessoa: sem teto, uma
 * conta poderia emitir chaves sem fim -- cada uma uma credencial viva, cada
 * uma uma linha a conferir em toda requisicao da API publica.
 *
 * Dez e folgado para o uso real (desenvolvimento, homologacao e producao, com
 * sobreposicao de rotacao em cada um) e baixo para abuso. Revogada ou
 * expirada nao conta: o teto e de credencial viva, nao de historico.
 */
const TETO_DE_CHAVES_ATIVAS = 10;

/**
 * Quantas chaves ainda autenticam.
 *
 * `expirando` CONTA. E a chave antiga durante a carencia de uma rotacao: ela
 * tem data de fim marcada, mas ate chegar lá continua abrindo a API. Deixa-la
 * de fora faria o teto deixar passar uma credencial viva a cada rotacao em
 * curso -- justamente quando ha mais chaves valendo ao mesmo tempo.
 */
function contarVivas(chaves: ReadonlyArray<{ status: string }>): number {
  return chaves.filter((c) => c.status === 'ativa' || c.status === 'expirando').length;
}

/**
 * Os enderecos de onde o site pode ler o conteudo.
 *
 * Substitui o conjunto inteiro, e nao uma entrada por vez: a lista e curta,
 * e uma tela que edita o conjunto todo nao precisa de rota de remocao -- o
 * que ficou de fora foi removido.
 */
const origensSchema = z.object({
  origins: z
    .array(
      z.object({
        origin: z.string().trim().min(1).max(240),
        note: z.string().trim().max(240).default(''),
      }),
    )
    .max(25),
});

const emitirChaveSchema = z.object({
  kind: z.enum(API_KEY_KINDS),
  name: z.string().trim().max(120).default(''),
  /** Vazio usa o padrao do tipo. Nunca da para pedir mais do que o tipo permite. */
  scopes: z.array(z.enum(API_KEY_SCOPES)).default([]),
});

const clientParamSchema = z.object({ clientId: z.string().uuid('Cliente inválido.') });
const siteParamSchema = z.object({ siteId: z.string().uuid('Projeto inválido.') });

const clientSchema = z.object({
  name: z.string().trim().min(2, 'Informe o nome do cliente.').max(120),
  contactName: z.string().trim().max(120).default(''),
  contactEmail: z.union([z.string().trim().email('E-mail inválido.'), z.literal('')]).default(''),
  contactPhone: z.string().trim().max(40).default(''),
  notes: z.string().trim().max(2000).default(''),
});

const updateClientSchema = clientSchema.partial().extend({
  /** Arquivar some das listas; nada e apagado e os projetos continuam ligados. */
  archivedAt: z.coerce.date().nullable().optional(),
});

const assignClientSchema = z.object({
  /** `null` desfaz o vinculo: o projeto volta a ser "sem cliente". */
  clientId: z.string().uuid('Cliente inválido.').nullable(),
});

const rotateSchema = z.object({
  /**
   * Minutos em que a chave antiga continua valendo.
   *
   * Existe porque o site do cliente nao troca a credencial no mesmo instante:
   * sem a sobreposicao, rotacionar derrubaria o site ate alguem publicar o
   * valor novo. O teto de 24 h evita uma chave antiga viva por semanas.
   */
  graceMinutes: z.number().int().min(0).max(1440).default(60),
});

const moduleParamSchema = z.object({
  moduleKey: z.enum(MODULE_KEYS as unknown as [ModuleKey, ...ModuleKey[]]),
});

const toggleSchema = z.object({
  enabled: z.boolean(),
  /**
   * `true` apenas calcula o impacto e nao altera nada.
   *
   * A tela pede a previa, mostra o que muda e so entao confirma -- e o
   * servidor refaz o mesmo calculo na confirmacao, para a decisao nunca
   * depender do que o navegador respondeu.
   */
  preview: z.boolean().default(false),
});

export function selfServiceRoutes() {
  const app = new Hono<AppBindings>();

  // ------------------------------------------------------------- chaves

  /**
   * As chaves do site. Nunca devolve segredo: ver `listApiKeys`.
   */
  app.get('/:tenantId/integration/keys', requireCapability('integration:read'), async (c) => {
    const ctx = c.get('ctx');
    const tenant = c.get('tenant');
    const keys = await listApiKeys(ctx.db, tenant.siteId, ctx.now());

    const ativas = contarVivas(keys);
    const podeEmitir = ativas < TETO_DE_CHAVES_ATIVAS;

    c.header('cache-control', 'no-store');
    return ok(c, {
      siteId: tenant.siteId,
      keys,
      /**
       * O servidor diz se a tela pode oferecer o botao -- e nao a tela
       * adivinhar. Quem recusa de verdade e a rota de emissao; isto evita
       * mostrar um botao que ela recusaria.
       */
      canIssue: podeEmitir,
      issueNotice: podeEmitir
        ? 'Emita uma chave publicável para o site ler o conteúdo, e uma secreta se o '
          + 'site precisar enviar dados (formulários). A secreta aparece uma única vez.'
        : `Este site já tem ${TETO_DE_CHAVES_ATIVAS} chaves ativas, que é o limite. `
          + 'Revogue uma que não esteja em uso para emitir outra.',
      activeKeys: ativas,
      maxActiveKeys: TETO_DE_CHAVES_ATIVAS,
    });
  });

  /**
   * Emite uma chave de integracao para o site desta empresa.
   *
   * ## O que esta rota destrava
   *
   * Sem ela, uma empresa cujo site NAO foi criado pela CODECA IA nao tinha
   * caminho nenhum para conectar: zero chaves no cadastro, `canIssue` fixo em
   * `false`, nenhum POST. A plataforma dependia da CODECA IA para o primeiro
   * passo de cada cliente.
   *
   * ## Duas coisas que o servidor garante, e nao a tela
   *
   * **A chave e sempre do site DESTA empresa.** `tenant.siteId` vem do
   * contexto ja verificado pelo middleware -- nao do corpo da requisicao. Nao
   * ha como pedir chave para o site de outro.
   *
   * **A secreta so existe aqui.** O banco guarda o hash; esta resposta e a
   * unica vez que o valor completo sai do servidor. Recarregar a tela nao
   * recupera -- e por isso a resposta diz `oneTime`, para a tela avisar antes
   * de a pessoa fechar a caixa.
   */
  app.post('/:tenantId/integration/keys', requireCapability('integration:manage'), async (c) => {
    const ctx = c.get('ctx');
    const tenant = c.get('tenant');
    const sessao = sessionOf(c);
    const entrada = await parseJsonBody(c, emitirChaveSchema);

    /*
      O teto e conferido com as chaves ATIVAS no instante da emissao.

      Nao uso transacao com trava aqui, e a escolha e consciente: duas
      emissoes simultaneas poderiam passar o teto por uma unidade. O custo
      disso e uma credencial a mais numa conta que ja podia ter dez, e o
      cliente ve e revoga. Diferente da contagem de conteudo, que vira
      cobranca -- ali a trava existe.
    */
    const existentes = await listApiKeys(ctx.db, tenant.siteId, ctx.now());
    if (contarVivas(existentes) >= TETO_DE_CHAVES_ATIVAS) {
      throw AppError.conflict(
        `Este site já tem ${TETO_DE_CHAVES_ATIVAS} chaves ativas. Revogue uma para emitir outra.`,
      );
    }

    const emitida = await issueApiKey(ctx.db, {
      tenantId: tenant.tenantId,
      siteId: tenant.siteId,
      kind: entrada.kind,
      name: entrada.name,
      ...(entrada.scopes.length > 0 ? { scopes: entrada.scopes } : {}),
      createdByUserId: sessao.user.id,
    });

    await auditFromContext(c, {
      action: AUDIT_ACTIONS.siteKeyIssued,
      entityType: 'site_api_key',
      entityId: emitida.id,
      tenantId: tenant.tenantId,
      // Nunca o token: o registro de auditoria e consultavel na tela.
      metadata: { kind: emitida.kind, scopes: emitida.scopes, origem: 'autoatendimento' },
    });

    return created(c, {
      key: {
        id: emitida.id,
        kind: emitida.kind,
        name: entrada.name,
        scopes: emitida.scopes,
        token: emitida.token,
      },
      /** A secreta nao pode ser consultada depois; a publicavel sim. */
      oneTime: emitida.kind === 'secret',
    });
  });

  /**
   * As origens autorizadas do site.
   *
   * ## Por que isto estava faltando
   *
   * Emitir a chave nao bastava. Uma chave PUBLICAVEL -- a que a maioria dos
   * sites usa -- so autentica se a origem da requisicao estiver cadastrada:
   * sem nenhuma, o middleware recusa com "este site ainda nao tem origem
   * autorizada" e manda cadastrar "no painel da plataforma", que era o painel
   * mestre. Medido com um teste que emitia a chave pelo autoatendimento e
   * chamava a API publica: 403. A emissao sozinha dava ao cliente uma chave
   * que nao abria nada.
   *
   * Agora as duas metades da conexao -- a credencial e o endereco -- sao do
   * cliente. Sem isso a Etapa 2 nao se cumpre: a plataforma continuaria
   * dependendo da CODECA IA para conectar cada site.
   */
  app.get('/:tenantId/integration/origins', requireCapability('integration:read'), async (c) => {
    const ctx = c.get('ctx');
    const tenant = c.get('tenant');
    const linhas = await ctx.db
      .select({
        origin: schema.siteOrigins.origin,
        note: schema.siteOrigins.note,
        createdAt: schema.siteOrigins.createdAt,
      })
      .from(schema.siteOrigins)
      // Filtra pelas DUAS colunas: o site ja pertence a uma empresa so, e o
      // segundo filtro garante que um identificador trocado na requisicao nao
      // traga origem de outra empresa nem por acidente de programacao.
      .where(
        and(
          eq(schema.siteOrigins.siteId, tenant.siteId),
          eq(schema.siteOrigins.tenantId, tenant.tenantId),
        ),
      );

    return ok(c, { siteId: tenant.siteId, origins: linhas, maxOrigins: 25 });
  });

  app.put('/:tenantId/integration/origins', requireCapability('integration:manage'), async (c) => {
    const ctx = c.get('ctx');
    const tenant = c.get('tenant');
    const entrada = await parseJsonBody(c, origensSchema);

    /*
      Normalizar e recusar o invalido ANTES de escrever.

      `normalizeOrigin` devolve a origem canonica (esquema + host + porta) ou
      vazio. Aceitar um endereco que ela nao entende gravaria uma linha que
      nunca casaria com requisicao nenhuma -- o cliente veria o endereco na
      tela e o site continuaria recebendo 403, sem nada indicando o motivo.
    */
    const normalizadas: Array<{ origin: string; note: string }> = [];
    for (const item of entrada.origins) {
      const origin = normalizeOrigin(item.origin);
      if (!origin) {
        throw AppError.badRequest(
          `Endereço inválido: ${item.origin}. Informe o endereço completo do site, como https://exemplo.com.br.`,
        );
      }
      if (!normalizadas.some((o) => o.origin === origin)) {
        normalizadas.push({ origin, note: item.note });
      }
    }

    await ctx.db.transaction(async (tx) => {
      await tx
        .delete(schema.siteOrigins)
        .where(
          and(
            eq(schema.siteOrigins.siteId, tenant.siteId),
            eq(schema.siteOrigins.tenantId, tenant.tenantId),
          ),
        );
      if (normalizadas.length > 0) {
        await tx.insert(schema.siteOrigins).values(
          normalizadas.map((o) => ({
            tenantId: tenant.tenantId,
            siteId: tenant.siteId,
            origin: o.origin,
            note: o.note,
          })),
        );
      }
    });

    await auditFromContext(c, {
      action: AUDIT_ACTIONS.siteOriginsUpdated,
      entityType: 'site_origins',
      entityId: tenant.siteId,
      tenantId: tenant.tenantId,
      metadata: { origins: normalizadas.map((o) => o.origin), origem: 'autoatendimento' },
    });

    return ok(c, { origins: normalizadas });
  });

  /**
   * Revoga uma chave AGORA.
   *
   * Acao de emergencia (chave vazada), e por isso nao tem carencia: o efeito e
   * imediato e o site que usa essa chave para de receber conteudo ate
   * publicarem outra. A tela avisa; aqui so se executa.
   */
  app.delete('/:tenantId/integration/keys/:keyId', requireCapability('integration:manage'), async (c) => {
    const ctx = c.get('ctx');
    const tenant = c.get('tenant');
    const { keyId } = parseParams(c, keyParamSchema);

    // Confere o dono ANTES de qualquer coisa: a chave tem de ser deste site.
    const chave = await requireKeyOfSite(ctx.db, tenant.siteId, keyId);
    if (chave.revokedAt) throw AppError.conflict('Esta chave já está revogada.');

    const revogada = await revokeApiKeyById(ctx.db, tenant.siteId, keyId, ctx.now());
    if (!revogada) throw AppError.conflict('Esta chave já está revogada.');

    ctx.caches.invalidateAll();
    await auditFromContext(c, {
      action: AUDIT_ACTIONS.siteKeyRevoked,
      entityType: 'apikey',
      entityId: keyId,
      metadata: { kind: chave.kind, via: 'autoatendimento' },
    });

    return ok(c, { revoked: true });
  });

  /**
   * Troca a chave por uma nova, mantendo a antiga por um tempo.
   *
   * O segredo novo volta UMA vez nesta resposta. Depois disto, so o hash fica.
   */
  app.post('/:tenantId/integration/keys/:keyId/rotate', requireCapability('integration:manage'), async (c) => {
    const ctx = c.get('ctx');
    const tenant = c.get('tenant');
    const { keyId } = parseParams(c, keyParamSchema);
    const input = await parseJsonBody(c, rotateSchema);

    const chave = await requireKeyOfSite(ctx.db, tenant.siteId, keyId);
    if (chave.revokedAt) {
      throw AppError.conflict('Esta chave está revogada. Peça uma nova à CODECA IA.');
    }

    const nova = await rotateApiKey(ctx.db, keyId, input.graceMinutes, ctx.now());
    ctx.caches.invalidateAll();

    await auditFromContext(c, {
      action: AUDIT_ACTIONS.siteKeyRotated,
      entityType: 'apikey',
      entityId: nova.id,
      metadata: { rotatedFrom: keyId, graceMinutes: input.graceMinutes, via: 'autoatendimento' },
    });

    c.header('cache-control', 'no-store');
    return ok(c, {
      id: nova.id,
      kind: nova.kind,
      // Unica vez que este valor existe fora do banco.
      token: nova.token,
      graceMinutes: input.graceMinutes,
      notice:
        input.graceMinutes > 0
          ? `A chave anterior continua funcionando por ${input.graceMinutes} minuto(s). `
            + 'Publique a chave nova no site antes desse prazo.'
          : 'A chave anterior deixou de funcionar agora.',
    });
  });

  // ------------------------------------------------------------ modulos

  /**
   * O catalogo de modulos como esta conta o ve: o que esta ligado, o que o
   * plano permite, e o que depende de que.
   */
  app.get('/:tenantId/integration/modules', requireCapability('integration:read'), async (c) => {
    const ctx = c.get('ctx');
    const tenant = c.get('tenant');
    const plano = await loadEffectivePlan(ctx.db, tenant.tenantId);
    const temPainel = planHasFeature(plano.limits, 'cms_panel');
    const estado = await loadSiteModules(ctx.db, tenant.siteId);
    const ligados = new Set(enabledModuleKeys(estado));

    const modules = estado.modules.map((modulo) => ({
      key: modulo.key,
      name: MODULE_REGISTRY[modulo.key as ModuleKey]?.name ?? modulo.key,
      description: MODULE_REGISTRY[modulo.key as ModuleKey]?.description ?? '',
      enabled: modulo.enabled,
      /** Modulos que este usa. Vem de chave estrangeira real, nao de catalogo. */
      dependsOn: (MODULE_DEPENDENCIES[modulo.key as ModuleKey] ?? []).map((dep) => ({
        key: dep,
        name: MODULE_REGISTRY[dep].name,
        enabled: ligados.has(dep),
      })),
      /**
       * Sem painel no plano, nada se liga aqui -- e o motivo aparece na tela,
       * em vez de um botao que o servidor recusaria.
       */
      manageable: temPainel,
    }));

    return ok(c, {
      siteId: tenant.siteId,
      modules,
      plan: { code: plano.planCode, name: plano.planName, panelIncluded: temPainel },
      notice: temPainel
        ? null
        : `O plano ${plano.planName} não inclui o painel de conteúdo. Os módulos são configurados pela CODECA IA.`,
    });
  });

  /**
   * Liga ou desliga um modulo deste site.
   *
   * **Desligar nunca apaga nada.** O conteudo continua no banco e volta a
   * aparecer assim que o modulo for ligado de novo. O que muda e o que o site
   * publica e o que o painel mostra.
   */
  app.patch('/:tenantId/integration/modules/:moduleKey', requireCapability('integration:manage'), async (c) => {
    const ctx = c.get('ctx');
    const tenant = c.get('tenant');
    const { moduleKey } = parseParams(c, moduleParamSchema);
    const input = await parseJsonBody(c, toggleSchema);

    const plano = await loadEffectivePlan(ctx.db, tenant.tenantId);
    if (!planHasFeature(plano.limits, 'cms_panel')) {
      throw AppError.forbidden(
        `O plano ${plano.planName} não inclui o painel de conteúdo. Fale com a CODECA IA para ajustar os módulos.`,
      );
    }

    const estado = await loadSiteModules(ctx.db, tenant.siteId);
    const atual = estado.modules.find((m) => m.key === moduleKey);
    if (!atual) {
      throw AppError.notFound('Este módulo não faz parte do segmento deste site.');
    }

    const impacto = await moduleToggleImpact(ctx.db, {
      tenantId: tenant.tenantId,
      siteId: tenant.siteId,
      moduleKey,
      enable: input.enabled,
      enabledKeys: enabledModuleKeys(estado),
    });

    // Previa: o mesmo calculo, sem alterar nada.
    if (input.preview) return ok(c, { preview: true, impacto, current: atual.enabled });

    if (atual.enabled === input.enabled) {
      return ok(c, { preview: false, impacto, changed: false, enabled: atual.enabled });
    }

    const agora = ctx.now();
    await ctx.db
      .update(schema.siteModules)
      .set({ enabled: input.enabled, updatedAt: agora })
      .where(
        and(
          eq(schema.siteModules.siteId, tenant.siteId),
          eq(schema.siteModules.moduleKey, moduleKey),
        ),
      );
    ctx.caches.invalidateAll();

    await auditFromContext(c, {
      action: AUDIT_ACTIONS.siteModulesConfigured,
      entityType: 'site',
      entityId: tenant.siteId,
      metadata: {
        moduleKey,
        enabled: input.enabled,
        records: impacto.records,
        via: 'autoatendimento',
      },
    });

    return ok(c, { preview: false, impacto, changed: true, enabled: input.enabled });
  });

  // ------------------------------------------- clientes da agencia

  /*
   * Base do modelo de agencia: a empresa organiza seus projetos por cliente.
   *
   * O que isto E: um cadastro da agencia, para separar "de quem e cada
   * projeto". O que isto NAO e: conta, login, assinatura ou cobranca. Quem
   * paga continua sendo a empresa, e nenhum preco ou plano mudou.
   *
   * Existe agora porque custa pouco e nao fecha porta nenhuma: quando o modelo
   * comercial de agencia for decidido, esta e a estrutura em que ele se apoia.
   */

  app.get('/:tenantId/clients', requireCapability('clients:read'), async (c) => {
    const ctx = c.get('ctx');
    const tenant = c.get('tenant');

    const clientes = await ctx.db
      .select()
      .from(schema.tenantClients)
      .where(eq(schema.tenantClients.tenantId, tenant.tenantId));

    // Quantos projetos cada cliente tem. Uma consulta so, em memoria: sao
    // dezenas de linhas, nao milhares.
    const sites = await ctx.db
      .select({ id: schema.sites.id, name: schema.sites.name, clientId: schema.sites.clientId })
      .from(schema.sites)
      .where(eq(schema.sites.tenantId, tenant.tenantId));

    return ok(c, {
      clients: clientes
        .map((cliente) => ({
          id: cliente.id,
          name: cliente.name,
          contactName: cliente.contactName,
          contactEmail: cliente.contactEmail,
          contactPhone: cliente.contactPhone,
          notes: cliente.notes,
          archivedAt: cliente.archivedAt,
          projects: sites
            .filter((s) => s.clientId === cliente.id)
            .map((s) => ({ id: s.id, name: s.name })),
        }))
        .sort((a, b) => a.name.localeCompare(b.name, 'pt-BR')),
      /** Projetos ainda sem cliente: o caso normal de quem nao e agencia. */
      unassigned: sites.filter((s) => !s.clientId).map((s) => ({ id: s.id, name: s.name })),
    });
  });

  app.post('/:tenantId/clients', requireCapability('clients:manage'), async (c) => {
    const ctx = c.get('ctx');
    const tenant = c.get('tenant');
    const input = await parseJsonBody(c, clientSchema);
    const agora = ctx.now();

    const [criado] = await ctx.db
      .insert(schema.tenantClients)
      .values({ ...input, tenantId: tenant.tenantId, createdAt: agora, updatedAt: agora })
      .returning({ id: schema.tenantClients.id, name: schema.tenantClients.name });
    if (!criado) throw AppError.internal('Não foi possível cadastrar o cliente.');

    await auditFromContext(c, {
      action: AUDIT_ACTIONS.tenantClientCreated,
      entityType: 'tenant_client',
      entityId: criado.id,
      metadata: { name: criado.name },
    });
    return ok(c, { client: criado });
  });

  app.patch('/:tenantId/clients/:clientId', requireCapability('clients:manage'), async (c) => {
    const ctx = c.get('ctx');
    const tenant = c.get('tenant');
    const { clientId } = parseParams(c, clientParamSchema);
    const input = await parseJsonBody(c, updateClientSchema);

    // O filtro por empresa e o que impede alcançar o cliente de outra agencia.
    const [alterado] = await ctx.db
      .update(schema.tenantClients)
      .set({ ...input, updatedAt: ctx.now() })
      .where(
        and(
          eq(schema.tenantClients.id, clientId),
          eq(schema.tenantClients.tenantId, tenant.tenantId),
        ),
      )
      .returning({ id: schema.tenantClients.id, name: schema.tenantClients.name });
    if (!alterado) throw AppError.notFound('Cliente não encontrado.');

    await auditFromContext(c, {
      action: AUDIT_ACTIONS.tenantClientUpdated,
      entityType: 'tenant_client',
      entityId: alterado.id,
      metadata: { name: alterado.name },
    });
    return ok(c, { client: alterado });
  });

  /**
   * Liga um projeto a um cliente -- ou o desliga, com `clientId: null`.
   *
   * O par (cliente, empresa) e conferido pelo BANCO, por chave estrangeira
   * composta: um identificador de cliente de outra agencia e recusado mesmo
   * que passasse por esta rota. Ver `sites_client_tenant_fk`.
   */
  app.patch('/:tenantId/sites/:siteId/client', requireCapability('clients:manage'), async (c) => {
    const ctx = c.get('ctx');
    const tenant = c.get('tenant');
    const { siteId } = parseParams(c, siteParamSchema);
    const input = await parseJsonBody(c, assignClientSchema);

    const [atualizado] = await ctx.db
      .update(schema.sites)
      .set({ clientId: input.clientId, updatedAt: ctx.now() })
      .where(and(eq(schema.sites.id, siteId), eq(schema.sites.tenantId, tenant.tenantId)))
      .returning({ id: schema.sites.id, clientId: schema.sites.clientId });
    if (!atualizado) throw AppError.notFound('Projeto não encontrado.');

    await auditFromContext(c, {
      action: AUDIT_ACTIONS.tenantClientAssigned,
      entityType: 'site',
      entityId: siteId,
      metadata: { clientId: input.clientId },
    });
    return ok(c, { site: atualizado });
  });

  return app;
}
