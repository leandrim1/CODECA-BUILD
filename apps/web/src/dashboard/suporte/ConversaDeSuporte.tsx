import { useEffect, useRef, useState } from 'react';
import { useLocation } from 'react-router-dom';
import { MessageSquarePlus, Send, Sparkles } from 'lucide-react';
import {
  PERGUNTA_MAX,
  TICKET_CATEGORIAS,
  TICKET_CATEGORIA_LABELS,
  formatDateTime,
  type TicketCategoria,
  type TrechoCitado,
} from '@codeca/shared';
import {
  Alert,
  Button,
  Card,
  CardBody,
  CardHeader,
  EmptyState,
  Select,
  TextArea,
  cx,
  useToast,
} from '@codeca/ui';
import { useTenantId } from '../../hooks/useAuth.js';
import { useMutation, useResource } from '../../hooks/useResource.js';
import { conversaApi } from '../../services/endpoints.js';
import type { ConversaMensagem } from '../../types/index.js';

/**
 * A conversa com o assistente de suporte.
 *
 * ## O que esta tela promete, e o que nao promete
 *
 * O assistente ORIENTA. Ele nao executa nada, nao mexe em plano, conteudo,
 * usuario nem cobranca. Por isso a tela nunca mostra um botao de "fazer por
 * mim": o que ela oferece, quando a resposta nao resolve, e falar com uma
 * pessoa.
 *
 * ## A saida para gente fica sempre visivel
 *
 * O botao de abrir chamado nao aparece so quando o assistente falha. Ele
 * esta na tela o tempo todo, porque quem quer falar com uma pessoa nao
 * deveria ter que convencer um robo primeiro. Quando o assistente falha, ele
 * so fica mais destacado.
 */

export function ConversaDeSuporte({ aoVerChamado }: { aoVerChamado: (ticketId: string) => void }) {
  const tenantId = useTenantId();
  const { state } = useLocation() as { state?: { de?: string } };
  const [conversaId, setConversaId] = useState<string | null>(null);
  /*
    A primeira pergunta, enquanto a resposta nao volta.

    Sem isto, a primeira pergunta -- que e a mais demorada, porque cria a
    conversa, busca na base e chama o modelo -- deixava a pessoa olhando um
    botao girando, sem ver nem a propria mensagem. O indicador de "escrevendo"
    so aparecia da segunda em diante. Foi visto na conferencia no navegador.
  */
  const [primeira, setPrimeira] = useState<string | null>(null);

  const lista = useResource(`conversas.listar`, () => conversaApi.listar(tenantId), [tenantId]);

  if (primeira !== null && !conversaId) {
    return <Esperando pergunta={primeira} />;
  }

  if (conversaId) {
    return (
      <Conversa
        conversaId={conversaId}
        aoVoltar={() => {
          setConversaId(null);
          lista.reload();
        }}
        aoVerChamado={aoVerChamado}
      />
    );
  }

  return (
    <div className="grid gap-5">
      <Comecar
        origemUrl={typeof state?.de === 'string' ? state.de : ''}
        assistenteAtivo={lista.data?.assistenteAtivo ?? true}
        aoEnviar={setPrimeira}
        aoComecar={(id) => {
          setPrimeira(null);
          setConversaId(id);
          lista.reload();
        }}
        aoFalhar={() => setPrimeira(null)}
      />

      {lista.data && lista.data.conversas.length > 0 ? (
        <Card>
          <CardHeader title="Conversas anteriores" />
          <CardBody>
            <ul className="grid gap-2">
              {lista.data.conversas.map((conversa) => (
                <li key={conversa.id}>
                  <button
                    type="button"
                    onClick={() => setConversaId(conversa.id)}
                    className="flex w-full flex-wrap items-center justify-between gap-3 rounded-xl border border-slate-200 p-3.5 text-left transition-colors duration-200 hover:bg-slate-50 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-brand-600"
                  >
                    <span className="min-w-0">
                      <span className="block truncate text-sm font-medium text-slate-900">
                        {conversa.titulo || 'Conversa'}
                      </span>
                      <span className="mt-0.5 block text-xs text-slate-500">
                        {formatDateTime(conversa.updatedAt)}
                      </span>
                    </span>
                    {conversa.status === 'escalada' ? (
                      <span className="flex-none text-xs text-slate-500">virou chamado</span>
                    ) : null}
                  </button>
                </li>
              ))}
            </ul>
          </CardBody>
        </Card>
      ) : null}
    </div>
  );
}

/**
 * A conversa antes de existir.
 *
 * Mostra a mensagem que a pessoa acabou de escrever e o indicador, enquanto a
 * conversa esta sendo criada do outro lado. Nao e enfeite: e o que separa
 * "esta vindo" de "travou".
 */
function Esperando({ pergunta }: { pergunta: string }) {
  return (
    <Card>
      <CardHeader title="Conversa" />
      <CardBody className="grid gap-3">
        <div className="grid gap-1 rounded-xl border border-brand-200 bg-brand-50/60 p-3.5">
          <p className="text-xs font-medium text-slate-700">Você</p>
          <p className="whitespace-pre-wrap text-sm leading-relaxed text-slate-700">{pergunta}</p>
        </div>
        <Digitando />
      </CardBody>
    </Card>
  );
}

/** A primeira pergunta. */
function Comecar({
  origemUrl,
  assistenteAtivo,
  aoEnviar,
  aoComecar,
  aoFalhar,
}: {
  origemUrl: string;
  assistenteAtivo: boolean;
  aoEnviar: (pergunta: string) => void;
  aoComecar: (id: string) => void;
  aoFalhar: () => void;
}) {
  const tenantId = useTenantId();
  const toast = useToast();
  const [pergunta, setPergunta] = useState('');

  const abrir = useMutation<void, { id: string }>(
    () => conversaApi.abrir(tenantId, { pergunta: pergunta.trim(), origemUrl }),
    {
      onSuccess: (criada) => aoComecar(criada.id),
      onError: (erro) => {
        aoFalhar();
        toast.error('Não foi possível enviar', erro.message);
      },
    },
  );

  return (
    <Card>
      <CardHeader title="Suporte" />
      <CardBody className="grid gap-4">
        {/*
          A saudacao e um balao, e nao so um cabecalho: a tela abre parecendo
          a conversa que ela e, em vez de um formulario. Ela vem da
          plataforma, nao do modelo -- nenhuma chamada e feita antes de haver
          pergunta --, e por isso aparece como "Suporte", igual as demais
          mensagens de sistema.
        */}
        <div className="grid gap-1 rounded-xl border border-slate-200 bg-white p-3.5">
          <p className="text-xs font-medium text-slate-700">Suporte</p>
          <p className="text-sm leading-relaxed text-slate-700">
            {assistenteAtivo
              ? 'Olá! Como posso ajudar? Escreva sua dúvida que eu respondo a partir do material do suporte. Se eu não souber, ou se você preferir, a gente abre um chamado para uma pessoa.'
              : 'Olá! O atendimento automático está desligado agora. Escreva sua dúvida e ela vira um chamado para uma pessoa do suporte.'}
          </p>
        </div>

        <TextArea
          label="Sua dúvida"
          rows={4}
          value={pergunta}
          maxLength={PERGUNTA_MAX}
          onChange={(e) => setPergunta(e.target.value)}
          placeholder="como mudo o horário de atendimento do meu site"
        />
        <div>
          <Button
            loading={abrir.loading}
            disabled={pergunta.trim().length < 2}
            onClick={() => {
              aoEnviar(pergunta.trim());
              void abrir.run(undefined);
            }}
            icon={<Send aria-hidden="true" className="size-4" />}
          >
            Enviar
          </Button>
        </div>
      </CardBody>
    </Card>
  );
}

function Conversa({
  conversaId,
  aoVoltar,
  aoVerChamado,
}: {
  conversaId: string;
  aoVoltar: () => void;
  aoVerChamado: (ticketId: string) => void;
}) {
  const tenantId = useTenantId();
  const toast = useToast();
  const [pergunta, setPergunta] = useState('');
  const [esperando, setEsperando] = useState(false);
  const [ultimaFalha, setUltimaFalha] = useState<string | null>(null);
  const fim = useRef<HTMLDivElement | null>(null);

  const conversa = useResource(
    `conversa.detalhe:${conversaId}`,
    () => conversaApi.detalhe(tenantId, conversaId),
    [tenantId, conversaId],
  );

  // Rola para a última mensagem a cada atualização: numa conversa, o que
  // importa é o fim, e não o começo.
  useEffect(() => {
    fim.current?.scrollIntoView({ block: 'end' });
  }, [conversa.data?.mensagens.length, esperando]);

  const enviar = useMutation<string, { falha: string | null }>(
    (texto) => conversaApi.perguntar(tenantId, conversaId, texto),
    {
      onSuccess: (resultado) => {
        setUltimaFalha(resultado.falha);
        setPergunta('');
        conversa.reload();
      },
      onError: (erro) => toast.error('Não foi possível enviar', erro.message),
    },
  );

  async function perguntar() {
    const texto = pergunta.trim();
    if (texto.length < 2) return;
    setEsperando(true);
    await enviar.run(texto);
    setEsperando(false);
  }

  return (
    <div className="grid gap-4">
      {conversa.data ? (
        <Card>
          <CardHeader
            title={conversa.data.titulo || 'Conversa'}
            description={
              conversa.data.chamado
                ? `Esta conversa virou o chamado ${conversa.data.chamado.numero}.`
                : undefined
            }
            actions={
              <div className="flex flex-wrap gap-2">
                {conversa.data.chamado ? (
                  <Button size="sm" onClick={() => aoVerChamado(conversa.data!.chamado!.id)}>
                    Ver o chamado
                  </Button>
                ) : null}
                <Button variant="outline" size="sm" onClick={aoVoltar}>
                  Voltar
                </Button>
              </div>
            }
          />
          <CardBody className="grid gap-4">
            <ol className="grid gap-3">
              {conversa.data.mensagens.map((mensagem) => (
                <li key={mensagem.id}>
                  <Balao mensagem={mensagem} />
                </li>
              ))}
              {esperando ? (
                <li>
                  <Digitando />
                </li>
              ) : null}
            </ol>
            <div ref={fim} />

            {conversa.data.status === 'aberta' ? (
              <>
                <TextArea
                  label="Sua mensagem"
                  rows={3}
                  value={pergunta}
                  maxLength={PERGUNTA_MAX}
                  onChange={(e) => setPergunta(e.target.value)}
                />
                <div className="flex flex-wrap items-center gap-3">
                  <Button
                    loading={enviar.loading}
                    disabled={pergunta.trim().length < 2}
                    onClick={() => void perguntar()}
                    icon={<Send aria-hidden="true" className="size-4" />}
                  >
                    Enviar
                  </Button>
                  <Escalar
                    conversaId={conversaId}
                    destacado={ultimaFalha !== null}
                    aoEscalar={(ticketId) => {
                      conversa.reload();
                      aoVerChamado(ticketId);
                    }}
                  />
                </div>
              </>
            ) : (
              <Alert tone="info">
                {conversa.data.chamado
                  ? 'Esta conversa virou um chamado. O suporte responde por lá.'
                  : 'Esta conversa foi encerrada.'}
              </Alert>
            )}
          </CardBody>
        </Card>
      ) : (
        <EmptyState title="Carregando a conversa" description="Um instante." />
      )}
    </div>
  );
}

function Balao({ mensagem }: { mensagem: ConversaMensagem }) {
  const doCliente = mensagem.autor === 'cliente';
  const doSistema = mensagem.autor === 'sistema';

  return (
    <div
      className={cx(
        'grid gap-1 rounded-xl border p-3.5',
        doCliente
          ? 'border-brand-200 bg-brand-50/60'
          : doSistema
            ? 'border-amber-200 bg-amber-50'
            : 'border-slate-200 bg-white',
      )}
    >
      <p className="flex flex-wrap items-baseline gap-2 text-xs text-slate-500">
        <span className="font-medium text-slate-700">
          {doCliente ? 'Você' : doSistema ? 'Suporte' : 'Assistente'}
        </span>
        {formatDateTime(mensagem.createdAt)}
      </p>
      <p className="whitespace-pre-wrap text-sm leading-relaxed text-slate-700">{mensagem.corpo}</p>
      {mensagem.trechos.length > 0 ? <Fontes trechos={mensagem.trechos} /> : null}
    </div>
  );
}

/**
 * O material que o assistente recebeu para responder.
 *
 * O rotulo diz "consultou", e nao "de onde veio", porque e isso que sabemos:
 * estes sao os trechos ENTREGUES ao assistente, e nao necessariamente os que
 * ele usou. Escrever "de onde veio a resposta" seria afirmar uma procedencia
 * que ninguem mediu -- e a primeira conferencia no navegador mostrou
 * exatamente isso: a resposta sobre horario vinha com tres artigos listados,
 * dois deles so recuperados junto.
 *
 * Mesmo assim vale estar na tela: e o que permite a pessoa conferir, e o que
 * torna visivel quando o assistente respondeu com o material errado na mao.
 */
function Fontes({ trechos }: { trechos: TrechoCitado[] }) {
  const titulos = [...new Set(trechos.map((t) => t.artigoTitulo))];
  return (
    <p className="mt-1 text-xs text-slate-500">
      O assistente consultou: {titulos.join(' · ')}
    </p>
  );
}

/** O indicador de que a resposta esta vindo. */
function Digitando() {
  return (
    <div className="flex items-center gap-2 rounded-xl border border-slate-200 bg-white p-3.5">
      <Sparkles aria-hidden="true" className="size-4 animate-pulse text-brand-600" />
      <span className="text-sm text-slate-500" role="status">
        O assistente está escrevendo…
      </span>
    </div>
  );
}

/** Falar com uma pessoa. Sempre disponivel. */
function Escalar({
  conversaId,
  destacado,
  aoEscalar,
}: {
  conversaId: string;
  destacado: boolean;
  aoEscalar: (ticketId: string) => void;
}) {
  const tenantId = useTenantId();
  const toast = useToast();
  const [aberto, setAberto] = useState(false);
  const [categoria, setCategoria] = useState<TicketCategoria>('outro');

  const escalar = useMutation<void, { ticketId: string; numero: number }>(
    () => conversaApi.escalar(tenantId, conversaId, categoria),
    {
      onSuccess: (criado) => {
        toast.success(`Chamado ${criado.numero} aberto`, 'A conversa inteira foi junto.');
        aoEscalar(criado.ticketId);
      },
      onError: (erro) => toast.error('Não foi possível abrir o chamado', erro.message),
    },
  );

  if (!aberto) {
    return (
      <Button
        variant={destacado ? 'primary' : 'outline'}
        onClick={() => setAberto(true)}
        icon={<MessageSquarePlus aria-hidden="true" className="size-4" />}
      >
        Falar com uma pessoa
      </Button>
    );
  }

  return (
    <div className="flex flex-wrap items-end gap-3">
      <Select
        label="Sobre o que é"
        className="basis-56"
        value={categoria}
        onChange={(e) => setCategoria(e.target.value as TicketCategoria)}
        options={TICKET_CATEGORIAS.map((c) => ({ value: c, label: TICKET_CATEGORIA_LABELS[c] }))}
      />
      <Button loading={escalar.loading} onClick={() => void escalar.run(undefined)}>
        Abrir chamado
      </Button>
      <Button variant="ghost" onClick={() => setAberto(false)}>
        Cancelar
      </Button>
    </div>
  );
}
