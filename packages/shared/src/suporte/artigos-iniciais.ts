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

## O texto sobre a empresa

Em **Site → Institucional** ficam a apresentação da empresa, a história, a missão, a visão, os valores, o logotipo e a imagem de destaque. É o texto que descreve quem você é, e é ali que se edita o que o visitante lê sobre a sua empresa.

Não confunda com **Configurações da empresa**, que guarda o cadastro — CNPJ, razão social, ano de fundação. Aquilo é ficha; isto é o texto do site.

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

## Quantos produtos, imóveis ou serviços eu posso cadastrar

Não existe um número por tipo: o limite é **um só, somado**. Se o seu plano permite cem conteúdos, eles podem ser cem produtos, ou cinquenta produtos e cinquenta imóveis — a conta é a mesma.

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

  {
    slug: 'rascunho-publicado-arquivado',
    titulo: 'Rascunho, publicado e arquivado: o que cada situação faz',
    categoria: 'conteudo',
    origem: 'packages/shared/src/constants.ts',
    conteudo: `Todo cadastro do site tem uma situação, e é ela que decide o que o visitante enxerga. Mudar a situação nunca cria nem apaga nada.

## As três situações

| Situação | O visitante vê? | Para que serve |
|---|---|---|
| **Rascunho** | Não | Está sendo escrito. Fica guardado no painel até você decidir |
| **Publicado** | Sim | Está no ar |
| **Arquivado** | Não | Saiu do site, mas você não quis apagar |

## Arquivar não é excluir

O arquivado continua no painel e pode voltar a qualquer momento: é o lugar do imóvel vendido, do serviço que você parou de oferecer, da promoção que acabou. Excluir é definitivo.

## As três ocupam vaga no limite do plano

Rascunho, publicado e arquivado contam igual. Só excluir devolve a vaga. Isso é de propósito: se arquivado não contasse, bastaria arquivar tudo para passar do limite.

## Mudar a situação não é barrado pelo limite

Publicar, arquivar e restaurar funcionam mesmo com o limite cheio. O que fica bloqueado é **criar** conteúdo novo.`,
  },
  {
    slug: 'banners-da-abertura',
    titulo: 'Como trocar os banners que abrem o site',
    categoria: 'conteudo',
    origem: 'packages/shared/src/modules/registry.ts (banners)',
    conteudo: `Os banners ficam em **Conteúdo → Banners**. São os destaques que giram no topo da página inicial.

## O que cada banner tem

- **Título** e **subtítulo**: o texto que aparece sobre a imagem.
- **Imagem**: escolhida da Biblioteca de imagens.
- **Texto do botão** e **link do botão**: opcionais. Preencha os dois ou nenhum — um botão sem link não leva a lugar nenhum.
- **Ordem**: decide a sequência em que os banners giram.
- **Ativo**: desligue para tirar do ar sem apagar.

## Agendar entrada e saída

Há dois campos de data: **Publicar a partir de** e **Despublicar em**. Servem para a promoção que começa na segunda e acaba no domingo — você deixa pronto antes e não precisa lembrar de tirar.

Deixar os dois vazios significa "no ar enquanto estiver ativo".

## A imagem é a parte que mais importa

O banner ocupa a largura inteira da tela. Uma imagem pequena esticada fica borrada. Prefira uma imagem larga, e lembre que no celular ela aparece mais estreita — o que estiver na beirada pode ficar de fora.

## Se o banner não aparece no site

Confira, nesta ordem: ele está **Ativo**? A data de publicação já chegou? A data de despublicação já passou? Tem imagem escolhida?`,
  },
  {
    slug: 'cadastrar-imoveis',
    titulo: 'Como cadastrar um imóvel',
    categoria: 'modulos',
    origem: 'packages/shared/src/modules/registry.ts (imoveis)',
    conteudo: `Os imóveis ficam em **Conteúdo → Imóveis**. O módulo aparece no menu apenas se o seu site tiver carteira de imóveis.

## O que é obrigatório

Título, **tipo** e **finalidade**. Sem os três o imóvel não salva — são eles que fazem o imóvel aparecer na busca certa do site.

## Carteira, apartamento, casa, terreno

É esta a tela da sua **carteira**, seja para venda ou para locação: apartamento, casa, sala comercial, terreno, lote, chácara. O que separa um do outro são os campos **tipo** e **finalidade**, e é por eles que o visitante filtra a busca no site.

## Preço

Preencha **Preço**, ou marque **Preço sob consulta**. Com a marcação ligada, o site mostra "sob consulta" no lugar do valor. Há campos separados para **condomínio** e **IPTU**.

## Características e medidas

Área construída, área do terreno, dormitórios, suítes, banheiros, vagas e andar. O campo **Características** é uma lista de etiquetas — piscina, churrasqueira, aceita pet —, uma por item.

## Imagens

**Capa** é a imagem que aparece na listagem. **Galeria** é o conjunto que o visitante vê ao abrir o imóvel. Todas saem da Biblioteca de imagens.

## Situação comercial

Além da situação de publicação (rascunho, publicado, arquivado), o imóvel tem uma **situação comercial** própria — disponível, reservado, vendido. Use-a para registrar o que aconteceu com o negócio sem tirar o imóvel do site.

## Dois campos com cadeado

**Endereço na URL** e **Moeda** aparecem travados. O primeiro está em links já divulgados e na indexação do Google: mudar quebra os dois. A segunda decide como o site formata todos os preços da carteira. Para alterar qualquer um, abra um chamado.`,
  },
  {
    slug: 'obras-e-projetos',
    titulo: 'Como cadastrar e acompanhar uma obra',
    categoria: 'modulos',
    origem: 'packages/shared/src/modules/registry.ts (obras)',
    conteudo: `As obras ficam em **Conteúdo → Obras e projetos**.

## Obra, empreendimento, reforma

É a mesma tela para todos: o empreendimento que está subindo, a reforma entregue, o projeto em andamento. Quem acompanha o site de uma construtora costuma querer saber **em que pé está** — e é isso que os campos abaixo contam.

## Situação e etapa

A obra tem **situação** (em andamento, concluída) e **etapa** (fundação, estrutura, acabamento). São campos diferentes: a situação diz se ela acabou, a etapa diz onde ela está.

O **percentual concluído** é um número de 0 a 100 que o site pode mostrar como barra de progresso.

## As datas

**Início**, **previsão de entrega** e **conclusão**. A previsão é a que o visitante mais olha — mantê-la atualizada evita ligação perguntando.

## Esconder o endereço da obra no site

Cidade, estado e bairro, mais a chave **Mostrar a localização no site**. Desligada, os campos continuam preenchidos no painel e o site não exibe nada — útil para obra particular cujo endereço você não quer divulgar.

## Imagens

Capa e galeria, as duas da Biblioteca de imagens. A galeria de uma obra costuma contar a história dela: vale manter a ordem cronológica.

## Endereço na URL

Vem travado, porque alterá-lo quebra links já divulgados e a indexação no Google. Para mudar, abra um chamado.`,
  },
  {
    slug: 'cadastrar-servicos',
    titulo: 'Como cadastrar os serviços que a empresa oferece',
    categoria: 'modulos',
    origem: 'packages/shared/src/modules/registry.ts (servicos)',
    conteudo: `Os serviços ficam em **Conteúdo → Serviços**.

## Os campos

- **Título**: obrigatório. É o nome do serviço.
- **Resumo**: a frase curta que aparece na listagem.
- **Descrição**: o texto completo, na página do serviço.
- **Ícone**: escolhido de uma lista. Sites sem imagem por serviço usam o ícone.
- **Imagem**: opcional, da Biblioteca de imagens.
- **Destaques**: lista de etiquetas, uma por item — o que está incluído, por exemplo.
- **Ordem**: a sequência no site.

## Cursos, especialidades, procedimentos: é esta tela

A tela é a mesma; o nome muda conforme o que a sua empresa faz. **Serviços** é onde entram:

- os **cursos** e as turmas, numa escola ou curso livre;
- as **especialidades**, os **procedimentos** e os tratamentos, numa clínica ou consultório;
- os **serviços prestados** e os pacotes, num prestador de serviços;
- o que a empresa **oferece**, em qualquer outro ramo.

Se o seu menu não tem Serviços, o seu site foi montado sem esse módulo — veja o artigo sobre o que cadastrar conforme o ramo.

## Título e descrição para busca

Os campos **Título para busca** e **Descrição para busca** são o que o Google mostra quando alguém encontra a página. Vazios, o site usa o título e o resumo. Preencha quando quiser um texto diferente do que aparece na tela.

## Endereço na URL

Travado, pelo mesmo motivo dos outros módulos: mudar quebra links divulgados e a indexação. Para alterar, abra um chamado.`,
  },
  {
    slug: 'produtos-e-categorias',
    titulo: 'Como cadastrar produtos e organizá-los em categorias',
    categoria: 'modulos',
    origem: 'packages/shared/src/modules/registry.ts (produtos, categorias)',
    conteudo: `Os produtos ficam em **Conteúdo → Produtos**, e as categorias em **Conteúdo → Categorias**. Serve tanto para catálogo quanto para cardápio.

## Crie a categoria antes do produto

O produto escolhe a categoria de uma lista. Se a lista estiver vazia, cadastre primeiro em Categorias. Hoje **só produtos usa categorias** — os outros módulos não têm esse agrupamento.

## Os campos do produto

- **Nome**: obrigatório.
- **Resumo** e **Descrição**.
- **Código interno**: SKU ou referência. Aparece no site só se o seu projeto exibir.
- **Preço**, ou **Preço sob consulta**.
- **Unidade**: un, kg, porção. Aparece ao lado do preço.
- **Disponível**: desmarque para indicar que acabou, **sem tirar o produto do site**. É o jeito de marcar "esgotado hoje" sem perder o cadastro.
- **Imagem principal** e **Mais imagens**, da Biblioteca.

## Cardápio, catálogo ou vitrine: é esta tela

O nome muda conforme o ramo, a tela é a mesma. **Produtos** é onde entram:

- os **pratos**, as bebidas e os **itens do cardápio**, num restaurante ou bar — e **Categorias** são as seções do cardápio: entradas, pratos principais, sobremesas;
- os **itens do catálogo** e a **vitrine**, numa loja ou varejo, com Categorias agrupando por tipo;
- qualquer lista de itens com preço, em outros ramos.

Para marcar que **um prato acabou hoje**, ou que um item está em falta, desmarque **Disponível**: ele continua no site, sinalizado, e você não perde o cadastro.

## Excluir uma categoria

Antes de excluir, confira quais produtos estão nela: eles ficam sem agrupamento no site.

## Campos travados

**Endereço na URL** e **Moeda** vêm com cadeado. O primeiro está em links divulgados e na indexação; a segunda decide como o site formata todos os preços. Para alterar, abra um chamado.`,
  },
  {
    slug: 'galerias-de-imagens',
    titulo: 'Como montar uma galeria de imagens',
    categoria: 'modulos',
    origem: 'packages/shared/src/modules/registry.ts (galerias)',
    conteudo: `As galerias ficam em **Conteúdo → Galerias**. Uma galeria é um conjunto de imagens com nome: a estrutura da obra, o antes e depois, um evento.

## Como montar

Dê um **nome** à galeria, escreva uma **descrição** se quiser, e escolha as **imagens** na Biblioteca de imagens.

## A primeira da ordem é a capa

A imagem que aparece na listagem é a primeira da ordem. Para trocar a capa, mude a ordem — não há campo separado de capa.

## Portfólio, ambiente, estrutura: é esta tela

O nome muda conforme o ramo. **Galerias** é onde entram:

- o **portfólio** e os **trabalhos realizados**, num prestador de serviços;
- o **ambiente** e o salão, num restaurante ou bar;
- a **estrutura**, as salas e os laboratórios, numa escola ou clínica;
- o antes e depois de uma reforma, e qualquer conjunto de fotos com nome.

## Galeria e Biblioteca são coisas diferentes

A **Biblioteca de imagens** guarda todos os arquivos enviados. A **galeria** é uma seleção organizada deles, com nome, que vira uma página no site. A mesma imagem pode estar em várias galerias sem ocupar espaço de novo.

## Quantas imagens

Não há um número fixo. Lembre que uma galeria enorme demora para abrir no celular de quem visita — e que as imagens ocupam o seu limite de armazenamento.`,
  },
  {
    slug: 'depoimentos-de-clientes',
    titulo: 'Como publicar um depoimento de cliente',
    categoria: 'modulos',
    origem: 'packages/shared/src/modules/registry.ts (depoimentos)',
    conteudo: `Os depoimentos ficam em **Conteúdo → Depoimentos**.

## A autorização é condição para aparecer no site

Um depoimento é o nome, a foto e as palavras de **outra pessoa**. Por isso há duas perguntas no cadastro:

- **O autor autorizou a publicação**: uma confirmação que você marca.
- **Como a autorização foi obtida**: por exemplo, "autorizado por WhatsApp em 12/03".

**Sem a confirmação marcada, o depoimento fica guardado e não aparece no site** — mesmo publicado. Não é burocracia da tela: o site não entrega o depoimento sem ela. A segunda pergunta fica só no painel e nunca vai para o site; é o seu registro de que a permissão existiu.

## Os demais campos

Nome de quem deu o depoimento e o texto são obrigatórios. Quem é a pessoa (cargo, cidade), nota, foto e obra relacionada são opcionais.

## Se o depoimento não aparece

Confira a situação de publicação **e** a confirmação de autorização. As duas precisam estar certas.`,
  },
  {
    slug: 'equipe-do-site',
    titulo: 'Como mostrar a equipe no site',
    categoria: 'modulos',
    origem: 'packages/shared/src/modules/registry.ts (equipe)',
    conteudo: `A equipe fica em **Conteúdo → Equipe do site**. São as pessoas da empresa que aparecem para quem visita.

## Não confunda com Usuários e permissões

São telas diferentes, e é o engano mais comum:

- **Equipe do site**: quem o visitante vê. Não dá acesso a nada.
- **Usuários e permissões**: quem entra no painel. Não aparece no site.

Uma pessoa pode estar em uma, na outra, nas duas ou em nenhuma.

## Médicos, corpo clínico, professores, corretores: é esta tela

O nome muda conforme o ramo, o lugar é o mesmo. **Equipe do site** é onde entram:

- os **médicos**, dentistas e o **corpo clínico**, numa clínica ou consultório;
- os **professores** e o corpo docente, numa escola;
- os **corretores**, numa imobiliária;
- os sócios, os técnicos e quem mais a empresa queira apresentar.

## Os campos

Nome é obrigatório. Cargo, apresentação e foto são opcionais. A **ordem** decide a sequência no site — útil para pôr a direção primeiro.

## O e-mail fica visível

O campo de e-mail aparece no site para qualquer visitante. Deixe vazio se a pessoa não quiser o endereço dela público.

## Redes sociais

É uma lista de etiquetas, uma por rede.`,
  },
  {
    slug: 'perguntas-frequentes-do-site',
    titulo: 'Como publicar as perguntas frequentes do site',
    categoria: 'conteudo',
    origem: 'packages/shared/src/modules/registry.ts (faq)',
    conteudo: `As perguntas ficam em **Site → Perguntas frequentes**. São as dúvidas que o site responde sem ninguém precisar ligar.

## Como cadastrar

Cada item tem uma **pergunta** e uma **resposta**, as duas obrigatórias. O **agrupamento** é opcional e serve para separar blocos — "Entrega", "Pagamento", "Garantia".

A **ordem** decide a sequência. Vale pôr primeiro o que mais perguntam.

## Escreva a pergunta como o cliente pergunta

"Vocês entregam no mesmo dia?" funciona melhor que "Prazos de entrega". É assim que a pessoa procura, e é assim que ela reconhece a própria dúvida na lista.

## Isto é diferente do suporte

Estas perguntas são do **seu site**, para os **seus clientes**. O suporte da plataforma, para as suas dúvidas sobre o painel, fica em **Suporte**.`,
  },

  {
    slug: 'interessados-do-site',
    titulo: 'Como acompanhar quem entrou em contato pelo site',
    categoria: 'conta',
    origem: 'painel: /painel/interessados',
    conteudo: `Quem preenche o formulário do seu site aparece em **Interessados**.

## Recebi uma mensagem pelo site: onde ela fica

Em **Interessados**, no menu. Toda mensagem enviada pelo formulário do site cai ali, com o nome, o e-mail, o telefone e o texto que a pessoa escreveu. Nada se perde se ninguém abrir o painel naquele dia.

## O que você faz por ali

- **Ver o contato**: nome, e-mail, telefone e a mensagem que a pessoa escreveu.
- **Mudar a situação**: cada interessado tem uma situação, e você a escolhe na própria lista.
- **Buscar e filtrar**: por texto e por situação, para achar quem ainda não foi atendido.
- **Remover**: quando for o caso.

## As situações

| Situação | Quando usar |
|---|---|
| **Novo** | Chegou e ninguém falou com a pessoa ainda |
| **Em atendimento** | Alguém está conversando com ela |
| **Qualificado** | É um contato que vale a pena seguir |
| **Convertido** | Virou negócio |
| **Perdido** | Não vai adiante |

A situação é sua organização interna: o visitante não vê nada disso.

## São dados pessoais de outra pessoa

O nome, o telefone e o e-mail que chegam ali são de quem confiou na sua empresa. Use para responder ao que a pessoa pediu. A tela avisa sobre isso de propósito.

## Interessados não ocupam o limite de conteúdo

Eles entram por fora: não contam no limite de conteúdos cadastrados do seu plano.`,
  },
  {
    slug: 'configuracoes-da-empresa',
    titulo: 'Onde ficam os dados da sua empresa e da sua conta',
    categoria: 'conta',
    origem: 'painel: /painel/empresa',
    conteudo: `A tela **Configurações da empresa** tem abas, e cada uma responde a uma pergunta diferente.

## Empresa

Nome de exibição, razão social, CNPJ, ano de fundação, registros profissionais e a descrição da empresa. É o cadastro, não o texto do site — a apresentação que o visitante lê fica em **Site → Institucional**.

## Contato e WhatsApp

E-mail, telefone, WhatsApp e a mensagem padrão que já vem escrita quando alguém clica no botão do WhatsApp. Há também a opção de **exibir o endereço completo no site** — desligue se você atende sem receber no endereço.

## Minha conta

Seu nome e seu telefone, como pessoa. Isso é seu, não da empresa: se você tiver acesso a mais de uma empresa, continua sendo o mesmo cadastro.

## Dados e privacidade

Aparece apenas para o proprietário. É onde se leva os dados embora ou se encerra tudo — veja o artigo sobre exportar e excluir.

## Campos com cadeado

Alguns campos são mantidos pela CODECA IA e aparecem travados. Ficam visíveis para consulta. Para alterar um deles, abra um chamado.`,
  },
  {
    slug: 'exportar-ou-excluir-os-dados',
    titulo: 'Como levar seus dados embora ou encerrar a empresa',
    categoria: 'conta',
    origem: 'painel: /painel/empresa, aba Dados e privacidade',
    conteudo: `As duas ações ficam em **Configurações da empresa → Dados e privacidade**, e **só o proprietário** as enxerga.

## Levar seus dados

Gera um arquivo com o conteúdo, as imagens, os interessados e a equipe da empresa. Serve para guardar uma cópia, para levar para outro lugar, ou simplesmente porque os dados são seus.

Pedir a exportação não muda nada: o site continua no ar e nada é apagado.

## Excluir a empresa e todos os dados

**Esta ação não tem volta.** Antes de confirmar, a tela mostra o que será apagado e avisa que a sua assinatura será cancelada.

Depois de excluir, nada disso pode ser recuperado — nem pelo suporte. Se a sua intenção é parar de pagar, mas talvez voltar, veja antes a tela de **Plano e assinatura**: mudar de plano ou cancelar a assinatura são coisas diferentes de apagar a empresa.

## Recomendação

Exporte antes de excluir. São dois cliques e você fica com a cópia.`,
  },
  {
    slug: 'seguranca-da-conta',
    titulo: 'Senha, verificação em duas etapas e códigos de recuperação',
    categoria: 'conta',
    origem: 'docs/seguranca-da-conta.md',
    conteudo: `A tela fica em **Segurança da conta**.

## Verificação em duas etapas

É **sempre opcional**. Quem não ativa entra exatamente como antes.

Ativando, além da senha você passa a informar um código de seis dígitos gerado por um aplicativo autenticador — Google Authenticator, Microsoft Authenticator, 1Password ou qualquer outro que siga o mesmo padrão.

**Como ativar:** clique em gerar o segredo, leia o QR Code no aplicativo e digite o código que ele mostrar para confirmar.

## Os códigos de recuperação

Ao ativar, a plataforma mostra oito códigos de recuperação **uma única vez**. Guarde-os fora do celular — eles são o seu caminho de volta se você perder o aparelho.

Cada um funciona uma vez só.

## Desligar exige provar quem você é

Para desligar a verificação em duas etapas, é preciso a senha ou um código do aplicativo. **Estar logado não basta** — se bastasse, quem pegasse seu computador desbloqueado desligaria a proteção.

## Se você entra com o Google

Contas que entram pelo Google não têm senha. Para elas, desligar o segundo fator exige um código do aplicativo.

## Perdi o celular e os códigos

Abra um chamado em **Suporte** pela conta de outra pessoa da empresa com acesso de administrador, ou pelo e-mail que você usa na plataforma.`,
  },
  {
    slug: 'entrar-no-painel',
    titulo: 'Como entrar no painel e o que fazer se não conseguir',
    categoria: 'conta',
    origem: 'docs/login-por-codigo.md, docs/google-oauth.md, docs/seguranca-da-conta.md',
    conteudo: `## As formas de entrar

- **E-mail e senha**, a forma comum.
- **Entrar com o Google**, se a sua conta foi criada ou vinculada assim.

Se a verificação em duas etapas estiver ativa, depois da senha vem o código de seis dígitos do aplicativo autenticador.

## Esqueci a senha

Use a opção de recuperação na tela de entrada. Ela manda um e-mail para o endereço da sua conta.

## O e-mail não chega

Confira a caixa de spam. Se não chegar, peça a um administrador da sua empresa que verifique o endereço cadastrado em **Usuários e permissões** — é para ele que o e-mail vai.

## Entrar com o Google é diferente de conectar o Analytics

São duas autorizações separadas. Entrar no painel com a sua conta Google não dá à plataforma acesso nenhum às suas estatísticas — conectar o Google Analytics é outra tela e outra permissão.

## Fui convidado e não consigo entrar

O convite vai para o e-mail e é nele que você define a sua senha. Se o convite expirou, peça a quem convidou para enviar de novo.`,
  },
  {
    slug: 'chaves-de-integracao',
    titulo: 'As chaves que ligam o seu site à plataforma',
    categoria: 'integracoes',
    origem: 'docs/integracao.md, docs/mudanca-de-plano.md',
    conteudo: `A tela fica em **Integração**, na aba **Chaves de acesso**. Ela é para quem cuida do site: é por essas chaves que o site lê o conteúdo que você publica no painel.

## O que você consegue fazer

| Ação | Observação |
|---|---|
| Ver as chaves, a situação, quando foram criadas e o último uso | O segredo **nunca** volta a aparecer |
| **Revogar** uma chave | Efeito imediato |
| **Trocar por uma nova** (rotação) | A antiga continua valendo por um tempo, para o site não cair |
| **Emitir a primeira chave** | Não. Isso continua com a CODECA IA, que é quem conecta o site |

## O segredo aparece uma vez só

Ao criar uma chave nova, copie o segredo na hora. A plataforma guarda apenas uma marca que permite conferi-lo depois, nunca o valor — por isso ninguém, nem o suporte, consegue mostrá-lo de novo.

## Revogar derruba o site até a chave nova entrar

Revogar vale na hora. O site para de receber conteúdo até alguém publicar a chave nova lá. A tela avisa isso antes de você confirmar. Se a sua intenção é só trocar, use a **rotação**: ela dá um tempo de convivência entre a antiga e a nova.

## Ver e revogar funciona em qualquer plano

Inclusive nos mais simples: revogar uma chave que vazou é segurança, e não pode depender do plano incluir o painel de conteúdo.

## Quem pode mexer

É uma permissão de administrador e proprietário. Editor não vê esta tela.`,
  },
  {
    slug: 'ligar-e-desligar-modulos',
    titulo: 'Como ligar e desligar os módulos do seu site',
    categoria: 'integracoes',
    origem: 'docs/mudanca-de-plano.md',
    conteudo: `Na tela **Integração**, aba **Módulos**, você liga e desliga os módulos de conteúdo que o seu plano já inclui.

## Desligar esconde, não apaga

O conteúdo continua guardado e volta a aparecer assim que o módulo for ligado de novo. Nada é excluído.

## A tela mostra o impacto antes

Antes de confirmar, você vê:

- quantos conteúdos deixam de aparecer no site;
- se outro módulo ligado depende deste;
- se este módulo depende de outro que está desligado.

As dependências são reais, não um aviso genérico. Hoje há uma: **produtos usa categorias**.

## Módulo desligado não ocupa vaga no plano

Os registros de um módulo desligado saem da contagem do limite de conteúdos. Se o módulo voltar, voltam a contar.

## Não existe módulo pago avulso

Você liga e desliga o que o seu plano já tem. Para ter um módulo que o plano não inclui, a conversa é de plano.`,
  },
  {
    slug: 'importar-site-existente',
    titulo: 'Como trazer o conteúdo de um site que você já tem',
    categoria: 'integracoes',
    origem: 'docs/importacao-de-sites.md',
    conteudo: `A ferramenta fica em **Site → Importar site**. Você informa o endereço do site que já tem, a plataforma lê as páginas públicas e organiza o que encontrar nos módulos do painel.

## Nada é gravado sem você ver

O caminho é: informar o endereço → a plataforma analisa → **você revisa** → confirma → o conteúdo entra **como rascunho**. Há também a opção de desfazer depois.

Cada item traz o link "ver no site atual", para você conferir de onde aquilo saiu.

## O que ela consegue trazer

Apresentação da empresa, contato, banners, serviços, produtos, galerias, depoimentos, equipe, perguntas frequentes e as imagens. Imóveis e obras só vêm quando o site declara os dados de forma estruturada — não se adivinha finalidade de imóvel a partir de um parágrafo.

## O que ela não faz

- **Não executa JavaScript.** Um site que monta o conteúdo no navegador entrega pouco texto. Quando isso acontece, a tela avisa, em vez de devolver uma importação vazia sem explicação.
- **Não lê página atrás de senha.** Só conteúdo público.
- **Não contorna bloqueio.** Se o site recusa leitores automatizados, a análise registra a falha e segue.
- **Não cria categorias.** Nada no HTML de um site comum identifica uma taxonomia com segurança.

## O limite do plano vale aqui também

A importação respeita o limite de conteúdos. Se o site de origem tiver mais conteúdo do que cabe, parte entra e o resto é recusado com a mensagem do limite.

## Depois de importar

O conteúdo entra como rascunho. Revise e publique o que estiver bom — a importação adianta a digitação, não substitui a sua conferência.`,
  },
  {
    slug: 'sincronizacao-com-site-de-origem',
    titulo: 'Como manter o painel em dia com um site de origem',
    categoria: 'integracoes',
    origem: 'docs/sincronizacao-de-sites.md',
    conteudo: `A tela fica em **Site → Sincronização**. Serve para quem mantém um site de origem e quer que o painel acompanhe as mudanças dele.

## Como funciona

Você conecta o site de origem. A plataforma passa a verificar sozinha, sem o painel aberto. Quando algo muda, a alteração aparece como **pendente** — e não é aplicada antes de você decidir.

## Você vê o antes e o depois

Cada alteração pendente mostra o que estava e o que passaria a estar. Você decide uma a uma, ou por categoria. Depois de aplicar, dá para desfazer.

## A frequência

É ajustável na própria tela, e você pode **pausar**, **retomar** ou **antecipar uma verificação** quando quiser.

## Desconectar

Desconectar para a verificação. O conteúdo que já foi aplicado continua no painel — desconectar não desfaz nada.

## Quem pode o quê

Conectar, configurar, verificar, decidir e aplicar é de editor para cima. Desconectar e desfazer são de quem pode excluir conteúdo. Um visualizador acompanha, mas não muda nada.`,
  },
  {
    slug: 'pagamento-em-atraso',
    titulo: 'O que acontece se o pagamento atrasar',
    categoria: 'plano',
    origem: 'painel: aviso de suspensão no topo das telas',
    conteudo: `## O aviso aparece no topo

Havendo pendência de pagamento, um aviso aparece no alto de todas as telas do painel, dizendo o que está acontecendo. Ele é diferente do aviso de "seu plano não inclui o painel" — este segundo significa que você está em dia e precisaria de outro plano, não que está devendo.

## O painel ficou somente leitura

Com pagamento em aberto, o painel pode ficar somente leitura: você continua entrando e vendo tudo, e o que fica bloqueado é alterar. Se o seu painel parou de deixar salvar, é a primeira coisa a conferir.

## Nada é apagado

O seu conteúdo, as suas imagens e os seus interessados continuam lá. Regularizando, tudo volta como estava.

## Se você acha que já pagou

O reconhecimento do pagamento pode demorar um pouco. Se o aviso continuar depois disso, abra um chamado em **Suporte** informando a data e a forma de pagamento. Não é preciso anexar comprovante na primeira mensagem.

## Onde ver a situação da assinatura

Em **Plano e assinatura**.`,
  },
  {
    slug: 'como-pedir-ajuda',
    titulo: 'Como falar com o suporte da plataforma',
    categoria: 'primeiros-passos',
    origem: 'painel: /painel/suporte',
    conteudo: `O suporte fica em **Suporte**, no menu, e também em "Falar com o suporte", no menu da sua conta. Os dois levam à mesma tela.

## Primeiro a conversa

A tela abre numa conversa: escreva a dúvida como você falaria. O assistente responde a partir do material do suporte e mostra quais artigos consultou.

Ele **orienta**: explica o caminho no painel. Ele não altera nada por você — não mexe em plano, conteúdo, usuário, domínio nem cobrança.

## Quando quiser uma pessoa

O botão **Falar com uma pessoa** está sempre na tela, não só quando o assistente não sabe. Ele abre um chamado e leva a conversa inteira junto, para quem atender não pedir que você repita o que já escreveu.

## Os chamados

Na aba **Meus chamados** ficam os seus pedidos, com número e situação. A resposta da equipe aparece na própria tela — não é por e-mail que você acompanha.

## O que já vai junto, sem você digitar

Ao abrir um chamado, a plataforma envia o seu plano, o uso do site e a tela de onde você chamou. Não precisa escrever isso.

## Quem pode abrir chamado

De editor para cima. Um visualizador **lê** o histórico de atendimento da empresa, mas não abre chamado — se precisar de ajuda, fale com quem o convidou.

## Se o atendimento automático estiver desligado

A tela diz isso logo na abertura, e o seu pedido vira um chamado para uma pessoa. Você nunca fica esperando por uma resposta que não vem.`,
  },

  {
    slug: 'modulos-personalizados-do-projeto',
    titulo: 'Os módulos e campos feitos para o seu projeto',
    categoria: 'modulos',
    origem: 'packages/shared/src/modules/custom-modules.ts',
    conteudo: `Além dos módulos que todo site tem, o seu projeto pode ter módulos e campos criados só para ele. Eles aparecem no menu junto dos demais.

## Dois formatos

- **Lista**: vários registros, como produtos ou imóveis. Cada registro tem situação de publicação e ordem, e **conta no limite de conteúdos** do plano.
- **Página**: um conteúdo só, como Institucional e Contato. Não conta no limite.

## Campos a mais nos módulos comuns

Alguns módulos aceitam campos extras feitos para o seu projeto — eles aparecem no formulário junto dos campos de sempre. Se um campo do seu painel não existe no painel de outra empresa, é um desses.

## Quem cria

Módulos e campos personalizados são configurados pela CODECA IA, não pelo painel. Para pedir um novo, ou mudar um existente, abra um chamado dizendo qual informação você precisa guardar e onde ela deveria aparecer no site.

## Por que não dá para criar sozinho

Um campo novo precisa aparecer no site para servir de alguma coisa, e isso é trabalho no projeto do site, não só no painel. Criar o campo sem essa parte deixaria você preenchendo algo que ninguém vê.`,
  },
  {
    slug: 'cookies-do-painel',
    titulo: 'Os cookies que o painel usa',
    categoria: 'conta',
    origem: 'apps/web/src/consentimento/inventario.ts',
    conteudo: `Ao entrar no painel, aparece um aviso sobre cookies. Ele existe porque é o seu direito saber o que fica guardado no seu navegador.

## Todos os cookies do painel são necessários

Não há cookie de propaganda nem de rastreamento no painel. Os que existem servem para o painel funcionar:

| Cookie | Para que serve |
|---|---|
| Sessão | Mantém você conectado. Guarda um valor sorteado que não diz nada sobre você |
| Proteção de formulário | Impede que outro site envie pedidos em seu nome |
| Código de acesso | Liga o código enviado ao seu e-mail ao navegador que começou o acesso |
| Entrada pelo Google | Garante que o retorno do Google pertence ao navegador que iniciou o acesso |

## O que mais fica guardado no seu navegador

Preferências de tela: o tema claro ou escuro, a empresa selecionada, quais grupos do menu você deixou recolhidos e a sua escolha de cookies, com a data. Tudo isso fica **só no seu navegador** e não é enviado a lugar nenhum.

## Por isso o aviso não pergunta nada

Como não há nada opcional para ligar ou desligar, o aviso apenas informa. Se um dia a plataforma passar a usar alguma ferramenta opcional, o aviso volta a aparecer perguntando — e nada opcional é carregado antes de você responder.

## Onde ler a íntegra

Nas páginas de **Cookies** e de **Privacidade** do site da plataforma. Os links estão no próprio aviso e no rodapé.`,
  },

  {
    slug: 'o-que-cadastrar-conforme-o-ramo',
    titulo: 'Meu menu é diferente: o que cadastrar conforme o ramo da empresa',
    categoria: 'modulos',
    origem: 'packages/shared/src/segments.ts',
    conteudo: `O painel não é igual para todo mundo. Quando o seu site foi criado, ele recebeu um conjunto de módulos conforme o ramo da empresa — por isso o seu menu pode não ter telas que você viu em outro lugar, e pode ter telas que outro cliente não tem.

## Onde cada coisa vai

| O que você quer cadastrar | A tela |
|---|---|
| Cardápio, pratos, bebidas | **Produtos**, com **Categorias** separando as seções |
| Catálogo, vitrine, itens à venda | **Produtos** e **Categorias** |
| Cursos, turmas | **Serviços** |
| Especialidades, procedimentos, tratamentos | **Serviços** |
| Serviços prestados, pacotes | **Serviços** |
| Imóveis, carteira, apartamentos, terrenos | **Imóveis** |
| Obras, empreendimentos, reformas | **Obras e projetos** |
| Médicos, professores, corretores, sócios | **Equipe do site** |
| Portfólio, trabalhos, ambiente, estrutura | **Galerias** |
| O que o cliente pergunta sempre | **Perguntas frequentes** |
| O que os clientes dizem de você | **Depoimentos** |

## Não tenho Produtos nem Imóveis. O que eu cadastro?

Num site institucional, o conteúdo principal vai em **Serviços** — o que a sua empresa faz — e em **Institucional**, que é a apresentação. **Galerias**, **Depoimentos**, **Equipe** e **Perguntas frequentes** completam, e **Banners** é o destaque da abertura.

## Falta uma tela que eu preciso

Se o seu site não tem o módulo de que você precisa, há dois caminhos: em **Integração → Módulos** você liga o que o seu plano já inclui; o que não estiver lá é configuração do projeto, e aí vale abrir um chamado dizendo o que você precisa cadastrar.

## Sobra uma tela que eu não uso

Desligue em **Integração → Módulos**. Desligar esconde, não apaga — e o conteúdo de um módulo desligado deixa de ocupar vaga no limite do plano.`,
  },
];
