import { readFileSync, readdirSync } from 'node:fs';
import { describe, expect, it } from 'vitest';

/**
 * Nenhuma escrita de conteudo pode deixar de registrar versao.
 *
 * ## Por que isto existe, e nao um gatilho no banco
 *
 * Um gatilho em `UPDATE`/`DELETE` seria completo por construcao: nenhum
 * caminho de escrita o contornaria, nem os que ainda nao existem. Foi a
 * primeira ideia, e foi descartada por uma razao medida nesta base.
 *
 * O gatilho nao sabe QUEM editou nem de que origem. Levar isso para dentro do
 * banco exigiria um parametro de sessao -- e o experimento registrado em
 * `SECURITY_REPORT.md` mostrou que esse parametro **vaza entre requisicoes
 * pelo pool de conexoes**. Foi o que fez o RLS ser descartado aqui.
 *
 * Num historico, atribuir uma edicao a pessoa errada e pior que nao ter o
 * historico: quem le passa a desconfiar de tudo. Entao o registro e de
 * aplicacao -- e o que o gatilho dava de graca, completude, passa a ser
 * responsabilidade deste teste.
 *
 * ## Por que uma varredura, e nao confianca
 *
 * Sao 27 pontos de escrita de conteudo em 9 arquivos, sem caminho central.
 * Confiar em revisao significa que a primeira rota nova que esquecer o
 * registro cria uma lacuna silenciosa -- e lacuna em historico so aparece na
 * hora em que alguem precisa restaurar e nao pode.
 *
 * E o mesmo padrao de `isolamento-das-consultas.test.ts`, que guarda o
 * isolamento entre empresas nesta base e cresceu de 18 para 20 rotas sem
 * ninguem editar uma lista.
 *
 * ## Limite honesto
 *
 * E leitura de texto, nao analise semantica. Nao entende um registro feito em
 * outro arquivo nem passado por parametro. Erra para o lado de ACUSAR, que e
 * o lado certo: um falso positivo custa um comentario, um falso negativo
 * custa uma versao que ninguem tem.
 */

/** Tabelas de conteudo versionado, pelas entidades declaradas no contrato. */
const TABELAS_DE_CONTEUDO = [
  'properties',
  'projects',
  'services',
  'testimonials',
  'teamMembers',
  'faqs',
  'products',
  'categories',
  'galleries',
  'banners',
  'customRecords',
  'contentDocuments',
] as const;

/**
 * Arquivos onde uma escrita de conteudo PRECISA registrar versao.
 *
 * `lib/demo.ts` fica fora: ele monta a empresa de demonstracao do zero, e
 * versao do estado anterior de um registro que nao existia nao tem sentido.
 * Um historico de demonstracao tambem enganaria quem o visse.
 */
const SOB_VARREDURA = ['routes', 'lib/sync', 'lib/import'];

export interface Achado {
  arquivo: string;
  linha: number;
  tabela: string;
  operacao: string;
}

/** Varre um arquivo. Exportada para o proprio teste poder se testar. */
export function escritasSemVersao(src: string, arquivo: string): Achado[] {
  const achados: Achado[] = [];

  // Inicios de bloco: handler de rota, ou funcao exportada nas bibliotecas.
  const inicios = [
    ...src.matchAll(/app\.(get|post|put|patch|delete)\(/g),
    ...src.matchAll(/export (?:async )?function \w+/g),
  ]
    .map((m) => m.index!)
    .sort((a, b) => a - b);

  /*
    `insert` ENTRA NA VARREDURA, E NAO E DETALHE.

    A primeira versao olhava so `.update()` e `.delete()`. Duas gravacoes
    passaram por ela sem registrar versao -- as dos documentos, em
    `routes/modules.ts` e `routes/custom-modules.ts` --, porque sobrescrevem por
    `insert ... onConflictDoUpdate`. Em SQL e um `insert`; para o cliente e
    "editei o telefone da empresa".

    Entao a varredura aceita o insert puro (criar nao gera versao, nao havia
    estado anterior) e exige registro quando ha `onConflictDoUpdate` -- que e o
    que torna a gravacao uma sobrescrita.
  */
  const encontradas = [
    ...src.matchAll(/\.(update|delete)\(\s*schema\.(\w+)\s*\)/g),
    ...src.matchAll(/\.(insert)\(\s*schema\.(\w+)\s*\)/g),
  ].sort((a, b) => a.index! - b.index!);

  for (const m of encontradas) {
    const operacao = m[1]!;
    const tabela = m[2]!;
    if (!TABELAS_DE_CONTEUDO.includes(tabela as (typeof TABELAS_DE_CONTEUDO)[number])) continue;

    const anteriores = inicios.filter((i) => i <= m.index!);
    const inicio = anteriores.length > 0 ? anteriores[anteriores.length - 1]! : 0;
    const seguinte = inicios.find((i) => i > m.index!) ?? src.length;
    const bloco = src.slice(inicio, seguinte);

    /*
      Insert que nao sobrescreve nada e criacao: nao ha estado anterior para
      guardar, e exigir versao dele encheria o historico de linhas vazias.

      O limite e o `;` que fecha a instrucao, e nao um numero de caracteres. A
      primeira versao olhava 400 caracteres a frente -- e o `upsert` de
      `custom-modules.ts` tem o `onConflictDoUpdate` a 399. Um campo a mais no
      `.values({...})` desligaria a verificacao em silencio, que e o pior modo
      de uma guarda falhar.
    */
    if (operacao === 'insert') {
      const fim = src.indexOf(';', m.index!);
      const instrucao = src.slice(m.index!, fim === -1 ? src.length : fim);
      if (!instrucao.includes('onConflictDoUpdate')) continue;
    }

    /*
      Passa quando o bloco registra versao, OU quando ele recebe de quem o
      chamou a responsabilidade de registrar -- declarado por `registraVersao`
      no nome de um parametro ou numa chamada. A segunda forma existe para que
      um auxiliar chamado dentro de uma transacao nao precise duplicar o
      registro que o chamador ja faz.
    */
    const registra =
      bloco.includes('registrarVersao')
      || bloco.includes('versionarDoContexto')
      /* A exclusao atomica: apaga e versiona na mesma transacao. */
      || bloco.includes('apagarComVersao')
      /*
        `semVersao('motivo')` declara uma excecao DELIBERADA, com a razao
        escrita no proprio lugar. A alternativa -- uma lista de linhas isentas
        aqui -- envelhece longe do codigo: a linha muda de numero, o motivo se
        perde, e um ano depois ninguem sabe se era deliberado ou esquecimento.
      */
      || bloco.includes('semVersao(');

    if (!registra) {
      achados.push({
        arquivo,
        linha: src.slice(0, m.index!).split('\n').length,
        tabela,
        operacao,
      });
    }
  }

  return achados;
}

function arquivosSobVarredura(): string[] {
  const encontrados: string[] = [];
  const andar = (dir: string) => {
    for (const entrada of readdirSync(dir, { withFileTypes: true })) {
      const caminho = `${dir}/${entrada.name}`;
      if (entrada.isDirectory()) andar(caminho);
      else if (entrada.name.endsWith('.ts')) encontrados.push(caminho);
    }
  };
  for (const alvo of SOB_VARREDURA) andar(`apps/api/src/${alvo}`);
  return encontrados;
}

/**
 * Arquivos que AINDA NAO registram versao.
 *
 * A fiacao sao 41 pontos de escrita em 9 arquivos, e ela entra por partes --
 * com a varredura verde a cada passo, em vez de um commit gigante com teste
 * vermelho no meio.
 *
 * Esta lista e divida declarada, e ela NAO APODRECE: o segundo teste abaixo
 * exige que todo arquivo citado aqui realmente tenha achado. Fiar um arquivo
 * e esquecer de tira-lo da lista reprova -- entao a lista so encolhe.
 *
 * `lib/sync` tem razao propria para vir depois: o aplicador ja guarda
 * `revert_value` e ja sabe desfazer o que aplicou (ver `sync_changes`). O
 * historico ali acrescenta leitura, nao capacidade.
 */
const PENDENTES = [
  'apps/api/src/lib/sync/applier.ts',
  'apps/api/src/lib/import/apply.ts',
];

describe('cobertura do historico de conteudo', () => {
  it('toda escrita de conteudo registra versao, fora dos pendentes declarados', () => {
    const achados = arquivosSobVarredura()
      .filter((caminho) => !PENDENTES.includes(caminho))
      .flatMap((caminho) => escritasSemVersao(readFileSync(caminho, 'utf-8'), caminho));

    const relato = achados
      .map((a) => `  ${a.arquivo}:${a.linha} -> ${a.operacao} em ${a.tabela}`)
      .join('\n');

    expect(
      achados,
      achados.length === 0
        ? ''
        : 'Escrita de conteudo sem registrar versao. O historico ficaria com '
          + 'lacuna, e lacuna em historico so aparece quando alguem precisa '
          + `restaurar e nao pode:\n${relato}`,
    ).toHaveLength(0);
  });

  /*
    A LISTA DE PENDENTES NAO PODE APODRECER.

    Sem este teste, um arquivo fiado continuaria listado como pendente e a
    varredura deixaria de olha-lo para sempre -- uma isencao permanente criada
    por esquecimento, que e exatamente o tipo de buraco que esta suite existe
    para nao ter.
  */
  it('todo arquivo na lista de pendentes de fato ainda tem escrita sem versao', () => {
    const jaFiados = PENDENTES.filter(
      (caminho) => escritasSemVersao(readFileSync(caminho, 'utf-8'), caminho).length === 0,
    );
    expect(
      jaFiados,
      `Estes arquivos ja registram versao e devem sair de PENDENTES: ${jaFiados.join(', ')}`,
    ).toHaveLength(0);
  });

  /*
    O TESTE SE TESTA.

    Uma varredura que nao sabe acusar passaria por um arquivo vazio e daria a
    mesma sensacao de seguranca. Estes dois casos provam que ela distingue.
  */
  it('sabe acusar uma escrita sem versao', () => {
    const defeito = `
      app.patch('/x', async (c) => {
        await ctx.db.update(schema.properties).set({ title: 'x' }).where(eq(a, b));
      });
    `;
    expect(escritasSemVersao(defeito, 'falso.ts')).toHaveLength(1);
  });

  /*
    O CASO QUE A VARREDURA DEIXOU PASSAR UMA VEZ.

    Estes dois existem porque a lacuna foi real: dois documentos sobrescreviam
    conteudo do cliente por `upsert` e a varredura nao reclamava. Um teste que
    so cobre o que ja se sabia errar nao impede a repeticao.
  */
  it('acusa um upsert que sobrescreve sem versao', () => {
    const defeito = `
      app.put('/x', async (c) => {
        await ctx.db.insert(schema.contentDocuments).values({ a: 1 }).onConflictDoUpdate({
          target: [schema.contentDocuments.siteId],
          set: { a: 1 },
        });
      });
    `;
    expect(escritasSemVersao(defeito, 'falso.ts')).toHaveLength(1);
  });

  it('nao acusa um insert que so cria', () => {
    const criacao = `
      app.post('/x', async (c) => {
        await ctx.db.insert(schema.properties).values({ title: 'x' }).returning();
      });
    `;
    expect(escritasSemVersao(criacao, 'falso.ts')).toHaveLength(0);
  });

  it('aceita uma escrita que registra versao', () => {
    const correto = `
      app.patch('/x', async (c) => {
        await registrarVersao({ db: ctx.db, anterior: atual });
        await ctx.db.update(schema.properties).set({ title: 'x' }).where(eq(a, b));
      });
    `;
    expect(escritasSemVersao(correto, 'falso.ts')).toHaveLength(0);
  });
});
