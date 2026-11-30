import { z } from 'zod';

/**
 * Base de conhecimento do suporte: o contrato.
 *
 * O assistente so responde a partir dos trechos recuperados daqui. Isso e
 * regra de produto, nao detalhe: um assistente que responde "de cabeca"
 * inventa funcionalidade, preco e procedimento, e quem le nao tem como
 * distinguir o que e verdade do que soa verdadeiro.
 *
 * O recorte em trechos tambem mora aqui, e nao no servidor, porque e funcao
 * PURA: entra markdown, saem pedacos. Tela e API usam a mesma, e o teste a
 * exercita sem banco.
 */

export const KB_CATEGORIAS = [
  'primeiros-passos',
  'conteudo',
  'modulos',
  'site',
  'dominio',
  'plano',
  'conta',
  'integracoes',
  'problemas',
] as const;
export type KbCategoria = (typeof KB_CATEGORIAS)[number];

export const KB_CATEGORIA_LABELS: Readonly<Record<KbCategoria, string>> = {
  'primeiros-passos': 'Primeiros passos',
  conteudo: 'Conteúdo do site',
  modulos: 'Módulos e cadastros',
  site: 'Aparência e publicação',
  dominio: 'Domínio e endereço',
  plano: 'Plano e cobrança',
  conta: 'Conta, usuários e segurança',
  integracoes: 'Integrações e estatísticas',
  problemas: 'Quando algo dá errado',
};

export const KB_TITULO_MAX = 140;
export const KB_CONTEUDO_MAX = 20000;

/** Endereco estavel do artigo, derivado do titulo. */
export function slugDoArtigo(titulo: string): string {
  return titulo
    .normalize('NFD')
    .replace(/[̀-ͯ]/g, '')
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-+|-+$/g, '')
    .slice(0, 80);
}

export const artigoSchema = z.object({
  titulo: z.string().trim().min(5, 'Dê um título ao artigo.').max(KB_TITULO_MAX),
  conteudo: z
    .string()
    .trim()
    .min(40, 'O artigo precisa de conteúdo suficiente para responder alguma coisa.')
    .max(KB_CONTEUDO_MAX),
  categoria: z.enum(KB_CATEGORIAS),
  publicado: z.boolean().default(false),
});
export type ArtigoInput = z.infer<typeof artigoSchema>;

/**
 * A edicao de um artigo: tudo opcional.
 *
 * Nao e `artigoSchema.partial()` por um detalhe que importa: `publicado` tem
 * `default(false)` no schema de criacao, e `.partial()` preservaria o default,
 * fazendo um PATCH que nao fala de publicacao DESPUBLICAR o artigo em
 * silencio. Aqui o campo e opcional de verdade.
 */
export const artigoPatchSchema = z
  .object({
    titulo: artigoSchema.shape.titulo.optional(),
    conteudo: artigoSchema.shape.conteudo.optional(),
    categoria: artigoSchema.shape.categoria.optional(),
    publicado: z.boolean().optional(),
  })
  .refine((v) => Object.keys(v).length > 0, 'Nada para alterar.');
export type ArtigoPatch = z.infer<typeof artigoPatchSchema>;

/** A pergunta de teste da tela de administracao. */
export const experimentarSchema = z.object({
  pergunta: z.string().trim().min(3, 'Escreva a pergunta.').max(200),
});

export const artigoQuerySchema = z.object({
  categoria: z.enum(['todas', ...KB_CATEGORIAS]).default('todas'),
  situacao: z.enum(['todos', 'publicados', 'rascunhos']).default('todos'),
  busca: z.string().trim().max(120).default(''),
});

export interface Trecho {
  ordem: number;
  tituloSecao: string;
  texto: string;
}

/** Tamanho alvo de um trecho, em caracteres. */
export const TRECHO_ALVO = 900;
/** Abaixo disto o trecho e costurado no seguinte: pedaco solto nao responde nada. */
export const TRECHO_MINIMO = 180;

/**
 * Recorta um artigo em trechos pesquisaveis.
 *
 * O corte segue os TITULOS do markdown, e nao um numero fixo de caracteres:
 * uma secao e uma resposta completa, e cortar no meio dela produz trechos que
 * comecam em "...e entao clique em Salvar", que nao ajudam ninguem.
 *
 * Secao muito longa e dividida em paragrafos inteiros; secao curta demais e
 * juntada a seguinte, para nao virar um trecho que so repete o titulo.
 */
export function recortarEmTrechos(conteudo: string, tituloDoArtigo = ''): Trecho[] {
  const linhas = conteudo.replace(/\r\n/g, '\n').split('\n');
  const secoes: Array<{ titulo: string; corpo: string[] }> = [];
  let atual: { titulo: string; corpo: string[] } = { titulo: tituloDoArtigo, corpo: [] };

  for (const linha of linhas) {
    const cabecalho = /^(#{1,6})\s+(.*)$/.exec(linha);
    if (cabecalho) {
      if (atual.corpo.join('').trim() !== '' || atual.titulo !== tituloDoArtigo) secoes.push(atual);
      atual = { titulo: cabecalho[2]?.trim() ?? '', corpo: [] };
      continue;
    }
    atual.corpo.push(linha);
  }
  if (atual.corpo.join('').trim() !== '' || secoes.length === 0) secoes.push(atual);

  const trechos: Trecho[] = [];
  for (const secao of secoes) {
    const texto = secao.corpo.join('\n').trim();
    if (texto === '') continue;

    if (texto.length <= TRECHO_ALVO) {
      empilhar(trechos, secao.titulo, texto);
      continue;
    }
    // Secao longa: quebra por paragrafo, juntando ate chegar perto do alvo.
    let bloco = '';
    for (const paragrafo of texto.split(/\n{2,}/)) {
      if (bloco !== '' && (bloco + '\n\n' + paragrafo).length > TRECHO_ALVO) {
        empilhar(trechos, secao.titulo, bloco);
        bloco = paragrafo;
      } else {
        bloco = bloco === '' ? paragrafo : `${bloco}\n\n${paragrafo}`;
      }
    }
    if (bloco.trim() !== '') empilhar(trechos, secao.titulo, bloco);
  }

  return trechos.map((trecho, indice) => ({ ...trecho, ordem: indice }));
}

/** Junta ao anterior quando o pedaco e curto demais para responder sozinho. */
function empilhar(trechos: Trecho[], titulo: string, texto: string): void {
  const limpo = texto.trim();
  if (limpo === '') return;
  const anterior = trechos.at(-1);
  if (anterior && limpo.length < TRECHO_MINIMO && anterior.tituloSecao === titulo) {
    anterior.texto = `${anterior.texto}\n\n${limpo}`;
    return;
  }
  trechos.push({ ordem: trechos.length, tituloSecao: titulo, texto: limpo });
}
