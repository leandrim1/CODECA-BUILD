import { randomUUID } from 'node:crypto';
import { ORIGENS_DE_ALTERACAO, type OrigemDaAlteracao } from '@codeca/shared';

/**
 * Como uma escrita feita POR DENTRO declara a sua origem no historico.
 *
 * ## O problema
 *
 * A CODECA Intelligence nao escreve conteudo: ela despacha a requisicao para
 * a MESMA rota que o painel usa (ver `lib/inteligencia/aplicar.ts`). Isso e o
 * que garante uma unica porta de escrita -- e tem um efeito colateral: a rota
 * nao sabe que o pedido veio da Intelligence, e grava a versao com origem
 * `painel`.
 *
 * ## Por que nao um cabecalho simples
 *
 * Porque qualquer pessoa autenticada poderia enviar
 * `x-codeca-origem-interna: assistente` do navegador e carimbar a propria
 * edicao como se fosse da IA. O estrago e pequeno -- e o historico dela --,
 * mas a migracao do historico diz, com todas as letras, que atribuir uma
 * alteracao a quem nao a fez e pior que nao ter historico. Vale para a pessoa
 * e vale para a origem.
 *
 * ## O selo
 *
 * Um valor aleatorio por PROCESSO, gerado na carga do modulo. O despacho
 * interno acontece no mesmo processo (`app.fetch`, sem rede), entao o selo
 * confere; um cabecalho vindo de fora nao tem como conferir, porque o valor
 * nunca sai daqui -- nao vai para resposta, registro nem tela.
 *
 * Reiniciar o processo troca o selo, e isso nao quebra nada: o selo so vive
 * durante uma requisicao.
 */
const SELO = randomUUID();

export const CABECALHO_DE_ORIGEM = 'x-codeca-origem-interna';

/** O valor do cabecalho para uma escrita interna com esta origem. */
export function selarOrigem(origem: OrigemDaAlteracao): string {
  return `${SELO}.${origem}`;
}

/**
 * A origem declarada por um despacho interno deste processo, ou `null`.
 *
 * `null` para cabecalho ausente, selo errado e origem desconhecida -- os tres
 * levam ao padrao `painel`, que e o que a escrita pela tela e.
 */
export function origemInterna(valor: string | undefined | null): OrigemDaAlteracao | null {
  if (!valor) return null;
  const corte = valor.indexOf('.');
  if (corte <= 0) return null;
  if (valor.slice(0, corte) !== SELO) return null;
  const origem = valor.slice(corte + 1);
  return (ORIGENS_DE_ALTERACAO as readonly string[]).includes(origem)
    ? (origem as OrigemDaAlteracao)
    : null;
}
