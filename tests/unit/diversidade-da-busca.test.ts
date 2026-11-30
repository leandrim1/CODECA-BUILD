import { describe, expect, it } from 'vitest';
import { diversificarPorArtigo } from '../../apps/api/src/lib/suporte/base/diversificar';
import type { TrechoEncontrado } from '../../apps/api/src/lib/suporte/base/tipos';

/*
  Por que este teste existe

  Com os doze artigos iniciais, a pergunta "quantos produtos eu posso
  cadastrar" devolvia SEIS trechos do mesmo artigo -- o de como cadastrar
  produtos -- e o artigo de limites do plano, que e quem responde "quantos",
  nao entrava na resposta. O assistente receberia cinco pedacos de um texto e
  nenhum do outro.
*/

const trecho = (artigoId: string, pontuacao: number): TrechoEncontrado => ({
  artigoId,
  artigoTitulo: artigoId,
  artigoSlug: artigoId,
  categoria: 'conteudo',
  tituloSecao: `${artigoId} ${pontuacao}`,
  texto: 'texto',
  pontuacao,
});

describe('teto de trechos por artigo', () => {
  it('deixa o segundo artigo entrar no lugar do quinto trecho do primeiro', () => {
    const entrada = [
      trecho('a', 9), trecho('a', 8), trecho('a', 7), trecho('a', 6),
      trecho('b', 5), trecho('b', 4), trecho('c', 3),
    ];
    const saida = diversificarPorArtigo(entrada, 5);
    expect(saida.map((t) => t.artigoId)).toEqual(['a', 'a', 'b', 'b', 'c']);
  });

  it('nao reordena o que sobrou', () => {
    const entrada = [trecho('a', 9), trecho('b', 8), trecho('a', 7), trecho('b', 6)];
    const saida = diversificarPorArtigo(entrada, 4);
    expect(saida.map((t) => t.pontuacao)).toEqual([9, 8, 7, 6]);
  });

  it('preenche as vagas sobrando quando poucos artigos casaram a pergunta', () => {
    // Um unico artigo casou. Devolver dois trechos quando cabiam quatro
    // seria perder contexto so para cumprir a regra de distribuicao.
    const entrada = [trecho('a', 9), trecho('a', 8), trecho('a', 7), trecho('a', 6)];
    const saida = diversificarPorArtigo(entrada, 4);
    expect(saida).toHaveLength(4);
    expect(saida.map((t) => t.pontuacao)).toEqual([9, 8, 7, 6]);
  });

  it('respeita o limite pedido', () => {
    const entrada = [trecho('a', 9), trecho('b', 8), trecho('c', 7), trecho('d', 6)];
    expect(diversificarPorArtigo(entrada, 2)).toHaveLength(2);
  });
});
