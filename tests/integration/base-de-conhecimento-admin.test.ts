import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import { eq, schema } from '@codeca/database';
import { ARTIGOS_INICIAIS } from '@codeca/shared';
import {
  createTestApi,
  registerAccount,
  verifyEmail,
  type RegisteredAccount,
  type TestApi,
} from '../helpers/api.js';

/**
 * A base de conhecimento no painel mestre.
 *
 * Tres coisas sao testadas aqui, e nenhuma delas e "a tela abre":
 *
 * 1. **Quem nao e administrador da plataforma nao chega.** A base diz o que o
 *    assistente vai responder a TODAS as empresas; um cliente poder escrever
 *    nela seria pior que um vazamento de dados.
 * 2. **O indice acompanha o texto.** Editar o conteudo e deixar os trechos
 *    velhos faria o assistente responder a partir da versao anterior, sem
 *    nada na tela indicando isso.
 * 3. **A importacao nao duplica nem sobrescreve.** E a revisao humana que esta
 *    base precisa ter, e uma importacao que apaga revisao destruiria o
 *    trabalho de quem revisou.
 */

let api: TestApi;
let admin: RegisteredAccount;
let cliente: RegisteredAccount;

const BASE = '/api/platform/base-de-conhecimento';

const ARTIGO = {
  titulo: 'Como trocar a foto de capa do site',
  categoria: 'site' as const,
  conteudo: [
    '## Onde fica',
    '',
    'A foto de capa fica em **Site → Aparência**. Ela é a primeira imagem que aparece para quem abre o seu site.',
    '',
    '## Como trocar',
    '',
    'Clique em **Trocar imagem**, escolha o arquivo e salve. A imagem antiga continua na biblioteca.',
  ].join('\n'),
};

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

  cliente = await registerAccount(api, { email: 'dono@construtora.com.br', companyName: 'Construtora Alpha' });
  await verifyEmail(api, cliente);
});

describe('quem pode escrever na base', () => {
  it('recusa o cliente, mesmo sendo proprietário da própria empresa', async () => {
    for (const resposta of [
      await cliente.client.get(BASE),
      await cliente.client.post(BASE, ARTIGO),
    ]) {
      expect(resposta.status).toBe(403);
    }
  });

  it('recusa quem não está autenticado', async () => {
    const resposta = await api.client().get(BASE);
    expect([401, 403]).toContain(resposta.status);
  });
});

describe('criar um artigo', () => {
  it('deriva o endereço do título e recorta o texto em trechos', async () => {
    const criado = await admin.client.post(BASE, ARTIGO);
    expect(criado.status).toBe(201);
    expect(criado.body.slug).toBe('como-trocar-a-foto-de-capa-do-site');

    const detalhe = await admin.client.get(`${BASE}/${criado.body.id}`);
    expect(detalhe.status).toBe(200);
    expect(detalhe.body.publicado).toBe(false);
    expect(detalhe.body.trechos.length).toBeGreaterThanOrEqual(1);
    expect(detalhe.body.trechos.map((t: { tituloSecao: string }) => t.tituloSecao)).toContain('Onde fica');
  });

  it('entra como rascunho e por isso não responde nada ainda', async () => {
    await admin.client.post(BASE, ARTIGO);
    const r = await admin.client.get(
      `${BASE}/experimentar/consulta?pergunta=${encodeURIComponent('como troco a foto de capa')}`,
    );
    expect(r.status).toBe(200);
    expect(r.body.trechos).toEqual([]);
  });

  it('recusa um segundo artigo com o mesmo título', async () => {
    await admin.client.post(BASE, ARTIGO);
    const repetido = await admin.client.post(BASE, ARTIGO);
    expect(repetido.status).toBe(409);
  });
});

describe('editar um artigo', () => {
  it('reescreve o índice quando o texto muda', async () => {
    const criado = await admin.client.post(BASE, { ...ARTIGO, publicado: true });

    const antes = await admin.client.get(
      `${BASE}/experimentar/consulta?pergunta=${encodeURIComponent('onde troco a foto de capa')}`,
    );
    expect(antes.body.trechos.length).toBeGreaterThan(0);

    const patch = await admin.client.patch(`${BASE}/${criado.body.id}`, {
      conteudo: [
        '## Onde fica',
        '',
        'A capa agora fica em **Site → Banners**. Cada banner tem uma imagem e um link.',
      ].join('\n'),
    });
    expect(patch.status).toBe(204);

    // O texto velho nao responde mais: se respondesse, o assistente estaria
    // citando a tela errada para o cliente. O trecho procurado e uma frase que
    // SO existia na versao antiga.
    const depois = await admin.client.get(
      `${BASE}/experimentar/consulta?pergunta=${encodeURIComponent('trocar imagem aparência')}`,
    );
    expect(depois.body.trechos.every((t: { texto: string }) => !t.texto.includes('Trocar imagem'))).toBe(true);

    const banners = await admin.client.get(
      `${BASE}/experimentar/consulta?pergunta=${encodeURIComponent('banners')}`,
    );
    expect(banners.body.trechos.length).toBeGreaterThan(0);
  });

  it('não muda o endereço quando o título é corrigido', async () => {
    const criado = await admin.client.post(BASE, ARTIGO);
    await admin.client.patch(`${BASE}/${criado.body.id}`, { titulo: 'Como trocar a imagem de capa do site' });

    const detalhe = await admin.client.get(`${BASE}/${criado.body.id}`);
    expect(detalhe.body.titulo).toBe('Como trocar a imagem de capa do site');
    // O endereco e citado pelo assistente e pode estar num chamado: trocar
    // porque alguem corrigiu uma palavra quebraria essas referencias.
    expect(detalhe.body.slug).toBe('como-trocar-a-foto-de-capa-do-site');
  });

  it('publicar e despublicar não altera o texto nem os trechos', async () => {
    const criado = await admin.client.post(BASE, ARTIGO);
    const antes = await admin.client.get(`${BASE}/${criado.body.id}`);

    await admin.client.patch(`${BASE}/${criado.body.id}`, { publicado: true });
    const publicado = await admin.client.get(`${BASE}/${criado.body.id}`);
    expect(publicado.body.publicado).toBe(true);
    expect(publicado.body.trechos.map((t: { texto: string }) => t.texto)).toEqual(
      antes.body.trechos.map((t: { texto: string }) => t.texto),
    );

    await admin.client.patch(`${BASE}/${criado.body.id}`, { publicado: false });
    const rascunho = await admin.client.get(`${BASE}/${criado.body.id}`);
    expect(rascunho.body.publicado).toBe(false);
  });

  it('um PATCH que não fala de publicação não despublica o artigo', async () => {
    // O default do schema de criacao faria isso em silencio; e por isso que o
    // schema de edicao tem os campos opcionais de verdade.
    const criado = await admin.client.post(BASE, { ...ARTIGO, publicado: true });
    await admin.client.patch(`${BASE}/${criado.body.id}`, { categoria: 'conteudo' });

    const detalhe = await admin.client.get(`${BASE}/${criado.body.id}`);
    expect(detalhe.body.publicado).toBe(true);
    expect(detalhe.body.categoria).toBe('conteudo');
  });
});

describe('importar os artigos iniciais', () => {
  it('entram todos como rascunho, com a origem registrada', async () => {
    const resposta = await admin.client.post(`${BASE}/importar`, {});
    expect(resposta.status).toBe(200);
    expect(resposta.body.importados).toBe(ARTIGOS_INICIAIS.length);

    const lista = await admin.client.get(BASE);
    expect(lista.body.artigos).toHaveLength(ARTIGOS_INICIAIS.length);
    expect(lista.body.publicados).toBe(0);
    expect(lista.body.faltamImportar).toBe(0);
    expect(lista.body.artigos.every((a: { publicado: boolean }) => a.publicado === false)).toBe(true);
    expect(lista.body.artigos.every((a: { trechos: number }) => a.trechos >= 1)).toBe(true);
    expect(lista.body.artigos.every((a: { origem: string }) => a.origem !== '')).toBe(true);
  });

  it('rodar duas vezes não duplica nada', async () => {
    await admin.client.post(`${BASE}/importar`, {});
    const segunda = await admin.client.post(`${BASE}/importar`, {});
    expect(segunda.body.importados).toBe(0);
    expect(segunda.body.jaExistiam).toBe(ARTIGOS_INICIAIS.length);

    const lista = await admin.client.get(BASE);
    expect(lista.body.artigos).toHaveLength(ARTIGOS_INICIAIS.length);
  });

  it('não sobrescreve um artigo que alguém já editou', async () => {
    await admin.client.post(`${BASE}/importar`, {});
    const lista = await admin.client.get(BASE);
    const alvo = lista.body.artigos.find((a: { slug: string }) => a.slug === ARTIGOS_INICIAIS[0]!.slug);

    await admin.client.patch(`${BASE}/${alvo.id}`, { conteudo: '## Revisado\n\nTexto reescrito por quem revisou a base, e que a importação não pode apagar.' });
    await admin.client.post(`${BASE}/importar`, {});

    const detalhe = await admin.client.get(`${BASE}/${alvo.id}`);
    expect(detalhe.body.conteudo).toContain('Texto reescrito por quem revisou');
  });

  it('depois de importar e publicar, a base responde as perguntas do cliente', async () => {
    await admin.client.post(`${BASE}/importar`, {});
    const lista = await admin.client.get(BASE);
    for (const artigo of lista.body.artigos) {
      await admin.client.patch(`${BASE}/${artigo.id}`, { publicado: true });
    }

    const r = await admin.client.get(
      `${BASE}/experimentar/consulta?pergunta=${encodeURIComponent('como mudo o horario de atendimento')}`,
    );
    expect(r.body.trechos.length).toBeGreaterThan(0);
    expect(r.body.trechos.map((t: { artigoSlug: string }) => t.artigoSlug)).toContain('horario-de-atendimento');
  });
});

describe('filtros da lista', () => {
  it('filtra por situação, por categoria e por texto do título', async () => {
    await admin.client.post(`${BASE}/importar`, {});
    const lista = await admin.client.get(BASE);
    const um = lista.body.artigos[0];
    await admin.client.patch(`${BASE}/${um.id}`, { publicado: true });

    const publicados = await admin.client.get(`${BASE}?situacao=publicados`);
    expect(publicados.body.artigos).toHaveLength(1);

    const rascunhos = await admin.client.get(`${BASE}?situacao=rascunhos`);
    expect(rascunhos.body.artigos).toHaveLength(ARTIGOS_INICIAIS.length - 1);

    const porCategoria = await admin.client.get(`${BASE}?categoria=dominio`);
    expect(porCategoria.body.artigos.length).toBeGreaterThan(0);
    expect(porCategoria.body.artigos.every((a: { categoria: string }) => a.categoria === 'dominio')).toBe(true);

    const porTexto = await admin.client.get(`${BASE}?busca=horário`);
    expect(porTexto.body.artigos.length).toBeGreaterThan(0);

    // O filtro esconde artigos, mas a oferta de importacao olha o banco
    // inteiro: contar so o que esta na lista ofereceria importar o que ja
    // esta la.
    expect(porTexto.body.faltamImportar).toBe(0);
  });
});
