import { z } from 'zod';
import { faqInputSchema, serviceInputSchema } from './validators/content.js';
import { uuidSchema } from './validators/common.js';

/**
 * CODECA Intelligence: o contrato.
 *
 * Esta camada decide o que a IA pode PROPOR -- e, por consequencia, o que ela
 * nunca podera fazer.
 *
 * ## A regra que atravessa o arquivo inteiro
 *
 * **A IA propoe; quem escreve e o cliente ao aprovar, e quem executa e o
 * backend.** O provedor de IA continua recebendo texto e devolvendo texto: nao
 * ha ferramenta, nao ha chamada de funcao, nao ha acesso de escrita ao banco. O
 * que o modelo devolve e DADO -- um JSON que o servidor valida contra os
 * mesmos schemas do painel e, se o cliente aprovar, aplica pela mesma rota que
 * o painel usa.
 *
 * Isso mantem de pe a regra de seguranca da plataforma ("a IA nao cria, edita
 * nem exclui conteudo") e entrega o fluxo que a especificacao pede: cliente
 * pede, IA prepara, sistema mostra a previa, cliente aprova, backend executa.
 *
 * ## Por que a lista de operacoes e FECHADA
 *
 * O modelo escolhe uma chave desta lista e preenche valores. **Ele nunca
 * escolhe o endereco da requisicao**: o mapeamento operacao -> rota vive no
 * servidor. Se o modelo pudesse indicar o caminho, uma injecao de prompt bem
 * escrita viraria uma requisicao arbitraria com a sessao do cliente -- e a
 * aprovacao do cliente seria sobre uma previa que nao descreve o que seria
 * enviado.
 *
 * Uma chave fora da lista nao tem destino. A proposta e recusada antes de
 * existir, e nao na hora de aplicar.
 */

/**
 * O que a IA pode propor, na primeira versao.
 *
 * A especificacao pede comecar pelas operacoes simples e ampliar aos poucos.
 * Estas tres cobrem quatro dos sete exemplos pedidos -- horario de
 * atendimento, descricao da pagina inicial, novo servico, atualizar um
 * cadastro -- e nenhuma delas precisa que a IA invente algo que nao seja texto.
 *
 * ## O que ficou de fora, e por que
 *
 * **Trocar imagem.** A IA nao tem como escolher uma imagem: ou inventaria um
 * identificador, ou escolheria pelo nome do arquivo, o que acerta por sorte.
 * Trocar a imagem principal pela errada e um estrago visivel no site do
 * cliente. Enquanto nao houver uma forma de a pessoa ESCOLHER na biblioteca
 * dentro do fluxo de aprovacao, isto fica fora.
 *
 * **Criar pagina.** Desde a etapa 3 o cliente cria tipos de conteudo proprios,
 * com campos. Uma pagina nova e um tipo novo, nao um registro -- e deixar a IA
 * propor estrutura de dados e outra ordem de risco: um tipo malformado afeta
 * todo registro que vier depois.
 *
 * **Excluir qualquer coisa.** Nao esta na lista e nao vai estar por acidente:
 * a lista e fechada. Desfazer uma exclusao consome vaga de conteudo e depende
 * do teto do plano (ver `historico-de-conteudo.md`), entao uma exclusao
 * proposta por IA e aprovada por engano nao teria volta simetrica.
 */
export const OPERACOES_DA_IA = [
  /** Mudar campos de um documento do site (institucional, contato). */
  'documento.editar',
  /** Criar um registro numa colecao simples. */
  'colecao.criar',
  /** Mudar campos de um registro que ja existe. */
  'colecao.editar',
] as const;
export type OperacaoDaIa = (typeof OPERACOES_DA_IA)[number];

/**
 * Os documentos que a IA pode editar.
 *
 * Os dois documentos de instancia unica do site. Sao o alvo mais comum dos
 * pedidos em linguagem natural ("atualize meu horario", "muda o telefone") e
 * os de menor risco: nao criam registro, nao consomem vaga de plano e tem
 * historico desde a etapa 8.
 */
export const DOCUMENTOS_DA_IA = ['institucional', 'contato'] as const;
export type DocumentoDaIa = (typeof DOCUMENTOS_DA_IA)[number];

/**
 * As colecoes que a IA pode mexer, na primeira versao.
 *
 * Servicos e perguntas frequentes: conteudo de texto puro, sem imagem
 * obrigatoria, sem preco, sem endereco, sem declaracao juridica.
 *
 * **Depoimentos ficaram fora de proposito.** Publicar um depoimento exige a
 * empresa declarar que tem autorizacao do autor (`authorizationConfirmed`), e
 * essa declaracao e da empresa -- nao de um modelo de linguagem. Uma IA que
 * marcasse esse campo estaria afirmando, em nome do cliente, algo que ela nao
 * tem como saber.
 *
 * **Imoveis, obras e produtos** ficaram fora porque o registro util tem preco,
 * area, endereco e imagem; um imovel criado so com titulo nao ajuda ninguem e
 * ainda ocupa vaga do plano.
 */
export const COLECOES_DA_IA = ['servicos', 'faq'] as const;
export type ColecaoDaIa = (typeof COLECOES_DA_IA)[number];

export const NOME_DA_COLECAO: Record<ColecaoDaIa, string> = {
  servicos: 'Serviço',
  faq: 'Pergunta frequente',
};

/**
 * Os campos que a IA pode preencher em cada colecao.
 *
 * Recorte DELIBERADO dos schemas do painel, e nao os schemas inteiros. Um
 * `sortOrder` escolhido por IA reordenaria a lista do cliente sem que ele
 * pedisse; um `slug` errado troca o endereco de uma pagina que ja esta no ar e
 * no Google. Os dois tem padrao no servidor, e o padrao e melhor que um palpite.
 *
 * `publicationStatus` fica fora por outra razao: publicar e uma decisao do
 * cliente. O que a IA propoe nasce como RASCUNHO -- ver `NASCE_COMO`.
 */
export const CAMPOS_POR_COLECAO = {
  servicos: serviceInputSchema.pick({
    title: true,
    summary: true,
    description: true,
  }),
  faq: faqInputSchema.pick({
    question: true,
    answer: true,
    category: true,
  }),
} as const satisfies Record<ColecaoDaIa, z.ZodType>;

/**
 * O que a IA cria nasce como rascunho.
 *
 * A especificacao e explicita: a IA nao publica alteracao importante sem
 * autorizacao. A aprovacao do cliente autoriza a GRAVACAO; publicar no site e
 * um segundo ato, de um clique no painel.
 *
 * Vale para criacao. Editar um registro ja publicado nao muda a situacao dele:
 * rebaixar para rascunho tiraria do ar uma pagina que o cliente so queria
 * corrigir -- o estrago seria causado pela cautela.
 */
export const NASCE_COMO = 'draft' as const;

/** Os argumentos de cada operacao, por chave. */
export const ARGUMENTOS_DA_OPERACAO = {
  'documento.editar': z.object({
    moduleKey: z.enum(DOCUMENTOS_DA_IA),
    /**
     * So os campos a mudar, nao o documento inteiro.
     *
     * A rota do painel exige o documento completo (o formulario mostra todos
     * os campos e envia todos), e e o servidor que junta o atual com estas
     * mudancas na hora de aplicar -- exatamente o que o formulario faz. Se a
     * IA mandasse o documento inteiro, todo campo que ela nao conhecesse
     * voltaria ao padrao, apagando o que o cliente tinha escrito.
     */
    campos: z.record(z.string().min(1).max(60), z.unknown()).refine(
      (v) => Object.keys(v).length > 0 && Object.keys(v).length <= 12,
      'Informe de 1 a 12 campos.',
    ),
  }),
  'colecao.criar': z.discriminatedUnion('moduleKey', [
    z.object({ moduleKey: z.literal('servicos'), dados: CAMPOS_POR_COLECAO.servicos }),
    z.object({ moduleKey: z.literal('faq'), dados: CAMPOS_POR_COLECAO.faq }),
  ]),
  'colecao.editar': z.discriminatedUnion('moduleKey', [
    z.object({
      moduleKey: z.literal('servicos'),
      /**
       * O registro vem por IDENTIFICADOR, nunca por nome.
       *
       * O contexto entregue ao modelo lista os registros com id e titulo, e ele
       * devolve o id. Resolver por nome no servidor ("o servico chamado
       * instalacao") escolheria entre dois parecidos por conta propria, e o
       * cliente aprovaria uma previa achando que era o outro.
       */
      registroId: uuidSchema,
      dados: CAMPOS_POR_COLECAO.servicos.partial(),
    }),
    z.object({
      moduleKey: z.literal('faq'),
      registroId: uuidSchema,
      dados: CAMPOS_POR_COLECAO.faq.partial(),
    }),
  ]),
} as const satisfies Record<OperacaoDaIa, z.ZodType>;

export type ArgumentosDaOperacao = {
  [K in OperacaoDaIa]: z.infer<(typeof ARGUMENTOS_DA_OPERACAO)[K]>;
};

/**
 * O que o modelo devolve, antes de qualquer validacao de argumento.
 *
 * Duas formas, e nada mais: ou uma proposta, ou uma resposta em texto (para
 * pedir o que falta, ou dizer que nao sabe fazer aquilo). Uma terceira forma
 * seria mais um caminho para tratar.
 */
export const RESPOSTA_DO_MODELO = z.union([
  z.object({
    tipo: z.literal('proposta'),
    operacao: z.enum(OPERACOES_DA_IA),
    argumentos: z.unknown(),
    /** Uma frase do modelo sobre o pedido. NAO e o texto da previa. */
    comentario: z.string().trim().max(400).default(''),
  }),
  z.object({
    tipo: z.literal('conversa'),
    texto: z.string().trim().min(1).max(2000),
  }),
]);
export type RespostaDoModelo = z.infer<typeof RESPOSTA_DO_MODELO>;

/**
 * Em que estado uma proposta esta.
 *
 * `invalida` existe porque uma proposta pode nascer errada: o modelo indicou um
 * campo que o site nao tem, um registro de outra empresa, um valor que o schema
 * recusa. Guardar a proposta invalida com o motivo e melhor que descartar --
 * sem isso, "a IA nao entendeu" seria indistinguivel de "a IA tentou algo que o
 * servidor barrou", e so a segunda pede correcao de prompt.
 */
export const STATUS_DA_PROPOSTA = [
  'pendente',
  'aplicada',
  'rejeitada',
  'expirada',
  'invalida',
] as const;
export type StatusDaProposta = (typeof STATUS_DA_PROPOSTA)[number];

export const NOME_DO_STATUS: Record<StatusDaProposta, string> = {
  pendente: 'Esperando a sua decisão',
  aplicada: 'Aplicada',
  rejeitada: 'Rejeitada',
  expirada: 'Expirada',
  invalida: 'Não foi possível preparar',
};

/**
 * Quanto tempo uma proposta pendente vale.
 *
 * Trinta minutos. O motivo nao e seguranca, e honestidade da previa: a previa
 * diz "de X para Y", e X e o valor lido quando a proposta nasceu. Aplicada no
 * dia seguinte, ela sobrescreveria o que outra pessoa da empresa editou no
 * meio -- e o cliente teria aprovado uma mudanca que a tela descreveu errado.
 *
 * Trinta minutos cabe em "pedi, fui ver o site, voltei e aprovei" e nao cabe em
 * "deixei a aba aberta ate amanha".
 */
export const PROPOSTA_VALE_MINUTOS = 30;

/** Quantas propostas pendentes uma empresa pode acumular. */
export const PROPOSTAS_PENDENTES_POR_EMPRESA = 10;

/** Mensagens da conversa que vao no contexto do modelo. */
export const HISTORICO_DA_INTELIGENCIA = 8;

/**
 * Um campo da previa: o que muda, de que valor para qual.
 *
 * `de` e `para` sao texto ja formatado pelo servidor. A tela nao formata: ela
 * mostra. Assim a previa guardada na proposta e EXATAMENTE o que o cliente viu
 * quando aprovou -- e uma mudanca de formatacao na tela nao reescreve o
 * passado.
 */
export interface CampoDaPrevia {
  campo: string;
  rotulo: string;
  de: string;
  para: string;
}

export const perguntaDaInteligenciaSchema = z.object({
  /** O pedido em linguagem natural. */
  texto: z.string().trim().min(2, 'Escreva o que você quer mudar.').max(1000),
  /** Conversa existente; ausente comeca uma nova. */
  conversaId: uuidSchema.optional(),
});

/**
 * Aprovar exige confirmacao explicita no corpo, como a restauracao de versao.
 *
 * Tela nao e lugar de garantia: quem recusa e o schema. Um clique acidental ou
 * uma chamada direta nao aplicam nada sem este campo.
 */
export const aplicarPropostaSchema = z.object({ confirmado: z.literal(true) });
