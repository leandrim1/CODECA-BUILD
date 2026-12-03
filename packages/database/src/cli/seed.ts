import { createNeonDatabase } from '../client.js';
import { seedDatabase } from '../seed.js';

/**
 * Popula o banco com os planos que faltam e, quando configurado, com o
 * administrador da plataforma e uma construtora de demonstracao.
 *
 * **Plano que ja existe NAO e tocado.** Preco e limite sao decisao do painel
 * mestre, e este comando nao pode desfazer decisao comercial em silencio --
 * apontado para producao, era exatamente isso que ele fazia. Para reescrever
 * pelo catalogo do codigo, de propria vontade e por sua conta:
 *
 *   SEED_OVERWRITE_PLANS=true pnpm db:seed
 *
 * Variaveis reconhecidas:
 *   PLATFORM_ADMIN_EMAIL / PLATFORM_ADMIN_PASSWORD
 *   SEED_DEMO=true + SEED_DEMO_EMAIL / SEED_DEMO_PASSWORD
 *   SEED_OVERWRITE_PLANS=true  (reescreve preco e limite de plano existente)
 */
async function main(): Promise<void> {
  const url = process.env.DATABASE_URL;
  if (!url) {
    console.error('DATABASE_URL não configurada.');
    process.exit(1);
  }

  const adminEmail = process.env.PLATFORM_ADMIN_EMAIL;
  const adminPassword = process.env.PLATFORM_ADMIN_PASSWORD;
  if (adminEmail && !adminPassword) {
    console.error('PLATFORM_ADMIN_PASSWORD é obrigatória quando PLATFORM_ADMIN_EMAIL está definida.');
    process.exit(1);
  }

  const demoEnabled = process.env.SEED_DEMO === 'true';
  const demoEmail = process.env.SEED_DEMO_EMAIL ?? 'demo@construtorahorizonte.com.br';
  const demoPassword = process.env.SEED_DEMO_PASSWORD;
  if (demoEnabled && !demoPassword) {
    console.error('SEED_DEMO_PASSWORD é obrigatória quando SEED_DEMO=true.');
    process.exit(1);
  }

  const handle = createNeonDatabase(url);
  try {
    const overwritePlans = process.env.SEED_OVERWRITE_PLANS === 'true';
    if (overwritePlans) {
      console.warn(
        'SEED_OVERWRITE_PLANS=true: preco e limite dos planos existentes serao REESCRITOS pelo catalogo do codigo.',
      );
    }

    const result = await seedDatabase(handle.db, {
      overwritePlans,
      platformAdmin: adminEmail && adminPassword ? { email: adminEmail, password: adminPassword } : null,
      demo: demoEnabled && demoPassword ? { email: demoEmail, password: demoPassword } : null,
      log: (message) => console.log(message),
    });
    console.log(
      `Seed concluído. Planos no catálogo: ${result.plans}; preservados: ${result.plansPreserved}; `
        + `admin: ${result.platformAdminId ? 'sim' : 'não'}; `
        + `demo: ${result.demoTenantId ? 'sim' : 'não'}.`,
    );
  } finally {
    await handle.close();
  }
}

main().catch((error: unknown) => {
  console.error('Falha no seed:', error instanceof Error ? error.message : error);
  process.exit(1);
});
