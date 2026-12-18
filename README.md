# Promo Radar

Radar de promocao, cupom e erro de preco nas lojas brasileiras. Varre agregadores
(Buscape, Zoom), busca direto na Amazon e no KaBuM, le a vitrine de ofertas do
Mercado Livre, acompanha a curadoria do Promobit, compara com o historico de
precos do proprio aparelho e avisa quando aparece uma queda fora do padrao.

O mesmo codigo roda em tres lugares: aplicativo Android, extensao do Chrome e
aplicativo web publicado na Vercel. O que muda entre eles fica em `src/platform/`
e nos adaptadores de armazenamento e notificacao; a camada de servicos e a
interface sao as mesmas.

## Como a busca funciona

Cada termo em **Alertas › O que buscar** vira uma consulta em todas as fontes que
sabem buscar por palavra. Nao ha recorte nos primeiros termos: a lista inteira
roda, e o unico teto (24 termos) existe para uma lista colada sem querer nao
virar centenas de requisicoes. Quanto mais termos, mais longa a varredura.

Alem disso, **cada loja ligada em Lojas e visitada uma a uma**, pela pagina dela no
Promobit. Isso existe porque os agregadores indexam pouca loja — medindo uma
varredura real, Buscape e Zoom devolvem sempre os mesmos cinco vendedores
(Magalu, Amazon, KaBuM, Fast Shop, Webcontinental) — e as demais recusam leitura
automatizada no proprio site. Sem essa visita, dois tercos do catalogo de lojas
nunca apareciam: a lista prometia 24 e entregava 9.

A visita custa mais de vinte pedidos ao mesmo site, entao ela so acontece onde da
para buscar direto: no aplicativo, na extensao e no app publicado, que busca pelo
servidor. Servido sem servidor proprio, o app depende do leitor publico, que corta
o excesso com 429 — ali a varredura por loja fica de fora em vez de virar uma
parede de falhas.

Duas fontes nao aceitam termo de busca e entram por categoria, escolhida a partir
das suas tags: a vitrine de ofertas do Mercado Livre, que bloqueia a leitura da
busca por palavra, e as secoes do Promobit, que trazem a garimpagem da
comunidade. O Promobit tambem atende tag por tag, pela API de busca do
site — mas pelo endpoint certo: ha um que e a caixa de sugestao, devolve cinco
itens e ignora paginacao (para "ssd" ele anuncia 94 ofertas e entrega 5), e outro
que e a busca de verdade, com 20 por pagina. O radar usa o segundo, ate tres
paginas por termo.

A **lupa**, no topo do radar, faz as duas coisas: enquanto voce digita, recorta o
que ja esta na tela; ao enviar, dispara uma varredura dirigida aquele produto.
Nessa varredura nada entra sem casar com todas as palavras do termo — nem a
curadoria, que no feed normal passa direto — e as faixas de desconto nao se
aplicam: se voce pediu o produto, voce quer ver o que existe dele. As lojas
ligadas tambem sao visitadas, pelo mesmo motivo da varredura normal. O resultado
fica ao lado do feed, e "Voltar ao radar" devolve a lista de antes.

Quanto a visita as lojas rende na busca dirigida depende do termo, e vale saber:
medindo, "notebook" passou de 11 para 16 lojas e de 115 para 127 ofertas, em 2,1s
no lugar de 0,7s; ja "ssd nvme" nao ganhou nada — as mesmas 32 ofertas e 3 lojas —
e levou 4,2s no lugar de 1,0s. Termo estreito raramente casa com a vitrine de uma
loja; termo largo casa bastante.

## Filtro de preco

No topo do radar, ao lado da ordenacao, o botao **Preco** abre faixas prontas
(ate R$ 100, R$ 100 a 300, e por ai) e um intervalo minimo-maximo para digitar.
Tocar de novo numa faixa ja marcada a desmarca, que e como se desfaz sem apagar
dois campos.

O recorte acontece antes das abas, junto com o texto da busca: as contagens de
Promos, Cupons e Suspeitos e a lista de categorias descrevem o que a lista vai
mostrar, e nao um total que o filtro ja tirou da frente.

### Faixa de preco na busca

Com uma faixa escolhida, tocar na lupa leva a faixa para a busca, e nao so para a
tela:

- **Nas lojas:** Amazon e KaBuM recebem a faixa na propria consulta, entao a
  primeira pagina ja vem cheia de opcoes dentro dela, em vez de itens que o
  recorte jogaria fora. As outras fontes nao filtram preco na consulta; o recorte
  final vale para todas.
- **Na analise:** menor preco, custo-beneficio e comparacao com a mediana sao
  calculados so entre o que cabe na faixa.
- **Na IA:** o refinamento sabe o orcamento e prefere variacoes do produto que
  costumam custar dentro dele; a revisao escolhe so entre candidatos da faixa.

O banner da busca mostra com que faixa ela foi feita. Mudou a faixa depois? A lista
so recorta o que ja veio — ampliar a faixa nao traz o que a busca nao pediu —, entao
o banner troca para **Buscar nesta faixa**.

Oferta sem preco proprio — cupom e cashback, cujo desconto so aparece no carrinho
— fica de fora enquanto houver filtro de preco. Pedir "de R$ 100 a R$ 300" e pedir
coisas que custam isso, e um cupom nao custa nada. Sem filtro elas seguem no feed
normalmente.

O intervalo e guardado junto com a busca, pelo mesmo motivo: na extensao o popup
e destruido a cada clique numa oferta.

## Tema claro e escuro

Por padrao o app acompanha o aparelho. Em **Alertas › Aparencia** da para fixar
claro ou escuro, e a escolha vale nos tres alvos, guardada junto com as outras
preferencias.

O tema escuro nao e o claro invertido. Sobre fundo escuro o acento precisa
clarear para manter contraste, os tons "soft" deixam de ser pastel e viram fundos
escuros saturados, e o texto nunca chega ao branco puro, que vibra. Por isso
`src/ui/theme.ts` nomeia as cores por papel — `selected` e `onSelected` para a
pilula ativa, `onAccent` para texto sobre o botao verde — em vez de por aparencia.
A pilula ativa e o caso que obriga a isso: no claro ela e um retangulo quase preto
com texto branco, e reaproveitar `ink` ali funcionava enquanto so existia um tema;
no escuro `ink` e a cor do texto, e usa-la como fundo daria pilula branca com
texto branco.

As folhas de estilo sao montadas uma vez por tema, na carga do modulo, via
`createThemedStyles`. O `StyleSheet.create` congela as cores no momento em que
roda, entao uma folha so nunca acompanharia a troca; com as duas prontas, trocar
de tema nao recria estilo nenhum.

Fora do app, cada alvo precisa pintar o que e dele antes do bundle desenhar,
senao a tela pisca branca ao abrir no escuro: o popup da extensao tem
`prefers-color-scheme` no proprio HTML, o app web tem o mesmo no `globals.css` e,
assim que monta, reescreve `data-theme` e a meta `theme-color` com o tema que
estiver valendo — inclusive um fixado contra o sistema.

## Canais do Telegram

Muitos canais de promocao publicam no Telegram antes de qualquer agregador. Todo
canal publico tem uma previa na web (`t.me/s/<canal>`) com as ultimas mensagens,
sem login e sem chave, e e dela que o radar le. Na lupa ele usa a busca do
proprio canal (`t.me/s/<canal>?q=termo`), que acha a oferta mesmo dias depois.

Cada mensagem e texto livre, entao o leitor procura as partes por padrao:

- **Produto:** a linha marcada com seta (➡️) ou, sem ela, a primeira que nao e
  chamada ("Quer jogar sem gastar muito?", "TOP PRECO‼️").
- **Preco:** o valor em R$, ignorando o que e regra de cupom ("R$ 100 OFF",
  "acima de R$ 999"). "De R$ X por R$ Y" vira preco cheio e preco.
- **Loja:** pelo link. Encurtador de afiliado ja diz a loja (`meli.la`,
  `link.amazon`, `s.shopee`, `a.aliexpress`), e alguns poem a loja no caminho
  (`ofertou.ai/...-Kabum`).
- **Cupom:** o codigo depois de "cupom", se tiver cara de codigo.

Mensagem sem nome ou sem preco e cupom (aviso, enquete, lista de cupons) fica de
fora, e no feed vale so o que saiu nos ultimos tres dias. As ofertas passam pelo
filtro de palavras-chave: canal geral posta de perfume a pneu.

Os canais ficam em **Alertas › Canais do Telegram**. Vem cinco ligados
(`ofertasdecomputador`, `nerdofertas`, `promotop`, `CanaltechOfertas`,
`hardmob_promo`), com os
nomes verdadeiros: alguns enderecos de `t.me` sao apelidos de outro canal —
`t.me/s/promobit`, por exemplo, mostra o "ofertasdecomputador", que nao e do
Promobit. Canal sem previa publica aparece no painel da varredura com esse aviso.

### E o Pelando?

O Pelando responde a qualquer leitura automatizada com o desafio do Cloudflare
("Just a moment..."). E uma decisao do site de nao ser lido por programa, e o
radar nao contorna isso. Os caminhos que respeitam essa decisao sao uma API ou
parceria oficial com o Pelando, ou um canal publico deles no Telegram, se houver
um com previa aberta — nesse caso basta acrescenta-lo em Alertas.

### E o forum do Hardmob?

O forum de promocoes do Hardmob (`hardmob.com.br/forums/407-Promocoes`) tem o
mesmo desafio do Cloudflare em todas as portas: a pagina do forum, o feed RSS do
vBulletin (`external.php`) e o arquivo (`archive/`). O `robots.txt` deles tambem
veta agentes por nome. O radar nao le o forum.

O que entra no lugar e o canal `hardmob_promo` no Telegram, que vem ligado. Ele
se declara **nao oficial** e nao espelha os topicos do forum: publica ofertas de
Amazon, Mercado Livre e Shopee com link de afiliado. Medindo a previa, 14 de 20
mensagens viram oferta com loja e preco; as demais sao avisos sem preco.
Alguns posts abrem com o selo "Minimo historico: o mais barato em 90 dias", que
o leitor pula para chegar ao nome do produto.

## Inteligencia artificial

A busca pela lupa passa por duas camadas de IA. A primeira roda sempre, no
proprio aparelho, sem chamada externa nenhuma; a segunda e o Claude, no servidor
da Vercel, e so refina o que a primeira ja fez. Assim o radar nao depende de API
de terceiro para escolher bem: sem o Claude a analise continua, so fica menos
esperta com termos ambiguos.

**Analise local** (`src/services/ai/productIntelligence.ts`):

- **Relevancia.** Entende "2 TB", "2tb" e `55"` como a mesma coisa, plural e
  acento. Especificacao divergente (pediu 2TB, o anuncio e 1TB) derruba a nota,
  e acessorio tambem: "Capa para iPhone 15" e "Dissipador para SSD" casam todas
  as palavras e eram justamente o que mais poluia a busca. Quem pede a capa
  ("capa iphone 15") continua vendo capa.
- **Preco primeiro.** Cada anuncio e comparado com os outros que sao de fato o
  produto: posicao no ranking de preco e distancia da mediana pesam metade da
  nota de compra.
- **Avaliacoes com peso.** A nota e bayesiana: 5 estrelas em 4 avaliacoes vale
  menos que 4,7 em 5.000. Nota e quantidade vem da Amazon, KaBuM, Buscape e Zoom.
- **Mesmo produto em outra loja.** Anuncios parecidos sao agrupados, e o cartao
  avisa quando o mesmo item sai mais barato em outro lugar.
- **Desconfianca.** Preco abaixo de 35% da mediana dos similares ganha alerta:
  costuma ser outra coisa ou vendedor duvidoso.

O resultado aparece em **Escolhas da IA**, no topo da busca: menor preco,
melhor custo-beneficio e mais bem avaliado sem pagar caro, cada um com o motivo.
No feed normal a nota da IA entra como segunda opiniao junto do desconto, e cada
cartao mostra os motivos e alertas.

**Claude** (`web/app/api/ai/route.ts`, modelo Claude Haiku 5.5): antes de buscar,
traduz o termo para o jeito que as lojas anunciam e manda buscar ate tres
variacoes; depois, revisa os 24 melhores candidatos, rebaixa o que nao e o
produto e escolhe ate tres opcoes com o porque. O menor preco da analise local
fica sempre no destaque — preco e a prioridade, e a escolha do Claude entra ao
lado. Se o Claude nao responder em alguns segundos, a busca segue so com a
analise local, e o painel diz isso.

### Configurar

A chave **nunca** vai para o aparelho nem para o repositorio. Na Vercel, em
*Settings › Environment Variables* do projeto:

| Variavel | Para que |
|---|---|
| `ANTHROPIC_API_KEY` | Chave da API do Claude. Sem ela a rota responde 503 e vale so a analise local. |
| `AI_ACCESS_TOKEN` | Opcional. Senha que o app precisa mandar para usar a rota; evita que outra pessoa gaste a sua cota. |

Depois de salvar as variaveis, faca um novo deploy para elas valerem.

- **App web publicado:** nada a fazer, ele chama `/api/ai` na propria origem.
- **Extensao e aplicativo:** em **Alertas › Inteligencia artificial**, informe o
  endereco do app publicado (ex.: `https://meu-radar.vercel.app`) e, se definiu,
  a senha. A rota aceita chamadas de outra origem para isso.

O interruptor na mesma tela desliga o Claude sem desligar a analise local.
A varredura automatica de segundo plano nao chama o Claude: so a busca pela
lupa, que e onde voce esta escolhendo o que comprar.

## Quando uma fonte falha

Lojas bloqueiam leitura automatizada, mudam o formato da pagina e limitam a
quantidade de pedidos. O radar trata cada caso:

- **Falha passageira** (rede, timeout, 5xx, 429 com espera curta) ganha uma
  segunda tentativa com espera, respeitando o `Retry-After`.
- **Bloqueio** e reconhecido mesmo quando chega com status 200: captcha e
  desafio do Akamai na Amazon, "trafego suspeito" do Mercado Livre, Cloudflare e
  o firewall do GoCache no Promobit. Antes eles
  apareciam como "sem resultado". Duas falhas por bloqueio seguidas tiram a fonte
  do resto da varredura, em vez de insistir em dezenas de consultas que vao
  falhar do mesmo jeito.
- **Formato novo de pagina:** Buscape e Zoom procuram a lista de resultados em
  qualquer ponto do JSON embutido, e Buscape, Zoom, Amazon e Mercado Livre caem
  para os dados estruturados (JSON-LD) que as lojas publicam para o Google.
- **Falha parcial** nao derruba o que ja veio: se a pagina 2 da busca do
  Promobit ou a consulta de cupons falham, as ofertas da pagina 1 ficam.
- **No navegador sem servidor proprio**, a busca do Promobit (API JSON) nem
  entra na fila, porque a politica de origem a bloquearia; as secoes do site
  continuam valendo.

O painel do fim da varredura mostra uma linha por fonte, com quantas consultas
falharam e o motivo em portugues.

O desafio da Amazon e intermitente: medindo, a pagina seguinte costuma vir
normal, entao a busca dela tem uma segunda tentativa. Ja o Mercado Livre e a
pagina de loja do Promobit bloqueiam por endereco de origem: servidor de nuvem
(como a Vercel) leva captcha com frequencia, conexao de casa quase nunca. Por
isso a extensao e o aplicativo, que buscam da sua propria conexao, alcancam mais
do que o app web publicado.

## Aplicativo web (Vercel)

`web/` e um app Next que serve a mesma interface do aplicativo: nada de
reescrita, o `App.tsx` e o `src/` da raiz sao importados de la e os componentes
do react-native viram DOM pelo react-native-web.

```bash
npm run web         # desenvolvimento em http://localhost:3000
npm run web:build   # build de producao
```

### Por que a build instala a raiz junto

O `web/vercel.json` manda instalar as duas arvores —
`npm install --prefix .. && npm install` — e isso nao e redundancia. Um import sem
caminho dentro de `App.tsx` e procurado subindo a arvore a partir da raiz do
projeto, onde `web/node_modules` nunca aparece: instalar so `web/` deixa a
interface compartilhada sem nada para resolver, e a build para em
`Module not found: Can't resolve 'react-native'`. Na maquina de quem desenvolve o
erro nao aparece, porque a raiz tambem tem um `node_modules` instalado.

O `next.config.mjs` ainda declara `web/node_modules` em `resolve.modules` e usa
caminhos absolutos nos alias, para o empacotamento nao depender de onde esta o
arquivo que importou. Quem realmente precisa da raiz instalada e a checagem de
tipos, que resolve modulos por conta propria e nao enxerga alias de empacotador.

### Manter a versao do Next em dia

A Vercel recusa publicar uma versao do Next com falha de seguranca conhecida, com
a mensagem `Vulnerable version of Next.js detected`. Antes de um deploy, vale
rodar `npm audit` dentro de `web/` e subir a versao se aparecer algo.

O projeto fica na linha **15.5** de proposito. O `latest` do Next ja e 16, mas la
o Turbopack e o empacotador padrao do build, e ele ignora a funcao `webpack()` do
`next.config.mjs` — que e justamente o que resolve react-native para
react-native-web. Migrar exige reescrever aquele bloco em `turbopack.resolveAlias`,
e `resolve.modules` nao tem equivalente direto. Enquanto isso nao for feito,
atualize dentro da 15.5, onde as correcoes de seguranca continuam saindo.

O `overrides` no `package.json` e do mesmo assunto: `postcss` e `sharp` entram
como dependencias do proprio Next, presas a versoes com falha conhecida, e o
override destrava as corrigidas. Nenhum dos dois e usado em tempo de execucao
aqui — o app nao usa `next/image`, e as imagens dos anuncios sao `<img>` comum —
mas deixar vulnerabilidade conhecida no projeto so torna o proximo `npm audit`
inutil, porque ninguem le uma lista que sempre tem ruido.

### O proxy, e por que ele muda tudo

No navegador a politica de origem barra o acesso direto as lojas, e sem servidor
proprio o app cai num leitor publico que cobra dezenas de segundos por pagina,
com Amazon e KaBuM fora do alcance. Publicado na Vercel, a rota `/api/fetch`
repete a busca do lado do servidor, onde essa politica nao existe: o app web
alcanca exatamente as mesmas fontes que a extensao, na mesma velocidade.

A rota so aceita GET para os dominios que o radar consulta. Sem essa lista o seu
deploy viraria um proxy aberto, que qualquer um na internet poderia apontar para
onde quisesse usando o seu dominio como fachada.

### Instalar no celular

O app traz manifesto e service worker: em **Adicionar a tela de inicio** ele
instala como aplicativo, abre em tela cheia sem barra de endereco e, sem sinal,
ainda mostra o feed da ultima varredura. O historico de precos e as preferencias
ficam no armazenamento do navegador, presos aquela origem — trocar de dominio
equivale a comecar do zero.

O aviso de oferta tambem sai pelo service worker, e nao pela Notification API da
pagina: no Android o Chrome proibe `new Notification(...)` — o construtor lanca
"Illegal constructor" — porque um aviso preso a uma aba nao sobrevive a ela. O
mesmo caminho funciona no desktop, entao vale em todo lugar, e o clique e tratado
dentro do worker, que continua vivo com a pagina fechada.

O service worker so e registrado em producao. Ele serve o que esta em
`/_next/static/` direto do cache, o que e seguro porque o build poe um hash no
nome de cada arquivo; em desenvolvimento o Next serve `page.js` sem hash, e a
mesma regra congelaria a primeira versao carregada — nenhuma alteracao apareceria
mais no navegador. Em modo de desenvolvimento o app remove qualquer worker que ja
esteja instalado naquela origem, para quem rodou uma build de producao antes nao
ficar preso.

## Extensao do Chrome

### Instalar sem clonar o projeto

**[Baixar promo-radar-extensao.zip](https://github.com/vitorakio/promo-radar/releases/latest/download/promo-radar-extensao.zip)**
— nao precisa de Node nem de build.

1. Descompacte numa pasta definitiva, por exemplo
   `~/.local/share/promo-radar/extension` (Windows: `%LOCALAPPDATA%\PromoRadar\extension`).
2. Abra `chrome://extensions` e ligue o **modo desenvolvedor**, no canto superior direito.
3. **Carregar sem compactacao** › selecione a pasta onde descompactou.

> **Escolha bem a pasta e nao mova depois.** O Chrome deriva o id da extensao do
> caminho absoluto dela, e o id e a identidade do armazenamento: mudar de lugar
> equivale a instalar outra extensao, com historico de precos, preferencias e
> feed zerados.

Para atualizar, baixe o ZIP novo, substitua o conteudo **da mesma pasta** e
clique em atualizar no card da extensao.

### Instalar a partir do codigo

```bash
npm run extension:install
```

Compila e copia para `~/.local/share/promo-radar/extension`, mesma pasta acima.
Instale de la, e nao de `dist-extension/`, que e recriado do zero a cada build:
apontar o Chrome para ele faz a extensao sumir da lista durante qualquer rebuild.
O diretorio de instalacao so tem o conteudo trocado, entao o id se mantem.

O que a extensao faz alem do app web:

- **Varre com o navegador fechado.** Um service worker acorda por `chrome.alarms`
  no intervalo escolhido em Alertas, varre, avisa e escreve o contador no icone.
- **Alcanca as lojas que o navegador bloqueia.** As permissoes de host do
  manifesto liberam o acesso direto a Amazon e ao KaBuM, que numa pagina comum
  ficariam de fora por politica de origem. O app publicado na Vercel chega no
  mesmo lugar por outro caminho, buscando pelo servidor; quem fica para tras e
  so o app web servido sem servidor proprio, que depende do leitor publico.
- **Popup e aba.** O icone abre um popup de 420x600; o menu tem "Abrir em aba"
  para quando a lista cresce.
- **Botao do meio abre por tras.** Clicar numa oferta com a rodinha do mouse abre
  a loja numa aba de fundo, sem tirar o foco — e o popup, que morre assim que
  perde o foco, continua aberto. Da para marcar varias ofertas em sequencia e ver
  depois, em vez de reabrir o popup a cada uma.

Popup e service worker compartilham o mesmo `chrome.storage.local`, entao o feed
que aparece ao abrir o popup e o da ultima varredura de segundo plano.

A busca tambem fica guardada ali, e nao na memoria da pagina. O popup e destruido
toda vez que perde o foco, e sem isso voltar a ele significaria digitar o termo de
novo e esperar outra varredura dirigida — justamente o trabalho que a busca
acabou de fazer. Guardado, o popup reabre onde estava, e a aba expandida enxerga a
mesma busca, porque as duas superficies leem o mesmo armazenamento. O termo
digitado nao envelhece; o resultado da varredura, sim, e depois de seis horas ele
e descartado por descrever precos que ja mudaram, deixando o termo pronto para ser
disparado de novo.

### Chrome Web Store

O cadastro na loja pede uma politica de privacidade e imagens. As duas coisas
ja estao no projeto:

- **Politica de privacidade:** a pagina `/privacidade` do app web
  (`web/app/privacidade/page.tsx`). Depois do deploy, a URL a informar e
  `https://<seu-app>.vercel.app/privacidade`. Ela descreve o codigo como ele e:
  mudou o que fica no aparelho, para onde vao os pedidos ou o que a IA recebe,
  atualize a pagina e a data dela junto.
- **Textos do cadastro:** `docs/chrome-web-store/LISTING.md`, com a descricao,
  as justificativas de cada permissao e as respostas da aba de privacidade.
- **Imagens:** `docs/chrome-web-store/`. O icone da loja (`icon-128.png`, arte
  de 96x96 com margem transparente, gerado por `npm run icons`), cinco capturas
  de 1280x800
  (`01` a `05`) e o bloco promocional pequeno de 440x280. As telas sao da
  extensao rodando uma varredura real, nao do catalogo de demonstracao.

### Como o ZIP e montado

```bash
npm run extension:zip   # gera promo-radar-extensao.zip
```

O manifesto herda a `version` do `package.json`, e o ZIP nao e versionado no git.

O arquivo e montado por `scripts/zip.mjs`, escrito a mao, sem depender de
ferramenta do sistema. Nenhuma serve nos tres lugares onde o projeto e
empacotado: o `zip` nao vem no Windows, e o `Compress-Archive` do PowerShell 5.1,
que vem, grava os caminhos com barra invertida. A especificacao do ZIP pede barra
normal, e quem descompactasse fora do Windows receberia arquivos chamados
`bundle\static\js\...` em vez de pastas — uma extensao que nao carrega, e so para
quem baixou.

## Desenvolvimento

```bash
npm start              # Metro, para o aplicativo
npm run expo:web       # preview web pelo Expo, que e o que a extensao empacota
npm run typecheck      # tsc --noEmit (raiz)
npm run web:typecheck  # tsc --noEmit (app Next; precisa de npm install em web/)
npm run icons          # regera os icones a partir de scripts/generate-icons.py
```

O app Next tem o proprio `package.json` e o proprio `node_modules`, com copias de
react e react-dom. O Metro ignora `web/node_modules` pela blockList em
`metro.config.js`: sem isso ele trataria as copias como pacotes duplicados e as
builds do aplicativo e da extensao parariam de resolver.

## Estrutura

```
App.tsx                    interface principal
src/services/              varredura, classificacao, notificacao, impostos
src/services/ai/           analise local de produtos e ponte com o Claude
src/services/providers/    um modulo por fonte (Buscape, Zoom, Amazon, KaBuM,
                           Mercado Livre, Promobit, Telegram)
src/storage/               preferencias, historico de precos e cache do feed
src/platform/extension.ts  ponte com as APIs do Chrome (inerte fora da extensao)
extension/                 manifesto, service worker e adaptadores da extensao
web/                       app Next publicado na Vercel: casca, proxy, IA e PWA
plugins/                   config plugins do Expo aplicados no prebuild
scripts/                   builds da extensao e do APK, geracao de icones
```
