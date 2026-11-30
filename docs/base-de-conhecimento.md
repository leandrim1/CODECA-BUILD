# Base de conhecimento do suporte

O material que o assistente consulta antes de responder, e que o cliente pode
ler sozinho. Três peças: as tabelas, a busca e os doze artigos iniciais.

## 1. Por que não é o `docs/`

Esta pasta é escrita para quem mantém a plataforma: cita caminho de arquivo,
nome de tabela, número de migração e decisão de arquitetura. Nada disso serve
ao cliente, e parte disso não deveria sair daqui.

Os artigos **derivam** do `docs/` — mesma fonte de verdade, mesma regra — mas
são escritos para quem usa o painel. Cada artigo guarda em `origem` o
documento de onde a regra veio, para que uma mudança de regra ache o artigo
que precisa mudar junto.

### As três regras de redação

1. **Nenhum preço, nenhum número de plano.** Os limites são editáveis no
   painel mestre (`plans.limits`); um número escrito no artigo vira mentira no
   dia em que alguém edita o plano. O artigo manda o cliente abrir **Plano e
   assinatura** e ler os números dele.
2. **Nenhum detalhe interno.** Sem caminho de arquivo, sem nome de tabela, sem
   nome de rota, sem arquitetura. O teste reprova isso por expressão regular,
   não por revisão humana.
3. **Comportamento condicional diz a condição.** Domínio, por exemplo, tem
   dois modos: o gerenciado pela plataforma e o "Registrado" por fora. Um
   artigo que explicasse só um dos dois estaria errado para metade dos
   clientes.

## 2. Os doze artigos

Em `packages/shared/src/suporte/artigos-iniciais.ts`, como dado — não como
arquivo markdown solto, para que o teste os leia.

| Artigo | Deriva de |
| --- | --- |
| Primeiros passos: o que fazer depois de criar a conta | `docs/guia-de-primeiro-acesso.md` |
| Como atualizar os textos e as informações do site | painel: `/painel/institucional` e `/painel/contato` |
| Como definir o horário de atendimento que aparece no site | painel: `/painel/contato` |
| Como informar o endereço e posicionar o mapa do site | `docs/geo.md` |
| Como cadastrar produtos, serviços e os demais conteúdos | `docs/limites-de-conteudo.md` |
| Quantos conteúdos, usuários e espaço o meu plano permite | `docs/limites-de-conteudo.md` |
| Como mudar de plano e o que acontece ao descer para um menor | `docs/mudanca-de-plano.md` |
| Como usar o domínio da sua empresa no site | `docs/dominios.md` |
| Como dar acesso ao painel para outras pessoas | `packages/shared/src/roles.ts` |
| Como enviar e organizar as imagens do site | `docs/blob.md` |
| Como ver as estatísticas de visitas do seu site | `docs/google-analytics.md` |
| Editei o conteúdo e o site não mudou: o que verificar | `docs/integracao.md`, `docs/sincronizacao-de-sites.md` |

Dois artigos têm como origem uma **tela**, não um documento: o que o cliente
edita em Institucional e em Contato é a própria tela, e inventar um documento
só para ter o que citar seria pior que dizer a verdade.

## 3. O teste que vale

Não é "os doze existem". É **se eles respondem**:
`tests/integration/artigos-iniciais.test.ts` faz dezesseis perguntas escritas
como um cliente escreveria ("quero fechar pro almoço, como faço", "o cep nao
preencheu o endereço sozinho") e exige o artigo certo entre os três
primeiros. Perguntas fora do escopo precisam devolver lista vazia — um
assistente que recebe trecho irrelevante responde com confiança errada.

O teste consulta o **registro** de busca, não o adaptador. Essa diferença não
é estilo: na primeira versão ele chamava o adaptador cru e, por isso, não
enxergava o teto de trechos por artigo — media uma coisa que o sistema não
serve.

## 4. A busca

Postgres, em português, sem chamada externa. Detalhes e as medições estão nos
comentários de `apps/api/src/lib/suporte/base/busca-textual.ts`; o resumo:

- **Índice com peso por campo:** `A` título do artigo, `B` título da seção,
  `C` corpo, numa coluna gerada. O título do artigo é repetido em cada trecho
  (`kb_trechos.artigo_titulo`) porque coluna gerada só enxerga a própria
  linha — sem a cópia, o assunto do artigo ficava fora do índice, e "onde
  edito o texto sobre a empresa" caía no artigo de primeiros passos, que
  repete "empresa" muitas vezes.
- **Pesos padrão do Postgres** (`{0.1, 0.2, 0.4, 1.0}`). Medi quatro
  configurações contra as dezesseis perguntas, somando a posição do artigo
  certo: o padrão ficou em 3 e achatar piorou de forma monótona (4, 5, 6).
- **Consulta em OU**, não em E: `websearch_to_tsquery` junta os termos com E,
  e basta uma palavra que o artigo não use ("mudo" onde o texto diz "alterar")
  para o resultado vir vazio.
- **Semelhança por trigrama** com peso pequeno, contra o título da seção, para
  erro de digitação ("dominio propio").
- **Teto de dois trechos por artigo**, no registro. Sem ele, "quantos produtos
  eu posso cadastrar" devolvia seis trechos do artigo de como cadastrar
  produtos e nenhum do artigo de limites, que é quem responde "quantos".

## 5. O que ainda não existe

- **A tela de administração** (`/plataforma/base-de-conhecimento`): criar,
  editar, publicar, despublicar e importar os doze artigos iniciais para o
  banco. Até ela existir, os artigos são dado versionado e testado, mas não
  estão em nenhum banco.
- **O adaptador vetorial.** A coluna `embedding` está reservada e nula. O
  PGlite dos testes não tem `pgvector` (nem como contrib), então um adaptador
  vetorial precisa de outro caminho de teste — não de um `CREATE EXTENSION`
  que falha.
- **O assistente**, que é quem vai consultar isto.
