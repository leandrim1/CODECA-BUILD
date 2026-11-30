/**
 * Papeis e permissoes. A autorizacao efetiva acontece sempre no backend;
 * a interface usa estas mesmas constantes apenas para esconder controles.
 */

export const TENANT_ROLES = ['owner', 'admin', 'editor', 'viewer'] as const;
export type TenantRole = (typeof TENANT_ROLES)[number];

export const PLATFORM_ROLES = ['none', 'platform_admin'] as const;
export type PlatformRole = (typeof PLATFORM_ROLES)[number];

export const TENANT_ROLE_LABELS: Record<TenantRole, string> = {
  owner: 'Proprietário',
  admin: 'Administrador',
  editor: 'Editor de conteúdo',
  viewer: 'Somente leitura',
};

/** Capacidades dentro do escopo de uma empresa (tenant). */
export const TENANT_CAPABILITIES = [
  'tenant:read',
  'tenant:update',
  'tenant:delete',
  /**
   * Levar os dados da empresa embora (LGPD, art. 18, V).
   *
   * So o proprietario: a exportacao reune, num arquivo so, todos os
   * interessados que deixaram contato e o e-mail de cada pessoa da equipe.
   * Quem edita conteudo nao precisa disso para trabalhar.
   */
  'tenant:export',
  'members:read',
  'members:invite',
  'members:update',
  'members:remove',
  'site:read',
  'site:edit',
  'site:publish',
  'site:restore',
  'content:read',
  'content:write',
  'content:delete',
  'media:read',
  'media:upload',
  'media:delete',
  'leads:read',
  'leads:write',
  'leads:delete',
  'domains:read',
  'domains:manage',
  'seo:read',
  'seo:write',
  'analytics:read',
  'analytics:manage',
  'billing:read',
  'billing:manage',
  /**
   * Ver as chaves de integracao do site (nunca o segredo: so a situacao).
   * Fica com quem ja le a configuracao do site.
   */
  'integration:read',
  /**
   * Revogar e rotacionar chaves, e ligar/desligar modulos do plano.
   *
   * Separado de `site:edit` de proposito: revogar uma chave DERRUBA o site do
   * cliente ate o valor novo ser publicado. Quem edita conteudo nao precisa
   * disso, e nao deve poder faze-lo sem querer.
   */
  'integration:manage',
  /** Cadastro de clientes da agencia e a quem cada projeto pertence. */
  'clients:read',
  'clients:manage',
  'audit:read',
  /**
   * Chamados de suporte da propria empresa.
   *
   * `support:read` alcanca todo mundo -- quem le o painel ve o historico de
   * atendimento da empresa. ABRIR e responder e de `editor` para cima.
   *
   * Cogitei dar `support:write` ao `viewer`, com o argumento de que pedir
   * ajuda nao e editar o site. O modelo de papeis desta plataforma diz outra
   * coisa, e um teste a guarda: `viewer` so le. Abrir chamado grava um
   * registro da empresa e manda o contexto dela -- plano, uso, quem abriu --
   * para a operadora da plataforma; nao e leitura. Quem so observa pede ao
   * administrador que o convidou, que e com quem ele ja fala.
   */
  'support:read',
  'support:write',
] as const;
export type TenantCapability = (typeof TENANT_CAPABILITIES)[number];

/** Capacidades globais, exclusivas do painel mestre da plataforma. */
export const PLATFORM_CAPABILITIES = [
  'platform:overview',
  'platform:tenants:read',
  'platform:tenants:write',
  'platform:tenants:suspend',
  'platform:plans:write',
  'platform:domains:read',
  'platform:usage:read',
  'platform:audit:read',
  'platform:users:write',
  'platform:support:grant',
  /** Ler e atender os chamados abertos pelas empresas. */
  'platform:support:tickets',
  /**
   * Escrever a base de conhecimento do suporte.
   *
   * Separada de `platform:support:tickets` porque sao trabalhos diferentes:
   * atender um chamado responde a UMA empresa, e publicar um artigo muda o
   * que o assistente vai dizer a TODAS. Hoje o papel de administrador da
   * plataforma tem as duas, mas a distincao fica registrada para o dia em que
   * existir quem so atende.
   */
  'platform:support:base',
] as const;
export type PlatformCapability = (typeof PLATFORM_CAPABILITIES)[number];

const READ_ONLY: TenantCapability[] = TENANT_CAPABILITIES.filter((c) => c.endsWith(':read'));

const EDITOR: TenantCapability[] = [
  ...READ_ONLY,
  'site:edit',
  'site:publish',
  'content:write',
  'content:delete',
  'media:upload',
  'media:delete',
  'leads:write',
  'seo:write',
  // Abrir e responder chamado. Ver o comentario de `support:write`.
  'support:write',
];

const ADMIN: TenantCapability[] = [
  ...EDITOR,
  'site:restore',
  'integration:manage',
  'clients:manage',
  'tenant:update',
  'members:invite',
  'members:update',
  'members:remove',
  'leads:delete',
  'domains:manage',
  'analytics:manage',
];

const OWNER: TenantCapability[] = [...ADMIN, 'tenant:delete', 'tenant:export', 'billing:manage'];

const CAPABILITIES_BY_TENANT_ROLE: Record<TenantRole, ReadonlySet<TenantCapability>> = {
  viewer: new Set(READ_ONLY),
  editor: new Set(EDITOR),
  admin: new Set(ADMIN),
  owner: new Set(OWNER),
};

const CAPABILITIES_BY_PLATFORM_ROLE: Record<PlatformRole, ReadonlySet<PlatformCapability>> = {
  none: new Set<PlatformCapability>(),
  platform_admin: new Set(PLATFORM_CAPABILITIES),
};

export function tenantCapabilities(role: TenantRole): TenantCapability[] {
  return [...CAPABILITIES_BY_TENANT_ROLE[role]];
}

export function roleCan(role: TenantRole, capability: TenantCapability): boolean {
  return CAPABILITIES_BY_TENANT_ROLE[role].has(capability);
}

export function platformCapabilities(role: PlatformRole): PlatformCapability[] {
  return [...CAPABILITIES_BY_PLATFORM_ROLE[role]];
}

export function platformRoleCan(role: PlatformRole, capability: PlatformCapability): boolean {
  return CAPABILITIES_BY_PLATFORM_ROLE[role].has(capability);
}

/** Hierarquia usada para impedir que um papel gerencie outro superior a ele. */
const ROLE_RANK: Record<TenantRole, number> = { viewer: 0, editor: 1, admin: 2, owner: 3 };

export function roleRank(role: TenantRole): number {
  return ROLE_RANK[role];
}

/**
 * Um membro so pode conceder ou alterar papeis de nivel igual ou inferior ao seu.
 * Apenas `owner` pode criar outro `owner`.
 */
export function canAssignRole(actor: TenantRole, target: TenantRole): boolean {
  if (target === 'owner') return actor === 'owner';
  return ROLE_RANK[actor] >= ROLE_RANK[target] && ROLE_RANK[actor] >= ROLE_RANK.admin;
}
