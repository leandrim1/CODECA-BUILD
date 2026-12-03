import { and, asc, eq, schema, type Database } from '@codeca/database';
import { HISTORICO_NO_PROMPT, type SuporteAutor, type TrechoCitado } from '@codeca/shared';
import { provedorDeBusca } from './base/index.js';
import {
  ErroDoAssistente,
  INSTRUCAO,
  SEM_RESPOSTA_NA_BASE,
  montarEntrada,
  type MotivoDaFalha,
  type ProvedorDeIA,
} from './ia/index.js';

/**
 * O caminho de uma pergunta ate a resposta.
 *
 * ## A ordem importa
 *
 * A mensagem do cliente e gravada pela ROTA antes de chamar esta funcao. Se a
 * IA cair, estourar o prazo ou o processo morrer no meio, a pergunta nao se
 * perde: ela esta na conversa, e a pessoa pode escalar para chamado sem
 * reescrever nada. A ordem inversa -- perguntar primeiro, gravar depois --
 * seria mais simples e perderia justamente o caso em que o cliente mais
 * precisa de ajuda.
 *
 * ## Quando a base nao tem nada, o provedor NAO e chamado
 *
 * E a unica garantia dura contra invencao. A instrucao manda responder so a
 * partir da base, mas instrucao e pedido: um modelo sem material pode
 * responder pelo que "sabe" e descrever uma tela que nao existe. Sem trecho
 * nenhum, a resposta e escrita aqui, e ela oferece o chamado.
 *
 * O preco e conhecido: "bom dia" tambem recebe essa resposta, porque nao ha
 * artigo sobre cumprimentos. Preferivel a um assistente que inventa.
 */

export interface ResultadoDaResposta {
  autor: SuporteAutor;
  corpo: string;
  trechos: TrechoCitado[];
  /** Preenchido quando a resposta veio do provedor. */
  interacaoId: string;
  provedor: string;
  /** Preenchido quando NAO houve resposta do assistente. */
  falha: MotivoDaFalha | 'sem_assistente' | 'sem_base' | null;
}

/** O recado de cada falha. Escrito aqui, nunca vindo do provedor. */
const RECADO: Record<MotivoDaFalha | 'sem_assistente', string> = {
  sem_assistente:
    'O atendimento automático está desligado no momento. Posso abrir um chamado para uma pessoa do suporte responder você.',
  nao_configurado:
    'O atendimento automático ainda não está disponível. Posso abrir um chamado para uma pessoa do suporte responder você.',
  limite:
    'O atendimento automático atingiu o limite de uso por agora. Tente de novo em alguns minutos, ou abra um chamado para falar com uma pessoa.',
  indisponivel:
    'O atendimento automático está fora do ar neste momento. Posso abrir um chamado para uma pessoa do suporte responder você.',
  /*
    O cliente le a mesma coisa que leria em "fora do ar" -- para ele a acao e
    a mesma. A diferenca existe para quem OPERA: o registro distingue, e a
    tela de configuracao e que precisa de ajuste.
  */
  recusado:
    'O atendimento automático não conseguiu responder agora. Posso abrir um chamado para uma pessoa do suporte responder você.',
  tempo:
    'A resposta automática demorou mais do que o esperado. Tente de novo, ou abra um chamado para falar com uma pessoa.',
  resposta_invalida:
    'Não consegui montar uma resposta para isso. Posso abrir um chamado para uma pessoa do suporte olhar o seu caso.',
};

export interface PedidoNaConversa {
  db: Database;
  conversaId: string;
  tenantId: string;
  pergunta: string;
  /** `null` quando nao ha chave, ou quando o assistente esta desligado. */
  assistente: ProvedorDeIA | null;
  timeoutMs: number;
  /** Quantos trechos da base entram na resposta. Zero usa o padrao da busca. */
  limiteDeTrechos?: number;
}

export async function responder(pedido: PedidoNaConversa): Promise<ResultadoDaResposta> {
  const vazio = { trechos: [] as TrechoCitado[], interacaoId: '', provedor: '' };

  if (!pedido.assistente) {
    return { autor: 'sistema', corpo: RECADO.sem_assistente, falha: 'sem_assistente', ...vazio };
  }

  const trechos = await provedorDeBusca(pedido.db).buscar({
    texto: pedido.pergunta,
    ...(pedido.limiteDeTrechos ? { limite: pedido.limiteDeTrechos } : {}),
  });
  if (trechos.length === 0) {
    // Sem material, a resposta e escrita aqui. Ver o comentario do topo.
    return { autor: 'assistente', corpo: SEM_RESPOSTA_NA_BASE, falha: 'sem_base', ...vazio };
  }

  const historico = await ultimasMensagens(pedido.db, pedido.conversaId, pedido.tenantId);
  const entrada = montarEntrada({ pergunta: pedido.pergunta, trechos, historico });

  try {
    const resposta = await pedido.assistente.responder({
      instrucao: INSTRUCAO,
      entrada,
      timeoutMs: pedido.timeoutMs,
    });
    return {
      autor: 'assistente',
      corpo: resposta.texto,
      trechos: trechos.map(citar),
      interacaoId: resposta.interacaoId,
      provedor: resposta.provedor,
      falha: null,
    };
  } catch (causa) {
    const motivo = causa instanceof ErroDoAssistente ? causa.motivo : 'indisponivel';
    /*
      O detalhe vai para o registro do servidor, e nunca para a conversa: ele
      pode conter identificador de projeto ou parte de uma credencial. O que o
      cliente le e a frase do RECADO, escrita aqui.
    */
    console.error(
      '[suporte] assistente falhou:',
      motivo,
      causa instanceof ErroDoAssistente ? causa.detalhe : String(causa).slice(0, 200),
    );
    return { autor: 'sistema', corpo: RECADO[motivo], falha: motivo, ...vazio };
  }
}

/**
 * O historico que o assistente recebe.
 *
 * Filtra por conversa E por empresa. O segundo filtro parece redundante,
 * porque a conversa ja pertence a uma empresa so -- e e proposital: um
 * identificador de conversa trocado na requisicao nao traz mensagem de outra
 * empresa nem por acidente de programacao. Ha um teste que reprova consulta
 * de inquilino sem esse filtro.
 */
async function ultimasMensagens(db: Database, conversaId: string, tenantId: string) {
  const linhas = await db
    .select({ autor: schema.supportMessages.autor, corpo: schema.supportMessages.corpo })
    .from(schema.supportMessages)
    .where(
      and(
        eq(schema.supportMessages.conversaId, conversaId),
        eq(schema.supportMessages.tenantId, tenantId),
      ),
    )
    .orderBy(asc(schema.supportMessages.createdAt));
  return linhas.slice(-(HISTORICO_NO_PROMPT + 2));
}

function citar(trecho: {
  artigoSlug: string;
  artigoTitulo: string;
  tituloSecao: string;
  categoria: string;
}): TrechoCitado {
  return {
    artigoSlug: trecho.artigoSlug,
    artigoTitulo: trecho.artigoTitulo,
    tituloSecao: trecho.tituloSecao,
    categoria: trecho.categoria as TrechoCitado['categoria'],
  };
}
