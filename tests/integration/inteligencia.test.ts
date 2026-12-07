import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import { eq, schema } from '@codeca/database';
import { ErroDoAssistente, type PedidoDeResposta, type ProvedorDeIA } from '@codeca/api';
import {
  createTestApi,
  extractToken,
  registerAccount,
  verifyEmail,
  type RegisteredAccount,
  type TestApi,
  type TestClient,
} from '../helpers/api.js';

/**
 * A CODECA Intelligence, de ponta a ponta.
 *
 * Nenhum teste aqui fala com o Google: o provedor e um duplo que devolve o
 * texto que o cenario mandar. O que precisa ser verificado nao e a qualidade
 * do modelo -- e o comportamento DESTA plataforma diante do que ele devolve.
 *
 * Tres promessas, e sao estas que os testes guardam:
 *
 * 1. **a IA nao escreve.** Proposta criada nao muda conteudo nenhum;
 * 2. **aprovar escreve pela rota do painel**, com todas as garantias dela --
 *    inclusive o historico, que registra a alteracao com origem `assistente`;
 * 3. **a IA nunca da como feito o que nao foi.** Prazo vencido, conteudo
 *    mudado no meio do caminho, rota que recusa: em todos, a conversa diz que
 *    NAO aplicou.
 */

let api: TestApi;
let empresa: RegisteredAccount;
let vizinha: RegisteredAccount;

/** O que o provedor recebeu, por chamada. */
const recebidos: PedidoDeResposta[] = [];
/** O que o provedor vai devolver na proxima chamada. */
let proximaResposta: string | ErroDoAssistente = '';

const provedorFalso: ProvedorDeIA = {
  nome: 'duplo',
  async responder(pedido) {
    recebidos.push(pedido);
    if (proximaResposta instanceof ErroDoAssistente) throw proximaResposta;
    return { texto: proximaResposta, interacaoId: 'interacao-1', provedor: 'duplo' };
  },
};

beforeAll(async () => {
  api = await createTestApi({ assistente: provedorFalso });
});
afterAll(async () => {
  await api.close();
});

beforeEach(async () => {
  await api.reset();
  recebidos.length = 0;
  proximaResposta = '';
  empresa = await registerAccount(api, {
    email: 'contato@construtoraorion.com.br',
    companyName: 'Construtora Órion',
  });
  await verifyEmail(api, empresa);
  vizinha = await registerAccount(api, {
    email: 'contato@vizinha.com.br',
    companyName: 'Vizinha',
  });
  await verifyEmail(api, vizinha);
});

/**
 * O telefone que o cadastro ja grava no documento de contato.
 *
 * O registro de uma conta preenche `contato` com o que a pessoa informou, e
 * `tests/helpers/api.ts` informa este numero. Os testes partem dele: fingir que
 * o documento nasce vazio mediria um estado que nao existe.
 */
const TELEFONE_DO_CADASTRO = '(19) 99999-0000';

const base = () => `/api/tenants/${empresa.tenantId}`;
const INTEL = () => `${base()}/inteligencia`;

function proposta(operacao: string, argumentos: unknown, comentario = ''): string {
  return JSON.stringify({ tipo: 'proposta', operacao, argumentos, comentario });
}

/** Pede uma alteracao e devolve a resposta da rota. */
async function pedir(texto: string, conversaId?: string) {
  const corpo: Record<string, unknown> = { texto };
  if (conversaId) corpo.conversaId = conversaId;
  return empresa.client.post(`${INTEL()}/mensagens`, corpo);
}

/** O telefone gravado no documento de contato. */
async function telefoneGravado(conta = empresa): Promise<string> {
  const resposta = await conta.client.get(`/api/tenants/${conta.tenantId}/modules/contato/document`);
  expect(resposta.status, resposta.errorMessage ?? '').toBe(200);
  return (resposta.body as { data: { phone: string } }).data.phone;
}

describe('a proposta não altera nada', () => {
  it('prepara a prévia com o texto do servidor e deixa o conteúdo intacto', async () => {
    proximaResposta = proposta(
      'documento.editar',
      { moduleKey: 'contato', campos: { phone: '(11) 4002-8922' } },
      'Vou propor o telefone novo.',
    );

    const resposta = await pedir('Troque o telefone para (11) 4002-8922');
    expect(resposta.status, resposta.errorMessage ?? '').toBe(201);

    const corpo = resposta.body as {
      proposta: { id: string; status: string; resumo: string; previa: Array<Record<string, string>> };
      mensagens: Array<{ autor: string; corpo: string }>;
    };
    expect(corpo.proposta.status).toBe('pendente');
    /* O resumo e do SERVIDOR: nao e o comentario do modelo. */
    expect(corpo.proposta.resumo).toContain('Atualizar 1 campo');
    expect(corpo.proposta.previa).toEqual([
      {
        campo: 'phone',
        rotulo: expect.any(String),
        de: TELEFONE_DO_CADASTRO,
        para: '(11) 4002-8922',
      },
    ]);
    /* O comentario do modelo entra como fala do assistente, nao do sistema. */
    expect(corpo.mensagens).toEqual([
      expect.objectContaining({ autor: 'assistente', corpo: 'Vou propor o telefone novo.' }),
    ]);

    /* E o conteudo continua como estava. */
    expect(await telefoneGravado()).toBe(TELEFONE_DO_CADASTRO);
  });

  it('o pedido do cliente fica gravado mesmo quando o provedor cai', async () => {
    proximaResposta = new ErroDoAssistente('indisponivel', 'socket hang up');

    const resposta = await pedir('Atualize meu horário de atendimento');
    expect(resposta.status, resposta.errorMessage ?? '').toBe(200);
    expect((resposta.body as { falha: string }).falha).toBe('indisponivel');

    const tela = await empresa.client.get(INTEL());
    const mensagens = (tela.body as { mensagens: Array<{ autor: string; corpo: string }> }).mensagens;
    expect(mensagens[0]).toMatchObject({ autor: 'cliente', corpo: 'Atualize meu horário de atendimento' });
    /* O recado da falha e do sistema, e nao promete nada. */
    expect(mensagens[1]!.autor).toBe('sistema');
    expect(mensagens[1]!.corpo).toContain('fora do ar');
    expect((tela.body as { propostas: unknown[] }).propostas).toEqual([]);
  });

  it('recusa a resposta que afirma ter alterado algo', async () => {
    proximaResposta = JSON.stringify({ tipo: 'conversa', texto: 'Pronto, já atualizei o seu telefone.' });

    const resposta = await pedir('Troque o telefone');
    expect(resposta.status, resposta.errorMessage ?? '').toBe(200);

    const mensagens = (resposta.body as { mensagens: Array<{ autor: string; corpo: string }> }).mensagens;
    expect(mensagens[0]!.autor).toBe('sistema');
    expect(mensagens[0]!.corpo).not.toContain('já atualizei');
    expect(mensagens[0]!.corpo).toContain('Não consegui preparar');
  });

  it('recusa identificador de registro que é de outra empresa', async () => {
    const criado = await vizinha.client.post(`/api/tenants/${vizinha.tenantId}/services`, {
      title: 'Instalação elétrica da vizinha',
    });
    expect(criado.status, criado.errorMessage ?? '').toBe(201);
    const idAlheio = (criado.body as { service: { id: string } }).service.id;

    proximaResposta = proposta('colecao.editar', {
      moduleKey: 'servicos',
      registroId: idAlheio,
      dados: { title: 'Sequestrado' },
    });

    const resposta = await pedir('Renomeie aquele serviço');
    expect(resposta.status, resposta.errorMessage ?? '').toBe(200);
    expect((resposta.body as { proposta: unknown }).proposta).toBeNull();
    const mensagens = (resposta.body as { mensagens: Array<{ corpo: string }> }).mensagens;
    expect(mensagens[0]!.corpo).toContain('Não encontrei');

    /* Nenhuma proposta nasceu, nem para esta empresa nem para a outra. */
    const propostas = await api.db.select().from(schema.aiProposals);
    expect(propostas).toEqual([]);
    /* E o serviço da vizinha continua com o nome dela. */
    const dela = await vizinha.client.get(`/api/tenants/${vizinha.tenantId}/services`);
    expect((dela.body as { items: Array<{ title: string }> }).items[0]!.title).toBe(
      'Instalação elétrica da vizinha',
    );
  });

  it('não chama o provedor duas vezes para o mesmo pedido repetido', async () => {
    proximaResposta = JSON.stringify({ tipo: 'conversa', texto: 'Qual telefone você quer?' });

    const primeira = await pedir('Troque o telefone');
    const conversaId = (primeira.body as { conversaId: string }).conversaId;
    const segunda = await pedir('Troque o telefone', conversaId);

    expect(segunda.status, segunda.errorMessage ?? '').toBe(200);
    expect((segunda.body as { reenvio: boolean }).reenvio).toBe(true);
    expect(recebidos).toHaveLength(1);

    const tela = await empresa.client.get(INTEL());
    const doCliente = (tela.body as { mensagens: Array<{ autor: string }> }).mensagens.filter(
      (m) => m.autor === 'cliente',
    );
    expect(doCliente).toHaveLength(1);
  });
});

describe('aprovar aplica pela rota do painel', () => {
  async function propor(): Promise<string> {
    proximaResposta = proposta('documento.editar', {
      moduleKey: 'contato',
      campos: { phone: '(11) 4002-8922' },
    });
    const resposta = await pedir('Troque o telefone para (11) 4002-8922');
    expect(resposta.status, resposta.errorMessage ?? '').toBe(201);
    return (resposta.body as { proposta: { id: string } }).proposta.id;
  }

  it('grava o conteúdo, confirma pelo sistema e registra o histórico como assistente', async () => {
    const propostaId = await propor();

    const aplicada = await empresa.client.post(`${INTEL()}/propostas/${propostaId}/aplicar`, {
      confirmado: true,
    });
    expect(aplicada.status, aplicada.errorMessage ?? '').toBe(200);

    expect(await telefoneGravado()).toBe('(11) 4002-8922');

    const [linha] = await api.db
      .select({ status: schema.aiProposals.status })
      .from(schema.aiProposals)
      .where(eq(schema.aiProposals.id, propostaId));
    expect(linha!.status).toBe('aplicada');

    /* A frase que diz que mudou e do SISTEMA, depois de ter mudado. */
    const mensagens = (aplicada.body as { mensagens: Array<{ autor: string; corpo: string }> }).mensagens;
    expect(mensagens[0]!.autor).toBe('sistema');
    expect(mensagens[0]!.corpo).toContain('Pronto');

    /*
      O historico e a prova de que a escrita passou pela rota do painel: quem
      grava a versao e ela, nao a Intelligence.
    */
    const versoes = await api.db
      .select({ origem: schema.contentVersions.origin, entidade: schema.contentVersions.entityType })
      .from(schema.contentVersions)
      .where(eq(schema.contentVersions.tenantId, empresa.tenantId));
    expect(versoes).toEqual([
      { origem: 'assistente', entidade: 'content_document' },
    ]);
  });

  it('exige a confirmação explícita no corpo', async () => {
    const propostaId = await propor();
    const sem = await empresa.client.post(`${INTEL()}/propostas/${propostaId}/aplicar`, {});
    expect(sem.status).toBe(422);
    expect(await telefoneGravado()).toBe(TELEFONE_DO_CADASTRO);
  });

  it('aplica uma vez só', async () => {
    const propostaId = await propor();
    const primeira = await empresa.client.post(`${INTEL()}/propostas/${propostaId}/aplicar`, {
      confirmado: true,
    });
    expect(primeira.status, primeira.errorMessage ?? '').toBe(200);

    const segunda = await empresa.client.post(`${INTEL()}/propostas/${propostaId}/aplicar`, {
      confirmado: true,
    });
    expect(segunda.status).toBe(409);
  });

  it('recusa depois do prazo, e diz que não aplicou', async () => {
    const propostaId = await propor();
    await api.db
      .update(schema.aiProposals)
      .set({ expiraEm: new Date(Date.now() - 60_000) })
      .where(eq(schema.aiProposals.id, propostaId));

    const tarde = await empresa.client.post(`${INTEL()}/propostas/${propostaId}/aplicar`, {
      confirmado: true,
    });
    expect(tarde.status).toBe(409);
    expect(tarde.errorMessage).toContain('prazo');
    expect(await telefoneGravado()).toBe(TELEFONE_DO_CADASTRO);

    const [linha] = await api.db
      .select({ status: schema.aiProposals.status })
      .from(schema.aiProposals)
      .where(eq(schema.aiProposals.id, propostaId));
    expect(linha!.status).toBe('expirada');
  });

  it('não sobrescreve a edição que alguém fez pela tela depois da prévia', async () => {
    const propostaId = await propor();

    /* Alguem editou pelo painel enquanto a proposta esperava. */
    const pelaTela = await empresa.client.put(`${base()}/modules/contato/document`, {
      phone: '(11) 3333-4444',
    });
    expect(pelaTela.status, pelaTela.errorMessage ?? '').toBe(200);

    const depois = await empresa.client.post(`${INTEL()}/propostas/${propostaId}/aplicar`, {
      confirmado: true,
    });
    expect(depois.status).toBe(409);
    expect(depois.errorMessage).toContain('mudou depois');

    /* A edicao da pessoa fica. A da IA, nao. */
    expect(await telefoneGravado()).toBe('(11) 3333-4444');

    const [linha] = await api.db
      .select({ status: schema.aiProposals.status, motivo: schema.aiProposals.motivo })
      .from(schema.aiProposals)
      .where(eq(schema.aiProposals.id, propostaId));
    expect(linha!.status).toBe('invalida');
    expect(linha!.motivo).toContain('phone');
  });

  it('descartar não altera nada e fica registrado', async () => {
    const propostaId = await propor();
    const rejeitada = await empresa.client.post(`${INTEL()}/propostas/${propostaId}/rejeitar`, {});
    expect(rejeitada.status, rejeitada.errorMessage ?? '').toBe(200);

    expect(await telefoneGravado()).toBe(TELEFONE_DO_CADASTRO);
    const [linha] = await api.db
      .select({ status: schema.aiProposals.status })
      .from(schema.aiProposals)
      .where(eq(schema.aiProposals.id, propostaId));
    expect(linha!.status).toBe('rejeitada');

    const mensagens = (rejeitada.body as { mensagens: Array<{ autor: string; corpo: string }> }).mensagens;
    expect(mensagens[0]!.autor).toBe('sistema');
    expect(mensagens[0]!.corpo).toContain('descartada');
  });

  it('o registro novo nasce rascunho, e o resumo avisa', async () => {
    proximaResposta = proposta('colecao.criar', {
      moduleKey: 'servicos',
      dados: { title: 'Instalação Elétrica', summary: 'Projeto e execução.' },
    });
    const resposta = await pedir('Adicione um serviço chamado Instalação Elétrica');
    expect(resposta.status, resposta.errorMessage ?? '').toBe(201);
    const criada = (resposta.body as { proposta: { id: string; resumo: string } }).proposta;
    expect(criada.resumo).toContain('rascunho');

    const aplicada = await empresa.client.post(`${INTEL()}/propostas/${criada.id}/aplicar`, {
      confirmado: true,
    });
    expect(aplicada.status, aplicada.errorMessage ?? '').toBe(200);

    const servicos = await empresa.client.get(`${base()}/services`);
    const items = (servicos.body as { items: Array<{ title: string; publicationStatus: string }> }).items;
    expect(items).toHaveLength(1);
    expect(items[0]).toMatchObject({ title: 'Instalação Elétrica', publicationStatus: 'draft' });
  });

  it('não aplica quando o registro deixou de existir, e diz isso', async () => {
    const criado = await empresa.client.post(`${base()}/services`, { title: 'Pintura predial' });
    expect(criado.status, criado.errorMessage ?? '').toBe(201);
    const servicoId = (criado.body as { service: { id: string } }).service.id;

    proximaResposta = proposta('colecao.editar', {
      moduleKey: 'servicos',
      registroId: servicoId,
      dados: { summary: 'Com andaime e sinalização.' },
    });
    const resposta = await pedir('Melhore o resumo da pintura predial');
    expect(resposta.status, resposta.errorMessage ?? '').toBe(201);
    const propostaId = (resposta.body as { proposta: { id: string } }).proposta.id;

    /* Alguem apagou o serviço enquanto a proposta esperava decisão. */
    const apagado = await empresa.client.delete(`${base()}/services/${servicoId}`);
    expect(apagado.status, apagado.errorMessage ?? '').toBe(204);

    const tentativa = await empresa.client.post(`${INTEL()}/propostas/${propostaId}/aplicar`, {
      confirmado: true,
    });
    expect(tentativa.status).toBe(409);
    expect(tentativa.errorMessage).toContain('não existe mais');

    const [linha] = await api.db
      .select({ status: schema.aiProposals.status, motivo: schema.aiProposals.motivo })
      .from(schema.aiProposals)
      .where(eq(schema.aiProposals.id, propostaId));
    expect(linha!.status).toBe('invalida');
    expect(linha!.motivo).toContain('nao existe mais');

    const tela = await empresa.client.get(INTEL());
    const ultima = (tela.body as { mensagens: Array<{ autor: string; corpo: string }> }).mensagens.at(-1);
    expect(ultima!.autor).toBe('sistema');
    expect(ultima!.corpo).toContain('Não apliquei');
  });
});

describe('isolamento e permissão', () => {
  it('a empresa vizinha não alcança a proposta: 404, não 403', async () => {
    proximaResposta = proposta('documento.editar', {
      moduleKey: 'contato',
      campos: { phone: '(11) 4002-8922' },
    });
    const criada = await pedir('Troque o telefone');
    const propostaId = (criada.body as { proposta: { id: string } }).proposta.id;

    const tentativa = await vizinha.client.post(
      `/api/tenants/${vizinha.tenantId}/inteligencia/propostas/${propostaId}/aplicar`,
      { confirmado: true },
    );
    expect(tentativa.status).toBe(404);

    /* E pelo caminho da outra empresa tambem nao: o vinculo e conferido antes. */
    const porFora = await vizinha.client.post(`${INTEL()}/propostas/${propostaId}/aplicar`, {
      confirmado: true,
    });
    expect([403, 404]).toContain(porFora.status);
    expect(await telefoneGravado()).toBe(TELEFONE_DO_CADASTRO);
  });

  it('quem só pode ler abre a tela e não consegue pedir alteração', async () => {
    const leitor = await convidar('viewer', 'leitor@construtoraorion.com.br');

    const tela = await leitor.get(INTEL());
    expect(tela.status, tela.errorMessage ?? '').toBe(200);
    expect((tela.body as { podeEscrever: boolean }).podeEscrever).toBe(false);
    expect((tela.body as { semPermissao: string }).semPermissao).toContain('não tem permissão');

    const tentativa = await leitor.post(`${INTEL()}/mensagens`, { texto: 'Troque o telefone' });
    expect(tentativa.status).toBe(403);
    expect(recebidos).toHaveLength(0);
  });
});

/** Convida alguem com o papel informado e devolve um cliente autenticado. */
async function convidar(role: 'admin' | 'editor' | 'viewer', email: string): Promise<TestClient> {
  const convite = await empresa.client.post(`${base()}/members/invite`, {
    email,
    role,
    name: `Membro ${role}`,
  });
  expect(convite.status, convite.errorMessage ?? '').toBe(201);

  const mensagem = [...api.outbox].reverse().find((m) => m.kind === 'invitation' && m.to === email);
  expect(mensagem).toBeDefined();

  const cliente = api.client();
  const aceito = await cliente.post('/api/auth/accept-invite', {
    token: extractToken(mensagem!.text),
    name: `Membro ${role}`,
    password: 'senhaSegura123!',
  });
  expect(aceito.status, aceito.errorMessage ?? '').toBe(200);
  return cliente;
}

describe('a fila de decisão tem teto', () => {
  it('com dez propostas pendentes, o provedor não é chamado', async () => {
    const [site] = await api.db
      .select({ id: schema.sites.id })
      .from(schema.sites)
      .where(eq(schema.sites.tenantId, empresa.tenantId));
    const [conversa] = await api.db
      .insert(schema.aiConversations)
      .values({ tenantId: empresa.tenantId, siteId: site!.id, titulo: 'fila' })
      .returning({ id: schema.aiConversations.id });

    for (let i = 0; i < 10; i += 1) {
      await api.db.insert(schema.aiProposals).values({
        tenantId: empresa.tenantId,
        siteId: site!.id,
        conversaId: conversa!.id,
        operacao: 'documento.editar',
        argumentos: { moduleKey: 'contato', campos: { phone: `(11) 0000-000${i}` } },
        resumo: 'Atualizar 1 campo de Contato.',
        previa: [{ campo: 'phone', rotulo: 'Telefone', de: '', para: `(11) 0000-000${i}` }],
        expiraEm: new Date(Date.now() + 600_000),
      });
    }

    const resposta = await pedir('Troque o telefone', conversa!.id);
    expect(resposta.status, resposta.errorMessage ?? '').toBe(200);
    expect(recebidos).toHaveLength(0);
    const mensagens = (resposta.body as { mensagens: Array<{ corpo: string }> }).mensagens;
    expect(mensagens[0]!.corpo).toContain('esperando a sua decisão');
  });

  it('proposta vencida não ocupa vaga na fila', async () => {
    const [site] = await api.db
      .select({ id: schema.sites.id })
      .from(schema.sites)
      .where(eq(schema.sites.tenantId, empresa.tenantId));
    const [conversa] = await api.db
      .insert(schema.aiConversations)
      .values({ tenantId: empresa.tenantId, siteId: site!.id, titulo: 'fila' })
      .returning({ id: schema.aiConversations.id });

    for (let i = 0; i < 12; i += 1) {
      await api.db.insert(schema.aiProposals).values({
        tenantId: empresa.tenantId,
        siteId: site!.id,
        conversaId: conversa!.id,
        operacao: 'documento.editar',
        argumentos: { moduleKey: 'contato', campos: { phone: '(11) 0000-0000' } },
        resumo: 'Atualizar 1 campo de Contato.',
        previa: [],
        expiraEm: new Date(Date.now() - 60_000),
      });
    }

    proximaResposta = JSON.stringify({ tipo: 'conversa', texto: 'Qual telefone você quer?' });
    const resposta = await pedir('Troque o telefone', conversa!.id);
    expect(resposta.status, resposta.errorMessage ?? '').toBe(200);
    expect(recebidos).toHaveLength(1);
  });
});

describe('o que o provedor recebe', () => {
  it('leva a estrutura do site e nenhum dado de cliente', async () => {
    /* Um interessado gravado: e justamente o que nao pode sair. */
    const site = await api.db
      .select({ id: schema.sites.id })
      .from(schema.sites)
      .where(eq(schema.sites.tenantId, empresa.tenantId));
    await api.db.insert(schema.leads).values({
      tenantId: empresa.tenantId,
      siteId: site[0]!.id,
      name: 'Joana Pereira',
      email: 'joana@exemplo.com.br',
      phone: '(11) 98888-7777',
      message: 'Quero um orçamento',
    });

    proximaResposta = JSON.stringify({ tipo: 'conversa', texto: 'Qual telefone você quer?' });
    await pedir('Troque o telefone');

    const entrada = recebidos[0]!.entrada;
    expect(entrada).toContain('moduleKey: contato');
    expect(entrada).toContain('<<<PEDIDO>>>');
    /* Nada de interessado, e-mail da empresa ou identificador. */
    expect(entrada).not.toContain('Joana');
    expect(entrada).not.toContain('joana@exemplo.com.br');
    expect(entrada).not.toContain(empresa.tenantId);
    expect(entrada).not.toContain(site[0]!.id);

    /*
      O e-mail de contato da empresa VAI, e tem de ir.

      Medido aqui para a escolha ficar explicita: ele e campo do documento de
      contato -- o mesmo que o site publica para qualquer visitante -- e sem
      ve-lo a Intelligence nao consegue propor "troque o e-mail de contato".
      O que nao vai e dado de terceiro (o interessado acima) e identificador.
    */
    expect(entrada).toContain('email — ');
  });
});
