import { lt, schema, sql, type Database } from '@codeca/database';
import { AppError } from '@codeca/shared';
import { hashIp } from '@codeca/shared/server';

/**
 * Rate limiting com janela fixa persistida no banco.
 *
 * Funcoes serverless nao compartilham memoria entre invocacoes, portanto um
 * contador em processo nao protegeria nada. A chave guarda apenas o hash do IP.
 */

export interface RateLimitRule {
  /** Prefixo que identifica a acao, por exemplo `login`. */
  action: string;
  limit: number;
  windowSeconds: number;
}

export const RATE_LIMITS = {
  login: { action: 'login', limit: 10, windowSeconds: 300 },
  register: { action: 'register', limit: 5, windowSeconds: 3600 },
  /** Inicio e retorno do login com Google, por IP. */
  /**
   * Codigo de acesso por e-mail. Quatro cotas, cada uma contra um abuso:
   * pedidos por IP (inundar a plataforma), pedidos por e-mail (encher a caixa
   * de uma pessoa), validacoes por IP e validacoes por e-mail (forca bruta do
   * codigo, que alem disso tem o limite de tentativas por codigo).
   */
  loginCodeRequestIp: { action: 'login_code_request_ip', limit: 15, windowSeconds: 3600 },
  loginCodeRequestEmail: { action: 'login_code_request_email', limit: 5, windowSeconds: 3600 },
  loginCodeVerifyIp: { action: 'login_code_verify_ip', limit: 30, windowSeconds: 900 },
  loginCodeVerifyEmail: { action: 'login_code_verify_email', limit: 15, windowSeconds: 3600 },
  oauthStart: { action: 'oauth_start', limit: 20, windowSeconds: 300 },
  oauthCallback: { action: 'oauth_callback', limit: 30, windowSeconds: 300 },
  /** Google Analytics: inicio e retorno por IP; relatorios por empresa (so quando vao ao Google). */
  analyticsStart: { action: 'analytics_start', limit: 20, windowSeconds: 300 },
  analyticsCallback: { action: 'analytics_callback', limit: 30, windowSeconds: 300 },
  analyticsReport: { action: 'analytics_report', limit: 120, windowSeconds: 3600 },
  analyticsProperties: { action: 'analytics_properties', limit: 30, windowSeconds: 3600 },
  /**
   * Segundo fator por aplicativo. Duas cotas: por IP (varrer contas) e por
   * conta (adivinhar o codigo de uma pessoa). Seis digitos sao 1 em 1 milhao
   * por tentativa, e a janela de 90 s ja limita; estas cotas fecham a conta
   * para quem tentar em volume.
   */
  totpVerifyIp: { action: 'totp_verify_ip', limit: 30, windowSeconds: 900 },
  totpVerifyUser: { action: 'totp_verify_user', limit: 10, windowSeconds: 900 },
  /** Comecar/confirmar a configuracao do segundo fator, por conta. */
  totpSetup: { action: 'totp_setup', limit: 15, windowSeconds: 3600 },
  passwordReset: { action: 'password_reset', limit: 5, windowSeconds: 3600 },
  emailVerification: { action: 'email_verification', limit: 5, windowSeconds: 3600 },
  publicLead: { action: 'public_lead', limit: 5, windowSeconds: 600 },
  publicLeadDaily: { action: 'public_lead_daily', limit: 40, windowSeconds: 86_400 },
  upload: { action: 'upload', limit: 120, windowSeconds: 3600 },
  domainCheck: { action: 'domain_check', limit: 30, windowSeconds: 3600 },
  /**
   * Geolocalizacao: tres cotas, cada uma contra um abuso diferente.
   *
   * `geoPorUsuario` limita uma conta que deixou a tela aberta pedindo sem
   * parar. `geoPorIp` limita quem nao tem conta mas achou o endereco da rota.
   * `geoProvedor` e GLOBAL, com assunto fixo, e e a unica que importa para o
   * provedor: 60 por minuto e o teto de 1 req/s da politica do Nominatim. A
   * fila em processo espaca pedidos dentro de uma instancia, mas em funcao
   * serverless ha varias -- entre elas, quem conta e esta linha.
   */
  geoPorUsuario: { action: 'geo_usuario', limit: 120, windowSeconds: 300 },
  geoPorIp: { action: 'geo_ip', limit: 180, windowSeconds: 300 },
  geoProvedor: { action: 'geo_provedor', limit: 60, windowSeconds: 60 },
  invite: { action: 'invite', limit: 20, windowSeconds: 3600 },
  /** Leitura da API publica, por chave. Generoso: um site carrega varias de uma vez. */
  publicApi: { action: 'public_api', limit: 600, windowSeconds: 60 },
  /**
   * Registro de escolha de cookies, por IP.
   *
   * A rota nao exige credencial -- o `sendBeacon` do navegador nao sabe enviar
   * cabecalho -- entao o limite por IP e a protecao que sobra. Vinte por hora
   * cabe de folga em quem troca de ideia no painel de preferencias varias
   * vezes, e nao cabe em quem quer encher a tabela.
   */
  publicConsent: { action: 'public_consent', limit: 20, windowSeconds: 3600 },
  /**
   * Importacao de site externo. Duas cotas, cada uma contra um abuso diferente.
   *
   * Por empresa, porque cada analise faz dezenas de requisicoes ao site de um
   * terceiro, e um laco no botao "Analisar" transformaria a plataforma em
   * ferramenta de inundacao contra o site de alguem. Por IP, porque varias
   * contas na mesma maquina somariam as cotas por empresa e contornariam a
   * primeira.
   */
  siteImport: { action: 'site_import', limit: 10, windowSeconds: 3600 },
  siteImportIp: { action: 'site_import_ip', limit: 20, windowSeconds: 3600 },
  /**
   * "Verificar agora" na tela de sincronizacao, por empresa.
   *
   * Mais apertado que a importacao: a verificacao agendada ja visita a origem
   * sozinha, e o botao existe para antecipar uma checagem, nao para ser
   * apertado em sequencia contra o site de um terceiro.
   */
  syncManualCheck: { action: 'sync_manual_check', limit: 6, windowSeconds: 3600 },
  /*
    Chamados de suporte, por EMPRESA.

    Quem abre chamado em excesso nao e um invasor: e um cliente aflito, e
    quase sempre a mesma empresa. Por IP puniria o escritorio inteiro atras de
    uma saida so; por pessoa, nao seguraria nada. Os numeros sao folgados de
    proposito -- esta cota existe contra um botao em laço, nao contra quem
    precisa de ajuda.
  */
  suporteAbertura: { action: 'suporte_abertura', limit: 10, windowSeconds: 3600 },
  suporteMensagem: { action: 'suporte_mensagem', limit: 60, windowSeconds: 3600 },
  /*
    Perguntas ao assistente, por EMPRESA.

    Mais apertada que a de mensagem em chamado porque cada pergunta custa uma
    chamada paga a um terceiro -- e porque um laco na tela do cliente viraria
    conta no fim do mes. Quarenta por hora e folgado para uma pessoa com
    duvida e curto para um botao em repeticao.
  */
  suporteAssistente: { action: 'suporte_assistente', limit: 40, windowSeconds: 3600 },
  /*
    Pedidos a CODECA Intelligence, por EMPRESA.

    Mais apertada que a do assistente de suporte, por dois motivos medidos
    aqui: o prompt carrega o retrato do site (mais caro por chamada que uma
    pergunta com trechos da base), e cada pedido que vira proposta ocupa uma
    vaga na fila de decisao -- que tem teto proprio, de dez pendentes.

    Trinta por hora e folgado para quem esta mantendo o site e curto para um
    laco na tela.
  */
  inteligenciaPedido: { action: 'inteligencia_pedido', limit: 30, windowSeconds: 3600 },
} as const satisfies Record<string, RateLimitRule>;

export interface RateLimitResult {
  allowed: boolean;
  remaining: number;
  retryAfterSeconds: number;
}

/**
 * Consome uma unidade da cota. `subject` deve ser um identificador estavel
 * (hash de IP, id de usuario ou id de empresa).
 */
export async function consumeRateLimit(
  db: Database,
  rule: RateLimitRule,
  subject: string,
  now = new Date(),
): Promise<RateLimitResult> {
  const key = `${rule.action}:${subject}`;
  const expiresAt = new Date(now.getTime() + rule.windowSeconds * 1000);

  const [row] = await db
    .insert(schema.rateLimits)
    .values({ key, count: 1, windowStartedAt: now, expiresAt })
    .onConflictDoUpdate({
      target: schema.rateLimits.key,
      set: {
        // Janela expirada reinicia a contagem; caso contrario incrementa.
        count: sql`case when ${schema.rateLimits.expiresAt} <= ${now} then 1 else ${schema.rateLimits.count} + 1 end`,
        windowStartedAt: sql`case when ${schema.rateLimits.expiresAt} <= ${now} then ${now} else ${schema.rateLimits.windowStartedAt} end`,
        expiresAt: sql`case when ${schema.rateLimits.expiresAt} <= ${now} then ${expiresAt} else ${schema.rateLimits.expiresAt} end`,
      },
    })
    .returning({ count: schema.rateLimits.count, expiresAt: schema.rateLimits.expiresAt });

  const count = row?.count ?? 1;
  const windowEnd = row?.expiresAt ?? expiresAt;
  const allowed = count <= rule.limit;
  return {
    allowed,
    remaining: Math.max(0, rule.limit - count),
    retryAfterSeconds: Math.max(1, Math.ceil((windowEnd.getTime() - now.getTime()) / 1000)),
  };
}

/** Consome a cota e lanca 429 quando excedida. */
export async function enforceRateLimit(
  db: Database,
  rule: RateLimitRule,
  subject: string,
  now = new Date(),
): Promise<void> {
  const result = await consumeRateLimit(db, rule, subject, now);
  if (!result.allowed) {
    throw new AppError(
      'rate_limited',
      `Muitas tentativas. Tente novamente em ${formatWait(result.retryAfterSeconds)}.`,
      { retryAfterSeconds: result.retryAfterSeconds },
    );
  }
}

export function rateLimitSubjectFromIp(ip: string, secret: string): string {
  return hashIp(ip, secret) || 'sem-ip';
}

function formatWait(seconds: number): string {
  if (seconds < 60) return `${seconds} segundos`;
  const minutes = Math.ceil(seconds / 60);
  if (minutes < 60) return `${minutes} minuto(s)`;
  return `${Math.ceil(minutes / 60)} hora(s)`;
}

/** Remove contadores expirados. */
export async function pruneRateLimits(db: Database, now = new Date()): Promise<void> {
  await db.delete(schema.rateLimits).where(lt(schema.rateLimits.expiresAt, now));
}
