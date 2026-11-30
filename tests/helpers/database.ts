import { PGlite } from '@electric-sql/pglite';
import { pg_trgm } from '@electric-sql/pglite/contrib/pg_trgm';
import { unaccent } from '@electric-sql/pglite/contrib/unaccent';
import { drizzle } from 'drizzle-orm/pglite';
import { sql } from 'drizzle-orm';
import { fileURLToPath } from 'node:url';
import type { Database, DatabaseHandle } from '@codeca/database';
import { runMigrations, schema } from '@codeca/database';

/**
 * Banco de testes: Postgres real rodando em processo (PGlite).
 *
 * As migracoes aplicadas sao exatamente as mesmas enviadas ao Neon, portanto os
 * testes validam chaves estrangeiras, indices unicos parciais, enums e
 * transacoes de verdade -- inclusive os testes de isolamento entre empresas.
 */

const MIGRATIONS_DIR = fileURLToPath(new URL('../../packages/database/migrations/', import.meta.url));

/** Todas as tabelas de dados, exceto o controle de migracoes. */
const DATA_TABLES = [
  'email_outbox',
  'user_totp',
  'user_recovery_codes',
  'tenant_clients',
  'email_suppressions',
  'billing_audit_logs',
  'webhook_events',
  'charges',
  'audit_logs',
  'support_access_grants',
  'rate_limits',
  'login_codes',
  'oauth_states',
  'user_identities',
  'lead_notes',
  'leads',
  'faqs',
  'team_members',
  'testimonials',
  'services',
  'project_update_images',
  'project_updates',
  'project_images',
  'projects',
  'property_images',
  'properties',
  'media_assets',
  'domains',
  'subscriptions',
  'sessions',
  'user_tokens',
  'memberships',
  'tenants',
  'users',
  'plans',
  /**
   * Dado de referencia, limpo como os planos.
   *
   * Desde a etapa 7 o painel mestre edita e remove segmentos, entao um teste
   * que marque outro padrao ou tire um modulo do conjunto vazaria o estado
   * para o teste seguinte. `seedDatabase` repoe os tres no `reset`.
   */
  'segments',
  /**
   * Passagens do agendador de sincronizacao.
   *
   * Precisa estar aqui por nao ter `tenant_id`: as outras tabelas da
   * sincronizacao somem no CASCADE de `tenants`, esta nao -- e uma linha
   * `executando` deixada por um teste travaria a trava de concorrencia de
   * todos os seguintes.
   */
  'sync_runs',
  /**
   * Fila de limpeza do Blob, pelo mesmo motivo: ela nao tem chave estrangeira
   * para `tenants` **de proposito** -- quando a empresa e excluida, os
   * arquivos dela precisam sair do Blob exatamente nesse momento, e um
   * CASCADE apagaria a tarefa junto. O preco e que ela tambem nao some no
   * `reset`, e uma tarefa deixada por um teste vazaria para o seguinte.
   */
  'blob_cleanup_queue',
] as const;

export interface TestDatabase extends DatabaseHandle {
  db: Database;
  /** Limpa todos os dados preservando o schema. */
  reset: () => Promise<void>;
}

/**
 * Um Postgres em processo com o que as migracoes exigem.
 *
 * Existe para nao haver dois jeitos de criar o banco de teste: quem monta um
 * `new PGlite()` cru perde as extensoes e so descobre quando uma migracao
 * que depende delas quebra -- longe daqui, em quarenta casos de uma vez.
 */
export const novoPGlite = () => new PGlite({ extensions: { unaccent, pg_trgm } });

export async function createTestDatabase(): Promise<TestDatabase> {
  /*
    As extensoes entram na CONSTRUCAO, nao numa consulta depois.

    O PGlite so conhece uma extensao de contrib se ela for passada aqui:
    `CREATE EXTENSION unaccent` sozinho responde "extension is not
    available", e a migracao da base de conhecimento -- que usa `unaccent`
    numa coluna gerada -- derrubaria a suite inteira na primeira linha.

    `pg_trgm` acompanha porque a busca usa semelhanca para tolerar erro de
    digitacao. No Neon as duas sao extensoes padrao; aqui precisam vir junto.
  */
  const client = new PGlite({ extensions: { unaccent, pg_trgm } });
  const db = drizzle(client, { schema, casing: 'snake_case' }) as unknown as Database;
  await runMigrations(db, MIGRATIONS_DIR);
  return {
    db,
    close: () => client.close(),
    reset: async () => {
      await db.execute(sql.raw(`TRUNCATE TABLE ${DATA_TABLES.join(', ')} RESTART IDENTITY CASCADE`));
    },
  };
}

/** Normaliza o retorno de `db.execute` entre drivers. */
export function resultRows<T>(result: unknown): T[] {
  if (Array.isArray(result)) return result as T[];
  const rows = (result as { rows?: T[] } | null)?.rows;
  return rows ?? [];
}
