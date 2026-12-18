# Cadastro na Chrome Web Store

Textos prontos para colar no painel de desenvolvedor
(https://chrome.google.com/webstore/devconsole), aba por aba. Eles descrevem a
extensão como ela é hoje: ao mudar permissões, fontes ou o que sai do aparelho,
atualize este arquivo, a página `/privacidade` e o `extension/manifest.json`.

---

## Aba "Store listing"

### Resumo

Vem do campo `description` do `extension/manifest.json` (máximo de 132
caracteres) e não se edita no painel:

> Radar de promoções, cupons e erros de preço nas lojas brasileiras, com varredura e alerta em segundo plano.

### Descrição

```
Promo Radar procura promoções, cupons e erros de preço nas lojas brasileiras e avisa quando um preço cai fora do padrão.

O QUE ELE FAZ
• Varre Amazon, KaBuM, Mercado Livre, Buscapé e Zoom com os termos que você escolher (ex.: "ssd", "notebook", "smart tv").
• Acompanha a curadoria do Promobit e canais públicos de promoção do Telegram, onde as ofertas costumam aparecer primeiro.
• Guarda o histórico de preços de cada produto e compara: um desconto só é destacado quando é real, e não quando o "preço cheio" foi inflado.
• Marca como suspeito o preço baixo demais para ser verdade, para você conferir o vendedor antes de comprar.
• Mostra o código do cupom em cada oferta.

BUSCA PELA LUPA
Digite um produto e o radar faz uma varredura dirigida em todas as fontes. A análise aponta o menor preço, o melhor custo-benefício e o mais bem avaliado. Dá para limitar por faixa de preço.

EM SEGUNDO PLANO
Escolha o intervalo (de 5 minutos a 1 hora) e a extensão varre sozinha, mesmo com o popup fechado. Quando aparece algo que bate com seus alertas, chega uma notificação, e o ícone mostra quantas ofertas novas há.

VOCÊ DECIDE O QUE VIGIAR
• Termos de busca e termos bloqueados (ex.: "usado", "recondicionado").
• De quais lojas quer receber alertas.
• Faixas de desconto que merecem aviso.
• Canais do Telegram lidos a cada varredura.
• Aba AliExpress, com estimativa de imposto de importação e ICMS do seu estado.

PRIVACIDADE
Sem conta, sem cadastro, sem anúncios e sem coleta de dados. Suas preferências e o histórico de preços ficam no seu navegador. Para achar ofertas, a extensão abre as páginas públicas das lojas a partir da sua conexão, como uma visita comum.

Código aberto: https://github.com/vitor-tamura/promo-radar
O Promo Radar não tem vínculo com as lojas e sites citados.
```

### Demais campos

| Campo | Valor |
| --- | --- |
| Categoria | Compras (Shopping) |
| Idioma | Português (Brasil) |
| Ícone da loja | `docs/chrome-web-store/icon-128.png` |
| Capturas de tela | `01-radar.png` a `05-alertas.png`, nessa ordem |
| Bloco promocional pequeno | `promo-440x280.png` |
| Site oficial | Deixe em branco (é opcional), ou veja abaixo |
| Página inicial | https://github.com/vitor-tamura/promo-radar |
| Suporte | https://github.com/vitor-tamura/promo-radar/issues |

### Site oficial

O campo **Site oficial** só aceita um site que você provou ser seu no Google
Search Console, com a mesma conta Google do painel. Um endereço do GitHub não
serve, porque não dá para pôr a prova de dono numa página do GitHub. Como o
campo é opcional, dá para publicar sem ele.

Para usar o app da Vercel como site oficial:

1. Em https://search.google.com/search-console, adicione uma propriedade do tipo
   **Prefixo do URL** com `https://<seu-app>.vercel.app/`. Uma propriedade
   **Domínio** não funciona, porque pede um registro DNS em `vercel.app`, que não
   é seu.
2. Escolha a verificação por **Tag HTML** e copie só o valor de `content`, o
   código que vem dentro de `<meta name="google-site-verification" content="...">`.
3. O código do app publicado já está em `web/app/layout.tsx`. Para um deploy de
   outra conta, crie na Vercel, em **Settings › Environment Variables**, a
   variável `GOOGLE_SITE_VERIFICATION` com o seu código: ela tem precedência. Faça
   um novo deploy.
   O app tambem serve o arquivo de verificacao do Google,
   `web/public/google822c910676f5c298.html`, na raiz do site. Os dois metodos
   (tag HTML e arquivo HTML) valem: basta um passar.
4. No Search Console, clique em **Verificar**.
5. No painel da Chrome Web Store, o site aparece na lista do campo **Site oficial**.

---

## Aba "Privacy practices"

### Propósito único

```
Encontrar promoções, cupons e quedas de preço em lojas brasileiras para os produtos que o usuário escolhe, e avisá-lo quando surge uma oferta fora do padrão.
```

### Justificativa das permissões

**storage**

```
Guarda no próprio navegador as preferências do usuário (termos de busca, lojas, canais, faixas de desconto), o histórico de preços dos produtos encontrados, usado para identificar quedas fora do padrão, e a última lista de ofertas, para o popup reabrir sem refazer a varredura. Nada disso é enviado para fora do navegador.
```

**alarms**

```
Repete a varredura de ofertas no intervalo escolhido pelo usuário (de 5 minutos a 1 hora), com o popup fechado. Sem o alarme, o service worker do Manifest V3 é encerrado e a varredura em segundo plano não acontece. A varredura automática vem desligada e só roda se o usuário ativá-la.
```

**notifications**

```
Avisa o usuário quando a varredura encontra uma oferta que bate com os alertas configurados, como desconto acima da faixa escolhida, cupom novo ou preço suspeito. Clicar na notificação abre a oferta. Cupons e preço suspeito podem ser silenciados nas configurações.
```

**Permissões de host**

```
A extensão lê páginas públicas de busca e de ofertas para encontrar preços. Cada host tem um uso específico:
• www.amazon.com.br, www.kabum.com.br, servicespub.prod.api.aws.grupokabum.com.br, www.mercadolivre.com.br: busca de produtos e vitrine de ofertas das lojas.
• www.buscape.com.br, www.zoom.com.br: comparadores de preço, que reúnem várias lojas numa busca.
• www.promobit.com.br, api.promobit.com.br: promoções e cupons publicados pela comunidade, inclusive os do AliExpress.
• t.me: prévia pública (t.me/s/canal) dos canais de promoção do Telegram escolhidos pelo usuário.
• economia.awesomeapi.com.br: cotação do dólar, para estimar o imposto de importação.
• r.jina.ai: leitor público usado como reserva quando uma dessas páginas não responde ao acesso direto.
A extensão não injeta scripts, não lê nem altera as páginas que o usuário visita e não acessa nenhum site fora desta lista.
```

### Código remoto

Marque **"No, I am not using remote code"**. Todo o JavaScript vai no pacote. O
que chega da rede é HTML e JSON das fontes, lidos como dados e nunca executados.

### Uso de dados

Marque só esta categoria:

- **Informações de autenticação**: a senha opcional da IA, que o usuário pode
  digitar em Alertas. Ela fica no navegador e só é enviada ao servidor que o
  próprio usuário configurou. Sem IA configurada, nada é enviado.

Deixe as demais desmarcadas: informações pessoais, saúde, finanças,
comunicações, localização, histórico da web, atividade do usuário e conteúdo de
sites. A extensão não coleta nenhum desses dados. Os termos de busca vão para
as lojas como numa visita comum, e não para o desenvolvedor.

Marque as três declarações:

- Não vendo nem transfiro dados de usuários a terceiros, fora dos casos de uso
  aprovados.
- Não uso nem transfiro dados de usuários para fins não relacionados ao
  propósito único do item.
- Não uso nem transfiro dados de usuários para determinar qualidade de crédito
  ou para fins de empréstimo.

### Política de privacidade

```
https://<seu-app>.vercel.app/privacidade
```

---

## Aba "Distribution"

- **Visibilidade:** comece por **Unlisted** (só quem tem o link encontra) e
  mude para **Public** quando quiser aparecer na busca da loja.
- **Regiões:** Brasil. As fontes são todas brasileiras.
