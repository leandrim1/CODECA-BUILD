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

/**
 * Quem escreveu cada mensagem.
 *
 * `suporte` e uma PESSOA desta plataforma, e nao o assistente. A distincao
 * nao e cosmetica: a tela identifica as duas de formas diferentes, e o
 * assistente nunca pode parecer gente. Ha teste reprovando o contrario.
 */
export const SUPORTE_AUTORES = ['cliente', 'assistente', 'suporte', 'sistema'] as const;
export type SuporteAutor = (typeof SUPORTE_AUTORES)[number];

export const SUPORTE_AUTOR_LABELS: Readonly<Record<SuporteAutor, string>> = {
  cliente: 'Você',
  assistente: 'Assistente',
  suporte: 'Suporte CODECA',
  sistema: 'Suporte',
};

/**
 * Em que pe esta a conversa.
 *
 * `aberta` era o unico estado ativo, e `escalada` significava "acabou aqui,
 * continue no chamado". Agora a conversa nao termina quando uma pessoa
 * entra: ela MUDA DE MODO, e os status abaixo sao os dois modos mais os
 * estados de fim.
 *
 * A ordem nao e arbitraria: e a sequencia em que a conversa anda.
 */
export const CONVERSA_STATUSES = [
  /** Conversando com o assistente. */
  'aberta',
  /** O cliente pediu uma pessoa; ninguem respondeu ainda. */
  'aguardando_humano',
  /** Uma pessoa do suporte esta respondendo nesta conversa. */
  'em_humano',
  /** A pessoa respondeu e espera o cliente. */
  'respondida',
  /** Fim. Nao aceita mais mensagem. */
  'encerrada',
] as const;
export type ConversaStatus = (typeof CONVERSA_STATUSES)[number];

export const CONVERSA_STATUS_LABELS: Readonly<Record<ConversaStatus, string>> = {
  aberta: 'Com o assistente',
  aguardando_humano: 'Aguardando o suporte',
  em_humano: 'Em atendimento',
  respondida: 'Respondida',
  encerrada: 'Encerrada',
};

/** Os status em que o cliente ainda pode escrever. */
export const CONVERSA_STATUSES_ATIVAS = [
  'aberta',
  'aguardando_humano',
  'em_humano',
  'respondida',
] as const;

/**
 * A conversa esta com uma PESSOA, e nao com o assistente.
 *
 * Nesses estados a mensagem do cliente vai para o chamado, e o assistente
 * nao e chamado: responder por cima de um atendimento humano em andamento
 * seria o assistente falando no lugar de quem ja esta no caso.
 */
export function conversaComPessoa(status: ConversaStatus): boolean {
  return status === 'aguardando_humano' || status === 'em_humano' || status === 'respondida';
}

export function conversaAceitaMensagem(status: ConversaStatus): boolean {
  return (CONVERSA_STATUSES_ATIVAS as readonly string[]).includes(status);
}

/** O motivo pelo qual o cliente pediu uma pessoa. Fica no chamado. */
export const MOTIVOS_DE_ESCALADA = [
  'nao_resolveu',
  'quero_pessoa',
  'erro_do_sistema',
  'cobranca',
  'outro',
] as const;
export type MotivoDeEscalada = (typeof MOTIVOS_DE_ESCALADA)[number];

export const MOTIVO_DE_ESCALADA_LABELS: Readonly<Record<MotivoDeEscalada, string>> = {
  nao_resolveu: 'A resposta do assistente não resolveu',
  quero_pessoa: 'Prefiro falar com uma pessoa',
  erro_do_sistema: 'Parece um erro do sistema',
  cobranca: 'É sobre cobrança ou assinatura',
  outro: 'Outro motivo',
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
