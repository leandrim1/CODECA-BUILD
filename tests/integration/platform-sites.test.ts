import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import { eq, schema } from '@codeca/database';
import {
  createTestApi,
  registerAccount,
  type RegisteredAccount,
  type TestApi,
} from '../helpers/api.js';

/**
 * Configuracao de um site pelo painel mestre.
 *
 * Os modulos e as chaves tem testes proprios; aqui ficam as chamadas que a
 * tela de configuracao faz ao redor delas -- ler o projeto, corrigir
 * identidade e situacao, e conferir as origens ja autorizadas. O criterio: a
 * nota interna existe para a CODECA IA e nenhum caminho do cliente pode
 * devolve-la, e um usuario comum nao le nem escreve a configuracao de site
 * nenhum, inclusive do proprio.
 */

let api: TestApi;
let admin: RegisteredAccount;
let empresa: RegisteredAccount;

beforeAll(async () => {
  api = await createTestApi();
});

afterAll(async () => {
  await api.close();
});

beforeEach(async () => {
  await api.reset();
  admin = await registerAccount(api, { email: 'admin@codeca.test', companyName: 'Plataforma' });
  await api.db
    .update(schema.users)
    .set({ platformRole: 'platform_admin' })
    .where(eq(schema.users.id, admin.userId));

  empresa = await registerAccount(api, {
    email: 'contato@horizonte.com.br',
    companyName: 'Construtora Horizonte',
  });
});

describe('leitura do site no painel mestre', () => {
  it('devolve o projeto com os modulos, como a tela carrega', async () => {
    const response = await admin.client.get(`/api/platform/sites/${empresa.siteId}`);

    expect(response.status, response.errorMessage ?? '').toBe(200);
    expect(response.body.site.id).toBe(empresa.siteId);
    expect(response.body.site.tenantId).toBe(empresa.tenantId);
    expect(response.body.site.isPrimary).toBe(true);
    // Um site recem-criado comeca em rascunho: quem o coloca no ar e a CODECA
    // IA, depois de integrar.
    expect(response.body.site.status).toBe('draft');
    expect(Array.isArray(response.body.modules)).toBe(true);
    expect(response.body.modules.length).toBeGreaterThan(0);
  });

  it('a lista traz a empresa dona de cada site', async () => {
    const response = await admin.client.get('/api/platform/sites');

    expect(response.status, response.errorMessage ?? '').toBe(200);
    const site = response.body.items.find((item: { id: string }) => item.id === empresa.siteId);
    expect(site).toBeDefined();
    expect(site.tenantName).toBe('Construtora Horizonte');
  });

  it('recusa um site que nao existe em vez de responder vazio', async () => {
    const response = await admin.client.get(
      '/api/platform/sites/00000000-0000-4000-8000-000000000000',
    );

    expect(response.status).toBe(404);
  });
});

describe('a lista paginada de sites', () => {
  /*
    A lista devolvia TODOS os sites, sem limite. Com 50 clientes ninguém nota;
    com 5 mil, a porta do painel mestre fica inutilizável -- e é a tela em que
    as etapas de agência e de receita constroem.
  */
  /*
    Os sites entram DIRETO no banco, e nao por cadastro.

    A primeira versao chamava `registerAccount` 24 vezes e levou 429: o limite
    de tentativas de cadastro -- protecao do proprio produto -- barrou o
    teste. Barrar era o comportamento certo, e insistir contra ele mediria o
    limitador, nao a paginacao. O que esta rota le e a tabela de sites com o
    JOIN de empresas, e isso se monta inserindo linhas.
  */
  async function maisSites(quantos: number) {
    await api.db.insert(schema.sites).values(
      Array.from({ length: quantos }, (_, i) => ({
        tenantId: empresa.tenantId,
        name: `Site Secundário ${i + 1}`,
        slug: `site-secundario-${i + 1}`,
        status: 'active' as const,
        isPrimary: false,
      })),
    );
  }

  it('devolve uma página por vez, com o total certo', async () => {
    await maisSites(24);

    const primeira = await admin.client.get('/api/platform/sites');
    expect(primeira.status, primeira.errorMessage ?? '').toBe(200);
    // 2 do beforeEach (Plataforma e Horizonte) + 24 = 26.
    expect(primeira.body.total).toBe(26);
    expect(primeira.body.items).toHaveLength(20);
    expect(primeira.body.totalPages).toBe(2);

    const segunda = await admin.client.get('/api/platform/sites?page=2');
    expect(segunda.body.items).toHaveLength(6);

    // Nenhum site aparece nas duas páginas.
    const ids = new Set(primeira.body.items.map((s: { id: string }) => s.id));
    for (const s of segunda.body.items) expect(ids.has(s.id)).toBe(false);
  });

  it('a busca casa com o nome da EMPRESA, não só com o do site', async () => {
    const r = await admin.client.get('/api/platform/sites?busca=Horizonte');
    expect(r.status, r.errorMessage ?? '').toBe(200);
    expect(r.body.items).toHaveLength(1);
    expect(r.body.items[0].tenantName).toBe('Construtora Horizonte');
  });

  it('o total da busca corresponde à lista da busca', async () => {
    /*
      O DEFEITO QUE ESTE TESTE EXISTE PARA PEGAR.

      A contagem é uma consulta separada da listagem. Se ela não repetir os
      mesmos JOINs e o mesmo filtro, o rodapé diz "26 registros" enquanto a
      tabela mostra 1 -- esta plataforma já teve exatamente isso na fila de
      chamados. O filtro aqui toca `tenants.displayName`, que só existe no
      JOIN.
    */
    await maisSites(3);
    const r = await admin.client.get('/api/platform/sites?busca=Horizonte');
    expect(r.body.total).toBe(r.body.items.length);

    const vazia = await admin.client.get('/api/platform/sites?busca=nao-existe-nada-assim');
    expect(vazia.body.total).toBe(0);
    expect(vazia.body.items).toHaveLength(0);
    expect(vazia.body.totalPages).toBe(1);
  });

  it('o cliente não alcança a lista da plataforma', async () => {
    expect((await empresa.client.get('/api/platform/sites')).status).toBe(403);
  });
});

describe('identidade e situacao do site', () => {
  it('grava nome, situacao e nota interna', async () => {
    const response = await admin.client.patch(`/api/platform/sites/${empresa.siteId}`, {
      name: 'Horizonte - institucional',
      status: 'active',
      internalNotes: 'Projeto em React, deploy no Vercel do cliente.',
    });

    expect(response.status, response.errorMessage ?? '').toBe(200);
    expect(response.body.site.name).toBe('Horizonte - institucional');
    expect(response.body.site.status).toBe('active');
    expect(response.body.site.internalNotes).toContain('React');

    const [linha] = await api.db
      .select({ name: schema.sites.name, status: schema.sites.status })
      .from(schema.sites)
      .where(eq(schema.sites.id, empresa.siteId));
    expect(linha?.name).toBe('Horizonte - institucional');
    expect(linha?.status).toBe('active');
  });

  it('nao aceita uma situacao inventada', async () => {
    const response = await admin.client.patch(`/api/platform/sites/${empresa.siteId}`, {
      name: 'Horizonte',
      status: 'no-ar-talvez',
      internalNotes: '',
    });

    expect(response.status).toBe(422);
  });

  it('suspender o site nao apaga o conteudo da empresa', async () => {
    const [antes] = await api.db
      .select({ id: schema.contentDocuments.id })
      .from(schema.contentDocuments)
      .where(eq(schema.contentDocuments.siteId, empresa.siteId));
    expect(antes).toBeDefined();

    const response = await admin.client.patch(`/api/platform/sites/${empresa.siteId}`, {
      name: 'Construtora Horizonte',
      status: 'suspended',
      internalNotes: 'inadimplente',
    });
    expect(response.status, response.errorMessage ?? '').toBe(200);

    const depois = await api.db
      .select({ id: schema.contentDocuments.id })
      .from(schema.contentDocuments)
      .where(eq(schema.contentDocuments.siteId, empresa.siteId));
    expect(depois.length).toBeGreaterThan(0);
  });
});

describe('origens autorizadas', () => {
  it('a lista devolve o que foi gravado, na forma normalizada', async () => {
    const gravacao = await admin.client.put(`/api/platform/sites/${empresa.siteId}/origins`, {
      origins: [
        { origin: 'https://Horizonte.com.br:443/', note: 'producao' },
        { origin: 'http://localhost:5173', note: 'desenvolvimento' },
      ],
    });
    expect(gravacao.status, gravacao.errorMessage ?? '').toBe(200);

    const leitura = await admin.client.get(`/api/platform/sites/${empresa.siteId}/origins`);
    expect(leitura.status, leitura.errorMessage ?? '').toBe(200);

    const origens = leitura.body.items.map((item: { origin: string }) => item.origin);
    // A porta padrao e o caminho saem, e o host perde a caixa alta: a
    // comparacao em tempo de requisicao e exata.
    expect(origens).toContain('https://horizonte.com.br');
    expect(origens).toContain('http://localhost:5173');
    expect(leitura.body.items).toHaveLength(2);
  });

  it('gravar de novo substitui a lista inteira', async () => {
    await admin.client.put(`/api/platform/sites/${empresa.siteId}/origins`, {
      origins: [{ origin: 'https://antiga.com.br', note: '' }],
    });
    await admin.client.put(`/api/platform/sites/${empresa.siteId}/origins`, {
      origins: [{ origin: 'https://nova.com.br', note: '' }],
    });

    const leitura = await admin.client.get(`/api/platform/sites/${empresa.siteId}/origins`);
    const origens = leitura.body.items.map((item: { origin: string }) => item.origin);
    expect(origens).toEqual(['https://nova.com.br']);
  });
});

describe('quem pode configurar', () => {
  it('o usuario da empresa nao le a configuracao do proprio site', async () => {
    const response = await empresa.client.get(`/api/platform/sites/${empresa.siteId}`);

    expect(response.status).toBe(403);
  });

  it('o usuario da empresa nao altera a situacao do proprio site', async () => {
    const response = await empresa.client.patch(`/api/platform/sites/${empresa.siteId}`, {
      name: 'Construtora Horizonte',
      status: 'active',
      internalNotes: '',
    });

    expect(response.status).toBe(403);

    const [linha] = await api.db
      .select({ status: schema.sites.status })
      .from(schema.sites)
      .where(eq(schema.sites.id, empresa.siteId));
    expect(linha?.status).toBe('draft');
  });

  it('o visitante sem sessao nao enxerga a lista de sites', async () => {
    const response = await api.client().get('/api/platform/sites');

    expect(response.status).toBe(401);
  });
});
