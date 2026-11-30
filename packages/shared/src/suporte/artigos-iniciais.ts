import type { KbCategoria } from './base.js';

/**
 * A primeira leva de artigos da base de conhecimento.
 *
 * Foram DERIVADOS da documentacao do projeto (`docs/`), e nao convertidos
 * dela. A diferenca importa: a documentacao interna explica por que o
 * Nominatim ficou atras de uma interface e qual migracao mexeu no limite de
 * conteudos -- nada disso responde "como mudo meu horario". O que vale para o
 * cliente e o COMPORTAMENTO, e foi so ele que atravessou.
 *
 * Tres regras seguidas na escrita:
 *
 * 1. **Nenhum preco, nenhum numero de plano.** Os limites sao editaveis no
 *    painel mestre (`plans.limits`), entao um numero escrito aqui envelhece
 *    sem avisar -- e o assistente o repetiria com confianca. Os artigos dizem
 *    ONDE a pessoa ve o numero dela.
 * 2. **Nada de caminho de arquivo, nome de tabela ou decisao de arquitetura.**
 * 3. **Onde o comportamento depende de condicao, a condicao aparece.** O caso
 *    do dominio e o exemplo: so quem tem hospedagem incluida recebe instrucao
 *    de DNS, e um artigo que omitisse isso estaria errado para a maioria.
 *
 * Todos entram como RASCUNHO. Quem publica e uma pessoa.
 */

export interface ArtigoInicial {
  slug: string;
  titulo: string;
  categoria: KbCategoria;
  /** O arquivo de onde o comportamento foi conferido. Entra em `origem`. */
  origem: string;
  conteudo: string;
}

export const ARTIGOS_INICIAIS: readonly ArtigoInicial[] = [
  {
    slug: 'primeiros-passos-no-painel',
    titulo: 'Primeiros passos: o que fazer depois de criar a conta',
    categoria: 'primeiros-passos',
    origem: 'docs/guia-de-primeiro-acesso.md',
    conteudo: `A tela de Visão geral mostra uma lista de primeiros passos. Ela não é decorativa: cada item é conferido nos dados reais do seu site, então um passo só fica marcado quando ele foi de fato cumprido.

## Os cinco passos

1. **Conte quem é a sua empresa.** Em Institucional, escreva a apresentação e a descrição. É o texto que abre o seu site.
2. **Diga como falar com você.** Em Contato, informe telefone, e-mail ou WhatsApp. Sem isso, quem visita não consegue pedir um orçamento.
3. **Escolha a imagem de abertura.** O destaque que aparece no topo da página inicial.
4. **Cadastre o que a sua empresa oferece.** Produtos, serviços, imóveis, projetos — o que fizer sentido para o seu negócio.
5. **Use o seu próprio endereço.** Conecte o domínio da empresa, se o seu plano incluir.

## Por que um passo não fica marcado

O passo só conta quando há conteúdo escrito por você. Um campo preenchido automaticamente no cadastro — o nome da empresa, por exemplo — não marca o passo: senão a lista abriria com um item pronto que você não fez.

## Se faltar um passo na sua lista

Quem não tem acesso a domínios não vê o passo de domínio, e o total se ajusta. Você nunca vai ficar preso em "4 de 5" por causa de uma tela que não pode abrir.

## Refazer o tour

No menu da sua conta, em "Refazer tour", o passo a passo de boas-vindas volta do começo.`,
  },
  {
    slug: 'atualizar-conteudo-do-site',
    titulo: 'Como atualizar os textos e as informações do site',
    categoria: 'conteudo',
    origem: 'painel: /painel/institucional e /painel/contato',
    conteudo: `O conteúdo do site fica no menu Site, dividido em páginas e cadastros.

## Institucional

Em **Site → Institucional** ficam a apresentação da empresa, a história, a missão, a visão, os valores, o logotipo e a imagem de destaque. É o texto que descreve quem você é.

## Contato

Em **Site → Contato** ficam e-mail, telefone, WhatsApp, endereço, horário de atendimento, área de atuação e redes sociais.

## Como salvar

Preencha os campos e clique em **Salvar**, no topo ou no rodapé da tela. O botão fica desativado enquanto houver campo com erro — o aviso aparece embaixo do campo, em vermelho.

A tela mostra quando foi a última alteração. Se nunca ninguém editou por ali, ela diz "Ainda não alterado por aqui".

## O que acontece depois de salvar

O site passa a exibir a versão nova. Não há etapa separada de publicação para essas duas páginas.

## Campos com cadeado

Alguns campos aparecem com um cadeado e a observação de que são mantidos pela CODECA IA. Eles ficam visíveis para consulta, mas não podem ser alterados por você. Para mudar um deles, abra um chamado em Suporte.`,
  },
  {
    slug: 'horario-de-atendimento',
    titulo: 'Como definir o horário de atendimento que aparece no site',
    categoria: 'conteudo',
    origem: 'painel: /painel/contato',
    conteudo: `O horário fica em **Site → Contato**, no bloco "Horário de atendimento".

## Como preencher

Cada dia da semana tem uma chave. Ligue os dias em que a empresa abre e, para cada um, escolha a hora de abrir e a de fechar. Os dias desligados aparecem no site como fechados.

## Atalhos

- **Aplicar segunda a sexta** repete o horário do primeiro dia útil nos demais.
- O botão de **intervalo** divide o dia em dois períodos, para quem fecha no almoço. O site mostra os dois.

## Como o site exibe

Abaixo do editor há um bloco "No site aparece assim", com o texto exato que o visitante vai ler. Ele é gerado a partir dos horários que você marcou — não precisa escrever nada à mão.

## Se aparecer "Sem horário informado"

Significa que nenhum dia está ligado. Ligue ao menos um dia, escolha os horários e salve.

## Horário antigo em texto livre

Sites criados antes do editor por dia podem ter o horário gravado como uma frase. Ao abrir a tela, a plataforma tenta interpretá-la e preencher a grade sozinha. O que ela não conseguir interpretar continua aparecendo como aviso, para o texto não se perder — basta preencher a grade e salvar.`,
  },
  {
    slug: 'endereco-e-mapa',
    titulo: 'Como informar o endereço e posicionar o mapa do site',
    categoria: 'conteudo',
    origem: 'docs/geo.md',
    conteudo: `O endereço fica em **Site → Contato**.

## Preenchimento automático pelo CEP

Digite o CEP. Ao completar os oito dígitos, a plataforma busca o endereço e preenche rua, bairro, cidade e estado sozinha. O número e o complemento continuam com você — a consulta de CEP não os conhece.

Se o CEP não for encontrado, a tela avisa e você preenche à mão. Nada trava.

## Usar a localização atual

O botão **Usar minha localização atual** pede a posição ao navegador e preenche o endereço a partir dela. Ele depende de duas coisas: o navegador precisa ter permissão, e o acesso precisa ser por conexão segura. Se qualquer uma faltar, a tela explica o motivo em vez de falhar em silêncio.

## O mapa

Abaixo do endereço há um mapa com um pino. Você pode:

- **arrastar o pino** até o ponto exato da entrada;
- **buscar um endereço** na caixa de busca do mapa;
- **confirmar o local** para gravar a posição.

A posição guardada é o que o site usa para mostrar o mapa e os botões "Como chegar".

## Aparência do mapa no site

No bloco "Mapa no site" você escolhe o estilo, a altura, o formato, a aproximação inicial, o ícone do pino e se o mapa mostra os botões de rota. A pré-visualização muda junto.

## Se o mapa não carregar

O mapa depende de uma conexão com o serviço de mapas. Se ele não aparecer, o endereço continua salvo e o site continua mostrando os botões "Como chegar" — só a imagem do mapa fica de fora.`,
  },
  {
    slug: 'cadastrar-produtos-servicos-e-outros',
    titulo: 'Como cadastrar produtos, serviços e os demais conteúdos',
    categoria: 'modulos',
    origem: 'docs/limites-de-conteudo.md',
    conteudo: `Os cadastros ficam no menu **Conteúdo**. Quais módulos aparecem depende do que foi configurado para o seu site: produtos, serviços, imóveis, obras, galerias, depoimentos, equipe, perguntas frequentes, categorias e os módulos personalizados do seu projeto.

## Criar um registro

Abra o módulo no menu e clique no botão de novo registro. Preencha os campos e salve.

## Rascunho e publicado

Cada registro tem uma situação. Em rascunho, ele existe no painel mas não aparece no site. Publicado, aparece. Mudar a situação não cria nem apaga nada — só decide o que o visitante enxerga.

## Ordem no site

Os módulos têm um campo de ordem. Ele decide a sequência em que os itens aparecem no site.

## Imagens

As imagens vêm da **Biblioteca de imagens**. Envie o arquivo lá uma vez e use-o em quantos registros quiser.

## Campos diferentes do esperado

Cada módulo tem os campos que fazem sentido para ele, e o seu projeto pode ter campos personalizados além dos padrão. Se faltar um campo de que você precisa, abra um chamado: campos personalizados são configurados pela CODECA IA.`,
  },
  {
    slug: 'limites-do-plano',
    titulo: 'Quantos conteúdos, usuários e espaço o meu plano permite',
    categoria: 'plano',
    origem: 'docs/limites-de-conteudo.md',
    conteudo: `## Onde ver os seus números

Abra **Plano e assinatura**. A tela mostra o limite do seu plano e quanto dele já foi usado. A Visão geral também mostra o uso, e as listas avisam quando o uso passa de 80%.

Os números são do seu plano — não tente deduzi-los de outra fonte.

## O limite de conteúdos é um só

Não existe limite separado por tipo. Um único limite conta **todos** os cadastros do site somados: produtos, serviços, imóveis, obras, depoimentos, equipe, perguntas frequentes, categorias, galerias, banners e os registros dos módulos personalizados.

## O que conta e o que não conta

| | Conta no limite? |
|---|---|
| Registro em rascunho | Sim |
| Registro publicado | Sim |
| Registro arquivado | Sim |
| Registro excluído | Não — a vaga volta na hora |
| Módulo desligado no seu site | Não |
| Páginas Institucional e Contato | Não |
| Foto de galeria, etapa de obra, anexo | Não |
| Arquivos da biblioteca | Não — têm o limite de armazenamento |
| Interessados recebidos pelo site | Não |

Rascunho e arquivado contam de propósito: se não contassem, bastaria arquivar tudo para passar do plano.

## Só criar consome vaga

Publicar, arquivar e restaurar não mudam a contagem e nunca são barrados pelo limite.

## Quando o limite acaba

Cadastrar um conteúdo novo passa a ser recusado, com a mensagem dizendo qual limite foi atingido. **O site continua no ar e nada é apagado.** Para voltar a cadastrar, exclua o que não usa mais ou mude de plano.`,
  },
  {
    slug: 'mudar-de-plano',
    titulo: 'Como mudar de plano e o que acontece ao descer para um menor',
    categoria: 'plano',
    origem: 'docs/mudanca-de-plano.md',
    conteudo: `A mudança fica em **Plano e assinatura**.

## Reduzir plano nunca apaga nada

O que já existe continua existindo e continua aparecendo no site. Um limite menor impede **criar mais**, não remove o que está lá.

## O que é conferido antes

A plataforma confere a sua conta **antes** de enviar o pedido para a cobrança. Se algum destes estiver acima do limite do plano de destino, a redução é bloqueada e a tela mostra os números:

- pessoas com acesso;
- conteúdos cadastrados;
- domínios;
- armazenamento.

A diferença é proposital: esses são limites que você consegue ajustar — apagando, removendo ou liberando espaço.

## Recursos: aviso, não bloqueio

Perder um recurso do plano — o painel, o domínio próprio, a exportação — **avisa, mas não impede**. Descer para um plano sem determinado recurso é uma escolha legítima, e travar isso prenderia você no plano mais caro.

## Antes de confirmar

A tela mostra o impacto com os números antes da confirmação. Vale ler: é ali que aparece o que você vai perder e o que precisa ajustar primeiro.`,
  },
  {
    slug: 'dominio-proprio',
    titulo: 'Como usar o domínio da sua empresa no site',
    categoria: 'dominio',
    origem: 'docs/dominios.md',
    conteudo: `A tela fica em **Domínio próprio**. Você precisa já ter um domínio registrado — a plataforma não registra domínios.

## Dois comportamentos diferentes

O que acontece depois de cadastrar o domínio depende de **quem hospeda o seu site**. A própria tela diz em qual dos dois casos você está.

### Se o seu site é hospedado pela plataforma

A plataforma gerencia o domínio. A tela mostra os registros de DNS que você precisa criar no painel de quem registrou o domínio, acompanha a verificação e o certificado de segurança, e tem o botão **Verificar novamente**.

### Se o seu site é hospedado em outro lugar

O domínio fica guardado com a situação **Registrado**, e é só isso. A plataforma não mostra instruções de DNS nem verifica nada — ela não tem como configurar um site que está hospedado fora, e prometer isso seria afirmar o que ela não sabe. Nesse caso, quem aponta o DNS é você, no provedor onde o site está hospedado.

O endereço continua reservado para o seu site e para mais nenhum, e ele conta no limite de domínios do plano.

### O domínio ficou em "Registrado" e o meu plano inclui hospedagem

Então falta a outra metade: além de o plano incluir hospedagem, o seu site precisa estar ligado à hospedagem da plataforma. São duas condições, e a segunda é feita pela CODECA IA. Abra um chamado com o nome do domínio.

## A verificação demora

Mudança de DNS leva tempo para se propagar — pode levar horas. Enquanto isso, a tela mostra o que ainda falta.

## Se o domínio não verifica

Confira se os registros foram salvos exatamente como a tela pediu. Um espaço a mais no valor, ou o registro criado no lugar errado, impede a verificação. Se continuar, abra um chamado com o nome do domínio.`,
  },
  {
    slug: 'usuarios-e-permissoes',
    titulo: 'Como dar acesso ao painel para outras pessoas',
    categoria: 'conta',
    origem: 'packages/shared/src/roles.ts',
    conteudo: `A tela fica em **Usuários e permissões**. Quantas pessoas podem ter acesso depende do seu plano.

## Os quatro papéis

| Papel | O que pode fazer |
|---|---|
| **Visualizador** | Só lê. Vê o conteúdo e o histórico, não altera nada. |
| **Editor** | Edita e publica conteúdo, envia imagens, cuida dos interessados e abre chamados de suporte. |
| **Administrador** | Tudo do editor, mais convidar pessoas, gerenciar domínios e as configurações da empresa. |
| **Proprietário** | Tudo do administrador, mais a assinatura, a exportação dos dados e a exclusão da empresa. |

## Quem pode convidar quem

Ninguém concede um papel acima do seu. Só um proprietário cria outro proprietário.

## Convidar

Informe o e-mail e escolha o papel. A pessoa recebe o convite e define a própria senha ao aceitar.

## Abrir chamado de suporte

Abrir e responder chamado é de editor para cima. Um visualizador **lê** o histórico de atendimento da empresa, mas não abre chamado — se precisar de ajuda, fale com quem o convidou.

## Remover acesso

Remover uma pessoa tira o acesso dela ao painel. O que ela cadastrou continua no site: o conteúdo é da empresa, não de quem o digitou.`,
  },
  {
    slug: 'biblioteca-de-imagens',
    titulo: 'Como enviar e organizar as imagens do site',
    categoria: 'conteudo',
    origem: 'docs/blob.md',
    conteudo: `As imagens ficam em **Mídia → Biblioteca de imagens**.

## Como funciona

Envie o arquivo uma vez e use-o em quantos conteúdos quiser. Os campos de imagem dos módulos escolhem da biblioteca — não se envia arquivo direto no cadastro.

## O limite é de espaço, não de quantidade

As imagens não consomem o limite de conteúdos cadastrados. Elas têm um limite próprio, de **armazenamento**, que você vê em Plano e assinatura.

## Antes de enviar

Imagem de site não precisa ter o tamanho da foto original da câmera. Um arquivo menor ocupa menos espaço e faz o site abrir mais rápido para quem visita.

## Excluir

Ao excluir uma imagem, a plataforma avisa se ela está em uso em algum conteúdo. O espaço volta para o seu limite.`,
  },
  {
    slug: 'estatisticas-do-site',
    titulo: 'Como ver as estatísticas de visitas do seu site',
    categoria: 'integracoes',
    origem: 'docs/google-analytics.md',
    conteudo: `A tela fica em **Estatísticas do site**. Os números vêm de uma conta do **Google Analytics** que você conecta.

## Conectar

Clique em **Conectar Google Analytics** e autorize com a conta Google que já enxerga a propriedade do seu site. Depois escolha, na lista, qual propriedade corresponde a ele.

A lista mostra apenas propriedades que a conta conectada de fato enxerga. Se a sua não aparecer, o acesso dela precisa ser concedido primeiro, dentro do Google.

## É diferente de entrar com o Google

Entrar no painel com a sua conta Google e conectar o Analytics são duas autorizações separadas. Entrar no painel não dá acesso nenhum às suas estatísticas.

## Se aparecer "Reconectar"

Quer dizer que a autorização foi revogada ou expirou no lado do Google. A propriedade escolhida continua guardada: basta reconectar e os números voltam.

## Desconectar

Desconectar revoga a autorização no Google e apaga a ligação. As estatísticas deixam de aparecer no painel; nada é apagado na sua conta do Google.

## Os números demoram a mudar

Os relatórios ficam em cache por alguns minutos. Uma visita que acabou de acontecer pode não aparecer imediatamente.`,
  },
  {
    slug: 'site-nao-atualizou',
    titulo: 'Editei o conteúdo e o site não mudou: o que verificar',
    categoria: 'problemas',
    origem: 'docs/integracao.md, docs/sincronizacao-de-sites.md',
    conteudo: `Siga nesta ordem — a causa mais comum está no começo.

## 1. O conteúdo foi salvo?

Volte à tela e confirme que a alteração está lá. Se o botão **Salvar** estava desativado, havia campo com erro e nada foi gravado: o aviso aparece embaixo do campo.

## 2. O registro está publicado?

Em rascunho, o conteúdo existe no painel e não aparece no site. Confira a situação do registro.

## 3. O seu navegador guardou a página antiga

Recarregue sem cache: **Ctrl+F5** no Windows, **Cmd+Shift+R** no Mac. Ou abra o site numa janela anônima. Essa é a causa de boa parte dos casos.

## 4. O site tem cache próprio

Sites publicados guardam as páginas por alguns minutos para abrir rápido. Espere e recarregue.

## 5. A assinatura está em dia?

Se houver pagamento em atraso, o painel pode ficar somente leitura. Nesse caso aparece um aviso no topo de todas as telas, dizendo o que está acontecendo. Nada foi apagado.

## Se nada disso resolveu

Abra um chamado em **Suporte** dizendo qual conteúdo você editou, em qual tela, a que horas e o que o site mostra. A equipe já recebe junto o seu plano, o uso do site e a tela de onde você chamou — não precisa digitar isso.`,
  },
];
