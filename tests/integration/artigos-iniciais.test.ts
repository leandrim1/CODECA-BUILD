import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { schema } from '@codeca/database';
import { ARTIGOS_INICIAIS, KB_CATEGORIAS, recortarEmTrechos, slugDoArtigo } from '@codeca/shared';
import { provedorDeBusca } from '@codeca/api';
import { createTestApi, type TestApi } from '../helpers/api.js';

/**
 * A primeira leva de artigos.
 *
 * O teste que vale nao e "os doze existem": e se eles RESPONDEM. Cada caso
 * abaixo e uma pergunta escrita como um cliente escreveria, e o esperado e o
 * artigo que deveria atende-la.
 */

let api: TestApi;

beforeAll(async () => {
  api = await createTestApi();
  for (const artigo of ARTIGOS_INICIAIS) {
    const [linha] = await api.db
      .insert(schema.kbArtigos)
      .values({ ...artigo, publicado: true })
      .returning({ id: schema.kbArtigos.id });
    const trechos = recortarEmTrechos(artigo.conteudo, artigo.titulo);
    await api.db.insert(schema.kbTrechos).values(
      trechos.map((t) => ({ artigoId: linha!.id, ordem: t.ordem, artigoTitulo: artigo.titulo, tituloSecao: t.tituloSecao, texto: t.texto })),
    );
  }
});

afterAll(async () => {
  await api.close();
});

/*
  Pelo REGISTRO, nao pelo adaptador: o registro e quem a rota usa, e e nele
  que mora o teto de trechos por artigo. Testar o adaptador cru media uma
  coisa que o sistema nao serve -- e foi assim que o teto passou despercebido
  na primeira versao deste teste.
*/
const achar = async (pergunta: string) =>
  (await provedorDeBusca(api.db).buscar({ texto: pergunta })).map((t) => t.artigoSlug);

describe('higiene da leva', () => {
  it('não repete slug e o slug combina com o título', () => {
    const slugs = ARTIGOS_INICIAIS.map((a) => a.slug);
    expect(new Set(slugs).size).toBe(slugs.length);
    for (const a of ARTIGOS_INICIAIS) expect(slugDoArtigo(a.slug)).toBe(a.slug);
  });

  it('usa só categorias que existem', () => {
    for (const a of ARTIGOS_INICIAIS) expect(KB_CATEGORIAS).toContain(a.categoria);
  });

  it('não vaza linguagem interna para o cliente', () => {
    /*
      O motivo de os artigos terem sido ESCRITOS, e nao convertidos: a
      documentacao do projeto fala de arquivo, migracao e tabela. Isso nao
      responde duvida de cliente, e na boca do assistente soaria autoridade.
    */
    const proibido = /\bapps\/|\bpackages\/|\.ts\b|\.sql\b|migra[çc][ãa]o \d|pgTable|tsvector|SELECT |supabase/i;
    for (const a of ARTIGOS_INICIAIS) {
      expect(a.conteudo, `artigo ${a.slug}`).not.toMatch(proibido);
    }
  });

  it('não grava preço nem número de plano, que envelhecem sem avisar', () => {
    // Os limites sao editaveis no painel mestre: um numero aqui viraria
    // mentira silenciosa repetida pelo assistente.
    for (const a of ARTIGOS_INICIAIS) {
      expect(a.conteudo, `artigo ${a.slug}`).not.toMatch(/R\$\s?\d/);
    }
  });

  it('cada artigo rende trechos suficientes para responder', () => {
    for (const a of ARTIGOS_INICIAIS) {
      const trechos = recortarEmTrechos(a.conteudo, a.titulo);
      expect(trechos.length, `artigo ${a.slug}`).toBeGreaterThanOrEqual(2);
    }
  });
});

describe('as perguntas que o cliente realmente faz', () => {
  const casos: Array<[string, string]> = [
    ['como mudo o horario de atendimento do meu site', 'horario-de-atendimento'],
    ['quero fechar pro almoço, como faço', 'horario-de-atendimento'],
    ['como coloco o endereço e o mapa', 'endereco-e-mapa'],
    ['o cep nao preencheu o endereço sozinho', 'endereco-e-mapa'],
    ['quantos produtos eu posso cadastrar', 'limites-do-plano'],
    ['estourei o limite, perdi meus conteudos?', 'limites-do-plano'],
    ['quero usar o dominio da minha empresa', 'dominio-proprio'],
    ['meu dominio nao verifica de jeito nenhum', 'dominio-proprio'],
    ['como dou acesso pro meu funcionario', 'usuarios-e-permissoes'],
    ['editei e o site nao mudou', 'site-nao-atualizou'],
    ['onde vejo as visitas do site', 'estatisticas-do-site'],
    ['como envio as fotos', 'biblioteca-de-imagens'],
    ['quero baixar de plano, vou perder alguma coisa', 'mudar-de-plano'],
    ['acabei de criar a conta, o que faço agora', 'primeiros-passos-no-painel'],
    ['onde edito o texto sobre a empresa', 'atualizar-conteudo-do-site'],
    ['como cadastro um produto novo', 'cadastrar-produtos-servicos-e-outros'],

    // As telas que ganharam artigo depois dos doze primeiros.
    ['onde troco a foto que aparece no topo do site', 'banners-da-abertura'],
    ['como cadastro um imovel novo', 'cadastrar-imoveis'],
    ['preciso por o imovel como vendido', 'cadastrar-imoveis'],
    ['como mostro o andamento da obra', 'obras-e-projetos'],
    ['quero esconder o endereco da obra no site', 'obras-e-projetos'],
    ['preciso criar categoria antes do produto?', 'produtos-e-categorias'],
    ['o produto acabou, como marco esgotado', 'produtos-e-categorias'],
    ['como troco a capa da galeria', 'galerias-de-imagens'],
    ['publiquei o depoimento e ele nao aparece', 'depoimentos-de-clientes'],
    ['preciso de autorizacao pra publicar depoimento?', 'depoimentos-de-clientes'],
    ['como coloco minha equipe no site', 'equipe-do-site'],
    ['onde escrevo as duvidas frequentes dos meus clientes', 'perguntas-frequentes-do-site'],
    ['qual a diferenca entre rascunho e arquivado', 'rascunho-publicado-arquivado'],
    ['onde vejo quem preencheu o formulario do site', 'interessados-do-site'],
    ['quero mudar o cnpj da empresa', 'configuracoes-da-empresa'],
    ['como baixo uma copia dos meus dados', 'exportar-ou-excluir-os-dados'],
    ['como ligo a verificacao em duas etapas', 'seguranca-da-conta'],
    ['perdi meu celular do autenticador', 'seguranca-da-conta'],
    ['esqueci a senha, como entro', 'entrar-no-painel'],
    ['preciso trocar a chave de acesso do site', 'chaves-de-integracao'],
    ['quero desligar o modulo de imoveis', 'ligar-e-desligar-modulos'],
    ['da pra trazer o conteudo do meu site antigo', 'importar-site-existente'],
    ['o painel ficou so leitura, o que houve', 'pagamento-em-atraso'],
    ['como falo com uma pessoa do suporte', 'como-pedir-ajuda'],
    ['preciso de um campo que nao existe no cadastro', 'modulos-personalizados-do-projeto'],
    ['que cookies voces usam no painel', 'cookies-do-painel'],

    /*
      O VOCABULARIO DE CADA RAMO.

      Os nove segmentos da plataforma ligam o MESMO conjunto de modulos --
      o que muda e quais. Mas cada ramo chama a mesma tela por outro nome: o
      restaurante diz "cardapio" onde a tela diz "Produtos", a escola diz
      "curso" onde ela diz "Servico", a clinica diz "corpo clinico" onde ela
      diz "Equipe".

      Sem estes casos a base passava nos testes e falhava com o cliente:
      medido, "onde coloco o corpo clinico" devolvia o artigo de COOKIES, e
      "como adiciono um prato" devolvia o de chaves de integracao.
    */
    ['onde eu cadastro o cardapio', 'produtos-e-categorias'],
    ['como adiciono um prato novo', 'produtos-e-categorias'],
    ['quero separar o cardapio em entradas e sobremesas', 'produtos-e-categorias'],
    ['o prato acabou hoje, como marco', 'produtos-e-categorias'],
    ['como cadastro um curso', 'cadastrar-servicos'],
    ['como cadastro uma especialidade', 'cadastrar-servicos'],
    ['onde coloco os professores', 'equipe-do-site'],
    ['onde coloco o corpo clinico', 'equipe-do-site'],
    ['como coloco os medicos no site', 'equipe-do-site'],
    ['como monto a vitrine de produtos', 'produtos-e-categorias'],
    ['onde ponho meu portfolio de trabalhos', 'galerias-de-imagens'],
    ['como ponho um imovel na minha carteira', 'cadastrar-imoveis'],
    ['como cadastro um apartamento para alugar', 'cadastrar-imoveis'],
    ['como mostro o andamento do empreendimento', 'obras-e-projetos'],
    ['nao tenho produtos nem imoveis, o que cadastro', 'o-que-cadastrar-conforme-o-ramo'],
    ['meu menu nao tem a tela que vi em outro lugar', 'o-que-cadastrar-conforme-o-ramo'],
    ['quem entrou em contato pelo site', 'interessados-do-site'],
    ['recebi uma mensagem pelo site, onde ela fica', 'interessados-do-site'],
  ];

  for (const [pergunta, esperado] of casos) {
    it(`"${pergunta}" → ${esperado}`, async () => {
      const achados = await achar(pergunta);
      expect(achados.length, 'a busca não devolveu nada').toBeGreaterThan(0);
      /*
        O criterio e ARTIGO, e nao trecho.

        `achar` devolve os trechos que o assistente recebe, e dois deles
        podem vir do mesmo artigo -- o teto por artigo e dois. Contar
        trechos reprovaria um resultado em que o artigo certo chega ao
        assistente, so porque outro artigo ocupou dois lugares antes.
        Os tres primeiros ARTIGOS distintos sao, com o teto de dois trechos
        cada, exatamente o que cabe na resposta.
      */
      const artigos = [...new Set(achados)];
      expect(artigos.slice(0, 3)).toContain(esperado);
    });
  }
});

describe('o que a base NÃO sabe', () => {
  it('pergunta de fora do produto não casa com artigo nenhum', async () => {
    for (const fora of ['qual a cotação do dólar', 'receita de bolo de cenoura', 'quem ganhou o jogo ontem']) {
      expect(await achar(fora), fora).toEqual([]);
    }
  });
});
