import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import { eq, schema } from '@codeca/database';
import {
  createTestApi,
  registerAccount,
  verifyEmail,
  type RegisteredAccount,
  type TestApi,
} from '../helpers/api.js';

/**
 * O historico de conteudo, de ponta a ponta.
 *
 * O que estes testes protegem nao e "a tabela recebe linha". E a promessa que
 * a tela faz ao cliente: **editei, quero de volta como estava**. Por isso o
 * teste central edita, le o historico e restaura, conferindo o valor no fim.
 *
 * A outra metade e o que nao pode acontecer: historico de uma empresa
 * alcancado por outra, restauracao sem confirmacao, e versao gravada onde a
 * especificacao diz que nao deve haver.
 */

let api: TestApi;
let empresa: RegisteredAccount;
let vizinha: RegisteredAccount;

beforeAll(async () => {
  api = await createTestApi();
});
afterAll(async () => {
  await api.close();
});

beforeEach(async () => {
  await api.reset();
  empresa = await registerAccount(api, {
    email: 'contato@imobiliariaaurora.com.br',
    companyName: 'Imobiliária Aurora',
  });
  await verifyEmail(api, empresa);
  vizinha = await registerAccount(api, {
    email: 'contato@vizinha.com.br',
    companyName: 'Vizinha',
  });
  await verifyEmail(api, vizinha);
});

const base = () => `/api/tenants/${empresa.tenantId}`;

async function criarImovel(titulo = 'Apartamento Jardim das Acácias') {
  const r = await empresa.client.post(`${base()}/properties`, {
    title: titulo,
    type: 'apartamento',
    purpose: 'venda',
    publicationStatus: 'published',
  });
  expect(r.status, r.errorMessage ?? '').toBe(201);
  return r.body.property.id as string;
}

describe('editar, ver o historico e voltar', () => {
  it('a promessa inteira: o titulo de antes volta', async () => {
    const id = await criarImovel('Título original');

    const editado = await empresa.client.patch(`${base()}/properties/${id}`, {
      title: 'Título novo, digitado por engano',
    });
    expect(editado.status, editado.errorMessage ?? '').toBe(200);

    // O historico tem a versao com o estado ANTERIOR.
    const historico = await empresa.client.get(`${base()}/historico/property/${id}`);
    expect(historico.status, historico.errorMessage ?? '').toBe(200);
    expect(historico.body.items).toHaveLength(1);
    const versao = historico.body.items[0];
    // A tela mostra o que mudou, sem o cliente ter de comparar quarenta campos.
    expect(versao.camposAlterados).toContain('title');
    expect(versao.autor).toBe(empresa.email);
    expect(versao.origem).toBe('painel');

    // E o instantaneo guarda o valor de antes.
    const lida = await empresa.client.get(`${base()}/historico/versao/${versao.id}`);
    expect(lida.body.versao.instantaneo.title).toBe('Título original');

    // Voltar.
    const restaurado = await empresa.client.post(
      `${base()}/historico/versao/${versao.id}/restaurar`,
      { confirmado: true },
    );
    expect(restaurado.status, restaurado.errorMessage ?? '').toBe(200);
    expect(restaurado.body.camposRestaurados).toContain('title');

    const agora = await empresa.client.get(`${base()}/properties/${id}`);
    expect(agora.body.property.title).toBe('Título original');
  });

  it('restaurar e desfazivel: a restauracao gera versao propria', async () => {
    const id = await criarImovel('Primeiro');
    await empresa.client.patch(`${base()}/properties/${id}`, { title: 'Segundo' });

    const historico = await empresa.client.get(`${base()}/historico/property/${id}`);
    const versaoDoPrimeiro = historico.body.items[0].id as string;

    const voltou = await empresa.client.post(
      `${base()}/historico/versao/${versaoDoPrimeiro}/restaurar`,
      { confirmado: true },
    );
    expect(voltou.status, voltou.errorMessage ?? '').toBe(200);

    /*
      Agora ha DUAS versoes: a da edicao e a da restauracao. A segunda guarda
      "Segundo" -- o estado imediatamente antes de voltar --, entao quem
      restaurou por engano volta ao que tinha.
    */
    const depois = await empresa.client.get(`${base()}/historico/property/${id}`);
    expect(depois.body.items).toHaveLength(2);
    const daRestauracao = depois.body.items[0];
    expect(daRestauracao.origem).toBe('restauracao');

    const lida = await empresa.client.get(`${base()}/historico/versao/${daRestauracao.id}`);
    expect(lida.body.versao.instantaneo.title).toBe('Segundo');

    // E desfazer o desfazer funciona.
    await empresa.client.post(`${base()}/historico/versao/${daRestauracao.id}/restaurar`, {
      confirmado: true,
    });
    const final = await empresa.client.get(`${base()}/properties/${id}`);
    expect(final.body.property.title).toBe('Segundo');
  });

  it('a exclusao guarda a linha INTEIRA, porque e a unica copia', async () => {
    const id = await criarImovel('Vai ser apagado');
    const apagado = await empresa.client.delete(`${base()}/properties/${id}`);
    expect(apagado.status, apagado.errorMessage ?? '').toBe(204);

    const historico = await empresa.client.get(`${base()}/historico/property/${id}`);
    expect(historico.body.items).toHaveLength(1);

    const lida = await empresa.client.get(`${base()}/historico/versao/${historico.body.items[0].id}`);
    const instantaneo = lida.body.versao.instantaneo;
    // Nao e um recorte de quatro colunas: o registro todo esta ali.
    expect(instantaneo.title).toBe('Vai ser apagado');
    expect(instantaneo).toHaveProperty('purpose');
    expect(instantaneo).toHaveProperty('publicationStatus');
    // Identidade nao entra: restaurar nao deve devolver o id de outro.
    expect(instantaneo).not.toHaveProperty('id');
    expect(instantaneo).not.toHaveProperty('tenantId');
  });

  it('restaurar registro apagado e recusado, com o motivo', async () => {
    const id = await criarImovel('Apagado');
    await empresa.client.delete(`${base()}/properties/${id}`);

    const historico = await empresa.client.get(`${base()}/historico/property/${id}`);
    const r = await empresa.client.post(
      `${base()}/historico/versao/${historico.body.items[0].id}/restaurar`,
      { confirmado: true },
    );
    /*
      Desfazer exclusao consumiria vaga de conteudo, e uma re-criacao que
      ignorasse o teto do plano seria defeito de cobranca. E capacidade
      propria, nao efeito colateral desta rota -- e a resposta diz isso.
    */
    expect(r.status).toBe(404);
    expect(r.errorMessage).toContain('Desfazer exclusão');
  });
});

describe('o que o servidor recusa', () => {
  it('restaurar SEM confirmacao e recusado pelo schema', async () => {
    const id = await criarImovel();
    await empresa.client.patch(`${base()}/properties/${id}`, { title: 'Outro' });
    const historico = await empresa.client.get(`${base()}/historico/property/${id}`);
    const versaoId = historico.body.items[0].id as string;

    // Tela nao e lugar de garantia: quem recusa e o schema.
    expect((await empresa.client.post(`${base()}/historico/versao/${versaoId}/restaurar`, {})).status)
      .toBe(422);
    expect(
      (
        await empresa.client.post(`${base()}/historico/versao/${versaoId}/restaurar`, {
          confirmado: false,
        })
      ).status,
    ).toBe(422);
  });

  it('o historico de uma empresa nao alcanca a outra', async () => {
    const id = await criarImovel();
    await empresa.client.patch(`${base()}/properties/${id}`, { title: 'Editado' });
    const historico = await empresa.client.get(`${base()}/historico/property/${id}`);
    const versaoId = historico.body.items[0].id as string;

    // Pela rota da propria empresa, com o id da outra: nada.
    const daVizinha = await vizinha.client.get(
      `/api/tenants/${vizinha.tenantId}/historico/property/${id}`,
    );
    expect(daVizinha.body.items).toHaveLength(0);

    // Lendo a versao da outra: 404.
    expect(
      (await vizinha.client.get(`/api/tenants/${vizinha.tenantId}/historico/versao/${versaoId}`))
        .status,
    ).toBe(404);

    // E restaurando a versao da outra: 404 tambem.
    expect(
      (
        await vizinha.client.post(
          `/api/tenants/${vizinha.tenantId}/historico/versao/${versaoId}/restaurar`,
          { confirmado: true },
        )
      ).status,
    ).toBe(404);

    // Atravessando a rota: 404, como em todo o projeto.
    expect((await vizinha.client.get(`${base()}/historico/property/${id}`)).status).toBe(404);
  });

  it('tipo de entidade que nao existe e recusado', async () => {
    const r = await empresa.client.get(`${base()}/historico/inventado/alguma-coisa`);
    /*
      404, e nao 422: `parseParams` e a convencao do projeto, e parametro de
      ENDERECO invalido significa "isso nao existe", nao "corrija o
      formulario". A primeira versao deste teste esperava 422 -- a expectativa
      estava errada, nao a rota.
    */
    expect(r.status).toBe(404);
    expect(r.errorMessage).toBe('Endereço inválido.');
  });
});

describe('retencao e ruido', () => {
  it('reordenar NAO gera versao', async () => {
    const a = await criarImovel('Primeiro');
    const b = await criarImovel('Segundo');

    const r = await empresa.client.post(`${base()}/properties/reorder`, { ids: [b, a] });
    expect(r.status, r.errorMessage ?? '').toBe(200);

    /*
      Arrastar N itens criaria N versoes e expulsaria as edicoes de texto da
      janela de vinte -- o cliente perderia o que de fato quer desfazer.
    */
    expect((await empresa.client.get(`${base()}/historico/property/${a}`)).body.items)
      .toHaveLength(0);
    expect((await empresa.client.get(`${base()}/historico/property/${b}`)).body.items)
      .toHaveLength(0);
  });

  it('guarda no maximo 20 versoes por registro, descartando as mais velhas', async () => {
    const id = await criarImovel('Versão zero do anúncio');

    for (let i = 1; i <= 23; i += 1) {
      const r = await empresa.client.patch(`${base()}/properties/${id}`, { title: `Versão ${i} do anúncio` });
      expect(r.status, r.errorMessage ?? '').toBe(200);
    }

    const linhas = await api.db
      .select({ id: schema.contentVersions.id })
      .from(schema.contentVersions)
      .where(eq(schema.contentVersions.entityId, id));
    expect(linhas).toHaveLength(20);

    // As que ficaram sao as mais NOVAS: a mais recente guarda "v22".
    const historico = await empresa.client.get(`${base()}/historico/property/${id}`);
    expect(historico.body.maxVersoes).toBe(20);
    const maisNova = await empresa.client.get(
      `${base()}/historico/versao/${historico.body.items[0].id}`,
    );
    expect(maisNova.body.versao.instantaneo.title).toBe('Versão 22 do anúncio');
  });

  it('o campo `updatedAt` nao aparece como alterado', async () => {
    const id = await criarImovel();
    await empresa.client.patch(`${base()}/properties/${id}`, { title: 'Novo' });

    const historico = await empresa.client.get(`${base()}/historico/property/${id}`);
    /*
      `proximo` e o que o CLIENTE enviou, nao o objeto derivado. Com o
      derivado, "updatedAt" apareceria em toda edicao e a tela diria algo que
      nao interessa a ninguem.
    */
    expect(historico.body.items[0].camposAlterados).not.toContain('updatedAt');
    expect(historico.body.items[0].camposAlterados).toEqual(['title']);
  });
});

/**
 * Os documentos: a lacuna que a varredura nao via.
 *
 * `/painel/institucional` e `/painel/contato` gravam por `upsert`
 * (`insert ... onConflictDoUpdate`), e a varredura de cobertura so olhava
 * `.update()` e `.delete()`. Resultado: o conteudo mais sensivel do painel --
 * endereco, telefone, textos da empresa -- podia ser sobrescrito sem historico.
 *
 * Foi encontrado ao fiar a tela, e nao por revisao. Estes testes existem para a
 * lacuna nao voltar pelo mesmo caminho: a varredura agora acusa `upsert`, e
 * aqui se confere que a versao de fato aparece e de fato restaura.
 */
describe('historico dos documentos do site', () => {
  const institucional = () => `${base()}/modules/institucional/document`;

  it('a primeira gravacao nao gera versao, a segunda gera', async () => {
    const primeira = await empresa.client.put(institucional(), {
      companyName: 'Imobiliária Aurora',
      history: 'Texto original sobre a empresa.',
    });
    expect(primeira.status, primeira.errorMessage ?? '').toBe(200);

    const documento = await empresa.client.get(institucional());
    const id = documento.body.id as string;
    expect(id, 'a leitura precisa devolver o id para a tela pedir o historico').toBeTruthy();

    /*
      Criar nao gera versao: nao havia estado anterior para guardar. A primeira
      gravacao pode ter criado a linha ou sobrescrito a que o cadastro deixou,
      entao o que se afirma aqui e o que importa -- depois da SEGUNDA gravacao
      existe a versao com o texto de antes.
    */
    const antes = (await empresa.client.get(`${base()}/historico/content_document/${id}`)).body
      .items.length as number;

    const segunda = await empresa.client.put(institucional(), {
      companyName: 'Imobiliária Aurora',
      history: 'Texto novo, digitado por engano.',
    });
    expect(segunda.status, segunda.errorMessage ?? '').toBe(200);

    const historico = await empresa.client.get(`${base()}/historico/content_document/${id}`);
    expect(historico.body.items.length).toBe(antes + 1);
    expect(historico.body.items[0].camposAlterados).toContain('history');
    expect(historico.body.items[0].autor).toBe(empresa.email);
  });

  it('o texto do institucional volta ao que era', async () => {
    await empresa.client.put(institucional(), {
      companyName: 'Imobiliária Aurora',
      history: 'Atendemos a região desde 1998.',
    });
    await empresa.client.put(institucional(), {
      companyName: 'Imobiliária Aurora',
      history: 'Apagado por engano.',
    });

    const id = (await empresa.client.get(institucional())).body.id as string;
    const historico = await empresa.client.get(`${base()}/historico/content_document/${id}`);
    const versao = historico.body.items[0];

    const lida = await empresa.client.get(`${base()}/historico/versao/${versao.id}`);
    // O instantaneo do documento guarda `data` inteiro, nao um campo recortado.
    expect((lida.body.versao.instantaneo.data as Record<string, unknown>).history).toBe(
      'Atendemos a região desde 1998.',
    );

    const restaurado = await empresa.client.post(
      `${base()}/historico/versao/${versao.id}/restaurar`,
      { confirmado: true },
    );
    expect(restaurado.status, restaurado.errorMessage ?? '').toBe(200);

    const agora = await empresa.client.get(institucional());
    expect(agora.body.data.history).toBe('Atendemos a região desde 1998.');
  });

  it('o telefone do contato volta ao que era', async () => {
    const contato = () => `${base()}/modules/contato/document`;
    await empresa.client.put(contato(), { phone: '(19) 3333-1000' });
    await empresa.client.put(contato(), { phone: '(19) 3333-9999' });

    const id = (await empresa.client.get(contato())).body.id as string;
    const historico = await empresa.client.get(`${base()}/historico/content_document/${id}`);
    const versao = historico.body.items.find((v: { camposAlterados: string[] }) =>
      v.camposAlterados.includes('phone'),
    );
    expect(versao, 'a troca de telefone precisa aparecer no historico').toBeTruthy();

    await empresa.client.post(`${base()}/historico/versao/${versao.id}/restaurar`, {
      confirmado: true,
    });
    expect((await empresa.client.get(contato())).body.data.phone).toBe('(19) 3333-1000');
  });
});
