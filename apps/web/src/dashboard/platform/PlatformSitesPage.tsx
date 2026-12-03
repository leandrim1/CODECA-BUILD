import { useEffect, useMemo, useState } from 'react';
import { DemoTransition } from '../DemoPanels.js';
import { Copy, KeyRound, Plus, RotateCw, Save, Trash2 } from 'lucide-react';
import {
  CONSENT_CATEGORIES,
  CONSENT_CATEGORY_LABELS,
  CUSTOM_FIELD_TYPES,
  CUSTOM_FIELD_TYPE_LABELS,
  SAFE_ICONS,
  DELIVERY_STATE_LABELS,
  MODULE_REGISTRY,
  formatDateTime,
  type ConsentCategory,
  type ConsentTool,
  type ModuleKey,
  type SiteCookieSettings,
} from '@codeca/shared';
import {
  Alert,
  Badge,
  Button,
  Card,
  CardBody,
  CardHeader,
  ConfirmDialog,
  DataTable,
  Modal,
  PageHeader,
  Pagination,
  Select,
  Switch,
  Tabs,
  TextArea,
  TextInput,
  useToast,
  type Column,
} from '@codeca/ui';
import { useResource, useMutation } from '../../hooks/useResource.js';
import { platformApi, platformSiteApi } from '../../services/endpoints.js';
import { ResourcePanel } from '../../components/ResourcePanel.js';
import { SafeIcon } from '../../components/SafeIcon.js';
import type {
  CustomFieldRow,
  CustomModuleView,
  DomainHosting,
  IssuedKey,
  SiteApiKeyRow,
  SiteModuleView,
  SiteStatus,
  SiteWebhookRow,
} from '../../types/index.js';

/**
 * Configuracao dos sites pela CODECA IA.
 *
 * Reune num lugar so o que antes exigia chamadas de API soltas: identidade do
 * projeto, modulos que o cliente enxerga, campos que ele pode editar, origens
 * autorizadas e credenciais de integracao.
 */

const STATUS_LABELS: Record<SiteStatus, string> = {
  draft: 'Em desenvolvimento',
  active: 'No ar',
  suspended: 'Suspenso',
  archived: 'Arquivado',
};

const ABAS = [
  { id: 'identidade', label: 'Identidade' },
  { id: 'proprios', label: 'Módulos do projeto' },
  { id: 'campos', label: 'Campos do projeto' },
  { id: 'modulos', label: 'Módulos e campos' },
  { id: 'origens', label: 'Origens' },
  { id: 'cookies', label: 'Cookies' },
  { id: 'chaves', label: 'Chaves' },
  { id: 'avisos', label: 'Avisos de publicação' },
] as const;

export function PlatformSitesPage() {
  /*
    A LISTA E PAGINADA, E A BUSCA ACONTECE NO SERVIDOR.

    Esta tela carregava todos os sites da plataforma de uma vez -- uma linha
    por site de cliente. Filtrar no navegador exigiria carregar tudo antes, o
    que e justamente o que nao escala: a busca vai na consulta.
  */
  const [pagina, setPagina] = useState(1);
  const [busca, setBusca] = useState('');
  const [buscaAplicada, setBuscaAplicada] = useState('');

  const sites = useResource(
    'platformSiteApi.list',
    () => platformSiteApi.list({ page: pagina, busca: buscaAplicada }),
    [pagina, buscaAplicada],
  );
  const [siteId, setSiteId] = useState<string | null>(null);

  const colunas: Array<Column<{ id: string; name: string; tenantName: string; status: SiteStatus; segment: string | null }>> = [
    {
      key: 'name',
      header: 'Site',
      render: (row) => (
        <div className="min-w-0">
          <p className="truncate font-medium text-slate-900">{row.name}</p>
          <p className="truncate text-xs text-slate-500">{row.tenantName}</p>
        </div>
      ),
    },
    {
      key: 'segment',
      header: 'Segmento',
      hideOnMobile: true,
      render: (row) => <span className="text-xs text-slate-600">{row.segment ?? '—'}</span>,
    },
    {
      key: 'status',
      header: 'Situação',
      render: (row) => (
        <Badge tone={row.status === 'active' ? 'success' : row.status === 'suspended' ? 'danger' : 'neutral'}>
          {STATUS_LABELS[row.status]}
        </Badge>
      ),
    },
    {
      key: 'acao',
      header: '',
      render: (row) => (
        <Button variant="outline" size="sm" onClick={() => setSiteId(row.id)}>
          Configurar
        </Button>
      ),
    },
  ];

  return (
    // `panel-shell` da a largura maxima e o respiro lateral que as outras oito
    // telas da plataforma ja tinham. Sem ele, titulo e tabela encostavam na
    // borda esquerda da janela.
    <div className="panel-shell space-y-6">
      <PageHeader
        title="Sites"
        description="Projetos integrados a plataforma. Configure módulos, campos editáveis, origens e credenciais."
      />

      <form
        className="flex flex-wrap gap-2"
        onSubmit={(e) => {
          e.preventDefault();
          // Voltar para a primeira pagina: buscar na pagina 7 e nao achar nada
          // parece lista vazia, e nao resultado de outra pagina.
          setPagina(1);
          setBuscaAplicada(busca.trim());
        }}
      >
        <input
          value={busca}
          onChange={(e) => setBusca(e.target.value)}
          placeholder="Buscar por site ou empresa"
          maxLength={120}
          className="min-w-0 flex-1 rounded-xl border border-slate-200 bg-white px-3 py-2 text-sm text-slate-900"
        />
        <Button type="submit" variant="secondary">
          Buscar
        </Button>
        {buscaAplicada !== '' ? (
          <Button
            type="button"
            variant="ghost"
            onClick={() => {
              setBusca('');
              setBuscaAplicada('');
              setPagina(1);
            }}
          >
            Limpar
          </Button>
        ) : null}
      </form>

      <ResourcePanel resource={sites}>
        {(data) => (
          <Card>
            <DataTable
              columns={colunas}
              rows={data.items}
              rowKey={(row) => row.id}
              empty={
                buscaAplicada === ''
                  ? 'Nenhum site cadastrado ainda.'
                  : `Nenhum site encontrado para “${buscaAplicada}”.`
              }
            />
            <Pagination
              page={data.page}
              totalPages={data.totalPages}
              total={data.total}
              onChange={setPagina}
            />
          </Card>
        )}
      </ResourcePanel>

      {siteId ? <ConfiguracaoDoSite siteId={siteId} onClose={() => setSiteId(null)} /> : null}
    </div>
  );
}

function ConfiguracaoDoSite({ siteId, onClose }: { siteId: string; onClose: () => void }) {
  const [aba, setAba] = useState<string>('identidade');
  const detalhe = useResource('platformSiteApi.detail', () => platformSiteApi.detail(siteId), [siteId], { fresh: true });

  return (
    <Card>
      <CardHeader
        title="Configuração do site"
        description="O cliente só enxerga o que estiver habilitado aqui."
        actions={
          <Button variant="ghost" onClick={onClose}>
            Fechar
          </Button>
        }
      />
      <CardBody className="space-y-5">
        {/* So aparece em site que ainda e demonstracao da avaliacao. */}
        <DemoTransition siteId={siteId} onDone={() => void detalhe.reload()} />

        <Tabs items={ABAS} active={aba} onChange={setAba} />

        <ResourcePanel resource={detalhe}>
          {(data) => (
            <>
              {aba === 'identidade' ? (
                <AbaIdentidade
                  siteId={siteId}
                  site={data.site}
                  hosting={data.hosting}
                  onSaved={() => void detalhe.reload()}
                />
              ) : null}
              {aba === 'proprios' ? (
                <AbaModulosProprios siteId={siteId} onSaved={() => void detalhe.reload()} />
              ) : null}
              {aba === 'campos' ? (
                <AbaCampos siteId={siteId} modules={data.modules} onSaved={() => void detalhe.reload()} />
              ) : null}
              {aba === 'modulos' ? (
                <AbaModulos siteId={siteId} modules={data.modules} onSaved={() => void detalhe.reload()} />
              ) : null}
              {aba === 'origens' ? <AbaOrigens siteId={siteId} /> : null}
              {aba === 'cookies' ? <AbaCookies siteId={siteId} /> : null}
              {aba === 'chaves' ? <AbaChaves siteId={siteId} /> : null}
              {aba === 'avisos' ? <AbaAvisos siteId={siteId} /> : null}
            </>
          )}
        </ResourcePanel>
      </CardBody>
    </Card>
  );
}

// ------------------------------------------------------------- identidade

function AbaIdentidade({
  siteId,
  site,
  hosting,
  onSaved,
}: {
  siteId: string;
  site: {
    name: string;
    status: SiteStatus;
    internalNotes: string;
    slug: string;
    segmentId: string | null;
    hostingProjectId: string | null;
  };
  hosting: DomainHosting;
  onSaved: () => void;
}) {
  const toast = useToast();
  const [name, setName] = useState(site.name);
  const [status, setStatus] = useState<SiteStatus>(site.status);
  const [internalNotes, setInternalNotes] = useState(site.internalNotes);
  const [segmentId, setSegmentId] = useState<string>(site.segmentId ?? '');
  const [hostingProjectId, setHostingProjectId] = useState<string>(site.hostingProjectId ?? '');
  const segmentos = useResource('platformApi.segments', () => platformApi.segments(), []);

  /**
   * O campo so e travado quando **o plano** nao inclui hospedagem.
   *
   * Nao quando o projeto esta vazio -- esse e justamente o caso em que a
   * CODECA IA vem preenche-lo. E quem ja tem um projeto configurado consegue
   * limpar mesmo depois de um downgrade: desvincular nunca da algo a mais.
   */
  const planoSemHospedagem = hosting.reason === 'plan_without_hosting';
  const campoTravado = planoSemHospedagem && !site.hostingProjectId;
  const hostingMudou = hostingProjectId.trim() !== (site.hostingProjectId ?? '');

  const salvar = useMutation(
    () =>
      platformSiteApi.update(siteId, {
        name,
        status,
        internalNotes,
        segmentId: segmentId === '' ? null : segmentId,
        // So vai quando mudou. A API trata ausente como "nao mexa", e enviar o
        // valor de sempre a cada salvamento faria esta tela, aberta ha horas,
        // desfazer uma troca feita em outra aba.
        ...(hostingMudou
          ? { hostingProjectId: hostingProjectId.trim() === '' ? null : hostingProjectId.trim() }
          : {}),
      }),
    {
      onSuccess: () => {
        toast.success('Site atualizado');
        onSaved();
      },
      onError: (error) => toast.error('Não foi possível salvar', error.message),
    },
  );

  /**
   * Aplicar o segmento e um pedido separado da gravacao.
   *
   * Trocar o segmento corrige a classificacao do projeto; aplicar o conjunto
   * reconfigura um site em producao. Juntar as duas coisas faria a segunda
   * acontecer sem ninguem ter pedido.
   */
  const aplicar = useMutation(() => platformSiteApi.applySegment(siteId), {
    onSuccess: (resultado) => {
      const ligados = resultado.enabled;
      toast.success(
        ligados.length === 0
          ? 'Nada a mudar: o site já tem os módulos do segmento'
          : `${ligados.length} módulo(s) habilitado(s)`,
      );
      onSaved();
    },
    onError: (error) => toast.error('Não foi possível aplicar', error.message),
  });

  const atual = segmentos.data?.items.find((item) => item.id === segmentId) ?? null;
  const salvo = segmentId === (site.segmentId ?? '');

  return (
    <div className="grid gap-4 md:max-w-2xl">
      <TextInput label="Nome do projeto" value={name} onChange={(e) => setName(e.target.value)} />
      <Select
        label="Situação"
        value={status}
        onChange={(e) => setStatus(e.target.value as SiteStatus)}
        options={Object.entries(STATUS_LABELS).map(([value, label]) => ({ value, label }))}
        hint="Em desenvolvimento até a integração do site ficar pronta."
      />

      <Select
        label="Segmento"
        value={segmentId}
        onChange={(e) => setSegmentId(e.target.value)}
        options={[
          { value: '', label: 'Sem segmento' },
          ...(segmentos.data?.items ?? [])
            // Um inativo que o site ja usa continua na lista: senao a tela
            // mostraria "Sem segmento" para um site que tem um.
            .filter((item) => item.isActive || item.id === site.segmentId)
            .map((item) => ({
              value: item.id,
              label: item.isActive ? item.name : `${item.name} (inativo)`,
            })),
        ]}
        hint="Classifica o projeto. Trocar aqui não mexe nos módulos do site."
      />

      <div className="grid gap-2">
        <TextInput
          label="Projeto de hospedagem (Vercel)"
          value={hostingProjectId}
          placeholder="prj_..."
          disabled={campoTravado}
          onChange={(e) => setHostingProjectId(e.target.value)}
          hint="Onde o site deste cliente está hospedado. Com ele, a plataforma gerencia o domínio na Vercel."
        />
        {/*
          Dizer o motivo, nao so desabilitar: "o plano nao inclui hospedagem" e
          uma informacao que se pode agir sobre; um campo cinza e um enigma.
        */}
        {campoTravado ? (
          <Alert tone="info" title="O plano desta empresa não inclui hospedagem">
            Sem hospedagem incluída a plataforma só <strong>registra</strong> os domínios dela e não
            toca na Vercel. Para gerenciar o domínio aqui, troque para um plano que inclua
            hospedagem.
          </Alert>
        ) : hosting.managed ? (
          <p className="text-xs text-emerald-700">
            Domínios deste site são gerenciados pela plataforma.
          </p>
        ) : (
          <p className="text-xs text-slate-500">
            Sem projeto configurado, os domínios deste site ficam apenas registrados.
          </p>
        )}
      </div>

      <TextArea
        label="Anotações internas"
        value={internalNotes}
        rows={3}
        hint="Visível apenas para a CODECA IA. O cliente nunca vê este campo."
        onChange={(e) => setInternalNotes(e.target.value)}
      />
      <div>
        <Button
          onClick={() => void salvar.run(undefined)}
          loading={salvar.loading}
          icon={<Save aria-hidden="true" className="size-4" />}
        >
          Salvar
        </Button>
      </div>

      {atual ? (
        <div className="grid gap-2 rounded-lg border border-slate-200 p-4">
          <p className="text-sm font-medium text-slate-800">
            Aplicar os módulos de {atual.name} a este site
          </p>
          <p className="text-sm text-slate-600">
            Habilita o que o segmento traz e <strong>não desliga nada</strong>. Desligar um módulo
            em uso e decisão da aba Módulos, onde dá para ver o que está ligado.
          </p>
          {atual.defaultModules.length > 0 ? (
            <ul className="flex flex-wrap gap-1.5">
              {atual.defaultModules.map((key) => (
                <li key={key} className="rounded-md bg-slate-100 px-2 py-0.5 text-xs text-slate-600">
                  {MODULE_REGISTRY[key].name}
                </li>
              ))}
            </ul>
          ) : (
            <p className="text-sm text-amber-700">
              Este segmento não tem módulo padrão definido.
            </p>
          )}
          <div>
            <Button
              variant="outline"
              size="sm"
              loading={aplicar.loading}
              disabled={!salvo || atual.defaultModules.length === 0}
              onClick={() => void aplicar.run(undefined)}
            >
              Aplicar segmento
            </Button>
            {salvo ? null : (
              <p className="mt-1.5 text-xs text-slate-500">
                Salve a troca de segmento antes de aplicar.
              </p>
            )}
          </div>
        </div>
      ) : null}
    </div>
  );
}

// ---------------------------------------------------------------- modulos

function AbaModulos({
  siteId,
  modules,
  onSaved,
}: {
  siteId: string;
  modules: SiteModuleView[];
  onSaved: () => void;
}) {
  const toast = useToast();
  const [estado, setEstado] = useState(modules);
  useEffect(() => setEstado(modules), [modules]);

  const salvar = useMutation(
    () =>
      platformSiteApi.saveModules(siteId, {
        modules: estado.map((m) => ({ key: m.key, enabled: m.enabled, settings: m.settings })),
        // Enviamos a politica inteira; o servidor guarda so o que difere do
        // padrao do registro.
        fieldPolicies: estado.flatMap((m) =>
          m.fields.map((f) => ({
            moduleKey: m.key,
            fieldKey: f.key,
            editable: f.editable,
            note: '',
          })),
        ),
      }),
    {
      onSuccess: () => {
        toast.success('Módulos atualizados');
        onSaved();
      },
      onError: (error) => toast.error('Não foi possível salvar', error.message),
    },
  );

  function alternarModulo(key: string, enabled: boolean) {
    setEstado((atual) => atual.map((m) => (m.key === key ? { ...m, enabled } : m)));
  }

  function alternarCampo(moduleKey: string, fieldKey: string, editable: boolean) {
    setEstado((atual) =>
      atual.map((m) =>
        m.key === moduleKey
          ? { ...m, fields: m.fields.map((f) => (f.key === fieldKey ? { ...f, editable } : f)) }
          : m,
      ),
    );
  }

  return (
    <div className="space-y-4">
      <Alert tone="info" title="Como o cliente vê isto">
        Módulo desligado some do painel dele e da API do site. Campo desmarcado aparece, mas
        bloqueado para edição &mdash; o conteúdo continua sendo entregue ao site.
      </Alert>

      {estado.map((modulo) => (
        <Card key={modulo.key}>
          <CardHeader
            title={modulo.name}
            description={modulo.description}
            actions={
              <Switch
                label={modulo.enabled ? 'Habilitado' : 'Desabilitado'}
                checked={modulo.enabled}
                onChange={(checked) => alternarModulo(modulo.key, checked)}
              />
            }
          />
          {modulo.enabled ? (
            <CardBody>
              <p className="mb-2 text-xs font-medium uppercase tracking-wide text-slate-500">
                Campos que o cliente pode editar
              </p>
              <div className="grid gap-x-6 sm:grid-cols-2">
                {modulo.fields.map((campo) => (
                  <Switch
                    key={campo.key}
                    label={campo.label}
                    {...(campo.help ? { hint: campo.help } : {})}
                    checked={campo.editable}
                    onChange={(checked) => alternarCampo(modulo.key, campo.key, checked)}
                  />
                ))}
              </div>
            </CardBody>
          ) : null}
        </Card>
      ))}

      <Button
        onClick={() => void salvar.run(undefined)}
        loading={salvar.loading}
        icon={<Save aria-hidden="true" className="size-4" />}
      >
        Salvar configuração
      </Button>
    </div>
  );
}

// ---------------------------------------------------------------- origens

function AbaOrigens({ siteId }: { siteId: string }) {
  const toast = useToast();
  const lista = useResource('platformSiteApi.origins', () => platformSiteApi.origins(siteId), [siteId], { fresh: true });
  const [origens, setOrigens] = useState<Array<{ origin: string; note: string }>>([]);
  const [nova, setNova] = useState('');

  useEffect(() => {
    if (lista.data) setOrigens(lista.data.items.map((o) => ({ origin: o.origin, note: o.note })));
  }, [lista.data]);

  const salvar = useMutation(
    (proximas: Array<{ origin: string; note: string }>) =>
      platformSiteApi.saveOrigins(siteId, { origins: proximas }),
    {
      onSuccess: () => {
        toast.success('Origens atualizadas');
        void lista.reload();
      },
      onError: (error) => toast.error('Endereço recusado', error.message),
    },
  );

  return (
    <div className="space-y-4 md:max-w-2xl">
      <Alert tone="warning" title="Sem origem cadastrada, a chave publicável não atende">
        Cadastre o endereço do site em produção e, se usar, o da prévia. A comparação e exata:
        <code className="mx-1">https://exemplo.com.br</code> não autoriza
        <code className="mx-1">https://www.exemplo.com.br</code>.
      </Alert>

      <div className="flex gap-2">
        <TextInput
          label="Endereço do site"
          placeholder="https://empresa.com.br"
          value={nova}
          onChange={(e) => setNova(e.target.value)}
          className="flex-1"
        />
        <div className="self-end">
          <Button
            variant="outline"
            loading={salvar.loading}
            disabled={!nova.trim()}
            onClick={() => {
              const proximas = [...origens, { origin: nova.trim(), note: '' }];
              setNova('');
              void salvar.run(proximas);
            }}
          >
            <Plus aria-hidden="true" className="size-4" />
            Adicionar
          </Button>
        </div>
      </div>

      <ResourcePanel resource={lista}>
        {(data) =>
          data.items.length === 0 ? (
            <p className="text-sm text-slate-500">Nenhuma origem cadastrada.</p>
          ) : (
            <ul className="divide-y divide-slate-200 rounded-lg border border-slate-200">
              {data.items.map((item) => (
                <li key={item.id} className="flex items-center justify-between gap-3 px-3 py-2">
                  <code className="truncate text-sm text-slate-700">{item.origin}</code>
                  <Button
                    variant="ghost"
                    size="sm"
                    onClick={() =>
                      void salvar.run(origens.filter((o) => o.origin !== item.origin))
                    }
                  >
                    <Trash2 aria-hidden="true" className="size-4" />
                    <span className="sr-only">Remover {item.origin}</span>
                  </Button>
                </li>
              ))}
            </ul>
          )
        }
      </ResourcePanel>
    </div>
  );
}

// ---------------------------------------------------------------- cookies

/**
 * Cookies e consentimento de um site.
 *
 * O campo que organiza a tela e o **controlador**. A CODECA nao se apresenta
 * como controladora dos dados dos visitantes dos sites dos clientes: quem
 * responde pelo site de uma clinica e a clinica. Enquanto este campo esta
 * vazio o banner do site nao afirma controlador nenhum -- e por isso a tela
 * avisa, em vez de preencher com o nome da plataforma.
 *
 * A lista de ferramentas comeca vazia e e preenchida a mao, uma por uma, com a
 * categoria de quem instalou. Nao ha deteccao automatica: a plataforma nao sabe
 * o que o site de cada cliente carrega, e adivinhar aqui viraria uma politica
 * de cookies ficticia.
 */
function AbaCookies({ siteId }: { siteId: string }) {
  const toast = useToast();
  const dados = useResource('platformSiteApi.cookies', () => platformSiteApi.cookies(siteId), [siteId], {
    fresh: true,
  });
  const [form, setForm] = useState<SiteCookieSettings | null>(null);

  useEffect(() => {
    if (dados.data) setForm(dados.data.settings);
  }, [dados.data]);

  const salvar = useMutation((corpo: SiteCookieSettings) => platformSiteApi.saveCookies(siteId, corpo), {
    onSuccess: () => {
      toast.success('Configuração de cookies salva');
      void dados.reload();
    },
    onError: (error) => toast.error('Não foi possível salvar', error.message),
  });

  const trocar = <C extends keyof SiteCookieSettings>(campo: C, valor: SiteCookieSettings[C]) =>
    setForm((atual) => (atual ? { ...atual, [campo]: valor } : atual));

  const trocarFerramenta = (indice: number, mudanca: Partial<ConsentTool>) =>
    setForm((atual) =>
      atual
        ? { ...atual, tools: atual.tools.map((t, i) => (i === indice ? { ...t, ...mudanca } : t)) }
        : atual,
    );

  return (
    <ResourcePanel resource={dados}>
      {(data) =>
        !form ? null : (
          <div className="space-y-6">
            {form.controllerName.trim() === '' ? (
              <Alert tone="warning" title="Sem controlador informado, o site não afirma quem responde pelos dados">
                Preencha o nome da empresa dona deste site. A CODECA Build é operadora: quem responde
                pelos dados de quem visita o site do cliente é o próprio cliente, e um texto legal que
                dissesse outra coisa seria falso.
              </Alert>
            ) : null}

            <Card>
              <CardHeader title="Controlador dos dados" description="Aparece na política de cookies e no banner do site." />
              <CardBody className="grid gap-4 md:grid-cols-2">
                <TextInput
                  label="Nome do controlador"
                  placeholder="Clínica Exemplo Ltda."
                  value={form.controllerName}
                  onChange={(e) => trocar('controllerName', e.target.value)}
                />
                <TextInput
                  label="CNPJ ou CPF"
                  placeholder="00.000.000/0000-00"
                  value={form.controllerDocument}
                  onChange={(e) => trocar('controllerDocument', e.target.value)}
                />
                <TextInput
                  label="E-mail de contato"
                  type="email"
                  placeholder="privacidade@exemplo.com.br"
                  hint="Para onde o visitante escreve ao exercer um direito."
                  value={form.controllerContact}
                  onChange={(e) => trocar('controllerContact', e.target.value)}
                />
                <TextInput
                  label="Versão da política"
                  hint="Mudou o texto, mude aqui: o banner volta a perguntar."
                  value={form.policyVersion}
                  onChange={(e) => trocar('policyVersion', e.target.value)}
                />
                <TextInput
                  label="Política de privacidade (URL)"
                  placeholder="https://exemplo.com.br/privacidade"
                  value={form.privacyPolicyUrl}
                  onChange={(e) => trocar('privacyPolicyUrl', e.target.value)}
                />
                <TextInput
                  label="Política de cookies (URL)"
                  placeholder="https://exemplo.com.br/cookies"
                  value={form.cookiePolicyUrl}
                  onChange={(e) => trocar('cookiePolicyUrl', e.target.value)}
                />
              </CardBody>
            </Card>

            <Card>
              <CardHeader title="Comportamento" />
              <CardBody className="space-y-4">
                <Switch
                  label="Mostrar o banner de consentimento"
                  hint="Desligue apenas se o site não carregar nada além do necessário."
                  checked={form.bannerEnabled}
                  onChange={(valor) => trocar('bannerEnabled', valor)}
                />
                <Switch
                  label="Guardar o registro da escolha na CODECA"
                  hint="Serve para o cliente demonstrar o consentimento. Não guarda IP nem identificador do visitante."
                  checked={form.recordConsent}
                  onChange={(valor) => trocar('recordConsent', valor)}
                />
              </CardBody>
            </Card>

            <Card>
              <CardHeader
                title="Ferramentas declaradas"
                description="O que este site carrega, uma por uma. A lista alimenta a política de cookies e o painel de preferências."
                actions={
                  <Button
                    variant="outline"
                    size="sm"
                    onClick={() =>
                      setForm((atual) =>
                        atual
                          ? {
                              ...atual,
                              tools: [
                                ...atual.tools,
                                {
                                  key: '',
                                  name: '',
                                  provider: '',
                                  category: 'estatisticas',
                                  purpose: '',
                                  cookies: [],
                                  privacyUrl: '',
                                },
                              ],
                            }
                          : atual,
                      )
                    }
                  >
                    <Plus aria-hidden="true" className="size-4" />
                    Acrescentar
                  </Button>
                }
              />
              <CardBody className="space-y-4">
                {form.tools.length === 0 ? (
                  <p className="text-sm text-slate-500">
                    Nenhuma ferramenta declarada. Um site que só usa o necessário fica assim mesmo --
                    acrescente apenas o que ele realmente carrega.
                  </p>
                ) : (
                  form.tools.map((tool, indice) => (
                    <div
                      key={indice}
                      className="grid gap-3 rounded-lg border border-slate-200 p-3 md:grid-cols-2"
                    >
                      <TextInput
                        label="Identificador"
                        placeholder="google-analytics"
                        hint="Letras minúsculas, números e hífen."
                        value={tool.key}
                        onChange={(e) => trocarFerramenta(indice, { key: e.target.value })}
                      />
                      <TextInput
                        label="Nome"
                        placeholder="Google Analytics 4"
                        value={tool.name}
                        onChange={(e) => trocarFerramenta(indice, { name: e.target.value })}
                      />
                      <Select
                        label="Categoria"
                        value={tool.category}
                        onChange={(e) =>
                          trocarFerramenta(indice, { category: e.target.value as ConsentCategory })
                        }
                        options={CONSENT_CATEGORIES.map((id) => ({
                          value: id,
                          label: CONSENT_CATEGORY_LABELS[id],
                        }))}
                      />
                      <TextInput
                        label="Fornecedor"
                        placeholder="Google LLC"
                        value={tool.provider}
                        onChange={(e) => trocarFerramenta(indice, { provider: e.target.value })}
                      />
                      <TextInput
                        label="Cookies gravados"
                        placeholder="_ga, _ga_*"
                        hint="Separe por vírgula. Use * quando o nome varia."
                        value={tool.cookies.join(', ')}
                        onChange={(e) =>
                          trocarFerramenta(indice, {
                            cookies: e.target.value
                              .split(',')
                              .map((n) => n.trim())
                              .filter((n) => n !== ''),
                          })
                        }
                      />
                      <TextInput
                        label="Política do fornecedor (URL)"
                        placeholder="https://policies.google.com/privacy"
                        value={tool.privacyUrl}
                        onChange={(e) => trocarFerramenta(indice, { privacyUrl: e.target.value })}
                      />
                      <div className="md:col-span-2">
                        <TextArea
                          label="Para que serve"
                          rows={2}
                          placeholder="Medir quantas pessoas visitam cada página."
                          value={tool.purpose}
                          onChange={(e) => trocarFerramenta(indice, { purpose: e.target.value })}
                        />
                      </div>
                      <div className="md:col-span-2 flex justify-end">
                        <Button
                          variant="ghost"
                          size="sm"
                          onClick={() =>
                            setForm((atual) =>
                              atual
                                ? { ...atual, tools: atual.tools.filter((_, i) => i !== indice) }
                                : atual,
                            )
                          }
                        >
                          <Trash2 aria-hidden="true" className="size-4" />
                          Remover
                        </Button>
                      </div>
                    </div>
                  ))
                )}
              </CardBody>
            </Card>

            <Card>
              <CardHeader
                title="Escolhas registradas"
                description="Prova do consentimento, sem nada que identifique quem decidiu."
              />
              <CardBody>
                {data.summary.total === 0 ? (
                  <p className="text-sm text-slate-500">
                    Nenhuma escolha registrada ainda. Elas chegam quando o site publicado começa a
                    receber visitas.
                  </p>
                ) : (
                  <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-4">
                    {CONSENT_CATEGORIES.filter((id) => id !== 'necessarios').map((id) => (
                      <div key={id} className="rounded-lg border border-slate-200 p-3">
                        <p className="text-sm text-slate-600">{CONSENT_CATEGORY_LABELS[id]}</p>
                        <p className="text-2xl font-semibold text-slate-900">
                          {data.summary.granted[id]}
                        </p>
                        <p className="text-xs text-slate-500">
                          de {data.summary.total}{' '}
                          {data.summary.total === 1 ? 'escolha' : 'escolhas'} autorizaram
                        </p>
                      </div>
                    ))}
                    <div className="rounded-lg border border-slate-200 p-3 sm:col-span-2 lg:col-span-4">
                      <p className="text-xs text-slate-500">
                        Primeira em {formatDateTime(data.summary.firstAt)} · última em{' '}
                        {formatDateTime(data.summary.lastAt)}
                      </p>
                    </div>
                  </div>
                )}
              </CardBody>
            </Card>

            <div className="flex justify-end">
              <Button loading={salvar.loading} onClick={() => void salvar.run(form)}>
                <Save aria-hidden="true" className="size-4" />
                Salvar configuração
              </Button>
            </div>
          </div>
        )
      }
    </ResourcePanel>
  );
}

// ----------------------------------------------------------------- chaves

function AbaChaves({ siteId }: { siteId: string }) {
  const toast = useToast();
  const lista = useResource('platformSiteApi.keys', () => platformSiteApi.keys(siteId), [siteId]);
  const [emitida, setEmitida] = useState<IssuedKey | null>(null);
  const [revogar, setRevogar] = useState<SiteApiKeyRow | null>(null);

  const criar = useMutation(
    (kind: 'publishable' | 'secret') => platformSiteApi.createKey(siteId, { kind, name: '' }),
    {
      onSuccess: (resultado) => {
        // A secreta so existe aqui, nesta resposta. Guardamos em memoria para
        // mostrar uma vez e nada alem disso.
        if (resultado.showOnce) setEmitida(resultado.key);
        else toast.success('Chave publicável criada');
        void lista.reload();
      },
      onError: (error) => toast.error('Não foi possível criar', error.message),
    },
  );

  const rotacionar = useMutation(
    (keyId: string) => platformSiteApi.rotateKey(siteId, keyId, { graceMinutes: 60 }),
    {
      onSuccess: (resultado) => {
        if (resultado.showOnce) setEmitida(resultado.key);
        toast.success('Chave rotacionada', 'A anterior ainda vale por 60 minutos.');
        void lista.reload();
      },
      onError: (error) => toast.error('Não foi possível rotacionar', error.message),
    },
  );

  const revogarChave = useMutation((keyId: string) => platformSiteApi.revokeKey(siteId, keyId), {
    onSuccess: () => {
      toast.success('Chave revogada', 'Ela para de atender imediatamente.');
      setRevogar(null);
      void lista.reload();
    },
    onError: (error) => toast.error('Não foi possível revogar', error.message),
  });

  async function copiar(valor: string) {
    try {
      await navigator.clipboard.writeText(valor);
      toast.success('Copiado');
    } catch {
      toast.error('Não foi possível copiar', 'Selecione o texto e copie manualmente.');
    }
  }

  return (
    <div className="space-y-4">
      <div className="flex flex-wrap gap-2">
        <Button variant="outline" onClick={() => void criar.run('publishable')} disabled={criar.loading}>
          <KeyRound aria-hidden="true" className="size-4" />
          Nova chave publicável
        </Button>
        <Button variant="outline" onClick={() => void criar.run('secret')} disabled={criar.loading}>
          <KeyRound aria-hidden="true" className="size-4" />
          Nova chave secreta
        </Button>
      </div>

      <ResourcePanel resource={lista}>
        {(data) =>
          data.items.length === 0 ? (
            <p className="text-sm text-slate-500">Nenhuma chave emitida.</p>
          ) : (
            <ul className="space-y-2">
              {data.items.map((chave) => (
                <li key={chave.id} className="rounded-lg border border-slate-200 p-3">
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <div className="min-w-0">
                      <div className="flex items-center gap-2">
                        <Badge tone={chave.kind === 'secret' ? 'warning' : 'brand'}>
                          {chave.kind === 'secret' ? 'secreta' : 'publicavel'}
                        </Badge>
                        {chave.revokedAt ? <Badge tone="danger">revogada</Badge> : null}
                        {chave.expiresAt && !chave.revokedAt ? (
                          <Badge tone="neutral">expira {formatDateTime(chave.expiresAt)}</Badge>
                        ) : null}
                      </div>
                      <code className="mt-1 block truncate text-xs text-slate-600">{chave.token}</code>
                      <p className="mt-1 text-xs text-slate-500">
                        {chave.lastUsedAt
                          ? `Usada por último em ${formatDateTime(chave.lastUsedAt)}`
                          : 'Nunca usada'}
                      </p>
                    </div>
                    <div className="flex gap-1">
                      {chave.kind === 'publishable' && chave.token ? (
                        <Button variant="ghost" size="sm" onClick={() => void copiar(chave.token!)}>
                          <Copy aria-hidden="true" className="size-4" />
                          <span className="sr-only">Copiar chave</span>
                        </Button>
                      ) : null}
                      {!chave.revokedAt ? (
                        <>
                          <Button
                            variant="ghost"
                            size="sm"
                            onClick={() => void rotacionar.run(chave.id)}
                            disabled={rotacionar.loading}
                          >
                            <RotateCw aria-hidden="true" className="size-4" />
                            <span className="sr-only">Rotacionar</span>
                          </Button>
                          <Button variant="ghost" size="sm" onClick={() => setRevogar(chave)}>
                            <Trash2 aria-hidden="true" className="size-4" />
                            <span className="sr-only">Revogar</span>
                          </Button>
                        </>
                      ) : null}
                    </div>
                  </div>
                </li>
              ))}
            </ul>
          )
        }
      </ResourcePanel>

      <ChaveEmitida chave={emitida} onClose={() => setEmitida(null)} onCopy={copiar} />

      <ConfirmDialog
        open={revogar !== null}
        title="Revogar esta chave?"
        message="Ela para de atender imediatamente, sem janela de transição. Se o site do cliente ainda a estiver usando, ele sai do ar. Para trocar sem derrubar, use rotacionar."
        confirmLabel="Revogar"
        tone="danger"
        onCancel={() => setRevogar(null)}
        onConfirm={() => {
          if (revogar) void revogarChave.run(revogar.id);
        }}
      />
    </div>
  );
}

/**
 * A chave secreta, mostrada uma unica vez.
 *
 * Depois deste modal ela nao existe em lugar nenhum fora do site do cliente:
 * o banco guarda so o hash. A tela precisa deixar isso evidente antes de o
 * operador fechar a janela.
 */
function ChaveEmitida({
  chave,
  onClose,
  onCopy,
}: {
  chave: IssuedKey | null;
  onClose: () => void;
  onCopy: (valor: string) => void;
}) {
  return (
    <Modal
      open={chave !== null}
      onClose={onClose}
      title="Copie a chave agora"
      description="Esta é a única vez que ela aparece. Guardamos apenas o hash; se perder, será preciso rotacionar."
      footer={
        <Button onClick={onClose}>Já copiei</Button>
      }
    >
      {chave ? (
        <div className="space-y-3">
          <Alert tone="warning" title="Chave secreta: nunca no navegador">
            Use somente no servidor do site. Não coloque em variável <code>VITE_*</code>, em
            componente de cliente nem no repositório.
          </Alert>
          <div className="flex items-center gap-2 rounded-lg border border-slate-200 bg-slate-50 p-3">
            <code className="flex-1 break-all text-xs text-slate-800">{chave.token}</code>
            <Button variant="outline" size="sm" onClick={() => onCopy(chave.token)}>
              <Copy aria-hidden="true" className="size-4" />
              Copiar
            </Button>
          </div>
          <p className="text-xs text-slate-500">Escopos: {chave.scopes.join(', ')}</p>
        </div>
      ) : null}
    </Modal>
  );
}

// ----------------------------------------------------------------- avisos

/**
 * Enderecos que recebem `content.published`.
 *
 * A maioria dos sites nao precisa disto: um site Vite busca o conteudo em
 * tempo de execucao e a mudanca aparece na proxima visita. A aba existe para
 * o site que renderiza no servidor e guarda cache -- e e por isso que ela
 * comeca explicando quando nao usar.
 */
function AbaAvisos({ siteId }: { siteId: string }) {
  const toast = useToast();
  const lista = useResource('platformSiteApi.webhooks', () => platformSiteApi.webhooks(siteId), [siteId]);
  const [emitido, setEmitido] = useState<{ url: string; secret: string } | null>(null);
  const [removendo, setRemovendo] = useState<SiteWebhookRow | null>(null);
  const [url, setUrl] = useState('');
  const [descricao, setDescricao] = useState('');

  const criar = useMutation(
    () => platformSiteApi.createWebhook(siteId, { url: url.trim(), description: descricao.trim() }),
    {
      onSuccess: (resultado) => {
        setEmitido({ url: resultado.webhook.url, secret: resultado.secret });
        setUrl('');
        setDescricao('');
        void lista.reload();
      },
      onError: (error) => toast.error('Não foi possível cadastrar', error.message),
    },
  );

  const rotacionar = useMutation(
    (webhookId: string) => platformSiteApi.rotateWebhookSecret(siteId, webhookId),
    {
      onSuccess: (resultado) => {
        setEmitido({ url: resultado.webhook.url, secret: resultado.secret });
        void lista.reload();
      },
      onError: (error) => toast.error('Não foi possível rotacionar', error.message),
    },
  );

  const alternar = useMutation(
    (entrada: { id: string; isActive: boolean }) =>
      platformSiteApi.updateWebhook(siteId, entrada.id, { isActive: entrada.isActive }),
    {
      onSuccess: () => void lista.reload(),
      onError: (error) => toast.error('Não foi possível alterar', error.message),
    },
  );

  const remover = useMutation((webhookId: string) => platformSiteApi.removeWebhook(siteId, webhookId), {
    onSuccess: () => {
      toast.success('Endereço removido');
      setRemovendo(null);
      void lista.reload();
    },
    onError: (error) => toast.error('Não foi possível remover', error.message),
  });

  return (
    <div className="space-y-4">
      <Alert tone="info" title="A maioria dos sites não precisa disto">
        Um site Vite busca o conteúdo a cada visita, então a alteração do cliente aparece sozinha.
        Cadastre um endereço apenas quando o site renderiza no servidor e guarda cache -- ele
        recebe <code>content.published</code> e inválida o próprio cache.
      </Alert>

      <Card>
        <CardHeader title="Novo endereço" description="A plataforma envia um POST assinado a cada publicação." />
        <CardBody className="grid gap-3">
          <TextInput
            label="Endereço"
            placeholder="https://site-do-cliente.com.br/api/revalidar"
            value={url}
            hint="Https obrigatório. Somente localhost pode usar http, para desenvolvimento."
            onChange={(event) => setUrl(event.target.value)}
          />
          <TextInput
            label="Para que serve"
            placeholder="Revalidação do cache do Next"
            value={descricao}
            onChange={(event) => setDescricao(event.target.value)}
          />
          <div className="flex justify-end">
            <Button
              onClick={() => void criar.run(undefined)}
              loading={criar.loading}
              disabled={url.trim() === ''}
              icon={<Plus aria-hidden="true" className="size-4" />}
            >
              Cadastrar
            </Button>
          </div>
        </CardBody>
      </Card>

      <ResourcePanel resource={lista}>
        {(data) => (
          <div className="space-y-4">
            {data.items.length === 0 ? (
              <p className="text-sm text-slate-500">Nenhum endereço cadastrado.</p>
            ) : (
              <ul className="space-y-2">
                {data.items.map((item) => (
                  <li key={item.id} className="rounded-lg border border-slate-200 p-3">
                    <div className="flex flex-wrap items-start justify-between gap-2">
                      <div className="min-w-0">
                        <div className="flex flex-wrap items-center gap-2">
                          <code className="text-xs text-slate-800">{item.url}</code>
                          <Badge tone={item.isActive ? 'success' : 'neutral'}>
                            {item.isActive ? 'ativo' : 'desativado'}
                          </Badge>
                          {item.consecutiveFailures > 0 ? (
                            <Badge tone="danger">{item.consecutiveFailures} falha(s) seguidas</Badge>
                          ) : null}
                        </div>
                        {item.description ? (
                          <p className="mt-1 text-xs text-slate-500">{item.description}</p>
                        ) : null}
                        <p className="mt-1 text-xs text-slate-500">
                          {item.lastAttemptAt
                            ? `Última tentativa em ${formatDateTime(item.lastAttemptAt)}`
                              + (item.lastStatus ? ` (respondeu ${item.lastStatus})` : '')
                            : 'Nenhuma tentativa ainda'}
                        </p>
                        {item.lastError ? (
                          <p className="mt-1 text-xs text-rose-600">{item.lastError}</p>
                        ) : null}
                      </div>

                      <div className="flex gap-1">
                        <Button
                          variant="ghost"
                          size="sm"
                          onClick={() => void alternar.run({ id: item.id, isActive: !item.isActive })}
                          disabled={alternar.loading}
                        >
                          {item.isActive ? 'Desativar' : 'Ativar'}
                        </Button>
                        <Button
                          variant="ghost"
                          size="sm"
                          onClick={() => void rotacionar.run(item.id)}
                          disabled={rotacionar.loading}
                        >
                          <RotateCw aria-hidden="true" className="size-4" />
                          <span className="sr-only">Rotacionar o segredo</span>
                        </Button>
                        <Button variant="ghost" size="sm" onClick={() => setRemovendo(item)}>
                          <Trash2 aria-hidden="true" className="size-4" />
                          <span className="sr-only">Remover</span>
                        </Button>
                      </div>
                    </div>
                  </li>
                ))}
              </ul>
            )}

            {data.deliveries.length > 0 ? (
              <Card>
                <CardHeader
                  title="Últimas entregas"
                  description="O que falhou e tentado de novo pelo job diário."
                />
                <CardBody>
                  <ul className="grid gap-1.5 text-xs">
                    {data.deliveries.map((entrega) => (
                      <li key={entrega.id} className="flex flex-wrap items-center gap-2">
                        <Badge
                          tone={
                            entrega.status === 'delivered'
                              ? 'success'
                              : entrega.status === 'exhausted'
                                ? 'danger'
                                : 'warning'
                          }
                        >
                          {DELIVERY_STATE_LABELS[entrega.status]}
                        </Badge>
                        <span className="text-slate-600">{entrega.event}</span>
                        <span className="text-slate-500">
                          {formatDateTime(entrega.createdAt)} - {entrega.attempts} tentativa(s)
                        </span>
                        {entrega.lastError ? (
                          <span className="text-rose-600">{entrega.lastError}</span>
                        ) : null}
                      </li>
                    ))}
                  </ul>
                </CardBody>
              </Card>
            ) : null}
          </div>
        )}
      </ResourcePanel>

      <SegredoEmitido emitido={emitido} onClose={() => setEmitido(null)} />

      <ConfirmDialog
        open={removendo !== null}
        title="Remover este endereço?"
        message="O site do cliente para de receber avisos de publicação. O conteúdo continua sendo servido normalmente pela API."
        confirmLabel="Remover"
        tone="danger"
        loading={remover.loading}
        onCancel={() => setRemovendo(null)}
        onConfirm={() => {
          if (removendo) void remover.run(removendo.id);
        }}
      />
    </div>
  );
}

/**
 * O segredo de assinatura, mostrado uma unica vez.
 *
 * Diferente das chaves de integracao, este fica guardado em claro -- assinar
 * exige o valor a cada entrega. A contrapartida e que ele nunca e lido de
 * volta, e a tela precisa deixar isso claro antes de o operador fechar.
 */
function SegredoEmitido({
  emitido,
  onClose,
}: {
  emitido: { url: string; secret: string } | null;
  onClose: () => void;
}) {
  const toast = useToast();

  async function copiar(valor: string) {
    try {
      await navigator.clipboard.writeText(valor);
      toast.success('Copiado');
    } catch {
      toast.error('Não foi possível copiar', 'Selecione o texto e copie manualmente.');
    }
  }

  return (
    <Modal
      open={emitido !== null}
      onClose={onClose}
      title="Copie o segredo agora"
      description="Esta é a única vez que ele aparece. Não há como consultá-lo depois; quem perder rotaciona."
      footer={<Button onClick={onClose}>Já copiei</Button>}
    >
      {emitido ? (
        <div className="space-y-3">
          <Alert tone="warning" title="Segredo de assinatura: somente no servidor do site">
            Guarde como variável de ambiente do projeto do cliente. Não vai em{' '}
            <code>VITE_*</code>, nem em componente de cliente, nem no repositório.
          </Alert>
          <p className="text-xs text-slate-500">Endereço: {emitido.url}</p>
          <div className="flex items-center gap-2 rounded-lg border border-slate-200 bg-slate-50 p-3">
            <code className="flex-1 break-all text-xs text-slate-800">{emitido.secret}</code>
            <Button variant="outline" size="sm" onClick={() => void copiar(emitido.secret)}>
              <Copy aria-hidden="true" className="size-4" />
              Copiar
            </Button>
          </div>
        </div>
      ) : null}
    </Modal>
  );
}

// ------------------------------------------------------- campos do projeto

/**
 * Campos personalizados por modulo.
 *
 * O caso que motivou isto: um cliente tem "CRECI", outro tem "Registro
 * profissional", e nenhum dos dois precisa da estrutura do outro.
 *
 * So aparecem aqui os modulos que o registro marca como aceitando campo
 * personalizado -- ou seja, aqueles cujo formulario do painel do cliente
 * **renderiza** os campos. Permitir definir um campo que nenhuma tela mostra
 * faria a CODECA IA configurar algo que nunca aparece.
 */
function AbaCampos({
  siteId,
  modules,
  onSaved,
}: {
  siteId: string;
  modules: SiteModuleView[];
  onSaved: () => void;
}) {
  const toast = useToast();
  const lista = useResource('platformSiteApi.customFields', () => platformSiteApi.customFields(siteId), [siteId]);
  const proprios = useResource('platformSiteApi.customModules', () => platformSiteApi.customModules(siteId), [siteId]);

  /**
   * As duas origens de modulo que aceitam campo, numa lista para o seletor.
   *
   * Os do registro so quando declaram `customFields`; os criados para o site
   * sempre, porque os campos sao a unica coisa que eles tem -- um modulo
   * proprio sem campo nenhum nao mostra nada ao cliente.
   */
  const aceitam: Array<{ key: string; name: string; proprio: boolean }> = [
    ...modules
      .filter((modulo) => MODULE_REGISTRY[modulo.key].customFields === true)
      .map((modulo) => ({ key: modulo.key as string, name: modulo.name, proprio: false })),
    ...(proprios.data?.items ?? []).map((modulo) => ({
      key: modulo.key,
      name: `${modulo.name} (deste site)`,
      proprio: true,
    })),
  ];
  const [moduloAtivo, setModuloAtivo] = useState<string>(aceitam[0]?.key ?? 'imoveis');
  const [campos, setCampos] = useState<CustomFieldRow[] | null>(null);

  const doModulo = useMemo(
    () =>
      campos ??
      (lista.data?.items ?? []).filter((campo) => campo.moduleKey === moduloAtivo),
    [campos, lista.data, moduloAtivo],
  );

  const salvar = useMutation(
    () =>
      platformSiteApi.saveCustomFields(
        siteId,
        moduloAtivo,
        doModulo.map((campo) => ({
          fieldKey: campo.fieldKey,
          label: campo.label,
          type: campo.type,
          required: campo.required,
          help: campo.help,
          options: campo.options,
          editable: campo.editable,
          sortOrder: campo.sortOrder,
        })),
      ),
    {
      onSuccess: () => {
        toast.success('Campos salvos');
        setCampos(null);
        lista.reload();
        onSaved();
      },
      onError: (error) => toast.error('Não foi possível salvar', error.message),
    },
  );

  function trocarModulo(key: string) {
    setCampos(null);
    setModuloAtivo(key);
  }

  function atualizar(indice: number, patch: Partial<CustomFieldRow>) {
    setCampos(doModulo.map((campo, i) => (i === indice ? { ...campo, ...patch } : campo)));
  }

  if (aceitam.length === 0) {
    return (
      <Alert tone="info" title="Nenhum módulo deste site aceita campo personalizado">
        O recurso vale para institucional, contato, imóveis, obras, serviços, produtos, equipe e
        depoimentos -- e para qualquer módulo criado na aba "Módulos do projeto".
      </Alert>
    );
  }

  return (
    <div className="grid gap-4">
      <Alert tone="info" title="Campos que só existem neste site">
        O cliente preenche no painel e o site lê em <code>customFields</code>. A chave é o que o
        projeto usa em código -- escolha-a com cuidado, porque mudá-la depois não traz os valores
        já gravados.
      </Alert>

      <Select
        label="Módulo"
        value={moduloAtivo}
        onChange={(event) => trocarModulo(event.target.value)}
        options={aceitam.map((modulo) => ({ value: modulo.key, label: modulo.name }))}
        hint="Módulos da plataforma que aceitam campo extra, e os criados para este site."
      />

      <ResourcePanel resource={lista}>
        {() => (
          <div className="grid gap-3">
            {doModulo.length === 0 ? (
              <p className="text-sm text-slate-600">
                Nenhum campo neste módulo. Acrescente abaixo.
              </p>
            ) : (
              doModulo.map((campo, indice) => (
                <div key={indice} className="grid gap-3 rounded-lg border border-slate-200 p-3">
                  <div className="grid gap-3 sm:grid-cols-2">
                    <TextInput
                      label="Chave"
                      value={campo.fieldKey}
                      hint="Como o site lê: customFields.creci"
                      onChange={(event) =>
                        atualizar(indice, {
                          fieldKey: event.target.value.toLowerCase().replace(/[^a-z0-9_]/g, ''),
                        })
                      }
                    />
                    <TextInput
                      label="Rótulo"
                      value={campo.label}
                      hint="Como aparece para o cliente."
                      onChange={(event) => atualizar(indice, { label: event.target.value })}
                    />
                  </div>
                  <div className="grid gap-3 sm:grid-cols-2">
                    <Select
                      label="Tipo"
                      value={campo.type}
                      onChange={(event) => atualizar(indice, { type: event.target.value })}
                      options={CUSTOM_FIELD_TYPES.map((tipo) => ({
                        value: tipo,
                        label: CUSTOM_FIELD_TYPE_LABELS[tipo],
                      }))}
                    />
                    <TextInput
                      label="Ordem"
                      inputMode="numeric"
                      value={String(campo.sortOrder)}
                      onChange={(event) =>
                        atualizar(indice, { sortOrder: Number(event.target.value) || 0 })
                      }
                    />
                  </div>
                  {campo.type === 'select' ? (
                    <TextInput
                      label="Opções"
                      value={campo.options.join(', ')}
                      hint="Separe por vírgula. Pelo menos duas."
                      onChange={(event) =>
                        atualizar(indice, {
                          options: event.target.value
                            .split(',')
                            .map((item) => item.trim())
                            .filter(Boolean),
                        })
                      }
                    />
                  ) : null}
                  <TextInput
                    label="Ajuda"
                    value={campo.help}
                    hint="Texto curto abaixo do campo, no painel do cliente."
                    onChange={(event) => atualizar(indice, { help: event.target.value })}
                  />
                  <div className="flex flex-wrap items-center gap-4">
                    {/*
                      Obrigatorio e travado juntos impediriam todo cadastro: o
                      cliente nao pode preencher (403) nem omitir. A API recusa
                      a combinacao, e aqui ela nem fica marcavel -- um controle
                      que garante erro nao deve existir na tela.
                    */}
                    <Switch
                      label="Obrigatório"
                      {...(campo.editable
                        ? {}
                        : { hint: 'Indisponível: o cliente não edita este campo.' })}
                      checked={campo.required && campo.editable}
                      disabled={!campo.editable}
                      onChange={(marcado) => atualizar(indice, { required: marcado })}
                    />
                    <Switch
                      label="O cliente pode editar"
                      hint="Desmarque para a CODECA IA preencher e o cliente só consultar."
                      checked={campo.editable}
                      onChange={(marcado) =>
                        atualizar(
                          indice,
                          // Travar desmarca o obrigatorio, em vez de guardar um
                          // estado que o salvar recusaria.
                          marcado ? { editable: true } : { editable: false, required: false },
                        )
                      }
                    />
                    <Button
                      variant="ghost"
                      size="sm"
                      onClick={() => setCampos(doModulo.filter((_, i) => i !== indice))}
                    >
                      <Trash2 aria-hidden="true" className="size-4" />
                      <span className="sr-only">Remover campo</span>
                    </Button>
                  </div>
                </div>
              ))
            )}

            <div className="flex flex-wrap gap-2">
              <Button
                variant="outline"
                icon={<Plus aria-hidden="true" className="size-4" />}
                onClick={() =>
                  setCampos([
                    ...doModulo,
                    {
                      moduleKey: moduloAtivo,
                      fieldKey: '',
                      label: '',
                      type: 'text',
                      required: false,
                      help: '',
                      options: [],
                      editable: true,
                      sortOrder: doModulo.length,
                    },
                  ])
                }
              >
                Acrescentar campo
              </Button>
              <Button
                onClick={() => void salvar.run(undefined)}
                loading={salvar.loading}
                icon={<Save aria-hidden="true" className="size-4" />}
              >
                Salvar campos
              </Button>
            </div>

            <p className="text-xs text-slate-500">
              Remover um campo aqui tira ele do painel e da API pública, mas <strong>não apaga</strong> o
              que o cliente já escreveu: redefinir com a mesma chave traz os valores de volta.
            </p>
          </div>
        )}
      </ResourcePanel>
    </div>
  );
}

/**
 * Modulos criados para este site.
 *
 * E por aqui que a CODECA IA da ao projeto um tipo de conteudo que nenhum
 * modulo da plataforma cobre. Os campos de cada um sao definidos na aba
 * "Campos do projeto", que trata os dois tipos de modulo igual.
 *
 * Tres cuidados que a tela carrega de proposito, todos sobre o que **nao** se
 * pode desfazer:
 *
 * 1. A chave nao muda depois de criada -- o site do cliente a usa em codigo.
 * 2. O tipo tambem nao -- trocar lista por documento deixaria registros que a
 *    tela nova nao sabe mostrar.
 * 3. Apagar e recusado enquanto houver registro, e a tela diz isso antes de o
 *    servidor recusar. Desabilitar e o caminho reversivel.
 */
function AbaModulosProprios({
  siteId,
  onSaved,
}: {
  siteId: string;
  onSaved: () => void;
}) {
  const toast = useToast();
  const lista = useResource('platformSiteApi.customModules', () => platformSiteApi.customModules(siteId), [siteId]);
  const [criando, setCriando] = useState(false);
  const [removendo, setRemovendo] = useState<CustomModuleView | null>(null);
  const [novo, setNovo] = useState({
    key: '',
    name: '',
    description: '',
    kind: 'collection' as 'collection' | 'document',
    icon: '' as string,
  });

  const criar = useMutation(() => platformSiteApi.createCustomModule(siteId, novo), {
    onSuccess: () => {
      toast.success('Módulo criado');
      setCriando(false);
      setNovo({ key: '', name: '', description: '', kind: 'collection', icon: '' });
      lista.reload();
      onSaved();
    },
    onError: (error) => toast.error('Não foi possível criar', error.message),
  });

  const alternar = useMutation(
    (entrada: { key: string; enabled: boolean }) =>
      platformSiteApi.updateCustomModule(siteId, entrada.key, { enabled: entrada.enabled }),
    {
      onSuccess: () => {
        lista.reload();
        onSaved();
      },
      onError: (error) => toast.error('Não foi possível salvar', error.message),
    },
  );

  const remover = useMutation(
    (key: string) => platformSiteApi.removeCustomModule(siteId, key),
    {
      onSuccess: () => {
        toast.success('Módulo removido');
        setRemovendo(null);
        lista.reload();
        onSaved();
      },
      onError: (error) => toast.error('Não foi possível remover', error.message),
    },
  );

  return (
    <div className="grid gap-4">
      <Alert tone="info" title="Módulos que existem somente neste site">
        Um cardápio, uma lista de turmas, um catálogo de processos. O cliente edita o conteúdo no
        painel dele e o site lê em <code>/api/v1/custom/&lt;chave&gt;</code>. A chave e o tipo não
        mudam depois de criados, porque o site do cliente depende dos dois.
      </Alert>

      <ResourcePanel resource={lista}>
        {(data) => (
          <div className="grid gap-3">
            {data.items.length === 0 ? (
              <p className="text-sm text-slate-600">
                Nenhum módulo próprio. Acrescente abaixo quando o projeto pedir um tipo de conteúdo
                que a plataforma não tem.
              </p>
            ) : (
              data.items.map((modulo) => (
                <div
                  key={modulo.key}
                  className="grid gap-2 rounded-lg border border-slate-200 p-3 sm:grid-cols-[1fr_auto] sm:items-center"
                >
                  <div className="grid gap-1">
                    <div className="flex items-center gap-2">
                      <SafeIcon name={modulo.icon} size={16} />
                      <span className="font-medium text-slate-900">{modulo.name}</span>
                      <Badge tone="neutral">
                        {modulo.kind === 'document' ? 'Documento' : 'Lista'}
                      </Badge>
                      <code className="text-xs text-slate-500">{modulo.key}</code>
                    </div>
                    {modulo.description ? (
                      <p className="text-sm text-slate-600">{modulo.description}</p>
                    ) : null}
                    <p className="text-xs text-slate-500">
                      {modulo.fields.length === 0
                        ? 'Sem campos ainda -- defina-os na aba "Campos do projeto".'
                        : `${modulo.fields.length} campo(s) definido(s).`}
                    </p>
                  </div>
                  <div className="flex items-center gap-3">
                    <Switch
                      label="No ar"
                      checked={modulo.enabled}
                      onChange={(marcado) =>
                        void alternar.run({ key: modulo.key, enabled: marcado })
                      }
                    />
                    <Button variant="ghost" size="sm" onClick={() => setRemovendo(modulo)}>
                      <Trash2 aria-hidden="true" className="size-4" />
                      <span className="sr-only">Remover {modulo.name}</span>
                    </Button>
                  </div>
                </div>
              ))
            )}

            {criando ? (
              <div className="grid gap-3 rounded-lg border border-brand-200 bg-brand-50/40 p-3">
                <div className="grid gap-3 sm:grid-cols-2">
                  <TextInput
                    label="Chave"
                    value={novo.key}
                    hint="Como o site lê: /api/v1/custom/cardapio. Não muda depois."
                    onChange={(event) =>
                      setNovo((atual) => ({
                        ...atual,
                        key: event.target.value.toLowerCase().replace(/[^a-z0-9_]/g, ''),
                      }))
                    }
                  />
                  <TextInput
                    label="Nome"
                    value={novo.name}
                    hint="Como aparece no menu do cliente."
                    onChange={(event) => setNovo((atual) => ({ ...atual, name: event.target.value }))}
                  />
                </div>
                <div className="grid gap-3 sm:grid-cols-2">
                  <Select
                    label="Tipo"
                    value={novo.kind}
                    hint="Não muda depois de criado."
                    options={[
                      { value: 'collection', label: 'Lista de registros' },
                      { value: 'document', label: 'Documento único' },
                    ]}
                    onChange={(event) =>
                      setNovo((atual) => ({
                        ...atual,
                        kind: event.target.value as 'collection' | 'document',
                      }))
                    }
                  />
                  <Select
                    label="Ícone"
                    value={novo.icon}
                    options={[
                      { value: '', label: 'Sem ícone' },
                      ...SAFE_ICONS.map((nome) => ({ value: nome, label: nome })),
                    ]}
                    onChange={(event) => setNovo((atual) => ({ ...atual, icon: event.target.value }))}
                  />
                </div>
                <TextArea
                  label="Descrição"
                  rows={2}
                  value={novo.description}
                  hint="Texto curto no topo da tela do cliente."
                  onChange={(event) =>
                    setNovo((atual) => ({ ...atual, description: event.target.value }))
                  }
                />
                <div className="flex flex-wrap gap-2">
                  <Button
                    onClick={() => void criar.run(undefined)}
                    loading={criar.loading}
                    icon={<Save aria-hidden="true" className="size-4" />}
                  >
                    Criar módulo
                  </Button>
                  <Button variant="outline" onClick={() => setCriando(false)}>
                    Cancelar
                  </Button>
                </div>
              </div>
            ) : (
              <div>
                <Button
                  variant="outline"
                  icon={<Plus aria-hidden="true" className="size-4" />}
                  onClick={() => setCriando(true)}
                >
                  Acrescentar módulo
                </Button>
              </div>
            )}
          </div>
        )}
      </ResourcePanel>

      <ConfirmDialog
        open={removendo !== null}
        title="Remover módulo"
        message={
          `O módulo ${removendo?.name ?? ''} e as definições de campo dele serão apagados. `
          + 'Se o cliente já cadastrou registros, a remoção é recusada -- nesse caso use o '
          + '"No ar" para tirar do ar sem apagar conteúdo.'
        }
        confirmLabel="Remover"
        tone="danger"
        loading={remover.loading}
        onCancel={() => setRemovendo(null)}
        onConfirm={() => {
          if (removendo) void remover.run(removendo.key);
        }}
      />
    </div>
  );
}
