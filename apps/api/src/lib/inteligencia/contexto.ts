import { and, asc, eq, schema, type Database } from '@codeca/database';
import {
  COLECOES_DA_IA,
  DOCUMENTOS_DA_IA,
  MODULE_REGISTRY,
  type ColecaoDaIa,
  type DocumentoDaIa,
  type EffectiveField,
  type TenantCapability,
} from '@codeca/shared';
import { loadSiteModules } from '../modules.js';

/**
 * O retrato do site que o modelo recebe.
 *
 * ## A FRONTEIRA DE PRIVACIDADE, antes de qualquer coisa
 *
 * O assistente de SUPORTE nao recebe nada da empresa -- nem nome, nem plano,
 * nem telefone (ver `lib/suporte/ia/prompt.ts`). Aqui e diferente por
 * necessidade: o trabalho da Intelligence E o conteudo do cliente, e sem ver o
 * valor atual ela nao consegue propor "de X para Y".
 *
 * Entao a fronteira foi desenhada, e nao herdada. Vai para o provedor:
 *
 * - a ESTRUTURA do site: modulos habilitados, campos, rotulos, tipos;
 * - o VALOR ATUAL dos documentos institucional e contato -- o que inclui, de
 *   proposito, o e-mail e o telefone de contato DA EMPRESA. Sao campos que o
 *   site publica para qualquer visitante, e sem ve-los a Intelligence nao
 *   consegue propor "troque o telefone de contato";
 * - a LISTA dos registros das colecoes: identificador e titulo.
 *
 * Nao vai, e nao e esquecimento:
 *
 * - **interessados** (nome, telefone, e-mail de quem preencheu formulario no
 *   site). E dado pessoal de terceiro, que a empresa coletou com uma
 *   finalidade declarada, e essa finalidade nao inclui um provedor de IA;
 * - **usuarios da empresa**, e-mails e permissoes;
 * - **plano, assinatura, cobranca, valores**;
 * - **chamados de suporte e conversas**;
 * - **qualquer identificador de empresa, site ou sessao**.
 *
 * O que sai daqui e, com uma excecao, conteudo que o site do cliente ja
 * publica para qualquer visitante. A excecao e o rascunho -- um registro
 * ainda nao publicado aparece na lista, porque editar rascunho e justamente um
 * dos pedidos esperados. Fica marcado como rascunho para o modelo nao
 * descrever como se estivesse no ar.
 *
 * ## Permissao e plano entram no contexto, nao so na escrita
 *
 * Quem nao pode escrever conteudo nao recebe uma lista de operacoes de
 * escrita; quem esta no teto do plano recebe o aviso junto. A rota recusaria de
 * todo jeito -- mas uma IA que propoe o que vai ser barrado faz o cliente
 * aprovar uma alteracao que nunca acontece, e a especificacao e explicita:
 * a IA nao pode afirmar que alterou algo que nao foi concluido.
 */

/** Um campo que a IA pode mexer, do jeito que o modelo le. */
export interface CampoNoContexto {
  key: string;
  label: string;
  type: string;
  /** O valor gravado hoje, como texto. Vazio quando nao ha valor. */
  valor: string;
}

export interface DocumentoNoContexto {
  moduleKey: DocumentoDaIa;
  nome: string;
  campos: CampoNoContexto[];
}

export interface RegistroNoContexto {
  id: string;
  titulo: string;
  rascunho: boolean;
}

export interface ColecaoNoContexto {
  moduleKey: ColecaoDaIa;
  nome: string;
  /** Os campos que a IA pode preencher, com rotulo. Sem valor: e a estrutura. */
  campos: Array<{ key: string; label: string }>;
  registros: RegistroNoContexto[];
}

export interface ContextoDoSite {
  documentos: DocumentoNoContexto[];
  colecoes: ColecaoNoContexto[];
  /** O cliente pode escrever conteudo? Decide se ha operacao a oferecer. */
  podeEscrever: boolean;
  /** Vagas de conteudo restantes no plano; `null` quando nao ha teto. */
  vagasRestantes: number | null;
}

/** Quantos registros de cada colecao entram no contexto. */
const REGISTROS_POR_COLECAO = 30;

/** Os campos de texto que a IA pode editar nas colecoes. */
const CAMPOS_DA_COLECAO: Record<ColecaoDaIa, readonly string[]> = {
  servicos: ['title', 'summary', 'description'],
  faq: ['question', 'answer', 'category'],
};

export async function montarContextoDoSite(input: {
  db: Database;
  tenantId: string;
  siteId: string;
  capacidades: readonly TenantCapability[];
  vagasRestantes: number | null;
}): Promise<ContextoDoSite> {
  const { db, tenantId, siteId } = input;
  const estado = await loadSiteModules(db, siteId);
  const habilitados = new Set(estado.modules.filter((m) => m.enabled).map((m) => m.key));

  const documentos: DocumentoNoContexto[] = [];
  for (const chave of DOCUMENTOS_DA_IA) {
    if (!habilitados.has(chave)) continue;
    const modulo = estado.modules.find((m) => m.key === chave);
    if (!modulo) continue;

    const [linha] = await db
      .select({ data: schema.contentDocuments.data, customFields: schema.contentDocuments.customFields })
      .from(schema.contentDocuments)
      .where(
        and(
          eq(schema.contentDocuments.siteId, siteId),
          eq(schema.contentDocuments.moduleKey, chave),
        ),
      );
    const gravado = { ...(linha?.data ?? {}), ...(linha?.customFields ?? {}) } as Record<string, unknown>;

    documentos.push({
      moduleKey: chave,
      nome: modulo.name,
      /*
        Campo travado pela politica do site NAO entra.

        Se entrasse, o modelo poderia propor mudar o que a rota recusa -- e o
        cliente aprovaria uma alteracao que ia falhar. A politica por site
        existe porque alterar certos campos quebra o layout do site daquele
        cliente; a IA nao e excecao a ela.
      */
      campos: modulo.fields
        .filter((campo) => campo.editable && cabeNoContexto(campo))
        .map((campo) => ({
          key: campo.key,
          label: campo.label,
          type: campo.type,
          valor: comoTexto(gravado[campo.key]),
        })),
    });
  }

  const colecoes: ColecaoNoContexto[] = [];
  for (const chave of COLECOES_DA_IA) {
    if (!habilitados.has(chave)) continue;
    const modulo = estado.modules.find((m) => m.key === chave);
    colecoes.push({
      moduleKey: chave,
      nome: modulo?.name ?? MODULE_REGISTRY[chave].name,
      campos: (modulo?.fields ?? [])
        .filter((campo) => campo.editable && CAMPOS_DA_COLECAO[chave].includes(campo.key))
        .map((campo) => ({ key: campo.key, label: campo.label })),
      registros: await registrosDaColecao(db, tenantId, siteId, chave),
    });
  }

  return {
    documentos,
    colecoes,
    podeEscrever: input.capacidades.includes('content:write'),
    vagasRestantes: input.vagasRestantes,
  };
}

/**
 * Os registros de uma colecao: identificador e titulo, nada mais.
 *
 * O modelo precisa do identificador para propor uma edicao -- resolver por
 * nome no servidor escolheria entre dois parecidos por conta propria. O corpo
 * do registro fica fora: a lista existe para IDENTIFICAR, e mandar o texto de
 * trinta servicos gastaria o orcamento do prompt com o que ninguem pediu.
 */
async function registrosDaColecao(
  db: Database,
  tenantId: string,
  siteId: string,
  chave: ColecaoDaIa,
): Promise<RegistroNoContexto[]> {
  if (chave === 'servicos') {
    const linhas = await db
      .select({
        id: schema.services.id,
        titulo: schema.services.title,
        situacao: schema.services.publicationStatus,
      })
      .from(schema.services)
      .where(and(eq(schema.services.tenantId, tenantId), eq(schema.services.siteId, siteId)))
      .orderBy(asc(schema.services.sortOrder), asc(schema.services.title))
      .limit(REGISTROS_POR_COLECAO);
    return linhas.map((l) => ({ id: l.id, titulo: l.titulo, rascunho: l.situacao !== 'published' }));
  }

  const linhas = await db
    .select({
      id: schema.faqs.id,
      titulo: schema.faqs.question,
      situacao: schema.faqs.publicationStatus,
    })
    .from(schema.faqs)
    .where(and(eq(schema.faqs.tenantId, tenantId), eq(schema.faqs.siteId, siteId)))
    .orderBy(asc(schema.faqs.sortOrder), asc(schema.faqs.question))
    .limit(REGISTROS_POR_COLECAO);
  return linhas.map((l) => ({ id: l.id, titulo: l.titulo, rascunho: l.situacao !== 'published' }));
}

/**
 * Campo de imagem e de endereco ficam fora do contexto.
 *
 * Imagem porque a IA nao tem como escolher uma: o valor e um identificador, e
 * um identificador no prompt convida o modelo a inventar outro parecido.
 * Endereco porque mexer em coordenada exige geocodificar -- ha uma tela propria
 * para isso, com mapa, e um endereco trocado por texto manda o pino do site
 * para outra cidade.
 */
function cabeNoContexto(campo: EffectiveField): boolean {
  const fora = new Set(['image', 'imageList', 'address', 'media', 'coordinates']);
  return !fora.has(campo.type);
}

/**
 * Um valor gravado, como texto para o prompt.
 *
 * Lista e objeto viram JSON: sao campos de horario, redes sociais e listas de
 * destaque, e inventar um formato por tipo faria o modelo aprender um dialeto
 * que so existe aqui. JSON ele ja conhece -- e e o mesmo formato em que ele
 * vai devolver a proposta.
 */
export function comoTexto(valor: unknown): string {
  if (valor === null || valor === undefined) return '';
  if (typeof valor === 'string') return valor;
  if (typeof valor === 'number' || typeof valor === 'boolean') return String(valor);
  return JSON.stringify(valor);
}
