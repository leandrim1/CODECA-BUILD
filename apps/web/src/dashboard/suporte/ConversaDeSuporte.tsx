import { useEffect, useRef, useState } from 'react';
import { useLocation, useNavigate, useParams } from 'react-router-dom';
import {
  MessageSquarePlus,
  PanelLeftClose,
  PanelLeftOpen,
  Plus,
  Send,
  Sparkles,
  Trash2,
} from 'lucide-react';
import {
  CONVERSA_STATUS_LABELS,
  MOTIVOS_DE_ESCALADA,
  MOTIVO_DE_ESCALADA_LABELS,
  PERGUNTA_MAX,
  SUPORTE_AUTOR_LABELS,
  TICKET_CATEGORIAS,
  TICKET_CATEGORIA_LABELS,
  conversaComPessoa,
  formatDateTime,
  type ConversaStatus,
  type MotivoDeEscalada,
  type TicketCategoria,
  type TrechoCitado,
} from '@codeca/shared';
import { Alert, Button, ConfirmDialog, Select, cx, useToast } from '@codeca/ui';
import { useTenantId } from '../../hooks/useAuth.js';
import { useConsultaDeMidia } from '../../hooks/useConsultaDeMidia.js';
import { useMutation, useResource } from '../../hooks/useResource.js';
import { conversaApi } from '../../services/endpoints.js';
import type { ConversaMensagem, ConversaResumo } from '../../types/index.js';

/**
 * A conversa com o suporte.
 *
 * ## Dois modos, um lugar
 *
 * A conversa comeca com o assistente e pode passar para uma pessoa. O que
 * muda e QUEM responde -- nao a tela. Antes do redesenho, pedir uma pessoa
 * encerrava a conversa e mandava o cliente para outra aba procurar a
 * resposta; quem pediu ajuda tinha que descobrir sozinho para onde ela foi.
 *
 * ## O que esta tela promete, e o que nao promete
 *
 * O assistente ORIENTA. Ele nao executa nada, nao mexe em plano, conteudo,
 * usuario nem cobranca. Por isso a tela nunca mostra um botao de "fazer por
 * mim": o que ela oferece, quando a resposta nao resolve, e falar com uma
 * pessoa -- e esse botao esta sempre visivel, porque quem quer uma pessoa
 * nao deveria ter que convencer um robo primeiro.
 */

/** Perguntas que a maioria faz, para quem chega sem saber por onde comecar. */
const SUGESTOES = [
  'Como configurar meu site?',
  'Como cadastrar conteúdos?',
  'Como conectar meu domínio?',
  'Como gerenciar meus usuários?',
  'Como funciona meu plano?',
] as const;

const TOM_DO_STATUS: Record<ConversaStatus, string> = {
  aberta: 'text-slate-500',
  aguardando_humano: 'text-amber-700',
  em_humano: 'text-brand-700',
  respondida: 'text-emerald-700',
  encerrada: 'text-slate-500',
};

export function ConversaDeSuporte({ aoVerChamado }: { aoVerChamado: (ticketId: string) => void }) {
  const tenantId = useTenantId();
  const navegar = useNavigate();
  const { conversaId } = useParams<{ conversaId: string }>();
  const { state } = useLocation() as { state?: { de?: string } };
  /*
    No celular o historico fica recolhido enquanto ha conversa aberta.

    Empilhado, ele empurra a conversa para baixo: com uma duzia de conversas
    a pessoa rola a tela inteira antes de chegar no que veio ler. No
    computador ele fica aberto, porque ali e uma coluna ao lado e nao custa
    nada.
  */
  const ehCelular = useConsultaDeMidia('(max-width: 1023px)');
  const [barraAberta, setBarraAberta] = useState(true);

  /*
    Recolhe ao ENTRAR numa conversa, e so isso.

    Forcar `aberta=false` na hora de desenhar seria mais curto e quebraria o
    botao: o estado continuaria `true`, e alternar nao mudaria nada. Aqui o
    estado e a unica fonte, e quem quiser ver o historico abre.
  */
  useEffect(() => {
    if (ehCelular && conversaId) setBarraAberta(false);
  }, [ehCelular, conversaId]);

  const lista = useResource('conversas.listar', () => conversaApi.listar(tenantId), [tenantId]);

  const abrir = (id: string | null) =>
    navegar(id ? `/painel/suporte/${id}` : '/painel/suporte', { replace: false });

  return (
    <div className="grid gap-4 lg:grid-cols-[auto_minmax(0,1fr)] lg:items-start">
      <BarraDeConversas
        aberta={barraAberta}
        emCelular={ehCelular}
        conversas={lista.data?.conversas ?? []}
        atual={conversaId ?? null}
        onAlternar={() => setBarraAberta((a) => !a)}
        onAbrir={abrir}
        onRecarregar={() => lista.reload()}
      />

      <div className="min-w-0">
        {conversaId ? (
          <Conversa
            conversaId={conversaId}
            aoVerChamado={aoVerChamado}
            aoMudar={() => lista.reload()}
          />
        ) : (
          <TelaInicial
            origemUrl={typeof state?.de === 'string' ? state.de : ''}
            assistenteAtivo={lista.data?.assistenteAtivo ?? true}
            aoComecar={(id) => {
              lista.reload();
              abrir(id);
            }}
          />
        )}
      </div>
    </div>
  );
}

/** O historico, recolhivel. Sem logo: o painel ja tem a dele na barra global. */
function BarraDeConversas({
  aberta,
  emCelular,
  conversas,
  atual,
  onAlternar,
  onAbrir,
  onRecarregar,
}: {
  aberta: boolean;
  emCelular: boolean;
  conversas: ConversaResumo[];
  atual: string | null;
  onAlternar: () => void;
  onAbrir: (id: string | null) => void;
  onRecarregar: () => void;
}) {
  const tenantId = useTenantId();
  const toast = useToast();
  const [paraExcluir, setParaExcluir] = useState<ConversaResumo | null>(null);

  const excluir = useMutation<string, void>((id) => conversaApi.excluir(tenantId, id), {
    onSuccess: (_resultado, id) => {
      toast.success('Conversa excluída');
      setParaExcluir(null);
      if (id === atual) onAbrir(null);
      onRecarregar();
    },
    onError: (erro) => toast.error('Não foi possível excluir', erro.message),
  });

  return (
    <aside
      className={cx(
        'rounded-2xl border border-slate-200 bg-white',
        aberta ? 'w-full lg:w-72' : 'w-full lg:w-auto',
      )}
    >
      <div className="flex items-center gap-2 border-b border-slate-200 p-3">
        <Button
          size="sm"
          className={aberta ? 'grow' : ''}
          onClick={() => onAbrir(null)}
          icon={<Plus aria-hidden="true" className="size-4" />}
        >
          {aberta ? 'Nova conversa' : <span className="sr-only">Nova conversa</span>}
        </Button>
        {/*
          No celular o botao mostra quantas conversas estao escondidas: um
          icone mudo nao diria que ha historico ali embaixo.
        */}
        <button
          type="button"
          onClick={onAlternar}
          aria-pressed={!aberta}
          aria-label={aberta ? 'Recolher histórico' : 'Expandir histórico'}
          title={aberta ? 'Recolher histórico' : 'Expandir histórico'}
          className="flex size-9 flex-none items-center justify-center rounded-xl text-slate-500 transition-colors duration-200 hover:bg-slate-100 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-brand-600"
        >
          {emCelular && !aberta && conversas.length > 0 ? (
            <span className="text-xs font-medium">{conversas.length}</span>
          ) : null}
          {emCelular && !aberta && conversas.length > 0 ? null : aberta ? (
            <PanelLeftClose aria-hidden="true" className="size-4" />
          ) : (
            <PanelLeftOpen aria-hidden="true" className="size-4" />
          )}
        </button>
      </div>

      {aberta ? (
        <div className="grid gap-1 p-3">
          <p className="px-1 pb-1 text-xs font-medium uppercase tracking-wide text-slate-500">
            Histórico
          </p>
          {conversas.length === 0 ? (
            <p className="px-1 py-2 text-sm text-slate-500">Nenhuma conversa ainda.</p>
          ) : (
            <ul className="grid gap-1">
              {conversas.map((conversa) => (
                <li key={conversa.id} className="group relative">
                  <button
                    type="button"
                    onClick={() => onAbrir(conversa.id)}
                    aria-current={conversa.id === atual ? 'true' : undefined}
                    className={cx(
                      'w-full rounded-xl p-2.5 pr-9 text-left transition-colors duration-200',
                      'focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-brand-600',
                      conversa.id === atual ? 'bg-brand-50' : 'hover:bg-slate-50',
                    )}
                  >
                    <span className="block truncate text-sm text-slate-900">
                      {conversa.titulo || 'Conversa'}
                    </span>
                    <span className="mt-0.5 flex flex-wrap items-center gap-1.5 text-xs text-slate-500">
                      {formatDateTime(conversa.updatedAt)}
                      {conversa.status !== 'aberta' ? (
                        <span className={TOM_DO_STATUS[conversa.status]}>
                          · {CONVERSA_STATUS_LABELS[conversa.status]}
                        </span>
                      ) : null}
                    </span>
                  </button>
                  <button
                    type="button"
                    onClick={() => setParaExcluir(conversa)}
                    aria-label={`Excluir a conversa ${conversa.titulo || ''}`}
                    className="absolute right-1.5 top-2.5 flex size-7 items-center justify-center rounded-lg text-slate-400 opacity-0 transition-opacity duration-200 hover:bg-slate-200 hover:text-slate-700 focus-visible:opacity-100 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-brand-600 group-hover:opacity-100"
                  >
                    <Trash2 aria-hidden="true" className="size-4" />
                  </button>
                </li>
              ))}
            </ul>
          )}
        </div>
      ) : null}

      <ConfirmDialog
        open={paraExcluir !== null}
        title="Excluir esta conversa?"
        confirmLabel="Excluir"
        tone="danger"
        loading={excluir.loading}
        onConfirm={() => {
          if (paraExcluir) void excluir.run(paraExcluir.id);
        }}
        onCancel={() => setParaExcluir(null)}
        message="As mensagens desta conversa são apagadas e não voltam. Se ela virou um chamado, o chamado continua no seu histórico de atendimento."
      />
    </aside>
  );
}

/** A tela de quem ainda nao perguntou nada. */
function TelaInicial({
  origemUrl,
  assistenteAtivo,
  aoComecar,
}: {
  origemUrl: string;
  assistenteAtivo: boolean;
  aoComecar: (id: string) => void;
}) {
  const tenantId = useTenantId();
  const toast = useToast();
  const [pergunta, setPergunta] = useState('');
  const [enviando, setEnviando] = useState<string | null>(null);

  const abrir = useMutation<string, { id: string }>(
    (texto) => conversaApi.abrir(tenantId, { pergunta: texto, origemUrl }),
    {
      onSuccess: (criada) => aoComecar(criada.id),
      onError: (erro) => {
        setEnviando(null);
        toast.error('Não foi possível enviar', erro.message);
      },
    },
  );

  async function enviar(texto: string) {
    const limpo = texto.trim();
    if (limpo.length < 2) return;
    setEnviando(limpo);
    await abrir.run(limpo);
  }

  /*
    Enquanto a conversa e criada, a tela ja mostra a mensagem e o indicador.
    Sem isto, a primeira pergunta -- a mais demorada, porque cria a conversa,
    busca na base e chama o modelo -- deixava a pessoa olhando um botao
    girando, sem ver nem o que ela mesma escreveu.
  */
  if (enviando) {
    return (
      <div className="rounded-2xl border border-slate-200 bg-white p-4">
        <ol className="grid gap-3">
          <li>
            <Balao mensagem={{ id: 'provisoria', autor: 'cliente', corpo: enviando, trechos: [], createdAt: new Date().toISOString() }} />
          </li>
          <li>
            <Digitando />
          </li>
        </ol>
      </div>
    );
  }

  return (
    <div className="grid gap-6 rounded-2xl border border-slate-200 bg-white p-6 sm:p-10">
      <div className="grid gap-2 text-center">
        <h2 className="text-2xl font-semibold text-slate-900">Como podemos ajudar?</h2>
        <p className="mx-auto max-w-xl text-sm leading-relaxed text-slate-500">
          Converse com nosso assistente e encontre soluções para suas dúvidas sobre a CODECA Build.
        </p>
      </div>

      {!assistenteAtivo ? (
        <Alert tone="info">
          O atendimento automático está desligado agora. O que você escrever vira um chamado para
          uma pessoa do suporte.
        </Alert>
      ) : null}

      <ul className="mx-auto flex max-w-2xl flex-wrap justify-center gap-2">
        {SUGESTOES.map((sugestao) => (
          <li key={sugestao}>
            <button
              type="button"
              onClick={() => void enviar(sugestao)}
              className="rounded-full border border-slate-200 px-3.5 py-2 text-sm text-slate-700 transition-colors duration-200 hover:border-brand-300 hover:bg-brand-50 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-brand-600"
            >
              {sugestao}
            </button>
          </li>
        ))}
      </ul>

      <Campo
        valor={pergunta}
        onChange={setPergunta}
        onEnviar={() => void enviar(pergunta)}
        enviando={abrir.loading}
        rotulo="Sua dúvida"
      />
    </div>
  );
}

function Conversa({
  conversaId,
  aoVerChamado,
  aoMudar,
}: {
  conversaId: string;
  aoVerChamado: (ticketId: string) => void;
  aoMudar: () => void;
}) {
  const tenantId = useTenantId();
  const toast = useToast();
  const [texto, setTexto] = useState('');
  const [esperando, setEsperando] = useState(false);
  const [ultimaFalha, setUltimaFalha] = useState<string | null>(null);
  const fim = useRef<HTMLDivElement | null>(null);

  const conversa = useResource(
    `conversa.detalhe:${conversaId}`,
    () => conversaApi.detalhe(tenantId, conversaId),
    [tenantId, conversaId],
  );

  // Numa conversa o que importa e o fim, e nao o comeco.
  useEffect(() => {
    fim.current?.scrollIntoView({ block: 'end' });
  }, [conversa.data?.mensagens.length, esperando]);

  const enviar = useMutation<string, { falha: string | null }>(
    (pergunta) => conversaApi.perguntar(tenantId, conversaId, pergunta),
    {
      onSuccess: (resultado) => {
        setUltimaFalha(resultado.falha);
        setTexto('');
        conversa.reload();
        aoMudar();
      },
      onError: (erro) => toast.error('Não foi possível enviar', erro.message),
    },
  );

  async function perguntar() {
    const limpo = texto.trim();
    if (limpo.length < 2) return;
    setEsperando(true);
    await enviar.run(limpo);
    setEsperando(false);
  }

  if (!conversa.data) {
    return (
      <div className="rounded-2xl border border-slate-200 bg-white p-6 text-sm text-slate-500">
        Carregando a conversa…
      </div>
    );
  }

  const dados = conversa.data;
  const comPessoa = conversaComPessoa(dados.status);
  const encerrada = dados.status === 'encerrada';

  return (
    <div className="grid gap-3 rounded-2xl border border-slate-200 bg-white p-4 sm:p-5">
      <header className="flex flex-wrap items-center justify-between gap-3 border-b border-slate-200 pb-3">
        <div className="min-w-0">
          <h2 className="truncate text-sm font-medium text-slate-900">
            {dados.titulo || 'Conversa'}
          </h2>
          <p className={cx('text-xs', TOM_DO_STATUS[dados.status])}>
            {CONVERSA_STATUS_LABELS[dados.status]}
            {dados.chamado ? ` · chamado ${dados.chamado.numero}` : ''}
          </p>
        </div>
        {dados.chamado ? (
          <Button variant="outline" size="sm" onClick={() => aoVerChamado(dados.chamado!.id)}>
            Ver o chamado
          </Button>
        ) : null}
      </header>

      <ol className="grid gap-3">
        {dados.mensagens.map((mensagem) => (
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

      {encerrada ? (
        <Alert tone="info">Esta conversa foi encerrada. Comece uma nova quando precisar.</Alert>
      ) : (
        <div className="grid gap-3 border-t border-slate-200 pt-3">
          {comPessoa ? (
            <p className="text-xs text-slate-500">
              Esta conversa está com o suporte. O que você escrever aqui chega a quem está
              atendendo.
            </p>
          ) : null}

          <Campo
            valor={texto}
            onChange={setTexto}
            onEnviar={() => void perguntar()}
            enviando={enviar.loading}
            rotulo="Sua mensagem"
          />

          {comPessoa ? null : (
            <Escalar
              conversaId={conversaId}
              destacado={ultimaFalha !== null}
              aoEscalar={() => {
                conversa.reload();
                aoMudar();
              }}
            />
          )}
        </div>
      )}
    </div>
  );
}

/**
 * O campo de mensagem.
 *
 * Enter envia, Shift+Enter quebra linha -- a convencao de qualquer chat, e o
 * contrario disso faz quem digita rapido mandar frase pela metade. A altura
 * acompanha o texto ate um teto, para uma mensagem longa nao empurrar a
 * conversa inteira para fora da tela.
 */
function Campo({
  valor,
  onChange,
  onEnviar,
  enviando,
  rotulo,
}: {
  valor: string;
  onChange: (v: string) => void;
  onEnviar: () => void;
  enviando: boolean;
  rotulo: string;
}) {
  const area = useRef<HTMLTextAreaElement | null>(null);

  useEffect(() => {
    const el = area.current;
    if (!el) return;
    el.style.height = 'auto';
    el.style.height = `${Math.min(el.scrollHeight, 180)}px`;
  }, [valor]);

  const vazio = valor.trim().length < 2;

  return (
    <div className="grid gap-2">
      <div className="flex items-end gap-2 rounded-2xl border border-slate-300 bg-white p-2 focus-within:border-brand-500">
        <label className="sr-only" htmlFor="campo-da-conversa">
          {rotulo}
        </label>
        <textarea
          id="campo-da-conversa"
          ref={area}
          rows={1}
          value={valor}
          maxLength={PERGUNTA_MAX}
          placeholder="Escreva sua mensagem…"
          onChange={(e) => onChange(e.target.value)}
          onKeyDown={(e) => {
            if (e.key === 'Enter' && !e.shiftKey) {
              e.preventDefault();
              if (!vazio && !enviando) onEnviar();
            }
          }}
          className="max-h-44 min-h-10 w-full resize-none bg-transparent px-2 py-1.5 text-sm text-slate-900 outline-none placeholder:text-slate-400"
        />
        <Button
          size="icon"
          aria-label="Enviar mensagem"
          disabled={vazio}
          loading={enviando}
          onClick={onEnviar}
          icon={<Send aria-hidden="true" className="size-4" />}
        />
      </div>
      <p className="text-center text-xs text-slate-500">
        Respostas geradas por inteligência artificial podem conter imprecisões.
      </p>
    </div>
  );
}

/**
 * Tira a marcacao que o modelo insiste em escrever.
 *
 * A instrucao pede texto simples, mas o material da base e markdown e o
 * modelo tende a espelhar o estilo: visto na conferencia, a resposta chegou
 * com `**Site -> Contato**` e a tela mostrou os asteriscos.
 *
 * Nao e um interpretador de markdown: e uma limpeza. Interpretar exigiria
 * uma dependencia nova no caminho que exibe texto de terceiro, e o ganho --
 * negrito -- nao paga a superficie.
 */
function semMarcacao(texto: string): string {
  return texto
    .replace(/\*\*(.+?)\*\*/g, '$1')
    .replace(/__(.+?)__/g, '$1')
    .replace(/`([^`]+)`/g, '$1');
}

function Balao({ mensagem }: { mensagem: ConversaMensagem }) {
  const doCliente = mensagem.autor === 'cliente';
  const daPessoa = mensagem.autor === 'suporte';
  const doSistema = mensagem.autor === 'sistema';

  return (
    <div className={cx('flex', doCliente ? 'justify-end' : 'justify-start')}>
      <div
        className={cx(
          'grid max-w-[46rem] gap-1 rounded-2xl px-4 py-3',
          doCliente
            ? 'bg-brand-600 text-white'
            : daPessoa
              ? 'border border-emerald-200 bg-emerald-50'
              : doSistema
                ? 'border border-amber-200 bg-amber-50'
                : 'border border-slate-200 bg-white',
        )}
      >
        <p
          className={cx(
            'flex flex-wrap items-baseline gap-2 text-xs',
            doCliente ? 'text-white/80' : 'text-slate-500',
          )}
        >
          <span className={cx('font-medium', doCliente ? 'text-white' : 'text-slate-700')}>
            {SUPORTE_AUTOR_LABELS[mensagem.autor]}
          </span>
          {formatDateTime(mensagem.createdAt)}
        </p>
        <p
          className={cx(
            'whitespace-pre-wrap text-sm leading-relaxed',
            doCliente ? 'text-white' : 'text-slate-700',
          )}
        >
          {semMarcacao(mensagem.corpo)}
        </p>
        {mensagem.trechos.length > 0 ? <Fontes trechos={mensagem.trechos} /> : null}
      </div>
    </div>
  );
}

/**
 * O material que o assistente recebeu para responder.
 *
 * O rotulo diz "consultou", e nao "de onde veio", porque e isso que sabemos:
 * estes sao os trechos ENTREGUES ao assistente, e nao necessariamente os que
 * ele usou. Mesmo assim vale estar na tela -- e o que torna visivel quando o
 * assistente respondeu com o material errado na mao.
 */
function Fontes({ trechos }: { trechos: TrechoCitado[] }) {
  const titulos = [...new Set(trechos.map((t) => t.artigoTitulo))];
  return <p className="mt-1 text-xs text-slate-500">O assistente consultou: {titulos.join(' · ')}</p>;
}

function Digitando() {
  return (
    <div className="flex justify-start">
      <div className="flex items-center gap-2 rounded-2xl border border-slate-200 bg-white px-4 py-3">
        <Sparkles aria-hidden="true" className="size-4 animate-pulse text-brand-600" />
        <span className="text-sm text-slate-500" role="status">
          O assistente está escrevendo…
        </span>
      </div>
    </div>
  );
}

/** Falar com uma pessoa. Sempre disponivel, com confirmacao e motivo. */
function Escalar({
  conversaId,
  destacado,
  aoEscalar,
}: {
  conversaId: string;
  destacado: boolean;
  aoEscalar: () => void;
}) {
  const tenantId = useTenantId();
  const toast = useToast();
  const [aberto, setAberto] = useState(false);
  const [categoria, setCategoria] = useState<TicketCategoria>('outro');
  const [motivo, setMotivo] = useState<MotivoDeEscalada>('nao_resolveu');

  const escalar = useMutation<void, { ticketId: string; numero: number }>(
    () => conversaApi.escalar(tenantId, conversaId, { categoria, motivo }),
    {
      onSuccess: (criado) => {
        toast.success(`Chamado ${criado.numero} aberto`, 'A resposta aparece nesta conversa.');
        setAberto(false);
        aoEscalar();
      },
      onError: (erro) => toast.error('Não foi possível abrir o chamado', erro.message),
    },
  );

  return (
    <>
      <div>
        <Button
          variant={destacado ? 'primary' : 'outline'}
          size="sm"
          onClick={() => setAberto(true)}
          icon={<MessageSquarePlus aria-hidden="true" className="size-4" />}
        >
          Solicitar atendimento humano
        </Button>
      </div>

      <ConfirmDialog
        open={aberto}
        title="Falar com uma pessoa do suporte?"
        confirmLabel="Solicitar atendimento"
        /*
          `primary`, e nao o `danger` padrao do dialogo: pedir ajuda nao e
          ação destrutiva, e um botao vermelho diz a quem esta com problema
          que ele esta prestes a quebrar mais alguma coisa.
        */
        tone="primary"
        loading={escalar.loading}
        onConfirm={() => void escalar.run(undefined)}
        onCancel={() => setAberto(false)}
        message={
          <div className="grid gap-3">
          <p className="text-sm leading-relaxed text-slate-700">
            Esta conversa será encaminhada ao suporte da CODECA Build. Tudo o que você escreveu vai
            junto — você não precisa repetir nada. A resposta aparece aqui mesmo.
          </p>
          <Select
            label="Por que você precisa de uma pessoa?"
            value={motivo}
            onChange={(e) => setMotivo(e.target.value as MotivoDeEscalada)}
            options={MOTIVOS_DE_ESCALADA.map((m) => ({
              value: m,
              label: MOTIVO_DE_ESCALADA_LABELS[m],
            }))}
          />
          <Select
            label="Sobre o que é"
            value={categoria}
            onChange={(e) => setCategoria(e.target.value as TicketCategoria)}
            options={TICKET_CATEGORIAS.map((c) => ({ value: c, label: TICKET_CATEGORIA_LABELS[c] }))}
            />
          </div>
        }
      />
    </>
  );
}
