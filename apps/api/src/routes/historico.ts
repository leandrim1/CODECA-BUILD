import {
  ENTIDADES_VERSIONADAS,
  VERSOES_POR_REGISTRO,
  paginate,
  restaurarVersaoSchema,
  uuidSchema,
  versaoQuerySchema,
} from '@codeca/shared';
import { Hono } from 'hono';
import { z } from 'zod';
import { AUDIT_ACTIONS } from '../lib/audit.js';
import { auditFromContext } from '../lib/audit-context.js';
import { ok, parseJsonBody, parseParams, parseQuery } from '../lib/http.js';
import { queueContentPublished } from '../lib/integration/outbound.js';
import { lerVersao, listarVersoes, restaurarVersao } from '../lib/versoes-de-conteudo.js';
import { requireCapability, sessionOf } from '../middleware/auth.js';
import type { AppBindings } from '../types.js';

/**
 * Historico de conteudo: ler versoes anteriores e voltar a elas.
 *
 * A gravacao das versoes acontece nas rotas de conteudo, nao aqui -- este
 * roteador e a parte que torna o historico util para quem usa: ver como
 * estava, e voltar.
 *
 * Duas regras atravessam o arquivo:
 *
 * 1. **Ler o historico e `content:read`; restaurar e `content:write`.** Quem
 *    pode ver o conteudo pode ver como ele estava; voltar o texto de ontem
 *    muda o que o site serve, e isso e escrita.
 * 2. **Empresa e site vem do contexto ja verificado.** Nunca do corpo nem da
 *    consulta -- um identificador trocado na requisicao nao alcanca historico
 *    de outra empresa.
 */
export function historicoRoutes() {
  const app = new Hono<AppBindings>();

  /*
    A ORDEM IMPORTA, E ESTE ARQUIVO JA FOI MORDIDO POR ELA.

    `/historico/versao/<id>` casa com `/historico/:entityType/:entityId`:
    "versao" entra como tipo de entidade e o `z.enum` recusa com 422. As
    rotas especificas vem PRIMEIRO, e a generica fica no fim.

    Tres testes falharam por isto antes de a ordem ser corrigida -- e nenhum
    deles reclamou de rota: a leitura da versao simplesmente devolvia erro de
    validacao, como se o identificador estivesse errado.
  */
  /** Uma versao, com o instantaneo. E o que a tela mostra como "era assim". */
  app.get('/:tenantId/historico/versao/:versaoId', requireCapability('content:read'), async (c) => {
    const ctx = c.get('ctx');
    const tenant = c.get('tenant');
    const { versaoId } = parseParams(c, z.object({ tenantId: uuidSchema, versaoId: uuidSchema }));

    const versao = await lerVersao({
      db: ctx.db,
      tenantId: tenant.tenantId,
      siteId: tenant.siteId,
      versaoId,
    });

    return ok(c, { versao });
  });

  /**
   * Volta o registro ao estado daquela versao.
   *
   * ## A confirmacao e recusada AQUI, nao na tela
   *
   * A especificacao pede confirmacao, e tela nao e lugar de garantia: um
   * clique acidental, ou uma chamada direta, sobrescreveria o que esta
   * publicado. Sem `confirmado: true` no corpo a rota recusa com 422 -- e
   * quem recusa e o SCHEMA, nao um `if` que alguem pode remover sem perceber.
   *
   * ## Restaurar e desfazivel
   *
   * O estado atual e guardado como versao antes de ser sobrescrito, com
   * origem `restauracao`. Quem restaurou a versao errada volta. Sem isso, a
   * tela que existe para consertar erro poderia criar um erro sem volta.
   */
  app.post(
    '/:tenantId/historico/versao/:versaoId/restaurar',
    requireCapability('content:write'),
    async (c) => {
      const ctx = c.get('ctx');
      const tenant = c.get('tenant');
      const sessao = sessionOf(c);
      const { versaoId } = parseParams(c, z.object({ tenantId: uuidSchema, versaoId: uuidSchema }));
      await parseJsonBody(c, restaurarVersaoSchema);

      const resultado = await restaurarVersao({
        db: ctx.db,
        tenantId: tenant.tenantId,
        siteId: tenant.siteId,
        versaoId,
        ator: { userId: sessao.user.id, email: sessao.user.email },
      });

      await auditFromContext(c, {
        action: AUDIT_ACTIONS.contentUpdated,
        entityType: resultado.entityType,
        entityId: resultado.entityId,
        metadata: {
          restauradoDaVersao: versaoId,
          campos: resultado.camposRestaurados,
          camposIgnorados: resultado.camposIgnorados,
        },
      });

      /*
        O site precisa saber. Restaurar muda o que ele serve tanto quanto uma
        edicao: sem este aviso, o cache do cliente continuaria entregando o
        texto novo depois de o cliente ter voltado ao antigo.

        `.catch()` porque o aviso nao pode derrubar a restauracao -- ela ja
        aconteceu, e falhar a resposta faria o cliente tentar de novo e
        empilhar versoes.
      */
      if (resultado.moduleKey !== '') {
        await queueContentPublished(ctx, {
          tenantId: tenant.tenantId,
          siteId: tenant.siteId,
          moduleKey: resultado.moduleKey,
          action: 'updated',
          entityId: resultado.entityId,
        }).catch(() => undefined);
      }

      return ok(c, resultado);
    },
  );


  /**
   * O historico de um registro, do mais novo para o mais velho.
   *
   * `entityId` e texto, e nao uuid: a maioria das entidades usa uuid, mas o
   * contrato permite identidade propria, e validar como uuid recusaria o que
   * o historico aceita gravar.
   */
  app.get(
    '/:tenantId/historico/:entityType/:entityId',
    requireCapability('content:read'),
    async (c) => {
      const ctx = c.get('ctx');
      const tenant = c.get('tenant');
      const { entityType, entityId } = parseParams(
        c,
        z.object({
          tenantId: uuidSchema,
          entityType: z.enum(ENTIDADES_VERSIONADAS),
          entityId: z.string().trim().min(1).max(120),
        }),
      );
      const consulta = parseQuery(c, versaoQuerySchema);

      const { items, total } = await listarVersoes({
        db: ctx.db,
        tenantId: tenant.tenantId,
        siteId: tenant.siteId,
        entityType,
        entityId,
        page: consulta.page,
        pageSize: consulta.pageSize,
      });

      return ok(c, {
        ...paginate(items, total, { page: consulta.page, pageSize: consulta.pageSize }),
        /**
         * Quantas versoes a plataforma guarda por registro.
         *
         * A tela diz ao cliente, em vez de deixa-lo descobrir que a versao de
         * tres semanas atras sumiu. Historico com teto e honesto; historico
         * que finge ser infinito, nao.
         */
        maxVersoes: VERSOES_POR_REGISTRO,
      });
    },
  );

  return app;
}
