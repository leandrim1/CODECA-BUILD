/**
 * O assistente de suporte, atras de uma interface.
 *
 * Mesma escolha da busca e da geolocalizacao: quem chama nao sabe qual
 * provedor respondeu. Aqui ela vale dobrado, porque o provedor de IA e a peca
 * com maior chance de trocar -- por preco, por disponibilidade ou por
 * qualidade -- e a troca nao pode mexer em rota nem em tela.
 *
 * ## A regra de seguranca que esta interface IMPOE
 *
 * O provedor recebe texto e devolve texto. Nao ha, nesta interface, lugar
 * para ferramenta, chamada de funcao, execucao de comando ou acesso a banco.
 * Isso nao e esquecimento: e a garantia de que o assistente so pode
 * ORIENTAR. Um provedor que quisesse executar algo precisaria mudar esta
 * interface, e a mudanca apareceria na revisao.
 */

/**
 * O pedido: dois textos e um teto de espera.
 *
 * A montagem -- quais trechos da base entram, quanto historico cabe, como a
 * pergunta do cliente e delimitada -- NAO e responsabilidade do provedor.
 * Fica em `prompt.ts`, uma funcao pura, e chega aqui pronta. Dois motivos:
 * um provedor novo nao reimplementa a regra de produto, e a montagem pode ser
 * testada sem provedor nenhum.
 */
export interface PedidoDeResposta {
  /** As regras do assistente. Montadas no servidor, nunca pelo cliente. */
  instrucao: string;
  /** A pergunta com os trechos da base e o historico, ja delimitados. */
  entrada: string;
  /** Quanto esperar antes de desistir. */
  timeoutMs: number;
}

export interface RespostaDoAssistente {
  texto: string;
  /** Identificador da interacao no provedor. Guardado para auditoria. */
  interacaoId: string;
  provedor: string;
}

export type MotivoDaFalha =
  /** Sem chave configurada: nao e erro de execucao, e instalacao incompleta. */
  | 'nao_configurado'
  /** O provedor recusou por cota ou limite de uso. */
  | 'limite'
  /**
   * O provedor RECUSOU o pedido: modelo inexistente, parametro invalido,
   * recurso nao habilitado para a chave.
   *
   * Separado de `indisponivel` porque a acao e outra. "Fora do ar" se
   * resolve esperando; recusa nao -- alguem precisa trocar o modelo ou a
   * configuracao. Na primeira versao os dois caiam no mesmo motivo, e a
   * primeira falha real em producao apareceu como "fora do ar" sem que
   * ninguem pudesse saber que era outra coisa.
   */
  | 'recusado'
  /** O provedor esta fora, instavel ou recusou a conexao. */
  | 'indisponivel'
  /** Demorou mais que o teto. */
  | 'tempo'
  /** Respondeu, mas nao veio texto utilizavel. */
  | 'resposta_invalida';

/**
 * A falha do assistente, com um motivo que a rota sabe traduzir.
 *
 * Nunca carrega a mensagem crua do provedor para o cliente: ela pode conter
 * identificador de projeto, trecho de chave ou nome de endpoint. O detalhe
 * fica em `detalhe`, que so vai para o registro operacional.
 */
export class ErroDoAssistente extends Error {
  constructor(
    readonly motivo: MotivoDaFalha,
    readonly detalhe = '',
  ) {
    super(`assistente: ${motivo}`);
    this.name = 'ErroDoAssistente';
  }
}

export interface ProvedorDeIA {
  /** Identifica a implementacao nos registros e na conversa. */
  readonly nome: string;
  responder(pedido: PedidoDeResposta): Promise<RespostaDoAssistente>;
}

/**
 * Teto padrao de espera, usado quando o pedido nao traz um.
 *
 * O mesmo valor de `SUPORTE_IA_TIMEOUT_MS`: dois padroes diferentes para a
 * mesma coisa dariam comportamentos distintos conforme o caminho da chamada.
 *
 * E tambem o padrao do SDK do provedor. Ficar abaixo dele foi o que produziu
 * a primeira falha real em producao -- ver o comentario em `env.ts`.
 */
export const TIMEOUT_PADRAO_MS = 30_000;
