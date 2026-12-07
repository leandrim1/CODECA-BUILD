import { NASCE_COMO } from '@codeca/shared';
import type { ArgumentosDaOperacao, ColecaoDaIa, OperacaoDaIa } from '@codeca/shared';
import { CABECALHO_DE_ORIGEM, selarOrigem } from '../origem-interna.js';
import { CSRF_HEADER } from '../cookies.js';

/**
 * Como uma proposta aprovada chega ao conteudo.
 *
 * ## Uma porta de escrita, nao duas
 *
 * A aplicacao NAO escreve no banco. Ela monta uma requisicao e despacha para
 * a mesma rota que o painel usa, no mesmo processo (`app.fetch`, sem rede).
 *
 * Esse padrao ja existe nesta base: a pagina de demonstracao nao le conteudo,
 * ela encaminha para a API publica, "porque nao ha segundo caminho de leitura
 * para manter nem para esquecer de proteger" (`routes/demo.ts`). O argumento
 * vale em dobro para ESCRITA, onde o segundo caminho teria de repetir, sozinho
 * e sem ninguem olhando:
 *
 * - a validacao do corpo pelos schemas do modulo;
 * - a politica de campos travados pela CODECA IA;
 * - o teto de conteudo do plano (`comVagaDeConteudo`);
 * - a geracao de slug unico;
 * - o registro no historico de versoes;
 * - a trilha de auditoria;
 * - a invalidacao dos caches do site.
 *
 * Seis garantias que ja funcionam. A regra do projeto e nao recriar o que
 * funciona -- e aqui recriar significaria ter duas portas de escrita, uma
 * delas nova.
 *
 * ## A sessao do CLIENTE, nao uma credencial de servico
 *
 * O despacho leva o cookie de sessao e o cabecalho anti-CSRF da propria
 * requisicao de aprovacao. A escrita interna e, portanto, autenticada como a
 * MESMA pessoa que apertou "Aprovar", e passa pelas mesmas conferencias de
 * permissao (`content:write`), de plano e de suspensao.
 *
 * Isto e deliberado: nao existe, em nenhum lugar, uma credencial que permita
 * a IA escrever. Sem uma pessoa autenticada aprovando, nao ha escrita
 * possivel -- nao por regra de codigo, mas por falta de credencial.
 *
 * ## O modelo nao escolhe o caminho
 *
 * A operacao vem de uma lista fechada e o caminho sai do mapa abaixo. Nada
 * que o modelo devolva vira parte de uma URL, exceto o identificador do
 * registro -- que foi conferido contra a lista deste site antes de a proposta
 * existir, e e conferido de novo na aplicacao.
 */

/** Onde cada colecao da IA e escrita, no caminho da rota do painel. */
const RECURSO_DA_COLECAO: Record<ColecaoDaIa, string> = {
  servicos: 'services',
  faq: 'faqs',
};

export interface PedidoInterno {
  metodo: 'PUT' | 'POST' | 'PATCH';
  /** Caminho relativo ao escopo da empresa, sem barra inicial. */
  recurso: string;
  corpo: Record<string, unknown>;
}

/**
 * A requisicao que a operacao vira.
 *
 * `atual` e o estado gravado: o documento inteiro, ou o registro da colecao.
 * Ele entra no corpo porque as rotas do painel **nao sao todas iguais**, e a
 * diferenca foi lida nelas, nao suposta:
 *
 * - `PUT /modules/:chave/document` valida o corpo com o schema COMPLETO do
 *   documento. Mandar so os campos alterados zeraria todo o resto, porque os
 *   defaults do schema preencheriam o que faltasse.
 * - `PATCH /faqs/:id` tambem exige o schema completo (`faqInputSchema`).
 * - `PATCH /services/:id` usa `serviceUpdateSchema` com `onlySentKeys`, ou
 *   seja, aceita parcial -- e parcial e melhor: nao reescreve campo que a
 *   proposta nao tocou.
 */
export function pedidoDaOperacao(
  operacao: OperacaoDaIa,
  argumentos: ArgumentosDaOperacao[OperacaoDaIa],
  atual: Record<string, unknown>,
): PedidoInterno {
  if (operacao === 'documento.editar') {
    const args = argumentos as ArgumentosDaOperacao['documento.editar'];
    return {
      metodo: 'PUT',
      recurso: `modules/${args.moduleKey}/document`,
      corpo: { ...atual, ...args.campos },
    };
  }

  if (operacao === 'colecao.criar') {
    const args = argumentos as ArgumentosDaOperacao['colecao.criar'];
    return {
      metodo: 'POST',
      recurso: RECURSO_DA_COLECAO[args.moduleKey],
      /*
        Nasce rascunho, e o valor vem da constante do contrato -- nao do
        modelo, que nem recebe `publicationStatus` entre os campos possiveis.
        Publicar e decisao do cliente, num segundo passo, pela tela do modulo.
      */
      corpo: { ...(args.dados as Record<string, unknown>), publicationStatus: NASCE_COMO },
    };
  }

  const args = argumentos as ArgumentosDaOperacao['colecao.editar'];
  const recurso = `${RECURSO_DA_COLECAO[args.moduleKey]}/${args.registroId}`;
  if (args.moduleKey === 'faq') {
    return {
      metodo: 'PATCH',
      recurso,
      corpo: {
        question: atual['question'],
        answer: atual['answer'],
        category: atual['category'],
        publicationStatus: atual['publicationStatus'],
        sortOrder: atual['sortOrder'],
        ...(args.dados as Record<string, unknown>),
      },
    };
  }
  return { metodo: 'PATCH', recurso, corpo: { ...(args.dados as Record<string, unknown>) } };
}

export interface RespostaDoDespacho {
  ok: boolean;
  status: number;
  corpo: unknown;
  /** A mensagem de erro da propria rota, quando houver. Para o registro. */
  erro: string;
}

/**
 * Despacha o pedido para a rota do painel, dentro do processo.
 *
 * `base` e a URL do escopo da empresa (`.../tenants/<id>`), montada pela rota
 * a partir da requisicao que esta sendo atendida -- e nao de configuracao,
 * para funcionar igual em producao, em pre-visualizacao e em teste.
 */
export async function despachar(input: {
  forward: (request: Request) => Response | Promise<Response>;
  base: URL;
  pedido: PedidoInterno;
  /** Copiados da requisicao de aprovacao. */
  cabecalhos: { cookie: string; csrf: string; origin: string };
}): Promise<RespostaDoDespacho> {
  const destino = new URL(input.base.toString());
  destino.pathname = `${input.base.pathname.replace(/\/$/, '')}/${input.pedido.recurso}`;
  destino.search = '';

  const cabecalhos: Record<string, string> = {
    'content-type': 'application/json',
    accept: 'application/json',
    cookie: input.cabecalhos.cookie,
    [CSRF_HEADER]: input.cabecalhos.csrf,
    /* O historico desta escrita fica com origem `assistente`. Ver `origem-interna.ts`. */
    [CABECALHO_DE_ORIGEM]: selarOrigem('assistente'),
  };
  if (input.cabecalhos.origin) cabecalhos['origin'] = input.cabecalhos.origin;

  const resposta = await input.forward(
    new Request(destino.toString(), {
      method: input.pedido.metodo,
      headers: cabecalhos,
      body: JSON.stringify(input.pedido.corpo),
    }),
  );

  let corpo: unknown = null;
  try {
    corpo = await resposta.json();
  } catch {
    corpo = null;
  }

  return {
    ok: resposta.ok,
    status: resposta.status,
    corpo,
    erro: mensagemDoErro(corpo),
  };
}

/**
 * A mensagem que a rota devolveu, quando recusou.
 *
 * Vai para o registro da proposta e para a tela: e a rota do painel falando,
 * ja em portugues e ja escrita para o cliente ("Confirme a autorizacao do
 * autor", "O seu plano chegou ao limite"). Repetir essas frases aqui seria
 * manter duas versoes da mesma explicacao.
 */
function mensagemDoErro(corpo: unknown): string {
  if (!corpo || typeof corpo !== 'object') return '';
  const erro = (corpo as { error?: unknown }).error;
  if (erro && typeof erro === 'object') {
    const mensagem = (erro as { message?: unknown }).message;
    if (typeof mensagem === 'string') return mensagem;
  }
  const mensagem = (corpo as { message?: unknown }).message;
  return typeof mensagem === 'string' ? mensagem : '';
}
