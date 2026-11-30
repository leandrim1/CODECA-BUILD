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
  ];

  for (const [pergunta, esperado] of casos) {
    it(`"${pergunta}" → ${esperado}`, async () => {
      const achados = await achar(pergunta);
      expect(achados.length, 'a busca não devolveu nada').toBeGreaterThan(0);
      // O artigo certo entre os tres primeiros: o prompt leva varios trechos,
      // e exigir o primeiro lugar mediria sorte de ranking, nao utilidade.
      expect(achados.slice(0, 3)).toContain(esperado);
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
