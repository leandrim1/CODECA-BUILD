import {
  ARGUMENTOS_DA_OPERACAO,
  NOME_DA_COLECAO,
  RESPOSTA_DO_MODELO,
} from '@codeca/shared';
import type { ArgumentosDaOperacao, OperacaoDaIa } from '@codeca/shared';
import { comoTexto } from './contexto.js';
import type { ContextoDoSite } from './contexto.js';

/**
 * Do texto do modelo para uma proposta que o servidor aceita -- ou para nada.
 *
 * ## A regra da etapa
 *
 * Proposta que nao valida NAO vira previa. Nao ha conserto, nao ha segunda
 * tentativa com o campo corrigido, nao ha "aproveitar o que deu".
 *
 * O motivo e que a previa e o que o cliente le antes de aprovar. Se o
 * servidor remendar a proposta, o cliente aprova uma coisa e o banco recebe
 * outra -- e a assinatura dele estaria numa alteracao que ele nao viu.
 *
 * ## Quatro peneiras, em ordem
 *
 * 1. **Achar o JSON.** A instrucao pede um objeto e nada mais; modelos ainda
 *    devolvem cercas de codigo e uma linha de cortesia antes.
 * 2. **A forma da resposta** (`RESPOSTA_DO_MODELO`): ou proposta, ou conversa.
 * 3. **Os argumentos da operacao** (`ARGUMENTOS_DA_OPERACAO`), que sao os
 *    MESMOS schemas que a rota do painel usa. Nao ha schema frouxo para a IA.
 * 4. **O contexto**: o campo existe neste site? o registro e deste site? o
 *    valor muda algo? Isto o Zod nao sabe, porque depende do site.
 *
 * A quarta peneira e a que impede o erro mais caro: o modelo citar um
 * identificador plausivel que pertence a OUTRA empresa. A escrita em si
 * passaria pela rota do painel, que filtra por site -- entao o registro alheio
 * nao seria alterado --, mas a previa teria sido mostrada, e o cliente teria
 * aprovado uma alteracao que nunca iria acontecer. A IA nao pode dar como
 * feito o que nao foi.
 */

/** O que sobra depois das peneiras. */
export type LeituraDaResposta =
  | { tipo: 'proposta'; operacao: OperacaoDaIa; argumentos: unknown; comentario: string }
  | { tipo: 'conversa'; texto: string }
  | { tipo: 'invalida'; motivo: string; paraOCliente: string };

/**
 * O recado quando o modelo devolve algo que nao da para usar.
 *
 * Vem do servidor, e nao do modelo: justamente nesse caso o que o modelo
 * escreveu e o que nao se pode confiar.
 */
export const NAO_DEU_PARA_PREPARAR =
  'Não consegui preparar essa alteração. Descreva com outras palavras o que você quer mudar '
  + 'e eu preparo uma proposta para você aprovar.';

/**
 * Frases que o modelo nao pode escrever, em qualquer dos dois formatos.
 *
 * A instrucao proibe; isto confere. A especificacao e explicita: a IA nunca
 * deve afirmar que alterou algo que nao foi concluido -- e aqui, no momento em
 * que o texto e lido, NADA foi concluido: a proposta ainda nem foi mostrada.
 *
 * Uma lista de palavras erra para os dois lados, e a escolha de para qual lado
 * errar e deliberada: um falso positivo custa uma frase de cortesia, um falso
 * negativo faz o cliente achar que o site mudou sozinho e sair da tela.
 */
const AFIRMA_CONCLUIDO = new RegExp(
  '\\b('
  + 'alterei|atualizei|mudei|troquei|criei|adicionei|editei|publiquei|salvei|gravei'
  + '|removi|excluí|exclui|apaguei|configurei|ajustei|corrigi|apliquei|inseri'
  + '|alteramos|atualizamos|criamos|adicionamos|mudamos|trocamos|publicamos|salvamos|aplicamos'
  + '|foi alterad|foi atualizad|foi criad|foi adicionad|foi publicad|foi salv|foi aplicad'
  + '|ficou pronto|está pronto|esta pronto|já está|ja esta|já consta|ja consta'
  + '|com sucesso|concluíd|concluid|feito!|pronto!'
  + ')',
  'i',
);

export function afirmaConcluido(texto: string): boolean {
  return AFIRMA_CONCLUIDO.test(texto);
}

export function lerResposta(bruto: string, contexto: ContextoDoSite): LeituraDaResposta {
  const json = acharObjeto(bruto);
  if (json === null) {
    return { tipo: 'invalida', motivo: 'sem json na resposta', paraOCliente: NAO_DEU_PARA_PREPARAR };
  }

  let cru: unknown;
  try {
    cru = JSON.parse(json);
  } catch {
    return { tipo: 'invalida', motivo: 'json malformado', paraOCliente: NAO_DEU_PARA_PREPARAR };
  }

  const forma = RESPOSTA_DO_MODELO.safeParse(cru);
  if (!forma.success) {
    return {
      tipo: 'invalida',
      motivo: `forma recusada: ${forma.error.issues[0]?.message ?? 'desconhecido'}`,
      paraOCliente: NAO_DEU_PARA_PREPARAR,
    };
  }

  if (forma.data.tipo === 'conversa') {
    /*
      Em conversa nao se pode so apagar a frase: ficaria uma mensagem vazia.
      Entao o texto inteiro e trocado pelo do servidor -- que diz a verdade:
      nada foi alterado, e o caminho e descrever o pedido de novo.
    */
    if (afirmaConcluido(forma.data.texto)) {
      return {
        tipo: 'invalida',
        motivo: 'conversa afirmava conclusao',
        paraOCliente: NAO_DEU_PARA_PREPARAR,
      };
    }
    return { tipo: 'conversa', texto: forma.data.texto };
  }

  const operacao = forma.data.operacao;
  const argumentos = ARGUMENTOS_DA_OPERACAO[operacao].safeParse(forma.data.argumentos);
  if (!argumentos.success) {
    const issue = argumentos.error.issues[0];
    return {
      tipo: 'invalida',
      motivo: `argumentos recusados em ${operacao}: ${issue?.path.join('.') || '(raiz)'} ${issue?.message ?? ''}`.trim(),
      paraOCliente: NAO_DEU_PARA_PREPARAR,
    };
  }

  const contra = conferirContraOSite(operacao, argumentos.data as never, contexto);
  if (contra !== null) return contra;

  /*
    O comentario e opcional: se afirmar conclusao, cai fora e a previa fala
    sozinha. Aqui da para apagar sem perder nada, porque o texto que o cliente
    PRECISA ler -- o que vai mudar, de que valor para qual -- e montado pelo
    servidor, nao pelo modelo.
  */
  const comentario = afirmaConcluido(forma.data.comentario) ? '' : forma.data.comentario;
  return { tipo: 'proposta', operacao, argumentos: argumentos.data, comentario };
}

/**
 * As conferencias que dependem DESTE site.
 *
 * Devolve `null` quando passa, ou a leitura invalida com o motivo.
 */
function conferirContraOSite(
  operacao: OperacaoDaIa,
  argumentos: ArgumentosDaOperacao[OperacaoDaIa],
  contexto: ContextoDoSite,
): LeituraDaResposta | null {
  if (operacao === 'documento.editar') {
    const args = argumentos as ArgumentosDaOperacao['documento.editar'];
    const documento = contexto.documentos.find((d) => d.moduleKey === args.moduleKey);
    if (!documento) {
      return {
        tipo: 'invalida',
        motivo: `documento ${args.moduleKey} nao habilitado neste site`,
        paraOCliente: 'Esse conteúdo não está disponível no seu site.',
      };
    }
    let mudaAlgo = false;
    for (const [chave, valor] of Object.entries(args.campos)) {
      const campo = documento.campos.find((c) => c.key === chave);
      if (!campo) {
        return {
          tipo: 'invalida',
          motivo: `campo ${args.moduleKey}.${chave} fora do contexto`,
          paraOCliente: NAO_DEU_PARA_PREPARAR,
        };
      }
      if (comoTexto(valor) !== campo.valor) mudaAlgo = true;
    }
    if (!mudaAlgo) {
      /*
        Previa sem diferenca e pior que recusa: o cliente leria "de X para X" e
        teria de descobrir sozinho que nao ha nada para aprovar.
      */
      return {
        tipo: 'invalida',
        motivo: 'proposta sem diferenca',
        paraOCliente: 'O conteúdo já está desse jeito, então não há nada para alterar.',
      };
    }
    return null;
  }

  const args = argumentos as
    | ArgumentosDaOperacao['colecao.criar']
    | ArgumentosDaOperacao['colecao.editar'];
  const colecao = contexto.colecoes.find((c) => c.moduleKey === args.moduleKey);
  if (!colecao) {
    return {
      tipo: 'invalida',
      motivo: `colecao ${args.moduleKey} nao habilitada neste site`,
      paraOCliente: 'Esse conteúdo não está disponível no seu site.',
    };
  }

  if (operacao === 'colecao.criar') {
    if (contexto.vagasRestantes !== null && contexto.vagasRestantes <= 0) {
      /*
        O teto ja vai no prompt, e mesmo assim e conferido aqui: instrucao
        orienta, conferencia garante. Sem isto, a rota recusaria DEPOIS da
        aprovacao -- o cliente teria aprovado uma criacao que nao acontece.
      */
      return {
        tipo: 'invalida',
        motivo: 'plano sem vaga para novo conteudo',
        paraOCliente:
          'O seu plano chegou ao limite de conteúdos cadastrados, então não posso preparar a criação de um novo registro.',
      };
    }
    return null;
  }

  const edicao = args as ArgumentosDaOperacao['colecao.editar'];
  const registro = colecao.registros.find((r) => r.id === edicao.registroId);
  if (!registro) {
    /*
      O identificador nao esta na lista deste site. Pode ser invencao do
      modelo, pode ser de outra empresa, pode ser de um registro apagado no
      meio da conversa. Os tres levam ao mesmo lugar: nao ha previa.
    */
    return {
      tipo: 'invalida',
      motivo: `registro ${edicao.registroId} fora de ${args.moduleKey} deste site`,
      paraOCliente:
        `Não encontrei esse ${NOME_DA_COLECAO[args.moduleKey].toLowerCase()} no seu site. `
        + 'Diga o nome de novo e eu procuro.',
    };
  }
  if (Object.keys(edicao.dados).length === 0) {
    return {
      tipo: 'invalida',
      motivo: 'edicao sem campo',
      paraOCliente: NAO_DEU_PARA_PREPARAR,
    };
  }
  for (const chave of Object.keys(edicao.dados)) {
    if (!colecao.campos.some((c) => c.key === chave)) {
      return {
        tipo: 'invalida',
        motivo: `campo ${args.moduleKey}.${chave} fora do contexto`,
        paraOCliente: NAO_DEU_PARA_PREPARAR,
      };
    }
  }
  return null;
}

/**
 * O primeiro objeto JSON do texto, equilibrando chaves.
 *
 * Nao e `/\{.*\}/s`: uma resposta com dois objetos (o modelo explica e repete)
 * casaria da primeira chave a ULTIMA, juntando os dois num texto que nao e
 * JSON. Contando chaves, o que volta e o primeiro objeto completo.
 *
 * Aspas e escape entram na conta porque uma chave dentro de um texto -- "o
 * horário é {segunda a sexta}" -- fecharia o objeto no lugar errado.
 */
function acharObjeto(bruto: string): string | null {
  const inicio = bruto.indexOf('{');
  if (inicio === -1) return null;

  let profundidade = 0;
  let dentroDeTexto = false;
  let escapado = false;

  for (let i = inicio; i < bruto.length; i += 1) {
    const c = bruto[i];
    if (escapado) {
      escapado = false;
      continue;
    }
    if (c === '\\') {
      if (dentroDeTexto) escapado = true;
      continue;
    }
    if (c === '"') {
      dentroDeTexto = !dentroDeTexto;
      continue;
    }
    if (dentroDeTexto) continue;
    if (c === '{') profundidade += 1;
    else if (c === '}') {
      profundidade -= 1;
      if (profundidade === 0) return bruto.slice(inicio, i + 1);
    }
  }
  return null;
}
