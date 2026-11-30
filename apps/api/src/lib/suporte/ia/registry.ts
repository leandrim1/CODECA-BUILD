import type { Env } from '../../../env.js';
import { provedorGemini } from './gemini.js';
import type { ProvedorDeIA } from './tipos.js';

/**
 * Qual assistente atende -- ou nenhum.
 *
 * Devolver `null` quando nao ha chave e deliberado: a alternativa seria um
 * provedor que falha a cada pergunta, e a conversa precisa SABER que nao ha
 * assistente para ja oferecer o chamado, em vez de fazer o cliente esperar
 * por um erro.
 */
export function provedorDeIA(env: Env, modelo = env.GEMINI_MODEL): ProvedorDeIA | null {
  if (!env.GEMINI_API_KEY) return null;
  return provedorGemini({ apiKey: env.GEMINI_API_KEY, modelo: modelo || env.GEMINI_MODEL });
}
