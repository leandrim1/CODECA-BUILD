import { readFileSync, readdirSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { ENTIDADES_VERSIONADAS, NOME_DA_ENTIDADE } from '@codeca/shared';

/**
 * Toda entidade versionada tem onde o cliente ver o historico dela.
 *
 * ## O que este teste impede
 *
 * Gravar versao e metade do trabalho. Historico que existe no banco e nao tem
 * tela e pior que nao ter: o custo foi pago, o cliente continua sem poder
 * desfazer nada, e ninguem percebe -- a API responde 200 para uma tela que
 * ninguem abre.
 *
 * Em particular, ele falha quando uma entidade nova entra em
 * `ENTIDADES_VERSIONADAS` sem a tela correspondente. A lista do contrato passa
 * a puxar a interface, em vez de as duas andarem separadas.
 *
 * ## Por que varredura, e nao uma lista escrita a mao
 *
 * Mesma razao de `cobertura-do-historico.test.ts` e de
 * `isolamento-das-consultas.test.ts`: uma lista mantida a mao envelhece. Aqui a
 * lista de entidades vem do proprio contrato (`ENTIDADES_VERSIONADAS`), e os
 * acoplamentos vem de ler as telas.
 */

/** Onde as telas do painel do cliente vivem. */
const TELAS = 'apps/web/src/dashboard';

function arquivosDeTela(): string[] {
  const encontrados: string[] = [];
  const andar = (dir: string) => {
    for (const entrada of readdirSync(dir, { withFileTypes: true })) {
      const caminho = `${dir}/${entrada.name}`;
      if (entrada.isDirectory()) andar(caminho);
      else if (entrada.name.endsWith('.tsx') && !entrada.name.endsWith('.test.tsx')) {
        encontrados.push(caminho);
      }
    }
  };
  andar(TELAS);
  return encontrados;
}

/** Quais entidades cada tela oferece histórico, lendo o `entityType` passado. */
export function entidadesAcopladas(fontes: Array<{ arquivo: string; src: string }>): Map<string, string[]> {
  const mapa = new Map<string, string[]>();
  for (const { arquivo, src } of fontes) {
    // Só conta dentro de um `<BotaoDeHistorico ...>`: um `entityType` solto em
    // outro componente não dá tela de histórico a ninguém.
    for (const bloco of src.matchAll(/<BotaoDeHistorico[\s\S]{0,400}?\/>/g)) {
      const m = /entityType="(\w+)"/.exec(bloco[0]);
      if (!m) continue;
      const atual = mapa.get(m[1]!) ?? [];
      atual.push(arquivo);
      mapa.set(m[1]!, atual);
    }
  }
  return mapa;
}

describe('historico nas telas do painel', () => {
  const fontes = arquivosDeTela().map((arquivo) => ({
    arquivo,
    src: readFileSync(arquivo, 'utf-8'),
  }));

  it('toda entidade versionada tem tela que mostra o historico dela', () => {
    const acopladas = entidadesAcopladas(fontes);
    const faltando = ENTIDADES_VERSIONADAS.filter((e) => !acopladas.has(e));

    expect(
      faltando,
      faltando.length === 0
        ? ''
        : 'Estas entidades guardam versao e o cliente nao tem onde ver: '
          + faltando.map((e) => `${e} (${NOME_DA_ENTIDADE[e]})`).join(', ')
          + '. Acople `BotaoDeHistorico` na tela correspondente.',
    ).toHaveLength(0);
  });

  it('nenhuma tela oferece historico de entidade que o contrato nao versiona', () => {
    const acopladas = [...entidadesAcopladas(fontes).entries()];
    const invalidas = acopladas.filter(
      ([tipo]) => !(ENTIDADES_VERSIONADAS as readonly string[]).includes(tipo),
    );
    /*
      A rota responde 404 para tipo fora da lista. Uma tela que pede um tipo
      invalido mostraria erro ao cliente num botao que parece funcionar.
    */
    expect(
      invalidas.map(([tipo, arquivos]) => `${tipo} em ${arquivos.join(', ')}`),
      'Tipo de entidade que o contrato nao conhece: a rota responde 404',
    ).toHaveLength(0);
  });

  /*
    A VARREDURA SE TESTA.

    Uma leitura que nao sabe achar nada passaria por um diretorio vazio e daria
    a mesma sensacao de cobertura.
  */
  it('sabe ler o `entityType` de um acoplamento', () => {
    const tela = `
      <BotaoDeHistorico
        entityType="property"
        entityId={imovel.id}
        rotulo={imovel.title}
      />
    `;
    expect([...entidadesAcopladas([{ arquivo: 'falso.tsx', src: tela }]).keys()]).toEqual([
      'property',
    ]);
  });

  it('nao conta `entityType` fora de um BotaoDeHistorico', () => {
    const tela = `const x = { entityType: "property" }; <OutroComponente entityType="project" />`;
    expect(entidadesAcopladas([{ arquivo: 'falso.tsx', src: tela }]).size).toBe(0);
  });
});
