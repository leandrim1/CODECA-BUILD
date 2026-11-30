import { z } from 'zod';
import { KB_CATEGORIAS } from './base.js';

/**
 * A conversa com o assistente: o contrato.
 *
 * Duas regras de produto moram aqui, e nao no servidor, porque a tela precisa
 * das mesmas:
 *
 * 1. **O assistente so orienta.** Ele nao executa nada, nao altera plano,
 *    conteudo, usuario nem cobranca, e nao tem ferramenta nenhuma a disposicao.
 *    O que ele produz e texto.
 * 2. **A conversa nunca e o unico caminho.** Escalar para chamado funciona com
 *    o assistente fora do ar, porque abrir chamado nao depende dele.
 */

export const SUPORTE_AUTORES = ['cliente', 'assistente', 'sistema'] as const;
export type SuporteAutor = (typeof SUPORTE_AUTORES)[number];

export const CONVERSA_STATUSES = ['aberta', 'encerrada', 'escalada'] as const;
export type ConversaStatus = (typeof CONVERSA_STATUSES)[number];

export const CONVERSA_STATUS_LABELS: Readonly<Record<ConversaStatus, string>> = {
  aberta: 'Em andamento',
  encerrada: 'Encerrada',
  escalada: 'Virou chamado',
};

/**
 * Teto de uma pergunta, em caracteres.
 *
 * Nao e desconfianca do cliente: uma pergunta de duas mil palavras quase
 * sempre e texto colado por engano, e ela entraria inteira no orcamento do
 * modelo, empurrando para fora os trechos da base -- que sao justamente o que
 * faz a resposta ser verdadeira.
 */
export const PERGUNTA_MAX = 2000;
export const PERGUNTA_MIN = 2;

/** Quantas mensagens anteriores vao junto da pergunta. */
export const HISTORICO_NO_PROMPT = 6;

export const perguntaSchema = z.object({
  pergunta: z.string().trim().min(PERGUNTA_MIN, 'Escreva sua dúvida.').max(PERGUNTA_MAX),
});

export const abrirConversaSchema = z.object({
  pergunta: z.string().trim().min(PERGUNTA_MIN, 'Escreva sua dúvida.').max(PERGUNTA_MAX),
  /** De qual tela a pessoa chamou o suporte. Vazio quando desconhecida. */
  origemUrl: z.string().trim().max(200).default(''),
});

/** O trecho da base que sustentou uma resposta. Guardado com a mensagem. */
export interface TrechoCitado {
  artigoSlug: string;
  artigoTitulo: string;
  tituloSecao: string;
  categoria: (typeof KB_CATEGORIAS)[number];
}

/**
 * O titulo da conversa, derivado da primeira pergunta.
 *
 * Nao e a pergunta inteira: a lista mostra uma linha, e uma pergunta longa
 * viraria reticencias no meio de uma palavra.
 */
export function tituloDaConversa(pergunta: string): string {
  const limpo = pergunta.replace(/\s+/g, ' ').trim();
  if (limpo.length <= 60) return limpo;
  const corte = limpo.slice(0, 60);
  const espaco = corte.lastIndexOf(' ');
  return `${(espaco > 30 ? corte.slice(0, espaco) : corte).trim()}…`;
}

/**
 * As configuracoes do assistente que a tela edita.
 *
 * A chave da API NAO esta aqui, e nunca estara: ela e variavel de ambiente.
 * Campo nenhum desta tela aceita segredo.
 */
export const configuracaoDoAssistenteSchema = z.object({
  iaAtiva: z.boolean(),
  /** Vazio: usa o modelo da variavel de ambiente. */
  modelo: z.string().trim().max(80).default(''),
  /** Zero: usa o teto da variavel de ambiente. */
  timeoutMs: z.coerce.number().int().min(0).max(60_000).default(0),
  /** Zero: usa o padrao da busca. */
  trechosPorResposta: z.coerce.number().int().min(0).max(20).default(0),
});
export type ConfiguracaoDoAssistente = z.infer<typeof configuracaoDoAssistenteSchema>;
