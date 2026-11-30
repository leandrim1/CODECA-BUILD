import { type TrechoEncontrado } from './tipos.js';

/** Teto de trechos do MESMO artigo numa resposta de busca. */
export const TRECHOS_POR_ARTIGO = 2;

/**
 * Limita quantos trechos do mesmo artigo entram no resultado.
 *
 * Nao e cosmetico. Medido com os doze artigos iniciais: a pergunta "quantos
 * produtos eu posso cadastrar" devolvia SEIS trechos do artigo de como
 * cadastrar produtos -- titulo, imagens, campos, rascunho, ordem -- e o
 * artigo de limites do plano, que e quem responde "quantos", nao aparecia em
 * lugar nenhum. O artigo mais comprido sobre o assunto ocupava a resposta
 * inteira.
 *
 * O assistente nao ganha nada com cinco pedacos do mesmo texto: o que falta
 * a ele e o OUTRO artigo. Entao o teto por artigo vale mais que a ordem pura
 * de pontuacao, e e por isso que esta regra fica aqui, no registro, e nao
 * dentro de um adaptador: vale para qualquer forma de buscar, textual ou
 * vetorial.
 *
 * A ordem relativa nao muda -- os trechos saem na mesma sequencia em que
 * entraram, apenas sem os excedentes de cada artigo.
 */
export function diversificarPorArtigo(
  trechos: readonly TrechoEncontrado[],
  limite: number,
  porArtigo = TRECHOS_POR_ARTIGO,
): TrechoEncontrado[] {
  const quantos = new Map<string, number>();
  const escolhidos: TrechoEncontrado[] = [];

  for (const trecho of trechos) {
    if (escolhidos.length >= limite) break;
    const usados = quantos.get(trecho.artigoId) ?? 0;
    if (usados >= porArtigo) continue;
    quantos.set(trecho.artigoId, usados + 1);
    escolhidos.push(trecho);
  }

  /*
    Se o teto por artigo deixou vagas sobrando -- poucos artigos casaram a
    pergunta --, as vagas sao preenchidas com o que sobrou, na ordem de
    pontuacao. Devolver tres trechos quando havia cinco bons seria perder
    contexto so para cumprir uma regra de distribuicao.
  */
  if (escolhidos.length < limite) {
    const dentro = new Set(escolhidos);
    for (const trecho of trechos) {
      if (escolhidos.length >= limite) break;
      if (!dentro.has(trecho)) escolhidos.push(trecho);
    }
  }

  return escolhidos;
}
