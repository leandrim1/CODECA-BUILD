import { eq, schema, type Database } from '@codeca/database';
import { LIMITE_PADRAO } from './base/tipos.js';
import type { Env } from '../../env.js';

/**
 * As configuracoes do assistente, combinando banco e variaveis de ambiente.
 *
 * ## A regra, em uma frase
 *
 * O ambiente pode DESLIGAR sozinho; o banco nao pode LIGAR sozinho.
 *
 * `SUPORTE_IA_ATIVO=false` corta o assistente mesmo com a tela dizendo que
 * ele esta ligado, e isso e deliberado: quem opera o servidor precisa
 * conseguir desligar sem depender de uma tela e de um banco que podem estar
 * justamente no meio do problema. No outro sentido, ligar pela tela so tem
 * efeito se o ambiente permitir -- e se houver chave.
 *
 * Para os demais campos, o banco manda quando preenchido, e o ambiente e o
 * padrao. Zero e vazio significam "nao decidi aqui", e nao "zero".
 *
 * ## Sem linha nenhuma
 *
 * A tabela nasce vazia: uma instalacao que nunca abriu a tela de
 * configuracao se comporta exatamente como antes dela existir.
 */

export interface ConfiguracaoEfetiva {
  /**
   * A configuracao PERMITE o assistente responder.
   *
   * Nao diz que ha assistente: isso quem sabe e a fabrica do contexto, que
   * devolve `null` sem chave. A separacao e deliberada -- uma primeira
   * versao conferia a chave aqui tambem, e o resultado foi duplicar um
   * conhecimento que ja era de outra peca: o duplo de teste, que E um
   * provedor, passava por inexistente porque nao havia chave nenhuma no
   * cenario.
   */
  permitido: boolean;
  modelo: string;
  timeoutMs: number;
  trechosPorResposta: number;
}

export async function configuracaoEfetiva(db: Database, env: Env): Promise<ConfiguracaoEfetiva> {
  const [linha] = await db.select().from(schema.supportSettings).where(eq(schema.supportSettings.id, 1)).limit(1);

  return {
    permitido: env.SUPORTE_IA_ATIVO && (linha?.iaAtiva ?? true),
    modelo: linha?.modelo || env.GEMINI_MODEL,
    timeoutMs: linha?.timeoutMs || env.SUPORTE_IA_TIMEOUT_MS,
    trechosPorResposta: linha?.trechosPorResposta || LIMITE_PADRAO,
  };
}

/** O que a tela de configuracao mostra: o guardado, nao o efetivo. */
export async function configuracaoGuardada(db: Database) {
  const [linha] = await db.select().from(schema.supportSettings).where(eq(schema.supportSettings.id, 1)).limit(1);
  return {
    iaAtiva: linha?.iaAtiva ?? true,
    modelo: linha?.modelo ?? '',
    timeoutMs: linha?.timeoutMs ?? 0,
    trechosPorResposta: linha?.trechosPorResposta ?? 0,
  };
}
