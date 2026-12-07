import { and, asc, desc, eq, gt, schema, sql } from '@codeca/database';
import {
  AppError,
  HISTORICO_DA_INTELIGENCIA,
  PROPOSTAS_PENDENTES_POR_EMPRESA,
  PROPOSTA_VALE_MINUTOS,
  aplicarPropostaSchema,
  perguntaDaInteligenciaSchema,
  uuidSchema,
  type ArgumentosDaOperacao,
  type CampoDaPrevia,
  type OperacaoDaIa,
} from '@codeca/shared';
import { Hono, type Context } from 'hono';
import { z } from 'zod';
import { loadContentUsage } from '../lib/content-usage.js';
import { CSRF_HEADER } from '../lib/cookies.js';
import { created, ok, parseJsonBody, parseParams } from '../lib/http.js';
import { despachar, pedidoDaOperacao } from '../lib/inteligencia/aplicar.js';
import { montarContextoDoSite } from '../lib/inteligencia/contexto.js';
import {
  alvoDaOperacao,
  confirmacaoDaAplicacao,
  montarPrevia,
  registroAtual,
  valoresAtuais,
} from '../lib/inteligencia/previa.js';
import { INSTRUCAO, SEM_PERMISSAO, montarEntrada } from '../lib/inteligencia/prompt.js';
import { NAO_DEU_PARA_PREPARAR, lerResposta } from '../lib/inteligencia/proposta.js';
import { loadEffectivePlan } from '../lib/plan-limits.js';
import { RATE_LIMITS, enforceRateLimit } from '../lib/ratelimit.js';
import { ErroDoAssistente, TIMEOUT_PADRAO_MS, type MotivoDaFalha } from '../lib/suporte/ia/index.js';
import { requireCapability, sessionOf } from '../middleware/auth.js';
import type { AppBindings } from '../types.js';

/**
 * A CODECA Intelligence: a conversa, a previa, a decisao e a aplicacao.
 *
 * ## A regra desta etapa, em uma frase
 *
 * **A IA propoe; o cliente escreve ao aprovar; o backend executa.**
 *
 * Nenhuma linha deste arquivo deixa o modelo escrever conteudo. O que ele
 * devolve e DADO -- validado contra os schemas do painel (etapa 4.2) e
 * guardado numa proposta. A escrita acontece depois, quando uma pessoa com
 * `content:write` aprova, e acontece pela MESMA rota que o painel usa, com a
 * sessao dessa pessoa (ver `lib/inteligencia/aplicar.ts`).
 *
 * Nao existe credencial de servico que permita a IA escrever. Nao e uma regra
 * que alguem possa remover sem perceber: e a ausencia de um caminho.
 *
 * ## Quem fala o que
 *
 * - `cliente`: o que a pessoa escreveu.
 * - `assistente`: o que o modelo escreveu -- perguntas e comentarios, nunca
 *   confirmacao de alteracao.
 * - `sistema`: o SERVIDOR. Toda frase que afirma que algo mudou e dele, e e
 *   escrita depois de a escrita ter dado certo.
 *
 * A especificacao proibe a IA afirmar que alterou algo que nao foi concluido.
 * Essa divisao de vozes e a forma de garantir isso: a frase da conclusao nao
 * passa pelo modelo.
 *
 * ## O isolamento entre empresas
 *
 * Toda consulta filtra por `tenant_id`, inclusive as que ja tem o
 * identificador em maos. Proposta, conversa e mensagem de outra empresa dao
 * **404**, nunca 403 -- a rota nao confirma que existem.
 */

const params = z.object({ tenantId: uuidSchema, propostaId: uuidSchema });

/** O recado de cada falha do provedor. Escrito aqui, nunca vindo dele. */
const RECADO: Record<MotivoDaFalha | 'sem_provedor', string> = {
  sem_provedor:
    'A CODECA Intelligence está indisponível no momento. Você pode editar o conteúdo normalmente pelas telas do painel.',
  nao_configurado:
    'A CODECA Intelligence ainda não está disponível nesta instalação. Use as telas do painel para editar o conteúdo.',
  limite:
    'A CODECA Intelligence atingiu o limite de uso por agora. Tente de novo em alguns minutos.',
  indisponivel: 'A CODECA Intelligence está fora do ar neste momento. Tente de novo em alguns minutos.',
  recusado: 'Não consegui preparar essa alteração agora. Tente de novo em alguns minutos.',
  tempo: 'A resposta demorou mais do que o esperado. Tente de novo.',
  resposta_invalida: NAO_DEU_PARA_PREPARAR,
};

export function inteligenciaRoutes(forward: (request: Request) => Response | Promise<Response>) {
  const app = new Hono<AppBindings>();

  /**
   * O estado da tela: a conversa em andamento, as mensagens e as propostas.
   *
   * `content:read` basta para ABRIR -- ler a propria conversa e leitura. Pedir
   * alteracao exige `content:write`, e a tela sabe disso por `podeEscrever`.
   */
  app.get('/:tenantId/inteligencia', requireCapability('content:read'), async (c) => {
    const ctx = c.get('ctx');
    const tenant = c.get('tenant');

    const [conversa] = await ctx.db
      .select({ id: schema.aiConversations.id, titulo: schema.aiConversations.titulo })
      .from(schema.aiConversations)
      .where(eq(schema.aiConversations.tenantId, tenant.tenantId))
      .orderBy(desc(schema.aiConversations.updatedAt))
      .limit(1);

    const mensagens = conversa ? await lerMensagens(c, conversa.id) : [];
    const propostas = conversa ? await lerPropostas(c, conversa.id) : [];

    return ok(c, {
      conversa: conversa ?? null,
      mensagens,
      propostas,
      disponivel: Boolean(ctx.assistente(ctx.env.GEMINI_MODEL)),
      podeEscrever: tenant.capabilities.has('content:write'),
      /* O aviso de quem so pode ler vem do servidor, nao do modelo. */
      semPermissao: tenant.capabilities.has('content:write') ? '' : SEM_PERMISSAO,
    });
  });

  /**
   * Um pedido em linguagem natural.
   *
   * A mensagem do cliente e gravada ANTES de falar com o provedor: queda,
   * prazo estourado ou processo morto no meio nao apagam o que a pessoa
   * escreveu.
   */
  app.post('/:tenantId/inteligencia/mensagens', requireCapability('content:write'), async (c) => {
    const ctx = c.get('ctx');
    const tenant = c.get('tenant');
    const sessao = sessionOf(c);
    const entrada = await parseJsonBody(c, perguntaDaInteligenciaSchema);

    await enforceRateLimit(ctx.db, RATE_LIMITS.inteligenciaPedido, tenant.tenantId, ctx.now());

    const conversaId = entrada.conversaId
      ? (await acharConversa(c, entrada.conversaId)).id
      : await abrirConversa(c, entrada.texto);

    /*
      Reenvio do MESMO pedido: devolve o que ja esta na conversa.

      A trava de clique duplo existe na tela e nao cobre duas abas, um
      "atualizar" no meio da espera nem uma repeticao automatica. Sem esta
      guarda, cada repeticao vira uma chamada paga e uma proposta duplicada
      na fila de decisao.
    */
    const repetido = await reenvio(c, conversaId, entrada.texto);
    if (repetido) return ok(c, { conversaId, ...repetido, reenvio: true });

    await ctx.db.insert(schema.aiMessages).values({
      conversaId,
      tenantId: tenant.tenantId,
      autor: 'cliente',
      corpo: entrada.texto,
      createdAt: ctx.now(),
    });

    /*
      A fila de decisao tem teto, e o provedor NAO e chamado quando ela esta
      cheia.

      Dez propostas pendentes nao e uso normal: e alguem pedindo sem decidir, e
      cada pedido a mais custa uma chamada paga para produzir uma linha que vai
      expirar sem ninguem olhar.
    */
    const pendentes = await contarPendentes(c);
    if (pendentes >= PROPOSTAS_PENDENTES_POR_EMPRESA) {
      return ok(c, {
        conversaId,
        ...(await responderPeloSistema(
          c,
          conversaId,
          `Você tem ${pendentes} alterações esperando a sua decisão. `
            + 'Aprove ou descarte alguma antes de pedir outra.',
        )),
      });
    }

    const assistente = ctx.assistente(ctx.env.GEMINI_MODEL);
    if (!assistente) {
      return ok(c, { conversaId, ...(await responderPeloSistema(c, conversaId, RECADO.sem_provedor)) });
    }

    const contexto = await montarContextoDoSite({
      db: ctx.db,
      tenantId: tenant.tenantId,
      siteId: tenant.siteId,
      capacidades: [...tenant.capabilities],
      vagasRestantes: await vagasRestantes(c),
    });

    const anteriores = await ctx.db
      .select({ autor: schema.aiMessages.autor, corpo: schema.aiMessages.corpo })
      .from(schema.aiMessages)
      .where(
        and(
          eq(schema.aiMessages.conversaId, conversaId),
          eq(schema.aiMessages.tenantId, tenant.tenantId),
        ),
      )
      .orderBy(asc(schema.aiMessages.createdAt))
      .limit(HISTORICO_DA_INTELIGENCIA * 2 + 2);

    let bruto = '';
    try {
      const resposta = await assistente.responder({
        instrucao: INSTRUCAO,
        entrada: montarEntrada({
          pedido: entrada.texto,
          contexto,
          /* O proprio pedido ja esta gravado: sai do historico para nao repetir. */
          historico: anteriores.slice(0, -1),
        }),
        timeoutMs: TIMEOUT_PADRAO_MS,
      });
      bruto = resposta.texto;
      await ctx.db
        .update(schema.aiConversations)
        .set({ provedor: resposta.provedor, updatedAt: ctx.now() })
        .where(
          and(
            eq(schema.aiConversations.id, conversaId),
            eq(schema.aiConversations.tenantId, tenant.tenantId),
          ),
        );
    } catch (erro) {
      const motivo = erro instanceof ErroDoAssistente ? erro.motivo : 'indisponivel';
      /*
        O detalhe do provedor vai para o registro operacional, e nunca para o
        cliente: pode trazer nome de projeto, trecho de chave ou endpoint.
      */
      await ctx.monitor.report({
        kind: 'api_error',
        severity: motivo === 'nao_configurado' ? 'info' : 'warning',
        message: `CODECA Intelligence: provedor falhou (${motivo}).`,
        context: {
          area: 'inteligencia',
          motivo,
          detalhe: erro instanceof ErroDoAssistente ? erro.detalhe : '',
          tenantId: tenant.tenantId,
        },
        error: erro,
        alertKey: `inteligencia_${motivo}`,
      });
      return ok(c, {
        conversaId,
        ...(await responderPeloSistema(c, conversaId, RECADO[motivo])),
        falha: motivo,
      });
    }

    const leitura = lerResposta(bruto, contexto);

    if (leitura.tipo === 'invalida') {
      /*
        Resposta recusada e sinal de qualidade do modelo, nao queda. Registrada
        com o motivo tecnico para quem opera poder medir quanto o modelo em uso
        erra -- e trocar o modelo com numero, nao por impressao.
      */
      await ctx.monitor.report({
        kind: 'api_error',
        severity: 'warning',
        message: 'CODECA Intelligence: resposta do modelo recusada na validação.',
        context: { area: 'inteligencia', motivo: leitura.motivo, tenantId: tenant.tenantId },
        alertKey: 'inteligencia_resposta_recusada',
      });
      return ok(c, {
        conversaId,
        ...(await responderPeloSistema(c, conversaId, leitura.paraOCliente)),
      });
    }

    if (leitura.tipo === 'conversa') {
      const mensagem = await gravarMensagem(c, conversaId, 'assistente', leitura.texto);
      return ok(c, { conversaId, mensagens: [mensagem], proposta: null });
    }

    /*
      Proposta: a previa e montada AQUI, com o estado lido do banco. O texto
      que o cliente le ao aprovar e do servidor -- ver `previa.ts`.
    */
    const argumentos = leitura.argumentos as ArgumentosDaOperacao[OperacaoDaIa];
    const preparada = await prepararPrevia(c, leitura.operacao, argumentos);
    if (!preparada) {
      return ok(c, {
        conversaId,
        ...(await responderPeloSistema(
          c,
          conversaId,
          'O conteúdo mudou enquanto eu preparava a alteração. Peça de novo, por favor.',
        )),
      });
    }
    if (preparada.previa.length === 0) {
      return ok(c, {
        conversaId,
        ...(await responderPeloSistema(
          c,
          conversaId,
          'O conteúdo já está desse jeito, então não há nada para alterar.',
        )),
      });
    }

    const mensagens: Array<{ autor: string; corpo: string }> = [];
    if (leitura.comentario) {
      mensagens.push(await gravarMensagem(c, conversaId, 'assistente', leitura.comentario));
    }

    const [proposta] = await ctx.db
      .insert(schema.aiProposals)
      .values({
        tenantId: tenant.tenantId,
        siteId: tenant.siteId,
        conversaId,
        operacao: leitura.operacao,
        argumentos: argumentos as Record<string, unknown>,
        resumo: preparada.resumo,
        previa: preparada.previa,
        status: 'pendente',
        criadaPor: sessao.user.id,
        expiraEm: new Date(ctx.now().getTime() + PROPOSTA_VALE_MINUTOS * 60_000),
        createdAt: ctx.now(),
        updatedAt: ctx.now(),
      })
      .returning();

    return created(c, { conversaId, mensagens, proposta: proposta ?? null });
  });

  /**
   * Aprovar: aqui, e so aqui, o conteudo muda.
   *
   * Quatro conferencias antes de despachar, e cada uma ja aconteceu de
   * verdade em sistemas parecidos:
   *
   * 1. a proposta ainda esta pendente (ninguem aplica duas vezes);
   * 2. nao venceu o prazo (meia hora: previa velha descreve outro site);
   * 3. o registro ainda existe;
   * 4. **o lado "de" da previa ainda e verdade**. Se alguem editou pela tela
   *    no meio do caminho, aplicar sobrescreveria aquela edicao -- e o cliente
   *    teria aprovado uma previa que deixou de ser verdadeira.
   */
  app.post(
    '/:tenantId/inteligencia/propostas/:propostaId/aplicar',
    requireCapability('content:write'),
    async (c) => {
      const ctx = c.get('ctx');
      const tenant = c.get('tenant');
      const sessao = sessionOf(c);
      const { propostaId } = parseParams(c, params);
      /* O corpo existe para o consentimento ser explicito, e nao um clique solto. */
      await parseJsonBody(c, aplicarPropostaSchema);

      const proposta = await acharProposta(c, propostaId);
      if (proposta.status !== 'pendente') {
        throw AppError.conflict('Esta alteração já foi decidida.');
      }
      if (new Date(proposta.expiraEm).getTime() <= ctx.now().getTime()) {
        await encerrarProposta(c, propostaId, 'expirada', 'prazo vencido');
        throw AppError.conflict(
          'O prazo desta alteração venceu. Peça de novo e eu preparo uma prévia atualizada.',
        );
      }

      const operacao = proposta.operacao as OperacaoDaIa;
      const argumentos = proposta.argumentos as ArgumentosDaOperacao[OperacaoDaIa];

      const atual = await estadoAtual(c, operacao, argumentos);
      if (!atual) {
        await encerrarProposta(c, propostaId, 'invalida', 'registro nao existe mais');
        await gravarMensagem(
          c,
          proposta.conversaId,
          'sistema',
          'Não apliquei: o conteúdo que seria alterado não existe mais.',
        );
        throw AppError.conflict('O conteúdo que seria alterado não existe mais.');
      }

      const agora = await valoresAtuais(ctx.db, tenant.siteId, tenant.tenantId, operacao, argumentos);
      const divergente = (proposta.previa as CampoDaPrevia[]).find(
        (campo) => (agora?.[campo.campo] ?? '') !== campo.de,
      );
      if (divergente) {
        await encerrarProposta(c, propostaId, 'invalida', `campo ${divergente.campo} mudou`);
        const aviso =
          `Não apliquei: o campo “${divergente.rotulo}” mudou depois que a prévia foi preparada. `
          + 'Peça de novo para eu montar uma prévia atualizada.';
        await gravarMensagem(c, proposta.conversaId, 'sistema', aviso);
        throw AppError.conflict(aviso);
      }

      const resposta = await despachar({
        forward,
        base: baseDaEmpresa(c),
        pedido: pedidoDaOperacao(operacao, argumentos, atual),
        cabecalhos: {
          cookie: c.req.header('cookie') ?? '',
          csrf: c.req.header(CSRF_HEADER) ?? '',
          origin: c.req.header('origin') ?? '',
        },
      });

      if (!resposta.ok) {
        /*
          A rota recusou. O motivo guardado e a frase DELA -- ja em portugues e
          ja escrita para o cliente ("O seu plano chegou ao limite..."). E a
          mensagem na conversa diz que NAO aplicou: a confissao da falha e tao
          obrigatoria quanto a confirmacao do sucesso.
        */
        await encerrarProposta(c, propostaId, 'invalida', resposta.erro || `http ${resposta.status}`, {
          status: resposta.status,
        });
        const aviso = `Não apliquei a alteração. ${resposta.erro || 'Tente de novo em alguns minutos.'}`;
        await gravarMensagem(c, proposta.conversaId, 'sistema', aviso);
        throw new AppError('conflict', aviso);
      }

      await ctx.db
        .update(schema.aiProposals)
        .set({
          status: 'aplicada',
          decididaPor: sessao.user.id,
          decididaEm: ctx.now(),
          resultado: { status: resposta.status, criado: idDoResultado(resposta.corpo) },
          updatedAt: ctx.now(),
        })
        .where(
          and(eq(schema.aiProposals.id, propostaId), eq(schema.aiProposals.tenantId, tenant.tenantId)),
        );

      const confirmacao = confirmacaoDaAplicacao(
        operacao,
        argumentos,
        proposta.previa as CampoDaPrevia[],
      );
      const mensagem = await gravarMensagem(c, proposta.conversaId, 'sistema', confirmacao);

      return ok(c, { aplicada: true, mensagens: [mensagem] });
    },
  );

  /** Descartar. Nada e alterado, e a conversa registra a decisao. */
  app.post(
    '/:tenantId/inteligencia/propostas/:propostaId/rejeitar',
    requireCapability('content:write'),
    async (c) => {
      const { propostaId } = parseParams(c, params);
      const proposta = await acharProposta(c, propostaId);
      if (proposta.status !== 'pendente') {
        throw AppError.conflict('Esta alteração já foi decidida.');
      }

      await encerrarProposta(c, propostaId, 'rejeitada', '');
      const mensagem = await gravarMensagem(
        c,
        proposta.conversaId,
        'sistema',
        `Alteração descartada: ${alvoDaOperacao(
          proposta.operacao as OperacaoDaIa,
          proposta.argumentos as ArgumentosDaOperacao[OperacaoDaIa],
        )} não foi alterado.`,
      );

      return ok(c, { mensagens: [mensagem] });
    },
  );

  return app;
}

/** A URL do escopo da empresa, tirada da requisicao que esta sendo atendida. */
function baseDaEmpresa(c: Context<AppBindings>): URL {
  const url = new URL(c.req.url);
  const marcador = '/inteligencia';
  const posicao = url.pathname.indexOf(marcador);
  /*
    Nao se monta o caminho por configuracao: o mesmo codigo atende em
    producao, em pre-visualizacao e em teste, cada um com prefixo diferente.
  */
  if (posicao < 0) throw AppError.internal('Não foi possível montar o endereço interno.');
  const base = new URL(url.toString());
  base.pathname = url.pathname.slice(0, posicao);
  base.search = '';
  return base;
}

async function abrirConversa(c: Context<AppBindings>, primeiroPedido: string): Promise<string> {
  const ctx = c.get('ctx');
  const tenant = c.get('tenant');
  const sessao = sessionOf(c);
  const [conversa] = await ctx.db
    .insert(schema.aiConversations)
    .values({
      tenantId: tenant.tenantId,
      siteId: tenant.siteId,
      abertaPor: sessao.user.id,
      titulo: primeiroPedido.slice(0, 80),
      createdAt: ctx.now(),
      updatedAt: ctx.now(),
    })
    .returning({ id: schema.aiConversations.id });
  if (!conversa) throw AppError.internal('Não foi possível abrir a conversa.');
  return conversa.id;
}

/** A conversa da empresa da sessao. Identificador de outra empresa da 404. */
async function acharConversa(c: Context<AppBindings>, conversaId: string) {
  const ctx = c.get('ctx');
  const tenant = c.get('tenant');
  const [conversa] = await ctx.db
    .select({ id: schema.aiConversations.id })
    .from(schema.aiConversations)
    .where(
      and(
        eq(schema.aiConversations.id, conversaId),
        eq(schema.aiConversations.tenantId, tenant.tenantId),
      ),
    )
    .limit(1);
  if (!conversa) throw AppError.notFound('Conversa não encontrada.');
  return conversa;
}

/** A proposta da empresa da sessao. Identificador de outra empresa da 404. */
async function acharProposta(c: Context<AppBindings>, propostaId: string) {
  const ctx = c.get('ctx');
  const tenant = c.get('tenant');
  const [proposta] = await ctx.db
    .select()
    .from(schema.aiProposals)
    .where(
      and(eq(schema.aiProposals.id, propostaId), eq(schema.aiProposals.tenantId, tenant.tenantId)),
    )
    .limit(1);
  if (!proposta) throw AppError.notFound('Alteração não encontrada.');
  return proposta;
}

async function lerMensagens(c: Context<AppBindings>, conversaId: string) {
  const ctx = c.get('ctx');
  const tenant = c.get('tenant');
  return ctx.db
    .select({
      id: schema.aiMessages.id,
      autor: schema.aiMessages.autor,
      corpo: schema.aiMessages.corpo,
      createdAt: schema.aiMessages.createdAt,
    })
    .from(schema.aiMessages)
    .where(
      and(
        eq(schema.aiMessages.conversaId, conversaId),
        eq(schema.aiMessages.tenantId, tenant.tenantId),
      ),
    )
    .orderBy(asc(schema.aiMessages.createdAt));
}

async function lerPropostas(c: Context<AppBindings>, conversaId: string) {
  const ctx = c.get('ctx');
  const tenant = c.get('tenant');
  return ctx.db
    .select({
      id: schema.aiProposals.id,
      operacao: schema.aiProposals.operacao,
      resumo: schema.aiProposals.resumo,
      previa: schema.aiProposals.previa,
      status: schema.aiProposals.status,
      motivo: schema.aiProposals.motivo,
      expiraEm: schema.aiProposals.expiraEm,
      createdAt: schema.aiProposals.createdAt,
    })
    .from(schema.aiProposals)
    .where(
      and(
        eq(schema.aiProposals.conversaId, conversaId),
        eq(schema.aiProposals.tenantId, tenant.tenantId),
      ),
    )
    .orderBy(asc(schema.aiProposals.createdAt));
}

/**
 * Quantas propostas esperam decisao AGORA.
 *
 * As vencidas nao contam: ninguem fica travado por uma fila que o tempo ja
 * resolveu. Elas sao marcadas `expirada` quando alguem tenta aplicar.
 */
async function contarPendentes(c: Context<AppBindings>): Promise<number> {
  const ctx = c.get('ctx');
  const tenant = c.get('tenant');
  const [linha] = await ctx.db
    .select({ total: sql<number>`count(*)::int` })
    .from(schema.aiProposals)
    .where(
      and(
        eq(schema.aiProposals.tenantId, tenant.tenantId),
        eq(schema.aiProposals.status, 'pendente'),
        gt(schema.aiProposals.expiraEm, ctx.now()),
      ),
    );
  return linha?.total ?? 0;
}

/** Quantos conteudos ainda cabem no plano, ou `null` sem teto conhecido. */
async function vagasRestantes(c: Context<AppBindings>): Promise<number | null> {
  const ctx = c.get('ctx');
  const tenant = c.get('tenant');
  const plano = await loadEffectivePlan(ctx.db, tenant.tenantId);
  const max = plano.limits.maxContentRecords;
  if (!Number.isFinite(max)) return null;
  const { total } = await loadContentUsage(ctx.db, tenant.tenantId);
  return Math.max(0, max - total);
}

/** O estado gravado que a operacao vai substituir. `null` quando nao existe. */
async function estadoAtual(
  c: Context<AppBindings>,
  operacao: OperacaoDaIa,
  argumentos: ArgumentosDaOperacao[OperacaoDaIa],
): Promise<Record<string, unknown> | null> {
  const ctx = c.get('ctx');
  const tenant = c.get('tenant');

  if (operacao === 'documento.editar') {
    const args = argumentos as ArgumentosDaOperacao['documento.editar'];
    const [linha] = await ctx.db
      .select({ data: schema.contentDocuments.data })
      .from(schema.contentDocuments)
      .where(
        and(
          eq(schema.contentDocuments.siteId, tenant.siteId),
          eq(schema.contentDocuments.moduleKey, args.moduleKey),
        ),
      )
      .limit(1);
    /*
      Documento sem linha nao e erro: o modulo pode nunca ter sido preenchido.
      O `PUT` cria, e o corpo vai com so os campos propostos sobre um objeto
      vazio -- os defaults do schema completam o resto.
    */
    return (linha?.data ?? {}) as Record<string, unknown>;
  }

  if (operacao === 'colecao.criar') return {};

  const args = argumentos as ArgumentosDaOperacao['colecao.editar'];
  return registroAtual(ctx.db, tenant.tenantId, tenant.siteId, args.moduleKey, args.registroId);
}

/** A previa, com os rotulos que a empresa ve na tela. */
async function prepararPrevia(
  c: Context<AppBindings>,
  operacao: OperacaoDaIa,
  argumentos: ArgumentosDaOperacao[OperacaoDaIa],
) {
  const ctx = c.get('ctx');
  const tenant = c.get('tenant');

  const atuais = await valoresAtuais(ctx.db, tenant.siteId, tenant.tenantId, operacao, argumentos);
  if (!atuais) return null;

  const contexto = await montarContextoDoSite({
    db: ctx.db,
    tenantId: tenant.tenantId,
    siteId: tenant.siteId,
    capacidades: [...tenant.capabilities],
    vagasRestantes: null,
  });

  const rotulos = new Map<string, string>();
  for (const documento of contexto.documentos) {
    for (const campo of documento.campos) rotulos.set(campo.key, campo.label);
  }
  for (const colecao of contexto.colecoes) {
    for (const campo of colecao.campos) rotulos.set(campo.key, campo.label);
  }

  let tituloDoRegistro: string | undefined;
  if (operacao === 'colecao.editar') {
    const args = argumentos as ArgumentosDaOperacao['colecao.editar'];
    const colecao = contexto.colecoes.find((item) => item.moduleKey === args.moduleKey);
    tituloDoRegistro = colecao?.registros.find((r) => r.id === args.registroId)?.titulo;
  }

  return montarPrevia({
    operacao,
    argumentos,
    atuais,
    rotulos,
    ...(tituloDoRegistro ? { tituloDoRegistro } : {}),
  });
}

async function gravarMensagem(
  c: Context<AppBindings>,
  conversaId: string,
  autor: 'cliente' | 'assistente' | 'sistema',
  corpo: string,
) {
  const ctx = c.get('ctx');
  const tenant = c.get('tenant');
  const [mensagem] = await ctx.db
    .insert(schema.aiMessages)
    .values({ conversaId, tenantId: tenant.tenantId, autor, corpo, createdAt: ctx.now() })
    .returning({
      id: schema.aiMessages.id,
      autor: schema.aiMessages.autor,
      corpo: schema.aiMessages.corpo,
      createdAt: schema.aiMessages.createdAt,
    });
  if (!mensagem) throw AppError.internal('Não foi possível gravar a mensagem.');
  return mensagem;
}

/** Uma resposta do SERVIDOR na conversa, sem proposta. */
async function responderPeloSistema(c: Context<AppBindings>, conversaId: string, corpo: string) {
  return { mensagens: [await gravarMensagem(c, conversaId, 'sistema', corpo)], proposta: null };
}

async function encerrarProposta(
  c: Context<AppBindings>,
  propostaId: string,
  status: 'rejeitada' | 'expirada' | 'invalida',
  motivo: string,
  resultado?: Record<string, unknown>,
) {
  const ctx = c.get('ctx');
  const tenant = c.get('tenant');
  const sessao = c.get('session');
  await ctx.db
    .update(schema.aiProposals)
    .set({
      status,
      motivo,
      decididaPor: sessao?.user.id ?? null,
      decididaEm: ctx.now(),
      ...(resultado ? { resultado } : {}),
      updatedAt: ctx.now(),
    })
    .where(
      and(eq(schema.aiProposals.id, propostaId), eq(schema.aiProposals.tenantId, tenant.tenantId)),
    );
}

/**
 * Quanto tempo o mesmo pedido e tratado como reenvio.
 *
 * Dez segundos, o mesmo do assistente de suporte: e a janela do clique duplo,
 * da aba aberta duas vezes e do "enviar" apertado de novo porque demorou.
 */
const JANELA_DE_REENVIO_MS = 10_000;

async function reenvio(c: Context<AppBindings>, conversaId: string, texto: string) {
  const ctx = c.get('ctx');
  const tenant = c.get('tenant');

  const recentes = await ctx.db
    .select({
      id: schema.aiMessages.id,
      autor: schema.aiMessages.autor,
      corpo: schema.aiMessages.corpo,
      createdAt: schema.aiMessages.createdAt,
    })
    .from(schema.aiMessages)
    .where(
      and(
        eq(schema.aiMessages.conversaId, conversaId),
        eq(schema.aiMessages.tenantId, tenant.tenantId),
      ),
    )
    .orderBy(desc(schema.aiMessages.createdAt))
    .limit(3);

  const pedido = recentes.find((m) => m.autor === 'cliente');
  if (
    !pedido
    || pedido.corpo !== texto
    || ctx.now().getTime() - new Date(pedido.createdAt).getTime() >= JANELA_DE_REENVIO_MS
  ) {
    return null;
  }

  const depois = recentes.filter(
    (m) => m.autor !== 'cliente' && new Date(m.createdAt).getTime() >= new Date(pedido.createdAt).getTime(),
  );
  /* Sem resposta ainda: a primeira chamada esta em curso, e nao se duplica. */
  const [proposta] = await ctx.db
    .select({
      id: schema.aiProposals.id,
      operacao: schema.aiProposals.operacao,
      resumo: schema.aiProposals.resumo,
      previa: schema.aiProposals.previa,
      status: schema.aiProposals.status,
      expiraEm: schema.aiProposals.expiraEm,
    })
    .from(schema.aiProposals)
    .where(
      and(
        eq(schema.aiProposals.conversaId, conversaId),
        eq(schema.aiProposals.tenantId, tenant.tenantId),
        gt(schema.aiProposals.createdAt, new Date(pedido.createdAt)),
      ),
    )
    .limit(1);

  return { mensagens: depois.reverse(), proposta: proposta ?? null };
}

/** O identificador do que foi criado, quando a rota devolve um. */
function idDoResultado(corpo: unknown): string | null {
  if (!corpo || typeof corpo !== 'object') return null;
  for (const valor of Object.values(corpo as Record<string, unknown>)) {
    if (valor && typeof valor === 'object') {
      const id = (valor as { id?: unknown }).id;
      if (typeof id === 'string') return id;
    }
  }
  return null;
}
