import { and, asc, count, eq, ilike, or, schema, type Database } from '@codeca/database';
import {
  ARTIGOS_INICIAIS,
  AppError,
  artigoPatchSchema,
  artigoQuerySchema,
  artigoSchema,
  configuracaoDoAssistenteSchema,
  experimentarSchema,
  recortarEmTrechos,
  slugDoArtigo,
  uuidSchema,
} from '@codeca/shared';
import { Hono } from 'hono';
import { z } from 'zod';
import { created, noContent, ok, parseJsonBody, parseParams, parseQuery } from '../lib/http.js';
import { configuracaoEfetiva, configuracaoGuardada } from '../lib/suporte/configuracao.js';
import { ErroDoAssistente } from '../lib/suporte/ia/index.js';
import { provedorDeBusca } from '../lib/suporte/base/index.js';
import { requirePlatform, sessionOf } from '../middleware/auth.js';
import type { AppBindings } from '../types.js';

/**
 * A base de conhecimento, no painel mestre.
 *
 * Como nos chamados, aqui NAO ha filtro por empresa: a base e da plataforma,
 * nao de um cliente. O que protege e a capacidade `platform:support:base` em
 * toda rota e o papel de administrador da plataforma, que guarda a area.
 *
 * Duas regras atravessam o arquivo:
 *
 * 1. **Artigo e trechos mudam JUNTOS, em transacao.** O conteudo e a fonte; os
 *    trechos sao o indice. Gravar um sem o outro deixaria o assistente
 *    respondendo a partir da versao anterior do texto -- e, pior, sem nada na
 *    tela indicando isso. Por isso toda escrita de conteudo apaga e reescreve
 *    os trechos do artigo na mesma transacao.
 * 2. **Publicar e uma decisao humana.** A importacao entra como rascunho, e
 *    nenhuma rota publica por conta propria.
 */

const artigoParams = z.object({ artigoId: uuidSchema });

export function platformBaseRoutes() {
  const app = new Hono<AppBindings>();

  app.get('/base-de-conhecimento', requirePlatform('platform:support:base'), async (c) => {
    const ctx = c.get('ctx');
    const consulta = parseQuery(c, artigoQuerySchema);

    const condicoes = [
      consulta.categoria === 'todas' ? undefined : eq(schema.kbArtigos.categoria, consulta.categoria),
      consulta.situacao === 'todos' ? undefined : eq(schema.kbArtigos.publicado, consulta.situacao === 'publicados'),
      consulta.busca === ''
        ? undefined
        : or(ilike(schema.kbArtigos.titulo, `%${consulta.busca}%`), ilike(schema.kbArtigos.slug, `%${consulta.busca}%`)),
    ].filter((x) => x !== undefined);
    const filtro = condicoes.length > 0 ? and(...condicoes) : undefined;

    /*
      A contagem de trechos sai de JUNCAO, nao de subconsulta correlacionada.

      A primeira versao era `(select count(*) from kb_trechos where
      kb_trechos.artigo_id = <id do artigo>)`, e devolvia ZERO para todo
      artigo -- sem erro nenhum. O motivo: a coluna do artigo entra sem
      qualificacao, e dentro da subconsulta `"id"` resolve para `kb_trechos.id`,
      porque aquela tabela tambem tem uma coluna `id`. A condicao virava
      `artigo_id = id`, que nunca e verdadeira. A juncao nao tem como errar
      isso, e e tipada.

      Para que serve: um artigo que gerou um trecho so quase nunca responde
      nada, e e esta coluna que mostra isso em quem revisa a base.
    */
    const linhas = await ctx.db
      .select({
        id: schema.kbArtigos.id,
        slug: schema.kbArtigos.slug,
        titulo: schema.kbArtigos.titulo,
        categoria: schema.kbArtigos.categoria,
        publicado: schema.kbArtigos.publicado,
        origem: schema.kbArtigos.origem,
        updatedAt: schema.kbArtigos.updatedAt,
        trechos: count(schema.kbTrechos.id),
      })
      .from(schema.kbArtigos)
      .leftJoin(schema.kbTrechos, eq(schema.kbTrechos.artigoId, schema.kbArtigos.id))
      .where(filtro)
      .groupBy(schema.kbArtigos.id)
      .orderBy(asc(schema.kbArtigos.categoria), asc(schema.kbArtigos.titulo));

    const [publicados] = await ctx.db
      .select({ value: count() })
      .from(schema.kbArtigos)
      .where(eq(schema.kbArtigos.publicado, true));

    /*
      `faltamImportar` compara os artigos iniciais com o que ja existe por
      SLUG, e a consulta ignora o filtro da tela de proposito: um artigo que o
      filtro esconde continua existindo, e contar so o que esta na lista
      ofereceria importar algo que ja esta no banco.
    */
    const existentes = new Set(
      (await ctx.db.select({ slug: schema.kbArtigos.slug }).from(schema.kbArtigos)).map((l) => l.slug),
    );

    return ok(c, {
      artigos: linhas,
      publicados: publicados?.value ?? 0,
      faltamImportar: ARTIGOS_INICIAIS.filter((a) => !existentes.has(a.slug)).length,
    });
  });

  app.get('/base-de-conhecimento/:artigoId', requirePlatform('platform:support:base'), async (c) => {
    const ctx = c.get('ctx');
    const { artigoId } = parseParams(c, artigoParams);

    const [artigo] = await ctx.db
      .select()
      .from(schema.kbArtigos)
      .where(eq(schema.kbArtigos.id, artigoId))
      .limit(1);
    if (!artigo) throw AppError.notFound('Artigo não encontrado.');

    const trechos = await ctx.db
      .select({
        id: schema.kbTrechos.id,
        ordem: schema.kbTrechos.ordem,
        tituloSecao: schema.kbTrechos.tituloSecao,
        texto: schema.kbTrechos.texto,
      })
      .from(schema.kbTrechos)
      .where(eq(schema.kbTrechos.artigoId, artigoId))
      .orderBy(asc(schema.kbTrechos.ordem));

    return ok(c, { ...artigo, trechos });
  });

  app.post('/base-de-conhecimento', requirePlatform('platform:support:base'), async (c) => {
    const ctx = c.get('ctx');
    const sessao = sessionOf(c);
    const entrada = await parseJsonBody(c, artigoSchema);
    const slug = slugDoArtigo(entrada.titulo);
    if (slug === '') throw AppError.validation('O título precisa ter letras ou números.');

    const [existente] = await ctx.db
      .select({ id: schema.kbArtigos.id })
      .from(schema.kbArtigos)
      .where(eq(schema.kbArtigos.slug, slug))
      .limit(1);
    if (existente) throw AppError.conflict('Já existe um artigo com este título.', { slug });

    const id = await gravar(ctx, {
      slug,
      titulo: entrada.titulo,
      conteudo: entrada.conteudo,
      categoria: entrada.categoria,
      publicado: entrada.publicado,
      origem: '',
      atualizadoPor: sessao.user.id,
    });

    return created(c, { id, slug });
  });

  app.patch('/base-de-conhecimento/:artigoId', requirePlatform('platform:support:base'), async (c) => {
    const ctx = c.get('ctx');
    const sessao = sessionOf(c);
    const { artigoId } = parseParams(c, artigoParams);
    const entrada = await parseJsonBody(c, artigoPatchSchema);

    const [artigo] = await ctx.db
      .select({
        id: schema.kbArtigos.id,
        slug: schema.kbArtigos.slug,
        titulo: schema.kbArtigos.titulo,
        conteudo: schema.kbArtigos.conteudo,
      })
      .from(schema.kbArtigos)
      .where(eq(schema.kbArtigos.id, artigoId))
      .limit(1);
    if (!artigo) throw AppError.notFound('Artigo não encontrado.');

    /*
      O SLUG NAO MUDA quando o titulo muda.

      E o endereco do artigo: o assistente o cita, um chamado pode referencia-lo
      e o cliente pode ter o link. Trocar o endereco porque alguem corrigiu uma
      palavra do titulo quebraria essas referencias em silencio. Quem quer outro
      endereco cria outro artigo.
    */
    const titulo = entrada.titulo ?? artigo.titulo;
    const conteudo = entrada.conteudo ?? artigo.conteudo;
    const mudouOTexto = entrada.titulo !== undefined || entrada.conteudo !== undefined;

    await ctx.db.transaction(async (tx) => {
      await tx
        .update(schema.kbArtigos)
        .set({
          ...(entrada.titulo !== undefined ? { titulo } : {}),
          ...(entrada.conteudo !== undefined ? { conteudo } : {}),
          ...(entrada.categoria !== undefined ? { categoria: entrada.categoria } : {}),
          ...(entrada.publicado !== undefined ? { publicado: entrada.publicado } : {}),
          atualizadoPor: sessao.user.id,
          updatedAt: ctx.now(),
        })
        .where(eq(schema.kbArtigos.id, artigoId));

      // So reescreve o indice se o texto mudou: publicar ou trocar a categoria
      // nao muda trecho nenhum, e apagar para reinserir igual seria trabalho
      // inutil num caminho que a tela usa a cada clique no interruptor.
      if (mudouOTexto) await reescreverTrechos(tx, artigoId, titulo, conteudo);
    });

    return noContent(c);
  });

  /**
   * Importa os artigos iniciais, como RASCUNHO.
   *
   * Idempotente por slug: rodar duas vezes nao duplica nada, e um artigo que
   * alguem ja editou a mao nao e sobrescrito. A escolha e deliberada -- uma
   * importacao que sobrescreve apagaria revisao humana, e e justamente a
   * revisao humana que esta base precisa ter.
   */
  app.post('/base-de-conhecimento/importar', requirePlatform('platform:support:base'), async (c) => {
    const ctx = c.get('ctx');
    const sessao = sessionOf(c);

    const existentes = new Set(
      (await ctx.db.select({ slug: schema.kbArtigos.slug }).from(schema.kbArtigos)).map((l) => l.slug),
    );
    const novos = ARTIGOS_INICIAIS.filter((a) => !existentes.has(a.slug));

    for (const artigo of novos) {
      await gravar(ctx, {
        slug: artigo.slug,
        titulo: artigo.titulo,
        conteudo: artigo.conteudo,
        categoria: artigo.categoria,
        publicado: false,
        origem: artigo.origem,
        atualizadoPor: sessao.user.id,
      });
    }

    return ok(c, { importados: novos.length, jaExistiam: ARTIGOS_INICIAIS.length - novos.length });
  });

  /**
   * O que o assistente receberia para uma pergunta.
   *
   * Existe porque "os artigos estao escritos" e "os artigos respondem" sao
   * coisas diferentes, e so a segunda importa. Quem revisa a base escreve a
   * pergunta como um cliente escreveria e ve os trechos que voltam -- incluindo
   * o caso em que nao volta nada, que e o resultado mais util de todos.
   *
   * Consulta o REGISTRO, nao o adaptador: e o mesmo caminho que o assistente
   * vai usar, com o mesmo teto de trechos por artigo. Uma tela de teste que
   * medisse outra coisa nao serviria para nada.
   */
  app.get('/base-de-conhecimento/experimentar/consulta', requirePlatform('platform:support:base'), async (c) => {
    const ctx = c.get('ctx');
    const { pergunta } = parseQuery(c, experimentarSchema);
    const trechos = await provedorDeBusca(ctx.db).buscar({ texto: pergunta });
    return ok(c, { pergunta, trechos });
  });

  /**
   * As configuracoes do assistente.
   *
   * Devolve o que esta GUARDADO e tambem o EFETIVO -- quem configura precisa
   * ver os dois: "modelo em branco" nao diz qual modelo esta respondendo, e
   * "ligado" na tela nao significa ligado se a variavel de ambiente desligou
   * ou se nao ha chave.
   *
   * A chave da API nao aparece aqui, nem parcialmente. O que a tela mostra e
   * se EXISTE uma, nunca o valor.
   */
  app.get('/suporte/configuracoes', requirePlatform('platform:support:base'), async (c) => {
    const ctx = c.get('ctx');
    const [guardado, efetivo] = await Promise.all([
      configuracaoGuardada(ctx.db),
      configuracaoEfetiva(ctx.db, ctx.env),
    ]);
    // "Ativo" e a configuracao permitir E haver um provedor: sem chave, nao
    // ha a quem perguntar, e dizer "ligado" mandaria procurar no lugar errado.
    const assistente = efetivo.permitido ? ctx.assistente(efetivo.modelo) : null;
    return ok(c, {
      guardado,
      efetivo: { ...efetivo, ativo: Boolean(assistente) },
      /** Se ha chave configurada no ambiente. Nunca o valor dela. */
      temChave: Boolean(ctx.env.GEMINI_API_KEY),
      /** Se o ambiente permite. Com `false`, a tela nao consegue ligar. */
      ambientePermite: ctx.env.SUPORTE_IA_ATIVO,
    });
  });

  app.put('/suporte/configuracoes', requirePlatform('platform:support:base'), async (c) => {
    const ctx = c.get('ctx');
    const sessao = sessionOf(c);
    const entrada = await parseJsonBody(c, configuracaoDoAssistenteSchema);

    await ctx.db
      .insert(schema.supportSettings)
      .values({
        id: 1,
        ...entrada,
        atualizadoPor: sessao.user.id,
        createdAt: ctx.now(),
        updatedAt: ctx.now(),
      })
      .onConflictDoUpdate({
        target: schema.supportSettings.id,
        set: { ...entrada, atualizadoPor: sessao.user.id, updatedAt: ctx.now() },
      });

    return noContent(c);
  });

  /**
   * UMA chamada real ao provedor, sob demanda, e o motivo na tela.
   *
   * ## Por que existe
   *
   * A tela dizia "Respondendo com gemini-3.8-flash" porque havia chave e a
   * configuracao permitia -- e a conversa respondia "o atendimento esta fora
   * do ar". As duas afirmacoes eram verdadeiras e nenhuma das duas dizia o
   * que estava errado: a unica forma de descobrir era abrir os registros do
   * servidor, que quem opera a plataforma nao costuma ter a mao. O mesmo
   * problema ja havia aparecido no envio de e-mail, e a solucao ali foi esta:
   * um botao que tenta de verdade e mostra o motivo.
   *
   * ## Por que uma chamada de geracao, e nao uma de leitura
   *
   * Listar modelos responderia "a chave vale", que nao e a pergunta. A
   * pergunta e "esta chave consegue gerar com ESTE modelo" -- e so uma
   * geracao responde isso. Um modelo que nao existe para a chave, um recurso
   * nao habilitado no projeto e uma cota esgotada aparecem aqui, e em nenhum
   * outro lugar. O custo e de uma chamada minuscula por clique humano.
   *
   * A chave nao entra na resposta, nem o detalhe cru: ver `semSegredo`.
   */
  app.post('/suporte/configuracoes/testar', requirePlatform('platform:support:base'), async (c) => {
    const ctx = c.get('ctx');
    const efetivo = await configuracaoEfetiva(ctx.db, ctx.env);
    const assistente = efetivo.permitido ? ctx.assistente(efetivo.modelo) : null;

    if (!assistente) {
      return ok(c, {
        ok: false,
        modelo: efetivo.modelo,
        motivo: ctx.env.GEMINI_API_KEY ? 'desligado' : 'nao_configurado',
        detalhe: ctx.env.GEMINI_API_KEY
          ? 'O assistente esta desligado na configuracao.'
          : 'Nao ha chave GEMINI_API_KEY no ambiente.',
      });
    }

    try {
      const resposta = await assistente.responder({
        instrucao: 'Responda exatamente: ok',
        entrada: 'Teste de conexao.',
        timeoutMs: efetivo.timeoutMs,
      });
      return ok(c, {
        ok: true,
        modelo: efetivo.modelo,
        motivo: null,
        /** A resposta crua, cortada: prova que veio do provedor, e nao daqui. */
        amostra: resposta.texto.slice(0, 120),
      });
    } catch (causa) {
      const erro = causa instanceof ErroDoAssistente ? causa : null;
      return ok(c, {
        ok: false,
        modelo: efetivo.modelo,
        motivo: erro?.motivo ?? 'indisponivel',
        detalhe: semSegredo(erro?.detalhe ?? String(causa)),
      });
    }
  });

  return app;
}

/**
 * Tira da mensagem do provedor o que nao deve aparecer numa tela.
 *
 * A mensagem do Google costuma trazer o identificador do projeto e, em alguns
 * erros, a propria chave no texto da URL. Quem le esta tela e administrador da
 * plataforma e ja configurou a chave -- mas tela se fotografa, e captura de
 * tela se cola em conversa. O motivo e o codigo sobrevivem; o segredo, nao.
 */
export function semSegredo(texto: string): string {
  return texto
    .replace(/AIza[0-9A-Za-z_-]{10,}/g, '[chave omitida]')
    .replace(/key=[^&\s'"]+/gi, 'key=[omitida]')
    .slice(0, 300);
}

type Novo = {
  slug: string;
  titulo: string;
  conteudo: string;
  categoria: string;
  publicado: boolean;
  origem: string;
  atualizadoPor: string;
};

/** Grava artigo e trechos na mesma transacao. Devolve o id do artigo. */
async function gravar(ctx: { db: Database; now: () => Date }, novo: Novo): Promise<string> {
  return ctx.db.transaction(async (tx) => {
    const [linha] = await tx
      .insert(schema.kbArtigos)
      .values({ ...novo, createdAt: ctx.now(), updatedAt: ctx.now() })
      .returning({ id: schema.kbArtigos.id });
    const id = linha!.id;
    await reescreverTrechos(tx, id, novo.titulo, novo.conteudo);
    return id;
  });
}

/**
 * Apaga e reescreve o indice de um artigo.
 *
 * Recebe `Database` e nao `Transaction` porque `Database` e o tipo que serve
 * aos dois -- e a funcao SO deve ser chamada dentro de uma transacao, junto da
 * escrita do artigo, nunca sozinha.
 */
async function reescreverTrechos(
  db: Database,
  artigoId: string,
  titulo: string,
  conteudo: string,
): Promise<void> {
  await db.delete(schema.kbTrechos).where(eq(schema.kbTrechos.artigoId, artigoId));
  const trechos = recortarEmTrechos(conteudo, titulo);
  if (trechos.length === 0) return;
  await db.insert(schema.kbTrechos).values(
    trechos.map((t) => ({
      artigoId,
      ordem: t.ordem,
      artigoTitulo: titulo,
      tituloSecao: t.tituloSecao,
      texto: t.texto,
    })),
  );
}

/** Quantos artigos estao publicados. Usado pelo resumo do painel mestre. */
export async function contarArtigosPublicados(db: Database): Promise<number> {
  const [linha] = await db
    .select({ value: count() })
    .from(schema.kbArtigos)
    .where(eq(schema.kbArtigos.publicado, true));
  return linha?.value ?? 0;
}
