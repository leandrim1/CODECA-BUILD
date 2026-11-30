import type { KbCategoria } from '@codeca/shared';

/**
 * Recuperacao de trechos, atras de uma interface.
 *
 * Mesma escolha do modulo de geolocalizacao, pelo mesmo motivo: o metodo de
 * busca e uma decisao que muda, e quem chama nao deve saber qual e. Hoje ha
 * um adaptador textual, que usa o que o Postgres ja faz em portugues; um
 * adaptador vetorial entra como implementacao nova, sem tocar em quem
 * consulta.
 *
 * O que a interface NAO promete e pontuacao comparavel entre adaptadores:
 * `pontuacao` serve para ordenar dentro de uma mesma busca, nao para medir
 * confianca absoluta nem para comparar duas implementacoes.
 */

export interface TrechoEncontrado {
  artigoId: string;
  artigoTitulo: string;
  artigoSlug: string;
  categoria: KbCategoria;
  tituloSecao: string;
  texto: string;
  /** Relativa a esta consulta. Nao comparavel entre buscas nem entre provedores. */
  pontuacao: number;
}

export interface ConsultaDeBusca {
  texto: string;
  /** Teto de trechos devolvidos. O prompt tem orcamento; a busca respeita. */
  limite?: number;
}

export interface ProvedorDeBusca {
  /** Identifica a implementacao nos registros e na tela de configuracao. */
  readonly nome: string;
  buscar(consulta: ConsultaDeBusca): Promise<TrechoEncontrado[]>;
}

/** Teto padrao: cinco trechos cabem no prompt e ja cobrem uma duvida. */
export const LIMITE_PADRAO = 5;
