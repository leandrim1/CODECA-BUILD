import { and, eq, schema, sql, type Database } from '@codeca/database';
import {
  AppError,
  MAX_CUSTOM_FIELDS_PER_MODULE,
  MAX_CUSTOM_MODULES_PER_SITE,
  MODULE_REGISTRY,
  isModuleKey,
  isReservedModuleKey,
  type CustomFieldDefinitionInput,
  type CustomModuleInput,
  type CustomModuleUpdate,
  type ModuleKey,
} from '@codeca/shared';
import { loadCustomModules, toCustomModuleView } from './custom-modules.js';

/**
 * As regras dos tipos de conteudo de um site, em um lugar so.
 *
 * ## Por que isto existe
 *
 * Estas regras nasceram dentro das rotas do painel mestre, que era o unico
 * lugar que criava modulo proprio. Na etapa 3 o CLIENTE passou a criar os
 * seus -- e copiar as regras para a rota do cliente daria duas listas de
 * guardas que divergem na primeira correcao feita so em um dos lados.
 *
 * O que estas funcoes NAO fazem, de proposito: nao conferem permissao e nao
 * escrevem auditoria. Quem chama sabe quem esta chamando -- o painel mestre
 * por capacidade de plataforma, o cliente por capacidade de empresa -- e
 * devolve o que precisa para a trilha. Uma funcao que decidisse permissao
 * esconderia a diferenca que importa entre os dois chamadores.
 *
 * `siteId` e `tenantId` vem SEMPRE do contexto ja verificado de quem chama,
 * nunca do corpo da requisicao.
 */

export interface AlvoDoSite {
  db: Database;
  tenantId: string;
  siteId: string;
}

/**
 * Cria um tipo de conteudo proprio do site.
 *
 * Tres recusas, e cada uma evita um estrago diferente:
 *
 * 1. **Chave do registro da plataforma.** O menu do painel nao teria como
 *    distinguir duas entradas com a mesma chave, uma lendo tabela tipada e a
 *    outra `custom_records`.
 * 2. **Chave repetida neste site.** Idem, dentro do proprio site.
 * 3. **Teto por site.** Um menu com dezenas de entradas deixa de ser menu, e
 *    cada modulo e uma rota publica a mais para o site do cliente consumir.
 */
export async function criarTipoDeConteudo(
  alvo: AlvoDoSite,
  entrada: CustomModuleInput,
): Promise<{ moduleId: string; view: ReturnType<typeof toCustomModuleView> }> {
  if (isReservedModuleKey(entrada.key)) {
    throw AppError.conflict(
      `\`${entrada.key}\` é um módulo da plataforma. Escolha outra chave para o módulo deste site.`,
    );
  }

  const existentes = await alvo.db
    .select({ key: schema.siteCustomModules.key })
    .from(schema.siteCustomModules)
    .where(eq(schema.siteCustomModules.siteId, alvo.siteId));

  if (existentes.some((linha) => linha.key === entrada.key)) {
    throw AppError.conflict(`Este site já tem um módulo \`${entrada.key}\`.`);
  }
  if (existentes.length >= MAX_CUSTOM_MODULES_PER_SITE) {
    throw AppError.badRequest(
      `Um site pode ter no maximo ${MAX_CUSTOM_MODULES_PER_SITE} módulos próprios.`,
    );
  }

  const [row] = await alvo.db
    .insert(schema.siteCustomModules)
    .values({ tenantId: alvo.tenantId, siteId: alvo.siteId, ...entrada })
    .returning();
  if (!row) throw AppError.internal('Não foi possível criar o módulo.');

  const state = await loadCustomModules(alvo.db, alvo.siteId);
  const modulo = state.modules.find((m) => m.key === row.key)!;
  return { moduleId: row.id, view: toCustomModuleView(modulo, state.overrides) };
}

/**
 * Altera nome, descricao, icone, ordem e habilitacao.
 *
 * A **chave e o tipo nao mudam**, e isso esta no schema de entrada. A chave
 * porque o site do cliente a usa em codigo, e renomea-la quebraria o site em
 * producao sem aviso. O tipo porque trocar `collection` por `document`
 * deixaria registros que a tela nova nao sabe mostrar.
 */
export async function alterarTipoDeConteudo(
  alvo: AlvoDoSite,
  moduleKey: string,
  patch: CustomModuleUpdate,
): Promise<{
  moduleId: string;
  view: ReturnType<typeof toCustomModuleView>;
  /** Como estava antes. A trilha de auditoria precisa responder "quem tirou do ar". */
  antes: { enabled: boolean; name: string };
}> {
  const atual = await moduloDoSite(alvo, moduleKey);

  /*
    O TIPO NAO MUDA DEPOIS DE CRIADO.

    Trocar `collection` por `document` deixaria registros que a tela nova nao
    sabe mostrar. O caminho honesto e criar outro modulo e mover o conteudo,
    nao reinterpretar o que ja esta gravado.

    A conferencia existe aqui, e nao no schema, porque o schema de alteracao e
    o de criacao sem a chave: `kind` passa por ele. Uma primeira versao desta
    extracao espalhava o `patch` inteiro no `update` e deixava o tipo mudar --
    o teste que exigia 400 pegou, e e por isso que ele existe.
  */
  if (patch.kind !== undefined && patch.kind !== atual.kind) {
    throw AppError.badRequest(
      'O tipo do módulo não pode mudar depois de criado. Crie outro módulo e mova o conteúdo.',
    );
  }

  /*
    Campo por campo, e nao espalhando o `patch`.

    `undefined` significa "nao mexe": espalhar o objeto inteiro gravaria
    `kind` de volta e tornaria a guarda acima decorativa.
  */
  const mudancas = {
    ...(patch.name !== undefined ? { name: patch.name } : {}),
    ...(patch.description !== undefined ? { description: patch.description } : {}),
    ...(patch.icon !== undefined ? { icon: patch.icon } : {}),
    ...(patch.sortOrder !== undefined ? { sortOrder: patch.sortOrder } : {}),
    ...(patch.enabled !== undefined ? { enabled: patch.enabled } : {}),
  };

  if (Object.keys(mudancas).length > 0) {
    await alvo.db
      .update(schema.siteCustomModules)
      .set({ ...mudancas, updatedAt: new Date() })
      .where(eq(schema.siteCustomModules.id, atual.id));
  }

  const state = await loadCustomModules(alvo.db, alvo.siteId);
  const modulo = state.modules.find((m) => m.key === moduleKey)!;
  return {
    moduleId: atual.id,
    view: toCustomModuleView(modulo, state.overrides),
    antes: { enabled: atual.enabled, name: atual.name },
  };
}

/**
 * Remove o tipo de conteudo, e SO quando esta vazio.
 *
 * Com registro dentro, a resposta recusa e aponta o caminho que nao perde
 * nada: desabilitar tira do ar sem apagar. Nenhum caminho desta plataforma
 * apaga conteudo de cliente por efeito colateral de outra operacao.
 *
 * As definicoes de campo vao junto, na mesma transacao: sem o modulo elas nao
 * pertencem a nada, e um modulo recriado com a mesma chave herdaria campos
 * que ninguem configurou para ele.
 */
export async function removerTipoDeConteudo(
  alvo: AlvoDoSite,
  moduleKey: string,
): Promise<{ moduleId: string; name: string }> {
  const atual = await moduloDoSite(alvo, moduleKey);

  const [contagem] = await alvo.db
    .select({ total: sql<number>`cast(count(*) as int)` })
    .from(schema.customRecords)
    .where(
      and(
        eq(schema.customRecords.siteId, alvo.siteId),
        eq(schema.customRecords.moduleKey, moduleKey),
      ),
    );
  const total = contagem?.total ?? 0;
  if (total > 0) {
    throw AppError.conflict(
      `O módulo ${atual.name} tem ${total} registro(s) do cliente. `
        + 'Desabilite o módulo para tira-lo do ar sem apagar conteúdo.',
    );
  }

  await alvo.db.transaction(async (tx) => {
    await tx
      .delete(schema.siteCustomFields)
      .where(
        and(
          eq(schema.siteCustomFields.siteId, alvo.siteId),
          eq(schema.siteCustomFields.moduleKey, moduleKey),
        ),
      );
    await tx
      .delete(schema.siteCustomModules)
      .where(
        and(
          eq(schema.siteCustomModules.siteId, alvo.siteId),
          eq(schema.siteCustomModules.key, moduleKey),
        ),
      );
  });

  return { moduleId: atual.id, name: atual.name };
}

/**
 * Define os campos de um modulo -- proprio ou do registro da plataforma.
 *
 * `site_custom_fields` guarda os dois, com `module_key` apontando para um ou
 * para o outro. Reaproveitar e o que faz o editor de campos, o schema montado
 * em tempo de execucao e a politica valerem para os dois sem uma segunda
 * implementacao.
 *
 * **Apaga e reinsere as DEFINICOES, nunca os valores.** Um campo removido
 * aqui deixa de aparecer no painel e na API publica, mas o que o cliente ja
 * escreveu continua no JSONB do registro -- e redefinir o campo com a mesma
 * chave traz os valores de volta.
 */
export async function definirCamposDoModulo(
  alvo: AlvoDoSite,
  moduleKey: string,
  campos: CustomFieldDefinitionInput[],
): Promise<{ nomeDoModulo: string }> {
  if (campos.length > MAX_CUSTOM_FIELDS_PER_MODULE) {
    throw AppError.badRequest(
      `Um módulo pode ter no maximo ${MAX_CUSTOM_FIELDS_PER_MODULE} campos próprios.`,
    );
  }

  const doSite = await loadCustomModules(alvo.db, alvo.siteId);
  const personalizado = doSite.modules.find((m) => m.key === moduleKey);

  if (!personalizado && !isModuleKey(moduleKey)) {
    throw AppError.notFound('Módulo não encontrado.');
  }

  const nomeDoModulo = personalizado?.name ?? MODULE_REGISTRY[moduleKey as ModuleKey].name;
  const camposDoRegistro = personalizado ? [] : MODULE_REGISTRY[moduleKey as ModuleKey].fields;

  /*
    Modulo do registro que nao aceita campo personalizado e recusado.

    A tela so oferece os que declaram `customFields`, mas esconder nao e
    proteger: sem esta conferencia, uma chamada direta definiria campo em
    `faq` ou `galerias` -- e o campo ficaria gravado sem nenhum formulario que
    o mostrasse, porque esses modulos nao passam os valores pelo caminho dos
    personalizados.

    Um modulo personalizado nao passa por aqui: os campos dele sao a unica
    coisa que ele tem.
  */
  if (!personalizado && MODULE_REGISTRY[moduleKey as ModuleKey].customFields !== true) {
    throw AppError.badRequest(`O módulo ${nomeDoModulo} não aceita campos personalizados.`);
  }

  /*
    Chave que ja existe no registro e recusada: o formulario mostraria dois
    campos chamados "Titulo", um gravando na coluna e outro no JSONB -- e o
    cliente nao teria como saber qual dos dois o site le.
  */
  const doRegistro = new Set(camposDoRegistro.map((campo) => campo.key));
  for (const campo of campos) {
    if (doRegistro.has(campo.fieldKey)) {
      throw AppError.conflict(
        `O módulo ${nomeDoModulo} já tem um campo \`${campo.fieldKey}\`. `
          + 'Escolha outra chave para o campo personalizado.',
      );
    }
  }

  const repetidas = campos
    .map((campo) => campo.fieldKey)
    .filter((chave, indice, lista) => lista.indexOf(chave) !== indice);
  if (repetidas.length > 0) {
    throw AppError.badRequest(`Chave repetida: ${[...new Set(repetidas)].join(', ')}.`);
  }

  await alvo.db.transaction(async (tx) => {
    await tx
      .delete(schema.siteCustomFields)
      .where(
        and(
          eq(schema.siteCustomFields.siteId, alvo.siteId),
          eq(schema.siteCustomFields.moduleKey, moduleKey),
        ),
      );

    if (campos.length > 0) {
      await tx.insert(schema.siteCustomFields).values(
        campos.map((campo, indice) => ({
          tenantId: alvo.tenantId,
          siteId: alvo.siteId,
          moduleKey,
          fieldKey: campo.fieldKey,
          label: campo.label,
          type: campo.type,
          required: campo.required,
          help: campo.help,
          options: campo.options,
          editable: campo.editable,
          sortOrder: campo.sortOrder || indice,
        })),
      );
    }
  });

  return { nomeDoModulo };
}

/** O modulo proprio deste site, ou 404. Filtra por site E por empresa. */
async function moduloDoSite(
  alvo: AlvoDoSite,
  moduleKey: string,
): Promise<{ id: string; name: string; enabled: boolean; kind: string }> {
  const [atual] = await alvo.db
    .select({
      id: schema.siteCustomModules.id,
      name: schema.siteCustomModules.name,
      enabled: schema.siteCustomModules.enabled,
      kind: schema.siteCustomModules.kind,
    })
    .from(schema.siteCustomModules)
    .where(
      and(
        eq(schema.siteCustomModules.siteId, alvo.siteId),
        eq(schema.siteCustomModules.tenantId, alvo.tenantId),
        eq(schema.siteCustomModules.key, moduleKey),
      ),
    );
  if (!atual) throw AppError.notFound('Módulo não encontrado.');
  return atual;
}
