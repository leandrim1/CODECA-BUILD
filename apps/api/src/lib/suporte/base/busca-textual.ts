import { sql, type Database } from '@codeca/database';
import { LIMITE_PADRAO, type ConsultaDeBusca, type ProvedorDeBusca, type TrechoEncontrado } from './tipos.js';

/**
 * Busca textual em portugues, no proprio Postgres.
 *
 * Nao e uma solucao de segunda classe: para uma base de algumas dezenas de
 * artigos em UMA lingua, o `ts_rank_cd` separa bem o que responde do que nao
 * responde -- medido antes de escolher, o artigo certo pontuou 0,05 e o
 * irrelevante 0,0000 na mesma consulta. E nao custa chamada externa nenhuma.
 *
 * Duas camadas, somadas:
 *
 * 1. Consulta em OU sobre o indice `tsvector` ja gravado, com `ts_rank_cd`
 *    decidindo a ordem. O OU nao e preguica: `websearch_to_tsquery` e
 *    `plainto_tsquery` juntam os termos com E, e numa pergunta de gente
 *    ("como mudo o horario de atendimento") basta UMA palavra que o artigo
 *    nao use -- aqui, "mudo", porque o texto diz "alterar" -- para o
 *    resultado vir vazio. Foi o que aconteceu, medido. Com OU, quem casa
 *    mais termos sobe; quem nao casa nenhum fica de fora pelo `@@`.
 * 2. Semelhanca por trigrama (`pg_trgm`) contra o titulo da secao, com peso
 *    pequeno. Existe para o erro de digitacao: quem escreve "dominio
 *    propio" nao casa radical nenhum, e sem isso receberia lista vazia.
 *
 * Os pesos do indice (`A` titulo do artigo, `B` titulo da secao, `C` corpo)
 * entram pelo `ts_rank_cd` com os pesos PADRAO do Postgres
 * (`{0.1, 0.2, 0.4, 1.0}`). Nao e omissao: medi quatro configuracoes contra
 * as dezesseis perguntas de `tests/integration/artigos-iniciais.test.ts`,
 * somando a posicao do artigo certo em cada uma. O padrao ficou em 3;
 * achatar os pesos para aproximar corpo e titulo piorou de forma monotona
 * (4, 5 e 6). A intuicao de que o titulo pesa demais estava errada, e a
 * medicao e que fica aqui registrada.
 *
 * `f_unaccent` dos dois lados: o indice foi gravado sem acento, e a consulta
 * precisa chegar do mesmo jeito. Sem isso "horário" procura `horári` e o
 * texto gravou `horari` -- zero resultados, como foi medido.
 *
 * SO ARTIGO PUBLICADO entra. Rascunho e material em revisao, e o assistente
 * nao fala por cima de texto que ninguem aprovou.
 */
export function buscaTextual(db: Database): ProvedorDeBusca {
  return {
    nome: 'textual-postgres',
    async buscar(consulta: ConsultaDeBusca): Promise<TrechoEncontrado[]> {
      const termo = consulta.texto.trim();
      if (termo === '') return [];
      const emOu = consultaEmOu(termo);
      if (emOu === '') return [];
      const limite = Math.max(1, Math.min(consulta.limite ?? LIMITE_PADRAO, 20));

      const linhas = await db.execute<{
        artigo_id: string;
        artigo_titulo: string;
        artigo_slug: string;
        categoria: string;
        titulo_secao: string;
        texto: string;
        pontuacao: number;
      }>(sql`
        select
          a.id            as artigo_id,
          a.titulo        as artigo_titulo,
          a.slug          as artigo_slug,
          a.categoria     as categoria,
          t.titulo_secao  as titulo_secao,
          t.texto         as texto,
          (
            ts_rank_cd(t.busca, to_tsquery('portuguese', f_unaccent(${emOu})))
            + 0.15 * similarity(f_unaccent(lower(t.titulo_secao)), f_unaccent(lower(${termo})))
          )               as pontuacao
        from kb_trechos t
        join kb_artigos a on a.id = t.artigo_id
        where a.publicado = true
          and (
            t.busca @@ to_tsquery('portuguese', f_unaccent(${emOu}))
            or similarity(f_unaccent(lower(t.titulo_secao)), f_unaccent(lower(${termo}))) > 0.3
          )
        order by pontuacao desc, t.ordem asc
        limit ${limite}
      `);

      const rows = Array.isArray(linhas) ? linhas : ((linhas as { rows?: unknown[] }).rows ?? []);
      return (rows as Array<Record<string, unknown>>).map((linha) => ({
        artigoId: String(linha.artigo_id),
        artigoTitulo: String(linha.artigo_titulo),
        artigoSlug: String(linha.artigo_slug),
        categoria: String(linha.categoria) as TrechoEncontrado['categoria'],
        tituloSecao: String(linha.titulo_secao ?? ''),
        texto: String(linha.texto),
        pontuacao: Number(linha.pontuacao ?? 0),
      }));
    },
  };
}

/**
 * A pergunta do cliente virada em consulta `tsquery`, em OU.
 *
 * A limpeza e obrigatoria, nao higiene: `to_tsquery` LANCA ERRO com entrada
 * malformada -- um `&` ou um parentese solto na pergunta derrubaria a busca.
 * Aqui sobram apenas palavras, unidas por `|`.
 *
 * Palavras de duas letras saem porque sao as que nao carregam assunto em
 * portugues ("de", "no", "um") e, em OU, puxariam qualquer artigo para
 * dentro do resultado.
 */
export function consultaEmOu(texto: string): string {
  const palavras = texto
    .toLowerCase()
    .replace(/[^\p{L}\p{N}]+/gu, ' ')
    .split(' ')
    .filter((p) => p.length > 2);
  // Sem nenhuma palavra util, tenta com as curtas antes de desistir: uma
  // busca por "ssl" ou "dns" e legitima.
  const uteis = palavras.length > 0
    ? palavras
    : texto.toLowerCase().replace(/[^\p{L}\p{N}]+/gu, ' ').split(' ').filter(Boolean);
  // Teto: uma pergunta longa nao deve virar uma consulta de cinquenta termos.
  return [...new Set(uteis)].slice(0, 12).join(' | ');
}
