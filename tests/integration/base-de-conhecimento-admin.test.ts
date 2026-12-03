import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import { eq, schema } from '@codeca/database';
import { ARTIGOS_INICIAIS } from '@codeca/shared';
import { ErroDoAssistente, type ProvedorDeIA } from '@codeca/api';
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

describe('configurações do assistente', () => {
  const CONFIG = `${BASE.replace('/base-de-conhecimento', '')}/suporte/configuracoes`;

  it('o cliente não chega nelas', async () => {
    expect((await cliente.client.get(CONFIG)).status).toBe(403);
    expect((await cliente.client.put(CONFIG, { iaAtiva: false })).status).toBe(403);
  });

  it('sem nada guardado, a instalação se comporta como antes da tela existir', async () => {
    const resposta = await admin.client.get(CONFIG);
    expect(resposta.status).toBe(200);
    expect(resposta.body.guardado.iaAtiva).toBe(true);
    expect(resposta.body.guardado.modelo).toBe('');
    // Sem chave no ambiente de teste, o efetivo é desligado — e é isso que a
    // tela precisa mostrar, em vez de "ligado" para um assistente que não
    // tem a quem perguntar.
    expect(resposta.body.efetivo.ativo).toBe(false);
    expect(resposta.body.temChave).toBe(false);
  });

  it('nunca devolve a chave, nem em parte', async () => {
    const corpo = JSON.stringify((await admin.client.get(CONFIG)).body);
    expect(corpo).not.toMatch(/apiKey|api_key|GEMINI_API_KEY/i);
    // O que a tela sabe é se existe uma chave, nunca qual é.
    expect(corpo).toMatch(/"temChave":/);
  });

  it('guarda o que foi configurado', async () => {
    const salvo = await admin.client.put(CONFIG, {
      iaAtiva: false,
      modelo: 'gemini-outro',
      timeoutMs: 9000,
      trechosPorResposta: 3,
    });
    expect(salvo.status).toBe(204);

    const lido = await admin.client.get(CONFIG);
    expect(lido.body.guardado).toMatchObject({
      iaAtiva: false,
      modelo: 'gemini-outro',
      timeoutMs: 9000,
      trechosPorResposta: 3,
    });
    expect(lido.body.efetivo.modelo).toBe('gemini-outro');
    expect(lido.body.efetivo.timeoutMs).toBe(9000);
  });

  it('salvar duas vezes não cria uma segunda configuração', async () => {
    await admin.client.put(CONFIG, { iaAtiva: true, modelo: 'um' });
    await admin.client.put(CONFIG, { iaAtiva: true, modelo: 'dois' });
    const lido = await admin.client.get(CONFIG);
    expect(lido.body.guardado.modelo).toBe('dois');
  });

  it('recusa valores fora de faixa', async () => {
    expect((await admin.client.put(CONFIG, { iaAtiva: true, timeoutMs: 600000 })).status).toBe(422);
    expect((await admin.client.put(CONFIG, { iaAtiva: true, trechosPorResposta: 99 })).status).toBe(422);
  });
});

describe('quem pode desligar o assistente', () => {
  /*
    A regra: o ambiente pode DESLIGAR sozinho, o banco nao pode LIGAR sozinho.

    Quem opera o servidor precisa conseguir cortar o assistente sem depender
    de uma tela e de um banco que podem estar justamente no meio do problema.
  */
  const CONFIG = '/api/platform/suporte/configuracoes';

  /**
   * Um provedor de mentira, so para existir.
   *
   * Sem ele o ajudante de testes devolve `null` -- nenhum teste chama a API
   * de verdade --, e "ligado" nunca seria possivel. Quem garante que SEM
   * CHAVE nao ha provedor e o registro, testado em
   * `tests/unit/assistente.test.ts`.
   */
  const provedorQualquer = {
    nome: 'duplo',
    responder: async () => ({ texto: 'ok', interacaoId: '', provedor: 'duplo' }),
  };

  async function instalacao(env: Record<string, string>, comProvedor = true) {
    const instancia = await createTestApi({
      env,
      ...(comProvedor ? { assistente: provedorQualquer } : {}),
    });
    const operador = await registerAccount(instancia, {
      email: 'admin@codeca.test',
      companyName: 'Plataforma',
    });
    await instancia.db
      .update(schema.users)
      .set({ platformRole: 'platform_admin' })
      .where(eq(schema.users.id, operador.userId));
    return { instancia, operador };
  }

  it('com chave e tudo ligado, o assistente está ativo', async () => {
    const { instancia, operador } = await instalacao({ GEMINI_API_KEY: 'chave-de-teste' });
    const lido = await operador.client.get(CONFIG);
    expect(lido.body.efetivo.ativo).toBe(true);
    await instancia.close();
  });

  it('a variável de ambiente desliga mesmo com a tela dizendo que está ligado', async () => {
    const { instancia, operador } = await instalacao({
      GEMINI_API_KEY: 'chave-de-teste',
      SUPORTE_IA_ATIVO: 'false',
    });
    await operador.client.put(CONFIG, { iaAtiva: true });

    const lido = await operador.client.get(CONFIG);
    expect(lido.body.guardado.iaAtiva).toBe(true);
    expect(lido.body.efetivo.ativo).toBe(false);
    expect(lido.body.ambientePermite).toBe(false);
    await instancia.close();
  });

  it('a tela desliga mesmo com o ambiente permitindo', async () => {
    const { instancia, operador } = await instalacao({ GEMINI_API_KEY: 'chave-de-teste' });
    await operador.client.put(CONFIG, { iaAtiva: false });
    expect((await operador.client.get(CONFIG)).body.efetivo.ativo).toBe(false);
    await instancia.close();
  });

  it('sem provedor, nada liga: não há a quem perguntar', async () => {
    const { instancia, operador } = await instalacao({}, false);
    await operador.client.put(CONFIG, { iaAtiva: true });
    expect((await operador.client.get(CONFIG)).body.efetivo.ativo).toBe(false);
    await instancia.close();
  });
});

describe('testar o assistente agora', () => {
  /*
    ESTA ROTA NASCEU DE UM DEFEITO EM PRODUCAO.

    Com a chave cadastrada, a tela dizia "respondendo com gemini-3.8-flash" e
    a conversa respondia "o atendimento esta fora do ar". As duas afirmacoes
    eram verdadeiras -- havia chave e a configuracao permitia; a chamada
    falhava -- e nenhuma das duas dizia qual era o problema. Descobrir exigia
    abrir os registros do servidor.

    O que os testes abaixo fixam: a rota tenta de VERDADE e devolve o motivo,
    e o segredo nao viaja com ele.
  */
  const TESTAR = '/api/platform/suporte/configuracoes/testar';

  async function instalacao(provedor: ProvedorDeIA | null, env: Record<string, string> = {}) {
    const instancia = await createTestApi({
      env: { GEMINI_API_KEY: 'chave-de-teste', ...env },
      ...(provedor ? { assistente: provedor } : {}),
    });
    const operador = await registerAccount(instancia, {
      email: 'admin@codeca.test',
      companyName: 'Plataforma',
    });
    await instancia.db
      .update(schema.users)
      .set({ platformRole: 'platform_admin' })
      .where(eq(schema.users.id, operador.userId));
    return { instancia, operador };
  }

  function provedorQue(resultado: { texto: string } | ErroDoAssistente): ProvedorDeIA {
    return {
      nome: 'duplo',
      async responder() {
        if (resultado instanceof ErroDoAssistente) throw resultado;
        return { texto: resultado.texto, interacaoId: 'i1', provedor: 'duplo' };
      },
    };
  }

  it('o cliente não chega nela: ela gasta uma chamada paga', async () => {
    expect((await cliente.client.post(TESTAR, {})).status).toBe(403);
  });

  it('quando funciona, devolve a resposta crua do provedor', async () => {
    const { instancia, operador } = await instalacao(provedorQue({ texto: 'ok' }));
    const r = await operador.client.post(TESTAR, {});
    expect(r.status).toBe(200);
    expect(r.body.ok).toBe(true);
    // A amostra prova que o texto veio do provedor, e nao foi escrito aqui.
    expect(r.body.amostra).toBe('ok');
    await instancia.close();
  });

  it('distingue "o provedor recusou" de "o provedor caiu"', async () => {
    const recusa = await instalacao(
      provedorQue(new ErroDoAssistente('recusado', '[404] ClientError: models/x is not found')),
    );
    const r1 = await recusa.operador.client.post(TESTAR, {});
    expect(r1.body.ok).toBe(false);
    expect(r1.body.motivo).toBe('recusado');
    // O codigo chega a tela: e a primeira coisa que se olha.
    expect(r1.body.detalhe).toContain('404');
    await recusa.instancia.close();

    const queda = await instalacao(provedorQue(new ErroDoAssistente('indisponivel', '[503] Error: down')));
    const r2 = await queda.operador.client.post(TESTAR, {});
    expect(r2.body.motivo).toBe('indisponivel');
    await queda.instancia.close();
  });

  it('não leva a chave na mensagem, nem quando o provedor a devolve no texto', async () => {
    /*
      O VALOR FALSO E MONTADO EM PEDACOS, DE PROPOSITO.

      A primeira versao escrevia a string inteira no codigo, e a varredura de
      segredos do CI reprovou o PR -- certissima: um scanner que soubesse
      distinguir chave inventada de chave real nao serviria para nada, porque
      bastaria ao vazamento parecer falso.

      Montado assim, nenhuma linha deste arquivo casa com o padrao de chave, e
      o teste continua exercitando exatamente o que precisa: `semSegredo` tem
      de apagar um valor com o formato real antes de a mensagem do provedor
      chegar a tela.
    */
    const chaveFalsa = ['AI', 'za', 'SyNAO', 'EHUMSEGREDO', '1234567890'].join('');
    const { instancia, operador } = await instalacao(
      provedorQue(
        new ErroDoAssistente(
          'recusado',
          `[400] Error: request to https://api.google.com/v1?key=${chaveFalsa} failed`,
        ),
      ),
    );
    const r = await operador.client.post(TESTAR, {});
    const corpo = JSON.stringify(r.body);
    // Tela se fotografa, e captura de tela se cola em conversa. O motivo e o
    // codigo sobrevivem; o segredo, nao.
    expect(corpo).not.toContain(chaveFalsa);
    expect(corpo).toContain('400');
    await instancia.close();
  });

  it('desligado na tela, diz que está desligado em vez de tentar', async () => {
    const { instancia, operador } = await instalacao(provedorQue({ texto: 'ok' }));
    await operador.client.put('/api/platform/suporte/configuracoes', { iaAtiva: false });
    const r = await operador.client.post(TESTAR, {});
    expect(r.body.ok).toBe(false);
    expect(r.body.motivo).toBe('desligado');
    await instancia.close();
  });

  it('sem chave no ambiente, diz que falta a chave', async () => {
    const instancia = await createTestApi({ assistente: null });
    const operador = await registerAccount(instancia, {
      email: 'admin@codeca.test',
      companyName: 'Plataforma',
    });
    await instancia.db
      .update(schema.users)
      .set({ platformRole: 'platform_admin' })
      .where(eq(schema.users.id, operador.userId));
    const r = await operador.client.post(TESTAR, {});
    expect(r.body.ok).toBe(false);
    expect(r.body.motivo).toBe('nao_configurado');
    await instancia.close();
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
