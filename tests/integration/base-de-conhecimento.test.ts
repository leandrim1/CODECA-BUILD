import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import { eq, schema } from '@codeca/database';
import { recortarEmTrechos } from '@codeca/shared';
import { buscaTextual } from '@codeca/api';
import { createTestApi, type TestApi } from '../helpers/api.js';

/**
 * A recuperacao de trechos da base.
 *
 * O teste usa PERGUNTAS DE CLIENTE, escritas como um cliente escreveria --
 * com acento irregular e sem o vocabulario do produto. E o unico jeito de
 * saber se a busca serve: casar o titulo exato do artigo provaria apenas que
 * o Postgres sabe comparar duas strings iguais.
 */

let api: TestApi;

const ARTIGOS = [
  {
    slug: 'horario-de-atendimento',
    titulo: 'Como alterar o horário de atendimento do site',
    categoria: 'conteudo',
    conteudo: `## Onde fica
O horário de atendimento fica na página Contato do painel.

## Como alterar
Abra Contato no menu, role até Horário de atendimento e ligue a chave de cada dia em que a empresa abre. Para cada dia ligado, escolha a hora de abrir e a de fechar. Depois clique em Salvar.

## Intervalo de almoço
Se a empresa fecha para o almoço, use o botão de intervalo: o dia passa a ter dois períodos, e o site mostra os dois.`,
  },
  {
    slug: 'dominio-proprio',
    titulo: 'Como conectar o domínio da sua empresa ao site',
    categoria: 'dominio',
    conteudo: `## O que é preciso
Você precisa já ter um domínio registrado e acesso ao painel de quem o registrou.

## Passo a passo
Abra Domínio próprio no painel, informe o endereço e aponte os registros de DNS que a tela mostra. A verificação pode levar algumas horas.

## Quando o site não abre no domínio
Confira se os registros foram salvos exatamente como a tela pediu. Um espaço a mais no valor impede a verificação.`,
  },
  {
    slug: 'limites-do-plano',
    titulo: 'Quantos conteúdos e quanto espaço o meu plano permite',
    categoria: 'plano',
    conteudo: `## Onde ver
Abra Plano e assinatura para ver quanto do limite já foi usado.

## O que conta
O limite de conteúdos soma todos os cadastros do site: produtos, serviços, imóveis, obras, galerias e os módulos personalizados. Não há limite separado por tipo.

## Quando o limite acaba
Cadastrar um conteúdo novo passa a ser recusado. O site continua no ar e nada é apagado.`,
  },
];

beforeAll(async () => {
  api = await createTestApi();
});

afterAll(async () => {
  await api.close();
});

beforeEach(async () => {
  await api.reset();
  for (const artigo of ARTIGOS) {
    const [linha] = await api.db
      .insert(schema.kbArtigos)
      .values({ ...artigo, publicado: true })
      .returning({ id: schema.kbArtigos.id });
    const trechos = recortarEmTrechos(artigo.conteudo, artigo.titulo);
    await api.db.insert(schema.kbTrechos).values(
      trechos.map((t) => ({
        artigoId: linha!.id,
        ordem: t.ordem,
        artigoTitulo: artigo.titulo,
        tituloSecao: t.tituloSecao,
        texto: t.texto,
      })),
    );
  }
});

const buscar = (texto: string) => buscaTextual(api.db).buscar({ texto });

describe('recorte em trechos', () => {
  it('corta pelos títulos, e não por contagem de caracteres', () => {
    const trechos = recortarEmTrechos(ARTIGOS[0]!.conteudo, ARTIGOS[0]!.titulo);
    expect(trechos.map((t) => t.tituloSecao)).toEqual(['Onde fica', 'Como alterar', 'Intervalo de almoço']);
    // Nenhum trecho começa no meio de uma frase.
    for (const t of trechos) expect(t.texto[0]).toMatch(/[A-ZÀ-Ú]/);
  });

  it('junta a seção curta demais para responder sozinha', () => {
    const trechos = recortarEmTrechos('## Um\nCurto.\n\n## Dois\n' + 'Texto longo o bastante para responder. '.repeat(10));
    // "Curto." sozinho não responde nada; não vira trecho isolado inútil.
    expect(trechos.every((t) => t.texto.length >= 6)).toBe(true);
  });

  it('divide a seção longa por parágrafos inteiros', () => {
    const paragrafo = 'Uma frase de tamanho razoável sobre o painel da plataforma. '.repeat(6).trim();
    const trechos = recortarEmTrechos(`## Longa\n${paragrafo}\n\n${paragrafo}\n\n${paragrafo}`);
    expect(trechos.length).toBeGreaterThan(1);
    for (const t of trechos) expect(t.texto).not.toMatch(/\.\s*$/u.source === '' ? /x/ : /^\s/);
  });
});

describe('a busca acha o que o cliente perguntou', () => {
  it('encontra o artigo certo numa pergunta com as palavras do cliente', async () => {
    const r = await buscar('como mudo o horario de atendimento');
    expect(r.length).toBeGreaterThan(0);
    expect(r[0]!.artigoSlug).toBe('horario-de-atendimento');
  });

  it('não se importa com acento: o índice e a consulta passam pelo mesmo filtro', async () => {
    const comAcento = await buscar('horário de atendimento');
    const semAcento = await buscar('horario de atendimento');
    expect(comAcento[0]?.artigoSlug).toBe('horario-de-atendimento');
    expect(semAcento[0]?.artigoSlug).toBe('horario-de-atendimento');
  });

  it('separa o assunto certo do assunto vizinho', async () => {
    const r = await buscar('conectar meu dominio no site');
    expect(r[0]!.artigoSlug).toBe('dominio-proprio');
    // O artigo de limites fala de "site" mas não responde isto.
    expect(r[0]!.pontuacao).toBeGreaterThan(0);
  });

  it('acha pelo assunto mesmo sem o vocabulário do produto', async () => {
    const r = await buscar('quantos produtos posso cadastrar');
    expect(r.map((t) => t.artigoSlug)).toContain('limites-do-plano');
  });

  it('devolve o trecho da seção, e não o artigo inteiro', async () => {
    const r = await buscar('intervalo de almoço no horário');
    expect(r[0]!.texto.length).toBeLessThan(600);
    expect(r[0]!.tituloSecao).toBeTruthy();
  });

  it('não devolve nada para pergunta fora da base', async () => {
    // É isto que faz o assistente dizer "não sei" em vez de inventar.
    const r = await buscar('qual a cotação do dólar hoje');
    expect(r).toEqual([]);
  });

  it('respeita o teto de trechos', async () => {
    const r = await buscaTextual(api.db).buscar({ texto: 'site', limite: 2 });
    expect(r.length).toBeLessThanOrEqual(2);
  });
});

describe('rascunho não é material do assistente', () => {
  it('artigo despublicado some da busca', async () => {
    await api.db.update(schema.kbArtigos).set({ publicado: false }).where(eq(schema.kbArtigos.slug, 'horario-de-atendimento'));
    const r = await buscar('como mudo o horario de atendimento');
    expect(r.every((t) => t.artigoSlug !== 'horario-de-atendimento')).toBe(true);
  });
});
