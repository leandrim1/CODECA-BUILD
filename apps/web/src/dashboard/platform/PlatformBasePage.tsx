import { useState } from 'react';
import { BookOpen, Download, Search } from 'lucide-react';
import {
  KB_CATEGORIAS,
  KB_CATEGORIA_LABELS,
  KB_CONTEUDO_MAX,
  KB_TITULO_MAX,
  formatDateTime,
  recortarEmTrechos,
  type KbCategoria,
} from '@codeca/shared';
import {
  Alert,
  Badge,
  Button,
  Card,
  CardBody,
  CardHeader,
  EmptyState,
  PageHeader,
  Select,
  Switch,
  TextArea,
  TextInput,
  useToast,
} from '@codeca/ui';
import { useMutation, useResource } from '../../hooks/useResource.js';
import { baseDeConhecimentoApi } from '../../services/endpoints.js';
import { ResourcePanel } from '../../components/ResourcePanel.js';
import type { TrechoRecuperado } from '../../types/index.js';

/**
 * A base de conhecimento do suporte.
 *
 * A tela tem tres trabalhos, e o terceiro e o que a diferencia de um CRUD:
 *
 * 1. Escrever e revisar artigos.
 * 2. Publicar -- decisao humana, nunca automatica. Rascunho nao responde nada.
 * 3. **Experimentar.** Escrever a pergunta como um cliente escreveria e ver o
 *    que o assistente receberia. "Os artigos existem" e "os artigos respondem"
 *    sao coisas diferentes, e so a segunda importa. Quando nada volta, isso E
 *    o resultado: falta artigo, ou falta a palavra que o cliente usa.
 */

const CATEGORIAS = [
  { value: 'todas', label: 'Todas as categorias' },
  ...KB_CATEGORIAS.map((c) => ({ value: c, label: KB_CATEGORIA_LABELS[c] })),
];

const SITUACOES = [
  { value: 'todos', label: 'Publicados e rascunhos' },
  { value: 'publicados', label: 'Só publicados' },
  { value: 'rascunhos', label: 'Só rascunhos' },
];

export function PlatformBasePage() {
  const toast = useToast();
  const [categoria, setCategoria] = useState('todas');
  const [situacao, setSituacao] = useState('todos');
  const [busca, setBusca] = useState('');
  const [editando, setEditando] = useState<string | 'novo' | null>(null);

  const lista = useResource(
    `base.listar:${categoria}:${situacao}:${busca}`,
    () => baseDeConhecimentoApi.listar({ categoria, situacao, busca }),
    [categoria, situacao, busca],
  );

  const importar = useMutation<void, { importados: number; jaExistiam: number }>(
    () => baseDeConhecimentoApi.importar(),
    {
    onSuccess: (resultado) => {
      toast.success(
        resultado.importados === 0 ? 'Nada novo para importar' : `${resultado.importados} artigos importados`,
        'Entraram como rascunho: publique depois de revisar.',
      );
      lista.reload();
    },
      onError: (erro) => toast.error('Não foi possível importar', erro.message),
    },
  );

  const publicar = useMutation(
    ({ id, publicado }: { id: string; publicado: boolean }) => baseDeConhecimentoApi.alterar(id, { publicado }),
    {
      onSuccess: () => lista.reload(),
      onError: (erro) => toast.error('Não foi possível alterar', erro.message),
    },
  );

  const fechar = () => {
    setEditando(null);
    lista.reload();
  };
  if (editando === 'novo') return <EditorNovo aoVoltar={fechar} />;
  if (editando) return <EditorExistente artigoId={editando} aoVoltar={fechar} />;

  return (
    <div className="panel-shell grid gap-6">
      <PageHeader
        title="Base de conhecimento"
        description="Os artigos que o suporte consulta para responder. Só o que está publicado é usado."
        actions={
          <Button onClick={() => setEditando('novo')} icon={<BookOpen className="h-4 w-4" />}>
            Escrever artigo
          </Button>
        }
      />

      <ConfiguracoesDoAssistente />

      <Experimentar />

      <Card>
        <CardHeader
          title="Artigos"
          description={
            lista.data
              ? `${lista.data.publicados} publicado(s) de ${lista.data.artigos.length} na lista`
              : undefined
          }
          actions={
            lista.data && lista.data.faltamImportar > 0 ? (
              <Button
                variant="outline"
                size="sm"
                icon={<Download className="h-4 w-4" />}
                loading={importar.loading}
                onClick={() => importar.run(undefined)}
              >
                Importar {lista.data.faltamImportar} artigo(s) inicial(is)
              </Button>
            ) : null
          }
        />
        <CardBody className="grid gap-4">
          <div className="grid gap-3 sm:grid-cols-3">
            <Select
              label="Categoria"
              value={categoria}
              onChange={(e) => setCategoria(e.target.value)}
              options={CATEGORIAS}
            />
            <Select
              label="Situação"
              value={situacao}
              onChange={(e) => setSituacao(e.target.value)}
              options={SITUACOES}
            />
            <TextInput
              label="Buscar no título"
              value={busca}
              onChange={(e) => setBusca(e.target.value)}
              placeholder="domínio, horário…"
            />
          </div>

          <ResourcePanel resource={lista}>
            {(dados) =>
              dados.artigos.length === 0 ? (
                <EmptyState
                  title="Nenhum artigo"
                  description={
                    dados.faltamImportar > 0
                      ? 'Importe os artigos iniciais para começar, ou escreva o primeiro.'
                      : 'Nenhum artigo com esses filtros.'
                  }
                />
              ) : (
                <ul className="grid gap-2">
                  {dados.artigos.map((artigo) => (
                    <li
                      key={artigo.id}
                      className="flex flex-wrap items-center justify-between gap-3 rounded-xl border border-slate-200 p-3.5"
                    >
                      <button
                        type="button"
                        onClick={() => setEditando(artigo.id)}
                        className="min-w-0 grow text-left focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-brand-600"
                      >
                        <span className="block truncate text-sm font-medium text-slate-900">{artigo.titulo}</span>
                        <span className="mt-0.5 block truncate text-xs text-slate-500">
                          {KB_CATEGORIA_LABELS[artigo.categoria]} · {artigo.trechos} trecho(s) ·{' '}
                          {formatDateTime(artigo.updatedAt)}
                          {artigo.origem ? ` · de ${artigo.origem}` : ''}
                        </span>
                      </button>
                      <span className="flex flex-none items-center gap-3">
                        {/* Um artigo que gerou um trecho so quase nunca responde: o
                            aviso fica na lista, onde quem revisa decide. */}
                        {artigo.trechos <= 1 ? <Badge tone="warning">Curto</Badge> : null}
                        <Switch
                          label="Publicado"
                          checked={artigo.publicado}
                          onChange={(marcado) => void publicar.run({ id: artigo.id, publicado: marcado })}
                        />
                      </span>
                    </li>
                  ))}
                </ul>
              )
            }
          </ResourcePanel>
        </CardBody>
      </Card>
    </div>
  );
}

/**
 * As configuracoes do assistente.
 *
 * Mostra o GUARDADO e o EFETIVO lado a lado, porque os dois podem discordar:
 * "ligado" aqui nao significa ligado se a variavel de ambiente desligou ou se
 * nao ha chave. Uma tela que mostrasse so o guardado faria alguem procurar o
 * problema no lugar errado.
 *
 * A chave da API nao aparece, nem em parte: ela e variavel de ambiente, e
 * esta tela so sabe se existe uma.
 */
function ConfiguracoesDoAssistente() {
  const toast = useToast();
  const [aberto, setAberto] = useState(false);
  const config = useResource('base.configuracoes', () => baseDeConhecimentoApi.configuracoes(), []);

  const [ativa, setAtiva] = useState(true);
  const [modelo, setModelo] = useState('');
  const [timeout, setTimeoutMs] = useState('0');
  const [trechos, setTrechos] = useState('0');
  const [carregado, setCarregado] = useState(false);

  // Preenche os campos uma vez, quando os valores chegam: depois disso quem
  // manda e quem esta digitando.
  if (config.data && !carregado) {
    setAtiva(config.data.guardado.iaAtiva);
    setModelo(config.data.guardado.modelo);
    setTimeoutMs(String(config.data.guardado.timeoutMs));
    setTrechos(String(config.data.guardado.trechosPorResposta));
    setCarregado(true);
  }

  const salvar = useMutation<void, void>(
    async () => {
      await baseDeConhecimentoApi.salvarConfiguracoes({
        iaAtiva: ativa,
        modelo: modelo.trim(),
        timeoutMs: Number(timeout) || 0,
        trechosPorResposta: Number(trechos) || 0,
      });
    },
    {
      onSuccess: () => {
        toast.success('Configurações salvas', 'Valem a partir da próxima pergunta.');
        config.reload();
      },
      onError: (erro) => toast.error('Não foi possível salvar', erro.message),
    },
  );

  /*
    O resultado do teste fica em estado local porque `useMutation` devolve e
    esquece -- e aqui o valor PRECISA ficar na tela: quem esta diagnosticando
    vai trocar o modelo, salvar e testar de novo, comparando.
  */
  const [prova, setProva] = useState<ProvaDoAssistente | null>(null);
  const testar = useMutation<void, ProvaDoAssistente>(
    () => baseDeConhecimentoApi.testarAssistente(),
    {
      onSuccess: (resultado) => {
        setProva(resultado);
        // O estado efetivo pode ter mudado de significado: recarrega o cabecalho.
        config.reload();
      },
      onError: (erro) => toast.error('Não foi possível testar', erro.message),
    },
  );

  const efetivo = config.data?.efetivo;

  return (
    <Card>
      <CardHeader
        title="O assistente"
        description={
          efetivo
            ? efetivo.ativo
              ? `Respondendo com ${efetivo.modelo}.`
              : 'Desligado: o suporte segue pelos chamados.'
            : undefined
        }
        actions={
          <Button variant="outline" size="sm" onClick={() => setAberto((a) => !a)}>
            {aberto ? 'Fechar' : 'Configurar'}
          </Button>
        }
      />
      {aberto ? (
        <CardBody className="grid gap-4">
          {config.data && !config.data.temChave ? (
            <Alert tone="warning" title="Sem chave configurada">
              O assistente não responde enquanto a chave da API não estiver nas variáveis de ambiente do
              servidor. Ela não se configura por aqui, de propósito: segredo em banco aparece em backup e
              em tela de administração.
            </Alert>
          ) : null}

          {config.data && !config.data.ambientePermite ? (
            <Alert tone="warning" title="Desligado no servidor">
              A variável de ambiente desliga o assistente, e ela vence o que estiver marcado aqui. É assim
              para quem opera o servidor conseguir cortar sem depender desta tela.
            </Alert>
          ) : null}

          <Switch
            label="Assistente ligado"
            hint="Desligado, a conversa já oferece o chamado em vez de fazer a pessoa esperar."
            checked={ativa}
            onChange={setAtiva}
          />
          <TextInput
            label="Modelo"
            value={modelo}
            onChange={(e) => setModelo(e.target.value)}
            placeholder={efetivo?.modelo ?? ''}
            hint="Em branco usa o modelo definido no servidor."
          />
          <div className="grid gap-3 sm:grid-cols-2">
            <TextInput
              label="Tempo máximo de espera (ms)"
              value={timeout}
              onChange={(e) => setTimeoutMs(e.target.value)}
              hint="Zero usa o valor do servidor."
            />
            <TextInput
              label="Trechos por resposta"
              value={trechos}
              onChange={(e) => setTrechos(e.target.value)}
              hint="Zero usa o padrão. Mais trechos custam mais e diluem o que importa."
            />
          </div>
          <div className="flex flex-wrap items-center gap-2">
            <Button loading={salvar.loading} onClick={() => void salvar.run(undefined)}>
              Salvar
            </Button>
            <Button
              variant="outline"
              loading={testar.loading}
              onClick={() => void testar.run(undefined)}
            >
              Testar agora
            </Button>
          </div>

          {prova ? (
            prova.ok ? (
              <Alert tone="success" title={`O provedor respondeu com ${prova.modelo}`}>
                {prova.amostra ? `Resposta: “${prova.amostra}”` : 'Resposta recebida.'}
              </Alert>
            ) : (
              <Alert tone="danger" title={TITULO_DA_FALHA[prova.motivo ?? ''] ?? 'A chamada falhou'}>
                <span className="grid gap-1">
                  <span>{EXPLICACAO_DA_FALHA[prova.motivo ?? ''] ?? 'Sem explicação conhecida.'}</span>
                  {prova.detalhe ? (
                    <span className="font-mono text-xs [overflow-wrap:anywhere]">{prova.detalhe}</span>
                  ) : null}
                </span>
              </Alert>
            )
          ) : null}
        </CardBody>
      ) : null}
    </Card>
  );
}

/**
 * O que cada motivo quer dizer, e o que fazer com ele.
 *
 * Escrito para quem opera a plataforma, nao para o cliente: cada linha diz
 * onde esta o problema. A versao anterior desta tela afirmava "respondendo
 * com gemini-3.8-flash" enquanto a conversa dizia "fora do ar" -- as duas
 * verdadeiras, nenhuma util.
 */
type ProvaDoAssistente = Awaited<ReturnType<typeof baseDeConhecimentoApi.testarAssistente>>;

const TITULO_DA_FALHA: Record<string, string> = {
  nao_configurado: 'A chave não está configurada ou foi recusada',
  desligado: 'O assistente está desligado',
  recusado: 'O provedor recusou o pedido',
  indisponivel: 'O provedor não respondeu',
  limite: 'Limite de uso atingido',
  tempo: 'O provedor demorou mais que o prazo',
  resposta_invalida: 'O provedor respondeu vazio',
};

const EXPLICACAO_DA_FALHA: Record<string, string> = {
  nao_configurado:
    'Confira a variável de ambiente da chave no servidor. Se ela existe, o provedor a recusou (401 ou 403).',
  desligado: 'Marque "Assistente ligado" acima e salve, ou confira a variável de ambiente do servidor.',
  recusado:
    'Esperar não resolve: o provedor entendeu o pedido e recusou. O caso mais comum é o nome do modelo — troque o campo Modelo acima por um que esta chave tenha acesso e teste de novo.',
  indisponivel: 'O provedor está fora, instável ou inalcançável daqui. Tente de novo em alguns minutos.',
  limite: 'A cota da chave acabou por agora. Tente mais tarde ou confira a cota no provedor.',
  tempo: 'Aumente o tempo máximo de espera acima, ou tente de novo.',
  resposta_invalida: 'A chamada funcionou, mas voltou sem texto. Costuma ser filtro de conteúdo do provedor.',
};

/** O campo de teste: a pergunta do cliente, e o que o assistente receberia. */
function Experimentar() {
  const [pergunta, setPergunta] = useState('');
  // O resultado fica em estado local porque `useMutation` nao guarda o ultimo
  // valor -- ela devolve e esquece.
  const [resultado, setResultado] = useState<{ pergunta: string; trechos: TrechoRecuperado[] } | null>(null);
  const consulta = useMutation<string, { pergunta: string; trechos: TrechoRecuperado[] }>(
    (texto) => baseDeConhecimentoApi.experimentar(texto),
    { onSuccess: setResultado },
  );

  return (
    <Card>
      <CardHeader
        title="Experimentar uma pergunta"
        description="Escreva como um cliente escreveria. O resultado é o que o assistente receberia — nada mais."
      />
      <CardBody className="grid gap-4">
        <form
          className="flex flex-wrap items-end gap-3"
          onSubmit={(e) => {
            e.preventDefault();
            if (pergunta.trim().length >= 3) void consulta.run(pergunta.trim());
          }}
        >
          <TextInput
            label="Pergunta"
            className="grow basis-72"
            value={pergunta}
            onChange={(e) => setPergunta(e.target.value)}
            placeholder="como mudo o horário de atendimento"
          />
          <Button type="submit" icon={<Search className="h-4 w-4" />} loading={consulta.loading} disabled={pergunta.trim().length < 3}>
            Buscar
          </Button>
        </form>

        {consulta.error ? <Alert tone="danger">{consulta.error.message}</Alert> : null}

        {resultado ? (
          resultado.trechos.length === 0 ? (
            <Alert tone="warning">
              Nada foi encontrado. O assistente não teria o que responder: falta um artigo publicado sobre isso, ou
              falta nele a palavra que o cliente usou.
            </Alert>
          ) : (
            <ol className="grid gap-2">
              {resultado.trechos.map((trecho, i) => (
                <li key={`${trecho.artigoId}-${i}`} className="rounded-xl border border-slate-200 bg-slate-50 p-3.5">
                  <p className="flex flex-wrap items-baseline gap-2 text-xs text-slate-500">
                    <span className="font-medium text-slate-700">{trecho.artigoTitulo}</span>
                    {/* O primeiro trecho de um artigo tem o titulo do ARTIGO como
                        titulo de secao -- e o texto antes do primeiro `##`. Mostrar
                        os dois repetiria a mesma frase lado a lado. */}
                    {trecho.tituloSecao && trecho.tituloSecao !== trecho.artigoTitulo ? (
                      <span>· {trecho.tituloSecao}</span>
                    ) : null}
                  </p>
                  <p className="mt-1 whitespace-pre-wrap text-sm leading-relaxed text-slate-700">{trecho.texto}</p>
                </li>
              ))}
            </ol>
          )
        ) : null}
      </CardBody>
    </Card>
  );
}

/**
 * Artigo novo entra direto no formulario; artigo existente passa pelo carregamento.
 *
 * Sao dois caminhos e nao um `useResource` que resolve `null`: um recurso que
 * nunca falha nem carrega passaria pelos estados de erro e de espera do
 * `ResourcePanel` sem motivo, e piscaria na tela.
 */
function EditorNovo({ aoVoltar }: { aoVoltar: () => void }) {
  const toast = useToast();
  return (
    <Formulario
      artigoId={null}
      inicial={{ titulo: '', conteudo: '', categoria: 'primeiros-passos', publicado: false }}
      slug={null}
      aoVoltar={aoVoltar}
      toast={toast}
    />
  );
}

function EditorExistente({ artigoId, aoVoltar }: { artigoId: string; aoVoltar: () => void }) {
  const toast = useToast();
  const existente = useResource(
    `base.detalhe:${artigoId}`,
    () => baseDeConhecimentoApi.detalhe(artigoId),
    [artigoId],
  );

  return (
    <ResourcePanel resource={existente}>
      {(dados) => (
        <Formulario
          artigoId={artigoId}
          inicial={{
            titulo: dados.titulo,
            conteudo: dados.conteudo,
            categoria: dados.categoria,
            publicado: dados.publicado,
          }}
          slug={dados.slug}
          aoVoltar={aoVoltar}
          toast={toast}
        />
      )}
    </ResourcePanel>
  );
}

function Formulario({
  artigoId,
  inicial,
  slug,
  aoVoltar,
  toast,
}: {
  artigoId: string | null;
  inicial: { titulo: string; conteudo: string; categoria: KbCategoria; publicado: boolean };
  slug: string | null;
  aoVoltar: () => void;
  toast: ReturnType<typeof useToast>;
}) {
  const [titulo, setTitulo] = useState(inicial.titulo);
  const [conteudo, setConteudo] = useState(inicial.conteudo);
  const [categoria, setCategoria] = useState<KbCategoria>(inicial.categoria);
  const [publicado, setPublicado] = useState(inicial.publicado);

  /*
    A previa do recorte usa a MESMA funcao do servidor (`@codeca/shared`).
    Mostrar aqui um recorte diferente do que vai para o indice seria pior que
    nao mostrar nada: quem revisa confiaria no numero errado.
  */
  const previa = recortarEmTrechos(conteudo, titulo);

  const salvar = useMutation<void, void>(
    async () => {
      // Criar devolve id e slug, alterar devolve nada: a tela nao usa nenhum
      // dos dois, e unificar em `void` evita um tipo de uniao inutil.
      if (artigoId) await baseDeConhecimentoApi.alterar(artigoId, { titulo, conteudo, categoria, publicado });
      else await baseDeConhecimentoApi.criar({ titulo, conteudo, categoria, publicado });
    },
    {
      onSuccess: () => {
        toast.success('Artigo salvo', publicado ? 'Já está em uso pelo suporte.' : 'Guardado como rascunho.');
        aoVoltar();
      },
      onError: (erro) => toast.error('Não foi possível salvar', erro.message),
    },
  );

  return (
    <div className="panel-shell grid gap-6">
      <PageHeader
        title={artigoId ? 'Editar artigo' : 'Escrever artigo'}
        description={slug ? `Endereço: ${slug}` : 'O endereço é derivado do título e não muda depois.'}
        actions={
          <Button variant="outline" onClick={aoVoltar}>
            Voltar
          </Button>
        }
      />

      <Card>
        <CardBody className="grid gap-4">
          <TextInput
            label="Título"
            value={titulo}
            maxLength={KB_TITULO_MAX}
            onChange={(e) => setTitulo(e.target.value)}
            hint="É o que mais pesa na busca: escreva como o cliente perguntaria."
          />
          <Select
            label="Categoria"
            value={categoria}
            onChange={(e) => setCategoria(e.target.value as KbCategoria)}
            options={KB_CATEGORIAS.map((c) => ({ value: c, label: KB_CATEGORIA_LABELS[c] }))}
          />
          <TextArea
            label="Conteúdo"
            rows={18}
            value={conteudo}
            maxLength={KB_CONTEUDO_MAX}
            onChange={(e) => setConteudo(e.target.value)}
            hint="Markdown. Os títulos (## ) são o que define o corte em trechos."
          />

          <p className="text-xs text-slate-500">
            {previa.length === 0
              ? 'Nenhum trecho ainda.'
              : `${previa.length} trecho(s): ${previa.map((t) => t.tituloSecao || 'sem título').join(' · ')}`}
          </p>

          {previa.length <= 1 && conteudo.trim() !== '' ? (
            <Alert tone="warning">
              Um trecho só. Divida em seções com títulos (<code>## </code>) para a busca encontrar cada resposta.
            </Alert>
          ) : null}

          <Switch
            label="Publicado"
            hint="Rascunho não é usado pelo suporte."
            checked={publicado}
            onChange={setPublicado}
          />

          <div className="flex flex-wrap gap-3">
            <Button loading={salvar.loading} onClick={() => salvar.run(undefined)}>
              Salvar
            </Button>
          </div>
        </CardBody>
      </Card>
    </div>
  );
}
