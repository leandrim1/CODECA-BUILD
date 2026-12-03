import { GoogleGenAI } from '@google/genai';
import {
  ErroDoAssistente,
  TIMEOUT_PADRAO_MS,
  type PedidoDeResposta,
  type ProvedorDeIA,
  type RespostaDoAssistente,
} from './tipos.js';

/**
 * Adaptador do Google Gemini, pela Interactions API.
 *
 * ## Decisoes que nao sao obvias
 *
 * **`store: false`.** A conversa do cliente NAO fica guardada no provedor. O
 * historico de verdade esta em `support_messages`, nesta base, e e de la que
 * ele volta a cada pergunta. O preco dessa escolha e abrir mao de
 * `previous_interaction_id`, que exige interacao armazenada: em troca, nenhum
 * texto de cliente fica retido fora daqui. `interacaoId` continua gravado,
 * para rastrear uma resposta especifica junto ao provedor.
 *
 * **Sem `tools`.** O campo existe na API e nao e preenchido, em lugar nenhum.
 * E assim que a regra "o assistente so orienta" vira codigo: sem ferramenta
 * declarada, nao ha o que executar. Ha teste que reprova a presenca do campo.
 *
 * **Sem `temperature`.** Os modelos Gemini 3.6 e seguintes ignoram
 * `temperature`, `top_p` e `top_k` e devolvem cabecalho de descontinuacao.
 * Mandar assim mesmo seria ruido que sugere um controle que nao existe.
 *
 * **O teto de saida existe.** Uma resposta de suporte boa e curta; sem teto,
 * uma pergunta mal formulada pode render paginas, que ninguem le e que custam.
 */

/** Teto de saida. Resposta de suporte boa e curta. */
const MAX_TOKENS_DE_SAIDA = 1200;

export interface OpcoesDoGemini {
  apiKey: string;
  modelo: string;
  /** Substituivel nos testes. Nenhum teste chama a API de verdade. */
  cliente?: ClienteDeInteracoes;
}

/**
 * O pedaco do SDK que este adaptador usa.
 *
 * Declarado aqui para o teste poder passar um duplo sem subir o SDK inteiro
 * -- e, de quebra, para deixar a vista exatamente o que e enviado.
 */
export interface ClienteDeInteracoes {
  interactions: {
    create(
      params: {
        model: string;
        input: string;
        system_instruction?: string;
        store?: boolean;
        generation_config?: { max_output_tokens?: number };
      },
      options?: { timeout_ms?: number },
    ): Promise<{ id?: string; output_text?: string }>;
  };
}

export function provedorGemini(opcoes: OpcoesDoGemini): ProvedorDeIA {
  /*
    O cliente de verdade e criado com o tipo do SDK, SEM conversao.

    Um `as unknown as ClienteDeInteracoes` faria o arquivo compilar sempre --
    inclusive com nome de parametro errado, que e o erro mais provavel aqui,
    porque esta API usa `snake_case` e o resto do SDK nao. Chamando o cliente
    real pelo tipo dele, o compilador confere `system_instruction`, `store`,
    `generation_config` e `timeout_ms` a cada build.
  */
  const real = opcoes.cliente ? null : new GoogleGenAI({ apiKey: opcoes.apiKey });

  return {
    nome: `gemini:${opcoes.modelo}`,
    async responder(pedido: PedidoDeResposta): Promise<RespostaDoAssistente> {
      if (opcoes.apiKey === '') throw new ErroDoAssistente('nao_configurado');

      const timeout = { timeout_ms: pedido.timeoutMs || TIMEOUT_PADRAO_MS };

      /*
        O literal fica NO PONTO DA CHAMADA, e nao numa variavel.

        O TypeScript so reclama de propriedade desconhecida em literal passado
        direto: extraido para uma variavel, `systemInstruction` em vez de
        `system_instruction` passaria batido -- todos os campos desta API sao
        opcionais menos `model`. Testei os dois jeitos; o primeiro compilava
        com o nome errado. Como esta, errar o nome quebra o build.
      */
      let interacao: { id?: string; output_text?: string };
      try {
        interacao = real
          ? await real.interactions.create(
              {
                model: opcoes.modelo,
                input: pedido.entrada,
                system_instruction: pedido.instrucao,
                store: false,
                generation_config: { max_output_tokens: MAX_TOKENS_DE_SAIDA },
              },
              timeout,
            )
          : await opcoes.cliente!.interactions.create(
              {
                model: opcoes.modelo,
                input: pedido.entrada,
                system_instruction: pedido.instrucao,
                store: false,
                generation_config: { max_output_tokens: MAX_TOKENS_DE_SAIDA },
              },
              timeout,
            );
      } catch (causa) {
        throw traduzirFalha(causa);
      }

      const texto = (interacao.output_text ?? '').trim();
      // Resposta vazia nao e resposta. Deixar passar mostraria um balao em
      // branco ao cliente, que entenderia como "o suporte nao sabe".
      if (texto === '') throw new ErroDoAssistente('resposta_invalida', 'output_text vazio');

      return { texto, interacaoId: interacao.id ?? '', provedor: `gemini:${opcoes.modelo}` };
    },
  };
}

/**
 * A falha do provedor virada em motivo.
 *
 * Pela forma, nao pela mensagem: a mensagem muda de versao para versao, e
 * depender dela e combinar com o texto de outra pessoa. O que se olha e o
 * codigo HTTP, que e contrato.
 */
/**
 * Os nomes que o SDK usa quando o prazo estoura ou a chamada e abortada.
 *
 * ## Por que uma lista de nomes, e nao `instanceof`
 *
 * O `@google/genai` NAO exporta as classes de erro da Interactions API --
 * conferido em 3.6.1: o pacote exporta `ApiError`, `APIWebSocketError`,
 * `APIWebRTCError` e `ContinuationInterruptedError`, e mais nenhuma. Sem a
 * classe, sobra o nome.
 *
 * ## De onde vem cada nome
 *
 * MEDIDOS, chamando o SDK de verdade contra um servidor local:
 *
 * | O que acontece | nome | `.status` |
 * | --- | --- | --- |
 * | prazo estourado | `APIConnectionTimeoutError` | ausente |
 * | conexao recusada | `APIConnectionError` | ausente |
 * | HTTP 400 / 404 | `BadRequestError` / `NotFoundError` | 400 / 404 |
 * | HTTP 401 / 403 | `AuthenticationError` / `PermissionDeniedError` | 401 / 403 |
 * | HTTP 429 | `RateLimitError` | 429 |
 * | HTTP 503 | `InternalServerError` | 503 |
 *
 * Os outros tres saem do codigo do SDK (`ContinuationTimeoutError`,
 * `RequestTimeoutError`, `RequestAbortedError`, `APIUserAbortError`) e cobrem
 * caminhos que nao consegui provocar localmente. `TimeoutError` e
 * `AbortError` ficam porque sao o que o `fetch` do Node lanca sozinho.
 *
 * ## O defeito que isto corrige
 *
 * A primeira versao procurava so `TimeoutError` e `AbortError`. Nenhum dos
 * dois e usado por esta API: TODO estouro de prazo caia no caso padrao e
 * virava "o atendimento automatico esta fora do ar". O cliente recebia
 * "esperar resolve" para um problema que esperar nao resolve -- e ainda por
 * cima contra um prazo de 15 s que e a METADE do padrao do proprio SDK
 * (30 s), num modelo que pensa e com cinco trechos no prompt.
 */
const NOMES_DE_PRAZO = new Set([
  'APIConnectionTimeoutError',
  'ContinuationTimeoutError',
  'RequestTimeoutError',
  'APIUserAbortError',
  'RequestAbortedError',
  'TimeoutError',
  'AbortError',
]);

export function traduzirFalha(causa: unknown): ErroDoAssistente {
  const erro = causa as { status?: number; code?: string; name?: string; message?: string };

  /*
    O DETALHE LEVA O CODIGO.

    Sem ele, o registro dizia so o nome e a mensagem do erro -- e a primeira
    falha real em producao virou uma linha que nao permitia distinguir modelo
    inexistente de rede caida. O codigo e a primeira coisa que se olha, e
    quando nao ha codigo o NOME e o que resta.
  */
  const codigo = erro?.status ?? erro?.code ?? 'sem codigo';
  const detalhe = `[${codigo}] ${erro?.name ?? 'erro'}: ${String(erro?.message ?? '').slice(0, 300)}`;

  if (erro?.name && NOMES_DE_PRAZO.has(erro.name)) {
    return new ErroDoAssistente('tempo', detalhe);
  }
  if (erro?.status === 429) return new ErroDoAssistente('limite', detalhe);
  if (erro?.status === 401 || erro?.status === 403) {
    // Chave invalida ou sem permissao: do ponto de vista de quem opera, e
    // instalacao incompleta, e nao instabilidade do provedor.
    return new ErroDoAssistente('nao_configurado', detalhe);
  }
  if (typeof erro?.status === 'number' && erro.status >= 500) {
    return new ErroDoAssistente('indisponivel', detalhe);
  }
  /*
    Qualquer outro 4xx e RECUSA, nao queda: modelo que nao existe para esta
    chave, parametro que a API nao aceita, recurso nao habilitado. Esperar
    nao resolve nenhum deles.
  */
  if (typeof erro?.status === 'number' && erro.status >= 400) {
    return new ErroDoAssistente('recusado', detalhe);
  }
  // Sem codigo: rede, DNS, conexao recusada. Ai e indisponibilidade mesmo.
  return new ErroDoAssistente('indisponivel', detalhe);
}
