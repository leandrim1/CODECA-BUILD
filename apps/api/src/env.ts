import { z } from 'zod';
import { parseEncryptionKey } from './lib/secret-box.js';

/**
 * Configuracao lida do ambiente.
 *
 * Nenhum segredo e exposto ao navegador: este modulo so e importado por codigo
 * que roda no servidor. Variaveis opcionais desligam recursos de forma
 * explicita em vez de falhar silenciosamente (ver `featureFlags`).
 */

const commaList = z
  .string()
  .default('')
  .transform((value) =>
    value
      .split(',')
      .map((item) => item.trim().toLowerCase())
      .filter((item) => item.length > 0),
  );

/**
 * Variavel opcional que nunca derruba a aplicacao.
 *
 * Para configuracao de apoio (alertas, prazos de ajuste fino): um valor vazio
 * ou invalido vale como ausente, com aviso no log. A alternativa -- falhar na
 * inicializacao, como as variaveis essenciais fazem -- deixaria um erro de
 * digitacao no endereco de ALERTAS tirar a plataforma inteira do ar.
 */
function tolerant<T extends z.ZodTypeAny>(name: string, schema: T) {
  return z.preprocess((value) => {
    if (value === undefined || value === null) return undefined;
    if (typeof value === 'string' && value.trim() === '') return undefined;
    if (!schema.safeParse(value).success) {
      // So o nome: o valor pode conter um segredo (o endereco de um webhook e um).
      console.warn(`[env] ${name} com valor inválido: ignorada. O recurso segue desligado ou no padrão.`);
      return undefined;
    }
    return value;
  }, schema);
}

export const envSchema = z.object({
  NODE_ENV: z.enum(['development', 'test', 'production']).default('development'),

  DATABASE_URL: z.string().min(1, 'DATABASE_URL é obrigatória.'),

  /** Segredo usado para derivar hashes de tokens de sessao e de IP. */
  AUTH_SECRET: z.string().min(32, 'AUTH_SECRET deve ter ao menos 32 caracteres.'),

  /** URL publica do painel da plataforma, usada em links de e-mail e CORS. */
  APP_URL: z.string().min(1).default('http://localhost:5173'),

  /** Hosts que pertencem a plataforma e nunca resolvem para um site de cliente. */
  PLATFORM_HOSTS: commaList,

  PLATFORM_NAME: z.string().min(1).default('Codeca Build'),
  PLATFORM_URL: z.string().min(1).default('https://codecabuild.com'),

  /**
   * Restringe quem pode assumir o papel de administrador no primeiro cadastro.
   * Sem ela, a primeira conta criada assume. Guarda um e-mail, nunca uma senha.
   */
  PLATFORM_ADMIN_EMAIL: z.string().optional(),

  /** Token do Vercel Blob. Sem ele, o upload de arquivos fica indisponivel. */
  BLOB_READ_WRITE_TOKEN: z.string().optional(),
  // Definida pela Vercel ao conectar um Blob store. Stores criados hoje
  // autenticam por OIDC e nao emitem token de escrita nenhum.
  BLOB_STORE_ID: z.string().optional(),

  /** Credenciais da API da Vercel para registrar dominios dos clientes. */
  VERCEL_API_TOKEN: z.string().optional(),
  VERCEL_TEAM_ID: z.string().optional(),

  /** Alvos de DNS exibidos ao cliente nas instrucoes de dominio. */
  DOMAIN_A_RECORD_IP: z.string().default('76.76.21.21'),
  DOMAIN_CNAME_TARGET: z.string().default('cname.vercel-dns.com'),

  /** Envio de e-mail transacional. Sem chave, os links vao para o log. */
  RESEND_API_KEY: z.string().optional(),

  /**
   * Desafio de bot (Cloudflare Turnstile) no cadastro e na recuperacao de
   * senha.
   *
   * As duas chaves sao opcionais e so valem juntas: sem elas a plataforma se
   * comporta exatamente como antes. A auditoria encontrou o cadastro protegido
   * so por limite de taxa por IP -- suficiente contra forca bruta, nao contra
   * cadastro em massa distribuido, que consome banco, e-mail e a reputacao do
   * remetente.
   *
   * `TURNSTILE_SITE_KEY` NAO e segredo: ela aparece na pagina, por desenho do
   * provedor. A outra e, e por isso so o servidor a le.
   */
  TURNSTILE_SITE_KEY: z.string().optional(),
  TURNSTILE_SECRET_KEY: z.string().optional(),
  MAIL_FROM: z.string().default('Codeca Build <nao-responda@localhost>'),

  /**
   * Credenciais da ValidaPay (OAuth2 client_credentials). Sem elas, a
   * contratacao de planos e recusada de forma explicita.
   */
  VALIDAPAY_CLIENT_ID: z.string().optional(),
  VALIDAPAY_CLIENT_SECRET: z.string().optional(),
  /** Segredo usado para validar a assinatura HMAC dos webhooks. */
  VALIDAPAY_WEBHOOK_SECRET: z.string().optional(),
  /** Token estatico opcional, se configurado no cadastro do webhook. */
  VALIDAPAY_WEBHOOK_ACCESS_TOKEN: z.string().optional(),
  /** Host da API. Producao por padrao; use o de sandbox para testar. */
  VALIDAPAY_BASE_URL: z.string().default('https://api.validapay.com.br'),
  /** Host do OAuth2. Derivado do host da API quando ausente. */
  VALIDAPAY_AUTH_URL: z.string().optional(),
  /** Tolerancia do timestamp do webhook, em segundos. */
  VALIDAPAY_WEBHOOK_TOLERANCE_SECONDS: z.coerce.number().int().min(30).max(3600).default(300),
  /**
   * Quanto o webhook espera o processamento antes de responder, em ms.
   *
   * O evento e sempre gravado antes; isto so limita a espera pelo
   * processamento. A ValidaPay corta a entrega em 5 s: o padrao deixa folga
   * para a gravacao e para a rede. Passado o prazo, a resposta sai (o evento
   * esta salvo) e o processamento continua em segundo plano.
   */
  VALIDAPAY_WEBHOOK_RESPONSE_BUDGET_MS: tolerant(
    'VALIDAPAY_WEBHOOK_RESPONSE_BUDGET_MS',
    z.coerce.number().int().min(0).max(4000).default(2500),
  ),

  /**
   * Site de demonstracao no cadastro (ver `docs/demonstracao.md`).
   *
   * Ligado por padrao. `false` faz o cadastro voltar a criar so o painel, sem
   * exemplos nem endereco de demonstracao -- um interruptor para desligar o
   * recurso sem publicar codigo. Nao afeta demonstracoes ja criadas.
   */
  DEMO_SITE_ON_SIGNUP: tolerant(
    'DEMO_SITE_ON_SIGNUP',
    z
      .string()
      .default('true')
      .transform((value) => value.trim().toLowerCase() !== 'false'),
  ),

  /**
   * Avisos por e-mail sobre a conta e a cobranca (ver `docs/email.md`).
   *
   * **Desligado por padrao.** Enquanto a entrega de e-mail nao estiver
   * comprovada em producao, ligar isto e prometer avisos que podem nao chegar.
   * Desligado, nada e posto na fila nem enviado -- e ao ligar nao ha rajada de
   * avisos atrasados.
   */
  BILLING_EMAILS_ENABLED: tolerant(
    'BILLING_EMAILS_ENABLED',
    z
      .string()
      .default('false')
      .transform((value) => value.trim().toLowerCase() === 'true'),
  ),
  /** Contato de suporte mostrado nos avisos. Sem ele, a linha e omitida. */
  SUPPORT_EMAIL: tolerant('SUPPORT_EMAIL', z.string().email().optional()),
  /**
   * Assistente de suporte com IA (ver `docs/suporte-assistente.md`).
   *
   * **Nada aqui e obrigatorio.** Sem `GEMINI_API_KEY` o assistente nao
   * aparece e o suporte segue pelo chamado, que foi feito independente dele
   * justamente para que a indisponibilidade da IA nunca impeca alguem de
   * pedir ajuda.
   *
   * A chave e EXCLUSIVAMENTE de servidor: nunca em variavel `VITE_*`, nunca
   * devolvida por rota, nunca em registro. Em producao ela vive nas
   * Environment Variables da Vercel.
   */
  GEMINI_API_KEY: tolerant('GEMINI_API_KEY', z.string().trim().default('')),
  /** Trocar de modelo nao deve exigir publicacao de codigo. */
  GEMINI_MODEL: tolerant('GEMINI_MODEL', z.string().trim().default('gemini-3.8-flash')),
  /**
   * Desliga o assistente sem remover a chave.
   *
   * Ligado por padrao: quem cadastrou a chave quer o assistente. Esta
   * variavel existe para cortar custo ou isolar um problema sem mexer em
   * segredo -- apagar a chave e recadastrar depois e pior.
   */
  SUPORTE_IA_ATIVO: tolerant(
    'SUPORTE_IA_ATIVO',
    z
      .string()
      .default('true')
      .transform((value) => value.trim().toLowerCase() !== 'false'),
  ),
  /**
   * Teto de espera pela resposta. Estourado, a tela oferece o chamado.
   *
   * Trinta segundos, que e o padrao do proprio SDK do provedor.
   *
   * ## Por que subiu
   *
   * Era vinte, caiu para quinze com a configuracao do assistente, e quinze
   * foi a METADE do que o provedor assume -- num modelo que pensa e com cinco
   * trechos da base no prompt. O resultado foi a primeira falha real em
   * producao: o cliente lia "o atendimento automatico esta fora do ar"
   * quando o que havia acontecido era prazo estourado.
   *
   * O raciocinio antigo ("acima de quinze segundos quem escreveu ja acha que
   * travou") nao estava errado sobre a PERCEPCAO; estava errado sobre o
   * remedio. Cortar o prazo nao faz a resposta chegar mais rapido: faz ela
   * nao chegar. Quem espera vinte segundos e recebe a resposta sai melhor
   * servido do que quem espera quinze e recebe um recado de indisponibilidade.
   *
   * Cabe na funcao: `maxDuration` e 60 s em `vercel.json`, conferido.
   *
   * Quem tiver outro valor guardado no painel mestre continua com o dele,
   * porque o banco vence o ambiente.
   */
  SUPORTE_IA_TIMEOUT_MS: tolerant(
    'SUPORTE_IA_TIMEOUT_MS',
    z.coerce.number().int().min(1000).max(60_000).default(30_000),
  ),
  /**
   * Geolocalizacao (ver `docs/geo.md`).
   *
   * Nenhuma delas e obrigatoria: sem nada configurado a plataforma usa
   * OpenStreetMap, que nao pede chave. Elas existem para trocar de provedor
   * ou apontar para uma instancia propria sem tocar em codigo.
   *
   * `GEO_CONTACT_EMAIL` e a unica que vale a pena preencher em producao: a
   * politica de uso do Nominatim pede um contato no `User-Agent`, e eles
   * bloqueiam quem nao identifica. Sem ela, o fallback e `SUPPORT_EMAIL`.
   */
  GEO_PROVIDER: tolerant('GEO_PROVIDER', z.string().trim().default('nominatim')),
  GEO_CONTACT_EMAIL: tolerant('GEO_CONTACT_EMAIL', z.string().email().optional()),
  /** Instancia propria de Nominatim, quando houver. Sem barra no fim. */
  GEO_NOMINATIM_URL: tolerant('GEO_NOMINATIM_URL', z.string().url().optional()),
  /** Provedor de CEP: `viacep` (com queda para a BrasilAPI) e o padrao. */
  GEO_CEP_PROVIDER: tolerant('GEO_CEP_PROVIDER', z.string().trim().default('viacep')),

  /**
   * Segredo do webhook do Resend (eventos de entrega, devolucao e spam).
   * Sem ele, a rota recusa tudo: nao ha como provar a origem.
   */
  RESEND_WEBHOOK_SECRET: tolerant('RESEND_WEBHOOK_SECRET', z.string().min(8).optional()),

  /**
   * Alertas operacionais (ver `docs/monitoramento.md`).
   *
   * `OPS_ALERT_WEBHOOK_URL` recebe um POST a cada falha critica: serve um
   * webhook de entrada do Slack, do Discord, do Teams ou de qualquer receptor.
   * `OPS_ALERT_EMAIL` recebe o mesmo aviso por e-mail. Sem nenhum dos dois, as
   * falhas vao so para o log.
   */
  OPS_ALERT_WEBHOOK_URL: tolerant('OPS_ALERT_WEBHOOK_URL', z.string().url().optional()),
  OPS_ALERT_EMAIL: tolerant('OPS_ALERT_EMAIL', z.string().email().optional()),
  /** Janela em que o mesmo alerta nao se repete, em minutos. */
  OPS_ALERT_WINDOW_MINUTES: tolerant(
    'OPS_ALERT_WINDOW_MINUTES',
    z.coerce.number().int().min(1).max(1440).default(30),
  ),

  /**
   * Login com Google (OAuth 2.0, fluxo de codigo com PKCE).
   *
   * O segredo fica so no servidor: o navegador nunca o ve. Sem o par
   * ID + segredo o botao "Continuar com Google" nao aparece e a rota recusa.
   */
  GOOGLE_CLIENT_ID: z.string().optional(),
  GOOGLE_CLIENT_SECRET: z.string().optional(),
  /**
   * URL de retorno cadastrada no Google. Opcional: sem ela vale
   * `<APP_URL>/api/auth/google/callback`, que e a rota real da API.
   */
  GOOGLE_REDIRECT_URI: z.string().optional(),

  /**
   * Empresas da propria CODECA IA, isentas de cobranca.
   *
   * Lista de identificadores de empresa separados por virgula. Uma empresa
   * aqui tem acesso completo e nunca e barrada por assinatura: nao contrata
   * plano, nao paga, nao depende da ValidaPay e nao entra em somente leitura.
   *
   * **E por EMPRESA, nao por pessoa**, e isso e deliberado: o papel de
   * proprietario e concedivel por convite, entao uma isencao que seguisse a
   * pessoa poderia ser arrastada para a empresa de um cliente por um convite
   * aceito. Ver `lib/platform-owner.ts`.
   *
   * Vazia por padrao: sem ela, ninguem e isento e a cobranca vale para todos.
   *
   * Para descobrir o identificador: entre no painel e abra
   * `<APP_URL>/api/auth/session` -- o valor esta em `memberships[].tenantId`.
   */
  PLATFORM_OWNER_TENANT_IDS: z
    .string()
    .optional()
    .transform((value) =>
      (value ?? '')
        .split(',')
        .map((id) => id.trim())
        .filter((id) => id !== ''),
    ),

  /**
   * Liga a segunda etapa do login por codigo enviado por e-mail.
   *
   * **Desligado por padrao, e a razao e concreta:** exigir no login um canal
   * cuja entrega nunca foi comprovada tranca todo mundo para fora. Foi o que
   * aconteceu -- com a chave do Resend presente mas o dominio ainda nao
   * verificado, a senha correta parava em "Nao foi possivel enviar o e-mail",
   * e nao havia como entrar. O mesmo valeria numa queda do provedor.
   *
   * Ligue (`true`) **depois** de comprovar que o e-mail chega: dominio
   * verificado, SPF/DKIM/DMARC conferidos e um teste de recebimento real.
   * Ver `docs/email.md`, secoes 4 e 6.
   *
   * Quem quer segunda etapa agora, sem depender de e-mail, tem o aplicativo
   * autenticador (`docs/seguranca-da-conta.md`) -- que nao depende de entrega
   * e e mais forte.
   *
   * Sem `RESEND_API_KEY` isto nao tem efeito: nao ha como enviar o codigo.
   */
  LOGIN_CODE_ENABLED: z
    .string()
    .optional()
    // Tolerante: variavel vazia ou com outro texto vale "desligado".
    .transform((value) => value?.trim().toLowerCase() === 'true'),

  /**
   * Exige a verificacao por e-mail em todo login.
   *
   * Com a verificacao ligada (`LOGIN_CODE_ENABLED=true` e `RESEND_API_KEY`)
   * ela e sempre aplicada: senha, depois codigo. Desligada, o login por senha
   * segue funcionando sem a segunda etapa -- senao uma instalacao sem e-mail
   * comprovado ficaria trancada para fora. Com `LOGIN_CODE_REQUIRED=true` o
   * comportamento e outro: sem a verificacao disponivel, **ninguem** entra (o
   * login responde 501), em vez de entrar sem a segunda etapa.
   *
   * Nao ligue isto antes de `LOGIN_CODE_ENABLED`: a combinacao tranca a
   * plataforma inteira.
   */
  LOGIN_CODE_REQUIRED: z
    .string()
    .optional()
    // Tolerante de proposito: variavel vazia ou com outro texto vale "nao exigido".
    .transform((value) => value?.trim().toLowerCase() === 'true'),

  /**
   * Validade, em segundos, dos caches de autenticacao e autorizacao (sessao,
   * vinculo com a empresa, plano, assinatura, chave de integracao). `0`
   * desliga. Padrao 10 s; em teste, 0. Veja `lib/caches.ts`.
   */
  AUTH_CACHE_TTL_SECONDS: z.coerce.number().int().min(0).max(300).optional(),
  /** Validade, em segundos, do cache das respostas da API publica. `0` desliga. Padrao 5 s; em teste, 0. */
  PUBLIC_CACHE_TTL_SECONDS: z.coerce.number().int().min(0).max(300).optional(),
  /**
   * Maximo de requisicoes em andamento por instancia antes de recusar com 503
   * (protecao contra sobrecarga). `0` desliga. Padrao 0 -- ver `middleware/load-shedding.ts`.
   */
  MAX_CONCURRENT_REQUESTS: z.coerce.number().int().min(0).max(10_000).default(0),
  /** Requisicoes mais lentas que isto (ms) vao para o log como `slow_request`. */
  SLOW_REQUEST_MS: z.coerce.number().int().min(50).max(60_000).default(1000),

  /**
   * Como renderizar site que monta o conteudo no navegador.
   *
   * `nenhum` (padrao): nao renderiza. A analise usa HTTP e o estado
   * serializado que o framework deixou no HTML -- nenhum script e executado,
   * que e a regra de seguranca da importacao.
   *
   * `remoto`: chama um servico proprio de renderizacao por HTTP
   * (`IMPORT_RENDER_URL`). E o caminho na Vercel: nao soma um Chromium ao
   * pacote da funcao, que tem teto de tamanho.
   *
   * `local`: Playwright no proprio processo. Para self-hosted e
   * desenvolvimento.
   *
   * Ligar qualquer um dos dois ultimos e aceitar conscientemente executar o
   * JavaScript do site analisado. Ver `lib/import/renderer.ts`.
   */
  IMPORT_RENDER_MODE: z.enum(['nenhum', 'remoto', 'local']).default('nenhum'),
  IMPORT_RENDER_URL: z.string().optional(),
  IMPORT_RENDER_SECRET: z.string().optional(),
  /** Pacote a carregar no modo `local`. Padrao `playwright`. */
  IMPORT_RENDER_MODULE: z.string().optional(),
  /** `true` registra TODA requisicao no log (diagnostico; em producao custa I/O). */
  LOG_ALL_REQUESTS: z
    .string()
    .optional()
    .transform((value) => value?.trim().toLowerCase() === 'true'),
  /** Segredo do endpoint `/api/metrics`. Sem ele, a rota responde 404. */
  METRICS_SECRET: z.string().min(16).optional(),
  /** Consultas acima deste tempo (ms) vao para o log como `slow_query`. */
  SLOW_QUERY_MS: z.coerce.number().int().min(10).max(60_000).default(500),
  /** Maximo de conexoes WebSocket (transacoes) por instancia ao Neon. */
  DB_POOL_MAX: z.coerce.number().int().min(1).max(50).default(5),

  /**
   * Google Analytics 4 (integracao dos clientes). Usa o MESMO GOOGLE_CLIENT_ID e
   * GOOGLE_CLIENT_SECRET do login, com fluxo, `state` e callback proprios.
   *
   * URL de retorno do Analytics. Opcional: sem ela vale
   * `<APP_URL>/api/integrations/google-analytics/callback`. NAO reaproveita
   * GOOGLE_REDIRECT_URI, que e a do login.
   */
  GOOGLE_ANALYTICS_REDIRECT_URI: z.string().optional(),
  /**
   * Chave que cifra os tokens do Google Analytics no banco: 32 bytes em base64
   * (`openssl rand -base64 32`) ou 64 caracteres hexadecimais. Sem uma chave
   * valida a integracao fica desligada -- nunca se grava token sem cifra.
   */
  INTEGRATIONS_ENCRYPTION_KEY: z.string().optional(),
  /** Validade (s) do cache dos relatorios do Analytics. `0` desliga. Padrao 300; em teste, 0. */
  ANALYTICS_CACHE_TTL_SECONDS: z.coerce.number().int().min(0).max(3600).optional(),

  /** Segredo exigido pelo job de reconciliacao. */
  BILLING_RECONCILIATION_SECRET: z.string().optional(),
  /** Dias de tolerancia entre o vencimento e a suspensao do site. */
  BILLING_GRACE_PERIOD_DAYS: z.coerce.number().int().min(0).max(60).default(5),

  /** Define se os cookies exigem HTTPS. Ligado automaticamente em producao. */
  COOKIE_SECURE: z
    .enum(['true', 'false'])
    .optional()
    .transform((value) => (value === undefined ? undefined : value === 'true')),

  SESSION_TTL_HOURS: z.coerce.number().int().min(1).max(24 * 90).default(12),
  SESSION_REMEMBER_TTL_HOURS: z.coerce.number().int().min(1).max(24 * 365).default(24 * 30),
});

export type Env = z.infer<typeof envSchema>;

export class EnvError extends Error {
  constructor(public readonly issues: string[]) {
    super(`Configuração de ambiente inválida:\n- ${issues.join('\n- ')}`);
    this.name = 'EnvError';
  }
}

export function parseEnv(source: Record<string, string | undefined> = process.env): Env {
  const result = envSchema.safeParse(source);
  if (!result.success) {
    throw new EnvError(result.error.issues.map((issue) => `${issue.path.join('.')}: ${issue.message}`));
  }
  return result.data;
}

export interface FeatureFlags {
  /** Upload para o Vercel Blob disponivel. */
  blobStorage: boolean;
  /** Registro e verificacao de dominios na Vercel disponiveis. */
  vercelDomains: boolean;
  /** Envio real de e-mail disponivel. */
  transactionalEmail: boolean;
  /** Contratacao de planos na ValidaPay disponivel. */
  billing: boolean;
  /** Recebimento de webhooks de pagamento habilitado. */
  billingWebhooks: boolean;
  /** Job de reconciliacao habilitado. */
  billingReconciliation: boolean;
  /** Login com Google configurado (ID e segredo presentes). */
  googleAuth: boolean;
  /**
   * O assistente de suporte pode responder nesta instalacao.
   *
   * Diz se HA chave e se o ambiente permite -- nunca qual e a chave. Existe
   * porque, sem isto, conferir se a chave pegou exigia entrar no painel
   * mestre: a tela de configuracao esta atras de autenticacao, e a de
   * suporte so revela o estado depois de alguem perguntar alguma coisa.
   *
   * Mesma classe de informacao que `transactionalEmail` e `billing`, que ja
   * estao aqui: se o recurso esta ligado, e nao o segredo que o liga.
   *
   * O que ele NAO cobre: o ajuste do painel mestre, que fica no banco, e a
   * base de conhecimento. Com `true` aqui e nenhum artigo publicado, o
   * assistente continua sem ter o que responder.
   */
  supportAssistant: boolean;
  /**
   * Verificacao por codigo enviado por e-mail (2a etapa de todo login). Depende
   * do provedor de e-mail: sem ele o codigo nunca chegaria.
   */
  emailCodeAuth: boolean;
  /**
   * Integracao com o Google Analytics 4: credenciais Google + chave de cifra
   * valida. Independente de `googleAuth` ser usado para login, mas reaproveita as
   * mesmas credenciais.
   */
  googleAnalytics: boolean;
  /**
   * Desafio de bot nos formularios publicos. Exige as duas chaves do
   * Turnstile: com so uma delas o desafio nao fecha o ciclo e seria pior do
   * que nao ter -- atrito para a pessoa, sem verificacao no servidor.
   */
  botProtection: boolean;
  /**
   * Chave publica do desafio, para a tela montar o widget.
   *
   * Vazia quando o desafio esta desligado. Nao e segredo: o provedor a publica
   * na pagina por desenho -- o que prova alguma coisa e a conferencia do token
   * no servidor, com a outra chave.
   */
  turnstileSiteKey: string;
}

export function featureFlags(env: Env): FeatureFlags {
  return {
    blobStorage: Boolean(env.BLOB_READ_WRITE_TOKEN || env.BLOB_STORE_ID),
    vercelDomains: Boolean(env.VERCEL_API_TOKEN),
    supportAssistant: Boolean(env.GEMINI_API_KEY) && env.SUPORTE_IA_ATIVO,
    transactionalEmail: Boolean(env.RESEND_API_KEY),
    billing: Boolean(env.VALIDAPAY_CLIENT_ID && env.VALIDAPAY_CLIENT_SECRET),
    billingWebhooks: Boolean(env.VALIDAPAY_WEBHOOK_SECRET),
    billingReconciliation: Boolean(env.BILLING_RECONCILIATION_SECRET),
    googleAuth: Boolean(env.GOOGLE_CLIENT_ID && env.GOOGLE_CLIENT_SECRET),
    // Precisa das duas coisas: provedor configurado E o dono ter ligado.
    emailCodeAuth: Boolean(env.RESEND_API_KEY) && env.LOGIN_CODE_ENABLED,
    googleAnalytics: Boolean(
      env.GOOGLE_CLIENT_ID && env.GOOGLE_CLIENT_SECRET && parseEncryptionKey(env.INTEGRATIONS_ENCRYPTION_KEY),
    ),
    botProtection: Boolean(env.TURNSTILE_SITE_KEY && env.TURNSTILE_SECRET_KEY),
    turnstileSiteKey:
      env.TURNSTILE_SITE_KEY && env.TURNSTILE_SECRET_KEY ? env.TURNSTILE_SITE_KEY : '',
  };
}

/**
 * URL de retorno do login com Google.
 *
 * Tem que ser IGUAL, caractere por caractere, a uma das cadastradas no Google
 * Cloud: o Google recusa qualquer diferenca (inclusive barra no fim e http x
 * https).
 */
export function googleRedirectUri(env: Env): string {
  const explicit = env.GOOGLE_REDIRECT_URI?.trim();
  if (explicit) return explicit;
  return `${env.APP_URL.replace(/\/$/, '')}/api/auth/google/callback`;
}

/**
 * URL de retorno do Google Analytics. Distinta da do login: cada fluxo tem o seu
 * callback, e as duas precisam estar cadastradas no Google Cloud.
 */
export function analyticsRedirectUri(env: Env): string {
  const explicit = env.GOOGLE_ANALYTICS_REDIRECT_URI?.trim();
  if (explicit) return explicit;
  return `${env.APP_URL.replace(/\/$/, '')}/api/integrations/google-analytics/callback`;
}

/** Validade efetiva do cache dos relatorios do Analytics. */
export function analyticsCacheTtl(env: Env): number {
  return env.ANALYTICS_CACHE_TTL_SECONDS ?? (env.NODE_ENV === 'test' ? 0 : 300);
}

/** Validade efetiva do cache de autenticacao: 10 s, e 0 em teste a menos que se diga o contrario. */
export function authCacheTtl(env: Env): number {
  return env.AUTH_CACHE_TTL_SECONDS ?? (env.NODE_ENV === 'test' ? 0 : 10);
}

/** Validade efetiva do cache de respostas publicas: 5 s, e 0 em teste a menos que se diga o contrario. */
export function publicCacheTtl(env: Env): number {
  return env.PUBLIC_CACHE_TTL_SECONDS ?? (env.NODE_ENV === 'test' ? 0 : 5);
}

export function isProduction(env: Env): boolean {
  return env.NODE_ENV === 'production';
}

export function cookieSecure(env: Env): boolean {
  return env.COOKIE_SECURE ?? isProduction(env);
}

/** Hosts da plataforma, sempre incluindo o host de `APP_URL`. */
export function platformHosts(env: Env): string[] {
  const hosts = new Set(env.PLATFORM_HOSTS);
  try {
    hosts.add(new URL(env.APP_URL).hostname.toLowerCase());
  } catch {
    // APP_URL pode ser apenas um host em ambientes simples.
    hosts.add(env.APP_URL.replace(/^https?:\/\//, '').split('/')[0]?.toLowerCase() ?? '');
  }
  // Deploys de preview da Vercel pertencem a plataforma.
  hosts.add('*.vercel.app');
  hosts.delete('');
  return [...hosts];
}

/** Origens aceitas pelo CORS do painel. */
export function allowedOrigins(env: Env): string[] {
  const origins = new Set<string>();
  origins.add(env.APP_URL.replace(/\/$/, ''));
  if (!isProduction(env)) {
    origins.add('http://localhost:5173');
    origins.add('http://127.0.0.1:5173');
    origins.add('http://app.localhost:5173');
  }
  return [...origins];
}
