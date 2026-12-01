import { and, asc, desc, eq, schema } from '@codeca/database';
import {
  AppError,
  MOTIVOS_DE_ESCALADA,
  MOTIVO_DE_ESCALADA_LABELS,
  TICKET_CATEGORIAS,
  abrirConversaSchema,
  conversaAceitaMensagem,
  conversaComPessoa,
  perguntaSchema,
  tituloDaConversa,
  uuidSchema,
} from '@codeca/shared';
import { Hono, type Context } from 'hono';
import { z } from 'zod';
import { created, noContent, ok, parseJsonBody, parseParams } from '../lib/http.js';
import { RATE_LIMITS, enforceRateLimit } from '../lib/ratelimit.js';
import { responder } from '../lib/suporte/assistente.js';
import { configuracaoEfetiva } from '../lib/suporte/configuracao.js';
import { montarContexto, proximoNumero } from '../lib/suporte/contexto.js';
import { requireCapability, sessionOf } from '../middleware/auth.js';
import type { AppBindings } from '../types.js';

/**
 * A conversa com o assistente, do lado do cliente.
 *
 * As garantias do arquivo de chamados valem todas aqui, e mais tres:
 *
 * 1. **A pergunta e gravada ANTES de falar com o provedor.** Queda, prazo
 *    estourado ou processo morto no meio nao apagam o que a pessoa escreveu.
 * 2. **A conversa nunca e o unico caminho.** `escalar` abre chamado mesmo com
 *    o assistente fora do ar -- e, quando ele esta fora, a propria conversa
 *    ja diz isso e oferece o chamado.
 * 3. **O assistente nao recebe dado da empresa.** Nem nome, nem plano, nem
 *    uso, nem e-mail. So a pergunta e os trechos da base. O retrato da
 *    empresa existe e vai para o CHAMADO, lido por gente desta plataforma.
 */

const params = z.object({ tenantId: uuidSchema, conversaId: uuidSchema });

/**
 * A categoria do chamado que a conversa vira.
 *
 * As mesmas do chamado aberto a mao -- a fila de atendimento filtra por elas,
 * e uma lista propria aqui criaria categoria que a fila nao conhece.
 */
const escalarSchema = z.object({
  categoria: z.enum(TICKET_CATEGORIAS).default('outro'),
  /**
   * Por que o cliente pediu uma pessoa.
   *
   * Vai para o chamado porque muda o atendimento: "parece um erro do
   * sistema" e "prefiro falar com uma pessoa" pedem respostas diferentes, e
   * descobrir isso lendo a conversa inteira custa tempo de quem atende.
   */
  motivo: z.enum(MOTIVOS_DE_ESCALADA).default('quero_pessoa'),
});

export function suporteConversaRoutes() {
  const app = new Hono<AppBindings>();

  /** As conversas da empresa, da mais recente para a mais antiga. */
  app.get('/:tenantId/suporte/conversas', requireCapability('support:read'), async (c) => {
    const ctx = c.get('ctx');
    const tenant = c.get('tenant');

    const linhas = await ctx.db
      .select({
        id: schema.supportConversations.id,
        titulo: schema.supportConversations.titulo,
        status: schema.supportConversations.status,
        createdAt: schema.supportConversations.createdAt,
        updatedAt: schema.supportConversations.updatedAt,
      })
      .from(schema.supportConversations)
      .where(eq(schema.supportConversations.tenantId, tenant.tenantId))
      .orderBy(desc(schema.supportConversations.updatedAt))
      .limit(30);

    // Ativo e permitido E existir: a configuracao libera, a fabrica diz se ha.
    const configuracao = await configuracaoEfetiva(ctx.db, ctx.env);
    const assistente = configuracao.permitido ? ctx.assistente(configuracao.modelo) : null;
    return ok(c, { conversas: linhas, assistenteAtivo: Boolean(assistente) });
  });

  /** Uma conversa com as mensagens. */
  app.get('/:tenantId/suporte/conversas/:conversaId', requireCapability('support:read'), async (c) => {
    const ctx = c.get('ctx');
    const tenant = c.get('tenant');
    const { conversaId } = parseParams(c, params);

    const conversa = await acharConversa(c, conversaId);
    const mensagens = await ctx.db
      .select({
        id: schema.supportMessages.id,
        autor: schema.supportMessages.autor,
        corpo: schema.supportMessages.corpo,
        trechos: schema.supportMessages.trechos,
        createdAt: schema.supportMessages.createdAt,
      })
      .from(schema.supportMessages)
      .where(
        and(
          eq(schema.supportMessages.conversaId, conversaId),
          eq(schema.supportMessages.tenantId, tenant.tenantId),
        ),
      )
      .orderBy(asc(schema.supportMessages.createdAt));

    // O chamado que nasceu desta conversa, quando houver.
    const [chamado] = await ctx.db
      .select({ id: schema.tickets.id, numero: schema.tickets.numero })
      .from(schema.tickets)
      .where(
        and(eq(schema.tickets.conversaId, conversaId), eq(schema.tickets.tenantId, tenant.tenantId)),
      )
      .limit(1);

    return ok(c, { ...conversa, mensagens, chamado: chamado ?? null });
  });

  /** Comeca uma conversa com a primeira pergunta. */
  app.post('/:tenantId/suporte/conversas', requireCapability('support:write'), async (c) => {
    const ctx = c.get('ctx');
    const tenant = c.get('tenant');
    const sessao = sessionOf(c);
    const entrada = await parseJsonBody(c, abrirConversaSchema);

    await enforceRateLimit(ctx.db, RATE_LIMITS.suporteAssistente, tenant.tenantId, ctx.now());

    const [site] = await ctx.db
      .select({ id: schema.sites.id })
      .from(schema.sites)
      .where(eq(schema.sites.tenantId, tenant.tenantId))
      .limit(1);

    const [conversa] = await ctx.db
      .insert(schema.supportConversations)
      .values({
        tenantId: tenant.tenantId,
        siteId: site?.id ?? null,
        abertaPor: sessao.user.id,
        titulo: tituloDaConversa(entrada.pergunta),
        status: 'aberta',
        origemUrl: entrada.origemUrl,
        createdAt: ctx.now(),
        updatedAt: ctx.now(),
      })
      .returning({ id: schema.supportConversations.id });

    const resposta = await perguntar(c, conversa!.id, entrada.pergunta);
    return created(c, { id: conversa!.id, ...resposta });
  });

  /** Mais uma pergunta na mesma conversa. */
  app.post(
    '/:tenantId/suporte/conversas/:conversaId/mensagens',
    requireCapability('support:write'),
    async (c) => {
      const ctx = c.get('ctx');
      const tenant = c.get('tenant');
      const { conversaId } = parseParams(c, params);
      const entrada = await parseJsonBody(c, perguntaSchema);

      const conversa = await acharConversa(c, conversaId);
      if (!conversaAceitaMensagem(conversa.status)) {
        throw AppError.conflict('Esta conversa foi encerrada. Comece uma nova.');
      }

      /*
        Com uma PESSOA no caso, a mensagem vai para o chamado -- e o
        assistente nao e chamado.

        Responder por cima de um atendimento humano em andamento seria o
        assistente falando no lugar de quem ja esta olhando o problema, e o
        cliente nao teria como saber qual das duas respostas vale.
      */
      if (conversaComPessoa(conversa.status)) {
        await enforceRateLimit(ctx.db, RATE_LIMITS.suporteMensagem, tenant.tenantId, ctx.now());
        return ok(c, await escreverParaOSuporte(c, conversaId, entrada.pergunta));
      }

      await enforceRateLimit(ctx.db, RATE_LIMITS.suporteAssistente, tenant.tenantId, ctx.now());
      return ok(c, await perguntar(c, conversaId, entrada.pergunta));
    },
  );

  /**
   * Vira chamado.
   *
   * A conversa inteira vai junto, na primeira mensagem do chamado: quem
   * atende precisa ver o que o assistente ja respondeu, para nao repetir --
   * e para corrigir, quando a resposta estiver errada.
   *
   * Funciona com o assistente fora do ar, por desenho: abrir chamado nao
   * depende dele.
   */
  app.post(
    '/:tenantId/suporte/conversas/:conversaId/escalar',
    requireCapability('support:write'),
    async (c) => {
      const ctx = c.get('ctx');
      const tenant = c.get('tenant');
      const sessao = sessionOf(c);
      const { conversaId } = parseParams(c, params);
      const entrada = await parseJsonBody(c, escalarSchema);

      const conversa = await acharConversa(c, conversaId);
      if (conversaComPessoa(conversa.status)) {
        throw AppError.conflict('Esta conversa já está com o suporte.');
      }
      if (conversa.status === 'encerrada') {
        throw AppError.conflict('Esta conversa foi encerrada. Comece uma nova.');
      }

      await enforceRateLimit(ctx.db, RATE_LIMITS.suporteAbertura, tenant.tenantId, ctx.now());

      const mensagens = await ctx.db
        .select({ autor: schema.supportMessages.autor, corpo: schema.supportMessages.corpo })
        .from(schema.supportMessages)
        .where(
          and(
            eq(schema.supportMessages.conversaId, conversaId),
            eq(schema.supportMessages.tenantId, tenant.tenantId),
          ),
        )
        .orderBy(asc(schema.supportMessages.createdAt));

      const { contexto, siteId } = await montarContexto(ctx.db, {
        tenantId: tenant.tenantId,
        usuario: {
          id: sessao.user.id,
          nome: sessao.user.name,
          email: sessao.user.email,
          papel: tenant.role,
        },
        origemUrl: conversa.origemUrl,
        agora: ctx.now(),
      });

      /*
        Mesma disputa de numero da abertura de chamado: o indice unico recusa
        a segunda tentativa simultanea e esta tenta de novo.
      */
      let criado: { id: string; numero: number } | null = null;
      for (let tentativa = 0; tentativa < 3 && !criado; tentativa += 1) {
        const numero = await proximoNumero(ctx.db, tenant.tenantId);
        try {
          const [linha] = await ctx.db
            .insert(schema.tickets)
            .values({
              tenantId: tenant.tenantId,
              siteId,
              openedBy: sessao.user.id,
              numero,
              assunto: conversa.titulo || 'Dúvida pelo assistente',
              categoria: entrada.categoria,
              status: 'aberto',
              contexto,
              origemUrl: conversa.origemUrl,
              conversaId,
              createdAt: ctx.now(),
              updatedAt: ctx.now(),
            })
            .returning({ id: schema.tickets.id, numero: schema.tickets.numero });
          criado = linha ?? null;
        } catch {
          criado = null;
        }
      }
      if (!criado) throw AppError.internal('Não foi possível abrir o chamado. Tente novamente.');

      await ctx.db.insert(schema.ticketMessages).values({
        ticketId: criado.id,
        tenantId: tenant.tenantId,
        author: 'cliente',
        authorUserId: sessao.user.id,
        body: transcrever(mensagens),
        createdAt: ctx.now(),
      });

      await ctx.db
        .update(schema.supportConversations)
        .set({ status: 'aguardando_humano', motivoDaEscalada: entrada.motivo, updatedAt: ctx.now() })
        .where(
          and(
            eq(schema.supportConversations.id, conversaId),
            eq(schema.supportConversations.tenantId, tenant.tenantId),
          ),
        );

      await ctx.db.insert(schema.supportMessages).values({
        conversaId,
        tenantId: tenant.tenantId,
        autor: 'sistema',
        corpo: `Pedido enviado ao suporte (chamado ${criado.numero}). A resposta aparece aqui mesmo, nesta conversa.`,
        createdAt: ctx.now(),
      });

      return created(c, { ticketId: criado.id, numero: criado.numero });
    },
  );

  /**
   * Apaga a conversa da lista do cliente.
   *
   * ## O que NAO e apagado, e por que
   *
   * O CHAMADO que nasceu dela fica. Ele e o registro do atendimento, pode
   * estar em andamento, e nao pertence so a quem apertou o botao: apagar a
   * conversa levando o chamado junto deixaria quem atende sem o caso no meio
   * da conversa. O vinculo e desfeito (`conversa_id` fica nulo) para o
   * chamado nao apontar para o que nao existe mais.
   *
   * As mensagens vao junto, por cascata -- e isso e o esperado: sao a
   * conversa.
   */
  app.delete('/:tenantId/suporte/conversas/:conversaId', requireCapability('support:write'), async (c) => {
    const ctx = c.get('ctx');
    const tenant = c.get('tenant');
    const { conversaId } = parseParams(c, params);

    await acharConversa(c, conversaId);

    await ctx.db
      .update(schema.tickets)
      .set({ conversaId: null, updatedAt: ctx.now() })
      .where(
        and(eq(schema.tickets.conversaId, conversaId), eq(schema.tickets.tenantId, tenant.tenantId)),
      );

    await ctx.db
      .delete(schema.supportConversations)
      .where(
        and(
          eq(schema.supportConversations.id, conversaId),
          eq(schema.supportConversations.tenantId, tenant.tenantId),
        ),
      );

    return noContent(c);
  });

  return app;
}

/**
 * Grava a pergunta, busca a resposta e grava o que vier.
 *
 * A gravacao da pergunta vem PRIMEIRO, e e isso que faz a conversa sobreviver
 * a uma falha do provedor.
 */
/**
 * A mensagem do cliente quando ha uma PESSOA no caso.
 *
 * Vai para os dois lugares, e de proposito: fica na conversa, que e onde o
 * cliente esta olhando, e entra no chamado, que e onde quem atende trabalha.
 * Duas telas lendo a mesma troca, sem ninguem precisar copiar nada.
 *
 * O assistente nao e chamado aqui. Ver o comentario da rota.
 */
async function escreverParaOSuporte(c: Context<AppBindings>, conversaId: string, texto: string) {
  const ctx = c.get('ctx');
  const tenant = c.get('tenant');
  const sessao = sessionOf(c);

  await ctx.db.insert(schema.supportMessages).values({
    conversaId,
    tenantId: tenant.tenantId,
    autor: 'cliente',
    corpo: texto,
    createdAt: ctx.now(),
  });

  const [chamado] = await ctx.db
    .select({ id: schema.tickets.id, status: schema.tickets.status })
    .from(schema.tickets)
    .where(
      and(eq(schema.tickets.conversaId, conversaId), eq(schema.tickets.tenantId, tenant.tenantId)),
    )
    .limit(1);

  if (chamado) {
    await ctx.db.insert(schema.ticketMessages).values({
      ticketId: chamado.id,
      tenantId: tenant.tenantId,
      author: 'cliente',
      authorUserId: sessao.user.id,
      body: texto,
      createdAt: ctx.now(),
    });

    /*
      O cliente respondeu: a vez volta para o suporte.

      Mesma regra do chamado aberto a mao -- sem isso a pessoa veria, na
      propria tela, que a bola continua com ela depois de ter respondido.
    */
    if (chamado.status === 'aguardando_cliente') {
      await ctx.db
        .update(schema.tickets)
        .set({ status: 'em_atendimento', updatedAt: ctx.now() })
        .where(eq(schema.tickets.id, chamado.id));
    }
  }

  await ctx.db
    .update(schema.supportConversations)
    .set({ status: 'aguardando_humano', updatedAt: ctx.now() })
    .where(
      and(
        eq(schema.supportConversations.id, conversaId),
        eq(schema.supportConversations.tenantId, tenant.tenantId),
      ),
    );

  return {
    reenvio: false,
    resposta: {
      autor: 'sistema' as const,
      corpo: 'Mensagem enviada ao suporte. A resposta aparece aqui.',
      trechos: [],
    },
    falha: null,
  };
}

/**
 * Quanto tempo a mesma pergunta e tratada como reenvio, e nao como pergunta nova.
 *
 * Dez segundos: ninguem reescreve a mesma frase inteira de proposito nesse
 * intervalo, e e exatamente a janela do clique duplo, da aba aberta duas
 * vezes e do "enviar" apertado de novo porque a resposta demorou.
 */
const JANELA_DE_REENVIO_MS = 10_000;

async function perguntar(c: Context<AppBindings>, conversaId: string, pergunta: string) {
  const ctx = c.get('ctx');
  const tenant = c.get('tenant');

  /*
    Reenvio da MESMA pergunta: devolve o que ja foi respondido.

    A trava contra clique duplo existe na tela, mas ela nao cobre duas abas,
    um "atualizar" no meio da espera, nem uma repeticao automatica da
    requisicao. Sem esta guarda, cada repeticao vira uma chamada paga ao
    provedor e um par de mensagens duplicadas na conversa -- e o cliente ve a
    propria pergunta duas vezes seguidas, o que parece defeito.
  */
  const recentes = await ctx.db
    .select({
      id: schema.supportMessages.id,
      autor: schema.supportMessages.autor,
      corpo: schema.supportMessages.corpo,
      trechos: schema.supportMessages.trechos,
      createdAt: schema.supportMessages.createdAt,
    })
    .from(schema.supportMessages)
    .where(
      and(
        eq(schema.supportMessages.conversaId, conversaId),
        eq(schema.supportMessages.tenantId, tenant.tenantId),
      ),
    )
    .orderBy(desc(schema.supportMessages.createdAt))
    .limit(2);

  const [ultima, penultima] = recentes;
  if (
    ultima &&
    penultima &&
    ultima.autor !== 'cliente' &&
    penultima.autor === 'cliente' &&
    penultima.corpo === pergunta &&
    ctx.now().getTime() - new Date(penultima.createdAt).getTime() < JANELA_DE_REENVIO_MS
  ) {
    return {
      resposta: { autor: ultima.autor, corpo: ultima.corpo, trechos: ultima.trechos },
      falha: null,
      /** A tela nao precisa saber; o registro operacional, sim. */
      reenvio: true,
    };
  }

  await ctx.db.insert(schema.supportMessages).values({
    conversaId,
    tenantId: tenant.tenantId,
    autor: 'cliente',
    corpo: pergunta,
    createdAt: ctx.now(),
  });

  /*
    As configuracoes sao lidas A CADA pergunta, e nao uma vez por processo.

    E uma consulta de uma linha, e e o que faz desligar o assistente pela tela
    ter efeito agora: guardado em memoria, o corte so valeria no proximo
    reinicio -- justamente o oposto do motivo de existir a tela.
  */
  const configuracao = await configuracaoEfetiva(ctx.db, ctx.env);

  const resultado = await responder({
    db: ctx.db,
    conversaId,
    tenantId: tenant.tenantId,
    pergunta,
    assistente: configuracao.permitido ? ctx.assistente(configuracao.modelo) : null,
    timeoutMs: configuracao.timeoutMs,
    limiteDeTrechos: configuracao.trechosPorResposta,
  });

  await ctx.db.insert(schema.supportMessages).values({
    conversaId,
    tenantId: tenant.tenantId,
    autor: resultado.autor,
    corpo: resultado.corpo,
    trechos: resultado.trechos,
    createdAt: ctx.now(),
  });

  await ctx.db
    .update(schema.supportConversations)
    .set({
      updatedAt: ctx.now(),
      ...(resultado.interacaoId ? { interacaoId: resultado.interacaoId } : {}),
      ...(resultado.provedor ? { provedor: resultado.provedor } : {}),
    })
    .where(
      and(
        eq(schema.supportConversations.id, conversaId),
        eq(schema.supportConversations.tenantId, tenant.tenantId),
      ),
    );

  return {
    reenvio: false,
    resposta: { autor: resultado.autor, corpo: resultado.corpo, trechos: resultado.trechos },
    /*
      `falha` diz a TELA o que aconteceu, sem detalhe de provedor: e o que
      permite oferecer o chamado na hora certa, em vez de deixar o cliente
      perguntar de novo para o mesmo silencio.
    */
    falha: resultado.falha,
  };
}

/** A conversa da empresa da sessao. Identificador de outra empresa da 404. */
async function acharConversa(c: Context<AppBindings>, conversaId: string) {
  const ctx = c.get('ctx');
  const tenant = c.get('tenant');
  const [conversa] = await ctx.db
    .select({
      id: schema.supportConversations.id,
      titulo: schema.supportConversations.titulo,
      status: schema.supportConversations.status,
      origemUrl: schema.supportConversations.origemUrl,
      createdAt: schema.supportConversations.createdAt,
      updatedAt: schema.supportConversations.updatedAt,
    })
    .from(schema.supportConversations)
    .where(
      and(
        eq(schema.supportConversations.id, conversaId),
        eq(schema.supportConversations.tenantId, tenant.tenantId),
      ),
    )
    .limit(1);
  if (!conversa) throw AppError.notFound('Conversa não encontrada.');
  return conversa;
}

/** A conversa virada em texto, para a primeira mensagem do chamado. */
function transcrever(mensagens: ReadonlyArray<{ autor: string; corpo: string }>): string {
  if (mensagens.length === 0) return 'Conversa sem mensagens.';
  const nome = { cliente: 'Cliente', assistente: 'Assistente', sistema: 'Sistema' } as const;
  return [
    'Conversa com o assistente antes de abrir o chamado:',
    '',
    ...mensagens.map((m) => `${nome[m.autor as keyof typeof nome] ?? m.autor}: ${m.corpo}`),
  ].join('\n');
}
