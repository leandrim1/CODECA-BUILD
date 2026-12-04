import { useState } from 'react';
import { History, RotateCcw } from 'lucide-react';
import { Alert, Badge, Button, Modal, useToast } from '@codeca/ui';
import {
  NOME_DA_ENTIDADE,
  NOME_DA_ORIGEM,
  type EntidadeVersionada,
  type OrigemDaAlteracao,
} from '@codeca/shared';
import { useAuth, useTenantId } from '../hooks/useAuth.js';
import { useMutation, useResource } from '../hooks/useResource.js';
import { historicoApi } from '../services/endpoints.js';
import { ResourcePanel } from './ResourcePanel.js';

/**
 * O historico de um registro de conteudo: ver como estava, e voltar.
 *
 * ## Um componente, e nao doze telas
 *
 * Sao doze entidades versionadas. Uma tela de historico por modulo seriam doze
 * copias da mesma lista, que divergem na primeira correcao feita so em uma --
 * o mesmo raciocinio que levou as regras dos tipos de conteudo para uma
 * biblioteca na etapa 3. As rotas sao genericas (`entityType` + `entityId`), e
 * este componente tambem.
 *
 * Quem acopla usa `BotaoDeHistorico` -- uma linha nas acoes da linha da tabela.
 * `HistoricoDoConteudo` e o corpo, para quem quiser o historico na propria
 * pagina.
 *
 * ## O que a tela diz, e por que
 *
 * **Quantas versoes a plataforma guarda.** O teto e vinte, e o cliente ve o
 * numero. Um historico que finge ser infinito e desonesto: a pessoa descobre o
 * contrario no dia em que procura a versao de tres semanas atras.
 *
 * **De onde veio a alteracao.** Painel, sincronizacao, importacao, assistente
 * de IA, equipe CODECA, restauracao. "Quem" sozinho nao responde: uma gravacao
 * da sincronizacao tem um usuario que a aprovou, mas o valor veio do site de
 * origem.
 *
 * **O que a restauracao nao conseguiu trazer de volta.** Se o tipo de conteudo
 * nao tem mais um campo, a restauracao o ignora -- e dizer isso e melhor que
 * deixar a pessoa acreditar que o registro ficou exatamente como estava.
 */
export function HistoricoDoConteudo({
  entityType,
  entityId,
  onRestaurado,
}: {
  entityType: EntidadeVersionada;
  entityId: string;
  /** Para a tela dona recarregar a lista depois de voltar uma versao. */
  onRestaurado?: () => void;
}) {
  /*
    A empresa vem do contexto, e nao de uma prop. Doze telas passando o
    identificador seriam doze chances de passar o da empresa errada -- e ainda
    que a rota recuse (o contexto do servidor manda, nao o endereco), a tela
    pediria o historico de quem nao e para pedir.
  */
  const tenantId = useTenantId();
  const toast = useToast();
  const { can } = useAuth();
  /*
    Ler e `content:read`; voltar uma versao e `content:write` -- a mesma divisao
    que a rota aplica. A tela esconde o botao de quem nao pode, e quem chamar a
    rota direto recebe a recusa dela: a garantia nao esta aqui.
  */
  const podeRestaurar = can('content:write');

  const [pagina, setPagina] = useState(1);
  const [confirmando, setConfirmando] = useState<string | null>(null);
  const [vendo, setVendo] = useState<string | null>(null);

  const historico = useResource(
    'historicoApi.lista',
    () => historicoApi.lista(tenantId, entityType, entityId, pagina),
    [tenantId, entityType, entityId, pagina],
  );

  /*
    `keepPrevious: false` nao e detalhe de estilo. O padrao do hook e manter a
    resposta anterior enquanto a nova chega -- certo para filtro e paginacao,
    errado aqui: mostraria o instantaneo de UMA versao sob a data de outra, e
    quem fosse restaurar decidiria pelo texto errado.
  */
  const detalhe = useResource(
    'historicoApi.versao',
    () =>
      vendo === null
        ? Promise.reject(new Error('Nenhuma versão aberta.'))
        : historicoApi.versao(tenantId, vendo),
    [tenantId, vendo],
    { enabled: vendo !== null, keepPrevious: false },
  );

  const restaurar = useMutation((versaoId: string) => historicoApi.restaurar(tenantId, versaoId), {
    onSuccess: (r) => {
      setConfirmando(null);
      setVendo(null);
      historico.reload();
      onRestaurado?.();

      if (r.camposIgnorados.length > 0) {
        /*
          Avisa, em vez de fingir. Um campo que o tipo de conteudo nao tem mais
          nao volta, e esconder isso faria a pessoa acreditar que o registro
          ficou identico ao daquela versao.
        */
        toast.success(
          'Versão restaurada, com ressalva',
          `${r.camposRestaurados.length} campo(s) voltaram. Estes não existem mais e foram ignorados: ${r.camposIgnorados.join(', ')}.`,
        );
      } else {
        toast.success('Versão restaurada', 'O conteúdo voltou ao estado daquela versão.');
      }
    },
    onError: (e) => {
      setConfirmando(null);
      toast.error('Não foi possível restaurar', e.message);
    },
  });

  return (
    <div className="grid gap-3">
      <ResourcePanel resource={historico}>
        {(dados) =>
          dados.items.length === 0 ? (
            <p className="py-6 text-center text-sm text-slate-600">
              Nenhuma alteração registrada ainda. O histórico começa na primeira edição — criar o
              registro não gera versão, porque não havia estado anterior para guardar.
            </p>
          ) : (
            <>
              <p className="text-xs text-slate-500">
                {dados.total} alteração(ões) registrada(s). A plataforma guarda as {dados.maxVersoes}{' '}
                mais recentes de cada registro.
              </p>

              {dados.items.map((versao) => (
                <div key={versao.id} className="grid gap-2 rounded-xl border border-slate-200 p-3">
                  <div className="flex flex-wrap items-start justify-between gap-2">
                    <div className="min-w-0">
                      <p className="text-sm font-medium text-slate-900">{quando(versao.criadaEm)}</p>
                      <p className="mt-0.5 text-xs text-slate-600 [overflow-wrap:anywhere]">
                        {versao.autor || 'Autor não registrado'}
                      </p>
                    </div>
                    <Badge tone={versao.origem === 'assistente' ? 'warning' : 'neutral'}>
                      {NOME_DA_ORIGEM[versao.origem as OrigemDaAlteracao] ?? versao.origem}
                    </Badge>
                  </div>

                  <p className="text-xs text-slate-600 [overflow-wrap:anywhere]">
                    {versao.camposAlterados.length > 0
                      ? `Mudou: ${versao.camposAlterados.join(', ')}`
                      : 'Registro excluído — o estado inteiro ficou guardado nesta versão.'}
                  </p>

                  <div className="flex flex-wrap gap-2">
                    <Button
                      variant="ghost"
                      size="sm"
                      onClick={() => setVendo(vendo === versao.id ? null : versao.id)}
                    >
                      {vendo === versao.id ? 'Fechar' : 'Ver como estava'}
                    </Button>
                    {podeRestaurar ? (
                      <Button
                        variant="outline"
                        size="sm"
                        icon={<RotateCcw aria-hidden="true" className="size-3.5" />}
                        onClick={() => setConfirmando(versao.id)}
                      >
                        Voltar para esta
                      </Button>
                    ) : null}
                  </div>

                  {vendo === versao.id ? (
                    <ResourcePanel
                      resource={detalhe}
                      skeleton={<div className="h-20 animate-pulse rounded-lg bg-slate-100" />}
                    >
                      {(d) => (
                        <dl className="grid gap-1.5 rounded-lg bg-slate-50 p-3 text-sm">
                          {/*
                            So os campos que AQUELA gravacao tocou.

                            O instantaneo tem o registro inteiro, mas mostrar
                            quarenta campos iguais e um diferente obrigaria quem
                            le a procurar. Na exclusao nao ha campo alterado, e
                            ai o registro todo e justamente o que interessa.
                          */}
                          {(d.versao.camposAlterados.length > 0
                            ? d.versao.camposAlterados
                            : Object.keys(d.versao.instantaneo)
                          ).map((campo) => (
                            <div key={campo} className="grid gap-0.5">
                              <dt className="text-xs font-medium uppercase tracking-wide text-slate-500">
                                {campo}
                              </dt>
                              <dd className="text-slate-800 [overflow-wrap:anywhere]">
                                {legivel(d.versao.instantaneo[campo])}
                              </dd>
                            </div>
                          ))}
                        </dl>
                      )}
                    </ResourcePanel>
                  ) : null}
                </div>
              ))}

              {dados.totalPages > 1 ? (
                <div className="flex items-center justify-between gap-2">
                  <p className="text-xs text-slate-500">
                    Página {dados.page} de {dados.totalPages}
                  </p>
                  <div className="flex gap-1.5">
                    <Button
                      variant="outline"
                      size="sm"
                      disabled={dados.page <= 1}
                      onClick={() => setPagina(dados.page - 1)}
                    >
                      Anterior
                    </Button>
                    <Button
                      variant="outline"
                      size="sm"
                      disabled={dados.page >= dados.totalPages}
                      onClick={() => setPagina(dados.page + 1)}
                    >
                      Próxima
                    </Button>
                  </div>
                </div>
              ) : null}
            </>
          )
        }
      </ResourcePanel>

      {!podeRestaurar ? (
        <Alert tone="info">
          Você pode ver o histórico, mas não voltar a uma versão: isso muda o que o site serve e
          exige permissão de escrita no conteúdo.
        </Alert>
      ) : null}

      {/*
        A CONFIRMACAO FICA AQUI, E NAO NA TELA QUE ACOPLA.

        A especificacao pede confirmacao para restaurar; deixar isso para quem
        acopla seriam doze chances de esquecer. Quem recusa de fato e o schema da
        rota -- sem `confirmado: true`, 422 --, e isto e a pergunta que a pessoa
        merece ver antes.

        E um aviso no lugar de `ConfirmDialog` de proposito: este corpo roda
        dentro do modal de historico, e `ConfirmDialog` monta um `<dialog>`
        proprio com o mesmo `aria-labelledby="modal-title"` do modal que ja esta
        aberto -- dois titulos com o mesmo id, e o leitor de tela anuncia o
        errado.
      */}
      {confirmando !== null ? (
        <Alert tone="warning" title="Voltar o conteúdo para esta versão?">
          <p>
            O conteúdo atual será substituído pelo desta versão, e o site passa a servir o valor
            antigo. O estado de agora vira uma versão nova, então dá para voltar atrás.
          </p>
          <div className="mt-3 flex flex-wrap gap-2">
            <Button
              size="sm"
              loading={restaurar.loading}
              onClick={() => void restaurar.run(confirmando)}
            >
              Voltar para esta versão
            </Button>
            <Button
              variant="outline"
              size="sm"
              disabled={restaurar.loading}
              onClick={() => setConfirmando(null)}
            >
              Cancelar
            </Button>
          </div>
        </Alert>
      ) : null}
    </div>
  );
}

/**
 * O botao que abre o historico de um registro, com o modal junto.
 *
 * E o que as telas de conteudo acoplam: uma linha nas acoes da linha da tabela,
 * do mesmo tamanho dos botoes de editar e excluir. O estado de aberto fica
 * aqui, e nao na tela, para que acoplar o historico nao obrigue cada uma das
 * doze telas a declarar um `useState` proprio.
 */
export function BotaoDeHistorico({
  entityType,
  entityId,
  rotulo,
  onRestaurado,
}: {
  entityType: EntidadeVersionada;
  entityId: string;
  /** O nome do registro, para o rotulo acessivel e o titulo do modal. */
  rotulo: string;
  onRestaurado?: () => void;
}) {
  const [aberto, setAberto] = useState(false);

  return (
    <>
      <Button
        variant="ghost"
        size="icon"
        aria-label={`Histórico de ${rotulo}`}
        title="Histórico de alterações"
        onClick={() => setAberto(true)}
      >
        <History aria-hidden="true" className="size-3.5" />
      </Button>
      {/*
        Montado so quando aberto: cada linha da tabela traz um destes, e manter
        vinte historicos vivos faria vinte consultas que ninguem pediu.
      */}
      {aberto ? (
        <Modal
          open
          onClose={() => setAberto(false)}
          title="Histórico de alterações"
          description={`${NOME_DA_ENTIDADE[entityType]}: ${rotulo}`}
          size="lg"
        >
          <HistoricoDoConteudo
            entityType={entityType}
            entityId={entityId}
            {...(onRestaurado ? { onRestaurado } : {})}
          />
        </Modal>
      ) : null}
    </>
  );
}

const quando = (iso: string) =>
  new Date(iso).toLocaleString('pt-BR', {
    day: '2-digit',
    month: '2-digit',
    year: 'numeric',
    hour: '2-digit',
    minute: '2-digit',
  });

/**
 * O valor de um campo, como texto.
 *
 * Objetos e listas aparecem em JSON: sao campos proprios e galerias, e inventar
 * um formato por tipo daria a impressao de que a tela entende o conteudo de
 * cada modulo. Vazio aparece como travessao, porque `''` e `null` significam a
 * mesma coisa para quem le -- nao havia valor.
 */
function legivel(valor: unknown): string {
  if (valor === null || valor === undefined || valor === '') return '—';
  if (typeof valor === 'boolean') return valor ? 'Sim' : 'Não';
  if (typeof valor === 'object') return JSON.stringify(valor);
  return String(valor);
}
