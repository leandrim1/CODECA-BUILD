# Status das funcionalidades

O que esta implementado e funcionando contra o banco, o que depende de
configuracao externa para funcionar e o que nao foi implementado. Nada aqui esta
marcado como concluido por existir apenas na interface.

Legenda:

- **Pronto** — implementado de ponta a ponta, persistindo no Neon, com teste
  automatizado ou verificavel no fluxo completo.
- **Pronto, depende de credencial** — o codigo esta completo; sem a variavel de
  ambiente o recurso se recusa a operar e diz por que (nunca finge sucesso).
- **Nao implementado** — fora do escopo entregue; descrito aqui para nao ser
  confundido com o que existe.

## Fundacao

| Item | Status | Observacao |
| --- | --- | --- |
| Monorepo pnpm (`apps/*`, `packages/*`) | Pronto | TypeScript estrito em todos os pacotes |
| Schema no Neon com 42 tabelas | Pronto | UUIDs, timestamps, enums, FKs, indices; isolamento `(site_id, tenant_id)` conferido pelo banco |
| Migracoes versionadas | Pronto | `packages/database/migrations`, aplicadas tambem nos testes |
| Migracoes aplicadas no deploy | Pronto | o build de producao na Vercel aplica as pendentes e falha se alguma quebrar |
| Planos padrao em instalacao nova | Pronto | criados apenas com a tabela vazia; nunca sobrescrevem ajustes do painel |
| Primeiro administrador sem passo manual | Pronto | a primeira conta cadastrada assume o painel mestre, uma unica vez |
| Seed de planos / admin / demonstracao | Pronto | `pnpm db:seed` |
| Conexao com transacoes | Pronto | driver `neon-serverless`; cadastro de site, troca de modulos e emissao de chave sao atomicos |
| `.env.example` sem credenciais reais | Pronto | somente nomes e exemplos ficticios |

## Contas, acesso e isolamento

| Item | Status | Observacao |
| --- | --- | --- |
| Cadastro de empresa + proprietario | Pronto | cria empresa, site com os modulos do segmento padrao e assinatura de avaliacao |
| Login, logout, sessoes ativas, encerrar outras sessoes | Pronto | token opaco, cookie HttpOnly |
| Verificacao de e-mail | Pronto, depende de credencial | sem `RESEND_API_KEY` o link vai para o log do servidor; o **reenvio** da confirmacao recusa com `501` em vez de prometer o que nao envia |
| Recuperacao de senha | Pronto, depende de credencial | sem `RESEND_API_KEY` a rota **recusa com `501`**: antes respondia "enviado", o link ficava no log e a pessoa ficava trancada fora da conta |
| Diagnostico do envio de e-mail (painel mestre) | Pronto | cartao na visao geral da plataforma: veredito do provedor, dominios com situacao de verificacao e teste de envio para o proprio e-mail de quem clica. Mais `pnpm run validate:email`, que fala com o provedor de verdade |
| Convite de colaboradores | Pronto, depende de credencial | o vinculo e criado no banco; o e-mail depende da chave |
| Papeis `owner`/`admin`/`editor`/`viewer` | Pronto | capacidades verificadas no backend |
| `platform_admin` separado dos papeis de empresa | Pronto | ser admin de empresa nao da acesso global |
| Isolamento entre empresas | Pronto | `tests/integration/isolation.test.ts` troca IDs e espera 404 |
| Acesso de suporte explicito, temporario e auditado | Pronto | `support_access_grants`, somente leitura |
| Autenticacao em dois fatores | Nao implementado | — |
| Login com Google ("Continuar com Google") | Pronto, depende de credencial | OAuth 2.0 com PKCE, `state` amarrado ao navegador e `id_token` validado no servidor (RS256, emissor, audiencia, expiracao, nonce). Usuario novo cria so a conta e cadastra a empresa pelo fluxo normal; **e-mail ja cadastrado nunca e vinculado so por ser igual** -- vincular exige a senha. Ver [google-oauth.md](google-oauth.md) |
| Entrar so com o e-mail (codigo, sem senha) | Pronto, depende de credencial | `POST /api/auth/code/start`: resposta **identica** exista ou nao a conta (e-mail sem conta gera codigo que nunca abre sessao e nao recebe mensagem), cotas por IP e por e-mail aplicadas antes da busca, reenvio que nao escreve para terceiros. Nao cria conta. Ver [login-por-codigo.md](login-por-codigo.md) |
| Verificacao por e-mail em duas etapas (senha ou Google, depois codigo) | Pronto, depende de credencial | todo login termina com codigo de 6 digitos enviado ao e-mail: 10 min, uso unico, 5 tentativas, hash com segredo, 60 s entre reenvios; o codigo so e aceito de quem venceu a 1a etapa. Nao ha entrada so por codigo. **Precisa de `RESEND_API_KEY` com dominio verificado; em producao use `LOGIN_CODE_REQUIRED=true`.** A chave foi validada contra a Resend (aceita); **nenhum dominio esta cadastrado na conta do provedor**, e sem dominio verificado o envio e recusado para qualquer destinatario que nao o dono da conta. Ver [login-por-codigo.md](login-por-codigo.md) |

## Página inicial

| Item | Status | Observacao |
| --- | --- | --- |
| Landing em dez secoes, responsiva | Pronto | ver [landing.md](landing.md); capturas reais da interface com dados de demonstracao |
| Planos e precos vindos do banco | Pronto | `GET /api/public/plans`; sem valor de semente quando a consulta falha |
| FAQ que cita plano | Pronto | respostas derivadas dos planos; sem os dados, ficam gerais |
| SEO (titulo, descricao, Open Graph, robots) | Pronto | `og:image`, canonico e sitemap so com `SITE_URL` (ou o dominio de producao da Vercel) |
| Termos de uso e politica de privacidade | **Pendente** | paginas existem e dizem "documento ainda nao publicado"; o texto juridico precisa vir da CODECA IA |

## Painel do cliente

| Item | Status | Observacao |
| --- | --- | --- |
| Visao geral com indicadores | Pronto | contagens vindas do banco; os cartoes seguem os modulos do site |
| Menu que se adapta aos modulos do site | Pronto | dois filtros: papel de quem entrou e modulos do projeto |
| Institucional e contato (documento unico) | Pronto | formulario montado a partir dos campos que a API declara |
| Banners | Pronto | ordem, periodo de exibicao e ativo/inativo |
| Imoveis (CRUD, filtros, paginacao, galeria) | Pronto | status de publicacao separado do status comercial |
| Obras e projetos (CRUD, etapas, atualizacoes com fotos) | Pronto | percentual aparece somente quando informado |
| Servicos | Pronto | ordenacao e publicacao por item |
| Produtos | Pronto | preco, unidade, codigo interno, categoria, capa e galeria; esgotado sem despublicar |
| Categorias de produto | Pronto | planas; remover nao apaga produto, so o deixa sem agrupamento |
| Galerias | Pronto | conjuntos de imagens; a primeira da ordem e a capa |
| Depoimentos | Pronto | modulo proprio; publicar exige a autorizacao do autor, conferida tambem na leitura publica |
| Equipe do site | Pronto | modulo proprio, separado de "Usuarios e permissoes", que e quem acessa o painel |
| Perguntas frequentes | Pronto | modulo proprio, com agrupamento livre |
| Biblioteca de imagens | Pronto, depende de credencial | sem `BLOB_READ_WRITE_TOKEN` o envio e recusado com aviso |
| Interessados (filtros, status, observacoes internas) | Pronto | — |
| Exportacao de interessados em CSV | Pronto | recurso de plano (`lead_export`) |
| Dominio proprio | Pronto, nos dois modos | **Gerenciado** (plano com hospedagem + projeto configurado): anexado ao projeto Vercel **do site**, estado vindo da Vercel. **Registro** (qualquer outro caso): so guarda o endereco, sem DNS nem verificacao. Ver [dominios.md](dominios.md) |
| Projeto de hospedagem por site | Pronto | aba Identidade do site, no painel mestre; so num plano com hospedagem, um projeto por site (indice unico), ausente nao desvincula |
| Campo travado pela CODECA IA aparece como leitura | Pronto | com explicacao de por que esta travado |
| Campos personalizados do projeto no formulario | Pronto | definidos pela CODECA IA por site e modulo; entram na mesma lista dos campos tipados |
| Modulos criados so para um projeto | Pronto | tela de lista ou de documento montada a partir dos campos definidos, em `/painel/p/<chave>` |
| Equipe e usuarios | Pronto | convite, troca de papel, remocao, hierarquia respeitada |
| Plano e assinatura (uso vs. limites) | Pronto | — |
| Configuracoes da empresa | Pronto | dados, contato, WhatsApp, redes sociais |
| Somente leitura na suspensao | Pronto | aviso no topo de toda tela, dizendo que nada foi apagado |
| Painel indisponivel no plano sem `cms_panel` | Pronto | aviso de upgrade, nunca de inadimplencia; cobranca e cadastro seguem acessiveis |
| Navegacao sem piscadas | Pronto | menu e cabecalho nao desmontam; cache de consultas em memoria (mostra o guardado e confere por tras); revisitar uma tela nao mostra esqueleto nem faz requisicao. Ver [navegacao-fluida.md](navegacao-fluida.md) |
| Sessao expirada no meio do uso | Pronto | limpa o cache, avisa e leva ao login; depois de entrar a pessoa volta para a tela em que estava |
| Erro de uma tela nao derruba o painel | Pronto | barreira por rota dentro da moldura; o menu continua e trocar de tela limpa o erro |
| Responsivo (celular e tablet) | Pronto | sem rolagem lateral em nenhuma tela a 375px e 768px; tabelas viram cartoes no celular |

## Conteudo e publicacao

| Item | Status | Observacao |
| --- | --- | --- |
| Modulos por site, habilitados individualmente | Pronto | o painel do cliente desenha so o que o projeto tem |
| Politica de campo por site | Pronto | apenas as excecoes sao gravadas; conferida tambem na escrita |
| Documentos de instancia unica (institucional, contato) | Pronto | nascem preenchidos com o que a empresa informou no cadastro |
| Colecoes (imoveis, obras, servicos, banners) | Pronto | tabelas proprias, com filtro, ordenacao e indices |
| Rascunho e publicado por registro | Pronto | `publication_status`; a API publica entrega so o publicado |
| Aviso de publicacao ao site do cliente | Pronto | webhook `content.published` assinado, com fila persistida e retentativa |
| Biblioteca de midia no Vercel Blob | Pronto | prefixo por empresa, tipo e tamanho validados no servidor |
| Historico de alteracoes de conteudo | Pronto | 12 entidades versionadas, 20 versoes por registro, quem/quando/o que mudou/de onde veio; restauracao confirmada e desfazivel. Ver [historico-de-conteudo.md](historico-de-conteudo.md) |
| Historico na sincronizacao e na importacao | **Pendente** | `lib/sync/applier.ts` e `lib/import/apply.ts`; declarados em `PENDENTES` no teste de cobertura. A sincronizacao ja sabe desfazer o que aplicou por `revert_value` |

## API publica e SDK

| Item | Status | Observacao |
| --- | --- | --- |
| `/api/v1` versionada | Pronto | contrato fechado desde o primeiro dia |
| Chave publicavel e chave secreta por site | Pronto | guardadas em hash; a secreta aparece uma unica vez |
| Escopo por chave, verificado a cada requisicao | Pronto | nunca o `siteId` enviado pelo cliente sozinho |
| Origens autorizadas por site | Pronto | sem sufixo: `termina com` autorizaria dominio de terceiro |
| Limite de requisicoes por chave | Pronto | — |
| Dados de interessados fora da chave publicavel | Pronto | nome, telefone e e-mail ficam atras do painel autenticado |
| `@codeca/sdk` com tipos e verificacao de webhook | Pronto | Web Crypto, para rodar tambem na borda |
| Pacote do SDK pronto para publicar | Pronto | metadado, changelog, regra de compatibilidade escrita, conferencia de publicacao e workflow por tag |
| Publicacao do SDK efetivada | **Depende de voce** | exige `NPM_TOKEN` no repositorio e a decisao entre npm publico e registro privado; `pnpm sdk:pack` simula |
| Documentacao OpenAPI | Pronto | `GET /api/v1/openapi.json`, gerado dos schemas Zod; cobertura comparada com a tabela de rotas do servidor |
| `customFields` nas respostas de conteudo | Pronto | objeto vazio quando o site nao tem campo definido; `Record<string, unknown>` no SDK, porque o conjunto e dado |
| Modulos do projeto em `/api/v1/custom/<chave>` | Pronto | namespace proprio, para uma chave futura do catalogo nunca mudar o significado de um endereco que ja existe; `codeca.custom(chave)` no SDK |

**Decisao tomada -- dominios.** A especificacao comercial responde sozinha:
dominio incluido nos tres planos, hospedagem so no Empresas. Entao a plataforma
nao pode assumir que hospeda. O projeto Vercel passou a ser **do site** (coluna
`sites.hosting_project_id`), e so e usado quando o plano inclui hospedagem **e**
o projeto esta configurado; fora disso a plataforma apenas registra o dominio.
O motivo e o erro que isto corrige -- o provedor anexava o dominio do cliente ao
projeto **da propria plataforma**, que serve o painel -- estao em
[dominios.md](dominios.md).

**Nota de historico:** este arquivo descrevia, ate a etapa A, um renderizador
publico com SSR, paginas por blocos, historico de versoes e `sitemap.xml`. Esse
caminho foi removido na etapa 0 -- o site de cada cliente e um projeto Vercel
da CODECA IA, e a plataforma entrega conteudo por API. As duas secoes acima
substituem as que descreviam o modelo antigo.

## Painel mestre da plataforma

| Item | Status | Observacao |
| --- | --- | --- |
| Visao geral (empresas por estado, usuarios, dominios, armazenamento, interessados em 30 dias, empresas por plano) | Pronto | todos os numeros vem de consultas ao banco |
| Erros operacionais | Pronto, parcial | erros de dominio aparecem na tela de dominios (`lastError`); nao ha uma tela unica agregando falhas de integracao |
| Lista e cadastro de empresas | Pronto | — |
| Ativar, suspender e cancelar empresa | Pronto | reflete no site publico na hora |
| Planos: criar, editar limites e recursos | Pronto | limites verificados no backend |
| Segmentos: criar, editar, desativar e remover | Pronto | qualquer ramo, sem migracao; codigo e texto desde a etapa 7 |
| Segmento padrao de empresas novas | Pronto | exatamente um, garantido por indice unico parcial; o padrao e o neutro `institucional`, que nao liga modulo de ramo nenhum |
| Catalogo inicial de segmentos | Pronto | nove ramos, de restaurante a construtora; a migracao 0015 leva os novos para instalacoes que ja existiam |
| Aplicar o segmento a um site existente | Pronto | ato separado e auditado; habilita o que falta e nao desliga nada |
| Editar um segmento nao reconfigura sites | Pronto | coberto por teste; a auditoria grava `appliedToExistingSites: false` |
| Limites de armazenamento por plano | Pronto | conferidos antes de cada upload |
| Dominios de todas as empresas | Pronto | estado, ultima verificacao, ultimo erro |
| Uso por empresa | Pronto | usuarios, imoveis, obras, dominios, armazenamento |
| Log de auditoria | Pronto | filtros por empresa, acao e periodo; chave emitida, rotacionada e revogada sao acoes distintas |
| Permissao global separada | Pronto | concedida explicitamente, registrada em auditoria |
| Acesso de suporte a dados de empresa | Pronto | exige concessao com motivo e validade, somente leitura |
| Campos personalizados por site e modulo | Pronto | aba "Campos do projeto"; remover a definicao nao apaga valor, e a auditoria grava `valuesDeleted: false` |
| Modulos proprios do projeto | Pronto | aba "Modulos do projeto"; chave e tipo nao mudam depois de criados, e apagar e recusado enquanto houver registro do cliente |

## Planos, cobranca e assinaturas (ValidaPay)

| Item | Status | Observacao |
| --- | --- | --- |
| Planos no banco, com limites e recursos | Pronto | Avaliacao (R$ 0), Essencial (R$ 15,90), Profissional (R$ 59,90), Empresas (R$ 119,90) |
| Verificacao de limites no backend | Pronto | usuarios, **conteudos cadastrados (limite geral, igual para qualquer segmento)**, dominios, armazenamento. Ver [limites-de-conteudo.md](limites-de-conteudo.md) |
| Recursos por plano | Pronto | painel de conteudo, dominio proprio, exportacao de interessados, hospedagem incluida |
| Plano sem painel de conteudo (Essencial) | Pronto | bloqueio proprio, com mensagem de upgrade -- nunca de inadimplencia |
| Hospedagem incluida | Aplicada ao dominio | habilita o gerenciamento do dominio na Vercel para sites com projeto configurado; **a plataforma nao faz o deploy do site** -- isso continua sendo da CODECA IA |
| Periodicidade e formas de pagamento por plano | Pronto | editaveis no painel mestre (`plans.billing`) |
| Sincronizacao do plano como produto + preco recorrente | Pronto, depende de credencial | `POST /v1/products`; plano gratuito nao e sincronizavel (a API exige valor > 0) |
| Contratacao por sessao de checkout hospedada | Pronto, depende de credencial | `POST /v1/checkout-sessions`; o cartao e tokenizado na pagina da ValidaPay |
| Preco sempre do banco | Pronto | a entrada aceita apenas plano e forma de pagamento |
| Idempotencia da contratacao | Pronto | requisicao repetida reaproveita a sessao em aberto (30 min) |
| Cartao de credito com renovacao automatica | Pronto, depende de credencial | regua de retentativas do provedor |
| Pix Automatico | Pronto, depende de credencial **e de conta PJ** | exige conta ValidaPay com CNPJ e minimo de R$ 4,99 por cobranca |
| Pix comum e boleto por ciclo | Pronto, depende de credencial | **pagamento manual**, sem debito automatico; a interface informa isso |
| Webhook com verificacao HMAC | Pronto, depende de credencial | `t=<ms>,v1=<hmac>` sobre `<t>.<corpo bruto>`, com janela de tolerancia |
| Processamento idempotente dos eventos | Pronto | id do evento unico, id da cobranca unico, estados monotonicos |
| Eventos fora de ordem | Pronto | um evento anterior nao desfaz um estado mais novo |
| Registro durável antes de responder 2xx | Pronto | falha no processamento deixa o evento para retomada |
| Historico de cobrancas no painel da empresa | Pronto | valor, situacao, forma, datas, motivo da falha |
| Consulta individual de cobranca | Pronto, depende de credencial | `GET /v1/charges/{id}/status`, sempre no escopo da empresa |
| Troca de plano com simulacao de pro-rata | Pronto, depende de credencial | `POST /prorata` simula; `PUT /items/{itemId}` aplica |
| Cancelamento (agendado ou imediato) | Pronto, depende de credencial | quem decide o efeito e a ValidaPay, conforme o periodo pago |
| Desfazer cancelamento agendado | Pronto, depende de credencial | — |
| Estorno, contestacao e chargeback | Pronto | estorno total suspende o site para revisao; parcial fica registrado |
| Controle de publicacao por estado da assinatura | Pronto | funcao pura usada pelo webhook, pelo job e pelo painel |
| Periodo de tolerancia configuravel | Pronto | padrao 5 dias, ajustavel por empresa no painel mestre |
| Reconciliacao periodica | Pronto, depende de segredo | Vercel Cron diario (limite do plano Hobby; Pro aceita de 2 em 2 horas). O webhook e o caminho principal e a sincronizacao sob demanda cobre o resto |
| Painel mestre de cobranca | Pronto | assinaturas, cobrancas, eventos com falha, reprocessar, reconciliar, suspender |
| Auditoria das decisoes de cobranca | Pronto | `billing_audit_logs` com estado anterior, novo, origem e autor |
| Emissao de nota fiscal pela ValidaPay | Nao implementado | a API oferece (`emitirNf`, `nfConfigId`); exige configuracao fiscal da conta |
| Cupons e descontos | Nao implementado | a API oferece (`POST /subscriptions/{id}/coupons`) |
| Itens adicionais (add-ons) na assinatura | Nao implementado | a API oferece (`POST /subscriptions/{id}/items`); os eventos ja sao tratados |
| Troca da forma de pagamento de uma assinatura em vigor | Pronto, parcial | so para Pix e boleto (`POST /billing/payment-method`). **Para cartao e Pix Automatico nao**: cartao exigiria coletar o cartao no painel (hoje so passa pela pagina da ValidaPay) e o Pix Automatico depende de autorizacao no banco. Ver `docs/validapay.md` 12 |
| Troca do dia de vencimento | Pronto | `POST /billing/due-day`, dias 1 a 28, com simulacao antes de confirmar e diferenca de dias (pro-rata) opcional na proxima cobranca. Ver `docs/validapay.md` 12 |
| Split de pagamento e subcontas | Nao implementado | fora do escopo desta plataforma |

## Integracoes externas: o que configurar

| Integracao | Variaveis | Sem configurar |
| --- | --- | --- |
| Neon PostgreSQL | `DATABASE_URL` | a aplicacao nao sobe (obrigatoria) |
| Segredo de sessao | `AUTH_SECRET` | a aplicacao nao sobe (obrigatoria) |
| Host do painel | `APP_URL`, `PLATFORM_HOSTS` + reescrita no `vercel.json` | o painel responde 404 ou e tratado como site de cliente |
| Vercel Blob | `BLOB_READ_WRITE_TOKEN` | biblioteca de imagens recusa envios com aviso |
| Dominios na Vercel | `VERCEL_API_TOKEN`, `VERCEL_TEAM_ID` (o projeto e de cada site, no painel mestre) | dominios **gerenciados** ficam em "Aguardando DNS" e nunca viram ativos; os registrados nao dependem disto |
| Alvos de DNS | `DOMAIN_A_RECORD_IP`, `DOMAIN_CNAME_TARGET` | instrucoes mostram os valores padrao da Vercel, que podem estar desatualizados |
| E-mail transacional | `RESEND_API_KEY`, `MAIL_FROM` | a confirmacao do cadastro e os convites vao para o log do servidor; **recuperacao de senha, reenvio da confirmacao e entrada por codigo recusam com `501`** em vez de fingir que enviaram. Confira com `pnpm run validate:email` ou pelo cartao "Envio de e-mail" no painel mestre |
| Pagamentos ValidaPay | `VALIDAPAY_CLIENT_ID`, `VALIDAPAY_CLIENT_SECRET`, `VALIDAPAY_BASE_URL` | a contratacao de planos e recusada com mensagem explicita |
| Webhooks de pagamento | `VALIDAPAY_WEBHOOK_SECRET` | os eventos sao **recusados** (401) e a ativacao dependeria so da reconciliacao. Valide a credencial e dispare uma entrega assinada com `pnpm run validate:validapay` |
| Reconciliacao automatica | `BILLING_RECONCILIATION_SECRET` (+ `CRON_SECRET` na Vercel) | o job responde 501 e nada roda periodicamente |

`GET /api/health` responde com `features.blobStorage`, `features.vercelDomains`,
`features.transactionalEmail`, `features.billing`, `features.billingWebhooks` e
`features.billingReconciliation`, o que permite conferir o que esta ativo em um
deploy sem abrir o painel.

## Acentos nos textos do painel

Todo texto que a pessoa le no painel e na API (rotulos, avisos, mensagens de erro,
dicas de formulario) passa a sair com acentuacao correta em portugues.

- **Acentuado:** `apps/web`, `packages/ui`, `packages/shared` (rotulos de planos,
  recursos, modulos, campos, validadores, constantes) e as mensagens de
  `apps/api`.
- **Propositalmente sem acento:** identificadores de codigo, chaves de modulo,
  valores de enumeracao gravados no banco (`disponivel`, `concluida`,
  `em_construcao`...), caminhos e rotas (`/painel/servicos`), o texto de
  `ProbeResult` em `/api/health` (`nao testada`, que e contrato), comentarios e
  documentacao.
- **Dados ja gravados:** a migracao `0019_acentos_nos_textos_de_fabrica.sql`
  acentua o nome do plano Avaliacao e os nomes/descricoes dos segmentos de
  fabrica, **somente onde o texto ainda e o de fabrica**; o que o painel mestre
  editou nao e tocado. Segura de reaplicar.
- **Dados de demonstracao e linha de comando:** o seed
  (`packages/database/src/seed.ts`) e as mensagens de `db:deploy`/diagnostico
  tambem saem acentuados. So vale para demonstracoes **novas**: uma demo ja
  criada no banco mantem o texto antigo (o seed nunca sobrescreve). Valores de
  enumeracao do seed (`lancamento`, `instalacoes`, `construcao`...) seguem sem
  acento, porque sao gravados no banco.
- **Guarda:** `tests/unit/acentos.test.ts` falha se um plano, segmento ou modulo
  de fabrica voltar a trazer palavra comum sem acento.

## Testes

826 testes no Vitest, em 51 arquivos; os de integracao rodam contra Postgres real em processo
(PGlite) com as mesmas migracoes enviadas ao Neon. Nenhuma cobranca real
acontece nos testes: a ValidaPay e substituida por um provedor em memoria que
reproduz o fluxo documentado (incluindo o fato de a assinatura nascer apenas do
pagamento).

| Area exigida | Onde |
| --- | --- |
| Cadastro e autenticacao | `integration/auth.test.ts` |
| Vitrine publica de planos (so ativos e publicos, nada interno, reflete o painel mestre) | `integration/public-plans.test.ts` |
| Limite geral de conteudos: cada plano, cada modulo, o que conta, empresa acima do limite, painel mestre | `integration/content-limits.test.ts` |
| Migracao 0018 (limite geral, ajustes por empresa, descricoes, aditiva) | `integration/migrations.test.ts` |
| Texto dos beneficios dos planos (a partir dos dados) | `unit/plan-benefits.test.ts` |
| Texto da landing a partir dos planos (beneficios, preco, FAQ) | `unit/landing-plans.test.ts` |
| Historico de conteudo: editar/ver/voltar, exclusao, retencao de 20, isolamento entre empresas, documentos por `upsert` | `integration/historico-de-conteudo.test.ts`, `integration/custom-modules.test.ts` |
| Nenhuma escrita de conteudo sem registrar versao (varredura de `routes/`, `lib/sync/`, `lib/import/`) | `unit/cobertura-do-historico.test.ts` |
| Tela do historico: teto visivel, confirmacao antes de voltar, campo que nao voltou, quem so le | `apps/web/src/components/HistoricoDoConteudo.test.tsx` |
| Cache de consultas (frescor, deduplicacao, cancelamento, invalidacao, erro, logout) | `unit/query-cache.test.ts` |
| Ligacao rede-cache (escrita envelhece o cache, 401 encerra a sessao) | `unit/api-client-cache.test.ts` |
| Permissoes por papel | `integration/rbac.test.ts` |
| Isolamento entre empresas (trocando IDs e parametros) | `integration/isolation.test.ts` |
| CRUD de imoveis e de obras | `integration/content.test.ts` |
| Upload de imagens e limites de armazenamento | `integration/media-domains.test.ts` |
| Salvamento de rascunho, publicacao e restauracao | `integration/content.test.ts` |
| Resolucao de dominio | `integration/media-domains.test.ts` |
| Formularios publicos (interessados pela API publica) | `integration/public-content.test.ts` |
| Limites de plano | `integration/media-domains.test.ts`, `integration/content.test.ts` |
| Acesso ao painel mestre | `integration/rbac.test.ts` |
| Conteudo entregue ao site, com escopo por chave | `integration/public-content.test.ts`, `unit/sdk-contract.test.ts` |
| Fluxo completo, da criacao da empresa ate o site publicado | `integration/flow.test.ts` |
| Criar assinatura mensal, plano inativo, preco manipulado, erro da API, duplicidade | `integration/billing-subscriptions.test.ts` |
| Webhook: assinatura invalida, timestamp, reentrega, fora de ordem, falha no banco, reprocesso | `integration/billing-webhooks.test.ts` |
| Cobrancas: pendente, confirmada, falha, expiracao, cancelamento, estorno | `integration/billing-webhooks.test.ts`, `integration/billing-reconcile.test.ts` |
| Isolamento da cobranca entre empresas e acesso ao painel mestre | `integration/billing-isolation.test.ts` |
| Publicacao: pendente, paga, tolerancia, suspensa, reativada, conteudo preservado | `integration/billing-isolation.test.ts` |
| Divergencia recuperada por reconciliacao | `integration/billing-reconcile.test.ts` |
| Valores, estados, decisao de publicacao e HMAC do webhook | `unit/billing.test.ts` |
| Campos personalizados por site | `integration/custom-fields.test.ts` |
| Modulos criados por projeto, da definicao a entrega | `integration/custom-modules.test.ts` |

Limites conhecidos da suite, para nao haver ilusao de cobertura:

- **O painel nao tem teste de navegador.** A suite cobre a API e os contratos
  de resposta; a renderizacao do painel (`apps/web`) e verificada por
  `typecheck` e build, nao por teste visual nem de regressao de imagem. Os
  contratos entre API e painel vivem em `@codeca/shared` justamente porque
  esse furo existe: um campo que a API deixa de enviar quebra o `typecheck` do
  painel em vez de quebrar a tela do cliente.
- **Blob, API de dominios da Vercel, Resend e ValidaPay** sao substituidos por
  duplos nos testes; o caminho real depende de credencial. Para a ValidaPay, os
  corpos enviados foram validados contra o schema oficial de cada rota, e o
  checklist de sandbox em [validapay.md](validapay.md) cobre o que so da para
  verificar com credenciais de verdade.
- **Pix Automatico** nao pode ser exercitado nem em sandbox sem uma conta PJ
  habilitada; o caminho de recusa (`PJ_ONLY`, valor minimo) tem teste, a
  autorizacao bancaria em si nao.
- **Acessibilidade** segue as praticas (HTML semantico, foco visivel, rotulos,
  contraste, navegacao por teclado), mas nao ha auditoria automatizada (axe,
  Lighthouse CI) na suite.

## Operacao

| Item | Status | Observacao |
| --- | --- | --- |
| Rate limiting persistido | Pronto | funciona em ambiente serverless; a API publica usa contador em memoria por chave (sem ida ao banco) |
| Desempenho e escala | Pronto, medido | 14 -> 5 consultas por requisicao; uma instancia cumpre p95 < 500 ms ate 200 usuarios simultaneos (local, nao Neon). Capacidade acima disso **nao provada**; ver [performance.md](performance.md) |
| Caches de autenticacao e da API publica | Pronto | em memoria por instancia, invalidados na escrita; `AUTH_CACHE_TTL_SECONDS`, `PUBLIC_CACHE_TTL_SECONDS` |
| Protecao contra sobrecarga | Pronto, desligada por padrao | `MAX_CONCURRENT_REQUESTS`; 503 + `Retry-After`; so ligar com valor medido |
| Banco fora do ar | Pronto | 503 + `Retry-After` (nao 500); repeticao so do que nao chegou ao banco; disjuntor no Resend |
| Metricas e logs estruturados | Pronto | `GET /api/metrics` (com `METRICS_SECRET`); logs JSON `slow_query`, `slow_request`, `request_error`, `db_unavailable` |
| Estatisticas do site (Google Analytics 4) | Pronto, nao exercitado com o Google real | cada cliente conecta a propria propriedade GA4; fluxo OAuth independente do login, token cifrado (AES-256-GCM), isolamento por empresa/site. Depende de `INTEGRATIONS_ENCRYPTION_KEY` e de ativar as APIs no Google Cloud; `analytics.readonly` e escopo sensivel. Ver [google-analytics.md](google-analytics.md) |
| Termos de uso e politica de privacidade | Rascunho publicado, **pede revisao juridica** | textos baseados no que o codigo faz; aceite gravado (data e versao). Canal de privacidade: `codecabuild@gmail.com`. Ver [legal.md](legal.md) |
| Politica de cookies do painel | Rascunho publicado em `/cookies`, **pede revisao juridica** | cinco cookies, todos necessarios, nenhum banner -- a lista e amarrada por teste as chamadas de `setCookie` da API, entao nao envelhece em silencio. Ver [cookies-e-consentimento.md](cookies-e-consentimento.md) |
| Consentimento de cookies nos sites dos clientes | Pronto, nao exercitado em site publicado | banner, bloqueio real de script e registro anonimo, no `@codeca/sdk`; configuracao por site no painel mestre (controlador, politicas, ferramentas). Provado em Chromium real com pagina local (`scripts/consentimento`), **nao** ainda em um site publicado |
| Politica de cookies gerada por site | Nao implementado | o cliente informa a URL da politica dele; os dados para gerar a pagina (ferramentas declaradas) ja ficam guardados |
| Limpeza de registros vencidos | Pronto | sessoes, contadores, codigos e tokens, no job diario |
| Upload direto ao Blob (sem passar pela funcao) | Nao implementado | a imagem e reduzida/convertida para WebP no navegador; limite de 4 MB por arquivo |
| Bloqueio otimista de edicao | Nao implementado | dois usuarios no mesmo registro: o ultimo a salvar vence |
| Auditoria das acoes sensiveis | Pronto | sem dados pessoais nos metadados |
| Erros padronizados | Pronto | `integration_not_configured` quando falta configuracao externa |
| Backup / restauracao | Pronto como procedimento | historico do Neon + `pg_dump`; ver [neon.md](neon.md) |
| Reverificacao periodica de dominios | Pronto | dentro do job diario (`/api/billing/reconcile`), so dominios gerenciados; falha da Vercel nao rebaixa dominio. O botao manual continua. Ver `docs/dominios.md` 6.1 |
| Reconciliacao periodica de cobranca | Pronto, depende de segredo | Vercel Cron; relatorio com divergencias e falhas |
| Alerta ativo de evento com falha | Pronto, parcial | aparece no painel mestre e no log; nao ha envio de e-mail ou push |
| Versionamento dos arquivos no Blob | Nao implementado | arquivo removido precisa ser reenviado |
| Painel de metricas de visitas do site | Nao implementado | nao ha coleta de analytics; use uma ferramenta externa |
