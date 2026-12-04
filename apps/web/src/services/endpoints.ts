import { api, query } from './api.js';
import type {
  AnalyticsConnectionView,
  ConsentSummary,
  SiteCookieSettings,
  AnalyticsPropertyOption,
  AnalyticsRange,
  AnalyticsReport,
  AnalyticsStatus,
  ImportDetailView,
  ImportResultView,
  ImportRunView,
  ImportTarget,
  ReviewImportInput,
  DecideChangesInput,
  SyncApplyResult,
  SyncFrequency,
  SyncOverviewView,
  SyncSourceView,
  SyncTarget,
} from '@codeca/shared';
import type {
  ArtigoDetalhe,
  ArtigoResumo,
  ArtigoTrecho,
  ChamadoDetalhe,
  ChamadoResumo,
  ConversaDetalhe,
  ConversaResumo,
  RespostaDaConversa,
  TrechoRecuperado,
} from '../types/index.js';
import type {
  BannerRecord,
  ConsentRecordRow,
  IssuedKey,
  SiteWebhookRow,
  WebhookDeliveryRow,
  ModuleDocumentResponse,
  PlatformSite,
  SiteModulesResponse,
  SiteApiKeyRow,
  SiteModuleView,
  SiteStatus,
  AuditLogRow,
  BillingOverview,
  ChargeView,
  DomainHosting,
  DomainRecord,
  FaqRecord,
  LeadNoteRecord,
  LeadRecord,
  MediaAssetRecord,
  MemberRecord,
  OverviewResponse,
  Paginated,
  CategoryRecord,
  CustomFieldRow,
  CustomModuleSummary,
  CustomModuleView,
  CustomRecordRow,
  SiteModuleFieldView,
  GalleryRecord,
  PlanRecord,
  ProductRecord,
  SegmentRecord,
  PlatformTenantRow,
  ProjectRecord,
  ProjectUpdateRecord,
  PropertyRecord,
  ServiceRecord,
  SessionResponse,
  SupportGrantRow,
  TeamMemberRecord,
  PlatformSubscriptionRow,
  ReconcileReportView,
  TenantResponse,
  TestimonialRecord,
  WebhookEventRow,
} from '../types/index.js';
import type {
  EffectivePlan,
  SessionPayload,
} from '../types/index.js';
import type {
  ContentUsageView,
  PaymentMethodCode,
  PlanFeature,
  PlanLimits,
  UsageSnapshot,
} from '@codeca/shared';

/**
 * Endpoints agrupados por recurso.
 *
 * Concentrar as rotas aqui mantem os componentes livres de URLs soltas e deixa
 * explicito que toda operacao de empresa passa pelo `tenantId` da rota.
 */

const tenantBase = (tenantId: string) => `/api/tenants/${tenantId}`;

export const authApi = {
  session: () => api.get<SessionResponse>('/api/auth/session'),
  register: (body: unknown) =>
    api.post<{ session: SessionPayload | null; csrfToken: string; emailDelivery: { delivered: boolean; reason: string | null } }>(
      '/api/auth/register',
      body,
    ),
  /**
   * Com a verificacao por e-mail ativa, a senha correta responde `code_required`
   * (sem sessao) e o codigo e a 2a etapa; sem ela, entra direto.
   */
  login: (body: unknown) =>
    api.post<
      | { status: 'authenticated'; session: SessionPayload | null; csrfToken: string }
      | { status: 'code_required'; email: string; resendAfterSeconds: number; expiresInSeconds: number }
      /** A conta usa aplicativo autenticador: a 2a etapa e o codigo dele. */
      | { status: 'totp_required'; email: string }
    >('/api/auth/login', body),
  logout: () => api.post<void>('/api/auth/logout'),

  // ------------------------------------ verificacao em duas etapas (TOTP)
  totpState: () =>
    api.get<{ enabled: boolean; pending: boolean; confirmedAt: string | null; recoveryCodesLeft: number }>(
      '/api/auth/totp',
    ),
  /** Gera o segredo. E a UNICA resposta que o traz; nunca volta depois. */
  totpSetup: () => api.post<{ secret: string; otpauthUri: string }>('/api/auth/totp/setup'),
  /** Confirma com um codigo e devolve os codigos de recuperacao, uma vez so. */
  totpConfirm: (code: string) => api.post<{ recoveryCodes: string[] }>('/api/auth/totp/confirm', { code }),
  totpDisable: (body: { password?: string; code?: string }) =>
    api.post<{ enabled: false }>('/api/auth/totp/disable', body),
  totpRecoveryCodes: (body: { password?: string; code?: string }) =>
    api.post<{ recoveryCodes: string[] }>('/api/auth/totp/recovery-codes', body),
  /** 2a etapa do login pelo aplicativo (ou por um codigo de recuperacao). */
  verifyTotp: (code: string) =>
    api.post<{
      status: 'authenticated';
      session: SessionPayload | null;
      csrfToken: string;
      next: string;
      usedRecoveryCode: boolean;
      recoveryCodesLeft: number;
    }>('/api/auth/code/verify-totp', { code }),
  /**
   * Login com Google. O servidor monta a URL (state, PKCE, nonce); o navegador
   * so segue para ela. Nenhum token do Google passa por aqui.
   */
  googleStart: (body: { intent: 'continue'; next?: string } | { intent: 'link'; password: string }) =>
    api.post<{ authorizationUrl: string }>('/api/auth/google/start', body),
  /**
   * Entrar so com o e-mail: pede o codigo de acesso.
   *
   * A resposta e a mesma exista ou nao conta com este e-mail -- de proposito,
   * para a tela nao poder ser usada para descobrir cadastros. Se nao existir,
   * nenhum e-mail sai e a digitacao do codigo falha como codigo invalido.
   */
  codeStart: (body: { email: string; rememberMe: boolean }) =>
    api.post<{ sent: boolean; email: string; resendAfterSeconds: number; expiresInSeconds: number }>(
      '/api/auth/code/start',
      body,
    ),
  /**
   * O codigo enviado por e-mail. Todas estas rotas exigem o comprovante da etapa
   * em andamento (cookie HttpOnly) e nenhuma resposta traz o codigo.
   */
  codeVerify: (body: { code: string }) =>
    api.post<{ status: 'authenticated'; session: SessionPayload | null; csrfToken: string; next: string }>(
      '/api/auth/code/verify',
      body,
    ),
  codeResend: () =>
    api.post<{ sent: boolean; resendAfterSeconds: number; expiresInSeconds: number }>('/api/auth/code/resend'),
  /** Para a tela que chega do Google, sem o e-mail na mao. */
  codePending: () =>
    api.get<{ email: string; resendAfterSeconds: number; expiresInSeconds: number }>('/api/auth/code/pending'),
  codeCancel: () => api.post<void>('/api/auth/code/cancel'),
  googleUnlink: (password: string) => api.post<void>('/api/auth/google/unlink', { password }),
  /** Primeira empresa de quem entrou pelo Google. */
  createCompany: (body: { companyName: string; phone: string; acceptedTerms: boolean }) =>
    api.post<{ tenantId: string; session: SessionPayload | null }>('/api/auth/company', body),
  verifyEmail: (token: string) => api.post<{ verified: boolean }>('/api/auth/verify-email', { token }),
  resendVerification: (email: string) => api.post<{ sent: boolean }>('/api/auth/resend-verification', { email }),
  forgotPassword: (entrada: { email: string; botToken?: string }) =>
    api.post<{ sent: boolean }>('/api/auth/forgot-password', entrada),
  resetPassword: (token: string, password: string) =>
    api.post<{ reset: boolean }>('/api/auth/reset-password', { token, password }),
  acceptInvite: (body: unknown) =>
    api.post<{ session: SessionPayload | null; tenantId: string }>('/api/auth/accept-invite', body),
  updateProfile: (body: { name: string; phone: string }) => api.patch<unknown>('/api/auth/profile', body),
  /**
   * Marcos do guia de primeiro acesso.
   *
   * `false` desfaz: e assim que "Refazer tour" e "Ver primeiros passos", no
   * menu de ajuda, trazem o guia de volta.
   */
  marcosDoGuia: (body: { tourDone?: boolean; checklistDismissed?: boolean }) =>
    api.patch<{ onboarding: { tourDoneAt: string | null; checklistDismissedAt: string | null } }>(
      '/api/auth/onboarding',
      body,
    ),
  changePassword: (body: { currentPassword: string; newPassword: string }) =>
    api.post<{ changed: boolean }>('/api/auth/change-password', body),
  sessions: () =>
    api.get<{ sessions: Array<{ id: string; userAgent: string; createdAt: string; lastUsedAt: string; expiresAt: string; current: boolean }> }>(
      '/api/auth/sessions',
    ),
  revokeOtherSessions: () => api.post<{ revoked: boolean }>('/api/auth/sessions/revoke-others'),
};

/**
 * Autoatendimento: chaves de integracao, modulos e clientes da agencia.
 *
 * Nenhuma resposta aqui traz segredo de chave -- so o resumo, a situacao e as
 * datas. A unica excecao e a rotacao, que devolve o valor novo uma vez.
 */
export const selfServiceApi = {
  keys: (tenantId: string) =>
    api.get<{
      siteId: string;
      keys: Array<{
        id: string;
        kind: 'publishable' | 'secret';
        name: string;
        token: string | null;
        hint: string;
        scopes: string[];
        status: 'ativa' | 'expirando' | 'revogada' | 'expirada';
        createdAt: string;
        lastUsedAt: string | null;
        expiresAt: string | null;
        revokedAt: string | null;
      }>;
      canIssue: boolean;
      issueNotice: string;
      activeKeys: number;
      maxActiveKeys: number;
    }>(`/api/tenants/${tenantId}/integration/keys`),
  /**
   * Emite uma chave para o site desta empresa.
   *
   * O valor completo da chave secreta vem SO nesta resposta: o banco guarda o
   * hash. Quem chama precisa mostrar o token antes de descartar a resposta.
   */
  issueKey: (tenantId: string, corpo: { kind: 'publishable' | 'secret'; name: string }) =>
    api.post<{
      key: { id: string; kind: string; name: string; scopes: string[]; token: string };
      oneTime: boolean;
    }>(`/api/tenants/${tenantId}/integration/keys`, corpo),
  /**
   * As origens autorizadas do site.
   *
   * Sem ao menos uma, a chave publicável não autentica: o par chave+origem é
   * o que conecta um site.
   */
  origins: (tenantId: string) =>
    api.get<{
      siteId: string;
      origins: Array<{ origin: string; note: string; createdAt: string }>;
      maxOrigins: number;
    }>(`/api/tenants/${tenantId}/integration/origins`),
  /** Substitui o conjunto inteiro: o que ficar de fora é removido. */
  saveOrigins: (tenantId: string, origins: Array<{ origin: string; note: string }>) =>
    api.put<{ origins: Array<{ origin: string; note: string }> }>(
      `/api/tenants/${tenantId}/integration/origins`,
      { origins },
    ),
  /**
   * Os tipos de conteudo proprios do site.
   *
   * Devolve habilitados E desabilitados -- a tela de gerenciar precisa dos
   * dois, senao desligar um tipo o faria desaparecer da propria tela.
   */
  contentTypes: (tenantId: string) =>
    api.get<{
      items: Array<{
        key: string;
        name: string;
        description: string;
        kind: 'collection' | 'document';
        icon: string;
        sortOrder: number;
        enabled: boolean;
        records: number;
        fields: Array<{
          fieldKey: string;
          label: string;
          type: string;
          required: boolean;
          help: string;
          options: string[];
          editable: boolean;
        }>;
      }>;
      maxModules: number;
      maxFieldsPerModule: number;
    }>(`/api/tenants/${tenantId}/tipos-de-conteudo`),
  createContentType: (
    tenantId: string,
    corpo: { key: string; name: string; description: string; kind: 'collection' | 'document' },
  ) => api.post<{ module: { key: string } }>(`/api/tenants/${tenantId}/tipos-de-conteudo`, corpo),
  updateContentType: (
    tenantId: string,
    moduleKey: string,
    corpo: { name?: string; description?: string; enabled?: boolean },
  ) =>
    api.patch<{ module: { key: string } }>(
      `/api/tenants/${tenantId}/tipos-de-conteudo/${moduleKey}`,
      corpo,
    ),
  deleteContentType: (tenantId: string, moduleKey: string) =>
    api.delete<void>(`/api/tenants/${tenantId}/tipos-de-conteudo/${moduleKey}`),
  /** Substitui o conjunto de campos. O valor ja escrito nao e apagado. */
  saveContentTypeFields: (
    tenantId: string,
    moduleKey: string,
    fields: Array<{ fieldKey: string; label: string; type: string; required: boolean }>,
  ) =>
    api.put<{ module: unknown }>(
      `/api/tenants/${tenantId}/tipos-de-conteudo/${moduleKey}/campos`,
      { fields },
    ),
  revokeKey: (tenantId: string, keyId: string) =>
    api.delete<{ revoked: true }>(`/api/tenants/${tenantId}/integration/keys/${keyId}`),
  rotateKey: (tenantId: string, keyId: string, graceMinutes: number) =>
    api.post<{ id: string; kind: string; token: string; graceMinutes: number; notice: string }>(
      `/api/tenants/${tenantId}/integration/keys/${keyId}/rotate`,
      { graceMinutes },
    ),

  modules: (tenantId: string) =>
    api.get<{
      siteId: string;
      modules: Array<{
        key: string;
        name: string;
        description: string;
        enabled: boolean;
        dependsOn: Array<{ key: string; name: string; enabled: boolean }>;
        manageable: boolean;
      }>;
      plan: { code: string; name: string; panelIncluded: boolean };
      notice: string | null;
    }>(`/api/tenants/${tenantId}/integration/modules`),
  toggleModule: (tenantId: string, moduleKey: string, enabled: boolean, preview = false) =>
    api.patch<{
      preview: boolean;
      changed?: boolean;
      enabled?: boolean;
      current?: boolean;
      impacto: {
        moduleName: string;
        records: number;
        warnings: string[];
        missingDependencies: Array<{ key: string; name: string }>;
        dependents: Array<{ key: string; name: string }>;
      };
    }>(`/api/tenants/${tenantId}/integration/modules/${moduleKey}`, { enabled, preview }),

  clients: (tenantId: string) =>
    api.get<{
      clients: Array<{
        id: string;
        name: string;
        contactName: string;
        contactEmail: string;
        contactPhone: string;
        notes: string;
        archivedAt: string | null;
        projects: Array<{ id: string; name: string }>;
      }>;
      unassigned: Array<{ id: string; name: string }>;
    }>(`/api/tenants/${tenantId}/clients`),
  createClient: (tenantId: string, body: unknown) =>
    api.post<{ client: { id: string; name: string } }>(`/api/tenants/${tenantId}/clients`, body),
  updateClient: (tenantId: string, clientId: string, body: unknown) =>
    api.patch<{ client: { id: string; name: string } }>(`/api/tenants/${tenantId}/clients/${clientId}`, body),
  assignClient: (tenantId: string, siteId: string, clientId: string | null) =>
    api.patch<{ site: { id: string; clientId: string | null } }>(
      `/api/tenants/${tenantId}/sites/${siteId}/client`,
      { clientId },
    ),
};

export const tenantApi = {
  detail: (tenantId: string) => api.get<TenantResponse>(tenantBase(tenantId)),
  overview: (tenantId: string) => api.get<OverviewResponse>(`${tenantBase(tenantId)}/overview`),
  /** Quanto do limite geral de conteudos cadastrados a empresa ja usou. */
  contentUsage: (tenantId: string) =>
    api.get<ContentUsageView>(`${tenantBase(tenantId)}/content-usage`),
  update: (tenantId: string, body: unknown) => api.patch<unknown>(tenantBase(tenantId), body),
  /**
   * Direitos do titular (LGPD): levar os dados embora, e mandar apagar.
   *
   * A exportacao devolve o JSON inteiro; a tela o transforma em arquivo. A
   * exclusao nao tem volta, e por isso pede o nome da empresa digitado e a
   * senha de quem pede.
   */
  exportData: (tenantId: string) => api.get<Record<string, unknown>>(`${tenantBase(tenantId)}/dados`),
  deletionPreview: (tenantId: string) =>
    api.get<{
      displayName: string;
      removidos: Record<string, number>;
      /** Assinatura que sera cancelada na ValidaPay antes da exclusao. */
      cobranca: { assinaturaAtiva: boolean; acessoPagoAte: string | null };
    }>(`${tenantBase(tenantId)}/exclusao/resumo`),
  remove: (tenantId: string, body: { confirmacao: string; password?: string }) =>
    api.delete<{
      removidos: Record<string, number>;
      arquivos: { apagados: number; falharam: number };
      contaRemovida: boolean;
    }>(tenantBase(tenantId), body),
  updateContact: (tenantId: string, body: unknown) => api.patch<unknown>(`${tenantBase(tenantId)}/contact`, body),
  plan: (tenantId: string) =>
    api.get<{
      plan: EffectivePlan;
      usage: UsageSnapshot;
      subscription: {
        status: string;
        currentPeriodStart: string | null;
        currentPeriodEnd: string | null;
        trialEndsAt: string | null;
      } | null;
      availablePlans: Array<{ code: string; name: string; description: string; priceCents: number; limits: PlanLimits }>;
      selfServiceUpgrade: boolean;
    }>(`${tenantBase(tenantId)}/plan`),
};

export const memberApi = {
  list: (tenantId: string) => api.get<{ members: MemberRecord[]; roles: string[] }>(`${tenantBase(tenantId)}/members`),
  invite: (tenantId: string, body: { email: string; role: string; name: string }) =>
    api.post<{ invited: boolean; emailDelivery: { delivered: boolean; reason: string | null } }>(
      `${tenantBase(tenantId)}/members/invite`,
      body,
    ),
  updateRole: (tenantId: string, membershipId: string, role: string) =>
    api.patch<unknown>(`${tenantBase(tenantId)}/members/${membershipId}`, { role }),
  remove: (tenantId: string, membershipId: string) =>
    api.delete<void>(`${tenantBase(tenantId)}/members/${membershipId}`),
};

export const propertyApi = {
  list: (tenantId: string, params: Record<string, string | number | undefined> = {}) =>
    api.get<Paginated<PropertyRecord>>(`${tenantBase(tenantId)}/properties${query(params)}`),
  detail: (tenantId: string, propertyId: string) =>
    api.get<{ property: PropertyRecord }>(`${tenantBase(tenantId)}/properties/${propertyId}`),
  facets: (tenantId: string) =>
    api.get<{ cities: string[]; neighborhoods: string[] }>(
      `${tenantBase(tenantId)}/properties/facets`,
    ),
  create: (tenantId: string, body: unknown) =>
    api.post<{ property: PropertyRecord }>(`${tenantBase(tenantId)}/properties`, body),
  update: (tenantId: string, propertyId: string, body: unknown) =>
    api.patch<{ property: PropertyRecord }>(`${tenantBase(tenantId)}/properties/${propertyId}`, body),
  remove: (tenantId: string, propertyId: string) =>
    api.delete<void>(`${tenantBase(tenantId)}/properties/${propertyId}`),
  reorder: (tenantId: string, ids: string[]) =>
    api.post<unknown>(`${tenantBase(tenantId)}/properties/reorder`, { ids }),
};

export const projectApi = {
  list: (tenantId: string, params: Record<string, string | number | undefined> = {}) =>
    api.get<Paginated<ProjectRecord>>(`${tenantBase(tenantId)}/projects${query(params)}`),
  detail: (tenantId: string, projectId: string) =>
    api.get<{ project: ProjectRecord; updates: ProjectUpdateRecord[] }>(
      `${tenantBase(tenantId)}/projects/${projectId}`,
    ),
  create: (tenantId: string, body: unknown) =>
    api.post<{ project: ProjectRecord }>(`${tenantBase(tenantId)}/projects`, body),
  update: (tenantId: string, projectId: string, body: unknown) =>
    api.patch<{ project: ProjectRecord }>(`${tenantBase(tenantId)}/projects/${projectId}`, body),
  remove: (tenantId: string, projectId: string) => api.delete<void>(`${tenantBase(tenantId)}/projects/${projectId}`),
  addUpdate: (tenantId: string, projectId: string, body: unknown) =>
    api.post<{ update: ProjectUpdateRecord }>(`${tenantBase(tenantId)}/projects/${projectId}/updates`, body),
  removeUpdate: (tenantId: string, projectId: string, updateId: string) =>
    api.delete<void>(`${tenantBase(tenantId)}/projects/${projectId}/updates/${updateId}`),
};

/**
 * Historico de conteudo: ver versoes anteriores e voltar a elas.
 *
 * Um cliente so para as doze entidades versionadas, porque as rotas sao
 * genericas: `entityType` + `entityId`. Um cliente por modulo seria doze
 * copias da mesma chamada.
 */
export const historicoApi = {
  lista: (tenantId: string, entityType: string, entityId: string, page = 1) =>
    api.get<{
      items: Array<{
        id: string;
        criadaEm: string;
        autor: string;
        origem: string;
        camposAlterados: string[];
      }>;
      page: number;
      pageSize: number;
      total: number;
      totalPages: number;
      /** Quantas versoes a plataforma guarda. A tela diz ao cliente. */
      maxVersoes: number;
    }>(`/api/tenants/${tenantId}/historico/${entityType}/${entityId}${query({ page })}`),

  versao: (tenantId: string, versaoId: string) =>
    api.get<{
      versao: {
        id: string;
        entityType: string;
        entityId: string;
        criadaEm: string;
        autor: string;
        origem: string;
        camposAlterados: string[];
        /** Como o registro ESTAVA. E o que a tela mostra como "era assim". */
        instantaneo: Record<string, unknown>;
      };
    }>(`/api/tenants/${tenantId}/historico/versao/${versaoId}`),

  /**
   * Volta o registro ao estado da versao.
   *
   * `confirmado` nao e formalidade da tela: sem ele a rota responde 422. Quem
   * recusa e o schema do servidor.
   */
  restaurar: (tenantId: string, versaoId: string) =>
    api.post<{
      entityType: string;
      entityId: string;
      camposRestaurados: string[];
      /** Campos da versao que o tipo de conteudo nao tem mais. A tela mostra. */
      camposIgnorados: string[];
    }>(`/api/tenants/${tenantId}/historico/versao/${versaoId}/restaurar`, { confirmado: true }),
};

export const contentApi = {
  services: (tenantId: string, params: Record<string, string | number | undefined> = {}) =>
    api.get<Paginated<ServiceRecord>>(`${tenantBase(tenantId)}/services${query(params)}`),
  createService: (tenantId: string, body: unknown) =>
    api.post<{ service: ServiceRecord }>(`${tenantBase(tenantId)}/services`, body),
  updateService: (tenantId: string, id: string, body: unknown) =>
    api.patch<{ service: ServiceRecord }>(`${tenantBase(tenantId)}/services/${id}`, body),
  removeService: (tenantId: string, id: string) => api.delete<void>(`${tenantBase(tenantId)}/services/${id}`),

  testimonials: (tenantId: string, params: Record<string, string | number | undefined> = {}) =>
    api.get<Paginated<TestimonialRecord>>(`${tenantBase(tenantId)}/testimonials${query(params)}`),
  createTestimonial: (tenantId: string, body: unknown) =>
    api.post<{ testimonial: TestimonialRecord }>(`${tenantBase(tenantId)}/testimonials`, body),
  updateTestimonial: (tenantId: string, id: string, body: unknown) =>
    api.patch<{ testimonial: TestimonialRecord }>(`${tenantBase(tenantId)}/testimonials/${id}`, body),
  removeTestimonial: (tenantId: string, id: string) =>
    api.delete<void>(`${tenantBase(tenantId)}/testimonials/${id}`),

  team: (tenantId: string) => api.get<{ members: TeamMemberRecord[] }>(`${tenantBase(tenantId)}/team`),
  createTeamMember: (tenantId: string, body: unknown) =>
    api.post<{ member: TeamMemberRecord }>(`${tenantBase(tenantId)}/team`, body),
  updateTeamMember: (tenantId: string, id: string, body: unknown) =>
    api.patch<{ member: TeamMemberRecord }>(`${tenantBase(tenantId)}/team/${id}`, body),
  removeTeamMember: (tenantId: string, id: string) => api.delete<void>(`${tenantBase(tenantId)}/team/${id}`),

  faqs: (tenantId: string) => api.get<{ faqs: FaqRecord[] }>(`${tenantBase(tenantId)}/faqs`),
  createFaq: (tenantId: string, body: unknown) => api.post<{ faq: FaqRecord }>(`${tenantBase(tenantId)}/faqs`, body),
  updateFaq: (tenantId: string, id: string, body: unknown) =>
    api.patch<{ faq: FaqRecord }>(`${tenantBase(tenantId)}/faqs/${id}`, body),
  removeFaq: (tenantId: string, id: string) => api.delete<void>(`${tenantBase(tenantId)}/faqs/${id}`),

  reorder: (tenantId: string, entity: 'services' | 'testimonials' | 'team' | 'faqs', ids: string[]) =>
    api.post<unknown>(`${tenantBase(tenantId)}/content/${entity}/reorder`, { ids }),
};

/**
 * Modulos do site e conteudo dos de instancia unica.
 *
 * O painel pergunta aqui o que desenhar. Nenhuma tela do cliente decide
 * sozinha o que mostrar: a resposta vem do site configurado pela CODECA IA.
 */
/**
 * Conteudo dos modulos criados para o site.
 *
 * Uma API generica em vez de uma por modulo, pelo mesmo motivo da rota: a
 * existencia do modulo e dado, e nao ha o que escrever antes de o modulo
 * existir.
 */
export const customModuleApi = {
  list: (tenantId: string) =>
    api.get<{ items: CustomModuleSummary[] }>(`${tenantBase(tenantId)}/custom-modules`),

  records: (
    tenantId: string,
    moduleKey: string,
    params: Record<string, string | number | boolean | null | undefined> = {},
  ) =>
    api.get<Paginated<CustomRecordRow> & { module: CustomModuleSummary }>(
      `${tenantBase(tenantId)}/custom/${moduleKey}${query(params)}`,
    ),

  record: (tenantId: string, moduleKey: string, recordId: string) =>
    api.get<{
      record: CustomRecordRow;
      module: CustomModuleSummary;
      fields: SiteModuleFieldView[];
    }>(`${tenantBase(tenantId)}/custom/${moduleKey}/${recordId}`),

  create: (tenantId: string, moduleKey: string, body: Record<string, unknown>) =>
    api.post<{ record: CustomRecordRow }>(`${tenantBase(tenantId)}/custom/${moduleKey}`, body),

  update: (tenantId: string, moduleKey: string, recordId: string, body: Record<string, unknown>) =>
    api.patch<{ record: CustomRecordRow }>(
      `${tenantBase(tenantId)}/custom/${moduleKey}/${recordId}`,
      body,
    ),

  remove: (tenantId: string, moduleKey: string, recordId: string) =>
    api.delete<void>(`${tenantBase(tenantId)}/custom/${moduleKey}/${recordId}`),

  document: (tenantId: string, moduleKey: string) =>
    api.get<{
      module: CustomModuleSummary;
      record: CustomRecordRow | null;
      fields: SiteModuleFieldView[];
    }>(`${tenantBase(tenantId)}/custom/${moduleKey}/document`),

  saveDocument: (tenantId: string, moduleKey: string, body: Record<string, unknown>) =>
    api.put<{ record: CustomRecordRow }>(
      `${tenantBase(tenantId)}/custom/${moduleKey}/document`,
      body,
    ),
};

export const moduleApi = {
  list: (tenantId: string) =>
    api.get<SiteModulesResponse>(`${tenantBase(tenantId)}/modules`),

  document: (tenantId: string, moduleKey: string) =>
    api.get<ModuleDocumentResponse>(`${tenantBase(tenantId)}/modules/${moduleKey}/document`),

  saveDocument: (tenantId: string, moduleKey: string, body: Record<string, unknown>) =>
    api.put<{ moduleKey: string; data: Record<string, unknown> }>(
      `${tenantBase(tenantId)}/modules/${moduleKey}/document`,
      body,
    ),
};

/**
 * Consulta de endereco: CEP, coordenada e busca por texto.
 *
 * Passa pela nossa API, e nao direto do navegador, por causa da CSP
 * (`connect-src 'self'`) e do `User-Agent` que o Nominatim exige -- ver
 * `apps/api/src/lib/endereco.ts`.
 */
export interface EnderecoEncontrado {
  cep: string;
  addressLine: string;
  neighborhood: string;
  city: string;
  state: string;
  latitude: number | null;
  longitude: number | null;
}

export const enderecoApi = {
  porCep: (tenantId: string, cep: string) =>
    api.get<EnderecoEncontrado>(`${tenantBase(tenantId)}/endereco/cep/${encodeURIComponent(cep)}`),

  porCoordenada: (tenantId: string, lat: number, lon: number) =>
    api.get<EnderecoEncontrado>(`${tenantBase(tenantId)}/endereco/coordenada?lat=${lat}&lon=${lon}`),

  buscar: (tenantId: string, termo: string) =>
    api.get<{ items: Array<EnderecoEncontrado & { descricao: string }> }>(
      `${tenantBase(tenantId)}/endereco/busca?q=${encodeURIComponent(termo)}`,
    ),
};

export const bannerApi = {
  list: (tenantId: string) =>
    api.get<{ items: BannerRecord[] }>(`${tenantBase(tenantId)}/banners`),

  create: (tenantId: string, body: unknown) =>
    api.post<{ banner: BannerRecord }>(`${tenantBase(tenantId)}/banners`, body),

  update: (tenantId: string, bannerId: string, body: unknown) =>
    api.patch<{ banner: BannerRecord }>(`${tenantBase(tenantId)}/banners/${bannerId}`, body),

  remove: (tenantId: string, bannerId: string) =>
    api.delete<void>(`${tenantBase(tenantId)}/banners/${bannerId}`),
};

export const mediaApi = {
  list: (tenantId: string, params: Record<string, string | number | boolean | undefined> = {}) =>
    api.get<Paginated<MediaAssetRecord> & { tags: string[] }>(`${tenantBase(tenantId)}/media${query(params)}`),
  usage: (tenantId: string) =>
    api.get<{
      storageBytes: number;
      storageLimitBytes: number;
      storageLabel: string;
      maxUploadBytes: number;
      blobConfigured: boolean;
    }>(`${tenantBase(tenantId)}/media/usage`),
  upload: (tenantId: string, formData: FormData) =>
    api.upload<{ asset: MediaAssetRecord }>(`${tenantBase(tenantId)}/media`, formData),
  update: (tenantId: string, mediaId: string, body: { alt?: string; title?: string; tag?: string }) =>
    api.patch<{ asset: MediaAssetRecord }>(`${tenantBase(tenantId)}/media/${mediaId}`, body),
  assetUsage: (tenantId: string, mediaId: string) =>
    api.get<{ usage: { total: number }; description: string[] }>(`${tenantBase(tenantId)}/media/${mediaId}/usage`),
  remove: (tenantId: string, mediaId: string) => api.delete<void>(`${tenantBase(tenantId)}/media/${mediaId}`),
};

export const leadApi = {
  list: (tenantId: string, params: Record<string, string | number | undefined> = {}) =>
    api.get<Paginated<LeadRecord> & { statuses: string[]; exportEnabled: boolean }>(
      `${tenantBase(tenantId)}/leads${query(params)}`,
    ),
  detail: (tenantId: string, leadId: string) =>
    api.get<{ lead: LeadRecord; notes: LeadNoteRecord[] }>(`${tenantBase(tenantId)}/leads/${leadId}`),
  update: (tenantId: string, leadId: string, body: { status?: string; assignedToUserId?: string | null }) =>
    api.patch<unknown>(`${tenantBase(tenantId)}/leads/${leadId}`, body),
  addNote: (tenantId: string, leadId: string, note: string) =>
    api.post<{ note: LeadNoteRecord }>(`${tenantBase(tenantId)}/leads/${leadId}/notes`, { note }),
  remove: (tenantId: string, leadId: string) => api.delete<void>(`${tenantBase(tenantId)}/leads/${leadId}`),
  exportCsv: (tenantId: string) => api.get<string>(`${tenantBase(tenantId)}/leads/export`, { raw: true }),
};

export const domainApi = {
  list: (tenantId: string) =>
    api.get<{
      domains: DomainRecord[];
      limits: { maxDomains: number; planName: string };
      customDomainAvailable: boolean;
      providerConfigured: boolean;
      hosting: DomainHosting;
    }>(`${tenantBase(tenantId)}/domains`),
  add: (tenantId: string, domain: string) =>
    api.post<{
      domain: DomainRecord;
      message: string;
      dns: DomainRecord['dns'];
      hosting: DomainHosting;
    }>(`${tenantBase(tenantId)}/domains`, { domain }),
  verify: (tenantId: string, domainId: string) =>
    api.post<{
      domain: DomainRecord | null;
      message: string;
      dns: DomainRecord['dns'];
      hosting: DomainHosting;
    }>(`${tenantBase(tenantId)}/domains/${domainId}/verify`),
  setPrimary: (tenantId: string, domainId: string) =>
    api.post<unknown>(`${tenantBase(tenantId)}/domains/${domainId}/primary`),
  remove: (tenantId: string, domainId: string) => api.delete<void>(`${tenantBase(tenantId)}/domains/${domainId}`),
};

/** Produtos, categorias e galerias. */
export const catalogApi = {
  products: (tenantId: string, params: Record<string, string | number | undefined> = {}) =>
    api.get<Paginated<ProductRecord>>(`${tenantBase(tenantId)}/products${query(params)}`),
  product: (tenantId: string, id: string) =>
    api.get<{ product: ProductRecord }>(`${tenantBase(tenantId)}/products/${id}`),
  createProduct: (tenantId: string, body: unknown) =>
    api.post<{ product: ProductRecord }>(`${tenantBase(tenantId)}/products`, body),
  updateProduct: (tenantId: string, id: string, body: unknown) =>
    api.patch<{ product: ProductRecord }>(`${tenantBase(tenantId)}/products/${id}`, body),
  removeProduct: (tenantId: string, id: string) =>
    api.delete<void>(`${tenantBase(tenantId)}/products/${id}`),

  categories: (tenantId: string) =>
    api.get<{ items: CategoryRecord[] }>(`${tenantBase(tenantId)}/categories`),
  createCategory: (tenantId: string, body: unknown) =>
    api.post<{ category: CategoryRecord }>(`${tenantBase(tenantId)}/categories`, body),
  updateCategory: (tenantId: string, id: string, body: unknown) =>
    api.patch<{ category: CategoryRecord }>(`${tenantBase(tenantId)}/categories/${id}`, body),
  removeCategory: (tenantId: string, id: string) =>
    api.delete<void>(`${tenantBase(tenantId)}/categories/${id}`),

  galleries: (tenantId: string) =>
    api.get<{ items: GalleryRecord[] }>(`${tenantBase(tenantId)}/galleries`),
  createGallery: (tenantId: string, body: unknown) =>
    api.post<{ gallery: GalleryRecord }>(`${tenantBase(tenantId)}/galleries`, body),
  updateGallery: (tenantId: string, id: string, body: unknown) =>
    api.patch<{ gallery: GalleryRecord }>(`${tenantBase(tenantId)}/galleries/${id}`, body),
  removeGallery: (tenantId: string, id: string) =>
    api.delete<void>(`${tenantBase(tenantId)}/galleries/${id}`),
};

/**
 * Chamados de suporte da empresa.
 *
 * Nenhuma destas rotas depende do assistente de IA: o chamado existe e
 * funciona com a IA desligada ou fora do ar.
 */
export const suporteApi = {
  listar: (tenantId: string, params: Record<string, string | number | undefined> = {}) =>
    api.get<Paginated<ChamadoResumo>>(`${tenantBase(tenantId)}/suporte/chamados${query(params)}`),
  detalhe: (tenantId: string, ticketId: string) =>
    api.get<ChamadoDetalhe>(`${tenantBase(tenantId)}/suporte/chamados/${ticketId}`),
  abrir: (tenantId: string, corpo: { assunto: string; categoria: string; corpo: string; origemUrl: string }) =>
    api.post<{ id: string; numero: number }>(`${tenantBase(tenantId)}/suporte/chamados`, corpo),
  responder: (tenantId: string, ticketId: string, corpo: string) =>
    api.post<void>(`${tenantBase(tenantId)}/suporte/chamados/${ticketId}/mensagens`, { corpo }),
  encerrar: (tenantId: string, ticketId: string) =>
    api.post<void>(`${tenantBase(tenantId)}/suporte/chamados/${ticketId}/encerrar`, {}),
};

/** A fila de atendimento, no painel mestre. */
export const chamadosDaPlataformaApi = {
  /**
   * A fila, com a contagem de cada visao.
   *
   * As contagens vem junto da lista, e nao de outra rota: quem atende decide
   * para onde olhar ao mesmo tempo em que olha, e numeros que chegam depois
   * fazem a tela pular.
   */
  listar: (params: Record<string, string | number | undefined> = {}) =>
    api.get<Paginated<ChamadoResumo> & { contagens: Record<string, number> }>(
      `/api/platform/chamados${query(params)}`,
    ),
  /** So os numeros, para o sinal na barra. Leve: e pedido em toda tela. */
  pendencias: () => api.get<Record<string, number>>('/api/platform/chamados/pendencias'),
  detalhe: (ticketId: string) => api.get<ChamadoDetalhe>(`/api/platform/chamados/${ticketId}`),
  responder: (ticketId: string, corpo: string) =>
    api.post<void>(`/api/platform/chamados/${ticketId}/mensagens`, { corpo }),
  atualizar: (ticketId: string, corpo: { status?: string; prioridade?: string; categoria?: string }) =>
    api.patch<void>(`/api/platform/chamados/${ticketId}`, corpo),
};

/**
 * A conversa com o assistente de suporte.
 *
 * Tudo passa por `tenantId`: a empresa esta no endereco, e o servidor confere
 * a participacao de quem esta logado nela.
 */
export const conversaApi = {
  listar: (tenantId: string) =>
    api.get<{ conversas: ConversaResumo[]; assistenteAtivo: boolean }>(
      `/api/tenants/${tenantId}/suporte/conversas`,
    ),
  detalhe: (tenantId: string, conversaId: string) =>
    api.get<ConversaDetalhe>(`/api/tenants/${tenantId}/suporte/conversas/${conversaId}`),
  abrir: (tenantId: string, corpo: { pergunta: string; origemUrl?: string }) =>
    api.post<RespostaDaConversa & { id: string }>(`/api/tenants/${tenantId}/suporte/conversas`, corpo),
  perguntar: (tenantId: string, conversaId: string, pergunta: string) =>
    api.post<RespostaDaConversa>(
      `/api/tenants/${tenantId}/suporte/conversas/${conversaId}/mensagens`,
      { pergunta },
    ),
  escalar: (tenantId: string, conversaId: string, corpo: { categoria: string; motivo: string }) =>
    api.post<{ ticketId: string; numero: number }>(
      `/api/tenants/${tenantId}/suporte/conversas/${conversaId}/escalar`,
      corpo,
    ),
  excluir: (tenantId: string, conversaId: string) =>
    api.delete<void>(`/api/tenants/${tenantId}/suporte/conversas/${conversaId}`),
};

/**
 * A base de conhecimento, no painel mestre.
 *
 * `experimentar` nao e enfeite: e a unica forma de saber se a base RESPONDE,
 * que e diferente de os artigos existirem. Ela consulta o mesmo caminho que o
 * assistente vai usar.
 */
export const baseDeConhecimentoApi = {
  listar: (params: Record<string, string | number | undefined> = {}) =>
    api.get<{ artigos: ArtigoResumo[]; publicados: number; faltamImportar: number }>(
      `/api/platform/base-de-conhecimento${query(params)}`,
    ),
  detalhe: (artigoId: string) =>
    api.get<ArtigoDetalhe & { trechos: ArtigoTrecho[] }>(`/api/platform/base-de-conhecimento/${artigoId}`),
  criar: (corpo: { titulo: string; conteudo: string; categoria: string; publicado?: boolean }) =>
    api.post<{ id: string; slug: string }>('/api/platform/base-de-conhecimento', corpo),
  alterar: (
    artigoId: string,
    corpo: { titulo?: string; conteudo?: string; categoria?: string; publicado?: boolean },
  ) => api.patch<void>(`/api/platform/base-de-conhecimento/${artigoId}`, corpo),
  importar: () =>
    api.post<{ importados: number; jaExistiam: number }>('/api/platform/base-de-conhecimento/importar', {}),
  /**
   * As configuracoes do assistente.
   *
   * A chave da API nunca vem por aqui -- `temChave` diz apenas se existe uma.
   */
  configuracoes: () =>
    api.get<{
      guardado: { iaAtiva: boolean; modelo: string; timeoutMs: number; trechosPorResposta: number };
      efetivo: { ativo: boolean; modelo: string; timeoutMs: number; trechosPorResposta: number };
      temChave: boolean;
      ambientePermite: boolean;
    }>('/api/platform/suporte/configuracoes'),
  salvarConfiguracoes: (corpo: {
    iaAtiva: boolean;
    modelo: string;
    timeoutMs: number;
    trechosPorResposta: number;
  }) => api.put<void>('/api/platform/suporte/configuracoes', corpo),
  /**
   * Tenta uma resposta de verdade e devolve o motivo da falha.
   *
   * Faz UMA chamada paga ao provedor, por isso so sai de um clique.
   */
  testarAssistente: () =>
    api.post<{
      ok: boolean;
      modelo: string;
      motivo: string | null;
      detalhe?: string;
      amostra?: string;
    }>('/api/platform/suporte/configuracoes/testar', {}),
  experimentar: (pergunta: string) =>
    api.get<{ pergunta: string; trechos: TrechoRecuperado[] }>(
      `/api/platform/base-de-conhecimento/experimentar/consulta${query({ pergunta })}`,
    ),
};

export const platformApi = {
  overview: () =>
    api.get<{
      tenants: { total: number; active: number; trialing: number; suspended: number };
      users: number;
      domains: { total: number; active: number; pending: number; registered: number };
      storageBytes: number;
      leadsLast30Days: number;
      byPlan: Array<{ planCode: string; planName: string; tenants: number }>;
      recentTenants: Array<{ id: string; displayName: string; slug: string; status: string; createdAt: string }>;
    }>('/api/platform/overview'),
  /**
   * O envio de e-mail funciona? Pergunta ao provedor, em leitura.
   *
   * Nenhum campo traz a chave: so o veredito, o remetente e os dominios
   * cadastrados no provedor.
   */
  emailStatus: () =>
    api.get<{
      configured: boolean;
      from: string;
      senderDomain: string | null;
      senderVerified: boolean | null;
      hint: string | null;
      probe: {
        ok: boolean;
        reason?: string;
        status?: number;
        domains?: Array<{ name: string; status: string; region?: string }>;
      } | null;
    }>('/api/platform/email-status'),
  /** Envia uma mensagem de teste para o proprio e-mail de quem pediu. */
  emailTest: () =>
    api.post<{ delivered: boolean; reason: string | null; to: string }>('/api/platform/email-test'),
  tenants: (params: Record<string, string | number | undefined> = {}) =>
    api.get<Paginated<PlatformTenantRow>>(`/api/platform/tenants${query(params)}`),
  tenantDetail: (tenantId: string) =>
    api.get<{
      tenant: Record<string, unknown>;
      plan: EffectivePlan;
      usage: UsageSnapshot;
      members: Array<{ role: string; status: string; email: string; name: string; lastLoginAt: string | null }>;
      domains: DomainRecord[];
      supportGrant: { id: string; reason: string; expiresAt: string } | null;
    }>(`/api/platform/tenants/${tenantId}`),
  createTenant: (body: unknown) => api.post<{ tenantId: string; slug: string }>('/api/platform/tenants', body),
  updateTenant: (tenantId: string, body: unknown) => api.patch<unknown>(`/api/platform/tenants/${tenantId}`, body),
  plans: () => api.get<{ plans: PlanRecord[] }>('/api/platform/plans'),

  segments: () => api.get<{ items: SegmentRecord[] }>('/api/platform/segments'),
  createSegment: (body: unknown) =>
    api.post<{ segment: SegmentRecord }>('/api/platform/segments', body),
  updateSegment: (segmentId: string, body: unknown) =>
    api.patch<{ segment: SegmentRecord }>(`/api/platform/segments/${segmentId}`, body),
  deleteSegment: (segmentId: string) =>
    api.delete<void>(`/api/platform/segments/${segmentId}`),
  createPlan: (body: unknown) => api.post<{ plan: PlanRecord }>('/api/platform/plans', body),
  updatePlan: (planId: string, body: unknown) => api.patch<{ plan: PlanRecord }>(`/api/platform/plans/${planId}`, body),
  domains: () =>
    api.get<{
      domains: Array<DomainRecord & { tenantId: string; tenantName: string }>;
      providerConfigured: boolean;
    }>('/api/platform/domains'),
  setPlatformRole: (userId: string, platformRole: 'none' | 'platform_admin') =>
    api.post<unknown>('/api/platform/users/platform-role', { userId, platformRole }),
  grantSupportAccess: (body: { tenantId: string; reason: string; expiresInMinutes: number; readOnly: true }) =>
    api.post<{ grant: { id: string; expiresAt: string; readOnly: boolean } | null }>(
      '/api/platform/support-access',
      body,
    ),
  revokeSupportAccess: (grantId: string) => api.delete<void>(`/api/platform/support-access/${grantId}`),
  supportGrants: () => api.get<{ grants: SupportGrantRow[] }>('/api/platform/support-access'),
  audit: (params: Record<string, string | number | undefined> = {}) =>
    api.get<Paginated<AuditLogRow>>(`/api/platform/audit${query(params)}`),
};

/**
 * Cobranca da empresa.
 *
 * Nenhuma rota aqui envia valor: o cliente escolhe plano e forma de pagamento,
 * e o preco vem do banco, no servidor.
 */
export const billingApi = {
  overview: (tenantId: string) => api.get<BillingOverview>(`${tenantBase(tenantId)}/billing`),
  checkout: (tenantId: string, body: { planId: string; paymentMethod: PaymentMethodCode }) =>
    api.post<{
      checkoutUrl: string;
      checkoutSessionId: string;
      reused: boolean;
      planName: string;
      priceLabel: string;
      paymentMethod: PaymentMethodCode;
      notice: string | null;
      message: string;
    }>(`${tenantBase(tenantId)}/billing/checkout`, body),
  charges: (tenantId: string, params: Record<string, string | number | undefined> = {}) =>
    api.get<Paginated<ChargeView>>(`${tenantBase(tenantId)}/billing/charges${query(params)}`),
  charge: (tenantId: string, chargeId: string) =>
    api.get<{ charge: ChargeView }>(`${tenantBase(tenantId)}/billing/charges/${chargeId}`),
  refreshCharge: (tenantId: string, chargeId: string) =>
    api.post<{ charge: ChargeView }>(`${tenantBase(tenantId)}/billing/charges/${chargeId}/refresh`),
  refresh: (tenantId: string) =>
    api.post<{
      state: string;
      stateLabel?: string;
      publicationState: string;
      synced: boolean;
      updated?: boolean;
      divergence?: string | null;
    }>(`${tenantBase(tenantId)}/billing/refresh`),
  changePlan: (tenantId: string, body: { planId: string; preview: boolean }) =>
    api.post<{
      preview: boolean;
      planName: string;
      priceLabel?: string;
      mode: string | null;
      chargeNowCents?: number | null;
      creditCents?: number | null;
      effectiveCycleNumber?: number | null;
      warnings?: string[];
      chargeId?: string | null;
      message?: string;
    }>(`${tenantBase(tenantId)}/billing/change-plan`, body),
  changePaymentMethod: (tenantId: string, body: { paymentMethod: 'pix' | 'boleto' }) =>
    api.post<{
      changed: boolean;
      paymentMethod: 'pix' | 'boleto';
      paymentMethodLabel: string;
      automaticRenewal: boolean;
      message: string;
    }>(`${tenantBase(tenantId)}/billing/payment-method`, body),
  /** Com `preview: true` so simula: o servidor nao altera nada. */
  changeDueDay: (tenantId: string, body: { billingDay: number; prorata: boolean; preview: boolean }) =>
    api.post<{
      preview: boolean;
      changed: boolean;
      currentBillingDay: number | null;
      newBillingDay: number;
      currentNextDueDate: string | null;
      newNextDueDate: string | null;
      deltaDays: number;
      /** Positivo: pago a mais na proxima cobranca. Negativo: desconto. */
      prorataAmountCents: number;
      prorataApplied: boolean;
      recurringAmountCents: number;
      issuesImmediately: boolean;
      warnings: string[];
      message?: string;
    }>(`${tenantBase(tenantId)}/billing/due-day`, body),
  cancel: (tenantId: string, body: { reason: string; mode: 'period_end' | 'immediate' }) =>
    api.post<{
      immediate: boolean;
      effectiveAt: string | null;
      state: string;
      stateLabel: string;
      publicationState: string;
      message: string;
    }>(`${tenantBase(tenantId)}/billing/cancel`, body),
  undoCancel: (tenantId: string) =>
    api.delete<{ state: string; stateLabel: string; message: string }>(
      `${tenantBase(tenantId)}/billing/cancel`,
    ),
};

/** Cobranca no painel mestre da plataforma. */
export const platformBillingApi = {
  overview: () =>
    api.get<{
      subscriptions: Record<string, number>;
      paidLast30Days: { amountCents: number; amountLabel: string; count: number };
      openCharges: number;
      webhooks: { failed: number; pending: number };
      plans: Array<{
        id: string;
        code: string;
        name: string;
        priceCents: number;
        priceLabel: string;
        externalPriceId: string | null;
        externalSyncedAt: string | null;
        externalSyncError: string;
        isActive: boolean;
        billable: boolean;
        synced: boolean;
      }>;
      provider: {
        configured: boolean;
        environment: string | null;
        webhooksConfigured: boolean;
        reconciliationConfigured: boolean;
      };
    }>('/api/platform/billing/overview'),
  subscriptions: (params: Record<string, string | number | undefined> = {}) =>
    api.get<Paginated<PlatformSubscriptionRow>>(`/api/platform/billing/subscriptions${query(params)}`),
  charges: (params: Record<string, string | number | undefined> = {}) =>
    api.get<Paginated<ChargeView & { tenantId: string; tenantName: string; tenantSlug: string }>>(
      `/api/platform/billing/charges${query(params)}`,
    ),
  webhooks: (params: Record<string, string | number | undefined> = {}) =>
    api.get<{ items: WebhookEventRow[]; page: number; pageSize: number }>(
      `/api/platform/billing/webhooks${query(params)}`,
    ),
  replayWebhook: (eventId: string) =>
    api.post<{ status: string; outcome: string; detail: string; tenantId: string | null }>(
      '/api/platform/billing/webhooks/replay',
      { eventId },
    ),
  reconcile: (body: { tenantId?: string; force: boolean; limit: number }) =>
    api.post<ReconcileReportView>('/api/platform/billing/reconcile', body),
  publicationHold: (body: { siteId: string; hold: boolean; reason: string }) =>
    api.post<{
      publicationState: string;
      publicationLabel: string;
      adminHold: boolean;
      message: string;
    }>('/api/platform/billing/publication-hold', body),
  gracePeriod: (body: { siteId: string; gracePeriodDays: number; reason: string }) =>
    api.post<{ gracePeriodDays: number; publicationState: string }>(
      '/api/platform/billing/grace-period',
      body,
    ),
  syncPlan: (planId: string) =>
    api.post<{
      planId: string;
      externalProductId: string;
      externalPriceId: string;
      externalCheckoutUrl: string | null;
    }>(`/api/platform/billing/plans/${planId}/sync`),
  history: (params: Record<string, string | number | undefined> = {}) =>
    api.get<{
      items: Array<{
        id: string;
        tenantId: string | null;
        tenantName: string | null;
        action: string;
        source: string;
        previousState: string;
        newState: string;
        previousPublication: string;
        newPublication: string;
        reason: string;
        metadata: Record<string, unknown>;
        createdAt: string;
      }>;
      page: number;
      pageSize: number;
    }>(`/api/platform/billing/history${query(params)}`),
};

/**
 * Configuracao dos sites pelo painel mestre.
 *
 * E aqui que a CODECA IA define o que cada projeto tem: modulos, campos que o
 * cliente pode editar, origens autorizadas e credenciais de integracao.
 */
export const platformSiteApi = {
  /**
   * A lista de sites, paginada.
   *
   * A busca casa com o nome do site E com o nome da empresa: quem atende
   * procura pelo nome que o cliente usa, que nem sempre e o do site.
   */
  list: (params: { page?: number; busca?: string } = {}) =>
    api.get<{
      items: Array<{
        id: string;
        name: string;
        slug: string;
        status: SiteStatus;
        isPrimary: boolean;
        tenantId: string;
        tenantName: string;
        segment: string | null;
        createdAt: string;
      }>;
      page: number;
      pageSize: number;
      total: number;
      totalPages: number;
    }>(`/api/platform/sites${query({ page: params.page, busca: params.busca })}`),

  detail: (siteId: string) =>
    api.get<{ site: PlatformSite; modules: SiteModuleView[]; hosting: DomainHosting }>(
      `/api/platform/sites/${siteId}`,
    ),

  update: (
    siteId: string,
    body: {
      name: string;
      status: SiteStatus;
      internalNotes: string;
      segmentId: string | null;
      /** Ausente = nao mexe. `null` desvincula. Ver `updateSiteSchema` na API. */
      hostingProjectId?: string | null;
    },
  ) => api.patch<{ site: PlatformSite }>(`/api/platform/sites/${siteId}`, body),

  /**
   * Aplica ao site os modulos do segmento dele.
   *
   * Separado da gravacao do site de proposito: reconfigurar um projeto em
   * producao e um ato deliberado, nao efeito colateral de corrigir a
   * classificacao do ramo.
   */
  customFields: (siteId: string) =>
    api.get<{ items: CustomFieldRow[] }>(`/api/platform/sites/${siteId}/custom-fields`),
  saveCustomFields: (siteId: string, moduleKey: string, fields: unknown[]) =>
    api.put<{ modules: SiteModuleView[] }>(
      `/api/platform/sites/${siteId}/custom-fields/${moduleKey}`,
      { fields },
    ),

  /** Modulos criados para o site. Lista inclusive os desabilitados. */
  customModules: (siteId: string) =>
    api.get<{ items: CustomModuleView[] }>(`/api/platform/sites/${siteId}/custom-modules`),

  createCustomModule: (siteId: string, body: Record<string, unknown>) =>
    api.post<{ module: CustomModuleView }>(`/api/platform/sites/${siteId}/custom-modules`, body),

  updateCustomModule: (siteId: string, moduleKey: string, body: Record<string, unknown>) =>
    api.patch<{ module: CustomModuleView }>(
      `/api/platform/sites/${siteId}/custom-modules/${moduleKey}`,
      body,
    ),

  removeCustomModule: (siteId: string, moduleKey: string) =>
    api.delete<void>(`/api/platform/sites/${siteId}/custom-modules/${moduleKey}`),

  applySegment: (siteId: string) =>
    api.post<{ segment: string; enabled: string[]; modules: SiteModuleView[] }>(
      `/api/platform/sites/${siteId}/apply-segment`,
    ),

  saveModules: (
    siteId: string,
    body: {
      modules: Array<{ key: string; enabled: boolean; settings: Record<string, unknown> }>;
      fieldPolicies: Array<{ moduleKey: string; fieldKey: string; editable: boolean; note: string }>;
    },
  ) => api.put<{ modules: SiteModuleView[] }>(`/api/platform/sites/${siteId}/modules`, body),

  origins: (siteId: string) =>
    api.get<{ items: Array<{ id: string; origin: string; note: string }> }>(
      `/api/platform/sites/${siteId}/origins`,
    ),

  saveOrigins: (siteId: string, body: { origins: Array<{ origin: string; note: string }> }) =>
    api.put<{ items: Array<{ origin: string; note: string }> }>(
      `/api/platform/sites/${siteId}/origins`,
      body,
    ),

  cookies: (siteId: string) =>
    api.get<{ settings: SiteCookieSettings; summary: ConsentSummary }>(
      `/api/platform/sites/${siteId}/cookies`,
    ),

  saveCookies: (siteId: string, body: SiteCookieSettings) =>
    api.put<{ settings: SiteCookieSettings }>(`/api/platform/sites/${siteId}/cookies`, body),

  consentRecords: (siteId: string, params: Record<string, string | number | undefined> = {}) =>
    api.get<{
      items: ConsentRecordRow[];
      page: number;
      pageSize: number;
      total: number;
      totalPages: number;
    }>(`/api/platform/sites/${siteId}/cookies/records${query(params)}`),

  keys: (siteId: string) =>

    api.get<{ items: SiteApiKeyRow[] }>(`/api/platform/sites/${siteId}/keys`),

  createKey: (siteId: string, body: { kind: 'publishable' | 'secret'; name: string }) =>
    api.post<{ key: IssuedKey; showOnce: boolean }>(`/api/platform/sites/${siteId}/keys`, body),

  rotateKey: (siteId: string, keyId: string, body: { graceMinutes: number }) =>
    api.post<{ key: IssuedKey; showOnce: boolean; previousValidUntilMinutes: number }>(
      `/api/platform/sites/${siteId}/keys/${keyId}/rotate`,
      body,
    ),

  revokeKey: (siteId: string, keyId: string) =>
    api.delete<void>(`/api/platform/sites/${siteId}/keys/${keyId}`),

  webhooks: (siteId: string) =>
    api.get<{ items: SiteWebhookRow[]; deliveries: WebhookDeliveryRow[] }>(
      `/api/platform/sites/${siteId}/webhooks`,
    ),

  createWebhook: (siteId: string, body: { url: string; description: string }) =>
    api.post<{ webhook: { id: string; url: string }; secret: string; showOnce: boolean }>(
      `/api/platform/sites/${siteId}/webhooks`,
      body,
    ),

  updateWebhook: (siteId: string, webhookId: string, body: { isActive: boolean }) =>
    api.patch<{ webhook: { id: string; url: string; isActive: boolean } }>(
      `/api/platform/sites/${siteId}/webhooks/${webhookId}`,
      body,
    ),

  rotateWebhookSecret: (siteId: string, webhookId: string) =>
    api.post<{ webhook: { id: string; url: string }; secret: string; showOnce: boolean }>(
      `/api/platform/sites/${siteId}/webhooks/${webhookId}/rotate`,
    ),

  removeWebhook: (siteId: string, webhookId: string) =>
    api.delete<void>(`/api/platform/sites/${siteId}/webhooks/${webhookId}`),
};

/**
 * Vitrine de planos da pagina inicial: publica, sem sessao.
 *
 * Devolve o que esta no banco -- a mesma fonte da cobranca --, e nao as
 * constantes de semente, para a pagina nunca anunciar um valor que o painel
 * mestre ja mudou.
 */
export interface PublicPlan {
  code: string;
  name: string;
  description: string;
  priceCents: number;
  /** Dias de avaliacao gratuita, quando o plano os tem. */
  trialDays: number | null;
  limits: {
    maxUsers: number;
    maxContentRecords: number;
    maxDomains: number;
    storageBytes: number;
    features: PlanFeature[];
  };
}

/**
 * Site de demonstracao da avaliacao.
 *
 * `read` e o que a pagina publica usa: o servidor encaminha para a API publica
 * com a chave do proprio site, que nunca chega ao navegador.
 */
export interface DemoInfo {
  active: boolean;
  trialEndsAt: string | null;
  path: string | null;
  examples: number;
  ended: boolean;
}

export interface DemoTransition {
  isDemo: boolean;
  realKeyIssued: boolean;
  untouchedExamples: { banners: number; services: number };
  editedExamples: { banners: number; services: number };
  exampleDescriptionInPlace: boolean;
}

export const demoApi = {
  info: (tenantId: string) => api.get<{ demo: DemoInfo }>(`${tenantBase(tenantId)}/demo`),
  read: <T>(siteId: string, resource: string) =>
    api.get<T>(`/api/demo/${encodeURIComponent(siteId)}/${resource}`),
  transition: (siteId: string) =>
    api.get<{ transition: DemoTransition }>(`/api/platform/sites/${siteId}/demo`),
  end: (siteId: string, removeUntouchedExamples: boolean) =>
    api.post<{
      result: {
        removed: { banners: number; services: number };
        kept: { banners: number; services: number };
        descriptionCleared: boolean;
      };
    }>(`/api/platform/sites/${siteId}/demo/end`, { confirm: true, removeUntouchedExamples }),
};

export const publicApi = {
  plans: () => api.get<{ currency: 'BRL'; plans: PublicPlan[] }>('/api/public/plans'),
};

/**
 * Google Analytics 4. Nenhum token passa por aqui: o navegador so recebe o
 * estado da conexao e as estatisticas; a autorizacao acontece no servidor.
 */
export const analyticsApi = {
  status: (tenantId: string) => api.get<AnalyticsStatus>(`${tenantBase(tenantId)}/analytics`),
  /** Devolve a URL do Google para onde o navegador deve ir. */
  start: (tenantId: string) =>
    api.post<{ authorizationUrl: string }>(`${tenantBase(tenantId)}/analytics/connect/start`),
  properties: (tenantId: string) =>
    api.get<{ items: AnalyticsPropertyOption[] }>(`${tenantBase(tenantId)}/analytics/properties`),
  selectProperty: (tenantId: string, propertyId: string) =>
    api.put<{ connection: AnalyticsConnectionView | null }>(`${tenantBase(tenantId)}/analytics/property`, {
      propertyId,
    }),
  report: (tenantId: string, range: AnalyticsRange, signal?: AbortSignal) =>
    api.get<AnalyticsReport>(`${tenantBase(tenantId)}/analytics/report${query({ range })}`, signal ? { signal } : {}),
  disconnect: (tenantId: string) => api.delete<void>(`${tenantBase(tenantId)}/analytics`),
};

/**
 * Importacao automatica de sites.
 *
 * `state` nao e so leitura: cada consulta **avanca** a analise um pedaco no
 * servidor. A funcao da Vercel para em 60 s e nao ha fila, entao o trabalho
 * anda dentro da requisicao que a tela ja faria para desenhar o progresso.
 * Consultar de tempo em tempo nao e um detalhe da interface -- e o motor.
 */
export const siteImportApi = {
  /** Analise mais recente, historico e os limites que a tela exibe. */
  overview: (tenantId: string) =>
    api.get<{
      latest: ImportRunView | null;
      history: ImportRunView[];
      limits: { maxPages: number; maxImages: number; maxDepth: number; maxRunsPerHour: number };
    }>(`${tenantBase(tenantId)}/site-import`),

  start: (tenantId: string, url: string) =>
    api.post<{ run: ImportRunView }>(`${tenantBase(tenantId)}/site-import`, { url }),

  /** Consulta o estado e avanca uma fatia da analise. */
  state: (tenantId: string, importId: string, signal?: AbortSignal) =>
    api.get<{ run: ImportDetailView }>(
      `${tenantBase(tenantId)}/site-import/${importId}`,
      signal ? { signal } : {},
    ),

  review: (tenantId: string, importId: string, items: ReviewImportInput['items']) =>
    api.patch<{ applied: number; run: ImportDetailView }>(
      `${tenantBase(tenantId)}/site-import/${importId}/revisao`,
      { items },
    ),

  confirm: (tenantId: string, importId: string, targets: ImportTarget[]) =>
    api.post<{ result: ImportResultView; run: ImportDetailView }>(
      `${tenantBase(tenantId)}/site-import/${importId}/confirmar`,
      { confirm: true, targets },
    ),

  revert: (tenantId: string, importId: string) =>
    api.post<{ reverted: number; failed: number; run: ImportDetailView }>(
      `${tenantBase(tenantId)}/site-import/${importId}/desfazer`,
      {},
    ),

  cancel: (tenantId: string, importId: string) =>
    api.post<{ run: ImportRunView }>(
      `${tenantBase(tenantId)}/site-import/${importId}/cancelar`,
      {},
    ),
};

/**
 * Sincronizacao com o site de origem.
 *
 * Diferente da importacao, nenhuma destas chamadas "avanca" trabalho: a
 * verificacao acontece no servidor, pelo agendador, e `check` so antecipa uma
 * passagem. A tela consulta `overview` depois de cada acao porque o que mudou
 * foi o estado no banco, nao um processo em andamento no navegador.
 */
export const siteSyncApi = {
  overview: (tenantId: string) =>
    api.get<SyncOverviewView>(`${tenantBase(tenantId)}/sync`),

  connect: (tenantId: string, url: string, frequency: SyncFrequency) =>
    api.post<{ source: SyncSourceView }>(`${tenantBase(tenantId)}/sync`, { url, frequency }),

  update: (tenantId: string, input: { frequency?: SyncFrequency; paused?: boolean }) =>
    api.patch<{ source: SyncSourceView }>(`${tenantBase(tenantId)}/sync`, input),

  /** Antecipa uma verificacao; o mesmo caminho que o agendador usa. */
  check: (tenantId: string) =>
    api.post<{
      changesFound: number;
      conflicts: number;
      failed: boolean;
      autoPaused: boolean;
      message: string;
    }>(`${tenantBase(tenantId)}/sync/verificar`, {}),

  decide: (tenantId: string, items: DecideChangesInput['items']) =>
    api.patch<{ applied: number }>(`${tenantBase(tenantId)}/sync/decisoes`, { items }),

  apply: (tenantId: string, targets: SyncTarget[]) =>
    api.post<{ result: SyncApplyResult }>(`${tenantBase(tenantId)}/sync/aplicar`, {
      confirm: true,
      targets,
    }),

  revert: (tenantId: string, changeId: string) =>
    api.post<{ reverted: boolean; message: string }>(
      `${tenantBase(tenantId)}/sync/alteracoes/${changeId}/desfazer`,
      {},
    ),

  disconnect: (tenantId: string) =>
    api.delete<{ disconnected: boolean }>(`${tenantBase(tenantId)}/sync`),
};
